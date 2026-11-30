"""Tes end-to-end UI di Chromium headless. Jalankan: python3 test/e2e.py  (butuh playwright + berkas uji di /tmp/e2e)"""
import json, os, subprocess, sys, time
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
A = '/tmp/e2e'; SH = A + '/shots'
PORT = 4110
URL = f'http://127.0.0.1:{PORT}'
env = dict(os.environ, PORT=str(PORT), HOST='127.0.0.1', ACCESS_CODE='sandi123', RATE_LIMIT_PER_MIN='1000',
           OPENAI_API_KEY='sk-openai-test', ANTHROPIC_API_KEY='sk-ant-test', GEMINI_API_KEY='bad-key',
           OPENAI_BASE_URL='http://127.0.0.1:4101', ANTHROPIC_BASE_URL='http://127.0.0.1:4101', GEMINI_BASE_URL='http://127.0.0.1:4101')
procs = [subprocess.Popen(['node', ROOT + '/test/mock.js'], env=env, stdout=subprocess.PIPE),
         subprocess.Popen(['node', ROOT + '/server.js'], env=env, stdout=subprocess.PIPE)]
for p in procs: p.stdout.readline()

results = []
def ok(name): results.append(name); print('ok -', name, flush=True)
def check(cond, msg):
    if not cond: raise AssertionError(msg)

SEED_MD = """## Ringkasan penjualan

Total **Rp 1,2 juta** dari 4 produk. Berikut rinciannya:

| Produk | Jumlah | Catatan |
|---|--:|---|
| Kopi | 52 | terlaris |
| Teh | 31 | stabil |
| Roti | 18 | turun `-12%` |

- Temuan pertama
  - Sub-poin dengan [tautan](https://example.com)
- Temuan kedua

```python
import pandas as pd
df = pd.read_csv("data.csv")
print(df.groupby("produk")["jumlah"].sum())
```

> Catatan: statistik dihitung dari seluruh baris."""
SEED = {'id': 'seed1', 'title': 'Analisis penjualan Q3', 'created': 1, 'updated': 9e12, 'provider': 'anthropic', 'model': 'claude-sonnet-5-5',
        'messages': [{'id': 'u1', 'role': 'user', 'text': 'Tolong analisis data ini', 'ctx': '', 'files': [{'kind': 'data', 'name': 'penjualan.csv', 'meta': '1.234 baris × 8 kolom'}, {'kind': 'video', 'name': 'demo.mp4', 'meta': '0:42, 8 frame'}]},
                     {'id': 'a1', 'role': 'assistant', 'text': SEED_MD, 'model': 'Claude Sonnet 5.5'}]}

def login(page, code='sandi123'):
    page.wait_for_selector('#loginDlg[open]')
    page.fill('#loginCode', code); page.click('#loginForm button[type=submit]')

def ask(page, text, key='Enter', timeout=30000):
    n = page.locator('.msg.ai').count()
    page.fill('#input', text)
    if key == 'Enter': page.press('#input', 'Enter')
    else: page.click('#sendBtn')
    page.wait_for_function(f"document.querySelectorAll('.msg.ai').length=={n+1} && document.getElementById('sendBtn').getAttribute('aria-label')==='Kirim'", timeout=timeout)
    return page.locator('.msg.ai').last.locator('.md').inner_text()

def wait_attached(page, timeout=60000):
    page.wait_for_function("document.querySelectorAll('#tray .fchip').length>0 && !document.querySelector('#tray .spin')", timeout=timeout)

