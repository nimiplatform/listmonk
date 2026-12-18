import { Check, Copy, Plus, Star, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { compileCampaignEmail } from '../listmonk/emailCompiler';
import type { EmailTemplate } from '../listmonk/types';

interface TemplatesViewProps {
  readonly templates: readonly EmailTemplate[];
  readonly onCreateTemplate: (input: {
    name: string;
    description: string;
    html: string;
  }) => string;
  readonly onUpdateTemplate: (
    templateId: string,
    patch: { name?: string; description?: string; html?: string },
  ) => void;
  readonly onSetDefaultTemplate: (templateId: string) => void;
  readonly onDeleteTemplate: (templateId: string) => void;
}

const SAMPLE_PREVIEW_MARKDOWN = `# Previewing Template Layout

Hi {{ .Subscriber.FirstName }},

This sample paragraph verifies typography, line height, link contrast, and CTA button rendering across your selected **listmonk** HTML template.

- Crisp hierarchy with clean margins
- Safe sandboxed live preview isolation
- Variable merge tags such as \`{{ .Subscriber.Email }}\`

[[Read documentation]](https://listmonk.app/docs)`;

const TEMPLATE_VARIABLES = [
  '{{ template "content" . }}',
  '{{ .Campaign.Subject }}',
  '{{ .Subscriber.Name }}',
  '{{ .Subscriber.FirstName }}',
  '{{ .Subscriber.Email }}',
  '{{ UnsubscribeURL }}',
  '{{ MessageURL }}',
];

export function TemplatesView({
  templates,
  onCreateTemplate,
  onUpdateTemplate,
  onSetDefaultTemplate,
  onDeleteTemplate,
}: TemplatesViewProps) {
  const [selectedId, setSelectedId] = useState<string>(templates[0]?.id ?? '');
  const [copiedVar, setCopiedVar] = useState<string | null>(null);

  const activeTemplate =
    templates.find((tpl) => tpl.id === selectedId) ?? templates[0] ?? null;

  const compiledPreview = useMemo(() => {
    if (!activeTemplate) return null;
    return compileCampaignEmail(
      {
        name: 'Template Preview',
        subject: 'Sample Issue: Verifying Template Typography & Layout',
        previewText: 'Live template preview in listmonk Newsletter Studio.',
        format: 'markdown',
        body: SAMPLE_PREVIEW_MARKDOWN,
      },
      activeTemplate,
    );
  }, [activeTemplate]);

  const handleCreateNew = () => {
    const newId = onCreateTemplate({
      name: `Custom Template ${templates.length + 1}`,
      description: 'Reusable minimalist newsletter wrapper.',
      html:
        activeTemplate?.html ??
        `<!doctype html><html><body style="margin:0;padding:24px;background:#f4f4f5;font-family:sans-serif;"><div style="max-width:560px;margin:0 auto;background:#fff;padding:32px;border-radius:8px;">{{ template "content" . }}</div></body></html>`,
    });
    setSelectedId(newId);
  };

  const handleCopyVariable = (token: string) => {
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(token).catch(() => undefined);
    }
    setCopiedVar(token);
    setTimeout(() => setCopiedVar(null), 1200);
  };

  return (
    <div className="space-y-5" data-testid="view-templates">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Email Templates</h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--lm-fg-muted)' }}>
            Manage reusable HTML wrappers with listmonk merge variables and live sandboxed preview
          </p>
        </div>
        <button
          type="button"
          className="lm-btn-primary px-3.5 py-2 inline-flex items-center gap-1.5"
          onClick={handleCreateNew}
          data-testid="templates-new-btn"
        >
          <Plus className="w-4 h-4" />
          New Template
        </button>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Template list */}
        <aside className="lg:col-span-4 space-y-2">
          {templates.map((tpl) => {
            const selected = activeTemplate?.id === tpl.id;
            return (
              <div
                key={tpl.id}
                className="lm-card p-3.5 transition-colors cursor-pointer"
                style={{
                  borderColor: selected ? 'var(--lm-primary)' : 'var(--lm-border)',
                  background: selected ? 'var(--lm-primary-soft)' : 'var(--lm-card)',
                }}
                onClick={() => setSelectedId(tpl.id)}
                data-testid={`template-item-${tpl.id}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold text-sm flex items-center gap-1.5">
                      {tpl.name}
                      {tpl.isDefault && (
                        <span
                          className="lm-badge text-[10px]"
                          style={{
                            background: 'var(--lm-green-bg)',
                            color: 'var(--lm-green)',
                          }}
                        >
                          Default
                        </span>
                      )}
                    </div>
                    <p
                      className="text-xs mt-1 leading-relaxed"
                      style={{ color: 'var(--lm-fg-muted)' }}
                    >
                      {tpl.description}
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-end gap-1.5 mt-3">
                  {!tpl.isDefault && (
                    <button
                      type="button"
                      className="lm-btn-secondary px-2 py-1 text-xs inline-flex items-center gap-1"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSetDefaultTemplate(tpl.id);
                      }}
                      data-testid={`template-set-default-${tpl.id}`}
                    >
                      <Star className="w-3 h-3" />
                      Set Default
                    </button>
                  )}
                  {templates.length > 1 && (
                    <button
                      type="button"
                      className="lm-btn-secondary p-1"
                      style={{ color: 'var(--lm-red)' }}
                      title="Delete template"
                      aria-label={`Delete ${tpl.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteTemplate(tpl.id);
                      }}
                      data-testid={`template-delete-${tpl.id}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </aside>

        {/* Template editor + live preview */}
        {activeTemplate && (
          <section className="lg:col-span-8 space-y-4">
            <div className="lm-card p-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-medium">Template Name</span>
                  <input
                    type="text"
                    value={activeTemplate.name}
                    onChange={(e) =>
                      onUpdateTemplate(activeTemplate.id, { name: e.target.value })
                    }
                    className="lm-input w-full"
                    data-testid="template-name-input"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium">Description</span>
                  <input
                    type="text"
                    value={activeTemplate.description}
                    onChange={(e) =>
                      onUpdateTemplate(activeTemplate.id, {
                        description: e.target.value,
                      })
                    }
                    className="lm-input w-full"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-medium" style={{ color: 'var(--lm-fg-muted)' }}>
                  Variables:
                </span>
                {TEMPLATE_VARIABLES.map((token) => (
                  <button
                    key={token}
                    type="button"
                    onClick={() => handleCopyVariable(token)}
                    className="text-[11px] font-mono px-2 py-0.5 rounded inline-flex items-center gap-1 cursor-pointer"
                    style={{
                      background: 'var(--lm-muted)',
                      color: 'var(--lm-fg-secondary)',
                    }}
                    title="Click to copy template variable"
                  >
                    {token}
                    {copiedVar === token ? (
                      <Check className="w-3 h-3" style={{ color: 'var(--lm-green)' }} />
                    ) : (
                      <Copy className="w-2.5 h-2.5 opacity-60" />
                    )}
                  </button>
                ))}
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-medium">
                  HTML Template Source (must include{' '}
                  <code>{'{{ template "content" . }}'}</code>)
                </span>
                <textarea
                  rows={10}
                  value={activeTemplate.html}
                  onChange={(e) =>
                    onUpdateTemplate(activeTemplate.id, { html: e.target.value })
                  }
                  className="lm-input w-full font-mono text-xs leading-relaxed resize-y"
                  data-testid="template-html-textarea"
                />
              </label>
            </div>

            <div className="lm-card overflow-hidden">
              <div
                className="px-4 py-2.5 border-b flex items-center justify-between text-xs"
                style={{ borderColor: 'var(--lm-border)', background: 'var(--lm-faint)' }}
              >
                <span className="font-semibold">Live Template Preview (Sandboxed)</span>
                <span className="tabular-nums" style={{ color: 'var(--lm-fg-muted)' }}>
                  {compiledPreview ? `${(compiledPreview.byteLength / 1024).toFixed(1)} KiB` : ''}
                </span>
              </div>
              <iframe
                title={`Preview ${activeTemplate.name}`}
                sandbox=""
                srcDoc={compiledPreview?.html ?? ''}
                className="w-full h-[360px] border-0 bg-white"
                data-testid="template-preview-iframe"
              />
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
