/**
 * Kiểm tra file Excel danh sách phụ tải bằng đúng bộ đọc của LowVoltageCal.
 *
 *   npx tsx scripts/check-load-list.ts "<đường dẫn file.xlsx>" [--tree] [--calc]
 *
 * In ra: cảnh báo khi nhập, trạm ↔ MSB, số tủ/tải và P đặt từng MSB, tủ gộp tải / tủ trống,
 * dòng tủ cha do phần mềm tự suy ra. --tree: in cây tủ (không in phụ tải).
 * --calc: tính toán như "Tạo dự án mới" và in MBA, phụ tải tính toán, mang tải từng trạm.
 * Xem HUONG_DAN_DANH_SACH_PHU_TAI.md để biết quy tắc lập file.
 */
import * as fs from 'fs';
import * as XLSX from 'xlsx';
import { calculateSystem } from '../src/engine/calculator';
import type { DistributionNode } from '../src/types/electrical';
import { buildProjectFromExcel, planSubstations } from '../src/utils/excelImportApply';
import { parseLoadMatrix } from '../src/utils/excelImportExport';
import { isLumpedPanel } from '../src/utils/nodeKind';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
if (!file) {
  console.error('Cách dùng: npx tsx scripts/check-load-list.ts "<file.xlsx>" [--tree] [--calc]');
  process.exit(1);
}
const showTree = args.includes('--tree');
const showCalc = args.includes('--calc');

// Đọc sheet đầu tiên, điền ô gộp giống phần mềm (parseLoadExcelFile)
const wb = XLSX.read(fs.readFileSync(file));
const sheetName = wb.SheetNames[0];
const sheet = wb.Sheets[sheetName];
for (const m of sheet['!merges'] || []) {
  const tl = sheet[XLSX.utils.encode_cell({ r: m.s.r, c: m.s.c })];
  if (!tl) continue;
  for (let r = m.s.r; r <= m.e.r; r++)
    for (let c = m.s.c; c <= m.e.c; c++)
      if (r !== m.s.r || c !== m.s.c) sheet[XLSX.utils.encode_cell({ r, c })] = { ...tl };
}
const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
const r = parseLoadMatrix(matrix);

const kwOf = (ns: DistributionNode[]): number =>
  ns.reduce((a, n) => a + (n.kind === 'LOAD' || isLumpedPanel(n) ? n.ratedPowerKw : kwOf(n.children)), 0);
const count = (ns: DistributionNode[], pred: (n: DistributionNode) => boolean): number =>
  ns.reduce((a, n) => a + (pred(n) ? 1 : 0) + count(n.children, pred), 0);
const f1 = (x: number) => Number(x.toFixed(1));

console.log(`File: ${file}`);
console.log(`Sheet đọc: "${sheetName}" (chỉ đọc sheet ĐẦU TIÊN)`);
console.log(
  `Tổng: ${r.rows.length} dòng · ${r.mdbCount} MDB · ${r.dbCount} DB · ${r.loadCount} phụ tải · P đặt ${r.totalInstalledKw} kW`
);

console.log(`\n== Cảnh báo khi nhập (${r.warnings.length})`);
r.warnings.forEach((w) => console.log(`  - ${w}`));

console.log('\n== Trạm biến áp ↔ MSB');
for (const plan of planSubstations(r.msbGroups)) {
  console.log(`  ${plan.code ?? '(trạm riêng)'}: ${plan.groups.map((g) => g.code).join(', ')}`);
  for (const g of plan.groups) {
    console.log(
      `    ${g.code}${g.name ? ` (${g.name})` : ''}: ${g.children.length} lộ ra · ${count(g.children, (n) => n.kind === 'MDB')} MDB · ${count(
        g.children,
        (n) => n.kind === 'DB'
      )} DB · ${count(g.children, (n) => n.kind === 'LOAD')} tải · P đặt ${f1(kwOf(g.children))} kW`
    );
  }
}

const inferred = r.rows.filter((x) => x.parentSource === 'inferred');
const defaulted = r.rows.filter((x) => x.kind !== 'MSB' && x.parentSource === 'default');
console.log(`\n== Tủ cha tự suy ra (cột "Tủ cấp nguồn" trống): ${inferred.length} dòng`);
inferred.slice(0, 15).forEach((x) => console.log(`  dòng ${x.rowIndex} ${x.code} → ${x.parentCode}`));
if (inferred.length > 15) console.log(`  … còn ${inferred.length - 15} dòng`);
if (defaulted.length)
  console.log(
    `  ${defaulted.length} dòng không tìm được tủ cha phía trên → nối thẳng MSB: ${defaulted
      .slice(0, 10)
      .map((x) => `${x.rowIndex}:${x.code}`)
      .join(', ')}`
  );

if (showTree) {
  console.log('\n== Cây tủ (không in phụ tải)');
  const walk = (n: DistributionNode, depth: number) => {
    const loads = n.children.filter((c) => c.kind === 'LOAD').length;
    const tag = isLumpedPanel(n) ? ` [tủ gộp ${n.ratedPowerKw} kW]` : n.children.length === 0 ? ' [TRỐNG]' : '';
    console.log(`${'  '.repeat(depth)}${n.kind} ${n.code} · ${loads} tải · ${f1(kwOf([n]))} kW${tag}`);
    n.children.filter((c) => c.kind !== 'LOAD').forEach((c) => walk(c, depth + 1));
  };
  for (const g of r.msbGroups) {
    console.log(`  MSB ${g.code} · ${g.children.filter((c) => c.kind === 'LOAD').length} tải nối thẳng`);
    g.children.filter((c) => c.kind !== 'LOAD').forEach((c) => walk(c, 2));
  }
}

if (showCalc) {
  console.log('\n== Tính toán (như "Tạo dự án mới & tự gợi ý MBA")');
  const p = buildProjectFromExcel(r, 'check');
  const calc = calculateSystem(p);
  for (const s of calc.substations) {
    const sub = p.substations!.find((x) => x.id === s.substationId)!;
    console.log(
      `  ${s.substationCode}: MBA ${sub.transformer.kva} kVA · mang tải ${s.transformer.loadingPercentAfter}%`
    );
    for (const m of s.msbs) {
      console.log(
        `    ${m.msbCode}: Ptt ${m.feederResult.activePowerKw} kW · Stt ${m.feederResult.apparentPowerKva} kVA · CB ${m.feederResult.breakerLabel}`
      );
    }
  }
}
