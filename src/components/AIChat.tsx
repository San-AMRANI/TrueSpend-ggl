import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import {
  buildSpexMessageEvidence,
  type SpexEvidenceContext,
  type SpexFeedbackRating,
} from '../features/intelligence/domain/spexEvidence';
import type { DashboardTab } from '../types';
import {
  Send,
  Loader2,
  Trash2,
  Mic,
  MicOff,
  Copy,
  Check,
  ChevronDown,
  Sparkles,
  Menu,
  Camera,
  ImagePlus,
  X,
  Volume2,
  VolumeX,
  Download,
  CheckCheck,
  TrendingUp,
  ShieldCheck,
  Zap,
  Cpu,
  Settings2,
  RefreshCw,
  ExternalLink,
  Info,
  Award,
  Layers,
  Wallet as WalletIcon,
  ArrowRightLeft,
  Target,
  Users,
  SlidersHorizontal,
  MessageSquare,
  Plus,
  Pin,
  Edit2,
  Search,
  FolderOpen,
  AlertTriangle,
  AudioLines,
  Landmark,
  Database,
  Cloud,
  CloudOff,
  Lock,
} from 'lucide-react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { SpexAvatar } from './common/SpexAvatar';
import type { SpexAnimationState } from './common/SpexSprite';
import { useAuth } from '../context/AuthContext';
import { cn } from '../lib/utils';
import { useDashboardData } from '../hooks/useDashboardData';
import {
  buildAiContextSnapshot,
  type AiDataFocusScope,
  type AiResponseDepth,
} from '../lib/aiContext';
import { speakText, stopAllSpeech } from '../lib/speechEngine';
import { useVoiceSettings } from '../hooks/useVoiceSettings';
import { getMesmVoiceById } from '../lib/voiceSettings';
import { mesmTts } from '../lib/mesmTtsEngine';
import {
  AVAILABLE_AI_MODELS as AVAILABLE_MODELS,
  MODEL_AUTO,
  MODEL_GEMINI_AUTO,
  MODEL_NVIDIA_AUTO,
  type AiModelOption as ModelOption,
  formatAiModelDisplayName,
  formatAiModelShortName,
  getAiProviderCategory,
  getSavedPreferredAiModel,
  isProviderAutoSelection,
  savePreferredAiModel,
  AI_MODEL_CHANGED_EVENT,
} from '../lib/aiModels';
import { prepareImageForAiUpload, formatImageBytes } from '../lib/imageUpload';
import {
  parseStructuredAiContent,
  looksLikeStructuredAiJson,
} from '../lib/chatJsonParser';
import type { AiActionImpactSimulation } from '../types';
import { getApiUrl } from '../lib/capacitorBridge';
import { generateProactiveSpexRoutines } from '../lib/spexRoutines';
import { LiveVoiceSessionModal } from './chat/LiveVoiceSessionModal';
import { ReceiptCameraModal } from './chat/ReceiptCameraModal';
import {
  AiModelRoutingPanel,
  DEFAULT_AI_PROVIDER_META,
  type AiProviderRoutingMeta,
} from './chat/AiModelRoutingPanel';
import { reconcileSelectiveCloudSync } from '../features/intelligence/domain/spexSyncEngine';
import {
  fetchCloudSpexConversations,
  pushCloudSpexConversation,
  removeCloudSpexConversation,
} from '../lib/spexSyncApi';

/**
 * Ensures Markdown tables have a blank line before the header row and valid GFM separator rows
 * so react-markdown + remark-gfm parses AI-generated tables reliably even when adjacent to text.
 */
function normalizeMarkdownTables(raw: string): string {
  if (!raw) return '';
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    const nextTrimmed = i + 1 < lines.length ? lines[i + 1].trim() : '';

    const looksLikeTableRow =
      trimmed.startsWith('|') && trimmed.endsWith('|') && trimmed.split('|').length >= 3;
    const nextLooksLikeSeparator =
      nextTrimmed.startsWith('|') &&
      nextTrimmed.endsWith('|') &&
      /^\|[\s:|-]+\|$/.test(nextTrimmed) &&
      nextTrimmed.includes('-');

    if (looksLikeTableRow && nextLooksLikeSeparator && out.length > 0) {
      const prevTrimmed = out[out.length - 1].trim();
      if (prevTrimmed !== '' && !prevTrimmed.startsWith('|')) {
        out.push('');
      }
    }

    out.push(line);
  }

  return out.join('\n');
}

const MARKDOWN_COMPONENTS = {
  table: ({ children, ...props }: any) => (
    <div className="my-3 w-full max-w-full overflow-x-auto ts-scrollbar touch-pan-x rounded-xl border border-gray-200 dark:border-gray-700 bg-white/95 dark:bg-gray-900/90 shadow-2xs">
      <table className="w-full min-w-max border-collapse text-left text-xs sm:text-sm" {...props}>
        {children}
      </table>
    </div>
  ),
  thead: ({ children, ...props }: any) => (
    <thead
      className="bg-gray-100/90 dark:bg-gray-800/90 text-gray-700 dark:text-gray-200 border-b border-gray-200 dark:border-gray-700"
      {...props}
    >
      {children}
    </thead>
  ),
  tbody: ({ children, ...props }: any) => (
    <tbody className="divide-y divide-gray-100 dark:divide-gray-800" {...props}>
      {children}
    </tbody>
  ),
  tr: ({ children, ...props }: any) => (
    <tr className="hover:bg-gray-50/80 dark:hover:bg-gray-800/50 transition-colors" {...props}>
      {children}
    </tr>
  ),
  th: ({ children, ...props }: any) => (
    <th
      className="px-3.5 py-2.5 font-semibold text-xs uppercase tracking-wider text-gray-600 dark:text-gray-300 whitespace-nowrap"
      {...props}
    >
      {children}
    </th>
  ),
  td: ({ children, ...props }: any) => (
    <td className="px-3.5 py-2.5 text-gray-800 dark:text-gray-200 align-top whitespace-nowrap sm:whitespace-normal" {...props}>
      {children}
    </td>
  ),
  pre: ({ children, ...props }: any) => (
    <pre
      className="my-2.5 w-full max-w-full overflow-x-auto ts-scrollbar touch-pan-x rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-100/80 dark:bg-gray-900 p-3 text-xs leading-relaxed font-mono text-gray-800 dark:text-gray-200"
      {...props}
    >
      {children}
    </pre>
  ),
  code: ({ className, children, ...props }: any) => {
    const isBlock = Boolean(className && className.includes('language-'));
    return (
      <code
        className={
          isBlock
            ? `${className} whitespace-pre font-mono`
            : 'break-words [overflow-wrap:anywhere] rounded bg-gray-100 dark:bg-gray-800 px-1 py-0.5 text-[0.85em] font-mono'
        }
        {...props}
      >
        {children}
      </code>
    );
  },
  a: ({ children, ...props }: any) => (
    <a className="break-words [overflow-wrap:anywhere]" {...props}>
      {children}
    </a>
  ),
};

const CHAT_SESSION_STORAGE_KEY = 'truespend_chat_session';

export interface FocusScopeDefinition {
  id: AiDataFocusScope;
  label: string;
  shortLabel: string;
  description: string;
  icon: React.FC<{ className?: string }>;
  prompts: string[];
}

export const DATA_FOCUS_SCOPES: FocusScopeDefinition[] = [
  {
    id: 'all',
    label: 'All Data (360° Full Context)',
    shortLabel: 'All at Once',
    description:
      'Complete visibility across 13-Subtype Wallets & GL Taxonomy, Financial Data Game & 12-KPI Matrix, Investments & Binance, External Assets, Operational Radar, Routine vs Combined Budgets, Variable Bills, Debts, Goals & Forecast.',
    icon: Layers,
    prompts: [
      '🌐 Run a deep 360° executive diagnostic across my Wallets, Data Game, Operational Radar, Budgets & Live Portfolio',
      '📈 Break down my Unified Net Worth (Liquid Cash + Stocks/Binance + External Physical Assets vs Debts & Credit Cards)',
      '💡 Give me 4 high-impact strategies to optimize my cash burn, variable bills, and wealth allocation this cycle',
    ],
  },
  {
    id: 'investments',
    label: 'Investments, Binance & Stocks',
    shortLabel: 'Stocks & Binance',
    description:
      'Deep focus on Live Binance Spot/Funding/Earn, Capital Reserve P&L reconciliation, trade fee drag, breakeven prices & 5-year DRIP dividends.',
    icon: TrendingUp,
    prompts: [
      '📈 Reconcile my Investment Reserve against my live Binance position ($USD & MAD) and explain every dirham of gain/loss',
      '💸 Forensic breakdown of all my positions: entry fees, exit fees, total loss on fees, exact breakeven prices & open-lot P&L',
      '🏆 Analyze my stocks & crypto holdings, dividend yield / 5-year DRIP projections, and propose a smart recovery & allocation plan',
    ],
  },
  {
    id: 'transactions',
    label: 'All Transactions & Ledger',
    shortLabel: 'Transactions',
    description:
      'Deep focus on your complete transaction history, category burn rates, recurring merchants, split-bill reimbursements & cash-flow trends.',
    icon: ArrowRightLeft,
    prompts: [
      '💳 Deep-dive into all my transactions: identify my top spending categories, merchant patterns, and hidden leaks',
      '📊 Compare my current financial cycle spending pace against previous cycles and highlight anomalies',
      '🔍 Which expenses gave me the lowest value this cycle and how much Safe-to-Spend can I reclaim?',
    ],
  },
  {
    id: 'wallets',
    label: 'Wallets & Accounting Taxonomy',
    shortLabel: 'Wallets',
    description:
      'Deep focus on 13-subtype Wallets & GL codes (Liquid, Reserve, Growth, Credit Liabilities), Safe-to-Spend waterfall math, emergency buffer & capital flows.',
    icon: WalletIcon,
    prompts: [
      '🏦 Audit all my Wallets across Liquid, Reserve, Growth & Credit classes and walk through my exact Safe-to-Spend waterfall',
      '🔄 Analyze my capital transfers between Bank and Investment wallets and recommend optimal liquidity balancing',
      '🛡️ Is my Emergency Buffer and Daily Allowance properly distributed across my active accounts?',
    ],
  },
  {
    id: 'budgets',
    label: 'Budgets & Retained in Bank',
    shortLabel: 'Budgets',
    description:
      'Deep focus on Routine Monthly vs Combined category caps, Bank-as-Savings Retained in Bank, burn pace & overspend prevention.',
    icon: Target,
    prompts: [
      '🎯 Audit all my category budgets: which categories are on pace, warning, or at risk of exhaustion before payday?',
      '⚖️ Analyze my Routine Monthly spend vs Retained in Bank savings rate and suggest exact budget adjustments',
      '💡 Propose an optimized budget plan for the rest of this financial cycle based on my real spending habits',
    ],
  },
  {
    id: 'debts_goals',
    label: 'Debts, Goals & Variable Bills',
    shortLabel: 'Debts & Bills',
    description:
      'Deep focus on Payable/Receivable debts, savings goals progress, fixed subscriptions & variable utility bills with rolling baselines.',
    icon: Users,
    prompts: [
      '🤝 Review all my Payable & Receivable debts, Fixed & Variable Bills, and Savings Goals with a prioritized plan',
      '🔁 Audit my recurring subscriptions and variable utility bills: how much monthly burn can I optimize?',
      '🎯 How fast can I hit my savings goals while keeping my daily allowance comfortable?',
    ],
  },
  {
    id: 'assets_radar',
    label: 'External Assets & Operational Radar',
    shortLabel: 'Assets & Radar',
    description:
      'Deep focus on External Physical Assets & Liabilities, Upcoming Commitments, Variable Utility Bills, Pending Reviews & Ledger Integrity.',
    icon: Landmark,
    prompts: [
      '🏛️ Audit my External Assets & Liabilities, flag stale valuations, and compute my True Unified Net Worth vs Liquid Net Worth',
      '📡 Review my Operational Radar: upcoming commitments, variable utility bills due soon, and any pending reviews or integrity warnings',
      '⚡ Help me declare a new external asset, create an automation rule, or record a variable bill payment right now',
    ],
  },
  {
    id: 'forecast',
    label: 'Forecast & Cycle Report Card',
    shortLabel: 'Forecast & Grade',
    description:
      'Deep focus on 90-day & 12-month net worth projections, survival runway, What-If simulations & Cycle Report Card grade.',
    icon: Award,
    prompts: [
      '🎓 Give me my complete Financial Cycle Report Card, letter grade, top wins, top leaks & payday capital allocation plan',
      '🔮 Project my Net Worth, Liquidity & Investment Portfolio over the next 90 days and 12 months',
      '⚡ Simulate: What if I invest 500 MAD more each payday while cutting 15% of variable dining/shopping spend?',
    ],
  },
];

export const RESPONSE_DEPTH_OPTIONS: {
  id: AiResponseDepth;
  label: string;
  shortLabel: string;
  badge: string;
  description: string;
}[] = [
  {
    id: 'deep_creative',
    label: 'Deep & Creative (Max Output)',
    shortLabel: 'Deep & Creative',
    badge: '8K Tokens • Rich Tables',
    description:
      'Expansive, multi-section executive analysis with full forensic math, Markdown tables, and creative wealth strategies.',
  },
  {
    id: 'balanced',
    label: 'Balanced CFO',
    shortLabel: 'Balanced',
    badge: 'Standard Depth',
    description:
      'Structured breakdown with clear tables, key metrics, and actionable next steps.',
  },
  {
    id: 'concise',
    label: 'Concise & Fast',
    shortLabel: 'Concise',
    badge: 'Quick Summary',
    description:
      'Compact bullet points focused strictly on immediate numbers and quick answers.',
  },
];

const PROMPT_TOPICS = [
  {
    id: 'stocks',
    label: 'Stocks & Binance',
    icon: TrendingUp,
    prompts: [
      '📈 Reconcile my 879 MAD Investment Reserve vs live Binance balance & explain my net gain/loss',
      '💸 Show fees, loss on fees, breakeven price & open-lot P&L for every position and trade',
      '🏆 Analyze my stocks, dividends & 5-year DRIP compounding + suggest creative portfolio moves',
    ],
  },
  {
    id: 'audit',
    label: '360° Full Audit',
    icon: ShieldCheck,
    prompts: [
      '🌐 Run a complete 360° audit across Wallets, Transactions, Budgets & Live Investments',
      '📈 Calculate my current Safe-to-Spend waterfall, runway, and net worth',
      '💡 Where are my biggest spending leaks and wealth opportunities this cycle?',
    ],
  },
  {
    id: 'daily',
    label: 'Daily Burn & Wallets',
    icon: Zap,
    prompts: [
      '💰 What can I safely spend today and how are my wallets balanced?',
      '💳 Deep-dive into all my recent transactions and category burn rates',
      '📅 How many days left until payday and how is my pace tracking?',
    ],
  },
  {
    id: 'retrospective',
    label: 'Report Card',
    icon: Award,
    prompts: [
      '🎓 Give me my financial cycle report card, letter grade & archetype',
      '🏆 What were my biggest wins and spending leaks this cycle?',
      '💰 Recommend my next payday capital allocations across Savings & Stocks',
    ],
  },
  {
    id: 'whatif',
    label: 'What-If Simulator',
    icon: Sparkles,
    prompts: [
      '🔮 What if I make an unplanned 800 MAD purchase today?',
      '📈 What if I allocate 600 MAD from Safe-to-Spend into dividend stocks?',
      '🎯 What if I boost my savings goal by 500 MAD and trim dining by 20%?',
    ],
  },
  {
    id: 'assets_radar',
    label: 'Assets & Radar',
    icon: Landmark,
    prompts: [
      '🏛️ Audit my External Assets & Liabilities and compare Liquid vs Total Unified Net Worth',
      '📡 Check my Operational Radar: what bills, commitments, or pending reviews need my attention?',
      '⚙️ Create an automation rule or roll over my category budgets into the new cycle',
    ],
  },
  {
    id: 'receipt',
    label: 'Receipts & Multi-Log',
    icon: Camera,
    prompts: [
      '🧾 I have a receipt to scan and log',
      '☕ Log coffee: 30 MAD Cash at Starbucks',
      '🛒 Log groceries: 450 MAD Bank at Marjane',
    ],
  },
];

const FALLBACK_SUGGESTIONS = [
  '📈 Deep audit of my Binance & Stock positions, fees & breakeven',
  '🌐 Run a complete 360° audit across all my data',
  '💳 Analyze all my transactions and spending categories',
];

export { AVAILABLE_MODELS, type ModelOption };

export interface ModelStatusInfo {
  id: string;
  provider?: 'nvidia' | 'gemini';
  name: string;
  badge: string;
  dailyQuota: number | string;
  rpm: number;
  description: string;
  recommendedFor: string;
  isAvailable: boolean;
  isExhausted: boolean;
  cooldownRemainingSeconds: number;
}

function getChatSessionId() {
  const existing = localStorage.getItem(CHAT_SESSION_STORAGE_KEY);
  if (existing && /^[A-Za-z0-9_-]{1,128}$/.test(existing)) return existing;

  const sessionId = crypto.randomUUID().replace(/-/g, '_');
  localStorage.setItem(CHAT_SESSION_STORAGE_KEY, sessionId);
  return sessionId;
}

