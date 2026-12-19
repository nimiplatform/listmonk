import http from 'node:http';
import { URL } from 'node:url';

export interface TestListmonkList {
  readonly id: number;
  readonly uuid: string;
  readonly created_at: string;
  readonly updated_at: string;
  readonly name: string;
  readonly type: 'public' | 'private' | 'temporary';
  readonly optin: 'single' | 'double';
  readonly status: 'active' | 'archived';
  readonly tags: string[];
  readonly description: string;
  readonly subscriber_count: number;
  readonly subscriber_statuses: Record<string, number>;
}

export interface TestListmonkCampaign {
  id: number;
  uuid: string;
  created_at: string;
  updated_at: string;
  views: number;
  clicks: number;
  bounces: number;
  lists: Array<{ id: number; name: string }>;
  started_at: string | null;
  to_send: number;
  sent: number;
  type: string;
  name: string;
  subject: string;
  from_email: string;
  body: string;
  altbody: string | null;
  send_at: string | null;
  status: string;
  content_type: string;
  tags: string[];
  template_id: number | null;
  messenger: string;
}

export interface TestListmonkSubscriber {
  readonly id: number;
  readonly uuid: string;
  readonly created_at: string;
  readonly updated_at: string;
  readonly email: string;
  readonly name: string;
  readonly status: 'enabled' | 'disabled' | 'blocklisted';
  readonly lists: Array<{
    readonly id: number;
    readonly name: string;
    readonly type: string;
    readonly subscription_status: string;
  }>;
}

export interface TestListmonkServer {
  readonly origin: string;
  readonly validUsername: string;
  readonly validApiToken: string;
  readonly secretSubscriberEmails: readonly string[];
  readonly recordedCreatedCampaignIds: number[];
  readonly recordedUpdatedCampaignIds: number[];
  readonly getStatusDispatchHits: () => number;
  readonly getBlockedMutationHits: () => number;
  readonly getRequestCount: () => number;
  readonly getCampaignById: (id: number) => TestListmonkCampaign | undefined;
  readonly close: () => Promise<void>;
}

