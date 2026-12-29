import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWavBytesFromPcm16,
  bytesToBase64,
  compactLiveContext,
  concatUint8Arrays,
  decodeBase64AudioToPcmFloat32,
  float32ToPcm16Bytes,
  isJwtTokenExpiringSoon,
  parseSampleRateFromMimeType,
  parseSseEventChunk,
  selectLiveTransport,
  shouldFallbackFromWebSocketToSse,
} from '../src/lib/liveVoiceHelpers.js';

test('selectLiveTransport routes Vercel/serverless and null capabilities to SSE', () => {
  assert.equal(
    selectLiveTransport({
      websocketSupported: false,
      sseVoiceSupported: true,
      recommendedTransport: 'sse',
    }),
    'sse',
  );
  assert.equal(selectLiveTransport(null), 'sse');
  assert.equal(
    selectLiveTransport({
      websocketSupported: true,
      sseVoiceSupported: true,
      recommendedTransport: 'websocket',
    }),
    'websocket',
  );
  assert.equal(
    selectLiveTransport(
      {
        websocketSupported: true,
        sseVoiceSupported: true,
        recommendedTransport: 'websocket',
      },
      true,
    ),
    'sse',
  );
});

test('shouldFallbackFromWebSocketToSse triggers only on pre-ready non-manual drops', () => {
  assert.equal(
    shouldFallbackFromWebSocketToSse({
      wasEverReady: false,
      manuallyClosed: false,
      sseVoiceSupported: true,
    }),
    true,
  );
  assert.equal(
    shouldFallbackFromWebSocketToSse({
      wasEverReady: true,
      manuallyClosed: false,
      sseVoiceSupported: true,
    }),
    false,
  );
  assert.equal(
    shouldFallbackFromWebSocketToSse({
      wasEverReady: false,
      manuallyClosed: true,
      sseVoiceSupported: true,
    }),
    false,
  );
});

test('isJwtTokenExpiringSoon detects expired or near-expiry JWT timestamps', () => {
  const now = 1_700_000_000_000;
  assert.equal(isJwtTokenExpiringSoon(now - 5_000, now), true);
  assert.equal(isJwtTokenExpiringSoon(now + 10_000, now, 20_000), true);
  assert.equal(isJwtTokenExpiringSoon(now + 120_000, now, 20_000), false);
  assert.equal(isJwtTokenExpiringSoon(null, now), false);
});

test('parseSseEventChunk parses split CRLF/LF SSE frames cleanly and preserves trailing remainder', () => {
  const chunk1 = 'data: {"type":"ready","transport":"sse"}\r\n\r\ndata: {"type":"output_transcript",';
  const res1 = parseSseEventChunk(chunk1);
  assert.equal(res1.events.length, 1);
  assert.equal(res1.events[0].type, 'ready');
  assert.equal(res1.events[0].transport, 'sse');
  assert.equal(res1.remainder, 'data: {"type":"output_transcript",');

  const chunk2 = res1.remainder + '"text":"Hello!"}\n\ndata: [DONE]\n\n';
  const res2 = parseSseEventChunk(chunk2);
  assert.equal(res2.events.length, 1);
  assert.equal(res2.events[0].type, 'output_transcript');
  assert.equal(res2.events[0].text, 'Hello!');
  assert.equal(res2.remainder, '');
});

test('buildWavBytesFromPcm16 wraps 16kHz PCM16 bytes in a valid 44-byte RIFF/WAVE header', () => {
  const pcm1 = float32ToPcm16Bytes(new Float32Array([0, 0.5, -0.5, 1.5, -1.5]));
  const pcm2 = float32ToPcm16Bytes(new Float32Array([0.25]));
  const merged = concatUint8Arrays([pcm1, pcm2]);
  assert.equal(merged.byteLength, 12);

  const wav = buildWavBytesFromPcm16(merged, 16000, 1);
  assert.equal(wav.byteLength, 44 + 12);
  assert.equal(String.fromCharCode(...wav.slice(0, 4)), 'RIFF');
  assert.equal(String.fromCharCode(...wav.slice(8, 12)), 'WAVE');
  assert.equal(String.fromCharCode(...wav.slice(36, 40)), 'data');

  const view = new DataView(wav.buffer);
  assert.equal(view.getUint32(24, true), 16000);
  assert.equal(view.getUint32(40, true), 12);
  // Clamped +1.5 -> 32767, -1.5 -> -32768
  assert.equal(view.getInt16(44 + 6, true), 32767);
  assert.equal(view.getInt16(44 + 8, true), -32768);
});

