import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Loader2,
  Server,
  ShieldCheck,
  User,
} from 'lucide-react';
import { getListmonkHostBridge } from '@/core/listmonk-api';
import type {
  ConnectedListmonkSession,
  ListmonkAuthMode,
  ListmonkReconnectHint,
  VerifiedListmonkTestResult,
} from '@/core/listmonk-types';
import { ListmonkBrand } from './ListmonkBrand';

interface ConnectServerViewProps {
  readonly initialServerUrl?: string;
  readonly initialUsername?: string;
  readonly initialAuthMode?: ListmonkAuthMode;
  readonly reconnectHint?: ListmonkReconnectHint | null;
  readonly onConnected: (session: ConnectedListmonkSession) => void;
  readonly onCancelSwitch?: () => void;
}

function formatReconnectNotice(hint: ListmonkReconnectHint): string {
  switch (hint.reason) {
    case 'legacy-plaintext-purged':
      return 'A previously stored unencrypted API token was removed for security. Re-enter your API token to reconnect.';
    case 'encryption-unavailable':
      return 'Your saved API token could not be decrypted because OS credential encryption is unavailable. Re-enter your API token to connect for this session.';
    case 'session-only-reconnect':
      return 'Your previous connection was session-only (API token was not saved to disk). Re-enter your API token to reconnect.';
  }
}

