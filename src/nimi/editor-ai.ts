import type {
  NimiLocalAppTextMessage,
  NimiLocalAppTextTurnEvent,
  NimiLocalAppTextTurnInput,
} from '@nimiplatform/sdk/app';
import {
  guardNimiRuntime,
  isNimiConnectionRequiredResult,
  registerActiveNimiOperation,
  type NimiRequireRuntimeBlockedResult,
} from './runtime';

export const EDITOR_SLOT_ID = 'editor';

export type NewsletterTone =
  | 'Crisp & Editorial'
  | 'Technical Deep-Dive'
  | 'Friendly Founder Note'
  | 'Product Launch';

export type RefinementGoal =
  | 'Tighten & Punch Up'
  | 'Warmer Editorial Voice'
  | 'Executive Summary'
  | 'Grammar & Flow Polish';

export interface GeneratedNewsletterDraft {
  readonly subject: string;
  readonly previewText: string;
  readonly markdownBody: string;
}

export interface SubjectLineVariant {
  readonly subject: string;
  readonly previewText: string;
  readonly angle: string;
  readonly rationale: string;
}

export interface RefinedNewsletterDraft {
  readonly refinedBody: string;
  readonly changeSummary: readonly string[];
}

export type DraftGenerationOutcome =
  | {
      readonly status: 'completed';
      readonly draft: GeneratedNewsletterDraft;
      readonly rawText: string;
    }
  | { readonly status: 'cancelled'; readonly partialText: string }
  | { readonly status: 'connection-required'; readonly blocked: NimiRequireRuntimeBlockedResult }
  | { readonly status: 'failed'; readonly message: string; readonly partialText: string };

export type SubjectOptimizationOutcome =
  | {
      readonly status: 'completed';
      readonly variants: readonly SubjectLineVariant[];
      readonly rawText: string;
    }
  | { readonly status: 'cancelled'; readonly partialText: string }
  | { readonly status: 'connection-required'; readonly blocked: NimiRequireRuntimeBlockedResult }
  | { readonly status: 'failed'; readonly message: string; readonly partialText: string };

export type DraftRefinementOutcome =
  | {
      readonly status: 'completed';
      readonly result: RefinedNewsletterDraft;
      readonly rawText: string;
    }
  | { readonly status: 'cancelled'; readonly partialText: string }
  | { readonly status: 'connection-required'; readonly blocked: NimiRequireRuntimeBlockedResult }
  | { readonly status: 'failed'; readonly message: string; readonly partialText: string };

type RawStreamOutcome =
  | { readonly status: 'completed'; readonly text: string }
  | { readonly status: 'cancelled'; readonly partialText: string }
  | { readonly status: 'connection-required'; readonly blocked: NimiRequireRuntimeBlockedResult }
  | { readonly status: 'failed'; readonly message: string; readonly partialText: string };

