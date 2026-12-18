import {
  getNimiShell,
  waitForNimiShell,
  type NimiAppScope,
  type NimiShellElement,
} from '@nimiplatform/app-shell';
import type {
  NimiAppIntegrationProvider,
  NimiIntegrationProviderOperation,
} from '@nimiplatform/sdk/app';
import {
  computeListSubscriberCounts,
  countCampaignRecipients,
} from '../listmonk/analytics';
import { loadListmonkState } from '../listmonk/storage';
import type {
  CampaignFormat,
  CampaignStatus,
  ListmonkState,
  ListOptin,
  ListType,
} from '../listmonk/types';

export const LISTMONK_CAMPAIGNS_INTEGRATION_ID =
  'io.github.nimiplatform.listmonk.campaigns.v1';
export const LISTMONK_CAMPAIGNS_DISPLAY_NAME = 'listmonk · Newsletter Studio';
export const LISTMONK_LIST_DRAFTS_OP = 'campaigns.list_drafts';

export interface ListCampaignDraftsInput {
  readonly status?: CampaignStatus | 'all';
  readonly limit?: number;
}

export interface ExportedCampaignDraft {
  readonly id: string;
  readonly name: string;
  readonly subject: string;
  readonly previewText: string;
  readonly status: CampaignStatus;
  readonly format: CampaignFormat;
  readonly listIds: readonly string[];
  readonly listNames: readonly string[];
  readonly estimatedRecipients: number;
  readonly scheduledAt: string | null;
  readonly updatedAt: string;
  readonly excerpt: string;
}

export interface ExportedSubscriberListSummary {
  readonly id: string;
  readonly name: string;
  readonly type: ListType;
  readonly optin: ListOptin;
  readonly activeSubscriberCount: number;
  readonly totalSubscriberCount: number;
}

export interface ListCampaignDraftsOutput {
  readonly generatedAt: string;
  readonly statusFilter: CampaignStatus | 'all';
  readonly summary: {
    readonly totalCampaigns: number;
    readonly draftCount: number;
    readonly scheduledCount: number;
    readonly sentCount: number;
    readonly totalLists: number;
    readonly publicLists: number;
    readonly privateLists: number;
    readonly totalSubscribers: number;
    readonly activeSubscribers: number;
    readonly unsubscribedCount: number;
    readonly bouncedCount: number;
  };
  readonly drafts: readonly ExportedCampaignDraft[];
  readonly lists: readonly ExportedSubscriberListSummary[];
}

const LIST_DRAFTS_INPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    status: {
      type: 'string',
      enum: ['draft', 'scheduled', 'sent', 'all'],
    },
    limit: {
      type: 'integer',
      minimum: 1,
      maximum: 50,
    },
  },
});

const LIST_DRAFTS_OUTPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    generatedAt: { type: 'string' },
    statusFilter: { type: 'string' },
    summary: {
      type: 'object',
      properties: {
        totalCampaigns: { type: 'integer' },
        draftCount: { type: 'integer' },
        scheduledCount: { type: 'integer' },
        sentCount: { type: 'integer' },
        totalLists: { type: 'integer' },
        publicLists: { type: 'integer' },
        privateLists: { type: 'integer' },
        totalSubscribers: { type: 'integer' },
        activeSubscribers: { type: 'integer' },
        unsubscribedCount: { type: 'integer' },
        bouncedCount: { type: 'integer' },
      },
      required: [
        'totalCampaigns',
        'draftCount',
        'scheduledCount',
        'sentCount',
        'totalLists',
        'publicLists',
        'privateLists',
        'totalSubscribers',
        'activeSubscribers',
        'unsubscribedCount',
        'bouncedCount',
      ],
    },
    drafts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          subject: { type: 'string' },
          previewText: { type: 'string' },
          status: { type: 'string' },
          format: { type: 'string' },
          listIds: { type: 'array', items: { type: 'string' } },
          listNames: { type: 'array', items: { type: 'string' } },
          estimatedRecipients: { type: 'integer' },
          scheduledAt: { type: ['string', 'null'] },
          updatedAt: { type: 'string' },
          excerpt: { type: 'string' },
        },
        required: [
          'id',
          'name',
          'subject',
          'previewText',
          'status',
          'format',
          'listIds',
          'listNames',
          'estimatedRecipients',
          'scheduledAt',
          'updatedAt',
          'excerpt',
        ],
      },
    },
    lists: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          type: { type: 'string' },
          optin: { type: 'string' },
          activeSubscriberCount: { type: 'integer' },
          totalSubscriberCount: { type: 'integer' },
        },
        required: [
          'id',
          'name',
          'type',
          'optin',
          'activeSubscriberCount',
          'totalSubscriberCount',
        ],
      },
    },
  },
  required: ['generatedAt', 'statusFilter', 'summary', 'drafts', 'lists'],
});