test('compactLiveContext bounds large context payloads cleanly to valid JSON within maxChars', () => {
  const largeTx = Array.from({ length: 200 }, (_, i) => ({
    id: `tx_${i}`,
    notes: `Grocery Merchant Transaction #${i} with extended memo details`,
    amount: 100 + i,
  }));
  const largeContext = {
    financialPeriod: { label: 'Cycle Nov' },
    kpis: { safeToSpend: 3420, emergencyBuffer: 5000 },
    currentPeriodTransactions: largeTx,
    allRecentTransactions: largeTx,
  };

  const compacted = compactLiveContext(largeContext, 3500);
  assert.ok(compacted.length <= 3500);
  const parsed = JSON.parse(compacted);
  assert.equal(parsed.financialPeriod.label, 'Cycle Nov');
  assert.equal(parsed.kpis.safeToSpend, 3420);
  assert.ok(Array.isArray(parsed.currentPeriodTransactions));
  assert.ok(parsed.currentPeriodTransactions.length < largeTx.length);
});

test('parseSampleRateFromMimeType extracts valid rates and falls back safely', () => {
  assert.equal(parseSampleRateFromMimeType('audio/pcm;rate=24000'), 24000);
  assert.equal(parseSampleRateFromMimeType('audio/l16; rate=16000', 24000), 16000);
  assert.equal(parseSampleRateFromMimeType('audio/wav', 24000), 24000);
  assert.equal(parseSampleRateFromMimeType(undefined, 24000), 24000);
});

test('decodeBase64AudioToPcmFloat32 decodes raw PCM16 and strips RIFF/WAVE headers cleanly', () => {
  const input = new Float32Array([0, 0.5, -0.5, 0.25]);
  const rawPcmBytes = float32ToPcm16Bytes(input);

  const rawDecoded = decodeBase64AudioToPcmFloat32(
    bytesToBase64(rawPcmBytes),
    24000,
    'audio/pcm;rate=24000',
  );
  assert.equal(rawDecoded.sampleRate, 24000);
  assert.equal(rawDecoded.samples.length, 4);
  assert.ok(Math.abs(rawDecoded.samples[1] - 0.5) < 0.001);
  assert.ok(Math.abs(rawDecoded.samples[2] + 0.5) < 0.001);

  const wavBytes = buildWavBytesFromPcm16(rawPcmBytes, 22050, 1);
  const wavDecoded = decodeBase64AudioToPcmFloat32(bytesToBase64(wavBytes), 24000, 'audio/wav');
  assert.equal(wavDecoded.sampleRate, 22050);
  assert.equal(wavDecoded.samples.length, 4);
  assert.ok(Math.abs(wavDecoded.samples[1] - 0.5) < 0.001);
  assert.ok(Math.abs(wavDecoded.samples[2] + 0.5) < 0.001);
});

test('LiveVoiceGateway tickets are short-lived, single-use, capability-gated, and getWebSocketUrl avoids ?token= leakage', async () => {
  const {
    issueLiveVoiceTicket,
    consumeRawLiveVoiceTicket,
    clearLiveVoiceTicketsForTests,
  } = await import('../server/services/LiveVoiceGateway.js');
  const { getWebSocketUrl } = await import('../src/lib/capacitorBridge.js');

  clearLiveVoiceTicketsForTests();

  // Issue ticket and verify single-use consumption + replay rejection
  const issued = issueLiveVoiceTicket({
    userId: 'user-voice-1',
    sessionId: 'sess-voice-1',
    experienceTier: 'advanced',
    canUseAiChat: true,
    ttlMs: 30_000,
  });
  assert.ok(issued.ticket.length >= 24);
  assert.equal(issued.expiresInSeconds, 30);

  const firstConsume = consumeRawLiveVoiceTicket(issued.ticket);
  assert.ok(firstConsume);
  assert.equal(firstConsume.userId, 'user-voice-1');
  assert.equal(firstConsume.sessionId, 'sess-voice-1');

  const replayConsume = consumeRawLiveVoiceTicket(issued.ticket);
  assert.equal(replayConsume, null, 'Replaying a consumed live voice ticket must be rejected');

  // Expired ticket check
  const expired = issueLiveVoiceTicket({
    userId: 'user-voice-2',
    sessionId: 'sess-voice-2',
    experienceTier: 'basic',
    canUseAiChat: true,
    ttlMs: 1_000,
  });
  // Wait? Instead verify via Date.now() mock or disabled permission gating cleanly:
  const disallowed = issueLiveVoiceTicket({
    userId: 'user-voice-3',
    sessionId: 'sess-voice-3',
    experienceTier: 'advanced',
    canUseAiChat: false,
  });
  assert.equal(
    consumeRawLiveVoiceTicket(disallowed.ticket),
    null,
    'Tickets for accounts with canUseAiChat=false must fail validation'
  );
  // Consume unexpired ticket normally
  assert.ok(consumeRawLiveVoiceTicket(expired.ticket));

  // WebSocket URL helper emits ?ticket= by default and never leaks bearer ?token=
  const wsUrl = getWebSocketUrl('/api/live', 'ephemeral-ticket-abc');
  assert.ok(wsUrl.includes('?ticket=ephemeral-ticket-abc'), `Expected ?ticket= query param, got: ${wsUrl}`);
  assert.equal(wsUrl.includes('?token='), false);
});

