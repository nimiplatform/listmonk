import type { Campaign, EmailTemplate, Subscriber } from './types';

export interface PreviewSubscriberContext {
  readonly name: string;
  readonly email: string;
  readonly attribs?: Readonly<Record<string, unknown>>;
}

export interface CompiledCampaignEmail {
  readonly subject: string;
  readonly previewText: string;
  readonly bodyHtml: string;
  readonly html: string;
  readonly plainText: string;
  readonly byteLength: number;
}

const DEFAULT_PREVIEW_SUBSCRIBER: PreviewSubscriberContext = {
  name: 'Elena Rostova',
  email: 'elena.rostova@northstar.dev',
  attribs: {
    role: 'Staff Engineer',
    plan: 'pro',
    region: 'US-West',
    company: 'Northstar Labs',
  },
};

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isSafeEmailUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('#')) return true;
  if (/^\{\{[\s\S]+\}\}$/.test(trimmed)) return true;

  // Strip ASCII control characters and whitespace when testing protocol schemes.
  const normalized = trimmed.replace(/[\u0000-\u0020]+/g, '').toLowerCase();
  if (
    normalized.startsWith('http://') ||
    normalized.startsWith('https://') ||
    normalized.startsWith('mailto:')
  ) {
    return true;
  }
  return false;
}

function sanitizeHrefAttr(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  return isSafeEmailUrl(trimmed) ? trimmed : '#';
}

function renderInlineMarkdown(raw: string): string {
  // Escape all raw HTML first so user/AI Markdown cannot inject unsafe tags.
  let out = escapeHtml(raw);

  // Protect inline code spans before processing bold/italic/links.
  const codeSpans: string[] = [];
  out = out.replace(/`([^`\n]+)`/g, (_match, code: string) => {
    const idx = codeSpans.length;
    codeSpans.push(
      `<code style="background:#f1f5f9;color:#0f172a;padding:2px 6px;border-radius:4px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:0.9em;">${code}</code>`,
    );
    return `\u0000CODE${idx}\u0000`;
  });

  // CTA buttons: [[Label]](https://...)
  out = out.replace(/\[\[([^\]]+)\]\]\(([^)]+)\)/g, (_match, label: string, url: string) => {
    const safeUrl = escapeHtml(sanitizeHrefAttr(url));
    return `<a href="${safeUrl}" class="button" style="display:inline-block;background:#0055d4;color:#ffffff;text-decoration:none;font-weight:600;padding:10px 22px;border-radius:6px;margin:4px 0;">${label}</a>`;
  });

  // Images: ![alt](https://...)
  out = out.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_match, alt: string, url: string) => {
    const safeUrl = sanitizeHrefAttr(url);
    if (safeUrl === '#') return '';
    return `<img src="${escapeHtml(safeUrl)}" alt="${alt}" style="max-width:100%;height:auto;border-radius:6px;display:block;margin:14px 0;" />`;
  });

  // Links: [label](https://...)
  out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_match, label: string, url: string) => {
    const safeUrl = escapeHtml(sanitizeHrefAttr(url));
    return `<a href="${safeUrl}" style="color:#0055d4;text-decoration:underline;">${label}</a>`;
  });

  // Strong & emphasis
  out = out.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
  out = out.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
  out = out.replace(/(^|[^_])_([^_\n]+)_(?!_)/g, '$1<em>$2</em>');
  out = out.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');

  // Restore inline code spans
  out = out.replace(/\u0000CODE(\d+)\u0000/g, (_match, idxStr: string) => {
    const idx = Number.parseInt(idxStr, 10);
    return codeSpans[idx] ?? '';
  });

  return out;
}

/**
 * Compiles Markdown into clean, inline-styled email HTML with all raw HTML escaped.
 */
export function compileMarkdownToEmailHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const htmlBlocks: string[] = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !(lines[i] ?? '').trim().startsWith('```')) {
        codeLines.push(lines[i] ?? '');
        i += 1;
      }
      if (i < lines.length) i += 1; // skip closing fence
      htmlBlocks.push(
        `<pre style="background:#0f172a;color:#e2e8f0;padding:14px 16px;border-radius:6px;overflow-x:auto;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;line-height:1.55;margin:16px 0;"><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`,
      );
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      htmlBlocks.push(
        '<hr style="border:none;border-top:1px solid #e2e8f0;margin:22px 0;" />',
      );
      i += 1;
      continue;
    }

    // Headings
    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1]!.length;
      const content = renderInlineMarkdown(headingMatch[2]!);
      if (level === 1) {
        htmlBlocks.push(
          `<h1 style="font-size:24px;line-height:1.3;margin:0 0 14px 0;font-weight:700;letter-spacing:-0.015em;">${content}</h1>`,
        );
      } else if (level === 2) {
        htmlBlocks.push(
          `<h2 style="font-size:19px;line-height:1.35;margin:24px 0 10px 0;font-weight:700;letter-spacing:-0.01em;">${content}</h2>`,
        );
      } else {
        htmlBlocks.push(
          `<h3 style="font-size:16px;line-height:1.4;margin:18px 0 8px 0;font-weight:600;">${content}</h3>`,
        );
      }
      i += 1;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && (lines[i] ?? '').trim().startsWith('>')) {
        quoteLines.push((lines[i] ?? '').trim().replace(/^>\s?/, ''));
        i += 1;
      }
      htmlBlocks.push(
        `<blockquote style="margin:16px 0;padding:10px 16px;border-left:3px solid #0055d4;background:#f8fafc;color:#334155;">${quoteLines.map((l) => renderInlineMarkdown(l)).join('<br />')}</blockquote>`,
      );
      continue;
    }

    // Unordered list
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*+]\s+/.test((lines[i] ?? '').trim())) {
        items.push((lines[i] ?? '').trim().replace(/^[-*+]\s+/, ''));
        i += 1;
      }
      htmlBlocks.push(
        `<ul style="margin:12px 0 16px 0;padding-left:22px;">${items
          .map((item) => `<li style="margin:6px 0;">${renderInlineMarkdown(item)}</li>`)
          .join('')}</ul>`,
      );
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test((lines[i] ?? '').trim())) {
        items.push((lines[i] ?? '').trim().replace(/^\d+\.\s+/, ''));
        i += 1;
      }
      htmlBlocks.push(
        `<ol style="margin:12px 0 16px 0;padding-left:22px;">${items
          .map((item) => `<li style="margin:6px 0;">${renderInlineMarkdown(item)}</li>`)
          .join('')}</ol>`,
      );
      continue;
    }

    // Paragraph (join consecutive plain text lines)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const candidate = (lines[i] ?? '').trim();
      if (
        !candidate ||
        candidate.startsWith('```') ||
        candidate.startsWith('>') ||
        /^(#{1,3})\s+/.test(candidate) ||
        /^[-*+]\s+/.test(candidate) ||
        /^\d+\.\s+/.test(candidate) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(candidate)
      ) {
        break;
      }
      paraLines.push(candidate);
      i += 1;
    }
    htmlBlocks.push(
      `<p style="margin:0 0 14px 0;">${paraLines.map((l) => renderInlineMarkdown(l)).join('<br />')}</p>`,
    );
  }

  return htmlBlocks.join('\n');
}

