/**
 * Tính cáp máy phát điện (mục 7).
 */
import { describe, expect, it } from 'vitest';
import { createBlankProject, DEFAULT_GENERATOR } from '../../data/presets';
import { calculateSystem } from '../calculator';
import type { GeneratorConfig, Project } from '../../types/electrical';

function project(gen: Partial<GeneratorConfig>): Project {
  const p = createBlankProject();
  const msb = p.substations![0].msbs[0];
  msb.generator = {
    ...DEFAULT_GENERATOR,
    enabled: true,
    operationMode: 'ALL_LOADS',
    autoSelect: false,
    unitKva: 250,
    ...gen,
  };
  return p;
}

const genOf = (p: Project) => calculateSystem(p).substations[0].msbs[0].generator;

describe('Cáp máy phát', () => {
  it('Iz ≥ In CB tổ máy và ΔU ≤ giới hạn; nhãn khớp kết quả chi tiết', () => {
    const g = genOf(project({}));
    const c = g.unitCable!;
    expect(c).toBeDefined();
    expect(c.correctedAmpacityA).toBeGreaterThanOrEqual(g.unitBreakerInA);
    expect(c.segmentDropPercent).toBeLessThanOrEqual(2.5);
    expect(g.unitCableLabel).toBe(c.cableLabel);
    expect(c.designCurrentA).toBeCloseTo(g.ratedCurrentPerUnitA, 0);
  });

  it('Ik3 đầu cáp theo X\'\'d: ≈ 1.05·Ir / X\'\'d', () => {
    const g = genOf(project({ xdPrimePercent: 15 }));
    // R = 0.15X làm Z lớn hơn X ~1.1% → Ik3 nhỏ hơn công thức chỉ có X một chút
    expect(g.unitCable!.upstreamIk3Ka).toBeCloseTo(g.ik3PerUnitKa, 1);
  });

  it('cáp dài hơn / giới hạn ΔU chặt hơn → tiết diện không nhỏ hơn', () => {
    const short = genOf(project({ cableLengthM: 15 })).unitCable!;
    const long = genOf(project({ cableLengthM: 150, cableMaxDropPercent: 1 })).unitCable!;
    expect(long.selectedSectionMm2 * long.selectedRuns).toBeGreaterThanOrEqual(
      short.selectedSectionMm2 * short.selectedRuns
    );
    expect(long.segmentDropPercent).toBeLessThanOrEqual(1);
  });

  it('cáp nhôm cần tiết diện lớn hơn cáp đồng (cùng số sợi)', () => {
    const cab = (material: 'Cu' | 'Al') => ({
      material, insulation: 'XLPE' as const, method: 'E' as const, lengthM: 18, ambientTempC: 35,
      groupingCircuits: 1, autoSelect: true, manualSectionMm2: 240, manualRuns: 1, preferredRuns: 2,
    });
    const cu = genOf(project({ cable: cab('Cu') } as any)).unitCable!;
    const al = genOf(project({ cable: cab('Al') } as any)).unitCable!;
    expect(al.selectedSectionMm2 * al.selectedRuns).toBeGreaterThan(cu.selectedSectionMm2 * cu.selectedRuns);
  });

  it('chọn tay tiết diện quá nhỏ → cảnh báo trong danh sách kiểm tra MPĐ', () => {
    const g = genOf(
      project({
        cable: {
          material: 'Cu', insulation: 'XLPE', method: 'E', lengthM: 18, ambientTempC: 35,
          groupingCircuits: 1, autoSelect: false, manualSectionMm2: 25, manualRuns: 1,
        },
      })
    );
    expect(g.unitCable!.selectedSectionMm2).toBe(25);
    expect(g.issues.some((i) => i.message.startsWith('Cáp MPĐ:'))).toBe(true);
    expect(g.status).not.toBe('PASS');
  });

  it('2 tổ máy: có cáp tủ hòa → ATS với dòng tổng', () => {
    const g = genOf(project({ unitCount: 2 }));
    expect(g.requiresSyncPanel).toBe(true);
    expect(g.syncCable).toBeDefined();
    expect(g.syncCable!.designCurrentA).toBeCloseTo(g.totalRatedCurrentA, 0);
    expect(g.syncCable!.correctedAmpacityA).toBeGreaterThanOrEqual(g.syncBreakerInA);
    // Thông tin hiển thị trên SLD: chiều dài & CB tủ hòa lấy đúng từ kết quả tính
    expect(g.syncCableLengthM).toBe(Math.max(5, Math.round(g.unitCableLengthM * 0.7)));
    expect(g.syncBreakerLabel).toContain(`(${g.syncBreakerIcuKa}kA)`);
    expect(g.syncBreakerLabel.startsWith(g.syncBreakerType)).toBe(true);
  });

  it('1 tổ máy: chiều dài cáp hiển thị = ô "Cáp L (m)", không có cáp tủ hòa', () => {
    const g = genOf(project({ cableLengthM: 42 }));
    expect(g.unitCableLengthM).toBe(42);
    expect(g.syncCableLengthM).toBe(0);
    expect(g.syncCable).toBeUndefined();
  });

  it('CB nhiệt-từ không cắt tức thời được với Ik MPĐ → khuyến nghị riêng cho MPĐ', () => {
    const g = genOf(project({}));
    const magIssue = g.unitCable!.issues.find((i) => i.code.includes('MAG_TRIP'));
    if (magIssue) {
      expect(magIssue.code).toBe('GEN_MAG_TRIP');
      expect(magIssue.recommendation).toContain('Isd');
    }
  });
});

describe('Cặp CB khóa liên động Lưới ⇄ MPĐ', () => {
  it('2 ACB liên động: phía lưới theo CB tổng MSB, phía MPĐ theo CB đầu ra MPĐ', () => {
    const p = project({ unitKva: 125, atsInterlockType: 'ACB_INTERLOCK' });
    const calc = calculateSystem(p);
    const msb = calc.substations[0].msbs[0];
    const g = msb.generator;
    expect(g.interlockGenBreakerInA).toBe(g.unitBreakerInA);
    expect(g.interlockGenBreakerType).toBe(g.unitBreakerInA >= 630 ? 'ACB' : 'MCCB');
    expect(g.atsLabel).toContain(`${g.interlockGenBreakerType} ${g.unitBreakerInA}A`);
    expect(g.atsLabel).toContain(`${g.atsRatingA}A`);
  });
  it('ATS: một thiết bị chung cho 2 nguồn → khung theo dòng lớn hơn', () => {
    const g = genOf(project({ unitKva: 125, atsInterlockType: 'ATS_4P' }));
    expect(g.atsLabel).toBe(`ATS 4P ${g.atsRatingA}A`);
    expect(g.atsRatingA).toBeGreaterThanOrEqual(g.unitBreakerInA);
  });
});
