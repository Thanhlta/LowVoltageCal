import { DwgDatabase, Dwg_File_Type, LibreDwg } from '@mlightcad/libredwg-web';
import DxfParser from 'dxf-parser';
import {
  CadFieldKey,
  CadPlacementMode,
  CadPrimitive,
  CadTitleBlockTemplate,
} from '../types/cadTemplate';
import {
  analyzeFrame,
  cropToRect,
  decodeVni,
  detectLabelFields,
  isVniFontName,
  looksLikeVni,
  shiftRect,
} from './cadTitleBlockAnalysis';

const STORAGE_KEY_CAD_TEMPLATE = 'hathecalc_cad_template_v1';
const MAX_PRIMITIVES_LIMIT = 8000;

interface Matrix2D {
  a: number;
  b: number;
  c: number;
  d: number;
  tx: number;
  ty: number;
}

const IDENTITY_MATRIX: Matrix2D = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };

function multiplyMatrix(m1: Matrix2D, m2: Matrix2D): Matrix2D {
  return {
    a: m1.a * m2.a + m1.b * m2.c,
    b: m1.a * m2.b + m1.b * m2.d,
    c: m1.c * m2.a + m1.d * m2.c,
    d: m1.c * m2.b + m1.d * m2.d,
    tx: m1.a * m2.tx + m1.b * m2.ty + m1.tx,
    ty: m1.c * m2.tx + m1.d * m2.ty + m1.ty,
  };
}

function makeInsertMatrix(
  insX: number,
  insY: number,
  xScale: number,
  yScale: number,
  rotationRad: number,
  baseX: number,
  baseY: number
): Matrix2D {
  const cos = Math.cos(rotationRad);
  const sin = Math.sin(rotationRad);
  // T(ins) * R(rot) * S(sx, sy) * T(-base)
  const sx = xScale || 1;
  const sy = yScale || 1;
  const a = cos * sx;
  const b = -sin * sy;
  const c = sin * sx;
  const d = cos * sy;
  return {
    a,
    b,
    c,
    d,
    tx: insX - (a * baseX + b * baseY),
    ty: insY - (c * baseX + d * baseY),
  };
}

function applyMatrix(m: Matrix2D, x: number, y: number): { x: number; y: number } {
  return {
    x: m.a * x + m.b * y + m.tx,
    y: m.c * x + m.d * y + m.ty,
  };
}

function matrixUniformScale(m: Matrix2D): number {
  const sx = Math.hypot(m.a, m.c);
  const sy = Math.hypot(m.b, m.d);
  return Math.max(0.001, (sx + sy) / 2);
}

function matrixRotationDeg(m: Matrix2D): number {
  return (Math.atan2(m.c, m.a) * 180) / Math.PI;
}

/**
 * Làm sạch mã định dạng MTEXT / ký hiệu đặc biệt của AutoCAD sang Unicode UTF-8 thuần.
 */
export function cleanAutoCadText(raw: string | undefined | null): string {
  if (!raw) return '';
  let txt = String(raw);
  // Ký hiệu đặc biệt AutoCAD
  txt = txt
    .replace(/%%[cC]/g, 'Ø')
    .replace(/%%[dD]/g, '°')
    .replace(/%%[pP]/g, '±')
    .replace(/\\P/g, '\n')
    .replace(/\\p[^;]*;/g, '')
    .replace(/\\~/g, ' ')
    .replace(/\\\{/g, '{')
    .replace(/\\\}/g, '}')
    .replace(/\\U\+([0-9A-Fa-f]{4})/g, (_, hex) =>
      String.fromCharCode(parseInt(hex, 16))
    );

  // Loại bỏ format codes kiểu \fArial|b0|i0|c0|p34; \H1.2x; \C1; \A1; \W0.8; ...
  txt = txt.replace(/\\[fFhHwWcCqQtToOlLkKaApPxX][^;]*;/g, '');
  txt = txt.replace(/\\[LlOoKk]/g, '');

  // Bảo vệ các thẻ biến {PROJECT}, {SHEET_NO}, {{CLIENT}}... trước khi gỡ dấu ngoặc nhọn nhóm MTEXT
  const savedPlaceholders: string[] = [];
  txt = txt.replace(/\{\{?([A-Za-z0-9_]+)\}?\}/g, (match) => {
    const marker = `__CAD_PH_${savedPlaceholders.length}__`;
    savedPlaceholders.push(match);
    return marker;
  });

  // Gỡ dấu ngoặc nhọn nhóm MTEXT {...} nhưng giữ nguyên text bên trong
  txt = txt.replace(/[{}]/g, '');

  // Khôi phục lại các thẻ biến
  txt = txt.replace(
    /__CAD_PH_(\d+)__/g,
    (_, idx) => savedPlaceholders[Number(idx)] ?? ''
  );

  return txt.replace(/\r/g, '').trim();
}

/** Đếm số dòng chữ đã chuyển VNI → Unicode trong lần đọc hiện tại */
let vniCounter = 0;

/**
 * Làm sạch chữ AutoCAD và chuyển VNI → Unicode khi font của chữ thuộc bộ VNI
 * (hoặc khi không rõ font mà chuỗi có dạng mã VNI).
 */
