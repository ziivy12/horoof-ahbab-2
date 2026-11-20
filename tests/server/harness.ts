import {io, type Socket} from 'socket.io-client';
import {buildApp} from '../../server/app';
import {migrate, openDb, type Db} from '../../server/db';
import {hashPassword} from '../../server/security';

export const ADMIN_PASSWORD = 'test-only-password';
const SECRET = 'test-only-signing-secret';
const LETTERS = [...'ابتثجحخدذرزسشصضطظعغفقكلمنهوي'];

/** Fixture bank: one or more questions on every letter, in two categories. */
export function fixtureQuestions(perLetter = 4) {
  const now = new Date().toISOString();
  return LETTERS.flatMap((letter, l) => Array.from({length: perLetter}, (_, i) => ({
    id: `fx-${l}-${i}`, letter, text: `سؤال اختبار رقم ${l}-${i} عن حرف ${letter}؟`, answer: `${letter}جواب${i}`, variants: [],
    category: i % 2 ? 'علوم' : 'تاريخ', difficulty: 'medium', status: 'published', verification: 'test fixture', createdAt: now, updatedAt: now
  })));
}
export async function startServer(options: {questions?: any[]; db?: Db} = {}) {
  const db = options.db ?? await openDb();
  if (!options.db) await migrate(db);
  const built = await buildApp({db, sessionSecret: SECRET, adminPasswordHash: await hashPassword(ADMIN_PASSWORD), relaxedLimits: true});
  const questions = options.questions ?? fixtureQuestions();
  if (questions.length) await built.bank.importRecords(questions, {preserve: true});
  await built.app.listen({port: 0, host: '127.0.0.1'});
  const address = built.app.server.address() as {port: number};
  const url = `http://127.0.0.1:${address.port}`;
  const sockets: Socket[] = [];
  const api = async (path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const response = await fetch(url + '/api' + path, {method: body === undefined ? 'GET' : 'POST', headers: {'Content-Type': 'application/json', ...headers}, ...(body !== undefined ? {body: JSON.stringify(body)} : {})});
    const text = await response.text();
    let data: any = text;
    try {data = JSON.parse(text);} catch {/* CSV */}
    return {status: response.status, data, text};
  };
  const connect = (auth: object) => new Promise<Socket>((resolve, reject) => {
    const socket = io(url, {auth, transports: ['websocket'], reconnection: false});
    sockets.push(socket);
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
  });
  return {
    ...built, db, url, api, connect,
    stop: async (closeDb = true) => {
      sockets.forEach(socket => socket.disconnect());
      await built.close();
      if (closeDb) await db.close();
    }
  };
}
export type Server = Awaited<ReturnType<typeof startServer>>;

let sequence = 0;
export const commandId = () => `test-${++sequence}`;
/** Sends a command the way the browser does, with the current question identifiers. */
export async function act(server: Server, room: {code: string; token: string}, type: string, payload: object = {}) {
  const view = (await server.api(`/rooms/${room.code}`, undefined, {Authorization: `Bearer ${room.token}`})).data;
  const current = view.current;
  return server.api(`/rooms/${room.code}/action`, {token: room.token, action: {id: commandId(), type, payload: {...(current ? {questionId: current.id, attemptId: current.attemptId} : {}), ...payload}}});
}
export async function createRoom(server: Server, config: object = {}, local = false) {
  const {data, status} = await server.api('/rooms', {config, local});
  if (status !== 200) throw new Error(`room create failed: ${JSON.stringify(data)}`);
  return data as {code: string; token: string; role: string; state: any};
}
export async function joinPlayer(server: Server, code: string, name: string, team: 'a' | 'b') {
  const {data, status} = await server.api(`/rooms/${code}/join`, {name, team, teamName: team === 'a' ? 'فريق الشمال' : 'فريق الجنوب'});
  if (status !== 200) throw new Error(`join failed: ${JSON.stringify(data)}`);
  return data as {code: string; token: string; participantId: string; team: string; state: any};
}
/** Advances a room to open buzzers and returns the host view. */
export async function openQuestion(server: Server, host: {code: string; token: string}, cellIndex = 0) {
  const view = (await server.api(`/rooms/${host.code}`, undefined, {Authorization: `Bearer ${host.token}`})).data;
  if (view.status === 'waiting') await act(server, host, 'start');
  const free = view.cells.filter((cell: any) => !cell.owner);
  return (await act(server, host, 'select', {cellId: free[cellIndex].id})).data;
}
export const deepKeys = (value: unknown, found = new Set<string>()) => {
  if (Array.isArray(value)) value.forEach(item => deepKeys(item, found));
  else if (value && typeof value === 'object') for (const [key, item] of Object.entries(value)) {found.add(key); deepKeys(item, found);}
  return found;
};
export const waitForState = (socket: Socket, test: (state: any) => boolean, timeoutMs = 3000) => new Promise<any>((resolve, reject) => {
  const timer = setTimeout(() => {socket.off('state', handler); reject(new Error('timed out waiting for state'));}, timeoutMs);
  const handler = (state: any) => {if (test(state)) {clearTimeout(timer); socket.off('state', handler); resolve(state);}};
  socket.on('state', handler);
});
