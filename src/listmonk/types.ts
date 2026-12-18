export type ListType = 'public' | 'private';
export type ListOptin = 'single' | 'double';
export type SubscriberStatus = 'subscribed' | 'unsubscribed' | 'bounced';
export type CampaignStatus = 'draft' | 'scheduled' | 'sent';
export type CampaignFormat = 'markdown' | 'html';
export type ThemePreference = 'auto' | 'light' | 'dark';

export interface SubscriberList {
  readonly id: string;
  readonly name: string;
  readonly type: ListType;
  readonly optin: ListOptin;
  readonly description: string;
  readonly tags: readonly string[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface Subscriber {
  readonly id: string;
  readonly email: string;
  readonly name: string;
  readonly status: SubscriberStatus;
  readonly listIds: readonly string[];
  readonly attribs: Readonly<Record<string, unknown>>;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface EmailTemplate {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly isDefault: boolean;
  readonly html: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface CampaignMetrics {
  readonly sent: number;
  readonly opens: number;
  readonly clicks: number;
  readonly bounces: number;
}

export interface Campaign {
  readonly id: string;
  readonly name: string;
  readonly subject: string;
  readonly previewText: string;
  readonly fromEmail: string;
  readonly status: CampaignStatus;
  readonly format: CampaignFormat;
  readonly templateId: string;
  readonly listIds: readonly string[];
  readonly tags: readonly string[];
  readonly body: string;
  readonly scheduledAt: string | null;
  readonly sentAt: string | null;
  readonly metrics: CampaignMetrics;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface TestSendRecord {
  readonly id: string;
  readonly campaignId: string;
  readonly campaignName: string;
  readonly recipientEmail: string;
  readonly recipientName: string;
  readonly subject: string;
  readonly simulatedAt: string;
  readonly byteLength: number;
}

export interface SubscriberGrowthPoint {
  readonly month: string;
  readonly totalSubscribers: number;
  readonly newSubscribers: number;
  readonly unsubscribed: number;
}

export interface ListmonkState {
  readonly version: 1;
  readonly lists: readonly SubscriberList[];
  readonly subscribers: readonly Subscriber[];
  readonly templates: readonly EmailTemplate[];
  readonly campaigns: readonly Campaign[];
  readonly testSendLog: readonly TestSendRecord[];
  readonly growthHistory: readonly SubscriberGrowthPoint[];
  readonly theme: ThemePreference;
}

export function createId(prefix: string): string {
  const random = Math.random().toString(36).slice(2, 8);
  const stamp = Date.now().toString(36).slice(-5);
  return `${prefix}_${stamp}_${random}`;
}
