import { orderScheduleRows } from './pdfExportOptions';
import { buildLoadFormulas, LOAD_COL, MODE_COLS } from './excelLoadFormulas';
import { OPERATING_MODES } from '../engine/operatingModes';
import { ALLOWED_CHILD_KINDS, INFERRED_CHILD_KINDS, isPanelKind, NODE_KIND_LABEL } from './nodeKind';
import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import { DEFAULT_BREAKER, DEFAULT_CABLE } from '../data/presets';
import { BREAKER_BRAND_LABELS } from '../data/standards';
import { DEFAULT_TPL_FIRM_NAME, getDefaultTplLogoDataUrl } from '../data/tplLogo';
import {
  ConductorMaterial,
  DistributionNode,
  InstallationMethod,
  InsulationType,
  LoadCategory,
  LoadModeRole,
  MotorStarter,
  PhaseConfig,
  Project,
  SystemCalculationResult,
} from '../types/electrical';
import { ensureProjectSubstations } from './treeHelpers';
import { PANEL_KDT_MIN, suggestPanelKdt } from '../engine/demandFactor';
import { isNoStarterCell, isStarterEligible, parseMotorStarter, suggestMotorStarter } from './motorStarter';
import { transformerModeRows } from './transformerModeRows';

/** Màu nền dòng được cấp từ máy phát trong bảng tính Excel */
export const GEN_FED_PANEL_FILL = 'FFFED7AA';
export const GEN_FED_LOAD_FILL = 'FFFFEDD5';

export interface ExcelColumnSpec {
  key: string;
  header: string;
  required: boolean;
  example: string;
  description: string;
}

export const EXCEL_COLUMNS_SPEC: ExcelColumnSpec[] = [
  {
    key: 'parentCode',
    header: 'Tủ cấp nguồn',
    required: false,
    example: 'TBA-01 (dòng MSB), MSB-01, MDB-01 hoặc DB-SX',
    description: 'Mã tủ cha cấp điện. Cấp tủ: TBA → MSB → MDB hoặc DB → DB (tủ phụ tải) / phụ tải → phụ tải; DB cấp tiếp DB con (tủ AHU, tủ điều khiển…) thì ghi rõ mã DB cha. Để trống → gắn vào tủ gần nhất phía trên (phụ tải → DB/MDB, DB → MDB, MDB → MSB; không tự suy ra DB con); ghi mã MSB (MSB-01, MSB-02…) → nối thẳng thanh cái MSB đó. Ở dòng khai báo MSB (Loại = MSB) ghi mã trạm biến áp cấp cho MSB: nhiều MSB cùng mã TBA → chung 1 trạm; để trống → mỗi MSB một trạm riêng',
  },
  {
    key: 'code',
    header: 'Mã lộ / Mã tủ',
    required: true,
    example: 'DB-SX, F1.1',
    description: 'Ký hiệu định danh duy nhất trên sơ đồ đơn tuyến',
  },
  {
    key: 'name',
    header: 'Tên tủ / Phụ tải',
    required: true,
    example: 'Máy nén khí trục vít',
    description: 'Tên thiết bị hoặc tủ phân phối hiển thị trên bảng tính',
  },
  {
    key: 'kind',
    header: 'Loại',
    required: false,
    example: 'MSB, MDB, DB hoặc LOAD',
    description: 'MSB = Tủ tổng (dòng khai báo, P đặt = 0, "Tủ cấp nguồn" = mã TBA); MDB = Tủ phân phối chính (dưới MSB); DB = Tủ phân phối nhánh / tủ phụ tải (dưới MSB, MDB hoặc DB khác); LOAD = Phụ tải. Để trống → nhận theo tiền tố mã (MSB-/MDB-/DB-), P đặt = 0 → DB, còn lại LOAD',
  },
  {
    key: 'category',
    header: 'Nhóm tải',
    required: false,
    example: 'MOTOR, HVAC, LIGHTING, SOCKET, FIRE_PUMP, SMOKE_FAN',
    description: 'Động cơ, Điều hòa, Chiếu sáng, Ổ cắm, Bơm PCCC (FIRE_PUMP), Quạt hút khói / tăng áp PCCC (SMOKE_FAN), Khác. FIRE_PUMP và SMOKE_FAN tự nhận là tải PCCC: chỉ chạy khi Cháy và Mất lưới',
  },
  {
    key: 'phase',
    header: 'Số pha',
    required: false,
    example: '3P, 1P_L1, 1P_L2, 1P_L3',
    description: '3P (400V) hoặc 1P_L1 / 1P_L2 / 1P_L3 (230V)',
  },
  {
    key: 'ratedPowerKw',
    header: 'P đặt (kW)',
    required: true,
    example: '45',
    description: 'Công suất định mức (kW). Với tủ DB có thể nhập 0',
  },
  {
    key: 'demandFactor',
    header: 'Hệ số Ksd/Kdt',
    required: false,
    example: '0.85',
    description: 'Ksd (0.1–1.0) cho phụ tải; Ksd = 0 = thiết bị dự phòng (VD bơm PCCC dự phòng) — không cộng vào tủ nhưng vẫn chọn CB/cáp riêng. Kdt cho tủ DB/MDB: Ksd đã tính ở từng tải nên Kdt tủ 0.8–1.0 (HVAC, PCCC, UPS ≈ 1.0); không dùng trung bình Ksd. Để trống ở dòng tủ → tự gợi ý theo loại tải',
  },
  {
    key: 'cosPhi',
    header: 'cos phi',
    required: false,
    example: '0.85',
    description: 'Hệ số công suất (0.50 – 0.99, mặc định 0.85)',
  },
  {
    key: 'efficiency',
    header: 'Hiệu suất η',
    required: false,
    example: '0.92',
    description: 'Hiệu suất động cơ (0.60 – 1.00, mặc định 1.0 hoặc 0.92)',
  },
  {
    key: 'material',
    header: 'Chất liệu cáp',
    required: false,
    example: 'Cu hoặc Al',
    description: 'Cu (Đồng) hoặc Al (Nhôm), mặc định Cu',
  },
  {
    key: 'insulation',
    header: 'Cách điện',
    required: false,
    example: 'XLPE hoặc PVC',
    description: 'XLPE hoặc PVC, mặc định XLPE',
  },
  {
    key: 'method',
    header: 'Phương pháp đi dây',
    required: false,
    example: 'A1, B1, B2, C, D, E, F',
    description: 'Chuẩn IEC 60364-5-52 (E = thang cáp, D = chôn ngầm)',
  },
  {
    key: 'lengthM',
    header: 'Chiều dài L (m)',
    required: false,
    example: '35',
    description: 'Chiều dài tuyến cáp tính sụt áp & ngắn mạch (m)',
  },
  {
    key: 'ambientTempC',
    header: 'Nhiệt độ (°C)',
    required: false,
    example: '35',
    description: 'Nhiệt độ môi trường tính K1 (mặc định 35°C)',
  },
  {
    key: 'groupingCircuits',
    header: 'Số mạch chung',
    required: false,
    example: '2',
    description: 'Số mạch cáp đi chung để tính hệ số K2 (1–6)',
  },
  {
    key: 'safetyFactor',
    header: 'Hệ số an toàn (Kat)',
    required: false,
    example: '',
    description: 'Hệ số dự phòng chọn CB: In ≥ Kat × Ib, không nhân vào Ib (1.0–2.5). Để trống = theo Kat mặc định của dự án (1.00 tải thường / 1.25 động cơ–HVAC–bơm–quạt / 1.10 tủ)',
  },
  {
    key: 'priorityLoad',
    header: 'Tải ưu tiên (MPĐ)',
    required: false,
    example: 'x, Có hoặc để trống',
    description: 'Đánh dấu tủ/phụ tải được máy phát cấp khi mất lưới (chế độ "Chỉ cấp tải ưu tiên"). Đánh dấu ở tủ DB → cả tủ được cấp. Nhóm FIRE_PUMP / SMOKE_FAN luôn được MPĐ cấp',
  },
  {
    key: 'modeRole',
    header: 'Chế độ vận hành',
    required: false,
    example: 'Thường, Ưu tiên, PCCC, Luôn chạy hoặc để trống',
    description:
      'Vai trò của tải trong 3 chế độ Bình thường / Cháy / Mất lưới. Thường: chỉ chạy Bình thường. Ưu tiên: Bình thường + Mất lưới (MPĐ). PCCC: Cháy + Mất lưới. Luôn chạy: cả 3 chế độ (tủ báo cháy, chiếu sáng sự cố). Để trống → tự nhận theo Nhóm tải và cột Tải ưu tiên; ghi ở tủ DB → các tải bên trong kế thừa',
  },
  {
    key: 'starter',
    header: 'Khởi động',
    required: false,
    example: 'DOL, S/D, VFD, SS, TPR, Không hoặc để trống (tự chọn)',
    description:
      'Bộ khởi động vẽ dưới CB trong sơ đồ nguyên lý: DOL trực tiếp, S/D sao–tam giác, VFD biến tần, SS khởi động mềm, TPR điều khiển thyristor (gia nhiệt). Áp dụng cho nhóm MOTOR, FIRE_PUMP, SMOKE_FAN, HVAC; nhóm khác bỏ qua. Để trống → tự chọn (HVAC không tự chọn, ghi rõ nếu cần): bơm PCCC / quạt hút khói ≤ 11 kW DOL, > 11 kW S/D; động cơ ≤ 7,5 kW DOL, ≤ 45 kW S/D, > 45 kW SS. Ghi "Không" để không vẽ bộ khởi động',
  },
];

/** Ô "Chế độ vận hành": Thường / Ưu tiên / PCCC / Luôn chạy (hoặc mã NORMAL / PRIORITY / FIRE / ALWAYS) */
function parseModeRole(val: unknown): LoadModeRole | undefined {
  const s = normalizeStr(val);
  if (!s) return undefined;
  if (s.includes('luon') || s.includes('always') || s.includes('suco')) return 'ALWAYS';
  if (s.includes('pccc') || s.includes('fire') || s.includes('chay')) return 'FIRE';
  if (s.includes('uutien') || s.includes('priority') || s.includes('mpd')) return 'PRIORITY';
  if (s.includes('thuong') || s.includes('normal')) return 'NORMAL';
  return undefined;
}

/** Ô "Tải ưu tiên": x / Có / Yes / 1 / ✓ → true */
function parseYes(val: unknown): boolean {
  const raw = String(val ?? '').trim();
  if (raw === '✓' || raw === '✔') return true;
  const s = normalizeStr(raw);
  return ['x', 'co', 'c', 'yes', 'y', '1', 'true', 'uutien', 'v', 'ok'].includes(s);
}

export type ExcelRowKind = 'MSB' | 'MDB' | 'DB' | 'LOAD';

export interface ParsedExcelRow {
  /** Số dòng trong sheet (đếm từ 1) */
  rowIndex: number;
  /** Giá trị gốc cột "Tủ cấp nguồn" (có thể rỗng) */
  parentCodeRaw: string;
  /** Mã tủ cha sau khi dựng cây */
  parentCode: string;
  /** explicit = ghi trong file · inferred = lấy tủ gần nhất phía trên · default = nối thẳng MSB */
  parentSource: 'explicit' | 'inferred' | 'default';
  code: string;
  name: string;
  /** MSB = dòng khai báo tủ tổng (chỉ dùng làm mã gốc, không tạo nút) */
  kind: ExcelRowKind;
  category: LoadCategory;
  phase: PhaseConfig;
  ratedPowerKw: number;
  demandFactor: number;
  /** false = ô Ksd/Kdt để trống (tủ sẽ lấy Kdt gợi ý theo loại tải) */
  demandFactorGiven?: boolean;
  safetyFactor?: number;
  cosPhi: number;
  efficiency: number;
  material: ConductorMaterial;
  insulation: InsulationType;
  method: InstallationMethod;
  lengthM: number;
  ambientTempC: number;
  groupingCircuits: number;
  /** Cột "Tải ưu tiên (MPĐ)" được đánh dấu */
  priorityLoad?: boolean;
  /** Cột "Chế độ vận hành" (để trống → tự nhận theo nhóm tải / cột ưu tiên) */
  modeRole?: LoadModeRole;
  /** Cột "Khởi động" (chỉ giữ cho phụ tải động cơ / máy sản xuất) */
  starter?: MotorStarter;
  warning?: string;
}

/** Một tủ tổng MSB đọc từ file (theo cột "Tủ cấp nguồn" = MSB-x hoặc dòng Loại = MSB) */
export interface ExcelMsbGroup {
  /** Mã MSB như ghi trong file (vd "MSB-1") */
  code: string;
  name?: string;
  /**
   * Mã trạm biến áp cấp cho MSB này — ghi ở cột "Tủ cấp nguồn" của dòng khai báo MSB (Loại = MSB).
   * Nhiều MSB cùng mã TBA → dùng chung 1 trạm; để trống → mỗi MSB một trạm riêng.
   */
  substationCode?: string;
  /** Các tủ / phụ tải nối thẳng thanh cái MSB này */
  children: DistributionNode[];
}

