import { normalizeCategory } from './categories.js';
import { netExpenseOf } from './finance.js';
import type { Transaction } from '../types/index.js';

export interface NormalizedMerchantSummary {
  merchant: string;
  rawVariants: string[];
  primaryCategory: string;
  totalSpend: number;
  current30dSpend: number;
  priorAvg30dSpend: number;
  driftPct: number | null;
  driftDeltaMad: number;
  txCount: number;
  current30dCount: number;
  avgTicket: number;
  lastDate: string;
}

export interface MerchantDriftAlert {
  merchant: string;
  primaryCategory: string;
  current30dSpend: number;
  priorAvg30dSpend: number;
  driftPct: number;
  driftDeltaMad: number;
  severity: 'high' | 'medium';
  message: string;
}

export interface MerchantIntelligenceReport {
  merchants: NormalizedMerchantSummary[];
  driftAlerts: MerchantDriftAlert[];
  mergedAliasCount: number;
  totalNormalizedMerchants: number;
}

const CANONICAL_MERCHANT_RULES: Array<{ pattern: RegExp; canonical: string }> = [
  { pattern: /\b(starbucks|sb\s+casa|sb\s+maarif|sb\s+rabat|sbux)\b/i, canonical: 'Starbucks' },
  { pattern: /\b(carrefour(\s+market|\s+express|\s+gourmet)?)\b/i, canonical: 'Carrefour' },
  { pattern: /\b(marjane(\s+market)?)\b/i, canonical: 'Marjane' },
  { pattern: /\b(bim(\s+store|\s+maroc)?)\b/i, canonical: 'BIM' },
  { pattern: /\b(acima)\b/i, canonical: 'Acima' },
  { pattern: /\b(glovo)\b/i, canonical: 'Glovo' },
  { pattern: /\b(uber(\s*eats)?)\b/i, canonical: 'Uber' },
  { pattern: /\b(careem)\b/i, canonical: 'Careem' },
  { pattern: /\b(indrive)\b/i, canonical: 'inDrive' },
  { pattern: /\b(netflix)\b/i, canonical: 'Netflix' },
  { pattern: /\b(spotify)\b/i, canonical: 'Spotify' },
  { pattern: /\b(apple\.com|icloud|itunes|app\s*store)\b/i, canonical: 'Apple' },
  { pattern: /\b(openai|chatgpt)\b/i, canonical: 'OpenAI' },
  { pattern: /\b(anthropic|claude\.ai)\b/i, canonical: 'Anthropic' },
  { pattern: /\b(amazon|amzn)\b/i, canonical: 'Amazon' },
  { pattern: /\b(inwi)\b/i, canonical: 'Inwi' },
  { pattern: /\b(maroc\s+telecom|iam\b|ittissalat)\b/i, canonical: 'Maroc Telecom' },
  { pattern: /\b(orange(\s+maroc)?)\b/i, canonical: 'Orange' },
  { pattern: /\b(lydec)\b/i, canonical: 'Lydec' },
  { pattern: /\b(redal)\b/i, canonical: 'Redal' },
  { pattern: /\b(afriquia)\b/i, canonical: 'Afriquia' },
  { pattern: /\b(shell(\s+station)?)\b/i, canonical: 'Shell' },
  { pattern: /\b(total(\s*energies)?)\b/i, canonical: 'TotalEnergies' },
  { pattern: /\b(winxo)\b/i, canonical: 'Winxo' },
  { pattern: /\b(mcdonald'?s?|mcdo)\b/i, canonical: "McDonald's" },
  { pattern: /\b(kfc)\b/i, canonical: 'KFC' },
  { pattern: /\b(burger\s*king)\b/i, canonical: 'Burger King' },
  { pattern: /\b(paul(\s+bakery|\s+patisserie)?)\b/i, canonical: 'PAUL' },
  { pattern: /\b(zara)\b/i, canonical: 'Zara' },
  { pattern: /\b(decathlon)\b/i, canonical: 'Decathlon' },
  { pattern: /\b(ikea)\b/i, canonical: 'IKEA' },
  { pattern: /\b(oncf)\b/i, canonical: 'ONCF' },
  { pattern: /\b(royal\s+air\s+maroc|\bram\b)\b/i, canonical: 'Royal Air Maroc' },
  { pattern: /\b(steam|steampowered)\b/i, canonical: 'Steam' },
  { pattern: /\b(playstation|psn)\b/i, canonical: 'PlayStation' },
];

const BANK_PREFIX_PATTERNS = [
  /^(paiement\s+(tpe|cb|par\s+carte|internet|web|ecom)|achat\s+(cb|carte|tpe)|debit\s+(carte|cb)|reglement\s+cb|payment\s+to|pos\s+purchase|card\s+purchase|cb\s*\*?|tpe\s*\*?)\s*[:\-*]?\s*/i,
  /^(virement|transfer|vir)\s+(vers|to|de|from)?\s*[:\-]?\s*/i,
];

const LOCATION_SUFFIX_PATTERN =
  /\b(casablanca|casa|maarif|anfa|ain\s*diab|bourgogne|gauthier|hay\s*hassani|rabat|agdal|hay\s*riad|tanger|tangier|marrakech|gueliz|agadir|fes|fez|meknes|oujda|kenitra|mohammedia|tetouan|maroc|morocco|ma|sarl|sa|sas|inc|llc|ltd)\b/gi;

function titleCase(str: string): string {
  return str
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => {
      if (word.length <= 3 && word === word.toUpperCase() && /[A-Z]/.test(word)) {
        return word;
      }
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(' ');
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Deterministically normalizes noisy bank card descriptors & free-text notes into
 * clean canonical merchant names so variants like "STARBUCKS MAARIF", "SB CASA",
 * and "Starbucks" roll up under a single entity.
 */
export function normalizeMerchantName(
  rawNotes?: string | null,
  fallbackCategory?: string | null,
): string {
  let text = (rawNotes || '').trim();
  if (!text) {
    const cleanCat = normalizeCategory(fallbackCategory || '').replace(/^[^\w\s]+\s*/, '').trim();
    return cleanCat || 'General Spend';
  }

  // Strip parenthetical copy tags or hashtags
  text = text.replace(/\(copy\)/gi, ' ').replace(/#[a-z0-9_-]+/gi, ' ');

  for (const prefix of BANK_PREFIX_PATTERNS) {
    text = text.replace(prefix, '');
  }

  // Replace punctuation separators with spaces
  text = text.replace(/[*_/|]+/g, ' ').replace(/\s+/g, ' ').trim();

  // Check canonical brand rules first
  for (const rule of CANONICAL_MERCHANT_RULES) {
    if (rule.pattern.test(text)) {
      return rule.canonical;
    }
  }

  // Remove trailing store/terminal IDs (#123, 00412, dates 12/04) and city/country suffixes
  let cleaned = text
    .replace(/\b\d{2}\/\d{2}(?:\/\d{2,4})?\b/g, ' ')
    .replace(/#?\b\d{3,}\b/g, ' ')
    .replace(LOCATION_SUFFIX_PATTERN, ' ')
    .replace(/[-–—,:;.]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned || cleaned.length < 2) {
    cleaned = text.replace(/\s+/g, ' ').trim();
  }

  // Keep concise merchant label (up to 4 tokens)
  const concise = cleaned.split(/\s+/).slice(0, 4).join(' ');
  return titleCase(concise);
}

/**
 * Computes normalized merchant rollups and spending drift alerts by comparing
 * trailing 30-day merchant spend against the prior 90-day (3-month) monthly average.
 */
export function computeMerchantIntelligence(
  transactions: readonly Transaction[],
  nowMs: number = Date.now(),
): MerchantIntelligenceReport {
  const dayMs = 86_400_000;
  const currentWindowStart = nowMs - 30 * dayMs;
  const priorWindowStart = nowMs - 120 * dayMs;

  type Acc = {
    merchant: string;
    rawVariants: Set<string>;
    catCounts: Map<string, number>;
    totalSpend: number;
    current30dSpend: number;
    prior90dSpend: number;
    priorActiveMonths: Set<string>;
    txCount: number;
    current30dCount: number;
    lastMs: number;
  };

  const map = new Map<string, Acc>();

  for (const tx of transactions) {
    if (tx.type !== 'Expense') continue;
    const netAmt = netExpenseOf(tx);
    if (netAmt <= 0) continue;

    const rawLabel = (tx.notes || '').trim();
    const merchant = normalizeMerchantName(rawLabel, tx.category);
    const key = merchant.toLowerCase();
    const tMs = new Date(tx.createdAt).getTime();
    if (!Number.isFinite(tMs)) continue;

    let acc = map.get(key);
    if (!acc) {
      acc = {
        merchant,
        rawVariants: new Set<string>(),
        catCounts: new Map<string, number>(),
        totalSpend: 0,
        current30dSpend: 0,
        prior90dSpend: 0,
        priorActiveMonths: new Set<string>(),
        txCount: 0,
        current30dCount: 0,
        lastMs: tMs,
      };
      map.set(key, acc);
    }

    if (rawLabel) acc.rawVariants.add(rawLabel);
    const cat = normalizeCategory(tx.category || '') || '📦 Others';
    acc.catCounts.set(cat, (acc.catCounts.get(cat) || 0) + netAmt);
    acc.totalSpend += netAmt;
    acc.txCount += 1;
    if (tMs > acc.lastMs) acc.lastMs = tMs;

    if (tMs >= currentWindowStart && tMs <= nowMs + dayMs) {
      acc.current30dSpend += netAmt;
      acc.current30dCount += 1;
    } else if (tMs >= priorWindowStart && tMs < currentWindowStart) {
      acc.prior90dSpend += netAmt;
      const monthBucket = new Date(tMs).toISOString().slice(0, 7);
      acc.priorActiveMonths.add(monthBucket);
    }
  }

  const merchants: NormalizedMerchantSummary[] = [];
  const driftAlerts: MerchantDriftAlert[] = [];
  let mergedAliasCount = 0;

  for (const acc of map.values()) {
    const variants = Array.from(acc.rawVariants);
    if (variants.length > 1) {
      mergedAliasCount += variants.length - 1;
    }

    let primaryCategory = '📦 Others';
    let bestCatAmt = -1;
    for (const [cat, amt] of acc.catCounts.entries()) {
      if (amt > bestCatAmt) {
        bestCatAmt = amt;
        primaryCategory = cat;
      }
    }

    const priorMonthsDenominator = Math.max(1, Math.min(3, acc.priorActiveMonths.size || 3));
    const priorAvg30dSpend =
      acc.prior90dSpend > 0 ? round2(acc.prior90dSpend / priorMonthsDenominator) : 0;
    const current30dSpend = round2(acc.current30dSpend);
    const driftDeltaMad = round2(current30dSpend - priorAvg30dSpend);
    const driftPct =
      priorAvg30dSpend > 0
        ? Math.round(((current30dSpend - priorAvg30dSpend) / priorAvg30dSpend) * 100)
        : null;

    merchants.push({
      merchant: acc.merchant,
      rawVariants: variants.slice(0, 6),
      primaryCategory,
      totalSpend: round2(acc.totalSpend),
      current30dSpend,
      priorAvg30dSpend,
      driftPct,
      driftDeltaMad,
      txCount: acc.txCount,
      current30dCount: acc.current30dCount,
      avgTicket: round2(acc.totalSpend / Math.max(1, acc.txCount)),
      lastDate: new Date(acc.lastMs).toISOString().slice(0, 10),
    });

    if (
      driftPct !== null &&
      driftPct >= 30 &&
      driftDeltaMad >= 80 &&
      current30dSpend >= 150
    ) {
      const severity: 'high' | 'medium' =
        driftPct >= 60 || driftDeltaMad >= 300 ? 'high' : 'medium';
      driftAlerts.push({
        merchant: acc.merchant,
        primaryCategory,
        current30dSpend,
        priorAvg30dSpend,
        driftPct,
        driftDeltaMad,
        severity,
        message: `${acc.merchant} is up +${driftPct}% (+${driftDeltaMad.toFixed(0)} MAD vs ${priorAvg30dSpend.toFixed(0)} MAD/mo baseline).`,
      });
    }
  }

  merchants.sort((a, b) => b.current30dSpend - a.current30dSpend || b.totalSpend - a.totalSpend);
  driftAlerts.sort((a, b) => b.driftDeltaMad - a.driftDeltaMad);

  return {
    merchants,
    driftAlerts: driftAlerts.slice(0, 6),
    mergedAliasCount,
    totalNormalizedMerchants: merchants.length,
  };
}
