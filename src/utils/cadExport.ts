import { isPriorityNode } from '../engine/calculator';
import { breakerTypeText } from './breakerText';
import { rcdSymbolShape } from './rcdSymbol';
import { isSubPanelKind } from './nodeKind';
import {
  Colors,
  DxfWriter,
  LWPolylineFlags,
  MTextAttachmentPoint,
  MTextDrawingDirection,
  Units,
  point2d,
  point3d,
} from '@tarikjabiri/dxf';
import { BREAKER_BRAND_LABELS } from '../data/standards';
import {
  CheckStatus,
  DistributionNode,
  GeneratorConfig,
  MsbCalculationResult,
  MsbUnit,
  Project,
  SubstationCalculationResult,
  SubstationUnit,
  SystemCalculationResult,
} from '../types/electrical';
import { CadTitleBlockTemplate } from '../types/cadTemplate';
import {
  CadTextStampContext,
  loadSavedCadTemplate,
  resolveCadTemplateText,
} from './cadTitleBlockParser';
import { resolveCadFieldValue } from './cadTitleBlockParser';
import { buildTemplateSldDxfString } from './cadSldTemplateExport';
import { measureSubtreeLeaves } from './sldLayout';
import { SldPdfSheet, SldSheetPlan, planSldPdfSheets } from './sldPdfPagination';
import { isRedCableText, PRIORITY_CABLE_ACI } from './priorityStyle';
import { ensureProjectSubstations } from './treeHelpers';

const LAYER_MV = 'SLD-MV-22KV';
const LAYER_BUSBAR = 'SLD-BUSBAR';
const LAYER_EQUIPMENT = 'SLD-EQUIPMENT';
const LAYER_BREAKER = 'SLD-BREAKER';
const LAYER_CABLE = 'SLD-CABLE';
const LAYER_GENERATOR = 'SLD-GENERATOR';
const LAYER_INTERLOCK = 'SLD-INTERLOCK';
const LAYER_TEXT_POWER = 'SLD-TEXT-POWER';
const LAYER_TEXT_SC = 'SLD-TEXT-SC';
const LAYER_FRAME = 'SLD-FRAME';
const LAYER_CUSTOM_TB = 'SLD-TITLEBLOCK';

function statusColor(status: CheckStatus): number {
  if (status === 'FAIL') return Colors.Red;
  if (status === 'WARNING') return Colors.Yellow;
  return Colors.White;
}

function statusBadgeText(status: CheckStatus): string {
  if (status === 'FAIL') return '[LOI / FAIL]';
  if (status === 'WARNING') return '[LUU Y]';
  return '[DAT]';
}

function padSheetNum(n: number): string {
  return String(n).padStart(2, '0');
}

function formatCadSheetRef(sheets: number[] | undefined): string {
  if (!sheets || sheets.length === 0) return 'SLD';
  if (sheets.length === 1) return `SLD-${padSheetNum(sheets[0])}`;
  return `SLD-${padSheetNum(sheets[0])}..${padSheetNum(sheets[sheets.length - 1])}`;
}

