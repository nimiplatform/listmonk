import {
  ArrowUpRight,
  AtSign,
  List as ListIcon,
  MailCheck,
  PenSquare,
  Send,
  TrendingUp,
  Upload,
} from 'lucide-react';
import {
  computeCampaignClickRatePct,
  computeCampaignOpenRatePct,
  computeDashboardMetrics,
  countCampaignRecipients,
} from '../listmonk/analytics';
import type { Campaign, ListmonkState } from '../listmonk/types';

interface DashboardViewProps {
  readonly state: ListmonkState;
  readonly onOpenCampaign: (campaignId: string) => void;
  readonly onCreateCampaign: () => void;
  readonly onNavigate: (tab: 'lists' | 'subscribers' | 'campaigns') => void;
  readonly onOpenImportCsv: () => void;
}

function statusPillStyle(status: Campaign['status']): {
  bg: string;
  color: string;
  label: string;
} {
  if (status === 'sent') {
    return { bg: 'var(--lm-green-bg)', color: 'var(--lm-green)', label: 'Sent' };
  }
  if (status === 'scheduled') {
    return { bg: 'var(--lm-blue-bg)', color: 'var(--lm-blue)', label: 'Scheduled' };
  }
  return { bg: 'var(--lm-amber-bg)', color: 'var(--lm-amber)', label: 'Draft' };
}

