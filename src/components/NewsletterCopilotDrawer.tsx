import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  FileText,
  ListChecks,
  Loader2,
  ShieldCheck,
  Sparkles,
  Square,
  Wand2,
  X,
} from 'lucide-react';
import {
  extractSubjectSuggestions,
  runNewsletterCopilotStream,
  type NewsletterCopilotMode,
  type NewsletterEditorContext,
} from '@/nimi/newsletter-editor-copilot';

interface NewsletterCopilotDrawerProps {
  readonly open: boolean;
  readonly context: NewsletterEditorContext;
  readonly resetNonce?: number;
  readonly sessionEpochRef?: React.RefObject<number>;
  readonly onApplySubject: (subject: string) => void;
  readonly onInsertDraftBody: (body: string) => void;
  readonly onClose: () => void;
}

const MODE_META: Record<
  NewsletterCopilotMode,
  {
    readonly label: string;
    readonly icon: React.ReactNode;
    readonly placeholder: string;
    readonly presets: readonly string[];
  }
> = {
  'subject-ab': {
    label: 'Subject A/B',
    icon: <Wand2 className="h-3.5 w-3.5" />,
    placeholder:
      'Describe the newsletter angle or audience goal for 5 A/B subject lines...',
    presets: [
      'Generate 5 curiosity-driven A/B subject lines for this draft',
      'Propose 5 crisp, factual release-note subject lines without hype',
      'Suggest 5 concise mobile-friendly subjects under 45 characters',
    ],
  },
  'draft-issue': {
    label: 'Draft Issue',
    icon: <FileText className="h-3.5 w-3.5" />,
    placeholder:
      'Paste bullet points, product updates, or outline notes to draft a complete newsletter issue...',
    presets: [
      'Draft a monthly engineering digest with 3 concise sections and a clear CTA',
      'Expand my current draft outline into a warm, scannable newsletter issue',
      'Rewrite the current draft for higher clarity and tighter paragraphs',
    ],
  },
  'structure-review': {
    label: 'Review',
    icon: <ListChecks className="h-3.5 w-3.5" />,
    placeholder:
      'Ask to critique pacing, subject-body alignment, CTA clarity, or consistency with past campaigns...',
    presets: [
      'Review subject-to-body alignment and CTA placement',
      'Compare this draft tone and length with recent campaigns',
      'Identify unclear sections and suggest a stronger opening hook',
    ],
  },
};

