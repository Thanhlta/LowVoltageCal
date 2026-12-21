export type LoadCategory =
  | 'MOTOR'
  | 'LIGHTING'
  | 'SOCKET'
  | 'HVAC'
  | 'FIRE_PUMP'
  | 'SMOKE_FAN'
  | 'OTHER';

/** Chế độ vận hành: Bình thường / Cháy / Mất lưới (engine/operatingModes.ts) */
export type OperatingMode = 'NORMAL' | 'FIRE' | 'GRID_LOSS';
/** Vai trò phụ tải trong các chế độ vận hành */
export type LoadModeRole = 'NORMAL' | 'PRIORITY' | 'FIRE' | 'ALWAYS';

/** Tổng tải của một chế độ */
export interface ModeLoad {
  pKw: number;
  qKvar: number;
  sKva: number;
  cosPhi: number;
}

export type FireShuntTripMode = 'AUTO' | 'ON' | 'OFF';

/**
 * Bộ khởi động / điều khiển trên lộ động cơ hoặc máy sản xuất (vẽ ô dưới CB trong sơ đồ DXF):
 * DOL trực tiếp · SD sao–tam giác · VFD biến tần · SOFT khởi động mềm · TPR điều khiển thyristor (gia nhiệt).
 */
export type MotorStarter = 'DOL' | 'SD' | 'VFD' | 'SOFT' | 'TPR';

/**
 * Relay bảo vệ đầu vào tủ nhánh: AUTO (MDB / CB tổng ACB → OC/EF, tủ DB → không) · NONE ·
 * ELR relay dòng rò qua ZCT · OCEF relay OC/EF – OV/UV/PF qua PCT.
 */
export type IncomerRelayMode = 'AUTO' | 'NONE' | 'ELR' | 'OCEF';

export type PhaseConfig = '3P' | '1P_L1' | '1P_L2' | '1P_L3';

export type ConductorMaterial = 'Cu' | 'Al';

export type InsulationType = 'XLPE' | 'PVC';

export type InstallationMethod = 'A1' | 'B1' | 'B2' | 'C' | 'D' | 'E' | 'F';

export type BreakerType = 'ACB' | 'MCCB' | 'MCB';

export type BreakerCurve = 'B' | 'C' | 'D' | 'TM' | 'ELEC';

export type BreakerBrand =
  | 'SCHNEIDER'
  | 'MITSUBISHI'
  | 'LS'
  | 'ABB'
  | 'SIEMENS'
  | 'CHINT';

export type CheckStatus = 'PASS' | 'WARNING' | 'FAIL';

export type RacewayType = 'AUTO' | 'HDPE' | 'CABLE_TRAY' | 'UPVC_CONDUIT' | 'NONE';

export type ResolvedRacewayKind = 'HDPE' | 'CABLE_TRAY' | 'UPVC_CONDUIT' | 'NONE';

export interface RacewayInput {
  type: RacewayType;
  autoSelect: boolean;
  /** Kích thước chọn thủ công: Đường kính ngoài DN HDPE/uPVC (mm) hoặc Chiều rộng thang cáp (mm) */
  manualSizeMm?: number;
  /** Chiều cao thành thang cáp (50 / 75 / 100 mm) */
  trayHeightMm?: 50 | 75 | 100;
  /** Số sợi cáp luồn chung 1 ống HDPE/uPVC (mặc định 1 sợi/ống) */
  cablesPerConduit?: number;
  /** Tỷ lệ dự phòng không gian trên thang cáp (%) — mặc định 25% */
  sparePercent?: number;
  /** Rải 1 lớp tản nhiệt trên thang cáp */
  singleLayerOnTray?: boolean;
}

export interface CableInput {
  material: ConductorMaterial;
  insulation: InsulationType;
  method: InstallationMethod;
  lengthM: number;
  ambientTempC: number;
  groupingCircuits: number;
  autoSelect: boolean;
  /** Số sợi cáp / pha cố định khi tự chọn tiết diện (0 hoặc undefined = tự động tối ưu) */
  preferredRuns?: number;
  manualSectionMm2: number;
  /** Tiết diện tổng tối thiểu (mm² × số sợi) khi tự chọn — do "Tự động khắc phục" đặt để giảm sụt áp cấp dưới */
  minTotalSectionMm2?: number;
  manualRuns: number;
  /** Phương án ống HDPE ngầm / thang cáp / ống luồn cho lộ cáp này */
  raceway?: RacewayInput;
  /** Dây dẫn: cáp (mặc định) hoặc thanh dẫn busway (chỉ lộ 3 pha) — tùy chọn cho lộ dòng lớn */
  conductor?: 'CABLE' | 'BUSWAY';
  /** Cấp dòng busway chọn tay (A), dùng khi autoSelect = false */
  buswayRatingA?: number;
  /**
   * Busway chống cháy (Fire Rated Busway — duy trì cấp điện khi cháy, IEC 60331 / BS 6387 CWZ):
   * AUTO (mặc định) = tự dùng loại chống cháy khi lộ cấp tải PCCC / luôn chạy khi cháy; ON = luôn; OFF = busway thường.
   */
  buswayFireRated?: 'AUTO' | 'ON' | 'OFF';
}

export interface BreakerInput {
  autoSelect: boolean;
  brand?: BreakerBrand | 'PROJECT_DEFAULT';
  type: BreakerType;
  curve: BreakerCurve;
  manualInA: number;
  manualIcuKa: number;
  poles: '3P' | '4P' | '1P' | '2P';
  /**
   * Chống dòng rò (RCD 30mA): AUTO = bắt buộc cho lộ ổ cắm (IEC 60364-4-41 §411.3.3 / TCVN 7447-4-41),
   * ON = luôn lắp, OFF = không lắp. MCB → RCBO; MCCB → MCCB + khối RCD (Vigi).
   */
  rcdMode?: RcdMode;
  /**
   * Bộ cắt điện tử (curve ELEC — ACB, MCCB Micrologic…): ngưỡng ngắn mạch có trễ Isd = isdMultiple × Ir.
   * Không đặt → 8. Giới hạn 1.5–10 (dải chỉnh thông dụng). Thời gian trễ tsd ≤ 0,4 s.
   */
  isdMultiple?: number;
}

export type RcdMode = 'AUTO' | 'ON' | 'OFF';

