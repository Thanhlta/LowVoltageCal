/** Các lỗi rà soát 17/12/2026: cáp tủ bù song song, tủ 1 pha có nhánh con, UPS 1P/1P. */
import { describe, expect, it } from 'vitest';
import { PRESET_PROJECTS } from '../../data/presets';
import { buildProjectFromExcel } from '../../utils/excelImportApply';
import { parseLoadMatrix } from '../../utils/excelImportExport';
import { ensureProjectSubstations, updateNodeById } from '../../utils/treeHelpers';
import { calculateSystem } from '../calculator';
import type { Project } from '../../types/electrical';

describe('Rà soát 17/12', () => {
  it('tủ bù dòng lớn: cáp chạy nhiều sợi song song, Iz ≥ In CB', () => {
    const p = PRESET_PROJECTS[0];
    const subs = ensureProjectSubstations(p);
    const q: Project = {
      ...p,
      substations: subs.map((s) => ({
        ...s,
        msbs: s.msbs.map((m) => ({ ...m, capacitor: { ...m.capacitor, enabled: true, stepSizeKvar: 50, manualSteps: 10 } })),
      })),
    };
    const cap = Object.values(calculateSystem(q).msbsById)[0].capacitor;
    expect(cap.installedKvar).toBe(500);
    expect(cap.breakerInA).toBeGreaterThanOrEqual(800);
    const m = /^(\d+)×\(Cu\/XLPE\/PVC 3x(\d+)/.exec(cap.cableLabel);
    expect(m).not.toBeNull();
    expect(Number(m![1])).toBeGreaterThanOrEqual(2);
  });

  const H = ['Tủ cấp nguồn', 'Mã lộ / Mã tủ', 'Tên tủ / Phụ tải', 'Loại', 'Số pha', 'P đặt (kW)', 'Hệ số Ksd/Kdt', 'Phương pháp đi dây', 'Chiều dài L (m)', 'Nhóm tải'];
  const build = () =>
    buildProjectFromExcel(
      parseLoadMatrix([
        H,
        ['MSB-1', 'MSB-1', 'MSB', 'MSB', '3P', 0, 1, '', '', ''],
        ['MSB-1', 'DB-1P', 'Tủ 1 pha', 'DB', '1P_L1', 0, 1, 'B1', 20, ''],
        ['DB-1P', 'L1', 'Ổ cắm', 'LOAD', '1P_L1', 4.6, 1, 'B1', 15, 'SOCKET'],
      ]),
      'x'
    );

  it('tủ khai báo 1 pha có nhánh con: Ib theo U pha (≈ 3× dòng 3 pha), dồn vào đúng pha', () => {
    // Nhập Excel luôn đặt tủ 3P; trường hợp này xảy ra khi đổi pha tủ trên giao diện
    const p0 = build();
    const subs = ensureProjectSubstations(p0);
    const id = subs[0].msbs[0].rootMsb.children[0].id;
    const p: Project = {
      ...p0,
      substations: subs.map((s) => ({
        ...s,
        msbs: s.msbs.map((m) => ({ ...m, rootMsb: updateNodeById(m.rootMsb, id, (n) => ({ ...n, phase: '1P_L1' })) })),
      })),
    };
    const r = Object.values(calculateSystem(p).nodesById).find((x) => x.code === 'DB-1P')!;
    // 4.6 kW, cosφ ~0.8–0.9, 230 V → ~22–25 A (công thức 3 pha sẽ chỉ ~7–8 A)
    expect(r.designCurrentA).toBeGreaterThan(18);
    expect(r.phaseCurrentsA.L2 + r.phaseCurrentsA.L3).toBe(0);
  });

  it('tủ UPS 1 pha vào / 1 pha ra (tủ để 3P): tính như mạch 1 pha', () => {
    const p = build();
    const subs = ensureProjectSubstations(p);
    const db = subs[0].msbs[0].rootMsb.children[0];
    const q: Project = {
      ...p,
      substations: subs.map((s) => ({
        ...s,
        msbs: s.msbs.map((m) => ({
          ...m,
          rootMsb: updateNodeById(m.rootMsb, db.id, (n) => ({
            ...n,
            phase: '3P',
            ups: { ...(n.ups as any), enabled: true, phaseMode: '1P_1P' },
          })),
        })),
      })),
    };
    const r = Object.values(calculateSystem(q).nodesById).find((x) => x.code === 'DB-1P')!;
    expect(r.designCurrentA).toBeGreaterThan(18);
  });
});
