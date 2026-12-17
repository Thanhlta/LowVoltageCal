import { BUSWAY_CATALOG } from '../data/standards';
/**
 * "Tự động khắc phục" — sửa lần lượt các lỗi / cảnh báo của dự án theo phương án KINH TẾ NHẤT:
 *  - CB, cáp chọn tay bị lỗi → trả về "Tự chọn" (chọn cấp chuẩn nhỏ nhất đạt yêu cầu).
 *  - Sụt áp tích lũy: so sánh tăng cáp của từng đoạn trên đường từ MBA đến lộ lỗi, chọn đoạn có
 *    (% ΔU giảm được cho các lộ lỗi phía sau) / (khối lượng đồng tăng thêm) lớn nhất — thường là
 *    tăng 1 tuyến cấp tủ thay vì tăng hàng chục lộ cuối.
 *  - Cắt từ (Ik1 min): MCB tải không phải động cơ → đường cong B (không tốn tiền); còn lại tăng cáp
 *    lộ ≤ 250A; lộ lớn để người thiết kế quyết (bộ cắt điện tử / RCD).
 *  - MBA / MPĐ quá tải hoặc dư công suất → cỡ chuẩn nhỏ nhất đạt hệ số tải ≤ 85%.
 * Mỗi vòng tính lại toàn bộ hệ thống; dừng khi không còn thay đổi.
 */
import { CABLE_TABLE } from '../data/standards';
import type {
  CalculatedNodeResult,
  CheckIssue,
  DistributionNode,
  Project,
  SystemCalculationResult,
} from '../types/electrical';
import {
  ensureProjectSubstations,
  findNodeById,
  updateMsbById,
  updateNodeInSubstations,
  updateSubstationById,
} from '../utils/treeHelpers';
import { calculateSystem, lookupTransformerSpec } from './calculator';

export interface AutoFixChange {
  nodeId?: string;
  code: string;
  what: string;
  reason: string;
}

export interface AutoFixReport {
  project: Project;
  passes: number;
  before: { fail: number; warning: number };
  after: { fail: number; warning: number };
  changes: AutoFixChange[];
  /** Thay đổi ròng theo từng lộ (trước → sau) */
  nodeChanges: { nodeId: string; code: string; name: string; cableBefore: string; cableAfter: string; cbBefore: string; cbAfter: string; reasons: string[] }[];
  /** Thay đổi MBA / MPĐ / tủ bù */
  systemChanges: AutoFixChange[];
  /** Lỗi còn lại cần người thiết kế quyết định */
  remaining: { code: string; nodeCode?: string; message: string }[];
}

const MOTOR_CATS = new Set(['MOTOR', 'HVAC', 'FIRE_PUMP', 'SMOKE_FAN']);
const SECTIONS = CABLE_TABLE.map((r) => r.sectionMm2);

function countIssues(c: SystemCalculationResult) {
  return { fail: c.totalFailCount, warning: c.totalWarningCount };
}

/** Bước tăng cáp kế tiếp (rẻ nhất): tăng 1 cấp tiết diện; hết cỡ thì thêm 1 sợi/pha */
function nextCableStep(sec: number, runs: number): { sec: number; runs: number } | null {
  const i = SECTIONS.indexOf(sec);
  if (i >= 0 && i < SECTIONS.length - 1) return { sec: SECTIONS[i + 1], runs };
  if (runs < 10) return { sec: Math.max(150, sec), runs: runs + 1 };
  return null;
}

function findInput(project: Project, id: string): DistributionNode | null {
  for (const s of ensureProjectSubstations(project))
    for (const m of s.msbs) {
      const f = findNodeById(m.rootMsb, id);
      if (f) return f;
    }
  return null;
}

/** Đặt tiết diện tổng tối thiểu: cáp tự chọn giữ "Tự chọn"; cáp chọn tay đổi tiết diện tay */
function withCableAtLeast(n: DistributionNode, sec: number, runs: number): DistributionNode {
  if (n.cable.autoSelect) {
    return { ...n, cable: { ...n.cable, minTotalSectionMm2: Math.max(n.cable.minTotalSectionMm2 ?? 0, sec * runs) } };
  }
  return { ...n, cable: { ...n.cable, manualSectionMm2: sec, manualRuns: runs } };
}

