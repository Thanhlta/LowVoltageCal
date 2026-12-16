/**
 * Chế độ vận hành (tương tự "operating modes" của Ecodial):
 *  - NORMAL    Bình thường: tải thường + tải ưu tiên; tải PCCC (bơm, hút khói, tăng áp) không chạy.
 *  - FIRE      Cháy: CHỈ tải PCCC (+ tải "luôn hoạt động" như tủ báo cháy, chiếu sáng sự cố).
 *  - GRID_LOSS Mất lưới (KHÔNG cháy): tải ưu tiên + tải luôn hoạt động chạy trên MPĐ.
 * MBA chọn theo chế độ nặng nhất giữa NORMAL và FIRE (khi cháy mà còn lưới, MBA cấp cho bơm);
 * MPĐ chọn theo max(TH1 mất lưới không cháy, TH2 mất lưới khi cháy = chế độ FIRE); cáp / CB mỗi lộ theo chế độ có dòng lớn nhất mà lộ đó hoạt động.
 */
import type { DistributionNode, LoadModeRole, OperatingMode } from '../types/electrical';
import { isPowerLeaf } from '../utils/nodeKind';

export const OPERATING_MODES: OperatingMode[] = ['NORMAL', 'FIRE', 'GRID_LOSS'];

export const OPERATING_MODE_LABELS: Record<OperatingMode, string> = {
  NORMAL: 'Bình thường',
  FIRE: 'Cháy (Fire mode)',
  GRID_LOSS: 'Mất lưới (không cháy)',
};

export const LOAD_MODE_ROLE_LABELS: Record<LoadModeRole, string> = {
  NORMAL: 'Tải thường',
  PRIORITY: 'Tải ưu tiên (chạy MPĐ khi mất lưới)',
  FIRE: 'Tải PCCC (bơm, hút khói, tăng áp)',
  ALWAYS: 'Luôn hoạt động (tủ báo cháy, chiếu sáng sự cố)',
};

/** Ma trận hoạt động của từng vai trò trong từng chế độ */
export const ROLE_MODE_MATRIX: Record<LoadModeRole, Record<OperatingMode, boolean>> = {
  NORMAL: { NORMAL: true, FIRE: false, GRID_LOSS: false },
  PRIORITY: { NORMAL: true, FIRE: false, GRID_LOSS: true },
  FIRE: { NORMAL: false, FIRE: true, GRID_LOSS: false },
  ALWAYS: { NORMAL: true, FIRE: true, GRID_LOSS: true },
};

/** Nhóm phụ tải mặc định là tải PCCC */
export function isFireCategory(node: DistributionNode): boolean {
  return node.category === 'FIRE_PUMP' || node.category === 'SMOKE_FAN';
}

/**
 * Vai trò của một nút: đặt trực tiếp (modeRole) → nhóm PCCC → tích "ưu tiên" (của chính nó hoặc tủ cha)
 * → vai trò kế thừa từ tủ cha → tải thường.
 */
export function resolveModeRole(node: DistributionNode, inherited?: LoadModeRole): LoadModeRole {
  if (node.modeRole) return node.modeRole;
  if (isPowerLeaf(node) && isFireCategory(node)) return 'FIRE';
  if (node.priorityLoad) return 'PRIORITY';
  return inherited ?? 'NORMAL';
}

/** Tùy chọn kịch bản: khi cháy giữ tải ưu tiên không phải HVAC (KB2b — bảng phụ tải V5) */
export interface ModeOptions {
  fireKeepsEssential?: boolean;
}

/** Tải có hoạt động trong chế độ hay không (vai trò + tích tay từng chế độ) */
export function loadActiveIn(
  node: DistributionNode,
  mode: OperatingMode,
  inherited?: LoadModeRole,
  opts?: ModeOptions
): boolean {
  const ov = node.modeOverride?.[mode];
  if (typeof ov === 'boolean') return ov;
  const role = resolveModeRole(node, inherited);
  // KB2b: khi cháy chỉ cắt HVAC (AHU, quạt, điều hòa) — tải ưu tiên khác (chiếu sáng, UPS, thiết bị) vẫn chạy
  if (mode === 'FIRE' && role === 'PRIORITY' && opts?.fireKeepsEssential && isPowerLeaf(node))
    return node.category !== 'HVAC';
  return ROLE_MODE_MATRIX[role][mode];
}

/** Bảng hoạt động của mọi PHỤ TẢI dưới một tủ: id → {NORMAL, FIRE, GRID_LOSS} */
export function computeLoadActivity(
  root: DistributionNode,
  opts?: ModeOptions
): Map<string, Record<OperatingMode, boolean>> {
  const out = new Map<string, Record<OperatingMode, boolean>>();
  const visit = (n: DistributionNode, inherited?: LoadModeRole) => {
    if (isPowerLeaf(n)) {
      out.set(n.id, {
        NORMAL: loadActiveIn(n, 'NORMAL', inherited, opts),
        FIRE: loadActiveIn(n, 'FIRE', inherited, opts),
        GRID_LOSS: loadActiveIn(n, 'GRID_LOSS', inherited, opts),
      });
      return;
    }
    // Tủ: chỉ truyền vai trò khi tủ được đặt vai trò / tích ưu tiên
    const role = n.modeRole ?? (n.priorityLoad ? 'PRIORITY' : inherited);
    n.children.forEach((c) => visit(c, role));
  };
  visit(root);
  return out;
}

/** Nhánh có tải hoạt động trong chế độ */
export function branchActiveIn(
  node: DistributionNode,
  mode: OperatingMode,
  activity: Map<string, Record<OperatingMode, boolean>>
): boolean {
  if (isPowerLeaf(node)) return activity.get(node.id)?.[mode] ?? false;
  return node.children.some((c) => branchActiveIn(c, mode, activity));
}

/** Vai trò đã kế thừa của mọi PHỤ TẢI dưới một tủ: id → vai trò */
export function computeLoadRoles(root: DistributionNode): Map<string, LoadModeRole> {
  const out = new Map<string, LoadModeRole>();
  const visit = (n: DistributionNode, inherited?: LoadModeRole) => {
    if (isPowerLeaf(n)) {
      out.set(n.id, resolveModeRole(n, inherited));
      return;
    }
    const role = n.modeRole ?? (n.priorityLoad ? 'PRIORITY' : inherited);
    n.children.forEach((c) => visit(c, role));
  };
  visit(root);
  return out;
}
