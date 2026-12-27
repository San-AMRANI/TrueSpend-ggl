import type {
  CanonicalWalletAccountSubtype,
  LegacyWalletAccountSubtype,
  Wallet,
  WalletAccountSubtype,
} from '../types/index.js';

export type WalletParentType = 'Bank' | 'Cash' | 'Savings' | 'Investment';

export type AccountingClass =
  | 'Liquid Asset'
  | 'Reserve Asset'
  | 'Growth Asset'
  | 'Credit Liability';

export type SafeToSpendRole =
  | 'liquid_spendable'
  | 'protected_reserve'
  | 'investment_capital'
  | 'credit_liability';

export interface AccountSubtypeMeta {
  subtype: CanonicalWalletAccountSubtype;
  label: string;
  shortLabel: string;
  parentType: WalletParentType;
  accountingClass: AccountingClass;
  glPrefix: string;
  glCategory: string;
  safeToSpendRole: SafeToSpendRole;
  safeToSpendNote: string;
  appImpactSummary: string;
  realLifeExamples: string;
  description: string;
  chartColor: string;
  isLiability: boolean;
  canBePrimary: boolean;
}

export interface AccountingClassDisplayMeta {
  accountingClass: AccountingClass;
  friendlyTitle: string;
  shortTag: string;
  glGroup: string;
  summary: string;
}

export const ACCOUNTING_CLASS_META: Record<AccountingClass, AccountingClassDisplayMeta> = {
  'Liquid Asset': {
    accountingClass: 'Liquid Asset',
    friendlyTitle: 'Spendable Cash',
    shortTag: 'Spendable',
    glGroup: '10xx',
    summary: 'Included in Safe-to-Spend and Daily Allowance for everyday living and bills.',
  },
  'Reserve Asset': {
    accountingClass: 'Reserve Asset',
    friendlyTitle: 'Protected Savings',
    shortTag: 'Protected Reserve',
    glGroup: '11xx',
    summary: 'Ring-fenced from daily burn. Links to Goals, Emergency Buffer, and cycle sweeps.',
  },
  'Growth Asset': {
    accountingClass: 'Growth Asset',
    friendlyTitle: 'Investments & Growth',
    shortTag: 'Investment Capital',
    glGroup: '12xx',
    summary: 'Excluded from Safe-to-Spend. Tracks brokerage cash, stocks, ETFs, and crypto.',
  },
  'Credit Liability': {
    accountingClass: 'Credit Liability',
    friendlyTitle: 'Credit & Liabilities',
    shortTag: 'Liability',
    glGroup: '20xx',
    summary: 'Never counted as liquid cash. Tracks balance owed, credit limit, and reduces Net Worth.',
  },
};

/**
 * 7 canonical, zero-duplication real-life account types aligned with TrueSpend's
 * Safe-to-Spend, Payday Cycle, Goals, Investments, and Net Worth engines.
 */