async function runEditorTextStream(input: {
  readonly feature: string;
  readonly messages: NimiLocalAppTextMessage[];
  readonly temperature?: number;
  readonly maxTokens?: number;
  readonly signal?: AbortSignal;
  readonly onDelta?: (delta: string, accumulated: string) => void;
}): Promise<RawStreamOutcome> {
  const guard = await guardNimiRuntime({
    feature: input.feature,
    action: 'ai',
    slotId: EDITOR_SLOT_ID,
  });
  if (!guard.ok) {
    return { status: 'connection-required', blocked: guard };
  }

  const scope = guard.scope;
  if (scope.signal.aborted || input.signal?.aborted) {
    return { status: 'cancelled', partialText: '' };
  }

  let cancelled = false;
  let streamCancel: (() => Promise<void>) | null = null;
  const triggerCancel = () => {
    if (cancelled) return;
    cancelled = true;
    void streamCancel?.().catch(() => undefined);
  };

  const unregister = registerActiveNimiOperation(triggerCancel);
  const onCallerAbort = () => triggerCancel();
  const onScopeAbort = () => triggerCancel();
  input.signal?.addEventListener('abort', onCallerAbort, { once: true });
  scope.signal.addEventListener('abort', onScopeAbort, { once: true });

  let accumulated = '';
  let sawTerminal = false;

  try {
    const turnInput: NimiLocalAppTextTurnInput = {
      selection: { slotId: EDITOR_SLOT_ID },
      messages: input.messages,
      ...(input.temperature !== undefined ? { temperature: input.temperature } : {}),
      ...(input.maxTokens !== undefined ? { maxTokens: input.maxTokens } : {}),
    };

    const stream = await scope.client.ai.text.streamTurn(turnInput);
    streamCancel = () => stream.cancel();

    if (cancelled || scope.signal.aborted || input.signal?.aborted) {
      await stream.cancel().catch(() => undefined);
      return { status: 'cancelled', partialText: accumulated };
    }

    for await (const event of stream as AsyncIterable<NimiLocalAppTextTurnEvent>) {
      if (cancelled || scope.signal.aborted || input.signal?.aborted) {
        await stream.cancel().catch(() => undefined);
        return { status: 'cancelled', partialText: accumulated };
      }
      if (event.type === 'delta') {
        accumulated += event.text;
        input.onDelta?.(event.text, accumulated);
      } else if (event.type === 'completed') {
        sawTerminal = true;
        return { status: 'completed', text: accumulated };
      } else if (event.type === 'failed') {
        sawTerminal = true;
        const message = event.actionHint
          ? `${event.reasonCode}: ${event.actionHint}`
          : `AI generation failed (${event.reasonCode})`;
        return { status: 'failed', message, partialText: accumulated };
      }
    }

    if (!sawTerminal) {
      if (cancelled) {
        return { status: 'cancelled', partialText: accumulated };
      }
      if (accumulated.trim().length > 0) {
        return { status: 'completed', text: accumulated };
      }
      return {
        status: 'failed',
        message: 'Stream ended before returning text.',
        partialText: accumulated,
      };
    }

    return { status: 'completed', text: accumulated };
  } catch (error) {
    if (cancelled || scope.signal.aborted || input.signal?.aborted) {
      return { status: 'cancelled', partialText: accumulated };
    }
    if (isNimiConnectionRequiredResult(error)) {
      return { status: 'connection-required', blocked: error };
    }
    return {
      status: 'failed',
      message: error instanceof Error ? error.message : String(error),
      partialText: accumulated,
    };
  } finally {
    unregister();
    input.signal?.removeEventListener('abort', onCallerAbort);
    scope.signal.removeEventListener('abort', onScopeAbort);
  }
}

export function extractJsonValue(rawText: string): unknown {
  const fencedMatches = [...rawText.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)];
  for (const match of fencedMatches) {
    const body = match[1]?.trim();
    if (!body) continue;
    try {
      return JSON.parse(body);
    } catch {
      // Try next code fence.
    }
  }

  const trimmed = rawText.trim();
  const objStart = trimmed.indexOf('{');
  const arrStart = trimmed.indexOf('[');
  const candidates: string[] = [];
  if (objStart >= 0 && trimmed.lastIndexOf('}') > objStart) {
    candidates.push(trimmed.slice(objStart, trimmed.lastIndexOf('}') + 1));
  }
  if (arrStart >= 0 && trimmed.lastIndexOf(']') > arrStart) {
    candidates.push(trimmed.slice(arrStart, trimmed.lastIndexOf(']') + 1));
  }
  candidates.sort((a, b) => b.length - a.length);

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      // Continue trying fallback candidates.
    }
  }

  return null;
}

