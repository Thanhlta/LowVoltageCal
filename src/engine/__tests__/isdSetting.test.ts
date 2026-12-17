/**
 * Bộ cắt điện tử chỉnh Isd: lỗi cắt từ (MAG_TRIP) ở tuyến MCCB/ACB dài được xử lý bằng chỉnh Isd trước khi tăng cáp.
 */
import { describe, expect, it } from 'vitest';
import { buildProjectFromExcel } from '../../utils/excelImportApply';
import { parseLoadMatrix } from '../../utils/excelImportExport';
import { calculateSystem, magTripMultiplier } from '../calculator';
import { autoFixProject } from '../autoFix';
import { ensureProjectSubstations } from '../../utils/treeHelpers';
import type { DistributionNode, Project } from '../../types/electrical';

const H = ['Tủ cấp nguồn', 'Mã lộ / Mã tủ', 'Tên tủ / Phụ tải', 'Loại', 'Số pha', 'P đặt (kW)', 'Hệ số Ksd/Kdt', 'Phương pháp đi dây', 'Chiều dài L (m)', 'Nhóm tải'];
const build = () =>
  buildProjectFromExcel(
    parseLoadMatrix([
      H,
      ['MSB-1', 'DB-FAR', 'Tủ xa', 'DB', '3P', 0, 1, 'E', 160, ''],
      ['DB-FAR', 'H1', 'Tải 50kW', 'LOAD', '3P', 50, 1, 'E', 10, 'OTHER'],
      ['DB-FAR', 'H2', 'Tải 50kW', 'LOAD', '3P', 50, 1, 'E', 10, 'OTHER'],
    ]),
    'x'
  );
const find = (p: Project, code: string): DistributionNode => {
  let hit: DistributionNode | undefined;
  const walk = (n: DistributionNode) => { if (n.code === code) hit = n; n.children.forEach(walk); };
  ensureProjectSubstations(p).forEach((s) => s.msbs.forEach((m) => walk(m.rootMsb)));
  return hit!;
};
const res = (p: Project, code: string) => calculateSystem(p).nodesById[find(p, code).id];

describe('Chỉnh định Isd bộ cắt điện tử', () => {
  it('ngưỡng cắt nguồn = 1,1 × Isd; chọn lọc vẫn theo 7,2 In', () => {
    expect(magTripMultiplier('ELEC', 'MCCB', 'max', 4)).toBeCloseTo(4.4);
    expect(magTripMultiplier('ELEC', 'ACB', 'max')).toBeCloseTo(8.8);
    expect(magTripMultiplier('ELEC', 'MCCB', 'min', 4)).toBe(7.2);
  });

  it('MCCB tuyến dài lỗi cắt từ → đề xuất chỉnh Isd trước, áp dụng thì hết lỗi mà không đổi cáp', () => {
    const p = build();
    const r0 = res(p, 'DB-FAR');
    const mag = r0.issues.find((i) => i.code === 'MAG_TRIP');
    expect(r0.selectedBreakerType).toBe('MCCB');
    expect(mag?.action?.kind).toBe('SET_BREAKER_ISD');
    const isd = mag!.action!.valueNum!;
    expect(isd).toBeGreaterThanOrEqual(3);
    find(p, 'DB-FAR').breaker = { ...find(p, 'DB-FAR').breaker, curve: 'ELEC', isdMultiple: isd };
    const r1 = res(p, 'DB-FAR');
    expect(r1.issues.some((i) => i.code === 'MAG_TRIP')).toBe(false);
    expect(r1.selectedSectionMm2 * r1.selectedRuns).toBe(r0.selectedSectionMm2 * r0.selectedRuns);
    expect(r1.breakerLabel).toContain(`Isd ${isd}×Ir`);
  });

  it('Tự động khắc phục dùng Isd, không tăng cáp cho lỗi cắt từ', () => {
    const p = build();
    const before = res(p, 'DB-FAR');
    const fixed = autoFixProject(p).project;
    const n = find(fixed, 'DB-FAR');
    expect(n.breaker.curve).toBe('ELEC');
    expect(n.breaker.isdMultiple).toBeDefined();
    const after = res(fixed, 'DB-FAR');
    expect(after.issues.some((i) => i.code === 'MAG_TRIP')).toBe(false);
    expect(after.selectedSectionMm2 * after.selectedRuns).toBe(before.selectedSectionMm2 * before.selectedRuns);
  });
});
