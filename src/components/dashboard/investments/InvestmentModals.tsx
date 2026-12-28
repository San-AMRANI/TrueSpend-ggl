import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Trash2, X } from 'lucide-react';
import type {
  DividendEventRecord,
  FundingChannel,
  FundingReceivedAsset,
  StockMarketType,
  StockOrderAction,
  StockPosition,
  UnmatchedP2pOrder,
  Wallet,
} from '../../../types';
import { rateToMad } from '../../../lib/stockPortfolioEngine';
import {
  FundingReceiptModalDraft,
  OrderModalDraft,
  PositionModalDraft,
  ReconcileModalDraft,
  TransferModalDraft,
  extractErrorMessage,
  formatMad,
  formatShortDate,
  formatSignedPct,
  formatSignedUsdExact,
  formatUsdExact,
  toNullableNumber,
} from './formatters';

interface ModalShellProps {
  title: string;
  subtitle?: string;
  onClose: () => void;
  maxWidth?: string;
  children: React.ReactNode;
}

const ModalShell: React.FC<ModalShellProps> = ({
  title,
  subtitle,
  onClose,
  maxWidth = 'max-w-lg',
  children,
}) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[1px] p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full ${maxWidth} rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl my-auto overflow-hidden`}
      >
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
            {subtitle && (
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-5 max-h-[80vh] overflow-y-auto">{children}</div>
      </div>
    </div>
  );
};

const fieldCls =
  'mt-1 h-9 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/30';
const lblCls = 'block text-xs font-medium text-slate-600 dark:text-slate-400';

/* ============================================================================
 * 1. PositionModal (Add / Edit holding or watchlist entry)
 * ============================================================================ */
interface PositionModalProps {
  draft: PositionModalDraft;
  wallets: Wallet[];
  onClose: () => void;
  onSaveCreate: (payload: any) => Promise<void>;
  onSaveEdit: (id: string, payload: any) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
}

export const PositionModal: React.FC<PositionModalProps> = ({
  draft,
  wallets,
  onClose,
  onSaveCreate,
  onSaveEdit,
  onDelete,
}) => {
  const isEdit = draft.mode === 'edit' && Boolean(draft.position);
  const pos = draft.position;
  const invWallets = wallets.filter((w) => w.type === 'Investment');

  const [isWatchlist, setIsWatchlist] = useState(
    isEdit ? Boolean(pos?.isWatchlistOnly) : Boolean(draft.isWatchlistOnly)
  );
  const [ticker, setTicker] = useState(pos?.ticker || draft.ticker || '');
  const [companyName, setCompanyName] = useState(pos?.companyName || draft.companyName || '');
  const [market, setMarket] = useState<StockMarketType>(pos?.market || draft.market || 'US');
  const [sector, setSector] = useState(pos?.sector || draft.sector || '');
  const [currency, setCurrency] = useState(pos?.currency || draft.currency || 'USD');
  const [shares, setShares] = useState(isEdit ? String(pos?.sharesNum ?? '') : '');
  const [avgCost, setAvgCost] = useState(isEdit ? String(pos?.avgCostNum ?? '') : '');
  const [currentPrice, setCurrentPrice] = useState(
    isEdit ? String(pos?.currentPriceNum ?? '') : draft.currentPrice ? String(draft.currentPrice) : ''
  );
  const [priceEdited, setPriceEdited] = useState(false);
  const [annualDiv, setAnnualDiv] = useState(
    isEdit ? pos?.annualDividendPerShare || '0' : String(draft.annualDividendPerShare ?? '0')
  );
  const [targetWeight, setTargetWeight] = useState(isEdit ? pos?.targetWeightPercent || '0' : '0');
  const [targetPrice, setTargetPrice] = useState(
    toNullableNumber(pos?.targetPrice) ? String(toNullableNumber(pos?.targetPrice)) : ''
  );
  const [alertBelow, setAlertBelow] = useState(
    toNullableNumber(pos?.alertBelow) ? String(toNullableNumber(pos?.alertBelow)) : ''
  );
  const [alertAbove, setAlertAbove] = useState(
    toNullableNumber(pos?.alertAbove) ? String(toNullableNumber(pos?.alertAbove)) : ''
  );
  const [walletId, setWalletId] = useState(pos?.walletId || invWallets[0]?.id || '');
  const [syncWithWallet, setSyncWithWallet] = useState(!isEdit && invWallets.length > 0);
  const [thesis, setThesis] = useState(pos?.convictionThesis || '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanTicker = ticker.trim().toUpperCase();
    if (!isEdit && !cleanTicker) {
      setError('Ticker symbol is required.');
      return;
    }
    setSubmitting(true);
    try {
      if (isEdit && pos) {
        const payload: Record<string, any> = {
          companyName: companyName.trim() || pos.ticker,
          market,
          sector: sector.trim() || pos.sector,
          currency,
          shares: isWatchlist ? 0 : Number(shares || 0),
          avgCostPerShare: Number(avgCost || 0),
          annualDividendPerShare: Number(annualDiv || 0),
          targetWeightPercent: Number(targetWeight || 0),
          targetPrice: targetPrice.trim() ? Number(targetPrice) : null,
          alertBelow: alertBelow.trim() ? Number(alertBelow) : null,
          alertAbove: alertAbove.trim() ? Number(alertAbove) : null,
          walletId: walletId || null,
          convictionThesis: thesis.trim() || null,
          isWatchlistOnly: isWatchlist,
        };
        if (priceEdited && currentPrice.trim()) {
          payload.currentPrice = Number(currentPrice);
        }
        await onSaveEdit(pos.id, payload);
      } else {
        const payload: Record<string, any> = {
          ticker: cleanTicker,
          companyName: companyName.trim() || undefined,
          market,
          sector: sector.trim() || undefined,
          currency,
          shares: isWatchlist ? 0 : Number(shares || 0),
          avgCostPerShare: isWatchlist ? 0 : Number(avgCost || currentPrice || 0),
          annualDividendPerShare: Number(annualDiv || 0),
          targetWeightPercent: Number(targetWeight || 0),
          targetPrice: targetPrice.trim() ? Number(targetPrice) : null,
          alertBelow: alertBelow.trim() ? Number(alertBelow) : null,
          alertAbove: alertAbove.trim() ? Number(alertAbove) : null,
          walletId: walletId || null,
          syncWithWallet: !isWatchlist && syncWithWallet && Boolean(walletId),
          convictionThesis: thesis.trim() || undefined,
          isWatchlistOnly: isWatchlist,
        };
        if (priceEdited && currentPrice.trim()) {
          payload.currentPrice = Number(currentPrice);
        }
        await onSaveCreate(payload);
      }
      onClose();
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to save position.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell
      title={isEdit ? `Edit ${pos?.ticker}` : isWatchlist ? 'Add to Watchlist' : 'Add Stock Position'}
      subtitle="Set trade plan levels (buy target, stop-loss, take-profit) to track signals automatically."
      onClose={onClose}
      maxWidth="max-w-xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        {!isEdit && (
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setIsWatchlist(false)}
              className={`px-3 py-1 rounded-md font-medium ${
                !isWatchlist
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                  : 'text-slate-500'
              }`}
            >
              Owned Position
            </button>
            <button
              type="button"
              onClick={() => setIsWatchlist(true)}
              className={`px-3 py-1 rounded-md font-medium ${
                isWatchlist
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                  : 'text-slate-500'
              }`}
            >
              Watchlist Only
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label htmlFor="pm-ticker" className={lblCls}>
              Ticker *
            </label>
            <input
              id="pm-ticker"
              type="text"
              required
              disabled={isEdit}
              value={ticker}
              onChange={(e) => setTicker(e.target.value.toUpperCase())}
              placeholder="AAPL, VOO, ATW"
              className={`${fieldCls} disabled:opacity-60`}
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="pm-name" className={lblCls}>
              Company Name
            </label>
            <input
              id="pm-name"
              type="text"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="Auto-filled if known"
              className={fieldCls}
            />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div>
            <label htmlFor="pm-market" className={lblCls}>
              Market
            </label>
            <select
              id="pm-market"
              value={market}
              onChange={(e) => {
                const m = e.target.value as StockMarketType;
                setMarket(m);
                if (m === 'BVC') setCurrency('MAD');
              }}
              className={fieldCls}
            >
              <option value="US">US</option>
              <option value="ETF">ETF</option>
              <option value="BVC">BVC (Casablanca)</option>
              <option value="GLOBAL">Global</option>
              <option value="CRYPTO">Crypto</option>
            </select>
          </div>
          <div>
            <label htmlFor="pm-cur" className={lblCls}>
              Currency
            </label>
            <select id="pm-cur" value={currency} onChange={(e) => setCurrency(e.target.value)} className={fieldCls}>
              <option value="USD">USD</option>
              <option value="MAD">MAD</option>
              <option value="EUR">EUR</option>
            </select>
          </div>
          <div>
            <label htmlFor="pm-sec" className={lblCls}>
              Sector
            </label>
            <input id="pm-sec" type="text" value={sector} onChange={(e) => setSector(e.target.value)} placeholder="Auto" className={fieldCls} />
          </div>
        </div>

        {!isWatchlist && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label htmlFor="pm-shares" className={lblCls}>
                Shares *
              </label>
              <input
                id="pm-shares"
                type="number"
                step="any"
                min="0"
                required={!isWatchlist}
                value={shares}
                onChange={(e) => setShares(e.target.value)}
                className={fieldCls}
              />
            </div>
            <div>
              <label htmlFor="pm-avg" className={lblCls}>
                Avg Cost ({currency})
              </label>
              <input id="pm-avg" type="number" step="any" min="0" value={avgCost} onChange={(e) => setAvgCost(e.target.value)} className={fieldCls} />
            </div>
            <div>
              <label htmlFor="pm-price" className={lblCls}>
                Current Price
              </label>
              <input
                id="pm-price"
                type="number"
                step="any"
                min="0"
                value={currentPrice}
                onChange={(e) => {
                  setCurrentPrice(e.target.value);
                  setPriceEdited(true);
                }}
                placeholder="Live quote"
                className={fieldCls}
              />
            </div>
            <div>
              <label htmlFor="pm-wt" className={lblCls}>
                Target Weight %
              </label>
              <input id="pm-wt" type="number" step="0.5" min="0" max="100" value={targetWeight} onChange={(e) => setTargetWeight(e.target.value)} className={fieldCls} />
            </div>
          </div>
        )}

        {isWatchlist && (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="pm-wprice" className={lblCls}>
                Reference Price ({currency})
              </label>
              <input
                id="pm-wprice"
                type="number"
                step="any"
                min="0"
                value={currentPrice}
                onChange={(e) => {
                  setCurrentPrice(e.target.value);
                  setPriceEdited(true);
                }}
                placeholder="Live quote"
                className={fieldCls}
              />
            </div>
            <div>
              <label htmlFor="pm-div-w" className={lblCls}>
                Annual Dividend / sh
              </label>
              <input id="pm-div-w" type="number" step="any" min="0" value={annualDiv} onChange={(e) => setAnnualDiv(e.target.value)} className={fieldCls} />
            </div>
          </div>
        )}

        <div className="grid grid-cols-3 gap-3 pt-1">
          <div>
            <label htmlFor="pm-tp" className={lblCls}>
              Target Buy ({currency})
            </label>
            <input id="pm-tp" type="number" step="any" min="0" value={targetPrice} onChange={(e) => setTargetPrice(e.target.value)} placeholder="Optional" className={fieldCls} />
          </div>
          <div>
            <label htmlFor="pm-sl" className={lblCls}>
              Stop-Loss ({currency})
            </label>
            <input id="pm-sl" type="number" step="any" min="0" value={alertBelow} onChange={(e) => setAlertBelow(e.target.value)} placeholder="Optional" className={fieldCls} />
          </div>
          <div>
            <label htmlFor="pm-ab" className={lblCls}>
              Take-Profit ({currency})
            </label>
            <input id="pm-ab" type="number" step="any" min="0" value={alertAbove} onChange={(e) => setAlertAbove(e.target.value)} placeholder="Optional" className={fieldCls} />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="pm-wallet" className={lblCls}>
              Brokerage / Wallet
            </label>
            <select id="pm-wallet" value={walletId} onChange={(e) => setWalletId(e.target.value)} className={fieldCls}>
              <option value="">None (external tracking)</option>
              {wallets.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} ({w.type} · {formatMad(w.balance, 0)})
                </option>
              ))}
            </select>
          </div>
          {!isWatchlist && (
            <div>
              <label htmlFor="pm-div" className={lblCls}>
                Annual Dividend / sh
              </label>
              <input id="pm-div" type="number" step="any" min="0" value={annualDiv} onChange={(e) => setAnnualDiv(e.target.value)} className={fieldCls} />
            </div>
          )}
        </div>

        {!isEdit && !isWatchlist && walletId && (
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={syncWithWallet}
              onChange={(e) => setSyncWithWallet(e.target.checked)}
              className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            Deduct purchase cost from selected wallet&apos;s cash balance
          </label>
        )}

        <div>
          <label htmlFor="pm-thesis" className={lblCls}>
            Thesis / Notes
          </label>
          <textarea
            id="pm-thesis"
            rows={2}
            value={thesis}
            onChange={(e) => setThesis(e.target.value)}
            placeholder="Why you hold or are watching this stock..."
            className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
          />
        </div>

        <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          {isEdit && pos && onDelete ? (
            <button
              type="button"
              onClick={async () => {
                setSubmitting(true);
                try {
                  await onDelete(pos.id);
                  onClose();
                } catch (err) {
                  setError(extractErrorMessage(err, 'Failed to delete position.'));
                } finally {
                  setSubmitting(false);
                }
              }}
              className="inline-flex items-center gap-1 text-xs font-medium text-rose-600 dark:text-rose-400 hover:underline"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete
            </button>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-xs font-medium text-white disabled:opacity-50"
            >
              {submitting ? 'Saving...' : isEdit ? 'Save Changes' : 'Save Position'}
            </button>
          </div>
        </div>
      </form>
    </ModalShell>
  );
};

/* ============================================================================
 * 2. OrderModal (BUY / SELL / DIVIDEND with fees, taxes, and date)
 * ============================================================================ */
interface OrderModalProps {
  draft: OrderModalDraft;
  positions: StockPosition[];
  wallets: Wallet[];
  rates: { USD_TO_MAD: number; EUR_TO_MAD: number };
  onClose: () => void;
  onExecute: (payload: any) => Promise<void>;
}

export const OrderModal: React.FC<OrderModalProps> = ({
  draft,
  positions,
  wallets,
  rates,
  onClose,
  onExecute,
}) => {
  const manualPositions = positions.filter((p) => p.source !== 'binance');
  const invWallets = wallets.filter((w) => w.type === 'Investment');

  const [action, setAction] = useState<StockOrderAction>(draft.action || 'BUY');
  const [positionId, setPositionId] = useState(draft.positionId || '');
  const [ticker, setTicker] = useState(draft.ticker || '');
  const [shares, setShares] = useState(draft.shares ? String(draft.shares) : '');
  const [price, setPrice] = useState(draft.pricePerShare ? String(draft.pricePerShare) : '');
  const [dividendTotal, setDividendTotal] = useState('');
  const [feeNative, setFeeNative] = useState('0');
  const [taxNative, setTaxNative] = useState('0');
  const [executedAt, setExecutedAt] = useState(() => new Date().toISOString().slice(0, 10));
  const [walletId, setWalletId] = useState(draft.walletId || invWallets[0]?.id || '');
  const [syncWithWallet, setSyncWithWallet] = useState(true);
  const [notes, setNotes] = useState(draft.notes || '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedPos = manualPositions.find((p) => p.id === positionId) || null;
  const currency = selectedPos?.currency || 'USD';
  const fx = rateToMad(currency, rates);

  const grossNative =
    action === 'DIVIDEND'
      ? Number(dividendTotal || 0)
      : Number(shares || 0) * Number(price || 0);
  const feeTax = (Number(feeNative || 0) || 0) + (Number(taxNative || 0) || 0);
  const netCashMad =
    action === 'BUY'
      ? (grossNative + feeTax) * fx
      : Math.max(0, grossNative - feeTax) * fx;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!positionId && !ticker.trim()) {
      setError('Select a position or enter a ticker.');
      return;
    }
    setSubmitting(true);
    try {
      await onExecute({
        positionId: positionId || undefined,
        ticker: positionId ? undefined : ticker.trim().toUpperCase(),
        action,
        shares: action === 'DIVIDEND' ? undefined : Number(shares || 0),
        pricePerShare: action === 'DIVIDEND' ? undefined : Number(price || 0),
        totalNativeAmount: action === 'DIVIDEND' ? Number(dividendTotal || 0) : undefined,
        feeNative: Number(feeNative || 0),
        taxNative: Number(taxNative || 0),
        executedAt: executedAt ? `${executedAt}T12:00:00.000Z` : undefined,
        walletId: walletId || null,
        syncWithWallet: syncWithWallet && Boolean(walletId),
        notes: notes.trim() || undefined,
      });
      onClose();
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to execute order.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell title="Log Trade or Dividend" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        <div className="grid grid-cols-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-0.5 text-xs">
          {(['BUY', 'SELL', 'DIVIDEND'] as StockOrderAction[]).map((a) => (
            <button
              key={a}
              type="button"
              onClick={() => setAction(a)}
              className={`py-1.5 rounded-md font-semibold ${
                action === a
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                  : 'text-slate-500'
              }`}
            >
              {a}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="om-pos" className={lblCls}>
              Existing Position
            </label>
            <select
              id="om-pos"
              value={positionId}
              onChange={(e) => {
                const id = e.target.value;
                setPositionId(id);
                const found = manualPositions.find((p) => p.id === id);
                if (found) {
                  setTicker(found.ticker);
                  if (!price && found.currentPriceNum > 0) setPrice(String(found.currentPriceNum));
                  if (found.walletId) setWalletId(found.walletId);
                }
              }}
              className={fieldCls}
            >
              <option value="">{action === 'BUY' ? 'New ticker (enter right)' : 'Select holding...'}</option>
              {manualPositions.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.ticker} ({p.sharesNum} sh · {p.currency})
                </option>
              ))}
            </select>
          </div>
          {!positionId && action === 'BUY' && (
            <div>
              <label htmlFor="om-ticker" className={lblCls}>
                New Ticker *
              </label>
              <input
                id="om-ticker"
                type="text"
                value={ticker}
                onChange={(e) => setTicker(e.target.value.toUpperCase())}
                placeholder="AAPL, MSFT, VOO"
                className={fieldCls}
              />
            </div>
          )}
          <div>
            <label htmlFor="om-date" className={lblCls}>
              Execution Date
            </label>
            <input id="om-date" type="date" value={executedAt} onChange={(e) => setExecutedAt(e.target.value)} className={fieldCls} />
          </div>
        </div>

        {action === 'DIVIDEND' ? (
          <div>
            <label htmlFor="om-div" className={lblCls}>
              Gross Dividend Received ({currency}) *
            </label>
            <input
              id="om-div"
              type="number"
              step="any"
              min="0"
              required
              value={dividendTotal}
              onChange={(e) => setDividendTotal(e.target.value)}
              className={fieldCls}
            />
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="om-sh" className={lblCls}>
                Shares *
              </label>
              <input id="om-sh" type="number" step="any" min="0" required value={shares} onChange={(e) => setShares(e.target.value)} className={fieldCls} />
            </div>
            <div>
              <label htmlFor="om-px" className={lblCls}>
                Price / Share ({currency}) *
              </label>
              <input id="om-px" type="number" step="any" min="0" required value={price} onChange={(e) => setPrice(e.target.value)} className={fieldCls} />
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="om-fee" className={lblCls}>
              Commission / Fee ({currency})
            </label>
            <input id="om-fee" type="number" step="any" min="0" value={feeNative} onChange={(e) => setFeeNative(e.target.value)} className={fieldCls} />
          </div>
          <div>
            <label htmlFor="om-tax" className={lblCls}>
              Tax ({currency})
            </label>
            <input id="om-tax" type="number" step="any" min="0" value={taxNative} onChange={(e) => setTaxNative(e.target.value)} className={fieldCls} />
          </div>
        </div>

        <div>
          <label htmlFor="om-wallet" className={lblCls}>
            Settlement Wallet
          </label>
          <select id="om-wallet" value={walletId} onChange={(e) => setWalletId(e.target.value)} className={fieldCls}>
            <option value="">No linked wallet</option>
            {wallets.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name} ({w.type} · {formatMad(w.balance, 0)})
              </option>
            ))}
          </select>
        </div>

        {walletId && (
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={syncWithWallet}
              onChange={(e) => setSyncWithWallet(e.target.checked)}
              className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            {action === 'BUY' ? 'Deduct' : 'Credit'} {formatMad(netCashMad, 2)} in selected wallet
          </label>
        )}

        <div>
          <label htmlFor="om-notes" className={lblCls}>
            Notes
          </label>
          <input id="om-notes" type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional execution note" className={fieldCls} />
        </div>

        <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Total: <strong className="text-slate-900 dark:text-slate-100">{formatMad(netCashMad, 2)}</strong>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-xs font-medium text-white disabled:opacity-50">
              {submitting ? 'Submitting...' : `Confirm ${action}`}
            </button>
          </div>
        </div>
      </form>
    </ModalShell>
  );
};

/* ============================================================================
 * 3. TransferModal (Deposit / Withdraw between Bank & Investment wallets)
 * ============================================================================ */
const FUNDING_CHANNELS: { value: FundingChannel; label: string }[] = [
  { value: 'P2P', label: 'P2P (Binance C2C)' },
  { value: 'CARD', label: 'Bank Card' },
  { value: 'WIRE', label: 'Bank Wire / SWIFT' },
  { value: 'CRYPTO', label: 'Crypto Transfer' },
  { value: 'OTHER', label: 'Other' },
];

const FUNDING_ASSETS: FundingReceivedAsset[] = ['USDT', 'USDC', 'FDUSD', 'USD', 'EUR'];

function computeReceiptPreview(params: {
  amountMad: number;
  receivedAmount: number;
  receivedAsset: FundingReceivedAsset;
  spotUsdToMad: number;
  eurToMad?: number;
  isWithdrawal: boolean;
}) {
  const { amountMad, receivedAmount, receivedAsset, spotUsdToMad, isWithdrawal } = params;
  const spot = spotUsdToMad > 0 ? spotUsdToMad : 9.95;
  const eurRate = params.eurToMad && params.eurToMad > 0 ? params.eurToMad : 10.82;
  if (!Number.isFinite(amountMad) || amountMad <= 0 || !Number.isFinite(receivedAmount) || receivedAmount <= 0) {
    return null;
  }
  const qtyUsd = receivedAsset === 'EUR' ? receivedAmount * (eurRate / spot) : receivedAmount;
  if (!Number.isFinite(qtyUsd) || qtyUsd <= 0) return null;
  const spotExpectedUsd = amountMad / spot;
  const effectiveRateMad = amountMad / qtyUsd;
  const gapUsd = isWithdrawal ? spotExpectedUsd - qtyUsd : qtyUsd - spotExpectedUsd;
  const gapMad = gapUsd * spot;
  const denom = isWithdrawal ? qtyUsd : spotExpectedUsd;
  const gapPct = denom > 0 ? (gapUsd / denom) * 100 : 0;
  return { spotExpectedUsd, effectiveRateMad, gapUsd, gapMad, gapPct, spot };
}

interface TransferModalProps {
  draft: TransferModalDraft;
  wallets: Wallet[];
  safeToSpendMad: number;
  usdToMad?: number;
  eurToMad?: number;
  onClose: () => void;
  onSubmit: (payload: {
    direction: 'deposit' | 'withdrawal';
    bankWalletId?: string;
    investmentWalletId?: string;
    amountMad: number;
    notes?: string;
    channel?: FundingChannel;
    receivedAmount?: number;
    receivedAsset?: FundingReceivedAsset;
    spotUsdToMad?: number;
    externalOrderId?: string;
  }) => Promise<void>;
}

export const TransferModal: React.FC<TransferModalProps> = ({
  draft,
  wallets,
  safeToSpendMad,
  usdToMad = 9.95,
  eurToMad,
  onClose,
  onSubmit,
}) => {
  const bankWallets = wallets.filter((w) => w.type !== 'Investment');
  const invWallets = wallets.filter((w) => w.type === 'Investment');
  const initialInvId = draft.investmentWalletId || invWallets[0]?.id || '';
  const initialInvName = invWallets.find((w) => w.id === initialInvId)?.name || '';
  const hasPrefilledReceipt = Boolean(
    draft.receivedAmount || draft.externalOrderId || draft.channel
  );

  const [direction, setDirection] = useState<'deposit' | 'withdrawal'>(draft.direction);
  const [bankWalletId, setBankWalletId] = useState(
    draft.bankWalletId || bankWallets.find((w) => w.isMain)?.id || bankWallets[0]?.id || ''
  );
  const [invWalletId, setInvWalletId] = useState(initialInvId);
  const [amount, setAmount] = useState(draft.amountMad ? String(draft.amountMad) : '');
  const [notes, setNotes] = useState(draft.notes || '');
  const [showReceipt, setShowReceipt] = useState<boolean>(
    hasPrefilledReceipt || /binance|bybit|okx|kucoin/i.test(initialInvName)
  );
  const [channel, setChannel] = useState<FundingChannel>(draft.channel || 'P2P');
  const [receivedAmount, setReceivedAmount] = useState(
    draft.receivedAmount ? String(draft.receivedAmount) : ''
  );
  const [receivedAsset, setReceivedAsset] = useState<FundingReceivedAsset>(
    draft.receivedAsset || 'USDT'
  );
  const [spotRateInput, setSpotRateInput] = useState('');
  const [externalOrderId, setExternalOrderId] = useState(draft.externalOrderId || '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const defaultSpot = usdToMad > 0 ? usdToMad : 9.95;
  const parsedAmt = Number(amount);
  const parsedRec = Number(receivedAmount);
  const parsedSpot = spotRateInput.trim() ? Number(spotRateInput) : defaultSpot;
  const preview = computeReceiptPreview({
    amountMad: parsedAmt,
    receivedAmount: receivedAmount.trim() ? parsedRec : 0,
    receivedAsset,
    spotUsdToMad: Number.isFinite(parsedSpot) && parsedSpot > 0 ? parsedSpot : defaultSpot,
    eurToMad,
    isWithdrawal: direction === 'withdrawal',
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!Number.isFinite(parsedAmt) || parsedAmt <= 0) {
      setError('Enter a valid amount greater than 0 MAD.');
      return;
    }

    const hasReceiptValue = showReceipt && receivedAmount.trim() !== '';
    if (hasReceiptValue && (!Number.isFinite(parsedRec) || parsedRec <= 0)) {
      setError('Actual received/sold amount must be greater than 0.');
      return;
    }

    const hasSpotOverride = hasReceiptValue && spotRateInput.trim() !== '';
    if (hasSpotOverride && (!Number.isFinite(parsedSpot) || parsedSpot <= 0)) {
      setError('Spot USD/MAD rate must be greater than 0.');
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit({
        direction,
        bankWalletId: bankWalletId || undefined,
        investmentWalletId: invWalletId || undefined,
        amountMad: parsedAmt,
        notes: notes.trim() || undefined,
        ...(hasReceiptValue
          ? {
              channel,
              receivedAmount: parsedRec,
              receivedAsset,
              spotUsdToMad: hasSpotOverride ? parsedSpot : undefined,
              externalOrderId: externalOrderId.trim() || undefined,
            }
          : {}),
      });
      onClose();
    } catch (err) {
      setError(extractErrorMessage(err, 'Transfer failed.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell
      title={direction === 'deposit' ? 'Fund Brokerage Account' : 'Withdraw to Bank'}
      subtitle="Recorded as a double-entry transfer in exact MAD so your bank balance stays accurate."
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {error && (
          <div
            role="alert"
            className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300"
          >
            {error}
          </div>
        )}

        <div className="grid grid-cols-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setDirection('deposit')}
            className={`py-1.5 rounded-md font-semibold ${
              direction === 'deposit'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                : 'text-slate-500'
            }`}
          >
            Deposit (Bank → Broker)
          </button>
          <button
            type="button"
            onClick={() => setDirection('withdrawal')}
            className={`py-1.5 rounded-md font-semibold ${
              direction === 'withdrawal'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                : 'text-slate-500'
            }`}
          >
            Withdraw (Broker → Bank)
          </button>
        </div>

        <div>
          <label htmlFor="tm-bank" className={lblCls}>
            {direction === 'deposit' ? 'From Bank / Cash Wallet' : 'To Bank / Cash Wallet'}
          </label>
          <select id="tm-bank" value={bankWalletId} onChange={(e) => setBankWalletId(e.target.value)} className={fieldCls}>
            {bankWallets.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name} ({formatMad(w.balance, 0)})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="tm-inv" className={lblCls}>
            {direction === 'deposit' ? 'To Investment Account' : 'From Investment Account'}
          </label>
          <select
            id="tm-inv"
            value={invWalletId}
            onChange={(e) => {
              const nextId = e.target.value;
              setInvWalletId(nextId);
              const nextName = invWallets.find((w) => w.id === nextId)?.name || '';
              if (/binance|bybit|okx|kucoin/i.test(nextName)) setShowReceipt(true);
            }}
            className={fieldCls}
          >
            {invWallets.length === 0 ? (
              <option value="">Auto-create Brokerage Reserve</option>
            ) : (
              invWallets.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} ({formatMad(w.balance, 0)})
                </option>
              ))
            )}
          </select>
        </div>

        <div>
          <label htmlFor="tm-amt" className={lblCls}>
            Bank Amount (MAD) *
          </label>
          <input id="tm-amt" type="number" step="any" min="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} className={fieldCls} />
          <div className="mt-1.5 flex flex-wrap gap-2 text-xs">
            {[300, 500, 1000, 3000, 5000].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setAmount(String(preset))}
                className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 tabular-nums"
              >
                {preset.toLocaleString('en-US')}
              </button>
            ))}
            {direction === 'deposit' && safeToSpendMad > 0 && (
              <span className="ml-auto text-[11px] text-slate-400 tabular-nums self-center">
                Safe-to-Spend: {formatMad(safeToSpendMad, 0)}
              </span>
            )}
          </div>
        </div>

        {/* Optional P2P / Foreign-Currency Receipt */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 overflow-hidden">
          <button
            type="button"
            aria-expanded={showReceipt}
            onClick={() => setShowReceipt((v) => !v)}
            className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100/70 dark:hover:bg-slate-900/70 transition-colors"
          >
            <span>P2P / Foreign-Currency Receipt (optional)</span>
            {showReceipt ? (
              <ChevronUp className="h-3.5 w-3.5 text-slate-400 shrink-0" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0" />
            )}
          </button>

          {showReceipt && (
            <div className="px-3 pb-3 pt-1 space-y-3 border-t border-slate-200/80 dark:border-slate-800">
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                Enter the exact {receivedAsset} {direction === 'deposit' ? 'credited' : 'sold'} so
                the real MAD → {receivedAsset} spread is tracked separately from your bank amount.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label htmlFor="tm-channel" className={lblCls}>
                    Channel
                  </label>
                  <select
                    id="tm-channel"
                    value={channel}
                    onChange={(e) => setChannel(e.target.value as FundingChannel)}
                    className={fieldCls}
                  >
                    {FUNDING_CHANNELS.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="tm-rec-amt" className={lblCls}>
                    {direction === 'deposit' ? 'Actual Received' : 'Amount Sold'}
                  </label>
                  <input
                    id="tm-rec-amt"
                    type="number"
                    step="any"
                    min="0.0001"
                    value={receivedAmount}
                    onChange={(e) => setReceivedAmount(e.target.value)}
                    placeholder="e.g. 92.86"
                    className={fieldCls}
                  />
                </div>
                <div>
                  <label htmlFor="tm-rec-asset" className={lblCls}>
                    Asset
                  </label>
                  <select
                    id="tm-rec-asset"
                    value={receivedAsset}
                    onChange={(e) => setReceivedAsset(e.target.value as FundingReceivedAsset)}
                    className={fieldCls}
                  >
                    {FUNDING_ASSETS.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="tm-spot" className={lblCls}>
                    Spot USD/MAD (optional)
                  </label>
                  <input
                    id="tm-spot"
                    type="number"
                    step="any"
                    min="0.01"
                    value={spotRateInput}
                    onChange={(e) => setSpotRateInput(e.target.value)}
                    placeholder={`Live spot ${defaultSpot.toFixed(2)}`}
                    className={fieldCls}
                  />
                </div>
                <div>
                  <label htmlFor="tm-order-id" className={lblCls}>
                    Order ID (optional)
                  </label>
                  <input
                    id="tm-order-id"
                    type="text"
                    value={externalOrderId}
                    onChange={(e) => setExternalOrderId(e.target.value)}
                    placeholder="Binance P2P order #"
                    className={fieldCls}
                  />
                </div>
              </div>

              {preview && (
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-[11px] grid grid-cols-3 gap-2 tabular-nums">
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Effective rate</div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {preview.effectiveRateMad.toFixed(2)} MAD/{receivedAsset === 'EUR' ? 'USD' : receivedAsset}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Spot expected</div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {formatUsdExact(preview.spotExpectedUsd, 2)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-slate-500 dark:text-slate-400">FX gap</div>
                    <div
                      className={`font-semibold ${
                        preview.gapUsd < -0.005
                          ? 'text-amber-600 dark:text-amber-400'
                          : preview.gapUsd > 0.005
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {formatSignedUsdExact(preview.gapUsd, 2)} ({formatSignedPct(preview.gapPct, 1)})
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div>
          <label htmlFor="tm-notes" className={lblCls}>
            Notes
          </label>
          <input id="tm-notes" type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional memo" className={fieldCls} />
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <button type="button" onClick={onClose} className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200">
            Cancel
          </button>
          <button type="submit" disabled={submitting} className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-xs font-medium text-white disabled:opacity-50">
            {submitting ? 'Transferring...' : direction === 'deposit' ? 'Confirm Deposit' : 'Confirm Withdrawal'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
};

/* ============================================================================
 * 4. ReconcileModal
 * ============================================================================ */
interface ReconcileModalProps {
  draft: ReconcileModalDraft;
  onClose: () => void;
  onConfirm: (payload: { walletId: string; targetBalanceMad: number; notes?: string }) => Promise<void>;
}

export const ReconcileModal: React.FC<ReconcileModalProps> = ({ draft, onClose, onConfirm }) => {
  const [target, setTarget] = useState(
    String(
      draft.suggestedBalanceMad !== undefined
        ? Number(draft.suggestedBalanceMad.toFixed(2))
        : Number(draft.currentBalanceMad.toFixed(2))
    )
  );
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsed = Number(target);
  const delta = Number.isFinite(parsed) ? parsed - draft.currentBalanceMad : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setError('Enter a valid non-negative balance.');
      return;
    }
    setSubmitting(true);
    try {
      await onConfirm({
        walletId: draft.walletId,
        targetBalanceMad: parsed,
        notes: notes.trim() || undefined,
      });
      onClose();
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to reconcile wallet.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell
      title={`Reconcile ${draft.walletName}`}
      subtitle="Align recorded ledger cash with your real broker balance. Net Capital Contributed, monthly income, and Safe-to-Spend remain unchanged."
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        <div className="flex justify-between items-center text-xs bg-slate-50 dark:bg-slate-950 rounded-lg px-3 py-2.5 border border-slate-200 dark:border-slate-800 tabular-nums">
          <span className="text-slate-500 dark:text-slate-400">Current recorded balance</span>
          <strong className="text-slate-900 dark:text-slate-100">
            {formatMad(draft.currentBalanceMad, 2)}
          </strong>
        </div>

        <div>
          <label htmlFor="rm-target" className={lblCls}>
            Actual Live Cash Balance (MAD) *
          </label>
          <input
            id="rm-target"
            type="number"
            step="any"
            min="0"
            required
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            className={fieldCls}
          />
          <p className="mt-1.5 text-xs tabular-nums text-slate-500 dark:text-slate-400">
            Adjustment:{' '}
            <strong
              className={
                delta > 0.005
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : delta < -0.005
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-slate-700 dark:text-slate-300'
              }
            >
              {delta >= 0 ? '+' : ''}
              {formatMad(delta, 2)}
            </strong>
          </p>
        </div>

        <div>
          <label htmlFor="rm-notes" className={lblCls}>
            Reason / Notes
          </label>
          <input
            id="rm-notes"
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. FX conversion spread or broker interest"
            className={fieldCls}
          />
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <button type="button" onClick={onClose} className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200">
            Cancel
          </button>
          <button type="submit" disabled={submitting} className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-xs font-medium text-white disabled:opacity-50">
            {submitting ? 'Reconciling...' : 'Post Reconciliation'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
};

/* ============================================================================
 * 5. NewBrokerageModal
 * ============================================================================ */
interface NewBrokerageModalProps {
  onClose: () => void;
  onCreate: (payload: {
    name: string;
    type: 'Investment';
    accountSubtype: 'Brokerage' | 'CryptoExchange';
    initialBalance: number;
  }) => Promise<void>;
}

export const NewBrokerageModal: React.FC<NewBrokerageModalProps> = ({ onClose, onCreate }) => {
  const [name, setName] = useState('');
  const [accountSubtype, setAccountSubtype] = useState<'Brokerage' | 'CryptoExchange'>('Brokerage');
  const [opening, setOpening] = useState('0');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('Account name is required.');
      return;
    }
    const bal = Number(opening || 0);
    if (!Number.isFinite(bal) || bal < 0) {
      setError('Opening balance must be 0 or greater.');
      return;
    }
    setSubmitting(true);
    try {
      await onCreate({
        name: name.trim(),
        type: 'Investment',
        accountSubtype,
        initialBalance: bal,
      });
      onClose();
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to create investment account.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell
      title="New Investment Account"
      subtitle="Excluded from daily Safe-to-Spend; linked directly to your portfolio and ledger."
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}
        <div>
          <label htmlFor="nb-name" className={lblCls}>
            Account Name *
          </label>
          <input
            id="nb-name"
            type="text"
            required
            value={name}
            onChange={(e) => {
              const nextName = e.target.value;
              setName(nextName);
              if (/binance|crypto|usdt|ledger|coinbase|kraken|bybit/i.test(nextName)) {
                setAccountSubtype('CryptoExchange');
              }
            }}
            placeholder="Interactive Brokers, Attijari Bourse, Binance Spot..."
            className={fieldCls}
          />
        </div>
        <div>
          <label htmlFor="nb-subtype" className={lblCls}>
            Investment Account Type
          </label>
          <select
            id="nb-subtype"
            value={accountSubtype}
            onChange={(e) => setAccountSubtype(e.target.value as 'Brokerage' | 'CryptoExchange')}
            className={fieldCls}
          >
            <option value="Brokerage">Investment &amp; Brokerage (Stocks, ETFs, Funds)</option>
            <option value="CryptoExchange">Crypto Exchange / Wallet (Binance, Stablecoins)</option>
          </select>
        </div>
        <div>
          <label htmlFor="nb-open" className={lblCls}>
            Opening Cash Balance (MAD)
          </label>
          <input id="nb-open" type="number" step="any" min="0" value={opening} onChange={(e) => setOpening(e.target.value)} className={fieldCls} />
        </div>
        <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <button type="button" onClick={onClose} className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200">
            Cancel
          </button>
          <button type="submit" disabled={submitting} className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-xs font-medium text-white disabled:opacity-50">
            {submitting ? 'Creating...' : 'Create Account'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
};

/* ============================================================================
 * 6. DividendEventModal
 * ============================================================================ */
interface DividendEventModalProps {
  positions: StockPosition[];
  onClose: () => void;
  onCreate: (payload: Partial<DividendEventRecord>) => Promise<void>;
}

export const DividendEventModal: React.FC<DividendEventModalProps> = ({
  positions,
  onClose,
  onCreate,
}) => {
  const [ticker, setTicker] = useState(positions[0]?.ticker || '');
  const [companyName, setCompanyName] = useState(positions[0]?.companyName || '');
  const [paymentDate, setPaymentDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [dps, setDps] = useState('');
  const [shares, setShares] = useState(positions[0]?.sharesNum ? String(positions[0].sharesNum) : '');
  const [currency, setCurrency] = useState(positions[0]?.currency || 'USD');
  const [tax, setTax] = useState('0');
  const [status, setStatus] = useState<'paid' | 'confirmed' | 'estimated' | 'manual'>('paid');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!ticker.trim() || !paymentDate) {
      setError('Ticker and payment date are required.');
      return;
    }
    setSubmitting(true);
    try {
      const matched = positions.find((p) => p.ticker.toUpperCase() === ticker.trim().toUpperCase());
      await onCreate({
        positionId: matched?.source !== 'binance' ? matched?.id : null,
        ticker: ticker.trim().toUpperCase(),
        companyName: companyName.trim() || matched?.companyName || ticker.trim().toUpperCase(),
        paymentDate,
        dividendPerShare: Number(dps || 0),
        eligibleShares: Number(shares || 0),
        currency,
        withholdingTax: Number(tax || 0),
        status,
        notes: notes.trim() || undefined,
      });
      onClose();
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to save dividend event.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell title="Log Dividend Event" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-3">
        {error && (
          <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="de-ticker" className={lblCls}>
              Ticker *
            </label>
            <input id="de-ticker" type="text" required value={ticker} onChange={(e) => setTicker(e.target.value.toUpperCase())} className={fieldCls} />
          </div>
          <div>
            <label htmlFor="de-date" className={lblCls}>
              Payment Date *
            </label>
            <input id="de-date" type="date" required value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} className={fieldCls} />
          </div>
        </div>
        <div>
          <label htmlFor="de-name" className={lblCls}>
            Company Name
          </label>
          <input id="de-name" type="text" value={companyName} onChange={(e) => setCompanyName(e.target.value)} className={fieldCls} />
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div>
            <label htmlFor="de-dps" className={lblCls}>
              Div / Share *
            </label>
            <input id="de-dps" type="number" step="any" min="0" required value={dps} onChange={(e) => setDps(e.target.value)} className={fieldCls} />
          </div>
          <div>
            <label htmlFor="de-sh" className={lblCls}>
              Shares *
            </label>
            <input id="de-sh" type="number" step="any" min="0" required value={shares} onChange={(e) => setShares(e.target.value)} className={fieldCls} />
          </div>
          <div>
            <label htmlFor="de-cur" className={lblCls}>
              Currency
            </label>
            <select id="de-cur" value={currency} onChange={(e) => setCurrency(e.target.value)} className={fieldCls}>
              <option value="USD">USD</option>
              <option value="MAD">MAD</option>
              <option value="EUR">EUR</option>
            </select>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="de-tax" className={lblCls}>
              Withholding Tax
            </label>
            <input id="de-tax" type="number" step="any" min="0" value={tax} onChange={(e) => setTax(e.target.value)} className={fieldCls} />
          </div>
          <div>
            <label htmlFor="de-status" className={lblCls}>
              Status
            </label>
            <select id="de-status" value={status} onChange={(e) => setStatus(e.target.value as any)} className={fieldCls}>
              <option value="paid">Paid</option>
              <option value="confirmed">Confirmed</option>
              <option value="estimated">Estimated</option>
              <option value="manual">Manual</option>
            </select>
          </div>
        </div>
        <div>
          <label htmlFor="de-notes" className={lblCls}>
            Notes
          </label>
          <input id="de-notes" type="text" value={notes} onChange={(e) => setNotes(e.target.value)} className={fieldCls} />
        </div>
        <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <button type="button" onClick={onClose} className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200">
            Cancel
          </button>
          <button type="submit" disabled={submitting} className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-xs font-medium text-white disabled:opacity-50">
            {submitting ? 'Saving...' : 'Save Event'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
};

/* ============================================================================
 * 7. FundingReceiptModal (Record / Edit / Clear actual P2P/FX receipt on a transfer)
 * ============================================================================ */
interface FundingReceiptModalProps {
  draft: FundingReceiptModalDraft;
  usdToMad: number;
  eurToMad?: number;
  unmatchedP2pOrders?: UnmatchedP2pOrder[];
  onClose: () => void;
  onSave: (
    transactionId: string,
    payload: {
      channel: FundingChannel;
      receivedAmount: number;
      receivedAsset: FundingReceivedAsset;
      spotUsdToMad?: number;
      externalOrderId?: string;
      notes?: string;
    }
  ) => Promise<void>;
  onClear: (transactionId: string) => Promise<void>;
}

export const FundingReceiptModal: React.FC<FundingReceiptModalProps> = ({
  draft,
  usdToMad,
  eurToMad,
  unmatchedP2pOrders = [],
  onClose,
  onSave,
  onClear,
}) => {
  const { flow } = draft;
  const isWithdrawal = flow.direction === 'WITHDRAWAL_TO_BANK';
  const expectedSide = isWithdrawal ? 'SELL' : 'BUY';
  const linkableP2pOrders = unmatchedP2pOrders.filter((u) => u.order.tradeType === expectedSide);
  const isManual = flow.fundingSource === 'manual_receipt';
  const isAutoP2p = flow.fundingSource === 'binance_p2p';
  const defaultAsset = FUNDING_ASSETS.includes(flow.actualReceivedAsset as FundingReceivedAsset)
    ? (flow.actualReceivedAsset as FundingReceivedAsset)
    : 'USDT';

  const [channel, setChannel] = useState<FundingChannel>(flow.fundingChannel || 'P2P');
  const [receivedAmount, setReceivedAmount] = useState(
    flow.actualReceivedAmount !== null && flow.actualReceivedAmount !== undefined
      ? String(flow.actualReceivedAmount)
      : ''
  );
  const [receivedAsset, setReceivedAsset] = useState<FundingReceivedAsset>(defaultAsset);
  const [spotRateInput, setSpotRateInput] = useState(
    isManual && flow.spotRateUsed && Math.abs(flow.spotRateUsed - usdToMad) > 0.0005
      ? String(Number(flow.spotRateUsed.toFixed(4)))
      : ''
  );
  const [externalOrderId, setExternalOrderId] = useState(flow.externalOrderId || '');
  const [notes, setNotes] = useState(flow.fundingNotes || '');
  const [submitting, setSubmitting] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const defaultSpot = usdToMad > 0 ? usdToMad : 9.95;
  const parsedRec = Number(receivedAmount);
  const parsedSpot = spotRateInput.trim() ? Number(spotRateInput) : defaultSpot;
  const preview = computeReceiptPreview({
    amountMad: Math.abs(flow.amountMad),
    receivedAmount: receivedAmount.trim() ? parsedRec : 0,
    receivedAsset,
    spotUsdToMad: Number.isFinite(parsedSpot) && parsedSpot > 0 ? parsedSpot : defaultSpot,
    eurToMad,
    isWithdrawal,
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!receivedAmount.trim() || !Number.isFinite(parsedRec) || parsedRec <= 0) {
      setError(`Enter a valid ${isWithdrawal ? 'sold' : 'received'} amount greater than 0.`);
      return;
    }
    const hasSpotOverride = spotRateInput.trim() !== '';
    if (hasSpotOverride && (!Number.isFinite(parsedSpot) || parsedSpot <= 0)) {
      setError('Spot USD/MAD rate must be greater than 0.');
      return;
    }
    setSubmitting(true);
    try {
      await onSave(flow.id, {
        channel,
        receivedAmount: parsedRec,
        receivedAsset,
        spotUsdToMad: hasSpotOverride ? parsedSpot : undefined,
        externalOrderId: externalOrderId.trim() || undefined,
        notes: notes.trim() || undefined,
      });
      onClose();
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to save P2P receipt.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleClear = async () => {
    setError(null);
    setClearing(true);
    try {
      await onClear(flow.id);
      onClose();
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to clear P2P receipt.'));
    } finally {
      setClearing(false);
    }
  };

  return (
    <ModalShell
      title={isManual ? 'Edit P2P / FX Receipt' : 'Record P2P / FX Receipt'}
      subtitle="Your bank wallet transfer stays exact in MAD. Only the real conversion receipt and FX gap are updated."
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {error && (
          <div
            role="alert"
            className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300"
          >
            {error}
          </div>
        )}

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-xs space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-500 dark:text-slate-400">
              {formatShortDate(flow.createdAt)} · {flow.sourceWalletName}
              {flow.destinationWalletName ? ` → ${flow.destinationWalletName}` : ''}
            </span>
            <strong className="text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
              {formatMad(Math.abs(flow.amountMad), 2)}
            </strong>
          </div>
          {isAutoP2p && (
            <p className="text-[11px] text-indigo-600 dark:text-indigo-400">
              Auto-matched from Binance P2P{flow.externalOrderId ? ` (#${flow.externalOrderId})` : ''}.
              Saving overrides the auto-matched values.
            </p>
          )}
        </div>

        {linkableP2pOrders.length > 0 && (
          <div>
            <label htmlFor="fr-link-p2p" className={lblCls}>
              Link an unmatched Binance P2P order (optional)
            </label>
            <select
              id="fr-link-p2p"
              value={externalOrderId}
              onChange={(e) => {
                const chosen = linkableP2pOrders.find((u) => u.order.orderNumber === e.target.value);
                if (!chosen) return;
                setChannel('P2P');
                setReceivedAmount(String(chosen.order.netCryptoAmount));
                if (FUNDING_ASSETS.includes(chosen.order.asset as FundingReceivedAsset)) {
                  setReceivedAsset(chosen.order.asset as FundingReceivedAsset);
                }
                setExternalOrderId(chosen.order.orderNumber);
              }}
              className={fieldCls}
            >
              <option value="">Choose a synced P2P order to auto-fill…</option>
              {linkableP2pOrders.map((u) => (
                <option key={u.order.orderNumber} value={u.order.orderNumber}>
                  {formatShortDate(u.order.createdAt)} · {formatMad(u.order.fiatAmount, 0)} →{' '}
                  {u.order.netCryptoAmount} {u.order.asset} (@ {u.order.unitPrice.toFixed(2)} MAD)
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label htmlFor="fr-channel" className={lblCls}>
              Channel
            </label>
            <select
              id="fr-channel"
              value={channel}
              onChange={(e) => setChannel(e.target.value as FundingChannel)}
              className={fieldCls}
            >
              {FUNDING_CHANNELS.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="fr-amount" className={lblCls}>
              {isWithdrawal ? 'Amount Sold *' : 'Actual Received *'}
            </label>
            <input
              id="fr-amount"
              type="number"
              step="any"
              min="0.0001"
              value={receivedAmount}
              onChange={(e) => setReceivedAmount(e.target.value)}
              placeholder="e.g. 92.86"
              className={fieldCls}
            />
          </div>
          <div>
            <label htmlFor="fr-asset" className={lblCls}>
              Asset
            </label>
            <select
              id="fr-asset"
              value={receivedAsset}
              onChange={(e) => setReceivedAsset(e.target.value as FundingReceivedAsset)}
              className={fieldCls}
            >
              {FUNDING_ASSETS.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="fr-spot" className={lblCls}>
              Spot USD/MAD on transfer date (optional)
            </label>
            <input
              id="fr-spot"
              type="number"
              step="any"
              min="0.01"
              value={spotRateInput}
              onChange={(e) => setSpotRateInput(e.target.value)}
              placeholder={`Current spot ${defaultSpot.toFixed(2)}`}
              className={fieldCls}
            />
          </div>
          <div>
            <label htmlFor="fr-order" className={lblCls}>
              Order ID (optional)
            </label>
            <input
              id="fr-order"
              type="text"
              value={externalOrderId}
              onChange={(e) => setExternalOrderId(e.target.value)}
              placeholder="Binance P2P order #"
              className={fieldCls}
            />
          </div>
        </div>

        {preview && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 px-3.5 py-2.5 text-xs grid grid-cols-3 gap-2 tabular-nums">
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Effective rate</div>
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                {preview.effectiveRateMad.toFixed(2)} MAD/{receivedAsset === 'EUR' ? 'USD' : receivedAsset}
              </div>
              <div className="text-[10px] text-slate-400">
                Spot {preview.spot.toFixed(2)} MAD
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Spot expected</div>
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                {formatUsdExact(preview.spotExpectedUsd, 2)}
              </div>
            </div>
            <div className="text-right">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">FX gap</div>
              <div
                className={`font-semibold ${
                  preview.gapUsd < -0.005
                    ? 'text-amber-600 dark:text-amber-400'
                    : preview.gapUsd > 0.005
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-700 dark:text-slate-300'
                }`}
              >
                {formatSignedUsdExact(preview.gapUsd, 2)}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                {preview.gapMad >= 0 ? '+' : ''}
                {formatMad(preview.gapMad, 2)} · {formatSignedPct(preview.gapPct, 1)}
              </div>
            </div>
          </div>
        )}

        <div>
          <label htmlFor="fr-notes" className={lblCls}>
            Notes (optional)
          </label>
          <input
            id="fr-notes"
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. CIH bank transfer, merchant quote"
            className={fieldCls}
          />
        </div>

        <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div>
            {isManual && (
              <button
                type="button"
                disabled={submitting || clearing}
                onClick={() => void handleClear()}
                className="inline-flex items-center gap-1 h-9 px-3 rounded-lg border border-rose-200 dark:border-rose-900/70 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {clearing ? 'Clearing...' : 'Clear Receipt'}
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || clearing}
              className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-xs font-medium text-white disabled:opacity-50"
            >
              {submitting ? 'Saving...' : 'Save Receipt'}
            </button>
          </div>
        </div>
      </form>
    </ModalShell>
  );
};
