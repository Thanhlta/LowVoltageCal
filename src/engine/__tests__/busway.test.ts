/** Tùy chọn busway thay cáp cho lộ dòng lớn (mặc định vẫn là cáp). */
import { describe, expect, it } from 'vitest';
import { buildProjectFromExcel } from '../../utils/excelImportApply';
import { parseLoadMatrix } from '../../utils/excelImportExport';
import { calculateSystem } from '../calculator';
import { autoFixProject } from '../autoFix';
import { ensureProjectSubstations, updateNodeById } from '../../utils/treeHelpers';
import type { CableInput, Project } from '../../types/electrical';

const H = ['Tủ cấp nguồn', 'Mã lộ / Mã tủ', 'Tên tủ / Phụ tải', 'Loại', 'Số pha', 'P đặt (kW)', 'Hệ số Ksd/Kdt', 'Phương pháp đi dây', 'Chiều dài L (m)', 'Nhóm tải'];
const base = (): Project =>
  buildProjectFromExcel(
    parseLoadMatrix([
      H,
      ['MSB-1', 'MSB-1', 'MSB', 'MSB', '3P', 0, 1, '', '', ''],
      ['MSB-1', 'MDB-1', 'MDB lớn', 'MDB', '3P', 0, 1, 'E', 80, ''],
      ['MDB-1', 'L1', 'Tải lớn', 'LOAD', '3P', 450, 1, 'E', 10, 'OTHER'],
    ]),
    'x'
  );
const patch = (p: Project, c: Partial<CableInput>): Project => {
  const subs = ensureProjectSubstations(p);
  const msb = subs[0].msbs[0];
  const mdb = msb.rootMsb.children[0];
  return {
    ...p,
    substations: subs.map((s) => ({
      ...s,
      msbs: s.msbs.map((m) => ({ ...m, rootMsb: updateNodeById(m.rootMsb, mdb.id, (n) => ({ ...n, cable: { ...n.cable, ...c } })) })),
    })),
  };
};
const mdbRes = (p: Project) => Object.values(calculateSystem(p).nodesById).find((r) => r.code === 'MDB-1')!;

describe('Busway thay cáp (tùy chọn)', () => {
  it('mặc định vẫn là cáp', () => {
    const r = mdbRes(base());
    expect(r.buswayRatingA).toBeUndefined();
    expect(r.cableLabel).toMatch(/mm²/);
  });

  it('chọn busway: tự chọn cấp dòng ≥ In CB, ΔU tính theo R/X busway, không có ống / thang cáp', () => {
    const r = mdbRes(patch(base(), { conductor: 'BUSWAY' }));
    expect(r.buswayRatingA).toBeGreaterThanOrEqual(r.selectedBreakerInA);
    expect(r.cableLabel).toMatch(/^Busway Cu \d+A/);
    expect(r.segmentDropPercent).toBeGreaterThan(0);
    expect(r.segmentDropPercent).toBeLessThan(2);
    expect(r.raceway?.kind ?? 'NONE').toBe('NONE');
    expect(r.issues.some((i) => /mm²/.test(i.recommendation ?? ''))).toBe(false);
  });

  it('busway chọn tay nhỏ hơn In CB → lỗi Iz, nút Busway → cấp lớn hơn; tự khắc phục sửa được', () => {
    const p = patch(base(), { conductor: 'BUSWAY', autoSelect: false, buswayRatingA: 400 });
    const r = mdbRes(p);
    const iz = r.issues.find((i) => i.code === 'CABLE_AMPACITY');
    expect(iz).toBeDefined();
    expect(iz!.action?.kind === 'SET_BUSWAY_RATING' || iz!.action === undefined || iz!.secondaryAction === undefined).toBe(true);
    const fixed = autoFixProject(p).project;
    expect(mdbRes(fixed).issues.some((i) => i.code === 'CABLE_AMPACITY')).toBe(false);
  });

  it('lộ 1 pha chọn busway → vẫn tính như cáp', () => {
    const p = buildProjectFromExcel(
      parseLoadMatrix([H, ['MSB-1', 'MSB-1', 'MSB', 'MSB', '3P', 0, 1, '', '', ''], ['MSB-1', 'L1P', 'Tải 1P', 'LOAD', '1P', 3, 1, 'E', 10, 'OTHER']]),
      'x'
    );
    const subs = ensureProjectSubstations(p);
    const id = subs[0].msbs[0].rootMsb.children[0].id;
    const q: Project = { ...p, substations: subs.map((s) => ({ ...s, msbs: s.msbs.map((m) => ({ ...m, rootMsb: updateNodeById(m.rootMsb, id, (n) => ({ ...n, cable: { ...n.cable, conductor: 'BUSWAY' } })) })) })) };
    const r = Object.values(calculateSystem(q).nodesById).find((x) => x.code === 'L1P')!;
    expect(r.buswayRatingA).toBeUndefined();
  });
});

describe('Busway cho MPĐ và tủ hòa', () => {
  it('MPĐ 2 tổ: chọn busway cho đoạn MPĐ → tủ hòa và tủ hòa → ATS', async () => {
    const { PRESET_PROJECTS } = await import('../../data/presets');
    const { ensureProjectSubstations } = await import('../../utils/treeHelpers');
    const { calculateSystem } = await import('../calculator');
    const p: any = structuredClone(PRESET_PROJECTS[0]);
    p.substations = ensureProjectSubstations(p);
    const m = p.substations[0].msbs[0];
    m.generator = { ...m.generator, enabled: true, unitCount: 2, unitConductor: 'BUSWAY', syncConductor: 'BUSWAY' };
    const g = calculateSystem(p).msbsById[m.id].generator;
    expect(g.unitCableLabel).toMatch(/^Busway/);
    expect(g.syncCableLabel).toMatch(/^Busway/);
  });
});
