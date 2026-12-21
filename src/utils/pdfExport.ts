import { transformerModeRows as buildTransformerModeRows } from './transformerModeRows';
import { isPanelKind } from './nodeKind';
import { jsPDF } from 'jspdf';
import { BREAKER_BRAND_LABELS } from '../data/standards';
import { DEFAULT_TPL_FIRM_NAME, getDefaultTplLogoDataUrl } from '../data/tplLogo';
import { GeneratorCalculation, ModeLoad, Project, SystemCalculationResult } from '../types/electrical';
import { registerPdfFonts, setPdfFont } from './pdfFonts';
import { buildPdfSldPages } from './sldPdfPages';
import { renderSvgToPdfVector } from './svgToPdfVector';
import { ensureProjectSubstations } from './treeHelpers';
import {
  CalculatedNodeResult,
} from '../types/electrical';
import {
  normalizePdfExportOptions,
  orderScheduleRows,
  PdfExportOptions,
  resolveScheduleColumns,
  ScheduleColumnDef,
  sectionNumbers,
  SPD_TABLE_COLUMNS,
  spdTableRow,
  statusColorOf,
} from './pdfExportOptions';

// Tọa độ thiết kế logic (tỷ lệ chuẩn A4 Landscape 297 × 210 mm)
const PAGE_W = 2380;
const PAGE_H = 1680;
const MARGIN_X = 96;
const MARGIN_TOP = 88;
const MARGIN_BOTTOM = 84;
const CONTENT_W = PAGE_W - MARGIN_X * 2;

// Độ phân giải thực 300 DPI cho bản xem trước trên Canvas
const PREVIEW_W = 3508;
const PREVIEW_H = 2480;

// Hệ số quy đổi từ tọa độ logic sang mm & pt của A4 Landscape (297 × 210 mm)
const A4_W_MM = 297;
const A4_H_MM = 210;
const PX_TO_MM_X = A4_W_MM / PAGE_W;
const PX_TO_MM_Y = A4_H_MM / PAGE_H;
const PX_TO_PT = PX_TO_MM_Y * (72 / 25.4) * 0.96;

const FONT_SANS = '"Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
const FONT_MONO = '"JetBrains Mono", ui-monospace, monospace';

const mx = (px: number) => px * PX_TO_MM_X;
const my = (px: number) => px * PX_TO_MM_Y;
const mw = (px: number) => px * PX_TO_MM_X;
const mh = (px: number) => px * PX_TO_MM_Y;
const pt = (px: number) => px * PX_TO_PT;

function createPageCanvas(): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = PREVIEW_W;
  canvas.height = PREVIEW_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Trình duyệt không hỗ trợ Canvas 2D để tạo PDF.');
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, PREVIEW_W, PREVIEW_H);
  ctx.setTransform(PREVIEW_W / PAGE_W, 0, 0, PREVIEW_H / PAGE_H, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return { canvas, ctx };
}

function drawPageFooter(
  ctx: CanvasRenderingContext2D,
  project: Project,
  pageNumber: number,
  totalPagesPlaceholder?: number
) {
  const y = PAGE_H - 42;
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(MARGIN_X, y - 22);
  ctx.lineTo(PAGE_W - MARGIN_X, y - 22);
  ctx.stroke();

  ctx.fillStyle = '#64748B';
  ctx.font = `500 20px ${FONT_SANS}`;
  ctx.textAlign = 'left';
  ctx.fillText(
    `LowVoltageCal · ${project.name} · ${project.settings.standardLabel}`,
    MARGIN_X,
    y
  );

  ctx.textAlign = 'right';
  ctx.font = `600 20px ${FONT_MONO}`;
  const pageLabel = totalPagesPlaceholder
    ? `Trang ${pageNumber} / ${totalPagesPlaceholder}`
    : `Trang ${pageNumber}`;
  ctx.fillText(pageLabel, PAGE_W - MARGIN_X, y);
  ctx.textAlign = 'left';
}

function drawTruncatedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  align: CanvasTextAlign = 'left'
) {
  ctx.textAlign = align;
  let str = text;
  if (ctx.measureText(str).width > maxWidth) {
    while (str.length > 1 && ctx.measureText(`${str}…`).width > maxWidth) {
      str = str.slice(0, -1);
    }
    str = `${str}…`;
  }
  ctx.fillText(str, x, y);
  ctx.textAlign = 'left';
}

function formatViDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return isoDate;
}

async function loadImageFromDataUrl(
  dataUrl?: string
): Promise<HTMLImageElement | null> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return null;
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Invalid logo'));
      image.src = dataUrl;
    });
  } catch {
    return null;
  }
}

interface PdfLogoAsset {
  dataUrl: string;
  format: 'PNG' | 'JPEG';
  width: number;
  height: number;
}

function readPngDimensionsFromBase64(b64: string): { width: number; height: number } | null {
  try {
    const bin = atob(b64.slice(0, 64));
    if (bin.length < 24) return null;
    const w =
      ((bin.charCodeAt(16) & 0xff) << 24) |
      ((bin.charCodeAt(17) & 0xff) << 16) |
      ((bin.charCodeAt(18) & 0xff) << 8) |
      (bin.charCodeAt(19) & 0xff);
    const h =
      ((bin.charCodeAt(20) & 0xff) << 24) |
      ((bin.charCodeAt(21) & 0xff) << 16) |
      ((bin.charCodeAt(22) & 0xff) << 8) |
      (bin.charCodeAt(23) & 0xff);
    if (w > 0 && h > 0) return { width: w, height: h };
    return null;
  } catch {
    return null;
  }
}

async function loadLogoForPdf(dataUrl?: string): Promise<PdfLogoAsset | null> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return null;

  if (typeof document === 'undefined') {
    const pngMatch = /^data:image\/png;base64,(.+)$/i.exec(dataUrl);
    if (pngMatch) {
      const dims = readPngDimensionsFromBase64(pngMatch[1]);
      if (dims) {
        return { dataUrl, format: 'PNG', width: dims.width, height: dims.height };
      }
    }
    return null;
  }

  const img = await loadImageFromDataUrl(dataUrl);
  if (!img || img.width <= 0 || img.height <= 0) return null;

  if (dataUrl.startsWith('data:image/png')) {
    return { dataUrl, format: 'PNG', width: img.width, height: img.height };
  }
  if (dataUrl.startsWith('data:image/jpeg') || dataUrl.startsWith('data:image/jpg')) {
    return { dataUrl, format: 'JPEG', width: img.width, height: img.height };
  }

  // Chuyển SVG / WebP sang PNG độ phân giải cao để nhúng vào PDF
  const targetW = Math.max(img.width, 800);
  const targetH = Math.max(1, Math.round((targetW * img.height) / img.width));
  const c = document.createElement('canvas');
  c.width = targetW;
  c.height = targetH;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, targetW, targetH);
  return {
    dataUrl: c.toDataURL('image/png'),
    format: 'PNG',
    width: targetW,
    height: targetH,
  };
}

async function drawPageHeaderBanner(
  ctx: CanvasRenderingContext2D,
  project: Project
): Promise<number> {
  const y = MARGIN_TOP;
  const boxH = 144;
  const rowH = 48;
  const logoBoxW = 540;
  const rightX = MARGIN_X + logoBoxW;
  const rightW = CONTENT_W - logoBoxW;

  // Khung bao 2 cột 3 hàng nền trắng
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(MARGIN_X, y, CONTENT_W, boxH);
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 1.6;
  ctx.strokeRect(MARGIN_X, y, CONTENT_W, boxH);

  // Vách dọc ngăn ô Logo và 3 dòng thông tin
  ctx.beginPath();
  ctx.moveTo(rightX, y);
  ctx.lineTo(rightX, y + boxH);
  ctx.stroke();

  // 2 vách ngang bên phải
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(rightX, y + rowH);
  ctx.lineTo(MARGIN_X + CONTENT_W, y + rowH);
  ctx.moveTo(rightX, y + rowH * 2);
  ctx.lineTo(MARGIN_X + CONTENT_W, y + rowH * 2);
  ctx.stroke();

  // Ô trái: Logo công ty (căn giữa giữ đúng tỷ lệ)
  const effectiveLogo =
    project.logoDataUrl !== undefined
      ? project.logoDataUrl
      : getDefaultTplLogoDataUrl();
  const logoImg = await loadImageFromDataUrl(effectiveLogo);
  if (logoImg) {
    const padX = 20;
    const padY = 12;
    const scale = Math.min(
      (logoBoxW - padX * 2) / Math.max(1, logoImg.width),
      (boxH - padY * 2) / Math.max(1, logoImg.height)
    );
    const drawW = logoImg.width * scale;
    const drawH = logoImg.height * scale;
    const dx = MARGIN_X + (logoBoxW - drawW) / 2;
    const dy = y + (boxH - drawH) / 2;
    ctx.drawImage(logoImg, dx, dy, drawW, drawH);
  } else {
    ctx.fillStyle = '#B91C1C';
    ctx.font = `700 26px ${FONT_SANS}`;
    ctx.textAlign = 'center';
    ctx.fillText('TPLCONS · LOWVOLTAGECAL', MARGIN_X + logoBoxW / 2, y + boxH / 2 + 2);
    ctx.fillStyle = '#64748B';
    ctx.font = `600 15px ${FONT_MONO}`;
    ctx.fillText('22kV / 0.4kV · IEC 60364', MARGIN_X + logoBoxW / 2, y + boxH / 2 + 28);
    ctx.textAlign = 'left';
  }

  // Ô phải dòng 1: Tên công ty in hoa màu đỏ đậm TPL
  const firmText = (
    project.designFirm || DEFAULT_TPL_FIRM_NAME
  ).toUpperCase();
  ctx.fillStyle = '#B91C1C';
  ctx.font = `700 26px ${FONT_SANS}`;
  drawTruncatedText(ctx, firmText, rightX + 22, y + 33, rightW - 40);

  // Ô phải dòng 2: Tên dự án (+ Chủ đầu tư nếu có)
  const projectLine = `Dự án: ${project.name}${
    project.clientName ? `   ·   Chủ đầu tư: ${project.clientName}` : ''
  }`;
  ctx.fillStyle = '#0F172A';
  ctx.font = `600 21px ${FONT_SANS}`;
  drawTruncatedText(ctx, projectLine, rightX + 22, y + rowH + 31, rightW - 40);

  // Ô phải dòng 3: Ngày xuất · Kỹ sư thiết kế · Địa điểm · Hãng CB
  const brandLabel =
    BREAKER_BRAND_LABELS[project.settings.breakerBrand || 'SCHNEIDER'];
  const metaLine = `Ngày xuất: ${formatViDate(
    project.updatedAt
  )}   ·   Kỹ sư thiết kế: ${project.engineer || 'Chưa cập nhật'}   ·   Địa điểm: ${
    project.location || 'Chưa cập nhật'
  }   ·   Hãng CB: ${brandLabel}`;
  ctx.fillStyle = '#475569';
  ctx.font = `500 18.5px ${FONT_SANS}`;
  drawTruncatedText(ctx, metaLine, rightX + 22, y + rowH * 2 + 31, rightW - 40);

  // Dải tiêu đề thuyết minh ngay dưới khung (Đỏ - Xám - Trắng)
  const subY = y + boxH + 34;
  ctx.fillStyle = '#B91C1C';
  ctx.font = `700 19px ${FONT_SANS}`;
  ctx.fillText('THUYẾT MINH TÍNH TOÁN THIẾT KẾ ĐIỆN HẠ THẾ 22kV/0.4kV', MARGIN_X, subY);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#475569';
  ctx.font = `500 18px ${FONT_MONO}`;
  ctx.fillText(
    `3P-4W 400/230V · 50Hz · ${project.settings.standardLabel}`,
    PAGE_W - MARGIN_X,
    subY
  );
  ctx.textAlign = 'left';

  const ruleY = subY + 14;
  ctx.strokeStyle = '#B91C1C';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(MARGIN_X, ruleY);
  ctx.lineTo(PAGE_W - MARGIN_X, ruleY);
  ctx.stroke();

  return ruleY + 34;
}

