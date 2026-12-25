import {randomUUID} from 'node:crypto';
import type {Question as EngineQuestion} from '../src/shared/engine';
import {answerInitial, normalizeArabic, questionStats, validateQuestion, type Question} from '../src/shared/questions';
import type {Db} from './db';
import {HttpError} from './security';

export const fingerprint = (text: string) => normalizeArabic(text).replace(/[أإآٱ]/g, 'ا').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
const rowToQuestion = (row: any): Question => ({
  id: row.id, letter: row.letter, text: row.text, answer: row.answer,
  variants: typeof row.variants === 'string' ? JSON.parse(row.variants) : row.variants,
  category: row.category, difficulty: row.difficulty, status: row.status, verification: row.verification, hint: row.hint,
  createdAt: new Date(row.created_at).toISOString(), updatedAt: new Date(row.updated_at).toISOString()
});
const COLUMNS = 'id, letter, text, fingerprint, answer, variants, category, difficulty, status, verification, hint, created_at, updated_at';

/** Published questions stay in memory: picking a question never touches the database. */
export class Bank {
  all: Question[] = [];
  playable: EngineQuestion[] = [];
  /** Times each question has been shown, across all games. */
  private usage = new Map<string, number>();
  constructor(private db: Db) {}

  async reload(): Promise<void> {
    const [{rows}, used] = await Promise.all([
      this.db.query(`select ${COLUMNS} from questions order by created_at, id`),
      this.db.query<{question_id: string; uses: number}>('select question_id, uses from question_usage')
    ]);
    this.all = rows.map(rowToQuestion);
    this.playable = this.all.filter(q => q.status === 'published' && !validateQuestion(q).length) as EngineQuestion[];
    this.usage = new Map(used.rows.map(row => [row.question_id, Number(row.uses)]));
  }
  uses = (id: string): number => this.usage.get(id) ?? 0;
  /** Counted in memory at once; the database write follows without blocking the game. */
  markUsed(id: string): void {
    this.usage.set(id, this.uses(id) + 1);
    void this.db.query(
      `insert into question_usage (question_id, uses) values ($1, 1)
       on conflict (question_id) do update set uses = question_usage.uses + 1, last_used_at = now()`, [id])
      .catch(error => console.error(JSON.stringify({level: 'error', msg: 'question usage save failed', error: (error as Error).message})));
  }
  stats() {
    const {byLetter, ...rest} = questionStats(this.all);
    return {...rest, letters: byLetter, target: 2000, updatedAt: rest.updatedAt ?? new Date(0).toISOString()};
  }
  search(filter: {search?: string; letter?: string; status?: string; category?: string; difficulty?: string}): Question[] {
    const needle = normalizeArabic(filter.search ?? '').replace(/[أإآٱ]/g, 'ا');
    const folded = (value: string) => normalizeArabic(value).replace(/[أإآٱ]/g, 'ا');
    return this.all.filter(q =>
      (!filter.letter || q.letter === filter.letter) && (!filter.status || q.status === filter.status) &&
      (!filter.category || q.category === filter.category) && (!filter.difficulty || q.difficulty === filter.difficulty) &&
      (!needle || folded(q.text).includes(needle) || folded(q.answer).includes(needle)));
  }
  find(id: string): Question {
    const found = this.all.find(q => q.id === id);
    if (!found) throw new HttpError(404, 'السؤال غير موجود');
    return found;
  }
  /** Shapes client input; status and timestamps are always decided here, never by the caller. */
  prepare(input: any, base?: Question): Question {
    const now = new Date().toISOString();
    const variants = Array.isArray(input?.variants) ? input.variants : [];
    return {
      id: base?.id ?? `q-${randomUUID()}`,
      letter: String(input?.letter ?? ''), text: String(input?.text ?? '').trim(), answer: String(input?.answer ?? '').trim(),
      variants: variants.map((value: unknown) => String(value).trim()).filter(Boolean),
      category: String(input?.category ?? '').trim(), difficulty: String(input?.difficulty ?? '') as Question['difficulty'],
      status: base?.status ?? 'draft', verification: String(input?.verification ?? '').trim(), hint: String(input?.hint ?? '').trim(),
      createdAt: base?.createdAt ?? now, updatedAt: now
    };
  }
  validate(candidate: Question): string[] {return validateQuestion(candidate, this.all);}

