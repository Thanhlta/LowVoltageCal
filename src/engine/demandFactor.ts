/**
 * Nguyên lý hệ số tính toán của LowVoltageCal:
 *
 *  - Ksd (hệ số sử dụng) nhập ở TỪNG PHỤ TẢI → Ptt tải = P đặt / η × Ksd.
 *  - Kdt (hệ số đồng thời) của TỦ chỉ xét các lộ ra không chạy cùng lúc. Vì Ksd đã giảm công suất
 *    ở từng tải, Kdt tủ thường 0.8–1.0 (không lấy trung bình Ksd của các tải bên dưới — làm vậy là
 *    nhân Ksd hai lần).
 *  - Ptt tủ = Kdt × Σ Ptt lộ ra. Bảng DWG: Capacity = Σ Ptt lộ ra, DF = Kdt, Demand = Capacity × DF.
 *
 * Tham khảo: Schneider Electrical Installation Guide (ku ở tải, ks ở từng tủ; ks do người thiết kế
 * quyết định), UTE C 15-105 (chiếu sáng, sưởi & điều hòa ks = 1), Ecodial (ks từng thanh cái,
 * người thiết kế khóa giá trị).
 */
import type { DistributionNode, LoadCategory } from '../types/electrical';
import { isPowerLeaf } from '../utils/nodeKind';

/** Kdt tủ nên nằm trong khoảng này khi Ksd đã nhập ở phụ tải */
export const PANEL_KDT_MIN = 0.8;
export const PANEL_KDT_MAX = 1.0;

/** Giới hạn Kdt dùng trong bộ tính (giống calculator) */
export function clampPanelKdt(v: number | undefined): number {
  return Math.max(0.2, Math.min(1.0, v || 1));
}

function collectLoads(node: DistributionNode, out: DistributionNode[]): DistributionNode[] {
  for (const ch of node.children) {
    if (isPowerLeaf(ch)) out.push(ch);
    else collectLoads(ch, out);
  }
  return out;
}

export interface PanelKdtSuggestion {
  value: number;
  reason: string;
}

/**
 * Gợi ý Kdt cho tủ theo số lộ ra và loại tải (Ksd đã nhập ở phụ tải):
 *  - 0–1 lộ ra, tủ PCCC / hút khói, tủ phụ tải ưu tiên (UPS…) hoặc tải HVAC chiếm ≥ 70% → 1.0
 *  - Chiếu sáng + ổ cắm chiếm ≥ 70% → 0.9
 *  - Còn lại (thiết bị, động cơ hỗn hợp) → 0.8
 */
export function suggestPanelKdt(node: DistributionNode): PanelKdtSuggestion {
  if (node.children.length <= 1) return { value: 1, reason: 'Tủ chỉ có 1 lộ ra' };

  const loads = collectLoads(node, []);
  const total = loads.reduce((s, l) => s + Math.max(0, l.ratedPowerKw), 0);
  if (total <= 0) return { value: 0.9, reason: 'Chưa có công suất phụ tải' };

  const share = (cats: LoadCategory[]) =>
    loads.filter((l) => cats.includes(l.category ?? 'OTHER')).reduce((s, l) => s + l.ratedPowerKw, 0) / total;
  const priorityShare =
    loads.filter((l) => l.priorityLoad === true).reduce((s, l) => s + l.ratedPowerKw, 0) / total;

  if (share(['FIRE_PUMP', 'SMOKE_FAN']) >= 0.5)
    return { value: 1, reason: 'Tủ PCCC: các tải chạy đồng thời khi có cháy' };
  if (node.priorityLoad === true || priorityShare >= 0.7)
    return { value: 1, reason: 'Tủ tải ưu tiên / trọng yếu, luôn vận hành' };
  if (share(['HVAC']) >= 0.7)
    return { value: 1, reason: 'Điều hòa / thông gió chạy liên tục (UTE C 15-105: ks = 1)' };
  if (share(['LIGHTING', 'SOCKET']) >= 0.7)
    return { value: 0.9, reason: 'Chủ yếu chiếu sáng & ổ cắm' };
  return { value: 0.8, reason: 'Thiết bị / động cơ hỗn hợp' };
}
