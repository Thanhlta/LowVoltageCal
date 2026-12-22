import { markFireShuntTrip } from './fireShuntTrip';
import { isPowerLeaf, isSpareNode } from '../utils/nodeKind';
import { PANEL_KDT_MIN, clampPanelKdt } from './demandFactor';
import { assessGenProtection } from './genProtection';
import {
  ACB_FRAME_RATINGS_A,
  ATS_RATINGS_A,
  BREAKER_BRAND_SHORT,
  BREAKER_ICU_KA,
  BREAKER_RATINGS_A,
  BUSBAR_CATALOG,
  BUSWAY_CATALOG,
  buswayAmbientFactor,
  CABLE_OD_CATALOG,
  CABLE_TABLE,
  MIN_PARALLEL_SECTION_MM2,
  CABLE_TRAY_WIDTHS_MM,
  GENERATOR_RATINGS_KVA,
  getCableRowElectrical,
  getGroupingFactorK2,
  getTempFactorK1,
  getThermalConstantK,
  HDPE_CONDUIT_CATALOG,
  resolveEquipmentModel,
  resolveRcdModel,
  TRANSFORMER_CATALOG,
  UPVC_CONDUIT_CATALOG,
  UPS_RATINGS_KVA,
  UPS_BATTERY_BLOCK_AH,
  UPS_BATTERY_DISCHARGE_FACTOR,
} from '../data/standards';
import { selectSpd } from './spd';
import { starterOf } from '../utils/motorStarter';
import { mccbLetThroughI2t } from '../data/letThrough';
import { lookupVendorSelectivity, vendorKeyLabel, type VendorSelectivity } from './vendorSelectivity';
import { OPERATING_MODES, branchActiveIn, computeLoadActivity, computeLoadRoles, loadActiveIn } from './operatingModes';
import {
  BreakerBrand,
  BreakerCurve,
  BreakerInput,
  BreakerType,
  BusbarCalculation,
  CableInput,
  CalculatedNodeResult,
  CapacitorCalculation,
  CapacitorConfig,
  CheckIssue,
  CheckIssueAction,
  CheckStatus,
  DistributionNode,
  GeneratorCalculation,
  PriorityBusCouplerCalculation,
  FireBusCouplerCalculation,
  GeneratorConfig,
  MsbCalculationResult,
  ModeLoad,
  SharedSyncMember,
  MsbUnit,
  OperatingMode,
  NodeKind,
  Project,
  RacewayCalculationResult,
  ResolvedRacewayKind,
  SubstationCalculationResult,
  SubstationUnit,
  SystemCalculationResult,
  SystemTotalsSummary,
  SharedSyncCalculation,
  SharedSyncConfig,
  SharedSyncOutput,
  SharedSyncScenario,
  TransformerCalculation,
  UpsCalculationResult,
  UpsConfig,
} from '../types/electrical';

interface AggregatedLoad {
  installedKw: number;
  activeKw: number;
  reactiveKvar: number;
  apparentKva: number;
  cosPhi: number;
  safetyFactor: number;
  designCurrentA: number;
  phaseCurrentsA: { L1: number; L2: number; L3: number };
}

/** Kat mặc định của dự án (quyết định thiết kế 16/12/2026, đo trên dự án Promea — xem docs chương 03) */
export const DEFAULT_KAT = { load: 1.0, motor: 1.25, panel: 1.1 } as const;

type KatSettings = { katLoad?: number; katMotor?: number; katPanel?: number };

/** Kat tối thiểu của tủ khi tự hạ cấp CB (phương án A) — IEC 60364: Ib ≤ In */
export const DEFAULT_KAT_PANEL_MIN = 1.0;
/** Phương án A: chỉ hạ cấp khi In chọn theo Kat dư quá tỷ lệ này so với Kat × Ib */
export const CB_DOWNSIZE_OVERSHOOT = 0.15;
/** Phương án B: MCCB tủ từ cỡ này tự dùng bộ cắt điện tử (NSX400/630 chỉ có Micrologic) */
export const AUTO_ELECTRONIC_PANEL_MCCB_A = 400;
/** Phương án B: dải và bước chỉnh Ir/In của bộ cắt điện tử */
export const IR_RATIO_RANGE = { min: 0.4, step: 0.05 } as const;
/** Ib > tỷ lệ này × In (hoặc Ir) → cảnh báo "CB mang tải sát định mức" */
export const CB_HIGH_LOAD_RATIO = 0.9;

/** Tùy chọn tối ưu CB truyền vào evaluateSegment */
export interface BreakerOptimizeOptions {
  /** Phương án A: hạ 1 cấp CB tủ khi dư nhiều */
  downsize: boolean;
  /** Kat tối thiểu cho phương án A */
  katMin: number;
  /** Phương án B: bộ cắt điện tử chỉnh Ir */
  electronicIr: boolean;
}

export function getBreakerOptimizeOptions(settings?: {
  cbDownsizeEnabled?: boolean;
  katPanelMin?: number;
  cbElectronicIrEnabled?: boolean;
}): BreakerOptimizeOptions {
  return {
    downsize: settings?.cbDownsizeEnabled !== false,
    katMin: clampKat(settings?.katPanelMin, DEFAULT_KAT_PANEL_MIN),
    electronicIr: settings?.cbElectronicIrEnabled !== false,
  };
}

/** Cấp CB chuẩn ngay dưới inA (null nếu inA là cấp nhỏ nhất) */
function previousStandardBreakerIn(inA: number): number | null {
  let prev: number | null = null;
  for (const r of BREAKER_RATINGS_A) {
    if (r >= inA) return prev;
    prev = r;
  }
  return prev;
}

/**
 * Phương án A — chọn In tủ tối ưu: cấp chuẩn theo Kat × Ib; nếu cấp đó dư > CB_DOWNSIZE_OVERSHOOT so với
 * Kat × Ib mà cấp ngay dưới vẫn ≥ max(Kat_min × Ib, sàn In) thì dùng cấp dưới.
 */
export function pickOptimizedPanelBreakerIn(
  ibA: number,
  kat: number,
  katMin: number,
  floorA = 0
): { inA: number; downsized: boolean } {
  const target = Math.max(ibA * kat, floorA);
  const inA = pickStandardBreakerIn(target);
  if (katMin >= kat) return { inA, downsized: false };
  const lower = previousStandardBreakerIn(inA);
  // Cấp dưới phải ≥ Kat_min × Ib, ≥ sàn In (CB lộ ra / In MBA) và mang tải ≤ 90% (không báo "CB sát định mức")
  if (
    lower !== null &&
    inA > target * (1 + CB_DOWNSIZE_OVERSHOOT) &&
    lower >= Math.max(ibA * katMin, ibA / CB_HIGH_LOAD_RATIO, floorA, 6)
  ) {
    return { inA: lower, downsized: true };
  }
  return { inA, downsized: false };
}

/**
 * Phương án B — Ir của bộ cắt điện tử: bội số nhỏ nhất của bước 0,05 In (≥ 0,4 In) đạt ≥ target; tối đa In.
 */
export function pickElectronicIrA(inA: number, targetA: number): number {
  const { min, step } = IR_RATIO_RANGE;
  const ratio = Math.max(min, Math.ceil((targetA / inA - 1e-9) / step) * step);
  return ratio >= 1 ? inA : Math.round(inA * ratio);
}

/** Tải có dòng khởi động lớn → giữ Kat cao để CB không nhảy khi khởi động */
export function isMotorLikeLoad(node: DistributionNode): boolean {
  return (
    isPowerLeaf(node) &&
    (node.category === 'MOTOR' ||
      node.category === 'HVAC' ||
      node.category === 'FIRE_PUMP' ||
      node.category === 'SMOKE_FAN')
  );
}

const clampKat = (v: number | undefined, fallback: number) =>
  typeof v === 'number' && !Number.isNaN(v) ? Math.max(1.0, Math.min(2.5, v)) : fallback;

/** Kat mặc định theo dự án cho nút (không xét Kat riêng của nút) */
export function getProjectDefaultKat(node: DistributionNode, settings?: KatSettings): number {
  if (!isPowerLeaf(node)) return clampKat(settings?.katPanel, DEFAULT_KAT.panel);
  return isMotorLikeLoad(node)
    ? clampKat(settings?.katMotor, DEFAULT_KAT.motor)
    : clampKat(settings?.katLoad, DEFAULT_KAT.load);
}

/** Kat của nút: Kat riêng nếu đã nhập, ngược lại Kat mặc định của dự án */
export function getNodeSafetyFactor(node: DistributionNode, settings?: KatSettings): number {
  if (typeof node.safetyFactor === 'number' && !Number.isNaN(node.safetyFactor)) {
    return Math.max(1.0, Math.min(2.5, node.safetyFactor));
  }
  return getProjectDefaultKat(node, settings);
}

/** Trạng thái tổng hợp; mục INFO (ghi chú, trong phạm vi cho phép) không tính */
function worstStatus(statuses: (CheckStatus | 'INFO')[]): CheckStatus {
  if (statuses.includes('FAIL')) return 'FAIL';
  if (statuses.includes('WARNING')) return 'WARNING';
  return 'PASS';
}

function pickStandardBreakerIn(designCurrentA: number, headroomFactor = 1.0): number {
  const target = Math.max(6, designCurrentA * headroomFactor);
  for (const rating of BREAKER_RATINGS_A) {
    if (rating >= target) return rating;
  }
  return BREAKER_RATINGS_A[BREAKER_RATINGS_A.length - 1];
}

function pickStandardIcu(ik3Ka: number, breakerType: BreakerType): number {
  const minForType = breakerType === 'ACB' ? 50 : breakerType === 'MCCB' ? 25 : 6;
  const target = Math.max(minForType, ik3Ka * 1.05);
  for (const icu of BREAKER_ICU_KA) {
    if (icu >= target) return icu;
  }
  return BREAKER_ICU_KA[BREAKER_ICU_KA.length - 1];
}

function pickDefaultBreakerType(inA: number, kind: NodeKind): BreakerType {
  if (kind === 'MSB' && inA >= 630) return 'ACB';
  if (inA >= 800) return 'ACB';
  if (inA > 63 || kind !== 'LOAD') return 'MCCB';
  return 'MCB';
}

/**
 * Bội số ngưỡng cắt tức thời Im/In theo đường cong & loại CB.
 * - 'max': cận trên dung sai = ngưỡng ĐẢM BẢO cắt (dùng kiểm tra Ik1 min / Lmax)
 * - 'min': cận dưới dung sai = ngưỡng có thể bắt đầu cắt (dùng giới hạn chọn lọc dòng Is của CB cấp trên)
 * MCB IEC 60898-1: B 3–5, C 5–10, D 10–20 · MCCB nhiệt-từ 10In ±20% · ACB/MCCB điện tử Isd 8In ±10%
 */
export function magTripMultiplier(
  curve: BreakerCurve,
  type: BreakerType,
  bound: 'max' | 'min' = 'max',
  /** Isd/Ir của bộ cắt điện tử (chỉ dùng cho bound 'max' — kiểm tra cắt nguồn khi sự cố) */
  isdMultiple?: number
): number {
  const hi = bound === 'max';
  if (curve === 'B') return hi ? 5 : 3;
  if (curve === 'C') return hi ? 10 : 5;
  if (curve === 'D') return hi ? 20 : 10;
  if (curve === 'ELEC' || type === 'ACB') {
    // Isd có trễ ngắn tsd ≤ 0,4 s: đủ điều kiện cắt nguồn (IEC 60364-4-41) khi Ik1 ≥ 1,1 × Isd.
    // Chọn lọc với CB phía dưới dựa vào trễ thời gian tsd, nên giới hạn chọn lọc dòng ('min') giữ 7,2 In
    // (không giảm theo Isd đã chỉnh).
    return hi ? clampIsd(isdMultiple) * 1.1 : 7.2;
  }
  return hi ? 12 : 8; // TM
}

/**
 * Nhắc "sụt áp gần giới hạn" khi ΔU tích lũy > tỷ lệ này × giới hạn (vẫn đạt).
 * 95% (trước 85%): thuật toán chọn cáp kinh tế dùng gần hết ngân sách sụt áp, nhắc từ 85% làm
 * hầu hết lộ cuối bị cảnh báo (Promea 215 lộ) — chỉ nhắc các lộ thật sát giới hạn.
 */
export const VOLTAGE_DROP_NEAR_RATIO = 0.95;

/** Isd/Ir mặc định của bộ cắt điện tử và dải chỉnh */
export const DEFAULT_ISD_MULTIPLE = 8;
export const ISD_RANGE = { min: 1.5, max: 10 } as const;
export const clampIsd = (v: number | undefined) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(ISD_RANGE.min, Math.min(ISD_RANGE.max, v)) : DEFAULT_ISD_MULTIPLE;
/** MCCB từ cỡ này trở lên có bộ cắt điện tử (Micrologic / ETS…) */
export const MIN_ELECTRONIC_MCCB_A = 100;

/**
 * Chọn tiết diện dây tiếp địa (PE / E) theo IEC 60364-5-54 Bảng 54.2:
 * - S <= 16mm²: S_PE = S
 * - 16 < S <= 35mm²: S_PE = 16mm²
 * - S > 35mm²: S_PE >= S/2 (làm tròn theo cấp cáp chuẩn)
 */
export function pickStandardPeSection(phaseSectionMm2: number): number {
  if (phaseSectionMm2 <= 16) return phaseSectionMm2;
  if (phaseSectionMm2 <= 35) return 16;
  const target = phaseSectionMm2 / 2;
  const found = CABLE_TABLE.find((r) => r.sectionMm2 >= target);
  return found ? found.sectionMm2 : 240;
}

export function pickStandardNeutralSection(phaseSectionMm2: number): number {
  if (phaseSectionMm2 < 50) return phaseSectionMm2;
  const target = phaseSectionMm2 / 2;
  const found = CABLE_TABLE.find((r) => r.sectionMm2 >= target);
  return found ? found.sectionMm2 : 240;
}

/**
 * Kết cấu cáp ghi trên nhãn (quy ước TPL):
 * - Cáp nhiều lõi (2C / 3C / 4C — tiết diện < 50 mm²): Cu/XLPE/PVC.
 * - Cáp 1 lõi động lực (pha / trung tính — tiết diện ≥ 50 mm²): ≥ 10 mm² → Cu/XLPE/PVC; < 10 mm² → Cu/PVC/PVC.
 * - Dây 1 lõi < 6 mm² (lộ khai cách điện PVC = dây luồn ống, mọi loại tải): Cu/PVC.
 * - Dây tiếp địa PE 1 lõi: Cu/PVC (ghi riêng ở dòng "E … Cu/PVC" trên bản vẽ).
 * Chọn cách điện PVC cho lộ → Cu/PVC/PVC. Cáp chống cháy (tải PCCC) đổi sau thành Cu/XLPE/PVC-Fr.
 */
export function cableConstructionLabel(
  material: string,
  insulation: string,
  sectionMm2: number,
  singleCore: boolean,
  category?: DistributionNode['category']
): string {
  void category;
  if ((insulation === 'PVC' || singleCore) && sectionMm2 < 6) return `${material}/PVC`;
  if (insulation === 'PVC') return `${material}/PVC/PVC`;
  if (singleCore && sectionMm2 < 10) return `${material}/PVC/PVC`;
  return `${material}/XLPE/PVC`;
}

function formatCableLabel(
  cable: CableInput,
  sectionMm2: number,
  runs: number,
  isSinglePhase: boolean,
  category?: DistributionNode['category'],
  /** Lộ động cơ qua bộ khởi động / biến tần (DOL, S/D, VFD, SS, TPR): không có trung tính → 3C+E */
  noNeutral = false
): string {
  const pe = pickStandardPeSection(sectionMm2);
  const cores = isSinglePhase ? '2x' : sectionMm2 >= 50 || noNeutral ? '3x' : '4x';
  const neutralPart =
    !isSinglePhase && !noNeutral && sectionMm2 >= 50
      ? `+1x${pickStandardNeutralSection(sectionMm2)}`
      : '';
  const pePart = `+1E${pe}`;
  const prefix = runs > 1 ? `${runs}×(` : '';
  const suffix = runs > 1 ? ')' : '';
  const singleCore = !isSinglePhase && sectionMm2 >= 50;
  const build = cableConstructionLabel(cable.material, cable.insulation, sectionMm2, singleCore, category);
  return `${prefix}${build} ${cores}${sectionMm2}${neutralPart}${pePart}mm²${suffix}`;
}

/** Nhãn busway trên sơ đồ / bảng: "Busway Cu 1250A 3P+N+PE (Icw 65kA)"; loại chống cháy thêm "chống cháy (Fire Rated)" */
export function buswayLabel(material: string, ratedA: number, icwKa: number, fireRated?: boolean): string {
  return `Busway ${fireRated ? 'chống cháy (Fire Rated) ' : ''}${material} ${ratedA}A 3P+N+PE (Icw ${icwKa}kA)`;
}

/**
 * Lộ điều khiển (nguồn mạch control của tải PCCC…): lộ tải cuối có tên "Control" / "Điều khiển" / "ĐK".
 * Không tính lộ cấp nguồn cho TỦ điều khiển ("Tủ điều khiển bơm", "Control panel", "MCC…"): đó là cáp động lực.
 */
export function isControlCircuit(n: Pick<DistributionNode, 'kind' | 'name'>): boolean {
  const name = n.name ?? '';
  if (/(^|[^a-zà-ỹ])tủ([^a-zà-ỹ]|$)|panel|cabinet|\bMCC\b/i.test(name)) return false;
  return n.kind === 'LOAD' && /(^|[^a-z])(control|ctrl)([^a-z]|$)|điều khiển|(^|[\s\-_.])đk([\s\-_.]|$)/i.test(name);
}

/**
 * Số cực CB lộ 1 pha (quy ước TPL 21/12/2026):
 * - Lộ ổ cắm có chống rò (RCBO / MCCB+RCD) → 2P (cắt cả trung tính).
 * - Lộ điều khiển (Control) → MCB 2P.
 * - Lộ cấp tủ 1 pha → 2P (cách ly trung tính khi bảo trì tủ).
 * - Các lộ tải 1 pha còn lại dùng MCB → 1P; MCCB 1 pha → 2P.
 */
export function singlePhaseBreakerPoles(
  n: Pick<DistributionNode, 'kind' | 'name'>,
  /** Loại thiết bị: MCB / MCCB / ACB / RCBO / MCCB+RCD / MCCB-RCD */
  device: string
): '1P' | '2P' {
  if (device !== 'MCB') return '2P';
  if (n.kind !== 'LOAD') return '2P';
  if (isControlCircuit(n)) return '2P';
  return '1P';
}

/**
 * Cáp chống cháy: mọi lộ cấp tải phải chạy khi CHÁY theo vai trò (tải PCCC, tải luôn chạy — tủ báo cháy,
 * chiếu sáng sự cố) và các tủ chứa tải đó → ghi Cu/XLPE/PVC-Fr (QCVN 06:2022 — mạch PCCC phải duy trì khi cháy).
 * Xét theo vai trò thuần (không theo kịch bản "giữ tải thiết yếu khi cháy"). Lộ dự phòng bỏ qua.
 * Busway: chế độ AUTO → đổi sang busway chống cháy (Fire Rated); OFF → cảnh báo; ON đã ghi sẵn khi tính.
 */