/** Thiết bị chống dòng rò đã chọn cho lộ */
export interface RcdResult {
  device: 'RCBO' | 'MCCB+RCD';
  /** Dòng rò định mức IΔn (mA) */
  idnMa: number;
  /** Loại RCD theo IEC 61008/61009 */
  rcdType: 'A' | 'AC';
  /** Model gợi ý theo hãng */
  model: string;
  reason: string;
}

export type LpsClass = 'I' | 'II' | 'III' | 'IV';

/** Chọn SPD cho tủ: AUTO theo vị trí tủ & hệ thống chống sét; NONE = không lắp */
export type SpdMode = 'AUTO' | 'NONE' | 'T1_T2' | 'T2' | 'T3';

/** Kết quả chọn SPD tại một tủ */
export interface SpdResult {
  type: 'T1+T2' | 'T2' | 'T3';
  /** false = tùy chọn (đã nằm trong vùng bảo vệ của SPD cấp trên) */
  required: boolean;
  reason: string;
  poles: '3P+N';
  /** Điện áp làm việc liên tục Uc (V) */
  ucV: number;
  /** Dòng xung sét Iimp 10/350µs mỗi cực (kA) — chỉ Type 1 */
  iimpKa: number | null;
  /** Dòng phóng danh định In 8/20µs (kA) */
  inKa: number;
  imaxKa: number;
  /** Mức bảo vệ điện áp Up tối đa (kV) */
  upKv: number;
  backupInA: number;
  backupIcuKa: number;
  backupLabel: string;
  earthConductorMm2: number;
  label: string;
  notes: string[];
}

/** Cấp nút: MSB (tủ tổng) → MDB (tủ phân phối chính, tùy chọn) → DB (tủ nhánh) → LOAD (phụ tải) */
export type NodeKind = 'MSB' | 'MDB' | 'DB' | 'LOAD';

export interface DistributionNode {
  id: string;
  code: string;
  name: string;
  kind: NodeKind;
  category?: LoadCategory;
  phase: PhaseConfig;
  /** Công suất đặt (kW) cho lộ tải */
  ratedPowerKw: number;
  /** Hiệu suất động cơ (0.7 - 1.0) */
  efficiency: number;
  /** Hệ số sử dụng Ksd (cho tải) hoặc hệ số đồng thời Kdt (cho tủ) */
  demandFactor: number;
  /**
   * Hệ số dự phòng chọn CB Kat: In ≥ Kat × Ib (mặc định 1.25 cho tải 1P/động cơ, 1.20 cho tủ & tải khác).
   * KHÔNG nhân vào Ib — Ib, sụt áp và dòng pha luôn là giá trị tính toán thực.
   */
  safetyFactor?: number;
  /** Hệ số công suất cos phi */
  cosPhi: number;
  /** Phụ tải ưu tiên được cấp điện khi chạy máy phát điện */
  priorityLoad?: boolean;
  /** Vai trò trong các chế độ vận hành (mặc định suy từ nhóm tải / tích ưu tiên / tủ cha) */
  modeRole?: LoadModeRole;
  /** Tích tay hoạt động theo từng chế độ (ghi đè vai trò) */
  modeOverride?: Partial<Record<OperatingMode, boolean>>;
  /**
   * Đồng hồ đa năng (MM, qua 3xMCT) giám sát điện năng gửi về BMS cho lộ này.
   * true = có, false = không, bỏ trống = mặc định (lộ ≥ 63A của tủ MSB).
   */
  bmsMeter?: boolean;
  /** Cuộn cắt Shunt Trip theo báo cháy cho lộ này: AUTO (mặc định) / ON / OFF */
  fireShuntTripMode?: FireShuntTripMode;
  /** Bộ khởi động (chỉ cho phụ tải nhóm động cơ / máy sản xuất); bỏ trống = không vẽ */
  starter?: MotorStarter;
  /** Relay bảo vệ đầu vào tủ nhánh MDB/DB (vẽ trong sơ đồ nguyên lý); bỏ trống = AUTO */
  incomerRelay?: IncomerRelayMode;
  /** Chống sét lan truyền tại tủ (chỉ áp dụng cho tủ, mặc định AUTO) */
  spdMode?: SpdMode;
  /** Cấu hình thanh cái tổng (dành cho tủ MSB) */
  busbar?: BusbarInput;
  /** Cấu hình bộ lưu điện UPS dự phòng cho tủ điện (DB / MSB) */
  ups?: UpsConfig;
  cable: CableInput;
  breaker: BreakerInput;
  children: DistributionNode[];
}

export interface BusbarInput {
  autoSelect: boolean;
  manualRatedA: number;
  material: ConductorMaterial;
  poles?: '3P+N+PE' | '3P+PE';
}

export type UpsRedundancyMode = 'N' | 'N_PLUS_1';

export type UpsPhaseMode = '3P_3P' | '3P_1P' | '1P_1P';

export interface UpsConfig {
  enabled: boolean;
  autoSelect: boolean;
  /** Cấu hình dự phòng: N (độc lập/song song) hoặc N+1 (dư 1 bộ) */
  redundancy: UpsRedundancyMode;
  /** Kiểu pha vào/ra của UPS (3/3, 3/1, 1/1) */
  phaseMode: UpsPhaseMode;
  /** Số bộ UPS hoạt động tải chính (tổng lắp đặt = active + 1 nếu N+1) */
  parallelActiveCount: number;
  /** Công suất định mức mỗi bộ UPS khi chọn thủ công (kVA) */
  unitKva: number;
  /** Hệ số công suất đầu ra UPS (cos phi output, thường 0.9 hoặc 1.0) */
  outputPf: number;
  /** Hệ số dự phòng tải & mở rộng (mặc định 1.25 = tải tối đa 80%) */
  reserveFactor: number;
  /** Thời gian lưu điện ắc quy yêu cầu (phút) */
  autonomyMinutes: number;
  /** Hiệu suất chuyển đổi Online Double-Conversion (0.90 - 0.97) */
  efficiency: number;
  /** Hệ số dòng nạp ắc quy đầu vào chỉnh lưu (mặc định 1.15) */
  batteryChargeFactor: number;
  /** Trang bị tủ Bypass bảo trì ngoài (Maintenance Bypass Switch) */
  hasMaintenanceBypass: boolean;
}

export interface TransformerSpec {
  kva: number;
  ukPercent: number;
  p0Watts: number;
  pkWatts: number;
}

