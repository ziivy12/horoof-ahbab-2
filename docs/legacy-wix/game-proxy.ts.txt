import {secrets} from '@wix/secrets';
import {auth} from '@wix/essentials';

const UPSTREAM_ORIGIN = 'https://horoof-ahbab-7k29.ziivy7.chatgpt.site';
const PUBLIC_SITE_ORIGIN = 'https://headless-lhsgklwppoe-ziivysony-1409.wix-site-host.com';
const SECRET_NAME = 'HOROOF_BACKEND_ACCESS_TOKEN';
const MAX_BODY = 8 * 1024 * 1024;
const TIMEOUT_MS = 12_000;
let credentialCache: {value: string; expiresAt: number} | null = null;
let credentialPending: Promise<string> | null = null;

function jsonError(message: string, status: number): Response {
  return new Response(JSON.stringify({error: message}), {
    status,
    headers: {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'}
  });
}

function allowedPath(path: string, method: string): boolean {
  const id = '[A-Za-z0-9_-]{1,120}';
  if (method === 'GET' || method === 'HEAD') {
    return /^\/api\/(health|bank\/stats)$/.test(path)
      || /^\/api\/rooms\/[0-9]{6}$/.test(path)
      || /^\/api\/admin\/(questions|export)$/.test(path);
  }
  if (method === 'POST') {
    return path === '/api/rooms'
      || /^\/api\/rooms\/[0-9]{6}\/(join|join-host|action|buzz)$/.test(path)
      || new RegExp('^/api/rooms/[0-9]{6}/participants/' + id + '$').test(path)
      || /^\/api\/admin\/(login|questions|validate|import)$/.test(path)
      || new RegExp('^/api/admin/questions/' + id + '/(publish|disable)$').test(path)
      || path === '/api/solo/start'
      || new RegExp('^/api/solo/' + id + '/(answer|next)$').test(path);
  }
  return method === 'PUT' && new RegExp('^/api/admin/questions/' + id + '$').test(path);
}

async function readBody(request: Request): Promise<Uint8Array> {
  if (Number(request.headers.get('Content-Length') || 0) > MAX_BODY) throw new RangeError('body limit');
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader(), chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_BODY) {
        await reader.cancel();
        throw new RangeError('body limit');
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {bytes.set(chunk, offset); offset += chunk.byteLength;}
  return bytes;
}

async function backendCredential(): Promise<string> {
  if (credentialCache && credentialCache.expiresAt > Date.now()) return credentialCache.value;
  if (!credentialPending) {
    credentialPending = (async () => {
      // A fixed secret and fixed upstream are the complete elevated boundary.
      const getSecret = auth.elevate(secrets.getSecretValue);
      const result = await getSecret(SECRET_NAME);
      if (!result.value) throw new Error('backend credential unavailable');
      credentialCache = {value: result.value, expiresAt: Date.now() + 60_000};
      return result.value;
    })().finally(() => {credentialPending = null;});
  }
  return credentialPending;
}

/** Only game API routes are proxied. The server credential never reaches browser code. */
export async function proxyGameRequest(request: Request): Promise<Response> {
  const url = new URL(request.url), method = request.method.toUpperCase();
  const path = url.pathname.replace(/\/+$/, '');
  if (!allowedPath(path, method)) return jsonError('المسار أو طريقة الطلب غير مدعومة', 404);
  const writing = method !== 'GET' && method !== 'HEAD';
  const origin = request.headers.get('Origin');
  if (writing && origin) {
    // Wix may reconstruct request.url with its internal hosting origin. Validate
    // against the site's known public origin, never an untrusted forwarded host.
    try {if (new URL(origin).origin !== PUBLIC_SITE_ORIGIN) return jsonError('الطلب يجب أن يأتي من موقع اللعبة نفسه', 403);}
    catch {return jsonError('مصدر الطلب غير صالح', 403);}
  }
  if (writing && !(request.headers.get('Content-Type') || '').toLowerCase().includes('application/json')) {
    return jsonError('أرسل الطلب بصيغة JSON', 415);
  }
  let payload: Uint8Array | undefined;
  try {if (writing) payload = await readBody(request);}
  catch {return jsonError('حجم الطلب يتجاوز الحد المسموح', 413);}

  try {
    const serviceCredential = await backendCredential();
    const headers = new Headers({'Accept': 'application/json, text/csv', 'OAI-Sites-Authorization': `Bearer ${serviceCredential}`});
    if (writing) headers.set('Content-Type', 'application/json');
    const gameAuthorization = request.headers.get('Authorization');
    if (gameAuthorization) headers.set('Authorization', gameAuthorization);
    // Do not forward cookies, visitor identity, incoming service headers, host, or any destination chosen by the caller.
    const response = await fetch(new URL(path + url.search, UPSTREAM_ORIGIN), {
      method,
      headers,
      ...(writing ? {body: payload!.buffer as ArrayBuffer} : {}),
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    const contentType = response.headers.get('Content-Type') || '';
    if (response.status >= 300 && response.status < 400) return jsonError('تعذر الاتصال بخادم اللعبة مؤقتًا', 503);
    if (!contentType.includes('application/json') && !contentType.includes('text/csv')) return jsonError('وصل رد غير متوقع من خادم اللعبة', 503);
    const outgoingHeaders = new Headers({
      'Content-Type': contentType,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin'
    });
    const disposition = response.headers.get('Content-Disposition');
    if (disposition) outgoingHeaders.set('Content-Disposition', disposition);
    if (method === 'GET' && path === '/api/health' && response.ok) {
      const health = await response.json();
      // This Wix origin uses the upstream's dedicated proxy password, not a ChatGPT visitor identity.
      return new Response(JSON.stringify({...health, adminAuth: 'password', ownerAuthenticated: false}), {status: response.status, headers: outgoingHeaders});
    }
    return new Response(method === 'HEAD' ? null : response.body, {status: response.status, headers: outgoingHeaders});
  } catch {
    // Do not log a credential, upstream request, or internal SDK error into a public response.
    return jsonError('تعذر الاتصال بخادم اللعبة. حاول مجددًا بعد قليل.', 503);
  }
}
