/** Lộ dự phòng (Spare 1P / 3P): chỉ có CB, không chọn / không ghi cỡ cáp. */
import { describe, expect, it } from 'vitest';
import { buildProjectFromExcel } from '../../utils/excelImportApply';
import { parseLoadMatrix } from '../../utils/excelImportExport';
import { calculateSystem } from '../calculator';
import { planTemplateSldSheets } from '../../utils/cadSldTemplateExport';

const H = ['Tủ cấp nguồn', 'Mã lộ / Mã tủ', 'Tên tủ / Phụ tải', 'Loại', 'Số pha', 'P đặt (kW)', 'Hệ số Ksd/Kdt', 'Phương pháp đi dây', 'Chiều dài L (m)', 'Nhóm tải'];
const p = buildProjectFromExcel(
  parseLoadMatrix([
    H,
    ['MSB-1', 'MSB-1', 'MSB', 'MSB', '3P', 0, 1, '', '', ''],
    ['MSB-1', 'DB-1', 'DB tầng 1', 'DB', '3P', 0, 1, 'E', 30, ''],
    ['DB-1', 'DB-1.01', 'Chiếu sáng', 'LOAD', '1P', 2, 1, 'B1', 25, 'LIGHTING'],
    ['DB-1', 'DB-1.02', 'Spare 3P', 'LOAD', '3P', 2.5, 0, 'B1', 400, 'OTHER'],
    ['DB-1', 'DB-1.03', 'Spare 1P', 'LOAD', '1P', 1, 0, 'B1', 400, 'OTHER'],
  ]),
  'x'
);

describe('Lộ dự phòng Spare', () => {
  const calc = calculateSystem(p);
  const rows = Object.values(calc.nodesById);
  const spares = rows.filter((r) => /^Spare/.test(r.name));

  it('có CB nhưng không có cáp, không lỗi sụt áp dù khai chiều dài lớn', () => {
    expect(spares).toHaveLength(2);
    for (const r of spares) {
      expect(r.isSpare).toBe(true);
      expect(r.selectedBreakerInA).toBeGreaterThan(0);
      expect(r.cableLabel).toBe('');
      expect(r.selectedSectionMm2).toBe(0);
      expect(r.segmentDropPercent).toBe(0);
      expect(r.issues.every((i) => i.code.startsWith('CB_'))).toBe(true);
    }
    expect(rows.find((r) => r.name === 'Chiếu sáng')!.isSpare).toBeUndefined();
  });

  it('bản vẽ CAD không ghi cỡ cáp cho lộ dự phòng', () => {
    const sheet = planTemplateSldSheets(p, calc).find((s) => s.title.includes('DB-1'))!;
    const texts = sheet.rec.prims.filter((x) => x.k === 'text').map((x) => (x as { value: string }).value);
    const cableTexts = texts.filter((t) => /mm2/.test(t));
    // chỉ còn cáp của lộ chiếu sáng (2 dòng: pha/trung tính + PE) và cáp đầu vào tủ
    expect(cableTexts.length).toBeLessThanOrEqual(4);
  });
});

describe('Tự chọn bộ khởi động khi nhập Excel', () => {
  const H2 = [...H, 'Khởi động'];
  const res = parseLoadMatrix([
    H2,
    ['MSB-1', 'MSB-1', 'MSB', 'MSB', '3P', 0, 1, '', '', '', ''],
    ['MSB-1', 'FP', 'Fire Pump', 'LOAD', '3P', 110, 1, 'E', 50, 'FIRE_PUMP', ''],
    ['MSB-1', 'JP', 'Jockey Pump', 'LOAD', '3P', 4.5, 1, 'E', 50, 'FIRE_PUMP', ''],
    ['MSB-1', 'M1', 'Máy nén', 'LOAD', '3P', 22, 1, 'E', 50, 'MOTOR', ''],
    ['MSB-1', 'M2', 'Máy lớn', 'LOAD', '3P', 75, 1, 'E', 50, 'MOTOR', ''],
    ['MSB-1', 'M3', 'Máy có biến tần', 'LOAD', '3P', 75, 1, 'E', 50, 'MOTOR', 'VFD'],
    ['MSB-1', 'M4', 'Máy có tủ riêng', 'LOAD', '3P', 30, 1, 'E', 50, 'MOTOR', 'Không'],
    ['MSB-1', 'L1', 'Chiếu sáng', 'LOAD', '1P', 2, 1, 'E', 50, 'LIGHTING', ''],
  ]);
  const st = (code: string) => res.rows.find((r) => r.code === code)?.starter;
  it('ô trống → theo nhóm tải & công suất; ghi rõ thì giữ; "Không" → không gắn', () => {
    expect(st('FP')).toBe('SD');
    expect(st('JP')).toBe('DOL');
    expect(st('M1')).toBe('SD');
    expect(st('M2')).toBe('SOFT');
    expect(st('M3')).toBe('VFD');
    expect(st('M4')).toBeUndefined();
    expect(st('L1')).toBeUndefined();
    expect(res.warnings.some((w) => w.includes('Tự chọn bộ khởi động cho 4'))).toBe(true);
  });
});

describe('Bộ khởi động nhóm HVAC', () => {
  const H2 = [...H, 'Khởi động'];
  const res = parseLoadMatrix([
    H2,
    ['MSB-1', 'MSB-1', 'MSB', 'MSB', '3P', 0, 1, '', '', '', ''],
    ['MSB-1', 'F1', 'Fan 1P', 'LOAD', '1P_L2', 1.1, 1, 'E', 30, 'HVAC', 'DOL'],
    ['MSB-1', 'AC', 'Máy lạnh', 'LOAD', '1P_L1', 2.5, 1, 'E', 30, 'HVAC', ''],
  ]);
  it('HVAC: nhận giá trị ghi trong Excel, ô trống không tự chọn', () => {
    expect(res.rows.find((r) => r.code === 'F1')?.starter).toBe('DOL');
    expect(res.rows.find((r) => r.code === 'AC')?.starter).toBeUndefined();
  });
});
