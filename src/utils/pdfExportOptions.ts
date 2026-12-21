/**
 * Tùy chọn xuất thuyết minh PDF:
 *  - Nội dung thuyết minh: bật/tắt từng mục (số thứ tự mục tự đánh lại).
 *  - Lớp thông số hiển thị: áp dụng cho cả cột Bảng phụ tải và chữ trên bản vẽ Sơ đồ đơn tuyến.
 */
import type { CalculatedNodeResult } from '../types/electrical';

export type PdfSectionKey = 'sources' | 'spd' | 'phase' | 'schedule' | 'sld';

export const PDF_SECTION_ORDER: PdfSectionKey[] = ['sources', 'spd', 'phase', 'schedule', 'sld'];

export const PDF_SECTION_LABELS: Record<PdfSectionKey, string> = {
  sources: 'Nguồn (MBA/MPĐ/Bù)',
  spd: 'Chống sét SPD',
  phase: 'Cân bằng pha',
  schedule: 'Bảng phụ tải & Cáp',
  sld: 'Sơ đồ đơn tuyến',
};

export type PdfLayerKey = 'power' | 'cable' | 'breaker' | 'ik' | 'spd';

export const PDF_LAYER_ORDER: PdfLayerKey[] = ['power', 'cable', 'breaker', 'ik', 'spd'];

export const PDF_LAYER_LABELS: Record<PdfLayerKey, string> = {
  power: 'Công suất / Ib',
  cable: 'Cáp & PE',
  breaker: 'Thiết bị CB',
  ik: 'Ik3 / ΔU / Lmax',
  spd: 'Nhánh SPD',
};

export type PdfLayers = Record<PdfLayerKey, boolean>;

/** Kiểu sơ đồ đơn tuyến trong PDF: CAD = đúng bản vẽ CAD theo mẫu; CLASSIC = tổng quan + chi tiết kiểu cũ */
export type PdfSldStyle = 'CAD' | 'CLASSIC';

export interface PdfExportOptions {
  sections: Record<PdfSectionKey, boolean>;
  layers: PdfLayers;
  sldStyle: PdfSldStyle;
}

export const ALL_LAYERS_ON: PdfLayers = {
  power: true,
  cable: true,
  breaker: true,
  ik: true,
  spd: true,
};

export const DEFAULT_PDF_EXPORT_OPTIONS: PdfExportOptions = {
  sections: { sources: true, spd: true, phase: true, schedule: true, sld: true },
  layers: ALL_LAYERS_ON,
  sldStyle: 'CAD',
};

const STORAGE_KEY = 'hathecalc_pdf_export_options_v2';

export function normalizePdfExportOptions(
  raw?: Partial<PdfExportOptions> | null
): PdfExportOptions {
  return {
    sections: { ...DEFAULT_PDF_EXPORT_OPTIONS.sections, ...(raw?.sections ?? {}) },
    layers: { ...DEFAULT_PDF_EXPORT_OPTIONS.layers, ...(raw?.layers ?? {}) },
    sldStyle: raw?.sldStyle === 'CLASSIC' ? 'CLASSIC' : 'CAD',
  };
}

export function loadPdfExportOptions(): PdfExportOptions {
  try {
    const s = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    return normalizePdfExportOptions(s ? JSON.parse(s) : null);
  } catch {
    return normalizePdfExportOptions(null);
  }
}

export function savePdfExportOptions(opts: PdfExportOptions): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(opts));
  } catch {
    // localStorage không khả dụng → bỏ qua
  }
}

/** Số thứ tự các mục theo lựa chọn (mục tắt → 0) */
export function sectionNumbers(opts: PdfExportOptions): Record<PdfSectionKey, number> {
  let n = 0;
  const out = { sources: 0, spd: 0, phase: 0, schedule: 0, sld: 0 };
  for (const k of PDF_SECTION_ORDER) if (opts.sections[k]) out[k] = ++n;
  return out;
}

