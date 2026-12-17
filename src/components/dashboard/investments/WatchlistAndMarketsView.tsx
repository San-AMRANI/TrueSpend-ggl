import React, { useEffect, useMemo, useState } from 'react';
import { Calculator, Pencil, Plus, Search, Trash2, Check } from 'lucide-react';
import type { InvestmentsData, StockCatalogItem, StockPosition } from '../../../types';
import { computeTradePlanSignal } from '../../../lib/stockPortfolioEngine';
import {
  DisplayCurrency,
  HelperPrefill,
  PositionModalDraft,
  formatDisplay,
  formatNative,
  formatSignedPct,
  maskIfPrivate,
  signedTextClass,
  toNullableNumber,
  toneTextClass,
} from './formatters';
import { StockLogo, formatAssetPrimaryLabel } from './StockLogo';

interface WatchlistAndMarketsViewProps {
  data: InvestmentsData;
  displayCurrency: DisplayCurrency;
  isPrivacyMode: boolean;
  onSearchStocks: (q: string) => Promise<StockCatalogItem[]>;
  onInspectSymbol: (symbol: string) => void;
  onOpenPositionModal: (draft: PositionModalDraft) => void;
  onQuickAddWatchlist: (item: StockCatalogItem) => Promise<void>;
  onDeletePosition: (id: string) => Promise<void>;
  onOpenOrderForTicker: (ticker: string, price?: number, positionId?: string) => void;
  onOpenHelper: (prefill: HelperPrefill) => void;
}

type MarketFilter = 'ALL' | 'US' | 'ETF' | 'BVC';

