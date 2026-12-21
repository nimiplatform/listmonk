import type { NimiElectronAppBusinessServices } from '@nimiplatform/kit/shell/electron/main';
import type { NimiIntegrationProviderCall } from '@nimiplatform/sdk/app';
import {
  encodeListmonkProxyBaseUrl,
  handleListmonkProxyRequest,
  INTERNAL_LISTMONK_COMPANION_ORIGIN,
  type ListmonkConnectionStore,
  type ListmonkServerOriginAllowlist,
} from './listmonk-proxy.js';

export type ListmonkNewsletterIntegrationClient = Pick<
  NimiElectronAppBusinessServices['integration'],
  'registerProvider' | 'pollProvider' | 'completeProvider' | 'unregisterProvider'
>;

export const LISTMONK_NEWSLETTER_INTEGRATION_ID = 'io.github.nimiplatform.listmonk.newsletter.v1';
export const LISTMONK_NEWSLETTER_INTEGRATION_DISPLAY_NAME =
  'listmonk · Connected Newsletter Server';

export const NEWSLETTER_LIST_CAMPAIGNS_OP = 'newsletter.list_campaigns';
export const NEWSLETTER_LIST_AUDIENCES_OP = 'newsletter.list_audiences';
export const NEWSLETTER_CREATE_DRAFT_OP = 'newsletter.create_draft';

const ALLOWED_CAMPAIGN_STATUSES = new Set([
  'draft',
  'scheduled',
  'running',
  'paused',
  'finished',
  'cancelled',
]);

const ALLOWED_LIST_TYPES = new Set(['public', 'private', 'temporary']);
const ALLOWED_LIST_STATUSES = new Set(['active', 'archived']);
const ALLOWED_CONTENT_TYPES = new Set(['markdown', 'html', 'richtext', 'plain']);

export const LISTMONK_NEWSLETTER_OPERATIONS = [
  {
    name: NEWSLETTER_LIST_CAMPAIGNS_OP,
    displayName: 'List listmonk campaigns',
    description:
      'Reads live campaign summaries (subject, status, target lists, delivery/open/click counts; zero subscriber PII) from your connected listmonk server via GET /api/campaigns.',
    effect: 'read' as const,
    supportsCancel: false,
    retryPolicy: 'none' as const,
    inputSchemaJson: JSON.stringify({
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['draft', 'scheduled', 'running', 'paused', 'finished', 'cancelled'],
        },
        query: { type: 'string', minLength: 1, maxLength: 200 },
        page: { type: 'integer', minimum: 1, maximum: 100 },
        perPage: { type: 'integer', minimum: 1, maximum: 50 },
      },
      required: [],
      additionalProperties: false,
    }),
    outputSchemaJson: JSON.stringify({ type: 'object' }),
  },
  {
    name: NEWSLETTER_LIST_AUDIENCES_OP,
    displayName: 'List listmonk audiences',
    description:
      'Reads live mailing lists and aggregate subscriber counts from your connected listmonk server via GET /api/lists. Strictly returns aggregate counts only with zero individual subscriber PII.',
    effect: 'read' as const,
    supportsCancel: false,
    retryPolicy: 'none' as const,
    inputSchemaJson: JSON.stringify({
      type: 'object',
      properties: {
        query: { type: 'string', minLength: 1, maxLength: 200 },
        type: { type: 'string', enum: ['public', 'private', 'temporary'] },
        status: { type: 'string', enum: ['active', 'archived'] },
        page: { type: 'integer', minimum: 1, maximum: 100 },
        perPage: { type: 'integer', minimum: 1, maximum: 100 },
      },
      required: [],
      additionalProperties: false,
    }),
    outputSchemaJson: JSON.stringify({ type: 'object' }),
  },
  {
    name: NEWSLETTER_CREATE_DRAFT_OP,
    displayName: 'Create listmonk newsletter draft',
    description:
      'Creates a draft regular newsletter campaign on your connected listmonk server via POST /api/campaigns. Strictly draft-only: never schedules or sends campaigns.',
    effect: 'write' as const,
    supportsCancel: false,
    retryPolicy: 'none' as const,
    inputSchemaJson: JSON.stringify({
      type: 'object',
      properties: {
        name: { type: 'string', minLength: 1, maxLength: 200 },
        subject: { type: 'string', minLength: 1, maxLength: 300 },
        body: { type: 'string', minLength: 1, maxLength: 100000 },
        listIds: {
          type: 'array',
          items: { type: 'integer', minimum: 1 },
          minItems: 1,
          maxItems: 50,
        },
        contentType: { type: 'string', enum: ['markdown', 'html', 'richtext', 'plain'] },
        fromEmail: { type: 'string', minLength: 3, maxLength: 200 },
        templateId: { type: 'integer', minimum: 1 },
        tags: {
          type: 'array',
          items: { type: 'string', minLength: 1, maxLength: 60 },
          maxItems: 20,
        },
        altbody: { type: 'string', maxLength: 50000 },
      },
      required: ['name', 'subject', 'body', 'listIds'],
      additionalProperties: false,
    }),
    outputSchemaJson: JSON.stringify({ type: 'object' }),
  },
] as const;

