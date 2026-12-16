/**
 * Nhập Excel nhiều tủ tổng MSB: tách đúng phụ tải theo MSB-1 / MSB-2,
 * mỗi MSB một trạm biến áp, hoặc nhiều MSB dùng chung trạm khi khai báo cùng mã TBA.
 */
import { describe, expect, it } from 'vitest';
import { calculateSystem } from '../../engine/calculator';
import { createBlankProject } from '../../data/presets';
import { parseLoadMatrix } from '../excelImportExport';
import { buildProjectFromExcel, planSubstations, replaceIntoProject } from '../excelImportApply';
import { ensureProjectSubstations } from '../treeHelpers';

const HEADER = ['Tủ cấp nguồn', 'Mã lộ / Mã tủ', 'Tên tủ / Phụ tải', 'Loại', 'P đặt (kW)'];

/** Dạng file Promea: không có dòng khai báo MSB, cột "Tủ cấp nguồn" ghi MSB-1 / MSB-2 */
const TWO_MSB = [
  HEADER,
  ['MSB-1', 'MDB-A', 'Tủ A', 'MDB', 0],
  ['MDB-A', 'DB-A1', 'Tủ A1', 'DB', 0],
  ['DB-A1', 'A1.1', 'Tải A1.1', 'LOAD', 100],
  ['MSB-1', 'MCC-FP', 'Bơm PCCC', 'DB', 0],
  ['MCC-FP', 'FP.1', 'Bơm', 'LOAD', 50],
  ['MSB-2', 'MDB-B', 'Tủ B', 'MDB', 0],
  ['MDB-B', 'B.1', 'Tải B.1', 'LOAD', 300],
  ['MSB-2', 'CH', 'Chiller', 'DB', 0],
  ['CH', 'CH.1', 'Chiller 1', 'LOAD', 200],
];

const codes = (ns: { code: string }[]) => ns.map((n) => n.code).join(',');

describe('parseLoadMatrix — nhiều MSB', () => {
  it('tách tủ theo đúng MSB ghi ở cột "Tủ cấp nguồn"', () => {
    const r = parseLoadMatrix(TWO_MSB);
    expect(r.msbGroups.map((g) => g.code)).toEqual(['MSB-1', 'MSB-2']);
    expect(codes(r.msbGroups[0].children)).toBe('MDB-A,MCC-FP');
    expect(codes(r.msbGroups[1].children)).toBe('MDB-B,CH');
    expect(codes(r.childrenTree)).toBe('MDB-A,MCC-FP,MDB-B,CH');
    expect(r.rows.find((x) => x.code === 'CH')!.parentCode).toBe('MSB-2');
  });

  it('MSB-01 ≡ MSB-1 ≡ MSB01; "MSB" trơn = MSB đầu tiên', () => {
    const r = parseLoadMatrix([
      HEADER,
      ['MSB-1', 'DB-1', 'T1', 'DB', 0],
      ['MSB-02', 'DB-2', 'T2', 'DB', 0],
      ['MSB01', 'DB-3', 'T3', 'DB', 0],
      ['MSB2', 'DB-4', 'T4', 'DB', 0],
      ['MSB', 'DB-5', 'T5', 'DB', 0],
    ]);
    expect(r.msbGroups.map((g) => `${g.code}:${codes(g.children)}`)).toEqual([
      'MSB-1:DB-1,DB-3,DB-5',
      'MSB-02:DB-2,DB-4',
    ]);
  });

  it('dòng khai báo MSB: "Tủ cấp nguồn" = mã TBA; tủ để trống cha thuộc MSB vừa khai báo', () => {
    const r = parseLoadMatrix([
      HEADER,
      ['TBA-01', 'MSB-1', 'Tủ tổng 1', 'MSB', 0],
      ['', 'MDB-A', 'Tủ A', 'MDB', 0],
      ['TBA-01', 'MSB-2', 'Tủ tổng 2', 'MSB', 0],
      ['', 'DB-B', 'Tủ B', 'DB', 0],
      ['TBA-02', 'MSB-3', 'Tủ tổng 3', 'MSB', 0],
      ['', 'DB-C', 'Tủ C', 'DB', 0],
    ]);
    expect(r.msbGroups.map((g) => `${g.code}@${g.substationCode}:${codes(g.children)}`)).toEqual([
      'MSB-1@TBA-01:MDB-A',
      'MSB-2@TBA-01:DB-B',
      'MSB-3@TBA-02:DB-C',
    ]);
    expect(r.msbGroups[0].name).toBe('Tủ tổng 1');
  });
});

