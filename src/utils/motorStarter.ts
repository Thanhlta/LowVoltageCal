import type { DistributionNode, MotorStarter } from '../types/electrical';

/** Nhãn ngắn vẽ trong ô dưới CB (theo bản vẽ mẫu) và diễn giải ở bảng chú thích */
export const MOTOR_STARTER_INFO: Record<MotorStarter, { tag: string; label: string; legend: string }> = {
  DOL: { tag: 'DOL', label: 'DOL – Khởi động trực tiếp', legend: 'DIRECT ON LINE STARTER' },
  SD: { tag: 'S/D', label: 'S/D – Sao / tam giác', legend: 'STAR - DELTA STARTER' },
  VFD: { tag: 'VFD', label: 'VFD – Biến tần', legend: 'VARIABLE FREQUENCY DRIVE' },
  SOFT: { tag: 'SS', label: 'SS – Khởi động mềm', legend: 'SOFT STARTER' },
  TPR: { tag: 'TPR', label: 'TPR – Điều khiển thyristor (gia nhiệt)', legend: 'THYRISTOR CONTROL HEATER' },
};

export const MOTOR_STARTERS = Object.keys(MOTOR_STARTER_INFO) as MotorStarter[];

/** Chỉ phụ tải động cơ / máy sản xuất (nhóm MOTOR, bơm PCCC, quạt hút khói) được gắn bộ khởi động */
export function isStarterEligible(node: Pick<DistributionNode, 'kind' | 'category'> | undefined): boolean {
  if (!node || node.kind !== 'LOAD') return false;
  return node.category === 'MOTOR' || node.category === 'FIRE_PUMP' || node.category === 'SMOKE_FAN';
}

/** Bộ khởi động có hiệu lực của phụ tải (bỏ qua nếu nhóm tải không phải động cơ / máy sản xuất) */
export function starterOf(node: DistributionNode | undefined): MotorStarter | undefined {
  return node && isStarterEligible(node) ? node.starter : undefined;
}

/** Đọc ô Excel "Khởi động": DOL / S/D / Sao-tam giác / VFD / Biến tần / Mềm / TPR */
export function parseMotorStarter(val: unknown): MotorStarter | undefined {
  const s = String(val ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]/g, '');
  if (!s) return undefined;
  if (s.includes('vfd') || s.includes('inverter') || s.includes('bientan')) return 'VFD';
  if (s === 'sd' || s === 'yd' || s.includes('star') || s.includes('sao') || s.includes('ydelta')) return 'SD';
  if (s === 'ss' || s.includes('soft') || s.includes('mem')) return 'SOFT';
  if (s.includes('tpr') || s.includes('thyristor')) return 'TPR';
  if (s.includes('dol') || s.includes('tructiep') || s.includes('direct')) return 'DOL';
  return undefined;
}
