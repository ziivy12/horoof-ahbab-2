// Builds data/starter_questions_draft.json from:
//   data/starter_questions_source.tsv  the original bank (IDs by line number, kept stable)
//   data/bank/*.txt                    added questions: question|answer|variants|category|difficulty
// For data/bank lines the letter is taken from the answer itself, variants that start with another
// letter are dropped, and the ID is a hash of the question text, so reordering never changes IDs.
// Every record is checked with the shared validator; exact duplicate questions are skipped.
import {createHash} from 'node:crypto';
import {readdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {answerInitial, validateQuestion, type Question} from '../src/shared/questions';

const CATEGORIES: Record<string, string> = {
  G: 'جغرافيا', H: 'تاريخ', S: 'علوم', A: 'حيوانات وطبيعة', R: 'رياضة', D: 'الحياة اليومية',
  L: 'اللغة العربية', P: 'أمثال شعبية', Z: 'ألغاز', I: 'إسلاميات', K: 'معرفة عامة'
};
const DIFFICULTY: Record<string, Question['difficulty']> = {e: 'easy', m: 'medium', h: 'hard'};
const now = '2026-11-06T00:00:00.000Z', added = '2026-11-20T00:00:00.000Z';
const note = 'مسودة كتبها Claude بلا مراجعة بشرية. راجع المعلومة والصياغة قبل النشر في الإنتاج.';
const records: Question[] = [], failures: string[] = [];
const seen = new Set<string>();
const print = (text: string) => text.replace(/[ً-ٰٟ]/g, '').replace(/[^\p{L}\p{N}]/gu, '');

readFileSync('data/starter_questions_source.tsv', 'utf8').split(/\r?\n/).filter(Boolean).forEach((line, index) => {
  const [letter, text, answer, variants, category, difficulty] = line.split('\t');
  const record = {
    id: `starter-20261106-${String(index + 1).padStart(3, '0')}`, letter, text, answer, variants: variants ? variants.split('|') : [], category,
    difficulty: difficulty as Question['difficulty'], status: 'draft' as const, createdAt: now, updatedAt: now, verification: note
  };
  const errors = validateQuestion(record, records);
  if (errors.length) failures.push(`${index + 1} ${answer}: ${errors.join('، ')}`);
  records.push(record); seen.add(print(text));
});

let skipped = 0;
for (const file of readdirSync('data/bank').filter(name => name.endsWith('.txt')).sort()) {
  readFileSync(join('data/bank', file), 'utf8').split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const parts = line.split('|').map(part => part.trim());
    if (parts.length === 6) parts.shift(); // an optional leading letter column is ignored
    const [text, answer, variantList, code, level] = parts;
    const where = `${file}:${index + 1}`;
    if (!text || !answer || !CATEGORIES[code] || !DIFFICULTY[level]) {failures.push(`${where}: سطر غير مكتمل`); return;}
    if (seen.has(print(text))) {skipped++; return;}
    const letter = answerInitial(answer);
    const variants = (variantList ?? '').split('/').map(v => v.trim()).filter(v => v && v !== '—' && answerInitial(v) === letter && v !== answer);
    const record: Question = {
      id: `starter-h-${createHash('sha1').update(print(text)).digest('hex').slice(0, 12)}`, letter, text, answer, variants,
      category: CATEGORIES[code], difficulty: DIFFICULTY[level], status: 'draft', createdAt: added, updatedAt: added, verification: note
    };
    const errors = validateQuestion(record, records);
    if (errors.length) {failures.push(`${where} ${answer}: ${errors.join('، ')}`); return;}
    records.push(record); seen.add(print(text));
  });
}
if (failures.length) {console.error(failures.join('\n')); process.exit(1);}
writeFileSync('data/starter_questions_draft.json', JSON.stringify(records, null, 2) + '\n');
const letters = [...new Set(records.map(q => q.letter))];
const count = (key: keyof Question) => Object.fromEntries([...new Set(records.map(q => q[key] as string))].map(v => [v, records.filter(q => q[key] === v).length]));
console.log({records: records.length, skippedDuplicates: skipped, letters: letters.length, minPerLetter: Math.min(...letters.map(l => records.filter(q => q.letter === l).length))});
console.log(count('difficulty'));
console.log(Object.fromEntries(letters.map(l => [l, records.filter(q => q.letter === l).length])));