export interface TransformerConfig {
  name: string;
  type: 'OIL' | 'DRY';
  kva: number;
  ukPercent: number;
  p0Watts: number;
  pkWatts: number;
  /** Công suất ngắn mạch lưới trung thế 22kV (MVA) */
  gridShortCircuitMva: number;
  /** Đường dây/thanh cái từ MBA tới tủ tổng MSB */
  feederCable: CableInput;
  mainBreaker: BreakerInput;
  /** Relay bảo vệ đầu vào MBA trên bản vẽ (mặc định cả EF/OC và UV/OV) */
  incomerRelays?: ProtectionRelaySet;
}

export interface CapacitorConfig {
  enabled: boolean;
  targetCosPhi: number;
  stepSizeKvar: number;
  detunedReactor: 'NONE' | '7_PERCENT' | '14_PERCENT';
  manualSteps?: number;
}

export type GeneratorOperationMode = 'PRIORITY_ONLY' | 'ALL_LOADS';

export type AtsInterlockType = 'ATS_4P' | 'ATS_3P' | 'ACB_INTERLOCK';

/** Relay bảo vệ đầu vào (MBA / MPĐ / tủ hòa): EF/OC (chạm đất / quá dòng), UV/OV (thấp / quá áp) hoặc cả hai */
export type ProtectionRelaySet = 'EF_OC' | 'UV_OV' | 'BOTH';

export interface GeneratorConfig {
  enabled: boolean;
  name: string;
  /** Số tổ máy phát điện (n >= 2 tự động yêu cầu Tủ hòa đồng bộ) */
  unitCount: number;
  /** Công suất định mức mỗi tổ máy phát (kVA) */
  unitKva: number;
  /** Hệ số công suất định mức máy phát (mặc định 0.8) */
  powerFactor: number;
  /** Điện kháng quá độ dưới ngưỡng X''d (%) để tính ngắn mạch máy phát */
  xdPrimePercent: number;
  /** Chế độ cấp tải khi mất điện lưới */
  operationMode: GeneratorOperationMode;
  /** Cơ cấu chuyển nguồn tự động ATS */
  atsInterlockType: AtsInterlockType;
  /** Relay bảo vệ đầu vào MPĐ tại MSB (mặc định cả EF/OC và UV/OV) */
  incomerRelays?: ProtectionRelaySet;
  /** Mã tủ hòa đồng bộ (khi có >= 2 máy phát) */
  syncPanelCode: string;
  /** Chiều dài cáp từ MPĐ / Tủ hòa đến ATS/MSB (m) */
  cableLengthM: number;
  /** Tự động chọn công suất máy phát theo phụ tải yêu cầu */
  autoSelect: boolean;
  /**
   * Cáp từ đầu cực MPĐ đến ATS/MSB (hoặc đến tủ hòa đồng bộ khi ≥ 2 tổ máy).
   * Bỏ trống → Cu/XLPE trên thang cáp (E), 35°C, tự chọn tiết diện; chiều dài lấy từ cableLengthM.
   */
  cable?: CableInput;
  /** Sụt áp cho phép trên cáp MPĐ (%) — mặc định 2.5% */
  cableMaxDropPercent?: number;
  /** Bộ cắt CB máy phát: TM = nhiệt-từ (mặc định), LSI = điện tử chỉnh được Isd */
  breakerTripUnit?: 'TM' | 'LSI';
  /** Ngưỡng cắt ngắn hạn Isd (×In) khi dùng bộ cắt LSI */
  lsiIsdMultiple?: number;
  /** Kích từ MPĐ: SHUNT (mặc định, dòng ngắn mạch suy giảm nhanh) hoặc PMG/AREP (duy trì ~3×Ir) */
  excitation?: 'SHUNT' | 'PMG_AREP';
  /**
   * Tách thanh cái MSB thành 2 phân đoạn nối bằng ACB liên lạc (bus coupler), theo bản vẽ mẫu:
   * phân đoạn ƯU TIÊN có ACB MBA + ACB MPĐ + lộ được tích "Tải ưu tiên"; phân đoạn KHÔNG ưu tiên
   * nối qua ACB liên lạc. Có lưới: ACB liên lạc đóng; mất lưới (MPĐ chạy) hoặc báo cháy: mở.
   * Bật tùy chọn này thì MPĐ chạy chế độ tải ưu tiên.
   */
  priorityBusSplit?: boolean;
  /**
   * (Khi đã tách thanh cái ưu tiên) tách thêm phân đoạn PCCC: ACB MBA + ACB MPĐ + lộ có tải chạy khi cháy
   * nằm giữa; phân đoạn ƯU TIÊN (tải ưu tiên không chạy khi cháy) nối qua ACB.4 có cuộn cắt ST —
   * báo cháy thì ACB.4 mở, nguồn (MBA / MPĐ) chỉ còn cấp tải PCCC.
   */
  fireBusSplit?: boolean;
  /**
   * (Nội bộ — engine tự đặt khi MSB thuộc Tủ hòa đồng bộ dùng chung, không lưu dự án)
   * Mã tủ SYNC dùng chung; dòng lớn nhất của lộ SYNC → MSB này; chiều dài cáp lộ đó.
   */
  sharedSyncCode?: string;
  syncOutputCurrentA?: number;
  syncOutputCableLengthM?: number;
  /** Dây dẫn MPĐ → ATS / tủ hòa: cáp (mặc định) hoặc busway (tự chọn cỡ) */
  unitConductor?: 'CABLE' | 'BUSWAY';
  /** Dây dẫn tủ hòa SYNC → ATS / MSB: cáp (mặc định) hoặc busway */
  syncConductor?: 'CABLE' | 'BUSWAY';
}

/** Lộ ra tủ SYNC dùng chung → một MSB thành viên */
export interface SharedSyncMember {
  msbId: string;
  /** Chiều dài lộ SYNC → MSB (m) */
  cableLengthM: number;
  /** Cáp (mặc định) hoặc busway */
  conductor?: 'CABLE' | 'BUSWAY';
}

/**
 * Tủ hòa đồng bộ (SYNC) dùng chung cho 2 MSB trở lên: n tổ MPĐ hòa lên thanh cái SYNC, mỗi MSB một lộ ra.
 * MPĐ chỉ cấp tải ưu tiên + tải luôn chạy + PCCC của từng MSB (tải không ưu tiên không tính, không dự phòng).
 */
