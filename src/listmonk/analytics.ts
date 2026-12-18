import type { Campaign, ListmonkState, Subscriber, SubscriberList } from './types';

export interface DashboardMetrics {
  readonly totalSubscribers: number;
  readonly activeSubscribers: number;
  readonly unsubscribedCount: number;
  readonly bouncedCount: number;
  readonly subscriberGrowthPct: number;
  readonly activeListsCount: number;
  readonly publicListsCount: number;
  readonly privateListsCount: number;
  readonly totalCampaigns: number;
  readonly sentCampaignsCount: number;
  readonly scheduledCampaignsCount: number;
  readonly draftCampaignsCount: number;
  readonly totalEmailsDelivered: number;
  readonly averageOpenRatePct: number;
  readonly averageClickRatePct: number;
}

export interface ListSubscriberCounts {
  readonly listId: string;
  readonly activeCount: number;
  readonly totalCount: number;
}

export function computeCampaignOpenRatePct(campaign: Campaign): number {
  if (campaign.metrics.sent <= 0) return 0;
  return Math.round((campaign.metrics.opens / campaign.metrics.sent) * 1000) / 10;
}

export function computeCampaignClickRatePct(campaign: Campaign): number {
  if (campaign.metrics.sent <= 0) return 0;
  return Math.round((campaign.metrics.clicks / campaign.metrics.sent) * 1000) / 10;
}

export function countCampaignRecipients(
  listIds: readonly string[],
  subscribers: readonly Subscriber[],
): number {
  if (listIds.length === 0) return 0;
  const target = new Set(listIds);
  let count = 0;
  for (const sub of subscribers) {
    if (sub.status !== 'subscribed') continue;
    if (sub.listIds.some((id) => target.has(id))) {
      count += 1;
    }
  }
  return count;
}

export function computeListSubscriberCounts(
  lists: readonly SubscriberList[],
  subscribers: readonly Subscriber[],
): ReadonlyMap<string, ListSubscriberCounts> {
  const counts = new Map<string, { activeCount: number; totalCount: number }>();
  for (const list of lists) {
    counts.set(list.id, { activeCount: 0, totalCount: 0 });
  }
  for (const sub of subscribers) {
    for (const listId of sub.listIds) {
      const entry = counts.get(listId);
      if (!entry) continue;
      entry.totalCount += 1;
      if (sub.status === 'subscribed') {
        entry.activeCount += 1;
      }
    }
  }
  const result = new Map<string, ListSubscriberCounts>();
  for (const [listId, entry] of counts.entries()) {
    result.set(listId, {
      listId,
      activeCount: entry.activeCount,
      totalCount: entry.totalCount,
    });
  }
  return result;
}

export function computeDashboardMetrics(state: ListmonkState): DashboardMetrics {
  const activeSubscribers = state.subscribers.filter((s) => s.status === 'subscribed').length;
  const unsubscribedCount = state.subscribers.filter((s) => s.status === 'unsubscribed').length;
  const bouncedCount = state.subscribers.filter((s) => s.status === 'bounced').length;

  const publicListsCount = state.lists.filter((l) => l.type === 'public').length;
  const privateListsCount = state.lists.filter((l) => l.type === 'private').length;

  const sentCampaigns = state.campaigns.filter((c) => c.status === 'sent');
  const scheduledCampaignsCount = state.campaigns.filter((c) => c.status === 'scheduled').length;
  const draftCampaignsCount = state.campaigns.filter((c) => c.status === 'draft').length;

  const totalSent = sentCampaigns.reduce((sum, c) => sum + c.metrics.sent, 0);
  const totalOpens = sentCampaigns.reduce((sum, c) => sum + c.metrics.opens, 0);
  const totalClicks = sentCampaigns.reduce((sum, c) => sum + c.metrics.clicks, 0);

  const averageOpenRatePct =
    totalSent > 0 ? Math.round((totalOpens / totalSent) * 1000) / 10 : 0;
  const averageClickRatePct =
    totalSent > 0 ? Math.round((totalClicks / totalSent) * 1000) / 10 : 0;

  let subscriberGrowthPct = 0;
  if (state.growthHistory.length >= 2) {
    const prev = state.growthHistory[state.growthHistory.length - 2]!.totalSubscribers;
    const latest = state.growthHistory[state.growthHistory.length - 1]!.totalSubscribers;
    if (prev > 0) {
      subscriberGrowthPct = Math.round(((latest - prev) / prev) * 1000) / 10;
    }
  }

  return {
    totalSubscribers: state.subscribers.length,
    activeSubscribers,
    unsubscribedCount,
    bouncedCount,
    subscriberGrowthPct,
    activeListsCount: state.lists.length,
    publicListsCount,
    privateListsCount,
    totalCampaigns: state.campaigns.length,
    sentCampaignsCount: sentCampaigns.length,
    scheduledCampaignsCount,
    draftCampaignsCount,
    totalEmailsDelivered: totalSent,
    averageOpenRatePct,
    averageClickRatePct,
  };
}
