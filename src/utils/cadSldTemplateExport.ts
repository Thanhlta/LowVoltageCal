import { breakerTypeText } from './breakerText';
import { RCD_SYMBOL_LEFT, rcdSymbolShape } from './rcdSymbol';
/**
 * Xuất sơ đồ đơn tuyến AutoCAD (.dxf) theo bố cục bản vẽ mẫu "SINGLE LINE DIAGRAM template.dwg":
 *  - Mỗi tủ có lộ ra (MSB / MDB / DB) là một tờ: nguồn hoặc đầu vào, thanh cái ngang, các cột lộ ra
 *    (số lộ, CB "MCCB-3P / In / Icu", CT – đồng hồ, chữ cáp viết dọc) và bảng thông số
 *    NAME PANEL / LOAD TYPE / Capacity (kW) / Demand factor (DF) / Demand Capacity (kW) phía dưới.
 *  - Lớp & màu theo bản vẽ mẫu: day / cable (xanh lá), THIETBI / Equipment (đỏ), E-TEXT (vàng),
 *    TEXT / Khung / FRAME (trắng); chữ Arial hệ số rộng 0.8.
 *  - Khung bản vẽ: dùng khung tên AutoCAD đã nạp (khung trọn bộ → sơ đồ đặt gọn trong vùng vẽ),
 *    nếu không có thì vẽ khung & khung tên mặc định.
 */
import {
  Colors,
  DxfWriter,
  HatchBoundaryPaths,
  HatchPolylineBoundary,
  HatchPredefinedPatterns,
  LWPolylineFlags,
  MTextAttachmentPoint,
  MTextDrawingDirection,
  Units,
  point2d,
  point3d,
  vertex,
} from '@tarikjabiri/dxf';
import { BREAKER_BRAND_LABELS } from '../data/standards';
import type {
  GeneratorConfig,
  IncomerRelayMode,
  ProtectionRelaySet,
  NodeKind,
  CalculatedNodeResult,
  DistributionNode,
  MsbCalculationResult,
  MsbUnit,
  Project,
  SubstationCalculationResult,
  SubstationUnit,
  SystemCalculationResult,
} from '../types/electrical';
import type { CadTitleBlockTemplate } from '../types/cadTemplate';
import { stampCadTemplateInto } from './cadExport';
import { CadTextStampContext, loadSavedCadTemplate } from './cadTitleBlockParser';
import { isSubPanelKind } from './nodeKind';
import { ensureProjectSubstations } from './treeHelpers';
import { clampPanelKdt } from '../engine/demandFactor';
import { bmsMeterOf } from './bmsMeter';
import { isRedCableText, PRIORITY_CABLE_ACI } from './priorityStyle';
import { isPriorityNode, singlePhaseBreakerPoles } from '../engine/calculator';
import { MOTOR_STARTER_INFO, MOTOR_STARTERS, starterOf } from './motorStarter';
import { IncomerRelay, resolveIncomerRelay } from './incomerRelay';

// ---------------- Lớp theo bản vẽ mẫu ----------------
export const TPL_LAYERS = {
  KHUNG: 'Khung',
  TEXT: 'TEXT',
  DAY: 'day',
  THIETBI: 'THIETBI',
  CABLE: 'cable',
  ETEXT: 'E-TEXT',
  FRAME: 'FRAME',
  EQUIP: 'Equipment',
  MV: 'ME-E.MV-Eqmt',
  TITLE: 'SLD-TITLEBLOCK',
  /** Dây tín hiệu báo cháy → cuộn cắt Shunt Trip */
  FIRE: 'FIRE-ALARM',
} as const;

/**
 * Xếp chữ vào ô bảng: ngắt dòng theo khoảng trắng (ước lượng bề rộng ký tự 0.7·h cho chữ in hoa),
 * nếu vẫn tràn (từ quá dài / quá nhiều dòng) thì giảm cỡ chữ dần tới 6.
 * Trả về chuỗi đã chèn ngắt dòng MText (\P) và cỡ chữ.
 */
export function fitCellText(value: string, h0: number, maxW: number, maxH: number): { text: string; h: number } {
  const words = value.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return { text: '', h: h0 };
  for (let h = h0; h >= 6; h -= 0.5) {
    const maxChars = Math.max(1, Math.floor(maxW / (0.7 * h)));
    if (words.some((w) => w.length > maxChars)) continue;
    const lines: string[] = [];
    let cur = '';
    for (const w of words) {
      if (!cur) cur = w;
      else if (cur.length + 1 + w.length <= maxChars) cur += ' ' + w;
      else {
        lines.push(cur);
        cur = w;
      }
    }
    lines.push(cur);
    if (h * (1 + (lines.length - 1) * 1.5) <= maxH) return { text: lines.join('\\P'), h };
  }
  return { text: words.join(' '), h: 6 };
}

/** Cao độ đường tín hiệu FIRE ALARM chung dưới các CB (theo bản vẽ mẫu) */
const FIRE_ALARM_Y = -123;

/** Bước cột lộ ra & kích thước theo bản vẽ mẫu (đơn vị bản vẽ) */
const P = 137.5;
const BUS_W = 4.6;
const LABEL_COL_W = 206;
const FIRST_COL_X = LABEL_COL_W + P / 2;
const MAX_FEEDERS_PER_SHEET = 14;
/** Tỷ lệ lộ dự phòng không gian vẽ cuối thanh cái tủ MDB/DB (theo bản vẽ mẫu: 20%) */
const SPARE_SPACE_RATIO = 0.2;
/** Đỉnh khung tủ nhánh có đầu vào (đủ chỗ cho đèn pha, đồng hồ, relay) */
const SUB_INCOMER_ENC_TOP = 480;
/** Đỉnh khung tủ MSB: trên hàng đèn báo pha + cầu chì 3x5A (y ≈ 445, chữ tới ≈ 470) */
const MSB_ENC_TOP = 510;
/** Ô bộ khởi động dưới CB lộ ra (dưới đường FIRE ALARM y = -123, trên biến dòng MCT) */
const STARTER_BOX = { top: -133, bot: -158 };
/** Các mốc dọc (thanh cái y = 0, trục y hướng lên) */
const Y = {
  feederNo: 20,
  cbTop: -42.4,
  cbBot: -73,
  ctMid: -187,
  panelTop: -763,
  panelBot: -790,
  tTop: -798,
  tName: -844,
  tLoad: -1113,
  tCap: -1159,
  tDf: -1205,
  tBot: -1251,
};
const ACB_FRAMES = [630, 800, 1000, 1250, 1600, 2000, 2500, 3200, 4000, 5000, 6300];

const fmt = (n: number | undefined, d = 2) =>
  n === undefined || !Number.isFinite(n) ? '-' : String(Number(n.toFixed(d)));

// ---------------- Bộ ghi hình (tọa độ cục bộ của tờ) ----------------
type Op = (dxf: DxfWriter, dx: number, dy: number) => void;

/** Bản ghi hình học thuần dữ liệu (song song với ops) — để dựng SVG cho PDF thuyết minh */
type Prim =
  | { k: 'pl'; pts: [number, number][]; layer: string; w?: number; color?: number; lt?: string; closed?: boolean }
  | { k: 'circle'; x: number; y: number; r: number; layer: string; color?: number }
  | { k: 'arc'; x: number; y: number; r: number; a1: number; a2: number; layer: string }
  | { k: 'solid'; pts: [number, number][]; layer: string; color?: number }
  | { k: 'text'; x: number; y: number; h: number; value: string; layer: string; at: number; rot?: number; color?: number };
type At = MTextAttachmentPoint;

interface LineOpts {
  w?: number;
  color?: number;
  lt?: string;
}
interface TextOpts {
  at?: At;
  rot?: number;
  width?: number;
  color?: number;
}

class Recorder {
  ops: Op[] = [];
  prims: Prim[] = [];
  minX = Infinity;
  minY = Infinity;
  maxX = -Infinity;
  maxY = -Infinity;

  ext(x: number, y: number) {
    if (x < this.minX) this.minX = x;
    if (x > this.maxX) this.maxX = x;
    if (y < this.minY) this.minY = y;
    if (y > this.maxY) this.maxY = y;
  }

  line(x1: number, y1: number, x2: number, y2: number, layer: string, o: LineOpts = {}) {
    if (o.w) return this.pline([[x1, y1], [x2, y2]], layer, o);
    this.ext(x1, y1);
    this.ext(x2, y2);
    this.prims.push({ k: 'pl', pts: [[x1, y1], [x2, y2]], layer, color: o.color, lt: o.lt });
    this.ops.push((dxf, dx, dy) =>
      dxf.addLine(point3d(x1 + dx, y1 + dy, 0), point3d(x2 + dx, y2 + dy, 0), {
        layerName: layer,
        colorNumber: o.color,
        lineType: o.lt,
      })
    );
  }

  pline(pts: [number, number][], layer: string, o: LineOpts & { closed?: boolean } = {}) {
    pts.forEach(([x, y]) => this.ext(x, y));
    this.prims.push({ k: 'pl', pts, layer, w: o.w, color: o.color, lt: o.lt, closed: o.closed });
    this.ops.push((dxf, dx, dy) =>
      dxf.addLWPolyline(
        pts.map(([x, y]) => ({ point: point2d(x + dx, y + dy) })),
        {
          layerName: layer,
          constantWidth: o.w,
          flags: o.closed ? LWPolylineFlags.Closed : LWPolylineFlags.None,
          colorNumber: o.color,
          lineType: o.lt,
        }
      )
    );
  }

  rect(x1: number, y1: number, x2: number, y2: number, layer: string, o: LineOpts = {}) {
    this.pline(
      [
        [x1, y1],
        [x2, y1],
        [x2, y2],
        [x1, y2],
      ],
      layer,
      { ...o, closed: true }
    );
  }

  circle(x: number, y: number, r: number, layer: string, color?: number) {
    this.ext(x - r, y - r);
    this.ext(x + r, y + r);
    this.prims.push({ k: 'circle', x, y, r, layer, color });
    this.ops.push((dxf, dx, dy) =>
      dxf.addCircle(point3d(x + dx, y + dy, 0), r, { layerName: layer, colorNumber: color })
    );
  }

  arc(x: number, y: number, r: number, a1: number, a2: number, layer: string) {
    this.ext(x + r, y);
    this.prims.push({ k: 'arc', x, y, r, a1, a2, layer });
    this.ops.push((dxf, dx, dy) =>
      dxf.addArc(point3d(x + dx, y + dy, 0), r, a1, a2, { layerName: layer })
    );
  }

  solid(pts: [number, number][], layer: string, color?: number) {
    pts.forEach(([x, y]) => this.ext(x, y));
    this.prims.push({ k: 'solid', pts, layer, color });
    this.ops.push((dxf, dx, dy) => {
      const boundary = new HatchBoundaryPaths();
      boundary.addPolylineBoundary(
        new HatchPolylineBoundary(pts.map(([x, y]) => vertex(x + dx, y + dy)))
      );
      dxf.addHatch(boundary, { name: HatchPredefinedPatterns.SOLID }, {
        layerName: layer,
        colorNumber: color,
      });
    });
  }

  text(x: number, y: number, h: number, value: string, layer: string, o: TextOpts = {}) {
    if (!value) return;
    const at = o.at ?? MTextAttachmentPoint.MiddleLeft;
    const lines = value.split('\\P');
    const len = Math.max(...lines.map((l) => l.length));
    const w = o.width ? Math.min(o.width, len * h * 0.52) : len * h * 0.52;
    const th = h * (1 + (lines.length - 1) * 1.5);
    // Ước lượng hộp bao theo điểm neo (đủ dùng để căn khung tờ)
    const col = (at - 1) % 3; // 0 trái, 1 giữa, 2 phải
    const row = Math.floor((at - 1) / 3); // 0 trên, 1 giữa, 2 dưới
    const left = col === 0 ? 0 : col === 1 ? -w / 2 : -w;
    const top = row === 0 ? 0 : row === 1 ? th / 2 : th;
    if (o.rot && Math.abs(o.rot - 90) < 1) {
      this.ext(x - top, y + left);
      this.ext(x - top + th, y + left + w);
    } else {
      this.ext(x + left, y + top - th);
      this.ext(x + left + w, y + top);
    }
    this.prims.push({ k: 'text', x, y, h, value, layer, at, rot: o.rot, color: o.color });
    this.ops.push((dxf, dx, dy) =>
      dxf.addMText(point3d(x + dx, y + dy, 0), h, value, {
        layerName: layer,
        attachmentPoint: at,
        drawingDirection: MTextDrawingDirection.LeftToRight,
        rotation: o.rot,
        width: o.width,
        colorNumber: o.color,
      })
    );
  }

  flush(dxf: DxfWriter, dx: number, dy: number) {
    for (const op of this.ops) op(dxf, dx, dy);
  }

  /** Chép toàn bộ hình của bản ghi khác vào đây, dời (ox, oy) — dùng ghép nhiều tủ MSB trên một tờ */
  append(other: Recorder, ox: number, oy = 0) {
    const mv = (pts: [number, number][]) => pts.map(([x, y]) => [x + ox, y + oy] as [number, number]);
    for (const p of other.prims) {
      if (p.k === 'pl' || p.k === 'solid') this.prims.push({ ...p, pts: mv(p.pts) });
      else this.prims.push({ ...p, x: p.x + ox, y: p.y + oy });
    }
    for (const op of other.ops) this.ops.push((dxf, dx, dy) => op(dxf, dx + ox, dy + oy));
    if (other.minX <= other.maxX) {
      this.ext(other.minX + ox, other.minY + oy);
      this.ext(other.maxX + ox, other.maxY + oy);
    }
  }
}

const A = MTextAttachmentPoint;

// ---------------- Ký hiệu ----------------

/** CB/MCCB theo block "CB" của bản vẽ mẫu: 2 tiếp điểm tròn + cung */
function drawCb(r: Recorder, x: number, yTop: number, yBot: number) {
  const span = yTop - yBot;
  const rad = span * 0.565;
  r.circle(x, yTop, Math.max(2, span * 0.065), TPL_LAYERS.THIETBI);
  r.circle(x, yBot, Math.max(2, span * 0.065), TPL_LAYERS.THIETBI);
  r.arc(x - rad * 0.42, (yTop + yBot) / 2, rad, -62, 63, TPL_LAYERS.THIETBI);
}

/** CB chống dòng rò (RCBO / MCCB-RCD): dấu × tại yTop, vòng elip tại yBot, dây nối tiếp tới yWire */
function drawRcdCb(r: Recorder, x: number, yTop: number, yBot: number, yWire: number) {
  const L = TPL_LAYERS;
  const shape = rcdSymbolShape(yTop - yBot);
  const at = (pts: [number, number][]) => pts.map(([px, py]) => [x + px, yTop - py] as [number, number]);
  for (const s of shape.strokes) r.pline(at(s), L.THIETBI);
  r.solid(at(shape.arrow), L.THIETBI);
  r.pline(at(shape.ring), L.THIETBI, { closed: true });
  r.line(x, yBot, x, yWire, L.DAY);
}

/** Biến dòng CT dạng răng cưa */
function drawCt(r: Recorder, x: number, yMid: number, size = 8) {
  r.pline(
    [
      [x - size, yMid + size],
      [x + size, yMid + size],
      [x - size, yMid],
      [x + size, yMid - size],
      [x - size, yMid - size],
    ],
    TPL_LAYERS.THIETBI
  );
}