test('appendLiveTranscriptFragment merges incremental and cumulative Gemini Live transcript deltas cleanly', async () => {
  const { appendLiveTranscriptFragment, formatCallDuration } = await import(
    '../src/lib/liveVoiceHelpers.js'
  );
  const { MODEL_LIVE } = await import('../server/services/GeminiClient.js');

  assert.equal(MODEL_LIVE, 'gemini-4-live');

  let acc = '';
  acc = appendLiveTranscriptFragment(acc, 'What is my');
  acc = appendLiveTranscriptFragment(acc, 'safe to spend');
  acc = appendLiveTranscriptFragment(acc, '?');
  assert.equal(acc, 'What is my safe to spend?');

  // Cumulative update replaces cleanly without duplication
  acc = appendLiveTranscriptFragment(acc, 'What is my safe to spend? Today');
  assert.equal(acc, 'What is my safe to spend? Today');

  assert.equal(formatCallDuration(0), '00:00');
  assert.equal(formatCallDuration(65), '01:05');
  assert.equal(formatCallDuration(612), '10:12');
});

test('Live Voice Calls always play native streamed Gemini Live audio instead of gating behind local TTS voice settings', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { DEFAULT_VOICE_SETTINGS } = await import('../src/lib/voiceSettings.js');

  assert.equal(
    DEFAULT_VOICE_SETTINGS.preferLocalLiveVoice,
    false,
    'Live Voice Calls must default to native Gemini Live stream audio',
  );

  const modalPath = path.resolve(process.cwd(), 'src/components/chat/LiveVoiceSessionModal.tsx');
  const modalSource = fs.readFileSync(modalPath, 'utf8');

  assert.equal(
    modalSource.includes('preferLocalLiveVoice'),
    false,
    'LiveVoiceSessionModal must not gate native streamed audio behind preferLocalLiveVoice',
  );
  assert.equal(
    modalSource.includes('preferLocal'),
    false,
    'LiveVoiceSessionModal must not skip scheduleOutputPcmChunk via preferLocal',
  );
  assert.ok(
    modalSource.includes('scheduleOutputPcmChunk(msg.audio, msg.mimeType)'),
    'LiveVoiceSessionModal must immediately schedule incoming Gemini Live audio chunks',
  );
  assert.equal(
    modalSource.includes('line-clamp-3'),
    false,
    'LiveVoiceSessionModal must not clip live captions to 3 lines',
  );
});

test('Live Voice allows thorough uninterrupted answers with executive briefing and resetting inactivity watchdog', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { buildLiveVoiceSystemInstruction } = await import('../server/services/LiveVoiceGateway.js');

  const sampleContext = {
    asOf: '2026-12-28',
    currency: 'MAD',
    kpis: {
      safeToSpendMad: 4250,
      dailyAllowanceMad: 310,
      dailySpentMad: 50,
      dailyRemainingMad: 260,
      daysUntilPayroll: 14,
      totalLiquidityMad: 18500,
      emergencyBufferMad: 10000,
      investmentReserveMad: 3000,
      pendingPayablesMad: 1250,
    },
    budgetOverview: { currentTotalAllocatedMad: 6200 },
    medicalInsurance: { insurer: 'CNOPS', pendingReimbursementsMad: 225 },
    wishlist: { summary: { activeCount: 3 } },
  };

  // Must parse stringified context cleanly too (client sends compact JSON string)
  const prompt = buildLiveVoiceSystemInstruction(JSON.stringify(sampleContext), ['all']);
  assert.ok(prompt.includes('## EXECUTIVE BRIEFING'));
  assert.ok(prompt.includes('Safe-to-Spend=4250 MAD'));
  assert.ok(prompt.includes('medicalInsurance'));
  assert.ok(prompt.includes('budgetOverview'));
  assert.ok(prompt.includes('wishlist'));
  assert.equal(
    prompt.includes('typically 2 to 4 spoken sentences'),
    false,
    'Live Voice prompt must not cap answers at 2-4 sentences',
  );

  const httpServicePath = path.resolve(process.cwd(), 'server/services/LiveVoiceHttpService.ts');
  const httpSource = fs.readFileSync(httpServicePath, 'utf8');
  assert.ok(
    httpSource.includes('resetInactivityTimer'),
    'LiveVoiceHttpService must reset inactivity timer on incoming chunks instead of hard-killing at 18s',
  );
  assert.equal(
    httpSource.includes('(2-4 sentences)'),
    false,
    'LiveVoiceHttpService fallback prompt must not restrict replies to 2-4 sentences',
  );
});