export type ListmonkNewsletterOperationName =
  (typeof LISTMONK_NEWSLETTER_OPERATIONS)[number]['name'];
const OPERATION_NAMES = new Set<string>(LISTMONK_NEWSLETTER_OPERATIONS.map((op) => op.name));

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function parseJsonObjectInput(rawInputJson: string): Record<string, unknown> {
  const trimmed = rawInputJson.trim();
  if (!trimmed) {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error('LISTMONK_INVALID_INPUT');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('LISTMONK_INVALID_INPUT');
  }
  return parsed as Record<string, unknown>;
}

function assertOnlyAllowedKeys(input: Record<string, unknown>, allowed: readonly string[]): void {
  const allowedSet = new Set(allowed);
  for (const key of Object.keys(input)) {
    if (!allowedSet.has(key)) {
      throw new Error('LISTMONK_INVALID_INPUT');
    }
  }
}

function parseOptionalInt(
  raw: unknown,
  defaultValue: number,
  min: number,
  max: number,
): number {
  if (raw === undefined) {
    return defaultValue;
  }
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < min || raw > max) {
    throw new Error('LISTMONK_INVALID_INPUT');
  }
  return raw;
}

function parseOptionalQueryString(raw: unknown, maxLength = 200): string | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (typeof raw !== 'string') {
    throw new Error('LISTMONK_INVALID_INPUT');
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > maxLength || hasControlChars(trimmed)) {
    throw new Error('LISTMONK_INVALID_INPUT');
  }
  return trimmed;
}

function mapCampaignSummary(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const item = raw as Record<string, unknown>;
  const id = typeof item.id === 'number' && Number.isSafeInteger(item.id) ? item.id : null;
  if (id === null) {
    return null;
  }
  const lists = Array.isArray(item.lists)
    ? item.lists
        .filter((l): l is Record<string, unknown> => Boolean(l) && typeof l === 'object')
        .map((l) => ({
          id: typeof l.id === 'number' ? l.id : 0,
          name: typeof l.name === 'string' ? l.name : '',
        }))
        .filter((l) => l.id > 0 || Boolean(l.name))
    : [];

  const tags = Array.isArray(item.tags)
    ? item.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
    : [];

  return {
    id,
    uuid: typeof item.uuid === 'string' ? item.uuid : null,
    name: typeof item.name === 'string' ? item.name : '',
    subject: typeof item.subject === 'string' ? item.subject : '',
    status: typeof item.status === 'string' ? item.status : 'draft',
    type: typeof item.type === 'string' ? item.type : 'regular',
    contentType: typeof item.content_type === 'string' ? item.content_type : 'markdown',
    fromEmail: typeof item.from_email === 'string' ? item.from_email : null,
    lists,
    tags,
    views: typeof item.views === 'number' ? item.views : 0,
    clicks: typeof item.clicks === 'number' ? item.clicks : 0,
    bounces: typeof item.bounces === 'number' ? item.bounces : 0,
    sent: typeof item.sent === 'number' ? item.sent : 0,
    toSend: typeof item.to_send === 'number' ? item.to_send : 0,
    createdAt: typeof item.created_at === 'string' ? item.created_at : null,
    updatedAt: typeof item.updated_at === 'string' ? item.updated_at : null,
    startedAt: typeof item.started_at === 'string' ? item.started_at : null,
    sendAt: typeof item.send_at === 'string' ? item.send_at : null,
  };
}