/** Tủ phân phối (block "Distribution panel"): chữ nhật + đường chéo, nửa tô đặc */
function drawPanelSymbol(r: Recorder, x: number, yTop: number, yBot: number) {
  const hw = 34.5;
  r.rect(x - hw, yBot, x + hw, yTop, TPL_LAYERS.EQUIP);
  r.line(x - hw, yBot, x + hw, yTop, TPL_LAYERS.EQUIP);
  r.solid(
    [
      [x + hw, yTop],
      [x + hw, yBot],
      [x - hw, yBot],
    ],
    TPL_LAYERS.CABLE
  );
}

function drawEarth(r: Recorder, x: number, y: number) {
  r.line(x, y, x, y - 14, TPL_LAYERS.THIETBI);
  r.line(x - 14, y - 14, x + 14, y - 14, TPL_LAYERS.THIETBI);
  r.line(x - 9, y - 20, x + 9, y - 20, TPL_LAYERS.THIETBI);
  r.line(x - 4, y - 26, x + 4, y - 26, TPL_LAYERS.THIETBI);
}

/** Điểm nối (chấm tròn nhỏ) trên đường dây */
function drawJunction(r: Recorder, x: number, y: number) {
  r.circle(x, y, 2.2, TPL_LAYERS.THIETBI);
}

/** Cầu chì nằm ngang (chữ nhật) từ x1 → x2 tại cao độ y, chữ ghi phía trên */
function drawFuseH(r: Recorder, x1: number, x2: number, y: number, label: string) {
  r.rect(Math.min(x1, x2), y - 5, Math.max(x1, x2), y + 5, TPL_LAYERS.THIETBI);
  r.text((x1 + x2) / 2, y + 9, 12, label, TPL_LAYERS.TEXT, { at: A.BottomCenter });
}

/** Đèn báo (vòng tròn có dấu chéo) */
function drawLamp(r: Recorder, x: number, y: number, rad = 8) {
  const L = TPL_LAYERS;
  r.circle(x, y, rad, L.THIETBI);
  const d = rad * 0.707;
  r.line(x - d, y - d, x + d, y + d, L.THIETBI);
  r.line(x - d, y + d, x + d, y - d, L.THIETBI);
}

/**
 * Đèn báo pha R-Y-B lấy từ đường dây đầu vào qua cầu chì (theo bản vẽ mẫu).
 * side = -1: vẽ sang trái, +1: sang phải. Trả về hoành độ đầu ra cầu chì (để lấy áp cho đồng hồ).
 */
function drawPhaseLamps(r: Recorder, x: number, y: number, side: 1 | -1, fuseLabel: string): number {
  const L = TPL_LAYERS;
  drawJunction(r, x, y);
  r.line(x, y, x + side * 28, y, L.THIETBI);
  drawFuseH(r, x + side * 28, x + side * 60, y, fuseLabel);
  const lampXs = [92, 122, 152].map((d) => x + side * d);
  r.line(x + side * 60, y, lampXs[2], y, L.THIETBI);
  ['R', 'Y', 'B'].forEach((ph, i) => {
    drawLamp(r, lampXs[i], y);
    r.text(lampXs[i], y + 13, 12, ph, L.TEXT, { at: A.BottomCenter });
  });
  return x + side * 72;
}

/**
 * Bảo vệ & đo lường đầu vào MSB (MBA hoặc MPĐ) theo bản vẽ mẫu: đèn báo pha qua cầu chì 3x5A,
 * 4xPCT → relay EF/OC & UV/OV (áp qua cầu chì 3x5A), MCT → Power Meter (áp 0-500V qua cầu chì 3x5A).
 * side: phía vẽ relay / đồng hồ (-1 trái, +1 phải); chữ biến dòng ghi phía đối diện.
 * relays: EF/OC (qua 4xPCT), UV/OV (áp qua cầu chì 3x5A) hoặc cả hai. Relay tác động cuộn cắt ST của CB
 * (vẽ cùng phía, ngay cạnh CB) bằng đường tín hiệu nét đứt.
 */
function drawMsbIncomerProtection(
  r: Recorder,
  x: number,
  inA: number,
  side: 1 | -1,
  mctCount: number,
  relays: ProtectionRelaySet = 'BOTH'
) {
  const L = TPL_LAYERS;
  const s = side;
  const opp = s < 0 ? A.MiddleLeft : A.MiddleRight;
  // Đèn báo pha phía trên ACB
  drawPhaseLamps(r, x, 445, s, '3x5A');
  // Ô relay: ô 1 (gần CB) tâm 90,5; ô 2 tâm 181
  const names = relays === 'BOTH' ? ['EF/OC', 'UV/OV'] : relays === 'UV_OV' ? ['UV/OV'] : ['EF/OC'];
  const boxes: [number, number][] = [
    [52, 129],
    [142, 220],
  ];
  const centers = names.map((_, i) => (boxes[i][0] + boxes[i][1]) / 2);
  names.forEach((nm, i) => {
    r.rect(x + s * boxes[i][0], 267, x + s * boxes[i][1], 293, L.THIETBI);
    r.text(x + s * centers[i], 280, 16, nm, L.TEXT, { at: A.MiddleCenter });
  });
  if (names.length > 1) r.line(x + s * 129, 280, x + s * 142, 280, L.THIETBI);
  // 4xPCT → relay EF/OC
  if (names.includes('EF/OC')) {
    drawCt(r, x - s * 4, 281, 13);
    r.text(x - s * 54, 286, 12, '4xPCT', L.TEXT, { at: opp });
    r.text(x - s * 54, 266, 12, `${inA}/5A`, L.TEXT, { at: opp });
    r.line(x + s * 9, 281, x + s * 52, 281, L.THIETBI);
  }
  // Áp cho relay UV/OV qua cầu chì 3x5A
  const uvIdx = names.indexOf('UV/OV');
  if (uvIdx >= 0) {
    drawJunction(r, x, 240);
    r.line(x, 240, x + s * 28, 240, L.THIETBI);
    drawFuseH(r, x + s * 28, x + s * 60, 240, '3x5A');
    r.pline(
      [
        [x + s * 60, 240],
        [x + s * centers[uvIdx], 240],
        [x + s * centers[uvIdx], 267],
      ],
      L.THIETBI
    );
  }
  // Cuộn cắt ST cạnh CB + tín hiệu cắt từ relay (nét đứt). Cung ký hiệu CB lồi sang phải tới x+14:
  // phía phải dời ST ra thêm 14 để hai phía MBA / MPĐ đối xứng (cùng khoảng cách tính từ mép ký hiệu CB).
  const e = s > 0 ? 14 : 3;
  const stIn = e + 25;
  const stC = stIn + 13;
  r.rect(x + s * stIn, 349, x + s * (stIn + 26), 369, L.THIETBI);
  r.text(x + s * stC, 359, 10, 'ST', L.THIETBI, { at: A.MiddleCenter });
  r.line(x + s * e, 359, x + s * stIn, 359, L.THIETBI);
  // (đường ngang chạy dưới chữ thông số CB, rồi lên đáy cuộn ST)
  const outer = centers[centers.length - 1];
  centers.forEach((c) => r.line(x + s * c, 293, x + s * c, 325, L.THIETBI, { lt: 'DASHED' }));
  r.pline([[x + s * outer, 325], [x + s * stC, 325], [x + s * stC, 349]], L.THIETBI, { lt: 'DASHED' });
  // Áp cho Power Meter 0-500V qua cầu chì 3x5A
  drawJunction(r, x, 180);
  r.line(x, 180, x + s * 28, 180, L.THIETBI);
  drawFuseH(r, x + s * 28, x + s * 60, 180, '3x5A');
  r.text(x - s * 20, 180, 12, '0-500V', L.TEXT, { at: opp });
  r.pline(
    [
      [x + s * 60, 180],
      [x + s * 170, 180],
      [x + s * 170, 105],
    ],
    L.THIETBI
  );
  // MCT → Power Meter
  drawCt(r, x - s * 4, 124, 13);
  r.text(x - s * 63, 128, 12, `${mctCount}xMCT`, L.TEXT, { at: opp });
  r.text(x - s * 63, 108, 12, `${inA}/5A`, L.TEXT, { at: opp });
  r.rect(x + s * 76, 58, x + s * 189, 105, L.THIETBI);
  r.text(x + s * 132.5, 81.5, 12, 'Power Meter', L.TEXT, { at: A.MiddleCenter });
  r.pline(
    [
      [x + s * 9, 124],
      [x + s * 132.5, 124],
      [x + s * 132.5, 105],
    ],
    L.THIETBI
  );
}

/** Tách nhãn cáp: phần pha/trung tính và dây PE riêng như bản vẽ mẫu */
export function splitCableLabel(
  cableLabel: string,
  peMm2: number | undefined,
  lengthM: number | undefined
): { main: string; pe: string } {
  const main = cableLabel.replace(/\+1E[\d.,]+/i, '').replace(/mm²/g, 'mm2');
  const pe =
    peMm2 && peMm2 > 0
      ? `E ${fmt(peMm2, 1)}mm2 Cu/PVC${lengthM ? ` - L=${fmt(lengthM, 1)}m` : ''}`
      : lengthM
        ? `L=${fmt(lengthM, 1)}m`
        : '';
  return { main, pe };
}

const breakerPoles = (node: DistributionNode | undefined, type: string) =>
  type === 'ACB' || ((type === 'RCBO' || type === 'MCCB-RCD') && (!node || node.phase === '3P'))
    ? '4P'
    : !node || node.phase === '3P'
      ? '3P'
      : singlePhaseBreakerPoles(node, type);

const acbFrame = (inA: number) => ACB_FRAMES.find((f) => f >= inA) ?? inA;

/**
 * 3 ô Capacity / DF / Demand của một cột (nguyên lý trong engine/demandFactor.ts):
 *  - Phụ tải: Capacity = P đặt, DF = Ksd, Demand = Ptt tải.
 *  - Tủ: Capacity = Σ Ptt các lộ ra (đã nhân Ksd), DF = Kdt tủ, Demand = Capacity × Kdt = Ptt tủ.
 */
export function demandRowValues(
  node: DistributionNode,
  res: CalculatedNodeResult | undefined
): { capacityKw: number | undefined; df: number | undefined; demandKw: number | undefined } {
  if (node.kind === 'LOAD') {
    return {
      capacityKw: res?.installedKw ?? node.ratedPowerKw,
      df: node.demandFactor,
      demandKw: res?.activePowerKw,
    };
  }
  const kdt = clampPanelKdt(node.demandFactor);
  return {
    capacityKw: res ? res.activePowerKw / kdt : undefined,
    df: kdt,
    demandKw: res?.activePowerKw,
  };
}

// ---------------- Cột lộ ra ----------------

interface FeederColumn {
  kind: 'NODE' | 'CAP';
  node?: DistributionNode;
  res?: CalculatedNodeResult;
  feederNo: number;
  /** Tủ bù */
  cap?: MsbCalculationResult['capacitor'];
}

interface SheetContext {
  /** Loại tủ của tờ (tủ cấp nguồn cho các lộ) */
  panelKind: NodeKind;
  /** Cấu hình MPĐ của MSB — tô đỏ chữ cáp lộ ưu tiên */
  gen?: GeneratorConfig;
  /** Bảng dưới gọn (tủ MDB/DB): NAME / LOAD TYPE / một dòng "~xx kW" */
  compact?: boolean;
}

