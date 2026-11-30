'use strict';
/**
 * Mr.RezAiv3 - server
 * Tanpa dependensi npm. Butuh Node.js 18+ (fetch bawaan).
 * Semua API key hanya hidup di server (env var), tidak pernah dikirim ke browser.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// ---------- .env loader (tanpa dotenv) ----------
function loadEnv(file) {
  let txt;
  try { txt = fs.readFileSync(file, 'utf8'); } catch { return; }
  for (const line of txt.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}
loadEnv(path.join(__dirname, '.env'));
const env = process.env;

// ---------- Konfigurasi ----------
const PORT = parseInt(env.PORT || '3000', 10);
const HOST = env.HOST || '0.0.0.0';
const ACCESS_CODE = env.ACCESS_CODE || '';
const RATE_LIMIT = parseInt(env.RATE_LIMIT_PER_MIN || '20', 10);
const MAX_BODY_MB = parseInt(env.MAX_BODY_MB || '30', 10);
const MAX_BODY = MAX_BODY_MB * 1024 * 1024;
const MAX_SYSTEM = 60000;      // karakter: instruksi + skill aktif
const MAX_CHARS = 400000;      // karakter teks total per permintaan
const MAX_MESSAGES = 120;
const MAX_IMAGES = 24;         // gambar + frame video per permintaan
const MAX_OUTPUT_TOKENS = parseInt(env.MAX_OUTPUT_TOKENS || '8192', 10);
const TRUST_PROXY = env.TRUST_PROXY === '1';
const PUBLIC = path.join(__dirname, 'public');

function parseModels(str, fallback) {
  return (str || fallback).split(',').map(s => s.trim()).filter(Boolean).map(s => {
    const [id, label] = s.split('|');
    return { id: id.trim(), label: (label || id).trim() };
  });
}

// Nama model dicek ke dokumentasi resmi masing-masing penyedia (30 Nov 2026).
// Daftar bisa diganti lewat env *_MODELS tanpa mengubah kode. Format: id|Label,id2|Label2
const PROVIDERS = {
  anthropic: {
    label: 'Claude',
    key: env.ANTHROPIC_API_KEY || '',
    base: (env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com').replace(/\/+$/, ''),
    models: parseModels(env.ANTHROPIC_MODELS,
      'claude-sonnet-5-5|Claude Sonnet 5.5,claude-opus-5-5|Claude Opus 5.5,claude-haiku-5-5|Claude Haiku 5.5'),
  },
  openai: {
    label: 'ChatGPT',
    key: env.OPENAI_API_KEY || '',
    base: (env.OPENAI_BASE_URL || 'https://api.openai.com').replace(/\/+$/, ''),
    models: parseModels(env.OPENAI_MODELS,
      'gpt-6.2-sol|GPT-6.2 Sol,gpt-6.2-astra|GPT-6.2 Astra,gpt-6.1-terra|GPT-6.1 Terra,gpt-6-luna|GPT-6 Luna'),
  },
  gemini: {
    label: 'Gemini',
    key: env.GEMINI_API_KEY || '',
    base: (env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com').replace(/\/+$/, ''),
    models: parseModels(env.GEMINI_MODELS,
      'gemini-3.7-flash|Gemini 3.7 Flash,gemini-3.1-pro-preview|Gemini 3.1 Pro (preview),gemini-2.5-pro|Gemini 2.5 Pro,gemini-2.5-flash|Gemini 2.5 Flash'),
  },
};

// ---------- Util ----------
const SESSION_TOKEN = ACCESS_CODE
  ? crypto.createHmac('sha256', ACCESS_CODE).update('mr-rezaiv3-session-v1').digest('hex')
  : '';

function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function isAuthed(req) {
  if (!ACCESS_CODE) return true;
  const t = parseCookies(req).mra;
  return !!t && safeEqual(t, SESSION_TOKEN);
}
function clientIp(req) {
  if (TRUST_PROXY) {
    const xf = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (xf) return xf;
  }
  return req.socket.remoteAddress || 'unknown';
}

const hits = new Map();
function hit(key, limit, windowMs) {
  const now = Date.now();
  const arr = (hits.get(key) || []).filter(t => now - t < windowMs);
  if (arr.length >= limit) { hits.set(key, arr); return false; }
  arr.push(now);
  hits.set(key, arr);
  return true;
}
setInterval(() => {
  const now = Date.now();
  for (const [k, arr] of hits) {
    const f = arr.filter(t => now - t < 300000);
    if (f.length) hits.set(k, f); else hits.delete(k);
  }
}, 60000).unref();

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('too large'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function setSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "script-src 'self' https://cdnjs.cloudflare.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join('; '));
}
function sendJson(res, status, obj, extraHeaders) {
  const body = JSON.stringify(obj);
  res.writeHead(status, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  }, extraHeaders || {}));
  res.end(body);
}

// ---------- Validasi permintaan chat ----------
function validateChat(b) {
  if (!b || typeof b !== 'object') return { error: 'Permintaan tidak valid.' };
  const p = PROVIDERS[b.provider];
  if (!p) return { error: 'Penyedia AI tidak dikenal.' };
  if (!p.key) return { error: `API key untuk ${p.label} belum diisi di server. Isi file .env lalu restart server.` };
  if (!p.models.some(m => m.id === b.model)) return { error: 'Model tidak ada di daftar yang diizinkan server.' };
  const system = typeof b.system === 'string' ? b.system : '';
  if (system.length > MAX_SYSTEM) {
    return { error: `Instruksi + skill aktif terlalu panjang (maks ${MAX_SYSTEM.toLocaleString('id-ID')} karakter). Matikan beberapa skill.` };
  }
  if (!Array.isArray(b.messages) || !b.messages.length || b.messages.length > MAX_MESSAGES) {
    return { error: 'Jumlah pesan tidak valid.' };
  }
  let images = 0, chars = system.length;
  const messages = [];
  for (const m of b.messages) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant') || !Array.isArray(m.parts)) {
      return { error: 'Format pesan tidak valid.' };
    }
    const parts = [];
    for (const part of m.parts) {
      if (part && part.type === 'text' && typeof part.text === 'string') {
        chars += part.text.length;
        if (part.text.trim()) parts.push({ type: 'text', text: part.text });
      } else if (part && part.type === 'image' && m.role === 'user') {
        if (!/^image\/(jpeg|png|webp|gif)$/.test(part.mime) || typeof part.data !== 'string' || !/^[A-Za-z0-9+/=]+$/.test(part.data)) {
          return { error: 'Format gambar tidak valid.' };
        }
        images++;
        parts.push({ type: 'image', mime: part.mime, data: part.data });
      } else {
        return { error: 'Bagian pesan tidak dikenal.' };
      }
    }
    if (!parts.length) return { error: 'Ada pesan kosong.' };
    messages.push({ role: m.role, parts });
  }
  if (messages[0].role !== 'user' || messages[messages.length - 1].role !== 'user') {
    return { error: 'Urutan pesan harus diawali dan diakhiri oleh pengguna.' };
  }
  if (images > MAX_IMAGES) return { error: `Terlalu banyak gambar/frame (maks ${MAX_IMAGES} per permintaan).` };
  if (chars > MAX_CHARS) return { error: 'Percakapan terlalu panjang. Mulai obrolan baru atau kurangi lampiran.' };
  return { provider: b.provider, model: b.model, system, messages };
}

// ---------- Streaming dari penyedia ----------
function parseEvent(raw) {
  let event = 'message';
  const data = [];
  for (const line of raw.split(/\r?\n/)) {
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
  }
  return { event, data: data.join('\n') };
}
async function* sseEvents(body) {
  const dec = new TextDecoder();
  let buf = '';
  for await (const chunk of body) {
    buf += dec.decode(chunk, { stream: true });
    let m;
    while ((m = /\r?\n\r?\n/.exec(buf))) {
      const raw = buf.slice(0, m.index);
      buf = buf.slice(m.index + m[0].length);
      if (raw.trim()) yield parseEvent(raw);
    }
  }
  buf += dec.decode();
  if (buf.trim()) yield parseEvent(buf);
}

class UserError extends Error {}

async function upstreamError(r, label) {
  let text = '';
  try { text = await r.text(); } catch { /* abaikan */ }
  let msg = '';
  try {
    const j = JSON.parse(text);
    msg = (j.error && (j.error.message || (typeof j.error === 'string' ? j.error : ''))) || j.message || '';
  } catch { msg = text.slice(0, 300); }
  if (r.status === 401 || r.status === 403) {
    return new UserError(`API key ${label} ditolak (${r.status}). Periksa kunci di file .env server.${msg ? ' Detail: ' + msg : ''}`);
  }
  if (r.status === 404) return new UserError(`Model tidak ditemukan di ${label}. Perbarui daftar model di .env.${msg ? ' Detail: ' + msg : ''}`);
  if (r.status === 429) return new UserError(`Kuota atau batas permintaan ${label} tercapai. Tunggu sebentar atau cek tagihan akun.${msg ? ' Detail: ' + msg : ''}`);
  return new UserError(`${label} mengembalikan error ${r.status}.${msg ? ' ' + msg : ''}`);
}

