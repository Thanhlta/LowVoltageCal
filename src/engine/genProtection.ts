/**
 * Bảo vệ ngắn mạch (cắt nguồn tự động, IEC 60364-4-41) khi chạy máy phát.
 *
 * Dòng ngắn mạch MPĐ nhỏ: Ik1 min tính theo X''d chỉ tồn tại vài chu kỳ đầu.
 *  - Kích từ SHUNT: dòng suy giảm nhanh về dưới Ir → CB phải cắt gần như tức thời
 *    (LSI: Isd·In ≤ Ik1 min, tsd ≈ 0 / 0.1s).
 *  - Kích từ PMG/AREP: duy trì ~3×Ir trong ~10s → LSI cắt chắc chắn khi Isd·In ≤ min(Ik1 min, 3×Ir),
 *    được phép trễ tsd 0.1–0.3s để chọn lọc.
 *  - CB nhiệt-từ (TM): ngưỡng từ ~10×In thường không đạt.
 */
import type { CheckIssueAction } from '../types/electrical';

/** Isd nhỏ nhất của bộ cắt điện tử thông dụng (Micrologic, ETU…) */
export const LSI_ISD_MIN = 1.5;
/** Dòng duy trì khi ngắn mạch của MPĐ kích từ PMG/AREP (×Ir) */
export const PMG_SUSTAINED_MULTIPLE = 3;

export interface GenProtectionInput {
  ik1MinA: number;
  breakerInA: number;
  unitRatedCurrentA: number;
  tripUnit?: 'TM' | 'LSI';
  isdMultiple?: number;
  excitation?: 'SHUNT' | 'PMG_AREP';
}

export interface GenProtectionResult {
  ok: boolean;
  /** Isd lớn nhất (×In) còn đảm bảo cắt */
  maxIsdMultiple: number;
  recommendation: string;
  action?: CheckIssueAction;
  secondaryAction?: CheckIssueAction;
}

const floor1 = (v: number) => Math.floor(v * 10) / 10;

export function assessGenProtection(p: GenProtectionInput): GenProtectionResult {
  const pmg = p.excitation === 'PMG_AREP';
  const availableA = pmg ? Math.min(p.ik1MinA, PMG_SUSTAINED_MULTIPLE * p.unitRatedCurrentA) : p.ik1MinA;
  // Như lộ thường (magTripMultiplier): dòng sự cố phải ≥ 1,1 × Isd (dung sai ngưỡng cắt ±10%)
  const maxIsd = floor1(availableA / (1.1 * p.breakerInA));
  const tsdNote = pmg ? 'tsd 0.1–0.3s' : 'tsd thấp nhất (0–0.1s) vì kích từ shunt dòng ngắn mạch suy giảm nhanh';

  if (p.tripUnit === 'LSI' && p.isdMultiple && p.isdMultiple <= maxIsd) {
    return {
      ok: true,
      maxIsdMultiple: maxIsd,
      recommendation: `CB LSI Isd = ${p.isdMultiple}×In ≤ ${maxIsd}×In: đảm bảo cắt (${tsdNote}).`,
    };
  }

  const lsiFeasible = maxIsd >= LSI_ISD_MIN;
  const setIsd = lsiFeasible ? Math.min(maxIsd, 4) : undefined;
  const pmgHelpsMore = !pmg; // đổi sang PMG/AREP cho phép trễ chọn lọc tsd

  const steps: string[] = [];
  if (lsiFeasible) {
    if (p.tripUnit === 'LSI' && p.isdMultiple) {
      steps.push(`Isd đang chỉnh ${p.isdMultiple}×In > ${maxIsd}×In — giảm Isd về ≤ ${maxIsd}×In (${tsdNote}).`);
    } else {
      steps.push(`Đổi CB máy phát sang bộ cắt điện tử LSI, chỉnh Isd ≤ ${maxIsd}×In (${tsdNote}).`);
    }
    if (pmgHelpsMore) steps.push('Nếu cần chọn lọc với CB phía sau: chọn MPĐ kích từ PMG/AREP (duy trì ~3×Ir).');
  } else {
    steps.push(
      `Ik1 min chỉ ${floor1(p.ik1MinA / p.breakerInA)}×In < ${LSI_ISD_MIN}×In (Isd nhỏ nhất của LSI): tăng tiết diện / giảm chiều dài cáp MPĐ, giảm X''d hoặc tăng công suất MPĐ; hoặc bảo vệ bằng RCD/relay chạm đất.`
    );
  }

  return {
    ok: false,
    maxIsdMultiple: maxIsd,
    recommendation: steps.join(' '),
    action: setIsd
      ? { label: `Dùng CB LSI, Isd = ${setIsd}×In`, kind: 'SET_GEN_BREAKER_LSI', valueNum: setIsd }
      : undefined,
    secondaryAction:
      setIsd && pmgHelpsMore ? { label: 'MPĐ kích từ PMG/AREP', kind: 'SET_GEN_EXCITATION_PMG' } : undefined,
  };
}
