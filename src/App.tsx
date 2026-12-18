import {
  AtSign,
  FileCode2,
  LayoutDashboard,
  List as ListIcon,
  Menu,
  Monitor,
  Moon,
  Send,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AiNewsletterDrawer,
  type AiDrawerTab,
} from './components/AiNewsletterDrawer';
import { CampaignComposerView } from './components/CampaignComposerView';
import { CampaignsView } from './components/CampaignsView';
import { DashboardView } from './components/DashboardView';
import { ListmonkBrand } from './components/ListmonkBrand';
import { ListsView } from './components/ListsView';
import { SubscribersView } from './components/SubscribersView';
import { TemplatesView } from './components/TemplatesView';
import { countCampaignRecipients } from './listmonk/analytics';
import { loadListmonkState, saveListmonkState } from './listmonk/storage';
import {
  createId,
  type Campaign,
  type ListmonkState,
  type ListOptin,
  type ListType,
  type Subscriber,
  type SubscriberStatus,
  type ThemePreference,
} from './listmonk/types';
import { attachListmonkCampaignsProvider } from './nimi/campaigns-provider';
import type { GeneratedNewsletterDraft } from './nimi/editor-ai';
import { startPassiveNimiLifecycleObserver } from './nimi/runtime';

export type NavTab = 'dashboard' | 'campaigns' | 'lists' | 'subscribers' | 'templates';

