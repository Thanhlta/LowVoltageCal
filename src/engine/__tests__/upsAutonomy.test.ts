import { describe, expect, it } from 'vitest';
import * as presets from '../../data/presets';
import { DEFAULT_UPS_CONFIG } from '../../data/presets';
import { calculateSystem, upsDischargeFactor } from '../calculator';

const project = (minutes: number, reserveFactor = 1.25) => {
  const list: any = (presets as any).PRESET_PROJECTS ?? Object.values(presets).find(Array.isArray);
  const p0 = list[0];
  const p = structuredClone(typeof p0?.build === 'function' ? p0.build() : (p0.project ?? p0));
  const db = p.substations[0].msbs[0].rootMsb.children.find((c: any) => c.kind === 'DB');
  db.ups = { ...DEFAULT_UPS_CONFIG, enabled: true, autoSelect: true, autonomyMinutes: minutes, reserveFactor };
  return { p, id: db.id };
};
const ups = (m: number, k?: number) => {
  const { p, id } = project(m, k);
  return calculateSystem(p).nodesById[id].ups!;
};

describe('UPS — thời gian backup', () => {
  it('hệ số xả tăng dần theo thời gian (Peukert), nội suy giữa các mốc', () => {
    expect(upsDischargeFactor(5)).toBeCloseTo(0.36);
    expect(upsDischargeFactor(25)).toBeCloseTo(0.615);
    expect(upsDischargeFactor(600)).toBeCloseTo(0.96);
  });

  it('backup dài hơn → ắc quy, công suất nạp và dòng vào chỉnh lưu tăng', () => {
    const a = ups(10), b = ups(30), c = ups(120);
    expect(a.autonomyMinutes).toBe(10);
    expect(a.batteryBankAh).toBeLessThan(b.batteryBankAh);
    expect(b.batteryBankAh).toBeLessThan(c.batteryBankAh);
    expect(a.chargePowerKw!).toBeLessThan(c.chargePowerKw!);
    expect(b.inputCurrentWithChargeA).toBeLessThan(c.inputCurrentWithChargeA);
    // Ah không tỉ lệ thuận: 30' cần ít hơn 3 lần 10' (xả chậm lấy được nhiều dung lượng hơn)
    expect(b.batteryBankAh).toBeLessThan(3 * a.batteryBankAh);
    expect(c.batteryLabel).toMatch(/bình 12V-\d+Ah/);
  });

  it('backup rất dài (8h): công suất UPS chọn theo nạp ắc quy và có cảnh báo', () => {
    const s = ups(30, 1.0), l = ups(480, 1.0);
    expect(s.sizedByCharge).toBe(false);
    expect(l.sizedByCharge).toBe(true);
    expect(l.minRequiredKva).toBeGreaterThan(s.minRequiredKva);
    expect(l.unitKva).toBeGreaterThanOrEqual(s.unitKva);
    expect(l.issues.some((i) => i.code === 'UPS_CHARGER_SIZING')).toBe(true);
  });
});
