import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';
import {
  createDraftCampaign,
  fetchCampaignDetail,
  fetchCampaigns,
  fetchDashboardCounts,
  fetchLists,
  fetchServerConfig,
  fetchSubscribers,
  fetchTemplates,
  getListmonkHostBridge,
  updateDraftCampaign,
} from '@/core/listmonk-api';
import type {
  ConnectedListmonkSession,
  ListmonkCampaign,
  ListmonkDashboardCounts,
  ListmonkList,
  ListmonkReconnectHint,
  ListmonkServerConfig,
  ListmonkSubscriber,
  ListmonkTemplate,
} from '@/core/listmonk-types';
import { attachPassiveNimiLifecycle } from '@/nimi/runtime';
import { CampaignsView } from './components/CampaignsView';
import { ConnectServerView } from './components/ConnectServerView';
import { DraftEditorView, type DraftFormState } from './components/DraftEditorView';
import { ListsView } from './components/ListsView';
import { NewsletterCopilotDrawer } from './components/NewsletterCopilotDrawer';
import { Sidebar, type ActiveSection } from './components/Sidebar';
import { SubscribersView } from './components/SubscribersView';
import { TemplatesAndStatsView } from './components/TemplatesAndStatsView';

function createBlankDraft(defaultFromEmail: string, defaultListIds: readonly number[] = []): DraftFormState {
  return {
    id: null,
    name: '',
    subject: '',
    fromEmail: defaultFromEmail,
    contentType: 'markdown',
    templateId: null,
    listIds: [...defaultListIds],
    tagsText: '',
    body: '',
  };
}