function cleanCadTextWithFont(raw: string | undefined | null, fontIsVni: boolean | undefined): string {
  const rawStr = String(raw ?? '');
  const inlineVni = /\\f[^;|]*vni/i.test(rawStr) || /\\f[^;|]*\bV(HELV|TIME|ARI)/i.test(rawStr);
  const clean = cleanAutoCadText(rawStr);
  const shouldDecode =
    fontIsVni === true || inlineVni || (fontIsVni === undefined && looksLikeVni(clean));
  if (shouldDecode) {
    const decoded = decodeVni(clean);
    if (decoded !== clean) vniCounter++;
    return decoded;
  }
  return clean;
}

function normalizeColorIndex(colorIndex: unknown): number | undefined {
  if (typeof colorIndex !== 'number' || !Number.isFinite(colorIndex)) {
    return undefined;
  }
  const idx = Math.round(colorIndex);
  if (idx >= 1 && idx <= 255) return idx;
  return undefined;
}

function sanitizeLineType(lt: unknown): string | undefined {
  if (typeof lt !== 'string' || !lt.trim()) return undefined;
  const upper = lt.trim().toUpperCase();
  if (upper === 'BYLAYER' || upper === 'BYBLOCK' || upper === 'CONTINUOUS') {
    return undefined;
  }
  if (upper.includes('DASH') || upper.includes('HID') || upper.includes('CEN')) {
    return 'DASHED';
  }
  return undefined;
}

