import type { CalculatedNodeResult, DistributionNode } from '../types/electrical';

/**
 * Tải phải duy trì cấp điện khi có tín hiệu báo cháy: bơm chữa cháy và các tải được đánh dấu ưu tiên
 * (chiếu sáng sự cố, quạt tăng áp / hút khói, thang máy chữa cháy...).
 */
export function isFireEssentialLoad(node: DistributionNode): boolean {
  return node.category === 'FIRE_PUMP' || node.priorityLoad === true;
}

/** Nhánh có chứa tải phải duy trì khi cháy */
export function branchHasFireEssential(node: DistributionNode): boolean {
  if (isFireEssentialLoad(node)) return true;
  return node.children.some(branchHasFireEssential);
}

/**
 * Xác định các lộ ra gắn cuộn cắt Shunt Trip (ST) tác động theo tín hiệu FIRE ALARM:
 * - Lộ không chứa tải phải duy trì khi cháy → gắn ST (cắt cả lộ).
 * - Lộ có chứa tải ưu tiên → không gắn ST; xét tiếp các lộ con bên trong tủ đó.
 * - Lộ con của một lộ đã gắn ST không cần gắn thêm (đã bị cắt từ cấp trên).
 */
export function computeFireShuntTripIds(rootMsb: DistributionNode): Set<string> {
  const ids = new Set<string>();
  const visit = (panel: DistributionNode) => {
    for (const ch of panel.children) {
      if (branchHasFireEssential(ch)) visit(ch);
      else ids.add(ch.id);
    }
  };
  visit(rootMsb);
  return ids;
}

/** Ghi cờ fireShuntTrip vào kết quả tính của các nút */
export function markFireShuntTrip(
  rootMsb: DistributionNode,
  nodesById: Record<string, CalculatedNodeResult>
): void {
  const ids = computeFireShuntTripIds(rootMsb);
  for (const [id, res] of Object.entries(nodesById)) {
    if (ids.has(id)) res.fireShuntTrip = true;
    else delete res.fireShuntTrip;
  }
}
