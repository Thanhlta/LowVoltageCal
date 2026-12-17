/** Dự án nhiều tủ MSB: xuất CAD / PDF đặt 2 MSB cạnh nhau trên cùng một tờ */
import { describe, expect, it } from 'vitest';
import { calculateSystem } from '../../engine/calculator';
import { PRESET_PROJECTS } from '../../data/presets';
import { ensureProjectSubstations } from '../treeHelpers';
import { planTemplateSldSheets } from '../cadSldTemplateExport';
import type { Project } from '../../types/electrical';

describe('Xuất SLD: nhiều MSB đặt cạnh nhau', () => {
  it('2 MSB đầu tiên chung 1 tờ, tiếp theo là tờ tủ nhánh của chúng', () => {
    const p: Project = structuredClone(PRESET_PROJECTS.find((x) => x.id === 'preset-multi-substation-tpl')!);
    p.substations = ensureProjectSubstations(p);
    const msbs = p.substations.flatMap((s) => s.msbs);
    expect(msbs.length).toBeGreaterThanOrEqual(2);
    const sheets = planTemplateSldSheets(p, calculateSystem(p));
    const [a, b] = msbs.map((m) => m.rootMsb.code);
    const first = sheets[0];
    expect(first.title).toContain(`${a} & ${b}`);
    const texts = first.rec.prims.filter((x) => x.k === 'text').map((x) => (x as { value: string }).value);
    expect(texts.some((t) => t.includes(a))).toBe(true);
    expect(texts.some((t) => t.includes(b))).toBe(true);
    // Không còn tờ MSB riêng cho 2 tủ đã ghép
    expect(sheets.filter((s) => s.title.includes(`TỦ ĐIỆN TỔNG ${b}`) && !s.title.includes('&'))).toHaveLength(0);
    // Tờ gộp rộng hơn tờ một tủ nhánh
    expect(first.rec.maxX - first.rec.minX).toBeGreaterThan(sheets[1].rec.maxX - sheets[1].rec.minX);
  });
});
