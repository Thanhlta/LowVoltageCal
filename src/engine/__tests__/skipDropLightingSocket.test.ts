/**
 * Tùy chọn dự án "Bỏ qua kiểm tra sụt áp lộ chiếu sáng / ổ cắm":
 * lộ cuối LIGHTING / SOCKET chọn cáp theo Iz + ổn định nhiệt, không báo lỗi ΔU,
 * tuyến cấp lên tủ không chừa ngân sách ΔU cho các lộ này.
 */
import { describe, expect, it } from 'vitest';
import { buildProjectFromExcel } from '../../utils/excelImportApply';
import { parseLoadMatrix } from '../../utils/excelImportExport';
import { calculateSystem } from '../calculator';

const H = ['Tủ cấp nguồn', 'Mã lộ / Mã tủ', 'Tên tủ / Phụ tải', 'Loại', 'Số pha', 'P đặt (kW)', 'Hệ số Ksd/Kdt', 'Phương pháp đi dây', 'Chiều dài L (m)', 'Nhóm tải'];

const run = (skip: boolean) => {
  const rows: (string | number)[][] = [
    H,
    ['MSB-1', 'MDB-F1', 'MDB', 'MDB', '3P', 0, '', 'E', 150, ''],
    ['MDB-F1', 'DB-1F', 'DB', 'DB', '3P', 0, '', 'E', 60, ''],
    ['MSB-1', 'BIG', 'Tải lớn', 'LOAD', '3P', 300, 0.8, 'E', 20, 'MOTOR'],
    ['DB-1F', 'LT', 'Đèn 1.5kW 120m', 'LOAD', '1P_L1', 1.5, 1, 'B2', 120, 'LIGHTING'],
    ['DB-1F', 'SK', 'Ổ cắm 2kW 100m', 'LOAD', '1P_L2', 2, 1, 'B2', 100, 'SOCKET'],
    ['DB-1F', 'M5', 'Động cơ 5.5kW 40m', 'LOAD', '3P', 5.5, 0.8, 'E', 40, 'MOTOR'],
  ];
  const p = buildProjectFromExcel(parseLoadMatrix(rows), 'x');
  p.settings.skipDropLightingSocket = skip;
  const c = calculateSystem(p);
  const byCode = (code: string) => Object.values(c.nodesById).find((n) => n.code === code)!;
  return { byCode };
};
const total = (n: { selectedSectionMm2: number; selectedRuns: number }) => n.selectedSectionMm2 * n.selectedRuns;
const dropIssues = (n: { issues: { code: string }[] }) => n.issues.filter((i) => i.code.startsWith('VOLTAGE_DROP'));

describe('Bỏ qua sụt áp lộ chiếu sáng / ổ cắm', () => {
  it('tắt (mặc định): lộ đèn / ổ cắm dài phải tăng cáp theo ΔU', () => {
    const { byCode } = run(false);
    expect(byCode('LT').dropCheckSkipped).toBeUndefined();
    expect(byCode('LT').cumulativeDropPercent).toBeLessThanOrEqual(3);
    expect(total(byCode('LT'))).toBeGreaterThan(2.5);
  });

  it('bật: lộ đèn / ổ cắm chọn cáp nhỏ nhất đạt Iz, không báo lỗi ΔU', () => {
    const off = run(false).byCode;
    const { byCode } = run(true);
    for (const code of ['LT', 'SK']) {
      const n = byCode(code);
      expect(n.dropCheckSkipped).toBe(true);
      expect(dropIssues(n)).toHaveLength(0);
      expect(total(n)).toBeLessThan(total(off(code)));
      expect(n.cumulativeDropPercent).toBeGreaterThan(0); // vẫn tính để tham khảo
    }
    // Lộ động lực vẫn kiểm tra bình thường
    expect(byCode('M5').dropCheckSkipped).toBeUndefined();
    expect(byCode('M5').cumulativeDropPercent).toBeLessThanOrEqual(5);
  });

  it('bật: tuyến cấp tủ không chừa ngân sách 3% chiếu sáng → cáp không lớn hơn', () => {
    const off = run(false).byCode;
    const { byCode } = run(true);
    expect(total(byCode('MDB-F1'))).toBeLessThanOrEqual(total(off('MDB-F1')));
    expect(byCode('MDB-F1').segmentDropPercent).toBeGreaterThanOrEqual(off('MDB-F1').segmentDropPercent);
  });
});
