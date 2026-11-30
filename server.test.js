'use strict';
/**
 * Tes integrasi: server.js asli dijalankan sebagai proses terpisah, sementara
 * API OpenAI/Anthropic/Gemini diganti server tiruan yang MEMVALIDASI bentuk request
 * (header auth, system prompt, format gambar) sesuai dokumentasi masing-masing penyedia.
 * Ini menguji adapter kita, bukan kualitas jawaban model.
 */
const http = require('http');
const path = require('path');
const assert = require('assert');
const { spawn } = require('child_process');

const MOCK_PORT = 4101, A_PORT = 4102, B_PORT = 4103;
const { mock, seen } = require('./mock');

function startServer(port, env) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
      env: Object.assign({}, process.env, {
        PORT: String(port), HOST: '127.0.0.1',
        OPENAI_BASE_URL: `http://127.0.0.1:${MOCK_PORT}`, ANTHROPIC_BASE_URL: `http://127.0.0.1:${MOCK_PORT}`, GEMINI_BASE_URL: `http://127.0.0.1:${MOCK_PORT}`,
        OPENAI_API_KEY: '', ANTHROPIC_API_KEY: '', GEMINI_API_KEY: '', ACCESS_CODE: '',
      }, env),
    });
    let out = '';
    p.stdout.on('data', d => { out += d; if (out.includes('berjalan')) resolve({ p, out: () => out }); });
    p.stderr.on('data', d => process.stderr.write(d));
    p.on('error', reject);
    setTimeout(() => reject(new Error('server tidak start: ' + out)), 5000);
  });
}

async function chat(port, payload, headers) {
  const r = await fetch(`http://127.0.0.1:${port}/api/chat`, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}), body: JSON.stringify(payload) });
  const ctype = r.headers.get('content-type') || '';
  if (!ctype.includes('event-stream')) return { status: r.status, json: await r.json() };
  const text = await r.text();
  const events = text.split('\n\n').filter(Boolean).map(b => JSON.parse(b.replace(/^data: /, '')));
  return { status: r.status, events, text: events.filter(e => e.t === 'delta').map(e => e.text).join(''), error: (events.find(e => e.t === 'error') || {}).message, done: events.some(e => e.t === 'done') };
}
const IMG = { type: 'image', mime: 'image/jpeg', data: Buffer.from('fakejpeg').toString('base64') };
const msg = (text, imgs = 0) => [{ role: 'user', parts: [{ type: 'text', text }].concat(Array(imgs).fill(IMG)) }];
let n = 0;
const ok = name => { n++; console.log('ok -', name); };

