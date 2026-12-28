import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Award,
  Banknote,
  BarChart2,
  Calendar,
  Clock,
  Coffee,
  Compass,
  HandCoins,
  Landmark,
  Layers,
  MessageSquare,
  Minimize2,
  Pause,
  Percent,
  PieChart,
  PiggyBank,
  Play,
  Receipt,
  Repeat,
  ShieldCheck,
  ShoppingBag,
  Shuffle,
  Sparkles,
  Square,
  Target,
  TrendingDown,
  TrendingUp,
  Users,
  Utensils,
  Volume2,
  VolumeX,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import {
  SpexSprite,
  SPEX_ANIMATION_STATES,
  type SpexAnimationState,
  type LookDirectionSpec,
} from './SpexSprite';
import { useTheme } from '../../context/ThemeContext';
import { usePrivacy } from '../../context/PrivacyContext';
import { useVoiceSettings } from '../../hooks/useVoiceSettings';
import { formatFinancialFactForSpeech } from '../../lib/voiceSettings';
import { speakText, stopAllSpeech } from '../../lib/speechEngine';
import { mesmTts } from '../../lib/mesmTtsEngine';
import { isCreditLiabilityWallet } from '../../lib/accountTaxonomy';
import {
  generateFacts,
  pickRandomFact,
  selectFacts,
  type FactIcon,
  type FinancialFact,
} from '../../lib/financialFacts';
import { hasExplicitFuturePayroll } from '../../lib/financialMonth';
import { computeNextPayrollDate } from '../../lib/cycleCloseout';
import type {
  CategoryBudget,
  DashboardTab,
  Debt,
  FinancialContext,
  Goal,
  InvestmentsData,
  KPI,
  Payroll,
  Subscription,
  Transaction,
  Wallet as WalletModel,
} from '../../types';

const PET_STORAGE_KEY = 'truespend_spex_companion_mode_v1';
const AUTO_SIGNAL_INITIAL_DELAY_MS = 5000;
const AUTO_SIGNAL_INTERVAL_MS = 20000;
const SIGNAL_DISPLAY_DURATION_MS = 7500;

type PetDisplayMode = 'perched' | 'roaming' | 'minimized';

interface SpexCompanionPetProps {
  activeTab: DashboardTab;
  kpis?: KPI | null;
  facts?: FinancialFact[];
  transactions?: Transaction[];
  debts?: Debt[];
  budgets?: CategoryBudget[];
  payrolls?: Payroll[];
  goals?: Goal[];
  subscriptions?: Subscription[];
  contexts?: FinancialContext[];
  investmentsData?: InvestmentsData | null;
  wallets?: WalletModel[];
  preferredPaydayDay?: number | null;
  defaultSalary?: number | null;
  onboardingCompleted?: boolean;
  onCreatePayroll?: (scheduledFor: string, amount: number, walletId?: string | null) => Promise<void>;
  onDataChange?: () => Promise<void> | void;
  onOpenChat: () => void;
}

const FACT_ICON_MAP: Record<FactIcon, React.ComponentType<{ className?: string }>> = {
  'trending-up': TrendingUp,
  'trending-down': TrendingDown,
  wallet: Wallet,
  calendar: Calendar,
  coffee: Coffee,
  'shopping-bag': ShoppingBag,
  landmark: Landmark,
  banknote: Banknote,
  'piggy-bank': PiggyBank,
  receipt: Receipt,
  'alert-triangle': AlertTriangle,
  'bar-chart': BarChart2,
  activity: Activity,
  clock: Clock,
  repeat: Repeat,
  zap: Zap,
  target: Target,
  'arrow-up-right': ArrowUpRight,
  'arrow-down-right': ArrowDownRight,
  'shield-check': ShieldCheck,
  users: Users,
  'hand-coins': HandCoins,
  layers: Layers,
  utensils: Utensils,
  award: Award,
  sparkles: Sparkles,
  percent: Percent,
  'pie-chart': PieChart,
};

const FACT_ACCENT_STYLES: Record<
  FinancialFact['type'],
  { bubble: string; badge: string; value: string; label: string }
> = {
  spending: {
    bubble: 'bg-rose-50/95 dark:bg-rose-950/95 border-rose-200 dark:border-rose-800/80',
    badge: 'text-rose-700 dark:text-rose-300 bg-rose-100/90 dark:bg-rose-900/60',
    value: 'text-rose-700 dark:text-rose-300',
    label: 'Spending Signal',
  },
  budget: {
    bubble: 'bg-violet-50/95 dark:bg-violet-950/95 border-violet-200 dark:border-violet-800/80',
    badge: 'text-violet-700 dark:text-violet-300 bg-violet-100/90 dark:bg-violet-900/60',
    value: 'text-violet-700 dark:text-violet-300',
    label: 'Budget Signal',
  },
  liquidity: {
    bubble: 'bg-sky-50/95 dark:bg-sky-950/95 border-sky-200 dark:border-sky-800/80',
    badge: 'text-sky-700 dark:text-sky-300 bg-sky-100/90 dark:bg-sky-900/60',
    value: 'text-sky-700 dark:text-sky-300',
    label: 'Liquidity Signal',
  },
  debt: {
    bubble: 'bg-amber-50/95 dark:bg-amber-950/95 border-amber-200 dark:border-amber-800/80',
    badge: 'text-amber-700 dark:text-amber-300 bg-amber-100/90 dark:bg-amber-900/60',
    value: 'text-amber-700 dark:text-amber-300',
    label: 'Debt Signal',
  },
  reimbursement: {
    bubble: 'bg-teal-50/95 dark:bg-teal-950/95 border-teal-200 dark:border-teal-800/80',
    badge: 'text-teal-700 dark:text-teal-300 bg-teal-100/90 dark:bg-teal-900/60',
    value: 'text-teal-700 dark:text-teal-300',
    label: 'Reimbursement',
  },
  income: {
    bubble: 'bg-emerald-50/95 dark:bg-emerald-950/95 border-emerald-200 dark:border-emerald-800/80',
    badge: 'text-emerald-700 dark:text-emerald-300 bg-emerald-100/90 dark:bg-emerald-900/60',
    value: 'text-emerald-700 dark:text-emerald-300',
    label: 'Income Signal',
  },
  savings: {
    bubble: 'bg-emerald-50/95 dark:bg-emerald-950/95 border-emerald-200 dark:border-emerald-800/80',
    badge: 'text-emerald-700 dark:text-emerald-300 bg-emerald-100/90 dark:bg-emerald-900/60',
    value: 'text-emerald-700 dark:text-emerald-300',
    label: 'Wealth Signal',
  },
  milestone: {
    bubble: 'bg-amber-50/95 dark:bg-amber-950/95 border-amber-200 dark:border-amber-800/80',
    badge: 'text-amber-700 dark:text-amber-300 bg-amber-100/90 dark:bg-amber-900/60',
    value: 'text-amber-700 dark:text-amber-300',
    label: 'Milestone',
  },
  behavioral: {
    bubble: 'bg-orange-50/95 dark:bg-orange-950/95 border-orange-200 dark:border-orange-800/80',
    badge: 'text-orange-700 dark:text-orange-300 bg-orange-100/90 dark:bg-orange-900/60',
    value: 'text-orange-700 dark:text-orange-300',
    label: 'Behavior Signal',
  },
  daily: {
    bubble: 'bg-indigo-50/95 dark:bg-indigo-950/95 border-indigo-200 dark:border-indigo-800/80',
    badge: 'text-indigo-700 dark:text-indigo-300 bg-indigo-100/90 dark:bg-indigo-900/60',
    value: 'text-indigo-700 dark:text-indigo-300',
    label: 'Daily Signal',
  },
};

