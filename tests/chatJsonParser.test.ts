import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseStructuredAiContent,
  looksLikeStructuredAiJson,
} from '../src/lib/chatJsonParser.js';
import { parseStructuredAiResponse } from '../server/services/ChatService.js';

test('extracts prose, actions, and suggestions from Nemotron empty-key ("") JSON responses', () => {
  const nemotronRaw = JSON.stringify({
    '': 'Understood, sir — logging the two desk accessories as expenses only, no asset declarations. 🖥️',
    actions: [
      {
        type: 'create_transaction',
        summary: 'Log 18.22 MAD rotating phone desk stand (KIMO SHOP)',
        parameters: { amount: 18.22, type: 'Expense', walletId: 'ce7f3a53-9feb-4be7-8289-3923f94c9b76' },
      },
      {
        type: 'create_transaction',
        summary: 'Log 18.25 MAD under-desk headphone holder (Miraz)',
        parameters: { amount: 18.25, type: 'Expense', walletId: 'ce7f3a53-9feb-4be7-8289-3923f94c9b76' },
      },
    ],
    suggestions: [
      'Show my updated Safe-to-Spend & Daily Allowance',
      'Review Room Setup project spending vs budget',
    ],
  });

  assert.equal(looksLikeStructuredAiJson(nemotronRaw), true);

  const clientParsed = parseStructuredAiContent(nemotronRaw);
  assert.equal(
    clientParsed.reply,
    'Understood, sir — logging the two desk accessories as expenses only, no asset declarations. 🖥️',
  );
  assert.equal(clientParsed.actions.length, 2);
  assert.equal(clientParsed.actions[0].summary, 'Log 18.22 MAD rotating phone desk stand (KIMO SHOP)');
  assert.deepEqual(clientParsed.suggestions, [
    'Show my updated Safe-to-Spend & Daily Allowance',
    'Review Room Setup project spending vs budget',
  ]);

  const serverParsed = parseStructuredAiResponse(nemotronRaw);
  assert.equal(serverParsed.reply, clientParsed.reply);
  assert.equal(serverParsed.actions.length, 2);
});

test('extracts prose and complete actions even when empty-key JSON is truncated mid-stream', () => {
  const truncatedRaw =
    '{"": "Both logged, sir — drinks under Groceries, dinner under Dining. 🛒🍔", "actions": [{"type": "create_transaction", "summary": "Log 20.70 MAD drinks as Groceries", "parameters": {"amount": 20.7}}, {"type": "create_transaction", "summary": "Log 35 MAD dinner at King Tacos", "parameters": {"amount": 35}}], "suggestions": ["Show my updated';

  const parsed = parseStructuredAiContent(truncatedRaw, [], [], ['Fallback prompt']);
  assert.equal(parsed.reply, 'Both logged, sir — drinks under Groceries, dinner under Dining. 🛒🍔');
  assert.equal(parsed.actions.length, 2);
  assert.equal(parsed.actions[1].summary, 'Log 35 MAD dinner at King Tacos');
  assert.deepEqual(parsed.suggestions, ['Fallback prompt']);
});

test('extracts clean text when reply string itself is truncated before closing quote', () => {
  const midStringCutoff = '{"": "Here is your breakdown, sir:\\n- Groceries: 20.70 MAD\\n- Dining: 35 MAD';
  const parsed = parseStructuredAiContent(midStringCutoff);
  assert.equal(parsed.reply, 'Here is your breakdown, sir:\n- Groceries: 20.70 MAD\n- Dining: 35 MAD');
  assert.equal(parsed.reply.includes('{"":'), false);
});

test('handles alternate keys, unescaped inner quotes, double-wrapped JSON, and plain markdown', () => {
  const altKey = '```json\n{"message": "All reconciled, sir.", "actions": [], "suggestions": ["Check Net Worth"]}\n```';
  assert.equal(parseStructuredAiContent(altKey).reply, 'All reconciled, sir.');

  const nested = JSON.stringify({
    reply: JSON.stringify({
      '': 'Double-unwrapped cleanly, sir.',
      actions: [{ type: 'create_goal', summary: 'Save 1,000 MAD', parameters: {} }],
      suggestions: ['Next step'],
    }),
  });
  const nestedParsed = parseStructuredAiContent(nested);
  assert.equal(nestedParsed.reply, 'Double-unwrapped cleanly, sir.');
  assert.equal(nestedParsed.actions.length, 1);

  const unescaped = '{"": "Logged "Marjane" groceries, sir.", "actions": [{"type":"create_transaction","summary":"Marjane","parameters":{"amount":120}}], "suggestions": ["Audit budgets"]}';
  const unescapedParsed = parseStructuredAiContent(unescaped);
  assert.equal(unescapedParsed.reply, 'Logged "Marjane" groceries, sir.');
  assert.equal(unescapedParsed.actions.length, 1);
  assert.deepEqual(unescapedParsed.suggestions, ['Audit budgets']);

  const plainMarkdown = 'Good evening, sir.\n\n| Wallet | Balance |\n|---|---|\n| CIH | 5,000 MAD |';
  assert.equal(looksLikeStructuredAiJson(plainMarkdown), false);
  assert.equal(parseStructuredAiContent(plainMarkdown).reply, plainMarkdown);
});
