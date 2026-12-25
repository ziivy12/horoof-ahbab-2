import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import {act, commandId, createRoom, deepKeys, joinPlayer, openQuestion, startServer, waitForState, type Server} from './harness';

let server: Server;
before(async () => {server = await startServer();});
after(async () => {await server.stop();});
const bearer = (token: string) => ({Authorization: `Bearer ${token}`});
const view = async (code: string, token: string) => (await server.api(`/rooms/${code}`, undefined, bearer(token))).data;

test('host creates a six-digit room; two teams join; roles come from the server', async () => {
  const host = await createRoom(server);
  assert.match(host.code, /^[0-9]{6}$/);
  assert.equal(host.role, 'host');
  const a = await joinPlayer(server, host.code, 'سارة', 'a'), b = await joinPlayer(server, host.code, 'خالد', 'b');
  assert.equal(a.team, 'a');
  assert.equal(b.team, 'b');
  const state = await view(host.code, host.token);
  assert.equal(state.participants.length, 2);
  assert.equal(JSON.stringify(state.participants).includes('token'), false);
});

test('the room code alone cannot grant host access; the host key can', async () => {
  const host = await createRoom(server);
  assert.equal((await server.api(`/rooms/${host.code}/join-host`, {})).status, 403);
  assert.equal((await server.api(`/rooms/${host.code}/join-host`, {hostKey: 'WRONGKEY'})).status, 403);
  const joined = await server.api(`/rooms/${host.code}/join-host`, {hostKey: host.state.hostKey});
  assert.equal(joined.status, 200);
  assert.equal(joined.data.role, 'host');
  assert.equal((await act(server, {code: host.code, token: joined.data.token}, 'start')).status, 200);
});

test('the host key is never sent to players or the public screen', async () => {
  const host = await createRoom(server), player = await joinPlayer(server, host.code, 'لاعب', 'a');
  assert.equal(player.state.hostKey, undefined);
  assert.equal((await server.api(`/rooms/${host.code}`)).data.hostKey, undefined);
  assert.equal((await view(host.code, player.token)).hostKey, undefined);
});

test('players and spoofed tokens cannot run host commands', async () => {
  const host = await createRoom(server), player = await joinPlayer(server, host.code, 'لاعب', 'a');
  await act(server, host, 'start');
  for (const type of ['correct', 'incorrect', 'reveal', 'start', 'undo', 'pause', 'replace', 'beginQuestion']) {
    const result = await server.api(`/rooms/${host.code}/action`, {token: player.token, action: {id: commandId(), type, payload: {}}});
    assert.equal(result.status, 409, type);
  }
  assert.equal((await server.api(`/rooms/${host.code}/action`, {token: 'forged', action: {id: 'x', type: 'start'}})).status, 401);
  assert.equal((await server.api(`/rooms/${host.code}`, undefined, bearer('forged'))).status, 401);
  assert.equal((await server.api(`/rooms/${host.code}/action`, {token: host.token, action: {id: 'x', type: 'dropTables'}})).status, 400);
});

test('a client-supplied team on a buzz is ignored', async () => {
  const host = await createRoom(server), a = await joinPlayer(server, host.code, 'لاعب', 'a');
  const opened = await openQuestion(server, host);
  await server.api(`/rooms/${host.code}/buzz`, {token: a.token, questionId: opened.current.id, attemptId: opened.current.attemptId, team: 'b'});
  assert.equal((await view(host.code, host.token)).current.winner.team, 'a');
});

