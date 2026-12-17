import { sumGenCases } from '../components/ModeLoadTable';
import type { GeneratorCalculation, ModeLoad, SystemCalculationResult } from '../types/electrical';

/** Một dòng "tải theo kịch bản vận hành" dưới dòng MBA trong bảng Nguồn điện (PDF / Excel) */
export interface TransformerModeRow {
  label: string;
  /** Nguồn cấp: '' (MBA) hoặc "MPĐ 5000 kVA" */
  source: string;
  pKw: number;
  sKva: number;
  /** null khi không có tải */
  cosPhi: number | null;
  /** Mang tải so với công suất nguồn (%) — null khi không có nguồn */
  loadingPercent: number | null;
  note: string;
  governing: boolean;
}

export function transformerModeRows(
  tr: SystemCalculationResult['substations'][number]['transformer'],
  trKva: number,
  gens: GeneratorCalculation[]
): TransformerModeRow[] {
  if (!tr.modeLoads) return [];
  const row = (label: string, source: string, x: ModeLoad, cap: number, note: string, governing: boolean): TransformerModeRow => ({
    label,
    source,
    pKw: x.pKw,
    sKva: x.sKva,
    cosPhi: x.sKva > 0 ? x.cosPhi : null,
    loadingPercent: cap > 0 ? (x.sKva / cap) * 100 : null,
    note,
    governing,
  });
  const res = tr.devReservePercent ?? 0;
  const fireLbl = tr.fireKeepsEssential ? 'Cháy (còn lưới, KB2b cắt HVAC)' : 'Cháy (còn lưới, chỉ PCCC)';
  const tkNote = (s?: number) => (res > 0 && s !== undefined ? ` · S TK +${res}% = ${s.toFixed(1)} kVA` : '');
  const trGov = (m: 'NORMAL' | 'FIRE') => tr.governingMode === m;
  const out = [
    row('Bình thường', '', tr.modeLoads.NORMAL, trKva, trGov('NORMAL') ? `MBA — QUYẾT ĐỊNH cỡ MBA${tkNote(tr.designKva)}` : 'MBA', trGov('NORMAL')),
    row(fireLbl, '', tr.modeLoads.FIRE, trKva, trGov('FIRE') ? `MBA — QUYẾT ĐỊNH cỡ MBA${tkNote(tr.designKva)}` : 'MBA', trGov('FIRE')),
  ];
  const g = sumGenCases(gens);
  if (g.cases) {
    const src = `MPĐ ${g.totalKva} kVA`;
    const gl = g.governing === 'GRID_LOSS';
    const gf = g.governing === 'FIRE';
    out.push(
      row('Mất lưới, không cháy', src, g.cases.GRID_LOSS, g.totalKva, (gl ? 'MPĐ — QUYẾT ĐỊNH cỡ MPĐ' : 'MPĐ') + tkNote(g.designKva?.GRID_LOSS), gl),
      row(
        tr.fireKeepsEssential ? 'Mất lưới khi cháy (KB2b)' : 'Mất lưới khi cháy (chỉ PCCC)',
        src,
        g.cases.FIRE,
        g.totalKva,
        (gf ? 'MPĐ — QUYẾT ĐỊNH cỡ MPĐ' : 'MPĐ') + tkNote(g.designKva?.FIRE),
        gf
      )
    );
  }
  return out;
}
