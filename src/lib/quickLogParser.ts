import { normalizeCategory } from './categories';
import type { FinancialContext, KPI } from '../types';

export type QuickLogCurrency = 'MAD' | 'EUR' | 'USD' | 'GBP';

export interface QuickLogWalletLike {
  id: string;
  name: string;
  type: string;
  currency?: string;
}

export interface ParsedQuickLog {
  type: 'Expense' | 'Income';
  amount: number;
  currency: QuickLogCurrency;
  amountMad: number;
  category: string;
  walletId: string | null;
  walletName: string;
  contextId: string | null;
  contextName: string | null;
  notes: string;
  rawInput: string;
  confidence: 'high' | 'medium';
  safeToSpendAfter: number | null;
  dailyRemainingAfter: number | null;
}

const FX_TO_MAD: Record<QuickLogCurrency, number> = {
  MAD: 1,
  EUR: 10.85,
  USD: 10.0,
  GBP: 12.75,
};

const INCOME_KEYWORDS = new Set([
  'salary',
  'payroll',
  'freelance',
  'bonus',
  'dividend',
  'refund',
  'reimbursement',
  'cashback',
  'income',
  'received',
  'deposit',
  'stipend',
  'commission',
  'payout',
]);

const KEYWORD_CATEGORY_HINTS: Array<{ pattern: RegExp; category: string }> = [
  { pattern: /\b(coffee|cafe|café|espresso|latte|starbucks|cappuccino|bakery|croissant|snack|snacks|tea)\b/i, category: '☕ Coffee & Quick Food' },
  { pattern: /\b(grocery|groceries|marjane|carrefour|bim|acima|supermarket|market|veggies|produce)\b/i, category: '🛒 Groceries' },
  { pattern: /\b(lunch|dinner|breakfast|burger|pizza|sushi|tacos|restaurant|glovo|takeaway|dining|kfc|mcdonald|shawarma)\b/i, category: '🍔 Dining & Takeaway' },
  { pattern: /\b(taxi|uber|indrive|careem|fuel|gas|petrol|diesel|tram|train|oncf|bus|parking|toll|autoroute)\b/i, category: '🚗 Transportation' },
  { pattern: /\b(rent|loyer|electricity|water|lydec|redal|amend|syndic|utilities|housing)\b/i, category: '🏢 Housing & Utilities' },
  { pattern: /\b(netflix|spotify|icloud|chatgpt|openai|claude|inwi|orange|iam|telecom|fiber|fibre|wifi|mobile|phone|subscription|saas)\b/i, category: '📱 Telecom & Subscriptions' },
  { pattern: /\b(pharmacy|pharmacie|doctor|dentist|med|medical|clinic|hospital|gym|fitness|health)\b/i, category: '🩺 Health & Medical' },
  { pattern: /\b(cinema|movie|movies|game|gaming|steam|ps5|playstation|concert|bowling)\b/i, category: '🎬 Entertainment' },
  { pattern: /\b(barber|haircut|clothes|shirt|shoes|zara|h&m|nike|adidas|shopping|wardrobe|perfume|salon)\b/i, category: '👕 Personal & Clothing' },
  { pattern: /\b(gift|gifts|family|kids|school|books|household|cleaning)\b/i, category: '🏠 Household & Family' },
  { pattern: /\b(laptop|monitor|desk|chair|keyboard|mouse|ssd|hdd|cable|router|headphones|tech|gear)\b/i, category: '🛠️ Home, Tech & Equipment' },
  { pattern: /\b(insurance|assurance|vignette|tax|taxes|mutuelle)\b/i, category: '🛡️ Insurance / Annual Costs' },
  { pattern: /\b(debt|loan|repay|repayment|credit)\b/i, category: '💳 Debt & Obligations' },
  { pattern: /\b(friends|drinks|party|social|outing|hangout)\b/i, category: '👥 Social' },
  { pattern: /\b(invest|stock|stocks|etf|crypto|binance|ibkr)\b/i, category: '📈 Investments' },
  { pattern: /\b(savings|goal|vault|emergency)\b/i, category: '🛟 Emergency & goals Fund' },
];