test('no question or answer reaches a player, and no answer reaches the screen, before reveal', async () => {
  const host = await createRoom(server), player = await joinPlayer(server, host.code, 'لاعب', 'a');
  const opened = await openQuestion(server, host), secret = opened.current.question;
  assert.ok(secret.answer && secret.text);
  const sockets = {player: await server.connect({code: host.code, token: player.token}), display: await server.connect({code: host.code})};
  const received: Record<string, any[]> = {player: [], display: []};
  sockets.player.on('state', state => received.player.push(state));
  sockets.display.on('state', state => received.display.push(state));
  const buzz = await server.api(`/rooms/${host.code}/buzz`, {token: player.token, questionId: opened.current.id, attemptId: opened.current.attemptId});
  await waitForState(sockets.player, state => state.status === 'answering').catch(() => {});
  const playerRest = await view(host.code, player.token), displayRest = (await server.api(`/rooms/${host.code}`)).data;
  for (const [label, payload] of [['player buzz', buzz.data], ['player rest', playerRest], ...received.player.map(state => ['player socket', state])] as [string, any][]) {
    const text = JSON.stringify(payload);
    assert.equal(text.includes(secret.answer), false, `${label} leaked the answer`);
    assert.equal(text.includes(secret.text), false, `${label} leaked the question`);
    const keys = deepKeys(payload);
    for (const key of ['answer', 'variants', 'usedQuestionIds', 'usedQuestionFingerprints', 'undoSnapshot', 'processedCommandIds', 'hostKey', 'token']) assert.equal(keys.has(key), false, `${label} exposes ${key}`);
  }
  for (const payload of [displayRest, ...received.display]) {
    assert.equal(JSON.stringify(payload).includes(secret.answer), false);
    assert.equal(deepKeys(payload).has('answer'), false);
  }
  assert.equal(displayRest.current.question.text, secret.text, 'the public screen shows the live question');
});

test('choosing a letter opens the question and buzzers with no confirmation step', async () => {
  const host = await createRoom(server);
  await act(server, host, 'start');
  const state = (await act(server, host, 'select', {cellId: host.state.cells[0].id})).data;
  assert.equal(state.status, 'buzzing');
  assert.ok(state.current.question.text);
});

test('simultaneous buzzes produce exactly one winner, over sockets and HTTP together', async () => {
  const host = await createRoom(server);
  const players = await Promise.all(Array.from({length: 12}, (_, i) => joinPlayer(server, host.code, `لاعب ${i}`, i % 2 ? 'a' : 'b')));
  const sockets = await Promise.all(players.slice(0, 6).map(player => server.connect({code: host.code, token: player.token})));
  const opened = await openQuestion(server, host);
  const payload = {questionId: opened.current.id, attemptId: opened.current.attemptId};
  const results = await Promise.all([
    ...sockets.map(socket => new Promise<any>(resolve => socket.emit('buzz', payload, resolve))),
    ...players.slice(6).map(player => server.api(`/rooms/${host.code}/buzz`, {token: player.token, ...payload}).then(result => ({ok: result.status === 200})))
  ]);
  assert.equal(results.filter(result => result.ok).length, 1);
  const state = await view(host.code, host.token);
  assert.equal(state.status, 'answering');
  assert.ok(players.some(player => player.participantId === state.current.winner.participantId));
});

test('a stale buzz from a previous attempt is rejected; a repeated press is idempotent', async () => {
  const host = await createRoom(server), a = await joinPlayer(server, host.code, 'أ', 'a'), b = await joinPlayer(server, host.code, 'ب', 'b');
  const opened = await openQuestion(server, host);
  const payload = {token: a.token, questionId: opened.current.id, attemptId: opened.current.attemptId};
  assert.equal((await server.api(`/rooms/${host.code}/buzz`, payload)).status, 200);
  assert.equal((await server.api(`/rooms/${host.code}/buzz`, payload)).status, 200, 'same press retried');
  assert.equal((await server.api(`/rooms/${host.code}/buzz`, {...payload, token: b.token})).status, 409, 'late press');
  await act(server, host, 'incorrect');
  assert.equal((await server.api(`/rooms/${host.code}/buzz`, {...payload, token: b.token})).status, 409, 'stale attempt');
});

