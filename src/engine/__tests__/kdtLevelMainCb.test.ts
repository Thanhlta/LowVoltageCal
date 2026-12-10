import { describe, expect, it } from 'vitest';
import * as presets from '../../data/presets';
import { calculateSystem } from '../calculator';

const baseProject = () => {
  const list: any = (presets as any).PRESET_PROJECTS ?? Object.values(presets).find(Array.isArray);
  const p0 = list[0];
  return structuredClone(typeof p0?.build === 'function' ? p0.build() : (p0.project ?? p0));
};

/** 1 MBA 630kVA → MSB (Kdt 0.8) → 1 MDB (Kdt 1.0) mang gần hết tải → giống Aikya BEC */
const project = (msbKdt: number, mdbKdt: number) => {
  const p = baseProject();
  p.substations = [p.substations[0]];
  const sub = p.substations[0];
  sub.msbs = [sub.msbs[0]];
  sub.transformer = { ...sub.transformer, kva: 630, mainBreaker: { ...sub.transformer.mainBreaker, autoSelect: true } };
  const msb = sub.msbs[0].rootMsb;
  const db = structuredClone(msb.children.find((c: any) => c.kind === 'DB'));
  const tpl = structuredClone(db.children[0]);
  const load = (id: string, kw: number) => ({
    ...structuredClone(tpl), id, code: id, name: id, ratedPowerKw: kw, demandFactor: 1, efficiency: 1, cosPhi: 0.85,
    phase: '3P', category: 'OTHER', priorityLoad: false, modeRole: undefined, children: [],
    cable: { ...tpl.cable, lengthM: 20, autoSelect: true }, breaker: { ...tpl.breaker, autoSelect: true },
  });
  const mdb = { ...db, id: 'mdb', code: 'MDB-BEC', kind: 'MDB', demandFactor: mdbKdt, breaker: { ...db.breaker, autoSelect: true },
    cable: { ...db.cable, autoSelect: true }, children: [load('a', 250), load('b', 250)] };
  msb.demandFactor = msbKdt;
  msb.children = [mdb];
  sub.msbs[0].generator = { ...sub.msbs[0].generator, enabled: false };
  return p;
};

describe('Kdt đặt sai cấp & CB tổng MBA', () => {
  it('cảnh báo KDT_LEVEL khi tủ con lớn hơn tủ cấp nguồn, kèm nút chuyển Kdt', () => {
    const c = calculateSystem(project(0.8, 1));
    const is = c.nodesById['mdb'].issues.find((i) => i.code === 'KDT_LEVEL');
    expect(is).toBeTruthy();
    expect(is!.action?.kind).toBe('MOVE_KDT_TO_CHILD');
    expect(is!.action?.valueNum).toBeCloseTo(0.8, 2);
  });

  it('không cảnh báo khi Kdt đặt ở tủ con', () => {
    const c = calculateSystem(project(1, 0.8));
    expect(c.nodesById['mdb'].issues.some((i) => i.code === 'KDT_LEVEL')).toBe(false);
  });

  it('không gợi ý nâng CB tổng MBA vượt 1.25 × In MBA khi chưa chọn lọc', () => {
    const c = calculateSystem(project(0.8, 1));
    const sel = c.nodesById['mdb'].issues.find((i) => i.code === 'SELECTIVITY');
    if (sel) {
      const up = [sel.action, sel.secondaryAction].find((a) => a?.kind === 'SET_BREAKER_IN' && a.targetNodeId);
      expect(up).toBeUndefined();
    }
  });

  it('cảnh báo CB tổng chọn tay quá lớn so với In MBA', () => {
    const p = project(1, 0.8);
    p.substations[0].transformer.mainBreaker = { ...p.substations[0].transformer.mainBreaker, autoSelect: false, type: 'ACB', curve: 'ELEC', manualInA: 2000, manualIcuKa: 50 };
    p.substations[0].msbs[0].rootMsb.breaker = { ...p.substations[0].transformer.mainBreaker };
    const c = calculateSystem(p);
    const root = c.substations[0].transformer.feederResult!;
    expect(root.issues.some((i) => i.code === 'MAIN_CB_OVERSIZED')).toBe(true);
  });
});
