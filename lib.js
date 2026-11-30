(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MR3 = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const nf = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 6 });

  // ---------- Markdown aman (escape dulu, baru format) ----------
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function inline(s) {
    const codes = [];
    s = s.replace(/`([^`\n]+)`/g, (_, c) => { codes.push(c); return '\u0000' + (codes.length - 1) + '\u0000'; });
    s = s
      .replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\n]+?)\*(?!\*)/g, '$1<em>$2</em>')
      .replace(/~~([^~\n]+?)~~/g, '<del>$1</del>')
      .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+)\)/g,
        (m, t, u) => '<a href="' + u + '" target="_blank" rel="noopener noreferrer">' + t + '</a>');
    return s.replace(/\u0000(\d+)\u0000/g, (_, i) => '<code>' + codes[i] + '</code>');
  }

  function codeBlock(code, lang) {
    return '<div class="code"><div class="code-bar"><span>' + esc(lang || 'teks') +
      '</span><button class="copy" type="button">Salin</button></div><pre><code>' + esc(code) + '</code></pre></div>';
  }

  function renderList(items) {
    let html = '';
    const stack = [];
    for (const it of items) {
      const tag = it.ordered ? 'ol' : 'ul';
      while (stack.length && it.indent < stack[stack.length - 1].indent) html += '</li></' + stack.pop().tag + '>';
      if (!stack.length || it.indent > stack[stack.length - 1].indent) {
        html += '<' + tag + '>';
        stack.push({ indent: it.indent, tag });
      } else html += '</li>';
      html += '<li>' + inline(esc(it.text));
    }
    while (stack.length) html += '</li></' + stack.pop().tag + '>';
    return html;
  }

  const RE_FENCE = /^\s*(```+|~~~+)\s*([^\s`]*).*$/;
  const RE_LIST = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
  const RE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
  const RE_HR = /^\s*([-*_])(\s*\1){2,}\s*$/;

  function splitRow(line) {
    let t = line.trim();
    if (t.startsWith('|')) t = t.slice(1);
    if (t.endsWith('|')) t = t.slice(0, -1);
    return t.split('|').map(c => c.trim());
  }

  function isBlockStart(lines, i) {
    const l = lines[i];
    return RE_FENCE.test(l) || /^#{1,4}\s/.test(l) || RE_LIST.test(l) || RE_HR.test(l) || /^\s*>/.test(l) ||
      (l.includes('|') && i + 1 < lines.length && RE_SEP.test(lines[i + 1]));
  }

  function md(src) {
    const out = [];
    const lines = String(src || '').replace(/\r\n/g, '\n').split('\n');
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (!line.trim()) { i++; continue; }

      const fence = line.match(RE_FENCE);
      if (fence) {
        const mark = fence[1];
        const buf = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith(mark)) buf.push(lines[i++]);
        i++;
        out.push(codeBlock(buf.join('\n'), fence[2]));
        continue;
      }
      const hd = line.match(/^(#{1,4})\s+(.*)$/);
      if (hd) { const n = hd[1].length + 1; out.push('<h' + n + '>' + inline(esc(hd[2])) + '</h' + n + '>'); i++; continue; }
      if (RE_HR.test(line)) { out.push('<hr>'); i++; continue; }
      if (/^\s*>/.test(line)) {
        const buf = [];
        while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ''));
        out.push('<blockquote>' + md(buf.join('\n')) + '</blockquote>');
        continue;
      }
      if (line.includes('|') && i + 1 < lines.length && RE_SEP.test(lines[i + 1])) {
        const head = splitRow(line);
        const aligns = splitRow(lines[i + 1]).map(c => (c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : ''));
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim() && lines[i].includes('|')) rows.push(splitRow(lines[i++]));
        const cell = (tag, c, ci) => '<' + tag + (aligns[ci] ? ' class="al-' + aligns[ci] + '"' : '') + '>' + inline(esc(c)) + '</' + tag + '>';
        out.push('<div class="tbl"><table><thead><tr>' + head.map((c, ci) => cell('th', c, ci)).join('') +
          '</tr></thead><tbody>' + rows.map(r => '<tr>' + head.map((_, ci) => cell('td', r[ci] || '', ci)).join('') + '</tr>').join('') +
          '</tbody></table></div>');
        continue;
      }
      if (RE_LIST.test(line)) {
        const items = [];
        while (i < lines.length) {
          const m = lines[i].match(RE_LIST);
          if (m) { items.push({ indent: m[1].replace(/\t/g, '    ').length, ordered: /\d/.test(m[2]), text: m[3] }); i++; }
          else if (!lines[i].trim() && i + 1 < lines.length && RE_LIST.test(lines[i + 1])) i++;
          else break;
        }
        out.push(renderList(items));
        continue;
      }
      const buf = [];
      while (i < lines.length && lines[i].trim() && (buf.length === 0 || !isBlockStart(lines, i))) buf.push(lines[i++]);
      out.push('<p>' + buf.map(l => inline(esc(l))).join('<br>') + '</p>');
    }
    return out.join('');
  }

  // ---------- Parser SKILL.md ----------
  function unquote(v) {
    v = v.trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) return v.slice(1, -1);
    return v;
  }
  function parseSkill(raw) {
    const m = String(raw || '').replace(/^\uFEFF/, '').match(/^\s*---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n([\s\S]*))?$/);
    if (!m) return { error: 'SKILL.md harus diawali blok frontmatter, contoh:\n---\nname: nama-skill\ndescription: kapan skill ini dipakai\n---' };
    const meta = {};
    let key = null;
    for (const line of m[1].split(/\r?\n/)) {
      const kv = line.match(/^([A-Za-z_-]+):\s*(.*)$/);
      if (kv) {
        key = kv[1].toLowerCase();
        let v = kv[2].trim();
        if (/^[>|][+-]?$/.test(v)) v = '';
        meta[key] = unquote(v);
      } else if (key && /^\s+\S/.test(line)) {
        meta[key] = (meta[key] + ' ' + line.trim()).trim();
      }
    }
    const body = (m[2] || '').trim();
    if (!meta.name) return { error: 'Frontmatter belum punya "name".' };
    if (meta.name.length > 64) return { error: 'Nama skill maksimal 64 karakter.' };
    if (!meta.description) return { error: 'Frontmatter belum punya "description" (jelaskan kapan skill dipakai).' };
    if (!body) return { error: 'Isi skill (setelah frontmatter) masih kosong.' };
    return { name: meta.name, description: meta.description, body };
  }

  // ---------- CSV / tabel ----------
  function splitCount(line, d) {
    let q = false, n = 0;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (c === '"') q = !q;
      else if (c === d && !q) n++;
    }
    return n;
  }
  function detectDelimiter(text) {
    const sample = text.slice(0, 8000).split(/\r?\n/).filter(Boolean).slice(0, 6);
    let best = ',', bestScore = -1;
    for (const d of [',', ';', '\t', '|']) {
      const counts = sample.map(l => splitCount(l, d));
      if (!counts.length || !counts[0]) continue;
      const score = counts[0] * (counts.every(c => c === counts[0]) ? 10 : 1);
      if (score > bestScore) { best = d; bestScore = score; }
    }
    return best;
  }
  function parseCSV(text, delim) {
    text = String(text).replace(/^\uFEFF/, '');
    delim = delim || detectDelimiter(text);
    const rows = [];
    let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
        else cur += c;
      } else if (c === '"' && cur === '') q = true;
      else if (c === delim) { row.push(cur); cur = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cur); cur = ''; rows.push(row); row = [];
      } else cur += c;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows.filter(r => r.some(c => String(c).trim() !== ''));
  }

  function normalizeTable(rows) {
    const width = rows.reduce((m, r) => Math.max(m, r.length), 0);
    const seen = new Map();
    const headers = [];
    for (let i = 0; i < width; i++) {
      let h = rows[0][i];
      h = h === null || h === undefined ? '' : String(h).trim();
      if (!h) h = 'kolom_' + (i + 1);
      const n = seen.get(h) || 0;
      seen.set(h, n + 1);
      headers.push(n ? h + '_' + (n + 1) : h);
    }
    const data = rows.slice(1).map(r => { const x = r.slice(0, width); while (x.length < width) x.push(null); return x; });
    return { headers, rows: data };
  }

  function jsonToTable(val) {
    let arr = val;
    if (!Array.isArray(arr) && arr && typeof arr === 'object') {
      const k = Object.keys(arr).find(key => Array.isArray(arr[key]) && arr[key].length && typeof arr[key][0] === 'object');
      if (k) arr = arr[k];
    }
    if (!Array.isArray(arr) || !arr.length) return null;
    if (arr.every(x => x && typeof x === 'object' && !Array.isArray(x))) {
      const keys = [];
      const set = new Set();
      for (const o of arr.slice(0, 500)) for (const k of Object.keys(o)) if (!set.has(k)) { set.add(k); keys.push(k); }
      const cell = v => (v && typeof v === 'object' ? JSON.stringify(v) : v);
      return { headers: keys, rows: arr.map(o => keys.map(k => cell(o[k]))) };
    }
    if (arr.every(x => x === null || typeof x !== 'object')) return { headers: ['nilai'], rows: arr.map(x => [x]) };
    return null;
  }

  function isEmpty(v) { return v === null || v === undefined || (typeof v === 'string' && v.trim() === ''); }
  function toNumber(v) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    if (typeof v !== 'string') return null;
    const s = v.trim().replace(/^\+/, '');
    if (/^-?\d+(\.\d+)?$/.test(s)) return parseFloat(s);
    if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) return parseFloat(s.replace(/,/g, ''));
    if (/^-?\d{1,3}(\.\d{3})*,\d+$/.test(s)) return parseFloat(s.replace(/\./g, '').replace(',', '.'));
    return null;
  }
  function dateValue(v) {
    if (v instanceof Date) return isNaN(v) ? null : v.getTime();
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2})?)?/.test(v.trim())) {
      const t = Date.parse(v.trim());
      return isNaN(t) ? null : t;
    }
    return null;
  }
  const fmt = n => nf.format(Number(Number(n).toPrecision(8)));
  const cellStr = v => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim());

  function profileTable(t) {
    return t.headers.map((name, ci) => {
      let filled = 0, numCnt = 0, dateCnt = 0, overflow = false;
      const nums = [], dates = [], counts = new Map();
      for (const r of t.rows) {
        const v = r[ci];
        if (isEmpty(v)) continue;
        filled++;
        const n = toNumber(v);
        if (n !== null) { numCnt++; nums.push(n); }
        else { const d = dateValue(v); if (d !== null) { dateCnt++; dates.push(d); } }
        if (!overflow) {
          const k = cellStr(v);
          counts.set(k, (counts.get(k) || 0) + 1);
          if (counts.size > 5000) overflow = true;
        }
      }
      const total = t.rows.length;
      const p = { name, filled, missing: total - filled, unique: overflow ? '>5000' : counts.size };
      if (!filled) { p.type = 'kosong'; p.summary = '-'; return p; }
      if (numCnt / filled >= 0.9) {
        p.type = 'angka';
        nums.sort((a, b) => a - b);
        const sum = nums.reduce((a, b) => a + b, 0);
        const mean = sum / nums.length;
        const mid = nums.length >> 1;
        const median = nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
        const sd = nums.length > 1 ? Math.sqrt(nums.reduce((a, b) => a + (b - mean) ** 2, 0) / (nums.length - 1)) : 0;
        p.summary = `min ${fmt(nums[0])}, maks ${fmt(nums[nums.length - 1])}, rata-rata ${fmt(mean)}, median ${fmt(median)}, simpangan baku ${fmt(sd)}, jumlah ${fmt(sum)}`;
        if (numCnt < filled) p.summary += `; ${filled - numCnt} nilai bukan angka`;
      } else if (dateCnt / filled >= 0.9) {
        p.type = 'tanggal';
        const mn = Math.min(...dates), mx = Math.max(...dates);
        p.summary = `dari ${new Date(mn).toISOString().slice(0, 10)} sampai ${new Date(mx).toISOString().slice(0, 10)}`;
      } else {
        p.type = 'teks';
        const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)
          .map(([k, c]) => `${k.length > 30 ? k.slice(0, 30) + '…' : k} (${c})`);
        p.summary = 'terbanyak: ' + top.join(', ');
      }
      return p;
    });
  }

  const mdCell = (v, max) => {
    if (isEmpty(v)) return '';
    let s = cellStr(v).replace(/\s+/g, ' ').replace(/\|/g, '\\|');
    if (s.length > max) s = s.slice(0, max) + '…';
    return s;
  };

  function sampleIndexes(n) {
    if (n <= 50) return [...Array(n).keys()];
    const idx = [];
    for (let i = 0; i < 25; i++) idx.push(i);
    const midStart = 25, midEnd = n - 6, k = 20;
    for (let j = 0; j < k; j++) idx.push(Math.round(midStart + ((midEnd - midStart) * j) / (k - 1)));
    for (let i = n - 5; i < n; i++) idx.push(i);
    return [...new Set(idx)].sort((a, b) => a - b);
  }

  function tableContext(name, t, note) {
    const prof = profileTable(t);
    const nRows = t.rows.length;
    const maxCols = 60;
    const lines = [];
    lines.push(`Lampiran data "${name}"${note ? ' ' + note : ''}: ${nf.format(nRows)} baris × ${t.headers.length} kolom.`);
    lines.push('Statistik pada tabel profil dihitung di peramban dari SEMUA baris (akurat). Tabel contoh hanya memuat sebagian baris, jadi jangan menyimpulkan hal yang butuh seluruh baris selain dari profil.');
    lines.push('');
    lines.push('Profil kolom:');
    lines.push('| Kolom | Tipe | Terisi | Kosong | Unik | Ringkasan |');
    lines.push('|---|---|---|---|---|---|');
    for (const p of prof.slice(0, maxCols)) {
      lines.push(`| ${mdCell(p.name, 40)} | ${p.type} | ${nf.format(p.filled)} | ${nf.format(p.missing)} | ${typeof p.unique === 'number' ? nf.format(p.unique) : p.unique} | ${p.summary.replace(/\|/g, '\\|')} |`);
    }
    if (prof.length > maxCols) lines.push(`(${prof.length - maxCols} kolom lain tidak ditampilkan di profil)`);
    lines.push('');
    const head = lines.join('\n');
    const cols = Math.min(t.headers.length, 40);
    let idx = sampleIndexes(nRows);
    let text;
    for (;;) {
      const sl = [];
      sl.push(`Contoh baris (${idx.length} dari ${nf.format(nRows)}${nRows > idx.length ? ': awal, tersebar, dan akhir' : ''}):`);
      sl.push('| # | ' + t.headers.slice(0, cols).map(h => mdCell(h, 30)).join(' | ') + ' |');
      sl.push('|---|' + '---|'.repeat(cols));
      for (const i of idx) sl.push(`| ${i + 1} | ` + t.rows[i].slice(0, cols).map(v => mdCell(v, 60)).join(' | ') + ' |');
      if (t.headers.length > cols) sl.push(`(${t.headers.length - cols} kolom terakhir tidak ditampilkan di contoh)`);
      text = head + '\n' + sl.join('\n');
      if (text.length <= 30000 || idx.length <= 8) break;
      idx = idx.filter((_, k) => k % 2 === 0);
    }
    return text;
  }

  function fmtDur(sec) {
    sec = Math.max(0, Math.round(sec));
    const m = Math.floor(sec / 60), s = sec % 60;
    return m + ':' + String(s).padStart(2, '0');
  }

  return { esc, md, parseSkill, parseCSV, normalizeTable, jsonToTable, profileTable, tableContext, toNumber, fmtDur, nf };
});