export const ACCOUNT_SUBTYPE_CATALOG: readonly AccountSubtypeMeta[] = [
  // ── 10xx Spendable Cash (Included in Safe-to-Spend) ─────────────────────────
  {
    subtype: 'Checking',
    label: 'Bank Account',
    shortLabel: 'Bank Account',
    parentType: 'Bank',
    accountingClass: 'Liquid Asset',
    glPrefix: '1010',
    glCategory: 'Operating Bank',
    safeToSpendRole: 'liquid_spendable',
    safeToSpendNote: 'Included in Safe-to-Spend & Daily Allowance',
    appImpactSummary: 'Counts in Safe-to-Spend. Mark as Primary to anchor payday, salary deposits, and recurring bills.',
    realLifeExamples: 'CIH, Attijariwafa, BMCE / Bank of Africa, CFG Bank, Société Générale',
    description: 'Everyday checking or salary bank account used for debit card spend, transfers, and monthly bills.',
    chartColor: '#4f46e5',
    isLiability: false,
    canBePrimary: true,
  },
  {
    subtype: 'DigitalWallet',
    label: 'Digital / Prepaid Wallet',
    shortLabel: 'Digital Wallet',
    parentType: 'Bank',
    accountingClass: 'Liquid Asset',
    glPrefix: '1030',
    glCategory: 'E-Money & FX',
    safeToSpendRole: 'liquid_spendable',
    safeToSpendNote: 'Included in Safe-to-Spend & Daily Allowance',
    appImpactSummary: 'Counts in Safe-to-Spend alongside your bank accounts while keeping online/FX spending separate.',
    realLifeExamples: 'Wise, Revolut, PayPal, CashPlus, CIH e-Shopping / prepaid cards',
    description: 'Online prepaid cards, e-money apps, or multi-currency accounts for travel and online purchases.',
    chartColor: '#06b6d4',
    isLiability: false,
    canBePrimary: true,
  },
  {
    subtype: 'Cash',
    label: 'Physical Cash',
    shortLabel: 'Cash',
    parentType: 'Cash',
    accountingClass: 'Liquid Asset',
    glPrefix: '1040',
    glCategory: 'Cash on Hand',
    safeToSpendRole: 'liquid_spendable',
    safeToSpendNote: 'Included in Safe-to-Spend & Daily Allowance',
    appImpactSummary: 'Counts in Safe-to-Spend and supports quick pocket cash expense logging and ATM withdrawals.',
    realLifeExamples: 'Pocket wallet bills, coins, home cash envelope',
    description: 'Physical bills and coins carried on hand or stored in a cash envelope.',
    chartColor: '#10b981',
    isLiability: false,
    canBePrimary: true,
  },

  // ── 11xx Protected Savings & Reserves (Excluded from Daily Burn) ────────────
  {
    subtype: 'Savings',
    label: 'Savings & Reserve Vault',
    shortLabel: 'Savings Vault',
    parentType: 'Savings',
    accountingClass: 'Reserve Asset',
    glPrefix: '1110',
    glCategory: 'Savings Reserve',
    safeToSpendRole: 'protected_reserve',
    safeToSpendNote: 'Protected Reserve · Excluded from daily Safe-to-Spend',
    appImpactSummary: 'Protected from daily Safe-to-Spend. Transfers here count toward Savings & Goals, Emergency Buffer, and Cycle Sweeps.',
    realLifeExamples: 'Emergency fund, carnet / livret d’épargne, travel or goal sinking fund',
    description: 'Ring-fenced savings account for emergency reserves, savings goals, and planned projects.',
    chartColor: '#8b5cf6',
    isLiability: false,
    canBePrimary: false,
  },

  // ── 12xx Investments & Growth Capital (Excluded from Safe-to-Spend) ─────────
  {
    subtype: 'Brokerage',
    label: 'Investment & Brokerage',
    shortLabel: 'Investment',
    parentType: 'Investment',
    accountingClass: 'Growth Asset',
    glPrefix: '1210',
    glCategory: 'Equities Brokerage',
    safeToSpendRole: 'investment_capital',
    safeToSpendNote: 'Investment Capital · Excluded from Safe-to-Spend',
    appImpactSummary: 'Protected from Safe-to-Spend. Transfers here count toward Investments & sync with your Stocks/ETFs portfolio.',
    realLifeExamples: 'Interactive Brokers (IBKR), Attijari Bourse, BVC, Trading 212, long-term funds',
    description: 'Brokerage cash reserve and long-term investment account for stocks, ETFs, and funds.',
    chartColor: '#f59e0b',
    isLiability: false,
    canBePrimary: false,
  },
  {
    subtype: 'CryptoExchange',
    label: 'Crypto Exchange / Wallet',
    shortLabel: 'Crypto',
    parentType: 'Investment',
    accountingClass: 'Growth Asset',
    glPrefix: '1220',
    glCategory: 'Crypto & Stablecoins',
    safeToSpendRole: 'investment_capital',
    safeToSpendNote: 'Investment Capital · Excluded from Safe-to-Spend',
    appImpactSummary: 'Protected from Safe-to-Spend. Links to live Binance Spot/Funding/Earn sync and tracks stablecoin reserves.',
    realLifeExamples: 'Binance Spot & Funding, USDT/USDC reserve, Ledger / hardware wallet',
    description: 'Exchange or self-custody wallet holding crypto assets and stablecoin reserves.',
    chartColor: '#eab308',
    isLiability: false,
    canBePrimary: false,
  },

  // ── 20xx Credit & Liabilities (Excluded from Liquid Cash; Reduces Net Worth) ─
  {
    subtype: 'CreditCard',
    label: 'Credit Card & Credit Line',
    shortLabel: 'Credit Line',
    parentType: 'Bank',
    accountingClass: 'Credit Liability',
    glPrefix: '2010',
    glCategory: 'Credit Payable',
    safeToSpendRole: 'credit_liability',
    safeToSpendNote: 'Liability · Credit limit is never counted as cash',
    appImpactSummary: 'Excluded from liquid cash. Tracks balance owed, credit limit utilization, closing/due dates, and reduces Net Worth.',
    realLifeExamples: 'Visa / Mastercard credit card, bank overdraft line, revolving credit facility',
    description: 'Revolving credit card or credit facility tracked strictly as a short-term liability.',
    chartColor: '#e11d48',
    isLiability: true,
    canBePrimary: false,
  },
] as const;

