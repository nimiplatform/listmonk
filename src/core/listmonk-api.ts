import type {
  ConnectedListmonkSession,
  ListmonkCampaign,
  ListmonkDashboardCounts,
  ListmonkDraftInput,
  ListmonkList,
  ListmonkNimiHostBridge,
  ListmonkPagedResponse,
  ListmonkServerConfig,
  ListmonkSubscriber,
  ListmonkTemplate,
} from './listmonk-types';

export function getListmonkHostBridge(): ListmonkNimiHostBridge | null {
  if (typeof window === 'undefined' || !window.listmonkNimiHost) {
    return null;
  }
  return window.listmonkNimiHost;
}

async function listmonkRequest<T>(
  proxyBaseUrl: string,
  apiPath: string,
  init?: RequestInit,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<T> {
  const normalizedBase = proxyBaseUrl.replace(/\/+$/u, '');
  const normalizedPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  const headers = new Headers(init?.headers);
  if (!headers.has('accept')) {
    headers.set('accept', 'application/json');
  }
  if (init?.body !== undefined && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }

  const res = await fetchImpl(`${normalizedBase}${normalizedPath}`, {
    ...init,
    headers,
  });

  if (!res.ok) {
    let detail = '';
    try {
      const text = (await res.text()).trim();
      if (text) {
        try {
          const parsed = JSON.parse(text) as { message?: unknown; error?: unknown };
          if (typeof parsed.message === 'string' && parsed.message.trim()) {
            detail = parsed.message.trim();
          } else if (typeof parsed.error === 'string' && parsed.error.trim()) {
            detail = parsed.error.trim();
          } else {
            detail = text.slice(0, 200);
          }
        } catch {
          detail = text.slice(0, 200);
        }
      }
    } catch {
      // Ignore error body decode failures.
    }
    throw new Error(
      `listmonk API error (HTTP ${res.status})${detail ? `: ${detail}` : ''}`,
    );
  }

  const payload = (await res.json()) as { data?: T };
  return (payload && typeof payload === 'object' && 'data' in payload ? payload.data : payload) as T;
}

export async function fetchHealth(
  session: Pick<ConnectedListmonkSession, 'proxyBaseUrl'>,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<boolean> {
  const data = await listmonkRequest<unknown>(
    session.proxyBaseUrl,
    '/api/health',
    { method: 'GET' },
    fetchImpl,
  );
  return data !== false;
}

export async function fetchServerConfig(
  session: Pick<ConnectedListmonkSession, 'proxyBaseUrl'>,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<ListmonkServerConfig> {
  const raw = await listmonkRequest<Partial<ListmonkServerConfig>>(
    session.proxyBaseUrl,
    '/api/config',
    { method: 'GET' },
    fetchImpl,
  );
  return {
    root_url: typeof raw?.root_url === 'string' ? raw.root_url : '',
    from_email: typeof raw?.from_email === 'string' ? raw.from_email : '',
    from_emails: Array.isArray(raw?.from_emails)
      ? raw.from_emails.filter((v): v is string => typeof v === 'string')
      : [],
    version: typeof raw?.version === 'string' ? raw.version : '',
    lang: typeof raw?.lang === 'string' ? raw.lang : 'en',
    messengers: Array.isArray(raw?.messengers)
      ? raw.messengers.filter((v): v is string => typeof v === 'string')
      : ['email'],
    media_provider: typeof raw?.media_provider === 'string' ? raw.media_provider : '',
  };
}

export async function fetchDashboardCounts(
  session: Pick<ConnectedListmonkSession, 'proxyBaseUrl'>,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<ListmonkDashboardCounts | null> {
  try {
    return await listmonkRequest<ListmonkDashboardCounts>(
      session.proxyBaseUrl,
      '/api/dashboard/counts',
      { method: 'GET' },
      fetchImpl,
    );
  } catch {
    return null;
  }
}

export async function fetchLists(
  session: Pick<ConnectedListmonkSession, 'proxyBaseUrl'>,
  options: {
    readonly page?: number;
    readonly perPage?: number;
    readonly query?: string;
    readonly type?: string;
    readonly status?: string;
  } = {},
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<ListmonkPagedResponse<ListmonkList>> {
  const params = new URLSearchParams();
  params.set('page', String(options.page ?? 1));
  params.set('per_page', String(options.perPage ?? 50));
  if (options.query?.trim()) {
    params.set('query', options.query.trim());
  }
  if (options.type) {
    params.set('type', options.type);
  }
  if (options.status) {
    params.set('status', options.status);
  }
  const raw = await listmonkRequest<Partial<ListmonkPagedResponse<ListmonkList>>>(
    session.proxyBaseUrl,
    `/api/lists?${params.toString()}`,
    { method: 'GET' },
    fetchImpl,
  );
  return {
    results: Array.isArray(raw?.results) ? raw.results : [],
    total: typeof raw?.total === 'number' ? raw.total : 0,
    page: typeof raw?.page === 'number' ? raw.page : options.page ?? 1,
    per_page: typeof raw?.per_page === 'number' ? raw.per_page : options.perPage ?? 50,
  };
}

export async function fetchCampaigns(
  session: Pick<ConnectedListmonkSession, 'proxyBaseUrl'>,
  options: {
    readonly page?: number;
    readonly perPage?: number;
    readonly query?: string;
    readonly status?: string;
    readonly noBody?: boolean;
    readonly orderBy?: string;
    readonly order?: 'asc' | 'desc';
  } = {},
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<ListmonkPagedResponse<ListmonkCampaign>> {
  const params = new URLSearchParams();
  params.set('page', String(options.page ?? 1));
  params.set('per_page', String(options.perPage ?? 30));
  params.set('no_body', options.noBody === false ? 'false' : 'true');
  if (options.query?.trim()) {
    params.set('query', options.query.trim());
  }
  if (options.status && options.status !== 'all') {
    params.set('status', options.status);
  }
  if (options.orderBy) {
    params.set('order_by', options.orderBy);
  }
  if (options.order) {
    params.set('order', options.order);
  }

  const raw = await listmonkRequest<Partial<ListmonkPagedResponse<ListmonkCampaign>>>(
    session.proxyBaseUrl,
    `/api/campaigns?${params.toString()}`,
    { method: 'GET' },
    fetchImpl,
  );
  return {
    results: Array.isArray(raw?.results) ? raw.results : [],
    total: typeof raw?.total === 'number' ? raw.total : 0,
    page: typeof raw?.page === 'number' ? raw.page : options.page ?? 1,
    per_page: typeof raw?.per_page === 'number' ? raw.per_page : options.perPage ?? 30,
  };
}

export async function fetchCampaignDetail(
  session: Pick<ConnectedListmonkSession, 'proxyBaseUrl'>,
  campaignId: number,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<ListmonkCampaign> {
  if (!Number.isSafeInteger(campaignId) || campaignId < 1) {
    throw new Error('Campaign ID must be a positive integer.');
  }
  return listmonkRequest<ListmonkCampaign>(
    session.proxyBaseUrl,
    `/api/campaigns/${campaignId}`,
    { method: 'GET' },
    fetchImpl,
  );
}

/**
 * Creates a strictly draft regular newsletter campaign on the user's connected listmonk server.
 * Never sets `send_at` or non-draft `status`.
 */
export async function createDraftCampaign(
  session: Pick<ConnectedListmonkSession, 'proxyBaseUrl'>,
  draft: ListmonkDraftInput,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<ListmonkCampaign> {
  const payload = buildDraftPayload(draft);
  return listmonkRequest<ListmonkCampaign>(
    session.proxyBaseUrl,
    '/api/campaigns',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    fetchImpl,
  );
}

/**
 * Updates an existing draft campaign on the user's connected listmonk server.
 * Never sets `send_at` or non-draft `status`.
 */
export async function updateDraftCampaign(
  session: Pick<ConnectedListmonkSession, 'proxyBaseUrl'>,
  campaignId: number,
  draft: ListmonkDraftInput,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<ListmonkCampaign> {
  if (!Number.isSafeInteger(campaignId) || campaignId < 1) {
    throw new Error('Campaign ID must be a positive integer.');
  }
  const payload = buildDraftPayload(draft);
  return listmonkRequest<ListmonkCampaign>(
    session.proxyBaseUrl,
    `/api/campaigns/${campaignId}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
    fetchImpl,
  );
}

function buildDraftPayload(draft: ListmonkDraftInput): Record<string, unknown> {
  const name = draft.name.trim();
  const subject = draft.subject.trim();
  const lists = [...new Set(draft.lists.filter((id) => Number.isSafeInteger(id) && id > 0))];
  if (!name) {
    throw new Error('Campaign name is required.');
  }
  if (!subject) {
    throw new Error('Campaign subject is required.');
  }
  if (lists.length === 0) {
    throw new Error('Select at least one target mailing list.');
  }

  const payload: Record<string, unknown> = {
    name,
    subject,
    body: draft.body,
    lists,
    type: 'regular',
    content_type: draft.content_type || 'markdown',
    messenger: 'email',
  };
  if (draft.from_email?.trim()) {
    payload.from_email = draft.from_email.trim();
  }
  if (typeof draft.template_id === 'number' && Number.isSafeInteger(draft.template_id) && draft.template_id > 0) {
    payload.template_id = draft.template_id;
  }
  if (draft.tags && draft.tags.length > 0) {
    payload.tags = draft.tags.map((t) => t.trim()).filter(Boolean);
  }
  if (draft.altbody?.trim()) {
    payload.altbody = draft.altbody.trim();
  }
  return payload;
}

export async function fetchTemplates(
  session: Pick<ConnectedListmonkSession, 'proxyBaseUrl'>,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<readonly ListmonkTemplate[]> {
  const raw = await listmonkRequest<readonly ListmonkTemplate[]>(
    session.proxyBaseUrl,
    '/api/templates',
    { method: 'GET' },
    fetchImpl,
  );
  return Array.isArray(raw) ? raw : [];
}

export async function fetchSubscribers(
  session: Pick<ConnectedListmonkSession, 'proxyBaseUrl'>,
  options: {
    readonly page?: number;
    readonly perPage?: number;
    readonly search?: string;
    readonly status?: string;
    readonly listId?: number;
  } = {},
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<ListmonkPagedResponse<ListmonkSubscriber>> {
  const params = new URLSearchParams();
  params.set('page', String(options.page ?? 1));
  params.set('per_page', String(options.perPage ?? 20));
  if (options.search?.trim()) {
    params.set('search', options.search.trim());
  }
  if (options.status && options.status !== 'all') {
    params.set('status', options.status);
  }
  if (typeof options.listId === 'number' && Number.isSafeInteger(options.listId) && options.listId > 0) {
    params.set('list_id', String(options.listId));
  }

  const raw = await listmonkRequest<Partial<ListmonkPagedResponse<ListmonkSubscriber>>>(
    session.proxyBaseUrl,
    `/api/subscribers?${params.toString()}`,
    { method: 'GET' },
    fetchImpl,
  );
  return {
    results: Array.isArray(raw?.results) ? raw.results : [],
    total: typeof raw?.total === 'number' ? raw.total : 0,
    page: typeof raw?.page === 'number' ? raw.page : options.page ?? 1,
    per_page: typeof raw?.per_page === 'number' ? raw.per_page : options.perPage ?? 20,
  };
}
