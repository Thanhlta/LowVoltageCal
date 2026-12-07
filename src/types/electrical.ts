export type LoadCategory =
  | 'MOTOR'
  | 'LIGHTING'
  | 'SOCKET'
  | 'HVAC'
  | 'FIRE_PUMP'
  | 'OTHER';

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
  manualRuns: number;
}

export interface BreakerInput {
  autoSelect: boolean;
  brand?: BreakerBrand | 'PROJECT_DEFAULT';
  type: BreakerType;
  curve: BreakerCurve;
  manualInA: number;
  manualIcuKa: number;
  poles: '3P' | '4P' | '1P' | '2P';
}

export interface DistributionNode {
  id: string;
  code: string;
  name: string;
  kind: 'MSB' | 'DB' | 'LOAD';
  category?: LoadCategory;
  phase: PhaseConfig;
  /** Công suất đặt (kW) cho lộ tải */
  ratedPowerKw: number;
  /** Hiệu suất động cơ (0.7 - 1.0) */
  efficiency: number;
  /** Hệ số sử dụng Ksd (cho tải) hoặc hệ số đồng thời Kdt (cho tủ) */
  demandFactor: number;
  /** Hệ số công suất cos phi */
  cosPhi: number;
  /** Phụ tải ưu tiên được cấp điện khi chạy máy phát điện */
  priorityLoad?: boolean;
  /** Cấu hình thanh cái tổng (dành cho tủ MSB) */
  busbar?: BusbarInput;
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
  /** Mã tủ hòa đồng bộ (khi có >= 2 máy phát) */
  syncPanelCode: string;
  /** Chiều dài cáp từ MPĐ / Tủ hòa đến ATS/MSB (m) */
  cableLengthM: number;
  /** Tự động chọn công suất máy phát theo phụ tải yêu cầu */
  autoSelect: boolean;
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
  standardLabel: string;
  breakerBrand?: BreakerBrand;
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
  /** Trường tương thích ngược với cấu trúc 1 trạm - 1 MSB */
  transformer: TransformerConfig;
  capacitor: CapacitorConfig;
  generator: GeneratorConfig;
  rootMsb: DistributionNode;
}

export interface CheckIssue {
  code: string;
  severity: CheckStatus;
  message: string;
}

export interface CalculatedNodeResult {
  nodeId: string;
  code: string;
  name: string;
  kind: 'MSB' | 'DB' | 'LOAD';
  parentId: string | null;
  level: number;
  substationId: string;
  substationCode: string;
  msbId: string;
  msbCode: string;
  /** Công suất đặt tổng hợp (kW) */
  installedKw: number;
  /** Công suất tính toán trước bù (kW, kVAr, kVA) */
  activePowerKw: number;
  reactivePowerKvar: number;
  apparentPowerKva: number;
  cosPhi: number;
  /** Dòng điện tính toán Ib (A) */
  designCurrentA: number;
  /** Dòng phân bổ trên từng pha L1, L2, L3 (A) */
  phaseCurrentsA: { L1: number; L2: number; L3: number };
  /** Thông số cáp đã chọn */
  selectedSectionMm2: number;
  selectedRuns: number;
  cableLabel: string;
  deratingFactorK: number;
  baseAmpacityA: number;
  correctedAmpacityA: number;
  /** Thông số CB đã chọn */
  selectedBreakerType: BreakerType;
  selectedBreakerInA: number;
  selectedBreakerIcuKa: number;
  selectedBreakerCurve: BreakerCurve;
  breakerLabel: string;
  /** Trở kháng & Ngắn mạch (IEC 60909) */
  segmentImpedance: { rOhm: number; xOhm: number };
  totalImpedance: { rOhm: number; xOhm: number; zOhm: number };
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
  /** Sụt áp trên đoạn cáp (%) và tích lũy từ MBA (%) */
  segmentDropPercent: number;
  cumulativeDropPercent: number;
  allowedDropPercent: number;
  /** Tiết diện tối thiểu ổn định nhiệt (mm2) */
  minThermalSectionMm2: number;
  /** Trạng thái kiểm tra tổng hợp */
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
  syncBreakerInA: number;
  syncBreakerLabel: string;
  syncBreakerModel: string;
  syncCableLabel: string;
  atsRatingA: number;
  atsLabel: string;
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
}
