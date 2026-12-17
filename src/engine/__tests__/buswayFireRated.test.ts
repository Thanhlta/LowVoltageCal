/** Busway lõi đồng / nhôm và busway chống cháy (Fire Rated) cho lộ cấp tải PCCC */
import { describe, expect, it } from 'vitest';
import * as presets from '../../data/presets';
import { calculateSystem } from '../calculator';
import type { CableInput, Project } from '../../types/electrical';

function preset(): Project {
  const list: any = (presets as any).PRESET_PROJECTS ?? Object.values(presets).find(Array.isArray);
  const p0 = list[0];
  return structuredClone(typeof p0?.build === 'function' ? p0.build() : (p0.project ?? p0));
}
/** Đổi lộ PCCC (bơm chữa cháy) và 1 lộ thường 3 pha sang busway */
function setup(c: Partial<CableInput>) {
  const p = preset();
  const kids = p.substations![0].msbs[0].rootMsb.children;
  const fp = kids.find((k) => k.category === 'FIRE_PUMP')!;
  const normal = kids.find((k) => k.category !== 'FIRE_PUMP' && !String(k.phase).startsWith('1'))!;
  for (const n of [fp, normal]) n.cable = { ...n.cable, conductor: 'BUSWAY', ...c };
  const calc = calculateSystem(p);
  return { fp: calc.nodesById[fp.id], normal: calc.nodesById[normal.id] };
}

describe('Busway: lõi Cu/Al, loại chống cháy', () => {
  it('mặc định Tự động: lộ PCCC → busway chống cháy (chữ đỏ), lộ thường → busway thường', () => {
    const { fp, normal } = setup({});
    expect(fp.cableLabel).toMatch(/^Busway chống cháy \(Fire Rated\) Cu \d+A 3P\+N\+PE/);
    expect(fp.buswayFireRated).toBe(true);
    expect(fp.fireResistantCable).toBe(true);
    expect(normal.cableLabel).toMatch(/^Busway Cu \d+A/);
    expect(normal.buswayFireRated).toBeFalsy();
  });

  it('lõi nhôm ghi Al và R lớn hơn → sụt áp lớn hơn', () => {
    const cu = setup({ autoSelect: false, buswayRatingA: 1000 }).normal;
    const al = setup({ autoSelect: false, buswayRatingA: 1000, material: 'Al' }).normal;
    expect(al.cableLabel).toMatch(/^Busway Al 1000A/);
    expect(al.segmentDropPercent).toBeGreaterThan(cu.segmentDropPercent);
  });

  it('ON: lộ thường cũng ghi chống cháy; OFF: lộ PCCC cảnh báo', () => {
    expect(setup({ buswayFireRated: 'ON' }).normal.cableLabel).toMatch(/^Busway chống cháy/);
    const off = setup({ buswayFireRated: 'OFF' }).fp;
    expect(off.cableLabel).toMatch(/^Busway Cu/);
    expect(off.issues.some((i) => i.code === 'BUSWAY_NOT_FIRE_RATED')).toBe(true);
  });
});