export interface SharedSyncConfig {
  enabled: boolean;
  code: string;
  /** Các MSB dùng chung tủ SYNC (≥ 2) */
  members?: SharedSyncMember[];
  unitCount: number;
  unitKva: number;
  autoSelect: boolean;
  /** Dây dẫn tổ máy → SYNC: cáp (mặc định) hoặc busway */
  unitConductor?: 'CABLE' | 'BUSWAY';
  /** Relay bảo vệ các CB đầu vào / lộ ra tủ hòa (mặc định EF/OC) */
  relays?: ProtectionRelaySet;
  /** @deprecated cấu hình cũ 2 MSB (ưu tiên / không ưu tiên) — tự chuyển sang members */
  priorityMsbId?: string;
  /** @deprecated */
  nonPriorityMsbId?: string;
  /** @deprecated không còn dùng: MPĐ không cấp tải không ưu tiên */
  nonPriorityOnGridLoss?: boolean;
  /** @deprecated */
  priorityCableLengthM?: number;
  /** @deprecated */
  nonPriorityCableLengthM?: number;
  /** @deprecated */
  priorityConductor?: 'CABLE' | 'BUSWAY';
  /** @deprecated */
  nonPriorityConductor?: 'CABLE' | 'BUSWAY';
}

export interface SharedSyncScenario {
  key: 'GRID_LOSS' | 'FIRE';
  label: string;
  /** Tải thiết kế (ưu tiên + luôn chạy, hoặc PCCC) qua từng lộ ra (đã nhân dự phòng phát triển) */
  perMsb: { msbId: string; msbCode: string; kva: number }[];
  totalKw: number;
  totalKva: number;
  /** Cỡ tổ máy cần nếu thiết kế theo riêng kịch bản này */
  unitKvaNeeded: number;
  /** Cỡ lớn nhất vẫn không đủ với số tổ đã chọn → số tổ cần (cỡ lớn nhất, mang tải ≤ 80%) */
  unitCountAtMax?: number;
}

export interface SharedSyncOutput {
  msbId: string;
  msbCode: string;
  maxCurrentA: number;
  /** Trạng thái vận hành mà lộ đóng */
  energizedIn: string[];
  breakerLabel: string;
  cableLabel: string;
  cableLengthM: number;
  atsLabel: string;
}

export interface SharedSyncCalculation {
  code: string;
  /** Relay bảo vệ các CB tủ hòa */
  relays: ProtectionRelaySet;
  memberMsbCodes: string[];
  scenarios: SharedSyncScenario[];
  governingCase: SharedSyncScenario['key'];
  requiredKw: number;
  requiredKva: number;
  unitCount: number;
  unitKva: number;
  recommendedUnitKva: number;
  totalGenKva: number;
  loadingPercent: number;
  ratedCurrentPerUnitA: number;
  unitBreakerLabel: string;
  unitCableLabel: string;
  ik3TotalKa: number;
  outputs: SharedSyncOutput[];
  /** Trạng thái chung: lỗi riêng tủ SYNC + lỗi cáp / CB tổ máy và lộ ra SYNC tính trong các MSB */
  status: CheckStatus;
  issues: CheckIssue[];
  /** Lỗi cáp / CB tổ máy và lộ ra SYNC → MSB (đã tính trong MPĐ của từng MSB, hiện lại ở tủ SYNC) */
  memberIssues?: CheckIssue[];
}

/** ACB liên lạc giữa phân đoạn không ưu tiên và phân đoạn ưu tiên của MSB */
export interface PriorityBusCouplerCalculation {
  /** Mã các lộ ra của MSB nằm ở phân đoạn ưu tiên */
  priorityLineCodes: string[];
  /** Ptt / Stt / Ib phân đoạn ưu tiên (đã nhân Kdt MSB) */
  priorityKw: number;
  priorityKva: number;
  priorityCurrentA: number;
  /** Ptt / Ib phân đoạn không ưu tiên (đã nhân Kdt MSB) — ACB liên lạc chọn theo Ib này */
  nonPriorityKw: number;
  nonPriorityCurrentA: number;
  breakerInA: number;
  breakerFrameA: number;
  breakerIcuKa: number;
  breakerModel: string;
  label: string;
}

/** ACB.4 cắt phân đoạn ưu tiên khi báo cháy (khi bật fireBusSplit) */
export interface FireBusCouplerCalculation {
  /** Lộ ra của MSB ở phân đoạn PCCC (có tải chạy khi cháy) — cùng phân đoạn với ACB MBA / MPĐ */
  fireLineIds: string[];
  fireLineCodes: string[];
  /** Lộ ra ở phân đoạn ưu tiên (chỉ tải ưu tiên, không chạy khi cháy) — cắt bằng ACB.4 */
  priorityLineIds: string[];
  priorityLineCodes: string[];
  /** Ptt / Ib phân đoạn ưu tiên (chế độ Bình thường, đã nhân Kdt MSB) — ACB.4 chọn theo Ib này */
  priorityKw: number;
  priorityCurrentA: number;
  breakerInA: number;
  breakerFrameA: number;
  breakerIcuKa: number;
  breakerModel: string;
  label: string;
  /**
   * MSB không có lộ không ưu tiên → gộp 1 ACB liên lạc (ACB.3, mở khi báo cháy, đóng khi mất lưới):
   * [tủ bù + lộ ưu tiên] ─ ACB.3 ─ [lộ PCCC + ACB MBA + ACB MPĐ]. Không cần ACB.4.
   */
  merged?: boolean;
}

/** Một tủ phân phối tổng MSB (kèm Tủ bù & Nguồn dự phòng MPĐ/ATS riêng nếu có) */
export interface MsbUnit {
  id: string;
  rootMsb: DistributionNode;
  capacitor: CapacitorConfig;
  generator: GeneratorConfig;
}

/** Một Trạm biến áp 22kV/0.4kV (có thể cấp cho 1 hoặc nhiều tủ MSB) */
export interface SubstationUnit {
  id: string;
  code: string;
  name: string;
  transformer: TransformerConfig;
  msbs: MsbUnit[];
}

