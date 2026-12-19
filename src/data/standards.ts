import {
  BreakerBrand,
  BreakerType,
  ConductorMaterial,
  InstallationMethod,
  InsulationType,
  LoadCategory,
  TransformerSpec,
} from '../types/electrical';

/**
 * Danh mục Máy biến áp 3 pha 22/0.4kV tiêu chuẩn Việt Nam (TCVN 8525 / IEC 60076)
 */
export const TRANSFORMER_CATALOG: Record<'OIL' | 'DRY', TransformerSpec[]> = {
  OIL: [
    { kva: 100, ukPercent: 4.0, p0Watts: 290, pkWatts: 1750 },
    { kva: 160, ukPercent: 4.0, p0Watts: 410, pkWatts: 2350 },
    { kva: 250, ukPercent: 4.0, p0Watts: 540, pkWatts: 3250 },
    { kva: 320, ukPercent: 4.0, p0Watts: 650, pkWatts: 3900 },
    { kva: 400, ukPercent: 4.0, p0Watts: 760, pkWatts: 4600 },
    { kva: 560, ukPercent: 4.5, p0Watts: 960, pkWatts: 6000 },
    { kva: 630, ukPercent: 4.5, p0Watts: 1050, pkWatts: 6500 },
    { kva: 750, ukPercent: 5.0, p0Watts: 1200, pkWatts: 7600 },
    { kva: 800, ukPercent: 5.0, p0Watts: 1280, pkWatts: 8100 },
    { kva: 1000, ukPercent: 5.5, p0Watts: 1470, pkWatts: 10500 },
    { kva: 1250, ukPercent: 6.0, p0Watts: 1750, pkWatts: 13200 },
    { kva: 1600, ukPercent: 6.0, p0Watts: 2150, pkWatts: 16500 },
    { kva: 2000, ukPercent: 6.0, p0Watts: 2550, pkWatts: 20500 },
    { kva: 2500, ukPercent: 6.0, p0Watts: 3000, pkWatts: 25000 },
  ],
  DRY: [
    { kva: 250, ukPercent: 6.0, p0Watts: 750, pkWatts: 3400 },
    { kva: 320, ukPercent: 6.0, p0Watts: 900, pkWatts: 4100 },
    { kva: 400, ukPercent: 6.0, p0Watts: 1050, pkWatts: 4900 },
    { kva: 560, ukPercent: 6.0, p0Watts: 1350, pkWatts: 6400 },
    { kva: 630, ukPercent: 6.0, p0Watts: 1450, pkWatts: 7100 },
    { kva: 800, ukPercent: 6.0, p0Watts: 1800, pkWatts: 8800 },
    { kva: 1000, ukPercent: 6.0, p0Watts: 2100, pkWatts: 10200 },
    { kva: 1250, ukPercent: 6.0, p0Watts: 2500, pkWatts: 12400 },
    { kva: 1600, ukPercent: 6.0, p0Watts: 3100, pkWatts: 15200 },
    { kva: 2000, ukPercent: 6.0, p0Watts: 3700, pkWatts: 18500 },
    { kva: 2500, ukPercent: 6.0, p0Watts: 4300, pkWatts: 22000 },
  ],
};

export interface CableTableRow {
  sectionMm2: number;
  /** Điện trở ở nhiệt độ làm việc 90°C (XLPE) hoặc 70°C (PVC) (Ohm/km) */
  rCuXlpe: number;
  rCuPvc: number;
  rAlXlpe: number;
  rAlPvc: number;
  /** Cảm kháng trung bình (Ohm/km) */
  xOhmKm: number;
  /** Dòng cho phép cơ bản I_z0 (A) cho cáp Đồng XLPE 3 pha ở 30°C */
  iz0CuXlpe: Record<InstallationMethod, number>;
}

/**
 * Bảng tra cáp điện hạ thế theo IEC 60364-5-52 / TCVN 9207
 * Dòng cơ bản cho cáp Cu/XLPE 3 lõi mang tải ở nhiệt độ môi trường 30°C (hoặc đất 20°C với phương pháp D)
 */
