import React, { useState } from 'react';
import {
  ExternalLink,
  Eye,
  FileEdit,
  Loader2,
  MousePointerClick,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
} from 'lucide-react';
import type { ListmonkCampaign } from '@/core/listmonk-types';

interface CampaignsViewProps {
  readonly campaigns: readonly ListmonkCampaign[];
  readonly total: number;
  readonly loading: boolean;
  readonly statusFilter: string;
  readonly query: string;
  readonly serverUrl: string;
  readonly onChangeStatusFilter: (status: string) => void;
  readonly onChangeQuery: (query: string) => void;
  readonly onRefresh: () => void;
  readonly onNewDraft: () => void;
  readonly onEditDraft: (campaignId: number) => void;
  readonly onOpenExternal: (url: string) => void;
}

const STATUS_TABS = [
  { id: 'all', label: 'All' },
  { id: 'draft', label: 'Drafts' },
  { id: 'scheduled', label: 'Scheduled' },
  { id: 'running', label: 'Running' },
  { id: 'paused', label: 'Paused' },
  { id: 'finished', label: 'Finished' },
  { id: 'cancelled', label: 'Cancelled' },
] as const;

function statusBadgeStyle(status: string): { bg: string; fg: string } {
  switch (status) {
    case 'draft':
      return { bg: 'var(--lm-amber-bg)', fg: 'var(--lm-amber)' };
    case 'finished':
      return { bg: 'var(--lm-green-bg)', fg: 'var(--lm-green)' };
    case 'running':
      return { bg: 'var(--lm-blue-bg)', fg: 'var(--lm-blue)' };
    case 'scheduled':
      return { bg: 'var(--lm-violet-bg)', fg: 'var(--lm-violet)' };
    case 'cancelled':
      return { bg: 'var(--lm-red-bg)', fg: 'var(--lm-red)' };
    default:
      return { bg: 'var(--lm-muted)', fg: 'var(--lm-fg-muted)' };
  }
}

