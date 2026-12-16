/**
 * Đưa kết quả đọc Excel vào dự án.
 * - 1 MSB trong file: như trước — nạp vào MSB đang chọn (thay thế) hoặc dự án mới 1 trạm.
 * - ≥ 2 MSB trong file (Tủ cấp nguồn = MSB-1, MSB-2…): mỗi MSB một trạm biến áp riêng
 *   (TBA-01 ↔ MSB thứ nhất, TBA-02 ↔ MSB thứ hai…). Khi thay thế vào dự án đang mở,
 *   MSB trùng mã được thay danh sách tủ/tải, MSB chưa có được thêm trạm mới.
 */
import { createBlankProject, createNewMsbUnit, createNewSubstation } from '../data/presets';
import { TRANSFORMER_CATALOG } from '../data/standards';
import { calculateSystem } from '../engine/calculator';
import type { MsbUnit, Project, SubstationUnit } from '../types/electrical';
import type { ExcelMsbGroup, ExcelParseResult } from './excelImportExport';
import { ensureProjectSubstations, syncLegacyProjectFields } from './treeHelpers';

/** Hệ số mang tải mục tiêu khi tự chọn công suất MBA cho dự án mới (vùng kinh tế 45–85%) */
const TARGET_TR_LOADING = 0.8;

/** So khớp mã MSB không phân biệt hoa thường, dấu, số 0 đứng đầu: "MSB-01" ≡ "msb 1" */
export function msbCodeKey(code: string): string {
  return code
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .replace(/(\D)0+(\d)/g, '$1$2');
}

function withMsbFromGroup(msb: MsbUnit, group: ExcelMsbGroup): MsbUnit {
  return {
    ...msb,
    rootMsb: {
      ...msb.rootMsb,
      code: group.code,
      name: group.name || `Tủ phân phối tổng ${group.code}`,
      children: group.children,
    },
  };
}

/** Nhóm MSB theo trạm: cùng mã TBA → chung trạm; MSB không ghi TBA → trạm riêng. Giữ thứ tự xuất hiện. */
export function planSubstations(
  groups: ExcelMsbGroup[]
): { code?: string; groups: ExcelMsbGroup[] }[] {
  const plans: { code?: string; groups: ExcelMsbGroup[] }[] = [];
  const byKey = new Map<string, { code?: string; groups: ExcelMsbGroup[] }>();
  for (const g of groups) {
    const key = g.substationCode ? msbCodeKey(g.substationCode) : '';
    const existing = key ? byKey.get(key) : undefined;
    if (existing) {
      existing.groups.push(g);
      continue;
    }
    const plan = { code: g.substationCode?.trim() || undefined, groups: [g] };
    plans.push(plan);
    if (key) byKey.set(key, plan);
  }
  return plans;
}

/**
 * Trạm biến áp chứa các MSB của `plan`. `base` (nếu có) là trạm mẫu để giữ MBA/tụ bù mặc định;
 * `msbIndexStart` đánh số MSB mặc định khi phải tạo thêm MSB.
 */
function substationForPlan(
  plan: { code?: string; groups: ExcelMsbGroup[] },
  index: number,
  msbIndexStart: number,
  base?: SubstationUnit
): SubstationUnit {
  const sub = base ?? createNewSubstation(index, msbIndexStart);
  const code = plan.code || sub.code;
  const msbs = plan.groups.map((g, i) =>
    withMsbFromGroup(i === 0 ? sub.msbs[0] : createNewMsbUnit(code, msbIndexStart + i), g)
  );
  const trName = sub.transformer.name.replace(sub.code, code);
  return { ...sub, code, name: trName, transformer: { ...sub.transformer, name: trName }, msbs };
}

/** Chọn lại công suất MBA từng trạm theo phụ tải tính toán sau bù (mang tải ≤ 80%) */
function sizeTransformersByLoad(project: Project): Project {
  const calc = calculateSystem(project);
  const oil = TRANSFORMER_CATALOG.OIL;
  const substations = ensureProjectSubstations(project).map((sub) => {
    const subCalc = calc.substations.find((s) => s.substationId === sub.id);
    if (!subCalc) return sub;
    const targetKva = subCalc.transformer.loadAfterKva / TARGET_TR_LOADING;
    const spec = oil.find((s) => s.kva >= targetKva) || oil[oil.length - 1];
    return {
      ...sub,
      name: `${sub.code} — ${spec.kva}kVA 22/0.4kV`,
      transformer: {
        ...sub.transformer,
        type: 'OIL' as const,
        kva: spec.kva,
        ukPercent: spec.ukPercent,
        p0Watts: spec.p0Watts,
        pkWatts: spec.pkWatts,
        name: `${sub.code} — ${spec.kva}kVA 22/0.4kV`,
      },
    };
  });
  return syncLegacyProjectFields({ ...project, substations });
}

