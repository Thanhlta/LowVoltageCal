/**
 * Tủ hòa đồng bộ dùng chung 2 MSB: tổ máy chọn theo kịch bản vận hành nặng nhất của tổng 2 lộ ra.
 */
import { describe, expect, it } from 'vitest';
import { buildProjectFromExcel } from '../../utils/excelImportApply';
import { parseLoadMatrix } from '../../utils/excelImportExport';
import { calculateSystem } from '../calculator';
import { ensureProjectSubstations } from '../../utils/treeHelpers';
import type { Project } from '../../types/electrical';

const H = ['Tủ cấp nguồn', 'Mã lộ / Mã tủ', 'Tên tủ / Phụ tải', 'Loại', 'Số pha', 'P đặt (kW)', 'Hệ số Ksd/Kdt', 'Phương pháp đi dây', 'Chiều dài L (m)', 'Nhóm tải', 'Tải ưu tiên (MPĐ)'];
const build = (both: boolean, enabled = true): Project => {
  const p = buildProjectFromExcel(
    parseLoadMatrix([
      H,
      ['MSB-1', 'MSB-1', 'MSB ưu tiên', 'MSB', '3P', 0, 1, '', '', '', ''],
      ['MSB-1', 'P1', 'Tải ưu tiên', 'LOAD', '3P', 200, 1, 'E', 20, 'OTHER', 'x'],
      ['MSB-1', 'P2', 'Tải thường', 'LOAD', '3P', 100, 1, 'E', 20, 'OTHER', ''],
      ['MSB-1', 'PCCC', 'Bơm PCCC', 'LOAD', '3P', 75, 1, 'E', 20, 'FIRE_PUMP', ''],
      ['MSB-2', 'MSB-2', 'MSB không ưu tiên', 'MSB', '3P', 0, 1, '', '', '', ''],
      ['MSB-2', 'N1', 'Tải MSB-2', 'LOAD', '3P', 300, 1, 'E', 20, 'OTHER', ''],
    ]),
    'x'
  );
  const msbs = ensureProjectSubstations(p).flatMap((s) => s.msbs);
  const id = (c: string) => msbs.find((m) => m.rootMsb.code === c)!.id;
  return {
    ...p,
    sharedSync: {
      enabled, code: 'SYNC-01', priorityMsbId: id('MSB-1'), nonPriorityMsbId: id('MSB-2'),
      nonPriorityOnGridLoss: both, unitCount: 2, unitKva: 500, autoSelect: true,
      priorityCableLengthM: 30, nonPriorityCableLengthM: 80,
    },
  };
};

describe('Tủ SYNC dùng chung 2 MSB', () => {
  it('đủ 2 MSB → có kết quả SYNC, 3 kịch bản, 2 lộ ra', () => {
    const r = calculateSystem(build(false)).sharedSync!;
    expect(r).toBeDefined();
    expect(r.scenarios.map((s) => s.key)).toEqual(['GRID_LOSS_PRIORITY', 'GRID_LOSS_BOTH', 'FIRE']);
    expect(r.outputs.map((o) => o.msbCode)).toEqual(['MSB-1', 'MSB-2']);
  });

  it('mất lưới chỉ MSB ưu tiên: chỉ tính tải đánh dấu ưu tiên, lộ không ưu tiên không đóng khi mất lưới', () => {
    const r = calculateSystem(build(false)).sharedSync!;
    const prio = r.scenarios.find((s) => s.key === 'GRID_LOSS_PRIORITY')!;
    expect(prio.applies).toBe(true);
    expect(prio.nonPriorityKva).toBe(0);
    // chỉ P1 (200 kW) ưu tiên, không gồm P2 và PCCC
    expect(prio.totalKw).toBeLessThan(260);
    expect(r.outputs[1].energizedIn).not.toContain('Mất lưới');
  });

  it('cấp cả 2 MSB: tổ máy lớn hơn, kịch bản 2 MSB quyết định', () => {
    const a = calculateSystem(build(false)).sharedSync!;
    const b = calculateSystem(build(true)).sharedSync!;
    expect(b.governingCase).toBe('GRID_LOSS_BOTH');
    expect(b.unitKva).toBeGreaterThan(a.unitKva);
    expect(b.outputs[1].energizedIn).toContain('Mất lưới');
  });

  it('tổng số tổ máy chỉ tính 1 lần; tắt SYNC thì không có kết quả', () => {
    const c = calculateSystem(build(false));
    expect(c.totals.totalGenCount).toBe(2);
    expect(calculateSystem(build(false, false)).sharedSync).toBeUndefined();
  });

  it('MSB thành viên không báo quá tải MPĐ riêng (kiểm tra ở cấp tủ SYNC)', () => {
    const c = calculateSystem(build(true));
    const codes = Object.values(c.msbsById).flatMap((m) => m.generator.issues.map((i) => i.code));
    expect(codes).not.toContain('GEN_OVERLOAD');
  });
});
