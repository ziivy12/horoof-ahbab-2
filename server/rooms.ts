import {randomInt, randomUUID} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {DEFAULT_CONFIG, applyCommand, cleanConfig, createGame, expireDeadline, playableQuestions, publicState, type Actor, type Command, type Config, type GameState, type TeamId} from '../src/shared/engine';
import type {Bank} from './bank';
import type {Db} from './db';
import {observe} from './metrics';
import {createPicker} from './picker';
import {HttpError, hashToken, newHostKey, newToken, safeEqual} from './security';

export type SessionRole = 'host' | 'player' | 'display';
export interface Session {role: SessionRole; participantId?: string}
export interface Participant {id: string; name: string; team: TeamId; connections: number; rtts?: number[]}
interface BuzzEntry {session: Session; payload: {questionId?: unknown; attemptId?: unknown}; pressedAt: number; resolve: (state: GameState) => void; reject: (error: unknown) => void}
export interface Room {
  code: string; local: boolean; hostKey: string; state: GameState; revision: number;
  participants: Map<string, Participant>; sessions: Map<string, Session>;
  connections: number; lastActive: number; timer?: NodeJS.Timeout; saveTimer?: NodeJS.Timeout; saving?: Promise<void>;
  /** Consecutive buzzes won by the same team. Server memory only. */
  streak?: {team: TeamId; count: number};
  /** Presses collected for the current attempt until the slowest connection could have arrived. */
  window?: {attemptId: string; entries: BuzzEntry[]; timer?: NodeJS.Timeout};
}
const TIMER_CHOICES = [0, 15, 30, 45, 60, 90];
const MAX_PARTICIPANTS = 200;
const SAVE_DELAY_MS = 40;
// After a team wins this many buzzes in a row, its presses wait briefly so the other team can get in.
const STREAK_LIMIT = 3;
const STREAK_HOLD_MS = 700;
// Each phone's one-way delay (half its measured round trip) is subtracted from its press time,
// so the fastest hand wins rather than the fastest connection. Capped so a bad link cannot
// stall the game, and so a phone cannot claim an unlimited head start.
const MAX_COMPENSATION_MS = 250;
const RTT_SAMPLES = 5;
const ALLOWED_COMMANDS = new Set(['start', 'select', 'beginQuestion', 'requestCategoryHelp', 'useHint', 'applyCategoryHelp', 'cancelCategoryHelp', 'open', 'close', 'buzz', 'correct', 'transfer', 'incorrect', 'replace', 'reveal', 'cancel', 'pause', 'resume', 'nextRound', 'declare', 'undo', 'updateSettings']);
const cleanName = (value: unknown, limit: number) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, limit);
const arabic = /[؀-ۿ]/;
/** Engine assertions carry reviewed Arabic messages; anything else stays out of responses. */
export const toHttpError = (error: unknown): HttpError => {
  if (error instanceof HttpError) return error;
  const message = error instanceof Error ? error.message : '';
  return arabic.test(message) ? new HttpError(409, message) : new HttpError(400, 'طلب غير صالح');
};
const sanitizeConfig = (input: unknown): Partial<Config> => {
  const config = (input && typeof input === 'object' ? {...input} : {}) as Partial<Config>;
  if (config.timerSeconds !== undefined && !TIMER_CHOICES.includes(Number(config.timerSeconds))) delete config.timerSeconds;
  for (const key of ['teamNames', 'colors'] as const) if (config[key] !== undefined && !Array.isArray(config[key])) delete config[key];
  return config;
};

export class RoomManager {
  private rooms = new Map<string, Room>();
  private loading = new Map<string, Promise<Room | null>>();
  /** Set by the realtime layer; called after every committed change. */
  onChange: (room: Room) => void = () => {};
  onRemoved: (room: Room, participantId: string) => void = () => {};

  private picker;
  constructor(private db: Db, private bank: Bank) {this.picker = createPicker(bank.uses);}

  private playable() {return this.bank.playable;}

