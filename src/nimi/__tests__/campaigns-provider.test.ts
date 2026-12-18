import { describe, expect, it, vi } from 'vitest';
import type { NimiAppIntegrationProvider } from '@nimiplatform/sdk/app';
import type { NimiAppScope, NimiShellElement } from '@nimiplatform/app-shell';
import { createStarterState } from '../../listmonk/starterData';
import {
  attachListmonkCampaignsProvider,
  dispatchListmonkCampaignsOperation,
  LISTMONK_CAMPAIGNS_DISPLAY_NAME,
  LISTMONK_CAMPAIGNS_INTEGRATION_ID,
  LISTMONK_CAMPAIGNS_OPERATIONS,
  LISTMONK_LIST_DRAFTS_OP,
  selectCampaignDraftsSnapshot,
  serveListmonkCampaignsScope,
} from '../campaigns-provider';

describe('listmonk.campaigns.v1 cross-app integration provider', () => {
  it('declares campaigns.list_drafts with read effect, retryPolicy none, and supportsCancel false', () => {
    expect(LISTMONK_CAMPAIGNS_INTEGRATION_ID).toBe(
      'io.github.nimiplatform.listmonk.campaigns.v1',
    );
    expect(LISTMONK_CAMPAIGNS_DISPLAY_NAME).toBe('listmonk · Newsletter Studio');
    expect(LISTMONK_CAMPAIGNS_OPERATIONS).toHaveLength(1);
    expect(LISTMONK_CAMPAIGNS_OPERATIONS[0]).toMatchObject({
      name: LISTMONK_LIST_DRAFTS_OP,
      effect: 'read',
      retryPolicy: 'none',
      supportsCancel: false,
    });
  });

  it('returns campaign drafts and subscriber list counts accurately', () => {
    const state = createStarterState();
    const snapshot = selectCampaignDraftsSnapshot(
      state,
      { status: 'draft' },
      '2026-12-18T12:00:00.000Z',
    );

    expect(snapshot.statusFilter).toBe('draft');
    expect(snapshot.drafts).toHaveLength(1);
    expect(snapshot.drafts[0]?.id).toBe('cmp_issue_48_draft');
    expect(snapshot.drafts[0]?.estimatedRecipients).toBeGreaterThan(0);
    expect(snapshot.lists).toHaveLength(3);
    expect(snapshot.summary).toMatchObject({
      totalCampaigns: 4,
      draftCount: 1,
      scheduledCount: 1,
      sentCount: 2,
      totalLists: 3,
      publicLists: 2,
      privateLists: 1,
      totalSubscribers: 18,
      activeSubscribers: 14,
      unsubscribedCount: 2,
      bouncedCount: 2,
    });

    const allSnapshot = selectCampaignDraftsSnapshot(state, { status: 'all', limit: 2 });
    expect(allSnapshot.drafts).toHaveLength(2);
  });

  it('rejects malformed input JSON and unsupported operations fail-closed', () => {
    const state = createStarterState();
    expect(() =>
      dispatchListmonkCampaignsOperation(() => state, LISTMONK_LIST_DRAFTS_OP, '{bad'),
    ).toThrow('LISTMONK_INVALID_INPUT');
    expect(() =>
      dispatchListmonkCampaignsOperation(() => state, 'campaigns.delete_all', '{}'),
    ).toThrow('LISTMONK_UNSUPPORTED_OPERATION');
  });

  it('serves register -> poll -> complete -> unregister lifecycle cleanly', async () => {
    const state = createStarterState();
    const controller = new AbortController();
    let pollCount = 0;

    const provider: NimiAppIntegrationProvider = {
      registerProvider: vi.fn().mockResolvedValue({ targetRef: 'target_lm_1' }),
      pollProvider: vi.fn().mockImplementation(async () => {
        pollCount += 1;
        if (pollCount === 1) {
          return {
            calls: [
              {
                callId: 'call_1',
                targetRef: 'target_lm_1',
                operation: LISTMONK_LIST_DRAFTS_OP,
                inputJson: JSON.stringify({ status: 'draft' }),
              },
              {
                callId: 'call_2',
                targetRef: 'wrong_target',
                operation: LISTMONK_LIST_DRAFTS_OP,
                inputJson: '{}',
              },
            ],
          };
        }
        controller.abort();
        return { calls: [] };
      }),
      completeProvider: vi.fn().mockResolvedValue(undefined),
      unregisterProvider: vi.fn().mockResolvedValue(undefined),
    };

    await serveListmonkCampaignsScope(provider, () => state, controller.signal, {
      nowIso: () => '2026-12-18T12:00:00.000Z',
    });

    expect(provider.registerProvider).toHaveBeenCalledWith(
      expect.objectContaining({
        integrationId: LISTMONK_CAMPAIGNS_INTEGRATION_ID,
        displayName: LISTMONK_CAMPAIGNS_DISPLAY_NAME,
      }),
    );
    expect(provider.completeProvider).toHaveBeenCalledTimes(2);
    const firstCall = (provider.completeProvider as ReturnType<typeof vi.fn>).mock
      .calls[0]?.[0] as { callId: string; resultJson: string; errorCode: string };
    expect(firstCall.callId).toBe('call_1');
    expect(firstCall.errorCode).toBe('');
    const parsedResult = JSON.parse(firstCall.resultJson) as {
      drafts: unknown[];
      lists: unknown[];
    };
    expect(parsedResult.drafts).toHaveLength(1);
    expect(parsedResult.lists).toHaveLength(3);

    const secondCall = (provider.completeProvider as ReturnType<typeof vi.fn>).mock
      .calls[1]?.[0] as { callId: string; errorCode: string };
    expect(secondCall.callId).toBe('call_2');
    expect(secondCall.errorCode).toBe('LISTMONK_TARGET_MISMATCH');

    expect(provider.unregisterProvider).toHaveBeenCalledWith({
      targetRef: 'target_lm_1',
    });
  });

  it('passively registers on scope connect and unregisters on disconnect', async () => {
    const fakeShell = document.createElement('div') as unknown as NimiShellElement;
    Object.defineProperty(fakeShell, 'scope', { value: null, writable: true });

    const registerProvider = vi.fn().mockResolvedValue({ targetRef: 'target_passive_1' });
    const unregisterProvider = vi.fn().mockResolvedValue(undefined);
    const pollProvider = vi.fn().mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve({ calls: [] }), 20)),
    );
    const completeProvider = vi.fn().mockResolvedValue(undefined);

    const detach = attachListmonkCampaignsProvider({
      shell: fakeShell,
      readState: () => createStarterState(),
    });

    const scopeController = new AbortController();
    const fakeScope = {
      signal: scopeController.signal,
      client: {
        integration: {
          registerProvider,
          pollProvider,
          completeProvider,
          unregisterProvider,
        },
      },
    } as unknown as NimiAppScope;

    fakeShell.dispatchEvent(
      new CustomEvent('nimi:scope-change', {
        detail: { scope: fakeScope, reason: 'connected' },
      }),
    );

    await vi.waitFor(() => {
      expect(registerProvider).toHaveBeenCalledTimes(1);
    });

    fakeShell.dispatchEvent(
      new CustomEvent('nimi:scope-change', {
        detail: { scope: null, retained: true, reason: 'transient-disconnect' },
      }),
    );

    await vi.waitFor(() => {
      expect(unregisterProvider).toHaveBeenCalledWith({ targetRef: 'target_passive_1' });
    });

    detach();
  });
});
