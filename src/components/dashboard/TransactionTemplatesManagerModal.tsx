import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookmarkPlus,
  CheckCircle2,
  Edit3,
  Plus,
  Search,
  Sparkles,
  Star,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { MotionModal } from '../ui/MotionPrimitives';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Select } from '../ui/Select';
import { useAuth } from '../../context/AuthContext';
import { getApiUrl } from '../../lib/capacitorBridge';
import { expenseCategories, incomeAndTransferCategories } from '../../lib/categories';
import {
  detectTemplateSuggestions,
  type SmartTemplateSuggestion,
  type SmartTemplateTransactionType,
  type TransactionTemplateRecord,
} from '../../features/templates/domain/transactionTemplates';
import type { Transaction, Wallet } from '../../types';

interface TransactionTemplatesManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  wallets: Wallet[];
  transactions: Transaction[];
  onUseTemplate: (template: TransactionTemplateRecord) => void;
}

interface EditorDraft {
  id: string | null;
  name: string;
  transactionType: SmartTemplateTransactionType;
  defaultAmount: string;
  sourceWalletId: string;
  destinationWalletId: string;
  category: string;
  merchantCanonical: string;
  notesTemplate: string;
  isFavorite: boolean;
}

const emptyDraft = (wallets: Wallet[]): EditorDraft => {
  const primary = wallets.find((w) => w.isMain) || wallets[0];
  const secondary = wallets.find((w) => w.id !== primary?.id) || primary;
  return {
    id: null,
    name: '',
    transactionType: 'Expense',
    defaultAmount: '',
    sourceWalletId: primary?.id || '',
    destinationWalletId: secondary?.id || '',
    category: expenseCategories[0] || '',
    merchantCanonical: '',
    notesTemplate: '',
    isFavorite: true,
  };
};

