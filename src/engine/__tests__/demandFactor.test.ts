/**
 * Nguyên lý Ksd ở phụ tải – Kdt 0.8–1.0 ở tủ (engine/demandFactor.ts).
 */
import { describe, expect, it } from 'vitest';
import type { DistributionNode, LoadCategory } from '../../types/electrical';
import { suggestPanelKdt } from '../demandFactor';
import { parseLoadMatrix } from '../../utils/excelImportExport';
import { demandRowValues } from '../../utils/cadSldTemplateExport';

const load = (code: string, kw: number, category: LoadCategory, extra: Partial<DistributionNode> = {}) =>
  ({ id: code, code, name: code, kind: 'LOAD', category, ratedPowerKw: kw, demandFactor: 0.7, children: [], ...extra }) as DistributionNode;
const panel = (code: string, children: DistributionNode[], extra: Partial<DistributionNode> = {}) =>
  ({ id: code, code, name: code, kind: 'DB', ratedPowerKw: 0, demandFactor: 0.9, children, ...extra }) as DistributionNode;

describe('suggestPanelKdt', () => {
  it('1 lộ ra → 1.0', () => {
    expect(suggestPanelKdt(panel('DB', [load('A', 5, 'OTHER')])).value).toBe(1);
  });
  it('HVAC ≥ 70% → 1.0; PCCC → 1.0; tủ ưu tiên → 1.0', () => {
    expect(suggestPanelKdt(panel('MCC', [load('AHU1', 50, 'HVAC'), load('AHU2', 40, 'HVAC'), load('X', 5, 'OTHER')])).value).toBe(1);
    expect(suggestPanelKdt(panel('PCCC', [load('P1', 75, 'FIRE_PUMP'), load('P2', 75, 'FIRE_PUMP')])).value).toBe(1);
    expect(suggestPanelKdt(panel('UPS', [load('A', 5, 'OTHER'), load('B', 5, 'OTHER')], { priorityLoad: true })).value).toBe(1);
  });
  it('chiếu sáng + ổ cắm ≥ 70% → 0.9; thiết bị hỗn hợp → 0.8', () => {
    expect(suggestPanelKdt(panel('VP', [load('L', 4, 'LIGHTING'), load('S', 10, 'SOCKET'), load('M', 2, 'OTHER')])).value).toBe(0.9);
    expect(suggestPanelKdt(panel('LAB', [load('L', 4, 'LIGHTING'), load('M1', 30, 'OTHER'), load('M2', 15, 'MOTOR')])).value).toBe(0.8);
  });
  it('xét cả phụ tải trong tủ con', () => {
    const mdb = panel('MDB', [panel('DB1', [load('A1', 50, 'HVAC'), load('A2', 50, 'HVAC')]), panel('DB2', [load('A3', 60, 'HVAC'), load('A4', 1, 'LIGHTING')])]);
    expect(suggestPanelKdt(mdb).value).toBe(1);
  });
});

describe('Nhập Excel: Kdt tủ', () => {
  const HEADER = ['Tủ cấp nguồn', 'Mã lộ / Mã tủ', 'Tên tủ / Phụ tải', 'Loại', 'Nhóm tải', 'P đặt (kW)', 'Hệ số Ksd/Kdt'];
  it('ô Kdt của tủ để trống → lấy Kdt gợi ý; có ghi → giữ nguyên', () => {
    const r = parseLoadMatrix([
      HEADER,
      ['', 'MCC-HVAC', 'Tủ HVAC', 'DB', 'HVAC', 0, ''],
      ['', 'AHU-1', 'AHU 1', 'LOAD', 'HVAC', 30, 0.8],
      ['', 'AHU-2', 'AHU 2', 'LOAD', 'HVAC', 30, 0.8],
      ['', 'DB-VP', 'Tủ văn phòng', 'DB', 'OTHER', 0, 0.95],
      ['', 'L1', 'Đèn', 'LOAD', 'LIGHTING', 4, 0.9],
      ['', 'S1', 'Ổ cắm', 'LOAD', 'SOCKET', 6, 0.4],
    ]);
    const byCode = Object.fromEntries(r.childrenTree.map((n) => [n.code, n]));
    expect(byCode['MCC-HVAC'].demandFactor).toBe(1);
    expect(byCode['DB-VP'].demandFactor).toBe(0.95);
    expect(r.rows.find((x) => x.code === 'MCC-HVAC')!.demandFactor).toBe(1);
  });
  it('Kdt tủ < 0.8 (vd. trung bình Ksd) → cảnh báo khi nhập', () => {
    const r = parseLoadMatrix([
      HEADER,
      ['', 'DB-LAB', 'Tủ lab', 'DB', 'OTHER', 0, 0.62],
      ['', 'M1', 'Máy 1', 'LOAD', 'OTHER', 10, 0.6],
      ['', 'M2', 'Máy 2', 'LOAD', 'OTHER', 10, 0.64],
    ]);
    expect(r.warnings.some((w) => w.includes('Kdt < 0.8') && w.includes('DB-LAB=0.62'))).toBe(true);
  });
  it('làm tròn số lẻ dấu phẩy động của ô Excel có công thức (1.4015999999 → 1.4016)', () => {
    const r = parseLoadMatrix([
      HEADER,
      ['', 'DB-VP', 'Tủ văn phòng', 'DB', 'OTHER', 0, 0.9],
      ['', 'L1', 'Đèn', 'LOAD', 'LIGHTING', 1.4015999999999995, 0.9],
    ]);
    const l1 = r.childrenTree[0].children[0];
    expect(l1.ratedPowerKw).toBe(1.4016);
  });
});

describe('Bảng DWG: Capacity × DF = Demand', () => {
  it('tủ: Capacity = Σ Ptt lộ ra, DF = Kdt', () => {
    const node = panel('DB', [load('A', 10, 'OTHER'), load('B', 10, 'OTHER')], { demandFactor: 0.8 });
    const v = demandRowValues(node, { installedKw: 20, activePowerKw: 11.2 } as any);
    expect(v.df).toBe(0.8);
    expect(v.capacityKw).toBeCloseTo(14, 6);
    expect(v.demandKw).toBe(11.2);
  });
  it('phụ tải: Capacity = P đặt, DF = Ksd', () => {
    const v = demandRowValues(load('A', 10, 'OTHER', { demandFactor: 0.6 }), { installedKw: 10, activePowerKw: 6 } as any);
    expect(v).toEqual({ capacityKw: 10, df: 0.6, demandKw: 6 });
  });
});