test('wrong, wrong: turn passes without a buzz and the answer auto-reveals on the public screen', async () => {
  const host = await createRoom(server, {timerSeconds: 30}), a = await joinPlayer(server, host.code, 'أ', 'a');
  await joinPlayer(server, host.code, 'ب', 'b');
  const opened = await openQuestion(server, host), answer = opened.current.question.answer;
  const display = await server.connect({code: host.code});
  await server.api(`/rooms/${host.code}/buzz`, {token: a.token, questionId: opened.current.id, attemptId: opened.current.attemptId});
  const first = (await act(server, host, 'incorrect')).data;
  assert.equal(first.status, 'opponent');
  assert.equal(first.current.winner.team, 'b');
  assert.ok(first.current.deadline > Date.now());
  const revealed = waitForState(display, state => state.status === 'resolved');
  const second = (await act(server, host, 'incorrect')).data;
  assert.equal(second.status, 'resolved');
  assert.equal((await revealed).current.question.answer, answer);
  assert.equal(second.cells.filter((cell: any) => cell.owner).length, 0);
});

test('correct answer awards the cell and the next choice to the winning team', async () => {
  const host = await createRoom(server), a = await joinPlayer(server, host.code, 'أ', 'a');
  const opened = await openQuestion(server, host), cell = opened.current.cellId;
  await server.api(`/rooms/${host.code}/buzz`, {token: a.token, questionId: opened.current.id, attemptId: opened.current.attemptId});
  const state = (await act(server, host, 'correct')).data;
  assert.equal(state.status, 'selecting');
  assert.equal(state.chooser, 'a');
  assert.equal(state.cells.find((c: any) => c.id === cell).owner, 'a');
  assert.equal((await view(host.code, a.token)).lastResult.question.answer, opened.current.question.answer);
  const free = state.cells.find((c: any) => !c.owner).id;
  // Only the host picks letters.
  const refused = await server.api(`/rooms/${host.code}/action`, {token: a.token, action: {id: commandId(), type: 'select', payload: {cellId: free}}});
  assert.equal(refused.status, 409);
  const chosen = await act(server, host, 'select', {cellId: free});
  assert.equal(chosen.data.status, 'buzzing');
});

test('server timers move the turn and reveal the answer with nobody clicking', async () => {
  const host = await createRoom(server, {timerSeconds: 15}), a = await joinPlayer(server, host.code, 'أ', 'a');
  await joinPlayer(server, host.code, 'ب', 'b');
  const opened = await openQuestion(server, host);
  const socket = await server.connect({code: host.code, token: host.token});
  await server.api(`/rooms/${host.code}/buzz`, {token: a.token, questionId: opened.current.id, attemptId: opened.current.attemptId});
  // Shorten the live deadline rather than waiting 15 real seconds.
  const room = (await server.rooms.get(host.code))!;
  room.state = {...room.state, current: {...room.state.current!, deadline: Date.now() + 30}};
  (server.rooms as any).schedule(room);
  const transferred = await waitForState(socket, state => state.status === 'opponent');
  assert.equal(transferred.current.winner.team, 'b');
  assert.ok(transferred.current.deadline - transferred.serverTime > 14_900, 'the next team starts with its full time');
  room.state = {...room.state, current: {...room.state.current!, deadline: Date.now() + 30}};
  (server.rooms as any).schedule(room);
  const resolved = await waitForState(socket, state => state.status === 'resolved');
  assert.equal(resolved.current.answerRevealed, true);
});

test('a judgment the host gave at the last moment counts although it arrives just after zero', async () => {
  const host = await createRoom(server, {timerSeconds: 15}), a = await joinPlayer(server, host.code, 'أ', 'a');
  const opened = await openQuestion(server, host);
  await server.api(`/rooms/${host.code}/buzz`, {token: a.token, questionId: opened.current.id, attemptId: opened.current.attemptId});
  const room = (await server.rooms.get(host.code))!;
  room.state = {...room.state, current: {...room.state.current!, deadline: Date.now() - 100}};
  (server.rooms as any).schedule(room);
  const judged = await act(server, host, 'correct');
  assert.equal(judged.status, 200);
  assert.equal(room.state.lastResult!.team, 'a');
});