const STOP_WORDS = new Set([
  'for',
  'at',
  'on',
  'in',
  'via',
  'from',
  'with',
  'by',
  'to',
  'paid',
  'spent',
  'log',
  'add',
  'expense',
  'income',
  'mad',
  'dh',
  'dhs',
  'eur',
  'usd',
  'gbp',
]);

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function detectCurrency(raw: string): { currency: QuickLogCurrency; cleaned: string } {
  if (/€/.test(raw) || /\b(eur|euro|euros)\b/i.test(raw)) {
    return {
      currency: 'EUR',
      cleaned: raw.replace(/€/g, ' ').replace(/\b(eur|euro|euros)\b/gi, ' '),
    };
  }
  if (/\$/.test(raw) || /\b(usd|dollar|dollars)\b/i.test(raw)) {
    return {
      currency: 'USD',
      cleaned: raw.replace(/\$/g, ' ').replace(/\b(usd|dollar|dollars)\b/gi, ' '),
    };
  }
  if (/£/.test(raw) || /\b(gbp|pound|pounds)\b/i.test(raw)) {
    return {
      currency: 'GBP',
      cleaned: raw.replace(/£/g, ' ').replace(/\b(gbp|pound|pounds)\b/gi, ' '),
    };
  }
  return {
    currency: 'MAD',
    cleaned: raw.replace(/\b(mad|dh|dhs|dirham|dirhams)\b/gi, ' '),
  };
}

function matchWallet(
  tokens: string[],
  wallets: readonly QuickLogWalletLike[],
): { wallet: QuickLogWalletLike | null; matchedToken: string | null } {
  if (!wallets.length) return { wallet: null, matchedToken: null };

  const loweredTokens = tokens.map((t) => t.toLowerCase());

  // 1. Exact or substring match against wallet name
  for (let i = 0; i < loweredTokens.length; i++) {
    const tok = loweredTokens[i];
    if (tok.length < 3 || STOP_WORDS.has(tok)) continue;
    const found = wallets.find((w) => {
      const name = w.name.toLowerCase();
      return name === tok || name.split(/\s+/).includes(tok);
    });
    if (found) return { wallet: found, matchedToken: tokens[i] };
  }

  // 2. Match against wallet type ("cash", "bank", "savings", "card", "brokerage")
  for (let i = 0; i < loweredTokens.length; i++) {
    const tok = loweredTokens[i];
    if (tok === 'cash' || tok === 'pocket' || tok === 'wallet') {
      const found = wallets.find((w) => w.type.toLowerCase() === 'cash');
      if (found) return { wallet: found, matchedToken: tokens[i] };
    }
    if (tok === 'bank' || tok === 'card' || tok === 'cih' || tok === 'attijari' || tok === 'bmce' || tok === 'cfg') {
      const found = wallets.find((w) => w.type.toLowerCase() === 'bank');
      if (found) return { wallet: found, matchedToken: tokens[i] };
    }
    if (tok === 'savings' || tok === 'vault') {
      const found = wallets.find((w) => w.type.toLowerCase() === 'savings');
      if (found) return { wallet: found, matchedToken: tokens[i] };
    }
  }

  // Fallback default wallet: prefer Bank for larger/general, or first wallet
  const defaultWallet = wallets.find((w) => w.type === 'Bank') || wallets[0];
  return { wallet: defaultWallet, matchedToken: null };
}

