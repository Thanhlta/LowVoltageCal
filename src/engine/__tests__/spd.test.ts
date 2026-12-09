/**
 * Chống sét lan truyền SPD (IEC 60364-5-53 §534).
 */
import { describe, expect, it } from 'vitest';
import { createBlankProject, createNewPanelNode } from '../../data/presets';
import { calculateSystem } from '../calculator';
import { selectSpd } from '../spd';
import type { Project } from '../../types/electrical';

const base = {
  kind: 'MSB' as const,
  mode: 'AUTO' as const,
  hasExternalLps: false,
  lpsClass: 'III' as const,
  feederLengthM: 20,
  panelBreakerInA: 630,
  ik3Ka: 18,
  voltagePhaseV: 230,
};

describe('selectSpd', () => {
  it('MSB không có kim thu sét → Type 2, không có Iimp', () => {
    const s = selectSpd(base)!;
    expect(s.type).toBe('T2');
    expect(s.iimpKa).toBeNull();
    expect(s.required).toBe(true);
  });

  it('MSB có kim thu sét → Type 1+2, Iimp theo LPL (III → 12.5kA, I → 25kA)', () => {
    expect(selectSpd({ ...base, hasExternalLps: true })!.iimpKa).toBe(12.5);
    const s = selectSpd({ ...base, hasExternalLps: true, lpsClass: 'I' })!;
    expect(s.type).toBe('T1+T2');
    expect(s.iimpKa).toBe(25);
    expect(s.earthConductorMm2).toBe(16);
  });

  it('Uc ≥ 1.1·U0: 230V → 275V', () => {
    expect(selectSpd(base)!.ucV).toBe(275);
  });

  it('DB cách tủ trên < 10m → tùy chọn; ≥ 10m → bắt buộc', () => {
    expect(selectSpd({ ...base, kind: 'DB', feederLengthM: 6 })!.required).toBe(false);
    expect(selectSpd({ ...base, kind: 'DB', feederLengthM: 10 })!.required).toBe(true);
  });

  it('bảo vệ dự phòng ≤ In CB cấp tủ và Icu ≥ Ik3 tại tủ', () => {
    const s = selectSpd({ ...base, kind: 'DB', panelBreakerInA: 25, ik3Ka: 7 })!;
    expect(s.backupInA).toBeLessThanOrEqual(25);
    expect(s.backupIcuKa).toBeGreaterThanOrEqual(7);
    const big = selectSpd({ ...base, hasExternalLps: true, ik3Ka: 30 })!;
    expect(big.backupInA).toBe(100);
    expect(big.backupIcuKa).toBeGreaterThanOrEqual(30);
    expect(big.backupLabel).toContain('MCCB');
  });

  it('phụ tải hoặc chế độ NONE → không có SPD', () => {
    expect(selectSpd({ ...base, kind: 'LOAD' })).toBeUndefined();
    expect(selectSpd({ ...base, mode: 'NONE' })).toBeUndefined();
  });
});

describe('SPD trong bộ tính', () => {
  function project(mutate?: (p: Project) => void): Project {
    const p = createBlankProject();
    const root = p.substations![0].msbs[0].rootMsb;
    const mdb = createNewPanelNode('MDB', 1);
    const db = createNewPanelNode('DB', 1);
    db.cable = { ...db.cable, lengthM: 5 };
    mdb.children = [db];
    root.children = [mdb];
    mutate?.(p);
    return p;
  }
  const byCode = (p: Project, c: string) => calculateSystem(p).orderedNodes.find((n) => n.code === c)!;

  it('mọi tủ có SPD, phụ tải không có', () => {
    const p = project();
    expect(byCode(p, 'MSB-01').spd?.type).toBe('T2');
    expect(byCode(p, 'MDB-01').spd?.type).toBe('T2');
    expect(byCode(p, 'DB-01').spd?.required).toBe(false); // cáp 5m
    expect(byCode(p, 'F01.1').spd).toBeUndefined();
  });

  it('cài đặt dự án: có kim thu sét → MSB Type 1+2; tắt SPD → không tính', () => {
    const lps = project((p) => (p.settings = { ...p.settings, hasExternalLps: true, lpsClass: 'II' }));
    expect(byCode(lps, 'MSB-01').spd?.iimpKa).toBe(18.75);
    const off = project((p) => (p.settings = { ...p.settings, spdEnabled: false }));
    expect(byCode(off, 'MSB-01').spd).toBeUndefined();
  });

  it('chọn tay tại tủ được ưu tiên hơn tự động', () => {
    const p = project((p) => {
      p.substations![0].msbs[0].rootMsb.children[0].children[0].spdMode = 'T3';
    });
    expect(byCode(p, 'DB-01').spd?.type).toBe('T3');
  });
});
