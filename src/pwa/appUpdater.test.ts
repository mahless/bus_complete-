import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canAutoReloadSafely,
  isNewerBuildVersion,
  shouldTriggerReloadForVersion,
} from './appUpdaterLogic.ts';

test('isNewerBuildVersion detects new production builds and ignores dev or empty values', () => {
  assert.equal(isNewerBuildVersion('dev', '1797880000000-abc123'), false);
  assert.equal(isNewerBuildVersion('1797880000000-abc123', 'dev'), false);
  assert.equal(isNewerBuildVersion('', '1797880000000-abc123'), false);
  assert.equal(isNewerBuildVersion('1797880000000-abc123', ''), false);
  assert.equal(isNewerBuildVersion(null, '1797880000000-abc123'), false);
  assert.equal(isNewerBuildVersion('1797880000000-abc123', '1797880000000-abc123'), false);
  assert.equal(isNewerBuildVersion('1797880000000-abc123', '1797880005000-def456'), true);
});

test('canAutoReloadSafely allows instant reload on idle screens and defers during active play/review', () => {
  assert.equal(canAutoReloadSafely(null), true);
  assert.equal(canAutoReloadSafely('lobby'), true);
  assert.equal(canAutoReloadSafely('results'), true);
  assert.equal(canAutoReloadSafely('finished'), true);
  assert.equal(canAutoReloadSafely('playing'), false);
  assert.equal(canAutoReloadSafely('reviewing'), false);
});

test('shouldTriggerReloadForVersion guards against repeated reload loops for the same build', () => {
  assert.equal(shouldTriggerReloadForVersion('dev', null), false);
  assert.equal(shouldTriggerReloadForVersion('', null), false);
  assert.equal(shouldTriggerReloadForVersion('1797880005000-def456', null), true);
  assert.equal(shouldTriggerReloadForVersion('1797880005000-def456', '1797880000000-abc123'), true);
  assert.equal(shouldTriggerReloadForVersion('1797880005000-def456', '1797880005000-def456'), false);
});