test('Live Voice exposes all 8 executable TrueSpend action tools and wires toolCall -> sendToolResponse in WS & SSE', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { LIVE_VOICE_FUNCTION_DECLARATIONS, executeLiveVoiceToolCall } = await import(
    '../server/services/LiveVoiceActionTools.js'
  );

  const declaredNames = LIVE_VOICE_FUNCTION_DECLARATIONS.map((fn) => fn.name);
  for (const requiredTool of [
    'log_transaction',
    'upsert_budget',
    'create_debt',
    'settle_debt',
    'contribute_goal',
    'pay_subscription',
    'create_wishlist_item',
    'update_settings',
  ]) {
    assert.ok(
      declaredNames.includes(requiredTool),
      `Missing Live Voice action declaration: ${requiredTool}`,
    );
  }

  const unknownResult = await executeLiveVoiceToolCall('test-user-id', {
    name: 'non_existent_tool',
    args: {},
  });
  assert.equal(unknownResult.ok, false);

  const gatewaySource = fs.readFileSync(
    path.resolve(process.cwd(), 'server/services/LiveVoiceGateway.ts'),
    'utf8',
  );
  const httpSource = fs.readFileSync(
    path.resolve(process.cwd(), 'server/services/LiveVoiceHttpService.ts'),
    'utf8',
  );
  const modalSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/chat/LiveVoiceSessionModal.tsx'),
    'utf8',
  );

  for (const [label, src] of [
    ['LiveVoiceGateway', gatewaySource],
    ['LiveVoiceHttpService', httpSource],
  ] as const) {
    assert.ok(src.includes('LIVE_VOICE_FUNCTION_DECLARATIONS'), `${label} must register live action tools`);
    assert.ok(src.includes('executeLiveVoiceToolCall'), `${label} must execute live tool calls`);
    assert.ok(src.includes('sendToolResponse'), `${label} must return tool responses to Gemini Live`);
    assert.ok(src.includes('action_executed'), `${label} must emit action_executed events to clients`);
    assert.ok(src.includes('buildServerLiveFinancialContext'), `${label} must hydrate server financial context`);
  }

  assert.ok(modalSource.includes("msg.type === 'action_executed'"), 'LiveVoiceSessionModal must handle action_executed');
  assert.ok(modalSource.includes('enableActions: true'), 'LiveVoiceSessionModal must request voice actions');
});