export interface ProjectSettings {
  voltageLineV: number; // 400V
  voltagePhaseV: number; // 230V
  maxDropPowerPercent: number; // 5%
  maxDropLightingPercent: number; // 3%
  /**
   * Bỏ qua kiểm tra sụt áp các lộ cuối chiếu sáng / ổ cắm: chọn cáp theo Iz + ổn định nhiệt,
   * không báo lỗi ΔU, tuyến cấp trên không chừa ngân sách ΔU cho các lộ này (vẫn tính ΔU để tham khảo).
   */
  skipDropLightingSocket?: boolean;
  standardLabel: string;
  breakerBrand?: BreakerBrand;
  /** Tính chọn chống sét lan truyền SPD cho các tủ (mặc định bật) */
  spdEnabled?: boolean;
  /** Công trình có hệ thống chống sét đánh thẳng (kim / lưới thu sét) → MSB dùng SPD Type 1+2 */
  hasExternalLps?: boolean;
  /** Cấp bảo vệ chống sét LPL theo IEC 62305 (mặc định III) */
  lpsClass?: LpsClass;
  /** Tính chọn cuộn cắt Shunt Trip theo tín hiệu báo cháy (mặc định bật) */
  fireShuntTripEnabled?: boolean;
  /** Dự phòng phát triển phụ tải (%) khi chọn MBA và MPĐ (VD 20%). Không áp cho tải PCCC */
  developmentReservePercent?: number;
  /**
   * Kịch bản cháy: PCCC_ONLY = chỉ tải PCCC (+ luôn hoạt động) chạy;
   * KEEP_ESSENTIAL = cắt HVAC, tải ưu tiên khác vẫn chạy (KB2b bảng phụ tải V5)
   */
  fireScenario?: 'PCCC_ONLY' | 'KEEP_ESSENTIAL';
  /**
   * Hệ số an toàn Kat mặc định khi chọn CB (In ≥ Kat × Ib) cho lộ KHÔNG nhập Kat riêng.
   * Không đặt → 1.00 tải thường / 1.25 động cơ–HVAC–bơm–quạt / 1.10 tủ (quyết định thiết kế 16/12/2026).
   */
  katLoad?: number;
  katMotor?: number;
  katPanel?: number;
  /**
   * Tối ưu CB tủ (phương án A): khi cấp chuẩn chọn theo Kat × Ib dư > 15% thì hạ 1 cấp
   * nếu cấp dưới vẫn ≥ Kat tối thiểu × Ib (và ≥ CB các lộ ra). Không đặt → bật.
   */
  cbDownsizeEnabled?: boolean;
  /** Kat tối thiểu của tủ khi hạ cấp CB (mặc định 1.00 — IEC 60364: Ib ≤ In) */
  katPanelMin?: number;
  /**
   * CB điện tử chỉnh Ir (phương án B): ACB / MCCB điện tử tự chỉnh Ir sát Kat × Ib (bước 0,05 In),
   * cáp và kiểm tra quá tải theo Ir; MCCB tủ ≥ 400A tự dùng bộ cắt điện tử. Không đặt → bật.
   */
  cbElectronicIrEnabled?: boolean;
}

export interface Project {
  id: string;
  name: string;
  location: string;
  clientName?: string;
  designFirm?: string;
  logoDataUrl?: string;
  engineer: string;
  updatedAt: string;
  settings: ProjectSettings;
  /** Khóa liên động ACB liên lạc thanh cái 0.4kV giữa các trạm/MSB kề nhau (N.O.) */
  busCouplerEnabled?: boolean;
  /** Danh sách Trạm biến áp & các tủ MSB thuộc dự án */
  substations?: SubstationUnit[];
  /** Tủ hòa đồng bộ dùng chung cho 2 MSB */
  sharedSync?: SharedSyncConfig;
  /** Trường tương thích ngược với cấu trúc 1 trạm - 1 MSB */
  transformer: TransformerConfig;
  capacitor: CapacitorConfig;
  generator: GeneratorConfig;
  rootMsb: DistributionNode;
}

export interface CheckIssueAction {
  label: string;
  kind:
    | 'SET_BREAKER_IN'
    | 'SET_BREAKER_ICU'
    | 'SET_BREAKER_AUTO'
    | 'SET_BREAKER_CURVE_B'
    | 'SET_BREAKER_ISD'
    /** CB dùng bộ cắt điện tử (LSI); valueNum = In mới (chọn tay), valueNum2 = Icu giữ nguyên */
    | 'SET_BREAKER_ELEC'
    | 'SET_CABLE_AUTO'
    | 'SET_CABLE_SECTION'
    | 'CLEAR_MIN_SECTION'
    | 'SET_BUSWAY_RATING'
    | 'SET_RACEWAY_AUTO'
    | 'SET_RACEWAY_SIZE'
    | 'SET_BUSBAR_AUTO'
    | 'SET_BUSBAR_RATED'
    | 'SET_TRANSFORMER_KVA'
    | 'ENABLE_CAPACITOR'
    | 'SET_UPS_AUTO'
    | 'SET_UPS_KVA'
    | 'SET_UPS_RESERVE'
    | 'DISABLE_UPS'
    | 'SET_GENERATOR_AUTO'
    | 'SET_GENERATOR_KVA'
    | 'SET_GEN_ALL_LOADS'
    | 'SET_GEN_BREAKER_LSI'
    | 'SET_GEN_EXCITATION_PMG'
    | 'AUTO_BALANCE_PHASES'
    | 'MOVE_KDT_TO_CHILD'
    | 'SELECT_NODE';
  valueNum?: number;
  valueNum2?: number;
  targetNodeId?: string;
}

/**
 * Mức của một mục kiểm tra. INFO = ghi chú: vẫn nằm trong phạm vi cho phép (gần giới hạn, chọn dư,
 * chọn lọc một phần ở lộ thường…) — hiển thị để tham khảo, KHÔNG tính là cảnh báo, không đổi trạng thái lộ.
 */
export type IssueSeverity = CheckStatus | 'INFO';

export interface CheckIssue {
  code: string;
  severity: IssueSeverity;
  message: string;
  recommendation?: string;
  action?: CheckIssueAction;
  secondaryAction?: CheckIssueAction;
}