interface TableColumn {
  label: string;
  width: number;
  align?: 'left' | 'right' | 'center';
  mono?: boolean;
  /** Chữ dài hơn ô → xuống dòng, dòng bảng tự cao lên */
  wrap?: boolean;
}

/** Khoảng cách dòng chữ trong ô bảng (đơn vị thiết kế logic) */
const CELL_LINE_H = 22;
const CELL_PAD_X = 10;

/** Ngắt chữ theo khoảng trắng cho vừa maxW; từ quá dài thì cắt theo ký tự */
function wrapCellText(text: string, maxW: number, measure: (s: string) => number): string[] {
  const lines: string[] = [];
  let cur = '';
  for (const word of text.split(' ')) {
    const cand = cur ? `${cur} ${word}` : word;
    if (measure(cand) <= maxW) {
      cur = cand;
      continue;
    }
    if (cur) lines.push(cur);
    let w = word;
    while (w.length > 1 && measure(w) > maxW) {
      let k = w.length - 1;
      while (k > 1 && measure(w.slice(0, k)) > maxW) k--;
      // Ưu tiên ngắt sau dấu nối trong mã (UPS-PRO-3F → UPS-PRO- / 3F)
      const sep = Math.max(...['-', '/', '_', '.', '·'].map((c) => w.slice(0, k).lastIndexOf(c)));
      if (sep > 0 && sep < k - 1) k = sep + 1;
      lines.push(w.slice(0, k));
      w = w.slice(k);
    }
    cur = w;
  }
  if (cur || lines.length === 0) lines.push(cur);
  return lines;
}

/**
 * Bố cục 1 dòng bảng: các cột wrap được ngắt dòng, chiều cao dòng = max(rowH, số dòng chữ).
 * measureFor(col) trả hàm đo độ rộng chữ (cùng đơn vị với maxW truyền vào qua toMeasureUnit).
 */
function layoutTableRow(
  columns: TableColumn[],
  values: string[],
  rowH: number,
  measureFor: (col: TableColumn) => (s: string) => number,
  toMeasureUnit: (w: number) => number = (w) => w
): { h: number; lines: (string[] | null)[] } {
  let maxLines = 1;
  const lines = columns.map((col, i) => {
    if (!col.wrap) return null;
    const ls = wrapCellText(values[i] ?? '', toMeasureUnit(col.width - CELL_PAD_X * 2), measureFor(col));
    maxLines = Math.max(maxLines, ls.length);
    return ls;
  });
  const h = maxLines > 1 ? Math.max(rowH, maxLines * CELL_LINE_H + 18) : rowH;
  return { h, lines };
}

function canvasRowLayout(
  ctx: CanvasRenderingContext2D,
  columns: TableColumn[],
  values: string[],
  rowH: number,
  bold?: boolean
) {
  return layoutTableRow(columns, values, rowH, (col) => {
    ctx.font = `${bold ? '700' : '500'} 17.5px ${col.mono ? FONT_MONO : FONT_SANS}`;
    return (str) => ctx.measureText(str).width;
  });
}

