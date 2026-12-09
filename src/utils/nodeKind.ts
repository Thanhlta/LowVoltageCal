import type { NodeKind } from '../types/electrical';

/**
 * Cấp tủ: Trạm biến áp → MSB → MDB (tùy chọn) → DB → Phụ tải.
 * MDB là tùy chọn: DB và phụ tải vẫn có thể nối thẳng vào MSB.
 */

/** Nút là tủ điện (có thanh cái, có thể có lộ con) */
export function isPanelKind(kind: NodeKind): boolean {
  return kind !== 'LOAD';
}

/** Tủ cấp dưới MSB (MDB hoặc DB) — vẽ & tính như một tủ nhánh */
export function isSubPanelKind(kind: NodeKind): boolean {
  return kind === 'MDB' || kind === 'DB';
}

export const NODE_KIND_LABEL: Record<NodeKind, string> = {
  MSB: 'Tủ tổng',
  MDB: 'Tủ phân phối chính',
  DB: 'Tủ nhánh',
  LOAD: 'Phụ tải',
};

/** Loại nút con được phép thêm dưới từng cấp tủ */
export const ALLOWED_CHILD_KINDS: Record<NodeKind, NodeKind[]> = {
  MSB: ['MDB', 'DB', 'LOAD'],
  MDB: ['DB', 'LOAD'],
  DB: ['LOAD'],
  LOAD: [],
};

/** Tiền tố mã lộ phụ tải theo mã tủ cha: MSB → F0, MDB-01 → F01, DB-02 → F02 */
export function loadCodePrefixForParent(parent?: { kind: NodeKind; code: string }): string {
  if (!parent) return 'F';
  if (parent.kind === 'MSB') return 'F0';
  return parent.code.replace(/^(MDB|DB)-?/i, 'F') || 'F';
}
