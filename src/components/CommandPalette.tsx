import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Search,
  Calculator,
  Plus,
  ArrowDownRight,
  ArrowUpRight,
  RefreshCw,
  X,
  CornerDownLeft,
  Landmark,
  Banknote,
  WalletCards,
  Bot,
  Palette,
  Inbox,
  FileSpreadsheet,
  Scale,
  GitBranch,
  Copy,
  TrendingUp,
  Target,
  Repeat,
  PanelLeft,
  LayoutGrid,
  PanelLeftClose,
  ShoppingBag,
  Zap,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  DashboardTab,
  KPI,
  Transaction,
  Debt,
  Goal,
  Subscription,
  InvestmentsData,
  WalletsWorkbenchSection,
  WishlistItem,
  FinancialContext,
} from '../types';
import { NAV_ITEMS } from '../config/navigation';
import { useTheme, THEME_PRESETS } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { getAccountSubtypeMeta } from '../lib/accountTaxonomy';
import { hasFeatureAccess, isTabAvailableForUser } from '../lib/entitlements';
import { parseNaturalQuickLog, type ParsedQuickLog } from '../lib/quickLogParser';
import { format } from 'date-fns';

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  setActiveTab: (tab: DashboardTab) => void;
  openTransaction: (id: string) => void;
  onOpenQuickTransaction: (initialType: 'Expense' | 'Income' | 'Transfer') => void;
  onOpenSmartCalculator: () => void;
  onOpenWalletsModal: () => void;
  kpis: KPI | null;
  transactions: Transaction[];
  debts: Debt[];
  goals: Goal[];
  subscriptions: Subscription[];
  wishlistItems?: WishlistItem[];
  contexts?: FinancialContext[];
  investmentsData: InvestmentsData | null;
  onQuickLogTransaction?: (parsed: ParsedQuickLog) => Promise<void> | void;
}

interface CommandItem {
  id: string;
  group: 'Quick Actions' | 'Navigation' | 'Wallets' | 'Recent Transactions' | 'Goals & Subscriptions' | 'Equities';
  title: string;
  subtitle?: string;
  badge?: string;
  badgeColor?: string;
  icon: React.FC<{ className?: string }>;
  onSelect: () => void;
  keywords?: string;
}