  async create(rawConfig: unknown, local: boolean) {
    const questions = this.playable();
    if (!questions.length) throw new HttpError(409, 'لا توجد أسئلة منشورة بعد. انشر أسئلة من بوابة الأسئلة أولًا.');
    const config = sanitizeConfig(rawConfig);
    // In an online room the teams name themselves; names left over from the host's last game are ignored.
    if (local !== true) delete config.teamNames;
    const state = createGame(config, questions);
    const token = newToken(), tokenHash = hashToken(token), hostKey = newHostKey();
    for (let attempt = 0; attempt < 20; attempt++) {
      const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
      if (this.rooms.has(code)) continue;
      const {rows} = await this.db.query(
        `insert into rooms (code, local, host_key, revision, state) values ($1,$2,$3,1,$4::jsonb) on conflict (code) do nothing returning code`,
        [code, local === true, hostKey, JSON.stringify(state)]);
      if (!rows.length) continue;
      await this.db.query(`insert into room_sessions (token_hash, room_code, role) values ($1,$2,'host')`, [tokenHash, code]);
      const room: Room = {code, local: local === true, hostKey, state, revision: 1, participants: new Map(), sessions: new Map([[tokenHash, {role: 'host'}]]), connections: 0, lastActive: Date.now()};
      this.rooms.set(code, room);
      return {room, token};
    }
    throw new HttpError(503, 'تعذر إنشاء رمز مسابقة. حاول مجددًا.');
  }

  /** Each room has one in-memory owner, so concurrent requests cannot both load it. */
  async get(code: string): Promise<Room | null> {
    if (!/^[0-9]{6}$/.test(code)) return null;
    const cached = this.rooms.get(code);
    if (cached) return cached;
    let pending = this.loading.get(code);
    if (!pending) {
      pending = this.load(code).finally(() => this.loading.delete(code));
      this.loading.set(code, pending);
    }
    return pending;
  }
  private async load(code: string): Promise<Room | null> {
    const {rows} = await this.db.query('select code, local, host_key, revision, state from rooms where code = $1', [code]);
    const row = rows[0];
    if (!row) return null;
    const [participants, sessions] = await Promise.all([
      this.db.query('select id, name, team from room_participants where room_code = $1 order by joined_at', [code]),
      this.db.query('select token_hash, role, participant_id from room_sessions where room_code = $1', [code])
    ]);
    const room: Room = {
      code, local: row.local, hostKey: row.host_key, revision: Number(row.revision),
      state: typeof row.state === 'string' ? JSON.parse(row.state) : row.state,
      participants: new Map(participants.rows.map(p => [p.id, {id: p.id, name: p.name, team: p.team, connections: 0}])),
      sessions: new Map(sessions.rows.map(s => [s.token_hash, {role: s.role, participantId: s.participant_id ?? undefined}])),
      connections: 0, lastActive: Date.now()
    };
    this.rooms.set(code, room);
    this.settle(room);
    return room;
  }

  authenticate(room: Room, token?: unknown): Session | null {
    if (typeof token !== 'string' || !token) return null;
    return room.sessions.get(hashToken(token)) ?? null;
  }

  /** True while a team still carries its colour-based placeholder name. */
  teamUnnamed(room: Room, team: TeamId): boolean {
    const index = team === 'a' ? 0 : 1;
    return room.state.config.teamNames[index] === DEFAULT_CONFIG.teamNames[index];
  }
  /** Independent of the game phase, so it also works while the game is paused or mid-question. */
  private nameTeam(room: Room, team: TeamId, name: string): void {
    const next = structuredClone(room.state), index = team === 'a' ? 0 : 1;
    next.config.teamNames[index] = name; next.teams[index].name = name;
    next.version++; next.updatedAt = Date.now();
    this.commit(room, next);
  }
  async join(room: Room, rawName: unknown, team: unknown, rawTeamName?: unknown) {
    if (room.local) throw new HttpError(409, 'هذه مسابقة محلية يديرها المضيف من جهاز واحد');
    // People are identified by their team; a personal name is optional and no longer asked for.
    const name = cleanName(rawName, 32);
    if (team !== 'a' && team !== 'b') throw new HttpError(400, 'اختر فريقك أولًا');
    // The first participant of each team names it; later members join the named team.
    const teamName = cleanName(rawTeamName, 30);
    if (this.teamUnnamed(room, team) && !teamName) throw new HttpError(400, 'اكتب اسم فريقك أولًا');
    if (room.participants.size >= MAX_PARTICIPANTS) throw new HttpError(409, 'اكتمل عدد المشاركين في هذه المسابقة');
    const id = `p-${randomUUID()}`, token = newToken(), tokenHash = hashToken(token);
    await this.db.query('insert into room_participants (id, room_code, name, team) values ($1,$2,$3,$4)', [id, room.code, name, team]);
    await this.db.query(`insert into room_sessions (token_hash, room_code, role, participant_id) values ($1,$2,'player',$3)`, [tokenHash, room.code, id]);
    room.participants.set(id, {id, name, team, connections: 0});
    room.sessions.set(tokenHash, {role: 'player', participantId: id});
    if (teamName && this.teamUnnamed(room, team)) this.nameTeam(room, team, teamName);
    this.touch(room);
    return {token, participantId: id, team};
  }