/**
 * Strictly maps mailing list metadata + aggregate subscriber counts ONLY.
 * Guarantees zero individual subscriber email addresses or PII are ever emitted.
 */
function mapAudienceSummary(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const item = raw as Record<string, unknown>;
  const id = typeof item.id === 'number' && Number.isSafeInteger(item.id) ? item.id : null;
  if (id === null) {
    return null;
  }

  const tags = Array.isArray(item.tags)
    ? item.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
    : [];

  const rawStatuses =
    item.subscriber_statuses
    && typeof item.subscriber_statuses === 'object'
    && !Array.isArray(item.subscriber_statuses)
      ? (item.subscriber_statuses as Record<string, unknown>)
      : {};
  const subscriberStatuses: Record<string, number> = {};
  for (const [k, v] of Object.entries(rawStatuses)) {
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
      subscriberStatuses[k] = Math.trunc(v);
    }
  }

  return {
    id,
    uuid: typeof item.uuid === 'string' ? item.uuid : null,
    name: typeof item.name === 'string' ? item.name : '',
    type: typeof item.type === 'string' ? item.type : 'private',
    optin: typeof item.optin === 'string' ? item.optin : 'single',
    status: typeof item.status === 'string' ? item.status : 'active',
    description: typeof item.description === 'string' ? item.description.slice(0, 500) : '',
    tags,
    subscriberCount:
      typeof item.subscriber_count === 'number' && Number.isFinite(item.subscriber_count)
        ? Math.max(0, Math.trunc(item.subscriber_count))
        : 0,
    subscriberStatuses,
    createdAt: typeof item.created_at === 'string' ? item.created_at : null,
    updatedAt: typeof item.updated_at === 'string' ? item.updated_at : null,
  };
}

export class ListmonkNewsletterCompanion {
  private readonly lifetime = new AbortController();
  private target?: string;
  private readonly active = new Map<string, AbortController>();

  constructor(
    private readonly integration: ListmonkNewsletterIntegrationClient,
    private readonly connectionStore: ListmonkConnectionStore,
    private readonly allowlist: ListmonkServerOriginAllowlist,
    private readonly fetchImpl?: typeof fetch,
  ) {}

  getTargetRef(): string | undefined {
    return this.target;
  }

  async serve(): Promise<void> {
    const registration = await this.integration.registerProvider({
      integrationId: LISTMONK_NEWSLETTER_INTEGRATION_ID,
      displayName: LISTMONK_NEWSLETTER_INTEGRATION_DISPLAY_NAME,
      operations: [...LISTMONK_NEWSLETTER_OPERATIONS],
      skill:
        'List live campaigns, list audience mailing lists (aggregate subscriber counts only, zero subscriber PII), and create draft regular newsletter campaigns on the user-connected listmonk server. Never sends campaigns and fails closed when disconnected.',
    });
    this.target = registration.targetRef;

    try {
      while (!this.lifetime.signal.aborted) {
        const batch = await this.integration.pollProvider({ waitMs: 25_000 });
        if (this.lifetime.signal.aborted) {
          break;
        }
        for (const canceledCallId of batch.canceledCallIds) {
          this.active.get(canceledCallId)?.abort();
        }
        for (const call of batch.calls) {
          void this.handleCall(call).catch(() => {
            // Invalidated sessions cannot deliver completions.
          });
        }
      }
    } finally {
      this.stop();
      if (this.target) {
        try {
          await this.integration.unregisterProvider({ targetRef: this.target });
        } catch {
          // Ignore unregister failure after session invalidation or shutdown.
        }
      }
    }
  }

  stop(): void {
    this.lifetime.abort();
    for (const controller of this.active.values()) {
      controller.abort();
    }
  }