export interface CalculatedNodeResult {
  nodeId: string;
  code: string;
  name: string;
  kind: NodeKind;
  parentId: string | null;
  level: number;
  substationId: string;
  substationCode: string;
  msbId: string;
  msbCode: string;
  /** Công suất đặt tổng hợp (kW) */
  installedKw: number;
  /** Hệ số đã áp dụng: Ksd (phụ tải) hoặc Kdt (tủ) */
  kFactor?: number;
  kFactorKind?: 'Ksd' | 'Kdt';
  /** Hiệu suất η của phụ tải (Pđặt / η) */
  efficiency?: number;
  /** Công suất tính toán trước bù (kW, kVAr, kVA) */
  activePowerKw: number;
  reactivePowerKvar: number;
  apparentPowerKva: number;
  cosPhi: number;
  /** Hệ số dự phòng chọn CB Kat (In ≥ Kat × Ib) */
  safetyFactor: number;
  /** Dòng điện tính toán Ib (A) — dòng thực, không nhân Kat */
  designCurrentA: number;
  /** Dòng phân bổ trên từng pha L1, L2, L3 (A) */
  phaseCurrentsA: { L1: number; L2: number; L3: number };
  /** Thông số cáp đã chọn */
  selectedSectionMm2: number;
  /** Lộ dự phòng (Spare): chỉ có CB, không cáp */
  isSpare?: boolean;
  /** Lộ dùng busway: cấp dòng và Icw 1 s */
  buswayRatingA?: number;
  buswayIcwKa?: number;
  /** Busway chống cháy (Fire Rated) */
  buswayFireRated?: boolean;
  selectedRuns: number;
  neutralSectionMm2: number;
  peSectionMm2: number;
  cableLabel: string;
  deratingFactorK: number;
  baseAmpacityA: number;
  correctedAmpacityA: number;
  /** Thông số CB đã chọn */
  selectedBreakerType: BreakerType;
  selectedBreakerInA: number;
  selectedBreakerIcuKa: number;
  selectedBreakerCurve: BreakerCurve;
  /** Isd/Ir của bộ cắt điện tử (chỉ có khi đặc tính ELEC) */
  isdMultiple?: number;
  /** Dòng chỉnh Ir của bộ cắt điện tử khi chỉnh dưới In khung (phương án B); cáp chọn theo Ir */
  breakerIrA?: number;
  /** CB tủ đã hạ 1 cấp so với Kat × Ib (phương án A) */
  breakerDownsized?: boolean;
  breakerLabel: string;
  /** Chế độ vận hành quyết định dòng tính toán của lộ (S lớn nhất) */
  governingMode?: OperatingMode;
  /** S (kVA) của lộ theo từng chế độ */
  modeApparentKva?: Record<OperatingMode, number>;
  /** Phụ tải: có hoạt động trong từng chế độ (sau kế thừa vai trò từ tủ cha) */
  modeActive?: Record<OperatingMode, boolean>;
  /** Chống dòng rò RCBO / MCCB+RCD (nếu có) */
  rcd?: RcdResult;
  /** Trở kháng & Ngắn mạch (IEC 60909) */
  segmentImpedance: { rOhm: number; xOhm: number };
  /** Tổng trở pha cộng dồn từ nguồn, R ở 20°C — dùng tính Ik3 max (IEC 60909) */
  totalImpedance: { rOhm: number; xOhm: number; zOhm: number };
  /**
   * Tổng trở vòng sự cố pha–PE cộng dồn từ nguồn, dùng tính Ik1 min.
   * Nguồn: (2·Z1 + Z0)/3 (MBA Dyn: Z0 ≈ Z1); mỗi đoạn cáp: 1.15 × (R_pha + R_PE) ở nhiệt độ làm việc, X = 2·X_pha.
   */
  loopImpedance: { rOhm: number; xOhm: number; zOhm: number };
  /**
   * Được cấp điện từ máy phát khi mất lưới: MSB ở chế độ cấp toàn bộ tải,
   * hoặc nút/tủ cha được đánh dấu ưu tiên (kể cả bơm PCCC) ở chế độ tải ưu tiên.
   */
  fedByGenerator?: boolean;
  /** Thuộc nhánh tải ưu tiên (MPĐ chạy chế độ tải ưu tiên) — chữ cáp tô đỏ trên SLD/PDF/CAD */
  priorityFed?: boolean;
  /** SPD chọn cho tủ (không có với phụ tải hoặc khi tắt tính SPD) */
  spd?: SpdResult;
  /** Lộ gắn cuộn cắt Shunt Trip — cắt khi có tín hiệu báo cháy (không chứa tải ưu tiên / PCCC) */
  fireShuntTrip?: boolean;
  /** Lộ phải duy trì cấp điện khi cháy (tải PCCC / luôn chạy) → cáp chống cháy Cu/XLPE/PVC-Fr */
  fireResistantCable?: boolean;
  fireShuntTripReason?: string;
  /** Ngắn mạch 3 pha tại thanh cái đầu nguồn của đoạn (nơi đặt CB) */
  upstreamIk3Ka: number;
  /** Ngắn mạch 3 pha tại cuối đoạn cáp / thanh cái nút này */
  ik3MaxKa: number;
  ipkKa: number;
  /** Ngắn mạch 1 pha cực tiểu cuối đường dây */
  ik1MinKa: number;
  /** Chiều dài tối đa đảm bảo cắt nhanh ngắn mạch (Lmax - chuẩn Ecodial) */
  maxProtectedLengthM: number;
  /** Phối hợp chọn lọc với CB cấp trên (Selectivity) */
  selectivityStatus: 'FULL' | 'PARTIAL' | 'NONE' | 'ROOT';
  selectivityLabel: string;
  /** Hãng & Dòng sản phẩm đóng cắt đề xuất */
  breakerBrand: BreakerBrand;
  breakerBrandLabel: string;
  equipmentSeries: string;
  /** Kết quả tra bảng chọn lọc của hãng (null = không có số liệu, dùng ước tính) */
  selectivityVendor?: import('../engine/vendorSelectivity').VendorSelectivity | null;
  /** Sụt áp trên đoạn cáp (%) và tích lũy từ MBA (%) */
  segmentDropPercent: number;
  cumulativeDropPercent: number;
  allowedDropPercent: number;
  /** Lộ chiếu sáng / ổ cắm được bỏ qua kiểm tra sụt áp (tùy chọn dự án) */
  dropCheckSkipped?: boolean;
  /** Tiết diện tối thiểu ổn định nhiệt (mm2) */
  minThermalSectionMm2: number;
  /** Năng lượng I²t (A²s) dùng kiểm tra nhiệt k²S² ≥ I²t */
  thermalI2t?: number;
  /** Căn cứ I²t: hãng, dòng CB, nguồn số liệu catalogue / ước lượng */
  thermalI2tBasis?: string;
  /** Kết quả tính chọn ống HDPE ngầm / thang cáp / ống luồn */
  raceway: RacewayCalculationResult;
  /** Thông số UPS dự phòng gắn tại tủ (nếu có) */
  ups?: UpsCalculationResult;
  /** Trạng thái kiểm tra tổng hợp */
  status: CheckStatus;
  issues: CheckIssue[];
}

