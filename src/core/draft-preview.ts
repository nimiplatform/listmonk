function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function renderInlineMarkdown(text: string): string {
  const escaped = escapeHtml(text);
  return escaped
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/gu, '<a href="$2" rel="noopener noreferrer">$1</a>')
    .replace(/\*\*([^*]+)\*\*/gu, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/gu, '<em>$1</em>')
    .replace(/`([^`]+)`/gu, '<code>$1</code>');
}

export function renderMarkdownToSafeHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n/gu, '\n').split('\n');
  const htmlParts: string[] = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      htmlParts.push('</ul>');
      inList = false;
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      closeList();
      continue;
    }
    if (trimmed.startsWith('### ')) {
      closeList();
      htmlParts.push(`<h3>${renderInlineMarkdown(trimmed.slice(4))}</h3>`);
      continue;
    }
    if (trimmed.startsWith('## ')) {
      closeList();
      htmlParts.push(`<h2>${renderInlineMarkdown(trimmed.slice(3))}</h2>`);
      continue;
    }
    if (trimmed.startsWith('# ')) {
      closeList();
      htmlParts.push(`<h1>${renderInlineMarkdown(trimmed.slice(2))}</h1>`);
      continue;
    }
    if (/^[-*]\s+/u.test(trimmed)) {
      if (!inList) {
        htmlParts.push('<ul>');
        inList = true;
      }
      htmlParts.push(`<li>${renderInlineMarkdown(trimmed.replace(/^[-*]\s+/u, ''))}</li>`);
      continue;
    }
    if (trimmed.startsWith('> ')) {
      closeList();
      htmlParts.push(`<blockquote>${renderInlineMarkdown(trimmed.slice(2))}</blockquote>`);
      continue;
    }
    if (/^---+$|^\*\*\*+$/u.test(trimmed)) {
      closeList();
      htmlParts.push('<hr />');
      continue;
    }
    closeList();
    htmlParts.push(`<p>${renderInlineMarkdown(trimmed)}</p>`);
  }

  closeList();
  return htmlParts.join('\n');
}

export function stripScriptsForSandboxedPreview(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/giu, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/giu, '');
}

/**
 * Builds a self-contained HTML document suitable for rendering inside `<iframe sandbox="">`.
 */
export function buildSandboxedEmailPreviewDoc(options: {
  readonly subject: string;
  readonly contentType: string;
  readonly body: string;
  readonly templateBody?: string | null;
}): string {
  const renderedContent =
    options.contentType === 'markdown'
      ? renderMarkdownToSafeHtml(options.body)
      : options.contentType === 'plain'
        ? `<pre style="white-space:pre-wrap;font-family:inherit;margin:0;">${escapeHtml(options.body)}</pre>`
        : stripScriptsForSandboxedPreview(options.body);

  const wrappedBody = options.templateBody?.trim()
    ? stripScriptsForSandboxedPreview(options.templateBody).replace(
        /\{\{\s*template\s+"content"\s+\.\s*\}\}/gu,
        renderedContent,
      )
    : `<div class="lm-mail-wrap"><h1 class="lm-mail-subject">${escapeHtml(options.subject || 'Untitled Draft')}</h1>${renderedContent}</div>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src https: data:;" />
<style>
  body { margin: 0; padding: 24px; background: #f8fafc; color: #0f172a; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, Roboto, sans-serif; line-height: 1.6; font-size: 15px; }
  .lm-mail-wrap { max-width: 620px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 28px; }
  .lm-mail-subject { margin: 0 0 18px; font-size: 20px; line-height: 1.3; color: #0f172a; border-bottom: 1px solid #e2e8f0; padding-bottom: 12px; }
  h1, h2, h3 { color: #0f172a; margin-top: 1.2em; margin-bottom: 0.5em; }
  a { color: #0055d4; }
  code { background: #f1f5f9; padding: 2px 5px; border-radius: 4px; font-size: 0.9em; }
  blockquote { border-left: 3px solid #0055d4; margin: 12px 0; padding: 4px 14px; color: #334155; background: #f8fafc; }
  hr { border: 0; border-top: 1px solid #e2e8f0; margin: 18px 0; }
</style>
</head>
<body>${wrappedBody}</body>
</html>`;
}