function drawFeederColumn(r: Recorder, x: number, col: FeederColumn, ctx: SheetContext) {
  const L = TPL_LAYERS;
  r.text(x + 8, Y.feederNo, 15, String(col.feederNo), L.TEXT, { at: A.BottomLeft });
  const rcd = col.kind === 'NODE' ? col.res?.rcd : undefined;
  r.line(x, 0, x, Y.cbTop, L.DAY);
  if (rcd) drawRcdCb(r, x, Y.cbTop, Y.cbBot, Y.cbBot - 3);
  else drawCb(r, x, Y.cbTop, Y.cbBot);

  let type = 'MCCB';
  let inA = 0;
  let icu = 0;
  let cableLabel = '';
  let pe: number | undefined;
  let len: number | undefined;
  if (col.kind === 'CAP' && col.cap) {
    inA = col.cap.breakerInA;
    icu = col.cap.breakerIcuKa;
    cableLabel = col.cap.cableLabel;
  } else if (col.res && col.node) {
    type = breakerTypeText(col.res);
    inA = col.res.selectedBreakerInA;
    icu = col.res.selectedBreakerIcuKa;
    cableLabel = col.res.cableLabel;
    pe = col.res.peSectionMm2;
    len = col.node.cable?.lengthM;
  }
  const cbColor =
    col.res?.status === 'FAIL' ? Colors.Red : col.res?.status === 'WARNING' ? Colors.Yellow : undefined;
  // Ký hiệu chống dòng rò nhô sang trái → dời chữ ra ngoài
  const cbTextX = rcd ? x - (Y.cbTop - Y.cbBot) * RCD_SYMBOL_LEFT - 5 : x - 6;
  r.text(cbTextX, -50, 15, `${type}-${breakerPoles(col.node, type)}`, L.TEXT, { at: A.MiddleRight, color: cbColor });
  r.text(cbTextX, -79, 15, col.res?.breakerIrA ? `${inA}A Ir=${col.res.breakerIrA}A` : `${inA}A`, L.TEXT, { at: A.MiddleRight, color: cbColor });
  r.text(cbTextX, -100, 15, rcd ? `${icu}kA ${rcd.idnMa}mA` : `${icu}kA`, L.TEXT, { at: A.MiddleRight, color: cbColor });
  // Cuộn cắt Shunt Trip: cắt lộ không ưu tiên khi có tín hiệu FIRE ALARM
  if (col.kind === 'NODE' && col.res?.fireShuntTrip) {
    r.rect(x + 18, -63, x + 31, -53, L.THIETBI);
    r.text(x + 24.5, -58, 7, 'ST', L.THIETBI, { at: A.MiddleCenter });
    r.line(x + 24.5, -63, x + 24.5, FIRE_ALARM_Y, L.FIRE);
  }

  // Bộ khởi động (động cơ / máy sản xuất): ô DOL / S/D / VFD … ngay dưới CB, đường dây xuyên qua ô
  const starter = col.kind === 'NODE' ? starterOf(col.node) : undefined;
  if (starter) {
    r.line(x, Y.cbBot - 3, x, STARTER_BOX.top, L.DAY);
    r.rect(x - 22, STARTER_BOX.bot, x + 22, STARTER_BOX.top, L.THIETBI);
    r.text(x, (STARTER_BOX.top + STARTER_BOX.bot) / 2, 13, MOTOR_STARTER_INFO[starter].tag, L.TEXT, {
      at: A.MiddleCenter,
    });
    r.line(x, STARTER_BOX.bot, x, Y.panelTop, L.DAY);
  } else {
    r.line(x, Y.cbBot - 3, x, Y.panelTop, L.DAY);
  }

  // Biến dòng & đồng hồ đa năng (ô tích "Đồng hồ đa năng MM → BMS" của từng lộ)
  const meter = bmsMeterOf(col.kind === 'NODE' ? col.node : undefined, ctx.panelKind, inA);
  if (meter.meter) {
    drawCt(r, x + 8, Y.ctMid);
    r.text(x + 36, -150, 12, '3xMCT', L.TEXT, { at: A.MiddleLeft });
    r.text(x + 36, -163, 12, `${inA}/5A`, L.TEXT, { at: A.MiddleLeft });
    r.rect(x - 54, -201, x - 23, -174, L.THIETBI);
    r.text(x - 38.5, -187.5, 12, 'MM', L.TEXT, { at: A.MiddleCenter });
    r.line(x - 23, Y.ctMid, x, Y.ctMid, L.THIETBI);
    if (meter.bms) {
      r.line(x - 38.5, -201, x - 38.5, -218, L.THIETBI);
      r.text(x - 38.5, -230, 12, 'BMS', L.TEXT, { at: A.MiddleCenter });
    }
  }

  // Cáp viết dọc theo tuyến
  const cab = splitCableLabel(cableLabel, pe, len);
  const cableMid = -500;
  // Lộ thuộc nhánh tải ưu tiên (cấp từ MPĐ): chữ cáp màu đỏ
  const cabColor = col.kind === 'NODE' && isRedCableText(col.res, ctx.gen) ? PRIORITY_CABLE_ACI : undefined;
  // Lộ dự phòng (Spare): chỉ có CB, không ghi cỡ cáp
  if (!col.res?.isSpare) {
    r.text(x - 57, cableMid, 15, cab.main, L.TEXT, { at: A.MiddleCenter, rot: 90, color: cabColor });
    r.text(x - 29, cableMid, 15, cab.pe, L.TEXT, { at: A.MiddleCenter, rot: 90, color: cabColor });
  }

  // Ký hiệu đầu cuối
  if (col.kind === 'CAP') {
    // Tụ bù: hai bản cực song song
    r.line(x, Y.panelTop, x, Y.panelTop - 8, L.DAY);
    r.line(x - 20, Y.panelTop - 8, x + 20, Y.panelTop - 8, L.EQUIP);
    r.line(x - 20, Y.panelTop - 18, x + 20, Y.panelTop - 18, L.EQUIP);
    r.line(x, Y.panelTop - 18, x, Y.panelBot, L.DAY);
  } else if (col.node && isSubPanelKind(col.node.kind)) {
    drawPanelSymbol(r, x, Y.panelTop, Y.panelBot);
  } else if (col.node && (col.node.category === 'MOTOR' || col.node.category === 'FIRE_PUMP' || col.node.category === 'SMOKE_FAN')) {
    r.circle(x, Y.panelTop - 14, 14, L.EQUIP);
    r.text(x, Y.panelTop - 14, 13, 'M', L.TEXT, { at: A.MiddleCenter });
  } else {
    r.pline(
      [
        [x - 14, Y.panelTop],
        [x + 14, Y.panelTop],
        [x, Y.panelBot],
      ],
      L.EQUIP,
      { closed: true }
    );
  }

  // Ô bảng thông số (block "KHUNG MSB"); tủ MDB/DB: bảng gọn một dòng công suất "~xx kW"
  const x1 = x - 69;
  const x2 = x + 68.5;
  const rowsY = ctx.compact
    ? ([
        [Y.tTop, Y.tName],
        [Y.tName, Y.tLoad],
        [Y.tLoad, Y.tCap],
      ] as const)
    : ([
        [Y.tTop, Y.tName],
        [Y.tName, Y.tLoad],
        [Y.tLoad, Y.tCap],
        [Y.tCap, Y.tDf],
        [Y.tDf, Y.tBot],
      ] as const);
  for (const [yt, yb] of rowsY) {
    r.rect(x1, yb, x2, yt, L.KHUNG);
  }
  let name = '';
  let loadType = '';
  let capacity = '';
  let df = '';
  let demand = '';
  if (col.kind === 'CAP' && col.cap) {
    name = 'TỦ BÙ';
    loadType = `TỤ BÙ ${col.cap.installedKvar}kVAr`;
    capacity = `${col.cap.installedKvar}kVAr`;
  } else if (col.node) {
    name = col.node.code;
    loadType = col.node.name.toUpperCase();
    const v = demandRowValues(col.node, col.res);
    if (ctx.compact) {
      // Phụ tải: công suất đặt; tủ nhánh: công suất tính toán (theo bản vẽ mẫu "~30KW")
      const kw = col.node.kind === 'LOAD' ? v.capacityKw : v.demandKw;
      capacity = kw === undefined ? '' : `~${fmt(kw, 1)}kW`;
    } else {
      capacity = fmt(v.capacityKw);
      df = fmt(v.df);
      demand = fmt(v.demandKw);
    }
  }
  // Tên tủ / tên tải: tự xuống dòng + thu nhỏ chữ để nằm gọn trong ô (không tràn ra ngoài)
  const nameFit = fitCellText(name, 15, x2 - x1 - 10, Y.tTop - Y.tName - 8);
  r.text(x, (Y.tTop + Y.tName) / 2, nameFit.h, nameFit.text, L.TEXT, { at: A.MiddleCenter, width: x2 - x1 - 6 });
  const loadFit = fitCellText(loadType, 15, Y.tName - Y.tLoad - 16, x2 - x1 - 12);
  r.text(x, (Y.tName + Y.tLoad) / 2, loadFit.h, loadFit.text, L.TEXT, {
    at: A.MiddleCenter,
    rot: 90,
    width: Y.tName - Y.tLoad - 10,
  });
  r.text(x, (Y.tLoad + Y.tCap) / 2, 15, capacity, L.TEXT, { at: A.MiddleCenter });
  if (ctx.compact) return;
  r.text(x, (Y.tCap + Y.tDf) / 2, 15, df, L.TEXT, { at: A.MiddleCenter });
  r.text(x, (Y.tDf + Y.tBot) / 2, 15, demand, L.TEXT, { at: A.MiddleCenter });
}

function drawTableHeader(r: Recorder, compact = false) {
  const L = TPL_LAYERS;
  const rows: [number, number, string, boolean][] = [
    [Y.tTop, Y.tName, 'NAME PANEL', false],
    [Y.tName, Y.tLoad, 'LOAD TYPE', true],
    [Y.tLoad, Y.tCap, 'Capacity (kW)', false],
    [Y.tCap, Y.tDf, 'Demand factor (DF)', false],
    [Y.tDf, Y.tBot, 'Demand Capacity (kW)', false],
  ];
  for (const [yt, yb, label, vertical] of compact ? rows.slice(0, 3) : rows) {
    r.rect(0, yb, LABEL_COL_W, yt, L.KHUNG);
    r.text(LABEL_COL_W / 2, (yt + yb) / 2, 15, label, L.TEXT, {
      at: A.MiddleCenter,
      rot: vertical ? 90 : undefined,
    });
  }
}

/** Nhánh SPD bên trái thanh cái */
function drawSpdColumn(r: Recorder, x: number, res: CalculatedNodeResult) {
  const spd = res.spd!;
  const L = TPL_LAYERS;
  r.line(x, 0, x, Y.cbTop, L.DAY);
  drawCb(r, x, Y.cbTop, Y.cbBot);
  r.text(x - 6, -58, 12, `${spd.backupInA}A`, L.TEXT, { at: A.MiddleRight });
  r.line(x, Y.cbBot - 3, x, -160, L.DAY);
  r.rect(x - 22, -220, x + 22, -160, L.THIETBI);
  r.pline(
    [
      [x, -166],
      [x - 8, -178],
      [x + 8, -190],
      [x - 8, -202],
      [x, -214],
    ],
    L.THIETBI
  );
  r.line(x, -220, x, -240, L.DAY);
  drawEarth(r, x, -240);
  const t = spd.type === 'T1+T2' ? 'Type 1+2' : spd.type === 'T2' ? 'Type 2' : 'Type 3';
  const lines = [
    `SPD ${spd.poles}, ${t}`,
    spd.iimpKa ? `Iimp = ${spd.iimpKa} kA (10/350 µs)` : `In = ${spd.inKa} kA (8/20 µs)`,
    `Imax = ${spd.imaxKa} kA (8/20 µs)`,
    `Up ≤ ${spd.upKv} kV · Uc = ${spd.ucV} V`,
  ];
  lines.forEach((s, i) => r.text(x + 32, -168 - i * 18, 12, s, L.TEXT, { at: A.MiddleLeft }));
}

/** Tủ nguồn MBA + ACB (bên phải thanh cái MSB) */
function drawTransformerIncomer(
  r: Recorder,
  x: number,
  sub: SubstationUnit,
  subCalc: SubstationCalculationResult | undefined,
  index: number,
  /** Chuyển nguồn ATS: đầu vào không xuống thẳng thanh cái mà rẽ ngang vào tiếp điểm ATS tại x này */
  atsJoinX?: number
) {
  const L = TPL_LAYERS;
  const feeder = subCalc?.transformer.feederResult;
  // Đường trung thế & mũi tên
  r.line(x, 831, x, 921, L.EQUIP);
  r.line(x, 852, x + 9, 869, L.EQUIP);
  r.line(x, 852, x - 9, 869, L.EQUIP);
  // Hai cuộn dây Δ/Yn
  r.circle(x, 805, 26, L.MV);
  r.circle(x, 761, 26, L.MV);
  r.pline(
    [
      [x - 15, 795],
      [x, 821],
      [x + 15, 795],
    ],
    L.MV,
    { closed: true }
  );
  r.line(x - 13, 774, x, 761, L.MV);
  r.line(x + 13, 774, x, 761, L.MV);
  r.line(x, 761, x, 748, L.MV);
  r.text(
    x - 40,
    783,
    15,
    `MÁY BIẾN ÁP 22/0,4kV - Δ/Yn\\P${sub.code} ${sub.transformer.kva}kVA`,
    L.TEXT,
    { at: A.MiddleRight }
  );
  // Cáp MBA → ACB
  r.line(x, 735, x, 383, L.CABLE);
  if (feeder) {
    const cab = splitCableLabel(feeder.cableLabel, feeder.peSectionMm2, sub.transformer.feederCable?.lengthM);
    r.text(x - 12, 633, 12, cab.main, L.TEXT, { at: A.MiddleRight });
    r.text(x - 12, 612, 12, cab.pe, L.TEXT, { at: A.MiddleRight });
  }
  drawAcb(r, x, `ACB.${index}`, feeder?.selectedBreakerInA ?? 0, feeder?.selectedBreakerIcuKa ?? 0);
  // Bảo vệ & đo lường: đèn pha, relay UV/OV – EF/OC (+ cuộn cắt ST), Power Meter (phía trái)
  const inA = feeder?.selectedBreakerInA ?? 0;
  drawMsbIncomerProtection(r, x, inA, -1, 5, sub.transformer.incomerRelays ?? 'BOTH');
  drawIncomerDrop(r, x, atsJoinX);
}

/** Cao độ 2 tiếp điểm 0 / 1 của khóa chuyển ATS (trên thanh cái y = 0) */
const ATS_CONTACT_Y = 95;

/** Thanh dẫn từ CB đầu vào xuống thanh cái — hoặc rẽ ngang vào tiếp điểm ATS */
function drawIncomerDrop(r: Recorder, x: number, atsJoinX?: number) {
  const L = TPL_LAYERS;
  if (atsJoinX === undefined) {
    r.pline([[x, 334], [x, 0]], L.DAY, { w: BUS_W });
    return;
  }
  r.pline([[x, 334], [x, ATS_CONTACT_Y], [atsJoinX, ATS_CONTACT_Y]], L.DAY, { w: BUS_W });
}

/**
 * Khóa chuyển nguồn ATS theo bản vẽ mẫu: tiếp điểm 0 (lưới / MBA) bên trái, 1 (MPĐ) bên phải,
 * lưỡi dao từ tâm xuống thanh cái; đèn báo pha (qua cầu chì 3x5A) trên đoạn sau ATS.
 */
function drawAtsSwitch(r: Recorder, xm: number, label: string) {
  const L = TPL_LAYERS;
  const y = ATS_CONTACT_Y;
  r.circle(xm - 22, y, 3, L.THIETBI);
  r.circle(xm + 22, y, 3, L.THIETBI);
  r.text(xm - 22, y + 14, 12, '0', L.TEXT, { at: A.MiddleCenter });
  r.text(xm + 22, y + 14, 12, '1', L.TEXT, { at: A.MiddleCenter });
  r.text(xm, y + 36, 12, label, L.TEXT, { at: A.MiddleCenter });
  // Lưỡi dao: tâm quay (xm, y-30), nghiêng về tiếp điểm 1
  r.circle(xm, y - 30, 3, L.THIETBI);
  r.line(xm, y - 30, xm + 20, y - 4, L.THIETBI);
  r.pline([[xm, y - 33], [xm, 0]], L.DAY, { w: BUS_W });
  // Đèn báo pha sau ATS (nguồn đang cấp cho thanh cái)
  drawPhaseLamps(r, xm, 30, -1, '3x5A');
}

const MCCB_FRAMES = [100, 160, 250, 400, 630];
const mccbFrame = (inA: number) => MCCB_FRAMES.find((f) => f >= inA) ?? inA;

function drawAcb(
  r: Recorder,
  x: number,
  name: string,
  inA: number,
  icu: number,
  type: 'ACB' | 'MCCB' = 'ACB',
  /** Khoảng cách chữ CB bên phải (CB MPĐ: chừa chỗ cuộn cắt ST + tín hiệu relay) */
  textDx = 56
) {
  const L = TPL_LAYERS;
  const frame = type === 'MCCB' ? mccbFrame(inA) : acbFrame(inA);
  r.circle(x, 380, 3, L.THIETBI);
  r.circle(x, 337, 3, L.THIETBI);
  r.arc(x - 10, 358.5, 24, -62, 63, L.THIETBI);
  r.text(x + textDx, 410, 12, `${name}-4P`, L.TEXT, { at: A.MiddleLeft });
  r.text(x + textDx, 387, 12, `${frame}AF/${inA}AT`, L.TEXT, { at: A.MiddleLeft });
  r.text(x + textDx, 366, 12, `${icu}kA`, L.TEXT, { at: A.MiddleLeft });
}

function drawGeneratorIncomer(
  r: Recorder,
  x: number,
  gen: MsbCalculationResult['generator'],
  index: number,
  fromSync?: string,
  atsJoinX?: number
) {
  const L = TPL_LAYERS;
  if (fromSync) {
    // Nguồn dự phòng từ tủ hòa đồng bộ dùng chung (tờ riêng)
    r.text(x, 870, 15, `TỪ TỦ HÒA ĐỒNG BỘ ${fromSync}`, L.TEXT, { at: A.MiddleCenter });
    r.text(x, 850, 15, `FROM ${fromSync} (${gen.unitCount} x ${gen.unitKva}kVA)`, L.TEXT, { at: A.MiddleCenter });
    r.pline([[x - 9, 820], [x, 803], [x + 9, 820]], L.CABLE);
    r.line(x, 830, x, 754, L.CABLE);
  } else {
    r.text(x, 870, 15, `GENERATOR ${gen.totalGenKva}kVA`, L.TEXT, { at: A.MiddleCenter });
    r.text(
      x,
      850,
      15,
      gen.unitCount > 1 ? `(${gen.unitCount} x ${gen.unitKva}kVA · STANDBY)` : '(STANDBY)',
      L.TEXT,
      { at: A.MiddleCenter }
    );
    r.circle(x, 790, 36, L.THIETBI);
    r.text(x, 790, 17, 'GENS', L.TEXT, { at: A.MiddleCenter });
  }
  r.line(x, 754, x, 383, L.CABLE);
  const cableLabel = gen.requiresSyncPanel ? gen.syncCableLabel : gen.unitCableLabel;
  const cableRes = gen.requiresSyncPanel ? gen.syncCable : gen.unitCable;
  const cab = splitCableLabel(cableLabel || '', cableRes?.peSectionMm2, undefined);
  r.text(x + 12, 633, 12, cab.main, L.TEXT, { at: A.MiddleLeft });
  r.text(x + 12, 612, 12, cab.pe, L.TEXT, { at: A.MiddleLeft });
  // CB phía MPĐ trong cặp liên động: chọn theo tải MPĐ (ACB khi ≥ 630A, nhỏ hơn dùng MCCB)
  const inA = gen.interlockGenBreakerInA;
  const genType = gen.interlockGenBreakerType === 'ACB' ? 'ACB' : 'MCCB';
  drawAcb(r, x, `${genType}.${index}`, inA, gen.interlockGenBreakerIcuKa, genType, 78);
  // Bảo vệ & đo lường giống phía MBA (kể cả cuộn cắt ST), vẽ sang phải (theo bản vẽ mẫu)
  drawMsbIncomerProtection(r, x, inA, 1, 3, gen.incomerRelays ?? 'BOTH');
  drawIncomerDrop(r, x, atsJoinX);
}

