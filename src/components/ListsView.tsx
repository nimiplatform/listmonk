import { Edit3, Globe, Lock, Plus, Trash2, Users, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { computeListSubscriberCounts } from '../listmonk/analytics';
import type {
  ListOptin,
  ListType,
  Subscriber,
  SubscriberList,
} from '../listmonk/types';

interface ListsViewProps {
  readonly lists: readonly SubscriberList[];
  readonly subscribers: readonly Subscriber[];
  readonly onCreateList: (input: {
    name: string;
    type: ListType;
    optin: ListOptin;
    description: string;
    tags: string[];
  }) => void;
  readonly onUpdateList: (
    listId: string,
    input: {
      name: string;
      type: ListType;
      optin: ListOptin;
      description: string;
      tags: string[];
    },
  ) => void;
  readonly onDeleteList: (listId: string) => void;
}

export function ListsView({
  lists,
  subscribers,
  onCreateList,
  onUpdateList,
  onDeleteList,
}: ListsViewProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingList, setEditingList] = useState<SubscriberList | null>(null);
  const [name, setName] = useState('');
  const [type, setType] = useState<ListType>('public');
  const [optin, setOptin] = useState<ListOptin>('double');
  const [description, setDescription] = useState('');
  const [tagsRaw, setTagsRaw] = useState('');

  const countsMap = useMemo(
    () => computeListSubscriberCounts(lists, subscribers),
    [lists, subscribers],
  );

  const openCreateModal = () => {
    setEditingList(null);
    setName('');
    setType('public');
    setOptin('double');
    setDescription('');
    setTagsRaw('');
    setModalOpen(true);
  };

  const openEditModal = (list: SubscriberList) => {
    setEditingList(list);
    setName(list.name);
    setType(list.type);
    setOptin(list.optin);
    setDescription(list.description);
    setTagsRaw(list.tags.join(', '));
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) return;
    const tags = tagsRaw
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    if (editingList) {
      onUpdateList(editingList.id, {
        name: trimmedName,
        type,
        optin,
        description: description.trim(),
        tags,
      });
    } else {
      onCreateList({
        name: trimmedName,
        type,
        optin,
        description: description.trim(),
        tags,
      });
    }
    setModalOpen(false);
  };

  return (
    <div className="space-y-5" data-testid="view-lists">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Subscriber Lists</h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--lm-fg-muted)' }}>
            Organize public and private audiences with single or double opt-in policies
          </p>
        </div>
        <button
          type="button"
          className="lm-btn-primary px-3.5 py-2 inline-flex items-center gap-1.5"
          onClick={openCreateModal}
          data-testid="lists-new-btn"
        >
          <Plus className="w-4 h-4" />
          New List
        </button>
      </header>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {lists.map((list) => {
          const counts = countsMap.get(list.id) ?? { activeCount: 0, totalCount: 0 };
          return (
            <article
              key={list.id}
              className="lm-card p-4 flex flex-col justify-between gap-4"
              data-testid={`list-card-${list.id}`}
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-base font-semibold leading-snug">{list.name}</h2>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditModal(list)}
                      className="lm-btn-secondary p-1.5"
                      title="Edit list"
                      aria-label={`Edit ${list.name}`}
                      data-testid={`list-edit-btn-${list.id}`}
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteList(list.id)}
                      className="lm-btn-secondary p-1.5"
                      title="Delete list"
                      aria-label={`Delete ${list.name}`}
                      style={{ color: 'var(--lm-red)' }}
                      data-testid={`list-delete-btn-${list.id}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className="lm-badge"
                    style={
                      list.type === 'public'
                        ? { background: 'var(--lm-blue-bg)', color: 'var(--lm-blue)' }
                        : { background: 'var(--lm-violet-bg)', color: 'var(--lm-violet)' }
                    }
                  >
                    {list.type === 'public' ? (
                      <Globe className="w-3 h-3" />
                    ) : (
                      <Lock className="w-3 h-3" />
                    )}
                    {list.type === 'public' ? 'Public' : 'Private'}
                  </span>
                  <span
                    className="lm-badge"
                    style={{
                      background: 'var(--lm-muted)',
                      color: 'var(--lm-fg-secondary)',
                    }}
                  >
                    {list.optin === 'double' ? 'Double opt-in' : 'Single opt-in'}
                  </span>
                </div>

                {list.description && (
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--lm-fg-muted)' }}>
                    {list.description}
                  </p>
                )}

                {list.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {list.tags.map((tag) => (
                      <span
                        key={tag}
                        className="text-[11px] px-1.5 py-0.5 rounded"
                        style={{
                          background: 'var(--lm-faint)',
                          color: 'var(--lm-fg-muted)',
                        }}
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div
                className="pt-3 border-t flex items-center justify-between text-xs tabular-nums"
                style={{ borderColor: 'var(--lm-border)', color: 'var(--lm-fg-muted)' }}
              >
                <span className="inline-flex items-center gap-1.5 font-medium" style={{ color: 'var(--lm-fg)' }}>
                  <Users className="w-3.5 h-3.5" style={{ color: 'var(--lm-primary)' }} />
                  {counts.activeCount} active
                </span>
                <span>{counts.totalCount} total members</span>
              </div>
            </article>
          );
        })}
      </div>

      {modalOpen && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-black/45"
          role="dialog"
          aria-modal="true"
          aria-labelledby="list-modal-title"
          data-testid="list-modal"
        >
          <div className="lm-card w-full max-w-md p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 id="list-modal-title" className="text-base font-semibold">
                {editingList ? 'Edit Subscriber List' : 'Create Subscriber List'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 rounded hover:opacity-75 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3.5">
              <label className="block space-y-1">
                <span className="text-xs font-medium">List Name</span>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Monthly Engineering Digest"
                  className="lm-input w-full"
                  data-testid="list-form-name"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-medium">Visibility</span>
                  <select
                    value={type}
                    onChange={(e) => setType(e.target.value as ListType)}
                    className="lm-input w-full"
                    data-testid="list-form-type"
                  >
                    <option value="public">Public</option>
                    <option value="private">Private</option>
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium">Opt-in Mode</span>
                  <select
                    value={optin}
                    onChange={(e) => setOptin(e.target.value as ListOptin)}
                    className="lm-input w-full"
                    data-testid="list-form-optin"
                  >
                    <option value="double">Double opt-in</option>
                    <option value="single">Single opt-in</option>
                  </select>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-medium">Tags (comma-separated)</span>
                <input
                  type="text"
                  value={tagsRaw}
                  onChange={(e) => setTagsRaw(e.target.value)}
                  placeholder="weekly, product, engineering"
                  className="lm-input w-full"
                  data-testid="list-form-tags"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium">Description</span>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Short description of who subscribes to this list..."
                  className="lm-input w-full resize-y"
                  data-testid="list-form-description"
                />
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="lm-btn-secondary px-3.5 py-2"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="lm-btn-primary px-4 py-2"
                  data-testid="list-form-submit"
                >
                  {editingList ? 'Save Changes' : 'Create List'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
