/**
 * Sinh docs/phuong-phap-tinh/11-bang-tra.md từ dữ liệu thật trong src/data/standards.ts
 * Chạy: npx tsx scripts/gen-bang-tra.ts   (chạy lại mỗi khi sửa bảng tra trong code)
 */
import fs from 'fs';
import path from 'path';
import {
  ACB_FRAME_RATINGS_A,
  ATS_RATINGS_A,
  BREAKER_ICU_KA,
  BREAKER_RATINGS_A,
  BUSBAR_CATALOG,
  CABLE_TABLE,
  CAPACITOR_STEP_SIZES,
  GENERATOR_RATINGS_KVA,
  INSTALLATION_METHOD_LABELS,
  MIN_PARALLEL_SECTION_MM2,
  TRANSFORMER_CATALOG,
  UPS_BATTERY_DISCHARGE_FACTOR,
  UPS_RATINGS_KVA,
  getGroupingFactorK2,
  getTempFactorK1,
  getThermalConstantK,
} from '../src/data/standards';

const METHODS = ['A1', 'B1', 'B2', 'C', 'D', 'E', 'F'] as const;
const vn = (x: number) => String(x).replace('.', ',');
const row = (cells: (string | number)[]) => `| ${cells.map((c) => (typeof c === 'number' ? vn(c) : c)).join(' | ')} |`;
const sep = (n: number) => `|${'---|'.repeat(n)}`;

const out: string[] = [];
out.push('# 11. Bảng tra (sinh tự động từ mã nguồn)');
out.push('');
out.push('> File này được sinh bởi `npx tsx scripts/gen-bang-tra.ts` từ `src/data/standards.ts`. **Không sửa tay**: sửa dữ liệu trong code rồi chạy lại script.');
out.push('');

out.push('## 1. Cáp: điện trở, điện kháng, dòng cho phép cơ bản Iz0 (Cu/XLPE, 3 dây mang tải) <a id="cap"></a>');
out.push('');
out.push('R ở nhiệt độ làm việc (XLPE 90°C, PVC 70°C), Ω/km. Iz0 ở 30°C không khí / 20°C trong đất (phương pháp D), A.');
out.push('');
out.push(row(['S (mm²)', 'R Cu/XLPE', 'R Cu/PVC', 'R Al/XLPE', 'R Al/PVC', 'X', ...METHODS.map((m) => `Iz0 ${m}`)]));
out.push(sep(6 + METHODS.length));
for (const r of CABLE_TABLE) {
  out.push(row([r.sectionMm2, r.rCuXlpe, r.rCuPvc ?? '', r.rAlXlpe ?? '', r.rAlPvc, r.xOhmKm, ...METHODS.map((m) => r.iz0CuXlpe[m])]));
}
out.push('');
out.push('Quy đổi Iz0: PVC × 0,82 · nhôm × 0,78 · 1 pha (2 dây mang tải) × 1,12.');
out.push(`Tiết diện lớn nhất ${CABLE_TABLE[CABLE_TABLE.length - 1].sectionMm2} mm²; đi song song khi tiết diện ≥ ${MIN_PARALLEL_SECTION_MM2} mm².`);
out.push('');
out.push('Phương pháp lắp đặt:');
for (const m of METHODS) out.push(`- **${m}**: ${INSTALLATION_METHOD_LABELS[m]}`);
out.push('');

out.push('## 2. Hệ số nhiệt độ môi trường K1');
out.push('');
const temps = [20, 25, 30, 35, 40, 45, 50, 55];
out.push(row(['Môi trường', 'Cách điện', ...temps.map((t) => `${t}°C`)]));
out.push(sep(2 + temps.length));
for (const [env, method] of [['Không khí', 'E'], ['Trong đất (D)', 'D']] as const)
  for (const ins of ['XLPE', 'PVC'] as const)
    out.push(row([env, ins, ...temps.map((t) => getTempFactorK1(t, ins, method as any))]));
out.push('');

out.push('## 3. Hệ số nhóm K2 theo số mạch đi chung');
out.push('');
out.push(row(['Phương pháp', 1, 2, 3, 4, 5, 6]));
out.push(sep(7));
for (const [label, m] of [['E, F (khay / thang)', 'E'], ['D (trong đất)', 'D'], ['A1, B1, B2, C', 'C']] as const)
  out.push(row([label, ...[1, 2, 3, 4, 5, 6].map((n) => getGroupingFactorK2(n, m as any))]));
out.push('');

out.push('## 4. Hằng số ổn định nhiệt k (IEC 60364-4-43)');
out.push('');
out.push(row(['Vật liệu', 'XLPE', 'PVC']));
out.push(sep(3));
for (const mat of ['Cu', 'Al'] as const) out.push(row([mat, getThermalConstantK(mat, 'XLPE'), getThermalConstantK(mat, 'PVC')]));
out.push('');

out.push('## 5. Máy biến áp <a id="mba"></a>');
out.push('');
for (const kind of ['OIL', 'DRY'] as const) {
  out.push(`**${kind === 'OIL' ? 'MBA dầu' : 'MBA khô'}**`);
  out.push('');
  out.push(row(['kVA', 'uk %', 'P0 (W)', 'Pk (W)']));
  out.push(sep(4));
  for (const t of TRANSFORMER_CATALOG[kind]) out.push(row([t.kva, t.ukPercent, t.p0Watts, t.pkWatts]));
  out.push('');
}

out.push('## 6. Thiết bị');
out.push('');
out.push(`- Dòng định mức CB (A): ${BREAKER_RATINGS_A.join(', ')}`);
out.push(`- Khung ACB (A): ${ACB_FRAME_RATINGS_A.join(', ')}`);
out.push(`- Icu (kA): ${BREAKER_ICU_KA.join(', ')}`);
out.push(`- ATS (A): ${ATS_RATINGS_A.join(', ')}`);
out.push(`- Bước tụ bù (kvar): ${CAPACITOR_STEP_SIZES.join(', ')}`);
out.push(`- Máy phát (kVA): ${GENERATOR_RATINGS_KVA.join(', ')}`);
out.push(`- UPS (kVA): ${UPS_RATINGS_KVA.join(', ')}`);
out.push('');
out.push('**Thanh cái MSB**');
out.push('');
out.push(row(['Dòng định mức (A)', 'Thanh Cu (mm)', 'Icw (kA)']));
out.push(sep(3));
for (const b of BUSBAR_CATALOG) out.push(row([b.ratedA, b.cuBarMm, b.icwKa]));
out.push('');
out.push('**Hệ số xả ắc quy UPS theo thời gian lưu điện**');
out.push('');
out.push(row(['Phút', ...UPS_BATTERY_DISCHARGE_FACTOR.map((x) => x[0])]));
out.push(sep(1 + UPS_BATTERY_DISCHARGE_FACTOR.length));
out.push(row(['Hệ số', ...UPS_BATTERY_DISCHARGE_FACTOR.map((x) => x[1])]));
out.push('');

const file = path.join(process.cwd(), 'docs', 'phuong-phap-tinh', '11-bang-tra.md');
fs.writeFileSync(file, out.join('\n'));
console.log('Đã ghi', file);