/**
 * ACB liên lạc nằm ngang trên thanh cái (theo bản vẽ mẫu: ACB.3 giữa phân đoạn không ưu tiên
 * và phân đoạn ưu tiên), có cuộn cắt ST nối tín hiệu FIRE ALARM.
 */
function drawBusCouplerAcb(r: Recorder, xc: number, name: string, frameA: number, inA: number, icu: number) {
  const L = TPL_LAYERS;
  r.circle(xc - 22, 0, 3, L.THIETBI);
  r.circle(xc + 22, 0, 3, L.THIETBI);
  r.arc(xc, 10, 24, -152, -27, L.THIETBI);
  r.text(xc, 96, 12, `${name}-4P`, L.TEXT, { at: A.MiddleCenter });
  r.text(xc, 76, 12, `${frameA}AF/${inA}AT`, L.TEXT, { at: A.MiddleCenter });
  r.text(xc, 56, 12, `${icu}kA`, L.TEXT, { at: A.MiddleCenter });
  // Cuộn cắt ST: mở ACB liên lạc khi có tín hiệu báo cháy (cắt toàn bộ phân đoạn không ưu tiên)
  r.line(xc, -14, xc, -22, L.THIETBI);
  r.rect(xc - 6.5, -35, xc + 6.5, -22, L.THIETBI);
  r.text(xc, -28.5, 7, 'ST', L.THIETBI, { at: A.MiddleCenter });
  r.line(xc, -35, xc, FIRE_ALARM_Y, L.FIRE);
}

/** Bảng diễn giải trạng thái ACB khi có máy phát dự phòng */
function drawAcbStateTable(
  r: Recorder,
  x: number,
  y: number,
  acbMain: string,
  acbGen: string,
  acbCoupler?: string,
  acbFire?: string,
  /** Gộp 1 ACB liên lạc: chỉ mở khi báo cháy (mất lưới vẫn đóng để MPĐ cấp tải ưu tiên) */
  couplerFireOnly = false
) {
  const L = TPL_LAYERS;
  const rows = couplerFireOnly
    ? [
        ['TRƯỜNG HỢP 1: MÁY BIẾN ÁP CÓ ĐIỆN', '1', '0', '1'],
        ['TRƯỜNG HỢP 2: MÁY BIẾN ÁP SỰ CỐ HOẶC MẤT ĐIỆN', '0', '1', '1'],
        ['TRƯỜNG HỢP 3: KHI CÓ TÍN HIỆU BÁO CHÁY', '1', '0', '0'],
        ['TRƯỜNG HỢP 4: BÁO CHÁY + MẤT ĐIỆN LƯỚI (MPĐ CHỈ CẤP TẢI PCCC)', '0', '1', '0'],
      ]
    : acbFire
    ? [
        ['TRƯỜNG HỢP 1: MÁY BIẾN ÁP CÓ ĐIỆN', '1', '0', '1', '1'],
        ['TRƯỜNG HỢP 2: MÁY BIẾN ÁP SỰ CỐ HOẶC MẤT ĐIỆN', '0', '1', '0', '1'],
        ['TRƯỜNG HỢP 3: KHI CÓ TÍN HIỆU BÁO CHÁY', '1', '0', '0', '0'],
        ['TRƯỜNG HỢP 4: BÁO CHÁY + MẤT ĐIỆN LƯỚI (MPĐ CHỈ CẤP TẢI PCCC)', '0', '1', '0', '0'],
      ]
    : acbCoupler
    ? [
        ['TRƯỜNG HỢP 1: MÁY BIẾN ÁP CÓ ĐIỆN', '1', '0', '1'],
        ['TRƯỜNG HỢP 2: MÁY BIẾN ÁP SỰ CỐ HOẶC MẤT ĐIỆN', '0', '1', '0'],
        ['TRƯỜNG HỢP 3: KHI CÓ TÍN HIỆU BÁO CHÁY', '1', '0', '0'],
      ]
    : [
        ['TRƯỜNG HỢP 1: MÁY BIẾN ÁP CÓ ĐIỆN', '1', '0'],
        ['TRƯỜNG HỢP 2: MÁY BIẾN ÁP SỰ CỐ HOẶC MẤT ĐIỆN', '0', '1'],
        ['TRƯỜNG HỢP 3: KHI CÓ TÍN HIỆU BÁO CHÁY (CẮT TẢI KHÔNG ƯU TIÊN - ST)', '-', '-'],
      ];
  const w1 = 520;
  const wc = 70;
  const rh = 22;
  const nc = acbFire ? 4 : acbCoupler ? 3 : 2;
  r.text(x + (w1 + nc * wc) / 2, y + 26, 12, 'DIỄN GIẢI TRẠNG THÁI ACB', L.ETEXT, { at: A.MiddleCenter });
  const hdr = acbFire
    ? ['', acbMain, acbGen, acbCoupler ?? '', acbFire]
    : acbCoupler
      ? ['', acbMain, acbGen, acbCoupler]
      : ['', acbMain, acbGen];
  const all = [hdr, ...rows];
  all.forEach((row, i) => {
    const yt = y - i * rh;
    const yb = yt - rh;
    r.rect(x, yb, x + w1, yt, L.ETEXT);
    r.text(x + 8, (yt + yb) / 2, 10, row[0], L.ETEXT, { at: A.MiddleLeft });
    for (let c = 0; c < nc; c++) {
      r.rect(x + w1 + c * wc, yb, x + w1 + (c + 1) * wc, yt, L.ETEXT);
      r.text(x + w1 + wc * (c + 0.5), (yt + yb) / 2, 10, row[c + 1], L.ETEXT, { at: A.MiddleCenter });
    }
  });
  const yLegend = y - all.length * rh - 16;
  r.text(x, yLegend, 10, 'KÝ HIỆU 1 - TRẠNG THÁI ACB ĐÓNG MẠCH', L.ETEXT, { at: A.MiddleLeft });
  r.text(x, yLegend - 18, 10, 'KÝ HIỆU 0 - TRẠNG THÁI ACB NGẮT MẠCH', L.ETEXT, { at: A.MiddleLeft });
}

const STD_CB = [16, 20, 25, 32, 40, 50, 63, 80, 100, 125, 160, 200, 250, 320, 400, 500, 630, 800];

/**
 * Ngăn tụ bù riêng: CB tổng lấy từ thanh cái MSB → thanh cái tụ bù; bộ điều khiển APFR;
 * mỗi cấp gồm MCCB – bộ lọc sóng hài – contactor – tụ bù 3 pha. Các cấp giống nhau vẽ 2 nhánh
 * đại diện nối nét đứt "xN SET".
 */
function drawCapacitorPanel(
  r: Recorder,
  xc: number,
  cap: MsbCalculationResult['capacitor'],
  reactor: 'NONE' | '7_PERCENT' | '14_PERCENT'
) {
  const L = TPL_LAYERS;
  const steps = Math.max(1, cap.recommendedSteps);
  const stepKvar = cap.stepSizeKvar;
  const stepI = (stepKvar * 1000) / (Math.sqrt(3) * 440);
  const stepCb = STD_CB.find((a) => a >= stepI * 1.43) ?? Math.ceil(stepI * 1.43);
  const stepIcu = Math.min(36, Math.max(25, cap.breakerIcuKa));
  const stepContactor = STD_CB.find((a) => a >= stepI * 1.35) ?? Math.ceil(stepI * 1.35);
  const busY = -335;
  const branchXs = steps >= 2 ? [xc - 310, xc - 145] : [xc - 145];

  // CB tổng ngăn tụ bù từ thanh cái MSB
  r.line(xc, 0, xc, Y.cbTop, L.DAY);
  drawCb(r, xc, Y.cbTop, Y.cbBot);
  r.text(xc + 12, -44, 13, cap.breakerInA > 630 ? 'ACB' : 'MCCB', L.TEXT, { at: A.MiddleLeft });
  r.text(xc + 12, -62, 13, `3P-${cap.breakerInA}A`, L.TEXT, { at: A.MiddleLeft });
  r.text(xc + 12, -80, 13, `${cap.breakerIcuKa}kA`, L.TEXT, { at: A.MiddleLeft });
  r.line(xc, Y.cbBot - 3, xc, busY, L.DAY);
  const cab = splitCableLabel(cap.cableLabel, undefined, undefined);
  r.text(xc - 16, -185, 11, cab.main, L.TEXT, { at: A.MiddleCenter, rot: 90 });

  // Bộ điều khiển APFR lấy tín hiệu CT trên lộ tổng
  drawCt(r, xc + 8, -298, 7);
  r.rect(xc + 30, -310, xc + 96, -286, L.THIETBI);
  r.text(xc + 63, -298, 13, 'APFR', L.TEXT, { at: A.MiddleCenter });
  r.line(xc + 15, -298, xc + 30, -298, L.THIETBI);

  // Thanh cái tụ bù
  const busL = branchXs[0] - 30;
  r.pline(
    [
      [busL, busY],
      [xc + 10, busY],
    ],
    L.DAY,
    { w: BUS_W * 0.7 }
  );
  r.text(busL, busY + 12, 12, `APFR: ${cap.installedKvar}kVAr - 440V · ${steps} CẤP`, L.TEXT, { at: A.BottomLeft });

  const coilTop = busY - 110;
  const ctTop = reactor !== 'NONE' ? busY - 180 : busY - 120;
  const capTop = ctTop - 60;
  branchXs.forEach((xb) => {
    r.line(xb, busY, xb, busY - 30, L.DAY);
    drawCb(r, xb, busY - 30, busY - 60);
    r.text(xb + 10, busY - 30, 13, 'MCCB', L.TEXT, { at: A.MiddleLeft });
    r.text(xb + 10, busY - 47, 13, `3P-${stepCb}A`, L.TEXT, { at: A.MiddleLeft });
    r.text(xb + 10, busY - 64, 13, `${stepIcu}kA`, L.TEXT, { at: A.MiddleLeft });
    let y = busY - 63;
    if (reactor !== 'NONE') {
      r.line(xb, y, xb, coilTop, L.DAY);
      for (let i = 0; i < 3; i++) r.arc(xb, coilTop - 6 - i * 12, 6, -90, 90, L.THIETBI);
      r.text(xb - 12, coilTop - 18, 12, `BỘ LỌC\\PSÓNG HÀI ${reactor === '7_PERCENT' ? '7%' : '14%'}`, L.TEXT, {
        at: A.MiddleRight,
      });
      y = coilTop - 36;
    }
    // Contactor: tiếp điểm thường mở
    r.line(xb, y, xb, ctTop, L.DAY);
    r.circle(xb, ctTop - 3, 3, L.THIETBI);
    r.line(xb, ctTop - 6, xb, ctTop - 14, L.THIETBI);
    r.line(xb - 9, ctTop - 14, xb + 9, ctTop - 14, L.THIETBI);
    r.line(xb, ctTop - 20, xb, ctTop - 30, L.THIETBI);
    r.circle(xb, ctTop - 33, 3, L.THIETBI);
    r.text(xb - 12, ctTop - 18, 12, `CONTACTOR\\P3P-${stepContactor}A`, L.TEXT, { at: A.MiddleRight });
    r.line(xb, ctTop - 36, xb, capTop, L.DAY);
    // Tụ bù 3 pha đấu tam giác
    r.pline(
      [
        [xb, capTop],
        [xb - 22, capTop - 36],
        [xb + 22, capTop - 36],
      ],
      L.EQUIP,
      { closed: true }
    );
    r.line(xb - 3, capTop - 41, xb - 3, capTop - 31, L.EQUIP);
    r.line(xb + 3, capTop - 41, xb + 3, capTop - 31, L.EQUIP);
    r.text(xb, capTop - 58, 13, `TỤ BÙ\\P${stepKvar}kVAr`, L.TEXT, { at: A.TopCenter });
  });
  if (branchXs.length === 2) {
    r.line(branchXs[0] + 26, capTop - 22, branchXs[1] - 26, capTop - 22, L.DAY, { lt: 'DASHED' });
    r.text((branchXs[0] + branchXs[1]) / 2, capTop - 12, 13, `x${steps} SET`, L.TEXT, { at: A.BottomCenter });
  }
  // Mạch điều khiển APFR → contactor
  r.pline(
    [
      [xc + 63, -310],
      [xc + 63, ctTop - 18],
      [branchXs[branchXs.length - 1] + 9, ctTop - 18],
    ],
    L.THIETBI,
    { lt: 'DASHED' }
  );

  // Khung ngăn tụ bù & tiêu đề
  const encBottom = capTop - 105;
  r.rect(busL - 110, encBottom, xc + 110, -262, L.FRAME, { color: Colors.Red, lt: 'DASHED' });
  r.text(busL - 100, -280, 17, `CAPACITOR PANEL ${cap.installedKvar}kVAr`, L.TEXT, { at: A.MiddleLeft });
}
// ---------------- Lập danh sách tờ ----------------

export interface TemplateSldSheet {
  title: string;
  rec: Recorder;
}

interface PanelJob {
  panel: DistributionNode;
  res?: CalculatedNodeResult;
  msbUnit: MsbUnit;
  msbCalc?: MsbCalculationResult;
  sub: SubstationUnit;
  subCalc?: SubstationCalculationResult;
  isMsb: boolean;
  parentCode?: string;
  feederNoInParent?: number;
  /** Điện áp dây hệ thống (V) — ghi dưới tên tủ */
  lineV: number;
}

function collectPanelJobs(
  project: Project,
  calc: SystemCalculationResult,
  filterSubstationId: string
): PanelJob[] {
  const jobs: PanelJob[] = [];
  const subs = ensureProjectSubstations(project).filter(
    (s) => filterSubstationId === 'ALL' || s.id === filterSubstationId
  );
  for (const sub of subs) {
    const subCalc = calc.substations.find((s) => s.substationId === sub.id);
    for (const msbUnit of sub.msbs) {
      const msbCalc = calc.msbsById[msbUnit.id];
      const visit = (node: DistributionNode, parent?: DistributionNode) => {
        if (node.children.length === 0) return;
        jobs.push({
          panel: node,
          res: calc.nodesById[node.id],
          msbUnit,
          msbCalc,
          sub,
          subCalc,
          isMsb: node.id === msbUnit.rootMsb.id,
          parentCode: parent?.code,
          feederNoInParent: parent ? parent.children.indexOf(node) + 1 : undefined,
          lineV: project.settings.voltageLineV || 380,
        });
        for (const ch of node.children) if (ch.kind !== 'LOAD') visit(ch, node);
      };
      visit(msbUnit.rootMsb);
    }
  }
  return jobs;
}

/**
 * Kiểu đo lường / bảo vệ đầu vào tủ nhánh (bảng quy tắc đã thống nhất):
 *  - Tủ MDB hoặc CB tổng là ACB: đèn pha + MCT → MM + relay OC/EF – OV/UV/PF (qua PCT).
 *  - Tủ DB / DB-MCC, CB tổng MCCB: đèn pha + Vôn kế (VS) + Ampe kế (AS qua MCT), không relay.
 * Relay có thể chọn tay ở từng tủ (node.incomerRelay): không dùng / ELR qua ZCT / OC/EF qua PCT.
 */
