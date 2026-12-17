/**
 * Kat mặc định theo dự án (1.00 tải thường / 1.25 động cơ / 1.10 tủ) và quy tắc CB cấp tủ ≥ CB lộ ra lớn nhất.
 */
import { describe, expect, it } from 'vitest';
import { buildProjectFromExcel } from '../../utils/excelImportApply';
import { parseLoadMatrix } from '../../utils/excelImportExport';
import { calculateSystem, DEFAULT_KAT } from '../calculator';
import type { Project } from '../../types/electrical';

const H = ['Tủ cấp nguồn', 'Mã lộ / Mã tủ', 'Tên tủ / Phụ tải', 'Loại', 'Số pha', 'P đặt (kW)', 'Hệ số Ksd/Kdt', 'Phương pháp đi dây', 'Chiều dài L (m)', 'Nhóm tải', 'Hệ số an toàn (Kat)'];

const build = () =>
  buildProjectFromExcel(
    parseLoadMatrix([
      H,
      ['MSB-1', 'DB-P', 'Tủ bơm', 'DB', '3P', 0, 1, 'E', 30, '', ''],
      ['DB-P', 'PUMP', 'Bơm 37kW', 'LOAD', '3P', 37, 1, 'E', 20, 'MOTOR', ''],
      ['MSB-1', 'DB-L', 'Tủ đèn', 'DB', '3P', 0, 1, 'E', 30, '', ''],
      ['DB-L', 'L1', 'Đèn', 'LOAD', '1P_L1', 2, 1, 'B2', 20, 'LIGHTING', ''],
      ['DB-L', 'L2', 'Đèn Kat riêng', 'LOAD', '1P_L2', 2, 1, 'B2', 20, 'LIGHTING', 1.3],
    ]),
    'x'
  );
const res = (p: Project) => {
  const c = calculateSystem(p);
  return (code: string) => Object.values(c.nodesById).find((n) => n.code === code)!;
};

describe('Kat mặc định theo dự án', () => {
  it('Excel để trống Kat → dùng Kat dự án; điền Kat → giữ Kat riêng', () => {
    const r = res(build());
    expect(r('L1').safetyFactor).toBe(DEFAULT_KAT.load);
    expect(r('PUMP').safetyFactor).toBe(DEFAULT_KAT.motor);
    expect(r('DB-L').safetyFactor).toBe(DEFAULT_KAT.panel);
    expect(r('L2').safetyFactor).toBe(1.3);
  });

  it('đổi Kat dự án áp cho mọi lộ không có Kat riêng', () => {
    const p = build();
    p.settings = { ...p.settings, katLoad: 1.2, katMotor: 1.5, katPanel: 1.3 };
    const r = res(p);
    expect(r('L1').safetyFactor).toBe(1.2);
    expect(r('PUMP').safetyFactor).toBe(1.5);
    expect(r('DB-P').safetyFactor).toBe(1.3);
    expect(r('L2').safetyFactor).toBe(1.3);
  });

  it('CB cấp tủ không nhỏ hơn CB lộ ra lớn nhất (tủ Kat 1.0 cấp 1 động cơ Kat 1.25)', () => {
    const p = build();
    p.settings = { ...p.settings, katPanel: 1.0 };
    const r = res(p);
    expect(r('DB-P').selectedBreakerInA).toBeGreaterThanOrEqual(r('PUMP').selectedBreakerInA);
  });
});
