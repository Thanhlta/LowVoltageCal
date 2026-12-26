/**
 * Công thức Excel cho các cột tải của sheet "Bang_phu_tai_Cap_CB" (P đặt, P tt, Q tt, S tt, cos φ, Ib),
 * viết lại đúng cách tính của engine (calculator.ts → aggregateLoads, tủ bù tại MSB).
 *
 * Mỗi dòng được tính thử bằng chính mô hình công thức; dòng nào lệch kết quả engine thì trả về null
 * (ô giữ số tĩnh), để file xuất không bao giờ hiện số khác phần mềm.
 */
import type { CalculatedNodeResult, DistributionNode, OperatingMode } from '../types/electrical';
import type { ScheduleDisplayRow } from './pdfExportOptions';
import { isSinglePhaseSupply, loadKsd } from '../engine/calculator';
import { clampPanelKdt } from '../engine/demandFactor';
import { OPERATING_MODES } from '../engine/operatingModes';
import { isPowerLeaf } from './nodeKind';

/** Cột của sheet dùng trong công thức */
export const LOAD_COL = {
  installed: 'F',
  k: 'G',
  eff: 'H',
  p: 'I',
  q: 'J',
  s: 'K',
  cos: 'L',
  kat: 'M',
  ib: 'N',
} as const;

/** Cột phụ: P, Q của từng dòng theo chế độ vận hành (chỉ xuất khi có tủ cần tới) */
export const MODE_COLS: Record<OperatingMode, { p: string; q: string }> = {
  NORMAL: { p: 'AD', q: 'AE' },
  FIRE: { p: 'AF', q: 'AG' },
  GRID_LOSS: { p: 'AH', q: 'AI' },
};

export interface RowFormulas {
  /** Số nhập (đủ số lẻ) — chỉ có ở dòng phụ tải; dòng tiêu đề tủ chỉ có k */
  inputs: { installed?: number; k?: number; eff?: number; cos?: number };
  /** Công thức theo khóa cột LOAD_COL (không có dấu =) */
  formulas: Partial<Record<keyof typeof LOAD_COL, string>>;
  modes?: Record<OperatingMode, { p: string | number; q: string | number }>;
}

export interface LoadFormulaOptions {
  firstRow: number;
  /** Tên vùng (hoặc địa chỉ ô) điện áp dây / pha */
  lineRef: string;
  phaseRef: string;
  nodeOf: (row: CalculatedNodeResult) => DistributionNode | undefined;
  /** Dung lượng bù đã lắp của MSB và địa chỉ ô chứa nó (không có = không bù) */
  capacitorOf: (row: CalculatedNodeResult) => { kvar: number; ref: string } | undefined;
}

interface Model {
  installed: number;
  pq: Record<OperatingMode, { p: number; q: number }>;
}