export function autoFixProject(input: Project, maxPasses = 60): AutoFixReport {
  let project: Project = structuredClone(input);
  let substations = ensureProjectSubstations(project);
  project = { ...project, substations };
  const first = calculateSystem(project);
  const before = countIssues(first);
  const changes: AutoFixChange[] = [];
  const log = (c: AutoFixChange) => changes.push(c);

  let calc = first;
  let passes = 0;
  for (; passes < maxPasses; passes++) {
    const edits = new Map<string, (n: DistributionNode) => DistributionNode>();
    const editNode = (id: string, fn: (n: DistributionNode) => DistributionNode, change: AutoFixChange) => {
      if (edits.has(id)) return;
      const cur = findInput(project, id);
      // Bỏ qua thay đổi không có tác dụng (tránh lặp vô hạn ở lỗi không tự sửa được)
      if (!cur || JSON.stringify(fn(cur)) === JSON.stringify(cur)) return;
      edits.set(id, fn);
      log(change);
    };
    let projectEdited = false;
    const results = Object.values(calc.nodesById) as CalculatedNodeResult[];

    // ---- 1. Lỗi thiết bị / cáp của từng lộ ----
    for (const r of results) {
      const n = findInput(project, r.nodeId);
      if (!n) continue;
      for (const is of r.issues as CheckIssue[]) {
        switch (is.code) {
          case 'CB_OVERLOAD':
          case 'CB_HIGH_LOAD':
          case 'MAIN_CB_BELOW_TR':
          case 'CB_ICU':
          case 'UPS_FEEDER_CB':
            if (!n.breaker.autoSelect) {
              editNode(r.nodeId, (x) => ({ ...x, breaker: { ...x.breaker, autoSelect: true } }), {
                nodeId: r.nodeId, code: r.code, what: 'CB → Tự chọn (cấp chuẩn nhỏ nhất đạt In ≥ Kat·Ib, Icu ≥ Ik3)', reason: is.code,
              });
            } else if (is.action?.kind === 'SET_BREAKER_IN' && is.code !== 'CB_HIGH_LOAD' && is.action.valueNum! > r.selectedBreakerInA) {
              // CB tự chọn vẫn lỗi (vd. ràng buộc In MBA) — áp đúng giá trị khuyến nghị
              const v = is.action.valueNum!;
              editNode(r.nodeId, (x) => ({ ...x, breaker: { ...x.breaker, autoSelect: false, type: r.selectedBreakerType, manualInA: v, manualIcuKa: r.selectedBreakerIcuKa } }), {
                nodeId: r.nodeId, code: r.code, what: `CB ${r.selectedBreakerInA}A → ${v}A`, reason: is.code,
              });
            }
            break;
          case 'CABLE_MIN_FLOOR_EXCESS':
            // Lộ cuối: mức tối thiểu cũ đã thừa → bỏ (cáp chọn lại vẫn đạt sụt áp tích lũy)
            editNode(
              r.nodeId,
              (x) => {
                const { minTotalSectionMm2: _drop, ...cable } = x.cable;
                return { ...x, cable };
              },
              { nodeId: r.nodeId, code: r.code, what: 'Bỏ tiết diện tối thiểu thừa', reason: is.code }
            );
            break;
          case 'CABLE_AMPACITY':
          case 'THERMAL_SC':
          case 'UPS_FEEDER_CABLE':
            if (!n.cable.autoSelect) {
              editNode(r.nodeId, (x) => ({ ...x, cable: { ...x.cable, autoSelect: true } }), {
                nodeId: r.nodeId, code: r.code, what: 'Cáp → Tự chọn (tiết diện nhỏ nhất đạt Iz, ổn định nhiệt, ΔU)', reason: is.code,
              });
            } else if (is.action?.kind === 'SET_BUSWAY_RATING') {
              const a = is.action.valueNum!;
              editNode(r.nodeId, (x) => ({ ...x, cable: { ...x.cable, autoSelect: false, buswayRatingA: a } }), {
                nodeId: r.nodeId, code: r.code, what: `Busway → ${a}A`, reason: is.code,
              });
            } else if (is.action?.kind === 'SET_CABLE_SECTION') {
              const sec = is.action.valueNum!, runs = is.action.valueNum2 || 1;
              editNode(r.nodeId, (x) => withCableAtLeast(x, sec, runs), {
                nodeId: r.nodeId, code: r.code, what: `Cáp tối thiểu ${runs > 1 ? `${runs}×` : ''}${sec}mm²`, reason: is.code,
              });
            }
            break;
          case 'MAG_TRIP': {
            const isMotor = n.kind === 'LOAD' && MOTOR_CATS.has(n.category ?? '');
            if (is.action?.kind === 'SET_BREAKER_CURVE_B' && !isMotor) {
              editNode(
                r.nodeId,
                (x) => ({
                  ...x,
                  breaker: { ...x.breaker, curve: 'B' },
                }),
                { nodeId: r.nodeId, code: r.code, what: `MCB ${r.selectedBreakerInA}A đường cong C → B (không phát sinh chi phí)`, reason: is.code }
              );
            } else if (is.action?.kind === 'SET_BREAKER_ISD') {
              // Bộ cắt điện tử: chỉnh Isd để Ik1 min ≥ 1,1 × Isd — ưu tiên trước tăng cáp
              const isd = is.action.valueNum!;
              editNode(
                r.nodeId,
                (x) => ({ ...x, breaker: { ...x.breaker, curve: 'ELEC', isdMultiple: isd } }),
                {
                  nodeId: r.nodeId,
                  code: r.code,
                  what: `${r.selectedBreakerType} ${r.selectedBreakerInA}A: ${r.selectedBreakerCurve === 'ELEC' ? '' : 'bộ cắt điện tử, '}Isd = ${isd}×Ir (không tăng cáp)`,
                  reason: is.code,
                }
              );
            } else {
              const act = is.action?.kind === 'SET_CABLE_SECTION' ? is.action : is.secondaryAction?.kind === 'SET_CABLE_SECTION' ? is.secondaryAction : undefined;
              if (act && r.selectedBreakerInA <= 250) {
                const sec = act.valueNum!, runs = act.valueNum2 || r.selectedRuns;
                editNode(r.nodeId, (x) => withCableAtLeast(x, sec, runs), {
                  nodeId: r.nodeId, code: r.code, what: `Cáp ${r.selectedSectionMm2}mm² → ${sec}mm² để Lmax ≥ chiều dài tuyến`, reason: is.code,
                });
              }
            }
            break;
          }
        }
      }
    }

    // ---- 2. Sụt áp tích lũy: chọn đoạn tăng cáp kinh tế nhất ----
    const failing = results.filter((r) => r.issues.some((i) => i.code === 'VOLTAGE_DROP') && !edits.has(r.nodeId));
    if (failing.length) {
      const allowedOf = (r: CalculatedNodeResult) => {
        const m = /ngưỡng(?: cho phép)? ([\d.]+)%/.exec(r.issues.find((i) => i.code === 'VOLTAGE_DROP')!.message);
        return m ? Number(m[1]) : project.settings.maxDropPowerPercent;
      };
      const pathOf = (r: CalculatedNodeResult) => {
        const p: CalculatedNodeResult[] = [];
        let cur: CalculatedNodeResult | undefined = r;
        while (cur) {
          p.push(cur);
          cur = cur.parentId ? calc.nodesById[cur.parentId] : undefined;
        }
        return p;
      };
      type Cand = { seg: CalculatedNodeResult; step: { sec: number; runs: number; buswayA?: number }; red: number; cost: number; benefit: number };
      const cands = new Map<string, Cand>();
      const paths = failing.map((f) => ({ f, excess: f.cumulativeDropPercent - allowedOf(f), path: pathOf(f) }));
      for (const { path } of paths)
        for (const seg of path) {
          if (cands.has(seg.nodeId)) continue;
          const n = findInput(project, seg.nodeId);
          if (!n || n.cable.lengthM <= 0) continue;
          if (seg.buswayRatingA) {
            // Busway: lên 1 cấp dòng; chi phí quy đổi ≈ đồng thanh dẫn (~1,6 A/mm²) × 4 thanh
            const cur = BUSWAY_CATALOG.find((b) => b.ratedA === seg.buswayRatingA);
            const nxt = BUSWAY_CATALOG.find((b) => b.ratedA > seg.buswayRatingA!);
            if (!cur || !nxt) continue;
            cands.set(seg.nodeId, {
              seg,
              step: { sec: 0, runs: 1, buswayA: nxt.ratedA },
              red: seg.segmentDropPercent * (1 - nxt.rCuMOhmM / cur.rCuMOhmM),
              cost: ((nxt.ratedA - cur.ratedA) / 1.6) * n.cable.lengthM * 4,
              benefit: 0,
            });
            continue;
          }
          const step = nextCableStep(seg.selectedSectionMm2, seg.selectedRuns);
          if (!step) continue;
          const sOld = seg.selectedSectionMm2 * seg.selectedRuns;
          const sNew = step.sec * step.runs;
          const cores = n.phase === '3P' ? 4 : 2;
          cands.set(seg.nodeId, {
            seg,
            step,
            red: seg.segmentDropPercent * (1 - sOld / sNew),
            cost: (sNew - sOld) * n.cable.lengthM * cores,
            benefit: 0,
          });
        }
      for (const { excess, path } of paths)
        for (const seg of path) {
          const c = cands.get(seg.nodeId);
          if (c) c.benefit += Math.min(c.red, excess);
        }
      // Mỗi lộ lỗi chọn đoạn có hiệu quả (ΔU giảm / đồng tăng) cao nhất; tránh tăng 2 đoạn cùng nhánh trong 1 vòng
      const chosen = new Map<string, Cand>();
      for (const { path } of paths) {
        let best: Cand | undefined;
        for (const seg of path) {
          const c = cands.get(seg.nodeId);
          if (c && c.cost > 0 && (!best || c.benefit / c.cost > best.benefit / best.cost)) best = c;
        }
        if (best) chosen.set(best.seg.nodeId, best);
      }
      const ranked = [...chosen.values()].sort((a, b) => b.benefit / b.cost - a.benefit / a.cost);
      const taken: Cand[] = [];
      const isAncestor = (a: string, b: string) => pathOf(calc.nodesById[b]).some((x) => x.nodeId === a);
      for (const c of ranked) {
        if (taken.some((t) => isAncestor(t.seg.nodeId, c.seg.nodeId) || isAncestor(c.seg.nodeId, t.seg.nodeId))) continue;
        taken.push(c);
        if (c.step.buswayA) {
          const a = c.step.buswayA;
          editNode(c.seg.nodeId, (x) => ({ ...x, cable: { ...x.cable, autoSelect: false, buswayRatingA: a } }), {
            nodeId: c.seg.nodeId, code: c.seg.code, what: `Busway ${c.seg.buswayRatingA}A → ${a}A`, reason: 'VOLTAGE_DROP',
          });
          continue;
        }
        editNode(c.seg.nodeId, (x) => withCableAtLeast(x, c.step.sec, c.step.runs), {
          nodeId: c.seg.nodeId,
          code: c.seg.code,
          what: `Cáp ${c.seg.selectedRuns > 1 ? `${c.seg.selectedRuns}×` : ''}${c.seg.selectedSectionMm2} → ${c.step.runs > 1 ? `${c.step.runs}×` : ''}${c.step.sec}mm²`,
          reason: 'VOLTAGE_DROP',
        });
      }
    }

    // ---- 3. MBA / MPĐ / tụ bù ----
    for (const sub of calc.substations) {
      for (const is of sub.transformer.issues ?? []) {
        if ((is.code === 'TR_OVERLOAD' || is.code === 'TR_OVERSIZED') && is.action?.kind === 'SET_TRANSFORMER_KVA') {
          const kva = is.action.valueNum!;
          substations = updateSubstationById(ensureProjectSubstations(project), sub.substationId, (s) => {
            const spec = lookupTransformerSpec(s.transformer.type, kva);
            return { ...s, transformer: { ...s.transformer, kva: spec.kva, ukPercent: spec.ukPercent, p0Watts: spec.p0Watts, pkWatts: spec.pkWatts } };
          });
          project = { ...project, substations };
          projectEdited = true;
          log({ code: sub.substationCode, what: `MBA → ${kva}kVA (cỡ kinh tế, tải ≤ 85%)`, reason: is.code });
        } else if (is.code === 'TR_OVERLOAD' && is.action?.kind === 'ENABLE_CAPACITOR') {
          substations = updateSubstationById(ensureProjectSubstations(project), sub.substationId, (s) => ({
            ...s,
            msbs: s.msbs.map((m) => ({ ...m, capacitor: { ...m.capacitor, enabled: true } })),
          }));
          project = { ...project, substations };
          projectEdited = true;
          log({ code: sub.substationCode, what: 'Bật tủ bù', reason: is.code });
        }
      }
      for (const m of sub.msbs) {
        for (const is of m.generator.issues ?? []) {
          const genCfg = ensureProjectSubstations(project)
            .find((s) => s.id === sub.substationId)
            ?.msbs.find((u) => u.id === m.msbId)?.generator;
          if (genCfg && !genCfg.autoSelect && (is.code === 'GEN_OVERLOAD' || is.code === 'GEN_KW_LIMIT' || is.code === 'GEN_OVERSIZED')) {
            project = {
              ...project,
              substations: updateMsbById(ensureProjectSubstations(project), sub.substationId, m.msbId, (u) => ({
                ...u,
                generator: { ...u.generator, autoSelect: true },
              })),
            };
            projectEdited = true;
            log({ code: m.msbCode, what: 'MPĐ → Tự chọn cỡ kinh tế', reason: is.code });
          }
        }
        for (const is of m.busbar.issues ?? []) {
          if (is.action?.kind === 'SET_BUSBAR_AUTO' || is.secondaryAction?.kind === 'SET_BUSBAR_AUTO') {
            editNode(m.feederResult.nodeId, (x) => ({ ...x, busbar: x.busbar ? { ...x.busbar, autoSelect: true } : x.busbar }), {
              nodeId: m.feederResult.nodeId, code: m.msbCode, what: 'Busbar → Tự chọn', reason: is.code,
            });
          }
        }
      }
    }

    if (!edits.size && !projectEdited) break;
    let subs = ensureProjectSubstations(project);
    for (const [id, fn] of edits) subs = updateNodeInSubstations(subs, id, fn);
    project = { ...project, substations: subs };
    calc = calculateSystem(project);
  }

  const remaining: AutoFixReport['remaining'] = [];
  for (const r of Object.values(calc.nodesById) as CalculatedNodeResult[])
    for (const is of r.issues) if (is.severity === 'FAIL') remaining.push({ code: is.code, nodeCode: r.code, message: is.message });
  const nodeChanges: AutoFixReport['nodeChanges'] = [];
  for (const b of first.orderedNodes) {
    const a = calc.nodesById[b.nodeId];
    if (!a || (a.cableLabel === b.cableLabel && a.breakerLabel === b.breakerLabel)) continue;
    const reasons = [...new Set(changes.filter((c) => c.nodeId === b.nodeId).map((c) => c.reason))];
    nodeChanges.push({ nodeId: b.nodeId, code: b.code, name: b.name, cableBefore: b.cableLabel, cableAfter: a.cableLabel, cbBefore: b.breakerLabel, cbAfter: a.breakerLabel, reasons });
  }
  const systemChanges = changes.filter((c) => !c.nodeId);
  return { project, passes, before, after: countIssues(calc), changes, nodeChanges, systemChanges, remaining };
}

