/**
 * Năng lượng lọt qua I²t (A²s) của MCCB hạn dòng theo HÃNG & DÒNG SẢN PHẨM, 380–415V AC.
 * Đọc từ đường cong hạn dòng ("limitation curves" / "specific let-through energy") trong catalogue
 * chính hãng — dùng cho kiểm tra ổn định nhiệt cáp k²S² ≥ I²t (IEC 60364-4-43 §434.5.2).
 *
 * Khoá tra cứu = đúng tên dòng sản phẩm do resolveEquipmentModel() đề xuất, nên CB nào được đề xuất
 * trên bản vẽ thì kiểm tra nhiệt theo đường cong của chính CB đó.
 * Dòng chưa có số liệu catalogue → dùng đường cong chung (bảo thủ) và ghi rõ là "ước lượng chung".
 */
import type { BreakerBrand } from '../types/electrical';

export interface LetThroughCurve {
  /** Các điểm (Ik kỳ vọng kA, I²t A²s) đọc trên đường cong, tăng dần theo Ik */
  points: [number, number][];
  /** Định mức dùng khi đọc đường cong (lớn nhất của khung → bảo thủ cho các định mức nhỏ hơn) */
  ratingA: number;
  source: string;
}

const SE_NSX = 'Schneider DOCA0140EN-03 (ComPact NSX100-630 User Guide) tr.212, 400/440V';
const SE_CVS = 'Schneider EasyPact CVS catalogue tr.D-6 "Energy-limiting curves", 415V';
const ABB_XT =
  'ABB Tmax XT 1SDC210033D0304 (2017) tr.115 / 1SDC210099D0206 (2024) tr.1/64–1/65, 415V — lấy giá trị lớn hơn giữa hai ấn bản';

/**
 * Số liệu catalogue theo tên dòng sản phẩm (khớp chuỗi trả về từ resolveEquipmentModel).
 * Mỗi dòng có thể có nhiều đường cong theo khung; chọn đường cong có ratingA nhỏ nhất ≥ In.
 * Giá trị đọc trên đồ thị log–log của catalogue (sai số đọc ~±10–15%).
 * Chưa tìm được đường cong I²t công bố: Mitsubishi NF-CV/SV/SW, LS Metasol ABS, Siemens 3VA (chỉ có
 * trên công cụ SIMARIS curves), CHINT NXM → dùng ước lượng chung.
 */
export const MCCB_LET_THROUGH: Record<string, LetThroughCurve[]> = {
  'EasyPact CVS100–250': [
    { ratingA: 160, points: [[10, 3.4e5], [25, 5.6e5]], source: `${SE_CVS} — CVS100/160` },
    { ratingA: 250, points: [[10, 5.1e5], [25, 7.0e5]], source: `${SE_CVS} — CVS250` },
  ],
  'ComPacT NSX100–250': [
    { ratingA: 160, points: [[10, 3.4e5], [25, 5.6e5], [50, 6.0e5]], source: `${SE_NSX} — NSX100/160` },
    { ratingA: 250, points: [[10, 5.3e5], [25, 7.2e5], [50, 7.7e5]], source: `${SE_NSX} — NSX250` },
  ],
  'ComPacT NSX400/630': [
    {
      ratingA: 630,
      points: [[10, 1.5e6], [25, 2.7e6], [50, 3.2e6]],
      source: `${SE_NSX} — NSX630 (dùng cả cho NSX400, bảo thủ)`,
    },
  ],
  'Tmax XT1 / XT2': [
    { ratingA: 160, points: [[10, 5.1e5], [25, 7.8e5], [50, 9.4e5]], source: `${ABB_XT} — XT1 160A (bao trùm XT2)` },
  ],
  'Tmax XT3 / XT4': [
    { ratingA: 250, points: [[10, 1.06e6], [25, 2.1e6], [50, 2.8e6]], source: `${ABB_XT} — XT3 250A (bao trùm XT4)` },
  ],
  'Tmax XT5': [{ ratingA: 630, points: [[10, 1.6e6], [25, 2.6e6], [50, 3.25e6]], source: `${ABB_XT} — XT5` }],
};

/** Đường cong chung khi chưa có số liệu hãng: quy chiếu tại 25kA theo cỡ khung (giá trị bảo thủ) */
function genericRefAt25kA(inA: number): number {
  return inA <= 100 ? 4e5 : inA <= 250 ? 8e5 : 3e6;
}

export interface LetThroughResult {
  i2t: number;
  /** true = theo catalogue hãng; false = ước lượng chung */
  fromCatalogue: boolean;
  basis: string;
}

/** Nội suy log–log trên đường cong; ngoài khoảng thì ngoại suy theo hai điểm đầu/cuối */
export function interpolateLogLog(points: [number, number][], ikKa: number): number {
  const pts = points.filter(([x, y]) => x > 0 && y > 0);
  if (pts.length === 0) return 0;
  if (pts.length === 1) return pts[0][1] * Math.pow(ikKa / pts[0][0], 1.15);
  let i = pts.findIndex(([x]) => x >= ikKa);
  if (i <= 0) i = i === 0 ? 1 : pts.length - 1;
  const [x0, y0] = pts[i - 1];
  const [x1, y1] = pts[i];
  const slope = Math.log(y1 / y0) / Math.log(x1 / x0);
  return y0 * Math.pow(ikKa / x0, slope);
}

export function mccbLetThroughI2t(
  brand: BreakerBrand,
  series: string,
  inA: number,
  ikKa: number
): LetThroughResult {
  const ik = Math.max(1, ikKa);
  const curves = MCCB_LET_THROUGH[series];
  const sorted = curves ? [...curves].sort((a, b) => a.ratingA - b.ratingA) : [];
  const curve = sorted.find((c) => c.ratingA >= inA) ?? sorted[sorted.length - 1];
  if (curve) {
    const i2t = interpolateLogLog(curve.points, ik);
    return {
      i2t,
      fromCatalogue: true,
      basis: `${series} (${brand}) — đường cong hạn dòng catalogue: ${curve.source}`,
    };
  }
  const i2t = genericRefAt25kA(inA) * Math.pow(ik / 25, 1.15);
  return {
    i2t,
    fromCatalogue: false,
    basis: `${series} — chưa có đường cong hãng, ước lượng chung MCCB hạn dòng (bảo thủ)`,
  };
}