export interface ScheduleColumnDef {
  key: string;
  label: string;
  width: number;
  align: 'left' | 'right' | 'center';
  mono?: boolean;
  /** Chữ dài hơn ô → xuống dòng (dòng bảng tự cao lên) thay vì cắt "…" */
  wrap?: boolean;
  /** Lớp thông số điều khiển cột; không có = luôn hiện */
  layer?: PdfLayerKey;
  /** parentCode = mã tủ cấp nguồn của dòng (MSB → mã TBA) */
  value: (row: CalculatedNodeResult, parentCode: string) => string;
}

export const statusTextOf = (row: CalculatedNodeResult) =>
  row.status === 'PASS' ? '● Đạt' : row.status === 'WARNING' ? '▲ Cảnh báo' : '✖ Lỗi';

export const statusColorOf = (row: CalculatedNodeResult) =>
  row.status === 'PASS' ? '#15803D' : row.status === 'WARNING' ? '#B45309' : '#B91C1C';

/** Các cột Bảng phụ tải (thứ tự = thứ tự in) — giống bảng cũ khi bật đủ lớp */
export const SCHEDULE_COLUMN_DEFS: ScheduleColumnDef[] = [
  { key: 'scope', label: 'Trạm / MSB', width: 155, align: 'left', mono: true, value: (r) => `${r.substationCode}·${r.msbCode}` },
  { key: 'parent', label: 'Tủ cấp nguồn', width: 135, align: 'left', mono: true, value: (_r, parent) => parent },
  { key: 'code', label: 'Mã lộ', width: 115, align: 'left', mono: true, value: (r) => r.code },
  { key: 'name', label: 'Tên tủ / Phụ tải', width: 300, align: 'left', value: (r) => r.name },
  { key: 'installedKw', label: 'Pđặt (kW)', width: 112, align: 'right', mono: true, layer: 'power', value: (r) => r.installedKw.toFixed(1) },
  { key: 'kFactor', label: 'Ksd / Kdt', width: 112, align: 'right', mono: true, layer: 'power', value: (r) => (r.kFactor !== undefined ? `${r.kFactorKind ?? ''} ${r.kFactor.toFixed(2)}` : '—') },
  { key: 'activeKw', label: 'Ptt (kW)', width: 112, align: 'right', mono: true, layer: 'power', value: (r) => r.activePowerKw.toFixed(1) },
  { key: 'ib', label: 'Ib (A)', width: 105, align: 'right', mono: true, layer: 'power', value: (r) => r.designCurrentA.toFixed(1) },
  { key: 'cable', label: 'Cáp', width: 290, align: 'left', mono: true, layer: 'cable', value: (r) => (r.isSpare ? '— (dự phòng)' : r.cableLabel) },
  { key: 'iz', label: 'Iz (A)', width: 95, align: 'right', mono: true, layer: 'cable', value: (r) => r.correctedAmpacityA.toFixed(0) },
  { key: 'breaker', label: 'CB', width: 290, align: 'left', layer: 'breaker', value: (r) => r.breakerLabel },
  { key: 'drop', label: 'ΔU (%)', width: 105, align: 'right', mono: true, layer: 'ik', value: (r) => `${r.cumulativeDropPercent.toFixed(2)}%` },
  { key: 'ik3', label: 'Ik3 (kA)', width: 110, align: 'right', mono: true, layer: 'ik', value: (r) => r.ik3MaxKa.toFixed(2) },
  { key: 'lmax', label: 'Lmax (m)', width: 110, align: 'right', mono: true, layer: 'ik', value: (r) => `${r.maxProtectedLengthM}` },
  { key: 'status', label: 'Kết quả', width: 150, align: 'center', value: statusTextOf },
];

export interface ScheduleDisplayRow {
  row: CalculatedNodeResult;
  /** Dòng tiêu đề khối của một tủ (in đậm) — các dòng sau là lộ ra trực tiếp của tủ đó */
  isBlockHeader: boolean;
  /** Mã tủ cấp nguồn (tủ cha); tủ MSB → mã Trạm BA */
  parentCode: string;
}

/**
 * Thứ tự in Bảng phụ tải theo khối tủ: dòng tiêu đề tủ → toàn bộ lộ ra trực tiếp của tủ
 * (tủ con chỉ là 1 dòng như một phụ tải) → sau đó mới đến khối của từng tủ con.
 * Tránh nhầm tải của tủ cha nằm sau phần tải của tủ con (thứ tự duyệt cây phẳng).
 */
