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
  Project,
  SystemCalculationResult,
} from '../types/electrical';
import {
  MsbLayout,
  PositionedBranch,
  SubstationLayout,
  computeSldLayout,
} from './sldLayout';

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

/**
 * Sinh file bản vẽ CAD chuẩn AutoCAD DXF (AC1021 UTF-8) cho toàn bộ Sơ đồ đơn tuyến (SLD).
 * AutoCAD mở trực tiếp đầy đủ Layer, Linetype, font tiếng Việt và cho phép Lưu (Save As) sang .dwg.
 */
export function buildSldDxfString(
  project: Project,
  calc: SystemCalculationResult,
  filterSubstationId = 'ALL'
): string {
  const layout = computeSldLayout(project, calc, filterSubstationId);
  const dxf = new DxfWriter();

  // Cấu hình đơn vị mm, mã hóa UTF-8 & font Arial để AutoCAD hiển thị chuẩn tiếng Việt
  dxf.setUnits(Units.Millimeters);
  dxf.document.styleStandard.fontFileName = 'arial.ttf';
  dxf.setVariable('$DWGCODEPAGE', { 3: 'UTF-8' });

  // Khai báo linetype nét đứt cho khóa liên động thanh cái / ATS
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

  const MARGIN = 60;
  const TITLE_H = 150;
  const sheetW = Math.max(1260, layout.canvasWidth + MARGIN * 2);
  const sheetH = layout.canvasHeight + MARGIN * 2 + TITLE_H + 35;

  // Chuyển hệ tọa độ SVG (Y hướng xuống) -> AutoCAD (Y hướng lên)
  const cx = (svgX: number) => Number((svgX + MARGIN).toFixed(2));
  const cy = (svgY: number) => Number((sheetH - MARGIN - svgY).toFixed(2));
  const p3 = (svgX: number, svgY: number) => point3d(cx(svgX), cy(svgY), 0);

  dxf.setVariable('$EXTMIN', { 10: 0, 20: 0, 30: 0 });
  dxf.setVariable('$EXTMAX', { 10: sheetW, 20: sheetH, 30: 0 });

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
        [{ point: point2d(cx(x1), cy(y1)) }, { point: point2d(cx(x2), cy(y2)) }],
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
    modelHint?: string
  ) => {
    const col = status === 'PASS' ? undefined : statusColor(status);
    addLine(x, y - 18, x, y - 8, LAYER_BREAKER, 1.5, col);
    addLine(x - 6, y - 10, x, y + 8, LAYER_BREAKER, 1.5, col);
    addLine(x, y + 8, x, y + 18, LAYER_BREAKER, 1.5, col);
    addLine(x - 4, y - 12, x + 4, y - 4, LAYER_BREAKER, 1.2, col);
    addLine(x + 4, y - 12, x - 4, y - 4, LAYER_BREAKER, 1.2, col);

    addLabel(
      x + 12,
      y - 5,
      8.5,
      `${type} ${inA}A (${icuKa}kA)`,
      LAYER_BREAKER,
      MTextAttachmentPoint.MiddleLeft,
      0,
      col
    );
    if (modelHint) {
      addLabel(
        x + 12,
        y + 7,
        7.5,
        modelHint,
        LAYER_TEXT_POWER,
        MTextAttachmentPoint.MiddleLeft,
        0,
        Colors.Red
      );
    }
  };

  // Vẽ nhánh DB và Phụ tải đệ quy
  const drawBranch = (branch: PositionedBranch, genEnabledInMsb: boolean) => {
    const { node, x, parentBusY } = branch;
    const res = calc.nodesById[node.id];
    if (!res) return;

    const statusCol = statusColor(res.status);
    const isPriority =
      genEnabledInMsb && (node.priorityLoad === true || node.category === 'FIRE_PUMP');

    const breakerY = parentBusY + 46;
    const cableTopY = breakerY + 18;
    const cableBottomY = node.kind === 'DB' ? parentBusY + 185 : parentBusY + 170;

    const hasChildren = branch.children.length > 0;
    const childMinX = hasChildren
      ? Math.min(...branch.children.map((c) => c.x)) - 40
      : x - 65;
    const childMaxX = hasChildren
      ? Math.max(...branch.children.map((c) => c.x)) + 40
      : x + 65;

    // Dây từ thanh cái xuống CB
    addLine(x, parentBusY, x, breakerY - 18, LAYER_CABLE, 1.6);

    // Ký hiệu CB
    drawBreakerSymbol(
      x,
      breakerY,
      res.selectedBreakerInA,
      res.selectedBreakerIcuKa,
      res.selectedBreakerType,
      res.status,
      `${res.breakerBrandLabel} - ${res.equipmentSeries}`
    );

    // Tuyến cáp xuống tủ / tải
    addLine(
      x,
      cableTopY,
      x,
      cableBottomY,
      LAYER_CABLE,
      node.kind === 'DB' ? 2.2 : 1.5
    );

    // Nhãn cáp, Iz & Ống/Thang cáp
    const cableLabelShift = res.ups?.enabled ? -10 : 0;
    addLabel(
      x + 8,
      cableTopY + 21 + cableLabelShift,
      8.0,
      res.cableLabel,
      LAYER_CABLE,
      MTextAttachmentPoint.MiddleLeft
    );
    addLabel(
      x + 8,
      cableTopY + 33 + cableLabelShift,
      8.0,
      `L=${node.cable.lengthM}m | Iz=${res.correctedAmpacityA}A`,
      LAYER_CABLE,
      MTextAttachmentPoint.MiddleLeft
    );
    addLabel(
      x + 8,
      cableTopY + 45 + cableLabelShift,
      7.4,
      res.raceway.kind !== 'NONE'
        ? `${res.raceway.sizeLabel} (${res.raceway.fillPercent}%)`
        : res.raceway.sizeLabel,
      LAYER_CABLE,
      MTextAttachmentPoint.MiddleLeft
    );

    // Bộ lưu điện UPS dự phòng (nếu tủ DB có trang bị UPS)
    if (node.kind === 'DB' && res.ups?.enabled) {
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
      // Ký hiệu AC/DC | DC/AC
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

    if (node.kind === 'DB') {
      // Hộp Tủ phân phối DB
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

      // Thanh cái nhánh DB
      addLine(x, cableBottomY + 58, x, parentBusY + 250, LAYER_BUSBAR, 2.2);
      addLine(childMinX, parentBusY + 250, childMaxX, parentBusY + 250, LAYER_BUSBAR, 3.8);
    } else {
      // Ký hiệu Động cơ (M) hoặc Phụ tải tam giác
      if (node.category === 'MOTOR' || node.category === 'FIRE_PUMP') {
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
            [x - 10, cableBottomY + 4],
            [x + 10, cableBottomY + 4],
            [x, cableBottomY + 24],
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

    for (const child of branch.children) {
      drawBranch(child, genEnabledInMsb);
    }
  };

  // Vẽ nguồn dự phòng (MPĐ + Tủ hòa + ATS) cho từng tủ MSB
  const drawMsbGeneratorAndAts = (
    subLayout: SubstationLayout,
    mLayout: MsbLayout,
    isSingleMsbSub: boolean
  ) => {
    const { msbUnit, msbCalc, normalInX, atsX, syncCenterX, genSpacing, syncSpan } = mLayout;
    const genCalc = msbCalc.generator;
    const gen = msbUnit.generator;
    const trCalc = subLayout.subCalc.transformer;
    const feeder = msbCalc.feederResult;

    const startY = isSingleMsbSub ? 202 : layout.secBusY;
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
        feeder.selectedBreakerType,
        feeder.status,
        `${feeder.breakerBrandLabel} - ${feeder.equipmentSeries}`
      );
      addLine(normalInX, feederCbY + 18, normalInX, layout.msbBusY, LAYER_CABLE, 2.5);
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
      feeder.selectedBreakerType,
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

        addLine(gx, genMultiCardY + 42, gx, genMultiCbY - 18, LAYER_GENERATOR, 1.8);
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

      drawBreakerSymbol(
        syncCenterX,
        genSyncCbY,
        genCalc.syncBreakerInA,
        genCalc.unitBreakerIcuKa,
        genCalc.syncBreakerInA >= 630 ? 'ACB' : 'MCCB',
        genCalc.status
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

    addLine(atsX, atsTopY + 54, atsX, layout.msbBusY, LAYER_BUSBAR, 3.0);
  };

  // ================= 1. KHUNG TÊN & VIỀN BẢN VẼ KỸ THUẬT =================
  dxf.addRectangle(
    point2d(15, sheetH - 15),
    point2d(sheetW - 15, 15),
    { layerName: LAYER_FRAME, constantWidth: 2.0 }
  );
  dxf.addRectangle(
    point2d(23, sheetH - 23),
    point2d(sheetW - 23, 23),
    { layerName: LAYER_FRAME, constantWidth: 0.8 }
  );

  // Khung tên chuẩn góc phải dưới bản vẽ (CAD Y từ 23 -> 23 + TITLE_H)
  const tbRight = sheetW - 23;
  const tbLeft = tbRight - 660;
  const tbBottom = 23;
  const tbTop = tbBottom + TITLE_H;

  dxf.addRectangle(point2d(tbLeft, tbTop), point2d(tbRight, tbBottom), {
    layerName: LAYER_FRAME,
    constantWidth: 1.5,
  });
  dxf.addLine(point3d(tbLeft, tbTop - 42, 0), point3d(tbRight, tbTop - 42, 0), {
    layerName: LAYER_FRAME,
  });
  dxf.addLine(point3d(tbLeft, tbTop - 84, 0), point3d(tbRight, tbTop - 84, 0), {
    layerName: LAYER_FRAME,
  });
  dxf.addLine(point3d(tbLeft, tbTop - 118, 0), point3d(tbRight, tbTop - 118, 0), {
    layerName: LAYER_FRAME,
  });
  dxf.addLine(point3d(tbLeft + 380, tbTop - 42, 0), point3d(tbLeft + 380, tbBottom, 0), {
    layerName: LAYER_FRAME,
  });
  dxf.addLine(point3d(tbLeft + 520, tbTop - 84, 0), point3d(tbLeft + 520, tbBottom, 0), {
    layerName: LAYER_FRAME,
  });

  const exportDate = new Date().toLocaleDateString('vi-VN');
  const brandKey = project.settings.breakerBrand || 'SCHNEIDER';
  const brandLabel = BREAKER_BRAND_LABELS[brandKey] || brandKey;
  const subSummary =
    calc.totals.substationCount > 1
      ? `${calc.totals.substationCount} Trạm BA (${calc.totals.totalTransformerKva} kVA) - ${calc.totals.msbCount} MSB`
      : `MBA ${project.transformer.kva} kVA (${calc.totals.msbCount} MSB)`;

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
    11,
    `DỰ ÁN: ${project.name}  —  SƠ ĐỒ ĐƠN TUYẾN HỆ THỐNG ĐIỆN HẠ THẾ`,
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
    10.5,
    `BẢN VẼ: SLD-01`,
    {
      layerName: LAYER_FRAME,
      attachmentPoint: MTextAttachmentPoint.MiddleLeft,
      drawingDirection: MTextDrawingDirection.LeftToRight,
      width: 120,
    }
  );

  // ================= 2. VẼ TOÀN BỘ CÁC TRẠM BIẾN ÁP & TỦ MSB =================
  layout.subLayouts.forEach((subLayout, sIdx) => {
    const { sub, subCalc, transformerX, secBusLeft, secBusRight, msbs } = subLayout;
    const isSingleMsbSub = msbs.length === 1;

    // 2.1 Lưới trung thế 22kV & Tủ RMU/FCO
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

    // 2.2 Máy biến áp 22/0.4kV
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
    dxf.addCircle(p3(transformerX - 66, trY + 12), 17, { layerName: LAYER_MV });
    dxf.addCircle(p3(transformerX - 66, trY + 32), 17, { layerName: LAYER_EQUIPMENT });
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

    // 2.3 Thanh cái phân phối 0.4kV đầu cực MBA (nếu trạm có >= 2 MSB)
    if (!isSingleMsbSub) {
      const secBusLoadA = (
        (subCalc.transformer.loadAfterKva * 1000) /
        (Math.sqrt(3) * project.settings.voltageLineV)
      ).toFixed(0);
      addLine(transformerX, 202, transformerX, layout.secBusY, LAYER_BUSBAR, 3.0);
      addLine(secBusLeft, layout.secBusY, secBusRight, layout.secBusY, LAYER_BUSBAR, 4.5);
      addLabel(
        transformerX + 10,
        layout.secBusY - 12,
        8.2,
        `BUS 0.4kV (${sub.code}) | I_tải=${secBusLoadA}A / In=${subCalc.transformer.ratedCurrentA}A`,
        LAYER_BUSBAR,
        MTextAttachmentPoint.MiddleLeft
      );
    }

    // 2.4 Các tủ MSB thuộc trạm
    for (const mLayout of msbs) {
      const { msbUnit, msbCalc, msbBusLeft, msbBusRight, capacitorX, topBranches } = mLayout;
      const msbNode = msbUnit.rootMsb;
      const msbRes = msbCalc.feederResult;
      const busbar = msbCalc.busbar;
      const capCalc = msbCalc.capacitor;

      drawMsbGeneratorAndAts(subLayout, mLayout, isSingleMsbSub);

      // Thanh cái tổng MSB + Nhãn tủ MSB & Dòng tải Busbar
      addLine(msbBusLeft, layout.msbBusY, msbBusRight, layout.msbBusY, LAYER_BUSBAR, 5.2);
      const labelBoxRight = msbBusLeft + Math.max(320, Math.min(410, msbBusRight - msbBusLeft));
      const msbHasUps = !!msbRes.ups?.enabled;
      addRect(
        msbBusLeft,
        layout.msbBusY - (msbHasUps ? 68 : 52),
        labelBoxRight,
        layout.msbBusY - 8,
        LAYER_EQUIPMENT,
        4,
        busbar.status !== 'PASS' ? statusColor(busbar.status) : undefined
      );
      addLabel(
        msbBusLeft + 10,
        layout.msbBusY - (msbHasUps ? 51 : 35),
        8.8,
        `${msbNode.code}: ${msbNode.name.slice(0, 16)} | P=${msbRes.activePowerKw}kW | Ik3=${msbRes.ik3MaxKa}kA`,
        LAYER_TEXT_POWER,
        MTextAttachmentPoint.MiddleLeft
      );
      addLabel(
        msbBusLeft + 10,
        layout.msbBusY - (msbHasUps ? 34 : 18),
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
          layout.msbBusY - 17,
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
        addLine(capacitorX, layout.msbBusY, capacitorX, layout.msbBusY + 28, LAYER_CABLE, 1.8);
        drawBreakerSymbol(
          capacitorX,
          layout.msbBusY + 46,
          capCalc.breakerInA,
          capCalc.breakerIcuKa,
          'MCCB',
          'PASS'
        );
        addLine(
          capacitorX,
          layout.msbBusY + 64,
          capacitorX,
          layout.msbBusY + 100,
          LAYER_CABLE,
          1.8
        );
        addLine(
          capacitorX - 16,
          layout.msbBusY + 100,
          capacitorX + 16,
          layout.msbBusY + 100,
          LAYER_EQUIPMENT,
          2.2
        );
        addLine(
          capacitorX - 16,
          layout.msbBusY + 108,
          capacitorX + 16,
          layout.msbBusY + 108,
          LAYER_EQUIPMENT,
          2.2
        );

        addRect(
          capacitorX - 72,
          layout.msbBusY + 120,
          capacitorX + 72,
          layout.msbBusY + 182,
          LAYER_EQUIPMENT,
          4
        );
        addLabel(
          capacitorX,
          layout.msbBusY + 135,
          8.8,
          `TỦ BÙ ${msbNode.code}`,
          LAYER_TEXT_POWER,
          MTextAttachmentPoint.MiddleCenter
        );
        addLabel(
          capacitorX,
          layout.msbBusY + 151,
          8.5,
          `${capCalc.recommendedSteps}x${capCalc.stepSizeKvar} = ${capCalc.installedKvar} kVAr`,
          LAYER_CABLE,
          MTextAttachmentPoint.MiddleCenter
        );
        addLabel(
          capacitorX,
          layout.msbBusY + 167,
          8.2,
          `${capCalc.cosPhiBefore} -> ${capCalc.cosPhiAfter}`,
          LAYER_TEXT_SC,
          MTextAttachmentPoint.MiddleCenter
        );
      }

      // Các nhánh xuất tuyến
      for (const branch of topBranches) {
        drawBranch(branch, msbCalc.generator.enabled);
      }
    }

    // 2.5 Khóa liên động liên lạc thanh cái N.O. (Bus Coupler) giữa 2 trạm kề nhau
    if (project.busCouplerEnabled && sIdx < layout.subLayouts.length - 1) {
      const nextSub = layout.subLayouts[sIdx + 1];
      const xLeft = msbs[msbs.length - 1].msbBusRight;
      const xRight = nextSub.msbs[0].msbBusLeft;
      const midX = (xLeft + xRight) / 2;
      const by = layout.msbBusY;
      const tieInA = Math.max(
        msbs[msbs.length - 1].msbCalc.feederResult.selectedBreakerInA,
        nextSub.msbs[0].msbCalc.feederResult.selectedBreakerInA
      );

      addLine(xLeft, by, midX - 18, by, LAYER_INTERLOCK, 2.5, Colors.Red, 'DASHED');
      addLine(midX + 18, by, xRight, by, LAYER_INTERLOCK, 2.5, Colors.Red, 'DASHED');
      addRect(midX - 18, by - 14, midX + 18, by + 14, LAYER_INTERLOCK, 3, Colors.Red);
      addLine(midX - 10, by, midX + 8, by - 8, LAYER_INTERLOCK, 1.8, Colors.Red);

      addLabel(
        midX,
        by - 24,
        8.5,
        'ACB LIÊN LẠC (N.O.)',
        LAYER_INTERLOCK,
        MTextAttachmentPoint.MiddleCenter
      );
      addLabel(
        midX,
        by + 27,
        8.0,
        `${tieInA}A - Khóa liên động`,
        LAYER_TEXT_POWER,
        MTextAttachmentPoint.MiddleCenter
      );
    }
  });

  return dxf.stringify();
}

export function exportSldToDxf(
  project: Project,
  calc: SystemCalculationResult,
  filterSubstationId = 'ALL'
) {
  const dxfContent = buildSldDxfString(project, calc, filterSubstationId);
  const safeName = (project.name || 'LowVoltageCal')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .toLowerCase();
  downloadDxfContent(`${safeName}-sld.dxf`, dxfContent);
}
