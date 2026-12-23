export type OverviewSectionId =
  | 'hero_cockpit'
  | 'command_center'
  | 'kpi_and_game'
  | 'health_and_categories'
  | 'wealth_and_trajectory'
  | 'operational_radar'
  | 'activity_and_wealth'
  | 'goals_and_signals';

export type CommandCenterCardId = 'wallet_runway' | 'top_merchants' | 'quick_templates';

export interface OverviewSectionMeta {
  id: OverviewSectionId;
  title: string;
  description: string;
  /** Core cockpit remains visible by default, though user can still move it anywhere. */
  allowHide: boolean;
}

export const OVERVIEW_SECTIONS_META: readonly OverviewSectionMeta[] = [
  {
    id: 'hero_cockpit',
    title: 'Safe to Spend & Daily Burn Cockpit',
    description: 'Primary liquidity card, Safe-to-Spend waterfall, net worth, and daily living burn chart.',
    allowHide: false,
  },
  {
    id: 'command_center',
    title: 'Financial Action Center & Spotlights',
    description: 'Prioritized next steps, 30-day wallet runway, top merchants, and 1-click quick templates.',
    allowHide: true,
  },
  {
    id: 'kpi_and_game',
    title: 'Executive KPI Matrix & Financial Data Game',
    description: '12-KPI telemetry grid, mastery streaks, challenges, and behavioral charts.',
    allowHide: true,
  },
  {
    id: 'health_and_categories',
    title: 'Category Burn & Financial Health',
    description: 'Category pressure bars, forecast scenarios, and composite health score.',
    allowHide: true,
  },
  {
    id: 'wealth_and_trajectory',
    title: 'Wealth Architecture & Multi-Cycle Cashflow',
    description: '4-Pillar allocation breakdown and historical multi-cycle savings trajectory.',
    allowHide: true,
  },
  {
    id: 'operational_radar',
    title: 'Operational Radar & Review Inbox',
    description: 'Upcoming commitments, review queue items, integrity audit, and external wealth.',
    allowHide: true,
  },
  {
    id: 'activity_and_wealth',
    title: 'Recent Activity, Receivables & Investments',
    description: 'Latest transactions feed, pending receivables, recurring bills, and live equities.',
    allowHide: true,
  },
  {
    id: 'goals_and_signals',
    title: 'Savings Goals & Financial Signals',
    description: 'Active savings milestones and rotating financial intelligence signals.',
    allowHide: true,
  },
] as const;

export const DEFAULT_OVERVIEW_SECTION_ORDER: readonly OverviewSectionId[] =
  OVERVIEW_SECTIONS_META.map((s) => s.id);

export const DEFAULT_COMMAND_CENTER_CARD_ORDER: readonly CommandCenterCardId[] = [
  'wallet_runway',
  'top_merchants',
  'quick_templates',
];

export interface OverviewLayoutConfig {
  version: 1;
  order: OverviewSectionId[];
  hidden: OverviewSectionId[];
  commandCenterCards: CommandCenterCardId[];
}

const VALID_SECTION_SET = new Set<string>(DEFAULT_OVERVIEW_SECTION_ORDER);
const HIDEABLE_SECTION_SET = new Set<string>(
  OVERVIEW_SECTIONS_META.filter((s) => s.allowHide).map((s) => s.id),
);
const VALID_CC_CARD_SET = new Set<string>(DEFAULT_COMMAND_CENTER_CARD_ORDER);

export function createDefaultOverviewLayout(): OverviewLayoutConfig {
  return {
    version: 1,
    order: [...DEFAULT_OVERVIEW_SECTION_ORDER],
    hidden: [],
    commandCenterCards: [...DEFAULT_COMMAND_CENTER_CARD_ORDER],
  };
}

/**
 * Normalizes any persisted or partial layout config so unknown IDs are stripped,
 * duplicates are deduplicated, non-hideable sections stay visible, and any newly
 * added app sections are appended cleanly in default order.
 */