  async write(q: Question): Promise<Question> {
    await this.db.query(
      `insert into questions (${COLUMNS}) values ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,$11,$12,$13)
       on conflict (id) do update set letter=excluded.letter, text=excluded.text, fingerprint=excluded.fingerprint, answer=excluded.answer,
       variants=excluded.variants, category=excluded.category, difficulty=excluded.difficulty, status=excluded.status,
       verification=excluded.verification, hint=excluded.hint, updated_at=excluded.updated_at`,
      [q.id, q.letter, q.text, fingerprint(q.text), q.answer, JSON.stringify(q.variants), q.category, q.difficulty, q.status, q.verification, q.hint ?? '', q.createdAt, q.updatedAt]);
    await this.reload();
    return this.find(q.id);
  }
  /**
   * A question typed into the portal: the letter comes from the answer, and spellings that start with
   * another letter are left out because the game could not play the question with them.
   */
  private fromForm(input: any, base?: Question): Question {
    const q = this.prepare(input, base), letter = answerInitial(q.answer);
    return {
      ...q, letter, variants: q.variants.filter(value => answerInitial(value) === letter),
      category: q.category || 'معرفة عامة', difficulty: ['easy', 'medium', 'hard'].includes(q.difficulty) ? q.difficulty : 'medium'
    };
  }
  private async save(candidate: Question): Promise<Question> {
    const errors: string[] = [];
    if (!candidate.answer) errors.push('اكتب الإجابة');
    else if (!candidate.letter || !/^[ء-ي]$/.test(candidate.letter)) errors.push('اكتب الإجابة بحروف عربية');
    else errors.push(...this.validate(candidate));
    // The database refuses two published questions with one text, even when only the hamzas differ.
    const print = fingerprint(candidate.text);
    if (print && this.all.some(q => q.id !== candidate.id && fingerprint(q.text) === print)) errors.splice(0, errors.length, 'هذا السؤال موجود في البنك من قبل');
    if (errors.length) throw new HttpError(422, 'تعذر حفظ السؤال', errors);
    return this.write(candidate);
  }
  /** The owner adds questions directly: a new question is published at once, with no draft or source step. */
  async create(input: any): Promise<Question> {return this.save({...this.fromForm(input), status: 'published'});}
  async update(id: string, input: any): Promise<Question> {return this.save(this.fromForm(input, this.find(id)));}
  async setStatus(id: string, status: 'published' | 'disabled'): Promise<Question> {
    const q = {...this.find(id), status, updatedAt: new Date().toISOString()};
    if (status === 'published') {
      const errors = this.validate(q);
      if (errors.length) throw new HttpError(422, 'لا يمكن نشر السؤال قبل إصلاحه', errors);
    }
    return this.write(q);
  }
  /**
   * Admin-portal imports always land as drafts. `preserve` is only reachable from the
   * command-line tool, for owner-provided exports of the original bank.
   */
  async importRecords(records: any[], options: {preserve?: boolean} = {}) {
    const rejected: {row: number; errors: string[]}[] = [];
    const accepted: Question[] = [];
    const knownIds = new Set(this.all.map(q => q.id));
    const knownPrints = new Map(this.all.map(q => [fingerprint(q.text), q.id]));
    records.forEach((record, index) => {
      const row = index + 1, now = new Date().toISOString();
      const preserve = options.preserve === true;
      const keepsId = preserve && typeof record?.id === 'string';
      const candidate: Question = {
        ...this.prepare(record),
        ...(keepsId ? {id: record.id} : {}),
        ...(preserve && ['draft', 'published', 'disabled'].includes(record?.status) ? {status: record.status} : {}),
        ...(preserve && record?.createdAt ? {createdAt: record.createdAt} : {}),
        ...(preserve && record?.updatedAt ? {updatedAt: record.updatedAt} : {updatedAt: now})
      };
      // The fingerprint lookup below finds every repeated text. Comparing each row with all rows before it
      // made the start-up time grow with the square of the bank, and the site stays closed until it ends.
      const errors = validateQuestion(candidate);
      if (knownIds.has(candidate.id)) errors.push('معرّف السؤال موجود مسبقًا');
      if (knownPrints.has(fingerprint(candidate.text))) errors.push('يوجد سؤال مطابق لهذا النص');
      if (errors.length) {rejected.push({row, errors: [...new Set(errors)]}); return;}
      knownIds.add(candidate.id); knownPrints.set(fingerprint(candidate.text), candidate.id);
      accepted.push(candidate);
    });
    // One statement for the whole batch: a round trip per question kept the site down for minutes after each wake-up.
    // Rows another instance added since the last reload are skipped: during a deploy two servers seed at the same time,
    // and a duplicate key here used to stop the new one from starting.
    if (accepted.length) {
      const rows = accepted.map(q => ({
        id: q.id, letter: q.letter, text: q.text, fingerprint: fingerprint(q.text), answer: q.answer, variants: q.variants, category: q.category,
        difficulty: q.difficulty, status: q.status, verification: q.verification, hint: q.hint ?? '', created_at: q.createdAt, updated_at: q.updatedAt
      }));
      await this.db.query(
        `insert into questions (${COLUMNS}) select ${COLUMNS} from jsonb_to_recordset($1::jsonb) as r(id text, letter text, text text, fingerprint text,
         answer text, variants jsonb, category text, difficulty text, status text, verification text, hint text, created_at timestamptz, updated_at timestamptz)
         on conflict do nothing`,
        [JSON.stringify(rows)]);
    }
    await this.reload();
    return {imported: accepted.length, rejected};
  }
}

