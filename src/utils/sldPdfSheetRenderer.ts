import { breakerTypeText } from './breakerText';
import { rcdSvgPoints, rcdSymbolShape } from './rcdSymbol';
import { isSubPanelKind } from './nodeKind';
import {
  CheckStatus,
  DistributionNode,
  MsbCalculationResult,
  MsbUnit,
  Project,
  SubstationCalculationResult,
  SubstationUnit,
  SystemCalculationResult,
} from '../types/electrical';
import { measureSubtreeLeaves } from './sldLayout';
import { SldPdfSheet, SldSheetPlan } from './sldPdfPagination';
import { ensureProjectSubstations } from './treeHelpers';
import { ALL_LAYERS_ON, PdfLayers } from './pdfExportOptions';
import type { SpdResult } from '../types/electrical';
import { cableTextFill } from './priorityStyle';

export interface SldRenderedSvg {
  svgXml: string;
  width: number;
  height: number;
}

const FONT_SANS = 'Plus Jakarta Sans, system-ui, -apple-system, sans-serif';
const FONT_MONO = 'JetBrains Mono, ui-monospace, monospace';

function esc(value: string | number | undefined | null): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Lớp thông số của bản vẽ đang dựng (các hàm dựng SVG chạy đồng bộ nên dùng biến module là an toàn) */
let L: PdfLayers = ALL_LAYERS_ON;

/** Chèn nội dung khi lớp đang bật */
const on = (layer: keyof PdfLayers, svg: string) => (L[layer] ? svg : '');

/** Nhãn cáp MPĐ 2 dòng (tiết diện + L / Iz / ΔU), căn trái, theo lớp "cable" */
function genCableLabelSvg(
  x: number,
  y: number,
  label: string,
  lengthM: number,
  res: { correctedAmpacityA: number; segmentDropPercent: number; status: CheckStatus } | undefined
): string {
  if (!label) return '';
  const detail = `L=${lengthM}m${res ? ` · Iz=${res.correctedAmpacityA}A · ΔU=${res.segmentDropPercent}%` : ''}`;
  return on(
    'cable',
    `<text x="${x}" y="${y}" font-size="9.5" font-weight="600" fill="${res && res.status === 'FAIL' ? '#DC2626' : '#334155'}" font-family="${FONT_MONO}">${esc(label)}</text>
     <text x="${x}" y="${y + 12}" font-size="8.8" fill="#64748B" font-family="${FONT_MONO}">${esc(detail)}</text>`
  );
}

/** Dòng chữ ghép từ các phần theo lớp, ví dụ "P · Ib" + "Ik3 · ΔU" */
function joinParts(parts: Array<[keyof PdfLayers, string]>): string {
  return parts
    .filter(([k]) => L[k])
    .map(([, s]) => s)
    .join(' · ');
}

/**
 * Nhánh SPD đi xuống từ thanh cái: CB dự phòng → SPD → nối đất (giống ngăn SPD trong bản vẽ mẫu).
 */
function renderSpdFeederSvg(x: number, busY: number, spd: SpdResult): string {
  const red = '#B91C1C';
  const typeLabel = spd.type === 'T1+T2' ? 'Type 1+2' : spd.type === 'T2' ? 'Type 2' : 'Type 3';
  const backupType = spd.backupLabel.split(' ')[0];
  return `
    <g>
      <line x1="${x}" y1="${busY}" x2="${x}" y2="${busY + 28}" stroke="#0F172A" stroke-width="2" />
      ${renderBreakerSvg(x, busY + 46, spd.backupInA, spd.backupIcuKa, `${backupType}-4P`, 'PASS')}
      <line x1="${x}" y1="${busY + 64}" x2="${x}" y2="${busY + 84}" stroke="#0F172A" stroke-width="2" />
      <rect x="${x - 13}" y="${busY + 84}" width="26" height="34" fill="#FFFFFF" stroke="${red}" stroke-width="1.8" />
      <polyline points="${x + 4},${busY + 89} ${x - 5},${busY + 101} ${x + 5},${busY + 101} ${x - 4},${busY + 113}" fill="none" stroke="${red}" stroke-width="1.6" />
      <line x1="${x}" y1="${busY + 118}" x2="${x}" y2="${busY + 134}" stroke="#0F172A" stroke-width="2" />
      <line x1="${x - 12}" y1="${busY + 134}" x2="${x + 12}" y2="${busY + 134}" stroke="#0F172A" stroke-width="2" />
      <line x1="${x - 8}" y1="${busY + 139}" x2="${x + 8}" y2="${busY + 139}" stroke="#0F172A" stroke-width="2" />
      <line x1="${x - 4}" y1="${busY + 144}" x2="${x + 4}" y2="${busY + 144}" stroke="#0F172A" stroke-width="2" />
      <g transform="translate(${x + 18}, ${busY + 94})">
        <text x="0" y="0" font-size="9.5" font-weight="700" fill="${red}" font-family="${FONT_SANS}">SPD 3P+N/PE · ${typeLabel}${spd.required ? '' : ' (tùy chọn)'}</text>
        <text x="0" y="12" font-size="9" fill="#334155" font-family="${FONT_MONO}">${spd.iimpKa ? `Iimp=${spd.iimpKa}kA · ` : ''}Imax=${spd.imaxKa}kA</text>
        <text x="0" y="24" font-size="9" fill="#334155" font-family="${FONT_MONO}">Uc=${spd.ucV}V · Up≤${spd.upKv}kV</text>
        <text x="0" y="36" font-size="8.8" fill="#64748B" font-family="${FONT_MONO}">PE ≥ ${spd.earthConductorMm2}mm² Cu</text>
      </g>
    </g>
  `;
}

/** Ký hiệu nối đất PE tại đầu thanh cái tủ */
function renderPeSvg(x: number, busY: number): string {
  const g = '#15803D';
  return `
    <g stroke="${g}" stroke-width="1.6">
      <line x1="${x}" y1="${busY}" x2="${x}" y2="${busY + 12}" />
      <line x1="${x - 8}" y1="${busY + 12}" x2="${x + 8}" y2="${busY + 12}" />
      <line x1="${x - 5}" y1="${busY + 16}" x2="${x + 5}" y2="${busY + 16}" />
      <line x1="${x - 2}" y1="${busY + 20}" x2="${x + 2}" y2="${busY + 20}" />
    </g>
    <text x="${x}" y="${busY + 32}" text-anchor="middle" font-size="9" font-weight="600" fill="${g}" font-family="${FONT_MONO}">PE</text>
  `;
}

/** Nhãn SPD gọn cho tủ con lồng trong nhánh (không đủ chỗ vẽ ngăn SPD riêng) */
function renderSpdBadgeSvg(x: number, y: number, spd: SpdResult): string {
  const t = spd.type === 'T1+T2' ? 'T1+2' : spd.type;
  return `
    <rect x="${x}" y="${y}" width="70" height="14" rx="2" fill="#FEF2F2" stroke="#B91C1C" stroke-width="0.9" />
    <text x="${x + 35}" y="${y + 10.5}" text-anchor="middle" font-size="8.5" font-weight="700" fill="#B91C1C" font-family="${FONT_MONO}">SPD ${t} ${spd.imaxKa}kA</text>
  `;
}

function getStatusStroke(status: CheckStatus): string {
  if (status === 'FAIL') return '#DC2626';
  if (status === 'WARNING') return '#D97706';
  return '#0F172A';
}

function getStatusBadgeFill(status: CheckStatus): {
  bg: string;
  text: string;
  label: string;
} {
  if (status === 'FAIL') return { bg: '#FEE2E2', text: '#B91C1C', label: '✖ Lỗi' };
  if (status === 'WARNING')
    return { bg: '#FEF3C7', text: '#B45309', label: '▲ Lưu ý' };
  return { bg: '#DCFCE7', text: '#15803D', label: '● Đạt' };
}

