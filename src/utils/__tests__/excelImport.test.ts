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

describe('parseLoadMatrix — file mẫu 17 cột của phần mềm', () => {
  it('không nhận nhầm dòng hướng dẫn (ô gộp A2:Q2) là dòng tiêu đề', () => {
    const H = [
      'Tủ cấp nguồn', 'Mã lộ / Mã tủ', 'Tên tủ / Phụ tải', 'Loại', 'Nhóm tải', 'Số pha', 'P đặt (kW)',
      'Hệ số Ksd/Kdt', 'cos phi', 'Hiệu suất η', 'Chất liệu cáp', 'Cách điện', 'Phương pháp đi dây',
      'Chiều dài L (m)', 'Nhiệt độ (°C)', 'Số mạch chung', 'Hệ số an toàn (Kat)',
    ];
    const fill = (s: string) => Array(17).fill(s);
    const r = parseLoadMatrix([
      fill('BIỂU MẪU NHẬP DANH SÁCH PHỤ TẢI HẠ THẾ 22kV/0.4kV — TPL LOWVOLTAGECAL'),
      fill('Hướng dẫn: Cột tiêu đề màu đỏ là bắt buộc (Mã lộ, Tên tủ/tải, P đặt). Cột Loại, Nhóm tải, Số pha, Cáp hỗ trợ danh sách xổ xuống (Dropdown).'),
      Array(17).fill(''),
      H,
      ['MSB-01', 'MDB-01', 'Tủ phân phối chính', 'MDB', 'OTHER', '3P', 0, 0.85, 0.85, 1, 'Cu', 'XLPE', 'E', 20, 35, 1, 1.2],
      ['MDB-01', 'DB-SX1', 'Tủ động lực 1', 'DB', 'OTHER', '3P', 0, 0.8, 0.85, 1, 'Cu', 'XLPE', 'E', 45, 35, 2, 1.2],
      ['DB-SX1', 'F1.1', 'Dây chuyền ép nhựa', 'LOAD', 'MOTOR', '3P', 75, 0.8, 0.82, 0.92, 'Cu', 'XLPE', 'E', 30, 35, 2, 1.25],
      ['', 'F1.2', 'Máy nén khí 55kW', 'LOAD', 'MOTOR', '3P', 55, 0.85, 0.84, 0.93, 'Cu', 'XLPE', 'C', 25, 35, 1, 1.25],
      ['MSB-01', 'DB-CS', 'Tủ chiếu sáng', 'DB', 'LIGHTING', '3P', 0, 0.9, 0.92, 1, 'Cu', 'XLPE', 'B2', 40, 35, 2, 1.2],
      ['DB-CS', 'F3.2', 'Ổ cắm (Pha L1)', 'LOAD', 'SOCKET', '1P_L1', 5.5, 0.75, 0.9, 1, 'Cu', 'PVC', 'B1', 32, 35, 3, 1.25],
      ['MSB-01', 'F4.1', 'Bơm chữa cháy', 'LOAD', 'FIRE_PUMP', '3P', 45, 1, 0.85, 0.92, 'Cu', 'XLPE', 'D', 48, 30, 1, 1.25],
    ]);
    expect(shape(r.childrenTree)).toBe('MDB-01[DB-SX1[F1.1,F1.2]],DB-CS[F3.2],F4.1');
    const f11 = r.rows.find((x) => x.code === 'F1.1')!;
    expect(f11.name).toBe('Dây chuyền ép nhựa');
    expect(f11.ratedPowerKw).toBe(75);
    expect(f11.cosPhi).toBe(0.82);
    expect(f11.safetyFactor).toBe(1.25);
    expect(r.rows.find((x) => x.code === 'F3.2')!.phase).toBe('1P_L1');
    expect(r.rows.find((x) => x.code === 'F4.1')!.category).toBe('FIRE_PUMP');
  });
});

