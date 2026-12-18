import {
  ArrowLeft,
  CheckCircle2,
  Code,
  Download,
  FileCode2,
  Mail,
  Monitor,
  Send,
  Smartphone,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { countCampaignRecipients } from '../listmonk/analytics';
import {
  buildEmlExport,
  buildReadyHtmlExport,
  compileCampaignEmail,
  slugifyFilename,
} from '../listmonk/emailCompiler';
import type {
  Campaign,
  CampaignFormat,
  CampaignStatus,
  EmailTemplate,
  Subscriber,
  SubscriberList,
  TestSendRecord,
} from '../listmonk/types';

interface CampaignComposerViewProps {
  readonly campaign: Campaign;
  readonly lists: readonly SubscriberList[];
  readonly subscribers: readonly Subscriber[];
  readonly templates: readonly EmailTemplate[];
  readonly testSendLog: readonly TestSendRecord[];
  readonly onBack: () => void;
  readonly onUpdateCampaign: (patch: Partial<Campaign>) => void;
  readonly onSimulateTestSend: (record: {
    recipientEmail: string;
    recipientName: string;
    subject: string;
    byteLength: number;
  }) => void;
  readonly onSimulateSendCampaign: () => void;
  readonly onOpenAiEditor: (initialTab?: 'draft' | 'subjects' | 'refine') => void;
}

function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export function CampaignComposerView({
  campaign,
  lists,
  subscribers,
  templates,
  testSendLog,
  onBack,
  onUpdateCampaign,
  onSimulateTestSend,
  onSimulateSendCampaign,
  onOpenAiEditor,
}: CampaignComposerViewProps) {
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [previewSubscriberId, setPreviewSubscriberId] = useState<string>(
    subscribers[0]?.id ?? '',
  );
  const [testModalOpen, setTestModalOpen] = useState(false);
  const [testEmail, setTestEmail] = useState<string>(
    subscribers[0]?.email ?? 'preview@signalcraft.dev',
  );
  const [testSentBanner, setTestSentBanner] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const selectedTemplate = useMemo(
    () =>
      templates.find((t) => t.id === campaign.templateId) ??
      templates.find((t) => t.isDefault) ??
      templates[0],
    [campaign.templateId, templates],
  );

  const previewSubscriber = useMemo(
    () => subscribers.find((s) => s.id === previewSubscriberId) ?? subscribers[0] ?? null,
    [previewSubscriberId, subscribers],
  );

  const compiled = useMemo(
    () => compileCampaignEmail(campaign, selectedTemplate, previewSubscriber),
    [campaign, previewSubscriber, selectedTemplate],
  );

  const targetRecipientCount = useMemo(
    () => countCampaignRecipients(campaign.listIds, subscribers),
    [campaign.listIds, subscribers],
  );

  const campaignTestHistory = useMemo(
    () => testSendLog.filter((entry) => entry.campaignId === campaign.id).slice(0, 5),
    [campaign.id, testSendLog],
  );

  const toggleTargetList = (listId: string) => {
    const exists = campaign.listIds.includes(listId);
    const nextIds = exists
      ? campaign.listIds.filter((id) => id !== listId)
      : [...campaign.listIds, listId];
    onUpdateCampaign({ listIds: nextIds });
  };

  const insertSnippet = (snippet: string) => {
    const el = textareaRef.current;
    if (!el) {
      onUpdateCampaign({ body: `${campaign.body}${snippet}` });
      return;
    }
    const start = el.selectionStart ?? campaign.body.length;
    const end = el.selectionEnd ?? campaign.body.length;
    const nextBody = `${campaign.body.slice(0, start)}${snippet}${campaign.body.slice(end)}`;
    onUpdateCampaign({ body: nextBody });
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + snippet.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const handleExportHtml = () => {
    const html = buildReadyHtmlExport(compiled);
    const filename = `${slugifyFilename(campaign.name, 'newsletter')}.html`;
    downloadTextFile(filename, html, 'text/html;charset=utf-8');
    setExportNotice(`Exported ${filename} (${(compiled.byteLength / 1024).toFixed(1)} KiB)`);
    setTimeout(() => setExportNotice(null), 3500);
  };

  const handleExportEml = () => {
    const eml = buildEmlExport(campaign, compiled, {
      toAddress: previewSubscriber?.email ?? 'subscriber@example.com',
    });
    const filename = `${slugifyFilename(campaign.name, 'newsletter')}.eml`;
    downloadTextFile(filename, eml, 'message/rfc822;charset=utf-8');
    setExportNotice(`Exported RFC 5322 ${filename}`);
    setTimeout(() => setExportNotice(null), 3500);
  };

  const handleRunTestSend = (e: React.FormEvent) => {
    e.preventDefault();
    const recipient = testEmail.trim();
    if (!recipient) return;
    const matchedSub = subscribers.find(
      (s) => s.email.toLowerCase() === recipient.toLowerCase(),
    );
    const simulated = compileCampaignEmail(
      campaign,
      selectedTemplate,
      matchedSub ?? {
        name: recipient.split('@')[0] || 'Test Reader',
        email: recipient,
        attribs: {},
      },
    );
    onSimulateTestSend({
      recipientEmail: recipient,
      recipientName: matchedSub?.name ?? (recipient.split('@')[0] || 'Test Reader'),
      subject: simulated.subject,
      byteLength: simulated.byteLength,
    });
    setTestSentBanner(
      `Simulated test delivery to ${recipient} — rendered "${simulated.subject}" (${(simulated.byteLength / 1024).toFixed(1)} KiB, MIME ready).`,
    );
  };

  const kbSize = compiled.byteLength / 1024;
  const nearGmailLimit = kbSize > 90;

  return (
    <div className="space-y-4" data-testid="view-composer">
      {/* Top Studio Toolbar */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <button
            type="button"
            onClick={onBack}
            className="lm-btn-secondary p-2 shrink-0"
            aria-label="Back to campaigns"
            data-testid="composer-back-btn"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <input
            type="text"
            aria-label="Campaign name"
            value={campaign.name}
            onChange={(e) => onUpdateCampaign({ name: e.target.value })}
            className="lm-input text-base font-semibold min-w-[200px] flex-1 max-w-md"
            placeholder="Campaign internal name"
            data-testid="composer-name-input"
          />
          <select
            aria-label="Campaign status"
            value={campaign.status}
            onChange={(e) =>
              onUpdateCampaign({
                status: e.target.value as CampaignStatus,
                ...(e.target.value === 'scheduled' && !campaign.scheduledAt
                  ? { scheduledAt: new Date(Date.now() + 86_400_000).toISOString().slice(0, 16) }
                  : {}),
              })
            }
            className="lm-input text-xs font-semibold"
            data-testid="composer-status-select"
          >
            <option value="draft">Draft</option>
            <option value="scheduled">Scheduled</option>
            <option value="sent">Sent</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="lm-btn-secondary px-3 py-1.5 inline-flex items-center gap-1.5 text-xs"
            onClick={() => onOpenAiEditor('draft')}
            data-testid="composer-open-ai-btn"
          >
            <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--lm-primary)' }} />
            AI Editor
          </button>
          <button
            type="button"
            className="lm-btn-secondary px-3 py-1.5 inline-flex items-center gap-1.5 text-xs"
            onClick={() => {
              setTestSentBanner(null);
              setTestModalOpen(true);
            }}
            data-testid="composer-test-send-btn"
          >
            <Mail className="w-3.5 h-3.5" />
            Test Send
          </button>
          <button
            type="button"
            className="lm-btn-secondary px-3 py-1.5 inline-flex items-center gap-1.5 text-xs"
            onClick={handleExportHtml}
            data-testid="composer-export-html-btn"
          >
            <FileCode2 className="w-3.5 h-3.5" />
            Export HTML
          </button>
          <button
            type="button"
            className="lm-btn-secondary px-3 py-1.5 inline-flex items-center gap-1.5 text-xs"
            onClick={handleExportEml}
            data-testid="composer-export-eml-btn"
          >
            <Download className="w-3.5 h-3.5" />
            Export EML
          </button>
          {campaign.status !== 'sent' && (
            <button
              type="button"
              className="lm-btn-primary px-3.5 py-1.5 inline-flex items-center gap-1.5 text-xs"
              onClick={onSimulateSendCampaign}
              data-testid="composer-send-campaign-btn"
            >
              <Send className="w-3.5 h-3.5" />
              Simulate Send
            </button>
          )}
        </div>
      </header>

      {exportNotice && (
        <div
          className="px-3.5 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-2"
          style={{ background: 'var(--lm-green-bg)', color: 'var(--lm-green)' }}
          role="status"
          data-testid="composer-export-notice"
        >
          <CheckCircle2 className="w-4 h-4" />
          {exportNotice}
        </div>
      )}

      {/* Campaign Envelope Metadata Card */}
      <section className="lm-card p-4 space-y-3.5">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <label className="lg:col-span-6 block space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium">Subject Line</span>
              <button
                type="button"
                onClick={() => onOpenAiEditor('subjects')}
                className="text-[11px] font-medium hover:underline cursor-pointer"
                style={{ color: 'var(--lm-primary)' }}
                data-testid="composer-optimize-subject-btn"
              >
                Optimize A/B subjects
              </button>
            </div>
            <input
              type="text"
              value={campaign.subject}
              onChange={(e) => onUpdateCampaign({ subject: e.target.value })}
              placeholder="Write a compelling email subject..."
              className="lm-input w-full"
              data-testid="composer-subject-input"
            />
          </label>

          <label className="lg:col-span-6 block space-y-1">
            <span className="text-xs font-medium">Inbox Preview Text (Preheader)</span>
            <input
              type="text"
              value={campaign.previewText}
              onChange={(e) => onUpdateCampaign({ previewText: e.target.value })}
              placeholder="Short summary shown next to the subject line in inboxes..."
              className="lm-input w-full"
              data-testid="composer-preview-text-input"
            />
          </label>

          <label className="lg:col-span-4 block space-y-1">
            <span className="text-xs font-medium">From Address</span>
            <input
              type="text"
              value={campaign.fromEmail}
              onChange={(e) => onUpdateCampaign({ fromEmail: e.target.value })}
              className="lm-input w-full text-xs"
              data-testid="composer-from-input"
            />
          </label>

          <label className="lg:col-span-4 block space-y-1">
            <span className="text-xs font-medium">Email Template</span>
            <select
              value={campaign.templateId}
              onChange={(e) => onUpdateCampaign({ templateId: e.target.value })}
              className="lm-input w-full text-xs"
              data-testid="composer-template-select"
            >
              {templates.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.name}
                  {tpl.isDefault ? ' (Default)' : ''}
                </option>
              ))}
            </select>
          </label>

          {campaign.status === 'scheduled' ? (
            <label className="lg:col-span-4 block space-y-1">
              <span className="text-xs font-medium">Scheduled Send Time</span>
              <input
                type="datetime-local"
                value={campaign.scheduledAt ?? ''}
                onChange={(e) => onUpdateCampaign({ scheduledAt: e.target.value })}
                className="lm-input w-full text-xs"
                data-testid="composer-scheduled-at-input"
              />
            </label>
          ) : (
            <div className="lg:col-span-4 flex flex-col justify-end">
              <div
                className="px-3 py-2 rounded-lg text-xs flex items-center justify-between tabular-nums"
                style={{ background: 'var(--lm-faint)', border: '1px solid var(--lm-border)' }}
              >
                <span style={{ color: 'var(--lm-fg-muted)' }}>Target Audience</span>
                <strong data-testid="composer-recipient-count">
                  {targetRecipientCount} active subscriber{targetRecipientCount === 1 ? '' : 's'}
                </strong>
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-xs font-medium" style={{ color: 'var(--lm-fg-muted)' }}>
            Target Lists:
          </span>
          {lists.map((list) => {
            const active = campaign.listIds.includes(list.id);
            return (
              <button
                key={list.id}
                type="button"
                onClick={() => toggleTargetList(list.id)}
                data-testid={`composer-list-chip-${list.id}`}
                className="px-2.5 py-1 rounded-full text-xs font-medium cursor-pointer transition-colors"
                style={{
                  background: active ? 'var(--lm-primary-soft)' : 'var(--lm-faint)',
                  color: active ? 'var(--lm-primary)' : 'var(--lm-fg-secondary)',
                  border: `1px solid ${active ? 'var(--lm-primary)' : 'var(--lm-border)'}`,
                }}
              >
                {active ? '✓ ' : '+ '}
                {list.name}
              </button>
            );
          })}
        </div>
      </section>

      {/* Split-Pane Composer + Sandboxed Live Preview */}
      <section className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-stretch">
        {/* Left: Markdown / HTML Editor */}
        <div className="lm-card flex flex-col overflow-hidden min-h-[540px]">
          <div
            className="px-3.5 py-2.5 border-b flex flex-wrap items-center justify-between gap-2"
            style={{ borderColor: 'var(--lm-border)', background: 'var(--lm-faint)' }}
          >
            <div className="flex items-center gap-1">
              {(['markdown', 'html'] as const).map((fmt: CampaignFormat) => {
                const active = campaign.format === fmt;
                return (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => onUpdateCampaign({ format: fmt })}
                    data-testid={`composer-format-${fmt}`}
                    className="px-2.5 py-1 rounded-md text-xs font-semibold uppercase tracking-wide cursor-pointer"
                    style={{
                      background: active ? 'var(--lm-card)' : 'transparent',
                      color: active ? 'var(--lm-primary)' : 'var(--lm-fg-muted)',
                      border: `1px solid ${active ? 'var(--lm-border-strong)' : 'transparent'}`,
                    }}
                  >
                    {fmt}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {campaign.format === 'markdown' ? (
                <>
                  <button
                    type="button"
                    className="lm-btn-secondary px-2 py-1 text-[11px]"
                    onClick={() => insertSnippet('\n## Section Heading\n')}
                  >
                    H2
                  </button>
                  <button
                    type="button"
                    className="lm-btn-secondary px-2 py-1 text-[11px]"
                    onClick={() => insertSnippet('**bold**')}
                  >
                    Bold
                  </button>
                  <button
                    type="button"
                    className="lm-btn-secondary px-2 py-1 text-[11px]"
                    onClick={() => insertSnippet('\n[[Read More]](https://listmonk.app)\n')}
                  >
                    CTA Button
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="lm-btn-secondary px-2 py-1 text-[11px] inline-flex items-center gap-1"
                  onClick={() =>
                    insertSnippet(
                      '\n<p><a href="https://listmonk.app" class="button">Read More</a></p>\n',
                    )
                  }
                >
                  <Code className="w-3 h-3" />
                  CTA Link
                </button>
              )}
              <button
                type="button"
                className="lm-btn-secondary px-2 py-1 text-[11px] font-mono"
                onClick={() => insertSnippet('{{ .Subscriber.FirstName }}')}
                title="Insert subscriber first name merge tag"
              >
                {'{{FirstName}}'}
              </button>
            </div>
          </div>

          <textarea
            ref={textareaRef}
            aria-label="Campaign body"
            value={campaign.body}
            onChange={(e) => onUpdateCampaign({ body: e.target.value })}
            placeholder={
              campaign.format === 'markdown'
                ? '# Write your newsletter issue in Markdown...'
                : '<h1>Write your HTML newsletter...</h1>'
            }
            className="flex-1 w-full p-4 font-mono text-[13px] leading-relaxed outline-none resize-none bg-transparent"
            style={{ color: 'var(--lm-fg)' }}
            data-testid="composer-body-textarea"
          />

          <div
            className="px-3.5 py-2 border-t flex items-center justify-between text-[11px]"
            style={{ borderColor: 'var(--lm-border)', color: 'var(--lm-fg-muted)' }}
          >
            <span>
              {campaign.body.trim().split(/\s+/).filter(Boolean).length} words · auto-saved locally
            </span>
            <button
              type="button"
              onClick={() => onOpenAiEditor('refine')}
              className="font-medium hover:underline cursor-pointer"
              style={{ color: 'var(--lm-primary)' }}
              data-testid="composer-refine-ai-link"
            >
              Refine tone with AI
            </button>
          </div>
        </div>

        {/* Right: Sandboxed Live Styled Email Preview */}
        <div className="lm-card flex flex-col overflow-hidden min-h-[540px]">
          <div
            className="px-3.5 py-2.5 border-b flex flex-wrap items-center justify-between gap-2"
            style={{ borderColor: 'var(--lm-border)', background: 'var(--lm-faint)' }}
          >
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold">Live Email Preview</span>
              <span
                className="text-[11px] px-1.5 py-0.5 rounded tabular-nums"
                style={{
                  background: nearGmailLimit ? 'var(--lm-amber-bg)' : 'var(--lm-muted)',
                  color: nearGmailLimit ? 'var(--lm-amber)' : 'var(--lm-fg-muted)',
                }}
              >
                {kbSize.toFixed(1)} KiB
              </span>
            </div>

            <div className="flex items-center gap-2">
              {subscribers.length > 0 && (
                <select
                  aria-label="Preview as subscriber"
                  value={previewSubscriber?.id ?? ''}
                  onChange={(e) => setPreviewSubscriberId(e.target.value)}
                  className="lm-input py-1 px-2 text-xs max-w-[175px]"
                  data-testid="composer-preview-subscriber-select"
                >
                  {subscribers.slice(0, 12).map((sub) => (
                    <option key={sub.id} value={sub.id}>
                      As: {sub.name}
                    </option>
                  ))}
                </select>
              )}

              <div
                className="inline-flex rounded-md p-0.5"
                style={{ background: 'var(--lm-muted)' }}
              >
                <button
                  type="button"
                  onClick={() => setViewport('desktop')}
                  className="p-1 rounded cursor-pointer"
                  style={{
                    background: viewport === 'desktop' ? 'var(--lm-card)' : 'transparent',
                    color: viewport === 'desktop' ? 'var(--lm-primary)' : 'var(--lm-fg-muted)',
                  }}
                  title="Desktop preview"
                  aria-label="Desktop preview"
                  data-testid="composer-viewport-desktop"
                >
                  <Monitor className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewport('mobile')}
                  className="p-1 rounded cursor-pointer"
                  style={{
                    background: viewport === 'mobile' ? 'var(--lm-card)' : 'transparent',
                    color: viewport === 'mobile' ? 'var(--lm-primary)' : 'var(--lm-fg-muted)',
                  }}
                  title="Mobile preview"
                  aria-label="Mobile preview"
                  data-testid="composer-viewport-mobile"
                >
                  <Smartphone className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Inbox Envelope Strip */}
          <div
            className="px-4 py-2.5 border-b text-xs space-y-0.5"
            style={{ borderColor: 'var(--lm-border)', background: 'var(--lm-card)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold truncate">{compiled.subject}</span>
              <span className="text-[11px] shrink-0" style={{ color: 'var(--lm-fg-muted)' }}>
                {campaign.fromEmail}
              </span>
            </div>
            {compiled.previewText && (
              <div className="truncate" style={{ color: 'var(--lm-fg-muted)' }}>
                {compiled.previewText}
              </div>
            )}
          </div>

          {/* Strict empty sandbox="" prevents any script execution or origin access */}
          <div
            className="flex-1 flex justify-center overflow-auto p-3"
            style={{ background: 'var(--lm-muted)' }}
          >
            <iframe
              title="Compiled newsletter email preview"
              sandbox=""
              srcDoc={compiled.html}
              className="border-0 rounded-lg shadow-sm bg-white transition-all duration-150"
              style={{
                width: viewport === 'mobile' ? '375px' : '100%',
                minHeight: '440px',
              }}
              data-testid="composer-preview-iframe"
            />
          </div>
        </div>
      </section>

      {/* Test Send Preview Simulation Modal */}
      {testModalOpen && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-black/45"
          role="dialog"
          aria-modal="true"
          aria-labelledby="test-send-title"
          data-testid="test-send-modal"
        >
          <div className="lm-card w-full max-w-lg p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <div>
                <h2 id="test-send-title" className="text-base font-semibold">
                  Test-Send Preview Simulation
                </h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--lm-fg-muted)' }}>
                  Verify recipient merge tags, compiled HTML payload size, and MIME structure
                  locally without contacting external SMTP servers.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTestModalOpen(false)}
                className="p-1 rounded hover:opacity-75 cursor-pointer"
                aria-label="Close test send modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleRunTestSend} className="space-y-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium">Test Recipient Email</span>
                <input
                  type="email"
                  required
                  value={testEmail}
                  onChange={(e) => setTestEmail(e.target.value)}
                  placeholder="elena.rostova@northstar.dev"
                  className="lm-input w-full"
                  data-testid="test-send-email-input"
                />
              </label>

              {testSentBanner && (
                <div
                  className="p-3 rounded-lg text-xs flex items-start gap-2"
                  style={{ background: 'var(--lm-green-bg)', color: 'var(--lm-green)' }}
                  data-testid="test-send-confirmation"
                >
                  <UserCheck className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{testSentBanner}</span>
                </div>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setTestModalOpen(false)}
                  className="lm-btn-secondary px-3.5 py-2"
                >
                  Close
                </button>
                <button
                  type="submit"
                  className="lm-btn-primary px-4 py-2 inline-flex items-center gap-1.5"
                  data-testid="test-send-submit-btn"
                >
                  <Send className="w-3.5 h-3.5" />
                  Run Simulated Test Send
                </button>
              </div>
            </form>

            {campaignTestHistory.length > 0 && (
              <div
                className="pt-3 border-t space-y-2"
                style={{ borderColor: 'var(--lm-border)' }}
              >
                <h3 className="text-xs font-semibold" style={{ color: 'var(--lm-fg-muted)' }}>
                  Recent Local Test Sends
                </h3>
                <ul className="space-y-1.5 text-xs">
                  {campaignTestHistory.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md"
                      style={{ background: 'var(--lm-faint)' }}
                    >
                      <span className="truncate font-mono">{item.recipientEmail}</span>
                      <span className="tabular-nums shrink-0" style={{ color: 'var(--lm-fg-muted)' }}>
                        {(item.byteLength / 1024).toFixed(1)} KiB
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
