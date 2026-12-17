import type { CalculatedNodeResult, GeneratorConfig } from '../types/electrical';

/** Màu chữ cáp của lộ cấp tải PCCC (cáp chống cháy Cu/XLPE/PVC-Fr) — đồng bộ SLD / PDF / CAD */
export const PRIORITY_CABLE_ACI = 1; // ACI đỏ
export const PRIORITY_CABLE_HEX = '#DC2626';

/**
 * Chữ cáp tô đỏ: CHỈ lộ cấp tải PCCC / luôn chạy khi cháy (cờ fireResistantCable do bộ tính đặt).
 * Tải ưu tiên chạy MPĐ nhưng không phải PCCC giữ màu như tải thường.
 * Tham số gen giữ cho tương thích chữ ký, không dùng.
 */
export function isRedCableText(res: CalculatedNodeResult | undefined, _gen?: GeneratorConfig): boolean {
  return res?.fireResistantCable === true;
}

/** Màu chữ cáp trên SVG (SLD/PDF) */
export function cableTextFill(res: CalculatedNodeResult | undefined, normal: string): string {
  return isRedCableText(res) ? PRIORITY_CABLE_HEX : normal;
}
