import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const LISTMONK_PROXY_PREFIX = '/_listmonk_proxy';
export const INTERNAL_LISTMONK_COMPANION_ORIGIN = 'https://listmonk.invalid';

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

const BLOCKED_METADATA_HOSTS = new Set([
  '0.0.0.0',
  '100.100.100.200',
  '169.254.169.254',
  '169.254.170.2',
  '::',
  '[::]',
  '[::ffff:169.254.169.254]',
  '[::ffff:a9fe:a9fe]',
  '[::ffff:a9fe:aa02]',
  '[fd00:ec2::254]',
  'fd00:ec2::254',
  'instance-data',
  'listmonk.invalid',
  'metadata',
  'metadata.google.internal',
]);

const ALLOWED_METHODS = new Set(['DELETE', 'GET', 'HEAD', 'PATCH', 'POST', 'PUT']);
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECT_HOPS = 3;

export const CREDENTIAL_REQUEST_HEADERS = ['authorization', 'cookie'] as const;

const FORWARDED_REQUEST_HEADERS = [
  'accept',
  'accept-language',
  ...CREDENTIAL_REQUEST_HEADERS,
  'cache-control',
  'content-type',
  'if-modified-since',
  'if-none-match',
] as const;

const STRIPPED_RESPONSE_HEADERS = new Set([
  'clear-site-data',
  'connection',
  'content-security-policy',
  'content-security-policy-report-only',
  'keep-alive',
  'location',
  'proxy-authenticate',
  'proxy-authorization',
  'set-cookie',
  'set-cookie2',
  'strict-transport-security',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'x-frame-options',
]);

export type ListmonkAuthMode = 'token' | 'basic';

export interface ListmonkSecretCipher {
  readonly isAvailable: () => boolean;
  readonly encrypt: (plaintext: string) => string;
  readonly decrypt: (ciphertext: string) => string;
}

export interface ListmonkConnectionProfile {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly serverLabel: string;
  readonly username: string;
  readonly apiToken: string;
  readonly authMode: ListmonkAuthMode;
  readonly serverVersion: string | null;
  readonly fromEmail: string | null;
  readonly rootUrl: string | null;
  readonly connectedAt: string;
}

export interface ListmonkPublicConnectionProfile {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly serverLabel: string;
  readonly username: string;
  readonly authMode: ListmonkAuthMode;
  readonly serverVersion: string | null;
  readonly fromEmail: string | null;
  readonly rootUrl: string | null;
  readonly connectedAt: string;
}

export interface VerifiedListmonkConnection {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly serverLabel: string;
  readonly username: string;
  readonly authMode: ListmonkAuthMode;
  readonly serverVersion: string | null;
  readonly fromEmail: string | null;
  readonly rootUrl: string | null;
  readonly healthy: true;
}

export interface ListmonkProxyHandlerOptions {
  readonly allowlist: ListmonkServerOriginAllowlist;
  readonly fetchImpl?: typeof fetch;
  readonly getActiveAuthHeaders?: (targetOrigin: string) => Record<string, string> | null;
  readonly rendererOrigin: string;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
}

export interface ParsedListmonkProxyTarget {
  readonly targetOrigin: string;
  readonly targetUrl: URL;
}

export class ListmonkProxyValidationError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'ListmonkProxyValidationError';
    this.statusCode = statusCode;
  }
}

export function validateListmonkUsername(rawUsername: string): string {
  if (typeof rawUsername !== 'string') {
    throw new ListmonkProxyValidationError('listmonk API username must be a string.');
  }
  const trimmed = rawUsername.trim();
  if (!trimmed || trimmed.length > 200 || hasControlChars(trimmed) || trimmed.includes(':')) {
    throw new ListmonkProxyValidationError(
      'listmonk API username is empty or contains invalid characters.',
    );
  }
  return trimmed;
}

export function validateListmonkApiToken(rawToken: string): string {
  if (typeof rawToken !== 'string') {
    throw new ListmonkProxyValidationError('listmonk API token must be a string.');
  }
  const trimmed = rawToken.trim();
  if (!trimmed || trimmed.length > 1024 || hasControlChars(trimmed)) {
    throw new ListmonkProxyValidationError(
      'listmonk API token is empty or contains invalid characters.',
    );
  }
  return trimmed;
}

export function validateListmonkAuthMode(rawMode: unknown): ListmonkAuthMode {
  if (rawMode === undefined || rawMode === null || rawMode === '' || rawMode === 'token') {
    return 'token';
  }
  if (rawMode === 'basic') {
    return 'basic';
  }
  throw new ListmonkProxyValidationError('listmonk authMode must be "token" or "basic".');
}

