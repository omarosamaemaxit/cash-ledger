import test from 'node:test';
import assert from 'node:assert/strict';
import { ACCENTS, DEFAULT_ACCENT, accentFor, isAccent } from '../src/palette.js';
import { STRINGS } from '../src/strings.js';

// WCAG relative luminance and contrast, so a new colour cannot ship unreadable.
function channel(v) { const c = v / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
function luminance(hex) {
  const h = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map(i => channel(parseInt(h.slice(i, i + 2), 16)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const PANEL = { light: '#FFFFFF', dark: '#16241D' };
const AA = 4.5;

test('every preset paints text and controls at AA or better in both modes', () => {
  for (const accent of ACCENTS) {
    for (const mode of ['light', 'dark']) {
      const tone = accent[mode];
      const panel = PANEL[mode];
      const pairs = {
        'title on header': ['#FFFFFF', tone.header],
        'muted on header': [tone.onGreenSoft, tone.header],
        'balance on hero': ['#FFFFFF', tone.hero],
        'muted on hero': [tone.onGreenSoft, tone.hero],
        'button text on accent': [tone.dark, tone.mint],
        'accent on panel': [tone.mint, panel],
        'accent on tint': [tone.mint, tone.tint],
      };
      for (const [what, [fg, bg]] of Object.entries(pairs)) {
        assert.ok(contrast(fg, bg) >= AA, `${accent.id}/${mode}: ${what} is ${contrast(fg, bg).toFixed(2)}:1`);
      }
    }
  }
});

test('every preset has a name in both languages and the picker starts on a real one', () => {
  const ids = ACCENTS.map(a => a.id);
  assert.equal(new Set(ids).size, ids.length, 'preset ids are unique');
  assert.ok(ids.includes(DEFAULT_ACCENT));
  for (const accent of ACCENTS) {
    const entry = STRINGS[accent.name];
    assert.ok(entry && entry.ar && entry.en, accent.name + ' needs both languages');
  }
  assert.deepEqual(accentFor(DEFAULT_ACCENT, 'light'), ACCENTS.find(a => a.id === DEFAULT_ACCENT).light);
  assert.deepEqual(accentFor('nonsense', 'dark'), ACCENTS.find(a => a.id === DEFAULT_ACCENT).dark, 'an unknown stored value falls back to the default');
  assert.ok(isAccent('teal') && !isAccent('chartreuse'));
});

test('the green preset is the app as it looked before the picker existed', () => {
  const green = ACCENTS.find(a => a.id === 'green');
  assert.equal(green.light.mint, '#0B6B3A');
  assert.equal(green.light.header, '#07522C');
  assert.equal(green.dark.mint, '#5FD39A');
  assert.equal(green.dark.header, '#073B21');
});