export function normalizeOverviewLayout(raw: unknown): OverviewLayoutConfig {
  const defaults = createDefaultOverviewLayout();
  if (!raw || typeof raw !== 'object') {
    return defaults;
  }

  const candidate = raw as Partial<OverviewLayoutConfig>;

  // 1. Order
  const orderSeen = new Set<OverviewSectionId>();
  const normalizedOrder: OverviewSectionId[] = [];
  if (Array.isArray(candidate.order)) {
    for (const id of candidate.order) {
      if (typeof id === 'string' && VALID_SECTION_SET.has(id) && !orderSeen.has(id as OverviewSectionId)) {
        orderSeen.add(id as OverviewSectionId);
        normalizedOrder.push(id as OverviewSectionId);
      }
    }
  }
  for (const defId of DEFAULT_OVERVIEW_SECTION_ORDER) {
    if (!orderSeen.has(defId)) {
      orderSeen.add(defId);
      normalizedOrder.push(defId);
    }
  }

  // 2. Hidden
  const hiddenSeen = new Set<OverviewSectionId>();
  const normalizedHidden: OverviewSectionId[] = [];
  if (Array.isArray(candidate.hidden)) {
    for (const id of candidate.hidden) {
      if (
        typeof id === 'string' &&
        HIDEABLE_SECTION_SET.has(id) &&
        !hiddenSeen.has(id as OverviewSectionId)
      ) {
        hiddenSeen.add(id as OverviewSectionId);
        normalizedHidden.push(id as OverviewSectionId);
      }
    }
  }

  // 3. Command center 3-card spotlight order
  const ccSeen = new Set<CommandCenterCardId>();
  const normalizedCc: CommandCenterCardId[] = [];
  if (Array.isArray(candidate.commandCenterCards)) {
    for (const id of candidate.commandCenterCards) {
      if (typeof id === 'string' && VALID_CC_CARD_SET.has(id) && !ccSeen.has(id as CommandCenterCardId)) {
        ccSeen.add(id as CommandCenterCardId);
        normalizedCc.push(id as CommandCenterCardId);
      }
    }
  }
  for (const defCard of DEFAULT_COMMAND_CENTER_CARD_ORDER) {
    if (!ccSeen.has(defCard)) {
      ccSeen.add(defCard);
      normalizedCc.push(defCard);
    }
  }

  return {
    version: 1,
    order: normalizedOrder,
    hidden: normalizedHidden,
    commandCenterCards: normalizedCc,
  };
}

/**
 * Reorders an Overview section from `fromId` to the position currently occupied by `toId`.
 */
export function reorderOverviewSections(
  layout: OverviewLayoutConfig,
  fromId: OverviewSectionId,
  toId: OverviewSectionId,
): OverviewLayoutConfig {
  if (fromId === toId) return layout;
  const fromIdx = layout.order.indexOf(fromId);
  const toIdx = layout.order.indexOf(toId);
  if (fromIdx === -1 || toIdx === -1) return layout;

  const nextOrder = [...layout.order];
  const [moved] = nextOrder.splice(fromIdx, 1);
  nextOrder.splice(toIdx, 0, moved);
  return {
    ...layout,
    order: nextOrder,
  };
}

/**
 * Moves a section up (`delta = -1`) or down (`delta = +1`) by one slot.
 */
export function moveOverviewSectionByStep(
  layout: OverviewLayoutConfig,
  id: OverviewSectionId,
  delta: -1 | 1,
): OverviewLayoutConfig {
  const idx = layout.order.indexOf(id);
  if (idx === -1) return layout;
  const targetIdx = idx + delta;
  if (targetIdx < 0 || targetIdx >= layout.order.length) return layout;

  const nextOrder = [...layout.order];
  const [moved] = nextOrder.splice(idx, 1);
  nextOrder.splice(targetIdx, 0, moved);
  return {
    ...layout,
    order: nextOrder,
  };
}

/**
 * Toggles visibility of a hideable section.
 */
export function toggleOverviewSectionVisibility(
  layout: OverviewLayoutConfig,
  id: OverviewSectionId,
): OverviewLayoutConfig {
  if (!HIDEABLE_SECTION_SET.has(id)) return layout;
  const isHidden = layout.hidden.includes(id);
  return {
    ...layout,
    hidden: isHidden ? layout.hidden.filter((h) => h !== id) : [...layout.hidden, id],
  };
}

/**
 * Reorders the 3 spotlight cards inside the 2.0 Command Center band.
 */
export function reorderCommandCenterCards(
  layout: OverviewLayoutConfig,
  fromId: CommandCenterCardId,
  toId: CommandCenterCardId,
): OverviewLayoutConfig {
  if (fromId === toId) return layout;
  const fromIdx = layout.commandCenterCards.indexOf(fromId);
  const toIdx = layout.commandCenterCards.indexOf(toId);
  if (fromIdx === -1 || toIdx === -1) return layout;

  const nextCards = [...layout.commandCenterCards];
  const [moved] = nextCards.splice(fromIdx, 1);
  nextCards.splice(toIdx, 0, moved);
  return {
    ...layout,
    commandCenterCards: nextCards,
  };
}

export function isOverviewLayoutCustomized(layout: OverviewLayoutConfig): boolean {
  if (layout.hidden.length > 0) return true;
  if (layout.order.some((id, i) => id !== DEFAULT_OVERVIEW_SECTION_ORDER[i])) return true;
  if (layout.commandCenterCards.some((id, i) => id !== DEFAULT_COMMAND_CENTER_CARD_ORDER[i])) {
    return true;
  }
  return false;
}

export function getOverviewSectionMeta(id: OverviewSectionId): OverviewSectionMeta {
  return (
    OVERVIEW_SECTIONS_META.find((m) => m.id === id) || {
      id,
      title: id,
      description: '',
      allowHide: true,
    }
  );
}
