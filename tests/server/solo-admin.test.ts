import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import {ADMIN_PASSWORD, deepKeys, startServer, type Server} from './harness';
import {issueAdminToken} from '../../server/security';
import {parseCsv, toCsv} from '../../server/bank';

let server: Server, admin: Record<string, string>;
before(async () => {
  server = await startServer();
  const login = await server.api('/admin/login', {password: ADMIN_PASSWORD});
  admin = {Authorization: `Bearer ${login.data.token}`};
});
after(async () => {await server.stop();});

const draft = (text: string, overrides: object = {}) => ({letter: 'ب', text, answer: 'بحر', variants: ['البحر'], category: 'جغرافيا', difficulty: 'medium', verification: 'مراجعة', ...overrides});
// The portal sends these POSTs with a JSON content type and no body at all.
const emptyPost = async (path: string) => (await fetch(`${server.url}/api${path}`, {method: 'POST', headers: {'Content-Type': 'application/json', ...admin}})).json() as Promise<any>;
const solo = (id: string, step: string, body: object) => server.api(`/solo/${id}/${step}`, body);

for (const count of [5, 10, 20, 30]) test(`solo plays through ${count} questions and scores accepted answers`, async () => {
  const {data} = await server.api('/solo/start', {count, timerSeconds: 0});
  assert.equal(data.state.total, count);
  let state = data.state, correctExpected = 0;
  const seen = new Set<string>();
  while (!state.done) {
    const question = state.question;
    assert.equal(seen.has(question.id), false, 'no repeats');
    seen.add(question.id);
    assert.equal(deepKeys(state).has('answer'), false, 'answer hidden until graded');
    const right = state.index % 2 === 1;
    const fixture = server.bank.all.find(q => q.id === question.id)!;
    const graded = (await solo(data.id, 'answer', {token: data.token, questionId: question.id, index: state.index, answer: right ? fixture.answer : 'غير صحيح'})).data;
    assert.equal(graded.feedback.correct, right);
    assert.equal(graded.feedback.answer, fixture.answer);
    correctExpected += right ? 1 : 0;
    state = (await solo(data.id, 'next', {token: data.token, questionId: question.id, index: state.index})).data;
  }
  assert.equal(state.correct, correctExpected);
});

test('solo rejects a wrong token, a stale index, and an empty answer before the deadline', async () => {
  const {data} = await server.api('/solo/start', {count: 5, timerSeconds: 15});
  assert.ok(data.state.deadline > Date.now());
  const q = data.state.question;
  assert.equal((await solo(data.id, 'answer', {token: 'forged', questionId: q.id, index: 1, answer: 'x'})).status, 404);
  assert.equal((await solo(data.id, 'answer', {token: data.token, questionId: q.id, index: 2, answer: 'x'})).status, 409);
  assert.equal((await solo(data.id, 'answer', {token: data.token, questionId: q.id, index: 1, answer: ' '})).status, 400);
  assert.equal((await solo(data.id, 'next', {token: data.token, questionId: q.id, index: 1})).status, 409);
});

test('admin routes refuse missing, forged and expired tokens; login refuses a wrong password', async () => {
  assert.equal((await server.api('/admin/login', {password: 'wrong'})).status, 401);
  assert.equal((await server.api('/admin/questions')).status, 401);
  assert.equal((await server.api('/admin/export?format=json')).status, 401);
  assert.equal((await server.api('/admin/import', {format: 'json', content: '[]'})).status, 401);
  assert.equal((await server.api('/admin/questions', undefined, {Authorization: 'Bearer a.b'})).status, 401);
  const expired = issueAdminToken('test-only-signing-secret', -1000);
  assert.equal((await server.api('/admin/questions', undefined, {Authorization: `Bearer ${expired}`})).status, 401);
  assert.equal((await server.api('/admin/questions', undefined, {Authorization: `Bearer ${issueAdminToken('other-secret')}`})).status, 401);
});

test('a question added in the portal is playable at once; disabling and republishing work', async () => {
  const before = server.bank.playable.length;
  const created = await server.api('/admin/questions', draft('ما المسطح المائي الواسع المالح الذي يغطي معظم الأرض؟'), admin);
  assert.equal(created.status, 200);
  assert.equal(created.data.status, 'published');
  assert.equal(server.bank.playable.length, before + 1);
  const disabled = await emptyPost(`/admin/questions/${created.data.id}/disable`);
  assert.equal(disabled.status, 'disabled');
  assert.equal(server.bank.playable.length, before);
  assert.equal((await emptyPost(`/admin/questions/${created.data.id}/publish`)).status, 'published');
  assert.equal(server.bank.playable.length, before + 1);
});

test('the portal needs only a question and an answer: letter, category and difficulty are filled in', async () => {
  const before = server.bank.playable.length;
  const {status, data} = await server.api('/admin/questions', {text: 'من جدي؟', answer: 'الناصر', variants: ['ناصر', 'أبو محمد'], letter: 'ا'}, admin);
  assert.equal(status, 200);
  assert.deepEqual([data.letter, data.category, data.difficulty, data.status, data.variants], ['ن', 'معرفة عامة', 'medium', 'published', ['ناصر']]);
  assert.equal(server.bank.playable.length, before + 1);
  for (const [text, answer] of [['', 'ناصر'], ['سؤال بلا إجابة؟', ''], ['سؤال إجابته رقم؟', '1990']]) {
    const refused = await server.api('/admin/questions', {text, answer}, admin);
    assert.equal(refused.status, 422);
    assert.equal(refused.data.errors.length, 1);
  }
  assert.equal((await server.api('/admin/questions', {text: 'من جدي؟', answer: 'ناصر'})).status, 401, 'only the signed-in owner can add');
});