  /** A room code alone admits players only. Controlling a room needs its separate host key. */
  async joinHost(room: Room, hostKey: unknown) {
    const key = String(hostKey ?? '').trim().toUpperCase();
    if (!key || !safeEqual(key, room.hostKey)) throw new HttpError(403, 'مفتاح المضيف غير صحيح');
    const token = newToken(), tokenHash = hashToken(token);
    await this.db.query(`insert into room_sessions (token_hash, room_code, role) values ($1,$2,'host')`, [tokenHash, room.code]);
    room.sessions.set(tokenHash, {role: 'host'});
    return {token};
  }

  private actor(room: Room, session: Session): Actor {
    if (session.role === 'host') return {role: 'host', name: room.state.config.hostName};
    const member = session.participantId ? room.participants.get(session.participantId) : undefined;
    if (session.role !== 'player' || !member) throw new HttpError(403, 'هذه العملية غير مسموحة');
    // Identity and team come from the server record, never from the request.
    return {role: 'participant', participantId: member.id, name: member.name || room.state.teams.find(t => t.id === member.team)!.name, team: member.team};
  }

  /** Synchronous from read to commit: Node cannot interleave a second command inside it. */
  command(room: Room, session: Session, raw: unknown): GameState {
    const started = performance.now();
    const input = raw as Partial<Command> | null;
    if (!input || typeof input !== 'object' || typeof input.id !== 'string' || typeof input.type !== 'string') throw new HttpError(400, 'طلب غير صالح');
    if (!ALLOWED_COMMANDS.has(input.type)) throw new HttpError(400, 'عملية غير معروفة');
    const payload = input.payload && typeof input.payload === 'object' && !Array.isArray(input.payload) ? {...input.payload} : {};
    if (input.type === 'updateSettings') {
      const settings = sanitizeConfig(payload.settings ?? {});
      // A settings form opened before a team named itself still holds the placeholder; never let it undo the name.
      if (settings.teamNames) {
        const given = settings.teamNames;
        settings.teamNames = room.state.config.teamNames.map((current, i) => {
          const wanted = cleanName(given[i], 30);
          return !wanted || wanted === DEFAULT_CONFIG.teamNames[i] ? current : wanted;
        }) as [string, string];
      }
      payload.settings = settings;
    }
    const command: Command = {id: input.id, type: input.type, payload};
    let next: GameState;
    const before = room.state;
    try {next = applyCommand(before, command, this.actor(room, session), input.type === 'buzz' ? [] : this.playable(), Date.now(), this.picker);}
    catch (error) {throw toHttpError(error);}
    if (next !== before) {
      const shown = next.current?.question.id;
      if (shown && shown !== before.current?.question.id) this.bank.markUsed(shown);
      const winner = next.current?.winner;
      if (input.type === 'buzz' && winner && !before.current?.winner) {
        room.streak = room.streak?.team === winner.team ? {team: winner.team, count: room.streak.count + 1} : {team: winner.team, count: 1};
      }
      this.commit(room, next);
    }
    observe(`engine.${input.type}`, performance.now() - started);
    return room.state;
  }
  buzz(room: Room, session: Session, payload: {questionId?: unknown; attemptId?: unknown; team?: unknown}): GameState {
    if (session.role !== 'player') throw new HttpError(403, 'الجرس للمشاركين');
    const {questionId, attemptId} = payload ?? {};
    if (typeof questionId !== 'string' || typeof attemptId !== 'string') throw new HttpError(400, 'طلب غير صالح');
    // One participant has one possible buzz for an attempt, so retries over HTTP are harmless.
    return this.command(room, session, {id: `buzz:${session.participantId}:${attemptId}`.slice(0, 200), type: 'buzz', payload: {questionId, attemptId}});
  }
  /** Same as buzz, except a team on a winning streak is held back for a moment first. */
  /** Records a round trip measured by the server for this participant's socket. */
  recordRtt(room: Room, session: Session, rtt: number): void {
    const member = session.participantId ? room.participants.get(session.participantId) : undefined;
    if (!member || !Number.isFinite(rtt) || rtt < 0 || rtt > 5000) return;
    member.rtts = [...(member.rtts ?? []), rtt].slice(-RTT_SAMPLES);
  }
  /** One-way delay estimate: half the median recent round trip, capped. */
  delayOf(member?: Participant): number {
    const rtts = [...(member?.rtts ?? [])].sort((a, b) => a - b);
    if (!rtts.length) return 0;
    return Math.min(MAX_COMPENSATION_MS, Math.round(rtts[Math.floor(rtts.length / 2)] / 2));
  }
  /**
   * Presses are collected briefly and the earliest estimated press time wins: arrival minus that
   * phone's delay, plus a hold for a team on a winning streak. The window closes once the slowest
   * connected phone could no longer beat the current leader.
   */
  buzzPaced(room: Room, session: Session, payload: {questionId?: unknown; attemptId?: unknown}): Promise<GameState> {
    const member = session.participantId ? room.participants.get(session.participantId) : undefined;
    const {status, current} = room.state;
    const open = session.role === 'player' && member && status === 'buzzing' && current && !current.winner && !room.state.paused &&
      payload?.attemptId === current.attemptId && payload?.questionId === current.id && !current.failedTeams.includes(member.team);
    if (!open) return Promise.resolve().then(() => this.buzz(room, session, payload));
    if (room.window && room.window.attemptId !== current!.attemptId) {clearTimeout(room.window.timer); this.closeWindow(room, room.window);}
    room.window ??= {attemptId: current!.attemptId, entries: []};
    const window = room.window!;
    if (window.entries.some(entry => entry.session === session)) return Promise.resolve().then(() => this.buzz(room, session, payload));
    const held = room.streak?.team === member!.team && room.streak.count >= STREAK_LIMIT ? STREAK_HOLD_MS : 0;
    const pressedAt = Date.now() - this.delayOf(member) + held;
    return new Promise<GameState>((resolve, reject) => {
      window.entries.push({session, payload, pressedAt, resolve, reject});
      const slowest = Math.max(0, ...[...room.participants.values()].filter(p => p.connections > 0).map(p => this.delayOf(p)));
      const closesAt = Math.min(...window.entries.map(entry => entry.pressedAt)) + slowest;
      clearTimeout(window.timer);
      window.timer = setTimeout(() => this.closeWindow(room, window), Math.max(0, closesAt - Date.now()));
    });
  }
  private closeWindow(room: Room, window: NonNullable<Room['window']>): void {
    if (room.window === window) room.window = undefined;
    const ordered = [...window.entries].sort((a, b) => a.pressedAt - b.pressedAt);
    for (const entry of ordered) {
      try {entry.resolve(this.buzz(room, entry.session, entry.payload));}
      catch (error) {entry.reject(error);}
    }
  }

