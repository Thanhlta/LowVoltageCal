import type { DistributionNode, NodeKind } from '../types/electrical';

/** In tối thiểu để mặc định gắn đồng hồ đa năng qua biến dòng */
export const BMS_METER_MIN_IN_A = 63;

/**
 * Lộ ra có đồng hồ đa năng (MM) và gửi dữ liệu về BMS không.
 *  - node.bmsMeter = true/false: theo ô tích của người dùng (MM + BMS).
 *  - Bỏ trống: mặc định cũ — lộ ≥ 63A của tủ MSB có MM + BMS; lộ ≥ 63A của tủ MDB có MM tại chỗ.
 */
export function bmsMeterOf(
  node: Pick<DistributionNode, 'bmsMeter'> | undefined,
  parentKind: NodeKind | undefined,
  breakerInA: number
): { meter: boolean; bms: boolean } {
  if (node?.bmsMeter === true) return { meter: true, bms: true };
  if (node?.bmsMeter === false) return { meter: false, bms: false };
  const big = breakerInA >= BMS_METER_MIN_IN_A;
  return {
    meter: big && (parentKind === 'MSB' || parentKind === 'MDB'),
    bms: big && parentKind === 'MSB',
  };
}
