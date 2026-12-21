/**
 * Tự tối ưu CB tủ:
 *  A. Hạ 1 cấp CB tủ khi cấp chọn theo Kat × Ib dư > 15% mà cấp dưới vẫn ≥ Kat_min × Ib, ≥ Ib / 0,9 và ≥ CB lộ ra.
 *  B. ACB / MCCB điện tử chỉnh Ir sát Kat × Ib (bước 0,05 In), cáp chọn theo Ir.
 * Số liệu theo bảng xuất Promea 21/12/2026 (Kat tủ 1.2): DB-CA Ib 526A → 800A; MDB-F1 Ib 1.677A → 2500A.
 */
import { describe, expect, it } from 'vitest';
import { buildProjectFromExcel } from '../../utils/excelImportApply';
import { parseLoadMatrix } from '../../utils/excelImportExport';
import {
  calculateSystem,
  pickElectronicIrA,
  pickOptimizedPanelBreakerIn,
} from '../calculator';
import type { Project } from '../../types/electrical';

describe('pickOptimizedPanelBreakerIn (phương án A)', () => {
  it('hạ 1 cấp khi chỉ vượt ngưỡng một chút', () => {
    expect(pickOptimizedPanelBreakerIn(526, 1.2, 1.0)).toEqual({ inA: 630, downsized: true });
    expect(pickOptimizedPanelBreakerIn(1378, 1.2, 1.0)).toEqual({ inA: 1600, downsized: true });
    expect(pickOptimizedPanelBreakerIn(1677, 1.2, 1.0)).toEqual({ inA: 2000, downsized: true });
  });

  it('giữ cấp khi dư ≤ 15%', () => {
    // 1.2 × 1212 = 1455 → 1600 (dư 10%)
    expect(pickOptimizedPanelBreakerIn(1212, 1.2, 1.0)).toEqual({ inA: 1600, downsized: false });
  });

  it('không hạ khi cấp dưới < Kat_min × Ib hoặc mang tải > 90%', () => {
    // 1.2 × 590 = 708 → 800; 630 < 590 / 0,9 = 656 → giữ 800
    expect(pickOptimizedPanelBreakerIn(590, 1.2, 1.0)).toEqual({ inA: 800, downsized: false });
    // Kat_min 1.2 = Kat → không hạ
    expect(pickOptimizedPanelBreakerIn(526, 1.2, 1.2)).toEqual({ inA: 800, downsized: false });
  });

  it('không hạ dưới sàn In (CB lộ ra lớn nhất / In MBA)', () => {
    expect(pickOptimizedPanelBreakerIn(526, 1.2, 1.0, 700)).toEqual({ inA: 800, downsized: false });
  });
});

describe('pickElectronicIrA (phương án B)', () => {
  it('Ir = bội số 0,05 In nhỏ nhất ≥ mục tiêu', () => {
    expect(pickElectronicIrA(2500, 1.2 * 1677)).toBe(2125); // 0,85 In
    expect(pickElectronicIrA(400, 330)).toBe(340); // 0,85 In
  });
  it('không vượt In, không dưới 0,4 In', () => {
    expect(pickElectronicIrA(2000, 2012)).toBe(2000);
    expect(pickElectronicIrA(1000, 100)).toBe(400);
  });
});

const H = ['Tủ cấp nguồn', 'Mã lộ / Mã tủ', 'Tên tủ / Phụ tải', 'Loại', 'Số pha', 'P đặt (kW)', 'Hệ số Ksd/Kdt', 'Phương pháp đi dây', 'Chiều dài L (m)', 'Nhóm tải', 'Hệ số an toàn (Kat)'];

/** Tủ DB-X gồm n lộ tải thường p kW; Kat tủ để trống (theo dự án) hoặc nhập riêng */
const build = (n: number, p: number, katPanel: number | '' = '') =>
  buildProjectFromExcel(
    parseLoadMatrix([
      H,
      ['MSB-1', 'DB-X', 'Tủ X', 'DB', '3P', 0, 1, 'E', 30, '', katPanel],
      ...Array.from({ length: n }, (_, i) => ['DB-X', `P${i + 1}`, `Tải ${i + 1}`, 'LOAD', '3P', p, 1, 'E', 20, 'OTHER', '']),
    ]),
    'x'
  );
const calc = (p: Project, s: Partial<Project['settings']>) => {
  p.settings = { ...p.settings, katPanel: 1.2, ...s };
  const c = calculateSystem(p);
  return Object.values(c.nodesById).find((r) => r.code === 'DB-X')!;
};

describe('tối ưu CB tủ trong calculateSystem', () => {
  // Ib ≈ 530A (1.2 × Ib ≈ 636A → 800A khi chưa tối ưu)
  const ibTarget = 530;
  const probe = calc(build(6, 50), { cbDownsizeEnabled: false, cbElectronicIrEnabled: false });
  const pLoad = (50 * ibTarget) / probe.designCurrentA;

  it('tắt A và B → CB theo Kat × Ib như trước', () => {
    const r = calc(build(6, pLoad), { cbDownsizeEnabled: false, cbElectronicIrEnabled: false });
    expect(r.designCurrentA).toBeCloseTo(ibTarget, 0);
    expect(r.selectedBreakerInA).toBe(800);
    expect(r.breakerIrA).toBeUndefined();
  });

  it('A: hạ 800A → 630A, cáp chọn theo 630A, có ghi chú CB_OPTIMIZED', () => {
    const r = calc(build(6, pLoad), { cbElectronicIrEnabled: false });
    expect(r.selectedBreakerInA).toBe(630);
    expect(r.breakerDownsized).toBe(true);
    expect(r.correctedAmpacityA).toBeGreaterThanOrEqual(630);
    expect(r.issues.some((i) => i.code === 'CB_OPTIMIZED')).toBe(true);
    expect(r.issues.some((i) => i.code === 'CB_HIGH_LOAD')).toBe(false);
  });

  it('A: tủ nhập Kat riêng → không hạ cấp', () => {
    const r = calc(build(6, pLoad, 1.2), { cbElectronicIrEnabled: false });
    expect(r.selectedBreakerInA).toBe(800);
    expect(r.breakerDownsized).toBeUndefined();
  });

  it('chỉ B: ACB 800A bộ cắt điện tử chỉnh Ir sát Kat × Ib, cáp theo Ir', () => {
    const r = calc(build(6, pLoad), { cbDownsizeEnabled: false });
    expect(r.selectedBreakerInA).toBe(800);
    expect(r.selectedBreakerCurve).toBe('ELEC');
    expect(r.breakerIrA).toBe(640); // 0,80 × 800 ≥ 1.2 × 530 = 636
    expect(r.breakerLabel).toContain('Ir 640A');
    expect(r.correctedAmpacityA).toBeGreaterThanOrEqual(640);
    expect(r.issues.some((i) => i.code === 'CABLE_AMPACITY')).toBe(false);
  });

  it('A + B (mặc định): MCCB 630A điện tử, Ir = In', () => {
    const r = calc(build(6, pLoad), {});
    expect(r.selectedBreakerInA).toBe(630);
    expect(r.selectedBreakerCurve).toBe('ELEC');
    expect(r.breakerIrA).toBeUndefined();
  });
});
