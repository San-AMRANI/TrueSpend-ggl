import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildCameraConstraintFallbacks,
  classifyCameraError,
} from '../src/lib/cameraCapture.js';

test('buildCameraConstraintFallbacks orders high-res OCR rear camera first and ends with universal fallback', () => {
  const rear = buildCameraConstraintFallbacks('environment');
  assert.equal(rear.length, 3);
  assert.deepEqual(rear[0], {
    video: {
      facingMode: { ideal: 'environment' },
      width: { ideal: 1920 },
      height: { ideal: 1440 },
    },
    audio: false,
  });
  assert.deepEqual(rear[1], {
    video: { facingMode: 'environment' },
    audio: false,
  });
  assert.deepEqual(rear[2], { video: true, audio: false });

  const front = buildCameraConstraintFallbacks('user');
  assert.deepEqual((front[0].video as MediaTrackConstraints).facingMode, { ideal: 'user' });
});

test('classifyCameraError maps permission, hardware, busy, insecure context, and unsupported errors clearly', () => {
  const deniedWeb = classifyCameraError({ name: 'NotAllowedError' }, false);
  assert.equal(deniedWeb.kind, 'permission_denied');
  assert.equal(deniedWeb.canOpenAppSettings, false);

  const deniedAndroid = classifyCameraError({ name: 'NotAllowedError' }, true);
  assert.equal(deniedAndroid.kind, 'permission_denied');
  assert.equal(deniedAndroid.canOpenAppSettings, true);
  assert.match(deniedAndroid.message, /gallery/i);

  const noCam = classifyCameraError({ name: 'NotFoundError' }, false);
  assert.equal(noCam.kind, 'no_camera');

  const busy = classifyCameraError({ name: 'NotReadableError' }, false);
  assert.equal(busy.kind, 'camera_busy');

  const insecure = classifyCameraError({ name: 'InsecureContextError' }, false);
  assert.equal(insecure.kind, 'insecure_context');

  const unsupported = classifyCameraError({ name: 'CameraUnsupportedError' }, false);
  assert.equal(unsupported.kind, 'unsupported');
});

test('In-app ephemeral camera capture is wired cleanly across Web AIChat and Android manifest/bridge', () => {
  const aiChat = fs.readFileSync(path.resolve('src/components/AIChat.tsx'), 'utf8');
  assert.match(aiChat, /ReceiptCameraModal/);
  assert.match(aiChat, /ai-chat-open-camera-btn/);
  assert.match(aiChat, /ai-chat-upload-gallery-btn/);
  assert.match(aiChat, /handleCameraCapture/);
  assert.match(aiChat, /Not saved to gallery/);

  const modal = fs.readFileSync(path.resolve('src/components/chat/ReceiptCameraModal.tsx'), 'utf8');
  assert.match(modal, /captureVideoFrameToBlob/);
  assert.match(modal, /openCameraStreamWithFallback/);
  assert.match(modal, /data-camera-modal-open="true"/);
  assert.match(modal, /truespend:closeCameraModal/);

  const manifest = fs.readFileSync(
    path.resolve('android/app/src/main/AndroidManifest.xml'),
    'utf8',
  );
  assert.match(manifest, /android\.permission\.CAMERA/);
  assert.match(manifest, /android\.hardware\.camera/);

  const secPlugin = fs.readFileSync(
    path.resolve('android/app/src/main/java/com/truespend/app/security/SecurityBridgePlugin.java'),
    'utf8',
  );
  assert.match(secPlugin, /openAppSettings/);
  assert.match(secPlugin, /ACTION_APPLICATION_DETAILS_SETTINGS/);
});