function renderBreakerSvg(
  x: number,
  y: number,
  inA: number,
  icuKa: number,
  type: string,
  status: CheckStatus,
  modelHint?: string,
  /** Dòng rò IΔn (mA) — có giá trị = RCBO / MCCB-RCD */
  rcdMa?: number
): string {
  const stroke = getStatusStroke(status);
  const rcd = rcdMa ? rcdSymbolShape(22) : undefined;
  return `
    <g>
      <line x1="${x}" y1="${y - 18}" x2="${x}" y2="${y - 8}" stroke="${stroke}" stroke-width="2" />
      ${
        rcd
          ? `${rcd.strokes.map((s) => `<polyline points="${rcdSvgPoints(s, x, y - 8)}" fill="none" stroke="${stroke}" stroke-width="1.5" />`).join('')}
      <polygon points="${rcdSvgPoints(rcd.arrow, x, y - 8)}" fill="${stroke}" />
      <polygon points="${rcdSvgPoints(rcd.ring, x, y - 8)}" fill="none" stroke="${stroke}" stroke-width="1.5" />
      <line x1="${x}" y1="${y + 14}" x2="${x}" y2="${y + 18}" stroke="${stroke}" stroke-width="2" />`
          : `<line x1="${x - 6}" y1="${y - 10}" x2="${x}" y2="${y + 8}" stroke="${stroke}" stroke-width="2" />
      <line x1="${x}" y1="${y + 8}" x2="${x}" y2="${y + 18}" stroke="${stroke}" stroke-width="2" />
      <line x1="${x - 4}" y1="${y - 12}" x2="${x + 4}" y2="${y - 4}" stroke="${stroke}" stroke-width="1.6" />
      <line x1="${x + 4}" y1="${y - 12}" x2="${x - 4}" y2="${y - 4}" stroke="${stroke}" stroke-width="1.6" />`
      }
      ${on(
        'breaker',
        `<g transform="translate(${x + 12}, ${y - 6})">
        <text x="0" y="0" font-size="10" font-weight="600" fill="#0F172A" font-family="${FONT_MONO}">${esc(type)} ${inA}A</text>
        <text x="0" y="12" font-size="8.8" fill="#64748B" font-family="${FONT_SANS}">${icuKa}kA${rcdMa ? ` ${rcdMa}mA` : ''}${modelHint ? ` · ${esc(modelHint)}` : ''}</text>
      </g>`
      )}
    </g>
  `;
}

function formatSheetRefLabel(sheets: number[] | undefined): string {
  if (!sheets || sheets.length === 0) return 'SLD';
  if (sheets.length === 1) return `Trang SLD ${sheets[0]}`;
  return `Trang SLD ${sheets[0]}–${sheets[sheets.length - 1]}`;
}

/**
 * Dựng SVG cho Trang SLD Tổng quan (Nguồn 22kV, MBA, MPĐ, Tủ hòa, ATS, Thanh cái MSB, Tủ bù, ACB Liên lạc)
 * KHÔNG thể hiện tải chi tiết của MSB — chỉ hiện các ngăn xuất tuyến đi tủ DB + tham chiếu trang chi tiết.
 */