const CSV_FIELDS = ['id', 'letter', 'text', 'answer', 'variants', 'category', 'difficulty', 'status', 'verification', 'hint', 'createdAt', 'updatedAt'] as const;
/** RFC 4180 reader: quoted fields may contain commas, quotes and line breaks. */
export function parseCsv(content: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  const text = content.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {cell += '"'; i++;}
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') {row.push(cell); cell = '';}
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some(value => value !== '')) rows.push(row);
      row = [];
    } else cell += char;
  }
  row.push(cell);
  if (row.some(value => value !== '')) rows.push(row);
  const [header, ...body] = rows;
  if (!header) return [];
  const names = header.map(name => name.trim());
  return body.map(values => Object.fromEntries(names.map((name, index) => [name, values[index] ?? ''])));
}
export function parseImport(format: string, content: string): any[] {
  if (typeof content !== 'string' || !content.trim()) throw new HttpError(400, 'ملف الاستيراد فارغ');
  if (format === 'json') {
    let data: any;
    try {data = JSON.parse(content.replace(/^﻿/, ''));} catch {throw new HttpError(400, 'ملف JSON غير صالح');}
    const records = Array.isArray(data) ? data : data?.questions;
    if (!Array.isArray(records)) throw new HttpError(400, 'يجب أن يحتوي الملف على قائمة أسئلة');
    return records;
  }
  if (format === 'csv') return parseCsv(content).map(row => {
    const raw = row.variants ?? '';
    let variants: unknown = raw.split('|').map(value => value.trim()).filter(Boolean);
    if (raw.trim().startsWith('[')) {try {variants = JSON.parse(raw);} catch {/* keep the pipe-separated reading */}}
    return {...row, variants};
  });
  throw new HttpError(400, 'صيغة الاستيراد غير مدعومة');
}
/** Cells starting with a formula trigger are prefixed so spreadsheets treat them as text. */
const csvCell = (value: string) => {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
export function toCsv(questions: Question[]): string {
  const lines = questions.map(q => CSV_FIELDS.map(field => csvCell(field === 'variants' ? JSON.stringify(q.variants) : String(q[field] ?? ''))).join(','));
  return '﻿' + [CSV_FIELDS.join(','), ...lines].join('\r\n') + '\r\n';
}