export interface ExcelParseResult {
  rows: ParsedExcelRow[];
  /** Mọi nút cấp 1 của tất cả MSB (giữ tương thích); dùng msbGroups để tách theo MSB */
  childrenTree: DistributionNode[];
  /** Danh sách MSB theo thứ tự xuất hiện; ≥ 2 nhóm → mỗi MSB một trạm biến áp */
  msbGroups: ExcelMsbGroup[];
  warnings: string[];
  mdbCount: number;
  dbCount: number;
  loadCount: number;
  totalInstalledKw: number;
}

function normalizeStr(input: unknown): string {
  return String(input ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]/g, '');
}

/** Làm tròn 4 chữ số thập phân — ô Excel có công thức hay ra số lẻ dấu phẩy động (1.4015999999) */
const round4 = (x: number) => Math.round(x * 1e4) / 1e4;

function parseNumber(val: unknown, fallback: number): number {
  if (typeof val === 'number' && Number.isFinite(val)) return round4(val);
  const cleaned = String(val ?? '')
    .trim()
    .replace(',', '.');
  const num = Number(cleaned);
  return Number.isFinite(num) && cleaned !== '' ? round4(num) : fallback;
}

function parseCategory(val: unknown): LoadCategory {
  const s = normalizeStr(val);
  if (s.includes('motor') || s.includes('dongco') || s.includes('may')) return 'MOTOR';
  if (s.includes('hvac') || s.includes('dieuhoa') || s.includes('chiller') || s.includes('thonggio'))
    return 'HVAC';
  if (s.includes('light') || s.includes('chieusang') || s.includes('den')) return 'LIGHTING';
  if (s.includes('socket') || s.includes('ocam') || s.includes('vanphong')) return 'SOCKET';
  if (s.includes('smoke') || s.includes('hutkhoi') || s.includes('tangap') || s.includes('pressur') || s.includes('staircase'))
    return 'SMOKE_FAN';
  if (s.includes('fire') || s.includes('pccc') || s.includes('chuachay')) return 'FIRE_PUMP';
  return 'OTHER';
}

function parsePhase(val: unknown): PhaseConfig {
  const s = normalizeStr(val);
  if (s.includes('l1') || s === '1pl1' || s === 'phaa' || s === 'a') return '1P_L1';
  if (s.includes('l2') || s === '1pl2' || s === 'phab' || s === 'b') return '1P_L2';
  if (s.includes('l3') || s === '1pl3' || s === 'phac' || s === 'c') return '1P_L3';
  if (s === '1p' || s === '1pha') return '1P_L1';
  return '3P';
}

function parseMethod(val: unknown): InstallationMethod {
  const s = String(val ?? '')
    .trim()
    .toUpperCase();
  if (['A1', 'B1', 'B2', 'C', 'D', 'E', 'F'].includes(s)) {
    return s as InstallationMethod;
  }
  return 'E';
}

function triggerWorkbookDownload(buffer: ArrayBuffer, filename: string): void {
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
};

const HEADER_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FF64748B' } },
  left: { style: 'thin', color: { argb: 'FF64748B' } },
  bottom: { style: 'medium', color: { argb: 'FFDC2626' } },
  right: { style: 'thin', color: { argb: 'FF64748B' } },
};

/**
 * Tạo và tải file Excel mẫu (.xlsx) được định dạng chuyên nghiệp (banner, màu sắc, viền bảng, dropdown)
 */
export async function downloadSampleExcelTemplate(): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'LowVoltageCal';
  wb.created = new Date();

  const ws = wb.addWorksheet('Danh_sach_phu_tai', {
    views: [{ state: 'frozen', ySplit: 4 }],
  });

  ws.columns = [
    { key: 'parentCode', width: 16 },
    { key: 'code', width: 15 },
    { key: 'name', width: 38 },
    { key: 'kind', width: 10 },
    { key: 'category', width: 14 },
    { key: 'phase', width: 11 },
    { key: 'ratedPowerKw', width: 13 },
    { key: 'demandFactor', width: 15 },
    { key: 'cosPhi', width: 11 },
    { key: 'efficiency', width: 13 },
    { key: 'material', width: 14 },
    { key: 'insulation', width: 12 },
    { key: 'method', width: 19 },
    { key: 'lengthM', width: 15 },
    { key: 'ambientTempC', width: 14 },
    { key: 'groupingCircuits', width: 14 },
    { key: 'safetyFactor', width: 16 },
    { key: 'priorityLoad', width: 14 },
    { key: 'modeRole', width: 15 },
    { key: 'starter', width: 12 },
  ];

  // Row 1: Title Banner (TPL Red)
  ws.mergeCells('A1:S1');
  const titleCell = ws.getCell('A1');
  titleCell.value = 'BIỂU MẪU NHẬP DANH SÁCH PHỤ TẢI HẠ THẾ 22kV/0.4kV — TPL LOWVOLTAGECAL';
  titleCell.font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFB91C1C' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(1).height = 30;

  // Row 2: Instructions Banner (Light Slate Gray)
  ws.mergeCells('A2:S2');
  const noteCell = ws.getCell('A2');
  noteCell.value =
    'Hướng dẫn: Cột tiêu đề màu đỏ là bắt buộc (Mã lộ, Tên tủ/tải, P đặt). Cột Loại, Nhóm tải, Số pha, Cáp hỗ trợ danh sách xổ xuống (Dropdown). Cột "Tải ưu tiên (MPĐ)": ghi x cho tủ/tải cấp từ máy phát. Cột "Chế độ vận hành": Thường / Ưu tiên / PCCC / Luôn chạy (để trống → tự nhận theo Nhóm tải). Cột "Khởi động": DOL / S/D / VFD / SS / TPR cho động cơ, bơm PCCC, quạt hút khói (để trống → tự chọn theo công suất, ghi "Không" để bỏ). Nhiều tủ tổng: khai báo mỗi MSB một dòng Loại = MSB, cột "Tủ cấp nguồn" ghi trạm (TBA-01, TBA-02…) — cùng mã TBA = chung trạm. Tủ phụ tải con (vd tủ AHU cấp từ DB-HVAC): khai báo Loại = DB, "Tủ cấp nguồn" ghi mã DB cha.';
  noteCell.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF334155' } };
  noteCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
  noteCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(2).height = 22;

  ws.getRow(3).height = 8;

  // Row 4: Styled Table Headers (Red for required, Dark Gray for optional)
  const headerRow = ws.getRow(4);
  headerRow.height = 30;
  EXCEL_COLUMNS_SPEC.forEach((col, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = col.header;
    cell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: col.required ? 'FFB91C1C' : 'FF334155' },
    };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = HEADER_BORDER;
  });

  const sampleRows = [
    ['TBA-01', 'MSB-01', 'Tủ phân phối tổng MSB-01', 'MSB', 'OTHER', '3P', 0, 1, 0.85, 1, 'Cu', 'XLPE', 'E', 12, 35, 1, 1.2, ''],
    ['MSB-01', 'MDB-01', 'Tủ phân phối chính Khu sản xuất', 'MDB', 'OTHER', '3P', 0, 0.9, 0.85, 1, 'Cu', 'XLPE', 'E', 20, 35, 1, 1.2, ''],
    ['MDB-01', 'DB-SX1', 'Tủ động lực Xưởng sản xuất 1', 'DB', 'OTHER', '3P', 0, 0.8, 0.85, 1, 'Cu', 'XLPE', 'E', 45, 35, 2, 1.2, ''],
    ['DB-SX1', 'F1.1', 'Dây chuyền ép nhựa số 1', 'LOAD', 'MOTOR', '3P', 75, 0.8, 0.82, 0.92, 'Cu', 'XLPE', 'E', 30, 35, 2, 1.25, '', '', 'VFD'],
    ['', 'F1.2', 'Máy nén khí trục vít 55kW (để trống → gắn DB-SX1 phía trên)', 'LOAD', 'MOTOR', '3P', 55, 0.85, 0.84, 0.93, 'Cu', 'XLPE', 'C', 25, 35, 1, 1.25, '', '', 'S/D'],
    ['MDB-01', 'DB-HVAC', 'Tủ Điều hòa & Thông gió', 'DB', 'HVAC', '3P', 0, 1.0, 0.86, 1, 'Cu', 'XLPE', 'E', 38, 35, 2, 1.2, ''],
    ['DB-HVAC', 'F2.1', 'Cụm máy Chiller giải nhiệt nước', 'LOAD', 'HVAC', '3P', 90, 0.85, 0.86, 0.94, 'Cu', 'XLPE', 'E', 22, 35, 1, 1.25, ''],
    ['DB-HVAC', 'DB-AHU-01', 'Tủ điều khiển AHU-01 (tủ con cấp từ DB-HVAC)', 'DB', 'HVAC', '3P', 0, 1.0, 0.85, 1, 'Cu', 'XLPE', 'E', 25, 35, 1, 1.2, ''],
    ['DB-AHU-01', 'AHU-01.P1', 'Quạt AHU-01', 'LOAD', 'HVAC', '3P', 4, 1.0, 0.85, 0.9, 'Cu', 'PVC', 'B2', 8, 35, 1, 1.25, '', '', 'VFD'],
    ['DB-AHU-01', 'AHU-01.P2', 'Bơm coil AHU-01', 'LOAD', 'MOTOR', '1P_L1', 0.37, 1.0, 0.8, 0.8, 'Cu', 'PVC', 'B2', 8, 35, 1, 1.25, '', '', 'DOL'],
    ['DB-AHU-01', 'AHU-01.CO', 'Điều khiển AHU-01', 'LOAD', 'OTHER', '1P_L2', 0.5, 1.0, 0.9, 1, 'Cu', 'PVC', 'B2', 8, 35, 1, 1.25, ''],
    ['MSB-01', 'DB-CS', 'Tủ Chiếu sáng & Ổ cắm văn phòng', 'DB', 'LIGHTING', '3P', 0, 0.9, 0.92, 1, 'Cu', 'XLPE', 'B2', 40, 35, 2, 1.2, ''],
    ['DB-CS', 'F3.1', 'Chiếu sáng LED nhà xưởng', 'LOAD', 'LIGHTING', '3P', 18, 0.95, 0.95, 1, 'Cu', 'XLPE', 'B2', 55, 35, 2, 1.2, 'x', ''],
    ['DB-CS', 'F3.2', 'Ổ cắm máy tính (Pha L1)', 'LOAD', 'SOCKET', '1P_L1', 5.5, 0.75, 0.9, 1, 'Cu', 'PVC', 'B1', 32, 35, 3, 1.25, ''],
    ['DB-CS', 'F3.3', 'Chiếu sáng hành chính (Pha L2)', 'LOAD', 'LIGHTING', '1P_L2', 4.5, 0.9, 0.95, 1, 'Cu', 'PVC', 'B1', 35, 35, 3, 1.25, 'x', ''],
    ['DB-CS', 'F3.4', 'Chiếu sáng sự cố / Exit (Pha L3)', 'LOAD', 'LIGHTING', '1P_L3', 1.2, 1.0, 0.95, 1, 'Cu', 'PVC', 'B1', 35, 35, 3, 1.25, 'x', 'Luôn chạy'],
    ['MSB-01', 'F4.1', 'Bơm chữa cháy điện (Chạy trực tiếp MSB)', 'LOAD', 'FIRE_PUMP', '3P', 45, 1.0, 0.85, 0.92, 'Cu', 'XLPE', 'D', 48, 30, 1, 1.25, 'x', 'PCCC'],
    ['MSB-01', 'F4.2', 'Quạt hút khói hành lang', 'LOAD', 'SMOKE_FAN', '3P', 15, 1.0, 0.85, 0.9, 'Cu', 'XLPE', 'E', 40, 35, 1, 1.25, 'x', 'PCCC'],
    ['MSB-01', 'F4.3', 'Quạt tăng áp cầu thang', 'LOAD', 'SMOKE_FAN', '3P', 11, 1.0, 0.85, 0.9, 'Cu', 'XLPE', 'E', 45, 35, 1, 1.25, 'x', 'PCCC'],
  ];

  sampleRows.forEach((rowVals, rowIdx) => {
    const vals: (string | number)[] = [...rowVals, ...Array(Math.max(0, EXCEL_COLUMNS_SPEC.length - rowVals.length)).fill('')];
    const r = ws.getRow(5 + rowIdx);
    r.height = 22;
    const isDb = vals[3] === 'DB' || vals[3] === 'MDB' || vals[3] === 'MSB';

    vals.forEach((val, colIdx) => {
      const cell = r.getCell(colIdx + 1);
      cell.value = val;
      cell.font = {
        name: 'Calibri',
        size: 10.5,
        bold: isDb,
        color: { argb: 'FF0F172A' },
      };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: isDb ? 'FFF1F5F9' : rowIdx % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF' },
      };
      cell.border = THIN_BORDER;

      if (colIdx === 17) {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
        if (val) cell.font = { ...cell.font, bold: true, color: { argb: 'FFB91C1C' } };
      } else if (colIdx === 18 || colIdx === 19) {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
        if (val === 'PCCC') cell.font = { ...cell.font, bold: true, color: { argb: 'FFB91C1C' } };
      } else if (colIdx >= 6 && colIdx <= 9) {
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
        cell.numFmt = colIdx === 6 ? '#,##0.0' : '0.00';
      } else if (colIdx === 16) {
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
        cell.numFmt = '0.00';
      } else if (colIdx >= 13) {
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
        cell.numFmt = '0';
      } else if (colIdx === 0 || colIdx === 1 || colIdx === 3 || colIdx === 5 || colIdx >= 10) {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      } else {
        cell.alignment = { vertical: 'middle', horizontal: 'left' };
      }
    });
  });

  // Add Excel dropdown validations for rows 5..100
  for (let r = 5; r <= 100; r++) {
    ws.getCell(r, 4).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: ['"MSB,MDB,DB,LOAD"'],
    };
    ws.getCell(r, 5).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: ['"MOTOR,HVAC,LIGHTING,SOCKET,FIRE_PUMP,SMOKE_FAN,OTHER"'],
    };
    ws.getCell(r, 6).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: ['"3P,1P_L1,1P_L2,1P_L3"'],
    };
    ws.getCell(r, 11).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: ['"Cu,Al"'],
    };
    ws.getCell(r, 12).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: ['"XLPE,PVC"'],
    };
    ws.getCell(r, 13).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: ['"A1,B1,B2,C,D,E,F"'],
    };
    ws.getCell(r, 18).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: ['"x,Có"'],
    };
    ws.getCell(r, 19).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: ['"Thường,Ưu tiên,PCCC,Luôn chạy"'],
    };
    ws.getCell(r, 20).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: ['"DOL,S/D,VFD,SS,TPR,Không"'],
    };
  }

  // Sheet 2: Guide
  const wsGuide = wb.addWorksheet('Huong_dan_nhap_lieu');
  wsGuide.columns = [
    { width: 8 },
    { width: 24 },
    { width: 14 },
    { width: 34 },
    { width: 58 },
  ];

  wsGuide.mergeCells('A1:E1');
  const gTitle = wsGuide.getCell('A1');
  gTitle.value = 'HƯỚNG DẪN CẤU TRÚC CỘT DỮ LIỆU NHẬP EXCEL — TPL LOWVOLTAGECAL';
  gTitle.font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FFFFFFFF' } };
  gTitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFB91C1C' } };
  gTitle.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  wsGuide.getRow(1).height = 30;

  const gHead = wsGuide.getRow(3);
  gHead.height = 26;
  ['STT', 'Tên cột trong Excel', 'Yêu cầu', 'Ví dụ hợp lệ', 'Giải thích kỹ thuật & Mặc định'].forEach(
    (label, idx) => {
      const c = gHead.getCell(idx + 1);
      c.value = label;
      c.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FFFFFFFF' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF334155' } };
      c.alignment = { vertical: 'middle', horizontal: idx === 0 ? 'center' : 'left' };
      c.border = HEADER_BORDER;
    }
  );

  EXCEL_COLUMNS_SPEC.forEach((col, i) => {
    const r = wsGuide.getRow(4 + i);
    r.height = 22;
    const rowVals = [
      i + 1,
      col.header,
      col.required ? 'Bắt buộc' : 'Tùy chọn',
      col.example,
      col.description,
    ];
    rowVals.forEach((v, cIdx) => {
      const cell = r.getCell(cIdx + 1);
      cell.value = v;
      cell.font = {
        name: 'Calibri',
        size: 10.5,
        bold: cIdx === 1 || (cIdx === 2 && col.required),
        color: { argb: cIdx === 2 && col.required ? 'FFB91C1C' : 'FF0F172A' },
      };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: i % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF' },
      };
      cell.border = THIN_BORDER;
      cell.alignment = { vertical: 'middle', horizontal: cIdx === 0 ? 'center' : 'left' };
    });
  });

  const buffer = await wb.xlsx.writeBuffer();
  triggerWorkbookDownload(buffer, 'mau-danh-sach-phu-tai-lowvoltagecal.xlsx');
}

