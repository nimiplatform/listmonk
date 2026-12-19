import React, { useMemo, useState } from 'react';
import { FileEdit, Globe, Loader2, Lock, RefreshCw, Search, Users } from 'lucide-react';
import type { ListmonkList } from '@/core/listmonk-types';

interface ListsViewProps {
  readonly lists: readonly ListmonkList[];
  readonly loading: boolean;
  readonly onRefresh: () => void;
  readonly onDraftForList: (listId: number) => void;
}

export const ListsView: React.FC<ListsViewProps> = ({
  lists,
  loading,
  onRefresh,
  onDraftForList,
}) => {
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return lists;
    return lists.filter(
      (l) =>
        l.name.toLowerCase().includes(q)
        || l.description.toLowerCase().includes(q)
        || l.tags.some((t) => t.toLowerCase().includes(q)),
    );
  }, [lists, search]);

  const totalMemberships = useMemo(
    () => lists.reduce((sum, l) => sum + l.subscriber_count, 0),
    [lists],
  );

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--lm-border)] bg-[var(--lm-card)] px-6 py-4">
        <div>
          <h1 className="m-0 text-lg font-bold text-[var(--lm-fg)]">Mailing Lists</h1>
          <p className="mt-0.5 mb-0 text-xs text-[var(--lm-fg-muted)]">
            {lists.length} real lists · {totalMemberships.toLocaleString()} total list subscriptions
            (aggregate counts from <code>GET /api/lists</code>).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative w-56">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--lm-fg-muted)]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter lists..."
              aria-label="Filter mailing lists"
              className="lm-input w-full py-1.5 pl-8 text-xs"
            />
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
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-6">
        {loading && lists.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-[var(--lm-fg-muted)]">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading mailing lists from listmonk...
          </div>
        ) : filtered.length === 0 ? (
          <div className="lm-card p-10 text-center text-sm text-[var(--lm-fg-muted)]">
            No mailing lists match your filter.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filtered.map((list) => (
              <article key={list.id} className="lm-card flex flex-col justify-between gap-4 p-4">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-mono text-[11px] text-[var(--lm-fg-muted)]">
                        #{list.id}
                      </span>
                      <h2 className="m-0 truncate text-base font-bold text-[var(--lm-fg)]">
                        {list.name}
                      </h2>
                    </div>
                    <span
                      className="lm-badge"
                      style={{
                        backgroundColor:
                          list.type === 'public' ? 'var(--lm-green-bg)' : 'var(--lm-muted)',
                        color:
                          list.type === 'public' ? 'var(--lm-green)' : 'var(--lm-fg-secondary)',
                      }}
                    >
                      {list.type === 'public' ? (
                        <Globe className="h-3 w-3" />
                      ) : (
                        <Lock className="h-3 w-3" />
                      )}
                      {list.type}
                    </span>
                  </div>

                  {list.description && (
                    <p className="mt-2 mb-0 text-xs leading-relaxed text-[var(--lm-fg-muted)]">
                      {list.description}
                    </p>
                  )}

                  <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="rounded bg-[var(--lm-faint)] px-2 py-0.5 text-[var(--lm-fg-secondary)]">
                      {list.optin} opt-in
                    </span>
                    <span className="rounded bg-[var(--lm-faint)] px-2 py-0.5 text-[var(--lm-fg-secondary)]">
                      {list.status}
                    </span>
                    {list.tags.map((tag) => (
                      <span key={tag} className="text-[var(--lm-primary)]">
                        #{tag}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-[var(--lm-border)] pt-3">
                  <div className="flex items-center gap-1.5 text-sm font-bold tabular-nums text-[var(--lm-fg)]">
                    <Users className="h-4 w-4 text-[var(--lm-primary)]" />
                    {list.subscriber_count.toLocaleString()}
                    <span className="text-xs font-normal text-[var(--lm-fg-muted)]">
                      subscribers
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDraftForList(list.id)}
                    className="lm-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs"
                  >
                    <FileEdit className="h-3.5 w-3.5" />
                    Draft Issue
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
