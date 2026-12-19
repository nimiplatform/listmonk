import type {
  NimiLocalAppTextMessage,
  NimiLocalAppTextTurnEvent,
  NimiLocalAppTextTurnInput,
} from '@nimiplatform/sdk/app';
import type { ListmonkCampaign, ListmonkList } from '@/core/listmonk-types';
import {
  isNimiConnectionRequiredResult,
  registerActiveNimiOperation,
  requireNimiRuntime,
  type NimiRequireRuntimeBlockedResult,
  type RequireRuntimeFn,
} from './runtime';

export const EDITOR_SLOT_ID = 'editor';
export const EDITOR_MAX_TOKENS = 2000;

export type NewsletterCopilotMode = 'subject-ab' | 'draft-issue' | 'structure-review';

export interface ActiveDraftContext {
  readonly id?: number | null;
  readonly name: string;
  readonly subject: string;
  readonly contentType: string;
  readonly body: string;
  readonly listIds: readonly number[];
  readonly tags: readonly string[];
}

/**
 * Strictly excludes individual subscriber records and subscriber emails.
 * Only aggregate list counts, list names/descriptions, and campaign drafts/summaries
 * are accepted into AI prompt construction.
 */
export interface NewsletterEditorContext {
  readonly serverLabel: string;
  readonly activeDraft?: ActiveDraftContext | null;
  readonly lists: readonly ListmonkList[];
  readonly recentCampaigns: readonly ListmonkCampaign[];
}

export type NewsletterCopilotOutcome =
  | {
      readonly status: 'completed';
      readonly text: string;
    }
  | {
      readonly status: 'cancelled';
      readonly partialText: string;
    }
  | {
      readonly status: 'connection-required';
      readonly blocked: NimiRequireRuntimeBlockedResult;
    }
  | {
      readonly status: 'failed';
      readonly message: string;
      readonly partialText: string;
    };

const EMAIL_PII_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/giu;

/**
 * Redacts any email address pattern from text before it enters an AI prompt so
 * subscriber or sender email PII cannot leak into model requests.
 */
export function redactEmailAddresses(text: string): string {
  return text.replace(EMAIL_PII_PATTERN, '[redacted-email]');
}

function formatAudienceListsContext(
  lists: readonly ListmonkList[],
  selectedIds: readonly number[],
): string {
  if (lists.length === 0) {
    return '(no mailing lists loaded)';
  }
  const selectedSet = new Set(selectedIds);
  return lists
    .slice(0, 20)
    .map((list) => {
      const marker = selectedSet.has(list.id) ? '[TARGET] ' : '';
      const desc = list.description?.trim()
        ? ` — ${redactEmailAddresses(list.description.trim()).slice(0, 140)}`
        : '';
      return `- ${marker}#${list.id} "${redactEmailAddresses(list.name)}" (${list.type}, ${list.optin} opt-in, ${list.subscriber_count} subscribers)${desc}`;
    })
    .join('\n');
}

function formatRecentCampaignsContext(campaigns: readonly ListmonkCampaign[]): string {
  if (campaigns.length === 0) {
    return '(no recent campaigns loaded)';
  }
  return campaigns
    .slice(0, 10)
    .map((c) => {
      const listNames = c.lists.map((l) => redactEmailAddresses(l.name)).join(', ') || 'unassigned';
      const openRate =
        c.sent > 0 ? `${((c.views / c.sent) * 100).toFixed(1)}% views` : `${c.views} views`;
      const clickRate =
        c.sent > 0 ? `${((c.clicks / c.sent) * 100).toFixed(1)}% clicks` : `${c.clicks} clicks`;
      return `- [${c.status}] "${redactEmailAddresses(c.name)}" | Subject: "${redactEmailAddresses(c.subject)}" | Format: ${c.content_type} | Lists: ${listNames} | Sent: ${c.sent}/${c.to_send} (${openRate}, ${clickRate})`;
    })
    .join('\n');
}