function factToSpriteState(fact: FinancialFact): SpexAnimationState {
  if (fact.icon === 'alert-triangle' || (fact.priority === 1 && fact.type !== 'income' && fact.type !== 'savings')) {
    return 'failed';
  }
  if (
    fact.type === 'milestone' ||
    fact.type === 'savings' ||
    fact.type === 'income' ||
    fact.icon === 'award' ||
    fact.icon === 'sparkles'
  ) {
    return 'jumping';
  }
  if (fact.type === 'behavioral' || fact.type === 'budget' || fact.type === 'debt') {
    return 'review';
  }
  return 'waving';
}

function maskSensitiveAmounts(text: string, isPrivacyMode: boolean): string {
  if (!isPrivacyMode) return text;
  return text.replace(/[+\-~]?\d[\d,.]*(?:\s*MAD\b)?/g, (match) =>
    match.includes('MAD') ? '•••• MAD' : '••••',
  );
}

const TAB_REACTIONS: Partial<
  Record<DashboardTab, { state: SpexAnimationState; message: string }>
> = {
  accounts: {
    state: 'review',
    message: 'Auditing wallet taxonomy, GL codes & double-entry integrity, sir.',
  },
  transactions: {
    state: 'review',
    message: 'Monitoring ledger entries, splits & net reimbursements, sir.',
  },
  calendar: {
    state: 'waiting',
    message: 'Tracking payday cycles, pocket-sweep closeouts & upcoming commitments, sir.',
  },
  subscriptions: {
    state: 'review',
    message: 'Inspecting fixed passes, variable utility ranges & rolling baselines, sir.',
  },
  investments: {
    state: 'running',
    message: 'Live telemetry active across your Binance & equity positions, sir.',
  },
  forecast: {
    state: 'review',
    message: 'Modeling your 90-day cash flow & runway scenarios, sir.',
  },
  budgets: {
    state: 'review',
    message: 'Checking Routine Monthly burn caps & Retained-in-Bank pace, sir.',
  },
  goals: {
    state: 'jumping',
    message: 'Every contribution brings your target vaults closer, sir.',
  },
  debts: {
    state: 'review',
    message: 'Tracking pending receivables & debt settlement schedules, sir.',
  },
  analytics: {
    state: 'review',
    message: 'Synthesizing daily living burn, weekday profiles & cycle trends, sir.',
  },
  calculators: {
    state: 'waiting',
    message: 'Standing by to simulate What-If scenarios whenever you are ready, sir.',
  },
};

