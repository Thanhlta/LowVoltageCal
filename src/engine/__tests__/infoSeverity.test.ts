/** Mục "trong phạm vi cho phép" là ghi chú (INFO): không tính cảnh báo; lộ PCCC vẫn yêu cầu chọn lọc toàn phần */
import { describe, expect, it } from 'vitest';
import { calculateSystem } from '../calculator';
import { PRESET_PROJECTS } from '../../data/presets';
import type { CalculatedNodeResult, Project } from '../../types/electrical';

const all = (p: Project) => Object.values(calculateSystem(p).nodesById) as CalculatedNodeResult[];

describe('Ghi chú (INFO) không tính là cảnh báo', () => {
  it('lộ thường chưa chọn lọc: SELECTIVITY là ghi chú, trạng thái lộ vẫn Đạt', () => {
    const p = structuredClone(PRESET_PROJECTS[0]);
    const nodes = all(p).filter((r) => r.issues.some((i) => i.code === 'SELECTIVITY'));
    expect(nodes.length).toBeGreaterThan(0);
    for (const r of nodes) {
      const sel = r.issues.find((i) => i.code === 'SELECTIVITY')!;
      expect(sel.severity).toBe('INFO');
      if (r.issues.every((i) => i.severity === 'INFO')) expect(r.status).toBe('PASS');
      // Không gợi ý nâng CB trên quá lớn (≤ 2,5 × cỡ đạt chọn lọc một phần); luôn nhắc tra bảng chọn lọc hãng
      expect(sel.recommendation).toMatch(/bảng chọn lọc của hãng/);
    }
  });

  it('lộ PCCC chưa chọn lọc toàn phần → cảnh báo', () => {
    const p = structuredClone(PRESET_PROJECTS[0]);
    // Tủ DB (CB cấp tủ nhiệt-từ) có 1 tải đổi thành quạt hút khói, CB lộ bằng CB cấp tủ → không chọn lọc
    const db = p.substations![0].msbs[0].rootMsb.children.find((k) => k.children.length > 0)!;
    const dbIn = calculateSystem(p).nodesById[db.id].selectedBreakerInA;
    const fp = db.children[0];
    fp.category = 'SMOKE_FAN';
    fp.breaker = { ...fp.breaker, autoSelect: false, type: 'MCCB', curve: 'TM', manualInA: dbIn, manualIcuKa: 50 };
    const r = calculateSystem(p).nodesById[fp.id];
    const w = r.issues.find((i) => i.code === 'SELECTIVITY' || i.code === 'SELECTIVITY_PARTIAL');
    expect(r.selectivityStatus).not.toBe('FULL');
    expect(w?.severity).toBe('WARNING');
    expect(w?.recommendation).toMatch(/PCCC/);
    expect(r.status).not.toBe('PASS');
    // Phương án 1 (rẻ nhất trước) kèm nút tác động lên CB cấp trên (lộ cấp tủ DB) → áp dụng thì đạt chọn lọc toàn phần
    expect(w?.action?.targetNodeId).toBe(db.id);
    expect(['SET_BREAKER_IN', 'SET_BREAKER_ELEC']).toContain(w?.action?.kind);
    const a = w!.action!;
    const dbRes = calculateSystem(p).nodesById[db.id];
    db.breaker =
      a.kind === 'SET_BREAKER_IN'
        ? { ...db.breaker, autoSelect: false, type: a.valueNum! >= 800 ? 'ACB' : 'MCCB', curve: a.valueNum! >= 800 ? 'ELEC' : 'TM', manualInA: a.valueNum!, manualIcuKa: Math.max(dbRes.selectedBreakerIcuKa, 25) }
        : a.valueNum
          ? { ...db.breaker, autoSelect: false, type: 'MCCB', curve: 'ELEC', manualInA: a.valueNum, manualIcuKa: Math.max(a.valueNum2 ?? 25, 25) }
          : { ...db.breaker, curve: 'ELEC' };
    const r2 = calculateSystem(p).nodesById[fp.id];
    expect(r2.selectivityStatus).toBe('FULL');
    expect(r2.issues.some((i) => /SELECTIVITY/.test(i.code) && i.severity === 'WARNING')).toBe(false);
  });
});
