/** Lộ cấp tải PCCC / luôn chạy (và tủ chứa chúng) dùng cáp chống cháy Cu/XLPE/PVC-Fr */
import { describe, expect, it } from 'vitest';
import * as presets from '../../data/presets';
import { calculateSystem } from '../calculator';
import type { Project } from '../../types/electrical';

function preset(): Project {
  const list: any = (presets as any).PRESET_PROJECTS ?? Object.values(presets).find(Array.isArray);
  const p0 = list[0];
  return structuredClone(typeof p0?.build === 'function' ? p0.build() : (p0.project ?? p0));
}

describe('Cáp chống cháy cho tải PCCC', () => {
  it('bơm chữa cháy: Cu/XLPE/PVC-Fr; tải thường giữ Cu/XLPE', () => {
    const p = preset();
    const calc = calculateSystem(p);
    const kids = p.substations![0].msbs[0].rootMsb.children;
    const fp = kids.find((k) => k.category === 'FIRE_PUMP')!;
    const normal = kids.find((k) => k.category !== 'FIRE_PUMP')!;
    expect(calc.nodesById[fp.id].cableLabel).toMatch(/^Cu\/XLPE\/PVC-Fr /);
    expect(calc.nodesById[fp.id].fireResistantCable).toBe(true);
    expect(calc.nodesById[normal.id].cableLabel).not.toContain('PVC-Fr');
  });

  it('tủ chứa tải PCCC và tải PCCC cách điện PVC đều ghi Cu/XLPE/PVC-Fr', () => {
    const p = preset();
    const db = p.substations![0].msbs[0].rootMsb.children.find((k) => k.children.length > 0)!;
    db.children[0].category = 'SMOKE_FAN';
    db.children[0].cable.insulation = 'PVC';
    const calc = calculateSystem(p);
    expect(calc.nodesById[db.id].cableLabel).toMatch(/^(\d+×\()?Cu\/XLPE\/PVC-Fr /);
    expect(calc.nodesById[db.children[0].id].cableLabel).toMatch(/^(\d+×\()?Cu\/XLPE\/PVC-Fr /);
    expect(calc.nodesById[db.children[1].id].cableLabel).not.toContain('PVC-Fr');
  });

  it('lộ điều khiển (Control) của tải PCCC: Cu/PVC-Fr, không dùng XLPE', () => {
    const p = preset();
    const db = p.substations![0].msbs[0].rootMsb.children.find((k) => k.children.length > 1)!;
    const [pump, ctl] = db.children;
    pump.category = 'SMOKE_FAN';
    ctl.category = 'SMOKE_FAN';
    ctl.name = 'Control';
    const calc = calculateSystem(p);
    expect(calc.nodesById[ctl.id].fireResistantCable).toBe(true);
    expect(calc.nodesById[ctl.id].cableLabel).toMatch(/^(\d+×\()?Cu\/PVC-Fr \d/);
    expect(calc.nodesById[pump.id].cableLabel).toMatch(/^(\d+×\()?Cu\/XLPE\/PVC-Fr /);
    // tủ cấp (DB) vẫn là cáp động lực XLPE chống cháy
    expect(calc.nodesById[db.id].cableLabel).toMatch(/^(\d+×\()?Cu\/XLPE\/PVC-Fr /);
  });
});

import { isControlCircuit } from '../calculator';

describe('Nhận diện lộ điều khiển', () => {
  it('theo tên lộ tải', () => {
    for (const name of ['Control', 'Nguồn điều khiển bơm', 'ĐK quạt', 'Nguồn CTRL'])
      expect(isControlCircuit({ kind: 'LOAD', name })).toBe(true);
    // cấp nguồn cho TỦ điều khiển = cáp động lực
    for (const name of ['Quạt hút khói', 'Controller room AHU', 'Bơm PCCC', 'Lighting', 'Tủ điều khiển bơm', 'Control panel', 'MCC control'])
      expect(isControlCircuit({ kind: 'LOAD', name })).toBe(false);
    expect(isControlCircuit({ kind: 'DB', name: 'Control' })).toBe(false);
  });
});

import { cableConstructionLabel } from '../calculator';

describe('Kết cấu cáp ghi trên nhãn (quy ước TPL)', () => {
  it('3C/4C và 1C ≥ 10 mm²: Cu/XLPE/PVC; 1C < 10 mm²: Cu/PVC/PVC; chọn PVC: Cu/PVC/PVC', () => {
    expect(cableConstructionLabel('Cu', 'XLPE', 16, false)).toBe('Cu/XLPE/PVC');
    expect(cableConstructionLabel('Cu', 'XLPE', 2.5, false)).toBe('Cu/XLPE/PVC');
    expect(cableConstructionLabel('Cu', 'XLPE', 185, true)).toBe('Cu/XLPE/PVC');
    expect(cableConstructionLabel('Cu', 'XLPE', 10, true)).toBe('Cu/XLPE/PVC');
    expect(cableConstructionLabel('Cu', 'XLPE', 6, true)).toBe('Cu/PVC/PVC');
    expect(cableConstructionLabel('Cu', 'XLPE', 4, true)).toBe('Cu/PVC');
    expect(cableConstructionLabel('Cu', 'PVC', 25, false)).toBe('Cu/PVC/PVC');
    // dây 1 lõi < 6 mm² (khai PVC, mọi loại tải): Cu/PVC; từ 6 mm²: Cu/PVC/PVC
    expect(cableConstructionLabel('Cu', 'PVC', 2.5, false, 'SOCKET')).toBe('Cu/PVC');
    expect(cableConstructionLabel('Cu', 'PVC', 4, false, 'LIGHTING')).toBe('Cu/PVC');
    expect(cableConstructionLabel('Cu', 'PVC', 6, false, 'LIGHTING')).toBe('Cu/PVC/PVC');
    expect(cableConstructionLabel('Cu', 'PVC', 2.5, false, 'HVAC')).toBe('Cu/PVC');
    expect(cableConstructionLabel('Cu', 'PVC', 6, false, 'HVAC')).toBe('Cu/PVC/PVC');
    expect(cableConstructionLabel('Cu', 'XLPE', 2.5, false, 'LIGHTING')).toBe('Cu/XLPE/PVC');
  });

  it('nhãn lộ thường Cu/XLPE/PVC, lộ PCCC Cu/XLPE/PVC-Fr (không lặp /PVC)', () => {
    const p = preset();
    const calc = calculateSystem(p);
    const labels = Object.values(calc.nodesById).map((r) => r.cableLabel).filter(Boolean);
    expect(labels.some((l) => /^(\d+×\()?Cu\/XLPE\/PVC \d/.test(l))).toBe(true);
    expect(labels.some((l) => /^(\d+×\()?Cu\/XLPE\/PVC-Fr \d/.test(l))).toBe(true);
    expect(labels.some((l) => /PVC\/PVC-Fr|Cu\/XLPE \d/.test(l))).toBe(false);
  });
});