function formatRelativeTime(timestamp: number): string {
  const seconds = Math.floor((Date.now() - timestamp) / 1000);
  if (seconds < 10) return 'just now';
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

interface AiAction {
  type: string;
  summary: string;
  parameters: Record<string, unknown>;
}

interface Message {
  role: 'user' | 'assistant' | 'system';
  content: string;
  imageUrl?: string;
  modelUsed?: string;
  requestedModel?: string;
  responseTimeMs?: number;
  quotaFallback?: boolean;
  fallbackReason?: string;
  focusScopesUsed?: AiDataFocusScope[];
  responseDepthUsed?: AiResponseDepth;
  actions?: AiAction[];
  actionStatus?: 'approved' | 'rejected';
  impactSimulation?: AiActionImpactSimulation;
  simulatingActions?: boolean;
  simulationError?: string;
  suggestions?: string[];
  timestamp: number;
}

export interface ChatConversation {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  focusScopes: AiDataFocusScope[];
  responseDepth: AiResponseDepth;
  pinned?: boolean;
  messages: Message[];
  /** Explicit per-conversation opt-in for encrypted cross-device cloud sync. Defaults to false (Local Only). */
  cloudSync?: boolean;
  /** Last confirmed server sync timestamp (ms). */
  cloudSyncedAt?: number;
  /** True when a cloud-synced thread has local changes awaiting upload. */
  pendingCloudSync?: boolean;
  /** Owner account ID that synced this thread. */
  cloudOwnerId?: string;
}

const CONVERSATIONS_STORAGE_KEY = 'truespend_chat_conversations_v1';
const ACTIVE_CONVERSATION_STORAGE_KEY = 'truespend_active_conversation_id';

function createDefaultWelcomeMessage(focusScopes: AiDataFocusScope[] = ['all']): Message {
  const primaryScope =
    DATA_FOCUS_SCOPES.find((s) => s.id === focusScopes[0]) || DATA_FOCUS_SCOPES[0];
  return {
    role: 'assistant',
    content:
      "At your service, sir. I am **Spex**, your TrueSpend financial & portfolio intelligence.\n\nAll telemetry is online — I have live visibility across your **13-subtype wallets & GL taxonomy**, **Data Game streaks & 12-KPI matrix**, **Binance & stock forensics**, **Routine vs Combined budgets**, **fixed & variable utility bills**, **pocket-sweep closeouts**, and **operational radar**.\n\nHow shall we begin, sir? Use **Threads** for separate briefings or refine **Focus** in the top bar anytime.",
    timestamp: Date.now(),
    suggestions: primaryScope.prompts,
  };
}

function deriveConversationTitle(messages: Message[], fallback = 'New Financial Thread'): string {
  const firstUserMsg = messages.find((m) => m.role === 'user' && m.content.trim().length > 0);
  if (!firstUserMsg) return fallback;
  const cleaned = firstUserMsg.content
    .replace(/^[^\w\d$€£]+/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return fallback;
  return cleaned.length > 44 ? `${cleaned.slice(0, 42)}…` : cleaned;
}

interface AIChatProps {
  onDataChange?: () => void;
  setActiveTab?: (tab: DashboardTab) => void;
  evidenceContext?: SpexEvidenceContext;
}

// Animated typing dots
function TypingDots() {
  return (
    <div className="flex items-center gap-1.5 py-1">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="h-2 w-2 rounded-full bg-indigo-400 dark:bg-indigo-500 opacity-60"
          style={{ animation: `typingBounce 1.2s ease-in-out ${i * 0.18}s infinite` }}
        />
      ))}
    </div>
  );
}

function unwrapStructuredAiContent(
  rawContent: string,
  existingActions?: AiAction[],
  existingSuggestions?: string[],
): {
  reply: string;
  actions: AiAction[];
  suggestions: string[];
} {
  const safeSuggestions = Array.isArray(existingSuggestions) ? existingSuggestions : [];
  const parsed = parseStructuredAiContent(
    rawContent,
    Array.isArray(existingActions) ? existingActions : [],
    safeSuggestions === FALLBACK_SUGGESTIONS ? [] : safeSuggestions,
    safeSuggestions,
  );
  return {
    reply: parsed.reply,
    actions: parsed.actions as AiAction[],
    suggestions: parsed.suggestions,
  };
}

function sanitizeStoredMessage(m: Message): Message {
  if (!m || m.role !== 'assistant' || typeof m.content !== 'string') return m;
  const trimmed = m.content.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('```') && !looksLikeStructuredAiJson(trimmed)) {
    return m;
  }
  const unwrapped = unwrapStructuredAiContent(m.content, m.actions, m.suggestions);
  if (unwrapped.reply === m.content) return m;
  return {
    ...m,
    content: unwrapped.reply,
    actions: unwrapped.actions,
    suggestions: unwrapped.suggestions.length > 0 ? unwrapped.suggestions : m.suggestions,
  };
}

