import { describe, expect, it } from 'vitest';
import { lookupVendorSelectivity } from '../vendorSelectivity';
import { SE_SELECTIVITY } from '../../data/selectivitySchneider';

const NSX = 'ComPacT NSX100–250';
const IC60 = 'Acti9 iC60N';

describe('Bảng chọn lọc Schneider (LVPED318033EN)', () => {
  it('khớp ví dụ mẫu trang A-1 của catalogue', () => {
    // Ví dụ 1: NSX100F TM-D 100A / iC60N C32 → Is = 1 kA
    const ex1 = lookupVendorSelectivity('SCHNEIDER', { series: NSX, curve: 'TM', inA: 100 }, { series: IC60, curve: 'C', inA: 32 });
    expect(ex1?.limit).toBe(1);
    // Ví dụ 2: NSX100F MicroLogic 100A / iC60N C32 → toàn phần
    const ex2 = lookupVendorSelectivity('SCHNEIDER', { series: NSX, curve: 'ELEC', inA: 100 }, { series: IC60, curve: 'C', inA: 32 });
    expect(ex2?.limit).toBe('T');
  });

  it('ô đọc tay đối chiếu trang A-29 / A-70 / A-72', () => {
    // A-29: iC60 B63 trên / iC60 B6 dưới = 440 A
    expect(lookupVendorSelectivity('SCHNEIDER', { series: IC60, curve: 'B', inA: 63 }, { series: IC60, curve: 'B', inA: 6 })?.limit).toBe(0.44);
    // A-70: NSX250 TM-D 250 / NSX100 TM-D 32 = 36 kA; NSX160 TM-D 160 / NSX100 TM-D 16 = 1,25 kA
    expect(lookupVendorSelectivity('SCHNEIDER', { series: NSX, curve: 'TM', inA: 250 }, { series: NSX, curve: 'TM', inA: 32 })?.limit).toBe(36);
    expect(lookupVendorSelectivity('SCHNEIDER', { series: NSX, curve: 'TM', inA: 160 }, { series: NSX, curve: 'TM', inA: 16 })?.limit).toBe(1.25);
    // A-72: NSX400 MicroLogic / iC60 mọi định mức = T
    expect(lookupVendorSelectivity('SCHNEIDER', { series: 'ComPacT NSX400/630', curve: 'TM', inA: 315 }, { series: IC60, curve: 'C', inA: 63 })?.limit).toBe('T');
  });

  it('cỡ không có trong bảng → cột CB trên nhỏ hơn / hàng CB dưới lớn hơn (bảo thủ)', () => {
    // NSX TM-D không có 20A → dùng cột 16A
    const v = lookupVendorSelectivity('SCHNEIDER', { series: NSX, curve: 'TM', inA: 20 }, { series: IC60, curve: 'C', inA: 6 });
    expect(v?.upKey).toBe('NSXTM-100-16');
  });

  it('không có số liệu → null (dùng ước tính)', () => {
    expect(lookupVendorSelectivity('SCHNEIDER', { series: 'EasyPact CVS100–250', curve: 'TM', inA: 100 }, { series: IC60, curve: 'C', inA: 16 })).toBeNull();
    expect(lookupVendorSelectivity('ABB', { series: NSX, curve: 'TM', inA: 100 }, { series: IC60, curve: 'C', inA: 16 })).toBeNull();
  });

  it('dữ liệu: giá trị hợp lệ, không rỗng', () => {
    const cells = Object.values(SE_SELECTIVITY).flatMap((p) => Object.values(p).flatMap((r) => Object.values(r)));
    expect(cells.length).toBeGreaterThan(1000);
    expect(cells.every((c) => c === 'T' || (typeof c === 'number' && c >= 0 && c <= 150))).toBe(true);
  });
});