export function buildLoadFormulas(
  rows: ScheduleDisplayRow[],
  opt: LoadFormulaOptions
): { rows: Array<RowFormulas | null>; usesModeColumns: boolean } {
  const C = LOAD_COL;
  const headerIdx = new Map<string, number>();
  rows.forEach((r, i) => r.isBlockHeader && headerIdx.set(r.row.nodeId, i));
  const at = (i: number) => opt.firstRow + i;
  /** Các dòng lộ ra trực tiếp nằm liền ngay dưới dòng tiêu đề tủ */
  const lastKid = (h: number) => {
    let j = h;
    while (j + 1 < rows.length && !rows[j + 1].isBlockHeader) j++;
    return j;
  };
  const perMode = <T,>(f: (m: OperatingMode) => T) =>
    Object.fromEntries(OPERATING_MODES.map((m) => [m, f(m)])) as Record<OperatingMode, T>;

  const leafInputs = (n: DistributionNode) => ({
    installed: n.ratedPowerKw,
    k: loadKsd(n),
    eff: Math.max(0.5, Math.min(1, n.efficiency || 1)),
    cos: Math.max(0.4, Math.min(0.999, n.cosPhi || 0.85)),
  });
  const isOn = (r: CalculatedNodeResult, m: OperatingMode) => r.modeActive?.[m] ?? true;

  const memo = new Map<number, Model | null>();
  const model = (i: number): Model | null => {
    const hit = memo.get(i);
    if (hit !== undefined) return hit;
    memo.set(i, null);
    const { row, isBlockHeader } = rows[i];
    const node = opt.nodeOf(row);
    let res: Model | null = null;
    if (!node) res = null;
    else if (!isBlockHeader && headerIdx.has(row.nodeId)) res = model(headerIdx.get(row.nodeId)!);
    else if (isPowerLeaf(node)) {
      const x = leafInputs(node);
      const p = (x.installed / x.eff) * x.k;
      const q = p * Math.tan(Math.acos(x.cos));
      res = { installed: x.installed, pq: perMode((m) => (isOn(row, m) ? { p, q } : { p: 0, q: 0 })) };
    } else {
      const kdt = clampPanelKdt(node.demandFactor);
      const sum: Model = { installed: 0, pq: perMode(() => ({ p: 0, q: 0 })) };
      let ok = true;
      for (let j = i + 1; isBlockHeader && j <= lastKid(i); j++) {
        const kid = model(j);
        if (!kid) {
          ok = false;
          break;
        }
        sum.installed += kid.installed;
        for (const m of OPERATING_MODES) {
          sum.pq[m].p += kid.pq[m].p * kdt;
          sum.pq[m].q += kid.pq[m].q * kdt;
        }
      }
      res = ok ? sum : null;
    }
    memo.set(i, res);
    return res;
  };

  const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol + Math.abs(b) * 1e-4;
  const matches = (i: number, m: OperatingMode): boolean => {
    const mod = model(i);
    const { row } = rows[i];
    if (!mod) return false;
    const cap = row.kind === 'MSB' ? opt.capacitorOf(row)?.kvar ?? 0 : 0;
    return (
      near(mod.installed, row.installedKw, 0.006) &&
      near(mod.pq[m].p, row.activePowerKw, 0.006) &&
      near(Math.max(0, mod.pq[m].q - cap), row.reactivePowerKvar, 0.006)
    );
  };

  /** Mọi tải bên dưới đều chạy trong chế độ m → cộng thẳng cột P tt / Q tt đang hiện */
  const allOn = (h: number, m: OperatingMode): boolean => {
    for (let j = h + 1; j <= lastKid(h); j++) {
      const sub = headerIdx.get(rows[j].row.nodeId);
      const node = opt.nodeOf(rows[j].row);
      if (sub !== undefined ? !allOn(sub, m) : node && isPowerLeaf(node) && !isOn(rows[j].row, m)) return false;
    }
    return true;
  };

  let usesModeColumns = false;
  const out = rows.map(({ row, isBlockHeader }, i): RowFormulas | null => {
    const node = opt.nodeOf(row);
    const m = row.governingMode ?? 'NORMAL';
    if (!node || !matches(i, m)) return null;
    const n = at(i);
    const ref = (c: string, r = n) => `${c}${r}`;
    const ibFrom = (s: string, onePhase: boolean) =>
      onePhase ? `${s}*1000/${opt.phaseRef}` : `${s}*1000/(SQRT(3)*${opt.lineRef})`;
    const s = `SQRT(${ref(C.p)}^2+${ref(C.q)}^2)`;

    // Tủ con trong khối tủ cha: lấy lại số từ dòng tiêu đề khối của chính nó
    if (!isBlockHeader && headerIdx.has(row.nodeId)) {
      const h = at(headerIdx.get(row.nodeId)!);
      return {
        inputs: {},
        formulas: Object.fromEntries(
          (['installed', 'k', 'p', 'q', 's', 'cos', 'ib'] as const).map((key) => [key, ref(C[key], h)])
        ),
        modes: perMode((x) => ({ p: ref(MODE_COLS[x].p, h), q: ref(MODE_COLS[x].q, h) })),
      };
    }

    if (isPowerLeaf(node)) {
      if (!OPERATING_MODES.some((x) => isOn(row, x))) return null; // tải tắt ở mọi chế độ
      const x = leafInputs(node);
      const ownFull = x.k === 0 || node.kind === 'LOAD';
      return {
        inputs: x,
        formulas: {
          p: `${ref(C.installed)}/${ref(C.eff)}*${ref(C.k)}`,
          q: `${ref(C.p)}*TAN(ACOS(${ref(C.cos)}))`,
          s,
          // Lộ cuối: dòng định mức, không nhân Ksd (IEC 60364-4-43)
          ib: ibFrom(ownFull ? `${ref(C.installed)}/${ref(C.eff)}/${ref(C.cos)}` : ref(C.s), node.phase !== '3P'),
        },
        modes: perMode((y) => (isOn(row, y) ? { p: ref(C.p), q: ref(C.q) } : { p: 0, q: 0 })),
      };
    }

    if (!isBlockHeader || lastKid(i) === i) return null; // tủ trống
    const a = at(i + 1);
    const b = at(lastKid(i));
    const sum = (c: string) => `${ref(C.k)}*SUM(${c}${a}:${c}${b})`;
    const direct = allOn(i, m);
    if (!direct) usesModeColumns = true;
    const isMsb = row.kind === 'MSB';
    const cap = isMsb ? opt.capacitorOf(row) : undefined;
    const qSum = sum(direct ? C.q : MODE_COLS[m].q);
    return {
      inputs: { k: clampPanelKdt(node.demandFactor) },
      formulas: {
        installed: `SUM(${C.installed}${a}:${C.installed}${b})`,
        p: sum(direct ? C.p : MODE_COLS[m].p),
        q: cap ? `MAX(0,${qSum}-${cap.ref})` : qSum,
        s,
        cos: `IF(${ref(C.s)}>0.001,MIN(0.999,${ref(C.p)}/${ref(C.s)}),${isMsb ? 1 : 0.9})`,
        ib: ibFrom(ref(C.s), !isMsb && isSinglePhaseSupply(node)),
      },
      modes: perMode((x) => ({ p: sum(MODE_COLS[x].p), q: sum(MODE_COLS[x].q) })),
    };
  });

  return { rows: out, usesModeColumns };
}
