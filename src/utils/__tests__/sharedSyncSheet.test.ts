/** Tờ sơ đồ Tủ hòa đồng bộ dùng chung 2 MSB trong xuất CAD / PDF (theo mẫu DB-SYNC). */
import { describe, expect, it } from 'vitest';
import { calculateSystem } from '../../engine/calculator';
import { PRESET_PROJECTS } from '../../data/presets';
import { ensureProjectSubstations } from '../treeHelpers';
import { buildTemplateSldDxfString, planTemplateSldSheets } from '../cadSldTemplateExport';
import type { Project } from '../../types/electrical';

const withSync = (enabled: boolean): Project => {
  const p: Project = structuredClone(PRESET_PROJECTS.find((x) => x.id === 'preset-multi-substation-tpl')!);
  p.substations = ensureProjectSubstations(p);
  const msbs = p.substations.flatMap((s) => s.msbs);
  // Mỗi MSB có ít nhất 1 lộ ưu tiên (MPĐ chỉ cấp tải ưu tiên + PCCC)
  msbs.forEach((m) => (m.rootMsb.children[0].priorityLoad = true));
  return {
    ...p,
    sharedSync: {
      enabled, code: 'MSB-SYNC', unitCount: 2, unitKva: 500, autoSelect: true,
      members: [
        { msbId: msbs[0].id, cableLengthM: 30 },
        { msbId: msbs[1].id, cableLengthM: 60 },
      ],
    },
  };
};

describe('Xuất CAD/PDF: tủ hòa đồng bộ dùng chung', () => {
  it('bật SYNC → tờ đầu là tủ hòa, có 2 tổ máy, ACB Q1..Q4 và 2 lộ ra đến MSB', () => {
    const p = withSync(true);
    const calc = calculateSystem(p);
    const sheets = planTemplateSldSheets(p, calc);
    expect(sheets[0].title).toContain('TỦ HÒA ĐỒNG BỘ DÙNG CHUNG MSB-SYNC');
    const texts = sheets[0].rec.prims.filter((x) => x.k === 'text').map((x) => (x as { value: string }).value);
    expect(texts.filter((t) => /^GENERATOR \d: /.test(t))).toHaveLength(2);
    for (const q of ['Q1', 'Q2', 'Q3', 'Q4']) expect(texts.some((t) => t.startsWith(`ACB(${q})`) || t.startsWith(`MCCB(${q})`))).toBe(true);
    expect(texts.some((t) => /^ĐẾN .*\(ƯU TIÊN \+ PCCC\)/.test(t))).toBe(true);
    expect(texts).toContain('AUTO-SYNCHRONIZE');
    expect(texts.some((t) => /\dAT$/.test(t) && !/\/0AT$/.test(t))).toBe(true);
    // MSB thành viên ghi nguồn dự phòng từ tủ hòa
    const all = sheets.flatMap((s) => s.rec.prims).filter((x) => x.k === 'text').map((x) => (x as { value: string }).value);
    expect(all).toContain('TỪ TỦ HÒA ĐỒNG BỘ MSB-SYNC');
    expect(buildTemplateSldDxfString(p, calc, 'ALL', null)).toContain('AUTO-SYNCHRONIZE');
  });

  it('tắt SYNC → không có tờ tủ hòa', () => {
    const p = withSync(false);
    expect(planTemplateSldSheets(p, calculateSystem(p)).some((s) => s.title.includes('TỦ HÒA'))).toBe(false);
  });
});