export function buildOverviewSldSvg(
  project: Project,
  calc: SystemCalculationResult,
  sheet: Extract<SldPdfSheet, { kind: 'OVERVIEW' }>,
  plan: SldSheetPlan,
  layers: PdfLayers = ALL_LAYERS_ON
): SldRenderedSvg {
  L = layers;
  const substations = ensureProjectSubstations(project);
  const subPairs: Array<{
    sub: SubstationUnit;
    subCalc: SubstationCalculationResult;
  }> = sheet.substationIndices
    .map((idx) => ({ sub: substations[idx], subCalc: calc.substations[idx] }))
    .filter((item) => !!item.sub && !!item.subCalc);

  const anyMultiMsb = subPairs.some((p) => p.sub.msbs.length > 1);
  const anyGen = subPairs.some((p) =>
    p.subCalc.msbs.some((m) => m.generator.enabled)
  );

  const msbBusY = anyMultiMsb
    ? anyGen
      ? 585
      : 405
    : anyGen
      ? 500
      : 390;
  const secBusY = 230;

  const stubUnitW = 192;
  const msbGap = 92;
  const subGap = project.busCouplerEnabled ? 170 : 115;

  interface OverviewMsbLayout {
    msbUnit: MsbUnit;
    msbCalc: MsbCalculationResult;
    xStart: number;
    width: number;
    msbBusLeft: number;
    msbBusRight: number;
    normalInX: number;
    atsX: number;
    syncCenterX: number;
    genSpacing: number;
    syncSpan: number;
    capacitorX: number;
    stubs: Array<{
      kind: 'DB_REF' | 'DIRECT_LOADS_REF' | 'SPD';
      x: number;
      node?: DistributionNode;
      directLoads?: DistributionNode[];
    }>;
  }

  interface OverviewSubLayout {
    sub: SubstationUnit;
    subCalc: SubstationCalculationResult;
    xStart: number;
    width: number;
    transformerX: number;
    secBusLeft: number;
    secBusRight: number;
    msbs: OverviewMsbLayout[];
  }

  const subLayouts: OverviewSubLayout[] = [];
  let globalCursorX = 50;

  for (const { sub, subCalc } of subPairs) {
    const subStartX = globalCursorX;
    const isSingleMsbSub = sub.msbs.length === 1;
    let msbCursorX = subStartX;
    const msbLayouts: OverviewMsbLayout[] = [];

    for (let mIdx = 0; mIdx < sub.msbs.length; mIdx++) {
      const msbUnit = sub.msbs[mIdx];
      const msbCalc = subCalc.msbs[mIdx];
      const dbNodes = msbUnit.rootMsb.children.filter((c) => isSubPanelKind(c.kind));
      const directLoads = msbUnit.rootMsb.children.filter(
        (c) => c.kind === 'LOAD'
      );

      const stubItems: OverviewMsbLayout['stubs'] = [];
      const msbSpd = L.spd ? calc.nodesById[msbUnit.rootMsb.id]?.spd : undefined;
      const totalStubSlots = Math.max(
        msbCalc.generator.enabled ? 3 : 2,
        dbNodes.length + (directLoads.length > 0 ? 1 : 0) + (msbSpd ? 1 : 0)
      );
      const childrenSpan = totalStubSlots * stubUnitW;
      const capWidth = msbCalc.capacitor.enabled ? 190 : 0;

      const genEnabled = msbCalc.generator.enabled;
      const genCount = genEnabled ? msbCalc.generator.unitCount : 0;
      const genSpacing = isSingleMsbSub ? 148 : 134;
      const syncSpan = genCount >= 2 ? (genCount - 1) * genSpacing : 0;

      const treeStartX = msbCursorX + 20;
      const baseCenter = treeStartX + childrenSpan * 0.45;
      const atsX = genEnabled
        ? Math.max(msbCursorX + 250, baseCenter)
        : baseCenter;
      const normalInX = genEnabled ? atsX - 165 : baseCenter;
      const syncCenterX =
        genCount >= 2 ? atsX + 185 + syncSpan / 2 : atsX + 195;

      const msbBusLeft = treeStartX + 10;
      const msbBusRight = Math.max(
        treeStartX + childrenSpan + capWidth - 15,
        atsX + 150
      );
      const capacitorX = msbBusRight - 88;
      const blockRightEdge = Math.max(
        msbBusRight + 20,
        // Chừa chỗ nhãn cáp MPĐ bên phải (giống sldLayout)
        genEnabled ? syncCenterX + syncSpan / 2 + (genCount >= 2 ? 280 : 215) : 0
      );
      const msbWidth = blockRightEdge - msbCursorX;

      let stubCursor = treeStartX;
      for (const db of dbNodes) {
        stubItems.push({
          kind: 'DB_REF',
          x: stubCursor + stubUnitW / 2,
          node: db,
        });
        stubCursor += stubUnitW;
      }
      if (directLoads.length > 0) {
        stubItems.push({
          kind: 'DIRECT_LOADS_REF',
          x: stubCursor + stubUnitW / 2,
          directLoads,
        });
        stubCursor += stubUnitW;
      }
      if (msbSpd) {
        stubItems.push({ kind: 'SPD', x: stubCursor + 40 });
      }

      msbLayouts.push({
        msbUnit,
        msbCalc,
        xStart: msbCursorX,
        width: msbWidth,
        msbBusLeft,
        msbBusRight,
        normalInX,
        atsX,
        syncCenterX,
        genSpacing,
        syncSpan,
        capacitorX,
        stubs: stubItems,
      });

      msbCursorX += msbWidth + (mIdx < sub.msbs.length - 1 ? msbGap : 0);
    }

    const subWidth = msbCursorX - subStartX;
    const firstMsb = msbLayouts[0];
    const lastMsb = msbLayouts[msbLayouts.length - 1];
    const transformerX = isSingleMsbSub
      ? firstMsb.normalInX
      : (firstMsb.normalInX + lastMsb.normalInX) / 2;
    const secBusLeft = Math.min(transformerX - 60, firstMsb.normalInX - 30);
    const secBusRight = Math.max(transformerX + 60, lastMsb.normalInX + 30);

    subLayouts.push({
      sub,
      subCalc,
      xStart: subStartX,
      width: subWidth,
      transformerX,
      secBusLeft,
      secBusRight,
      msbs: msbLayouts,
    });

    globalCursorX = subStartX + subWidth + subGap;
  }

  const canvasWidth = Math.max(1140, globalCursorX - subGap + 70);
  const canvasHeight = msbBusY + 295;

  const chunks: string[] = [];

  for (let sIdx = 0; sIdx < subLayouts.length; sIdx++) {
    const subLayout = subLayouts[sIdx];
    const { sub, subCalc, transformerX, secBusLeft, secBusRight, msbs } =
      subLayout;
    const isSingleMsbSub = msbs.length === 1;

    // 1. Lưới trung thế 22kV & RMU
    chunks.push(`
      <g transform="translate(${transformerX}, 24)">
        <line x1="-110" y1="12" x2="110" y2="12" stroke="#B91C1C" stroke-width="3.5" />
        <text x="0" y="3" text-anchor="middle" font-size="10.5" font-weight="700" fill="#991B1B" font-family="${FONT_SANS}">${esc(sub.code)} · Lưới 22kV (SkQ = ${sub.transformer.gridShortCircuitMva} MVA)</text>
        <line x1="0" y1="12" x2="0" y2="38" stroke="#B91C1C" stroke-width="2" />
        <line x1="-6" y1="38" x2="0" y2="58" stroke="#B91C1C" stroke-width="2" />
        <line x1="0" y1="58" x2="0" y2="78" stroke="#0F172A" stroke-width="2" />
        <text x="14" y="48" font-size="9.5" fill="#64748B" font-family="${FONT_MONO}">RMU 24kV / FCO</text>
      </g>
    `);

    // 2. Máy biến áp 22/0.4kV
    const trStroke = getStatusStroke(subCalc.transformer.status);
    chunks.push(`
      <g transform="translate(${transformerX}, 130)">
        <rect x="-122" y="-28" width="244" height="100" rx="6" fill="#FFFFFF" stroke="${trStroke}" stroke-width="1.3" />
        <circle cx="-66" cy="12" r="17" fill="none" stroke="#B91C1C" stroke-width="2" />
        <circle cx="-66" cy="32" r="17" fill="none" stroke="#0F172A" stroke-width="2" />
        <text x="-66" y="16" text-anchor="middle" font-size="9" font-weight="700" fill="#B91C1C">Δ</text>
        <text x="-66" y="36" text-anchor="middle" font-size="9" font-weight="700" fill="#0F172A">Yn</text>
        <text x="-38" y="-2" font-size="11" font-weight="700" fill="#0F172A" font-family="${FONT_SANS}">${esc(sub.code)} · ${sub.transformer.kva} kVA</text>
        <text x="-38" y="14" font-size="9.8" fill="#334155" font-family="${FONT_MONO}">22/0.4kV · uk=${sub.transformer.ukPercent}%</text>
        <text x="-38" y="29" font-size="9.8" font-weight="600" fill="${subCalc.transformer.loadingPercentAfter > 100 ? '#DC2626' : '#0F172A'}" font-family="${FONT_MONO}">Tải ${subCalc.transformer.loadingPercentAfter}% · In=${subCalc.transformer.ratedCurrentA}A</text>
        <text x="-38" y="44" font-size="9.5" fill="#475569" font-family="${FONT_MONO}">Ik3=${subCalc.transformer.ik3SecondaryKa}kA · ipk=${subCalc.transformer.ipkSecondaryKa}kA</text>
        <text x="-38" y="58" font-size="9.3" fill="#B91C1C" font-family="${FONT_SANS}">cos φ sau bù: ${subCalc.transformer.cosPhiAfter} (${sub.msbs.length} MSB)</text>
      </g>
    `);

    if (!isSingleMsbSub) {
      const iLoadSub = (
        (subCalc.transformer.loadAfterKva * 1000) /
        (Math.sqrt(3) * project.settings.voltageLineV)
      ).toFixed(0);
      chunks.push(`
        <g>
          <line x1="${transformerX}" y1="202" x2="${transformerX}" y2="${secBusY}" stroke="#0F172A" stroke-width="3.5" />
          <line x1="${secBusLeft}" y1="${secBusY}" x2="${secBusRight}" y2="${secBusY}" stroke="#0F172A" stroke-width="5" stroke-linecap="round" />
          <text x="${transformerX + 10}" y="${secBusY - 7}" font-size="9" font-weight="600" fill="#475569" font-family="${FONT_MONO}">BUS 0.4kV (${esc(sub.code)}) · I_tải=${iLoadSub}A / In=${subCalc.transformer.ratedCurrentA}A</text>
        </g>
      `);
    }

    for (const mLayout of msbs) {
      const {
        msbUnit,
        msbCalc,
        normalInX,
        atsX,
        syncCenterX,
        genSpacing,
        syncSpan,
        msbBusLeft,
        msbBusRight,
        capacitorX,
        stubs,
      } = mLayout;
      const msbNode = msbUnit.rootMsb;
      const msbRes = msbCalc.feederResult;
      const busbar = msbCalc.busbar;
      const capCalc = msbCalc.capacitor;
      const genCalc = msbCalc.generator;
      const gen = msbUnit.generator;

      const startY = isSingleMsbSub ? 202 : secBusY;
      const feederCbY = isSingleMsbSub ? 262 : 284;
      const elbowY = isSingleMsbSub ? 312 : 332;
      const atsTopY = isSingleMsbSub ? 340 : 458;
      const genCardY = isSingleMsbSub ? 130 : 326;
      const genMultiCardY = isSingleMsbSub ? 82 : 278;
      const genMultiCbY = isSingleMsbSub ? 164 : 348;
      const genSyncBusY = isSingleMsbSub ? 216 : 386;
      const genSyncCbY = isSingleMsbSub ? 270 : 422;

      const feederLen = isSingleMsbSub
        ? sub.transformer.feederCable.lengthM
        : msbNode.cable.lengthM;

      if (!genCalc.enabled) {
        chunks.push(`
          <line x1="${normalInX}" y1="${startY}" x2="${normalInX}" y2="${feederCbY - 18}" stroke="#0F172A" stroke-width="3" />
          ${on('cable', `<g>
            <text x="${normalInX + 12}" y="${startY + 22}" font-size="9.5" fill="#334155" font-family="${FONT_MONO}">${esc(msbRes.cableLabel)} (L=${feederLen}m)</text>
            <text x="${normalInX + 12}" y="${startY + 34}" font-size="9" fill="#0F766E" font-family="${FONT_MONO}">${esc(msbRes.raceway.shortLabel)}${msbRes.raceway.kind !== 'NONE' ? ` (${msbRes.raceway.fillPercent}%)` : ''}</text>
          </g>`)}
          ${renderBreakerSvg(normalInX, feederCbY, msbRes.selectedBreakerInA, msbRes.selectedBreakerIcuKa, breakerTypeText(msbRes), msbRes.status, `${msbRes.breakerBrandLabel} · ${msbRes.equipmentSeries}`)}
          <line x1="${normalInX}" y1="${feederCbY + 18}" x2="${normalInX}" y2="${msbBusY}" stroke="#0F172A" stroke-width="3" />
        `);
      } else {
        chunks.push(`
          <line x1="${normalInX}" y1="${startY}" x2="${normalInX}" y2="${feederCbY - 18}" stroke="#0F172A" stroke-width="2.5" />
          ${on('cable', `<text x="${normalInX - 10}" y="${startY + 22}" text-anchor="end" font-size="9" fill="#475569" font-family="${FONT_MONO}">${esc(msbRes.cableLabel)}</text>`)}
          ${renderBreakerSvg(normalInX, feederCbY, msbRes.selectedBreakerInA, msbRes.selectedBreakerIcuKa, breakerTypeText(msbRes), msbRes.status)}
          <polyline points="${normalInX},${feederCbY + 18} ${normalInX},${elbowY} ${atsX - 65},${elbowY} ${atsX - 65},${atsTopY}" fill="none" stroke="#0F172A" stroke-width="2.5" />
        `);

        if (!genCalc.requiresSyncPanel) {
          const genStroke = getStatusStroke(genCalc.status);
          chunks.push(`
            <g transform="translate(${syncCenterX}, ${genCardY})">
              <rect x="-108" y="-28" width="216" height="96" rx="6" fill="#FFFFFF" stroke="${genStroke}" stroke-width="1.3" />
              <circle cx="-60" cy="20" r="21" fill="#FFFFFF" stroke="#B91C1C" stroke-width="2" />
              <text x="-60" y="19" text-anchor="middle" font-size="12.5" font-weight="800" fill="#B91C1C" font-family="${FONT_MONO}">G1</text>
              <text x="-60" y="32" text-anchor="middle" font-size="9.5" fill="#475569" font-family="${FONT_MONO}">3~</text>
              <text x="-30" y="-3" font-size="11" font-weight="700" fill="#0F172A" font-family="${FONT_SANS}">MPĐ ${genCalc.unitKva} kVA</text>
              <text x="-30" y="13" font-size="9.5" fill="#334155" font-family="${FONT_MONO}">400V · cosφ ${gen.powerFactor}</text>
              <text x="-30" y="27" font-size="9.5" font-weight="600" fill="${genCalc.loadingPercent > 100 ? '#DC2626' : '#0F172A'}" font-family="${FONT_MONO}">Tải ${genCalc.loadingPercent}% · In=${genCalc.ratedCurrentPerUnitA}A</text>
              <text x="-30" y="41" font-size="9.5" fill="#475569" font-family="${FONT_MONO}">Ik3=${genCalc.ik3TotalKa}kA · X''d=${gen.xdPrimePercent}%</text>
              <text x="-30" y="55" font-size="9" fill="#B91C1C" font-family="${FONT_SANS}">${gen.operationMode === 'ALL_LOADS' ? 'Cấp 100% tải' : `Ưu tiên (${genCalc.requiredKva}kVA)`}</text>
            </g>
            <line x1="${syncCenterX}" y1="${genCardY + 68}" x2="${syncCenterX}" y2="${genCardY + 86}" stroke="#B91C1C" stroke-width="2.5" />
            ${renderBreakerSvg(syncCenterX, genCardY + 104, genCalc.unitBreakerInA, genCalc.unitBreakerIcuKa, genCalc.unitBreakerType, genCalc.status)}
            ${genCableLabelSvg(syncCenterX + 12, genCardY + 125, genCalc.unitCableLabel, genCalc.unitCableLengthM, genCalc.unitCable)}
            <polyline points="${syncCenterX},${genCardY + 122} ${syncCenterX},${atsTopY - 22} ${atsX + 65},${atsTopY - 22} ${atsX + 65},${atsTopY}" fill="none" stroke="#B91C1C" stroke-width="2.5" />
          `);
        } else {
          for (let gIdx = 0; gIdx < genCalc.unitCount; gIdx++) {
            const gx = syncCenterX - syncSpan / 2 + gIdx * genSpacing;
            chunks.push(`
              <g transform="translate(${gx}, ${genMultiCardY})">
                <rect x="-60" y="-28" width="120" height="70" rx="5" fill="#FFFFFF" stroke="${getStatusStroke(genCalc.status)}" stroke-width="1.2" />
                <circle cx="-34" cy="6" r="15" fill="#FFFFFF" stroke="#B91C1C" stroke-width="1.8" />
                <text x="-34" y="10" text-anchor="middle" font-size="10" font-weight="800" fill="#B91C1C" font-family="${FONT_MONO}">G${gIdx + 1}</text>
                <text x="-11" y="-6" font-size="10" font-weight="700" fill="#0F172A" font-family="${FONT_SANS}">${genCalc.unitKva} kVA</text>
                <text x="-11" y="9" font-size="9" fill="#334155" font-family="${FONT_MONO}">In=${genCalc.ratedCurrentPerUnitA}A</text>
                <text x="-11" y="23" font-size="9" fill="#475569" font-family="${FONT_MONO}">Ik=${genCalc.ik3PerUnitKa}kA</text>
              </g>
              <line x1="${gx}" y1="${genMultiCardY + 42}" x2="${gx}" y2="${genMultiCbY - 18}" stroke="#B91C1C" stroke-width="2" />
              ${renderBreakerSvg(gx, genMultiCbY, genCalc.unitBreakerInA, genCalc.unitBreakerIcuKa, genCalc.unitBreakerType, genCalc.status)}
              <line x1="${gx}" y1="${genMultiCbY + 18}" x2="${gx}" y2="${genSyncBusY}" stroke="#B91C1C" stroke-width="2" />
            `);
          }
          chunks.push(`
            <line x1="${syncCenterX - syncSpan / 2 - 48}" y1="${genSyncBusY}" x2="${syncCenterX + syncSpan / 2 + 48}" y2="${genSyncBusY}" stroke="#B91C1C" stroke-width="5" stroke-linecap="round" />
            <rect x="${syncCenterX - 130}" y="${genSyncBusY + 5}" width="260" height="20" rx="3" fill="#FFFFFF" stroke="#B91C1C" stroke-width="1" />
            <text x="${syncCenterX}" y="${genSyncBusY + 18}" text-anchor="middle" font-size="9" font-weight="700" fill="#B91C1C" font-family="${FONT_SANS}">TỦ HÒA ${esc(genCalc.syncPanelCode)} · ${genCalc.unitCount}×${genCalc.unitKva}=${genCalc.totalGenKva}kVA</text>
            ${genCableLabelSvg(syncCenterX + Math.max(syncSpan / 2 + 56, 142), genSyncBusY + 4, `Cáp mỗi tổ: ${genCalc.unitCableLabel}`, genCalc.unitCableLengthM, genCalc.unitCable)}
            ${renderBreakerSvg(syncCenterX, genSyncCbY, genCalc.syncBreakerInA, genCalc.syncBreakerIcuKa, genCalc.syncBreakerType, genCalc.status)}
            ${genCableLabelSvg(syncCenterX + 12, genSyncCbY + 21, genCalc.syncCableLabel, genCalc.syncCableLengthM, genCalc.syncCable)}
            <polyline points="${syncCenterX},${genSyncCbY + 18} ${syncCenterX},${atsTopY - 14} ${atsX + 65},${atsTopY - 14} ${atsX + 65},${atsTopY}" fill="none" stroke="#B91C1C" stroke-width="2.5" />
          `);
        }

        // ATS Box
        chunks.push(`
          <rect x="${atsX - 108}" y="${atsTopY}" width="216" height="54" rx="5" fill="#FFFFFF" stroke="#334155" stroke-width="1.6" />
          <text x="${atsX}" y="${atsTopY + 17}" text-anchor="middle" font-size="10.5" font-weight="800" fill="#0F172A" font-family="${FONT_SANS}">${esc(genCalc.atsLabel)}</text>
          <text x="${atsX}" y="${atsTopY + 32}" text-anchor="middle" font-size="9" font-weight="600" fill="#B91C1C" font-family="${FONT_MONO}">LƯỚI ⇄ MÁY PHÁT (${esc(msbNode.code)})</text>
          <text x="${atsX}" y="${atsTopY + 45}" text-anchor="middle" font-size="8.5" fill="#475569" font-family="${FONT_MONO}">Ik3 MBA=${subCalc.transformer.ik3SecondaryKa}kA · MPĐ=${genCalc.ik3TotalKa}kA</text>
          <line x1="${atsX}" y1="${atsTopY + 54}" x2="${atsX}" y2="${msbBusY}" stroke="#0F172A" stroke-width="3.5" />
        `);
      }

      // Thanh cái tổng MSB
      const msbCardW = Math.max(320, Math.min(410, msbBusRight - msbBusLeft));
      const busStroke =
        busbar.status === 'FAIL'
          ? '#B91C1C'
          : busbar.status === 'WARNING'
            ? '#D97706'
            : '#0F172A';
      const busTextColor =
        busbar.status === 'FAIL'
          ? '#DC2626'
          : busbar.status === 'WARNING'
            ? '#B45309'
            : '#B91C1C';

      chunks.push(`
        <line x1="${msbBusLeft}" y1="${msbBusY}" x2="${msbBusRight}" y2="${msbBusY}" stroke="${busStroke}" stroke-width="6" stroke-linecap="round" />
        <rect x="${msbBusLeft}" y="${msbBusY - (msbRes.ups?.enabled ? 68 : 52)}" width="${msbCardW}" height="${msbRes.ups?.enabled ? 60 : 44}" rx="4" fill="#FFFFFF" stroke="${busbar.status === 'FAIL' ? '#DC2626' : '#CBD5E1'}" stroke-width="1.2" />
        <text x="${msbBusLeft + 10}" y="${msbBusY - (msbRes.ups?.enabled ? 51 : 35)}" font-size="10.2" font-weight="700" fill="#0F172A" font-family="${FONT_SANS}">${esc(msbNode.code)}: ${esc(msbNode.name.slice(0, 18))} · <tspan font-family="${FONT_MONO}" font-weight="600">${joinParts([["power", `P=${msbRes.activePowerKw}kW`], ["ik", `Ik3=${msbRes.ik3MaxKa}kA`]])}</tspan></text>
        <text x="${msbBusLeft + 10}" y="${msbBusY - (msbRes.ups?.enabled ? 34 : 18)}" font-size="9.3" font-weight="600" fill="${busTextColor}" font-family="${FONT_MONO}">BUSBAR ${esc(busbar.material)} ${busbar.ratedCurrentA}A (${esc(busbar.barSizeMm)}) · Tải Ib=${busbar.loadCurrentA}A (${busbar.loadingPercent}%)</text>
        ${
          msbRes.ups?.enabled
            ? `<text x="${msbBusLeft + 10}" y="${msbBusY - 17}" font-size="9" font-weight="700" fill="#1D4ED8" font-family="${FONT_MONO}">${esc(msbRes.ups.label)} · Tải ${msbRes.ups.loadingPercent}% · Iin=${msbRes.ups.inputCurrentWithChargeA}A</text>`
            : ''
        }
      `);

      // Tủ bù cos phi
      if (capCalc.enabled) {
        chunks.push(`
          <line x1="${capacitorX}" y1="${msbBusY}" x2="${capacitorX}" y2="${msbBusY + 28}" stroke="#0F172A" stroke-width="2" />
          ${renderBreakerSvg(capacitorX, msbBusY + 46, capCalc.breakerInA, capCalc.breakerIcuKa, 'MCCB', 'PASS')}
          <line x1="${capacitorX}" y1="${msbBusY + 64}" x2="${capacitorX}" y2="${msbBusY + 100}" stroke="#0F172A" stroke-width="2" />
          <line x1="${capacitorX - 16}" y1="${msbBusY + 100}" x2="${capacitorX + 16}" y2="${msbBusY + 100}" stroke="#0F172A" stroke-width="2.5" />
          <line x1="${capacitorX - 16}" y1="${msbBusY + 108}" x2="${capacitorX + 16}" y2="${msbBusY + 108}" stroke="#0F172A" stroke-width="2.5" />
          <rect x="${capacitorX - 72}" y="${msbBusY + 120}" width="144" height="62" rx="4" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1" />
          <text x="${capacitorX}" y="${msbBusY + 137}" text-anchor="middle" font-size="10" font-weight="700" fill="#0F172A" font-family="${FONT_SANS}">TỦ BÙ ${esc(msbNode.code)}</text>
          <text x="${capacitorX}" y="${msbBusY + 153}" text-anchor="middle" font-size="10" font-weight="600" fill="#15803D" font-family="${FONT_MONO}">${capCalc.recommendedSteps}×${capCalc.stepSizeKvar} = ${capCalc.installedKvar} kVAr</text>
          <text x="${capacitorX}" y="${msbBusY + 169}" text-anchor="middle" font-size="9.5" fill="#475569" font-family="${FONT_MONO}">${capCalc.cosPhiBefore} → ${capCalc.cosPhiAfter}</text>
        `);
      }

      // Các ngăn xuất tuyến đi tủ DB (KHÔNG vẽ tải chi tiết — chỉ hiện CB + Cáp nguồn đi DB + Thẻ dẫn chiếu trang SLD)
      for (const st of stubs) {
        const sx = st.x;
        const cbY = msbBusY + 46;
        const cardTopY = msbBusY + 156;

        if (st.kind === 'DB_REF' && st.node) {
          const db = st.node;
          const res = calc.nodesById[db.id];
          if (!res) continue;
          const leaves = Math.max(1, measureSubtreeLeaves(db));
          const stroke = getStatusStroke(res.status);
          const refLabel = formatSheetRefLabel(plan.dbSheetNumbersById[db.id]);
          const isPriority =
            genCalc.enabled &&
            (db.priorityLoad === true || db.category === 'FIRE_PUMP');

          chunks.push(`
            <line x1="${sx}" y1="${msbBusY}" x2="${sx}" y2="${cbY - 18}" stroke="${stroke}" stroke-width="2" />
            ${renderBreakerSvg(sx, cbY, res.selectedBreakerInA, res.selectedBreakerIcuKa, breakerTypeText(res), res.status, `${res.breakerBrandLabel} · ${res.equipmentSeries}`, res.rcd?.idnMa)}
            <line x1="${sx}" y1="${cbY + 18}" x2="${sx}" y2="${cardTopY}" stroke="${stroke}" stroke-width="2.5" />
            ${on('cable', `<g transform="translate(${sx + 8}, ${cbY + 34})">
              <rect x="-3" y="-10" width="166" height="26" rx="2" fill="#FFFFFF" fill-opacity="0.92" />
              <text x="0" y="0" font-size="9" fill="${cableTextFill(res, '#334155')}" font-family="${FONT_MONO}">${esc(res.cableLabel)}</text>
              <text x="0" y="12" font-size="8.8" fill="${cableTextFill(res, '#64748B')}" font-family="${FONT_MONO}">L=${db.cable.lengthM}m · Iz=${res.correctedAmpacityA}A</text>
            </g>`)}
            <rect x="${sx - 82}" y="${cardTopY}" width="164" height="84" rx="4" fill="#FFFFFF" stroke="${isPriority ? '#DC2626' : '#CBD5E1'}" stroke-width="1.3" />
            <text x="${sx}" y="${cardTopY + 16}" text-anchor="middle" font-size="11" font-weight="700" fill="#0F172A" font-family="${FONT_SANS}">${esc(db.code)} · ${esc(db.name.slice(0, 14))}</text>
            <text x="${sx}" y="${cardTopY + 32}" text-anchor="middle" font-size="9.5" fill="#334155" font-family="${FONT_MONO}">${joinParts([["power", `${res.activePowerKw}kW · ${res.designCurrentA}A`]]) || "—"} · ${leaves} lộ${L.spd && res.spd ? ` · SPD ${res.spd.type === "T1+T2" ? "T1+2" : res.spd.type}` : ""}</text>
            ${on("ik", `<text x="${sx}" y="${cardTopY + 46}" text-anchor="middle" font-size="9" fill="#475569" font-family="${FONT_MONO}">Ik3=${res.ik3MaxKa}kA · ΔU=${res.cumulativeDropPercent}%</text>`)}
            <rect x="${sx - 66}" y="${cardTopY + 55}" width="132" height="20" rx="3" fill="#FEF2F2" stroke="#B91C1C" stroke-width="1" />
            <text x="${sx}" y="${cardTopY + 69}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#B91C1C" font-family="${FONT_SANS}">Chi tiết → ${esc(refLabel)}</text>
          `);
        } else if (st.kind === 'SPD') {
          const spd = calc.nodesById[msbNode.id]?.spd;
          if (spd) chunks.push(renderSpdFeederSvg(sx, msbBusY, spd));
        } else if (st.kind === 'DIRECT_LOADS_REF' && st.directLoads) {
          const refLabel = formatSheetRefLabel(
            plan.directLoadSheetNumbersByMsbId[msbUnit.id]
          );
          const totalDirectKw = st.directLoads.reduce(
            (sum, l) => sum + (calc.nodesById[l.id]?.activePowerKw ?? 0),
            0
          );
          chunks.push(`
            <line x1="${sx}" y1="${msbBusY}" x2="${sx}" y2="${cardTopY}" stroke="#0F172A" stroke-width="2" stroke-dasharray="5 3" />
            <rect x="${sx - 82}" y="${cardTopY}" width="164" height="84" rx="4" fill="#F8FAFC" stroke="#94A3B8" stroke-width="1.2" />
            <text x="${sx}" y="${cardTopY + 18}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#0F172A" font-family="${FONT_SANS}">Tải trực tiếp MSB</text>
            <text x="${sx}" y="${cardTopY + 36}" text-anchor="middle" font-size="9.5" fill="#334155" font-family="${FONT_MONO}">${st.directLoads.length} lộ · ${totalDirectKw.toFixed(1)}kW</text>
            <rect x="${sx - 66}" y="${cardTopY + 55}" width="132" height="20" rx="3" fill="#FEF2F2" stroke="#B91C1C" stroke-width="1" />
            <text x="${sx}" y="${cardTopY + 69}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#B91C1C" font-family="${FONT_SANS}">Chi tiết → ${esc(refLabel)}</text>
          `);
        }
      }
    }

    // ACB Liên lạc thanh cái giữa các TBA kề nhau trên cùng trang
    if (project.busCouplerEnabled && sIdx < subLayouts.length - 1) {
      const nextSub = subLayouts[sIdx + 1];
      const xLeft = msbs[msbs.length - 1].msbBusRight;
      const xRight = nextSub.msbs[0].msbBusLeft;
      const midX = (xLeft + xRight) / 2;
      const tieInA = Math.max(
        msbs[msbs.length - 1].msbCalc.feederResult.selectedBreakerInA,
        nextSub.msbs[0].msbCalc.feederResult.selectedBreakerInA
      );
      chunks.push(`
        <line x1="${xLeft}" y1="${msbBusY}" x2="${midX - 14}" y2="${msbBusY}" stroke="#B91C1C" stroke-width="3" stroke-dasharray="6 4" />
        <line x1="${midX + 14}" y1="${msbBusY}" x2="${xRight}" y2="${msbBusY}" stroke="#B91C1C" stroke-width="3" stroke-dasharray="6 4" />
        <rect x="${midX - 18}" y="${msbBusY - 14}" width="36" height="28" rx="3" fill="#FFFFFF" stroke="#B91C1C" stroke-width="2" />
        <line x1="${midX - 10}" y1="${msbBusY}" x2="${midX + 8}" y2="${msbBusY - 8}" stroke="#B91C1C" stroke-width="2" />
        <text x="${midX}" y="${msbBusY - 22}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#B91C1C" font-family="${FONT_SANS}">ACB LIÊN LẠC (N.O.)</text>
        <text x="${midX}" y="${msbBusY + 27}" text-anchor="middle" font-size="9" font-weight="600" fill="#475569" font-family="${FONT_MONO}">${tieInA}A · Khóa liên động</text>
      `);
    }
  }

  const svgXml = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${canvasWidth} ${canvasHeight}" width="${canvasWidth}" height="${canvasHeight}" style="background:#FFFFFF">${chunks.join('')}</svg>`;
  return { svgXml, width: canvasWidth, height: canvasHeight };
}