export interface RacewayCalculationResult {
  kind: ResolvedRacewayKind;
  cableOdMm: number;
  parallelRuns: number;
  conduitCount: number;
  cablesPerConduit: number;
  nominalSizeMm: number;
  innerOrHeightMm: number;
  minRequiredMm: number;
  fillPercent: number;
  sizeLabel: string;
  shortLabel: string;
  status: CheckStatus;
  issues: CheckIssue[];
}

export interface TransformerCalculation {
  ratedCurrentA: number;
  rTransformerOhm: number;
  xTransformerOhm: number;
  zTransformerOhm: number;
  rGridOhm: number;
  xGridOhm: number;
  ik3SecondaryKa: number;
  ipkSecondaryKa: number;
  /** Trước bù */
  loadBeforeKva: number;
  loadBeforeKw: number;
  loadBeforeKvar: number;
  cosPhiBefore: number;
  loadingPercentBefore: number;
  /** Sau bù */
  loadAfterKva: number;
  loadAfterKw: number;
  loadAfterKvar: number;
  /** Tổng tải trạm theo từng chế độ vận hành (sau bù) */
  modeLoads?: Record<OperatingMode, ModeLoad>;
  /** Chế độ quyết định cỡ MBA (NORMAL hoặc FIRE) */
  governingMode?: OperatingMode;
  /** S thiết kế chọn MBA (đã nhân dự phòng phát triển, trừ tải PCCC) */
  designKva?: number;
  devReservePercent?: number;
  /** Kịch bản cháy KB2b (cắt HVAC, giữ tải ưu tiên khác) */
  fireKeepsEssential?: boolean;
  cosPhiAfter: number;
  loadingPercentAfter: number;
  /** Tổn thất MBA tại tải hiện tại (kW) */
  totalLossesKw: number;
  efficiencyPercent: number;
  /** Cáp/thanh cái tổng từ MBA đến MSB chính (hoặc MSB đại diện) */
  feederResult: CalculatedNodeResult;
  status: CheckStatus;
  issues: CheckIssue[];
}

export interface CapacitorCalculation {
  enabled: boolean;
  requiredKvar: number;
  stepSizeKvar: number;
  recommendedSteps: number;
  installedKvar: number;
  ratedCurrentA: number;
  contactorRatingA: number;
  breakerInA: number;
  breakerIcuKa: number;
  cableLabel: string;
  cosPhiBefore: number;
  cosPhiAfter: number;
  evnCompliant: boolean;
}

export interface GeneratorCalculation {
  /** Tải MPĐ theo 2 kịch bản: GRID_LOSS = mất lưới không cháy; FIRE = mất lưới khi cháy (chỉ PCCC) */
  caseLoads?: Record<'GRID_LOSS' | 'FIRE', ModeLoad>;
  /** Kịch bản quyết định công suất MPĐ */
  governingCase?: 'GRID_LOSS' | 'FIRE';
  /** Tải thiết kế (P, Q) từng kịch bản (đã nhân dự phòng phát triển, trừ PCCC) */
  designCaseLoads?: Record<'GRID_LOSS' | 'FIRE', ModeLoad>;
  /** S thiết kế từng kịch bản (đã nhân dự phòng phát triển cho tải không phải PCCC) */
  designCaseKva?: Record<'GRID_LOSS' | 'FIRE', number>;
  devReservePercent?: number;
  enabled: boolean;
  unitCount: number;
  requiresSyncPanel: boolean;
  syncPanelCode: string;
  unitKva: number;
  totalGenKva: number;
  totalGenKw: number;
  ratedCurrentPerUnitA: number;
  totalRatedCurrentA: number;
  requiredKw: number;
  requiredKva: number;
  requiredCosPhi: number;
  loadingPercent: number;
  ik3PerUnitKa: number;
  ik3TotalKa: number;
  unitBreakerInA: number;
  unitBreakerIcuKa: number;
  unitBreakerType: BreakerType;
  unitBreakerLabel: string;
  unitBreakerModel: string;
  unitCableLabel: string;
  /** Kết quả tính đầy đủ cáp mỗi tổ MPĐ (Iz, sụt áp, Ik, Smin, ống/thang cáp, cảnh báo) */
  unitCable?: CalculatedNodeResult;
  /** Chiều dài cáp mỗi tổ MPĐ → ATS/MSB (hoặc → tủ hòa) (m) */
  unitCableLengthM: number;
  syncBreakerInA: number;
  syncBreakerIcuKa: number;
  syncBreakerType: BreakerType;
  /** Chiều dài cáp tủ hòa → ATS (m); = 0 khi chỉ có 1 tổ máy */
  syncCableLengthM: number;
  syncBreakerLabel: string;
  syncBreakerModel: string;
  syncCableLabel: string;
  /** Kết quả tính cáp từ tủ hòa đồng bộ đến ATS/MSB (chỉ khi ≥ 2 tổ máy) */
  syncCable?: CalculatedNodeResult;
  /** Dòng định mức bộ chuyển nguồn phía LƯỚI (= ATS khi dùng ATS) */
  atsRatingA: number;
  atsLabel: string;
  /** Cơ cấu chuyển nguồn đã chọn (bản vẽ: ATS → khối ATS; ACB_INTERLOCK → M&E INTERLOCK) */
  atsInterlockType: AtsInterlockType;
  /** Relay bảo vệ đầu vào MPĐ tại MSB */
  incomerRelays: ProtectionRelaySet;
  /**
   * CB phía MÁY PHÁT trong cặp khóa liên động (ACB_INTERLOCK): chọn theo dòng MPĐ,
   * không theo dòng MBA. ≥ 630A → ACB, nhỏ hơn → MCCB.
   */
  interlockGenBreakerInA: number;
  interlockGenBreakerType: BreakerType;
  interlockGenBreakerIcuKa: number;
  /** ACB liên lạc thanh cái ưu tiên (khi bật priorityBusSplit) */
  busCoupler?: PriorityBusCouplerCalculation;
  /** ACB.4 cắt phân đoạn ưu tiên khi báo cháy (khi bật fireBusSplit) */
  fireCoupler?: FireBusCouplerCalculation;
  recommendedUnitKva: number;
  status: CheckStatus;
  issues: CheckIssue[];
}