/**
 * Strips executable or dangerous HTML constructs from user-authored HTML snippets
 * and email templates before rendering inside a sandboxed preview or exporting.
 */
export function sanitizeEmailHtml(html: string): string {
  let clean = html;

  // Remove dangerous paired elements completely along with their contents.
  const dangerousBlockTags = [
    'script',
    'iframe',
    'object',
    'embed',
    'applet',
    'noscript',
    'form',
  ];
  for (const tag of dangerousBlockTags) {
    const paired = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, 'gi');
    const single = new RegExp(`<${tag}\\b[^>]*\\/?>`, 'gi');
    clean = clean.replace(paired, '').replace(single, '');
  }

  // Remove meta http-equiv refresh / base tag hijacks
  clean = clean.replace(/<meta\b[^>]*http-equiv\s*=\s*["']?refresh["']?[^>]*>/gi, '');
  clean = clean.replace(/<base\b[^>]*>/gi, '');

  // Strip inline event handler attributes (onclick, onerror, onload, etc.)
  clean = clean.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

  // Strip dangerous URI schemes in href / src / action / formaction
  clean = clean.replace(
    /\b(href|src|action|formaction)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
    (match, attr: string, dbl?: string, sgl?: string, bare?: string) => {
      const value = dbl ?? sgl ?? bare ?? '';
      const compact = value.replace(/[\u0000-\u0020]+/g, '').toLowerCase();
      if (
        compact.startsWith('javascript:') ||
        compact.startsWith('vbscript:') ||
        compact.startsWith('data:text/html') ||
        compact.startsWith('data:image/svg+xml')
      ) {
        return `${attr}="#"`;
      }
      return match;
    },
  );

  // Strip CSS expression() / url(javascript:...)
  clean = clean.replace(/expression\s*\([^)]*\)/gi, '');
  clean = clean.replace(/url\s*\(\s*["']?\s*javascript:[^)]*\)/gi, '');

  return clean;
}

function interpolateTemplateVars(
  input: string,
  vars: {
    readonly subject: string;
    readonly previewText: string;
    readonly campaignName: string;
    readonly subscriber: PreviewSubscriberContext;
  },
  options: { readonly escapeValues: boolean },
): string {
  const fmt = (value: string) => (options.escapeValues ? escapeHtml(value) : value);
  const firstName = vars.subscriber.name.trim().split(/\s+/)[0] || 'Reader';

  let out = input;
  const staticReplacements: readonly [RegExp, string][] = [
    [/\{\{\s*\.Campaign\.Subject\s*\}\}/g, fmt(vars.subject)],
    [/\{\{\s*\.Campaign\.PreviewText\s*\}\}/g, fmt(vars.previewText)],
    [/\{\{\s*\.Campaign\.Name\s*\}\}/g, fmt(vars.campaignName)],
    [/\{\{\s*\.Subscriber\.Name\s*\}\}/g, fmt(vars.subscriber.name || 'Subscriber')],
    [/\{\{\s*\.Subscriber\.FirstName\s*\}\}/g, fmt(firstName)],
    [/\{\{\s*\.Subscriber\.Email\s*\}\}/g, fmt(vars.subscriber.email)],
    [/\{\{\s*UnsubscribeURL\s*\}\}/g, 'https://listmonk.local/subscription/unsubscribe'],
    [/\{\{\s*MessageURL\s*\}\}/g, 'https://listmonk.local/archive/view'],
    [/\{\{\s*TrackView\s*\}\}/g, ''],
  ];

  for (const [pattern, replacement] of staticReplacements) {
    out = out.replace(pattern, replacement);
  }

  // Custom subscriber attributes: {{ .Subscriber.Attribs.company }}
  out = out.replace(
    /\{\{\s*\.Subscriber\.Attribs\.([a-zA-Z0-9_-]+)\s*\}\}/g,
    (_match, key: string) => {
      const raw = vars.subscriber.attribs?.[key];
      if (raw === undefined || raw === null) return '';
      return fmt(typeof raw === 'object' ? JSON.stringify(raw) : String(raw));
    },
  );

  return out;
}

export function htmlToPlainText(html: string): string {
  return html
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, '')
    .replace(/<(?:br|hr)\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|h1|h2|h3|h4|li|tr|blockquote|pre)>/gi, '\n\n')
    .replace(/<li\b[^>]*>/gi, '- ')
    .replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, '$2 ($1)')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function compileCampaignEmail(
  campaign: Pick<Campaign, 'name' | 'subject' | 'previewText' | 'format' | 'body'>,
  template: Pick<EmailTemplate, 'html'> | null | undefined,
  subscriber?: Partial<Pick<Subscriber, 'name' | 'email' | 'attribs'>> | null,
): CompiledCampaignEmail {
  const ctx: PreviewSubscriberContext = {
    name: subscriber?.name?.trim() || DEFAULT_PREVIEW_SUBSCRIBER.name,
    email: subscriber?.email?.trim() || DEFAULT_PREVIEW_SUBSCRIBER.email,
    attribs: subscriber?.attribs ?? DEFAULT_PREVIEW_SUBSCRIBER.attribs,
  };

  const resolvedSubject = interpolateTemplateVars(
    campaign.subject || '(Untitled Campaign)',
    {
      subject: campaign.subject,
      previewText: campaign.previewText,
      campaignName: campaign.name,
      subscriber: ctx,
    },
    { escapeValues: false },
  );

  const resolvedPreviewText = interpolateTemplateVars(
    campaign.previewText || '',
    {
      subject: resolvedSubject,
      previewText: campaign.previewText,
      campaignName: campaign.name,
      subscriber: ctx,
    },
    { escapeValues: false },
  );

  const rawBodyHtml =
    campaign.format === 'markdown'
      ? compileMarkdownToEmailHtml(campaign.body)
      : sanitizeEmailHtml(campaign.body);

  const bodyHtml = interpolateTemplateVars(
    rawBodyHtml,
    {
      subject: resolvedSubject,
      previewText: resolvedPreviewText,
      campaignName: campaign.name,
      subscriber: ctx,
    },
    { escapeValues: true },
  );

  const fallbackTemplate = `<!doctype html>
<html>
<head><meta charset="utf-8" /><title>{{ .Campaign.Subject }}</title></head>
<body style="margin:0;padding:24px;background:#f0f1f3;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#1e293b;">
  <div style="max-width:580px;margin:0 auto;background:#ffffff;padding:32px;border-radius:8px;">
    {{ template "content" . }}
  </div>
</body>
</html>`;

  const sanitizedTemplate = sanitizeEmailHtml(template?.html || fallbackTemplate);
  const preheaderHtml = resolvedPreviewText
    ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${escapeHtml(resolvedPreviewText)}&#847;&zwnj;&nbsp;</div>`
    : '';

  const contentPlaceholder = /\{\{\s*template\s+"content"\s+\.\s*\}\}/g;
  let wrapped = contentPlaceholder.test(sanitizedTemplate)
    ? sanitizedTemplate.replace(contentPlaceholder, bodyHtml)
    : `${sanitizedTemplate}\n${bodyHtml}`;

  if (preheaderHtml) {
    if (/<body\b[^>]*>/i.test(wrapped)) {
      wrapped = wrapped.replace(/<body\b[^>]*>/i, (tag) => `${tag}\n${preheaderHtml}`);
    } else {
      wrapped = `${preheaderHtml}\n${wrapped}`;
    }
  }

  const finalHtml = interpolateTemplateVars(
    wrapped,
    {
      subject: resolvedSubject,
      previewText: resolvedPreviewText,
      campaignName: campaign.name,
      subscriber: ctx,
    },
    { escapeValues: true },
  );

  const plainText =
    campaign.format === 'markdown'
      ? `${resolvedSubject}\n${'='.repeat(Math.min(60, Math.max(8, resolvedSubject.length)))}\n\n${interpolateTemplateVars(
          campaign.body,
          {
            subject: resolvedSubject,
            previewText: resolvedPreviewText,
            campaignName: campaign.name,
            subscriber: ctx,
          },
          { escapeValues: false },
        ).trim()}\n\n--\nUnsubscribe: https://listmonk.local/subscription/unsubscribe`
      : htmlToPlainText(finalHtml);

  return {
    subject: resolvedSubject,
    previewText: resolvedPreviewText,
    bodyHtml,
    html: finalHtml,
    plainText,
    byteLength: new TextEncoder().encode(finalHtml).length,
  };
}

export function buildReadyHtmlExport(compiled: CompiledCampaignEmail): string {
  return compiled.html;
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

function encodeRfc2047IfNeeded(value: string): string {
  const clean = sanitizeHeaderValue(value);
  if (/^[\x20-\x7e]*$/.test(clean)) return clean;
  const bytes = new TextEncoder().encode(clean);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const b64 = btoa(binary);
  return `=?UTF-8?B?${b64}?=`;
}

/**
 * Generates an RFC 5322 + MIME multipart/alternative `.eml` file
 * containing both plain-text fallback and styled HTML newsletter body.
 */
export function buildEmlExport(
  campaign: Pick<Campaign, 'id' | 'fromEmail' | 'subject'>,
  compiled: CompiledCampaignEmail,
  options: {
    readonly toAddress?: string;
    readonly date?: Date;
    readonly boundary?: string;
  } = {},
): string {
  const date = options.date ?? new Date();
  const boundary = options.boundary ?? `listmonk_alt_${campaign.id.replace(/[^a-zA-Z0-9]/g, '')}`;
  const fromHeader = sanitizeHeaderValue(
    campaign.fromEmail || 'Signal & Craft Dispatch <dispatch@listmonk.local>',
  );
  const toHeader = sanitizeHeaderValue(options.toAddress || 'subscriber@example.com');
  const subjectHeader = encodeRfc2047IfNeeded(compiled.subject || campaign.subject);
  const messageId = `<${campaign.id}.${date.getTime()}@listmonk.local>`;

  const lines = [
    `From: ${fromHeader}`,
    `To: ${toHeader}`,
    `Subject: ${subjectHeader}`,
    `Date: ${date.toUTCString()}`,
    `Message-ID: ${messageId}`,
    'MIME-Version: 1.0',
    'X-Mailer: listmonk Nimi Newsletter Studio',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    compiled.plainText,
    '',
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    compiled.html,
    '',
    `--${boundary}--`,
    '',
  ];

  return lines.join('\r\n');
}

export function slugifyFilename(name: string, fallback: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return slug || fallback;
}