/**
 * Điền giá trị ô gộp (merge) xuống mọi ô trong vùng gộp.
 * SheetJS chỉ trả giá trị cho ô đầu vùng gộp, các ô còn lại rỗng → cột "Tủ cấp nguồn" gộp nhiều dòng sẽ bị mất.
 */
function fillMergedCells(sheet: XLSX.WorkSheet): void {
  const merges = sheet['!merges'] || [];
  for (const m of merges) {
    const topLeft = sheet[XLSX.utils.encode_cell({ r: m.s.r, c: m.s.c })];
    if (!topLeft) continue;
    for (let r = m.s.r; r <= m.e.r; r++) {
      for (let c = m.s.c; c <= m.e.c; c++) {
        if (r === m.s.r && c === m.s.c) continue;
        sheet[XLSX.utils.encode_cell({ r, c })] = { ...topLeft };
      }
    }
  }
}

/**
 * Đọc file Excel (.xlsx, .xls, .csv) — tự động dò dòng tiêu đề trong 10 dòng đầu tiên
 */
export async function parseLoadExcelFile(file: File): Promise<ExcelParseResult> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = wb.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('File Excel không có sheet dữ liệu nào.');
  }
  const sheet = wb.Sheets[firstSheetName];
  fillMergedCells(sheet);
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
  });
  return parseLoadMatrix(matrix);
}

/**
 * Nhận dạng loại dòng: theo cột "Loại", nếu trống thì theo tiền tố mã (MSB/MDB/DB/SMDB),
 * nếu vẫn không rõ: P đặt = 0 → tủ DB, ngược lại → phụ tải.
 */
function detectRowKind(kindStr: string, codeNorm: string, ratedPowerKw: number): ExcelRowKind {
  if (kindStr) {
    if (kindStr === 'load' || kindStr.includes('phutai') || kindStr.includes('load')) return 'LOAD';
    if (kindStr === 'msb' || kindStr.includes('tutong')) return 'MSB';
    if (kindStr === 'mdb' || kindStr.includes('mdb') || kindStr.includes('phanphoichinh')) return 'MDB';
    if (
      kindStr === 'db' ||
      kindStr.includes('db') ||
      kindStr.includes('tu') ||
      kindStr.includes('panel')
    ) {
      return 'DB';
    }
  }
  if (codeNorm.startsWith('msb')) return 'MSB';
  if (codeNorm.startsWith('mdb')) return 'MDB';
  if (codeNorm.startsWith('smdb') || codeNorm.startsWith('db')) return 'DB';
  return ratedPowerKw === 0 ? 'DB' : 'LOAD';
}

/**
 * Phân tích ma trận ô (dòng × cột) của sheet đầu tiên và dựng cây MSB → MDB → DB → Phụ tải.
 *
 * Quy tắc gắn tủ cha:
 * 1. Cột "Tủ cấp nguồn" có giá trị → gắn vào tủ có mã đó (tủ có thể khai báo ở dòng bất kỳ).
 *    Ghi "MSB" / mã MSB → nối thẳng vào MSB.
 * 2. Cột trống → gắn vào tủ gần nhất PHÍA TRÊN được phép chứa loại nút này
 *    (phụ tải → DB/MDB, DB → MDB, MDB → MSB). Không có → nối thẳng MSB.
 */
export function parseLoadMatrix(matrix: unknown[][]): ExcelParseResult {
  if (matrix.length === 0) {
    throw new Error('Sheet đầu tiên không có dữ liệu.');
  }

  // Tự động tìm dòng tiêu đề: chấm điểm theo số Ô KHÁC NHAU khớp tên cột.
  // (Không ghép cả dòng thành chuỗi: dòng hướng dẫn gộp ô A2:Q2 có chữ "Mã lộ, Tên tủ/tải, P đặt"
  //  bị điền ra 17 ô giống hệt nhau → trước đây bị nhận nhầm là dòng tiêu đề.)
  const HEADER_TOKENS = [
    'malo', 'matu', 'code', 'tentu', 'tenphutai', 'name', 'pdat', 'congsuat', 'power',
    'tucapnguon', 'tucha', 'parent', 'loai', 'kind', 'nhomtai', 'sopha', 'phase', 'cosphi',
    'hesoksd', 'hesokdt', 'hieusuat', 'chatlieu', 'cachdien', 'phuongphap', 'chieudai',
    'nhietdo', 'somach', 'hesoantoan', 'kat', 'uutien',
  ];
  let autoStarterCount = 0;
  const headerScore = (row: unknown[] | undefined): number => {
    const distinct = new Set(
      (row || []).map((cell) => normalizeStr(cell)).filter((s) => s !== '' && s.length <= 40)
    );
    let score = 0;
    distinct.forEach((s) => {
      if (HEADER_TOKENS.some((t) => s.includes(t))) score++;
    });
    return score;
  };
  let headerRowIdx = 0;
  let bestScore = 0;
  for (let i = 0; i < Math.min(15, matrix.length); i++) {
    const sc = headerScore(matrix[i]);
    if (sc > bestScore) {
      bestScore = sc;
      headerRowIdx = i;
    }
  }

  const headers = (matrix[headerRowIdx] || []).map((h) => String(h ?? '').trim());
  const rawObjects: { obj: Record<string, unknown>; sheetRow: number }[] = [];
  for (let r = headerRowIdx + 1; r < matrix.length; r++) {
    const rowArr = matrix[r] || [];
    const hasContent = rowArr.some((c) => String(c ?? '').trim() !== '');
    if (!hasContent) continue;
    const obj: Record<string, unknown> = {};
    headers.forEach((h, cIdx) => {
      if (h) obj[h] = rowArr[cIdx] ?? '';
    });
    rawObjects.push({ obj, sheetRow: r + 1 });
  }

  if (rawObjects.length === 0) {
    throw new Error('Không tìm thấy dòng dữ liệu phụ tải nào bên dưới tiêu đề.');
  }

  const pickField = (
    obj: Record<string, unknown>,
    candidates: string[]
  ): unknown => {
    const normalizedEntries = Object.entries(obj).map(([k, v]) => ({
      norm: normalizeStr(k),
      val: v,
    }));
    for (const c of candidates) {
      const target = normalizeStr(c);
      const exact = normalizedEntries.find((e) => e.norm === target);
      if (exact && String(exact.val).trim() !== '') return exact.val;
    }
    for (const c of candidates) {
      const target = normalizeStr(c);
      const partial = normalizedEntries.find((e) => e.norm.includes(target));
      if (partial && String(partial.val).trim() !== '') return partial.val;
    }
    return '';
  };

  const parsedRows: ParsedExcelRow[] = [];
  const warnings: string[] = [];

  rawObjects.forEach(({ obj: raw, sheetRow }, idx) => {
    const codeRaw = String(
      pickField(raw, ['Mã lộ / Mã tủ', 'Mã lộ', 'Mã tủ', 'Code', 'Ma lo'])
    ).trim();
    const nameRaw = String(
      pickField(raw, ['Tên tủ / Phụ tải', 'Tên phụ tải', 'Tên thiết bị', 'Name', 'Ten'])
    ).trim();

    if (!codeRaw && !nameRaw) return;

    const parentCodeRaw = String(
      pickField(raw, [
        'Tủ cấp nguồn',
        'Tủ cha',
        'Parent',
        'Tu cap nguon',
        'Tu cha',
        'Nguồn cấp',
        'Thuộc tủ',
        'Feeder',
      ])
    ).trim();

    const kindStr = normalizeStr(
      pickField(raw, ['Loại', 'Loại nút', 'Kind', 'Type', 'Loai'])
    );
    const ratedPowerKw = Math.max(
      0,
      parseNumber(
        pickField(raw, ['P đặt (kW)', 'Công suất', 'P dat', 'Power', 'kW']),
        0
      )
    );

    const kind = detectRowKind(kindStr, normalizeStr(codeRaw), ratedPowerKw);
    const isPanelRow = kind !== 'LOAD';

    const category = parseCategory(
      pickField(raw, ['Nhóm tải', 'Nhóm', 'Category', 'Nhom tai'])
    );
    const phase = parsePhase(pickField(raw, ['Số pha', 'Pha', 'Phase', 'So pha']));

    const demandFactorRaw = pickField(raw, ['Hệ số Ksd/Kdt', 'Ksd', 'Kdt', 'Hệ số sử dụng', 'Demand']);
    const demandFactorGiven = String(demandFactorRaw ?? '').trim() !== '';
    // Tủ để trống Kdt → gợi ý theo loại tải sau khi dựng cây (suggestPanelKdt)
    // Phụ tải được nhập Ksd = 0 (thiết bị dự phòng, không cộng vào tủ); tủ tối thiểu 0.1
    const dfParsed = parseNumber(demandFactorRaw, isPanelRow ? 0.9 : 0.8);
    const demandFactor =
      !isPanelRow && demandFactorGiven && dfParsed <= 0 ? 0 : Math.min(1, Math.max(0.1, dfParsed));

    const cosPhi = Math.min(
      0.99,
      Math.max(
        0.5,
        parseNumber(pickField(raw, ['cos phi', 'cosphi', 'PF', 'He so cong suat']), 0.85)
      )
    );

    const defaultEff =
      kind === 'LOAD' && (category === 'MOTOR' || category === 'FIRE_PUMP' || category === 'SMOKE_FAN') ? 0.92 : 1.0;
    const efficiency = Math.min(
      1,
      Math.max(
        0.6,
        parseNumber(pickField(raw, ['Hiệu suất η', 'Hiệu suất', 'Efficiency', 'Eta']), defaultEff)
      )
    );

    const matStr = normalizeStr(
      pickField(raw, ['Chất liệu cáp', 'Chất liệu', 'Material', 'Loi dan'])
    );
    const material: ConductorMaterial =
      matStr.includes('al') || matStr.includes('nhom') ? 'Al' : 'Cu';

    const insStr = normalizeStr(
      pickField(raw, ['Cách điện', 'Insulation', 'Cach dien'])
    );
    const insulation: InsulationType = insStr.includes('pvc') ? 'PVC' : 'XLPE';

    const method = parseMethod(
      pickField(raw, ['Phương pháp đi dây', 'Phương pháp', 'Method', 'Phuong phap'])
    );

    const lengthM = Math.max(
      1,
      parseNumber(pickField(raw, ['Chiều dài L (m)', 'Chiều dài', 'Length', 'Chieu dai']), 30)
    );
    const ambientTempC = Math.min(
      55,
      Math.max(
        15,
        parseNumber(pickField(raw, ['Nhiệt độ (°C)', 'Nhiệt độ', 'Temp']), 35)
      )
    );
    const groupingCircuits = Math.min(
      6,
      Math.max(
        1,
        Math.round(
          parseNumber(
            pickField(raw, ['Số mạch chung', 'Số mạch', 'Grouping']),
            2
          )
        )
      )
    );

    // Kat để trống → không ghi vào lộ, lộ dùng Kat mặc định của dự án (Thông tin dự án)
    const sfParsed = parseNumber(
      pickField(raw, [
        'Hệ số an toàn (Kat)',
        'Hệ số an toàn',
        'Safety',
        'Starting',
        'Safety / Starting',
        'Kat',
      ]),
      NaN
    );
    const safetyFactor = Number.isFinite(sfParsed) ? Math.min(2.5, Math.max(1.0, sfParsed)) : undefined;

    const priorityLoad = parseYes(
      pickField(raw, ['Tải ưu tiên (MPĐ)', 'Tải ưu tiên', 'Ưu tiên', 'Priority', 'Cấp từ MPĐ'])
    );
    const modeRole = parseModeRole(
      pickField(raw, ['Chế độ vận hành', 'Chế độ', 'Vai trò', 'Operating mode', 'Mode'])
    );
    const starterCell = pickField(raw, ['Khởi động', 'Kiểu khởi động', 'Bộ khởi động', 'Starter', 'Starting method']);
    const starterGiven = parseMotorStarter(starterCell);
    // Ô trống → tự chọn theo nhóm tải & công suất; ghi "Không" / "-" → không gắn bộ khởi động
    const starterAuto =
      !starterGiven && !isNoStarterCell(starterCell) && kind === 'LOAD'
        ? suggestMotorStarter(category, ratedPowerKw, nameRaw)
        : undefined;
    const starter = starterGiven ?? starterAuto;
    if (starterAuto) autoStarterCount++;

    let rowWarning: string | undefined;
    if (kind === 'LOAD' && ratedPowerKw <= 0) {
      rowWarning = 'Phụ tải có P đặt = 0 kW, tự gán mặc định 5 kW.';
      warnings.push(`Dòng ${sheetRow} (${codeRaw || nameRaw}): ${rowWarning}`);
    }

    parsedRows.push({
      rowIndex: sheetRow,
      parentCodeRaw,
      parentCode: parentCodeRaw,
      parentSource: parentCodeRaw ? 'explicit' : 'default',
      code: codeRaw || `L${idx + 1}`,
      name: nameRaw || `Mạch ${codeRaw || idx + 1}`,
      kind,
      category,
      phase,
      ratedPowerKw: kind === 'LOAD' && ratedPowerKw <= 0 ? 5 : ratedPowerKw,
      demandFactor,
      demandFactorGiven,
      safetyFactor,
      cosPhi,
      efficiency,
      material,
      insulation,
      method,
      lengthM,
      ambientTempC,
      groupingCircuits,
      priorityLoad: priorityLoad || undefined,
      modeRole,
      starter: kind === 'LOAD' && isStarterEligible({ kind: 'LOAD', category, name: nameRaw }) ? starter : undefined,
      warning: rowWarning,
    });
  });

  if (autoStarterCount > 0) {
    warnings.push(
      `Tự chọn bộ khởi động cho ${autoStarterCount} phụ tải động cơ / bơm / quạt có ô "Khởi động" trống (DOL / S/D / SS theo công suất). Ghi "Không" để bỏ.`
    );
  }
  if (parsedRows.length === 0) {
    throw new Error('Không đọc được dòng phụ tải hợp lệ nào từ file.');
  }

  const built = buildTreeFromRows(parsedRows, warnings);
  return {
    rows: parsedRows,
    childrenTree: built.topLevel,
    msbGroups: built.msbGroups,
    warnings,
    mdbCount: built.mdbCount,
    dbCount: built.dbCount,
    loadCount: built.loadCount,
    totalInstalledKw: built.totalInstalledKw,
  };
}