export function buildListmonkAuthHeader(
  username: string,
  apiToken: string,
  authMode: ListmonkAuthMode = 'token',
): string {
  const cleanUser = validateListmonkUsername(username);
  const cleanToken = validateListmonkApiToken(apiToken);
  if (authMode === 'basic') {
    const encoded = Buffer.from(`${cleanUser}:${cleanToken}`, 'utf8').toString('base64');
    return `Basic ${encoded}`;
  }
  return `token ${cleanUser}:${cleanToken}`;
}

export function validateListmonkServerOrigin(rawUrl: string): string {
  if (typeof rawUrl !== 'string') {
    throw new ListmonkProxyValidationError('listmonk server URL must be a string.');
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048 || hasControlChars(trimmed)) {
    throw new ListmonkProxyValidationError(
      'listmonk server URL is empty or contains invalid characters.',
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ListmonkProxyValidationError(
      'listmonk server URL must be a valid absolute HTTP(S) URL.',
    );
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ListmonkProxyValidationError(
      'Only http:// and https:// listmonk server URLs are allowed.',
    );
  }

  if (parsed.username || parsed.password) {
    throw new ListmonkProxyValidationError('listmonk server URL must not embed credentials.');
  }

  if (isBlockedHostname(parsed.hostname)) {
    throw new ListmonkProxyValidationError(
      `listmonk server host "${parsed.hostname}" is blocked by security policy.`,
      403,
    );
  }

  if (isListmonkProxyPathname(parsed.pathname)) {
    throw new ListmonkProxyValidationError(
      'listmonk server URL cannot target the local proxy path.',
    );
  }

  return parsed.origin;
}

export function normalizeListmonkServerUrl(rawUrl: string): string {
  const origin = validateListmonkServerOrigin(rawUrl);
  const parsed = new URL(rawUrl.trim());
  if (parsed.search || parsed.hash) {
    throw new ListmonkProxyValidationError(
      'listmonk server URL must not contain query parameters or hash fragments.',
    );
  }
  let cleanSubpath = parsed.pathname.replace(/\/+$/u, '');
  if (/\/api$/iu.test(cleanSubpath)) {
    cleanSubpath = cleanSubpath.replace(/\/api$/iu, '');
  }
  const subpath = cleanSubpath === '/' ? '' : cleanSubpath;
  return `${origin}${subpath}`;
}

export function toPublicConnectionProfile(
  profile: ListmonkConnectionProfile,
): ListmonkPublicConnectionProfile {
  return {
    serverUrl: profile.serverUrl,
    serverOrigin: profile.serverOrigin,
    serverLabel: profile.serverLabel,
    username: profile.username,
    authMode: profile.authMode,
    serverVersion: profile.serverVersion,
    fromEmail: profile.fromEmail,
    rootUrl: profile.rootUrl,
    connectedAt: profile.connectedAt,
  };
}

export class ListmonkServerOriginAllowlist {
  private readonly origins = new Set<string>();
  private readonly storageFilePath: null | string;

  constructor(storageFilePath: null | string = null, initialUrls: readonly string[] = []) {
    this.storageFilePath = storageFilePath;
    for (const rawUrl of initialUrls) {
      try {
        this.origins.add(validateListmonkServerOrigin(rawUrl));
      } catch {
        // Ignore invalid initial entries.
      }
    }
  }

  async allowOrigin(rawUrl: string): Promise<string> {
    const canonical = validateListmonkServerOrigin(rawUrl);
    if (!this.origins.has(canonical)) {
      this.origins.add(canonical);
      await this.persist();
    }
    return canonical;
  }

  isAllowed(origin: string): boolean {
    try {
      const canonical = validateListmonkServerOrigin(origin);
      return this.origins.has(canonical);
    } catch {
      return false;
    }
  }

  list(): readonly string[] {
    return [...this.origins].sort();
  }

  async load(): Promise<void> {
    if (!this.storageFilePath) {
      return;
    }
    try {
      const raw = await readFile(this.storageFilePath, 'utf8');
      const parsed = JSON.parse(raw) as { origins?: unknown };
      if (!Array.isArray(parsed?.origins)) {
        return;
      }
      this.origins.clear();
      for (const item of parsed.origins) {
        if (typeof item !== 'string') {
          continue;
        }
        try {
          this.origins.add(validateListmonkServerOrigin(item));
        } catch {
          // Skip invalid or retired origins.
        }
      }
    } catch {
      // Allowlist file does not exist yet on fresh install.
    }
  }

  async syncOrigins(rawUrls: readonly string[]): Promise<readonly string[]> {
    const next = new Set<string>();
    for (const item of rawUrls) {
      if (typeof item !== 'string' || !item.trim()) {
        continue;
      }
      next.add(validateListmonkServerOrigin(item));
    }
    this.origins.clear();
    for (const origin of next) {
      this.origins.add(origin);
    }
    await this.persist();
    return this.list();
  }

  async clear(): Promise<void> {
    this.origins.clear();
    await this.persist();
  }

  private async persist(): Promise<void> {
    if (!this.storageFilePath) {
      return;
    }
    const dir = path.dirname(this.storageFilePath);
    await mkdir(dir, { mode: 0o700, recursive: true });
    await writeFile(
      this.storageFilePath,
      `${JSON.stringify({ origins: this.list() }, null, 2)}\n`,
      { encoding: 'utf8', mode: 0o600 },
    );
  }
}

interface StoredConnectionFilePayload {
  readonly serverUrl?: unknown;
  readonly serverLabel?: unknown;
  readonly username?: unknown;
  readonly apiToken?: unknown;
  readonly apiTokenEncrypted?: unknown;
  readonly authMode?: unknown;
  readonly serverVersion?: unknown;
  readonly fromEmail?: unknown;
  readonly rootUrl?: unknown;
  readonly connectedAt?: unknown;
}

export class ListmonkConnectionStore {
  private profile: ListmonkConnectionProfile | null = null;

  constructor(
    private readonly storageFilePath: string | null,
    private readonly allowlist: ListmonkServerOriginAllowlist,
    private readonly cipher?: ListmonkSecretCipher,
  ) {}

  get(): ListmonkConnectionProfile | null {
    return this.profile;
  }

  getPublicProfile(): ListmonkPublicConnectionProfile | null {
    return this.profile ? toPublicConnectionProfile(this.profile) : null;
  }

  getAuthHeadersForOrigin(origin: string): Record<string, string> | null {
    if (!this.profile) {
      return null;
    }
    try {
      const canonical = validateListmonkServerOrigin(origin);
      if (canonical !== this.profile.serverOrigin) {
        return null;
      }
      return {
        authorization: buildListmonkAuthHeader(
          this.profile.username,
          this.profile.apiToken,
          this.profile.authMode,
        ),
      };
    } catch {
      return null;
    }
  }

  async load(): Promise<ListmonkConnectionProfile | null> {
    if (!this.storageFilePath) {
      return this.profile;
    }
    try {
      const raw = await readFile(this.storageFilePath, 'utf8');
      const parsed = JSON.parse(raw) as StoredConnectionFilePayload;
      const serverUrl = normalizeListmonkServerUrl(
        typeof parsed?.serverUrl === 'string' ? parsed.serverUrl : '',
      );
      const serverOrigin = new URL(serverUrl).origin;
      const username = validateListmonkUsername(
        typeof parsed?.username === 'string' ? parsed.username : '',
      );
      const authMode = validateListmonkAuthMode(parsed?.authMode);

      let apiToken = '';
      if (
        typeof parsed?.apiTokenEncrypted === 'string'
        && parsed.apiTokenEncrypted.trim()
        && this.cipher?.isAvailable()
      ) {
        apiToken = validateListmonkApiToken(this.cipher.decrypt(parsed.apiTokenEncrypted));
      } else if (typeof parsed?.apiToken === 'string' && parsed.apiToken.trim()) {
        apiToken = validateListmonkApiToken(parsed.apiToken);
      } else {
        this.profile = null;
        return null;
      }

      const serverLabel =
        typeof parsed.serverLabel === 'string' && parsed.serverLabel.trim()
          ? parsed.serverLabel.trim().slice(0, 160)
          : new URL(serverOrigin).host;

      this.profile = {
        serverUrl,
        serverOrigin,
        serverLabel,
        username,
        apiToken,
        authMode,
        serverVersion:
          typeof parsed.serverVersion === 'string' && parsed.serverVersion.trim()
            ? parsed.serverVersion.trim().slice(0, 80)
            : null,
        fromEmail:
          typeof parsed.fromEmail === 'string' && parsed.fromEmail.trim()
            ? parsed.fromEmail.trim().slice(0, 200)
            : null,
        rootUrl:
          typeof parsed.rootUrl === 'string' && parsed.rootUrl.trim()
            ? parsed.rootUrl.trim().slice(0, 512)
            : null,
        connectedAt:
          typeof parsed.connectedAt === 'string' && parsed.connectedAt.trim()
            ? parsed.connectedAt.trim()
            : new Date().toISOString(),
      };
      await this.allowlist.syncOrigins([serverOrigin]);
      return this.profile;
    } catch {
      this.profile = null;
      return null;
    }
  }

  async save(input: {
    readonly serverUrl: string;
    readonly serverLabel?: string | null;
    readonly username: string;
    readonly apiToken: string;
    readonly authMode?: ListmonkAuthMode;
    readonly serverVersion?: string | null;
    readonly fromEmail?: string | null;
    readonly rootUrl?: string | null;
    readonly connectedAt?: string;
  }): Promise<ListmonkConnectionProfile> {
    const serverUrl = normalizeListmonkServerUrl(input.serverUrl);
    const serverOrigin = new URL(serverUrl).origin;
    const username = validateListmonkUsername(input.username);
    const apiToken = validateListmonkApiToken(input.apiToken);
    const authMode = validateListmonkAuthMode(input.authMode);
    const serverLabel =
      typeof input.serverLabel === 'string' && input.serverLabel.trim()
        ? input.serverLabel.trim().slice(0, 160)
        : new URL(serverOrigin).host;

    const next: ListmonkConnectionProfile = {
      serverUrl,
      serverOrigin,
      serverLabel,
      username,
      apiToken,
      authMode,
      serverVersion:
        typeof input.serverVersion === 'string' && input.serverVersion.trim()
          ? input.serverVersion.trim().slice(0, 80)
          : null,
      fromEmail:
        typeof input.fromEmail === 'string' && input.fromEmail.trim()
          ? input.fromEmail.trim().slice(0, 200)
          : null,
      rootUrl:
        typeof input.rootUrl === 'string' && input.rootUrl.trim()
          ? input.rootUrl.trim().slice(0, 512)
          : null,
      connectedAt: input.connectedAt ?? new Date().toISOString(),
    };

    this.profile = next;
    await this.allowlist.syncOrigins([serverOrigin]);

    if (this.storageFilePath) {
      const dir = path.dirname(this.storageFilePath);
      await mkdir(dir, { mode: 0o700, recursive: true });
      const encrypted = this.cipher?.isAvailable() ? this.cipher.encrypt(apiToken) : null;
      const diskPayload = {
        serverUrl: next.serverUrl,
        serverLabel: next.serverLabel,
        username: next.username,
        authMode: next.authMode,
        ...(encrypted ? { apiTokenEncrypted: encrypted } : { apiToken: next.apiToken }),
        serverVersion: next.serverVersion,
        fromEmail: next.fromEmail,
        rootUrl: next.rootUrl,
        connectedAt: next.connectedAt,
      };
      await writeFile(
        this.storageFilePath,
        `${JSON.stringify(diskPayload, null, 2)}\n`,
        { encoding: 'utf8', mode: 0o600 },
      );
    }

    return next;
  }

  async clear(): Promise<void> {
    this.profile = null;
    await this.allowlist.clear();
    if (this.storageFilePath) {
      await rm(this.storageFilePath, { force: true });
    }
  }
}

export function encodeListmonkProxyBaseUrl(rawServerUrl: string, proxyOrigin: string): string {
  const trimmed = rawServerUrl.trim();
  const normalizedProxyOrigin = new URL(proxyOrigin).origin;
  const existingPrefix = `${normalizedProxyOrigin}${LISTMONK_PROXY_PREFIX}/`;
  if (trimmed.startsWith(existingPrefix)) {
    return trimmed.replace(/\/+$/u, '');
  }

  const normalizedServerUrl = normalizeListmonkServerUrl(trimmed);
  const parsed = new URL(normalizedServerUrl);
  const scheme = parsed.protocol === 'https:' ? 'https' : 'http';
  const hostSegment = parsed.hostname.includes(':')
    ? encodeURIComponent(parsed.host)
    : parsed.host;
  const cleanSubpath = parsed.pathname.replace(/\/+$/u, '');
  const subpath = cleanSubpath === '/' ? '' : cleanSubpath;

  return `${normalizedProxyOrigin}${LISTMONK_PROXY_PREFIX}/${scheme}/${hostSegment}${subpath}`;
}

export function isListmonkProxyPathname(pathname: string): boolean {
  return pathname === LISTMONK_PROXY_PREFIX || pathname.startsWith(`${LISTMONK_PROXY_PREFIX}/`);
}

export function parseListmonkProxyRequestUrl(requestUrl: URL): ParsedListmonkProxyTarget {
  const rawHref = requestUrl.href;
  if (hasControlChars(rawHref)) {
    throw new ListmonkProxyValidationError('Proxy request URL contains control characters.');
  }

  const prefixWithSlash = `${LISTMONK_PROXY_PREFIX}/`;
  if (!requestUrl.pathname.startsWith(prefixWithSlash)) {
    throw new ListmonkProxyValidationError('Invalid listmonk proxy path prefix.');
  }

  const remainder = requestUrl.pathname.slice(prefixWithSlash.length);
  const segments = remainder.split('/');
  const schemeSegment = segments[0] ?? '';
  const rawHostSegment = segments[1] ?? '';

  if (schemeSegment !== 'http' && schemeSegment !== 'https') {
    throw new ListmonkProxyValidationError('Proxy scheme segment must be http or https.');
  }
  if (!rawHostSegment) {
    throw new ListmonkProxyValidationError('Proxy target host segment is missing.');
  }

  let decodedHost: string;
  try {
    decodedHost = decodeURIComponent(rawHostSegment);
  } catch {
    throw new ListmonkProxyValidationError(
      'Proxy target host segment has invalid percent-encoding.',
    );
  }

  if (!decodedHost || hasControlChars(decodedHost) || /[\\/?#@\s]/u.test(decodedHost)) {
    throw new ListmonkProxyValidationError(
      'Proxy target host segment contains forbidden characters.',
    );
  }

  let candidateBase: URL;
  try {
    candidateBase = new URL(`${schemeSegment}://${decodedHost}`);
  } catch {
    throw new ListmonkProxyValidationError('Proxy target host is not a valid origin.');
  }

  if (
    candidateBase.host.toLowerCase() !== decodedHost.toLowerCase()
    || candidateBase.pathname !== '/'
  ) {
    throw new ListmonkProxyValidationError(
      'Proxy target host failed canonical host verification.',
    );
  }

  const targetOrigin = validateListmonkServerOrigin(candidateBase.origin);
  const restSegments = segments.slice(2);
  const restPath = restSegments.length > 0 ? `/${restSegments.join('/')}` : '/';

  const targetUrl = new URL(targetOrigin);
  targetUrl.pathname = restPath;
  targetUrl.search = requestUrl.search;

  if (targetUrl.origin !== targetOrigin) {
    throw new ListmonkProxyValidationError('Resolved target URL escaped target origin.');
  }

  return { targetOrigin, targetUrl };
}

/**
 * Enforces listmonk Companion's strict read + draft-campaign-only safety posture
 * directly inside the main-process proxy so neither renderer UI, AI Copilot, nor
 * cross-app integrations can trigger mass email dispatch or mutate subscriber lists.
 */
export function enforceListmonkSafetyPolicy(
  method: string,
  pathname: string,
  bufferedBody?: ArrayBuffer,
): Response | null {
  const normalizedMethod = method.toUpperCase();
  if (normalizedMethod === 'GET' || normalizedMethod === 'HEAD') {
    return null;
  }

  const normalizedPath = pathname.replace(/\/+/gu, '/');
  const isApiRoute = /(?:^|\/)api(?:\/|$)/iu.test(normalizedPath);
  if (!isApiRoute) {
    return null;
  }

  // 1. Strictly block campaign status / mass dispatch endpoints (/api/campaigns/{id}/status)
  if (/(?:^|\/)api\/campaigns\/[^/]+\/status(?:\/|$)/iu.test(normalizedPath)) {
    return Response.json(
      {
        error:
          'Campaign dispatch and status transitions (/api/campaigns/{id}/status) are blocked in listmonk Companion. Start campaigns inside your listmonk admin web console.',
      },
      { status: 403 },
    );
  }

  // 2. Strictly block test-send and transactional email endpoints
  if (
    /(?:^|\/)api\/campaigns\/[^/]+\/test(?:\/|$)/iu.test(normalizedPath)
    || /(?:^|\/)api\/tx(?:\/|$)/iu.test(normalizedPath)
  ) {
    return Response.json(
      {
        error:
          'Sending test or transactional emails is blocked in listmonk Companion. Send emails from your listmonk admin web console.',
      },
      { status: 403 },
    );
  }

  // 3. Permit ONLY POST /api/campaigns and PUT /api/campaigns/{id} for draft creation/editing
  const isCreateDraft =
    normalizedMethod === 'POST' && /(?:^|\/)api\/campaigns\/?$/iu.test(normalizedPath);
  const isUpdateDraft =
    normalizedMethod === 'PUT' && /(?:^|\/)api\/campaigns\/\d+\/?$/iu.test(normalizedPath);

  if (!isCreateDraft && !isUpdateDraft) {
    return Response.json(
      {
        error:
          'listmonk Companion is strictly read and draft-campaign management only. Mutating subscribers, lists, templates, or deleting campaigns must be done in your listmonk admin UI.',
      },
      { status: 403 },
    );
  }

  // 4. Inspect campaign draft payload to ensure no non-draft status or send_at scheduling
  if (!bufferedBody || bufferedBody.byteLength === 0) {
    return Response.json(
      { error: 'Campaign draft request requires a JSON payload.' },
      { status: 400 },
    );
  }

  let parsedBody: unknown;
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bufferedBody);
    parsedBody = JSON.parse(text);
  } catch {
    return Response.json(
      { error: 'Campaign draft request payload must be valid JSON.' },
      { status: 400 },
    );
  }

  if (!parsedBody || typeof parsedBody !== 'object' || Array.isArray(parsedBody)) {
    return Response.json(
      { error: 'Campaign draft request payload must be a JSON object.' },
      { status: 400 },
    );
  }

  const record = parsedBody as Record<string, unknown>;
  if (record.status !== undefined && record.status !== null && record.status !== '') {
    if (typeof record.status !== 'string' || record.status.trim().toLowerCase() !== 'draft') {
      return Response.json(
        {
          error:
            'listmonk Companion only permits draft campaign creation and updates; non-draft status is forbidden.',
        },
        { status: 403 },
      );
    }
  }

  if (record.send_at !== undefined && record.send_at !== null && record.send_at !== '') {
    return Response.json(
      {
        error:
          'Scheduling campaigns via send_at is forbidden in listmonk Companion; schedule sends inside your listmonk admin UI.',
      },
      { status: 403 },
    );
  }

  return null;
}

