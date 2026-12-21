/**
 * Chụp màn hình có chú thích (khung đỏ + số thứ tự) cho tài liệu Hướng dẫn sử dụng.
 * Cần dev server đang chạy:  npm run dev  (hoặc vite --port=3001)
 * Chạy:  node scripts/guide/capture.mjs [http://localhost:3001] [tên-ảnh ...]
 * Ảnh ghi vào docs/huong-dan-su-dung/img/*.png (dự án mẫu mặc định, hồ sơ trình duyệt trắng).
 */
import path from 'path';
import { pathToFileURL } from 'url';
import { launch, sleep } from './cdp.mjs';

const args = process.argv.slice(2);
const URL = args.find((a) => a.startsWith('http')) || 'http://localhost:3001/';
const ONLY = args.filter((a) => !a.startsWith('http'));
const OUT = path.join(process.cwd(), 'docs', 'huong-dan-su-dung', 'img');
const W = 1440;
const H = 900;

/** Hàm tiện ích chạy trong trang: tìm phần tử, vẽ chú thích */
const PAGE_HELPERS = `
window.__h = {
  /** phần tử nhỏ nhất có nội dung chữ bắt đầu bằng t (exact: đúng bằng) */
  t(t, sel = '*', exact = false, nth = 0) {
    const els = [...document.querySelectorAll(sel)].filter((e) => {
      if (e.closest('#__ann')) return false;
      const s = (e.textContent || '').replace(/\\s+/g, ' ').trim();
      return exact ? s === t : s.startsWith(t);
    });
    const leaf = els.filter((e) => !els.some((o) => o !== e && e.contains(o)));
    leaf.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top || a.getBoundingClientRect().left - b.getBoundingClientRect().left);
    return leaf[nth] || null;
  },
  q(sel, nth = 0) { return document.querySelectorAll(sel)[nth] || null; },
  up(el, n = 1) { for (; el && n > 0; n--) el = el.parentElement; return el; },
  /** ô nhập kèm nhãn: đi lên tới khi chứa input/select */
  field(label, nth = 0) {
    let el = this.t(label, 'label, span, div, p', false, nth);
    for (let i = 0; el && i < 4; i++, el = el.parentElement) if (el.querySelector('input, select, textarea')) return el;
    return el;
  },
  /** khối (card/section) chứa nhãn: đi lên n cấp */
  block(label, n = 2, nth = 0) { return this.up(this.t(label, '*', false, nth), n); },
  /** thẻ (khối có viền bo góc) chứa nhãn */
  card(label, nth = 0) {
    let el = this.t(label, '*', false, nth);
    for (let i = 0; el && i < 8; i++, el = el.parentElement) {
      const c = typeof el.className === 'string' ? el.className : '';
      if (c.split(' ').includes('border') && c.includes('rounded') && el.getBoundingClientRect().width > 200) return el;
    }
    return null;
  },
  btn(t, nth = 0) { return this.t(t, 'button', false, nth); },
  click(el) { if (!el) throw new Error('không tìm thấy phần tử để bấm'); el.scrollIntoView({ block: 'center' }); el.click(); return true; },
  setVal(el, v) {
    const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  },
  ann(items, bd) {
    document.getElementById('__ann')?.remove();
    const root = document.createElement('div');
    root.id = '__ann';
    root.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647';
    document.body.appendChild(root);
    const missing = [];
    // cột số thẳng hàng bên trái: các mục ax = 'col' đặt số ngay trái mép khung ngoài cùng
    let colX = Infinity;
    for (const it of items) {
      if (it.ax !== 'col') continue;
      const es = (Array.isArray(it.el) ? it.el : [it.el]).filter(Boolean);
      for (const e of es) colX = Math.min(colX, (Array.isArray(e) ? e[0] : e.getBoundingClientRect().left) - (it.pad ?? 3) - 15);
    }
    for (const it of items) {
      const isRect = Array.isArray(it.el) && it.el.length === 4 && it.el.every((v) => typeof v === 'number');
      const els = isRect ? [it.el] : (Array.isArray(it.el) ? it.el : [it.el]).filter(Boolean);
      if (!els.length) { missing.push(it.n); continue; }
      const rs = els.map((e) => (Array.isArray(e) ? { left: e[0], top: e[1], right: e[2], bottom: e[3] } : e.getBoundingClientRect()));
      const p = it.pad ?? 3;
      let x1 = Math.min(...rs.map((r) => r.left)) - p, y1 = Math.min(...rs.map((r) => r.top)) - p;
      let x2 = Math.max(...rs.map((r) => r.right)) + p, y2 = Math.max(...rs.map((r) => r.bottom)) + p;
      const L = bd ? bd.x + 2 : 2, T = bd ? bd.y + 2 : 2, Rt = bd ? bd.x + bd.width - 2 : innerWidth - 2, B = bd ? bd.y + bd.height - 2 : innerHeight - 2;
      x1 = Math.max(L, x1); y1 = Math.max(T, y1); x2 = Math.min(Rt, x2); y2 = Math.min(B, y2);
      if (!it.nobox) {
        const box = document.createElement('div');
        box.style.cssText = 'position:absolute;z-index:1;border:2.5px solid #dc2626;border-radius:6px;box-shadow:0 0 0 1.5px rgba(255,255,255,.85)';
        Object.assign(box.style, { left: x1 + 'px', top: y1 + 'px', width: x2 - x1 + 'px', height: y2 - y1 + 'px' });
        root.appendChild(box);
      }
      const R = 13;
      const pos = it.at || 'tl';
      let bx = { tl: x1, tr: x2, bl: x1, br: x2, l: x1 - R - 2, r: x2 + R + 2, t: (x1 + x2) / 2, b: (x1 + x2) / 2, c: (x1 + x2) / 2 }[pos];
      let by = { tl: y1, tr: y1, bl: y2, br: y2, l: (y1 + y2) / 2, r: (y1 + y2) / 2, t: y1 - R - 2, b: y2 + R + 2, c: (y1 + y2) / 2 }[pos];
      if (it.ax === 'col') bx = colX;
      else if (it.ax != null) bx = it.ax;
      bx = Math.min(Rt - R, Math.max(L + R, bx + (it.dx || 0)));
      by = Math.min(B - R, Math.max(T + R, by + (it.dy || 0)));
      const b = document.createElement('div');
      b.textContent = it.n;
      b.style.cssText = 'position:absolute;z-index:2;width:26px;height:26px;margin:-13px 0 0 -13px;border-radius:50%;background:#dc2626;color:#fff;' +
        'font:700 14px/26px Segoe UI,Arial,sans-serif;text-align:center;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.45)';
      Object.assign(b.style, { left: bx + 'px', top: by + 'px' });
      root.appendChild(b);
    }
    return missing;
  },
  clear() { document.getElementById('__ann')?.remove(); },
};
true`;

