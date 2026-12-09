/**
 * Phân tích khung tên AutoCAD sau khi đọc:
 *  - Giải mã chữ VNI (font VNI-xxx, mã Windows-1252) sang Unicode.
 *  - Nhận diện khung bản vẽ (viền ngoài / viền trong), dải khung tên và vùng vẽ khả dụng.
 *  - Nhận diện các ô nhãn trong khung tên (TÊN BẢN VẼ, DRAWING No, DỰ ÁN...) để tự điền giá trị khi xuất.
 */
import type {
  CadFieldKey,
  CadPrimitive,
  CadRect,
  CadTemplateField,
} from '../types/cadTemplate';

// ================= VNI → UNICODE =================

const TONE: Record<string, string> = {
  'ù': '́', 'ø': '̀', 'û': '̉', 'õ': '̃', 'ï': '̣',
  'Ù': '́', 'Ø': '̀', 'Û': '̉', 'Õ': '̃', 'Ï': '̣',
};
/** Mũ (â ê ô) + dấu thanh */
const CIRC: Record<string, string> = {
  'â': '', 'á': '́', 'à': '̀', 'å': '̉', 'ã': '̃', 'ä': '̣',
  'Â': '', 'Á': '́', 'À': '̀', 'Å': '̉', 'Ã': '̃', 'Ä': '̣',
};
/** Trăng (ă) + dấu thanh */
const BREVE: Record<string, string> = {
  'ê': '', 'é': '́', 'è': '̀', 'ú': '̉', 'ü': '̃', 'ë': '̣',
  'Ê': '', 'É': '́', 'È': '̀', 'Ú': '̉', 'Ü': '̃', 'Ë': '̣',
};
/** Ký tự VNI đứng riêng */
const SINGLE: Record<string, string> = {
  'ô': 'ơ', 'Ô': 'Ơ', 'ö': 'ư', 'Ö': 'Ư',
  'ñ': 'đ', 'Ñ': 'Đ',
  'í': 'í', 'ì': 'ì', 'æ': 'ỉ', 'ó': 'ĩ', 'ò': 'ị',
  'Í': 'Í', 'Ì': 'Ì', 'Æ': 'Ỉ', 'Ó': 'Ĩ', 'Ò': 'Ị',
  'î': 'ỵ', 'Î': 'Ỵ',
};

const VNI_PAIR_RE =
  /[aeouyAEOUYôöÔÖ][ùøûõïâáàåãäêéèúüëÙØÛÕÏÂÁÀÅÃÄÊÉÈÚÜË]/;

/** Chuỗi chỉ gồm ký tự ≤ U+00FF (chưa phải Unicode tiếng Việt dựng sẵn) */
function isLatin1Only(s: string): boolean {
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) > 0xff) return false;
  return true;
}

/** Font thuộc bộ VNI (VNI-Times, VHELVCN.TTF, vni.common.VAVON.ttf...) */
export function isVniFontName(name: string | undefined | null): boolean {
  if (!name) return false;
  const n = name.toLowerCase();
  if (n.includes('vni')) return true;
  const file = n.split(/[\\/]/).pop() ?? n;
  return /^v(helv|time|ari|avan|book|cent|coop|pala|souv|univ|courier|bodo|aptim|garam|hobo|lucid|revue|tekon|zapf|com)/.test(
    file
  );
}

/** Đoán chuỗi là chữ VNI khi không biết font (DXF) */
/** Ký tự chỉ xuất hiện trong mã VNI, không có trong chữ Việt Unicode (à á â ã è é ê ì í ò ó ô õ ù ú ý) */
const VNI_ONLY_RE = /[øØûÛïÏäÄåÅëËüÜæÆöÖñÑîÎ]/;

export function looksLikeVni(s: string): boolean {
  return isLatin1Only(s) && VNI_ONLY_RE.test(s) && VNI_PAIR_RE.test(s.replace(/[ñÑ]/g, 'a'));
}