export const WatchlistAndMarketsView: React.FC<WatchlistAndMarketsViewProps> = ({
  data,
  displayCurrency,
  isPrivacyMode,
  onSearchStocks,
  onInspectSymbol,
  onOpenPositionModal,
  onQuickAddWatchlist,
  onDeletePosition,
  onOpenOrderForTicker,
  onOpenHelper,
}) => {
  const [query, setQuery] = useState('');
  const [marketFilter, setMarketFilter] = useState<MarketFilter>('ALL');
  const [sectorFilter, setSectorFilter] = useState<string>('ALL');
  const [searchResults, setSearchResults] = useState<StockCatalogItem[] | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [addingTicker, setAddingTicker] = useState<string | null>(null);

  const usdToMad = data.rates?.USD_TO_MAD || 9.95;
  const watchlist = data.watchlistPositions || [];
  const catalog = data.catalog || [];

  const heldSet = useMemo(
    () =>
      new Set(
        data.positions
          .filter((p) => !p.isWatchlistOnly && p.sharesNum > 0)
          .map((p) => p.ticker.toUpperCase())
      ),
    [data.positions]
  );
  const watchSet = useMemo(
    () => new Set(watchlist.map((p) => p.ticker.toUpperCase())),
    [watchlist]
  );

  const sectors = useMemo(() => {
    const s = new Set<string>();
    for (const item of catalog) {
      if (item.sector && item.market !== 'CRYPTO') s.add(item.sector);
    }
    return ['ALL', ...Array.from(s).sort()];
  }, [catalog]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setSearchResults(null);
      setIsSearching(false);
      return;
    }
    let cancelled = false;
    setIsSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await onSearchStocks(trimmed);
        if (!cancelled) setSearchResults(Array.isArray(res) ? res : []);
      } catch {
        if (!cancelled) setSearchResults([]);
      } finally {
        if (!cancelled) setIsSearching(false);
      }
    }, 320);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, onSearchStocks]);

  const displayedCatalog = useMemo(() => {
    const source = searchResults !== null ? searchResults : catalog;
    return source
      .filter((item) => {
        if (marketFilter === 'ALL') {
          if (item.market === 'CRYPTO' && searchResults === null) return false;
        } else if (item.market !== marketFilter) {
          return false;
        }
        if (sectorFilter !== 'ALL' && item.sector !== sectorFilter) return false;
        return true;
      })
      .slice(0, 40);
  }, [searchResults, catalog, marketFilter, sectorFilter]);

  const handleQuickWatch = async (item: StockCatalogItem) => {
    setAddingTicker(item.ticker);
    try {
      await onQuickAddWatchlist(item);
    } finally {
      setAddingTicker(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Tracked Watchlist */}
      <div className="ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Watchlist ({watchlist.length})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Set target buy prices and track entry zones before deploying cash
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenPositionModal({ mode: 'create', isWatchlistOnly: true })}
            className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-xs font-medium text-white whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Ticker
          </button>
        </div>

        {watchlist.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            No stocks on your watchlist yet. Add one above or pick from the market catalog below.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/80 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pl-4 pr-3">Ticker</th>
                  <th className="py-2.5 px-3 text-right">Current Price</th>
                  <th className="py-2.5 px-3 text-right">Target Buy</th>
                  <th className="py-2.5 px-3">Signal</th>
                  <th className="py-2.5 px-3 hidden md:table-cell">Thesis</th>
                  <th className="py-2.5 pl-3 pr-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {watchlist.map((pos: StockPosition) => {
                  const signal = computeTradePlanSignal({ ...pos, isWatchlistOnly: true });
                  const targetNum = toNullableNumber(pos.targetPrice ?? pos.targetPriceNum);
                  const label = formatAssetPrimaryLabel(pos.companyName, pos.ticker);
                  return (
                    <tr
                      key={pos.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-2.5 pl-4 pr-3">
                        <button
                          type="button"
                          onClick={() => onInspectSymbol(pos.ticker)}
                          className="flex items-center gap-2.5 text-left group min-w-0"
                        >
                          <StockLogo
                            symbol={pos.rawHeldTicker || pos.ticker}
                            companyName={pos.companyName}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 dark:text-slate-100 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 truncate max-w-[190px]">
                              {label.primary}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[190px]">
                              {label.secondary ? `${label.secondary} · ` : ''}{pos.market}
                            </div>
                          </div>
                        </button>
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {formatNative(pos.currentPriceNum, pos.currency)}
                        </div>
                        {pos.change24hPercent !== 0 && (
                          <div className={`text-[11px] ${signedTextClass(pos.change24hPercent)}`}>
                            {formatSignedPct(pos.change24hPercent)}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                        {targetNum ? formatNative(targetNum, pos.currency) : '—'}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className={`font-medium ${toneTextClass(signal.tone)}`}>
                          {signal.label}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {signal.detail}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 hidden md:table-cell text-slate-500 dark:text-slate-400 max-w-[240px] truncate">
                        {pos.convictionThesis || '—'}
                      </td>
                      <td className="py-2.5 pl-3 pr-4 text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              onOpenOrderForTicker(pos.ticker, pos.currentPriceNum, pos.id)
                            }
                            className="font-medium text-emerald-600 dark:text-emerald-400 hover:underline whitespace-nowrap"
                          >
                            Buy
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onOpenHelper({ tool: 'sizer', ticker: pos.ticker, positionId: pos.id })
                            }
                            aria-label={`Size ${pos.ticker}`}
                            title="Open Position Sizer"
                            className="p-1 text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400"
                          >
                            <Calculator className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenPositionModal({ mode: 'edit', position: pos })}
                            aria-label={`Edit ${pos.ticker}`}
                            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void onDeletePosition(pos.id)}
                            aria-label={`Remove ${pos.ticker} from watchlist`}
                            className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Market Search & Curated Discovery */}
      <div className="ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Market Discovery
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Search US equities, global ETFs, and Casablanca BVC stocks
              </p>
            </div>
            <div className="relative w-full sm:w-72">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search ticker or company (e.g. AAPL, VOO, ATW)..."
                aria-label="Search market catalog"
                className="h-9 w-full pl-8 pr-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-0.5 text-xs">
              {(['ALL', 'US', 'ETF', 'BVC'] as MarketFilter[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMarketFilter(m)}
                  className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap shrink-0 ${
                    marketFilter === m
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {m === 'ALL' ? 'All Equities' : m}
                </button>
              ))}
            </div>

            <select
              value={sectorFilter}
              onChange={(e) => setSectorFilter(e.target.value)}
              aria-label="Filter by sector"
              className="h-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-700 dark:text-slate-200"
            >
              {sectors.map((sec) => (
                <option key={sec} value={sec}>
                  {sec === 'ALL' ? 'All Sectors' : sec}
                </option>
              ))}
            </select>

            {isSearching && (
              <span className="text-xs text-slate-400">Searching...</span>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50/80 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pl-4 pr-3">Instrument</th>
                <th className="py-2.5 px-3 hidden sm:table-cell">Sector</th>
                <th className="py-2.5 px-3 text-right">Reference Price</th>
                <th className="py-2.5 px-3 text-right hidden md:table-cell">In {displayCurrency}</th>
                <th className="py-2.5 px-3 text-right hidden lg:table-cell">Div Yield</th>
                <th className="py-2.5 pl-3 pr-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              {displayedCatalog.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500 dark:text-slate-400">
                    No matching instruments found.{' '}
                    {query.trim() && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenPositionModal({
                            mode: 'create',
                            ticker: query.trim().toUpperCase(),
                            isWatchlistOnly: true,
                          })
                        }
                        className="text-indigo-600 dark:text-indigo-400 font-medium hover:underline"
                      >
                        Add {query.trim().toUpperCase()} manually
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                displayedCatalog.map((item) => {
                  const key = item.ticker.toUpperCase();
                  const isHeld = heldSet.has(key);
                  const isWatched = watchSet.has(key);
                  const label = formatAssetPrimaryLabel(item.companyName, item.ticker);
                  return (
                    <tr
                      key={`${item.ticker}-${item.market}`}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-2.5 pl-4 pr-3">
                        <button
                          type="button"
                          onClick={() => onInspectSymbol(item.ticker)}
                          className="flex items-center gap-2.5 text-left group min-w-0"
                        >
                          <StockLogo symbol={item.ticker} companyName={item.companyName} size="sm" />
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 dark:text-slate-100 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 truncate max-w-[220px]">
                              {label.primary}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[220px]">
                              {label.secondary ? `${label.secondary} · ` : ''}{item.market}
                            </div>
                          </div>
                        </button>
                      </td>
                      <td className="py-2.5 px-3 hidden sm:table-cell text-slate-600 dark:text-slate-400 truncate max-w-[160px]">
                        {item.sector}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {formatNative(item.price, item.currency)}
                        </div>
                        {item.change24hPercent !== 0 && (
                          <div className={`text-[11px] ${signedTextClass(item.change24hPercent)}`}>
                            {formatSignedPct(item.change24hPercent)}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right hidden md:table-cell tabular-nums text-slate-600 dark:text-slate-400">
                        {maskIfPrivate(
                          formatDisplay(item.priceInMad, displayCurrency, usdToMad, 2),
                          isPrivacyMode
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right hidden lg:table-cell tabular-nums text-slate-600 dark:text-slate-400">
                        {item.dividendYieldPercent > 0
                          ? `${item.dividendYieldPercent.toFixed(2)}%`
                          : '—'}
                      </td>
                      <td className="py-2.5 pl-3 pr-4 text-right">
                        <div className="inline-flex items-center justify-end gap-2.5">
                          <button
                            type="button"
                            onClick={() => onInspectSymbol(item.ticker)}
                            className="text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 font-medium whitespace-nowrap"
                          >
                            Inspect
                          </button>
                          {isHeld ? (
                            <span className="inline-flex items-center gap-0.5 text-slate-400 whitespace-nowrap">
                              <Check className="h-3 w-3" /> Held
                            </span>
                          ) : isWatched ? (
                            <span className="inline-flex items-center gap-0.5 text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
                              <Check className="h-3 w-3" /> Watching
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={addingTicker === item.ticker}
                              onClick={() => void handleQuickWatch(item)}
                              className="text-indigo-600 dark:text-indigo-400 hover:underline font-medium disabled:opacity-50 whitespace-nowrap"
                            >
                              {addingTicker === item.ticker ? 'Adding...' : '+ Watch'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              onOpenPositionModal({
                                mode: 'create',
                                ticker: item.ticker,
                                companyName: item.companyName,
                                market: item.market,
                                sector: item.sector,
                                currency: item.currency,
                                currentPrice: item.price,
                                annualDividendPerShare: item.annualDividendPerShare,
                                isWatchlistOnly: false,
                              })
                            }
                            className="text-emerald-600 dark:text-emerald-400 hover:underline font-medium whitespace-nowrap"
                          >
                            Buy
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
      </div>
    </div>
  );
};