function evaluateSafeMathExpression(raw: string): { expression: string; value: number } | null {
  const cleaned = raw.trim().replace(/^=/, '').trim();
  if (!cleaned) return null;
  if (!/^[0-9+\-*/().%\s]+$/.test(cleaned) || !/\d/.test(cleaned)) return null;
  const hasOperator = /[+\-*/%]/.test(cleaned.replace(/^-/, ''));
  if (!raw.trim().startsWith('=') && !hasOperator) return null;

  try {
    let pos = 0;
    const str = cleaned.replace(/\s+/g, '');

    const parseExpression = (): number => {
      let val = parseTerm();
      while (pos < str.length && (str[pos] === '+' || str[pos] === '-')) {
        const op = str[pos++];
        const right = parseTerm();
        val = op === '+' ? val + right : val - right;
      }
      return val;
    };

    const parseTerm = (): number => {
      let val = parseFactor();
      while (pos < str.length && (str[pos] === '*' || str[pos] === '/' || str[pos] === '%')) {
        const op = str[pos++];
        const right = parseFactor();
        if ((op === '/' || op === '%') && right === 0) return NaN;
        val = op === '*' ? val * right : op === '/' ? val / right : val % right;
      }
      return val;
    };

    const parseFactor = (): number => {
      if (str[pos] === '+') {
        pos++;
        return parseFactor();
      }
      if (str[pos] === '-') {
        pos++;
        return -parseFactor();
      }
      if (str[pos] === '(') {
        pos++;
        const val = parseExpression();
        if (str[pos] !== ')') return NaN;
        pos++;
        return val;
      }
      const start = pos;
      while (pos < str.length && ((str[pos] >= '0' && str[pos] <= '9') || str[pos] === '.')) {
        pos++;
      }
      if (start === pos) return NaN;
      return parseFloat(str.slice(start, pos));
    };

    const result = parseExpression();
    if (pos !== str.length || !Number.isFinite(result)) return null;
    return { expression: cleaned, value: Math.round(result * 100) / 100 };
  } catch {
    return null;
  }
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  isOpen,
  onClose,
  setActiveTab,
  openTransaction,
  onOpenQuickTransaction,
  onOpenSmartCalculator,
  onOpenWalletsModal,
  kpis,
  transactions,
  debts,
  goals,
  subscriptions,
  wishlistItems = [],
  contexts = [],
  investmentsData,
  onQuickLogTransaction,
}) => {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [isLoggingQuickTx, setIsLoggingQuickTx] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const { user } = useAuth();
  const tier = user?.experienceTier;
  const isAdvanced = tier === 'advanced';
  const {
    theme,
    setTheme,
    desktopNavLayout,
    setDesktopNavLayout,
    sidebarCollapsed,
    toggleSidebarCollapsed,
  } = useTheme();

  const mathResult = useMemo(() => evaluateSafeMathExpression(query), [query]);
  const parsedQuickLog = useMemo(
    () =>
      parseNaturalQuickLog(query, {
        wallets: kpis?.accounts || [],
        contexts,
        kpis,
      }),
    [query, kpis, contexts],
  );

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [isOpen]);

  const allItems = useMemo<CommandItem[]>(() => {
    const items: CommandItem[] = [];

    if (parsedQuickLog && onQuickLogTransaction) {
      const sign = parsedQuickLog.type === 'Income' ? '+' : '-';
      const curSuffix =
        parsedQuickLog.currency !== 'MAD'
          ? ` (${parsedQuickLog.amountMad.toFixed(0)} MAD)`
          : '';
      const impactParts = [
        parsedQuickLog.category,
        parsedQuickLog.walletName,
        parsedQuickLog.contextName ? `#${parsedQuickLog.contextName}` : null,
        parsedQuickLog.safeToSpendAfter !== null
          ? `Safe-to-Spend → ${parsedQuickLog.safeToSpendAfter.toFixed(0)} MAD`
          : null,
      ].filter(Boolean);

      items.push({
        id: 'act-instant-quick-log',
        group: 'Quick Actions',
        title: `Log ${parsedQuickLog.type}: ${sign}${parsedQuickLog.amount.toFixed(2)} ${parsedQuickLog.currency}${curSuffix} · ${parsedQuickLog.notes}`,
        subtitle: impactParts.join(' · '),
        badge: isLoggingQuickTx ? 'Logging...' : 'Enter to Log',
        badgeColor:
          parsedQuickLog.type === 'Income'
            ? 'text-emerald-600 dark:text-emerald-400'
            : 'text-indigo-600 dark:text-indigo-400',
        icon: Zap,
        keywords: `${query} quick log instant ${parsedQuickLog.notes} ${parsedQuickLog.category}`,
        onSelect: () => {
          if (isLoggingQuickTx) return;
          setIsLoggingQuickTx(true);
          Promise.resolve(onQuickLogTransaction(parsedQuickLog))
            .then(() => {
              onClose();
            })
            .finally(() => {
              setIsLoggingQuickTx(false);
            });
        },
      });
    }

    if (mathResult && mathResult.value > 0) {
      const sts = kpis?.safeToSpend ?? 0;
      const daily = kpis?.dailyAllowance ?? 0;
      const stsPct = sts > 0 ? `${((mathResult.value / sts) * 100).toFixed(1)}% of Safe-to-Spend` : undefined;
      const daysImpact = daily > 0 ? `${(mathResult.value / daily).toFixed(1)} days of allowance` : undefined;
      items.push({
        id: 'act-inline-calc-copy',
        group: 'Quick Actions',
        title: `= ${mathResult.value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MAD`,
        subtitle: [`Expression: ${mathResult.expression}`, stsPct, daysImpact].filter(Boolean).join(' · '),
        badge: 'Copy Result',
        badgeColor: 'text-indigo-600 dark:text-indigo-400',
        icon: Copy,
        keywords: `${query} ${mathResult.expression} calculator math`,
        onSelect: () => {
          navigator.clipboard?.writeText(String(mathResult.value));
          window.dispatchEvent(
            new CustomEvent('truespend:toast', {
              detail: { message: `Copied ${mathResult.value.toFixed(2)} MAD to clipboard`, type: 'success' },
            })
          );
          onClose();
        },
      });
    }

    items.push(
      // 1. Quick Actions
      {
        id: 'act-manage-templates',
        group: 'Quick Actions',
        title: 'Smart Transaction Templates',
        subtitle: 'Create, edit, or 1-click prefill frequent transactions',
        badge: 'Templates',
        badgeColor: 'text-amber-600 dark:text-amber-400',
        icon: Zap,
        keywords: 'template smart quick prefill recurring shortcut',
        onSelect: () => {
          window.dispatchEvent(new CustomEvent('truespend:openTemplatesManager'));
          onClose();
        },
      },
      {
        id: 'act-log-expense',
        group: 'Quick Actions',
        title: 'Log New Expense',
        subtitle: 'Record a purchase or bill payment immediately',
        badge: 'Action',
        badgeColor: 'text-rose-600 dark:text-rose-400',
        icon: ArrowUpRight,
        keywords: 'add create spend expense buy transaction',
        onSelect: () => {
          onClose();
          onOpenQuickTransaction('Expense');
        },
      },
      {
        id: 'act-log-income',
        group: 'Quick Actions',
        title: 'Log New Income',
        subtitle: 'Record salary, freelance inflow, or reimbursement',
        badge: 'Action',
        badgeColor: 'text-emerald-600 dark:text-emerald-400',
        icon: ArrowDownRight,
        keywords: 'add create income salary deposit money',
        onSelect: () => {
          onClose();
          onOpenQuickTransaction('Income');
        },
      },
      {
        id: 'act-log-transfer',
        group: 'Quick Actions',
        title: 'Transfer Between Wallets',
        subtitle: 'Move money between Bank, Cash, Savings, or Brokerage',
        badge: 'Action',
        badgeColor: 'text-blue-600 dark:text-blue-400',
        icon: RefreshCw,
        keywords: 'transfer move bank cash wallet withdraw',
        onSelect: () => {
          onClose();
          onOpenQuickTransaction('Transfer');
        },
      },
      {
        id: 'act-smart-calc',
        group: 'Quick Actions',
        title: 'Open Tactile Smart Calculator',
        subtitle: 'Calculate expressions with live Safe-to-Spend & Work-Hour telemetry',
        badge: 'Tool',
        badgeColor: 'text-indigo-600 dark:text-indigo-400',
        icon: Calculator,
        keywords: 'calculator math work hours compound',
        onSelect: () => {
          onClose();
          onOpenSmartCalculator();
        },
      },
      {
        id: 'act-reconcile-wallets',
        group: 'Quick Actions',
        title: 'Accounts, Wallets & Accounting Workbench',
        subtitle: `Total Liquidity: ${(kpis?.totalLiquidity ?? 0).toFixed(2)} MAD across ${kpis?.accounts?.length ?? 0} accounts`,
        badge: 'Accounts',
        badgeColor: 'text-indigo-600 dark:text-indigo-400',
        icon: WalletCards,
        keywords: 'reconcile balance bank cash wallet adjust journal review inbox csv import counterparty',
        onSelect: () => {
          onClose();
          window.dispatchEvent(new CustomEvent<WalletsWorkbenchSection>('truespend:openAccountsSection', { detail: 'wallets' }));
        },
      },
      ...(isAdvanced
        ? [
            {
              id: 'act-review-inbox',
              group: 'Quick Actions' as const,
              title: 'Open Financial Review Inbox & Statement Import',
              subtitle: 'Confirm OCR receipts, CSV bank statement rows & automated rule drafts',
              badge: 'Inbox',
              badgeColor: 'text-emerald-600 dark:text-emerald-400',
              icon: Inbox,
              keywords: 'review inbox pending approval ocr receipt csv tsv statement import reconcile',
              onSelect: () => {
                onClose();
                window.dispatchEvent(
                  new CustomEvent<WalletsWorkbenchSection>('truespend:openAccountsSection', {
                    detail: 'review_inbox',
                  }),
                );
              },
            },
            {
              id: 'act-ledger-integrity',
              group: 'Quick Actions' as const,
              title: 'Double-Entry Journal & Integrity Diagnostics',
              subtitle: 'Audit Trial Balance parity, unjournaled items & counterparty aliases',
              badge: 'Ledger',
              badgeColor: 'text-teal-600 dark:text-teal-400',
              icon: FileSpreadsheet,
              keywords: 'double entry journal ledger trial balance integrity audit backfill',
              onSelect: () => {
                onClose();
                window.dispatchEvent(
                  new CustomEvent<WalletsWorkbenchSection>('truespend:openAccountsSection', {
                    detail: 'journal_audit',
                  }),
                );
              },
            },
            {
              id: 'act-networth-bridge',
              group: 'Quick Actions' as const,
              title: 'Net Worth Change Bridge & External Assets',
              subtitle: 'Attribute period wealth delta across Cash, Credit, Debt, Equities & Real Estate',
              badge: 'Bridge',
              badgeColor: 'text-indigo-600 dark:text-indigo-400',
              icon: Scale,
              keywords: 'net worth bridge change delta external assets liabilities real estate vehicle',
              onSelect: () => {
                setActiveTab('reports');
                onClose();
              },
            },
            {
              id: 'act-rules-engine',
              group: 'Quick Actions' as const,
              title: 'Automated Financial Rules & Execution Logs',
              subtitle: 'Configure deterministic rules for categorization, review alerts & goal funding',
              badge: 'Rules',
              badgeColor: 'text-purple-600 dark:text-purple-400',
              icon: GitBranch,
              keywords: 'rules automation triggers conditions execution logs',
              onSelect: () => {
                setActiveTab('settings');
                onClose();
              },
            },
          ]
        : []),
      {
        id: 'act-spex-audit',
        group: 'Quick Actions',
        title: 'Run Spex AI Financial Health Audit',
        subtitle: 'Launch Spex AI with an instant cycle diagnostic',
        badge: 'AI Agent',
        badgeColor: 'text-purple-600 dark:text-purple-400',
        icon: Bot,
        keywords: 'ai spex audit health checkup copilot',
        onSelect: () => {
          onClose();
          setActiveTab('chat');
          setTimeout(() => {
            window.dispatchEvent(
              new CustomEvent('truespend:sendChatPrompt', {
                detail: { prompt: 'Run a complete financial health audit and cash flow checkup' },
              })
            );
          }, 120);
        },
      },
      {
        id: 'act-nav-layout-toggle',
        group: 'Quick Actions',
        title:
          desktopNavLayout === 'side'
            ? 'Switch Desktop Navigation to Top Header Menu'
            : 'Switch Desktop Navigation to Side Menu Rail',
        subtitle:
          desktopNavLayout === 'side'
            ? 'Move navigation bar horizontally into the top header bar'
            : 'Move navigation items into a collapsible left sidebar rail',
        badge: desktopNavLayout === 'side' ? 'Side Active' : 'Top Active',
        badgeColor: 'text-indigo-600 dark:text-indigo-400',
        icon: desktopNavLayout === 'side' ? LayoutGrid : PanelLeft,
        keywords: 'menu layout side top header sidebar navigation rail switch',
        onSelect: () => {
          const next = desktopNavLayout === 'side' ? 'top' : 'side';
          setDesktopNavLayout(next);
          window.dispatchEvent(
            new CustomEvent('truespend:toast', {
              detail: {
                message: `Desktop navigation switched to ${next === 'side' ? 'Side Menu' : 'Top Menu'}.`,
                type: 'info',
              },
            })
          );
          onClose();
        },
      },
      ...(desktopNavLayout === 'side'
        ? [
            {
              id: 'act-sidebar-collapse-toggle',
              group: 'Quick Actions' as const,
              title: sidebarCollapsed ? 'Expand Left Navigation Sidebar' : 'Collapse Left Sidebar to Icon Rail',
              subtitle: sidebarCollapsed
                ? 'Show full navigation labels and section headings'
                : 'Maximize horizontal workspace width with icons',
              badge: sidebarCollapsed ? 'Compact' : 'Expanded',
              badgeColor: 'text-indigo-600 dark:text-indigo-400',
              icon: PanelLeftClose,
              keywords: 'collapse expand compact sidebar icon rail width',
              onSelect: () => {
                toggleSidebarCollapsed();
                onClose();
              },
            },
          ]
        : []),
      ...THEME_PRESETS.map((preset) => ({
        id: `act-theme-${preset.id}`,
        group: 'Quick Actions' as const,
        title: `Apply Theme: ${preset.name}`,
        subtitle: `${preset.tagline} · ${preset.defaultFontLabel}`,
        badge: theme === preset.id ? 'Active Theme' : 'Theme',
        badgeColor: 'text-indigo-600 dark:text-indigo-400',
        icon: Palette,
        keywords: `theme style appearance ${preset.id} ${preset.name.toLowerCase()} ${preset.tagline.toLowerCase()} ${preset.eraOrStyle.toLowerCase()} ${preset.mode} vintage dark light terminal emerald espresso sahara terracotta kyoto matcha rose gold tokyo cyber wall street abyss navy`,
        onSelect: () => {
          setTheme(preset.id);
          onClose();
        },
      })),

      // 2. Navigation (derived from unified NAV_ITEMS registry, filtered by tier and role)
      ...NAV_ITEMS.filter((navItem) =>
        isTabAvailableForUser(navItem.id, tier, user?.role)
      ).map((navItem) => {
        let subtitle = navItem.description;
        if (navItem.id === 'overview') {
          subtitle = `Safe to Spend: ${(kpis?.safeToSpend ?? 0).toFixed(0)} MAD · Health: ${kpis?.healthScore ?? 0}/100`;
        } else if (navItem.id === 'accounts') {
          subtitle = `${kpis?.accounts?.length ?? 0} accounts · Total Liquidity ${(kpis?.totalLiquidity ?? 0).toFixed(0)} MAD`;
        } else if (navItem.id === 'investments') {
          subtitle = `Portfolio Value: ${(investmentsData?.totalPortfolioValueMad ?? 0).toFixed(0)} MAD`;
        } else if (navItem.id === 'transactions') {
          subtitle = `${transactions.length} recorded transactions`;
        } else if (navItem.id === 'subscriptions') {
          subtitle = `${subscriptions.filter((s) => s.status === 'active').length} active recurring bills`;
        } else if (navItem.id === 'goals') {
          subtitle = `${goals.length} active savings targets`;
        } else if (navItem.id === 'wishlist') {
          const wantedCount = wishlistItems.filter((w) => w.status === 'wanted').length;
          subtitle = `${wantedCount} active planned items`;
        } else if (navItem.id === 'debts') {
          subtitle = `${debts.filter((d) => d.status === 'Pending').length} pending debt records`;
        }
        return {
          id: `nav-${navItem.id}`,
          group: 'Navigation' as const,
          title: navItem.label,
          subtitle,
          badge: navItem.groupLabel,
          icon: navItem.icon,
          keywords: `${navItem.keywords} ${navItem.groupLabel.toLowerCase()}`,
          onSelect: () => {
            setActiveTab(navItem.id);
            onClose();
          },
        };
      })
    );

    // 3. Wallets
    (kpis?.accounts || []).forEach((w) => {
      const meta = getAccountSubtypeMeta(w.accountSubtype, w.type);
      items.push({
        id: `wallet-${w.id}`,
        group: 'Wallets',
        title: `${w.name} (${meta.shortLabel})`,
        subtitle: `Current Balance: ${w.balance.toFixed(2)} ${w.currency || 'MAD'} · ${meta.safeToSpendNote}`,
        badge: `${w.balance.toFixed(0)} ${w.currency || 'MAD'}`,
        icon: w.type === 'Bank' ? Landmark : w.type === 'Cash' ? Banknote : WalletCards,
        keywords: `wallet account ${w.name} ${w.type} ${meta.label} ${meta.shortLabel} ${w.accountSubtype || ''} ${w.institutionName || ''}`,
        onSelect: () => {
          onClose();
          window.dispatchEvent(new CustomEvent<WalletsWorkbenchSection>('truespend:openAccountsSection', { detail: 'wallets' }));
        },
      });
    });

    // 4. Recent / Searchable Transactions
    transactions.slice(0, 60).forEach((tx) => {
      const amt = parseFloat(tx.amount) || 0;
      const dateLabel = format(new Date(tx.createdAt), 'MMM d, yyyy');
      items.push({
        id: `tx-${tx.id}`,
        group: 'Recent Transactions',
        title: tx.notes || tx.category || tx.type,
        subtitle: `${dateLabel} · ${tx.category || tx.type}`,
        badge: `${tx.type === 'Expense' ? '-' : tx.type === 'Income' ? '+' : ''}${amt.toFixed(2)} MAD`,
        badgeColor:
          tx.type === 'Income'
            ? 'text-emerald-600 dark:text-emerald-400'
            : tx.type === 'Expense'
            ? 'text-gray-900 dark:text-gray-100'
            : 'text-blue-600 dark:text-blue-400',
        icon: tx.type === 'Income' ? ArrowDownRight : tx.type === 'Transfer' ? RefreshCw : ArrowUpRight,
        keywords: `${tx.notes || ''} ${tx.category || ''} ${amt} ${dateLabel}`,
        onSelect: () => {
          onClose();
          openTransaction(tx.id);
        },
      });
    });

    // 5. Goals & Subscriptions
    goals.forEach((g) => {
      const cur = parseFloat(g.currentAmount) || 0;
      const tgt = parseFloat(g.targetAmount) || 0;
      items.push({
        id: `goal-${g.id}`,
        group: 'Goals & Subscriptions',
        title: `Goal: ${g.name}`,
        subtitle: `${cur.toLocaleString()} / ${tgt.toLocaleString()} MAD (${tgt > 0 ? ((cur / tgt) * 100).toFixed(0) : 0}%)`,
        badge: g.category || 'Goal',
        icon: Target,
        keywords: `goal ${g.name} ${g.category}`,
        onSelect: () => {
          setActiveTab('goals');
          onClose();
        },
      });
    });

    subscriptions.forEach((s) => {
      items.push({
        id: `sub-${s.id}`,
        group: 'Goals & Subscriptions',
        title: `Subscription: ${s.name}`,
        subtitle: `${parseFloat(s.amount).toFixed(0)} MAD / ${s.billingCycle} · ${s.status}`,
        badge: `${parseFloat(s.amount).toFixed(0)} MAD`,
        icon: Repeat,
        keywords: `subscription recurring ${s.name} ${s.category}`,
        onSelect: () => {
          setActiveTab('subscriptions');
          onClose();
        },
      });
    });

    wishlistItems
      .filter((w) => w.status === 'wanted')
      .slice(0, 15)
      .forEach((w) => {
        items.push({
          id: `wish-${w.id}`,
          group: 'Goals & Subscriptions',
          title: `Wishlist: ${w.name}`,
          subtitle: `${Number(w.estimatedPriceMad || w.estimatedPrice).toLocaleString()} MAD · ${w.priority}`,
          badge: `${Number(w.estimatedPriceMad || w.estimatedPrice).toFixed(0)} MAD`,
          icon: ShoppingBag,
          keywords: `wishlist ${w.name} ${w.category} ${w.merchant || ''}`,
          onSelect: () => {
            setActiveTab('wishlist');
            onClose();
          },
        });
      });

    // 6. Equities (Advanced mode only)
    if (hasFeatureAccess(tier, 'investments')) {
      (investmentsData?.positions || []).forEach((pos) => {
        items.push({
          id: `stock-${pos.id}`,
          group: 'Equities',
          title: `${pos.ticker} — ${pos.companyName}`,
          subtitle: `${pos.sharesNum} shares · Value: ${pos.marketValueMad.toFixed(0)} MAD`,
          badge: `${pos.unrealizedPnlPercent >= 0 ? '+' : ''}${pos.unrealizedPnlPercent.toFixed(1)}%`,
          badgeColor:
            pos.unrealizedPnlPercent >= 0
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-rose-600 dark:text-rose-400',
          icon: TrendingUp,
          keywords: `stock equity ${pos.ticker} ${pos.companyName} ${pos.sector}`,
          onSelect: () => {
            setActiveTab('investments');
            onClose();
          },
        });
      });
    }

    return items;
  }, [
    kpis,
    transactions,
    debts,
    goals,
    subscriptions,
    wishlistItems,
    investmentsData,
    theme,
    desktopNavLayout,
    sidebarCollapsed,
    mathResult,
    parsedQuickLog,
    isLoggingQuickTx,
    onQuickLogTransaction,
    query,
    tier,
    isAdvanced,
    user?.role,
    onClose,
    onOpenQuickTransaction,
    onOpenSmartCalculator,
    onOpenWalletsModal,
    setActiveTab,
    openTransaction,
    setTheme,
    setDesktopNavLayout,
    toggleSidebarCollapsed,
  ]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      // Default view when empty: Quick Actions + Navigation + top 4 recent transactions
      return allItems.filter(
        (item) =>
          item.group === 'Quick Actions' ||
          item.group === 'Navigation' ||
          (item.group === 'Recent Transactions' && allItems.indexOf(item) < 32)
      );
    }

    return allItems
      .filter((item) => {
        if (item.id === 'act-inline-calc-copy' || item.id === 'act-instant-quick-log') return true;
        const haystack = `${item.title} ${item.subtitle || ''} ${item.keywords || ''} ${item.group}`.toLowerCase();
        return q.split(/\s+/).every((word) => haystack.includes(word));
      })
      .slice(0, 30);
  }, [allItems, query]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) => (filteredItems.length > 0 ? (prev + 1) % filteredItems.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((prev) =>
          filteredItems.length > 0 ? (prev - 1 + filteredItems.length) % filteredItems.length : 0
        );
      } else if (e.key === 'Enter' && filteredItems[selectedIndex]) {
        e.preventDefault();
        filteredItems[selectedIndex].onSelect();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, filteredItems, selectedIndex, onClose]);

  // Group filtered items for clean presentation
  const groups = Array.from(new Set(filteredItems.map((i) => i.group)));

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="command-palette-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          className="fixed inset-0 z-[120] flex items-start justify-center bg-black/60 backdrop-blur-xs p-3 sm:p-6 pt-12 sm:pt-20"
        >
          <div
            className="fixed inset-0"
            onClick={onClose}
            aria-hidden="true"
          />
          <motion.div
            key="command-palette-panel"
            initial={{ opacity: 0, scale: 0.97, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: -4 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-10 w-full max-w-2xl overflow-hidden rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 shadow-2xl"
          >
            {/* Search Input Bar */}
            <div className="flex items-center gap-3 border-b border-gray-200 dark:border-gray-800 px-4 py-3.5">
              <Search className="h-5 w-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder='Search or quick-log (e.g. "45 MAD coffee cash #work", "=120*3")...'
                className="w-full bg-transparent text-sm sm:text-base text-gray-900 dark:text-gray-100 placeholder-gray-400 focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="rounded-md p-1 text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 hover:text-gray-600 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="rounded-md border border-gray-200 dark:border-gray-700 px-2 py-0.5 text-[11px] font-mono text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 shrink-0 cursor-pointer"
              >
                ESC
              </button>
            </div>

            {/* Results List */}
            <div ref={listRef} className="ts-scrollbar max-h-[65vh] overflow-y-auto p-2 divide-y divide-gray-100 dark:divide-gray-800/60">
          {filteredItems.length === 0 ? (
            <div className="py-12 px-4 text-center">
              <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                No matching commands, transactions, or accounts found
              </p>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                Try searching for "calculator", "groceries", "salary", or "audit"
              </p>
            </div>
          ) : (
            groups.map((groupName) => {
              const groupItems = filteredItems.filter((i) => i.group === groupName);
              return (
                <div key={groupName} className="py-2 first:pt-1 last:pb-1">
                  <div className="px-3 pb-1.5 text-[11px] font-semibold tracking-wider text-gray-400 dark:text-gray-500">
                    {groupName}
                  </div>
                  <div className="space-y-0.5">
                    {groupItems.map((item) => {
                      const flatIdx = filteredItems.indexOf(item);
                      const isSelected = flatIdx === selectedIndex;
                      const Icon = item.icon;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onMouseEnter={() => setSelectedIndex(flatIdx)}
                          onClick={item.onSelect}
                          className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                            isSelected
                              ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-950 dark:text-white'
                              : 'text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800/50'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                                isSelected
                                  ? 'border-indigo-200 dark:border-indigo-800 bg-white dark:bg-gray-900 text-indigo-600 dark:text-indigo-400'
                                  : 'border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-800/70 text-gray-500 dark:text-gray-400'
                              }`}
                            >
                              <Icon className="h-4 w-4" />
                            </div>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-gray-900 dark:text-gray-100">
                                {item.title}
                              </p>
                              {item.subtitle && (
                                <p className="truncate text-xs text-gray-500 dark:text-gray-400">
                                  {item.subtitle}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {item.badge && (
                              <span
                                className={`text-xs font-mono tabular-nums font-semibold ${
                                  item.badgeColor || 'text-gray-500 dark:text-gray-400'
                                }`}
                              >
                                {item.badge}
                              </span>
                            )}
                            {isSelected && (
                              <CornerDownLeft className="h-3.5 w-3.5 text-indigo-500 dark:text-indigo-400" />
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>

            {/* Footer Hint Bar */}
            <div className="flex items-center justify-between border-t border-gray-200 dark:border-gray-800 bg-gray-50/80 dark:bg-gray-900/90 px-4 py-2 text-[11px] text-gray-500 dark:text-gray-400">
              <div className="flex items-center gap-3">
                <span>
                  <strong className="font-mono text-gray-700 dark:text-gray-300">↑↓</strong> Navigate
                </span>
                <span>·</span>
                <span>
                  <strong className="font-mono text-gray-700 dark:text-gray-300">↵</strong> Execute
                </span>
                <span>·</span>
                <span>
                  <strong className="font-mono text-gray-700 dark:text-gray-300">ESC</strong> Close
                </span>
              </div>
              <span className="font-mono tabular-nums">
                Safe to Spend: {(kpis?.safeToSpend ?? 0).toFixed(0)} MAD
              </span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