export function subIncomerStyle(
  panelKind: NodeKind,
  breakerType: string,
  relayMode?: IncomerRelayMode
): { meter: 'MM' | 'VA'; relay: IncomerRelay } {
  const big = panelKind === 'MDB' || breakerType === 'ACB';
  return { meter: big ? 'MM' : 'VA', relay: resolveIncomerRelay(panelKind, breakerType, relayMode) };
}

/** Công tắc chọn (VS/AS): vòng tròn nhỏ có gạch chéo */
function drawSelector(r: Recorder, x: number, y: number, label: string) {
  const L = TPL_LAYERS;
  r.circle(x, y, 5, L.THIETBI);
  r.line(x - 6, y - 6, x + 6, y + 6, L.THIETBI);
  r.text(x, y + 8, 9, label, L.TEXT, { at: A.BottomCenter });
}

/**
 * Đầu vào tủ nhánh theo bản vẽ mẫu (MDB-F1 / F1-OSD-MAU-01A): mũi tên "FROM …", cáp, đèn báo pha qua
 * cầu chì, MCT + đồng hồ (MM hoặc V/A), CB tổng (ACB kèm relay qua PCT), SPD qua MCCB cạnh CB tổng.
 * Trả về hoành độ mép phải lớn nhất của phần vẽ (để nới khung tủ).
 */
function drawSubPanelIncomer(r: Recorder, x: number, job: PanelJob, spd: CalculatedNodeResult['spd']): number {
  const L = TPL_LAYERS;
  const { panel, res } = job;
  const from = `FROM ${job.parentCode ?? ''}${job.feederNoInParent ? ` (LỘ ${job.feederNoInParent})` : ''}`;
  r.text(x, 830, 17, from, L.TEXT, { at: A.BottomCenter });
  r.solid(
    [
      [x - 9, 822],
      [x + 9, 822],
      [x, 798],
    ],
    L.EQUIP
  );
  r.line(x, 798, x, 333, L.CABLE);
  let rightMost = x + 170;
  if (!res) return rightMost;
  const type = breakerTypeText(res);
  const inA = res.selectedBreakerInA;
  const style = subIncomerStyle(panel.kind, type, panel.incomerRelay);
  const cab = splitCableLabel(res.cableLabel, res.peSectionMm2, panel.cable?.lengthM);
  // Cáp chống cháy (tủ cấp tải PCCC) → chữ đỏ như trên tờ tủ cấp trên
  const inColor = isRedCableText(res) ? PRIORITY_CABLE_ACI : undefined;
  r.text(x - 57, 650, 15, cab.main, L.TEXT, { at: A.MiddleCenter, rot: 90, color: inColor });
  r.text(x - 29, 650, 15, cab.pe, L.TEXT, { at: A.MiddleCenter, rot: 90, color: inColor });

  // Đèn báo pha R-Y-B qua cầu chì
  const fuseOut = drawPhaseLamps(r, x, 445, 1, '3x5A');
  drawJunction(r, fuseOut, 445);

  // MCT + đồng hồ
  drawCt(r, x - 4, 385, 10);
  r.text(x - 22, 395, 11, 'MCT', L.TEXT, { at: A.MiddleRight });
  r.text(x - 22, 377, 11, `${inA}/5A`, L.TEXT, { at: A.MiddleRight });
  if (style.meter === 'MM') {
    r.rect(x + 110, 372, x + 150, 398, L.THIETBI);
    r.text(x + 130, 385, 12, 'MM', L.TEXT, { at: A.MiddleCenter });
    r.line(x + 6, 385, x + 110, 385, L.THIETBI);
    r.pline(
      [
        [fuseOut, 445],
        [fuseOut, 415],
        [x + 130, 415],
        [x + 130, 398],
      ],
      L.THIETBI
    );
  } else {
    // Vôn kế qua công tắc chọn VS (áp lấy sau cầu chì), Ampe kế qua AS (dòng từ MCT)
    r.pline(
      [
        [fuseOut, 445],
        [fuseOut, 415],
        [x + 87, 415],
      ],
      L.THIETBI
    );
    drawSelector(r, x + 92, 415, 'VS');
    r.line(x + 97, 415, x + 112, 415, L.THIETBI);
    r.circle(x + 122, 415, 10, L.THIETBI);
    r.text(x + 122, 415, 11, 'V', L.TEXT, { at: A.MiddleCenter });
    r.line(x + 6, 385, x + 87, 385, L.THIETBI);
    drawSelector(r, x + 92, 385, 'AS');
    r.line(x + 97, 385, x + 112, 385, L.THIETBI);
    r.circle(x + 122, 385, 10, L.THIETBI);
    r.text(x + 122, 385, 11, 'A', L.TEXT, { at: A.MiddleCenter });
  }

  // CB tổng: chữ bên phải (bên trái dành cho relay)
  drawCb(r, x, 330, 270);
  r.text(x + 28, 320, 15, `${type}-${breakerPoles(panel, type)}`, L.TEXT, { at: A.MiddleLeft });
  r.text(x + 28, 300, 15, res.breakerIrA ? `${inA}A Ir=${res.breakerIrA}A` : `${inA}A`, L.TEXT, { at: A.MiddleLeft });
  r.text(x + 28, 280, 15, `${res.selectedBreakerIcuKa}kA`, L.TEXT, { at: A.MiddleLeft });
  r.line(x, 267, x, 0, L.DAY);

  if (style.relay !== 'NONE') {
    // Cảm biến (PCT hoặc ZCT) → relay → tác động cắt CB tổng
    if (style.relay === 'ELR') {
      // Biến dòng thứ tự không ZCT ôm cả 3 pha + N
      r.circle(x, 240, 10, L.THIETBI);
      r.text(x + 16, 240, 11, 'ZCT', L.TEXT, { at: A.MiddleLeft });
    } else {
      drawCt(r, x - 4, 240, 10);
      r.text(x + 16, 240, 11, 'PCT', L.TEXT, { at: A.MiddleLeft });
    }
    r.rect(x - 150, 285, x - 50, 315, L.THIETBI);
    r.text(x - 100, 300, style.relay === 'ELR' ? 13 : 10, style.relay === 'ELR' ? 'ELR' : 'OC/EF\\POV/UV/PF', L.TEXT, {
      at: A.MiddleCenter,
    });
    r.line(x - 50, 300, x - 10, 300, L.THIETBI);
    r.solid(
      [
        [x - 2, 300],
        [x - 11, 304.5],
        [x - 11, 295.5],
      ],
      L.THIETBI
    );
    r.pline(
      [
        [x - (style.relay === 'ELR' ? 10 : 14), 240],
        [x - 100, 240],
        [x - 100, 285],
      ],
      L.THIETBI
    );
  }

  if (spd) {
    // SPD qua MCCB bảo vệ, nằm ngang bên phải đường vào
    const y = 200;
    drawJunction(r, x, y);
    r.line(x, y, x + 67, y, L.DAY);
    r.circle(x + 70, y, 3, L.THIETBI);
    r.circle(x + 114, y, 3, L.THIETBI);
    r.arc(x + 92, y + 10, 24, -152, -27, L.THIETBI);
    r.text(x + 92, y + 22, 11, `MCCB ${spd.backupInA}A`, L.TEXT, { at: A.BottomCenter });
    r.line(x + 117, y, x + 150, y, L.DAY);
    r.rect(x + 150, y - 11, x + 200, y + 11, L.THIETBI);
    r.text(x + 175, y, 12, '> <', L.TEXT, { at: A.MiddleCenter });
    r.line(x + 200, y, x + 225, y, L.DAY);
    r.line(x + 225, y - 12, x + 225, y + 12, L.THIETBI);
    r.line(x + 231, y - 8, x + 231, y + 8, L.THIETBI);
    r.line(x + 237, y - 4, x + 237, y + 4, L.THIETBI);
    const t = spd.type === 'T1+T2' ? 'TYPE 1+2' : spd.type === 'T2' ? 'TYPE 2' : 'TYPE 3';
    const lines = [
      `SPD ${spd.poles} ${t}`,
      spd.iimpKa ? `Iimp = ${spd.iimpKa}kA (10/350µs)` : `In = ${spd.inKa}kA (8/20µs)`,
      `Imax = ${spd.imaxKa}kA (8/20µs)`,
    ];
    lines.forEach((s, i) => r.text(x + 150, 262 - i * 16, 11, s, L.TEXT, { at: A.MiddleLeft }));
    rightMost = Math.max(rightMost, x + 320);
  }
  return rightMost;
}

