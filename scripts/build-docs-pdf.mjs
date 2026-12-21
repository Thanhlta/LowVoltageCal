/**
 * Gộp docs/phuong-phap-tinh/*.md thành 1 file PDF (bìa, mục lục, số trang, liên kết nội bộ).
 * Chạy: node scripts/build-docs-pdf.mjs
 *       node scripts/build-docs-pdf.mjs --guide   → Hướng dẫn sử dụng (docs/huong-dan-su-dung, có ảnh)
 *       thêm --word → xuất thêm file Word (.docx) cùng tên, dựng bằng Microsoft Word (cần cài Word)
 * Ảnh: dòng `![Chú thích](img/x.png)` hoặc `![Chú thích](img/x.png){60%}` (độ rộng), tự đánh số "Hình n".
 * Bảng chú thích: bảng có cột đầu tiêu đề "#" → số hiện trong vòng tròn đỏ như trên ảnh.
 * Cần Microsoft Edge hoặc Google Chrome (in PDF qua chế độ headless + DevTools Protocol).
 */
import fs from 'fs';
import path from 'path';
import os from 'os';
import { spawn, spawnSync, execSync } from 'child_process';
import { pathToFileURL } from 'url';

const ROOT = process.cwd();
const GUIDE = process.argv.includes('--guide');
const DOC = GUIDE
  ? {
      dir: 'huong-dan-su-dung',
      out: 'LowVoltageCal_Huong-dan-su-dung.pdf',
      title: 'HƯỚNG DẪN SỬ DỤNG PHẦN MỀM',
      short: 'Hướng dẫn sử dụng',
      purpose: 'Hướng dẫn thao tác cho kỹ sư thiết kế điện',
    }
  : {
      dir: 'phuong-phap-tinh',
      out: 'LowVoltageCal_Phuong-phap-tinh-va-tieu-chuan.pdf',
      title: 'PHƯƠNG PHÁP TÍNH VÀ TIÊU CHUẨN ÁP DỤNG',
      short: 'Phương pháp tính và tiêu chuẩn áp dụng',
      purpose: 'Tài liệu kiểm chứng phương pháp tính với các bên liên quan',
    };
const DIR = path.join(ROOT, 'docs', DOC.dir);
// --out <file>: ghi ra file khác (vd khi file PDF đang mở)
const outArg = process.argv.indexOf('--out');
const OUT = outArg > 0 ? path.resolve(process.argv[outArg + 1]) : path.join(DIR, DOC.out);
let figNo = 0;
const WORD = process.argv.includes('--word');
/** Kích thước PNG (đọc header) để đặt width/height ảnh trong Word */
const pngSize = (file) => {
  const b = fs.readFileSync(file);
  return b.toString('ascii', 1, 4) === 'PNG' ? [b.readUInt32BE(16), b.readUInt32BE(20)] : null;
};
const WORD_W = 640; // bề rộng vùng in A4 (px @96dpi)
const FILES = fs.readdirSync(DIR).filter((f) => /^\d\d-.*\.md$/.test(f)).sort();
const ORDER = ['README.md', ...FILES];

let commit = '';
try {
  commit = execSync('git rev-parse --short HEAD', { cwd: ROOT }).toString().trim();
  if (execSync('git status --porcelain src', { cwd: ROOT }).toString().trim()) commit += ' + thay đổi chưa commit';
} catch {
  commit = 'không xác định';
}

const slug = (f) => f.replace(/\.md$/, '').toLowerCase();
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function inline(text, file) {
  const keep = [];
  const hold = (html) => `\u0000${keep.push(html) - 1}\u0000`;
  // giữ neo <a id="..."></a>
  text = text.replace(/<a id="([^"]+)"><\/a>/g, (_, id) => hold(`<a id="${slug(file)}--${id}"></a>`));
  text = text.replace(/`([^`]+)`/g, (_, c) => hold(`<code>${esc(c)}</code>`));
  text = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, href) => {
    let target = href;
    const m = href.match(/^([\w.-]+\.md)(?:#(.+))?$/);
    if (m) target = m[2] ? `#${slug(m[1])}--${m[2]}` : `#${slug(m[1])}`;
    else if (href.startsWith('#')) target = `#${slug(file)}--${href.slice(1)}`;
    return hold(`<a href="${target}">${inline(label, file)}</a>`);
  });
  text = esc(text);
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  return text.replace(/\u0000(\d+)\u0000/g, (_, i) => keep[+i]);
}

