import assert from 'node:assert/strict';
import test from 'node:test';
import {
  FEEDBACK_STRINGS,
  FEEDBACK_FORM_STRINGS,
  buildFeedbackSlip,
  getFeedbackStrings,
  getFeedbackFormStrings,
} from '../src/feedback.ts';

test('Thai and Vietnamese feedback dialog and form are complete and use their own translations', () => {
  for (const [lang, strings] of Object.entries(FEEDBACK_STRINGS)) {
    assert.deepEqual(Object.keys(strings), Object.keys(FEEDBACK_STRINGS.en), lang);
    for (const [key, value] of Object.entries(strings)) {
      assert.ok(value.trim(), `${lang}.${key} is empty`);
    }
  }
  assert.deepEqual(Object.keys(FEEDBACK_STRINGS).sort(), Object.keys(FEEDBACK_FORM_STRINGS).sort());
  for (const [lang, button, send] of [
    ['th', 'ความคิดเห็น', 'ส่ง'],
    ['vi', 'Góp ý', 'Gửi'],
  ] as const) {
    const dialog = getFeedbackStrings(lang);
    const form = getFeedbackFormStrings(lang);
    assert.equal(dialog.btn, button);
    assert.equal(form.sendBtn, send);
    assert.notEqual(dialog, FEEDBACK_STRINGS.en);
    assert.notEqual(form, FEEDBACK_FORM_STRINGS.en);
    assert.deepEqual(Object.keys(dialog), Object.keys(FEEDBACK_STRINGS.en), lang);
    assert.deepEqual(Object.keys(form), Object.keys(FEEDBACK_FORM_STRINGS.en), lang);
    for (const [key, value] of Object.entries(dialog)) {
      assert.ok(value.trim(), `${lang}.${key} is empty`);
    }
    for (const [key, value] of Object.entries(form)) {
      assert.ok(value.trim(), `${lang}.${key} is empty`);
    }
  }
});

test('diagnostic slip uses translated row labels and empty-error value without changing data', () => {
  const params = {
    gameTitle: 'Test Game', version: '1.13.0',
    target: 'dev', provider: 'standalone',
    stateSummary: 'Level 2', recentErrors: [],
    browserOs: 'Chrome · Linux', viewport: '390x844',
  } as const;
  for (const [lang, labels, none] of [
    ['th', ['เกม', 'แพลตฟอร์ม', 'เบราว์เซอร์ / หน้าจอ', 'ความคืบหน้า', 'ข้อผิดพลาดล่าสุด'], 'ไม่มี'],
    ['vi', ['Trò chơi', 'Nền tảng', 'Trình duyệt / Màn hình', 'Tiến độ', 'Lỗi gần đây'], 'Không có'],
  ] as const) {
    const slip = buildFeedbackSlip({ ...params, lang });
    assert.deepEqual(slip.rows.map(([label]) => label), labels);
    assert.deepEqual(slip.rows.map(([, value]) => value), [
      `Test Game v1.13.0 (${lang})`, 'dev (standalone)', 'Chrome · Linux · 390x844', 'Level 2', none,
    ]);
    assert.equal(slip.text, slip.rows.map(([k, v]) => `${k}: ${v}`).join('\n'));
    assert.equal(buildFeedbackSlip({ ...params, lang, recentErrors: ['synthetic failure'] }).rows.at(-1)?.[1], 'synthetic failure');
  }
});

test('unknown language and object-prototype keys fall back safely to English', () => {
  for (const lang of ['de', '', 'constructor', '__proto__', 'toString']) {
    assert.equal(getFeedbackStrings(lang), FEEDBACK_STRINGS.en);
    assert.equal(getFeedbackFormStrings(lang), FEEDBACK_FORM_STRINGS.en);
  }
  for (const lang of ['en', 'zh', 'ru', 'es', 'pt'] as const) {
    assert.equal(getFeedbackStrings(lang), FEEDBACK_STRINGS[lang]);
    assert.equal(getFeedbackFormStrings(lang), FEEDBACK_FORM_STRINGS[lang]);
  }
});

test('feedback lookups work without ES2022 Object.hasOwn', () => {
  const original = Object.getOwnPropertyDescriptor(Object, 'hasOwn');
  // Simulate an older engine that has hasOwnProperty but not Object.hasOwn.
  Reflect.deleteProperty(Object, 'hasOwn');
  try {
    for (const lang of ['th', 'vi'] as const) {
      assert.equal(getFeedbackStrings(lang), FEEDBACK_STRINGS[lang]);
      assert.equal(getFeedbackFormStrings(lang), FEEDBACK_FORM_STRINGS[lang]);
    }
    for (const lang of ['de', 'constructor', '__proto__', 'toString']) {
      assert.equal(getFeedbackStrings(lang), FEEDBACK_STRINGS.en);
      assert.equal(getFeedbackFormStrings(lang), FEEDBACK_FORM_STRINGS.en);
    }
  } finally {
    if (original) Object.defineProperty(Object, 'hasOwn', original);
  }
});