test('category help: per-team credit, cancel keeps it, apply spends it and narrows that one question', async () => {
  const host = await createRoom(server), a = await joinPlayer(server, host.code, 'أ', 'a'), b = await joinPlayer(server, host.code, 'ب', 'b');
  await act(server, host, 'start');
  const selected = (await act(server, host, 'select', {cellId: host.state.cells[0].id})).data;
  const context = {round: selected.round, cellId: selected.current.cellId};
  const help = (player: {token: string}) => server.api(`/rooms/${host.code}/action`, {token: player.token, action: {id: commandId(), type: 'requestCategoryHelp', payload: context}});
  const pending = (await help(a)).data.categoryHelp.pending;
  assert.equal(pending.team, 'a');
  assert.equal((await help(b)).status, 409, 'only one pending request at a time');
  const blocked = await server.api(`/rooms/${host.code}/buzz`, {token: b.token, questionId: selected.current.id, attemptId: selected.current.attemptId});
  assert.equal(blocked.status, 409, 'buzzers wait for the request');
  const cancelled = (await act(server, host, 'cancelCategoryHelp', {round: selected.round, requestId: pending.requestId, cellId: context.cellId})).data;
  assert.equal(cancelled.categoryHelp.used.a, false);
  const again = (await help(a)).data.categoryHelp.pending;
  const applied = (await act(server, host, 'applyCategoryHelp', {round: selected.round, requestId: again.requestId, cellId: context.cellId, category: 'علوم'})).data;
  assert.equal(applied.status, 'buzzing', 'question and buzzers open in one transition');
  assert.equal(applied.current.question.category, 'علوم');
  assert.equal(applied.categoryHelp.used.a, true);
  assert.equal(applied.categoryHelp.used.b, false);
  await server.api(`/rooms/${host.code}/buzz`, {token: a.token, questionId: applied.current.id, attemptId: applied.current.attemptId});
  assert.equal((await help(b)).status, 409, 'help closes at the first buzz');
});

test('questions never repeat in a match across replace, undo and help', async () => {
  const host = await createRoom(server, {size: 4});
  await act(server, host, 'start');
  const state = await view(host.code, host.token), seen = new Set<string>();
  const letterCells = state.cells.filter((cell: any) => cell.letter === state.cells[0].letter);
  let current = (await act(server, host, 'select', {cellId: letterCells[0].id})).data;
  seen.add(current.current.question.id);
  for (let i = 0; i < 3; i++) {
    const result = await act(server, host, 'replace');
    assert.equal(result.status, 200);
    current = result.data;
    assert.equal(seen.has(current.current.question.id), false);
    seen.add(current.current.question.id);
  }
  assert.equal((await act(server, host, 'replace')).status, 409, 'bank for this letter is exhausted; nothing recycles');
});

test('pause freezes the answer timer and resume restores it', async () => {
  const host = await createRoom(server, {timerSeconds: 30}), a = await joinPlayer(server, host.code, 'أ', 'a');
  const opened = await openQuestion(server, host);
  await server.api(`/rooms/${host.code}/buzz`, {token: a.token, questionId: opened.current.id, attemptId: opened.current.attemptId});
  const paused = (await act(server, host, 'pause')).data;
  assert.equal(paused.current.deadline, null);
  assert.ok(paused.pauseRemaining > 0);
  assert.equal((await act(server, host, 'correct')).status, 409);
  const resumed = (await act(server, host, 'resume')).data;
  assert.ok(resumed.current.deadline > Date.now());
});

