import {
  DistributionNode,
  MsbCalculationResult,
  MsbUnit,
  Project,
  SubstationCalculationResult,
  SubstationUnit,
  SystemCalculationResult,
} from '../types/electrical';
import { ensureProjectSubstations } from './treeHelpers';

export interface PositionedBranch {
  node: DistributionNode;
  x: number;
  parentBusY: number;
  busY: number;
  children: PositionedBranch[];
}

export interface MsbLayout {
  msbUnit: MsbUnit;
  msbCalc: MsbCalculationResult;
  subId: string;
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
  topBranches: PositionedBranch[];
}

export interface SubstationLayout {
  sub: SubstationUnit;
  subCalc: SubstationCalculationResult;
  xStart: number;
  width: number;
  transformerX: number;
  secBusLeft: number;
  secBusRight: number;
  msbs: MsbLayout[];
}

export interface SldLayoutResult {
  canvasWidth: number;
  canvasHeight: number;
  msbBusY: number;
  secBusY: number;
  anyMultiMsb: boolean;
  subLayouts: SubstationLayout[];
}

export function measureSubtreeLeaves(node: DistributionNode): number {
  if (node.children.length === 0) return 1;
  return node.children.reduce((sum, ch) => sum + measureSubtreeLeaves(ch), 0);
}

/** Số cấp bên dưới nút (MSB chỉ có phụ tải → 1; MSB→DB→tải → 2; MSB→MDB→DB→tải → 3) */
export function measureSubtreeDepth(node: DistributionNode): number {
  if (node.children.length === 0) return 0;
  return 1 + Math.max(...node.children.map(measureSubtreeDepth));
}

export function computeSldLayout(
  project: Project,
  calc: SystemCalculationResult,
  activeFilterId = 'ALL'
): SldLayoutResult {
  const substations = ensureProjectSubstations(project);
  const leafUnitWidth = 176;
  const msbGap = 96;
  const subGap = project.busCouplerEnabled ? 170 : 120;

  const visiblePairs = substations
    .map((sub, idx) => ({ sub, subCalc: calc.substations[idx] }))
    .filter(
      (item) =>
        item.subCalc &&
        (activeFilterId === 'ALL' || item.sub.id === activeFilterId)
    );

  const anyMultiMsb = visiblePairs.some((p) => p.sub.msbs.length > 1);
  const anyGen = visiblePairs.some((p) =>
    p.subCalc.msbs.some((m) => m.generator.enabled)
  );

  // Chiều cao thanh cái MSB thống nhất giữa các trạm để kẻ Thanh cái liên lạc (Bus Coupler) thẳng hàng
  const msbBusY = anyMultiMsb
    ? anyGen
      ? 585
      : 405
    : anyGen
      ? 500
      : 390;
  const secBusY = 230;
  /** Khoảng cách dọc giữa 2 cấp thanh cái (MSB → MDB → DB → phụ tải) */
  const LEVEL_STEP_Y = 270; // +20 so với trước: chữ cáp tủ nhánh không bị ô tủ che

  const assignPositions = (
    node: DistributionNode,
    startX: number,
    parentBusY: number,
    depth: number
  ): PositionedBranch => {
    const leaves = measureSubtreeLeaves(node);
    const span = leaves * leafUnitWidth;
    const centerX = startX + span / 2;

    const positionedChildren: PositionedBranch[] = [];
    let cursorX = startX;
    const nextBusY = parentBusY + LEVEL_STEP_Y;

    for (const ch of node.children) {
      const chLeaves = measureSubtreeLeaves(ch);
      const chSpan = chLeaves * leafUnitWidth;
      positionedChildren.push(assignPositions(ch, cursorX, nextBusY, depth + 1));
      cursorX += chSpan;
    }

    return {
      node,
      x: centerX,
      parentBusY,
      busY: nextBusY,
      children: positionedChildren,
    };
  };

  const subLayouts: SubstationLayout[] = [];
  let globalCursorX = 50;
  let maxTreeDepth = 1;

  for (const { sub, subCalc } of visiblePairs) {
    const subStartX = globalCursorX;
    const isSingleMsbSub = sub.msbs.length === 1;
    let msbCursorX = subStartX;
    const msbLayouts: MsbLayout[] = [];

    for (let mIdx = 0; mIdx < sub.msbs.length; mIdx++) {
      const msbUnit = sub.msbs[mIdx];
      const msbCalc = subCalc.msbs[mIdx];
      const rootMsb = msbUnit.rootMsb;

      maxTreeDepth = Math.max(maxTreeDepth, measureSubtreeDepth(rootMsb));

      const totalLeaves = Math.max(
        msbCalc.generator.enabled ? 3 : 2,
        measureSubtreeLeaves(rootMsb)
      );
      const msbChildrenSpan = totalLeaves * leafUnitWidth;
      const capWidth = msbCalc.capacitor.enabled ? 190 : 0;

      const genEnabled = msbCalc.generator.enabled;
      const genCount = genEnabled ? msbCalc.generator.unitCount : 0;
      const genSpacing = isSingleMsbSub ? 148 : 134;
      const syncSpan = genCount >= 2 ? (genCount - 1) * genSpacing : 0;

      const treeStartX = msbCursorX + 20;
      const baseCenter = treeStartX + msbChildrenSpan * 0.45;
      const atsX = genEnabled ? Math.max(msbCursorX + 250, baseCenter) : baseCenter;
      const normalInX = genEnabled ? atsX - 165 : baseCenter;
      const syncCenterX =
        genCount >= 2 ? atsX + 185 + syncSpan / 2 : atsX + 195;

      const msbBusLeft = treeStartX + 10;
      const msbBusRight = Math.max(
        treeStartX + msbChildrenSpan + capWidth - 15,
        atsX + 150
      );
      const capacitorX = msbBusRight - 88;
      const blockRightEdge = Math.max(
        msbBusRight + 20,
        // Chừa chỗ nhãn cáp MPĐ bên phải (≈ 200px): sau CB tổ máy (1 tổ) hoặc sau thanh cái tủ hòa (≥ 2 tổ)
        genEnabled ? syncCenterX + syncSpan / 2 + (genCount >= 2 ? 280 : 215) : 0
      );
      const msbWidth = blockRightEdge - msbCursorX;

      const topBranches: PositionedBranch[] = [];
      let branchCursor = treeStartX;
      for (const child of rootMsb.children) {
        const chLeaves = measureSubtreeLeaves(child);
        const chSpan = chLeaves * leafUnitWidth;
        topBranches.push(assignPositions(child, branchCursor, msbBusY, 1));
        branchCursor += chSpan;
      }

      msbLayouts.push({
        msbUnit,
        msbCalc,
        subId: sub.id,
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
        topBranches,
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

  const canvasWidth = Math.max(1140, globalCursorX - subGap + 80);
  // 1 cấp dưới MSB → +420, 2 cấp → +670, 3 cấp (có MDB) → +920
  const canvasHeight = msbBusY + 170 + LEVEL_STEP_Y * maxTreeDepth;

  return {
    canvasWidth,
    canvasHeight,
    msbBusY,
    secBusY,
    anyMultiMsb,
    subLayouts,
  };
}
