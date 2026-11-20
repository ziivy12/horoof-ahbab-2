// Measures what QA_AND_ACCEPTANCE.md asks for, with real sockets against a running server.
// Usage: npm run latency -- https://your-host [rounds]
// Each timing runs from sending a command to a client receiving the resulting pushed state.
import {performance} from 'node:perf_hooks';
import {io, type Socket} from 'socket.io-client';

const base = process.argv[2] ?? 'http://localhost:3000', rounds = Number(process.argv[3] ?? 40);
const post = async (path: string, body: unknown) => {
  const response = await fetch(`${base}/api${path}`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  const data: any = await response.json();
  if (!response.ok) throw new Error(`${path}: ${data.error}`);
  return data;
};
const samples: Record<string, number[]> = {};
const record = (name: string, value: number) => (samples[name] ??= []).push(value);
const open = (auth: object) => new Promise<Socket>((resolve, reject) => {
  const socket = io(base, {auth, transports: ['websocket'], reconnection: false});
  // Answer the server's round-trip probes like a real phone, so buzz compensation is included.
  socket.on('rtt', (ack: unknown) => {if (typeof ack === 'function') ack();});
  socket.once('connect', () => resolve(socket)); socket.once('connect_error', reject);
});
const pushed = (socket: Socket, test: (state: any) => boolean) => new Promise<number>((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('timed out waiting for a state push')), 8000);
  const handler = (state: any) => {if (test(state)) {clearTimeout(timer); socket.off('state', handler); resolve(performance.now());}};
  socket.on('state', handler);
});

const room = await post('/rooms', {config: {size: 6, targetWins: 3, timerSeconds: 30, automaticVictory: false}, local: false});
const playerA = await post(`/rooms/${room.code}/join`, {name: 'قياس أ', team: 'a'});
const playerB = await post(`/rooms/${room.code}/join`, {name: 'قياس ب', team: 'b'});
const [host, display, socketA, socketB] = await Promise.all([open({code: room.code, token: room.token}), open({code: room.code}), open({code: room.code, token: playerA.token}), open({code: room.code, token: playerB.token})]);
let state = room.state, serial = 0;
host.on('state', next => {if (next.revision >= state.revision) state = next;});
const send = (type: string, payload: object = {}) => {
  const current = state.current, command = {id: `latency-${Date.now()}-${++serial}`, type, payload: {...(current ? {questionId: current.id, attemptId: current.attemptId} : {}), ...payload}};
  return new Promise<any>((resolve, reject) => host.emit('action', command, (result: any) => result.ok ? resolve(result.state) : reject(new Error(`${type}: ${result.error}`))));
};
await send('start');
for (let round = 0; round < rounds; round++) {
  const cell = state.cells.find((candidate: any) => !candidate.owner && !candidate.used);
  if (!cell) break;
  let started = performance.now(), arrived = pushed(display, s => s.status === 'buzzing');
  // Alternate the buzzing team, as in a real game.
  const buzzer = round % 2 ? socketB : socketA;
  const opening = pushed(buzzer, s => s.status === 'buzzing');
  try {await send('select', {cellId: cell.id});}
  catch {cell.used = true; continue;} // This letter has no unseen question left in the match.
  record('select cell → question on screen', await arrived - started);
  await opening;

  const {id: questionId, attemptId} = state.current;
  started = performance.now();
  const seenByHost = pushed(host, s => s.status === 'answering');
  const ack = new Promise<any>(resolve => buzzer.emit('buzz', {questionId, attemptId}, resolve));
  const accepted = await ack;
  if (!accepted.ok) throw new Error(`buzz rejected: ${accepted.error}`);
  record('player buzz → acknowledged', performance.now() - started);
  record('buzz → winner on host screen', await seenByHost - started);

  started = performance.now(); arrived = pushed(socketB, s => s.status === 'opponent');
  await send('incorrect');
  record('host incorrect → second team turn', await arrived - started);

  started = performance.now(); arrived = pushed(display, s => s.status === 'resolved' && !!s.current?.question?.answer);
  await send('incorrect');
  record('second incorrect → answer on screen', await arrived - started);
  await send('cancel');
  state.cells.find((candidate: any) => candidate.id === cell.id).used = true;
}
const output: Record<string, object> = {};
for (const [name, list] of Object.entries(samples)) {
  const sorted = list.sort((a, b) => a - b), at = (p: number) => Math.round(sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)] * 10) / 10;
  output[name] = {count: sorted.length, p50_ms: at(.5), p95_ms: at(.95), max_ms: at(1)};
}
console.table(output);
[host, display, socketA, socketB].forEach(socket => socket.disconnect());
process.exit(0);