export const NewsletterCopilotDrawer: React.FC<NewsletterCopilotDrawerProps> = ({
  open,
  context,
  resetNonce = 0,
  sessionEpochRef,
  onApplySubject,
  onInsertDraftBody,
  onClose,
}) => {
  const [mode, setMode] = useState<NewsletterCopilotMode>('subject-ab');
  const [prompt, setPrompt] = useState('');
  const [output, setOutput] = useState('');
  const [running, setRunning] = useState(false);
  const [appliedAction, setAppliedAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ readonly text: string; readonly isError: boolean } | null>(
    null,
  );
  const abortRef = useRef<AbortController | null>(null);
  const requestEpochRef = useRef(0);
  const outputRef = useRef<HTMLPreElement | null>(null);

  useEffect(() => {
    if (!open) {
      requestEpochRef.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
      setRunning(false);
    }
  }, [open]);

  useEffect(() => {
    if (resetNonce === 0) return;
    requestEpochRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    setRunning(false);
    setOutput('');
    setAppliedAction(null);
    setNotice(null);
  }, [resetNonce]);

  useEffect(() => {
    if (outputRef.current) {
      outputRef.current.scrollTop = outputRef.current.scrollHeight;
    }
  }, [output]);

  useEffect(() => {
    return () => {
      requestEpochRef.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  const subjectCandidates = useMemo(
    () => (mode === 'subject-ab' && output.trim() ? extractSubjectSuggestions(output) : []),
    [mode, output],
  );

  if (!open) {
    return null;
  }

  const activeMeta = MODE_META[mode];

  const handleGenerate = async () => {
    if (running || abortRef.current) return;
    setNotice(null);
    setOutput('');
    setAppliedAction(null);
    setRunning(true);

    const controller = new AbortController();
    abortRef.current = controller;
    const capturedSessionEpoch = sessionEpochRef?.current ?? 0;
    const capturedRequestEpoch = ++requestEpochRef.current;
    const isStale = () =>
      abortRef.current !== controller
      || requestEpochRef.current !== capturedRequestEpoch
      || (sessionEpochRef !== undefined && sessionEpochRef.current !== capturedSessionEpoch);

    try {
      const outcome = await runNewsletterCopilotStream({
        mode,
        prompt,
        context,
        signal: controller.signal,
        onDelta: (_delta, accumulated) => {
          if (!isStale()) {
            setOutput(accumulated);
          }
        },
      });

      if (isStale()) {
        return;
      }

      if (outcome.status === 'completed') {
        setOutput(outcome.text);
      } else if (outcome.status === 'connection-required') {
        setNotice({
          text: 'Connect to Nimi Runtime and configure the Newsletter Editor Copilot (editor) model in Nimi Center to generate drafts. Your listmonk connection and open draft remain untouched.',
          isError: false,
        });
      } else if (outcome.status === 'cancelled') {
        setNotice({ text: 'Generation stopped.', isError: false });
      } else {
        setNotice({ text: outcome.message, isError: true });
      }
    } catch (error) {
      if (isStale()) {
        return;
      }
      setNotice({
        text:
          error instanceof Error ? error.message : 'Newsletter Editor Copilot request failed.',
        isError: true,
      });
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setRunning(false);
      }
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="lm-copilot-title"
      className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <aside className="flex h-full w-full max-w-lg flex-col border-l border-[var(--lm-border)] bg-[var(--lm-card)] shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-[var(--lm-border)] px-5 py-4">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[var(--lm-primary)]" />
              <h2 id="lm-copilot-title" className="m-0 text-base font-bold text-[var(--lm-fg)]">
                Newsletter Editor Copilot
              </h2>
              <kbd className="rounded border border-[var(--lm-border-strong)] bg-[var(--lm-faint)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--lm-fg-muted)]">
                Alt+L
              </kbd>
            </div>
            <p className="mt-1 mb-0 text-xs text-[var(--lm-fg-muted)]">
              Advisory AI drafting grounded in live lists &amp; campaigns from{' '}
              <strong className="text-[var(--lm-fg)]">{context.serverLabel}</strong>.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Newsletter Editor Copilot"
            className="rounded-lg p-1.5 text-[var(--lm-fg-muted)] hover:bg-[var(--lm-hover)] hover:text-[var(--lm-fg)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-5">
          <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-[var(--lm-faint)] p-1">
            {(Object.keys(MODE_META) as NewsletterCopilotMode[]).map((key) => {
              const entry = MODE_META[key];
              const active = mode === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setMode(key)}
                  className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-[var(--lm-card)] text-[var(--lm-primary)] shadow-xs'
                      : 'text-[var(--lm-fg-muted)] hover:text-[var(--lm-fg)]'
                  }`}
                >
                  {entry.icon}
                  <span className="truncate">{entry.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-start gap-2 rounded-xl border border-[var(--lm-border)] bg-[var(--lm-faint)] px-3 py-2 text-[11px] text-[var(--lm-fg-muted)]">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--lm-primary)]" />
            <span>
              Zero subscriber email PII is sent to AI ({context.lists.length} aggregate lists &amp;{' '}
              {context.recentCampaigns.length} campaigns in context). Outputs populate your draft
              editor only—never auto-saved or sent.
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {activeMeta.presets.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setPrompt(preset)}
                className="rounded-full border border-[var(--lm-border-strong)] bg-[var(--lm-faint)] px-2.5 py-1 text-left text-xs text-[var(--lm-fg-muted)] hover:border-[var(--lm-primary)] hover:text-[var(--lm-fg)]"
              >
                {preset}
              </button>
            ))}
          </div>

          <div className="flex flex-col gap-2">
            <label htmlFor="lm-copilot-prompt" className="sr-only">
              Newsletter Editor Copilot prompt
            </label>
            <textarea
              id="lm-copilot-prompt"
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={activeMeta.placeholder}
              className="lm-input w-full resize-y"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleGenerate}
                disabled={running}
                className="lm-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs"
              >
                {running ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                {running ? 'Generating...' : `Run ${activeMeta.label}`}
              </button>
              {running && (
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  className="lm-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs"
                >
                  <Square className="h-3.5 w-3.5" />
                  Stop
                </button>
              )}
            </div>
          </div>

          {notice && (
            <div
              role="status"
              className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                notice.isError
                  ? 'border-rose-500/35 bg-[var(--lm-red-bg)] text-[var(--lm-red)]'
                  : 'border-amber-500/35 bg-[var(--lm-amber-bg)] text-[var(--lm-amber)]'
              }`}
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{notice.text}</span>
            </div>
          )}

          {(output || running) && (
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--lm-fg-muted)]">
                  AI Draft Suggestion · Review Before Saving
                </span>
                {!running && output.trim() && (
                  <button
                    type="button"
                    onClick={() => {
                      onInsertDraftBody(output.trim());
                      setAppliedAction('body');
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--lm-primary-border)] bg-[var(--lm-primary-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--lm-primary)] hover:opacity-90"
                  >
                    {appliedAction === 'body' ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <FileText className="h-3.5 w-3.5" />
                    )}
                    {appliedAction === 'body' ? 'Inserted into Draft' : 'Insert into Draft Body'}
                  </button>
                )}
              </div>

              <pre
                ref={outputRef}
                className="lm-copilot-output m-0 rounded-xl border border-[var(--lm-border)] bg-[var(--lm-faint)] p-3.5 font-sans text-sm leading-relaxed text-[var(--lm-fg)]"
              >
                {output || 'Querying Nimi Runtime...'}
              </pre>

              {!running && subjectCandidates.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--lm-fg-muted)]">
                    One-Click Apply Subject Line (populates draft form only)
                  </div>
                  {subjectCandidates.map((candidate) => (
                    <button
                      key={candidate}
                      type="button"
                      onClick={() => {
                        onApplySubject(candidate);
                        setAppliedAction(`subject:${candidate}`);
                      }}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[var(--lm-border)] bg-[var(--lm-faint)] px-3 py-2 text-left text-xs text-[var(--lm-fg)] hover:border-[var(--lm-primary)]"
                    >
                      <span className="truncate font-medium">{candidate}</span>
                      <span className="shrink-0 text-[11px] font-semibold text-[var(--lm-primary)]">
                        {appliedAction === `subject:${candidate}` ? 'Applied' : 'Use Subject'}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
