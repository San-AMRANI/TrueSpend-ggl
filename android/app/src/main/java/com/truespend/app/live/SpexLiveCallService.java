package com.truespend.app.live;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.AudioTrack;
import android.media.MediaRecorder;
import android.media.audiofx.NoiseSuppressor;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.text.TextUtils;
import android.util.Base64;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;

import com.truespend.app.R;
import com.truespend.app.notification.SecureSessionStore;
import com.truespend.app.widget.WidgetRefreshWorker;
import com.truespend.app.widget.WidgetUpdater;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

import okhttp3.Call;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;

public class SpexLiveCallService extends Service {
    public static final String ACTION_START = "com.truespend.app.live.ACTION_START";
    public static final String ACTION_STOP = "com.truespend.app.live.ACTION_STOP";
    public static final String ACTION_TOGGLE_MUTE = "com.truespend.app.live.ACTION_TOGGLE_MUTE";
    public static final String ACTION_TOGGLE_MANUAL_RECORD = "com.truespend.app.live.ACTION_TOGGLE_MANUAL_RECORD";
    public static final String ACTION_INTERRUPT = "com.truespend.app.live.ACTION_INTERRUPT";
    public static final String ACTION_SEND_TEXT = "com.truespend.app.live.ACTION_SEND_TEXT";
    public static final String ACTION_CYCLE_VOICE = "com.truespend.app.live.ACTION_CYCLE_VOICE";
    public static final String EXTRA_TEXT_PROMPT = "extra_text_prompt";

    private static final String CHANNEL_ID = "truespend_live_call_channel";
    private static final int NOTIFICATION_ID = 49102;
    private static final String DEFAULT_API_BASE_URL = "https://true-spend-ggl.vercel.app";
    private static final String PREFS_LIVE = "truespend_live_voice_prefs";
    private static final String KEY_VOICE_NAME = "voice_name";
    private static final MediaType JSON_MEDIA = MediaType.parse("application/json; charset=utf-8");

    private static final int INPUT_SAMPLE_RATE = 16000;
    private static final int OUTPUT_SAMPLE_RATE = 24000;
    private static final double VAD_MIN_START_RMS = 0.009;
    private static final double VAD_MIN_KEEP_RMS = 0.006;
    private static final long VAD_SILENCE_MS = 850L;
    private static final long VAD_MAX_UTTERANCE_MS = 18_000L;
    private static final int VAD_PRE_ROLL_FRAMES = 8;

    public static final String[] VOICES = new String[] {
        "Zephyr", "Kore", "Puck", "Fenrir", "Charon", "Aoede", "Orus"
    };

    public static final class LiveCallState {
        public final boolean active;
        public final String status; // idle, listening, hearing, thinking, speaking, muted, error
        public final boolean muted;
        public final boolean manualRecording;
        public final long callStartedAtMs;
        public final String voiceName;
        public final String userCaption;
        public final String assistantCaption;
        public final String lastActionSummary;
        public final boolean lastActionOk;
        public final String errorMessage;

        public LiveCallState(
            boolean active,
            String status,
            boolean muted,
            boolean manualRecording,
            long callStartedAtMs,
            String voiceName,
            String userCaption,
            String assistantCaption,
            String lastActionSummary,
            boolean lastActionOk,
            String errorMessage
        ) {
            this.active = active;
            this.status = status;
            this.muted = muted;
            this.manualRecording = manualRecording;
            this.callStartedAtMs = callStartedAtMs;
            this.voiceName = voiceName;
            this.userCaption = userCaption;
            this.assistantCaption = assistantCaption;
            this.lastActionSummary = lastActionSummary;
            this.lastActionOk = lastActionOk;
            this.errorMessage = errorMessage;
        }
    }

    public interface StateListener {
        void onStateChanged(LiveCallState state);
        void onMicLevelChanged(int levelPercent);
    }

    private static volatile LiveCallState currentState = new LiveCallState(
        false, "idle", false, false, 0L, "Zephyr", "", "", "", true, ""
    );
    private static volatile StateListener listener;
    private static final Handler mainHandler = new Handler(Looper.getMainLooper());

    public static LiveCallState getCurrentState() {
        return currentState;
    }

    public static boolean isCallActive() {
        return currentState.active;
    }

