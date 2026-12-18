import { describe, expect, it } from 'vitest';
import {
  buildEmlExport,
  buildReadyHtmlExport,
  compileCampaignEmail,
  compileMarkdownToEmailHtml,
  isSafeEmailUrl,
  sanitizeEmailHtml,
} from '../emailCompiler';
import { STARTER_CAMPAIGNS, STARTER_TEMPLATES } from '../starterData';

describe('Email HTML compiler, XSS sanitizer, and EML exporter', () => {
  it('compiles Markdown formatting safely and escapes raw HTML injection attempts', () => {
    const md = [
      '# Welcome <script>alert(1)</script>',
      '',
      'Hello **world** with `inline` and [safe](https://listmonk.app) plus [xss](javascript:alert(1)).',
      '',
      '[[Launch Studio]](https://listmonk.app/docs)',
      '',
      '> Calm tools win.',
      '',
      '- First item',
      '- Second item',
    ].join('\n');

    const html = compileMarkdownToEmailHtml(md);
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>');
    expect(html).toContain('<strong>world</strong>');
    expect(html).toContain('href="https://listmonk.app"');
    expect(html).toContain('href="#"');
    expect(html).not.toContain('javascript:alert');
    expect(html).toContain('class="button"');
    expect(html).toContain('<blockquote');
    expect(html).toContain('<ul');
  });

  it('strips scripts, iframes, event handlers, and dangerous URLs from raw HTML mode', () => {
    const dirty =
      '<div onclick="steal()"><h1>Hi</h1><script>evil()</script><iframe src="https://evil.test"></iframe><img src="x" onerror="boom()" /><a href="javascript:alert(2)">Click</a></div>';
    const clean = sanitizeEmailHtml(dirty);

    expect(clean).toContain('<h1>Hi</h1>');
    expect(clean).not.toContain('<script');
    expect(clean).not.toContain('<iframe');
    expect(clean).not.toContain('onclick');
    expect(clean).not.toContain('onerror');
    expect(clean).not.toContain('javascript:');
  });

  it('validates safe email URLs strictly', () => {
    expect(isSafeEmailUrl('https://listmonk.app')).toBe(true);
    expect(isSafeEmailUrl('mailto:hello@example.com')).toBe(true);
    expect(isSafeEmailUrl('{{ UnsubscribeURL }}')).toBe(true);
    expect(isSafeEmailUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeEmailUrl('data:text/html,<script>1</script>')).toBe(false);
  });

  it('compiles templates with subscriber merge variables and hidden preheader', () => {
    const campaign = STARTER_CAMPAIGNS[0]!;
    const template = STARTER_TEMPLATES[0]!;

    const compiled = compileCampaignEmail(campaign, template, {
      name: 'Elena <Admin> Rostova',
      email: 'elena@northstar.dev',
      attribs: { company: 'Northstar Labs' },
    });

    expect(compiled.html).toContain('Elena &lt;Admin&gt; Rostova');
    expect(compiled.html).toContain('elena@northstar.dev');
    expect(compiled.html).toContain(campaign.previewText);
    expect(compiled.html).toContain('Why Local-First Drafts Outlive Every Network Hiccup');
    expect(compiled.plainText).toContain('Hi Elena,');
    expect(compiled.byteLength).toBeGreaterThan(500);
  });

  it('exports ready HTML and valid RFC 5322 MIME multipart/alternative EML', () => {
    const campaign = STARTER_CAMPAIGNS[0]!;
    const compiled = compileCampaignEmail(campaign, STARTER_TEMPLATES[0]!);
    const readyHtml = buildReadyHtmlExport(compiled);
    expect(readyHtml).toContain('<!doctype html>');

    const eml = buildEmlExport(campaign, compiled, {
      toAddress: 'reader@example.com',
      date: new Date('2026-12-18T12:00:00.000Z'),
      boundary: 'test_boundary_42',
    });

    expect(eml).toContain('From: Signal & Craft Dispatch <dispatch@signalcraft.dev>');
    expect(eml).toContain('To: reader@example.com');
    expect(eml).toContain('MIME-Version: 1.0');
    expect(eml).toContain('Content-Type: multipart/alternative; boundary="test_boundary_42"');
    expect(eml).toContain('Content-Type: text/plain; charset="UTF-8"');
    expect(eml).toContain('Content-Type: text/html; charset="UTF-8"');
    expect(eml).toContain('--test_boundary_42--');
  });
});
