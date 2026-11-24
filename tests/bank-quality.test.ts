import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {answerKey, qualityErrors} from '../scripts/question-quality';

const bank = JSON.parse(readFileSync('data/starter_questions_draft.json', 'utf8')) as {text: string; answer: string; letter: string}[];
test('no bank question shows its answer, is schoolbook filler, or is left unfinished', () => {
  assert.deepEqual(bank.flatMap(q => qualityErrors(q).map(error => `${q.text} => ${q.answer}: ${error}`)), []);
});
test('every answer appears once and every letter is well stocked', () => {
  assert.equal(new Set(bank.map(q => answerKey(q.answer))).size, bank.length);
  const counts = new Map<string, number>();
  for (const q of bank) counts.set(q.letter, (counts.get(q.letter) ?? 0) + 1);
  assert.equal(counts.size, 28);
  assert.ok(Math.min(...counts.values()) >= 20);
});
test('the quality gate catches the reported kinds of bad question', () => {
  assert.ok(qualityErrors({text: 'ما السورة التي تبدأ بـ«قل يا أيها الكافرون»؟', answer: 'الكافرون'}).length);
  assert.ok(qualityErrors({text: 'ما اليوم الذي يأتي بعد يوم الجمعة؟', answer: 'السبت'}).length);
  assert.ok(qualityErrors({text: 'ما الحيوان؟ بل ما الطائر السريع؟', answer: 'الشاهين'}).length);
});
