import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  EDITOR_SLOT_ID,
  parseNewsletterDraftOutput,
  parseRefinedDraftOutput,
  parseSubjectVariantsOutput,
  streamDraftNewsletterIssue,
  streamSubjectLineVariants,
} from '../editor-ai';
import {
  NIMI_CONNECTION_REQUIRED_REASON_CODE,
  setRequireRuntimeOverride,
} from '../runtime';

describe('AI Newsletter Editor & Subject-Line Optimizer parsers and streaming', () => {
  afterEach(() => {
    setRequireRuntimeOverride(null);
  });

  it('parses structured JSON newsletter draft output and Markdown fallback', () => {
    const jsonDraft = parseNewsletterDraftOutput(
      '```json\n{"subject":"Local-First Publishing","previewText":"Ship faster without cloud lag.","markdownBody":"# Hello\\n\\nHi {{ .Subscriber.FirstName }},\\n\\nDraft body."}\n```',
    );
    expect(jsonDraft).toEqual({
      subject: 'Local-First Publishing',
      previewText: 'Ship faster without cloud lag.',
      markdownBody: '# Hello\n\nHi {{ .Subscriber.FirstName }},\n\nDraft body.',
    });

    const mdFallback = parseNewsletterDraftOutput(
      'Subject: Weekly Dispatch #49\nPreview: Quick highlights from the desk.\n\n# Weekly Dispatch #49\n\nBody paragraph here.',
    );
    expect(mdFallback?.subject).toBe('Weekly Dispatch #49');
    expect(mdFallback?.previewText).toBe('Quick highlights from the desk.');
    expect(mdFallback?.markdownBody).toContain('Body paragraph here.');
  });

  it('parses 5 A/B subject variants from JSON and numbered list fallback', () => {
    const jsonPayload = JSON.stringify({
      variants: [
        { subject: 'Sub 1', previewText: 'Prev 1', angle: 'Direct Value', rationale: 'Clear' },
        { subject: 'Sub 2', previewText: 'Prev 2', angle: 'Curiosity', rationale: 'Intriguing' },
        { subject: 'Sub 3', previewText: 'Prev 3', angle: 'Specificity', rationale: 'Numbers' },
        { subject: 'Sub 4', previewText: 'Prev 4', angle: 'Question', rationale: 'Engaging' },
        { subject: 'Sub 5', previewText: 'Prev 5', angle: 'Editorial', rationale: 'Calm' },
      ],
    });

    const variants = parseSubjectVariantsOutput(jsonPayload);
    expect(variants).toHaveLength(5);
    expect(variants[0]).toMatchObject({
      subject: 'Sub 1',
      previewText: 'Prev 1',
      angle: 'Direct Value',
    });

    const fallback = parseSubjectVariantsOutput(
      [
        '1. Ship Emails in 14 KiB | Keep Gmail from clipping your footer',
        '2. Why Local-First Drafts Win | Zero latency even offline',
      ].join('\n'),
    );
    expect(fallback).toHaveLength(2);
    expect(fallback[0]?.subject).toBe('Ship Emails in 14 KiB');
    expect(fallback[0]?.previewText).toBe('Keep Gmail from clipping your footer');
  });

  it('parses refined draft JSON and plain fallback', () => {
    const parsed = parseRefinedDraftOutput(
      JSON.stringify({
        refinedBody: '# Sharper Title\n\nTighter opening.',
        changeSummary: ['Cut passive voice', 'Shortened opening sentence'],
      }),
    );
    expect(parsed?.refinedBody).toContain('Tighter opening.');
    expect(parsed?.changeSummary).toHaveLength(2);

    const plain = parseRefinedDraftOutput('# Clean Revised Body\n\nReady to send.');
    expect(plain?.refinedBody).toContain('Ready to send.');
  });

  it('returns connection-required cleanly when runtime is not connected', async () => {
    const requireSpy = vi.fn().mockResolvedValue({
      ok: false,
      reason: 'disconnected',
      reasonCode: NIMI_CONNECTION_REQUIRED_REASON_CODE,
      prompted: true,
    });
    setRequireRuntimeOverride(requireSpy);

    const outcome = await streamDraftNewsletterIssue({
      topic: 'Local-first tools',
      outline: '- Fast drafts',
      tone: 'Crisp & Editorial',
      audienceLists: ['Product Engineering Weekly'],
    });

    expect(outcome.status).toBe('connection-required');
    expect(requireSpy).toHaveBeenCalledWith({
      feature: 'AI Newsletter Issue Drafter',
      action: 'ai',
      slotId: EDITOR_SLOT_ID,
    });
  });

  it('streams subject variants using the editor slot and parses 5 variants', async () => {
    const controller = new AbortController();
    const payload = JSON.stringify({
      variants: [
        { subject: 'V1', previewText: 'P1', angle: 'Direct Value', rationale: 'R1' },
        { subject: 'V2', previewText: 'P2', angle: 'Curiosity', rationale: 'R2' },
        { subject: 'V3', previewText: 'P3', angle: 'Specificity', rationale: 'R3' },
        { subject: 'V4', previewText: 'P4', angle: 'Question', rationale: 'R4' },
        { subject: 'V5', previewText: 'P5', angle: 'Editorial', rationale: 'R5' },
      ],
    });

    const streamTurn = vi.fn().mockResolvedValue({
      cancel: vi.fn().mockResolvedValue(undefined),
      async *[Symbol.asyncIterator]() {
        yield { type: 'delta', text: payload.slice(0, 40) };
        yield { type: 'delta', text: payload.slice(40) };
        yield { type: 'completed' };
      },
    });

    setRequireRuntimeOverride(
      vi.fn().mockResolvedValue({
        ok: true,
        scope: {
          signal: controller.signal,
          client: { ai: { text: { streamTurn } } },
        },
      }),
    );

    const deltas: string[] = [];
    const outcome = await streamSubjectLineVariants({
      currentSubject: 'Draft',
      currentPreviewText: '',
      bodyExcerpt: 'Body content',
      onDelta: (d) => deltas.push(d),
    });

    expect(outcome.status).toBe('completed');
    if (outcome.status === 'completed') {
      expect(outcome.variants).toHaveLength(5);
      expect(outcome.variants[4]?.subject).toBe('V5');
    }
    expect(deltas).toHaveLength(2);
    expect(streamTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        selection: { slotId: 'editor' },
      }),
    );
  });
});