export const CampaignsView: React.FC<CampaignsViewProps> = ({
  campaigns,
  total,
  loading,
  statusFilter,
  query,
  serverUrl,
  onChangeStatusFilter,
  onChangeQuery,
  onRefresh,
  onNewDraft,
  onEditDraft,
  onOpenExternal,
}) => {
  const [selectedReadOnly, setSelectedReadOnly] = useState<ListmonkCampaign | null>(null);

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--lm-border)] bg-[var(--lm-card)] px-6 py-4">
        <div>
          <h1 className="m-0 text-lg font-bold text-[var(--lm-fg)]">Campaigns</h1>
          <p className="mt-0.5 mb-0 text-xs text-[var(--lm-fg-muted)]">
            Live campaigns from your connected listmonk server ({total} matching). Drafts can be
            edited here; live sends happen in listmonk Admin UI.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="lm-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={onNewDraft}
            className="lm-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            New Draft
          </button>
        </div>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--lm-border)] bg-[var(--lm-faint)] px-6 py-2.5">
        <div className="flex flex-wrap items-center gap-1">
          {STATUS_TABS.map((tab) => {
            const active = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onChangeStatusFilter(tab.id)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[var(--lm-card)] text-[var(--lm-primary)] shadow-xs border border-[var(--lm-border)]'
                    : 'text-[var(--lm-fg-muted)] hover:text-[var(--lm-fg)]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="relative w-64 max-w-full">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--lm-fg-muted)]" />
          <input
            type="search"
            value={query}
            onChange={(e) => onChangeQuery(e.target.value)}
            placeholder="Filter campaigns..."
            aria-label="Filter campaigns"
            className="lm-input w-full py-1.5 pl-8 text-xs"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        {loading && campaigns.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-[var(--lm-fg-muted)]">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading live campaigns from listmonk...
          </div>
        ) : campaigns.length === 0 ? (
          <div className="lm-card flex flex-col items-center justify-center p-10 text-center">
            <p className="m-0 text-sm font-semibold text-[var(--lm-fg)]">No campaigns found</p>
            <p className="mt-1 mb-4 text-xs text-[var(--lm-fg-muted)]">
              Create a new draft campaign directly on your listmonk server or widen your filter.
            </p>
            <button
              type="button"
              onClick={onNewDraft}
              className="lm-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              Create Draft Campaign
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {campaigns.map((camp) => {
              const badge = statusBadgeStyle(camp.status);
              const isDraft = camp.status === 'draft';
              const viewPct =
                camp.sent > 0 ? `${((camp.views / camp.sent) * 100).toFixed(1)}%` : '—';
              const clickPct =
                camp.sent > 0 ? `${((camp.clicks / camp.sent) * 100).toFixed(1)}%` : '—';

              return (
                <article
                  key={camp.id}
                  className="lm-card flex flex-wrap items-center justify-between gap-4 p-4 hover:border-[var(--lm-border-strong)]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="lm-badge capitalize"
                        style={{ backgroundColor: badge.bg, color: badge.fg }}
                      >
                        {camp.status}
                      </span>
                      <span className="font-mono text-[11px] text-[var(--lm-fg-muted)]">
                        #{camp.id}
                      </span>
                      <h2 className="m-0 truncate text-sm font-bold text-[var(--lm-fg)]">
                        {camp.name}
                      </h2>
                    </div>
                    <p className="mt-1 mb-0 truncate text-xs text-[var(--lm-fg-secondary)]">
                      Subject: <strong>{camp.subject}</strong>
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-[var(--lm-fg-muted)]">
                      <span className="rounded bg-[var(--lm-faint)] px-2 py-0.5 font-mono">
                        {camp.content_type}
                      </span>
                      {camp.lists.map((l) => (
                        <span
                          key={`${camp.id}-${l.id}`}
                          className="rounded-full bg-[var(--lm-muted)] px-2 py-0.5 text-[var(--lm-fg-secondary)]"
                        >
                          {l.name}
                        </span>
                      ))}
                      {camp.tags.map((tag) => (
                        <span key={tag} className="text-[var(--lm-primary)]">
                          #{tag}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-5">
                    <div className="hidden items-center gap-4 text-xs text-[var(--lm-fg-muted)] sm:flex tabular-nums">
                      <div title="Sent / Target">
                        <div className="flex items-center gap-1 font-semibold text-[var(--lm-fg)]">
                          <Send className="h-3 w-3 text-[var(--lm-primary)]" />
                          {camp.sent.toLocaleString()} / {camp.to_send.toLocaleString()}
                        </div>
                        <div className="text-[10px]">Sent</div>
                      </div>
                      <div title="Views">
                        <div className="flex items-center gap-1 font-semibold text-[var(--lm-fg)]">
                          <Eye className="h-3 w-3 text-[var(--lm-green)]" />
                          {camp.views.toLocaleString()} ({viewPct})
                        </div>
                        <div className="text-[10px]">Views</div>
                      </div>
                      <div title="Clicks">
                        <div className="flex items-center gap-1 font-semibold text-[var(--lm-fg)]">
                          <MousePointerClick className="h-3 w-3 text-[var(--lm-violet)]" />
                          {camp.clicks.toLocaleString()} ({clickPct})
                        </div>
                        <div className="text-[10px]">Clicks</div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {isDraft ? (
                        <button
                          type="button"
                          onClick={() => onEditDraft(camp.id)}
                          className="lm-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
                        >
                          <FileEdit className="h-3.5 w-3.5" />
                          Edit Draft
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setSelectedReadOnly(camp)}
                          className="lm-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
                        >
                          Inspect
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          onOpenExternal(`${serverUrl.replace(/\/+$/u, '')}/admin/campaigns/${camp.id}`)
                        }
                        title="Review or manage delivery in listmonk Admin UI"
                        className="lm-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Admin
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {selectedReadOnly && (
          <div className="lm-card mt-5 border-[var(--lm-primary-border)] p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 text-[var(--lm-primary)]" />
                  <h3 className="m-0 text-sm font-bold text-[var(--lm-fg)]">
                    Campaign #{selectedReadOnly.id}: {selectedReadOnly.name} ({selectedReadOnly.status})
                  </h3>
                </div>
                <p className="mt-1 mb-0 text-xs text-[var(--lm-fg-muted)]">
                  Non-draft campaigns are read-only in listmonk Companion. Manage live status,
                  pausing, or analytics exports inside your listmonk Admin UI.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedReadOnly(null)}
                className="lm-btn-secondary px-2.5 py-1 text-xs"
              >
                Close
              </button>
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
              <div>
                <dt className="text-[var(--lm-fg-muted)]">Subject</dt>
                <dd className="m-0 mt-0.5 font-semibold text-[var(--lm-fg)]">
                  {selectedReadOnly.subject}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--lm-fg-muted)]">From</dt>
                <dd className="m-0 mt-0.5 font-medium text-[var(--lm-fg)]">
                  {selectedReadOnly.from_email || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--lm-fg-muted)]">Sent / Bounces</dt>
                <dd className="m-0 mt-0.5 font-semibold tabular-nums text-[var(--lm-fg)]">
                  {selectedReadOnly.sent.toLocaleString()} sent ·{' '}
                  {selectedReadOnly.bounces.toLocaleString()} bounces
                </dd>
              </div>
              <div>
                <dt className="text-[var(--lm-fg-muted)]">Engagement</dt>
                <dd className="m-0 mt-0.5 font-semibold tabular-nums text-[var(--lm-fg)]">
                  {selectedReadOnly.views.toLocaleString()} views ·{' '}
                  {selectedReadOnly.clicks.toLocaleString()} clicks
                </dd>
              </div>
            </dl>
          </div>
        )}
      </div>
    </div>
  );
};
