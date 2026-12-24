/**
 * Pure domain engine for Selective Cross-Device SPEX Conversation Sync.
 *
 * Key product guarantees:
 * 1. Conversations are LOCAL-ONLY by default (`cloudSync !== true`).
 *    Local-only conversations are NEVER auto-uploaded, NEVER overwritten by cloud pulls,
 *    and NEVER deleted by remote tombstones.
 * 2. Only conversations explicitly opted into Cloud Sync (`cloudSync === true`) are uploaded
 *    and replicated across platforms (Web, PWA, Android APK).
 * 3. Removing a conversation from the cloud creates a server tombstone (`deletedAtMs`):
 *    - On the originating device, the user may keep a local copy (`cloudSync: false`) or delete it.
 *    - On other devices that previously received the cloud thread, the tombstone removes it
 *      from their cross-device list so it is no longer visible across platforms.
 * 4. Offline-first reconciliation merges messages deterministically by timestamp/role/content
 *    when the same cloud-synced thread receives edits on two devices before syncing.
 */

export type AiDataFocusScope =
  | 'all'
  | 'investments'
  | 'transactions'
  | 'wallets'
  | 'budgets'
  | 'debts_goals'
  | 'assets_radar'
  | 'forecast';

export type AiResponseDepth = 'deep_creative' | 'balanced' | 'concise';

export interface SpexSyncMessage {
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
  actions?: Array<{
    type: string;
    summary: string;
    parameters: Record<string, unknown>;
  }>;
  actionStatus?: 'approved' | 'rejected';
  suggestions?: string[];
  timestamp: number;
}

export interface SpexSyncConversation {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  focusScopes: AiDataFocusScope[];
  responseDepth: AiResponseDepth;
  pinned?: boolean;
  messages: SpexSyncMessage[];
  /** Explicit per-thread cloud visibility opt-in. Defaults to false (Local Only). */
  cloudSync?: boolean;
  /** Last confirmed server sync timestamp (ms). */
  cloudSyncedAt?: number;
  /** True when a cloud-synced thread has local edits waiting to be uploaded. */
  pendingCloudSync?: boolean;
  /** Owner user ID that synced this thread (prevents cross-account bleed on shared browsers). */
  cloudOwnerId?: string;
}

export interface CloudConversationRecord {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  focusScopes: AiDataFocusScope[];
  responseDepth: AiResponseDepth;
  pinned: boolean;
  messages: SpexSyncMessage[];
  syncedAt: number;
}

export interface CloudTombstoneRecord {
  id: string;
  deletedAt: number;
}

export interface ReconcileCloudSyncInput<TConv extends SpexSyncConversation> {
  localConversations: TConv[];
  cloudConversations: CloudConversationRecord[];
  cloudTombstones: CloudTombstoneRecord[];
  currentUserId?: string | null;
}

export interface ReconcileCloudSyncResult<TConv extends SpexSyncConversation> {
  conversations: TConv[];
  /** Cloud-synced local threads that have newer local edits needing upload. */
  conversationsToPush: TConv[];
  addedFromCloudCount: number;
  updatedFromCloudCount: number;
  removedByTombstoneCount: number;
}

export const SPEX_CONVERSATION_ID_REGEX = /^[A-Za-z0-9_-]{3,120}$/;
export const MAX_SYNC_MESSAGES_PER_THREAD = 250;
export const MAX_SYNC_TITLE_LENGTH = 200;
export const MAX_SYNC_MESSAGE_CONTENT_LENGTH = 60_000;
export const MAX_SYNC_INLINE_IMAGE_LENGTH = 30_000;

const VALID_FOCUS_SCOPES = new Set<AiDataFocusScope>([
  'all',
  'investments',
  'transactions',
  'wallets',
  'budgets',
  'debts_goals',
  'assets_radar',
  'forecast',
]);

const VALID_RESPONSE_DEPTHS = new Set<AiResponseDepth>([
  'deep_creative',
  'balanced',
  'concise',
]);

export function isValidSpexConversationId(id: unknown): id is string {
  return typeof id === 'string' && SPEX_CONVERSATION_ID_REGEX.test(id);
}

export function sanitizeFocusScopes(raw: unknown): AiDataFocusScope[] {
  if (!Array.isArray(raw)) return ['all'];
  const valid = raw.filter(
    (s): s is AiDataFocusScope => typeof s === 'string' && VALID_FOCUS_SCOPES.has(s as AiDataFocusScope)
  );
  return valid.length > 0 ? Array.from(new Set(valid)) : ['all'];
}