export function decodeVni(s: string): string {
  if (!s || !isLatin1Only(s)) return s;
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    let base = SINGLE[ch] ?? ch;
    const letter = base[0].toLowerCase();
    const hasHorn = base.includes('̛');
    const isVowel = 'aeouy'.includes(letter) && base[0] !== 'đ' && base[0] !== 'Đ';
    if (isVowel && i + 1 < s.length) {
      const n = s[i + 1];
      if (TONE[n] !== undefined) {
        base += TONE[n];
        i++;
      } else if (CIRC[n] !== undefined && !hasHorn && 'aeo'.includes(letter)) {
        base += '̂' + CIRC[n];
        i++;
      } else if (BREVE[n] !== undefined && letter === 'a') {
        base += '̆' + BREVE[n];
        i++;
      }
    }
    out += base;
  }
  return out.normalize('NFC');
}

// ================= KHUNG BẢN VẼ & VÙNG VẼ =================

interface Seg {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function primitiveSegments(prims: CadPrimitive[]): { h: Seg[]; v: Seg[] } {
  const h: Seg[] = [];
  const v: Seg[] = [];
  const push = (x1: number, y1: number, x2: number, y2: number) => {
    const dx = Math.abs(x2 - x1);
    const dy = Math.abs(y2 - y1);
    if (dy <= Math.max(0.01, dx * 0.002) && dx > 0) {
      h.push({ x1: Math.min(x1, x2), x2: Math.max(x1, x2), y1: (y1 + y2) / 2, y2: (y1 + y2) / 2 });
    } else if (dx <= Math.max(0.01, dy * 0.002) && dy > 0) {
      v.push({ x1: (x1 + x2) / 2, x2: (x1 + x2) / 2, y1: Math.min(y1, y2), y2: Math.max(y1, y2) });
    }
  };
  for (const p of prims) {
    if (p.kind === 'LINE') push(p.x1, p.y1, p.x2, p.y2);
    else if (p.kind === 'POLYLINE') {
      const pts = p.points;
      for (let i = 0; i + 1 < pts.length; i++) {
        if (pts[i].bulge) continue;
        push(pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y);
      }
      if (p.closed && pts.length > 2 && !pts[pts.length - 1].bulge) {
        push(pts[pts.length - 1].x, pts[pts.length - 1].y, pts[0].x, pts[0].y);
      }
    }
  }
  // Bổ sung cạnh của các khung chữ nhật (polyline 4 đỉnh thiếu cạnh đóng)
  for (const r of closedRects(prims)) {
    h.push({ x1: r.x, x2: r.x + r.w, y1: r.y, y2: r.y });
    h.push({ x1: r.x, x2: r.x + r.w, y1: r.y + r.h, y2: r.y + r.h });
    v.push({ x1: r.x, x2: r.x, y1: r.y, y2: r.y + r.h });
    v.push({ x1: r.x + r.w, x2: r.x + r.w, y1: r.y, y2: r.y + r.h });
  }
  return { h, v };
}

/** Các hình chữ nhật vẽ bằng polyline kín (khung viền) */
function closedRects(prims: CadPrimitive[]): CadRect[] {
  const out: CadRect[] = [];
  for (const p of prims) {
    if (p.kind !== 'POLYLINE') continue;
    let pts = p.points;
    if (pts.some((pt) => pt.bulge)) continue;
    // Chấp nhận: polyline kín 4 đỉnh, 5 đỉnh trùng đầu-cuối, hoặc 4 đỉnh không bật cờ "closed"
    // nhưng là đủ 4 góc chữ nhật (khung tên vẽ bằng RECTANG ở bản cũ hay gặp)
    if (
      pts.length === 5 &&
      Math.hypot(pts[0].x - pts[4].x, pts[0].y - pts[4].y) < 1e-3
    ) {
      pts = pts.slice(0, -1);
    }
    if (pts.length !== 4) continue;
    const xs = pts.map((q) => q.x);
    const ys = pts.map((q) => q.y);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    const w = Math.max(...xs) - x;
    const h = Math.max(...ys) - y;
    if (w <= 0 || h <= 0) continue;
    const tol = Math.max(w, h) * 0.002;
    const axisAligned = pts.every(
      (q) =>
        (Math.abs(q.x - x) < tol || Math.abs(q.x - (x + w)) < tol) &&
        (Math.abs(q.y - y) < tol || Math.abs(q.y - (y + h)) < tol)
    );
    const distinctCorners =
      new Set(pts.map((q) => `${Math.abs(q.x - x) < tol ? 0 : 1}${Math.abs(q.y - y) < tol ? 0 : 1}`)).size === 4;
    if (axisAligned && distinctCorners) out.push({ x, y, w, h });
  }
  return out.sort((a, b) => b.w * b.h - a.w * a.h);
}

type TextPrim = Extract<CadPrimitive, { kind: 'TEXT' }>;

/** Hộp bao ước lượng của chữ */
function textBox(t: TextPrim): CadRect {
  const lines = t.text.split('\n');
  const longest = Math.max(...lines.map((l) => l.length), 1);
  const w = Math.min(t.maxWidth ?? Infinity, longest * t.height * 0.62) || t.height;
  const lineH = t.height * 1.45;
  const totalH = t.height + (lines.length - 1) * lineH;
  const left = t.hAlign === 'CENTER' ? t.x - w / 2 : t.hAlign === 'RIGHT' ? t.x - w : t.x;
  const bottom =
    t.vAlign === 'TOP' ? t.y - totalH : t.vAlign === 'MIDDLE' ? t.y - totalH / 2 : t.y;
  return { x: left, y: bottom, w, h: totalH };
}

const isVerticalText = (t: TextPrim) => {
  const r = (((t.rotationDeg ?? 0) % 360) + 360) % 360;
  return Math.abs(r - 90) < 10 || Math.abs(r - 270) < 10;
};

export interface FrameAnalysis {
  /** Viền ngoài khung bản vẽ (nếu có) */
  frameRect?: CadRect;
  /** Dải / góc khung tên */
  titleBlockRect?: CadRect;
  /** Vùng vẽ khả dụng cho sơ đồ (trong viền, trừ khung tên) */
  drawingArea?: CadRect;
}

export function analyzeFrame(prims: CadPrimitive[], width: number, height: number): FrameAnalysis {
  const rects = closedRects(prims);
  const outer = rects[0];
  if (!outer || outer.w * outer.h < 0.6 * width * height) return {};

  const inner =
    rects.find(
      (r) =>
        r !== outer &&
        r.w * r.h < 0.995 * outer.w * outer.h &&
        r.x >= outer.x - 1e-6 &&
        r.y >= outer.y - 1e-6 &&
        r.x + r.w <= outer.x + outer.w + 1e-6 &&
        r.y + r.h <= outer.y + outer.h + 1e-6 &&
        r.w * r.h >= 0.6 * outer.w * outer.h
    ) ?? outer;

  const { h: hSegs, v: vSegs } = primitiveSegments(prims);
  const texts = prims.filter((p): p is TextPrim => p.kind === 'TEXT');
  const right = inner.x + inner.w;
  const top = inner.y + inner.h;

  // 0) Dải khung tên là một khung chữ nhật riêng sát mép phải, cao gần bằng khung trong
  const stripRect = rects.find(
    (r) =>
      r !== outer &&
      r !== inner &&
      r.w * r.h < 0.9 * inner.w * inner.h &&
      Math.abs(r.x + r.w - right) < inner.w * 0.01 &&
      r.h >= inner.h * 0.8 &&
      r.w < inner.w * 0.45
  );
  if (stripRect) {
    return {
      frameRect: outer,
      titleBlockRect: { x: stripRect.x, y: inner.y, w: right - stripRect.x, h: inner.h },
      drawingArea: { x: inner.x, y: inner.y, w: stripRect.x - inner.x, h: inner.h },
    };
  }

  // 1) Dải khung tên dọc bên phải: đường dọc gần như suốt chiều cao, có chữ bên phải
  const stripCandidates = vSegs
    .filter(
      (s) =>
        s.y2 - s.y1 >= inner.h * 0.8 &&
        s.x1 > inner.x + inner.w * 0.55 &&
        s.x1 < right - inner.w * 0.02
    )
    .filter((s) => texts.filter((t) => t.x > s.x1 && t.x < right).length >= 5)
    .sort((a, b) => a.x1 - b.x1);
  if (stripCandidates.length > 0) {
    const lx = stripCandidates[0].x1;
    return {
      frameRect: outer,
      titleBlockRect: { x: lx, y: inner.y, w: right - lx, h: inner.h },
      drawingArea: { x: inner.x, y: inner.y, w: lx - inner.x, h: inner.h },
    };
  }

  // 2) Dải / góc khung tên phía dưới: đường ngang chạm mép phải, có chữ bên dưới
  const bottomCandidates = hSegs
    .filter(
      (s) =>
        Math.abs(s.x2 - right) < inner.w * 0.01 &&
        s.x2 - s.x1 >= inner.w * 0.25 &&
        s.y1 > inner.y + inner.h * 0.03 &&
        s.y1 < inner.y + inner.h * 0.4
    )
    .filter((s) => texts.filter((t) => t.y < s.y1 && t.x > s.x1).length >= 4)
    .sort((a, b) => b.y1 - a.y1);
  if (bottomCandidates.length > 0) {
    const seg = bottomCandidates[0];
    return {
      frameRect: outer,
      titleBlockRect: { x: seg.x1, y: inner.y, w: right - seg.x1, h: seg.y1 - inner.y },
      drawingArea: { x: inner.x, y: seg.y1, w: inner.w, h: top - seg.y1 },
    };
  }

  return { frameRect: outer, drawingArea: inner };
}

// ================= Ô NHÃN TỰ ĐIỀN =================

export const CAD_FIELD_LABELS: Record<CadFieldKey, string> = {
  SHEET_TITLE: 'Tên bản vẽ',
  SHEET_NO: 'Số hiệu bản vẽ',
  PROJECT: 'Dự án',
  ITEM: 'Hạng mục',
  OWNER: 'Chủ đầu tư',
  DATE: 'Ngày',
  SCALE: 'Tỷ lệ',
  DESIGNER: 'Người thiết kế',
};

const FIELD_PATTERNS: Array<{ key: CadFieldKey; re: RegExp; exclude?: RegExp }> = [
  { key: 'SHEET_TITLE', re: /TEN BAN VE|DRAWING TITLE|SHEET TITLE/ },
  { key: 'SHEET_NO', re: /DRAWING NO|SO BAN VE|SO HIEU BAN VE|KY HIEU BAN VE|SHEET NO|DWG NO/ },
  { key: 'PROJECT', re: /(^|[^A-Z])DU AN([^A-Z]|$)|(^|[^A-Z])PROJECT([^A-Z]|$)/, exclude: /SO DU AN|PROJECT NO/ },
  { key: 'ITEM', re: /HANG MUC|(^|[^A-Z])ITEM([^A-Z]|$)/ },
  { key: 'OWNER', re: /CHU DAU TU|(^|[^A-Z])OWNER([^A-Z]|$)|(^|[^A-Z])CLIENT([^A-Z]|$)/ },
  { key: 'DATE', re: /^(NGAY|DATE)([^A-Z]|$)/ },
  { key: 'SCALE', re: /^(TY LE|SCALE)([^A-Z]|$)/ },
  { key: 'DESIGNER', re: /DESIGNED BY|DRAWN BY|NGUOI VE|NGUOI THIET KE/ },
];

export function normalizeLabel(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, 'D')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const within = (r: CadRect, x: number, y: number, pad = 0) =>
  x >= r.x - pad && x <= r.x + r.w + pad && y >= r.y - pad && y <= r.y + r.h + pad;

export function detectLabelFields(
  prims: CadPrimitive[],
  analysis: FrameAnalysis,
  bounds: { width: number; height: number }
): CadTemplateField[] {
  const texts = prims.filter((p): p is TextPrim => p.kind === 'TEXT' && !isVerticalText(p));
  const indexOf = new Map<CadPrimitive, number>(prims.map((p, i) => [p, i]));
  const { h: hSegs, v: vSegs } = primitiveSegments(prims);
  const region: CadRect = analysis.titleBlockRect ?? {
    x: 0,
    y: 0,
    w: bounds.width,
    h: bounds.height,
  };
  const fields: CadTemplateField[] = [];
  const used = new Set<CadFieldKey>();

  for (const t of texts) {
    if (t.attribTag) continue; // Attribute đã tự điền theo tag
    if (t.text.length > 48) continue;
    if (!within(region, t.x, t.y, t.height)) continue;
    const norm = normalizeLabel(t.text.split('\n')[0]);
    const pat = FIELD_PATTERNS.find(
      (p) => !used.has(p.key) && p.re.test(norm) && !(p.exclude && p.exclude.test(norm))
    );
    if (!pat) continue;

    const box = textBox(t);
    const h = t.height;
    const midY = box.y + box.h / 2;
    const cx = box.x + Math.min(box.w, h * 4) / 2;
    const leftLine = Math.max(
      region.x,
      ...vSegs.filter((s) => s.x1 <= box.x + h * 0.5 && s.y1 <= midY && s.y2 >= midY).map((s) => s.x1)
    );
    const rightLine = Math.min(
      region.x + region.w,
      ...vSegs.filter((s) => s.x1 >= box.x + h && s.y1 <= midY && s.y2 >= midY).map((s) => s.x1)
    );
    const bottomLine = Math.max(
      region.y,
      ...hSegs.filter((s) => s.y1 <= box.y + h * 0.2 && s.x1 <= cx && s.x2 >= cx).map((s) => s.y1)
    );
    const labelRight = box.x + box.w;

    let field: CadTemplateField | null = null;
    const spaceBelow = box.y - bottomLine;
    const spaceRight = rightLine - labelRight;
    if (spaceBelow >= h * 1.8) {
      const valueH = Math.min(h * 1.25, spaceBelow * 0.45);
      field = {
        key: pat.key,
        labelText: t.text.split('\n')[0],
        x: box.x,
        y: (box.y + bottomLine) / 2,
        height: valueH,
        maxWidth: Math.max(h * 4, rightLine - box.x - h * 0.6),
        hAlign: 'LEFT',
        enabled: true,
        occupied: false,
      };
      const area: CadRect = { x: leftLine, y: bottomLine, w: rightLine - leftLine, h: box.y - h * 0.1 - bottomLine };
      field.occupiedBy = texts.filter((o) => o !== t && within(area, o.x, o.y)).map((o) => indexOf.get(o)!);
    } else if (spaceRight >= h * 4) {
      field = {
        key: pat.key,
        labelText: t.text.split('\n')[0],
        x: labelRight + h * 0.8,
        y: midY,
        height: h,
        maxWidth: spaceRight - h * 1.2,
        hAlign: 'LEFT',
        enabled: true,
        occupied: false,
      };
      const area: CadRect = { x: labelRight + h * 0.2, y: box.y - h * 0.3, w: spaceRight - h * 0.2, h: box.h + h * 0.6 };
      field.occupiedBy = texts.filter((o) => o !== t && within(area, o.x, o.y)).map((o) => indexOf.get(o)!);
    }
    if (!field) continue;
    field.occupied = (field.occupiedBy?.length ?? 0) > 0;
    field.enabled = !field.occupied;
    fields.push(field);
    used.add(pat.key);
  }
  return fields;
}

/** Cắt bỏ đối tượng nằm hẳn ngoài khung và dời gốc về góc dưới-trái khung */
export function cropToRect(prims: CadPrimitive[], r: CadRect): CadPrimitive[] {
  const pad = Math.max(r.w, r.h) * 0.005;
  const inside = (x: number, y: number) => within(r, x, y, pad);
  const out: CadPrimitive[] = [];
  for (const p of prims) {
    let keep = true;
    if (p.kind === 'LINE') keep = inside(p.x1, p.y1) || inside(p.x2, p.y2);
    else if (p.kind === 'POLYLINE' || p.kind === 'SOLID') keep = p.points.some((q) => inside(q.x, q.y));
    else if (p.kind === 'CIRCLE' || p.kind === 'ARC') keep = inside(p.cx, p.cy);
    else keep = inside(p.x, p.y);
    if (!keep) continue;
    out.push(shiftPrimitive(p, -r.x, -r.y));
  }
  return out;
}

export function shiftPrimitive(p: CadPrimitive, dx: number, dy: number): CadPrimitive {
  if (p.kind === 'LINE') return { ...p, x1: p.x1 + dx, y1: p.y1 + dy, x2: p.x2 + dx, y2: p.y2 + dy };
  if (p.kind === 'POLYLINE') return { ...p, points: p.points.map((q) => ({ ...q, x: q.x + dx, y: q.y + dy })) };
  if (p.kind === 'SOLID') return { ...p, points: p.points.map((q) => ({ x: q.x + dx, y: q.y + dy })) };
  if (p.kind === 'CIRCLE' || p.kind === 'ARC') return { ...p, cx: p.cx + dx, cy: p.cy + dy };
  return { ...p, x: p.x + dx, y: p.y + dy };
}

export const shiftRect = (r: CadRect | undefined, dx: number, dy: number): CadRect | undefined =>
  r ? { x: r.x + dx, y: r.y + dy, w: r.w, h: r.h } : undefined;
