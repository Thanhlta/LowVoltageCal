/**
 * Tủ phụ tải con: TBA → MSB → MDB → DB → DB (tủ AHU) → phụ tải.
 */
import { describe, expect, it } from 'vitest';
import { calculateSystem } from '../../engine/calculator';
import { parseLoadMatrix } from '../excelImportExport';
import { buildProjectFromExcel } from '../excelImportApply';
import { ALLOWED_CHILD_KINDS } from '../nodeKind';
import { ensureProjectSubstations } from '../treeHelpers';

const HEADER = ['Tủ cấp nguồn', 'Mã lộ / Mã tủ', 'Tên tủ / Phụ tải', 'Loại', 'P đặt (kW)'];

type N = { code: string; children: N[] };
const shape = (ns: N[]): string =>
  ns.map((n) => (n.children.length ? `${n.code}[${shape(n.children)}]` : n.code)).join(',');

describe('Tủ DB con (DB cấp cho DB)', () => {
  it('quy tắc cấp tủ cho phép DB → DB', () => {
    expect(ALLOWED_CHILD_KINDS.DB).toEqual(['DB', 'LOAD']);
    expect(ALLOWED_CHILD_KINDS.MDB).not.toContain('MDB');
  });

  it('ghi rõ "Tủ cấp nguồn" = DB cha → tủ AHU thành tủ con, tải nằm trong tủ AHU', () => {
    const r = parseLoadMatrix([
      HEADER,
      ['MSB-2', 'MDB-F2.1', 'MDB F2.1', 'MDB', 0],
      ['MDB-F2.1', 'MCC-F2.AC_1F', 'MCC AC 1F', 'DB', 0],
      ['MCC-F2.AC_1F', 'AHU-001', 'Tủ AHU 001', 'DB', 0],
      ['AHU-001', 'AHU-001.P1', 'Quạt AHU', 'LOAD', 4],
      ['AHU-001', 'AHU-001.P2', 'Bơm coil', 'LOAD', 0.37],
      ['', 'AHU-001.CO', 'Điều khiển (trống → tủ AHU phía trên)', 'LOAD', 0.5],
      ['MCC-F2.AC_1F', 'AHU-002', 'Tủ AHU 002', 'DB', 0],
      ['AHU-002', 'AHU-002.P1', 'Quạt AHU', 'LOAD', 5.5],
      ['MCC-F2.AC_1F', 'F2/1F/FCU', 'FCU nối thẳng MCC', 'LOAD', 1],
    ]);
    expect(r.warnings).toEqual([]);
    expect(shape(r.childrenTree)).toBe(
      'MDB-F2.1[MCC-F2.AC_1F[AHU-001[AHU-001.P1,AHU-001.P2,AHU-001.CO],AHU-002[AHU-002.P1],F2/1F/FCU]]'
    );
    expect(r.dbCount).toBe(3);
    expect(r.loadCount).toBe(5);

    // Tính toán: tủ AHU có kết quả riêng ở cấp 4 (MSB=0, MDB=1, MCC=2, AHU=3)
    const p = buildProjectFromExcel(r, 'AHU');
    const calc = calculateSystem(p);
    const msb = ensureProjectSubstations(p)[0].msbs[0].rootMsb;
    const ahu = msb.children[0].children[0].children[0];
    const ahuRes = calc.nodesById[ahu.id];
    expect(ahuRes.kind).toBe('DB');
    expect(ahuRes.level).toBe(3);
    expect(ahuRes.selectedBreakerInA).toBeGreaterThan(0);
    const mcc = calc.nodesById[msb.children[0].children[0].id];
    expect(ahuRes.cumulativeDropPercent).toBeGreaterThan(mcc.cumulativeDropPercent);
  });

  it('để trống "Tủ cấp nguồn" ở dòng DB → vẫn gắn vào MDB, không tự thành tủ con của DB trước', () => {
    const r = parseLoadMatrix([
      HEADER,
      ['MSB-1', 'MDB-01', 'MDB', 'MDB', 0],
      ['', 'DB-1', 'DB 1', 'DB', 0],
      ['', 'L1', 'Tải 1', 'LOAD', 10],
      ['', 'DB-2', 'DB 2', 'DB', 0],
      ['', 'L2', 'Tải 2', 'LOAD', 10],
    ]);
    expect(shape(r.childrenTree)).toBe('MDB-01[DB-1[L1],DB-2[L2]]');
  });

  it('MDB dưới DB vẫn bị cảnh báo sai cấp', () => {
    const r = parseLoadMatrix([
      HEADER,
      ['MSB-1', 'DB-1', 'DB 1', 'DB', 0],
      ['DB-1', 'MDB-X', 'MDB sai cấp', 'MDB', 0],
      ['MDB-X', 'L1', 'Tải', 'LOAD', 5],
    ]);
    expect(r.warnings.some((w) => w.includes('không đúng cấp'))).toBe(true);
  });
});