  async updateParticipant(room: Room, id: string, change: {team?: unknown; remove?: unknown}) {
    const member = room.participants.get(id);
    if (!member) throw new HttpError(404, 'المشارك غير موجود');
    if (room.state.current?.winner?.participantId === id || room.state.categoryHelp?.pending) throw new HttpError(409, 'لا يمكن تعديل المشارك أثناء إجابته أو أثناء طلب مساعدة');
    if (change.remove === true) {
      await this.db.query('delete from room_participants where id = $1', [id]);
      room.participants.delete(id);
      for (const [hash, session] of room.sessions) if (session.participantId === id) room.sessions.delete(hash);
      this.onRemoved(room, id);
    } else if (change.team === 'a' || change.team === 'b') {
      await this.db.query('update room_participants set team = $1 where id = $2', [change.team, id]);
      member.team = change.team;
    } else throw new HttpError(400, 'طلب غير صالح');
    this.touch(room);
  }

  /** Presence and membership: revision moves, game version does not. */
  touch(room: Room): void {
    room.revision++; room.lastActive = Date.now();
    this.onChange(room);
  }
  private commit(room: Room, next: GameState): void {
    room.state = next; room.revision++; room.lastActive = Date.now();
    this.schedule(room);
    this.onChange(room);       // Push to every client before any database I/O.
    this.queueSave(room);
  }
  /** Applies an expired timer, then arms the single timer for the next deadline. */
  private settle(room: Room): void {
    const next = expireDeadline(room.state);
    if (next !== room.state) {this.commit(room, next); return;}
    this.schedule(room);
  }
  private schedule(room: Room): void {
    clearTimeout(room.timer); room.timer = undefined;
    const {current, paused, status} = room.state;
    const legacyTransfer = status === 'opponent' && current && !current.winner && current.failedTeams.length === 1 && !current.answerRevealed;
    if (legacyTransfer) {room.timer = setTimeout(() => this.settle(room), 0); return;}
    if (paused || !current?.deadline || !current.winner) return;
    room.timer = setTimeout(() => this.settle(room), Math.max(0, current.deadline - Date.now()) + 2);
    room.timer.unref?.();
  }