    public static void setStateListener(@Nullable StateListener newListener) {
        listener = newListener;
        if (newListener != null) {
            final LiveCallState snap = currentState;
            mainHandler.post(() -> {
                StateListener current = listener;
                if (current != null) current.onStateChanged(snap);
            });
        }
    }

    private final AtomicBoolean running = new AtomicBoolean(false);
    private final AtomicBoolean muted = new AtomicBoolean(false);
    private final AtomicBoolean manualCapturing = new AtomicBoolean(false);
    private final AtomicBoolean manualFinishRequested = new AtomicBoolean(false);
    private final AtomicBoolean turnBusy = new AtomicBoolean(false);
    private final AtomicBoolean playingAudio = new AtomicBoolean(false);
    private volatile long lastPlaybackEndedAtMs = 0L;

    private final Object trackLock = new Object();
    private AudioTrack audioTrack;
    private AudioRecord audioRecord;
    private NoiseSuppressor noiseSuppressor;
    private Thread micThread;

    private final ExecutorService turnExecutor = Executors.newSingleThreadExecutor();
    private OkHttpClient httpClient;
    private volatile Call activeHttpCall;

    private final List<JSONObject> turnHistory = new ArrayList<>();
    private volatile long callStartedAtMs = 0L;
    private volatile String voiceName = "Zephyr";
    private volatile String userCaption = "";
    private volatile String assistantCaption = "";
    private volatile String lastActionSummary = "";
    private volatile boolean lastActionOk = true;
    private volatile String errorMessage = "";
    private volatile String statusLabel = "idle";

    @Override
    public void onCreate() {
        super.onCreate();
        voiceName = loadSavedVoiceName(this);
        httpClient = new OkHttpClient.Builder()
            .connectTimeout(20, TimeUnit.SECONDS)
            .readTimeout(65, TimeUnit.SECONDS)
            .writeTimeout(25, TimeUnit.SECONDS)
            .build();
        ensureNotificationChannel();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : ACTION_START;
        if (ACTION_STOP.equals(action)) {
            stopLiveSession();
            stopSelf();
            return START_NOT_STICKY;
        }
        if (ACTION_TOGGLE_MUTE.equals(action)) {
            boolean nextMuted = !muted.get();
            muted.set(nextMuted);
            if (nextMuted) {
                manualCapturing.set(false);
                manualFinishRequested.set(false);
            }
            if (!turnBusy.get() && !playingAudio.get()) {
                statusLabel = nextMuted ? "muted" : "listening";
            }
            publishStateAndNotification();
            return START_STICKY;
        }
        if (ACTION_TOGGLE_MANUAL_RECORD.equals(action)) {
            if (!running.get()) {
                if (!startForegroundAndMic()) {
                    return START_NOT_STICKY;
                }
            }
            if (turnBusy.get() || playingAudio.get()) {
                interruptActiveTurn();
            }
            if (muted.get()) {
                muted.set(false);
            }
            if (manualCapturing.get() || "hearing".equals(statusLabel)) {
                manualFinishRequested.set(true);
            } else {
                manualFinishRequested.set(false);
                manualCapturing.set(true);
                errorMessage = "";
                statusLabel = "hearing";
                publishStateAndNotification();
            }
            return START_STICKY;
        }
        if (ACTION_INTERRUPT.equals(action)) {
            interruptActiveTurn();
            return START_STICKY;
        }
        if (ACTION_CYCLE_VOICE.equals(action)) {
            cycleVoice();
            return START_STICKY;
        }
        if (ACTION_SEND_TEXT.equals(action)) {
            String text = intent != null ? intent.getStringExtra(EXTRA_TEXT_PROMPT) : null;
            if (!running.get()) {
                if (!startForegroundAndMic()) {
                    return START_NOT_STICKY;
                }
            }
            if (!TextUtils.isEmpty(text)) {
                dispatchTextTurn(text.trim());
            }
            return START_STICKY;
        }

        if (!running.get()) {
            if (!startForegroundAndMic()) {
                stopSelf();
                return START_NOT_STICKY;
            }
        } else {
            publishStateAndNotification();
        }
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        stopLiveSession();
        turnExecutor.shutdownNow();
        super.onDestroy();
    }

