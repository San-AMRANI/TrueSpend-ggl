import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidAndroidPackageName,
  parseNotificationKeywords,
  resolveListenerRuleDraft,
  shouldClearNativeSessionOnSync,
} from '../src/lib/bankNotificationRules.js';

test('isValidAndroidPackageName validates standard Android package identifiers', () => {
  assert.equal(isValidAndroidPackageName('com.attijariwafabank.lbankalik'), true);
  assert.equal(isValidAndroidPackageName('ma.cih.mobile_bank'), true);
  assert.equal(isValidAndroidPackageName('singleword'), false);
  assert.equal(isValidAndroidPackageName('com.123invalid.app'), false);
  assert.equal(isValidAndroidPackageName(''), false);
});

test('parseNotificationKeywords splits commas, semicolons, and newlines without case-insensitive duplicates', () => {
  assert.deepEqual(
    parseNotificationKeywords('Paiement, Virement; paiement\nMAD , '),
    ['Paiement', 'Virement', 'MAD']
  );
});

test('resolveListenerRuleDraft honors manual package edits even if dropdown was previously selected', () => {
  const result = resolveListenerRuleDraft({
    selectedAppPackage: 'com.old.bank',
    manualPackage: 'com.cih.mobile',
    installedApps: [
      { packageName: 'com.old.bank', appName: 'Old Bank' },
      { packageName: 'com.cih.mobile', appName: 'CIH Mobile' },
    ],
    keywordsInput: 'Paiement, MAD',
    captureAll: false,
    keywordMode: 'ANY',
  });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.draft.packageName, 'com.cih.mobile');
    assert.equal(result.draft.appLabel, 'CIH Mobile');
    assert.deepEqual(result.draft.keywords, ['Paiement', 'MAD']);
  }
});

test('resolveListenerRuleDraft rejects missing package or missing keywords cleanly', () => {
  const noPkg = resolveListenerRuleDraft({
    selectedAppPackage: '',
    manualPackage: '',
    keywordsInput: 'Paiement',
    captureAll: false,
    keywordMode: 'ANY',
  });
  assert.equal(noPkg.ok, false);

  const noKeywords = resolveListenerRuleDraft({
    selectedAppPackage: 'com.cih.mobile',
    manualPackage: 'com.cih.mobile',
    keywordsInput: '   ',
    captureAll: false,
    keywordMode: 'ANY',
  });
  assert.equal(noKeywords.ok, false);

  const captureAllOk = resolveListenerRuleDraft({
    selectedAppPackage: '',
    manualPackage: 'com.cih.mobile',
    keywordsInput: '',
    captureAll: true,
    keywordMode: 'ALL',
  });
  assert.equal(captureAllOk.ok, true);
  if (captureAllOk.ok) {
    assert.deepEqual(captureAllOk.draft.keywords, ['*']);
    assert.equal(captureAllOk.draft.keywordMode, 'ANY');
  }
});

test('shouldClearNativeSessionOnSync only returns true when clear flag is explicit', () => {
  assert.equal(shouldClearNativeSessionOnSync({}), false);
  assert.equal(shouldClearNativeSessionOnSync({ ownerUserId: '' }), false);
  assert.equal(shouldClearNativeSessionOnSync({ clear: false }), false);
  assert.equal(shouldClearNativeSessionOnSync({ clear: true }), true);
});
