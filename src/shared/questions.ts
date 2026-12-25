/** Arabic normalization preserves meaningful letters, including ة/ه and ى/ي.
 * Answers retain their written form; matching ignores one leading definite article.
 * Strip the article before folding alef seats so ألف and إلكترون keep their letters.
 */
export const ARABIC_LETTERS = ['ا','ب','ت','ث','ج','ح','خ','د','ذ','ر','ز','س','ش','ص','ض','ط','ظ','ع','غ','ف','ق','ك','ل','م','ن','ه','و','ي'] as const;
export type Difficulty = 'easy' | 'medium' | 'hard';
export type QuestionStatus = 'draft' | 'published' | 'disabled';
export interface Question {
 id: string;
 letter: string;
 text: string;
 answer: string;
 variants: string[];
 category: string;
 difficulty: Difficulty;
 status: QuestionStatus;
 createdAt: string;
 updatedAt: string;
 verification: string;
 /** A clue in words, shown when a team uses its hint. Empty: this question offers no hint. */
 hint?: string;
}
export function normalizeArabic(value: string): string {
 return String(value ?? '').normalize('NFC').replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, '').replace(/ـ/g, '').replace(/\s+/g, ' ').trim();
}
export function normalizeAlef(value: string): string {
 return normalizeArabic(value).replace(/[أإآٱ]/g, 'ا');
}
// In these words the initial ال belongs to the word, rather than an added article.
// Keep this a small explicit list instead of guessing Arabic morphology from الت… .
const lexicalAlWords = new Set('الله اللهم الذي التي الذين اللذان اللذين اللتان اللتين اللائي اللاتي الآن التهاب التهابات التماس التماسات التقاط التقاء التزام التزامات التواء التفاف التصاق التباس التئام التفات التحاق التحام التهام'.split(' '));
export function stripDefiniteArticle(value: string): string {
 const clean = normalizeArabic(value);
 if (/^[اٱ]ل$/.test(clean)) return '';
 if (lexicalAlWords.has(clean.replace(/^ٱ/, 'ا').split(' ')[0])) return clean;
 return /^[اٱ]ل(?=[ء-يٱ])/.test(clean) ? clean.slice(2) : clean;
}
export function answerInitial(answer: string): string {
 return normalizeAlef(stripDefiniteArticle(answer)).charAt(0);
}
export function isAcceptedAnswer(input: string, question: Question): boolean {
 const clean = (value:string) => normalizeArabic(value).replace(/^[«»"'“”‘’،,؛;؟?!.\s]+|[«»"'“”‘’،,؛;؟?!.\s]+$/g, '').trim();
 const entered = clean(input), normalized = normalizeAlef(entered), stem = normalizeAlef(stripDefiniteArticle(entered));
 if (!normalized || !stem || !question || typeof question.answer !== 'string') return false;
 return [question.answer, ...(Array.isArray(question.variants) ? question.variants : [])].some(answer => {
  if (typeof answer !== 'string') return false;
  const expected = clean(answer), expectedStem = normalizeAlef(stripDefiniteArticle(expected));
  // The exact comparison also accepts الف for ألف without treating its letters as an article.
  // Compare against the canonical stem only, so a doubled article is not accepted.
  return !!expectedStem && (normalized === normalizeAlef(expected) || normalized === expectedStem || stem === expectedStem);
 });
}
export function validateQuestion(candidate: Partial<Question>, existing: Question[] = []): string[] {
 if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return ['بيانات السؤال يجب أن تكون سجلًا صالحًا'];
 const errors: string[] = [];
 if (typeof candidate.id !== 'string' || !/^[A-Za-z0-9_-]{1,120}$/.test(candidate.id)) errors.push('معرّف السؤال مطلوب، ويجب أن يتكوّن من حروف لاتينية أو أرقام أو شرطة، وألا يتجاوز 120 حرفًا');
 if (!ARABIC_LETTERS.includes(candidate.letter as any)) errors.push('الحرف المستهدف غير صالح');
 if (typeof candidate.text !== 'string' || !/[\p{L}\p{N}]/u.test(candidate.text)) errors.push('اكتب نص السؤال');
 else if (candidate.text.length > 1500) errors.push('نص السؤال طويل جدًا؛ الحد الأقصى 1500 حرف');
 if (typeof candidate.answer !== 'string' || !normalizeArabic(candidate.answer)) errors.push('الإجابة مطلوبة');
 else if (answerInitial(candidate.answer) !== candidate.letter) errors.push('الإجابة لا تبدأ بالحرف المحدد بعد تجاهل «الـ» التعريف');
 else if (candidate.answer.length > 300) errors.push('الإجابة طويلة جدًا؛ الحد الأقصى 300 حرف');
 if (!Array.isArray(candidate.variants) || candidate.variants.some(v => typeof v !== 'string' || !normalizeArabic(v))) errors.push('بدائل الإجابة يجب أن تكون قائمة نصوص غير فارغة');
 else if (candidate.variants.some(v => answerInitial(v) !== candidate.letter)) errors.push('كل بديل للإجابة يجب أن يبدأ بالحرف المحدد');
 if (candidate.hint !== undefined && (typeof candidate.hint !== 'string' || candidate.hint.length > 120)) errors.push('التلميح طويل جدًا؛ الحد الأقصى 120 حرفًا');
 if (typeof candidate.category !== 'string' || !candidate.category.trim()) errors.push('التصنيف مطلوب');
 if (!['easy','medium','hard'].includes(String(candidate.difficulty))) errors.push('مستوى الصعوبة غير صالح');
 if (!['draft','published','disabled'].includes(String(candidate.status))) errors.push('حالة المراجعة غير صالحة');
 for (const field of ['createdAt','updatedAt'] as const) if (!candidate[field] || !Number.isFinite(Date.parse(candidate[field]!))) errors.push('تاريخ الإنشاء أو التحديث غير صالح');
 if (existing.some(q => q && q.id !== candidate.id && normalizeArabic(q.text) === normalizeArabic(candidate.text ?? ''))) errors.push('يوجد سؤال مطابق لهذا النص');
 if (existing.some(q => q && q.id !== candidate.id && normalizeArabic(q.text).replace(/[؟?،,.!]/g,'') === normalizeArabic(candidate.text ?? '').replace(/[؟?،,.!]/g,''))) errors.push('سؤال مكرر بعد توحيد علامات الترقيم');
 return [...new Set(errors)];
}
export function questionStats(questions: Question[]) {
 const published = questions.filter(q => q.status === 'published' && validateQuestion(q).length === 0);
 return {
  total: questions.length,
  published: published.length,
  draft: questions.filter(q=>q.status === 'draft').length,
  disabled: questions.filter(q=>q.status === 'disabled').length,
  shortfall: Math.max(0,2000-published.length),
  byLetter: Object.fromEntries(ARABIC_LETTERS.map(letter=>[letter,published.filter(q=>q.letter === letter).length])),
  updatedAt: questions.map(q=>q.updatedAt).sort().at(-1) ?? null,
 };
}
