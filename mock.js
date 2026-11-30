'use strict';
/**
 * Server tiruan untuk API OpenAI / Anthropic / Gemini.
 * Memvalidasi bentuk request (header auth, system prompt, format gambar) sesuai dokumentasi
 * masing-masing penyedia, lalu mengalirkan balasan yang berisi ringkasan apa yang diterimanya.
 * Dipakai hanya untuk tes. Kunci "bad-key" selalu menghasilkan 401.
 */
const http = require('http');
const seen = { openai: 0, anthropic: 0, gemini: 0 };

function sse(res, chunks) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  let i = 0;
  const tick = () => { if (i < chunks.length) { res.write(chunks[i++]); setTimeout(tick, 3); } else res.end(); };
  tick();
}
const pieces = s => s.match(/[\s\S]{1,16}/g);
function describe(name, model, imgs, sys, txt, extra) {
  const skills = (sys.match(/<skill name="([^"]+)"/g) || []).map(x => x.slice(13, -1)).join(',');
  return `${name}|${model}|imgs=${imgs}|sys=${sys.length}${extra || ''}|last=${txt.slice(0, 160)}|len=${txt.length}|profil=${txt.includes('Profil kolom')}|video=${txt.includes('frame diambil')}|skills=${skills}`;
}
function readJson(req) {
  return new Promise(r => { let b = ''; req.on('data', c => (b += c)); req.on('end', () => { try { r(JSON.parse(b || '{}')); } catch { r({}); } }); });
}
const unauthorized = res => { res.writeHead(401, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: { message: 'Incorrect API key' } })); };

const mock = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const body = await readJson(req);
  const bad = m => { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: { message: 'MOCK_REJECT: ' + m } })); };

  if (u.pathname === '/v1/chat/completions') {
    seen.openai++;
    if (req.headers.authorization === 'Bearer bad-key') return unauthorized(res);
    if (req.headers.authorization !== 'Bearer sk-openai-test') return bad('auth');
    if (body.stream !== true || !body.max_completion_tokens) return bad('stream/max_completion_tokens');
    if (!body.messages || body.messages[0].role !== 'system') return bad('system message');
    const last = body.messages[body.messages.length - 1];
    if (!Array.isArray(last.content)) return bad('user content must be array');
    const imgs = last.content.filter(p => p.type === 'image_url');
    if (imgs.some(p => !/^data:image\/jpeg;base64,/.test(p.image_url.url))) return bad('image_url format');
    const txt = last.content.find(p => p.type === 'text').text;
    const out = describe('OPENAI', body.model, imgs.length, body.messages[0].content, txt);
    return sse(res, pieces(out).map(p => `data: ${JSON.stringify({ choices: [{ delta: { content: p } }] })}\n\n`).concat(['data: [DONE]\n\n']));
  }
  if (u.pathname === '/v1/messages') {
    seen.anthropic++;
    if (req.headers['x-api-key'] === 'bad-key') return unauthorized(res);
    if (req.headers['x-api-key'] !== 'sk-ant-test') return bad('x-api-key');
    if (req.headers['anthropic-version'] !== '2023-06-01') return bad('anthropic-version');
    if (body.stream !== true || !body.max_tokens || typeof body.system !== 'string') return bad('stream/max_tokens/system');
    const last = body.messages[body.messages.length - 1];
    const imgs = last.content.filter(p => p.type === 'image');
    if (imgs.some(p => p.source.type !== 'base64' || p.source.media_type !== 'image/jpeg' || !p.source.data)) return bad('image source');
    const txt = last.content.find(p => p.type === 'text').text;
    const out = describe('ANTHROPIC', body.model, imgs.length, body.system, txt);
    const ev = (e, d) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`;
    return sse(res, [ev('message_start', { type: 'message_start' }), ev('ping', { type: 'ping' })]
      .concat(pieces(out).map(p => ev('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: p } })))
      .concat([ev('message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn' } }), ev('message_stop', { type: 'message_stop' })]));
  }
  const m = u.pathname.match(/^\/v1beta\/models\/([^/:]+):streamGenerateContent$/);
  if (m) {
    seen.gemini++;
    if (req.headers['x-goog-api-key'] === 'bad-key') return unauthorized(res);
    if (req.headers['x-goog-api-key'] !== 'gem-test' || u.searchParams.get('alt') !== 'sse') return bad('gemini auth/alt');
    if (!body.systemInstruction || !body.contents.every(c => c.role === 'user' || c.role === 'model')) return bad('gemini shape');
    const last = body.contents[body.contents.length - 1];
    const imgs = last.parts.filter(p => p.inlineData);
    if (imgs.some(p => p.inlineData.mimeType !== 'image/jpeg' || !p.inlineData.data)) return bad('inlineData');
    const txt = last.parts.find(p => p.text).text;
    const out = describe('GEMINI', m[1], imgs.length, body.systemInstruction.parts[0].text, txt, `|roles=${body.contents.map(c => c.role[0]).join('')}`);
    return sse(res, [`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: 'pikir', thought: true }] } }] })}\n\n`]
      .concat(pieces(out).map(p => `data: ${JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: p }] } }] })}\n\n`)));
  }
  res.writeHead(404); res.end();
});

module.exports = { mock, seen };
if (require.main === module) {
  const port = parseInt(process.env.MOCK_PORT || '4101', 10);
  mock.listen(port, '127.0.0.1', () => console.log('mock siap di ' + port));
}