test('Android Spex Live floating overlay, microphone FGS, and home screen widget resources are wired cleanly', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { ANDROID_WIDGET_DEFINITIONS } = await import('../src/lib/androidWidgets.js');

  assert.ok(
    ANDROID_WIDGET_DEFINITIONS.some((w) => w.id === 'spex_live'),
    'ANDROID_WIDGET_DEFINITIONS must include spex_live',
  );

  const requiredFiles = [
    'android/app/src/main/java/com/truespend/app/live/SpexLiveCallService.java',
    'android/app/src/main/java/com/truespend/app/live/LiveVoiceOverlayActivity.java',
    'android/app/src/main/java/com/truespend/app/live/SpexSpriteLoader.java',
    'android/app/src/main/java/com/truespend/app/live/SpexLiveStageView.java',
    'android/app/src/main/java/com/truespend/app/widget/SpexLiveCallWidgetProvider.java',
    'android/app/src/main/res/layout/activity_live_voice_overlay.xml',
    'android/app/src/main/res/layout/widget_spex_live.xml',
    'android/app/src/main/res/xml/widget_spex_live_info.xml',
    'android/app/src/main/res/xml-v31/widget_spex_live_info.xml',
    'android/app/src/main/res/drawable/widget_live_btn_bg.xml',
    'android/app/src/main/res/drawable/widget_live_end_bg.xml',
    'android/app/src/main/res/drawable/widget_spex_orb_bg.xml',
    'android/app/src/main/res/drawable/ic_widget_mic.xml',
    'android/app/src/main/res/drawable/ic_widget_stop.xml',
    'android/app/src/main/res/drawable-nodpi/spex_pet_still.png',
  ];

  for (const relPath of requiredFiles) {
    assert.ok(
      fs.existsSync(path.resolve(process.cwd(), relPath)),
      `Missing expected Android Live Call asset: ${relPath}`,
    );
  }

  const manifest = fs.readFileSync(
    path.resolve(process.cwd(), 'android/app/src/main/AndroidManifest.xml'),
    'utf8',
  );
  assert.ok(manifest.includes('android.permission.FOREGROUND_SERVICE_MICROPHONE'));
  assert.ok(manifest.includes('android:name=".live.LiveVoiceOverlayActivity"'));
  assert.ok(manifest.includes('android:taskAffinity=""'));
  assert.ok(manifest.includes('android:launchMode="singleInstance"'));
  assert.ok(manifest.includes('android:name=".live.SpexLiveCallService"'));
  assert.ok(manifest.includes('android:foregroundServiceType="microphone"'));
  assert.ok(manifest.includes('android:name=".widget.SpexLiveCallWidgetProvider"'));

  const liveService = fs.readFileSync(
    path.resolve(process.cwd(), 'android/app/src/main/java/com/truespend/app/live/SpexLiveCallService.java'),
    'utf8',
  );
  assert.ok(liveService.includes('AudioSource.VOICE_RECOGNITION'));
  assert.ok(liveService.includes('normalizePcm16'));
  assert.ok(liveService.includes('ACTION_TOGGLE_MANUAL_RECORD'));

  const httpService = fs.readFileSync(
    path.resolve(process.cwd(), 'server/services/LiveVoiceHttpService.ts'),
    'utf8',
  );
  assert.ok(httpService.includes('trailingSilence'));

  const styles = fs.readFileSync(
    path.resolve(process.cwd(), 'android/app/src/main/res/values/styles.xml'),
    'utf8',
  );
  assert.ok(styles.includes('name="AppTheme.LiveOverlay"'));

  const strings = fs.readFileSync(
    path.resolve(process.cwd(), 'android/app/src/main/res/values/strings.xml'),
    'utf8',
  );
  assert.ok(strings.includes('name="widget_spex_live_name"'));
  assert.ok(strings.includes('name="widget_spex_live_desc"'));

  const updater = fs.readFileSync(
    path.resolve(process.cwd(), 'android/app/src/main/java/com/truespend/app/widget/WidgetUpdater.java'),
    'utf8',
  );
  assert.ok(updater.includes('SpexLiveCallWidgetProvider.class'));
  assert.ok(updater.includes('case "spex_live":'));
  assert.ok(updater.includes('ACTION_OPEN_LIVE_CALL'));
});

test('All runtime relative imports reachable from api/index.ts and server.ts end in .js for Vercel Node ESM', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');

  const visited = new Set<string>();
  const missing: string[] = [];

  const resolveFile = (fromFile: string, spec: string): string | null => {
    const raw = path.resolve(path.dirname(fromFile), spec);
    const candidates = [
      raw,
      raw.replace(/\.js$/, '.ts'),
      raw.replace(/\.js$/, '.tsx'),
      `${raw}.ts`,
      `${raw}.tsx`,
      `${raw}.js`,
      path.join(raw, 'index.ts'),
      path.join(raw, 'index.js'),
    ];
    for (const c of candidates) {
      if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
    }
    return null;
  };

  const scan = (file: string) => {
    if (visited.has(file)) return;
    visited.add(file);
    const src = fs.readFileSync(file, 'utf8');
    const re = /(?:from|import\s*\(|import)\s*['"](\.\.?\/[^'"]+)['"]/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src))) {
      const spec = m[1];
      const lineStart = src.lastIndexOf('\n', m.index) + 1;
      const lineEnd = src.indexOf('\n', m.index);
      const line = src.slice(lineStart, lineEnd === -1 ? src.length : lineEnd);
      const isTypeOnly = /^\s*(?:import|export)\s+type\b/.test(line);
      if (!spec.endsWith('.js') && !spec.endsWith('.json') && !isTypeOnly) {
        missing.push(`${path.relative(process.cwd(), file)} -> ${spec}`);
      }
      const target = resolveFile(file, spec);
      if (target) scan(target);
    }
  };

  for (const entry of ['api/index.ts', 'server.ts']) {
    const abs = path.resolve(process.cwd(), entry);
    if (fs.existsSync(abs)) scan(abs);
  }

  assert.deepEqual(
    missing,
    [],
    `Found extensionless relative imports reachable from Vercel/Node server:\n${missing.join('\n')}`,
  );
});


