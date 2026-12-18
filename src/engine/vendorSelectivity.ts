/**
 * Tra giới hạn chọn lọc theo bảng của hãng (hiện có: Schneider Electric, LVPED318033EN).
 * Khoá dòng sản phẩm lấy từ resolveEquipmentModel() — CB nào được đề xuất thì tra đúng bảng của CB đó.
 * Không có số liệu (hãng khác, EasyPact CVS/MVS, ACB, cỡ ngoài bảng) → null: dùng ước tính chung.
 */
import { SE_SELECTIVITY, SE_SELECTIVITY_SOURCE, type SelectivityCell } from '../data/selectivitySchneider';
import type { BreakerBrand, BreakerCurve } from '../types/electrical';

export interface VendorBreaker {
  /** Tên dòng sản phẩm (resolveEquipmentModel) */
  series: string;
  curve: BreakerCurve;
  inA: number;
}

export interface VendorSelectivity {
  /** 'T' = toàn phần đến Icu CB dưới; số = Is (kA); 0 = không chọn lọc */
  limit: SelectivityCell;
  /** Trang bảng của hãng, vd "A-66" */
  page: string;
  source: string;
  /** Cỡ dùng để tra (khi cỡ thực tế không có trong bảng: cột CB trên nhỏ hơn / hàng CB dưới lớn hơn — bảo thủ) */
  upKey: string;
  dnKey: string;
}

const MCB_R = [6, 10, 16, 20, 25, 32, 40, 50, 63];

/** Các khoá ứng viên của CB, xếp theo thứ tự ưu tiên (cỡ đúng trước, rồi cỡ thay thế bảo thủ) */
function keysFor(b: VendorBreaker, role: 'up' | 'down'): string[] {
  const pickList = (list: number[], prefix: string): string[] => {
    const exact = list.filter((a) => a === b.inA);
    // CB trên: cỡ nhỏ hơn gần nhất (Is không lớn hơn thực tế); CB dưới: cỡ lớn hơn gần nhất
    const alt =
      role === 'up'
        ? list.filter((a) => a < b.inA).slice(-1)
        : list.filter((a) => a > b.inA).slice(0, 1);
    return [...exact, ...alt].map((a) => `${prefix}${a}`);
  };
  if (/^Acti9 iC60[NH]$/.test(b.series)) {
    if (b.inA > 63) return [];
    const curve = b.curve === 'B' || b.curve === 'D' ? b.curve : 'C';
    return [...pickList(MCB_R, `MCB-${curve}-`), ...pickList(MCB_R, 'MCB-*-')];
  }
  if (b.series === 'Acti9 iC60 RCBO') {
    // bảng có hàng riêng cho iC60 RCBO khi CB trên là ComPacT NSX; CB trên là iC60 → chưa trích (A-35…A-40)
    return role === 'down' && b.inA <= 63 ? pickList(MCB_R, 'RCBO-*-') : [];
  }
  if (b.series === 'ComPacT NSX100–250') {
    const frame = b.inA <= 100 ? 100 : b.inA <= 160 ? 160 : 250;
    if (b.curve === 'ELEC') {
      if (frame === 100) {
        if (role === 'down') return [b.inA <= 40 ? 'NSXML-100-40' : 'NSXML-100-100'];
        return pickList([16, 25, 32, 40, 63, 80, 100], 'NSXML-100-');
      }
      if (role === 'down') return pickList(frame === 160 ? [100, 160] : [100, 160, 250], `NSXML-${frame}-`);
      return pickList(frame === 160 ? [80, 100, 125, 160] : [160, 200, 250], `NSXML-${frame}-`);
    }
    const list = frame === 100 ? [16, 25, 32, 40, 50, 63, 80, 100] : frame === 160 ? [80, 100, 125, 160] : [160, 200, 250];
    return pickList(list, `NSXTM-${frame}-`);
  }
  if (b.series === 'ComPacT NSX400/630') {
    // Schneider NSX400/630 chỉ có bộ cắt điện tử MicroLogic
    const frame = b.inA <= 400 ? 400 : 630;
    return pickList(frame === 400 ? [160, 200, 250, 320, 400] : [250, 320, 400, 500, 630], `NSXML-${frame}-`);
  }
  return [];
}

export function lookupVendorSelectivity(
  brand: BreakerBrand,
  up: VendorBreaker,
  down: VendorBreaker
): VendorSelectivity | null {
  if (brand !== 'SCHNEIDER') return null;
  for (const uk of keysFor(up, 'up')) {
    const pages = SE_SELECTIVITY[uk];
    if (!pages) continue;
    for (const dk of keysFor(down, 'down')) {
      for (const [page, row] of Object.entries(pages)) {
        const v = row[dk];
        if (v !== undefined) return { limit: v, page, source: SE_SELECTIVITY_SOURCE, upKey: uk, dnKey: dk };
      }
    }
    // cột CB trên đúng cỡ có trong bảng nhưng không có CB dưới tương ứng → không thử cỡ thay thế
    return null;
  }
  return null;
}

/** Nhãn ngắn của khoá bảng, vd "NSX TM-D 100A", "iC60 C32" */
export function vendorKeyLabel(key: string): string {
  const [kind, a, b] = key.split('-');
  if (kind === 'MCB') return `iC60 ${a === '*' ? '' : a}${b}A`;
  if (kind === 'RCBO') return `iC60 RCBO ${b}A`;
  if (kind === 'NSXTM') return `NSX${a} TM-D ${b}A`;
  return `NSX${a} MicroLogic Ir ${b}A`;
}