export function sanitizeResponseDepth(raw: unknown): AiResponseDepth {
  if (typeof raw === 'string' && VALID_RESPONSE_DEPTHS.has(raw as AiResponseDepth)) {
    return raw as AiResponseDepth;
  }
  return 'deep_creative';
}

/**
 * Strips heavy inline base64 images and transient UI-only simulation flags
 * so cloud payloads stay compact, encrypted, and safe.
 */
export function sanitizeMessagesForCloud(rawMessages: unknown): SpexSyncMessage[] {
  if (!Array.isArray(rawMessages)) return [];
  const trimmed = rawMessages.slice(-MAX_SYNC_MESSAGES_PER_THREAD);
  const out: SpexSyncMessage[] = [];

  for (const item of trimmed) {
    if (!item || typeof item !== 'object') continue;
    const m = item as Record<string, unknown>;
    const role = m.role === 'user' || m.role === 'assistant' || m.role === 'system' ? m.role : null;
    if (!role) continue;
    const rawContent = typeof m.content === 'string' ? m.content : '';
    const content =
      rawContent.length > MAX_SYNC_MESSAGE_CONTENT_LENGTH
        ? rawContent.slice(0, MAX_SYNC_MESSAGE_CONTENT_LENGTH)
        : rawContent;
    const timestamp =
      typeof m.timestamp === 'number' && Number.isFinite(m.timestamp) && m.timestamp > 0
        ? Math.floor(m.timestamp)
        : Date.now();

    const clean: SpexSyncMessage = {
      role,
      content,
      timestamp,
    };

    if (
      typeof m.imageUrl === 'string' &&
      m.imageUrl.length > 0 &&
      !(m.imageUrl.startsWith('data:') && m.imageUrl.length > MAX_SYNC_INLINE_IMAGE_LENGTH)
    ) {
      clean.imageUrl = m.imageUrl;
    }
    if (typeof m.modelUsed === 'string' && m.modelUsed.length <= 120) {
      clean.modelUsed = m.modelUsed;
    }
    if (typeof m.requestedModel === 'string' && m.requestedModel.length <= 120) {
      clean.requestedModel = m.requestedModel;
    }
    if (typeof m.responseTimeMs === 'number' && Number.isFinite(m.responseTimeMs) && m.responseTimeMs >= 0) {
      clean.responseTimeMs = Math.floor(m.responseTimeMs);
    }
    if (typeof m.quotaFallback === 'boolean') {
      clean.quotaFallback = m.quotaFallback;
    }
    if (typeof m.fallbackReason === 'string' && m.fallbackReason.length <= 300) {
      clean.fallbackReason = m.fallbackReason;
    }
    if (Array.isArray(m.focusScopesUsed)) {
      clean.focusScopesUsed = sanitizeFocusScopes(m.focusScopesUsed);
    }
    if (typeof m.responseDepthUsed === 'string') {
      clean.responseDepthUsed = sanitizeResponseDepth(m.responseDepthUsed);
    }
    if (Array.isArray(m.actions)) {
      clean.actions = m.actions
        .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === 'object'))
        .slice(0, 20)
        .map((a) => ({
          type: String(a.type || '').slice(0, 80),
          summary: String(a.summary || '').slice(0, 400),
          parameters:
            a.parameters && typeof a.parameters === 'object' && !Array.isArray(a.parameters)
              ? (a.parameters as Record<string, unknown>)
              : {},
        }));
    }
    if (m.actionStatus === 'approved' || m.actionStatus === 'rejected') {
      clean.actionStatus = m.actionStatus;
    }
    if (Array.isArray(m.suggestions)) {
      clean.suggestions = m.suggestions
        .filter((s): s is string => typeof s === 'string')
        .slice(0, 6)
        .map((s) => s.slice(0, 240));
    }

    out.push(clean);
  }

  return out;
}

export function sanitizeConversationForCloudUpload(conv: SpexSyncConversation): {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  focusScopes: AiDataFocusScope[];
  responseDepth: AiResponseDepth;
  pinned: boolean;
  messages: SpexSyncMessage[];
} {
  const now = Date.now();
  const createdAt =
    typeof conv.createdAt === 'number' && Number.isFinite(conv.createdAt) && conv.createdAt > 0
      ? Math.floor(conv.createdAt)
      : now;
  const updatedAt =
    typeof conv.updatedAt === 'number' && Number.isFinite(conv.updatedAt) && conv.updatedAt > 0
      ? Math.floor(conv.updatedAt)
      : createdAt;

  return {
    id: conv.id,
    title: String(conv.title || 'New Financial Thread').trim().slice(0, MAX_SYNC_TITLE_LENGTH) || 'New Financial Thread',
    createdAt,
    updatedAt,
    focusScopes: sanitizeFocusScopes(conv.focusScopes),
    responseDepth: sanitizeResponseDepth(conv.responseDepth),
    pinned: Boolean(conv.pinned),
    messages: sanitizeMessagesForCloud(conv.messages),
  };
}