export const CABLE_TABLE: CableTableRow[] = [
  {
    sectionMm2: 1.5,
    rCuXlpe: 15.4,
    rCuPvc: 14.5,
    rAlXlpe: 25.3,
    rAlPvc: 23.8,
    xOhmKm: 0.115,
    iz0CuXlpe: { A1: 17, B1: 20, B2: 19, C: 22, D: 26, E: 24, F: 26 },
  },
  {
    sectionMm2: 2.5,
    rCuXlpe: 9.45,
    rCuPvc: 8.87,
    rAlXlpe: 15.5,
    rAlPvc: 14.6,
    xOhmKm: 0.11,
    iz0CuXlpe: { A1: 23, B1: 28, B2: 26, C: 30, D: 34, E: 33, F: 36 },
  },
  {
    sectionMm2: 4,
    rCuXlpe: 5.88,
    rCuPvc: 5.52,
    rAlXlpe: 9.64,
    rAlPvc: 9.05,
    xOhmKm: 0.105,
    iz0CuXlpe: { A1: 30, B1: 37, B2: 35, C: 40, D: 44, E: 44, F: 48 },
  },
  {
    sectionMm2: 6,
    rCuXlpe: 3.93,
    rCuPvc: 3.69,
    rAlXlpe: 6.45,
    rAlPvc: 6.05,
    xOhmKm: 0.10,
    iz0CuXlpe: { A1: 39, B1: 48, B2: 45, C: 52, D: 56, E: 56, F: 62 },
  },
  {
    sectionMm2: 10,
    rCuXlpe: 2.33,
    rCuPvc: 2.19,
    rAlXlpe: 3.82,
    rAlPvc: 3.59,
    xOhmKm: 0.095,
    iz0CuXlpe: { A1: 52, B1: 66, B2: 61, C: 71, D: 73, E: 78, F: 85 },
  },
  {
    sectionMm2: 16,
    rCuXlpe: 1.47,
    rCuPvc: 1.38,
    rAlXlpe: 2.41,
    rAlPvc: 2.26,
    xOhmKm: 0.09,
    iz0CuXlpe: { A1: 69, B1: 88, B2: 81, C: 96, D: 95, E: 104, F: 114 },
  },
  {
    sectionMm2: 25,
    rCuXlpe: 0.927,
    rCuPvc: 0.87,
    rAlXlpe: 1.52,
    rAlPvc: 1.43,
    xOhmKm: 0.088,
    iz0CuXlpe: { A1: 90, B1: 117, B2: 106, C: 127, D: 121, E: 135, F: 149 },
  },
  {
    sectionMm2: 35,
    rCuXlpe: 0.668,
    rCuPvc: 0.627,
    rAlXlpe: 1.10,
    rAlPvc: 1.03,
    xOhmKm: 0.085,
    iz0CuXlpe: { A1: 111, B1: 144, B2: 131, C: 158, D: 146, E: 169, F: 185 },
  },
  {
    sectionMm2: 50,
    rCuXlpe: 0.494,
    rCuPvc: 0.463,
    rAlXlpe: 0.81,
    rAlPvc: 0.76,
    xOhmKm: 0.083,
    iz0CuXlpe: { A1: 133, B1: 175, B2: 158, C: 192, D: 173, E: 207, F: 225 },
  },
  {
    sectionMm2: 70,
    rCuXlpe: 0.342,
    rCuPvc: 0.321,
    rAlXlpe: 0.561,
    rAlPvc: 0.526,
    xOhmKm: 0.081,
    iz0CuXlpe: { A1: 168, B1: 222, B2: 200, C: 246, D: 213, E: 268, F: 289 },
  },
  {
    sectionMm2: 95,
    rCuXlpe: 0.247,
    rCuPvc: 0.232,
    rAlXlpe: 0.405,
    rAlPvc: 0.38,
    xOhmKm: 0.080,
    iz0CuXlpe: { A1: 201, B1: 269, B2: 241, C: 298, D: 252, E: 328, F: 352 },
  },
  {
    sectionMm2: 120,
    rCuXlpe: 0.196,
    rCuPvc: 0.184,
    rAlXlpe: 0.321,
    rAlPvc: 0.301,
    xOhmKm: 0.079,
    iz0CuXlpe: { A1: 232, B1: 312, B2: 278, C: 346, D: 287, E: 383, F: 410 },
  },
  {
    sectionMm2: 150,
    rCuXlpe: 0.159,
    rCuPvc: 0.149,
    rAlXlpe: 0.261,
    rAlPvc: 0.245,
    xOhmKm: 0.078,
    iz0CuXlpe: { A1: 258, B1: 355, B2: 318, C: 399, D: 324, E: 444, F: 473 },
  },
  {
    sectionMm2: 185,
    rCuXlpe: 0.128,
    rCuPvc: 0.120,
    rAlXlpe: 0.210,
    rAlPvc: 0.197,
    xOhmKm: 0.078,
    iz0CuXlpe: { A1: 294, B1: 405, B2: 362, C: 456, D: 363, E: 510, F: 542 },
  },
  {
    sectionMm2: 240,
    rCuXlpe: 0.098,
    rCuPvc: 0.092,
    rAlXlpe: 0.161,
    rAlPvc: 0.151,
    xOhmKm: 0.077,
    iz0CuXlpe: { A1: 344, B1: 476, B2: 424, C: 538, D: 419, E: 607, F: 641 },
  },
  {
    sectionMm2: 300,
    rCuXlpe: 0.080,
    rCuPvc: 0.075,
    rAlXlpe: 0.131,
    rAlPvc: 0.123,
    xOhmKm: 0.077,
    iz0CuXlpe: { A1: 394, B1: 547, B2: 486, C: 621, D: 474, E: 703, F: 741 },
  },
  // Không dùng cáp 400mm² trở lên (khó thi công, đầu cốt/thiết bị đấu nối hạn chế):
  // tuyến dòng lớn đi nhiều sợi ≤ 300mm² song song.
];