function groupsOf(result: ExcelParseResult): ExcelMsbGroup[] {
  return result.msbGroups && result.msbGroups.length > 0
    ? result.msbGroups
    : [{ code: 'MSB-01', children: result.childrenTree }];
}

/** Dự án mới từ file Excel: mỗi MSB trong file một trạm biến áp, MBA chọn theo phụ tải */
export function buildProjectFromExcel(result: ExcelParseResult, name: string): Project {
  const blank = createBlankProject();
  const groups = groupsOf(result);
  const blankSub = ensureProjectSubstations(blank)[0];

  let msbIndex = 1;
  const substations: SubstationUnit[] = planSubstations(groups).map((plan, i) => {
    const sub = substationForPlan(plan, i + 1, msbIndex, i === 0 ? blankSub : undefined);
    msbIndex += plan.groups.length;
    return sub;
  });

  return sizeTransformersByLoad(
    syncLegacyProjectFields({ ...blank, name, substations })
  );
}

export interface ReplaceImportOutcome {
  project: Project;
  /** Mã MSB đã được thay danh sách tủ/tải */
  replaced: string[];
  /** Mã MSB mới được thêm kèm trạm biến áp mới */
  added: string[];
}

/**
 * Thay danh sách tủ/tải vào dự án đang mở.
 * 1 MSB trong file → nạp vào `targetMsbId` (MSB đang chọn), giữ hành vi cũ.
 * ≥ 2 MSB → khớp theo mã MSB; MSB không có trong dự án → thêm trạm biến áp mới.
 */
export function replaceIntoProject(
  project: Project,
  result: ExcelParseResult,
  targetMsbId: string
): ReplaceImportOutcome {
  const groups = groupsOf(result);
  let substations = ensureProjectSubstations(project);

  if (groups.length === 1) {
    const g = groups[0];
    let code = '';
    substations = substations.map((s) => ({
      ...s,
      msbs: s.msbs.map((m) => {
        if (m.id !== targetMsbId) return m;
        code = m.rootMsb.code;
        return { ...m, rootMsb: { ...m.rootMsb, children: g.children } };
      }),
    }));
    return {
      project: syncLegacyProjectFields({ ...project, substations }),
      replaced: code ? [code] : [],
      added: [],
    };
  }

  const replaced: string[] = [];
  const added: string[] = [];
  const pending = new Map(groups.map((g) => [msbCodeKey(g.code), g]));

  substations = substations.map((s) => ({
    ...s,
    msbs: s.msbs.map((m) => {
      const g = pending.get(msbCodeKey(m.rootMsb.code));
      if (!g) return m;
      pending.delete(msbCodeKey(m.rootMsb.code));
      replaced.push(m.rootMsb.code);
      return { ...m, rootMsb: { ...m.rootMsb, children: g.children, name: g.name || m.rootMsb.name } };
    }),
  }));

  // MSB chưa có trong dự án: ghi TBA trùng trạm đang có → thêm MSB vào trạm đó; còn lại → trạm mới
  let msbIndex = substations.reduce((n, s) => n + s.msbs.length, 0) + 1;
  const newGroups = groups.filter((g) => pending.has(msbCodeKey(g.code)));
  const remaining: ExcelMsbGroup[] = [];
  for (const g of newGroups) {
    const subKey = g.substationCode ? msbCodeKey(g.substationCode) : '';
    const target = subKey ? substations.find((s) => msbCodeKey(s.code) === subKey) : undefined;
    if (!target) {
      remaining.push(g);
      continue;
    }
    const msb = withMsbFromGroup(createNewMsbUnit(target.code, msbIndex++), g);
    substations = substations.map((s) => (s === target ? { ...s, msbs: [...s.msbs, msb] } : s));
    added.push(g.code);
  }
  for (const plan of planSubstations(remaining)) {
    substations = [...substations, substationForPlan(plan, substations.length + 1, msbIndex)];
    msbIndex += plan.groups.length;
    added.push(...plan.groups.map((g) => g.code));
  }

  return {
    project: syncLegacyProjectFields({ ...project, substations }),
    replaced,
    added,
  };
}
