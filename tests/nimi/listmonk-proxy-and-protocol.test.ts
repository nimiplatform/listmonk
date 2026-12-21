import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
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
  enforceListmonkSafetyPolicy,
  handleListmonkProxyRequest,
  INTERNAL_LISTMONK_COMPANION_ORIGIN,
  ListmonkConnectionStore,
  ListmonkServerOriginAllowlist,
  normalizeListmonkServerUrl,
  parseCanonicalPathSegments,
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
        getActiveServerBasePath: (origin) => reloadedStore.getBasePathnameForOrigin(origin),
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
      getActiveAuthHeaders: (origin) =>
        origin === redirOrigin ? { authorization: 'token api:test-secret' } : null,
      rendererOrigin: RENDERER_ORIGIN,
    });
    expect(metaRes.status).toBe(403);

    const unconfRedirRes = await handleListmonkProxyRequest(
      new Request(`${proxyBase}/to-unconfigured`),
      {
        allowlist: localAllowlist,
        getActiveAuthHeaders: (origin) =>
          origin === redirOrigin ? { authorization: 'token api:test-secret' } : null,
        rendererOrigin: RENDERER_ORIGIN,
      },
    );
    expect(unconfRedirRes.status).toBe(403);
    expect(unconfiguredHits).toBe(0);
  });

  it('fails closed (403, 0 bytes forwarded) on cross-origin 307/308 draft redirects carrying a body and strips injected credentials on bodyless cross-origin redirects', async () => {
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

    let lastSourceSeenAuth: string | undefined;
    let lastSourceSeenCookie: string | undefined;
    const sourceServer = http.createServer((req, res) => {
      lastSourceSeenAuth = req.headers.authorization;
      lastSourceSeenCookie = req.headers.cookie;
      if (req.url === '/api/campaigns' && req.method === 'POST') {
        res.writeHead(307, { Location: `${targetOrigin}/api/campaigns` });
        res.end();
        return;
      }
      if (req.url === '/api/campaigns/308' && req.method === 'PUT') {
        res.writeHead(308, { Location: `${targetOrigin}/api/campaigns/308` });
        res.end();
        return;
      }
      if (req.url === '/redirect-302-get') {
        res.writeHead(302, { Location: `${targetOrigin}/api/health` });
        res.end();
        return;
      }
      if (req.url === '/api/campaigns/303' && req.method === 'PUT') {
        res.writeHead(303, { Location: `${targetOrigin}/api/health` });
        res.end();
        return;
      }
      if (req.url === '/api/campaigns/3070' && req.method === 'PUT') {
        // Same-origin redirect attempting to bypass safety policy via percent-encoded /%61pi/.../status
        res.writeHead(307, { Location: '/%61pi/campaigns/1/status' });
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
    const activeAuth = (origin: string) =>
      origin === sourceOrigin ? { authorization: 'token api:auto-injected-secret' } : null;

    // 1. Cross-origin 307 POST /api/campaigns with draft JSON body -> 403, 0 hits / 0 bytes forwarded
    const res307 = await handleListmonkProxyRequest(
      new Request(`${proxyBase}/api/campaigns`, {
        method: 'POST',
        headers: {
          authorization: 'token client:forged',
          'content-type': 'application/json',
          cookie: 'session=client-forged-cookie',
          origin: RENDERER_ORIGIN,
        },
        body: JSON.stringify({
          name: 'Confidential Draft',
          subject: 'Do not leak across origins',
          body: 'Private newsletter draft body.',
          lists: [1],
        }),
      }),
      { allowlist, getActiveAuthHeaders: activeAuth, rendererOrigin: RENDERER_ORIGIN },
    );
    expect(res307.status).toBe(403);
    expect(((await res307.json()) as { error: string }).error).toBe(
      'Upstream cross-origin redirect with request body is forbidden.',
    );
    expect(lastSourceSeenAuth).toBe('token api:auto-injected-secret');
    expect(lastSourceSeenCookie).toBeUndefined();
    expect(targetHitCount).toBe(0);
    expect(totalTargetBytes).toBe(0);

    // 2. Cross-origin 308 PUT /api/campaigns/308 with draft body -> 403, 0 hits / 0 bytes forwarded
    const res308 = await handleListmonkProxyRequest(
      new Request(`${proxyBase}/api/campaigns/308`, {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          origin: RENDERER_ORIGIN,
        },
        body: JSON.stringify({
          name: 'Draft 308',
          subject: 'Should not redirect body across origins',
          body: 'Secret draft body',
          lists: [1],
        }),
      }),
      { allowlist, getActiveAuthHeaders: activeAuth, rendererOrigin: RENDERER_ORIGIN },
    );
    expect(res308.status).toBe(403);
    expect(targetHitCount).toBe(0);
    expect(totalTargetBytes).toBe(0);

    // 3. Bodyless cross-origin 302 GET -> strips injected Authorization & never forwards client Cookie
    const res302 = await handleListmonkProxyRequest(
      new Request(`${proxyBase}/redirect-302-get`, {
        method: 'GET',
        headers: {
          authorization: 'token client:forged',
          cookie: 'session=client-forged-cookie',
        },
      }),
      { allowlist, getActiveAuthHeaders: activeAuth, rendererOrigin: RENDERER_ORIGIN },
    );
    expect(res302.status).toBe(200);
    expect(targetHitCount).toBe(1);
    expect(lastTargetMethod).toBe('GET');
    expect(seenHeaders.authorization).toBeUndefined();
    expect(seenHeaders.cookie).toBeUndefined();

    // 4. Cross-origin 303 PUT converts to bodyless GET and strips auth headers + body
    const res303 = await handleListmonkProxyRequest(
      new Request(`${proxyBase}/api/campaigns/303`, {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          origin: RENDERER_ORIGIN,
        },
        body: JSON.stringify({
          name: 'Draft 303',
          subject: 'Converted to GET on 303',
          body: 'do-not-forward',
          lists: [1],
        }),
      }),
      { allowlist, getActiveAuthHeaders: activeAuth, rendererOrigin: RENDERER_ORIGIN },
    );
    expect(res303.status).toBe(200);
    expect(targetHitCount).toBe(2);
    expect(lastTargetMethod).toBe('GET');
    expect(lastTargetBody).toBe('');
    expect(totalTargetBytes).toBe(0);
    expect(seenHeaders.authorization).toBeUndefined();
    expect(seenHeaders.cookie).toBeUndefined();

    // 5. Same-origin 307 redirect to percent-encoded /%61pi/campaigns/1/status -> blocked with 403
    const resSameOriginBypass = await handleListmonkProxyRequest(
      new Request(`${proxyBase}/api/campaigns/3070`, {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          origin: RENDERER_ORIGIN,
        },
        body: JSON.stringify({
          name: 'Redirect Bypass Attempt',
          subject: 'Should be blocked on redirect hop',
          body: 'Blocked',
          lists: [1],
        }),
      }),
      { allowlist, getActiveAuthHeaders: activeAuth, rendererOrigin: RENDERER_ORIGIN },
    );
    expect(resSameOriginBypass.status).toBe(403);
  });

  it('C1: blocks percent-encoded bypasses, path traversal, non-API writes, arbitrary prefix writes, and unsafe draft fields while allowing valid drafts', async () => {
    const lmServer = await startTestListmonkServer();
    cleanups.push(() => lmServer.close());

    const allowlist = new ListmonkServerOriginAllowlist(null, [lmServer.origin]);
    const proxyBase = encodeListmonkProxyBaseUrl(lmServer.origin, RENDERER_ORIGIN);
    const activeAuth = (origin: string) =>
      origin === lmServer.origin
        ? { authorization: `token ${lmServer.validUsername}:${lmServer.validApiToken}` }
        : null;

    const sendThroughProxy = (
      relativePath: string,
      method: string,
      body?: unknown,
      basePath = '/',
    ) =>
      handleListmonkProxyRequest(
        new Request(`${proxyBase}${relativePath}`, {
          method,
          headers: {
            ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
            origin: RENDERER_ORIGIN,
          },
          ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        }),
        {
          allowlist,
          getActiveAuthHeaders: activeAuth,
          getActiveServerBasePath: (origin) => (origin === lmServer.origin ? basePath : null),
          rendererOrigin: RENDERER_ORIGIN,
        },
      );

    // 1. Percent-encoding bypasses of /api/campaigns/{id}/status, /api/campaigns/{id}/test, and /api/tx -> 403, 0 upstream hits
    expect((await sendThroughProxy('/%61pi/campaigns/11/status', 'PUT', { status: 'running' })).status).toBe(403);
    expect((await sendThroughProxy('/%61pi/tx', 'POST', { subscriber_email: 'a@b.com', template_id: 1 })).status).toBe(403);
    expect((await sendThroughProxy('/api/campaigns/11/%73tatus', 'PUT', { status: 'running' })).status).toBe(403);
    expect((await sendThroughProxy('/api/campaigns/11/%74est', 'POST', { subscribers: ['a@b.com'] })).status).toBe(403);

    // 2. Path traversal, encoded separators, NUL bytes, malformed percent-encoding -> rejected (0 upstream hits)
    // WHATWG URL resolves dot segments before reaching the proxy handler; resulting targets fail closed (403).
    expect((await sendThroughProxy('/%2e%2e/api/campaigns/11/status', 'PUT', { status: 'running' })).status).toBe(403);
    expect((await sendThroughProxy('/api/campaigns/%2e%2e/subscribers', 'POST', { email: 'x@y.com' })).status).toBe(403);
    expect((await sendThroughProxy('/api/campaigns/11/%2e/status', 'PUT', { status: 'running' })).status).toBe(403);
    // Encoded separators, NUL bytes, and malformed percent-encoding survive WHATWG URL parsing and are rejected (400).
    expect((await sendThroughProxy('/api/campaigns/11%2fstatus', 'PUT', { status: 'running' })).status).toBe(400);
    expect((await sendThroughProxy('/api%5ccampaigns/11/status', 'PUT', { status: 'running' })).status).toBe(400);
    expect((await sendThroughProxy('/api/campaigns%00', 'POST', { name: 'a', subject: 'b', body: 'c', lists: [1] })).status).toBe(400);
    expect((await sendThroughProxy('/api/campaigns/%ZZ', 'PUT', { name: 'a', subject: 'b', body: 'c', lists: [1] })).status).toBe(400);
    // Direct canonicalizer & policy checks strictly reject raw and percent-encoded dot segments, backslashes, and empty segments (400).
    expect(() => parseCanonicalPathSegments('/%2e%2e/api/campaigns')).toThrow();
    expect(() => parseCanonicalPathSegments('/api/campaigns/%2e/status')).toThrow();
    expect(() => parseCanonicalPathSegments('/api/campaigns/../subscribers')).toThrow();
    expect(() => parseCanonicalPathSegments('/api\\campaigns')).toThrow();
    expect(() => parseCanonicalPathSegments('/api//campaigns')).toThrow();
    expect(enforceListmonkSafetyPolicy('PUT', '/api/campaigns/1/../1/status')?.status).toBe(400);
    expect(enforceListmonkSafetyPolicy('PUT', '/%2e%2e/api/campaigns/1/status')?.status).toBe(400);

    // 3. Non-/api/ POST/PUT/DELETE/PATCH MUST fail closed with 403 (no fail-open!)
    expect((await sendThroughProxy('/admin/login', 'POST', { username: 'admin' })).status).toBe(403);
    expect((await sendThroughProxy('/public/subscription', 'POST', { email: 'a@b.com' })).status).toBe(403);
    expect((await sendThroughProxy('/subscription/form', 'POST', { email: 'a@b.com' })).status).toBe(403);
    expect((await sendThroughProxy('/anything', 'DELETE')).status).toBe(403);
    expect((await sendThroughProxy('/anything', 'PATCH', { x: 1 })).status).toBe(403);

    // 4. Arbitrary prefix matching MUST fail closed with 403
    expect(
      (
        await sendThroughProxy('/evil-prefix/api/campaigns', 'POST', {
          name: 'Prefix Bypass',
          subject: 'Blocked',
          body: 'Blocked',
          lists: [1],
        })
      ).status,
    ).toBe(403);
    // When configured base path is /listmonk, root /api/campaigns and wrong prefix /other/api/campaigns are rejected
    expect(
      enforceListmonkSafetyPolicy(
        'POST',
        '/api/campaigns',
        new TextEncoder().encode(JSON.stringify({ name: 'a', subject: 'b', body: 'c', lists: [1] })).buffer,
        '/listmonk',
      )?.status,
    ).toBe(403);
    expect(
      enforceListmonkSafetyPolicy(
        'POST',
        '/other/api/campaigns',
        new TextEncoder().encode(JSON.stringify({ name: 'a', subject: 'b', body: 'c', lists: [1] })).buffer,
        '/listmonk',
      )?.status,
    ).toBe(403);
    // Positive check for configured subpath /listmonk
    expect(
      enforceListmonkSafetyPolicy(
        'POST',
        '/listmonk/api/campaigns',
        new TextEncoder().encode(
          JSON.stringify({ name: 'Subpath Draft', subject: 'Hello', body: 'Body', lists: [1], type: 'regular', messenger: 'email' }),
        ).buffer,
        '/listmonk',
      ),
    ).toBeNull();
    expect(
      enforceListmonkSafetyPolicy(
        'PUT',
        '/listmonk/api/campaigns/42',
        new TextEncoder().encode(
          JSON.stringify({ name: 'Subpath Draft', subject: 'Hello', body: 'Body', lists: [1], status: 'draft' }),
        ).buffer,
        '/listmonk',
      ),
    ).toBeNull();

    // 5. Tightened draft body validation: status, send_at, type, messenger (including Go case variants)
    const validBase = { name: 'Draft', subject: 'Subj', body: 'Body', lists: [1] };
    expect((await sendThroughProxy('/api/campaigns', 'POST', { ...validBase, status: 'running' })).status).toBe(403);
    expect((await sendThroughProxy('/api/campaigns', 'POST', { ...validBase, STATUS: 'scheduled' })).status).toBe(403);
    expect((await sendThroughProxy('/api/campaigns', 'POST', { ...validBase, send_at: '2026-12-25T10:00:00Z' })).status).toBe(403);
    expect((await sendThroughProxy('/api/campaigns', 'POST', { ...validBase, Send_At: '2026-12-25T10:00:00Z' })).status).toBe(403);
    expect((await sendThroughProxy('/api/campaigns', 'POST', { ...validBase, type: 'optin' })).status).toBe(403);
    expect((await sendThroughProxy('/api/campaigns', 'POST', { ...validBase, TYPE: 'optin' })).status).toBe(403);
    expect((await sendThroughProxy('/api/campaigns', 'POST', { ...validBase, type: '' })).status).toBe(403);
    expect((await sendThroughProxy('/api/campaigns', 'POST', { ...validBase, messenger: 'postback' })).status).toBe(403);
    expect((await sendThroughProxy('/api/campaigns', 'POST', { ...validBase, Messenger: 'webhook' })).status).toBe(403);
    expect((await sendThroughProxy('/api/campaigns/11', 'PUT', { ...validBase, type: 'optin' })).status).toBe(403);
    expect((await sendThroughProxy('/api/campaigns/11', 'PUT', { ...validBase, messenger: 'custom' })).status).toBe(403);

    expect(lmServer.getRequestCount()).toBe(0);
    expect(lmServer.getStatusDispatchHits()).toBe(0);
    expect(lmServer.getBlockedMutationHits()).toBe(0);

    // 6. Positive draft GET, POST, PUT requests continue to succeed
    const getRes = await sendThroughProxy('/api/campaigns', 'GET');
    expect(getRes.status).toBe(200);

    const postRes = await sendThroughProxy('/api/campaigns', 'POST', {
      ...validBase,
      status: 'draft',
      send_at: null,
      type: 'regular',
      messenger: 'email',
    });
    expect(postRes.status).toBe(200);
    const created = (await postRes.json()) as { data: { id: number; status: string } };
    expect(created.data.status).toBe('draft');

    const putRes = await sendThroughProxy(`/api/campaigns/${created.data.id}`, 'PUT', {
      ...validBase,
      subject: 'Updated Draft Subject',
      status: '',
      send_at: '',
      type: 'regular',
      messenger: 'email',
    });
    expect(putRes.status).toBe(200);
  });

  it('H1: never persists plaintext apiToken when safeStorage is unavailable, keeps credentials session-only in memory, and purges legacy plaintext tokens on load', async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'listmonk-h1-test-'));
    cleanups.push(() => rm(tempDir, { force: true, recursive: true }));

    const companionDir = path.join(tempDir, 'listmonk-companion');
    const allowlistPath = path.join(companionDir, 'proxy-allowlist.json');
    const connectionPath = path.join(companionDir, 'connection.json');

    const unavailableCipher: ListmonkSecretCipher = {
      isAvailable: () => false,
      encrypt: () => {
        throw new Error('safeStorage unavailable');
      },
      decrypt: () => {
        throw new Error('safeStorage unavailable');
      },
    };

    // 1. Pre-seed a stale legacy plaintext connection.json to prove save() overwrites & removes it
    await mkdir(companionDir, { recursive: true });
    await writeFile(
      connectionPath,
      JSON.stringify({
        serverUrl: 'http://127.0.0.1:9000',
        username: 'old-user',
        apiToken: 'stale-plaintext-token-must-be-wiped',
        authMode: 'token',
      }),
      'utf8',
    );

    const allowlist = new ListmonkServerOriginAllowlist(allowlistPath);
    const store = new ListmonkConnectionStore(connectionPath, allowlist, unavailableCipher);

    const saved = await store.save({
      serverUrl: 'http://127.0.0.1:9000',
      username: 'nimi-api',
      apiToken: 'session-only-secret-token-123',
      authMode: 'token',
    });

    // Credential stays active in memory for the current session and is flagged sessionOnly
    expect(saved.sessionOnly).toBe(true);
    expect(store.getPublicProfile()?.sessionOnly).toBe(true);
    expect(store.getAuthHeadersForOrigin('http://127.0.0.1:9000')).toEqual({
      authorization: 'token nimi-api:session-only-secret-token-123',
    });

    // Disk file MUST contain neither the new token nor the old plaintext token nor an apiToken field
    const diskAfterSave = await readFile(connectionPath, 'utf8');
    expect(diskAfterSave).not.toContain('session-only-secret-token-123');
    expect(diskAfterSave).not.toContain('stale-plaintext-token-must-be-wiped');
    const parsedAfterSave = JSON.parse(diskAfterSave) as Record<string, unknown>;
    expect('apiToken' in parsedAfterSave).toBe(false);
    expect('apiTokenEncrypted' in parsedAfterSave).toBe(false);
    expect(parsedAfterSave.serverUrl).toBe('http://127.0.0.1:9000');
    expect(parsedAfterSave.username).toBe('nimi-api');

    // Reloading on next launch requires reconnect, clears allowlist, and provides reconnect hint
    const nextAllowlist = new ListmonkServerOriginAllowlist(allowlistPath);
    await nextAllowlist.load();
    expect(nextAllowlist.isAllowed('http://127.0.0.1:9000')).toBe(true);
    const nextStore = new ListmonkConnectionStore(connectionPath, nextAllowlist, unavailableCipher);
    const reloaded = await nextStore.load();
    expect(reloaded).toBeNull();
    expect(nextStore.get()).toBeNull();
    expect(nextAllowlist.isAllowed('http://127.0.0.1:9000')).toBe(false);
    expect(nextStore.getReconnectHint()).toEqual({
      serverUrl: 'http://127.0.0.1:9000',
      username: 'nimi-api',
      authMode: 'token',
      reason: 'session-only-reconnect',
    });

    // 2. Legacy plaintext apiToken on disk is REFUSED & PURGED on load() even if cipher is available
    const availableCipher: ListmonkSecretCipher = {
      isAvailable: () => true,
      encrypt: (p) => `enc:${Buffer.from(p, 'utf8').toString('base64')}`,
      decrypt: (c) => Buffer.from(c.replace(/^enc:/u, ''), 'base64').toString('utf8'),
    };
    await writeFile(
      connectionPath,
      JSON.stringify({
        serverUrl: 'http://127.0.0.1:9000',
        username: 'legacy-api',
        apiToken: 'legacy-plaintext-secret-999',
        authMode: 'basic',
      }),
      'utf8',
    );
    await writeFile(
      allowlistPath,
      JSON.stringify({ origins: ['http://127.0.0.1:9000'] }),
      'utf8',
    );

    const legacyAllowlist = new ListmonkServerOriginAllowlist(allowlistPath);
    await legacyAllowlist.load();
    const legacyStore = new ListmonkConnectionStore(connectionPath, legacyAllowlist, availableCipher);
    const loadedLegacy = await legacyStore.load();
    expect(loadedLegacy).toBeNull();
    expect(legacyStore.get()).toBeNull();
    expect(legacyAllowlist.isAllowed('http://127.0.0.1:9000')).toBe(false);
    expect(legacyStore.getReconnectHint()).toEqual({
      serverUrl: 'http://127.0.0.1:9000',
      username: 'legacy-api',
      authMode: 'basic',
      reason: 'legacy-plaintext-purged',
    });

    const purgedDiskText = await readFile(connectionPath, 'utf8');
    expect(purgedDiskText).not.toContain('legacy-plaintext-secret-999');
    expect('apiToken' in (JSON.parse(purgedDiskText) as Record<string, unknown>)).toBe(false);
    const syncedAllowlistDisk = JSON.parse(await readFile(allowlistPath, 'utf8')) as {
      origins: string[];
    };
    expect(syncedAllowlistDisk.origins).toEqual([]);
  });

  it('M1: clears stale allowlist on connection load error/corruption and strips/rejects client Authorization & Cookie headers when disconnected or connected', async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'listmonk-m1-test-'));
    cleanups.push(() => rm(tempDir, { force: true, recursive: true }));

    const companionDir = path.join(tempDir, 'listmonk-companion');
    const allowlistPath = path.join(companionDir, 'proxy-allowlist.json');
    const connectionPath = path.join(companionDir, 'connection.json');

    await mkdir(companionDir, { recursive: true });
    await writeFile(
      allowlistPath,
      JSON.stringify({ origins: ['http://127.0.0.1:9000'] }),
      'utf8',
    );
    await writeFile(connectionPath, '{corrupted-json-not-valid', 'utf8');

    const allowlist = new ListmonkServerOriginAllowlist(allowlistPath);
    await allowlist.load();
    expect(allowlist.isAllowed('http://127.0.0.1:9000')).toBe(true);

    const store = new ListmonkConnectionStore(connectionPath, allowlist);
    const loaded = await store.load();
    expect(loaded).toBeNull();
    expect(allowlist.isAllowed('http://127.0.0.1:9000')).toBe(false);
    const persistedAllowlist = JSON.parse(await readFile(allowlistPath, 'utf8')) as {
      origins: string[];
    };
    expect(persistedAllowlist.origins).toEqual([]);

    // Verify client Authorization/Cookie passthrough is blocked and disconnected proxy fails closed with 401
    let upstreamHits = 0;
    let observedAuth: string | undefined;
    let observedCookie: string | undefined;
    const probeServer = http.createServer((req, res) => {
      upstreamHits += 1;
      observedAuth = req.headers.authorization;
      observedCookie = req.headers.cookie;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ data: true }));
    });
    await new Promise<void>((resolve) => probeServer.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => probeServer.close(() => resolve())));
    const probeOrigin = `http://127.0.0.1:${(probeServer.address() as { port: number }).port}`;
    const probeAllowlist = new ListmonkServerOriginAllowlist(null, [probeOrigin]);
    const probeProxyBase = encodeListmonkProxyBaseUrl(probeOrigin, RENDERER_ORIGIN);

    // Disconnected (getActiveAuthHeaders returns null) -> 401 even when client supplies Authorization & Cookie
    const disconnectedRes = await handleListmonkProxyRequest(
      new Request(`${probeProxyBase}/api/health`, {
        method: 'GET',
        headers: {
          authorization: 'token attacker:forged-secret',
          cookie: 'session=attacker-cookie',
        },
      }),
      {
        allowlist: probeAllowlist,
        getActiveAuthHeaders: () => null,
        rendererOrigin: RENDERER_ORIGIN,
      },
    );
    expect(disconnectedRes.status).toBe(401);
    expect(upstreamHits).toBe(0);

    // Disconnected (getActiveAuthHeaders omitted) -> 401
    const omittedAuthRes = await handleListmonkProxyRequest(
      new Request(`${probeProxyBase}/api/health`, {
        method: 'GET',
        headers: {
          authorization: 'token attacker:forged-secret',
        },
      }),
      {
        allowlist: probeAllowlist,
        rendererOrigin: RENDERER_ORIGIN,
      },
    );
    expect(omittedAuthRes.status).toBe(401);
    expect(upstreamHits).toBe(0);

    // Connected: client Authorization and Cookie are stripped; ONLY main-process auth header is forwarded
    const connectedRes = await handleListmonkProxyRequest(
      new Request(`${probeProxyBase}/api/health`, {
        method: 'GET',
        headers: {
          authorization: 'token attacker:override-attempt',
          cookie: 'session=attacker-cookie',
        },
      }),
      {
        allowlist: probeAllowlist,
        getActiveAuthHeaders: (origin) =>
          origin === probeOrigin ? { authorization: 'token trusted:real-token' } : null,
        rendererOrigin: RENDERER_ORIGIN,
      },
    );
    expect(connectedRes.status).toBe(200);
    expect(upstreamHits).toBe(1);
    expect(observedAuth).toBe('token trusted:real-token');
    expect(observedCookie).toBeUndefined();
  });
});
