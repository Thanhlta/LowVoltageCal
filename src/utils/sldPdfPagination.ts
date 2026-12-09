import { isSubPanelKind } from './nodeKind';
import {
  DistributionNode,
  MsbCalculationResult,
  MsbUnit,
  Project,
  SubstationCalculationResult,
  SubstationUnit,
  SystemCalculationResult,
} from '../types/electrical';
import { measureSubtreeLeaves } from './sldLayout';
import { ensureProjectSubstations } from './treeHelpers';

export interface OverviewMsbRef {
  sub: SubstationUnit;
  subCalc: SubstationCalculationResult;
  msbUnit: MsbUnit;
  msbCalc: MsbCalculationResult;
}

export interface DetailDbBlock {
  sub: SubstationUnit;
  msbUnit: MsbUnit;
  msbCalc: MsbCalculationResult;
  db: DistributionNode;
  /** Child nodes shown on this sheet (all children for whole DB, or a subset slice for >10-load DB) */
  visibleChildren: DistributionNode[];
  totalDbLeaves: number;
  visibleLeaves: number;
  sliceIndex: number;
  sliceTotal: number;
}

export interface DetailDirectLoadsBlock {
  sub: SubstationUnit;
  msbUnit: MsbUnit;
  msbCalc: MsbCalculationResult;
  loads: DistributionNode[];
  sliceIndex: number;
  sliceTotal: number;
  totalDirectLoads: number;
}

export type SldPdfSheet =
  | {
      kind: 'OVERVIEW';
      sheetNumber: number; // 1-based among SLD sheets
      title: string;
      subtitle: string;
      substationIndices: number[]; // indices in project substations
    }
  | {
      kind: 'DETAIL_DBS';
      sheetNumber: number;
      title: string;
      subtitle: string;
      totalLoadsOnSheet: number;
      blocks: DetailDbBlock[];
    }
  | {
      kind: 'DETAIL_DIRECT_LOADS';
      sheetNumber: number;
      title: string;
      subtitle: string;
      totalLoadsOnSheet: number;
      block: DetailDirectLoadsBlock;
    };

export interface SldSheetPlan {
  sheets: SldPdfSheet[];
  /** Maps DB node id -> list of 1-based SLD sheet numbers where its detail appears */
  dbSheetNumbersById: Record<string, number[]>;
  /** Maps MSB id -> list of 1-based SLD sheet numbers for its direct loads (if any) */
  directLoadSheetNumbersByMsbId: Record<string, number[]>;
  /** True if at least one MSB has >=2 small (<6 load) DBs separated by larger DBs */
  hasSeparatedSmallDbs: boolean;
}

const MAX_LOADS_PER_SHEET = 10;
const SMALL_DB_MAX_LOADS = 5; // < 6 lộ tải

function estimateOverviewSubstationWidth(
  sub: SubstationUnit,
  subCalc: SubstationCalculationResult
): number {
  let w = 0;
  for (let mIdx = 0; mIdx < sub.msbs.length; mIdx++) {
    const msb = sub.msbs[mIdx];
    const msbCalc = subCalc.msbs[mIdx];
    const dbCount = msb.rootMsb.children.filter((c) => isSubPanelKind(c.kind)).length;
    const hasDirect = msb.rootMsb.children.some((c) => c.kind === 'LOAD');
    const stubCount = Math.max(2, dbCount + (hasDirect ? 1 : 0));
    const treeSpan = stubCount * 184;
    const capW = msbCalc?.capacitor.enabled ? 186 : 0;
    const genEnabled = !!msbCalc?.generator.enabled;
    const genCount = genEnabled ? msbCalc.generator.unitCount : 0;
    const syncExtra = genCount >= 2 ? (genCount - 1) * 140 : 0;
    const msbW = Math.max(
      treeSpan + capW + 40,
      genEnabled ? 540 + syncExtra : 400
    );
    w += msbW + (mIdx < sub.msbs.length - 1 ? 90 : 0);
  }
  return w;
}