// Single message bubble
function MessageBubble({
  msg: rawMsg,
  idx,
  onAction,
  onSpeak,
  isPlayingAudio,
  isAudioLoading,
  evidenceContext,
  onNavigateTab,
}: {
  msg: Message;
  idx: number;
  onAction: (index: number, approve: boolean | 'simulate') => void;
  onSpeak?: (text: string, index: number) => void;
  isPlayingAudio?: boolean;
  isAudioLoading?: boolean;
  evidenceContext?: SpexEvidenceContext;
  onNavigateTab?: (tab: DashboardTab) => void;
}) {
  const { user } = useAuth();
  const msg = useMemo(() => sanitizeStoredMessage(rawMsg), [rawMsg]);
  const [copied, setCopied] = useState(false);
  const [showEvidence, setShowEvidence] = useState(false);
  const feedbackKey = `truespend_spex_feedback_v1_${user?.id || 'default'}_${msg.timestamp}`;
  const [feedbackRating, setFeedbackRating] = useState<SpexFeedbackRating | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const saved = localStorage.getItem(feedbackKey);
      if (saved === 'useful' || saved === 'not_relevant' || saved === 'incorrect') return saved;
    } catch {}
    return null;
  });
  const [relTime, setRelTime] = useState(() => formatRelativeTime(msg.timestamp));
  const isUser = msg.role === 'user';

  const evidence = useMemo(() => {
    if (isUser) return null;
    return buildSpexMessageEvidence(msg.content, {
      ...evidenceContext,
      asOfIso: new Date(msg.timestamp || Date.now()).toISOString(),
    });
  }, [isUser, msg.content, msg.timestamp, evidenceContext]);

  const handleFeedback = (rating: SpexFeedbackRating) => {
    const next = feedbackRating === rating ? null : rating;
    setFeedbackRating(next);
    try {
      if (next) localStorage.setItem(feedbackKey, next);
      else localStorage.removeItem(feedbackKey);
    } catch {}
  };

  useEffect(() => {
    const id = setInterval(() => setRelTime(formatRelativeTime(msg.timestamp)), 30_000);
    return () => clearInterval(id);
  }, [msg.timestamp]);

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  }, [msg.content]);

  return (
    <div
      className={cn(
        'group flex flex-col gap-1.5 w-full',
        isUser ? 'items-end' : 'items-start',
        'animate-slideIn',
      )}
      style={{ animationDelay: `${idx * 0.02}s`, animationFillMode: 'both' }}
    >
      {!isUser && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 ml-0.5">
          <SpexAvatar
            className="h-6 w-6 shrink-0"
            clickable
            useSprite
            state={idx === 0 ? 'waving' : 'idle'}
          />
          <span className="text-xs font-semibold text-gray-800 dark:text-gray-100">Spex</span>
          <span className="text-[11px] text-gray-400 dark:text-gray-500 tabular-nums">
            · {relTime}
          </span>
          {msg.modelUsed && (
            <span
              className={cn(
                'text-[11px] truncate max-w-[260px]',
                msg.quotaFallback
                  ? 'font-medium text-amber-600 dark:text-amber-400'
                  : 'text-gray-400 dark:text-gray-500',
              )}
              title={
                msg.quotaFallback
                  ? msg.fallbackReason ||
                    `Failover: requested ${formatAiModelDisplayName(msg.requestedModel)} → responded via ${formatAiModelDisplayName(msg.modelUsed)}`
                  : `Responded via ${formatAiModelDisplayName(msg.modelUsed)}${msg.responseTimeMs ? ` (${(msg.responseTimeMs / 1000).toFixed(1)}s)` : ''}`
              }
            >
              {msg.quotaFallback
                ? `· failover → ${formatAiModelShortName(msg.modelUsed)}`
                : `· ${formatAiModelShortName(msg.modelUsed)}`}
            </span>
          )}
        </div>
      )}

      <div
        className={cn(
          'flex gap-2 min-w-0',
          isUser
            ? 'flex-row-reverse max-w-[88%] sm:max-w-[75%]'
            : 'flex-row w-full max-w-full',
        )}
      >
        <div
          className={cn(
            'relative min-w-0 max-w-full rounded-2xl px-4 py-3 text-sm leading-relaxed',
            isUser
              ? 'bg-indigo-600 dark:bg-indigo-700 text-white rounded-br-sm shadow-2xs'
              : 'w-full pt-4 sm:pt-3.5 bg-gray-50/80 dark:bg-gray-900/80 text-gray-800 dark:text-gray-100 border border-gray-200/80 dark:border-gray-800 rounded-tl-sm',
          )}
        >
          {msg.imageUrl && (
            <div className="mb-2.5 overflow-hidden rounded-xl border border-white/20 bg-black/10">
              <img
                src={msg.imageUrl}
                alt="Uploaded receipt or document"
                className="max-h-56 w-auto max-w-full object-contain rounded-lg"
              />
            </div>
          )}

          {isUser ? (
            <span className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{msg.content}</span>
          ) : (
            <div className="prose prose-sm max-w-none w-full min-w-0 text-gray-800 dark:text-gray-200 prose-p:leading-relaxed prose-p:my-1.5 prose-pre:max-w-full prose-pre:overflow-x-auto prose-pre:text-gray-800 dark:prose-pre:text-gray-200 prose-pre:bg-gray-50 dark:prose-pre:bg-gray-900 prose-strong:text-indigo-800 dark:prose-strong:text-indigo-300 prose-headings:text-indigo-900 dark:prose-headings:text-indigo-300 prose-headings:font-semibold prose-a:text-indigo-600 dark:prose-a:text-indigo-400 prose-ul:my-1.5 prose-li:my-0.5 break-words [overflow-wrap:anywhere]">
              <Markdown remarkPlugins={[remarkGfm]} components={MARKDOWN_COMPONENTS}>
                {normalizeMarkdownTables(msg.content)}
              </Markdown>
            </div>
          )}

          {/* Action buttons — assistant messages */}
          {!isUser && (
            <div className="absolute -top-2.5 right-2 flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
              <button
                type="button"
                onClick={() => onSpeak?.(msg.content, idx)}
                title={isPlayingAudio ? 'Stop speech' : 'Listen with Gemini Speech (TTS)'}
                className={cn(
                  'rounded-full p-1 border shadow-xs transition-colors',
                  isPlayingAudio
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-white dark:bg-gray-800 text-gray-500 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700 hover:text-indigo-600',
                )}
              >
                {isAudioLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : isPlayingAudio ? (
                  <VolumeX className="w-3.5 h-3.5" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5" />
                )}
              </button>

              <button
                type="button"
                onClick={handleCopy}
                title="Copy message"
                className="bg-white dark:bg-gray-700 text-gray-500 dark:text-gray-300 border border-gray-200 dark:border-gray-600 rounded-full p-1 shadow-xs hover:bg-gray-50 dark:hover:bg-gray-600 hover:text-indigo-600 transition-colors"
              >
                {copied ? (
                  <Check className="w-3.5 h-3.5 text-green-500" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Action proposal panel */}
      {!isUser && msg.actions && msg.actions.length > 0 && (
        <div className="mt-1.5 rounded-xl border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/90 dark:bg-indigo-950/40 p-3 w-full min-w-0 max-w-full animate-fadeIn shadow-xs">
          <div className="flex items-center justify-between gap-2 mb-2 pb-1.5 border-b border-indigo-200/60 dark:border-indigo-800/60">
            <span className="text-[11px] font-bold text-indigo-900 dark:text-indigo-200 flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
              {msg.actions.length === 1
                ? 'Proposed Financial Action'
                : `${msg.actions.length} Proposed Actions`}
            </span>
            {msg.actions.length > 1 && !msg.actionStatus && user?.experienceTier === 'advanced' && (
              <button
                type="button"
                onClick={() => onAction(idx, true)}
                className="rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700 transition-colors shadow-xs flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <CheckCheck className="w-3 h-3" />
                Approve All
              </button>
            )}
          </div>

          <div className="space-y-1.5 min-w-0">
            {msg.actions.map((action, actionIndex) => (
              <div
                key={actionIndex}
                className="flex items-start gap-2 min-w-0 bg-white/70 dark:bg-gray-800/60 border border-indigo-100 dark:border-indigo-900/40 rounded-lg p-2 text-[11px] text-gray-800 dark:text-gray-200"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-indigo-500 mt-1.5 flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-gray-900 dark:text-gray-100 break-words [overflow-wrap:anywhere]">{action.summary}</p>
                </div>
              </div>
            ))}
          </div>

          {!msg.actionStatus && (msg.simulatingActions || msg.simulationError || msg.impactSimulation) && (
            <div className="mt-2.5 rounded-lg border border-indigo-200/80 dark:border-indigo-800/60 bg-white/90 dark:bg-gray-900/80 p-2.5 text-[11px] space-y-2">
              {msg.simulatingActions && (
                <div className="flex items-center gap-1.5 text-indigo-600 dark:text-indigo-300 font-medium">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Simulating pre-execution cash &amp; buffer impact...</span>
                </div>
              )}

              {msg.simulationError && (
                <p className="text-rose-600 dark:text-rose-400 font-medium">
                  Simulation error: {msg.simulationError}
                </p>
              )}

              {msg.impactSimulation && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-gray-900 dark:text-white flex items-center gap-1">
                      <Zap className="w-3.5 h-3.5 text-amber-500" />
                      Simulated Ledger Impact (No Changes Applied Yet)
                    </span>
                    {msg.impactSimulation.breachesEmergencyBuffer && (
                      <span className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-[10px] font-bold flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3" /> Buffer Breach
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 font-mono tabular-nums">
                    <div className="rounded bg-gray-50 dark:bg-gray-800/70 p-2">
                      <div className="text-[10px] font-sans text-gray-500">Safe to Spend</div>
                      <div className="font-bold text-gray-900 dark:text-white">
                        {msg.impactSimulation.before.safeToSpendMad.toFixed(0)} →{' '}
                        <span
                          className={
                            msg.impactSimulation.deltaSafeToSpendMad >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }
                        >
                          {msg.impactSimulation.after.safeToSpendMad.toFixed(0)} MAD
                        </span>
                      </div>
                      <div className="text-[10px] text-gray-500">
                        ({msg.impactSimulation.deltaSafeToSpendMad >= 0 ? '+' : ''}
                        {msg.impactSimulation.deltaSafeToSpendMad.toFixed(2)} MAD)
                      </div>
                    </div>

                    <div className="rounded bg-gray-50 dark:bg-gray-800/70 p-2">
                      <div className="text-[10px] font-sans text-gray-500">Daily Allowance</div>
                      <div className="font-bold text-gray-900 dark:text-white">
                        {msg.impactSimulation.before.dailyAllowanceMad.toFixed(0)} →{' '}
                        <span
                          className={
                            msg.impactSimulation.deltaDailyAllowanceMad >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }
                        >
                          {msg.impactSimulation.after.dailyAllowanceMad.toFixed(0)} MAD
                        </span>
                      </div>
                      <div className="text-[10px] text-gray-500">
                        ({msg.impactSimulation.deltaDailyAllowanceMad >= 0 ? '+' : ''}
                        {msg.impactSimulation.deltaDailyAllowanceMad.toFixed(2)} / day)
                      </div>
                    </div>

                    <div className="rounded bg-gray-50 dark:bg-gray-800/70 p-2">
                      <div className="text-[10px] font-sans text-gray-500">Total Liquidity</div>
                      <div className="font-bold text-gray-900 dark:text-white">
                        {msg.impactSimulation.before.totalLiquidityMad.toFixed(0)} →{' '}
                        <span
                          className={
                            msg.impactSimulation.deltaLiquidityMad >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }
                        >
                          {msg.impactSimulation.after.totalLiquidityMad.toFixed(0)} MAD
                        </span>
                      </div>
                      <div className="text-[10px] text-gray-500">
                        ({msg.impactSimulation.deltaLiquidityMad >= 0 ? '+' : ''}
                        {msg.impactSimulation.deltaLiquidityMad.toFixed(2)} MAD)
                      </div>
                    </div>
                  </div>

                  {msg.impactSimulation.warnings?.length > 0 && (
                    <ul className="space-y-0.5 text-[10px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 rounded p-2">
                      {msg.impactSimulation.warnings.map((w, wi) => (
                        <li key={wi}>• {w}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}

          {!msg.actionStatus ? (
            user?.experienceTier === 'advanced' ? (
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={msg.simulatingActions}
                  onClick={() => onAction(idx, 'simulate')}
                  className="rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 px-3 py-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-colors flex items-center gap-1 disabled:opacity-50"
                >
                  <Zap className="w-3 h-3" />
                  {msg.simulatingActions ? 'Simulating...' : msg.impactSimulation ? 'Re-simulate' : 'Simulate Impact'}
                </button>
                <button
                  type="button"
                  onClick={() => onAction(idx, true)}
                  className="rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-indigo-700 transition-colors shadow-xs flex items-center gap-1"
                >
                  <Check className="w-3 h-3" />
                  Approve
                </button>
                <button
                  type="button"
                  onClick={() => onAction(idx, false)}
                  className="rounded-lg border border-indigo-200 dark:border-indigo-700 bg-white dark:bg-indigo-950 px-3 py-1.5 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-900/50 transition-colors flex items-center gap-1"
                >
                  <X className="w-3 h-3" />
                  Reject
                </button>
              </div>
            ) : (
              <p className="mt-2.5 text-[11px] text-gray-600 dark:text-gray-300">
                Conversational guidance only in Basic Mode — switch to Advanced (Free) in Settings to simulate or execute ledger actions.
              </p>
            )
          ) : (
            <p
              className={cn(
                'mt-2 text-[11px] font-semibold flex items-center gap-1.5',
                msg.actionStatus === 'approved'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-500 dark:text-rose-400',
              )}
            >
              {msg.actionStatus === 'approved' ? (
                <>
                  <CheckCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>Approved and applied to your account.</span>
                </>
              ) : (
                <>
                  <X className="w-3.5 h-3.5 shrink-0" />
                  <span>Rejected — no changes made.</span>
                </>
              )}
            </p>
          )}
        </div>
      )}

      {/* Phase 9.1 — "Why did SPEX say this?" Evidence Drawer + Feedback Controls */}
      {!isUser && evidence && (
        <div className="w-full max-w-full space-y-1.5 pl-0.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              aria-expanded={showEvidence}
              onClick={() => setShowEvidence((v) => !v)}
              className="inline-flex items-center gap-1.5 text-[11px] font-medium text-gray-500 dark:text-gray-400 hover:text-indigo-600 dark:hover:text-indigo-300 transition-colors cursor-pointer"
            >
              <Info className="w-3.5 h-3.5 text-indigo-500" />
              <span>Why did SPEX say this?</span>
              <ChevronDown
                className={cn(
                  'w-3 h-3 transition-transform',
                  showEvidence && 'rotate-180'
                )}
              />
            </button>

            <div className="flex items-center gap-1" role="group" aria-label="Rate SPEX answer">
              {(
                [
                  { id: 'useful', label: 'Useful' },
                  { id: 'not_relevant', label: 'Not relevant' },
                  { id: 'incorrect', label: 'Incorrect' },
                ] as const
              ).map((opt) => {
                const selected = feedbackRating === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleFeedback(opt.id)}
                    className={cn(
                      'px-2 py-0.5 rounded-md border text-[10px] font-medium transition-colors cursor-pointer',
                      selected
                        ? opt.id === 'useful'
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300'
                          : opt.id === 'incorrect'
                          ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300'
                          : 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300'
                        : 'bg-white/70 dark:bg-gray-900/60 border-gray-200 dark:border-gray-800 text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {showEvidence && (
            <div className="rounded-xl border border-indigo-100 dark:border-indigo-900/60 bg-indigo-50/40 dark:bg-indigo-950/20 p-3 text-[11px] space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-gray-600 dark:text-gray-300 font-medium">
                  {evidence.freshnessLabel}
                </span>
                <div className="flex flex-wrap items-center gap-1">
                  {evidence.statementKinds.map((kind) => (
                    <span
                      key={kind}
                      className={cn(
                        'px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide',
                        kind === 'factual'
                          ? 'bg-emerald-100/80 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300'
                          : kind === 'calculation'
                          ? 'bg-indigo-100/80 dark:bg-indigo-950/70 text-indigo-800 dark:text-indigo-300'
                          : 'bg-amber-100/80 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300'
                      )}
                    >
                      {kind === 'factual'
                        ? 'Factual Data'
                        : kind === 'calculation'
                        ? 'Calculated Insight'
                        : 'Suggestion'}
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {evidence.sourceLinks.map((src) => (
                  <button
                    key={src.id}
                    type="button"
                    onClick={() => {
                      if (onNavigateTab) onNavigateTab(src.targetTab);
                      else
                        window.dispatchEvent(
                          new CustomEvent('truespend:setTab', { detail: src.targetTab })
                        );
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 hover:border-indigo-400 text-gray-700 dark:text-gray-200 hover:text-indigo-600 dark:hover:text-indigo-300 transition-colors cursor-pointer"
                    title={src.detail}
                  >
                    <ExternalLink className="w-3 h-3 text-indigo-500" />
                    <span className="font-medium">{src.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {isUser && (
        <span className="text-[11px] text-gray-400 dark:text-gray-500 mr-1 tabular-nums select-none">
          {relTime}
        </span>
      )}
    </div>
  );
}

export function AIChat({ onDataChange, setActiveTab, evidenceContext }: AIChatProps = {}) {
  // Data Context Focus Selection (supports 'all' or multi-selecting specific scopes)
  const [focusScopes, setFocusScopes] = useState<AiDataFocusScope[]>(() => {
    try {
      const saved = localStorage.getItem('truespend_ai_focus_scopes');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return ['all'];
  });

  // Response Size & Creativity Depth Selection
  const [responseDepth, setResponseDepth] = useState<AiResponseDepth>(() => {
    const saved = localStorage.getItem('truespend_ai_response_depth') as AiResponseDepth | null;
    if (saved === 'deep_creative' || saved === 'balanced' || saved === 'concise') {
      return saved;
    }
    return 'deep_creative';
  });

  // Full Ledger & All Data Mode — gives SPEX every transaction and financial domain without pruning
  const [includeAllData, setIncludeAllData] = useState<boolean>(() => {
    try {
      return localStorage.getItem('truespend_ai_include_all_data_v1') === 'true';
    } catch {
      return false;
    }
  });

  // Multi-Conversation State (with automatic migration from legacy truespend_chat_history_v2)
  const [conversations, setConversations] = useState<ChatConversation[]>(() => {
    try {
      const savedConvs = localStorage.getItem(CONVERSATIONS_STORAGE_KEY);
      if (savedConvs) {
        const parsed = JSON.parse(savedConvs);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((conv: ChatConversation) => ({
            ...conv,
            messages: Array.isArray(conv.messages)
              ? conv.messages.map(sanitizeStoredMessage)
              : [createDefaultWelcomeMessage(['all'])],
          }));
        }
      }
    } catch (e) {
      console.error('Failed to parse conversations list', e);
    }

    // Migrate legacy single-thread history if present
    let initialMessages: Message[] = [createDefaultWelcomeMessage(['all'])];
    try {
      const legacy = localStorage.getItem('truespend_chat_history_v2');
      if (legacy) {
        const parsedLegacy = JSON.parse(legacy);
        if (Array.isArray(parsedLegacy) && parsedLegacy.length > 0) {
          initialMessages = parsedLegacy.map(sanitizeStoredMessage);
        }
      }
    } catch {}

    const firstConv: ChatConversation = {
      id: `conv_${Date.now()}`,
      title: deriveConversationTitle(initialMessages, '360° Portfolio & Finance Session'),
      createdAt: initialMessages[0]?.timestamp || Date.now(),
      updatedAt: initialMessages[initialMessages.length - 1]?.timestamp || Date.now(),
      focusScopes: ['all'],
      responseDepth: 'deep_creative',
      pinned: true,
      messages: initialMessages,
    };
    return [firstConv];
  });

  const [activeConversationId, setActiveConversationId] = useState<string>(() => {
    const savedId = localStorage.getItem(ACTIVE_CONVERSATION_STORAGE_KEY);
    return savedId || '';
  });

  const activeConversation = useMemo(() => {
    return (
      conversations.find((c) => c.id === activeConversationId) ||
      conversations[0]
    );
  }, [conversations, activeConversationId]);

  // Ensure activeConversationId is always valid
  useEffect(() => {
    if (activeConversation && activeConversation.id !== activeConversationId) {
      setActiveConversationId(activeConversation.id);
    }
  }, [activeConversation, activeConversationId]);

  useEffect(() => {
    if (activeConversationId) {
      try {
        localStorage.setItem(ACTIVE_CONVERSATION_STORAGE_KEY, activeConversationId);
      } catch {}
    }
  }, [activeConversationId]);

  const messages = activeConversation?.messages || [];

  const setMessages = useCallback(
    (updater: Message[] | ((prev: Message[]) => Message[])) => {
      setConversations((prevConvs) => {
        const targetId =
          prevConvs.find((c) => c.id === activeConversationId)?.id || prevConvs[0]?.id;
        if (!targetId) return prevConvs;

        return prevConvs.map((conv) => {
          if (conv.id !== targetId) return conv;
          const nextMessages =
            typeof updater === 'function' ? updater(conv.messages) : updater;
          const isDefaultTitle =
            conv.title === 'New Financial Thread' ||
            conv.title === '360° Portfolio & Finance Session' ||
            conv.title.startsWith('New ');
          const nextTitle = isDefaultTitle
            ? deriveConversationTitle(nextMessages, conv.title)
            : conv.title;
          return {
            ...conv,
            messages: nextMessages,
            title: nextTitle,
            updatedAt: Date.now(),
            pendingCloudSync: conv.cloudSync ? true : conv.pendingCloudSync,
          };
        });
      });
    },
    [activeConversationId],
  );

  // Conversation Sidebar / Drawer UI state
  const [showConversationsPanel, setShowConversationsPanel] = useState(false);
  const [showMobileControlsSheet, setShowMobileControlsSheet] = useState(false);
  const [conversationSearch, setConversationSearch] = useState('');
  const [conversationFilter, setConversationFilter] = useState<'all' | 'cloud' | 'local'>('all');
  const [syncingConversationIds, setSyncingConversationIds] = useState<Record<string, boolean>>({});
  const [isRefreshingCloud, setIsRefreshingCloud] = useState(false);
  const [cloudSyncNotice, setCloudSyncNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const removeFromCloudRef = useRef<((convId: string) => void) | null>(null);
  const [editingConvId, setEditingConvId] = useState<string | null>(null);
  const [editingConvTitle, setEditingConvTitle] = useState('');

  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [chatSessionId] = useState(getChatSessionId);
  const [showScrollBtn, setShowScrollBtn] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [activeTopic, setActiveTopic] = useState<string>('stocks');
  const [playingAudioIndex, setPlayingAudioIndex] = useState<number | null>(null);
  const [audioLoadingIndex, setAudioLoadingIndex] = useState<number | null>(null);
  const currentAudioRef = useRef<HTMLAudioElement | null>(null);
  const stopAudioPlayerRef = useRef<(() => void) | null>(null);

  const { voiceSettings, updateVoiceSettings } = useVoiceSettings();
  const isVoiceMode = voiceSettings.autoSpeakAiReplies;
  const [showLiveVoiceModal, setShowLiveVoiceModal] = useState(false);

  useEffect(() => {
    const openFromWidget = () => setShowLiveVoiceModal(true);
    if ((window as any).__truespendPendingOpenLiveCall) {
      delete (window as any).__truespendPendingOpenLiveCall;
      setShowLiveVoiceModal(true);
    }
    window.addEventListener('truespend:openLiveCall', openFromWidget);
    return () => window.removeEventListener('truespend:openLiveCall', openFromWidget);
  }, []);

  useEffect(() => {
    if (voiceSettings.engine === 'mesm-tts') {
      const timer = window.setTimeout(() => {
        void mesmTts.warmUp(voiceSettings.voiceId);
      }, 1200);
      return () => window.clearTimeout(timer);
    }
  }, [voiceSettings.engine, voiceSettings.voiceId]);

  const handleLiveTurnCommitted = useCallback(
    (userTranscript: string, assistantTranscript: string) => {
      const now = Date.now();
      setMessages((prev) => {
        const next = [...prev];
        if (userTranscript.trim()) {
          next.push({
            role: 'user',
            content: `🎙️ ${userTranscript.trim()}`,
            timestamp: now - 1000,
          });
        }
        if (assistantTranscript.trim()) {
          next.push({
            role: 'assistant',
            content: assistantTranscript.trim(),
            modelUsed: 'gemini-4-live',
            timestamp: now,
          });
        }
        return next;
      });
    },
    [setMessages],
  );

  // Persist all conversations safely (omit heavy inline base64 images from localStorage so quota never overflows)
  useEffect(() => {
    try {
      const stripHeavyImages = (msgs: Message[]) =>
        msgs.map((m) =>
          m.imageUrl && m.imageUrl.startsWith('data:') && m.imageUrl.length > 60_000
            ? { ...m, imageUrl: undefined }
            : m,
        );
      const safeConversations = conversations.map((conv) => ({
        ...conv,
        messages: stripHeavyImages(conv.messages),
      }));
      localStorage.setItem(CONVERSATIONS_STORAGE_KEY, JSON.stringify(safeConversations));
      if (activeConversation?.messages) {
        localStorage.setItem(
          'truespend_chat_history_v2',
          JSON.stringify(stripHeavyImages(activeConversation.messages)),
        );
      }
    } catch (e) {
      console.error('Failed to persist conversations', e);
    }
  }, [conversations, activeConversation]);

  const handleCreateNewConversation = useCallback(
    (presetScopes?: AiDataFocusScope[]) => {
      if (stopAudioPlayerRef.current) {
        stopAudioPlayerRef.current();
        stopAudioPlayerRef.current = null;
      }
      if (currentAudioRef.current) {
        currentAudioRef.current.pause();
        currentAudioRef.current = null;
      }
      setPlayingAudioIndex(null);

      const scopesToUse = presetScopes || focusScopes;
      const scopeLabel = scopesToUse.includes('all')
        ? 'New Financial Thread'
        : `New ${
            DATA_FOCUS_SCOPES.find((s) => s.id === scopesToUse[0])?.shortLabel || 'Focused'
          } Thread`;

      const newConv: ChatConversation = {
        id: `conv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: scopeLabel,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        focusScopes: scopesToUse,
        responseDepth,
        pinned: false,
        cloudSync: false,
        messages: [createDefaultWelcomeMessage(scopesToUse)],
      };

      setConversations((prev) => [newConv, ...prev]);
      setActiveConversationId(newConv.id);
      setInput('');
      setEditingConvId(null);
      if (typeof window !== 'undefined' && window.innerWidth < 640) {
        setShowConversationsPanel(false);
        setShowMobileControlsSheet(false);
      }
    },
    [focusScopes, responseDepth],
  );

  const handleSelectConversation = useCallback((conv: ChatConversation) => {
    setActiveConversationId(conv.id);
    if (conv.focusScopes && conv.focusScopes.length > 0) {
      setFocusScopes(conv.focusScopes);
      try {
        localStorage.setItem('truespend_ai_focus_scopes', JSON.stringify(conv.focusScopes));
      } catch {}
    }
    if (conv.responseDepth) {
      setResponseDepth(conv.responseDepth);
      try {
        localStorage.setItem('truespend_ai_response_depth', conv.responseDepth);
      } catch {}
    }
    setEditingConvId(null);
    if (typeof window !== 'undefined' && window.innerWidth < 640) {
      setShowConversationsPanel(false);
    }
  }, []);

  const handleDeleteConversation = useCallback(
    (convId: string, e?: React.MouseEvent) => {
      e?.stopPropagation();
      let wasCloudSynced = false;
      setConversations((prev) => {
        const target = prev.find((c) => c.id === convId);
        wasCloudSynced = Boolean(target?.cloudSync);
        const remaining = prev.filter((c) => c.id !== convId);
        if (remaining.length === 0) {
          const fresh: ChatConversation = {
            id: `conv_${Date.now()}`,
            title: 'New Financial Thread',
            createdAt: Date.now(),
            updatedAt: Date.now(),
            focusScopes,
            responseDepth,
            pinned: false,
            cloudSync: false,
            messages: [createDefaultWelcomeMessage(focusScopes)],
          };
          setActiveConversationId(fresh.id);
          return [fresh];
        }
        if (convId === activeConversationId) {
          setActiveConversationId(remaining[0].id);
        }
        return remaining;
      });
      if (wasCloudSynced) {
        removeFromCloudRef.current?.(convId);
      }
    },
    [activeConversationId, focusScopes, responseDepth],
  );

  const handleTogglePinConversation = useCallback((convId: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setConversations((prev) =>
      prev.map((c) =>
        c.id === convId
          ? {
              ...c,
              pinned: !c.pinned,
              updatedAt: c.cloudSync ? Date.now() : c.updatedAt,
              pendingCloudSync: c.cloudSync ? true : c.pendingCloudSync,
            }
          : c,
      ),
    );
  }, []);

  const handleSaveRenameConversation = useCallback((convId: string) => {
    const trimmed = editingConvTitle.trim();
    if (trimmed) {
      setConversations((prev) =>
        prev.map((c) =>
          c.id === convId
            ? {
                ...c,
                title: trimmed,
                updatedAt: Date.now(),
                pendingCloudSync: c.cloudSync ? true : c.pendingCloudSync,
              }
            : c,
        ),
      );
    }
    setEditingConvId(null);
    setEditingConvTitle('');
  }, [editingConvTitle]);

  const cloudSyncedCount = useMemo(
    () => conversations.filter((c) => Boolean(c.cloudSync)).length,
    [conversations],
  );
  const localOnlyCount = useMemo(
    () => conversations.length - cloudSyncedCount,
    [conversations.length, cloudSyncedCount],
  );

  const filteredConversations = useMemo(() => {
    const q = conversationSearch.trim().toLowerCase();
    const list = conversations.filter((c) => {
      if (conversationFilter === 'cloud' && !c.cloudSync) return false;
      if (conversationFilter === 'local' && c.cloudSync) return false;
      if (!q) return true;
      if (c.title.toLowerCase().includes(q)) return true;
      return c.messages.some((m) => m.content.toLowerCase().includes(q));
    });
    return [...list].sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) {
        return a.pinned ? -1 : 1;
      }
      return b.updatedAt - a.updatedAt;
    });
  }, [conversations, conversationSearch, conversationFilter]);

  const handleToggleFocusScope = (scopeId: AiDataFocusScope) => {
    setFocusScopes((prev) => {
      let next: AiDataFocusScope[];
      if (scopeId === 'all') {
        next = ['all'];
      } else {
        const withoutAll = prev.filter((s) => s !== 'all');
        if (withoutAll.includes(scopeId)) {
          const filtered = withoutAll.filter((s) => s !== scopeId);
          next = filtered.length === 0 ? ['all'] : filtered;
        } else {
          next = [...withoutAll, scopeId];
        }
      }
      try {
        localStorage.setItem('truespend_ai_focus_scopes', JSON.stringify(next));
      } catch {}
      setConversations((convs) =>
        convs.map((c) =>
          c.id === activeConversationId
            ? {
                ...c,
                focusScopes: next,
                updatedAt: c.cloudSync ? Date.now() : c.updatedAt,
                pendingCloudSync: c.cloudSync ? true : c.pendingCloudSync,
              }
            : c,
        ),
      );
      return next;
    });
  };

  const handleChangeResponseDepth = (depth: AiResponseDepth) => {
    setResponseDepth(depth);
    try {
      localStorage.setItem('truespend_ai_response_depth', depth);
    } catch {}
    setConversations((convs) =>
      convs.map((c) =>
        c.id === activeConversationId
          ? {
              ...c,
              responseDepth: depth,
              updatedAt: c.cloudSync ? Date.now() : c.updatedAt,
              pendingCloudSync: c.cloudSync ? true : c.pendingCloudSync,
            }
          : c,
      ),
    );
  };

  const toggleVoiceMode = () => {
    updateVoiceSettings({ autoSpeakAiReplies: !voiceSettings.autoSpeakAiReplies });
  };

  // Model Routing & Quota Failover state
  const [selectedModel, setSelectedModel] = useState<string>(() => getSavedPreferredAiModel());
  const [allowFallback, setAllowFallback] = useState<boolean>(() => {
    return localStorage.getItem('truespend_allow_fallback') !== 'false';
  });
  const [showModelDropdown, setShowModelDropdown] = useState(false);
  const [showDesktopFocusPopover, setShowDesktopFocusPopover] = useState(false);
  const [showQuotaModal, setShowQuotaModal] = useState(false);
  const [modelStatuses, setModelStatuses] = useState<ModelStatusInfo[]>([]);
  const [isResettingCooldowns, setIsResettingCooldowns] = useState(false);
  const [isAutoFallenBack, setIsAutoFallenBack] = useState(false);
  const [currentAutoPrimary, setCurrentAutoPrimary] = useState<string>('');
  const [providerMeta, setProviderMeta] = useState<AiProviderRoutingMeta>(DEFAULT_AI_PROVIDER_META);

  const selectedProviderCategory = getAiProviderCategory(selectedModel);
  const activeModelButtonLabel = useMemo(() => {
    if (selectedModel === MODEL_AUTO) {
      return isAutoFallenBack && currentAutoPrimary
        ? `Auto (${formatAiModelShortName(currentAutoPrimary)})`
        : 'Smart Auto';
    }
    if (selectedModel === MODEL_NVIDIA_AUTO) {
      return providerMeta.isNvidiaFallenBack && providerMeta.currentNvidiaPrimary
        ? `NVIDIA (${formatAiModelShortName(providerMeta.currentNvidiaPrimary)})`
        : 'NVIDIA Auto';
    }
    if (selectedModel === MODEL_GEMINI_AUTO) {
      return providerMeta.isGeminiFallenBack && providerMeta.currentGeminiPrimary
        ? `Gemini (${formatAiModelShortName(providerMeta.currentGeminiPrimary)})`
        : 'Gemini Auto';
    }
    return AVAILABLE_MODELS.find((m) => m.id === selectedModel)?.shortName || selectedModel;
  }, [selectedModel, isAutoFallenBack, currentAutoPrimary, providerMeta]);

  const modelDropdownRef = useRef<HTMLDivElement>(null);
  const desktopFocusPopoverRef = useRef<HTMLDivElement>(null);

  const [selectedImage, setSelectedImage] = useState<{
    data: string;
    mimeType: string;
    previewUrl: string;
    sizeLabel?: string;
    source?: 'camera' | 'file';
  } | null>(null);
  const [isProcessingImage, setIsProcessingImage] = useState(false);
  const [showReceiptCamera, setShowReceiptCamera] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [voiceSupported] = useState(
    () => 'webkitSpeechRecognition' in window || 'SpeechRecognition' in window,
  );
  const { token, user } = useAuth();

  // ─── Selective Cross-Device Encrypted Cloud Sync ─────────────────────────
  const conversationsRef = useRef<ChatConversation[]>(conversations);
  conversationsRef.current = conversations;
  const inFlightPushIdsRef = useRef<Set<string>>(new Set());
  const cloudNoticeTimerRef = useRef<number | null>(null);

  const showCloudNotice = useCallback((type: 'success' | 'error', text: string) => {
    setCloudSyncNotice({ type, text });
    if (cloudNoticeTimerRef.current) {
      window.clearTimeout(cloudNoticeTimerRef.current);
    }
    cloudNoticeTimerRef.current = window.setTimeout(() => {
      setCloudSyncNotice(null);
      cloudNoticeTimerRef.current = null;
    }, 3600);
  }, []);

  useEffect(() => {
    return () => {
      if (cloudNoticeTimerRef.current) {
        window.clearTimeout(cloudNoticeTimerRef.current);
      }
    };
  }, []);

  const pushConversationToCloud = useCallback(
    async (conv: ChatConversation, options?: { notifyOnSuccess?: boolean }) => {
      if (!token || !conv.cloudSync) return;
      if (inFlightPushIdsRef.current.has(conv.id)) return;
      inFlightPushIdsRef.current.add(conv.id);
      setSyncingConversationIds((prev) => ({ ...prev, [conv.id]: true }));
      try {
        const res = await pushCloudSpexConversation(token, conv);
        const syncedAt = res.conversation?.syncedAt || res.serverTime || Date.now();
        setConversations((prev) =>
          prev.map((item) => {
            if (item.id !== conv.id || !item.cloudSync) return item;
            const changedWhileInFlight = item.updatedAt > conv.updatedAt;
            return {
              ...item,
              cloudSyncedAt: syncedAt,
              cloudOwnerId: user?.id || item.cloudOwnerId,
              pendingCloudSync: changedWhileInFlight,
            };
          }),
        );
        if (options?.notifyOnSuccess) {
          showCloudNotice('success', 'Synced & encrypted across all devices.');
        }
      } catch (err: any) {
        if (options?.notifyOnSuccess) {
          showCloudNotice('error', err?.message || 'Offline — will sync automatically when online.');
        }
      } finally {
        inFlightPushIdsRef.current.delete(conv.id);
        setSyncingConversationIds((prev) => {
          const next = { ...prev };
          delete next[conv.id];
          return next;
        });
      }
    },
    [token, user?.id, showCloudNotice],
  );

  const pullCloudConversations = useCallback(
    async (options?: { manual?: boolean }) => {
      if (!token) return;
      if (options?.manual) {
        setIsRefreshingCloud(true);
      }
      try {
        const res = await fetchCloudSpexConversations(token);
        const currentLocal = conversationsRef.current;
        const reconciled = reconcileSelectiveCloudSync({
          localConversations: currentLocal,
          cloudConversations: res.conversations || [],
          cloudTombstones: res.tombstones || [],
          currentUserId: user?.id || null,
        });

        // Ensure at least one conversation remains if the last visible thread was removed remotely
        let nextConversations = reconciled.conversations.map((conv) => ({
          ...conv,
          messages: Array.isArray(conv.messages) && conv.messages.length > 0
            ? conv.messages.map(sanitizeStoredMessage)
            : [createDefaultWelcomeMessage(conv.focusScopes || ['all'])],
        }));

        if (nextConversations.length === 0) {
          nextConversations = [
            {
              id: `conv_${Date.now()}`,
              title: 'New Financial Thread',
              createdAt: Date.now(),
              updatedAt: Date.now(),
              focusScopes: ['all'],
              responseDepth: 'deep_creative',
              pinned: false,
              cloudSync: false,
              messages: [createDefaultWelcomeMessage(['all'])],
            },
          ];
        }

        if (
          reconciled.addedFromCloudCount > 0 ||
          reconciled.updatedFromCloudCount > 0 ||
          reconciled.removedByTombstoneCount > 0
        ) {
          setConversations(nextConversations);
        }

        // Flush only threads that were ALREADY explicitly opted into cloudSync
        for (const toPush of reconciled.conversationsToPush) {
          if (toPush.cloudSync) {
            void pushConversationToCloud(toPush);
          }
        }

        if (options?.manual) {
          const syncedTotal = nextConversations.filter((c) => c.cloudSync).length;
          showCloudNotice(
            'success',
            syncedTotal > 0
              ? `Cloud up to date (${syncedTotal} synced thread${syncedTotal === 1 ? '' : 's'}).`
              : 'Cloud up to date. No threads opted in yet.',
          );
        }
      } catch (err: any) {
        if (options?.manual) {
          showCloudNotice('error', err?.message || 'Unable to reach cloud sync right now.');
        }
      } finally {
        if (options?.manual) {
          setIsRefreshingCloud(false);
        }
      }
    },
    [token, user?.id, pushConversationToCloud, showCloudNotice],
  );

  const handleToggleCloudSyncConversation = useCallback(
    async (convId: string, e?: React.MouseEvent) => {
      e?.stopPropagation();
      if (!token) {
        showCloudNotice('error', 'Sign in to sync conversations across devices.');
        return;
      }

      const target = conversationsRef.current.find((c) => c.id === convId);
      if (!target) return;

      if (target.cloudSync) {
        // Turn OFF cloud sync: keep full conversation locally, remove from cloud so other devices stop showing it
        setConversations((prev) =>
          prev.map((c) =>
            c.id === convId
              ? {
                  ...c,
                  cloudSync: false,
                  pendingCloudSync: false,
                  cloudSyncedAt: undefined,
                }
              : c,
          ),
        );
        setSyncingConversationIds((prev) => ({ ...prev, [convId]: true }));
        try {
          await removeCloudSpexConversation(token, convId);
          showCloudNotice('success', 'Removed from cloud — kept locally on this device.');
        } catch (err: any) {
          showCloudNotice('error', err?.message || 'Kept locally, but cloud removal failed.');
        } finally {
          setSyncingConversationIds((prev) => {
            const next = { ...prev };
            delete next[convId];
            return next;
          });
        }
      } else {
        // Turn ON cloud sync for this specific conversation
        const now = Date.now();
        const updatedConv: ChatConversation = {
          ...target,
          cloudSync: true,
          pendingCloudSync: true,
          cloudOwnerId: user?.id || target.cloudOwnerId,
          updatedAt: now,
        };
        setConversations((prev) => prev.map((c) => (c.id === convId ? updatedConv : c)));
        await pushConversationToCloud(updatedConv, { notifyOnSuccess: true });
      }
    },
    [token, user?.id, pushConversationToCloud, showCloudNotice],
  );

  useEffect(() => {
    removeFromCloudRef.current = (convId: string) => {
      if (!token) return;
      void removeCloudSpexConversation(token, convId).catch(() => undefined);
    };
  }, [token]);

  // Initial pull on auth + focus/visibility/reconnect + lightweight 45s poll
  useEffect(() => {
    if (!token) return;
    void pullCloudConversations();

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void pullCloudConversations();
      }
    };
    const handleOnline = () => {
      void pullCloudConversations();
    };
    window.addEventListener('focus', handleOnline);
    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibility);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void pullCloudConversations();
      }
    }, 45_000);

    return () => {
      window.removeEventListener('focus', handleOnline);
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.clearInterval(intervalId);
    };
  }, [token, pullCloudConversations]);

  // Debounced auto-push ONLY for conversations explicitly marked `cloudSync === true`
  useEffect(() => {
    if (!token) return;
    const pendingSynced = conversations.filter((c) => c.cloudSync && c.pendingCloudSync);
    if (pendingSynced.length === 0) return;

    const timer = window.setTimeout(() => {
      for (const conv of pendingSynced) {
        void pushConversationToCloud(conv);
      }
    }, 900);

    return () => window.clearTimeout(timer);
  }, [conversations, token, pushConversationToCloud]);

  useEffect(() => {
    const syncModel = () => {
      setSelectedModel(getSavedPreferredAiModel());
    };
    window.addEventListener(AI_MODEL_CHANGED_EVENT, syncModel);
    window.addEventListener('storage', syncModel);
    return () => {
      window.removeEventListener(AI_MODEL_CHANGED_EVENT, syncModel);
      window.removeEventListener('storage', syncModel);
    };
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (modelDropdownRef.current && !modelDropdownRef.current.contains(e.target as Node)) {
        setShowModelDropdown(false);
      }
      if (
        desktopFocusPopoverRef.current &&
        !desktopFocusPopoverRef.current.contains(e.target as Node)
      ) {
        setShowDesktopFocusPopover(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowModelDropdown(false);
        setShowDesktopFocusPopover(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  const fetchModelStatuses = useCallback(async () => {
    try {
      const res = await fetch(getApiUrl('/api/chat/models'), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.models)) {
          setModelStatuses(data.models);
        }
        setIsAutoFallenBack(Boolean(data.isAutoFallenBack));
        if (typeof data.currentAutoPrimary === 'string') {
          setCurrentAutoPrimary(data.currentAutoPrimary);
        }
        setProviderMeta({
          currentAutoPrimary: typeof data.currentAutoPrimary === 'string' ? data.currentAutoPrimary : '',
          currentNvidiaPrimary: typeof data.currentNvidiaPrimary === 'string' ? data.currentNvidiaPrimary : '',
          currentGeminiPrimary: typeof data.currentGeminiPrimary === 'string' ? data.currentGeminiPrimary : '',
          isAutoFallenBack: Boolean(data.isAutoFallenBack),
          isNvidiaFallenBack: Boolean(data.isNvidiaFallenBack),
          isGeminiFallenBack: Boolean(data.isGeminiFallenBack),
          nvidiaConfigured: data.nvidiaConfigured !== false,
          geminiConfigured: data.geminiConfigured !== false,
          nvidiaWorkingCount: typeof data.nvidiaWorkingCount === 'number' ? data.nvidiaWorkingCount : 0,
          nvidiaTotalCount: typeof data.nvidiaTotalCount === 'number' ? data.nvidiaTotalCount : 12,
          geminiWorkingCount: typeof data.geminiWorkingCount === 'number' ? data.geminiWorkingCount : 0,
          geminiTotalCount: typeof data.geminiTotalCount === 'number' ? data.geminiTotalCount : 4,
        });
      }
    } catch {}
  }, [token]);

  useEffect(() => {
    fetchModelStatuses();
  }, [fetchModelStatuses]);

  const handleModelChange = (modelId: string) => {
    const valid = savePreferredAiModel(modelId);
    setSelectedModel(valid);
    setShowModelDropdown(false);
  };

  const handleToggleFallback = (enabled: boolean) => {
    setAllowFallback(enabled);
    localStorage.setItem('truespend_allow_fallback', enabled ? 'true' : 'false');
  };

  const handleResetCooldowns = async () => {
    setIsResettingCooldowns(true);
    try {
      const res = await fetch(getApiUrl('/api/chat/reset-cooldown'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        await fetchModelStatuses();
      }
    } catch {} finally {
      setIsResettingCooldowns(false);
    }
  };

  const {
    kpis,
    transactions,
    debts,
    budgets,
    payrolls,
    goals,
    subscriptions,
    contexts,
    wishlistItems,
    wishlistBundles,
    investmentsData,
    operationalRadar,
    userSettings,
    loading: isDashboardLoading,
    ensureHistoryLoaded,
    ensureInvestmentsLoaded,
    ensureRadarLoaded,
    fetchData,
  } = useDashboardData(token, 'advanced');

  // Hydrate full 360° financial slices once per token after core bootstrap settles
  const hydratedContextTokenRef = useRef<string | null>(null);
  const hydrationPromiseRef = useRef<Promise<void> | null>(null);
  const hydrationCompletedRef = useRef<boolean>(false);
  const kpisRef = useRef(kpis);
  kpisRef.current = kpis;
  const isDashboardLoadingRef = useRef(isDashboardLoading);
  isDashboardLoadingRef.current = isDashboardLoading;

  useEffect(() => {
    if (!token) {
      hydratedContextTokenRef.current = null;
      hydrationPromiseRef.current = null;
      hydrationCompletedRef.current = false;
      return;
    }
    if (isDashboardLoading) return;
    if (hydratedContextTokenRef.current === token) return;
    hydratedContextTokenRef.current = token;
    hydrationCompletedRef.current = false;
    hydrationPromiseRef.current = Promise.allSettled([
      ensureHistoryLoaded(),
      ensureInvestmentsLoaded(),
      ensureRadarLoaded(),
    ]).then(() => {
      hydrationCompletedRef.current = true;
    });
  }, [token, isDashboardLoading, ensureHistoryLoaded, ensureInvestmentsLoaded, ensureRadarLoaded]);

  const handleToggleIncludeAllData = useCallback(
    (forceState?: boolean) => {
      const next = typeof forceState === 'boolean' ? forceState : !includeAllData;
      setIncludeAllData(next);
      try {
        localStorage.setItem('truespend_ai_include_all_data_v1', String(next));
      } catch {}
      if (next) {
        setFocusScopes(['all']);
        try {
          localStorage.setItem('truespend_ai_focus_scopes', JSON.stringify(['all']));
        } catch {}
        setConversations((convs) =>
          convs.map((c) => (c.id === activeConversationId ? { ...c, focusScopes: ['all'] } : c)),
        );
        void Promise.allSettled([
          ensureHistoryLoaded(),
          ensureInvestmentsLoaded(),
          ensureRadarLoaded(),
        ]);
      }
    },
    [
      includeAllData,
      activeConversationId,
      ensureHistoryLoaded,
      ensureInvestmentsLoaded,
      ensureRadarLoaded,
    ],
  );

  const aiContext = useMemo(
    () =>
      buildAiContextSnapshot({
        kpis,
        transactions,
        debts,
        budgets,
        payrolls,
        goals,
        subscriptions,
        contexts,
        wishlistItems,
        wishlistBundles,
        investmentsData,
        operationalRadar,
        userSettings,
        userProfile: user,
        focusScopes,
        responseDepth,
        includeAllData,
      }),
    [
      kpis,
      transactions,
      debts,
      budgets,
      payrolls,
      goals,
      subscriptions,
      contexts,
      wishlistItems,
      wishlistBundles,
      investmentsData,
      operationalRadar,
      userSettings,
      user,
      focusScopes,
      responseDepth,
      includeAllData,
    ],
  );
  const aiContextRef = useRef(aiContext);
  aiContextRef.current = aiContext;

  // Scope badge counts for live visual feedback
  const scopeCounts: Record<AiDataFocusScope, string> = useMemo(() => {
    const posCount = investmentsData?.positions?.length || 0;
    const txCount = transactions?.length || 0;
    const walletCount = kpis?.accounts?.length || 0;
    const budgetCount = budgets?.length || 0;
    const debtGoalCount =
      (debts?.length || 0) + (goals?.length || 0) + (subscriptions?.length || 0);
    const radarCount =
      (operationalRadar?.externalWealthSummary?.items?.length || 0) +
      (operationalRadar?.upcomingCommitments?.length || 0) +
      (operationalRadar?.pendingReviews?.length || 0);
    return {
      all: '360°',
      investments: `${posCount} pos`,
      transactions: `${txCount} tx`,
      wallets: `${walletCount} accts`,
      budgets: `${budgetCount} caps`,
      debts_goals: `${debtGoalCount} items`,
      assets_radar: `${radarCount} signals`,
      forecast: '90d/12m',
    };
  }, [
    investmentsData?.positions?.length,
    transactions?.length,
    kpis?.accounts?.length,
    budgets?.length,
    debts?.length,
    goals?.length,
    subscriptions?.length,
    operationalRadar?.externalWealthSummary?.items?.length,
    operationalRadar?.upcomingCommitments?.length,
    operationalRadar?.pendingReviews?.length,
  ]);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const recognitionRef = useRef<any>(null);

  const scrollToBottom = useCallback((smooth = true) => {
    messagesEndRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto' });
  }, []);

  useEffect(() => {
    scrollToBottom(messages.length <= 1);
  }, [messages, scrollToBottom]);

  useEffect(() => {
    const container = messagesContainerRef.current;
    if (!container) return;
    const onScroll = () => {
      const distFromBottom =
        container.scrollHeight - container.scrollTop - container.clientHeight;
      setShowScrollBtn(distFromBottom > 220);
    };
    container.addEventListener('scroll', onScroll, { passive: true });
    return () => container.removeEventListener('scroll', onScroll);
  }, []);

  const handleReset = () => {
    if (confirm('Clear the chat history and start a fresh session?')) {
      if (stopAudioPlayerRef.current) {
        stopAudioPlayerRef.current();
        stopAudioPlayerRef.current = null;
      }
      if (currentAudioRef.current) {
        currentAudioRef.current.pause();
        currentAudioRef.current = null;
      }
      setPlayingAudioIndex(null);
      const primaryScope =
        DATA_FOCUS_SCOPES.find((s) => s.id === focusScopes[0]) || DATA_FOCUS_SCOPES[0];
      setMessages([
        {
          role: 'assistant',
          content:
            'Fresh session started. Adjust **Focus** in the top bar anytime or choose a starter prompt below.',
          timestamp: Date.now(),
          suggestions: primaryScope.prompts,
        },
      ]);
    }
  };

  useEffect(() => {
    return () => {
      if (stopAudioPlayerRef.current) {
        stopAudioPlayerRef.current();
        stopAudioPlayerRef.current = null;
      }
      if (currentAudioRef.current) {
        currentAudioRef.current.pause();
        currentAudioRef.current = null;
      }
    };
  }, []);

  const handleExportChat = () => {
    const exportText = messages
      .filter((m) => m.role !== 'system')
      .map(
        (m) =>
          `### ${m.role === 'user' ? '👤 You' : `🤖 Spex (${m.modelUsed ? formatAiModelDisplayName(m.modelUsed) : 'Spex AI'})`} — ${new Date(
            m.timestamp,
          ).toLocaleTimeString()}\n\n${m.content}\n`,
      )
      .join('\n---\n\n');

    const blob = new Blob(
      [
        `# TrueSpend AI Financial & Portfolio Advisory Report\nDate: ${new Date().toLocaleDateString()} ${new Date().toLocaleTimeString()}\n\n---\n\n${exportText}`,
      ],
      { type: 'text/markdown' },
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `truespend-ai-report-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSpeak = useCallback(
    async (text: string, index: number) => {
      if (playingAudioIndex === index) {
        if (stopAudioPlayerRef.current) {
          stopAudioPlayerRef.current();
          stopAudioPlayerRef.current = null;
        }
        stopAllSpeech();
        if (currentAudioRef.current) {
          currentAudioRef.current.pause();
          currentAudioRef.current = null;
        }
        setAudioLoadingIndex(null);
        setPlayingAudioIndex(null);
        return;
      }

      if (stopAudioPlayerRef.current) {
        stopAudioPlayerRef.current();
        stopAudioPlayerRef.current = null;
      }
      stopAllSpeech();
      if (currentAudioRef.current) {
        currentAudioRef.current.pause();
        currentAudioRef.current = null;
      }
      setPlayingAudioIndex(null);
      setAudioLoadingIndex(index);

      let stopSpeech: (() => void) | null = null;
      let finishedEarly = false;

      stopSpeech = speakText(text, {
        voiceId: voiceSettings.voiceId,
        speed: voiceSettings.speed,
        engine: voiceSettings.engine,
        onLoading: () => {
          setAudioLoadingIndex(index);
        },
        onStart: () => {
          setAudioLoadingIndex(null);
          setPlayingAudioIndex(index);
        },
        onEnd: () => {
          finishedEarly = true;
          setAudioLoadingIndex(null);
          setPlayingAudioIndex((curr) => (curr === index ? null : curr));
          if (stopSpeech && stopAudioPlayerRef.current === stopSpeech) {
            stopAudioPlayerRef.current = null;
          }
        },
        onError: () => {
          finishedEarly = true;
          setAudioLoadingIndex(null);
          setPlayingAudioIndex((curr) => (curr === index ? null : curr));
          if (stopSpeech && stopAudioPlayerRef.current === stopSpeech) {
            stopAudioPlayerRef.current = null;
          }
        },
      });

      if (!finishedEarly) {
        stopAudioPlayerRef.current = stopSpeech;
      }
    },
    [playingAudioIndex, voiceSettings.engine, voiceSettings.speed, voiceSettings.voiceId],
  );

  const handleSend = useCallback(
    async (
      draft = input,
      overrideImage?: {
        data: string;
        mimeType: string;
        previewUrl: string;
        sizeLabel?: string;
        source?: 'camera' | 'file';
      } | null,
    ) => {
      const content = draft.trim();
      const currentImage = overrideImage !== undefined ? overrideImage : selectedImage;
      if ((!content && !currentImage) || isLoading) return;

      const userMsg: Message = {
        role: 'user',
        content: content || 'Please analyze this receipt and propose a transaction.',
        imageUrl: currentImage?.previewUrl,
        timestamp: Date.now(),
      };
      setMessages((prev) => [...prev, userMsg]);
      setInput('');
      setSelectedImage(null);
      setIsLoading(true);

      if (inputRef.current) {
        inputRef.current.style.height = 'auto';
      }

      try {
        // Wait for core + 360° slices if user sends a prompt immediately on mount (e.g. from Spex Launch)
        let waitedForHydration = false;
        if (!kpisRef.current || isDashboardLoadingRef.current) {
          waitedForHydration = true;
          await Promise.race([
            fetchData(),
            new Promise<void>((resolve) => setTimeout(resolve, 6000)),
          ]);
        }
        if (
          token &&
          (hydratedContextTokenRef.current !== token || !hydrationCompletedRef.current)
        ) {
          if (!hydrationPromiseRef.current) {
            hydratedContextTokenRef.current = token;
            hydrationCompletedRef.current = false;
            hydrationPromiseRef.current = Promise.allSettled([
              ensureHistoryLoaded(),
              ensureInvestmentsLoaded(),
              ensureRadarLoaded(),
            ]).then(() => {
              hydrationCompletedRef.current = true;
            });
          }
          if (hydrationPromiseRef.current) {
            waitedForHydration = true;
            await Promise.race([
              hydrationPromiseRef.current,
              new Promise<void>((resolve) => setTimeout(resolve, 4000)),
            ]);
          }
        }
        if (waitedForHydration) {
          await new Promise<void>((resolve) => setTimeout(resolve, 35));
        }

        const apiMessages = [...messages, userMsg]
          .filter((m) => m.role !== 'system')
          .slice(-18)
          .map(({ role, content: messageContent }) => ({
            role,
            content: messageContent.slice(0, 12000),
          }));

        const response = await fetch(getApiUrl('/api/chat'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            messages: apiMessages,
            contextData: aiContextRef.current,
            sessionId: chatSessionId,
            image: currentImage
              ? { data: currentImage.data, mimeType: currentImage.mimeType }
              : undefined,
            selectedModel: selectedModel === 'auto' ? 'auto' : selectedModel,
            allowFallback,
            focusScopes,
            responseDepth,
            includeAllData,
          }),
        });

        if (!response.ok) {
          if (response.status === 401) {
            window.dispatchEvent(new Event('auth:unauthorized'));
          }
          if (response.status === 413) {
            throw new Error(
              'The uploaded image exceeded the server payload limit. Please try a smaller or cropped image.',
            );
          }
          const errorData = await response.json().catch(() => ({}));
          throw new Error(errorData.error || 'Failed to get response');
        }

        const data = await response.json();
        if (data.reply) {
          const unwrapped = unwrapStructuredAiContent(
            data.reply,
            data.actions,
            data.suggestions,
          );
          const replyText = unwrapped.reply;
          setMessages((prev) => {
            const nextList = [
              ...prev,
              {
                role: 'assistant' as const,
                content: replyText,
                actions: unwrapped.actions,
                suggestions: unwrapped.suggestions?.length
                  ? unwrapped.suggestions
                  : FALLBACK_SUGGESTIONS,
                modelUsed: data.modelUsed,
                requestedModel: data.requestedModel,
                responseTimeMs: data.responseTimeMs,
                quotaFallback: data.quotaFallback,
                fallbackReason: data.fallbackReason,
                focusScopesUsed: focusScopes,
                responseDepthUsed: responseDepth,
                timestamp: Date.now(),
              },
            ];
            if (isVoiceMode) {
              const targetIdx = nextList.length - 1;
              setTimeout(() => {
                handleSpeak(replyText, targetIdx);
              }, 120);
            }
            return nextList;
          });
          fetchModelStatuses();
        } else {
          setMessages((prev) => [
            ...prev,
            {
              role: 'assistant',
              content:
                "I've analyzed your financial situation. Let me know if you need any adjustments.",
              timestamp: Date.now(),
            },
          ]);
        }
      } catch (error: any) {
        console.error('Chat error:', error);
        let userFacingError =
          error.message && error.message !== 'Failed to fetch'
            ? error.message
            : 'Sorry, I ran into a temporary error communicating with the cloud AI engine. Please try again.';
        try {
          const raw = String(userFacingError).replace(/^⚠️\s*/, '').trim();
          if (raw.startsWith('{') && raw.endsWith('}')) {
            const parsed = JSON.parse(raw);
            if (parsed?.error?.message) {
              userFacingError = parsed.error.message;
            }
          }
        } catch {}
        const errorMessage = `⚠️ ${userFacingError}`;
        setMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            content: errorMessage,
            timestamp: Date.now(),
            suggestions: [
              '📈 Deep audit of my Binance & Stock positions, fees & breakeven',
              '📊 Run a complete financial health audit',
              '💰 What can I safely spend today?',
            ],
          },
        ]);
      } finally {
        setIsLoading(false);
      }
    },
    [
      input,
      selectedImage,
      isLoading,
      messages,
      token,
      fetchData,
      ensureHistoryLoaded,
      ensureInvestmentsLoaded,
      ensureRadarLoaded,
      chatSessionId,
      selectedModel,
      allowFallback,
      focusScopes,
      responseDepth,
      includeAllData,
      fetchModelStatuses,
      isVoiceMode,
      handleSpeak,
    ],
  );

  const handleSendRef = useRef(handleSend);
  handleSendRef.current = handleSend;
  const processedPromptIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const consumePrompt = (promptId: string | undefined, prompt: string) => {
      if (promptId && processedPromptIdsRef.current.has(promptId)) {
        return;
      }
      if (promptId) {
        processedPromptIdsRef.current.add(promptId);
      }
      try {
        sessionStorage.removeItem('truespend_pending_chat_prompt');
      } catch {}
      void handleSendRef.current(prompt);
    };

    try {
      const pendingRaw = sessionStorage.getItem('truespend_pending_chat_prompt');
      if (pendingRaw) {
        const parsed = JSON.parse(pendingRaw);
        if (
          parsed &&
          typeof parsed.prompt === 'string' &&
          typeof parsed.ts === 'number' &&
          Date.now() - parsed.ts < 15_000
        ) {
          consumePrompt(parsed.id, parsed.prompt);
        } else {
          sessionStorage.removeItem('truespend_pending_chat_prompt');
        }
      }
    } catch {}

    const handler = (e: any) => {
      const prompt = e.detail?.prompt;
      const promptId = typeof e.detail?.id === 'string' ? e.detail.id : undefined;
      if (prompt && typeof prompt === 'string') {
        consumePrompt(promptId, prompt);
      }
    };
    window.addEventListener('truespend:sendChatPrompt', handler);
    return () => window.removeEventListener('truespend:sendChatPrompt', handler);
  }, []);

  const handleAction = async (index: number, approve: boolean | 'simulate') => {
    const message = messages[index];
    if (!message.actions?.length) return;
    if (approve === 'simulate') {
      setMessages((prev) =>
        prev.map((item, i) =>
          i === index ? { ...item, simulatingActions: true, simulationError: undefined } : item,
        ),
      );
      try {
        const simRes = await fetch('/api/chat/simulate-actions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ actions: message.actions }),
        });
        if (!simRes.ok) {
          const errData = await simRes.json().catch(() => ({}));
          throw new Error(errData.error || 'Simulation failed');
        }
        const data = await simRes.json();
        setMessages((prev) =>
          prev.map((item, i) =>
            i === index
              ? { ...item, simulatingActions: false, impactSimulation: data.impact }
              : item,
          ),
        );
      } catch (e: any) {
        setMessages((prev) =>
          prev.map((item, i) =>
            i === index
              ? {
                  ...item,
                  simulatingActions: false,
                  simulationError: e?.message || 'Failed to simulate actions',
                }
              : item,
          ),
        );
      }
      return;
    }
    if (!approve) {
      setMessages((prev) =>
        prev.map((item, i) => (i === index ? { ...item, actionStatus: 'rejected' } : item)),
      );
      return;
    }
    try {
      const response = await fetch(getApiUrl('/api/chat/actions'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ actions: message.actions }),
      });
      if (!response.ok) {
        if (response.status === 401) {
          window.dispatchEvent(new Event('auth:unauthorized'));
        }
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || 'Action could not be completed');
      }
      await Promise.all([
        fetchData(),
        ensureRadarLoaded(true),
        ensureInvestmentsLoaded(true),
      ]);
      onDataChange?.();
      setMessages((prev) =>
        prev.map((item, i) => (i === index ? { ...item, actionStatus: 'approved' } : item)),
      );
    } catch (error: any) {
      console.error(error);
      window.dispatchEvent(
        new CustomEvent('truespend:toast', {
          detail: { message: error.message || 'The action could not be completed.', type: 'error' },
        }),
      );
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleTextareaInput = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value);
    const ta = e.target;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight, 150)}px`;
  };

  const processSelectedImageFile = useCallback(
    async (file: File | Blob, source: 'camera' | 'file' = 'file') => {
      setIsProcessingImage(true);
      try {
        const prepared = await prepareImageForAiUpload(file);
        const nextImage = {
          data: prepared.data,
          mimeType: prepared.mimeType,
          previewUrl: prepared.previewUrl,
          sizeLabel: formatImageBytes(prepared.compressedBytes),
          source,
        };
        setSelectedImage(nextImage);
        return nextImage;
      } catch (err: any) {
        console.error('Image upload processing failed:', err);
        window.dispatchEvent(
          new CustomEvent('truespend:toast', {
            detail: {
              message:
                err?.message ||
                'Could not process this image. Please try a PNG or JPG screenshot/photo.',
              type: 'error',
            },
          }),
        );
        return null;
      } finally {
        setIsProcessingImage(false);
      }
    },
    [],
  );

  const handleCameraCapture = useCallback(
    async (blob: Blob, mode: 'attach' | 'send') => {
      const prepared = await processSelectedImageFile(blob, 'camera');
      if (prepared && mode === 'send') {
        await handleSend(input, prepared);
      }
    },
    [handleSend, input, processSelectedImageFile],
  );

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (!file) return;
    void processSelectedImageFile(file, 'file');
  };

  const handleTextareaPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const blob = item.getAsFile();
        if (blob) {
          e.preventDefault();
          void processSelectedImageFile(blob);
          return;
        }
      }
    }
  };

  const handleComposerDrop = (e: React.DragEvent<HTMLDivElement>) => {
    const file = e.dataTransfer?.files?.[0];
    if (file && (file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(file.name))) {
      e.preventDefault();
      void processSelectedImageFile(file);
    }
  };

  const handleVoice = useCallback(() => {
    if (!voiceSupported) return;
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = 'en-US';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event: any) => {
      const transcript = event.results[0][0].transcript;
      setInput((prev) => prev + (prev ? ' ' : '') + transcript);
    };
    recognition.onend = () => setIsListening(false);
    recognition.onerror = () => setIsListening(false);

    recognitionRef.current = recognition;
    recognition.start();
    setIsListening(true);
  }, [isListening, voiceSupported]);

  // Suggestions dynamically adapt to the selected Focus Scope or Topic
  const currentTopicData = PROMPT_TOPICS.find((t) => t.id === activeTopic) || PROMPT_TOPICS[0];
  const primaryFocusScopeObj =
    DATA_FOCUS_SCOPES.find((s) => s.id === focusScopes[0]) || DATA_FOCUS_SCOPES[0];
  const lastAssistantMsg = [...messages].reverse().find((m) => m.role === 'assistant');

  const activeSuggestions = useMemo(() => {
    if (!focusScopes.includes('all')) {
      return primaryFocusScopeObj.prompts;
    }
    if (messages.length <= 1) {
      return currentTopicData.prompts;
    }
    return lastAssistantMsg?.suggestions?.length
      ? lastAssistantMsg.suggestions
      : currentTopicData.prompts;
  }, [focusScopes, primaryFocusScopeObj, messages.length, currentTopicData, lastAssistantMsg]);

  const charLimit = 4000;
  const charsLeft = charLimit - input.length;

  const liveSpexState: SpexAnimationState = isLoading
    ? 'running'
    : selectedImage
    ? 'review'
    : isListening || input.trim().length > 0
    ? 'waiting'
    : 'idle';

  return (
    <>
      <style>{`
        @keyframes typingBounce {
          0%, 80%, 100% { transform: translateY(0); opacity: 0.6; }
          40% { transform: translateY(-6px); opacity: 1; }
        }
        @keyframes slideIn {
          from { opacity: 0; transform: translateY(8px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes fadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        .animate-slideIn { animation: slideIn 0.25s ease-out; }
        .animate-fadeIn { animation: fadeIn 0.3s ease-out; }
      `}</style>

      <div
        className={cn(
          'fixed inset-0 z-[60] flex flex-col min-w-0 bg-white dark:bg-gray-950',
          'sm:static sm:z-auto sm:flex-1 sm:min-h-0 sm:min-w-0 sm:h-full sm:w-full sm:rounded-2xl sm:border sm:border-gray-200 sm:dark:border-gray-800 sm:overflow-hidden sm:shadow-xs',
        )}
      >
        {/* ─── Mobile Ordered Top Header ─────────────────────────── */}
        <div className="sm:hidden flex items-center justify-between gap-1.5 px-3 pt-[max(0.625rem,env(safe-area-inset-top))] pb-2 bg-white/95 dark:bg-gray-900/95 backdrop-blur-md border-b border-gray-200/80 dark:border-gray-800 flex-shrink-0 z-30">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('truespend:openSidebar'))}
              title="Open navigation menu"
              className="p-1.5 -ml-1 rounded-xl text-gray-600 hover:text-gray-900 hover:bg-gray-100 dark:text-gray-300 dark:hover:text-white dark:hover:bg-gray-800 transition-colors shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>

            <SpexAvatar
              className="h-8 w-8 shrink-0"
              animated
              clickable
              lookAtCursor
              state={liveSpexState}
            />

            <button
              type="button"
              onClick={() => {
                setShowMobileControlsSheet(false);
                setShowConversationsPanel((prev) => !prev);
              }}
              className="flex items-center gap-1 min-w-0 flex-1 text-left rounded-xl py-0.5 pr-1 hover:bg-gray-50 dark:hover:bg-gray-800/60 transition-colors"
              title="Tap to switch or manage conversations"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1">
                  <p className="text-xs font-bold text-gray-900 dark:text-white truncate">
                    {activeConversation?.title || 'Spex Financial AI'}
                  </p>
                  <ChevronDown
                    className={cn(
                      'w-3.5 h-3.5 text-gray-400 shrink-0 transition-transform',
                      showConversationsPanel && 'rotate-180 text-indigo-600 dark:text-indigo-400',
                    )}
                  />
                </div>
                <p className="text-[10px] text-gray-500 dark:text-gray-400 truncate leading-tight">
                  Spex •{' '}
                  {focusScopes.includes('all')
                    ? '360° All Data'
                    : focusScopes
                        .map((s) => DATA_FOCUS_SCOPES.find((d) => d.id === s)?.shortLabel || s)
                        .join(' + ')}{' '}
                  •{' '}
                  {RESPONSE_DEPTH_OPTIONS.find((r) => r.id === responseDepth)?.shortLabel || 'Deep'}
                </p>
              </div>
            </button>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setShowLiveVoiceModal(true)}
              title="Start real-time Gemini Live voice conversation"
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-xl bg-indigo-600 text-white text-[11px] font-semibold hover:bg-indigo-700 transition-colors whitespace-nowrap shrink-0"
            >
              <AudioLines className="w-3.5 h-3.5 shrink-0" />
              <span>Live</span>
            </button>

            <button
              type="button"
              onClick={() => handleCreateNewConversation()}
              title="New conversation"
              className="p-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors shrink-0"
            >
              <Plus className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                setShowMobileControlsSheet(false);
                setShowConversationsPanel((prev) => !prev);
              }}
              title="Conversations history"
              className={cn(
                'relative p-1.5 rounded-xl transition-colors shrink-0',
                showConversationsPanel
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800',
              )}
            >
              <MessageSquare className="w-4 h-4" />
              <span
                className={cn(
                  'absolute -top-0.5 -right-0.5 min-w-[15px] h-[15px] rounded-full text-[9px] font-bold flex items-center justify-center px-0.5',
                  showConversationsPanel
                    ? 'bg-white text-indigo-700'
                    : 'bg-indigo-600 text-white',
                )}
              >
                {conversations.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setShowConversationsPanel(false);
                setShowMobileControlsSheet((prev) => !prev);
              }}
              title="AI Context, Depth, Topics & Settings"
              className={cn(
                'relative p-1.5 rounded-xl transition-colors shrink-0',
                showMobileControlsSheet
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800',
              )}
            >
              <SlidersHorizontal className="w-4 h-4" />
              {(!focusScopes.includes('all') || isVoiceMode) && !showMobileControlsSheet && (
                <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-gray-900" />
              )}
            </button>
          </div>
        </div>

        {/* ─── Mobile Slim Status & Quick-Access Bar (Scrollable Left/Right Without Clipping) ─── */}
        <div
          data-testid="mobile-chat-controls-bar"
          className="sm:hidden flex items-center gap-1.5 px-3 py-1.5 bg-gray-50/95 dark:bg-gray-900/95 border-b border-gray-200/70 dark:border-gray-800/80 flex-shrink-0 z-20 overflow-x-auto no-scrollbar touch-pan-x"
        >
          <button
            type="button"
            aria-pressed={includeAllData}
            onClick={() => handleToggleIncludeAllData()}
            title="Give SPEX access to every single transaction and all financial data without pruning"
            className={cn(
              'inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer',
              includeAllData
                ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                : 'bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-200 border-gray-200 dark:border-gray-700',
            )}
          >
            <Database className="w-3 h-3 shrink-0" />
            <span>
              {includeAllData
                ? `All Data ON (${transactions.length} tx)`
                : `All Data & Tx`}
            </span>
          </button>

          <button
            type="button"
            data-testid="mobile-spex-cloud-sync-btn"
            aria-pressed={Boolean(activeConversation?.cloudSync)}
            disabled={!activeConversation || Boolean(syncingConversationIds[activeConversation.id])}
            onClick={() => activeConversation && void handleToggleCloudSyncConversation(activeConversation.id)}
            title={
              activeConversation?.cloudSync
                ? 'Synced & encrypted across all your devices. Tap to keep local only.'
                : 'Local only on this device. Tap to sync this conversation across all your devices.'
            }
            className={cn(
              'inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer disabled:opacity-60',
              activeConversation?.cloudSync
                ? 'bg-sky-600 text-white border-sky-600 shadow-2xs'
                : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 border-gray-200 dark:border-gray-700',
            )}
          >
            {activeConversation && syncingConversationIds[activeConversation.id] ? (
              <Loader2 className="w-3 h-3 animate-spin shrink-0" />
            ) : activeConversation?.cloudSync ? (
              <Cloud className="w-3 h-3 shrink-0" />
            ) : (
              <CloudOff className="w-3 h-3 shrink-0 text-gray-400" />
            )}
            <span>{activeConversation?.cloudSync ? 'Synced' : 'Local'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setShowConversationsPanel(false);
              setShowMobileControlsSheet((prev) => !prev);
            }}
            className={cn(
              'inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0 border transition-colors',
              focusScopes.includes('all')
                ? 'bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-200 border-gray-200 dark:border-gray-700'
                : 'bg-emerald-600 text-white border-emerald-600',
            )}
          >
            <SlidersHorizontal className="w-3 h-3 text-indigo-500 dark:text-indigo-400 shrink-0" />
            <span>
              {focusScopes.includes('all')
                ? '360° All Data'
                : focusScopes
                    .map((s) => DATA_FOCUS_SCOPES.find((d) => d.id === s)?.shortLabel || s)
                    .join(' + ')}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              const order: AiResponseDepth[] = ['deep_creative', 'balanced', 'concise'];
              const nextIdx = (order.indexOf(responseDepth) + 1) % order.length;
              handleChangeResponseDepth(order[nextIdx]);
            }}
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium bg-indigo-50/90 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/60 whitespace-nowrap shrink-0"
            title="Tap to cycle response depth"
          >
            <Sparkles className="w-3 h-3 shrink-0" />
            <span>
              {RESPONSE_DEPTH_OPTIONS.find((r) => r.id === responseDepth)?.shortLabel || 'Deep'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setShowConversationsPanel(false);
              setShowMobileControlsSheet((prev) => !prev);
            }}
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-700 whitespace-nowrap shrink-0 ml-auto"
          >
            <span>{currentTopicData.label}</span>
            <ChevronDown
              className={cn(
                'w-3 h-3 text-gray-400 transition-transform shrink-0',
                showMobileControlsSheet && 'rotate-180',
              )}
            />
          </button>
        </div>

        {/* ─── Mobile Ordered Controls & Focus Sheet ─────────────── */}
        {showMobileControlsSheet && (
          <div className="sm:hidden fixed inset-0 z-50 flex flex-col">
            <div
              className="fixed inset-0 bg-black/45 backdrop-blur-xs animate-fadeIn"
              onClick={() => setShowMobileControlsSheet(false)}
            />
            <div className="relative z-10 mt-auto max-h-[84vh] w-full rounded-t-3xl bg-white dark:bg-gray-900 border-t border-gray-200 dark:border-gray-800 shadow-2xl flex flex-col overflow-hidden animate-slideIn">
              <div className="flex items-center justify-between px-4 py-3.5 border-b border-gray-100 dark:border-gray-800">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/80 text-indigo-600 dark:text-indigo-400">
                    <SlidersHorizontal className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-gray-900 dark:text-white leading-tight">
                      Spex AI Controls &amp; Context Focus
                    </h3>
                    <p className="text-[11px] text-gray-500 dark:text-gray-400">
                      Customize data scope, response depth, topics &amp; tools
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowMobileControlsSheet(false)}
                  className="p-1.5 rounded-xl text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-5">
                {/* 0. Full Ledger & All Data 1-Tap Switch */}
                <button
                  type="button"
                  aria-pressed={includeAllData}
                  onClick={() => handleToggleIncludeAllData()}
                  className={cn(
                    'w-full flex items-center justify-between gap-3 rounded-2xl p-3 text-left border transition-all cursor-pointer',
                    includeAllData
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                      : 'bg-indigo-50/70 dark:bg-indigo-950/40 text-gray-900 dark:text-white border-indigo-200 dark:border-indigo-800',
                  )}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Database className="w-4 h-4 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold leading-tight">
                        Give SPEX All Data &amp; All Transactions
                      </p>
                      <p
                        className={cn(
                          'text-[10px] mt-0.5 leading-snug',
                          includeAllData
                            ? 'text-emerald-100'
                            : 'text-gray-600 dark:text-gray-300',
                        )}
                      >
                        Unpruned ledger ({transactions.length} tx · {kpis?.accounts?.length || 0} wallets · {budgets.length} budgets · {debts.length} debts)
                      </p>
                    </div>
                  </div>
                  <span
                    className={cn(
                      'text-[10px] font-bold uppercase px-2 py-0.5 rounded-md shrink-0',
                      includeAllData
                        ? 'bg-white/20 text-white'
                        : 'bg-white dark:bg-gray-800 text-indigo-600 dark:text-indigo-300',
                    )}
                  >
                    {includeAllData ? 'ON' : 'OFF'}
                  </span>
                </button>

                {/* 1. Data Context Focus Grid */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      1. Data Context Focus
                    </span>
                    <span className="text-[10px] text-indigo-600 dark:text-indigo-400 font-medium">
                      Multi-select supported
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {DATA_FOCUS_SCOPES.map((scope) => {
                      const Icon = scope.icon;
                      const isSelected = focusScopes.includes(scope.id);
                      return (
                        <button
                          key={scope.id}
                          type="button"
                          onClick={() => handleToggleFocusScope(scope.id)}
                          className={cn(
                            'flex items-center justify-between gap-2 rounded-xl p-2.5 text-left border transition-all',
                            scope.id === 'all' && 'col-span-2',
                            isSelected
                              ? scope.id === 'all'
                                ? 'bg-gray-900 dark:bg-white text-white dark:text-gray-900 border-gray-900 dark:border-white shadow-xs'
                                : 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                              : 'bg-gray-50 dark:bg-gray-800/80 text-gray-700 dark:text-gray-200 border-gray-200 dark:border-gray-700',
                          )}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <Icon className="w-4 h-4 shrink-0" />
                            <div className="min-w-0">
                              <p className="text-xs font-semibold truncate">{scope.shortLabel}</p>
                              {scope.id === 'all' && (
                                <p
                                  className={cn(
                                    'text-[10px] truncate',
                                    isSelected
                                      ? 'text-gray-300 dark:text-gray-600'
                                      : 'text-gray-400 dark:text-gray-500',
                                  )}
                                >
                                  Full cross-account financial &amp; Binance visibility
                                </p>
                              )}
                            </div>
                          </div>
                          <span
                            className={cn(
                              'text-[10px] font-mono px-1.5 py-0.5 rounded-md shrink-0',
                              isSelected
                                ? 'bg-white/20 text-current'
                                : 'bg-white dark:bg-gray-700 text-gray-500 dark:text-gray-400',
                            )}
                          >
                            {scopeCounts[scope.id]}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 2. Response Depth Selector */}
                <div>
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-2">
                    2. Response Depth &amp; Creativity
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {RESPONSE_DEPTH_OPTIONS.map((opt) => {
                      const isSelected = responseDepth === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleChangeResponseDepth(opt.id)}
                          className={cn(
                            'flex flex-col items-center justify-center rounded-xl p-2.5 text-center border transition-all',
                            isSelected
                              ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                              : 'bg-gray-50 dark:bg-gray-800/80 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-700',
                          )}
                        >
                          <span className="text-xs font-bold">{opt.shortLabel}</span>
                          <span
                            className={cn(
                              'text-[10px] mt-0.5 line-clamp-1',
                              isSelected ? 'text-indigo-100' : 'text-gray-400 dark:text-gray-500',
                            )}
                          >
                            {opt.id === 'deep_creative'
                              ? 'Full tables & math'
                              : opt.id === 'balanced'
                                ? 'Clear & structured'
                                : 'Quick summary'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3. Prompt Topic Starters */}
                <div>
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-2">
                    3. Suggestion Prompt Topics
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {PROMPT_TOPICS.map((topic) => {
                      const Icon = topic.icon;
                      const isActive = activeTopic === topic.id;
                      return (
                        <button
                          key={topic.id}
                          type="button"
                          onClick={() => {
                            setActiveTopic(topic.id);
                            setShowMobileControlsSheet(false);
                          }}
                          className={cn(
                            'flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold border transition-all',
                            isActive
                              ? 'bg-indigo-50 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-300 border-indigo-300 dark:border-indigo-700'
                              : 'bg-gray-50 dark:bg-gray-800/80 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-700',
                          )}
                        >
                          <Icon className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                          <span className="truncate">{topic.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 4. Model Routing & Thread Utilities */}
                <div>
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-2">
                    4. AI Model &amp; Thread Tools
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setShowMobileControlsSheet(false);
                        fetchModelStatuses();
                        setShowQuotaModal(true);
                      }}
                      className="flex items-center gap-2 rounded-xl p-2.5 bg-gray-50 dark:bg-gray-800/80 border border-gray-200 dark:border-gray-700 text-left"
                    >
                      <Cpu className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-gray-900 dark:text-white truncate">
                          {activeModelButtonLabel}
                        </p>
                        <p className="text-[10px] text-gray-400 truncate">NVIDIA &amp; Gemini Routing</p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={toggleVoiceMode}
                      className={cn(
                        'flex items-center gap-2 rounded-xl p-2.5 border text-left transition-colors',
                        isVoiceMode
                          ? 'bg-emerald-50 dark:bg-emerald-950/70 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                          : 'bg-gray-50 dark:bg-gray-800/80 border-gray-200 dark:border-gray-700 text-gray-800 dark:text-gray-200',
                      )}
                    >
                      {isVoiceMode ? (
                        <Volume2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      ) : (
                        <VolumeX className="w-4 h-4 text-gray-400 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-semibold truncate">
                          {isVoiceMode ? 'Voice Auto-Read On' : 'Voice Auto-Read Off'}
                        </p>
                        <p className="text-[10px] text-gray-400 truncate">
                          {voiceSettings.engine === 'mesm-tts'
                            ? `${getMesmVoiceById(voiceSettings.voiceId).name} · On-Device`
                            : 'System Voice'}
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowMobileControlsSheet(false);
                        handleExportChat();
                      }}
                      className="flex items-center justify-center gap-1.5 rounded-xl p-2.5 bg-gray-50 dark:bg-gray-800/80 border border-gray-200 dark:border-gray-700 text-xs font-semibold text-gray-700 dark:text-gray-200"
                    >
                      <Download className="w-3.5 h-3.5 text-indigo-500" />
                      <span>Export Report</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowMobileControlsSheet(false);
                        handleReset();
                      }}
                      className="flex items-center justify-center gap-1.5 rounded-xl p-2.5 bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-900/50 text-xs font-semibold text-rose-600 dark:text-rose-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Clear Thread</span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="px-4 py-3 bg-gray-50 dark:bg-gray-800/80 border-t border-gray-100 dark:border-gray-800">
                <button
                  type="button"
                  onClick={() => setShowMobileControlsSheet(false)}
                  className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs transition-colors"
                >
                  Apply &amp; Return to Chat
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Desktop responsive header (wraps cleanly on narrower widths, never overlaps) */}
        <div
          data-testid="spex-desktop-header"
          className="hidden sm:flex flex-wrap items-center justify-between gap-x-2.5 gap-y-2 px-3.5 lg:px-5 py-2 min-h-[52px] bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800 flex-shrink-0 text-gray-900 dark:text-gray-100"
        >
          <div className="flex items-center gap-2 min-w-0 flex-wrap sm:flex-nowrap">
            <SpexAvatar
              className="h-8 w-8 shrink-0"
              animated
              clickable
              lookAtCursor
              state={liveSpexState}
            />
            <h2 className="text-sm font-semibold text-gray-900 dark:text-white truncate max-w-[120px] xl:max-w-[190px]">
              {activeConversation?.title || 'Spex Copilot'}
            </h2>

            <button
              type="button"
              onClick={() => setShowConversationsPanel((prev) => !prev)}
              title="Toggle conversation threads"
              className={cn(
                'inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium transition-colors border whitespace-nowrap shrink-0 cursor-pointer',
                showConversationsPanel
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200',
              )}
            >
              <FolderOpen className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden xl:inline">Threads</span>
              <span className="tabular-nums opacity-80">({conversations.length})</span>
            </button>

            <button
              type="button"
              onClick={() => handleCreateNewConversation()}
              title="Start a new conversation thread"
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>New</span>
            </button>

            <button
              type="button"
              onClick={() => setShowLiveVoiceModal(true)}
              title="Start real-time Gemini Live voice conversation with Spex"
              className="inline-flex items-center gap-1 rounded-lg bg-gray-900 dark:bg-white hover:opacity-90 text-white dark:text-gray-900 px-2.5 py-1 text-xs font-semibold transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
            >
              <AudioLines className="w-3.5 h-3.5 shrink-0 text-indigo-400 dark:text-indigo-600" />
              <span>Live</span>
            </button>
          </div>

          <div className="flex items-center flex-wrap justify-end gap-1.5 min-w-0 max-w-full">
            {/* 1-Click Full Ledger & All Data Toggle Button */}
            <button
              type="button"
              data-testid="spex-all-data-btn"
              aria-pressed={includeAllData}
              onClick={() => handleToggleIncludeAllData()}
              title={
                includeAllData
                  ? `Full Ledger Active: SPEX sees all ${transactions.length} transactions and every financial domain without pruning. Click to return to standard focus.`
                  : `Click to give SPEX ALL ${transactions.length} transactions and every wallet, budget, debt, goal, payroll, subscription, and investment without pruning.`
              }
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-all border whitespace-nowrap shrink-0 cursor-pointer',
                includeAllData
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600 shadow-xs'
                  : 'bg-indigo-50/80 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-200',
              )}
            >
              <Database className="w-3.5 h-3.5 shrink-0" />
              <span>
                {includeAllData
                  ? `All Data ON (${transactions.length})`
                  : 'All Data & Tx'}
              </span>
            </button>

            {/* 1-Click Selective Cloud Sync Toggle for Active Conversation */}
            <button
              type="button"
              data-testid="spex-cloud-sync-btn"
              aria-pressed={Boolean(activeConversation?.cloudSync)}
              disabled={!activeConversation || Boolean(syncingConversationIds[activeConversation.id])}
              onClick={() => activeConversation && void handleToggleCloudSyncConversation(activeConversation.id)}
              title={
                activeConversation?.cloudSync
                  ? 'Synced & encrypted across Web and Android. Click to remove from cloud and keep on this device only.'
                  : 'Private to this device only. Click to sync & encrypt this conversation across all your devices.'
              }
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-all border whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60',
                activeConversation?.cloudSync
                  ? 'bg-sky-600 hover:bg-sky-700 text-white border-sky-600 shadow-xs'
                  : 'bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200',
              )}
            >
              {activeConversation && syncingConversationIds[activeConversation.id] ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : activeConversation?.cloudSync ? (
                <Cloud className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <CloudOff className="w-3.5 h-3.5 shrink-0 text-gray-400" />
              )}
              <span>{activeConversation?.cloudSync ? 'Synced' : 'Local'}</span>
            </button>

            {/* Focus, Depth & Voice Popover */}
            <div className="relative" ref={desktopFocusPopoverRef}>
              <button
                type="button"
                onClick={() => {
                  setShowModelDropdown(false);
                  setShowDesktopFocusPopover((prev) => !prev);
                }}
                title="Adjust data focus, response depth & voice readback"
                className={cn(
                  'inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium transition-colors border whitespace-nowrap shrink-0 cursor-pointer',
                  !focusScopes.includes('all') || showDesktopFocusPopover
                    ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-200'
                    : 'bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200',
                )}
              >
                <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {includeAllData
                    ? RESPONSE_DEPTH_OPTIONS.find((r) => r.id === responseDepth)?.shortLabel || 'Deep'
                    : (
                      <>
                        {focusScopes.includes('all')
                          ? 'Focus'
                          : focusScopes.length === 1
                            ? DATA_FOCUS_SCOPES.find((d) => d.id === focusScopes[0])?.shortLabel ||
                              'Focused'
                            : `${focusScopes.length} Scopes`}
                        {' · '}
                        {RESPONSE_DEPTH_OPTIONS.find((r) => r.id === responseDepth)?.shortLabel || 'Deep'}
                      </>
                    )}
                </span>
                <ChevronDown
                  className={cn(
                    'w-3 h-3 text-gray-400 transition-transform shrink-0',
                    showDesktopFocusPopover && 'rotate-180',
                  )}
                />
              </button>

              {showDesktopFocusPopover && (
                <div className="absolute right-0 top-full mt-2 w-[340px] rounded-xl bg-white dark:bg-gray-900 shadow-2xl border border-gray-200 dark:border-gray-700 p-3.5 z-50 text-gray-900 dark:text-gray-100 animate-fadeIn space-y-3.5">
                  <button
                    type="button"
                    aria-pressed={includeAllData}
                    onClick={() => handleToggleIncludeAllData()}
                    className={cn(
                      'w-full flex items-center justify-between gap-2.5 rounded-xl p-2.5 text-left border transition-colors cursor-pointer',
                      includeAllData
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-indigo-50/70 dark:bg-indigo-950/40 text-gray-900 dark:text-white border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100/70',
                    )}
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      <Database className="w-4 h-4 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-xs font-bold leading-tight">
                          Give SPEX All Data &amp; All Transactions
                        </p>
                        <p
                          className={cn(
                            'text-[10px] mt-0.5 leading-snug',
                            includeAllData
                              ? 'text-emerald-100'
                              : 'text-gray-600 dark:text-gray-300',
                          )}
                        >
                          Sends all {transactions.length} transactions &amp; every domain unpruned
                        </p>
                      </div>
                    </div>
                    <span
                      className={cn(
                        'text-[10px] font-bold uppercase px-2 py-0.5 rounded-md shrink-0',
                        includeAllData
                          ? 'bg-white/20 text-white'
                          : 'bg-white dark:bg-gray-800 text-indigo-600 dark:text-indigo-300',
                      )}
                    >
                      {includeAllData ? 'ON' : 'OFF'}
                    </span>
                  </button>

                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                        Data Context Focus
                      </span>
                      <span className="text-[11px] text-gray-400 dark:text-gray-500">
                        Multi-select
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {DATA_FOCUS_SCOPES.map((scope) => {
                        const Icon = scope.icon;
                        const isSelected = focusScopes.includes(scope.id);
                        return (
                          <button
                            key={scope.id}
                            type="button"
                            onClick={() => handleToggleFocusScope(scope.id)}
                            title={scope.description}
                            className={cn(
                              'flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium border transition-colors',
                              scope.id === 'all' && 'col-span-2',
                              isSelected
                                ? scope.id === 'all'
                                  ? 'bg-gray-900 dark:bg-white text-white dark:text-gray-900 border-gray-900 dark:border-white'
                                  : 'bg-indigo-600 text-white border-indigo-600'
                                : 'bg-gray-50 dark:bg-gray-800/80 text-gray-700 dark:text-gray-200 border-gray-200 dark:border-gray-700 hover:border-indigo-300 dark:hover:border-indigo-700',
                            )}
                          >
                            <Icon className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">{scope.shortLabel}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="pt-2.5 border-t border-gray-100 dark:border-gray-800">
                    <span className="block text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-2">
                      Response Depth
                    </span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {RESPONSE_DEPTH_OPTIONS.map((opt) => {
                        const isSelected = responseDepth === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => handleChangeResponseDepth(opt.id)}
                            title={opt.description}
                            className={cn(
                              'rounded-lg px-2 py-1.5 text-center text-xs font-medium border transition-colors whitespace-nowrap',
                              isSelected
                                ? 'bg-indigo-600 text-white border-indigo-600'
                                : 'bg-gray-50 dark:bg-gray-800/80 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:border-indigo-300 dark:hover:border-indigo-700',
                            )}
                          >
                            {opt.shortLabel}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="pt-2.5 border-t border-gray-100 dark:border-gray-800 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-gray-800 dark:text-gray-200">
                        Voice Auto-Read
                      </p>
                      <p className="text-[11px] text-gray-400 dark:text-gray-500">
                        Speak replies automatically
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={toggleVoiceMode}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium border transition-colors shrink-0',
                        isVoiceMode
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                          : 'bg-gray-50 dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300',
                      )}
                    >
                      {isVoiceMode ? (
                        <Volume2 className="w-3.5 h-3.5" />
                      ) : (
                        <VolumeX className="w-3.5 h-3.5" />
                      )}
                      <span>{isVoiceMode ? 'On' : 'Off'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Model Selector Dropdown */}
            <div className="relative" ref={modelDropdownRef}>
              <button
                type="button"
                data-testid="ai-model-selector-btn"
                onClick={() => {
                  setShowDesktopFocusPopover(false);
                  setShowModelDropdown((prev) => !prev);
                  fetchModelStatuses();
                }}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors border whitespace-nowrap shrink-0',
                  selectedProviderCategory === 'nvidia'
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100/80 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                    : selectedProviderCategory === 'gemini'
                      ? 'bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-200'
                      : isAutoFallenBack
                        ? 'bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
                        : 'bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200',
                )}
                title="Select AI Provider (NVIDIA NIM, Google Gemini, or Smart Auto)"
              >
                <Cpu
                  className={cn(
                    'w-3.5 h-3.5 shrink-0',
                    selectedProviderCategory === 'nvidia'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-indigo-500 dark:text-indigo-400',
                  )}
                />
                <span className="max-w-[150px] truncate">{activeModelButtonLabel}</span>
                <ChevronDown
                  className={cn(
                    'w-3 h-3 text-gray-400 transition-transform shrink-0',
                    showModelDropdown && 'rotate-180',
                  )}
                />
              </button>

              {showModelDropdown && (
                <div className="absolute right-0 top-full mt-2 w-[350px] sm:w-[410px] rounded-xl bg-white dark:bg-gray-900 shadow-2xl border border-gray-200 dark:border-gray-700 py-3 px-3.5 z-50 text-gray-900 dark:text-gray-100 animate-fadeIn">
                  <div className="flex items-center justify-between pb-2 mb-2.5 border-b border-gray-100 dark:border-gray-800">
                    <div>
                      <p className="text-xs font-bold text-gray-900 dark:text-white">
                        AI Provider &amp; Model Routing
                      </p>
                      <p className="text-[11px] text-gray-500 dark:text-gray-400">
                        Separate NVIDIA NIM &amp; Google Gemini pools with automatic failover
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setShowModelDropdown(false);
                        setShowQuotaModal(true);
                      }}
                      className="text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline font-medium flex items-center gap-1 shrink-0"
                    >
                      <Info className="w-3 h-3" />
                      Quotas
                    </button>
                  </div>

                  <AiModelRoutingPanel
                    selectedModel={selectedModel}
                    onSelectModel={handleModelChange}
                    allowFallback={allowFallback}
                    onToggleFallback={handleToggleFallback}
                    modelStatuses={modelStatuses}
                    providerMeta={providerMeta}
                    compact
                  />
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleExportChat}
              title="Export conversation report (Markdown)"
              className="inline-flex items-center gap-1 rounded-lg bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 border border-gray-200 dark:border-gray-700 px-2 py-1 text-xs font-medium text-gray-700 dark:text-gray-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden 2xl:inline">Export</span>
            </button>

            <button
              type="button"
              onClick={handleReset}
              title="Clear thread"
              className="p-1.5 rounded-lg text-gray-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors shrink-0 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Main body: optional threads sidebar + centered messages stream */}
        <div className="relative flex-1 min-h-0 min-w-0 overflow-hidden flex">
          {showConversationsPanel && (
            <div
              className="sm:hidden fixed inset-0 bg-black/40 backdrop-blur-xs z-30 animate-fadeIn"
              onClick={() => setShowConversationsPanel(false)}
            />
          )}

          {showConversationsPanel && (
            <div className="fixed sm:static inset-y-0 left-0 w-[85vw] max-w-[300px] sm:w-72 flex-shrink-0 border-r border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 flex flex-col z-40 sm:z-20 shadow-2xl sm:shadow-none animate-fadeIn">
              <div className="p-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:pt-3 border-b border-gray-100 dark:border-gray-800 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <MessageSquare className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                    <span className="text-xs font-semibold text-gray-900 dark:text-white uppercase tracking-wider tabular-nums">
                      Threads ({conversations.length})
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      data-testid="spex-refresh-cloud-btn"
                      onClick={() => void pullCloudConversations({ manual: true })}
                      disabled={isRefreshingCloud || !token}
                      title="Refresh cloud-synced conversations from other devices"
                      className="p-1.5 rounded-lg text-gray-500 hover:text-sky-600 dark:text-gray-400 dark:hover:text-sky-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      <RefreshCw className={cn('w-3.5 h-3.5', isRefreshingCloud && 'animate-spin text-sky-500')} />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCreateNewConversation()}
                      className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer"
                    >
                      <Plus className="w-3 h-3" /> New
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowConversationsPanel(false)}
                      className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer"
                      title="Close sidebar"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={conversationSearch}
                    onChange={(e) => setConversationSearch(e.target.value)}
                    placeholder="Search threads…"
                    className="w-full rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 pl-8 pr-7 py-1.5 text-xs text-gray-900 dark:text-gray-100 placeholder-gray-400 focus:outline-none focus:border-indigo-500"
                  />
                  {conversationSearch && (
                    <button
                      type="button"
                      onClick={() => setConversationSearch('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {/* Visibility Scope Filter Tabs (All / Cloud / Local) */}
                <div className="grid grid-cols-3 gap-1 rounded-lg bg-gray-100 dark:bg-gray-800/80 p-0.5 text-[11px] font-medium">
                  {(
                    [
                      { id: 'all', label: `All (${conversations.length})` },
                      { id: 'cloud', label: `Cloud (${cloudSyncedCount})` },
                      { id: 'local', label: `Local (${localOnlyCount})` },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      data-testid={`spex-thread-filter-${tab.id}`}
                      onClick={() => setConversationFilter(tab.id)}
                      className={cn(
                        'rounded-md py-1 px-1.5 text-center transition-colors truncate cursor-pointer',
                        conversationFilter === tab.id
                          ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-2xs font-semibold'
                          : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200',
                      )}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {cloudSyncNotice && (
                  <div
                    role="status"
                    className={cn(
                      'rounded-lg px-2.5 py-1.5 text-[11px] font-medium flex items-center gap-1.5',
                      cloudSyncNotice.type === 'success'
                        ? 'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border border-sky-200/80 dark:border-sky-800/70'
                        : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/70',
                    )}
                  >
                    <Lock className="w-3 h-3 shrink-0" />
                    <span className="truncate">{cloudSyncNotice.text}</span>
                  </div>
                )}
              </div>

              <div className="flex-1 overflow-y-auto p-2 space-y-1">
                {filteredConversations.map((conv) => {
                  const isActive = conv.id === activeConversation?.id;
                  const isSyncing = Boolean(syncingConversationIds[conv.id]);
                  const userMsgCount = conv.messages.filter((m) => m.role === 'user').length;
                  const lastMsg = conv.messages[conv.messages.length - 1];
                  const isEditing = editingConvId === conv.id;
                  const scopeLabel = conv.focusScopes?.includes('all')
                    ? ''
                    : (conv.focusScopes || [])
                        .map((s) => DATA_FOCUS_SCOPES.find((d) => d.id === s)?.shortLabel || s)
                        .join(' + ');

                  return (
                    <div
                      key={conv.id}
                      data-testid={`spex-thread-row-${conv.id}`}
                      onClick={() => handleSelectConversation(conv)}
                      className={cn(
                        'group rounded-xl p-2.5 cursor-pointer transition-colors border',
                        isActive
                          ? 'bg-indigo-50/90 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-800/80'
                          : 'bg-transparent border-transparent hover:bg-gray-50 dark:hover:bg-gray-800/60',
                      )}
                    >
                      <div className="flex items-start justify-between gap-1.5">
                        {isEditing ? (
                          <div
                            className="flex items-center gap-1 flex-1"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="text"
                              value={editingConvTitle}
                              onChange={(e) => setEditingConvTitle(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') handleSaveRenameConversation(conv.id);
                                if (e.key === 'Escape') setEditingConvId(null);
                              }}
                              autoFocus
                              className="w-full rounded border border-indigo-400 bg-white dark:bg-gray-900 px-1.5 py-0.5 text-xs font-semibold text-gray-900 dark:text-white focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => handleSaveRenameConversation(conv.id)}
                              className="p-1 text-emerald-600 hover:bg-emerald-50 rounded"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              {conv.pinned && (
                                <Pin className="w-3 h-3 text-amber-500 shrink-0 fill-amber-500" />
                              )}
                              <p
                                className={cn(
                                  'text-xs font-semibold truncate',
                                  isActive
                                    ? 'text-indigo-950 dark:text-indigo-100'
                                    : 'text-gray-800 dark:text-gray-200',
                                )}
                              >
                                {conv.title}
                              </p>
                            </div>
                            <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate mt-0.5">
                              {lastMsg?.content.replace(/[#*`]/g, '').slice(0, 60) || 'Empty thread'}
                            </p>
                          </div>
                        )}

                        {!isEditing && (
                          <div
                            className={cn(
                              'flex items-center gap-0.5 transition-opacity shrink-0',
                              conv.cloudSync
                                ? 'opacity-100'
                                : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100',
                            )}
                          >
                            <button
                              type="button"
                              data-testid={`spex-thread-cloud-toggle-${conv.id}`}
                              disabled={isSyncing}
                              onClick={(e) => void handleToggleCloudSyncConversation(conv.id, e)}
                              title={
                                conv.cloudSync
                                  ? 'Synced across all devices (encrypted). Click to keep local only.'
                                  : 'Local only. Click to sync this conversation across all devices.'
                              }
                              className={cn(
                                'p-1 rounded transition-colors cursor-pointer disabled:opacity-60',
                                conv.cloudSync
                                  ? 'text-sky-600 dark:text-sky-400 bg-sky-50 dark:bg-sky-950/60 hover:bg-sky-100 dark:hover:bg-sky-900/60'
                                  : 'text-gray-400 hover:text-sky-600 dark:hover:text-sky-400 hover:bg-white dark:hover:bg-gray-700',
                              )}
                            >
                              {isSyncing ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : conv.cloudSync ? (
                                <Cloud className="w-3 h-3" />
                              ) : (
                                <CloudOff className="w-3 h-3" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={(e) => handleTogglePinConversation(conv.id, e)}
                              title={conv.pinned ? 'Unpin conversation' : 'Pin conversation'}
                              className="p-1 rounded hover:bg-white dark:hover:bg-gray-700 text-gray-400 hover:text-amber-500 cursor-pointer"
                            >
                              <Pin className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditingConvId(conv.id);
                                setEditingConvTitle(conv.title);
                              }}
                              title="Rename conversation"
                              className="p-1 rounded hover:bg-white dark:hover:bg-gray-700 text-gray-400 hover:text-indigo-600 cursor-pointer"
                            >
                              <Edit2 className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => handleDeleteConversation(conv.id, e)}
                              title="Delete conversation"
                              className="p-1 rounded hover:bg-white dark:hover:bg-gray-700 text-gray-400 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-gray-400 dark:text-gray-500 tabular-nums">
                        <span className="inline-flex items-center gap-1.5 truncate">
                          {conv.cloudSync ? (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-sky-600 dark:text-sky-400 shrink-0">
                              <Cloud className="w-2.5 h-2.5" />
                              {conv.pendingCloudSync ? 'Syncing…' : 'Cloud'}
                            </span>
                          ) : (
                            <span className="text-[10px] font-medium text-gray-400 dark:text-gray-500 shrink-0">
                              Local
                            </span>
                          )}
                          <span>·</span>
                          <span className="truncate">
                            {scopeLabel ? `${scopeLabel} · ` : ''}
                            {userMsgCount} prompt{userMsgCount === 1 ? '' : 's'}
                          </span>
                        </span>
                        <span className="shrink-0">{formatRelativeTime(conv.updatedAt)}</span>
                      </div>
                    </div>
                  );
                })}

                {filteredConversations.length === 0 && (
                  <div className="py-8 px-3 text-center text-xs text-gray-400">
                    {conversationFilter === 'cloud'
                      ? 'No conversations synced to cloud yet. Click the cloud icon on any thread to share it across devices.'
                      : conversationFilter === 'local'
                        ? 'No local-only conversations.'
                        : 'No matching conversations found.'}
                  </div>
                )}
              </div>

              <div className="px-3 py-2 border-t border-gray-100 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-900/80 text-[10px] text-gray-500 dark:text-gray-400 flex items-center gap-1.5">
                <Lock className="w-3 h-3 text-sky-500 shrink-0" />
                <span>Threads stay local by default. Toggle the cloud icon on any thread to sync encrypted across devices.</span>
              </div>
            </div>
          )}

          <div className="relative flex-1 min-h-0 min-w-0 overflow-hidden flex flex-col bg-white dark:bg-gray-950">
            <div
              ref={messagesContainerRef}
              data-testid="chat-messages-scroll"
              className="relative z-10 flex-1 min-w-0 overflow-x-auto overflow-y-auto touch-pan-x touch-pan-y ts-scrollbar px-3.5 py-4 sm:px-6 sm:py-6 scroll-smooth"
              style={{ overscrollBehavior: 'contain', WebkitOverflowScrolling: 'touch' }}
            >
              <div className="max-w-3xl mx-auto w-full min-w-0 space-y-5">
                {messages
                  .filter((m) => m.role !== 'system')
                  .map((msg, idx) => (
                    <MessageBubble
                      key={idx}
                      msg={msg}
                      idx={idx}
                      onAction={handleAction}
                      onSpeak={handleSpeak}
                      isPlayingAudio={playingAudioIndex === idx}
                      isAudioLoading={audioLoadingIndex === idx}
                      evidenceContext={evidenceContext}
                      onNavigateTab={setActiveTab}
                    />
                  ))}

                {messages.filter((m) => m.role !== 'system').length <= 1 && !isLoading && (
                  <div className="pt-2 space-y-3 animate-fadeIn">
                    {focusScopes.includes('all') && (
                      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar border-b border-gray-200 dark:border-gray-800 pb-2">
                        {PROMPT_TOPICS.map((topic) => {
                          const Icon = topic.icon;
                          const isActive = activeTopic === topic.id;
                          return (
                            <button
                              key={topic.id}
                              type="button"
                              onClick={() => setActiveTopic(topic.id)}
                              className={cn(
                                'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0',
                                isActive
                                  ? 'bg-gray-900 dark:bg-white text-white dark:text-gray-900'
                                  : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 hover:text-gray-900 dark:hover:text-white',
                              )}
                            >
                              <Icon className="w-3.5 h-3.5 shrink-0" />
                              <span>{topic.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* Proactive Spex Cycle Briefings (1-tap Simulate -> Approve -> Execute routines) */}
                    {(() => {
                      const proactiveRoutines = generateProactiveSpexRoutines({
                        kpis,
                        transactions,
                        budgets,
                        goals,
                        subscriptions,
                        payrolls,
                      });
                      if (proactiveRoutines.length === 0) return null;
                      return (
                        <div className="mb-3 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                              <Sparkles className="h-3.5 w-3.5" />
                              Proactive Cycle Briefings
                            </span>
                            <span className="text-[10px] text-gray-400 dark:text-gray-500">
                              1-tap Simulate &amp; Approve
                            </span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                            {proactiveRoutines.map((routine) => {
                              const toneStyles =
                                routine.tone === 'rose'
                                  ? 'border-rose-200/80 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/20'
                                  : routine.tone === 'amber'
                                  ? 'border-amber-200/80 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/20'
                                  : routine.tone === 'emerald'
                                  ? 'border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20'
                                  : 'border-indigo-200/80 dark:border-indigo-900/60 bg-indigo-50/40 dark:bg-indigo-950/20';
                              const badgeStyles =
                                routine.tone === 'rose'
                                  ? 'text-rose-700 dark:text-rose-300 bg-rose-100/80 dark:bg-rose-900/40'
                                  : routine.tone === 'amber'
                                  ? 'text-amber-700 dark:text-amber-300 bg-amber-100/80 dark:bg-amber-900/40'
                                  : routine.tone === 'emerald'
                                  ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-100/80 dark:bg-emerald-900/40'
                                  : 'text-indigo-700 dark:text-indigo-300 bg-indigo-100/80 dark:bg-indigo-900/40';
                              return (
                                <button
                                  key={routine.id}
                                  type="button"
                                  onClick={() => void handleSend(routine.actionPrompt)}
                                  className={cn(
                                    'group flex flex-col justify-between gap-2 rounded-xl border p-3 text-left transition-all hover:shadow-sm cursor-pointer',
                                    toneStyles,
                                  )}
                                >
                                  <div className="space-y-1">
                                    <div className="flex items-center justify-between gap-2">
                                      <span className={cn('px-1.5 py-0.5 rounded text-[10px] font-bold', badgeStyles)}>
                                        {routine.badge}
                                      </span>
                                      <span className="text-[11px] font-mono tabular-nums font-bold text-gray-800 dark:text-gray-100">
                                        {routine.metricValue}
                                      </span>
                                    </div>
                                    <p className="text-xs font-bold text-gray-900 dark:text-white leading-snug">
                                      {routine.title}
                                    </p>
                                    <p className="text-[11px] text-gray-600 dark:text-gray-300 leading-snug line-clamp-2">
                                      {routine.summary}
                                    </p>
                                  </div>
                                  <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 group-hover:underline">
                                    {routine.ctaLabel} →
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })()}

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      {activeSuggestions.slice(0, 3).map((prompt) => {
                        const cleanLabel = prompt.replace(/^[\p{Emoji}\uFE0F\u200D]+\s*/u, '');
                        return (
                          <button
                            key={prompt}
                            type="button"
                            onClick={() => {
                              if (prompt.includes('receipt to scan')) {
                                setShowReceiptCamera(true);
                              } else {
                                void handleSend(prompt);
                              }
                            }}
                            className="group flex flex-col justify-between gap-2 rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-900/70 hover:bg-indigo-50/50 dark:hover:bg-indigo-950/30 hover:border-indigo-300 dark:hover:border-indigo-700 p-3.5 text-left text-xs text-gray-700 dark:text-gray-200 transition-colors"
                          >
                            <span className="leading-relaxed">{cleanLabel || prompt}</span>
                            <span className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 opacity-80 group-hover:opacity-100">
                              {prompt.includes('receipt to scan') ? 'Open Camera →' : 'Ask Spex →'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {isLoading && (
                  <div className="flex items-start gap-2.5 w-full animate-slideIn">
                    <SpexAvatar
                      className="h-8 w-8 mt-0.5 flex-shrink-0"
                      animated
                      clickable
                      state="running"
                    />
                    <div className="bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl rounded-tl-sm px-4 py-3 flex items-center gap-2.5">
                      <TypingDots />
                      <span className="text-xs text-gray-500 dark:text-gray-400">
                        Analyzing{' '}
                        {focusScopes.includes('all')
                          ? '360° financial data'
                          : focusScopes
                              .map((s) => DATA_FOCUS_SCOPES.find((d) => d.id === s)?.shortLabel || s)
                              .join(' + ')}
                        …
                      </span>
                    </div>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>
            </div>

            {showScrollBtn && (
              <button
                type="button"
                onClick={() => scrollToBottom()}
                className="absolute bottom-3 right-3 sm:right-6 z-20 rounded-full bg-gray-900 dark:bg-white text-white dark:text-gray-900 p-2 shadow-lg hover:opacity-90 transition-all animate-fadeIn"
                title="Scroll to latest"
              >
                <ChevronDown className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Bottom composer dock */}
        <div className="flex-shrink-0 bg-white dark:bg-gray-950 border-t border-gray-200 dark:border-gray-800 px-3 sm:px-6 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] z-20">
          <div className="max-w-3xl mx-auto w-full min-w-0">
            {messages.filter((m) => m.role !== 'system').length > 1 &&
              activeSuggestions.length > 0 &&
              !isLoading && (
                <div className="flex gap-2 pb-2.5 overflow-x-auto no-scrollbar touch-pan-x">
                  {activeSuggestions.slice(0, 3).map((prompt) => {
                    const cleanLabel = prompt.replace(/^[\p{Emoji}\uFE0F\u200D]+\s*/u, '');
                    return (
                      <button
                        key={prompt}
                        type="button"
                        disabled={isLoading}
                        onClick={() => {
                          if (prompt.includes('receipt to scan')) {
                            setShowReceiptCamera(true);
                          } else {
                            void handleSend(prompt);
                          }
                        }}
                        className="whitespace-nowrap rounded-lg border border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-900 px-2.5 py-1.5 text-xs font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 hover:border-gray-300 dark:hover:border-gray-700 transition-colors disabled:opacity-50 flex-shrink-0"
                      >
                        {cleanLabel || prompt}
                      </button>
                    );
                  })}
                </div>
              )}

            {selectedImage && (
              <div className="mb-2 inline-flex items-center gap-2.5 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/50 p-1.5 pr-3 text-xs animate-fadeIn shadow-xs">
                <img
                  src={selectedImage.previewUrl}
                  alt="Receipt preview"
                  className="h-10 w-10 rounded-lg object-cover border border-indigo-200 dark:border-indigo-700"
                />
                <div className="flex flex-col">
                  <span className="text-[11px] font-semibold text-indigo-900 dark:text-indigo-200 flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                    {selectedImage.source === 'camera' ? 'Captured In-App' : 'Image Ready'}
                    {selectedImage.sizeLabel ? ` · ${selectedImage.sizeLabel}` : ''}
                  </span>
                  <span className="text-[10px] text-indigo-600 dark:text-indigo-400">
                    {!isProviderAutoSelection(selectedModel) &&
                    AVAILABLE_MODELS.find((m) => m.id === selectedModel)?.supportsVision === false
                      ? allowFallback
                        ? 'Auto-routing through Vision VLM model'
                        : 'Selected model is text-only — switch model or enable Auto-Fallback'
                      : selectedImage.source === 'camera'
                        ? 'Not saved to gallery · Vision will read & propose action'
                        : 'Vision will analyze details & propose action'}
                  </span>
                </div>
                {selectedImage.source === 'camera' && (
                  <button
                    type="button"
                    onClick={() => setShowReceiptCamera(true)}
                    className="rounded-lg px-2 py-1 text-[11px] font-medium text-indigo-700 dark:text-indigo-300 hover:bg-white/80 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                    title="Retake photo"
                  >
                    Retake
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedImage(null)}
                  className="ml-0.5 rounded-full p-1 text-gray-400 hover:bg-white hover:text-gray-700 dark:hover:bg-gray-800 dark:hover:text-gray-200 transition-colors"
                  title="Remove image"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <div
              onDragOver={(e) => {
                if (e.dataTransfer?.types?.includes('Files')) e.preventDefault();
              }}
              onDrop={handleComposerDrop}
              className="relative flex items-end gap-1.5 sm:gap-2 bg-gray-50 dark:bg-gray-900 rounded-2xl border border-gray-200 dark:border-gray-800 focus-within:border-indigo-400 dark:focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-400/20 transition-all"
            >
              <textarea
                ref={inputRef}
                rows={1}
                value={input}
                onChange={handleTextareaInput}
                onKeyDown={handleKeyDown}
                onPaste={handleTextareaPaste}
                placeholder={
                  selectedImage
                    ? 'Add a note about this image or receipt…'
                    : `Ask Spex (${
                        focusScopes.includes('all')
                          ? 'All Data'
                          : focusScopes
                              .map((s) => DATA_FOCUS_SCOPES.find((d) => d.id === s)?.shortLabel || s)
                              .join(' + ')
                      })…`
                }
                maxLength={charLimit}
                className="flex-1 resize-none bg-transparent pl-3.5 pr-1.5 py-2.5 sm:pl-4 sm:py-3 text-sm text-gray-900 dark:text-gray-100 placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none leading-relaxed"
                disabled={isLoading}
                style={{ minHeight: '42px', maxHeight: '130px' }}
              />
              {charsLeft < 400 && (
                <span
                  className={cn(
                    'absolute bottom-3 right-[88px] text-[10px] tabular-nums select-none',
                    charsLeft < 50 ? 'text-red-400' : 'text-gray-300 dark:text-gray-600',
                  )}
                >
                  {charsLeft}
                </span>
              )}
              <div className="flex items-center gap-0.5 sm:gap-1 pr-1.5 pb-1.5 sm:pr-2 sm:pb-2">
                <input
                  type="file"
                  accept="image/*"
                  ref={fileInputRef}
                  className="hidden"
                  onChange={handleFileUpload}
                />
                <button
                  type="button"
                  data-testid="ai-chat-open-camera-btn"
                  onClick={() => setShowReceiptCamera(true)}
                  disabled={isLoading || isProcessingImage}
                  title="Snap bill/receipt with in-app camera (not saved to gallery)"
                  aria-label="Take receipt photo with in-app camera"
                  className="p-2 rounded-full transition-colors text-gray-400 dark:text-gray-500 hover:text-indigo-500 dark:hover:text-indigo-400 hover:bg-gray-100 dark:hover:bg-gray-800 disabled:opacity-50 cursor-pointer"
                >
                  {isProcessingImage ? (
                    <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />
                  ) : (
                    <Camera className="w-4 h-4" />
                  )}
                </button>
                <button
                  type="button"
                  data-testid="ai-chat-upload-gallery-btn"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isLoading || isProcessingImage}
                  title="Upload existing receipt or screenshot from gallery/files"
                  aria-label="Upload image from gallery or files"
                  className="p-2 rounded-full transition-colors text-gray-400 dark:text-gray-500 hover:text-indigo-500 dark:hover:text-indigo-400 hover:bg-gray-100 dark:hover:bg-gray-800 disabled:opacity-50 cursor-pointer"
                >
                  <ImagePlus className="w-4 h-4" />
                </button>

                {voiceSupported && (
                  <button
                    type="button"
                    onClick={handleVoice}
                    title={isListening ? 'Stop listening' : 'Voice dictation'}
                    className={cn(
                      'p-2 rounded-full transition-colors',
                      isListening
                        ? 'bg-red-100 dark:bg-red-900/30 text-red-500'
                        : 'text-gray-400 dark:text-gray-500 hover:text-indigo-500 dark:hover:text-indigo-400 hover:bg-gray-100 dark:hover:bg-gray-800',
                    )}
                  >
                    {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  </button>
                )}

                <button
                  type="button"
                  onClick={toggleVoiceMode}
                  title={
                    isVoiceMode
                      ? 'Voice Auto-Read On'
                      : 'Voice Auto-Read Off'
                  }
                  className={cn(
                    'hidden sm:inline-flex p-2 rounded-full transition-colors',
                    isVoiceMode
                      ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400'
                      : 'text-gray-400 dark:text-gray-500 hover:text-indigo-500 dark:hover:text-indigo-400 hover:bg-gray-100 dark:hover:bg-gray-800',
                  )}
                >
                  {isVoiceMode ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                </button>

                <button
                  type="button"
                  onClick={() => setShowLiveVoiceModal(true)}
                  title="Start real-time Gemini Live voice conversation"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-indigo-50 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                >
                  <AudioLines className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">Live</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleSend()}
                  disabled={(!input.trim() && !selectedImage) || isLoading}
                  className="p-2 rounded-full bg-indigo-600 dark:bg-indigo-700 text-white hover:bg-indigo-700 dark:hover:bg-indigo-600 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  {isLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ─── Real-Time Gemini Live Voice Session Modal ─────────────── */}
      <LiveVoiceSessionModal
        isOpen={showLiveVoiceModal}
        onClose={() => setShowLiveVoiceModal(false)}
        token={token}
        aiContext={aiContext}
        focusScopes={focusScopes}
        onTurnCommitted={handleLiveTurnCommitted}
        onActionExecuted={(_summary, ok) => {
          if (ok) {
            onDataChange?.();
          }
        }}
      />

      {/* ─── Gemini Quotas & Model Routing Modal ──────────────────────── */}
      {showQuotaModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-fadeIn">
          <div className="relative w-full max-w-xl max-h-[90vh] flex flex-col bg-white dark:bg-gray-900 rounded-2xl shadow-2xl border border-gray-200 dark:border-gray-800 overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 bg-gradient-to-r from-indigo-600 via-indigo-700 to-purple-700 text-white">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-white/20 backdrop-blur-xs">
                  <Cpu className="w-5 h-5 text-indigo-100" />
                </div>
                <div>
                  <h3 className="text-base font-bold leading-tight">
                    AI Model Routing &amp; Quotas
                  </h3>
                  <p className="text-xs text-indigo-200/90 leading-tight">
                    Multi-provider routing across NVIDIA Nemotron 3 Ultra &amp; Google Gemini
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowQuotaModal(false)}
                className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/20 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6 text-sm text-gray-700 dark:text-gray-300">
              <div className="rounded-xl p-4 bg-gray-50 dark:bg-gray-800/60 border border-gray-200 dark:border-gray-700 space-y-2">
                <div className="flex items-center gap-2 text-gray-900 dark:text-white font-bold text-xs">
                  <Sparkles className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <span>Dedicated Provider Pools: NVIDIA NIM &amp; Google Gemini</span>
                </div>
                <p className="text-xs leading-relaxed text-gray-600 dark:text-gray-400">
                  Choose <strong>NVIDIA Auto</strong> to stay strictly on working NVIDIA NIM models with automatic NVIDIA-only failover,{' '}
                  <strong>Gemini Auto</strong> to answer automatically from working Google Gemini models, or{' '}
                  <strong>Smart Auto</strong> to cascade across both providers.
                </p>
              </div>

              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-3">
                  Select Provider &amp; Routing Strategy
                </h4>
                <AiModelRoutingPanel
                  selectedModel={selectedModel}
                  onSelectModel={handleModelChange}
                  allowFallback={allowFallback}
                  onToggleFallback={handleToggleFallback}
                  modelStatuses={modelStatuses}
                  providerMeta={providerMeta}
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                    Live Provider Health Monitor
                  </h4>
                  <button
                    type="button"
                    onClick={handleResetCooldowns}
                    disabled={isResettingCooldowns}
                    className="inline-flex items-center gap-1.5 text-xs text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 font-semibold transition-colors disabled:opacity-50"
                  >
                    <RefreshCw className={cn('w-3.5 h-3.5', isResettingCooldowns && 'animate-spin')} />
                    Clear Cooldown Timers
                  </button>
                </div>

                {(['nvidia', 'gemini'] as const).map((providerKey) => {
                  const groupModels = modelStatuses.filter((m) =>
                    providerKey === 'nvidia' ? m.provider === 'nvidia' : m.provider !== 'nvidia',
                  );
                  if (groupModels.length === 0) return null;
                  const readyCount = groupModels.filter((m) => m.isAvailable && !m.isExhausted).length;
                  return (
                    <div key={providerKey} className="mb-4 last:mb-0">
                      <div className="flex items-center justify-between mb-1.5 px-1">
                        <span
                          className={cn(
                            'text-[11px] font-bold uppercase tracking-wider',
                            providerKey === 'nvidia'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-indigo-700 dark:text-indigo-400',
                          )}
                        >
                          {providerKey === 'nvidia' ? 'NVIDIA NIM Pool' : 'Google Gemini Pool'}
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-gray-500 dark:text-gray-400">
                          {readyCount}/{groupModels.length} ready
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        {groupModels.map((m) => (
                          <div
                            key={m.id}
                            className="flex items-center justify-between p-2.5 rounded-lg bg-gray-50 dark:bg-gray-800/80 border border-gray-200 dark:border-gray-700 text-xs"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={cn(
                                  'h-2 w-2 rounded-full shrink-0',
                                  !m.isAvailable
                                    ? 'bg-gray-400'
                                    : m.isExhausted
                                      ? 'bg-amber-500'
                                      : 'bg-emerald-500',
                                )}
                              />
                              <span className="font-semibold text-gray-900 dark:text-white truncate">
                                {m.name}
                              </span>
                              <span className="text-[11px] text-gray-400 font-mono tabular-nums shrink-0">
                                ({typeof m.dailyQuota === 'number' ? `${m.dailyQuota} req/day` : m.dailyQuota})
                              </span>
                            </div>
                            <div className="shrink-0 ml-2">
                              {!m.isAvailable ? (
                                <span className="text-[11px] font-mono text-gray-500 dark:text-gray-400">
                                  Env Key Not Set
                                </span>
                              ) : m.isExhausted ? (
                                <span className="text-[11px] font-mono tabular-nums text-amber-600 dark:text-amber-400">
                                  Cooldown: {Math.ceil(m.cooldownRemainingSeconds / 60)}m left
                                </span>
                              ) : (
                                <span className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
                                  Ready
                                </span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="pt-2 border-t border-gray-200 dark:border-gray-800 flex flex-wrap items-center gap-3">
                <a
                  href="https://build.nvidia.com/nvidia/nemotron-3-ultra-550b-a55b"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  NVIDIA Nemotron 3 Ultra (NIM)
                </a>
                <span className="text-gray-300 dark:text-gray-700">•</span>
                <a
                  href="https://console.cloud.google.com/apis/api/generativelanguage.googleapis.com/quotas"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Google Cloud Quotas
                </a>
                <span className="text-gray-300 dark:text-gray-700">•</span>
                <a
                  href="https://aistudio.google.com/app/plan_information"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  AI Studio Plan
                </a>
              </div>
            </div>

            <div className="px-6 py-3.5 bg-gray-50 dark:bg-gray-800/80 border-t border-gray-200 dark:border-gray-800 flex justify-end">
              <button
                type="button"
                onClick={() => setShowQuotaModal(false)}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-xs transition-colors"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
      <ReceiptCameraModal
        open={showReceiptCamera}
        onClose={() => setShowReceiptCamera(false)}
        onCapture={handleCameraCapture}
        onPickFromGallery={() => fileInputRef.current?.click()}
      />
    </>
  );
}
