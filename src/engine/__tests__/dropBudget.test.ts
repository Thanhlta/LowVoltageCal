/**
 * Chia ngân sách sụt áp theo cấp khi tự chọn cáp: tuyến cấp tủ không được dùng hết 5%,
 * nếu không lộ cuối vài kW bị phóng cáp lên hàng chục mm² (lỗi gặp ở dự án Promea).
 */
import { describe, expect, it } from 'vitest';
import { buildProjectFromExcel } from '../../utils/excelImportApply';
import { parseLoadMatrix } from '../../utils/excelImportExport';
import { calculateSystem } from '../calculator';

const H = ['Tủ cấp nguồn', 'Mã lộ / Mã tủ', 'Tên tủ / Phụ tải', 'Loại', 'Số pha', 'P đặt (kW)', 'Hệ số Ksd/Kdt', 'Phương pháp đi dây', 'Chiều dài L (m)', 'Nhóm tải'];

const run = () => {
  const rows: (string | number)[][] = [
    H,
    ['MSB-1', 'MDB-F1', 'MDB', 'MDB', '3P', 0, '', 'E', 150, ''],
    ['MDB-F1', 'DB-1F', 'DB', 'DB', '3P', 0, '', 'E', 60, ''],
    ['MSB-1', 'BIG', 'Tải lớn', 'LOAD', '3P', 800, 0.8, 'E', 20, 'MOTOR'],
    ['DB-1F', 'M3', '3kW 50m', 'LOAD', '3P', 3, 0.8, 'E', 50, 'MOTOR'],
    ['DB-1F', 'M55', '5.5kW 80m', 'LOAD', '3P', 5.5, 0.8, 'E', 80, 'MOTOR'],
    ['DB-1F', 'P2', '2kW 1P 70m', 'LOAD', '1P_L3', 2, 0.8, 'B2', 70, 'MOTOR'],
    ['DB-1F', 'M11', '11kW 60m', 'LOAD', '3P', 11, 0.8, 'E', 60, 'MOTOR'],
    ['DB-1F', 'LT', 'Đèn 1.2kW 40m', 'LOAD', '1P_L1', 1.2, 1, 'B2', 40, 'LIGHTING'],
  ];
  const p = buildProjectFromExcel(parseLoadMatrix(rows), 'x');
  const c = calculateSystem(p);
  const byCode = (code: string) => Object.values(c.nodesById).find((n) => n.code === code)!;
  return { byCode };
};

describe('Ngân sách sụt áp chia theo cấp', () => {
  it('lộ cuối tải nhỏ không bị phóng cáp quá mức', () => {
    const { byCode } = run();
    const total = (code: string) => byCode(code).selectedSectionMm2 * byCode(code).selectedRuns;
    expect(total('M3')).toBeLessThanOrEqual(4);
    expect(total('M55')).toBeLessThanOrEqual(10);
    expect(total('P2')).toBeLessThanOrEqual(10);
    expect(total('M11')).toBeLessThanOrEqual(10);
    expect(total('LT')).toBeLessThanOrEqual(6);
  });

  it('vẫn đạt sụt áp tích lũy: tải động lực ≤ 5%, chiếu sáng ≤ 3%', () => {
    const { byCode } = run();
    for (const code of ['M3', 'M55', 'P2', 'M11']) expect(byCode(code).cumulativeDropPercent).toBeLessThanOrEqual(5);
    expect(byCode('LT').cumulativeDropPercent).toBeLessThanOrEqual(3);
  });

  it('tuyến cấp tủ chỉ dùng phần ngân sách của mình', () => {
    const { byCode } = run();
    // MDB còn 2 cấp bên dưới, nhánh có chiếu sáng (3%) → đoạn MSB→MDB ≤ 3/3 = 1%
    expect(byCode('MDB-F1').segmentDropPercent).toBeLessThanOrEqual(1.0);
  });

  it('lộ dưới cần ít sụt áp → tuyến cấp tủ dùng phần thừa, không chọn dư cáp', () => {
    const feeder = (loadLengthM: number) => {
      const rows: (string | number)[][] = [
        H,
        ['MSB-1', 'DB-X', 'DB', 'DB', '3P', 0, '', 'E', 250, ''],
        ['DB-X', 'M1', '45kW', 'LOAD', '3P', 45, 1, 'E', loadLengthM, 'MOTOR'],
      ];
      const c = calculateSystem(buildProjectFromExcel(parseLoadMatrix(rows), 'x'));
      return Object.values(c.nodesById);
    };
    const near = feeder(5);
    const far = feeder(120);
    const db = (ns: typeof near) => ns.find((n) => n.code === 'DB-X')!;
    // Tải sát tủ: tuyến cấp tủ được vượt phần chia đều (5% / 2 cấp) → cáp nhỏ hơn khi tải ở xa
    expect(db(near).segmentDropPercent).toBeGreaterThan(2.5);
    expect(db(near).selectedSectionMm2).toBeLessThan(db(far).selectedSectionMm2);
    for (const n of [...near, ...far]) {
      expect(n.cumulativeDropPercent).toBeLessThanOrEqual(5);
      expect(n.issues.filter((i) => i.code === 'VOLTAGE_DROP')).toEqual([]);
    }
  });
});