function formatShortDate(iso: string | null): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function DashboardView({
  state,
  onOpenCampaign,
  onCreateCampaign,
  onNavigate,
  onOpenImportCsv,
}: DashboardViewProps) {
  const metrics = computeDashboardMetrics(state);
  const listNameById = new Map(state.lists.map((l) => [l.id, l.name]));
  const recentCampaigns = [...state.campaigns].sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt),
  );
  const sentCampaigns = state.campaigns.filter((c) => c.status === 'sent');

  // SVG chart scales for subscriber growth
  const growth = state.growthHistory;
  const maxTotal = Math.max(100, ...growth.map((g) => g.totalSubscribers));
  const minTotal = Math.max(0, Math.min(...growth.map((g) => g.totalSubscribers)) - 400);
  const rangeTotal = Math.max(1, maxTotal - minTotal);

  const chartWidth = 440;
  const chartHeight = 148;
  const padX = 24;
  const padY = 18;
  const plotW = chartWidth - padX * 2;
  const plotH = chartHeight - padY * 2;

  const linePoints = growth
    .map((pt, idx) => {
      const x =
        growth.length <= 1
          ? padX + plotW / 2
          : padX + (idx / (growth.length - 1)) * plotW;
      const y =
        padY + plotH - ((pt.totalSubscribers - minTotal) / rangeTotal) * plotH;
      return { x, y, ...pt };
    });

  const polylineStr = linePoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaStr =
    linePoints.length > 0
      ? `${linePoints[0]!.x.toFixed(1)},${(padY + plotH).toFixed(1)} ${polylineStr} ${linePoints[linePoints.length - 1]!.x.toFixed(1)},${(padY + plotH).toFixed(1)}`
      : '';

  return (
    <div className="space-y-6" data-testid="view-dashboard">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Dashboard</h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--lm-fg-muted)' }}>
            Subscriber growth, active lists, and campaign delivery overview
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="lm-btn-secondary px-3 py-2 inline-flex items-center gap-1.5"
            onClick={onOpenImportCsv}
            data-testid="dashboard-import-csv-btn"
          >
            <Upload className="w-4 h-4" />
            Import CSV
          </button>
          <button
            type="button"
            className="lm-btn-primary px-3.5 py-2 inline-flex items-center gap-1.5"
            onClick={onCreateCampaign}
            data-testid="dashboard-new-campaign-btn"
          >
            <PenSquare className="w-4 h-4" />
            New Campaign
          </button>
        </div>
      </header>

      {/* KPI Row */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <article
          className="lm-card p-4 flex flex-col justify-between gap-3"
          data-testid="kpi-subscribers"
        >
          <div className="flex items-center justify-between">
            <span
              className="text-xs font-medium uppercase tracking-wider inline-flex items-center gap-1.5"
              style={{ color: 'var(--lm-fg-muted)' }}
            >
              <AtSign className="w-3.5 h-3.5" />
              Subscribers
            </span>
            <span
              className="lm-badge tabular-nums"
              style={{ background: 'var(--lm-green-bg)', color: 'var(--lm-green)' }}
            >
              <TrendingUp className="w-3 h-3" />+{metrics.subscriberGrowthPct}%
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('subscribers')}
            className="text-left text-3xl font-bold tracking-tight tabular-nums hover:opacity-80 cursor-pointer"
          >
            {metrics.totalSubscribers.toLocaleString()}
          </button>
          <div
            className="flex items-center justify-between text-xs pt-2 border-t tabular-nums"
            style={{ borderColor: 'var(--lm-border)', color: 'var(--lm-fg-muted)' }}
          >
            <span>
              <strong style={{ color: 'var(--lm-fg)' }}>{metrics.activeSubscribers}</strong>{' '}
              subscribed
            </span>
            <span>
              <strong style={{ color: 'var(--lm-fg)' }}>{metrics.unsubscribedCount}</strong>{' '}
              unsub ·{' '}
              <strong style={{ color: 'var(--lm-fg)' }}>{metrics.bouncedCount}</strong>{' '}
              bounced
            </span>
          </div>
        </article>

        <article
          className="lm-card p-4 flex flex-col justify-between gap-3"
          data-testid="kpi-lists"
        >
          <div className="flex items-center justify-between">
            <span
              className="text-xs font-medium uppercase tracking-wider inline-flex items-center gap-1.5"
              style={{ color: 'var(--lm-fg-muted)' }}
            >
              <ListIcon className="w-3.5 h-3.5" />
              Active Lists
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('lists')}
            className="text-left text-3xl font-bold tracking-tight tabular-nums hover:opacity-80 cursor-pointer"
          >
            {metrics.activeListsCount}
          </button>
          <div
            className="flex items-center justify-between text-xs pt-2 border-t tabular-nums"
            style={{ borderColor: 'var(--lm-border)', color: 'var(--lm-fg-muted)' }}
          >
            <span>
              <strong style={{ color: 'var(--lm-fg)' }}>{metrics.publicListsCount}</strong>{' '}
              public
            </span>
            <span>
              <strong style={{ color: 'var(--lm-fg)' }}>{metrics.privateListsCount}</strong>{' '}
              private
            </span>
          </div>
        </article>

        <article
          className="lm-card p-4 flex flex-col justify-between gap-3"
          data-testid="kpi-campaigns"
        >
          <div className="flex items-center justify-between">
            <span
              className="text-xs font-medium uppercase tracking-wider inline-flex items-center gap-1.5"
              style={{ color: 'var(--lm-fg-muted)' }}
            >
              <Send className="w-3.5 h-3.5" />
              Sent Campaigns
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('campaigns')}
            className="text-left text-3xl font-bold tracking-tight tabular-nums hover:opacity-80 cursor-pointer"
          >
            {metrics.sentCampaignsCount}
          </button>
          <div
            className="flex items-center justify-between text-xs pt-2 border-t tabular-nums"
            style={{ borderColor: 'var(--lm-border)', color: 'var(--lm-fg-muted)' }}
          >
            <span>
              <strong style={{ color: 'var(--lm-fg)' }}>{metrics.draftCampaignsCount}</strong>{' '}
              draft
            </span>
            <span>
              <strong style={{ color: 'var(--lm-fg)' }}>
                {metrics.scheduledCampaignsCount}
              </strong>{' '}
              scheduled
            </span>
          </div>
        </article>

        <article
          className="lm-card p-4 flex flex-col justify-between gap-3"
          data-testid="kpi-engagement"
        >
          <div className="flex items-center justify-between">
            <span
              className="text-xs font-medium uppercase tracking-wider inline-flex items-center gap-1.5"
              style={{ color: 'var(--lm-fg-muted)' }}
            >
              <MailCheck className="w-3.5 h-3.5" />
              Avg Open / Click
            </span>
          </div>
          <div className="flex items-baseline gap-2.5 tabular-nums">
            <span className="text-3xl font-bold tracking-tight">
              {metrics.averageOpenRatePct.toFixed(1)}%
            </span>
            <span className="text-base font-semibold" style={{ color: 'var(--lm-primary)' }}>
              {metrics.averageClickRatePct.toFixed(1)}% CTR
            </span>
          </div>
          <div
            className="flex items-center justify-between text-xs pt-2 border-t tabular-nums"
            style={{ borderColor: 'var(--lm-border)', color: 'var(--lm-fg-muted)' }}
          >
            <span>
              <strong style={{ color: 'var(--lm-fg)' }}>
                {metrics.totalEmailsDelivered.toLocaleString()}
              </strong>{' '}
              delivered
            </span>
            <span>across {metrics.sentCampaignsCount} sends</span>
          </div>
        </article>
      </section>

      {/* Charts Row */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <article className="lm-card p-4">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="text-sm font-semibold">Subscriber Growth Trend</h2>
              <p className="text-xs" style={{ color: 'var(--lm-fg-muted)' }}>
                6-month historical audience trajectory
              </p>
            </div>
            <span className="text-xs font-medium tabular-nums" style={{ color: 'var(--lm-primary)' }}>
              {growth[growth.length - 1]?.totalSubscribers.toLocaleString() ?? '0'} reach
            </span>
          </div>
          <svg
            viewBox={`0 0 ${chartWidth} ${chartHeight + 22}`}
            className="w-full h-44"
            role="img"
            aria-label="Subscriber growth trend chart"
          >
            <defs>
              <linearGradient id="lmGrowthFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--lm-primary)" stopOpacity="0.24" />
                <stop offset="100%" stopColor="var(--lm-primary)" stopOpacity="0.02" />
              </linearGradient>
            </defs>
            {[0, 0.5, 1].map((t) => {
              const y = padY + plotH * t;
              return (
                <line
                  key={t}
                  x1={padX}
                  x2={chartWidth - padX}
                  y1={y}
                  y2={y}
                  stroke="var(--lm-border)"
                  strokeDasharray="3 3"
                />
              );
            })}
            {areaStr && <polygon points={areaStr} fill="url(#lmGrowthFill)" />}
            {polylineStr && (
              <polyline
                fill="none"
                stroke="var(--lm-primary)"
                strokeWidth="2.5"
                strokeLinejoin="round"
                strokeLinecap="round"
                points={polylineStr}
              />
            )}
            {linePoints.map((pt) => (
              <g key={pt.month}>
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r="4"
                  fill="var(--lm-card)"
                  stroke="var(--lm-primary)"
                  strokeWidth="2.2"
                />
                <text
                  x={pt.x}
                  y={chartHeight + 12}
                  textAnchor="middle"
                  fontSize="11"
                  fill="var(--lm-fg-muted)"
                >
                  {pt.month}
                </text>
              </g>
            ))}
          </svg>
        </article>

        <article className="lm-card p-4">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="text-sm font-semibold">Sent Campaign Engagement</h2>
              <p className="text-xs" style={{ color: 'var(--lm-fg-muted)' }}>
                Open rate vs. link click-through rate by edition
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs" style={{ color: 'var(--lm-fg-muted)' }}>
              <span className="inline-flex items-center gap-1">
                <span
                  className="w-2.5 h-2.5 rounded-sm inline-block"
                  style={{ background: 'var(--lm-primary)' }}
                />
                Opens
              </span>
              <span className="inline-flex items-center gap-1">
                <span
                  className="w-2.5 h-2.5 rounded-sm inline-block"
                  style={{ background: 'var(--lm-green)' }}
                />
                Clicks
              </span>
            </div>
          </div>
          {sentCampaigns.length === 0 ? (
            <div
              className="h-44 flex items-center justify-center text-sm"
              style={{ color: 'var(--lm-fg-muted)' }}
            >
              No sent campaigns yet.
            </div>
          ) : (
            <div className="space-y-4 pt-1">
              {sentCampaigns.slice(0, 4).map((campaign) => {
                const openPct = computeCampaignOpenRatePct(campaign);
                const clickPct = computeCampaignClickRatePct(campaign);
                return (
                  <div key={campaign.id} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => onOpenCampaign(campaign.id)}
                        className="font-medium truncate text-left hover:underline cursor-pointer"
                      >
                        {campaign.name}
                      </button>
                      <span className="tabular-nums shrink-0" style={{ color: 'var(--lm-fg-muted)' }}>
                        {openPct.toFixed(1)}% open · {clickPct.toFixed(1)}% click
                      </span>
                    </div>
                    <div
                      className="h-2.5 rounded-full overflow-hidden flex"
                      style={{ background: 'var(--lm-muted)' }}
                    >
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.min(100, openPct)}%`,
                          background: 'var(--lm-primary)',
                        }}
                      />
                    </div>
                    <div
                      className="h-1.5 rounded-full overflow-hidden flex"
                      style={{ background: 'var(--lm-muted)' }}
                    >
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.min(100, clickPct * 3)}%`,
                          background: 'var(--lm-green)',
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </article>
      </section>

      {/* Recent Campaigns Table */}
      <section className="lm-card overflow-hidden" data-testid="dashboard-recent-campaigns">
        <div
          className="px-4 py-3 border-b flex items-center justify-between"
          style={{ borderColor: 'var(--lm-border)' }}
        >
          <h2 className="text-sm font-semibold">Recent Campaigns</h2>
          <button
            type="button"
            className="text-xs font-medium inline-flex items-center gap-1 hover:underline cursor-pointer"
            style={{ color: 'var(--lm-primary)' }}
            onClick={() => onNavigate('campaigns')}
          >
            View all
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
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
                <th className="py-2.5 px-4 font-medium">Campaign</th>
                <th className="py-2.5 px-3 font-medium">Status</th>
                <th className="py-2.5 px-3 font-medium">Lists</th>
                <th className="py-2.5 px-3 font-medium text-right">Opens / Clicks</th>
                <th className="py-2.5 px-4 font-medium text-right">Date</th>
              </tr>
            </thead>
            <tbody>
              {recentCampaigns.map((campaign) => {
                const pill = statusPillStyle(campaign.status);
                const openPct = computeCampaignOpenRatePct(campaign);
                const clickPct = computeCampaignClickRatePct(campaign);
                const recipients =
                  campaign.status === 'sent'
                    ? campaign.metrics.sent
                    : countCampaignRecipients(campaign.listIds, state.subscribers);

                return (
                  <tr
                    key={campaign.id}
                    className="border-b last:border-b-0 transition-colors"
                    style={{ borderColor: 'var(--lm-border)' }}
                  >
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => onOpenCampaign(campaign.id)}
                        className="text-left group cursor-pointer"
                        data-testid={`dashboard-campaign-row-${campaign.id}`}
                      >
                        <div className="font-medium group-hover:underline">
                          {campaign.name}
                        </div>
                        <div
                          className="text-xs truncate max-w-md mt-0.5"
                          style={{ color: 'var(--lm-fg-muted)' }}
                        >
                          {campaign.subject}
                        </div>
                      </button>
                    </td>
                    <td className="py-3 px-3">
                      <span
                        className="lm-badge"
                        style={{ background: pill.bg, color: pill.color }}
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full"
                          style={{ background: pill.color }}
                        />
                        {pill.label}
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
                    <td className="py-3 px-3 text-right tabular-nums text-xs">
                      {campaign.status === 'sent' ? (
                        <div>
                          <span className="font-semibold">{openPct.toFixed(1)}%</span>
                          <span style={{ color: 'var(--lm-fg-muted)' }}>
                            {' '}
                            / {clickPct.toFixed(1)}%
                          </span>
                          <div style={{ color: 'var(--lm-fg-muted)' }}>
                            {recipients.toLocaleString()} sent
                          </div>
                        </div>
                      ) : (
                        <span style={{ color: 'var(--lm-fg-muted)' }}>
                          ~{recipients} target subs
                        </span>
                      )}
                    </td>
                    <td
                      className="py-3 px-4 text-right text-xs tabular-nums"
                      style={{ color: 'var(--lm-fg-muted)' }}
                    >
                      {campaign.status === 'scheduled' && campaign.scheduledAt
                        ? formatShortDate(campaign.scheduledAt)
                        : campaign.status === 'sent' && campaign.sentAt
                          ? formatShortDate(campaign.sentAt)
                          : formatShortDate(campaign.updatedAt)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