export const TransactionTemplatesManagerModal: React.FC<TransactionTemplatesManagerModalProps> = ({
  isOpen,
  onClose,
  wallets,
  transactions,
  onUseTemplate,
}) => {
  const { token } = useAuth();
  const [templates, setTemplates] = useState<TransactionTemplateRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [editing, setEditing] = useState<EditorDraft | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const loadTemplates = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(getApiUrl('/api/transaction-templates'), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Unable to load transaction templates');
      const data = await res.json();
      setTemplates(Array.isArray(data?.templates) ? data.templates : []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load templates');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (isOpen) {
      loadTemplates();
      setNotice(null);
      setConfirmDeleteId(null);
    }
  }, [isOpen, loadTemplates]);

  const suggestions = useMemo<SmartTemplateSuggestion[]>(() => {
    const sourceTxs = (transactions || []).slice(0, 120).map((tx) => ({
      id: tx.id,
      type: tx.type,
      amount: Number.parseFloat(String(tx.amount ?? '0')) || 0,
      category: tx.category || '',
      notes: tx.notes || '',
      walletId: tx.walletId || null,
      createdAt: tx.createdAt,
    }));
    return detectTemplateSuggestions(sourceTxs, templates).slice(0, 4);
  }, [transactions, templates]);

  const filteredTemplates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = [...templates].sort(
      (a, b) => Number(b.isFavorite) - Number(a.isFavorite) || (b.usageCount || 0) - (a.usageCount || 0)
    );
    if (!q) return list;
    return list.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        (t.category || '').toLowerCase().includes(q) ||
        (t.notesTemplate || '').toLowerCase().includes(q) ||
        (t.merchantCanonical || '').toLowerCase().includes(q)
    );
  }, [templates, searchQuery]);

  const notifyTemplatesUpdated = () => {
    window.dispatchEvent(new CustomEvent('truespend:templates-updated'));
  };

  const handleSaveDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !token) return;
    if (!editing.name.trim()) {
      setError('Template name is required.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const payload = {
        name: editing.name.trim(),
        transactionType: editing.transactionType,
        defaultAmount: editing.defaultAmount.trim() ? Number.parseFloat(editing.defaultAmount) : null,
        sourceWalletId: editing.sourceWalletId || null,
        destinationWalletId:
          editing.transactionType === 'Transfer' ? editing.destinationWalletId || null : null,
        category: editing.category || null,
        merchantCanonical: editing.merchantCanonical.trim() || null,
        notesTemplate: editing.notesTemplate.trim() || null,
        isFavorite: editing.isFavorite,
      };

      const url = editing.id
        ? getApiUrl(`/api/transaction-templates/${editing.id}`)
        : getApiUrl('/api/transaction-templates');
      const method = editing.id ? 'PATCH' : 'POST';

      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody?.error || 'Could not save template');
      }

      setEditing(null);
      setNotice(editing.id ? 'Template updated.' : 'Template saved.');
      await loadTemplates();
      notifyTemplatesUpdated();
    } catch (err: any) {
      setError(err?.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleFavorite = async (tpl: TransactionTemplateRecord) => {
    if (!token) return;
    try {
      const res = await fetch(getApiUrl(`/api/transaction-templates/${tpl.id}`), {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ isFavorite: !tpl.isFavorite }),
      });
      if (res.ok) {
        await loadTemplates();
        notifyTemplatesUpdated();
      }
    } catch {}
  };

  const handleDelete = async (id: string) => {
    if (!token) return;
    setSaving(true);
    try {
      const res = await fetch(getApiUrl(`/api/transaction-templates/${id}`), {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Delete failed');
      setConfirmDeleteId(null);
      setNotice('Template deleted (past transactions remain untouched).');
      await loadTemplates();
      notifyTemplatesUpdated();
    } catch (err: any) {
      setError(err?.message || 'Could not delete template');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSuggestion = async (s: SmartTemplateSuggestion) => {
    if (!token) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(getApiUrl('/api/transaction-templates'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: s.suggestedName,
          transactionType: s.transactionType,
          defaultAmount: s.defaultAmount,
          sourceWalletId: s.sourceWalletId || null,
          category: s.category || null,
          merchantCanonical: s.merchantCanonical || null,
          notesTemplate: s.notesTemplate || null,
          isFavorite: true,
        }),
      });
      if (!res.ok) throw new Error('Could not save suggested template');
      setNotice(`Saved "${s.suggestedName}" to your Smart Templates.`);
      await loadTemplates();
      notifyTemplatesUpdated();
    } catch (err: any) {
      setError(err?.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const walletNameMap = useMemo(() => new Map(wallets.map((w) => [w.id, w.name])), [wallets]);

  const categoryOptions =
    editing?.transactionType === 'Expense' ? expenseCategories : incomeAndTransferCategories;

  return (
    <MotionModal
      isOpen={isOpen}
      onClose={onClose}
      containerClassName="w-full max-w-3xl max-h-[90vh] overflow-y-auto ts-scrollbar bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl shadow-2xl p-4 sm:p-6"
    >
      <div className="flex items-start justify-between gap-3 pb-4 border-b border-gray-100 dark:border-gray-800">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400">
            <Zap className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-gray-900 dark:text-white">
              Smart Transaction Templates
            </h2>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Reusable 1-click prefills for recurring errands, bills, and transfers. Always confirms before posting.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close templates manager"
          className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {error && (
        <div className="mt-3 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="mt-3 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Create / Edit Template Form */}
      {editing ? (
        <form
          onSubmit={handleSaveDraft}
          className="mt-4 rounded-xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/40 dark:bg-indigo-950/20 p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
              {editing.id ? 'Edit Template' : 'New Smart Template'}
            </h3>
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="text-xs text-gray-500 hover:text-gray-800 dark:hover:text-gray-200 cursor-pointer"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                Template Name
              </label>
              <Input
                value={editing.name}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                placeholder="e.g. Morning Coffee, Monthly Rent"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                Transaction Type
              </label>
              <Select
                value={editing.transactionType}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    transactionType: e.target.value as SmartTemplateTransactionType,
                  })
                }
              >
                <option value="Expense">Expense</option>
                <option value="Income">Income</option>
                <option value="Transfer">Transfer</option>
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                Default Amount (MAD, optional)
              </label>
              <Input
                type="number"
                step="0.01"
                min="0"
                value={editing.defaultAmount}
                onChange={(e) => setEditing({ ...editing, defaultAmount: e.target.value })}
                placeholder="Leave blank to fill each time"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                Category
              </label>
              <Select
                value={editing.category}
                onChange={(e) => setEditing({ ...editing, category: e.target.value })}
              >
                <option value="">Select category...</option>
                {categoryOptions.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                {editing.transactionType === 'Transfer' ? 'From Wallet' : 'Default Wallet'}
              </label>
              <Select
                value={editing.sourceWalletId}
                onChange={(e) => setEditing({ ...editing, sourceWalletId: e.target.value })}
              >
                <option value="">Use primary wallet</option>
                {wallets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} ({w.type})
                  </option>
                ))}
              </Select>
            </div>
            {editing.transactionType === 'Transfer' ? (
              <div>
                <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                  To Wallet
                </label>
                <Select
                  value={editing.destinationWalletId}
                  onChange={(e) =>
                    setEditing({ ...editing, destinationWalletId: e.target.value })
                  }
                >
                  <option value="">Select destination wallet...</option>
                  {wallets
                    .filter((w) => w.id !== editing.sourceWalletId)
                    .map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name} ({w.type})
                      </option>
                    ))}
                </Select>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Merchant / Note
                </label>
                <Input
                  value={editing.notesTemplate}
                  onChange={(e) => setEditing({ ...editing, notesTemplate: e.target.value })}
                  placeholder="e.g. Marjane Groceries"
                />
              </div>
            )}
          </div>

          <div className="flex items-center justify-between pt-2">
            <label className="inline-flex items-center gap-2 text-xs text-gray-700 dark:text-gray-300 cursor-pointer">
              <input
                type="checkbox"
                checked={editing.isFavorite}
                onChange={(e) => setEditing({ ...editing, isFavorite: e.target.checked })}
                className="rounded border-gray-300 text-indigo-600"
              />
              Pin to Overview Quick Templates
            </label>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={saving}>
                {saving ? 'Saving...' : editing.id ? 'Update Template' : 'Save Template'}
              </Button>
            </div>
          </div>
        </form>
      ) : (
        <div className="mt-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
          <div className="relative flex-1">
            <Search className="h-3.5 w-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search saved templates..."
              className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/80 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <Button
            type="button"
            size="sm"
            onClick={() => setEditing(emptyDraft(wallets))}
            className="inline-flex items-center gap-1.5"
          >
            <Plus className="h-3.5 w-3.5" />
            New Template
          </Button>
        </div>
      )}

      {/* Saved Templates List */}
      <div className="mt-4 space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
            Saved Templates ({filteredTemplates.length})
          </h3>
        </div>

        {loading ? (
          <div className="h-24 rounded-xl bg-gray-100 dark:bg-gray-800 animate-pulse" />
        ) : filteredTemplates.length === 0 ? (
          <div className="rounded-xl border border-dashed border-gray-200 dark:border-gray-800 p-6 text-center">
            <p className="text-xs font-medium text-gray-600 dark:text-gray-300">
              No saved templates match yet.
            </p>
            <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-1">
              Create one above or save a frequently detected pattern below.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {filteredTemplates.map((tpl) => (
              <div
                key={tpl.id}
                className="rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-950/40 p-3 flex flex-col justify-between gap-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleToggleFavorite(tpl)}
                        aria-label={tpl.isFavorite ? `Unpin ${tpl.name}` : `Pin ${tpl.name}`}
                        className="cursor-pointer"
                      >
                        <Star
                          className={`h-3.5 w-3.5 ${
                            tpl.isFavorite
                              ? 'text-amber-500 fill-amber-500'
                              : 'text-gray-300 dark:text-gray-600 hover:text-amber-400'
                          }`}
                        />
                      </button>
                      <span className="text-xs font-bold text-gray-900 dark:text-white truncate">
                        {tpl.name}
                      </span>
                    </div>
                    <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5 truncate">
                      {tpl.transactionType} · {tpl.category || 'General'}
                      {tpl.sourceWalletId ? ` · ${walletNameMap.get(tpl.sourceWalletId) || 'Wallet'}` : ''}
                    </p>
                  </div>
                  <span className="text-xs font-mono tabular-nums font-bold text-gray-900 dark:text-gray-100 shrink-0">
                    {tpl.defaultAmount && Number(tpl.defaultAmount) > 0
                      ? `${Number(tpl.defaultAmount).toFixed(0)} MAD`
                      : 'Flexible'}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-gray-200/70 dark:border-gray-800">
                  <button
                    type="button"
                    onClick={() => {
                      onUseTemplate(tpl);
                      onClose();
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold transition-colors cursor-pointer"
                  >
                    <Zap className="h-3 w-3" />
                    Use Template
                  </button>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        setEditing({
                          id: tpl.id,
                          name: tpl.name,
                          transactionType: tpl.transactionType,
                          defaultAmount:
                            tpl.defaultAmount !== null && tpl.defaultAmount !== undefined
                              ? String(tpl.defaultAmount)
                              : '',
                          sourceWalletId: tpl.sourceWalletId || '',
                          destinationWalletId: tpl.destinationWalletId || '',
                          category: tpl.category || '',
                          merchantCanonical: tpl.merchantCanonical || '',
                          notesTemplate: tpl.notesTemplate || '',
                          isFavorite: Boolean(tpl.isFavorite),
                        })
                      }
                      aria-label={`Edit ${tpl.name}`}
                      className="p-1.5 rounded-lg text-gray-500 hover:text-indigo-600 hover:bg-white dark:hover:bg-gray-800 cursor-pointer"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>

                    {confirmDeleteId === tpl.id ? (
                      <button
                        type="button"
                        onClick={() => handleDelete(tpl.id)}
                        disabled={saving}
                        className="px-2 py-1 rounded-lg bg-rose-600 text-white text-[10px] font-semibold hover:bg-rose-700 cursor-pointer"
                      >
                        Confirm
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(tpl.id)}
                        aria-label={`Delete ${tpl.name}`}
                        className="p-1.5 rounded-lg text-gray-500 hover:text-rose-600 hover:bg-white dark:hover:bg-gray-800 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Auto-Detected Frequent Patterns */}
      {suggestions.length > 0 && (
        <div className="mt-5 pt-4 border-t border-gray-100 dark:border-gray-800 space-y-2.5">
          <div className="flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-indigo-500" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
              Suggested From Your Frequent Transactions
            </h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {suggestions.map((s) => (
              <div
                key={s.signature}
                className="rounded-xl border border-indigo-100 dark:border-indigo-900/50 bg-indigo-50/40 dark:bg-indigo-950/20 px-3 py-2.5 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-gray-900 dark:text-white truncate">
                    {s.suggestedName}
                  </p>
                  <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate">
                    {s.occurrences}x · ~{s.defaultAmount.toFixed(0)} MAD · {s.category}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSaveSuggestion(s)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-gray-900 text-indigo-700 dark:text-indigo-300 text-[11px] font-semibold hover:bg-indigo-50 dark:hover:bg-indigo-900/40 shrink-0 cursor-pointer"
                >
                  <BookmarkPlus className="h-3 w-3" />
                  Save
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </MotionModal>
  );
};