export async function handleListmonkProxyRequest(
  request: Request,
  options: ListmonkProxyHandlerOptions,
): Promise<Response> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const secFetchSite = request.headers.get('sec-fetch-site');
  const requestOrigin = request.headers.get('origin');

  if (
    secFetchSite === 'cross-site'
    || (requestOrigin !== null && requestOrigin !== options.rendererOrigin)
  ) {
    return Response.json(
      { error: 'Cross-origin access to listmonk companion proxy is forbidden.' },
      { status: 403 },
    );
  }

  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') {
    return new Response(null, { status: 204 });
  }
  if (!ALLOWED_METHODS.has(method)) {
    return Response.json({ error: `Unsupported HTTP method: ${method}` }, { status: 405 });
  }

  let parsedTarget: ParsedListmonkProxyTarget;
  try {
    parsedTarget = parseListmonkProxyRequestUrl(new URL(request.url));
  } catch (error) {
    const status = error instanceof ListmonkProxyValidationError ? error.statusCode : 400;
    const message = error instanceof Error ? error.message : 'Invalid listmonk proxy URL.';
    return Response.json({ error: message }, { status });
  }

  if (!options.allowlist.isAllowed(parsedTarget.targetOrigin)) {
    return Response.json(
      { error: 'Target listmonk server origin is not authorized in listmonk Companion.' },
      { status: 403 },
    );
  }

  const hasBody = method !== 'GET' && method !== 'HEAD';
  const bufferedBody = hasBody && request.body ? await request.arrayBuffer() : undefined;

  const safetyViolation = enforceListmonkSafetyPolicy(
    method,
    parsedTarget.targetUrl.pathname,
    bufferedBody,
  );
  if (safetyViolation) {
    return safetyViolation;
  }

  const forwardedHeaders = new Headers();
  for (const headerName of FORWARDED_REQUEST_HEADERS) {
    const value = request.headers.get(headerName);
    if (value && !hasControlChars(value)) {
      forwardedHeaders.set(headerName, value);
    }
  }

  if (!forwardedHeaders.has('authorization') && options.getActiveAuthHeaders) {
    const activeHeaders = options.getActiveAuthHeaders(parsedTarget.targetOrigin);
    if (activeHeaders) {
      for (const [key, value] of Object.entries(activeHeaders)) {
        if (value && !hasControlChars(value)) {
          forwardedHeaders.set(key, value);
        }
      }
    }
  }

  const signals: AbortSignal[] = [request.signal];
  if (options.signal) {
    signals.push(options.signal);
  }
  if (options.timeoutMs && options.timeoutMs > 0) {
    signals.push(AbortSignal.timeout(options.timeoutMs));
  }
  const combinedSignal = signals.length === 1 ? signals[0] : AbortSignal.any(signals);

  let currentUrl = parsedTarget.targetUrl;
  let currentMethod = method;
  let currentBody = bufferedBody;
  let upstream: Response | undefined;

  try {
    for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
      upstream = await fetchImpl(currentUrl, {
        headers: forwardedHeaders,
        method: currentMethod,
        ...(currentBody !== undefined && currentMethod !== 'GET' && currentMethod !== 'HEAD'
          ? { body: currentBody }
          : {}),
        redirect: 'manual',
        signal: combinedSignal,
      });

      if (!REDIRECT_STATUSES.has(upstream.status)) {
        break;
      }

      const locationHeader = upstream.headers.get('location');
      void upstream.body?.cancel().catch(() => undefined);

      if (!locationHeader || hop === MAX_REDIRECT_HOPS) {
        return Response.json(
          { error: 'Upstream listmonk server returned an invalid or excessive redirect.' },
          { status: 502 },
        );
      }

      let nextUrl: URL;
      try {
        nextUrl = new URL(locationHeader, currentUrl);
        validateListmonkServerOrigin(nextUrl.origin);
      } catch (error) {
        const status = error instanceof ListmonkProxyValidationError ? error.statusCode : 403;
        return Response.json(
          { error: 'Upstream redirect target was blocked by security policy.' },
          { status },
        );
      }

      if (!options.allowlist.isAllowed(nextUrl.origin)) {
        return Response.json(
          { error: 'Upstream redirect to an unconfigured server origin is forbidden.' },
          { status: 403 },
        );
      }

      if (
        upstream.status === 303
        || ((upstream.status === 301 || upstream.status === 302) && currentMethod === 'POST')
      ) {
        currentMethod = 'GET';
        currentBody = undefined;
        forwardedHeaders.delete('content-type');
      }

      if (nextUrl.origin !== currentUrl.origin) {
        if (currentBody !== undefined || (currentMethod !== 'GET' && currentMethod !== 'HEAD')) {
          return Response.json(
            { error: 'Upstream cross-origin redirect with request body is forbidden.' },
            { status: 403 },
          );
        }
        for (const headerName of CREDENTIAL_REQUEST_HEADERS) {
          forwardedHeaders.delete(headerName);
        }
      }

      const redirectSafetyViolation = enforceListmonkSafetyPolicy(
        currentMethod,
        nextUrl.pathname,
        currentBody,
      );
      if (redirectSafetyViolation) {
        return redirectSafetyViolation;
      }

      currentUrl = nextUrl;
    }
  } catch (error) {
    if (combinedSignal?.aborted) {
      return new Response(null, { status: 499 });
    }
    return Response.json(
      {
        error:
          error instanceof Error
            ? `Unable to reach listmonk server: ${error.message}`
            : 'Unable to reach listmonk server.',
      },
      { status: 502 },
    );
  }

  if (!upstream) {
    return Response.json({ error: 'No response from listmonk server.' }, { status: 502 });
  }

  const hadContentEncoding = upstream.headers.has('content-encoding');
  const responseHeaders = new Headers();
  upstream.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (STRIPPED_RESPONSE_HEADERS.has(lower) || lower.startsWith('access-control-')) {
      return;
    }
    if (hadContentEncoding && (lower === 'content-encoding' || lower === 'content-length')) {
      return;
    }
    responseHeaders.set(key, value);
  });

  responseHeaders.set('x-content-type-options', 'nosniff');
  responseHeaders.set('content-security-policy', "sandbox; default-src 'none'");

  const statusWithoutBody =
    upstream.status === 204 || upstream.status === 205 || upstream.status === 304;

  return new Response(statusWithoutBody ? null : upstream.body, {
    headers: responseHeaders,
    status: upstream.status,
  });
}

