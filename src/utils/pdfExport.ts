import { jsPDF } from 'jspdf';
import { BREAKER_BRAND_LABELS } from '../data/standards';
import { DEFAULT_TPL_FIRM_NAME, getDefaultTplLogoDataUrl } from '../data/tplLogo';
import { Project, SystemCalculationResult } from '../types/electrical';
import { planSldPdfSheets } from './sldPdfPagination';
import { buildDetailSldSvg, buildOverviewSldSvg } from './sldPdfSheetRenderer';
import { ensureProjectSubstations } from './treeHelpers';

const PAGE_W = 2380; // A4 Landscape ~200 DPI
const PAGE_H = 1680;
const MARGIN_X = 96;
const MARGIN_TOP = 88;
const MARGIN_BOTTOM = 84;
const CONTENT_W = PAGE_W - MARGIN_X * 2;

const FONT_SANS = '"Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
const FONT_MONO = '"JetBrains Mono", ui-monospace, monospace';

function createPageCanvas(): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = PAGE_W;
  canvas.height = PAGE_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Trình duyệt không hỗ trợ Canvas 2D để tạo PDF.');
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);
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
}

function drawTableHeaderRow(
  ctx: CanvasRenderingContext2D,
  columns: TableColumn[],
  y: number,
  rowH: number
): number {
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
    drawTruncatedText(
      ctx,
      col.label,
      tx,
      y + rowH * 0.65,
      col.width - pad * 2,
      col.align || 'left'
    );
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

function drawTableDataRow(
  ctx: CanvasRenderingContext2D,
  columns: TableColumn[],
  values: string[],
  y: number,
  rowH: number,
  opts?: { highlightBg?: string; bold?: boolean; statusColor?: string }
): number {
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

    drawTruncatedText(
      ctx,
      values[i] ?? '',
      tx,
      y + rowH * 0.65,
      col.width - pad * 2,
      col.align || 'left'
    );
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
  const rasterW = Math.min(4096, Math.max(960, Math.round(targetDrawW * 2)));
  const rasterH = Math.max(
    320,
    Math.round((rasterW * Math.max(1, naturalH)) / Math.max(1, naturalW))
  );

  // Inject supersampled pixel dimensions while preserving viewBox coordinates
  const sizedSvg = svgXml.replace(
    /width="\d+"\s+height="\d+"/,
    `width="${rasterW}" height="${rasterH}"`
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

/**
 * Tạo danh sách các trang Canvas A4 Landscape sắc nét (dùng chung cho cả Xem trước & Tải PDF)
 */
export async function buildPdfReportPages(
  project: Project,
  calc: SystemCalculationResult,
  _sldSvgElement?: SVGSVGElement | null
): Promise<HTMLCanvasElement[]> {
  if (document.fonts?.ready) {
    await document.fonts.ready;
  }

  const pages: HTMLCanvasElement[] = [];
  const substations = ensureProjectSubstations(project);
  const isMultiScope = calc.totals.msbCount > 1;

  // ================= PAGE 1: MBA, MÁY PHÁT, TỦ BÙ, CÂN BẰNG PHA & MỞ ĐẦU BẢNG TẢI =================
  let { canvas, ctx } = createPageCanvas();
  let y = await drawPageHeaderBanner(ctx, project);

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

  // Mục 1: Nguồn điện (MBA, Máy phát điện, ATS/Tủ hòa & Tủ bù)
  ctx.fillStyle = '#B91C1C';
  ctx.font = `700 24px ${FONT_SANS}`;
  ctx.fillText(
    '1. Kết quả tính toán Nguồn điện: MBA 22/0.4kV, Máy phát điện dự phòng & Tủ bù',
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
        '1. Kết quả tính toán Nguồn điện (tiếp theo)',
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

  // Mục 2: Tổng trở & Cân bằng pha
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
  ctx.fillText('2. Tổng trở nguồn & Cân bằng 3 pha tại thanh cái MSB', MARGIN_X, y);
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

  // Mục 3: Bảng tổng hợp Phụ tải, Chọn cáp & Thiết bị đóng cắt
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
    '3. Bảng tổng hợp Phụ tải, Chọn cáp, Thiết bị đóng cắt, Sụt áp & Ngắn mạch',
    MARGIN_X,
    y
  );
  y += 20;

  const scheduleCols: TableColumn[] = isMultiScope
    ? [
        { label: 'Trạm / MSB', width: 155, align: 'left', mono: true },
        { label: 'Mã lộ', width: 115, align: 'left', mono: true },
        { label: 'Tên tủ / Phụ tải', width: 330, align: 'left' },
        { label: 'Pđặt (kW)', width: 112, align: 'right', mono: true },
        { label: 'Ptt (kW)', width: 112, align: 'right', mono: true },
        { label: 'Ib (A)', width: 105, align: 'right', mono: true },
        { label: 'Cáp & Ống/Thang cáp', width: 335, align: 'left', mono: true },
        { label: 'Iz (A)', width: 95, align: 'right', mono: true },
        { label: 'CB & Hãng / Model', width: 354, align: 'left' },
        { label: 'ΔU (%)', width: 105, align: 'right', mono: true },
        { label: 'Ik3 (kA)', width: 110, align: 'right', mono: true },
        { label: 'Lmax (m)', width: 110, align: 'right', mono: true },
        { label: 'Kết quả', width: 150, align: 'center' },
      ]
    : [
        { label: 'Mã lộ', width: 120, align: 'left', mono: true },
        { label: 'Tên tủ / Phụ tải', width: 375, align: 'left' },
        { label: 'Pđặt (kW)', width: 118, align: 'right', mono: true },
        { label: 'Ptt (kW)', width: 118, align: 'right', mono: true },
        { label: 'Ib (A)', width: 112, align: 'right', mono: true },
        { label: 'Cáp & Ống/Thang cáp', width: 355, align: 'left', mono: true },
        { label: 'Iz (A)', width: 100, align: 'right', mono: true },
        { label: 'CB & Hãng / Model', width: 390, align: 'left' },
        { label: 'ΔU (%)', width: 110, align: 'right', mono: true },
        { label: 'Ik3 (kA)', width: 115, align: 'right', mono: true },
        { label: 'Lmax (m)', width: 115, align: 'right', mono: true },
        { label: 'Kết quả', width: 160, align: 'center' },
      ];

  y = drawTableHeaderRow(ctx, scheduleCols, y, rowH);

  for (const row of calc.orderedNodes) {
    if (y + rowH > PAGE_H - MARGIN_BOTTOM) {
      pages.push(canvas);
      const next = createPageCanvas();
      canvas = next.canvas;
      ctx = next.ctx;

      ctx.fillStyle = '#B91C1C';
      ctx.font = `700 22px ${FONT_SANS}`;
      ctx.fillText(
        '3. Bảng tổng hợp Phụ tải, Chọn cáp, Thiết bị đóng cắt, Sụt áp & Ngắn mạch (tiếp theo)',
        MARGIN_X,
        MARGIN_TOP
      );
      y = drawTableHeaderRow(ctx, scheduleCols, MARGIN_TOP + 24, rowH);
    }

    const isPanel = row.kind === 'MSB' || row.kind === 'DB';
    const statusText =
      row.status === 'PASS'
        ? '● Đạt'
        : row.status === 'WARNING'
          ? '▲ Cảnh báo'
          : '✖ Lỗi';
    const statusColor =
      row.status === 'PASS'
        ? '#15803D'
        : row.status === 'WARNING'
          ? '#B45309'
          : '#B91C1C';

    const cableWithRaceway = `${row.cableLabel} · ${row.raceway.shortLabel}`;
    const rowValues = isMultiScope
      ? [
          `${row.substationCode}·${row.msbCode}`,
          row.code,
          row.name,
          row.installedKw.toFixed(1),
          row.activePowerKw.toFixed(1),
          row.designCurrentA.toFixed(1),
          cableWithRaceway,
          row.correctedAmpacityA.toFixed(0),
          `${row.breakerLabel} · ${row.breakerBrandLabel} ${row.equipmentSeries}`,
          `${row.cumulativeDropPercent.toFixed(2)}%`,
          row.ik3MaxKa.toFixed(2),
          `${row.maxProtectedLengthM}`,
          statusText,
        ]
      : [
          row.code,
          row.name,
          row.installedKw.toFixed(1),
          row.activePowerKw.toFixed(1),
          row.designCurrentA.toFixed(1),
          cableWithRaceway,
          row.correctedAmpacityA.toFixed(0),
          `${row.breakerLabel} · ${row.breakerBrandLabel} ${row.equipmentSeries}`,
          `${row.cumulativeDropPercent.toFixed(2)}%`,
          row.ik3MaxKa.toFixed(2),
          `${row.maxProtectedLengthM}`,
          statusText,
        ];

    y = drawTableDataRow(
      ctx,
      scheduleCols,
      rowValues,
      y,
      rowH,
      {
        highlightBg: isPanel ? '#F8FAFC' : undefined,
        bold: isPanel,
        statusColor,
      }
    );
  }

  pages.push(canvas);

  // ================= LAST PAGES: SƠ ĐỒ ĐƠN TUYẾN THEO BẢN VẼ TỔNG QUAN & CHI TIẾT TỦ DB =================
  const sldPlan = planSldPdfSheets(project, calc);
  const totalSldSheets = sldPlan.sheets.length;

  for (const sheet of sldPlan.sheets) {
    const rendered =
      sheet.kind === 'OVERVIEW'
        ? buildOverviewSldSvg(project, calc, sheet, sldPlan)
        : buildDetailSldSvg(project, calc, sheet);

    const boxX = MARGIN_X;
    const boxY = MARGIN_TOP + 46;
    const boxW = CONTENT_W;
    const boxH = PAGE_H - MARGIN_BOTTOM - boxY - 20;

    const scale = Math.min(
      (boxW - 36) / Math.max(1, rendered.width),
      (boxH - 36) / Math.max(1, rendered.height),
      1.38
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

    // Tiêu đề bản vẽ SLD theo từng trang
    sCtx.fillStyle = '#B91C1C';
    sCtx.font = `700 24px ${FONT_SANS}`;
    drawTruncatedText(
      sCtx,
      `4.${sheet.sheetNumber}. ${sheet.title} — ${project.name}`,
      MARGIN_X,
      MARGIN_TOP,
      CONTENT_W - 220
    );

    // Huy hiệu số thứ tự bản vẽ SLD bên phải (SLD k/N)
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

    // Phụ đề mô tả cấu trúc bản vẽ trên trang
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

    // Khung bản vẽ SLD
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

  // Đánh số trang đồng bộ cho toàn bộ tài liệu
  const totalPages = pages.length;
  pages.forEach((pCanvas, idx) => {
    const pCtx = pCanvas.getContext('2d');
    if (pCtx) {
      drawPageFooter(pCtx, project, idx + 1, totalPages);
    }
  });

  return pages;
}

/**
 * Tạo và tải xuống file PDF (.pdf) chuẩn A4 Landscape
 */
export async function exportProjectToPdf(
  project: Project,
  calc: SystemCalculationResult,
  sldSvgElement?: SVGSVGElement | null
): Promise<void> {
  const pages = await buildPdfReportPages(project, calc, sldSvgElement);
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  pages.forEach((pageCanvas, idx) => {
    if (idx > 0) {
      doc.addPage('a4', 'landscape');
    }
    const imgData = pageCanvas.toDataURL('image/jpeg', 0.94);
    doc.addImage(imgData, 'JPEG', 0, 0, 297, 210);
  });

  const safeName = project.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-|-$/g, '');
  doc.save(`thuyet-minh-ha-the-${safeName || 'du-an'}.pdf`);
}