function drawTableHeaderRow(
  ctx: CanvasRenderingContext2D,
  columns: TableColumn[],
  y: number,
  rowH: number
): number {
  ctx.font = `700 18px ${FONT_SANS}`;
  const layout = layoutTableRow(columns, columns.map((c) => c.label), rowH, () => (str) => ctx.measureText(str).width);
  rowH = layout.h;
  ctx.fillStyle = '#334155';
  ctx.fillRect(MARGIN_X, y, CONTENT_W, rowH);

  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 1.2;
  ctx.strokeRect(MARGIN_X, y, CONTENT_W, rowH);

  let curX = MARGIN_X;
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 18px ${FONT_SANS}`;

  for (let i = 0; i < columns.length; i++) {
    const col = columns[i];
    if (i > 0) {
      ctx.beginPath();
      ctx.moveTo(curX, y);
      ctx.lineTo(curX, y + rowH);
      ctx.stroke();
    }
    const pad = 10;
    const tx =
      col.align === 'right'
        ? curX + col.width - pad
        : col.align === 'center'
          ? curX + col.width / 2
          : curX + pad;
    const labelLines = layout.lines[i] ?? [col.label];
    const top = y + (rowH - labelLines.length * CELL_LINE_H) / 2;
    labelLines.forEach((line, li) => {
      drawTruncatedText(ctx, line, tx, top + CELL_LINE_H * li + 17, col.width - pad * 2, col.align || 'left');
    });
    curX += col.width;
  }

  // Red bottom accent border
  ctx.strokeStyle = '#DC2626';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(MARGIN_X, y + rowH);
  ctx.lineTo(MARGIN_X + CONTENT_W, y + rowH);
  ctx.stroke();

  return y + rowH;
}


/** Các dòng "tải theo kịch bản vận hành" dưới dòng MBA trong bảng Nguồn điện */
function transformerModeRows(
  tr: SystemCalculationResult['substations'][number]['transformer'],
  trKva: number,
  gens: GeneratorCalculation[]
): string[][] {
  return buildTransformerModeRows(tr, trKva, gens).map((r) => [
    `   ↳ ${r.label}`,
    r.source,
    '',
    `${r.pKw.toFixed(1)}`,
    `${r.sKva.toFixed(1)} kVA`,
    r.cosPhi !== null ? `${r.cosPhi.toFixed(2)}` : '—',
    r.loadingPercent !== null ? `${r.loadingPercent.toFixed(1)}%` : '—',
    r.note,
  ]);
}
function drawTableDataRow(
  ctx: CanvasRenderingContext2D,
  columns: TableColumn[],
  values: string[],
  y: number,
  rowH: number,
  opts?: { highlightBg?: string; bold?: boolean; statusColor?: string }
): number {
  const layout = canvasRowLayout(ctx, columns, values, rowH, opts?.bold);
  const minRowH = rowH;
  rowH = layout.h;
  if (opts?.highlightBg) {
    ctx.fillStyle = opts.highlightBg;
    ctx.fillRect(MARGIN_X, y, CONTENT_W, rowH);
  }

  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1;
  ctx.strokeRect(MARGIN_X, y, CONTENT_W, rowH);

  let curX = MARGIN_X;
  for (let i = 0; i < columns.length; i++) {
    const col = columns[i];
    if (i > 0) {
      ctx.beginPath();
      ctx.moveTo(curX, y);
      ctx.lineTo(curX, y + rowH);
      ctx.stroke();
    }

    const isLast = i === columns.length - 1;
    ctx.fillStyle =
      isLast && opts?.statusColor ? opts.statusColor : '#0F172A';
    const weight = opts?.bold || (isLast && opts?.statusColor) ? '700' : '500';
    ctx.font = `${weight} 17.5px ${col.mono ? FONT_MONO : FONT_SANS}`;

    const pad = 10;
    const tx =
      col.align === 'right'
        ? curX + col.width - pad
        : col.align === 'center'
          ? curX + col.width / 2
          : curX + pad;

    const wrapped = layout.lines[i];
    if (wrapped) {
      const top = y + (rowH - wrapped.length * CELL_LINE_H) / 2;
      wrapped.forEach((line, li) => {
        drawTruncatedText(ctx, line, tx, top + CELL_LINE_H * li + 17, col.width - pad * 2, col.align || 'left');
      });
    } else {
      drawTruncatedText(
        ctx,
        values[i] ?? '',
        tx,
        y + rowH / 2 + minRowH * 0.15,
        col.width - pad * 2,
        col.align || 'left'
      );
    }
    curX += col.width;
  }

  return y + rowH;
}

async function renderSvgXmlToImage(
  svgXml: string,
  naturalW: number,
  naturalH: number,
  targetDrawW: number
): Promise<HTMLImageElement | null> {
  const dpiFactor = PREVIEW_W / PAGE_W;
  const rasterW = Math.min(
    6144,
    Math.max(1800, Math.round(targetDrawW * dpiFactor * 1.5))
  );
  const rasterH = Math.max(
    480,
    Math.round((rasterW * Math.max(1, naturalH)) / Math.max(1, naturalW))
  );

  // Sửa regex hỗ trợ kích thước thập phân (vd: 1389.6) & bật geometricPrecision để ảnh xem trước sắc nét
  const sizedSvg = svgXml
    .replace(
      /width="[\d.]+"\s+height="[\d.]+"/,
      `width="${rasterW}" height="${rasterH}" shape-rendering="geometricPrecision" text-rendering="geometricPrecision"`
    );
  const svgBlob = new Blob([sizedSvg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = (err) => reject(err);
      image.src = url;
    });
    return img;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function buildSection1AndScheduleRows(
  project: Project,
  calc: SystemCalculationResult,
  options?: PdfExportOptions
) {
  const substations = ensureProjectSubstations(project);
  const isMultiScope = calc.totals.msbCount > 1;

  const trCols: TableColumn[] = [
    { label: 'Thiết bị / Hạng mục', width: 470, align: 'left' },
    { label: 'Công suất', width: 180, align: 'right', mono: true },
    { label: 'In / Ib (A)', width: 170, align: 'right', mono: true },
    { label: 'Ptt (kW)', width: 160, align: 'right', mono: true },
    { label: 'Stt / Thông số', width: 210, align: 'right', mono: true },
    { label: 'cos φ', width: 260, align: 'center', mono: true },
    { label: 'Mang tải', width: 160, align: 'right', mono: true },
    { label: 'Ik3 (kA) / Đánh giá', width: 578, align: 'left', mono: true },
  ];

  const opts = normalizePdfExportOptions(options);
  const spdRows = calc.orderedNodes.filter((n) => !!n.spd);
  // Không tủ nào có SPD (tắt tính SPD trong cài đặt dự án) → bỏ mục SPD
  if (spdRows.length === 0) opts.sections = { ...opts.sections, spd: false };
  const secNo = sectionNumbers(opts);
  const scheduleDefs = resolveScheduleColumns(opts.layers, isMultiScope, CONTENT_W);
  const scheduleCols: TableColumn[] = scheduleDefs.map((d) => ({
    label: d.label,
    width: d.width,
    align: d.align,
    mono: d.mono,
    wrap: d.wrap,
  }));
  const hasTextSections =
    opts.sections.sources ||
    opts.sections.phase ||
    opts.sections.schedule ||
    opts.sections.spd;

  return {
    substations,
    isMultiScope,
    trCols,
    scheduleCols,
    scheduleDefs,
    opts,
    secNo,
    spdRows,
    hasTextSections,
  };
}

function scheduleRowCells(row: CalculatedNodeResult, defs: ScheduleColumnDef[], parentCode: string) {
  return {
    values: defs.map((d) => d.value(row, parentCode)),
    statusColor: statusColorOf(row),
    isPanel: isPanelKind(row.kind),
  };
}

function spdSectionTitle(n: number): string {
  return `${n}. Chống sét lan truyền SPD (IEC 60364-5-53 §534 · IEC 61643-11 · IEC 62305)`;
}

function spdBasisText(project: Project): string {
  const s = project.settings;
  return s.hasExternalLps
    ? `Công trình CÓ hệ thống chống sét đánh thẳng (LPL ${s.lpsClass ?? 'III'}) → tủ đầu nguồn MSB dùng SPD Type 1+2; các tủ phân phối dùng Type 2, cần bổ sung khi cách SPD cấp trên ≥ 10 m. Uc ≥ 1.1·U0; dây đấu nối SPD tổng chiều dài ≤ 0.5 m.`
    : `Công trình KHÔNG có hệ thống chống sét đánh thẳng → tủ đầu nguồn MSB dùng SPD Type 2; các tủ phân phối dùng Type 2, cần bổ sung khi cách SPD cấp trên ≥ 10 m. Uc ≥ 1.1·U0; dây đấu nối SPD tổng chiều dài ≤ 0.5 m.`;
}

const SPD_COLS: TableColumn[] = SPD_TABLE_COLUMNS;
/**
 * Tạo danh sách các trang Canvas A4 Landscape 300 DPI sắc nét cho Xem trước PDF
 */
export async function buildPdfReportPages(
  project: Project,
  calc: SystemCalculationResult,
  _sldSvgElement?: SVGSVGElement | null,
  options?: PdfExportOptions
): Promise<HTMLCanvasElement[]> {
  if (document.fonts?.ready) {
    await document.fonts.ready;
  }

  const pages: HTMLCanvasElement[] = [];
  const { substations, trCols, scheduleCols, scheduleDefs, opts, secNo, spdRows, hasTextSections } =
    buildSection1AndScheduleRows(project, calc, options);

  // ================= PAGE 1: MBA, MÁY PHÁT, TỦ BÙ, CÂN BẰNG PHA & MỞ ĐẦU BẢNG TẢI =================
  let { canvas, ctx } = createPageCanvas();
  let y = hasTextSections ? await drawPageHeaderBanner(ctx, project) : MARGIN_TOP;

  if (opts.sections.sources) {
  ctx.fillStyle = '#B91C1C';
  ctx.font = `700 24px ${FONT_SANS}`;
  ctx.fillText(
    `${secNo.sources}. Kết quả tính toán Nguồn điện: MBA 22/0.4kV, Máy phát điện dự phòng & Tủ bù`,
    MARGIN_X,
    y
  );
  y += 20;
  y = drawTableHeaderRow(ctx, trCols, y, 44);

  const ensureSection1Space = (neededH: number) => {
    if (y + neededH > PAGE_H - MARGIN_BOTTOM) {
      pages.push(canvas);
      const next = createPageCanvas();
      canvas = next.canvas;
      ctx = next.ctx;
      ctx.fillStyle = '#B91C1C';
      ctx.font = `700 22px ${FONT_SANS}`;
      ctx.fillText(
        `${secNo.sources}. Kết quả tính toán Nguồn điện (tiếp theo)`,
        MARGIN_X,
        MARGIN_TOP
      );
      y = drawTableHeaderRow(ctx, trCols, MARGIN_TOP + 22, 44);
    }
  };

  for (const subCalc of calc.substations) {
    const subCfg =
      substations.find((s) => s.id === subCalc.substationId) ?? substations[0];
    const tr = subCalc.transformer;

    ensureSection1Space(44);
    y = drawTableDataRow(
      ctx,
      trCols,
      [
        `[${subCalc.substationCode}] ${subCfg.transformer.name}`,
        `${subCfg.transformer.kva} kVA`,
        `${tr.ratedCurrentA} A`,
        `${tr.loadAfterKw}`,
        `${tr.loadAfterKva} kVA`,
        `${tr.cosPhiBefore} → ${tr.cosPhiAfter}`,
        `${tr.loadingPercentAfter}%`,
        `Ik3 = ${tr.ik3SecondaryKa} kA · ipk = ${tr.ipkSecondaryKa} kA`,
      ],
      y,
      44,
      { bold: true }
    );
    {
      for (const row of transformerModeRows(tr, subCfg.transformer.kva, subCalc.msbs.map((m) => m.generator))) {
        ensureSection1Space(30);
        y = drawTableDataRow(ctx, trCols, row, y, 30);
      }
    }

    for (const msbCalc of subCalc.msbs) {
      const msbCfg = subCfg.msbs.find((m) => m.id === msbCalc.msbId);
      const busbar = msbCalc.busbar;
      const cap = msbCalc.capacitor;
      const gen = msbCalc.generator;

      ensureSection1Space(44);
      const busStatusColor =
        busbar.status === 'PASS'
          ? '#15803D'
          : busbar.status === 'WARNING'
            ? '#B45309'
            : '#B91C1C';
      y = drawTableDataRow(
        ctx,
        trCols,
        [
          `[${subCalc.substationCode} · ${msbCalc.msbCode}] Thanh cái tổng Busbar (${busbar.material} ${busbar.barSizeMm})`,
          `In=${busbar.ratedCurrentA} A`,
          `Ib=${busbar.loadCurrentA} A`,
          `${msbCalc.feederResult.activePowerKw}`,
          `${msbCalc.feederResult.apparentPowerKva} kVA`,
          `${busbar.poles}`,
          `${busbar.loadingPercent}%`,
          `Icw=${busbar.icwKa}kA · Ik3=${msbCalc.feederResult.ik3MaxKa}kA`,
        ],
        y,
        44,
        {
          highlightBg: '#F8FAFC',
          statusColor: busStatusColor,
        }
      );

      if (cap.enabled) {
        ensureSection1Space(44);
        y = drawTableDataRow(
          ctx,
          trCols,
          [
            `[${subCalc.substationCode} · ${msbCalc.msbCode}] Tủ bù (${cap.recommendedSteps} × ${cap.stepSizeKvar} kVAr)`,
            `${cap.installedKvar} kVAr`,
            `${cap.ratedCurrentA} A`,
            '—',
            `MCCB ${cap.breakerInA}A (${cap.breakerIcuKa}kA)`,
            `${cap.cosPhiBefore} → ${cap.cosPhiAfter}`,
            '—',
            cap.evnCompliant ? 'Đạt chuẩn EVN (≥ 0.90)' : 'Chưa đạt (< 0.90)',
          ],
          y,
          44,
          {
            highlightBg: '#F8FAFC',
            statusColor: cap.evnCompliant ? '#15803D' : '#B91C1C',
          }
        );
      }

      if (gen.enabled) {
        ensureSection1Space(88);
        const genStatusColor =
          gen.status === 'PASS'
            ? '#15803D'
            : gen.status === 'WARNING'
              ? '#B45309'
              : '#B91C1C';
        const opModeLabel =
          (msbCfg?.generator.operationMode ?? project.generator.operationMode) ===
          'PRIORITY_ONLY'
            ? 'Ưu tiên'
            : 'Toàn tải';

        y = drawTableDataRow(
          ctx,
          trCols,
          [
            `[${subCalc.substationCode} · ${msbCalc.msbCode}] ${
              msbCfg?.generator.name ?? 'Máy phát điện'
            } (${gen.unitCount}×${gen.unitKva} kVA)`,
            `${gen.totalGenKva} kVA`,
            `${gen.totalRatedCurrentA} A`,
            `${gen.requiredKw}`,
            `${gen.requiredKva} kVA`,
            `${gen.requiredCosPhi} (${opModeLabel})`,
            `${gen.loadingPercent}%`,
            `Ik3=${gen.ik3TotalKa}kA · ${gen.unitBreakerLabel} · ${gen.unitCableLabel}`,
          ],
          y,
          44,
          {
            bold: true,
            statusColor: genStatusColor,
          }
        );

        y = drawTableDataRow(
          ctx,
          trCols,
          [
            `[${subCalc.substationCode} · ${msbCalc.msbCode}] ${
              gen.requiresSyncPanel
                ? `Tủ hòa ${gen.syncPanelCode} & ${gen.atsLabel}`
                : `Bộ ATS ${gen.atsLabel}`
            }`,
            gen.requiresSyncPanel
              ? `${gen.totalGenKva} kVA`
              : `Khung ${gen.atsRatingA}A`,
            `${gen.atsRatingA} A`,
            '—',
            gen.requiresSyncPanel ? gen.syncBreakerLabel : 'Liên động MBA-MPĐ',
            '—',
            '—',
            gen.requiresSyncPanel
              ? `CB tổng ${gen.syncPanelCode}: ${gen.syncBreakerLabel} · ${gen.syncCableLabel}`
              : `${gen.atsLabel} (${gen.unitBreakerModel})`,
          ],
          y,
          44,
          {
            highlightBg: '#F8FAFC',
          }
        );
      }

      for (const nRes of msbCalc.orderedNodes) {
        if (!nRes.ups?.enabled) continue;
        const u = nRes.ups;
        ensureSection1Space(44);
        const upsStatusColor =
          u.status === 'PASS'
            ? '#1D4ED8'
            : u.status === 'WARNING'
              ? '#B45309'
              : '#B91C1C';
        y = drawTableDataRow(
          ctx,
          trCols,
          [
            `[${subCalc.substationCode} · ${msbCalc.msbCode}] UPS tủ ${nRes.code} (${u.redundancy === 'N_PLUS_1' ? 'N+1' : 'N'})`,
            `${u.totalUnits}×${u.unitKva}=${u.installedTotalKva} kVA`,
            `Iin=${u.inputCurrentWithChargeA} A`,
            `${u.loadKw}`,
            `Smin=${u.minRequiredKva} kVA`,
            `${u.autonomyMinutes}p · ${u.dcBusVoltageV}V/${u.batteryBankAh}Ah`,
            `${u.loadingPercent}%`,
            `CB vào ≥ ${u.recommendedInputCbA}A · ${u.status === 'PASS' ? 'Đạt (IEC 62040)' : u.status === 'WARNING' ? 'Cảnh báo' : 'Không đạt'}`,
          ],
          y,
          44,
          {
            highlightBg: '#EFF6FF',
            statusColor: upsStatusColor,
          }
        );
      }
    }
  }

  if (calc.totals.substationCount > 1) {
    ensureSection1Space(44);
    y = drawTableDataRow(
      ctx,
      trCols,
      [
        `Tổng hệ thống (${calc.totals.substationCount} Trạm BA · ${calc.totals.msbCount} Tủ MSB)`,
        `${calc.totals.totalTransformerKva} kVA`,
        '—',
        `${calc.totals.totalLoadBeforeKw}`,
        `${calc.totals.totalLoadAfterKva} kVA`,
        `Bù ${calc.totals.totalCapacitorKvar} kVAr`,
        '—',
        calc.totals.totalGenKva > 0
          ? `Tổng MPĐ: ${calc.totals.totalGenKva} kVA (${calc.totals.totalGenCount} tổ)`
          : project.busCouplerEnabled
            ? 'Liên lạc thanh cái N.O. giữa các trạm'
            : 'Vận hành độc lập',
      ],
      y,
      44,
      { highlightBg: '#FEF2F2', bold: true, statusColor: '#B91C1C' }
    );
  }
  } // hết mục Nguồn điện

  // Mục SPD: Chống sét lan truyền
  if (opts.sections.spd) {
    const spdRowH = 44;
    if (y + 150 > PAGE_H - MARGIN_BOTTOM) {
      pages.push(canvas);
      const next = createPageCanvas();
      canvas = next.canvas;
      ctx = next.ctx;
      y = MARGIN_TOP;
    } else if (opts.sections.sources) {
      y += 40;
    }
    ctx.fillStyle = '#B91C1C';
    ctx.font = `700 24px ${FONT_SANS}`;
    ctx.fillText(spdSectionTitle(secNo.spd), MARGIN_X, y);
    y += 30;
    ctx.fillStyle = '#334155';
    ctx.font = `500 16px ${FONT_SANS}`;
    drawTruncatedText(ctx, spdBasisText(project), MARGIN_X, y, CONTENT_W);
    y += 16;
    y = drawTableHeaderRow(ctx, SPD_COLS, y, spdRowH);
    for (const r of spdRows) {
      const cells = spdTableRow(r);
      if (!cells) continue;
      if (y + spdRowH > PAGE_H - MARGIN_BOTTOM) {
        pages.push(canvas);
        const next = createPageCanvas();
        canvas = next.canvas;
        ctx = next.ctx;
        ctx.fillStyle = '#B91C1C';
        ctx.font = `700 22px ${FONT_SANS}`;
        ctx.fillText(`${spdSectionTitle(secNo.spd)} (tiếp theo)`, MARGIN_X, MARGIN_TOP);
        y = drawTableHeaderRow(ctx, SPD_COLS, MARGIN_TOP + 24, spdRowH);
      }
      y = drawTableDataRow(ctx, SPD_COLS, cells.values, y, spdRowH, {
        highlightBg: r.kind === 'MSB' ? '#FEF2F2' : undefined,
        bold: r.kind === 'MSB',
        statusColor: cells.color,
      });
    }
  }

  // Mục 2: Tổng trở & Cân bằng pha
  if (opts.sections.phase) {
  const allMsbEntries = calc.substations.flatMap((s) =>
    s.msbs.map((m) => ({ sub: s, msb: m }))
  );
  const phaseBoxH =
    allMsbEntries.length <= 1 ? 86 : 42 + allMsbEntries.length * 32;

  if (y + 64 + phaseBoxH > PAGE_H - MARGIN_BOTTOM) {
    pages.push(canvas);
    const next = createPageCanvas();
    canvas = next.canvas;
    ctx = next.ctx;
    y = MARGIN_TOP;
  } else {
    y += 40;
  }

  ctx.fillStyle = '#B91C1C';
  ctx.font = `700 24px ${FONT_SANS}`;
  ctx.fillText(`${secNo.phase}. Tổng trở nguồn & Cân bằng 3 pha tại thanh cái MSB`, MARGIN_X, y);
  y += 22;

  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(MARGIN_X, y, CONTENT_W, phaseBoxH);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1.2;
  ctx.strokeRect(MARGIN_X, y, CONTENT_W, phaseBoxH);

  if (allMsbEntries.length <= 1) {
    const tr = calc.transformer;
    const msbNode = calc.orderedNodes[0];
    const l1 = msbNode?.phaseCurrentsA.L1 ?? 0;
    const l2 = msbNode?.phaseCurrentsA.L2 ?? 0;
    const l3 = msbNode?.phaseCurrentsA.L3 ?? 0;

    ctx.fillStyle = '#334155';
    ctx.font = `600 19px ${FONT_MONO}`;
    ctx.fillText(
      `Z lưới 22kV: ${(tr.rGridOhm * 1000).toFixed(2)} + j${(tr.xGridOhm * 1000).toFixed(2)} mΩ     |     Z MBA: ${(tr.rTransformerOhm * 1000).toFixed(2)} + j${(tr.xTransformerOhm * 1000).toFixed(2)} mΩ     |     Tổn thất MBA: ${tr.totalLossesKw} kW (η=${tr.efficiencyPercent}%)`,
      MARGIN_X + 24,
      y + 34
    );
    ctx.fillStyle = calc.phaseImbalancePercent > 15 ? '#B45309' : '#0F172A';
    ctx.fillText(
      `Dòng pha MSB:   L1 = ${l1.toFixed(1)} A   ·   L2 = ${l2.toFixed(1)} A   ·   L3 = ${l3.toFixed(1)} A   ·   Độ lệch pha: ${calc.phaseImbalancePercent}%`,
      MARGIN_X + 24,
      y + 68
    );
  } else {
    let lineY = y + 32;
    for (const { sub, msb } of allMsbEntries) {
      const tr = sub.transformer;
      const ph = msb.feederResult.phaseCurrentsA;
      ctx.fillStyle = msb.phaseImbalancePercent > 15 ? '#B45309' : '#0F172A';
      ctx.font = `600 17.5px ${FONT_MONO}`;
      drawTruncatedText(
        ctx,
        `${sub.substationCode} · ${msb.msbCode}:   Z_MBA=${(tr.rTransformerOhm * 1000).toFixed(2)}+j${(tr.xTransformerOhm * 1000).toFixed(2)} mΩ   |   L1=${ph.L1.toFixed(0)}A · L2=${ph.L2.toFixed(0)}A · L3=${ph.L3.toFixed(0)}A   |   Lệch pha: ${msb.phaseImbalancePercent}%`,
        MARGIN_X + 22,
        lineY,
        CONTENT_W - 44
      );
      lineY += 32;
    }
  }

  y += phaseBoxH + 34;
  } // hết mục Tổng trở & cân bằng pha

  // Mục 3: Bảng tổng hợp Phụ tải, Chọn cáp & Thiết bị đóng cắt
  if (opts.sections.schedule) {
  const rowH = 44;
  if (y + 90 + rowH > PAGE_H - MARGIN_BOTTOM) {
    pages.push(canvas);
    const next = createPageCanvas();
    canvas = next.canvas;
    ctx = next.ctx;
    y = MARGIN_TOP;
  }

  ctx.fillStyle = '#B91C1C';
  ctx.font = `700 24px ${FONT_SANS}`;
  ctx.fillText(
    `${secNo.schedule}. Bảng tổng hợp Phụ tải, Chọn cáp, Thiết bị đóng cắt, Sụt áp & Ngắn mạch`,
    MARGIN_X,
    y
  );
  y += 20;

  y = drawTableHeaderRow(ctx, scheduleCols, y, rowH);

  for (const { row, isBlockHeader, parentCode } of orderScheduleRows(calc.orderedNodes)) {
    const { values: rowValues, statusColor } = scheduleRowCells(row, scheduleDefs, parentCode);
    const isPanel = isBlockHeader;
    const thisRowH = canvasRowLayout(ctx, scheduleCols, rowValues, rowH, isPanel).h;
    if (y + thisRowH > PAGE_H - MARGIN_BOTTOM) {
      pages.push(canvas);
      const next = createPageCanvas();
      canvas = next.canvas;
      ctx = next.ctx;

      ctx.fillStyle = '#B91C1C';
      ctx.font = `700 22px ${FONT_SANS}`;
      ctx.fillText(
        `${secNo.schedule}. Bảng tổng hợp Phụ tải, Chọn cáp, Thiết bị đóng cắt, Sụt áp & Ngắn mạch (tiếp theo)`,
        MARGIN_X,
        MARGIN_TOP
      );
      y = drawTableHeaderRow(ctx, scheduleCols, MARGIN_TOP + 24, rowH);
    }

    y = drawTableDataRow(
      ctx,
      scheduleCols,
      rowValues,
      y,
      rowH,
      {
        highlightBg: isPanel ? '#F8FAFC' : row.fedByGenerator ? '#FFF7ED' : undefined,
        bold: isPanel,
        statusColor,
      }
    );
  }
  } // hết mục Bảng phụ tải

  if (hasTextSections) pages.push(canvas);

  // ================= LAST PAGES: SƠ ĐỒ ĐƠN TUYẾN THEO BẢN VẼ TỔNG QUAN & CHI TIẾT TỦ DB =================
  // Kiểu CAD (mặc định): đúng các tờ bản vẽ CAD theo mẫu; kiểu cũ: tổng quan + chi tiết tủ DB
  const sldPages = opts.sections.sld ? buildPdfSldPages(project, calc, opts) : [];
  const totalSldSheets = sldPages.length;

  for (const sheet of sldPages) {
    const rendered = sheet.rendered;

    const boxX = MARGIN_X;
    const boxY = MARGIN_TOP + 46;
    const boxW = CONTENT_W;
    const boxH = PAGE_H - MARGIN_BOTTOM - boxY - 20;

    const scale = Math.min(
      (boxW - 36) / Math.max(1, rendered.width),
      (boxH - 36) / Math.max(1, rendered.height),
      1.72
    );
    const drawW = rendered.width * scale;
    const drawH = rendered.height * scale;

    const sheetImg = await renderSvgXmlToImage(
      rendered.svgXml,
      rendered.width,
      rendered.height,
      drawW
    );
    if (!sheetImg) continue;

    const sldPage = createPageCanvas();
    const sCtx = sldPage.ctx;

    sCtx.fillStyle = '#B91C1C';
    sCtx.font = `700 24px ${FONT_SANS}`;
    drawTruncatedText(
      sCtx,
      `${secNo.sld}.${sheet.sheetNumber}. ${sheet.title} — ${project.name}`,
      MARGIN_X,
      MARGIN_TOP,
      CONTENT_W - 220
    );

    const badgeLabel = `Bản vẽ SLD ${sheet.sheetNumber}/${totalSldSheets}`;
    sCtx.font = `700 15.5px ${FONT_MONO}`;
    const badgeW = Math.ceil(sCtx.measureText(badgeLabel).width) + 22;
    const badgeX = MARGIN_X + CONTENT_W - badgeW;
    const badgeY = MARGIN_TOP - 22;
    sCtx.fillStyle = sheet.kind === 'OVERVIEW' ? '#FEF2F2' : '#F8FAFC';
    sCtx.fillRect(badgeX, badgeY, badgeW, 28);
    sCtx.strokeStyle = sheet.kind === 'OVERVIEW' ? '#B91C1C' : '#94A3B8';
    sCtx.lineWidth = 1.4;
    sCtx.strokeRect(badgeX, badgeY, badgeW, 28);
    sCtx.fillStyle = sheet.kind === 'OVERVIEW' ? '#B91C1C' : '#0F172A';
    sCtx.fillText(badgeLabel, badgeX + 11, badgeY + 19);

    sCtx.fillStyle = '#475569';
    sCtx.font = `500 16px ${FONT_SANS}`;
    drawTruncatedText(
      sCtx,
      sheet.subtitle,
      boxX,
      boxY - 12,
      CONTENT_W - 180
    );
    sCtx.fillStyle = '#64748B';
    sCtx.font = `500 15px ${FONT_MONO}`;
    sCtx.textAlign = 'right';
    sCtx.fillText(`Tỷ lệ ${(scale * 100).toFixed(0)}%`, boxX + boxW, boxY - 12);
    sCtx.textAlign = 'left';

    sCtx.strokeStyle = '#CBD5E1';
    sCtx.lineWidth = 1.5;
    sCtx.strokeRect(boxX, boxY, boxW, boxH);

    const dx = boxX + (boxW - drawW) / 2;
    const dy = boxY + (boxH - drawH) / 2;

    sCtx.save();
    sCtx.beginPath();
    sCtx.rect(boxX + 1, boxY + 1, boxW - 2, boxH - 2);
    sCtx.clip();
    sCtx.drawImage(sheetImg, dx, dy, drawW, drawH);
    sCtx.restore();

    pages.push(sldPage.canvas);
  }

  const totalPages = pages.length;
  pages.forEach((pCanvas, idx) => {
    const pCtx = pCanvas.getContext('2d');
    if (pCtx) {
      drawPageFooter(pCtx, project, idx + 1, totalPages);
    }
  });

  return pages;
}

/* ============================================================================
 * VECTOR PDF ENGINE (jsPDF + Embedded UTF-8 TTF Fonts + Vector SVG SLD)
 * ============================================================================ */

function drawPdfTruncatedText(
  doc: jsPDF,
  text: string,
  xMm: number,
  yMm: number,
  maxWidthMm: number,
  opts: {
    mono?: boolean;
    bold?: boolean;
    sizePt: number;
    color?: string;
    align?: 'left' | 'right' | 'center';
  }
) {
  setPdfFont(doc, text, {
    mono: opts.mono,
    bold: opts.bold,
    sizePt: opts.sizePt,
  });
  doc.setTextColor(opts.color ?? '#0F172A');

  let str = text;
  if (doc.getTextWidth(str) > maxWidthMm) {
    while (str.length > 1 && doc.getTextWidth(`${str}…`) > maxWidthMm) {
      str = str.slice(0, -1);
    }
    str = `${str}…`;
  }
  doc.text(str, xMm, yMm, { align: opts.align ?? 'left' });
}

async function drawPdfHeaderBanner(
  doc: jsPDF,
  project: Project
): Promise<number> {
  const y = MARGIN_TOP;
  const boxH = 144;
  const rowH = 48;
  const logoBoxW = 540;
  const rightX = MARGIN_X + logoBoxW;
  const rightW = CONTENT_W - logoBoxW;

  doc.setFillColor('#FFFFFF');
  doc.setDrawColor('#94A3B8');
  doc.setLineWidth(mh(1.6));
  doc.rect(mx(MARGIN_X), my(y), mw(CONTENT_W), mh(boxH), 'FD');

  doc.line(mx(rightX), my(y), mx(rightX), my(y + boxH));

  doc.setDrawColor('#CBD5E1');
  doc.setLineWidth(mh(1.2));
  doc.line(mx(rightX), my(y + rowH), mx(MARGIN_X + CONTENT_W), my(y + rowH));
  doc.line(
    mx(rightX),
    my(y + rowH * 2),
    mx(MARGIN_X + CONTENT_W),
    my(y + rowH * 2)
  );

  const effectiveLogo =
    project.logoDataUrl !== undefined
      ? project.logoDataUrl
      : getDefaultTplLogoDataUrl();
  const logoAsset = await loadLogoForPdf(effectiveLogo);
  if (logoAsset) {
    const padX = 20;
    const padY = 12;
    const maxW = mw(logoBoxW - padX * 2);
    const maxH = mh(boxH - padY * 2);
    const scale = Math.min(
      maxW / Math.max(1, logoAsset.width),
      maxH / Math.max(1, logoAsset.height)
    );
    const drawW = logoAsset.width * scale;
    const drawH = logoAsset.height * scale;
    const dx = mx(MARGIN_X) + (mw(logoBoxW) - drawW) / 2;
    const dy = my(y) + (mh(boxH) - drawH) / 2;
    doc.addImage(logoAsset.dataUrl, logoAsset.format, dx, dy, drawW, drawH, undefined, 'FAST');
  } else {
    setPdfFont(doc, 'TPLCONS · LOWVOLTAGECAL', { bold: true, sizePt: pt(24) });
    doc.setTextColor('#B91C1C');
    doc.text('TPLCONS · LOWVOLTAGECAL', mx(MARGIN_X + logoBoxW / 2), my(y + boxH / 2 + 2), {
      align: 'center',
    });
    setPdfFont(doc, '22kV / 0.4kV · IEC 60364', { mono: true, bold: true, sizePt: pt(14.5) });
    doc.setTextColor('#64748B');
    doc.text('22kV / 0.4kV · IEC 60364', mx(MARGIN_X + logoBoxW / 2), my(y + boxH / 2 + 28), {
      align: 'center',
    });
  }

  const firmText = (
    project.designFirm || DEFAULT_TPL_FIRM_NAME
  ).toUpperCase();
  drawPdfTruncatedText(doc, firmText, mx(rightX + 22), my(y + 33), mw(rightW - 40), {
    bold: true,
    sizePt: pt(24.5),
    color: '#B91C1C',
  });

  const projectLine = `Dự án: ${project.name}${
    project.clientName ? `   ·   Chủ đầu tư: ${project.clientName}` : ''
  }`;
  drawPdfTruncatedText(
    doc,
    projectLine,
    mx(rightX + 22),
    my(y + rowH + 31),
    mw(rightW - 40),
    { bold: true, sizePt: pt(20), color: '#0F172A' }
  );

  const brandLabel =
    BREAKER_BRAND_LABELS[project.settings.breakerBrand || 'SCHNEIDER'];
  const metaLine = `Ngày xuất: ${formatViDate(
    project.updatedAt
  )}   ·   Kỹ sư thiết kế: ${project.engineer || 'Chưa cập nhật'}   ·   Địa điểm: ${
    project.location || 'Chưa cập nhật'
  }   ·   Hãng CB: ${brandLabel}`;
  drawPdfTruncatedText(
    doc,
    metaLine,
    mx(rightX + 22),
    my(y + rowH * 2 + 31),
    mw(rightW - 40),
    { sizePt: pt(17.5), color: '#475569' }
  );

  const subY = y + boxH + 34;
  drawPdfTruncatedText(
    doc,
    'THUYẾT MINH TÍNH TOÁN THIẾT KẾ ĐIỆN HẠ THẾ 22kV/0.4kV',
    mx(MARGIN_X),
    my(subY),
    mw(CONTENT_W * 0.65),
    { bold: true, sizePt: pt(18), color: '#B91C1C' }
  );

  drawPdfTruncatedText(
    doc,
    `3P-4W 400/230V · 50Hz · ${project.settings.standardLabel}`,
    mx(PAGE_W - MARGIN_X),
    my(subY),
    mw(CONTENT_W * 0.4),
    { mono: true, sizePt: pt(16.5), color: '#475569', align: 'right' }
  );

  const ruleY = subY + 14;
  doc.setDrawColor('#B91C1C');
  doc.setLineWidth(mh(2.5));
  doc.line(mx(MARGIN_X), my(ruleY), mx(PAGE_W - MARGIN_X), my(ruleY));

  return ruleY + 34;
}

function drawPdfTableHeaderRow(
  doc: jsPDF,
  columns: TableColumn[],
  y: number,
  rowH: number
): number {
  const layout = layoutTableRow(
    columns,
    columns.map((c) => c.label),
    rowH,
    () => (str) => {
      setPdfFont(doc, str, { bold: true, sizePt: pt(16.8) });
      return doc.getTextWidth(str);
    },
    (w) => mw(w)
  );
  rowH = layout.h;
  doc.setFillColor('#334155');
  doc.setDrawColor('#475569');
  doc.setLineWidth(mh(1.2));
  doc.rect(mx(MARGIN_X), my(y), mw(CONTENT_W), mh(rowH), 'FD');

  let curX = MARGIN_X;
  for (let i = 0; i < columns.length; i++) {
    const col = columns[i];
    if (i > 0) {
      doc.setDrawColor('#475569');
      doc.setLineWidth(mh(1.0));
      doc.line(mx(curX), my(y), mx(curX), my(y + rowH));
    }
    const pad = 10;
    const tx =
      col.align === 'right'
        ? curX + col.width - pad
        : col.align === 'center'
          ? curX + col.width / 2
          : curX + pad;
    const labelLines = layout.lines[i] ?? [col.label];
    const top = y + (rowH - labelLines.length * CELL_LINE_H) / 2;
    labelLines.forEach((line, li) => {
      drawPdfTruncatedText(doc, line, mx(tx), my(top + CELL_LINE_H * li + 17), mw(col.width - pad * 2), {
        bold: true,
        sizePt: pt(16.8),
        color: '#FFFFFF',
        align: col.align || 'left',
      });
    });
    curX += col.width;
  }

  doc.setDrawColor('#DC2626');
  doc.setLineWidth(mh(2.5));
  doc.line(mx(MARGIN_X), my(y + rowH), mx(MARGIN_X + CONTENT_W), my(y + rowH));

  return y + rowH;
}

function pdfRowLayout(
  doc: jsPDF,
  columns: TableColumn[],
  values: string[],
  rowH: number,
  bold?: boolean
) {
  return layoutTableRow(
    columns,
    values,
    rowH,
    (col) => (str) => {
      setPdfFont(doc, str, { mono: col.mono, bold, sizePt: pt(16.2) });
      return doc.getTextWidth(str);
    },
    (w) => mw(w)
  );
}

function drawPdfTableDataRow(
  doc: jsPDF,
  columns: TableColumn[],
  values: string[],
  y: number,
  rowH: number,
  opts?: { highlightBg?: string; bold?: boolean; statusColor?: string }
): number {
  const layout = pdfRowLayout(doc, columns, values, rowH, opts?.bold);
  const minRowH = rowH;
  rowH = layout.h;
  if (opts?.highlightBg) {
    doc.setFillColor(opts.highlightBg);
    doc.setDrawColor('#CBD5E1');
    doc.setLineWidth(mh(1));
    doc.rect(mx(MARGIN_X), my(y), mw(CONTENT_W), mh(rowH), 'FD');
  } else {
    doc.setDrawColor('#CBD5E1');
    doc.setLineWidth(mh(1));
    doc.rect(mx(MARGIN_X), my(y), mw(CONTENT_W), mh(rowH), 'D');
  }

  let curX = MARGIN_X;
  for (let i = 0; i < columns.length; i++) {
    const col = columns[i];
    if (i > 0) {
      doc.setDrawColor('#CBD5E1');
      doc.setLineWidth(mh(1));
      doc.line(mx(curX), my(y), mx(curX), my(y + rowH));
    }

    const isLast = i === columns.length - 1;
    const textColor =
      isLast && opts?.statusColor ? opts.statusColor : '#0F172A';
    const isBold = Boolean(opts?.bold || (isLast && opts?.statusColor));
    const pad = 10;
    const tx =
      col.align === 'right'
        ? curX + col.width - pad
        : col.align === 'center'
          ? curX + col.width / 2
          : curX + pad;

    const cellOpts = {
      mono: col.mono,
      bold: isBold,
      sizePt: pt(16.2),
      color: textColor,
      align: col.align || ('left' as const),
    };
    const wrapped = layout.lines[i];
    if (wrapped) {
      const top = y + (rowH - wrapped.length * CELL_LINE_H) / 2;
      wrapped.forEach((line, li) => {
        drawPdfTruncatedText(doc, line, mx(tx), my(top + CELL_LINE_H * li + 17), mw(col.width - pad * 2), cellOpts);
      });
    } else {
      drawPdfTruncatedText(
        doc,
        values[i] ?? '',
        mx(tx),
        my(y + rowH / 2 + minRowH * 0.15),
        mw(col.width - pad * 2),
        cellOpts
      );
    }
    curX += col.width;
  }

  return y + rowH;
}

function drawPdfPageFooter(
  doc: jsPDF,
  project: Project,
  pageNumber: number,
  totalPages: number
) {
  const y = PAGE_H - 42;
  doc.setDrawColor('#CBD5E1');
  doc.setLineWidth(mh(1.5));
  doc.line(mx(MARGIN_X), my(y - 22), mx(PAGE_W - MARGIN_X), my(y - 22));

  setPdfFont(
    doc,
    `LowVoltageCal · ${project.name} · ${project.settings.standardLabel}`,
    { sizePt: pt(18) }
  );
  doc.setTextColor('#64748B');
  doc.text(
    `LowVoltageCal · ${project.name} · ${project.settings.standardLabel}`,
    mx(MARGIN_X),
    my(y)
  );

  const pageLabel = `Trang ${pageNumber} / ${totalPages}`;
  setPdfFont(doc, pageLabel, { mono: true, bold: true, sizePt: pt(18) });
  doc.text(pageLabel, mx(PAGE_W - MARGIN_X), my(y), { align: 'right' });
}

async function renderProjectPdfVector(
  doc: jsPDF,
  project: Project,
  calc: SystemCalculationResult,
  options?: PdfExportOptions
): Promise<void> {
  const { substations, trCols, scheduleCols, scheduleDefs, opts, secNo, spdRows, hasTextSections } =
    buildSection1AndScheduleRows(project, calc, options);

  let y = hasTextSections ? await drawPdfHeaderBanner(doc, project) : MARGIN_TOP;
  /** Trang hiện tại đã có nội dung (trang 1 của jsPDF luôn tồn tại sẵn) */
  let currentPageUsed = hasTextSections;

  if (opts.sections.sources) {
  drawPdfTruncatedText(
    doc,
    `${secNo.sources}. Kết quả tính toán Nguồn điện: MBA 22/0.4kV, Máy phát điện dự phòng & Tủ bù`,
    mx(MARGIN_X),
    my(y),
    mw(CONTENT_W),
    { bold: true, sizePt: pt(22), color: '#B91C1C' }
  );
  y += 20;
  y = drawPdfTableHeaderRow(doc, trCols, y, 44);

  const ensureSection1Space = (neededH: number) => {
    if (y + neededH > PAGE_H - MARGIN_BOTTOM) {
      doc.addPage('a4', 'landscape');
      drawPdfTruncatedText(
        doc,
        `${secNo.sources}. Kết quả tính toán Nguồn điện (tiếp theo)`,
        mx(MARGIN_X),
        my(MARGIN_TOP),
        mw(CONTENT_W),
        { bold: true, sizePt: pt(20.5), color: '#B91C1C' }
      );
      y = drawPdfTableHeaderRow(doc, trCols, MARGIN_TOP + 22, 44);
    }
  };

  for (const subCalc of calc.substations) {
    const subCfg =
      substations.find((s) => s.id === subCalc.substationId) ?? substations[0];
    const tr = subCalc.transformer;

    ensureSection1Space(44);
    y = drawPdfTableDataRow(
      doc,
      trCols,
      [
        `[${subCalc.substationCode}] ${subCfg.transformer.name}`,
        `${subCfg.transformer.kva} kVA`,
        `${tr.ratedCurrentA} A`,
        `${tr.loadAfterKw}`,
        `${tr.loadAfterKva} kVA`,
        `${tr.cosPhiBefore} → ${tr.cosPhiAfter}`,
        `${tr.loadingPercentAfter}%`,
        `Ik3 = ${tr.ik3SecondaryKa} kA · ipk = ${tr.ipkSecondaryKa} kA`,
      ],
      y,
      44,
      { bold: true }
    );
    {
      for (const row of transformerModeRows(tr, subCfg.transformer.kva, subCalc.msbs.map((m) => m.generator))) {
        ensureSection1Space(30);
        y = drawPdfTableDataRow(doc, trCols, row, y, 30);
      }
    }

    for (const msbCalc of subCalc.msbs) {
      const msbCfg = subCfg.msbs.find((m) => m.id === msbCalc.msbId);
      const busbar = msbCalc.busbar;
      const cap = msbCalc.capacitor;
      const gen = msbCalc.generator;

      ensureSection1Space(44);
      const busStatusColor =
        busbar.status === 'PASS'
          ? '#15803D'
          : busbar.status === 'WARNING'
            ? '#B45309'
            : '#B91C1C';
      y = drawPdfTableDataRow(
        doc,
        trCols,
        [
          `[${subCalc.substationCode} · ${msbCalc.msbCode}] Thanh cái tổng Busbar (${busbar.material} ${busbar.barSizeMm})`,
          `In=${busbar.ratedCurrentA} A`,
          `Ib=${busbar.loadCurrentA} A`,
          `${msbCalc.feederResult.activePowerKw}`,
          `${msbCalc.feederResult.apparentPowerKva} kVA`,
          `${busbar.poles}`,
          `${busbar.loadingPercent}%`,
          `Icw=${busbar.icwKa}kA · Ik3=${msbCalc.feederResult.ik3MaxKa}kA`,
        ],
        y,
        44,
        {
          highlightBg: '#F8FAFC',
          statusColor: busStatusColor,
        }
      );

      if (cap.enabled) {
        ensureSection1Space(44);
        y = drawPdfTableDataRow(
          doc,
          trCols,
          [
            `[${subCalc.substationCode} · ${msbCalc.msbCode}] Tủ bù (${cap.recommendedSteps} × ${cap.stepSizeKvar} kVAr)`,
            `${cap.installedKvar} kVAr`,
            `${cap.ratedCurrentA} A`,
            '—',
            `MCCB ${cap.breakerInA}A (${cap.breakerIcuKa}kA)`,
            `${cap.cosPhiBefore} → ${cap.cosPhiAfter}`,
            '—',
            cap.evnCompliant ? 'Đạt chuẩn EVN (≥ 0.90)' : 'Chưa đạt (< 0.90)',
          ],
          y,
          44,
          {
            highlightBg: '#F8FAFC',
            statusColor: cap.evnCompliant ? '#15803D' : '#B91C1C',
          }
        );
      }

      if (gen.enabled) {
        ensureSection1Space(88);
        const genStatusColor =
          gen.status === 'PASS'
            ? '#15803D'
            : gen.status === 'WARNING'
              ? '#B45309'
              : '#B91C1C';
        const opModeLabel =
          (msbCfg?.generator.operationMode ?? project.generator.operationMode) ===
          'PRIORITY_ONLY'
            ? 'Ưu tiên'
            : 'Toàn tải';

        y = drawPdfTableDataRow(
          doc,
          trCols,
          [
            `[${subCalc.substationCode} · ${msbCalc.msbCode}] ${
              msbCfg?.generator.name ?? 'Máy phát điện'
            } (${gen.unitCount}×${gen.unitKva} kVA)`,
            `${gen.totalGenKva} kVA`,
            `${gen.totalRatedCurrentA} A`,
            `${gen.requiredKw}`,
            `${gen.requiredKva} kVA`,
            `${gen.requiredCosPhi} (${opModeLabel})`,
            `${gen.loadingPercent}%`,
            `Ik3=${gen.ik3TotalKa}kA · ${gen.unitBreakerLabel} · ${gen.unitCableLabel}`,
          ],
          y,
          44,
          {
            bold: true,
            statusColor: genStatusColor,
          }
        );

        y = drawPdfTableDataRow(
          doc,
          trCols,
          [
            `[${subCalc.substationCode} · ${msbCalc.msbCode}] ${
              gen.requiresSyncPanel
                ? `Tủ hòa ${gen.syncPanelCode} & ${gen.atsLabel}`
                : `Bộ ATS ${gen.atsLabel}`
            }`,
            gen.requiresSyncPanel
              ? `${gen.totalGenKva} kVA`
              : `Khung ${gen.atsRatingA}A`,
            `${gen.atsRatingA} A`,
            '—',
            gen.requiresSyncPanel ? gen.syncBreakerLabel : 'Liên động MBA-MPĐ',
            '—',
            '—',
            gen.requiresSyncPanel
              ? `CB tổng ${gen.syncPanelCode}: ${gen.syncBreakerLabel} · ${gen.syncCableLabel}`
              : `${gen.atsLabel} (${gen.unitBreakerModel})`,
          ],
          y,
          44,
          {
            highlightBg: '#F8FAFC',
          }
        );
      }

      for (const nRes of msbCalc.orderedNodes) {
        if (!nRes.ups?.enabled) continue;
        const u = nRes.ups;
        ensureSection1Space(44);
        const upsStatusColor =
          u.status === 'PASS'
            ? '#1D4ED8'
            : u.status === 'WARNING'
              ? '#B45309'
              : '#B91C1C';
        y = drawPdfTableDataRow(
          doc,
          trCols,
          [
            `[${subCalc.substationCode} · ${msbCalc.msbCode}] UPS tủ ${nRes.code} (${u.redundancy === 'N_PLUS_1' ? 'N+1' : 'N'})`,
            `${u.totalUnits}×${u.unitKva}=${u.installedTotalKva} kVA`,
            `Iin=${u.inputCurrentWithChargeA} A`,
            `${u.loadKw}`,
            `Smin=${u.minRequiredKva} kVA`,
            `${u.autonomyMinutes}p · ${u.dcBusVoltageV}V/${u.batteryBankAh}Ah`,
            `${u.loadingPercent}%`,
            `CB vào ≥ ${u.recommendedInputCbA}A · ${u.status === 'PASS' ? 'Đạt (IEC 62040)' : u.status === 'WARNING' ? 'Cảnh báo' : 'Không đạt'}`,
          ],
          y,
          44,
          {
            highlightBg: '#EFF6FF',
            statusColor: upsStatusColor,
          }
        );
      }
    }
  }

  if (calc.totals.substationCount > 1) {
    ensureSection1Space(44);
    y = drawPdfTableDataRow(
      doc,
      trCols,
      [
        `Tổng hệ thống (${calc.totals.substationCount} Trạm BA · ${calc.totals.msbCount} Tủ MSB)`,
        `${calc.totals.totalTransformerKva} kVA`,
        '—',
        `${calc.totals.totalLoadBeforeKw}`,
        `${calc.totals.totalLoadAfterKva} kVA`,
        `Bù ${calc.totals.totalCapacitorKvar} kVAr`,
        '—',
        calc.totals.totalGenKva > 0
          ? `Tổng MPĐ: ${calc.totals.totalGenKva} kVA (${calc.totals.totalGenCount} tổ)`
          : project.busCouplerEnabled
            ? 'Liên lạc thanh cái N.O. giữa các trạm'
            : 'Vận hành độc lập',
      ],
      y,
      44,
      { highlightBg: '#FEF2F2', bold: true, statusColor: '#B91C1C' }
    );
  }
  } // hết mục Nguồn điện

  // Mục SPD: Chống sét lan truyền
  if (opts.sections.spd) {
    const spdRowH = 44;
    if (y + 150 > PAGE_H - MARGIN_BOTTOM) {
      doc.addPage('a4', 'landscape');
      y = MARGIN_TOP;
    } else if (opts.sections.sources) {
      y += 40;
    }
    drawPdfTruncatedText(doc, spdSectionTitle(secNo.spd), mx(MARGIN_X), my(y), mw(CONTENT_W), {
      bold: true,
      sizePt: pt(22),
      color: '#B91C1C',
    });
    y += 30;
    drawPdfTruncatedText(doc, spdBasisText(project), mx(MARGIN_X), my(y), mw(CONTENT_W), {
      sizePt: pt(15.5),
      color: '#334155',
    });
    y += 16;
    y = drawPdfTableHeaderRow(doc, SPD_COLS, y, spdRowH);
    for (const r of spdRows) {
      const cells = spdTableRow(r);
      if (!cells) continue;
      if (y + spdRowH > PAGE_H - MARGIN_BOTTOM) {
        doc.addPage('a4', 'landscape');
        drawPdfTruncatedText(
          doc,
          `${spdSectionTitle(secNo.spd)} (tiếp theo)`,
          mx(MARGIN_X),
          my(MARGIN_TOP),
          mw(CONTENT_W),
          { bold: true, sizePt: pt(20.5), color: '#B91C1C' }
        );
        y = drawPdfTableHeaderRow(doc, SPD_COLS, MARGIN_TOP + 24, spdRowH);
      }
      y = drawPdfTableDataRow(doc, SPD_COLS, cells.values, y, spdRowH, {
        highlightBg: r.kind === 'MSB' ? '#FEF2F2' : undefined,
        bold: r.kind === 'MSB',
        statusColor: cells.color,
      });
    }
  }

  // Mục: Tổng trở & Cân bằng pha
  if (opts.sections.phase) {
  const allMsbEntries = calc.substations.flatMap((s) =>
    s.msbs.map((m) => ({ sub: s, msb: m }))
  );
  const phaseBoxH =
    allMsbEntries.length <= 1 ? 86 : 42 + allMsbEntries.length * 32;

  if (y + 64 + phaseBoxH > PAGE_H - MARGIN_BOTTOM) {
    doc.addPage('a4', 'landscape');
    y = MARGIN_TOP;
  } else {
    y += 40;
  }

  drawPdfTruncatedText(
    doc,
    `${secNo.phase}. Tổng trở nguồn & Cân bằng 3 pha tại thanh cái MSB`,
    mx(MARGIN_X),
    my(y),
    mw(CONTENT_W),
    { bold: true, sizePt: pt(22), color: '#B91C1C' }
  );
  y += 22;

  doc.setFillColor('#F8FAFC');
  doc.setDrawColor('#CBD5E1');
  doc.setLineWidth(mh(1.2));
  doc.rect(mx(MARGIN_X), my(y), mw(CONTENT_W), mh(phaseBoxH), 'FD');

  if (allMsbEntries.length <= 1) {
    const tr = calc.transformer;
    const msbNode = calc.orderedNodes[0];
    const l1 = msbNode?.phaseCurrentsA.L1 ?? 0;
    const l2 = msbNode?.phaseCurrentsA.L2 ?? 0;
    const l3 = msbNode?.phaseCurrentsA.L3 ?? 0;

    drawPdfTruncatedText(
      doc,
      `Z lưới 22kV: ${(tr.rGridOhm * 1000).toFixed(2)} + j${(tr.xGridOhm * 1000).toFixed(2)} mΩ     |     Z MBA: ${(tr.rTransformerOhm * 1000).toFixed(2)} + j${(tr.xTransformerOhm * 1000).toFixed(2)} mΩ     |     Tổn thất MBA: ${tr.totalLossesKw} kW (η=${tr.efficiencyPercent}%)`,
      mx(MARGIN_X + 24),
      my(y + 34),
      mw(CONTENT_W - 48),
      { mono: true, bold: true, sizePt: pt(17.5), color: '#334155' }
    );
    drawPdfTruncatedText(
      doc,
      `Dòng pha MSB:   L1 = ${l1.toFixed(1)} A   ·   L2 = ${l2.toFixed(1)} A   ·   L3 = ${l3.toFixed(1)} A   ·   Độ lệch pha: ${calc.phaseImbalancePercent}%`,
      mx(MARGIN_X + 24),
      my(y + 68),
      mw(CONTENT_W - 48),
      {
        mono: true,
        bold: true,
        sizePt: pt(17.5),
        color: calc.phaseImbalancePercent > 15 ? '#B45309' : '#0F172A',
      }
    );
  } else {
    let lineY = y + 32;
    for (const { sub, msb } of allMsbEntries) {
      const tr = sub.transformer;
      const ph = msb.feederResult.phaseCurrentsA;
      drawPdfTruncatedText(
        doc,
        `${sub.substationCode} · ${msb.msbCode}:   Z_MBA=${(tr.rTransformerOhm * 1000).toFixed(2)}+j${(tr.xTransformerOhm * 1000).toFixed(2)} mΩ   |   L1=${ph.L1.toFixed(0)}A · L2=${ph.L2.toFixed(0)}A · L3=${ph.L3.toFixed(0)}A   |   Lệch pha: ${msb.phaseImbalancePercent}%`,
        mx(MARGIN_X + 22),
        my(lineY),
        mw(CONTENT_W - 44),
        {
          mono: true,
          bold: true,
          sizePt: pt(16.2),
          color: msb.phaseImbalancePercent > 15 ? '#B45309' : '#0F172A',
        }
      );
      lineY += 32;
    }
  }

  y += phaseBoxH + 34;
  } // hết mục Cân bằng pha

  // Mục: Bảng tổng hợp Phụ tải, Chọn cáp & Thiết bị đóng cắt
  if (opts.sections.schedule) {
  const rowH = 44;
  if (y + 90 + rowH > PAGE_H - MARGIN_BOTTOM) {
    doc.addPage('a4', 'landscape');
    y = MARGIN_TOP;
  }

  drawPdfTruncatedText(
    doc,
    `${secNo.schedule}. Bảng tổng hợp Phụ tải, Chọn cáp, Thiết bị đóng cắt, Sụt áp & Ngắn mạch`,
    mx(MARGIN_X),
    my(y),
    mw(CONTENT_W),
    { bold: true, sizePt: pt(22), color: '#B91C1C' }
  );
  y += 20;
  y = drawPdfTableHeaderRow(doc, scheduleCols, y, rowH);

  for (const { row, isBlockHeader, parentCode } of orderScheduleRows(calc.orderedNodes)) {
    const { values: rowValues, statusColor } = scheduleRowCells(row, scheduleDefs, parentCode);
    const isPanel = isBlockHeader;
    const thisRowH = pdfRowLayout(doc, scheduleCols, rowValues, rowH, isPanel).h;
    if (y + thisRowH > PAGE_H - MARGIN_BOTTOM) {
      doc.addPage('a4', 'landscape');
      drawPdfTruncatedText(
        doc,
        `${secNo.schedule}. Bảng tổng hợp Phụ tải, Chọn cáp, Thiết bị đóng cắt, Sụt áp & Ngắn mạch (tiếp theo)`,
        mx(MARGIN_X),
        my(MARGIN_TOP),
        mw(CONTENT_W),
        { bold: true, sizePt: pt(20.5), color: '#B91C1C' }
      );
      y = drawPdfTableHeaderRow(doc, scheduleCols, MARGIN_TOP + 24, rowH);
    }

    y = drawPdfTableDataRow(doc, scheduleCols, rowValues, y, rowH, {
      highlightBg: isPanel ? '#F8FAFC' : row.fedByGenerator ? '#FFF7ED' : undefined,
      bold: isPanel,
      statusColor,
    });
  }
  } // hết mục Bảng phụ tải

  // Mục: Các trang Sơ đồ đơn tuyến Vector
  // Kiểu CAD (mặc định): đúng các tờ bản vẽ CAD theo mẫu; kiểu cũ: tổng quan + chi tiết tủ DB
  const sldPages = opts.sections.sld ? buildPdfSldPages(project, calc, opts) : [];
  const totalSldSheets = sldPages.length;

  for (const sheet of sldPages) {
    const rendered = sheet.rendered;

    if (currentPageUsed) doc.addPage('a4', 'landscape');
    currentPageUsed = true;

    const boxX = MARGIN_X;
    const boxY = MARGIN_TOP + 46;
    const boxW = CONTENT_W;
    const boxH = PAGE_H - MARGIN_BOTTOM - boxY - 20;

    const scale = Math.min(
      (boxW - 36) / Math.max(1, rendered.width),
      (boxH - 36) / Math.max(1, rendered.height),
      1.72
    );
    const drawW = rendered.width * scale;
    const drawH = rendered.height * scale;

    drawPdfTruncatedText(
      doc,
      `${secNo.sld}.${sheet.sheetNumber}. ${sheet.title} — ${project.name}`,
      mx(MARGIN_X),
      my(MARGIN_TOP),
      mw(CONTENT_W - 240),
      { bold: true, sizePt: pt(22), color: '#B91C1C' }
    );

    const badgeLabel = `Bản vẽ SLD ${sheet.sheetNumber}/${totalSldSheets}`;
    setPdfFont(doc, badgeLabel, { mono: true, bold: true, sizePt: pt(14.8) });
    const badgeWMm = doc.getTextWidth(badgeLabel) + mw(22);
    const badgeXMm = mx(MARGIN_X + CONTENT_W) - badgeWMm;
    const badgeYMm = my(MARGIN_TOP - 22);
    doc.setFillColor(sheet.kind === 'OVERVIEW' ? '#FEF2F2' : '#F8FAFC');
    doc.setDrawColor(sheet.kind === 'OVERVIEW' ? '#B91C1C' : '#94A3B8');
    doc.setLineWidth(mh(1.4));
    doc.rect(badgeXMm, badgeYMm, badgeWMm, mh(28), 'FD');
    doc.setTextColor(sheet.kind === 'OVERVIEW' ? '#B91C1C' : '#0F172A');
    doc.text(badgeLabel, badgeXMm + mw(11), badgeYMm + mh(19));

    drawPdfTruncatedText(
      doc,
      sheet.subtitle,
      mx(boxX),
      my(boxY - 12),
      mw(CONTENT_W - 180),
      { sizePt: pt(15.2), color: '#475569' }
    );
    drawPdfTruncatedText(
      doc,
      `Tỷ lệ ${(scale * 100).toFixed(0)}%`,
      mx(boxX + boxW),
      my(boxY - 12),
      mw(160),
      { mono: true, sizePt: pt(14.5), color: '#64748B', align: 'right' }
    );

    doc.setDrawColor('#CBD5E1');
    doc.setLineWidth(mh(1.5));
    doc.rect(mx(boxX), my(boxY), mw(boxW), mh(boxH), 'D');

    const dx = boxX + (boxW - drawW) / 2;
    const dy = boxY + (boxH - drawH) / 2;

    renderSvgToPdfVector(
      doc,
      rendered.svgXml,
      rendered.width,
      rendered.height,
      mx(dx),
      my(dy),
      mw(drawW),
      mh(drawH),
      {
        x: mx(boxX + 1),
        y: my(boxY + 1),
        w: mw(boxW - 2),
        h: mh(boxH - 2),
      }
    );
  }

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    drawPdfPageFooter(doc, project, p, totalPages);
  }
}

export type PdfRenderMode = 'VECTOR' | 'RASTER_FALLBACK';

export interface PdfBuildResult {
  doc: jsPDF;
  mode: PdfRenderMode;
  /** Lý do phải chuyển sang ảnh PNG dự phòng (khi mode = RASTER_FALLBACK) */
  fallbackReason?: string;
}

/**
 * Tạo PDF A4 ngang dạng VECTOR (chữ chọn/tìm được, phóng to không vỡ nét).
 * Chỉ khi bộ vẽ vector gặp lỗi mới dự phòng bằng ảnh PNG 300 DPI — kết quả báo rõ chế độ đã dùng.
 */
export async function buildProjectPdf(
  project: Project,
  calc: SystemCalculationResult,
  sldSvgElement?: SVGSVGElement | null,
  options?: PdfExportOptions
): Promise<PdfBuildResult> {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  try {
    await registerPdfFonts(doc);
    await renderProjectPdfVector(doc, project, calc, options);
    return { doc, mode: 'VECTOR' };
  } catch (err) {
    // Dự phòng an toàn: xuất ảnh PNG 300 DPI (không dùng JPEG nén mờ)
    console.warn('Chuyển sang chế độ PDF PNG 300 DPI dự phòng:', err);
    const pages = await buildPdfReportPages(project, calc, sldSvgElement, options);
    const fallbackDoc = new jsPDF({
      orientation: 'landscape',
      unit: 'mm',
      format: 'a4',
      compress: true,
    });
    pages.forEach((pageCanvas, idx) => {
      if (idx > 0) {
        fallbackDoc.addPage('a4', 'landscape');
      }
      const imgData = pageCanvas.toDataURL('image/png');
      fallbackDoc.addImage(imgData, 'PNG', 0, 0, A4_W_MM, A4_H_MM, undefined, 'FAST');
    });
    return {
      doc: fallbackDoc,
      mode: 'RASTER_FALLBACK',
      fallbackReason: err instanceof Error ? err.message : String(err),
    };
  }
}

/** Giữ tương thích: chỉ trả về jsPDF */
export async function buildProjectPdfDoc(
  project: Project,
  calc: SystemCalculationResult,
  sldSvgElement?: SVGSVGElement | null,
  options?: PdfExportOptions
): Promise<jsPDF> {
  return (await buildProjectPdf(project, calc, sldSvgElement, options)).doc;
}

/**
 * Tạo và tải xuống file PDF (.pdf) A4 ngang dạng vector
 */
export async function exportProjectToPdf(
  project: Project,
  calc: SystemCalculationResult,
  sldSvgElement?: SVGSVGElement | null,
  options?: PdfExportOptions
): Promise<PdfBuildResult> {
  const result = await buildProjectPdf(project, calc, sldSvgElement, options);
  const safeName = project.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-|-$/g, '');
  result.doc.save(`thuyet-minh-ha-the-${safeName || 'du-an'}.pdf`);
  return result;
}
