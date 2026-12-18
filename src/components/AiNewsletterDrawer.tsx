import {
  Check,
  FileText,
  Sparkles,
  Square,
  Type,
  Wand2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Campaign, SubscriberList } from '../listmonk/types';
import {
  EDITOR_SLOT_ID,
  streamDraftNewsletterIssue,
  streamRefineNewsletterDraft,
  streamSubjectLineVariants,
  type GeneratedNewsletterDraft,
  type NewsletterTone,
  type RefinedNewsletterDraft,
  type RefinementGoal,
  type SubjectLineVariant,
} from '../nimi/editor-ai';

export type AiDrawerTab = 'draft' | 'subjects' | 'refine';

interface AiNewsletterDrawerProps {
  readonly open: boolean;
  readonly initialTab: AiDrawerTab;
  readonly activeCampaign: Campaign | null;
  readonly lists: readonly SubscriberList[];
  readonly onClose: () => void;
  readonly onInsertDraftIntoCampaign: (draft: GeneratedNewsletterDraft) => void;
  readonly onApplySubjectVariant: (variant: {
    subject: string;
    previewText: string;
  }) => void;
  readonly onReplaceCampaignBody: (refinedBody: string) => void;
}

const TONES: readonly NewsletterTone[] = [
  'Crisp & Editorial',
  'Technical Deep-Dive',
  'Friendly Founder Note',
  'Product Launch',
];

const REFINE_GOALS: readonly RefinementGoal[] = [
  'Tighten & Punch Up',
  'Warmer Editorial Voice',
  'Executive Summary',
  'Grammar & Flow Polish',
];