try:
    with sync_playwright() as pw:
        br = pw.chromium.launch()
        errors = []
        def attach_logging(page):
            page.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
            page.on('console', lambda m: errors.append('console: ' + m.text) if m.type == 'error' and 'ERR_' not in m.text and 'Failed to load resource' not in m.text else None)
            page.route('https://fonts.googleapis.com/**', lambda r: r.abort())
            page.route('https://fonts.gstatic.com/**', lambda r: r.abort())
            page.route('https://cdnjs.cloudflare.com/**', lambda r: r.abort())

        ctx = br.new_context(viewport={'width': 1280, 'height': 820}, accept_downloads=True, bypass_csp=True)
        page = ctx.new_page(); attach_logging(page)
        page.goto(URL)

        # --- login ---
        page.wait_for_selector('#loginDlg[open]')
        page.screenshot(path=SH + '/01-login.png')
        login(page, 'salah'); page.wait_for_function("document.getElementById('loginErr').textContent.length>0")
        check('salah' in page.inner_text('#loginErr').lower(), 'pesan salah kode')
        ok('login: kode salah menampilkan error')
        login(page); page.wait_for_selector('#loginDlg:not([open])', state='attached')
        page.wait_for_function("document.querySelectorAll('#modelSelect option').length>=10")
        ok('login: kode benar menutup dialog dan memuat model')
        check(page.locator('#logoutBtn').is_visible(), 'tombol keluar')

        opts = page.eval_on_selector_all('#modelSelect optgroup', "gs=>gs.map(g=>g.label+':'+g.querySelectorAll('option').length)")
        check(opts == ['Claude:3', 'ChatGPT:4', 'Gemini:4'], str(opts))
        ok('pemilih model: 3 penyedia (Claude 3, ChatGPT 4, Gemini 4 model)')
        page.screenshot(path=SH + '/02-welcome-desktop.png')

        # --- chat dasar (Enter), streaming, XSS ---
        out = ask(page, 'halo mr')
        check(out.startswith('ANTHROPIC|claude-sonnet-5-5|imgs=0') and 'last=halo mr' in out, out)
        ok('chat Claude: terkirim lewat Enter dan balasan streaming tampil')
        check(page.locator('.msg.user').count() == 1 and page.locator('#chatList .chat-item').count() == 1, 'riwayat')
        sysl = int(out.split('sys=')[1].split('|')[0]); check(sysl > 300, 'system prompt terkirim')
        out = ask(page, '<img src=x onerror="window.__x=1"> **b**')
        check(page.evaluate('window.__x') is None and page.locator('.md img').count() == 0 and page.locator('.msg.user .bubble img').count() == 0, 'XSS')
        check('<img src=x' in page.locator('.msg.user').last.inner_text(), 'teks user tampil apa adanya')
        ok('keamanan: HTML dari pengguna dan model tidak dieksekusi (tak ada <img> / onerror)')

        # --- ganti model di tengah obrolan ---
        page.select_option('#modelSelect', 'openai|gpt-6.2-sol')
        out = ask(page, 'pakai chatgpt', key='click')
        check(out.startswith('OPENAI|gpt-6.2-sol|imgs=0'), out)
        ok('ganti model ke ChatGPT di tengah obrolan')
        page.select_option('#modelSelect', 'gemini|gemini-3.7-flash')
        n = page.locator('.msg.ai').count(); page.fill('#input', 'pakai gemini'); page.click('#sendBtn')
        page.wait_for_selector('.err'); err = page.inner_text('.err')
        check('ditolak' in err, err)
        check(page.locator('.msg.ai').last.locator('button', has_text='Coba lagi').count() == 1, 'tombol coba lagi')
        ok('error API key ditampilkan jelas di UI + tombol "Coba lagi"')
        page.screenshot(path=SH + '/03-error.png')
        # regenerate di model yang valid
        page.select_option('#modelSelect', 'anthropic|claude-haiku-5-5')
        page.locator('.msg.ai').last.locator('button', has_text='Coba lagi').click()
        page.wait_for_function("document.getElementById('sendBtn').getAttribute('aria-label')==='Kirim' && !document.querySelector('.err')")
        txt = page.locator('.msg.ai').last.locator('.md').inner_text()
        check('ANTHROPIC|claude-sonnet-5-5' in txt or 'ANTHROPIC|claude-haiku-5-5' in txt, txt)
        ok('"Coba lagi" mengulang permintaan dan error hilang')

        # --- skill ---
        page.click('#openSkills'); page.wait_for_selector('#skillsDlg[open]')
        page.click('#skillNew'); page.wait_for_selector('#skillEditDlg[open]')
        page.select_option('#skillTpl', 'analis-data'); page.click('#skillSave')
        page.wait_for_selector('#skillEditDlg:not([open])', state='attached')
        check(page.locator('#skillList .skill-item').count() == 1 and page.locator('.sk.on').count() == 1, 'skill dibuat')
        ok('skill: buat dari template, tersimpan dan aktif')
        page.click('#skillNew'); page.fill('#skillRaw', 'tanpa frontmatter'); page.click('#skillSave')
        check('frontmatter' in page.inner_text('#skillErr'), 'validasi'); page.click('#skillEditDlg [data-close]')
        ok('skill: SKILL.md tanpa frontmatter ditolak dengan pesan jelas')
        page.set_input_files('#skillFile', [A + '/penulis-formal.md', A + '/bad-skill.md'])
        page.wait_for_function("document.querySelectorAll('#skillList .skill-item').length==2")
        check('frontmatter' in page.inner_text('#toast') or 'bad-skill' in page.inner_text('#toast'), page.inner_text('#toast'))
        ok('skill: unggah SKILL.md (valid masuk, tidak valid ditolak)')
        page.screenshot(path=SH + '/04-skills.png')
        page.keyboard.press('Escape'); page.wait_for_selector('#skillsDlg:not([open])', state='attached')
        out = ask(page, 'uji skill')
        check(out.split('skills=')[1] == 'analis-data,penulis-formal' or out.split('skills=')[1].startswith('analis-data,penulis-formal'), out)
        ok('skill aktif benar-benar masuk ke system prompt yang diterima model')
        page.locator('.sk', has_text='penulis-formal').click()
        out = ask(page, 'uji skill 2')
        check(out.split('skills=')[1] == 'analis-data', out)
        ok('mematikan skill lewat chip menghapusnya dari system prompt')
        page.click('#openSkills'); page.locator('.skill-item .acts button[aria-label^="Unduh"]').first.click() if False else None
        with page.expect_download() as dl: page.locator('.skill-item .acts button[aria-label^="Unduh"]').first.click()
        check(dl.value.suggested_filename.endswith('-SKILL.md'), dl.value.suggested_filename)
        ok('skill: ekspor/unduh SKILL.md')
        page.keyboard.press('Escape')

        # --- lampiran: CSV ---
        page.set_input_files('#fileInput', A + '/data.csv'); wait_attached(page)
        chip = page.inner_text('#tray .fchip'); check('200 baris × 4 kolom' in chip, chip)
        out = ask(page, 'analisis')
        check('profil=true' in out and 'len=' in out, out)
        ok('lampiran CSV: 200 baris × 4 kolom, profil statistik terkirim ke model')
        check(page.locator('.msg.user').last.locator('.fchip').count() == 1, 'chip di bubble')

        # --- lampiran: gambar ---
        page.set_input_files('#fileInput', A + '/foto.png'); wait_attached(page)
        out = ask(page, 'lihat gambar ini')
        check('imgs=1' in out, out); ok('lampiran gambar: dikecilkan dan dikirim sebagai image (imgs=1)')

        # --- lampiran: video ---
        page.set_input_files('#fileInput', A + '/klip.webm'); wait_attached(page)
        chip = page.inner_text('#tray .fchip'); check('6 frame' in chip, chip)
        out = ask(page, 'jelaskan videonya')
        check('imgs=6' in out and 'video=true' in out, out)
        ok('lampiran video: 6 frame diekstrak dari video sungguhan (WebM 6 detik) dan dikirim')
        page.screenshot(path=SH + '/05-chat-attachments.png')

        # --- format tidak didukung & Excel tanpa internet ---
        page.set_input_files('#fileInput', A + '/dok.pdf')
        page.wait_for_function("document.getElementById('toast').textContent.includes('belum didukung')")
        ok('format tidak didukung (PDF) memberi pesan jelas')

        # --- persistensi ---
        page.reload()
        page.wait_for_function("document.querySelectorAll('#modelSelect option').length>=10")
        check(page.locator('#chatList .chat-item').count() == 1 and page.locator('.sk').count() >= 2, 'riwayat & skill tersimpan')
        page.locator('#chatList .open').first.click()
        check(page.locator('.msg.user').count() >= 6, 'pesan dipulihkan')
        ok('persistensi: obrolan & skill bertahan setelah reload (disimpan di browser)')
        out = ask(page, 'lanjut setelah reload')
        check(out.startswith('ANTHROPIC'), out); ok('melanjutkan obrolan lama setelah reload')

        # --- tombol hapus & obrolan baru ---
        page.click('#newChat'); check(page.locator('#welcome').is_visible(), 'welcome')
        ok('obrolan baru menampilkan layar awal')

        # --- tema gelap + tampilan seed (markdown) ---
        page.click('#openSettings'); page.check('input[name=theme][value=dark]'); page.keyboard.press('Escape')
        check(page.evaluate("document.documentElement.dataset.theme") == 'dark', 'tema'); ok('tema gelap dapat dipilih')
        page.screenshot(path=SH + '/06-welcome-dark.png')

        # --- konteks bersih dengan seed untuk tangkapan markdown: terang/gelap/mobile ---
        def seeded(viewport, theme, name):
            c = br.new_context(viewport=viewport, color_scheme='dark' if theme == 'dark' else 'light', bypass_csp=True)
            c.add_init_script("localStorage.setItem('mr3.chats', %s); localStorage.setItem('mr3.skills', %s);" % (
                json.dumps(json.dumps([SEED])), json.dumps(json.dumps([{'id': 's1', 'name': 'analis-data', 'description': 'd', 'body': 'b', 'raw': 'r', 'enabled': True}, {'id': 's2', 'name': 'penulis-formal', 'description': 'd', 'body': 'b', 'raw': 'r', 'enabled': False}]))))
            p = c.new_page(); attach_logging(p); p.goto(URL); login(p)
            p.wait_for_selector('#loginDlg:not([open])', state='attached'); p.wait_for_function("document.querySelectorAll('#modelSelect option').length>=10")
            p.locator('#chatList .open').first.click() if viewport['width'] > 820 else None
            if viewport['width'] <= 820:
                p.click('#menuBtn'); p.wait_for_timeout(300)
                box = p.locator('#side').bounding_box(); check(box['x'] >= -1, 'sidebar terbuka di mobile')
                p.screenshot(path=SH + f'/{name}-menu.png')
                p.locator('#chatList .open').first.click(); p.wait_for_timeout(300)
                check(p.locator('#side').bounding_box()['x'] < 0, 'sidebar menutup setelah memilih obrolan')
            p.wait_for_selector('.msg.ai table')
            return p, c
        p, c = seeded({'width': 1280, 'height': 820}, 'light', '07-md-light')
        check(p.locator('.msg.ai .tbl table').count() == 1 and p.locator('.msg.ai .code').count() == 1 and p.locator('.msg.ai blockquote').count() == 1 and p.locator('.msg.ai a[target=_blank]').count() == 1, 'markdown elemen')
        check(p.locator('.msg.user .fchip').count() == 2, 'chip lampiran di riwayat')
        p.screenshot(path=SH + '/07-md-light.png'); ok('markdown: tabel, kode, daftar bersarang, kutipan, tautan, chip lampiran terender')
        p.locator('.code .copy').click(); p.wait_for_timeout(150); c.close()
        p, c = seeded({'width': 1280, 'height': 820}, 'dark', '08-md-dark'); p.screenshot(path=SH + '/08-md-dark.png'); c.close()
        p, c = seeded({'width': 390, 'height': 844}, 'light', '09-mobile')
        check(p.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'), 'tidak ada scroll horizontal')
        p.screenshot(path=SH + '/09-mobile-chat.png'); ok('mobile 390px: sidebar geser, tidak ada scroll horizontal')
        c.close()

        # --- smoke test dengan CSP ASLI (tanpa bypass): alur nyata tidak boleh melanggar CSP ---
        c = br.new_context(viewport={'width': 1280, 'height': 820})
        sp = c.new_page(); serrs = []
        sp.on('pageerror', lambda e: serrs.append('pageerror: ' + str(e)))
        sp.on('console', lambda m: serrs.append(m.text) if m.type == 'error' and 'ERR_' not in m.text and 'Failed to load resource' not in m.text else None)
        for host in ('https://fonts.googleapis.com/**', 'https://fonts.gstatic.com/**', 'https://cdnjs.cloudflare.com/**'): sp.route(host, lambda r: r.abort())
        sp.goto(URL); login(sp); sp.wait_for_selector('#loginDlg:not([open])', state='attached')
        sp.fill('#input', 'tes csp'); sp.click('#sendBtn')
        sp.wait_for_selector('.msg.ai .md:has-text("last=tes csp")')
        sp.click('#openSkills'); sp.click('#skillNew'); sp.select_option('#skillTpl', 'tutor-coding'); sp.click('#skillSave')
        sp.wait_for_selector('.sk.on'); sp.keyboard.press('Escape')
        for f, sel in (('data.csv', '.mt:has-text("baris")'), ('foto.png', '.mt:has-text("×")'), ('klip.webm', '.mt:has-text("6 frame")')):
            sp.set_input_files('#fileInput', A + '/' + f); sp.wait_for_selector('#tray .fchip ' + sel, timeout=60000)
            sp.fill('#input', 'x'); sp.click('#sendBtn'); sp.wait_for_selector('#sendBtn[aria-label="Kirim"]')
        sp.wait_for_selector('.msg.ai .md:has-text("imgs=6")')
        check(not serrs, 'pelanggaran CSP / galat: ' + '\n'.join(serrs))
        c.close(); ok('CSP asli aktif: chat, skill, CSV, gambar, video (blob URL, canvas) berjalan tanpa pelanggaran CSP')

        # --- logout ---
        page.click('#logoutBtn'); page.wait_for_selector('#loginDlg[open]'); ok('keluar mengembalikan ke layar login')

        bad = [e for e in errors if 'fonts' not in e]
        check(not bad, 'galat konsol/halaman: ' + '\n'.join(bad))
        ok('tidak ada galat JavaScript / pelanggaran CSP di konsol selama seluruh tes')
        br.close()
    print(f'\n{len(results)} tes e2e lulus')
except Exception as e:
    import traceback; traceback.print_exc(); print('GAGAL:', e); sys.exit(1)
finally:
    for p in procs: p.kill()
