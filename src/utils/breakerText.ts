import type { CalculatedNodeResult } from '../types/electrical';

/** Chữ loại thiết bị đóng cắt in trên sơ đồ: RCBO / MCCB-RCD khi lộ có chống dòng rò, ngược lại MCB/MCCB/ACB */
export function breakerTypeText(
  res: Pick<CalculatedNodeResult, 'selectedBreakerType' | 'rcd'>
): string {
  if (res.rcd?.device === 'RCBO') return 'RCBO';
  if (res.rcd?.device === 'MCCB+RCD') return 'MCCB-RCD';
  return res.selectedBreakerType;
}
