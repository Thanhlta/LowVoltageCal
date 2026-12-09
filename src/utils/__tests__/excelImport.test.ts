/**
 * Nhập Excel dựng cây MSB → MDB → DB → Phụ tải (mục 1).
 */
import { describe, expect, it } from 'vitest';
import type { DistributionNode } from '../../types/electrical';
import { parseLoadMatrix } from '../excelImportExport';

const HEADER = ['Tủ cấp nguồn', 'Mã lộ / Mã tủ', 'Tên tủ / Phụ tải', 'Loại', 'P đặt (kW)'];

/** Cây → chuỗi gọn để so sánh: "MDB-01[DB-01[F1.1,F1.2]]" */
function shape(nodes: DistributionNode[]): string {
  return nodes
    .map((n) => (n.children.length ? `${n.code}[${shape(n.children)}]` : n.code))
    .join(',');
}

describe('parseLoadMatrix — gắn tủ cha', () => {
  it('cột tủ cấp nguồn trống: phụ tải gắn vào tủ gần nhất phía trên (bảng nhóm theo tủ)', () => {
    const r = parseLoadMatrix([
      HEADER,
      ['', 'DB-01', 'Tủ 1', 'DB', 0],
      ['', 'F1.1', 'Tải 1', 'LOAD', 10],
      ['', 'F1.2', 'Tải 2', 'LOAD', 5],
      ['', 'DB-02', 'Tủ 2', 'DB', 0],
      ['', 'F2.1', 'Tải 3', 'LOAD', 7],
    ]);
    expect(shape(r.childrenTree)).toBe('DB-01[F1.1,F1.2],DB-02[F2.1]');
    expect(r.rows.find((x) => x.code === 'F1.2')!.parentSource).toBe('inferred');
  });

  it('cấp MDB: DB để trống gắn vào MDB phía trên, không gắn vào DB', () => {
    const r = parseLoadMatrix([
      HEADER,
      ['', 'MDB-01', 'Tủ chính', 'MDB', 0],
      ['', 'DB-01', 'Tủ 1', 'DB', 0],
      ['', 'F1.1', 'Tải 1', 'LOAD', 10],
      ['', 'DB-02', 'Tủ 2', 'DB', 0],
      ['', 'F2.1', 'Tải 2', 'LOAD', 7],
      ['MSB-01', 'F0.1', 'Bơm PCCC', 'LOAD', 45],
    ]);
    expect(shape(r.childrenTree)).toBe('MDB-01[DB-01[F1.1],DB-02[F2.1]],F0.1');
    expect(r.mdbCount).toBe(1);
    expect(r.dbCount).toBe(2);
    expect(r.loadCount).toBe(3);
  });

  it('cột tủ cấp nguồn ghi rõ: theo mã, kể cả tủ khai báo ở dòng phía dưới', () => {
    const r = parseLoadMatrix([
      HEADER,
      ['DB-02', 'F2.1', 'Tải', 'LOAD', 7],
      ['MDB-01', 'DB-02', 'Tủ 2', 'DB', 0],
      ['MSB-01', 'MDB-01', 'Tủ chính', 'MDB', 0],
    ]);
    expect(shape(r.childrenTree)).toBe('MDB-01[DB-02[F2.1]]');
  });

  it('cột Loại trống: nhận theo tiền tố mã MDB-/DB-', () => {
    const r = parseLoadMatrix([
      HEADER,
      ['', 'MDB-A', 'Tủ chính', '', 0],
      ['', 'DB-A1', 'Tủ nhánh', '', 0],
      ['', 'F1', 'Tải', '', 12],
    ]);
    expect(r.rows.map((x) => x.kind)).toEqual(['MDB', 'DB', 'LOAD']);
    expect(shape(r.childrenTree)).toBe('MDB-A[DB-A1[F1]]');
  });

  it('tủ cha chưa khai báo → tự tạo DB nối MSB và cảnh báo', () => {
    const r = parseLoadMatrix([HEADER, ['DB-X', 'F1', 'Tải', 'LOAD', 3]]);
    expect(shape(r.childrenTree)).toBe('DB-X[F1]');
    expect(r.warnings.some((w) => w.includes('DB-X'))).toBe(true);
  });

  it('vòng lặp tủ cha (DB-1 ↔ DB-2) không làm mất nút', () => {
    const r = parseLoadMatrix([
      HEADER,
      ['DB-2', 'DB-1', 'Tủ 1', 'DB', 0],
      ['DB-1', 'DB-2', 'Tủ 2', 'DB', 0],
    ]);
    const s = shape(r.childrenTree);
    expect(s).toContain('DB-1');
    expect(s).toContain('DB-2');
    expect(r.warnings.some((w) => w.includes('vòng lặp'))).toBe(true);
  });

  it('dòng Loại = MSB chỉ khai báo mã tủ tổng, không tạo nút', () => {
    const r = parseLoadMatrix([
      HEADER,
      ['', 'MSB-T1', 'Tủ tổng', 'MSB', 0],
      ['MSB-T1', 'DB-01', 'Tủ 1', 'DB', 0],
      ['', 'F1', 'Tải', 'LOAD', 4],
    ]);
    expect(shape(r.childrenTree)).toBe('DB-01[F1]');
    expect(r.rows.find((x) => x.code === 'DB-01')!.parentCode).toBe('MSB-T1');
  });
});
