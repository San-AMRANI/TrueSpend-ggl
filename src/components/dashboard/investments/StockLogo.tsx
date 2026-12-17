import React, { useMemo, useState } from 'react';
import { getApiUrl } from '../../../lib/capacitorBridge';
import {
  getStockLogoProxyPath,
  getTickerVisualFallback,
  normalizeLogoSymbol,
} from '../../../lib/stockLogos';

// Remember failed symbols for the session so tab switches never re-request or flicker broken images
const failedLogoSymbols = new Set<string>();
const loadedLogoSymbols = new Set<string>();

export type StockLogoSize = 'xs' | 'sm' | 'md' | 'lg';

interface StockLogoProps {
  symbol: string;
  companyName?: string | null;
  size?: StockLogoSize;
  className?: string;
  shape?: 'auto' | 'rounded' | 'circle';
}

const SIZE_CLASSES: Record<StockLogoSize, { box: string; pad: string; padCrypto: string }> = {
  xs: { box: 'h-5 w-5', pad: 'p-0.5', padCrypto: 'p-0' },
  sm: { box: 'h-7 w-7', pad: 'p-0.5', padCrypto: 'p-0' },
  md: { box: 'h-8 w-8', pad: 'p-1', padCrypto: 'p-0' },
  lg: { box: 'h-10 w-10', pad: 'p-1.5', padCrypto: 'p-0' },
};

export const StockLogo: React.FC<StockLogoProps> = ({
  symbol,
  companyName,
  size = 'md',
  className = '',
  shape = 'auto',
}) => {
  const norm = useMemo(() => normalizeLogoSymbol(symbol), [symbol]);
  const fallback = useMemo(
    () => getTickerVisualFallback(symbol, companyName),
    [symbol, companyName]
  );
  const src = useMemo(() => {
    const path = getStockLogoProxyPath(norm);
    return path ? getApiUrl(path) : null;
  }, [norm]);

  const [failed, setFailed] = useState<boolean>(() => !src || failedLogoSymbols.has(norm));
  const [loaded, setLoaded] = useState<boolean>(() => Boolean(src && loadedLogoSymbols.has(norm)));

  // Reset image status when symbol prop changes on reused row nodes
  React.useEffect(() => {
    setFailed(!src || failedLogoSymbols.has(norm));
    setLoaded(Boolean(src && loadedLogoSymbols.has(norm)));
  }, [norm, src]);

  const isCircle = shape === 'circle' || (shape === 'auto' && fallback.isCrypto);
  const radiusClass = isCircle ? 'rounded-full' : size === 'xs' ? 'rounded-md' : 'rounded-lg';
  const dim = SIZE_CLASSES[size];
  const labelText = fallback.initials;
  const fontSize = labelText.length <= 1 ? 16 : labelText.length === 2 ? 13 : labelText.length === 3 ? 10 : 8.5;

  const showImage = Boolean(src && !failed);
  const titleText = companyName ? `${companyName} (${fallback.symbol})` : fallback.symbol;

  return (
    <span
      title={titleText}
      aria-hidden="true"
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden select-none ring-1 ring-slate-200/90 dark:ring-slate-700/80 ${
        showImage && loaded ? 'bg-white dark:bg-slate-100' : 'bg-transparent'
      } ${radiusClass} ${dim.box} ${className}`}
    >
      {/* Crisp brand-colored vector monogram (shown immediately while loading and when no logo exists) */}
      {(!showImage || !loaded) && (
        <svg viewBox="0 0 32 32" className="h-full w-full block" role="presentation">
          <rect width="32" height="32" rx={isCircle ? 16 : 7} fill={fallback.bg} />
          <text
            x="16"
            y="16.6"
            textAnchor="middle"
            dominantBaseline="central"
            fill={fallback.fg}
            fontSize={fontSize}
            fontWeight="700"
            fontFamily="ui-sans-serif, system-ui, -apple-system, sans-serif"
            letterSpacing={labelText.length >= 3 ? '-0.03em' : '0'}
          >
            {labelText}
          </text>
        </svg>
      )}

      {showImage && src && (
        <img
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={(e) => {
            if (e.currentTarget.naturalWidth > 0) {
              loadedLogoSymbols.add(norm);
              setLoaded(true);
            } else {
              failedLogoSymbols.add(norm);
              setFailed(true);
            }
          }}
          onError={() => {
            failedLogoSymbols.add(norm);
            setFailed(true);
          }}
          className={`h-full w-full object-contain ${
            fallback.isCrypto ? dim.padCrypto : dim.pad
          } ${loaded ? 'opacity-100' : 'opacity-0 absolute inset-0'}`}
        />
      )}
    </span>
  );
};

/**
 * Compact display helper that returns a clean, concise company name (e.g. "Apple Inc." -> "Apple Inc.")
 * while keeping the ticker accessible as a subtle secondary tag.
 */
export function formatAssetPrimaryLabel(
  companyName: string | undefined | null,
  ticker: string
): { primary: string; secondary: string | null } {
  const cleanTicker = normalizeLogoSymbol(ticker) || ticker.trim().toUpperCase();
  const cleanName = (companyName || '').trim();
  if (!cleanName || cleanName.toUpperCase() === cleanTicker) {
    return { primary: cleanTicker, secondary: null };
  }
  return { primary: cleanName, secondary: cleanTicker };
}