// ================= PARSER CHO FILE .DWG / .DXF QUA LIBREDWG =================
function extractPrimitivesFromDwgDb(db: DwgDatabase): {
  primitives: CadPrimitive[];
  blockCount: number;
} {
  const blockMap = new Map<
    string,
    { baseX: number; baseY: number; entities: any[] }
  >();
  const blockEntries = db.tables?.BLOCK_RECORD?.entries ?? [];
  for (const entry of blockEntries) {
    if (!entry?.name) continue;
    blockMap.set(entry.name.toUpperCase(), {
      baseX: entry.basePoint?.x ?? 0,
      baseY: entry.basePoint?.y ?? 0,
      entities: Array.isArray(entry.entities) ? entry.entities : [],
    });
  }

  // Kiểu chữ → font VNI?
  const styleVni = new Map<string, boolean>();
  for (const st of (db.tables as any)?.STYLE?.entries ?? []) {
    if (!st?.name) continue;
    styleVni.set(
      String(st.name).toUpperCase(),
      isVniFontName(st.font) || isVniFontName(st.bigFont) || isVniFontName(st.name)
    );
  }
  const fontVniOf = (ent: any): boolean | undefined => {
    const name = ent?.styleName ?? ent?.text?.styleName;
    if (!name) return undefined;
    return styleVni.get(String(name).toUpperCase());
  };

  const allEntities = Array.isArray(db.entities) ? db.entities : [];
  const modelEntities = allEntities.filter((e: any) => !e?.isInPaperSpace);
  const paperEntities = allEntities.filter((e: any) => Boolean(e?.isInPaperSpace));

  // Nếu Modelspace có dữ liệu (phổ biến) dùng Modelspace; nếu khung tên vẽ ở Layout/PaperSpace thì lấy PaperSpace
  const rootEntities =
    modelEntities.length >= 2 || paperEntities.length === 0
      ? modelEntities
      : paperEntities;

  const primitives: CadPrimitive[] = [];

  const pushEntity = (ent: any, mat: Matrix2D, depth: number) => {
    if (!ent || primitives.length >= MAX_PRIMITIVES_LIMIT) return;
    if (ent.isVisible === false) return;

    const colorIndex = normalizeColorIndex(ent.colorIndex);
    const lineType = sanitizeLineType(ent.lineType);
    const type = String(ent.type || '').toUpperCase();

    if (type === 'LINE' && ent.startPoint && ent.endPoint) {
      const p1 = applyMatrix(mat, ent.startPoint.x ?? 0, ent.startPoint.y ?? 0);
      const p2 = applyMatrix(mat, ent.endPoint.x ?? 0, ent.endPoint.y ?? 0);
      primitives.push({
        kind: 'LINE',
        x1: p1.x,
        y1: p1.y,
        x2: p2.x,
        y2: p2.y,
        colorIndex,
        lineType,
      });
      return;
    }

    if (type === 'LWPOLYLINE' && Array.isArray(ent.vertices) && ent.vertices.length >= 2) {
      // DWG lưu cờ kín của LWPOLYLINE ở bit 512 (DXF là bit 1)
      const closed = (Number(ent.flag ?? 0) & (1 | 512)) !== 0;
      const pts = ent.vertices.map((v: any) => {
        const tp = applyMatrix(mat, v.x ?? 0, v.y ?? 0);
        return {
          x: tp.x,
          y: tp.y,
          bulge: typeof v.bulge === 'number' && Math.abs(v.bulge) > 1e-5 ? v.bulge : undefined,
        };
      });
      primitives.push({
        kind: 'POLYLINE',
        points: pts,
        closed,
        constantWidth:
          typeof ent.constantWidth === 'number' && ent.constantWidth > 0
            ? ent.constantWidth * matrixUniformScale(mat)
            : undefined,
        colorIndex,
        lineType,
      });
      return;
    }

    if (
      (type === 'POLYLINE2D' || type === 'POLYLINE3D') &&
      Array.isArray(ent.vertices) &&
      ent.vertices.length >= 2
    ) {
      const closed = (Number(ent.flag ?? 0) & 1) === 1;
      const pts = ent.vertices.map((v: any) => {
        const px = v.point?.x ?? v.x ?? 0;
        const py = v.point?.y ?? v.y ?? 0;
        const tp = applyMatrix(mat, px, py);
        return {
          x: tp.x,
          y: tp.y,
          bulge: typeof v.bulge === 'number' && Math.abs(v.bulge) > 1e-5 ? v.bulge : undefined,
        };
      });
      primitives.push({
        kind: 'POLYLINE',
        points: pts,
        closed,
        colorIndex,
        lineType,
      });
      return;
    }

    if (type === 'CIRCLE' && ent.center && typeof ent.radius === 'number') {
      const c = applyMatrix(mat, ent.center.x ?? 0, ent.center.y ?? 0);
      const r = Math.abs(ent.radius) * matrixUniformScale(mat);
      if (r > 0) {
        primitives.push({
          kind: 'CIRCLE',
          cx: c.x,
          cy: c.y,
          r,
          colorIndex,
        });
      }
      return;
    }

    if (type === 'ARC' && ent.center && typeof ent.radius === 'number') {
      const c = applyMatrix(mat, ent.center.x ?? 0, ent.center.y ?? 0);
      const r = Math.abs(ent.radius) * matrixUniformScale(mat);
      const rotDeg = matrixRotationDeg(mat);
      const startDeg = ((Number(ent.startAngle ?? 0) * 180) / Math.PI) + rotDeg;
      const endDeg = ((Number(ent.endAngle ?? 0) * 180) / Math.PI) + rotDeg;
      if (r > 0) {
        primitives.push({
          kind: 'ARC',
          cx: c.x,
          cy: c.y,
          r,
          startDeg,
          endDeg,
          colorIndex,
        });
      }
      return;
    }

    if (type === 'SOLID' && ent.corner1 && ent.corner2 && ent.corner3) {
      const corners = [ent.corner1, ent.corner2, ent.corner4 ?? ent.corner3, ent.corner3];
      const pts = corners.map((c: any) => applyMatrix(mat, c.x ?? 0, c.y ?? 0));
      primitives.push({
        kind: 'SOLID',
        points: pts,
        colorIndex,
      });
      return;
    }

    if (type === 'TEXT') {
      const clean = cleanCadTextWithFont(ent.text, fontVniOf(ent));
      if (!clean) return;
      const halign = Number(ent.halign ?? 0);
      const valign = Number(ent.valign ?? 0);
      const useEnd = (halign !== 0 || valign !== 0) && ent.endPoint;
      const rawPt = useEnd ? ent.endPoint : ent.startPoint;
      if (!rawPt) return;
      const p = applyMatrix(mat, rawPt.x ?? 0, rawPt.y ?? 0);
      const scale = matrixUniformScale(mat);
      const rotDeg =
        ((Number(ent.rotation ?? 0) * 180) / Math.PI) + matrixRotationDeg(mat);
      primitives.push({
        kind: 'TEXT',
        x: p.x,
        y: p.y,
        height: Math.max(0.5, (Number(ent.textHeight) || 2.5) * scale),
        text: clean,
        rotationDeg: rotDeg,
        hAlign: halign === 1 || halign === 4 ? 'CENTER' : halign === 2 ? 'RIGHT' : 'LEFT',
        vAlign: valign === 2 ? 'MIDDLE' : valign === 3 ? 'TOP' : 'BOTTOM',
        colorIndex,
      });
      return;
    }

    if (type === 'MTEXT') {
      const clean = cleanCadTextWithFont(ent.text, fontVniOf(ent));
      if (!clean) return;
      const rawPt = ent.insertionPoint;
      if (!rawPt) return;
      const p = applyMatrix(mat, rawPt.x ?? 0, rawPt.y ?? 0);
      const scale = matrixUniformScale(mat);
      let rotRad = Number(ent.rotation ?? 0);
      if (!rotRad && ent.direction && (ent.direction.x || ent.direction.y)) {
        rotRad = Math.atan2(ent.direction.y ?? 0, ent.direction.x ?? 1);
      }
      const rotDeg = (rotRad * 180) / Math.PI + matrixRotationDeg(mat);
      const att = Number(ent.attachmentPoint ?? 1);
      const hAlign =
        att === 2 || att === 5 || att === 8
          ? 'CENTER'
          : att === 3 || att === 6 || att === 9
            ? 'RIGHT'
            : 'LEFT';
      const vAlign =
        att <= 3 ? 'TOP' : att <= 6 ? 'MIDDLE' : 'BOTTOM';
      primitives.push({
        kind: 'TEXT',
        x: p.x,
        y: p.y,
        height: Math.max(0.5, (Number(ent.textHeight) || 2.5) * scale),
        text: clean,
        rotationDeg: rotDeg,
        hAlign,
        vAlign,
        maxWidth:
          typeof ent.rectWidth === 'number' && ent.rectWidth > 0
            ? ent.rectWidth * scale
            : undefined,
        colorIndex,
      });
      return;
    }

    if (type === 'INSERT' && ent.name && depth < 6) {
      const blk = blockMap.get(String(ent.name).toUpperCase());
      const cols = Math.max(1, Number(ent.columnCount ?? 1));
      const rows = Math.max(1, Number(ent.rowCount ?? 1));
      const colSp = Number(ent.columnSpacing ?? 0);
      const rowSp = Number(ent.rowSpacing ?? 0);
      const rotRad = Number(ent.rotation ?? 0);
      const sx = Number(ent.xScale ?? 1) || 1;
      const sy = Number(ent.yScale ?? 1) || 1;

      if (blk) {
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const ox = (ent.insertionPoint?.x ?? 0) + c * colSp;
            const oy = (ent.insertionPoint?.y ?? 0) + r * rowSp;
            const localMat = makeInsertMatrix(
              ox,
              oy,
              sx,
              sy,
              rotRad,
              blk.baseX,
              blk.baseY
            );
            const combined = multiplyMatrix(mat, localMat);
            for (const subEnt of blk.entities) {
              // Bỏ qua ATTDEF nếu INSERT đã có ATTRIB đi kèm
              if (
                String(subEnt?.type || '').toUpperCase() === 'ATTDEF' &&
                Array.isArray(ent.attribs) &&
                ent.attribs.length > 0
              ) {
                continue;
              }
              pushEntity(subEnt, combined, depth + 1);
            }
          }
        }
      }

      // Xử lý danh sách ATTRIB đi kèm INSERT (rất phổ biến trong khung tên AutoCAD)
      if (Array.isArray(ent.attribs)) {
        for (const attr of ent.attribs) {
          if (!attr || attr.isVisible === false) continue;
          const tBase = attr.text;
          const clean = cleanCadTextWithFont(tBase?.text ?? attr.mtext?.text, fontVniOf(tBase ?? attr));
          if (!clean) continue;
          const halign = Number(tBase?.halign ?? 0);
          const valign = Number(tBase?.valign ?? 0);
          const rawPt =
            (halign !== 0 || valign !== 0) && tBase?.endPoint
              ? tBase.endPoint
              : tBase?.startPoint ?? attr.alignmentPoint;
          if (!rawPt) continue;
          const p = applyMatrix(mat, rawPt.x ?? 0, rawPt.y ?? 0);
          const scale = matrixUniformScale(mat);
          const attrRotDeg =
            ((Number(tBase?.rotation ?? 0) * 180) / Math.PI) +
            matrixRotationDeg(mat);
          primitives.push({
            kind: 'TEXT',
            x: p.x,
            y: p.y,
            height: Math.max(0.5, (Number(tBase?.textHeight) || 2.5) * scale),
            text: clean,
            rotationDeg: attrRotDeg,
            hAlign:
              halign === 1 || halign === 4
                ? 'CENTER'
                : halign === 2
                  ? 'RIGHT'
                  : 'LEFT',
            vAlign: valign === 2 ? 'MIDDLE' : valign === 3 ? 'TOP' : 'BOTTOM',
            attribTag: String(attr.tag || attr.attrTag || '').trim() || undefined,
            colorIndex: normalizeColorIndex(attr.colorIndex) ?? colorIndex,
          });
        }
      }
      return;
    }

    if (type === 'ATTDEF') {
      const clean = cleanCadTextWithFont(ent.text?.text ?? ent.defaultValue, fontVniOf(ent));
      if (!clean) return;
      const rawPt = ent.text?.startPoint ?? ent.alignmentPoint;
      if (!rawPt) return;
      const p = applyMatrix(mat, rawPt.x ?? 0, rawPt.y ?? 0);
      const scale = matrixUniformScale(mat);
      primitives.push({
        kind: 'TEXT',
        x: p.x,
        y: p.y,
        height: Math.max(0.5, (Number(ent.text?.textHeight) || 2.5) * scale),
        text: clean,
        rotationDeg:
          ((Number(ent.text?.rotation ?? 0) * 180) / Math.PI) +
          matrixRotationDeg(mat),
        hAlign: 'LEFT',
        vAlign: 'BOTTOM',
        attribTag: String(ent.tag || ent.attrTag || '').trim() || undefined,
        colorIndex,
      });
    }
  };

  for (const ent of rootEntities) {
    pushEntity(ent, IDENTITY_MATRIX, 0);
  }

  return {
    primitives,
    blockCount: blockEntries.length,
  };
}