function downloadDxfContent(filename: string, content: string) {
  const blob = new Blob([content], { type: 'application/dxf;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

interface PositionedDetailBranch {
  node: DistributionNode;
  x: number;
  parentBusY: number;
  children: PositionedDetailBranch[];
}

function layoutDetailBranch(
  node: DistributionNode,
  startX: number,
  parentBusY: number,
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
      layoutDetailBranch(ch, cursorX, nextBusY, leafUnitWidth)
    );
    cursorX += chSpan;
  }

  return {
    node,
    x: centerX,
    parentBusY,
    children: positionedChildren,
  };
}

interface OverviewStubItem {
  kind: 'DB_REF' | 'DIRECT_LOADS_REF';
  x: number;
  node?: DistributionNode;
  directLoads?: DistributionNode[];
}

interface OverviewMsbGeometry {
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
  stubs: OverviewStubItem[];
}

interface OverviewSubGeometry {
  sub: SubstationUnit;
  subCalc: SubstationCalculationResult;
  xStart: number;
  width: number;
  transformerX: number;
  secBusLeft: number;
  secBusRight: number;
  msbs: OverviewMsbGeometry[];
}

interface ComputedOverviewSheet {
  kind: 'OVERVIEW';
  sheet: Extract<SldPdfSheet, { kind: 'OVERVIEW' }>;
  contentWidth: number;
  contentHeight: number;
  msbBusY: number;
  secBusY: number;
  subLayouts: OverviewSubGeometry[];
}

interface ComputedDetailDbBlock {
  sub: SubstationUnit;
  msbUnit: MsbUnit;
  msbCalc: MsbCalculationResult;
  db: DistributionNode;
  visibleLeaves: number;
  totalDbLeaves: number;
  sliceIndex: number;
  sliceTotal: number;
  cursorX: number;
  blockSpan: number;
  dbCenterX: number;
  busLeft: number;
  busRight: number;
  positionedBranches: PositionedDetailBranch[];
}

interface ComputedDetailDbsSheet {
  kind: 'DETAIL_DBS';
  sheet: Extract<SldPdfSheet, { kind: 'DETAIL_DBS' }>;
  contentWidth: number;
  contentHeight: number;
  dbCardTopY: number;
  dbBusY: number;
  blockGap: number;
  blocks: ComputedDetailDbBlock[];
}

interface ComputedDetailDirectLoadsSheet {
  kind: 'DETAIL_DIRECT_LOADS';
  sheet: Extract<SldPdfSheet, { kind: 'DETAIL_DIRECT_LOADS' }>;
  contentWidth: number;
  contentHeight: number;
  msbBusY: number;
  busLeft: number;
  busRight: number;
  branches: PositionedDetailBranch[];
}

type ComputedCadSheet =
  | ComputedOverviewSheet
  | ComputedDetailDbsSheet
  | ComputedDetailDirectLoadsSheet;

function computeOverviewSheetGeometry(
  project: Project,
  calc: SystemCalculationResult,
  sheet: Extract<SldPdfSheet, { kind: 'OVERVIEW' }>,
  allowBusCoupler: boolean
): ComputedOverviewSheet {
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

  const stubUnitW = 205;
  const msbGap = 96;
  const subGap = allowBusCoupler ? 180 : 120;

  const subLayouts: OverviewSubGeometry[] = [];
  let globalCursorX = 45;

  for (const { sub, subCalc } of subPairs) {
    const subStartX = globalCursorX;
    const isSingleMsbSub = sub.msbs.length === 1;
    let msbCursorX = subStartX;
    const msbLayouts: OverviewMsbGeometry[] = [];

    for (let mIdx = 0; mIdx < sub.msbs.length; mIdx++) {
      const msbUnit = sub.msbs[mIdx];
      const msbCalc = subCalc.msbs[mIdx];
      const dbNodes = msbUnit.rootMsb.children.filter((c) => isSubPanelKind(c.kind));
      const directLoads = msbUnit.rootMsb.children.filter(
        (c) => c.kind === 'LOAD'
      );

      const stubs: OverviewStubItem[] = [];
      const totalStubSlots = Math.max(
        msbCalc.generator.enabled ? 3 : 2,
        dbNodes.length + (directLoads.length > 0 ? 1 : 0)
      );
      const childrenSpan = totalStubSlots * stubUnitW;
      const capWidth = msbCalc.capacitor.enabled ? 195 : 0;

      const genEnabled = msbCalc.generator.enabled;
      const genCount = genEnabled ? msbCalc.generator.unitCount : 0;
      const genSpacing = isSingleMsbSub ? 152 : 138;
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
        msbBusRight + 25,
        // Chừa chỗ nhãn cáp MPĐ bên phải (giống sldLayout)
        genEnabled ? syncCenterX + syncSpan / 2 + (genCount >= 2 ? 280 : 215) : 0
      );
      const msbWidth = blockRightEdge - msbCursorX;

      let stubCursor = treeStartX;
      for (const db of dbNodes) {
        stubs.push({
          kind: 'DB_REF',
          x: stubCursor + stubUnitW / 2,
          node: db,
        });
        stubCursor += stubUnitW;
      }
      if (directLoads.length > 0) {
        stubs.push({
          kind: 'DIRECT_LOADS_REF',
          x: stubCursor + stubUnitW / 2,
          directLoads,
        });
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
        stubs,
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

  return {
    kind: 'OVERVIEW',
    sheet,
    contentWidth: Math.max(1220, globalCursorX - subGap + 65),
    contentHeight: msbBusY + 295,
    msbBusY,
    secBusY,
    subLayouts,
  };
}

function getNodeTreeDepth(nodes: DistributionNode[]): number {
  if (nodes.length === 0) return 0;
  return 1 + Math.max(...nodes.map((n) => getNodeTreeDepth(n.children)));
}

function computeDetailDbsSheetGeometry(
  calc: SystemCalculationResult,
  sheet: Extract<SldPdfSheet, { kind: 'DETAIL_DBS' }>
): ComputedDetailDbsSheet {
  const leafUnitWidth = 186;
  const blockGap = 104;
  const blocks = sheet.blocks;
  const isPaired = blocks.length > 1;
  const anyUps = blocks.some((blk) => !!calc.nodesById[blk.db.id]?.ups?.enabled);

  const dbCardTopY = anyUps ? 222 : 182;
  const dbBusY = dbCardTopY + 100;
  const maxTreeDepth = Math.max(
    1,
    ...blocks.map((b) => getNodeTreeDepth(b.visibleChildren))
  );
  const contentHeight = dbBusY + maxTreeDepth * 270 + 105;

  let cursorX = 50;
  const computedBlocks: ComputedDetailDbBlock[] = [];

  for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
    const blk = blocks[bIdx];
    const minSlots = isPaired
      ? Math.max(2, blk.visibleLeaves)
      : Math.max(3, blk.visibleLeaves);
    const blockSpan = minSlots * leafUnitWidth;

    const positionedBranches: PositionedDetailBranch[] = [];
    let brCursor = cursorX + (blockSpan - blk.visibleLeaves * leafUnitWidth) / 2;
    for (const ch of blk.visibleChildren) {
      const chLeaves = Math.max(1, measureSubtreeLeaves(ch));
      const chSpan = chLeaves * leafUnitWidth;
      positionedBranches.push(
        layoutDetailBranch(ch, brCursor, dbBusY, leafUnitWidth)
      );
      brCursor += chSpan;
    }

    const dbCenterX = cursorX + blockSpan / 2;
    const busLeft =
      positionedBranches.length > 0
        ? Math.min(dbCenterX - 95, positionedBranches[0].x - 50)
        : cursorX + 16;
    const busRight =
      positionedBranches.length > 0
        ? Math.max(
            dbCenterX + 95,
            positionedBranches[positionedBranches.length - 1].x + 50
          )
        : cursorX + blockSpan - 16;

    computedBlocks.push({
      sub: blk.sub,
      msbUnit: blk.msbUnit,
      msbCalc: blk.msbCalc,
      db: blk.db,
      visibleLeaves: blk.visibleLeaves,
      totalDbLeaves: blk.totalDbLeaves,
      sliceIndex: blk.sliceIndex,
      sliceTotal: blk.sliceTotal,
      cursorX,
      blockSpan,
      dbCenterX,
      busLeft,
      busRight,
      positionedBranches,
    });

    cursorX += blockSpan + (bIdx < blocks.length - 1 ? blockGap : 0);
  }

  return {
    kind: 'DETAIL_DBS',
    sheet,
    contentWidth: Math.max(1180, cursorX + 60),
    contentHeight,
    dbCardTopY,
    dbBusY,
    blockGap,
    blocks: computedBlocks,
  };
}

function computeDetailDirectLoadsSheetGeometry(
  sheet: Extract<SldPdfSheet, { kind: 'DETAIL_DIRECT_LOADS' }>
): ComputedDetailDirectLoadsSheet {
  const leafUnitWidth = 186;
  const msbBusY = 126;
  const { loads } = sheet.block;
  const totalLeaves = Math.max(3, loads.length);
  const span = totalLeaves * leafUnitWidth;
  const busLeft = 56;
  const busRight = busLeft + span;

  const branches: PositionedDetailBranch[] = [];
  let cursor = busLeft;
  for (const l of loads) {
    const lSpan = Math.max(1, measureSubtreeLeaves(l)) * leafUnitWidth;
    branches.push(layoutDetailBranch(l, cursor, msbBusY, leafUnitWidth));
    cursor += lSpan;
  }

  return {
    kind: 'DETAIL_DIRECT_LOADS',
    sheet,
    contentWidth: Math.max(1180, busRight + 80),
    contentHeight: msbBusY + 365,
    msbBusY,
    busLeft,
    busRight,
    branches,
  };
}

/**
 * Sinh file bản vẽ CAD chuẩn AutoCAD DXF (AC1021 UTF-8) cho toàn bộ Sơ đồ đơn tuyến (SLD)
 * theo cấu trúc dàn trang bản vẽ kỹ thuật:
 * - SLD-01 (hoặc nhiều tờ tổng quan nếu hệ thống lớn): Nguồn 22kV, MBA, MPĐ, ATS, MSB, Tủ bù & đầu nối tủ DB.
 * - SLD-02..N: Chi tiết từng tủ DB (~10 lộ/bản vẽ, tủ < 6 lộ kề nhau ghép chung 1 bản vẽ), theo đúng thứ tự kéo thả.
 */
export function buildSldDxfString(
  project: Project,
  calc: SystemCalculationResult,
  filterSubstationId = 'ALL',
  cadTemplate?: CadTitleBlockTemplate | null
): string {
  const activeTemplate =
    cadTemplate !== undefined ? cadTemplate : loadSavedCadTemplate();
  const useCustomTemplate = Boolean(
    activeTemplate &&
      activeTemplate.enabled &&
      activeTemplate.primitives.length > 0
  );

  const plan: SldSheetPlan = planSldPdfSheets(
    project,
    calc,
    filterSubstationId
  );
  const dxf = new DxfWriter();

  // Cấu hình đơn vị mm, mã hóa UTF-8 & font Arial để AutoCAD hiển thị chuẩn tiếng Việt
  dxf.setUnits(Units.Millimeters);
  dxf.document.styleStandard.fontFileName = 'arial.ttf';
  dxf.setVariable('$DWGCODEPAGE', { 3: 'UTF-8' });

  // Khai báo linetype nét đứt cho khóa liên động thanh cái / ATS & đường phân cách
  dxf.addLType('DASHED', 'Dashed __ __ __', [12, -6]);

  // Khai báo chuẩn Layer kỹ thuật điện
  dxf.addLayer(LAYER_MV, Colors.Red, 'Continuous');
  dxf.addLayer(LAYER_BUSBAR, Colors.White, 'Continuous');
  dxf.addLayer(LAYER_EQUIPMENT, Colors.White, 'Continuous');
  dxf.addLayer(LAYER_BREAKER, Colors.Blue, 'Continuous');
  dxf.addLayer(LAYER_CABLE, Colors.Green, 'Continuous');
  dxf.addLayer(LAYER_GENERATOR, Colors.Red, 'Continuous');
  dxf.addLayer(LAYER_INTERLOCK, Colors.Red, 'DASHED');
  dxf.addLayer(LAYER_TEXT_POWER, Colors.White, 'Continuous');
  dxf.addLayer(LAYER_TEXT_SC, Colors.Cyan, 'Continuous');
  dxf.addLayer(LAYER_FRAME, Colors.Yellow, 'Continuous');
  dxf.addLayer(LAYER_CUSTOM_TB, Colors.Yellow, 'Continuous');

  const allowBusCoupler =
    filterSubstationId === 'ALL' && Boolean(project.busCouplerEnabled);

  // Map từng Substation -> số thứ tự bản vẽ Tổng quan (SLD-01, ...)
  const overviewSheetBySubId: Record<string, number> = {};
  const substations = ensureProjectSubstations(project);
  for (const s of plan.sheets) {
    if (s.kind === 'OVERVIEW') {
      for (const sIdx of s.substationIndices) {
        const sub = substations[sIdx];
        if (sub) overviewSheetBySubId[sub.id] = s.sheetNumber;
      }
    }
  }

  // Tính hình học từng bản vẽ để sắp xếp ngay hàng trong AutoCAD Modelspace
  const computedSheets: ComputedCadSheet[] = plan.sheets.map((sheet) => {
    if (sheet.kind === 'OVERVIEW') {
      return computeOverviewSheetGeometry(project, calc, sheet, allowBusCoupler);
    }
    if (sheet.kind === 'DETAIL_DBS') {
      return computeDetailDbsSheetGeometry(calc, sheet);
    }
    return computeDetailDirectLoadsSheetGeometry(sheet);
  });

  const MARGIN = 60;
  const TOP_OFFSET = 34;
  const TITLE_H = 150;
  const SHEET_GAP = 140;

  const sheetFrameWidths = computedSheets.map((cs) =>
    Math.max(1500, Math.ceil(cs.contentWidth + MARGIN * 2))
  );
  const maxContentH = computedSheets.reduce(
    (m, cs) => Math.max(m, cs.contentHeight),
    720
  );
  const uniformFrameH = Math.max(
    1060,
    Math.ceil(maxContentH + MARGIN + TOP_OFFSET + TITLE_H + 55)
  );

  let currentSheetOriginX = 0;
  let activeSheetOffsetX = MARGIN;
  let activeFrameH = uniformFrameH;
  let maxFrameHSeen = uniformFrameH;

  // Chuyển hệ tọa độ bản vẽ cục bộ (Y hướng xuống) -> AutoCAD Modelspace (Y hướng lên)
  const cx = (svgX: number) =>
    Number((activeSheetOffsetX + svgX).toFixed(2));
  /** Mép trên vùng đặt sơ đồ của tờ đang vẽ (CAD Y hướng lên) */
  let activeContentTopY = uniformFrameH - MARGIN - TOP_OFFSET;
  const cy = (svgY: number) => Number((activeContentTopY - svgY).toFixed(2));
  const p3 = (svgX: number, svgY: number) => point3d(cx(svgX), cy(svgY), 0);

  const addLine = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    layerName: string,
    width?: number,
    colorNumber?: number,
    lineType?: string
  ) => {
    if (width && width > 0) {
      dxf.addLWPolyline(
        [
          { point: point2d(cx(x1), cy(y1)) },
          { point: point2d(cx(x2), cy(y2)) },
        ],
        {
          layerName,
          constantWidth: width,
          colorNumber,
          lineType,
        }
      );
      return;
    }
    dxf.addLine(p3(x1, y1), p3(x2, y2), {
      layerName,
      colorNumber,
      lineType,
    });
  };

  const addPolyline = (
    pts: [number, number][],
    layerName: string,
    width = 1.6,
    closed = false,
    colorNumber?: number,
    lineType?: string
  ) => {
    dxf.addLWPolyline(
      pts.map(([px, py]) => ({ point: point2d(cx(px), cy(py)) })),
      {
        layerName,
        constantWidth: width,
        flags: closed ? LWPolylineFlags.Closed : LWPolylineFlags.None,
        colorNumber,
        lineType,
      }
    );
  };

  const addRect = (
    x1: number,
    yTop: number,
    x2: number,
    yBottom: number,
    layerName: string,
    fillet = 0,
    colorNumber?: number
  ) => {
    dxf.addRectangle(
      point2d(cx(x1), cy(yTop)),
      point2d(cx(x2), cy(yBottom)),
      {
        layerName,
        fillet: fillet > 0 ? fillet : undefined,
        colorNumber,
      }
    );
  };

  const addLabel = (
    svgX: number,
    svgY: number,
    height: number,
    value: string,
    layerName: string,
    attachment: MTextAttachmentPoint = MTextAttachmentPoint.MiddleLeft,
    maxWidth = 0,
    colorNumber?: number
  ) => {
    dxf.addMText(p3(svgX, svgY), height, value, {
      layerName,
      attachmentPoint: attachment,
      drawingDirection: MTextDrawingDirection.LeftToRight,
      width: maxWidth,
      colorNumber,
    });
  };

  // Ký hiệu CB chuẩn IEC 60617
  const drawBreakerSymbol = (
    x: number,
    y: number,
    inA: number,
    icuKa: number,
    type: string,
    status: CheckStatus,
    modelHint?: string,
    /** Dòng rò IΔn (mA) — có giá trị = RCBO / MCCB-RCD */
    rcdMa?: number
  ) => {
    const col = status === 'PASS' ? undefined : statusColor(status);
    addLine(x, y - 18, x, y - 8, LAYER_BREAKER, 1.5, col);
    if (rcdMa) {
      const shape = rcdSymbolShape(22);
      const seg = (pts: [number, number][], closed = false) => {
        for (let i = closed ? 0 : 1; i < pts.length; i++) {
          const [ax, ay] = pts[(i + pts.length - 1) % pts.length];
          const [bx, by] = pts[i];
          addLine(x + ax, y - 8 + ay, x + bx, y - 8 + by, LAYER_BREAKER, 0, col);
        }
      };
      shape.strokes.forEach((s) => seg(s));
      seg(shape.arrow, true);
      seg(shape.ring, true);
      addLine(x, y + 14, x, y + 18, LAYER_BREAKER, 1.5, col);
    } else {
      addLine(x - 6, y - 10, x, y + 8, LAYER_BREAKER, 1.5, col);
      addLine(x, y + 8, x, y + 18, LAYER_BREAKER, 1.5, col);
      addLine(x - 4, y - 12, x + 4, y - 4, LAYER_BREAKER, 1.2, col);
      addLine(x + 4, y - 12, x - 4, y - 4, LAYER_BREAKER, 1.2, col);
    }

    addLabel(
      x + 12,
      y - 9,
      8.5,
      `${type} ${inA}A`,
      LAYER_BREAKER,
      MTextAttachmentPoint.MiddleLeft,
      0,
      col
    );
    addLabel(
      x + 12,
      y + 3,
      7.5,
      `${icuKa}kA${rcdMa ? ` ${rcdMa}mA` : ''}${modelHint ? ` · ${modelHint}` : ''}`,
      LAYER_TEXT_POWER,
      MTextAttachmentPoint.MiddleLeft
    );
  };

  /** Chữ viết dọc theo tuyến cáp (đọc từ dưới lên), canh giữa tại svgY */
  const addVerticalLabel = (
    svgX: number,
    svgY: number,
    height: number,
    value: string,
    layerName: string,
    colorNumber?: number
  ) => {
    dxf.addMText(p3(svgX, svgY), height, value, {
      layerName,
      attachmentPoint: MTextAttachmentPoint.MiddleCenter,
      drawingDirection: MTextDrawingDirection.LeftToRight,
      rotation: 90,
      colorNumber,
    });
  };

  /** Ký hiệu nối đất PE tại đầu thanh cái tủ */
  const drawPeSymbol = (x: number, busY: number) => {
    addLine(x, busY, x, busY + 12, LAYER_EQUIPMENT, 0, Colors.Green);
    addLine(x - 8, busY + 12, x + 8, busY + 12, LAYER_EQUIPMENT, 0, Colors.Green);
    addLine(x - 5, busY + 16, x + 5, busY + 16, LAYER_EQUIPMENT, 0, Colors.Green);
    addLine(x - 2, busY + 20, x + 2, busY + 20, LAYER_EQUIPMENT, 0, Colors.Green);
    addLabel(x, busY + 29, 7.5, 'PE', LAYER_EQUIPMENT, MTextAttachmentPoint.MiddleCenter, 0, Colors.Green);
  };

  // Vẽ nhánh DB và Phụ tải đệ quy (dùng cho bản vẽ chi tiết)
  const drawBranch = (
    branch: PositionedDetailBranch,
    genEnabledInMsb: boolean,
    feederNo?: number,
    gen?: GeneratorConfig
  ) => {
    const { node, x, parentBusY } = branch;
    const res = calc.nodesById[node.id];
    if (!res) return;

    const statusCol = statusColor(res.status);
    const isPriority =
      genEnabledInMsb &&
      isPriorityNode(node);

    const breakerY = parentBusY + 46;
    const cableTopY = breakerY + 18;
    const cableBottomY =
      isSubPanelKind(node.kind) ? parentBusY + 205 : parentBusY + 200;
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

    // Số thứ tự lộ ra tại thanh cái
    if (feederNo !== undefined) {
      addLabel(
        x - 7,
        parentBusY + 12,
        8.5,
        String(feederNo),
        LAYER_TEXT_POWER,
        MTextAttachmentPoint.MiddleRight
      );
    }

    // Dây từ thanh cái xuống CB
    addLine(x, parentBusY, x, breakerY - 18, LAYER_CABLE, 1.6);

    // Ký hiệu CB
    drawBreakerSymbol(
      x,
      breakerY,
      res.selectedBreakerInA,
      res.selectedBreakerIcuKa,
      breakerTypeText(res),
      res.status,
      brandShort,
      res.rcd?.idnMa
    );

    // Tuyến cáp xuống tủ / tải
    addLine(
      x,
      cableTopY,
      x,
      cableBottomY,
      LAYER_CABLE,
      isSubPanelKind(node.kind) ? 2.2 : 1.5
    );

    // Nhãn cáp viết dọc theo tuyến: loại cáp / PE · L · Iz / ống-thang cáp
    // Lộ thuộc nhánh tải ưu tiên (cấp từ MPĐ): chữ cáp màu đỏ
    const cabColor = isRedCableText(res, gen) ? PRIORITY_CABLE_ACI : undefined;
    if (!res.isSpare) {
      addVerticalLabel(cableTextX - 3, cableTextMidY, 8.0, res.cableLabel, LAYER_CABLE, cabColor);
      addVerticalLabel(
        cableTextX + 9,
        cableTextMidY,
        7.6,
        `PE ${res.peSectionMm2} · L=${node.cable.lengthM}m · Iz=${res.correctedAmpacityA}A`,
        LAYER_CABLE
      );
    }
    if (res.raceway.kind !== 'NONE') {
      addVerticalLabel(
        cableTextX + 20,
        cableTextMidY,
        7.2,
        `${res.raceway.shortLabel} (${res.raceway.fillPercent}%)`,
        LAYER_CABLE,
        res.raceway.status === 'FAIL'
          ? Colors.Red
          : res.raceway.status === 'WARNING'
            ? Colors.Yellow
            : undefined
      );
    }

    // Bộ lưu điện UPS dự phòng (nếu tủ DB nhánh con có trang bị UPS)
    if (isSubPanelKind(node.kind) && res.ups?.enabled) {
      const u = res.ups;
      const uTop = cableBottomY - 58;
      const uBot = cableBottomY - 10;
      addRect(
        x - 68,
        uTop,
        x + 68,
        uBot,
        LAYER_EQUIPMENT,
        4,
        u.status === 'FAIL' ? Colors.Red : Colors.Blue
      );
      addRect(x - 60, uTop + 10, x - 34, uTop + 32, LAYER_EQUIPMENT, 2, Colors.Blue);
      addLine(x - 60, uTop + 32, x - 34, uTop + 10, LAYER_EQUIPMENT, 1.0, Colors.Blue);
      if (u.hasMaintenanceBypass) {
        addPolyline(
          [
            [x, uTop - 4],
            [x + 62, uTop - 4],
            [x + 62, uBot + 4],
            [x, uBot + 4],
          ],
          LAYER_INTERLOCK,
          1.0,
          false,
          Colors.White,
          'DASHED'
        );
      }
      addLabel(
        x - 28,
        uTop + 13,
        8.2,
        u.label,
        LAYER_TEXT_POWER,
        MTextAttachmentPoint.MiddleLeft,
        0,
        Colors.Blue
      );
      addLabel(
        x - 28,
        uTop + 26,
        7.8,
        `Tải ${u.loadingPercent}% | ${u.redundancy === 'N_PLUS_1' ? 'N+1' : 'N'}`,
        LAYER_TEXT_POWER,
        MTextAttachmentPoint.MiddleLeft
      );
      addLabel(
        x - 28,
        uTop + 39,
        7.5,
        `Iin=${u.inputCurrentWithChargeA}A | ${u.batteryBankAh}Ah`,
        LAYER_TEXT_SC,
        MTextAttachmentPoint.MiddleLeft
      );
    }

    if (isSubPanelKind(node.kind)) {
      // Hộp Tủ phân phối DB nhánh con
      addRect(
        x - 74,
        cableBottomY,
        x + 74,
        cableBottomY + 58,
        LAYER_EQUIPMENT,
        4,
        res.status !== 'PASS' ? statusCol : isPriority ? Colors.Red : undefined
      );
      addLabel(
        x,
        cableBottomY + 14,
        9.0,
        `${node.code} - ${node.name.slice(0, 18)}`,
        LAYER_TEXT_POWER,
        MTextAttachmentPoint.MiddleCenter
      );
      addLabel(
        x,
        cableBottomY + 30,
        8.2,
        `${res.activePowerKw}kW | ${res.designCurrentA}A | cosφ ${res.cosPhi}`,
        LAYER_TEXT_POWER,
        MTextAttachmentPoint.MiddleCenter
      );
      addLabel(
        x,
        cableBottomY + 45,
        8.0,
        `Ik3=${res.ik3MaxKa}kA | ΔU=${res.cumulativeDropPercent}%`,
        LAYER_TEXT_SC,
        MTextAttachmentPoint.MiddleCenter
      );

      // Thanh cái nhánh DB con
      addLine(x, cableBottomY + 58, x, parentBusY + 270, LAYER_BUSBAR, 2.2);
      addLine(
        childMinX,
        parentBusY + 270,
        childMaxX,
        parentBusY + 270,
        LAYER_BUSBAR,
        3.8
      );
      drawPeSymbol(childMinX + 10, parentBusY + 270);
    } else {
      // Ký hiệu Động cơ (M) hoặc Phụ tải tam giác
      if (node.category === 'MOTOR' || node.category === 'FIRE_PUMP' || node.category === 'SMOKE_FAN') {
        dxf.addCircle(p3(x, cableBottomY + 16), 14, {
          layerName: LAYER_EQUIPMENT,
          colorNumber: res.status !== 'PASS' ? statusCol : undefined,
        });
        addLabel(
          x,
          cableBottomY + 16,
          10.5,
          'M',
          LAYER_EQUIPMENT,
          MTextAttachmentPoint.MiddleCenter,
          0,
          res.status !== 'PASS' ? statusCol : undefined
        );
      } else {
        addPolyline(
          [
            [x - 12, cableBottomY],
            [x + 12, cableBottomY],
            [x, cableBottomY + 22],
          ],
          LAYER_EQUIPMENT,
          1.6,
          true,
          res.status !== 'PASS' ? statusCol : undefined
        );
      }

      // Thẻ thông số tải
      addRect(
        x - 76,
        cableBottomY + 34,
        x + 76,
        cableBottomY + 108,
        LAYER_EQUIPMENT,
        4,
        res.status !== 'PASS' ? statusCol : isPriority ? Colors.Red : undefined
      );
      const phaseLabel =
        node.phase === '3P' ? '3P' : node.phase.replace('1P_', '');
      addLabel(
        x,
        cableBottomY + 46,
        8.5,
        `${node.code} - ${phaseLabel}${isPriority ? ' *MPD' : ''}`,
        LAYER_TEXT_POWER,
        MTextAttachmentPoint.MiddleCenter
      );
      addLabel(
        x,
        cableBottomY + 60,
        8.2,
        node.name.length > 22 ? `${node.name.slice(0, 21)}...` : node.name,
        LAYER_TEXT_POWER,
        MTextAttachmentPoint.MiddleCenter
      );
      addLabel(
        x,
        cableBottomY + 74,
        8.5,
        `${node.ratedPowerKw}kW | ${res.designCurrentA}A`,
        LAYER_TEXT_POWER,
        MTextAttachmentPoint.MiddleCenter
      );
      addLabel(
        x,
        cableBottomY + 87,
        7.8,
        `ΔU=${res.cumulativeDropPercent}% | Ik=${res.ik3MaxKa}kA`,
        LAYER_TEXT_SC,
        MTextAttachmentPoint.MiddleCenter
      );
      addLabel(
        x,
        cableBottomY + 100,
        7.5,
        statusBadgeText(res.status),
        LAYER_TEXT_POWER,
        MTextAttachmentPoint.MiddleCenter,
        0,
        res.status === 'PASS' ? Colors.Green : statusCol
      );
    }

    branch.children.forEach((child, i) => {
      drawBranch(child, genEnabledInMsb, i + 1, gen);
    });
  };

  // Vẽ nguồn dự phòng (MPĐ + Tủ hòa + ATS) cho từng tủ MSB trên bản vẽ Tổng quan
  const drawMsbGeneratorAndAts = (
    subLayout: OverviewSubGeometry,
    mLayout: OverviewMsbGeometry,
    isSingleMsbSub: boolean,
    msbBusY: number,
    secBusY: number
  ) => {
    const {
      msbUnit,
      msbCalc,
      normalInX,
      atsX,
      syncCenterX,
      genSpacing,
      syncSpan,
    } = mLayout;
    const genCalc = msbCalc.generator;
    const gen = msbUnit.generator;
    const trCalc = subLayout.subCalc.transformer;
    const feeder = msbCalc.feederResult;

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
      ? subLayout.sub.transformer.feederCable.lengthM
      : msbUnit.rootMsb.cable.lengthM;

    /** Nhãn cáp MPĐ 2 dòng: tiết diện + L / Iz / ΔU */
    const addGenCableLabel = (
      x: number,
      y: number,
      label: string,
      lengthM: number,
      res: { correctedAmpacityA: number; segmentDropPercent: number } | undefined
    ) => {
      if (!label) return;
      addLabel(x, y, 8.0, label, LAYER_CABLE, MTextAttachmentPoint.MiddleLeft);
      addLabel(
        x,
        y + 12,
        7.4,
        `L=${lengthM}m${res ? ` | Iz=${res.correctedAmpacityA}A | ΔU=${res.segmentDropPercent}%` : ''}`,
        LAYER_CABLE,
        MTextAttachmentPoint.MiddleLeft
      );
    };

    if (!genCalc.enabled) {
      addLine(normalInX, startY, normalInX, feederCbY - 18, LAYER_CABLE, 2.5);
      addLabel(
        normalInX + 12,
        startY + 20,
        8.2,
        `${feeder.cableLabel} (L=${feederLen}m)`,
        LAYER_CABLE,
        MTextAttachmentPoint.MiddleLeft
      );
      addLabel(
        normalInX + 12,
        startY + 33,
        7.6,
        feeder.raceway.kind !== 'NONE'
          ? `${feeder.raceway.sizeLabel} (${feeder.raceway.fillPercent}%)`
          : feeder.raceway.sizeLabel,
        LAYER_CABLE,
        MTextAttachmentPoint.MiddleLeft
      );
      drawBreakerSymbol(
        normalInX,
        feederCbY,
        feeder.selectedBreakerInA,
        feeder.selectedBreakerIcuKa,
        breakerTypeText(feeder),
        feeder.status,
        `${feeder.breakerBrandLabel} - ${feeder.equipmentSeries}`
      );
      addLine(normalInX, feederCbY + 18, normalInX, msbBusY, LAYER_CABLE, 2.5);
      return;
    }

    // Chế độ 2 nguồn: Lưới + Máy phát -> ATS -> MSB
    addLine(normalInX, startY, normalInX, feederCbY - 18, LAYER_CABLE, 2.2);
    addLabel(
      normalInX - 10,
      startY + 18,
      8.0,
      feeder.cableLabel,
      LAYER_CABLE,
      MTextAttachmentPoint.MiddleRight
    );
    addLabel(
      normalInX - 10,
      startY + 30,
      7.4,
      feeder.raceway.shortLabel,
      LAYER_CABLE,
      MTextAttachmentPoint.MiddleRight
    );
    drawBreakerSymbol(
      normalInX,
      feederCbY,
      feeder.selectedBreakerInA,
      feeder.selectedBreakerIcuKa,
      breakerTypeText(feeder),
      feeder.status
    );
    addPolyline(
      [
        [normalInX, feederCbY + 18],
        [normalInX, elbowY],
        [atsX - 65, elbowY],
        [atsX - 65, atsTopY],
      ],
      LAYER_CABLE,
      2.2
    );

    if (!genCalc.requiresSyncPanel) {
      addRect(
        syncCenterX - 108,
        genCardY - 28,
        syncCenterX + 108,
        genCardY + 68,
        LAYER_GENERATOR,
        6
      );
      dxf.addCircle(p3(syncCenterX - 60, genCardY + 20), 21, {
        layerName: LAYER_GENERATOR,
      });
      addLabel(
        syncCenterX - 60,
        genCardY + 15,
        11,
        'G1',
        LAYER_GENERATOR,
        MTextAttachmentPoint.MiddleCenter
      );
      addLabel(
        syncCenterX - 60,
        genCardY + 29,
        8.2,
        '3~',
        LAYER_GENERATOR,
        MTextAttachmentPoint.MiddleCenter
      );
      addLabel(
        syncCenterX - 30,
        genCardY - 8,
        9.5,
        `MPĐ ${genCalc.unitKva} kVA`,
        LAYER_TEXT_POWER,
        MTextAttachmentPoint.MiddleLeft
      );
      addLabel(
        syncCenterX - 30,
        genCardY + 8,
        8.2,
        `400V | cosφ ${gen.powerFactor}`,
        LAYER_TEXT_POWER,
        MTextAttachmentPoint.MiddleLeft
      );
      addLabel(
        syncCenterX - 30,
        genCardY + 23,
        8.2,
        `Tải ${genCalc.loadingPercent}% | In=${genCalc.ratedCurrentPerUnitA}A`,
        LAYER_TEXT_POWER,
        MTextAttachmentPoint.MiddleLeft,
        0,
        genCalc.loadingPercent > 100 ? Colors.Red : undefined
      );
      addLabel(
        syncCenterX - 30,
        genCardY + 38,
        8.0,
        `Ik3=${genCalc.ik3TotalKa}kA | X"d=${gen.xdPrimePercent}%`,
        LAYER_TEXT_SC,
        MTextAttachmentPoint.MiddleLeft
      );
      addLabel(
        syncCenterX - 30,
        genCardY + 52,
        7.8,
        gen.operationMode === 'ALL_LOADS'
          ? 'Cấp 100% tải'
          : `Ưu tiên (${genCalc.requiredKva}kVA)`,
        LAYER_GENERATOR,
        MTextAttachmentPoint.MiddleLeft
      );

      addLine(
        syncCenterX,
        genCardY + 68,
        syncCenterX,
        genCardY + 86,
        LAYER_GENERATOR,
        2.2
      );
      drawBreakerSymbol(
        syncCenterX,
        genCardY + 104,
        genCalc.unitBreakerInA,
        genCalc.unitBreakerIcuKa,
        genCalc.unitBreakerType,
        genCalc.status
      );
      addGenCableLabel(
        syncCenterX + 12,
        genCardY + 122,
        genCalc.unitCableLabel,
        genCalc.unitCableLengthM,
        genCalc.unitCable
      );
      addPolyline(
        [
          [syncCenterX, genCardY + 122],
          [syncCenterX, atsTopY - 22],
          [atsX + 65, atsTopY - 22],
          [atsX + 65, atsTopY],
        ],
        LAYER_GENERATOR,
        2.2
      );
    } else {
      for (let idx = 0; idx < genCalc.unitCount; idx++) {
        const gx = syncCenterX - syncSpan / 2 + idx * genSpacing;
        addRect(
          gx - 60,
          genMultiCardY - 28,
          gx + 60,
          genMultiCardY + 42,
          LAYER_GENERATOR,
          5
        );
        dxf.addCircle(p3(gx - 34, genMultiCardY + 6), 15, {
          layerName: LAYER_GENERATOR,
        });
        addLabel(
          gx - 34,
          genMultiCardY + 6,
          9.0,
          `G${idx + 1}`,
          LAYER_GENERATOR,
          MTextAttachmentPoint.MiddleCenter
        );
        addLabel(
          gx - 11,
          genMultiCardY - 8,
          8.5,
          `${genCalc.unitKva} kVA`,
          LAYER_TEXT_POWER,
          MTextAttachmentPoint.MiddleLeft
        );
        addLabel(
          gx - 11,
          genMultiCardY + 7,
          7.8,
          `In=${genCalc.ratedCurrentPerUnitA}A`,
          LAYER_TEXT_POWER,
          MTextAttachmentPoint.MiddleLeft
        );
        addLabel(
          gx - 11,
          genMultiCardY + 21,
          7.8,
          `Ik=${genCalc.ik3PerUnitKa}kA`,
          LAYER_TEXT_SC,
          MTextAttachmentPoint.MiddleLeft
        );

        addLine(
          gx,
          genMultiCardY + 42,
          gx,
          genMultiCbY - 18,
          LAYER_GENERATOR,
          1.8
        );
        drawBreakerSymbol(
          gx,
          genMultiCbY,
          genCalc.unitBreakerInA,
          genCalc.unitBreakerIcuKa,
          genCalc.unitBreakerType,
          genCalc.status
        );
        addLine(gx, genMultiCbY + 18, gx, genSyncBusY, LAYER_GENERATOR, 1.8);
      }

      addLine(
        syncCenterX - syncSpan / 2 - 48,
        genSyncBusY,
        syncCenterX + syncSpan / 2 + 48,
        genSyncBusY,
        LAYER_GENERATOR,
        4.2
      );
      addRect(
        syncCenterX - 130,
        genSyncBusY + 5,
        syncCenterX + 130,
        genSyncBusY + 25,
        LAYER_GENERATOR,
        3
      );
      addLabel(
        syncCenterX,
        genSyncBusY + 15,
        8.0,
        `TỦ HÒA ${genCalc.syncPanelCode} | ${genCalc.unitCount}x${genCalc.unitKva}=${genCalc.totalGenKva}kVA`,
        LAYER_GENERATOR,
        MTextAttachmentPoint.MiddleCenter
      );

      addGenCableLabel(
        syncCenterX + Math.max(syncSpan / 2 + 56, 142),
        genSyncBusY + 1,
        `Cáp mỗi tổ: ${genCalc.unitCableLabel}`,
        genCalc.unitCableLengthM,
        genCalc.unitCable
      );
      drawBreakerSymbol(
        syncCenterX,
        genSyncCbY,
        genCalc.syncBreakerInA,
        genCalc.syncBreakerIcuKa,
        genCalc.syncBreakerType,
        genCalc.status
      );
      addGenCableLabel(
        syncCenterX + 12,
        genSyncCbY + 18,
        genCalc.syncCableLabel,
        genCalc.syncCableLengthM,
        genCalc.syncCable
      );
      addPolyline(
        [
          [syncCenterX, genSyncCbY + 18],
          [syncCenterX, atsTopY - 14],
          [atsX + 65, atsTopY - 14],
          [atsX + 65, atsTopY],
        ],
        LAYER_GENERATOR,
        2.2
      );
    }

    // Hộp ATS
    addRect(atsX - 108, atsTopY, atsX + 108, atsTopY + 54, LAYER_EQUIPMENT, 5);
    addLabel(
      atsX,
      atsTopY + 14,
      9.2,
      genCalc.atsLabel,
      LAYER_TEXT_POWER,
      MTextAttachmentPoint.MiddleCenter
    );
    addLabel(
      atsX,
      atsTopY + 30,
      8.0,
      `LƯỚI <-> MÁY PHÁT (${msbUnit.rootMsb.code})`,
      LAYER_GENERATOR,
      MTextAttachmentPoint.MiddleCenter
    );
    addLabel(
      atsX,
      atsTopY + 44,
      7.6,
      `Ik3 MBA=${trCalc.ik3SecondaryKa}kA | MPĐ=${genCalc.ik3TotalKa}kA`,
      LAYER_TEXT_SC,
      MTextAttachmentPoint.MiddleCenter
    );

    addLine(atsX, atsTopY + 54, atsX, msbBusY, LAYER_BUSBAR, 3.0);
  };

  // Vẽ khung viền & khung tên kỹ thuật cho từng bản vẽ SLD-01, SLD-02, ...
  const exportDate = new Date().toLocaleDateString('vi-VN');
  const brandKey = project.settings.breakerBrand || 'SCHNEIDER';
  const brandLabel = BREAKER_BRAND_LABELS[brandKey] || brandKey;
  const subSummary =
    calc.totals.substationCount > 1
      ? `${calc.totals.substationCount} Trạm BA (${calc.totals.totalTransformerKva} kVA) - ${calc.totals.msbCount} MSB`
      : `MBA ${project.transformer.kva} kVA (${calc.totals.msbCount} MSB)`;
  const totalSheets = computedSheets.length;

  const stampCustomCadTemplate = (
    tpl: CadTitleBlockTemplate,
    anchorX: number,
    anchorY: number,
    scale: number,
    stampCtx: CadTextStampContext
  ) => stampCadTemplateInto(dxf, tpl, anchorX, anchorY, scale, stampCtx);

  const drawSheetFrameAndTitleBlock = (
    sheet: SldPdfSheet,
    originX: number,
    frameW: number,
    frameH: number
  ) => {
    const sheetCode = `SLD-${padSheetNum(sheet.sheetNumber)}`;
    const totalCode = padSheetNum(totalSheets);
    const stampCtx: CadTextStampContext = {
      projectName: project.name,
      clientName: project.clientName || '—',
      location: project.location || '—',
      engineer: project.engineer || 'TPL Engineering',
      exportDate,
      sheetCode,
      totalCode,
      sheetNumber: sheet.sheetNumber,
      totalSheets,
      sheetTitle: sheet.title,
      totalPowerKw: calc.totals.totalLoadBeforeKw,
      breakerBrand: brandLabel,
      subSummary,
    };

    if (
      useCustomTemplate &&
      activeTemplate &&
      activeTemplate.placementMode === 'FULL_FRAME'
    ) {
      const tplW = Math.max(1, activeTemplate.bounds.width);
      const tplH = Math.max(1, activeTemplate.bounds.height);
      const tplScale = Math.min(frameW / tplW, frameH / tplH);
      const offsetX = originX + (frameW - tplW * tplScale) / 2;
      const offsetY = (frameH - tplH * tplScale) / 2;
      stampCustomCadTemplate(activeTemplate, offsetX, offsetY, tplScale, stampCtx);

      if (activeTemplate.stampSheetBadge) {
        const da = activeTemplate.drawingArea;
        const badgeX = da ? offsetX + da.x * tplScale + MARGIN * 0.5 : originX + MARGIN;
        const badgeY = da ? offsetY + (da.y + da.h) * tplScale - 30 : frameH - 46;
        dxf.addMText(
          point3d(badgeX, badgeY, 0),
          12.0,
          `[${sheetCode}/${totalCode}] ${sheet.title.toUpperCase()}`,
          {
            layerName: LAYER_FRAME,
            attachmentPoint: MTextAttachmentPoint.MiddleLeft,
            drawingDirection: MTextDrawingDirection.LeftToRight,
            width: Math.max(400, frameW - MARGIN * 2),
          }
        );
      }
      return;
    }

    // Viền ngoài & viền trong bản vẽ
    dxf.addRectangle(
      point2d(originX + 15, frameH - 15),
      point2d(originX + frameW - 15, 15),
      { layerName: LAYER_FRAME, constantWidth: 2.0 }
    );
    dxf.addRectangle(
      point2d(originX + 23, frameH - 23),
      point2d(originX + frameW - 23, 23),
      { layerName: LAYER_FRAME, constantWidth: 0.8 }
    );

    // Tiêu đề bản vẽ phía trên góc trái bên trong khung
    if (!useCustomTemplate || activeTemplate?.stampSheetBadge !== false) {
      dxf.addMText(
        point3d(originX + MARGIN, frameH - 46, 0),
        12.5,
        `[${sheetCode}/${totalCode}] ${sheet.title.toUpperCase()}`,
        {
          layerName: LAYER_FRAME,
          attachmentPoint: MTextAttachmentPoint.MiddleLeft,
          drawingDirection: MTextDrawingDirection.LeftToRight,
          width: Math.max(400, frameW - MARGIN * 2),
        }
      );
    }

    // Nếu người dùng nạp mẫu "Chỉ góc khung tên" -> gắn vào góc phải dưới thay cho khung tên mặc định
    if (
      useCustomTemplate &&
      activeTemplate &&
      activeTemplate.placementMode === 'TITLE_BLOCK_ONLY'
    ) {
      const tplW = Math.max(1, activeTemplate.bounds.width);
      const tplH = Math.max(1, activeTemplate.bounds.height);
      const tbScale = Math.min(680 / tplW, 175 / tplH);
      const tbRight = originX + frameW - 23;
      const tbBottom = 23;
      const anchorX = tbRight - tplW * tbScale;
      stampCustomCadTemplate(activeTemplate, anchorX, tbBottom, tbScale, stampCtx);
      return;
    }

    // Khung tên mặc định chuẩn góc phải dưới bản vẽ (CAD Y từ 23 -> 23 + TITLE_H)
    const tbRight = originX + frameW - 23;
    const tbLeft = tbRight - 660;
    const tbBottom = 23;
    const tbTop = tbBottom + TITLE_H;

    dxf.addRectangle(point2d(tbLeft, tbTop), point2d(tbRight, tbBottom), {
      layerName: LAYER_FRAME,
      constantWidth: 1.5,
    });
    dxf.addLine(
      point3d(tbLeft, tbTop - 42, 0),
      point3d(tbRight, tbTop - 42, 0),
      { layerName: LAYER_FRAME }
    );
    dxf.addLine(
      point3d(tbLeft, tbTop - 84, 0),
      point3d(tbRight, tbTop - 84, 0),
      { layerName: LAYER_FRAME }
    );
    dxf.addLine(
      point3d(tbLeft, tbTop - 118, 0),
      point3d(tbRight, tbTop - 118, 0),
      { layerName: LAYER_FRAME }
    );
    dxf.addLine(
      point3d(tbLeft + 380, tbTop - 42, 0),
      point3d(tbLeft + 380, tbBottom, 0),
      { layerName: LAYER_FRAME }
    );
    dxf.addLine(
      point3d(tbLeft + 520, tbTop - 84, 0),
      point3d(tbLeft + 520, tbBottom, 0),
      { layerName: LAYER_FRAME }
    );

    dxf.addMText(
      point3d(tbLeft + 14, tbTop - 21, 0),
      13,
      `CÔNG TY CỔ PHẦN KỸ THUẬT TÂN PHÁT LONG (TPL)  |  LOWVOLTAGECAL`,
      {
        layerName: LAYER_FRAME,
        attachmentPoint: MTextAttachmentPoint.MiddleLeft,
        drawingDirection: MTextDrawingDirection.LeftToRight,
        width: 630,
      }
    );
    dxf.addMText(
      point3d(tbLeft + 14, tbTop - 63, 0),
      10.5,
      `DỰ ÁN: ${project.name}  —  ${sheet.title}`,
      {
        layerName: LAYER_TEXT_POWER,
        attachmentPoint: MTextAttachmentPoint.MiddleLeft,
        drawingDirection: MTextDrawingDirection.LeftToRight,
        width: 355,
      }
    );
    dxf.addMText(
      point3d(tbLeft + 392, tbTop - 63, 0),
      9.5,
      `QUY MÔ: ${subSummary}`,
      {
        layerName: LAYER_TEXT_POWER,
        attachmentPoint: MTextAttachmentPoint.MiddleLeft,
        drawingDirection: MTextDrawingDirection.LeftToRight,
        width: 260,
      }
    );
    dxf.addMText(
      point3d(tbLeft + 14, tbTop - 101, 0),
      9.5,
      `CHỦ ĐẦU TƯ: ${project.clientName || '—'}  |  ĐỊA ĐIỂM: ${project.location || '—'}`,
      {
        layerName: LAYER_TEXT_POWER,
        attachmentPoint: MTextAttachmentPoint.MiddleLeft,
        drawingDirection: MTextDrawingDirection.LeftToRight,
        width: 355,
      }
    );
    dxf.addMText(
      point3d(tbLeft + 392, tbTop - 101, 0),
      9.5,
      `THIẾT KẾ: ${project.engineer || 'TPL Engineering'}`,
      {
        layerName: LAYER_TEXT_POWER,
        attachmentPoint: MTextAttachmentPoint.MiddleLeft,
        drawingDirection: MTextDrawingDirection.LeftToRight,
        width: 120,
      }
    );
    dxf.addMText(
      point3d(tbLeft + 532, tbTop - 101, 0),
      9.5,
      `NGÀY: ${exportDate}`,
      {
        layerName: LAYER_TEXT_POWER,
        attachmentPoint: MTextAttachmentPoint.MiddleLeft,
        drawingDirection: MTextDrawingDirection.LeftToRight,
        width: 120,
      }
    );
    dxf.addMText(
      point3d(tbLeft + 14, tbBottom + 16, 0),
      9.0,
      `TIÊU CHUẨN: TCVN 9206 / IEC 60364 / IEC 60909  |  HÃNG CB: ${brandLabel}`,
      {
        layerName: LAYER_TEXT_SC,
        attachmentPoint: MTextAttachmentPoint.MiddleLeft,
        drawingDirection: MTextDrawingDirection.LeftToRight,
        width: 355,
      }
    );
    dxf.addMText(
      point3d(tbLeft + 392, tbBottom + 16, 0),
      9.0,
      `TỔNG Ptt: ${calc.totals.totalLoadBeforeKw} kW`,
      {
        layerName: LAYER_TEXT_SC,
        attachmentPoint: MTextAttachmentPoint.MiddleLeft,
        drawingDirection: MTextDrawingDirection.LeftToRight,
        width: 120,
      }
    );
    dxf.addMText(
      point3d(tbLeft + 532, tbBottom + 16, 0),
      10.2,
      `BẢN VẼ: ${sheetCode}/${totalCode}`,
      {
        layerName: LAYER_FRAME,
        attachmentPoint: MTextAttachmentPoint.MiddleLeft,
        drawingDirection: MTextDrawingDirection.LeftToRight,
        width: 120,
      }
    );
  };

  // ================= VẼ TỪNG KHUNG BẢN VẼ SLD-01 .. SLD-N =================
  computedSheets.forEach((cs, idx) => {
    let frameW = sheetFrameWidths[idx];
    let frameH = uniformFrameH;

    if (
      useCustomTemplate &&
      activeTemplate &&
      activeTemplate.placementMode === 'FULL_FRAME'
    ) {
      const tplW = Math.max(1, activeTemplate.bounds.width);
      const tplH = Math.max(1, activeTemplate.bounds.height);
      // Vùng vẽ khả dụng của khung (trừ viền & dải khung tên); không có thì dùng cả khung
      const da = activeTemplate.drawingArea ?? { x: 0, y: 0, w: tplW, h: tplH };
      const reqW = Math.ceil(cs.contentWidth + MARGIN * 2);
      const reqH = Math.ceil(cs.contentHeight + MARGIN * 2 + TOP_OFFSET + 40);
      const scale = Math.max(reqW / da.w, reqH / da.h, 1500 / tplW, 1060 / tplH);
      frameW = Math.ceil(tplW * scale);
      frameH = Math.ceil(tplH * scale);
      // Đặt sơ đồ giữa vùng vẽ (gốc khung trùng gốc tờ vì tỷ lệ khung = tỷ lệ tờ)
      const daLeft = currentSheetOriginX + da.x * scale;
      const daTop = (da.y + da.h) * scale;
      activeFrameH = frameH;
      if (frameH > maxFrameHSeen) maxFrameHSeen = frameH;
      activeSheetOffsetX = daLeft + Math.max(MARGIN, Math.round((da.w * scale - cs.contentWidth) / 2));
      activeContentTopY = daTop - MARGIN - TOP_OFFSET;
    } else {
      activeFrameH = frameH;
      if (frameH > maxFrameHSeen) maxFrameHSeen = frameH;
      activeSheetOffsetX =
        currentSheetOriginX +
        Math.max(MARGIN, Math.round((frameW - cs.contentWidth) / 2));
      activeContentTopY = frameH - MARGIN - TOP_OFFSET;
    }

    drawSheetFrameAndTitleBlock(cs.sheet, currentSheetOriginX, frameW, frameH);

    if (cs.kind === 'OVERVIEW') {
      const { subLayouts, msbBusY, secBusY } = cs;
      subLayouts.forEach((subLayout, sIdx) => {
        const { sub, subCalc, transformerX, secBusLeft, secBusRight, msbs } =
          subLayout;
        const isSingleMsbSub = msbs.length === 1;

        // 1. Lưới trung thế 22kV & Tủ RMU/FCO
        addLine(transformerX - 110, 36, transformerX + 110, 36, LAYER_MV, 3.2);
        addLabel(
          transformerX,
          20,
          9.2,
          `${sub.code} - Lưới 22kV (SkQ = ${sub.transformer.gridShortCircuitMva} MVA)`,
          LAYER_MV,
          MTextAttachmentPoint.MiddleCenter
        );
        addLine(transformerX, 36, transformerX, 62, LAYER_MV, 1.8);
        addLine(transformerX - 6, 62, transformerX, 82, LAYER_MV, 1.8);
        addLine(transformerX, 82, transformerX, 102, LAYER_EQUIPMENT, 1.8);
        addLabel(
          transformerX + 14,
          72,
          8.5,
          'RMU 24kV / FCO',
          LAYER_MV,
          MTextAttachmentPoint.MiddleLeft
        );

        // 2. Máy biến áp 22/0.4kV
        const trY = 130;
        addRect(
          transformerX - 122,
          trY - 28,
          transformerX + 122,
          trY + 72,
          LAYER_EQUIPMENT,
          6,
          subCalc.transformer.status !== 'PASS'
            ? statusColor(subCalc.transformer.status)
            : undefined
        );
        dxf.addCircle(p3(transformerX - 66, trY + 12), 17, {
          layerName: LAYER_MV,
        });
        dxf.addCircle(p3(transformerX - 66, trY + 32), 17, {
          layerName: LAYER_EQUIPMENT,
        });
        addLabel(
          transformerX - 66,
          trY + 12,
          8.5,
          'Δ',
          LAYER_MV,
          MTextAttachmentPoint.MiddleCenter
        );
        addLabel(
          transformerX - 66,
          trY + 32,
          8.5,
          'Yn',
          LAYER_EQUIPMENT,
          MTextAttachmentPoint.MiddleCenter
        );

        addLabel(
          transformerX - 38,
          trY - 7,
          9.8,
          `${sub.code} - ${sub.transformer.kva} kVA`,
          LAYER_TEXT_POWER,
          MTextAttachmentPoint.MiddleLeft
        );
        addLabel(
          transformerX - 38,
          trY + 9,
          8.5,
          `22/0.4kV | uk=${sub.transformer.ukPercent}%`,
          LAYER_TEXT_POWER,
          MTextAttachmentPoint.MiddleLeft
        );
        addLabel(
          transformerX - 38,
          trY + 24,
          8.5,
          `Tải ${subCalc.transformer.loadingPercentAfter}% | In=${subCalc.transformer.ratedCurrentA}A`,
          LAYER_TEXT_POWER,
          MTextAttachmentPoint.MiddleLeft,
          0,
          subCalc.transformer.loadingPercentAfter > 100 ? Colors.Red : undefined
        );
        addLabel(
          transformerX - 38,
          trY + 39,
          8.2,
          `Ik3=${subCalc.transformer.ik3SecondaryKa}kA | ipk=${subCalc.transformer.ipkSecondaryKa}kA`,
          LAYER_TEXT_SC,
          MTextAttachmentPoint.MiddleLeft
        );
        addLabel(
          transformerX - 38,
          trY + 54,
          8.0,
          `cos φ sau bù: ${subCalc.transformer.cosPhiAfter} (${sub.msbs.length} MSB)`,
          LAYER_TEXT_POWER,
          MTextAttachmentPoint.MiddleLeft,
          0,
          Colors.Red
        );

        // 3. Thanh cái phân phối 0.4kV đầu cực MBA (nếu trạm có >= 2 MSB)
        if (!isSingleMsbSub) {
          const secBusLoadA = (
            (subCalc.transformer.loadAfterKva * 1000) /
            (Math.sqrt(3) * project.settings.voltageLineV)
          ).toFixed(0);
          addLine(transformerX, 202, transformerX, secBusY, LAYER_BUSBAR, 3.0);
          addLine(secBusLeft, secBusY, secBusRight, secBusY, LAYER_BUSBAR, 4.5);
          addLabel(
            transformerX + 10,
            secBusY - 12,
            8.2,
            `BUS 0.4kV (${sub.code}) | I_tải=${secBusLoadA}A / In=${subCalc.transformer.ratedCurrentA}A`,
            LAYER_BUSBAR,
            MTextAttachmentPoint.MiddleLeft
          );
        }

        // 4. Các tủ MSB thuộc trạm (KHÔNG vẽ tải chi tiết — chỉ vẽ ngăn xuất tuyến + tham chiếu SLD-02..N)
        for (const mLayout of msbs) {
          const {
            msbUnit,
            msbCalc,
            msbBusLeft,
            msbBusRight,
            capacitorX,
            stubs,
          } = mLayout;
          const msbNode = msbUnit.rootMsb;
          const msbRes = msbCalc.feederResult;
          const busbar = msbCalc.busbar;
          const capCalc = msbCalc.capacitor;

          drawMsbGeneratorAndAts(
            subLayout,
            mLayout,
            isSingleMsbSub,
            msbBusY,
            secBusY
          );

          // Thanh cái tổng MSB + Nhãn tủ MSB & Dòng tải Busbar
          addLine(
            msbBusLeft,
            msbBusY,
            msbBusRight,
            msbBusY,
            LAYER_BUSBAR,
            5.2
          );
          const labelBoxRight =
            msbBusLeft +
            Math.max(320, Math.min(410, msbBusRight - msbBusLeft));
          const msbHasUps = !!msbRes.ups?.enabled;
          addRect(
            msbBusLeft,
            msbBusY - (msbHasUps ? 68 : 52),
            labelBoxRight,
            msbBusY - 8,
            LAYER_EQUIPMENT,
            4,
            busbar.status !== 'PASS' ? statusColor(busbar.status) : undefined
          );
          addLabel(
            msbBusLeft + 10,
            msbBusY - (msbHasUps ? 51 : 35),
            8.8,
            `${msbNode.code}: ${msbNode.name.slice(0, 16)} | P=${msbRes.activePowerKw}kW | Ik3=${msbRes.ik3MaxKa}kA`,
            LAYER_TEXT_POWER,
            MTextAttachmentPoint.MiddleLeft
          );
          addLabel(
            msbBusLeft + 10,
            msbBusY - (msbHasUps ? 34 : 18),
            8.2,
            `BUSBAR ${busbar.material} ${busbar.ratedCurrentA}A (${busbar.barSizeMm}) | Tải Ib=${busbar.loadCurrentA}A (${busbar.loadingPercent}%)`,
            LAYER_BUSBAR,
            MTextAttachmentPoint.MiddleLeft,
            0,
            busbar.status === 'FAIL' ? Colors.Red : Colors.Yellow
          );
          if (msbRes.ups?.enabled) {
            addLabel(
              msbBusLeft + 10,
              msbBusY - 17,
              8.0,
              `${msbRes.ups.label} (${msbRes.ups.redundancy === 'N_PLUS_1' ? 'N+1' : 'N'}) | Tải ${msbRes.ups.loadingPercent}% | Iin=${msbRes.ups.inputCurrentWithChargeA}A`,
              LAYER_TEXT_POWER,
              MTextAttachmentPoint.MiddleLeft,
              0,
              Colors.Blue
            );
          }

          // Tủ bù cos phi của MSB
          if (capCalc.enabled) {
            addLine(
              capacitorX,
              msbBusY,
              capacitorX,
              msbBusY + 28,
              LAYER_CABLE,
              1.8
            );
            drawBreakerSymbol(
              capacitorX,
              msbBusY + 46,
              capCalc.breakerInA,
              capCalc.breakerIcuKa,
              'MCCB',
              'PASS'
            );
            addLine(
              capacitorX,
              msbBusY + 64,
              capacitorX,
              msbBusY + 100,
              LAYER_CABLE,
              1.8
            );
            addLine(
              capacitorX - 16,
              msbBusY + 100,
              capacitorX + 16,
              msbBusY + 100,
              LAYER_EQUIPMENT,
              2.2
            );
            addLine(
              capacitorX - 16,
              msbBusY + 108,
              capacitorX + 16,
              msbBusY + 108,
              LAYER_EQUIPMENT,
              2.2
            );

            addRect(
              capacitorX - 72,
              msbBusY + 120,
              capacitorX + 72,
              msbBusY + 182,
              LAYER_EQUIPMENT,
              4
            );
            addLabel(
              capacitorX,
              msbBusY + 135,
              8.8,
              `TỦ BÙ ${msbNode.code}`,
              LAYER_TEXT_POWER,
              MTextAttachmentPoint.MiddleCenter
            );
            addLabel(
              capacitorX,
              msbBusY + 151,
              8.5,
              `${capCalc.recommendedSteps}x${capCalc.stepSizeKvar} = ${capCalc.installedKvar} kVAr`,
              LAYER_CABLE,
              MTextAttachmentPoint.MiddleCenter
            );
            addLabel(
              capacitorX,
              msbBusY + 167,
              8.2,
              `${capCalc.cosPhiBefore} -> ${capCalc.cosPhiAfter}`,
              LAYER_TEXT_SC,
              MTextAttachmentPoint.MiddleCenter
            );
          }

          // Các ngăn xuất tuyến đi tủ DB & tham chiếu bản vẽ chi tiết
          for (const st of stubs) {
            const sx = st.x;
            const cbY = msbBusY + 46;
            const cardTopY = msbBusY + 160;

            if (st.kind === 'DB_REF' && st.node) {
              const db = st.node;
              const res = calc.nodesById[db.id];
              if (!res) continue;
              const leaves = Math.max(1, measureSubtreeLeaves(db));
              const statusCol = statusColor(res.status);
              const refCode = formatCadSheetRef(plan.dbSheetNumbersById[db.id]);
              const isPriority =
                msbCalc.generator.enabled &&
                isPriorityNode(db);

              addLine(sx, msbBusY, sx, cbY - 18, LAYER_CABLE, 1.8);
              drawBreakerSymbol(
                sx,
                cbY,
                res.selectedBreakerInA,
                res.selectedBreakerIcuKa,
                breakerTypeText(res),
                res.status,
                `${res.breakerBrandLabel} - ${res.equipmentSeries}`,
                res.rcd?.idnMa
              );
              addLine(sx, cbY + 18, sx, cardTopY, LAYER_CABLE, 2.2);

              addLabel(
                sx + 8,
                cbY + 34,
                7.8,
                res.cableLabel,
                LAYER_CABLE,
                MTextAttachmentPoint.MiddleLeft,
                0,
                isRedCableText(res, msbUnit.generator) ? PRIORITY_CABLE_ACI : undefined
              );
              addLabel(
                sx + 8,
                cbY + 46,
                7.6,
                `L=${db.cable.lengthM}m | Iz=${res.correctedAmpacityA}A`,
                LAYER_CABLE,
                MTextAttachmentPoint.MiddleLeft
              );
              addLabel(
                sx + 8,
                cbY + 58,
                7.2,
                res.raceway.kind !== 'NONE'
                  ? `${res.raceway.shortLabel} (${res.raceway.fillPercent}%)`
                  : res.raceway.shortLabel,
                LAYER_CABLE,
                MTextAttachmentPoint.MiddleLeft
              );

              addRect(
                sx - 86,
                cardTopY,
                sx + 86,
                cardTopY + 86,
                LAYER_EQUIPMENT,
                4,
                res.status !== 'PASS'
                  ? statusCol
                  : isPriority
                    ? Colors.Red
                    : undefined
              );
              addLabel(
                sx,
                cardTopY + 15,
                9.2,
                `${db.code} - ${db.name.slice(0, 15)}`,
                LAYER_TEXT_POWER,
                MTextAttachmentPoint.MiddleCenter
              );
              addLabel(
                sx,
                cardTopY + 31,
                8.2,
                `${res.activePowerKw}kW | ${res.designCurrentA}A | ${leaves} lộ`,
                LAYER_TEXT_POWER,
                MTextAttachmentPoint.MiddleCenter
              );
              addLabel(
                sx,
                cardTopY + 45,
                7.8,
                `Ik3=${res.ik3MaxKa}kA | ΔU=${res.cumulativeDropPercent}%`,
                LAYER_TEXT_SC,
                MTextAttachmentPoint.MiddleCenter
              );
              addRect(
                sx - 68,
                cardTopY + 55,
                sx + 68,
                cardTopY + 76,
                LAYER_FRAME,
                3,
                Colors.Yellow
              );
              addLabel(
                sx,
                cardTopY + 66,
                8.2,
                `Chi tiết -> ${refCode}`,
                LAYER_FRAME,
                MTextAttachmentPoint.MiddleCenter,
                0,
                Colors.Yellow
              );
            } else if (st.kind === 'DIRECT_LOADS_REF' && st.directLoads) {
              const refCode = formatCadSheetRef(
                plan.directLoadSheetNumbersByMsbId[msbUnit.id]
              );
              const totalDirectKw = st.directLoads.reduce(
                (sum, l) => sum + (calc.nodesById[l.id]?.activePowerKw ?? 0),
                0
              );

              addLine(
                sx,
                msbBusY,
                sx,
                cardTopY,
                LAYER_INTERLOCK,
                1.8,
                Colors.Yellow,
                'DASHED'
              );
              addRect(
                sx - 86,
                cardTopY,
                sx + 86,
                cardTopY + 86,
                LAYER_EQUIPMENT,
                4,
                Colors.Yellow
              );
              addLabel(
                sx,
                cardTopY + 18,
                9.0,
                'TẢI TRỰC TIẾP MSB',
                LAYER_TEXT_POWER,
                MTextAttachmentPoint.MiddleCenter
              );
              addLabel(
                sx,
                cardTopY + 36,
                8.2,
                `${st.directLoads.length} lộ | ${totalDirectKw.toFixed(1)}kW`,
                LAYER_TEXT_POWER,
                MTextAttachmentPoint.MiddleCenter
              );
              addRect(
                sx - 68,
                cardTopY + 55,
                sx + 68,
                cardTopY + 76,
                LAYER_FRAME,
                3,
                Colors.Yellow
              );
              addLabel(
                sx,
                cardTopY + 66,
                8.2,
                `Chi tiết -> ${refCode}`,
                LAYER_FRAME,
                MTextAttachmentPoint.MiddleCenter,
                0,
                Colors.Yellow
              );
            }
          }
        }

        // 5. Khóa liên động liên lạc thanh cái N.O. (Bus Coupler) giữa 2 trạm kề nhau
        if (allowBusCoupler && sIdx < subLayouts.length - 1) {
          const nextSub = subLayouts[sIdx + 1];
          const xLeft = msbs[msbs.length - 1].msbBusRight;
          const xRight = nextSub.msbs[0].msbBusLeft;
          const midX = (xLeft + xRight) / 2;
          const tieInA = Math.max(
            msbs[msbs.length - 1].msbCalc.feederResult.selectedBreakerInA,
            nextSub.msbs[0].msbCalc.feederResult.selectedBreakerInA
          );

          addLine(
            xLeft,
            msbBusY,
            midX - 18,
            msbBusY,
            LAYER_INTERLOCK,
            2.5,
            Colors.Red,
            'DASHED'
          );
          addLine(
            midX + 18,
            msbBusY,
            xRight,
            msbBusY,
            LAYER_INTERLOCK,
            2.5,
            Colors.Red,
            'DASHED'
          );
          addRect(
            midX - 18,
            msbBusY - 14,
            midX + 18,
            msbBusY + 14,
            LAYER_INTERLOCK,
            3,
            Colors.Red
          );
          addLine(
            midX - 10,
            msbBusY,
            midX + 8,
            msbBusY - 8,
            LAYER_INTERLOCK,
            1.8,
            Colors.Red
          );

          addLabel(
            midX,
            msbBusY - 24,
            8.5,
            'ACB LIÊN LẠC (N.O.)',
            LAYER_INTERLOCK,
            MTextAttachmentPoint.MiddleCenter
          );
          addLabel(
            midX,
            msbBusY + 27,
            8.0,
            `${tieInA}A - Khóa liên động`,
            LAYER_TEXT_POWER,
            MTextAttachmentPoint.MiddleCenter
          );
        }
      });
    } else if (cs.kind === 'DETAIL_DBS') {
      const { dbCardTopY, dbBusY, blockGap, blocks, contentHeight } = cs;

      blocks.forEach((blk, bIdx) => {
        const {
          sub,
          msbUnit,
          msbCalc,
          db,
          visibleLeaves,
          totalDbLeaves,
          sliceIndex,
          sliceTotal,
          cursorX,
          blockSpan,
          dbCenterX,
          busLeft,
          busRight,
          positionedBranches,
        } = blk;
        const res = calc.nodesById[db.id];
        const statusCol = res ? statusColor(res.status) : Colors.White;
        const overviewNum = overviewSheetBySubId[sub.id] ?? 1;
        const overviewCode = `SLD-${padSheetNum(overviewNum)}`;

        const srcPillY = 20;
        const cbY = 76;

        // Hộp nguồn từ MSB (Bản vẽ Tổng quan)
        addRect(
          dbCenterX - 165,
          srcPillY,
          dbCenterX + 165,
          srcPillY + 30,
          LAYER_FRAME,
          4,
          Colors.Yellow
        );
        addLabel(
          dbCenterX,
          srcPillY + 15,
          8.6,
          `NGUỒN TỪ: ${sub.code} · ${msbUnit.rootMsb.code} (${overviewCode})`,
          LAYER_FRAME,
          MTextAttachmentPoint.MiddleCenter,
          0,
          Colors.Yellow
        );
        addLine(dbCenterX, srcPillY + 30, dbCenterX, cbY - 18, LAYER_CABLE, 2.2);

        if (res) {
          drawBreakerSymbol(
            dbCenterX,
            cbY,
            res.selectedBreakerInA,
            res.selectedBreakerIcuKa,
            breakerTypeText(res),
            res.status,
            `${res.breakerBrandLabel} - ${res.equipmentSeries}`
          );

          addLine(dbCenterX, cbY + 18, dbCenterX, dbCardTopY, LAYER_CABLE, 2.2);
          addLabel(
            dbCenterX + 10,
            cbY + 34,
            8.0,
            res.cableLabel,
            LAYER_CABLE,
            MTextAttachmentPoint.MiddleLeft,
            0,
            isRedCableText(res, msbUnit.generator) ? PRIORITY_CABLE_ACI : undefined
          );
          addLabel(
            dbCenterX + 10,
            cbY + 46,
            7.8,
            `L=${db.cable.lengthM}m | Iz=${res.correctedAmpacityA}A`,
            LAYER_CABLE,
            MTextAttachmentPoint.MiddleLeft
          );
          addLabel(
            dbCenterX + 10,
            cbY + 58,
            7.4,
            res.raceway.kind !== 'NONE'
              ? `${res.raceway.sizeLabel} (${res.raceway.fillPercent}%)`
              : res.raceway.sizeLabel,
            LAYER_CABLE,
            MTextAttachmentPoint.MiddleLeft
          );

          // Bộ lưu điện UPS trực tiếp trên tuyến nguồn của DB (nếu có)
          if (res.ups?.enabled) {
            const u = res.ups;
            const uTop = dbCardTopY - 56;
            const uBot = dbCardTopY - 8;
            addRect(
              dbCenterX - 72,
              uTop,
              dbCenterX + 72,
              uBot,
              LAYER_EQUIPMENT,
              4,
              u.status === 'FAIL' ? Colors.Red : Colors.Blue
            );
            addRect(
              dbCenterX - 64,
              uTop + 10,
              dbCenterX - 38,
              uTop + 32,
              LAYER_EQUIPMENT,
              2,
              Colors.Blue
            );
            addLine(
              dbCenterX - 64,
              uTop + 32,
              dbCenterX - 38,
              uTop + 10,
              LAYER_EQUIPMENT,
              1.0,
              Colors.Blue
            );
            addLabel(
              dbCenterX - 32,
              uTop + 13,
              8.0,
              u.label,
              LAYER_TEXT_POWER,
              MTextAttachmentPoint.MiddleLeft,
              0,
              Colors.Blue
            );
            addLabel(
              dbCenterX - 32,
              uTop + 26,
              7.6,
              `Tải ${u.loadingPercent}% | ${u.redundancy === 'N_PLUS_1' ? 'N+1' : 'N'}`,
              LAYER_TEXT_POWER,
              MTextAttachmentPoint.MiddleLeft
            );
            addLabel(
              dbCenterX - 32,
              uTop + 38,
              7.4,
              `Iin=${u.inputCurrentWithChargeA}A | ${u.batteryBankAh}Ah`,
              LAYER_TEXT_SC,
              MTextAttachmentPoint.MiddleLeft
            );
          }
        }

        // Thẻ thông số Tủ DB
        const dbBoxW = Math.min(340, Math.max(220, blockSpan - 36));
        addRect(
          dbCenterX - dbBoxW / 2,
          dbCardTopY,
          dbCenterX + dbBoxW / 2,
          dbCardTopY + 62,
          LAYER_EQUIPMENT,
          5,
          res && res.status !== 'PASS' ? statusCol : undefined
        );
        addLabel(
          dbCenterX,
          dbCardTopY + 16,
          9.8,
          `${db.code} - ${db.name.slice(0, 26)}${sliceTotal > 1 ? ` (${sliceIndex + 1}/${sliceTotal})` : ''}`,
          LAYER_TEXT_POWER,
          MTextAttachmentPoint.MiddleCenter
        );
        if (res) {
          addLabel(
            dbCenterX,
            dbCardTopY + 33,
            8.6,
            `P=${res.activePowerKw}kW | Ib=${res.designCurrentA}A | cosφ ${res.cosPhi}`,
            LAYER_TEXT_POWER,
            MTextAttachmentPoint.MiddleCenter
          );
          addLabel(
            dbCenterX,
            dbCardTopY + 49,
            8.2,
            `Ik3=${res.ik3MaxKa}kA | ΔU=${res.cumulativeDropPercent}% | ${visibleLeaves}/${totalDbLeaves} lộ`,
            LAYER_TEXT_SC,
            MTextAttachmentPoint.MiddleCenter
          );
        }

        // Thanh cái tủ DB
        addLine(dbCenterX, dbCardTopY + 62, dbCenterX, dbBusY, LAYER_BUSBAR, 2.8);
        addLine(busLeft, dbBusY, busRight, dbBusY, LAYER_BUSBAR, 4.6);
        drawPeSymbol(busLeft + 10, dbBusY);

        // Toàn bộ các lộ tải & tủ nhánh thuộc DB (trong slice hiện tại)
        for (const br of positionedBranches) {
          drawBranch(br, msbCalc.generator.enabled, db.children.indexOf(br.node) + 1, msbUnit.generator);
        }

        // Đường phân cách nét đứt khi dàn chung 2 tủ DB nhỏ (< 6 lộ) trên cùng 1 bản vẽ
        if (bIdx < blocks.length - 1) {
          const divX = cursorX + blockSpan + blockGap / 2;
          addLine(
            divX,
            20,
            divX,
            contentHeight - 20,
            LAYER_INTERLOCK,
            1.4,
            Colors.Yellow,
            'DASHED'
          );
        }
      });
    } else if (cs.kind === 'DETAIL_DIRECT_LOADS') {
      const { sub, msbUnit, msbCalc, sliceIndex, sliceTotal } = cs.sheet.block;
      const { msbBusY, busLeft, busRight, branches } = cs;
      const overviewNum = overviewSheetBySubId[sub.id] ?? 1;
      const overviewCode = `SLD-${padSheetNum(overviewNum)}`;

      addRect(busLeft, 24, busLeft + 440, 78, LAYER_FRAME, 5, Colors.Yellow);
      addLabel(
        busLeft + 14,
        42,
        9.4,
        `NGUỒN TỪ: ${sub.code} · ${msbUnit.rootMsb.code} (${overviewCode})${sliceTotal > 1 ? ` · Phần ${sliceIndex + 1}/${sliceTotal}` : ''}`,
        LAYER_FRAME,
        MTextAttachmentPoint.MiddleLeft,
        0,
        Colors.Yellow
      );
      addLabel(
        busLeft + 14,
        62,
        8.4,
        `Thanh cái ${msbUnit.rootMsb.code} | ${msbCalc.busbar.material} ${msbCalc.busbar.ratedCurrentA}A | Ik3=${msbCalc.feederResult.ik3MaxKa}kA`,
        LAYER_TEXT_POWER,
        MTextAttachmentPoint.MiddleLeft
      );
      addLine(busLeft + 170, 78, busLeft + 170, msbBusY, LAYER_BUSBAR, 3.0);
      addLine(busLeft, msbBusY, busRight, msbBusY, LAYER_BUSBAR, 4.8);
      drawPeSymbol(busLeft + 10, msbBusY);

      branches.forEach((br, i) => {
        drawBranch(br, msbCalc.generator.enabled, i + 1, msbUnit.generator);
      });
    }

    currentSheetOriginX += frameW + SHEET_GAP;
  });

  const totalModelWidth =
    computedSheets.length > 0 ? currentSheetOriginX - SHEET_GAP : 1500;
  dxf.setVariable('$EXTMIN', { 10: 0, 20: 0, 30: 0 });
  dxf.setVariable('$EXTMAX', {
    10: totalModelWidth,
    20: maxFrameHSeen,
    30: 0,
  });

  return dxf.stringify();
}

export function exportSldToDxf(
  project: Project,
  calc: SystemCalculationResult,
  filterSubstationId = 'ALL',
  cadTemplate?: CadTitleBlockTemplate | null
) {
  // Bố cục theo bản vẽ mẫu SINGLE LINE DIAGRAM (thanh cái ngang, cột lộ ra, bảng thông số)
  const dxfContent = buildTemplateSldDxfString(
    project,
    calc,
    filterSubstationId,
    cadTemplate
  );
  const safeName = (project.name || 'LowVoltageCal')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .toLowerCase();
  downloadDxfContent(`${safeName}-sld.dxf`, dxfContent);
}

/** Đóng khung tên / khung bản vẽ AutoCAD đã nạp vào bản vẽ DXF (tọa độ gốc + tỷ lệ) */
export function stampCadTemplateInto(
  dxf: DxfWriter,
  tpl: CadTitleBlockTemplate,
  anchorX: number,
  anchorY: number,
  scale: number,
  stampCtx: CadTextStampContext
): void {
    const tx = (px: number) => Number((anchorX + px * scale).toFixed(2));
    const ty = (py: number) => Number((anchorY + py * scale).toFixed(2));

    // Ô tự điền đang bật: ẩn chữ cũ trong ô (nếu điền đè) rồi ghi giá trị mới
    const activeFields = (tpl.fields ?? []).filter((fd) => fd.enabled);
    const hiddenIdx = new Set<number>();
    for (const fd of activeFields) for (const i of fd.occupiedBy ?? []) hiddenIdx.add(i);
    for (const fd of activeFields) {
      const value = resolveCadFieldValue(fd.key, stampCtx);
      if (!value) continue;
      dxf.addMText(
        point3d(tx(fd.x), ty(fd.y), 0),
        Math.max(1.8, fd.height * scale),
        value,
        {
          layerName: LAYER_CUSTOM_TB,
          attachmentPoint: MTextAttachmentPoint.MiddleLeft,
          drawingDirection: MTextDrawingDirection.LeftToRight,
          width: fd.maxWidth * scale,
        }
      );
    }

    for (let primIdx = 0; primIdx < tpl.primitives.length; primIdx++) {
      const prim = tpl.primitives[primIdx];
      if (hiddenIdx.has(primIdx)) continue;
      if (prim.kind === 'LINE') {
        dxf.addLine(
          point3d(tx(prim.x1), ty(prim.y1), 0),
          point3d(tx(prim.x2), ty(prim.y2), 0),
          {
            layerName: LAYER_CUSTOM_TB,
            colorNumber: prim.colorIndex,
            lineType: prim.lineType,
          }
        );
      } else if (prim.kind === 'POLYLINE' && prim.points.length >= 2) {
        dxf.addLWPolyline(
          prim.points.map((pt) => ({
            point: point2d(tx(pt.x), ty(pt.y)),
            bulge: pt.bulge,
          })),
          {
            layerName: LAYER_CUSTOM_TB,
            constantWidth: prim.constantWidth
              ? Math.max(0.2, prim.constantWidth * scale)
              : undefined,
            flags: prim.closed
              ? LWPolylineFlags.Closed
              : LWPolylineFlags.None,
            colorNumber: prim.colorIndex,
            lineType: prim.lineType,
          }
        );
      } else if (prim.kind === 'SOLID' && prim.points.length >= 3) {
        dxf.addLWPolyline(
          prim.points.map((pt) => ({ point: point2d(tx(pt.x), ty(pt.y)) })),
          {
            layerName: LAYER_CUSTOM_TB,
            flags: LWPolylineFlags.Closed,
            colorNumber: prim.colorIndex,
          }
        );
      } else if (prim.kind === 'CIRCLE') {
        dxf.addCircle(
          point3d(tx(prim.cx), ty(prim.cy), 0),
          Math.max(0.1, prim.r * scale),
          {
            layerName: LAYER_CUSTOM_TB,
            colorNumber: prim.colorIndex,
          }
        );
      } else if (prim.kind === 'ARC') {
        dxf.addArc(
          point3d(tx(prim.cx), ty(prim.cy), 0),
          Math.max(0.1, prim.r * scale),
          prim.startDeg,
          prim.endDeg,
          {
            layerName: LAYER_CUSTOM_TB,
            colorNumber: prim.colorIndex,
          }
        );
      } else if (prim.kind === 'TEXT') {
        const resolved = resolveCadTemplateText(
          prim.text,
          prim.attribTag,
          stampCtx
        );
        if (!resolved) continue;
        let attachment = MTextAttachmentPoint.BottomLeft;
        if (prim.vAlign === 'TOP') {
          attachment =
            prim.hAlign === 'CENTER'
              ? MTextAttachmentPoint.TopCenter
              : prim.hAlign === 'RIGHT'
                ? MTextAttachmentPoint.TopRight
                : MTextAttachmentPoint.TopLeft;
        } else if (prim.vAlign === 'MIDDLE') {
          attachment =
            prim.hAlign === 'CENTER'
              ? MTextAttachmentPoint.MiddleCenter
              : prim.hAlign === 'RIGHT'
                ? MTextAttachmentPoint.MiddleRight
                : MTextAttachmentPoint.MiddleLeft;
        } else {
          attachment =
            prim.hAlign === 'CENTER'
              ? MTextAttachmentPoint.BottomCenter
              : prim.hAlign === 'RIGHT'
                ? MTextAttachmentPoint.BottomRight
                : MTextAttachmentPoint.BottomLeft;
        }

        dxf.addMText(
          point3d(tx(prim.x), ty(prim.y), 0),
          Math.max(1.8, prim.height * scale),
          resolved,
          {
            layerName: LAYER_CUSTOM_TB,
            attachmentPoint: attachment,
            drawingDirection: MTextDrawingDirection.LeftToRight,
            width: prim.maxWidth ? prim.maxWidth * scale : 0,
            rotation: prim.rotationDeg || 0,
            colorNumber: prim.colorIndex,
          }
        );
      }
    }
  }
