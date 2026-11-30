'use strict';
const assert = require('assert');
const L = require('../public/lib.js');
let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok -', name); };

t('md: escape HTML / XSS', () => {
  const h = L.md('<script>alert(1)</script> **tebal** `<b>`');
  assert(!h.includes('<script>'));
  assert(h.includes('&lt;script&gt;'));
  assert(h.includes('<strong>tebal</strong>'));
  assert(h.includes('<code>&lt;b&gt;</code>'));
});
t('md: link javascript: tidak jadi anchor, https jadi anchor', () => {
  assert(!L.md('[x](javascript:alert(1))').includes('<a '));
  assert(L.md('[x](https://example.com/a?b=1&c=2)').includes('<a href="https://example.com/a?b=1&amp;c=2"'));
});
t('md: atribut tidak bisa disisipi tanda kutip', () => {
  const h = L.md('[x](https://a.com/"onmouseover="alert(1))');
  const tag = h.match(/<a ([^>]*)>/)[1];
  const attrNames = tag.replace(/"[^"]*"/g, '').trim().split(/\s+/).map(x => x.replace('=', ''));
  assert.deepStrictEqual(attrNames, ['href', 'target', 'rel']);
});
t('md: blok kode + kode belum tertutup (streaming)', () => {
  assert(L.md('```js\nlet a=1<2;\n```').includes('let a=1&lt;2;'));
  assert(L.md('```py\nprint(1)').includes('print(1)'));
});
t('md: tabel, daftar bersarang, heading, kutipan', () => {
  assert(L.md('| a | b |\n|---|--:|\n| 1 | 2 |').includes('<table>'));
  const l = L.md('- a\n  - b\n- c');
  assert.strictEqual((l.match(/<ul>/g) || []).length, 2);
  assert(L.md('# Judul').includes('<h2>Judul</h2>'));
  assert(L.md('> kutip').includes('<blockquote>'));
  assert(L.md('1. satu\n2. dua').includes('<ol>'));
});
t('parseSkill: valid, folded description, error', () => {
  const ok = L.parseSkill('---\nname: x\ndescription: >\n  baris satu\n  baris dua\n---\n\nIsi');
  assert.strictEqual(ok.name, 'x'); assert.strictEqual(ok.description, 'baris satu baris dua'); assert.strictEqual(ok.body, 'Isi');
  assert(L.parseSkill('tanpa frontmatter').error);
  assert(L.parseSkill('---\nname: x\n---\nisi').error.includes('description'));
  assert(L.parseSkill('---\ndescription: d\n---\nisi').error.includes('name'));
  assert(L.parseSkill('---\nname: x\ndescription: d\n---\n').error);
  assert.strictEqual(L.parseSkill('---\r\nname: "q"\r\ndescription: \'d\'\r\n---\r\nB').name, 'q');
});
t('CSV: kutip, koma di dalam sel, delimiter ; dan tab', () => {
  assert.deepStrictEqual(L.parseCSV('a,b\n"x,1","he said ""hi"""\n'), [['a', 'b'], ['x,1', 'he said "hi"']]);
  assert.deepStrictEqual(L.parseCSV('a;b\n1;2'), [['a', 'b'], ['1', '2']]);
  assert.deepStrictEqual(L.parseCSV('a\tb\r\n1\t2'), [['a', 'b'], ['1', '2']]);
});
t('profil: statistik angka benar', () => {
  const tb = L.normalizeTable(L.parseCSV('nama,nilai,kota\nA,10,X\nB,20,Y\nC,30,X\nD,,X\n'));
  const p = L.profileTable(tb);
  assert.strictEqual(p[1].type, 'angka'); assert.strictEqual(p[1].missing, 1);
  assert(p[1].summary.includes('min 10') && p[1].summary.includes('maks 30') && p[1].summary.includes('rata-rata 20') && p[1].summary.includes('median 20') && p[1].summary.includes('jumlah 60'));
  assert.strictEqual(p[2].type, 'teks'); assert(p[2].summary.includes('X (3)'));
});
t('profil: tanggal ISO & format angka', () => {
  const tb = L.normalizeTable(L.parseCSV('tgl,harga\n2026-01-05,"1,200.50"\n2026-03-01,"2.000,25"\n'));
  const p = L.profileTable(tb);
  assert.strictEqual(p[0].type, 'tanggal'); assert(p[0].summary.includes('2026-01-05'));
  assert.strictEqual(p[1].type, 'angka');
});
t('tableContext: besar tetap <= ~31k karakter dan memuat profil', () => {
  let csv = 'id,v,teks\n';
  for (let i = 0; i < 20000; i++) csv += `${i},${i * 1.5},kata-${i % 7}-${'x'.repeat(40)}\n`;
  const ctx = L.tableContext('besar.csv', L.normalizeTable(L.parseCSV(csv)));
  assert(ctx.length < 31500, 'panjang ' + ctx.length);
  assert(ctx.includes('20.000 baris × 3 kolom'));
  assert(ctx.includes('| 20000 |'));
});
t('jsonToTable: array objek & objek berisi array', () => {
  assert.deepStrictEqual(L.jsonToTable([{ a: 1, b: 2 }, { a: 3, c: 4 }]).headers, ['a', 'b', 'c']);
  assert.strictEqual(L.jsonToTable({ data: [{ x: 1 }] }).rows.length, 1);
  assert.strictEqual(L.jsonToTable({ x: 1 }), null);
});
t('header kosong/duplikat dinormalkan', () => {
  assert.deepStrictEqual(L.normalizeTable([['a', 'a', ''], [1, 2, 3]]).headers, ['a', 'a_2', 'kolom_3']);
});
console.log(`\n${n} tes lib lulus`);
