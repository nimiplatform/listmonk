import React, { useMemo } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Save,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { buildSandboxedEmailPreviewDoc } from '@/core/draft-preview';
import type { ListmonkList, ListmonkTemplate } from '@/core/listmonk-types';

export interface DraftFormState {
  readonly id: number | null;
  readonly name: string;
  readonly subject: string;
  readonly fromEmail: string;
  readonly contentType: 'markdown' | 'html' | 'richtext' | 'plain';
  readonly templateId: number | null;
  readonly listIds: readonly number[];
  readonly tagsText: string;
  readonly body: string;
}

interface DraftEditorViewProps {
  readonly draft: DraftFormState;
  readonly lists: readonly ListmonkList[];
  readonly templates: readonly ListmonkTemplate[];
  readonly saving: boolean;
  readonly loadingDraft: boolean;
  readonly saveError: string | null;
  readonly saveSuccess: string | null;
  readonly serverUrl: string;
  readonly onChangeDraft: (next: DraftFormState) => void;
  readonly onSaveDraft: () => void;
  readonly onResetNew: () => void;
  readonly onOpenCopilot: () => void;
  readonly onOpenExternal: (url: string) => void;
}

export const DraftEditorView: React.FC<DraftEditorViewProps> = ({
  draft,
  lists,
  templates,
  saving,
  loadingDraft,
  saveError,
  saveSuccess,
  serverUrl,
  onChangeDraft,
  onSaveDraft,
  onResetNew,
  onOpenCopilot,
  onOpenExternal,
}) => {
  const selectedTemplate = useMemo(
    () => templates.find((t) => t.id === draft.templateId) ?? null,
    [templates, draft.templateId],
  );

  const previewHtml = useMemo(
    () =>
      buildSandboxedEmailPreviewDoc({
        subject: draft.subject,
        contentType: draft.contentType,
        body: draft.body,
        templateBody: selectedTemplate?.body ?? null,
      }),
    [draft.subject, draft.contentType, draft.body, selectedTemplate?.body],
  );

  const toggleList = (listId: number) => {
    const exists = draft.listIds.includes(listId);
    const nextIds = exists
      ? draft.listIds.filter((id) => id !== listId)
      : [...draft.listIds, listId];
    onChangeDraft({ ...draft, listIds: nextIds });
  };

  const canSave =
    !saving
    && !loadingDraft
    && Boolean(draft.name.trim() && draft.subject.trim() && draft.listIds.length > 0);

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--lm-border)] bg-[var(--lm-card)] px-6 py-3.5">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="m-0 text-lg font-bold text-[var(--lm-fg)]">
              {draft.id ? `Edit Draft #${draft.id}` : 'New Draft Campaign'}
            </h1>
            <span
              className="lm-badge"
              style={{ backgroundColor: 'var(--lm-amber-bg)', color: 'var(--lm-amber)' }}
            >
              draft only
            </span>
          </div>
          <p className="mt-0.5 mb-0 text-xs text-[var(--lm-fg-muted)]">
            Explicitly saves a <code>draft</code> campaign to your listmonk server. Mass sending is
            disabled here.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenCopilot}
            className="lm-btn-secondary inline-flex items-center gap-1.5 border-[var(--lm-primary-border)] bg-[var(--lm-primary-soft)] px-3 py-2 text-xs font-semibold text-[var(--lm-primary)]"
          >
            <Sparkles className="h-3.5 w-3.5" />
            AI Editor (Alt+L)
          </button>
          {draft.id && (
            <>
              <button
                type="button"
                onClick={onResetNew}
                className="lm-btn-secondary px-3 py-2 text-xs"
              >
                New Blank Draft
              </button>
              <button
                type="button"
                onClick={() =>
                  onOpenExternal(`${serverUrl.replace(/\/+$/u, '')}/admin/campaigns/${draft.id}`)
                }
                className="lm-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Review / Send in Admin UI
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onSaveDraft}
            disabled={!canSave}
            className="lm-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            {draft.id ? 'Update Draft on Server' : 'Save Draft to Server'}
          </button>
        </div>
      </header>

      {loadingDraft ? (
        <div className="flex flex-1 items-center justify-center gap-2 text-sm text-[var(--lm-fg-muted)]">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading campaign draft from listmonk...
        </div>
      ) : (
        <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-6">
          {saveError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-[var(--lm-red-bg)] px-3.5 py-2.5 text-xs text-[var(--lm-red)]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{saveError}</span>
            </div>
          )}

          {saveSuccess && (
            <div
              role="status"
              className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-[var(--lm-green-bg)] px-3.5 py-2.5 text-xs text-[var(--lm-green)]"
            >
              <span className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                {saveSuccess}
              </span>
              {draft.id && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenExternal(`${serverUrl.replace(/\/+$/u, '')}/admin/campaigns/${draft.id}`)
                  }
                  className="inline-flex items-center gap-1 underline"
                >
                  Open in listmonk Admin
                  <ExternalLink className="h-3 w-3" />
                </button>
              )}
            </div>
          )}

          <div className="lm-card grid grid-cols-1 gap-4 p-4 md:grid-cols-2">
            <div>
              <label
                htmlFor="lm-draft-name"
                className="block text-xs font-semibold text-[var(--lm-fg-secondary)]"
              >
                Campaign Name (internal)
              </label>
              <input
                id="lm-draft-name"
                type="text"
                value={draft.name}
                onChange={(e) => onChangeDraft({ ...draft, name: e.target.value })}
                placeholder="e.g. Issue #42 — December Release Notes"
                className="lm-input mt-1 w-full"
              />
            </div>

            <div>
              <label
                htmlFor="lm-draft-subject"
                className="block text-xs font-semibold text-[var(--lm-fg-secondary)]"
              >
                Email Subject Line
              </label>
              <input
                id="lm-draft-subject"
                type="text"
                value={draft.subject}
                onChange={(e) => onChangeDraft({ ...draft, subject: e.target.value })}
                placeholder="What subscribers see in their inbox"
                className="lm-input mt-1 w-full"
              />
            </div>

            <div>
              <label
                htmlFor="lm-draft-from"
                className="block text-xs font-semibold text-[var(--lm-fg-secondary)]"
              >
                From Email (optional override)
              </label>
              <input
                id="lm-draft-from"
                type="text"
                value={draft.fromEmail}
                onChange={(e) => onChangeDraft({ ...draft, fromEmail: e.target.value })}
                placeholder="Newsletter <newsletter@example.com>"
                className="lm-input mt-1 w-full"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="lm-draft-format"
                  className="block text-xs font-semibold text-[var(--lm-fg-secondary)]"
                >
                  Content Format
                </label>
                <select
                  id="lm-draft-format"
                  value={draft.contentType}
                  onChange={(e) =>
                    onChangeDraft({
                      ...draft,
                      contentType: e.target.value as DraftFormState['contentType'],
                    })
                  }
                  className="lm-input mt-1 w-full"
                >
                  <option value="markdown">Markdown</option>
                  <option value="html">HTML</option>
                  <option value="richtext">Rich Text (HTML)</option>
                  <option value="plain">Plain Text</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="lm-draft-template"
                  className="block text-xs font-semibold text-[var(--lm-fg-secondary)]"
                >
                  Template
                </label>
                <select
                  id="lm-draft-template"
                  value={draft.templateId ?? ''}
                  onChange={(e) =>
                    onChangeDraft({
                      ...draft,
                      templateId: e.target.value ? Number(e.target.value) : null,
                    })
                  }
                  className="lm-input mt-1 w-full"
                >
                  <option value="">Server default</option>
                  {templates
                    .filter((t) => t.type !== 'tx')
                    .map((tpl) => (
                      <option key={tpl.id} value={tpl.id}>
                        {tpl.name}
                        {tpl.is_default ? ' (default)' : ''}
                      </option>
                    ))}
                </select>
              </div>
            </div>

            <div className="md:col-span-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--lm-fg-secondary)]">
                  Target Mailing Lists (required)
                </span>
                <span className="text-[11px] text-[var(--lm-fg-muted)]">
                  {draft.listIds.length} selected
                </span>
              </div>
              {lists.length === 0 ? (
                <p className="mt-1.5 mb-0 text-xs text-[var(--lm-fg-muted)]">
                  No mailing lists loaded from your listmonk server yet.
                </p>
              ) : (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {lists.map((list) => {
                    const selected = draft.listIds.includes(list.id);
                    return (
                      <button
                        key={list.id}
                        type="button"
                        onClick={() => toggleList(list.id)}
                        aria-pressed={selected}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                          selected
                            ? 'border-[var(--lm-primary)] bg-[var(--lm-primary-soft)] text-[var(--lm-primary)]'
                            : 'border-[var(--lm-border-strong)] bg-[var(--lm-faint)] text-[var(--lm-fg-secondary)] hover:bg-[var(--lm-hover)]'
                        }`}
                      >
                        <span>{list.name}</span>
                        <span className="tabular-nums text-[10px] opacity-80">
                          ({list.subscriber_count.toLocaleString()})
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="md:col-span-2">
              <label
                htmlFor="lm-draft-tags"
                className="block text-xs font-semibold text-[var(--lm-fg-secondary)]"
              >
                Tags (comma-separated)
              </label>
              <input
                id="lm-draft-tags"
                type="text"
                value={draft.tagsText}
                onChange={(e) => onChangeDraft({ ...draft, tagsText: e.target.value })}
                placeholder="product-update, monthly-digest"
                className="lm-input mt-1 w-full"
              />
            </div>
          </div>

          <div className="grid min-h-[380px] flex-1 grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="lm-card flex flex-col overflow-hidden">
              <div className="flex items-center justify-between border-b border-[var(--lm-border)] bg-[var(--lm-faint)] px-3.5 py-2 text-xs font-semibold text-[var(--lm-fg-secondary)]">
                <span>Body ({draft.contentType})</span>
                <span className="font-normal text-[var(--lm-fg-muted)]">
                  Merge tags e.g. <code>{'{{ .Subscriber.FirstName }}'}</code>
                </span>
              </div>
              <textarea
                aria-label="Campaign draft body"
                value={draft.body}
                onChange={(e) => onChangeDraft({ ...draft, body: e.target.value })}
                placeholder="Write your newsletter issue in Markdown or HTML..."
                className="min-h-[340px] flex-1 resize-none border-0 bg-[var(--lm-card)] p-4 font-mono text-sm leading-relaxed text-[var(--lm-fg)] focus:outline-none"
              />
            </div>

            <div className="lm-card flex flex-col overflow-hidden">
              <div className="flex items-center justify-between border-b border-[var(--lm-border)] bg-[var(--lm-faint)] px-3.5 py-2 text-xs font-semibold text-[var(--lm-fg-secondary)]">
                <span>Sandboxed Live Preview</span>
                <span className="text-[11px] font-normal text-[var(--lm-fg-muted)]">
                  Scripts disabled
                </span>
              </div>
              <iframe
                title="Newsletter Draft Preview"
                sandbox=""
                srcDoc={previewHtml}
                className="min-h-[340px] w-full flex-1 border-0 bg-white"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-xl border border-[var(--lm-border)] bg-[var(--lm-faint)] px-3.5 py-2.5 text-xs text-[var(--lm-fg-muted)]">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--lm-primary)]" />
            <span>
              Saving only creates or updates a <strong>draft</strong> campaign. To run a test email
              or start live delivery to subscribers, open your listmonk Admin UI.
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