test('host manages participants; a removed player loses access immediately', async () => {
  const host = await createRoom(server), player = await joinPlayer(server, host.code, 'أ', 'a');
  const moved = await server.api(`/rooms/${host.code}/participants/${player.participantId}`, {token: host.token, team: 'b'});
  assert.equal(moved.data.participants[0].team, 'b');
  const socket = await server.connect({code: host.code, token: player.token});
  assert.equal((await server.api(`/rooms/${host.code}/participants/${player.participantId}`, {token: player.token, remove: true})).status, 403);
  const gone = new Promise<void>(resolve => socket.once('removed', () => resolve()));
  await server.api(`/rooms/${host.code}/participants/${player.participantId}`, {token: host.token, remove: true});
  await gone;
  assert.equal((await view(host.code, player.token)).error !== undefined, true);
});

test('presence follows the socket connection', async () => {
  const host = await createRoom(server), player = await joinPlayer(server, host.code, 'أ', 'a');
  const hostSocket = await server.connect({code: host.code, token: host.token});
  const online = waitForState(hostSocket, state => state.participants[0]?.connected === true);
  const socket = await server.connect({code: host.code, token: player.token});
  await online;
  const offline = waitForState(hostSocket, state => state.participants[0]?.connected === false);
  socket.disconnect();
  await offline;
});

test('the public screen socket is read-only', async () => {
  const host = await createRoom(server);
  const display = await server.connect({code: host.code});
  const result = await new Promise<any>(resolve => display.emit('action', {id: 'x', type: 'start'}, resolve));
  assert.equal(result.ok, false);
  assert.equal(result.status, 403);
});

test('bad socket credentials are refused', async () => {
  const host = await createRoom(server);
  await assert.rejects(server.connect({code: host.code, token: 'forged'}), /unauthorized/);
  await assert.rejects(server.connect({code: '000000x'}), /not_found/);
});

test('cross-site writes and non-JSON writes are refused', async () => {
  assert.equal((await server.api('/rooms', {}, {Origin: 'https://evil.example'})).status, 403);
  const response = await fetch(server.url + '/api/rooms', {method: 'POST', headers: {'Content-Type': 'text/plain'}, body: '{}'});
  assert.equal(response.status, 415);
});

test('local rooms are host-run: host records the buzz and players cannot join', async () => {
  const host = await createRoom(server, {}, true);
  assert.equal(host.state.local, true);
  assert.equal((await server.api(`/rooms/${host.code}/join`, {name: 'س', team: 'a'})).status, 409);
  await openQuestion(server, host);
  const state = (await act(server, host, 'buzz', {team: 'b'})).data;
  assert.equal(state.current.winner.team, 'b');
});

test('hidden mode shows only the chosen letter on the public screen', async () => {
  const host = await createRoom(server, {mode: 'hidden'});
  await act(server, host, 'start');
  const cell = host.state.cells[3];
  await act(server, host, 'select', {cellId: cell.id});
  const display = (await server.api(`/rooms/${host.code}`)).data;
  assert.equal(display.cells.find((c: any) => c.id === cell.id).letter, cell.letter);
  assert.equal(display.cells.filter((c: any) => c.letter).length, 1);
});

test('rooms survive a server restart with sessions, state and used questions intact', async () => {
  const local = await startServer();
  const host = await createRoom(local, {timerSeconds: 30}), player = await joinPlayer(local, host.code, 'أ', 'a');
  const opened = await openQuestion(local, host);
  await local.api(`/rooms/${host.code}/buzz`, {token: player.token, questionId: opened.current.id, attemptId: opened.current.attemptId});
  await local.stop(false);
  const restarted = await startServer({db: local.db, questions: []});
  try {
    const state = (await restarted.api(`/rooms/${host.code}`, undefined, bearer(host.token))).data;
    assert.equal(state.status, 'answering');
    assert.equal(state.current.winner.name, 'أ');
    assert.ok(state.usedQuestionIds.includes(opened.current.question.id));
    assert.equal((await act(restarted, host, 'correct')).status, 200);
    assert.equal((await restarted.api(`/rooms/${host.code}`, undefined, bearer(player.token))).status, 200);
  } finally {await restarted.stop();}
});

