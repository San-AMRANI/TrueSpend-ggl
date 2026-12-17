import type { HoldingsChartMode } from '../types/index.js';

export type CandlePatternKind =
  | 'bullish_engulfing'
  | 'bearish_engulfing'
  | 'hammer'
  | 'shooting_star'
  | 'doji';

export interface OhlcPointLike {
  open: number;
  high: number;
  low: number;
  close: number;
  value?: number;
}

export interface ComputedCandleFields {
  candleOpen: number;
  candleHigh: number;
  candleLow: number;
  candleClose: number;
  /** Tuple [low, high] passed to Recharts <Bar dataKey="candleRange" /> */
  candleRange: [number, number];
  isBullish: boolean;
  isDoji: boolean;
  candleChangePct: number;
  candlePattern: CandlePatternKind | null;
}

export function formatCandlePatternLabel(pattern: CandlePatternKind | null | undefined): string | null {
  switch (pattern) {
    case 'bullish_engulfing':
      return 'Bullish Engulfing';
    case 'bearish_engulfing':
      return 'Bearish Engulfing';
    case 'hammer':
      return 'Hammer';
    case 'shooting_star':
      return 'Shooting Star';
    case 'doji':
      return 'Doji';
    default:
      return null;
  }
}

/**
 * Maps a raw price level into the active chart Y-axis coordinate space
 * (`price`, `pct_from_cost`, or `pct_change`).
 */
export function mapOhlcPriceToDisplay(
  price: number,
  mode: HoldingsChartMode,
  baseRef: number | null
): number {
  if (!Number.isFinite(price)) return 0;
  if (mode === 'price' || !baseRef || !Number.isFinite(baseRef) || baseRef <= 0) {
    return price;
  }
  return ((price - baseRef) / baseRef) * 100;
}

/**
 * Classifies single-bar and two-bar classical candlestick reversal / indecision patterns.
 */
export function detectCandlePattern(
  curr: { open: number; high: number; low: number; close: number },
  prev?: { open: number; high: number; low: number; close: number } | null
): CandlePatternKind | null {
  const range = curr.high - curr.low;
  if (!Number.isFinite(range) || range <= 0) return null;

  const body = Math.abs(curr.close - curr.open);
  const bodyRatio = body / range;
  const upperWick = curr.high - Math.max(curr.open, curr.close);
  const lowerWick = Math.min(curr.open, curr.close) - curr.low;

  if (bodyRatio <= 0.08) {
    return 'doji';
  }

  if (prev) {
    const prevRange = prev.high - prev.low;
    const prevBody = Math.abs(prev.close - prev.open);
    const prevBullish = prev.close >= prev.open;
    const currBullish = curr.close >= curr.open;
    if (prevRange > 0 && prevBody / prevRange >= 0.25 && bodyRatio >= 0.45) {
      if (!prevBullish && currBullish && curr.open <= prev.close && curr.close >= prev.open && body > prevBody) {
        return 'bullish_engulfing';
      }
      if (prevBullish && !currBullish && curr.open >= prev.close && curr.close <= prev.open && body > prevBody) {
        return 'bearish_engulfing';
      }
    }
  }

  if (bodyRatio <= 0.35 && lowerWick >= body * 2 && upperWick <= body * 0.6) {
    return 'hammer';
  }
  if (bodyRatio <= 0.35 && upperWick >= body * 2 && lowerWick <= body * 0.6) {
    return 'shooting_star';
  }

  return null;
}

/**
 * Enriches an array of OHLC points with display-space candle coordinates and pattern badges.
 */
export function enrichPointsWithCandles<T extends OhlcPointLike>(
  points: readonly T[],
  options?: {
    mode?: HoldingsChartMode;
    avgCostRef?: number | null;
  }
): Array<T & ComputedCandleFields> {
  const mode: HoldingsChartMode = options?.mode ?? 'price';
  const firstClose = points.length > 0 && Number.isFinite(points[0].close) && points[0].close > 0
    ? points[0].close
    : null;
  const baseRef =
    mode === 'pct_from_cost'
      ? options?.avgCostRef && options.avgCostRef > 0
        ? options.avgCostRef
        : firstClose
      : mode === 'pct_change'
      ? firstClose
      : null;

  return points.map((pt, idx) => {
    const rawOpen = Number.isFinite(pt.open) && pt.open > 0 ? pt.open : pt.close;
    const rawClose = Number.isFinite(pt.close) && pt.close > 0 ? pt.close : rawOpen;
    const rawHigh = Math.max(
      Number.isFinite(pt.high) && pt.high > 0 ? pt.high : rawClose,
      rawOpen,
      rawClose
    );
    const rawLow = Math.min(
      Number.isFinite(pt.low) && pt.low > 0 ? pt.low : rawClose,
      rawOpen,
      rawClose
    );

    const candleOpen = mapOhlcPriceToDisplay(rawOpen, mode, baseRef);
    const candleClose = mapOhlcPriceToDisplay(rawClose, mode, baseRef);
    const candleHigh = mapOhlcPriceToDisplay(rawHigh, mode, baseRef);
    const candleLow = mapOhlcPriceToDisplay(rawLow, mode, baseRef);

    const lo = Math.min(candleLow, candleHigh, candleOpen, candleClose);
    const hi = Math.max(candleLow, candleHigh, candleOpen, candleClose);
    const prevPt = idx > 0 ? points[idx - 1] : null;

    const pattern = detectCandlePattern(
      { open: rawOpen, high: rawHigh, low: rawLow, close: rawClose },
      prevPt
        ? {
            open: Number.isFinite(prevPt.open) && prevPt.open > 0 ? prevPt.open : prevPt.close,
            high: Math.max(prevPt.high || prevPt.close, prevPt.open || prevPt.close, prevPt.close),
            low: Math.min(prevPt.low || prevPt.close, prevPt.open || prevPt.close, prevPt.close),
            close: prevPt.close,
          }
        : null
    );

    const range = rawHigh - rawLow;
    const body = Math.abs(rawClose - rawOpen);
    const isDoji = range > 0 ? body / range <= 0.08 : rawOpen === rawClose;
    const candleChangePct = rawOpen > 0 ? ((rawClose - rawOpen) / rawOpen) * 100 : 0;

    return {
      ...pt,
      candleOpen,
      candleHigh: hi,
      candleLow: lo,
      candleClose,
      candleRange: [lo, hi] as [number, number],
      isBullish: rawClose >= rawOpen,
      isDoji,
      candleChangePct,
      candlePattern: pattern,
    };
  });
}

/**
 * Computes a padded Y-axis domain that comfortably fits all candlestick wicks
 * plus any optional reference price levels.
 */
export function computeCandlestickDomain(
  candles: readonly Pick<ComputedCandleFields, 'candleLow' | 'candleHigh'>[],
  extraLevels: readonly number[] = [],
  padRatio = 0.06
): [number, number] {
  let minVal = Infinity;
  let maxVal = -Infinity;

  for (const c of candles) {
    if (Number.isFinite(c.candleLow) && c.candleLow < minVal) minVal = c.candleLow;
    if (Number.isFinite(c.candleHigh) && c.candleHigh > maxVal) maxVal = c.candleHigh;
  }
  for (const lvl of extraLevels) {
    if (Number.isFinite(lvl)) {
      if (lvl < minVal) minVal = lvl;
      if (lvl > maxVal) maxVal = lvl;
    }
  }

  if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) {
    return [0, 100];
  }
  const span = maxVal - minVal;
  const pad = span > 0 ? span * padRatio : Math.max(Math.abs(maxVal) * 0.05, 1);
  return [minVal - pad, maxVal + pad];
}
