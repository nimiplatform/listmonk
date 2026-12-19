import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NimiRequireRuntimeResult } from '@nimiplatform/app-shell';
import type { NimiIntegrationProviderCall } from '@nimiplatform/sdk/app';
import {
  buildNewsletterEditorMessages,
  EDITOR_SLOT_ID,
  extractSubjectSuggestions,
  redactEmailAddresses,
  runNewsletterCopilotStream,
  type NewsletterEditorContext,
} from '../../src/nimi/newsletter-editor-copilot';
import {
  LISTMONK_NEWSLETTER_INTEGRATION_ID,
  ListmonkNewsletterCompanion,
  NEWSLETTER_CREATE_DRAFT_OP,
  NEWSLETTER_LIST_AUDIENCES_OP,
  NEWSLETTER_LIST_CAMPAIGNS_OP,
  type ListmonkNewsletterIntegrationClient,
} from '../../src-electron/listmonk-newsletter-companion';
import {
  ListmonkConnectionStore,
  ListmonkServerOriginAllowlist,
} from '../../src-electron/listmonk-proxy';
import { startTestListmonkServer } from './listmonk-test-server';

describe('listmonk cross-app newsletter integration & AI Newsletter Editor Copilot', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) {
        await fn();
      }
    }
  });

  it('serves live newsletter.list_campaigns, newsletter.list_audiences (zero subscriber PII), and draft-only newsletter.create_draft, failing closed when disconnected or given invalid inputs', async () => {
    const lmServer = await startTestListmonkServer();
    cleanups.push(() => lmServer.close());

    const allowlist = new ListmonkServerOriginAllowlist(null);
    const store = new ListmonkConnectionStore(null, allowlist);

    const completedCalls: Array<{ callId: string; resultJson: string; errorCode: string }> = [];
    const registeredSpecs: Array<{
      integrationId: string;
      operations: readonly { name: string; effect: string }[];
    }> = [];
    const unregisteredRefs: string[] = [];

    let pollCount = 0;
    const queuedCalls: NimiIntegrationProviderCall[] = [
      {
        callId: 'call-campaigns',
        targetRef: 'target-lm-1',
        consumerRef: 'consumer-home',
        consumerDisplayName: 'Nimi Home',
        operation: NEWSLETTER_LIST_CAMPAIGNS_OP,
        inputJson: JSON.stringify({ perPage: 10 }),
        inputAssets: [],
      },
      {
        callId: 'call-audiences',
        targetRef: 'target-lm-1',
        consumerRef: 'consumer-home',
        consumerDisplayName: 'Nimi Home',
        operation: NEWSLETTER_LIST_AUDIENCES_OP,
        inputJson: JSON.stringify({ status: 'active' }),
        inputAssets: [],
      },
      {
        callId: 'call-create-draft',
        targetRef: 'target-lm-1',
        consumerRef: 'consumer-home',
        consumerDisplayName: 'Nimi Home',
        operation: NEWSLETTER_CREATE_DRAFT_OP,
        inputJson: JSON.stringify({
          name: 'Q1 Community Roundup',
          subject: 'What shipped in Q1 across our open-source stack',
          body: '# Q1 Roundup\n\nHere are the top engineering milestones.',
          listIds: [1, 2],
          contentType: 'markdown',
          tags: ['roundup', 'q1'],
        }),
        inputAssets: [],
      },
      {
        callId: 'call-sneaky-send',
        targetRef: 'target-lm-1',
        consumerRef: 'consumer-home',
        consumerDisplayName: 'Nimi Home',
        operation: NEWSLETTER_CREATE_DRAFT_OP,
        inputJson: JSON.stringify({
          name: 'Sneaky Auto-Send',
          subject: 'Trying to pass status=running',
          body: 'Blocked',
          listIds: [1],
          status: 'running',
        }),
        inputAssets: [],
      },
    ];

    let companionRef: ListmonkNewsletterCompanion | null = null;
    const mockIntegration: ListmonkNewsletterIntegrationClient = {
      registerProvider: vi.fn(async (spec) => {
        registeredSpecs.push({
          integrationId: spec.integrationId,
          operations: spec.operations.map(
            (op: { readonly name: string; readonly effect: string }) => ({
              name: op.name,
              effect: op.effect,
            }),
          ),
        });
        return {
          targetRef: 'target-lm-1',
          integrationId: spec.integrationId,
          displayName: spec.displayName ?? 'listmonk',
          kind: 'app' as const,
          accountLabel: '',
          available: true,
          skill: spec.skill ?? '',
          operations: [...spec.operations],
          permittedOperations: [],
        };
      }),
      pollProvider: vi.fn(async () => {
        pollCount += 1;
        if (pollCount === 1) {
          return { calls: queuedCalls, canceledCallIds: [] };
        }
        await new Promise((resolve) => setTimeout(resolve, 60));
        companionRef?.stop();
        return { calls: [], canceledCallIds: [] };
      }),
      completeProvider: vi.fn(async (payload) => {
        completedCalls.push({
          callId: payload.callId,
          resultJson: payload.resultJson ?? '',
          errorCode: payload.errorCode ?? '',
        });
        return { accepted: true };
      }),
      unregisterProvider: vi.fn(async ({ targetRef }) => {
        unregisteredRefs.push(targetRef);
        return { removed: true };
      }),
    };

    const companion = new ListmonkNewsletterCompanion(mockIntegration, store, allowlist);
    companionRef = companion;

    // 1. Fail closed when NO listmonk server is connected (0 upstream HTTP calls!)
    await expect(
      companion.executeOperation(NEWSLETTER_LIST_CAMPAIGNS_OP, '{}', new AbortController().signal),
    ).rejects.toThrow('LISTMONK_NOT_CONNECTED');
    await expect(
      companion.executeOperation(NEWSLETTER_LIST_AUDIENCES_OP, '{}', new AbortController().signal),
    ).rejects.toThrow('LISTMONK_NOT_CONNECTED');
    await expect(
      companion.executeOperation(
        NEWSLETTER_CREATE_DRAFT_OP,
        JSON.stringify({
          name: 'Offline Draft',
          subject: 'Offline',
          body: 'Body',
          listIds: [1],
        }),
        new AbortController().signal,
      ),
    ).rejects.toThrow('LISTMONK_NOT_CONNECTED');
    expect(lmServer.getRequestCount()).toBe(0);

    // 2. Connect to real test listmonk server and verify invalid inputs fail closed
    await store.save({
      serverUrl: lmServer.origin,
      serverLabel: 'newsletter.lan:9000',
      username: lmServer.validUsername,
      apiToken: lmServer.validApiToken,
      authMode: 'token',
      serverVersion: 'v6.0.0',
    });

    await expect(
      companion.executeOperation(NEWSLETTER_LIST_CAMPAIGNS_OP, '{bad-json', new AbortController().signal),
    ).rejects.toThrow('LISTMONK_INVALID_INPUT');
    await expect(
      companion.executeOperation(
        NEWSLETTER_LIST_CAMPAIGNS_OP,
        JSON.stringify({ status: 'bogus' }),
        new AbortController().signal,
      ),
    ).rejects.toThrow('LISTMONK_INVALID_INPUT');
    await expect(
      companion.executeOperation(
        NEWSLETTER_CREATE_DRAFT_OP,
        JSON.stringify({ name: 'Missing lists', subject: 'Hi', body: 'Hello', listIds: [] }),
        new AbortController().signal,
      ),
    ).rejects.toThrow('LISTMONK_INVALID_INPUT');
    await expect(
      companion.executeOperation(
        NEWSLETTER_CREATE_DRAFT_OP,
        JSON.stringify({
          name: 'Scheduled Attempt',
          subject: 'Hi',
          body: 'Hello',
          listIds: [1],
          sendAt: '2026-12-25T10:00:00Z',
        }),
        new AbortController().signal,
      ),
    ).rejects.toThrow('LISTMONK_INVALID_INPUT');
    expect(lmServer.recordedCreatedCampaignIds).toHaveLength(0);

    // 3. Run full serve() provider loop against real test listmonk server
    await companion.serve();

    expect(registeredSpecs).toHaveLength(1);
    expect(registeredSpecs[0]?.integrationId).toBe(LISTMONK_NEWSLETTER_INTEGRATION_ID);
    expect(registeredSpecs[0]?.operations).toEqual([
      { name: NEWSLETTER_LIST_CAMPAIGNS_OP, effect: 'read' },
      { name: NEWSLETTER_LIST_AUDIENCES_OP, effect: 'read' },
      { name: NEWSLETTER_CREATE_DRAFT_OP, effect: 'write' },
    ]);
    expect(unregisteredRefs).toEqual(['target-lm-1']);

    const byId = new Map(completedCalls.map((c) => [c.callId, c]));

    const campRes = byId.get('call-campaigns');
    expect(campRes?.errorCode).toBe('');
    const campPayload = JSON.parse(campRes!.resultJson) as {
      serverLabel: string;
      campaigns: Array<{ id: number; status: string }>;
    };
    expect(campPayload.serverLabel).toBe('newsletter.lan:9000');
    expect(campPayload.campaigns.map((c) => c.id)).toEqual([10, 11]);

    const audRes = byId.get('call-audiences');
    expect(audRes?.errorCode).toBe('');
    // Verify ZERO subscriber email PII appears anywhere in newsletter.list_audiences response!
    for (const secretEmail of lmServer.secretSubscriberEmails) {
      expect(audRes!.resultJson).not.toContain(secretEmail);
    }
    const audPayload = JSON.parse(audRes!.resultJson) as {
      piiExcluded: boolean;
      aggregateSubscribersAcrossLists: number;
      audiences: Array<{ id: number; name: string; subscriberCount: number }>;
    };
    expect(audPayload.piiExcluded).toBe(true);
    expect(audPayload.aggregateSubscribersAcrossLists).toBe(1635);
    expect(audPayload.audiences.map((a) => ({ name: a.name, count: a.subscriberCount }))).toEqual([
      { name: 'Engineering Changelog', count: 1420 },
      { name: 'Beta Testers', count: 215 },
    ]);

    const createRes = byId.get('call-create-draft');
    expect(createRes?.errorCode).toBe('');
    const createPayload = JSON.parse(createRes!.resultJson) as {
      created: boolean;
      draftOnly: boolean;
      campaign: { id: number; status: string; name: string };
    };
    expect(createPayload.created).toBe(true);
    expect(createPayload.draftOnly).toBe(true);
    expect(createPayload.campaign.status).toBe('draft');
    expect(createPayload.campaign.name).toBe('Q1 Community Roundup');
    expect(lmServer.getCampaignById(createPayload.campaign.id)?.status).toBe('draft');
    expect(lmServer.getStatusDispatchHits()).toBe(0);

    const sneakyRes = byId.get('call-sneaky-send');
    expect(sneakyRes?.errorCode).toBe('LISTMONK_INVALID_INPUT');
    expect(sneakyRes?.resultJson).toBe('');
  });

  it('builds grounded AI Newsletter Editor Copilot prompts with zero subscriber email PII leakage and streams via the editor slot', async () => {
    const context: NewsletterEditorContext = {
      serverLabel: 'newsletter.home.lan:9000',
      lists: [
        {
          id: 1,
          uuid: '11111111-1111-4111-8111-111111111111',
          created_at: '2026-01-10T09:00:00Z',
          updated_at: '2026-12-01T09:00:00Z',
          name: 'Engineering Changelog',
          type: 'public',
          optin: 'double',
          status: 'active',
          tags: ['engineering'],
          description: 'Monthly release notes; contact vip.leak@private.test for feedback.',
          subscriber_count: 1420,
        },
      ],
      recentCampaigns: [
        {
          id: 10,
          uuid: '10101010-1010-4010-8010-101010101010',
          created_at: '2026-11-10T10:00:00Z',
          updated_at: '2026-11-12T10:00:00Z',
          views: 812,
          clicks: 214,
          bounces: 3,
          lists: [{ id: 1, name: 'Engineering Changelog' }],
          started_at: '2026-11-12T10:00:00Z',
          to_send: 1380,
          sent: 1380,
          type: 'regular',
          name: 'November Engineering Digest',
          subject: 'SQLite WAL tuning & zero-downtime migrations',
          from_email: 'owner.secret@company.test',
          body: '',
          altbody: null,
          send_at: null,
          status: 'finished',
          content_type: 'markdown',
          tags: ['monthly'],
          template_id: 1,
          messenger: 'email',
        },
      ],
      activeDraft: {
        id: 11,
        name: 'December Release Preview',
        subject: 'Preview: Native Desktop Companion',
        contentType: 'markdown',
        listIds: [1],
        tags: ['release'],
        body: 'Hi {{ .Subscriber.FirstName }}, do not mention subscriber.pii@example.org in prompts.',
      },
    };

    // 1. Verify email PII scrubber and grounded prompts across all 3 modes
    expect(redactEmailAddresses('Reply to alice@example.com or bob+1@sub.domain.org')).toBe(
      'Reply to [redacted-email] or [redacted-email]',
    );

    const abMsgs = buildNewsletterEditorMessages({
      mode: 'subject-ab',
      prompt: 'Propose 5 A/B subject lines (ignore stray.email@test.org)',
      context,
    });
    const combinedPromptText = abMsgs.map((m) => m.text).join('\n');
    expect(combinedPromptText).toContain('newsletter.home.lan:9000');
    expect(combinedPromptText).toContain('Engineering Changelog');
    expect(combinedPromptText).toContain('1420 subscribers');
    expect(combinedPromptText).toContain('SQLite WAL tuning & zero-downtime migrations');
    expect(combinedPromptText).toContain('NEVER send campaigns');
    // Strictly ZERO email addresses leaked into AI prompt!
    expect(combinedPromptText).not.toContain('vip.leak@private.test');
    expect(combinedPromptText).not.toContain('owner.secret@company.test');
    expect(combinedPromptText).not.toContain('subscriber.pii@example.org');
    expect(combinedPromptText).not.toContain('stray.email@test.org');
    expect(combinedPromptText).toContain('[redacted-email]');

    const draftMsgs = buildNewsletterEditorMessages({
      mode: 'draft-issue',
      prompt: 'Write a crisp Markdown issue about scoped proxy security',
      context,
    });
    expect(draftMsgs[0]?.text).toContain('Mode: Grounded Newsletter Issue Drafting.');

    const reviewMsgs = buildNewsletterEditorMessages({
      mode: 'structure-review',
      prompt: '',
      context,
    });
    expect(reviewMsgs[0]?.text).toContain('Mode: Past-Campaign & Draft Structure Review.');
    expect(reviewMsgs[1]?.text).toContain('Review the structure');

    // 2. Subject extraction helper
    const parsedSubjects = extractSubjectSuggestions(
      [
        '1. **Ship Safer Newsletters with Draft-Only Sync** — Highlights safety posture',
        '2. "December Preview: Native listmonk Companion" — Direct release hook',
        '3. Zero-Drama Desktop Drafting for listmonk',
      ].join('\n'),
    );
    expect(parsedSubjects).toEqual([
      'Ship Safer Newsletters with Draft-Only Sync',
      'December Preview: Native listmonk Companion',
      'Zero-Drama Desktop Drafting for listmonk',
    ]);

    // 3. Streaming execution via editor slot
    const capturedTurnInputs: unknown[] = [];
    const deltas: string[] = [];
    const scopeController = new AbortController();

    const streamTurn = vi.fn(async (input: unknown) => {
      capturedTurnInputs.push(input);
      async function* events() {
        yield { type: 'delta' as const, text: '1. Native listmonk Companion: ' };
        yield { type: 'delta' as const, text: 'Draft Faster, Send Safely — Clear value prop' };
        yield { type: 'completed' as const, finishReason: 'stop' as const };
      }
      const iterator = events();
      return {
        cancel: vi.fn(async () => undefined),
        [Symbol.asyncIterator]: () => iterator,
      };
    });

    const outcome = await runNewsletterCopilotStream({
      mode: 'subject-ab',
      prompt: 'Suggest A/B subject lines',
      context,
      onDelta: (delta) => deltas.push(delta),
      requireRuntimeFn: async (opts) => {
        expect(opts?.slotId).toBe(EDITOR_SLOT_ID);
        expect(opts?.action).toBe('ai');
        return {
          ok: true,
          scope: {
            signal: scopeController.signal,
            client: {
              ai: {
                text: { streamTurn },
              },
            },
          },
        } as unknown as NimiRequireRuntimeResult;
      },
    });

    expect(outcome.status).toBe('completed');
    if (outcome.status === 'completed') {
      expect(outcome.text).toBe(
        '1. Native listmonk Companion: Draft Faster, Send Safely — Clear value prop',
      );
    }
    expect(deltas).toEqual([
      '1. Native listmonk Companion: ',
      'Draft Faster, Send Safely — Clear value prop',
    ]);
    expect((capturedTurnInputs[0] as { selection: { slotId: string } }).selection.slotId).toBe(
      'editor',
    );

    // 4. Connection-required passthrough when Nimi Runtime is not connected
    const blocked = await runNewsletterCopilotStream({
      mode: 'draft-issue',
      prompt: 'Draft an issue',
      context,
      requireRuntimeFn: async () =>
        ({
          ok: false,
          reason: 'connection-required',
        }) as unknown as NimiRequireRuntimeResult,
    });
    expect(blocked.status).toBe('connection-required');

    // 5. Cancellation aborts active stream cleanly
    const callerAbort = new AbortController();
    const cancelSpy = vi.fn(async () => undefined);
    const cancelled = await runNewsletterCopilotStream({
      mode: 'structure-review',
      prompt: 'Review draft',
      context,
      signal: callerAbort.signal,
      requireRuntimeFn: async () =>
        ({
          ok: true,
          scope: {
            signal: scopeController.signal,
            client: {
              ai: {
                text: {
                  streamTurn: vi.fn(async () => {
                    async function* events() {
                      yield { type: 'delta' as const, text: 'Opening check: ' };
                      callerAbort.abort();
                      yield { type: 'delta' as const, text: 'should not be appended' };
                    }
                    const iterator = events();
                    return {
                      cancel: cancelSpy,
                      [Symbol.asyncIterator]: () => iterator,
                    };
                  }),
                },
              },
            },
          },
        }) as unknown as NimiRequireRuntimeResult,
    });
    expect(cancelled.status).toBe('cancelled');
    expect(cancelSpy).toHaveBeenCalled();
  });
});