export const ACCOUNTING_CLASS_ORDER: readonly AccountingClass[] = [
  'Liquid Asset',
  'Reserve Asset',
  'Growth Asset',
  'Credit Liability',
];

/**
 * Legacy subtype aliases preserved for 100% backward compatibility with existing
 * database rows, SQL backups, Android app builds, and AI action payloads.
 */
export const LEGACY_SUBTYPE_ALIAS_MAP: Record<LegacyWalletAccountSubtype, CanonicalWalletAccountSubtype> = {
  PayrollHub: 'Checking',
  EmergencyVault: 'Savings',
  GoalVault: 'Savings',
  Retirement: 'Brokerage',
  Overdraft: 'CreditCard',
  BNPL: 'CreditCard',
};

const CASE_INSENSITIVE_SUBTYPE_MAP: Record<string, CanonicalWalletAccountSubtype> = {
  // Canonical
  checking: 'Checking',
  bank: 'Checking',
  bankaccount: 'Checking',
  operating: 'Checking',
  digitalwallet: 'DigitalWallet',
  digital: 'DigitalWallet',
  prepaid: 'DigitalWallet',
  ewallet: 'DigitalWallet',
  cash: 'Cash',
  physicalcash: 'Cash',
  savings: 'Savings',
  saving: 'Savings',
  reserve: 'Savings',
  vault: 'Savings',
  brokerage: 'Brokerage',
  investment: 'Brokerage',
  investments: 'Brokerage',
  stocks: 'Brokerage',
  cryptoexchange: 'CryptoExchange',
  crypto: 'CryptoExchange',
  binance: 'CryptoExchange',
  creditcard: 'CreditCard',
  creditline: 'CreditCard',
  credit: 'CreditCard',
  // Legacy aliases
  payrollhub: 'Checking',
  payroll: 'Checking',
  salary: 'Checking',
  emergencyvault: 'Savings',
  emergency: 'Savings',
  goalvault: 'Savings',
  goal: 'Savings',
  sinkingfund: 'Savings',
  retirement: 'Brokerage',
  pension: 'Brokerage',
  overdraft: 'CreditCard',
  bnpl: 'CreditCard',
  installment: 'CreditCard',
};

const SUBTYPE_MAP = new Map<CanonicalWalletAccountSubtype, AccountSubtypeMeta>(
  ACCOUNT_SUBTYPE_CATALOG.map((item) => [item.subtype, item])
);

export const CANONICAL_ACCOUNT_SUBTYPES = new Set<CanonicalWalletAccountSubtype>(
  ACCOUNT_SUBTYPE_CATALOG.map((item) => item.subtype)
);

export const VALID_ACCOUNT_SUBTYPES = new Set<string>([
  ...ACCOUNT_SUBTYPE_CATALOG.map((item) => item.subtype),
  ...Object.keys(LEGACY_SUBTYPE_ALIAS_MAP),
]);

const compactSubtypeKey = (raw?: string | null): string =>
  String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');

export const isCreditLiabilitySubtype = (subtype?: string | null): boolean => {
  const key = compactSubtypeKey(subtype);
  return (
    key === 'creditcard' ||
    key === 'creditline' ||
    key === 'credit' ||
    key === 'overdraft' ||
    key === 'bnpl' ||
    key === 'installment'
  );
};

export const normalizeAccountSubtype = (
  subtype?: string | null,
  fallbackType?: WalletParentType | string | null
): CanonicalWalletAccountSubtype => {
  const key = compactSubtypeKey(subtype);
  const resolved = key ? CASE_INSENSITIVE_SUBTYPE_MAP[key] : undefined;

  // Guard against legacy Postgres default 'Checking' on Cash / Savings / Investment rows:
  // If subtype is literally the DB default 'Checking' while parent type is non-Bank,
  // honor parent type so Savings/Cash/Investment rows never get misclassified as Checking.
  if (
    resolved === 'Checking' &&
    key === 'checking' &&
    fallbackType &&
    fallbackType !== 'Bank'
  ) {
    if (fallbackType === 'Cash') return 'Cash';
    if (fallbackType === 'Savings') return 'Savings';
    if (fallbackType === 'Investment') return 'Brokerage';
  }

  if (resolved) return resolved;

  if (fallbackType === 'Cash') return 'Cash';
  if (fallbackType === 'Savings') return 'Savings';
  if (fallbackType === 'Investment') return 'Brokerage';
  return 'Checking';
};

