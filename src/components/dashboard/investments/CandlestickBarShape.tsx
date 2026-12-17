import React from 'react';
import type { ComputedCandleFields } from '../../../lib/candlestickEngine';

export interface CandlestickBarShapeProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  payload?: ComputedCandleFields & { date?: string };
  bullishColor?: string;
  bearishColor?: string;
  dojiColor?: string;
}

/**
 * Custom Recharts `<Bar dataKey="candleRange" shape={<CandlestickBarShape />} />` renderer.
 * Uses the `[candleLow, candleHigh]` bar bounds `(y, height)` provided by Recharts directly,
 * making wick and open/close body positioning exact across Recharts v2 & v3 and negative % axes.
 */
export const CandlestickBarShape: React.FC<CandlestickBarShapeProps> = ({
  x = 0,
  y = 0,
  width = 0,
  height = 0,
  payload,
  bullishColor = '#10b981',
  bearishColor = '#f43f5e',
  dojiColor = '#94a3b8',
}) => {
  if (!payload || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(width)) {
    return null;
  }

  const { candleOpen, candleHigh, candleLow, candleClose, isBullish, isDoji } = payload;
  if (
    !Number.isFinite(candleOpen) ||
    !Number.isFinite(candleHigh) ||
    !Number.isFinite(candleLow) ||
    !Number.isFinite(candleClose)
  ) {
    return null;
  }

  const absHeight = Math.abs(height);
  const topY = height >= 0 ? y : y + height;
  const bottomY = topY + absHeight;
  const centerX = x + width / 2;
  const bodyWidth = Math.max(2.2, Math.min(13, width * 0.72));
  const bodyX = centerX - bodyWidth / 2;

  const span = candleHigh - candleLow;
  const priceToY = (price: number): number => {
    if (span <= 1e-12 || absHeight <= 0.5) return topY + absHeight / 2;
    const ratio = (candleHigh - price) / span;
    return topY + Math.max(0, Math.min(1, ratio)) * absHeight;
  };

  const openY = priceToY(candleOpen);
  const closeY = priceToY(candleClose);
  const bodyTop = Math.min(openY, closeY);
  const rawBodyHeight = Math.abs(closeY - openY);
  const bodyHeight = Math.max(1.6, rawBodyHeight);

  const color = isDoji && rawBodyHeight < 1.2 ? dojiColor : isBullish ? bullishColor : bearishColor;

  return (
    <g className="ts-candlestick-bar">
      {/* High-Low Wick */}
      <line
        x1={centerX}
        y1={topY}
        x2={centerX}
        y2={Math.max(topY + 1, bottomY)}
        stroke={color}
        strokeWidth={1.15}
        strokeLinecap="round"
      />
      {/* Open-Close Body */}
      <rect
        x={bodyX}
        y={rawBodyHeight < 1.6 ? bodyTop - 0.8 : bodyTop}
        width={bodyWidth}
        height={bodyHeight}
        rx={bodyWidth >= 5 ? 1 : 0.5}
        fill={color}
        fillOpacity={isBullish ? 0.92 : 0.94}
        stroke={color}
        strokeWidth={0.6}
      />
    </g>
  );
};
