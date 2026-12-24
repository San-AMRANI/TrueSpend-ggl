import { and, desc, eq } from 'drizzle-orm';
import { db } from '../../src/db/index.js';
import { spexConversations } from '../../src/db/schema.js';
import { encryptSecret, decryptSecret } from './SecurityCrypto.js';
import {
  isValidSpexConversationId,
  sanitizeConversationForCloudUpload,
  sanitizeFocusScopes,
  sanitizeMessagesForCloud,
  sanitizeResponseDepth,
  type CloudConversationRecord,
  type CloudTombstoneRecord,
  type SpexSyncConversation,
} from '../../src/features/intelligence/domain/spexSyncEngine.js';

const MAX_ENCRYPTED_PAYLOAD_BYTES = 1_800_000; // ~1.8MB cap per conversation

interface EncryptedConversationEnvelope {
  v: 1;
  title: string;
  focusScopes: string[];
  responseDepth: string;
  pinned: boolean;
  messages: unknown[];
}

function safeParseMs(raw: string | null | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

export async function listCloudSpexConversations(
  userId: string,
  options?: { sinceMs?: number }
): Promise<{
  conversations: CloudConversationRecord[];
  tombstones: CloudTombstoneRecord[];
  serverTime: number;
  encryptedAtRest: true;
}> {
  const rows = await db
    .select()
    .from(spexConversations)
    .where(eq(spexConversations.userId, userId))
    .orderBy(desc(spexConversations.syncedAt));

  const sinceMs =
    typeof options?.sinceMs === 'number' && Number.isFinite(options.sinceMs) && options.sinceMs > 0
      ? Math.floor(options.sinceMs)
      : 0;

  const conversations: CloudConversationRecord[] = [];
  const tombstones: CloudTombstoneRecord[] = [];

  for (const row of rows) {
    const syncedAtMs = row.syncedAt ? new Date(row.syncedAt).getTime() : Date.now();
    if (sinceMs > 0 && syncedAtMs < sinceMs) {
      continue;
    }

    if (row.deletedAtMs) {
      tombstones.push({
        id: row.conversationId,
        deletedAt: safeParseMs(row.deletedAtMs, syncedAtMs),
      });
      continue;
    }

    const decrypted = decryptSecret(row.payloadEncrypted);
    if (!decrypted) continue;

    try {
      const parsed = JSON.parse(decrypted) as Partial<EncryptedConversationEnvelope>;
      const createdAt = safeParseMs(row.createdAtMs, syncedAtMs);
      const updatedAt = safeParseMs(row.updatedAtMs, createdAt);
      conversations.push({
        id: row.conversationId,
        title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim() : 'Synced Thread',
        createdAt,
        updatedAt,
        focusScopes: sanitizeFocusScopes(parsed.focusScopes),
        responseDepth: sanitizeResponseDepth(parsed.responseDepth),
        pinned: Boolean(parsed.pinned ?? row.pinned),
        messages: sanitizeMessagesForCloud(parsed.messages),
        syncedAt: syncedAtMs,
      });
    } catch {
      // Skip malformed row without failing the whole sync
    }
  }

  return {
    conversations,
    tombstones,
    serverTime: Date.now(),
    encryptedAtRest: true,
  };
}

export async function upsertCloudSpexConversation(
  userId: string,
  conversationId: string,
  rawConversation: Partial<SpexSyncConversation>
): Promise<{
  conversation: CloudConversationRecord;
  serverTime: number;
  encryptedAtRest: true;
}> {
  if (!isValidSpexConversationId(conversationId)) {
    throw new Error('INVALID_CONVERSATION_ID');
  }

  const sanitized = sanitizeConversationForCloudUpload({
    id: conversationId,
    title: typeof rawConversation.title === 'string' ? rawConversation.title : 'New Financial Thread',
    createdAt: typeof rawConversation.createdAt === 'number' ? rawConversation.createdAt : Date.now(),
    updatedAt: typeof rawConversation.updatedAt === 'number' ? rawConversation.updatedAt : Date.now(),
    focusScopes: sanitizeFocusScopes(rawConversation.focusScopes),
    responseDepth: sanitizeResponseDepth(rawConversation.responseDepth),
    pinned: Boolean(rawConversation.pinned),
    messages: sanitizeMessagesForCloud(rawConversation.messages),
  });

  const envelope: EncryptedConversationEnvelope = {
    v: 1,
    title: sanitized.title,
    focusScopes: sanitized.focusScopes,
    responseDepth: sanitized.responseDepth,
    pinned: sanitized.pinned,
    messages: sanitized.messages,
  };

  const serialized = JSON.stringify(envelope);
  if (Buffer.byteLength(serialized, 'utf8') > MAX_ENCRYPTED_PAYLOAD_BYTES) {
    throw new Error('CONVERSATION_PAYLOAD_TOO_LARGE');
  }

  const payloadEncrypted = encryptSecret(serialized);
  const now = new Date();
  const nowMs = now.getTime();

  const existing = await db
    .select({ id: spexConversations.id })
    .from(spexConversations)
    .where(
      and(
        eq(spexConversations.userId, userId),
        eq(spexConversations.conversationId, conversationId)
      )
    )
    .limit(1);

  if (existing.length > 0) {
    await db
      .update(spexConversations)
      .set({
        payloadEncrypted,
        messageCount: sanitized.messages.length,
        pinned: sanitized.pinned,
        createdAtMs: String(sanitized.createdAt),
        updatedAtMs: String(sanitized.updatedAt),
        deletedAtMs: null,
        syncedAt: now,
      })
      .where(
        and(
          eq(spexConversations.userId, userId),
          eq(spexConversations.conversationId, conversationId)
        )
      );
  } else {
    await db.insert(spexConversations).values({
      userId,
      conversationId,
      payloadEncrypted,
      messageCount: sanitized.messages.length,
      pinned: sanitized.pinned,
      createdAtMs: String(sanitized.createdAt),
      updatedAtMs: String(sanitized.updatedAt),
      deletedAtMs: null,
      syncedAt: now,
    });
  }

  return {
    conversation: {
      ...sanitized,
      syncedAt: nowMs,
    },
    serverTime: nowMs,
    encryptedAtRest: true,
  };
}

export async function removeCloudSpexConversation(
  userId: string,
  conversationId: string
): Promise<{
  conversationId: string;
  deletedAt: number;
  removed: boolean;
}> {
  if (!isValidSpexConversationId(conversationId)) {
    throw new Error('INVALID_CONVERSATION_ID');
  }

  const now = new Date();
  const deletedAt = now.getTime();

  const existing = await db
    .select({ id: spexConversations.id })
    .from(spexConversations)
    .where(
      and(
        eq(spexConversations.userId, userId),
        eq(spexConversations.conversationId, conversationId)
      )
    )
    .limit(1);

  if (existing.length > 0) {
    // Erase encrypted payload immediately and leave a lightweight tombstone so other devices stop showing it
    await db
      .update(spexConversations)
      .set({
        payloadEncrypted: '',
        messageCount: 0,
        pinned: false,
        deletedAtMs: String(deletedAt),
        syncedAt: now,
      })
      .where(
        and(
          eq(spexConversations.userId, userId),
          eq(spexConversations.conversationId, conversationId)
        )
      );
    return { conversationId, deletedAt, removed: true };
  }

  // Insert lightweight tombstone even if never synced before (idempotent remove)
  await db.insert(spexConversations).values({
    userId,
    conversationId,
    payloadEncrypted: '',
    messageCount: 0,
    pinned: false,
    createdAtMs: String(deletedAt),
    updatedAtMs: String(deletedAt),
    deletedAtMs: String(deletedAt),
    syncedAt: now,
  });

  return { conversationId, deletedAt, removed: true };
}