const TRUNC_NOTE = '\n\n_[Jawaban terpotong karena mencapai batas panjang keluaran.]_';

async function streamProvider(id, { model, system, messages }, signal, onText) {
  const p = PROVIDERS[id];
  let url, headers, payload;

  if (id === 'openai') {
    url = `${p.base}/v1/chat/completions`;
    headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${p.key}` };
    const msgs = [];
    if (system) msgs.push({ role: 'system', content: system });
    for (const m of messages) {
      if (m.role === 'assistant') {
        msgs.push({ role: 'assistant', content: m.parts.map(x => x.text || '').join('\n') });
      } else {
        msgs.push({
          role: 'user',
          content: m.parts.map(x => x.type === 'text'
            ? { type: 'text', text: x.text }
            : { type: 'image_url', image_url: { url: `data:${x.mime};base64,${x.data}` } }),
        });
      }
    }
    payload = { model, stream: true, messages: msgs, max_completion_tokens: MAX_OUTPUT_TOKENS };
  } else if (id === 'anthropic') {
    url = `${p.base}/v1/messages`;
    headers = { 'Content-Type': 'application/json', 'x-api-key': p.key, 'anthropic-version': '2023-06-01' };
    payload = {
      model, stream: true, max_tokens: MAX_OUTPUT_TOKENS,
      messages: messages.map(m => ({
        role: m.role,
        content: m.parts.map(x => x.type === 'text'
          ? { type: 'text', text: x.text }
          : { type: 'image', source: { type: 'base64', media_type: x.mime, data: x.data } }),
      })),
    };
    if (system) payload.system = system;
  } else if (id === 'gemini') {
    url = `${p.base}/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
    headers = { 'Content-Type': 'application/json', 'x-goog-api-key': p.key };
    payload = {
      contents: messages.map(m => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: m.parts.map(x => x.type === 'text' ? { text: x.text } : { inlineData: { mimeType: x.mime, data: x.data } }),
      })),
      generationConfig: { maxOutputTokens: MAX_OUTPUT_TOKENS },
    };
    if (system) payload.systemInstruction = { parts: [{ text: system }] };
  } else {
    throw new UserError('Penyedia tidak dikenal.');
  }

  let r;
  try {
    r = await fetch(url, { method: 'POST', headers, body: JSON.stringify(payload), signal });
  } catch (e) {
    if (signal.aborted) throw e;
    throw new UserError(`Tidak bisa terhubung ke ${p.label}: ${e.cause && e.cause.code ? e.cause.code : e.message}`);
  }
  if (!r.ok) throw await upstreamError(r, p.label);

  for await (const ev of sseEvents(r.body)) {
    if (!ev.data) continue;
    if (id === 'openai') {
      if (ev.data === '[DONE]') return;
      let j; try { j = JSON.parse(ev.data); } catch { continue; }
      if (j.error) throw new UserError(`ChatGPT: ${j.error.message || 'error tidak diketahui'}`);
      const ch = j.choices && j.choices[0];
      if (ch && ch.delta && ch.delta.content) onText(ch.delta.content);
      if (ch && ch.finish_reason === 'length') onText(TRUNC_NOTE);
    } else if (id === 'anthropic') {
      let j; try { j = JSON.parse(ev.data); } catch { continue; }
      if (j.type === 'content_block_delta' && j.delta && j.delta.type === 'text_delta') onText(j.delta.text);
      else if (j.type === 'message_delta' && j.delta && j.delta.stop_reason === 'max_tokens') onText(TRUNC_NOTE);
      else if (j.type === 'error') throw new UserError(`Claude: ${(j.error && j.error.message) || 'error tidak diketahui'}`);
    } else if (id === 'gemini') {
      let j; try { j = JSON.parse(ev.data); } catch { continue; }
      if (j.error) throw new UserError(`Gemini: ${j.error.message || 'error tidak diketahui'}`);
      if (j.promptFeedback && j.promptFeedback.blockReason) {
        throw new UserError(`Gemini memblokir permintaan ini (${j.promptFeedback.blockReason}).`);
      }
      const c = j.candidates && j.candidates[0];
      if (c && c.content && Array.isArray(c.content.parts)) {
        for (const part of c.content.parts) if (part.text && !part.thought) onText(part.text);
      }
      if (c && c.finishReason === 'MAX_TOKENS') onText(TRUNC_NOTE);
    }
  }
}