/** Tiết diện nhỏ nhất được phép đi song song nhiều sợi/pha */
export const MIN_PARALLEL_SECTION_MM2 = 120;

export const BREAKER_RATINGS_A = [
  6, 10, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400,
  500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3200, 4000, 5000, 6300,
];

export const BREAKER_ICU_KA = [6, 10, 15, 25, 36, 50, 65, 85, 100];

export const CAPACITOR_STEP_SIZES = [10, 15, 20, 25, 30, 40, 50];

export const GENERATOR_RATINGS_KVA = [
  30, 50, 60, 80, 100, 125, 150, 180, 200, 250, 300, 350, 400, 450, 500, 550,
  630, 750, 800, 1000, 1250, 1500, 2000, 2500,
];

export const ATS_RATINGS_A = [
  100, 160, 250, 400, 630, 800, 1000, 1250, 1600, 2000, 2500, 3200, 4000, 5000, 6300,
];

export interface BusbarSpec {
  ratedA: number;
  cuBarMm: string;
  alBarMm: string;
  icwKa: number;
}

/**
 * Bảng tra thanh cái đồng/nhôm chuẩn tủ điện tổng MSB (IEC 61439-1 / TCVN 7994)
 */
export const BUSBAR_CATALOG: BusbarSpec[] = [
  { ratedA: 160, cuBarMm: '20×5mm', alBarMm: '25×5mm', icwKa: 15 },
  { ratedA: 250, cuBarMm: '25×5mm', alBarMm: '30×5mm', icwKa: 25 },
  { ratedA: 400, cuBarMm: '30×5mm', alBarMm: '40×5mm', icwKa: 25 },
  { ratedA: 630, cuBarMm: '40×6mm', alBarMm: '50×8mm', icwKa: 36 },
  { ratedA: 800, cuBarMm: '50×8mm', alBarMm: '60×10mm', icwKa: 50 },
  { ratedA: 1000, cuBarMm: '60×10mm', alBarMm: '80×10mm', icwKa: 50 },
  { ratedA: 1250, cuBarMm: '80×10mm', alBarMm: '100×10mm', icwKa: 50 },
  { ratedA: 1600, cuBarMm: '100×10mm', alBarMm: '2×(60×10mm)', icwKa: 65 },
  { ratedA: 2000, cuBarMm: '2×(80×10mm)', alBarMm: '2×(100×10mm)', icwKa: 65 },
  { ratedA: 2500, cuBarMm: '2×(100×10mm)', alBarMm: '3×(80×10mm)', icwKa: 85 },
  { ratedA: 3200, cuBarMm: '3×(100×10mm)', alBarMm: '4×(100×10mm)', icwKa: 85 },
  { ratedA: 4000, cuBarMm: '4×(100×10mm)', alBarMm: '4×(120×10mm)', icwKa: 100 },
  { ratedA: 5000, cuBarMm: '4×(120×10mm)', alBarMm: '5×(120×10mm)', icwKa: 100 },
  { ratedA: 6300, cuBarMm: '6×(120×10mm)', alBarMm: '8×(120×10mm)', icwKa: 100 },
];

