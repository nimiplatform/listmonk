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

export type ListmonkReconnectReason =
  | 'legacy-plaintext-purged'
  | 'encryption-unavailable'
  | 'session-only-reconnect';

export interface ListmonkReconnectHint {
  readonly serverUrl: string;
  readonly username: string;
  readonly authMode: ListmonkAuthMode;
  readonly reason: ListmonkReconnectReason;
}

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
  readonly sessionOnly: boolean;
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
  readonly sessionOnly: boolean;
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
  readonly getActiveServerBasePath?: (targetOrigin: string) => string | null;
  readonly rendererOrigin: string;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
}

export interface ParsedListmonkProxyTarget {
  readonly targetOrigin: string;
  readonly targetUrl: URL;
  readonly canonicalPathSegments: readonly string[];
  readonly canonicalPathname: string;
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

export function parseCanonicalPathSegments(rawPathname: string): readonly string[] {
  if (typeof rawPathname !== 'string' || hasControlChars(rawPathname)) {
    throw new ListmonkProxyValidationError('Proxy target path contains control characters.', 400);
  }
  if (rawPathname.includes('\\')) {
    throw new ListmonkProxyValidationError('Proxy target path contains forbidden characters.', 400);
  }

  const trimmedStart = rawPathname.startsWith('/') ? rawPathname.slice(1) : rawPathname;
  if (trimmedStart === '') {
    return [];
  }

  const rawSegments = trimmedStart.split('/');
  const canonical: string[] = [];

  for (let i = 0; i < rawSegments.length; i += 1) {
    const rawSegment = rawSegments[i] ?? '';
    if (rawSegment === '') {
      if (i === rawSegments.length - 1) {
        continue;
      }
      throw new ListmonkProxyValidationError('Proxy target path contains empty segments.', 400);
    }

    if (/%2f|%5c/iu.test(rawSegment)) {
      throw new ListmonkProxyValidationError(
        'Proxy target path segment contains encoded path separators.',
        400,
      );
    }

    let decoded: string;
    try {
      decoded = decodeURIComponent(rawSegment);
    } catch {
      throw new ListmonkProxyValidationError(
        'Proxy target path segment has invalid percent-encoding.',
        400,
      );
    }

    if (decoded.includes('\0') || hasControlChars(decoded)) {
      throw new ListmonkProxyValidationError(
        'Proxy target path segment contains control characters.',
        400,
      );
    }

    if (decoded.includes('/') || decoded.includes('\\')) {
      throw new ListmonkProxyValidationError(
        'Proxy target path segment contains forbidden path separators.',
        400,
      );
    }

    if (decoded === '.' || decoded === '..') {
      throw new ListmonkProxyValidationError(
        'Proxy target path must not contain dot traversal segments.',
        400,
      );
    }

    canonical.push(decoded);
  }

  return canonical;
}

function buildCanonicalPathname(segments: readonly string[]): string {
  if (segments.length === 0) {
    return '/';
  }
  return `/${segments.map((segment) => encodeURIComponent(segment)).join('/')}`;
}

export function normalizeListmonkServerUrl(rawUrl: string): string {
  const origin = validateListmonkServerOrigin(rawUrl);
  const parsed = new URL(rawUrl.trim());
  if (parsed.search || parsed.hash) {
    throw new ListmonkProxyValidationError(
      'listmonk server URL must not contain query parameters or hash fragments.',
    );
  }
  const canonicalSegments = parseCanonicalPathSegments(parsed.pathname);
  const trimmedSegments =
    canonicalSegments.length > 0
    && canonicalSegments[canonicalSegments.length - 1]?.toLowerCase() === 'api'
      ? canonicalSegments.slice(0, -1)
      : canonicalSegments;
  const subpath = trimmedSegments.length > 0 ? buildCanonicalPathname(trimmedSegments) : '';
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
    sessionOnly: profile.sessionOnly,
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
  private reconnectHint: ListmonkReconnectHint | null = null;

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

  getReconnectHint(): ListmonkReconnectHint | null {
    return this.reconnectHint;
  }

  getBasePathnameForOrigin(origin: string): string | null {
    if (!this.profile) {
      return null;
    }
    try {
      const canonical = validateListmonkServerOrigin(origin);
      if (canonical !== this.profile.serverOrigin) {
        return null;
      }
      return new URL(this.profile.serverUrl).pathname;
    } catch {
      return null;
    }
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

  private async writeDiskPayload(payload: Record<string, unknown>): Promise<void> {
    if (!this.storageFilePath) {
      return;
    }
    const dir = path.dirname(this.storageFilePath);
    await mkdir(dir, { mode: 0o700, recursive: true });
    await writeFile(
      this.storageFilePath,
      `${JSON.stringify(payload, null, 2)}\n`,
      { encoding: 'utf8', mode: 0o600 },
    );
  }

  async load(): Promise<ListmonkConnectionProfile | null> {
    if (!this.storageFilePath) {
      await this.allowlist.syncOrigins(this.profile ? [this.profile.serverOrigin] : []);
      return this.profile;
    }

    let raw: string;
    try {
      raw = await readFile(this.storageFilePath, 'utf8');
    } catch {
      this.profile = null;
      this.reconnectHint = null;
      await this.allowlist.syncOrigins([]);
      return null;
    }

    try {
      const parsed = JSON.parse(raw) as StoredConnectionFilePayload;
      const serverUrl = normalizeListmonkServerUrl(
        typeof parsed?.serverUrl === 'string' ? parsed.serverUrl : '',
      );
      const serverOrigin = new URL(serverUrl).origin;
      const username = validateListmonkUsername(
        typeof parsed?.username === 'string' ? parsed.username : '',
      );
      const authMode = validateListmonkAuthMode(parsed?.authMode);

      const hasLegacyPlaintext =
        typeof parsed?.apiToken === 'string' && parsed.apiToken.trim().length > 0;
      const hasEncryptedField =
        typeof parsed?.apiTokenEncrypted === 'string' && parsed.apiTokenEncrypted.trim().length > 0;

      const serverLabel =
        typeof parsed.serverLabel === 'string' && parsed.serverLabel.trim()
          ? parsed.serverLabel.trim().slice(0, 160)
          : new URL(serverOrigin).host;
      const serverVersion =
        typeof parsed.serverVersion === 'string' && parsed.serverVersion.trim()
          ? parsed.serverVersion.trim().slice(0, 80)
          : null;
      const fromEmail =
        typeof parsed.fromEmail === 'string' && parsed.fromEmail.trim()
          ? parsed.fromEmail.trim().slice(0, 200)
          : null;
      const rootUrl =
        typeof parsed.rootUrl === 'string' && parsed.rootUrl.trim()
          ? parsed.rootUrl.trim().slice(0, 512)
          : null;
      const connectedAt =
        typeof parsed.connectedAt === 'string' && parsed.connectedAt.trim()
          ? parsed.connectedAt.trim()
          : new Date().toISOString();

      let apiToken: string | null = null;
      if (hasEncryptedField && this.cipher?.isAvailable()) {
        try {
          apiToken = validateListmonkApiToken(
            this.cipher.decrypt(parsed.apiTokenEncrypted as string),
          );
        } catch {
          apiToken = null;
        }
      }

      if (apiToken) {
        if (hasLegacyPlaintext || 'apiToken' in parsed) {
          await this.writeDiskPayload({
            serverUrl,
            serverLabel,
            username,
            authMode,
            apiTokenEncrypted: (parsed.apiTokenEncrypted as string).trim(),
            serverVersion,
            fromEmail,
            rootUrl,
            connectedAt,
          });
        }
        this.profile = {
          serverUrl,
          serverOrigin,
          serverLabel,
          username,
          apiToken,
          authMode,
          serverVersion,
          fromEmail,
          rootUrl,
          connectedAt,
          sessionOnly: false,
        };
        this.reconnectHint = null;
        await this.allowlist.syncOrigins([serverOrigin]);
        return this.profile;
      }

      // Never accept plaintext apiToken from disk; purge legacy plaintext tokens and require reconnect.
      this.profile = null;
      if (hasLegacyPlaintext || 'apiToken' in parsed) {
        await this.writeDiskPayload({
          serverUrl,
          serverLabel,
          username,
          authMode,
          serverVersion,
          fromEmail,
          rootUrl,
          connectedAt,
        });
        this.reconnectHint = {
          serverUrl,
          username,
          authMode,
          reason: 'legacy-plaintext-purged',
        };
      } else if (hasEncryptedField) {
        this.reconnectHint = {
          serverUrl,
          username,
          authMode,
          reason: 'encryption-unavailable',
        };
      } else {
        this.reconnectHint = {
          serverUrl,
          username,
          authMode,
          reason: 'session-only-reconnect',
        };
      }

      await this.allowlist.syncOrigins([]);
      return null;
    } catch {
      if (raw.includes('apiToken')) {
        await rm(this.storageFilePath, { force: true }).catch(() => undefined);
      }
      this.profile = null;
      this.reconnectHint = null;
      await this.allowlist.syncOrigins([]);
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

    let encryptedToken: string | null = null;
    if (this.cipher?.isAvailable()) {
      try {
        const candidate = this.cipher.encrypt(apiToken);
        if (typeof candidate === 'string' && candidate.trim()) {
          encryptedToken = candidate.trim();
        }
      } catch {
        encryptedToken = null;
      }
    }
    const sessionOnly = encryptedToken === null;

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
      sessionOnly,
    };

    this.profile = next;
    this.reconnectHint = null;
    await this.allowlist.syncOrigins([serverOrigin]);

    if (this.storageFilePath) {
      // Never write apiToken in plaintext to disk. When OS encryption is unavailable,
      // persist only non-sensitive server metadata (overwriting any stale plaintext token)
      // and keep the credential strictly in memory for the current session.
      await this.writeDiskPayload({
        serverUrl: next.serverUrl,
        serverLabel: next.serverLabel,
        username: next.username,
        authMode: next.authMode,
        ...(encryptedToken ? { apiTokenEncrypted: encryptedToken } : {}),
        serverVersion: next.serverVersion,
        fromEmail: next.fromEmail,
        rootUrl: next.rootUrl,
        connectedAt: next.connectedAt,
      });
    }

    return next;
  }

  async clear(): Promise<void> {
    this.profile = null;
    this.reconnectHint = null;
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
  const rawRestPath = restSegments.length > 0 ? `/${restSegments.join('/')}` : '/';
  const canonicalPathSegments = parseCanonicalPathSegments(rawRestPath);
  const canonicalPathname = buildCanonicalPathname(canonicalPathSegments);

  const targetUrl = new URL(targetOrigin);
  targetUrl.pathname = canonicalPathname;
  targetUrl.search = requestUrl.search;

  if (targetUrl.origin !== targetOrigin) {
    throw new ListmonkProxyValidationError('Resolved target URL escaped target origin.');
  }

  return { targetOrigin, targetUrl, canonicalPathSegments, canonicalPathname };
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
  configuredBasePathname = '/',
): Response | null {
  const normalizedMethod = method.toUpperCase();

  let segments: readonly string[];
  let baseSegments: readonly string[];
  try {
    segments = parseCanonicalPathSegments(pathname);
    baseSegments = parseCanonicalPathSegments(configuredBasePathname);
  } catch (error) {
    const status = error instanceof ListmonkProxyValidationError ? error.statusCode : 400;
    const message = error instanceof Error ? error.message : 'Invalid listmonk target path.';
    return Response.json({ error: message }, { status });
  }

  if (normalizedMethod === 'GET' || normalizedMethod === 'HEAD') {
    return null;
  }

  const matchesBasePath =
    segments.length >= baseSegments.length
    && baseSegments.every((seg, idx) => segments[idx] === seg);

  if (!matchesBasePath) {
    return Response.json(
      {
        error:
          'listmonk Companion only permits draft campaign creation and updates under your configured listmonk server path.',
      },
      { status: 403 },
    );
  }

  const relativeSegments = segments.slice(baseSegments.length);
  const seg0Lower = relativeSegments[0]?.toLowerCase() ?? '';
  const seg1Lower = relativeSegments[1]?.toLowerCase() ?? '';
  const seg2 = relativeSegments[2] ?? '';
  const seg3Lower = relativeSegments[3]?.toLowerCase() ?? '';

  // 1. Strictly block campaign status / mass dispatch endpoints (/api/campaigns/{id}/status)
  if (
    seg0Lower === 'api'
    && seg1Lower === 'campaigns'
    && relativeSegments.length >= 4
    && seg3Lower === 'status'
  ) {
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
    (seg0Lower === 'api'
      && seg1Lower === 'campaigns'
      && relativeSegments.length >= 4
      && seg3Lower === 'test')
    || (seg0Lower === 'api' && seg1Lower === 'tx')
  ) {
    return Response.json(
      {
        error:
          'Sending test or transactional emails is blocked in listmonk Companion. Send emails from your listmonk admin web console.',
      },
      { status: 403 },
    );
  }

  // 3. Fail closed for ALL non-GET/non-HEAD requests unless strictly matching
  //    POST <base>/api/campaigns or PUT <base>/api/campaigns/<digits>
  const isCreateDraft =
    normalizedMethod === 'POST'
    && relativeSegments.length === 2
    && relativeSegments[0] === 'api'
    && relativeSegments[1] === 'campaigns';
  const isUpdateDraft =
    normalizedMethod === 'PUT'
    && relativeSegments.length === 3
    && relativeSegments[0] === 'api'
    && relativeSegments[1] === 'campaigns'
    && /^\d+$/u.test(seg2);

  if (!isCreateDraft && !isUpdateDraft) {
    return Response.json(
      {
        error:
          'listmonk Companion is strictly read and draft-campaign management only. Mutating subscribers, lists, templates, non-API routes, or deleting campaigns must be done in your listmonk admin UI.',
      },
      { status: 403 },
    );
  }

  // 4. Inspect campaign draft payload (case-insensitive keys to match Go encoding/json)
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
  for (const [key, value] of Object.entries(record)) {
    if (/[^\x20-\x7e]/.test(key)) {
      return Response.json(
        { error: 'Campaign draft payload field names must be printable ASCII.' },
        { status: 400 },
      );
    }
    const lowerKey = key.toLowerCase();
    if (lowerKey === 'status') {
      if (value !== undefined && value !== null && value !== '') {
        if (typeof value !== 'string' || value.trim().toLowerCase() !== 'draft') {
          return Response.json(
            {
              error:
                'listmonk Companion only permits draft campaign creation and updates; non-draft status is forbidden.',
            },
            { status: 403 },
          );
        }
      }
    } else if (lowerKey === 'send_at') {
      if (value !== undefined && value !== null && value !== '') {
        return Response.json(
          {
            error:
              'Scheduling campaigns via send_at is forbidden in listmonk Companion; schedule sends inside your listmonk admin UI.',
          },
          { status: 403 },
        );
      }
    } else if (lowerKey === 'type') {
      if (value !== undefined && value !== 'regular') {
        return Response.json(
          {
            error:
              'listmonk Companion only permits regular newsletter campaign drafts (type must be "regular").',
          },
          { status: 403 },
        );
      }
    } else if (lowerKey === 'messenger') {
      if (value !== undefined && value !== 'email') {
        return Response.json(
          {
            error:
              'listmonk Companion only permits email newsletter campaign drafts (messenger must be "email").',
          },
          { status: 403 },
        );
      }
    }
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

  const activeHeaders = options.getActiveAuthHeaders?.(parsedTarget.targetOrigin) ?? null;
  if (!activeHeaders) {
    return Response.json(
      {
        error:
          'No active listmonk server credentials are available for this origin. Connect to your listmonk server first.',
      },
      { status: 401 },
    );
  }

  const configuredBasePathname = options.getActiveServerBasePath
    ? options.getActiveServerBasePath(parsedTarget.targetOrigin)
    : '/';
  if (configuredBasePathname === null) {
    return Response.json(
      { error: 'Target listmonk server origin does not match the active server configuration.' },
      { status: 403 },
    );
  }

  const forwardedHeaders = new Headers();
  for (const headerName of FORWARDED_REQUEST_HEADERS) {
    const value = request.headers.get(headerName);
    if (value && !hasControlChars(value)) {
      forwardedHeaders.set(headerName, value);
    }
  }

  let injectedAuthHeader = false;
  for (const [key, value] of Object.entries(activeHeaders)) {
    const trimmed = typeof value === 'string' ? value.trim() : '';
    if (trimmed && !hasControlChars(trimmed)) {
      forwardedHeaders.set(key, trimmed);
      if (key.toLowerCase() === 'authorization') {
        injectedAuthHeader = true;
      }
    }
  }
  if (!injectedAuthHeader) {
    return Response.json(
      {
        error:
          'Active listmonk server credentials are missing or invalid. Reconnect to your listmonk server.',
      },
      { status: 401 },
    );
  }

  const hasBody = method !== 'GET' && method !== 'HEAD';
  const bufferedBody = hasBody && request.body ? await request.arrayBuffer() : undefined;

  const safetyViolation = enforceListmonkSafetyPolicy(
    method,
    parsedTarget.canonicalPathname,
    bufferedBody,
    configuredBasePathname,
  );
  if (safetyViolation) {
    return safetyViolation;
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
        const canonicalNextSegments = parseCanonicalPathSegments(nextUrl.pathname);
        nextUrl.pathname = buildCanonicalPathname(canonicalNextSegments);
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

      const redirectBasePathname =
        nextUrl.origin === parsedTarget.targetOrigin ? configuredBasePathname : '/';
      const redirectSafetyViolation = enforceListmonkSafetyPolicy(
        currentMethod,
        nextUrl.pathname,
        currentBody,
        redirectBasePathname,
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
  const serverBasePathname = new URL(serverUrl).pathname;
  const proxyBase = encodeListmonkProxyBaseUrl(serverUrl, INTERNAL_LISTMONK_COMPANION_ORIGIN);
  const proxyOptions: ListmonkProxyHandlerOptions = {
    allowlist,
    fetchImpl: options.fetchImpl,
    getActiveAuthHeaders: (origin) =>
      origin === serverOrigin ? { authorization: authHeader } : null,
    getActiveServerBasePath: (origin) =>
      origin === serverOrigin ? serverBasePathname : null,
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
