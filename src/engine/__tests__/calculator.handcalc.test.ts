/**
 * Kiểm tra công thức bằng số liệu tính tay (độc lập với snapshot).
 * Dự án: MBA 400kVA uk 4% Pk 4600W, lưới 300MVA → MSB-01 → DB-01 (30m) → F1.1 động cơ 30kW (25m).
 */
import { describe, expect, it } from 'vitest';
import { CABLE_TABLE } from '../../data/standards';
import { createBlankProject } from '../../data/presets';
import { calculateSystem } from '../calculator';
import type { Project } from '../../types/electrical';

function project(mutate?: (p: Project) => void): Project {
  const p = createBlankProject();
  const sub = p.substations![0];
  sub.msbs[0].capacitor = { ...sub.msbs[0].capacitor, enabled: false };
  mutate?.(p);
  return p;
}

const node = (p: Project, code: string) => {
  const r = calculateSystem(p);
  const n = r.orderedNodes.find((x) => x.code === code);
  if (!n) throw new Error(`không có nút ${code}`);
  return n;
};

const U = 400;
const U0 = 230;

describe('Ib và chọn CB (sửa 1)', () => {
  it('Ib lộ cuối = dòng định mức thiết bị: không nhân Kat, không nhân Ksd', () => {
    // P = 30/0.91 = 32.97kW; S = P/0.83 = 39.72kVA; Ib = S/(√3·0.4) = 57.33A (Ksd 0.8 chỉ dùng khi cộng lên tủ)
    const ib = (30 / 0.91) / 0.83 / (Math.sqrt(3) * U) * 1000;
    expect(node(project(), 'F1.1').designCurrentA).toBeCloseTo(ib, 1);
  });

  it('In CB ≥ Kat × Ib (Kat 1.25 cho động cơ → 1.25 × 57.3 = 71.7A → 80A)', () => {
    const f = node(project(), 'F1.1');
    expect(f.safetyFactor).toBe(1.25);
    expect(f.selectedBreakerInA).toBe(80);
    expect(f.correctedAmpacityA).toBeGreaterThanOrEqual(80);
  });
});

describe('CB tổng theo In MBA (sửa 2)', () => {
  it('MBA 400kVA (In 577A) → CB tổng ≥ 630A dù tải nhỏ, cáp Iz ≥ In CB', () => {
    const msb = node(project(), 'MSB-01');
    expect(msb.designCurrentA).toBeLessThan(100);
    expect(msb.selectedBreakerInA).toBe(630);
    expect(msb.correctedAmpacityA).toBeGreaterThanOrEqual(630);
  });

  it('chọn tay CB tổng nhỏ hơn In MBA → cảnh báo MAIN_CB_BELOW_TR', () => {
    const p = project((p) => {
      const tr = p.substations![0].transformer;
      tr.mainBreaker = { ...tr.mainBreaker, autoSelect: false, manualInA: 400 };
    });
    expect(node(p, 'MSB-01').issues.map((i) => i.code)).toContain('MAIN_CB_BELOW_TR');
  });
});

describe('Ngắn mạch (sửa 3, 4)', () => {
  // Nguồn tính tay theo IEC 60909
  const zGrid = (1.05 * U * U) / 300e6;
  const xGrid = 0.995 * zGrid;
  const rGrid = 0.1 * xGrid;
  const zTr = 0.04 * ((U * U) / 400e3);
  const rTr = (4600 * U * U) / (400e3 * 400e3);
  const xTr = Math.sqrt(zTr * zTr - rTr * rTr);

  it('Ik3 max tại MSB dùng R cáp ở 20°C', () => {
    const msb = node(project(), 'MSB-01');
    const row = CABLE_TABLE.find((r) => r.sectionMm2 === msb.selectedSectionMm2)!;
    const L = 10 / 1000 / msb.selectedRuns;
    const r = rGrid + rTr + (row.rCuXlpe / (1 + 0.00393 * 70)) * L;
    const x = xGrid + xTr + row.xOhmKm * L;
    const ik3 = (1.05 * U) / (Math.sqrt(3) * Math.hypot(r, x)) / 1000;
    expect(msb.ik3MaxKa).toBeCloseTo(ik3, 1);
  });

  it('Ik1 min tại MSB: nguồn (2Z1+Z0)/3 + 1.15×(R pha + R PE) của cáp', () => {
    const msb = node(project(), 'MSB-01');
    const n = msb.selectedRuns;
    const row = CABLE_TABLE.find((r) => r.sectionMm2 === msb.selectedSectionMm2)!;
    const peRow = CABLE_TABLE.find((r) => r.sectionMm2 === msb.peSectionMm2)!;
    const L = 10 / 1000 / n;
    const r = rTr + (2 / 3) * rGrid + 1.15 * (row.rCuXlpe + peRow.rCuXlpe) * L;
    const x = xTr + (2 / 3) * xGrid + 2 * row.xOhmKm * L;
    const ik1 = (0.95 * U0) / Math.hypot(r, x) / 1000;
    expect(msb.ik1MinKa).toBeCloseTo(ik1, 1);
  });

  it('Ik1 min giảm dần theo cấp và cộng dồn vòng PE phía trên', () => {
    const p = project();
    const r = calculateSystem(p);
    const [msb, db, f] = ['MSB-01', 'DB-01', 'F1.1'].map((c) => r.orderedNodes.find((x) => x.code === c)!);
    expect(db.loopImpedance.rOhm).toBeGreaterThan(msb.loopImpedance.rOhm);
    expect(f.loopImpedance.rOhm).toBeGreaterThan(db.loopImpedance.rOhm);
    expect(f.ik1MinKa).toBeCloseTo((0.95 * U0) / f.loopImpedance.zOhm / 1000, 2);
    expect(f.ik1MinKa).toBeLessThan(db.ik1MinKa);
  });
});

describe('Lmax nhất quán với Ik1 min', () => {
  const withLength = (len: number, section: number) =>
    project((p) => {
      const f = p.substations![0].msbs[0].rootMsb.children[0].children[0];
      f.cable = { ...f.cable, lengthM: len, autoSelect: false, manualSectionMm2: section, manualRuns: 1 };
    });

  it('L = Lmax → không cảnh báo cắt từ; L > Lmax → có MAG_TRIP', () => {
    const base = node(project(), 'F1.1');
    const sec = base.selectedSectionMm2;
    const lmax = node(withLength(25, sec), 'F1.1').maxProtectedLengthM;
    expect(lmax).toBeGreaterThan(0);
    expect(node(withLength(lmax, sec), 'F1.1').issues.map((i) => i.code)).not.toContain('MAG_TRIP');
    expect(node(withLength(Math.ceil(lmax * 1.1) + 2, sec), 'F1.1').issues.map((i) => i.code)).toContain('MAG_TRIP');
  });
});

describe('Chọn lọc (sửa 5)', () => {
  it('CB trên MCCB nhiệt-từ: Is = 8×In_trên; nhãn nêu Ik và Is', () => {
    const f = node(project(), 'F1.1');
    const db = node(project(), 'DB-01');
    const isKa = (db.selectedBreakerInA * 8) / 1000;
    if (db.selectedBreakerInA / f.selectedBreakerInA >= 1.6) {
      expect(f.selectivityStatus).toBe(f.upstreamIk3Ka <= isKa ? 'FULL' : 'PARTIAL');
      expect(f.selectivityLabel).toContain(isKa.toFixed(1));
    } else {
      expect(f.selectivityStatus).toBe('NONE');
    }
  });
});