export async function verifyListmonkServerConnection(options: {
  readonly serverUrl: string;
  readonly username: string;
  readonly apiToken: string;
  readonly authMode?: ListmonkAuthMode;
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
}): Promise<VerifiedListmonkConnection> {
  const serverUrl = normalizeListmonkServerUrl(options.serverUrl);
  const serverOrigin = new URL(serverUrl).origin;
  const username = validateListmonkUsername(options.username);
  const apiToken = validateListmonkApiToken(options.apiToken);
  const authMode = validateListmonkAuthMode(options.authMode);
  const authHeader = buildListmonkAuthHeader(username, apiToken, authMode);

  const allowlist = new ListmonkServerOriginAllowlist(null, [serverOrigin]);
  const proxyBase = encodeListmonkProxyBaseUrl(serverUrl, INTERNAL_LISTMONK_COMPANION_ORIGIN);
  const proxyOptions: ListmonkProxyHandlerOptions = {
    allowlist,
    fetchImpl: options.fetchImpl,
    getActiveAuthHeaders: (origin) =>
      origin === serverOrigin ? { authorization: authHeader } : null,
    rendererOrigin: INTERNAL_LISTMONK_COMPANION_ORIGIN,
    timeoutMs: options.timeoutMs ?? 15_000,
  };

  // 1. Verify authenticated health check: GET /api/health
  const healthRes = await handleListmonkProxyRequest(
    new Request(`${proxyBase}/api/health`, {
      headers: { accept: 'application/json' },
      method: 'GET',
    }),
    proxyOptions,
  );
  if (!healthRes.ok) {
    const detail = await readErrorSummary(healthRes);
    throw new ListmonkProxyValidationError(
      `listmonk health check failed (HTTP ${healthRes.status})${detail ? `: ${detail}` : ''}.`,
      healthRes.status,
    );
  }
  const healthPayload = (await safeReadJson(healthRes)) as { data?: unknown } | null;
  if (healthPayload && healthPayload.data === false) {
    throw new ListmonkProxyValidationError('listmonk server reported unhealthy status.', 502);
  }

  // 2. Fetch server config & metadata: GET /api/config
  const configRes = await handleListmonkProxyRequest(
    new Request(`${proxyBase}/api/config`, {
      headers: { accept: 'application/json' },
      method: 'GET',
    }),
    proxyOptions,
  );
  if (!configRes.ok) {
    const detail = await readErrorSummary(configRes);
    throw new ListmonkProxyValidationError(
      `listmonk config verification failed (HTTP ${configRes.status})${detail ? `: ${detail}` : ''}.`,
      configRes.status,
    );
  }

  const configEnvelope = (await safeReadJson(configRes)) as {
    data?: {
      version?: unknown;
      from_email?: unknown;
      root_url?: unknown;
    };
  } | null;

  const cfgData =
    configEnvelope && typeof configEnvelope === 'object' && configEnvelope.data && typeof configEnvelope.data === 'object'
      ? configEnvelope.data
      : null;

  return {
    serverUrl,
    serverOrigin,
    serverLabel: new URL(serverOrigin).host,
    username,
    authMode,
    serverVersion:
      typeof cfgData?.version === 'string' && cfgData.version.trim()
        ? cfgData.version.trim().slice(0, 80)
        : null,
    fromEmail:
      typeof cfgData?.from_email === 'string' && cfgData.from_email.trim()
        ? cfgData.from_email.trim().slice(0, 200)
        : null,
    rootUrl:
      typeof cfgData?.root_url === 'string' && cfgData.root_url.trim()
        ? cfgData.root_url.trim().slice(0, 512)
        : null,
    healthy: true,
  };
}