    private boolean startForegroundAndMic() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
            != PackageManager.PERMISSION_GRANTED) {
            errorMessage = "Microphone permission is required for Spex Live.";
            statusLabel = "error";
            publishState(false);
            return false;
        }

        try {
            Notification notification = buildNotification("Listening — speak to Spex");
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                ServiceCompat.startForeground(
                    this,
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                );
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } catch (Exception e) {
            errorMessage = "Unable to start microphone call service.";
            statusLabel = "error";
            publishState(false);
            return false;
        }

        errorMessage = "";
        lastActionSummary = "";
        userCaption = "";
        assistantCaption = "";
        callStartedAtMs = System.currentTimeMillis();
        muted.set(false);
        running.set(true);
        statusLabel = "listening";
        publishStateAndNotification();
        startMicCaptureLoop();
        return true;
    }

    private void stopLiveSession() {
        running.set(false);
        callStartedAtMs = 0L;
        manualCapturing.set(false);
        manualFinishRequested.set(false);
        cancelActiveHttpCall();
        stopAndReleaseAudioTrack();
        stopAndReleaseAudioRecord();
        turnBusy.set(false);
        playingAudio.set(false);
        statusLabel = "idle";
        publishMicLevel(0);
        publishState(false);
        try {
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        } catch (Exception ignored) {}
    }

    private void interruptActiveTurn() {
        manualCapturing.set(false);
        manualFinishRequested.set(false);
        cancelActiveHttpCall();
        flushAudioTrack();
        playingAudio.set(false);
        turnBusy.set(false);
        lastPlaybackEndedAtMs = System.currentTimeMillis();
        statusLabel = muted.get() ? "muted" : "listening";
        publishStateAndNotification();
    }

    private void cycleVoice() {
        int idx = 0;
        for (int i = 0; i < VOICES.length; i++) {
            if (VOICES[i].equalsIgnoreCase(voiceName)) {
                idx = i;
                break;
            }
        }
        voiceName = VOICES[(idx + 1) % VOICES.length];
        saveVoiceName(this, voiceName);
        publishStateAndNotification();
    }

    private AudioRecord createBestAudioRecord(int bufferSize) throws SecurityException {
        int[] sources = new int[] {
            MediaRecorder.AudioSource.VOICE_RECOGNITION,
            MediaRecorder.AudioSource.MIC
        };
        for (int source : sources) {
            AudioRecord candidate = null;
            try {
                candidate = new AudioRecord(
                    source,
                    INPUT_SAMPLE_RATE,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                    bufferSize
                );
                if (candidate.getState() == AudioRecord.STATE_INITIALIZED) {
                    return candidate;
                }
                candidate.release();
            } catch (SecurityException se) {
                if (candidate != null) {
                    try { candidate.release(); } catch (Exception ignored) {}
                }
                throw se;
            } catch (Exception ignored) {
                if (candidate != null) {
                    try { candidate.release(); } catch (Exception ignored2) {}
                }
            }
        }
        return null;
    }

    private static byte[] normalizePcm16(byte[] pcmBytes) {
        if (pcmBytes == null || pcmBytes.length < 2) return pcmBytes;
        int sampleCount = pcmBytes.length / 2;
        int maxAbs = 0;
        for (int i = 0; i < sampleCount; i++) {
            int lo = pcmBytes[i * 2] & 0xFF;
            int hi = pcmBytes[i * 2 + 1];
            short s = (short) ((hi << 8) | lo);
            int abs = Math.abs((int) s);
            if (abs > maxAbs) maxAbs = abs;
        }
        // Only gently boost quiet handheld recordings (target peak ~18000, max gain 3.5x)
        if (maxAbs <= 120 || maxAbs >= 13000) return pcmBytes;
        double gain = Math.min(3.5, 18000.0 / (double) maxAbs);
        byte[] out = new byte[pcmBytes.length];
        for (int i = 0; i < sampleCount; i++) {
            int lo = pcmBytes[i * 2] & 0xFF;
            int hi = pcmBytes[i * 2 + 1];
            short s = (short) ((hi << 8) | lo);
            int boosted = (int) Math.round(s * gain);
            if (boosted > 32767) boosted = 32767;
            if (boosted < -32768) boosted = -32768;
            out[i * 2] = (byte) (boosted & 0xFF);
            out[i * 2 + 1] = (byte) ((boosted >> 8) & 0xFF);
        }
        return out;
    }

    private void startMicCaptureLoop() {
        stopAndReleaseAudioRecord();
        micThread = new Thread(() -> {
            int minBuf = AudioRecord.getMinBufferSize(
                INPUT_SAMPLE_RATE,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT
            );
            int bufferSize = Math.max(minBuf * 2, 6400);
            AudioRecord record;
            try {
                record = createBestAudioRecord(bufferSize);
            } catch (SecurityException se) {
                errorMessage = "Microphone access denied.";
                statusLabel = "error";
                running.set(false);
                publishState(false);
                return;
            }

            if (record == null || record.getState() != AudioRecord.STATE_INITIALIZED) {
                errorMessage = "Could not initialize device microphone.";
                statusLabel = "error";
                running.set(false);
                publishState(false);
                return;
            }

            audioRecord = record;
            try {
                int sessionId = record.getAudioSessionId();
                if (NoiseSuppressor.isAvailable()) {
                    noiseSuppressor = NoiseSuppressor.create(sessionId);
                    if (noiseSuppressor != null) noiseSuppressor.setEnabled(true);
                }
            } catch (Exception ignored) {}

            try {
                record.startRecording();
            } catch (Exception e) {
                errorMessage = "Unable to start microphone recording.";
                statusLabel = "error";
                running.set(false);
                publishState(false);
                stopAndReleaseAudioRecord();
                return;
            }

            // 640 samples = 40ms frames at 16kHz (1280 bytes PCM16 LE)
            short[] frameShorts = new short[640];
            Deque<byte[]> preRoll = new ArrayDeque<>();
            ByteArrayOutputStream speechBuffer = new ByteArrayOutputStream();
            boolean vadActive = false;
            long speechStartMs = 0L;
            long lastVoiceMs = 0L;
            double noiseFloor = 0.004;
            long lastMeterPushMs = 0L;

            while (running.get()) {
                int read = record.read(frameShorts, 0, frameShorts.length);
                if (read <= 0) continue;

                boolean isAudioBusy =
                    turnBusy.get()
                    || playingAudio.get()
                    || (System.currentTimeMillis() - lastPlaybackEndedAtMs) < 350L;

                if (muted.get() || isAudioBusy) {
                    if (vadActive) {
                        vadActive = false;
                        speechBuffer.reset();
                    }
                    manualCapturing.set(false);
                    manualFinishRequested.set(false);
                    preRoll.clear();
                    long nowMuted = System.currentTimeMillis();
                    if ((nowMuted - lastMeterPushMs) >= 120L) {
                        lastMeterPushMs = nowMuted;
                        publishMicLevel(0);
                    }
                    continue;
                }

                double sumSq = 0.0;
                byte[] frameBytes = new byte[read * 2];
                for (int i = 0; i < read; i++) {
                    short s = frameShorts[i];
                    double norm = s / 32768.0;
                    sumSq += norm * norm;
                    frameBytes[i * 2] = (byte) (s & 0xFF);
                    frameBytes[i * 2 + 1] = (byte) ((s >> 8) & 0xFF);
                }
                double rms = Math.sqrt(sumSq / read);
                long now = System.currentTimeMillis();

                if ((now - lastMeterPushMs) >= 90L) {
                    lastMeterPushMs = now;
                    int meterPct = Math.min(100, (int) Math.round(Math.sqrt(rms) * 270.0));
                    publishMicLevel(meterPct);
                }

                double startThreshold = Math.max(VAD_MIN_START_RMS, noiseFloor * 2.5);
                double keepThreshold = Math.max(VAD_MIN_KEEP_RMS, noiseFloor * 1.8);
                boolean isManual = manualCapturing.get();

                if (isManual && !vadActive) {
                    vadActive = true;
                    speechStartMs = now;
                    lastVoiceMs = now;
                    speechBuffer.reset();
                    for (byte[] chunk : preRoll) {
                        speechBuffer.write(chunk, 0, chunk.length);
                    }
                    preRoll.clear();
                }

                if (vadActive) {
                    speechBuffer.write(frameBytes, 0, frameBytes.length);
                    if (rms >= keepThreshold) {
                        lastVoiceMs = now;
                    }

                    boolean forceSend = manualFinishRequested.getAndSet(false);
                    boolean hitMaxLen = (now - speechStartMs) >= VAD_MAX_UTTERANCE_MS;
                    boolean hitAutoSilence = !isManual && (now - lastVoiceMs) >= VAD_SILENCE_MS;

                    if (forceSend || hitMaxLen || hitAutoSilence) {
                        byte[] pcm = speechBuffer.toByteArray();
                        vadActive = false;
                        manualCapturing.set(false);
                        speechBuffer.reset();
                        if (pcm.length >= 2400) {
                            dispatchAudioTurn(normalizePcm16(pcm));
                        } else {
                            statusLabel = muted.get() ? "muted" : "listening";
                            publishStateAndNotification();
                        }
                    }
                } else if (rms >= startThreshold) {
                    vadActive = true;
                    speechStartMs = now;
                    lastVoiceMs = now;
                    speechBuffer.reset();
                    for (byte[] chunk : preRoll) {
                        speechBuffer.write(chunk, 0, chunk.length);
                    }
                    preRoll.clear();
                    speechBuffer.write(frameBytes, 0, frameBytes.length);
                    if (!"hearing".equals(statusLabel)) {
                        statusLabel = "hearing";
                        publishStateAndNotification();
                    }
                } else {
                    // Adapt ambient noise floor gently during silence
                    noiseFloor = Math.max(0.0015, Math.min(0.015, noiseFloor * 0.94 + rms * 0.06));
                    preRoll.addLast(frameBytes);
                    while (preRoll.size() > VAD_PRE_ROLL_FRAMES) {
                        preRoll.removeFirst();
                    }
                }
            }

            publishMicLevel(0);
            stopAndReleaseAudioRecord();
        }, "SpexLiveMicThread");
        micThread.start();
    }

    private void dispatchAudioTurn(final byte[] pcmBytes) {
        if (!running.get() || !turnBusy.compareAndSet(false, true)) return;
        errorMessage = "";
        statusLabel = "thinking";
        publishStateAndNotification();
        turnExecutor.execute(() -> executeLiveTurn(pcmBytes, null));
    }

    private void dispatchTextTurn(final String promptText) {
        if (!running.get()) return;
        interruptActiveTurn();
        if (!turnBusy.compareAndSet(false, true)) return;
        errorMessage = "";
        userCaption = promptText;
        assistantCaption = "";
        statusLabel = "thinking";
        publishStateAndNotification();
        turnExecutor.execute(() -> executeLiveTurn(null, promptText));
    }

    private void executeLiveTurn(@Nullable byte[] pcmBytes, @Nullable String textPrompt) {
        StringBuilder userTurnAcc = new StringBuilder(textPrompt != null ? textPrompt : "");
        StringBuilder assistantTurnAcc = new StringBuilder();
        boolean receivedOutputTranscript = false;
        boolean executedAnyAction = false;

        try {
            SharedPreferences session = SecureSessionStore.open(getApplicationContext());
            String accessToken = session.getString("accessToken", "");
            String refreshToken = session.getString("refreshToken", "");
            String apiBaseUrl = session.getString("apiBaseUrl", "");
            if (TextUtils.isEmpty(apiBaseUrl)) apiBaseUrl = DEFAULT_API_BASE_URL;
            String normalizedBase = apiBaseUrl.replaceAll("/+$", "");

            if (TextUtils.isEmpty(accessToken) && !TextUtils.isEmpty(refreshToken)) {
                accessToken = SecureSessionStore.refreshAccessTokenLocked(httpClient, normalizedBase, "", session);
            }
            if (TextUtils.isEmpty(accessToken)) {
                errorMessage = "Please sign in to TrueSpend first.";
                statusLabel = "error";
                publishStateAndNotification();
                return;
            }

            JSONObject payload = new JSONObject();
            if (pcmBytes != null && pcmBytes.length > 0) {
                payload.put("audioBase64", Base64.encodeToString(pcmBytes, Base64.NO_WRAP));
                payload.put("audioMimeType", "audio/pcm;rate=16000");
            }
            if (!TextUtils.isEmpty(textPrompt)) {
                payload.put("text", textPrompt);
            }
            payload.put("voiceName", voiceName);
            payload.put("enableActions", true);
            payload.put("hydrateServerContext", true);

            JSONArray histArr = new JSONArray();
            synchronized (turnHistory) {
                int start = Math.max(0, turnHistory.size() - 6);
                for (int i = start; i < turnHistory.size(); i++) {
                    histArr.put(turnHistory.get(i));
                }
            }
            payload.put("history", histArr);

            Response response = openTurnRequest(normalizedBase, accessToken, payload.toString());
            if (response != null && response.code() == 401 && !TextUtils.isEmpty(refreshToken)) {
                try { response.close(); } catch (Exception ignored) {}
                String refreshed = SecureSessionStore.refreshAccessTokenLocked(httpClient, normalizedBase, accessToken, session);
                if (!TextUtils.isEmpty(refreshed)) {
                    response = openTurnRequest(normalizedBase, refreshed, payload.toString());
                } else {
                    response = null;
                }
            }

            if (response == null) {
                errorMessage = "Session expired. Please open TrueSpend to sign in again.";
                statusLabel = "error";
                publishStateAndNotification();
                return;
            }

            try (Response activeResp = response) {
                if (!activeResp.isSuccessful() || activeResp.body() == null) {
                    errorMessage = "Live call request failed (" + activeResp.code() + ").";
                    statusLabel = "error";
                    publishStateAndNotification();
                    return;
                }

                BufferedReader reader = new BufferedReader(
                    new InputStreamReader(activeResp.body().byteStream(), StandardCharsets.UTF_8)
                );
                String line;
                while (running.get() && (line = reader.readLine()) != null) {
                    if (!line.startsWith("data:")) continue;
                    String rawJson = line.substring(5).trim();
                    if (TextUtils.isEmpty(rawJson) || "[DONE]".equals(rawJson)) continue;

                    JSONObject evt;
                    try {
                        evt = new JSONObject(rawJson);
                    } catch (Exception ignored) {
                        continue;
                    }

                    String type = evt.optString("type", "");
                    if ("input_transcript".equals(type)) {
                        String frag = evt.optString("text", "");
                        if (!TextUtils.isEmpty(frag)) {
                            appendTranscript(userTurnAcc, frag);
                            userCaption = userTurnAcc.toString().trim();
                            publishStateAndNotification();
                        }
                    } else if ("output_transcript".equals(type)) {
                        String frag = evt.optString("text", "");
                        if (!TextUtils.isEmpty(frag)) {
                            receivedOutputTranscript = true;
                            appendTranscript(assistantTurnAcc, frag);
                            assistantCaption = assistantTurnAcc.toString().trim();
                            publishStateAndNotification();
                        }
                    } else if ("text".equals(type) && !receivedOutputTranscript) {
                        String frag = evt.optString("text", "");
                        if (!TextUtils.isEmpty(frag)) {
                            appendTranscript(assistantTurnAcc, frag);
                            assistantCaption = assistantTurnAcc.toString().trim();
                            publishStateAndNotification();
                        }
                    } else if ("action_executed".equals(type)) {
                        lastActionOk = evt.optBoolean("ok", true);
                        String summary = evt.optString("summary", "");
                        if (TextUtils.isEmpty(summary)) {
                            summary = lastActionOk ? "Action completed in TrueSpend" : evt.optString("error", "Action failed");
                        }
                        lastActionSummary = summary;
                        if (lastActionOk) {
                            executedAnyAction = true;
                        }
                        publishStateAndNotification();
                    } else if ("error".equals(type)) {
                        errorMessage = evt.optString("error", "Live voice call error.");
                        statusLabel = "error";
                        publishStateAndNotification();
                    }

                    String audioB64 = evt.optString("audio", "");
                    if (!TextUtils.isEmpty(audioB64)) {
                        if (!"speaking".equals(statusLabel)) {
                            statusLabel = "speaking";
                            publishStateAndNotification();
                        }
                        writePcmChunkToTrack(audioB64);
                    }
                }
            }

            if (userTurnAcc.length() > 0 || assistantTurnAcc.length() > 0) {
                synchronized (turnHistory) {
                    if (userTurnAcc.length() > 0) {
                        JSONObject u = new JSONObject();
                        u.put("role", "user");
                        u.put("text", userTurnAcc.toString().trim());
                        turnHistory.add(u);
                    }
                    if (assistantTurnAcc.length() > 0) {
                        JSONObject a = new JSONObject();
                        a.put("role", "assistant");
                        a.put("text", assistantTurnAcc.toString().trim());
                        turnHistory.add(a);
                    }
                    while (turnHistory.size() > 10) {
                        turnHistory.remove(0);
                    }
                }
            }

            if (executedAnyAction) {
                WidgetRefreshWorker.enqueueImmediateRefresh(getApplicationContext());
            }
        } catch (Exception e) {
            if (running.get() && !Thread.currentThread().isInterrupted()) {
                String msg = e.getMessage();
                if (msg == null || !msg.toLowerCase().contains("canceled")) {
                    errorMessage = "Connection interrupted. Speak again to retry.";
                    statusLabel = "error";
                }
            }
        } finally {
            activeHttpCall = null;
            playingAudio.set(false);
            lastPlaybackEndedAtMs = System.currentTimeMillis();
            turnBusy.set(false);
            if (running.get() && !"error".equals(statusLabel)) {
                statusLabel = muted.get() ? "muted" : "listening";
            }
            publishStateAndNotification();
        }
    }

    private Response openTurnRequest(String normalizedBase, String accessToken, String jsonBody) throws Exception {
        Request req = new Request.Builder()
            .url(normalizedBase + "/api/chat/live-turn")
            .post(RequestBody.create(jsonBody, JSON_MEDIA))
            .header("Authorization", "Bearer " + accessToken)
            .header("Accept", "text/event-stream")
            .header("X-Client-Platform", "capacitor")
            .build();
        Call call = httpClient.newCall(req);
        activeHttpCall = call;
        return call.execute();
    }

    private void cancelActiveHttpCall() {
        Call call = activeHttpCall;
        activeHttpCall = null;
        if (call != null) {
            try { call.cancel(); } catch (Exception ignored) {}
        }
    }

    private void writePcmChunkToTrack(String base64Audio) {
        if (!running.get()) return;
        byte[] raw;
        try {
            raw = Base64.decode(base64Audio, Base64.DEFAULT);
        } catch (Exception ignored) {
            return;
        }
        if (raw == null || raw.length < 2) return;

        int offset = 0;
        int length = raw.length;
        // Strip optional RIFF/WAVE header if present
        if (raw.length > 44 && raw[0] == 'R' && raw[1] == 'I' && raw[2] == 'F' && raw[3] == 'F') {
            offset = 44;
            length = raw.length - 44;
        }
        length -= (length % 2);
        if (length <= 0) return;

        synchronized (trackLock) {
            if (!running.get()) return;
            if (audioTrack == null || audioTrack.getState() != AudioTrack.STATE_INITIALIZED) {
                int minBuf = AudioTrack.getMinBufferSize(
                    OUTPUT_SAMPLE_RATE,
                    AudioFormat.CHANNEL_OUT_MONO,
                    AudioFormat.ENCODING_PCM_16BIT
                );
                audioTrack = new AudioTrack.Builder()
                    .setAudioAttributes(
                        new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                            .build()
                    )
                    .setAudioFormat(
                        new AudioFormat.Builder()
                            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                            .setSampleRate(OUTPUT_SAMPLE_RATE)
                            .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                            .build()
                    )
                    .setBufferSizeInBytes(Math.max(minBuf * 2, 9600))
                    .setTransferMode(AudioTrack.MODE_STREAM)
                    .build();
            }
            if (audioTrack.getPlayState() != AudioTrack.PLAYSTATE_PLAYING) {
                audioTrack.play();
            }
            playingAudio.set(true);
            audioTrack.write(raw, offset, length);
            lastPlaybackEndedAtMs = System.currentTimeMillis();
        }
    }

    private void flushAudioTrack() {
        synchronized (trackLock) {
            if (audioTrack != null) {
                try {
                    audioTrack.pause();
                    audioTrack.flush();
                } catch (Exception ignored) {}
            }
        }
    }

    private void stopAndReleaseAudioTrack() {
        synchronized (trackLock) {
            if (audioTrack != null) {
                try {
                    audioTrack.pause();
                    audioTrack.flush();
                    audioTrack.stop();
                    audioTrack.release();
                } catch (Exception ignored) {}
                audioTrack = null;
            }
        }
    }

    private void stopAndReleaseAudioRecord() {
        if (noiseSuppressor != null) {
            try { noiseSuppressor.release(); } catch (Exception ignored) {}
            noiseSuppressor = null;
        }
        if (audioRecord != null) {
            try {
                audioRecord.stop();
            } catch (Exception ignored) {}
            try {
                audioRecord.release();
            } catch (Exception ignored) {}
            audioRecord = null;
        }
    }

    private static void appendTranscript(StringBuilder acc, String incoming) {
        if (TextUtils.isEmpty(incoming)) return;
        String current = acc.toString();
        String trimmedCurrent = current.trim();
        String trimmedIncoming = incoming.trim();
        if (TextUtils.isEmpty(trimmedIncoming)) return;
        if (TextUtils.isEmpty(trimmedCurrent)) {
            acc.setLength(0);
            acc.append(trimmedIncoming);
            return;
        }
        if (trimmedIncoming.length() >= trimmedCurrent.length() && trimmedIncoming.startsWith(trimmedCurrent)) {
            acc.setLength(0);
            acc.append(trimmedIncoming);
            return;
        }
        char first = incoming.charAt(0);
        boolean startsWithPunct = first == ',' || first == '.' || first == ';' || first == ':'
            || first == '!' || first == '?' || first == '\'' || first == '"';
        boolean needsSpace = !startsWithPunct && !Character.isWhitespace(current.charAt(current.length() - 1))
            && !Character.isWhitespace(first);
        if (needsSpace) acc.append(' ');
        acc.append(incoming);
    }

    private void publishMicLevel(final int levelPercent) {
        StateListener current = listener;
        if (current == null) return;
        mainHandler.post(() -> {
            StateListener active = listener;
            if (active != null) active.onMicLevelChanged(levelPercent);
        });
    }

    private void publishStateAndNotification() {
        publishState(running.get());
        if (running.get()) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.notify(NOTIFICATION_ID, buildNotification(getNotificationSubtitle()));
            }
        }
    }

    private void publishState(boolean isActive) {
        final LiveCallState next = new LiveCallState(
            isActive,
            statusLabel,
            muted.get(),
            manualCapturing.get(),
            isActive ? callStartedAtMs : 0L,
            voiceName,
            userCaption,
            assistantCaption,
            lastActionSummary,
            lastActionOk,
            errorMessage
        );
        currentState = next;
        mainHandler.post(() -> {
            StateListener current = listener;
            if (current != null) current.onStateChanged(next);
        });
        WidgetUpdater.updateAllWidgets(getApplicationContext());
    }

    private String getNotificationSubtitle() {
        if ("speaking".equals(statusLabel)) return "Spex is speaking (" + voiceName + ")";
        if ("thinking".equals(statusLabel)) return "Spex is thinking…";
        if ("hearing".equals(statusLabel)) return "Hearing you…";
        if ("muted".equals(statusLabel)) return "Microphone muted · Tap to open";
        if ("error".equals(statusLabel) && !TextUtils.isEmpty(errorMessage)) return errorMessage;
        return "Listening — speak or run actions (" + voiceName + ")";
    }

    private void ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "Spex Live Voice Call",
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Active hands-free Spex Live voice call controls");
            channel.setShowBadge(false);
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.createNotificationChannel(channel);
            }
        }
    }

    private Notification buildNotification(String subtitle) {
        Intent openIntent = new Intent(this, LiveVoiceOverlayActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_ANIMATION);
        PendingIntent openPi = PendingIntent.getActivity(
            this,
            5101,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Intent muteIntent = new Intent(this, SpexLiveCallService.class);
        muteIntent.setAction(ACTION_TOGGLE_MUTE);
        PendingIntent mutePi = PendingIntent.getService(
            this,
            5102,
            muteIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Intent stopIntent = new Intent(this, SpexLiveCallService.class);
        stopIntent.setAction(ACTION_STOP);
        PendingIntent stopPi = PendingIntent.getService(
            this,
            5103,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_truespend)
            .setContentTitle("Spex Live Call")
            .setContentText(subtitle)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setContentIntent(openPi)
            .addAction(0, muted.get() ? "Unmute" : "Mute", mutePi)
            .addAction(0, "End Call", stopPi)
            .build();
    }

    private static String loadSavedVoiceName(Context context) {
        try {
            SharedPreferences prefs = context.getApplicationContext()
                .getSharedPreferences(PREFS_LIVE, Context.MODE_PRIVATE);
            String saved = prefs.getString(KEY_VOICE_NAME, "Zephyr");
            if (!TextUtils.isEmpty(saved)) return saved;
        } catch (Exception ignored) {}
        return "Zephyr";
    }

    private static void saveVoiceName(Context context, String name) {
        try {
            SharedPreferences prefs = context.getApplicationContext()
                .getSharedPreferences(PREFS_LIVE, Context.MODE_PRIVATE);
            prefs.edit().putString(KEY_VOICE_NAME, name).apply();
        } catch (Exception ignored) {}
    }
}