function buildPanelSheets(job: PanelJob, calc: SystemCalculationResult): TemplateSldSheet[] {
  const L = TPL_LAYERS;
  const { panel, res, msbCalc, sub, subCalc, isMsb } = job;
  const genEnabled = Boolean(msbCalc?.generator.enabled);
  // Tách thanh cái ưu tiên (ACB liên lạc): lộ không ưu tiên bên trái, lộ ưu tiên bên phải cạnh ACB MBA/MPĐ
  const coupler = isMsb && genEnabled ? msbCalc?.generator.busCoupler : undefined;
  // Tách thêm phân đoạn PCCC: không ưu tiên | ACB.3 | PCCC + ACB MBA / MPĐ | ACB.4 | ưu tiên (cắt khi cháy)
  const fireCoupler = coupler ? msbCalc?.generator.fireCoupler : undefined;
  const prioOnlyIds = new Set(fireCoupler?.priorityLineIds ?? []);
  // Gộp 1 ACB (MSB không có lộ không ưu tiên): [tủ bù + lộ ưu tiên] ─ ACB.3 (cắt khi cháy) ─ [PCCC + nguồn]
  const merged = Boolean(fireCoupler?.merged);
  const ordered = merged
    ? [
        ...panel.children.filter((c) => prioOnlyIds.has(c.id)),
        ...panel.children.filter((c) => !prioOnlyIds.has(c.id)),
      ]
    : coupler
    ? [
        ...panel.children.filter((c) => !isPriorityNode(c)),
        ...panel.children.filter((c) => isPriorityNode(c) && !prioOnlyIds.has(c.id)),
        ...panel.children.filter((c) => isPriorityNode(c) && prioOnlyIds.has(c.id)),
      ]
    : panel.children;
  const columns: FeederColumn[] = ordered.map((ch, i) => ({
    kind: 'NODE',
    node: ch,
    res: calc.nodesById[ch.id],
    feederNo: i + 1,
  }));
  // Số cột bên trái ACB.3: lộ không ưu tiên — hoặc lộ ưu tiên (cắt khi cháy) khi gộp 1 ACB
  const nonPrioCount = merged ? prioOnlyIds.size : coupler ? ordered.filter((c) => !isPriorityNode(c)).length : 0;
  const fireSecCount = fireCoupler && !merged ? ordered.length - nonPrioCount - prioOnlyIds.size : 0;
  const hasCap = Boolean(isMsb && msbCalc?.capacitor.enabled && msbCalc.capacitor.installedKvar > 0);
  const slices: FeederColumn[][] = [];
  // Khi tách thanh cái: vẽ cả 2 phân đoạn trên một tờ (khung bản vẽ tự giãn theo nội dung)
  const perSheet = coupler ? Math.max(1, columns.length) : MAX_FEEDERS_PER_SHEET;
  for (let i = 0; i < columns.length; i += perSheet) {
    slices.push(columns.slice(i, i + perSheet));
  }
  if (slices.length === 0) slices.push([]);

  const ctx: SheetContext = { panelKind: panel.kind, gen: job.msbUnit.generator, compact: !isMsb };

  return slices.map((slice, sIdx) => {
    const r = new Recorder();
    const first = sIdx === 0;
    const spd = first && res?.spd ? res.spd : undefined;
    // Tọa độ cột: khi tách thanh cái chừa khe cho ACB liên lạc giữa 2 phân đoạn
    const splitHere = Boolean(coupler && first);
    const couplerX = splitHere
      ? nonPrioCount > 0
        ? FIRST_COL_X + (nonPrioCount - 1) * P + P * 0.75
        : FIRST_COL_X - P * 0.25
      : 0;
    const fireSplitHere = Boolean(splitHere && fireCoupler && !merged);
    // Phân đoạn PCCC: cột lộ PCCC rồi tới đầu vào MBA (xT) + MPĐ (xG); ACB.4 sau khoảng relay / đồng hồ MPĐ
    const lastFireX = fireSecCount > 0 ? couplerX + P * 0.75 + (fireSecCount - 1) * P : couplerX;
    const fireXT = lastFireX + P * 2;
    const fireCouplerX = fireXT + P * 3.2 + P * 2.1;
    const colX = slice.map((_, i) =>
      fireSplitHere && i >= nonPrioCount + fireSecCount
        ? fireCouplerX + P * 0.75 + (i - nonPrioCount - fireSecCount) * P
        : splitHere && i >= nonPrioCount
          ? couplerX + P * 0.75 + (i - nonPrioCount) * P
          : FIRST_COL_X + i * P
    );
    const lastColX = colX.length > 0 ? colX[colX.length - 1] : FIRST_COL_X;
    const cap = first && hasCap && msbCalc ? msbCalc.capacitor : undefined;
    // MSB: SPD là một nhánh bên trái thanh cái; tủ MDB/DB: SPD vẽ cạnh CB tổng đầu vào (theo mẫu)
    const spdLeft = isMsb ? spd : undefined;
    const spdIncomer = isMsb ? undefined : spd;
    const capX = spdLeft ? -270 : -190;
    const busLeft = cap ? capX - 50 : spdLeft ? -170 : -40;
    if (cap && msbCalc) drawCapacitorPanel(r, capX, cap, job.msbUnit.capacitor.detunedReactor);

    drawTableHeader(r, ctx.compact);
    slice.forEach((col, i) => drawFeederColumn(r, colX[i], col, ctx));

    // Lộ dự phòng không gian (chỉ ký hiệu CB, không số lộ / cáp) cuối thanh cái tủ MDB/DB
    const isLastSlice = sIdx === slices.length - 1;
    const spareCount = !isMsb && isLastSlice ? Math.max(1, Math.ceil(columns.length * SPARE_SPACE_RATIO)) : 0;
    const spareXs = Array.from({ length: spareCount }, (_, k) => lastColX + P * 0.85 + k * P * 0.55);
    if (spareXs.length > 0) {
      for (const sx of spareXs) {
        r.line(sx, 0, sx, Y.cbTop, L.DAY);
        drawCb(r, sx, Y.cbTop, Y.cbBot);
      }
      const bx1 = spareXs[0] - 25;
      const bx2 = spareXs[spareXs.length - 1] + 25;
      const by = -165;
      r.pline(
        [
          [bx1, by + 10],
          [bx1, by],
          [bx2, by],
          [bx2, by + 10],
        ],
        L.THIETBI
      );
      r.line((bx1 + bx2) / 2, by, (bx1 + bx2) / 2, by - 8, L.THIETBI);
      const pct = Math.round(SPARE_SPACE_RATIO * 100);
      r.text((bx1 + bx2) / 2, by - 14, 9, `DỰ PHÒNG KHÔNG GIAN ${pct}%\\PSPACE DỰ PHÒNG ${pct}%`, L.TEXT, {
        at: A.TopCenter,
      });
    }
    const contentLastX = spareXs.length > 0 ? spareXs[spareXs.length - 1] : lastColX;

    // Chú thích bộ khởi động (chỉ các loại có trên tờ)
    const startersHere = MOTOR_STARTERS.filter((s) =>
      slice.some((col) => col.kind === 'NODE' && starterOf(col.node) === s)
    );
    if (splitHere && merged && fireCoupler) {
      drawBusCouplerAcb(
        r,
        couplerX,
        'ACB.3',
        fireCoupler.breakerFrameA,
        fireCoupler.breakerInA,
        fireCoupler.breakerIcuKa
      );
      r.text((FIRST_COL_X + couplerX) / 2, 150, 12, 'PHÂN ĐOẠN ƯU TIÊN (CẮT KHI CHÁY)', L.ETEXT, { at: A.MiddleCenter });
      r.text(couplerX + P * 0.75, 150, 12, 'PHÂN ĐOẠN PCCC (MBA / MPĐ)', L.ETEXT, { at: A.MiddleLeft });
    } else if (splitHere && coupler) {
      drawBusCouplerAcb(r, couplerX, 'ACB.3', coupler.breakerFrameA, coupler.breakerInA, coupler.breakerIcuKa);
      if (nonPrioCount > 0) {
        r.text((FIRST_COL_X + couplerX) / 2, 150, 12, 'PHÂN ĐOẠN KHÔNG ƯU TIÊN', L.ETEXT, { at: A.MiddleCenter });
      }
      if (fireSplitHere && fireCoupler) {
        r.text(couplerX + P * 0.75, 150, 12, 'PHÂN ĐOẠN PCCC (MBA / MPĐ)', L.ETEXT, { at: A.MiddleLeft });
        drawBusCouplerAcb(
          r,
          fireCouplerX,
          'ACB.4',
          fireCoupler.breakerFrameA,
          fireCoupler.breakerInA,
          fireCoupler.breakerIcuKa
        );
        if (prioOnlyIds.size > 0) {
          r.text(fireCouplerX + P * 0.4, 150, 12, 'PHÂN ĐOẠN ƯU TIÊN\\P(CẮT KHI CHÁY)', L.ETEXT, { at: A.MiddleLeft });
        }
      } else {
        r.text(couplerX + P * 0.75, 150, 12, 'PHÂN ĐOẠN ƯU TIÊN (MBA / MPĐ)', L.ETEXT, { at: A.MiddleLeft });
      }
    }
    if (spdLeft && res) drawSpdColumn(r, -95, res);

    // Đường tín hiệu FIRE ALARM chung nối các cuộn cắt ST
    const stXs = slice
      .map((col, i) => (col.kind === 'NODE' && col.res?.fireShuntTrip ? colX[i] + 24.5 : null))
      .filter((v): v is number => v !== null);
    if (splitHere) stXs.push(couplerX);
    if (fireSplitHere) stXs.push(fireCouplerX);
    if (stXs.length > 0) {
      const xDown = FIRST_COL_X - P / 2 - 10;
      r.line(xDown, FIRE_ALARM_Y, Math.max(...stXs), FIRE_ALARM_Y, L.FIRE);
      // Tín hiệu báo cháy đi ra ngoài khung tủ (viền dưới y = -242), chữ ghi dưới khung — không đè nét
      r.line(xDown, FIRE_ALARM_Y, xDown, -272, L.FIRE);
      r.pline(
        [
          [xDown - 6, -272],
          [xDown + 6, -272],
          [xDown, -282],
        ],
        L.FIRE,
        { closed: true }
      );
      r.text(xDown, -296, 10, 'FIRE ALARM', L.TEXT, { at: A.MiddleCenter });
      r.text(xDown, -312, 8, `ST: ${stXs.length} lộ cắt khi báo cháy`, L.TEXT, { at: A.MiddleCenter });
    }

    let busRight = contentLastX + (spareXs.length > 0 ? P * 0.45 : P * 0.75);
    /** Mép phải khung tủ (có thể rộng hơn thanh cái khi đầu vào có SPD) */
    let encRightExtra = 0;
    const titleSuffix = slices.length > 1 ? ` (PHẦN ${sIdx + 1}/${slices.length})` : '';

    if (isMsb && first) {
      const xT = fireSplitHere ? fireXT : lastColX + P * 2;
      const xG = xT + P * 3.2;
      const xmid = (xT + xG) / 2;
      const isAts = !!(genEnabled && msbCalc && msbCalc.generator.atsInterlockType !== 'ACB_INTERLOCK');
      drawTransformerIncomer(r, xT, sub, subCalc, 1, isAts ? xmid - 22 : undefined);
      busRight = xT + P * 0.9;
      if (genEnabled && msbCalc) {
        drawGeneratorIncomer(
          r,
          xG,
          msbCalc.generator,
          2,
          calc.sharedSync?.outputs.some((o) => o.msbId === job.msbUnit.id && o.breakerLabel !== '—') ? calc.sharedSync.code : undefined,
          isAts ? xmid + 22 : undefined
        );
        // chừa chỗ cho relay / Power Meter vẽ bên phải đầu vào MPĐ
        busRight = fireSplitHere ? Math.max(fireCouplerX + P * 1.6, lastColX + P * 0.75) : xG + P * 1.65;
        const xm = xmid;
        /** điểm cuối cáp tín hiệu MPĐ (bộ liên động / bộ điều khiển ATS) */
        let linkTop = 359;
        if (isAts) {
          // Chuyển nguồn ATS (theo bản vẽ mẫu): 2 đầu vào rẽ vào tiếp điểm 0 / 1, lưỡi dao xuống thanh cái
          const g = msbCalc.generator;
          drawAtsSwitch(r, xm, `ATS-${g.atsRatingA}A (${g.atsInterlockType === 'ATS_3P' ? '3P' : '4P'})`);
          linkTop = ATS_CONTACT_Y + 50;
        } else {
          // 2 ACB / MCCB khóa liên động cơ-điện
          r.line(xT + 8, 359, xG - 8, 359, L.CABLE, { lt: 'DASHED' });
          r.text(xm, 346, 10, 'M&E INTERLOCK', L.TEXT, { at: A.MiddleCenter });
        }
        // Cáp tín hiệu từ MPĐ về bộ liên động / bộ điều khiển ATS
        r.pline(
          [
            [xG - 14, 754],
            [xG - 14, 400],
            [xm, 400],
            [xm, linkTop],
          ],
          L.CABLE,
          { lt: 'DASHED' }
        );
        r.text((xT + xG) / 2 + 10, 410, 10, 'SIGNAL CABLE', L.TEXT, { at: A.BottomLeft });
        if (splitHere && !merged) {
          // Liên động ACB liên lạc với cặp ACB MBA / MPĐ (theo mẫu)
          // ATS: tín hiệu lấy từ bộ điều khiển ATS, đi lệch khỏi lưỡi dao
          const xs = isAts ? xm + (couplerX > xm ? 45 : -45) : xm;
          r.pline(
            [
              ...(isAts ? ([[xm, linkTop], [xs, linkTop]] as [number, number][]) : []),
              [xs, isAts ? linkTop : 359],
              [xs, 40],
              [couplerX, 40],
              [couplerX, 12],
            ],
            L.CABLE,
            { lt: 'DASHED' }
          );
          r.text(couplerX + 8, 30, 10, isAts ? 'ATS CONTROL' : 'M&E INTERLOCK', L.TEXT, { at: A.MiddleLeft });
        }
        drawAcbStateTable(
          r,
          // mép phải bảng chừa chỗ cho chữ cáp MBA (căn phải sát đường vào xT, dài ~260)
          Math.min(FIRST_COL_X - P / 2, xT - 290 - (520 + (splitHere ? (fireSplitHere ? 4 : 3) : 2) * 70)),
          700,
          'ACB.1',
          `${msbCalc.generator.interlockGenBreakerType === 'ACB' ? 'ACB' : 'MCCB'}.2`,
          splitHere ? 'ACB.3' : undefined,
          fireSplitHere ? 'ACB.4' : undefined,
          merged
        );
      }
      if (msbCalc) {
        r.text(xT + 20, -22, 12, `TC: ${msbCalc.busbar.label}`, L.ETEXT, { at: A.MiddleLeft });
      }
    } else if (first) {
      // Đầu vào tủ nhánh: cáp & CB từ tủ cấp trên
      const xIn = contentLastX + (spareXs.length > 0 ? P * 1.3 : P * 1.6);
      busRight = xIn + P * 0.75;
      encRightExtra = drawSubPanelIncomer(r, xIn, job, spdIncomer) - busRight;
    } else {
      r.text(busRight, 60, 15, `NỐI TIẾP THANH CÁI ${panel.code} (PHẦN ${sIdx}/${slices.length})`, L.ETEXT, {
        at: A.MiddleRight,
      });
    }

    // Thanh cái & khung tủ (tách 2 phân đoạn tại ACB liên lạc)
    const busSegs: [number, number][] = fireSplitHere
      ? [
          [busLeft, couplerX - 25],
          [couplerX + 25, fireCouplerX - 25],
          [fireCouplerX + 25, busRight],
        ]
      : splitHere
        ? [
            [busLeft, couplerX - 25],
            [couplerX + 25, busRight],
          ]
        : [[busLeft, busRight]];
    for (const [a, b] of busSegs) {
      if (b - a < 1) continue;
      r.pline(
        [
          [a, 0],
          [b, 0],
        ],
        L.DAY,
        { w: BUS_W }
      );
    }
    const encTop = Math.max(
      isMsb && first ? MSB_ENC_TOP : first ? SUB_INCOMER_ENC_TOP : 120,
      startersHere.length > 0 ? 150 + startersHere.length * 28 : 0
    );
    const encLeft = busLeft - 30;
    r.rect(encLeft, -242, busRight + 30 + Math.max(0, encRightExtra), encTop, L.FRAME, {
      color: Colors.Red,
      lt: 'DASHED',
    });
    // Tên tủ & điện áp: góc trên bên trái trong khung tủ
    r.text(encLeft + 16, encTop - 24, 19, panel.code, L.TEXT, { at: A.MiddleLeft });
    r.text(encLeft + 16, encTop - 48, 15, `(${job.lineV}V)`, L.TEXT, { at: A.MiddleLeft });
    // Tiếp địa vỏ tủ: mép trái khung
    r.line(encLeft, -200, encLeft - 22, -200, L.THIETBI);
    drawEarth(r, encLeft - 22, -200);
    r.text(encLeft - 30, -232, 12, 'E', L.TEXT, { at: A.MiddleRight });
    // Bảng chú thích bộ khởi động
    startersHere.forEach((s, i) => {
      const ly = encTop - 100 - i * 28;
      const lx = FIRST_COL_X - P / 2 + 10;
      r.rect(lx, ly - 11, lx + 48, ly + 11, L.THIETBI);
      r.text(lx + 24, ly, 12, MOTOR_STARTER_INFO[s].tag, L.TEXT, { at: A.MiddleCenter });
      r.text(lx + 60, ly, 12, MOTOR_STARTER_INFO[s].legend, L.TEXT, { at: A.MiddleLeft });
    });
    if (res) {
      // Dòng thông số tủ: dưới tên tủ, góc trên bên trái trong khung
      r.text(
        encLeft + 16,
        encTop - 72,
        12,
        `${panel.code}: P = ${fmt(res.activePowerKw)} kW · Ib = ${fmt(res.designCurrentA, 1)} A · Ik3 = ${fmt(res.ik3MaxKa)} kA · ΔU = ${fmt(res.cumulativeDropPercent)}%`,
        L.ETEXT,
        { at: A.MiddleLeft }
      );
    }

    const title = `SƠ ĐỒ NGUYÊN LÝ ${isMsb ? 'TỦ ĐIỆN TỔNG' : 'TỦ ĐIỆN'} ${panel.code}${titleSuffix}`;
    return { title, rec: r };
  });
}

/** Tách nhãn CB "ACB 3P 2500A (50kA)" → loại, In, Icu */
function parseBreakerLabel(label: string): { type: 'ACB' | 'MCCB'; inA: number; icu: number } {
  const m = /(ACB|MCCB)\b.*?\b(\d+)A\s*\(([\d.]+)kA\)/.exec(label || '');
  return m
    ? { type: m[1] as 'ACB' | 'MCCB', inA: Number(m[2]), icu: Number(m[3]) }
    : { type: 'ACB', inA: 0, icu: 0 };
}

/** ACB/MCCB đứng tại cao độ yc (tâm), chữ ghi bên phải */
function drawBreakerAt(r: Recorder, x: number, yc: number, name: string, b: { type: 'ACB' | 'MCCB'; inA: number; icu: number }) {
  const L = TPL_LAYERS;
  const frame = b.type === 'MCCB' ? mccbFrame(b.inA) : acbFrame(b.inA);
  r.circle(x, yc + 21.5, 3, L.THIETBI);
  r.circle(x, yc - 21.5, 3, L.THIETBI);
  r.arc(x - 10, yc, 24, -62, 63, L.THIETBI);
  r.text(x + 40, yc + 24, 12, `${b.type}(${name})-4P`, L.TEXT, { at: A.MiddleLeft });
  r.text(x + 40, yc + 4, 12, `${frame}AF/${b.inA}AT`, L.TEXT, { at: A.MiddleLeft });
  r.text(x + 40, yc - 16, 12, `${b.icu}kA`, L.TEXT, { at: A.MiddleLeft });
}

/** 4xPCT → relay EF/OC và/hoặc UV/OV (áp qua cầu chì), cuộn cắt ST nối vào CB (theo bản vẽ mẫu tủ hòa) */
function drawPctRelay(
  r: Recorder,
  x: number,
  yCt: number,
  yCb: number,
  inA: number,
  relays: ProtectionRelaySet = 'EF_OC'
) {
  const L = TPL_LAYERS;
  const up = yCb > yCt ? 1 : -1;
  const names = relays === 'BOTH' ? ['EF/OC', 'UV/OV'] : relays === 'UV_OV' ? ['UV/OV'] : ['EF/OC'];
  const boxes: [number, number][] = [
    [60, 135],
    [148, 223],
  ];
  const centers = names.map((_, i) => (boxes[i][0] + boxes[i][1]) / 2);
  names.forEach((nm, i) => {
    r.rect(x + boxes[i][0], yCt - 13, x + boxes[i][1], yCt + 13, L.THIETBI);
    r.text(x + centers[i], yCt, 14, nm, L.TEXT, { at: A.MiddleCenter });
  });
  if (names.length > 1) r.line(x + 135, yCt, x + 148, yCt, L.THIETBI);
  if (names.includes('EF/OC')) {
    drawCt(r, x - 4, yCt, 11);
    r.text(x - 30, yCt + 8, 12, '4xPCT', L.TEXT, { at: A.MiddleRight });
    r.text(x - 30, yCt - 10, 12, `${inA}A/5A`, L.TEXT, { at: A.MiddleRight });
    r.line(x + 7, yCt, x + 60, yCt, L.THIETBI);
  }
  const uvIdx = names.indexOf('UV/OV');
  if (uvIdx >= 0) {
    // Áp cho relay UV/OV qua cầu chì 3x5A (phía đối diện CB)
    const yV = yCt - up * 30;
    drawJunction(r, x, yV);
    r.line(x, yV, x + 20, yV, L.THIETBI);
    drawFuseH(r, x + 20, x + 52, yV, '3x5A');
    r.pline([[x + 52, yV], [x + centers[uvIdx], yV], [x + centers[uvIdx], yCt - up * 13]], L.THIETBI);
  }
  // Relay → cuộn cắt ST của CB (nét đứt, đi phía trên các ô relay)
  const yJ = yCt + up * 28;
  centers.forEach((c) => r.line(x + c, yCt + up * 13, x + c, yJ, L.THIETBI, { lt: 'DASHED' }));
  r.pline([[x + centers[0], yJ], [x + Math.max(173, centers[centers.length - 1]), yJ]], L.THIETBI, { lt: 'DASHED' });
  r.line(x + 173, yJ, x + 173, yCb - up * 10, L.THIETBI, { lt: 'DASHED' });
  r.rect(x + 160, yCb - 10, x + 186, yCb + 10, L.THIETBI);
  r.text(x + 173, yCb, 10, 'ST', L.THIETBI, { at: A.MiddleCenter });
}

