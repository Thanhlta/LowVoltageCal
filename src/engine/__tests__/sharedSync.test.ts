/**
 * Tủ hòa đồng bộ dùng chung nhiều MSB: MPĐ chỉ cấp tải ưu tiên + luôn chạy + PCCC của từng MSB;
 * tổ máy theo kịch bản nặng hơn của tổng các MSB; lộ SYNC → MSB theo tải ưu tiên / PCCC của MSB đó.
 */
import { describe, expect, it } from 'vitest';
import { buildProjectFromExcel } from '../../utils/excelImportApply';
import { parseLoadMatrix } from '../../utils/excelImportExport';
import { calculateSystem, resolveSharedSync } from '../calculator';
import { ensureProjectSubstations } from '../../utils/treeHelpers';
import type { Project } from '../../types/electrical';

const H = ['Tủ cấp nguồn', 'Mã lộ / Mã tủ', 'Tên tủ / Phụ tải', 'Loại', 'Số pha', 'P đặt (kW)', 'Hệ số Ksd/Kdt', 'Phương pháp đi dây', 'Chiều dài L (m)', 'Nhóm tải', 'Tải ưu tiên (MPĐ)'];
const build = (opts: { enabled?: boolean; three?: boolean; legacy?: boolean } = {}): Project => {
  const { enabled = true, three = false, legacy = false } = opts;
  const p = buildProjectFromExcel(
    parseLoadMatrix([
      H,
      ['MSB-1', 'MSB-1', 'MSB 1', 'MSB', '3P', 0, 1, '', '', '', ''],
      ['MSB-1', 'P1', 'Tải ưu tiên', 'LOAD', '3P', 200, 1, 'E', 20, 'OTHER', 'x'],
      ['MSB-1', 'P2', 'Tải thường', 'LOAD', '3P', 100, 1, 'E', 20, 'OTHER', ''],
      ['MSB-1', 'PCCC', 'Bơm PCCC', 'LOAD', '3P', 75, 1, 'E', 20, 'FIRE_PUMP', ''],
      ['MSB-2', 'MSB-2', 'MSB 2', 'MSB', '3P', 0, 1, '', '', '', ''],
      ['MSB-2', 'N1', 'Tải thường MSB-2', 'LOAD', '3P', 300, 1, 'E', 20, 'OTHER', ''],
      ['MSB-2', 'N2', 'Tải ưu tiên MSB-2', 'LOAD', '3P', 50, 1, 'E', 20, 'OTHER', 'x'],
      ...(three
        ? [
            ['MSB-3', 'MSB-3', 'MSB 3', 'MSB', '3P', 0, 1, '', '', '', ''],
            ['MSB-3', 'F3', 'Quạt hút khói', 'LOAD', '3P', 30, 1, 'E', 20, 'SMOKE_FAN', ''],
            ['MSB-3', 'T3', 'Tải thường MSB-3', 'LOAD', '3P', 400, 1, 'E', 20, 'OTHER', ''],
          ]
        : []),
    ]),
    'x'
  );
  const msbs = ensureProjectSubstations(p).flatMap((s) => s.msbs);
  const id = (c: string) => msbs.find((m) => m.rootMsb.code === c)!.id;
  return {
    ...p,
    sharedSync: legacy
      ? {
          enabled, code: 'SYNC-01', priorityMsbId: id('MSB-1'), nonPriorityMsbId: id('MSB-2'),
          nonPriorityOnGridLoss: true, unitCount: 2, unitKva: 500, autoSelect: true,
          priorityCableLengthM: 30, nonPriorityCableLengthM: 80,
        }
      : {
          enabled, code: 'SYNC-01', unitCount: 2, unitKva: 500, autoSelect: true,
          members: msbs.map((m, i) => ({ msbId: m.id, cableLengthM: 30 + 50 * i })),
        },
  };
};

const kw = (code: string, p: Project) => {
  const c = calculateSystem(p);
  return Object.values(c.nodesById).find((n) => n.code === code)!;
};

describe('Tủ SYNC dùng chung nhiều MSB', () => {
  it('2 kịch bản (mất lưới / cháy), mỗi MSB một lộ ra', () => {
    const r = calculateSystem(build()).sharedSync!;
    expect(r.scenarios.map((s) => s.key)).toEqual(['GRID_LOSS', 'FIRE']);
    expect(r.outputs.map((o) => o.msbCode)).toEqual(['MSB-1', 'MSB-2']);
    expect(r.memberMsbCodes).toEqual(['MSB-1', 'MSB-2']);
  });

  it('chỉ tính tải ưu tiên của từng MSB, không tính tải không ưu tiên', () => {
    const p = build();
    const r = calculateSystem(p).sharedSync!;
    const g = r.scenarios.find((s) => s.key === 'GRID_LOSS')!;
    // MSB-1: chỉ P1 (200 kW); MSB-2: chỉ N2 (50 kW) — không gồm P2 (100 kW), N1 (300 kW)
    expect(g.totalKw).toBeGreaterThan(200);
    expect(g.totalKw).toBeLessThan(320);
    const m2 = g.perMsb.find((x) => x.msbCode === 'MSB-2')!;
    expect(m2.kva).toBeLessThan(80);
    expect(kw('N1', p)).toBeDefined();
  });

  it('lộ SYNC → MSB theo tải ưu tiên / PCCC của riêng MSB đó', () => {
    const r = calculateSystem(build()).sharedSync!;
    const [o1, o2] = r.outputs;
    // MSB-2 chỉ ~50 kW ưu tiên → lộ nhỏ hơn hẳn lộ MSB-1 (~200 kW), không theo 350 kW toàn MSB-2
    expect(o2.maxCurrentA).toBeLessThan(o1.maxCurrentA);
    expect(o2.maxCurrentA).toBeLessThan(150);
    expect(o2.energizedIn).toContain('Mất lưới');
    expect(o1.energizedIn).toContain('Cháy');
  });

  it('3 MSB: MSB chỉ có PCCC → lộ đóng khi cháy, công suất theo tổng tải ưu tiên / PCCC', () => {
    const r = calculateSystem(build({ three: true })).sharedSync!;
    expect(r.outputs).toHaveLength(3);
    const o3 = r.outputs[2];
    expect(o3.energizedIn).toEqual(['Cháy']);
    const fire = r.scenarios.find((s) => s.key === 'FIRE')!;
    expect(fire.perMsb.find((x) => x.msbCode === 'MSB-3')!.kva).toBeGreaterThan(20);
  });

  it('tổng số tổ máy chỉ tính 1 lần (2 và 3 MSB); tắt SYNC thì không có kết quả', () => {
    expect(calculateSystem(build()).totals.totalGenCount).toBe(2);
    expect(calculateSystem(build({ three: true })).totals.totalGenCount).toBe(2);
    expect(calculateSystem(build({ enabled: false })).sharedSync).toBeUndefined();
  });

  it('MSB thành viên không báo quá tải MPĐ riêng (kiểm tra ở cấp tủ SYNC)', () => {
    const c = calculateSystem(build());
    const codes = Object.values(c.msbsById).flatMap((m) => m.generator.issues.map((i) => i.code));
    expect(codes).not.toContain('GEN_OVERLOAD');
  });

  it('cấu hình cũ (MSB ưu tiên / không ưu tiên) tự chuyển: vẫn chỉ tính tải ưu tiên của MSB-2', () => {
    const p = build({ legacy: true });
    expect(resolveSharedSync(p)!.members).toHaveLength(2);
    const r = calculateSystem(p).sharedSync!;
    expect(r.outputs[1].maxCurrentA).toBeLessThan(150);
  });
});
