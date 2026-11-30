(function () {
  'use strict';
  const L = window.MR3;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  // ---------- Ikon ----------
  const ICONS = {
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    clip: '<path d="M20 11.5l-8.2 8.2a5 5 0 01-7-7l8.5-8.5a3.3 3.3 0 014.7 4.7l-8.5 8.5a1.7 1.7 0 01-2.4-2.4l7.8-7.8"/>',
    send: '<path d="M12 19V5M5.5 11.5L12 5l6.5 6.5"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 012-2h9"/>',
    refresh: '<path d="M20 11a8 8 0 10-2.3 5.7M20 5v6h-6"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    skill: '<path d="M5 4h14v12l-5 5H5zM9 9h6M9 13h3"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>',
    logout: '<path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9"/>',
    download: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
    data: '<path d="M4 5h16v14H4zM4 10h16M4 15h16M10 5v14"/>',
    video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3z"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-9 9"/>',
    file: '<path d="M6 3h8l5 5v13H6zM14 3v5h5"/>',
    chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  };
  const ico = n => '<svg class="i" viewBox="0 0 24 24" aria-hidden="true">' + (ICONS[n] || '') + '</svg>';
  function paintIcons(root = document) { $$('[data-ico]', root).forEach(e => { e.innerHTML = ico(e.dataset.ico); e.style.display = 'contents'; }); }

  function h(tag, props, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v === false || v == null) continue;
      if (k === 'class') e.className = v;
      else if (k === 'html') e.innerHTML = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (v === true) e.setAttribute(k, '');
      else e.setAttribute(k, v);
    }
    for (const c of kids.flat()) { if (c == null || c === false) continue; e.append(c.nodeType ? c : document.createTextNode(c)); }
    return e;
  }
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

  // ---------- Penyimpanan ----------
  const store = {
    read(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
    write(k, s) { try { localStorage.setItem(k, s); return true; } catch { return false; } },
  };
  const state = {
    config: null,
    chats: store.read('mr3.chats', []),
    skills: store.read('mr3.skills', []),
    settings: Object.assign({ theme: 'auto', frames: 8, custom: '', provider: null, model: null }, store.read('mr3.settings', {})),
    activeId: null,
    pending: [],
    streaming: null,
  };
  const chat = () => state.chats.find(c => c.id === state.activeId);
  function saveChats() {
    state.chats.sort((a, b) => b.updated - a.updated);
    let list = state.chats.slice(0, 60);
    const strip = (k, v) => (k === 'images' ? undefined : v);
    while (list.length) {
      if (store.write('mr3.chats', JSON.stringify(list, strip))) { state.chats = list; return; }
      list = list.slice(0, -1);
    }
    toast('Penyimpanan browser penuh, riwayat tidak tersimpan.');
  }
  const saveSkills = () => { if (!store.write('mr3.skills', JSON.stringify(state.skills))) toast('Gagal menyimpan skill: penyimpanan browser penuh.'); };
  const saveSettings = () => store.write('mr3.settings', JSON.stringify(state.settings));

  // ---------- Elemen ----------
  const el = {};
  ['side', 'newChat', 'chatList', 'openSkills', 'skillCount', 'openSettings', 'logoutBtn', 'scrim', 'menuBtn', 'modelSelect', 'topTitle',
    'stream', 'welcome', 'noKeys', 'messages', 'skillBar', 'composer', 'tray', 'input', 'attachBtn', 'fileInput', 'hint', 'sendBtn',
    'skillsDlg', 'skillNew', 'skillUpload', 'skillFile', 'skillList', 'skillBudget', 'skillEditDlg', 'skillEditTitle', 'skillTpl', 'skillRaw',
    'skillErr', 'skillSave', 'settingsDlg', 'setFrames', 'setCustom', 'clearAll', 'loginDlg', 'loginForm', 'loginCode', 'loginErr', 'toast']
    .forEach(id => { el[id] = document.getElementById(id); });

  let toastTimer;
  function toast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove('show'), 3800);
  }

  // ---------- Tema ----------
  function applyTheme() {
    const t = state.settings.theme;
    if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
    else delete document.documentElement.dataset.theme;
  }

  // ---------- Model ----------
  function providerOf(id) { return state.config.providers.find(p => p.id === id); }
  function modelLabel(pid, mid) {
    const p = providerOf(pid);
    const m = p && p.models.find(x => x.id === mid);
    return m ? m.label : mid;
  }
  function selectionValid(pid, mid) {
    const p = pid && providerOf(pid);
    return !!(p && p.enabled && p.models.some(m => m.id === mid));
  }
  function buildModelSelect() {
    el.modelSelect.innerHTML = '';
    for (const p of state.config.providers) {
      const g = h('optgroup', { label: p.label + (p.enabled ? '' : ' (belum ada API key)') });
      for (const m of p.models) g.append(h('option', { value: p.id + '|' + m.id, disabled: !p.enabled }, m.label));
      el.modelSelect.append(g);
    }
    if (!selectionValid(state.settings.provider, state.settings.model)) {
      const p = state.config.providers.find(x => x.enabled);
      state.settings.provider = p ? p.id : null;
      state.settings.model = p ? p.models[0].id : null;
    }
    syncModelSelect();
    el.noKeys.hidden = state.config.providers.some(p => p.enabled);
  }
  function syncModelSelect() {
    const c = chat();
    const pid = c && selectionValid(c.provider, c.model) ? c.provider : state.settings.provider;
    const mid = c && selectionValid(c.provider, c.model) ? c.model : state.settings.model;
    if (pid) el.modelSelect.value = pid + '|' + mid;
  }
  el.modelSelect.addEventListener('change', () => {
    const [pid, mid] = el.modelSelect.value.split('|');
    state.settings.provider = pid; state.settings.model = mid; saveSettings();
    const c = chat();
    if (c) { c.provider = pid; c.model = mid; saveChats(); }
  });

  // ---------- Prompt sistem ----------
  function buildSystem(pid, mid) {
    let s = 'Kamu adalah Mr.RezAiv3, asisten AI yang cerdas dan membantu. ' +
      `Saat ini kamu berjalan di atas model ${modelLabel(pid, mid)}; jika ditanya tentang dirimu, sebut itu dengan jujur dan jangan mengaku sebagai model lain. ` +
      'Balas dalam bahasa yang dipakai pengguna (utamakan Bahasa Indonesia). Jawab jelas dan langsung, pakai Markdown (daftar, tabel, blok kode) bila membantu. ' +
      'Jika ada lampiran data tabel: statistik di tabel profil dihitung dari seluruh baris sehingga akurat, sedangkan baris contoh hanya sebagian, jadi jangan mengaku sudah melihat semua baris. ' +
      'Jika ada frame video: kamu hanya melihat potongan gambar pada detik tertentu, bukan audio atau gerakan di antaranya; sebut batas itu bila relevan.';
    const sk = state.skills.filter(x => x.enabled);
    if (sk.length) {
      s += '\n\n# Skill aktif\nIkuti petunjuk skill berikut bila relevan dengan permintaan pengguna. Bagian "description" menjelaskan kapan skill dipakai.\n';
      for (const k of sk) s += `\n<skill name="${k.name.replace(/"/g, "'")}">\nDescription: ${k.description}\n\n${k.body}\n</skill>\n`;
    }
    if (state.settings.custom.trim()) s += '\n\n# Instruksi kustom dari pengguna\n' + state.settings.custom.trim();
    return s;
  }
  const skillChars = () => state.skills.filter(x => x.enabled).reduce((a, k) => a + k.body.length + k.description.length + 60, 0);

  // ---------- Daftar obrolan ----------
  function renderChatList() {
    el.chatList.innerHTML = '';
    if (!state.chats.length) { el.chatList.append(h('p', { class: 'empty-note' }, 'Belum ada obrolan.')); return; }
    for (const c of state.chats) {
      el.chatList.append(h('div', { class: 'chat-item' + (c.id === state.activeId ? ' on' : '') },
        h('button', { class: 'open', type: 'button', title: c.title, onclick: () => openChat(c.id) }, c.title),
        h('button', { class: 'del', type: 'button', 'aria-label': 'Hapus obrolan', onclick: () => deleteChat(c.id), html: ico('trash') })));
    }
  }
  function openChat(id) {
    if (state.streaming) state.streaming.abort();
    state.activeId = id; closeMenu(); syncModelSelect(); renderChatList(); renderMessages();
    el.topTitle.textContent = chat() ? chat().title : '';
  }
  function newChat() {
    if (state.streaming) state.streaming.abort();
    state.activeId = null; closeMenu(); renderChatList(); renderMessages(); el.topTitle.textContent = ''; syncModelSelect(); el.input.focus();
  }
  function deleteChat(id) {
    if (state.streaming && state.activeId === id) state.streaming.abort();
    state.chats = state.chats.filter(c => c.id !== id);
    if (state.activeId === id) state.activeId = null;
    saveChats(); renderChatList(); renderMessages();
  }

  // ---------- Pesan ----------
  function stickBottom(force) {
    const s = el.stream;
    if (force || s.scrollHeight - s.scrollTop - s.clientHeight < 140) s.scrollTop = s.scrollHeight;
  }
  function fileChip(f) {
    const icon = f.kind === 'image' ? 'image' : f.kind === 'video' ? 'video' : f.kind === 'data' ? 'data' : 'file';
    return h('span', { class: 'fchip' },
      f.thumb ? h('img', { src: f.thumb, alt: '' }) : h('span', { html: ico(icon) }),
      h('span', { class: 'nm' }, f.name), f.meta ? h('span', { class: 'mt' }, f.meta) : null);
  }
  function msgEl(m, isLast) {
    if (m.role === 'user') {
      return h('div', { class: 'msg user' },
        m.files && m.files.length ? h('div', { class: 'files' }, m.files.map(fileChip)) : null,
        h('div', { class: 'bubble' }, m.text));
    }
    const body = h('div', { class: 'md' });
    const col = h('div', { class: 'col' }, body);
    const node = h('div', { class: 'msg ai', 'data-id': m.id }, h('span', { class: 'av', html: '<svg viewBox="0 0 32 32"><path d="M5 4h22v17l-6 7H5z" fill="currentColor"/></svg>' }), col);
    paintAssistant(m, body, col, isLast);
    return node;
  }
  function paintAssistant(m, body, col, isLast) {
    const live = state.streaming && state.streaming.msg === m;
    body.innerHTML = m.text ? L.md(m.text) : (live ? '<span class="dots"><i></i><i></i><i></i></span>' : '');
    $$('.err, .meta', col).forEach(e => e.remove());
    if (m.error) {
      col.append(h('div', { class: 'err', role: 'alert' }, m.error));
    }
    if (!live) {
      const meta = h('div', { class: 'meta' }, m.model ? h('span', { class: 'mdl' }, m.model) : null);
      if (m.text) meta.append(h('button', { type: 'button', onclick: () => copyText(m.text), html: ico('copy') + 'Salin' }));
      if (isLast) meta.append(h('button', { type: 'button', onclick: regenerate, html: ico('refresh') + (m.error && !m.text ? 'Coba lagi' : 'Ulangi') }));
      col.append(meta);
    }
  }
  function renderMessages() {
    const c = chat();
    el.messages.innerHTML = '';
    el.welcome.hidden = !!(c && c.messages.length);
    if (!c) return;
    c.messages.forEach((m, i) => el.messages.append(msgEl(m, i === c.messages.length - 1)));
    stickBottom(true);
  }
  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); toast('Tersalin'); } catch { toast('Tidak bisa menyalin di browser ini.'); }
  }
  el.messages.addEventListener('click', e => {
    const b = e.target.closest('.copy');
    if (!b) return;
    const code = b.closest('.code').querySelector('code').textContent;
    copyText(code);
  });

  // ---------- Kirim & streaming ----------
  function toApi(messages) {
    const cap = state.config.maxImages;
    let imgBudget = cap;
    const out = [];
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.role === 'assistant' && !m.text) continue;
      const parts = [];
      if (m.role === 'user') {
        let txt = m.ctx ? m.ctx + '\n\n' + m.text : m.text;
        const imgs = m.images || [];
        const gone = (m.files || []).filter(f => (f.kind === 'image' || f.kind === 'video') && !imgs.length).map(f => f.name);
        if (gone.length) txt += `\n\n[Catatan sistem: lampiran gambar/video berikut dari giliran sebelumnya tidak lagi tersedia: ${gone.join(', ')}]`;
        const keep = [];
        for (let k = imgs.length - 1; k >= 0; k--) { if (imgBudget > 0) { keep.unshift(imgs[k]); imgBudget--; } }
        if (keep.length < imgs.length) txt += '\n\n[Catatan sistem: sebagian gambar lama dihapus dari konteks karena batas jumlah gambar.]';
        parts.push({ type: 'text', text: txt });
        for (const im of keep) parts.push({ type: 'image', mime: im.mime, data: im.data });
      } else parts.push({ type: 'text', text: m.text });
      out.unshift({ role: m.role, parts });
    }
    const merged = [];
    for (const m of out) {
      const last = merged[merged.length - 1];
      if (last && last.role === m.role) last.parts.push(...m.parts); else merged.push(m);
    }
    return merged;
  }

  function setBusy(on) {
    el.sendBtn.innerHTML = ico(on ? 'stop' : 'send');
    el.sendBtn.setAttribute('aria-label', on ? 'Hentikan' : 'Kirim');
    el.sendBtn.disabled = false;
  }

  async function send() {
    if (state.streaming) { state.streaming.abort(); return; }
    let text = el.input.value.trim();
    const files = state.pending;
    if (!text && !files.length) return;
    if (files.some(f => f.busy)) { toast('Tunggu lampiran selesai diproses.'); return; }
    if (!selectionValid(state.settings.provider, state.settings.model) && !(chat() && selectionValid(chat().provider, chat().model))) {
      toast('Belum ada model aktif. Isi API key di server (.env).'); return;
    }
    const imgs = files.flatMap(f => f.images || []);
    if (imgs.length > state.config.maxImages) { toast(`Terlalu banyak gambar/frame (maks ${state.config.maxImages}).`); return; }
    if (!text) text = 'Tolong analisis lampiran ini.';
    let c = chat();
    if (!c) {
      c = { id: uid(), title: text.slice(0, 48), created: Date.now(), updated: Date.now(), provider: state.settings.provider, model: state.settings.model, messages: [] };
      state.chats.unshift(c); state.activeId = c.id;
      el.topTitle.textContent = c.title;
    }
    c.messages.push({
      id: uid(), role: 'user', text,
      files: files.map(f => ({ kind: f.kind, name: f.name, meta: f.meta, thumb: f.kind === 'image' ? f.thumb : undefined })),
      ctx: files.map(f => f.ctx).filter(Boolean).join('\n\n'),
      images: imgs,
    });
    c.updated = Date.now();
    state.pending = []; renderTray();
    el.input.value = ''; autosize();
    renderChatList(); renderMessages();
    await runAssistant(c);
  }

  function regenerate() {
    const c = chat();
    if (!c || state.streaming) return;
    if (c.messages.length && c.messages[c.messages.length - 1].role === 'assistant') c.messages.pop();
    renderMessages();
    runAssistant(c);
  }

  async function runAssistant(c) {
    const a = { id: uid(), role: 'assistant', text: '', model: modelLabel(c.provider, c.model) };
    c.messages.push(a);
    const ac = new AbortController();
    state.streaming = { abort: () => ac.abort(), msg: a };
    setBusy(true);
    renderMessages();
    const node = () => $(`.msg.ai[data-id="${a.id}"]`, el.messages);
    let raf = 0;
    const repaint = () => {
      raf = 0;
      const n = node(); if (!n) return;
      $('.md', n).innerHTML = a.text ? L.md(a.text) : '<span class="dots"><i></i><i></i><i></i></span>';
      stickBottom(false);
    };
    try {
      const payload = JSON.stringify({ provider: c.provider, model: c.model, system: buildSystem(c.provider, c.model), messages: toApi(c.messages.slice(0, -1)) });
      if (payload.length > state.config.maxBodyMB * 1024 * 1024 * 0.95) throw new Error('Lampiran terlalu besar untuk satu permintaan. Kurangi jumlah frame atau gambar.');
      const res = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload, signal: ac.signal });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        if (res.status === 401) { showLogin(); }
        throw new Error(j.error || `Server mengembalikan error ${res.status}.`);
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let idx;
        while ((idx = buf.indexOf('\n\n')) !== -1) {
          const raw = buf.slice(0, idx); buf = buf.slice(idx + 2);
          const line = raw.split('\n').find(l => l.startsWith('data:'));
          if (!line) continue;
          let ev; try { ev = JSON.parse(line.slice(5).trim()); } catch { continue; }
          if (ev.t === 'delta') { a.text += ev.text; if (!raf) raf = requestAnimationFrame(repaint); }
          else if (ev.t === 'error') a.error = ev.message;
        }
      }
    } catch (e) {
      if (e.name !== 'AbortError') a.error = e.message || 'Terjadi kesalahan.';
    } finally {
      if (raf) cancelAnimationFrame(raf);
      state.streaming = null;
      setBusy(false);
      c.updated = Date.now();
      saveChats();
      if (state.activeId === c.id) {
        const n = node();
        if (n) { const col = $('.col', n); paintAssistant(a, $('.md', col), col, true); stickBottom(false); }
      }
      renderChatList();
    }
  }

  // ---------- Lampiran ----------
  const TEXT_EXT = new Set(['txt', 'md', 'log', 'xml', 'html', 'htm', 'css', 'js', 'mjs', 'ts', 'tsx', 'jsx', 'py', 'java', 'c', 'h', 'cpp', 'cs', 'go', 'rs', 'rb', 'php', 'sql', 'yaml', 'yml', 'toml', 'ini', 'sh', 'bat', 'swift', 'kt', 'r', 'tex', 'env']);
  function classify(file) {
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (file.type.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'].includes(ext)) return 'image';
    if (file.type.startsWith('video/') || ['mp4', 'webm', 'mov', 'm4v', 'ogv'].includes(ext)) return 'video';
    if (['csv', 'tsv', 'xlsx', 'xls', 'xlsm'].includes(ext)) return 'data';
    if (ext === 'json') return 'json';
    if (TEXT_EXT.has(ext) || file.type.startsWith('text/')) return 'text';
    return 'unsupported';
  }

  function fenced(name, text) {
    let fence = '```';
    while (text.includes(fence)) fence += '`';
    return `Lampiran file "${name}":\n${fence}\n${text}\n${fence}`;
  }

  async function processImage(file) {
    let bmp;
    try { bmp = await createImageBitmap(file); } catch { throw new Error('Gambar tidak bisa dibuka (format tidak didukung browser).'); }
    const scale = Math.min(1, 1568 / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale)), hh = Math.max(1, Math.round(bmp.height * scale));
    const cv = document.createElement('canvas'); cv.width = w; cv.height = hh;
    const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, w, hh); cx.drawImage(bmp, 0, 0, w, hh);
    const url = cv.toDataURL('image/jpeg', 0.85);
    const th = document.createElement('canvas'); th.width = 56; th.height = 56;
    const tx = th.getContext('2d'); const s = Math.max(56 / bmp.width, 56 / bmp.height);
    tx.drawImage(bmp, (56 - bmp.width * s) / 2, (56 - bmp.height * s) / 2, bmp.width * s, bmp.height * s);
    return { meta: `${bmp.width}×${bmp.height}`, thumb: th.toDataURL('image/jpeg', 0.7), images: [{ mime: 'image/jpeg', data: url.split(',')[1], label: file.name }], ctx: '' };
  }

  function waitEvent(target, ok, bad, ms) {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { cleanup(); reject(new Error('timeout')); }, ms);
      const onOk = () => { cleanup(); resolve(); };
      const onBad = () => { cleanup(); reject(new Error('error')); };
      function cleanup() { clearTimeout(t); target.removeEventListener(ok, onOk); target.removeEventListener(bad, onBad); }
      target.addEventListener(ok, onOk); target.addEventListener(bad, onBad);
    });
  }
  async function processVideo(file, n) {
    const url = URL.createObjectURL(file);
    try {
      const v = document.createElement('video');
      v.muted = true; v.preload = 'auto'; v.playsInline = true; v.src = url;
      try { await waitEvent(v, 'loadedmetadata', 'error', 20000); }
      catch { throw new Error('Browser tidak bisa membuka video ini (format/codec). Coba MP4 (H.264) atau WebM.'); }
      const dur = v.duration;
      if (!isFinite(dur) || dur <= 0) throw new Error('Durasi video tidak terbaca.');
      const count = Math.max(1, Math.min(n, Math.ceil(dur)));
      const times = Array.from({ length: count }, (_, i) => dur * (i + 0.5) / count);
      const scale = Math.min(1, 960 / Math.max(v.videoWidth || 960, v.videoHeight || 960));
      const w = Math.max(1, Math.round((v.videoWidth || 960) * scale)), hh = Math.max(1, Math.round((v.videoHeight || 540) * scale));
      const cv = document.createElement('canvas'); cv.width = w; cv.height = hh;
      const cx = cv.getContext('2d');
      const images = []; let thumb = '';
      for (const t of times) {
        v.currentTime = t;
        try { await waitEvent(v, 'seeked', 'error', 20000); } catch { throw new Error('Gagal membaca frame video.'); }
        cx.drawImage(v, 0, 0, w, hh);
        const data = cv.toDataURL('image/jpeg', 0.78);
        if (!thumb) { const th = document.createElement('canvas'); th.width = 56; th.height = 56; const tx = th.getContext('2d'); const s = Math.max(56 / w, 56 / hh); tx.drawImage(cv, (56 - w * s) / 2, (56 - hh * s) / 2, w * s, hh * s); thumb = th.toDataURL('image/jpeg', 0.7); }
        images.push({ mime: 'image/jpeg', data: data.split(',')[1], label: `${file.name} @ ${L.fmtDur(t)}` });
      }
      return {
        meta: `${L.fmtDur(dur)}, ${count} frame`, thumb, images,
        ctx: `Lampiran video "${file.name}" (durasi ${L.fmtDur(dur)}). Model tidak menerima file video langsung, jadi ${count} frame diambil merata dari video. Gambar-gambar berikut berurutan pada menit:detik ${times.map(L.fmtDur).join(', ')}. Audio dan gerakan di antara frame tidak ikut dianalisis.`,
      };
    } finally { URL.revokeObjectURL(url); }
  }

  let sheetJsPromise;
  function loadSheetJS() {
    if (window.XLSX) return Promise.resolve();
    if (!sheetJsPromise) {
      sheetJsPromise = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
        s.onload = resolve;
        s.onerror = () => { sheetJsPromise = null; reject(new Error('Tidak bisa memuat pembaca Excel (butuh internet). Simpan sebagai CSV lalu coba lagi.')); };
        document.head.append(s);
      });
    }
    return sheetJsPromise;
  }

  async function processData(file, kind) {
    if (file.size > 25 * 1024 * 1024) throw new Error('File data terlalu besar (maks 25 MB).');
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    let table, note = '';
    if (['xlsx', 'xls', 'xlsm'].includes(ext)) {
      await loadSheetJS();
      let wb;
      try { wb = window.XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true }); }
      catch { throw new Error('File Excel tidak bisa dibaca. Pastikan tidak diproteksi password.'); }
      const names = wb.SheetNames;
      const rows = window.XLSX.utils.sheet_to_json(wb.Sheets[names[0]], { header: 1, raw: true, defval: null, blankrows: false });
      if (!rows.length) throw new Error('Sheet pertama kosong.');
      table = L.normalizeTable(rows);
      note = `(sheet "${names[0]}"${names.length > 1 ? `, dari ${names.length} sheet: ${names.join(', ')}; hanya sheet pertama yang dibaca` : ''})`;
    } else {
      const text = await file.text();
      if (ext === 'json') {
        let val; try { val = JSON.parse(text); } catch { throw new Error('JSON tidak valid.'); }
        table = L.jsonToTable(val);
        if (!table) return { kind: 'text', meta: 'JSON', images: [], ctx: fenced(file.name, text.length > 200000 ? text.slice(0, 200000) + '\n…(dipotong)' : text) };
      } else {
        const rows = L.parseCSV(text);
        if (!rows.length) throw new Error('File kosong.');
        table = L.normalizeTable(rows);
      }
    }
    if (!table.rows.length) throw new Error('Tabel hanya berisi header, tidak ada baris data.');
    return { kind: 'data', meta: `${L.nf.format(table.rows.length)} baris × ${table.headers.length} kolom`, images: [], ctx: L.tableContext(file.name, table, note) };
  }

  async function processText(file) {
    let text = await file.text();
    let cut = '';
    if (text.length > 300000) { text = text.slice(0, 300000); cut = ' (dipotong di 300.000 karakter)'; }
    return { meta: L.nf.format(text.length) + ' karakter' + cut, images: [], ctx: fenced(file.name, text) };
  }

  function addFiles(list) {
    for (const file of list) {
      const kind = classify(file);
      if (kind === 'unsupported') {
        toast(`Format "${file.name.split('.').pop()}" belum didukung. Gunakan gambar, video, CSV/Excel/JSON, atau file teks.`);
        continue;
      }
      const item = { id: uid(), kind: kind === 'json' ? 'data' : kind, name: file.name, busy: true, meta: 'memproses…', images: [], ctx: '' };
      state.pending.push(item); renderTray();
      (async () => {
        try {
          let r;
          if (kind === 'image') r = await processImage(file);
          else if (kind === 'video') r = await processVideo(file, state.settings.frames);
          else if (kind === 'data' || kind === 'json') r = await processData(file, kind);
          else r = await processText(file);
          Object.assign(item, r, { busy: false });
          const total = state.pending.reduce((n, f) => n + (f.images ? f.images.length : 0), 0);
          if (total > state.config.maxImages) { state.pending = state.pending.filter(x => x !== item); toast(`Total gambar/frame melebihi ${state.config.maxImages}. Lampiran dibatalkan.`); }
        } catch (e) {
          state.pending = state.pending.filter(x => x !== item);
          toast(`${file.name}: ${e.message}`);
        }
        renderTray();
      })();
    }
  }
  function renderTray() {
    el.tray.innerHTML = '';
    for (const f of state.pending) {
      const icon = f.kind === 'image' ? 'image' : f.kind === 'video' ? 'video' : f.kind === 'data' ? 'data' : 'file';
      el.tray.append(h('span', { class: 'fchip' },
        f.busy ? h('span', { class: 'spin', 'aria-hidden': 'true' }) : f.thumb ? h('img', { src: f.thumb, alt: '' }) : h('span', { html: ico(icon) }),
        h('span', { class: 'nm' }, f.name), h('span', { class: 'mt' }, f.meta || ''),
        h('button', { type: 'button', 'aria-label': 'Hapus lampiran ' + f.name, onclick: () => { state.pending = state.pending.filter(x => x !== f); renderTray(); }, html: ico('close') })));
    }
  }

  // ---------- Skill ----------
  const TEMPLATES = {
    '': { label: 'Template kosong', raw: '---\nname: nama-skill\ndescription: Jelaskan kapan skill ini dipakai (misal: saat pengguna meminta ringkasan rapat).\n---\n\n# Judul Skill\n\nTulis instruksi di sini. Contoh:\n\n1. Langkah pertama.\n2. Langkah kedua.\n3. Format jawaban yang diinginkan.\n' },
    'analis-data': { label: 'Analis data', raw: '---\nname: analis-data\ndescription: Dipakai saat pengguna melampirkan tabel/CSV/Excel atau meminta analisis data. Memberi laporan terstruktur dengan temuan, anomali, dan rekomendasi.\n---\n\n# Analis Data\n\nSaat ada lampiran data:\n\n1. **Ringkasan**: data ini tentang apa (baris, kolom penting, rentang waktu).\n2. **Kualitas data**: kolom dengan banyak nilai kosong, tipe janggal, nilai bukan angka.\n3. **Temuan utama**: 3-5 temuan beserta angka dari tabel profil. Jangan mengarang angka.\n4. **Anomali**: bandingkan min/maks dengan rata-rata dan median.\n5. **Rekomendasi**: langkah analisis berikutnya.\n\nGunakan tabel Markdown untuk perbandingan. Katakan terus terang bila pertanyaan butuh seluruh baris tetapi hanya sebagian yang terlihat.\n' },
    'penulis-formal': { label: 'Penulis formal', raw: '---\nname: penulis-formal\ndescription: Dipakai saat pengguna meminta surat, email, proposal, atau pengumuman resmi dalam Bahasa Indonesia.\n---\n\n# Penulis Formal\n\n- Gunakan Bahasa Indonesia baku, kalimat efektif.\n- Struktur: salam pembuka, tujuan di kalimat pertama, isi singkat, tindak lanjut, penutup.\n- Beri satu versi utama dan satu versi singkat (maks 4 kalimat).\n- Bila data penting belum ada, tulis [ISI DI SINI] dan tanyakan di akhir.\n' },
    'tutor-coding': { label: 'Tutor coding', raw: '---\nname: tutor-coding\ndescription: Dipakai saat pengguna belajar pemrograman atau meminta penjelasan kode.\n---\n\n# Tutor Coding\n\n1. Jelaskan ide utama dalam satu paragraf.\n2. Beri contoh kode terkecil yang bisa dijalankan.\n3. Tunjukkan satu kesalahan umum pemula.\n4. Tutup dengan satu latihan kecil.\n' },
  };

  function renderSkillBar() {
    el.skillBar.innerHTML = '';
    for (const k of state.skills) {
      el.skillBar.append(h('button', { type: 'button', class: 'sk' + (k.enabled ? ' on' : ''), 'aria-pressed': String(k.enabled), title: k.description, onclick: () => { k.enabled = !k.enabled; saveSkills(); renderSkillBar(); renderSkillList(); } }, k.name));
    }
    el.skillBar.append(h('button', { type: 'button', class: 'sk add', onclick: openSkills }, state.skills.length ? '+ Kelola' : '+ Tambah skill (SKILL.md)'));
    const n = state.skills.filter(k => k.enabled).length;
    el.skillCount.textContent = n ? String(n) : '';
  }
  function renderSkillList() {
    el.skillList.innerHTML = '';
    if (!state.skills.length) el.skillList.append(h('li', { class: 'empty-skills' }, 'Belum ada skill. Klik "Skill baru" atau unggah file SKILL.md.'));
    for (const k of state.skills) {
      const sw = h('label', { class: 'switch' }, h('input', { type: 'checkbox', 'aria-label': 'Aktifkan ' + k.name, checked: k.enabled, onchange: e => { k.enabled = e.target.checked; saveSkills(); renderSkillBar(); renderSkillList(); } }), h('span'));
      el.skillList.append(h('li', { class: 'skill-item' }, sw,
        h('div', null, h('div', { class: 'nm' }, k.name), h('div', { class: 'ds' }, k.description), h('div', { class: 'sz' }, L.nf.format(k.body.length) + ' karakter')),
        h('div', { class: 'acts' },
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Ubah ' + k.name, onclick: () => editSkill(k.id), html: ico('edit') }),
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Unduh ' + k.name, onclick: () => downloadSkill(k), html: ico('download') }),
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Hapus ' + k.name, onclick: () => { if (confirm(`Hapus skill "${k.name}"?`)) { state.skills = state.skills.filter(x => x !== k); saveSkills(); renderSkillBar(); renderSkillList(); } }, html: ico('trash') }))));
    }
    const used = skillChars(), max = state.config ? state.config.maxSystem : 60000;
    el.skillBudget.textContent = `Skill aktif memakai ${L.nf.format(used)} dari ±${L.nf.format(max - 3000)} karakter yang muat per permintaan.`;
  }
  function openSkills() { renderSkillList(); if (!el.skillsDlg.open) el.skillsDlg.showModal(); }
  let editingId = null;
  function editSkill(id) {
    editingId = id || null;
    const k = id && state.skills.find(x => x.id === id);
    el.skillEditTitle.textContent = k ? 'Ubah skill' : 'Skill baru';
    el.skillRaw.value = k ? k.raw : TEMPLATES[''].raw;
    el.skillTpl.value = '';
    el.skillTpl.disabled = !!k;
    el.skillErr.textContent = '';
    el.skillEditDlg.showModal();
  }
  function upsertSkill(raw, existingId) {
    const p = L.parseSkill(raw);
    if (p.error) return p;
    const same = state.skills.find(x => x.name === p.name && x.id !== existingId);
    const target = existingId ? state.skills.find(x => x.id === existingId) : same;
    if (target) { Object.assign(target, p, { raw }); if (same && existingId) state.skills = state.skills.filter(x => x !== same); return { skill: target, updated: true }; }
    const s = Object.assign({ id: uid(), enabled: true, raw }, p);
    state.skills.push(s);
    return { skill: s };
  }
  function downloadSkill(k) {
    const a = h('a', { href: URL.createObjectURL(new Blob([k.raw], { type: 'text/markdown' })), download: k.name + '-SKILL.md' });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ---------- Login ----------
  function showLogin() { el.loginErr.textContent = ''; if (!el.loginDlg.open) el.loginDlg.showModal(); setTimeout(() => el.loginCode.focus(), 50); }
  el.loginDlg.addEventListener('cancel', e => e.preventDefault());
  el.loginForm.addEventListener('submit', async e => {
    e.preventDefault();
    try {
      const r = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: el.loginCode.value }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { el.loginErr.textContent = j.error || 'Gagal masuk.'; return; }
      el.loginCode.value = ''; el.loginDlg.close(); await loadConfig();
    } catch { el.loginErr.textContent = 'Tidak bisa menghubungi server.'; }
  });

  // ---------- Pengaturan ----------
  function openSettings() {
    $$('input[name="theme"]').forEach(r => { r.checked = r.value === state.settings.theme; });
    el.setFrames.value = String(state.settings.frames);
    el.setCustom.value = state.settings.custom;
    el.settingsDlg.showModal();
  }
  $$('input[name="theme"]').forEach(r => r.addEventListener('change', () => { state.settings.theme = r.value; saveSettings(); applyTheme(); }));
  el.setFrames.addEventListener('change', () => { state.settings.frames = parseInt(el.setFrames.value, 10); saveSettings(); });
  el.setCustom.addEventListener('input', () => { state.settings.custom = el.setCustom.value.slice(0, 4000); saveSettings(); });
  el.clearAll.addEventListener('click', () => {
    if (!confirm('Hapus semua obrolan di browser ini? Skill tidak ikut terhapus.')) return;
    state.chats = []; state.activeId = null; saveChats(); renderChatList(); renderMessages(); el.settingsDlg.close();
  });

  // ---------- Menu mobile ----------
  const closeMenu = () => document.body.classList.remove('menu-open');
  el.menuBtn.addEventListener('click', () => document.body.classList.toggle('menu-open'));
  el.scrim.addEventListener('click', closeMenu);

  // ---------- Input ----------
  function autosize() { el.input.style.height = 'auto'; el.input.style.height = Math.min(el.input.scrollHeight, 220) + 'px'; }
  el.input.addEventListener('input', autosize);
  el.input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && window.matchMedia('(hover: hover)').matches) { e.preventDefault(); send(); }
  });
  el.sendBtn.addEventListener('click', send);
  el.attachBtn.addEventListener('click', () => { el.fileInput.accept = ''; el.fileInput.click(); });
  el.fileInput.addEventListener('change', () => { addFiles([...el.fileInput.files]); el.fileInput.value = ''; });
  el.input.addEventListener('paste', e => {
    const files = [...(e.clipboardData ? e.clipboardData.files : [])];
    if (files.length) { e.preventDefault(); addFiles(files); }
  });
  ['dragenter', 'dragover'].forEach(ev => document.addEventListener(ev, e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); el.composer.classList.add('drag'); } }));
  ['dragleave', 'drop'].forEach(ev => document.addEventListener(ev, e => { if (ev === 'dragleave' && e.relatedTarget) return; el.composer.classList.remove('drag'); }));
  document.addEventListener('drop', e => { if (e.dataTransfer && e.dataTransfer.files.length) { e.preventDefault(); addFiles([...e.dataTransfer.files]); } });

  // ---------- Tombol & dialog ----------
  el.newChat.addEventListener('click', newChat);
  el.openSkills.addEventListener('click', () => { closeMenu(); openSkills(); });
  el.openSettings.addEventListener('click', () => { closeMenu(); openSettings(); });
  el.logoutBtn.addEventListener('click', async () => { await fetch('/api/logout', { method: 'POST' }); location.reload(); });
  $$('dialog [data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));
  $$('dialog.dlg').forEach(d => d.addEventListener('mousedown', e => { if (e.target === d && d.id !== 'loginDlg') d.close(); }));
  el.skillNew.addEventListener('click', () => editSkill(null));
  el.skillUpload.addEventListener('click', () => el.skillFile.click());
  el.skillFile.addEventListener('change', async () => {
    for (const f of el.skillFile.files) {
      const r = upsertSkill(await f.text());
      if (r.error) toast(`${f.name}: ${r.error.split('\n')[0]}`);
      else toast(`Skill "${r.skill.name}" ${r.updated ? 'diperbarui' : 'ditambahkan dan diaktifkan'}.`);
    }
    el.skillFile.value = ''; saveSkills(); renderSkillBar(); renderSkillList();
  });
  for (const [k, t] of Object.entries(TEMPLATES)) el.skillTpl.append(h('option', { value: k }, t.label));
  el.skillTpl.addEventListener('change', () => { el.skillRaw.value = TEMPLATES[el.skillTpl.value].raw; el.skillErr.textContent = ''; });
  el.skillSave.addEventListener('click', () => {
    const r = upsertSkill(el.skillRaw.value, editingId);
    if (r.error) { el.skillErr.textContent = r.error; return; }
    saveSkills(); renderSkillBar(); renderSkillList(); el.skillEditDlg.close();
    toast(`Skill "${r.skill.name}" disimpan.`);
  });
  $$('[data-start]').forEach(b => b.addEventListener('click', () => {
    const k = b.dataset.start;
    if (k === 'data') { el.fileInput.accept = '.csv,.tsv,.xlsx,.xls,.json'; el.fileInput.click(); el.input.value = 'Analisis data ini: ringkas isinya, periksa kualitas data dan anomali, lalu beri temuan utama dan saran langkah berikutnya.'; autosize(); }
    else if (k === 'video') { el.fileInput.accept = 'video/*'; el.fileInput.click(); el.input.value = 'Jelaskan isi video ini per bagian dan sebutkan hal penting yang terlihat.'; autosize(); }
    else if (k === 'skill') { editSkill(null); }
    else el.input.focus();
  }));

  // ---------- Mulai ----------
  async function loadConfig() {
    const r = await fetch('/api/config', { cache: 'no-store' });
    state.config = await r.json();
    buildModelSelect();
    el.logoutBtn.hidden = !state.config.authRequired;
    if (state.config.authRequired && !state.config.authed) showLogin();
    renderSkillBar();
  }
  async function init() {
    paintIcons(); applyTheme();
    el.sendBtn.innerHTML = ico('send');
    renderChatList(); renderMessages();
    try { await loadConfig(); } catch { toast('Tidak bisa menghubungi server.'); }
  }
  init();
})();