function buildMessageFingerprint(msg: SpexSyncMessage): string {
  const normalizedContent = msg.content.trim().slice(0, 240);
  // Bucket timestamp into a 2-second interval for resilient deduplication while keeping ordering intact
  const tsBucket = Math.floor((msg.timestamp || 0) / 2000);
  return `${msg.role}|${tsBucket}|${normalizedContent}`;
}

/**
 * Deterministically merges two message timelines for the same cloud-synced conversation.
 * If one side is a strict prefix/superset (the 99% case), returns the newer timeline directly.
 * If both devices added messages offline, merges unique messages sorted by timestamp.
 */
export function mergeSyncedMessages(
  localMessages: SpexSyncMessage[],
  remoteMessages: SpexSyncMessage[],
  remoteIsNewer: boolean
): SpexSyncMessage[] {
  if (localMessages.length === 0) return remoteMessages;
  if (remoteMessages.length === 0) return localMessages;

  // Prefer the newer side when one side has all non-system messages of the other
  const localKeys = new Set(localMessages.map(buildMessageFingerprint));
  const remoteKeys = new Set(remoteMessages.map(buildMessageFingerprint));

  const remoteContainsAllLocal = localMessages.every((m) => remoteKeys.has(buildMessageFingerprint(m)));
  if (remoteContainsAllLocal && (remoteIsNewer || remoteMessages.length >= localMessages.length)) {
    return remoteMessages;
  }

  const localContainsAllRemote = remoteMessages.every((m) => localKeys.has(buildMessageFingerprint(m)));
  if (localContainsAllRemote && (!remoteIsNewer || localMessages.length >= remoteMessages.length)) {
    return localMessages;
  }

  // True concurrent offline edit: union messages preserving primary side metadata on key match
  const mergedMap = new Map<string, { msg: SpexSyncMessage; order: number }>();
  const primary = remoteIsNewer ? remoteMessages : localMessages;
  const secondary = remoteIsNewer ? localMessages : remoteMessages;

  let seq = 0;
  for (const m of primary) {
    const key = buildMessageFingerprint(m);
    if (!mergedMap.has(key)) {
      mergedMap.set(key, { msg: m, order: seq++ });
    }
  }
  for (const m of secondary) {
    const key = buildMessageFingerprint(m);
    if (!mergedMap.has(key)) {
      mergedMap.set(key, { msg: m, order: seq++ });
    }
  }

  return Array.from(mergedMap.values())
    .sort((a, b) => {
      const tsDiff = (a.msg.timestamp || 0) - (b.msg.timestamp || 0);
      if (tsDiff !== 0) return tsDiff;
      return a.order - b.order;
    })
    .map((entry) => entry.msg)
    .slice(-MAX_SYNC_MESSAGES_PER_THREAD);
}

/**
 * Reconciles local conversations with cloud-synced records and tombstones
 * strictly respecting per-conversation selective opt-in (`cloudSync === true`).
 */
