import test from 'node:test';
import assert from 'node:assert/strict';
import { coveredHeight } from '../src/keyboard-inset.mjs';

// A tablet held upright: 800dp tall window, the same as the screen because the app draws
// edge to edge, and a 48dp navigation bar under the keyboard.
const tablet = { screen: 800, window: 800, safeBottom: 48, platform: 'android' };

test('the keyboard covers its height plus the navigation bar it reports above', () => {
  // Android reports the keyboard above the navigation bar: 300 + 48.
  assert.equal(coveredHeight({ height: 300, screenY: 0 }, tablet), 348);
});

test('a visible-frame edge that agrees with the height is not counted twice', () => {
  // Visible frame ends where the keyboard starts: 800 - 500 = 300, plus the bar.
  assert.equal(coveredHeight({ height: 300, screenY: 500 }, tablet), 348);
});

test('whichever number is larger wins, so the field is never left under the keyboard', () => {
  // A device that reports a short height but a visible frame further up.
  assert.equal(coveredHeight({ height: 250, screenY: 460 }, tablet), 388);
});

test('a visible frame outside the window is ignored, as in a split-screen window', () => {
  // The window is 400 tall inside an 800 screen: the screen coordinate says nothing about it.
  const split = { screen: 800, window: 400, safeBottom: 0, platform: 'android' };
  assert.equal(coveredHeight({ height: 220, screenY: 400 }, split), 220);
});

test('a nonsense height cannot take more than most of the window', () => {
  const covered = coveredHeight({ height: 5000, screenY: 0 }, tablet);
  assert.equal(covered, Math.round(800 * 0.7));
});

test('a closed keyboard takes no room at all', () => {
  assert.equal(coveredHeight({ height: 0, screenY: 0 }, tablet), 0);
  assert.equal(coveredHeight(null, tablet), 0);
  assert.equal(coveredHeight(undefined, {}), 0);
});

test('iOS already includes the home indicator, so nothing is added there', () => {
  const ipad = { screen: 1024, window: 980, safeBottom: 20, platform: 'ios' };
  assert.equal(coveredHeight({ height: 380, screenY: 644 }, ipad), 380);
});

test('the numbers come back as whole pixels, never negative', () => {
  assert.equal(coveredHeight({ height: 300.6, screenY: 0 }, tablet), 349);
  assert.equal(coveredHeight({ height: -20, screenY: -5 }, tablet), 0);
  assert.equal(coveredHeight({ height: '300', screenY: '0' }, tablet), 348);
});
