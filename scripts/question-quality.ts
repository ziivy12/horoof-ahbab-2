// Editorial checks every bank question must pass: the answer may not show in the question,
// no schoolbook filler, and no sentence that restarts midway.
const fold = (word: string) => word.normalize('NFC').replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه');
const bare = (word: string) => fold(word).replace(/^(?:[وفبلك]?ال|لل)/, '');
const words = (text: string) => text.split(/[^\p{L}]+/u).filter(Boolean).map(bare);
const FILLER = new Set(['ابن', 'ابو', 'ابي', 'بنت', 'عبد', 'ذات', 'بين']);
const BANNED = [
  /الكلمة المضادة/, /ما جمع كلمة/, /اليوم الذي يأتي/, /الشهر الميلادي/, /الحرف الذي يُكتب/, /ما الرقم/, /عدد أيام/,
  /ما لون/, /اللون الذي ينتج/, /الشيء الذي (?:نشرب|نجلس|نلبس|نكتب)/, /ما الشخص الذي/
];
export const answerKey = (answer: string) => answer.split(/\s+/).map(bare).join(' ');
export function qualityErrors(q: {text: string; answer: string}): string[] {
  const errors: string[] = [], inText = words(q.text);
  if (q.text.length < 10) errors.push('نص السؤال قصير');
  for (const word of words(q.answer)) {
    if (word.length < 3 || FILLER.has(word)) continue;
    if (inText.some(other => other === word || (word.length > 3 && other.includes(word)) || (other.length > 3 && word.startsWith(other)))) errors.push(`الإجابة تظهر في السؤال: ${word}`);
  }
  if (BANNED.some(pattern => pattern.test(q.text))) errors.push('سؤال بسيط أكثر من اللازم');
  const outsideQuotes = q.text.replace(/«[^»]*»/g, '');
  if (/(?:\.\.\.|؟)\s*\S/.test(outsideQuotes.replace(/؟$/, '').replace(/\.$/, '')) && !/^أكمل/.test(q.text)) errors.push('صياغة السؤال غير مكتملة');
  return errors;
}