interface PositionedDetailBranch {
  node: DistributionNode;
  x: number;
  parentBusY: number;
  busY: number;
  children: PositionedDetailBranch[];
}

function layoutDetailBranch(
  node: DistributionNode,
  startX: number,
  parentBusY: number,
  depth: number,
  leafUnitWidth: number
): PositionedDetailBranch {
  const leaves = Math.max(1, measureSubtreeLeaves(node));
  const span = leaves * leafUnitWidth;
  const centerX = startX + span / 2;
  const nextBusY = parentBusY + 270;

  const positionedChildren: PositionedDetailBranch[] = [];
  let cursorX = startX;
  for (const ch of node.children) {
    const chLeaves = Math.max(1, measureSubtreeLeaves(ch));
    const chSpan = chLeaves * leafUnitWidth;
    positionedChildren.push(
      layoutDetailBranch(ch, cursorX, nextBusY, depth + 1, leafUnitWidth)
    );
    cursorX += chSpan;
  }

  return {
    node,
    x: centerX,
    parentBusY,
    busY: node.kind === 'LOAD' ? parentBusY + 270 : nextBusY,
    children: positionedChildren,
  };
}

function renderDetailBranchSvg(
  branch: PositionedDetailBranch,
  calc: SystemCalculationResult,
  genEnabledInMsb: boolean,
  feederNo?: number
): string {
  const { node, x, parentBusY } = branch;
  const res = calc.nodesById[node.id];
  if (!res) return '';

  const stroke = getStatusStroke(res.status);
  const badge = getStatusBadgeFill(res.status);
  const isPriority =
    genEnabledInMsb &&
    (node.priorityLoad === true || node.category === 'FIRE_PUMP');

  const breakerY = parentBusY + 46;
  const cableTopY = breakerY + 18;
  const cableBottomY =
    isSubPanelKind(node.kind) ? parentBusY + 205 : parentBusY + 200;
  // Chữ cáp viết dọc theo tuyến (đọc từ dưới lên) bên phải đường cáp
  const upsOnFeeder = isSubPanelKind(node.kind) && !!res.ups?.enabled;
  const cableTextX = upsOnFeeder ? x + 78 : x + 14;
  const cableTextMidY = upsOnFeeder
    ? (cableTopY + cableBottomY - 58) / 2
    : (cableTopY + cableBottomY) / 2;
  const brandShort = res.breakerBrandLabel.split(' ')[0];
  const hasChildren = branch.children.length > 0;
  const childMinX = hasChildren
    ? Math.min(...branch.children.map((c) => c.x)) - 40
    : x - 65;
  const childMaxX = hasChildren
    ? Math.max(...branch.children.map((c) => c.x)) + 40
    : x + 65;

  const out: string[] = [];

  out.push(`
    ${feederNo !== undefined ? `<text x="${x - 7}" y="${parentBusY + 16}" text-anchor="end" font-size="10" font-weight="600" fill="#475569" font-family="${FONT_MONO}">${feederNo}</text>` : ''}
    <line x1="${x}" y1="${parentBusY}" x2="${x}" y2="${breakerY - 18}" stroke="${stroke}" stroke-width="2" />
    ${renderBreakerSvg(x, breakerY, res.selectedBreakerInA, res.selectedBreakerIcuKa, breakerTypeText(res), res.status, brandShort, res.rcd?.idnMa)}
    <line x1="${x}" y1="${cableTopY}" x2="${x}" y2="${cableBottomY}" stroke="${stroke}" stroke-width="${isSubPanelKind(node.kind) ? 2.5 : 1.75}" />
    ${res.isSpare ? '' : on('cable', `<g transform="translate(${cableTextX}, ${cableTextMidY}) rotate(-90)" font-family="${FONT_MONO}">
      <text x="0" y="0" text-anchor="middle" font-size="9.5" fill="${cableTextFill(res, '#334155')}">${esc(res.cableLabel)}</text>
      <text x="0" y="12" text-anchor="middle" font-size="9" fill="${cableTextFill(res, '#64748B')}">PE ${res.peSectionMm2} · L=${node.cable.lengthM}m · Iz=${res.correctedAmpacityA}A</text>
      ${res.raceway.kind !== 'NONE' ? `<text x="0" y="23" text-anchor="middle" font-size="8.5" fill="${res.raceway.status === 'FAIL' ? '#DC2626' : res.raceway.status === 'WARNING' ? '#B45309' : '#0F766E'}">${esc(res.raceway.shortLabel)} (${res.raceway.fillPercent}%)</text>` : ''}
    </g>`)}
  `);
  if (isSubPanelKind(node.kind) && res.ups?.enabled) {
    const upsStroke =
      res.ups.status === 'FAIL'
        ? '#DC2626'
        : res.ups.status === 'WARNING'
          ? '#D97706'
          : '#1D4ED8';
    out.push(`
      <rect x="${x - 68}" y="${cableBottomY - 58}" width="136" height="48" rx="4" fill="#EFF6FF" stroke="${upsStroke}" stroke-width="1.4" />
      <rect x="${x - 60}" y="${cableBottomY - 48}" width="26" height="22" rx="2" fill="#FFFFFF" stroke="#1D4ED8" stroke-width="1.2" />
      <line x1="${x - 60}" y1="${cableBottomY - 26}" x2="${x - 34}" y2="${cableBottomY - 48}" stroke="#1D4ED8" stroke-width="1" />
      <text x="${x - 53}" y="${cableBottomY - 39}" text-anchor="middle" font-size="7.5" font-weight="700" fill="#1D4ED8" font-family="${FONT_MONO}">~</text>
      <text x="${x - 41}" y="${cableBottomY - 29}" text-anchor="middle" font-size="7.5" font-weight="700" fill="#1D4ED8" font-family="${FONT_MONO}">=</text>
      <text x="${x - 28}" y="${cableBottomY - 43}" font-size="9" font-weight="700" fill="#1E3A8A" font-family="${FONT_MONO}">${esc(res.ups.label)}</text>
      <text x="${x - 28}" y="${cableBottomY - 30}" font-size="8.5" fill="#1E293B" font-family="${FONT_MONO}">Tải ${res.ups.loadingPercent}% · ${res.ups.redundancy === 'N_PLUS_1' ? 'N+1' : 'N'}</text>
      <text x="${x - 28}" y="${cableBottomY - 17}" font-size="8" fill="#475569" font-family="${FONT_MONO}">Iin=${res.ups.inputCurrentWithChargeA}A · ${res.ups.batteryBankAh}Ah</text>
    `);
  }

  if (isSubPanelKind(node.kind)) {
    out.push(`
      <rect x="${x - 74}" y="${cableBottomY}" width="148" height="58" rx="4" fill="#FFFFFF" stroke="${isPriority ? '#DC2626' : '#CBD5E1'}" stroke-width="1.3" />
      <text x="${x}" y="${cableBottomY + 16}" text-anchor="middle" font-size="11" font-weight="700" fill="#0F172A" font-family="${FONT_SANS}">${esc(node.code)} · ${esc(node.name.slice(0, 16))}</text>
      ${on("power", `<text x="${x}" y="${cableBottomY + 32}" text-anchor="middle" font-size="10" fill="#334155" font-family="${FONT_MONO}">${res.activePowerKw}kW · ${res.designCurrentA}A · cosφ ${res.cosPhi}</text>`)}
      ${on("ik", `<text x="${x}" y="${cableBottomY + 46}" text-anchor="middle" font-size="9.5" fill="#475569" font-family="${FONT_MONO}">Ik3=${res.ik3MaxKa}kA · ΔU=${res.cumulativeDropPercent}%</text>`)}
      ${L.spd && res.spd ? renderSpdBadgeSvg(x - 74, cableBottomY - 16, res.spd) : ""}
      <line x1="${x}" y1="${cableBottomY + 58}" x2="${x}" y2="${parentBusY + 270}" stroke="#0F172A" stroke-width="2.5" />
      <line x1="${childMinX}" y1="${parentBusY + 270}" x2="${childMaxX}" y2="${parentBusY + 270}" stroke="#0F172A" stroke-width="4" stroke-linecap="round" />
      ${renderPeSvg(childMinX + 10, parentBusY + 270)}
    `);
  } else {
    const isMotor = node.category === 'MOTOR' || node.category === 'FIRE_PUMP';
    const symbol = isMotor
      ? `<circle cx="0" cy="16" r="14" fill="#FFFFFF" stroke="${stroke}" stroke-width="1.8" /><text x="0" y="20" text-anchor="middle" font-size="11" font-weight="700" fill="${stroke}" font-family="${FONT_MONO}">M</text>`
      : `<polygon points="-12,0 12,0 0,22" fill="#FFFFFF" stroke="${stroke}" stroke-width="1.8" />`;

    const phaseLabel =
      node.phase === '3P' ? '3P' : node.phase.replace('1P_', '');
    const truncatedName =
      node.name.length > 21 ? `${node.name.slice(0, 20)}…` : node.name;

    out.push(`
      <g transform="translate(${x}, ${cableBottomY})">
        ${symbol}
        <rect x="-76" y="34" width="152" height="74" rx="4" fill="#FFFFFF" stroke="${res.status === 'FAIL' ? '#FCA5A5' : isPriority ? '#DC2626' : '#CBD5E1'}" stroke-width="1.1" />
        <text x="0" y="49" text-anchor="middle" font-size="10.5" font-weight="700" fill="#0F172A" font-family="${FONT_SANS}">${esc(node.code)} · ${esc(phaseLabel)}${isPriority ? ' ★MPĐ' : ''}</text>
        <text x="0" y="62" text-anchor="middle" font-size="10" fill="#334155" font-family="${FONT_SANS}">${esc(truncatedName)}</text>
        ${on("power", `<text x="0" y="76" text-anchor="middle" font-size="10" font-weight="600" fill="#0F172A" font-family="${FONT_MONO}">${node.ratedPowerKw}kW · ${res.designCurrentA}A</text>`)}
        ${on("ik", `<text x="0" y="89" text-anchor="middle" font-size="9" fill="#475569" font-family="${FONT_MONO}">ΔU=${res.cumulativeDropPercent}% · Ik=${res.ik3MaxKa}kA</text>`)}
        <rect x="-28" y="94" width="56" height="12" rx="2" fill="${badge.bg}" />
        <text x="0" y="103" text-anchor="middle" font-size="8.5" font-weight="700" fill="${badge.text}" font-family="${FONT_SANS}">${esc(badge.label)}</text>
      </g>
    `);
  }

  branch.children.forEach((ch, i) => {
    out.push(renderDetailBranchSvg(ch, calc, genEnabledInMsb, i + 1));
  });

  return out.join('');
}

