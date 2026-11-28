import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isNewerAndroidVersion,
  parseReleaseVersion,
} from '../src/lib/androidRelease.js';

test('parseReleaseVersion parses TrueSpend Android release tags into versionName and versionCode', () => {
  const parsed = parseReleaseVersion('android-v1.0.44');
  assert.equal(parsed.versionName, '1.0.44');
  assert.equal(parsed.versionCode, 44);
  assert.equal(parsed.major, 1);
  assert.equal(parsed.minor, 0);
  assert.equal(parsed.patch, 44);

  const v2 = parseReleaseVersion('v2.1.5');
  assert.equal(v2.versionName, '2.1.5');
  assert.equal(v2.major, 2);
  assert.equal(v2.minor, 1);
  assert.equal(v2.patch, 5);
});

test('isNewerAndroidVersion accurately detects newer builds and prevents downgrades or redundant updates', () => {
  assert.equal(
    isNewerAndroidVersion(
      { versionCode: 39, versionName: '1.0.39' },
      { tagName: 'android-v1.0.44', versionCode: 44, versionName: '1.0.44' }
    ),
    true
  );
  assert.equal(
    isNewerAndroidVersion(
      { versionCode: 44, versionName: '1.0.44' },
      { tagName: 'android-v1.0.44', versionCode: 44, versionName: '1.0.44' }
    ),
    false
  );
  assert.equal(
    isNewerAndroidVersion(
      { versionCode: 45, versionName: '1.0.45' },
      { tagName: 'android-v1.0.44', versionCode: 44, versionName: '1.0.44' }
    ),
    false
  );
  assert.equal(
    isNewerAndroidVersion(
      { versionName: '1.0.43' },
      { tagName: 'android-v1.0.44' }
    ),
    true
  );
});
