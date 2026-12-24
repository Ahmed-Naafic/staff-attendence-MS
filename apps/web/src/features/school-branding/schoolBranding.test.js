import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { shouldMoveTo } from '../auth/homeOrigin.js';
import { brandingCss, FONT_STACKS, logoFor } from './brandingTheme.js';
import { extractBrandColors } from './colorExtraction.js';
import { contrastFailures, generatePalettes, toHsl } from './palette.js';

const SCHOOL_A = { id: 'va', version: 3, font: 'noto', palettes: generatePalettes({ primary: '#0b3d2e', secondary: '#3a7d44', accent: '#e0a100' }), assets: { logoLight: '/api/branding/assets/a/aaa.png', logoDark: null, favicon: null } };
const SCHOOL_B = { id: 'vb', version: 1, font: 'plex-arabic', palettes: generatePalettes({ primary: '#5b1a8a', secondary: '#2b7fc1', accent: '#f05a28' }), assets: { logoLight: '/b.png', logoDark: '/b-dark.png' } };

describe('school branding on the web', () => {
  test('ACTIVE branding: both palettes become CSS variables of the page, with the school font', () => {
    const css = brandingCss(SCHOOL_A);
    assert.match(css, /^:root:root,:root:root\[data-theme="light"\]\{/);
    assert.ok(css.includes(`--color-primary-action:${SCHOOL_A.palettes.light.primaryAction};`));
    assert.ok(css.includes(`:root:root[data-theme="dark"]{`));
    assert.ok(css.includes(`--color-brand-navy:${SCHOOL_A.palettes.dark.brandPrimary};`), 'design-system names');
    assert.ok(css.includes(`--font-sans:${FONT_STACKS.noto};`));
    assert.ok(!css.includes('--color-success'), 'status colours stay Kormeer platform\'s');
  });

  test('DEFAULT / DISABLED (no branding): nothing is applied', () => {
    assert.equal(brandingCss(null), '');
    assert.equal(brandingCss({ palettes: null }), '');
  });

  test('a draft preview is scoped to its container: no variable on :root', () => {
    const css = brandingCss(SCHOOL_B, { scope: '[data-brand-preview="p1"]' });
    assert.ok(!css.includes(':root'));
    assert.ok(css.startsWith('[data-brand-preview="p1"][data-preview-theme="light"]{'));
    assert.ok(css.includes('[data-brand-preview="p1"][data-preview-theme="dark"]{'));
  });

  test('invalid colours never reach the page (no CSS injection)', () => {
    const evil = { palettes: { light: { ...SCHOOL_A.palettes.light, fg: 'red;}body{display:none' }, dark: SCHOOL_A.palettes.dark } };
    const css = brandingCss(evil);
    assert.ok(!css.includes('display:none'));
    assert.ok(!css.includes('--color-fg:red'));
  });

  test('no cross-school leakage: each branding gives only its own colours and logos', () => {
    const a = brandingCss(SCHOOL_A);
    const b = brandingCss(SCHOOL_B);
    assert.ok(!a.includes(SCHOOL_B.palettes.light.primaryAction) || SCHOOL_B.palettes.light.primaryAction === SCHOOL_A.palettes.light.primaryAction);
    assert.notEqual(a, b);
    assert.equal(logoFor(SCHOOL_A, 'dark'), SCHOOL_A.assets.logoLight, 'no dark logo: the light one');
    assert.equal(logoFor(SCHOOL_B, 'dark'), '/b-dark.png');
    assert.equal(logoFor(null, 'light'), null);
  });

  test('colour extraction suggests brand colours from logo pixels, ignoring background and transparency', () => {
    const pixels = [];
    const push = (r, g, b, a = 255, n = 1) => {
      for (let i = 0; i < n; i += 1) pixels.push(r, g, b, a);
    };
    push(255, 255, 255, 255, 400); // white background
    push(0, 0, 0, 0, 300); // transparent
    push(11, 61, 46, 255, 200); // dark green (main)
    push(224, 161, 0, 255, 60); // gold
    push(58, 125, 68, 255, 30); // light green
    const colors = extractBrandColors(pixels);
    const hue = (hex) => toHsl(hex)[0];
    assert.ok(Math.abs(hue(colors.primary) - hue('#0b3d2e')) < 10, colors.primary);
    assert.ok(Math.abs(hue(colors.accent) - hue('#e0a100')) < 10, colors.accent);
    assert.deepEqual(contrastFailures(generatePalettes(colors)), []);
    assert.equal(extractBrandColors([255, 255, 255, 255, 0, 0, 0, 0]), null, 'nothing but background');
  });

  test('moving to the account\'s own address: https only, and only when it is another address', () => {
    assert.equal(shouldMoveTo('https://schoola.edutrack.example', 'https://edutrack.example'), true);
    assert.equal(shouldMoveTo('https://edutrack.example', 'https://edutrack.example'), false);
    assert.equal(shouldMoveTo('http://evil.example', 'https://edutrack.example'), false);
    assert.equal(shouldMoveTo('https://schoola.edutrack.example', 'http://localhost:5173'), false, 'local development stays');
    assert.equal(shouldMoveTo(undefined, 'https://edutrack.example'), false);
  });
});
