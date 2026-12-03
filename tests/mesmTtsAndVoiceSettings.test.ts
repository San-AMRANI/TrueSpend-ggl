import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_VOICE_SETTINGS,
  MESM_VOICES,
  clampSpeechSpeed,
  formatFinancialFactForSpeech,
  getMesmVoiceById,
  isValidMesmVoiceId,
  sanitizeVoiceSettings,
} from '../src/lib/voiceSettings.js';
import { cleanTextForSpeech, speakText, splitIntoSpeechChunks } from '../src/lib/speechEngine.js';
import { filterSettingsSections } from '../src/lib/settingsNav.js';

test('MESM_VOICES exposes all 10 English voices with valid metadata and bundled local assets for edwin & heart', () => {
  assert.equal(MESM_VOICES.length, 10);
  const ids = new Set(MESM_VOICES.map((v) => v.id));
  assert.equal(ids.size, 10);

  for (const expectedId of [
    'edwin',
    'heart',
    'wren',
    'everly',
    'hadley',
    'bryony',
    'maeve',
    'miles',
    'trevor',
    'hugh',
  ]) {
    assert.equal(isValidMesmVoiceId(expectedId), true);
    const v = getMesmVoiceById(expectedId);
    assert.equal(v.id, expectedId);
    assert.ok(v.localPath.startsWith('/mesm-tts/'));
    assert.ok(v.remoteUrl.startsWith('https://huggingface.co/mesmertech/mesm-tts/'));
    assert.ok(v.bytes > 2_000_000);
  }

  assert.equal(getMesmVoiceById('edwin').bundledLocally, true);
  assert.equal(getMesmVoiceById('heart').bundledLocally, true);
  assert.equal(getMesmVoiceById('unknown_voice').id, 'edwin');
});

test('sanitizeVoiceSettings and clampSpeechSpeed normalize bounds and migrate legacy auto-read flag', () => {
  assert.equal(clampSpeechSpeed(0.2), 0.7);
  assert.equal(clampSpeechSpeed(2.5), 1.4);
  assert.equal(clampSpeechSpeed(1.07), 1.05);
  assert.equal(clampSpeechSpeed(Number.NaN), DEFAULT_VOICE_SETTINGS.speed);

  const migrated = sanitizeVoiceSettings(undefined, true);
  assert.equal(migrated.engine, 'mesm-tts');
  assert.equal(migrated.voiceId, 'edwin');
  assert.equal(migrated.spexSpeakFacts, true);
  assert.equal(migrated.autoSpeakAiReplies, true);

  const custom = sanitizeVoiceSettings({
    engine: 'browser',
    voiceId: 'heart',
    speed: 1.3,
    spexSpeakFacts: false,
    spexFactSpeakDetail: 'concise',
    respectPrivacyMode: false,
  });
  assert.equal(custom.engine, 'browser');
  assert.equal(custom.voiceId, 'heart');
  assert.equal(custom.speed, 1.3);
  assert.equal(custom.spexSpeakFacts, false);
  assert.equal(custom.spexFactSpeakDetail, 'concise');
  assert.equal(custom.respectPrivacyMode, false);
});

test('cleanTextForSpeech formats TrueSpend domain tokens, currencies, markdown, and percentages cleanly', () => {
  const raw = '**TrueSpend** alert: Spex tracked +450 MAD (12.5% → 15%) in groceries! 💰';
  const cleaned = cleanTextForSpeech(raw);
  assert.ok(cleaned.includes('True Spend'));
  assert.ok(cleaned.includes('Specks'));
  assert.ok(cleaned.includes('dirhams'));
  assert.ok(cleaned.includes('12.5 percent to 15 percent'));
  assert.equal(cleaned.includes('**'), false);
  assert.equal(cleaned.includes('💰'), false);

  const chunks = splitIntoSpeechChunks(
    'First sentence with clear insight. Second sentence explaining safe-to-spend balance cleanly.',
    60,
  );
  assert.ok(chunks.length >= 2);
});

test('formatFinancialFactForSpeech supports full/concise modes and masks figures in Privacy Mode', () => {
  const sampleFact = {
    type: 'spending' as const,
    title: 'Coffee Leak Alert',
    value: '420 MAD',
    message: 'You spent 420 MAD at cafes over the past 14 days, sir.',
  };

  const full = formatFinancialFactForSpeech(sampleFact, {
    isPrivacyMode: false,
    respectPrivacyMode: true,
    detail: 'full',
  });
  assert.equal(
    full,
    'Coffee Leak Alert: 420 MAD. You spent 420 MAD at cafes over the past 14 days, sir.',
  );

  const concise = formatFinancialFactForSpeech(sampleFact, {
    isPrivacyMode: false,
    respectPrivacyMode: true,
    detail: 'concise',
  });
  assert.equal(concise, 'Coffee Leak Alert: 420 MAD, sir.');

  const masked = formatFinancialFactForSpeech(sampleFact, {
    isPrivacyMode: true,
    respectPrivacyMode: true,
    detail: 'full',
  });
  assert.equal(masked.includes('420'), false);
  assert.ok(masked.includes('Privacy mode is active'));
});