describe('Áp dụng vào dự án', () => {
  it('2 MSB không ghi TBA → 2 trạm, mỗi trạm 1 MSB, MBA chọn theo tải từng trạm', () => {
    const p = buildProjectFromExcel(parseLoadMatrix(TWO_MSB), 'Test');
    const subs = ensureProjectSubstations(p);
    expect(subs.map((s) => `${s.code}:${s.msbs.map((m) => m.rootMsb.code)}`)).toEqual([
      'TBA-01:MSB-1',
      'TBA-02:MSB-2',
    ]);
    expect(codes(subs[1].msbs[0].rootMsb.children)).toBe('MDB-B,CH');

    const calc = calculateSystem(p);
    const [t1, t2] = calc.substations.map((s) => s.transformer);
    // Tải MSB-2 (500kW đặt) lớn hơn MSB-1 (150kW) → MBA trạm 2 lớn hơn, mang tải ≤ 80%
    expect(subs[1].transformer.kva).toBeGreaterThan(subs[0].transformer.kva);
    expect(t1.loadingPercentAfter).toBeLessThanOrEqual(80);
    expect(t2.loadingPercentAfter).toBeLessThanOrEqual(80);
  });

  it('MSB khai báo cùng TBA → chung trạm', () => {
    const r = parseLoadMatrix([
      HEADER,
      ['TBA-01', 'MSB-1', 'Tủ tổng 1', 'MSB', 0],
      ['MSB-1', 'L1', 'Tải 1', 'LOAD', 100],
      ['TBA-01', 'MSB-2', 'Tủ tổng 2', 'MSB', 0],
      ['MSB-2', 'L2', 'Tải 2', 'LOAD', 120],
      ['TBA-02', 'MSB-3', 'Tủ tổng 3', 'MSB', 0],
      ['MSB-3', 'L3', 'Tải 3', 'LOAD', 80],
    ]);
    expect(planSubstations(r.msbGroups).map((pl) => `${pl.code}:${codes(pl.groups)}`)).toEqual([
      'TBA-01:MSB-1,MSB-2',
      'TBA-02:MSB-3',
    ]);
    const p = buildProjectFromExcel(r, 'Test');
    const subs = ensureProjectSubstations(p);
    expect(subs.map((s) => `${s.code}:${s.msbs.map((m) => m.rootMsb.code)}`)).toEqual([
      'TBA-01:MSB-1,MSB-2',
      'TBA-02:MSB-3',
    ]);
    expect(calculateSystem(p).totals.msbCount).toBe(3);
  });

  it('thay vào dự án đang mở: MSB trùng mã được thay, MSB mới được thêm trạm', () => {
    const project = createBlankProject(); // có sẵn TBA-01 / MSB-01
    const msbId = ensureProjectSubstations(project)[0].msbs[0].id;
    const out = replaceIntoProject(project, parseLoadMatrix(TWO_MSB), msbId);
    expect(out.replaced).toEqual(['MSB-01']);
    expect(out.added).toEqual(['MSB-2']);
    const subs = ensureProjectSubstations(out.project);
    expect(subs).toHaveLength(2);
    expect(codes(subs[0].msbs[0].rootMsb.children)).toBe('MDB-A,MCC-FP');
    expect(codes(subs[1].msbs[0].rootMsb.children)).toBe('MDB-B,CH');
  });

  it('1 MSB trong file → giữ hành vi cũ (nạp vào MSB đang chọn)', () => {
    const project = createBlankProject();
    const msbId = ensureProjectSubstations(project)[0].msbs[0].id;
    const out = replaceIntoProject(
      project,
      parseLoadMatrix([HEADER, ['MSB-1', 'DB-X', 'X', 'DB', 0], ['DB-X', 'X1', 'X1', 'LOAD', 10]]),
      msbId
    );
    const subs = ensureProjectSubstations(out.project);
    expect(subs).toHaveLength(1);
    expect(codes(subs[0].msbs[0].rootMsb.children)).toBe('DB-X');
  });
});
