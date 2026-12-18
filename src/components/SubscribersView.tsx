import {
  CheckCircle2,
  Download,
  Edit3,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  exportSubscribersToCsv,
  importSubscribersFromCsv,
  isValidEmail,
  type ImportSubscribersResult,
} from '../listmonk/csv';
import type {
  Subscriber,
  SubscriberList,
  SubscriberStatus,
} from '../listmonk/types';

interface SubscribersViewProps {
  readonly subscribers: readonly Subscriber[];
  readonly lists: readonly SubscriberList[];
  readonly openImportOnMount?: boolean;
  readonly onConsumeOpenImport?: () => void;
  readonly onCreateSubscriber: (input: {
    email: string;
    name: string;
    status: SubscriberStatus;
    listIds: string[];
    attribs: Record<string, unknown>;
  }) => void;
  readonly onUpdateSubscriber: (
    subscriberId: string,
    input: {
      email: string;
      name: string;
      status: SubscriberStatus;
      listIds: string[];
      attribs: Record<string, unknown>;
    },
  ) => void;
  readonly onDeleteSubscriber: (subscriberId: string) => void;
  readonly onReplaceSubscribers: (nextSubscribers: readonly Subscriber[]) => void;
}

function statusPill(status: SubscriberStatus): {
  bg: string;
  color: string;
  label: string;
} {
  if (status === 'subscribed') {
    return { bg: 'var(--lm-green-bg)', color: 'var(--lm-green)', label: 'Subscribed' };
  }
  if (status === 'bounced') {
    return { bg: 'var(--lm-red-bg)', color: 'var(--lm-red)', label: 'Bounced' };
  }
  return { bg: 'var(--lm-muted)', color: 'var(--lm-fg-muted)', label: 'Unsubscribed' };
}