// ================= PARSER CHO FILE .DXF VĂN BẢN QUA DXF-PARSER =================
function extractPrimitivesFromDxfString(dxfText: string): {
  primitives: CadPrimitive[];
  blockCount: number;
} {
  const parser = new DxfParser();
  const parsed = parser.parseSync(dxfText);
  if (!parsed || !Array.isArray(parsed.entities)) {
    return { primitives: [], blockCount: 0 };
  }

  const blocks = parsed.blocks ?? {};
  const blockCount = Object.keys(blocks).length;
  const allEntities: any[] = parsed.entities;
  const modelEntities = allEntities.filter((e) => !e?.inPaperSpace);
  const paperEntities = allEntities.filter((e) => Boolean(e?.inPaperSpace));
  const rootEntities =
    modelEntities.length >= 2 || paperEntities.length === 0
      ? modelEntities
      : paperEntities;

  const primitives: CadPrimitive[] = [];

  const pushEntity = (ent: any, mat: Matrix2D, depth: number) => {
    if (!ent || primitives.length >= MAX_PRIMITIVES_LIMIT) return;
    if (ent.visible === false) return;

    const colorIndex = normalizeColorIndex(ent.colorIndex);
    const lineType = sanitizeLineType(ent.lineType);
    const type = String(ent.type || '').toUpperCase();

    if (type === 'LINE' && Array.isArray(ent.vertices) && ent.vertices.length >= 2) {
      const p1 = applyMatrix(mat, ent.vertices[0].x ?? 0, ent.vertices[0].y ?? 0);
      const p2 = applyMatrix(mat, ent.vertices[1].x ?? 0, ent.vertices[1].y ?? 0);
      primitives.push({
        kind: 'LINE',
        x1: p1.x,
        y1: p1.y,
        x2: p2.x,
        y2: p2.y,
        colorIndex,
        lineType,
      });
      return;
    }

    if (
      (type === 'LWPOLYLINE' || type === 'POLYLINE') &&
      Array.isArray(ent.vertices) &&
      ent.vertices.length >= 2
    ) {
      const closed = Boolean(ent.shape);
      const pts = ent.vertices.map((v: any) => {
        const tp = applyMatrix(mat, v.x ?? 0, v.y ?? 0);
        return {
          x: tp.x,
          y: tp.y,
          bulge:
            typeof v.bulge === 'number' && Math.abs(v.bulge) > 1e-5
              ? v.bulge
              : undefined,
        };
      });
      primitives.push({
        kind: 'POLYLINE',
        points: pts,
        closed,
        constantWidth:
          typeof ent.width === 'number' && ent.width > 0
            ? ent.width * matrixUniformScale(mat)
            : undefined,
        colorIndex,
        lineType,
      });
      return;
    }

    if (type === 'CIRCLE' && ent.center && typeof ent.radius === 'number') {
      const c = applyMatrix(mat, ent.center.x ?? 0, ent.center.y ?? 0);
      const r = Math.abs(ent.radius) * matrixUniformScale(mat);
      if (r > 0) {
        primitives.push({
          kind: 'CIRCLE',
          cx: c.x,
          cy: c.y,
          r,
          colorIndex,
        });
      }
      return;
    }

    if (type === 'ARC' && ent.center && typeof ent.radius === 'number') {
      const c = applyMatrix(mat, ent.center.x ?? 0, ent.center.y ?? 0);
      const r = Math.abs(ent.radius) * matrixUniformScale(mat);
      const rotDeg = matrixRotationDeg(mat);
      // dxf-parser stores ARC angles in radians
      const startDeg = ((Number(ent.startAngle ?? 0) * 180) / Math.PI) + rotDeg;
      const endDeg = ((Number(ent.endAngle ?? 0) * 180) / Math.PI) + rotDeg;
      if (r > 0) {
        primitives.push({
          kind: 'ARC',
          cx: c.x,
          cy: c.y,
          r,
          startDeg,
          endDeg,
          colorIndex,
        });
      }
      return;
    }

    if (type === 'SOLID' && Array.isArray(ent.points) && ent.points.length >= 3) {
      const pts = ent.points.map((pt: any) => applyMatrix(mat, pt.x ?? 0, pt.y ?? 0));
      primitives.push({
        kind: 'SOLID',
        points: pts,
        colorIndex,
      });
      return;
    }

    if (type === 'TEXT') {
      const clean = cleanCadTextWithFont(ent.text, undefined);
      if (!clean) return;
      const halign = Number(ent.halign ?? 0);
      const valign = Number(ent.valign ?? 0);
      const rawPt =
        (halign !== 0 || valign !== 0) && ent.endPoint
          ? ent.endPoint
          : ent.startPoint;
      if (!rawPt) return;
      const p = applyMatrix(mat, rawPt.x ?? 0, rawPt.y ?? 0);
      const scale = matrixUniformScale(mat);
      // dxf-parser stores TEXT rotation in degrees
      const rotDeg = Number(ent.rotation ?? 0) + matrixRotationDeg(mat);
      primitives.push({
        kind: 'TEXT',
        x: p.x,
        y: p.y,
        height: Math.max(0.5, (Number(ent.textHeight) || 2.5) * scale),
        text: clean,
        rotationDeg: rotDeg,
        hAlign: halign === 1 || halign === 4 ? 'CENTER' : halign === 2 ? 'RIGHT' : 'LEFT',
        vAlign: valign === 2 ? 'MIDDLE' : valign === 3 ? 'TOP' : 'BOTTOM',
        colorIndex,
      });
      return;
    }

    if (type === 'MTEXT') {
      const clean = cleanCadTextWithFont(ent.text, undefined);
      if (!clean) return;
      const rawPt = ent.position;
      if (!rawPt) return;
      const p = applyMatrix(mat, rawPt.x ?? 0, rawPt.y ?? 0);
      const scale = matrixUniformScale(mat);
      let rotDeg = Number(ent.rotation ?? 0);
      if (!rotDeg && ent.directionVector && (ent.directionVector.x || ent.directionVector.y)) {
        rotDeg =
          (Math.atan2(ent.directionVector.y ?? 0, ent.directionVector.x ?? 1) * 180) /
          Math.PI;
      }
      rotDeg += matrixRotationDeg(mat);
      const att = Number(ent.attachmentPoint ?? 1);
      const hAlign =
        att === 2 || att === 5 || att === 8
          ? 'CENTER'
          : att === 3 || att === 6 || att === 9
            ? 'RIGHT'
            : 'LEFT';
      const vAlign = att <= 3 ? 'TOP' : att <= 6 ? 'MIDDLE' : 'BOTTOM';
      primitives.push({
        kind: 'TEXT',
        x: p.x,
        y: p.y,
        height: Math.max(0.5, (Number(ent.height) || 2.5) * scale),
        text: clean,
        rotationDeg: rotDeg,
        hAlign,
        vAlign,
        maxWidth:
          typeof ent.width === 'number' && ent.width > 0
            ? ent.width * scale
            : undefined,
        colorIndex,
      });
      return;
    }

    if (type === 'INSERT' && ent.name && depth < 6) {
      const blk = blocks[ent.name];
      if (!blk || !Array.isArray(blk.entities)) return;
      const cols = Math.max(1, Number(ent.columnCount ?? 1));
      const rows = Math.max(1, Number(ent.rowCount ?? 1));
      const colSp = Number(ent.columnSpacing ?? 0);
      const rowSp = Number(ent.rowSpacing ?? 0);
      const rotRad = (Number(ent.rotation ?? 0) * Math.PI) / 180;
      const sx = Number(ent.xScale ?? 1) || 1;
      const sy = Number(ent.yScale ?? 1) || 1;
      const baseX = blk.position?.x ?? 0;
      const baseY = blk.position?.y ?? 0;

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const ox = (ent.position?.x ?? 0) + c * colSp;
          const oy = (ent.position?.y ?? 0) + r * rowSp;
          const localMat = makeInsertMatrix(ox, oy, sx, sy, rotRad, baseX, baseY);
          const combined = multiplyMatrix(mat, localMat);
          for (const subEnt of blk.entities) {
            pushEntity(subEnt, combined, depth + 1);
          }
        }
      }
    }
  };

  for (const ent of rootEntities) {
    pushEntity(ent, IDENTITY_MATRIX, 0);
  }

  return { primitives, blockCount };
}

