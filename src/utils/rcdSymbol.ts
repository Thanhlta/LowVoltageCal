/**
 * Ký hiệu thiết bị chống dòng rò (RCBO, RCCB, MCCB + khối RCD): tiếp điểm có dấu ×,
 * vòng elip (biến dòng thứ tự không) ôm dây phía dưới, đường tác động từ vòng về tiếp điểm.
 *
 * Hình cho theo tọa độ tương đối: gốc tại dấu ×, y hướng xuống, đơn vị `size` = khoảng cách từ dấu × tới tâm vòng elip.
 * Dùng chung cho màn hình, PDF và bản vẽ CAD.
 */
export type RcdPoint = [number, number];

export interface RcdSymbolShape {
  /** Các nét thẳng / gấp khúc */
  strokes: RcdPoint[][];
  /** Mũi tên tác động (tô đặc) */
  arrow: RcdPoint[];
  /** Vòng elip, xấp xỉ bằng đa giác kín */
  ring: RcdPoint[];
}

/** Bề rộng phần nhô sang trái của ký hiệu, theo `size` */
export const RCD_SYMBOL_LEFT = 0.43;

export function rcdSymbolShape(size: number): RcdSymbolShape {
  const scale = (pts: RcdPoint[]): RcdPoint[] => pts.map(([x, y]) => [x * size, y * size]);
  const cross = 0.083;
  const tapY = 0.34;
  const pivotY = 0.62;
  const tipX = -0.234;
  const tapX = tipX * (1 - tapY / pivotY);
  const arrowBase = tapX - 0.15;
  const rx = 0.2;
  const ry = 0.072;
  const n = 24;
  return {
    strokes: [
      [[-cross, -cross], [cross, cross]],
      [[-cross, cross], [cross, -cross]],
      [[tipX, 0], [0, pivotY], [0, 1]],
      [[arrowBase, tapY], [-RCD_SYMBOL_LEFT, tapY], [-RCD_SYMBOL_LEFT, 1], [-rx, 1]],
    ].map((s) => scale(s as RcdPoint[])),
    arrow: scale([[tapX, tapY], [arrowBase, tapY - 0.055], [arrowBase, tapY + 0.055]]),
    ring: scale(
      Array.from({ length: n }, (_, i): RcdPoint => {
        const a = (2 * Math.PI * i) / n;
        return [rx * Math.cos(a), 1 + ry * Math.sin(a)];
      })
    ),
  };
}

/** Chuỗi `points` SVG của một dãy điểm, dời về (x, y) */
export function rcdSvgPoints(pts: RcdPoint[], x: number, y: number): string {
  return pts.map(([px, py]) => `${(x + px).toFixed(2)},${(y + py).toFixed(2)}`).join(' ');
}