/**
 * Thanh dẫn busway 3P+N+PE (IEC 61439-6), loại sandwich. R, X pha ở nhiệt độ làm việc (mΩ/m), Icw 1 s (kA).
 * Giá trị tham khảo trung bình các hãng (LS, Schneider I-Line, Siemens LI) — cần đối chiếu catalogue hãng được chọn.
 * Nhôm: cùng cấp dòng, R ≈ 1,6 × đồng (thanh tiết diện lớn hơn), X gần bằng.
 */
export interface BuswaySpec {
  ratedA: number;
  rCuMOhmM: number;
  xMOhmM: number;
  icwKa: number;
}
export const BUSWAY_CATALOG: BuswaySpec[] = [
  { ratedA: 400, rCuMOhmM: 0.15, xMOhmM: 0.04, icwKa: 25 },
  { ratedA: 630, rCuMOhmM: 0.098, xMOhmM: 0.03, icwKa: 36 },
  { ratedA: 800, rCuMOhmM: 0.077, xMOhmM: 0.025, icwKa: 50 },
  { ratedA: 1000, rCuMOhmM: 0.062, xMOhmM: 0.021, icwKa: 50 },
  { ratedA: 1250, rCuMOhmM: 0.048, xMOhmM: 0.017, icwKa: 65 },
  { ratedA: 1600, rCuMOhmM: 0.037, xMOhmM: 0.014, icwKa: 65 },
  { ratedA: 2000, rCuMOhmM: 0.029, xMOhmM: 0.012, icwKa: 80 },
  { ratedA: 2500, rCuMOhmM: 0.023, xMOhmM: 0.01, icwKa: 100 },
  { ratedA: 3200, rCuMOhmM: 0.018, xMOhmM: 0.008, icwKa: 100 },
  { ratedA: 4000, rCuMOhmM: 0.014, xMOhmM: 0.007, icwKa: 120 },
  { ratedA: 5000, rCuMOhmM: 0.011, xMOhmM: 0.006, icwKa: 120 },
];
/** Hệ số nhiệt độ môi trường busway (định mức ở 35°C trung bình, IEC 61439-6) */
export function buswayAmbientFactor(ambientC: number): number {
  if (!Number.isFinite(ambientC) || ambientC <= 35) return 1;
  return Math.max(0.6, 1 - 0.01 * (ambientC - 35));
}

export const ATS_INTERLOCK_LABELS = {
  ATS_4P: 'ATS 4P (Chuyển nguồn tự động 4 cực)',
  ATS_3P: 'ATS 3P (Chuyển nguồn tự động 3 cực)',
  ACB_INTERLOCK: '2 ACB/MCCB khóa liên động cơ-điện',
} as const;

export const PROTECTION_RELAY_LABELS = {
  BOTH: 'EF/OC + UV/OV',
  EF_OC: 'EF/OC (chạm đất / quá dòng)',
  UV_OV: 'UV/OV (thấp áp / quá áp)',
} as const;

export const UPS_RATINGS_KVA = [
  1, 2, 3, 5, 6, 10, 15, 20, 30, 40, 60, 80, 100, 120, 160, 200, 250, 300, 400,
  500, 600, 800,
];

export const UPS_AUTONOMY_OPTIONS = [5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240, 360, 480];

/**
 * Hệ số dung lượng khả dụng của ắc quy VRLA theo thời gian xả (so với dung lượng danh định C10).
 * Xả càng nhanh, dung lượng lấy ra được càng ít (hiệu ứng Peukert) — theo bảng xả công suất không đổi
 * của các hãng ắc quy UPS (đến 1.67–1.75 V/cell, 25°C), đã gồm dự phòng lão hóa.
 */