export const SpexCompanionPet: React.FC<SpexCompanionPetProps> = ({
  activeTab,
  kpis,
  facts: propFacts,
  transactions = [],
  debts = [],
  budgets = [],
  payrolls = [],
  goals = [],
  subscriptions = [],
  contexts = [],
  investmentsData = null,
  wallets = [],
  preferredPaydayDay = null,
  defaultSalary = null,
  onboardingCompleted = false,
  onCreatePayroll,
  onDataChange,
  onOpenChat,
}) => {
  const facts = useMemo(() => {
    if (propFacts) return propFacts;
    if (!kpis) return [];
    return selectFacts(
      generateFacts(kpis, transactions, debts, budgets, payrolls, investmentsData, {
        goals,
        subscriptions,
        contexts,
      })
    );
  }, [propFacts, kpis, transactions, debts, budgets, payrolls, goals, subscriptions, contexts, investmentsData]);
  const [mode, setMode] = useState<PetDisplayMode>(() => {
    if (typeof window === 'undefined') return 'perched';
    const saved = localStorage.getItem(PET_STORAGE_KEY);
    if (saved === 'perched' || saved === 'roaming' || saved === 'minimized') {
      return saved;
    }
    return 'perched';
  });

  const [animState, setAnimState] = useState<SpexAnimationState>('idle');
  const [speechBubble, setSpeechBubble] = useState<string | null>(null);
  const [activeSignalFact, setActiveSignalFact] = useState<FinancialFact | null>(null);
  const [menuSignalFact, setMenuSignalFact] = useState<FinancialFact | null>(null);
  const [isBubbleHovered, setIsBubbleHovered] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [lookSpec, setLookSpec] = useState<LookDirectionSpec | null>(null);
  const [speakingFactId, setSpeakingFactId] = useState<string | null>(null);
  const { desktopNavLayout, sidebarCollapsed } = useTheme();
  const { isPrivacyMode } = usePrivacy();
  const { voiceSettings, updateVoiceSettings } = useVoiceSettings();
  const [isDesktopViewport, setIsDesktopViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : false,
  );
  const [isDocumentHidden, setIsDocumentHidden] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.hidden : false,
  );
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false,
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 768px)');
    const sync = () => setIsDesktopViewport(mq.matches);
    sync();
    mq.addEventListener('change', sync);

    const motionMq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const syncMotion = () => setPrefersReducedMotion(motionMq.matches);
    syncMotion();
    motionMq.addEventListener('change', syncMotion);

    const handleVisibility = () => setIsDocumentHidden(document.hidden);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      mq.removeEventListener('change', sync);
      motionMq.removeEventListener('change', syncMotion);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  const sidebarSideOffsetPx =
    isDesktopViewport && desktopNavLayout === 'side' ? (sidebarCollapsed ? 92 : 272) : 16;
  const roamMinVw = isDesktopViewport && desktopNavLayout === 'side' ? (sidebarCollapsed ? 8 : 20) : 4;

  // Live Financial Pulse Diagnostic
  const pulse = useMemo(() => {
    const safeToSpend = kpis?.safeToSpend ?? 0;
    const dailyRemaining = kpis?.dailyRemaining ?? 0;
    const daysUntilPayday = kpis?.daysUntilPayday ?? 0;
    const forecastExpected = kpis?.forecast?.expected ?? 0;
    const dailyStatus = kpis?.dailyStatus || 'on_track';
    const fmt = (val: number) => (isPrivacyMode ? '••••' : val.toFixed(0));

    let tone: 'positive' | 'warning' | 'alert' = 'positive';
    let state: SpexAnimationState = 'waving';
    let headline = `All systems nominal, sir: ${fmt(safeToSpend)} MAD safe to spend.`;
    let subtext = `${daysUntilPayday}d to payday · Daily allowance left: ${fmt(dailyRemaining)} MAD.`;

    if (!kpis) {
      return {
        tone: 'positive' as const,
        state: 'idle' as SpexAnimationState,
        headline: 'At your service, sir. Spex telemetry is standing by.',
        subtext: 'Click anytime for diagnostics, signals, or What-If simulations.',
      };
    }

    if (forecastExpected < 0) {
      tone = 'alert';
      state = 'failed';
      headline = `Advisory alert, sir: projected ${fmt(Math.abs(forecastExpected))} MAD shortfall before payday.`;
      subtext = 'Select Audit Health to pinpoint discretionary trims.';
    } else if (dailyStatus === 'critical') {
      tone = 'warning';
      state = 'review';
      headline = `Daily allowance reached, sir: ${fmt(kpis.dailySpent ?? 0)} MAD spent today.`;
      subtext = 'Pacing the remaining days will keep your emergency vault intact.';
    } else if (safeToSpend < (kpis.emergencyBuffer ?? 0)) {
      tone = 'warning';
      state = 'review';
      headline = 'Caution, sir — liquidity is nearing your emergency buffer.';
      subtext = `${fmt(dailyRemaining)} MAD/day remaining · Simulate before major outlays.`;
    }

    return { tone, state, headline, subtext };
  }, [kpis, isPrivacyMode]);

  // Horizontal roaming state (percentage of viewport width)
  const [roamX, setRoamX] = useState<number>(6);
  const roamDirRef = useRef<1 | -1>(1);
  const roamPauseRef = useRef<boolean>(false);
  const reactionTimeoutRef = useRef<number | null>(null);
  const speechTimeoutRef = useRef<number | null>(null);
  const signalDismissTimeoutRef = useRef<number | null>(null);
  const speechBubbleRef = useRef<string | null>(null);
  const lastTabRef = useRef<DashboardTab | null>(null);
  const seenFactIdsRef = useRef<string[]>([]);

  useEffect(() => {
    speechBubbleRef.current = speechBubble;
  }, [speechBubble]);

  const stopFactSpeechRef = useRef<(() => void) | null>(null);

  const stopFactSpeech = useCallback(() => {
    if (stopFactSpeechRef.current) {
      stopFactSpeechRef.current();
      stopFactSpeechRef.current = null;
    } else {
      stopAllSpeech();
    }
    setSpeakingFactId(null);
  }, []);

  const speakFact = useCallback(
    (fact: FinancialFact, isAutomatic: boolean) => {
      if (isAutomatic && !voiceSettings.spexSpeakFacts) return;

      const spokenText = formatFinancialFactForSpeech(fact, {
        isPrivacyMode,
        respectPrivacyMode: voiceSettings.respectPrivacyMode,
        detail: voiceSettings.spexFactSpeakDetail,
      });

      if (!spokenText) return;

      if (stopFactSpeechRef.current) {
        stopFactSpeechRef.current();
        stopFactSpeechRef.current = null;
      }

      let stopHandle: (() => void) | null = null;
      let finishedEarly = false;

      stopHandle = speakText(spokenText, {
        voiceId: voiceSettings.voiceId,
        speed: voiceSettings.speed,
        engine: voiceSettings.engine,
        requireUserGesture: isAutomatic,
        onStart: () => setSpeakingFactId(fact.id),
        onEnd: () => {
          finishedEarly = true;
          setSpeakingFactId((curr) => (curr === fact.id ? null : curr));
          if (stopHandle && stopFactSpeechRef.current === stopHandle) {
            stopFactSpeechRef.current = null;
          }
        },
        onError: () => {
          finishedEarly = true;
          setSpeakingFactId((curr) => (curr === fact.id ? null : curr));
          if (stopHandle && stopFactSpeechRef.current === stopHandle) {
            stopFactSpeechRef.current = null;
          }
        },
      });

      if (!finishedEarly) {
        stopFactSpeechRef.current = stopHandle;
      }
    },
    [
      isPrivacyMode,
      voiceSettings.engine,
      voiceSettings.respectPrivacyMode,
      voiceSettings.speed,
      voiceSettings.spexFactSpeakDetail,
      voiceSettings.spexSpeakFacts,
      voiceSettings.voiceId,
    ],
  );

  // Pre-warm mesm-tts engine quietly when SPEX floating fact speech is enabled
  useEffect(() => {
    if (
      !voiceSettings.spexSpeakFacts ||
      voiceSettings.engine !== 'mesm-tts' ||
      mode === 'minimized' ||
      activeTab === 'chat'
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      void mesmTts.warmUp(voiceSettings.voiceId);
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [voiceSettings.spexSpeakFacts, voiceSettings.engine, voiceSettings.voiceId, mode, activeTab]);

  // Stop SPEX fact speech immediately if navigated to chat or muted in Settings
  useEffect(() => {
    if (activeTab === 'chat' || mode === 'minimized') {
      stopFactSpeech();
    }
  }, [activeTab, mode, stopFactSpeech]);

  useEffect(() => {
    return () => {
      stopFactSpeech();
    };
  }, [stopFactSpeech]);

  const updateMode = useCallback((nextMode: PetDisplayMode) => {
    setMode(nextMode);
    try {
      localStorage.setItem(PET_STORAGE_KEY, nextMode);
    } catch {}
  }, []);

  const triggerReaction = useCallback(
    (nextState: SpexAnimationState, message?: string, durationMs = 3400) => {
      setAnimState(nextState);
      if (reactionTimeoutRef.current) {
        window.clearTimeout(reactionTimeoutRef.current);
      }
      reactionTimeoutRef.current = window.setTimeout(() => {
        setAnimState(
          mode === 'roaming'
            ? roamDirRef.current === 1
              ? 'running-right'
              : 'running-left'
            : 'idle',
        );
      }, durationMs);

      if (message) {
        setActiveSignalFact(null);
        setSpeechBubble(message);
        if (speechTimeoutRef.current) {
          window.clearTimeout(speechTimeoutRef.current);
        }
        speechTimeoutRef.current = window.setTimeout(() => {
          setSpeechBubble(null);
        }, durationMs + 2200);

        if (voiceSettings.spexSpeakAlerts && mode !== 'minimized' && activeTab !== 'chat') {
          const textForAlert =
            isPrivacyMode && voiceSettings.respectPrivacyMode
              ? 'New system alert, sir.'
              : message;
          speakText(textForAlert, {
            voiceId: voiceSettings.voiceId,
            speed: voiceSettings.speed,
            engine: voiceSettings.engine,
            requireUserGesture: true,
          });
        }
      }
    },
    [
      activeTab,
      isPrivacyMode,
      mode,
      voiceSettings.engine,
      voiceSettings.respectPrivacyMode,
      voiceSettings.spexSpeakAlerts,
      voiceSettings.speed,
      voiceSettings.voiceId,
    ],
  );

  // Pick and display a random Financial Fact / Signal on the floating avatar
  const triggerRandomSignal = useCallback(
    (showFloatingBubble = true) => {
      if (!facts || facts.length === 0) return null;

      if (seenFactIdsRef.current.length >= facts.length) {
        const last = seenFactIdsRef.current[seenFactIdsRef.current.length - 1];
        seenFactIdsRef.current = last ? [last] : [];
      }

      const nextFact = pickRandomFact(facts, seenFactIdsRef.current);
      if (!nextFact) return null;

      seenFactIdsRef.current = [...seenFactIdsRef.current, nextFact.id];
      setMenuSignalFact(nextFact);

      if (showFloatingBubble) {
        setSpeechBubble(null);
        setActiveSignalFact(nextFact);
        const spriteState = factToSpriteState(nextFact);
        setAnimState(spriteState);

        if (voiceSettings.spexSpeakFacts && mode !== 'minimized' && activeTab !== 'chat') {
          speakFact(nextFact, true);
        }

        if (reactionTimeoutRef.current) {
          window.clearTimeout(reactionTimeoutRef.current);
        }
        reactionTimeoutRef.current = window.setTimeout(() => {
          setAnimState(
            mode === 'roaming'
              ? roamDirRef.current === 1
                ? 'running-right'
                : 'running-left'
              : 'idle',
          );
        }, 3600);
      }

      return nextFact;
    },
    [activeTab, facts, mode, speakFact, voiceSettings.spexSpeakFacts],
  );

  // Auto-dismiss floating signal bubble after SIGNAL_DISPLAY_DURATION_MS (pauses while hovered or speaking)
  useEffect(() => {
    if (!activeSignalFact || isBubbleHovered || isMenuOpen || speakingFactId !== null) {
      if (signalDismissTimeoutRef.current) {
        window.clearTimeout(signalDismissTimeoutRef.current);
        signalDismissTimeoutRef.current = null;
      }
      return;
    }

    signalDismissTimeoutRef.current = window.setTimeout(() => {
      setActiveSignalFact(null);
    }, SIGNAL_DISPLAY_DURATION_MS);

    return () => {
      if (signalDismissTimeoutRef.current) {
        window.clearTimeout(signalDismissTimeoutRef.current);
        signalDismissTimeoutRef.current = null;
      }
    };
  }, [activeSignalFact, isBubbleHovered, isMenuOpen, speakingFactId]);

  // Seed a default signal card for the popover menu whenever facts update
  useEffect(() => {
    if (!facts || facts.length === 0) {
      setMenuSignalFact(null);
      setActiveSignalFact(null);
      return;
    }
    setMenuSignalFact((prev) => {
      if (prev && facts.some((f) => f.id === prev.id)) return prev;
      return pickRandomFact(facts, seenFactIdsRef.current);
    });
  }, [facts]);

  // Periodically surface a random Financial Fact / Signal from the engine every while
  // Pauses cleanly when the tab is hidden or prefers-reduced-motion is active.
  useEffect(() => {
    if (
      mode === 'minimized' ||
      activeTab === 'chat' ||
      isMenuOpen ||
      isBubbleHovered ||
      isDocumentHidden ||
      prefersReducedMotion ||
      facts.length === 0
    ) {
      return;
    }

    const initialTimer = window.setTimeout(() => {
      if (!speechBubbleRef.current && !document.hidden) {
        triggerRandomSignal(true);
      }
    }, AUTO_SIGNAL_INITIAL_DELAY_MS);

    const periodicInterval = window.setInterval(() => {
      if (!document.hidden) {
        triggerRandomSignal(true);
      }
    }, AUTO_SIGNAL_INTERVAL_MS);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(periodicInterval);
    };
  }, [
    mode,
    activeTab,
    isMenuOpen,
    isBubbleHovered,
    isDocumentHidden,
    prefersReducedMotion,
    facts.length,
    triggerRandomSignal,
  ]);

  // React to tab changes with live financial pulse on Overview & contextual hints elsewhere
  useEffect(() => {
    if (mode === 'minimized' || activeTab === 'chat') return;
    if (lastTabRef.current === activeTab) return;
    lastTabRef.current = activeTab;

    if (activeTab === 'overview') {
      if (facts.length > 0) {
        triggerRandomSignal(true);
      } else {
        triggerReaction(pulse.state, pulse.headline, 3600);
      }
      return;
    }

    const reaction = TAB_REACTIONS[activeTab];
    if (reaction) {
      triggerReaction(reaction.state, reaction.message, 2800);
    }
  }, [activeTab, mode, pulse.headline, pulse.state, facts.length, triggerRandomSignal, triggerReaction]);

  // Also surface a hint whenever an alert/warning state triggers while perched
  useEffect(() => {
    if (mode === 'minimized' || activeTab === 'chat' || !kpis) return;
    if (pulse.tone === 'alert' || pulse.tone === 'warning') {
      const timer = window.setTimeout(() => {
        triggerReaction(pulse.state, pulse.headline, 4000);
      }, 900);
      return () => window.clearTimeout(timer);
    }
  }, [pulse.tone, pulse.headline, pulse.state, mode, activeTab, kpis, triggerReaction]);

  // Listen to global app toast events & custom Spex reaction events
  useEffect(() => {
    const handleToast = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (!detail) return;
      if (detail.type === 'success') {
        triggerReaction('jumping', detail.message || 'Done, sir. Ledger balances reconciled.', 2800);
      } else if (detail.type === 'error') {
        triggerReaction('failed', detail.message || 'A slight snag, sir — let us inspect that.', 3000);
      } else {
        triggerReaction('waving', detail.message, 2400);
      }
    };

    const handleCustomReaction = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail?.state) {
        triggerReaction(detail.state, detail.message, detail.duration || 3000);
      }
    };

    const handleTogglePet = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail?.forceOpen) {
        updateMode('perched');
        setIsMenuOpen(true);
        triggerReaction('jumping', pulse.headline, 2800);
      } else {
        updateMode(mode === 'minimized' ? 'perched' : 'minimized');
      }
    };

    window.addEventListener('truespend:toast', handleToast);
    window.addEventListener('truespend:spexReaction', handleCustomReaction);
    window.addEventListener('truespend:toggleSpexPet', handleTogglePet);
    return () => {
      window.removeEventListener('truespend:toast', handleToast);
      window.removeEventListener('truespend:spexReaction', handleCustomReaction);
      window.removeEventListener('truespend:toggleSpexPet', handleTogglePet);
    };
  }, [mode, pulse.headline, triggerReaction, updateMode]);

  // Roaming flight loop (pauses when tab is hidden or reduced-motion is preferred)
  useEffect(() => {
    if (mode !== 'roaming' || isDocumentHidden || prefersReducedMotion) {
      roamPauseRef.current = false;
      if (prefersReducedMotion && mode === 'roaming') {
        setAnimState('idle');
      }
      return;
    }

    setAnimState(roamDirRef.current === 1 ? 'running-right' : 'running-left');

    const stepInterval = window.setInterval(() => {
      if (roamPauseRef.current || isMenuOpen || document.hidden) return;

      setRoamX((prev) => {
        const step = roamDirRef.current * 0.45;
        let next = prev + step;

        if (next >= 76) {
          next = 76;
          roamDirRef.current = -1;
          setAnimState('running-left');
        } else if (next <= roamMinVw) {
          next = roamMinVw;
          roamDirRef.current = 1;
          setAnimState('running-right');
        } else if (Math.random() < 0.008) {
          roamPauseRef.current = true;
          const midStates: SpexAnimationState[] = ['waving', 'jumping', 'review'];
          const pick = midStates[Math.floor(Math.random() * midStates.length)];
          setAnimState(pick);
          window.setTimeout(() => {
            roamPauseRef.current = false;
            setAnimState(roamDirRef.current === 1 ? 'running-right' : 'running-left');
          }, 1800);
        }
        return next;
      });
    }, 50);

    return () => window.clearInterval(stepInterval);
  }, [mode, isMenuOpen, roamMinVw, isDocumentHidden, prefersReducedMotion]);

  // Interactive Next-Payday Prompt state (asks when next month isn't planned yet, disappears once saved)
  const [paydayPromptSnoozed, setPaydayPromptSnoozed] = useState(false);
  const [showMobilePaydayPrompt, setShowMobilePaydayPrompt] = useState(false);
  const [nextPaydayDate, setNextPaydayDate] = useState('');
  const [nextPaydayAmount, setNextPaydayAmount] = useState('');
  const [nextPaydayWalletId, setNextPaydayWalletId] = useState('');
  const [savingNextPayday, setSavingNextPayday] = useState(false);
  const [paydayPromptError, setPaydayPromptError] = useState<string | null>(null);

  const sortedPaydayWallets = useMemo(() => {
    const score = (w: WalletModel) =>
      (w.type === 'Bank' ? 4 : 0) + (w.isMain ? 2 : 0) + (w.type === 'Cash' ? 1 : 0);
    return [...wallets]
      .filter((w) => w.type !== 'Investment' && !isCreditLiabilityWallet(w))
      .sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name));
  }, [wallets]);

  const latestPayroll = useMemo(() => {
    if (!payrolls || payrolls.length === 0) return null;
    return [...payrolls].sort(
      (a, b) => new Date(b.scheduledFor).getTime() - new Date(a.scheduledFor).getTime()
    )[0];
  }, [payrolls]);

  const hasFuturePayroll = useMemo(() => hasExplicitFuturePayroll(payrolls || []), [payrolls]);

  const needsNextPaydayPrompt = Boolean(
    !hasFuturePayroll &&
      !paydayPromptSnoozed &&
      onCreatePayroll &&
      ((payrolls && payrolls.length > 0) ||
        (onboardingCompleted && Number(defaultSalary || kpis?.salary || 0) > 0))
  );

  // Suggest next month's planned payday anchored to user's preferred payday day (e.g., 25th)
  useEffect(() => {
    if (!needsNextPaydayPrompt) {
      setShowMobilePaydayPrompt(false);
      return;
    }
    const todayStr = new Date().toISOString().slice(0, 10);
    const anchor = latestPayroll?.scheduledFor || new Date().toISOString();
    let suggested = computeNextPayrollDate(anchor, preferredPaydayDay ?? null);
    let guard = 0;
    while (suggested <= todayStr && guard < 12) {
      suggested = computeNextPayrollDate(`${suggested}T12:00:00.000Z`, preferredPaydayDay ?? null);
      guard += 1;
    }
    setNextPaydayDate((prev) => prev || suggested);

    const suggestedAmt = Number(latestPayroll?.amount || defaultSalary || kpis?.salary || 0);
    if (suggestedAmt > 0) {
      setNextPaydayAmount((prev) => prev || String(Math.round(suggestedAmt)));
    }
    const suggestedWallet =
      latestPayroll?.walletId || sortedPaydayWallets[0]?.id || '';
    if (suggestedWallet) {
      setNextPaydayWalletId((prev) => prev || suggestedWallet);
    }
  }, [
    needsNextPaydayPrompt,
    latestPayroll?.scheduledFor,
    latestPayroll?.amount,
    latestPayroll?.walletId,
    preferredPaydayDay,
    defaultSalary,
    kpis?.salary,
    sortedPaydayWallets,
  ]);

  const handleSaveNextPayday = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onCreatePayroll) return;
    const parsedAmt = Number(nextPaydayAmount);
    if (!nextPaydayDate) {
      setPaydayPromptError('Pick your next payday date.');
      return;
    }
    if (!Number.isFinite(parsedAmt) || parsedAmt <= 0) {
      setPaydayPromptError('Enter a valid expected salary amount.');
      return;
    }
    setSavingNextPayday(true);
    setPaydayPromptError(null);
    try {
      await onCreatePayroll(nextPaydayDate, parsedAmt, nextPaydayWalletId || null);
      await Promise.resolve(onDataChange?.());
      setShowMobilePaydayPrompt(false);
      setNextPaydayDate('');
      triggerReaction(
        'jumping',
        `Locked in! Next payday scheduled for ${nextPaydayDate}.`,
        3600
      );
    } catch (err: any) {
      setPaydayPromptError(err?.message || 'Could not schedule next payday.');
    } finally {
      setSavingNextPayday(false);
    }
  };

  // Hide completely on the AI Chat page
  if (activeTab === 'chat') {
    return null;
  }

  const handleLaunchPrompt = (prompt: string) => {
    const promptId = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    try {
      sessionStorage.setItem(
        'truespend_pending_chat_prompt',
        JSON.stringify({ id: promptId, prompt, ts: Date.now() }),
      );
    } catch {
      // ignore storage errors
    }
    setIsMenuOpen(false);
    setSpeechBubble(null);
    setActiveSignalFact(null);
    onOpenChat();
    window.setTimeout(() => {
      window.dispatchEvent(
        new CustomEvent('truespend:sendChatPrompt', { detail: { id: promptId, prompt } }),
      );
    }, 100);
  };

  // Minimized Dock Pill
  const shouldRenderCompactDock =
    mode === 'minimized' || (!isMenuOpen && (!isDesktopViewport || activeTab === 'settings'));

  if (shouldRenderCompactDock && !showMobilePaydayPrompt) {
    return (
      <div className="fixed bottom-[4.75rem] right-3 md:bottom-4 md:right-5 z-40 flex items-center gap-1.5">
        {needsNextPaydayPrompt && (
          <button
            type="button"
            data-testid="spex-compact-payday-trigger"
            onClick={() => {
              setShowMobilePaydayPrompt(true);
              if (mode === 'minimized') updateMode('perched');
            }}
            className="inline-flex items-center gap-1.5 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white px-3 py-1.5 text-[11px] font-semibold shadow-lg transition-transform hover:scale-105 cursor-pointer"
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>Plan Next Payday</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            updateMode('perched');
            setIsMenuOpen(true);
            if (facts.length > 0 && !menuSignalFact) {
              triggerRandomSignal(false);
            }
          }}
          className="inline-flex items-center gap-1.5 rounded-full bg-white/95 dark:bg-gray-900/95 border border-gray-200 dark:border-gray-700 px-2.5 py-1.5 shadow-lg backdrop-blur-md hover:scale-105 transition-all group cursor-pointer"
          title={pulse.headline}
          aria-label="Open Spex AI companion"
        >
          <div className="relative">
            <SpexSprite state="idle" className="w-6 h-6" />
            {(pulse.tone !== 'positive' || needsNextPaydayPrompt) && (
              <span
                className={`absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full ring-2 ring-white dark:ring-gray-900 ${
                  needsNextPaydayPrompt ? 'bg-indigo-500' : pulse.tone === 'alert' ? 'bg-rose-500' : 'bg-amber-500'
                }`}
              />
            )}
          </div>
          <span className="text-[11px] font-bold text-gray-800 dark:text-gray-200 pr-0.5">
            Spex AI
          </span>
        </button>
      </div>
    );
  }

  const QUICK_ACTIONS: { id: SpexAnimationState; label: string; msg: string }[] = [
    { id: 'waving', label: 'Brief', msg: pulse.headline },
    { id: 'jumping', label: 'Pulse', msg: pulse.subtext },
    { id: 'running', label: 'Scan', msg: 'Computing 360° portfolio & budget telemetry, sir.' },
    { id: 'review', label: 'Audit', msg: 'Inspecting variable bills & wallet taxonomy, sir…' },
    { id: 'waiting', label: 'Standby', msg: 'Standing by for your directive, sir. Click Ask Spex.' },
    { id: 'look', label: '16° Gaze', msg: 'Optical tracking online across all 16 angles, sir.' },
  ];

  const displayedSignal = activeSignalFact || menuSignalFact;
  const activeFactAccent = activeSignalFact ? FACT_ACCENT_STYLES[activeSignalFact.type] : null;
  const ActiveFactIcon = activeSignalFact ? FACT_ICON_MAP[activeSignalFact.icon] ?? Activity : Activity;
  const menuFactAccent = menuSignalFact ? FACT_ACCENT_STYLES[menuSignalFact.type] : null;
  const MenuFactIcon = menuSignalFact ? FACT_ICON_MAP[menuSignalFact.icon] ?? Activity : Activity;

  return (
    <div
      className="fixed bottom-20 md:bottom-4 z-40 select-none transition-[left] duration-200"
      style={{
        left: mode === 'roaming' ? `${Math.max(roamMinVw, roamX)}vw` : `${sidebarSideOffsetPx}px`,
      }}
    >
      {/* Interactive AI Pulse + Financial Signal Card + Controls Popover */}
      {isMenuOpen && (
        <div className="mb-2 w-80 max-w-[calc(100vw-2rem)] rounded-2xl bg-white/98 dark:bg-gray-900/98 border border-gray-200 dark:border-gray-700 shadow-2xl p-3.5 backdrop-blur-md animate-in fade-in slide-in-from-bottom-2 duration-150">
          <div className="flex items-center justify-between pb-2 mb-2.5 border-b border-gray-100 dark:border-gray-800">
            <div className="flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              <span className="text-xs font-bold text-gray-900 dark:text-white">
                Spex AI &amp; Financial Signals
              </span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  const next = !voiceSettings.spexSpeakFacts;
                  updateVoiceSettings({ spexSpeakFacts: next });
                  if (!next) stopFactSpeech();
                }}
                className={`p-1 rounded-lg transition-colors cursor-pointer ${
                  voiceSettings.spexSpeakFacts
                    ? 'text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50'
                    : 'text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800'
                }`}
                title={
                  voiceSettings.spexSpeakFacts
                    ? 'Floating fact narration On (click to mute)'
                    : 'Floating fact narration Muted (click to enable)'
                }
                aria-label={
                  voiceSettings.spexSpeakFacts
                    ? 'Mute floating fact narration'
                    : 'Enable floating fact narration'
                }
              >
                {voiceSettings.spexSpeakFacts ? (
                  <Volume2 className="w-3.5 h-3.5" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsMenuOpen(false);
                  updateMode('minimized');
                }}
                className="p-1 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer"
                title="Minimize companion"
              >
                <Minimize2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setIsMenuOpen(false)}
                className="p-1 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer"
                title="Close panel"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Live Financial Pulse Hint Card */}
          <div
            className={`rounded-xl border p-2.5 mb-2 ${
              pulse.tone === 'alert'
                ? 'border-rose-200 bg-rose-50/70 dark:border-rose-900/60 dark:bg-rose-950/30'
                : pulse.tone === 'warning'
                ? 'border-amber-200 bg-amber-50/70 dark:border-amber-900/60 dark:bg-amber-950/30'
                : 'border-indigo-200/70 bg-indigo-50/50 dark:border-indigo-900/50 dark:bg-indigo-950/25'
            }`}
          >
            <div className="flex items-start gap-2">
              {pulse.tone !== 'positive' ? (
                <AlertTriangle
                  className={`h-4 w-4 shrink-0 mt-0.5 ${
                    pulse.tone === 'alert' ? 'text-rose-500' : 'text-amber-500'
                  }`}
                />
              ) : (
                <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-emerald-500" />
              )}
              <div className="min-w-0">
                <p className="text-xs font-semibold text-gray-900 dark:text-white leading-snug">
                  {pulse.headline}
                </p>
                <p className="text-[11px] text-gray-600 dark:text-gray-300 mt-0.5 leading-snug">
                  {pulse.subtext}
                </p>
              </div>
            </div>
          </div>

          {/* Random Financial Facts Signal Card */}
          {menuSignalFact && menuFactAccent && (
            <div className={`rounded-xl border p-2.5 mb-2.5 ${menuFactAccent.bubble}`}>
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold ${menuFactAccent.badge}`}>
                  <MenuFactIcon className="h-3 w-3" />
                  {menuFactAccent.label}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (speakingFactId === menuSignalFact.id) {
                        stopFactSpeech();
                      } else {
                        speakFact(menuSignalFact, false);
                      }
                    }}
                    className={`inline-flex items-center gap-1 text-[10px] font-semibold cursor-pointer ${
                      speakingFactId === menuSignalFact.id
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-indigo-600 dark:text-indigo-400 hover:underline'
                    }`}
                    title={speakingFactId === menuSignalFact.id ? 'Stop reading fact' : 'Read fact aloud'}
                  >
                    {speakingFactId === menuSignalFact.id ? (
                      <>
                        <Square className="h-2.5 w-2.5 fill-current" />
                        Stop
                      </>
                    ) : (
                      <>
                        <Volume2 className="h-3 w-3" />
                        Speak
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => triggerRandomSignal(false)}
                    className="inline-flex items-center gap-1 text-[10px] font-semibold text-gray-600 dark:text-gray-300 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer"
                    title="Show another random signal"
                  >
                    <Shuffle className="h-3 w-3" />
                    Shuffle ({facts.length})
                  </button>
                </div>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-xs font-semibold text-gray-900 dark:text-white leading-snug">
                  {menuSignalFact.title}
                </p>
                <span className={`text-xs font-bold font-mono tabular-nums shrink-0 ${menuFactAccent.value}`}>
                  {maskSensitiveAmounts(menuSignalFact.value, isPrivacyMode)}
                </span>
              </div>
              <p className="text-[11px] text-gray-600 dark:text-gray-300 mt-1 leading-snug">
                {maskSensitiveAmounts(menuSignalFact.message, isPrivacyMode)}
              </p>
              <div className="mt-1.5 flex justify-end">
                <button
                  type="button"
                  onClick={() =>
                    handleLaunchPrompt(
                      `Analyze this financial signal and recommend action: ${menuSignalFact.title} (${menuSignalFact.value}) — ${menuSignalFact.message}`,
                    )
                  }
                  className="inline-flex items-center gap-1 text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                >
                  Ask Spex about this signal <ArrowRight className="h-2.5 w-2.5" />
                </button>
              </div>
            </div>
          )}

          {/* Quick AI Prompts */}
          <div className="grid grid-cols-2 gap-1.5 mb-2.5">
            <button
              type="button"
              onClick={() =>
                handleLaunchPrompt('Run a complete financial health audit and cash flow checkup')
              }
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/80 px-2.5 py-1.5 text-[11px] font-medium text-gray-800 dark:text-gray-200 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 hover:border-indigo-300 transition-colors cursor-pointer"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <span>Audit Health</span>
            </button>
            <button
              type="button"
              onClick={() =>
                handleLaunchPrompt(
                  'What can I safely spend today, and what is my daily allowance breakdown?',
                )
              }
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/80 px-2.5 py-1.5 text-[11px] font-medium text-gray-800 dark:text-gray-200 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 hover:border-indigo-300 transition-colors cursor-pointer"
            >
              <TrendingUp className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <span>Allowance</span>
            </button>
          </div>

          {/* Live Status Readout */}
          <div className="flex items-center justify-between px-2.5 py-1.5 rounded-xl bg-gray-50 dark:bg-gray-800/70 border border-gray-200/70 dark:border-gray-700/70 mb-2 text-[10px]">
            <span className="font-semibold text-gray-700 dark:text-gray-300">
              State:{' '}
              <strong className="text-indigo-600 dark:text-indigo-400">
                {SPEX_ANIMATION_STATES[animState].shortLabel}
              </strong>
            </span>
            <span className="font-mono text-gray-500 dark:text-gray-400 flex items-center gap-1">
              <Compass className="w-3 h-3 text-indigo-500" />
              {lookSpec ? `${lookSpec.compass} (${lookSpec.angleDeg}°)` : '16° Gaze'}
            </span>
          </div>

          {/* Quick Animation Triggers */}
          <div className="grid grid-cols-3 gap-1.5 mb-2.5">
            {QUICK_ACTIONS.map((act) => (
              <button
                key={act.id}
                type="button"
                onClick={() => triggerReaction(act.id, act.msg, 3200)}
                className={`py-1 px-2 rounded-lg text-[11px] font-semibold border transition-all cursor-pointer ${
                  animState === act.id
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-gray-50 dark:bg-gray-800 text-gray-700 dark:text-gray-200 border-gray-200 dark:border-gray-700 hover:border-indigo-300 dark:hover:border-indigo-600'
                }`}
              >
                {act.label}
              </button>
            ))}
          </div>

          {/* Patrol Flight Toggle + Open AI Chat */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                if (mode === 'roaming') {
                  updateMode('perched');
                  setAnimState('idle');
                } else {
                  updateMode('roaming');
                  setAnimState('running-right');
                }
              }}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                mode === 'roaming'
                  ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800'
                  : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 border-gray-200 dark:border-gray-700 hover:bg-gray-200/70'
              }`}
            >
              {mode === 'roaming' ? (
                <>
                  <Pause className="w-3.5 h-3.5" /> Stop Patrol
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" /> Patrol
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setIsMenuOpen(false);
                onOpenChat();
              }}
              className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              Ask Spex
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        </div>
      )}

      {/* Interactive Next-Payday Prompt Card (asks whenever next month's payday isn't scheduled yet, stops once saved) */}
      {needsNextPaydayPrompt && !isMenuOpen && (
        <form
          onSubmit={handleSaveNextPayday}
          data-testid="spex-next-payday-prompt"
          className="mb-1.5 w-[290px] sm:w-[310px] max-w-[calc(100vw-2rem)] rounded-2xl rounded-bl-xs border border-indigo-200/90 dark:border-indigo-800/80 bg-white/98 dark:bg-gray-900/98 p-3.5 shadow-2xl backdrop-blur-md animate-in fade-in slide-in-from-bottom-1 duration-200 space-y-2.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-100 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-400">
                <Calendar className="h-4 w-4" />
              </div>
              <div>
                <p className="text-xs font-bold text-gray-900 dark:text-white leading-tight">
                  When is your next payday?
                </p>
                <p className="text-[10px] text-gray-500 dark:text-gray-400 leading-tight mt-0.5">
                  Next month isn&apos;t set yet — lock it in and I won&apos;t ask again.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setPaydayPromptSnoozed(true);
                setShowMobilePaydayPrompt(false);
              }}
              aria-label="Ask later"
              title="Ask later"
              className="p-1 rounded-md text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] font-semibold text-gray-600 dark:text-gray-400 mb-0.5">
                Next Payday Date
              </label>
              <input
                data-testid="spex-payday-date"
                type="date"
                required
                value={nextPaydayDate}
                onChange={(e) => setNextPaydayDate(e.target.value)}
                className="w-full rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 px-2 py-1.5 text-[11px] font-mono text-gray-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-gray-600 dark:text-gray-400 mb-0.5">
                Expected (MAD)
              </label>
              <input
                data-testid="spex-payday-amount"
                type="number"
                required
                min="1"
                step="0.01"
                value={nextPaydayAmount}
                onChange={(e) => setNextPaydayAmount(e.target.value)}
                placeholder="e.g. 10000"
                className="w-full rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 px-2 py-1.5 text-[11px] font-mono tabular-nums text-gray-900 dark:text-white"
              />
            </div>
          </div>

          {sortedPaydayWallets.length > 0 && (
            <div>
              <label className="block text-[10px] font-semibold text-gray-600 dark:text-gray-400 mb-0.5">
                Deposit Account
              </label>
              <select
                data-testid="spex-payday-wallet"
                value={nextPaydayWalletId}
                onChange={(e) => setNextPaydayWalletId(e.target.value)}
                className="w-full rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 px-2 py-1.5 text-[11px] text-gray-900 dark:text-white"
              >
                {sortedPaydayWallets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} ({w.type})
                  </option>
                ))}
              </select>
            </div>
          )}

          {paydayPromptError && (
            <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
              {paydayPromptError}
            </p>
          )}

          <div className="flex items-center gap-1.5 pt-0.5">
            <button
              type="button"
              onClick={() => {
                setPaydayPromptSnoozed(true);
                setShowMobilePaydayPrompt(false);
              }}
              className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer"
            >
              Later
            </button>
            <button
              type="submit"
              data-testid="spex-payday-submit"
              disabled={savingNextPayday}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white px-3 py-1.5 text-[11px] font-semibold shadow-xs cursor-pointer"
            >
              <Calendar className="h-3.5 w-3.5" />
              {savingNextPayday ? 'Scheduling…' : 'Plan Payday'}
            </button>
          </div>
        </form>
      )}

      {/* Rich Floating Financial Signal Bubble (randomly surfaced periodically from financialFacts) */}
      {activeSignalFact && activeFactAccent && !isMenuOpen && !needsNextPaydayPrompt && (
        <div
          onMouseEnter={() => setIsBubbleHovered(true)}
          onMouseLeave={() => setIsBubbleHovered(false)}
          className={`mb-1.5 w-[290px] sm:w-[310px] max-w-[calc(100vw-2rem)] rounded-2xl rounded-bl-xs border p-3 shadow-xl backdrop-blur-md animate-in fade-in slide-in-from-bottom-1 duration-200 ${activeFactAccent.bubble}`}
        >
          <div className="flex items-center justify-between gap-2 mb-1">
            <span
              className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold ${activeFactAccent.badge}`}
            >
              <ActiveFactIcon className="h-3 w-3" />
              {activeFactAccent.label}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (speakingFactId === activeSignalFact.id) {
                    stopFactSpeech();
                  } else {
                    speakFact(activeSignalFact, false);
                  }
                }}
                title={
                  speakingFactId === activeSignalFact.id
                    ? 'Stop reading fact'
                    : 'Read fact aloud'
                }
                aria-label={
                  speakingFactId === activeSignalFact.id
                    ? 'Stop reading fact'
                    : 'Read fact aloud'
                }
                className={`p-1 rounded-md transition-colors cursor-pointer ${
                  speakingFactId === activeSignalFact.id
                    ? 'text-indigo-600 dark:text-indigo-400 bg-indigo-500/10'
                    : 'text-gray-500 hover:text-indigo-600 dark:text-gray-400 dark:hover:text-indigo-400 hover:bg-black/5 dark:hover:bg-white/10'
                }`}
              >
                {speakingFactId === activeSignalFact.id ? (
                  <Square className="h-3 w-3 fill-current" />
                ) : (
                  <Volume2 className="h-3 w-3" />
                )}
              </button>
              {facts.length > 1 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    triggerRandomSignal(true);
                  }}
                  title="Next random signal"
                  aria-label="Next random signal"
                  className="p-1 rounded-md text-gray-500 hover:text-indigo-600 dark:text-gray-400 dark:hover:text-indigo-400 hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <Shuffle className="h-3 w-3" />
                </button>
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  stopFactSpeech();
                  setActiveSignalFact(null);
                }}
                aria-label="Dismiss signal"
                className="p-1 rounded-md text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          </div>

          <div
            onClick={() => setIsMenuOpen(true)}
            className="cursor-pointer space-y-1"
          >
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-xs font-bold text-gray-900 dark:text-white leading-tight">
                {activeSignalFact.title}
              </p>
              <span
                className={`text-xs font-extrabold font-mono tabular-nums shrink-0 ${activeFactAccent.value}`}
              >
                {maskSensitiveAmounts(activeSignalFact.value, isPrivacyMode)}
              </span>
            </div>
            <p className="text-[11px] text-gray-700 dark:text-gray-300 leading-snug">
              {maskSensitiveAmounts(activeSignalFact.message, isPrivacyMode)}
            </p>
          </div>

          <div className="mt-2 pt-1.5 border-t border-black/5 dark:border-white/10 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setIsMenuOpen(true)}
              className="text-[10px] font-medium text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200 cursor-pointer"
            >
              Open Companion
            </button>
            <button
              type="button"
              onClick={() =>
                handleLaunchPrompt(
                  `Explain this financial signal and suggest concrete actions: ${activeSignalFact.title} (${activeSignalFact.value}) — ${activeSignalFact.message}`,
                )
              }
              className="inline-flex items-center gap-1 text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              Ask Spex <ArrowRight className="h-2.5 w-2.5" />
            </button>
          </div>
        </div>
      )}

      {/* Floating Speech Hint Bubble (pulse alerts, tab navigation, toast feedback) */}
      {speechBubble && !activeSignalFact && !isMenuOpen && !needsNextPaydayPrompt && (
        <div
          className={`mb-1.5 max-w-[260px] rounded-2xl rounded-bl-xs border px-3 py-2 text-[11px] font-medium shadow-lg backdrop-blur-md animate-in fade-in slide-in-from-bottom-1 duration-150 flex items-start gap-2 ${
            pulse.tone === 'alert'
              ? 'bg-rose-50/95 dark:bg-rose-950/95 border-rose-300 dark:border-rose-800 text-rose-900 dark:text-rose-100'
              : pulse.tone === 'warning'
              ? 'bg-amber-50/95 dark:bg-amber-950/95 border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-100'
              : 'bg-white/95 dark:bg-gray-900/95 border-indigo-200/90 dark:border-indigo-800/80 text-gray-800 dark:text-gray-100'
          }`}
        >
          <p
            onClick={() => setIsMenuOpen(true)}
            className="leading-snug flex-1 cursor-pointer"
          >
            {speechBubble}
          </p>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setSpeechBubble(null);
            }}
            aria-label="Dismiss hint"
            className="p-0.5 rounded text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 shrink-0 cursor-pointer"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* SPEX Interactive Sprite Body */}
      <div className="relative flex items-center group">
        <button
          type="button"
          onClick={() => {
            setIsMenuOpen((prev) => !prev);
            if (!isMenuOpen && mode !== 'roaming') {
              if (displayedSignal) {
                setMenuSignalFact(displayedSignal);
              }
              triggerReaction(pulse.state, undefined, 2600);
            }
          }}
          onMouseEnter={() => {
            if (mode === 'perched' && animState === 'idle' && !isMenuOpen && !activeSignalFact) {
              if (facts.length > 0) {
                triggerRandomSignal(true);
              } else {
                triggerReaction('waving', pulse.headline, 2400);
              }
            }
          }}
          data-testid="spex-floating-trigger"
          aria-label="Open SPEX Companion"
          className="relative w-16 h-16 sm:w-20 sm:h-20 flex items-center justify-center focus:outline-none transition-transform duration-200 hover:scale-105 active:scale-95 cursor-pointer"
          title={
            displayedSignal
              ? `${displayedSignal.title}: ${maskSensitiveAmounts(displayedSignal.value, isPrivacyMode)}`
              : `${pulse.headline} — Click to open Spex AI controls`
          }
        >
          <SpexSprite
            state={animState}
            lookAtCursor={mode === 'perched'}
            onSectorChange={setLookSpec}
            className="w-full h-full"
          />
          {pulse.tone !== 'positive' && !isMenuOpen && (
            <span
              className={`absolute top-1.5 right-1.5 h-2.5 w-2.5 rounded-full ring-2 ring-white dark:ring-gray-900 ${
                pulse.tone === 'alert' ? 'bg-rose-500' : 'bg-amber-500'
              }`}
            />
          )}
        </button>
      </div>
    </div>
  );
};

export default SpexCompanionPet;
