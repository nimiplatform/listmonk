import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../App';
import { LISTMONK_STORAGE_KEY } from '../../listmonk/storage';
import { setRequireRuntimeOverride } from '../runtime';

describe('listmonk Nimi App studio end-to-end flows', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.body.innerHTML = '';
    const shell = document.createElement('nimi-shell');
    shell.setAttribute('app-id', 'io.github.nimiplatform.listmonk');
    document.body.appendChild(shell);
  });

  afterEach(() => {
    setRequireRuntimeOverride(null);
    window.localStorage.clear();
  });

  it('opens offline in guest-preview with KPIs, 4 starter campaigns, and zero intrusive Nimi chrome', () => {
    render(<App />);

    expect(screen.getByTestId('view-dashboard')).toBeInTheDocument();
    expect(screen.getByTestId('kpi-subscribers')).toHaveTextContent('18');
    expect(screen.getByTestId('kpi-lists')).toHaveTextContent('3');
    expect(screen.getByTestId('kpi-campaigns')).toHaveTextContent('2');
    expect(screen.getByTestId('dashboard-recent-campaigns')).toHaveTextContent(
      'Issue #48 — Local-First Sync Architecture',
    );

    // Zero <nimi-model-pill> outside the on-demand AI drawer
    expect(document.querySelector('nimi-model-pill')).toBeNull();
  });

  it('supports Subscriber List CRUD and CSV Subscriber import', () => {
    render(<App />);

    // Create a new list
    fireEvent.click(screen.getByTestId('nav-lists'));
    expect(screen.getByTestId('view-lists')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('lists-new-btn'));
    fireEvent.change(screen.getByTestId('list-form-name'), {
      target: { value: 'Security Advisories' },
    });
    fireEvent.change(screen.getByTestId('list-form-type'), {
      target: { value: 'private' },
    });
    fireEvent.change(screen.getByTestId('list-form-optin'), {
      target: { value: 'double' },
    });
    fireEvent.click(screen.getByTestId('list-form-submit'));
    expect(screen.getByText('Security Advisories')).toBeInTheDocument();

    // Navigate to Subscribers and run CSV import
    fireEvent.click(screen.getByTestId('nav-subscribers'));
    expect(screen.getByTestId('view-subscribers')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('subscribers-import-csv-btn'));
    expect(screen.getByTestId('csv-import-modal')).toBeInTheDocument();

    fireEvent.change(screen.getByTestId('csv-import-textarea'), {
      target: {
        value:
          'email,name,status,attribs\nsam.importer@example.dev,Sam Importer,subscribed,"{""role"":""Founder""}"',
      },
    });
    fireEvent.click(screen.getByTestId('csv-import-run-btn'));
    expect(screen.getByTestId('csv-import-result')).toHaveTextContent('1 added');
    expect(screen.getByText('sam.importer@example.dev')).toBeInTheDocument();
  });

  it('edits a campaign in split-pane studio with sandboxed preview, test-send simulation, and HTML/EML export', () => {
    const createObjUrl = vi.fn().mockReturnValue('blob:mock-download');
    const revokeObjUrl = vi.fn();
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});
    Object.defineProperty(URL, 'createObjectURL', {
      value: createObjUrl,
      writable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      value: revokeObjUrl,
      writable: true,
    });

    render(<App />);

    fireEvent.click(screen.getByTestId('dashboard-campaign-row-cmp_issue_48_draft'));
    expect(screen.getByTestId('view-composer')).toBeInTheDocument();

    const subjectInput = screen.getByTestId('composer-subject-input');
    fireEvent.change(subjectInput, {
      target: { value: 'Issue #48: Updated Subject Line' },
    });

    const iframe = screen.getByTestId('composer-preview-iframe');
    expect(iframe.getAttribute('sandbox')).toBe('');
    expect(iframe.getAttribute('srcdoc')).toContain('Issue #48: Updated Subject Line');

    // Test-send preview simulation
    fireEvent.click(screen.getByTestId('composer-test-send-btn'));
    expect(screen.getByTestId('test-send-modal')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('test-send-submit-btn'));
    expect(screen.getByTestId('test-send-confirmation')).toHaveTextContent(
      'Simulated test delivery',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    // Export HTML and Export EML
    fireEvent.click(screen.getByTestId('composer-export-html-btn'));
    expect(screen.getByTestId('composer-export-notice')).toHaveTextContent('.html');
    fireEvent.click(screen.getByTestId('composer-export-eml-btn'));
    expect(screen.getByTestId('composer-export-notice')).toHaveTextContent('.eml');
    expect(createObjUrl).toHaveBeenCalledTimes(2);
    expect(anchorClickSpy).toHaveBeenCalledTimes(2);
    anchorClickSpy.mockRestore();
  });

  it('drafts a full Markdown newsletter issue from bullet outline and inserts with 1 click', async () => {
    const controller = new AbortController();
    const draftPayload = JSON.stringify({
      subject: 'Issue #49: Portable HTML & EML Pipelines',
      previewText: 'Keep your archive portable and vendor-independent.',
      markdownBody:
        '# Portable HTML & EML Pipelines\n\nHi {{ .Subscriber.FirstName }},\n\nExport every edition cleanly.',
    });

    setRequireRuntimeOverride(
      vi.fn().mockResolvedValue({
        ok: true,
        scope: {
          signal: controller.signal,
          client: {
            ai: {
              text: {
                streamTurn: vi.fn().mockResolvedValue({
                  cancel: vi.fn().mockResolvedValue(undefined),
                  async *[Symbol.asyncIterator]() {
                    yield { type: 'delta', text: draftPayload };
                    yield { type: 'completed' };
                  },
                }),
              },
            },
          },
        },
      }),
    );

    render(<App />);
    fireEvent.click(screen.getByTestId('dashboard-campaign-row-cmp_issue_48_draft'));
    fireEvent.click(screen.getByTestId('composer-open-ai-btn'));
    fireEvent.click(screen.getByTestId('ai-generate-draft-btn'));

    await screen.findByTestId('ai-draft-result');
    fireEvent.click(screen.getByTestId('ai-insert-draft-btn'));

    expect(screen.getByTestId('composer-subject-input')).toHaveValue(
      'Issue #49: Portable HTML & EML Pipelines',
    );
    expect(screen.getByTestId('composer-body-textarea')).toHaveValue(
      '# Portable HTML & EML Pipelines\n\nHi {{ .Subscriber.FirstName }},\n\nExport every edition cleanly.',
    );
  });

  it('supports Templates library creation and sandboxed preview', () => {
    render(<App />);
    fireEvent.click(screen.getByTestId('nav-templates'));
    expect(screen.getByTestId('view-templates')).toBeInTheDocument();

    const iframe = screen.getByTestId('template-preview-iframe');
    expect(iframe.getAttribute('sandbox')).toBe('');

    fireEvent.click(screen.getByTestId('templates-new-btn'));
    expect(screen.getByTestId('template-name-input')).toHaveValue('Custom Template 4');
  });

  it('mounts <nimi-model-pill slot-id="editor"> only inside AI drawer and applies AI subject & draft with 1 click', async () => {
    const controller = new AbortController();
    const subjectPayload = JSON.stringify({
      variants: [
        {
          subject: 'Zero-Latency Local Newsletters',
          previewText: 'Keep drafting even when your Wi-Fi drops.',
          angle: 'Direct Value',
          rationale: 'Highlights key benefit.',
        },
        {
          subject: 'Why Your Email Editor Freezes',
          previewText: 'Three local-first fixes.',
          angle: 'Curiosity',
          rationale: 'Hooks pain point.',
        },
        {
          subject: 'Cut Email Payload by 60%',
          previewText: 'No more Gmail clipping.',
          angle: 'Specificity',
          rationale: 'Concrete metric.',
        },
        {
          subject: 'Still Drafting in Cloud Tabs?',
          previewText: 'Try local-first Markdown + EML.',
          angle: 'Question',
          rationale: 'Direct reader prompt.',
        },
        {
          subject: 'Dispatch #48: Calm Publishing',
          previewText: 'Inside our minimalist studio.',
          angle: 'Editorial',
          rationale: 'Brand-aligned tone.',
        },
      ],
    });

    setRequireRuntimeOverride(
      vi.fn().mockResolvedValue({
        ok: true,
        scope: {
          signal: controller.signal,
          client: {
            ai: {
              text: {
                streamTurn: vi.fn().mockResolvedValue({
                  cancel: vi.fn().mockResolvedValue(undefined),
                  async *[Symbol.asyncIterator]() {
                    yield { type: 'delta', text: subjectPayload };
                    yield { type: 'completed' };
                  },
                }),
              },
            },
          },
        },
      }),
    );

    render(<App />);
    fireEvent.click(screen.getByTestId('dashboard-campaign-row-cmp_issue_48_draft'));

    // Pill absent before opening drawer
    expect(document.querySelector('nimi-model-pill')).toBeNull();

    // Open AI drawer directly on A/B subjects tab
    fireEvent.click(screen.getByTestId('composer-optimize-subject-btn'));
    const drawer = screen.getByTestId('ai-editor-drawer');
    expect(drawer).toBeInTheDocument();

    const pill = within(drawer).getByTestId('ai-model-pill');
    expect(pill.tagName.toLowerCase()).toBe('nimi-model-pill');
    expect(pill.getAttribute('slot-id')).toBe('editor');

    fireEvent.click(screen.getByTestId('ai-generate-subjects-btn'));

    await screen.findByTestId('ai-subject-variant-4');
    fireEvent.click(screen.getByTestId('ai-apply-subject-0'));

    expect(screen.getByTestId('composer-subject-input')).toHaveValue(
      'Zero-Latency Local Newsletters',
    );
    expect(screen.getByTestId('composer-preview-text-input')).toHaveValue(
      'Keep drafting even when your Wi-Fi drops.',
    );
  });

  it('never clears local campaigns or subscribers on transient nimi:scope-change({ scope: null, retained: true })', () => {
    render(<App />);

    // Open draft and make an unsent local edit
    fireEvent.click(screen.getByTestId('dashboard-campaign-row-cmp_issue_48_draft'));
    fireEvent.change(screen.getByTestId('composer-subject-input'), {
      target: { value: 'Unsent Draft Protected Across Disconnect' },
    });

    const shell = document.querySelector('nimi-shell')!;
    act(() => {
      shell.dispatchEvent(
        new CustomEvent('nimi:scope-change', {
          detail: { scope: null, retained: true, reason: 'transient-disconnect' },
        }),
      );
    });

    // Draft and persisted localStorage data remain intact
    expect(screen.getByTestId('composer-subject-input')).toHaveValue(
      'Unsent Draft Protected Across Disconnect',
    );
    const persisted = JSON.parse(
      window.localStorage.getItem(LISTMONK_STORAGE_KEY) || '{}',
    ) as { campaigns?: { subject: string }[]; subscribers?: unknown[] };
    expect(
      persisted.campaigns?.some(
        (c) => c.subject === 'Unsent Draft Protected Across Disconnect',
      ),
    ).toBe(true);
    expect(persisted.subscribers).toHaveLength(18);
  });
});