export const getAccountSubtypeMeta = (
  subtype?: string | null,
  fallbackType?: WalletParentType | string
): AccountSubtypeMeta => {
  const canonical = normalizeAccountSubtype(subtype, fallbackType);
  return SUBTYPE_MAP.get(canonical) || SUBTYPE_MAP.get('Checking')!;
};

/**
 * Resolves a consistent, canonical `(type, accountSubtype)` pair so parent DB enum
 * (`Bank` | `Cash` | `Savings` | `Investment`) and `accountSubtype` can never drift apart.
 */
export const resolveWalletClassification = (
  subtype?: string | null,
  fallbackType?: WalletParentType | string | null
): {
  type: WalletParentType;
  accountSubtype: CanonicalWalletAccountSubtype;
  meta: AccountSubtypeMeta;
} => {
  const meta = getAccountSubtypeMeta(subtype, fallbackType);
  return {
    type: meta.parentType,
    accountSubtype: meta.subtype,
    meta,
  };
};

// ── Shared Domain Wallet Predicates (Eliminates Bank-vs-CreditCard bugs) ──────

type WalletTypeLike = {
  type?: string | null;
  accountSubtype?: string | null;
  isMain?: boolean | null;
};

export const isCreditLiabilityWallet = (wallet?: WalletTypeLike | null): boolean => {
  if (!wallet) return false;
  return isCreditLiabilitySubtype(wallet.accountSubtype);
};

export const isSpendableBankWallet = (wallet?: WalletTypeLike | null): boolean => {
  if (!wallet) return false;
  return wallet.type === 'Bank' && !isCreditLiabilityWallet(wallet);
};

export const isLiquidOperatingWallet = (wallet?: WalletTypeLike | null): boolean => {
  if (!wallet || isCreditLiabilityWallet(wallet)) return false;
  const meta = getAccountSubtypeMeta(wallet.accountSubtype, wallet.type || 'Bank');
  return meta.accountingClass === 'Liquid Asset';
};

export const isProtectedReserveWallet = (wallet?: WalletTypeLike | null): boolean => {
  if (!wallet || isCreditLiabilityWallet(wallet)) return false;
  const meta = getAccountSubtypeMeta(wallet.accountSubtype, wallet.type || 'Bank');
  return meta.accountingClass === 'Reserve Asset';
};

export const isInvestmentWallet = (wallet?: WalletTypeLike | null): boolean => {
  if (!wallet || isCreditLiabilityWallet(wallet)) return false;
  const meta = getAccountSubtypeMeta(wallet.accountSubtype, wallet.type || 'Bank');
  return meta.accountingClass === 'Growth Asset';
};

/**
 * Selects the safest operating spending wallet (never returning a Credit Liability
 * or Investment wallet unless no liquid wallet exists at all).
 */
export const findPrimaryOperatingWallet = <T extends WalletTypeLike>(wallets: T[]): T | undefined => {
  if (!wallets || wallets.length === 0) return undefined;
  return (
    wallets.find((w) => isSpendableBankWallet(w) && Boolean(w.isMain)) ||
    wallets.find((w) => isLiquidOperatingWallet(w) && Boolean(w.isMain)) ||
    wallets.find((w) => isSpendableBankWallet(w)) ||
    wallets.find((w) => isLiquidOperatingWallet(w)) ||
    wallets.find((w) => !isCreditLiabilityWallet(w)) ||
    wallets[0]
  );
};

export const getGlCodeForWallet = (wallet: {
  name?: string | null;
  type?: string | null;
  accountSubtype?: string | null;
}): { code: string; accountClass: 'Asset' | 'Liability'; glPrefix: string } => {
  const meta = getAccountSubtypeMeta(wallet.accountSubtype, wallet.type || 'Bank');
  const cleanName = (wallet.name || meta.shortLabel)
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 10) || 'ACCT';
  return {
    code: `${meta.glPrefix}-${meta.isLiability ? 'LIAB' : 'ASSET'}-${cleanName}`,
    accountClass: meta.isLiability ? 'Liability' : 'Asset',
    glPrefix: meta.glPrefix,
  };
};

