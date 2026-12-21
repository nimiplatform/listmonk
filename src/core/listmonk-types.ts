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

export interface ConnectedListmonkSession {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly serverLabel: string;
  readonly username: string;
  readonly authMode: ListmonkAuthMode;
  readonly serverVersion: string | null;
  readonly fromEmail: string | null;
  readonly rootUrl: string | null;
  readonly connectedAt: string;
  readonly proxyBaseUrl: string;
  readonly sessionOnly?: boolean;
}

export interface VerifiedListmonkTestResult {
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

export interface ListmonkNimiHostBridge {
  readonly getConnection: () => Promise<ConnectedListmonkSession | null>;
  readonly getReconnectHint?: () => Promise<ListmonkReconnectHint | null>;
  readonly testConnection: (payload: {
    readonly serverUrl: string;
    readonly username: string;
    readonly apiToken: string;
    readonly authMode?: ListmonkAuthMode;
  }) => Promise<VerifiedListmonkTestResult>;
  readonly connect: (payload: {
    readonly serverUrl: string;
    readonly username: string;
    readonly apiToken: string;
    readonly authMode?: ListmonkAuthMode;
  }) => Promise<ConnectedListmonkSession>;
  readonly disconnect: () => Promise<{ readonly ok: boolean }>;
  readonly openExternal: (url: string) => Promise<{ readonly ok: boolean }>;
}

export type ListmonkCampaignStatus =
  | 'draft'
  | 'scheduled'
  | 'running'
  | 'paused'
  | 'finished'
  | 'cancelled';

export type ListmonkContentType = 'markdown' | 'html' | 'richtext' | 'plain' | 'visual';

export interface ListmonkCampaignListRef {
  readonly id: number;
  readonly name: string;
}

export interface ListmonkCampaign {
  readonly id: number;
  readonly uuid: string;
  readonly created_at: string | null;
  readonly updated_at: string | null;
  readonly views: number;
  readonly clicks: number;
  readonly bounces: number;
  readonly lists: readonly ListmonkCampaignListRef[];
  readonly started_at: string | null;
  readonly to_send: number;
  readonly sent: number;
  readonly type: 'regular' | 'optin' | string;
  readonly name: string;
  readonly subject: string;
  readonly from_email: string;
  readonly body: string;
  readonly altbody: string | null;
  readonly send_at: string | null;
  readonly status: ListmonkCampaignStatus | string;
  readonly content_type: ListmonkContentType | string;
  readonly tags: readonly string[];
  readonly template_id: number | null;
  readonly messenger: string;
}

export interface ListmonkList {
  readonly id: number;
  readonly uuid: string;
  readonly created_at: string | null;
  readonly updated_at: string | null;
  readonly name: string;
  readonly type: 'public' | 'private' | 'temporary' | string;
  readonly optin: 'single' | 'double' | string;
  readonly status: 'active' | 'archived' | string;
  readonly tags: readonly string[];
  readonly description: string;
  readonly subscriber_count: number;
  readonly subscriber_statuses?: Readonly<Record<string, number>>;
}

export interface ListmonkTemplate {
  readonly id: number;
  readonly created_at: string | null;
  readonly updated_at: string | null;
  readonly name: string;
  readonly subject?: string;
  readonly type: 'campaign' | 'campaign_visual' | 'tx' | string;
  readonly body?: string;
  readonly is_default: boolean;
}

export interface ListmonkSubscriberListMembership {
  readonly id: number;
  readonly name: string;
  readonly type?: string;
  readonly subscription_status?: string;
}

export interface ListmonkSubscriber {
  readonly id: number;
  readonly uuid: string;
  readonly created_at: string | null;
  readonly updated_at: string | null;
  readonly email: string;
  readonly name: string;
  readonly status: 'enabled' | 'disabled' | 'blocklisted' | string;
  readonly lists: readonly ListmonkSubscriberListMembership[];
}

export interface ListmonkServerConfig {
  readonly root_url: string;
  readonly from_email: string;
  readonly from_emails: readonly string[];
  readonly version: string;
  readonly lang: string;
  readonly messengers: readonly string[];
  readonly media_provider: string;
}

export interface ListmonkDashboardCounts {
  readonly subscribers: {
    readonly total: number;
    readonly blocklisted: number;
    readonly orphans: number;
  };
  readonly lists: {
    readonly total: number;
    readonly private: number;
    readonly public: number;
    readonly optin_single: number;
    readonly optin_double: number;
  };
  readonly campaigns: {
    readonly total: number;
    readonly by_status: Readonly<Record<string, number>>;
  };
  readonly messages: number;
}

export interface ListmonkPagedResponse<T> {
  readonly results: readonly T[];
  readonly total: number;
  readonly page: number;
  readonly per_page: number;
  readonly query?: string;
  readonly search?: string;
}

export interface ListmonkDraftInput {
  readonly name: string;
  readonly subject: string;
  readonly body: string;
  readonly lists: readonly number[];
  readonly content_type: 'markdown' | 'html' | 'richtext' | 'plain';
  readonly from_email?: string;
  readonly template_id?: number | null;
  readonly tags?: readonly string[];
  readonly altbody?: string;
}

declare global {
  interface Window {
    listmonkNimiHost?: ListmonkNimiHostBridge;
  }
}
