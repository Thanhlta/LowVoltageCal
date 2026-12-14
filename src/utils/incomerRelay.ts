import type { IncomerRelayMode, NodeKind } from '../types/electrical';

export type IncomerRelay = 'NONE' | 'ELR' | 'OCEF';

export const INCOMER_RELAY_LABEL: Record<IncomerRelayMode, string> = {
  AUTO: 'Tự động',
  NONE: 'Không dùng relay',
  ELR: 'ELR – relay dòng rò (qua ZCT)',
  OCEF: 'OC/EF – OV/UV/PF (qua PCT)',
};

export const INCOMER_RELAY_DESC: Record<IncomerRelay, string> = {
  NONE: 'Không vẽ relay bảo vệ ở đầu vào',
  ELR: 'Biến dòng thứ tự không ZCT → relay dòng rò ELR → tác động cắt CB tổng',
  OCEF: 'PCT → relay quá dòng / chạm đất, quá áp / thấp áp / mất pha → cắt CB tổng',
};

/**
 * Relay bảo vệ đầu vào tủ nhánh. AUTO theo bảng quy tắc: tủ MDB hoặc CB tổng là ACB → OC/EF – OV/UV/PF;
 * tủ DB dùng MCCB → không relay. Người dùng có thể chọn ELR / OC/EF / không dùng.
 */
export function resolveIncomerRelay(
  panelKind: NodeKind,
  breakerType: string,
  mode: IncomerRelayMode | undefined
): IncomerRelay {
  if (mode && mode !== 'AUTO') return mode;
  return panelKind === 'MDB' || breakerType === 'ACB' ? 'OCEF' : 'NONE';
}