// ---------- Handler ----------
async function handleChat(req, res) {
  if (!isAuthed(req)) return sendJson(res, 401, { error: 'Belum masuk. Masukkan kode akses.' });
  if (!hit('chat:' + clientIp(req), RATE_LIMIT, 60000)) {
    return sendJson(res, 429, { error: 'Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi.' });
  }
  let body;
  try {
    body = JSON.parse(await readBody(req, MAX_BODY));
  } catch (e) {
    if (e.status === 413) return sendJson(res, 413, { error: `Lampiran terlalu besar (maks ${MAX_BODY_MB} MB per permintaan).` });
    return sendJson(res, 400, { error: 'Permintaan tidak valid.' });
  }
  const v = validateChat(body);
  if (v.error) return sendJson(res, 400, { error: v.error });

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  const ac = new AbortController();
  res.on('close', () => { if (!res.writableEnded) ac.abort(); });
  const send = obj => res.write('data: ' + JSON.stringify(obj) + '\n\n');
  try {
    await streamProvider(v.provider, v, ac.signal, text => send({ t: 'delta', text }));
    send({ t: 'done' });
  } catch (e) {
    if (!ac.signal.aborted) {
      const msg = e instanceof UserError ? e.message : 'Terjadi kesalahan di server saat memanggil model.';
      if (!(e instanceof UserError)) console.error('[chat]', e);
      send({ t: 'error', message: msg });
    }
  }
  res.end();
}

