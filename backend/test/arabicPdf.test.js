/*
 * Arabic in PDF documents (common/arabicText.js, common/unicodePdf.js): contextual shaping and lam-alef
 * ligatures, right-to-left order with Latin words and numbers kept left to right, font runs (Inter for
 * Latin, Noto Sans Arabic or IBM Plex Sans Arabic for Arabic), and a real document with Arabic school
 * names, student names and headings next to Somali and English. No database needed.
 */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { inflateSync } from 'node:zlib';
import { shapeArabic, visualOrder } from '../src/common/arabicText.js';
import { layoutLine, PdfReport, textWidth, UnicodePdfDocument } from '../src/common/unicodePdf.js';

const cps = (s) => [...s].map((c) => c.codePointAt(0).toString(16));

describe('Arabic shaping', () => {
  test('letters take their contextual forms', () => {
    // محمد: meem initial, hah medial, meem medial, dal final.
    assert.deepEqual(cps(shapeArabic('محمد')), ['fee3', 'fea4', 'fee4', 'feaa']);
    // علي: ain initial, lam medial, yeh final.
    assert.deepEqual(cps(shapeArabic('علي')), ['fecb', 'fee0', 'fef2']);
    // A right-joining letter breaks the word: دار → dal isolated, alef isolated, reh isolated.
    assert.deepEqual(cps(shapeArabic('دار')), ['fea9', 'fe8d', 'fead']);
  });

  test('lam-alef ligatures', () => {
    assert.deepEqual(cps(shapeArabic('لا')), ['fefb']);
    // سلام: seen initial, lam-alef final, meem isolated.
    assert.deepEqual(cps(shapeArabic('سلام')), ['feb3', 'fefc', 'fee1']);
    assert.deepEqual(cps(shapeArabic('إلى')), ['fe87', 'fedf', 'fef0']);
  });

  test('Latin, digits and diacritics pass through', () => {
    assert.equal(shapeArabic('Axmed Cali 2026'), 'Axmed Cali 2026');
    assert.equal([...shapeArabic('مَدرسة')].length, 6, 'the fatha is kept');
  });
});

describe('direction', () => {
  test('Arabic runs right to left; numbers and Latin keep left to right', () => {
    const { chars, rtl } = visualOrder('مرحبا 123');
    assert.equal(rtl, true);
    assert.equal(chars.join(''), '123 ابحرم');
    const mixed = visualOrder('Student: أحمد');
    assert.equal(mixed.rtl, false);
    assert.equal(mixed.chars.join(''), 'Student: دمحأ');
    const inside = visualOrder('الصف Grade 5 أ');
    assert.equal(inside.chars.join(''), 'أ Grade 5 فصلا');
    const money = visualOrder('المبلغ 1,250.00');
    assert.equal(money.chars.join(''), '1,250.00 غلبملا', 'a formatted number stays whole');
  });

  test('brackets are mirrored in right-to-left text', () => {
    assert.equal(visualOrder('(علي)').chars.join(''), '(يلع)');
  });
});

describe('PDF output', () => {
  test('Arabic is drawn with the Arabic font, Latin with Inter, without missing characters', () => {
    const line = layoutLine('مدرسة النور — Al-Noor School 2026', 'bold');
    assert.ok(line.runs.some((r) => r.arabic) && line.runs.some((r) => !r.arabic));
    assert.equal(line.missing, false);
    assert.ok(textWidth('أكاديمية النور', 'regular', 12) > 40);

    const doc = new UnicodePdfDocument({ title: 'تقرير الحضور' });
    doc.addPage();
    doc.text('أكاديمية النور الدولية', 40, 60, { font: 'bold', size: 18 });
    doc.text('تقرير تحصيل الرسوم · Warbixinta Lacag-bixinta', 40, 90, { size: 11 });
    doc.text('الطالب: فاطمة حسن علي — الصف 5 أ', 40, 120, { size: 11, align: 'end', width: 515 });
    doc.text('Ardayga: Xamdi Maxamed Cabdi', 40, 140, { size: 11 });
    const pdf = doc.toBuffer();
    assert.equal(doc.missingCharacters, false);
    const text = pdf.toString('latin1');
    assert.match(text, /\/BaseFont \/NotoSansArabic-Bold/);
    assert.match(text, /\/BaseFont \/NotoSansArabic-Regular/);
    assert.match(text, /\/BaseFont \/Inter-Regular/);
    // The page draws hex glyph strings with the Arabic fonts (F3/F4).
    const streams = [...text.matchAll(/stream\n([\s\S]*?)\nendstream/g)].map((m) => {
      try {
        return inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1');
      } catch {
        return '';
      }
    });
    assert.ok(streams.some((s) => s.includes('/F4 18 Tf')), 'the bold Arabic heading');
    if (process.env.WRITE_SAMPLES) writeFileSync(process.env.WRITE_SAMPLES + '/arabic-sample.pdf', pdf);
  });

  test('IBM Plex Sans Arabic for schools that chose it', () => {
    const doc = new UnicodePdfDocument({ arabic: 'plex' });
    doc.addPage();
    doc.text('مدرسة الأمل', 40, 60, { size: 14 });
    assert.match(doc.toBuffer().toString('latin1'), /\/BaseFont \/IBMPlexSansArabic-Regular/);
  });

  test('a report table with Arabic student names, in a right-to-left report', () => {
    const pdf = new PdfReport({ title: 'كشف الرسوم الشهرية', subtitle: 'أكاديمية النور · 2026/2027', school: 'أكاديمية النور', landscape: true, rtl: true });
    pdf.table(
      [{ label: 'الطالب', width: 1.6, bold: true }, { label: 'رقم الطالب' }, { label: 'سبتمبر', align: 'end' }, { label: 'الرصيد', align: 'end' }],
      [['فاطمة حسن', 'S-1001', 'مدفوع', '$0.00'], ['Axmed Cali Xasan', 'S-1002', 'متأخر', '$25.00'], ['عبد الله محمد', 'S-1003', 'يدين $12.50', '$12.50']],
    );
    const buffer = pdf.toBuffer();
    assert.match(buffer.toString('latin1'), /NotoSansArabic/);
    if (process.env.WRITE_SAMPLES) writeFileSync(process.env.WRITE_SAMPLES + '/arabic-report.pdf', buffer);
  });
});