function buildTreeFromRows(rows: ParsedExcelRow[], warnings: string[]) {
  const uidBase = Date.now().toString(36);

  // Tủ tổng MSB: mỗi mã MSB khác nhau (MSB-1, MSB-2…) là một thanh cái riêng → một nhóm riêng.
  // Khóa nhóm bỏ số 0 đứng đầu để "MSB-01" ≡ "MSB-1" ≡ "MSB01"; "MSB" trơn = MSB đầu tiên.
  const msbKey = (norm: string) => norm.replace(/(\D)0+(\d)/g, '$1$2');
  const isRootCode = (norm: string) => norm.startsWith('msb');
  const msbGroups: ExcelMsbGroup[] = [];
  const msbGroupByKey = new Map<string, ExcelMsbGroup>();
  const ensureMsbGroup = (rawCode: string, name?: string): ExcelMsbGroup => {
    const norm = normalizeStr(rawCode);
    if (norm === 'msb' && msbGroups.length > 0) return msbGroups[0];
    const key = msbKey(norm || 'msb1');
    let g = msbGroupByKey.get(key);
    if (!g) {
      g = { code: norm === 'msb' || !norm ? 'MSB-01' : rawCode.trim(), children: [] };
      msbGroupByKey.set(key, g);
      msbGroups.push(g);
    }
    if (name && !g.name) g.name = name;
    return g;
  };
  // Khai báo trước các dòng Loại = MSB để giữ đúng thứ tự, tên tủ & trạm biến áp cấp nguồn
  rows.forEach((r) => {
    if (r.kind !== 'MSB') return;
    const g = ensureMsbGroup(r.code, r.name);
    const tba = r.parentCodeRaw.trim();
    if (!tba) return;
    if (isRootCode(normalizeStr(tba))) {
      warnings.push(`Dòng ${r.rowIndex} (${r.code}): "Tủ cấp nguồn" của MSB phải là mã trạm biến áp (vd TBA-01), không phải "${tba}" — coi như trạm riêng.`);
      return;
    }
    if (g.substationCode && normalizeStr(g.substationCode) !== normalizeStr(tba)) {
      warnings.push(`Dòng ${r.rowIndex} (${r.code}): MSB đã khai báo trạm ${g.substationCode}, bỏ qua ${tba}.`);
      return;
    }
    g.substationCode = tba;
  });
  /** MSB đang xét theo thứ tự dòng (dòng khai báo MSB hoặc lần ghi "Tủ cấp nguồn" = MSB gần nhất) */
  let currentMsb: ExcelMsbGroup | null = null;
  const contextMsb = () => currentMsb ?? msbGroups[0] ?? ensureMsbGroup('MSB-01');
  const msbOfTopLevel = new Map<DistributionNode, ExcelMsbGroup>();
  const pushTopLevel = (node: DistributionNode, group: ExcelMsbGroup) => {
    topLevel.push(node);
    msbOfTopLevel.set(node, group);
  };

  const cableOf = (row: ParsedExcelRow) => ({
    ...DEFAULT_CABLE,
    material: row.material,
    insulation: row.insulation,
    method: row.method,
    lengthM: row.lengthM,
    ambientTempC: row.ambientTempC,
    groupingCircuits: row.groupingCircuits,
  });

  // Bước 1: tạo mọi tủ MDB/DB trước để dòng phụ tải có thể tham chiếu tủ khai báo ở dưới
  type PanelKind = 'MDB' | 'DB';
  const panelsByCode = new Map<string, { node: DistributionNode; kind: PanelKind }>();
  const nodeOfRow = new Map<ParsedExcelRow, DistributionNode>();
  rows.forEach((row, idx) => {
    if (row.kind !== 'MDB' && row.kind !== 'DB') return;
    const key = normalizeStr(row.code);
    if (panelsByCode.has(key)) {
      warnings.push(`Dòng ${row.rowIndex}: mã tủ "${row.code}" bị trùng, các lộ sẽ gắn vào tủ khai báo đầu tiên.`);
    }
    const node: DistributionNode = {
      id: `excel-${row.kind.toLowerCase()}-${uidBase}-${idx}`,
      code: row.code,
      name: row.name,
      kind: row.kind,
      // Giữ thông số tải của dòng tủ: dùng khi tủ không có phụ tải con (tủ gộp tải, xem isLumpedPanel);
      // tủ có tải con sẽ được trả về 3P / P = 0 sau khi dựng cây
      phase: row.phase,
      ratedPowerKw: row.ratedPowerKw,
      efficiency: row.efficiency,
      category: row.category,
      demandFactor: row.demandFactor,
      safetyFactor: row.safetyFactor,
      cosPhi: row.cosPhi,
      cable: cableOf(row),
      breaker: { ...DEFAULT_BREAKER, type: 'MCCB', curve: 'TM' },
      children: [],
      ...(row.priorityLoad ? { priorityLoad: true } : {}),
      ...(row.modeRole ? { modeRole: row.modeRole } : {}),
    };
    nodeOfRow.set(row, node);
    if (!panelsByCode.has(key)) panelsByCode.set(key, { node, kind: row.kind });
  });

  const topLevel: DistributionNode[] = [];
  const parentOf = new Map<DistributionNode, DistributionNode | null>();
  const kindOfNode = new Map<DistributionNode, ExcelRowKind>();
  panelsByCode.forEach((p) => kindOfNode.set(p.node, p.kind));

  /** true nếu `candidate` là chính `child` hoặc nằm bên dưới `child` (tránh vòng lặp) */
  const isSelfOrDescendant = (candidate: DistributionNode, child: DistributionNode) => {
    let cur: DistributionNode | null | undefined = candidate;
    while (cur) {
      if (cur === child) return true;
      cur = parentOf.get(cur);
    }
    return false;
  };

  const recentPanels: { node: DistributionNode; kind: PanelKind }[] = [];
  let loadCount = 0;
  let totalInstalledKw = 0;

  const attach = (row: ParsedExcelRow, child: DistributionNode) => {
    const childKind = row.kind as 'MDB' | 'DB' | 'LOAD';
    const normParent = normalizeStr(row.parentCodeRaw);
    let parent: DistributionNode | null = null;
    let msbGroup: ExcelMsbGroup | null = null;

    if (normParent) {
      row.parentSource = 'explicit';
      if (isRootCode(normParent)) {
        msbGroup = ensureMsbGroup(row.parentCodeRaw);
        currentMsb = msbGroup;
      } else {
        let target = panelsByCode.get(normParent);
        if (!target) {
          // Tủ cha chưa khai báo → tự tạo DB nối thẳng MSB
          const autoNode: DistributionNode = {
            id: `excel-autodb-${uidBase}-${row.rowIndex}`,
            code: row.parentCodeRaw,
            name: `Tủ phân phối ${row.parentCodeRaw}`,
            kind: 'DB',
            phase: '3P',
            ratedPowerKw: 0,
            efficiency: 1,
            demandFactor: 0.85,
            cosPhi: 0.85,
            cable: { ...DEFAULT_CABLE, lengthM: 35 },
            breaker: { ...DEFAULT_BREAKER, type: 'MCCB', curve: 'TM' },
            children: [],
          };
          target = { node: autoNode, kind: 'DB' };
          panelsByCode.set(normParent, target);
          kindOfNode.set(autoNode, 'DB');
          parentOf.set(autoNode, null);
          const autoMsb = contextMsb();
          pushTopLevel(autoNode, autoMsb);
          warnings.push(
            `Tự động khởi tạo tủ phân phối "${row.parentCodeRaw}" (nối thẳng ${autoMsb.code}) vì không có dòng khai báo tủ này.`
          );
        }
        if (isSelfOrDescendant(target.node, child)) {
          warnings.push(
            `Dòng ${row.rowIndex} (${row.code}): tủ cấp nguồn "${row.parentCodeRaw}" tạo vòng lặp, đã nối thẳng vào MSB.`
          );
        } else {
          parent = target.node;
          if (!ALLOWED_CHILD_KINDS[target.kind].includes(childKind)) {
            warnings.push(
              `Dòng ${row.rowIndex} (${row.code}): ${childKind} nằm dưới ${target.kind} "${target.node.code}" không đúng cấp MSB → MDB/DB → DB/Phụ tải → Phụ tải.`
            );
          }
        }
      }
    } else {
      // Không ghi tủ cấp nguồn → tủ gần nhất phía trên được phép chứa loại nút này
      for (let i = recentPanels.length - 1; i >= 0; i--) {
        const cand = recentPanels[i];
        if (
          INFERRED_CHILD_KINDS[cand.kind].includes(childKind) &&
          !isSelfOrDescendant(cand.node, child)
        ) {
          parent = cand.node;
          break;
        }
      }
      row.parentSource = parent ? 'inferred' : 'default';
    }

    parentOf.set(child, parent);
    if (parent) {
      parent.children.push(child);
      row.parentCode = parent.code;
    } else {
      const group = msbGroup ?? contextMsb();
      pushTopLevel(child, group);
      row.parentCode = group.code;
    }
  };

  rows.forEach((row, idx) => {
    if (row.kind === 'MSB') {
      currentMsb = ensureMsbGroup(row.code, row.name);
      // Sang khu vực MSB mới: dòng để trống "Tủ cấp nguồn" không được suy ra tủ của MSB trước
      recentPanels.length = 0;
      row.parentCode = '';
      row.parentSource = 'default';
      return;
    }
    if (row.kind === 'MDB' || row.kind === 'DB') {
      const node = nodeOfRow.get(row)!;
      attach(row, node);
      recentPanels.push({ node, kind: row.kind });
      return;
    }

    loadCount++;
    totalInstalledKw += row.ratedPowerKw;
    const loadNode: DistributionNode = {
      id: `excel-load-${uidBase}-${idx}`,
      code: row.code,
      name: row.name,
      kind: 'LOAD',
      category: row.category,
      phase: row.phase,
      ratedPowerKw: row.ratedPowerKw,
      efficiency: row.efficiency,
      demandFactor: row.demandFactor,
      safetyFactor: row.safetyFactor,
      cosPhi: row.cosPhi,
      cable: cableOf(row),
      breaker: {
        ...DEFAULT_BREAKER,
        poles: row.phase === '3P' ? '3P' : '2P',
      },
      children: [],
      ...(row.priorityLoad ? { priorityLoad: true } : {}),
      ...(row.modeRole ? { modeRole: row.modeRole } : {}),
      ...(row.starter ? { starter: row.starter } : {}),
    };
    attach(row, loadNode);
  });

  // Tủ không có phụ tải con: P đặt > 0 → tủ gộp tải (tính theo P đặt của chính tủ); P đặt = 0 → tủ trống.
  // Tủ có phụ tải con: P đặt của dòng tủ bỏ qua (công suất cộng từ tải con).
  const lumpedRows = new Set<ParsedExcelRow>();
  const emptyPanels: string[] = [];
  const ignoredPanelKw: string[] = [];
  nodeOfRow.forEach((node, row) => {
    if (row.kind === 'LOAD') return;
    if (node.children.length === 0) {
      if (row.ratedPowerKw > 0) {
        lumpedRows.add(row);
        totalInstalledKw += row.ratedPowerKw;
        // Để trống hệ số → Ksd mặc định như phụ tải (0.8)
        if (!row.demandFactorGiven) node.demandFactor = row.demandFactor = 0.8;
      } else {
        emptyPanels.push(row.code);
      }
      return;
    }
    if (row.ratedPowerKw > 0) ignoredPanelKw.push(`${row.code} (${row.ratedPowerKw} kW)`);
    node.ratedPowerKw = 0;
    node.phase = '3P';
    node.efficiency = 1;
    delete node.category;
  });
  if (lumpedRows.size > 0) {
    const list = [...lumpedRows];
    warnings.push(
      `${list.length} tủ chưa có phụ tải con, tính theo P đặt của chính tủ: ${list
        .slice(0, 6)
        .map((r) => `${r.code}=${r.ratedPowerKw}kW`)
        .join(', ')}${list.length > 6 ? '…' : ''}.`
    );
  }
  if (emptyPanels.length > 0) {
    warnings.push(
      `${emptyPanels.length} tủ trống (không có phụ tải con, P đặt = 0): ${emptyPanels.slice(0, 6).join(', ')}${
        emptyPanels.length > 6 ? '…' : ''
      } — kiểm tra lại "Tủ cấp nguồn" hoặc nhập P đặt cho tủ.`
    );
  }
  if (ignoredPanelKw.length > 0) {
    warnings.push(
      `P đặt ghi ở dòng tủ có phụ tải con không được dùng (công suất cộng từ tải con): ${ignoredPanelKw
        .slice(0, 6)
        .join(', ')}${ignoredPanelKw.length > 6 ? '…' : ''}.`
    );
  }

  // Tủ để trống Kdt (hoặc tủ tự tạo) → Kdt gợi ý 0.8–1.0 theo loại tải bên dưới
  // (Ksd đã nhập ở từng phụ tải nên không hạ Kdt tủ thêm nữa)
  nodeOfRow.forEach((node, row) => {
    if (row.kind === 'LOAD' || row.demandFactorGiven || lumpedRows.has(row)) return;
    node.demandFactor = suggestPanelKdt(node).value;
    row.demandFactor = node.demandFactor;
  });
  panelsByCode.forEach((p) => {
    if (p.node.id.startsWith('excel-autodb-')) p.node.demandFactor = suggestPanelKdt(p.node).value;
  });
  const lowKdt = rows.filter(
    (r) =>
      (r.kind === 'MDB' || r.kind === 'DB') &&
      !lumpedRows.has(r) &&
      r.demandFactorGiven &&
      r.demandFactor < PANEL_KDT_MIN
  );
  if (lowKdt.length > 0) {
    warnings.push(
      `${lowKdt.length} tủ có Kdt < ${PANEL_KDT_MIN} (${lowKdt
        .slice(0, 5)
        .map((r) => `${r.code}=${Number(r.demandFactor.toFixed(2))}`)
        .join(', ')}${lowKdt.length > 5 ? '…' : ''}). Ksd đã tính ở từng phụ tải nên Kdt tủ thường 0.8–1.0; không lấy trung bình Ksd làm Kdt.`
    );
  }

  let mdbCount = 0;
  let dbCount = 0;
  panelsByCode.forEach((p) => (p.kind === 'MDB' ? mdbCount++ : dbCount++));

  topLevel.forEach((node) => (msbOfTopLevel.get(node) ?? contextMsb()).children.push(node));
  if (msbGroups.length === 0) ensureMsbGroup('MSB-01');

  return {
    topLevel,
    msbGroups,
    mdbCount,
    dbCount,
    loadCount,
    totalInstalledKw: Number(totalInstalledKw.toFixed(2)),
  };
}

function formatViDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return isoDate;
}

async function getPngDimensions(
  dataUrl: string
): Promise<{ base64: string; width: number; height: number } | null> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return null;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Invalid logo image'));
      image.src = dataUrl;
    });
    const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
    return {
      base64,
      width: Math.max(1, img.naturalWidth || img.width),
      height: Math.max(1, img.naturalHeight || img.height),
    };
  } catch {
    return null;
  }
}

function applyBoxBorder(
  ws: ExcelJS.Worksheet,
  r1: number,
  c1: number,
  r2: number,
  c2: number,
  border: Partial<ExcelJS.Borders>
) {
  for (let r = r1; r <= r2; r++) {
    for (let c = c1; c <= c2; c++) {
      ws.getCell(r, c).border = border;
    }
  }
}

async function addHeaderBannerBlock(
  wb: ExcelJS.Workbook,
  ws: ExcelJS.Worksheet,
  project: Project,
  logoEndCol: number,
  lastCol: number,
  logoBoxPixelWidth: number
): Promise<void> {
  const brandLabel =
    BREAKER_BRAND_LABELS[project.settings.breakerBrand || 'SCHNEIDER'];
  const firmText = (
    project.designFirm || DEFAULT_TPL_FIRM_NAME
  ).toUpperCase();
  const projectLine = `Dự án: ${project.name}${
    project.clientName ? `   —   Chủ đầu tư: ${project.clientName}` : ''
  }`;
  const metaLine = `Ngày xuất: ${formatViDate(
    project.updatedAt
  )}   |   Kỹ sư thiết kế: ${project.engineer || 'Chưa cập nhật'}   |   Địa điểm: ${
    project.location || 'Chưa cập nhật'
  }   |   Hãng CB: ${brandLabel}`;

  ws.getRow(1).height = 26;
  ws.getRow(2).height = 22;
  ws.getRow(3).height = 22;

  // Left box: Logo
  ws.mergeCells(1, 1, 3, logoEndCol);
  applyBoxBorder(ws, 1, 1, 3, logoEndCol, THIN_BORDER);
  const logoCell = ws.getCell(1, 1);
  logoCell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFFFFFFF' },
  };
  logoCell.alignment = { vertical: 'middle', horizontal: 'center' };

  const effectiveLogo =
    project.logoDataUrl !== undefined
      ? project.logoDataUrl
      : getDefaultTplLogoDataUrl();
  const logoInfo = effectiveLogo
    ? await getPngDimensions(effectiveLogo)
    : null;
  if (logoInfo) {
    const imgId = wb.addImage({
      base64: logoInfo.base64,
      extension: 'png',
    });
    const maxW = Math.max(120, logoBoxPixelWidth - 24);
    const maxH = 76;
    const scale = Math.min(maxW / logoInfo.width, maxH / logoInfo.height);
    const drawW = Math.round(logoInfo.width * scale);
    const drawH = Math.round(logoInfo.height * scale);
    ws.addImage(imgId, {
      tl: { col: 0.12, row: 0.15 },
      ext: { width: drawW, height: drawH },
    });
  } else {
    logoCell.value = 'TPLCONS · LOWVOLTAGECAL';
    logoCell.font = {
      name: 'Calibri',
      size: 13,
      bold: true,
      color: { argb: 'FFB91C1C' },
    };
  }

  // Right 3 rows
  const rightStart = logoEndCol + 1;
  ws.mergeCells(1, rightStart, 1, lastCol);
  ws.mergeCells(2, rightStart, 2, lastCol);
  ws.mergeCells(3, rightStart, 3, lastCol);

  applyBoxBorder(ws, 1, rightStart, 1, lastCol, THIN_BORDER);
  applyBoxBorder(ws, 2, rightStart, 2, lastCol, THIN_BORDER);
  applyBoxBorder(ws, 3, rightStart, 3, lastCol, THIN_BORDER);

  const r1Cell = ws.getCell(1, rightStart);
  r1Cell.value = firmText;
  r1Cell.font = {
    name: 'Calibri',
    size: 13,
    bold: true,
    color: { argb: 'FFDC2626' },
  };
  r1Cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };
  r1Cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

  const r2Cell = ws.getCell(2, rightStart);
  r2Cell.value = projectLine;
  r2Cell.font = {
    name: 'Calibri',
    size: 11,
    bold: true,
    color: { argb: 'FF0F172A' },
  };
  r2Cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };
  r2Cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

  const r3Cell = ws.getCell(3, rightStart);
  r3Cell.value = metaLine;
  r3Cell.font = {
    name: 'Calibri',
    size: 10,
    color: { argb: 'FF475569' },
  };
  r3Cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };
  r3Cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
}

/**
 * Xuất kết quả tính toán ra file Excel (.xlsx) được định dạng hoàn chỉnh (khung tiêu đề logo công ty, thông tin dự án, viền bảng, màu trạng thái)
 */