export const UPS_BATTERY_DISCHARGE_FACTOR: Array<[minutes: number, factor: number]> = [
  [5, 0.36],
  [10, 0.46],
  [15, 0.53],
  [20, 0.58],
  [30, 0.65],
  [45, 0.7],
  [60, 0.74],
  [90, 0.79],
  [120, 0.83],
  [180, 0.88],
  [240, 0.91],
  [360, 0.94],
  [480, 0.96],
];

/** Dung lượng khối ắc quy 12V VRLA thương mại (Ah) */
export const UPS_BATTERY_BLOCK_AH = [7, 9, 12, 18, 26, 33, 40, 55, 65, 80, 100, 120, 150, 200];

export const UPS_REDUNDANCY_LABELS = {
  N: 'Cấu hình N (Độc lập / Song song tăng công suất)',
  N_PLUS_1: 'Cấu hình N+1 (Dự phòng nóng, hỏng 1 bộ vẫn đủ 100% tải)',
} as const;

export const UPS_PHASE_MODE_LABELS = {
  '3P_3P': '3 Pha vào / 3 Pha ra (400V → 400/230V)',
  '3P_1P': '3 Pha vào / 1 Pha ra (400V → 230V)',
  '1P_1P': '1 Pha vào / 1 Pha ra (230V → 230V)',
} as const;

export interface CableOdSpec {
  od2C: number;
  od4C: number;
  od1C: number;
}

/**
 * Đường kính ngoài danh định cáp hạ thế 0.6/1kV Cu/XLPE/PVC (mm) theo TCVN 5935-1 / Cadivi
 */
export const CABLE_OD_CATALOG: Record<number, CableOdSpec> = {
  1.5: { od2C: 9.5, od4C: 11.0, od1C: 6.2 },
  2.5: { od2C: 10.5, od4C: 12.5, od1C: 6.8 },
  4: { od2C: 12.0, od4C: 14.0, od1C: 7.5 },
  6: { od2C: 13.5, od4C: 15.5, od1C: 8.2 },
  10: { od2C: 15.5, od4C: 18.0, od1C: 9.4 },
  16: { od2C: 17.5, od4C: 20.5, od1C: 10.8 },
  25: { od2C: 20.5, od4C: 24.5, od1C: 12.8 },
  35: { od2C: 22.5, od4C: 27.0, od1C: 14.2 },
  50: { od2C: 25.5, od4C: 31.0, od1C: 16.2 },
  70: { od2C: 29.0, od4C: 35.5, od1C: 18.5 },
  95: { od2C: 33.0, od4C: 40.5, od1C: 21.0 },
  120: { od2C: 36.0, od4C: 44.5, od1C: 23.2 },
  150: { od2C: 39.5, od4C: 49.0, od1C: 25.5 },
  185: { od2C: 43.5, od4C: 54.0, od1C: 28.0 },
  240: { od2C: 48.5, od4C: 60.5, od1C: 31.5 },
  300: { od2C: 53.5, od4C: 66.5, od1C: 35.0 },
  400: { od2C: 60.0, od4C: 75.0, od1C: 39.5 },
};

export interface ConduitSpec {
  dnMm: number;
  idMm: number;
}

/**
 * Ống nhựa xoắn HDPE chôn ngầm tiêu chuẩn Việt Nam (D_ngoài / D_trong mm)
 */
export const HDPE_CONDUIT_CATALOG: ConduitSpec[] = [
  { dnMm: 32, idMm: 25 },
  { dnMm: 40, idMm: 30 },
  { dnMm: 50, idMm: 40 },
  { dnMm: 65, idMm: 50 },
  { dnMm: 85, idMm: 65 },
  { dnMm: 105, idMm: 80 },
  { dnMm: 130, idMm: 100 },
  { dnMm: 160, idMm: 125 },
  { dnMm: 195, idMm: 150 },
  { dnMm: 230, idMm: 175 },
  { dnMm: 260, idMm: 200 },
];

/**
 * Ống luồn dây điện uPVC / EMT tiêu chuẩn (mm)
 */
export const UPVC_CONDUIT_CATALOG: ConduitSpec[] = [
  { dnMm: 20, idMm: 16.4 },
  { dnMm: 25, idMm: 21.0 },
  { dnMm: 32, idMm: 27.0 },
  { dnMm: 40, idMm: 34.4 },
  { dnMm: 50, idMm: 43.6 },
  { dnMm: 63, idMm: 55.4 },
  { dnMm: 75, idMm: 66.2 },
  { dnMm: 90, idMm: 79.8 },
  { dnMm: 110, idMm: 98.0 },
];

