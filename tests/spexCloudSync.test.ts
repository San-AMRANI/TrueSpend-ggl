import test from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { ensureDatabaseSchema, db, closeDatabase } from '../src/db/index.js';
import { users, spexConversations } from '../src/db/schema.js';
import {
  listCloudSpexConversations,
  upsertCloudSpexConversation,
  removeCloudSpexConversation,
} from '../server/services/SpexSyncService.js';

test('SpexSyncService: AES-256-GCM encryption at rest, strict per-user isolation, and tombstone payload erasure', async () => {
  await ensureDatabaseSchema();

  const suffix = Date.now();
  const [userA] = await db
    .insert(users)
    .values({
      uid: `spex-sync-a-${suffix}`,
      email: `spex-a-${suffix}@example.com`,
      displayName: 'User A',
      status: 'active',
      experienceTier: 'advanced',
    })
    .returning();

  const [userB] = await db
    .insert(users)
    .values({
      uid: `spex-sync-b-${suffix}`,
      email: `spex-b-${suffix}@example.com`,
      displayName: 'User B',
      status: 'active',
      experienceTier: 'advanced',
    })
    .returning();

  const secretTitle = 'Confidential Salary Negotiation 42000 MAD';
  const secretMessage = 'My private salary target is 42000 MAD net per month.';

  // 1. User A opts in a single conversation to Cloud Sync
  const pushed = await upsertCloudSpexConversation(userA.id, 'conv_optin_1', {
    title: secretTitle,
    createdAt: 1700000000000,
    updatedAt: 1700000005000,
    focusScopes: ['budgets', 'wallets'],
    responseDepth: 'balanced',
    pinned: true,
    messages: [
      { role: 'user', content: secretMessage, timestamp: 1700000001000 },
      { role: 'assistant', content: 'Understood, sir.', timestamp: 1700000005000 },
    ],
  });

  assert.equal(pushed.encryptedAtRest, true);
  assert.equal(pushed.conversation.id, 'conv_optin_1');
  assert.equal(pushed.conversation.title, secretTitle);

  // 2. Verify raw PostgreSQL row is AES-256-GCM encrypted and leaks ZERO plaintext
  const rawRows = await db
    .select()
    .from(spexConversations)
    .where(eq(spexConversations.userId, userA.id));
  assert.equal(rawRows.length, 1);
  assert.ok(rawRows[0].payloadEncrypted.startsWith('enc:v1:'), 'Stored payload must use enc:v1 AES-256-GCM format');
  assert.equal(rawRows[0].payloadEncrypted.includes('42000'), false, 'Ciphertext must never contain plaintext amount');
  assert.equal(rawRows[0].payloadEncrypted.includes('Negotiation'), false, 'Ciphertext must never contain plaintext title');

  // 3. User A pulls on Device 2 -> receives decrypted conversation cleanly
  const pulledA = await listCloudSpexConversations(userA.id);
  assert.equal(pulledA.conversations.length, 1);
  assert.equal(pulledA.tombstones.length, 0);
  assert.equal(pulledA.conversations[0].title, secretTitle);
  assert.equal(pulledA.conversations[0].messages[0].content, secretMessage);
  assert.equal(pulledA.conversations[0].pinned, true);

  // 4. Strict multi-tenant isolation: User B receives ZERO of User A's conversations
  const pulledB = await listCloudSpexConversations(userB.id);
  assert.equal(pulledB.conversations.length, 0);
  assert.equal(pulledB.tombstones.length, 0);

  // 5. User A turns OFF cloud sync -> encrypted payload is erased immediately & tombstone recorded
  const removed = await removeCloudSpexConversation(userA.id, 'conv_optin_1');
  assert.equal(removed.removed, true);
  assert.ok(removed.deletedAt > 0);

  const rawAfterRemove = await db
    .select()
    .from(spexConversations)
    .where(eq(spexConversations.userId, userA.id));
  assert.equal(rawAfterRemove[0].payloadEncrypted, '', 'Encrypted payload must be erased when removed from cloud');
  assert.ok(rawAfterRemove[0].deletedAtMs, 'Tombstone timestamp must be set');

  const pulledAfterRemove = await listCloudSpexConversations(userA.id);
  assert.equal(pulledAfterRemove.conversations.length, 0);
  assert.equal(pulledAfterRemove.tombstones.length, 1);
  assert.equal(pulledAfterRemove.tombstones[0].id, 'conv_optin_1');

  await closeDatabase();
});