export function orderScheduleRows(nodes: CalculatedNodeResult[]): ScheduleDisplayRow[] {
  const byId = new Map(nodes.map((n) => [n.nodeId, n] as const));
  const ids = new Set(byId.keys());
  const parentCodeOf = (n: CalculatedNodeResult) =>
    (n.parentId !== null ? byId.get(n.parentId)?.code : undefined) ?? n.substationCode;
  const childrenOf = new Map<string, CalculatedNodeResult[]>();
  const roots: CalculatedNodeResult[] = [];
  for (const n of nodes) {
    if (n.parentId !== null && ids.has(n.parentId)) {
      const list = childrenOf.get(n.parentId) ?? [];
      list.push(n);
      childrenOf.set(n.parentId, list);
    } else {
      roots.push(n);
    }
  }
  const out: ScheduleDisplayRow[] = [];
  const emitBlock = (panel: CalculatedNodeResult) => {
    out.push({ row: panel, isBlockHeader: true, parentCode: parentCodeOf(panel) });
    const kids = childrenOf.get(panel.nodeId) ?? [];
    for (const k of kids) out.push({ row: k, isBlockHeader: false, parentCode: parentCodeOf(k) });
    for (const k of kids) if (childrenOf.get(k.nodeId)?.length) emitBlock(k);
  };
  for (const r of roots) emitBlock(r);
  return out;
}

/**
 * Cột Bảng phụ tải theo lớp thông số, co giãn để tổng độ rộng = totalWidth.
 * Cột "Trạm / MSB" chỉ in khi dự án có nhiều MSB.
 */
export function resolveScheduleColumns(
  layers: PdfLayers,
  isMultiScope: boolean,
  totalWidth: number
): ScheduleColumnDef[] {
  const cols = SCHEDULE_COLUMN_DEFS.filter(
    (c) => (!c.layer || layers[c.layer]) && (c.key !== 'scope' || isMultiScope)
  );
  const sum = cols.reduce((s, c) => s + c.width, 0) || 1;
  const k = totalWidth / sum;
  // Mọi ô Bảng phụ tải hiện đủ thông tin: chữ dài hơn ô thì xuống dòng
  return cols.map((c) => ({ ...c, wrap: true, width: Math.round(c.width * k) }));
}

/** Cột bảng mục "Chống sét lan truyền SPD" */
export const SPD_TABLE_COLUMNS: Array<{
  label: string;
  width: number;
  align: 'left' | 'right' | 'center';
  mono?: boolean;
}> = [
  { label: 'Tủ', width: 230, align: 'left', mono: true },
  { label: 'Cấp SPD', width: 140, align: 'center' },
  { label: 'Uc (V)', width: 100, align: 'right', mono: true },
  { label: 'Iimp 10/350 (kA)', width: 170, align: 'right', mono: true },
  { label: 'In / Imax 8/20 (kA)', width: 190, align: 'right', mono: true },
  { label: 'Up (kV)', width: 110, align: 'right', mono: true },
  { label: 'Bảo vệ dự phòng', width: 260, align: 'left', mono: true },
  { label: 'Dây nối đất', width: 140, align: 'right', mono: true },
  { label: 'Căn cứ chọn', width: 648, align: 'left' },
  { label: 'Yêu cầu', width: 200, align: 'center' },
];

export function spdTableRow(r: CalculatedNodeResult): { values: string[]; color: string } | null {
  const s = r.spd;
  if (!s) return null;
  return {
    values: [
      `${r.code} · ${r.name}`,
      s.type === 'T1+T2' ? 'Type 1+2' : s.type === 'T2' ? 'Type 2' : 'Type 3',
      `${s.ucV}`,
      s.iimpKa ? `${s.iimpKa}` : '—',
      `${s.inKa} / ${s.imaxKa}`,
      `≤ ${s.upKv}`,
      s.backupLabel,
      `≥ ${s.earthConductorMm2} mm²`,
      s.reason,
      s.required ? '● Bắt buộc' : '○ Tùy chọn',
    ],
    color: s.required ? '#15803D' : '#B45309',
  };
}
