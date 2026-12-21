import React from 'react';
import {
  ExternalLink,
  FileEdit,
  LayoutTemplate,
  List,
  LogOut,
  Mail,
  RefreshCw,
  Server,
  Sparkles,
  Users,
} from 'lucide-react';
import type { ConnectedListmonkSession } from '@/core/listmonk-types';
import { ListmonkBrand } from './ListmonkBrand';

export type ActiveSection = 'campaigns' | 'draft-editor' | 'lists' | 'subscribers' | 'templates';

interface SidebarProps {
  readonly session: ConnectedListmonkSession;
  readonly activeSection: ActiveSection;
  readonly campaignCount: number;
  readonly draftCount: number;
  readonly listCount: number;
  readonly templateCount: number;
  readonly onSelectSection: (section: ActiveSection) => void;
  readonly onNewDraft: () => void;
  readonly onOpenCopilot: () => void;
  readonly onOpenAdminUi: () => void;
  readonly onSwitchServer: () => void;
  readonly onDisconnect: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  session,
  activeSection,
  campaignCount,
  draftCount,
  listCount,
  templateCount,
  onSelectSection,
  onNewDraft,
  onOpenCopilot,
  onOpenAdminUi,
  onSwitchServer,
  onDisconnect,
}) => {
  const navItems: ReadonlyArray<{
    readonly id: ActiveSection;
    readonly label: string;
    readonly icon: React.ReactNode;
    readonly badge?: string;
  }> = [
    {
      id: 'campaigns',
      label: 'Campaigns',
      icon: <Mail className="h-4 w-4" />,
      badge: campaignCount > 0 ? `${draftCount}/${campaignCount}` : undefined,
    },
    {
      id: 'draft-editor',
      label: 'Draft Composer',
      icon: <FileEdit className="h-4 w-4" />,
    },
    {
      id: 'lists',
      label: 'Lists',
      icon: <List className="h-4 w-4" />,
      badge: listCount > 0 ? String(listCount) : undefined,
    },
    {
      id: 'subscribers',
      label: 'Subscribers',
      icon: <Users className="h-4 w-4" />,
    },
    {
      id: 'templates',
      label: 'Templates & Stats',
      icon: <LayoutTemplate className="h-4 w-4" />,
      badge: templateCount > 0 ? String(templateCount) : undefined,
    },
  ];

  return (
    <aside className="flex h-full w-64 shrink-0 flex-col border-r border-[var(--lm-border)] bg-[var(--lm-card)]">
      <div className="border-b border-[var(--lm-border)] px-4 py-4">
        <ListmonkBrand />
        <div className="mt-3 rounded-lg border border-[var(--lm-border)] bg-[var(--lm-faint)] px-2.5 py-2 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-[var(--lm-fg)]">
            <Server className="h-3.5 w-3.5 shrink-0 text-[var(--lm-primary)]" />
            <span className="truncate" title={session.serverUrl}>
              {session.serverLabel}
            </span>
          </div>
          <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-[var(--lm-fg-muted)]">
            <span className="truncate">@{session.username}</span>
            {session.serverVersion && (
              <span className="shrink-0 font-mono text-[10px]">{session.serverVersion}</span>
            )}
          </div>
          {session.sessionOnly && (
            <div className="mt-1.5 rounded border border-amber-500/30 bg-[var(--lm-amber-bg)] px-2 py-1 text-[10px] font-medium text-[var(--lm-amber)]">
              Session-only · reconnect on next launch
            </div>
          )}
        </div>
      </div>

      <div className="px-3 pt-3">
        <button
          type="button"
          onClick={onNewDraft}
          className="lm-btn-primary flex w-full items-center justify-center gap-2 px-3 py-2 text-sm"
        >
          <FileEdit className="h-4 w-4" />
          New Draft Campaign
        </button>
      </div>

      <nav aria-label="Primary navigation" className="flex-1 overflow-y-auto px-3 py-3">
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {navItems.map((item) => {
            const active = activeSection === item.id;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => onSelectSection(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                    active
                      ? 'bg-[var(--lm-primary-soft)] text-[var(--lm-primary)]'
                      : 'text-[var(--lm-fg-secondary)] hover:bg-[var(--lm-hover)] hover:text-[var(--lm-fg)]'
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.badge && (
                    <span className="tabular-nums rounded-full bg-[var(--lm-muted)] px-2 py-0.5 text-[11px] font-semibold text-[var(--lm-fg-muted)]">
                      {item.badge}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>

        <div className="mt-4 border-t border-[var(--lm-border)] pt-3">
          <button
            type="button"
            onClick={onOpenCopilot}
            className="flex w-full items-center justify-between gap-2 rounded-lg border border-[var(--lm-primary-border)] bg-[var(--lm-primary-soft)] px-3 py-2 text-xs font-semibold text-[var(--lm-primary)] hover:opacity-90"
          >
            <span className="flex items-center gap-2">
              <Sparkles className="h-3.5 w-3.5" />
              AI Editor Copilot
            </span>
            <kbd className="rounded border border-[var(--lm-primary-border)] bg-[var(--lm-card)] px-1.5 py-0.5 text-[10px] font-medium">
              Alt+L
            </kbd>
          </button>
        </div>
      </nav>

      <div className="flex flex-col gap-1.5 border-t border-[var(--lm-border)] p-3 text-xs">
        <button
          type="button"
          onClick={onOpenAdminUi}
          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left font-medium text-[var(--lm-fg-secondary)] hover:bg-[var(--lm-hover)] hover:text-[var(--lm-fg)]"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          Open listmonk Admin UI
        </button>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onSwitchServer}
            className="lm-btn-secondary flex flex-1 items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Switch
          </button>
          <button
            type="button"
            onClick={onDisconnect}
            className="lm-btn-secondary flex flex-1 items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs text-[var(--lm-red)]"
          >
            <LogOut className="h-3.5 w-3.5" />
            Disconnect
          </button>
        </div>
      </div>
    </aside>
  );
};