  private async requestConnectedListmonk<T>(options: {
    readonly apiPathWithQuery: string;
    readonly method: 'GET' | 'POST';
    readonly body?: Record<string, unknown>;
    readonly signal: AbortSignal;
  }): Promise<{
    readonly serverLabel: string;
    readonly data: T;
  }> {
    const profile = this.connectionStore.get();
    if (!profile) {
      throw new Error('LISTMONK_NOT_CONNECTED');
    }

    const proxyBase = encodeListmonkProxyBaseUrl(
      profile.serverUrl,
      INTERNAL_LISTMONK_COMPANION_ORIGIN,
    );
    const normalizedPath = options.apiPathWithQuery.startsWith('/')
      ? options.apiPathWithQuery
      : `/${options.apiPathWithQuery}`;
    const requestUrl = `${proxyBase}${normalizedPath}`;

    const headers: Record<string, string> = {
      accept: 'application/json',
      origin: INTERNAL_LISTMONK_COMPANION_ORIGIN,
    };
    let serializedBody: string | undefined;
    if (options.body !== undefined) {
      headers['content-type'] = 'application/json';
      serializedBody = JSON.stringify(options.body);
    }

    const req = new Request(requestUrl, {
      method: options.method,
      headers,
      ...(serializedBody !== undefined ? { body: serializedBody } : {}),
      signal: options.signal,
    });

    const resp = await handleListmonkProxyRequest(req, {
      allowlist: this.allowlist,
      fetchImpl: this.fetchImpl,
      getActiveAuthHeaders: (origin) => this.connectionStore.getAuthHeadersForOrigin(origin),
      getActiveServerBasePath: (origin) => this.connectionStore.getBasePathnameForOrigin(origin),
      rendererOrigin: INTERNAL_LISTMONK_COMPANION_ORIGIN,
      signal: options.signal,
      timeoutMs: 15_000,
    });

    if (!resp.ok) {
      throw new Error(`LISTMONK_UPSTREAM_${resp.status}`);
    }

    const payload = (await resp.json()) as { data?: T };
    return {
      serverLabel: profile.serverLabel,
      data: (payload?.data ?? payload) as T,
    };
  }

