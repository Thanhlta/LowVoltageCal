import type { CalculatedNodeResult, DistributionNode, Project } from '../types/electrical';
import { branchActiveIn, computeLoadActivity, type ModeOptions } from './operatingModes';

/*
 * Tải phải duy trì cấp điện khi có tín hiệu báo cháy = tải HOẠT ĐỘNG trong chế độ CHÁY
 * (engine/operatingModes.ts): tải PCCC (bơm chữa cháy, quạt hút khói / tăng áp) và tải "luôn hoạt động"
 * (tủ báo cháy, chiếu sáng sự cố). Tải ưu tiên thông thường (không phải PCCC) bị cắt khi cháy.
 */

export interface FireShuntTripDecision {
  shuntTrip: boolean;
  /** Lý do hiển thị cho người dùng */
  reason: string;
  /** Ép "Có ST" trên lộ đang cấp tải PCCC / ưu tiên */
  conflict: boolean;
}

/**
 * Quyết định gắn cuộn cắt Shunt Trip (ST) tác động theo tín hiệu FIRE ALARM cho từng lộ ra:
 * - AUTO: lộ không chứa tải phải duy trì khi cháy → gắn ST (cắt cả lộ); lộ có tải ưu tiên → không gắn,
 *   xét tiếp các lộ con bên trong tủ đó.
 * - ON / OFF: người thiết kế chọn cứng (ON trên lộ có tải PCCC/ưu tiên → cảnh báo).
 * - Lộ con của một lộ đã gắn ST không cần gắn thêm (đã bị cắt từ cấp trên).
 */
export function computeFireShuntTrip(
  rootMsb: DistributionNode,
  enabled = true,
  opts?: ModeOptions
): Map<string, FireShuntTripDecision> {
  const out = new Map<string, FireShuntTripDecision>();
  if (!enabled) return out;
  const activity = computeLoadActivity(rootMsb, opts);
  const visit = (panel: DistributionNode) => {
    for (const ch of panel.children) {
      const mode = ch.fireShuntTripMode ?? 'AUTO';
      const essential = branchActiveIn(ch, 'FIRE', activity);
      let st: boolean;
      let reason: string;
      if (mode === 'ON') {
        st = true;
        reason = essential
          ? 'Chọn gắn ST nhưng lộ đang cấp tải PCCC — sẽ bị cắt khi báo cháy'
          : 'Chọn gắn ST (cắt khi có tín hiệu báo cháy)';
      } else if (mode === 'OFF') {
        st = false;
        reason = 'Chọn không gắn ST — lộ duy trì cấp điện khi báo cháy';
      } else if (essential) {
        st = false;
        reason =
          ch.kind === 'LOAD'
            ? 'Tải PCCC / luôn hoạt động — duy trì cấp điện khi báo cháy'
            : 'Tủ có tải PCCC — không cắt cả tủ; xét ST cho từng lộ bên trong';
      } else {
        st = true;
        reason = 'Tự động: lộ không có tải PCCC → cắt bằng Shunt Trip khi báo cháy (chế độ Cháy)';
      }
      out.set(ch.id, { shuntTrip: st, reason, conflict: mode === 'ON' && essential });
      if (!st) visit(ch);
    }
  };
  visit(rootMsb);
  return out;
}

/** Tương thích: tập id các lộ gắn ST */
export function computeFireShuntTripIds(rootMsb: DistributionNode): Set<string> {
  const ids = new Set<string>();
  computeFireShuntTrip(rootMsb).forEach((d, id) => d.shuntTrip && ids.add(id));
  return ids;
}

/** Ghi kết quả chọn ST vào kết quả tính của các nút (kèm cảnh báo khi ép ST lên tải ưu tiên) */
export function markFireShuntTrip(
  rootMsb: DistributionNode,
  nodesById: Record<string, CalculatedNodeResult>,
  settings?: Project['settings']
): void {
  const decisions = computeFireShuntTrip(rootMsb, settings?.fireShuntTripEnabled !== false, {
    fireKeepsEssential: settings?.fireScenario === 'KEEP_ESSENTIAL',
  });
  for (const [id, res] of Object.entries(nodesById)) {
    const d = decisions.get(id);
    if (!d) {
      delete res.fireShuntTrip;
      delete res.fireShuntTripReason;
      continue;
    }
    res.fireShuntTrip = d.shuntTrip;
    res.fireShuntTripReason = d.reason;
    if (d.conflict) {
      res.issues.push({
        code: 'FIRE_SHUNT_TRIP_ON_ESSENTIAL',
        severity: 'WARNING',
        message: 'Lộ cấp tải PCCC / tải ưu tiên đang gắn Shunt Trip — sẽ bị cắt khi có báo cháy.',
        recommendation: 'Chọn "Tự động" hoặc "Không gắn ST" cho lộ này.',
      });
      if (res.status === 'PASS') res.status = 'WARNING';
    }
  }
}