export function buildDraftNewsletterMessages(input: {
  readonly topic: string;
  readonly outline: string;
  readonly tone: NewsletterTone;
  readonly audienceLists: readonly string[];
}): NimiLocalAppTextMessage[] {
  const systemPrompt = [
    'You are the listmonk AI Newsletter Editor.',
    'Draft a crisp, engaging Markdown newsletter issue from the user topic and bullet outline.',
    'You may greet readers using {{ .Subscriber.FirstName }} and include clear headings, scannable bullets, and a call-to-action button formatted as [[Button Label]](https://example.com).',
    'Respond ONLY with a single JSON object matching this exact schema:',
    '{',
    '  "subject": "Compelling email subject line under 65 characters",',
    '  "previewText": "Inbox preheader text under 110 characters",',
    '  "markdownBody": "# Headline\\n\\nHi {{ .Subscriber.FirstName }},\\n\\n..."',
    '}',
  ].join('\n');

  const userLines = [
    `Newsletter Topic: ${input.topic.trim() || 'Weekly Product & Engineering Dispatch'}`,
    `Editorial Tone: ${input.tone}`,
    input.audienceLists.length > 0
      ? `Target Subscriber Lists: ${input.audienceLists.join(', ')}`
      : '',
    'Bullet Outline:',
    input.outline.trim(),
  ].filter(Boolean);

  return [
    { role: 'system', text: systemPrompt },
    { role: 'user', text: userLines.join('\n') },
  ];
}