test('a repeated question that differs only in hamzas gets a clear message, not a server error', async () => {
  assert.equal((await server.api('/admin/questions', draft('أين إبريق أحمد الأزرق؟'), admin)).status, 200);
  const repeated = await server.api('/admin/questions', draft('اين ابريق احمد الازرق'), admin);
  assert.equal(repeated.status, 422);
  assert.deepEqual(repeated.data.errors, ['هذا السؤال موجود في البنك من قبل']);
});

test('validation rejects a wrong initial letter and duplicate text; definite article is ignored', async () => {
  const wrong = await server.api('/admin/validate', draft('سؤال بإجابة لا تبدأ بالحرف المطلوب؟', {answer: 'نهر', variants: []}), admin);
  assert.ok(wrong.data.errors.length);
  const fine = await server.api('/admin/validate', draft('سؤال صحيح إجابته تبدأ بالحرف بعد التعريف؟', {answer: 'البحر', variants: []}), admin);
  assert.deepEqual(fine.data.errors, []);
  const text = 'سؤال مكرر عن شيء له إجابة محددة؟';
  assert.equal((await server.api('/admin/questions', draft(text), admin)).status, 200);
  const duplicate = await server.api('/admin/questions', draft(text), admin);
  assert.equal(duplicate.status, 422);
  assert.ok(duplicate.data.errors.length);
});

test('editing keeps server-side status, id and creation date', async () => {
  const created = (await server.api('/admin/questions', draft('سؤال سيتم تعديل صياغته بعد قليل؟'), admin)).data;
  const response = await fetch(`${server.url}/api/admin/questions/${created.id}`, {method: 'PUT', headers: {'Content-Type': 'application/json', ...admin}, body: JSON.stringify({...created, text: 'سؤال عُدلت صياغته بنجاح الآن؟', status: 'disabled', createdAt: '2000-01-01T00:00:00Z'})});
  const updated: any = await response.json();
  assert.equal(updated.status, 'published');
  assert.equal(updated.createdAt, created.createdAt);
  assert.equal(updated.text, 'سؤال عُدلت صياغته بنجاح الآن؟');
});

test('search filters by text, letter, status and category', async () => {
  const {data} = await server.api('/admin/questions?letter=ب&status=published&category=علوم', undefined, admin);
  assert.ok(data.questions.length > 0);
  assert.ok(data.questions.every((q: any) => q.letter === 'ب' && q.status === 'published' && q.category === 'علوم'));
  const text = await server.api(`/admin/questions?search=${encodeURIComponent('سؤال عُدلت صياغته')}`, undefined, admin);
  assert.equal(text.data.questions.length, 1);
});

test('portal import always creates drafts and reports rejected rows by number', async () => {
  const records = [draft('سؤال مستورد من ملف عن البحار والمحيطات؟', {status: 'published'}), draft(' ؟ '), draft('سؤال مستورد إجابته لا تطابق الحرف إطلاقًا؟', {answer: 'نهر', variants: []})];
  const {data} = await server.api('/admin/import', {format: 'json', content: JSON.stringify(records)}, admin);
  assert.equal(data.imported, 1);
  assert.deepEqual(data.rejected.map((r: any) => r.row), [2, 3]);
  assert.equal(server.bank.all.find(q => q.text.startsWith('سؤال مستورد من ملف'))!.status, 'draft');
});

test('CSV import accepts both variant formats; export round-trips and neutralizes formulas', async () => {
  const csv = 'letter,text,answer,variants,category,difficulty,verification\r\nب,"سؤال CSV أول، بفاصلة داخل النص؟",بحر,"[""البحر""]",جغرافيا,medium,ملاحظة\r\nب,سؤال CSV ثان عن شيء آخر تمامًا؟,بحر,بحر|البحر,جغرافيا,hard,ملاحظة\r\n';
  const {data} = await server.api('/admin/import', {format: 'csv', content: csv}, admin);
  assert.deepEqual([data.imported, data.rejected.length], [2, 0]);
  const exported = await server.api('/admin/export?format=csv', undefined, admin);
  assert.equal(exported.status, 200);
  assert.ok(exported.text.includes('سؤال CSV أول، بفاصلة داخل النص؟'));
  const json = await server.api('/admin/export?format=json', undefined, admin);
  assert.equal(json.data.length, server.bank.all.length);
  const unsafe = toCsv([{...server.bank.all[0], text: '=HYPERLINK("x")', variants: ['a']}]);
  assert.equal(parseCsv(unsafe)[0].text, `'=HYPERLINK("x")`);
});

test('public stats match the bank and health reports the transport', async () => {
  const stats = (await server.api('/bank/stats')).data;
  assert.equal(stats.published, server.bank.playable.length);
  assert.equal(Object.keys(stats.letters).length, 28);
  const health = (await server.api('/health')).data;
  assert.deepEqual([health.ok, health.transport, health.adminAuth], [true, 'websocket', 'password']);
});
