import { describe, expect, it } from 'vitest';
import * as presets from '../../data/presets';
import { calculateSystem } from '../calculator';
import { computeLoadActivity } from '../operatingModes';

const baseProject = () => {
  const list: any = (presets as any).PRESET_PROJECTS ?? Object.values(presets).find(Array.isArray);
  const p0 = list[0];
  return structuredClone(typeof p0?.build === 'function' ? p0.build() : (p0.project ?? p0));
};

/** MSB với: 1 tủ tải thường 100kW, 1 tải ưu tiên 40kW, 1 bơm PCCC 75kW, 1 quạt hút khói 30kW */
const modeProject = () => {
  const p = baseProject();
  const sub = p.substations[0];
  const msb = sub.msbs[0].rootMsb;
  const tpl = structuredClone(msb.children.find((c: any) => c.kind === 'DB').children[0]);
  const mk = (id: string, kw: number, extra: any = {}) => ({
    ...structuredClone(tpl), id, code: id, name: id, ratedPowerKw: kw, demandFactor: 1, efficiency: 1, cosPhi: 0.85,
    phase: '3P', category: 'OTHER', priorityLoad: false, children: [],
    cable: { ...tpl.cable, lengthM: 20, autoSelect: true, preferredRuns: undefined },
    breaker: { ...tpl.breaker, autoSelect: true }, ...extra,
  });
  msb.demandFactor = 1;
  msb.children = [
    mk('normal', 100),
    mk('prio', 40, { priorityLoad: true }),
    mk('fp', 75, { category: 'FIRE_PUMP' }),
    mk('smoke', 30, { category: 'SMOKE_FAN' }),
  ];
  sub.msbs[0].capacitor = { ...sub.msbs[0].capacitor, enabled: false };
  sub.msbs[0].generator = { ...sub.msbs[0].generator, enabled: true, autoSelect: true, operationMode: 'PRIORITY_ONLY', priorityBusSplit: false };
  return p;
};

describe('Chế độ vận hành Bình thường / Cháy / Mất lưới', () => {
  it('vai trò mặc định: PCCC chỉ chạy khi Cháy; ưu tiên chạy Bình thường & Mất lưới (không cháy)', () => {
    const p = modeProject();
    const a = computeLoadActivity(p.substations[0].msbs[0].rootMsb);
    expect(a.get('normal')).toEqual({ NORMAL: true, FIRE: false, GRID_LOSS: false });
    expect(a.get('prio')).toEqual({ NORMAL: true, FIRE: false, GRID_LOSS: true });
    expect(a.get('fp')).toEqual({ NORMAL: false, FIRE: true, GRID_LOSS: false });
    expect(a.get('smoke')).toEqual({ NORMAL: false, FIRE: true, GRID_LOSS: false });
  });

  it('MBA theo chế độ nặng hơn giữa Bình thường (140kW) và Cháy (105kW), không cộng cả 245kW', () => {
    const c = calculateSystem(modeProject());
    const tr = c.substations[0].transformer;
    expect(tr.governingMode).toBe('NORMAL');
    expect(tr.modeLoads!.NORMAL.pKw).toBeCloseTo(140, 0);
    expect(tr.modeLoads!.FIRE.pKw).toBeCloseTo(105, 0);
    expect(tr.modeLoads!.GRID_LOSS.pKw).toBeCloseTo(40, 0);
    expect(tr.loadAfterKw).toBeCloseTo(140, 0);
  });

  it('MPĐ chỉ tải ưu tiên: max(mất lưới không cháy = ưu tiên 40kW, khi cháy = PCCC 105kW) = 105kW', () => {
    const c = calculateSystem(modeProject());
    const gen = c.substations[0].msbs[0].generator;
    expect(gen.caseLoads!.GRID_LOSS.pKw).toBeCloseTo(40, 0);
    expect(gen.caseLoads!.FIRE.pKw).toBeCloseTo(105, 0);
    expect(gen.governingCase).toBe('FIRE');
    expect(gen.requiredKw).toBeCloseTo(105, 0);
  });

  it('MPĐ toàn bộ tải: TH1 không cháy = mọi tải trừ PCCC (140kW), TH2 cháy = PCCC (105kW) → 140kW, không cộng 245kW', () => {
    const p = modeProject();
    p.substations[0].msbs[0].generator.operationMode = 'ALL_LOADS';
    const gen = calculateSystem(p).substations[0].msbs[0].generator;
    expect(gen.caseLoads!.GRID_LOSS.pKw).toBeCloseTo(140, 0);
    expect(gen.governingCase).toBe('GRID_LOSS');
    expect(gen.requiredKw).toBeCloseTo(140, 0);
  });

  it('lộ bơm PCCC vẫn chọn cáp / CB theo dòng của chính nó dù không chạy ở chế độ Bình thường', () => {
    const c = calculateSystem(modeProject());
    const fp = c.nodesById['fp'];
    expect(fp.governingMode).toBe('FIRE');
    expect(fp.designCurrentA).toBeGreaterThan(120);
  });

  it('tích tay ghi đè vai trò: tải thường chạy cả khi mất lưới', () => {
    const p = modeProject();
    p.substations[0].msbs[0].rootMsb.children[0].modeOverride = { GRID_LOSS: true };
    const c = calculateSystem(p);
    expect(c.substations[0].msbs[0].generator.caseLoads!.GRID_LOSS.pKw).toBeCloseTo(140, 0);
    expect(c.substations[0].msbs[0].generator.requiredKw).toBeCloseTo(140, 0);
  });
});
