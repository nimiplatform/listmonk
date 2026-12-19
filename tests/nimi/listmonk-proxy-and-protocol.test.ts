import { mkdtemp, readFile, rm } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createDraftCampaign,
  fetchCampaignDetail,
  fetchCampaigns,
  fetchDashboardCounts,
  fetchHealth,
  fetchLists,
  fetchServerConfig,
  fetchSubscribers,
  fetchTemplates,
  updateDraftCampaign,
} from '../../src/core/listmonk-api';
import {
  encodeListmonkProxyBaseUrl,
  handleListmonkProxyRequest,
  INTERNAL_LISTMONK_COMPANION_ORIGIN,
  ListmonkConnectionStore,
  ListmonkServerOriginAllowlist,
  normalizeListmonkServerUrl,
  parseListmonkProxyRequestUrl,
  validateListmonkServerOrigin,
  verifyListmonkServerConnection,
  type ListmonkSecretCipher,
} from '../../src-electron/listmonk-proxy';
import { startTestListmonkServer } from './listmonk-test-server';

const RENDERER_ORIGIN = INTERNAL_LISTMONK_COMPANION_ORIGIN;

describe('listmonk scoped main-process proxy, safety policy & official /api/* wire protocol', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) {
        await fn();
      }
    }
  });

  it('validates listmonk server origins and blocks non-HTTP schemes, cloud metadata, link-local, credentials, and control chars', () => {
    expect(validateListmonkServerOrigin('http://127.0.0.1:9000')).toBe('http://127.0.0.1:9000');
    expect(validateListmonkServerOrigin('http://192.168.1.50:9000/listmonk/')).toBe(
      'http://192.168.1.50:9000',
    );
    expect(validateListmonkServerOrigin('https://newsletter.example.com')).toBe(
      'https://newsletter.example.com',
    );
    expect(validateListmonkServerOrigin('http://[::1]:9000')).toBe('http://[::1]:9000');

    expect(normalizeListmonkServerUrl('https://newsletter.example.com/api/')).toBe(
      'https://newsletter.example.com',
    );
    expect(normalizeListmonkServerUrl('http://192.168.1.50:9000/listmonk/')).toBe(
      'http://192.168.1.50:9000/listmonk',
    );

    expect(() => validateListmonkServerOrigin('file:///C:/Windows/win.ini')).toThrow();
    expect(() => validateListmonkServerOrigin('ftp://192.168.1.10:21')).toThrow();
    expect(() =>
      validateListmonkServerOrigin('http://169.254.169.254/latest/meta-data'),
    ).toThrow(/blocked/i);
    expect(() => validateListmonkServerOrigin('http://[fd00:ec2::254]/latest')).toThrow(
      /blocked/i,
    );
    expect(() =>
      validateListmonkServerOrigin('http://metadata.google.internal/computeMetadata/v1/'),
    ).toThrow(/blocked/i);
    expect(() => validateListmonkServerOrigin('http://[fe80::1]:9000')).toThrow(/blocked/i);
    expect(() => validateListmonkServerOrigin('http://user:pass@127.0.0.1:9000')).toThrow(
      /credentials/i,
    );
    expect(() => validateListmonkServerOrigin('http://127.0.0.1:9000/\u0000evil')).toThrow();
    expect(() => validateListmonkServerOrigin('https://listmonk.invalid/')).toThrow(/blocked/i);
  });

  it('round-trips encoded proxy URLs including reverse-proxy subpaths and IPv6 loopback', () => {
    const encoded = encodeListmonkProxyBaseUrl(
      'http://192.168.1.50:9000/listmonk/',
      RENDERER_ORIGIN,
    );
    expect(encoded).toBe(
      'https://listmonk.invalid/_listmonk_proxy/http/192.168.1.50:9000/listmonk',
    );
    expect(encodeListmonkProxyBaseUrl(encoded, RENDERER_ORIGIN)).toBe(encoded);

    const parsed = parseListmonkProxyRequestUrl(
      new URL(`${encoded}/api/campaigns?status=draft&per_page=20`),
    );
    expect(parsed.targetOrigin).toBe('http://192.168.1.50:9000');
    expect(parsed.targetUrl.href).toBe(
      'http://192.168.1.50:9000/listmonk/api/campaigns?status=draft&per_page=20',
    );

    const ipv6Encoded = encodeListmonkProxyBaseUrl('http://[::1]:9000', RENDERER_ORIGIN);
    const ipv6Parsed = parseListmonkProxyRequestUrl(new URL(`${ipv6Encoded}/api/health`));
    expect(ipv6Parsed.targetOrigin).toBe('http://[::1]:9000');
    expect(ipv6Parsed.targetUrl.href).toBe('http://[::1]:9000/api/health');
  });

  it('exercises full listmonk /api/* wire protocol, safeStorage encryption, draft CRUD, and 403 rejection of /api/campaigns/{id}/status', async () => {
    const lmServer = await startTestListmonkServer();
    cleanups.push(() => lmServer.close());

    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'listmonk-companion-test-'));
    cleanups.push(() => rm(tempDir, { force: true, recursive: true }));

    // 1. Verify live connection (token & basic auth) and reject wrong credentials
    await expect(
      verifyListmonkServerConnection({
        serverUrl: lmServer.origin,
        username: lmServer.validUsername,
        apiToken: 'wrong-token',
        authMode: 'token',
      }),
    ).rejects.toThrow(/HTTP 401/i);

    const verifiedToken = await verifyListmonkServerConnection({
      serverUrl: lmServer.origin,
      username: lmServer.validUsername,
      apiToken: lmServer.validApiToken,
      authMode: 'token',
    });
    expect(verifiedToken.healthy).toBe(true);
    expect(verifiedToken.serverVersion).toBe('v6.0.0');
    expect(verifiedToken.fromEmail).toBe('Engineering <changelog@listmonk.test>');

    const verifiedBasic = await verifyListmonkServerConnection({
      serverUrl: lmServer.origin,
      username: lmServer.validUsername,
      apiToken: lmServer.validApiToken,
      authMode: 'basic',
    });
    expect(verifiedBasic.healthy).toBe(true);

    // 2. Persist credentials with safeStorage cipher under userData/listmonk-companion/connection.json
    const mockSafeStorageCipher: ListmonkSecretCipher = {
      isAvailable: () => true,
      encrypt: (plaintext) => `enc:${Buffer.from(plaintext, 'utf8').toString('base64')}`,
      decrypt: (ciphertext) =>
        Buffer.from(ciphertext.replace(/^enc:/u, ''), 'base64').toString('utf8'),
    };

    const allowlistPath = path.join(tempDir, 'listmonk-companion', 'proxy-allowlist.json');
    const connectionPath = path.join(tempDir, 'listmonk-companion', 'connection.json');
    const allowlist = new ListmonkServerOriginAllowlist(allowlistPath);
    const store = new ListmonkConnectionStore(connectionPath, allowlist, mockSafeStorageCipher);

    await store.save({
      serverUrl: verifiedToken.serverUrl,
      serverLabel: verifiedToken.serverLabel,
      username: verifiedToken.username,
      apiToken: lmServer.validApiToken,
      authMode: 'token',
      serverVersion: verifiedToken.serverVersion,
      fromEmail: verifiedToken.fromEmail,
      rootUrl: verifiedToken.rootUrl,
    });

    // Ensure plaintext API token is NOT written to disk when safeStorage cipher is available
    const rawDiskText = await readFile(connectionPath, 'utf8');
    expect(rawDiskText).not.toContain(lmServer.validApiToken);
    const rawDiskJson = JSON.parse(rawDiskText) as Record<string, unknown>;
    expect(typeof rawDiskJson.apiTokenEncrypted).toBe('string');
    expect('apiToken' in rawDiskJson).toBe(false);

    // Reload from disk and verify public profile never leaks apiToken
    const reloadedAllowlist = new ListmonkServerOriginAllowlist(allowlistPath);
    const reloadedStore = new ListmonkConnectionStore(
      connectionPath,
      reloadedAllowlist,
      mockSafeStorageCipher,
    );
    await reloadedStore.load();
    const pub = reloadedStore.getPublicProfile()!;
    expect('apiToken' in pub).toBe(false);
    expect(reloadedAllowlist.isAllowed(lmServer.origin)).toBe(true);

    const proxyBaseUrl = encodeListmonkProxyBaseUrl(lmServer.origin, RENDERER_ORIGIN);
    const proxyFetch: typeof fetch = (input, init) => {
      const req = new Request(input, init);
      return handleListmonkProxyRequest(req, {
        allowlist: reloadedAllowlist,
        getActiveAuthHeaders: (origin) => reloadedStore.getAuthHeadersForOrigin(origin),
        rendererOrigin: RENDERER_ORIGIN,
      });
    };

    const session = { ...pub, proxyBaseUrl };

    // 3. GET /api/health, /api/config, /api/dashboard/counts, /api/lists, /api/templates, /api/subscribers
    expect(await fetchHealth(session, proxyFetch)).toBe(true);

    const cfg = await fetchServerConfig(session, proxyFetch);
    expect(cfg.version).toBe('v6.0.0');

    const counts = await fetchDashboardCounts(session, proxyFetch);
    expect(counts?.lists.total).toBe(2);

    const listsPage = await fetchLists(session, {}, proxyFetch);
    expect(listsPage.results.map((l) => l.name)).toEqual(['Engineering Changelog', 'Beta Testers']);
    expect(listsPage.results[0]?.subscriber_count).toBe(1420);

    const templates = await fetchTemplates(session, proxyFetch);
    expect(templates.map((t) => t.name)).toEqual(['Default Newsletter Template', 'Minimal Digest']);

    const subsPage = await fetchSubscribers(session, { search: 'alice', perPage: 10 }, proxyFetch);
    expect(subsPage.total).toBe(1);
    expect(subsPage.results[0]?.name).toBe('Alice Private');

    // 4. GET /api/campaigns & GET /api/campaigns/{id}
    const campsPage = await fetchCampaigns(session, { status: 'draft' }, proxyFetch);
    expect(campsPage.results.map((c) => c.id)).toEqual([11]);

    const campDetail = await fetchCampaignDetail(session, 11, proxyFetch);
    expect(campDetail.subject).toBe('Preview: December desktop companion upgrades');
    expect(campDetail.body).toContain('December Preview');

    // 5. POST /api/campaigns (draft) & PUT /api/campaigns/{id} (draft update)
    const createdDraft = await createDraftCampaign(
      session,
      {
        name: 'January Architecture Notes',
        subject: 'How our native scoped proxy protects your listmonk instance',
        body: '# Architecture Notes\n\nAll traffic stays scoped to your configured server.',
        lists: [1, 2],
        content_type: 'markdown',
        tags: ['architecture', 'security'],
      },
      proxyFetch,
    );
    expect(createdDraft.status).toBe('draft');
    expect(lmServer.recordedCreatedCampaignIds).toContain(createdDraft.id);

    const updatedDraft = await updateDraftCampaign(
      session,
      createdDraft.id,
      {
        name: 'January Architecture Notes (v2)',
        subject: 'Updated: Scoped proxy & draft-only safety',
        body: '# Architecture Notes v2\n\nRefined body content.',
        lists: [1],
        content_type: 'markdown',
        tags: ['architecture'],
      },
      proxyFetch,
    );
    expect(updatedDraft.name).toBe('January Architecture Notes (v2)');
    expect(lmServer.recordedUpdatedCampaignIds).toContain(createdDraft.id);
    expect(lmServer.getCampaignById(createdDraft.id)?.subject).toBe(
      'Updated: Scoped proxy & draft-only safety',
    );

    // 6. Safety policy: 403 rejection of campaign dispatch /api/campaigns/{id}/status, test send, send_at, and subscriber mutations (0 upstream hits!)
    const dispatchRes = await proxyFetch(`${proxyBaseUrl}/api/campaigns/${createdDraft.id}/status`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'running' }),
    });
    expect(dispatchRes.status).toBe(403);
    expect(lmServer.getStatusDispatchHits()).toBe(0);

    const testSendRes = await proxyFetch(`${proxyBaseUrl}/api/campaigns/${createdDraft.id}/test`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ subscribers: ['alice@example.com'] }),
    });
    expect(testSendRes.status).toBe(403);

    const scheduleDraftRes = await proxyFetch(`${proxyBaseUrl}/api/campaigns`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Sneaky Scheduled',
        subject: 'Should be blocked',
        body: 'Blocked',
        lists: [1],
        send_at: '2026-12-25T10:00:00Z',
      }),
    });
    expect(scheduleDraftRes.status).toBe(403);

    const runningStatusDraftRes = await proxyFetch(`${proxyBaseUrl}/api/campaigns/${createdDraft.id}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Sneaky Running',
        subject: 'Should be blocked',
        body: 'Blocked',
        lists: [1],
        status: 'running',
      }),
    });
    expect(runningStatusDraftRes.status).toBe(403);

    const mutateSubscribersRes = await proxyFetch(`${proxyBaseUrl}/api/subscribers`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'inject@example.com', name: 'Injected', status: 'enabled' }),
    });
    expect(mutateSubscribersRes.status).toBe(403);
    expect(lmServer.getBlockedMutationHits()).toBe(0);

    // 7. Disconnect clears allowlist & connection file -> proxy returns 403
    await reloadedStore.clear();
    expect(reloadedAllowlist.isAllowed(lmServer.origin)).toBe(false);
    const afterDisconnect = await proxyFetch(`${proxyBaseUrl}/api/health`);
    expect(afterDisconnect.status).toBe(403);
  });

  it('rejects arbitrary unconfigured origins, cross-site requests, and SSRF redirects with 403', async () => {
    let unconfiguredHits = 0;
    const unconfiguredServer = http.createServer((_req, res) => {
      unconfiguredHits += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ leaked: true }));
    });
    await new Promise<void>((resolve) =>
      unconfiguredServer.listen(0, '127.0.0.1', () => resolve()),
    );
    cleanups.push(
      () => new Promise<void>((resolve) => unconfiguredServer.close(() => resolve())),
    );
    const unconfiguredOrigin = `http://127.0.0.1:${(unconfiguredServer.address() as { port: number }).port}`;

    const allowlist = new ListmonkServerOriginAllowlist(null, ['http://127.0.0.1:9000']);
    const unconfiguredProxyUrl = `${encodeListmonkProxyBaseUrl(unconfiguredOrigin, RENDERER_ORIGIN)}/api/campaigns`;

    const unconfiguredRes = await handleListmonkProxyRequest(new Request(unconfiguredProxyUrl), {
      allowlist,
      rendererOrigin: RENDERER_ORIGIN,
    });
    expect(unconfiguredRes.status).toBe(403);
    expect(unconfiguredHits).toBe(0);

    const crossSiteRes = await handleListmonkProxyRequest(
      new Request(
        'https://listmonk.invalid/_listmonk_proxy/http/127.0.0.1:9000/api/campaigns',
        {
          headers: {
            origin: 'https://evil.example',
            'sec-fetch-site': 'cross-site',
          },
        },
      ),
      { allowlist, rendererOrigin: RENDERER_ORIGIN },
    );
    expect(crossSiteRes.status).toBe(403);

    const redirector = http.createServer((req, res) => {
      if (req.url === '/to-metadata') {
        res.writeHead(302, { Location: 'http://169.254.169.254/latest/meta-data/' });
        res.end();
        return;
      }
      if (req.url === '/to-unconfigured') {
        res.writeHead(302, { Location: `${unconfiguredOrigin}/secret` });
        res.end();
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => redirector.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => redirector.close(() => resolve())));
    const redirOrigin = `http://127.0.0.1:${(redirector.address() as { port: number }).port}`;
    const localAllowlist = new ListmonkServerOriginAllowlist(null, [redirOrigin]);
    const proxyBase = encodeListmonkProxyBaseUrl(redirOrigin, RENDERER_ORIGIN);

    const metaRes = await handleListmonkProxyRequest(new Request(`${proxyBase}/to-metadata`), {
      allowlist: localAllowlist,
      rendererOrigin: RENDERER_ORIGIN,
    });
    expect(metaRes.status).toBe(403);

    const unconfRedirRes = await handleListmonkProxyRequest(
      new Request(`${proxyBase}/to-unconfigured`),
      { allowlist: localAllowlist, rendererOrigin: RENDERER_ORIGIN },
    );
    expect(unconfRedirRes.status).toBe(403);
    expect(unconfiguredHits).toBe(0);
  });

  it('fails closed (403, 0 bytes forwarded) on cross-origin 307/308 POST redirects carrying a body and strips Authorization/Cookie on bodyless cross-origin redirects', async () => {
    let targetHitCount = 0;
    let totalTargetBytes = 0;
    let lastTargetMethod: string | undefined;
    let lastTargetBody = '';
    let seenHeaders: Record<string, string | undefined> = {};

    const targetServer = http.createServer((req, res) => {
      targetHitCount += 1;
      lastTargetMethod = req.method;
      seenHeaders = {
        authorization: req.headers.authorization,
        cookie: req.headers.cookie,
      };
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => {
        chunks.push(chunk);
        totalTargetBytes += chunk.byteLength;
      });
      req.on('end', () => {
        lastTargetBody = Buffer.concat(chunks).toString('utf8');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: true }));
      });
    });
    await new Promise<void>((resolve) => targetServer.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => targetServer.close(() => resolve())));
    const targetOrigin = `http://127.0.0.1:${(targetServer.address() as { port: number }).port}`;

    const sourceServer = http.createServer((req, res) => {
      if (req.url === '/api/campaigns' && req.method === 'POST') {
        res.writeHead(307, { Location: `${targetOrigin}/api/campaigns` });
        res.end();
        return;
      }
      if (req.url === '/redirect-308') {
        res.writeHead(308, { Location: `${targetOrigin}/api/campaigns` });
        res.end();
        return;
      }
      if (req.url === '/redirect-302-get') {
        res.writeHead(302, { Location: `${targetOrigin}/api/health` });
        res.end();
        return;
      }
      if (req.url === '/redirect-303-post') {
        res.writeHead(303, { Location: `${targetOrigin}/api/health` });
        res.end();
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => sourceServer.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => sourceServer.close(() => resolve())));
    const sourceOrigin = `http://127.0.0.1:${(sourceServer.address() as { port: number }).port}`;

    const allowlist = new ListmonkServerOriginAllowlist(null, [sourceOrigin, targetOrigin]);
    const proxyBase = encodeListmonkProxyBaseUrl(sourceOrigin, RENDERER_ORIGIN);

    // 1. Cross-origin 307 POST /api/campaigns with draft JSON body -> 403, 0 hits / 0 bytes forwarded
    const res307 = await handleListmonkProxyRequest(
      new Request(`${proxyBase}/api/campaigns`, {
        method: 'POST',
        headers: {
          authorization: 'token api:super-secret',
          'content-type': 'application/json',
          cookie: 'session=secret-cookie',
          origin: RENDERER_ORIGIN,
        },
        body: JSON.stringify({
          name: 'Confidential Draft',
          subject: 'Do not leak across origins',
          body: 'Private newsletter draft body.',
          lists: [1],
        }),
      }),
      { allowlist, rendererOrigin: RENDERER_ORIGIN },
    );
    expect(res307.status).toBe(403);
    expect(((await res307.json()) as { error: string }).error).toBe(
      'Upstream cross-origin redirect with request body is forbidden.',
    );
    expect(targetHitCount).toBe(0);
    expect(totalTargetBytes).toBe(0);

    // 2. Cross-origin 308 POST with body -> 403, 0 hits / 0 bytes forwarded
    const res308 = await handleListmonkProxyRequest(
      new Request(`${proxyBase}/redirect-308`, {
        method: 'POST',
        headers: {
          authorization: 'token api:super-secret',
          'content-type': 'application/json',
          origin: RENDERER_ORIGIN,
        },
        body: JSON.stringify({ secret: 'must-not-forward' }),
      }),
      { allowlist, rendererOrigin: RENDERER_ORIGIN },
    );
    expect(res308.status).toBe(403);
    expect(targetHitCount).toBe(0);
    expect(totalTargetBytes).toBe(0);

    // 3. Bodyless cross-origin 302 GET -> strips explicit Authorization & Cookie
    const res302 = await handleListmonkProxyRequest(
      new Request(`${proxyBase}/redirect-302-get`, {
        method: 'GET',
        headers: {
          authorization: 'token api:super-secret',
          cookie: 'session=secret-cookie',
        },
      }),
      { allowlist, rendererOrigin: RENDERER_ORIGIN },
    );
    expect(res302.status).toBe(200);
    expect(targetHitCount).toBe(1);
    expect(lastTargetMethod).toBe('GET');
    expect(seenHeaders.authorization).toBeUndefined();
    expect(seenHeaders.cookie).toBeUndefined();

    // 3b. Auto-injected token auth from getActiveAuthHeaders is ALSO stripped on cross-origin 302
    const res302Injected = await handleListmonkProxyRequest(
      new Request(`${proxyBase}/redirect-302-get`, { method: 'GET' }),
      {
        allowlist,
        getActiveAuthHeaders: (origin) =>
          origin === sourceOrigin ? { authorization: 'token api:auto-injected-secret' } : null,
        rendererOrigin: RENDERER_ORIGIN,
      },
    );
    expect(res302Injected.status).toBe(200);
    expect(targetHitCount).toBe(2);
    expect(seenHeaders.authorization).toBeUndefined();

    // 4. Cross-origin 303 POST converts to bodyless GET and strips auth headers + body
    const res303 = await handleListmonkProxyRequest(
      new Request(`${proxyBase}/redirect-303-post`, {
        method: 'POST',
        headers: {
          authorization: 'token api:super-secret',
          'content-type': 'application/json',
          cookie: 'session=secret-cookie',
          origin: RENDERER_ORIGIN,
        },
        body: JSON.stringify({ privateData: 'do-not-forward' }),
      }),
      { allowlist, rendererOrigin: RENDERER_ORIGIN },
    );
    expect(res303.status).toBe(200);
    expect(targetHitCount).toBe(3);
    expect(lastTargetMethod).toBe('GET');
    expect(lastTargetBody).toBe('');
    expect(totalTargetBytes).toBe(0);
    expect(seenHeaders.authorization).toBeUndefined();
    expect(seenHeaders.cookie).toBeUndefined();
  });
});