describe('parseLoadMatrix — cột "Tải ưu tiên (MPĐ)"', () => {
  it('x / Có / 1 → priorityLoad trên tủ và phụ tải; trống / Không → không đánh dấu', () => {
    const r = parseLoadMatrix([
      [...HEADER, 'Tải ưu tiên (MPĐ)'],
      ['', 'DB-01', 'Tủ ưu tiên', 'DB', 0, 'x'],
      ['', 'F1.1', 'Tải 1', 'LOAD', 10, ''],
      ['', 'DB-02', 'Tủ thường', 'DB', 0, 'Không'],
      ['', 'F2.1', 'Đèn sự cố', 'LOAD', 2, 'Có'],
      ['', 'F2.2', 'Ổ cắm', 'LOAD', 3, 0],
      ['', 'F2.3', 'Quạt hút khói', 'LOAD', 11, 1],
    ]);
    const byCode = (code: string, nodes = r.childrenTree): DistributionNode | undefined => {
      for (const n of nodes) {
        if (n.code === code) return n;
        const f = byCode(code, n.children);
        if (f) return f;
      }
      return undefined;
    };
    expect(byCode('DB-01')!.priorityLoad).toBe(true);
    expect(byCode('F1.1')!.priorityLoad).toBeUndefined();
    expect(byCode('DB-02')!.priorityLoad).toBeUndefined();
    expect(byCode('F2.1')!.priorityLoad).toBe(true);
    expect(byCode('F2.2')!.priorityLoad).toBeUndefined();
    expect(byCode('F2.3')!.priorityLoad).toBe(true);
  });

  it('file cũ không có cột ưu tiên → không đánh dấu nút nào', () => {
    const r = parseLoadMatrix([HEADER, ['', 'DB-01', 'Tủ', 'DB', 0], ['', 'F1', 'Tải', 'LOAD', 5]]);
    expect(r.rows.every((x) => !x.priorityLoad)).toBe(true);
  });
});

describe('parseLoadMatrix — nhóm quạt hút khói & cột Chế độ vận hành', () => {
  it('đọc SMOKE_FAN / hút khói và vai trò Thường / Ưu tiên / PCCC / Luôn chạy', () => {
    const r = parseLoadMatrix([
      ['Tủ cấp nguồn', 'Mã lộ', 'Tên tủ / Phụ tải', 'Loại', 'Nhóm tải', 'P đặt (kW)', 'Chế độ vận hành'],
      ['MSB-01', 'DB-EM', 'Tủ sự cố', 'DB', 'OTHER', 0, 'Luôn chạy'],
      ['DB-EM', 'EM1', 'Đèn exit', 'LOAD', 'LIGHTING', 1, ''],
      ['MSB-01', 'F1', 'Quạt hút khói', 'LOAD', 'SMOKE_FAN', 15, ''],
      ['MSB-01', 'F2', 'Quạt tăng áp cầu thang', 'LOAD', 'Quạt tăng áp', 11, 'PCCC'],
      ['MSB-01', 'F3', 'Server', 'LOAD', 'OTHER', 5, 'Ưu tiên'],
      ['MSB-01', 'F4', 'Máy nén', 'LOAD', 'MOTOR', 30, 'Thường'],
    ]);
    const row = (c: string) => r.rows.find((x) => x.code === c)!;
    expect(row('F1').category).toBe('SMOKE_FAN');
    expect(row('F2').category).toBe('SMOKE_FAN');
    expect(row('DB-EM').modeRole).toBe('ALWAYS');
    expect(row('EM1').modeRole).toBeUndefined();
    expect(row('F2').modeRole).toBe('FIRE');
    expect(row('F3').modeRole).toBe('PRIORITY');
    expect(row('F4').modeRole).toBe('NORMAL');
    const db = r.childrenTree.find((n) => n.code === 'DB-EM')!;
    expect(db.modeRole).toBe('ALWAYS');
    expect(r.childrenTree.find((n) => n.code === 'F3')!.modeRole).toBe('PRIORITY');
  });
});