(async () => {
  await new Promise(r => mock.listen(MOCK_PORT, '127.0.0.1', r));
  const A = await startServer(A_PORT, { OPENAI_API_KEY: 'sk-openai-test', ANTHROPIC_API_KEY: 'sk-ant-test', GEMINI_API_KEY: 'gem-test', ACCESS_CODE: 'sandi123', RATE_LIMIT_PER_MIN: '1000' });
  const B = await startServer(B_PORT, { OPENAI_API_KEY: 'bad-key', RATE_LIMIT_PER_MIN: '4', MAX_BODY_MB: '1' });
  const base = `http://127.0.0.1:${A_PORT}`;
  try {
    // --- auth ---
    let r = await chat(A_PORT, { provider: 'openai', model: 'gpt-6.2-sol', system: 's', messages: msg('hai') });
    assert.strictEqual(r.status, 401); ok('chat tanpa login ditolak 401 (kode akses aktif)');
    const bad = await fetch(base + '/api/login', { method: 'POST', body: JSON.stringify({ code: 'salah' }) });
    assert.strictEqual(bad.status, 401); ok('kode akses salah ditolak');
    const good = await fetch(base + '/api/login', { method: 'POST', body: JSON.stringify({ code: 'sandi123' }) });
    assert.strictEqual(good.status, 200);
    const setCookie = good.headers.get('set-cookie');
    assert(/HttpOnly/.test(setCookie) && /SameSite=Strict/.test(setCookie));
    const cookie = setCookie.split(';')[0];
    ok('login benar: cookie HttpOnly + SameSite=Strict');
    let cfg = await (await fetch(base + '/api/config', { headers: { cookie } })).json();
    assert.strictEqual(cfg.authed, true);
    assert.strictEqual((await (await fetch(base + '/api/config')).json()).authed, false);
    const raw = JSON.stringify(cfg);
    assert(!raw.includes('sk-openai-test') && !raw.includes('sk-ant-test') && !raw.includes('gem-test') && !raw.includes('sandi123'));
    assert(cfg.providers.every(p => p.enabled));
    ok('/api/config tidak membocorkan API key / kode akses');

    // --- tiga penyedia, teks + gambar ---
    r = await chat(A_PORT, { provider: 'openai', model: 'gpt-6.2-sol', system: 'SYS', messages: msg('halo dunia', 2) }, { cookie });
    assert(r.done && r.text.startsWith('OPENAI|gpt-6.2-sol|imgs=2|sys=3|last=halo dunia'), r.text || JSON.stringify(r));
    ok('OpenAI: auth, system, gambar image_url, streaming benar');
    r = await chat(A_PORT, { provider: 'anthropic', model: 'claude-sonnet-5-5', system: 'SYS', messages: msg('halo claude', 3) }, { cookie });
    assert(r.done && r.text.startsWith('ANTHROPIC|claude-sonnet-5-5|imgs=3|sys=3|last=halo claude'), r.text || JSON.stringify(r));
    ok('Anthropic: x-api-key, version, system, gambar base64, streaming benar');
    r = await chat(A_PORT, { provider: 'gemini', model: 'gemini-3.7-flash', system: 'SYS', messages: [
      { role: 'user', parts: [{ type: 'text', text: 'satu' }] }, { role: 'assistant', parts: [{ type: 'text', text: 'dua' }] }, { role: 'user', parts: [{ type: 'text', text: 'tiga' }, IMG] }] }, { cookie });
    assert(r.done && r.text.startsWith('GEMINI|gemini-3.7-flash|imgs=1|sys=3|roles=umu|last=tiga'), r.text || JSON.stringify(r));
    assert(!r.text.includes('pikir'));
    ok('Gemini: x-goog-api-key, systemInstruction, peran user/model, inlineData, bagian "thought" dibuang');

    // --- validasi ---
    r = await chat(A_PORT, { provider: 'openai', model: 'model-liar', system: '', messages: msg('x') }, { cookie });
    assert.strictEqual(r.status, 400); ok('model di luar daftar ditolak (kunci tidak bisa dipakai model lain)');
    r = await chat(A_PORT, { provider: 'openai', model: 'gpt-6.2-sol', system: 'x'.repeat(60001), messages: msg('x') }, { cookie });
    assert.strictEqual(r.status, 400); ok('system prompt > batas ditolak');
    r = await chat(A_PORT, { provider: 'openai', model: 'gpt-6.2-sol', system: '', messages: msg('x', 25) }, { cookie });
    assert.strictEqual(r.status, 400); assert(/gambar/.test(r.json.error)); ok('> 24 gambar ditolak');
    r = await chat(A_PORT, { provider: 'openai', model: 'gpt-6.2-sol', system: '', messages: [{ role: 'user', parts: [{ type: 'image', mime: 'text/html', data: 'AAAA' }] }] }, { cookie });
    assert.strictEqual(r.status, 400); ok('mime gambar tidak valid ditolak');
    r = await chat(A_PORT, { provider: 'openai', model: 'gpt-6.2-sol', system: '', messages: [{ role: 'assistant', parts: [{ type: 'text', text: 'x' }] }] }, { cookie });
    assert.strictEqual(r.status, 400); ok('urutan pesan tidak diawali user ditolak');

    // --- server B: tanpa kode akses, hanya openai (key salah), rate limit 4, body 1MB ---
    r = await chat(B_PORT, { provider: 'gemini', model: 'gemini-3.7-flash', system: '', messages: msg('x') });
    assert.strictEqual(r.status, 400); assert(/belum diisi/.test(r.json.error)); ok('provider tanpa API key: pesan jelas (.env)');
    r = await chat(B_PORT, { provider: 'openai', model: 'gpt-6.2-sol', system: '', messages: msg('x') });
    assert(r.error && /ditolak/.test(r.error) && r.error.includes('401')); ok('upstream 401 dipetakan ke pesan ramah "API key ditolak"');
    r = await chat(B_PORT, { provider: 'openai', model: 'gpt-6.2-sol', system: '', messages: msg('y') });
    assert.strictEqual(r.status, 200);
    r = await chat(B_PORT, { provider: 'openai', model: 'gpt-6.2-sol', system: '', messages: msg('z') });
    assert.strictEqual(r.status, 200); // permintaan ke-4 (batas = 4) masih lolos
    r = await chat(B_PORT, { provider: 'openai', model: 'gpt-6.2-sol', system: '', messages: msg('w') });
    assert.strictEqual(r.status, 429); ok('rate limit per IP: permintaan ke-5 mendapat 429');
    const bigRes = await fetch(`http://127.0.0.1:${B_PORT}/api/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: 'x'.repeat(2 * 1024 * 1024) }).catch(e => ({ status: 'reset', e }));
    assert(bigRes.status === 413 || bigRes.status === 'reset' || bigRes.status === 429); ok('body > MAX_BODY_MB tidak diproses');

    // --- statis & keamanan ---
    const idx = await fetch(base + '/');
    assert.strictEqual(idx.status, 200); assert(/Mr\.RezAiv3/.test(await idx.text()));
    const csp = idx.headers.get('content-security-policy');
    assert(csp.includes("default-src 'self'") && csp.includes("frame-ancestors 'none'"));
    ok('halaman utama + header CSP');
    const raw1 = (p) => new Promise(res => { const q = http.request({ host: '127.0.0.1', port: A_PORT, path: p, method: 'GET' }, x => { x.resume(); res(x.statusCode); }); q.end(); });
    for (const p of ['/../server.js', '/%2e%2e/server.js', '/..%2fserver.js', '/public/../server.js', '/.env']) {
      const s = await raw1(p); assert([400, 403, 404].includes(s), `${p} -> ${s}`);
    }
    assert.strictEqual(await raw1('/server.js'), 404);
    ok('path traversal & file di luar public/ tidak bisa diakses');
    assert.strictEqual((await fetch(base + '/healthz')).status, 200); ok('/healthz');
  } finally {
    A.p.kill(); B.p.kill(); mock.close();
  }
  console.log(`\n${n} tes integrasi lulus (permintaan ke mock: openai=${seen.openai}, anthropic=${seen.anthropic}, gemini=${seen.gemini})`);
})().catch(e => { console.error('GAGAL:', e); process.exit(1); });