/** Đồng hồ đa năng qua MCT (kWh, A, V, PF) + kết nối BMS */
function drawMultiMeter(r: Recorder, x: number, yCt: number, inA: number) {
  const L = TPL_LAYERS;
  drawCt(r, x - 4, yCt, 11);
  r.text(x - 30, yCt + 8, 12, '3xMCT', L.TEXT, { at: A.MiddleRight });
  r.text(x - 30, yCt - 10, 12, `${inA}A/5A`, L.TEXT, { at: A.MiddleRight });
  r.line(x + 7, yCt, x + 60, yCt, L.THIETBI);
  r.rect(x + 60, yCt - 22, x + 185, yCt + 22, L.THIETBI);
  r.text(x + 122.5, yCt + 8, 11, 'MULTI METER', L.TEXT, { at: A.MiddleCenter });
  r.text(x + 122.5, yCt - 9, 10, 'kWh, A, V, PF', L.TEXT, { at: A.MiddleCenter });
  r.line(x + 185, yCt, x + 205, yCt, L.THIETBI, { lt: 'DASHED' });
  r.text(x + 210, yCt, 10, 'BMS', L.TEXT, { at: A.MiddleLeft });
}

/**
 * Tờ "Tủ hòa đồng bộ dùng chung 2 MSB" theo mẫu SCHEMATIC DIAGRAM DB-SYNC:
 * n tổ MPĐ (dưới) → ACB đầu vào Q1..Qn → thanh cái SYNC → 2 ACB lộ ra → MSB ưu tiên / không ưu tiên (trên).
 */
export function buildSharedSyncSheet(calc: SystemCalculationResult): TemplateSldSheet | null {
  const ss0 = calc.sharedSync;
  if (!ss0) return null;
  // Chỉ vẽ lộ ra đến MSB có tải ưu tiên / PCCC (MSB không được cấp từ MPĐ thì không có lộ)
  const ss = { ...ss0, outputs: ss0.outputs.filter((o) => o.breakerLabel !== '—') };
  if (!ss.outputs.length) return null;
  const L = TPL_LAYERS;
  const r = new Recorder();
  const S = 560;
  const n = Math.max(1, ss.unitCount);
  const nOut = ss.outputs.length;
  const cols = Math.max(n, nOut);
  const genXs = Array.from({ length: n }, (_, i) => 300 + (i + (cols - n) / 2) * S);
  const outXs = ss.outputs.map((_, j) => 300 + (j + (cols - nOut) / 2) * S);
  const unitCb = parseBreakerLabel(ss.unitBreakerLabel);
  const ENC_BOT = -600;
  const ENC_TOP = 560;

  // ---- Tổ máy phát → ACB đầu vào ----
  genXs.forEach((x, i) => {
    const no = i + 1;
    r.circle(x, -1010, 42, L.THIETBI);
    r.text(x, -1010, 26, 'G', L.TEXT, { at: A.MiddleCenter });
    r.text(x + 60, -975, 12, `GENERATOR ${no}: ${ss.unitKva}kVA - STANDBY`, L.TEXT, { at: A.MiddleLeft });
    r.text(x + 60, -995, 12, '50 Hz, 3P/4W/0.4kV ENGINE DIESEL', L.TEXT, { at: A.MiddleLeft });
    r.text(x + 60, -1025, 12, `MÁY PHÁT ĐIỆN ${no}: ${ss.unitKva}kVA - STANDBY`, L.TEXT, { at: A.MiddleLeft });
    r.text(x + 60, -1045, 12, '50 Hz, 3P/4W/0.4kV ĐỘNG CƠ DIESEL', L.TEXT, { at: A.MiddleLeft });
    r.text(x, -1075, 12, 'P. MÁY PHÁT ĐIỆN', L.TEXT, { at: A.MiddleCenter });
    r.text(x, -1093, 12, 'GENERATOR ROOM', L.TEXT, { at: A.MiddleCenter });
    r.line(x, -968, x, ENC_BOT, L.CABLE);
    const cab = splitCableLabel(ss.unitCableLabel, undefined, undefined);
    // Ghi chú cáp / busway dọc theo tuyến (xoay 90°, bên trái đường dây)
    const gMid = (-968 + ENC_BOT) / 2;
    r.text(x - 78, gMid, 12, `GEN CABLE-${String(no).padStart(2, '0')}`, L.ETEXT, { at: A.MiddleCenter, rot: 90 });
    r.text(x - 54, gMid, 12, cab.main, L.TEXT, { at: A.MiddleCenter, rot: 90 });
    if (cab.pe) r.text(x - 30, gMid, 12, cab.pe, L.TEXT, { at: A.MiddleCenter, rot: 90 });
    // Thanh dẫn ngắt tại 2 tiếp điểm của CB (tâm -250, tiếp điểm ±21,5)
    r.pline([[x, ENC_BOT], [x, -271.5]], L.DAY, { w: BUS_W });
    r.pline([[x, -228.5], [x, 0]], L.DAY, { w: BUS_W });
    drawMultiMeter(r, x, -520, unitCb.inA);
    drawPhaseLamps(r, x, -440, 1, '2A');
    drawPctRelay(r, x, -370, -250, unitCb.inA, ss.relays);
    drawBreakerAt(r, x, -250, `Q${no}`, unitCb);
  });

  // ---- Bộ điều khiển hòa đồng bộ tự động ----
  const ctlX = Math.min(...genXs) - 420;
  r.rect(ctlX, -205, ctlX + 230, -145, L.THIETBI);
  r.text(ctlX + 115, -165, 12, 'AUTO-SYNCHRONIZE', L.TEXT, { at: A.MiddleCenter });
  r.text(ctlX + 115, -185, 12, 'CONTROL PANEL', L.TEXT, { at: A.MiddleCenter });
  // Tín hiệu điều khiển đóng ACB hòa: đường chung → rẽ xuống bên trái ACB → ngang vào giữa cơ cấu đóng cắt
  r.line(ctlX + 230, -175, Math.max(...genXs) - 80, -175, L.CABLE, { lt: 'DASHED' });
  genXs.forEach((x) => r.pline([[x - 80, -175], [x - 80, -250], [x, -250]], L.CABLE, { lt: 'DASHED' }));

  // ---- 2 lộ ra → MSB ----
  ss.outputs.forEach((o, j) => {
    const x = outXs[j];
    const b = parseBreakerLabel(o.breakerLabel);
    const name = `Q${n + 1 + j}`;
    r.pline([[x, 0], [x, 208.5]], L.DAY, { w: BUS_W });
    r.pline([[x, 251.5], [x, ENC_TOP]], L.DAY, { w: BUS_W });
    drawPctRelay(r, x, 110, 230, b.inA, ss.relays);
    drawBreakerAt(r, x, 230, name, b);
    drawPhaseLamps(r, x, 340, 1, '2A');
    drawMultiMeter(r, x, 420, b.inA);
    r.line(x, ENC_TOP, x, 1000, L.CABLE, { color: Colors.Red });
    const cab = splitCableLabel(o.cableLabel, undefined, o.cableLengthM);
    // Ghi chú cáp / busway dọc theo tuyến (xoay 90°, bên trái đường dây)
    const oMid = (ENC_TOP + 1000) / 2;
    r.text(x - 78, oMid, 12, `SYN CABLE-${String(j + 1).padStart(2, '0')} · Imax = ${o.maxCurrentA}A`, L.ETEXT, { at: A.MiddleCenter, rot: 90 });
    r.text(x - 54, oMid, 12, cab.main, L.TEXT, { at: A.MiddleCenter, rot: 90 });
    if (cab.pe) r.text(x - 30, oMid, 12, cab.pe, L.TEXT, { at: A.MiddleCenter, rot: 90 });
    r.pline([[x - 9, 985], [x, 1002], [x + 9, 985]], L.CABLE);
    r.text(x, 1040, 14, `ĐẾN ${o.msbCode} (ƯU TIÊN + PCCC)\\PTO ${o.msbCode}`, L.TEXT, { at: A.BottomCenter });
    r.text(x + 12, 900, 11, `Đóng khi: ${o.energizedIn.join(', ')}`, L.ETEXT, { at: A.MiddleLeft });
    r.text(x + 12, 880, 11, `Chuyển nguồn tại MSB: ${o.atsLabel}`, L.ETEXT, { at: A.MiddleLeft });
  });

  // ---- Thanh cái & khung tủ ----
  const allXs = [...genXs, ...outXs];
  const busLeft = Math.min(...allXs) - 80;
  const busRight = Math.max(...allXs) + 300;
  r.pline([[busLeft, 0], [busRight, 0]], L.DAY, { w: BUS_W });
  // Thanh cái SYNC ≥ Σ Ir các tổ máy → cấp chuẩn (vượt khung ACB lớn nhất thì làm tròn lên 100 A)
  const sumIrA = (ss.totalGenKva * 1000) / (Math.sqrt(3) * 400);
  const busA = ACB_FRAMES.find((f) => f >= sumIrA) ?? Math.ceil(sumIrA / 100) * 100;
  // Ghi chú thanh cái đặt bên phải lộ ra / tổ máy cuối cùng, dưới thanh cái — không cắt đường dây
  r.text(Math.max(...allXs) + 40, -36, 12, `TC: ${busA}A · Ik3 MPĐ ≈ ${fmt(ss.ik3TotalKa)} kA`, L.ETEXT, { at: A.MiddleLeft });
  const encLeft = Math.min(busLeft, ctlX) - 40;
  r.rect(encLeft, ENC_BOT, busRight + 40, ENC_TOP, L.FRAME, { color: Colors.Red, lt: 'DASHED' });
  r.text(encLeft + 16, ENC_TOP - 24, 19, ss.code, L.TEXT, { at: A.MiddleLeft });
  r.text(encLeft + 16, ENC_TOP - 48, 15, '(400V)', L.TEXT, { at: A.MiddleLeft });
  // Thông số tổ máy: 3 dòng ngắn ở góc trái khung (không chạm lộ ra đầu tiên)
  [
    `${ss.unitCount} × ${ss.unitKva} kVA = ${ss.totalGenKva} kVA`,
    `Tải yêu cầu ${ss.requiredKva} kVA`,
    `Mang tải ${ss.loadingPercent}%`,
  ].forEach((t, i) => r.text(encLeft + 16, ENC_TOP - 72 - 20 * i, 12, t, L.ETEXT, { at: A.MiddleLeft }));
  r.line(encLeft, ENC_BOT + 40, encLeft - 22, ENC_BOT + 40, L.THIETBI);
  drawEarth(r, encLeft - 22, ENC_BOT + 40);

  // ---- Bảng trạng thái ACB theo chế độ vận hành ----
  const has = (o: (typeof ss.outputs)[number], k: string) => (o.energizedIn.includes(k) ? '1' : '0');
  const genNames = n === 1 ? 'Q1' : `Q1÷Q${n}`;
  const rows: string[][] = [
    ['TRẠNG THÁI', genNames, ...ss.outputs.map((o, j) => `Q${n + 1 + j} → ${o.msbCode}`)],
    ['TH1: CÓ ĐIỆN LƯỚI (MBA CẤP)', '0', ...ss.outputs.map(() => '0')],
    ['TH2: MẤT ĐIỆN LƯỚI', '1', ...ss.outputs.map((o) => has(o, 'Mất lưới'))],
    ['TH3: CÓ TÍN HIỆU BÁO CHÁY', '1', ...ss.outputs.map((o) => has(o, 'Cháy'))],
  ];
  const widths = [300, 120, ...ss.outputs.map(() => 190)];
  const tx = busRight + 140;
  const rowH = 36;
  const tTop = 300;
  rows.forEach((row, i) => {
    let cx = tx;
    row.forEach((cell, k) => {
      r.rect(cx, tTop - (i + 1) * rowH, cx + widths[k], tTop - i * rowH, L.TEXT);
      r.text(k === 0 ? cx + 8 : cx + widths[k] / 2, tTop - (i + 0.5) * rowH, 11, cell, L.TEXT, {
        at: k === 0 ? A.MiddleLeft : A.MiddleCenter,
      });
      cx += widths[k];
    });
  });
  r.text(tx, tTop + 20, 13, 'DIỄN GIẢI', L.TEXT, { at: A.MiddleLeft });
  r.text(tx, tTop - 4.6 * rowH, 11, 'KÝ HIỆU 1 - ACB ĐÓNG MẠCH · KÝ HIỆU 0 - ACB NGẮT MẠCH', L.TEXT, { at: A.MiddleLeft });
  r.text(tx, tTop - 5.2 * rowH, 11, 'MPĐ CHỈ CẤP TẢI ƯU TIÊN, TẢI LUÔN CHẠY VÀ TẢI PCCC CỦA TỪNG MSB', L.TEXT, { at: A.MiddleLeft });

  return { title: `SƠ ĐỒ NGUYÊN LÝ TỦ HÒA ĐỒNG BỘ DÙNG CHUNG ${ss.code}`, rec: r };
}

/** Số tủ MSB đặt cạnh nhau trên một tờ khi dự án có nhiều MSB */
const MSB_PER_SHEET = 2;
/** Khe giữa hai tủ MSB đặt cạnh nhau (đơn vị bản vẽ) */
const MSB_SIDE_GAP = P * 2;

/**
 * Dự án nhiều tủ MSB: ghép từng cặp MSB lên cùng một tờ, đặt cạnh nhau (thẳng hàng thanh cái y = 0),
 * sau đó là các tờ tủ nhánh của các MSB đó. MSB phải chia nhiều tờ (quá nhiều lộ) giữ tờ riêng.
 */
function arrangeMsbSheetsSideBySide(
  built: { job: PanelJob; sheets: TemplateSldSheet[] }[]
): TemplateSldSheet[] {
  const groups: { msb: { code: string; sheets: TemplateSldSheet[] }; rest: TemplateSldSheet[] }[] = [];
  const byMsb = new Map<string, (typeof groups)[number]>();
  for (const { job, sheets } of built) {
    let g = byMsb.get(job.msbUnit.id);
    if (!g) {
      g = { msb: { code: job.msbUnit.rootMsb.code, sheets: [] }, rest: [] };
      byMsb.set(job.msbUnit.id, g);
      groups.push(g);
    }
    if (job.isMsb) g.msb.sheets.push(...sheets);
    else g.rest.push(...sheets);
  }
  const out: TemplateSldSheet[] = [];
  for (let i = 0; i < groups.length; i += MSB_PER_SHEET) {
    const batch = groups.slice(i, i + MSB_PER_SHEET);
    const mergeable = batch.length > 1 && batch.every((g) => g.msb.sheets.length === 1);
    if (mergeable) {
      const rec = new Recorder();
      let x = 0;
      batch.forEach((g, k) => {
        const src = g.msb.sheets[0].rec;
        const ox = k === 0 ? 0 : x - src.minX;
        rec.append(src, ox);
        x = src.maxX + ox + MSB_SIDE_GAP;
      });
      out.push({
        title: `SƠ ĐỒ NGUYÊN LÝ TỦ ĐIỆN TỔNG ${batch.map((g) => g.msb.code).join(' & ')}`,
        rec,
      });
    } else {
      for (const g of batch) out.push(...g.msb.sheets);
    }
    for (const g of batch) out.push(...g.rest);
  }
  return out;
}

