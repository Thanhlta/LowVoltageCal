/**
 * Cấp tủ MSB → MDB → DB → Phụ tải (mục 2).
 */
import { describe, expect, it } from 'vitest';
import { createBlankProject, createNewPanelNode } from '../../data/presets';
import { computeSldLayout, measureSubtreeDepth } from '../../utils/sldLayout';
import { calculateSystem } from '../calculator';
import type { Project } from '../../types/electrical';

/** MSB-01 → MDB-01 → DB-01 (lộ F01.1 15kW) ; MSB-01 → DB-02 nối thẳng (lộ F02.1 15kW) */
function projectWithMdb(): Project {
  const p = createBlankProject();
  const root = p.substations![0].msbs[0].rootMsb;
  const mdb = createNewPanelNode('MDB', 1);
  const dbUnderMdb = createNewPanelNode('DB', 1);
  mdb.children = [dbUnderMdb]; // MDB chỉ chứa DB (bỏ lộ mẫu)
  const dbDirect = createNewPanelNode('DB', 2);
  root.children = [mdb, dbDirect];
  return p;
}

describe('Cấp tủ MDB', () => {
  const p = projectWithMdb();
  const r = calculateSystem(p);
  const byCode = (c: string) => {
    const n = r.orderedNodes.find((x) => x.code === c);
    if (!n) throw new Error(`không có nút ${c}`);
    return n;
  };

  it('tạo mã đúng chuẩn MDB-01 / DB-01 / F01.1', () => {
    expect(byCode('MDB-01').kind).toBe('MDB');
    expect(byCode('DB-01').kind).toBe('DB');
    expect(byCode('F01.1').kind).toBe('LOAD');
  });

  it('cấp (level) và tủ cha đúng: MSB 0 → MDB 1 → DB 2 → tải 3', () => {
    const msb = byCode('MSB-01');
    const mdb = byCode('MDB-01');
    const db = byCode('DB-01');
    const f = byCode('F01.1');
    expect([msb.level, mdb.level, db.level, f.level]).toEqual([0, 1, 2, 3]);
    expect(mdb.parentId).toBe(msb.nodeId);
    expect(db.parentId).toBe(mdb.nodeId);
    expect(f.parentId).toBe(db.nodeId);
  });

  it('công suất MDB = công suất DB bên dưới × Kđt của MDB', () => {
    const mdb = byCode('MDB-01');
    const db = byCode('DB-01');
    expect(mdb.activePowerKw).toBeCloseTo(db.activePowerKw * 0.85, 1);
    expect(mdb.designCurrentA).toBeGreaterThan(0);
  });

  it('tủ MDB mặc định dùng MCCB (hoặc ACB khi ≥ 800A), không dùng MCB', () => {
    expect(['MCCB', 'ACB']).toContain(byCode('MDB-01').selectedBreakerType);
  });

  it('ngắn mạch giảm dần theo cấp MSB → MDB → DB → tải', () => {
    const ik = ['MSB-01', 'MDB-01', 'DB-01', 'F01.1'].map((c) => byCode(c).ik3MaxKa);
    for (let i = 1; i < ik.length; i++) expect(ik[i]).toBeLessThan(ik[i - 1]);
  });

  it('sơ đồ: mỗi cấp thấp hơn cấp trên 250, khung vẽ đủ 3 cấp', () => {
    expect(measureSubtreeDepth(p.substations![0].msbs[0].rootMsb)).toBe(3);
    const lay = computeSldLayout(p, r);
    const mdbBranch = lay.subLayouts[0].msbs[0].topBranches[0];
    const dbBranch = mdbBranch.children[0];
    const loadBranch = dbBranch.children[0];
    expect(mdbBranch.busY).toBe(lay.msbBusY + 250);
    expect(dbBranch.busY).toBe(lay.msbBusY + 500);
    expect(loadBranch.parentBusY).toBe(lay.msbBusY + 500);
    expect(lay.canvasHeight).toBe(lay.msbBusY + 170 + 250 * 3);
  });
});