export function validateExternalHttpUrl(rawUrl: unknown): string {
  if (typeof rawUrl !== 'string') {
    throw new ListmonkProxyValidationError('External URL must be a string.');
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048 || hasControlChars(trimmed)) {
    throw new ListmonkProxyValidationError('External URL is invalid.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ListmonkProxyValidationError('External URL must be a valid HTTP(S) URL.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ListmonkProxyValidationError('Only http:// and https:// URLs may be opened.');
  }
  if (!parsed.hostname || parsed.username || parsed.password) {
    throw new ListmonkProxyValidationError('External URL must not embed credentials.');
  }
  return parsed.toString();
}

function isBlockedHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  if (!normalized) {
    return true;
  }
  if (BLOCKED_METADATA_HOSTS.has(normalized)) {
    return true;
  }
  if (normalized.endsWith('.invalid')) {
    return true;
  }
  if (normalized.startsWith('169.254.')) {
    return true;
  }
  if (
    normalized.startsWith('[fe80:')
    || normalized.startsWith('fe80:')
    || normalized.startsWith('[::ffff:a9fe:')
  ) {
    return true;
  }
  return false;
}

async function safeReadJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

async function readErrorSummary(res: Response): Promise<string> {
  try {
    const text = (await res.text()).trim();
    if (!text) return '';
    try {
      const parsed = JSON.parse(text) as { message?: unknown; error?: unknown };
      if (typeof parsed.message === 'string' && parsed.message.trim()) {
        return parsed.message.trim().slice(0, 200);
      }
      if (typeof parsed.error === 'string' && parsed.error.trim()) {
        return parsed.error.trim().slice(0, 200);
      }
    } catch {
      // Not JSON; fall back to plain text summary.
    }
    return text.slice(0, 200);
  } catch {
    return '';
  }
}
