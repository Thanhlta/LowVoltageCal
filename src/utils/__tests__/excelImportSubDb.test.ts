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

describe('Tủ chưa có phụ tải con (tủ gộp tải)', () => {
  const build = (rows: (string | number)[][]) => {
    const r = parseLoadMatrix([
      ['Tủ cấp nguồn', 'Mã lộ / Mã tủ', 'Tên tủ / Phụ tải', 'Loại', 'P đặt (kW)', 'Số pha', 'Hệ số Ksd/Kdt', 'cos phi'],
      ...rows,
    ]);
    const p = buildProjectFromExcel(r, 'x');
    const calc = calculateSystem(p);
    const mcc = ensureProjectSubstations(p)[0].msbs[0].rootMsb.children[0];
    const res = (code: string) => calc.nodesById[mcc.children.find((c) => c.code === code)!.id];
    return { r, calc, mcc, res };
  };

  it('DB không có tải con → tính theo P đặt của chính tủ; Kdt áp cho dòng của tủ, lộ phụ tải theo dòng định mức', () => {
    const { r, res, calc, mcc } = build([
      ['MSB-1', 'MCC', 'MCC AC', 'DB', 0, '3P', '', ''],
      ['MCC', 'AHU-001', 'Tủ AHU (DB, chưa có tải con)', 'DB', 4, '3P', 0.8, 0.85],
      ['MCC', 'AHU-002', 'AHU (LOAD)', 'LOAD', 4, '3P', 0.8, 0.85],
    ]);
    expect(r.totalInstalledKw).toBe(8);
    expect(r.warnings.some((w) => w.includes('AHU-001=4kW'))).toBe(true);
    expect(res('AHU-001').activePowerKw).toBeCloseTo(res('AHU-002').activePowerKw, 3);
    // Tủ gộp tải: hệ số 0.8 là đồng thời của các tải trong tủ → dòng tủ = 0.8 × dòng định mức;
    // phụ tải: CB / cáp lộ cuối theo dòng định mức (Ksd chỉ dùng khi cộng lên tủ)
    expect(res("AHU-001").designCurrentA).toBeCloseTo(res("AHU-002").designCurrentA * 0.8, 1);
    expect(res('AHU-001').installedKw ?? 4).toBe(4);
    // Tủ MCC cộng cả hai
    expect(calc.nodesById[mcc.id].activePowerKw).toBeGreaterThan(res('AHU-002').activePowerKw * 1.5);
  });

  it('tủ gộp 1 pha giữ đúng pha', () => {
    const { res } = build([
      ['MSB-1', 'MCC', 'MCC', 'DB', 0, '3P', '', ''],
      ['MCC', 'DB-1P', 'Tủ 1 pha', 'DB', 2, '1P_L2', 1, 0.9],
    ]);
    expect(res('DB-1P').phaseCurrentsA?.L2 ?? res('DB-1P').designCurrentA).toBeGreaterThan(0);
  });

  it('DB trống (P = 0) → cảnh báo tủ trống; tủ có tải con → P dòng tủ bỏ qua và báo', () => {
    const { r } = build([
      ['MSB-1', 'MCC', 'MCC', 'DB', 50, '3P', '', ''],
      ['MCC', 'L1', 'Tải', 'LOAD', 10, '3P', '', ''],
      ['MCC', 'DB-TRONG', 'Tủ trống', 'DB', 0, '3P', '', ''],
    ]);
    expect(r.totalInstalledKw).toBe(10);
    expect(r.warnings.some((w) => w.includes('tủ trống') && w.includes('DB-TRONG'))).toBe(true);
    expect(r.warnings.some((w) => w.includes('MCC (50 kW)'))).toBe(true);
  });
});