export async function exportProjectToXlsx(
  project: Project,
  calc: SystemCalculationResult
): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = project.engineer || 'LowVoltageCal';
  wb.created = new Date();

  const substations = ensureProjectSubstations(project);
  const brandLabel =
    BREAKER_BRAND_LABELS[project.settings.breakerBrand || 'SCHNEIDER'];

  // ==================== SHEET 1: THÔNG TIN DỰ ÁN, MBA & TỦ BÙ ====================
  const ws1 = wb.addWorksheet('Thong_tin_MBA_va_Tu_bu');
  ws1.columns = [
    { width: 38 },
    { width: 16 },
    { width: 15 },
    { width: 13 },
    { width: 14 },
    { width: 15 },
    { width: 16 },
    { width: 18 },
    { width: 16 },
    { width: 24 },
  ];

  // Rows 1-3: TPLCONS-style Logo + Red Company Name Header Block
  await addHeaderBannerBlock(wb, ws1, project, 2, 10, 350);

  ws1.getRow(4).height = 8;

  ws1.mergeCells('A5:J5');
  const s1Title = ws1.getCell('A5');
  s1Title.value = 'HỒ SƠ TÍNH TOÁN PHẦN ĐIỆN HẠ THẾ 22kV/0.4kV';
  s1Title.font = { name: 'Calibri', size: 12, bold: true, color: { argb: 'FFFFFFFF' } };
  s1Title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFB91C1C' } };
  s1Title.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws1.getRow(5).height = 26;

  const infoPairs: [string, string, string, string][] = [
    ['Tên công trình:', project.name, 'Địa điểm:', project.location || 'Chưa cập nhật'],
    [
      'Chủ đầu tư:',
      project.clientName || 'Chưa cập nhật',
      'Kỹ sư thiết kế:',
      project.engineer || 'Chưa cập nhật',
    ],
    [
      'Đơn vị thiết kế:',
      project.designFirm || DEFAULT_TPL_FIRM_NAME,
      'Ngày xuất hồ sơ:',
      formatViDate(project.updatedAt),
    ],
    [
      'Tiêu chuẩn áp dụng:',
      project.settings.standardLabel,
      'Cấu hình hệ thống:',
      `${calc.totals.substationCount} Trạm BA · ${calc.totals.msbCount} Tủ MSB · ${brandLabel}`,
    ],
  ];

  infoPairs.forEach((pair, idx) => {
    const rowNum = 6 + idx;
    const r = ws1.getRow(rowNum);
    r.height = 22;
    ws1.mergeCells(rowNum, 2, rowNum, 5);
    ws1.mergeCells(rowNum, 7, rowNum, 10);

    const lbl1 = r.getCell(1);
    const val1 = r.getCell(2);
    const lbl2 = r.getCell(6);
    const val2 = r.getCell(7);

    lbl1.value = pair[0];
    val1.value = pair[1];
    lbl2.value = pair[2];
    val2.value = pair[3];

    [lbl1, lbl2].forEach((c) => {
      c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF334155' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
      c.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      c.border = THIN_BORDER;
    });
    for (let col = 2; col <= 5; col++) {
      const c = r.getCell(col);
      c.font = { name: 'Calibri', size: 10.5, bold: idx === 0, color: { argb: 'FF0F172A' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };
      c.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      c.border = THIN_BORDER;
    }
    for (let col = 7; col <= 10; col++) {
      const c = r.getCell(col);
      c.font = { name: 'Calibri', size: 10.5, bold: idx === 1, color: { argb: 'FF0F172A' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };
      c.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      c.border = THIN_BORDER;
    }
  });

  ws1.getRow(10).height = 8;

  // Section 1 Title
  ws1.mergeCells('A11:J11');
  const sec1 = ws1.getCell('A11');
  sec1.value = '1. KẾT QUẢ TÍNH CHỌN MÁY BIẾN ÁP 22/0.4kV & TỦ BÙ CÔNG SUẤT PHẢN KHÁNG';
  sec1.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFB91C1C' } };
  ws1.getRow(11).height = 24;

  const s1Headers = [
    'Thiết bị / Hạng mục',
    'Loại',
    'Công suất',
    'uk (%)',
    'In / Ib (A)',
    'P tt (kW)',
    'S trước bù (kVA)',
    'S sau bù (kVA)',
    'cos φ (trước → sau)',
    'Mang tải / Đánh giá',
  ];
  const s1HeadRow = ws1.getRow(12);
  s1HeadRow.height = 28;
  s1Headers.forEach((h, i) => {
    const c = s1HeadRow.getCell(i + 1);
    c.value = h;
    c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF334155' } };
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    c.border = HEADER_BORDER;
  });

  let nextRow = 13;
  for (const subCalc of calc.substations) {
    const subCfg =
      substations.find((s) => s.id === subCalc.substationId) ?? substations[0];
    const tr = subCalc.transformer;
    const trRowVals = [
      `[${subCalc.substationCode}] ${subCfg.transformer.name}`,
      subCfg.transformer.type === 'OIL' ? 'MBA Dầu' : 'MBA Khô',
      `${subCfg.transformer.kva} kVA`,
      subCfg.transformer.ukPercent,
      tr.ratedCurrentA,
      tr.loadAfterKw,
      tr.loadBeforeKva,
      tr.loadAfterKva,
      `${tr.cosPhiBefore} → ${tr.cosPhiAfter}`,
      `${tr.loadingPercentAfter}% (Ik3=${tr.ik3SecondaryKa}kA)`,
    ];
    const trDataRow = ws1.getRow(nextRow++);
    trDataRow.height = 24;
    trRowVals.forEach((v, i) => {
      const c = trDataRow.getCell(i + 1);
      c.value = v;
      c.font = { name: 'Calibri', size: 10.5, bold: i === 0 || i === 9, color: { argb: 'FF0F172A' } };
      c.border = THIN_BORDER;
      c.alignment = {
        vertical: 'middle',
        horizontal: i >= 3 && i <= 7 ? 'right' : i === 0 ? 'left' : 'center',
      };
    });

    // Tải theo kịch bản vận hành (như bảng Nguồn điện trong PDF): MBA Bình thường / Cháy, MPĐ Mất lưới / Mất lưới khi cháy
    const modeRows = transformerModeRows(
      tr,
      subCfg.transformer.kva,
      subCalc.msbs.map((m) => m.generator)
    );
    for (const mr of modeRows) {
      const vals: (string | number)[] = [
        `   ↳ ${mr.label}`,
        mr.source || 'MBA',
        mr.source ? mr.source.replace(/^MPĐ /, '') : `${subCfg.transformer.kva} kVA`,
        '',
        '',
        Number(mr.pKw.toFixed(1)),
        '',
        Number(mr.sKva.toFixed(1)),
        mr.cosPhi !== null ? Number(mr.cosPhi.toFixed(2)) : '—',
        `${mr.loadingPercent !== null ? `${mr.loadingPercent.toFixed(1)}%` : '—'} · ${mr.note}`,
      ];
      const modeRow = ws1.getRow(nextRow++);
      modeRow.height = 18;
      vals.forEach((v, i) => {
        const c = modeRow.getCell(i + 1);
        c.value = v;
        c.font = {
          name: 'Calibri',
          size: 10,
          italic: i === 0,
          bold: i === 9 && mr.governing,
          color: { argb: i === 9 && mr.governing ? 'FFB91C1C' : 'FF334155' },
        };
        c.border = THIN_BORDER;
        c.alignment = {
          vertical: 'middle',
          horizontal: i === 5 || i === 7 ? 'right' : i === 0 || i === 9 ? 'left' : 'center',
        };
      });
    }

    for (const msbCalc of subCalc.msbs) {
      const busbar = msbCalc.busbar;
      const busRowVals = [
        `[${subCalc.substationCode} · ${msbCalc.msbCode}] Thanh cái tổng Busbar (${busbar.material} ${busbar.barSizeMm})`,
        `Busbar ${busbar.poles}`,
        `In=${busbar.ratedCurrentA} A`,
        `Icw=${busbar.icwKa}kA`,
        `Ib=${busbar.loadCurrentA} A`,
        msbCalc.feederResult.activePowerKw,
        '—',
        msbCalc.feederResult.apparentPowerKva,
        `Mang tải ${busbar.loadingPercent}%`,
        busbar.status === 'PASS' ? 'Đạt (IEC 61439)' : busbar.status === 'WARNING' ? 'Mang tải cao' : 'Không đạt',
      ];
      const busDataRow = ws1.getRow(nextRow++);
      busDataRow.height = 24;
      busRowVals.forEach((v, i) => {
        const c = busDataRow.getCell(i + 1);
        c.value = v;
        c.font = {
          name: 'Calibri',
          size: 10.5,
          bold: i === 4 || i === 9,
          color: {
            argb:
              i === 4
                ? 'FFB91C1C'
                : i === 9
                  ? busbar.status === 'PASS'
                    ? 'FF15803D'
                    : busbar.status === 'WARNING'
                      ? 'FFB45309'
                      : 'FFB91C1C'
                  : 'FF0F172A',
          },
        };
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
        c.border = THIN_BORDER;
        c.alignment = {
          vertical: 'middle',
          horizontal: i === 5 || i === 7 ? 'right' : i === 0 ? 'left' : 'center',
        };
      });

      const cap = msbCalc.capacitor;
      if (!cap.enabled) continue;
      const capRowVals = [
        `[${subCalc.substationCode} · ${msbCalc.msbCode}] Tủ bù (${cap.recommendedSteps} × ${cap.stepSizeKvar} kVAr)`,
        'Tủ bù PFC',
        `${cap.installedKvar} kVAr`,
        '—',
        cap.ratedCurrentA,
        '—',
        '—',
        `MCCB ${cap.breakerInA}A`,
        `${cap.cosPhiBefore} → ${cap.cosPhiAfter}`,
        cap.evnCompliant ? 'Đạt chuẩn EVN (≥0.90)' : 'Chưa đạt (<0.90)',
      ];
      const capDataRow = ws1.getRow(nextRow++);
      capDataRow.height = 24;
      capRowVals.forEach((v, i) => {
        const c = capDataRow.getCell(i + 1);
        c.value = v;
        c.font = {
          name: 'Calibri',
          size: 10.5,
          bold: i === 9,
          color: {
            argb:
              i === 9
                ? cap.evnCompliant
                  ? 'FF15803D'
                  : 'FFB91C1C'
                : 'FF0F172A',
          },
        };
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
        c.border = THIN_BORDER;
        c.alignment = {
          vertical: 'middle',
          horizontal: i === 4 ? 'right' : i === 0 ? 'left' : 'center',
        };
      });
    }
  }

  if (calc.totals.substationCount > 1) {
    const sumRowVals = [
      `Tổng toàn hệ thống (${calc.totals.substationCount} Trạm BA · ${calc.totals.msbCount} Tủ MSB)`,
      'Tổng cộng',
      `${calc.totals.totalTransformerKva} kVA`,
      '—',
      '—',
      calc.totals.totalLoadBeforeKw,
      calc.totals.totalLoadBeforeKva,
      calc.totals.totalLoadAfterKva,
      `Tổng bù: ${calc.totals.totalCapacitorKvar} kVAr`,
      project.busCouplerEnabled ? 'Có liên lạc thanh cái N.O.' : 'Vận hành độc lập',
    ];
    const sumRow = ws1.getRow(nextRow++);
    sumRow.height = 24;
    sumRowVals.forEach((v, i) => {
      const c = sumRow.getCell(i + 1);
      c.value = v;
      c.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FFB91C1C' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF2F2' } };
      c.border = THIN_BORDER;
      c.alignment = {
        vertical: 'middle',
        horizontal: i >= 5 && i <= 7 ? 'right' : i === 0 ? 'left' : 'center',
      };
    });
  }

  // Section 2 on Sheet 1: Backup Generator, Sync Panel & ATS across all MSBs
  const enabledGenEntries = calc.substations.flatMap((subCalc) => {
    const subCfg =
      substations.find((s) => s.id === subCalc.substationId) ?? substations[0];
    return subCalc.msbs
      .filter((m) => m.generator.enabled)
      .map((msbCalc) => ({
        subCode: subCalc.substationCode,
        msbCode: msbCalc.msbCode,
        genCalc: msbCalc.generator,
        genCfg:
          subCfg.msbs.find((m) => m.id === msbCalc.msbId)?.generator ??
          project.generator,
      }));
  });

  if (enabledGenEntries.length > 0) {
    ws1.getRow(nextRow).height = 10;
    nextRow++;

    ws1.mergeCells(nextRow, 1, nextRow, 10);
    const sec2 = ws1.getCell(nextRow, 1);
    sec2.value = '2. KẾT QUẢ TÍNH CHỌN MÁY PHÁT ĐIỆN DỰ PHÒNG, TỦ HÒA ĐỒNG BỘ & ATS';
    sec2.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFB91C1C' } };
    ws1.getRow(nextRow).height = 24;
    nextRow++;

    const genHeaders = [
      'Thiết bị / Hạng mục',
      'Cấu hình / Chế độ',
      'Công suất',
      'In / Ib (A)',
      'P yêu cầu (kW)',
      'S yêu cầu (kVA)',
      'Mang tải / Đề xuất',
      'Ngắn mạch Ik3',
      'CB & Cáp đề xuất',
      'Đánh giá',
    ];
    const genHeadRow = ws1.getRow(nextRow);
    genHeadRow.height = 28;
    genHeaders.forEach((h, i) => {
      const c = genHeadRow.getCell(i + 1);
      c.value = h;
      c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF334155' } };
      c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      c.border = HEADER_BORDER;
    });
    nextRow++;

    const genRows: Array<{ vals: (string | number)[]; status?: string }> = [];
    for (const entry of enabledGenEntries) {
      const g = entry.genCalc;
      const prefix = `[${entry.subCode} · ${entry.msbCode}] `;
      genRows.push({
        vals: [
          `${prefix}${entry.genCfg.name}`,
          `${g.unitCount} × ${g.unitKva} kVA (${
            entry.genCfg.operationMode === 'PRIORITY_ONLY'
              ? 'Tải ưu tiên'
              : 'Toàn bộ tải'
          })`,
          `${g.totalGenKva} kVA`,
          g.totalRatedCurrentA,
          g.requiredKw,
          g.requiredKva,
          `${g.loadingPercent}% (≥${g.recommendedUnitKva}kVA/tổ)`,
          `${g.ik3TotalKa} kA`,
          `${g.unitBreakerLabel} · ${g.unitCableLabel}`,
          g.status === 'PASS' ? 'Đạt' : g.status === 'WARNING' ? 'Cảnh báo' : 'Không đạt',
        ],
        status: g.status,
      });

      if (g.requiresSyncPanel) {
        genRows.push({
          vals: [
            `${prefix}Tủ hòa đồng bộ (${g.syncPanelCode})`,
            `Hòa song song ${g.unitCount} tổ MPĐ`,
            `${g.totalGenKva} kVA`,
            g.totalRatedCurrentA,
            g.requiredKw,
            g.requiredKva,
            'Thanh cái tổng tủ hòa',
            `${g.ik3TotalKa} kA`,
            `${g.syncBreakerLabel} · ${g.syncCableLabel}`,
            'Đồng bộ đa máy',
          ],
        });
      }

      genRows.push({
        vals: [
          `${prefix}Tủ chuyển nguồn tự động (${g.atsLabel})`,
          `Chuyển nguồn MBA ↔ ${g.requiresSyncPanel ? g.syncPanelCode : 'MPĐ'}`,
          `Khung ${g.atsRatingA} A`,
          g.atsRatingA,
          '—',
          '—',
          'Liên động cơ & điện',
          '—',
          `${g.atsLabel} (${g.unitBreakerModel})`,
          'Đạt',
        ],
        status: 'PASS',
      });
    }

    genRows.forEach((item, idx) => {
      const r = ws1.getRow(nextRow++);
      r.height = 24;
      item.vals.forEach((v, i) => {
        const c = r.getCell(i + 1);
        c.value = v;
        const isStatus = i === 9 && item.status;
        c.font = {
          name: 'Calibri',
          size: 10.5,
          bold: i === 0 || i === 9,
          color: {
            argb: isStatus
              ? item.status === 'PASS'
                ? 'FF15803D'
                : item.status === 'WARNING'
                  ? 'FFB45309'
                  : 'FFB91C1C'
              : 'FF0F172A',
          },
        };
        c.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: idx % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF' },
        };
        c.border = THIN_BORDER;
        c.alignment = {
          vertical: 'middle',
          horizontal:
            i === 3 || i === 4 || i === 5
              ? 'right'
              : i === 0 || i === 8
                ? 'left'
                : 'center',
        };
      });
    });
  }

  // Section 3 on Sheet 1: UPS Backup Systems
  const upsNodes = calc.orderedNodes.filter((n) => n.ups?.enabled);
  if (upsNodes.length > 0) {
    ws1.getRow(nextRow).height = 10;
    nextRow++;

    ws1.mergeCells(nextRow, 1, nextRow, 10);
    const sec3 = ws1.getCell(nextRow, 1);
    sec3.value = '3. KẾT QUẢ TÍNH CHỌN TỦ ĐIỆN CÓ UPS DỰ PHÒNG & ẮC QUY (IEC 62040)';
    sec3.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFB91C1C' } };
    ws1.getRow(nextRow).height = 24;
    nextRow++;

    const upsHeaders = [
      'Tủ điện trang bị UPS',
      'Cấu hình dự phòng',
      'Công suất UPS',
      'Iin gồm nạp (A)',
      'P tải (kW)',
      'S tải (kVA)',
      'S_UPS min (kVA)',
      'Mang tải (%)',
      'Tổ ắc quy DC',
      'Đánh giá',
    ];
    const upsHeadRow = ws1.getRow(nextRow);
    upsHeadRow.height = 28;
    upsHeaders.forEach((h, i) => {
      const c = upsHeadRow.getCell(i + 1);
      c.value = h;
      c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF334155' } };
      c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      c.border = HEADER_BORDER;
    });
    nextRow++;

    upsNodes.forEach((n, idx) => {
      const u = n.ups!;
      const r = ws1.getRow(nextRow++);
      r.height = 24;
      const vals = [
        `[${n.substationCode} · ${n.msbCode}] ${n.code} — ${n.name}`,
        u.redundancy === 'N_PLUS_1'
          ? `N+1 (${u.activeUnits}+1 bộ)`
          : `N (${u.activeUnits} bộ)`,
        `${u.totalUnits} × ${u.unitKva} = ${u.installedTotalKva} kVA`,
        u.inputCurrentWithChargeA,
        u.loadKw,
        u.loadKva,
        u.minRequiredKva,
        `${u.loadingPercent}%`,
        `${u.autonomyMinutes}p · ${u.batteryEnergyKwh}kWh (${u.dcBusVoltageV}V/${u.batteryBankAh}Ah)`,
        u.status === 'PASS' ? 'Đạt' : u.status === 'WARNING' ? 'Cảnh báo' : 'Không đạt',
      ];
      vals.forEach((v, i) => {
        const c = r.getCell(i + 1);
        c.value = v;
        const isStatus = i === 9;
        c.font = {
          name: 'Calibri',
          size: 10.5,
          bold: i === 0 || isStatus || i === 3,
          color: {
            argb: isStatus
              ? u.status === 'PASS'
                ? 'FF15803D'
                : u.status === 'WARNING'
                  ? 'FFB45309'
                  : 'FFB91C1C'
              : 'FF0F172A',
          },
        };
        c.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: idx % 2 === 1 ? 'FFF8FAFC' : 'FFEFF6FF' },
        };
        c.border = THIN_BORDER;
        c.alignment = {
          vertical: 'middle',
          horizontal:
            i >= 3 && i <= 6 ? 'right' : i === 0 || i === 8 ? 'left' : 'center',
        };
      });
    });
  }

  // ==================== SHEET 2: BẢNG PHỤ TẢI, CÁP, CB, SỤT ÁP & NGẮN MẠCH ====================
  const ws2 = wb.addWorksheet('Bang_phu_tai_Cap_CB', {
    views: [{ state: 'frozen', ySplit: 6 }],
    // Group theo cấp tủ: nút +/− nằm ở dòng tủ (phía trên các lộ con)
    properties: { outlineProperties: { summaryBelow: false, summaryRight: false } },
  });

  ws2.columns = [
    { width: 17 }, // 0: Trạm / MSB
    { width: 14 }, // Tủ cấp nguồn (tủ cha)
    { width: 12 }, // 1: Mã lộ
    { width: 34 }, // 2: Tên
    { width: 12 }, // 3: Cấp
    { width: 12 }, // 4: P đặt
    { width: 11 }, // 5: Ksd / Kdt
    { width: 9 }, // Hiệu suất η
    { width: 12 }, // 6: P tt
    { width: 12 }, // 6: Q tt
    { width: 12 }, // 7: S tt
    { width: 10 }, // 8: cos phi
    { width: 10 }, // 9: Kat
    { width: 11 }, // 10: Ib
    { width: 28 }, // 11: Cáp chọn
    { width: 11 }, // 12: Iz
    { width: 26 }, // 13: Ống HDPE / Thang cáp
    { width: 24 }, // 14: CB chọn
    { width: 15 }, // 15: Hãng CB
    { width: 24 }, // 16: Model
    { width: 24 }, // 17: Chọn lọc
    { width: 12 }, // 18: dU đoạn
    { width: 12 }, // 19: dU tổng
    { width: 12 }, // 20: Ik3
    { width: 12 }, // 21: Ik1 min
    { width: 11 }, // 22: Lmax
    { width: 12 }, // 23: Smin
    { width: 34 }, // 24: SPD
    { width: 14 }, // 25: Trạng thái
  ];

  await addHeaderBannerBlock(wb, ws2, project, 3, 29, 400);

  ws2.mergeCells('A4:AC4');
  const s2Note = ws2.getCell('A4');
  s2Note.value =
    'Số màu xanh là số nhập, sửa được: P tt, Q tt, S tt, cos φ, Ib tự tính lại (xem sheet Cong_thuc_tinh). Cáp, CB, sụt áp, ngắn mạch và sheet Thong_tin_MBA_va_Tu_bu không tính lại trong Excel: sửa trong phần mềm rồi xuất lại.';
  s2Note.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF334155' } };
  s2Note.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws2.getRow(4).height = 18;

  ws2.mergeCells('A5:AC5');
  const s2Title = ws2.getCell('A5');
  s2Title.value =
    calc.totals.substationCount > 1 || calc.totals.msbCount > 1
      ? `BẢNG TỔNG HỢP PHỤ TẢI, CHỌN CÁP, THIẾT BỊ ĐÓNG CẮT, SỤT ÁP & NGẮN MẠCH — ${calc.totals.substationCount} Trạm BA (${calc.totals.totalTransformerKva} kVA) · ${calc.totals.msbCount} Tủ MSB · Phụ tải sau bù ${calc.totals.totalLoadAfterKva} kVA`
      : `BẢNG TỔNG HỢP PHỤ TẢI, CHỌN CÁP, THIẾT BỊ ĐÓNG CẮT, SỤT ÁP & NGẮN MẠCH — MBA ${project.transformer.kva} kVA (Mang tải ${calc.transformer.loadingPercentAfter}%)${
          calc.generator.enabled
            ? ` · MPĐ ${calc.generator.unitCount}×${calc.generator.unitKva} kVA${
                calc.generator.requiresSyncPanel ? ` · Tủ hòa ${calc.generator.syncPanelCode}` : ''
              }`
            : ''
        }`;
  s2Title.font = { name: 'Calibri', size: 11.5, bold: true, color: { argb: 'FFFFFFFF' } };
  s2Title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFB91C1C' } };
  s2Title.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws2.getRow(5).height = 24;

  const s2Headers = [
    'Trạm / MSB',
    'Tủ cấp nguồn',
    'Mã lộ',
    'Tên tủ / Phụ tải',
    'Cấp',
    'P đặt (kW)',
    'Ksd (tải) / Kdt (tủ)',
    'Hiệu suất η',
    'P tt (kW)',
    'Q tt (kVAr)',
    'S tt (kVA)',
    'cos φ',
    'Kat',
    'Ib (A)',
    'Cáp chọn',
    'Iz (A)',
    'Ống HDPE / Thang cáp',
    'CB đề xuất',
    'Hãng CB',
    'Model tham chiếu',
    'Chọn lọc CB',
    'ΔU đoạn (%)',
    'ΔU tổng (%)',
    'Ik3 (kA)',
    'Ik1 min (kA)',
    'Lmax (m)',
    'Smin (mm²)',
    'Chống sét lan truyền SPD',
    'Trạng thái',
  ];

  const s2HeadRow = ws2.getRow(6);
  s2HeadRow.height = 32;
  s2Headers.forEach((h, i) => {
    const c = s2HeadRow.getCell(i + 1);
    c.value = h;
    c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF334155' } };
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    c.border = HEADER_BORDER;
  });

  // In theo khối tủ: dòng tiêu đề tủ → các lộ ra trực tiếp (tủ con là 1 dòng như phụ tải) → khối tủ con.
  // Outline (group) Excel: mỗi khối gom các lộ của tủ dưới dòng tiêu đề tủ.
  const scheduleRows = orderScheduleRows(calc.orderedNodes);

  // Công thức các cột tải; điện áp và dung lượng bù nằm ở sheet Cong_thuc_tinh
  const capRows = calc.substations.flatMap((s) => s.msbs).filter((m) => m.capacitor.enabled);
  const nodeByKey = new Map<string, DistributionNode>();
  for (const sub of substations) {
    for (const m of sub.msbs) {
      const visit = (n: DistributionNode) => {
        nodeByKey.set(`${m.id}|${n.id}`, n);
        n.children.forEach(visit);
      };
      visit(m.rootMsb);
    }
  }
  const { rows: loadFormulas, usesModeColumns } = buildLoadFormulas(scheduleRows, {
    firstRow: 7,
    lineRef: 'U_day',
    phaseRef: 'U_pha',
    nodeOf: (row) => nodeByKey.get(`${row.msbId}|${row.nodeId}`),
    capacitorOf: (row) => {
      const i = capRows.findIndex((m) => m.msbId === row.msbId);
      return i < 0
        ? undefined
        : { kvar: capRows[i].capacitor.installedKvar, ref: `Cong_thuc_tinh!$B$${FORMULA_SHEET_CAP_ROW + i}` };
    },
  });
  if (usesModeColumns) {
    for (const m of OPERATING_MODES) {
      const label = m === 'NORMAL' ? 'Bình thường' : m === 'FIRE' ? 'Cháy' : 'Mất lưới';
      for (const [col, unit] of [[MODE_COLS[m].p, 'P'], [MODE_COLS[m].q, 'Q']]) {
        const c = ws2.getCell(`${col}6`);
        c.value = `${unit} – ${label}`;
        c.style = { ...s2HeadRow.getCell(1).style };
        const column = ws2.getColumn(col);
        column.width = 12;
        column.outlineLevel = 1;
        column.hidden = true;
      }
    }
  }

  scheduleRows.forEach(({ row, isBlockHeader, parentCode }, idx) => {
    const r = ws2.getRow(7 + idx);
    r.height = 22;
    const depth = isBlockHeader ? 0 : 1;
    if (depth > 0) r.outlineLevel = depth;
    const isPanel = isBlockHeader;
    const kindLabel = row.fedByGenerator
      ? `${NODE_KIND_LABEL[row.kind]} (MPĐ)`
      : NODE_KIND_LABEL[row.kind];
    const statusLabel =
      row.status === 'PASS' ? 'Đạt' : row.status === 'WARNING' ? 'Cảnh báo' : 'Không đạt';
    const racewayText =
      row.raceway.kind !== 'NONE'
        ? `${row.raceway.sizeLabel} (${row.raceway.fillPercent}%)`
        : row.raceway.sizeLabel;

    const vals = [
      `${row.substationCode} · ${row.msbCode}`,
      parentCode,
      row.code,
      row.ups?.enabled ? `${row.name} [${row.ups.label}]` : row.name,
      kindLabel,
      row.installedKw,
      row.kFactor ?? '',
      row.efficiency ?? '',
      row.activePowerKw,
      row.reactivePowerKvar,
      row.apparentPowerKva,
      row.cosPhi,
      row.safetyFactor,
      row.designCurrentA,
      row.isSpare ? '— (dự phòng)' : row.cableLabel,
      row.isSpare ? '' : row.correctedAmpacityA,
      racewayText,
      row.breakerLabel,
      row.breakerBrandLabel,
      row.equipmentSeries,
      row.selectivityLabel,
      row.segmentDropPercent,
      row.cumulativeDropPercent,
      row.ik3MaxKa,
      row.ik1MinKa,
      row.maxProtectedLengthM,
      row.minThermalSectionMm2,
      row.spd
        ? `${row.spd.label} · Dự phòng ${row.spd.backupLabel}${row.spd.required ? '' : ' (tùy chọn)'}`
        : '',
      statusLabel,
    ];

    vals.forEach((v, colIdx) => {
      const cell = r.getCell(colIdx + 1);
      // cIdx = chỉ số cột cũ (cột "Tủ cấp nguồn" chèn ở vị trí thứ 2 → -1, cột η → -2)
      const cIdx = colIdx === 0 ? 0 : colIdx === 1 ? -1 : colIdx === 7 ? -2 : colIdx < 7 ? colIdx - 1 : colIdx - 2;
      cell.value = v;
      cell.border = THIN_BORDER;

      const isStatusCol = cIdx === 26;
      // Tủ / phụ tải được cấp từ máy phát khi mất lưới → nền cam (tủ đậm hơn phụ tải)
      let fillArgb = row.fedByGenerator
        ? isPanel
          ? GEN_FED_PANEL_FILL
          : GEN_FED_LOAD_FILL
        : isPanel
          ? 'FFF1F5F9'
          : idx % 2 === 1
            ? 'FFF8FAFC'
            : 'FFFFFFFF';
      let textArgb = 'FF0F172A';

      if (isStatusCol) {
        if (row.status === 'PASS') {
          fillArgb = 'FFDCFCE7';
          textArgb = 'FF15803D';
        } else if (row.status === 'WARNING') {
          fillArgb = 'FFFEF3C7';
          textArgb = 'FFB45309';
        } else {
          fillArgb = 'FFFEE2E2';
          textArgb = 'FFB91C1C';
        }
      }

      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fillArgb } };
      cell.font = {
        name: 'Calibri',
        size: 10,
        bold: isPanel || isStatusCol || cIdx === 1 || cIdx === 11 || (cIdx === 5 && isPanel),
        color: { argb: textArgb },
      };

      const numericCols = [-2, 4, 5, 6, 7, 8, 9, 10, 11, 13, 19, 20, 21, 22, 23, 24];
      if (numericCols.includes(cIdx)) {
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
        if (cIdx === -2 || cIdx === 5 || cIdx === 9 || cIdx === 10 || cIdx === 19 || cIdx === 20 || cIdx === 21 || cIdx === 22) {
          cell.numFmt = '0.00';
        } else if (cIdx === 23 || cIdx === 13) {
          cell.numFmt = '0';
        } else {
          cell.numFmt = '#,##0.0';
        }
      } else if (cIdx === -1 || cIdx === 0 || cIdx === 1 || cIdx === 3 || cIdx === 16 || isStatusCol) {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      } else if (cIdx === 2) {
        // Tên tủ / phụ tải thụt lề theo cấp
        cell.alignment = { vertical: 'middle', horizontal: 'left', indent: Math.min(depth, 6) * 2 };
      } else {
        cell.alignment = { vertical: 'middle', horizontal: 'left' };
      }
    });

    const fx = loadFormulas[idx];
    if (fx) {
      const shown: Record<string, number | undefined> = {
        installed: row.installedKw,
        k: row.kFactor,
        p: row.activePowerKw,
        q: row.reactivePowerKvar,
        s: row.apparentPowerKva,
        cos: row.cosPhi,
        ib: row.designCurrentA,
      };
      for (const [key, value] of Object.entries(fx.inputs)) {
        const cell = r.getCell(LOAD_COL[key as keyof typeof LOAD_COL]);
        cell.value = value;
        cell.font = { ...cell.font, color: { argb: 'FF0000FF' } };
      }
      for (const [key, formula] of Object.entries(fx.formulas)) {
        r.getCell(LOAD_COL[key as keyof typeof LOAD_COL]).value = { formula, result: shown[key] };
      }
    }
    if (usesModeColumns) {
      for (const m of OPERATING_MODES) {
        for (const k of ['p', 'q'] as const) {
          const v = fx?.modes?.[m][k] ?? (k === 'p' ? row.activePowerKw : row.reactivePowerKvar);
          const cell = r.getCell(MODE_COLS[m][k]);
          cell.value = typeof v === 'number' ? v : { formula: v };
          cell.numFmt = '#,##0.0';
          cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF64748B' } };
        }
      }
    }
  });

  ws2.properties.outlineLevelRow = scheduleRows.some((x) => !x.isBlockHeader) ? 1 : 0;

  // Chú thích màu dưới bảng
  if (calc.orderedNodes.some((n) => n.fedByGenerator)) {
    const legendRowIdx = 7 + scheduleRows.length + 1;
    const swatchPanel = ws2.getCell(legendRowIdx, 2);
    swatchPanel.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GEN_FED_PANEL_FILL } };
    swatchPanel.border = THIN_BORDER;
    const swatchLoad = ws2.getCell(legendRowIdx + 1, 2);
    swatchLoad.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GEN_FED_LOAD_FILL } };
    swatchLoad.border = THIN_BORDER;
    const t1 = ws2.getCell(legendRowIdx, 3);
    t1.value = 'Tủ điện được cấp nguồn từ máy phát điện (MPĐ) khi mất điện lưới';
    const t2 = ws2.getCell(legendRowIdx + 1, 3);
    t2.value = 'Phụ tải được cấp nguồn từ máy phát điện (MPĐ) khi mất điện lưới';
    [t1, t2].forEach((t) => (t.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF7C2D12' } }));
  }

  addFormulaSheet(
    wb,
    project.settings.voltageLineV,
    project.settings.voltagePhaseV,
    capRows.map((m) => ({ code: m.msbCode, kvar: m.capacitor.installedKvar })),
    usesModeColumns
  );
  // Excel tính lại toàn bộ công thức khi mở file
  wb.calcProperties.fullCalcOnLoad = true;

  const safeName = project.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-|-$/g, '');
  const buffer = await wb.xlsx.writeBuffer();
  triggerWorkbookDownload(buffer, `tinh-toan-ha-the-${safeName || 'du-an'}.xlsx`);
}