function mdToHtml(md, file) {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const out = [];
  const lists = []; // {type, indent}
  let para = [];
  const flushPara = () => {
    if (para.length) out.push(`<p>${inline(para.join(' '), file)}</p>`);
    para = [];
  };
  const closeLists = (toIndent = -1) => {
    while (lists.length && lists[lists.length - 1].indent > toIndent) out.push(`</li></${lists.pop().type}>`);
  };
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = raw.trim();
    const indent = raw.length - raw.trimStart().length;
    if (line.startsWith('```')) {
      flushPara();
      closeLists();
      const buf = [];
      for (i++; i < lines.length && !lines[i].trim().startsWith('```'); i++) buf.push(lines[i]);
      out.push(`<pre>${esc(buf.join('\n'))}</pre>`);
      continue;
    }
    if (!line) {
      flushPara();
      continue;
    }
    const img = line.match(/^!\[([^\]]*)\]\(([^)]+)\)(?:\{([^}]+)\})?$/);
    if (img) {
      flushPara();
      closeLists();
      const src = pathToFileURL(path.join(DIR, img[2])).href;
      const capText = img[1] ? `<b>Hình ${++figNo}.</b> ${inline(img[1], file)}` : '';
      if (WORD) {
        const sz = pngSize(path.join(DIR, img[2]));
        const w = Math.round((WORD_W * parseFloat(img[3] || '100')) / 100);
        const hgt = sz ? Math.round((w * sz[1]) / sz[0]) : '';
        out.push(`<p class="fig" align="center"><img src="${src}" width="${w}" height="${hgt}"></p>` + (capText ? `<p class="cap" align="center">${capText}</p>` : ''));
      } else {
        out.push(`<figure><img src="${src}" style="width:${img[3] || '100%'}">${capText ? `<figcaption>${capText}</figcaption>` : ''}</figure>`);
      }
      continue;
    }
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      flushPara();
      closeLists();
      const lvl = h[1].length;
      const id = lvl === 1 ? ` id="${slug(file)}"` : '';
      out.push(`<h${lvl}${id}>${inline(h[2], file)}</h${lvl}>`);
      continue;
    }
    if (line.startsWith('|')) {
      flushPara();
      closeLists();
      const rows = [];
      for (; i < lines.length && lines[i].trim().startsWith('|'); i++) rows.push(lines[i].trim());
      i--;
      const cells = (r) => r.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const head = cells(rows[0]);
      const body = rows.slice(2).map(cells);
      out.push(
        (head[0] === '#' ? '<table class="legend">' : '<table>') + '<thead><tr>' + head.map((c) => `<th>${inline(c, file)}</th>`).join('') + '</tr></thead><tbody>' +
          body.map((r) => '<tr>' + r.map((c, j) => `<td>${j === 0 && head[0] === '#' ? `${WORD ? `<b><font color="#C81E1E">${esc(c)}</font></b>` : `<span class="num">${esc(c)}</span>`}` : inline(c, file)}</td>`).join('') + '</tr>').join('') +
          '</tbody></table>'
      );
      continue;
    }
    if (line.startsWith('>')) {
      flushPara();
      closeLists();
      out.push(`<blockquote>${inline(line.replace(/^>\s?/, ''), file)}</blockquote>`);
      continue;
    }
    const li = raw.match(/^(\s*)(-|\d+\.)\s+(.*)$/);
    if (li) {
      flushPara();
      const type = li[2] === '-' ? 'ul' : 'ol';
      const top = lists[lists.length - 1];
      if (!top || indent > top.indent) {
        const start = type === 'ol' ? ` start="${parseInt(li[2], 10)}"` : '';
        out.push(`<${type}${start}><li>`);
        lists.push({ type, indent });
      } else {
        closeLists(indent);
        const cur = lists[lists.length - 1];
        if (cur && cur.indent === indent && cur.type === type) out.push('</li><li>');
        else {
          if (cur && cur.indent === indent) out.push(`</li></${lists.pop().type}>`);
          const start = type === 'ol' ? ` start="${parseInt(li[2], 10)}"` : '';
          out.push(`<${type}${start}><li>`);
          lists.push({ type, indent });
        }
      }
      out.push(inline(li[3], file));
      continue;
    }
    if (lists.length && indent > 0) {
      out.push(' ' + inline(line, file));
      continue;
    }
    closeLists();
    para.push(line);
  }
  flushPara();
  closeLists();
  return out.join('\n');
}