export function App() {
  const [state, setState] = useState<ListmonkState>(() => loadListmonkState());
  const stateRef = useRef<ListmonkState>(state);
  stateRef.current = state;

  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [activeCampaignId, setActiveCampaignId] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [openCsvImportNext, setOpenCsvImportNext] = useState(false);

  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [aiDrawerTab, setAiDrawerTab] = useState<AiDrawerTab>('draft');

  // Persist local state to browser localStorage
  useEffect(() => {
    saveListmonkState(state);
  }, [state]);

  // Apply surface theme preference cleanly (auto respects prefers-color-scheme)
  useEffect(() => {
    const root = document.documentElement;
    if (state.theme === 'auto') {
      root.removeAttribute('data-theme');
    } else {
      root.setAttribute('data-theme', state.theme);
    }
  }, [state.theme]);

  // Passive Nimi lifecycle observer & cross-app campaigns.v1 integration provider.
  // Never clears local campaigns/subscribers/lists on transient disconnects,
  // and never opens Nimi Center on startup.
  useEffect(() => {
    const stopLifecycle = startPassiveNimiLifecycleObserver();
    const stopProvider = attachListmonkCampaignsProvider({
      readState: () => stateRef.current,
    });
    return () => {
      stopProvider();
      stopLifecycle();
    };
  }, []);

  const activeCampaign =
    (activeCampaignId
      ? state.campaigns.find((c) => c.id === activeCampaignId)
      : null) ?? null;

  const openCampaignInComposer = useCallback((campaignId: string) => {
    setActiveCampaignId(campaignId);
    setActiveTab('campaigns');
    setMobileNavOpen(false);
  }, []);

  const handleCreateCampaign = useCallback(() => {
    const now = new Date().toISOString();
    const defaultTemplate =
      stateRef.current.templates.find((t) => t.isDefault) ??
      stateRef.current.templates[0];
    const defaultLists = stateRef.current.lists[0] ? [stateRef.current.lists[0].id] : [];
    const created: Campaign = {
      id: createId('cmp'),
      name: `Untitled Issue #${stateRef.current.campaigns.length + 1}`,
      subject: 'New Newsletter Issue',
      previewText: '',
      fromEmail: 'Signal & Craft Dispatch <dispatch@signalcraft.dev>',
      status: 'draft',
      format: 'markdown',
      templateId: defaultTemplate?.id ?? 'tpl_classic_clean',
      listIds: defaultLists,
      tags: ['draft'],
      body: `# New Newsletter Issue\n\nHi {{ .Subscriber.FirstName }},\n\nStart writing your newsletter in **Markdown** or switch to **HTML** above.\n`,
      scheduledAt: null,
      sentAt: null,
      metrics: { sent: 0, opens: 0, clicks: 0, bounces: 0 },
      createdAt: now,
      updatedAt: now,
    };
    setState((prev) => ({
      ...prev,
      campaigns: [created, ...prev.campaigns],
    }));
    setActiveCampaignId(created.id);
    setActiveTab('campaigns');
    setMobileNavOpen(false);
  }, []);

  const handleDuplicateCampaign = useCallback((campaignId: string) => {
    const now = new Date().toISOString();
    setState((prev) => {
      const source = prev.campaigns.find((c) => c.id === campaignId);
      if (!source) return prev;
      const copy: Campaign = {
        ...source,
        id: createId('cmp'),
        name: `${source.name} (Copy)`,
        status: 'draft',
        scheduledAt: null,
        sentAt: null,
        metrics: { sent: 0, opens: 0, clicks: 0, bounces: 0 },
        createdAt: now,
        updatedAt: now,
      };
      return { ...prev, campaigns: [copy, ...prev.campaigns] };
    });
  }, []);

  const handleDeleteCampaign = useCallback((campaignId: string) => {
    setState((prev) => ({
      ...prev,
      campaigns: prev.campaigns.filter((c) => c.id !== campaignId),
    }));
    setActiveCampaignId((current) => (current === campaignId ? null : current));
  }, []);

  const handleUpdateCampaign = useCallback(
    (campaignId: string, patch: Partial<Campaign>) => {
      const now = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        campaigns: prev.campaigns.map((c) =>
          c.id === campaignId ? { ...c, ...patch, updatedAt: now } : c,
        ),
      }));
    },
    [],
  );

  const handleSimulateTestSend = useCallback(
    (
      campaign: Campaign,
      record: {
        recipientEmail: string;
        recipientName: string;
        subject: string;
        byteLength: number;
      },
    ) => {
      const entry = {
        id: createId('test'),
        campaignId: campaign.id,
        campaignName: campaign.name,
        recipientEmail: record.recipientEmail,
        recipientName: record.recipientName,
        subject: record.subject,
        simulatedAt: new Date().toISOString(),
        byteLength: record.byteLength,
      };
      setState((prev) => ({
        ...prev,
        testSendLog: [entry, ...prev.testSendLog].slice(0, 30),
      }));
    },
    [],
  );

  const handleSimulateSendCampaign = useCallback((campaignId: string) => {
    const now = new Date().toISOString();
    setState((prev) => {
      const target = prev.campaigns.find((c) => c.id === campaignId);
      if (!target) return prev;
      const activeCount = Math.max(
        1,
        countCampaignRecipients(target.listIds, prev.subscribers),
      );
      const opens = Math.max(1, Math.round(activeCount * 0.52));
      const clicks = Math.max(0, Math.round(activeCount * 0.12));
      return {
        ...prev,
        campaigns: prev.campaigns.map((c) =>
          c.id === campaignId
            ? {
                ...c,
                status: 'sent',
                sentAt: now,
                scheduledAt: null,
                updatedAt: now,
                metrics: {
                  sent: activeCount,
                  opens,
                  clicks,
                  bounces: 0,
                },
              }
            : c,
        ),
      };
    });
  }, []);

  // List CRUD
  const handleCreateList = useCallback(
    (input: {
      name: string;
      type: ListType;
      optin: ListOptin;
      description: string;
      tags: string[];
    }) => {
      const now = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        lists: [
          ...prev.lists,
          {
            id: createId('list'),
            ...input,
            createdAt: now,
            updatedAt: now,
          },
        ],
      }));
    },
    [],
  );

  const handleUpdateList = useCallback(
    (
      listId: string,
      input: {
        name: string;
        type: ListType;
        optin: ListOptin;
        description: string;
        tags: string[];
      },
    ) => {
      const now = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        lists: prev.lists.map((l) =>
          l.id === listId ? { ...l, ...input, updatedAt: now } : l,
        ),
      }));
    },
    [],
  );

  const handleDeleteList = useCallback((listId: string) => {
    setState((prev) => ({
      ...prev,
      lists: prev.lists.filter((l) => l.id !== listId),
      subscribers: prev.subscribers.map((s) => ({
        ...s,
        listIds: s.listIds.filter((id) => id !== listId),
      })),
      campaigns: prev.campaigns.map((c) => ({
        ...c,
        listIds: c.listIds.filter((id) => id !== listId),
      })),
    }));
  }, []);

  // Subscriber CRUD
  const handleCreateSubscriber = useCallback(
    (input: {
      email: string;
      name: string;
      status: SubscriberStatus;
      listIds: string[];
      attribs: Record<string, unknown>;
    }) => {
      const now = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        subscribers: [
          {
            id: createId('sub'),
            ...input,
            createdAt: now,
            updatedAt: now,
          },
          ...prev.subscribers,
        ],
      }));
    },
    [],
  );

  const handleUpdateSubscriber = useCallback(
    (
      subscriberId: string,
      input: {
        email: string;
        name: string;
        status: SubscriberStatus;
        listIds: string[];
        attribs: Record<string, unknown>;
      },
    ) => {
      const now = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        subscribers: prev.subscribers.map((s) =>
          s.id === subscriberId ? { ...s, ...input, updatedAt: now } : s,
        ),
      }));
    },
    [],
  );

  const handleDeleteSubscriber = useCallback((subscriberId: string) => {
    setState((prev) => ({
      ...prev,
      subscribers: prev.subscribers.filter((s) => s.id !== subscriberId),
    }));
  }, []);

  const handleReplaceSubscribers = useCallback((nextSubscribers: readonly Subscriber[]) => {
    setState((prev) => ({ ...prev, subscribers: nextSubscribers }));
  }, []);

  // Template CRUD
  const handleCreateTemplate = useCallback(
    (input: { name: string; description: string; html: string }): string => {
      const id = createId('tpl');
      const now = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        templates: [
          ...prev.templates,
          {
            id,
            name: input.name,
            description: input.description,
            isDefault: prev.templates.length === 0,
            html: input.html,
            createdAt: now,
            updatedAt: now,
          },
        ],
      }));
      return id;
    },
    [],
  );

  const handleUpdateTemplate = useCallback(
    (
      templateId: string,
      patch: { name?: string; description?: string; html?: string },
    ) => {
      const now = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        templates: prev.templates.map((t) =>
          t.id === templateId ? { ...t, ...patch, updatedAt: now } : t,
        ),
      }));
    },
    [],
  );

  const handleSetDefaultTemplate = useCallback((templateId: string) => {
    setState((prev) => ({
      ...prev,
      templates: prev.templates.map((t) => ({
        ...t,
        isDefault: t.id === templateId,
      })),
    }));
  }, []);

  const handleDeleteTemplate = useCallback((templateId: string) => {
    setState((prev) => {
      if (prev.templates.length <= 1) return prev;
      const remaining = prev.templates.filter((t) => t.id !== templateId);
      const hasDefault = remaining.some((t) => t.isDefault);
      const normalized = hasDefault
        ? remaining
        : remaining.map((t, idx) => (idx === 0 ? { ...t, isDefault: true } : t));
      const fallbackId = normalized[0]!.id;
      return {
        ...prev,
        templates: normalized,
        campaigns: prev.campaigns.map((c) =>
          c.templateId === templateId ? { ...c, templateId: fallbackId } : c,
        ),
      };
    });
  }, []);

  // AI Drawer actions
  const handleOpenAiEditor = useCallback((tab: AiDrawerTab = 'draft') => {
    setAiDrawerTab(tab);
    setAiDrawerOpen(true);
  }, []);

  const handleInsertAiDraft = useCallback(
    (draft: GeneratedNewsletterDraft) => {
      const now = new Date().toISOString();
      if (activeCampaign) {
        handleUpdateCampaign(activeCampaign.id, {
          subject: draft.subject || activeCampaign.subject,
          previewText: draft.previewText || activeCampaign.previewText,
          format: 'markdown',
          body: draft.markdownBody,
        });
        return;
      }

      const defaultTemplate =
        stateRef.current.templates.find((t) => t.isDefault) ??
        stateRef.current.templates[0];
      const defaultLists = stateRef.current.lists[0] ? [stateRef.current.lists[0].id] : [];
      const created: Campaign = {
        id: createId('cmp'),
        name: draft.subject.slice(0, 64) || 'AI Newsletter Draft',
        subject: draft.subject,
        previewText: draft.previewText,
        fromEmail: 'Signal & Craft Dispatch <dispatch@signalcraft.dev>',
        status: 'draft',
        format: 'markdown',
        templateId: defaultTemplate?.id ?? 'tpl_classic_clean',
        listIds: defaultLists,
        tags: ['draft'],
        body: draft.markdownBody,
        scheduledAt: null,
        sentAt: null,
        metrics: { sent: 0, opens: 0, clicks: 0, bounces: 0 },
        createdAt: now,
        updatedAt: now,
      };
      setState((prev) => ({
        ...prev,
        campaigns: [created, ...prev.campaigns],
      }));
      setActiveCampaignId(created.id);
      setActiveTab('campaigns');
    },
    [activeCampaign, handleUpdateCampaign],
  );

  const handleApplySubjectVariant = useCallback(
    (variant: { subject: string; previewText: string }) => {
      const targetId = activeCampaign?.id ?? stateRef.current.campaigns[0]?.id;
      if (!targetId) return;
      handleUpdateCampaign(targetId, {
        subject: variant.subject,
        ...(variant.previewText ? { previewText: variant.previewText } : {}),
      });
      if (!activeCampaignId) {
        setActiveCampaignId(targetId);
        setActiveTab('campaigns');
      }
    },
    [activeCampaign, activeCampaignId, handleUpdateCampaign],
  );

  const handleReplaceCampaignBody = useCallback(
    (refinedBody: string) => {
      if (!activeCampaign) return;
      handleUpdateCampaign(activeCampaign.id, { body: refinedBody });
    },
    [activeCampaign, handleUpdateCampaign],
  );

  const cycleTheme = () => {
    const order: readonly ThemePreference[] = ['auto', 'light', 'dark'];
    const next = order[(order.indexOf(state.theme) + 1) % order.length]!;
    setState((prev) => ({ ...prev, theme: next }));
  };

  const navItems: readonly {
    id: NavTab;
    label: string;
    icon: typeof LayoutDashboard;
    count?: number;
  }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    {
      id: 'campaigns',
      label: 'Campaigns',
      icon: Send,
      count: state.campaigns.length,
    },
    { id: 'lists', label: 'Lists', icon: ListIcon, count: state.lists.length },
    {
      id: 'subscribers',
      label: 'Subscribers',
      icon: AtSign,
      count: state.subscribers.length,
    },
    {
      id: 'templates',
      label: 'Templates',
      icon: FileCode2,
      count: state.templates.length,
    },
  ];

  const handleNavSelect = (tab: NavTab) => {
    setActiveTab(tab);
    if (tab !== 'campaigns') {
      setActiveCampaignId(null);
    }
    setMobileNavOpen(false);
  };

  const sidebarContent = (
    <div className="flex flex-col h-full">
      <div
        className="px-4 py-4 border-b flex items-center justify-between"
        style={{ borderColor: 'var(--lm-border)' }}
      >
        <button
          type="button"
          onClick={() => handleNavSelect('dashboard')}
          className="cursor-pointer"
          aria-label="listmonk Dashboard"
        >
          <ListmonkBrand />
        </button>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          className="lg:hidden p-1 rounded cursor-pointer"
          aria-label="Close navigation"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 p-3 space-y-1" aria-label="Primary navigation">
        {navItems.map(({ id, label, icon: Icon, count }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                if (id === 'campaigns') {
                  setActiveCampaignId(null);
                }
                handleNavSelect(id);
              }}
              data-testid={`nav-${id}`}
              className="w-full px-3 py-2 rounded-lg text-sm font-medium flex items-center justify-between transition-colors cursor-pointer"
              style={{
                background: active ? 'var(--lm-primary-soft)' : 'transparent',
                color: active ? 'var(--lm-primary)' : 'var(--lm-fg-secondary)',
              }}
            >
              <span className="inline-flex items-center gap-2.5">
                <Icon className="w-4 h-4" />
                {label}
              </span>
              {count !== undefined && (
                <span
                  className="text-xs tabular-nums px-1.5 py-0.5 rounded-md"
                  style={{
                    background: active ? 'var(--lm-card)' : 'var(--lm-muted)',
                    color: active ? 'var(--lm-primary)' : 'var(--lm-fg-muted)',
                  }}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div
        className="p-3 border-t space-y-2"
        style={{ borderColor: 'var(--lm-border)' }}
      >
        <button
          type="button"
          onClick={() => handleOpenAiEditor('draft')}
          className="w-full lm-btn-secondary px-3 py-2 text-xs inline-flex items-center justify-center gap-1.5"
          data-testid="btn-open-ai-drawer"
        >
          <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--lm-primary)' }} />
          AI Newsletter Editor
        </button>

        <button
          type="button"
          onClick={cycleTheme}
          className="w-full px-3 py-1.5 rounded-lg text-xs inline-flex items-center justify-between cursor-pointer transition-colors"
          style={{ color: 'var(--lm-fg-muted)', background: 'var(--lm-faint)' }}
          data-testid="theme-toggle-btn"
        >
          <span className="inline-flex items-center gap-1.5">
            {state.theme === 'dark' ? (
              <Moon className="w-3.5 h-3.5" />
            ) : state.theme === 'light' ? (
              <Sun className="w-3.5 h-3.5" />
            ) : (
              <Monitor className="w-3.5 h-3.5" />
            )}
            Theme
          </span>
          <span className="capitalize font-medium">{state.theme}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div
      className="min-h-screen flex"
      style={{ background: 'var(--lm-body)', color: 'var(--lm-fg)' }}
    >
      {/* Desktop Sidebar */}
      <aside
        className="hidden lg:block w-60 shrink-0 border-r sticky top-0 h-screen"
        style={{ background: 'var(--lm-card)', borderColor: 'var(--lm-border)' }}
      >
        {sidebarContent}
      </aside>

      {/* Mobile Sidebar Overlay */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex bg-black/40">
          <aside
            className="w-64 h-full border-r shadow-xl"
            style={{ background: 'var(--lm-card)', borderColor: 'var(--lm-border)' }}
          >
            {sidebarContent}
          </aside>
          <div className="flex-1" onClick={() => setMobileNavOpen(false)} />
        </div>
      )}

      {/* Main Content Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Mobile Top Bar */}
        <div
          className="lg:hidden px-4 py-3 border-b flex items-center justify-between sticky top-0 z-20"
          style={{ background: 'var(--lm-card)', borderColor: 'var(--lm-border)' }}
        >
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            className="p-1.5 rounded-md cursor-pointer"
            aria-label="Open menu"
          >
            <Menu className="w-5 h-5" />
          </button>
          <ListmonkBrand />
          <button
            type="button"
            onClick={() => handleOpenAiEditor('draft')}
            className="p-1.5 rounded-md cursor-pointer"
            aria-label="Open AI Editor"
          >
            <Sparkles className="w-4 h-4" style={{ color: 'var(--lm-primary)' }} />
          </button>
        </div>

        <main className="flex-1 w-full max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
          {activeTab === 'dashboard' && (
            <DashboardView
              state={state}
              onOpenCampaign={openCampaignInComposer}
              onCreateCampaign={handleCreateCampaign}
              onNavigate={(tab) => handleNavSelect(tab)}
              onOpenImportCsv={() => {
                setOpenCsvImportNext(true);
                handleNavSelect('subscribers');
              }}
            />
          )}

          {activeTab === 'campaigns' && activeCampaign && (
            <CampaignComposerView
              campaign={activeCampaign}
              lists={state.lists}
              subscribers={state.subscribers}
              templates={state.templates}
              testSendLog={state.testSendLog}
              onBack={() => setActiveCampaignId(null)}
              onUpdateCampaign={(patch) =>
                handleUpdateCampaign(activeCampaign.id, patch)
              }
              onSimulateTestSend={(record) =>
                handleSimulateTestSend(activeCampaign, record)
              }
              onSimulateSendCampaign={() =>
                handleSimulateSendCampaign(activeCampaign.id)
              }
              onOpenAiEditor={handleOpenAiEditor}
            />
          )}

          {activeTab === 'campaigns' && !activeCampaign && (
            <CampaignsView
              campaigns={state.campaigns}
              lists={state.lists}
              subscribers={state.subscribers}
              onOpenCampaign={openCampaignInComposer}
              onCreateCampaign={handleCreateCampaign}
              onDuplicateCampaign={handleDuplicateCampaign}
              onDeleteCampaign={handleDeleteCampaign}
            />
          )}

          {activeTab === 'lists' && (
            <ListsView
              lists={state.lists}
              subscribers={state.subscribers}
              onCreateList={handleCreateList}
              onUpdateList={handleUpdateList}
              onDeleteList={handleDeleteList}
            />
          )}

          {activeTab === 'subscribers' && (
            <SubscribersView
              subscribers={state.subscribers}
              lists={state.lists}
              openImportOnMount={openCsvImportNext}
              onConsumeOpenImport={() => setOpenCsvImportNext(false)}
              onCreateSubscriber={handleCreateSubscriber}
              onUpdateSubscriber={handleUpdateSubscriber}
              onDeleteSubscriber={handleDeleteSubscriber}
              onReplaceSubscribers={handleReplaceSubscribers}
            />
          )}

          {activeTab === 'templates' && (
            <TemplatesView
              templates={state.templates}
              onCreateTemplate={handleCreateTemplate}
              onUpdateTemplate={handleUpdateTemplate}
              onSetDefaultTemplate={handleSetDefaultTemplate}
              onDeleteTemplate={handleDeleteTemplate}
            />
          )}
        </main>
      </div>

      {/* On-demand AI Newsletter Editor Drawer (only place <nimi-model-pill> is mounted) */}
      <AiNewsletterDrawer
        open={aiDrawerOpen}
        initialTab={aiDrawerTab}
        activeCampaign={activeCampaign}
        lists={state.lists}
        onClose={() => setAiDrawerOpen(false)}
        onInsertDraftIntoCampaign={handleInsertAiDraft}
        onApplySubjectVariant={handleApplySubjectVariant}
        onReplaceCampaignBody={handleReplaceCampaignBody}
      />
    </div>
  );
}

export default App;