  private queueSave(room: Room): void {
    if (room.saveTimer) return;
    room.saveTimer = setTimeout(() => {room.saveTimer = undefined; void this.save(room);}, SAVE_DELAY_MS);
  }
  private save(room: Room): Promise<void> {
    const run = async () => {
      const started = performance.now(), revision = room.revision;
      try {
        await this.db.query(
          `update rooms set state = $2::jsonb, revision = $3, last_active_at = now() where code = $1 and revision <= $3`,
          [room.code, JSON.stringify(room.state), revision]);
        observe('db.saveRoom', performance.now() - started);
      } catch (error) {
        console.error(JSON.stringify({level: 'error', msg: 'room save failed', code: room.code, error: (error as Error).message}));
        setTimeout(() => this.queueSave(room), 1000).unref?.();
      }
    };
    room.saving = (room.saving ?? Promise.resolve()).then(run);
    return room.saving;
  }

  private projected(room: Room, role: SessionRole) {
    const engineRole = role === 'player' ? 'participant' : role;
    return {
      ...publicState(room.state, engineRole), code: room.code, local: room.local, revision: room.revision, serverTime: Date.now(),
      participants: [...room.participants.values()].map((p, index) => ({id: p.id, name: p.name || `مشارك ${index + 1}`, team: p.team, connected: p.connections > 0})),
      ...(role === 'host' ? {hostKey: room.hostKey} : {})
    };
  }
  project(room: Room, role: SessionRole) {return this.projected(room, role);}
  projectAll(room: Room) {return {host: this.projected(room, 'host'), player: this.projected(room, 'player'), display: this.projected(room, 'display')};}

  connectionChanged(room: Room, session: Session, delta: 1 | -1): void {
    room.connections += delta;
    const member = session.participantId ? room.participants.get(session.participantId) : undefined;
    if (member) {
      const before = member.connections > 0;
      member.connections = Math.max(0, member.connections + delta);
      if (before !== member.connections > 0) this.touch(room);
    }
  }

  /** Idle rooms leave memory; they reload on the next request. */
  async sweep(now = Date.now(), idleMs = 3600_000, retentionDays = 30): Promise<void> {
    for (const [code, room] of this.rooms) {
      if (room.connections === 0 && now - room.lastActive > idleMs) {
        clearTimeout(room.timer); clearTimeout(room.saveTimer);
        await this.save(room);
        this.rooms.delete(code);
      }
    }
    await this.db.query(`delete from rooms where last_active_at < now() - make_interval(days => $1)`, [retentionDays]);
    await this.db.query('delete from solo_sessions where expires_at < now()');
  }
  async flush(): Promise<void> {
    await Promise.all([...this.rooms.values()].map(room => {clearTimeout(room.saveTimer); room.saveTimer = undefined; clearTimeout(room.timer); return this.save(room);}));
  }
}
export {cleanConfig, playableQuestions};