/** Đếm số lộ đang có "tiết diện tổng tối thiểu" lưu trong dự án */
export function countMinCableSections(project: Project): number {
  let n = 0;
  const walk = (node: DistributionNode) => {
    if (node.cable.minTotalSectionMm2) n++;
    node.children.forEach(walk);
  };
  for (const s of ensureProjectSubstations(project)) for (const m of s.msbs) walk(m.rootMsb);
  return n;
}

/**
 * Xóa toàn bộ "tiết diện tổng tối thiểu" (do người dùng / Tự động khắc phục đặt trước đây)
 * để phần mềm chọn lại cáp theo phương pháp tính hiện tại. Cáp chọn tay không bị ảnh hưởng.
 */
export function clearMinCableSections(project: Project): { project: Project; count: number } {
  let count = 0;
  const strip = (node: DistributionNode): DistributionNode => {
    const children = node.children.map(strip);
    if (!node.cable.minTotalSectionMm2) return children === node.children ? node : { ...node, children };
    count++;
    const { minTotalSectionMm2: _drop, ...cable } = node.cable;
    return { ...node, cable, children };
  };
  const substations = ensureProjectSubstations(project).map((s) => ({
    ...s,
    msbs: s.msbs.map((m) => ({ ...m, rootMsb: strip(m.rootMsb) })),
  }));
  return { project: { ...project, substations }, count };
}