export function markFireResistantCables(
  rootMsb: DistributionNode,
  nodesById: Record<string, CalculatedNodeResult>
): void {
  const activity = computeLoadActivity(rootMsb);
  const visit = (n: DistributionNode) => {
    for (const ch of n.children) {
      const res = nodesById[ch.id];
      const fr = branchActiveIn(ch, 'FIRE', activity);
      if (res) {
        delete res.fireResistantCable;
        if (fr && !res.isSpare) markSafetySelectivity(res, nodesById);
        if (fr && res.cableLabel && !res.isSpare && res.buswayRatingA) {
          const mode = ch.cable?.buswayFireRated ?? 'AUTO';
          if (mode === 'OFF') {
            const code = 'BUSWAY_NOT_FIRE_RATED';
            if (!res.issues.some((i) => i.code === code)) {
              res.issues.push({
                code,
                severity: 'WARNING',
                message: 'Lộ cấp tải PCCC / phải chạy khi cháy nhưng chọn busway thường.',
                recommendation:
                  'Dùng busway chống cháy (Fire Rated Busway — duy trì cấp điện khi cháy theo IEC 60331 / BS 6387 CWZ, QCVN 06:2022) hoặc để chế độ Tự động.',
              });
              if (res.status === 'PASS') res.status = 'WARNING';
            }
          } else {
            res.fireResistantCable = true;
            if (!res.buswayFireRated && res.buswayIcwKa !== undefined) {
              res.buswayFireRated = true;
              res.cableLabel = buswayLabel(ch.cable?.material ?? 'Cu', res.buswayRatingA, res.buswayIcwKa, true);
            }
          }
        } else if (fr && res.cableLabel && !res.isSpare) {
          res.fireResistantCable = true;
          // Lộ động lực: "Cu/XLPE/PVC 4x16…" → "Cu/XLPE/PVC-Fr 4x16…" (giữ tiền tố số sợi "2×(");
          // "Cu/PVC 2x2.5…" cũng ghi Cu/XLPE/PVC-Fr.
          // Lộ điều khiển (Control) của tải PCCC: cáp PVC chống cháy "Cu/PVC-Fr", không dùng XLPE.
          res.cableLabel = res.cableLabel.replace(
            /^(\d+×\()?([A-Za-z]+)\/[A-Za-z]+(?:\/PVC(?:-Fr)?)? /,
            isControlCircuit(ch) ? '$1$2/PVC-Fr ' : '$1$2/XLPE/PVC-Fr '
          );
        }
      }
      visit(ch);
    }
  };
  visit(rootMsb);
}

/**
 * Phương án đạt chọn lọc toàn phần cho lộ PCCC, xếp theo chi phí tăng dần:
 *  1. (Có bảng hãng) tăng cỡ CB cấp trên cùng loại tới cỡ nhỏ nhất mà bảng hãng cho T hoặc Is ≥ Ik3 tại tủ.
 *  2. (Có bảng hãng) CB cấp trên cùng cỡ dùng bộ cắt MicroLogic (NSX100–250), hoặc đổi EasyPact CVS → ComPacT NSX.
 *  3. (Không có bảng) ước tính: CB nhiệt-từ đủ lớn để ngưỡng cắt từ ≥ Ik3 (≤ 2,5 × cỡ cần cho tỷ số 1,6).
 *  4. Cuối cùng: CB cấp trên bộ cắt điện tử LSI có trễ ngắn hạn (chi phí cao nhất).
 * Không phương án nào được "Tự động khắc phục" tự áp dụng — người thiết kế chọn.
 */
function safetySelectivityFix(
  res: CalculatedNodeResult,
  up: CalculatedNodeResult | undefined
): { text: string; action?: CheckIssueAction; secondaryAction?: CheckIssueAction } {
  const vendorNote = 'Hoặc giữ nguyên nếu bảng chọn lọc của hãng xác nhận chọn lọc toàn phần cho cặp CB này.';
  if (!up) return { text: `Dùng CB cấp trên điện tử (LSI) / ACB có trễ ngắn hạn. ${vendorNote}` };
  const inDown = res.selectedBreakerInA;
  const inUp = up.selectedBreakerInA;
  const ikBusKa = up.ik3MaxKa;
  const needIn = pickStandardBreakerIn(inDown * 1.6);
  const upName = `CB cấp trên (lộ ${up.code}, ${up.selectedBreakerType} ${inUp}A)`;
  const brand = res.breakerBrand;
  const ok = (v: VendorSelectivity | null) => !!v && (v.limit === 'T' || (v.limit > 0 && ikBusKa <= v.limit));
  const show = (v: VendorSelectivity) =>
    `bảng Schneider ${v.page}: ${v.limit === 'T' ? 'T' : `Is ${v.limit}kA ≥ Ik3 ${ikBusKa.toFixed(1)}kA`}`;
  const dn = { series: res.equipmentSeries.split(' + ')[0], curve: res.selectedBreakerCurve, inA: inDown };
  const opts: { text: string; action?: CheckIssueAction }[] = [];

  // 1. Tăng cỡ CB cấp trên cùng loại, theo bảng hãng
  const upCurve: BreakerCurve = up.selectedBreakerCurve === 'ELEC' ? 'ELEC' : up.selectedBreakerType === 'MCB' ? up.selectedBreakerCurve : 'TM';
  const capIn = 2.5 * Math.max(needIn, inUp);
  for (const a of BREAKER_RATINGS_A) {
    if (a <= inUp || a > capIn || a >= 800) continue;
    const type: BreakerType = up.selectedBreakerType === 'MCB' && a <= 63 ? 'MCB' : 'MCCB';
    const series = resolveEquipmentModel(brand, type, a, up.selectedBreakerIcuKa);
    const v = lookupVendorSelectivity(brand, { series, curve: type === 'MCB' ? upCurve : upCurve === 'ELEC' ? 'ELEC' : 'TM', inA: a }, dn);
    if (ok(v)) {
      opts.push({
        text: `nâng ${upName} lên ${a}A (${show(v!)}); kiểm tra cáp cấp tủ ${up.code} có Iz ≥ ${a}A`,
        action: { label: `${up.code}: CB ${a}A`, kind: 'SET_BREAKER_IN', valueNum: a, targetNodeId: up.nodeId },
      });
      break;
    }
  }
  // 2a. Cùng cỡ, bộ cắt MicroLogic (ComPacT NSX100–250 đang TM-D)
  const upSeries = up.equipmentSeries.split(' + ')[0];
  if (upSeries === 'ComPacT NSX100–250' && up.selectedBreakerCurve !== 'ELEC') {
    const v = lookupVendorSelectivity(brand, { series: upSeries, curve: 'ELEC', inA: inUp }, dn);
    if (ok(v))
      opts.push({
        text: `giữ cỡ ${inUp}A, đổi ${upName} sang bộ cắt MicroLogic (${show(v!)}) — không đổi cáp`,
        action: { label: `${up.code}: MicroLogic`, kind: 'SET_BREAKER_ELEC', targetNodeId: up.nodeId },
      });
  }
  // 2b. EasyPact CVS (không có bảng chọn lọc trong LVPED318033EN) → ComPacT NSX cùng cỡ (Icu ≥ 36 kA)
  if (upSeries === 'EasyPact CVS100–250') {
    const v = lookupVendorSelectivity(brand, { series: 'ComPacT NSX100–250', curve: upCurve, inA: inUp }, dn);
    if (ok(v))
      opts.push({
        text: `giữ cỡ ${inUp}A, đổi ${upName} từ EasyPact CVS sang ComPacT NSX (Icu ≥ 36kA; ${show(v!)})`,
        action: { label: `${up.code}: ComPacT NSX`, kind: 'SET_BREAKER_ICU', valueNum: 36, valueNum2: inUp, targetNodeId: up.nodeId },
      });
  }
  const anyVendor = !!res.selectivityVendor;
  // 3. Ước tính nhiệt-từ (khi không có bảng hãng)
  if (!anyVendor) {
    const tmMult = (a: number) => (a > 63 ? magTripMultiplier('TM', 'MCCB', 'min') : magTripMultiplier('C', 'MCB', 'min'));
    const tmIn = BREAKER_RATINGS_A.find((a) => a >= Math.max(needIn, inUp) && a * tmMult(a) >= ikBusKa * 1000);
    if (tmIn && tmIn > inUp && tmIn <= capIn)
      opts.push({
        text: `CB nhiệt-từ cấp trên ${tmIn}A (ước tính Is ≈ ${((tmIn * tmMult(tmIn)) / 1000).toFixed(1)}kA ≥ Ik3 ${ikBusKa.toFixed(1)}kA tại tủ); kiểm tra cáp cấp tủ Iz ≥ ${tmIn}A`,
        action: { label: `${up.code}: CB ${tmIn}A`, kind: 'SET_BREAKER_IN', valueNum: tmIn, targetNodeId: up.nodeId },
      });
  }
  // Không có cách rẻ bằng đổi CB: bỏ cấp trung gian (cỡ CB lộ gần bằng CB cấp tủ, hoặc tủ nhỏ)
  if (!opts.length && up.parentId)
    opts.push({
      text: `cấp trực tiếp lộ ${res.code} từ tủ phía trên ${up.code} (thanh cái / phân đoạn PCCC), bỏ CB cấp tủ trung gian — chọn lọc khi đó xét với CB cấp tủ lớn hơn`,
    });
  // 4. Bộ cắt điện tử LSI — chi phí cao nhất, để cuối
  const elecIn = pickStandardBreakerIn(Math.max(needIn, inUp, 16));
  const frame = elecIn >= 800 ? 'ACB' : elecIn < MIN_ELECTRONIC_MCCB_A ? 'MCCB khung 100AF' : 'MCCB';
  opts.push({
    text: `${upName} dùng ${frame} bộ cắt điện tử LSI, Ir = ${elecIn}A, đặt tsd cấp trên lớn hơn cấp dưới ≥ 1 bậc${elecIn === inUp ? '' : `; kiểm tra cáp cấp tủ Iz ≥ ${elecIn}A`} (chi phí cao nhất)`,
    action: {
      label: `${up.code}: CB điện tử ${elecIn}A`,
      kind: 'SET_BREAKER_ELEC',
      valueNum: elecIn,
      valueNum2: up.selectedBreakerIcuKa,
      targetNodeId: up.nodeId,
    },
  });
  const text = opts.map((o, i) => `Phương án ${i + 1}: ${o.text}.`).join(' ');
  const tail = anyVendor
    ? `Hiện tại: ${res.selectivityLabel}.`
    : vendorNote;
  const acts = opts.map((o) => o.action).filter((a): a is CheckIssueAction => !!a);
  return { text: `${text} ${tail}`, action: acts[0], secondaryAction: acts[1] };
}

/**
 * Mạch PCCC / an toàn (phải chạy khi cháy): sự cố ở một mạch không được làm mất mạch an toàn khác
 * (IEC 60364-5-56 §560.7) → chọn lọc phải toàn phần. Lộ thường chỉ ghi chú (INFO).
 */
function markSafetySelectivity(res: CalculatedNodeResult, nodesById: Record<string, CalculatedNodeResult>): void {
  if (res.selectivityStatus !== 'NONE' && res.selectivityStatus !== 'PARTIAL') return;
  const note = 'Mạch PCCC / an toàn: cần chọn lọc toàn phần (IEC 60364-5-56 §560.7, QCVN 06:2022) để sự cố ở mạch này không làm mất nguồn các mạch PCCC khác.';
  const fix = safetySelectivityFix(res, res.parentId ? nodesById[res.parentId] : undefined);
  const sel = res.issues.find((i) => i.code === 'SELECTIVITY');
  if (sel) {
    if (sel.severity === 'WARNING') return;
    sel.severity = 'WARNING';
    sel.message = sel.message.replace(/ Lộ thường:.*$/, '');
    sel.recommendation = `${note} ${fix.text}`;
    sel.action = fix.action ?? sel.action;
    sel.secondaryAction = fix.secondaryAction ?? sel.secondaryAction;
  } else if (!res.issues.some((i) => i.code === 'SELECTIVITY_PARTIAL')) {
    res.issues.push({
      code: 'SELECTIVITY_PARTIAL',
      severity: 'WARNING',
      message: `Chỉ đạt chọn lọc một phần với CB cấp trên (${res.selectivityLabel}).`,
      recommendation: `${note} ${fix.text}`,
      action: fix.action,
      secondaryAction: fix.secondaryAction,
    });
  }
  if (res.status === 'PASS') res.status = 'WARNING';
}

/**
 * Chuẩn hóa danh sách Trạm biến áp & Tủ tổng MSB từ Project (tương thích ngược dự án 1 trạm cũ)
 */
export function getNormalizedSubstations(project: Project): SubstationUnit[] {
  if (project.substations && project.substations.length > 0) {
    return project.substations;
  }
  return [
    {
      id: 'sub-1',
      code: 'TBA-01',
      name: project.transformer?.name || 'Trạm biến áp TBA-01',
      transformer: project.transformer,
      msbs: [
        {
          id: project.rootMsb.id,
          rootMsb: project.rootMsb,
          capacitor: project.capacitor,
          generator: project.generator,
        },
      ],
    },
  ];
}

/**
 * Bước 1: Tổng hợp phụ tải từ các nhánh lá lên các cấp tủ phân phối (TCVN 9206)
 */
function aggregateLoads(
  node: DistributionNode,
  settings: { voltageLineV: number; voltagePhaseV: number } & KatSettings,
  map: Record<string, AggregatedLoad>,
  /** Tải có hoạt động trong chế độ đang xét (không truyền = mọi tải hoạt động) */
  isActive?: (loadId: string) => boolean
): AggregatedLoad {
  // Phụ tải, hoặc tủ chưa có tải con nhưng có P đặt (tủ gộp tải) → tính theo P đặt của chính nút
  if (isPowerLeaf(node)) {
    const on = !isActive || isActive(node.id) ? 1 : 0;
    const eff = Math.max(0.5, Math.min(1, node.efficiency || 1));
    const cosPhi = Math.max(0.4, Math.min(0.999, node.cosPhi || 0.85));
    const ksd = loadKsd(node);
    const pInput = node.ratedPowerKw / eff;
    const activeKw = pInput * ksd * on;
    const tanPhi = Math.sqrt(1 - cosPhi * cosPhi) / cosPhi;
    const reactiveKvar = activeKw * tanPhi;
    const apparentKva = Math.sqrt(activeKw * activeKw + reactiveKvar * reactiveKvar);
    // Ksd = 0 (thiết bị dự phòng, VD bơm PCCC dự phòng): không cộng vào tủ cấp nguồn,
    // nhưng CB / cáp riêng của lộ vẫn chọn theo công suất đầy đủ khi thiết bị chạy thay thế
    // Phụ tải (lộ cuối): CB / cáp chọn theo dòng định mức của thiết bị, KHÔNG nhân Ksd
    // (IEC 60364-4-43 / Ecodial: ku chỉ dùng khi cộng tải lên tủ). Tủ gộp tải: Ksd/Kdt là hệ số đồng thời
    // của các tải bên trong tủ → vẫn áp vào dòng của chính tủ.
    const fullKva = (pInput * on) / cosPhi;
    const ownKva = ksd === 0 || node.kind === 'LOAD' ? fullKva : apparentKva;

    // Kat chỉ dùng khi chọn CB (In ≥ Kat × Ib), không nhân vào Ib (IEC 60364-4-43: Ib ≤ In ≤ Iz)
    const sf = getNodeSafetyFactor(node, settings);
    const is1P = node.phase !== '3P';
    const designCurrentA = is1P
      ? (ownKva * 1000) / settings.voltagePhaseV
      : (ownKva * 1000) / (Math.sqrt(3) * settings.voltageLineV);

    // Dòng pha cộng lên tủ: theo tải tính toán có Ksd (thiết bị dự phòng Ksd = 0 không góp)
    const phaseI =
      ksd === 0
        ? 0
        : is1P
          ? (apparentKva * 1000) / settings.voltagePhaseV
          : (apparentKva * 1000) / (Math.sqrt(3) * settings.voltageLineV);
    const phaseCurrentsA = { L1: 0, L2: 0, L3: 0 };
    if (node.phase === '3P') {
      phaseCurrentsA.L1 = phaseI;
      phaseCurrentsA.L2 = phaseI;
      phaseCurrentsA.L3 = phaseI;
    } else if (node.phase === '1P_L1') {
      phaseCurrentsA.L1 = phaseI;
    } else if (node.phase === '1P_L2') {
      phaseCurrentsA.L2 = phaseI;
    } else {
      phaseCurrentsA.L3 = phaseI;
    }

    const res: AggregatedLoad = {
      installedKw: node.ratedPowerKw,
      activeKw,
      reactiveKvar,
      apparentKva,
      cosPhi,
      safetyFactor: sf,
      designCurrentA,
      phaseCurrentsA,
    };
    map[node.id] = res;
    return res;
  }

  // Panel (MSB / DB)
  let sumInstalled = 0;
  let sumP = 0;
  let sumQ = 0;
  let sumL1 = 0;
  let sumL2 = 0;
  let sumL3 = 0;

  for (const child of node.children) {
    const childAgg = aggregateLoads(child, settings, map, isActive);
    sumInstalled += childAgg.installedKw;
    sumP += childAgg.activeKw;
    sumQ += childAgg.reactiveKvar;
    sumL1 += childAgg.phaseCurrentsA.L1;
    sumL2 += childAgg.phaseCurrentsA.L2;
    sumL3 += childAgg.phaseCurrentsA.L3;
  }

  // Kdt tủ (nguyên lý: engine/demandFactor.ts — Ksd đã nhân ở từng tải, Kdt tủ thường 0.8–1.0)
  const kdt = clampPanelKdt(node.demandFactor);
  const sf = getNodeSafetyFactor(node, settings);
  const activeKw = sumP * kdt;
  const reactiveKvar = sumQ * kdt;
  const apparentKva = Math.sqrt(activeKw * activeKw + reactiveKvar * reactiveKvar);
  const cosPhi = apparentKva > 0.001 ? Math.min(0.999, activeKw / apparentKva) : 0.9;
  // Tủ cấp 1 pha (pha khai báo 1P, hoặc tủ UPS 1 pha vào): Ib = S / U pha, dồn lên đúng pha đó
  const panel1P = isSinglePhaseSupply(node);
  const designCurrentA =
    apparentKva <= 0
      ? 0
      : panel1P
        ? (apparentKva * 1000) / settings.voltagePhaseV
        : (apparentKva * 1000) / (Math.sqrt(3) * settings.voltageLineV);
  if (panel1P) {
    const ph = node.phase === '1P_L2' ? 'L2' : node.phase === '1P_L3' ? 'L3' : 'L1';
    sumL1 = sumL2 = sumL3 = 0;
    const iPh = kdt > 0 ? designCurrentA / kdt : 0;
    if (ph === 'L1') sumL1 = iPh;
    else if (ph === 'L2') sumL2 = iPh;
    else sumL3 = iPh;
  }

  const res: AggregatedLoad = {
    installedKw: sumInstalled,
    activeKw,
    reactiveKvar,
    apparentKva,
    cosPhi,
    safetyFactor: sf,
    designCurrentA,
    phaseCurrentsA: {
      L1: sumL1 * kdt,
      L2: sumL2 * kdt,
      L3: sumL3 * kdt,
    },
  };
  map[node.id] = res;
  return res;
}

/**
 * Chia ngân sách sụt áp khi tự chọn cáp.
 * Đoạn cấp cho tủ còn n cấp cáp phía dưới chỉ được dùng 1/(n+1) phần sụt áp còn lại của nhánh;
 * ngân sách nhánh = giới hạn nhỏ nhất của các tải bên dưới (có chiếu sáng → giới hạn chiếu sáng).
 * Lộ cuối (phụ tải / tủ gộp tải) dùng toàn bộ phần còn lại.
 */
export function isDropCheckSkipped(
  node: Pick<DistributionNode, 'kind' | 'category' | 'children'>,
  settings: { skipDropLightingSocket?: boolean }
): boolean {
  return (
    !!settings.skipDropLightingSocket &&
    node.kind === 'LOAD' &&
    node.children.length === 0 &&
    (node.category === 'LIGHTING' || node.category === 'SOCKET')
  );
}

/** Số lần tính lại tối đa khi trả phần ΔU thừa cho tuyến cấp tủ */
const DROP_REBALANCE_MAX_ITER = 8;
/** Phần ΔU thừa tuyến cấp tủ được dùng, giảm dần khi nhánh phát sinh lỗi / cảnh báo mới */
const DROP_SPARE_SHARES = [1, 0.5, 0.25, 0];

function makeDropBudget(settings: {
  maxDropPowerPercent: number;
  maxDropLightingPercent: number;
  skipDropLightingSocket?: boolean;
}) {
  const depthMemo = new Map<DistributionNode, number>();
  const allowMemo = new Map<DistributionNode, number>();
  /** Lộ chiếu sáng / ổ cắm bỏ qua ΔU → không tính là một cấp cần chừa ngân sách */
  const counted = (n: DistributionNode) => n.children.filter((c) => !isDropCheckSkipped(c, settings));
  const depth = (n: DistributionNode): number => {
    const hit = depthMemo.get(n);
    if (hit !== undefined) return hit;
    const kids = counted(n);
    const d = kids.length === 0 ? 0 : 1 + Math.max(...kids.map(depth));
    depthMemo.set(n, d);
    return d;
  };
  const minAllowed = (n: DistributionNode): number => {
    const hit = allowMemo.get(n);
    if (hit !== undefined) return hit;
    // Tủ có tải chiếu sáng → tuyến cấp phải chừa ngân sách theo giới hạn chiếu sáng
    // (sụt áp đã mất ở tuyến trên không thể bù bằng cách tăng cáp lộ đèn)
    const kids = counted(n);
    const v =
      n.children.length === 0
        ? n.category === 'LIGHTING'
          ? settings.maxDropLightingPercent
          : settings.maxDropPowerPercent
        : kids.length === 0
          ? settings.maxDropPowerPercent
          : Math.min(...kids.map(minAllowed));
    allowMemo.set(n, v);
    return v;
  };
  return {
    /**
     * Trần ΔU của đoạn = max(phần chia đều của ngân sách còn lại, sàn 30% giới hạn chia theo cấp).
     * Sàn để khi cấp trên đã dùng gần hết giới hạn thì đoạn dưới KHÔNG phóng cáp lên cỡ khổng lồ
     * mà chọn cáp hợp lý và báo lỗi sụt áp (nguyên nhân nằm ở tuyến cấp phía trên).
     */
    segmentCap(node: DistributionNode, upstreamDropPercent: number): number {
      const levels = depth(node);
      const allowed = minAllowed(node);
      const fair = (allowed - upstreamDropPercent) / (levels + 1);
      const floor = (allowed * 0.3) / (levels + 1);
      return Math.max(fair, floor);
    },
    /**
     * ΔU tích lũy lớn nhất được phép tại cuối đoạn cấp tới từng nút để mọi lộ bên dưới giữ nguyên cáp
     * của lượt tính `results` mà vẫn ≤ 95% giới hạn (không rơi vào vùng "gần giới hạn").
     */
    headroom(root: DistributionNode, results: Record<string, CalculatedNodeResult>): Map<string, number> {
      const map = new Map<string, number>();
      const visit = (n: DistributionNode): number => {
        const own = n.category === 'LIGHTING' && n !== root ? settings.maxDropLightingPercent : settings.maxDropPowerPercent;
        let h = own * VOLTAGE_DROP_NEAR_RATIO;
        for (const c of n.children) {
          const hc = visit(c);
          if (!isDropCheckSkipped(c, settings)) h = Math.min(h, hc - (results[c.id]?.segmentDropPercent ?? 0));
        }
        map.set(n.id, h);
        return h;
      };
      visit(root);
      return map;
    },
  };
}

/** Lộ có lỗi / cảnh báo mới (hoặc nặng hơn) so với lượt tính trước; bỏ qua mức Ghi chú */
function hasNewProblem(before: CalculatedNodeResult, after: CalculatedNodeResult): boolean {
  const rank = { INFO: 0, WARNING: 1, FAIL: 2 } as Record<string, number>;
  return after.issues.some((i) => {
    const now = rank[i.severity] ?? 0;
    return now > 0 && !before.issues.some((b) => b.code === i.code && (rank[b.severity] ?? 0) >= now);
  });
}

/**
 * Tính toán chọn cáp, CB, sụt áp và ngắn mạch cho một đoạn dây dẫn
 */
function evaluateSegment(params: {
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
  isSinglePhase: boolean;
  isLighting: boolean;
  agg: AggregatedLoad;
  cable: CableInput;
  breaker: BreakerInput;
  /** Tổng trở pha phía nguồn, R ở 20°C (cho Ik3 max) */
  upstreamImpedance: { rOhm: number; xOhm: number };
  /** Tổng trở vòng sự cố pha–PE phía nguồn (cho Ik1 min) */
  upstreamLoopImpedance: { rOhm: number; xOhm: number };
  upstreamDropPercent: number;
  upstreamBreakerInA: number | null;
  upstreamBreakerType: BreakerType | null;
  upstreamBreakerCurve: BreakerCurve | null;
  /** Dòng sản phẩm CB cấp trên (resolveEquipmentModel) — để tra bảng chọn lọc của hãng */
  upstreamEquipmentSeries?: string;
  /** In tối thiểu của CB (vd. CB tổng MBA → MSB ≥ In MBA) */
  minBreakerInA?: number;
  /** In tối đa hợp lý của CB cấp trên (CB tổng MBA ≈ 1.25 × In MBA) — không gợi ý nâng vượt mức này */
  upstreamMaxBreakerInA?: number;
  voltageLineV: number;
  voltagePhaseV: number;
  allowedDropPercent: number;
  /**
   * Trần sụt áp riêng của đoạn khi TỰ CHỌN cáp (%), dành phần còn lại cho các cấp bên dưới.
   * Không truyền → đoạn được dùng toàn bộ phần sụt áp còn lại (allowed − upstream).
   */
  segmentDropCapPercent?: number;
  /** Lộ cuối (không có lộ con) — chỉ lộ cuối mới báo "tiết diện tối thiểu thừa" */
  isLeaf?: boolean;
  projectBreakerBrand: BreakerBrand;
  upsCalc?: UpsCalculationResult;
  /** Loại phụ tải (lộ ổ cắm → bắt buộc RCD 30mA) */
  category?: DistributionNode['category'];
  /** Bỏ qua kiểm tra sụt áp (lộ chiếu sáng / ổ cắm khi bật tùy chọn dự án): chọn cáp theo Iz + ổn định nhiệt */
  skipDropCheck?: boolean;
  /** Lộ động cơ 3 pha qua bộ khởi động / biến tần: cáp 3 lõi + PE, không có trung tính */
  noNeutral?: boolean;
  /** Tối ưu CB (phương án A / B); không truyền → không tối ưu */
  breakerOpt?: BreakerOptimizeOptions;
  /** Nút không nhập Kat riêng (Kat lấy theo dự án) — chỉ khi đó mới được hạ cấp CB (phương án A) */
  katIsProjectDefault?: boolean;
}): CalculatedNodeResult {
  const {
    nodeId,
    code,
    name,
    kind,
    parentId,
    level,
    substationId,
    substationCode,
    msbId,
    msbCode,
    isSinglePhase,
    agg,
    cable,
    breaker,
    upstreamImpedance,
    upstreamLoopImpedance,
    upstreamDropPercent,
    upstreamBreakerInA,
    upstreamBreakerType,
    upstreamBreakerCurve,
    upstreamEquipmentSeries,
    minBreakerInA,
    upstreamMaxBreakerInA,
    voltageLineV,
    voltagePhaseV,
    allowedDropPercent,
    segmentDropCapPercent,
    projectBreakerBrand,
    upsCalc,
    category,
  } = params;

  const cMax = 1.05;
  const cMin = 0.95;

  // Ngắn mạch 3 pha tại thanh cái đầu nguồn (vị trí đặt CB)
  const zUp = Math.sqrt(
    upstreamImpedance.rOhm * upstreamImpedance.rOhm +
      upstreamImpedance.xOhm * upstreamImpedance.xOhm
  );
  const upstreamIk3Ka = zUp > 0 ? (cMax * voltageLineV) / (Math.sqrt(3) * zUp * 1000) : 0;

  // Chọn CB (nếu tủ có UPS dự phòng thì dòng thiết kế đầu vào bao gồm tổn hao + dòng nạp ắc quy)
  // Ib là dòng thực; Kat (agg.safetyFactor) chỉ là hệ số dự phòng khi chọn In: In ≥ Kat × Ib
  const ib = agg.designCurrentA;
  const kat = agg.safetyFactor;
  const feederDesignCurrentA =
    upsCalc && upsCalc.enabled ? Math.max(ib, upsCalc.inputCurrentWithChargeA) : ib;
  const minInA = minBreakerInA ?? 0;
  /** In tối thiểu cần cho một dòng tải cho trước (đã gồm Kat và ràng buộc In MBA) */
  const requiredBreakerIn = (currentA: number) =>
    pickStandardBreakerIn(Math.max(currentA * kat, minInA));
  const breakerOpt = params.breakerOpt;
  // Phương án A: chỉ cho tủ (không áp lộ tải cuối — động cơ cần dự phòng dòng khởi động), CB tự chọn, Kat theo dự án
  const optimizedPanelIn =
    breaker.autoSelect && breakerOpt?.downsize && kind !== 'LOAD' && params.katIsProjectDefault
      ? pickOptimizedPanelBreakerIn(feederDesignCurrentA, kat, breakerOpt.katMin, minInA)
      : null;
  const selectedBreakerInA = breaker.autoSelect
    ? optimizedPanelIn?.inA ?? requiredBreakerIn(feederDesignCurrentA)
    : breaker.manualInA;
  const breakerDownsized = !!optimizedPanelIn?.downsized;
  const selectedBreakerType = breaker.autoSelect
    ? pickDefaultBreakerType(selectedBreakerInA, kind)
    : breaker.type;
  const selectedBreakerIcuKa = breaker.autoSelect
    ? pickStandardIcu(upstreamIk3Ka, selectedBreakerType)
    : breaker.manualIcuKa;
  const selectedBreakerCurve: BreakerCurve = breaker.autoSelect
    ? selectedBreakerType === 'MCB'
      ? breaker.curve === 'B'
        ? 'B' // giữ đường cong B đã chọn (vd. do "Tự động khắc phục" để đạt cắt từ)
        : 'C'
      : selectedBreakerType === 'ACB' ||
          (breaker.curve === 'ELEC' && selectedBreakerInA >= MIN_ELECTRONIC_MCCB_A) ||
          // Phương án B: MCCB tủ cỡ lớn dùng bộ cắt điện tử (NSX400/630 chỉ có Micrologic)
          (breakerOpt?.electronicIr && kind !== 'LOAD' && selectedBreakerInA >= AUTO_ELECTRONIC_PANEL_MCCB_A)
        ? 'ELEC' // giữ bộ cắt điện tử đã chọn cho MCCB (vd. do "Tự động khắc phục" để đạt cắt nguồn)
        : 'TM'
    : breaker.curve;
  const isdMultiple = selectedBreakerCurve === 'ELEC' ? clampIsd(breaker.isdMultiple) : undefined;
  /**
   * Phương án B: Ir của bộ cắt điện tử chỉnh sát Kat × Ib (CB tự chọn). Dòng bảo vệ quá tải của lộ
   * (protA) = Ir khi có chỉnh, ngược lại = In — dùng chọn cáp (Iz ≥ Ir), kiểm tra quá tải và ngưỡng Isd × Ir.
   */
  const breakerIrA =
    breaker.autoSelect && breakerOpt?.electronicIr && selectedBreakerCurve === 'ELEC'
      ? pickElectronicIrA(
          selectedBreakerInA,
          Math.max(feederDesignCurrentA * kat, feederDesignCurrentA / CB_HIGH_LOAD_RATIO, minInA)
        )
      : undefined;
  const irAdjusted = breakerIrA !== undefined && breakerIrA < selectedBreakerInA;
  const protA = irAdjusted ? breakerIrA! : selectedBreakerInA;
  /** Ký hiệu dòng bảo vệ trong thông báo: "Ir CB (2125A)" hoặc "In CB (2500A)" */
  const protLabel = irAdjusted ? `Ir CB (${protA}A)` : `In CB (${protA}A)`;

  // Chống dòng rò 30mA: bắt buộc cho lộ ổ cắm ≤ 32A (IEC 60364-4-41 §411.3.3), áp dụng cho mọi lộ ổ cắm.
  // MCB → RCBO (IEC 61009-1); MCCB → MCCB + khối RCD. ACB không áp dụng.
  const rcdMode = breaker.rcdMode ?? 'AUTO';
  const rcdWanted =
    kind === 'LOAD' && (rcdMode === 'ON' || (rcdMode === 'AUTO' && category === 'SOCKET'));
  const rcdDevice: 'RCBO' | 'MCCB+RCD' | null =
    rcdWanted && selectedBreakerType !== 'ACB'
      ? selectedBreakerType === 'MCB'
        ? 'RCBO'
        : 'MCCB+RCD'
      : null;

  // Hệ số hiệu chỉnh cáp K1 * K2
  const k1 = getTempFactorK1(cable.ambientTempC, cable.insulation, cable.method);
  const k2 = getGroupingFactorK2(cable.groupingCircuits, cable.method);
  const kTotal = Number((k1 * k2).toFixed(3));
  const thermalK = getThermalConstantK(cable.material, cable.insulation);

  // Kiểm tra ổn định nhiệt ngắn mạch S_min (IEC 60364-4-43 / IEC 60898-1 / IEC 60947-2)
  // Lộ 1 pha dùng dòng sự cố pha-trung tính (~0.85 × Ik3), lộ 3 pha dùng Ik3 đầu nguồn
  const thermalFaultKa = isSinglePhase ? upstreamIk3Ka * 0.85 : upstreamIk3Ka;
  const thermalFaultA = thermalFaultKa * 1000;
  let minThermalSectionMm2 = 0;
  /** I²t dùng kiểm tra nhiệt (A²s) và căn cứ (hãng / dòng CB / nguồn số liệu) */
  let thermalI2t = 0;
  let thermalI2tBasis = '';
  if (selectedBreakerType === 'MCB') {
    // MCB Class 3 hạn dòng cắt, giới hạn năng lượng xuyên qua I²t
    const baseI2tAt10kA =
      selectedBreakerInA <= 16
        ? 35000
        : selectedBreakerInA <= 32
          ? 65000
          : selectedBreakerInA <= 63
            ? 115000
            : 180000;
    const limitedI2t =
      baseI2tAt10kA * Math.pow(Math.max(1, thermalFaultKa) / 10, 1.15);
    const unLimitedI2t = thermalFaultA * thermalFaultA * 0.015;
    minThermalSectionMm2 = Math.sqrt(Math.min(unLimitedI2t, limitedI2t)) / thermalK;
  } else if (selectedBreakerType === 'MCCB' && selectedBreakerInA <= 630) {
    // MCCB khung ≤ 630A là loại hạn dòng: I²t lọt qua lấy theo đường cong hạn dòng của ĐÚNG dòng CB
    // hãng được đề xuất (data/letThrough.ts), thay vì I²·t của dòng ngắn mạch kỳ vọng
    // (cách cũ đẩy cáp lộ nhỏ quá lớn, vd. MCCB 16A → 35mm²).
    const thermalBrand: BreakerBrand =
      breaker.brand && breaker.brand !== 'PROJECT_DEFAULT' ? breaker.brand : projectBreakerBrand;
    const series = resolveEquipmentModel(
      thermalBrand,
      'MCCB',
      selectedBreakerInA,
      selectedBreakerIcuKa
    );
    const lt = mccbLetThroughI2t(thermalBrand, series, selectedBreakerInA, thermalFaultKa);
    const tripTimeS = selectedBreakerInA <= 100 ? 0.015 : selectedBreakerInA <= 250 ? 0.025 : 0.045;
    const unLimitedI2t = thermalFaultA * thermalFaultA * tripTimeS;
    thermalI2t = Math.min(unLimitedI2t, lt.i2t);
    thermalI2tBasis = lt.basis;
    minThermalSectionMm2 = Math.sqrt(thermalI2t) / thermalK;
  } else {
    // ACB / MCCB khung lớn: không hạn dòng đáng kể → I²·t với thời gian cắt
    const tripTimeS = selectedBreakerType === 'MCCB' ? 0.045 : 0.1;
    minThermalSectionMm2 = (thermalFaultA * Math.sqrt(tripTimeS)) / thermalK;
  }

  const cosPhi = agg.cosPhi;
  const sinPhi = Math.sqrt(Math.max(0, 1 - cosPhi * cosPhi));

  // Tỷ số R(θ làm việc)/R(20°C): XLPE 90°C, PVC 70°C; α20 Cu 0.00393, Al 0.00403 /°C
  const conductorAlpha = cable.material === 'Al' ? 0.00403 : 0.00393;
  const conductorOperatingTempC = cable.insulation === 'PVC' ? 70 : 90;
  const conductorTempRatio = 1 + conductorAlpha * (conductorOperatingTempC - 20);

  const computeCableMetrics = (sectionMm2: number, runs: number) => {
    const row =
      CABLE_TABLE.find((r) => r.sectionMm2 === sectionMm2) ||
      CABLE_TABLE[CABLE_TABLE.length - 1];
    const elec = getCableRowElectrical(
      row,
      cable.material,
      cable.insulation,
      cable.method,
      isSinglePhase
    );
    const baseAmpacityA = elec.iz0;
    const correctedAmpacityA = Number((elec.iz0 * kTotal * runs).toFixed(1));

    // R trong bảng tra ở nhiệt độ làm việc (XLPE 90°C / PVC 70°C) → dùng cho sụt áp & Ik1 min
    const rSeg = (elec.rOhmKm * cable.lengthM) / (1000 * runs);
    const xSeg = (elec.xOhmKm * cable.lengthM) / (1000 * runs);
    // R quy về 20°C cho Ik3 max (IEC 60909-0 §5.4: Ik max dùng R ở 20°C)
    const rSegCold = rSeg / conductorTempRatio;
    // Dây PE đi kèm từng sợi cáp (tiết diện theo IEC 60364-5-54) → điện trở dây bảo vệ của đoạn
    const peSection = pickStandardPeSection(row.sectionMm2);
    const peRow = CABLE_TABLE.find((r) => r.sectionMm2 === peSection) || row;
    const peElec = getCableRowElectrical(
      peRow,
      cable.material,
      cable.insulation,
      cable.method,
      isSinglePhase
    );
    const rPeSeg = (peElec.rOhmKm * cable.lengthM) / (1000 * runs);

    const bFactor = isSinglePhase ? 2 : Math.sqrt(3);
    const uRef = isSinglePhase ? voltagePhaseV : voltageLineV;
    const segmentDropPercent =
      uRef > 0
        ? ((bFactor * ib * cable.lengthM * (elec.rOhmKm * cosPhi + elec.xOhmKm * sinPhi)) /
            (1000 * runs * uRef)) *
          100
        : 0;

    return {
      sectionMm2: row.sectionMm2,
      runs,
      baseAmpacityA,
      correctedAmpacityA,
      rSeg,
      xSeg,
      rSegCold,
      rPeSeg,
      segmentDropPercent,
    };
  };

  let chosen = computeCableMetrics(cable.manualSectionMm2, Math.max(1, cable.manualRuns));
  /** Cáp tự chọn nếu bỏ "tiết diện tổng tối thiểu" (chỉ khi mức tối thiểu đang làm cáp lớn hơn mức cần) */
  let unflooredChoice: ReturnType<typeof computeCableMetrics> | null = null;

  if (cable.autoSelect) {
    /** Chọn cáp tự động với tiết diện tổng tối thiểu minTotal */
    const autoPick = (minTotal: number) => {
    const fixedRuns =
      cable.preferredRuns && cable.preferredRuns >= 1
        ? Math.min(10, Math.round(cable.preferredRuns))
        : null;
    const maxRuns = fixedRuns ?? (kind === 'MSB' ? 10 : kind === 'MDB' ? 8 : kind === 'DB' ? 6 : 4);
    /**
     * Danh sách phương án xếp theo tổng tiết diện tăng dần (đồng ít nhất = rẻ nhất);
     * bằng nhau thì ưu tiên NHIỀU sợi nhỏ hơn (vd 2×150 trước 1×300) — tuyến lớn đi nhiều sợi song song.
     */
    const candidates: { sectionMm2: number; runs: number }[] = [];
    for (let runs = fixedRuns ?? 1; runs <= maxRuns; runs++) {
      for (const row of CABLE_TABLE) {
        if (fixedRuns === null && runs > 1 && row.sectionMm2 < MIN_PARALLEL_SECTION_MM2) continue;
        if (row.sectionMm2 * runs < minTotal) continue;
        candidates.push({ sectionMm2: row.sectionMm2, runs });
      }
    }
    candidates.sort((a, b) => a.sectionMm2 * a.runs - b.sectionMm2 * b.runs || b.runs - a.runs);
    /** Phương án rẻ nhất thỏa dòng cho phép, ổn định nhiệt và điều kiện okDrop */
    const pickCheapest = (okDrop: (segDrop: number) => boolean) => {
      for (const c of candidates) {
        const candidate = computeCableMetrics(c.sectionMm2, c.runs);
        if (
          candidate.correctedAmpacityA >= protA &&
          candidate.sectionMm2 * c.runs >= minThermalSectionMm2 &&
          okDrop(candidate.segmentDropPercent)
        ) {
          return candidate;
        }
      }
      return null;
    };
    const remainingBudget = allowedDropPercent - upstreamDropPercent;
    // Chia ngân sách sụt áp theo cấp: đoạn cấp cho tủ chỉ dùng phần của mình, để dành cho lộ ra phía dưới
    // (trước đây đoạn trên dùng hết ngân sách → lộ cuối vài kW phải phóng cáp lên hàng chục mm²)
    // Trần có thể lớn hơn phần còn lại khi cấp trên đã dùng gần hết → chấp nhận báo lỗi thay vì phóng cáp
    // Không đạt trần → nới dần (×1.5, ×2, ×3) để vẫn chọn phương án gần mục tiêu nhất (thêm sợi song song)
    // thay vì nhảy thẳng tới phương án rẻ nhất trong toàn bộ ngân sách.
    if (params.skipDropCheck) {
      return pickCheapest(() => true) ?? computeCableMetrics(CABLE_TABLE[CABLE_TABLE.length - 1].sectionMm2, maxRuns);
    }
    const segCap = segmentDropCapPercent;
    const pickRelaxed = (cap: number) => {
      for (const f of [1, 1.5, 2, 3]) {
        const lim = cap * f;
        if (f > 1 && lim >= remainingBudget) break;
        const c = pickCheapest((d) => d <= lim);
        if (c) return c;
      }
      return null;
    };
    return (
      (segCap !== undefined ? pickRelaxed(segCap) : null) ??
      pickCheapest((d) => d <= remainingBudget) ??
      // Không thể đạt ΔU tích lũy chỉ bằng đoạn này (sụt áp cấp trên đã gần/vượt ngưỡng):
      // KHÔNG phóng to cáp lộ đến cỡ lớn nhất (lãng phí) — chọn cáp hợp lý với ΔU đoạn ≤ 30% ngưỡng
      // và báo nguyên nhân ở cấp trên; "Tự động khắc phục" sẽ tăng cáp cấp trên nếu kinh tế hơn.
      (remainingBudget < allowedDropPercent * 0.5
        ? pickCheapest((d) => d <= allowedDropPercent * 0.3)
        : null) ??
      computeCableMetrics(CABLE_TABLE[CABLE_TABLE.length - 1].sectionMm2, maxRuns)
    );
    };
    /** Tiết diện tổng tối thiểu do người dùng / "Tự động khắc phục" đặt (vẫn giữ chế độ tự chọn) */
    const minTotalSet = Math.max(0, cable.minTotalSectionMm2 ?? 0);
    chosen = autoPick(minTotalSet);
    if (minTotalSet > 0 && params.isLeaf) {
      const free = autoPick(0);
      // Cáp nhỏ hơn vẫn đạt sụt áp với biên (không rơi vào vùng "gần giới hạn")
      if (
        free.sectionMm2 * free.runs < chosen.sectionMm2 * chosen.runs &&
        upstreamDropPercent + free.segmentDropPercent <= allowedDropPercent * VOLTAGE_DROP_NEAR_RATIO
      ) {
        unflooredChoice = free;
      }
    }
  }

  // ---- Tùy chọn busway (thanh dẫn 3P+N+PE, IEC 61439-6) thay cho cáp, chỉ lộ 3 pha ----
  const isBusway = cable.conductor === 'BUSWAY' && !isSinglePhase;
  let busway: (typeof BUSWAY_CATALOG)[number] | undefined;
  /** I²t xuyên qua CB (A²s) — với busway dùng kiểm tra Icw thay cho S_min của cáp */
  const faultI2t = thermalI2t || Math.pow(minThermalSectionMm2 * thermalK, 2);
  if (isBusway) {
    const kAmb = buswayAmbientFactor(cable.ambientTempC);
    const alFactor = cable.material === 'Al' ? 1.6 : 1;
    const bwMetrics = (spec: (typeof BUSWAY_CATALOG)[number]) => {
      const rOhmKm = spec.rCuMOhmM * alFactor; // mΩ/m = Ω/km
      const rSeg = (rOhmKm * cable.lengthM) / 1000;
      const xSeg = (spec.xMOhmM * cable.lengthM) / 1000;
      return {
        sectionMm2: 0,
        runs: 1,
        baseAmpacityA: spec.ratedA,
        correctedAmpacityA: Number((spec.ratedA * kAmb).toFixed(1)),
        rSeg,
        xSeg,
        rSegCold: rSeg / conductorTempRatio,
        // Dây PE: vỏ busway / thanh PE — lấy bằng R pha (thiên an toàn cho Ik1 min)
        rPeSeg: rSeg,
        segmentDropPercent:
          voltageLineV > 0
            ? ((Math.sqrt(3) * ib * cable.lengthM * (rOhmKm * cosPhi + spec.xMOhmM * sinPhi)) / (1000 * voltageLineV)) * 100
            : 0,
      };
    };
    if (cable.autoSelect) {
      const ok = BUSWAY_CATALOG.filter(
        (b) => b.ratedA * kAmb >= protA && (b.icwKa * 1000) ** 2 >= faultI2t
      );
      const pick = (lim: number) => ok.find((b) => bwMetrics(b).segmentDropPercent <= lim);
      const remaining = allowedDropPercent - upstreamDropPercent;
      busway =
        (segmentDropCapPercent !== undefined ? pick(segmentDropCapPercent) ?? pick(segmentDropCapPercent * 2) : undefined) ??
        pick(remaining) ??
        ok[0] ??
        BUSWAY_CATALOG[BUSWAY_CATALOG.length - 1];
    } else {
      busway =
        BUSWAY_CATALOG.find((b) => b.ratedA >= (cable.buswayRatingA || protA)) ??
        BUSWAY_CATALOG[BUSWAY_CATALOG.length - 1];
    }
    chosen = bwMetrics(busway);
    minThermalSectionMm2 = 0; // ổn định nhiệt kiểm tra bằng Icw bên dưới
  }

  // Tổng trở pha (R 20°C) & ngắn mạch 3 pha cực đại tại cuối đoạn cáp
  const rTot = upstreamImpedance.rOhm + chosen.rSegCold;
  const xTot = upstreamImpedance.xOhm + chosen.xSeg;
  const zTot = Math.sqrt(rTot * rTot + xTot * xTot);

  const ik3MaxKa = zTot > 0 ? (cMax * voltageLineV) / (Math.sqrt(3) * zTot * 1000) : 0;
  const rxRatio = xTot > 0 ? rTot / xTot : 1;
  const kappa = 1.02 + 0.98 * Math.exp(-3 * rxRatio);
  const ipkKa = kappa * Math.sqrt(2) * ik3MaxKa;

  // Ngắn mạch 1 pha (pha–PE) cực tiểu cuối tuyến, sơ đồ TN-S.
  // Vòng sự cố = vòng phía nguồn (đã gồm cả dây pha + PE các đoạn cấp trên) + đoạn này.
  // Hệ số 1.15 đưa R từ nhiệt độ làm việc lên nhiệt độ khi sự cố (≈1.5×R20, IEC 60909-0 Ik min).
  const LOOP_HOT_FACTOR = 1.15;
  const loopSegR = (c: { rSeg: number; rPeSeg: number }) => LOOP_HOT_FACTOR * (c.rSeg + c.rPeSeg);
  const rLoop = upstreamLoopImpedance.rOhm + loopSegR(chosen);
  const xLoop = upstreamLoopImpedance.xOhm + 2 * chosen.xSeg;
  const zLoop = Math.sqrt(rLoop * rLoop + xLoop * xLoop);
  const ik1MinKa = zLoop > 0 ? (cMin * voltagePhaseV) / (zLoop * 1000) : 0;

  const cumulativeDropPercent = upstreamDropPercent + chosen.segmentDropPercent;

  // Helper tìm phương án cáp thay thế đạt chuẩn cho khuyến nghị điều chỉnh
  const findRecommendedCableText = (
    minIzTarget: number,
    maxSegDropPct: number,
    minSecTotal: number
  ): { text: string; iz: number; sectionMm2: number; runs: number } | null => {
    for (let runs = chosen.runs; runs <= 10; runs++) {
      for (const row of CABLE_TABLE) {
        if (runs > 1 && row.sectionMm2 < MIN_PARALLEL_SECTION_MM2) continue;
        const m = computeCableMetrics(row.sectionMm2, runs);
        if (
          m.correctedAmpacityA >= minIzTarget &&
          m.segmentDropPercent <= maxSegDropPct &&
          m.sectionMm2 * runs >= minSecTotal
        ) {
          return {
            text: formatCableLabel(cable, m.sectionMm2, m.runs, isSinglePhase, category, params.noNeutral),
            iz: m.correctedAmpacityA,
            sectionMm2: m.sectionMm2,
            runs: m.runs,
          };
        }
      }
    }
    return null;
  };

  // Kiểm tra các điều kiện kỹ thuật
  const issues: CheckIssue[] = [];

  // Ghi chú tối ưu CB (phương án A / B) — INFO, không ảnh hưởng trạng thái
  if (breakerDownsized || irAdjusted) {
    const fullIn = requiredBreakerIn(feederDesignCurrentA);
    issues.push({
      code: 'CB_OPTIMIZED',
      severity: 'INFO',
      message: breakerDownsized
        ? `CB tủ hạ 1 cấp: ${fullIn}A → ${selectedBreakerInA}A (Kat × Ib = ${(kat * feederDesignCurrentA).toFixed(0)}A; In / Ib = ${(selectedBreakerInA / feederDesignCurrentA).toFixed(2)}).`
        : `Bộ cắt điện tử chỉnh Ir = ${protA}A (${(protA / selectedBreakerInA).toFixed(2)} × In ${selectedBreakerInA}A) sát Kat × Ib = ${(kat * feederDesignCurrentA).toFixed(0)}A; cáp chọn theo Ir.`,
      recommendation: breakerDownsized
        ? `Tối ưu tự động (thông tin dự án → Tự tối ưu CB tủ). Cần giữ dự phòng Kat đầy đủ: nhập Kat riêng cho tủ hoặc tắt tùy chọn A.`
        : `Ghi rõ giá trị chỉnh Ir trên sơ đồ / bảng thiết bị. Tắt tùy chọn B trong thông tin dự án nếu muốn chọn cáp theo In khung.`,
    });
  }

  if (ib > protA) {
    const recIn = requiredBreakerIn(ib);
    issues.push({
      code: 'CB_OVERLOAD',
      severity: 'FAIL',
      message: `Dòng tải Ib (${ib.toFixed(1)}A) vượt quá ${protLabel}.`,
      recommendation: `Nâng dòng định mức CB lên tối thiểu ${recIn}A (In ≥ Kat×Ib = ${kat.toFixed(2)}×${ib.toFixed(1)}A) hoặc bật "Tự chọn CB"; đồng thời đảm bảo cáp có Iz ≥ ${recIn}A.`,
      action: { label: `Nâng CB → ${recIn}A`, kind: 'SET_BREAKER_IN', valueNum: recIn },
      secondaryAction: !breaker.autoSelect
        ? { label: 'Bật Tự chọn CB', kind: 'SET_BREAKER_AUTO' }
        : undefined,
    });
  } else if (upsCalc && upsCalc.enabled && upsCalc.inputCurrentWithChargeA > protA) {
    const recIn = requiredBreakerIn(upsCalc.inputCurrentWithChargeA);
    issues.push({
      code: 'UPS_FEEDER_CB',
      severity: 'FAIL',
      message: `Dòng đầu vào UPS gồm nạp ắc quy (${upsCalc.inputCurrentWithChargeA.toFixed(1)}A) vượt quá ${protLabel} cấp nguồn.`,
      recommendation: `Nâng CB đầu vào tủ UPS lên tối thiểu ${recIn}A để đủ cấp cả dòng tải và dòng sạc ắc quy (${upsCalc.inputCurrentWithChargeA.toFixed(1)}A).`,
      action: { label: `Nâng CB → ${recIn}A`, kind: 'SET_BREAKER_IN', valueNum: recIn },
    });
  } else if (ib > protA * CB_HIGH_LOAD_RATIO) {
    const recIn = requiredBreakerIn(ib);
    if (recIn > protA) {
      issues.push({
        code: 'CB_HIGH_LOAD',
        severity: 'WARNING',
        message: `CB đang mang tải sát định mức (${((ib / protA) * 100).toFixed(1)}%: Ib=${ib.toFixed(1)}A vs ${irAdjusted ? "Ir" : "In"}=${protA}A), dễ nhảy nhiệt nhầm.`,
        recommendation: `Nên nâng CB lên cấp ${recIn}A (In ≥ Kat×Ib = ${kat.toFixed(2)}×${ib.toFixed(1)}A) để đảm bảo dự phòng nhiệt và tuổi thọ tiếp điểm; kiểm tra cáp đạt Iz ≥ ${recIn}A.`,
        action: { label: `Nâng CB → ${recIn}A`, kind: 'SET_BREAKER_IN', valueNum: recIn },
        secondaryAction: !breaker.autoSelect
          ? { label: 'Bật Tự chọn CB', kind: 'SET_BREAKER_AUTO' }
          : undefined,
      });
    }
  }

  // CB tổng lộ MBA → MSB nhỏ hơn dòng định mức MBA (chỉ xảy ra khi chọn tay)
  if (minInA > 0 && selectedBreakerInA < minInA) {
    const recIn = pickStandardBreakerIn(minInA);
    issues.push({
      code: 'MAIN_CB_BELOW_TR',
      severity: 'WARNING',
      message: `CB tổng (${selectedBreakerInA}A) nhỏ hơn dòng định mức MBA In=${minInA.toFixed(0)}A — không khai thác hết công suất trạm.`,
      recommendation: `Chọn CB tổng ≥ ${recIn}A theo In MBA; cáp/thanh dẫn MBA → MSB phải có Iz ≥ In CB.`,
      action: { label: `Nâng CB tổng → ${recIn}A`, kind: 'SET_BREAKER_IN', valueNum: recIn },
      secondaryAction: !breaker.autoSelect
        ? { label: 'Bật Tự chọn CB', kind: 'SET_BREAKER_AUTO' }
        : undefined,
    });
  }

  if (chosen.correctedAmpacityA < protA) {
    const recCable = findRecommendedCableText(
      protA,
      Math.max(0.5, allowedDropPercent - upstreamDropPercent),
      minThermalSectionMm2
    );
    issues.push({
      code: 'CABLE_AMPACITY',
      severity: 'FAIL',
      message: `Dòng cho phép cáp Iz (${chosen.correctedAmpacityA}A) nhỏ hơn ${protLabel}.`,
      recommendation: recCable
        ? `Tăng tiết diện cáp lên ${recCable.text} (Iz=${recCable.iz}A ≥ ${irAdjusted ? "Ir" : "In"}=${protA}A), hoặc giảm số mạch đi chung (K2) / đặt cáp trên thang cáp thoáng (PP E).`
        : `Tăng số sợi cáp chạy song song trên mỗi pha (2–4 sợi) hoặc chuyển phương pháp lắp đặt sang thang cáp (PP E/F) để tăng dòng cho phép Iz ≥ ${protA}A.`,
      action: recCable
        ? {
            label: `Đặt cáp ${recCable.runs > 1 ? `${recCable.runs}×` : ''}${recCable.sectionMm2}mm²`,
            kind: 'SET_CABLE_SECTION',
            valueNum: recCable.sectionMm2,
            valueNum2: recCable.runs,
          }
        : !cable.autoSelect
          ? { label: 'Tự chọn lại cáp', kind: 'SET_CABLE_AUTO' }
          : undefined,
      secondaryAction: !cable.autoSelect
        ? { label: 'Tự chọn lại cáp', kind: 'SET_CABLE_AUTO' }
        : undefined,
    });
  } else if (upsCalc && upsCalc.enabled && upsCalc.inputCurrentWithChargeA > chosen.correctedAmpacityA) {
    const recCable = findRecommendedCableText(
      upsCalc.inputCurrentWithChargeA,
      Math.max(0.5, allowedDropPercent - upstreamDropPercent),
      minThermalSectionMm2
    );
    issues.push({
      code: 'UPS_FEEDER_CABLE',
      severity: 'FAIL',
      message: `Dòng đầu vào UPS gồm nạp ắc quy (${upsCalc.inputCurrentWithChargeA.toFixed(1)}A) vượt quá Iz cáp (${chosen.correctedAmpacityA}A).`,
      recommendation: recCable
        ? `Tăng tiết diện cáp cấp cho tủ UPS lên ${recCable.text} (Iz=${recCable.iz}A ≥ ${upsCalc.inputCurrentWithChargeA.toFixed(1)}A).`
        : `Tăng tiết diện hoặc số sợi cáp nguồn vào tủ UPS sao cho Iz ≥ ${upsCalc.inputCurrentWithChargeA.toFixed(1)}A.`,
      action: recCable
        ? {
            label: `Đặt cáp ${recCable.runs > 1 ? `${recCable.runs}×` : ''}${recCable.sectionMm2}mm²`,
            kind: 'SET_CABLE_SECTION',
            valueNum: recCable.sectionMm2,
            valueNum2: recCable.runs,
          }
        : !cable.autoSelect
          ? { label: 'Tự chọn lại cáp', kind: 'SET_CABLE_AUTO' }
          : undefined,
    });
  }

  if (selectedBreakerIcuKa < upstreamIk3Ka) {
    const recIcu = pickStandardIcu(upstreamIk3Ka, selectedBreakerType);
    issues.push({
      code: 'CB_ICU',
      severity: 'FAIL',
      message: `Khả năng cắt Icu (${selectedBreakerIcuKa}kA) nhỏ hơn Ik3 đầu nguồn (${upstreamIk3Ka.toFixed(2)}kA).`,
      recommendation: `Nâng khả năng cắt ngắn mạch của CB lên Icu ≥ ${recIcu}kA (> Ik3=${upstreamIk3Ka.toFixed(2)}kA) hoặc đổi sang dòng MCCB/ACB có cấp cắt cao hơn.`,
      action: { label: `Đặt Icu = ${recIcu}kA`, kind: 'SET_BREAKER_ICU', valueNum: recIcu },
      secondaryAction: !breaker.autoSelect
        ? { label: 'Bật Tự chọn CB', kind: 'SET_BREAKER_AUTO' }
        : undefined,
    });
  }

  if (chosen.sectionMm2 * chosen.runs < minThermalSectionMm2) {
    const recThermal = findRecommendedCableText(
      protA,
      Math.max(0.5, allowedDropPercent - upstreamDropPercent),
      minThermalSectionMm2
    );
    issues.push({
      code: 'THERMAL_SC',
      severity: 'FAIL',
      message: `Tiết diện cáp (${chosen.sectionMm2 * chosen.runs}mm²) nhỏ hơn S_min ổn định nhiệt (${minThermalSectionMm2.toFixed(1)}mm²).`,
      recommendation: recThermal
        ? `Tăng tổng tiết diện cáp lên ≥ ${Math.ceil(minThermalSectionMm2)}mm² (đề xuất ${recThermal.text}) để chịu xung nhiệt ngắn mạch I²t khi CB cắt.`
        : `Tăng tổng tiết diện cáp ≥ ${Math.ceil(minThermalSectionMm2)}mm² hoặc chọn CB có thời gian cắt ngắn mạch nhanh hơn.`,
      action: recThermal
        ? {
            label: `Đặt cáp ${recThermal.runs > 1 ? `${recThermal.runs}×` : ''}${recThermal.sectionMm2}mm²`,
            kind: 'SET_CABLE_SECTION',
            valueNum: recThermal.sectionMm2,
            valueNum2: recThermal.runs,
          }
        : !cable.autoSelect
          ? { label: 'Tự chọn lại cáp', kind: 'SET_CABLE_AUTO' }
          : undefined,
    });
  }

  if (params.skipDropCheck) {
    // Tùy chọn dự án: bỏ qua kiểm tra sụt áp lộ chiếu sáng / ổ cắm — không báo lỗi / cảnh báo ΔU
  } else if (cumulativeDropPercent > allowedDropPercent && upstreamDropPercent >= allowedDropPercent - 0.2) {
    // Nguyên nhân nằm ở cấp trên: tăng cáp lộ này không thể đưa ΔU về ngưỡng
    issues.push({
      code: 'VOLTAGE_DROP',
      severity: 'FAIL',
      message: `Sụt áp tích lũy ${cumulativeDropPercent.toFixed(2)}% vượt ngưỡng ${allowedDropPercent}% — riêng sụt áp đến tủ cấp nguồn đã ${upstreamDropPercent.toFixed(2)}%.`,
      recommendation: `Giảm sụt áp các tuyến cấp trên (tăng cáp tủ cấp nguồn / tủ tổng). Dùng "Tự động khắc phục" để chọn đoạn tăng cáp kinh tế nhất.`,
      action: parentId ? { label: 'Xem tủ cấp nguồn', kind: 'SELECT_NODE', targetNodeId: parentId } : undefined,
    });
  } else if (cumulativeDropPercent > allowedDropPercent) {
    const maxSegDrop = Math.max(0.2, allowedDropPercent - upstreamDropPercent);
    const recDrop = findRecommendedCableText(
      protA,
      maxSegDrop,
      minThermalSectionMm2
    );
    const maxLenApprox =
      chosen.segmentDropPercent > 0
        ? Math.max(1, Math.floor(cable.lengthM * (maxSegDrop / chosen.segmentDropPercent)))
        : cable.lengthM;
    issues.push({
      code: 'VOLTAGE_DROP',
      severity: 'FAIL',
      message: `Sụt áp tích lũy ${cumulativeDropPercent.toFixed(2)}% vượt ngưỡng cho phép ${allowedDropPercent}%.`,
      recommendation: recDrop
        ? `Tăng tiết diện cáp lên ${recDrop.text}, hoặc rút ngắn chiều dài tuyến xuống ≤ ${maxLenApprox}m / giảm sụt áp nhánh cấp trên.`
        : `Tăng số sợi cáp song song hoặc chuyển lộ tải gần tủ điện hơn (chiều dài khuyến nghị ≤ ${maxLenApprox}m) để ΔU tích lũy ≤ ${allowedDropPercent}%.`,
      action: recDrop
        ? {
            label: `Đặt cáp ${recDrop.runs > 1 ? `${recDrop.runs}×` : ''}${recDrop.sectionMm2}mm²`,
            kind: 'SET_CABLE_SECTION',
            valueNum: recDrop.sectionMm2,
            valueNum2: recDrop.runs,
          }
        : chosen.runs < 10
          ? {
              label: `Tăng lên ${chosen.runs + 1} sợi/pha`,
              kind: 'SET_CABLE_SECTION',
              valueNum: chosen.sectionMm2,
              valueNum2: chosen.runs + 1,
            }
          : undefined,
      secondaryAction: !cable.autoSelect
        ? { label: 'Tự chọn lại cáp', kind: 'SET_CABLE_AUTO' }
        : undefined,
    });
  } else if (cumulativeDropPercent > allowedDropPercent * VOLTAGE_DROP_NEAR_RATIO) {
    const nextRow = CABLE_TABLE.find((r) => r.sectionMm2 > chosen.sectionMm2);
    issues.push({
      code: 'VOLTAGE_DROP_NEAR',
      severity: 'INFO',
      message: `Sụt áp tích lũy ${cumulativeDropPercent.toFixed(2)}% tiệm cận giới hạn ${allowedDropPercent}%.`,
      recommendation: nextRow
        ? `Nếu tuyến thực tế dài hơn hoặc dự kiến tăng tải, nên tăng 1 cấp tiết diện lên ${formatCableLabel(cable, nextRow.sectionMm2, chosen.runs, isSinglePhase, category, params.noNeutral)} để dư biên độ sụt áp.`
        : `Kiểm tra lại chiều dài thực tế tuyến cáp hoặc tăng số sợi song song để giữ biên độ sụt áp an toàn.`,
      action: nextRow
        ? {
            label: `Tăng cáp → ${chosen.runs > 1 ? `${chosen.runs}×` : ''}${nextRow.sectionMm2}mm²`,
            kind: 'SET_CABLE_SECTION',
            valueNum: nextRow.sectionMm2,
            valueNum2: chosen.runs,
          }
        : chosen.runs < 10
          ? {
              label: `Tăng lên ${chosen.runs + 1} sợi/pha`,
              kind: 'SET_CABLE_SECTION',
              valueNum: chosen.sectionMm2,
              valueNum2: chosen.runs + 1,
            }
          : undefined,
    });
  }

  // Kiểm tra cắt từ (magnetic trip) & Lmax (IEC 60364 / Ecodial)
  // Ngưỡng cắt tức thời ĐẢM BẢO cắt (cận trên dung sai):
  // MCB IEC 60898-1: B 5In, C 10In, D 20In · MCCB nhiệt-từ 10In ±20% → 12In · ACB/điện tử Isd 8In ±10% → 8.8In
  const magMultiplier = magTripMultiplier(selectedBreakerCurve, selectedBreakerType, 'max', isdMultiple);
  const magThresholdA = protA * magMultiplier;
  const magThresholdKa = magThresholdA / 1000;

  // Lmax: chiều dài cáp lớn nhất để Ik1 min cuối tuyến còn ≥ ngưỡng cắt từ,
  // tính trên chính vòng sự cố (gồm tổng trở phía nguồn): |Z_up + L·z'| = c_min·U0 / I_m
  const lmaxFor = (c: { rSeg: number; rPeSeg: number; xSeg: number }): number => {
    if (magThresholdA <= 0 || cable.lengthM <= 0) return 999;
    const zLim = (cMin * voltagePhaseV) / magThresholdA;
    const rPerM = loopSegR(c) / cable.lengthM;
    const xPerM = (2 * c.xSeg) / cable.lengthM;
    const ru = upstreamLoopImpedance.rOhm;
    const xu = upstreamLoopImpedance.xOhm;
    const a = rPerM * rPerM + xPerM * xPerM;
    const b = 2 * (ru * rPerM + xu * xPerM);
    const cc = ru * ru + xu * xu - zLim * zLim;
    if (cc >= 0) return 0; // ngay tại thanh cái nguồn đã không đủ dòng cắt từ
    if (a <= 0) return 999;
    return Math.floor((-b + Math.sqrt(b * b - 4 * a * cc)) / (2 * a));
  };
  const maxProtectedLengthM = lmaxFor(chosen);

  // Mức tối thiểu cũ đã thừa: cáp nhỏ hơn vẫn đạt sụt áp và cắt từ (Lmax) — mức tối thiểu có thể
  // được đặt vì Lmax, nên phải kiểm tra cả điều kiện này thì "Tự động khắc phục" mới không lặp
  if (unflooredChoice && !isBusway && (rcdDevice || lmaxFor(unflooredChoice) >= cable.lengthM)) {
    const fr = unflooredChoice;
    const frLabel = `${fr.runs > 1 ? `${fr.runs}×` : ''}${fr.sectionMm2}mm²`;
    issues.push({
      code: 'CABLE_MIN_FLOOR_EXCESS',
      severity: 'INFO',
      message: `Cáp đang bị giữ ở tiết diện tối thiểu ${cable.minTotalSectionMm2}mm² (đặt trước đây, vd do "Tự động khắc phục"); với sụt áp hiện tại chỉ cần ${frLabel}.`,
      recommendation: `Bỏ tiết diện tối thiểu để chọn lại cáp ${frLabel} (vẫn đạt Iz, ổn định nhiệt và sụt áp tích lũy ≤ ${allowedDropPercent}%).`,
      action: { label: `Bỏ tối thiểu → ${frLabel}`, kind: 'CLEAR_MIN_SECTION' },
    });
  }

  // Áp dụng cho mọi lộ (tải & tủ) — bảo vệ chống điện giật bằng cắt nguồn tự động, IEC 60364-4-41
  // Lộ có RCD 30mA: cắt nguồn tự động khi chạm đất do RCD đảm nhận (IEC 60364-4-41 §411.4.5), bỏ yêu cầu Ik1 ≥ ngưỡng cắt từ
  if (ik1MinKa < magThresholdKa && !rcdDevice) {
    const canFixWithCurveB =
      selectedBreakerType === 'MCB' &&
      selectedBreakerCurve !== 'B' &&
      ik1MinKa >= (selectedBreakerInA * 5) / 1000;
    const nextSecRow = CABLE_TABLE.find(
      (r) =>
        r.sectionMm2 > chosen.sectionMm2 &&
        lmaxFor(computeCableMetrics(r.sectionMm2, chosen.runs)) >= cable.lengthM
    );
    const minSecForLen = nextSecRow ? nextSecRow.sectionMm2 : CABLE_TABLE[CABLE_TABLE.length - 1].sectionMm2;
    // ACB / MCCB ≥ 100A: chỉnh Isd của bộ cắt điện tử để Ik1 min ≥ 1,1 × Isd — không tốn thêm cáp.
    // Isd tối thiểu: động cơ 6 × Ir (dòng khởi động), tủ 3 × Ir (khởi động động cơ lớn nhất + tải khác), tải khác 2 × Ir.
    const canUseElectronic =
      selectedBreakerType === 'ACB' ||
      (selectedBreakerType === 'MCCB' && selectedBreakerInA >= MIN_ELECTRONIC_MCCB_A);
    const minIsd =
      kind === 'LOAD'
        ? category === 'MOTOR' || category === 'HVAC' || category === 'FIRE_PUMP' || category === 'SMOKE_FAN'
          ? 6
          : 2
        : 3;
    const neededIsd = Math.floor(((ik1MinKa * 1000) / (1.1 * protA)) * 2) / 2; // bước 0,5
    const isdFix = canUseElectronic && neededIsd >= minIsd ? Math.min(ISD_RANGE.max, neededIsd) : null;
    const isdAction: CheckIssueAction | undefined =
      isdFix !== null
        ? {
            label:
              selectedBreakerCurve === 'ELEC'
                ? `Chỉnh Isd = ${isdFix}×Ir`
                : `Dùng bộ cắt điện tử, Isd = ${isdFix}×Ir`,
            kind: 'SET_BREAKER_ISD',
            valueNum: isdFix,
          }
        : undefined;
    const cableAction: CheckIssueAction | undefined =
      nextSecRow && nextSecRow.sectionMm2 > chosen.sectionMm2
        ? {
            label: `Tăng cáp → ${nextSecRow.sectionMm2}mm²`,
            kind: 'SET_CABLE_SECTION',
            valueNum: nextSecRow.sectionMm2,
            valueNum2: chosen.runs,
          }
        : undefined;
    issues.push({
      code: 'MAG_TRIP',
      severity: 'WARNING',
      message: `Ik1 min (${ik1MinKa.toFixed(2)}kA) < ngưỡng cắt tức thời (${magThresholdKa.toFixed(2)}kA).`,
      recommendation: canFixWithCurveB
        ? `Đổi MCB sang đường cong B (ngưỡng ${(selectedBreakerInA * 5 / 1000).toFixed(2)}kA) nếu không phải động cơ; hoặc lắp thêm RCD/RCBO chống rò đất; hoặc tăng tiết diện lên ${nextSecRow ? `${nextSecRow.sectionMm2}mm²` : `≥ ${minSecForLen}mm²`} để Lmax ≥ ${cable.lengthM}m.`
        : isdFix !== null
          ? `${selectedBreakerCurve === 'ELEC' ? 'Chỉnh' : 'Dùng bộ cắt điện tử (Micrologic / ETS…) và chỉnh'} ngưỡng ngắn mạch có trễ Isd = ${isdFix}×Ir (tsd ≤ 0,4 s): ngưỡng ${((isdFix * 1.1 * protA) / 1000).toFixed(2)}kA ≤ Ik1 min — không cần tăng cáp. Hoặc lắp RCD, hoặc tăng tiết diện lên ${nextSecRow ? `${nextSecRow.sectionMm2}mm²` : `≥ ${minSecForLen}mm²`}.`
          : `Lắp thêm thiết bị bảo vệ rò đất RCD/RCBO (30–300mA) hoặc tăng tiết diện cáp lên ${nextSecRow ? `${nextSecRow.sectionMm2}mm²` : `≥ ${minSecForLen}mm²`} để Lmax (${maxProtectedLengthM}m) ≥ L tuyến (${cable.lengthM}m).`,
      action: canFixWithCurveB
        ? { label: 'Đổi CB đường cong B', kind: 'SET_BREAKER_CURVE_B' }
        : isdAction ?? cableAction,
      secondaryAction: canFixWithCurveB || isdAction ? cableAction : undefined,
    });
  }

  const effectiveBrand: BreakerBrand =
    breaker.brand && breaker.brand !== 'PROJECT_DEFAULT'
      ? breaker.brand
      : projectBreakerBrand;
  const breakerBrandLabel = BREAKER_BRAND_SHORT[effectiveBrand];
  const equipmentSeries = resolveEquipmentModel(
    effectiveBrand,
    selectedBreakerType,
    selectedBreakerInA,
    selectedBreakerIcuKa
  );

  // Phối hợp chọn lọc (Selectivity)
  let selectivityVendor: VendorSelectivity | null = null;
  let selectivityStatus: 'FULL' | 'PARTIAL' | 'NONE' | 'ROOT' = 'ROOT';
  let selectivityLabel = 'Thiết bị tổng đầu nguồn';
  if (upstreamBreakerInA !== null && upstreamBreakerType !== null) {
    // Chọn lọc theo dòng (IEC 60947-2 Phụ lục A):
    // - Vùng quá tải: cần In_trên / In_dưới ≥ 1.6.
    // - Vùng ngắn mạch: chọn lọc đến giới hạn Is ≈ ngưỡng cắt từ thấp nhất của CB cấp trên.
    //   Nếu dòng ngắn mạch lớn nhất tại vị trí CB dưới (upstreamIk3Ka) ≤ Is → toàn phần; ngược lại → một phần.
    // - ACB/CB điện tử cấp trên có trễ ngắn hạn (chọn lọc theo thời gian) → toàn phần khi đạt vùng quá tải.
    // Đây là ước tính bảo thủ; chọn lọc năng lượng của MCCB hạn dòng thường tốt hơn — xác nhận bằng bảng chọn lọc của hãng.
    const ratio = upstreamBreakerInA / Math.max(1, selectedBreakerInA);
    const upCurve = upstreamBreakerCurve ?? (upstreamBreakerType === 'ACB' ? 'ELEC' : 'TM');
    const isTimeSelective = upstreamBreakerType === 'ACB' || upCurve === 'ELEC';
    const isKa = (upstreamBreakerInA * magTripMultiplier(upCurve, upstreamBreakerType, 'min')) / 1000;
    const faultAtBranchKa = upstreamIk3Ka;
    // Ưu tiên bảng chọn lọc của hãng (cùng dòng sản phẩm đã đề xuất cho CB trên & CB dưới)
    const vendor = upstreamEquipmentSeries
      ? lookupVendorSelectivity(
          effectiveBrand,
          { series: upstreamEquipmentSeries, curve: upCurve, inA: upstreamBreakerInA },
          {
            // lộ có RCBO: tra hàng iC60 RCBO của bảng hãng
            series: rcdDevice === 'RCBO' ? resolveRcdModel(effectiveBrand, 'RCBO') : equipmentSeries,
            curve: selectedBreakerCurve,
            inA: selectedBreakerInA,
          }
        )
      : null;
    selectivityVendor = vendor;
    const vRef = vendor
      ? `bảng Schneider ${vendor.page}: ${vendorKeyLabel(vendor.upKey)} / ${vendorKeyLabel(vendor.dnKey)}`
      : '';
    if (vendor && (vendor.limit === 'T' || (vendor.limit > 0 && faultAtBranchKa <= vendor.limit))) {
      selectivityStatus = 'FULL';
      selectivityLabel =
        vendor.limit === 'T'
          ? `Chọn lọc toàn phần (${vRef} = T)`
          : `Chọn lọc toàn phần (Ik ${faultAtBranchKa.toFixed(1)}kA ≤ Is ${vendor.limit}kA, ${vRef})`;
    } else if (vendor && vendor.limit !== 'T' && vendor.limit > 0) {
      selectivityStatus = 'PARTIAL';
      selectivityLabel = `Chọn lọc một phần (đến Is ${vendor.limit}kA < Ik ${faultAtBranchKa.toFixed(1)}kA, ${vRef})`;
    } else if (vendor) {
      // Ô trống trong bảng hãng = không chọn lọc
      selectivityStatus = 'NONE';
      selectivityLabel = `Không chọn lọc (${vRef})`;
      issues.push({
        code: 'SELECTIVITY',
        severity: 'INFO',
        message: `Không chọn lọc với CB cấp trên theo ${vRef}. Lộ thường: chỉ ảnh hưởng liên tục cấp điện, không ảnh hưởng an toàn.`,
        recommendation: `Nâng CB cấp trên hoặc dùng CB cấp trên loại điện tử (MicroLogic) — tra lại bảng ${vendor.page} của hãng.`,
        action: parentId ? { label: 'Mở tủ cấp trên', kind: 'SELECT_NODE', targetNodeId: parentId } : undefined,
      });
    } else if (ratio >= 1.6 && (isTimeSelective || faultAtBranchKa <= isKa)) {
      selectivityStatus = 'FULL';
      selectivityLabel = isTimeSelective
        ? `Chọn lọc toàn phần (thời gian, ${ratio.toFixed(1)}×)`
        : `Chọn lọc toàn phần (Ik ${faultAtBranchKa.toFixed(1)}kA ≤ Is ${isKa.toFixed(1)}kA)`;
    } else if (ratio >= 1.6) {
      selectivityStatus = 'PARTIAL';
      selectivityLabel = `Chọn lọc một phần (đến Is≈${isKa.toFixed(1)}kA < Ik ${faultAtBranchKa.toFixed(1)}kA)`;
    } else {
      selectivityStatus = 'NONE';
      selectivityLabel = `Không chọn lọc (${upstreamBreakerInA}A / ${selectedBreakerInA}A)`;
      const minCbForLoad = requiredBreakerIn(ib);
      const canLowerBranch =
        minCbForLoad < selectedBreakerInA && upstreamBreakerInA / minCbForLoad >= 1.6;
      const minUpPartial = pickStandardBreakerIn(selectedBreakerInA * 1.6);
      // Cỡ CB trên (nhiệt-từ) để chọn lọc toàn phần theo dòng: bội số cắt từ tối thiểu theo loại CB ở CỠ MỚI
      // (≤ 63 A MCB giữ đường cong hiện tại, > 63 A MCCB nhiệt-từ 8×). Cỡ ≥ 100 A có thể dùng MCCB điện tử
      // (chọn lọc theo thời gian) thay cho việc nâng cỡ quá lớn.
      const mcbCurve: BreakerCurve = upCurve === 'B' || upCurve === 'D' ? upCurve : 'C';
      const tmMultMin = (a: number) =>
        a > 63 ? magTripMultiplier('TM', 'MCCB', 'min') : magTripMultiplier(mcbCurve, 'MCB', 'min');
      const minUpFull =
        BREAKER_RATINGS_A.find((a) => a >= selectedBreakerInA * 1.6 && a * tmMultMin(a) >= faultAtBranchKa * 1000) ??
        BREAKER_RATINGS_A[BREAKER_RATINGS_A.length - 1];
      const minUpElec = pickStandardBreakerIn(Math.max(selectedBreakerInA * 1.6, MIN_ELECTRONIC_MCCB_A));
      /** Chỉ gợi ý nâng cỡ để chọn lọc toàn phần khi không vượt quá 2,5 × cỡ đạt chọn lọc một phần */
      const fullReasonable = minUpFull <= 2.5 * minUpPartial;
      const fullText =
        (fullReasonable ? `; ≥ ${minUpFull}A nhiệt-từ để chọn lọc toàn phần` : '') +
        `; hoặc MCCB điện tử (LSI) / ACB ≥ ${minUpElec}A để chọn lọc toàn phần theo thời gian` +
        '. Giới hạn chọn lọc thực tế của CB hạn dòng thường cao hơn ước tính — tra bảng chọn lọc của hãng trước khi nâng cỡ.';
      const ratioPartial = (minUpPartial / Math.max(1, selectedBreakerInA)).toFixed(1);
      // CB cấp trên là CB tổng MBA: không gợi ý nâng vượt ≈ 1.25 × In MBA (MBA mất bảo vệ quá tải, cáp tổng phình to)
      const upCapped = upstreamMaxBreakerInA !== undefined && minUpPartial > upstreamMaxBreakerInA;

      const recText = upCapped
        ? `CB cấp trên là CB tổng MBA — không nâng quá ${upstreamMaxBreakerInA}A (≈ 1.25 × In MBA). ` +
          (canLowerBranch
            ? `Hạ CB nhánh xuống ${minCbForLoad}A (Ib=${ib.toFixed(1)}A); `
            : '') +
          `Dùng ACB/MCCB điện tử (LSI) cho cả hai cấp: chỉnh Ir nhánh sát Ib (Ir ≥ ${ib.toFixed(0)}A), Ir tổng theo In MBA, và đặt thời gian trễ ngắn hạn tsd cấp trên lớn hơn cấp dưới ít nhất 1 bậc để chọn lọc theo thời gian ở vùng ngắn mạch. Nếu Ib nhánh gần bằng tủ tổng, kiểm tra Kdt có đặt sai cấp (Kdt nên đặt ở tủ con).`
        : canLowerBranch
          ? `Hạ CB nhánh xuống ${minCbForLoad}A (phù hợp với Ib=${ib.toFixed(1)}A, tỷ số ${(upstreamBreakerInA / minCbForLoad).toFixed(1)}×); hoặc nâng CB cấp trên từ ${upstreamBreakerInA}A lên ≥ ${minUpPartial}A (tỷ số ${ratioPartial}× ≥ 1,6: chọn lọc một phần)${fullText}`
          : `Nâng CB cấp trên từ ${upstreamBreakerInA}A lên ≥ ${minUpPartial}A (tỷ số In ${ratioPartial}× ≥ 1,6: chọn lọc một phần)${fullText} Kiểm tra Iz cáp cấp trên ≥ In mới.`;

      issues.push({
        code: 'SELECTIVITY',
        severity: 'INFO',
        message: `Chưa đạt chọn lọc với CB cấp trên (${upstreamBreakerInA}A / ${selectedBreakerInA}A = ${ratio.toFixed(2)}× < 1,6). Lộ thường: chỉ ảnh hưởng liên tục cấp điện, không ảnh hưởng an toàn.`,
        recommendation: recText,
        action: parentId && !upCapped
          ? {
              label: `Nâng CB cấp trên → ${minUpPartial}A`,
              kind: 'SET_BREAKER_IN',
              valueNum: minUpPartial,
              targetNodeId: parentId,
            }
          : upCapped && canLowerBranch
            ? { label: `Hạ CB nhánh → ${minCbForLoad}A`, kind: 'SET_BREAKER_IN', valueNum: minCbForLoad }
            : undefined,
        secondaryAction: upCapped && canLowerBranch
          ? undefined
          : canLowerBranch
          ? {
              label: `Hạ CB nhánh → ${minCbForLoad}A`,
              kind: 'SET_BREAKER_IN',
              valueNum: minCbForLoad,
            }
          : parentId
            ? {
                label: 'Mở tủ cấp trên',
                kind: 'SELECT_NODE',
                targetNodeId: parentId,
              }
            : undefined,
      });
    }
  }


  if (isBusway && busway) {
    const nextBw = BUSWAY_CATALOG.find((b) => b.ratedA > busway!.ratedA);
    const bwAction: CheckIssueAction | undefined = nextBw
      ? { label: `Busway → ${nextBw.ratedA}A`, kind: 'SET_BUSWAY_RATING', valueNum: nextBw.ratedA }
      : undefined;
    // Khuyến nghị / nút "tăng cáp" không áp dụng cho busway → đổi sang tăng cấp busway
    const isCableAct = (a?: CheckIssueAction) =>
      !!a && (a.kind === 'SET_CABLE_SECTION' || a.kind === 'SET_CABLE_AUTO');
    for (let i = 0; i < issues.length; i++) {
      const is = issues[i];
      if (!isCableAct(is.action) && !isCableAct(is.secondaryAction) && !/mm²/.test(is.recommendation ?? '')) continue;
      issues[i] = {
        ...is,
        recommendation: `Busway: chọn cấp dòng lớn hơn${nextBw ? ` (${nextBw.ratedA}A, R = ${(nextBw.rCuMOhmM * (cable.material === 'Al' ? 1.6 : 1)).toFixed(3)} mΩ/m)` : ''}, rút ngắn tuyến, hoặc chuyển lại cáp.`,
        action: isCableAct(is.action) ? bwAction : is.action,
        secondaryAction: isCableAct(is.secondaryAction) ? undefined : is.secondaryAction,
      };
    }
    if ((busway.icwKa * 1000) ** 2 < faultI2t) {
      const need = BUSWAY_CATALOG.find((b) => (b.icwKa * 1000) ** 2 >= faultI2t);
      issues.push({
        code: 'THERMAL_SC',
        severity: 'FAIL',
        message: `Busway ${busway.ratedA}A có Icw = ${busway.icwKa}kA (1 s) không chịu được năng lượng ngắn mạch I²t = ${(faultI2t / 1e6).toFixed(0)}·10⁶ A²s.`,
        recommendation: need
          ? `Chọn busway ≥ ${need.ratedA}A (Icw ${need.icwKa}kA) hoặc CB cắt nhanh hơn.`
          : 'Dùng CB hạn dòng / cắt nhanh hơn ở đầu tuyến.',
        action: need ? { label: `Busway → ${need.ratedA}A`, kind: 'SET_BUSWAY_RATING', valueNum: need.ratedA } : undefined,
      });
    }
  }

  const raceway = computeRacewayForCable({
    cable: isBusway || isSpareNode({ kind, name }) ? { ...cable, raceway: { type: 'NONE', autoSelect: false } } : cable,
    sectionMm2: chosen.sectionMm2,
    runs: chosen.runs,
    isSinglePhase,
    nodeCode: code,
  });

  // Lộ dự phòng: chỉ giữ kiểm tra CB, bỏ toàn bộ kiểm tra cáp / sụt áp / ống thang
  const isSpare = isSpareNode({ kind, name });
  if (isSpare) {
    for (let i = issues.length - 1; i >= 0; i--) if (!issues[i].code.startsWith('CB_')) issues.splice(i, 1);
  }
  const status = worstStatus([
    ...issues.map((i) => i.severity),
    ...(upsCalc && upsCalc.enabled ? [upsCalc.status] : []),
    ...(isSpare ? [] : [raceway.status]),
  ]);
  // ACB (tổng / lộ lớn) cắt cả trung tính 4P: chuyển nguồn MBA ↔ MPĐ, liên lạc thanh cái, TN-S nhiều điểm nối đất
  const polesLabel = isSinglePhase
    ? singlePhaseBreakerPoles({ kind, name }, rcdDevice ?? selectedBreakerType)
    : rcdDevice || selectedBreakerType === 'ACB'
      ? '4P'
      : '3P';
  const rcd = rcdDevice
    ? {
        device: rcdDevice,
        idnMa: 30,
        rcdType: 'A' as const,
        model: resolveRcdModel(effectiveBrand, rcdDevice),
        reason:
          category === 'SOCKET'
            ? 'Lộ ổ cắm: bắt buộc RCD IΔn ≤ 30mA (IEC 60364-4-41 §411.3.3 / TCVN 7447-4-41)'
            : 'Lắp chống dòng rò theo yêu cầu thiết kế',
      }
    : undefined;

  return {
    nodeId,
    code,
    name,
    kind,
    parentId,
    level,
    substationId,
    substationCode,
    msbId,
    msbCode,
    installedKw: Number(agg.installedKw.toFixed(2)),
    activePowerKw: Number(agg.activeKw.toFixed(2)),
    reactivePowerKvar: Number(agg.reactiveKvar.toFixed(2)),
    apparentPowerKva: Number(agg.apparentKva.toFixed(2)),
    cosPhi: Number(agg.cosPhi.toFixed(3)),
    safetyFactor: Number(agg.safetyFactor.toFixed(2)),
    designCurrentA: Number(ib.toFixed(1)),
    phaseCurrentsA: {
      L1: Number(agg.phaseCurrentsA.L1.toFixed(1)),
      L2: Number(agg.phaseCurrentsA.L2.toFixed(1)),
      L3: Number(agg.phaseCurrentsA.L3.toFixed(1)),
    },
    selectedSectionMm2: isSpare ? 0 : chosen.sectionMm2,
    selectedRuns: isSpare ? 0 : chosen.runs,
    isSpare: isSpare || undefined,
    buswayRatingA: busway?.ratedA,
    buswayIcwKa: busway?.icwKa,
    buswayFireRated: busway && cable.buswayFireRated === 'ON' ? true : undefined,
    neutralSectionMm2: isBusway || isSpare || params.noNeutral ? 0 : pickStandardNeutralSection(chosen.sectionMm2),
    peSectionMm2: isBusway || isSpare ? 0 : pickStandardPeSection(chosen.sectionMm2),
    cableLabel: isSpare
      ? ''
      : busway
      ? buswayLabel(cable.material, busway.ratedA, busway.icwKa, cable.buswayFireRated === 'ON')
      : formatCableLabel(cable, chosen.sectionMm2, chosen.runs, isSinglePhase, category, params.noNeutral),
    deratingFactorK: isBusway ? buswayAmbientFactor(cable.ambientTempC) : kTotal,
    baseAmpacityA: chosen.baseAmpacityA,
    correctedAmpacityA: chosen.correctedAmpacityA,
    selectedBreakerType,
    selectedBreakerInA,
    selectedBreakerIcuKa,
    selectedBreakerCurve,
    breakerLabel: rcd
      ? rcd.device === 'RCBO'
        ? `RCBO ${polesLabel} ${selectedBreakerInA}A (${selectedBreakerIcuKa}kA) ${rcd.idnMa}mA`
        : `MCCB ${polesLabel} ${selectedBreakerInA}A (${selectedBreakerIcuKa}kA) + RCD ${rcd.idnMa}mA`
      : `${selectedBreakerType} ${polesLabel} ${selectedBreakerInA}A (${selectedBreakerIcuKa}kA)${
          (irAdjusted ? ` Ir ${protA}A` : '') +
          (isdMultiple !== undefined && breaker.isdMultiple !== undefined ? ` Isd ${isdMultiple}×Ir` : '')
        }`,
    isdMultiple,
    breakerIrA: irAdjusted ? protA : undefined,
    breakerDownsized: breakerDownsized || undefined,
    rcd,
    segmentImpedance: {
      rOhm: Number(chosen.rSeg.toFixed(5)),
      xOhm: Number(chosen.xSeg.toFixed(5)),
    },
    totalImpedance: {
      rOhm: Number(rTot.toFixed(5)),
      xOhm: Number(xTot.toFixed(5)),
      zOhm: Number(zTot.toFixed(5)),
    },
    loopImpedance: {
      rOhm: rLoop,
      xOhm: xLoop,
      zOhm: Number(zLoop.toFixed(5)),
    },
    upstreamIk3Ka: Number(upstreamIk3Ka.toFixed(2)),
    ik3MaxKa: Number(ik3MaxKa.toFixed(2)),
    ipkKa: Number(ipkKa.toFixed(2)),
    ik1MinKa: Number(ik1MinKa.toFixed(2)),
    maxProtectedLengthM,
    selectivityStatus,
    selectivityLabel,
    selectivityVendor,
    breakerBrand: effectiveBrand,
    breakerBrandLabel,
    equipmentSeries: rcd ? (rcd.device === 'RCBO' ? rcd.model : `${equipmentSeries} + ${rcd.model}`) : equipmentSeries,
    segmentDropPercent: isSpare ? 0 : Number(chosen.segmentDropPercent.toFixed(2)),
    cumulativeDropPercent: Number((isSpare ? upstreamDropPercent : cumulativeDropPercent).toFixed(2)),
    allowedDropPercent,
    dropCheckSkipped: params.skipDropCheck || undefined,
    minThermalSectionMm2: Number(minThermalSectionMm2.toFixed(1)),
    thermalI2t: Math.round(thermalI2t || Math.pow(minThermalSectionMm2 * thermalK, 2)),
    thermalI2tBasis:
      thermalI2tBasis ||
      (selectedBreakerType === 'MCB'
        ? 'MCB cấp hạn dòng 3 (IEC 60898-1) — I²t lọt qua theo cỡ In'
        : `${selectedBreakerType} — I²·t với Ik kỳ vọng và thời gian cắt (không tính hạn dòng)`),
    raceway,
    ups: upsCalc,
    status,
    issues,
  };
}

function resolveRacewayKind(cable: CableInput): ResolvedRacewayKind {
  const req = cable.raceway?.type || 'AUTO';
  if (req !== 'AUTO') return req;
  if (cable.method === 'D') return 'HDPE';
  if (cable.method === 'E' || cable.method === 'F') return 'CABLE_TRAY';
  if (cable.method === 'A1' || cable.method === 'B1' || cable.method === 'B2') {
    return 'UPVC_CONDUIT';
  }
  return 'NONE';
}

function computeRacewayForCable(params: {
  cable: CableInput;
  sectionMm2: number;
  runs: number;
  isSinglePhase: boolean;
  nodeCode: string;
}): RacewayCalculationResult {
  const { cable, sectionMm2, runs, isSinglePhase, nodeCode } = params;
  const kind = resolveRacewayKind(cable);
  const odSpec = CABLE_OD_CATALOG[sectionMm2] || CABLE_OD_CATALOG[400];
  const cableOdMm = isSinglePhase
    ? odSpec.od2C
    : cable.method === 'F'
      ? Number((odSpec.od1C * 2.15).toFixed(1))
      : odSpec.od4C;

  const peSectionMm2 = pickStandardPeSection(sectionMm2);
  const peOdMm = (CABLE_OD_CATALOG[peSectionMm2] || CABLE_OD_CATALOG[240]).od1C;

  if (kind === 'NONE') {
    return {
      kind: 'NONE',
      cableOdMm,
      parallelRuns: runs,
      conduitCount: 0,
      cablesPerConduit: 0,
      nominalSizeMm: 0,
      innerOrHeightMm: 0,
      minRequiredMm: 0,
      fillPercent: 0,
      sizeLabel: 'Đi nổi trực tiếp (kẹp)',
      shortLabel: 'Đi nổi',
      status: 'PASS',
      issues: [],
    };
  }

  const autoSelect = cable.raceway?.autoSelect !== false;

  if (kind === 'HDPE' || kind === 'UPVC_CONDUIT') {
    const catalog = kind === 'HDPE' ? HDPE_CONDUIT_CATALOG : UPVC_CONDUIT_CATALOG;
    const cablesPerConduit = Math.max(
      1,
      Math.min(runs, Math.round(cable.raceway?.cablesPerConduit || 1))
    );
    const conduitCount = Math.ceil(runs / cablesPerConduit);
    const maxFill = cablesPerConduit === 1 ? 0.45 : cablesPerConduit === 2 ? 0.31 : 0.4;

    const cableAreaInPipe =
      cablesPerConduit *
      (Math.PI * (cableOdMm / 2) ** 2 + Math.PI * (peOdMm / 2) ** 2);
    const minIdByFill = 2 * Math.sqrt(cableAreaInPipe / (Math.PI * maxFill));
    const minIdByClearance =
      cablesPerConduit === 1
        ? Math.max(cableOdMm * 1.48, (cableOdMm + peOdMm) * 1.2)
        : cableOdMm * (cablesPerConduit === 2 ? 2.25 : 2.65) + peOdMm * 0.6;
    const minRequiredMm = Number(Math.max(minIdByFill, minIdByClearance).toFixed(1));

    const recommended =
      catalog.find((c) => c.idMm >= minRequiredMm) || catalog[catalog.length - 1];
    const spec = autoSelect
      ? recommended
      : catalog.find((c) => c.dnMm === cable.raceway?.manualSizeMm) || recommended;

    const pipeArea = Math.PI * (spec.idMm / 2) ** 2;
    const fillPercent = Number(((cableAreaInPipe / pipeArea) * 100).toFixed(1));
    const issues: CheckIssue[] = [];
    const pipeName = kind === 'HDPE' ? 'HDPE' : 'uPVC';

    const recPipeLabel =
      kind === 'HDPE'
        ? `HDPE Ø${recommended.dnMm}/${recommended.idMm}mm`
        : `uPVC Ø${recommended.dnMm}mm`;

    if (spec.idMm < cableOdMm * 1.15) {
      issues.push({
        code: 'RACEWAY_JAM',
        severity: 'FAIL',
        message: `${nodeCode}: Đường kính trong ống ${pipeName} (${spec.idMm}mm) quá nhỏ so với cáp OD=${cableOdMm}mm, không thể kéo luồn.`,
        recommendation: `Tăng cỡ ống lên tối thiểu ${recPipeLabel} (ID=${recommended.idMm}mm ≥ ${minRequiredMm}mm) hoặc bật "Tự chọn cỡ"${cablesPerConduit > 1 ? ' / tách bớt thành 1 sợi trên mỗi ống' : ''}.`,
        action: {
          label: `Đặt ${recPipeLabel}`,
          kind: 'SET_RACEWAY_SIZE',
          valueNum: recommended.dnMm,
        },
        secondaryAction: !autoSelect
          ? { label: 'Tự chọn lại cỡ ống', kind: 'SET_RACEWAY_AUTO' }
          : undefined,
      });
    } else if (fillPercent > (cablesPerConduit === 1 ? 53 : 45)) {
      issues.push({
        code: 'RACEWAY_FILL_OVER',
        severity: 'FAIL',
        message: `${nodeCode}: Hệ số lấp đầy ống ${pipeName} đạt ${fillPercent}% vượt giới hạn tối đa theo TCVN 9207.`,
        recommendation: `Chọn ống ${recPipeLabel} trở lên để giảm tỷ lệ lấp đầy xuống ≤ ${cablesPerConduit === 1 ? '45%' : '40%'} và dễ kéo cáp.`,
        action: {
          label: `Đặt ${recPipeLabel}`,
          kind: 'SET_RACEWAY_SIZE',
          valueNum: recommended.dnMm,
        },
        secondaryAction: !autoSelect
          ? { label: 'Tự chọn lại cỡ ống', kind: 'SET_RACEWAY_AUTO' }
          : undefined,
      });
    } else if (spec.idMm < minRequiredMm) {
      issues.push({
        code: 'RACEWAY_TIGHT',
        severity: 'WARNING',
        message: `${nodeCode}: Đường kính trong ống ${pipeName} (${spec.idMm}mm) nhỏ hơn mức khuyến nghị kéo cáp (${minRequiredMm}mm, đầy ${fillPercent}%).`,
        recommendation: `Nên nâng lên ${recPipeLabel} (ID=${recommended.idMm}mm) để đảm bảo khoảng hở tản nhiệt và kéo luồn qua góc uốn.`,
        action: {
          label: `Nâng lên ${recPipeLabel}`,
          kind: 'SET_RACEWAY_SIZE',
          valueNum: recommended.dnMm,
        },
        secondaryAction: !autoSelect
          ? { label: 'Tự chọn lại cỡ ống', kind: 'SET_RACEWAY_AUTO' }
          : undefined,
      });
    }

    const prefix = conduitCount > 1 ? `${conduitCount}× ` : '';
    const shortPrefix = conduitCount > 1 ? `${conduitCount}×` : '';
    const sizeLabel =
      kind === 'HDPE'
        ? `${prefix}HDPE Ø${spec.dnMm}/${spec.idMm}mm`
        : `${prefix}uPVC Ø${spec.dnMm}mm`;
    const shortLabel =
      kind === 'HDPE'
        ? `${shortPrefix}HDPE D${spec.dnMm}/${spec.idMm}`
        : `${shortPrefix}uPVC D${spec.dnMm}`;

    return {
      kind,
      cableOdMm,
      parallelRuns: runs,
      conduitCount,
      cablesPerConduit,
      nominalSizeMm: spec.dnMm,
      innerOrHeightMm: spec.idMm,
      minRequiredMm,
      fillPercent,
      sizeLabel,
      shortLabel,
      status: worstStatus(issues.map((i) => i.severity)),
      issues,
    };
  }

  // CABLE_TRAY
  const sparePercent = Math.max(0, Math.min(60, cable.raceway?.sparePercent ?? 25));
  const singleLayer = cable.raceway?.singleLayerOnTray !== false;
  const runWidthMm =
    (!isSinglePhase && cable.method === 'F' ? odSpec.od1C * 3.1 : cableOdMm) + peOdMm;
  const gapMm = singleLayer ? Math.min(20, Math.round(cableOdMm * 0.25)) : 0;
  const cablesWidthMm = runs * runWidthMm + Math.max(0, runs - 1) * gapMm;
  const totalAreaMm2 =
    runs * (Math.PI * (cableOdMm / 2) ** 2 + Math.PI * (peOdMm / 2) ** 2);

  const minRequiredMm = Number(
    (singleLayer
      ? cablesWidthMm * (1 + sparePercent / 100)
      : Math.max(runWidthMm * 1.25, (totalAreaMm2 * (1 + sparePercent / 100)) / (50 * 0.4))
    ).toFixed(1)
  );

  const recommendedWidth =
    CABLE_TRAY_WIDTHS_MM.find((w) => w >= minRequiredMm) ||
    CABLE_TRAY_WIDTHS_MM[CABLE_TRAY_WIDTHS_MM.length - 1];

  const widthMm = autoSelect
    ? recommendedWidth
    : CABLE_TRAY_WIDTHS_MM.includes(cable.raceway?.manualSizeMm || 0)
      ? (cable.raceway!.manualSizeMm as number)
      : recommendedWidth;

  const autoHeight: 50 | 75 | 100 = widthMm >= 500 ? 100 : widthMm >= 300 ? 75 : 50;
  const heightMm: 50 | 75 | 100 = autoSelect
    ? autoHeight
    : cable.raceway?.trayHeightMm || autoHeight;

  const fillPercent = Number(
    (singleLayer
      ? (cablesWidthMm / widthMm) * 100
      : (totalAreaMm2 / (widthMm * heightMm)) * 100
    ).toFixed(1)
  );

  const recHeightMm: 50 | 75 | 100 =
    recommendedWidth >= 500 ? 100 : recommendedWidth >= 300 ? 75 : 50;
  const issues: CheckIssue[] = [];
  if (singleLayer && cablesWidthMm > widthMm) {
    issues.push({
      code: 'TRAY_OVERWIDTH',
      severity: 'FAIL',
      message: `${nodeCode}: Bề rộng cáp rải 1 lớp (${Math.round(cablesWidthMm)}mm) vượt bề rộng thang cáp ${widthMm}mm.`,
      recommendation: `Mở rộng thang cáp lên tối thiểu ${recommendedWidth}×${recHeightMm}mm hoặc bỏ chọn "Rải 1 lớp tản nhiệt" để xếp chồng cáp.`,
      action: {
        label: `Đặt Thang ${recommendedWidth}×${recHeightMm}`,
        kind: 'SET_RACEWAY_SIZE',
        valueNum: recommendedWidth,
        valueNum2: recHeightMm,
      },
      secondaryAction: !autoSelect
        ? { label: 'Tự chọn thang cáp', kind: 'SET_RACEWAY_AUTO' }
        : undefined,
    });
  } else if (!singleLayer && fillPercent > 50) {
    issues.push({
      code: 'TRAY_FILL_OVER',
      severity: 'FAIL',
      message: `${nodeCode}: Tiết diện lấp đầy thang cáp ${widthMm}×${heightMm}mm đạt ${fillPercent}% vượt giới hạn 50%.`,
      recommendation: `Tăng chiều rộng/chiều cao thành thang cáp lên ${recommendedWidth}×${recHeightMm}mm hoặc tách bớt mạch sang tuyến thang cáp khác.`,
      action: {
        label: `Đặt Thang ${recommendedWidth}×${recHeightMm}`,
        kind: 'SET_RACEWAY_SIZE',
        valueNum: recommendedWidth,
        valueNum2: recHeightMm,
      },
      secondaryAction: !autoSelect
        ? { label: 'Tự chọn thang cáp', kind: 'SET_RACEWAY_AUTO' }
        : undefined,
    });
  } else if ((singleLayer && fillPercent > 85) || (!singleLayer && fillPercent > 40)) {
    issues.push({
      code: 'TRAY_HIGH_FILL',
      severity: 'INFO',
      message: `${nodeCode}: Thang cáp ${widthMm}×${heightMm}mm mang tải ${fillPercent}%, ít dự phòng mở rộng.`,
      recommendation: `Cân nhắc chọn thang cáp ${recommendedWidth}×${recHeightMm}mm để giữ tối thiểu ${sparePercent}% không gian dự phòng theo TCVN 9207.`,
      action: {
        label: `Đặt Thang ${recommendedWidth}×${recHeightMm}`,
        kind: 'SET_RACEWAY_SIZE',
        valueNum: recommendedWidth,
        valueNum2: recHeightMm,
      },
      secondaryAction: !autoSelect
        ? { label: 'Tự chọn thang cáp', kind: 'SET_RACEWAY_AUTO' }
        : undefined,
    });
  }

  return {
    kind: 'CABLE_TRAY',
    cableOdMm,
    parallelRuns: runs,
    conduitCount: 1,
    cablesPerConduit: runs,
    nominalSizeMm: widthMm,
    innerOrHeightMm: heightMm,
    minRequiredMm,
    fillPercent,
    sizeLabel: `Thang cáp ${widthMm}×${heightMm}mm`,
    shortLabel: `Tray ${widthMm}×${heightMm}`,
    status: worstStatus(issues.map((i) => i.severity)),
    issues,
  };
}

function hasMotorLoadUnderNode(node: DistributionNode): boolean {
  for (const ch of node.children) {
    if (
      ch.kind === 'LOAD' &&
      (ch.category === 'MOTOR' || ch.category === 'HVAC' || ch.category === 'FIRE_PUMP' || ch.category === 'SMOKE_FAN')
    ) {
      return true;
    }
    if (ch.children.length > 0 && hasMotorLoadUnderNode(ch)) {
      return true;
    }
  }
  return false;
}

/** Hệ số dung lượng khả dụng ắc quy theo thời gian xả (nội suy tuyến tính bảng hãng) */
export function upsDischargeFactor(minutes: number): number {
  const t = UPS_BATTERY_DISCHARGE_FACTOR;
  if (minutes <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) {
    const [m1, f1] = t[i];
    if (minutes <= m1) {
      const [m0, f0] = t[i - 1];
      return f0 + ((f1 - f0) * (minutes - m0)) / (m1 - m0);
    }
  }
  return t[t.length - 1][1];
}

function computeUpsForNode(params: {
  node: DistributionNode;
  agg: AggregatedLoad;
  uLine: number;
  uPhase: number;
}): UpsCalculationResult | undefined {
  const { node, agg, uLine, uPhase } = params;
  const cfg: UpsConfig | undefined = node.ups;
  if (!cfg || !cfg.enabled || node.kind === 'LOAD') {
    return undefined;
  }

  const loadKw = agg.activeKw;
  const loadKva = agg.apparentKva;
  const loadCosPhi = agg.cosPhi;
  const hasMotorLoadWarning = hasMotorLoadUnderNode(node);

  const outputPf = Math.max(0.7, Math.min(1.0, cfg.outputPf || 0.9));
  const reserveFactor = Math.max(1.0, Math.min(1.8, cfg.reserveFactor || 1.25));
  const efficiency = Math.max(0.85, Math.min(0.98, cfg.efficiency || 0.94));
  const batteryChargeFactor = Math.max(1.0, Math.min(1.35, cfg.batteryChargeFactor || 1.15));
  const autonomyMinutes = Math.max(5, Math.min(480, cfg.autonomyMinutes || 30));
  const inrushFactor = hasMotorLoadWarning ? 1.25 : 1.0;

  // Phương án tính chọn công suất UPS (IEC 62040-3):
  // Kiểm tra đồng thời theo công suất biểu kiến (kVA) và công suất tác dụng (kW / PF_UPS)
  const requiredKvaByS = loadKva * reserveFactor * inrushFactor;
  const requiredKvaByP = (loadKw * reserveFactor * inrushFactor) / outputPf;
  // Ắc quy theo thời gian lưu điện: năng lượng xả qua nghịch lưu, chia hệ số dung lượng khả dụng theo tốc độ xả
  const batteryEnergyKwh = (loadKw * (autonomyMinutes / 60)) / 0.93;
  const dischargeFactor = upsDischargeFactor(autonomyMinutes);
  const batteryNominalKwh = batteryEnergyKwh / dischargeFactor;
  // Bộ nạp: 0.1C (nạp lại ~90% trong 8–10h). Công suất nạp tăng theo dung lượng ắc quy → theo thời gian lưu điện
  const chargePowerKw = 0.1 * batteryNominalKwh;
  // Chỉnh lưu UPS thường dư ~20% công suất định mức cho nạp ắc quy; vượt mức này phải nâng UPS (hoặc thêm bộ nạp ngoài)
  const requiredKvaByCharge = (loadKw + chargePowerKw) / (1.2 * outputPf);
  const minRequiredKva = Math.max(requiredKvaByS, requiredKvaByP, requiredKvaByCharge);
  const sizedByCharge = requiredKvaByCharge > Math.max(requiredKvaByS, requiredKvaByP) + 1e-9;

  const activeUnits = Math.max(1, Math.min(4, Math.round(cfg.parallelActiveCount || 1)));
  const redundancy = cfg.redundancy === 'N_PLUS_1' ? 'N_PLUS_1' : 'N';
  const totalUnits = redundancy === 'N_PLUS_1' ? activeUnits + 1 : activeUnits;

  const targetPerUnitKva = minRequiredKva / activeUnits;
  const recommendedUnitKva =
    UPS_RATINGS_KVA.find((k) => k >= targetPerUnitKva) ||
    UPS_RATINGS_KVA[UPS_RATINGS_KVA.length - 1];

  const unitKva = cfg.autoSelect
    ? recommendedUnitKva
    : Math.max(1, cfg.unitKva || recommendedUnitKva);

  const installedActiveKva = activeUnits * unitKva;
  const installedTotalKva = totalUnits * unitKva;
  const installedActiveKw = installedActiveKva * outputPf;

  const loadingByS = installedActiveKva > 0 ? (loadKva / installedActiveKva) * 100 : 0;
  const loadingByP = installedActiveKw > 0 ? (loadKw / installedActiveKw) * 100 : 0;
  const loadingPercent = Math.max(loadingByS, loadingByP);

  const phaseMode = cfg.phaseMode || '3P_3P';
  const outputNominalCurrentA =
    phaseMode === '3P_3P'
      ? (loadKva * 1000) / (Math.sqrt(3) * uLine)
      : (loadKva * 1000) / uPhase;

  // Đầu vào chỉnh lưu = (tải + nạp ắc quy 0.1C) / η; tối thiểu theo hệ số nạp mặc định (1.15) của bộ nạp tích hợp
  const pInputWithChargeKw = Math.max(
    (loadKw + chargePowerKw) / efficiency,
    (loadKw / efficiency) * batteryChargeFactor
  );
  const inputPf = 0.99;
  const inputCurrentWithChargeA =
    phaseMode === '1P_1P'
      ? (pInputWithChargeKw * 1000) / (uPhase * inputPf)
      : (pInputWithChargeKw * 1000) / (Math.sqrt(3) * uLine * inputPf);
  const recommendedInputCbA = pickStandardBreakerIn(inputCurrentWithChargeA, 1.12);

  // Tổ ắc quy DC: Ah quy đổi theo DC bus, chia chuỗi song song khối 12V (≤ 200Ah/khối)
  const dcBusVoltageV = unitKva >= 100 ? 480 : unitKva >= 30 ? 384 : 240;
  const batteryBankAh = Math.max(7, Math.ceil((batteryNominalKwh * 1000) / dcBusVoltageV));
  const maxBlockAh = UPS_BATTERY_BLOCK_AH[UPS_BATTERY_BLOCK_AH.length - 1];
  const batteryStrings = Math.max(1, Math.ceil(batteryBankAh / maxBlockAh));
  const batteryBlockAh =
    UPS_BATTERY_BLOCK_AH.find((a) => a * batteryStrings >= batteryBankAh) ?? maxBlockAh;
  const blocksPerString = Math.round(dcBusVoltageV / 12);
  const batteryLabel = `${batteryStrings > 1 ? `${batteryStrings} chuỗi × ` : ''}${blocksPerString} bình 12V-${batteryBlockAh}Ah`;

  const upsIssues: CheckIssue[] = [];
  if (loadKva <= 0.01) {
    upsIssues.push({
      code: 'UPS_NO_LOAD',
      severity: 'WARNING',
      message: `Tủ ${node.code} đang có phụ tải = 0 kVA. Hãy thêm lộ phụ tải bên dưới tủ để tính chọn UPS.`,
      recommendation: `Thêm ít nhất 1 lộ phụ tải bên dưới tủ ${node.code}, hoặc tắt tùy chọn UPS dự phòng nếu tủ chưa dùng.`,
      action: { label: 'Tắt UPS ở tủ này', kind: 'DISABLE_UPS' },
    });
  } else {
    if (loadingByS > 100 || loadingByP > 100) {
      upsIssues.push({
        code: 'UPS_OVERLOAD',
        severity: 'FAIL',
        message: `UPS quá tải (${loadingPercent.toFixed(1)}%): Phụ tải ${loadKva.toFixed(1)}kVA / ${loadKw.toFixed(1)}kW vượt công suất khả dụng ${installedActiveKva}kVA (${installedActiveKw.toFixed(1)}kW).`,
        recommendation: `Nâng công suất mỗi bộ UPS lên tối thiểu ${recommendedUnitKva}kVA (hoặc tăng số bộ chịu tải N) để đáp ứng S_UPS min = ${minRequiredKva.toFixed(1)}kVA.`,
        action: { label: `Đặt UPS ${recommendedUnitKva}kVA`, kind: 'SET_UPS_KVA', valueNum: recommendedUnitKva },
        secondaryAction: !cfg.autoSelect
          ? { label: 'Bật Tự chọn UPS', kind: 'SET_UPS_AUTO' }
          : undefined,
      });
    } else if (loadingPercent > 85) {
      const nextUpsKva = UPS_RATINGS_KVA.find((k) => k > unitKva) || unitKva;
      upsIssues.push({
        code: 'UPS_HIGH_LOAD',
        severity: 'INFO',
        message: `UPS mang tải cao (${loadingPercent.toFixed(1)}% > 85%), thiếu biên độ dự phòng mở rộng (khuyến nghị ≤ 80%).`,
        recommendation: `Nên nâng lên cấp ${nextUpsKva}kVA/bộ để duy trì mức tải ≤ 80% và đảm bảo tuổi thọ module chỉnh lưu/nghịch lưu.`,
        action:
          nextUpsKva > unitKva
            ? { label: `Nâng UPS → ${nextUpsKva}kVA`, kind: 'SET_UPS_KVA', valueNum: nextUpsKva }
            : undefined,
        secondaryAction: !cfg.autoSelect
          ? { label: 'Bật Tự chọn UPS', kind: 'SET_UPS_AUTO' }
          : undefined,
      });
    }
    if (sizedByCharge) {
      upsIssues.push({
        code: 'UPS_CHARGER_SIZING',
        severity: 'WARNING',
        message: `Lưu điện ${autonomyMinutes} phút cần ắc quy ${batteryNominalKwh.toFixed(1)}kWh, công suất nạp 0.1C ≈ ${chargePowerKw.toFixed(1)}kW vượt dư lượng chỉnh lưu UPS (~20%) → công suất UPS phải chọn theo nạp (${requiredKvaByCharge.toFixed(1)}kVA).`,
        recommendation: `Giảm thời gian lưu điện, hoặc giữ UPS theo tải và lắp bộ nạp ắc quy ngoài (external charger) ${Math.ceil(chargePowerKw)}kW.`,
      });
    }
    if (hasMotorLoadWarning) {
      upsIssues.push({
        code: 'UPS_MOTOR_LOAD',
        severity: 'WARNING',
        message:
          'Tủ UPS có lộ động cơ/HVAC/bơm: dòng khởi động lớn có thể kích hoạt Static Bypass, đã áp dụng hệ số xung 1.25× khi chọn công suất.',
        recommendation:
          'Nên tách động cơ/bơm không thiết yếu ra khỏi nhánh UPS (cấp qua ATS lưới/MPĐ), hoặc lắp biến tần (VFD)/khởi động mềm để triệt tiêu dòng xung kích.',
        action:
          reserveFactor < 1.35
            ? { label: 'Tăng K dự phòng → 1.35', kind: 'SET_UPS_RESERVE', valueNum: 1.35 }
            : undefined,
      });
    }
  }

  const unitPrefix =
    redundancy === 'N_PLUS_1'
      ? `${activeUnits}+1×${unitKva}kVA`
      : activeUnits > 1
        ? `${activeUnits}×${unitKva}kVA`
        : `${unitKva}kVA`;

  return {
    enabled: true,
    redundancy,
    phaseMode,
    activeUnits,
    totalUnits,
    unitKva,
    recommendedUnitKva,
    installedActiveKva,
    installedTotalKva,
    installedActiveKw: Number(installedActiveKw.toFixed(1)),
    loadKw: Number(loadKw.toFixed(2)),
    loadKva: Number(loadKva.toFixed(2)),
    loadCosPhi: Number(loadCosPhi.toFixed(3)),
    inrushFactor,
    requiredKvaByS: Number(requiredKvaByS.toFixed(2)),
    requiredKvaByP: Number(requiredKvaByP.toFixed(2)),
    minRequiredKva: Number(minRequiredKva.toFixed(2)),
    loadingPercent: Number(loadingPercent.toFixed(1)),
    outputNominalCurrentA: Number(outputNominalCurrentA.toFixed(1)),
    inputCurrentWithChargeA: Number(inputCurrentWithChargeA.toFixed(1)),
    recommendedInputCbA,
    autonomyMinutes,
    batteryEnergyKwh: Number(batteryEnergyKwh.toFixed(2)),
    dcBusVoltageV,
    batteryBankAh,
    dischargeFactor: Number(dischargeFactor.toFixed(2)),
    batteryNominalKwh: Number(batteryNominalKwh.toFixed(2)),
    chargePowerKw: Number(chargePowerKw.toFixed(2)),
    requiredKvaByCharge: Number(requiredKvaByCharge.toFixed(2)),
    sizedByCharge,
    batteryStrings,
    batteryBlockAh,
    blocksPerString,
    batteryLabel,
    hasMaintenanceBypass: cfg.hasMaintenanceBypass !== false,
    hasMotorLoadWarning,
    label: `UPS ${unitPrefix} · ${autonomyMinutes}p`,
    status: worstStatus(upsIssues.map((i) => i.severity)),
    issues: upsIssues,
  };
}

function computeCapacitorForMsb(
  capacitor: CapacitorConfig,
  pBefore: number,
  qBefore: number,
  cosBefore: number,
  uLine: number,
  ik3SecondaryKa: number
): { capCalc: CapacitorCalculation; qAfter: number } {
  if (capacitor.enabled && pBefore > 0) {
    const tanBefore = qBefore / pBefore;
    const targetCos = Math.max(0.85, Math.min(0.99, capacitor.targetCosPhi));
    const tanTarget = Math.sqrt(1 - targetCos * targetCos) / targetCos;
    const requiredKvar = Math.max(0, pBefore * (tanBefore - tanTarget));
    const stepSize = Math.max(5, capacitor.stepSizeKvar);
    const recommendedSteps =
      capacitor.manualSteps && capacitor.manualSteps > 0
        ? capacitor.manualSteps
        : Math.max(0, Math.ceil(requiredKvar / stepSize));
    const installedKvar = recommendedSteps * stepSize;
    const qAfter = Math.max(0, qBefore - installedKvar);

    const sAfterTmp = Math.sqrt(pBefore * pBefore + qAfter * qAfter);
    const cosAfter = sAfterTmp > 0 ? Math.min(0.999, pBefore / sAfterTmp) : 1;
    const capCurrentA = (installedKvar * 1000) / (Math.sqrt(3) * uLine);
    const breakerInA = pickStandardBreakerIn(capCurrentA * 1.43);
    const breakerIcuKa = pickStandardIcu(ik3SecondaryKa, 'MCCB');

    // Cáp tủ bù: 1 sợi đến 300 mm²; dòng lớn chạy song song (≥ MIN_PARALLEL_SECTION_MM2), Iz = Iz0(E) × 0,91 × số sợi
    let capRow = CABLE_TABLE[CABLE_TABLE.length - 1];
    let capRuns = Math.ceil(breakerInA / (capRow.iz0CuXlpe.E * 0.91));
    for (let runs = 1; runs <= 10; runs++) {
      const row = CABLE_TABLE.find(
        (r) => (runs === 1 || r.sectionMm2 >= MIN_PARALLEL_SECTION_MM2) && r.iz0CuXlpe.E * 0.91 * runs >= breakerInA
      );
      if (row) {
        capRow = row;
        capRuns = runs;
        break;
      }
    }
    const capCore = `Cu/XLPE/PVC 3x${capRow.sectionMm2}+1E${pickStandardPeSection(capRow.sectionMm2)}mm²`;

    return {
      qAfter,
      capCalc: {
        enabled: true,
        requiredKvar: Number(requiredKvar.toFixed(1)),
        stepSizeKvar: stepSize,
        recommendedSteps,
        installedKvar,
        ratedCurrentA: Number(capCurrentA.toFixed(1)),
        contactorRatingA: Math.ceil(capCurrentA * 1.43),
        breakerInA,
        breakerIcuKa,
        cableLabel: capRuns > 1 ? `${capRuns}×(${capCore})` : capCore,
        cosPhiBefore: Number(cosBefore.toFixed(3)),
        cosPhiAfter: Number(cosAfter.toFixed(3)),
        evnCompliant: cosAfter >= 0.9,
      },
    };
  }

  return {
    qAfter: qBefore,
    capCalc: {
      enabled: false,
      requiredKvar: 0,
      stepSizeKvar: capacitor.stepSizeKvar,
      recommendedSteps: 0,
      installedKvar: 0,
      ratedCurrentA: 0,
      contactorRatingA: 0,
      breakerInA: 0,
      breakerIcuKa: 0,
      cableLabel: '—',
      cosPhiBefore: Number(cosBefore.toFixed(3)),
      cosPhiAfter: Number(cosBefore.toFixed(3)),
      evnCompliant: cosBefore >= 0.9,
    },
  };
}

function computeGeneratorForMsb(params: {
  genConfig: GeneratorConfig;
  rootMsb: DistributionNode;
  aggMap: Record<string, AggregatedLoad>;
  /** Tổng hợp tải theo chế độ vận hành — MPĐ chọn theo chế độ Mất lưới */
  aggByMode: Record<OperatingMode, Record<string, AggregatedLoad>>;
  /** Tải PCCC trong chế độ Cháy (không nhân dự phòng phát triển) */
  pcccAgg: Record<string, AggregatedLoad>;
  /** Dự phòng phát triển (0.2 = 20%) áp cho tải không phải PCCC */
  devReserve: number;
  pBefore: number;
  qBefore: number;
  uLine: number;
  ik3SecondaryKa: number;
  normalSourceCurrentA: number;
  /** In của CB tổng MSB (lộ cấp từ MBA) — CB phía lưới trong cặp ACB liên động chọn theo đây */
  msbIncomerBreakerInA?: number;
  projectBreakerBrand: BreakerBrand;
  voltagePhaseV: number;
  substationId: string;
  substationCode: string;
  msbId: string;
  msbCode: string;
  /** Kịch bản cháy giữ tải ưu tiên thiết yếu (settings.fireScenario = KEEP_ESSENTIAL) */
  fireKeepsEssential?: boolean;
}): GeneratorCalculation {
  const {
    genConfig,
    rootMsb,
    aggMap,
    aggByMode,
    pcccAgg,
    devReserve,
    pBefore,
    qBefore,
    uLine,
    ik3SecondaryKa,
    normalSourceCurrentA,
    msbIncomerBreakerInA,
    projectBreakerBrand,
    voltagePhaseV,
    substationId,
    substationCode,
    msbId,
    msbCode,
  } = params;

  // MPĐ chọn theo trường hợp nặng hơn giữa 2 kịch bản (khi cháy chỉ tải PCCC hoạt động):
  //  TH1 — Mất lưới, KHÔNG cháy: "Toàn bộ tải" → mọi tải trừ PCCC (= tải chế độ Bình thường);
  //        "Chỉ tải ưu tiên" → tải ưu tiên + luôn hoạt động (chế độ Mất lưới).
  //  TH2 — Mất lưới KHI CHÁY: chỉ tải PCCC + luôn hoạt động (chế độ Cháy).
  // Tủ bù cắt khi chạy MPĐ → dùng Q trước bù.
  const allLoads = genConfig.operationMode !== 'PRIORITY_ONLY';
  const case1Mode: OperatingMode = allLoads ? 'NORMAL' : 'GRID_LOSS';
  const loadOf = (mode: OperatingMode, node: DistributionNode): { pKw: number; qKvar: number } => {
    const a = aggByMode[mode][node.id];
    return { pKw: a?.activeKw ?? 0, qKvar: a?.reactiveKvar ?? 0 };
  };
  /** Nhánh có tải phải chạy MPĐ (TH1 hoặc TH2) */
  const gridLoss = (node: DistributionNode): { pKw: number; qKvar: number } => {
    const a = loadOf('GRID_LOSS', node);
    const b = loadOf('FIRE', node);
    return { pKw: a.pKw + b.pKw, qKvar: a.qKvar + b.qKvar };
  };
  const mkCase = (pKw: number, qKvar: number): ModeLoad => {
    const s = Math.sqrt(pKw * pKw + qKvar * qKvar);
    return { pKw, qKvar, sKva: s, cosPhi: s > 0.001 ? Math.min(0.999, pKw / s) : 1 };
  };

  let case1 = mkCase(loadOf(case1Mode, rootMsb).pKw, loadOf(case1Mode, rootMsb).qKvar);
  let case2 = mkCase(loadOf('FIRE', rootMsb).pKw, loadOf('FIRE', rootMsb).qKvar);
  void pBefore;
  void qBefore;

  // Tách thanh cái (theo bản vẽ mẫu SLD): phân đoạn ƯU TIÊN có ACB MBA + ACB MPĐ + các lộ được tích ưu tiên;
  // phân đoạn KHÔNG ưu tiên nối qua ACB liên lạc. MPĐ cấp TOÀN BỘ phân đoạn ưu tiên.
  const splitBus = genConfig.enabled && genConfig.priorityBusSplit === true;
  const msbKdtForSplit = clampPanelKdt(rootMsb.demandFactor);
  const priorityLines: DistributionNode[] = [];
  let prioSecKw = 0;
  let prioSecQ = 0;
  let nonPrioSecKw = 0;
  let nonPrioSecQ = 0;
  // Tách thêm phân đoạn PCCC (ACB.4): lộ ưu tiên KHÔNG có tải chạy khi cháy → phân đoạn ưu tiên, cắt khi báo cháy
  const fireSplit = splitBus && genConfig.fireBusSplit === true;
  const fireActivity = fireSplit
    ? computeLoadActivity(rootMsb, { fireKeepsEssential: params.fireKeepsEssential })
    : undefined;
  const fireLines: DistributionNode[] = [];
  const prioOnlyLines: DistributionNode[] = [];
  let prioOnlyKw = 0;
  let prioOnlyQ = 0;
  if (splitBus) {
    let c1Kw = 0, c1Q = 0, c2Kw = 0, c2Q = 0;
    for (const ch of rootMsb.children) {
      if (isPriorityNode(ch)) {
        priorityLines.push(ch);
        const inFireSection = !fireActivity || branchActiveIn(ch, 'FIRE', fireActivity);
        if (fireSplit) {
          if (inFireSection) fireLines.push(ch);
          else {
            prioOnlyLines.push(ch);
            prioOnlyKw += aggMap[ch.id]?.activeKw ?? 0;
            prioOnlyQ += aggMap[ch.id]?.reactiveKvar ?? 0;
          }
        }
        const a1 = loadOf('GRID_LOSS', ch);
        c1Kw += a1.pKw;
        c1Q += a1.qKvar;
        // Phân đoạn ưu tiên bị ACB.4 cắt khi báo cháy → không tính vào kịch bản Cháy
        if (inFireSection) {
          const a2 = loadOf('FIRE', ch);
          c2Kw += a2.pKw;
          c2Q += a2.qKvar;
        }
      } else {
        const a = aggMap[ch.id];
        nonPrioSecKw += a?.activeKw ?? 0;
        nonPrioSecQ += a?.reactiveKvar ?? 0;
      }
    }
    case1 = mkCase(c1Kw * msbKdtForSplit, c1Q * msbKdtForSplit);
    case2 = mkCase(c2Kw * msbKdtForSplit, c2Q * msbKdtForSplit);
    nonPrioSecKw *= msbKdtForSplit;
    nonPrioSecQ *= msbKdtForSplit;
    prioOnlyKw *= msbKdtForSplit;
    prioOnlyQ *= msbKdtForSplit;
  }
  // Dự phòng phát triển: nhân cho tải không phải PCCC (tải PCCC giữ nguyên — bảng V5)
  const pc = pcccAgg[rootMsb.id];
  const pcP = Math.min(case2.pKw, pc?.activeKw ?? 0);
  const pcQ = Math.min(case2.qKvar, pc?.reactiveKvar ?? 0);
  const kRes = 1 + devReserve;
  const design1 = mkCase(case1.pKw * kRes, case1.qKvar * kRes);
  const design2 = mkCase((case2.pKw - pcP) * kRes + pcP, (case2.qKvar - pcQ) * kRes + pcQ);
  const governingCase: 'GRID_LOSS' | 'FIRE' = design2.sKva > design1.sKva + 1e-9 ? 'FIRE' : 'GRID_LOSS';
  const govCase = governingCase === 'FIRE' ? design2 : design1;
  const actualGovKva = (governingCase === 'FIRE' ? case2 : case1).sKva;
  const reqKw = govCase.pKw;
  const reqQ = govCase.qKvar;
  if (splitBus) {
    prioSecKw = reqKw;
    prioSecQ = reqQ;
  }
  const reqKva = Math.sqrt(reqKw * reqKw + reqQ * reqQ);
  const reqCosPhi = reqKva > 0.001 ? Math.min(0.999, reqKw / reqKva) : 0.85;

  const unitCount = Math.max(1, Math.min(4, Math.round(genConfig.unitCount || 1)));
  const requiresSyncPanel = unitCount >= 2 || !!genConfig.sharedSyncCode;
  const genPf = Math.max(0.7, Math.min(0.95, genConfig.powerFactor || 0.8));
  const xdPrime = Math.max(8, Math.min(30, genConfig.xdPrimePercent || 15));

  const targetTotalGenKva = Math.max(reqKva / 0.8, reqKw / (0.8 * genPf));
  const targetPerUnitKva = targetTotalGenKva / unitCount;
  const recommendedUnitKva =
    GENERATOR_RATINGS_KVA.find((k) => k >= targetPerUnitKva) ||
    GENERATOR_RATINGS_KVA[GENERATOR_RATINGS_KVA.length - 1];

  const chosenUnitKva = genConfig.autoSelect
    ? recommendedUnitKva
    : Math.max(30, genConfig.unitKva || recommendedUnitKva);
  const totalGenKva = unitCount * chosenUnitKva;
  const totalGenKw = totalGenKva * genPf;

  const ratedCurrentPerUnitA = (chosenUnitKva * 1000) / (Math.sqrt(3) * uLine);
  const totalRatedCurrentA = unitCount * ratedCurrentPerUnitA;
  // % mang tải theo tải thực (chưa gồm dự phòng phát triển)
  const genLoadingPercent = totalGenKva > 0 ? (actualGovKva / totalGenKva) * 100 : 0;

  const ik3PerUnitKa = (1.05 * ratedCurrentPerUnitA) / ((xdPrime / 100) * 1000);
  const ik3TotalKa = unitCount * ik3PerUnitKa;

  const unitBreakerInA = pickStandardBreakerIn(ratedCurrentPerUnitA * 1.15);
  const unitBreakerType: BreakerType =
    unitBreakerInA >= 800 || requiresSyncPanel ? 'ACB' : 'MCCB';
  const unitBreakerIcuKa = pickStandardIcu(
    Math.max(ik3TotalKa, ik3SecondaryKa * 0.5),
    unitBreakerType
  );
  const unitBreakerModel = resolveEquipmentModel(
    projectBreakerBrand,
    unitBreakerType,
    unitBreakerInA,
    unitBreakerIcuKa
  );

  // ===== Cáp MPĐ → ATS/MSB (hoặc → tủ hòa) và tủ hòa → ATS: tính đầy đủ như một lộ cáp =====
  // Chiều dài luôn lấy theo ô "Cáp L (m)" (cableLengthM)
  const genCableLen = Math.max(3, genConfig.cableLengthM || genConfig.cable?.lengthM || 18);
  const genCableInput: CableInput = {
    material: 'Cu',
    insulation: 'XLPE',
    method: 'E',
    ambientTempC: 35,
    groupingCircuits: unitCount > 1 ? 2 : 1,
    autoSelect: true,
    manualSectionMm2: 240,
    manualRuns: 1,
    ...genConfig.cable,
    lengthM: genCableLen,
  };
  const genDropLimit = Math.max(0.5, Math.min(5, genConfig.cableMaxDropPercent ?? 2.5));
  // Tổng trở nguồn MPĐ theo X''d (IEC 60909: R_G ≈ 0.15·X''d với máy phát hạ thế)
  const xUnitOhm = (xdPrime / 100) * ((uLine * uLine) / (chosenUnitKva * 1000));
  const rUnitOhm = 0.15 * xUnitOhm;
  const genPhiSin = Math.sqrt(1 - genPf * genPf);

  const evalGenCable = (
    suffix: 'unit' | 'sync',
    sourceKva: number,
    designCurrentA: number,
    br: { inA: number; type: BreakerType; icuKa: number },
    lengthM: number,
    /** Số tổ máy cùng cấp ngắn mạch vào điểm sự cố (Ik3 max) */
    parallelUnits: number
  ): CalculatedNodeResult =>
    evaluateSegment({
      nodeId: `${msbId}-gen-${suffix}-cable`,
      code: suffix === 'unit' ? 'MPĐ' : genConfig.syncPanelCode || 'SYNC-01',
      name: suffix === 'unit' ? 'Cáp máy phát điện' : 'Cáp tủ hòa đồng bộ → ATS',
      kind: 'MSB',
      parentId: null,
      level: 0,
      substationId,
      substationCode,
      msbId,
      msbCode,
      isSinglePhase: false,
      isLighting: false,
      agg: {
        installedKw: sourceKva * genPf,
        activeKw: sourceKva * genPf,
        reactiveKvar: sourceKva * genPhiSin,
        apparentKva: sourceKva,
        cosPhi: genPf,
        safetyFactor: 1,
        designCurrentA,
        phaseCurrentsA: { L1: designCurrentA, L2: designCurrentA, L3: designCurrentA },
      },
      cable: (() => {
        const base = suffix === 'unit' ? genCableInput : { ...genCableInput, autoSelect: true, lengthM };
        const conductor = suffix === 'unit' ? genConfig.unitConductor : genConfig.syncConductor;
        // Busway: tự chọn cỡ theo In CB, Icw và sụt áp
        return conductor === 'BUSWAY' ? { ...base, conductor: 'BUSWAY' as const, autoSelect: true } : base;
      })(),
      breaker: {
        autoSelect: false,
        type: br.type,
        // Bộ cắt LSI người dùng chọn cho CB MPĐ: kiểm tra cắt từ / Lmax theo đúng Isd đã chỉnh
        curve: br.type === 'ACB' || genConfig.breakerTripUnit === 'LSI' ? 'ELEC' : 'TM',
        isdMultiple: genConfig.breakerTripUnit === 'LSI' ? genConfig.lsiIsdMultiple : undefined,
        manualInA: br.inA,
        manualIcuKa: br.icuKa,
        poles: '4P',
      },
      upstreamImpedance: { rOhm: rUnitOhm / parallelUnits, xOhm: xUnitOhm / parallelUnits },
      // Ik1 min: chỉ 1 tổ máy chạy (trường hợp bất lợi nhất), Z0 ≈ Z1
      upstreamLoopImpedance: { rOhm: rUnitOhm, xOhm: xUnitOhm },
      upstreamDropPercent: 0,
      upstreamBreakerInA: null,
      upstreamBreakerType: null,
      upstreamBreakerCurve: null,
      voltageLineV: uLine,
      voltagePhaseV,
      allowedDropPercent: genDropLimit,
      projectBreakerBrand,
    });

  /**
   * MPĐ có dòng ngắn mạch nhỏ (≈ Ir / X''d) nên CB nhiệt-từ thường không cắt tức thời được.
   * Thay khuyến nghị chung (tăng tiết diện / RCD) bằng khuyến nghị đúng cho máy phát.
   */
  const adaptGenMagTrip = (res: CalculatedNodeResult, breakerInA: number): CalculatedNodeResult => {
    const idx = res.issues.findIndex((i) => i.code === 'MAG_TRIP');
    if (idx < 0) return res;
    const prot = assessGenProtection({
      ik1MinA: res.ik1MinKa * 1000,
      breakerInA,
      unitRatedCurrentA: ratedCurrentPerUnitA,
      tripUnit: genConfig.breakerTripUnit,
      isdMultiple: genConfig.lsiIsdMultiple,
      excitation: genConfig.excitation,
    });
    const issues = [...res.issues];
    const withStatus = (list: CheckIssue[]) => ({
      ...res,
      issues: list,
      status: worstStatus([...list.map((i) => i.severity), res.raceway?.status ?? 'PASS']),
    });
    if (prot.ok) {
      issues.splice(idx, 1);
      return withStatus(issues);
    }
    issues[idx] = {
      code: 'GEN_MAG_TRIP',
      severity: 'WARNING',
      message: `Dòng ngắn mạch MPĐ nhỏ: Ik1 min ${res.ik1MinKa.toFixed(2)}kA chưa đạt ngưỡng cắt tức thời của CB ${breakerInA}A.`,
      recommendation: prot.recommendation,
      action: prot.action,
      secondaryAction: prot.secondaryAction,
    };
    return withStatus(issues);
  };

  const unitCable = evalGenCable(
    'unit',
    chosenUnitKva,
    ratedCurrentPerUnitA,
    { inA: unitBreakerInA, type: unitBreakerType, icuKa: unitBreakerIcuKa },
    genCableLen,
    unitCount
  );
  const unitCableAdapted = adaptGenMagTrip(unitCable, unitBreakerInA);
  const unitCableLabel = unitCable.cableLabel;

  // Tủ SYNC dùng chung: CB lộ ra → MSB này chọn theo dòng lớn nhất của lộ (không theo tổng MPĐ)
  const syncOutA = genConfig.sharedSyncCode && genConfig.syncOutputCurrentA ? genConfig.syncOutputCurrentA : totalRatedCurrentA;
  const syncBreakerInA = pickStandardBreakerIn(syncOutA * 1.1);
  const syncBreakerType: BreakerType = syncBreakerInA >= 630 ? 'ACB' : 'MCCB';
  const syncBreakerIcuKa = pickStandardIcu(ik3TotalKa, syncBreakerType);
  const syncBreakerModel = resolveEquipmentModel(
    projectBreakerBrand,
    syncBreakerType,
    syncBreakerInA,
    syncBreakerIcuKa
  );
  const syncCableLen = !requiresSyncPanel
    ? 0
    : genConfig.sharedSyncCode && genConfig.syncOutputCableLengthM
      ? Math.max(3, genConfig.syncOutputCableLengthM)
      : Math.max(5, Math.round(genCableLen * 0.7));
  const syncCable = requiresSyncPanel
    ? evalGenCable(
        'sync',
        genConfig.sharedSyncCode ? (syncOutA * Math.sqrt(3) * uLine) / 1000 : totalGenKva,
        syncOutA,
        { inA: syncBreakerInA, type: syncBreakerType, icuKa: syncBreakerIcuKa },
        syncCableLen,
        unitCount
      )
    : undefined;
  const syncCableAdapted = syncCable ? adaptGenMagTrip(syncCable, syncBreakerInA) : undefined;
  const syncCableLabel = syncCable ? syncCable.cableLabel : unitCableLabel;
  const isInterlock = genConfig.atsInterlockType === 'ACB_INTERLOCK';
  // Tủ SYNC dùng chung: phía MPĐ của ATS chỉ mang dòng lộ SYNC → MSB này (không phải tổng các tổ máy)
  const atsTargetA = Math.max(normalSourceCurrentA, genConfig.sharedSyncCode ? syncOutA : totalRatedCurrentA);
  // ATS: một thiết bị mang cả 2 nguồn → theo dòng lớn hơn. 2 ACB liên động: CB phía lưới theo tải MSB
  // (= CB tổng MSB), CB phía MPĐ theo tải MPĐ (interlockGenBreakerInA bên dưới).
  const atsRatingA =
    isInterlock && msbIncomerBreakerInA && msbIncomerBreakerInA > 0
      ? msbIncomerBreakerInA
      : ATS_RATINGS_A.find((r) => r >= atsTargetA) || ATS_RATINGS_A[ATS_RATINGS_A.length - 1];
  // Cặp CB khóa liên động: phía LƯỚI theo dòng MBA/lộ cấp MSB, phía MÁY PHÁT theo dòng MPĐ
  // (bằng CB đầu ra MPĐ / tủ hòa) — không lấy chung một cỡ 1000A cho cả hai phía.
  const interlockGenBreakerInA = requiresSyncPanel ? syncBreakerInA : unitBreakerInA;
  const interlockGenBreakerType: BreakerType = interlockGenBreakerInA >= 630 ? 'ACB' : 'MCCB';
  const interlockGenBreakerIcuKa = pickStandardIcu(
    Math.max(ik3TotalKa, ik3SecondaryKa),
    interlockGenBreakerType
  );
  const gridSideType: BreakerType = atsRatingA >= 630 ? 'ACB' : 'MCCB';
  const atsLabel =
    isInterlock
      ? `Liên động ${gridSideType} ${atsRatingA}A ⇄ ${interlockGenBreakerType} ${interlockGenBreakerInA}A`
      : `${genConfig.atsInterlockType === 'ATS_3P' ? 'ATS 3P' : 'ATS 4P'} ${atsRatingA}A`;

  // ACB liên lạc: có lưới → đóng, cấp phân đoạn KHÔNG ưu tiên từ phân đoạn ưu tiên (MBA);
  // mất lưới (MPĐ chạy) hoặc báo cháy → mở (cuộn cắt ST). Chọn theo tải phân đoạn không ưu tiên.
  let busCoupler: PriorityBusCouplerCalculation | undefined;
  if (splitBus) {
    const kva = Math.sqrt(prioSecKw * prioSecKw + prioSecQ * prioSecQ);
    const nonKva = Math.sqrt(nonPrioSecKw * nonPrioSecKw + nonPrioSecQ * nonPrioSecQ);
    const ibCoupler = (nonKva * 1000) / (Math.sqrt(3) * uLine);
    const ib = (kva * 1000) / (Math.sqrt(3) * uLine);
    const inA = pickStandardBreakerIn(ibCoupler, 1.1);
    const frame = ACB_FRAME_RATINGS_A.find((f) => f >= inA) ?? inA;
    const icu = pickStandardIcu(ik3SecondaryKa, 'ACB');
    busCoupler = {
      priorityLineCodes: priorityLines.map((n) => n.code),
      priorityKw: Number(prioSecKw.toFixed(2)),
      priorityKva: Number(kva.toFixed(2)),
      priorityCurrentA: Number(ib.toFixed(1)),
      nonPriorityKw: Number(nonPrioSecKw.toFixed(2)),
      nonPriorityCurrentA: Number(ibCoupler.toFixed(1)),
      breakerInA: inA,
      breakerFrameA: frame,
      breakerIcuKa: icu,
      breakerModel: resolveEquipmentModel(projectBreakerBrand, 'ACB', inA, icu),
      label: `ACB liên lạc ${frame}AF/${inA}AT`,
    };
  }
  // ACB.4: có lưới / mất lưới → đóng (cấp phân đoạn ưu tiên); báo cháy → mở (ST). Chọn theo tải phân đoạn ưu tiên.
  let fireCoupler: FireBusCouplerCalculation | undefined;
  if (fireSplit) {
    const kva = Math.sqrt(prioOnlyKw * prioOnlyKw + prioOnlyQ * prioOnlyQ);
    const ib = (kva * 1000) / (Math.sqrt(3) * uLine);
    const inA = pickStandardBreakerIn(ib, 1.1);
    const frame = ACB_FRAME_RATINGS_A.find((f) => f >= inA) ?? inA;
    const icu = pickStandardIcu(ik3SecondaryKa, 'ACB');
    fireCoupler = {
      fireLineIds: fireLines.map((n) => n.id),
      fireLineCodes: fireLines.map((n) => n.code),
      priorityLineIds: prioOnlyLines.map((n) => n.id),
      priorityLineCodes: prioOnlyLines.map((n) => n.code),
      priorityKw: Number(prioOnlyKw.toFixed(2)),
      priorityCurrentA: Number(ib.toFixed(1)),
      breakerInA: inA,
      breakerFrameA: frame,
      breakerIcuKa: icu,
      breakerModel: resolveEquipmentModel(projectBreakerBrand, 'ACB', inA, icu),
      label: `ACB.4 cắt tải ưu tiên khi cháy ${frame}AF/${inA}AT`,
    };
    // Không có lộ không ưu tiên: ACB.3 chỉ còn ngăn tủ bù → gộp: lộ ưu tiên sang phía tủ bù, 1 ACB liên lạc cắt khi cháy
    if (prioOnlyLines.length > 0 && rootMsb.children.every((c) => isPriorityNode(c))) {
      fireCoupler.merged = true;
      fireCoupler.label = `ACB.3 liên lạc cắt khi cháy ${frame}AF/${inA}AT`;
    }
  }

  const genIssues: CheckIssue[] = [];
  if (splitBus) {
    if (priorityLines.length === 0) {
      genIssues.push({
        code: 'GEN_SPLIT_EMPTY',
        severity: 'WARNING',
        message: 'Đã tách thanh cái ưu tiên nhưng chưa có lộ ra nào của MSB được tích "Tải ưu tiên".',
        recommendation: 'Chọn các tủ cấp từ MSB cần chạy MPĐ và tích "Phụ tải ưu tiên" — tủ sẽ tự chuyển sang phân đoạn ưu tiên.',
      });
    }
    const hidden = rootMsb.children.filter(
      (ch) => !isPriorityNode(ch) && gridLoss(ch).pKw > 0.001
    );
    if (hidden.length > 0) {
      genIssues.push({
        code: 'GEN_SPLIT_HIDDEN_PRIORITY',
        severity: 'WARNING',
        message: `${hidden.length} lộ ở phân đoạn KHÔNG ưu tiên có phụ tải ưu tiên bên trong (${hidden
          .slice(0, 4)
          .map((n) => n.code)
          .join(', ')}${hidden.length > 4 ? '…' : ''}): khi mất lưới các tải này không được cấp từ MPĐ.`,
        recommendation:
          'Tích "Phụ tải ưu tiên" cho cả tủ để chuyển sang phân đoạn ưu tiên, hoặc tách các tải ưu tiên sang một tủ riêng cấp từ phân đoạn ưu tiên.',
        action: { label: `Chọn ${hidden[0].code}`, kind: 'SELECT_NODE', targetNodeId: hidden[0].id },
      });
    }
    if (fireSplit && priorityLines.length > 0 && prioOnlyLines.length === 0) {
      genIssues.push({
        code: 'GEN_FIRE_SPLIT_EMPTY',
        severity: 'WARNING',
        message:
          'Đã tách phân đoạn PCCC nhưng mọi lộ ưu tiên đều có tải chạy khi cháy — phân đoạn ưu tiên (sau ACB.4) không có lộ nào.',
        recommendation:
          'Bỏ tùy chọn tách phân đoạn PCCC, hoặc tách tải ưu tiên (không phải PCCC) sang tủ riêng để cắt bằng ACB.4 khi cháy.',
      });
    }
  }
  // MSB thuộc tủ SYNC dùng chung: công suất MPĐ kiểm tra ở cấp tủ SYNC (tổng 2 MSB), không theo riêng MSB
  if (genConfig.enabled && !genConfig.sharedSyncCode) {
    if (genConfig.operationMode === 'PRIORITY_ONLY' && reqKva <= 0.1) {
      genIssues.push({
        code: 'GEN_NO_PRIORITY',
        severity: 'WARNING',
        message:
          'Chế độ tải ưu tiên đang có tổng công suất = 0 kVA. Hãy đánh dấu "Tải ưu tiên" ở tủ DB hoặc phụ tải cần cấp MPĐ.',
        recommendation:
          'MPĐ chỉ cấp tải ưu tiên + PCCC: đánh dấu "Tải ưu tiên (MPĐ)" ở tủ DB / phụ tải thiết yếu (thang máy, chiếu sáng sự cố, bơm sinh hoạt, CNTT…). Tải PCCC tự nhận theo nhóm tải.',
      });
    }
    if (genLoadingPercent > 100) {
      genIssues.push({
        code: 'GEN_OVERLOAD',
        severity: 'FAIL',
        message: `Tổng công suất MPĐ (${totalGenKva} kVA) nhỏ hơn phụ tải yêu cầu (${reqKva.toFixed(1)} kVA). Cần tăng công suất hoặc số tổ máy.`,
        recommendation: `Chọn tổ máy tối thiểu ${recommendedUnitKva}kVA/tổ (hoặc tăng số tổ máy hòa đồng bộ), hoặc giảm bớt phụ tải không ưu tiên khi mất điện.`,
        action: { label: `Đặt MPĐ ${recommendedUnitKva}kVA`, kind: 'SET_GENERATOR_KVA', valueNum: recommendedUnitKva },
        secondaryAction: !genConfig.autoSelect
          ? { label: 'Bật Tự chọn MPĐ', kind: 'SET_GENERATOR_AUTO' }
          : undefined,
      });
    } else if (reqKw > totalGenKw) {
      genIssues.push({
        code: 'GEN_KW_LIMIT',
        severity: 'FAIL',
        message: `Công suất P yêu cầu (${reqKw.toFixed(1)} kW) vượt quá công suất tác dụng của MPĐ (${totalGenKw.toFixed(1)} kW ở cos φ ${genPf}).`,
        recommendation: `Tăng công suất MPĐ lên ≥ ${recommendedUnitKva}kVA/tổ để động cơ sơ cấp (diesel) đủ công suất tác dụng P ≥ ${reqKw.toFixed(1)}kW.`,
        action: { label: `Đặt MPĐ ${recommendedUnitKva}kVA`, kind: 'SET_GENERATOR_KVA', valueNum: recommendedUnitKva },
        secondaryAction: !genConfig.autoSelect
          ? { label: 'Bật Tự chọn MPĐ', kind: 'SET_GENERATOR_AUTO' }
          : undefined,
      });
    } else if (devReserve > 0 && reqKva > totalGenKva + 1e-6) {
      // Đủ tải thực nhưng thiếu dự phòng phát triển (đồng bộ với cảnh báo MBA)
      genIssues.push({
        code: 'GEN_DEV_RESERVE',
        severity: 'WARNING',
        message: `MPĐ ${totalGenKva} kVA đủ tải hiện tại (${actualGovKva.toFixed(1)} kVA) nhưng chưa đủ dự phòng phát triển ${Math.round(devReserve * 100)}% (S thiết kế ${reqKva.toFixed(1)} kVA).`,
        recommendation: `Chọn tổ máy ≥ ${recommendedUnitKva} kVA/tổ, hoặc bật Tự chọn MPĐ.`,
        action: { label: `Đặt MPĐ ${recommendedUnitKva}kVA`, kind: 'SET_GENERATOR_KVA', valueNum: recommendedUnitKva },
      });
    } else if (genLoadingPercent > 85) {
      const nextGenKva = GENERATOR_RATINGS_KVA.find((k) => k > chosenUnitKva) || chosenUnitKva;
      genIssues.push({
        code: 'GEN_HIGH_LOAD',
        severity: 'INFO',
        message: `Máy phát mang tải cao (${genLoadingPercent.toFixed(1)}%), ít dự phòng dòng khởi động động cơ/bơm PCCC.`,
        recommendation: `Nên giữ hệ số mang tải MPĐ ≤ 80% khi chạy liên tục; cân nhắc nâng lên cấp ${nextGenKva}kVA nếu có động cơ lớn khởi động trực tiếp (DOL).`,
        action:
          nextGenKva > chosenUnitKva
            ? { label: `Nâng MPĐ → ${nextGenKva}kVA`, kind: 'SET_GENERATOR_KVA', valueNum: nextGenKva }
            : undefined,
      });
    } else if (reqKva > 0.1 && genLoadingPercent < 50 && recommendedUnitKva < chosenUnitKva) {
      // Tối ưu kinh tế: MPĐ dư công suất → vốn đầu tư lớn, chạy non tải gây đóng muội (wet stacking)
      genIssues.push({
        code: 'GEN_OVERSIZED',
        severity: 'INFO',
        message: `MPĐ ${chosenUnitKva}kVA/tổ chỉ mang tải ${genLoadingPercent.toFixed(1)}% — chọn dư công suất.`,
        recommendation: `Cỡ kinh tế: ${recommendedUnitKva}kVA/tổ. MPĐ diesel chạy dưới 30–50% tải lâu dài dễ đóng muội, tốn nhiên liệu trên kWh.`,
        action: { label: `Tự chọn MPĐ ${recommendedUnitKva}kVA`, kind: 'SET_GENERATOR_AUTO' },
      });
    }
  }

  if (genConfig.enabled) {
    const cableIssues = [
      ...unitCableAdapted.issues.map((i) => ({ ...i, message: `Cáp MPĐ: ${i.message}` })),
      ...(syncCableAdapted?.issues ?? []).map((i) => ({
        ...i,
        message: `Cáp tủ hòa ${genConfig.syncPanelCode || 'SYNC-01'}: ${i.message}`,
      })),
    ];
    // Nút hành động của lộ cáp thường (đổi tiết diện / đường cong) không áp dụng cho cấu hình MPĐ;
    // chỉ giữ nút cấu hình MPĐ (SET_GEN_*: đổi CB sang LSI, kích từ PMG/AREP)
    const genOnly = (a: CheckIssueAction | undefined) => (a?.kind.startsWith('SET_GEN_') ? a : undefined);
    genIssues.push(
      ...cableIssues.map((i) => ({ ...i, action: genOnly(i.action), secondaryAction: genOnly(i.secondaryAction) }))
    );
  }

  const genStatus = genConfig.enabled
    ? worstStatus(genIssues.map((i) => i.severity))
    : 'PASS';

  return {
    enabled: genConfig.enabled,
    unitCount,
    requiresSyncPanel,
    syncPanelCode: genConfig.syncPanelCode || 'SYNC-01',
    unitKva: chosenUnitKva,
    totalGenKva,
    totalGenKw: Number(totalGenKw.toFixed(1)),
    ratedCurrentPerUnitA: Number(ratedCurrentPerUnitA.toFixed(1)),
    totalRatedCurrentA: Number(totalRatedCurrentA.toFixed(1)),
    requiredKw: Number(reqKw.toFixed(2)),
    requiredKva: Number(reqKva.toFixed(2)),
    requiredCosPhi: Number(reqCosPhi.toFixed(3)),
    loadingPercent: Number(genLoadingPercent.toFixed(1)),
    ik3PerUnitKa: Number(ik3PerUnitKa.toFixed(2)),
    ik3TotalKa: Number(ik3TotalKa.toFixed(2)),
    unitBreakerInA,
    unitBreakerIcuKa,
    unitBreakerType,
    unitBreakerLabel: `${unitBreakerType} ${unitBreakerType === 'ACB' ? '4P' : '3P'} ${unitBreakerInA}A (${unitBreakerIcuKa}kA)`,
    unitBreakerModel: `${BREAKER_BRAND_SHORT[projectBreakerBrand]} ${unitBreakerModel}`,
    unitCableLabel,
    unitCable: unitCableAdapted,
    unitCableLengthM: genCableLen,
    syncBreakerInA,
    syncBreakerIcuKa,
    syncBreakerType,
    syncCableLengthM: syncCableLen,
    syncBreakerLabel: `${syncBreakerType} ${syncBreakerType === 'ACB' ? '4P' : '3P'} ${syncBreakerInA}A (${syncBreakerIcuKa}kA)`,
    syncBreakerModel: `${BREAKER_BRAND_SHORT[projectBreakerBrand]} ${syncBreakerModel}`,
    syncCableLabel,
    syncCable: syncCableAdapted,
    atsRatingA,
    interlockGenBreakerInA,
    interlockGenBreakerType,
    interlockGenBreakerIcuKa,
    busCoupler,
    fireCoupler,
    atsLabel,
    atsInterlockType: genConfig.atsInterlockType,
    incomerRelays: genConfig.incomerRelays ?? 'BOTH',
    recommendedUnitKva,
    caseLoads: { GRID_LOSS: case1, FIRE: case2 },
    governingCase,
    designCaseLoads: { GRID_LOSS: design1, FIRE: design2 },
    designCaseKva: { GRID_LOSS: Number(design1.sKva.toFixed(2)), FIRE: Number(design2.sKva.toFixed(2)) },
    devReservePercent: Math.round(devReserve * 100),
    status: genStatus,
    issues: genIssues,
  };
}

/**
 * Hàm tính toán toàn hệ thống điện hạ thế 22kV/0.4kV (Hỗ trợ nhiều Trạm BA & nhiều Tủ MSB)
 */
/** Nút cấp từ máy phát khi mất lưới: vai trò ưu tiên / PCCC / luôn hoạt động (engine/operatingModes.ts) */
export function isPriorityNode(node: DistributionNode): boolean {
  return loadActiveIn(node, 'GRID_LOSS') || loadActiveIn(node, 'FIRE');
}

/**
 * Đánh dấu fedByGenerator cho từng nút của 1 MSB:
 * - Máy phát tắt → không nút nào.
 * - Chế độ cấp toàn bộ tải (ALL_LOADS) → MSB và mọi nút bên dưới.
 * - Chế độ tải ưu tiên (PRIORITY_ONLY) → nút ưu tiên và toàn bộ nút con của nó
 *   (một tủ được đánh dấu ưu tiên thì cả tủ chuyển sang nguồn máy phát qua ATS).
 */
export function markGeneratorFedNodes(
  rootMsb: DistributionNode,
  genConfig: GeneratorConfig | undefined,
  nodesById: Record<string, CalculatedNodeResult>
): void {
  const enabled = !!genConfig?.enabled;
  const split = genConfig?.priorityBusSplit === true;
  const allLoads = !split && genConfig?.operationMode === 'ALL_LOADS';
  // Tách thanh cái ưu tiên: chỉ lộ ra trực tiếp của MSB được tích ưu tiên (cả tủ) mới được MPĐ cấp
  const walk = (node: DistributionNode, inherited: boolean, isRoot: boolean, depth = 0) => {
    const fed =
      enabled &&
      (allLoads || inherited || (!isRoot && isPriorityNode(node) && (!split || depth === 1)));
    const res = nodesById[node.id];
    if (res) {
      res.fedByGenerator = fed;
      res.priorityFed = fed && !allLoads && !isRoot;
    }
    for (const ch of node.children) walk(ch, fed && !isRoot, false, depth + 1);
  };
  walk(rootMsb, false, true);
}

/**
 * Chọn SPD cho MSB / MDB / DB của 1 MSB (IEC 60364-5-53 §534).
 * Chiều dài "cách SPD cấp trên" = chiều dài cáp lộ cấp cho tủ (tủ cha luôn có SPD ở chế độ AUTO).
 */
export function assignSpdToPanels(
  rootMsb: DistributionNode,
  nodesById: Record<string, CalculatedNodeResult>,
  settings: Project['settings'],
  voltagePhaseV: number
): void {
  if (settings.spdEnabled === false) return;
  const walk = (node: DistributionNode) => {
    const res = nodesById[node.id];
    if (res && node.kind !== 'LOAD') {
      res.spd = selectSpd({
        kind: node.kind,
        mode: node.spdMode ?? 'AUTO',
        hasExternalLps: !!settings.hasExternalLps,
        lpsClass: settings.lpsClass ?? 'III',
        feederLengthM: node.cable?.lengthM ?? 0,
        panelBreakerInA: res.selectedBreakerInA,
        ik3Ka: res.ik3MaxKa,
        voltagePhaseV,
      });
    }
    node.children.forEach(walk);
  };
  walk(rootMsb);
}

function calculateSystemCore(project: Project): SystemCalculationResult {
  const { settings } = project;
  const breakerOpt = getBreakerOptimizeOptions(settings);
  const substations = getNormalizedSubstations(project);
  const projectBreakerBrand: BreakerBrand = settings.breakerBrand || 'SCHNEIDER';

  const uLine = settings.voltageLineV;
  const uPhase = settings.voltagePhaseV;
  const cMax = 1.05;

  const substationResults: SubstationCalculationResult[] = [];
  const msbsById: Record<string, MsbCalculationResult> = {};
  const allNodesById: Record<string, CalculatedNodeResult> = {};
  const allOrderedNodes: CalculatedNodeResult[] = [];

  let totalTransformerKva = 0;
  let totalInstalledKw = 0;
  let totalLoadBeforeKw = 0;
  let totalLoadBeforeKvar = 0;
  let totalLoadAfterKvar = 0;
  let totalCapacitorKvar = 0;
  let totalGenCount = 0;
  let totalGenKva = 0;
  let upsPanelCount = 0;
  let totalUpsKva = 0;
  let totalMsbCount = 0;

  for (const sub of substations) {
    const tr = sub.transformer;

    // 1. Trở kháng lưới 22kV & MBA 22/0.4kV (IEC 60909)
    const zGrid = (cMax * uLine * uLine) / (tr.gridShortCircuitMva * 1e6);
    const xGrid = 0.995 * zGrid;
    const rGrid = 0.1 * xGrid;

    const sTrVa = tr.kva * 1000;
    const zTr = (tr.ukPercent / 100) * ((uLine * uLine) / sTrVa);
    const rTr = (tr.pkWatts * uLine * uLine) / (sTrVa * sTrVa);
    const xTr = Math.sqrt(Math.max(0, zTr * zTr - rTr * rTr));

    const rSec = rGrid + rTr;
    const xSec = xGrid + xTr;
    const zSec = Math.sqrt(rSec * rSec + xSec * xSec);

    // Vòng sự cố 1 pha tại nguồn: Z_vòng = (2·Z1 + Z0)/3. MBA Dyn: Z0_MBA ≈ Z1_MBA, Z0 lưới bị chặn bởi cuộn tam giác
    const rLoopSrc = rTr + (2 / 3) * rGrid;
    const xLoopSrc = xTr + (2 / 3) * xGrid;

    const ik3SecondaryKa = (cMax * uLine) / (Math.sqrt(3) * zSec * 1000);
    const kappaSec = 1.02 + 0.98 * Math.exp(-3 * (rSec / Math.max(1e-6, xSec)));
    const ipkSecondaryKa = kappaSec * Math.sqrt(2) * ik3SecondaryKa;
    const ratedCurrentA = sTrVa / (Math.sqrt(3) * uLine);

    const msbList: MsbUnit[] = sub.msbs;
    const isSingleMsb = msbList.length === 1;
    const subMsbResults: MsbCalculationResult[] = [];
    const subTrIssues: CheckIssue[] = [];

    let subInstalledKw = 0;
    let subBeforeKw = 0;
    let subBeforeKvar = 0;
    let subAfterKvar = 0;
    // Tổng tải trạm theo từng chế độ vận hành (cộng vector các MSB)
    const subModes = Object.fromEntries(
      OPERATING_MODES.map((m) => [m, { p: 0, qB: 0, qA: 0 }])
    ) as Record<OperatingMode, { p: number; qB: number; qA: number }>;
    // Phần tải PCCC trong chế độ Cháy (không nhân dự phòng phát triển)
    const subPccc = { p: 0, q: 0 };

    const modeOpts = { fireKeepsEssential: settings.fireScenario === 'KEEP_ESSENTIAL' };
    const devReserve = Math.max(0, Math.min(1, (settings.developmentReservePercent ?? 0) / 100));
    for (const msbUnit of msbList) {
      totalMsbCount++;
      const rootMsb = msbUnit.rootMsb;
      // Tổng hợp phụ tải theo từng CHẾ ĐỘ VẬN HÀNH (Bình thường / Cháy / Mất lưới — engine/operatingModes.ts).
      // Mỗi lộ lấy chế độ có S lớn nhất (bao) để chọn CB, cáp, sụt áp.
      const activity = computeLoadActivity(rootMsb, modeOpts);
      const aggByMode = {} as Record<OperatingMode, Record<string, AggregatedLoad>>;
      for (const m of OPERATING_MODES) {
        aggByMode[m] = {};
        aggregateLoads(rootMsb, settings, aggByMode[m], (id) => activity.get(id)?.[m] ?? true);
      }
      // Riêng tải PCCC trong chế độ Cháy — không nhân dự phòng phát triển
      const loadRoles = computeLoadRoles(rootMsb);
      const pcccAgg: Record<string, AggregatedLoad> = {};
      aggregateLoads(rootMsb, settings, pcccAgg, (id) => loadRoles.get(id) === 'FIRE' && (activity.get(id)?.FIRE ?? false));
      const aggMap: Record<string, AggregatedLoad> = {};
      /**
       * In tối thiểu của CB cấp tủ = max(Kat × Ib) của các lộ ra (CB tủ trên không nhỏ hơn CB lộ dưới).
       * Cần khi Kat lệch nhau (VD tủ 1.10 cấp cho 1 động cơ 1.25): nếu không, CB tổng tủ < CB động cơ.
       */
      const breakerNeedMemo = new Map<DistributionNode, number>();
      /** Dòng CB tối thiểu của lộ cấp tới nút = max(Kat × Ib của nút, nhu cầu của các lộ ra bên dưới) — lan nhiều cấp */
      const breakerNeedA = (n: DistributionNode): number => {
        const hit = breakerNeedMemo.get(n);
        if (hit !== undefined) return hit;
        const a = aggMap[n.id];
        let m = a ? a.designCurrentA * a.safetyFactor : 0;
        for (const c of n.children) m = Math.max(m, breakerNeedA(c));
        breakerNeedMemo.set(n, m);
        return m;
      };
      const outgoingBreakerFloorA = (n: DistributionNode): number | undefined => {
        let m = 0;
        for (const c of n.children) m = Math.max(m, breakerNeedA(c));
        return m > 0 ? m : undefined;
      };
      const governingModeById: Record<string, OperatingMode> = {};
      for (const id of Object.keys(aggByMode.NORMAL)) {
        let gov: OperatingMode = 'NORMAL';
        for (const m of OPERATING_MODES) {
          // So theo dòng (∝ S; riêng tải Ksd = 0 có dòng lộ riêng dù S cộng lên tủ = 0)
          if (aggByMode[m][id].designCurrentA > aggByMode[gov][id].designCurrentA + 1e-9) gov = m;
        }
        aggMap[id] = aggByMode[gov][id];
        governingModeById[id] = gov;
      }

      // Tủ bù chọn theo chế độ Bình thường; các chế độ khác dùng cùng dung lượng bù đã lắp
      const normalRoot = aggByMode.NORMAL[rootMsb.id];
      const { capCalc } = computeCapacitorForMsb(
        msbUnit.capacitor,
        normalRoot.activeKw,
        normalRoot.reactiveKvar,
        normalRoot.cosPhi,
        uLine,
        ik3SecondaryKa
      );
      const msbModeLoads = {} as Record<OperatingMode, ModeLoad & { qBeforeKvar: number }>;
      for (const m of OPERATING_MODES) {
        const a = aggByMode[m][rootMsb.id];
        // Khi chạy MPĐ (mất lưới) tủ bù được cắt khỏi lưới → không bù
        const qA =
          capCalc.enabled && m !== 'GRID_LOSS' ? Math.max(0, a.reactiveKvar - capCalc.installedKvar) : a.reactiveKvar;
        const sA = Math.sqrt(a.activeKw * a.activeKw + qA * qA);
        msbModeLoads[m] = {
          pKw: a.activeKw,
          qKvar: qA,
          sKva: sA,
          cosPhi: sA > 0.001 ? Math.min(0.999, a.activeKw / sA) : 1,
          qBeforeKvar: a.reactiveKvar,
        };
      }
      // Lộ tổng MBA → MSB chỉ mang tải khi có lưới: chế độ nặng hơn giữa Bình thường và Cháy
      // (khi mất lưới, MPĐ cấp qua ATS — cáp / CB MPĐ tính riêng theo chế độ Mất lưới)
      const msbGovMode: OperatingMode =
        msbModeLoads.FIRE.sKva > msbModeLoads.NORMAL.sKva + 1e-9 ? 'FIRE' : 'NORMAL';
      const msbAgg = { ...aggByMode[msbGovMode][rootMsb.id], installedKw: normalRoot.installedKw };
      const pBefore = msbModeLoads[msbGovMode].pKw;
      const qBefore = msbModeLoads[msbGovMode].qBeforeKvar;
      const qAfter = msbModeLoads[msbGovMode].qKvar;

      const sAfter = Math.sqrt(pBefore * pBefore + qAfter * qAfter);
      const cosAfterFinal = sAfter > 0 ? Math.min(0.999, pBefore / sAfter) : 1;

      const msbSf = getNodeSafetyFactor(rootMsb, settings);
      const msbAfterAgg: AggregatedLoad = {
        ...msbAgg,
        reactiveKvar: qAfter,
        apparentKva: sAfter,
        cosPhi: cosAfterFinal,
        safetyFactor: msbSf,
        designCurrentA: sAfter > 0 ? (sAfter * 1000) / (Math.sqrt(3) * uLine) : 0,
      };

      const feederCable = isSingleMsb ? tr.feederCable : rootMsb.cable;
      const feederBreaker = isSingleMsb ? tr.mainBreaker : rootMsb.breaker;

      const dropBudget = makeDropBudget(settings);
      const rootMsbUpsCalc = computeUpsForNode({
        node: rootMsb,
        agg: msbAfterAgg,
        uLine,
        uPhase,
      });

      const mainCbCapA = pickStandardBreakerIn(ratedCurrentA * 1.25);

      /** Tính toàn bộ cáp / CB của MSB với hàm trần ΔU đoạn cho trước */
      const solveMsb = (capFor: (node: DistributionNode, upstreamDropPercent: number) => number) => {
      const feederResult = evaluateSegment({
        nodeId: rootMsb.id,
        code: rootMsb.code,
        name: rootMsb.name,
        kind: 'MSB',
        parentId: null,
        level: 0,
        substationId: sub.id,
        substationCode: sub.code,
        msbId: msbUnit.id,
        msbCode: rootMsb.code,
        isSinglePhase: false,
        isLighting: false,
        agg: msbAfterAgg,
        cable: feederCable,
        breaker: feederBreaker,
        upstreamImpedance: { rOhm: rSec, xOhm: xSec },
        upstreamLoopImpedance: { rOhm: rLoopSrc, xOhm: xLoopSrc },
        upstreamDropPercent: 0,
        upstreamBreakerInA: null,
        upstreamBreakerType: null,
        upstreamBreakerCurve: null,
        // CB tổng lộ MBA → MSB (1 MSB / trạm) chọn theo dòng định mức MBA để khai thác hết công suất trạm
        minBreakerInA: Math.max(isSingleMsb ? ratedCurrentA : 0, outgoingBreakerFloorA(rootMsb) ?? 0) || undefined,
        voltageLineV: uLine,
        voltagePhaseV: uPhase,
        allowedDropPercent: settings.maxDropPowerPercent,
        segmentDropCapPercent: capFor(rootMsb, 0),
        projectBreakerBrand,
        upsCalc: rootMsbUpsCalc,
        breakerOpt,
        katIsProjectDefault: typeof rootMsb.safetyFactor !== 'number',
      });

      // CB tổng MBA → MSB: không nên vượt ≈ 1.25 × In MBA (MBA mất bảo vệ quá tải, cáp tổng / ATS phình to)
      if (isSingleMsb && feederResult.selectedBreakerInA > mainCbCapA) {
        feederResult.issues.push({
          code: 'MAIN_CB_OVERSIZED',
          severity: 'WARNING',
          message: `CB tổng ${feederResult.selectedBreakerInA}A lớn hơn nhiều dòng định mức MBA (${ratedCurrentA.toFixed(0)}A) — MBA không được bảo vệ quá tải, cáp tổng chọn quá lớn.`,
          recommendation: `Chọn CB tổng trong khoảng In MBA ÷ ${mainCbCapA}A (bật "Tự chọn CB"). Nếu đang nâng để chọn lọc với lộ MDB/DB lớn: kiểm tra Kdt đặt sai cấp, hoặc dùng ACB điện tử chọn lọc theo thời gian.`,
          action: { label: 'CB tổng → Tự chọn', kind: 'SET_BREAKER_AUTO' },
        });
        if (feederResult.status === 'PASS') feederResult.status = 'WARNING';
      }

      const msbNodesById: Record<string, CalculatedNodeResult> = {
        [rootMsb.id]: feederResult,
      };
      const msbOrderedNodes: CalculatedNodeResult[] = [feederResult];

      const traverseDown = (
        parent: DistributionNode,
        parentResult: CalculatedNodeResult,
        level: number
      ) => {
        for (const child of parent.children) {
          const childAgg = aggMap[child.id];
          const isLighting = child.category === 'LIGHTING';
          const allowedDrop = isLighting
            ? settings.maxDropLightingPercent
            : settings.maxDropPowerPercent;

          const childUpsCalc = computeUpsForNode({
            node: child,
            agg: childAgg,
            uLine,
            uPhase,
          });

          const childRes = evaluateSegment({
            nodeId: child.id,
            code: child.code,
            name: child.name,
            kind: child.kind,
            parentId: parent.id,
            level,
            substationId: sub.id,
            substationCode: sub.code,
            msbId: msbUnit.id,
            msbCode: rootMsb.code,
            isSinglePhase: isSinglePhaseSupply(child),
            isLighting,
            category: child.kind === 'LOAD' ? child.category : undefined,
            agg: childAgg,
            cable: child.cable,
            breaker: child.breaker,
            upstreamImpedance: {
              rOhm: parentResult.totalImpedance.rOhm,
              xOhm: parentResult.totalImpedance.xOhm,
            },
            upstreamLoopImpedance: {
              rOhm: parentResult.loopImpedance.rOhm,
              xOhm: parentResult.loopImpedance.xOhm,
            },
            upstreamDropPercent: parentResult.cumulativeDropPercent,
            upstreamBreakerInA: parentResult.selectedBreakerInA,
            upstreamBreakerType: parentResult.selectedBreakerType,
            upstreamBreakerCurve: parentResult.selectedBreakerCurve,
            upstreamEquipmentSeries: parentResult.equipmentSeries.split(' + ')[0],
            upstreamMaxBreakerInA: parent === rootMsb && isSingleMsb ? mainCbCapA : undefined,
            voltageLineV: uLine,
            voltagePhaseV: uPhase,
            allowedDropPercent: allowedDrop,
            segmentDropCapPercent: capFor(child, parentResult.cumulativeDropPercent),
            isLeaf: child.children.length === 0,
            skipDropCheck: isDropCheckSkipped(child, settings),
            noNeutral: !isSinglePhaseSupply(child) && !!starterOf(child),
            minBreakerInA: child.children.length > 0 ? outgoingBreakerFloorA(child) : undefined,
            projectBreakerBrand,
            upsCalc: childUpsCalc,
            breakerOpt,
            katIsProjectDefault: typeof child.safetyFactor !== 'number',
          });

          // Kdt đặt sai cấp: tủ con có S tính toán lớn hơn tủ cấp nguồn (Kdt tủ cha < 1 nhưng tủ con gánh gần hết tải)
          const parentAgg = aggMap[parent.id];
          if (
            child.kind !== 'LOAD' &&
            parentAgg &&
            childAgg.apparentKva > parentAgg.apparentKva * 1.02 + 0.5
          ) {
            const parentKdt = clampPanelKdt(parent.demandFactor);
            const childKdt = clampPanelKdt(child.demandFactor);
            const newChildKdt = Math.max(PANEL_KDT_MIN, Number((parentKdt * childKdt).toFixed(2)));
            childRes.issues.push({
              code: 'KDT_LEVEL',
              severity: 'WARNING',
              message: `Tủ ${child.code} có S tính toán (${childAgg.apparentKva.toFixed(1)} kVA) lớn hơn tủ cấp nguồn ${parent.code} (${parentAgg.apparentKva.toFixed(1)} kVA) — Kdt đang đặt sai cấp.`,
              recommendation: `Kdt ${parentKdt.toFixed(2)} ở ${parent.code} không làm giảm dòng của lộ ${child.code}, nên CB / cáp lộ này lớn hơn cả tủ tổng (dễ bị gợi ý nâng CB tổng quá mức). Chuyển Kdt xuống tủ con: ${child.code} = ${newChildKdt.toFixed(2)}, ${parent.code} = 1.00 (tổng tải giữ nguyên khi đây là lộ mang gần hết tải của tủ).`,
              action: {
                label: `Chuyển Kdt xuống ${child.code} (${newChildKdt.toFixed(2)})`,
                kind: 'MOVE_KDT_TO_CHILD',
                valueNum: newChildKdt,
                targetNodeId: parent.id,
              },
            });
            if (childRes.status === 'PASS') childRes.status = 'WARNING';
          }

          msbNodesById[child.id] = childRes;
          msbOrderedNodes.push(childRes);

          if (child.children.length > 0) {
            traverseDown(child, childRes, level + 1);
          }
        }
      };

      traverseDown(rootMsb, feederResult, 1);
      return { feederResult, msbNodesById, msbOrderedNodes };
      };

      // Lượt 1: chia đều ngân sách ΔU theo số cấp. Lượt 2: phần ΔU các lộ dưới không dùng tới được trả lại
      // cho tuyến cấp tủ phía trên (cáp nhỏ hơn, lộ dưới giữ nguyên cáp). Nhánh nào phát sinh lỗi / cảnh báo mới
      // (vd. cắt từ, chọn lọc) thì lùi dần về trần lượt 1 và tính lại; không hội tụ → dùng kết quả lượt 1.
      const fairSolution = solveMsb(dropBudget.segmentCap);
      let solution = fairSolution;
      const headroom = dropBudget.headroom(rootMsb, fairSolution.msbNodesById);
      /** Bậc lùi của từng lộ: chỉ số trong DROP_SPARE_SHARES (phần ΔU thừa được dùng; bậc cuối = 0 → trần lượt 1) */
      const backoff = new Map<string, number>();
      const lastStep = DROP_SPARE_SHARES.length - 1;
      for (let iter = 0; iter < DROP_REBALANCE_MAX_ITER; iter++) {
        const trial = solveMsb((node, up) => {
          const fair = dropBudget.segmentCap(node, up);
          const share = DROP_SPARE_SHARES[backoff.get(node.id) ?? 0];
          const used = fairSolution.msbNodesById[node.id].segmentDropPercent;
          const spare = (headroom.get(node.id) ?? 0) - up;
          // Nhánh không còn ΔU thừa → giữ trần cũ (trần mới hẹp hơn mức đang dùng sẽ bị nới ×1.5 thành cáp nhỏ quá)
          return share === 0 || spare < used ? fair : Math.max(fair, used + share * (spare - used));
        });
        const toBackOff = new Set<string>();
        for (const res of trial.msbOrderedNodes) {
          if (!hasNewProblem(fairSolution.msbNodesById[res.nodeId], res)) continue;
          for (let id: string | null = res.nodeId; id; id = trial.msbNodesById[id]?.parentId ?? null) toBackOff.add(id);
        }
        if (toBackOff.size === 0) {
          solution = trial;
          break;
        }
        for (const id of toBackOff) backoff.set(id, Math.min(lastStep, (backoff.get(id) ?? 0) + 1));
      }
      const { feederResult, msbNodesById, msbOrderedNodes } = solution;

      const genConfig: GeneratorConfig = msbUnit.generator || {
        enabled: false,
        name: 'Máy phát điện dự phòng',
        unitCount: 1,
        unitKva: 250,
        powerFactor: 0.8,
        xdPrimePercent: 15,
        operationMode: 'PRIORITY_ONLY',
        atsInterlockType: 'ATS_4P',
        syncPanelCode: 'SYNC-01',
        cableLengthM: 18,
        autoSelect: true,
      };

      // Ksd (phụ tải) / Kdt (tủ) đã áp dụng — để bảng xuất giải thích Pđặt → Ptt
      const stampK = (n: DistributionNode) => {
        const r = msbNodesById[n.id];
        if (r) {
          if (isPowerLeaf(n)) {
            r.kFactor = Number(loadKsd(n).toFixed(2));
            r.kFactorKind = 'Ksd';
            r.efficiency = Number(Math.max(0.5, Math.min(1, n.efficiency || 1)).toFixed(2));
          } else {
            r.kFactor = Number(clampPanelKdt(n.demandFactor).toFixed(2));
            r.kFactorKind = 'Kdt';
          }
        }
        n.children.forEach(stampK);
      };
      stampK(rootMsb);

      // Ghi chế độ vận hành quyết định cho từng lộ
      for (const [id, res] of Object.entries(msbNodesById)) {
        if (!aggByMode.NORMAL[id]) continue;
        res.governingMode = id === rootMsb.id ? msbGovMode : governingModeById[id];
        res.modeApparentKva = Object.fromEntries(
          OPERATING_MODES.map((m) => [m, Number(aggByMode[m][id].apparentKva.toFixed(2))])
        ) as Record<OperatingMode, number>;
        const act = activity.get(id);
        if (act) res.modeActive = act;
      }
      markGeneratorFedNodes(rootMsb, genConfig, msbNodesById);
      assignSpdToPanels(rootMsb, msbNodesById, settings, uPhase);
      markFireShuntTrip(rootMsb, msbNodesById, settings);
      markFireResistantCables(rootMsb, msbNodesById);

      const genCalc = computeGeneratorForMsb({
        genConfig,
        rootMsb,
        aggMap,
        aggByMode,
        pcccAgg,
        devReserve,
        pBefore,
        qBefore,
        uLine,
        ik3SecondaryKa,
        normalSourceCurrentA: isSingleMsb
          ? ratedCurrentA
          : Math.max(msbAfterAgg.designCurrentA, feederResult.selectedBreakerInA),
        msbIncomerBreakerInA: feederResult.selectedBreakerInA,
        projectBreakerBrand,
        voltagePhaseV: uPhase,
        substationId: sub.id,
        substationCode: sub.code,
        msbId: msbUnit.id,
        msbCode: rootMsb.code,
        fireKeepsEssential: modeOpts.fireKeepsEssential,
      });
      // Lộ ở phân đoạn ưu tiên đã bị ACB.4 cắt khi báo cháy → không gắn ST riêng (chế độ Tự động)
      if (genCalc.fireCoupler) {
        for (const id of genCalc.fireCoupler.priorityLineIds) {
          const n = rootMsb.children.find((c) => c.id === id);
          const r = msbNodesById[id];
          if (!n || !r || (n.fireShuntTripMode ?? 'AUTO') !== 'AUTO') continue;
          r.fireShuntTrip = false;
          r.fireShuntTripReason = genCalc.fireCoupler.merged
            ? 'Phân đoạn ưu tiên — ACB.3 liên lạc cắt cả phân đoạn khi báo cháy (không cần ST riêng)'
            : 'Phân đoạn ưu tiên — ACB.4 cắt cả phân đoạn khi báo cháy (không cần ST riêng)';
        }
      }

      // Cân bằng pha tại MSB
      const { L1, L2, L3 } = msbAgg.phaseCurrentsA;
      const maxPh = Math.max(L1, L2, L3);
      const minPh = Math.min(L1, L2, L3);
      const avgPh = (L1 + L2 + L3) / 3;
      const msbPhaseImbalance = avgPh > 0.1 ? ((maxPh - minPh) / avgPh) * 100 : 0;

      if (msbPhaseImbalance > 15) {
        subTrIssues.push({
          code: 'PHASE_IMBALANCE',
          severity: 'WARNING',
          message: `Lệch pha tại thanh cái ${rootMsb.code} là ${msbPhaseImbalance.toFixed(1)}% (> 15%). Nên phân bổ lại tải 1 pha.`,
          recommendation: `Kiểm tra các lộ tải 1 pha (L1=${L1.toFixed(1)}A, L2=${L2.toFixed(1)}A, L3=${L3.toFixed(1)}A) dưới ${rootMsb.code} và chuyển bớt tải từ pha cao sang pha thấp để độ lệch pha ≤ 15%.`,
          action: {
            label: `Cân bằng pha ${rootMsb.code}`,
            kind: 'AUTO_BALANCE_PHASES',
            targetNodeId: rootMsb.id,
          },
        });
      }

      // Tính chọn & kiểm tra Thanh cái tổng MSB (Busbar — IEC 61439-1)
      const busbarCfg = rootMsb.busbar || {
        autoSelect: true,
        manualRatedA: 1600,
        material: 'Cu' as const,
        poles: '3P+N+PE' as const,
      };
      const busbarLoadA = Number(feederResult.designCurrentA.toFixed(1));
      const requiredBusbarTargetA = Math.max(
        feederResult.selectedBreakerInA,
        busbarLoadA,
        genCalc.enabled ? genCalc.atsRatingA : 0
      );
      const chosenBusSpec = busbarCfg.autoSelect
        ? BUSBAR_CATALOG.find(
            (b) => b.ratedA >= requiredBusbarTargetA && b.icwKa >= feederResult.ik3MaxKa
          ) ||
          BUSBAR_CATALOG.find((b) => b.ratedA >= requiredBusbarTargetA) ||
          BUSBAR_CATALOG[BUSBAR_CATALOG.length - 1]
        : BUSBAR_CATALOG.find((b) => b.ratedA === busbarCfg.manualRatedA) ||
          BUSBAR_CATALOG.find((b) => b.ratedA >= busbarCfg.manualRatedA) ||
          BUSBAR_CATALOG[BUSBAR_CATALOG.length - 1];

      const busbarMaterial = busbarCfg.material || 'Cu';
      const busbarPoles = busbarCfg.poles || '3P+N+PE';
      const busbarBarSizeMm =
        busbarMaterial === 'Cu' ? chosenBusSpec.cuBarMm : chosenBusSpec.alBarMm;
      const busbarLoadingPercent =
        chosenBusSpec.ratedA > 0
          ? Number(((busbarLoadA / chosenBusSpec.ratedA) * 100).toFixed(1))
          : 0;
      const busbarIssues: CheckIssue[] = [];

      if (busbarLoadA > chosenBusSpec.ratedA) {
        const recBus =
          BUSBAR_CATALOG.find((b) => b.ratedA >= busbarLoadA) ||
          BUSBAR_CATALOG[BUSBAR_CATALOG.length - 1];
        busbarIssues.push({
          code: 'BUSBAR_OVERLOAD',
          severity: 'FAIL',
          message: `Dòng tải thanh cái ${rootMsb.code} (${busbarLoadA}A) vượt quá dòng định mức Busbar (${chosenBusSpec.ratedA}A).`,
          recommendation: `Nâng thanh cái Busbar lên tối thiểu ${recBus.ratedA}A (${busbarMaterial === 'Cu' ? recBus.cuBarMm : recBus.alBarMm}) hoặc bật "Tự chọn Busbar".`,
          action: { label: `Đặt Busbar ${recBus.ratedA}A`, kind: 'SET_BUSBAR_RATED', valueNum: recBus.ratedA },
          secondaryAction: !busbarCfg.autoSelect
            ? { label: 'Bật Tự chọn Busbar', kind: 'SET_BUSBAR_AUTO' }
            : undefined,
        });
      } else if (chosenBusSpec.ratedA < feederResult.selectedBreakerInA) {
        const recBus =
          BUSBAR_CATALOG.find((b) => b.ratedA >= feederResult.selectedBreakerInA) ||
          BUSBAR_CATALOG[BUSBAR_CATALOG.length - 1];
        busbarIssues.push({
          code: 'BUSBAR_UNDER_CB',
          severity: 'WARNING',
          message: `Dòng định mức Busbar (${chosenBusSpec.ratedA}A) nhỏ hơn In CB tổng (${feederResult.selectedBreakerInA}A).`,
          recommendation: `Nâng cấp Busbar lên ≥ ${recBus.ratedA}A (${busbarMaterial === 'Cu' ? recBus.cuBarMm : recBus.alBarMm}) để đồng bộ với CB tổng ${feederResult.selectedBreakerInA}A.`,
          action: { label: `Nâng Busbar → ${recBus.ratedA}A`, kind: 'SET_BUSBAR_RATED', valueNum: recBus.ratedA },
          secondaryAction: !busbarCfg.autoSelect
            ? { label: 'Bật Tự chọn Busbar', kind: 'SET_BUSBAR_AUTO' }
            : undefined,
        });
      }
      if (feederResult.ik3MaxKa > chosenBusSpec.icwKa) {
        const recBusIcw =
          BUSBAR_CATALOG.find((b) => b.icwKa >= feederResult.ik3MaxKa) ||
          BUSBAR_CATALOG[BUSBAR_CATALOG.length - 1];
        busbarIssues.push({
          code: 'BUSBAR_ICW',
          severity: 'FAIL',
          message: `Khả năng chịu ngắn mạch thanh cái Icw (${chosenBusSpec.icwKa}kA) nhỏ hơn Ik3 tại ${rootMsb.code} (${feederResult.ik3MaxKa.toFixed(2)}kA).`,
          recommendation: `Nâng thanh cái lên cấp ${recBusIcw.ratedA}A (Icw=${recBusIcw.icwKa}kA ≥ ${feederResult.ik3MaxKa.toFixed(2)}kA) hoặc tăng cường kẹp giữ thanh cái.`,
          action: { label: `Đặt Busbar ${recBusIcw.ratedA}A`, kind: 'SET_BUSBAR_RATED', valueNum: recBusIcw.ratedA },
          secondaryAction: !busbarCfg.autoSelect
            ? { label: 'Bật Tự chọn Busbar', kind: 'SET_BUSBAR_AUTO' }
            : undefined,
        });
      } else if (busbarLoadingPercent > 90) {
        const nextBus =
          BUSBAR_CATALOG.find((b) => b.ratedA > chosenBusSpec.ratedA) ||
          chosenBusSpec;
        busbarIssues.push({
          code: 'BUSBAR_HIGH_LOAD',
          severity: 'INFO',
          message: `Thanh cái ${rootMsb.code} mang tải cao (${busbarLoadingPercent}%), nên chọn cấp Busbar lớn hơn để dự phòng.`,
          recommendation: `Nâng lên cấp ${nextBus.ratedA}A (${busbarMaterial === 'Cu' ? nextBus.cuBarMm : nextBus.alBarMm}) để giữ độ tăng nhiệt thanh cái an toàn và dự phòng mở rộng.`,
          action:
            nextBus.ratedA > chosenBusSpec.ratedA
              ? { label: `Nâng Busbar → ${nextBus.ratedA}A`, kind: 'SET_BUSBAR_RATED', valueNum: nextBus.ratedA }
              : undefined,
          secondaryAction: !busbarCfg.autoSelect
            ? { label: 'Bật Tự chọn Busbar', kind: 'SET_BUSBAR_AUTO' }
            : undefined,
        });
      }

      const busbarCalc: BusbarCalculation = {
        material: busbarMaterial,
        poles: busbarPoles,
        loadCurrentA: busbarLoadA,
        ratedCurrentA: chosenBusSpec.ratedA,
        loadingPercent: busbarLoadingPercent,
        barSizeMm: busbarBarSizeMm,
        icwKa: chosenBusSpec.icwKa,
        label: `Busbar ${busbarMaterial} ${chosenBusSpec.ratedA}A (${busbarBarSizeMm} · ${busbarPoles})`,
        status: worstStatus(busbarIssues.map((i) => i.severity)),
        issues: busbarIssues,
      };

      const msbStatus = worstStatus([
        ...msbOrderedNodes.map((n) => n.status),
        busbarCalc.status,
        ...(genCalc.enabled ? [genCalc.status] : []),
      ]);

      const msbCalc: MsbCalculationResult = {
        msbId: msbUnit.id,
        msbCode: rootMsb.code,
        msbName: rootMsb.name,
        substationId: sub.id,
        substationCode: sub.code,
        feederResult,
        busbar: busbarCalc,
        capacitor: capCalc,
        generator: genCalc,
        nodesById: msbNodesById,
        orderedNodes: msbOrderedNodes,
        modeLoads: Object.fromEntries(
          OPERATING_MODES.map((m) => {
            const x = msbModeLoads[m];
            return [m, { pKw: Number(x.pKw.toFixed(2)), qKvar: Number(x.qKvar.toFixed(2)), sKva: Number(x.sKva.toFixed(2)), cosPhi: Number(x.cosPhi.toFixed(3)) }];
          })
        ) as Record<OperatingMode, ModeLoad>,
        governingMode: msbGovMode,
        phaseImbalancePercent: Number(msbPhaseImbalance.toFixed(1)),
        status: msbStatus,
      };

      subMsbResults.push(msbCalc);
      msbsById[msbUnit.id] = msbCalc;
      Object.assign(allNodesById, msbNodesById);
      allOrderedNodes.push(...msbOrderedNodes);

      subInstalledKw += msbAgg.installedKw;
      for (const m of OPERATING_MODES) {
        subModes[m].p += msbModeLoads[m].pKw;
        subModes[m].qB += msbModeLoads[m].qBeforeKvar;
        subModes[m].qA += msbModeLoads[m].qKvar;
      }
      subPccc.p += pcccAgg[rootMsb.id]?.activeKw ?? 0;
      subPccc.q += pcccAgg[rootMsb.id]?.reactiveKvar ?? 0;

      totalCapacitorKvar += capCalc.enabled ? capCalc.installedKvar : 0;
      if (genCalc.enabled) {
        totalGenCount += genCalc.unitCount;
        totalGenKva += genCalc.totalGenKva;
      }
      for (const nRes of msbOrderedNodes) {
        if (nRes.ups?.enabled) {
          upsPanelCount++;
          totalUpsKva += nRes.ups.installedTotalKva;
        }
      }
    }

    // MBA chọn theo chế độ nặng hơn giữa BÌNH THƯỜNG và CHÁY (khi cháy mà còn lưới, MBA cấp cho tải PCCC);
    // chế độ MẤT LƯỚI do MPĐ cấp.
    const sOf = (x: { p: number; qA: number }) => Math.hypot(x.p, x.qA);
    const trGoverningMode: OperatingMode = sOf(subModes.FIRE) > sOf(subModes.NORMAL) + 1e-9 ? 'FIRE' : 'NORMAL';
    subBeforeKw = subModes[trGoverningMode].p;
    subBeforeKvar = subModes[trGoverningMode].qB;
    subAfterKvar = subModes[trGoverningMode].qA;
    const trModeLoads = Object.fromEntries(
      OPERATING_MODES.map((m) => {
        const x = subModes[m];
        const s = sOf(x);
        return [m, { pKw: Number(x.p.toFixed(2)), qKvar: Number(x.qA.toFixed(2)), sKva: Number(s.toFixed(2)), cosPhi: s > 0.001 ? Math.min(0.999, x.p / s) : 1 }];
      })
    ) as Record<OperatingMode, ModeLoad>;

    // Tổng hợp tải cho Trạm biến áp (cộng vector tất cả các tủ MSB thuộc trạm)
    const subBeforeKva = Math.sqrt(subBeforeKw * subBeforeKw + subBeforeKvar * subBeforeKvar);
    const subCosBefore =
      subBeforeKva > 0.001 ? Math.min(0.999, subBeforeKw / subBeforeKva) : 0.9;
    const subAfterKva = Math.sqrt(subBeforeKw * subBeforeKw + subAfterKvar * subAfterKvar);
    const subCosAfter =
      subAfterKva > 0.001 ? Math.min(0.999, subBeforeKw / subAfterKva) : 1;

    const loadingPercentBefore = (subBeforeKva / tr.kva) * 100;
    const loadingPercentAfter = (subAfterKva / tr.kva) * 100;

    const loadRatio = loadingPercentAfter / 100;
    const totalLossesKw = (tr.p0Watts + tr.pkWatts * loadRatio * loadRatio) / 1000;
    const efficiencyPercent =
      subBeforeKw > 0 ? (subBeforeKw / (subBeforeKw + totalLossesKw)) * 100 : 100;

    // S thiết kế = tải thực × (1 + dự phòng phát triển); tải PCCC (chế độ Cháy) không nhân dự phòng
    const kRes = 1 + devReserve;
    const designNormalKva = sOf(subModes.NORMAL) * kRes;
    const fpP = Math.min(subModes.FIRE.p, subPccc.p);
    const fpQ = Math.min(subModes.FIRE.qA, subPccc.q);
    const designFireKva = Math.hypot((subModes.FIRE.p - fpP) * kRes + fpP, (subModes.FIRE.qA - fpQ) * kRes + fpQ);
    const designTrKva = Math.max(designNormalKva, designFireKva);
    const trCatalog = TRANSFORMER_CATALOG[tr.type];
    // Có dự phòng phát triển: MBA ≥ S thiết kế (bảng V5). Không có: tải ≤ 85%.
    const recTrSpec =
      (devReserve > 0
        ? trCatalog.find((c) => c.kva >= designTrKva - 1e-6)
        : trCatalog.find((c) => (subAfterKva / c.kva) * 100 <= 85)) ||
      trCatalog[trCatalog.length - 1];

    const hasDisabledCap = msbList.some((m) => !m.capacitor.enabled);

    if (loadingPercentAfter > 100) {
      subTrIssues.push({
        code: 'TR_OVERLOAD',
        severity: 'FAIL',
        message: `${sub.code}: Máy biến áp quá tải (${loadingPercentAfter.toFixed(1)}% > 100%). Cần nâng công suất MBA.`,
        recommendation: `Nâng công suất MBA từ ${tr.kva}kVA lên ≥ ${recTrSpec.kva}kVA (hoặc bật Tủ bù giảm S_kVA / chia bớt tủ MSB sang trạm khác).`,
        action:
          recTrSpec.kva > tr.kva
            ? { label: `Nâng MBA → ${recTrSpec.kva}kVA`, kind: 'SET_TRANSFORMER_KVA', valueNum: recTrSpec.kva }
            : hasDisabledCap
              ? { label: 'Bật Tủ bù giảm kVA', kind: 'ENABLE_CAPACITOR' }
              : undefined,
        secondaryAction:
          recTrSpec.kva > tr.kva && hasDisabledCap
            ? { label: 'Bật Tủ bù giảm kVA', kind: 'ENABLE_CAPACITOR' }
            : undefined,
      });
    } else if (loadingPercentAfter > 85) {
      subTrIssues.push({
        code: 'TR_HIGH_LOAD',
        severity: 'INFO',
        message: `${sub.code}: MBA mang tải cao (${loadingPercentAfter.toFixed(1)}%), ít dự phòng mở rộng (> 85%).`,
        recommendation: `Khuyến nghị giữ tải MBA ở mức 65–80% để tối ưu tổn thất và dự phòng; cân nhắc nâng lên ${recTrSpec.kva}kVA hoặc bù thêm công suất phản kháng.`,
        action:
          recTrSpec.kva > tr.kva
            ? { label: `Nâng MBA → ${recTrSpec.kva}kVA`, kind: 'SET_TRANSFORMER_KVA', valueNum: recTrSpec.kva }
            : hasDisabledCap
              ? { label: 'Bật Tủ bù giảm kVA', kind: 'ENABLE_CAPACITOR' }
              : undefined,
        secondaryAction:
          recTrSpec.kva > tr.kva && hasDisabledCap
            ? { label: 'Bật Tủ bù giảm kVA', kind: 'ENABLE_CAPACITOR' }
            : undefined,
      });
    } else if (devReserve > 0 && designTrKva > tr.kva + 1e-6) {
      subTrIssues.push({
        code: 'TR_HIGH_LOAD',
        severity: 'WARNING',
        message: `${sub.code}: MBA ${tr.kva}kVA chưa đủ dự phòng phát triển ${Math.round(devReserve * 100)}% (S thiết kế ${designTrKva.toFixed(1)} kVA).`,
        recommendation: `Nâng MBA lên ${recTrSpec.kva}kVA hoặc giảm % dự phòng phát triển trong cài đặt dự án.`,
        action:
          recTrSpec.kva > tr.kva
            ? { label: `Nâng MBA → ${recTrSpec.kva}kVA`, kind: 'SET_TRANSFORMER_KVA', valueNum: recTrSpec.kva }
            : undefined,
      });
    } else if (subAfterKva > 0 && loadingPercentAfter < 50 && recTrSpec.kva < tr.kva) {
      // Tối ưu kinh tế: MBA dư công suất → vốn đầu tư & tổn thất không tải P0 lớn không cần thiết
      const recLoading = (subAfterKva / recTrSpec.kva) * 100;
      subTrIssues.push({
        code: 'TR_OVERSIZED',
        severity: 'INFO',
        message: `${sub.code}: MBA ${tr.kva}kVA chỉ mang tải ${loadingPercentAfter.toFixed(1)}% — chọn dư công suất.`,
        recommendation: `Cỡ kinh tế: ${recTrSpec.kva}kVA (tải ${recLoading.toFixed(1)}% ≤ 85%), giảm vốn đầu tư và tổn thất không tải P0 (${(tr.p0Watts / 1000).toFixed(2)}kW → ${(recTrSpec.p0Watts / 1000).toFixed(2)}kW). Giữ cỡ hiện tại nếu có kế hoạch mở rộng phụ tải.`,
        action: { label: `Giảm MBA → ${recTrSpec.kva}kVA`, kind: 'SET_TRANSFORMER_KVA', valueNum: recTrSpec.kva },
      });
    }
    if (subCosAfter < 0.9 && subBeforeKw > 0) {
      subTrIssues.push({
        code: 'COS_PHI_LOW',
        severity: 'WARNING',
        message: `${sub.code}: Hệ số cos φ (${subCosAfter.toFixed(2)}) < 0.90, có nguy cơ bị phạt công suất phản kháng EVN.`,
        recommendation: `Kích hoạt Tủ bù tự động PFC tại tủ MSB thuộc ${sub.code} (đặt mục tiêu cos φ = 0.95) để giảm tiền phạt phản kháng và giảm dòng tổng qua MBA.`,
        action: { label: 'Bật Tủ bù cos φ 0.95', kind: 'ENABLE_CAPACITOR' },
      });
    }

    const trStatus = worstStatus([
      ...subTrIssues.map((i) => i.severity),
      ...subMsbResults.map((m) => m.feederResult.status),
    ]);

    const primaryFeeder = subMsbResults[0].feederResult;

    const transformerCalc: TransformerCalculation = {
      ratedCurrentA: Number(ratedCurrentA.toFixed(1)),
      rTransformerOhm: Number(rTr.toFixed(5)),
      xTransformerOhm: Number(xTr.toFixed(5)),
      zTransformerOhm: Number(zTr.toFixed(5)),
      rGridOhm: Number(rGrid.toFixed(5)),
      xGridOhm: Number(xGrid.toFixed(5)),
      ik3SecondaryKa: Number(ik3SecondaryKa.toFixed(2)),
      ipkSecondaryKa: Number(ipkSecondaryKa.toFixed(2)),
      loadBeforeKva: Number(subBeforeKva.toFixed(2)),
      loadBeforeKw: Number(subBeforeKw.toFixed(2)),
      loadBeforeKvar: Number(subBeforeKvar.toFixed(2)),
      cosPhiBefore: Number(subCosBefore.toFixed(3)),
      loadingPercentBefore: Number(loadingPercentBefore.toFixed(1)),
      loadAfterKva: Number(subAfterKva.toFixed(2)),
      loadAfterKw: Number(subBeforeKw.toFixed(2)),
      loadAfterKvar: Number(subAfterKvar.toFixed(2)),
      cosPhiAfter: Number(subCosAfter.toFixed(3)),
      loadingPercentAfter: Number(loadingPercentAfter.toFixed(1)),
      totalLossesKw: Number(totalLossesKw.toFixed(2)),
      efficiencyPercent: Number(efficiencyPercent.toFixed(2)),
      modeLoads: trModeLoads,
      governingMode: trGoverningMode,
      designKva: Number(designTrKva.toFixed(2)),
      devReservePercent: Math.round(devReserve * 100),
      fireKeepsEssential: modeOpts.fireKeepsEssential,
      feederResult: primaryFeeder,
      status: trStatus,
      issues: subTrIssues,
    };

    const subStatus = worstStatus([
      trStatus,
      ...subMsbResults.map((m) => m.status),
    ]);

    substationResults.push({
      substationId: sub.id,
      substationCode: sub.code,
      substationName: sub.name,
      transformer: transformerCalc,
      msbs: subMsbResults,
      status: subStatus,
    });

    totalTransformerKva += tr.kva;
    totalInstalledKw += subInstalledKw;
    totalLoadBeforeKw += subBeforeKw;
    totalLoadBeforeKvar += subBeforeKvar;
    totalLoadAfterKvar += subAfterKvar;
  }

  let totalPassCount = 0;
  let totalWarningCount = 0;
  let totalFailCount = 0;

  for (const n of allOrderedNodes) {
    if (n.status === 'PASS') totalPassCount++;
    else if (n.status === 'WARNING') totalWarningCount++;
    else totalFailCount++;
  }

  const overallStatus = worstStatus(substationResults.map((s) => s.status));

  const totalLoadBeforeKva = Math.sqrt(
    totalLoadBeforeKw * totalLoadBeforeKw + totalLoadBeforeKvar * totalLoadBeforeKvar
  );
  const totalLoadAfterKva = Math.sqrt(
    totalLoadBeforeKw * totalLoadBeforeKw + totalLoadAfterKvar * totalLoadAfterKvar
  );

  const totals: SystemTotalsSummary = {
    substationCount: substationResults.length,
    msbCount: totalMsbCount,
    totalTransformerKva,
    totalInstalledKw: Number(totalInstalledKw.toFixed(2)),
    totalLoadBeforeKw: Number(totalLoadBeforeKw.toFixed(2)),
    totalLoadBeforeKva: Number(totalLoadBeforeKva.toFixed(2)),
    totalLoadAfterKva: Number(totalLoadAfterKva.toFixed(2)),
    totalCapacitorKvar,
    totalGenCount,
    totalGenKva,
    upsPanelCount,
    totalUpsKva,
  };

  const primarySub = substationResults[0];
  const primaryMsb = primarySub.msbs[0];

  return {
    transformer: primarySub.transformer,
    capacitor: primaryMsb.capacitor,
    generator: primaryMsb.generator,
    substations: substationResults,
    msbsById,
    totals,
    nodesById: allNodesById,
    orderedNodes: allOrderedNodes,
    phaseImbalancePercent: primaryMsb.phaseImbalancePercent,
    overallStatus,
    totalPassCount,
    totalWarningCount,
    totalFailCount,
  };
}

/** Nguồn cấp 1 pha: pha khai báo 1P, hoặc tủ có UPS 1 pha vào / 1 pha ra */
export function isSinglePhaseSupply(node: DistributionNode): boolean {
  return node.phase !== '3P' || (node.kind !== 'LOAD' && !!node.ups?.enabled && node.ups.phaseMode === '1P_1P');
}

/** Thành viên tủ SYNC dùng chung (chuyển cấu hình cũ 2 MSB ưu tiên / không ưu tiên sang danh sách) */
export function sharedSyncMembers(ss: SharedSyncConfig | undefined | null): SharedSyncMember[] {
  if (!ss) return [];
  if (ss.members && ss.members.length) return ss.members;
  const out: SharedSyncMember[] = [];
  if (ss.priorityMsbId)
    out.push({ msbId: ss.priorityMsbId, cableLengthM: ss.priorityCableLengthM ?? 30, conductor: ss.priorityConductor });
  if (ss.nonPriorityMsbId && ss.nonPriorityMsbId !== ss.priorityMsbId)
    out.push({ msbId: ss.nonPriorityMsbId, cableLengthM: ss.nonPriorityCableLengthM ?? 60, conductor: ss.nonPriorityConductor });
  return out;
}

/** Tủ SYNC dùng chung hợp lệ: bật, ≥ 2 MSB khác nhau và đều tồn tại (trả về cấu hình đã chuẩn hóa members) */
export function resolveSharedSync(project: Project): (SharedSyncConfig & { members: SharedSyncMember[] }) | null {
  const ss = project.sharedSync;
  if (!ss?.enabled) return null;
  const ids = new Set(getNormalizedSubstations(project).flatMap((s) => s.msbs.map((m) => m.id)));
  const seen = new Set<string>();
  const members = sharedSyncMembers(ss).filter((m) => ids.has(m.msbId) && !seen.has(m.msbId) && seen.add(m.msbId));
  return members.length >= 2 ? { ...ss, members } : null;
}

/** Thay cấu hình MPĐ của các MSB thành viên tủ SYNC dùng chung */
function withMemberGenerators(
  project: Project,
  members: SharedSyncMember[],
  map: (member: SharedSyncMember, index: number, g: GeneratorConfig, leadGen: GeneratorConfig) => GeneratorConfig
): Project {
  const subs = getNormalizedSubstations(project);
  const all = subs.flatMap((s) => s.msbs);
  const leadGen = all.find((m) => m.id === members[0].msbId)!.generator;
  const idx = new Map(members.map((m, i) => [m.msbId, i]));
  return {
    ...project,
    substations: subs.map((s) => ({
      ...s,
      msbs: s.msbs.map((m) => {
        const i = idx.get(m.id);
        return i === undefined ? m : { ...m, generator: map(members[i], i, m.generator, leadGen) };
      }),
    })),
  };
}

/**
 * Tính toàn hệ thống. Có tủ SYNC dùng chung ≥ 2 MSB → tính 2 lượt:
 *  1) lấy tải thiết kế của từng MSB: chỉ tải ưu tiên + tải luôn chạy (mất lưới) và tải PCCC (cháy) —
 *     tải không ưu tiên KHÔNG cấp từ MPĐ nên không tính và không dự phòng công suất cho chúng;
 *  2) chọn tổ máy theo kịch bản nặng hơn của TỔNG các MSB (mất lưới / cháy), rồi tính lại từng MSB với đúng các tổ máy
 *     đó; CB + cáp / busway lộ SYNC → MSB và ATS theo tải ưu tiên / PCCC của riêng MSB đó.
 */
export function calculateSystem(project: Project): SystemCalculationResult {
  const ss = resolveSharedSync(project);
  if (!ss) return calculateSystemCore(project);
  const uLine = project.settings.voltageLineV;
  const members = ss.members;

  // Lượt 1: mọi MSB thành viên chỉ tính tải ưu tiên + PCCC
  const pass1 = calculateSystemCore(
    withMemberGenerators(project, members, (_m, _i, g) => ({
      ...g,
      enabled: false,
      operationMode: 'PRIORITY_ONLY',
    }))
  );
  const zero: ModeLoad = { pKw: 0, qKvar: 0, sKva: 0, cosPhi: 1 };
  const add = (a: ModeLoad, b: ModeLoad): ModeLoad => {
    const p = a.pKw + b.pKw, q = a.qKvar + b.qKvar, sk = Math.sqrt(p * p + q * q);
    return { pKw: p, qKvar: q, sKva: sk, cosPhi: sk > 0.001 ? Math.min(0.999, p / sk) : 1 };
  };
  const per = members.map((m) => {
    const r = pass1.msbsById[m.msbId];
    return {
      member: m,
      code: r.msbCode,
      d: r.generator.designCaseLoads ?? { GRID_LOSS: zero, FIRE: zero },
      a: r.generator.caseLoads ?? { GRID_LOSS: zero, FIRE: zero },
    };
  });
  const sum = (pick: (x: (typeof per)[number]) => ModeLoad) => per.map(pick).reduce(add, zero);

  const leadMsb = getNormalizedSubstations(project).flatMap((s) => s.msbs).find((m) => m.id === members[0].msbId)!;
  const genPf = Math.max(0.7, Math.min(0.95, leadMsb.generator.powerFactor || 0.8));
  const unitCount = Math.max(1, Math.min(6, Math.round(ss.unitCount || 2)));
  const unitFor = (l: ModeLoad) => {
    const target = Math.max(l.sKva / 0.8, l.pKw / (0.8 * genPf)) / unitCount;
    return GENERATOR_RATINGS_KVA.find((k) => k >= target) || GENERATOR_RATINGS_KVA[GENERATOR_RATINGS_KVA.length - 1];
  };
  const scen = (key: SharedSyncScenario['key'], label: string): SharedSyncScenario & { load: ModeLoad } => {
    const load = sum((x) => x.d[key]);
    return {
      key, label, load,
      perMsb: per.map((x) => ({ msbId: x.member.msbId, msbCode: x.code, kva: Number(x.d[key].sKva.toFixed(1)) })),
      totalKw: Number(load.pKw.toFixed(1)), totalKva: Number(load.sKva.toFixed(1)), unitKvaNeeded: unitFor(load),
      unitCountAtMax: (() => {
        const maxKva = GENERATOR_RATINGS_KVA[GENERATOR_RATINGS_KVA.length - 1];
        const need = Math.max(load.sKva / 0.8, load.pKw / (0.8 * genPf));
        return need > maxKva * unitCount ? Math.ceil(need / maxKva) : undefined;
      })(),
    };
  };
  const scenarios = [
    scen('GRID_LOSS', 'Mất lưới — tải ưu tiên + luôn chạy'),
    scen('FIRE', 'Mất lưới khi cháy — tải PCCC'),
  ];
  const gov = scenarios.reduce((a, b) => (b.load.sKva > a.load.sKva ? b : a));
  const recommendedUnitKva = unitFor(gov.load);
  const unitKva = ss.autoSelect ? recommendedUnitKva : Math.max(30, ss.unitKva || recommendedUnitKva);
  const totalGenKva = unitKva * unitCount;
  const totalGenA = (totalGenKva * 1000) / (Math.sqrt(3) * uLine);
  const amps = (l: ModeLoad) => (l.sKva * 1000) / (Math.sqrt(3) * uLine);

  // Dòng lớn nhất qua từng lộ ra SYNC = max(tải ưu tiên khi mất lưới, tải PCCC khi cháy) của riêng MSB đó
  const outA = per.map((x) => Math.min(totalGenA, Math.max(amps(x.d.GRID_LOSS), amps(x.d.FIRE))));
  // MSB không có tải ưu tiên / PCCC: không cấp từ MPĐ → không chọn CB / cáp / ATS cho lộ đó (chỉ cảnh báo)
  const activeIdx = outA.map((a, i) => (a > 0.5 ? i : -1)).filter((i) => i >= 0);
  const active = new Set(activeIdx.length ? activeIdx : [0]);
  const leadIdx = Math.min(...active);

  // Lượt 2: các MSB dùng đúng các tổ máy của tủ SYNC
  const pass2 = calculateSystemCore(
    withMemberGenerators(project, members, (m, i, g, lg) => !active.has(i) ? { ...g, enabled: false } : ({
      ...g,
      // Thông số tổ máy (cosφ, X''d, kích từ, bộ cắt, cáp tổ máy) lấy theo MSB đầu tiên
      ...(i > 0
        ? {
            powerFactor: lg.powerFactor,
            xdPrimePercent: lg.xdPrimePercent,
            excitation: lg.excitation,
            breakerTripUnit: lg.breakerTripUnit,
            lsiIsdMultiple: lg.lsiIsdMultiple,
            cableLengthM: lg.cableLengthM,
            cable: lg.cable,
          }
        : {}),
      enabled: true,
      unitCount,
      unitKva,
      autoSelect: false,
      operationMode: 'PRIORITY_ONLY',
      syncPanelCode: ss.code || 'SYNC-01',
      sharedSyncCode: ss.code || 'SYNC-01',
      syncOutputCurrentA: Math.max(1, outA[i]),
      syncOutputCableLengthM: m.cableLengthM,
      unitConductor: ss.unitConductor ?? 'CABLE',
      syncConductor: m.conductor ?? 'CABLE',
    }))
  );
  // Cáp / CB tổ máy là chung (thuộc tủ SYNC) → chỉ báo 1 lần ở MSB đầu tiên được cấp, bỏ bản trùng ở các MSB khác
  members.filter((_m, i) => active.has(i) && i !== leadIdx).forEach((m) => {
    const r = pass2.msbsById[m.msbId];
    const kept = r.generator.issues.filter((i) => !i.message.startsWith('Cáp MPĐ:'));
    if (kept.length !== r.generator.issues.length) {
      pass2.msbsById[m.msbId] = {
        ...r,
        generator: { ...r.generator, issues: kept, status: worstStatus(kept.map((i) => i.severity)) },
      };
    }
  });
  const res = members.map((m) => pass2.msbsById[m.msbId]);
  const isSyncHw = (i: CheckIssue) => i.message.startsWith('Cáp MPĐ:') || i.message.startsWith('Cáp tủ hòa');
  const memberIssues: CheckIssue[] = res.filter((_r, i) => active.has(i)).flatMap((r) =>
    r.generator.issues.filter(isSyncHw).map((i) => ({ ...i, message: `${r.msbCode} — ${i.message}` }))
  );

  const govActual = sum((x) => x.a[gov.key]);
  const loadingPercent = totalGenKva > 0 ? (govActual.sKva / totalGenKva) * 100 : 0;
  const totalGenKw = totalGenKva * genPf;

  const issues: CheckIssue[] = [];
  per.forEach((x) => {
    if (x.d.GRID_LOSS.sKva <= 0.1 && x.d.FIRE.sKva <= 0.1) {
      issues.push({
        code: 'GEN_NO_PRIORITY',
        severity: 'WARNING',
        message: `Tủ ${ss.code}: ${x.code} không có tải ưu tiên / PCCC nào — MPĐ không cấp cho ${x.code}, không chọn lộ SYNC → ${x.code}.`,
        recommendation: `Đánh dấu "Tải ưu tiên (MPĐ)" cho các lộ của ${x.code} cần cấp từ MPĐ, hoặc bỏ ${x.code} khỏi tủ SYNC dùng chung.`,
      });
    }
  });
  if (gov.load.sKva <= 0.1) {
    // đã báo từng MSB ở trên
  } else if (loadingPercent > 100 || gov.load.pKw > totalGenKw) {
    issues.push({
      code: 'GEN_OVERLOAD',
      severity: 'FAIL',
      message: `Tủ ${ss.code}: ${unitCount} × ${unitKva} kVA nhỏ hơn tải kịch bản "${gov.label}" (${gov.totalKva} kVA / ${gov.totalKw} kW).`,
      recommendation: (() => {
        const maxKva = GENERATOR_RATINGS_KVA[GENERATOR_RATINGS_KVA.length - 1];
        const needTotal = Math.max(gov.load.sKva / 0.8, gov.load.pKw / (0.8 * genPf));
        const nNeed = Math.ceil(needTotal / maxKva);
        return recommendedUnitKva * unitCount * 0.8 >= gov.load.sKva && recommendedUnitKva > unitKva
          ? `Chọn tổ máy ≥ ${recommendedUnitKva} kVA/tổ hoặc bật Tự chọn.`
          : `Cỡ lớn nhất ${maxKva} kVA/tổ vẫn không đủ với ${unitCount} tổ: tăng lên ≥ ${nNeed} tổ (mang tải ≤ 80%), hoặc rà lại các lộ đánh dấu ưu tiên.`;
      })(),
    });
  } else if (loadingPercent > 85) {
    issues.push({
      code: 'GEN_HIGH_LOAD',
      severity: 'INFO',
      message: `Tủ ${ss.code}: MPĐ mang tải ${loadingPercent.toFixed(1)}% ở kịch bản "${gov.label}".`,
      recommendation: 'Nên giữ ≤ 80% khi chạy liên tục, có dự phòng khởi động động cơ / bơm PCCC.',
    });
  } else if (!ss.autoSelect && loadingPercent < 50 && recommendedUnitKva < unitKva) {
    issues.push({
      code: 'GEN_OVERSIZED',
      severity: 'INFO',
      message: `Tủ ${ss.code}: MPĐ ${unitKva} kVA/tổ chỉ mang tải ${loadingPercent.toFixed(1)}%.`,
      recommendation: `Cỡ kinh tế ${recommendedUnitKva} kVA/tổ.`,
    });
  }
  const outputs: SharedSyncOutput[] = per.map((x, i) => {
    const r = res[i];
    if (!active.has(i)) {
      return {
        msbId: r.msbId, msbCode: r.msbCode, maxCurrentA: 0, energizedIn: ['Không cấp'],
        breakerLabel: '—', cableLabel: '—', cableLengthM: x.member.cableLengthM, atsLabel: '—',
      };
    }
    const en = [
      ...(x.d.GRID_LOSS.sKva > 0.1 ? ['Mất lưới'] : []),
      ...(x.d.FIRE.sKva > 0.1 ? ['Cháy'] : []),
    ];
    return {
      msbId: r.msbId,
      msbCode: r.msbCode,
      maxCurrentA: Number(outA[i].toFixed(1)),
      energizedIn: en.length ? en : ['Không cấp'],
      breakerLabel: r.generator.syncBreakerLabel,
      cableLabel: r.generator.syncCableLabel,
      cableLengthM: r.generator.syncCableLengthM || x.member.cableLengthM,
      atsLabel: r.generator.atsLabel,
    };
  });
  const ownStatus = worstStatus(issues.map((i) => i.severity));
  const status = worstStatus([ownStatus, ...memberIssues.map((i) => i.severity)]);
  const sharedSync: SharedSyncCalculation = {
    code: ss.code || 'SYNC-01',
    relays: ss.relays ?? 'EF_OC',
    memberMsbCodes: per.map((x) => x.code),
    scenarios: scenarios.map(({ load: _l, ...x }) => x),
    governingCase: gov.key,
    requiredKw: Number(gov.load.pKw.toFixed(1)),
    requiredKva: Number(gov.load.sKva.toFixed(1)),
    unitCount,
    unitKva,
    recommendedUnitKva,
    totalGenKva,
    loadingPercent: Number(loadingPercent.toFixed(1)),
    ratedCurrentPerUnitA: res[leadIdx].generator.ratedCurrentPerUnitA,
    unitBreakerLabel: res[leadIdx].generator.unitBreakerLabel,
    unitCableLabel: res[leadIdx].generator.unitCableLabel,
    ik3TotalKa: res[leadIdx].generator.ik3TotalKa,
    outputs,
    status,
    issues,
    memberIssues,
  };
  // Tổng số / công suất MPĐ: các MSB dùng chung một bộ tổ máy → chỉ tính 1 lần
  const extra = active.size - 1;
  const totals = {
    ...pass2.totals,
    totalGenCount: pass2.totals.totalGenCount - unitCount * extra,
    totalGenKva: pass2.totals.totalGenKva - totalGenKva * extra,
  };
  const fails = issues.filter((i) => i.severity === 'FAIL').length;
  return {
    ...pass2,
    totals,
    sharedSync,
    overallStatus: worstStatus([pass2.overallStatus, ownStatus]),
    totalFailCount: pass2.totalFailCount + fails,
    totalWarningCount: pass2.totalWarningCount + issues.filter((i) => i.severity === 'WARNING').length,
  };
}

/** Helper tra thông số chuẩn MBA theo loại và công suất */
export function lookupTransformerSpec(type: 'OIL' | 'DRY', kva: number) {
  const list = TRANSFORMER_CATALOG[type];
  return list.find((item) => item.kva === kva) || list[0];
}

/** Ksd của phụ tải: 0 = thiết bị dự phòng (không cộng vào tủ), còn lại 0.1–1.2; trống → 1 */
export function loadKsd(node: { demandFactor?: number }): number {
  const k = node.demandFactor;
  if (typeof k !== 'number' || !Number.isFinite(k)) return 1;
  if (k <= 0) return 0;
  return Math.max(0.1, Math.min(1.2, k));
}