export const SUBTYPES_BY_CLASS: Record<AccountingClass, AccountSubtypeMeta[]> = {
  'Liquid Asset': ACCOUNT_SUBTYPE_CATALOG.filter((s) => s.accountingClass === 'Liquid Asset'),
  'Reserve Asset': ACCOUNT_SUBTYPE_CATALOG.filter((s) => s.accountingClass === 'Reserve Asset'),
  'Growth Asset': ACCOUNT_SUBTYPE_CATALOG.filter((s) => s.accountingClass === 'Growth Asset'),
  'Credit Liability': ACCOUNT_SUBTYPE_CATALOG.filter((s) => s.accountingClass === 'Credit Liability'),
};

export interface BalanceSheetSummary {
  liquidAssetsMad: number;
  reserveAssetsMad: number;
  growthAssetsMad: number;
  receivablesMad: number;
  totalAssetsMad: number;
  creditLiabilitiesMad: number;
  debtPayablesMad: number;
  totalLiabilitiesMad: number;
  netEquityMad: number;
  liquidSharePct: number;
  reserveSharePct: number;
  growthSharePct: number;
  debtToAssetPct: number;
  accountsByClass: Record<AccountingClass, Wallet[]>;
}

export function computeBalanceSheetSummary(
  wallets: Wallet[],
  options?: {
    stockPortfolioMad?: number;
    activeReceivablesMad?: number;
    activePayablesMad?: number;
  }
): BalanceSheetSummary {
  const accountsByClass: Record<AccountingClass, Wallet[]> = {
    'Liquid Asset': [],
    'Reserve Asset': [],
    'Growth Asset': [],
    'Credit Liability': [],
  };

  let liquidAssetsMad = 0;
  let reserveAssetsMad = 0;
  let growthWalletCashMad = 0;
  let creditLiabilitiesMad = 0;

  for (const w of wallets) {
    const meta = getAccountSubtypeMeta(w.accountSubtype, w.type);
    accountsByClass[meta.accountingClass].push(w);
    const bal = Number(w.balance ?? 0) || 0;

    if (meta.isLiability) {
      const explicitLiab = Number(w.liabilityBalance ?? 0) || 0;
      creditLiabilitiesMad += bal < 0 ? Math.abs(bal) : Math.max(0, explicitLiab);
    } else if (meta.accountingClass === 'Liquid Asset') {
      liquidAssetsMad += bal;
    } else if (meta.accountingClass === 'Reserve Asset') {
      reserveAssetsMad += bal;
    } else if (meta.accountingClass === 'Growth Asset') {
      growthWalletCashMad += bal;
    }
  }

  const stockPortfolioMad = Math.max(0, options?.stockPortfolioMad ?? 0);
  const growthAssetsMad = stockPortfolioMad > 0 ? Math.max(growthWalletCashMad, stockPortfolioMad) : growthWalletCashMad;
  const receivablesMad = Math.max(0, options?.activeReceivablesMad ?? 0);
  const debtPayablesMad = Math.max(0, options?.activePayablesMad ?? 0);

  const totalAssetsMad = Math.max(0, liquidAssetsMad) + Math.max(0, reserveAssetsMad) + Math.max(0, growthAssetsMad) + receivablesMad;
  const totalLiabilitiesMad = creditLiabilitiesMad + debtPayablesMad;
  const netEquityMad = liquidAssetsMad + reserveAssetsMad + growthAssetsMad + receivablesMad - totalLiabilitiesMad;

  const positiveAssetBase = Math.max(1, Math.max(0, liquidAssetsMad) + Math.max(0, reserveAssetsMad) + Math.max(0, growthAssetsMad));

  return {
    liquidAssetsMad,
    reserveAssetsMad,
    growthAssetsMad,
    receivablesMad,
    totalAssetsMad,
    creditLiabilitiesMad,
    debtPayablesMad,
    totalLiabilitiesMad,
    netEquityMad,
    liquidSharePct: (Math.max(0, liquidAssetsMad) / positiveAssetBase) * 100,
    reserveSharePct: (Math.max(0, reserveAssetsMad) / positiveAssetBase) * 100,
    growthSharePct: (Math.max(0, growthAssetsMad) / positiveAssetBase) * 100,
    debtToAssetPct: totalAssetsMad > 0 ? (totalLiabilitiesMad / totalAssetsMad) * 100 : 0,
    accountsByClass,
  };
}