export function parseNewsletterDraftOutput(
  rawText: string,
  fallbackTopic = 'Newsletter Issue Draft',
): GeneratedNewsletterDraft | null {
  const parsed = extractJsonValue(rawText);
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const rec = parsed as Record<string, unknown>;
    const body =
      typeof rec.markdownBody === 'string' && rec.markdownBody.trim()
        ? rec.markdownBody.trim()
        : typeof rec.body === 'string' && rec.body.trim()
          ? rec.body.trim()
          : typeof rec.markdown === 'string' && rec.markdown.trim()
            ? rec.markdown.trim()
            : '';

    if (body) {
      const subject =
        typeof rec.subject === 'string' && rec.subject.trim()
          ? rec.subject.trim()
          : fallbackTopic;
      const previewText =
        typeof rec.previewText === 'string' && rec.previewText.trim()
          ? rec.previewText.trim()
          : typeof rec.preheader === 'string' && rec.preheader.trim()
            ? rec.preheader.trim()
            : '';

      return {
        subject,
        previewText,
        markdownBody: body,
      };
    }
  }

  // Deterministic Markdown fallback when model responds directly in Markdown
  const cleaned = rawText
    .replace(/^```(?:markdown|md)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  if (!cleaned) return null;

  let subject = fallbackTopic;
  let previewText = '';
  const remainingLines: string[] = [];

  for (const line of cleaned.split(/\r?\n/)) {
    const subMatch = line.match(/^subject\s*:\s*(.+)$/i);
    if (subMatch && subject === fallbackTopic) {
      subject = subMatch[1]!.trim();
      continue;
    }
    const prevMatch = line.match(/^(?:preview(?:\s+text)?|preheader)\s*:\s*(.+)$/i);
    if (prevMatch && !previewText) {
      previewText = prevMatch[1]!.trim();
      continue;
    }
    remainingLines.push(line);
  }

  const markdownBody = remainingLines.join('\n').trim();
  if (!markdownBody) return null;

  if (subject === fallbackTopic) {
    const h1 = markdownBody.match(/^#\s+(.+)$/m);
    if (h1?.[1]?.trim()) {
      subject = h1[1].trim();
    }
  }

  return {
    subject,
    previewText,
    markdownBody,
  };
}

export function buildSubjectOptimizerMessages(input: {
  readonly currentSubject: string;
  readonly currentPreviewText: string;
  readonly bodyExcerpt: string;
  readonly focusHint?: string;
}): NimiLocalAppTextMessage[] {
  const systemPrompt = [
    'You are the listmonk AI Subject-Line Optimizer.',
    'Generate EXACTLY 5 distinct A/B test subject line + inbox preview text variants for the given newsletter.',
    'Vary the editorial angles (e.g. Direct Value, Curiosity, Data/Specificity, Question, Minimalist Editorial).',
    'Keep subjects concise (under 65 characters) and preview text complementary (under 110 characters, never repeating the subject verbatim).',
    'Respond ONLY with a JSON object matching this exact schema:',
    '{',
    '  "variants": [',
    '    {',
    '      "subject": "Variant subject line",',
    '      "previewText": "Complementary inbox preview text",',
    '      "angle": "Direct Value",',
    '      "rationale": "One short sentence explaining why readers will open it"',
    '    }',
    '  ]',
    '}',
  ].join('\n');

  const userLines = [
    `Current Subject: ${input.currentSubject || '(none yet)'}`,
    `Current Preview Text: ${input.currentPreviewText || '(none yet)'}`,
    input.focusHint?.trim() ? `Optimization Goal: ${input.focusHint.trim()}` : '',
    'Newsletter Content Excerpt:',
    input.bodyExcerpt.slice(0, 1800),
  ].filter(Boolean);

  return [
    { role: 'system', text: systemPrompt },
    { role: 'user', text: userLines.join('\n') },
  ];
}

export function parseSubjectVariantsOutput(rawText: string): readonly SubjectLineVariant[] {
  const parsed = extractJsonValue(rawText);
  const rawList = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).variants)
      ? ((parsed as Record<string, unknown>).variants as unknown[])
      : [];

  const variants: SubjectLineVariant[] = [];
  const defaultAngles = [
    'Direct Value',
    'Curiosity',
    'Specificity',
    'Question',
    'Editorial',
  ];

  for (let i = 0; i < rawList.length && variants.length < 5; i += 1) {
    const item = rawList[i];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const subject = typeof rec.subject === 'string' ? rec.subject.trim() : '';
    if (!subject) continue;
    const previewText =
      typeof rec.previewText === 'string'
        ? rec.previewText.trim()
        : typeof rec.preview === 'string'
          ? rec.preview.trim()
          : typeof rec.preheader === 'string'
            ? rec.preheader.trim()
            : '';
    const angle =
      typeof rec.angle === 'string' && rec.angle.trim()
        ? rec.angle.trim()
        : defaultAngles[variants.length] ?? 'Variant';
    const rationale = typeof rec.rationale === 'string' ? rec.rationale.trim() : '';
    variants.push({ subject, previewText, angle, rationale });
  }

  if (variants.length > 0) {
    return variants;
  }

  // Fallback parser for numbered lines like "1. Subject line | Preview text"
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  for (const line of lines) {
    if (variants.length >= 5) break;
    const match = line.match(/^(?:\d+[.)]|[-*•])\s+(.+)$/);
    if (!match) continue;
    const content = match[1]!.replace(/\*\*/g, '').trim();
    const parts = content.split(/\s*(?:\||—|Preview:\s*)\s*/i);
    const subject = (parts[0] ?? '').replace(/^Subject:\s*/i, '').trim();
    const previewText = (parts[1] ?? '').trim();
    if (!subject) continue;
    variants.push({
      subject,
      previewText,
      angle: defaultAngles[variants.length] ?? 'Variant',
      rationale: '',
    });
  }

  return variants;
}

export function buildRefineDraftMessages(input: {
  readonly currentBody: string;
  readonly format: 'markdown' | 'html';
  readonly goal: RefinementGoal;
  readonly customInstruction?: string;
}): NimiLocalAppTextMessage[] {
  const systemPrompt = [
    'You are the listmonk AI Copy Editor.',
    `Refine the user's newsletter draft while preserving its original ${input.format.toUpperCase()} format and any listmonk template variables such as {{ .Subscriber.FirstName }} or {{ .Subscriber.Name }}.`,
    'Improve clarity, rhythm, and scannability without inventing facts or adding hype.',
    'Respond ONLY with a single JSON object matching this exact schema:',
    '{',
    '  "refinedBody": "Complete revised newsletter body in the exact original format",',
    '  "changeSummary": ["Short bullet summarizing a key edit made"]',
    '}',
  ].join('\n');

  const userLines = [
    `Format: ${input.format}`,
    `Refinement Goal: ${input.goal}`,
    input.customInstruction?.trim()
      ? `Additional Direction: ${input.customInstruction.trim()}`
      : '',
    'Current Draft:',
    input.currentBody,
  ].filter(Boolean);

  return [
    { role: 'system', text: systemPrompt },
    { role: 'user', text: userLines.join('\n') },
  ];
}