export function planTemplateSldSheets(
  project: Project,
  calc: SystemCalculationResult,
  filterSubstationId = 'ALL'
): TemplateSldSheet[] {
  const sheets = arrangeMsbSheetsSideBySide(
    collectPanelJobs(project, calc, filterSubstationId).map((job) => ({ job, sheets: buildPanelSheets(job, calc) }))
  );
  // Tờ tủ hòa đồng bộ dùng chung: đặt trước các tờ MSB khi xuất toàn dự án hoặc trạm có MSB thành viên
  const ss = calc.sharedSync;
  if (ss) {
    const memberSubs = calc.substations
      .filter((s) => s.msbs.some((m) => ss.outputs.some((o) => o.msbId === m.msbId)))
      .map((s) => s.substationId);
    if (filterSubstationId === 'ALL' || memberSubs.includes(filterSubstationId)) {
      const sync = buildSharedSyncSheet(calc);
      if (sync) sheets.unshift(sync);
    }
  }
  return sheets;
}

// ---------------- Khung tờ & ghép DXF ----------------

const padNum = (n: number) => String(n).padStart(2, '0');

function drawDefaultFrame(
  dxf: DxfWriter,
  x0: number,
  w: number,
  h: number,
  ctx: CadTextStampContext
) {
  const m = h * 0.012;
  const tbH = h * 0.08;
  const tbW = w * 0.42;
  const L = TPL_LAYERS.TITLE;
  dxf.addRectangle(point2d(x0, h), point2d(x0 + w, 0), { layerName: L });
  dxf.addRectangle(point2d(x0 + m * 2, h - m), point2d(x0 + w - m, m), { layerName: L, constantWidth: m * 0.08 });
  const tx = x0 + w - m - tbW;
  dxf.addRectangle(point2d(tx, m + tbH), point2d(x0 + w - m, m), { layerName: L });
  const rowH = tbH / 3;
  for (let i = 1; i < 3; i++) {
    dxf.addLine(point3d(tx, m + rowH * i, 0), point3d(x0 + w - m, m + rowH * i, 0), { layerName: L });
  }
  const txt = (row: number, s: string) =>
    dxf.addMText(point3d(tx + rowH * 0.3, m + rowH * (row + 0.5), 0), rowH * 0.42, s, {
      layerName: L,
      attachmentPoint: MTextAttachmentPoint.MiddleLeft,
      drawingDirection: MTextDrawingDirection.LeftToRight,
    });
  txt(2, `DỰ ÁN: ${ctx.projectName.toUpperCase()}`);
  txt(1, `TÊN BẢN VẼ: ${ctx.sheetTitle.toUpperCase()}`);
  txt(0, `SỐ BẢN VẼ: ${ctx.sheetCode}/${ctx.totalCode}   ·   NGÀY: ${ctx.exportDate}   ·   TỶ LỆ: NTS`);
}

export function buildTemplateSldDxfString(
  project: Project,
  calc: SystemCalculationResult,
  filterSubstationId = 'ALL',
  cadTemplate?: CadTitleBlockTemplate | null
): string {
  const tpl = cadTemplate !== undefined ? cadTemplate : loadSavedCadTemplate();
  const useTpl = Boolean(tpl && tpl.enabled && tpl.primitives.length > 0);
  const sheets = planTemplateSldSheets(project, calc, filterSubstationId);

  const dxf = new DxfWriter();
  dxf.setUnits(Units.Millimeters);
  dxf.document.styleStandard.fontFileName = 'arial.ttf';
  dxf.document.styleStandard.widthFactor = 0.8;
  dxf.setVariable('$DWGCODEPAGE', { 3: 'UTF-8' });
  dxf.addLType('DASHED', 'Dashed __ __ __', [24, -12]);
  dxf.addLayer(TPL_LAYERS.KHUNG, Colors.White, 'Continuous');
  dxf.addLayer(TPL_LAYERS.TEXT, Colors.White, 'Continuous');
  dxf.addLayer(TPL_LAYERS.DAY, Colors.Green, 'Continuous');
  dxf.addLayer(TPL_LAYERS.THIETBI, Colors.Red, 'Continuous');
  dxf.addLayer(TPL_LAYERS.CABLE, Colors.Green, 'Continuous');
  dxf.addLayer(TPL_LAYERS.ETEXT, Colors.Yellow, 'Continuous');
  dxf.addLayer(TPL_LAYERS.FRAME, Colors.White, 'Continuous');
  dxf.addLayer(TPL_LAYERS.EQUIP, Colors.Red, 'Continuous');
  dxf.addLayer(TPL_LAYERS.MV, 150, 'Continuous');
  dxf.addLayer(TPL_LAYERS.TITLE, Colors.White, 'Continuous');
  dxf.addLayer(TPL_LAYERS.FIRE, Colors.White, 'Continuous');

  const brandKey = project.settings.breakerBrand || 'SCHNEIDER';
  const exportDate = new Date().toLocaleDateString('vi-VN');
  const total = sheets.length;
  let originX = 0;
  let maxH = 0;

  sheets.forEach((sheet, idx) => {
    const r = sheet.rec;
    const cw = r.maxX - r.minX;
    const ch = r.maxY - r.minY;
    const margin = Math.max(cw, ch) * 0.04;
    const ctx: CadTextStampContext = {
      projectName: project.name,
      clientName: project.clientName || '—',
      location: project.location || '—',
      engineer: project.engineer || 'TPL Engineering',
      exportDate,
      sheetCode: `SLD-${padNum(idx + 1)}`,
      totalCode: padNum(total),
      sheetNumber: idx + 1,
      totalSheets: total,
      sheetTitle: sheet.title,
      totalPowerKw: calc.totals.totalLoadBeforeKw,
      breakerBrand: BREAKER_BRAND_LABELS[brandKey] || brandKey,
      subSummary: `${calc.totals.substationCount} TBA · ${calc.totals.msbCount} MSB`,
    };

    let frameW: number;
    let frameH: number;
    let area: { x: number; y: number; w: number; h: number };

    if (useTpl && tpl && tpl.placementMode === 'FULL_FRAME') {
      const tw = Math.max(1, tpl.bounds.width);
      const th = Math.max(1, tpl.bounds.height);
      const da = tpl.drawingArea ?? { x: 0, y: 0, w: tw, h: th };
      const badgeSpace = ch * 0.06;
      const s = Math.max((cw + margin * 2) / da.w, (ch + margin * 2 + badgeSpace) / da.h);
      frameW = tw * s;
      frameH = th * s;
      stampCadTemplateInto(dxf, tpl, originX, 0, s, ctx);
      area = { x: originX + da.x * s, y: da.y * s, w: da.w * s, h: da.h * s - badgeSpace };
      if (tpl.stampSheetBadge) {
        dxf.addMText(
          point3d(area.x + margin * 0.6, da.y * s + da.h * s - badgeSpace * 0.6, 0),
          Math.max(12, badgeSpace * 0.32),
          `[${ctx.sheetCode}/${ctx.totalCode}] ${sheet.title}`,
          {
            layerName: TPL_LAYERS.TEXT,
            attachmentPoint: MTextAttachmentPoint.MiddleLeft,
            drawingDirection: MTextDrawingDirection.LeftToRight,
          }
        );
      }
    } else {
      // Khung khổ A (tỷ lệ √2) bao quanh nội dung, chừa dải khung tên phía dưới
      const reqW = cw + margin * 2;
      const reqH = (ch + margin * 2) / 0.86;
      frameH = Math.max(reqH, reqW / Math.SQRT2);
      frameW = frameH * Math.SQRT2;
      drawDefaultFrame(dxf, originX, frameW, frameH, ctx);
      if (useTpl && tpl) {
        // Chỉ góc khung tên: gắn mẫu vào góc phải dưới
        const s = (frameW * 0.36) / Math.max(1, tpl.bounds.width);
        stampCadTemplateInto(dxf, tpl, originX + frameW - frameH * 0.012 - tpl.bounds.width * s, frameH * 0.012, s, ctx);
      }
      area = { x: originX, y: frameH * 0.1, w: frameW, h: frameH * 0.88 };
      dxf.addMText(
        point3d(originX + margin, frameH - margin * 0.9, 0),
        Math.max(12, ch * 0.018),
        `[${ctx.sheetCode}/${ctx.totalCode}] ${sheet.title}`,
        {
          layerName: TPL_LAYERS.TEXT,
          attachmentPoint: MTextAttachmentPoint.MiddleLeft,
          drawingDirection: MTextDrawingDirection.LeftToRight,
        }
      );
    }

    // Căn giữa sơ đồ trong vùng vẽ
    const dx = area.x + (area.w - cw) / 2 - r.minX;
    const dy = area.y + (area.h - ch) / 2 - r.minY;
    r.flush(dxf, dx, dy);

    maxH = Math.max(maxH, frameH);
    originX += frameW * 1.08;
  });

  dxf.setVariable('$EXTMIN', { 10: 0, 20: 0, 30: 0 });
  dxf.setVariable('$EXTMAX', { 10: Math.max(1, originX), 20: Math.max(1, maxH), 30: 0 });
  return dxf.stringify();
}


// ---------------- Dựng SVG từ tờ bản vẽ (PDF thuyết minh dùng đúng hình bản vẽ CAD) ----------------

/** Màu in trên nền trắng theo màu ACI (trắng/đen CAD → đen) */
const ACI_PRINT: Record<number, string> = {
  1: '#DC2626',
  2: '#B45309',
  3: '#15803D',
  4: '#0E7490',
  5: '#1D4ED8',
  6: '#A21CAF',
  7: '#0F172A',
  150: '#1D4ED8',
};
const LAYER_ACI: Record<string, number> = {
  [TPL_LAYERS.KHUNG]: 7,
  [TPL_LAYERS.TEXT]: 7,
  [TPL_LAYERS.DAY]: 3,
  [TPL_LAYERS.THIETBI]: 1,
  [TPL_LAYERS.CABLE]: 3,
  [TPL_LAYERS.ETEXT]: 2,
  [TPL_LAYERS.FRAME]: 7,
  [TPL_LAYERS.EQUIP]: 1,
  [TPL_LAYERS.MV]: 150,
  [TPL_LAYERS.TITLE]: 7,
  [TPL_LAYERS.FIRE]: 7,
};
const svgColor = (layer: string, color?: number) =>
  ACI_PRINT[color ?? LAYER_ACI[layer] ?? 7] ?? '#334155';
const xmlEsc = (v: string) =>
  v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export interface TemplateSldSvg {
  svgXml: string;
  width: number;
  height: number;
}

/**
 * Chuyển một tờ sơ đồ theo mẫu (Recorder) sang SVG: trục y của CAD hướng lên → đảo trục,
 * màu theo lớp/màu ACI, nét đứt, chữ xoay 90°, chữ nhiều dòng (\\P).
 */
export function templateSheetToSvg(sheet: TemplateSldSheet, margin = 40): TemplateSldSvg {
  const r = sheet.rec;
  const minX = r.minX - margin;
  const maxY = r.maxY + margin;
  const width = Math.max(1, r.maxX - r.minX + margin * 2);
  const height = Math.max(1, r.maxY - r.minY + margin * 2);
  const X = (x: number) => (x - minX).toFixed(2);
  const Y = (y: number) => (maxY - y).toFixed(2);
  const out: string[] = [];
  for (const p of r.prims) {
    if (p.k === 'pl') {
      // Chỉ dùng line / polyline / polygon: bộ xuất PDF vector (svgToPdfVector) hiểu được
      const dash = p.lt === 'DASHED' ? ' stroke-dasharray="12 7"' : '';
      const stroke = `stroke="${svgColor(p.layer, p.color)}" stroke-width="${p.w ? Math.max(1.2, p.w) : 1.3}"${dash}`;
      if (p.pts.length === 2 && !p.closed) {
        const [[x1, y1], [x2, y2]] = p.pts;
        out.push(`<line x1="${X(x1)}" y1="${Y(y1)}" x2="${X(x2)}" y2="${Y(y2)}" ${stroke}/>`);
      } else {
        const pts = p.pts.map(([x, y]) => `${X(x)},${Y(y)}`).join(' ');
        out.push(
          `<${p.closed ? 'polygon' : 'polyline'} points="${pts}" fill="none" ${stroke} stroke-linejoin="round"/>`
        );
      }
    } else if (p.k === 'circle') {
      out.push(
        `<circle cx="${X(p.x)}" cy="${Y(p.y)}" r="${p.r}" fill="none" stroke="${svgColor(p.layer, p.color)}" stroke-width="1.3"/>`
      );
    } else if (p.k === 'arc') {
      // CAD: cung ngược chiều kim đồng hồ từ a1 → a2 — xấp xỉ bằng polyline mịn (~6°/đoạn)
      const sweep = (((p.a2 - p.a1) % 360) + 360) % 360 || 360;
      const n = Math.max(4, Math.ceil(sweep / 6));
      const pts: string[] = [];
      for (let i = 0; i <= n; i++) {
        const a = ((p.a1 + (sweep * i) / n) * Math.PI) / 180;
        pts.push(`${X(p.x + p.r * Math.cos(a))},${Y(p.y + p.r * Math.sin(a))}`);
      }
      out.push(
        `<polyline points="${pts.join(' ')}" fill="none" stroke="${svgColor(p.layer)}" stroke-width="1.3"/>`
      );
    } else if (p.k === 'solid') {
      const pts = p.pts.map(([x, y]) => `${X(x)},${Y(y)}`).join(' ');
      out.push(`<polygon points="${pts}" fill="${svgColor(p.layer, p.color)}" stroke="none"/>`);
    } else if (p.k === 'text') {
      const col = (p.at - 1) % 3;
      const row = Math.floor((p.at - 1) / 3);
      const anchor = col === 0 ? 'start' : col === 1 ? 'middle' : 'end';
      const lines = p.value.split('\\P');
      const fs = p.h * 1.1; // font PDF rộng hơn font CAD → nhỏ lại chút để chữ không tràn ô
      const lh = p.h * 1.5;
      // dịch dòng đầu theo điểm neo dọc (trên / giữa / dưới)
      const totalH = fs + (lines.length - 1) * lh;
      const y0 = row === 0 ? fs * 0.82 : row === 1 ? -totalH / 2 + fs * 0.82 : -totalH + fs * 0.82;
      // Mỗi dòng một <text> riêng (không tspan); chữ xoay: tính điểm đặt từng dòng trong khung đã xoay
      const th = (-(p.rot ?? 0) * Math.PI) / 180; // góc SVG (trục y hướng xuống)
      const ax = maxY - p.y; // toạ độ SVG của điểm neo
      const bx = p.x - minX;
      lines.forEach((ln, i) => {
        const d = y0 + i * lh; // độ lệch dọc dòng i (trước khi xoay)
        const lx = bx - d * Math.sin(th);
        const ly = ax + d * Math.cos(th);
        const rot = p.rot ? ` transform="rotate(${-p.rot} ${lx.toFixed(2)} ${ly.toFixed(2)})"` : '';
        out.push(
          `<text x="${lx.toFixed(2)}" y="${ly.toFixed(2)}" font-family="Arial Narrow, Arial, sans-serif" font-size="${fs.toFixed(2)}" fill="${svgColor(p.layer, p.color)}" text-anchor="${anchor}"${rot}>${xmlEsc(ln)}</text>`
        );
      });
    }
  }
  const svgXml = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width.toFixed(1)} ${height.toFixed(1)}" width="${width.toFixed(1)}" height="${height.toFixed(1)}" style="background:#FFFFFF"><rect x="0" y="0" width="${width.toFixed(1)}" height="${height.toFixed(1)}" fill="#FFFFFF"/>${out.join('')}</svg>`;
  return { svgXml, width, height };
}