export const LISTMONK_CAMPAIGNS_OPERATIONS: readonly NimiIntegrationProviderOperation[] =
  Object.freeze([
    {
      name: LISTMONK_LIST_DRAFTS_OP,
      displayName: 'List campaign drafts & subscriber list counts',
      description:
        'Read newsletter campaign drafts (subject, preview text, target lists, estimated recipients) and subscriber list counts from listmonk.',
      inputSchemaJson: LIST_DRAFTS_INPUT_SCHEMA,
      outputSchemaJson: LIST_DRAFTS_OUTPUT_SCHEMA,
      effect: 'read',
      supportsCancel: false,
      retryPolicy: 'none',
    },
  ]);

function buildBodyExcerpt(body: string): string {
  return body
    .replace(/<[^>]+>/g, ' ')
    .replace(/[#>*_`[\]()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
}

export function selectCampaignDraftsSnapshot(
  state: ListmonkState,
  input: ListCampaignDraftsInput = {},
  nowIso: string = new Date().toISOString(),
): ListCampaignDraftsOutput {
  const statusFilter: CampaignStatus | 'all' =
    input.status === 'draft' ||
    input.status === 'scheduled' ||
    input.status === 'sent' ||
    input.status === 'all'
      ? input.status
      : 'draft';

  const rawLimit =
    typeof input.limit === 'number' && Number.isFinite(input.limit)
      ? Math.trunc(input.limit)
      : 20;
  const limit = Math.max(1, Math.min(50, rawLimit));

  const listNameById = new Map(state.lists.map((list) => [list.id, list.name]));
  const countsByList = computeListSubscriberCounts(state.lists, state.subscribers);

  const filteredCampaigns = [...state.campaigns]
    .filter((campaign) =>
      statusFilter === 'all' ? true : campaign.status === statusFilter,
    )
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, limit);

  const drafts: ExportedCampaignDraft[] = filteredCampaigns.map((campaign) => ({
    id: campaign.id,
    name: campaign.name,
    subject: campaign.subject,
    previewText: campaign.previewText,
    status: campaign.status,
    format: campaign.format,
    listIds: [...campaign.listIds],
    listNames: campaign.listIds.map((id) => listNameById.get(id) ?? id),
    estimatedRecipients: countCampaignRecipients(campaign.listIds, state.subscribers),
    scheduledAt: campaign.scheduledAt,
    updatedAt: campaign.updatedAt,
    excerpt: buildBodyExcerpt(campaign.body),
  }));

  const lists: ExportedSubscriberListSummary[] = state.lists.map((list) => {
    const counts = countsByList.get(list.id);
    return {
      id: list.id,
      name: list.name,
      type: list.type,
      optin: list.optin,
      activeSubscriberCount: counts?.activeCount ?? 0,
      totalSubscriberCount: counts?.totalCount ?? 0,
    };
  });

  return {
    generatedAt: nowIso,
    statusFilter,
    summary: {
      totalCampaigns: state.campaigns.length,
      draftCount: state.campaigns.filter((c) => c.status === 'draft').length,
      scheduledCount: state.campaigns.filter((c) => c.status === 'scheduled').length,
      sentCount: state.campaigns.filter((c) => c.status === 'sent').length,
      totalLists: state.lists.length,
      publicLists: state.lists.filter((l) => l.type === 'public').length,
      privateLists: state.lists.filter((l) => l.type === 'private').length,
      totalSubscribers: state.subscribers.length,
      activeSubscribers: state.subscribers.filter((s) => s.status === 'subscribed').length,
      unsubscribedCount: state.subscribers.filter((s) => s.status === 'unsubscribed').length,
      bouncedCount: state.subscribers.filter((s) => s.status === 'bounced').length,
    },
    drafts,
    lists,
  };
}

export function dispatchListmonkCampaignsOperation(
  readState: () => ListmonkState,
  operation: string,
  inputJson: string,
  nowIso: string = new Date().toISOString(),
): unknown {
  let parsed: unknown = {};
  if (inputJson && inputJson.trim().length > 0) {
    try {
      parsed = JSON.parse(inputJson) as unknown;
    } catch {
      throw new Error('LISTMONK_INVALID_INPUT');
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('LISTMONK_INVALID_INPUT');
  }
  const obj = parsed as Record<string, unknown>;

  if (operation === LISTMONK_LIST_DRAFTS_OP) {
    const status =
      obj.status === 'draft' ||
      obj.status === 'scheduled' ||
      obj.status === 'sent' ||
      obj.status === 'all'
        ? obj.status
        : undefined;
    const limit = typeof obj.limit === 'number' ? obj.limit : undefined;
    return selectCampaignDraftsSnapshot(readState(), { status, limit }, nowIso);
  }

  throw new Error('LISTMONK_UNSUPPORTED_OPERATION');
}

export async function serveListmonkCampaignsScope(
  provider: NimiAppIntegrationProvider,
  readState: () => ListmonkState,
  signal: AbortSignal,
  options: { readonly nowIso?: () => string } = {},
): Promise<void> {
  const target = await provider.registerProvider({
    integrationId: LISTMONK_CAMPAIGNS_INTEGRATION_ID,
    displayName: LISTMONK_CAMPAIGNS_DISPLAY_NAME,
    skill:
      'Read newsletter campaign drafts (subjects, preview text, target lists, estimated recipients) and subscriber list counts from listmonk.',
    operations: [...LISTMONK_CAMPAIGNS_OPERATIONS],
  });

  try {
    while (!signal.aborted) {
      let batch;
      try {
        batch = await provider.pollProvider({ waitMs: 25000 });
      } catch {
        if (signal.aborted) break;
        await new Promise((resolve) => setTimeout(resolve, 1500));
        continue;
      }

      for (const call of batch.calls) {
        if (signal.aborted) return;
        let resultJson = '';
        let errorCode = '';
        try {
          if (call.targetRef !== target.targetRef) {
            throw new Error('LISTMONK_TARGET_MISMATCH');
          }
          const payload = dispatchListmonkCampaignsOperation(
            readState,
            call.operation,
            call.inputJson,
            options.nowIso?.() ?? new Date().toISOString(),
          );
          resultJson = JSON.stringify(payload);
        } catch (cause) {
          resultJson = '';
          errorCode =
            cause instanceof Error && /^LISTMONK_[A-Z_]+$/.test(cause.message)
              ? cause.message
              : 'LISTMONK_OPERATION_FAILED';
        }
        if (!signal.aborted) {
          await provider
            .completeProvider({
              callId: call.callId,
              resultJson,
              errorCode,
            })
            .catch(() => undefined);
        }
      }
    }
  } finally {
    await provider
      .unregisterProvider({ targetRef: target.targetRef })
      .catch(() => undefined);
  }
}

/**
 * Passively attaches to `<nimi-shell>` and registers
 * `io.github.nimiplatform.listmonk.campaigns.v1` whenever a connected Runtime scope
 * is active. Unregisters cleanly on disconnect/revoke, renders zero intrusive UI,
 * and never opens Nimi Center automatically.
 */
export function attachListmonkCampaignsProvider(
  options: {
    readonly shell?: NimiShellElement | null;
    readonly readState?: () => ListmonkState;
  } = {},
): () => void {
  const readState = options.readState ?? loadListmonkState;
  let disposed = false;
  let activeController: AbortController | null = null;
  let activeScopeRef: NimiAppScope | null = null;
  let boundShell: NimiShellElement | null = null;

  const stopCurrent = (): void => {
    activeController?.abort();
    activeController = null;
    activeScopeRef = null;
  };

  const startForScope = (scope: NimiAppScope | null | undefined): void => {
    if (disposed) return;
    if (!scope || scope.signal.aborted) {
      stopCurrent();
      return;
    }
    if (activeScopeRef === scope) return;
    stopCurrent();

    const candidate = (
      scope.client as { integration?: Partial<NimiAppIntegrationProvider> }
    ).integration;
    if (
      !candidate ||
      typeof candidate.registerProvider !== 'function' ||
      typeof candidate.pollProvider !== 'function' ||
      typeof candidate.completeProvider !== 'function' ||
      typeof candidate.unregisterProvider !== 'function'
    ) {
      return;
    }
    const provider = candidate as NimiAppIntegrationProvider;

    const controller = new AbortController();
    activeController = controller;
    activeScopeRef = scope;

    const onScopeAbort = () => controller.abort();
    scope.signal.addEventListener('abort', onScopeAbort, { once: true });

    void serveListmonkCampaignsScope(provider, readState, controller.signal)
      .catch(() => {
        // Provider unavailable or integration.provide not active on this session.
      })
      .finally(() => {
        scope.signal.removeEventListener('abort', onScopeAbort);
        if (activeController === controller) {
          activeController = null;
          activeScopeRef = null;
        }
      });
  };

  const onScopeChange = (event: Event): void => {
    const detail = (event as CustomEvent<{ scope?: NimiAppScope | null }>).detail;
    startForScope(detail?.scope ?? null);
  };

  const onDisconnected = (): void => {
    stopCurrent();
  };

  const onRevoked = (): void => {
    stopCurrent();
  };

  const bind = (shell: NimiShellElement): void => {
    if (disposed || boundShell === shell) return;
    boundShell = shell;
    shell.addEventListener('nimi:scope-change', onScopeChange);
    shell.addEventListener('nimi:disconnected', onDisconnected);
    shell.addEventListener('nimi:revoked', onRevoked);
    startForScope(shell.scope);
  };

  const immediate = options.shell ?? getNimiShell();
  if (immediate) {
    bind(immediate);
  } else if (typeof document !== 'undefined') {
    void waitForNimiShell({ timeoutMs: 15_000 })
      .then((shell) => bind(shell))
      .catch(() => undefined);
  }

  return () => {
    disposed = true;
    stopCurrent();
    if (boundShell) {
      boundShell.removeEventListener('nimi:scope-change', onScopeChange);
      boundShell.removeEventListener('nimi:disconnected', onDisconnected);
      boundShell.removeEventListener('nimi:revoked', onRevoked);
      boundShell = null;
    }
  };
}
