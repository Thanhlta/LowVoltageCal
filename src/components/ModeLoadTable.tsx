import type { GeneratorCalculation, ModeLoad, OperatingMode } from '../types/electrical';

type GenCase = 'GRID_LOSS' | 'FIRE';

interface Props {
  modeLoads: Record<OperatingMode, ModeLoad>;
  /** Công suất MBA (kVA) */
  transformerKva?: number;
  /** Chế độ quyết định cỡ MBA */
  governingMode?: OperatingMode;
  /** MPĐ của các MSB trong trạm (lấy tải theo 2 kịch bản mất lưới) */
  generators?: GeneratorCalculation[];
  /** S thiết kế chọn MBA (đã nhân dự phòng phát triển) */
  transformerDesignKva?: number;
  /** Dự phòng phát triển (%) */
  reservePercent?: number;
  /** Kịch bản cháy KB2b: cắt HVAC, giữ tải ưu tiên khác */
  fireKeepsEssential?: boolean;
}

/** Cộng tải MPĐ theo kịch bản của nhiều MSB (cộng P, Q); S thiết kế cộng theo từng MSB */
export function sumGenCases(gens: GeneratorCalculation[]): {
  cases?: Record<GenCase, ModeLoad>;
  designKva?: Record<GenCase, number>;
  governing?: GenCase;
  totalKva: number;
} {
  const on = gens.filter((g) => g.enabled && g.caseLoads);
  if (!on.length) return { totalKva: 0 };
  const sum = (k: GenCase): ModeLoad => {
    const p = on.reduce((s, g) => s + g.caseLoads![k].pKw, 0);
    const q = on.reduce((s, g) => s + g.caseLoads![k].qKvar, 0);
    const sk = Math.sqrt(p * p + q * q);
    return { pKw: p, qKvar: q, sKva: sk, cosPhi: sk > 0.001 ? Math.min(0.999, p / sk) : 1 };
  };
  const cases = { GRID_LOSS: sum('GRID_LOSS'), FIRE: sum('FIRE') };
  const design = (k: GenCase) => on.reduce((s, g) => s + (g.designCaseKva?.[k] ?? g.caseLoads![k].sKva), 0);
  const designKva = { GRID_LOSS: design('GRID_LOSS'), FIRE: design('FIRE') };
  return {
    cases,
    designKva,
    governing: designKva.FIRE > designKva.GRID_LOSS + 1e-9 ? 'FIRE' : 'GRID_LOSS',
    totalKva: on.reduce((s, g) => s + g.totalGenKva, 0),
  };
}

/** Bảng tải theo kịch bản vận hành: MBA (Bình thường / Cháy) và MPĐ (Mất lưới không cháy / Mất lưới khi cháy) */
export function ModeLoadTable({
  modeLoads,
  transformerKva,
  governingMode,
  generators = [],
  transformerDesignKva,
  reservePercent = 0,
  fireKeepsEssential = false,
}: Props) {
  const pct = (s: number, cap?: number) => (cap && cap > 0 ? `${((s / cap) * 100).toFixed(1)}%` : '—');
  const gen = sumGenCases(generators);
  const hasReserve = reservePercent > 0;
  const rows: Array<{ key: string; label: string; x: ModeLoad; design?: number; src: string; gov: boolean }> = [
    {
      key: 'N',
      label: 'Bình thường',
      x: modeLoads.NORMAL,
      src: `MBA · ${pct(modeLoads.NORMAL.sKva, transformerKva)}`,
      gov: governingMode === 'NORMAL',
    },
    {
      key: 'F',
      label: 'Cháy (còn lưới)',
      x: modeLoads.FIRE,
      src: `MBA · ${pct(modeLoads.FIRE.sKva, transformerKva)}`,
      gov: governingMode === 'FIRE',
    },
  ];
  if (gen.cases) {
    rows.push(
      {
        key: 'G1',
        label: 'Mất lưới, không cháy',
        x: gen.cases.GRID_LOSS,
        design: gen.designKva?.GRID_LOSS,
        src: `MPĐ · ${pct(gen.cases.GRID_LOSS.sKva, gen.totalKva)}`,
        gov: gen.governing === 'GRID_LOSS',
      },
      {
        key: 'G2',
        label: 'Mất lưới khi cháy',
        x: gen.cases.FIRE,
        design: gen.designKva?.FIRE,
        src: `MPĐ · ${pct(gen.cases.FIRE.sKva, gen.totalKva)}`,
        gov: gen.governing === 'FIRE',
      }
    );
  }
  return (
    <div className="space-y-1">
      <table className="w-full text-[11px] font-mono tabular-nums">
        <thead className="text-slate-500 font-sans">
          <tr>
            <th className="text-left font-medium py-0.5">Kịch bản</th>
            <th className="text-right font-medium pl-2 whitespace-nowrap">P kW</th>
            <th className="text-right font-medium pl-2 whitespace-nowrap">S kVA</th>
            {hasReserve && (
              <th className="text-right font-medium pl-2 whitespace-nowrap">S TK +{reservePercent}%</th>
            )}
            <th className="text-right font-medium pl-2 whitespace-nowrap">cosφ</th>
            <th className="text-right font-medium pl-2 whitespace-nowrap">Nguồn · % tải</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={r.key}
              className={`border-t border-slate-100 ${r.gov ? 'text-red-800 font-semibold' : 'text-slate-700'}`}
            >
              <td className="py-0.5 font-sans">{r.label}</td>
              <td className="text-right pl-2 whitespace-nowrap">{r.x.pKw.toFixed(1)}</td>
              <td className="text-right pl-2 whitespace-nowrap">{r.x.sKva.toFixed(1)}</td>
              {hasReserve && (
                <td className="text-right pl-2 whitespace-nowrap">
                  {r.design !== undefined
                    ? r.design.toFixed(1)
                    : r.gov && transformerDesignKva !== undefined
                      ? transformerDesignKva.toFixed(1)
                      : ''}
                </td>
              )}
              <td className="text-right pl-2 whitespace-nowrap">{r.x.sKva > 0 ? r.x.cosPhi.toFixed(2) : '—'}</td>
              <td className="text-right pl-2 whitespace-nowrap">{r.src}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-[10px] leading-snug text-slate-500">
        {fireKeepsEssential
          ? 'Khi cháy (KB2b): cắt HVAC, tải PCCC và tải ưu tiên khác vẫn chạy.'
          : 'Khi cháy chỉ tải PCCC hoạt động.'}{' '}
        MBA chọn theo dòng đậm giữa Bình thường và Cháy. MPĐ chọn theo dòng đậm giữa Mất lưới không cháy (MPĐ "toàn bộ
        tải": mọi tải trừ PCCC; "chỉ tải ưu tiên": tải ưu tiên) và Mất lưới khi cháy; tủ bù cắt khi chạy MPĐ.
        {hasReserve &&
          ` S TK = S × (1 + ${reservePercent}% dự phòng phát triển), tải PCCC không nhân dự phòng; % tải tính theo S thực.`}
      </p>
    </div>
  );
}
