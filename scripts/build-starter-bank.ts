// Turns data/starter_questions_source.tsv into draft records and checks every one with the shared validator.
import {readFileSync, writeFileSync} from 'node:fs';
import {validateQuestion, type Question} from '../src/shared/questions';

const now = '2026-11-06T00:00:00.000Z', records: Question[] = [], failures: string[] = [];
readFileSync('data/starter_questions_source.tsv', 'utf8').split(/\r?\n/).filter(Boolean).forEach((line, index) => {
  const [letter, text, answer, variants, category, difficulty] = line.split('\t');
  const record = {
    id: `starter-20261106-${String(index + 1).padStart(3, '0')}`, letter, text, answer, variants: variants ? variants.split('|') : [], category,
    difficulty: difficulty as Question['difficulty'], status: 'draft' as const, createdAt: now, updatedAt: now,
    verification: 'مسودة كتبها Claude بلا مراجعة بشرية. راجع المعلومة والصياغة قبل النشر في الإنتاج.'
  };
  const errors = validateQuestion(record, records);
  if (errors.length) failures.push(`${index + 1} ${answer}: ${errors.join('، ')}`);
  records.push(record);
});
if (failures.length) {console.error(failures.join('\n')); process.exit(1);}
writeFileSync('data/starter_questions_draft.json', JSON.stringify(records, null, 2) + '\n');
const letters = new Set(records.map(q => q.letter));
console.log({records: records.length, letters: letters.size, minPerLetter: Math.min(...[...letters].map(l => records.filter(q => q.letter === l).length))});