const b = await launch({ width: W, height: H, scale: 2 });
const ev = (js) => b.evaluate(js);
const h = (js) => ev(`(() => { const h = window.__h; ${js} })()`);
const reset = async (height = H) => {
  await b.send('Emulation.setDeviceMetricsOverride', { width: W, height, deviceScaleFactor: 2, mobile: false });
  await b.goto(URL);
  // mỗi ảnh bắt đầu từ dự án mẫu gốc (không mang theo thay đổi của ảnh trước)
  await ev('localStorage.clear(); sessionStorage.clear(); true');
  await b.goto(URL);
  await sleep(2600);
  await ev(PAGE_HELPERS);
};
const setHeight = async (height) => {
  await b.send('Emulation.setDeviceMetricsOverride', { width: W, height, deviceScaleFactor: 2, mobile: false });
  await sleep(500);
  await ev(PAGE_HELPERS);
};
const hover = async (el) => {
  const r = await h(`const e = ${el}; e.scrollIntoView({block:'nearest'}); const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2];`);
  await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r[0], y: r[1] });
  await sleep(300);
};
/** items: [n, 'biểu thức JS trả về phần tử (dùng h.)', {at, pad, dx, dy, nobox}] */
let lastItems = null;
const annotate = async (items, bd = null) => {
  lastItems = items;
  const js = `return h.ann([${items
    .map(([n, el, o = {}]) => `{ n: ${JSON.stringify(String(n))}, el: (() => { try { return ${el}; } catch (e) { return null; } })(), ...${JSON.stringify(o)} }`)
    .join(',')}], ${JSON.stringify(bd)});`;
  const missing = await h(js);
  if (missing.length) console.warn('  ! không thấy phần tử cho số', missing.join(', '));
};
const shot = async (name, clip) => {
  // vẽ lại chú thích, giữ số và khung nằm trong vùng cắt
  if (lastItems && clip) await annotate(lastItems, clip);
  lastItems = null;
  await sleep(250);
  await b.shot(path.join(OUT, name + '.png'), clip);
  console.log('✓', name);
};
const LEFT = { x: 0, y: 130, width: 320, height: H - 130 };
const INSPECTOR = (height) => ({ x: 1000, y: 130, width: 440, height });
/** đặt toàn bộ số chú thích thành một cột thẳng hàng bên trái các khung */
const COL = (items) => items.map(([n, el, o = {}]) => [n, el, { ...o, at: 'l', ax: 'col', dx: 0 }]);
const CENTER = (height) => ({ x: 320, y: 130, width: 736, height });