/** Dòng đầu tiên của danh sách tủ bù trong sheet Cong_thuc_tinh */
const FORMULA_SHEET_CAP_ROW = 7;

/** Sheet giải thích công thức các cột tải + thông số mà công thức tham chiếu (điện áp, dung lượng bù) */
function addFormulaSheet(
  wb: ExcelJS.Workbook,
  voltageLineV: number,
  voltagePhaseV: number,
  capacitors: Array<{ code: string; kvar: number }>,
  usesModeColumns: boolean
) {
  const ws = wb.addWorksheet('Cong_thuc_tinh');
  ws.columns = [{ width: 34 }, { width: 46 }, { width: 80 }];
  ws.pageSetup = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  const font = { name: 'Calibri', size: 10.5 };
  const put = (rowNum: number, vals: (string | number)[], head = false) => {
    vals.forEach((v, i) => {
      const c = ws.getCell(rowNum, i + 1);
      c.value = v;
      c.font = head ? { ...font, bold: true, color: { argb: 'FFFFFFFF' } } : { ...font, bold: i === 0 };
      if (head) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF334155' } };
      c.border = THIN_BORDER;
      c.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    });
  };
  const title = ws.getCell('A1');
  title.value = 'CÔNG THỨC TÍNH CÁC CỘT TẢI — SHEET Bang_phu_tai_Cap_CB';
  title.font = { ...font, size: 12, bold: true, color: { argb: 'FFB91C1C' } };

  put(3, ['Thông số', 'Giá trị', 'Ghi chú'], true);
  put(4, ['Điện áp dây U (V)', voltageLineV, 'Dùng cho lộ 3 pha']);
  put(5, ['Điện áp pha U (V)', voltagePhaseV, 'Dùng cho lộ 1 pha']);
  ws.getCell('B4').names = ['U_day'];
  ws.getCell('B5').names = ['U_pha'];
  put(6, ['Tủ bù đã lắp (kVAr)', capacitors.length ? '' : 'Không có', 'Trừ vào Q tt của tủ MSB']);
  capacitors.forEach((c, i) => put(FORMULA_SHEET_CAP_ROW + i, [`   ${c.code}`, c.kvar, '']));
  for (let i = 4; i < FORMULA_SHEET_CAP_ROW + capacitors.length; i++) {
    if (typeof ws.getCell(i, 2).value === 'number') ws.getCell(i, 2).font = { ...font, color: { argb: 'FF0000FF' } };
  }

  const lines: string[][] = [
    ['PHỤ TẢI', '', ''],
    ['P tt (kW)', 'P đặt / η × Ksd', 'η: hiệu suất thiết bị. Ksd: hệ số sử dụng.'],
    ['Q tt (kVAr)', 'P tt × tan(arccos(cos φ))', ''],
    ['S tt (kVA)', '√(P tt² + Q tt²)', ''],
    ['Ib (A), 3 pha', 'P đặt / η / cos φ × 1000 / (√3 × U dây)', 'Dòng định mức của thiết bị, không nhân Ksd (IEC 60364-4-43), nên lớn hơn dòng suy ra từ S tt.'],
    ['Ib (A), 1 pha', 'P đặt / η / cos φ × 1000 / U pha', ''],
    ['TỦ ĐIỆN', '', ''],
    ['P đặt (kW)', 'Tổng P đặt các lộ ra', 'Không chia η.'],
    ['P tt (kW)', 'Kdt × tổng P tt các lộ ra', 'Kdt: hệ số đồng thời của tủ. Tủ con là một lộ ra của tủ cha.'],
    ['Q tt (kVAr)', 'Kdt × tổng Q tt các lộ ra', 'Riêng tủ MSB: trừ thêm dung lượng tủ bù ở trên.'],
    ['S tt (kVA)', '√(P tt² + Q tt²)', ''],
    ['cos φ', 'P tt / S tt', 'Tối đa 0,999.'],
    ['Ib (A)', 'S tt × 1000 / (√3 × U dây)', 'Tủ cấp 1 pha: S tt × 1000 / U pha.'],
    ['Tủ gộp tải', 'P tt, Q tt, S tt như phụ tải; Ib = S tt × 1000 / (√3 × U dây)', 'Tủ không khai báo tải con mà nhập P đặt: hệ số nhập ở tủ có áp vào Ib.'],
    ['CHỌN CB', '', ''],
    ['Kat', 'In của CB ≥ Kat × Ib', 'Kat không nhân vào P tt, S tt hay Ib. Kết quả chọn CB là số tĩnh, phần mềm tính.'],
  ];
  if (usesModeColumns) {
    lines.push(
      ['CHẾ ĐỘ VẬN HÀNH', '', ''],
      [
        'Cột phụ AD đến AI (đang ẩn)',
        'P, Q của từng dòng khi Bình thường / Cháy / Mất lưới',
        'Tải PCCC và tải thường không chạy cùng lúc. Tủ có cả hai loại lấy tổng của chế độ có dòng lớn nhất tại lúc xuất file; Excel không tự đổi chế độ.',
      ]
    );
  }
  let n = FORMULA_SHEET_CAP_ROW + capacitors.length + 1;
  put(n++, ['Đại lượng', 'Công thức', 'Giải thích'], true);
  for (const l of lines) {
    put(n, l);
    if (!l[1]) {
      ws.mergeCells(n, 1, n, 3);
      ws.getCell(n, 1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    }
    n++;
  }
}