export function buildNewsletterEditorMessages(options: {
  readonly mode: NewsletterCopilotMode;
  readonly prompt: string;
  readonly context: NewsletterEditorContext;
}): readonly NimiLocalAppTextMessage[] {
  const { mode, context } = options;
  const active = context.activeDraft;

  const activeDraftBlock: string[] = [];
  if (active) {
    activeDraftBlock.push('Active Draft Campaign in Editor:');
    activeDraftBlock.push(`- Name: ${redactEmailAddresses(active.name || '(untitled)')}`);
    activeDraftBlock.push(`- Subject: ${redactEmailAddresses(active.subject || '(no subject yet)')}`);
    activeDraftBlock.push(`- Format: ${active.contentType || 'markdown'}`);
    if (active.tags.length > 0) {
      activeDraftBlock.push(`- Tags: ${active.tags.map((t) => `#${redactEmailAddresses(t)}`).join(', ')}`);
    }
    const cleanBody = redactEmailAddresses(active.body.trim()).slice(0, 4200);
    activeDraftBlock.push(`- Draft Body:\n${cleanBody || '(empty draft body)'}`);
  } else {
    activeDraftBlock.push('Active Draft Campaign in Editor: (no draft open; general newsletter advisory)');
  }

  const modeInstructions: Record<NewsletterCopilotMode, string> = {
    'subject-ab': [
      'Mode: Subject-Line A/B Brainstorming.',
      'Generate 5 distinct A/B test subject line variants grounded strictly in the active draft and connected listmonk audiences below.',
      'Format each variant cleanly on its own numbered line as: `1. <Subject Line> — <Brief angle / preview text rationale>` so the editor can compare and apply one with a click.',
      'Avoid spam-trigger hype or fabricated metrics.',
    ].join('\n'),
    'draft-issue': [
      'Mode: Grounded Newsletter Issue Drafting.',
      `Write a complete, publish-ready ${active?.contentType === 'html' ? 'HTML' : 'Markdown'} newsletter issue draft based on the user prompt and the real listmonk audience & campaign context below.`,
      'Include a crisp opening hook, scannable sections with headings, and a clear closing call-to-action.',
      'Use valid listmonk merge tag syntax (such as `{{ .Subscriber.FirstName }}`) only where natural. Output the draft body directly so the editor can insert it into the draft composer for human review.',
    ].join('\n'),
    'structure-review': [
      'Mode: Past-Campaign & Draft Structure Review.',
      'Compare the active draft against recent campaigns on this listmonk server.',
      'Provide: 1) Subject-to-Body alignment check, 2) Pacing & readability critique (3-5 concrete suggestions), 3) CTA clarity & deliverability hygiene checks, and 4) A tightened opening paragraph suggestion.',
      'Ground all observations strictly in the live campaign metadata and draft text below.',
    ].join('\n'),
  };

  const defaultPrompts: Record<NewsletterCopilotMode, string> = {
    'subject-ab':
      'Propose 5 distinct A/B subject lines with brief preview-text angles for my active newsletter draft.',
    'draft-issue':
      'Draft a clear, engaging newsletter issue in Markdown tailored to my target listmonk audiences.',
    'structure-review':
      'Review the structure, subject alignment, pacing, and CTA clarity of my current draft compared to recent campaigns.',
  };

  const systemText = [
    `You are listmonk Newsletter Editor Copilot connected to the user's real listmonk server "${redactEmailAddresses(context.serverLabel)}".`,
    'Safety & Privacy Rules:',
    '- You are strictly advisory and draft-only: you NEVER send campaigns, schedule deliveries, or modify subscriber lists.',
    '- No individual subscriber emails or PII are provided; never request or fabricate subscriber personal data.',
    '- Respond in the same language as the user prompt. Ground every claim strictly in the live listmonk server lists and campaigns below.',
    '',
    modeInstructions[mode],
    '',
    'Connected Mailing Lists (aggregate counts only, zero subscriber PII):',
    formatAudienceListsContext(context.lists, active?.listIds ?? []),
    '',
    'Recent Campaigns on Server:',
    formatRecentCampaignsContext(context.recentCampaigns),
    '',
    ...activeDraftBlock,
  ].join('\n');

  const safeUserPrompt =
    redactEmailAddresses(options.prompt.trim()).slice(0, 1800) || defaultPrompts[mode];

  return [
    { role: 'system', text: systemText },
    { role: 'user', text: safeUserPrompt },
  ];
}

export function extractSubjectSuggestions(outputText: string): readonly string[] {
  const candidates: string[] = [];
  const seen = new Set<string>();
  for (const rawLine of outputText.split('\n')) {
    const match = rawLine.trim().match(/^(?:\d+[.)]|[-*])\s+(.+)$/u);
    if (!match?.[1]) continue;
    let subject = match[1].trim();
    // Strip trailing rationale separated by em-dash or spaced hyphen
    const sepIdx = subject.search(/\s+[—–-]\s+/u);
    if (sepIdx > 6) {
      subject = subject.slice(0, sepIdx).trim();
    }
    subject = subject
      .replace(/^\*{1,2}(.+?)\*{1,2}$/u, '$1')
      .replace(/^["'`“](.+?)["'`”]$/u, '$1')
      .trim();
    if (subject.length >= 4 && subject.length <= 180 && !seen.has(subject)) {
      seen.add(subject);
      candidates.push(subject);
    }
    if (candidates.length >= 6) break;
  }
  return candidates;
}

export async function runNewsletterCopilotStream(options: {
  readonly mode: NewsletterCopilotMode;
  readonly prompt: string;
  readonly context: NewsletterEditorContext;
  readonly onDelta?: (delta: string, accumulated: string) => void;
  readonly signal?: AbortSignal;
  readonly requireRuntimeFn?: RequireRuntimeFn;
}): Promise<NewsletterCopilotOutcome> {
  const requireFn = options.requireRuntimeFn ?? requireNimiRuntime;
  const runtime = await requireFn({
    feature: 'Newsletter Editor Copilot',
    action: 'ai',
    slotId: EDITOR_SLOT_ID,
    ...(options.signal ? { signal: options.signal } : {}),
  });

  if (isNimiConnectionRequiredResult(runtime) || !runtime.ok) {
    return { status: 'connection-required', blocked: runtime };
  }

  const { scope } = runtime;
  if (scope.signal.aborted || options.signal?.aborted) {
    return { status: 'cancelled', partialText: '' };
  }

  const messages = buildNewsletterEditorMessages({
    mode: options.mode,
    prompt: options.prompt,
    context: options.context,
  });

  let cancelled = false;
  let cancelStreamFn: (() => Promise<void>) | null = null;
  const triggerCancel = () => {
    if (cancelled) return;
    cancelled = true;
    void cancelStreamFn?.().catch(() => undefined);
  };

  const unregister = registerActiveNimiOperation(triggerCancel);
  options.signal?.addEventListener('abort', triggerCancel, { once: true });
  scope.signal.addEventListener('abort', triggerCancel, { once: true });

  let accumulated = '';
  try {
    const turnInput: NimiLocalAppTextTurnInput = {
      selection: { slotId: EDITOR_SLOT_ID },
      messages: [...messages],
      maxTokens: EDITOR_MAX_TOKENS,
      temperature: options.mode === 'structure-review' ? 0.3 : 0.55,
    };

    const stream = await scope.client.ai.text.streamTurn(turnInput);
    cancelStreamFn = () => stream.cancel();

    if (cancelled || scope.signal.aborted || options.signal?.aborted) {
      await stream.cancel().catch(() => undefined);
      return { status: 'cancelled', partialText: accumulated };
    }

    for await (const event of stream as AsyncIterable<NimiLocalAppTextTurnEvent>) {
      if (cancelled || scope.signal.aborted || options.signal?.aborted) {
        await stream.cancel().catch(() => undefined);
        return { status: 'cancelled', partialText: accumulated };
      }

      if (event.type === 'delta' && event.text) {
        accumulated += event.text;
        options.onDelta?.(event.text, accumulated);
      } else if (event.type === 'failed') {
        const hint = event.actionHint ? ` (${event.actionHint})` : '';
        return {
          status: 'failed',
          message: `${event.reasonCode || 'Newsletter Editor Copilot request failed'}${hint}`,
          partialText: accumulated,
        };
      } else if (event.type === 'completed') {
        break;
      }
    }

    if (cancelled || scope.signal.aborted || options.signal?.aborted) {
      return { status: 'cancelled', partialText: accumulated };
    }

    if (!accumulated.trim()) {
      return {
        status: 'failed',
        message: 'Newsletter Editor Copilot finished without returning any text.',
        partialText: accumulated,
      };
    }

    return {
      status: 'completed',
      text: accumulated.trim(),
    };
  } catch (error) {
    if (cancelled || scope.signal.aborted || options.signal?.aborted) {
      return { status: 'cancelled', partialText: accumulated };
    }
    return {
      status: 'failed',
      message: error instanceof Error ? error.message : String(error),
      partialText: accumulated,
    };
  } finally {
    unregister();
    options.signal?.removeEventListener('abort', triggerCancel);
    scope.signal?.removeEventListener('abort', triggerCancel);
  }
}