  async executeOperation(
    operation: ListmonkNewsletterOperationName,
    rawInputJson: string,
    signal: AbortSignal,
  ): Promise<Record<string, unknown>> {
    const input = parseJsonObjectInput(rawInputJson);
    signal.throwIfAborted();

    const profile = this.connectionStore.get();
    if (!profile) {
      throw new Error('LISTMONK_NOT_CONNECTED');
    }

    switch (operation) {
      case NEWSLETTER_LIST_CAMPAIGNS_OP: {
        assertOnlyAllowedKeys(input, ['status', 'query', 'page', 'perPage']);

        let status: string | undefined;
        if (input.status !== undefined) {
          if (typeof input.status !== 'string' || !ALLOWED_CAMPAIGN_STATUSES.has(input.status)) {
            throw new Error('LISTMONK_INVALID_INPUT');
          }
          status = input.status;
        }
        const query = parseOptionalQueryString(input.query, 200);
        const page = parseOptionalInt(input.page, 1, 1, 100);
        const perPage = parseOptionalInt(input.perPage, 20, 1, 50);

        const params = new URLSearchParams({
          no_body: 'true',
          page: String(page),
          per_page: String(perPage),
        });
        if (status) {
          params.set('status', status);
        }
        if (query) {
          params.set('query', query);
        }

        const { serverLabel, data } = await this.requestConnectedListmonk<{
          readonly results?: unknown;
          readonly total?: unknown;
          readonly page?: unknown;
          readonly per_page?: unknown;
        }>({
          apiPathWithQuery: `/api/campaigns?${params.toString()}`,
          method: 'GET',
          signal,
        });

        const rawResults = Array.isArray(data?.results) ? data.results : [];
        const campaigns = rawResults
          .map(mapCampaignSummary)
          .filter((entry): entry is Record<string, unknown> => entry !== null);

        return {
          serverLabel,
          total: typeof data?.total === 'number' ? data.total : campaigns.length,
          page: typeof data?.page === 'number' ? data.page : page,
          perPage: typeof data?.per_page === 'number' ? data.per_page : perPage,
          campaigns,
        };
      }

      case NEWSLETTER_LIST_AUDIENCES_OP: {
        assertOnlyAllowedKeys(input, ['query', 'type', 'status', 'page', 'perPage']);

        const query = parseOptionalQueryString(input.query, 200);
        let listType: string | undefined;
        if (input.type !== undefined) {
          if (typeof input.type !== 'string' || !ALLOWED_LIST_TYPES.has(input.type)) {
            throw new Error('LISTMONK_INVALID_INPUT');
          }
          listType = input.type;
        }
        let status: string | undefined;
        if (input.status !== undefined) {
          if (typeof input.status !== 'string' || !ALLOWED_LIST_STATUSES.has(input.status)) {
            throw new Error('LISTMONK_INVALID_INPUT');
          }
          status = input.status;
        }
        const page = parseOptionalInt(input.page, 1, 1, 100);
        const perPage = parseOptionalInt(input.perPage, 50, 1, 100);

        const params = new URLSearchParams({
          page: String(page),
          per_page: String(perPage),
        });
        if (query) {
          params.set('query', query);
        }
        if (listType) {
          params.set('type', listType);
        }
        if (status) {
          params.set('status', status);
        }

        const { serverLabel, data } = await this.requestConnectedListmonk<{
          readonly results?: unknown;
          readonly total?: unknown;
          readonly page?: unknown;
          readonly per_page?: unknown;
        }>({
          apiPathWithQuery: `/api/lists?${params.toString()}`,
          method: 'GET',
          signal,
        });

        const rawResults = Array.isArray(data?.results) ? data.results : [];
        const audiences = rawResults
          .map(mapAudienceSummary)
          .filter((entry): entry is Record<string, unknown> => entry !== null);

        const totalSubscribers = audiences.reduce(
          (sum, item) => sum + (typeof item.subscriberCount === 'number' ? item.subscriberCount : 0),
          0,
        );

        return {
          serverLabel,
          total: typeof data?.total === 'number' ? data.total : audiences.length,
          page: typeof data?.page === 'number' ? data.page : page,
          perPage: typeof data?.per_page === 'number' ? data.per_page : perPage,
          aggregateSubscribersAcrossLists: totalSubscribers,
          piiExcluded: true,
          audiences,
        };
      }

      case NEWSLETTER_CREATE_DRAFT_OP: {
        assertOnlyAllowedKeys(input, [
          'name',
          'subject',
          'body',
          'listIds',
          'contentType',
          'fromEmail',
          'templateId',
          'tags',
          'altbody',
        ]);

        if (typeof input.name !== 'string' || typeof input.subject !== 'string' || typeof input.body !== 'string') {
          throw new Error('LISTMONK_INVALID_INPUT');
        }
        const name = input.name.trim();
        const subject = input.subject.trim();
        const body = input.body.trim();
        if (
          !name
          || name.length > 200
          || hasControlChars(name)
          || !subject
          || subject.length > 300
          || hasControlChars(subject)
          || !body
          || body.length > 100_000
        ) {
          throw new Error('LISTMONK_INVALID_INPUT');
        }

        if (!Array.isArray(input.listIds) || input.listIds.length < 1 || input.listIds.length > 50) {
          throw new Error('LISTMONK_INVALID_INPUT');
        }
        const listIds: number[] = [];
        const seenIds = new Set<number>();
        for (const rawId of input.listIds) {
          if (typeof rawId !== 'number' || !Number.isSafeInteger(rawId) || rawId < 1) {
            throw new Error('LISTMONK_INVALID_INPUT');
          }
          if (!seenIds.has(rawId)) {
            seenIds.add(rawId);
            listIds.push(rawId);
          }
        }

        let contentType = 'markdown';
        if (input.contentType !== undefined) {
          if (typeof input.contentType !== 'string' || !ALLOWED_CONTENT_TYPES.has(input.contentType)) {
            throw new Error('LISTMONK_INVALID_INPUT');
          }
          contentType = input.contentType;
        }

        let fromEmail: string | undefined;
        if (input.fromEmail !== undefined) {
          if (typeof input.fromEmail !== 'string') {
            throw new Error('LISTMONK_INVALID_INPUT');
          }
          const trimmedFrom = input.fromEmail.trim();
          if (
            trimmedFrom.length < 3
            || trimmedFrom.length > 200
            || hasControlChars(trimmedFrom)
            || !trimmedFrom.includes('@')
          ) {
            throw new Error('LISTMONK_INVALID_INPUT');
          }
          fromEmail = trimmedFrom;
        }

        let templateId: number | undefined;
        if (input.templateId !== undefined) {
          if (
            typeof input.templateId !== 'number'
            || !Number.isSafeInteger(input.templateId)
            || input.templateId < 1
          ) {
            throw new Error('LISTMONK_INVALID_INPUT');
          }
          templateId = input.templateId;
        }

        let tags: string[] | undefined;
        if (input.tags !== undefined) {
          if (!Array.isArray(input.tags) || input.tags.length > 20) {
            throw new Error('LISTMONK_INVALID_INPUT');
          }
          tags = [];
          for (const rawTag of input.tags) {
            if (typeof rawTag !== 'string') {
              throw new Error('LISTMONK_INVALID_INPUT');
            }
            const cleanTag = rawTag.trim();
            if (!cleanTag || cleanTag.length > 60 || hasControlChars(cleanTag)) {
              throw new Error('LISTMONK_INVALID_INPUT');
            }
            tags.push(cleanTag);
          }
        }

        let altbody: string | undefined;
        if (input.altbody !== undefined) {
          if (typeof input.altbody !== 'string' || input.altbody.length > 50_000) {
            throw new Error('LISTMONK_INVALID_INPUT');
          }
          altbody = input.altbody;
        }

        const payload: Record<string, unknown> = {
          name,
          subject,
          body,
          lists: listIds,
          type: 'regular',
          content_type: contentType,
          messenger: 'email',
        };
        if (fromEmail) {
          payload.from_email = fromEmail;
        }
        if (templateId !== undefined) {
          payload.template_id = templateId;
        }
        if (tags && tags.length > 0) {
          payload.tags = tags;
        }
        if (altbody !== undefined && altbody.length > 0) {
          payload.altbody = altbody;
        }

        const { serverLabel, data } = await this.requestConnectedListmonk<Record<string, unknown>>({
          apiPathWithQuery: '/api/campaigns',
          method: 'POST',
          body: payload,
          signal,
        });

        const created = mapCampaignSummary(data);
        if (!created) {
          throw new Error('LISTMONK_UPSTREAM_INVALID_RESPONSE');
        }

        return {
          serverLabel,
          created: true,
          draftOnly: true,
          campaign: created,
        };
      }
    }
  }

  private async dispatch(
    call: NimiIntegrationProviderCall,
    signal: AbortSignal,
  ): Promise<Record<string, unknown>> {
    if (call.targetRef !== this.target || !call.consumerRef || !OPERATION_NAMES.has(call.operation)) {
      throw new Error('LISTMONK_OPERATION_UNAVAILABLE');
    }
    return this.executeOperation(
      call.operation as ListmonkNewsletterOperationName,
      call.inputJson,
      signal,
    );
  }

  private async handleCall(call: NimiIntegrationProviderCall): Promise<void> {
    const controller = new AbortController();
    this.active.set(call.callId, controller);
    try {
      let resultJson = '';
      let errorCode = '';
      try {
        resultJson = JSON.stringify(await this.dispatch(call, controller.signal));
      } catch (error) {
        errorCode =
          error instanceof Error && /^LISTMONK_[A-Z0-9_]+$/u.test(error.message)
            ? error.message
            : 'LISTMONK_REQUEST_FAILED';
      }
      if (controller.signal.aborted || this.lifetime.signal.aborted) {
        return;
      }
      await this.integration.completeProvider({
        callId: call.callId,
        resultJson,
        errorCode,
      });
    } finally {
      this.active.delete(call.callId);
    }
  }
}