function chunkChildrenByMaxLeaves(
  children: DistributionNode[],
  maxLeaves: number
): DistributionNode[][] {
  if (children.length === 0) return [[]];
  const chunks: DistributionNode[][] = [];
  let current: DistributionNode[] = [];
  let curLeaves = 0;

  for (const ch of children) {
    const chLeaves = Math.max(1, measureSubtreeLeaves(ch));
    if (current.length > 0 && curLeaves + chLeaves > maxLeaves) {
      chunks.push(current);
      current = [ch];
      curLeaves = chLeaves;
    } else {
      current.push(ch);
      curLeaves += chLeaves;
    }
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

/**
 * Lập kế hoạch dàn trang Sơ đồ nguyên lý đơn tuyến (SLD) cho xuất PDF A4 Landscape:
 * - Trang 1 (hoặc các trang tổng quan nếu nhiều TBA quá rộng): TBA, Máy phát điện, ATS, MSB, Tủ bù (không hiện chi tiết tải MSB).
 * - Các trang tiếp theo: Chi tiết từng tủ DB của MSB (~10 lộ/trang A4):
 *   + Tủ DB có 5–10 lộ tải -> 1 trang riêng (trừ khi ghép cặp 5+5 hoặc <6+<6 theo thứ tự liền kề).
 *   + Tủ DB có < 6 lộ tải liền kề nhau (tổng <= 10 lộ) -> dàn chung 1 trang A4.
 *   + Tủ DB có > 10 lộ tải -> tự động chia theo từng nhóm <= 10 lộ.
 */
export function planSldPdfSheets(
  project: Project,
  calc: SystemCalculationResult,
  filterSubstationId = 'ALL'
): SldSheetPlan {
  const substations = ensureProjectSubstations(project);
  const activeIndices: number[] = [];
  for (let sIdx = 0; sIdx < substations.length; sIdx++) {
    if (
      (filterSubstationId === 'ALL' || substations[sIdx].id === filterSubstationId) &&
      calc.substations[sIdx]
    ) {
      activeIndices.push(sIdx);
    }
  }
  if (activeIndices.length === 0 && substations.length > 0 && calc.substations[0]) {
    activeIndices.push(0);
  }

  const sheets: SldPdfSheet[] = [];
  const dbSheetNumbersById: Record<string, number[]> = {};
  const directLoadSheetNumbersByMsbId: Record<string, number[]> = {};
  let hasSeparatedSmallDbs = false;

  // 1. Lập trang Tổng quan Nguồn & MSB (Trang 1, hoặc tách theo TBA nếu quá rộng > 2350px)
  const MAX_OVERVIEW_W = 2350;
  const overviewGroups: number[][] = [];
  let curGroup: number[] = [];
  let curW = 80;

  for (const sIdx of activeIndices) {
    const sub = substations[sIdx];
    const subCalc = calc.substations[sIdx];
    if (!subCalc) continue;
    const subW = estimateOverviewSubstationWidth(sub, subCalc);
    const gap =
      curGroup.length > 0
        ? filterSubstationId === 'ALL' && project.busCouplerEnabled
          ? 170
          : 110
        : 0;
    if (curGroup.length > 0 && curW + gap + subW > MAX_OVERVIEW_W) {
      overviewGroups.push(curGroup);
      curGroup = [sIdx];
      curW = 80 + subW;
    } else {
      curGroup.push(sIdx);
      curW += gap + subW;
    }
  }
  if (curGroup.length > 0) overviewGroups.push(curGroup);

  overviewGroups.forEach((subIndices, gIdx) => {
    const subCodes = subIndices.map((i) => substations[i].code).join(', ');
    const msbCodes = subIndices
      .flatMap((i) => substations[i].msbs.map((m) => m.rootMsb.code))
      .join(', ');
    sheets.push({
      kind: 'OVERVIEW',
      sheetNumber: sheets.length + 1,
      title:
        overviewGroups.length > 1
          ? `Sơ đồ Tổng quan Nguồn & Tủ MSB (${gIdx + 1}/${overviewGroups.length}: ${subCodes})`
          : `Sơ đồ Tổng quan Nguồn điện & Tủ phân phối tổng MSB`,
      subtitle: `${subCodes} · Máy biến áp, Máy phát điện, ATS, Thanh cái ${msbCodes} & Tủ bù (không thể hiện tải chi tiết)`,
      substationIndices: subIndices,
    });
  });

  // 2. Lập các trang Chi tiết tủ DB (và tải trực tiếp MSB nếu có) theo đúng thứ tự người dùng đã sắp xếp
  for (const sIdx of activeIndices) {
    const sub = substations[sIdx];
    const subCalc = calc.substations[sIdx];
    if (!subCalc) continue;

    for (let mIdx = 0; mIdx < sub.msbs.length; mIdx++) {
      const msbUnit = sub.msbs[mIdx];
      const msbCalc = subCalc.msbs[mIdx];
      if (!msbCalc) continue;

      const dbNodes = msbUnit.rootMsb.children.filter((c) => isSubPanelKind(c.kind));
      const directLoads = msbUnit.rootMsb.children.filter(
        (c) => c.kind === 'LOAD'
      );

      // Kiểm tra xem có >= 2 tủ nhỏ (<6 lộ) đang bị ngăn cách bởi tủ lớn không
      let smallCount = 0;
      let pairableAdjacentCount = 0;
      for (let k = 0; k < dbNodes.length; k++) {
        const l = Math.max(1, measureSubtreeLeaves(dbNodes[k]));
        if (l <= SMALL_DB_MAX_LOADS) {
          smallCount++;
          if (
            k + 1 < dbNodes.length &&
            Math.max(1, measureSubtreeLeaves(dbNodes[k + 1])) <=
              SMALL_DB_MAX_LOADS
          ) {
            pairableAdjacentCount++;
            k++; // skip paired
          }
        }
      }
      if (smallCount >= 2 && pairableAdjacentCount * 2 < smallCount - (smallCount % 2)) {
        hasSeparatedSmallDbs = true;
      }

      const scopePrefix =
        substations.length > 1 || sub.msbs.length > 1
          ? `${sub.code} · ${msbUnit.rootMsb.code} — `
          : `${msbUnit.rootMsb.code} — `;

      let i = 0;
      while (i < dbNodes.length) {
        const db = dbNodes[i];
        const leaves = Math.max(1, measureSubtreeLeaves(db));

        if (leaves > MAX_LOADS_PER_SHEET) {
          // Tủ DB lớn (> 10 lộ): chia đều thành các trang <= 10 lộ
          const chunks = chunkChildrenByMaxLeaves(
            db.children,
            MAX_LOADS_PER_SHEET
          );
          chunks.forEach((childSlice, cIdx) => {
            const sliceLeaves = childSlice.reduce(
              (sum, ch) => sum + Math.max(1, measureSubtreeLeaves(ch)),
              0
            );
            const sheetNum = sheets.length + 1;
            dbSheetNumbersById[db.id] = [
              ...(dbSheetNumbersById[db.id] ?? []),
              sheetNum,
            ];
            sheets.push({
              kind: 'DETAIL_DBS',
              sheetNumber: sheetNum,
              title: `${scopePrefix}Chi tiết Tủ ${db.code} (${db.name}) — Phần ${cIdx + 1}/${chunks.length}`,
              subtitle: `Tổng ${leaves} lộ tải · Phần này ${sliceLeaves} lộ · Nguồn cấp từ ${msbUnit.rootMsb.code}`,
              totalLoadsOnSheet: sliceLeaves,
              blocks: [
                {
                  sub,
                  msbUnit,
                  msbCalc,
                  db,
                  visibleChildren: childSlice,
                  totalDbLeaves: leaves,
                  visibleLeaves: sliceLeaves,
                  sliceIndex: cIdx,
                  sliceTotal: chunks.length,
                },
              ],
            });
          });
          i += 1;
          continue;
        }

        // Tủ DB < 6 lộ: ghép chung trang với 1 tủ DB kế tiếp cũng < 6 lộ (tổng <= 10 lộ)
        if (leaves <= SMALL_DB_MAX_LOADS && i + 1 < dbNodes.length) {
          const nextDb = dbNodes[i + 1];
          const nextLeaves = Math.max(1, measureSubtreeLeaves(nextDb));
          if (
            nextLeaves <= SMALL_DB_MAX_LOADS &&
            leaves + nextLeaves <= MAX_LOADS_PER_SHEET
          ) {
            const sheetNum = sheets.length + 1;
            dbSheetNumbersById[db.id] = [sheetNum];
            dbSheetNumbersById[nextDb.id] = [sheetNum];
            const combinedLoads = leaves + nextLeaves;
            sheets.push({
              kind: 'DETAIL_DBS',
              sheetNumber: sheetNum,
              title: `${scopePrefix}Chi tiết Tủ ${db.code} + ${nextDb.code}`,
              subtitle: `Dàn chung 2 tủ DB nhỏ (< 6 lộ/tủ) · ${db.code} (${leaves} lộ) + ${nextDb.code} (${nextLeaves} lộ) = ${combinedLoads} lộ tải`,
              totalLoadsOnSheet: combinedLoads,
              blocks: [
                {
                  sub,
                  msbUnit,
                  msbCalc,
                  db,
                  visibleChildren: db.children,
                  totalDbLeaves: leaves,
                  visibleLeaves: leaves,
                  sliceIndex: 0,
                  sliceTotal: 1,
                },
                {
                  sub,
                  msbUnit,
                  msbCalc,
                  db: nextDb,
                  visibleChildren: nextDb.children,
                  totalDbLeaves: nextLeaves,
                  visibleLeaves: nextLeaves,
                  sliceIndex: 0,
                  sliceTotal: 1,
                },
              ],
            });
            i += 2;
            continue;
          }
        }

        // Tủ DB từ 5-10 lộ (hoặc tủ < 6 lộ đứng cuối / kẹp giữa các tủ lớn): bố trí 1 trang riêng
        const sheetNum = sheets.length + 1;
        dbSheetNumbersById[db.id] = [sheetNum];
        sheets.push({
          kind: 'DETAIL_DBS',
          sheetNumber: sheetNum,
          title: `${scopePrefix}Chi tiết Tủ ${db.code} (${db.name})`,
          subtitle: `${leaves} lộ tải · Nguồn cấp từ ${msbUnit.rootMsb.code} (Trang SLD 1)`,
          totalLoadsOnSheet: leaves,
          blocks: [
            {
              sub,
              msbUnit,
              msbCalc,
              db,
              visibleChildren: db.children,
              totalDbLeaves: leaves,
              visibleLeaves: leaves,
              sliceIndex: 0,
              sliceTotal: 1,
            },
          ],
        });
        i += 1;
      }

      // Nếu MSB có các phụ tải nối trực tiếp vào thanh cái MSB (không nằm trong DB)
      if (directLoads.length > 0) {
        const chunks = chunkChildrenByMaxLeaves(
          directLoads,
          MAX_LOADS_PER_SHEET
        );
        chunks.forEach((slice, cIdx) => {
          const sheetNum = sheets.length + 1;
          directLoadSheetNumbersByMsbId[msbUnit.id] = [
            ...(directLoadSheetNumbersByMsbId[msbUnit.id] ?? []),
            sheetNum,
          ];
          sheets.push({
            kind: 'DETAIL_DIRECT_LOADS',
            sheetNumber: sheetNum,
            title:
              chunks.length > 1
                ? `${scopePrefix}Chi tiết Lộ tải trực tiếp MSB (${cIdx + 1}/${chunks.length})`
                : `${scopePrefix}Chi tiết Lộ tải trực tiếp từ ${msbUnit.rootMsb.code}`,
            subtitle: `${slice.length}/${directLoads.length} lộ tải xuất tuyến trực tiếp thanh cái ${msbUnit.rootMsb.code}`,
            totalLoadsOnSheet: slice.length,
            block: {
              sub,
              msbUnit,
              msbCalc,
              loads: slice,
              sliceIndex: cIdx,
              sliceTotal: chunks.length,
              totalDirectLoads: directLoads.length,
            },
          });
        });
      }
    }
  }

  return {
    sheets,
    dbSheetNumbersById,
    directLoadSheetNumbersByMsbId,
    hasSeparatedSmallDbs,
  };
}