export const ConnectServerView: React.FC<ConnectServerViewProps> = ({
  initialServerUrl = '',
  initialUsername = '',
  initialAuthMode = 'token',
  reconnectHint = null,
  onConnected,
  onCancelSwitch,
}) => {
  const [serverUrl, setServerUrl] = useState(initialServerUrl);
  const [username, setUsername] = useState(initialUsername);
  const [apiToken, setApiToken] = useState('');
  const [authMode, setAuthMode] = useState<ListmonkAuthMode>(initialAuthMode);
  const [testing, setTesting] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [verified, setVerified] = useState<VerifiedListmonkTestResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const canSubmit = Boolean(serverUrl.trim() && username.trim() && apiToken.trim());

  const handleTestConnection = async () => {
    setErrorMessage(null);
    setVerified(null);
    setTesting(true);
    try {
      const host = getListmonkHostBridge();
      if (!host) {
        throw new Error(
          'listmonk Companion requires the native Nimi Desktop host proxy to connect safely to your listmonk server.',
        );
      }
      const result = await host.testConnection({
        serverUrl: serverUrl.trim(),
        username: username.trim(),
        apiToken: apiToken.trim(),
        authMode,
      });
      setServerUrl(result.serverUrl);
      setVerified(result);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Unable to verify listmonk server connection.',
      );
    } finally {
      setTesting(false);
    }
  };

  const handleConnect = async (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);
    setConnecting(true);
    try {
      const host = getListmonkHostBridge();
      if (!host) {
        throw new Error(
          'listmonk Companion requires the native Nimi Desktop host proxy to save your server connection.',
        );
      }
      const session = await host.connect({
        serverUrl: serverUrl.trim(),
        username: username.trim(),
        apiToken: apiToken.trim(),
        authMode,
      });
      onConnected(session);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Failed to connect to listmonk server.',
      );
    } finally {
      setConnecting(false);
    }
  };

  return (
    <div className="flex min-h-full items-center justify-center p-6">
      <div className="lm-card w-full max-w-xl p-7 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <ListmonkBrand />
            <h1 className="mt-3 mb-0 text-xl font-bold tracking-tight text-[var(--lm-fg)]">
              Connect to Your listmonk Server
            </h1>
            <p className="mt-1 mb-0 text-sm text-[var(--lm-fg-muted)]">
              Real listmonk REST API Companion — connects directly to your self-hosted LAN or HTTPS
              instance (no bundled PostgreSQL/SMTP or demo data).
            </p>
          </div>
          {onCancelSwitch && (
            <button
              type="button"
              onClick={onCancelSwitch}
              className="lm-btn-secondary px-3 py-1.5 text-xs"
            >
              Back
            </button>
          )}
        </div>

        <form onSubmit={handleConnect} className="mt-6 flex flex-col gap-4">
          {reconnectHint && (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-xl border border-amber-500/35 bg-[var(--lm-amber-bg)] px-3.5 py-2.5 text-xs text-[var(--lm-amber)]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{formatReconnectNotice(reconnectHint)}</span>
            </div>
          )}

          <div>
            <label
              htmlFor="lm-server-url"
              className="block text-xs font-semibold uppercase tracking-wide text-[var(--lm-fg-muted)]"
            >
              listmonk Server URL
            </label>
            <div className="relative mt-1.5">
              <Server className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--lm-fg-muted)]" />
              <input
                id="lm-server-url"
                type="url"
                required
                value={serverUrl}
                onChange={(e) => {
                  setServerUrl(e.target.value);
                  setVerified(null);
                }}
                placeholder="http://127.0.0.1:9000 or https://newsletter.example.com"
                className="lm-input w-full pl-9"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="lm-username"
                className="block text-xs font-semibold uppercase tracking-wide text-[var(--lm-fg-muted)]"
              >
                API Username
              </label>
              <div className="relative mt-1.5">
                <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--lm-fg-muted)]" />
                <input
                  id="lm-username"
                  type="text"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    setVerified(null);
                  }}
                  placeholder="api-user"
                  className="lm-input w-full pl-9"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="lm-auth-mode"
                className="block text-xs font-semibold uppercase tracking-wide text-[var(--lm-fg-muted)]"
              >
                Auth Scheme
              </label>
              <select
                id="lm-auth-mode"
                value={authMode}
                onChange={(e) => {
                  setAuthMode(e.target.value === 'basic' ? 'basic' : 'token');
                  setVerified(null);
                }}
                className="lm-input mt-1.5 w-full"
              >
                <option value="token">API Token (v4+ recommended)</option>
                <option value="basic">HTTP Basic (legacy)</option>
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="lm-api-token"
              className="block text-xs font-semibold uppercase tracking-wide text-[var(--lm-fg-muted)]"
            >
              API Token / Password
            </label>
            <div className="relative mt-1.5">
              <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--lm-fg-muted)]" />
              <input
                id="lm-api-token"
                type="password"
                required
                autoComplete="off"
                value={apiToken}
                onChange={(e) => {
                  setApiToken(e.target.value);
                  setVerified(null);
                }}
                placeholder="Paste token from listmonk → Users → API Users"
                className="lm-input w-full pl-9"
              />
            </div>
            <p className="mt-1.5 mb-0 text-xs text-[var(--lm-fg-muted)]">
              Verified live against <code>GET /api/health</code> and <code>GET /api/config</code>{' '}
              through the scoped Electron main-process proxy.
            </p>
          </div>

          {verified && (
            <div className="flex items-center gap-2.5 rounded-xl border border-emerald-500/30 bg-[var(--lm-green-bg)] px-3.5 py-2.5 text-sm text-[var(--lm-green)]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <div className="min-w-0">
                <span className="font-semibold">
                  Connected to {verified.serverLabel}
                  {verified.serverVersion ? ` (${verified.serverVersion})` : ''}
                </span>
                {verified.fromEmail && (
                  <div className="truncate text-xs opacity-90">
                    Default sender: {verified.fromEmail}
                  </div>
                )}
              </div>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-rose-500/35 bg-[var(--lm-red-bg)] px-3.5 py-2.5 text-sm text-[var(--lm-red)]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          <div className="mt-1 flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleTestConnection}
              disabled={testing || connecting || !canSubmit}
              className="lm-btn-secondary inline-flex items-center justify-center gap-1.5 px-4 py-2.5"
            >
              {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Test Connection
            </button>
            <button
              type="submit"
              disabled={connecting || testing || !canSubmit}
              className="lm-btn-primary flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 shadow-sm"
            >
              {connecting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {connecting ? 'Connecting...' : 'Connect & Save'}
            </button>
          </div>
        </form>

        <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-[var(--lm-border)] bg-[var(--lm-faint)] p-3.5 text-xs text-[var(--lm-fg-muted)]">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--lm-primary)]" />
          <div className="leading-relaxed">
            <strong className="text-[var(--lm-fg)]">Draft-Only Safety Posture:</strong> Credentials
            are encrypted via OS <code>safeStorage</code> under{' '}
            <code>userData/listmonk-companion/</code> and injected solely by the single-origin
            main-process proxy. If OS encryption is unavailable, your API token stays in memory for
            the current session only and is never written to disk in plaintext. Campaign dispatch (
            <code>/api/campaigns/&#123;id&#125;/status</code>) and subscriber mutations are blocked
            here so live sends always stay in your listmonk admin console.
          </div>
        </div>
      </div>
    </div>
  );
};
