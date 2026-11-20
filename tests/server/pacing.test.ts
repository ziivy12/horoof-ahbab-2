import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import {createGame, type Question} from '../../src/shared/engine';
import {cellFeedsLeader, cellsToWin, createPicker} from '../../server/picker';
import {act, createRoom, fixtureQuestions, joinPlayer, openQuestion, startServer, type Server} from './harness';

const q = (id: string, difficulty: string): Question => ({id, letter: 'ب', text: `نص ${id}`, answer: 'باب', category: 'عامة', difficulty, status: 'published'});

test('distance to win counts the empty cells a team still needs', () => {
  const s = createGame({size: 4});
  assert.equal(cellsToWin(s.cells, 4, 'a'), 4);
  for (const row of [0, 1, 2]) s.cells.find(c => c.row === row && c.col === 0)!.owner = 'a';
  assert.equal(cellsToWin(s.cells, 4, 'a'), 1);
  // The opponent's cell blocks that column; the path has to go around it.
  s.cells.find(c => c.row === 3 && c.col === 0)!.owner = 'b';
  assert.equal(cellsToWin(s.cells, 4, 'a'), 2);
});

test('a cell that would carry a team close to winning gets the hardest question available', () => {
  const s = createGame({size: 4});
  for (const row of [0, 1, 2]) s.cells.find(c => c.row === row && c.col === 0)!.owner = 'a';
  const finishing = s.cells.find(c => c.row === 3 && c.col === 0)!, far = s.cells.find(c => c.row === 0 && c.col === 3)!;
  assert.equal(cellFeedsLeader(s, finishing), true);
  assert.equal(cellFeedsLeader(s, far), false);
  const pick = createPicker(() => 0), pool = [q('e', 'easy'), q('m', 'medium'), q('h', 'hard')];
  for (let i = 0; i < 20; i++) assert.deepEqual(pick(pool, {state: s, cell: finishing}).map(x => x.id), ['h']);
});

test('the least-used questions always come first, across games', () => {
  const uses: Record<string, number> = {a: 3, b: 1, c: 1, d: 2};
  const pick = createPicker(id => uses[id] ?? 0), s = createGame({size: 4});
  const pool = ['a', 'b', 'c', 'd'].map(id => q(id, 'medium'));
  for (let i = 0; i < 20; i++) assert.deepEqual(pick(pool, {state: s, cell: s.cells[0]}).map(x => x.id).sort(), ['b', 'c']);
});

let server: Server;
// Two questions per letter: a new room must not repeat what the first room showed.
before(async () => {server = await startServer({questions: fixtureQuestions(2)});});
after(async () => {await server.stop();});

test('a new game shows unseen questions before repeating any', async () => {
  const first = await createRoom(server);
  const opened = await openQuestion(server, first);
  const letter = opened.current.question.letter, firstId = opened.current.question.id;
  // A 6×6 board holds all 28 letters, so the first room's letter is always on it.
  const second = await createRoom(server, {size: 6});
  await act(server, second, 'start');
  const view = (await server.api(`/rooms/${second.code}`, undefined, {Authorization: `Bearer ${second.token}`})).data;
  const cell = view.cells.find((c: any) => c.letter === letter);
  const shown = (await act(server, second, 'select', {cellId: cell.id})).data.current.question.id;
  assert.notEqual(shown, firstId);
});

test('after three buzzes in a row, the same team is held back and the other team can win the race', async () => {
  const host = await createRoom(server, {size: 6}), a = await joinPlayer(server, host.code, 'أ', 'a'), b = await joinPlayer(server, host.code, 'ب', 'b');
  const buzz = (player: {token: string}, current: any) => server.api(`/rooms/${host.code}/buzz`, {token: player.token, questionId: current.id, attemptId: current.attemptId});
  for (let i = 0; i < 3; i++) {
    const opened = await openQuestion(server, host, i);
    assert.equal((await buzz(a, opened.current)).data.current.winner.team, 'a');
    await act(server, host, 'incorrect');
    await act(server, host, 'incorrect');
    await act(server, host, 'cancel');
  }
  // Alone, the held team still wins, only later.
  const alone = await openQuestion(server, host, 3), started = Date.now();
  assert.equal((await buzz(a, alone.current)).data.current.winner.team, 'a');
  assert.ok(Date.now() - started >= 600);
  await act(server, host, 'incorrect'); await act(server, host, 'incorrect'); await act(server, host, 'cancel');
  const opened = await openQuestion(server, host, 4);
  const held = buzz(a, opened.current);
  await new Promise(resolve => setTimeout(resolve, 100));
  const quick = await buzz(b, opened.current);
  assert.equal(quick.data.current.winner.team, 'b');
  assert.equal((await held).status, 409);
});

test('a phone on a slower connection is credited with its delay', async () => {
  const host = await createRoom(server, {size: 6}), fast = await joinPlayer(server, host.code, 'سريع', 'a'), slow = await joinPlayer(server, host.code, 'بطيء', 'b');
  const room = (await server.rooms.get(host.code))!;
  // Pretend both phones are connected: the fast one has no delay, the slow one 200 ms each way.
  for (const [id, rtt] of [[fast.participantId, 0], [slow.participantId, 400]] as const) {
    const member = room.participants.get(id)!; member.connections = 1; member.rtts = [rtt, rtt, rtt];
  }
  const opened = await openQuestion(server, host, 5);
  const buzz = (player: {token: string}) => server.api(`/rooms/${host.code}/buzz`, {token: player.token, questionId: opened.current.id, attemptId: opened.current.attemptId});
  const first = buzz(fast);
  await new Promise(resolve => setTimeout(resolve, 100));
  // Arrives 100 ms later but, after its 200 ms delay, was pressed 100 ms earlier.
  const second = await buzz(slow);
  assert.equal(second.data.current.winner.team, 'b');
  assert.equal((await first).status, 409);
});