const titles = ORDER.map((f) => {
  const m = fs.readFileSync(path.join(DIR, f), 'utf8').match(/^#\s+(.*)$/m);
  return { f, title: m ? m[1] : f };
});
const today = new Date().toLocaleDateString('vi-VN');

const cover = `
<section class="cover">
  ${WORD ? '<p align="center">' : ''}<img class="logo" src="${pathToFileURL(path.join(ROOT, 'docs', 'huong-dan-su-dung', 'img', 'tpl-logo.png')).href}"${WORD ? ' width="360" height="143"></p>' : '>'}
  <div class="company" align="center">CÔNG TY CỔ PHẦN KỸ THUẬT TÂN PHÁT LONG</div>
  ${WORD ? `<p class="doc-title" align="center">${DOC.title}</p>` : `<h1 class="doc-title">${DOC.title}</h1>`}
  <div class="doc-sub" align="center">Phần mềm LowVoltageCal — tính toán hệ thống điện hạ thế 22/0,4 kV</div>
  ${WORD ? '<p>&nbsp;</p><table class="metaw" align="center" width="70%" style="width:70%;border-collapse:collapse;font-size:10pt">' : '<table class="meta">'}
    <tr><td>Ngày phát hành</td><td>${today}</td></tr>
    <tr><td>Phiên bản phần mềm</td><td>${esc(commit)}</td></tr>
    <tr><td>Mục đích</td><td>${DOC.purpose}</td></tr>
  </table>
  ${WORD ? '<br clear="all" style="page-break-before:always"><p class="toc-title">Mục lục</p><p>[[TOC]]</p>' : `<div class="toc"><h2>Mục lục</h2>${GUIDE ? '<ul class="toc-list" style="list-style:none;padding-left:18px">' : '<ol class="toc-list">'}${titles
    .map((t) => `<li><a href="#${slug(t.f)}">${esc(GUIDE ? t.title : t.title.replace(/^\d+\.\s*/, ''))}</a></li>`)
    .join('')}${GUIDE ? '</ul>' : '</ol>'}</div>`}
</section>`;

const sections = ORDER.map((f) =>
  WORD
    ? `<br clear="all" style="page-break-before:always">${mdToHtml(fs.readFileSync(path.join(DIR, f), 'utf8'), f)}`
    : `<section class="chapter">${mdToHtml(fs.readFileSync(path.join(DIR, f), 'utf8'), f)}</section>`
);

const html = `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><title>LowVoltageCal — ${DOC.short}</title>
<style>
  @page { size: A4; margin: 18mm 15mm 18mm 15mm; }
  body { font-family: "Segoe UI", Arial, sans-serif; font-size: 10pt; line-height: 1.45; color: #111; }
  h1 { font-size: 17pt; color: #b91c1c; border-bottom: 2px solid #b91c1c; padding-bottom: 4px; margin: 0 0 10px; }
  h2 { font-size: 13pt; color: #991b1b; margin: 16px 0 6px; break-after: avoid; }
  h3 { font-size: 11pt; color: #374151; margin: 12px 0 4px; break-after: avoid; }
  table { border-collapse: collapse; width: 100%; margin: 6px 0 10px; font-size: 9pt; break-inside: auto; }
  tr { break-inside: avoid; }
  th, td { border: 1px solid #c4c9cf; padding: 3px 5px; vertical-align: top; text-align: left; }
  th { background: #eceef1; color: #1f2937; border-top: 2px solid #b91c1c; }
  pre { background: #f4f6f8; border: 1px solid #d5dbe1; padding: 6px 8px; font-family: Consolas, "Courier New", monospace;
        font-size: 8.6pt; white-space: pre-wrap; break-inside: avoid; }
  code { font-family: Consolas, "Courier New", monospace; font-size: 8.8pt; background: #f1f3f5; padding: 0 2px; }
  blockquote { border-left: 3px solid #b91c1c; background: #f6f6f7; margin: 8px 0; padding: 4px 10px; }
  a { color: #b91c1c; text-decoration: none; }
  ul, ol { margin: 4px 0 8px 0; padding-left: 20px; }
  li { margin: 2px 0; }
  .chapter { break-before: page; }
  .cover { text-align: center; padding-top: 40mm; }
  .company { font-weight: 700; letter-spacing: .5px; color: #b91c1c; }
  .doc-title { border: none; font-size: 22pt; margin-top: 30mm; padding-bottom: 8px; border-bottom: 3px solid #b91c1c; display: inline-block; }
  .cover .logo { width: 95mm; margin-bottom: 6mm; }
  .doc-sub { font-size: 12pt; margin-bottom: 20mm; }
  .meta { width: 70%; margin: 0 auto 15mm; font-size: 10pt; }
  .meta td:first-child { width: 35%; font-weight: 600; background: #f3f4f6; }
  .toc { text-align: left; width: 70%; margin: 0 auto; break-before: page; padding-top: 10mm; }
  .toc h2 { font-size: 16pt; }
  p.doc-title { font-size: 22pt; font-weight: 700; color: #b91c1c; margin-top: 30mm; }
  p.toc-title { font-size: 16pt; font-weight: 700; color: #b91c1c; }
  p.cap { font-size: 9pt; color: #374151; font-style: italic; margin-top: 2px; }
  .toc-list li { margin: 3px 0; }
  figure { margin: 8px 0 12px; text-align: center; break-inside: avoid; }
  figure img { max-width: 100%; border: 1px solid #c8d0d8; border-radius: 3px; }
  figcaption { font-size: 9pt; color: #374151; margin-top: 4px; font-style: italic; }
  table.legend { break-inside: avoid; }
  table.legend td:first-child, table.legend th:first-child { width: 26px; text-align: center; }
  .num { display: inline-block; width: 18px; height: 18px; line-height: 18px; border-radius: 50%; background: #c81e1e; color: #fff; font-weight: 700; font-size: 8.5pt; text-align: center; }
  table.legend td:nth-child(2) { width: 28%; font-weight: 700; color: #1f2937; }
  table.legend td:nth-child(2) strong, table.legend td:nth-child(2) b { font-weight: inherit; }
  table.legend td:nth-child(3) strong { font-weight: 700; color: #111827; }
  .tip { border-left: 3px solid #6b7280; background: #f6f6f7; }
</style></head><body>${cover}${sections.join('\n')}</body></html>`;

const tmpHtml = path.join(os.tmpdir(), 'lvc-docs-' + Date.now() + '.html');
fs.writeFileSync(tmpHtml, html, 'utf8');

if (WORD) {
  // Word mở HTML → nhúng ảnh, chèn mục lục tự động, đặt khổ A4, số trang → lưu .docx
  const docx = OUT.replace(/\.pdf$/, '.docx');
  const ps = path.join(ROOT, 'scripts', 'guide', 'html-to-docx.ps1');
  const r = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps, tmpHtml, docx, `LowVoltageCal — ${DOC.short}`], { encoding: 'utf8' });
  fs.rmSync(tmpHtml, { force: true });
  if (r.status !== 0) throw new Error('Word lỗi: ' + (r.stderr || r.stdout));
  console.log('Đã ghi', docx, (fs.statSync(docx).size / 1024).toFixed(0) + ' KB');
  process.exit(0);
}