test('after a restart the room revision never goes backwards, so open phones keep accepting updates', async () => {
  const local = await startServer();
  const host = await createRoom(local), player = await joinPlayer(local, host.code, 'أ', 'a');
  // Presence changes raise the revision without being saved at once; a restart must still stay ahead of them.
  for (let i = 0; i < 4; i++) (await local.connect({code: host.code, token: player.token})).disconnect();
  await new Promise(resolve => setTimeout(resolve, 150));
  const before = (await local.api(`/rooms/${host.code}`, undefined, bearer(player.token))).data.revision;
  await local.stop(false);
  const restarted = await startServer({db: local.db, questions: []});
  try {
    const after = (await restarted.api(`/rooms/${host.code}`, undefined, bearer(player.token))).data.revision;
    assert.ok(after >= before, `revision went from ${before} back to ${after}`);
  } finally {await restarted.stop();}
});

test('an empty bank gives a clear error rather than a dead room', async () => {
  const empty = await startServer({questions: []});
  try {
    const result = await empty.api('/rooms', {config: {}});
    assert.equal(result.status, 409);
    assert.match(result.data.error, /لا توجد أسئلة/);
  } finally {await empty.stop();}
});

test('the first participant of each team names it; later members join the named team', async () => {
  const host = await createRoom(server);
  const nameless = await server.api(`/rooms/${host.code}/join`, {name: 'سارة', team: 'a'});
  assert.equal(nameless.status, 400);
  const first = await server.api(`/rooms/${host.code}/join`, {name: 'سارة', team: 'a', teamName: 'النسور'});
  assert.equal(first.status, 200);
  const second = await server.api(`/rooms/${host.code}/join`, {name: 'نورة', team: 'a', teamName: 'اسم آخر'});
  assert.equal(second.status, 200);
  const state = await view(host.code, host.token);
  assert.deepEqual(state.teams.map((t: any) => t.name), ['النسور', 'الفريق البرتقالي']);
});

test('both teams keep the name they typed: paused game, stale host settings, leftover host names', async () => {
  const host = await createRoom(server, {teamNames: ['قديم', 'أقدم']});
  assert.deepEqual(host.state.teams.map((t: any) => t.name), ['الفريق الأخضر', 'الفريق البرتقالي']);
  await act(server, host, 'start');
  await act(server, host, 'pause');
  assert.equal((await server.api(`/rooms/${host.code}/join`, {team: 'a', teamName: 'النسور'})).status, 200);
  assert.equal((await server.api(`/rooms/${host.code}/join`, {team: 'b', teamName: 'الصقور'})).status, 200);
  await act(server, host, 'resume');
  await act(server, host, 'updateSettings', {settings: {timerSeconds: 45, teamNames: ['النسور', 'الفريق البرتقالي']}});
  const state = await view(host.code, host.token);
  assert.equal(state.config.timerSeconds, 45);
  assert.deepEqual(state.teams.map((t: any) => t.name), ['النسور', 'الصقور']);
  await act(server, host, 'updateSettings', {settings: {teamNames: ['النسور', 'الأسود']}});
  assert.equal((await view(host.code, host.token)).teams[1].name, 'الأسود');
});

test('joining needs no personal name; a buzz is announced by team', async () => {
  const host = await createRoom(server);
  const a = (await server.api(`/rooms/${host.code}/join`, {team: 'a', teamName: 'النسور'})).data;
  const opened = await openQuestion(server, host);
  const buzzed = await server.api(`/rooms/${host.code}/buzz`, {token: a.token, questionId: opened.current.id, attemptId: opened.current.attemptId});
  assert.equal(buzzed.data.current.winner.name, 'النسور');
});
