import React, { useMemo, useState } from 'react';
import { LayoutTemplate, Loader2, Mail, RefreshCw, Server, Users } from 'lucide-react';
import { buildSandboxedEmailPreviewDoc } from '@/core/draft-preview';
import type {
  ConnectedListmonkSession,
  ListmonkDashboardCounts,
  ListmonkServerConfig,
  ListmonkTemplate,
} from '@/core/listmonk-types';

interface TemplatesAndStatsViewProps {
  readonly session: ConnectedListmonkSession;
  readonly config: ListmonkServerConfig | null;
  readonly counts: ListmonkDashboardCounts | null;
  readonly templates: readonly ListmonkTemplate[];
  readonly loading: boolean;
  readonly onRefresh: () => void;
}

export const TemplatesAndStatsView: React.FC<TemplatesAndStatsViewProps> = ({
  session,
  config,
  counts,
  templates,
  loading,
  onRefresh,
}) => {
  const [selectedTemplateId, setSelectedTemplateId] = useState<number | null>(null);

  const selectedTemplate = useMemo(
    () =>
      templates.find((t) => t.id === selectedTemplateId)
      ?? templates.find((t) => t.is_default)
      ?? templates[0]
      ?? null,
    [templates, selectedTemplateId],
  );

  const previewDoc = useMemo(() => {
    if (!selectedTemplate) return '';
    return buildSandboxedEmailPreviewDoc({
      subject: selectedTemplate.name,
      contentType: 'markdown',
      body: '## Sample Section Heading\n\nPreview of how your listmonk template wraps newsletter draft copy.',
      templateBody: selectedTemplate.body ?? null,
    });
  }, [selectedTemplate]);

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--lm-border)] bg-[var(--lm-card)] px-6 py-4">
        <div>
          <h1 className="m-0 text-lg font-bold text-[var(--lm-fg)]">Templates &amp; Instance Stats</h1>
          <p className="mt-0.5 mb-0 text-xs text-[var(--lm-fg-muted)]">
            Live server metadata (<code>/api/config</code>), aggregate counts, and reusable email
            templates (<code>/api/templates</code>).
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="lm-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </header>

      <div className="flex flex-1 flex-col gap-5 overflow-y-auto p-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="lm-card p-4">
            <div className="flex items-center gap-2 text-xs text-[var(--lm-fg-muted)]">
              <Server className="h-4 w-4 text-[var(--lm-primary)]" />
              Server Instance
            </div>
            <div className="mt-2 truncate text-base font-bold text-[var(--lm-fg)]">
              {session.serverLabel}
            </div>
            <div className="mt-1 text-xs text-[var(--lm-fg-muted)]">
              {config?.version || session.serverVersion || 'listmonk API'}
            </div>
          </div>

          <div className="lm-card p-4">
            <div className="flex items-center gap-2 text-xs text-[var(--lm-fg-muted)]">
              <Users className="h-4 w-4 text-[var(--lm-green)]" />
              Subscribers
            </div>
            <div className="mt-2 text-2xl font-bold tabular-nums text-[var(--lm-fg)]">
              {counts ? counts.subscribers.total.toLocaleString() : '—'}
            </div>
            <div className="mt-1 text-xs text-[var(--lm-fg-muted)]">
              {counts
                ? `${counts.subscribers.blocklisted.toLocaleString()} blocklisted`
                : 'Counts unavailable'}
            </div>
          </div>

          <div className="lm-card p-4">
            <div className="flex items-center gap-2 text-xs text-[var(--lm-fg-muted)]">
              <Mail className="h-4 w-4 text-[var(--lm-violet)]" />
              Campaigns &amp; Messages
            </div>
            <div className="mt-2 text-2xl font-bold tabular-nums text-[var(--lm-fg)]">
              {counts ? counts.campaigns.total.toLocaleString() : '—'}
            </div>
            <div className="mt-1 text-xs text-[var(--lm-fg-muted)]">
              {counts ? `${counts.messages.toLocaleString()} messages sent` : 'Counts unavailable'}
            </div>
          </div>

          <div className="lm-card p-4">
            <div className="flex items-center gap-2 text-xs text-[var(--lm-fg-muted)]">
              <LayoutTemplate className="h-4 w-4 text-[var(--lm-amber)]" />
              Templates
            </div>
            <div className="mt-2 text-2xl font-bold tabular-nums text-[var(--lm-fg)]">
              {templates.length}
            </div>
            <div className="mt-1 truncate text-xs text-[var(--lm-fg-muted)]">
              From: {config?.from_email || session.fromEmail || '—'}
            </div>
          </div>
        </div>

        {loading && templates.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-[var(--lm-fg-muted)]">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading templates...
          </div>
        ) : (
          <div className="grid min-h-[380px] flex-1 grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="lm-card flex flex-col overflow-hidden">
              <div className="border-b border-[var(--lm-border)] bg-[var(--lm-faint)] px-4 py-2.5 text-xs font-semibold text-[var(--lm-fg-secondary)]">
                Server Templates ({templates.length})
              </div>
              <div className="flex-1 divide-y divide-[var(--lm-border)] overflow-y-auto">
                {templates.length === 0 ? (
                  <div className="p-4 text-xs text-[var(--lm-fg-muted)]">
                    No templates returned by server.
                  </div>
                ) : (
                  templates.map((tpl) => {
                    const active = selectedTemplate?.id === tpl.id;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => setSelectedTemplateId(tpl.id)}
                        className={`flex w-full items-center justify-between gap-2 px-4 py-3 text-left text-xs transition-colors ${
                          active
                            ? 'bg-[var(--lm-primary-soft)] text-[var(--lm-primary)]'
                            : 'text-[var(--lm-fg)] hover:bg-[var(--lm-hover)]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate font-semibold">{tpl.name}</div>
                          <div className="mt-0.5 font-mono text-[11px] opacity-75">
                            #{tpl.id} · {tpl.type}
                          </div>
                        </div>
                        {tpl.is_default && (
                          <span
                            className="lm-badge"
                            style={{ backgroundColor: 'var(--lm-green-bg)', color: 'var(--lm-green)' }}
                          >
                            default
                          </span>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            <div className="lm-card flex flex-col overflow-hidden lg:col-span-2">
              <div className="flex items-center justify-between border-b border-[var(--lm-border)] bg-[var(--lm-faint)] px-4 py-2.5 text-xs font-semibold text-[var(--lm-fg-secondary)]">
                <span>
                  {selectedTemplate
                    ? `Sandboxed Preview — ${selectedTemplate.name}`
                    : 'Template Preview'}
                </span>
                <span className="font-normal text-[var(--lm-fg-muted)]">Read-only</span>
              </div>
              {selectedTemplate ? (
                <iframe
                  title="Template Sandboxed Preview"
                  sandbox=""
                  srcDoc={previewDoc}
                  className="min-h-[340px] w-full flex-1 border-0 bg-white"
                />
              ) : (
                <div className="flex flex-1 items-center justify-center p-8 text-xs text-[var(--lm-fg-muted)]">
                  Select a template to preview.
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