const browsers = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
];
const exe = browsers.find((b) => fs.existsSync(b));
if (!exe) throw new Error('Không tìm thấy Edge/Chrome để in PDF');
const port = 9300 + Math.floor(Math.random() * 400);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'lvc-pdf-profile-'));
const proc = spawn(exe, ['--headless=new', '--disable-gpu', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let wsUrl;
for (let t = 0; t < 50 && !wsUrl; t++) {
  await sleep(200);
  try {
    const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    wsUrl = list.find((x) => x.type === 'page')?.webSocketDebuggerUrl;
  } catch {}
}
if (!wsUrl) throw new Error('Không kết nối được trình duyệt headless');

const ws = new WebSocket(wsUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const pending = new Map();
const events = [];
ws.addEventListener('message', (e) => {
  const msg = JSON.parse(e.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  } else if (msg.method) events.push(msg.method);
});
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const n = ++id;
    pending.set(n, (m) => (m.error ? reject(new Error(m.error.message)) : resolve(m.result)));
    ws.send(JSON.stringify({ id: n, method, params }));
  });

await send('Page.enable');
await send('Page.navigate', { url: pathToFileURL(tmpHtml).href });
for (let t = 0; t < 100 && !events.includes('Page.loadEventFired'); t++) await sleep(100);
await sleep(300);
const footer = `<div style="font-family:Segoe UI,Arial;font-size:8px;color:#555;width:100%;padding:0 15mm;display:flex;justify-content:space-between">
  <span>LowVoltageCal — ${DOC.short} · ${today}</span>
  <span>Trang <span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`;
const res = await send('Page.printToPDF', {
  printBackground: true,
  preferCSSPageSize: true,
  displayHeaderFooter: true,
  headerTemplate: '<div></div>',
  footerTemplate: footer,
  generateDocumentOutline: true,
  generateTaggedPDF: true,
});
fs.writeFileSync(OUT, Buffer.from(res.data, 'base64'));
ws.close();
proc.kill();
if (process.argv.includes('--keep-html')) fs.copyFileSync(tmpHtml, OUT.replace(/\.pdf$/, '.html'));
fs.rmSync(tmpHtml, { force: true });
console.log('Đã ghi', OUT, (fs.statSync(OUT).size / 1024).toFixed(0) + ' KB');
process.exit(0);