export interface BusbarCalculation {
  material: ConductorMaterial;
  poles: string;
  /** Dòng tải tính toán trên thanh cái MSB Ib (A) */
  loadCurrentA: number;
  /** Dòng định mức thanh cái Busbar In (A) */
  ratedCurrentA: number;
  /** Tỉ lệ mang tải thanh cái (%) */
  loadingPercent: number;
  /** Quy cách thanh cái (vd: 100×10mm) */
  barSizeMm: string;
  /** Khả năng chịu ngắn mạch thanh cái Icw (kA / 1s) */
  icwKa: number;
  /** Nhãn tổng hợp Busbar */
  label: string;
  status: CheckStatus;
  issues: CheckIssue[];
}

export interface UpsCalculationResult {
  enabled: boolean;
  redundancy: UpsRedundancyMode;
  phaseMode: UpsPhaseMode;
  activeUnits: number;
  totalUnits: number;
  unitKva: number;
  recommendedUnitKva: number;
  /** Công suất khả dụng chịu tải chính (activeUnits × unitKva) */
  installedActiveKva: number;
  /** Tổng công suất lắp đặt gồm bộ dự phòng N+1 (totalUnits × unitKva) */
  installedTotalKva: number;
  /** Công suất tác dụng tối đa đầu ra UPS (kW) */
  installedActiveKw: number;
  loadKw: number;
  loadKva: number;
  loadCosPhi: number;
  /** Hệ số xung khởi động nếu có tải động cơ/HVAC trong tủ UPS */
  inrushFactor: number;
  /** Công suất UPS yêu cầu tối thiểu theo kVA (S_load × K_reserve × K_inrush) */
  requiredKvaByS: number;
  /** Công suất UPS yêu cầu tối thiểu theo kW ((P_load × K_reserve × K_inrush) / PF_ups) */
  requiredKvaByP: number;
  /** Giá trị bao trùm S_UPS_min = max(theo S, theo P) */
  minRequiredKva: number;
  /** Tỷ lệ mang tải (%) trên công suất khả dụng */
  loadingPercent: number;
  /** Dòng đầu ra danh định cấp cho phụ tải tủ (A) */
  outputNominalCurrentA: number;
  /** Dòng đầu vào cực đại phía lưới gồm tổn hao + nạp ắc quy (A) */
  inputCurrentWithChargeA: number;
  recommendedInputCbA: number;
  autonomyMinutes: number;
  /** Dung lượng năng lượng ắc quy DC yêu cầu (kWh) */
  batteryEnergyKwh: number;
  /** Điện áp DC bus dãy ắc quy quy chuẩn (240V / 384V / 480V) */
  dcBusVoltageV: number;
  /** Dung lượng tổ ắc quy quy đổi (Ah @ DC bus, đã chia hệ số xả theo thời gian) */
  batteryBankAh: number;
  /** Hệ số dung lượng khả dụng theo thời gian xả (Peukert) */
  dischargeFactor?: number;
  /** Dung lượng danh định tổ ắc quy (kWh) = E / hệ số xả */
  batteryNominalKwh?: number;
  /** Công suất nạp ắc quy 0.1C (kW) */
  chargePowerKw?: number;
  /** S_UPS yêu cầu theo chỉnh lưu (tải + nạp) */
  requiredKvaByCharge?: number;
  /** Công suất UPS bị quyết định bởi nạp ắc quy (lưu điện dài) */
  sizedByCharge?: boolean;
  batteryStrings?: number;
  batteryBlockAh?: number;
  blocksPerString?: number;
  /** VD: "2 chuỗi × 32 bình 12V-200Ah" */
  batteryLabel?: string;
  hasMaintenanceBypass: boolean;
  hasMotorLoadWarning: boolean;
  label: string;
  status: CheckStatus;
  issues: CheckIssue[];
}

export interface MsbCalculationResult {
  msbId: string;
  msbCode: string;
  msbName: string;
  substationId: string;
  substationCode: string;
  feederResult: CalculatedNodeResult;
  busbar: BusbarCalculation;
  capacitor: CapacitorCalculation;
  generator: GeneratorCalculation;
  nodesById: Record<string, CalculatedNodeResult>;
  orderedNodes: CalculatedNodeResult[];
  /** Tổng tải MSB theo từng chế độ vận hành (sau bù) */
  modeLoads?: Record<OperatingMode, ModeLoad>;
  governingMode?: OperatingMode;
  phaseImbalancePercent: number;
  status: CheckStatus;
}

export interface SubstationCalculationResult {
  substationId: string;
  substationCode: string;
  substationName: string;
  transformer: TransformerCalculation;
  msbs: MsbCalculationResult[];
  status: CheckStatus;
}

export interface SystemTotalsSummary {
  substationCount: number;
  msbCount: number;
  totalTransformerKva: number;
  totalInstalledKw: number;
  totalLoadBeforeKw: number;
  totalLoadBeforeKva: number;
  totalLoadAfterKva: number;
  totalCapacitorKvar: number;
  totalGenCount: number;
  totalGenKva: number;
  upsPanelCount: number;
  totalUpsKva: number;
}

export interface SystemCalculationResult {
  /** Giá trị trạm chính đầu tiên (giữ tương thích) */
  transformer: TransformerCalculation;
  capacitor: CapacitorCalculation;
  generator: GeneratorCalculation;
  /** Kết quả chi tiết theo từng Trạm biến áp & từng tủ MSB */
  substations: SubstationCalculationResult[];
  msbsById: Record<string, MsbCalculationResult>;
  totals: SystemTotalsSummary;
  nodesById: Record<string, CalculatedNodeResult>;
  orderedNodes: CalculatedNodeResult[];
  phaseImbalancePercent: number;
  overallStatus: CheckStatus;
  totalPassCount: number;
  totalWarningCount: number;
  totalFailCount: number;
  /** Tủ hòa đồng bộ dùng chung 2 MSB (nếu bật) */
  sharedSync?: SharedSyncCalculation;
}