async function handleLogin(req, res) {
  if (!ACCESS_CODE) return sendJson(res, 200, { ok: true });
  if (!hit('login:' + clientIp(req), 10, 300000)) {
    return sendJson(res, 429, { error: 'Terlalu banyak percobaan. Coba lagi dalam beberapa menit.' });
  }
  let body;
  try { body = JSON.parse(await readBody(req, 4096)); } catch { return sendJson(res, 400, { error: 'Permintaan tidak valid.' }); }
  if (typeof body.code !== 'string' || !safeEqual(body.code, ACCESS_CODE)) {
    return sendJson(res, 401, { error: 'Kode akses salah.' });
  }
  const secure = req.headers['x-forwarded-proto'] === 'https' || req.socket.encrypted ? '; Secure' : '';
  sendJson(res, 200, { ok: true }, {
    'Set-Cookie': `mra=${SESSION_TOKEN}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000${secure}`,
  });
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
};
// Hanya file tampilan ini yang boleh disajikan (server.js, .env, dll tidak pernah terbuka).
// Mendukung dua tata letak: folder public/ atau semua file di satu folder (mudah diunggah dari HP).
const STATIC_FILES = new Set(['index.html', 'app.js', 'lib.js', 'style.css', 'favicon.svg']);
const WEB_ROOT = fs.existsSync(path.join(PUBLIC, 'index.html')) ? PUBLIC : __dirname;
function serveStatic(req, res, pathname) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { res.writeHead(400); return res.end('Bad request'); }
  if (rel === '/') rel = '/index.html';
  const name = rel.slice(1);
  if (!STATIC_FILES.has(name)) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Tidak ditemukan'); }
  const file = path.join(WEB_ROOT, name);
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Tidak ditemukan'); }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': 'no-cache',
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  setSecurityHeaders(res);
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  try {
    if (p === '/healthz') return sendJson(res, 200, { ok: true });
    if (p === '/api/config' && req.method === 'GET') {
      return sendJson(res, 200, {
        authRequired: !!ACCESS_CODE,
        authed: isAuthed(req),
        maxImages: MAX_IMAGES,
        maxSystem: MAX_SYSTEM,
        maxBodyMB: MAX_BODY_MB,
        providers: Object.entries(PROVIDERS).map(([id, pr]) => ({
          id, label: pr.label, enabled: !!pr.key, models: pr.models,
        })),
      });
    }
    if (p === '/api/login' && req.method === 'POST') return await handleLogin(req, res);
    if (p === '/api/logout' && req.method === 'POST') {
      return sendJson(res, 200, { ok: true }, { 'Set-Cookie': 'mra=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' });
    }
    if (p === '/api/chat' && req.method === 'POST') return await handleChat(req, res);
    if (p.startsWith('/api/')) return sendJson(res, 404, { error: 'Endpoint tidak ada.' });
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end('Method not allowed'); }
    return serveStatic(req, res, p);
  } catch (e) {
    console.error('[server]', e);
    if (!res.headersSent) sendJson(res, 500, { error: 'Kesalahan server.' }); else res.end();
  }
});

server.listen(PORT, HOST, () => {
  const on = Object.values(PROVIDERS).filter(p => p.key).map(p => p.label);
  console.log(`Mr.RezAiv3 berjalan di http://localhost:${PORT}`);
  console.log(`Penyedia aktif: ${on.length ? on.join(', ') : '(belum ada, isi API key di .env)'}`);
  if (!ACCESS_CODE) {
    console.log('PERINGATAN: ACCESS_CODE kosong. Siapa pun yang tahu URL ini bisa memakai API key Anda. Isi ACCESS_CODE sebelum dipublikasikan.');
  }
});
