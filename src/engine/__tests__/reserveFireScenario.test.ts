import { describe, expect, it } from 'vitest';
import * as presets from '../../data/presets';
import { calculateSystem } from '../calculator';
import { computeLoadActivity } from '../operatingModes';

const baseProject = () => {
  const list: any = (presets as any).PRESET_PROJECTS ?? Object.values(presets).find(Array.isArray);
  const p0 = list[0];
  return structuredClone(typeof p0?.build === 'function' ? p0.build() : (p0.project ?? p0));
};

/** MSB: tải thường 100kW, ưu tiên chiếu sáng 40kW, ưu tiên HVAC 20kW, bơm PCCC 75kW (+ bơm dự phòng 75kW Ksd 0) */
const project = () => {
  const p = baseProject();
  const sub = p.substations[0];
  const msb = sub.msbs[0].rootMsb;
  const tpl = structuredClone(msb.children.find((c: any) => c.kind === 'DB').children[0]);
  const mk = (id: string, kw: number, extra: any = {}) => ({
    ...structuredClone(tpl), id, code: id, name: id, ratedPowerKw: kw, demandFactor: 1, efficiency: 1, cosPhi: 0.85,
    phase: '3P', category: 'OTHER', priorityLoad: false, modeRole: undefined, children: [],
    cable: { ...tpl.cable, lengthM: 20, autoSelect: true, preferredRuns: undefined },
    breaker: { ...tpl.breaker, autoSelect: true }, ...extra,
  });
  msb.demandFactor = 1;
  msb.children = [
    mk('normal', 100),
    mk('light', 40, { priorityLoad: true, category: 'LIGHTING' }),
    mk('ahu', 20, { priorityLoad: true, category: 'HVAC' }),
    mk('fp', 75, { category: 'FIRE_PUMP' }),
    mk('fpStandby', 75, { category: 'FIRE_PUMP', demandFactor: 0 }),
  ];
  sub.msbs[0].capacitor = { ...sub.msbs[0].capacitor, enabled: false };
  sub.msbs[0].generator = { ...sub.msbs[0].generator, enabled: true, autoSelect: true, operationMode: 'PRIORITY_ONLY', priorityBusSplit: false };
  return p;
};

describe('Dự phòng phát triển, kịch bản cháy KB2b, Ksd = 0', () => {
  it('Ksd = 0: bơm dự phòng không cộng vào tủ, nhưng lộ riêng vẫn chọn theo công suất đầy đủ', () => {
    const c = calculateSystem(project());
    expect(c.substations[0].transformer.modeLoads!.FIRE.pKw).toBeCloseTo(75, 0);
    expect(c.nodesById['fpStandby'].designCurrentA).toBeGreaterThan(120);
    expect(c.nodesById['fpStandby'].kFactor).toBe(0);
  });

  it('dự phòng 20%: S thiết kế MPĐ nhân 1.2 cho tải không phải PCCC, % tải theo tải thực', () => {
    const p = project();
    p.settings.developmentReservePercent = 20;
    const gen = calculateSystem(p).substations[0].msbs[0].generator;
    const s1 = gen.caseLoads!.GRID_LOSS.sKva;
    expect(gen.designCaseKva!.GRID_LOSS).toBeCloseTo(s1 * 1.2, 1);
    // TH2 chỉ PCCC → không nhân dự phòng
    expect(gen.designCaseKva!.FIRE).toBeCloseTo(gen.caseLoads!.FIRE.sKva, 1);
    expect(gen.loadingPercent).toBeCloseTo((gen.caseLoads![gen.governingCase!].sKva / gen.totalGenKva) * 100, 0);
  });

  it('dự phòng 20%: S thiết kế MBA = S bình thường × 1.2', () => {
    const p = project();
    p.settings.developmentReservePercent = 20;
    const tr = calculateSystem(p).substations[0].transformer;
    expect(tr.designKva).toBeCloseTo(tr.modeLoads!.NORMAL.sKva * 1.2, 1);
  });

  it('KB2b: khi cháy cắt HVAC ưu tiên, giữ tải ưu tiên khác + PCCC', () => {
    const p = project();
    p.settings.fireScenario = 'KEEP_ESSENTIAL';
    const a = computeLoadActivity(p.substations[0].msbs[0].rootMsb, { fireKeepsEssential: true });
    expect(a.get('light')!.FIRE).toBe(true);
    expect(a.get('ahu')!.FIRE).toBe(false);
    expect(a.get('normal')!.FIRE).toBe(false);
    const c = calculateSystem(p);
    expect(c.substations[0].transformer.modeLoads!.FIRE.pKw).toBeCloseTo(115, 0);
    // Dự phòng chỉ nhân phần không phải PCCC: (40 × 1.2 + 75) kW
    p.settings.developmentReservePercent = 20;
    const gen = calculateSystem(p).substations[0].msbs[0].generator;
    expect(gen.designCaseKva!.FIRE).toBeCloseTo((40 * 1.2 + 75) / 0.85, 0);
  });
});