export const CABLE_TRAY_WIDTHS_MM = [100, 150, 200, 300, 400, 500, 600, 800, 1000];
export const CABLE_TRAY_HEIGHTS_MM = [50, 75, 100] as const;

export const RACEWAY_TYPE_LABELS = {
  AUTO: 'Tự động theo PP lắp đặt (D→HDPE · E/F→Thang cáp · A1/B→uPVC)',
  HDPE: 'Ống xoắn HDPE chôn ngầm',
  CABLE_TRAY: 'Thang cáp / Khay cáp (Cable Tray)',
  UPVC_CONDUIT: 'Ống luồn uPVC / Thép nổi-âm',
  NONE: 'Đi nổi trực tiếp (kẹp giữ cáp)',
} as const;

export const INSTALLATION_METHOD_LABELS: Record<InstallationMethod, string> = {
  A1: 'A1 — Luồn ống trong tường cách nhiệt',
  B1: 'B1 — Cáp 1 lõi trong ống nổi',
  B2: 'B2 — Cáp nhiều lõi trong ống/máng kín',
  C: 'C — Đi nổi trực tiếp trên tường/trần',
  D: 'D — Chôn ngầm trong đất / ống ngầm',
  E: 'E — Trên thang/khay cáp thoáng (nhiều lõi)',
  F: 'F — Trên thang cáp thoáng (1 lõi chụm)',
};

export const LOAD_CATEGORY_LABELS: Record<LoadCategory, string> = {
  MOTOR: 'Động cơ / Máy sản xuất',
  HVAC: 'Điều hòa / Thông gió (HVAC)',
  LIGHTING: 'Chiếu sáng',
  SOCKET: 'Ổ cắm / Văn phòng',
  FIRE_PUMP: 'Bơm PCCC',
  SMOKE_FAN: 'Quạt hút khói / tăng áp (PCCC)',
  OTHER: 'Phụ tải khác',
};

/** Hệ số hiệu chỉnh nhiệt độ môi trường K1 theo IEC 60364-5-52 */
export function getTempFactorK1(
  ambientTempC: number,
  insulation: InsulationType,
  method: InstallationMethod
): number {
  // Phương pháp D (chôn đất) dùng tham chiếu 20°C
  if (method === 'D') {
    if (insulation === 'XLPE') {
      if (ambientTempC <= 20) return 1.0;
      if (ambientTempC <= 25) return 0.96;
      if (ambientTempC <= 30) return 0.93;
      if (ambientTempC <= 35) return 0.89;
      if (ambientTempC <= 40) return 0.85;
      return 0.8;
    } else {
      if (ambientTempC <= 20) return 1.0;
      if (ambientTempC <= 25) return 0.95;
      if (ambientTempC <= 30) return 0.89;
      if (ambientTempC <= 35) return 0.84;
      if (ambientTempC <= 40) return 0.77;
      return 0.71;
    }
  }

  // Không khí tham chiếu 30°C
  if (insulation === 'XLPE') {
    if (ambientTempC <= 25) return 1.04;
    if (ambientTempC <= 30) return 1.0;
    if (ambientTempC <= 35) return 0.96;
    if (ambientTempC <= 40) return 0.91;
    if (ambientTempC <= 45) return 0.87;
    return 0.82;
  } else {
    if (ambientTempC <= 25) return 1.03;
    if (ambientTempC <= 30) return 1.0;
    if (ambientTempC <= 35) return 0.94;
    if (ambientTempC <= 40) return 0.87;
    if (ambientTempC <= 45) return 0.79;
    return 0.71;
  }
}

/** Hệ số hiệu chỉnh nhóm cáp đi chung K2 theo IEC 60364-5-52 */
export function getGroupingFactorK2(
  circuits: number,
  method: InstallationMethod
): number {
  const n = Math.max(1, Math.min(6, Math.round(circuits)));
  if (method === 'E' || method === 'F') {
    const factors = [1.0, 0.88, 0.82, 0.79, 0.77, 0.75];
    return factors[n - 1];
  }
  if (method === 'D') {
    const factors = [1.0, 0.85, 0.75, 0.7, 0.65, 0.6];
    return factors[n - 1];
  }
  const factors = [1.0, 0.8, 0.7, 0.65, 0.6, 0.57];
  return factors[n - 1];
}