export function parseRefinedDraftOutput(rawText: string): RefinedNewsletterDraft | null {
  const parsed = extractJsonValue(rawText);
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const rec = parsed as Record<string, unknown>;
    const refinedBody =
      typeof rec.refinedBody === 'string' && rec.refinedBody.trim()
        ? rec.refinedBody.trim()
        : typeof rec.body === 'string' && rec.body.trim()
          ? rec.body.trim()
          : '';
    if (refinedBody) {
      const changeSummary = Array.isArray(rec.changeSummary)
        ? rec.changeSummary
            .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
            .map((item) => item.trim())
        : [];
      return { refinedBody, changeSummary };
    }
  }

  const cleaned = rawText
    .replace(/^```(?:markdown|md|html)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  if (!cleaned) return null;

  return {
    refinedBody: cleaned,
    changeSummary: ['Refined tone and clarity while preserving draft structure.'],
  };
}

export async function streamDraftNewsletterIssue(input: {
  readonly topic: string;
  readonly outline: string;
  readonly tone: NewsletterTone;
  readonly audienceLists: readonly string[];
  readonly signal?: AbortSignal;
  readonly onDelta?: (delta: string, accumulated: string) => void;
}): Promise<DraftGenerationOutcome> {
  const messages = buildDraftNewsletterMessages(input);
  const streamResult = await runEditorTextStream({
    feature: 'AI Newsletter Issue Drafter',
    messages,
    temperature: 0.6,
    maxTokens: 1600,
    signal: input.signal,
    onDelta: input.onDelta,
  });

  if (streamResult.status !== 'completed') return streamResult;

  const draft = parseNewsletterDraftOutput(streamResult.text, input.topic || 'Newsletter Draft');
  if (!draft) {
    return {
      status: 'failed',
      message: 'Could not parse newsletter draft from model response. Try generating again.',
      partialText: streamResult.text,
    };
  }

  return {
    status: 'completed',
    draft,
    rawText: streamResult.text,
  };
}

export async function streamSubjectLineVariants(input: {
  readonly currentSubject: string;
  readonly currentPreviewText: string;
  readonly bodyExcerpt: string;
  readonly focusHint?: string;
  readonly signal?: AbortSignal;
  readonly onDelta?: (delta: string, accumulated: string) => void;
}): Promise<SubjectOptimizationOutcome> {
  const messages = buildSubjectOptimizerMessages(input);
  const streamResult = await runEditorTextStream({
    feature: 'AI Subject-Line A/B Optimizer',
    messages,
    temperature: 0.7,
    maxTokens: 1100,
    signal: input.signal,
    onDelta: input.onDelta,
  });

  if (streamResult.status !== 'completed') return streamResult;

  const variants = parseSubjectVariantsOutput(streamResult.text);
  if (variants.length === 0) {
    return {
      status: 'failed',
      message: 'Could not parse subject line variants from model response. Try again.',
      partialText: streamResult.text,
    };
  }

  return {
    status: 'completed',
    variants,
    rawText: streamResult.text,
  };
}

export async function streamRefineNewsletterDraft(input: {
  readonly currentBody: string;
  readonly format: 'markdown' | 'html';
  readonly goal: RefinementGoal;
  readonly customInstruction?: string;
  readonly signal?: AbortSignal;
  readonly onDelta?: (delta: string, accumulated: string) => void;
}): Promise<DraftRefinementOutcome> {
  const messages = buildRefineDraftMessages(input);
  const streamResult = await runEditorTextStream({
    feature: 'AI Draft Tone & Clarity Editor',
    messages,
    temperature: 0.45,
    maxTokens: 1600,
    signal: input.signal,
    onDelta: input.onDelta,
  });

  if (streamResult.status !== 'completed') return streamResult;

  const result = parseRefinedDraftOutput(streamResult.text);
  if (!result) {
    return {
      status: 'failed',
      message: 'Could not extract refined copy from model output. Try again.',
      partialText: streamResult.text,
    };
  }

  return {
    status: 'completed',
    result,
    rawText: streamResult.text,
  };
}
