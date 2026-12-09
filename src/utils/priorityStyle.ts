import type { CalculatedNodeResult, GeneratorConfig } from '../types/electrical';

/** Màu chữ cáp của lộ thuộc nhánh tải ưu tiên (cấp từ MPĐ) — đồng bộ SLD / PDF / CAD */
export const PRIORITY_CABLE_ACI = 1; // ACI đỏ
export const PRIORITY_CABLE_HEX = '#DC2626';

/**
 * Lộ thuộc nhánh tải ưu tiên: được MPĐ cấp khi mất lưới ở chế độ tải ưu tiên
 * (tự tích ưu tiên hoặc nằm trong tủ ưu tiên). Cờ priorityFed do bộ tính đặt.
 * Tham số gen giữ cho tương thích chữ ký, không bắt buộc.
 */
export function isPriorityFed(res: CalculatedNodeResult | undefined, _gen?: GeneratorConfig): boolean {
  return res?.priorityFed === true;
}

/** Màu chữ cáp trên SVG (SLD/PDF) */
export function cableTextFill(res: CalculatedNodeResult | undefined, normal: string): string {
  return isPriorityFed(res) ? PRIORITY_CABLE_HEX : normal;
}
