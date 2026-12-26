import { describe, expect, it } from 'vitest';
import { PRESET_PROJECTS } from '../../data/presets';
import { calculateSystem } from '../../engine/calculator';
import type { DistributionNode, Project } from '../../types/electrical';
import { buildLoadFormulas } from '../excelLoadFormulas';
import { orderScheduleRows } from '../pdfExportOptions';
import { ensureProjectSubstations } from '../treeHelpers';

function build(project: Project) {
  const calc = calculateSystem(project);
  const nodes = new Map<string, DistributionNode>();
  const visit = (n: DistributionNode) => {
    nodes.set(n.id, n);
    n.children.forEach(visit);
  };
  ensureProjectSubstations(project).forEach((s) => s.msbs.forEach((m) => visit(m.rootMsb)));
  const caps = calc.substations.flatMap((s) => s.msbs).filter((m) => m.capacitor.enabled);
  const schedule = orderScheduleRows(calc.orderedNodes);
  const built = buildLoadFormulas(schedule, {
    firstRow: 7,
    lineRef: 'U_day',
    phaseRef: 'U_pha',
    nodeOf: (r) => nodes.get(r.nodeId),
    capacitorOf: (r) => {
      const m = caps.find((c) => c.msbId === r.msbId);
      return m && { kvar: m.capacitor.installedKvar, ref: 'CAP' };
    },
  });
  return { schedule, ...built };
}

describe('công thức Excel cột tải', () => {
  it('mô hình công thức khớp engine ở mọi dòng của các dự án mẫu', () => {
    for (const p of PRESET_PROJECTS) {
      const { schedule, rows } = build(p);
      const missing = schedule.filter((_, i) => rows[i] === null).map((r) => r.row.code);
      expect(missing).toEqual([]);
    }
  });

  it('phụ tải: P tt = P đặt / η × Ksd, Ib không nhân Ksd; tủ cộng các lộ ngay dưới dòng tiêu đề', () => {
    const { schedule, rows } = build(PRESET_PROJECTS[1]);
    const load = schedule.findIndex((r) => r.row.kind === 'LOAD');
    const n = 7 + load;
    expect(rows[load]!.formulas.p).toBe(`F${n}/H${n}*G${n}`);
    expect(rows[load]!.formulas.ib).not.toContain(`G${n}`);
    expect(rows[0]!.formulas.p).toMatch(/^G7\*SUM\(I8:I\d+\)$/);
    expect(rows[0]!.formulas.q).toMatch(/^MAX\(0,G7\*SUM\(J8:J\d+\)-CAP\)$/);
  });
});