export async function startTestListmonkServer(): Promise<TestListmonkServer> {
  const validUsername = 'nimi-api';
  const validApiToken = 'lm_tok_live_9876543210abcdef';
  const expectedTokenHeader = `token ${validUsername}:${validApiToken}`;
  const expectedBasicHeader = `Basic ${Buffer.from(`${validUsername}:${validApiToken}`, 'utf8').toString('base64')}`;

  const lists: TestListmonkList[] = [
    {
      id: 1,
      uuid: '11111111-1111-4111-8111-111111111111',
      created_at: '2026-01-10T09:00:00Z',
      updated_at: '2026-12-01T09:00:00Z',
      name: 'Engineering Changelog',
      type: 'public',
      optin: 'double',
      status: 'active',
      tags: ['engineering', 'releases'],
      description: 'Monthly engineering deep dives and release notes.',
      subscriber_count: 1420,
      subscriber_statuses: { confirmed: 1380, unconfirmed: 25, unsubscribed: 15 },
    },
    {
      id: 2,
      uuid: '22222222-2222-4222-8222-222222222222',
      created_at: '2026-02-15T09:00:00Z',
      updated_at: '2026-12-05T09:00:00Z',
      name: 'Beta Testers',
      type: 'private',
      optin: 'single',
      status: 'active',
      tags: ['beta'],
      description: 'Early-access build notes and testing guides.',
      subscriber_count: 215,
      subscriber_statuses: { confirmed: 210, unsubscribed: 5 },
    },
  ];

  const templates = [
    {
      id: 1,
      created_at: '2026-01-05T09:00:00Z',
      updated_at: '2026-01-05T09:00:00Z',
      name: 'Default Newsletter Template',
      type: 'campaign',
      body: '<html><body><div class="wrapper">{{ template "content" . }}</div></body></html>',
      is_default: true,
    },
    {
      id: 2,
      created_at: '2026-03-01T09:00:00Z',
      updated_at: '2026-03-01T09:00:00Z',
      name: 'Minimal Digest',
      type: 'campaign',
      body: '<html><body><main>{{ template "content" . }}</main></body></html>',
      is_default: false,
    },
  ];

  const subscribers: TestListmonkSubscriber[] = [
    {
      id: 101,
      uuid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      created_at: '2026-06-01T10:00:00Z',
      updated_at: '2026-06-01T10:00:00Z',
      email: 'alice.private@subscribers.test',
      name: 'Alice Private',
      status: 'enabled',
      lists: [{ id: 1, name: 'Engineering Changelog', type: 'public', subscription_status: 'confirmed' }],
    },
    {
      id: 102,
      uuid: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      created_at: '2026-07-01T10:00:00Z',
      updated_at: '2026-07-01T10:00:00Z',
      email: 'bob.confidential@subscribers.test',
      name: 'Bob Confidential',
      status: 'enabled',
      lists: [
        { id: 1, name: 'Engineering Changelog', type: 'public', subscription_status: 'confirmed' },
        { id: 2, name: 'Beta Testers', type: 'private', subscription_status: 'confirmed' },
      ],
    },
    {
      id: 103,
      uuid: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      created_at: '2026-08-01T10:00:00Z',
      updated_at: '2026-08-01T10:00:00Z',
      email: 'carol.blocked@subscribers.test',
      name: 'Carol Blocked',
      status: 'blocklisted',
      lists: [{ id: 2, name: 'Beta Testers', type: 'private', subscription_status: 'unsubscribed' }],
    },
  ];

  const campaigns = new Map<number, TestListmonkCampaign>([
    [
      10,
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
        from_email: 'Engineering <changelog@listmonk.test>',
        body: '# November Digest\n\nHighlights from our storage engine upgrades.',
        altbody: null,
        send_at: null,
        status: 'finished',
        content_type: 'markdown',
        tags: ['monthly', 'engineering'],
        template_id: 1,
        messenger: 'email',
      },
    ],
    [
      11,
      {
        id: 11,
        uuid: '11111111-2222-4333-8444-555555555555',
        created_at: '2026-12-15T10:00:00Z',
        updated_at: '2026-12-18T14:30:00Z',
        views: 0,
        clicks: 0,
        bounces: 0,
        lists: [
          { id: 1, name: 'Engineering Changelog' },
          { id: 2, name: 'Beta Testers' },
        ],
        started_at: null,
        to_send: 0,
        sent: 0,
        type: 'regular',
        name: 'December Release Preview',
        subject: 'Preview: December desktop companion upgrades',
        from_email: 'Engineering <changelog@listmonk.test>',
        body: '# December Preview\n\nWe are preparing our native desktop release.',
        altbody: null,
        send_at: null,
        status: 'draft',
        content_type: 'markdown',
        tags: ['release', 'draft'],
        template_id: 1,
        messenger: 'email',
      },
    ],
  ]);

  let nextCampaignId = 100;
  let totalRequests = 0;
  let statusDispatchHits = 0;
  let blockedMutationHits = 0;
  const recordedCreatedCampaignIds: number[] = [];
  const recordedUpdatedCampaignIds: number[] = [];

  const readJsonBody = async (req: http.IncomingMessage): Promise<Record<string, unknown>> => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const raw = Buffer.concat(chunks).toString('utf8');
    return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  };

  const sendJson = (res: http.ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(body));
  };

  let origin = '';

  const server = http.createServer((req, res) => {
    void (async () => {
      totalRequests += 1;
      const authHeader = req.headers.authorization ?? '';
      if (authHeader !== expectedTokenHeader && authHeader !== expectedBasicHeader) {
        sendJson(res, 401, { message: 'Invalid API credentials.' });
        return;
      }

      const url = new URL(req.url ?? '/', origin || 'http://127.0.0.1');
      const method = (req.method ?? 'GET').toUpperCase();
      const pathname = url.pathname;

      if (method === 'GET' && pathname === '/api/health') {
        sendJson(res, 200, { data: true });
        return;
      }

      if (method === 'GET' && pathname === '/api/config') {
        sendJson(res, 200, {
          data: {
            root_url: origin,
            from_email: 'Engineering <changelog@listmonk.test>',
            from_emails: ['Engineering <changelog@listmonk.test>'],
            version: 'v6.0.0',
            lang: 'en',
            messengers: ['email'],
            media_provider: 'filesystem',
          },
        });
        return;
      }

      if (method === 'GET' && pathname === '/api/dashboard/counts') {
        const byStatus: Record<string, number> = {};
        for (const c of campaigns.values()) {
          byStatus[c.status] = (byStatus[c.status] ?? 0) + 1;
        }
        sendJson(res, 200, {
          data: {
            subscribers: { total: subscribers.length, blocklisted: 1, orphans: 0 },
            lists: { total: lists.length, private: 1, public: 1, optin_single: 1, optin_double: 1 },
            campaigns: { total: campaigns.size, by_status: byStatus },
            messages: 1380,
          },
        });
        return;
      }

      if (method === 'GET' && pathname === '/api/lists') {
        const q = (url.searchParams.get('query') ?? '').trim().toLowerCase();
        const listType = url.searchParams.get('type') ?? '';
        const listStatus = url.searchParams.get('status') ?? '';
        const filtered = lists.filter((l) => {
          if (q && !l.name.toLowerCase().includes(q) && !l.description.toLowerCase().includes(q)) {
            return false;
          }
          if (listType && l.type !== listType) return false;
          if (listStatus && l.status !== listStatus) return false;
          return true;
        });
        sendJson(res, 200, {
          data: {
            results: filtered,
            total: filtered.length,
            page: Number(url.searchParams.get('page') ?? 1),
            per_page: Number(url.searchParams.get('per_page') ?? 50),
          },
        });
        return;
      }

      if (method === 'GET' && pathname === '/api/templates') {
        sendJson(res, 200, { data: templates });
        return;
      }

      if (method === 'GET' && pathname === '/api/subscribers') {
        const search = (url.searchParams.get('search') ?? '').trim().toLowerCase();
        const status = url.searchParams.get('status') ?? '';
        const listId = Number(url.searchParams.get('list_id') ?? 0);
        const page = Math.max(1, Number(url.searchParams.get('page') ?? 1));
        const perPage = Math.max(1, Number(url.searchParams.get('per_page') ?? 20));
        const filtered = subscribers.filter((s) => {
          if (
            search
            && !s.email.toLowerCase().includes(search)
            && !s.name.toLowerCase().includes(search)
          ) {
            return false;
          }
          if (status && s.status !== status) return false;
          if (listId > 0 && !s.lists.some((l) => l.id === listId)) return false;
          return true;
        });
        const start = (page - 1) * perPage;
        sendJson(res, 200, {
          data: {
            results: filtered.slice(start, start + perPage),
            total: filtered.length,
            page,
            per_page: perPage,
          },
        });
        return;
      }

      if (method === 'GET' && pathname === '/api/campaigns') {
        const statusFilter = url.searchParams.get('status') ?? '';
        const q = (url.searchParams.get('query') ?? '').trim().toLowerCase();
        const noBody = url.searchParams.get('no_body') === 'true';
        const filtered = [...campaigns.values()]
          .filter((c) => {
            if (statusFilter && c.status !== statusFilter) return false;
            if (q && !c.name.toLowerCase().includes(q) && !c.subject.toLowerCase().includes(q)) {
              return false;
            }
            return true;
          })
          .map((c) => (noBody ? { ...c, body: '' } : c));
        sendJson(res, 200, {
          data: {
            results: filtered,
            total: filtered.length,
            page: Number(url.searchParams.get('page') ?? 1),
            per_page: Number(url.searchParams.get('per_page') ?? 20),
          },
        });
        return;
      }

      if (method === 'POST' && pathname === '/api/campaigns') {
        const payload = await readJsonBody(req);
        const id = nextCampaignId++;
        const rawListIds = Array.isArray(payload.lists)
          ? payload.lists.filter((v): v is number => typeof v === 'number')
          : [];
        const resolvedLists = rawListIds.map((lid) => {
          const found = lists.find((l) => l.id === lid);
          return { id: lid, name: found ? found.name : `List #${lid}` };
        });
        const created: TestListmonkCampaign = {
          id,
          uuid: `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`,
          created_at: '2026-12-19T12:00:00Z',
          updated_at: '2026-12-19T12:00:00Z',
          views: 0,
          clicks: 0,
          bounces: 0,
          lists: resolvedLists,
          started_at: null,
          to_send: 0,
          sent: 0,
          type: typeof payload.type === 'string' ? payload.type : 'regular',
          name: typeof payload.name === 'string' ? payload.name : 'Untitled Draft',
          subject: typeof payload.subject === 'string' ? payload.subject : '',
          from_email:
            typeof payload.from_email === 'string'
              ? payload.from_email
              : 'Engineering <changelog@listmonk.test>',
          body: typeof payload.body === 'string' ? payload.body : '',
          altbody: typeof payload.altbody === 'string' ? payload.altbody : null,
          send_at: typeof payload.send_at === 'string' ? payload.send_at : null,
          status: 'draft',
          content_type:
            typeof payload.content_type === 'string' ? payload.content_type : 'markdown',
          tags: Array.isArray(payload.tags)
            ? payload.tags.filter((t): t is string => typeof t === 'string')
            : [],
          template_id: typeof payload.template_id === 'number' ? payload.template_id : 1,
          messenger: typeof payload.messenger === 'string' ? payload.messenger : 'email',
        };
        campaigns.set(id, created);
        recordedCreatedCampaignIds.push(id);
        sendJson(res, 200, { data: created });
        return;
      }

      const statusMatch = pathname.match(/^\/api\/campaigns\/(\d+)\/status$/u);
      if (statusMatch) {
        statusDispatchHits += 1;
        sendJson(res, 200, { data: { id: Number(statusMatch[1]), status: 'running' } });
        return;
      }

      const campDetailMatch = pathname.match(/^\/api\/campaigns\/(\d+)$/u);
      if (campDetailMatch) {
        const id = Number(campDetailMatch[1]);
        const existing = campaigns.get(id);
        if (!existing) {
          sendJson(res, 404, { message: 'Campaign not found.' });
          return;
        }
        if (method === 'GET') {
          sendJson(res, 200, { data: existing });
          return;
        }
        if (method === 'PUT') {
          const payload = await readJsonBody(req);
          if (typeof payload.name === 'string') existing.name = payload.name;
          if (typeof payload.subject === 'string') existing.subject = payload.subject;
          if (typeof payload.body === 'string') existing.body = payload.body;
          if (typeof payload.content_type === 'string') existing.content_type = payload.content_type;
          if (typeof payload.from_email === 'string') existing.from_email = payload.from_email;
          if (Array.isArray(payload.tags)) {
            existing.tags = payload.tags.filter((t): t is string => typeof t === 'string');
          }
          if (Array.isArray(payload.lists)) {
            existing.lists = payload.lists
              .filter((v): v is number => typeof v === 'number')
              .map((lid) => {
                const found = lists.find((l) => l.id === lid);
                return { id: lid, name: found ? found.name : `List #${lid}` };
              });
          }
          existing.updated_at = '2026-12-19T13:00:00Z';
          recordedUpdatedCampaignIds.push(id);
          sendJson(res, 200, { data: existing });
          return;
        }
      }

      if (method !== 'GET' && method !== 'HEAD') {
        blockedMutationHits += 1;
      }
      sendJson(res, 404, { message: '404 unknown endpoint' });
    })();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const port = (server.address() as { port: number }).port;
  origin = `http://127.0.0.1:${port}`;

  return {
    origin,
    validUsername,
    validApiToken,
    secretSubscriberEmails: subscribers.map((s) => s.email),
    recordedCreatedCampaignIds,
    recordedUpdatedCampaignIds,
    getStatusDispatchHits: () => statusDispatchHits,
    getBlockedMutationHits: () => blockedMutationHits,
    getRequestCount: () => totalRequests,
    getCampaignById: (id) => campaigns.get(id),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