/** Lấy điện trở R (Ohm/km) và dòng cơ bản I_z0 (A) từ bảng tra */
export function getCableRowElectrical(
  row: CableTableRow,
  material: ConductorMaterial,
  insulation: InsulationType,
  method: InstallationMethod,
  isSinglePhase: boolean
): { rOhmKm: number; xOhmKm: number; iz0: number } {
  let rOhmKm = row.rCuXlpe;
  if (material === 'Cu' && insulation === 'PVC') rOhmKm = row.rCuPvc;
  if (material === 'Al' && insulation === 'XLPE') rOhmKm = row.rAlXlpe;
  if (material === 'Al' && insulation === 'PVC') rOhmKm = row.rAlPvc;

  let iz0 = row.iz0CuXlpe[method];
  // Quy đổi từ Cu/XLPE sang PVC (~0.82) và Al (~0.78) theo IEC 60364-5-52
  if (insulation === 'PVC') iz0 *= 0.82;
  if (material === 'Al') iz0 *= 0.78;
  // Cáp 2 lõi mang tải (1 pha) có khả năng tản nhiệt cao hơn 3 lõi ~12%
  if (isSinglePhase) iz0 *= 1.12;

  return {
    rOhmKm,
    xOhmKm: row.xOhmKm,
    iz0: Math.round(iz0),
  };
}

/** Hằng số ổn định nhiệt k theo IEC 60364-4-43 */
export function getThermalConstantK(
  material: ConductorMaterial,
  insulation: InsulationType
): number {
  if (material === 'Cu') {
    return insulation === 'XLPE' ? 143 : 115;
  }
  return insulation === 'XLPE' ? 94 : 76;
}

export const BREAKER_BRAND_LABELS: Record<BreakerBrand, string> = {
  SCHNEIDER: 'Schneider Electric',
  MITSUBISHI: 'Mitsubishi Electric',
  LS: 'LS Electric',
  ABB: 'ABB',
  SIEMENS: 'Siemens',
  CHINT: 'CHINT',
};

export const BREAKER_BRAND_SHORT: Record<BreakerBrand, string> = {
  SCHNEIDER: 'Schneider',
  MITSUBISHI: 'Mitsubishi',
  LS: 'LS',
  ABB: 'ABB',
  SIEMENS: 'Siemens',
  CHINT: 'CHINT',
};

/**
 * Tra cứu dòng sản phẩm & mã tham chiếu thực tế theo Hãng, Loại CB, In (A) và Icu (kA)
 */
