import React from 'react';
import { ChevronLeft, ChevronRight, Loader2, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import type { ListmonkList, ListmonkSubscriber } from '@/core/listmonk-types';

interface SubscribersViewProps {
  readonly subscribers: readonly ListmonkSubscriber[];
  readonly total: number;
  readonly page: number;
  readonly perPage: number;
  readonly loading: boolean;
  readonly search: string;
  readonly statusFilter: string;
  readonly listIdFilter: number | null;
  readonly lists: readonly ListmonkList[];
  readonly onChangeSearch: (search: string) => void;
  readonly onChangeStatus: (status: string) => void;
  readonly onChangeListId: (listId: number | null) => void;
  readonly onChangePage: (page: number) => void;
  readonly onRefresh: () => void;
}

export const SubscribersView: React.FC<SubscribersViewProps> = ({
  subscribers,
  total,
  page,
  perPage,
  loading,
  search,
  statusFilter,
  listIdFilter,
  lists,
  onChangeSearch,
  onChangeStatus,
  onChangeListId,
  onChangePage,
  onRefresh,
}) => {
  const totalPages = Math.max(1, Math.ceil(total / perPage));

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--lm-border)] bg-[var(--lm-card)] px-6 py-4">
        <div>
          <h1 className="m-0 text-lg font-bold text-[var(--lm-fg)]">Subscribers</h1>
          <p className="mt-0.5 mb-0 text-xs text-[var(--lm-fg-muted)]">
            Paginated read-only summary from <code>GET /api/subscribers</code> ({total.toLocaleString()}{' '}
            matching).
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

      <div className="flex flex-wrap items-center gap-2.5 border-b border-[var(--lm-border)] bg-[var(--lm-faint)] px-6 py-2.5">
        <div className="relative w-64 max-w-full">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--lm-fg-muted)]" />
          <input
            type="search"
            value={search}
            onChange={(e) => onChangeSearch(e.target.value)}
            placeholder="Search name or email..."
            aria-label="Search subscribers"
            className="lm-input w-full py-1.5 pl-8 text-xs"
          />
        </div>

        <select
          aria-label="Filter by subscriber status"
          value={statusFilter}
          onChange={(e) => onChangeStatus(e.target.value)}
          className="lm-input py-1.5 text-xs"
        >
          <option value="all">All statuses</option>
          <option value="enabled">Enabled</option>
          <option value="disabled">Disabled</option>
          <option value="blocklisted">Blocklisted</option>
        </select>

        <select
          aria-label="Filter by mailing list"
          value={listIdFilter ?? ''}
          onChange={(e) => onChangeListId(e.target.value ? Number(e.target.value) : null)}
          className="lm-input py-1.5 text-xs"
        >
          <option value="">All lists</option>
          {lists.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-6">
        <div className="flex items-center gap-2 rounded-xl border border-[var(--lm-border)] bg-[var(--lm-faint)] px-3.5 py-2.5 text-xs text-[var(--lm-fg-muted)]">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--lm-primary)]" />
          <span>
            <strong>Privacy &amp; Safety Guardrail:</strong> Subscriber records are read-only in
            this companion and are strictly excluded from AI Editor Copilot prompts and cross-app
            Nimi integrations.
          </span>
        </div>

        {loading && subscribers.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-[var(--lm-fg-muted)]">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading subscribers...
          </div>
        ) : subscribers.length === 0 ? (
          <div className="lm-card p-10 text-center text-sm text-[var(--lm-fg-muted)]">
            No subscribers found for this filter.
          </div>
        ) : (
          <div className="lm-card overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--lm-border)] bg-[var(--lm-faint)] text-[11px] font-semibold uppercase tracking-wide text-[var(--lm-fg-muted)]">
                  <th className="px-4 py-2.5">Name</th>
                  <th className="px-4 py-2.5">Email</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Lists</th>
                </tr>
              </thead>
              <tbody>
                {subscribers.map((sub) => (
                  <tr
                    key={sub.id}
                    className="border-b border-[var(--lm-border)] last:border-b-0 hover:bg-[var(--lm-faint)]/60"
                  >
                    <td className="px-4 py-2.5 font-medium text-[var(--lm-fg)]">
                      {sub.name || '—'}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[var(--lm-fg-secondary)]">
                      {sub.email}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className="lm-badge capitalize"
                        style={{
                          backgroundColor:
                            sub.status === 'enabled'
                              ? 'var(--lm-green-bg)'
                              : sub.status === 'blocklisted'
                                ? 'var(--lm-red-bg)'
                                : 'var(--lm-muted)',
                          color:
                            sub.status === 'enabled'
                              ? 'var(--lm-green)'
                              : sub.status === 'blocklisted'
                                ? 'var(--lm-red)'
                                : 'var(--lm-fg-muted)',
                        }}
                      >
                        {sub.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex flex-wrap gap-1">
                        {sub.lists.map((l) => (
                          <span
                            key={`${sub.id}-${l.id}`}
                            className="rounded-full bg-[var(--lm-muted)] px-2 py-0.5 text-[11px] text-[var(--lm-fg-secondary)]"
                          >
                            {l.name}
                          </span>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex items-center justify-between text-xs text-[var(--lm-fg-muted)]">
          <span className="tabular-nums">
            Page {page} of {totalPages} ({total.toLocaleString()} total)
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onChangePage(Math.max(1, page - 1))}
              disabled={page <= 1 || loading}
              className="lm-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Prev
            </button>
            <button
              type="button"
              onClick={() => onChangePage(Math.min(totalPages, page + 1))}
              disabled={page >= totalPages || loading}
              className="lm-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
