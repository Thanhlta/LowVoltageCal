import { OPERATING_MODES, OPERATING_MODE_LABELS } from '../engine/operatingModes';
import type { ModeLoad, OperatingMode } from '../types/electrical';

interface Props {
  modeLoads: Record<OperatingMode, ModeLoad>;
  /** Công suất MBA (kVA) — tính % tải các chế độ có lưới */
  transformerKva?: number;
  /** Tổng công suất MPĐ (kVA) — tính % tải chế độ Mất lưới */
  generatorKva?: number;
  /** Chế độ quyết định cỡ MBA */
  governingMode?: OperatingMode;
}

/** Bảng tải theo 3 chế độ vận hành: Bình thường / Cháy / Mất lưới */
export function ModeLoadTable({ modeLoads, transformerKva, generatorKva, governingMode }: Props) {
  const pct = (s: number, cap?: number) => (cap && cap > 0 ? `${((s / cap) * 100).toFixed(1)}%` : '—');
  return (
    <div className="space-y-1">
      <table className="w-full text-[11px] font-mono tabular-nums">
        <thead className="text-slate-500 font-sans">
          <tr>
            <th className="text-left font-medium py-0.5">Chế độ</th>
            <th className="text-right font-medium">P kW</th>
            <th className="text-right font-medium">S kVA</th>
            <th className="text-right font-medium">cosφ</th>
            <th className="text-right font-medium">Nguồn · % tải</th>
          </tr>
        </thead>
        <tbody>
          {OPERATING_MODES.map((m) => {
            const x = modeLoads[m];
            const onGen = m === 'GRID_LOSS';
            const gov = (!onGen && governingMode === m) || (onGen && !!generatorKva);
            return (
              <tr key={m} className={`border-t border-slate-100 ${gov ? 'text-red-800 font-semibold' : 'text-slate-700'}`}>
                <td className="py-0.5 font-sans">{OPERATING_MODE_LABELS[m].split(' (')[0]}</td>
                <td className="text-right">{x.pKw.toFixed(1)}</td>
                <td className="text-right">{x.sKva.toFixed(1)}</td>
                <td className="text-right">{x.sKva > 0 ? x.cosPhi.toFixed(2) : '—'}</td>
                <td className="text-right">
                  {onGen ? `MPĐ · ${pct(x.sKva, generatorKva)}` : `MBA · ${pct(x.sKva, transformerKva)}`}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="text-[10px] leading-snug text-slate-500">
        Bình thường: tải thường + ưu tiên. Cháy: chỉ tải PCCC. Mất lưới: ưu tiên + PCCC trên MPĐ (tủ bù cắt).
        MBA chọn theo chế độ nặng hơn giữa Bình thường và Cháy (dòng tô đậm); MPĐ theo Mất lưới.
      </p>
    </div>
  );
}