export function AiNewsletterDrawer({
  open,
  initialTab,
  activeCampaign,
  lists,
  onClose,
  onInsertDraftIntoCampaign,
  onApplySubjectVariant,
  onReplaceCampaignBody,
}: AiNewsletterDrawerProps) {
  const [tab, setTab] = useState<AiDrawerTab>(initialTab);

  // Draft Issue state
  const [topic, setTopic] = useState('');
  const [tone, setTone] = useState<NewsletterTone>('Crisp & Editorial');
  const [outline, setOutline] = useState(
    '- Opening hook: why local-first tools feel faster\n- Deep dive: isolating email preview rendering from scripts\n- Practical takeaway: portable HTML and EML export\n- Closing question inviting reader replies',
  );
  const [generatedDraft, setGeneratedDraft] = useState<GeneratedNewsletterDraft | null>(null);

  // Subject A/B state
  const [subjectHint, setSubjectHint] = useState('');
  const [variants, setVariants] = useState<readonly SubjectLineVariant[]>([]);
  const [appliedVariantIdx, setAppliedVariantIdx] = useState<number | null>(null);

  // Refine state
  const [refineGoal, setRefineGoal] = useState<RefinementGoal>('Tighten & Punch Up');
  const [refineInstruction, setRefineInstruction] = useState('');
  const [refinedResult, setRefinedResult] = useState<RefinedNewsletterDraft | null>(null);

  // Shared streaming state
  const [streaming, setStreaming] = useState(false);
  const [streamPreview, setStreamPreview] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [appliedNotice, setAppliedNotice] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, open]);

  useEffect(() => {
    if (!open && abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
      setStreaming(false);
    }
  }, [open]);

  if (!open) return null;

  const audienceNames = activeCampaign
    ? activeCampaign.listIds
        .map((id) => lists.find((l) => l.id === id)?.name)
        .filter((n): n is string => Boolean(n))
    : lists.slice(0, 2).map((l) => l.name);

  const stopStreaming = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
  };

  const handleGenerateDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!outline.trim()) return;
    stopStreaming();

    const controller = new AbortController();
    abortRef.current = controller;
    setStreaming(true);
    setStreamPreview('');
    setErrorMessage(null);
    setAppliedNotice(null);
    setGeneratedDraft(null);

    const outcome = await streamDraftNewsletterIssue({
      topic: topic.trim() || activeCampaign?.name || 'Weekly Newsletter Dispatch',
      outline,
      tone,
      audienceLists: audienceNames,
      signal: controller.signal,
      onDelta: (_delta, acc) => setStreamPreview(acc),
    });

    if (abortRef.current === controller) {
      abortRef.current = null;
      setStreaming(false);
    }

    if (outcome.status === 'completed') {
      setGeneratedDraft(outcome.draft);
    } else if (outcome.status === 'failed') {
      setErrorMessage(outcome.message);
    }
    // For 'connection-required' or 'cancelled', Nimi Center handles guidance silently.
  };

  const handleGenerateSubjects = async (e: React.FormEvent) => {
    e.preventDefault();
    stopStreaming();

    const controller = new AbortController();
    abortRef.current = controller;
    setStreaming(true);
    setStreamPreview('');
    setErrorMessage(null);
    setAppliedNotice(null);
    setAppliedVariantIdx(null);
    setVariants([]);

    const outcome = await streamSubjectLineVariants({
      currentSubject: activeCampaign?.subject ?? topic,
      currentPreviewText: activeCampaign?.previewText ?? '',
      bodyExcerpt: activeCampaign?.body ?? outline,
      focusHint: subjectHint,
      signal: controller.signal,
      onDelta: (_delta, acc) => setStreamPreview(acc),
    });

    if (abortRef.current === controller) {
      abortRef.current = null;
      setStreaming(false);
    }

    if (outcome.status === 'completed') {
      setVariants(outcome.variants);
    } else if (outcome.status === 'failed') {
      setErrorMessage(outcome.message);
    }
  };

  const handleRefineDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    const sourceBody = activeCampaign?.body?.trim() ?? '';
    if (!sourceBody) {
      setErrorMessage('Open a campaign with draft text first to refine its tone and clarity.');
      return;
    }
    stopStreaming();

    const controller = new AbortController();
    abortRef.current = controller;
    setStreaming(true);
    setStreamPreview('');
    setErrorMessage(null);
    setAppliedNotice(null);
    setRefinedResult(null);

    const outcome = await streamRefineNewsletterDraft({
      currentBody: sourceBody,
      format: activeCampaign?.format ?? 'markdown',
      goal: refineGoal,
      customInstruction: refineInstruction,
      signal: controller.signal,
      onDelta: (_delta, acc) => setStreamPreview(acc),
    });

    if (abortRef.current === controller) {
      abortRef.current = null;
      setStreaming(false);
    }

    if (outcome.status === 'completed') {
      setRefinedResult(outcome.result);
    } else if (outcome.status === 'failed') {
      setErrorMessage(outcome.message);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/35"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-drawer-title"
      data-testid="ai-editor-drawer"
    >
      <div
        className="w-full max-w-xl h-full flex flex-col shadow-2xl border-l"
        style={{ background: 'var(--lm-card)', borderColor: 'var(--lm-border)' }}
      >
        {/* Header */}
        <div
          className="px-5 py-4 border-b space-y-2.5"
          style={{ borderColor: 'var(--lm-border)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="w-4 h-4 shrink-0" style={{ color: 'var(--lm-primary)' }} />
              <h2 id="ai-drawer-title" className="text-base font-semibold truncate">
                AI Newsletter Editor
              </h2>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <nimi-model-pill
                slot-id={EDITOR_SLOT_ID}
                data-testid="ai-model-pill"
              ></nimi-model-pill>
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-md hover:opacity-75 cursor-pointer"
                aria-label="Close AI Newsletter Editor"
                data-testid="ai-drawer-close-btn"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <p className="text-[11px] leading-relaxed" style={{ color: 'var(--lm-fg-muted)' }}>
            AI-generated drafts, subject variants, and copy edits run on demand via your
            configured Nimi model. Review all generated copy before exporting or sending.
          </p>

          {/* Tabs */}
          <div className="flex items-center gap-1.5 pt-0.5">
            {(
              [
                { id: 'draft', label: 'Draft Issue', icon: FileText },
                { id: 'subjects', label: 'A/B Subjects', icon: Type },
                { id: 'refine', label: 'Refine Draft', icon: Wand2 },
              ] as const
            ).map(({ id, label, icon: Icon }) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setTab(id);
                    setErrorMessage(null);
                    setAppliedNotice(null);
                  }}
                  data-testid={`ai-tab-${id}`}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                  style={{
                    background: active ? 'var(--lm-primary-soft)' : 'var(--lm-faint)',
                    color: active ? 'var(--lm-primary)' : 'var(--lm-fg-secondary)',
                    border: `1px solid ${active ? 'var(--lm-primary)' : 'var(--lm-border)'}`,
                  }}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {activeCampaign && (
            <div
              className="px-3 py-2 rounded-lg text-xs flex items-center justify-between gap-2"
              style={{ background: 'var(--lm-faint)', border: '1px solid var(--lm-border)' }}
            >
              <span className="truncate">
                Target campaign: <strong>{activeCampaign.name}</strong>
              </span>
              <span
                className="uppercase font-mono text-[10px] px-1.5 py-0.5 rounded shrink-0"
                style={{ background: 'var(--lm-muted)', color: 'var(--lm-fg-muted)' }}
              >
                {activeCampaign.format}
              </span>
            </div>
          )}

          {appliedNotice && (
            <div
              className="p-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-2 w-full"
              style={{ background: 'var(--lm-green-bg)', color: 'var(--lm-green)' }}
              role="status"
              data-testid="ai-applied-notice"
            >
              <Check className="w-4 h-4 shrink-0" />
              {appliedNotice}
            </div>
          )}

          {errorMessage && (
            <div
              className="p-2.5 rounded-lg text-xs font-medium"
              style={{ background: 'var(--lm-red-bg)', color: 'var(--lm-red)' }}
              role="alert"
            >
              {errorMessage}
            </div>
          )}

          {/* TAB 1: DRAFT ISSUE */}
          {tab === 'draft' && (
            <form onSubmit={handleGenerateDraft} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-medium">Issue Topic</span>
                  <input
                    type="text"
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder={activeCampaign?.name || 'e.g. Issue #49 — Fast Email Previews'}
                    className="lm-input w-full"
                    data-testid="ai-draft-topic-input"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium">Editorial Tone</span>
                  <select
                    value={tone}
                    onChange={(e) => setTone(e.target.value as NewsletterTone)}
                    className="lm-input w-full"
                    data-testid="ai-draft-tone-select"
                  >
                    {TONES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-medium">Bullet Outline</span>
                <textarea
                  rows={5}
                  required
                  value={outline}
                  onChange={(e) => setOutline(e.target.value)}
                  className="lm-input w-full font-mono text-xs leading-relaxed resize-y"
                  placeholder="- Key point 1&#10;- Key point 2&#10;- Call to action"
                  data-testid="ai-draft-outline-textarea"
                />
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={streaming}
                  className="lm-btn-primary px-4 py-2 inline-flex items-center gap-1.5"
                  data-testid="ai-generate-draft-btn"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {streaming ? 'Drafting Issue...' : 'Draft Markdown Issue'}
                </button>
                {streaming && (
                  <button
                    type="button"
                    onClick={stopStreaming}
                    className="lm-btn-secondary px-3 py-2 inline-flex items-center gap-1 text-xs"
                  >
                    <Square className="w-3 h-3" />
                    Stop
                  </button>
                )}
              </div>

              {generatedDraft && (
                <div
                  className="lm-card p-4 space-y-3"
                  style={{ background: 'var(--lm-faint)' }}
                  data-testid="ai-draft-result"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold">{generatedDraft.subject}</div>
                      {generatedDraft.previewText && (
                        <div className="text-[11px] mt-0.5" style={{ color: 'var(--lm-fg-muted)' }}>
                          {generatedDraft.previewText}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onInsertDraftIntoCampaign(generatedDraft);
                        setAppliedNotice('Inserted generated issue into active campaign.');
                      }}
                      className="lm-btn-primary px-3 py-1.5 text-xs shrink-0"
                      data-testid="ai-insert-draft-btn"
                    >
                      Insert into Campaign
                    </button>
                  </div>
                  <pre
                    className="text-xs font-mono whitespace-pre-wrap p-3 rounded-lg max-h-72 overflow-y-auto border"
                    style={{
                      background: 'var(--lm-card)',
                      borderColor: 'var(--lm-border)',
                    }}
                  >
                    {generatedDraft.markdownBody}
                  </pre>
                </div>
              )}
            </form>
          )}

          {/* TAB 2: A/B SUBJECT OPTIMIZER */}
          {tab === 'subjects' && (
            <form onSubmit={handleGenerateSubjects} className="space-y-3.5">
              <label className="block space-y-1">
                <span className="text-xs font-medium">
                  Optimization Angle or Goal (optional)
                </span>
                <input
                  type="text"
                  value={subjectHint}
                  onChange={(e) => setSubjectHint(e.target.value)}
                  placeholder="e.g. Emphasize zero-latency drafting and portability for engineers"
                  className="lm-input w-full"
                  data-testid="ai-subjects-hint-input"
                />
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={streaming}
                  className="lm-btn-primary px-4 py-2 inline-flex items-center gap-1.5"
                  data-testid="ai-generate-subjects-btn"
                >
                  <Type className="w-3.5 h-3.5" />
                  {streaming ? 'Generating 5 Variants...' : 'Generate 5 A/B Subject Variants'}
                </button>
                {streaming && (
                  <button
                    type="button"
                    onClick={stopStreaming}
                    className="lm-btn-secondary px-3 py-2 inline-flex items-center gap-1 text-xs"
                  >
                    <Square className="w-3 h-3" />
                    Stop
                  </button>
                )}
              </div>

              {variants.length > 0 && (
                <div className="space-y-2.5" data-testid="ai-subject-variants-list">
                  {variants.map((variant, idx) => (
                    <article
                      key={`${variant.subject}-${idx}`}
                      className="lm-card p-3.5 space-y-2"
                      style={{ background: 'var(--lm-faint)' }}
                      data-testid={`ai-subject-variant-${idx}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-1 min-w-0">
                          <span
                            className="lm-badge text-[10px]"
                            style={{
                              background: 'var(--lm-primary-soft)',
                              color: 'var(--lm-primary)',
                            }}
                          >
                            {variant.angle}
                          </span>
                          <div className="text-sm font-semibold leading-snug">
                            {variant.subject}
                          </div>
                          {variant.previewText && (
                            <div
                              className="text-xs leading-relaxed"
                              style={{ color: 'var(--lm-fg-secondary)' }}
                            >
                              {variant.previewText}
                            </div>
                          )}
                          {variant.rationale && (
                            <div
                              className="text-[11px]"
                              style={{ color: 'var(--lm-fg-muted)' }}
                            >
                              {variant.rationale}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onApplySubjectVariant({
                              subject: variant.subject,
                              previewText: variant.previewText,
                            });
                            setAppliedVariantIdx(idx);
                            setAppliedNotice(`Applied subject variant #${idx + 1}.`);
                          }}
                          className="lm-btn-primary px-2.5 py-1.5 text-xs shrink-0"
                          data-testid={`ai-apply-subject-${idx}`}
                        >
                          {appliedVariantIdx === idx ? 'Applied' : 'Apply Subject'}
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </form>
          )}

          {/* TAB 3: REFINE DRAFT */}
          {tab === 'refine' && (
            <form onSubmit={handleRefineDraft} className="space-y-3.5">
              <label className="block space-y-1">
                <span className="text-xs font-medium">Refinement Goal</span>
                <select
                  value={refineGoal}
                  onChange={(e) => setRefineGoal(e.target.value as RefinementGoal)}
                  className="lm-input w-full"
                  data-testid="ai-refine-goal-select"
                >
                  {REFINE_GOALS.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium">Custom Direction (optional)</span>
                <input
                  type="text"
                  value={refineInstruction}
                  onChange={(e) => setRefineInstruction(e.target.value)}
                  placeholder="e.g. Keep under 250 words and sharpen the closing CTA"
                  className="lm-input w-full"
                  data-testid="ai-refine-instruction-input"
                />
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={streaming || !activeCampaign}
                  className="lm-btn-primary px-4 py-2 inline-flex items-center gap-1.5"
                  data-testid="ai-refine-btn"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  {streaming ? 'Refining Copy...' : 'Refine Current Draft'}
                </button>
                {streaming && (
                  <button
                    type="button"
                    onClick={stopStreaming}
                    className="lm-btn-secondary px-3 py-2 inline-flex items-center gap-1 text-xs"
                  >
                    <Square className="w-3 h-3" />
                    Stop
                  </button>
                )}
              </div>

              {refinedResult && (
                <div
                  className="lm-card p-4 space-y-3"
                  style={{ background: 'var(--lm-faint)' }}
                  data-testid="ai-refine-result"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold">Refined Revision</span>
                    <button
                      type="button"
                      onClick={() => {
                        onReplaceCampaignBody(refinedResult.refinedBody);
                        setAppliedNotice('Replaced campaign body with refined revision.');
                      }}
                      className="lm-btn-primary px-3 py-1.5 text-xs"
                      data-testid="ai-apply-refined-btn"
                    >
                      Replace Campaign Body
                    </button>
                  </div>
                  {refinedResult.changeSummary.length > 0 && (
                    <ul
                      className="list-disc pl-4 text-xs space-y-0.5"
                      style={{ color: 'var(--lm-fg-secondary)' }}
                    >
                      {refinedResult.changeSummary.map((note, idx) => (
                        <li key={idx}>{note}</li>
                      ))}
                    </ul>
                  )}
                  <pre
                    className="text-xs font-mono whitespace-pre-wrap p-3 rounded-lg max-h-72 overflow-y-auto border"
                    style={{
                      background: 'var(--lm-card)',
                      borderColor: 'var(--lm-border)',
                    }}
                  >
                    {refinedResult.refinedBody}
                  </pre>
                </div>
              )}
            </form>
          )}

          {/* Live stream preview while model is emitting tokens */}
          {streaming && streamPreview && (
            <div className="lm-card p-3 space-y-1.5">
              <div className="text-[11px] font-medium" style={{ color: 'var(--lm-fg-muted)' }}>
                Streaming response...
              </div>
              <pre className="text-[11px] font-mono whitespace-pre-wrap max-h-48 overflow-y-auto opacity-85">
                {streamPreview}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
