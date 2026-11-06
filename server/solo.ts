import {randomInt, randomUUID} from 'node:crypto';
import {isAcceptedAnswer, type Question} from '../src/shared/questions';
import type {Bank} from './bank';
import type {Db} from './db';
import {HttpError, hashToken, newToken, safeEqual} from './security';

interface SoloState {questions: Question[]; timerSeconds: number; index: number; correct: number; deadline: number | null; feedback: {correct: boolean; answer: string} | null; done: boolean}
const COUNTS = [5, 10, 20, 30], TIMERS = [0, 15, 30, 60];
const GRACE_MS = 1000;
const shuffled = <T,>(items: T[]) => {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i--) {const j = randomInt(i + 1); [list[i], list[j]] = [list[j], list[i]];}
  return list;
};
// The answer stays on the server until this question has been graded.
const view = (s: SoloState) => {
  const q = s.questions[s.index - 1];
  return {
    total: s.questions.length, index: s.index, correct: s.correct, deadline: s.deadline, feedback: s.feedback, done: s.done, serverTime: Date.now(),
    ...(s.done ? {} : {question: {id: q.id, text: q.text, letter: q.letter, category: q.category}})
  };
};

export class Solo {
  constructor(private db: Db, private bank: Bank) {}

  async start(input: any) {
    const count = COUNTS.includes(input?.count) ? input.count : 10;
    const timerSeconds = TIMERS.includes(input?.timerSeconds) ? input.timerSeconds : 0;
    const questions = shuffled(this.bank.playable as unknown as Question[]).slice(0, count);
    if (!questions.length) throw new HttpError(409, 'لا توجد أسئلة منشورة بعد');
    const id = `s-${randomUUID()}`, token = newToken();
    const state: SoloState = {questions, timerSeconds, index: 1, correct: 0, deadline: timerSeconds ? Date.now() + timerSeconds * 1000 : null, feedback: null, done: false};
    await this.db.query(`insert into solo_sessions (id, token_hash, state, expires_at) values ($1,$2,$3::jsonb, now() + interval '1 day')`, [id, hashToken(token), JSON.stringify(state)]);
    return {id, token, state: view(state)};
  }
  private async load(id: string, input: any): Promise<SoloState> {
    const {rows} = await this.db.query('select token_hash, state from solo_sessions where id = $1', [id]);
    const row = rows[0];
    if (!row || typeof input?.token !== 'string' || !safeEqual(row.token_hash, hashToken(input.token))) throw new HttpError(404, 'انتهى هذا التحدي');
    const state: SoloState = typeof row.state === 'string' ? JSON.parse(row.state) : row.state;
    // A delayed request must never be applied to a later question.
    if (input.index !== state.index || (!state.done && input.questionId !== state.questions[state.index - 1].id)) throw new HttpError(409, 'هذا الطلب يخص سؤالًا سابقًا');
    return state;
  }
  private save(id: string, state: SoloState) {return this.db.query('update solo_sessions set state = $2::jsonb where id = $1', [id, JSON.stringify(state)]);}

  async answer(id: string, input: any) {
    const state = await this.load(id, input);
    if (state.done || state.feedback) return view(state);
    const q = state.questions[state.index - 1];
    const text = typeof input.answer === 'string' ? input.answer.slice(0, 200) : '';
    const expired = state.deadline !== null && Date.now() >= state.deadline;
    if (!text.trim() && !expired) throw new HttpError(400, 'اكتب إجابتك أولًا');
    const inTime = state.deadline === null || Date.now() <= state.deadline + GRACE_MS;
    const correct = inTime && isAcceptedAnswer(text, q);
    state.correct += correct ? 1 : 0;
    state.feedback = {correct, answer: q.answer};
    state.deadline = null;
    await this.save(id, state);
    return view(state);
  }
  async next(id: string, input: any) {
    const state = await this.load(id, input);
    if (state.done) return view(state);
    if (!state.feedback) throw new HttpError(409, 'أجب عن السؤال أولًا');
    state.feedback = null;
    if (state.index >= state.questions.length) state.done = true;
    else {
      state.index++;
      state.deadline = state.timerSeconds ? Date.now() + state.timerSeconds * 1000 : null;
    }
    await this.save(id, state);
    return view(state);
  }
}