function normalizeBoundsAndDetectMode(
  rawPrimitives: CadPrimitive[],
  fileName: string,
  sourceFormat: 'DWG' | 'DXF',
  blockCount: number
): CadTitleBlockTemplate {
  if (rawPrimitives.length === 0) {
    throw new Error(
      'Không tìm thấy đối tượng hình học (Line, Polyline, Text, Block) hợp lệ trong file CAD.'
    );
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const expand = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  for (const prim of rawPrimitives) {
    if (prim.kind === 'LINE') {
      expand(prim.x1, prim.y1);
      expand(prim.x2, prim.y2);
    } else if (prim.kind === 'POLYLINE' || prim.kind === 'SOLID') {
      for (const pt of prim.points) expand(pt.x, pt.y);
    } else if (prim.kind === 'CIRCLE' || prim.kind === 'ARC') {
      expand(prim.cx - prim.r, prim.cy - prim.r);
      expand(prim.cx + prim.r, prim.cy + prim.r);
    } else if (prim.kind === 'TEXT') {
      expand(prim.x, prim.y);
      expand(prim.x + prim.height * 2, prim.y + prim.height);
    }
  }

  const width = Math.max(1, maxX - minX);
  const height = Math.max(1, maxY - minY);

  // Dịch toàn bộ tọa độ về gốc (0, 0) tại góc dưới-trái bounding box
  const shifted: CadPrimitive[] = rawPrimitives.map((prim) => {
    if (prim.kind === 'LINE') {
      return {
        ...prim,
        x1: prim.x1 - minX,
        y1: prim.y1 - minY,
        x2: prim.x2 - minX,
        y2: prim.y2 - minY,
      };
    }
    if (prim.kind === 'POLYLINE') {
      return {
        ...prim,
        points: prim.points.map((pt) => ({
          ...pt,
          x: pt.x - minX,
          y: pt.y - minY,
        })),
      };
    }
    if (prim.kind === 'SOLID') {
      return {
        ...prim,
        points: prim.points.map((pt) => ({
          x: pt.x - minX,
          y: pt.y - minY,
        })),
      };
    }
    if (prim.kind === 'CIRCLE' || prim.kind === 'ARC') {
      return {
        ...prim,
        cx: prim.cx - minX,
        cy: prim.cy - minY,
      };
    }
    return {
      ...prim,
      x: prim.x - minX,
      y: prim.y - minY,
    };
  });

  // Nhận diện viền khung bản vẽ: nếu có → cắt bỏ đối tượng ngoài khung, gốc tọa độ = góc khung
  const rawAnalysis = analyzeFrame(shifted, width, height);
  if (rawAnalysis.frameRect) {
    const fr = rawAnalysis.frameRect;
    const cropped = cropToRect(shifted, fr);
    const frAnalysis = {
      frameRect: shiftRect(fr, -fr.x, -fr.y),
      titleBlockRect: shiftRect(rawAnalysis.titleBlockRect, -fr.x, -fr.y),
      drawingArea: shiftRect(rawAnalysis.drawingArea, -fr.x, -fr.y),
    };
    const croppedTexts = cropped.filter(
      (p): p is Extract<CadPrimitive, { kind: 'TEXT' }> => p.kind === 'TEXT'
    );
    return buildTemplate({
      fileName,
      sourceFormat,
      blockCount,
      placementMode: 'FULL_FRAME',
      bounds: {
        minX: minX + fr.x,
        minY: minY + fr.y,
        maxX: minX + fr.x + fr.w,
        maxY: minY + fr.y + fr.h,
        width: fr.w,
        height: fr.h,
      },
      primitives: cropped,
      textPrims: croppedTexts,
      analysis: frAnalysis,
    });
  }

  // Tự động nhận diện chế độ: Khung bản vẽ trọn bộ (A4/A3/A2/A1) vs Chỉ góc khung tên
  const aspect = width / height;
  const textPrims = shifted.filter(
    (p): p is Extract<CadPrimitive, { kind: 'TEXT' }> => p.kind === 'TEXT'
  );
  const textsInBottomRight = textPrims.filter(
    (t) => t.x >= width * 0.45 && t.y <= height * 0.45
  ).length;
  const hasOuterSpanLine = shifted.some((p) => {
    if (p.kind === 'LINE') {
      return (
        Math.abs(p.x2 - p.x1) >= width * 0.85 ||
        Math.abs(p.y2 - p.y1) >= height * 0.85
      );
    }
    if (p.kind === 'POLYLINE' && p.points.length >= 4) {
      const xs = p.points.map((pt) => pt.x);
      const ys = p.points.map((pt) => pt.y);
      const pw = Math.max(...xs) - Math.min(...xs);
      const ph = Math.max(...ys) - Math.min(...ys);
      return pw >= width * 0.85 && ph >= height * 0.85;
    }
    return false;
  });

  let placementMode: CadPlacementMode = 'TITLE_BLOCK_ONLY';
  if (
    aspect >= 1.15 &&
    aspect <= 1.85 &&
    hasOuterSpanLine &&
    (textPrims.length === 0 || textsInBottomRight / textPrims.length >= 0.55)
  ) {
    placementMode = 'FULL_FRAME';
  }

  return buildTemplate({
    fileName,
    sourceFormat,
    blockCount,
    placementMode,
    bounds: { minX, minY, maxX, maxY, width, height },
    primitives: shifted,
    textPrims,
    analysis: {},
  });
}

function buildTemplate(args: {
  fileName: string;
  sourceFormat: 'DWG' | 'DXF';
  blockCount: number;
  placementMode: CadPlacementMode;
  bounds: CadTitleBlockTemplate['bounds'];
  primitives: CadPrimitive[];
  textPrims: Array<Extract<CadPrimitive, { kind: 'TEXT' }>>;
  analysis: Pick<CadTitleBlockTemplate, 'frameRect' | 'titleBlockRect' | 'drawingArea'>;
}): CadTitleBlockTemplate {
  const tagSet = new Set<string>();
  for (const t of args.textPrims) {
    if (t.attribTag) tagSet.add(t.attribTag.toUpperCase());
    const matches = t.text.match(/\{\{?([A-Za-z0-9_]+)\}?\}/g);
    if (matches) {
      for (const m of matches) {
        tagSet.add(m.replace(/[{}]/g, '').toUpperCase());
      }
    }
  }
  const fields = detectLabelFields(args.primitives, args.analysis, args.bounds);

  return {
    id: `cad-tpl-${Date.now()}`,
    fileName: args.fileName,
    sourceFormat: args.sourceFormat,
    uploadedAt: new Date().toISOString(),
    placementMode: args.placementMode,
    enabled: true,
    stampSheetBadge: true,
    bounds: args.bounds,
    primitives: args.primitives,
    detectedTags: Array.from(tagSet),
    ...args.analysis,
    fields,
    vniConvertedCount: vniCounter,
    stats: {
      entityCount: args.primitives.length,
      blockCount: args.blockCount,
      textCount: args.textPrims.length,
    },
  };
}

let cachedLibreDwg: LibreDwg | null = null;

async function getLibreDwgInstance(wasmDir = '/wasm'): Promise<LibreDwg> {
  if (cachedLibreDwg) return cachedLibreDwg;
  cachedLibreDwg = await LibreDwg.create(wasmDir);
  return cachedLibreDwg;
}

/**
 * Đọc & chuẩn hóa file khung tên AutoCAD (.dwg hoặc .dxf) từ ArrayBuffer.
 */
export async function parseCadTitleBlockBuffer(
  buffer: ArrayBuffer,
  fileName: string,
  wasmDir = '/wasm'
): Promise<CadTitleBlockTemplate> {
  vniCounter = 0;
  const lower = fileName.toLowerCase();
  const isDxf = lower.endsWith('.dxf');
  const sourceFormat: 'DWG' | 'DXF' = isDxf ? 'DXF' : 'DWG';

  if (isDxf) {
    try {
      const text = new TextDecoder('utf-8').decode(buffer);
      if (text.includes('SECTION') && text.includes('ENTITIES')) {
        const res = extractPrimitivesFromDxfString(text);
        if (res.primitives.length > 0) {
          return normalizeBoundsAndDetectMode(
            res.primitives,
            fileName,
            sourceFormat,
            res.blockCount
          );
        }
      }
    } catch {
      // Fallback sang LibreDWG WASM bên dưới nếu DXF nhị phân hoặc cú pháp đặc biệt
    }
  }

  const libredwg = await getLibreDwgInstance(wasmDir);
  const fileType = isDxf ? Dwg_File_Type.DXF : Dwg_File_Type.DWG;
  const dwgPtr = libredwg.dwg_read_data(buffer, fileType);
  if (!dwgPtr) {
    throw new Error(
      `Không thể đọc file ${fileName}. Vui lòng kiểm tra file AutoCAD (.dwg / .dxf) hợp lệ.`
    );
  }

  try {
    const db = libredwg.convert(dwgPtr);
    const res = extractPrimitivesFromDwgDb(db);
    return normalizeBoundsAndDetectMode(
      res.primitives,
      fileName,
      sourceFormat,
      res.blockCount
    );
  } finally {
    libredwg.dwg_free(dwgPtr);
  }
}

export async function parseCadTitleBlockFile(
  file: File,
  wasmDir = '/wasm'
): Promise<CadTitleBlockTemplate> {
  const buffer = await file.arrayBuffer();
  return parseCadTitleBlockBuffer(buffer, file.name, wasmDir);
}

export interface CadTextStampContext {
  projectName: string;
  clientName: string;
  location: string;
  engineer: string;
  exportDate: string;
  sheetCode: string; // e.g., SLD-01
  totalCode: string; // e.g., 04
  sheetNumber: number;
  totalSheets: number;
  sheetTitle: string;
  totalPowerKw: number;
  breakerBrand: string;
  subSummary: string;
}

/**
 * Thay thế tự động các placeholder {PROJECT}, {SHEET_NO}, ... hoặc ATTRIB tag trong khung tên CAD.
 */
export function resolveCadTemplateText(
  rawText: string,
  attribTag: string | undefined,
  ctx: CadTextStampContext
): string {
  const sheetFull = `${ctx.sheetCode}/${ctx.totalCode}`;
  const tokenMap: Record<string, string> = {
    PROJECT: ctx.projectName,
    PROJECT_NAME: ctx.projectName,
    DU_AN: ctx.projectName,
    TEN_DU_AN: ctx.projectName,
    CONG_TRINH: ctx.projectName,
    CLIENT: ctx.clientName || '—',
    CHU_DAU_TU: ctx.clientName || '—',
    LOCATION: ctx.location || '—',
    DIA_DIEM: ctx.location || '—',
    ENGINEER: ctx.engineer || 'TPL Engineering',
    THIET_KE: ctx.engineer || 'TPL Engineering',
    NGUOI_VE: ctx.engineer || 'TPL Engineering',
    DESIGNED_BY: ctx.engineer || 'TPL Engineering',
    DATE: ctx.exportDate,
    NGAY: ctx.exportDate,
    SHEET_NO: sheetFull,
    SHEET_CODE: ctx.sheetCode,
    TOTAL_SHEETS: ctx.totalCode,
    SO_HIEU: sheetFull,
    KY_HIEU: sheetFull,
    MA_BAN_VE: ctx.sheetCode,
    BAN_VE: sheetFull,
    DRAWING_NO: sheetFull,
    SHEET_TITLE: ctx.sheetTitle,
    DRAWING_TITLE: ctx.sheetTitle,
    TEN_BAN_VE: ctx.sheetTitle,
    NOI_DUNG: ctx.sheetTitle,
    POWER_KW: `${ctx.totalPowerKw} kW`,
    BRAND: ctx.breakerBrand,
    SCALE: 'NTS',
    TY_LE: 'NTS',
  };

  let out = rawText.replace(/\{\{?([A-Za-z0-9_]+)\}?\}/g, (match, key) => {
    const upper = String(key).toUpperCase();
    return tokenMap[upper] !== undefined ? tokenMap[upper] : match;
  });

  if (out === rawText && attribTag) {
    const tagUpper = attribTag.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    if (tokenMap[tagUpper] !== undefined) {
      return tokenMap[tagUpper];
    }
  }

  return out;
}

/** Giá trị điền vào ô nhãn khung tên (khung không dùng Attribute) */
export function resolveCadFieldValue(key: CadFieldKey, ctx: CadTextStampContext): string {
  switch (key) {
    case 'SHEET_TITLE':
      return ctx.sheetTitle.toUpperCase();
    case 'SHEET_NO':
      return `${ctx.sheetCode}/${ctx.totalCode}`;
    case 'PROJECT':
      return ctx.projectName.toUpperCase();
    case 'ITEM':
      return 'HỆ THỐNG ĐIỆN HẠ THẾ';
    case 'OWNER':
      return ctx.clientName && ctx.clientName !== '—' ? ctx.clientName.toUpperCase() : '';
    case 'DATE':
      return ctx.exportDate;
    case 'SCALE':
      return 'NTS';
    case 'DESIGNER':
      return ctx.engineer;
    default:
      return '';
  }
}

export function loadSavedCadTemplate(): CadTitleBlockTemplate | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(STORAGE_KEY_CAD_TEMPLATE);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CadTitleBlockTemplate;
    if (!parsed || !Array.isArray(parsed.primitives) || !parsed.bounds) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveCadTemplate(template: CadTitleBlockTemplate): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    localStorage.setItem(STORAGE_KEY_CAD_TEMPLATE, JSON.stringify(template));
    return true;
  } catch {
    return false;
  }
}

export function clearSavedCadTemplate(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(STORAGE_KEY_CAD_TEMPLATE);
  } catch {
    // ignore
  }
}
