/*
 * School branding colours (features/school-branding/palette.js): palettes generated from any brand
 * colours pass every WCAG AA check by construction; failing combinations are named; the web app's copy
 * (apps/web/src/features/school-branding/palette.js) gives exactly the same results. No database.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import * as backend from '../src/features/school-branding/palette.js';

const web = await import('../../apps/web/src/features/school-branding/palette.js');
const random = (seed) => {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2 ** 31;
    return `#${(s % 0xffffff).toString(16).padStart(6, '0')}`;
  };
};

describe('palettes', () => {
  test('generated palettes are complete and readable for 2,000 colour combinations', () => {
    const next = random(7);
    for (let i = 0; i < 2000; i += 1) {
      const colors = { primary: next(), secondary: next(), accent: next() };
      const p = backend.generatePalettes(colors);
      assert.deepEqual(backend.paletteShapeProblems(p.light), {}, JSON.stringify(colors));
      assert.deepEqual(backend.paletteShapeProblems(p.dark), {}, JSON.stringify(colors));
      assert.deepEqual(backend.contrastFailures(p), [], JSON.stringify(colors));
    }
  });

  test('extremes: white, black and one-colour brands still read', () => {
    for (const c of ['#ffffff', '#000000', '#ffff00', '#808080', '#00ff00']) assert.deepEqual(backend.contrastFailures(backend.generatePalettes({ primary: c, secondary: c, accent: c })), [], c);
  });

  test('WCAG ratios: known values', () => {
    assert.equal(backend.contrast('#000000', '#ffffff'), 21);
    assert.equal(backend.contrast('#ffffff', '#ffffff'), 1);
    assert.ok(backend.contrast('#767676', '#ffffff') >= 4.5);
    assert.ok(backend.contrast('#777777', '#ffffff') < 4.5);
  });

  test('a hand-made unreadable palette names each failed combination', () => {
    const p = backend.generatePalettes({ primary: '#0b3d2e', secondary: '#3a7d44', accent: '#e0a100' });
    p.light.fg = '#dddddd';
    p.dark.onPrimaryAction = p.dark.primaryAction;
    const failures = backend.contrastFailures(p);
    assert.ok(failures.some((f) => f.mode === 'light' && f.foreground === 'fg' && f.background === 'page' && f.required === 4.5));
    assert.ok(failures.some((f) => f.mode === 'dark' && f.foreground === 'onPrimaryAction'));
  });

  test('the web editor uses the same rules (its copy gives identical results)', () => {
    const next = random(11);
    for (let i = 0; i < 200; i += 1) {
      const colors = { primary: next(), secondary: next(), accent: next() };
      assert.deepEqual(web.generatePalettes(colors), backend.generatePalettes(colors));
    }
    assert.deepEqual(web.PALETTE_KEYS, backend.PALETTE_KEYS);
    assert.deepEqual(web.CONTRAST_CHECKS, backend.CONTRAST_CHECKS);
    const code = (path) => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/^\/\*[\s\S]*?\*\/\s*/, '');
    assert.equal(code('../../apps/web/src/features/school-branding/palette.js'), code('../src/features/school-branding/palette.js'), 'the two files differ (only their header comment may)');
  });
});
