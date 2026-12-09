/**
 * Chọn thiết bị chống sét lan truyền SPD cho các tủ điện hạ thế
 * theo IEC 60364-5-53 §534, IEC 61643-11 / 61643-12, IEC 62305 và TCVN 9385.
 *
 * Giả thiết lưới TN-S 230/400V, SPD đấu 3P+N/PE (sơ đồ "3+1").
 */
import { BREAKER_ICU_KA } from '../data/standards';
import type { LpsClass, NodeKind, SpdMode, SpdResult } from '../types/electrical';

/** Iimp (10/350µs) tối thiểu mỗi cực theo cấp bảo vệ chống sét LPL — IEC 62305-1 / IEC 60364-5-53 */
export const SPD_IIMP_BY_LPL_KA: Record<LpsClass, number> = {
  I: 25,
  II: 18.75,
  III: 12.5,
  IV: 12.5,
};

/** Dãy điện áp làm việc liên tục Uc thương mại (V) */
export const SPD_UC_SERIES_V = [150, 275, 320, 385, 440];

/** Khoảng cách bảo vệ hiệu quả của SPD cấp trên (m) — vượt quá thì cần SPD bổ sung tại tủ dưới */
export const SPD_PROTECTIVE_DISTANCE_M = 10;

/** Thông số mặc định theo cấp SPD */
const SPD_PRESETS = {
  'T1+T2': { inKa: 20, imaxKa: 50, upKv: 2.5, backupMaxA: 100, earthMm2: 16 },
  T2_MAIN: { inKa: 20, imaxKa: 40, upKv: 1.5, backupMaxA: 63, earthMm2: 6 },
  T2_SUB: { inKa: 10, imaxKa: 20, upKv: 1.5, backupMaxA: 32, earthMm2: 6 },
  T3: { inKa: 3, imaxKa: 6, upKv: 1.0, backupMaxA: 16, earthMm2: 4 },
} as const;

export interface SpdSelectionInput {
  kind: NodeKind;
  mode: SpdMode;
  /** Công trình có hệ thống chống sét đánh thẳng (kim / lưới thu sét) */
  hasExternalLps: boolean;
  lpsClass: LpsClass;
  /** Chiều dài cáp từ tủ cấp trên đến tủ này (m) */
  feederLengthM: number;
  /** In CB lộ cấp cho tủ (A) */
  panelBreakerInA: number;
  /** Ik3 max tại thanh cái tủ (kA) */
  ik3Ka: number;
  voltagePhaseV: number;
}

function pickUc(voltagePhaseV: number): number {
  const target = 1.1 * voltagePhaseV;
  return SPD_UC_SERIES_V.find((u) => u >= target) ?? SPD_UC_SERIES_V[SPD_UC_SERIES_V.length - 1];
}

const BACKUP_RATINGS_A = [16, 20, 25, 32, 40, 50, 63, 80, 100, 125];

export function selectSpd(input: SpdSelectionInput): SpdResult | undefined {
  const { kind, mode, hasExternalLps, lpsClass, feederLengthM, panelBreakerInA, ik3Ka } = input;
  if (kind === 'LOAD' || mode === 'NONE') return undefined;

  // 1. Cấp SPD
  let type: SpdResult['type'];
  let required = true;
  let reason: string;
  if (mode === 'T1_T2') {
    type = 'T1+T2';
    reason = 'Chọn tay Type 1+2';
  } else if (mode === 'T2') {
    type = 'T2';
    reason = 'Chọn tay Type 2';
  } else if (mode === 'T3') {
    type = 'T3';
    reason = 'Chọn tay Type 3 (bảo vệ thiết bị nhạy cảm)';
  } else if (kind === 'MSB') {
    type = hasExternalLps ? 'T1+T2' : 'T2';
    reason = hasExternalLps
      ? `Tủ đầu nguồn, công trình có hệ thống chống sét đánh thẳng (LPL ${lpsClass}) → Type 1+2`
      : 'Tủ đầu nguồn, công trình không có hệ thống chống sét đánh thẳng → Type 2';
  } else {
    type = 'T2';
    required = feederLengthM >= SPD_PROTECTIVE_DISTANCE_M;
    reason = required
      ? `Cách SPD cấp trên ${feederLengthM}m ≥ ${SPD_PROTECTIVE_DISTANCE_M}m → cần SPD Type 2 bổ sung`
      : `Cách SPD cấp trên ${feederLengthM}m < ${SPD_PROTECTIVE_DISTANCE_M}m → SPD cấp trên đã bảo vệ, SPD tại tủ là tùy chọn`;
  }

  const preset =
    type === 'T1+T2'
      ? SPD_PRESETS['T1+T2']
      : type === 'T3'
        ? SPD_PRESETS.T3
        : kind === 'MSB' || kind === 'MDB'
          ? SPD_PRESETS.T2_MAIN
          : SPD_PRESETS.T2_SUB;

  const ucV = pickUc(input.voltagePhaseV);
  const iimpKa = type === 'T1+T2' ? SPD_IIMP_BY_LPL_KA[lpsClass] : null;

  // 2. Thiết bị bảo vệ dự phòng: ≤ giá trị tối đa nhà sản xuất cho phép và ≤ In CB cấp tủ
  const backupTarget = Math.min(preset.backupMaxA, Math.max(16, panelBreakerInA));
  const backupInA =
    [...BACKUP_RATINGS_A].reverse().find((a) => a <= backupTarget) ?? BACKUP_RATINGS_A[0];
  const backupIcuKa =
    BREAKER_ICU_KA.find((icu) => icu >= ik3Ka) ?? BREAKER_ICU_KA[BREAKER_ICU_KA.length - 1];
  const backupType = backupInA > 63 || backupIcuKa > 10 ? 'MCCB' : 'MCB';
  const backupLabel = `${backupType} 4P ${backupInA}A (${backupIcuKa}kA)`;

  const typeLabel = type === 'T1+T2' ? 'Type 1+2' : type === 'T2' ? 'Type 2' : 'Type 3';
  const label =
    `SPD 3P+N/PE, ${typeLabel}` +
    (iimpKa ? `, Iimp=${iimpKa}kA (10/350µs)` : '') +
    `, In=${preset.inKa}kA, Imax=${preset.imaxKa}kA (8/20µs), Uc=${ucV}V, Up≤${preset.upKv}kV`;

  const notes: string[] = [];
  if (panelBreakerInA < preset.backupMaxA && backupInA === Math.min(preset.backupMaxA, panelBreakerInA)) {
    notes.push(`Bảo vệ dự phòng giới hạn theo In CB cấp tủ ${panelBreakerInA}A`);
  }
  notes.push(
    `Dây đấu nối SPD ≥ ${preset.earthMm2}mm² Cu, tổng chiều dài dây đấu (pha + PE) ≤ 0.5m`
  );

  return {
    type,
    required,
    reason,
    poles: '3P+N',
    ucV,
    iimpKa,
    inKa: preset.inKa,
    imaxKa: preset.imaxKa,
    upKv: preset.upKv,
    backupInA,
    backupIcuKa,
    backupLabel,
    earthConductorMm2: preset.earthMm2,
    label,
    notes,
  };
}
