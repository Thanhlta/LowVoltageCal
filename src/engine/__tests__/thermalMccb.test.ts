import { describe, expect, it } from 'vitest';
import * as presets from '../../data/presets';
import { calculateSystem } from '../calculator';

/** MCCB nhỏ là loại hạn dòng: S_min ổn định nhiệt tính theo I²t xuyên qua, không theo I²·t kỳ vọng */
describe('Ổn định nhiệt cáp sau MCCB hạn dòng', () => {
  it('tủ 5kW, MCCB 16A ngay sau MSB (~20kA) không bị đẩy cáp lên 25–35mm²', () => {
    const list: any = (presets as any).PRESET_PROJECTS ?? Object.values(presets).find(Array.isArray);
    const p0 = list[0];
    const p = structuredClone(typeof p0?.build === 'function' ? p0.build() : (p0.project ?? p0));
    const msb = p.substations[0].msbs[0].rootMsb;
    const db = structuredClone(msb.children.find((c: any) => c.kind === 'DB'));
    db.id = 'x-ngoai';
    db.code = 'DB-NGOAI';
    const load = structuredClone(db.children[0]);
    load.id = 'x-l1';
    load.children = [];
    load.ratedPowerKw = 5;
    db.children = [load];
    db.cable = { ...db.cable, lengthM: 30, autoSelect: true, preferredRuns: undefined };
    db.breaker = { ...db.breaker, autoSelect: false, type: 'MCCB', manualInA: 16 };
    msb.children.push(db);
    const r = calculateSystem(p).nodesById['x-ngoai'];
    expect(r.selectedBreakerInA).toBe(16);
    expect(r.minThermalSectionMm2).toBeLessThan(6);
    expect(r.cableLabel).toMatch(/4x(2\.5|4|6)\b/);
  });
});
