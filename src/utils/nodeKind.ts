import type { NodeKind } from '../types/electrical';

/**
 * Cấp tủ: Trạm biến áp → MSB → MDB hoặc DB → DB (tủ phụ tải) / Phụ tải → Phụ tải.
 * MDB là tùy chọn: DB và phụ tải vẫn có thể nối thẳng vào MSB.
 * DB được cấp tiếp cho DB con (tủ AHU, tủ điều khiển, tủ tầng…), nhiều cấp tùy ý.
 */

/** Nút là tủ điện (có thanh cái, có thể có lộ con) */
export function isPanelKind(kind: NodeKind): boolean {
  return kind !== 'LOAD';
}

/**
 * Tủ MDB/DB chưa khai báo phụ tải con nhưng có P đặt > 0 ("tủ gộp tải", vd tủ AHU chưa chi tiết):
 * tính như một phụ tải theo P đặt, Ksd, cos φ, hiệu suất, số pha của chính tủ.
 */
export function isLumpedPanel(node: {
  kind: NodeKind;
  children: unknown[];
  ratedPowerKw: number;
}): boolean {
  return (
    (node.kind === 'MDB' || node.kind === 'DB') &&
    node.children.length === 0 &&
    node.ratedPowerKw > 0
  );
}

/** Nút mang công suất trực tiếp: phụ tải, hoặc tủ gộp tải (xem isLumpedPanel) */
export function isPowerLeaf(node: {
  kind: NodeKind;
  children: unknown[];
  ratedPowerKw: number;
}): boolean {
  return node.kind === 'LOAD' || isLumpedPanel(node);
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
  DB: ['DB', 'LOAD'],
  LOAD: [],
};

/**
 * Khi để trống "Tủ cấp nguồn" trong Excel, chỉ suy ra tủ cha theo cấp chuẩn
 * (DB → MDB/MSB, phụ tải → DB/MDB): tủ DB con dưới DB phải ghi rõ mã tủ cấp nguồn,
 * để file cũ (DB khai báo liền sau DB khác) không bị gắn nhầm thành tủ con.
 */
export const INFERRED_CHILD_KINDS: Record<NodeKind, NodeKind[]> = {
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

/**
 * Lộ dự phòng (Spare 1P / Spare 3P / Dự phòng): chỉ lắp CB, chưa có tải và chưa kéo cáp
 * → không chọn tiết diện cáp, không kiểm tra sụt áp / ống thang, không ghi cỡ cáp trên bản vẽ.
 */
export function isSpareNode(node: { kind: NodeKind; name?: string }): boolean {
  return node.kind === 'LOAD' && /^\s*(spare|dự\s*phòng|du\s*phong)\b/i.test(node.name ?? '');
}