function triggerDownload(filename: string, content: string, mimeType: string): void {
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

export function SubscribersView({
  subscribers,
  lists,
  openImportOnMount = false,
  onConsumeOpenImport,
  onCreateSubscriber,
  onUpdateSubscriber,
  onDeleteSubscriber,
  onReplaceSubscribers,
}: SubscribersViewProps) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | SubscriberStatus>('all');
  const [listFilter, setListFilter] = useState<string>('all');

  // Add / Edit modal
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingSub, setEditingSub] = useState<Subscriber | null>(null);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [status, setStatus] = useState<SubscriberStatus>('subscribed');
  const [selectedListIds, setSelectedListIds] = useState<string[]>([]);
  const [attribsText, setAttribsText] = useState('{}');
  const [formError, setFormError] = useState<string | null>(null);

  // CSV import modal
  const [importOpen, setImportOpen] = useState(false);
  const [csvText, setCsvText] = useState(
    'email,name,status,attribs\nava.patel@example.dev,Ava Patel,subscribed,"{""role"":""Staff Engineer"",""plan"":""pro""}"\nleo.muller@example.de,Leo Muller,subscribed,"{""region"":""EU-Central""}"',
  );
  const [importListIds, setImportListIds] = useState<string[]>(() =>
    lists[0] ? [lists[0].id] : [],
  );
  const [duplicateMode, setDuplicateMode] = useState<'skip' | 'update'>('skip');
  const [importResult, setImportResult] = useState<ImportSubscribersResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (openImportOnMount) {
      setImportOpen(true);
      setImportResult(null);
      onConsumeOpenImport?.();
    }
  }, [openImportOnMount, onConsumeOpenImport]);

  const listNameById = useMemo(
    () => new Map(lists.map((list) => [list.id, list.name])),
    [lists],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return subscribers.filter((sub) => {
      if (statusFilter !== 'all' && sub.status !== statusFilter) return false;
      if (listFilter !== 'all' && !sub.listIds.includes(listFilter)) return false;
      if (!q) return true;
      return (
        sub.email.toLowerCase().includes(q) ||
        sub.name.toLowerCase().includes(q) ||
        JSON.stringify(sub.attribs).toLowerCase().includes(q)
      );
    });
  }, [listFilter, query, statusFilter, subscribers]);

  const openAddModal = () => {
    setEditingSub(null);
    setEmail('');
    setName('');
    setStatus('subscribed');
    setSelectedListIds(lists[0] ? [lists[0].id] : []);
    setAttribsText('{\n  "role": "",\n  "plan": "free"\n}');
    setFormError(null);
    setEditorOpen(true);
  };

  const openEditModal = (sub: Subscriber) => {
    setEditingSub(sub);
    setEmail(sub.email);
    setName(sub.name);
    setStatus(sub.status);
    setSelectedListIds([...sub.listIds]);
    setAttribsText(JSON.stringify(sub.attribs ?? {}, null, 2));
    setFormError(null);
    setEditorOpen(true);
  };

  const toggleSelectedList = (
    listId: string,
    setter: React.Dispatch<React.SetStateAction<string[]>>,
  ) => {
    setter((prev) =>
      prev.includes(listId) ? prev.filter((id) => id !== listId) : [...prev, listId],
    );
  };

  const handleSaveSubscriber = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!isValidEmail(cleanEmail)) {
      setFormError('Enter a valid email address.');
      return;
    }

    let parsedAttribs: Record<string, unknown> = {};
    if (attribsText.trim()) {
      try {
        const val = JSON.parse(attribsText) as unknown;
        if (!val || typeof val !== 'object' || Array.isArray(val)) {
          setFormError('Custom attributes must be a JSON object (e.g. {"role": "Engineer"}).');
          return;
        }
        parsedAttribs = val as Record<string, unknown>;
      } catch {
        setFormError('Custom attributes contains invalid JSON syntax.');
        return;
      }
    }

    const payload = {
      email: cleanEmail,
      name: name.trim() || cleanEmail.split('@')[0] || 'Subscriber',
      status,
      listIds: selectedListIds,
      attribs: parsedAttribs,
    };

    if (editingSub) {
      onUpdateSubscriber(editingSub.id, payload);
    } else {
      onCreateSubscriber(payload);
    }
    setEditorOpen(false);
  };

  const handleRunImport = () => {
    const result = importSubscribersFromCsv(subscribers, csvText, {
      targetListIds: importListIds,
      duplicateMode,
    });
    setImportResult(result);
    if (result.addedCount > 0 || result.updatedCount > 0) {
      onReplaceSubscribers(result.nextSubscribers);
    }
  };

  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCsvText(reader.result);
        setImportResult(null);
      }
    };
    reader.readAsText(file);
  };

  const handleExportCsv = () => {
    const csv = exportSubscribersToCsv(filtered, lists);
    triggerDownload(
      `listmonk-subscribers-${new Date().toISOString().slice(0, 10)}.csv`,
      csv,
      'text/csv;charset=utf-8',
    );
  };

  return (
    <div className="space-y-5" data-testid="view-subscribers">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Subscribers</h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--lm-fg-muted)' }}>
            Manage contacts, status, list memberships, custom JSON attributes, and CSV sync
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="lm-btn-secondary px-3 py-2 inline-flex items-center gap-1.5"
            onClick={() => {
              setImportResult(null);
              setImportOpen(true);
            }}
            data-testid="subscribers-import-csv-btn"
          >
            <Upload className="w-4 h-4" />
            Import CSV
          </button>
          <button
            type="button"
            className="lm-btn-secondary px-3 py-2 inline-flex items-center gap-1.5"
            onClick={handleExportCsv}
            data-testid="subscribers-export-csv-btn"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
          <button
            type="button"
            className="lm-btn-primary px-3.5 py-2 inline-flex items-center gap-1.5"
            onClick={openAddModal}
            data-testid="subscribers-add-btn"
          >
            <Plus className="w-4 h-4" />
            Add Subscriber
          </button>
        </div>
      </header>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search
            className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: 'var(--lm-fg-muted)' }}
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search email, name, or JSON attributes..."
            className="lm-input w-full pl-8"
            data-testid="subscribers-search-input"
          />
        </div>

        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | SubscriberStatus)}
          className="lm-input"
          data-testid="subscribers-status-filter"
        >
          <option value="all">All statuses ({subscribers.length})</option>
          <option value="subscribed">
            Subscribed ({subscribers.filter((s) => s.status === 'subscribed').length})
          </option>
          <option value="unsubscribed">
            Unsubscribed ({subscribers.filter((s) => s.status === 'unsubscribed').length})
          </option>
          <option value="bounced">
            Bounced ({subscribers.filter((s) => s.status === 'bounced').length})
          </option>
        </select>

        <select
          aria-label="Filter by list"
          value={listFilter}
          onChange={(e) => setListFilter(e.target.value)}
          className="lm-input"
          data-testid="subscribers-list-filter"
        >
          <option value="all">All lists</option>
          {lists.map((list) => (
            <option key={list.id} value={list.id}>
              {list.name}
            </option>
          ))}
        </select>
      </div>

      {/* Table */}
      <section className="lm-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr
                className="text-xs uppercase tracking-wider border-b"
                style={{
                  color: 'var(--lm-fg-muted)',
                  borderColor: 'var(--lm-border)',
                  background: 'var(--lm-faint)',
                }}
              >
                <th className="py-2.5 px-4 font-medium">Subscriber</th>
                <th className="py-2.5 px-3 font-medium">Status</th>
                <th className="py-2.5 px-3 font-medium">Lists</th>
                <th className="py-2.5 px-3 font-medium">Custom Attributes (JSON)</th>
                <th className="py-2.5 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="py-10 text-center text-sm"
                    style={{ color: 'var(--lm-fg-muted)' }}
                  >
                    No subscribers match your filters.
                  </td>
                </tr>
              ) : (
                filtered.map((sub) => {
                  const pill = statusPill(sub.status);
                  const attribEntries = Object.entries(sub.attribs ?? {});
                  return (
                    <tr
                      key={sub.id}
                      className="border-b last:border-b-0"
                      style={{ borderColor: 'var(--lm-border)' }}
                      data-testid={`subscriber-row-${sub.id}`}
                    >
                      <td className="py-3 px-4">
                        <div className="font-medium">{sub.name}</div>
                        <div
                          className="text-xs font-mono mt-0.5"
                          style={{ color: 'var(--lm-fg-muted)' }}
                        >
                          {sub.email}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className="lm-badge"
                          style={{ background: pill.bg, color: pill.color }}
                        >
                          {pill.label}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex flex-wrap gap-1">
                          {sub.listIds.length === 0 ? (
                            <span className="text-xs" style={{ color: 'var(--lm-fg-muted)' }}>
                              No lists
                            </span>
                          ) : (
                            sub.listIds.map((listId) => (
                              <span
                                key={listId}
                                className="text-xs px-2 py-0.5 rounded-md"
                                style={{
                                  background: 'var(--lm-muted)',
                                  color: 'var(--lm-fg-secondary)',
                                }}
                              >
                                {listNameById.get(listId) ?? listId}
                              </span>
                            ))
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 max-w-xs">
                        {attribEntries.length === 0 ? (
                          <span className="text-xs font-mono" style={{ color: 'var(--lm-fg-muted)' }}>
                            {'{}'}
                          </span>
                        ) : (
                          <code
                            className="text-[11px] font-mono block truncate px-2 py-1 rounded"
                            style={{
                              background: 'var(--lm-faint)',
                              color: 'var(--lm-fg-secondary)',
                            }}
                            title={JSON.stringify(sub.attribs)}
                          >
                            {JSON.stringify(sub.attribs)}
                          </code>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(sub)}
                            className="lm-btn-secondary p-1.5"
                            title="Edit subscriber"
                            aria-label={`Edit ${sub.email}`}
                            data-testid={`subscriber-edit-btn-${sub.id}`}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteSubscriber(sub.id)}
                            className="lm-btn-secondary p-1.5"
                            title="Delete subscriber"
                            aria-label={`Delete ${sub.email}`}
                            style={{ color: 'var(--lm-red)' }}
                            data-testid={`subscriber-delete-btn-${sub.id}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Add/Edit Subscriber Modal */}
      {editorOpen && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-black/45"
          role="dialog"
          aria-modal="true"
          aria-labelledby="subscriber-modal-title"
          data-testid="subscriber-modal"
        >
          <div className="lm-card w-full max-w-lg p-5 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 id="subscriber-modal-title" className="text-base font-semibold">
                {editingSub ? 'Edit Subscriber' : 'Add Subscriber'}
              </h2>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="p-1 rounded hover:opacity-75 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div
                className="p-2.5 rounded-lg text-xs font-medium"
                style={{ background: 'var(--lm-red-bg)', color: 'var(--lm-red)' }}
                role="alert"
              >
                {formError}
              </div>
            )}

            <form onSubmit={handleSaveSubscriber} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-medium">Email</span>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="reader@company.com"
                    className="lm-input w-full"
                    data-testid="subscriber-form-email"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium">Name</span>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Full name"
                    className="lm-input w-full"
                    data-testid="subscriber-form-name"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-medium">Subscription Status</span>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as SubscriberStatus)}
                  className="lm-input w-full"
                  data-testid="subscriber-form-status"
                >
                  <option value="subscribed">Subscribed</option>
                  <option value="unsubscribed">Unsubscribed</option>
                  <option value="bounced">Bounced</option>
                </select>
              </label>

              <fieldset className="space-y-1.5">
                <legend className="text-xs font-medium">Lists</legend>
                <div className="flex flex-wrap gap-2">
                  {lists.map((list) => {
                    const checked = selectedListIds.includes(list.id);
                    return (
                      <label
                        key={list.id}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs cursor-pointer"
                        style={{
                          background: checked ? 'var(--lm-primary-soft)' : 'var(--lm-faint)',
                          border: `1px solid ${checked ? 'var(--lm-primary)' : 'var(--lm-border)'}`,
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSelectedList(list.id, setSelectedListIds)}
                        />
                        {list.name}
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              <label className="block space-y-1">
                <span className="text-xs font-medium">Custom Attributes (JSON)</span>
                <textarea
                  rows={4}
                  value={attribsText}
                  onChange={(e) => setAttribsText(e.target.value)}
                  className="lm-input w-full font-mono text-xs resize-y"
                  data-testid="subscriber-attribs-textarea"
                />
                <span className="text-[11px]" style={{ color: 'var(--lm-fg-muted)' }}>
                  Available in email templates via{' '}
                  <code>{'{{ .Subscriber.Attribs.key }}'}</code>
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="lm-btn-secondary px-3.5 py-2"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="lm-btn-primary px-4 py-2"
                  data-testid="subscriber-form-submit"
                >
                  {editingSub ? 'Save Subscriber' : 'Add Subscriber'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CSV Import Modal */}
      {importOpen && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-black/45"
          role="dialog"
          aria-modal="true"
          aria-labelledby="csv-import-title"
          data-testid="csv-import-modal"
        >
          <div className="lm-card w-full max-w-2xl p-5 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <h2 id="csv-import-title" className="text-base font-semibold">
                  Import Subscribers from CSV
                </h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--lm-fg-muted)' }}>
                  Columns: <code>email,name,status,attribs</code> (extra columns are stored in
                  attributes)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="p-1 rounded hover:opacity-75 cursor-pointer"
                aria-label="Close import modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,text/csv"
                onChange={handleFileSelected}
                className="hidden"
              />
              <button
                type="button"
                className="lm-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="w-3.5 h-3.5" />
                Load .csv File
              </button>

              <label className="inline-flex items-center gap-2 text-xs">
                <span style={{ color: 'var(--lm-fg-muted)' }}>Existing email policy:</span>
                <select
                  value={duplicateMode}
                  onChange={(e) => setDuplicateMode(e.target.value as 'skip' | 'update')}
                  className="lm-input py-1 text-xs"
                  data-testid="csv-duplicate-mode"
                >
                  <option value="skip">Skip duplicates</option>
                  <option value="update">Update &amp; merge attributes</option>
                </select>
              </label>
            </div>

            <fieldset className="space-y-1.5">
              <legend className="text-xs font-medium">Assign to Lists</legend>
              <div className="flex flex-wrap gap-2">
                {lists.map((list) => {
                  const checked = importListIds.includes(list.id);
                  return (
                    <label
                      key={list.id}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs cursor-pointer"
                      style={{
                        background: checked ? 'var(--lm-primary-soft)' : 'var(--lm-faint)',
                        border: `1px solid ${checked ? 'var(--lm-primary)' : 'var(--lm-border)'}`,
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSelectedList(list.id, setImportListIds)}
                      />
                      {list.name}
                    </label>
                  );
                })}
              </div>
            </fieldset>

            <label className="block space-y-1">
              <span className="text-xs font-medium">CSV Content</span>
              <textarea
                rows={7}
                value={csvText}
                onChange={(e) => {
                  setCsvText(e.target.value);
                  setImportResult(null);
                }}
                className="lm-input w-full font-mono text-xs resize-y"
                data-testid="csv-import-textarea"
              />
            </label>

            {importResult && (
              <div
                className="p-3 rounded-lg text-xs space-y-1.5"
                style={{
                  background: 'var(--lm-green-bg)',
                  color: 'var(--lm-green)',
                }}
                data-testid="csv-import-result"
              >
                <div className="font-semibold inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  Import complete: {importResult.addedCount} added ·{' '}
                  {importResult.updatedCount} updated · {importResult.skippedCount} skipped ·{' '}
                  {importResult.invalidCount} invalid
                </div>
                {importResult.errors.length > 0 && (
                  <ul className="list-disc pl-5 space-y-0.5" style={{ color: 'var(--lm-red)' }}>
                    {importResult.errors.slice(0, 5).map((err) => (
                      <li key={err.lineNumber}>
                        Line {err.lineNumber}: {err.reason}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="lm-btn-secondary px-3.5 py-2"
              >
                Close
              </button>
              <button
                type="button"
                onClick={handleRunImport}
                className="lm-btn-primary px-4 py-2"
                data-testid="csv-import-run-btn"
              >
                Run CSV Import
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
