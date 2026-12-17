/**
 * Lộ động cơ 3 pha qua bộ khởi động / biến tần (bơm, quạt, AHU — DOL, S/D, VFD…) không có trung tính:
 * cáp ghi 3C+E (3x…+1E…), không phải 4C; N = 0.
 */
import { describe, expect, it } from 'vitest';
import { buildProjectFromExcel } from '../../utils/excelImportApply';
import { parseLoadMatrix } from '../../utils/excelImportExport';
import { calculateSystem } from '../calculator';
import type { DistributionNode, MotorStarter } from '../../types/electrical';

const H = ['Tủ cấp nguồn', 'Mã lộ / Mã tủ', 'Tên tủ / Phụ tải', 'Loại', 'Số pha', 'P đặt (kW)', 'Hệ số Ksd/Kdt', 'Phương pháp đi dây', 'Chiều dài L (m)', 'Nhóm tải'];

const findNode = (root: unknown, code: string): DistributionNode | undefined => {
  if (!root || typeof root !== 'object') return undefined;
  const o = root as Record<string, unknown>;
  if (o.code === code && Array.isArray(o.children)) return o as unknown as DistributionNode;
  for (const v of Object.values(o)) {
    const hit = Array.isArray(v) ? v.map((x) => findNode(x, code)).find(Boolean) : findNode(v, code);
    if (hit) return hit;
  }
  return undefined;
};

const run = (starters: Record<string, MotorStarter | undefined>) => {
  const rows: (string | number)[][] = [
    H,
    ['MSB-1', 'DB-1', 'DB', 'DB', '3P', 0, '', 'E', 30, ''],
    ['DB-1', 'P1', 'Bơm 7.5kW', 'LOAD', '3P', 7.5, 0.8, 'E', 30, 'MOTOR'],
    ['DB-1', 'AHU', 'AHU 15kW', 'LOAD', '3P', 15, 0.8, 'E', 30, 'HVAC'],
    ['MSB-1', 'CH', 'Chiller 160kW', 'LOAD', '3P', 160, 0.8, 'E', 40, 'HVAC'],
    ['MSB-1', 'CP', 'Bơm nước lạnh 75kW', 'LOAD', '3P', 75, 0.8, 'E', 40, 'MOTOR'],
    ['DB-1', 'CH2', 'Máy làm lạnh nước 30kW', 'LOAD', '3P', 30, 0.8, 'E', 30, 'MOTOR'],
    ['DB-1', 'OT', 'Tải khác 10kW', 'LOAD', '3P', 10, 0.8, 'E', 30, 'OTHER'],
  ];
  const p = buildProjectFromExcel(parseLoadMatrix(rows), 'x');
  for (const [code, st] of Object.entries(starters)) {
    const n = findNode(p, code)!;
    n.starter = st;
  }
  const c = calculateSystem(p);
  return (code: string) => Object.values(c.nodesById).find((n) => n.code === code)!;
};

describe('Cáp lộ động cơ qua bộ khởi động: 3C+E', () => {
  it('DOL / VFD / S/D → 3x…+1E…, N = 0', () => {
    const by = run({ P1: 'DOL', AHU: 'VFD', CP: 'SD' });
    for (const code of ['P1', 'AHU', 'CP']) {
      const n = by(code);
      expect(n.cableLabel).toMatch(/ 3x\d+(\.\d+)?\+1E\d/);
      expect(n.cableLabel).not.toMatch(/\+1x\d/);
      expect(n.neutralSectionMm2).toBe(0);
    }
  });

  it('chiller cấp nguồn đến tủ riêng: bỏ qua bộ khởi động, giữ 4C+E (hoặc 3x+1xN+E)', () => {
    const by = run({ CH: 'SD', CH2: 'DOL' });
    expect(by('CH').cableLabel).toMatch(/ 3x\d+\+1x\d+\+1E/);
    expect(by('CH2').cableLabel).toMatch(/ 4x/);
    expect(by('CH').neutralSectionMm2).toBeGreaterThan(0);
  });

  it('không có bộ khởi động → giữ 4C (hoặc 3x+1xN khi ≥ 50mm²)', () => {
    const by = run({ P1: undefined, AHU: undefined, CH: undefined });
    expect(by('P1').cableLabel).toMatch(/ 4x/);
    expect(by('OT').cableLabel).toMatch(/ 4x/);
    expect(by('CH').cableLabel).toMatch(/ 3x\d+\+1x\d+\+1E/);
    expect(by('P1').neutralSectionMm2).toBeGreaterThan(0);
  });
});

describe('Chiller không gắn bộ khởi động', () => {
  it('suggest / eligible bỏ qua chiller', async () => {
    const { suggestMotorStarter, isStarterEligible } = await import('../../utils/motorStarter');
    expect(suggestMotorStarter('MOTOR', 160, 'Chiller 01')).toBeUndefined();
    expect(suggestMotorStarter('MOTOR', 30, 'Máy làm lạnh nước')).toBeUndefined();
    expect(suggestMotorStarter('MOTOR', 30, 'Bơm nước lạnh')).toBe('SD');
    expect(isStarterEligible({ kind: 'LOAD', category: 'HVAC', name: 'CHILLER-1' })).toBe(false);
    expect(isStarterEligible({ kind: 'LOAD', category: 'HVAC', name: 'AHU-1' })).toBe(true);
  });
});