test('Settings search routes voice, spex, tts, and spoken fact queries to notifications section', () => {
  for (const q of ['voice', 'tts', 'spex', 'facts', 'edwin']) {
    const matches = filterSettingsSections(q);
    assert.ok(matches.length >= 1, `Expected settings search match for "${q}"`);
    assert.equal(matches[0].section.id, 'notifications');
  }
});

test('Bundled public/mesm-tts runtime, WASM engines, and default PDN models exist intact (non-LFS stubs)', () => {
  const root = path.resolve(process.cwd(), 'public/mesm-tts');
  const requiredFiles: Array<{ rel: string; minBytes: number }> = [
    { rel: 'NOTICE', minBytes: 500 },
    { rel: 'voices.json', minBytes: 1000 },
    { rel: 'tts-worker.mjs', minBytes: 2000 },
    { rel: 'espeak.mjs', minBytes: 2000 },
    { rel: 'v2/player.mjs', minBytes: 500 },
    { rel: 'v2/player-worklet.js', minBytes: 500 },
    { rel: 'v2/paradee.mjs', minBytes: 2000 },
    { rel: 'v2/engine/pdn.mjs', minBytes: 2000 },
    { rel: 'v2/engine/pdn.wasm', minBytes: 50_000 },
    { rel: 'v2/engine/pdn_r.wasm', minBytes: 50_000 },
    { rel: 'v2/frontend/tokenizer.json', minBytes: 1000 },
    { rel: 'v2/frontend/lex/always.txt', minBytes: 500 },
    { rel: 'v2/models/v2g.pdn', minBytes: 2_000_000 },
    { rel: 'pv/pv.mjs', minBytes: 2000 },
    { rel: 'pv/flow.mjs', minBytes: 1000 },
    { rel: 'pv/engine/pdn.wasm', minBytes: 50_000 },
    { rel: 'pv/engine/pdn_r.wasm', minBytes: 50_000 },
    { rel: 'voices/edwin.pdn', minBytes: 6_000_000 },
  ];

  for (const item of requiredFiles) {
    const fullPath = path.join(root, item.rel);
    assert.equal(fs.existsSync(fullPath), true, `Missing required mesm-tts asset: ${item.rel}`);
    const stat = fs.statSync(fullPath);
    assert.ok(
      stat.size >= item.minBytes,
      `Expected ${item.rel} >= ${item.minBytes} bytes, got ${stat.size} bytes`,
    );
  }

  const pvSource = fs.readFileSync(path.join(root, 'pv/pv.mjs'), 'utf8');
  assert.equal(
    pvSource.includes('./frontend/'),
    false,
    'pv/pv.mjs must import ../v2/frontend/ instead of ./frontend/ symlink paths',
  );
  assert.equal(pvSource.includes('../v2/frontend/tokenizer.mjs'), true);
});

test('speakText defers early onEnd/onError callbacks asynchronously so callers never hit TDZ ReferenceError', async () => {
  let callbackOrder: string[] = [];

  // Replicates the exact const stopHandle TDZ pattern when text is empty or audio is unavailable
  const runTdzSensitiveCaller = async (input: string) => {
    let seenHandleAfterInit = false;
    const stopHandle = speakText(input, {
      engine: 'browser',
      onEnd: () => {
        // Accessing stopHandle inside onEnd MUST NOT throw ReferenceError
        assert.equal(typeof stopHandle, 'function');
        seenHandleAfterInit = true;
        callbackOrder.push('onEnd');
      },
      onError: () => {
        assert.equal(typeof stopHandle, 'function');
        seenHandleAfterInit = true;
        callbackOrder.push('onError');
      },
    });
    callbackOrder.push('returned');
    assert.equal(typeof stopHandle, 'function');
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(seenHandleAfterInit, true);
  };

  await runTdzSensitiveCaller('');
  assert.deepEqual(callbackOrder, ['returned', 'onEnd']);

  callbackOrder = [];
  await runTdzSensitiveCaller('Daily budget update, sir.');
  assert.deepEqual(callbackOrder, ['returned', 'onError']);
});