/**
 * Dựng SVG cho Trang SLD Chi tiết Tủ DB (1 tủ DB 5–10 lộ, 2 tủ DB <6 lộ ghép chung,
 * 1 phần của tủ DB >10 lộ, hoặc các lộ tải trực tiếp MSB).
 */
export function buildDetailSldSvg(
  project: Project,
  calc: SystemCalculationResult,
  sheet: Extract<
    SldPdfSheet,
    { kind: 'DETAIL_DBS' | 'DETAIL_DIRECT_LOADS' }
  >,
  layers: PdfLayers = ALL_LAYERS_ON
): SldRenderedSvg {
  L = layers;
  const leafUnitWidth = 178;
  const blockGap = 96;

  if (sheet.kind === 'DETAIL_DIRECT_LOADS') {
    const { sub, msbUnit, msbCalc, loads, sliceIndex, sliceTotal } = sheet.block;
    const msbBusY = 120;
    const totalLeaves = Math.max(3, loads.length);
    const span = totalLeaves * leafUnitWidth;
    const busLeft = 56;
    const busRight = busLeft + span;
    const canvasWidth = Math.max(1060, busRight + 115);
    const canvasHeight = msbBusY + 360;

    const branches: PositionedDetailBranch[] = [];
    let cursor = busLeft;
    for (const l of loads) {
      const lSpan = Math.max(1, measureSubtreeLeaves(l)) * leafUnitWidth;
      branches.push(layoutDetailBranch(l, cursor, msbBusY, 1, leafUnitWidth));
      cursor += lSpan;
    }

    const parts: string[] = [];
    parts.push(`
      <rect x="${busLeft}" y="28" width="420" height="54" rx="5" fill="#F8FAFC" stroke="#B91C1C" stroke-width="1.4" />
      <text x="${busLeft + 14}" y="49" font-size="11.5" font-weight="700" fill="#B91C1C" font-family="${FONT_SANS}">NGUỒN TỪ: ${esc(sub.code)} · ${esc(msbUnit.rootMsb.code)} (Trang SLD 1)${sliceTotal > 1 ? ` · Phần ${sliceIndex + 1}/${sliceTotal}` : ''}</text>
      <text x="${busLeft + 14}" y="68" font-size="10" fill="#334155" font-family="${FONT_MONO}">Thanh cái ${esc(msbUnit.rootMsb.code)} · ${msbCalc.busbar.material} ${msbCalc.busbar.ratedCurrentA}A · Ik3=${msbCalc.feederResult.ik3MaxKa}kA</text>
      <line x1="${busLeft + 160}" y1="82" x2="${busLeft + 160}" y2="${msbBusY}" stroke="#0F172A" stroke-width="3" />
      <line x1="${busLeft}" y1="${msbBusY}" x2="${busRight}" y2="${msbBusY}" stroke="#0F172A" stroke-width="5" stroke-linecap="round" />
    `);
    parts.push(renderPeSvg(busLeft + 10, msbBusY));
    branches.forEach((b, i) => {
      parts.push(renderDetailBranchSvg(b, calc, msbCalc.generator.enabled, i + 1));
    });

    const svgXml = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${canvasWidth} ${canvasHeight}" width="${canvasWidth}" height="${canvasHeight}" style="background:#FFFFFF">${parts.join('')}</svg>`;
    return { svgXml, width: canvasWidth, height: canvasHeight };
  }

  // DETAIL_DBS
  const blocks = sheet.blocks;
  const isPaired = blocks.length > 1;
  const getTreeDepth = (nodes: DistributionNode[]): number => {
    if (nodes.length === 0) return 0;
    return 1 + Math.max(...nodes.map((n) => getTreeDepth(n.children)));
  };
  const maxTreeDepth = Math.max(
    1,
    ...blocks.map((b) => getTreeDepth(b.visibleChildren))
  );
  const dbBusY = 278;
  const canvasHeight = dbBusY + maxTreeDepth * 270 + 100;

  let cursorX = 50;
  const parts: string[] = [];

  for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
    const blk = blocks[bIdx];
    const { sub, msbUnit, msbCalc, db, visibleChildren, visibleLeaves, sliceIndex, sliceTotal } =
      blk;
    const res = calc.nodesById[db.id];
    const minSlots = isPaired ? Math.max(2, visibleLeaves) : Math.max(3, visibleLeaves);
    // Ngăn SPD của tủ (chỉ vẽ ở phần đầu khi tủ bị chia nhiều trang)
    const dbSpd = L.spd && sliceIndex === 0 ? res?.spd : undefined;
    const spdSlotW = dbSpd ? leafUnitWidth : 0;
    const treeSpan = minSlots * leafUnitWidth;
    const blockSpan = treeSpan + spdSlotW;

    const positionedBranches: PositionedDetailBranch[] = [];
    let brCursor = cursorX + (treeSpan - visibleLeaves * leafUnitWidth) / 2;
    for (const ch of visibleChildren) {
      const chLeaves = Math.max(1, measureSubtreeLeaves(ch));
      const chSpan = chLeaves * leafUnitWidth;
      positionedBranches.push(
        layoutDetailBranch(ch, brCursor, dbBusY, 1, leafUnitWidth)
      );
      brCursor += chSpan;
    }

    const dbCenterX = cursorX + treeSpan / 2;
    const spdX = cursorX + treeSpan + 30;
    const busLeft =
      positionedBranches.length > 0
        ? Math.min(dbCenterX - 95, positionedBranches[0].x - 50)
        : cursorX + 16;
    const busRight =
      positionedBranches.length > 0
        ? Math.max(
            dbCenterX + 95,
            positionedBranches[positionedBranches.length - 1].x + 50,
            dbSpd ? spdX + 12 : 0
          )
        : dbSpd
          ? spdX + 12
          : cursorX + blockSpan - 16;

    // Nguồn từ MSB (Trang SLD 1) -> CB tổng DB -> Cáp -> Thẻ DB -> Thanh cái DB
    const srcPillY = 24;
    const cbY = 82;
    const dbCardTopY = 178;
    const dbStroke = res ? getStatusStroke(res.status) : '#0F172A';

    parts.push(`
      <rect x="${dbCenterX - 155}" y="${srcPillY}" width="310" height="30" rx="4" fill="#FEF2F2" stroke="#B91C1C" stroke-width="1.2" />
      <text x="${dbCenterX}" y="${srcPillY + 19}" text-anchor="middle" font-size="10" font-weight="700" fill="#B91C1C" font-family="${FONT_SANS}">NGUỒN TỪ: ${esc(sub.code)} · ${esc(msbUnit.rootMsb.code)} (Trang SLD 1)</text>
      <line x1="${dbCenterX}" y1="${srcPillY + 30}" x2="${dbCenterX}" y2="${cbY - 18}" stroke="${dbStroke}" stroke-width="2.5" />
    `);

    if (res) {
      parts.push(
        renderBreakerSvg(
          dbCenterX,
          cbY,
          res.selectedBreakerInA,
          res.selectedBreakerIcuKa,
          breakerTypeText(res),
          res.status,
          `${res.breakerBrandLabel} · ${res.equipmentSeries}`
        )
      );
      parts.push(`
        <line x1="${dbCenterX}" y1="${cbY + 18}" x2="${dbCenterX}" y2="${dbCardTopY}" stroke="${dbStroke}" stroke-width="2.5" />
        ${on('cable', `<g transform="translate(${dbCenterX + 12}, ${cbY + 32})">
          <rect x="-4" y="-10" width="188" height="36" rx="2" fill="#FFFFFF" fill-opacity="0.92" />
          <text x="0" y="0" font-size="9.5" fill="${cableTextFill(res, '#334155')}" font-family="${FONT_MONO}">${esc(res.cableLabel)}</text>
          <text x="0" y="12" font-size="9" fill="${cableTextFill(res, '#64748B')}" font-family="${FONT_MONO}">L=${db.cable.lengthM}m · Iz=${res.correctedAmpacityA}A</text>
          <text x="0" y="23" font-size="8.8" fill="#0F766E" font-family="${FONT_MONO}">${esc(res.raceway.shortLabel)}${res.raceway.kind !== 'NONE' ? ` (${res.raceway.fillPercent}%)` : ''}</text>
        </g>`)}
      `);
    }

    // Thẻ Tủ DB
    const dbBoxW = Math.min(340, Math.max(220, treeSpan - 36));
    parts.push(`
      <rect x="${dbCenterX - dbBoxW / 2}" y="${dbCardTopY}" width="${dbBoxW}" height="62" rx="5" fill="#FFFFFF" stroke="${dbStroke}" stroke-width="1.6" />
      <text x="${dbCenterX}" y="${dbCardTopY + 18}" text-anchor="middle" font-size="11.5" font-weight="700" fill="#0F172A" font-family="${FONT_SANS}">${esc(db.code)} · ${esc(db.name.slice(0, 26))}${sliceTotal > 1 ? ` (${sliceIndex + 1}/${sliceTotal})` : ''}</text>
      ${
        res
          ? `${on("power", `<text x="${dbCenterX}" y="${dbCardTopY + 36}" text-anchor="middle" font-size="10" font-weight="600" fill="#334155" font-family="${FONT_MONO}">P=${res.activePowerKw}kW · Ib=${res.designCurrentA}A · cosφ ${res.cosPhi}</text>`)}
             <text x="${dbCenterX}" y="${dbCardTopY + 51}" text-anchor="middle" font-size="9.5" fill="#475569" font-family="${FONT_MONO}">${L.ik ? `Ik3=${res.ik3MaxKa}kA · ΔU=${res.cumulativeDropPercent}% · ` : ""}${blk.visibleLeaves}/${blk.totalDbLeaves} lộ</text>`
          : ''
      }
      <line x1="${dbCenterX}" y1="${dbCardTopY + 62}" x2="${dbCenterX}" y2="${dbBusY}" stroke="#0F172A" stroke-width="3" />
      <line x1="${busLeft}" y1="${dbBusY}" x2="${busRight}" y2="${dbBusY}" stroke="#0F172A" stroke-width="5" stroke-linecap="round" />
    `);

    if (res?.ups?.enabled) {
      parts.push(`
        <rect x="${dbCenterX - dbBoxW / 2 - 142}" y="${dbCardTopY + 8}" width="132" height="46" rx="4" fill="#EFF6FF" stroke="#1D4ED8" stroke-width="1.2" />
        <text x="${dbCenterX - dbBoxW / 2 - 76}" y="${dbCardTopY + 26}" text-anchor="middle" font-size="9" font-weight="700" fill="#1E3A8A" font-family="${FONT_MONO}">${esc(res.ups.label)}</text>
        <text x="${dbCenterX - dbBoxW / 2 - 76}" y="${dbCardTopY + 41}" text-anchor="middle" font-size="8.5" fill="#1E293B" font-family="${FONT_MONO}">Tải ${res.ups.loadingPercent}% · ${res.ups.batteryBankAh}Ah</text>
      `);
    }

    parts.push(renderPeSvg(busLeft + 10, dbBusY));
    // Số lộ tiếp nối khi tủ chia nhiều trang
    positionedBranches.forEach((br) => {
      parts.push(
        renderDetailBranchSvg(br, calc, msbCalc.generator.enabled, db.children.indexOf(br.node) + 1)
      );
    });
    if (dbSpd) {
      parts.push(renderSpdFeederSvg(spdX, dbBusY, dbSpd));
    }

    if (bIdx < blocks.length - 1) {
      const divX = cursorX + blockSpan + blockGap / 2;
      parts.push(`
        <line x1="${divX}" y1="24" x2="${divX}" y2="${canvasHeight - 30}" stroke="#CBD5E1" stroke-width="1.5" stroke-dasharray="6 5" />
      `);
    }

    cursorX += blockSpan + (bIdx < blocks.length - 1 ? blockGap : 0);
  }

  const canvasWidth = Math.max(1080, cursorX + 95);

  const svgXml = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${canvasWidth} ${canvasHeight}" width="${canvasWidth}" height="${canvasHeight}" style="background:#FFFFFF">${parts.join('')}</svg>`;
  return { svgXml, width: canvasWidth, height: canvasHeight };
}
