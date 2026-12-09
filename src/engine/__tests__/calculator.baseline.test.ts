/**
 * Baseline (golden) test cho bộ tính toán.
 *
 * Chốt kết quả hiện tại của 3 dự án mẫu (PRESET_PROJECTS) vào file snapshot.
 * Khi sửa công thức, `npm test` sẽ chỉ ra CHÍNH XÁC những con số nào thay đổi.
 * Thay đổi có chủ đích → cập nhật snapshot bằng `npm test -- -u` và ghi lý do trong commit.
 */
import { describe, expect, it } from 'vitest';
import { PRESET_PROJECTS } from '../../data/presets';
import { calculateSystem } from '../calculator';

function summarize(project: (typeof PRESET_PROJECTS)[number]) {
  const r = calculateSystem(project);
  return {
    substations: r.substations.map((s) => ({
      code: s.substationCode,
      inA: s.transformer.ratedCurrentA,
      ik3SecKa: s.transformer.ik3SecondaryKa,
      loadAfterPct: s.transformer.loadingPercentAfter,
      msbs: s.msbs.map((m) => ({
        code: m.msbCode,
        busbarA: m.busbar.ratedCurrentA,
        capKvar: m.capacitor.installedKvar,
        gen: m.generator.enabled
          ? `${m.generator.unitCount}x${m.generator.unitKva}kVA ATS${m.generator.atsRatingA}A`
          : 'none',
      })),
    })),
    nodes: r.orderedNodes.map((n) => ({
      code: n.code,
      P: n.activePowerKw,
      S: n.apparentPowerKva,
      Ib: n.designCurrentA,
      cb: n.breakerLabel,
      cable: n.cableLabel,
      Iz: n.correctedAmpacityA,
      dU: n.cumulativeDropPercent,
      ik3: n.ik3MaxKa,
      ik1: n.ik1MinKa,
      Lmax: n.maxProtectedLengthM,
      sel: n.selectivityStatus,
      status: n.status,
      issues: n.issues.map((i) => i.code).join(','),
    })),
    totals: r.totals,
    overall: r.overallStatus,
  };
}

describe('calculateSystem — baseline các dự án mẫu', () => {
  for (const project of PRESET_PROJECTS) {
    it(project.name, () => {
      expect(summarize(project)).toMatchSnapshot();
    });
  }
});