function matchContext(
  raw: string,
  contexts: readonly FinancialContext[],
): { context: FinancialContext | null; stripped: string; tagText: string | null } {
  const hashMatch = raw.match(/#([a-z0-9_-]{2,32})/i);
  if (!hashMatch) {
    return { context: null, stripped: raw, tagText: null };
  }
  const tagText = hashMatch[1];
  const tagLower = tagText.toLowerCase();
  const stripped = raw.replace(hashMatch[0], ' ');
  const found =
    contexts.find((c) => c.name.toLowerCase() === tagLower) ||
    contexts.find((c) => c.name.toLowerCase().includes(tagLower)) ||
    null;
  return { context: found, stripped, tagText };
}

function inferCategory(noteText: string, type: 'Expense' | 'Income'): string {
  if (type === 'Income') {
    if (/\breimburse/i.test(noteText)) return '🔙 Reimbursement';
    return '📥 Income';
  }
  // Try exact alias normalization on individual words and 2-word phrases first
  const words = noteText
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  for (let i = 0; i < words.length; i++) {
    if (i + 1 < words.length) {
      const bigram = `${words[i]} ${words[i + 1]}`;
      const normBi = normalizeCategory(bigram);
      if (normBi && normBi !== bigram && /^[^\w\s]/.test(normBi)) {
        return normBi;
      }
    }
    const normUni = normalizeCategory(words[i]);
    if (normUni && normUni !== words[i] && /^[^\w\s]/.test(normUni)) {
      return normUni;
    }
  }

  for (const hint of KEYWORD_CATEGORY_HINTS) {
    if (hint.pattern.test(noteText)) return hint.category;
  }

  return '📦 Others';
}

/**
 * Parses natural-language quick-log commands inside the ⌘K Command Palette.
 * Examples:
 *  - "45 MAD coffee cash #work"
 *  - "+3200 freelance bank"
 *  - "€15 netflix"
 *  - "180 marjane groceries"
 */
export function parseNaturalQuickLog(
  rawInput: string,
  opts?: {
    wallets?: readonly QuickLogWalletLike[];
    contexts?: readonly FinancialContext[];
    kpis?: Pick<KPI, 'safeToSpend' | 'dailyRemaining'> | null;
  },
): ParsedQuickLog | null {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.length < 3) return null;

  // Reject pure math expressions like "120 + 45" or "=45*3" so inline calculator keeps priority
  if (/^=/.test(trimmed) || /^[0-9+\-*/().%\s]+$/.test(trimmed)) return null;

  // Extract #context tag first
  const { context, stripped: withoutTag, tagText } = matchContext(trimmed, opts?.contexts || []);

  // Detect leading sign (+ for income, - for expense)
  const explicitIncomeSign = /^\s*\+/.test(withoutTag);

  // Detect currency
  const { currency, cleaned: currencyCleaned } = detectCurrency(withoutTag);

  // Extract primary numeric amount (supports 45, 45.50, 1,250.00, 45,5)
  const amountMatch = currencyCleaned.match(/(?:^|\s)([+-]?\d+(?:[.,]\d{1,2})?)(?=\s|$)/);
  if (!amountMatch) return null;

  const rawNum = amountMatch[1].replace(',', '.');
  const amount = Math.abs(parseFloat(rawNum));
  if (!Number.isFinite(amount) || amount <= 0 || amount > 50_000_000) return null;

  const remainder = currencyCleaned
    .replace(amountMatch[0], ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Require at least one descriptive word so typing just "45" doesn't hijack transaction search
  const words = remainder.split(/\s+/).filter((w) => w.length >= 2 && /[a-z]/i.test(w));
  if (words.length === 0) return null;

  const isIncome =
    explicitIncomeSign ||
    amountMatch[1].startsWith('+') ||
    words.some((w) => INCOME_KEYWORDS.has(w.toLowerCase()));
  const type: 'Expense' | 'Income' = isIncome ? 'Income' : 'Expense';

  const { wallet, matchedToken } = matchWallet(words, opts?.wallets || []);

  const noteTokens = words.filter((w) => {
    const low = w.toLowerCase();
    if (matchedToken && low === matchedToken.toLowerCase()) return false;
    if (STOP_WORDS.has(low)) return false;
    return true;
  });

  const cleanNoteBase = (noteTokens.length > 0 ? noteTokens : words).join(' ');
  const capitalizedNotes =
    cleanNoteBase.charAt(0).toUpperCase() +
    cleanNoteBase.slice(1) +
    (tagText && !context ? ` #${tagText}` : '');

  const category = inferCategory(cleanNoteBase, type);
  const amountMad = round2(amount * FX_TO_MAD[currency]);

  const safeToSpendAfter =
    opts?.kpis && Number.isFinite(opts.kpis.safeToSpend)
      ? round2(
          type === 'Expense'
            ? opts.kpis.safeToSpend - amountMad
            : opts.kpis.safeToSpend + amountMad,
        )
      : null;

  const dailyRemainingAfter =
    opts?.kpis && Number.isFinite(opts.kpis.dailyRemaining) && type === 'Expense'
      ? round2(opts.kpis.dailyRemaining - amountMad)
      : opts?.kpis && Number.isFinite(opts.kpis.dailyRemaining)
      ? round2(opts.kpis.dailyRemaining)
      : null;

  const confidence: 'high' | 'medium' =
    category !== '📦 Others' || matchedToken !== null || currency !== 'MAD' || Boolean(context)
      ? 'high'
      : 'medium';

  return {
    type,
    amount: round2(amount),
    currency,
    amountMad,
    category,
    walletId: wallet?.id ?? null,
    walletName: wallet?.name ?? 'Default Wallet',
    contextId: context?.id ?? null,
    contextName: context?.name ?? null,
    notes: capitalizedNotes,
    rawInput: trimmed,
    confidence,
    safeToSpendAfter,
    dailyRemainingAfter,
  };
}