export function resolveEquipmentModel(
  brand: BreakerBrand,
  type: BreakerType,
  inA: number,
  icuKa: number
): string {
  switch (brand) {
    case 'SCHNEIDER': {
      if (type === 'ACB') {
        return inA > 4000
          ? 'MasterPact MTZ3'
          : inA >= 1600
          ? 'MasterPact MTZ2'
          : icuKa >= 50
            ? 'MasterPact MTZ1'
            : 'EasyPact MVS';
      }
      if (type === 'MCCB') {
        if (inA > 630) return 'ComPacT NS800–1600';
        if (inA > 250) return 'ComPacT NSX400/630';
        return icuKa >= 36 ? 'ComPacT NSX100–250' : 'EasyPact CVS100–250';
      }
      return icuKa >= 10 ? 'Acti9 iC60H' : 'Acti9 iC60N';
    }

    case 'MITSUBISHI': {
      if (type === 'ACB') {
        return inA > 4000 ? 'AE5000/6300-SW' : inA >= 2000 ? 'AE2000–4000-SW' : 'AE630–1600-SW';
      }
      if (type === 'MCCB') {
        if (inA > 630) return 'NF800–1600-SDW';
        if (inA > 250) return 'NF400/630-SW';
        if (inA > 125) return 'NF250-SV';
        return icuKa >= 36 ? 'NF125-SV' : 'NF125-CV';
      }
      return icuKa >= 10 ? 'BH-D10' : 'BH-D6';
    }

    case 'LS': {
      if (type === 'ACB') {
        return inA >= 2000 ? 'Susol AN-D / AS-D (≥2000A)' : 'Metasol AN / Susol AS';
      }
      if (type === 'MCCB') {
        if (inA > 800) return 'Susol TS1000–1600';
        if (inA > 400) return 'Metasol ABS603c / ABS803c';
        if (inA > 250) return 'Metasol ABS403c';
        if (inA > 125) return 'Metasol ABS203c';
        return 'Metasol ABS103c';
      }
      return icuKa >= 10 ? 'BKH (10kA)' : 'BKN (6kA)';
    }

    case 'ABB': {
      if (type === 'ACB') {
        // Emax 2: E1.2 ≤ 1600A · E2.2 ≤ 2500A · E4.2 ≤ 4000A · E6.2 ≤ 6300A (đều có 3P / 4P)
        return inA > 4000 ? 'Emax 2 E6.2' : inA > 2500 ? 'Emax 2 E4.2' : inA > 1600 ? 'Emax 2 E2.2' : 'Emax 2 (E1.2 / E2.2)';
      }
      if (type === 'MCCB') {
        if (inA > 630) return 'Tmax XT7';
        if (inA > 250) return 'Tmax XT5';
        if (inA > 160) return 'Tmax XT3 / XT4';
        return 'Tmax XT1 / XT2';
      }
      return icuKa >= 15
        ? 'System pro M S200P'
        : icuKa >= 10
          ? 'System pro M S200M'
          : 'System pro M S200';
    }

    case 'SIEMENS': {
      if (type === 'ACB') {
        return 'SENTRON 3WA / 3WL';
      }
      if (type === 'MCCB') {
        if (inA > 630) return 'SENTRON 3VA2 (800–1250A)';
        if (inA > 250) return 'SENTRON 3VA2 (400/630A)';
        return icuKa >= 36 ? 'SENTRON 3VA2 (160/250A)' : 'SENTRON 3VA1';
      }
      return icuKa >= 15
        ? 'SENTRON 5SY7'
        : icuKa >= 10
          ? 'SENTRON 5SY4'
          : 'SENTRON 5SY6';
    }

    case 'CHINT': {
      if (type === 'ACB') {
        return 'NXA / NA8G Series';
      }
      if (type === 'MCCB') {
        if (inA > 630) return 'NXM-800H / 1600H';
        if (inA > 250) return 'NXM-400S / 630S';
        return 'NXM-125S / 250S';
      }
      return icuKa >= 10 ? 'NXB-63H (10kA)' : 'NXB-63 (6kA)';
    }
  }
}

/**
 * Model thiết bị chống dòng rò theo hãng.
 * RCBO (IEC 61009-1) cho lộ MCB ≤ 63A; lộ MCCB dùng khối RCD gắn kèm (IEC 60947-2 Annex B).
 */
export function resolveRcdModel(brand: BreakerBrand, device: 'RCBO' | 'MCCB+RCD'): string {
  if (device === 'RCBO') {
    switch (brand) {
      case 'SCHNEIDER':
        return 'Acti9 iC60 RCBO';
      case 'MITSUBISHI':
        return 'BV-D (RCBO)';
      case 'LS':
        return 'RKP (RCBO)';
      case 'ABB':
        return 'DS201 / DS203NC';
      case 'SIEMENS':
        return '5SU1 (RCBO)';
      case 'CHINT':
        return 'NB1L (RCBO)';
    }
  }
  switch (brand) {
    case 'SCHNEIDER':
      return 'Vigi MH (ComPacT NSX)';
    case 'MITSUBISHI':
      return 'NV-SV/SW (ELCB)';
    case 'LS':
      return 'Metasol EBS (ELCB)';
    case 'ABB':
      return 'RC Inst / RC Sel (Tmax XT)';
    case 'SIEMENS':
      return '3VA RCD820';
    case 'CHINT':
      return 'NM1LE (ELCB)';
  }
  return 'RCD 30mA';
}


/** Cỡ khung ACB thông dụng (A) — dòng chỉnh định In nhỏ hơn khung bằng bộ cắt điện tử */
export const ACB_FRAME_RATINGS_A = [630, 800, 1000, 1250, 1600, 2000, 2500, 3200, 4000, 5000, 6300];