export const App: React.FC = () => {
  const [booting, setBooting] = useState(true);
  const [session, setSession] = useState<ConnectedListmonkSession | null>(null);
  const [reconnectHint, setReconnectHint] = useState<ListmonkReconnectHint | null>(null);
  const [sessionOnlyBannerDismissed, setSessionOnlyBannerDismissed] = useState(false);
  const [switchingServer, setSwitchingServer] = useState(false);
  const [activeSection, setActiveSection] = useState<ActiveSection>('campaigns');
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [nimiSessionResetNonce, setNimiSessionResetNonce] = useState(0);
  const nimiSessionEpochRef = useRef(0);

  // Live server data
  const [serverConfig, setServerConfig] = useState<ListmonkServerConfig | null>(null);
  const [dashboardCounts, setDashboardCounts] = useState<ListmonkDashboardCounts | null>(null);
  const [lists, setLists] = useState<readonly ListmonkList[]>([]);
  const [templates, setTemplates] = useState<readonly ListmonkTemplate[]>([]);

  // Campaigns state
  const [campaigns, setCampaigns] = useState<readonly ListmonkCampaign[]>([]);
  const [campaignsTotal, setCampaignsTotal] = useState(0);
  const [campaignStatusFilter, setCampaignStatusFilter] = useState('all');
  const [campaignQuery, setCampaignQuery] = useState('');
  const [loadingCampaigns, setLoadingCampaigns] = useState(false);

  // Subscribers state (paginated read-only; strictly isolated from AI context)
  const [subscribers, setSubscribers] = useState<readonly ListmonkSubscriber[]>([]);
  const [subscribersTotal, setSubscribersTotal] = useState(0);
  const [subscribersPage, setSubscribersPage] = useState(1);
  const [subscribersSearch, setSubscribersSearch] = useState('');
  const [subscribersStatus, setSubscribersStatus] = useState('all');
  const [subscribersListId, setSubscribersListId] = useState<number | null>(null);
  const [loadingSubscribers, setLoadingSubscribers] = useState(false);

  // Lists / Templates loading & global error banner
  const [loadingCore, setLoadingCore] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);

  // Draft composer state
  const [draft, setDraft] = useState<DraftFormState>(() => createBlankDraft(''));
  const [loadingDraft, setLoadingDraft] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);

  // Passive Nimi lifecycle subscription (never calls requireNimiRuntime on boot,
  // clears only ephemeral Nimi Copilot output on sign-out/revoke/switch, keeps listmonk session & open draft intact)
  useEffect(
    () =>
      attachPassiveNimiLifecycle({
        onAccountSessionCleared: () => {
          nimiSessionEpochRef.current += 1;
          setNimiSessionResetNonce((prev) => prev + 1);
        },
      }),
    [],
  );

  // Keyboard shortcut Alt+L for on-demand Newsletter Editor Copilot
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === 'l') {
        if (session && !switchingServer) {
          event.preventDefault();
          setCopilotOpen((prev) => !prev);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [session, switchingServer]);

  // Restore saved connection profile from Electron main process (no apiToken exposed)
  useEffect(() => {
    let active = true;
    const host = getListmonkHostBridge();
    if (!host) {
      setBooting(false);
      return;
    }
    void Promise.all([
      host.getConnection(),
      host.getReconnectHint ? host.getReconnectHint().catch(() => null) : Promise.resolve(null),
    ])
      .then(([saved, hint]) => {
        if (!active) return;
        if (saved) {
          setSession(saved);
          setReconnectHint(null);
          setDraft((prev) =>
            prev.fromEmail ? prev : createBlankDraft(saved.fromEmail ?? ''),
          );
        } else if (hint) {
          setReconnectHint(hint);
        }
      })
      .catch(() => {
        // Fresh or unreadable connection falls back cleanly to ConnectServerView.
      })
      .finally(() => {
        if (active) setBooting(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const loadCoreData = useCallback(async (activeSession: ConnectedListmonkSession) => {
    setLoadingCore(true);
    setWorkspaceError(null);
    try {
      const [cfg, counts, listsPage, tpls] = await Promise.all([
        fetchServerConfig(activeSession).catch(() => null),
        fetchDashboardCounts(activeSession),
        fetchLists(activeSession, { perPage: 100 }),
        fetchTemplates(activeSession).catch(() => []),
      ]);
      setServerConfig(cfg);
      setDashboardCounts(counts);
      setLists(listsPage.results);
      setTemplates(tpls);
      if (cfg?.from_email) {
        setDraft((prev) => (prev.fromEmail ? prev : { ...prev, fromEmail: cfg.from_email }));
      }
    } catch (error) {
      setWorkspaceError(
        error instanceof Error ? error.message : 'Unable to load data from listmonk server.',
      );
    } finally {
      setLoadingCore(false);
    }
  }, []);

  const loadCampaignsData = useCallback(
    async (activeSession: ConnectedListmonkSession, status: string, query: string) => {
      setLoadingCampaigns(true);
      try {
        const res = await fetchCampaigns(activeSession, {
          status,
          query,
          perPage: 40,
          noBody: true,
        });
        setCampaigns(res.results);
        setCampaignsTotal(res.total);
      } catch (error) {
        setWorkspaceError(
          error instanceof Error ? error.message : 'Failed to load campaigns from listmonk.',
        );
      } finally {
        setLoadingCampaigns(false);
      }
    },
    [],
  );

  const loadSubscribersData = useCallback(
    async (
      activeSession: ConnectedListmonkSession,
      page: number,
      search: string,
      status: string,
      listId: number | null,
    ) => {
      setLoadingSubscribers(true);
      try {
        const res = await fetchSubscribers(activeSession, {
          page,
          perPage: 20,
          search,
          status,
          listId: listId ?? undefined,
        });
        setSubscribers(res.results);
        setSubscribersTotal(res.total);
      } catch (error) {
        setWorkspaceError(
          error instanceof Error ? error.message : 'Failed to load subscribers from listmonk.',
        );
      } finally {
        setLoadingSubscribers(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!session) return;
    void loadCoreData(session);
  }, [session, loadCoreData]);

  useEffect(() => {
    if (!session) return;
    void loadCampaignsData(session, campaignStatusFilter, campaignQuery);
  }, [session, campaignStatusFilter, campaignQuery, loadCampaignsData]);

  useEffect(() => {
    if (!session || activeSection !== 'subscribers') return;
    void loadSubscribersData(
      session,
      subscribersPage,
      subscribersSearch,
      subscribersStatus,
      subscribersListId,
    );
  }, [
    session,
    activeSection,
    subscribersPage,
    subscribersSearch,
    subscribersStatus,
    subscribersListId,
    loadSubscribersData,
  ]);

  const handleOpenExternal = useCallback((url: string) => {
    const host = getListmonkHostBridge();
    if (host) {
      void host.openExternal(url).catch(() => undefined);
    }
  }, []);

  const handleDisconnect = useCallback(async () => {
    const host = getListmonkHostBridge();
    if (host) {
      await host.disconnect().catch(() => undefined);
    }
    setCopilotOpen(false);
    setSwitchingServer(false);
    setSession(null);
    setReconnectHint(null);
    setSessionOnlyBannerDismissed(false);
    setServerConfig(null);
    setDashboardCounts(null);
    setLists([]);
    setTemplates([]);
    setCampaigns([]);
    setSubscribers([]);
    setDraft(createBlankDraft(''));
    setWorkspaceError(null);
  }, []);

  const handleStartNewDraft = useCallback(
    (preselectedListIds: readonly number[] = []) => {
      setSaveError(null);
      setSaveSuccess(null);
      setDraft(
        createBlankDraft(
          serverConfig?.from_email || session?.fromEmail || '',
          preselectedListIds,
        ),
      );
      setActiveSection('draft-editor');
    },
    [serverConfig?.from_email, session?.fromEmail],
  );

  const handleEditDraft = useCallback(
    async (campaignId: number) => {
      if (!session) return;
      setSaveError(null);
      setSaveSuccess(null);
      setLoadingDraft(true);
      setActiveSection('draft-editor');
      try {
        const detail = await fetchCampaignDetail(session, campaignId);
        const ct =
          detail.content_type === 'html'
          || detail.content_type === 'richtext'
          || detail.content_type === 'plain'
            ? detail.content_type
            : 'markdown';
        setDraft({
          id: detail.id,
          name: detail.name,
          subject: detail.subject,
          fromEmail: detail.from_email || serverConfig?.from_email || session.fromEmail || '',
          contentType: ct,
          templateId: detail.template_id ?? null,
          listIds: detail.lists.map((l) => l.id).filter((id) => id > 0),
          tagsText: detail.tags.join(', '),
          body: detail.body || '',
        });
      } catch (error) {
        setSaveError(
          error instanceof Error ? error.message : 'Unable to load draft campaign details.',
        );
      } finally {
        setLoadingDraft(false);
      }
    },
    [session, serverConfig?.from_email],
  );

  const handleSaveDraft = useCallback(async () => {
    if (!session || savingDraft) return;
    setSaveError(null);
    setSaveSuccess(null);
    setSavingDraft(true);
    try {
      const tags = draft.tagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      const input = {
        name: draft.name.trim(),
        subject: draft.subject.trim(),
        body: draft.body,
        lists: draft.listIds,
        content_type: draft.contentType,
        from_email: draft.fromEmail.trim() || undefined,
        template_id: draft.templateId,
        tags,
      };

      const saved = draft.id
        ? await updateDraftCampaign(session, draft.id, input)
        : await createDraftCampaign(session, input);

      setDraft((prev) => ({ ...prev, id: saved.id }));
      setSaveSuccess(
        draft.id
          ? `Draft #${saved.id} updated on ${session.serverLabel}.`
          : `Draft #${saved.id} created on ${session.serverLabel}.`,
      );
      void loadCampaignsData(session, campaignStatusFilter, campaignQuery);
    } catch (error) {
      setSaveError(
        error instanceof Error ? error.message : 'Unable to save draft campaign to listmonk.',
      );
    } finally {
      setSavingDraft(false);
    }
  }, [session, savingDraft, draft, loadCampaignsData, campaignStatusFilter, campaignQuery]);

  const draftCount = useMemo(
    () => campaigns.filter((c) => c.status === 'draft').length,
    [campaigns],
  );

  const copilotContext = useMemo(
    () => ({
      serverLabel: session?.serverLabel ?? 'listmonk',
      activeDraft: {
        id: draft.id,
        name: draft.name,
        subject: draft.subject,
        contentType: draft.contentType,
        body: draft.body,
        listIds: draft.listIds,
        tags: draft.tagsText
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
      },
      lists,
      recentCampaigns: campaigns,
    }),
    [session?.serverLabel, draft, lists, campaigns],
  );

  if (booting) {
    return (
      <div className="flex h-full items-center justify-center gap-2 text-sm text-[var(--lm-fg-muted)]">
        <Loader2 className="h-4 w-4 animate-spin" />
        Restoring listmonk Companion...
      </div>
    );
  }

  if (!session || switchingServer) {
    return (
      <ConnectServerView
        initialServerUrl={session?.serverUrl ?? reconnectHint?.serverUrl ?? ''}
        initialUsername={session?.username ?? reconnectHint?.username ?? ''}
        initialAuthMode={session?.authMode ?? reconnectHint?.authMode ?? 'token'}
        reconnectHint={!session ? reconnectHint : null}
        onConnected={(nextSession) => {
          setSession(nextSession);
          setReconnectHint(null);
          setSessionOnlyBannerDismissed(false);
          setSwitchingServer(false);
          setWorkspaceError(null);
          setDraft(createBlankDraft(nextSession.fromEmail ?? ''));
          setActiveSection('campaigns');
        }}
        onCancelSwitch={session ? () => setSwitchingServer(false) : undefined}
      />
    );
  }

  return (
    <div className="flex h-full w-full overflow-hidden bg-[var(--lm-body)]">
      <Sidebar
        session={session}
        activeSection={activeSection}
        campaignCount={campaignsTotal}
        draftCount={draftCount}
        listCount={lists.length}
        templateCount={templates.length}
        onSelectSection={setActiveSection}
        onNewDraft={() => handleStartNewDraft()}
        onOpenCopilot={() => setCopilotOpen(true)}
        onOpenAdminUi={() => handleOpenExternal(`${session.serverUrl.replace(/\/+$/u, '')}/admin`)}
        onSwitchServer={() => setSwitchingServer(true)}
        onDisconnect={() => void handleDisconnect()}
      />

      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {session.sessionOnly && !sessionOnlyBannerDismissed && (
          <div
            role="status"
            className="flex items-center justify-between gap-2 border-b border-amber-500/30 bg-[var(--lm-amber-bg)] px-6 py-2 text-xs text-[var(--lm-amber)]"
          >
            <span className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              Session-only connection: OS credential encryption is unavailable, so your API token is
              held in memory for this session only and was not saved to disk. You will need to
              reconnect next time you launch listmonk.
            </span>
            <button
              type="button"
              onClick={() => setSessionOnlyBannerDismissed(true)}
              className="shrink-0 underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {workspaceError && (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 border-b border-rose-500/30 bg-[var(--lm-red-bg)] px-6 py-2 text-xs text-[var(--lm-red)]"
          >
            <span className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {workspaceError}
            </span>
            <button
              type="button"
              onClick={() => setWorkspaceError(null)}
              className="underline"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="min-h-0 flex-1">
          {activeSection === 'campaigns' && (
            <CampaignsView
              campaigns={campaigns}
              total={campaignsTotal}
              loading={loadingCampaigns}
              statusFilter={campaignStatusFilter}
              query={campaignQuery}
              serverUrl={session.serverUrl}
              onChangeStatusFilter={setCampaignStatusFilter}
              onChangeQuery={setCampaignQuery}
              onRefresh={() => void loadCampaignsData(session, campaignStatusFilter, campaignQuery)}
              onNewDraft={() => handleStartNewDraft()}
              onEditDraft={(id) => void handleEditDraft(id)}
              onOpenExternal={handleOpenExternal}
            />
          )}

          {activeSection === 'draft-editor' && (
            <DraftEditorView
              draft={draft}
              lists={lists}
              templates={templates}
              saving={savingDraft}
              loadingDraft={loadingDraft}
              saveError={saveError}
              saveSuccess={saveSuccess}
              serverUrl={session.serverUrl}
              onChangeDraft={setDraft}
              onSaveDraft={() => void handleSaveDraft()}
              onResetNew={() => handleStartNewDraft()}
              onOpenCopilot={() => setCopilotOpen(true)}
              onOpenExternal={handleOpenExternal}
            />
          )}

          {activeSection === 'lists' && (
            <ListsView
              lists={lists}
              loading={loadingCore}
              onRefresh={() => void loadCoreData(session)}
              onDraftForList={(listId) => handleStartNewDraft([listId])}
            />
          )}

          {activeSection === 'subscribers' && (
            <SubscribersView
              subscribers={subscribers}
              total={subscribersTotal}
              page={subscribersPage}
              perPage={20}
              loading={loadingSubscribers}
              search={subscribersSearch}
              statusFilter={subscribersStatus}
              listIdFilter={subscribersListId}
              lists={lists}
              onChangeSearch={(value) => {
                setSubscribersPage(1);
                setSubscribersSearch(value);
              }}
              onChangeStatus={(value) => {
                setSubscribersPage(1);
                setSubscribersStatus(value);
              }}
              onChangeListId={(value) => {
                setSubscribersPage(1);
                setSubscribersListId(value);
              }}
              onChangePage={setSubscribersPage}
              onRefresh={() =>
                void loadSubscribersData(
                  session,
                  subscribersPage,
                  subscribersSearch,
                  subscribersStatus,
                  subscribersListId,
                )
              }
            />
          )}

          {activeSection === 'templates' && (
            <TemplatesAndStatsView
              session={session}
              config={serverConfig}
              counts={dashboardCounts}
              templates={templates}
              loading={loadingCore}
              onRefresh={() => void loadCoreData(session)}
            />
          )}
        </div>
      </main>

      <NewsletterCopilotDrawer
        open={copilotOpen}
        context={copilotContext}
        resetNonce={nimiSessionResetNonce}
        sessionEpochRef={nimiSessionEpochRef}
        onApplySubject={(subject) => {
          setDraft((prev) => ({ ...prev, subject }));
          setActiveSection('draft-editor');
        }}
        onInsertDraftBody={(body) => {
          setDraft((prev) => ({ ...prev, body }));
          setActiveSection('draft-editor');
        }}
        onClose={() => setCopilotOpen(false)}
      />
    </div>
  );
};