const SHOTS = {
  async '01-tong-quan'() {
    await reset();
    await annotate([
      [1, '[470, 6, 1050, 54]', { at: 'l' }],
      [2, '[1188, 12, 1272, 44]', { at: 'b' }],
      [3, '[1281, 12, 1416, 44]', { at: 'b' }],
      [4, '[16, 60, 248, 84]', { at: 'tr' }],
      [5, '[270, 60, 1075, 84]', { at: 'r' }],
      [6, '[18, 95, 230, 124]', { at: 'r' }],
      [7, '[264, 95, 534, 124]', { at: 'r' }],
      [8, '[8, 140, 312, 250]', { at: 'tr', dx: -26 }],
      [9, '[8, 262, 312, 896]', { at: 'tr', dx: -26, dy: 6 }],
      [10, '[322, 134, 1052, 896]', { at: 'c' }],
      [11, '[1060, 134, 1436, 896]', { at: 'c' }],
    ]);
    await shot('01-tong-quan');
  },

  async '02-thong-tin-du-an'() {
    await reset();
    await h(`h.click(h.q('button[title^="Chỉnh sửa thông tin dự án"]'))`);
    await sleep(900);
    await annotate([
      [1, '[410, 145, 1031, 237]', { at: 'r', ax: 1049 }],
      [2, `h.field('Logo công ty')`, { at: 'l', ax: 389 }],
      [3, `h.field('Tên công ty / Đơn vị')`, { at: 'r', ax: 1049 }],
      [4, `h.field('Tên công trình')`, { at: 'r', ax: 1049 }],
      [5, `[h.field('Kỹ sư thiết kế'), h.field('Địa điểm xây dựng')]`, { at: 'r', ax: 1049 }],
      [6, `[h.field('Chủ đầu tư'), h.field('Ngày xuất hồ sơ')]`, { at: 'l', ax: 389 }],
      [7, `h.field('Hãng CB mặc định')`, { at: 'r', ax: 1049 }],
      [8, `(() => { const r = h.field('Sụt áp động lực').getBoundingClientRect(); return [h.field('Sụt áp động lực'), h.field('Sụt áp chiếu sáng'), [1028, r.top, 1028, r.top + 1]]; })()`, { at: 'r', ax: 1049 }],
      [9, `h.up(h.t('Bỏ qua kiểm tra sụt áp'), 1)`, { at: 'l', ax: 389 }],
      [10, `h.block('Hệ số an toàn chọn CB', 1)`, { at: 'l', ax: 389 }],
      [11, `h.btn('Lưu thông tin dự án')`, { at: 'tl' }],
    ]);
    await shot('02-thong-tin-du-an', { x: 384, y: 40, width: 672, height: 820 });
  },

  async '03-excel-nhap'() {
    await reset();
    await h(`h.click(h.q('button[title="Nhập danh sách tải từ Excel"]'))`);
    await sleep(900);
    await annotate([
      [1, `h.btn('Tải file Excel mẫu')`, { at: 'l' }],
      [2, `h.t('1. Tải lên & Xem trước')`, { at: 'b' }],
      [3, `h.t('2. Cấu trúc các cột')`, { at: 'b' }],
      [4, `h.up(h.t('Kéo thả file Excel'), 2)`, { at: 'l' }],
      [5, `h.btn('Nạp dữ liệu & Tính toán ngay')`, { at: 't' }],
    ]);
    await shot('03-excel-nhap', { x: 200, y: 232, width: 1040, height: 436 });
  },

  async '04-excel-cot'() {
    await reset();
    await h(`h.click(h.q('button[title="Nhập danh sách tải từ Excel"]'))`);
    await sleep(700);
    await h(`h.click(h.t('2. Cấu trúc các cột'))`);
    await sleep(700);
    await shot('04-excel-cot');
  },

  async '05-cay-phan-phoi'() {
    await reset();
    await hover(`h.t('DB-CNC', 'span, div')`);
    await annotate([
      [1, `h.btn('Excel')`, { at: 'b' }],
      [2, `h.q('button[title="Thêm Trạm biến áp 22/0.4kV mới"]')`, { at: 'b' }],
      [3, `h.q('button[title="Thêm tủ phân phối nhánh DB"]')`, { at: 'b' }],
      [4, '[10, 314, 310, 340]', { at: 'r' }],
      [5, `h.up(h.t('MBA T1 — 630kVA', 'span, div'), 2)`, { at: 'l', dx: 10 }],
      [6, `h.up(h.t('MSB-01', 'span'), 2)`, { at: 'l', dx: 10 }],
      [7, `[h.up(h.t('Tủ bù (100kVAr)'), 1), h.up(h.t('MPĐ 80kVA'), 1)]`, { at: 'l', dx: 10 }],
      [8, `h.q('[title^="Kéo thả để sắp xếp"]')`, { at: 'l', dx: 4 }],
      [9, `[h.q('button[title="Thêm tủ nhánh DB vào DB-CNC"]'), h.q('button[title="Xóa"]')]`, { at: 'r', pad: 2 }],
      [10, `h.up(h.t('F1.1', 'span'), 2)`, { at: 'r' }],
    ]);
    await shot('05-cay-phan-phoi', { x: 0, y: 130, width: 342, height: 640 });
  },

  async '06-so-do-don-tuyen'() {
    await reset();
    await h(`document.elementFromPoint(1411, 162).closest('button').click()`);
    await sleep(600);
    await h(`h.click(h.btn('Vừa khung'))`);
    await sleep(900);
    await annotate([
      [1, `h.up(h.t('Lớp thông số'), 1)`, { at: 'b' }],
      [2, `[h.q('button[title="Thu nhỏ"]'), h.q('button[title="Phóng to"]')]`, { at: 'b' }],
      [3, `h.btn('Vừa khung')`, { at: 'b' }],
      [4, `h.btn('Khung tên DWG')`, { at: 'b' }],
      [5, `h.btn('Xuất CAD (.dxf)')`, { at: 'b' }],
    ]);
    await shot('06-so-do-don-tuyen', { x: 320, y: 130, width: 1120, height: H - 130 });
  },

  async '07-thong-so-phu-tai'() {
    await reset();
    await h(`h.click(h.t('F1.1', 'span'))`);
    await sleep(700);
    await setHeight(2300);
    await annotate(COL([
      [1, `h.up(h.t('Kiểm tra IEC / TCVN'), 1)`, { at: 'tl' }],
      [2, `[h.field('Mã lộ'), h.field('Tên lộ / Tủ điện')]`, { at: 'tl' }],
      [3, `[h.field('Nhóm phụ tải'), h.field('Số pha / Điện áp')]`, { at: 'tl' }],
      [4, `[h.field('Công suất đặt P'), h.field('Hiệu suất η')]`, { at: 'tl' }],
      [5, `h.up(h.t('Hệ số an toàn / K.động'), 2)`, { at: 'tl' }],
      [6, `h.card('Chế độ vận hành')`, { at: 'tl' }],
      [7, `h.card('Bộ khởi động')`, { at: 'tl' }],
      [8, `h.card('Đồng hồ đa năng MM')`, { at: 'tl' }],
      [9, `h.card('Shunt Trip (ST)')`, { at: 'tl' }],
    ]));
    const y9 = await h(`return h.card('Shunt Trip (ST)').getBoundingClientRect().bottom + 12`);
    await shot('07-thong-so-phu-tai', INSPECTOR(y9 - 130));
  },

  async '08-thong-so-cap-cb'() {
    await reset();
    await h(`h.click(h.t('F1.1', 'span'))`);
    await sleep(700);
    await setHeight(2300);
    const top = await h(`return h.t('Tuyến cáp & Lắp đặt').getBoundingClientRect().top - 10`);
    await annotate(COL([
      [1, `h.up(h.t('Tuyến cáp & Lắp đặt'), 1)`, { at: 'tl' }],
      [2, `h.field('Dây dẫn')`, { at: 'tl' }],
      [3, `[h.field('Lõi dẫn / Cách điện'), h.field('Chiều dài tuyến')]`, { at: 'tl' }],
      [4, `[h.field('Phương pháp lắp đặt'), h.field('Số mạch đi chung')]`, { at: 'tl' }],
      [5, `h.field('Số sợi cáp / pha')`, { at: 'tl' }],
      [6, `h.card('Ống HDPE ngầm')`, { at: 'tl' }],
      [7, `h.up(h.t('Thiết bị đóng cắt (CB)'), 1)`, { at: 'tl' }],
      [8, `[h.field('Hãng thiết bị đóng cắt'), h.field('Chống dòng rò')]`, { at: 'tl' }],
      [9, `h.card('Bộ cắt')`, { at: 'tl' }],
      [10, `h.up(h.t('Thông số tính toán (Ecodial'), 1)`, { at: 'tl' }],
    ]));
    const bot = await h(`return h.t('Lmax bảo vệ cắt từ').getBoundingClientRect().bottom + 14`);
    await shot('08-thong-so-cap-cb', { x: 1000, y: top, width: 440, height: bot - top });
  },

  async '09-thong-so-tu'() {
    await reset();
    await h(`h.click(h.t('DB-CNC', 'span'))`);
    await sleep(700);
    await setHeight(2300);
    await annotate(COL([
      [1, `[h.field('Hệ số đồng thời tủ'), h.field('Hệ số an toàn tủ')]`, { at: 'tl' }],
      [2, `h.card('Gợi ý Kdt')`, { at: 'tl' }],
      [3, `h.card('Tự chọn bộ khởi động')`, { at: 'tl' }],
      [4, `h.card('Đồng hồ đa năng MM')`, { at: 'tl' }],
      [5, `h.card('Shunt Trip (ST)')`, { at: 'tl' }],
      [6, `h.card('Relay bảo vệ đầu vào')`, { at: 'tl' }],
      [7, `h.card('Chống sét lan truyền (SPD)')`, { at: 'tl' }],
      [8, `h.card('Trang bị UPS dự phòng')`, { at: 'tl' }],
    ]));
    const yS = await h(`return h.card('Chống sét lan truyền (SPD)').getBoundingClientRect().bottom + 12`);
    const yU = await h(`const r = h.card('Trang bị UPS dự phòng').getBoundingClientRect(); return [r.top - 12, r.bottom + 12]`);
    await shot('09-thong-so-tu', INSPECTOR(yS - 130));
    await shot('09b-thong-so-tu-ups', { x: 1000, y: yU[0], width: 440, height: yU[1] - yU[0] });
  },

  async '10-bang-phu-tai'() {
    await reset();
    await h(`h.click(h.btn('Bảng phụ tải & Cáp'))`);
    await sleep(1000);
    await h(`h.click(h.q('button[title^="Đóng"], button[aria-label^="Đóng"]') || [...document.querySelectorAll('button')].find(b => b.closest('aside') && b.querySelector('svg') && b.getBoundingClientRect().left > 1390 && b.getBoundingClientRect().top < 175))`).catch(() => {});
    await sleep(700);
    await annotate([
      [1, `h.btn('Nhập từ Excel')`, { at: 't' }],
      [2, `h.q('input[placeholder^="Tìm mã lộ"]')`, { at: 't' }],
      [3, `[h.btn('Tất cả'), h.btn('Có cảnh báo')]`, { at: 't' }],
      [4, `h.q('thead')`, { at: 'l', dx: 16 }],
      [5, `[...document.querySelectorAll('tr')].find((e) => e.textContent.includes('Tủ động lực Xưởng CNC') && e.getBoundingClientRect().height > 0)`, { at: 'l', dx: 16 }],
      [6, `h.btn('Mở thông số')`, { at: 'r' }],
    ]);
    await shot('10-bang-phu-tai');
  },

  async '11-ngan-mach'() {
    await reset();
    await h(`h.click(h.btn('Ngắn mạch & Sụt áp'))`);
    await sleep(1000);
    await h(`document.elementFromPoint(1411, 162).closest('button').click()`);
    await sleep(600);
    await annotate([
      [1, `h.up(h.t('Z_lưới'), 1)`, { at: 'l' }],
      [2, `h.up(h.t('Cân bằng pha tại thanh cái'), 2)`, { at: 'tl' }],
      [3, `h.q('thead')`, { at: 'tl' }],
    ]);
    await shot('11-ngan-mach', { x: 320, y: 130, width: 1120, height: H - 130 });
  },

  async '12-mba'() {
    await reset();
    await h(`h.click(h.btn('MBA, MPĐ & Tủ bù'))`);
    await sleep(1000);
    await setHeight(2600);
    await annotate([
      [1, `h.t('Máy biến áp Dầu (ONAN)', 'option').parentElement`, { at: 'tl' }],
      [2, `h.q('select[title="Relay bảo vệ đầu vào MBA trên bản vẽ"]')`, { at: 'tr' }],
      [3, `[h.t('Công suất MBA đang').parentElement, h.t('Tổn thất & Hiệu suất').parentElement]`, { at: 'tl' }],
      [4, `h.t('Chọn máy', 'button')`, { at: 'l' }],
      [5, `h.t('Đang chọn')`, { at: 'l' }],
    ]);
    await shot('12-mba', { x: 320, y: 130, width: 736, height: 900 });
  },

  async '13-mpd-tu-bu'() {
    await reset();
    await h(`h.click(h.btn('MBA, MPĐ & Tủ bù'))`);
    await sleep(1000);
    await setHeight(2600);
    const top = await h(`return h.t('2. Tính chọn Máy phát điện').getBoundingClientRect().top - 12`);
    await annotate([
      [1, `h.up(h.t('Trang bị Máy phát điện'), 1)`, { at: 'tl' }],
      [2, `h.up(h.t('Thông số tổ máy phát & ATS'), 1)`, { at: 'tl' }],
      [3, `h.card('Kết quả chọn Máy phát điện')`, { at: 'tl' }],
      [4, `h.up(h.t('Tham số thiết kế tủ bù'), 1)`, { at: 'tl' }],
      [5, `h.up(h.t('Kết quả tính toán & Chọn thiết bị tủ bù'), 1)`, { at: 'tl' }],
    ]);
    await shot('13-mpd-tu-bu', { x: 320, y: top, width: 736, height: 840 });
  },

  async '14-ups'() {
    await reset();
    await h(`h.click(h.btn('MBA, MPĐ & Tủ bù'))`);
    await sleep(1000);
    await setHeight(2800);
    const top = await h(`return h.t('4. Hệ thống Tủ điện có UPS').getBoundingClientRect().top - 14`);
    await shot('14-ups', { x: 320, y: top, width: 736, height: 560 });
  },

  async '15-mpd-thong-so'() {
    await reset();
    await h(`h.click(h.t('MPĐ 80kVA', 'span, div'))`);
    await sleep(800);
    await annotate(COL([
      [1, `h.up(h.t('Trang bị Máy phát điện cho'), 1)`, { at: 'tl' }],
      [2, `h.card('Cáp MPĐ: Dòng ngắn mạch')`, { at: 'tl' }],
      [3, `[h.btn('Dùng CB LSI'), h.btn('MPĐ kích từ PMG')]`, { at: 'r', pad: 2 }],
      [4, `h.field('Chế độ cấp tải khi mất điện lưới')`, { at: 'tl' }],
      [5, `h.card('Tách thanh cái ưu tiên')`, { at: 'tl' }],
      [6, `[h.field('Số tổ máy phát'), h.field('Chuyển nguồn ATS')]`, { at: 'tl' }],
      [7, `h.field('Relay bảo vệ đầu vào MPĐ')`, { at: 'tl' }],
    ]));
    await shot('15-mpd-thong-so', INSPECTOR(H - 130));
  },

  async '16-canh-bao'() {
    await reset();
    await h(`h.click(h.t('F1.1', 'span'))`);
    await sleep(700);
    await h(`const i = h.field('Chiều dài tuyến').querySelector('input'); h.setVal(i, '420');`);
    await sleep(1200);
    await annotate([
      [1, `h.up(h.t('Tự động khắc phục', 'span'), 1)`, { at: 'r' }],
      [2, `[h.t('Kiểm tra IEC / TCVN'), h.up(h.t('Khuyến nghị'), 2)].filter(Boolean)`, { at: 'tl' }],
      [3, '[16, 578, 305, 622]', { at: 'r' }],
      [4, '[256, 95, 534, 124]', { at: 'l' }],
    ]);
    await shot('16-canh-bao');
  },

  async '17-tu-dong-khac-phuc'() {
    await reset();
    await h(`h.click(h.t('F1.1', 'span'))`);
    await sleep(700);
    await h(`const i = h.field('Chiều dài tuyến').querySelector('input'); h.setVal(i, '420');`);
    await sleep(1200);
    await h(`h.click(h.btn('Tự động khắc phục'))`);
    await sleep(1200);
    await annotate([
      [1, `h.up(h.t('Lỗi', 'div', true), 1).parentElement`, { at: 'l' }],
      [2, `h.t('MBA / MPĐ / Tủ bù').parentElement`, { at: 'l' }],
      [3, `h.t('Thay đổi theo lộ').parentElement`, { at: 'l', dy: -40 }],
      [4, `[h.btn('Hoàn tác'), h.btn('Giữ thay đổi')]`, { at: 'l' }],
    ]);
    await shot('17-tu-dong-khac-phuc', { x: 180, y: 168, width: 1060, height: 566 });
  },

  async '18-xuat-ho-so'() {
    await reset();
    await h(`h.click(h.btn('Xuất hồ sơ'))`);
    await sleep(700);
    await annotate([
      [1, `[h.btn('Xuất bảng tính Excel'), h.btn('Xuất bảng tính CSV')]`, { at: 'l' }],
      [2, `h.btn('Xuất thuyết minh PDF')`, { at: 'l' }],
      [3, `h.btn('Xuất sơ đồ AutoCAD')`, { at: 'l' }],
      [4, `h.btn('Nạp khung tên CAD')`, { at: 'l' }],
      [5, `h.btn('Xem trước thuyết minh PDF')`, { at: 'l' }],
      [6, `[h.btn('Nhập bảng tải từ Excel'), h.btn('Tải file Excel mẫu')]`, { at: 'l' }],
      [7, `[h.btn('Lưu file dự án'), h.btn('Mở file dự án')]`, { at: 'l' }],
    ]);
    await shot('18-xuat-ho-so', { x: 1100, y: 0, width: 340, height: 420 });
  },

  async '19-xem-truoc-pdf'() {
    await reset();
    await h(`h.click(h.btn('Xuất hồ sơ'))`);
    await sleep(500);
    await h(`h.click(h.btn('Xem trước thuyết minh PDF'))`);
    await sleep(4500);
    await ev(PAGE_HELPERS);
    await annotate([
      [1, `h.up(h.t('Nội dung thuyết minh:'), 1)`, { at: 'l' }],
      [2, `h.up(h.t('Lớp thông số hiển thị:'), 1)`, { at: 'l' }],
      [3, `h.up(h.t('Kiểu sơ đồ đơn tuyến:'), 1)`, { at: 'l' }],
      [4, `h.btn('Tải file PDF (.pdf)')`, { at: 'l' }],
    ]);
    await shot('19-xem-truoc-pdf');
  },

  async '20-khung-ten-cad'() {
    await reset();
    await h(`h.click(h.btn('Khung tên DWG'))`);
    await sleep(900);
    await annotate([
      [1, `h.up(h.t('Nhấp chọn hoặc kéo thả file khung tên'), 1)`, { at: 'tl' }],
      [2, `h.up(h.t('Mẹo tự điền thông tin'), 1)`, { at: 'tl' }],
      [3, `h.btn('Xuất CAD (.dxf) ngay')`, { at: 't' }],
    ]);
    await shot('20-khung-ten-cad', { x: 336, y: 255, width: 768, height: 390 });
  },

  async '22-ban-ve-cad'() {
    // cần chạy trước: npx tsx scripts/guide/render-cad-sample.ts
    for (const [i, w, hgt] of [[1, 2459, 2252], [2, 1519, 2086]]) {
      await b.send('Emulation.setDeviceMetricsOverride', { width: w, height: hgt, deviceScaleFactor: 0.75, mobile: false });
      await b.goto(pathToFileURL(path.join(OUT, 'cad', 'sheet-' + i + '.svg')).href);
      await sleep(800);
      await shot('22-ban-ve-cad-' + i);
    }
  },

  async '23-tu-hoa-dong-bo'() {
    await reset();
    await h(`const sel = [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value.startsWith('preset-multi')));
      h.setVal(sel, [...sel.options].find((o) => o.value.startsWith('preset-multi')).value);`);
    await sleep(1500);
    await h(`h.click(h.btn('MBA, MPĐ & Tủ bù'))`);
    await sleep(1000);
    await h(`document.elementFromPoint(1411, 162).closest('button')?.click()`);
    await sleep(600);
    await h(`const c = h.t('Dùng tủ SYNC chung').parentElement.querySelector('input'); if (!c.checked) c.click();`);
    await sleep(1000);
    await setHeight(3600);
    const top = await h(`return h.t('Tủ hòa đồng bộ dùng chung nhiều MSB').getBoundingClientRect().top - 14`);
    const bottom = await h(`const sec = h.t('Tủ hòa đồng bộ dùng chung nhiều MSB').closest('section'); return sec.getBoundingClientRect().bottom + 10`);
    await annotate([
      [1, `h.up(h.t('Dùng tủ SYNC chung'), 1)`, { at: 'tl' }],
      [2, `h.up(h.t('Cấu hình tủ SYNC'), 1)`, { at: 'tl' }],
      [3, `h.up(h.t('MSB dùng chung tủ SYNC'), 1)`, { at: 'l' }],
      [4, `h.up(h.t('Tổ máy', 'div', true), 2)`, { at: 'tl' }],
      [5, `h.t('Kịch bản vận hành', 'th').closest('table')`, { at: 'tl' }],
      [6, `h.t('Lộ ra tủ', 'th').closest('table')`, { at: 'tl' }],
    ]);
    await shot('23-tu-hoa-dong-bo', { x: 320, y: top, width: 1120, height: bottom - top });
  },

  async '21-nen-toi'() {
    await reset();
    await h(`h.click(h.btn('Nền tối'))`);
    await sleep(900);
    await shot('21-nen-toi');
    await h(`h.click(h.btn('Nền sáng') || h.btn('Nền tối'))`).catch(() => {});
  },
};

for (const [name, fn] of Object.entries(SHOTS)) {
  if (ONLY.length && !ONLY.includes(name)) continue;
  try {
    await fn();
  } catch (e) {
    console.error('✗', name, e.message);
  }
}
b.close();
process.exit(0);
