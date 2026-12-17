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

/**
 * Phụ tải được gắn bộ khởi động: động cơ / máy sản xuất (MOTOR), bơm PCCC, quạt hút khói,
 * và nhóm Điều hòa / Thông gió (HVAC: quạt, AHU, bơm nước lạnh…). HVAC chỉ nhận khi chọn tay /
 * ghi trong Excel — không tự chọn (máy lạnh cục bộ có bộ điều khiển riêng).
 */
/**
 * Chiller: cấp nguồn đến tủ điều khiển riêng của chiller (bộ khởi động nằm trong máy)
 * → không gắn bộ khởi động trên lộ, cáp cấp nguồn 4C+E như tủ.
 */
export function isChillerName(name: string | undefined): boolean {
  const s = String(name ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
  return /chiller|may lam lanh nuoc|lam lanh nuoc trung tam/.test(s);
}

export function isStarterEligible(
  node: (Pick<DistributionNode, 'kind' | 'category'> & { name?: string }) | undefined
): boolean {
  if (!node || node.kind !== 'LOAD') return false;
  if (isChillerName(node.name)) return false;
  return (
    node.category === 'MOTOR' ||
    node.category === 'FIRE_PUMP' ||
    node.category === 'SMOKE_FAN' ||
    node.category === 'HVAC'
  );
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

/** Ô "Khởi động" ghi rõ không dùng bộ khởi động: Không / None / - / 0 */
export function isNoStarterCell(val: unknown): boolean {
  const s = String(val ?? '').trim().toLowerCase();
  return s === '-' || s === '0' || s === 'none' || s === 'no' || s === 'khong' || s === 'không';
}

/**
 * Tự chọn bộ khởi động khi ô "Khởi động" trống (thực hành thiết kế phổ biến, công suất định mức động cơ):
 *  - Bơm PCCC, quạt hút khói: ≤ 11 kW DOL, > 11 kW S/D (không dùng biến tần cho thiết bị PCCC).
 *  - Động cơ / máy sản xuất: ≤ 7,5 kW DOL; ≤ 45 kW S/D; > 45 kW SS (khởi động mềm).
 * Nhóm tải khác không gắn bộ khởi động.
 */
export function suggestMotorStarter(
  category: string | undefined,
  ratedKw: number,
  name?: string
): MotorStarter | undefined {
  if (!(ratedKw > 0)) return undefined;
  if (isChillerName(name)) return undefined;
  if (category === 'FIRE_PUMP' || category === 'SMOKE_FAN') return ratedKw <= 11 ? 'DOL' : 'SD';
  if (category === 'MOTOR') return ratedKw <= 7.5 ? 'DOL' : ratedKw <= 45 ? 'SD' : 'SOFT';
  return undefined;
}
