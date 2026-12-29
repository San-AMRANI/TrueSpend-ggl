package com.truespend.app.live;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.widget.EditText;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.truespend.app.MainActivity;
import com.truespend.app.R;
import com.truespend.app.widget.WidgetUpdater;

import java.util.Locale;

public class LiveVoiceOverlayActivity extends AppCompatActivity implements SpexLiveCallService.StateListener {
    private static final int REQ_RECORD_AUDIO = 9411;

    private TextView statusBadge;
    private TextView statusHeadline;
    private TextView callMeta;
    private SpexLiveStageView spexStage;
    private TextView voiceChip;
    private TextView captionSpeaker;
    private TextView captionBody;
    private ScrollView captionScroll;
    private TextView actionBanner;
    private TextView errorBanner;
    private TextView btnTalk;
    private TextView btnMute;
    private TextView btnInterrupt;
    private EditText promptInput;

    private final Handler timerHandler = new Handler(Looper.getMainLooper());
    private long activeCallStartedAtMs = 0L;
    private String lastCelebratedAction = "";

    private final Runnable durationTicker = new Runnable() {
        @Override
        public void run() {
            updateCallDurationLabel();
            timerHandler.postDelayed(this, 1000L);
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        overridePendingTransition(0, 0);
        setContentView(R.layout.activity_live_voice_overlay);

        statusBadge = findViewById(R.id.live_status_badge);
        statusHeadline = findViewById(R.id.live_status_headline);
        callMeta = findViewById(R.id.live_call_meta);
        spexStage = findViewById(R.id.live_spex_stage);
        voiceChip = findViewById(R.id.live_voice_chip);
        captionSpeaker = findViewById(R.id.live_caption_speaker);
        captionBody = findViewById(R.id.live_caption_body);
        captionScroll = findViewById(R.id.live_caption_scroll);
        actionBanner = findViewById(R.id.live_action_banner);
        errorBanner = findViewById(R.id.live_error_banner);
        btnTalk = findViewById(R.id.btn_live_talk);
        btnMute = findViewById(R.id.btn_live_mute);
        btnInterrupt = findViewById(R.id.btn_live_interrupt);
        promptInput = findViewById(R.id.live_prompt_input);

        // Tap dimmed backdrop to minimize without ending the active call
        findViewById(R.id.live_overlay_backdrop).setOnClickListener(v -> finish());
        // Prevent taps inside the card from dismissing the overlay
        findViewById(R.id.live_overlay_card).setOnClickListener(v -> {});

        findViewById(R.id.btn_live_minimize).setOnClickListener(v -> finish());

        findViewById(R.id.btn_live_open_app).setOnClickListener(v -> {
            sendServiceAction(SpexLiveCallService.ACTION_STOP, null);
            Intent main = new Intent(this, MainActivity.class);
            main.setAction("com.truespend.app.WIDGET_ACTION." + WidgetUpdater.ACTION_OPEN_LIVE_CALL);
            main.putExtra(WidgetUpdater.EXTRA_WIDGET_ACTION, WidgetUpdater.ACTION_OPEN_LIVE_CALL);
            main.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            startActivity(main);
            finish();
        });

        voiceChip.setOnClickListener(v -> sendServiceAction(SpexLiveCallService.ACTION_CYCLE_VOICE, null));

        btnTalk.setOnClickListener(v -> sendServiceAction(SpexLiveCallService.ACTION_TOGGLE_MANUAL_RECORD, null));

        btnMute.setOnClickListener(v -> sendServiceAction(SpexLiveCallService.ACTION_TOGGLE_MUTE, null));

        btnInterrupt.setOnClickListener(v -> sendServiceAction(SpexLiveCallService.ACTION_INTERRUPT, null));

        findViewById(R.id.btn_live_end).setOnClickListener(v -> {
            sendServiceAction(SpexLiveCallService.ACTION_STOP, null);
            finish();
        });

        findViewById(R.id.btn_live_send).setOnClickListener(v -> submitTypedPrompt());
        promptInput.setOnEditorActionListener((v, actionId, event) -> {
            if (actionId == EditorInfo.IME_ACTION_SEND || actionId == EditorInfo.IME_ACTION_DONE) {
                submitTypedPrompt();
                return true;
            }
            return false;
        });

        ensureMicPermissionAndStart();
    }

    @Override
    protected void onStart() {
        super.onStart();
        SpexLiveCallService.setStateListener(this);
        timerHandler.removeCallbacks(durationTicker);
        timerHandler.post(durationTicker);
    }

    @Override
    protected void onStop() {
        timerHandler.removeCallbacks(durationTicker);
        SpexLiveCallService.setStateListener(null);
        super.onStop();
    }

    @Override
    public void finish() {
        super.finish();
        overridePendingTransition(0, 0);
    }

    private void updateCallDurationLabel() {
        if (callMeta == null) return;
        long startMs = activeCallStartedAtMs;
        if (startMs <= 0L) {
            callMeta.setText("Gemini Live · Ready");
            return;
        }
        long elapsedSec = Math.max(0L, (System.currentTimeMillis() - startMs) / 1000L);
        long mins = elapsedSec / 60L;
        long secs = elapsedSec % 60L;
        callMeta.setText(String.format(Locale.US, "Gemini Live · %02d:%02d", mins, secs));
    }

    private void submitTypedPrompt() {
        String text = promptInput.getText() != null ? promptInput.getText().toString().trim() : "";
        if (TextUtils.isEmpty(text)) return;
        promptInput.setText("");
        sendServiceAction(SpexLiveCallService.ACTION_SEND_TEXT, text);
    }

    private void ensureMicPermissionAndStart() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
            == PackageManager.PERMISSION_GRANTED) {
            if (!SpexLiveCallService.isCallActive()) {
                sendServiceAction(SpexLiveCallService.ACTION_START, null);
            }
        } else {
            ActivityCompat.requestPermissions(
                this,
                new String[] { Manifest.permission.RECORD_AUDIO },
                REQ_RECORD_AUDIO
            );
        }
    }

    @Override
    public void onRequestPermissionsResult(
        int requestCode,
        @NonNull String[] permissions,
        @NonNull int[] grantResults
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_RECORD_AUDIO) {
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                sendServiceAction(SpexLiveCallService.ACTION_START, null);
            } else {
                Toast.makeText(this, "Microphone permission is needed to talk with Spex.", Toast.LENGTH_SHORT).show();
                finish();
            }
        }
    }

    private void sendServiceAction(String action, String textPrompt) {
        Intent svc = new Intent(this, SpexLiveCallService.class);
        svc.setAction(action);
        if (textPrompt != null) {
            svc.putExtra(SpexLiveCallService.EXTRA_TEXT_PROMPT, textPrompt);
        }
        try {
            if (SpexLiveCallService.ACTION_START.equals(action)
                || ((SpexLiveCallService.ACTION_SEND_TEXT.equals(action)
                    || SpexLiveCallService.ACTION_TOGGLE_MANUAL_RECORD.equals(action))
                    && !SpexLiveCallService.isCallActive())) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    startForegroundService(svc);
                } else {
                    startService(svc);
                }
            } else {
                startService(svc);
            }
        } catch (Exception ignored) {}
    }

    @Override
    public void onMicLevelChanged(int levelPercent) {
        if (spexStage != null) {
            spexStage.setMicLevelPercent(levelPercent);
        }
    }

    @Override
    public void onStateChanged(SpexLiveCallService.LiveCallState state) {
        activeCallStartedAtMs = state.callStartedAtMs;
        updateCallDurationLabel();
        voiceChip.setText(state.voiceName);

        String stageStatus = state.status;
        if (state.manualRecording && !"thinking".equals(state.status) && !"speaking".equals(state.status)) {
            stageStatus = "hearing";
        } else if (state.muted && !"thinking".equals(state.status) && !"speaking".equals(state.status)) {
            stageStatus = "muted";
        }
        if (spexStage != null) {
            spexStage.setCallStatus(stageStatus);
        }

        String badgeText = "READY";
        int badgeBg = R.drawable.widget_pill_indigo;
        int badgeColor = ContextCompat.getColor(this, R.color.widget_indigo);
        String headline = "Listening — speak naturally";

        if ("speaking".equals(state.status)) {
            badgeText = "SPEAKING";
            badgeBg = R.drawable.widget_pill_indigo;
            badgeColor = ContextCompat.getColor(this, R.color.widget_indigo);
            headline = "Spex is speaking";
        } else if ("thinking".equals(state.status)) {
            badgeText = "THINKING";
            badgeBg = R.drawable.widget_pill_amber;
            badgeColor = ContextCompat.getColor(this, R.color.widget_amber);
            headline = "Spex is checking your finances…";
        } else if ("hearing".equals(state.status) || state.manualRecording) {
            badgeText = "HEARING";
            badgeBg = R.drawable.widget_pill_emerald;
            badgeColor = ContextCompat.getColor(this, R.color.widget_emerald);
            headline = state.manualRecording ? "Recording — tap Send when done" : "Hearing you…";
        } else if ("muted".equals(state.status) || state.muted) {
            badgeText = "MUTED";
            badgeBg = R.drawable.widget_pill_amber;
            badgeColor = ContextCompat.getColor(this, R.color.widget_amber);
            headline = "Microphone muted";
        } else if ("listening".equals(state.status)) {
            badgeText = "LIVE";
            badgeBg = R.drawable.widget_pill_emerald;
            badgeColor = ContextCompat.getColor(this, R.color.widget_emerald);
            headline = "Listening — speak naturally";
        } else if ("error".equals(state.status)) {
            badgeText = "NOTICE";
            badgeBg = R.drawable.widget_pill_rose;
            badgeColor = ContextCompat.getColor(this, R.color.widget_rose);
            headline = "Speak again or tap Talk";
        }

        statusBadge.setText(badgeText);
        statusBadge.setBackgroundResource(badgeBg);
        statusBadge.setTextColor(badgeColor);
        statusHeadline.setText(headline);

        boolean isHearing = "hearing".equals(state.status) || state.manualRecording;
        btnTalk.setText(isHearing ? "Send" : "Talk");
        btnTalk.setBackgroundResource(isHearing ? R.drawable.widget_pill_emerald : R.drawable.widget_live_btn_bg);
        btnTalk.setTextColor(isHearing ? ContextCompat.getColor(this, R.color.widget_emerald) : 0xFFFFFFFF);

        btnMute.setText(state.muted ? "Unmute" : "Mute");
        boolean showInterrupt = "speaking".equals(state.status) || "thinking".equals(state.status);
        btnInterrupt.setVisibility(showInterrupt ? View.VISIBLE : View.GONE);

        if (!TextUtils.isEmpty(state.assistantCaption)) {
            captionSpeaker.setText("Spex");
            captionBody.setText(state.assistantCaption);
        } else if (!TextUtils.isEmpty(state.userCaption)) {
            captionSpeaker.setText("You");
            captionBody.setText(state.userCaption);
        } else {
            captionSpeaker.setText("Try saying");
            captionBody.setText("“Log 120 dirhams groceries” · “What can I safely spend today?” · “Set dining budget to 1,200”");
        }
        captionScroll.post(() -> captionScroll.fullScroll(View.FOCUS_DOWN));

        if (!TextUtils.isEmpty(state.lastActionSummary)) {
            actionBanner.setVisibility(View.VISIBLE);
            actionBanner.setText((state.lastActionOk ? "✓ " : "✕ ") + state.lastActionSummary);
            actionBanner.setBackgroundResource(
                state.lastActionOk ? R.drawable.widget_pill_emerald : R.drawable.widget_pill_rose
            );
            actionBanner.setTextColor(
                ContextCompat.getColor(this, state.lastActionOk ? R.color.widget_emerald : R.color.widget_rose)
            );
            if (state.lastActionOk && !state.lastActionSummary.equals(lastCelebratedAction)) {
                lastCelebratedAction = state.lastActionSummary;
                if (spexStage != null) {
                    spexStage.triggerCelebrationJump(2200L);
                }
            }
        } else {
            actionBanner.setVisibility(View.GONE);
        }

        if (!TextUtils.isEmpty(state.errorMessage)) {
            errorBanner.setVisibility(View.VISIBLE);
            errorBanner.setText(state.errorMessage);
        } else {
            errorBanner.setVisibility(View.GONE);
        }
    }
}
