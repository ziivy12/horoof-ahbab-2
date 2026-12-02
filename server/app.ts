import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {performance} from 'node:perf_hooks';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, {type FastifyReply, type FastifyRequest} from 'fastify';
import {Server, type Socket} from 'socket.io';
import {Bank, parseImport, toCsv} from './bank';
import type {Db} from './db';
import {observe, report} from './metrics';
import {RoomManager, toHttpError, type Room, type Session} from './rooms';
import {HttpError, issueAdminToken, verifyAdminToken, verifyPassword} from './security';
import {Solo} from './solo';

export interface AppOptions {
  db: Db; sessionSecret: string; adminPasswordHash?: string; publicOrigin?: string;
  staticDir?: string; release?: string; trustProxy?: boolean; relaxedLimits?: boolean;
}
const SMALL_BODY = 64 * 1024, IMPORT_BODY = 8 * 1024 * 1024;
const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self' ws: wss:; frame-ancestors 'self'; base-uri 'self'; form-action 'self'";

export async function buildApp(options: AppOptions) {
  const {db, sessionSecret, adminPasswordHash} = options;
  const bank = new Bank(db), rooms = new RoomManager(db, bank), solo = new Solo(db, bank);
  await bank.reload();

  const app = Fastify({logger: false, trustProxy: options.trustProxy ?? false, bodyLimit: SMALL_BODY});
  const limit = (max: number): {config?: any} => options.relaxedLimits ? {} : {config: {rateLimit: {max, timeWindow: '1 minute'}}};
  await app.register(rateLimit, {global: true, max: options.relaxedLimits ? 1_000_000 : 1500, timeWindow: '1 minute', errorResponseBuilder: () => new HttpError(429, 'طلبات كثيرة. انتظر قليلًا ثم حاول مجددًا.')});

  // Admin publish and disable POST an empty body with a JSON content type.
  app.addContentTypeParser('application/json', {parseAs: 'string'}, (_request, body, done) => {
    if (!body) return done(null, undefined);
    try {done(null, JSON.parse(body as string));}
    catch {done(new HttpError(400, 'طلب غير صالح'));}
  });

  // PUBLIC_SITE_ORIGIN may list several origins, comma separated, when the pages are served elsewhere (Wix).
  const allowedOrigins = (options.publicOrigin ?? '').split(',').map(value => value.trim().replace(/\/$/, '')).filter(Boolean);
  const originAllowed = (origin: string | undefined, host: string | undefined) => {
    if (!origin) return true;
    try {
      const url = new URL(origin);
      return allowedOrigins.includes(url.origin) || url.host === host;
    } catch {return false;}
  };

  app.addHook('onRequest', async (request, reply) => {
    (request as any).startedAt = performance.now();
    reply.header('X-Content-Type-Options', 'nosniff').header('Referrer-Policy', 'same-origin').header('Content-Security-Policy', CSP);
    if (!request.url.startsWith('/api/')) return;
    reply.header('Cache-Control', 'no-store');
    const origin = request.headers.origin;
    if (origin && allowedOrigins.includes(origin.replace(/\/$/, ''))) {
      reply.header('Access-Control-Allow-Origin', origin).header('Vary', 'Origin')
        .header('Access-Control-Allow-Headers', 'Content-Type, Authorization').header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS')
        .header('Access-Control-Max-Age', '600');
      if (request.method === 'OPTIONS') return reply.code(204).send();
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      if (!originAllowed(request.headers.origin, request.headers.host)) throw new HttpError(403, 'الطلب يجب أن يأتي من موقع اللعبة نفسه');
      if (!(request.headers['content-type'] ?? '').includes('application/json')) throw new HttpError(415, 'أرسل الطلب بصيغة JSON');
    }
  });
  app.addHook('onResponse', async (request, reply) => {
    const route = request.routeOptions?.url;
    if (route?.startsWith('/api/')) observe(`http.${request.method} ${route}`, performance.now() - (request as any).startedAt);
    if (reply.statusCode >= 500) console.error(JSON.stringify({level: 'error', msg: 'request failed', route, status: reply.statusCode}));
  });
  app.setErrorHandler((error: any, _request, reply) => {
    if (error instanceof HttpError) return reply.status(error.status).send({error: error.message, ...(error.errors ? {errors: error.errors} : {})});
    if (error.statusCode === 413) return reply.status(413).send({error: 'حجم الطلب يتجاوز الحد المسموح'});
    if (error.statusCode === 429) return reply.status(429).send({error: 'طلبات كثيرة. انتظر قليلًا ثم حاول مجددًا.'});
    if (error.statusCode && error.statusCode < 500) return reply.status(error.statusCode).send({error: 'طلب غير صالح'});
    console.error(JSON.stringify({level: 'error', msg: 'unhandled', error: error.message}));
    return reply.status(500).send({error: 'حدث خطأ غير متوقع. حاول مجددًا.'});
  });

  const roomOf = async (code: string): Promise<Room> => {
    const room = await rooms.get(code);
    if (!room) throw new HttpError(404, 'لا توجد مسابقة بهذا الرمز');
    return room;
  };
  const sessionOf = (room: Room, token: unknown): Session => {
    const session = rooms.authenticate(room, token);
    if (!session) throw new HttpError(401, 'انتهت صلاحية الجلسة');
    return session;
  };
  const bearer = (request: FastifyRequest) => /^Bearer (.+)$/.exec(request.headers.authorization ?? '')?.[1];
  const requireAdmin = (request: FastifyRequest) => {
    if (!verifyAdminToken(bearer(request), sessionSecret)) throw new HttpError(401, 'انتهت جلسة المشرف. سجّل الدخول مجددًا.');
  };
  const responseFor = (room: Room, role: Session['role'], extra: object = {}) => ({code: room.code, role, state: rooms.project(room, role), ...extra});

  app.get('/api/health', async () => {
    let database = true;
    // Answer within 3 s even if the database is slow, so the host's 5 s health check never times out.
    try {await Promise.race([db.query('select 1'), new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 3000))]);} catch {database = false;}
    return {ok: database, transport: 'websocket', adminAuth: 'password', ownerAuthenticated: false, database, release: options.release ?? 'dev', uptimeSeconds: Math.round(process.uptime())};
  });
  app.get('/api/bank/stats', async () => bank.stats());

  app.post<{Body: any}>('/api/rooms', limit(30), async request => {
    const {room, token} = await rooms.create((request.body as any)?.config, (request.body as any)?.local === true);
    return responseFor(room, 'host', {token});
  });
  // A token proves the caller's role. Without one, the caller gets the public-screen view.
  app.get<{Params: {code: string}}>('/api/rooms/:code', async request => {
    const room = await roomOf(request.params.code);
    const token = bearer(request) ?? (request.query as any)?.token;
    return rooms.project(room, token ? sessionOf(room, token).role : 'display');
  });
  app.post<{Params: {code: string}; Body: any}>('/api/rooms/:code/join', limit(120), async request => {
    const room = await roomOf(request.params.code);
    const joined = await rooms.join(room, (request.body as any)?.name, (request.body as any)?.team, (request.body as any)?.teamName);
    return responseFor(room, 'player', joined);
  });
  app.post<{Params: {code: string}; Body: any}>('/api/rooms/:code/join-host', limit(10), async request => {
    const room = await roomOf(request.params.code);
    const joined = await rooms.joinHost(room, (request.body as any)?.hostKey);
    return responseFor(room, 'host', joined);
  });
  app.post<{Params: {code: string}; Body: any}>('/api/rooms/:code/action', async request => {
    const room = await roomOf(request.params.code), session = sessionOf(room, (request.body as any)?.token);
    rooms.command(room, session, (request.body as any)?.action);
    return rooms.project(room, session.role);
  });
  app.post<{Params: {code: string}; Body: any}>('/api/rooms/:code/buzz', async request => {
    const room = await roomOf(request.params.code), session = sessionOf(room, (request.body as any)?.token);
    await rooms.buzzPaced(room, session, (request.body as any) ?? {});
    return rooms.project(room, session.role);
  });
  app.post<{Params: {code: string; id: string}; Body: any}>('/api/rooms/:code/participants/:id', async request => {
    const room = await roomOf(request.params.code), session = sessionOf(room, (request.body as any)?.token);
    if (session.role !== 'host') throw new HttpError(403, 'هذه العملية للمضيف فقط');
    await rooms.updateParticipant(room, request.params.id, (request.body as any) ?? {});
    return rooms.project(room, 'host');
  });

  app.post<{Body: any}>('/api/solo/start', limit(60), async request => solo.start(request.body));
  app.post<{Params: {id: string}; Body: any}>('/api/solo/:id/answer', async request => solo.answer(request.params.id, request.body));
  app.post<{Params: {id: string}; Body: any}>('/api/solo/:id/next', async request => solo.next(request.params.id, request.body));

  app.post<{Body: any}>('/api/admin/login', limit(8), async request => {
    if (!adminPasswordHash) throw new HttpError(503, 'لم تُضبط كلمة مرور المشرف على الخادم');
    const password = (request.body as any)?.password;
    if (typeof password !== 'string' || !password || password.length > 256 || !(await verifyPassword(password, adminPasswordHash))) throw new HttpError(401, 'كلمة المرور غير صحيحة');
    return {token: issueAdminToken(sessionSecret)};
  });
  app.get('/api/admin/metrics', async request => {requireAdmin(request); return report();});
  app.get('/api/admin/questions', async request => {requireAdmin(request); return {questions: bank.search(request.query as any)};});
  app.post<{Body: any}>('/api/admin/questions', async request => {requireAdmin(request); return bank.create(request.body);});
  app.put<{Params: {id: string}; Body: any}>('/api/admin/questions/:id', async request => {requireAdmin(request); return bank.update(request.params.id, request.body);});
  app.post<{Params: {id: string}}>('/api/admin/questions/:id/publish', async request => {requireAdmin(request); return bank.setStatus(request.params.id, 'published');});
  app.post<{Params: {id: string}}>('/api/admin/questions/:id/disable', async request => {requireAdmin(request); return bank.setStatus(request.params.id, 'disabled');});
  app.post<{Body: any}>('/api/admin/validate', async request => {
    requireAdmin(request);
    const base = (request.body as any)?.id ? bank.all.find(q => q.id === (request.body as any).id) : undefined;
    return {errors: bank.validate(bank.prepare(request.body as any, base))};
  });
  app.post<{Body: any}>('/api/admin/import', {bodyLimit: IMPORT_BODY}, async request => {
    requireAdmin(request);
    return bank.importRecords(parseImport((request.body as any)?.format, (request.body as any)?.content));
  });
  app.get('/api/admin/export', async (request, reply: FastifyReply) => {
    requireAdmin(request);
    const format = (request.query as any)?.format === 'csv' ? 'csv' : 'json';
    reply.header('Content-Disposition', `attachment; filename="horoof-questions.${format}"`);
    if (format === 'csv') return reply.type('text/csv; charset=utf-8').send(toCsv(bank.all));
    return reply.type('application/json; charset=utf-8').send(JSON.stringify(bank.all, null, 2));
  });

  if (options.staticDir && existsSync(options.staticDir)) {
    await app.register(fastifyStatic, {
      root: options.staticDir, wildcard: false, cacheControl: false,
      setHeaders: (response, path) => {
      const asset = /[\\/]_astro[\\/]/.test(path);
      response.setHeader('Cache-Control', asset ? 'public, max-age=31536000, immutable' : 'no-cache');
      if (asset) {response.setHeader('Access-Control-Allow-Origin', '*'); response.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');}
    }
    });
    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith('/api/') || request.method !== 'GET') return reply.status(404).send({error: 'المسار غير موجود'});
      return reply.type('text/html; charset=utf-8').header('Cache-Control', 'no-cache').sendFile('index.html');
    });
  } else {
    app.setNotFoundHandler((_request, reply) => reply.status(404).send({error: 'المسار غير موجود'}));
  }

  await app.ready();

  const io = new Server(app.server, {
    serveClient: false, perMessageDeflate: false, httpCompression: false, pingInterval: 5_000, pingTimeout: 5_000, maxHttpBufferSize: SMALL_BODY,
    allowRequest: (request, done) => done(null, originAllowed(request.headers.origin, request.headers.host)),
    cors: {origin: (origin, callback) => callback(null, !origin || allowedOrigins.includes(origin.replace(/\/$/, '')))}
  });
  const group = (code: string, role: string) => `${code}:${role}`;
  // Each role's view is built once per change and pushed before any database write.
  rooms.onChange = room => {
    const started = performance.now(), views = rooms.projectAll(room);
    io.to(group(room.code, 'host')).emit('state', views.host);
    io.to(group(room.code, 'player')).emit('state', views.player);
    io.to(group(room.code, 'display')).emit('state', views.display);
    observe('realtime.broadcast', performance.now() - started);
  };
  rooms.onRemoved = (room, participantId) => {void io.in(`participant:${participantId}`).fetchSockets().then(list => list.forEach(socket => {socket.emit('removed'); socket.disconnect(true);}));};

  io.use(async (socket, next) => {
    try {
      const {code, token} = socket.handshake.auth ?? {};
      const room = await rooms.get(String(code ?? ''));
      if (!room) return next(new Error('not_found'));
      const session: Session | null = token ? rooms.authenticate(room, token) : {role: 'display'};
      if (!session) return next(new Error('unauthorized'));
      socket.data = {room, session};
      next();
    } catch {next(new Error('unavailable'));}
  });
  type Ack = (result: object) => void;
  const respond = (socket: Socket, room: Room, session: Session, ack: unknown, work: () => void) => {
    if (typeof ack !== 'function') return;
    try {work(); (ack as Ack)({ok: true, state: rooms.project(room, session.role)});}
    catch (error) {const failure = toHttpError(error); (ack as Ack)({ok: false, status: failure.status, error: failure.message});}
  };
  io.on('connection', socket => {
    const {room, session} = socket.data as {room: Room; session: Session};
    void socket.join(group(room.code, session.role));
    if (session.participantId) void socket.join(`participant:${session.participantId}`);
    rooms.connectionChanged(room, session, 1);
    socket.emit('state', rooms.project(room, session.role));
    // A session can be revoked while its socket stays open, so each command re-checks it.
    const live = () => {
      if (session.role === 'display') throw new HttpError(403, 'شاشة العرض لا تنفذ أوامر');
      if (![...room.sessions.values()].includes(session)) throw new HttpError(401, 'انتهت صلاحية الجلسة');
    };
    socket.on('action', (command: unknown, ack: unknown) => respond(socket, room, session, ack, () => {live(); rooms.command(room, session, command);}));
    socket.on('buzz', async (payload: any, ack: unknown) => {
      if (typeof ack !== 'function') return;
      try {live(); await rooms.buzzPaced(room, session, payload ?? {}); (ack as Ack)({ok: true, state: rooms.project(room, session.role)});}
      catch (error) {const failure = toHttpError(error); (ack as Ack)({ok: false, status: failure.status, error: failure.message});}
    });
    socket.on('heartbeat', (ack: unknown) => {room.lastActive = Date.now(); if (typeof ack === 'function') (ack as Ack)({serverTime: Date.now()});});
    // Round trips measured from the server feed buzz compensation; a phone that does not answer is ignored.
    let rttTimer: NodeJS.Timeout | undefined;
    if (session.role === 'player') {
      const measure = () => {
        const sent = performance.now();
        socket.timeout(2000).emit('rtt', (timedOut: unknown) => {if (!timedOut) rooms.recordRtt(room, session, performance.now() - sent);});
      };
      measure();
      rttTimer = setInterval(measure, 3000);
    }
    socket.on('disconnect', () => {clearInterval(rttTimer); rooms.connectionChanged(room, session, -1);});
  });

  const sweeper = setInterval(() => void rooms.sweep().catch(error => console.error(JSON.stringify({level: 'error', msg: 'sweep failed', error: error.message}))), 600_000);
  sweeper.unref();
  const close = async () => {
    clearInterval(sweeper);
    await rooms.flush();
    await io.close();
    await app.close().catch(() => {});
  };
  return {app, io, rooms, bank, close};
}
export const defaultStaticDir = () => join(process.cwd(), 'dist');
