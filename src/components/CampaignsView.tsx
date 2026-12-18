import { Copy, PenSquare, Plus, Search, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  computeCampaignClickRatePct,
  computeCampaignOpenRatePct,
  countCampaignRecipients,
} from '../listmonk/analytics';
import type { Campaign, CampaignStatus, Subscriber, SubscriberList } from '../listmonk/types';

interface CampaignsViewProps {
  readonly campaigns: readonly Campaign[];
  readonly lists: readonly SubscriberList[];
  readonly subscribers: readonly Subscriber[];
  readonly onOpenCampaign: (campaignId: string) => void;
  readonly onCreateCampaign: () => void;
  readonly onDuplicateCampaign: (campaignId: string) => void;
  readonly onDeleteCampaign: (campaignId: string) => void;
}

const STATUS_FILTERS: readonly { id: 'all' | CampaignStatus; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'draft', label: 'Draft' },
  { id: 'scheduled', label: 'Scheduled' },
  { id: 'sent', label: 'Sent' },
];

export function CampaignsView({
  campaigns,
  lists,
  subscribers,
  onOpenCampaign,
  onCreateCampaign,
  onDuplicateCampaign,
  onDeleteCampaign,
}: CampaignsViewProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | CampaignStatus>('all');
  const [query, setQuery] = useState('');

  const listNameById = useMemo(
    () => new Map(lists.map((list) => [list.id, list.name])),
    [lists],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...campaigns]
      .filter((c) => (statusFilter === 'all' ? true : c.status === statusFilter))
      .filter(
        (c) =>
          !q ||
          c.name.toLowerCase().includes(q) ||
          c.subject.toLowerCase().includes(q) ||
          c.tags.some((t) => t.toLowerCase().includes(q)),
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [campaigns, query, statusFilter]);

  return (
    <div className="space-y-5" data-testid="view-campaigns">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Campaigns</h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--lm-fg-muted)' }}>
            Draft, schedule, preview, and export newsletter issues
          </p>
        </div>
        <button
          type="button"
          className="lm-btn-primary px-3.5 py-2 inline-flex items-center gap-1.5"
          onClick={onCreateCampaign}
          data-testid="campaigns-new-btn"
        >
          <Plus className="w-4 h-4" />
          New Campaign
        </button>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          {STATUS_FILTERS.map((tab) => {
            const active = statusFilter === tab.id;
            const count =
              tab.id === 'all'
                ? campaigns.length
                : campaigns.filter((c) => c.status === tab.id).length;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                data-testid={`campaigns-filter-${tab.id}`}
                className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors"
                style={{
                  background: active ? 'var(--lm-primary-soft)' : 'var(--lm-card)',
                  color: active ? 'var(--lm-primary)' : 'var(--lm-fg-secondary)',
                  border: `1px solid ${active ? 'var(--lm-primary)' : 'var(--lm-border)'}`,
                }}
              >
                {tab.label}{' '}
                <span className="tabular-nums opacity-75">({count})</span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-64">
          <Search
            className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: 'var(--lm-fg-muted)' }}
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search campaigns or tags..."
            className="lm-input w-full pl-8"
            data-testid="campaigns-search-input"
          />
        </div>
      </div>

      <section className="lm-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr
                className="text-xs uppercase tracking-wider border-b"
                style={{
                  color: 'var(--lm-fg-muted)',
                  borderColor: 'var(--lm-border)',
                  background: 'var(--lm-faint)',
                }}
              >
                <th className="py-2.5 px-4 font-medium">Campaign &amp; Subject</th>
                <th className="py-2.5 px-3 font-medium">Status</th>
                <th className="py-2.5 px-3 font-medium">Target Lists</th>
                <th className="py-2.5 px-3 font-medium text-right">Metrics</th>
                <th className="py-2.5 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="py-10 text-center text-sm"
                    style={{ color: 'var(--lm-fg-muted)' }}
                  >
                    No campaigns match your current filters.
                  </td>
                </tr>
              ) : (
                filtered.map((campaign) => {
                  const statusTone =
                    campaign.status === 'sent'
                      ? { bg: 'var(--lm-green-bg)', color: 'var(--lm-green)', label: 'Sent' }
                      : campaign.status === 'scheduled'
                        ? { bg: 'var(--lm-blue-bg)', color: 'var(--lm-blue)', label: 'Scheduled' }
                        : { bg: 'var(--lm-amber-bg)', color: 'var(--lm-amber)', label: 'Draft' };
                  const recipients =
                    campaign.status === 'sent'
                      ? campaign.metrics.sent
                      : countCampaignRecipients(campaign.listIds, subscribers);
                  const openPct = computeCampaignOpenRatePct(campaign);
                  const clickPct = computeCampaignClickRatePct(campaign);

                  return (
                    <tr
                      key={campaign.id}
                      className="border-b last:border-b-0"
                      style={{ borderColor: 'var(--lm-border)' }}
                      data-testid={`campaign-row-${campaign.id}`}
                    >
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => onOpenCampaign(campaign.id)}
                          className="text-left group cursor-pointer"
                        >
                          <div className="font-semibold group-hover:underline">
                            {campaign.name}
                          </div>
                          <div
                            className="text-xs mt-0.5 truncate max-w-md"
                            style={{ color: 'var(--lm-fg-muted)' }}
                          >
                            {campaign.subject}
                          </div>
                        </button>
                        <div className="flex flex-wrap gap-1 mt-1.5">
                          <span
                            className="text-[11px] uppercase font-mono px-1.5 py-0.5 rounded"
                            style={{
                              background: 'var(--lm-muted)',
                              color: 'var(--lm-fg-muted)',
                            }}
                          >
                            {campaign.format}
                          </span>
                          {campaign.tags.map((tag) => (
                            <span
                              key={tag}
                              className="text-[11px] px-1.5 py-0.5 rounded"
                              style={{
                                background: 'var(--lm-faint)',
                                color: 'var(--lm-fg-muted)',
                              }}
                            >
                              #{tag}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className="lm-badge"
                          style={{ background: statusTone.bg, color: statusTone.color }}
                        >
                          {statusTone.label}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex flex-wrap gap-1">
                          {campaign.listIds.map((listId) => (
                            <span
                              key={listId}
                              className="text-xs px-2 py-0.5 rounded-md"
                              style={{
                                background: 'var(--lm-muted)',
                                color: 'var(--lm-fg-secondary)',
                              }}
                            >
                              {listNameById.get(listId) ?? listId}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right text-xs tabular-nums">
                        {campaign.status === 'sent' ? (
                          <div>
                            <div className="font-semibold">
                              {openPct.toFixed(1)}% opens · {clickPct.toFixed(1)}% clicks
                            </div>
                            <div style={{ color: 'var(--lm-fg-muted)' }}>
                              {recipients.toLocaleString()} delivered
                            </div>
                          </div>
                        ) : (
                          <div style={{ color: 'var(--lm-fg-muted)' }}>
                            {recipients} active recipients
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenCampaign(campaign.id)}
                            className="lm-btn-secondary px-2.5 py-1.5 text-xs inline-flex items-center gap-1"
                            data-testid={`campaign-edit-btn-${campaign.id}`}
                          >
                            <PenSquare className="w-3.5 h-3.5" />
                            Compose
                          </button>
                          <button
                            type="button"
                            onClick={() => onDuplicateCampaign(campaign.id)}
                            className="lm-btn-secondary p-1.5"
                            title="Duplicate campaign"
                            aria-label={`Duplicate ${campaign.name}`}
                            data-testid={`campaign-duplicate-btn-${campaign.id}`}
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteCampaign(campaign.id)}
                            className="lm-btn-secondary p-1.5"
                            title="Delete campaign"
                            aria-label={`Delete ${campaign.name}`}
                            style={{ color: 'var(--lm-red)' }}
                            data-testid={`campaign-delete-btn-${campaign.id}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