export function reconcileSelectiveCloudSync<TConv extends SpexSyncConversation>(
  input: ReconcileCloudSyncInput<TConv>
): ReconcileCloudSyncResult<TConv> {
  const { localConversations, cloudConversations, cloudTombstones, currentUserId } = input;
  const ownerId = currentUserId || undefined;

  const cloudById = new Map<string, CloudConversationRecord>();
  for (const rec of cloudConversations) {
    cloudById.set(rec.id, rec);
  }

  const tombstoneById = new Map<string, number>();
  for (const tomb of cloudTombstones) {
    tombstoneById.set(tomb.id, tomb.deletedAt);
  }

  const nextList: TConv[] = [];
  const conversationsToPush: TConv[] = [];
  const seenIds = new Set<string>();

  let addedFromCloudCount = 0;
  let updatedFromCloudCount = 0;
  let removedByTombstoneCount = 0;

  for (const local of localConversations) {
    seenIds.add(local.id);

    // 1. Local-only conversation: NEVER auto-sync, NEVER overwrite, NEVER remove by tombstone.
    //    Exception: if the exact same ID exists as an active cloud record AND belongs to this user
    //    (e.g. another device re-enabled cloud sync for a previously local thread), keep it local
    //    on this device unless it was already opted in here — user explicitly owns per-thread choice.
    if (!local.cloudSync) {
      nextList.push(local);
      continue;
    }

    // If a cloud-synced thread belongs to a DIFFERENT logged-in user on this shared browser,
    // do not mix it with the current user's cloud state.
    if (ownerId && local.cloudOwnerId && local.cloudOwnerId !== ownerId) {
      continue;
    }

    const remote = cloudById.get(local.id);
    const deletedAt = tombstoneById.get(local.id);

    // 2. Cloud record exists — reconcile versions
    if (remote) {
      const localHasPendingEdits = Boolean(local.pendingCloudSync) || local.updatedAt > remote.updatedAt;
      const remoteIsNewer = remote.updatedAt > local.updatedAt;
      const remoteDiffers =
        remote.updatedAt !== local.updatedAt ||
        remote.title !== local.title ||
        Boolean(remote.pinned) !== Boolean(local.pinned) ||
        remote.messages.length !== local.messages.length;

      if (remoteIsNewer) {
        const mergedMessages = local.pendingCloudSync
          ? mergeSyncedMessages(local.messages, remote.messages, true)
          : remote.messages;
        const mergedConv = {
          ...local,
          title: remote.title,
          createdAt: Math.min(local.createdAt || remote.createdAt, remote.createdAt),
          updatedAt: Math.max(local.updatedAt, remote.updatedAt),
          focusScopes: remote.focusScopes,
          responseDepth: remote.responseDepth,
          pinned: remote.pinned,
          messages: mergedMessages,
          cloudSync: true,
          cloudSyncedAt: remote.syncedAt,
          pendingCloudSync: Boolean(local.pendingCloudSync && mergedMessages.length > remote.messages.length),
          cloudOwnerId: ownerId || local.cloudOwnerId,
        } as TConv;
        nextList.push(mergedConv);
        updatedFromCloudCount += 1;
        if (mergedConv.pendingCloudSync) {
          conversationsToPush.push(mergedConv);
        }
      } else if (localHasPendingEdits) {
        const mergedMessages = mergeSyncedMessages(local.messages, remote.messages, false);
        const mergedConv = {
          ...local,
          messages: mergedMessages,
          cloudSync: true,
          cloudOwnerId: ownerId || local.cloudOwnerId,
          pendingCloudSync: true,
        } as TConv;
        nextList.push(mergedConv);
        conversationsToPush.push(mergedConv);
      } else {
        // Already in sync; refresh metadata stamp if needed
        const syncedConv = {
          ...local,
          title: remoteDiffers ? remote.title : local.title,
          pinned: remoteDiffers ? remote.pinned : local.pinned,
          messages: remoteDiffers ? remote.messages : local.messages,
          cloudSync: true,
          cloudSyncedAt: remote.syncedAt,
          pendingCloudSync: false,
          cloudOwnerId: ownerId || local.cloudOwnerId,
        } as TConv;
        nextList.push(syncedConv);
        if (remoteDiffers) {
          updatedFromCloudCount += 1;
        }
      }
      continue;
    }

    // 3. No active cloud record, but a tombstone exists:
    //    Another device either removed this conversation from the cloud or deleted it.
    if (typeof deletedAt === 'number' && deletedAt > 0) {
      // If user explicitly edited & re-enabled sync AFTER the tombstone, push it back up
      if (local.pendingCloudSync && local.updatedAt > deletedAt) {
        nextList.push(local);
        conversationsToPush.push(local);
      } else {
        removedByTombstoneCount += 1;
      }
      continue;
    }

    // 4. Local thread has `cloudSync: true` and has never reached the server yet (e.g., toggled offline)
    if (local.pendingCloudSync || !local.cloudSyncedAt) {
      const queued = {
        ...local,
        cloudSync: true,
        pendingCloudSync: true,
        cloudOwnerId: ownerId || local.cloudOwnerId,
      } as TConv;
      nextList.push(queued);
      conversationsToPush.push(queued);
    } else {
      // Previously synced, now absent on server without tombstone (e.g., server purge) -> remove
      removedByTombstoneCount += 1;
    }
  }

  // 5. Add cloud conversations created/synced from other devices
  for (const remote of cloudConversations) {
    if (seenIds.has(remote.id)) continue;
    const hydrated = {
      id: remote.id,
      title: remote.title,
      createdAt: remote.createdAt,
      updatedAt: remote.updatedAt,
      focusScopes: remote.focusScopes,
      responseDepth: remote.responseDepth,
      pinned: remote.pinned,
      messages: remote.messages,
      cloudSync: true,
      cloudSyncedAt: remote.syncedAt,
      pendingCloudSync: false,
      cloudOwnerId: ownerId,
    } as TConv;
    nextList.push(hydrated);
    addedFromCloudCount += 1;
  }

  return {
    conversations: nextList,
    conversationsToPush,
    addedFromCloudCount,
    updatedFromCloudCount,
    removedByTombstoneCount,
  };
}
