import test from 'node:test';
import assert from 'node:assert/strict';
import { computeFontZoomCompensation } from './lockFontScale';

test('returns 1 at default 100px probe and within subpixel tolerance', () => {
  assert.equal(computeFontZoomCompensation(100), 1);
  assert.equal(computeFontZoomCompensation(100.4), 1);
  assert.equal(computeFontZoomCompensation(99.5), 1);
});

test('computes inverse ratio when OS inflates or shrinks font size', () => {
  assert.equal(computeFontZoomCompensation(125), 0.8);
  assert.equal(computeFontZoomCompensation(150), 0.6667);
  assert.equal(computeFontZoomCompensation(80), 1.25);
});

test('guards invalid values and clamps extreme scales safely', () => {
  assert.equal(computeFontZoomCompensation(0), 1);
  assert.equal(computeFontZoomCompensation(-10), 1);
  assert.equal(computeFontZoomCompensation(Number.NaN), 1);
  assert.equal(computeFontZoomCompensation(300), 0.5);
  assert.equal(computeFontZoomCompensation(40), 1.6);
});
