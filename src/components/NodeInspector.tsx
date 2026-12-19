import { UpsAutonomySelect, autonomyLabel } from './UpsAutonomySelect';
import { ModeLoadTable } from './ModeLoadTable';
import { LOAD_MODE_ROLE_LABELS, OPERATING_MODES, OPERATING_MODE_LABELS, resolveModeRole } from '../engine/operatingModes';
import { X } from 'lucide-react';
import { DEFAULT_UPS_CONFIG } from '../data/presets';
import {
  ATS_INTERLOCK_LABELS,
  PROTECTION_RELAY_LABELS,
  BREAKER_BRAND_LABELS,
  BREAKER_ICU_KA,
  BREAKER_RATINGS_A,
  BUSBAR_CATALOG,
  BUSWAY_CATALOG,
  CABLE_TABLE,
  CABLE_TRAY_HEIGHTS_MM,
  CABLE_TRAY_WIDTHS_MM,
  CAPACITOR_STEP_SIZES,
  GENERATOR_RATINGS_KVA,
  HDPE_CONDUIT_CATALOG,
  INSTALLATION_METHOD_LABELS,
  LOAD_CATEGORY_LABELS,
  RACEWAY_TYPE_LABELS,
  TRANSFORMER_CATALOG,
  UPVC_CONDUIT_CATALOG,
  UPS_PHASE_MODE_LABELS,
  UPS_RATINGS_KVA,
  UPS_REDUNDANCY_LABELS,
} from '../data/standards';
import {
  DEFAULT_ISD_MULTIPLE,
  getNodeSafetyFactor,
  getProjectDefaultKat,
  ISD_RANGE,
  lookupTransformerSpec,
  MIN_ELECTRONIC_MCCB_A,
} from '../engine/calculator';
import { PANEL_KDT_MIN, suggestPanelKdt } from '../engine/demandFactor';
import { isPowerLeaf } from '../utils/nodeKind';
import { bmsMeterOf } from '../utils/bmsMeter';
import { isStarterEligible, MOTOR_STARTER_INFO, MOTOR_STARTERS, suggestMotorStarter } from '../utils/motorStarter';
import { INCOMER_RELAY_DESC, INCOMER_RELAY_LABEL, resolveIncomerRelay } from '../utils/incomerRelay';
import { breakerTypeText } from '../utils/breakerText';
import {
  AtsInterlockType,
  ProtectionRelaySet,
  BreakerBrand,
  RcdMode,
  BreakerCurve,
  BreakerType,
  CableInput,
  CheckIssue,
  CheckIssueAction,
  ConductorMaterial,
  DistributionNode,
  GeneratorOperationMode,
  InstallationMethod,
  LoadCategory,
  MotorStarter,
  IncomerRelayMode,
  PhaseConfig,
  Project,
  RacewayCalculationResult,
  RacewayInput,
  RacewayType,
  ResolvedRacewayKind,
  SpdMode,
  FireShuntTripMode,
  LoadModeRole,
  SystemCalculationResult,
  UpsConfig,
  UpsPhaseMode,
  UpsRedundancyMode,
} from '../types/electrical';
import {
  ensureProjectSubstations,
  locateNodeContext,
  updateMsbById,
  updateSubstationById,
} from '../utils/treeHelpers';
import { SelectionTarget } from './DistributionTree';
import { StatusText } from './StatusText';

interface NodeInspectorProps {
  project: Project;
  calc: SystemCalculationResult;
  selection: SelectionTarget;
  onUpdateProject: (updater: (prev: Project) => Project) => void;
  onUpdateNode: (
    nodeId: string,
    updater: (node: DistributionNode) => DistributionNode
  ) => void;
  onSelectTarget?: (target: SelectionTarget) => void;
  onClose?: () => void;
}

/** Mã các tủ cha từ MSB xuống (không gồm chính nút), vd. ['MSB-01','MDB-01','DB-03'] */
function findAncestorCodes(root: DistributionNode, targetId: string): string[] {
  const walk = (n: DistributionNode, path: string[]): string[] | null => {
    if (n.id === targetId) return path;
    for (const c of n.children) {
      const r = walk(c, [...path, n.code]);
      if (r) return r;
    }
    return null;
  };
  return walk(root, []) ?? [root.code];
}

/** Hiển thị số trong ô nhập: làm tròn 4 chữ số thập phân (dữ liệu nhập Excel cũ có thể là 1.4015999999) */
const round4 = (v: number | undefined): number | '' =>
  typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 1e4) / 1e4 : '';

/** Nguồn của Kat: "theo dự án" hoặc "riêng" (kèm nút trả về Kat dự án) */
function KatSourceHint({ node, settings, onReset }: { node: DistributionNode; settings: Project["settings"]; onReset: () => void }) {
  if (typeof node.safetyFactor !== 'number') return <span className="text-slate-400 font-normal">(theo dự án)</span>;
  return (
    <button type="button" onClick={onReset} className="text-red-700 hover:underline font-normal" title={`Trả về Kat dự án (${getProjectDefaultKat(node, settings).toFixed(2)})`}>
      (riêng · về Kat dự án)
    </button>
  );
}

export function NodeInspector({
  project,
  calc,
  selection,
  onUpdateProject,
  onUpdateNode,
  onSelectTarget,
  onClose,
}: NodeInspectorProps) {
  const substations = ensureProjectSubstations(project);

  const handleIssueAction = (
    action: CheckIssueAction,
    ctx: { substationId?: string; msbId?: string; nodeId?: string }
  ) => {
    const tid = action.targetNodeId || ctx.nodeId;
    switch (action.kind) {
      case 'SELECT_NODE':
        if (tid) onSelectTarget?.({ type: 'NODE', nodeId: tid });
        break;
      case 'SET_BREAKER_IN':
        if (tid && action.valueNum) {
          onUpdateNode(tid, (n) => {
            const val = action.valueNum!;
            const nextType: BreakerType =
              val >= 800 || (n.kind === 'MSB' && val >= 630)
                ? 'ACB'
                : val > 63 || n.kind !== 'LOAD'
                  ? 'MCCB'
                  : 'MCB';
            const minIcu = nextType === 'ACB' ? 50 : nextType === 'MCCB' ? 25 : 10;
            return {
              ...n,
              breaker: {
                ...n.breaker,
                autoSelect: false,
                type: nextType,
                // ACB dùng bộ bảo vệ điện tử; MCCB đổi từ ACB về nhiệt-từ; MCB giữ đường cong đã chọn
                curve:
                  nextType === 'ACB'
                    ? 'ELEC'
                    : nextType === 'MCCB' && n.breaker.curve !== 'ELEC'
                      ? 'TM'
                      : nextType === 'MCB' && (n.breaker.curve === 'TM' || n.breaker.curve === 'ELEC')
                        ? 'C'
                        : n.breaker.curve,
                manualInA: val,
                manualIcuKa: Math.max(n.breaker.manualIcuKa || minIcu, minIcu),
              },
            };
          });
        }
        break;
      case 'MOVE_KDT_TO_CHILD':
        // Kdt đặt sai cấp: tủ cha → 1.00, tủ con nhận Kdt mới
        if (action.targetNodeId && ctx.nodeId && action.valueNum) {
          onUpdateNode(action.targetNodeId, (n) => ({ ...n, demandFactor: 1 }));
          onUpdateNode(ctx.nodeId, (n) => ({ ...n, demandFactor: action.valueNum! }));
        }
        break;
      case 'SET_BREAKER_ICU':
        if (tid && action.valueNum) {
          onUpdateNode(tid, (n) => ({
            ...n,
            breaker: {
              ...n.breaker,
              autoSelect: false,
              // CB đang tự chọn: giữ đúng cỡ hiện tại (valueNum2) khi chuyển sang chọn tay
              ...(n.breaker.autoSelect && action.valueNum2
                ? { manualInA: action.valueNum2, type: action.valueNum2 > 63 ? 'MCCB' : n.breaker.type }
                : {}),
              manualIcuKa: action.valueNum!,
            },
          }));
        }
        break;
      case 'SET_BREAKER_AUTO':
        if (tid) {
          onUpdateNode(tid, (n) => ({
            ...n,
            breaker: { ...n.breaker, autoSelect: true },
          }));
        }
        break;
      case 'SET_BREAKER_ISD':
        if (tid && action.valueNum) {
          const isd = action.valueNum;
          onUpdateNode(tid, (n) => ({
            ...n,
            breaker: { ...n.breaker, curve: 'ELEC', isdMultiple: isd },
          }));
        }
        break;
      case 'SET_BREAKER_ELEC':
        // Bộ cắt điện tử LSI (chọn lọc theo thời gian); có valueNum → đổi luôn cỡ CB (chọn tay)
        if (tid) {
          const inA = action.valueNum;
          const icu = action.valueNum2;
          onUpdateNode(tid, (n) => ({
            ...n,
            breaker: inA
              ? {
                  ...n.breaker,
                  autoSelect: false,
                  type: inA >= 800 ? 'ACB' : 'MCCB',
                  curve: 'ELEC',
                  manualInA: inA,
                  manualIcuKa: Math.max(icu ?? n.breaker.manualIcuKa ?? 25, inA >= 800 ? 50 : 25),
                }
              : { ...n.breaker, curve: 'ELEC' },
          }));
        }
        break;
      case 'SET_BREAKER_CURVE_B':
        if (tid) {
          onUpdateNode(tid, (n) => ({
            ...n,
            breaker: { ...n.breaker, autoSelect: false, curve: 'B' },
          }));
        }
        break;
      case 'SET_CABLE_AUTO':
        if (tid) {
          onUpdateNode(tid, (n) => ({
            ...n,
            cable: { ...n.cable, autoSelect: true },
          }));
        }
        break;
      case 'CLEAR_MIN_SECTION':
        if (tid) {
          onUpdateNode(tid, (n) => {
            const { minTotalSectionMm2: _drop, ...cable } = n.cable;
            return { ...n, cable };
          });
        }
        break;
      case 'SET_BUSWAY_RATING':
        if (tid && action.valueNum) {
          const a = action.valueNum;
          onUpdateNode(tid, (n) => ({
            ...n,
            cable: { ...n.cable, conductor: 'BUSWAY', autoSelect: false, buswayRatingA: a },
          }));
        }
        break;
      case 'SET_CABLE_SECTION':
        if (tid && action.valueNum) {
          onUpdateNode(tid, (n) => ({
            ...n,
            cable: {
              ...n.cable,
              autoSelect: false,
              manualSectionMm2: action.valueNum!,
              manualRuns: action.valueNum2
                ? Math.max(1, action.valueNum2)
                : n.cable.manualRuns,
            },
          }));
        }
        break;
      case 'SET_RACEWAY_AUTO':
        if (tid) {
          onUpdateNode(tid, (n) => ({
            ...n,
            cable: {
              ...n.cable,
              raceway: {
                ...(n.cable.raceway || { type: 'AUTO', autoSelect: true }),
                autoSelect: true,
              },
            },
          }));
        }
        break;
      case 'SET_RACEWAY_SIZE':
        if (tid && action.valueNum) {
          onUpdateNode(tid, (n) => ({
            ...n,
            cable: {
              ...n.cable,
              raceway: {
                ...(n.cable.raceway || { type: 'AUTO', autoSelect: false }),
                autoSelect: false,
                manualSizeMm: action.valueNum!,
                ...(action.valueNum2
                  ? { trayHeightMm: action.valueNum2 as 50 | 75 | 100 }
                  : {}),
              },
            },
          }));
        }
        break;
      case 'SET_BUSBAR_AUTO':
        if (tid) {
          onUpdateNode(tid, (n) => ({
            ...n,
            busbar: {
              ...(n.busbar || {
                autoSelect: true,
                manualRatedA: 630,
                material: 'Cu',
                poles: '3P+N+PE',
              }),
              autoSelect: true,
            },
          }));
        }
        break;
      case 'SET_BUSBAR_RATED':
        if (tid && action.valueNum) {
          onUpdateNode(tid, (n) => ({
            ...n,
            busbar: {
              ...(n.busbar || {
                autoSelect: false,
                manualRatedA: action.valueNum!,
                material: 'Cu',
                poles: '3P+N+PE',
              }),
              autoSelect: false,
              manualRatedA: action.valueNum!,
            },
          }));
        }
        break;
      case 'SET_UPS_AUTO':
        if (tid) {
          onUpdateNode(tid, (n) => ({
            ...n,
            ups: { ...(n.ups || DEFAULT_UPS_CONFIG), autoSelect: true },
          }));
        }
        break;
      case 'SET_UPS_KVA':
        if (tid && action.valueNum) {
          onUpdateNode(tid, (n) => ({
            ...n,
            ups: {
              ...(n.ups || DEFAULT_UPS_CONFIG),
              autoSelect: false,
              unitKva: action.valueNum!,
            },
          }));
        }
        break;
      case 'SET_UPS_RESERVE':
        if (tid && action.valueNum) {
          onUpdateNode(tid, (n) => ({
            ...n,
            ups: {
              ...(n.ups || DEFAULT_UPS_CONFIG),
              reserveFactor: action.valueNum!,
            },
          }));
        }
        break;
      case 'DISABLE_UPS':
        if (tid) {
          onUpdateNode(tid, (n) => ({
            ...n,
            ups: { ...(n.ups || DEFAULT_UPS_CONFIG), enabled: false },
          }));
        }
        break;
      case 'SET_TRANSFORMER_KVA':
        if (ctx.substationId && action.valueNum) {
          onUpdateProject((p) => ({
            ...p,
            substations: updateSubstationById(
              ensureProjectSubstations(p),
              ctx.substationId!,
              (s) => {
                const spec = lookupTransformerSpec(s.transformer.type, action.valueNum!);
                return {
                  ...s,
                  transformer: {
                    ...s.transformer,
                    kva: spec.kva,
                    ukPercent: spec.ukPercent,
                    p0Watts: spec.p0Watts,
                    pkWatts: spec.pkWatts,
                    name: `${s.code} (${s.transformer.type === 'DRY' ? 'Khô' : 'Dầu'}) — ${spec.kva}kVA 22/0.4kV`,
                  },
                };
              }
            ),
          }));
        }
        break;
      case 'ENABLE_CAPACITOR':
        if (ctx.substationId) {
          onUpdateProject((p) => ({
            ...p,
            substations: updateSubstationById(
              ensureProjectSubstations(p),
              ctx.substationId!,
              (s) => ({
                ...s,
                msbs: s.msbs.map((m) => ({
                  ...m,
                  capacitor: {
                    ...m.capacitor,
                    enabled: true,
                    targetCosPhi: Math.max(0.95, m.capacitor.targetCosPhi),
                  },
                })),
              })
            ),
          }));
        }
        break;
      case 'SET_GENERATOR_AUTO':
        if (ctx.substationId && ctx.msbId) {
          onUpdateProject((p) => ({
            ...p,
            substations: updateMsbById(
              ensureProjectSubstations(p),
              ctx.substationId!,
              ctx.msbId!,
              (m) => ({ ...m, generator: { ...m.generator, autoSelect: true } })
            ),
          }));
        }
        break;
      case 'SET_GENERATOR_KVA':
        if (ctx.substationId && ctx.msbId && action.valueNum) {
          onUpdateProject((p) => ({
            ...p,
            substations: updateMsbById(
              ensureProjectSubstations(p),
              ctx.substationId!,
              ctx.msbId!,
              (m) => ({
                ...m,
                generator: {
                  ...m.generator,
                  autoSelect: false,
                  unitKva: action.valueNum!,
                },
              })
            ),
          }));
        }
        break;
      case 'SET_GEN_BREAKER_LSI':
      case 'SET_GEN_EXCITATION_PMG':
        if (ctx.substationId && ctx.msbId) {
          onUpdateProject((p) => ({
            ...p,
            substations: updateMsbById(ensureProjectSubstations(p), ctx.substationId!, ctx.msbId!, (m) => ({
              ...m,
              generator:
                action.kind === 'SET_GEN_BREAKER_LSI'
                  ? { ...m.generator, breakerTripUnit: 'LSI', lsiIsdMultiple: action.valueNum }
                  : { ...m.generator, excitation: 'PMG_AREP' },
            })),
          }));
        }
        break;
      case 'SET_GEN_ALL_LOADS':
        if (ctx.substationId && ctx.msbId) {
          onUpdateProject((p) => ({
            ...p,
            substations: updateMsbById(
              ensureProjectSubstations(p),
              ctx.substationId!,
              ctx.msbId!,
              (m) => ({
                ...m,
                generator: { ...m.generator, operationMode: 'ALL_LOADS' },
              })
            ),
          }));
        }
        break;
      case 'AUTO_BALANCE_PHASES':
        if (tid) {
          onUpdateNode(tid, (msbRoot) => {
            const singleLoads: { id: string; kw: number }[] = [];
            const collect = (n: DistributionNode) => {
              if (isPowerLeaf(n) && n.phase !== '3P') {
                singleLoads.push({ id: n.id, kw: n.ratedPowerKw * n.demandFactor });
              }
              n.children.forEach(collect);
            };
            collect(msbRoot);
            singleLoads.sort((a, b) => b.kw - a.kw);
            const sums = { L1: 0, L2: 0, L3: 0 };
            const assign: Record<string, PhaseConfig> = {};
            for (const item of singleLoads) {
              if (sums.L1 <= sums.L2 && sums.L1 <= sums.L3) {
                assign[item.id] = '1P_L1';
                sums.L1 += item.kw;
              } else if (sums.L2 <= sums.L3) {
                assign[item.id] = '1P_L2';
                sums.L2 += item.kw;
              } else {
                assign[item.id] = '1P_L3';
                sums.L3 += item.kw;
              }
            }
            const apply = (n: DistributionNode): DistributionNode => ({
              ...n,
              phase: assign[n.id] ?? n.phase,
              children: n.children.map(apply),
            });
            return apply(msbRoot);
          });
        }
        break;
    }
  };

  const renderIssueList = (
    issues: CheckIssue[],
    ctx: { substationId?: string; msbId?: string; nodeId?: string }
  ) => {
    if (issues.length === 0) return null;
    // Lỗi → cảnh báo → ghi chú (INFO: trong phạm vi cho phép, chỉ để tham khảo)
    const rank = { FAIL: 0, WARNING: 1, INFO: 2, PASS: 3 } as const;
    const sorted = [...issues].sort((a, b) => rank[a.severity] - rank[b.severity]);
    return (
      <div className="space-y-2">
        {sorted.map((issue, idx) => {
          const isFail = issue.severity === 'FAIL';
          const isInfo = issue.severity === 'INFO';
          return (
            <div
              key={`${issue.code}-${idx}`}
              className={`px-3 py-2 text-xs rounded border space-y-1.5 ${
                isFail
                  ? 'bg-rose-50 border-rose-200 text-rose-900'
                  : isInfo
                    ? 'bg-slate-50 border-slate-200 text-slate-700'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              <div className="font-medium leading-snug">
                {isInfo && <span className="font-semibold text-slate-500">Ghi chú · </span>}
                {issue.message}
              </div>
              {issue.recommendation && (
                <div
                  className={`text-[11px] leading-relaxed pt-1 border-t ${
                    isFail
                      ? 'border-rose-200/80 text-rose-800'
                      : isInfo
                        ? 'border-slate-200 text-slate-600'
                        : 'border-amber-200/80 text-amber-800'
                  }`}
                >
                  <span className="font-semibold">{isInfo ? 'Gợi ý: ' : 'Khuyến nghị điều chỉnh: '}</span>
                  {issue.recommendation}
                </div>
              )}
              {(issue.action || issue.secondaryAction) && (
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {issue.action && (
                    <button
                      type="button"
                      onClick={() => handleIssueAction(issue.action!, ctx)}
                      className={`px-2 py-1 text-[11px] font-semibold rounded border transition-colors ${
                        isFail
                          ? 'bg-white border-rose-300 text-rose-800 hover:bg-rose-100'
                          : isInfo
                            ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                            : 'bg-white border-amber-300 text-amber-900 hover:bg-amber-100'
                      }`}
                    >
                      {issue.action.label}
                    </button>
                  )}
                  {issue.secondaryAction && (
                    <button
                      type="button"
                      onClick={() => handleIssueAction(issue.secondaryAction!, ctx)}
                      className="px-2 py-1 text-[11px] font-medium rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 transition-colors"
                    >
                      {issue.secondaryAction.label}
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  const renderCableFields = (
    cable: CableInput,
    onChange: (next: CableInput) => void,
    title = 'Tuyến cáp & Lắp đặt (IEC 60364-5-52)',
    racewayCalc?: RacewayCalculationResult
  ) => {
    const rw: RacewayInput = cable.raceway || {
      type: 'AUTO',
      autoSelect: true,
      cablesPerConduit: 1,
      sparePercent: 25,
      singleLayerOnTray: true,
    };
    const resolvedKind: ResolvedRacewayKind =
      rw.type !== 'AUTO'
        ? rw.type
        : cable.method === 'D'
          ? 'HDPE'
          : cable.method === 'E' || cable.method === 'F'
            ? 'CABLE_TRAY'
            : cable.method === 'C'
              ? 'NONE'
              : 'UPVC_CONDUIT';
    const conduitCatalog =
      resolvedKind === 'HDPE' ? HDPE_CONDUIT_CATALOG : UPVC_CONDUIT_CATALOG;
    const isBw = cable.conductor === 'BUSWAY';
    const updateRw = (patch: Partial<RacewayInput>) =>
      onChange({
        ...cable,
        raceway: { ...rw, ...patch },
      });

    return (
    <div className="space-y-3 pt-3 border-t border-slate-200">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-xs font-semibold text-slate-800">{title}</h4>
        <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer shrink-0">
          <input
            type="checkbox"
            checked={cable.autoSelect}
            onChange={(e) => onChange({ ...cable, autoSelect: e.target.checked })}
            className="rounded border-slate-300 text-red-700 focus:ring-red-600"
          />
          <span>{isBw ? 'Tự chọn cấp dòng' : 'Tự chọn tiết diện'}</span>
        </label>
      </div>

      <div>
        <label className="block text-[11px] font-medium text-slate-500 mb-1">Dây dẫn</label>
        <select
          value={isBw ? 'BUSWAY' : 'CABLE'}
          onChange={(e) => onChange({ ...cable, conductor: e.target.value as 'CABLE' | 'BUSWAY' })}
          className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
        >
          <option value="CABLE">Cáp (mặc định)</option>
          <option value="BUSWAY">Thanh dẫn busway 3P+N+PE (IEC 61439-6)</option>
        </select>
        {isBw && (
          <p className="mt-1 text-[10.5px] text-slate-500 leading-tight">
            Chỉ áp dụng lộ 3 pha. Iz = In busway × hệ số nhiệt độ (định mức 35°C); ổn định nhiệt kiểm tra theo Icw 1 s.
            Lõi nhôm: R ≈ 1,6 × đồng cùng cấp dòng. Busway chống cháy (Fire Rated) dùng cho lộ cấp tải PCCC —
            chế độ Tự động chọn loại này khi lộ phải chạy khi cháy. R, X lấy giá trị tham khảo trung bình các hãng —
            đối chiếu catalogue khi chốt hãng.
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">
            {isBw ? 'Lõi thanh dẫn / Loại busway' : 'Lõi dẫn / Cách điện'}
          </label>
          <div className="grid grid-cols-2 gap-1.5">
            <select
              value={cable.material}
              onChange={(e) =>
                onChange({
                  ...cable,
                  material: e.target.value as 'Cu' | 'Al',
                })
              }
              className="px-2 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
            >
              <option value="Cu">Đồng (Cu)</option>
              <option value="Al">Nhôm (Al)</option>
            </select>
            {isBw ? (
              <select
                value={cable.buswayFireRated ?? 'AUTO'}
                title="Busway chống cháy (Fire Rated Busway) — duy trì cấp điện khi cháy"
                onChange={(e) =>
                  onChange({ ...cable, buswayFireRated: e.target.value as 'AUTO' | 'ON' | 'OFF' })
                }
                className="px-2 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
              >
                <option value="AUTO">Tự động (PCCC → chống cháy)</option>
                <option value="OFF">Busway thường</option>
                <option value="ON">Chống cháy (Fire Rated)</option>
              </select>
            ) : (
            <select
              value={cable.insulation}
              onChange={(e) =>
                onChange({
                  ...cable,
                  insulation: e.target.value as 'XLPE' | 'PVC',
                })
              }
              className="px-2 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
            >
              <option value="XLPE">XLPE</option>
              <option value="PVC">PVC</option>
            </select>
            )}
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">
            Chiều dài tuyến L (m)
          </label>
          <input
            type="number"
            min={1}
            max={2000}
            step={1}
            value={cable.lengthM}
            onChange={(e) =>
              onChange({
                ...cable,
                lengthM: Math.max(1, Number(e.target.value) || 1),
              })
            }
            className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
          />
        </div>
      </div>

      {!isBw && <div>
        <label className="block text-[11px] font-medium text-slate-500 mb-1">
          Phương pháp lắp đặt
        </label>
        <select
          value={cable.method}
          onChange={(e) =>
            onChange({
              ...cable,
              method: e.target.value as InstallationMethod,
            })
          }
          className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
        >
          {Object.entries(INSTALLATION_METHOD_LABELS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
      </div>}

      <div className="grid grid-cols-2 gap-2.5">
        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">
            Nhiệt độ môi trường (°C)
          </label>
          <input
            type="number"
            min={15}
            max={55}
            step={5}
            value={cable.ambientTempC}
            onChange={(e) =>
              onChange({
                ...cable,
                ambientTempC: Math.max(15, Math.min(55, Number(e.target.value) || 30)),
              })
            }
            className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
          />
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">
            Số mạch đi chung (K2)
          </label>
          <input
            type="number"
            min={1}
            max={6}
            step={1}
            value={cable.groupingCircuits}
            onChange={(e) =>
              onChange({
                ...cable,
                groupingCircuits: Math.max(1, Math.min(6, Number(e.target.value) || 1)),
              })
            }
            className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
          />
        </div>
      </div>

      {isBw ? (
        !cable.autoSelect && (
          <div className="p-2.5 bg-slate-50 border border-slate-200 rounded">
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Cấp dòng busway (A)</label>
            <select
              value={cable.buswayRatingA ?? BUSWAY_CATALOG[0].ratedA}
              onChange={(e) => onChange({ ...cable, buswayRatingA: Number(e.target.value) })}
              className="w-full px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded"
            >
              {BUSWAY_CATALOG.map((b) => (
                <option key={b.ratedA} value={b.ratedA}>
                  {b.ratedA} A · Icw {b.icwKa} kA · R{' '}
                  {cable.material === 'Al' ? Number((b.rCuMOhmM * 1.6).toFixed(3)) : b.rCuMOhmM} mΩ/m ({cable.material})
                </option>
              ))}
            </select>
          </div>
        )
      ) : cable.autoSelect ? (
        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">
            Số sợi cáp / pha (phần mềm tự tính tiết diện mm²)
          </label>
          <select
            value={cable.preferredRuns || 0}
            onChange={(e) => {
              const val = Number(e.target.value) || 0;
              onChange({
                ...cable,
                preferredRuns: val,
                manualRuns: val >= 1 ? val : cable.manualRuns,
              });
            }}
            className="w-full px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
          >
            <option value={0}>Tự động tối ưu (ưu tiên 1 sợi/pha trước)</option>
            <option value={1}>1 sợi / pha</option>
            <option value={2}>2 sợi / pha (chạy song song)</option>
            <option value={3}>3 sợi / pha (chạy song song)</option>
            <option value={4}>4 sợi / pha (chạy song song)</option>
            <option value={5}>5 sợi / pha (chạy song song)</option>
            <option value={6}>6 sợi / pha (chạy song song)</option>
            <option value={8}>8 sợi / pha (chạy song song)</option>
          </select>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2.5 p-2.5 bg-slate-50 border border-slate-200 rounded">
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              Tiết diện thủ công (mm²)
            </label>
            <select
              value={cable.manualSectionMm2}
              onChange={(e) =>
                onChange({ ...cable, manualSectionMm2: Number(e.target.value) })
              }
              className="w-full px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded"
            >
              {CABLE_TABLE.map((r) => (
                <option key={r.sectionMm2} value={r.sectionMm2}>
                  {r.sectionMm2} mm²
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              Số sợi / pha
            </label>
            <input
              type="number"
              min={1}
              max={10}
              value={cable.manualRuns}
              onChange={(e) =>
                onChange({
                  ...cable,
                  manualRuns: Math.max(1, Math.min(10, Number(e.target.value) || 1)),
                })
              }
              className="w-full px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded"
            />
          </div>
        </div>
      )}

      {/* Raceway Sizing Block: HDPE Underground Conduit / Cable Tray */}
      {!isBw && <div className="p-2.5 bg-slate-50/80 border border-slate-200 rounded space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-slate-800">
            Ống HDPE ngầm / Thang cáp (TCVN 9207)
          </span>
          {resolvedKind !== 'NONE' && (
            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={rw.autoSelect !== false}
                onChange={(e) => updateRw({ autoSelect: e.target.checked })}
                className="rounded border-slate-300 text-red-700 focus:ring-red-600"
              />
              <span>Tự chọn cỡ</span>
            </label>
          )}
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">
            Loại ống bảo vệ / giá đỡ
          </label>
          <select
            value={rw.type}
            onChange={(e) => {
              const nextType = e.target.value as RacewayType;
              updateRw({ type: nextType, manualSizeMm: undefined });
            }}
            className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
          >
            {Object.entries(RACEWAY_TYPE_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl}
              </option>
            ))}
          </select>
        </div>

        {(resolvedKind === 'HDPE' || resolvedKind === 'UPVC_CONDUIT') && (
          <div className={`grid ${rw.autoSelect !== false ? 'grid-cols-1' : 'grid-cols-2'} gap-2`}>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                Số sợi cáp / 1 ống
              </label>
              <select
                value={rw.cablesPerConduit || 1}
                onChange={(e) =>
                  updateRw({ cablesPerConduit: Math.max(1, Number(e.target.value) || 1) })
                }
                className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded"
              >
                <option value={1}>1 sợi / ống (khuyến nghị)</option>
                <option value={2}>2 sợi / ống (đầy ≤31%)</option>
                <option value={3}>3 sợi / ống (đầy ≤40%)</option>
                <option value={4}>4 sợi / ống (đầy ≤40%)</option>
              </select>
            </div>
            {rw.autoSelect === false && (
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Cỡ ống {resolvedKind === 'HDPE' ? 'HDPE' : 'uPVC'}
                </label>
                <select
                  value={rw.manualSizeMm ?? racewayCalc?.nominalSizeMm ?? conduitCatalog[2].dnMm}
                  onChange={(e) => updateRw({ manualSizeMm: Number(e.target.value) })}
                  className="w-full px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded"
                >
                  {conduitCatalog.map((c) => (
                    <option key={c.dnMm} value={c.dnMm}>
                      {resolvedKind === 'HDPE'
                        ? `HDPE Ø${c.dnMm}/${c.idMm}mm`
                        : `uPVC Ø${c.dnMm} (ID ${c.idMm}mm)`}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        )}

        {resolvedKind === 'CABLE_TRAY' && (
          <>
            <div className="grid grid-cols-2 gap-2 items-end">
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Dự phòng thang cáp (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={60}
                  step={5}
                  value={rw.sparePercent ?? 25}
                  onChange={(e) =>
                    updateRw({
                      sparePercent: Math.max(0, Math.min(60, Number(e.target.value) || 0)),
                    })
                  }
                  className="w-full px-2 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded"
                />
              </div>
              <label className="flex items-center gap-1.5 pb-1.5 text-[11px] text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rw.singleLayerOnTray !== false}
                  onChange={(e) => updateRw({ singleLayerOnTray: e.target.checked })}
                  className="rounded border-slate-300 text-red-700"
                />
                <span>Rải 1 lớp tản nhiệt</span>
              </label>
            </div>
            {rw.autoSelect === false && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Rộng thang (mm)
                  </label>
                  <select
                    value={rw.manualSizeMm ?? racewayCalc?.nominalSizeMm ?? 200}
                    onChange={(e) => updateRw({ manualSizeMm: Number(e.target.value) })}
                    className="w-full px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded"
                  >
                    {CABLE_TRAY_WIDTHS_MM.map((w) => (
                      <option key={w} value={w}>
                        W = {w} mm
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Cao thành (mm)
                  </label>
                  <select
                    value={rw.trayHeightMm ?? racewayCalc?.innerOrHeightMm ?? 50}
                    onChange={(e) =>
                      updateRw({ trayHeightMm: Number(e.target.value) as 50 | 75 | 100 })
                    }
                    className="w-full px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded"
                  >
                    {CABLE_TRAY_HEIGHTS_MM.map((h) => (
                      <option key={h} value={h}>
                        H = {h} mm
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </>
        )}

        {racewayCalc && (
          <div className="flex items-center justify-between pt-1.5 border-t border-slate-200/80 text-[11px]">
            <span className="text-slate-500">
              {racewayCalc.kind === 'NONE'
                ? `OD cáp ${racewayCalc.cableOdMm}mm`
                : `OD=${racewayCalc.cableOdMm}mm · Đầy ${racewayCalc.fillPercent}%`}
            </span>
            <span
              className={`font-mono font-semibold ${
                racewayCalc.status === 'FAIL'
                  ? 'text-rose-700'
                  : racewayCalc.status === 'WARNING'
                    ? 'text-amber-700'
                    : 'text-slate-900'
              }`}
            >
              {racewayCalc.sizeLabel}
            </span>
          </div>
        )}
      </div>}
    </div>
  );
  };

  // 1. TRANSFORMER INSPECTOR
  if (selection.type === 'TRANSFORMER') {
    const subIdx = Math.max(
      0,
      substations.findIndex((s) => s.id === selection.substationId)
    );
    const sub = substations[subIdx];
    const subCalc = calc.substations[subIdx];
    const tr = sub.transformer;
    const trCalc = subCalc.transformer;
    const catalog = TRANSFORMER_CATALOG[tr.type];

    const updateThisSub = (
      updater: (curr: typeof sub) => typeof sub
    ) => {
      onUpdateProject((p) => ({
        ...p,
        substations: updateSubstationById(
          ensureProjectSubstations(p),
          sub.id,
          updater
        ),
      }));
    };

    return (
      <aside className="no-print w-80 xl:w-96 bg-white border-l border-slate-200 flex flex-col shrink-0 h-full overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-xs font-bold text-red-700">
                {sub.code}
              </span>
              <h3 className="text-sm font-semibold text-slate-900 truncate">
                Máy biến áp 22/0.4kV
              </h3>
            </div>
            <p className="text-xs text-slate-500">
              Cấp nguồn cho {sub.msbs.length} tủ tổng MSB
            </p>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1 text-slate-400 hover:text-slate-700 rounded shrink-0"
              aria-label="Đóng bảng thông số"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <div className="flex items-center justify-between py-2 px-3 bg-slate-50 border border-slate-200 rounded">
            <span className="text-xs font-medium text-slate-600">
              Trạng thái vận hành
            </span>
            <StatusText status={trCalc.status} />
          </div>

          {renderIssueList(
            [
              ...trCalc.issues,
              ...(sub.msbs.length === 1 ? trCalc.feederResult.raceway.issues : []),
            ],
            {
              substationId: sub.id,
              nodeId: sub.msbs.length === 1 ? sub.msbs[0].rootMsb.id : undefined,
            }
          )}

          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Mã trạm
                </label>
                <input
                  type="text"
                  value={sub.code}
                  onChange={(e) =>
                    updateThisSub((s) => ({ ...s, code: e.target.value }))
                  }
                  className="w-full px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Tên máy biến áp
                </label>
                <input
                  type="text"
                  value={tr.name}
                  onChange={(e) =>
                    updateThisSub((s) => ({
                      ...s,
                      name: e.target.value,
                      transformer: { ...s.transformer, name: e.target.value },
                    }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Loại MBA
                </label>
                <select
                  value={tr.type}
                  onChange={(e) => {
                    const nextType = e.target.value as 'OIL' | 'DRY';
                    const spec = lookupTransformerSpec(nextType, tr.kva);
                    updateThisSub((s) => ({
                      ...s,
                      transformer: {
                        ...s.transformer,
                        type: nextType,
                        kva: spec.kva,
                        ukPercent: spec.ukPercent,
                        p0Watts: spec.p0Watts,
                        pkWatts: spec.pkWatts,
                        name: `${s.code} (${nextType === 'DRY' ? 'Khô' : 'Dầu'}) — ${spec.kva}kVA 22/0.4kV`,
                      },
                    }));
                  }}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
                >
                  <option value="OIL">MBA Dầu (ONAN)</option>
                  <option value="DRY">MBA Khô (Cast Resin)</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Công suất S_đm (kVA)
                </label>
                <select
                  value={tr.kva}
                  onChange={(e) => {
                    const nextKva = Number(e.target.value);
                    const spec = lookupTransformerSpec(tr.type, nextKva);
                    updateThisSub((s) => ({
                      ...s,
                      transformer: {
                        ...s.transformer,
                        kva: spec.kva,
                        ukPercent: spec.ukPercent,
                        p0Watts: spec.p0Watts,
                        pkWatts: spec.pkWatts,
                        name: `${s.code} (${tr.type === 'DRY' ? 'Khô' : 'Dầu'}) — ${spec.kva}kVA 22/0.4kV`,
                      },
                    }));
                  }}
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
                >
                  {catalog.map((c) => (
                    <option key={c.kva} value={c.kva}>
                      {c.kva} kVA
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Điện áp ngắn mạch uk (%)
                </label>
                <input
                  type="number"
                  min={2}
                  max={10}
                  step={0.1}
                  value={tr.ukPercent}
                  onChange={(e) =>
                    updateThisSub((s) => ({
                      ...s,
                      transformer: {
                        ...s.transformer,
                        ukPercent: Math.max(2, Number(e.target.value) || 4),
                      },
                    }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  SkQ lưới 22kV (MVA)
                </label>
                <input
                  type="number"
                  min={50}
                  max={1500}
                  step={50}
                  value={tr.gridShortCircuitMva}
                  onChange={(e) =>
                    updateThisSub((s) => ({
                      ...s,
                      transformer: {
                        ...s.transformer,
                        gridShortCircuitMva: Math.max(50, Number(e.target.value) || 250),
                      },
                    }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
                />
              </div>
            </div>
          </div>

          {sub.msbs.length === 1 ? (
            renderCableFields(
              tr.feederCable,
              (nextCable) =>
                updateThisSub((s) => ({
                  ...s,
                  transformer: { ...s.transformer, feederCable: nextCable },
                  msbs: [
                    {
                      ...s.msbs[0],
                      rootMsb: { ...s.msbs[0].rootMsb, cable: nextCable },
                    },
                  ],
                })),
              `Cáp tổng ${sub.code} → ${sub.msbs[0].rootMsb.code}`,
              trCalc.feederResult.raceway
            )
          ) : (
            <div className="pt-3 border-t border-slate-200 space-y-2">
              <div className="text-xs font-semibold text-slate-800">
                Xuất tuyến đến {sub.msbs.length} tủ MSB (chọn từng tủ để sửa cáp/CB):
              </div>
              <div className="space-y-1.5">
                {subCalc.msbs.map((mCalc) => (
                  <button
                    key={mCalc.msbId}
                    type="button"
                    onClick={() =>
                      onSelectTarget?.({ type: 'NODE', nodeId: mCalc.msbId })
                    }
                    className="w-full p-2 text-left bg-slate-50 hover:bg-red-50/70 border border-slate-200 rounded transition-colors"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono font-bold text-red-700">
                        {mCalc.msbCode}
                      </span>
                      <span className="font-mono text-slate-700">
                        {mCalc.feederResult.activePowerKw}kW · {mCalc.feederResult.designCurrentA}A
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 mt-0.5 truncate">
                      {mCalc.feederResult.cableLabel} · {mCalc.feederResult.breakerLabel}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Readout Summary */}
          <div className="pt-3 border-t border-slate-200 space-y-1.5 text-xs">
            <h4 className="font-semibold text-slate-800 mb-2">
              Kết quả tại đầu cực 0.4kV ({sub.code})
            </h4>
            <div className="flex justify-between">
              <span className="text-slate-500">Dòng định mức MBA (In)</span>
              <span className="font-mono tabular-nums font-medium">
                {trCalc.ratedCurrentA} A
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Mang tải sau bù</span>
              <span className="font-mono tabular-nums font-medium">
                {trCalc.loadingPercentAfter}% ({trCalc.loadAfterKva} kVA)
              </span>
            </div>
            {trCalc.modeLoads && (
              <div className="py-1.5">
                <div className="text-slate-500 mb-1">
                  Tải theo chế độ vận hành
                  {trCalc.governingMode ? ` — MBA chọn theo: ${OPERATING_MODE_LABELS[trCalc.governingMode].split(' (')[0]}` : ''}
                </div>
                <ModeLoadTable
                  modeLoads={trCalc.modeLoads}
                  transformerKva={sub.transformer.kva}
                  generators={subCalc.msbs.map((m) => m.generator)}
                  governingMode={trCalc.governingMode}
                  transformerDesignKva={trCalc.designKva}
                  reservePercent={trCalc.devReservePercent}
                  fireKeepsEssential={trCalc.fireKeepsEssential}
                />
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-slate-500">Ngắn mạch 3 pha Ik3</span>
              <span className="font-mono tabular-nums font-medium">
                {trCalc.ik3SecondaryKa} kA
              </span>
            </div>
            {sub.msbs.length === 1 && (
              <>
                <div className="flex justify-between">
                  <span className="text-slate-500">Cáp tổng MBA → MSB</span>
                  <span className="font-mono tabular-nums font-medium">
                    {trCalc.feederResult.cableLabel}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Ống / Thang cáp tổng</span>
                  <span className="font-mono tabular-nums font-medium">
                    {trCalc.feederResult.raceway.sizeLabel}
                    {trCalc.feederResult.raceway.kind !== 'NONE'
                      ? ` (${trCalc.feederResult.raceway.fillPercent}%)`
                      : ''}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">ACB / MCCB Tổng</span>
                  <span className="font-mono tabular-nums font-medium">
                    {trCalc.feederResult.breakerLabel}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Model đóng cắt tổng</span>
                  <span className="font-medium text-blue-700">
                    {trCalc.feederResult.breakerBrandLabel} · {trCalc.feederResult.equipmentSeries}
                  </span>
                </div>
              </>
            )}
          </div>
        </div>
      </aside>
    );
  }

  // 2. CAPACITOR BANK INSPECTOR
  if (selection.type === 'CAPACITOR') {
    const sub =
      substations.find((s) => s.id === selection.substationId) || substations[0];
    const msbUnit =
      sub.msbs.find((m) => m.id === selection.msbId) || sub.msbs[0];
    const msbCalc = calc.msbsById[msbUnit.id] || calc.substations[0].msbs[0];
    const cap = msbUnit.capacitor;
    const capCalc = msbCalc.capacitor;

    const updateThisCap = (updater: (c: typeof cap) => typeof cap) => {
      onUpdateProject((p) => ({
        ...p,
        substations: updateMsbById(
          ensureProjectSubstations(p),
          sub.id,
          msbUnit.id,
          (m) => ({ ...m, capacitor: updater(m.capacitor) })
        ),
      }));
    };

    return (
      <aside className="no-print w-80 xl:w-96 bg-white border-l border-slate-200 flex flex-col shrink-0 h-full overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Tủ bù công suất phản kháng
            </h3>
            <p className="text-xs text-slate-500">
              {sub.code} · Thanh cái {msbUnit.rootMsb.code}
            </p>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1 text-slate-400 hover:text-slate-700 rounded"
              aria-label="Đóng"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <label className="flex items-center justify-between p-3 bg-slate-50 border border-slate-200 rounded cursor-pointer">
            <span className="text-xs font-semibold text-slate-800">
              Kích hoạt tủ bù tự động (PFC)
            </span>
            <input
              type="checkbox"
              checked={cap.enabled}
              onChange={(e) =>
                updateThisCap((c) => ({ ...c, enabled: e.target.checked }))
              }
              className="rounded border-slate-300 text-red-700 focus:ring-red-600"
            />
          </label>

          <div className="space-y-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                Hệ số công suất mục tiêu (cos φ)
              </label>
              <input
                type="number"
                min={0.88}
                max={0.99}
                step={0.01}
                value={cap.targetCosPhi}
                onChange={(e) =>
                  updateThisCap((c) => ({
                    ...c,
                    targetCosPhi: Math.min(0.99, Math.max(0.85, Number(e.target.value) || 0.95)),
                  }))
                }
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Dung lượng mỗi cấp (kVAr)
                </label>
                <select
                  value={cap.stepSizeKvar}
                  onChange={(e) =>
                    updateThisCap((c) => ({
                      ...c,
                      stepSizeKvar: Number(e.target.value),
                    }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded"
                >
                  {CAPACITOR_STEP_SIZES.map((s) => (
                    <option key={s} value={s}>
                      {s} kVAr
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Số cấp (0 = Tự động)
                </label>
                <input
                  type="number"
                  min={0}
                  max={16}
                  value={cap.manualSteps ?? 0}
                  onChange={(e) =>
                    updateThisCap((c) => ({
                      ...c,
                      manualSteps: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                Cuộn kháng lọc sóng hài (Detuned Reactor)
              </label>
              <select
                value={cap.detunedReactor}
                onChange={(e) =>
                  updateThisCap((c) => ({
                    ...c,
                    detunedReactor: e.target.value as 'NONE' | '7_PERCENT' | '14_PERCENT',
                  }))
                }
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded"
              >
                <option value="NONE">Không cuộn kháng (lưới sạch)</option>
                <option value="7_PERCENT">Cuộn kháng 7% (lọc bậc 5, 189Hz)</option>
                <option value="14_PERCENT">Cuộn kháng 14% (lọc bậc 3, 134Hz)</option>
              </select>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-200 space-y-1.5 text-xs">
            <h4 className="font-semibold text-slate-800 mb-2">
              Kết quả chọn thiết bị tủ bù ({msbUnit.rootMsb.code})
            </h4>
            <div className="flex justify-between">
              <span className="text-slate-500">Qb tính toán yêu cầu</span>
              <span className="font-mono tabular-nums font-medium">
                {capCalc.requiredKvar} kVAr
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Cấu hình lắp đặt</span>
              <span className="font-mono tabular-nums font-medium">
                {capCalc.recommendedSteps} × {capCalc.stepSizeKvar} ={' '}
                {capCalc.installedKvar} kVAr
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">cos φ trước → sau bù</span>
              <span className="font-mono tabular-nums font-medium">
                {capCalc.cosPhiBefore} → {capCalc.cosPhiAfter}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">MCCB tổng tủ bù</span>
              <span className="font-mono tabular-nums font-medium">
                {capCalc.breakerInA}A ({capCalc.breakerIcuKa}kA)
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Quy định EVN (≥ 0.90)</span>
              <span
                className={`font-medium ${
                  capCalc.evnCompliant ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {capCalc.evnCompliant ? '● Không bị phạt' : '✖ Dưới 0.90'}
              </span>
            </div>
          </div>
        </div>
      </aside>
    );
  }

  // 2B. GENERATOR & SYNC PANEL INSPECTOR
  if (selection.type === 'GENERATOR') {
    const sub =
      substations.find((s) => s.id === selection.substationId) || substations[0];
    const msbUnit =
      sub.msbs.find((m) => m.id === selection.msbId) || sub.msbs[0];
    const msbCalc = calc.msbsById[msbUnit.id] || calc.substations[0].msbs[0];
    const gen = msbUnit.generator;
    const genCalc = msbCalc.generator;

    const updateThisGen = (updater: (g: typeof gen) => typeof gen) => {
      onUpdateProject((p) => ({
        ...p,
        substations: updateMsbById(
          ensureProjectSubstations(p),
          sub.id,
          msbUnit.id,
          (m) => ({ ...m, generator: updater(m.generator) })
        ),
      }));
    };

    /** Cấu hình cáp MPĐ hiện hành (giá trị mặc định khớp với bộ tính khi chưa cấu hình) */
    const genCable: CableInput = {
      material: 'Cu',
      insulation: 'XLPE',
      method: 'E',
      ambientTempC: 35,
      groupingCircuits: gen.unitCount > 1 ? 2 : 1,
      autoSelect: true,
      manualSectionMm2: genCalc.unitCable?.selectedSectionMm2 ?? 240,
      manualRuns: genCalc.unitCable?.selectedRuns ?? 1,
      ...gen.cable,
      lengthM: gen.cableLengthM,
    };
    const updateGenCable = (patch: Partial<CableInput>) =>
      updateThisGen((g) => ({ ...g, cable: { ...genCable, ...g.cable, ...patch } }));

    return (
      <aside className="no-print w-80 xl:w-96 bg-white border-l border-slate-200 flex flex-col shrink-0 h-full overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Máy phát điện & Tủ hòa / ATS
            </h3>
            <p className="text-xs text-slate-500">
              {sub.code} · Cấp nguồn dự phòng cho {msbUnit.rootMsb.code}
            </p>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1 text-slate-400 hover:text-slate-700 rounded"
              aria-label="Đóng"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <label className="flex items-center justify-between p-3 bg-slate-50 border border-slate-200 rounded cursor-pointer">
            <span className="text-xs font-semibold text-slate-800">
              Trang bị Máy phát điện cho {msbUnit.rootMsb.code}
            </span>
            <input
              type="checkbox"
              checked={gen.enabled}
              onChange={(e) =>
                updateThisGen((g) => ({ ...g, enabled: e.target.checked }))
              }
              className="rounded border-slate-300 text-red-700 focus:ring-red-600"
            />
          </label>

          {genCalc.enabled && (
            <>
              <div className="flex items-center justify-between py-2 px-3 bg-slate-50 border border-slate-200 rounded">
                <span className="text-xs font-medium text-slate-600">
                  Trạng thái chọn máy phát
                </span>
                <StatusText status={genCalc.status} />
              </div>

              {renderIssueList(genCalc.issues, {
                substationId: sub.id,
                msbId: msbUnit.id,
              })}

              <div className="space-y-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Chế độ cấp tải khi mất điện lưới
                  </label>
                  <select
                    value={gen.operationMode}
                    onChange={(e) =>
                      updateThisGen((g) => ({
                        ...g,
                        operationMode: e.target.value as GeneratorOperationMode,
                      }))
                    }
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
                  >
                    <option value="PRIORITY_ONLY">
                      Chỉ cấp tải ưu tiên & PCCC của {msbUnit.rootMsb.code}
                    </option>
                    <option value="ALL_LOADS" disabled={gen.priorityBusSplit === true}>
                      Cấp 100% toàn bộ tải của {msbUnit.rootMsb.code} (chỉ khi CĐT yêu cầu — dư công suất)
                    </option>
                  </select>
                </div>

                {/* Tách thanh cái ưu tiên + ACB liên lạc (bus coupler) */}
                <div className="p-2.5 bg-slate-50 border border-slate-200 rounded space-y-2">
                  <label className="flex items-start justify-between gap-2 cursor-pointer">
                    <div>
                      <div className="text-xs font-semibold text-slate-800">
                        Tách thanh cái ưu tiên + ACB liên lạc
                      </div>
                      <div className="text-[11px] text-slate-500 leading-snug">
                        Thanh cái {msbUnit.rootMsb.code} chia 2 phân đoạn: ưu tiên (ACB MBA + ACB MPĐ) và không ưu tiên
                        (nối qua ACB liên lạc). Có lưới: ACB liên lạc đóng; mất lưới (MPĐ chạy) hoặc báo cháy: ACB liên
                        lạc mở. Tủ tích "Phụ tải ưu tiên" tự chuyển sang phân đoạn ưu tiên.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={gen.priorityBusSplit === true}
                      onChange={(e) =>
                        updateThisGen((g) => ({
                          ...g,
                          priorityBusSplit: e.target.checked,
                          ...(e.target.checked ? { operationMode: 'PRIORITY_ONLY' as GeneratorOperationMode } : {}),
                        }))
                      }
                      className="mt-0.5 rounded border-slate-300 text-red-700 focus:ring-red-600"
                    />
                  </label>
                  {genCalc.busCoupler && !genCalc.fireCoupler?.merged && (
                    <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11px] font-mono text-slate-700 pt-1.5 border-t border-slate-200">
                      <span className="text-slate-500 font-sans">ACB liên lạc</span>
                      <span className="text-right font-semibold">
                        {genCalc.busCoupler.breakerFrameA}AF/{genCalc.busCoupler.breakerInA}AT · {genCalc.busCoupler.breakerIcuKa}kA
                      </span>
                      <span className="text-slate-500 font-sans">Phân đoạn ưu tiên</span>
                      <span className="text-right">
                        {genCalc.busCoupler.priorityKw} kW · {genCalc.busCoupler.priorityCurrentA} A
                      </span>
                      <span className="text-slate-500 font-sans">Phân đoạn không ưu tiên</span>
                      <span className="text-right">
                        {genCalc.busCoupler.nonPriorityKw} kW · {genCalc.busCoupler.nonPriorityCurrentA} A
                      </span>
                      <span className="text-slate-500 font-sans">Lộ ưu tiên</span>
                      <span className="text-right truncate" title={genCalc.busCoupler.priorityLineCodes.join(', ')}>
                        {genCalc.busCoupler.priorityLineCodes.length > 0
                          ? genCalc.busCoupler.priorityLineCodes.join(', ')
                          : '—'}
                      </span>
                    </div>
                  )}
                  {gen.priorityBusSplit === true && (
                    <label className="flex items-start justify-between gap-2 cursor-pointer pt-1.5 border-t border-slate-200">
                      <div>
                        <div className="text-xs font-semibold text-slate-800">
                          Tách thêm phân đoạn PCCC + ACB.4 cắt khi cháy
                        </div>
                        <div className="text-[11px] text-slate-500 leading-snug">
                          ACB MBA + ACB MPĐ + lộ có tải PCCC nằm giữa; lộ chỉ có tải ưu tiên nối qua ACB.4 (cuộn cắt ST).
                          Báo cháy: ACB.4 mở — nguồn chỉ cấp đúng tải PCCC; lộ ưu tiên không cần ST riêng. MSB không có lộ
                          không ưu tiên: tự gộp còn 1 ACB liên lạc (lộ ưu tiên sang phía tủ bù), không cần ACB.4.
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={gen.fireBusSplit === true}
                        onChange={(e) => updateThisGen((g) => ({ ...g, fireBusSplit: e.target.checked }))}
                        className="mt-0.5 rounded border-slate-300 text-red-700 focus:ring-red-600"
                      />
                    </label>
                  )}
                  {gen.priorityBusSplit === true && genCalc.fireCoupler && (
                    <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11px] font-mono text-slate-700">
                      <span className="text-slate-500 font-sans">
                        {genCalc.fireCoupler.merged ? 'ACB.3 liên lạc (cắt khi cháy)' : 'ACB.4 (cắt khi cháy)'}
                      </span>
                      <span className="text-right font-semibold">
                        {genCalc.fireCoupler.breakerFrameA}AF/{genCalc.fireCoupler.breakerInA}AT · {genCalc.fireCoupler.breakerIcuKa}kA
                      </span>
                      <span className="text-slate-500 font-sans">Phân đoạn ưu tiên</span>
                      <span className="text-right">
                        {genCalc.fireCoupler.priorityKw} kW · {genCalc.fireCoupler.priorityCurrentA} A
                      </span>
                      <span className="text-slate-500 font-sans">Lộ PCCC</span>
                      <span className="text-right truncate" title={genCalc.fireCoupler.fireLineCodes.join(', ')}>
                        {genCalc.fireCoupler.fireLineCodes.join(', ') || '—'}
                      </span>
                      <span className="text-slate-500 font-sans">
                        {genCalc.fireCoupler.merged ? 'Lộ ưu tiên (phía tủ bù)' : 'Lộ ưu tiên (sau ACB.4)'}
                      </span>
                      <span className="text-right truncate" title={genCalc.fireCoupler.priorityLineCodes.join(', ')}>
                        {genCalc.fireCoupler.priorityLineCodes.join(', ') || '—'}
                      </span>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">
                      Số tổ máy phát
                    </label>
                    <select
                      value={gen.unitCount}
                      onChange={(e) =>
                        updateThisGen((g) => ({
                          ...g,
                          unitCount: Number(e.target.value),
                        }))
                      }
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
                    >
                      <option value={1}>1 tổ máy (Độc lập)</option>
                      <option value={2}>2 tổ máy (Tủ hòa ĐB)</option>
                      <option value={3}>3 tổ máy (Tủ hòa ĐB)</option>
                      <option value={4}>4 tổ máy (Tủ hòa ĐB)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">
                      Chuyển nguồn ATS
                    </label>
                    <select
                      value={gen.atsInterlockType}
                      onChange={(e) =>
                        updateThisGen((g) => ({
                          ...g,
                          atsInterlockType: e.target.value as AtsInterlockType,
                        }))
                      }
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded"
                    >
                      {Object.entries(ATS_INTERLOCK_LABELS).map(([k, lbl]) => (
                        <option key={k} value={k}>
                          {lbl}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Relay bảo vệ đầu vào MPĐ (bản vẽ)
                  </label>
                  <select
                    value={gen.incomerRelays ?? 'BOTH'}
                    onChange={(e) =>
                      updateThisGen((g) => ({ ...g, incomerRelays: e.target.value as ProtectionRelaySet }))
                    }
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded"
                  >
                    {Object.entries(PROTECTION_RELAY_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>

                {genCalc.requiresSyncPanel && (
                  <div className="p-2.5 bg-red-50/70 border border-red-200 rounded space-y-2">
                    <div className="text-[11px] font-semibold text-red-900">
                      Cấu hình ≥ 2 tổ máy: Tự động trang bị Tủ hòa đồng bộ
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        Mã Tủ hòa đồng bộ
                      </label>
                      <input
                        type="text"
                        value={gen.syncPanelCode}
                        onChange={(e) =>
                          updateThisGen((g) => ({
                            ...g,
                            syncPanelCode: e.target.value,
                          }))
                        }
                        className="w-full px-2 py-1 text-xs font-mono bg-white border border-slate-300 rounded"
                      />
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between pt-1">
                  <span className="text-xs font-semibold text-slate-800">
                    Công suất 1 tổ máy (kVA)
                  </span>
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={gen.autoSelect}
                      onChange={(e) =>
                        updateThisGen((g) => ({ ...g, autoSelect: e.target.checked }))
                      }
                      className="rounded border-slate-300 text-red-700"
                    />
                    <span>Tự chọn tối ưu</span>
                  </label>
                </div>

                <select
                  disabled={gen.autoSelect}
                  value={genCalc.unitKva}
                  onChange={(e) =>
                    updateThisGen((g) => ({
                      ...g,
                      unitKva: Number(e.target.value),
                    }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded disabled:bg-slate-100 disabled:text-slate-600"
                >
                  {GENERATOR_RATINGS_KVA.map((kva) => (
                    <option key={kva} value={kva}>
                      {kva} kVA / tổ ({(kva * gen.powerFactor).toFixed(0)} kW)
                    </option>
                  ))}
                </select>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">
                      cos φ MPĐ
                    </label>
                    <input
                      type="number"
                      min={0.7}
                      max={0.95}
                      step={0.05}
                      value={gen.powerFactor}
                      onChange={(e) =>
                        updateThisGen((g) => ({
                          ...g,
                          powerFactor: Math.min(0.95, Math.max(0.7, Number(e.target.value) || 0.8)),
                        }))
                      }
                      className="w-full px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">
                      X''d (%)
                    </label>
                    <input
                      type="number"
                      min={8}
                      max={30}
                      step={1}
                      value={gen.xdPrimePercent}
                      onChange={(e) =>
                        updateThisGen((g) => ({
                          ...g,
                          xdPrimePercent: Math.min(30, Math.max(8, Number(e.target.value) || 15)),
                        }))
                      }
                      className="w-full px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">
                      Cáp L (m)
                    </label>
                    <input
                      type="number"
                      min={3}
                      max={200}
                      step={1}
                      value={gen.cableLengthM}
                      onChange={(e) =>
                        updateThisGen((g) => ({
                          ...g,
                          cableLengthM: Math.max(3, Number(e.target.value) || 18),
                        }))
                      }
                      className="w-full px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded"
                    />
                  </div>
                </div>

                {/* Dây dẫn MPĐ: cáp hoặc busway (tự chọn cỡ theo In CB, Icw, sụt áp) */}
                {!calc.sharedSync?.outputs.some((o) => o.msbId === msbUnit.id) && (
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">Dẫn điện MPĐ → ATS / tủ hòa</label>
                    <select
                      value={gen.unitConductor ?? 'CABLE'}
                      onChange={(e) => updateThisGen((g) => ({ ...g, unitConductor: e.target.value as 'CABLE' | 'BUSWAY' }))}
                      className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded"
                    >
                      <option value="CABLE">Cáp</option>
                      <option value="BUSWAY">Busway</option>
                    </select>
                  </div>
                  {gen.unitCount >= 2 && (<div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">Dẫn điện tủ hòa → ATS</label>
                    <select
                      value={gen.syncConductor ?? 'CABLE'}
                      onChange={(e) => updateThisGen((g) => ({ ...g, syncConductor: e.target.value as 'CABLE' | 'BUSWAY' }))}
                      className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded"
                    >
                      <option value="CABLE">Cáp</option>
                      <option value="BUSWAY">Busway</option>
                    </select>
                  </div>)}
                </div>
                )}

                {/* Bảo vệ ngắn mạch khi chạy MPĐ: bộ cắt CB & kích từ */}
                <div className="mt-3 grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">Bộ cắt CB MPĐ</label>
                    <select
                      value={gen.breakerTripUnit ?? 'TM'}
                      onChange={(e) =>
                        updateThisGen((g) => ({
                          ...g,
                          breakerTripUnit: e.target.value as 'TM' | 'LSI',
                          lsiIsdMultiple: g.lsiIsdMultiple ?? 2.5,
                        }))
                      }
                      className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded"
                    >
                      <option value="TM">Nhiệt-từ (TM)</option>
                      <option value="LSI">Điện tử LSI</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">Isd (×In)</label>
                    <input
                      type="number"
                      min={1.5}
                      max={10}
                      step={0.1}
                      disabled={gen.breakerTripUnit !== 'LSI'}
                      value={gen.lsiIsdMultiple ?? 2.5}
                      onChange={(e) =>
                        updateThisGen((g) => ({
                          ...g,
                          lsiIsdMultiple: Math.min(10, Math.max(1.5, Number(e.target.value) || 2.5)),
                        }))
                      }
                      className="w-full px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded disabled:bg-slate-100 disabled:text-slate-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">Kích từ MPĐ</label>
                    <select
                      value={gen.excitation ?? 'SHUNT'}
                      onChange={(e) =>
                        updateThisGen((g) => ({ ...g, excitation: e.target.value as 'SHUNT' | 'PMG_AREP' }))
                      }
                      className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded"
                    >
                      <option value="SHUNT">Shunt (tự kích)</option>
                      <option value="PMG_AREP">PMG / AREP</option>
                    </select>
                  </div>
                  <p className="col-span-3 text-[10.5px] text-slate-500 leading-snug">
                    Ngắn mạch phía MPĐ nhỏ (≈ Ir/X''d) nên CB nhiệt-từ thường không cắt tức thời. Bộ cắt LSI với Isd ≤ Ik1 min/In
                    đảm bảo cắt; kích từ shunt cần tsd ≈ 0, PMG/AREP (duy trì ~3×Ir) cho phép tsd 0.1–0.3s.
                  </p>
                </div>

                {/* Cấu hình cáp MPĐ → ATS/MSB */}
                <div className="mt-3 pt-3 border-t border-slate-200">
                  <h4 className="text-[11px] font-semibold text-slate-700 mb-2">
                    Cáp máy phát → {genCalc.requiresSyncPanel ? genCalc.syncPanelCode : 'ATS / MSB'}
                  </h4>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">Lõi</label>
                      <select
                        value={genCable.material}
                        onChange={(e) => updateGenCable({ material: e.target.value as ConductorMaterial })}
                        className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded"
                      >
                        <option value="Cu">Đồng (Cu)</option>
                        <option value="Al">Nhôm (Al)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">Cách điện</label>
                      <select
                        value={genCable.insulation}
                        onChange={(e) => updateGenCable({ insulation: e.target.value as 'XLPE' | 'PVC' })}
                        className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded"
                      >
                        <option value="XLPE">XLPE (90°C)</option>
                        <option value="PVC">PVC (70°C)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">Nhiệt độ (°C)</label>
                      <input
                        type="number"
                        min={15}
                        max={55}
                        value={genCable.ambientTempC}
                        onChange={(e) =>
                          updateGenCable({ ambientTempC: Math.min(55, Math.max(15, Number(e.target.value) || 35)) })
                        }
                        className="w-full px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded"
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">Phương pháp lắp đặt</label>
                      <select
                        value={genCable.method}
                        onChange={(e) => updateGenCable({ method: e.target.value as InstallationMethod })}
                        className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded"
                      >
                        {(Object.keys(INSTALLATION_METHOD_LABELS) as InstallationMethod[]).map((m) => (
                          <option key={m} value={m}>
                            {INSTALLATION_METHOD_LABELS[m]}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">ΔU cho phép (%)</label>
                      <input
                        type="number"
                        min={0.5}
                        max={5}
                        step={0.1}
                        value={gen.cableMaxDropPercent ?? 2.5}
                        onChange={(e) =>
                          updateThisGen((g) => ({
                            ...g,
                            cableMaxDropPercent: Math.min(5, Math.max(0.5, Number(e.target.value) || 2.5)),
                          }))
                        }
                        className="w-full px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded"
                      />
                    </div>
                    <label className="col-span-3 flex items-center gap-2 text-[11px] text-slate-700">
                      <input
                        type="checkbox"
                        checked={genCable.autoSelect}
                        onChange={(e) => updateGenCable({ autoSelect: e.target.checked })}
                      />
                      Tự chọn tiết diện & số sợi song song
                    </label>
                    {!genCable.autoSelect && (
                      <>
                        <div className="col-span-2">
                          <label className="block text-[11px] font-medium text-slate-500 mb-1">Tiết diện (mm²)</label>
                          <select
                            value={genCable.manualSectionMm2}
                            onChange={(e) => updateGenCable({ manualSectionMm2: Number(e.target.value) })}
                            className="w-full px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded"
                          >
                            {CABLE_TABLE.map((r) => (
                              <option key={r.sectionMm2} value={r.sectionMm2}>
                                {r.sectionMm2}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-500 mb-1">Số sợi/pha</label>
                          <input
                            type="number"
                            min={1}
                            max={10}
                            value={genCable.manualRuns}
                            onChange={(e) =>
                              updateGenCable({ manualRuns: Math.min(10, Math.max(1, Math.round(Number(e.target.value) || 1))) })
                            }
                            className="w-full px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded"
                          />
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 space-y-1.5 text-xs">
                <h4 className="font-semibold text-slate-800 mb-2">
                  Kết quả tính chọn nguồn dự phòng
                </h4>
                <div className="flex justify-between">
                  <span className="text-slate-500">Tổng công suất MPĐ</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900">
                    {genCalc.unitCount} × {genCalc.unitKva} = {genCalc.totalGenKva} kVA
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Phụ tải chạy MPĐ / Mang tải</span>
                  <span className="font-mono tabular-nums font-medium">
                    {genCalc.requiredKva} kVA ({genCalc.loadingPercent}%)
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Dòng định mức (1 tổ / Tổng)</span>
                  <span className="font-mono tabular-nums font-medium">
                    {genCalc.ratedCurrentPerUnitA}A / {genCalc.totalRatedCurrentA}A
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">CB mỗi tổ máy phát</span>
                  <span className="font-mono tabular-nums font-medium">
                    {genCalc.unitBreakerLabel}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Cáp nhánh MPĐ</span>
                  <span className="font-mono tabular-nums font-medium">
                    {genCalc.unitCableLabel}
                  </span>
                </div>
                {genCalc.unitCable && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Iz / ΔU / Ik1 min / Smin</span>
                    <span className="font-mono tabular-nums font-medium">
                      {genCalc.unitCable.correctedAmpacityA}A ≥ {genCalc.unitBreakerInA}A ·{' '}
                      {genCalc.unitCable.segmentDropPercent}% · {genCalc.unitCable.ik1MinKa}kA ·{' '}
                      {genCalc.unitCable.minThermalSectionMm2}mm²
                    </span>
                  </div>
                )}
                {genCalc.requiresSyncPanel && (
                  <>
                    <div className="flex justify-between">
                      <span className="text-slate-500">CB tổng {genCalc.syncPanelCode}</span>
                      <span className="font-mono tabular-nums font-medium text-red-700">
                        {genCalc.syncBreakerLabel}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Cáp {genCalc.syncPanelCode} → ATS</span>
                      <span className="font-mono tabular-nums font-medium">
                        {genCalc.syncCableLabel}
                      </span>
                    </div>
                  </>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-500">Tủ chuyển nguồn ATS</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900">
                    {genCalc.atsLabel}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Ik3 chế độ máy phát</span>
                  <span className="font-mono tabular-nums font-medium">
                    {genCalc.ik3TotalKa} kA
                  </span>
                </div>
              </div>
            </>
          )}
        </div>
      </aside>
    );
  }

  // 3. NODE (MSB / DB / LOAD) INSPECTOR
  const ctx = locateNodeContext(substations, selection.nodeId);
  const res = calc.nodesById[selection.nodeId];

  if (!ctx || !res) {
    return null;
  }

  const { node, substation, msb } = ctx;
  const msbCalc = node.kind === 'MSB' ? calc.msbsById[msb.id] : undefined;
  const busbarCfg = node.busbar || {
    autoSelect: true,
    manualRatedA: msbCalc?.busbar.ratedCurrentA || 1600,
    material: 'Cu' as ConductorMaterial,
    poles: '3P+N+PE' as const,
  };
  const upsCfg: UpsConfig = node.ups
    ? { ...DEFAULT_UPS_CONFIG, ...node.ups }
    : DEFAULT_UPS_CONFIG;
  const isLoad = node.kind === 'LOAD';
  /** Tủ MDB/DB chưa có phụ tải con: nhập P đặt, Ksd… cho chính tủ (tủ gộp tải) */
  const panelAsLoad = (node.kind === 'MDB' || node.kind === 'DB') && node.children.length === 0;
  const effectiveCable =
    node.kind === 'MSB' && substation.msbs.length === 1
      ? substation.transformer.feederCable
      : node.cable;
  const effectiveBreaker =
    node.kind === 'MSB' && substation.msbs.length === 1
      ? substation.transformer.mainBreaker
      : node.breaker;

  return (
    <aside className="no-print w-80 xl:w-96 bg-white border-l border-slate-200 flex flex-col shrink-0 h-full overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs font-semibold text-red-700">
              {node.code}
            </span>
            <h3 className="text-sm font-semibold text-slate-900 truncate">
              {node.name}
            </h3>
          </div>
          <p className="text-xs text-slate-500">
            {node.kind === 'MSB'
              ? `${substation.code} · Tủ phân phối tổng hạ thế`
              : `${[substation.code, ...findAncestorCodes(msb.rootMsb, node.id)].join(' → ')} · ${
                  node.kind === 'MDB'
                    ? 'Tủ phân phối chính'
                    : node.kind === 'DB'
                      ? 'Tủ phân phối nhánh'
                      : 'Lộ phụ tải'
                }`}
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-700 rounded shrink-0"
            aria-label="Đóng"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        <div className="flex items-center justify-between py-2 px-3 bg-slate-50 border border-slate-200 rounded">
          <span className="text-xs font-medium text-slate-600">
            Kiểm tra IEC / TCVN
          </span>
          <StatusText status={res.status} />
        </div>

        {renderIssueList(
          [
            ...res.issues,
            ...res.raceway.issues,
            ...(msbCalc ? msbCalc.busbar.issues : []),
            ...(res.ups?.enabled ? res.ups.issues : []),
          ],
          {
            substationId: substation.id,
            msbId: msb.id,
            nodeId: node.id,
          }
        )}

        {/* General Parameters */}
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                Mã lộ
              </label>
              <input
                type="text"
                value={node.code}
                onChange={(e) =>
                  onUpdateNode(node.id, (n) => ({ ...n, code: e.target.value }))
                }
                className="w-full px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
              />
            </div>
            <div className="col-span-2">
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                Tên lộ / Tủ điện
              </label>
              <input
                type="text"
                value={node.name}
                onChange={(e) =>
                  onUpdateNode(node.id, (n) => ({ ...n, name: e.target.value }))
                }
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
              />
            </div>
          </div>

          {isLoad || panelAsLoad ? (
            <>
              {panelAsLoad && (
                <div className="p-2 rounded border border-amber-200 bg-amber-50 text-[11px] leading-snug text-amber-900">
                  Tủ chưa có phụ tải con — tính như một phụ tải theo P đặt, Ksd, cos φ, η, số pha bên dưới
                  {node.ratedPowerKw > 0 ? '' : ' (P đặt = 0: tủ trống, chưa có công suất)'}. Khi thêm phụ tải
                  con, công suất tủ sẽ cộng từ các tải con.
                </div>
              )}
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Nhóm phụ tải
                  </label>
                  <select
                    value={node.category || 'MOTOR'}
                    onChange={(e) =>
                      onUpdateNode(node.id, (n) => ({
                        ...n,
                        category: e.target.value as LoadCategory,
                      }))
                    }
                    className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded"
                  >
                    {Object.entries(LOAD_CATEGORY_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Số pha / Điện áp
                  </label>
                  <select
                    value={node.phase}
                    onChange={(e) =>
                      onUpdateNode(node.id, (n) => ({
                        ...n,
                        phase: e.target.value as PhaseConfig,
                      }))
                    }
                    className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded"
                  >
                    <option value="3P">3 Pha (400V)</option>
                    <option value="1P_L1">1 Pha - L1 (230V)</option>
                    <option value="1P_L2">1 Pha - L2 (230V)</option>
                    <option value="1P_L3">1 Pha - L3 (230V)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Công suất đặt P (kW)
                  </label>
                  <input
                    type="number"
                    min={panelAsLoad ? 0 : 0.1}
                    max={2000}
                    step={0.5}
                    value={round4(node.ratedPowerKw)}
                    onChange={(e) => {
                      const minKw = panelAsLoad ? 0 : 0.1;
                      onUpdateNode(node.id, (n) => ({
                        ...n,
                        ratedPowerKw: Math.max(minKw, Number(e.target.value) || minKw),
                      }));
                    }}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Hệ số sử dụng (Ksd)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={1.0}
                    step={0.05}
                    value={round4(node.demandFactor)}
                    title="Ksd = 0: thiết bị dự phòng (VD bơm PCCC dự phòng) — không cộng vào tủ, CB/cáp riêng vẫn chọn theo công suất đầy đủ"
                    onChange={(e) => {
                      const raw = e.target.value;
                      const v = raw === '' ? 0.8 : Number(raw);
                      onUpdateNode(node.id, (n) => ({
                        ...n,
                        demandFactor: !Number.isFinite(v) ? 0.8 : v <= 0 ? 0 : Math.min(1, Math.max(0.1, v)),
                      }));
                    }}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Hệ số cos φ
                  </label>
                  <input
                    type="number"
                    min={0.5}
                    max={0.99}
                    step={0.01}
                    value={round4(node.cosPhi)}
                    onChange={(e) =>
                      onUpdateNode(node.id, (n) => ({
                        ...n,
                        cosPhi: Math.min(0.99, Math.max(0.5, Number(e.target.value) || 0.85)),
                      }))
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Hiệu suất η (động cơ)
                  </label>
                  <input
                    type="number"
                    min={0.6}
                    max={1.0}
                    step={0.01}
                    value={round4(node.efficiency)}
                    onChange={(e) =>
                      onUpdateNode(node.id, (n) => ({
                        ...n,
                        efficiency: Math.min(1, Math.max(0.6, Number(e.target.value) || 1)),
                      }))
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Hệ số an toàn / K.động (Kat){' '}
                    <KatSourceHint node={node} settings={project.settings} onReset={() => onUpdateNode(node.id, (n) => ({ ...n, safetyFactor: undefined }))} />
                  </label>
                  <input
                    type="number"
                    min={1.0}
                    max={2.5}
                    step={0.05}
                    value={round4(getNodeSafetyFactor(node, project.settings))}
                    onChange={(e) =>
                      onUpdateNode(node.id, (n) => ({
                        ...n,
                        safetyFactor: Math.min(2.5, Math.max(1.0, Number(e.target.value) || 1.0)),
                      }))
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
                  />
                </div>
                <div className="flex items-end pb-1">
                  <p className="text-[10.5px] text-slate-500 leading-tight">
                    Chọn CB: In ≥ Kat × Ib. Ib = S_tt / U. Trống = theo Kat dự án (Thông tin dự án).
                  </p>
                </div>
              </div>
            </>
          ) : (
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Hệ số đồng thời tủ (Kdt)
                </label>
                <input
                  type="number"
                  min={0.3}
                  max={1.0}
                  step={0.05}
                  value={round4(node.demandFactor)}
                  onChange={(e) =>
                    onUpdateNode(node.id, (n) => ({
                      ...n,
                      demandFactor: Math.min(1, Math.max(0.3, Number(e.target.value) || 0.85)),
                    }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Hệ số an toàn tủ (Kat){' '}
                  <KatSourceHint node={node} settings={project.settings} onReset={() => onUpdateNode(node.id, (n) => ({ ...n, safetyFactor: undefined }))} />
                </label>
                <input
                  type="number"
                  min={1.0}
                  max={2.0}
                  step={0.05}
                  value={round4(getNodeSafetyFactor(node, project.settings))}
                  onChange={(e) =>
                    onUpdateNode(node.id, (n) => ({
                      ...n,
                      safetyFactor: Math.min(2.0, Math.max(1.0, Number(e.target.value) || 1.1)),
                    }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
                />
              </div>
              {(() => {
                const sug = suggestPanelKdt(node);
                const low = node.demandFactor < PANEL_KDT_MIN;
                return (
                  <div
                    className={`col-span-2 p-2 rounded border text-[11px] leading-snug ${
                      low ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-slate-50 border-slate-200 text-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span>
                        Gợi ý Kdt: <b className="font-mono">{sug.value.toFixed(2)}</b> — {sug.reason}
                      </span>
                      {Math.abs(node.demandFactor - sug.value) > 0.001 && (
                        <button
                          type="button"
                          onClick={() => onUpdateNode(node.id, (n) => ({ ...n, demandFactor: sug.value }))}
                          className="shrink-0 px-2 py-0.5 rounded bg-white border border-slate-300 hover:border-red-600 hover:text-red-700 font-medium"
                        >
                          Dùng {sug.value.toFixed(2)}
                        </button>
                      )}
                    </div>
                    <div className="mt-1 text-slate-500">
                      {low
                        ? `Kdt ${node.demandFactor} < ${PANEL_KDT_MIN}: Ksd đã nhân ở từng phụ tải, hạ Kdt thêm sẽ làm Ptt tủ thấp. Không lấy trung bình Ksd làm Kdt.`
                        : 'Ksd nhập ở từng phụ tải; Kdt tủ chỉ xét các lộ không chạy cùng lúc (thường 0.8–1.0). Ptt tủ = Kdt × Σ Ptt lộ ra.'}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {node.kind !== 'MSB' && (
            <div className="p-2.5 bg-slate-50 border border-slate-200 rounded space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-slate-800">Chế độ vận hành</div>
                  <div className="text-[11px] text-slate-500">
                    Bình thường / Cháy / Mất lưới — MBA, MPĐ, cáp chọn theo chế độ nặng nhất
                  </div>
                </div>
                <select
                  value={node.modeRole ?? 'AUTO'}
                  onChange={(e) => {
                    const v = e.target.value;
                    onUpdateNode(node.id, (n) => {
                      if (v === 'AUTO') {
                        const { modeRole: _r, modeOverride: _o, ...rest } = n;
                        return rest as DistributionNode;
                      }
                      const role = v as LoadModeRole;
                      return {
                        ...n,
                        modeRole: role,
                        modeOverride: undefined,
                        // giữ đồng bộ cờ "ưu tiên" cũ (bản vẽ, phân đoạn thanh cái MPĐ)
                        priorityLoad: role === 'PRIORITY' ? true : role === 'NORMAL' ? false : n.priorityLoad,
                      };
                    });
                  }}
                  className="max-w-[55%] px-2 py-1 text-xs bg-white border border-slate-300 rounded"
                >
                  <option value="AUTO">
                    Tự động ({LOAD_MODE_ROLE_LABELS[resolveModeRole(node)].split(' (')[0]})
                  </option>
                  {(Object.keys(LOAD_MODE_ROLE_LABELS) as LoadModeRole[]).map((r) => (
                    <option key={r} value={r}>
                      {LOAD_MODE_ROLE_LABELS[r]}
                    </option>
                  ))}
                </select>
              </div>
              {node.kind === 'LOAD' && (
                <div className="grid grid-cols-3 gap-1.5">
                  {OPERATING_MODES.map((m) => {
                    const on = res.modeActive?.[m] ?? false;
                    const overridden = typeof node.modeOverride?.[m] === 'boolean';
                    return (
                      <label
                        key={m}
                        className={`flex items-center gap-1.5 px-2 py-1 rounded border text-[11px] cursor-pointer ${
                          on ? 'bg-white border-emerald-300 text-emerald-800' : 'bg-slate-100 border-slate-200 text-slate-400'
                        }`}
                        title={overridden ? 'Đã tích tay (ghi đè vai trò)' : 'Theo vai trò'}
                      >
                        <input
                          type="checkbox"
                          checked={on}
                          onChange={(e) =>
                            onUpdateNode(node.id, (n) => ({
                              ...n,
                              modeOverride: { ...(n.modeOverride ?? {}), [m]: e.target.checked },
                            }))
                          }
                          className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                        />
                        <span>
                          {OPERATING_MODE_LABELS[m].split(' (')[0]}
                          {overridden ? ' *' : ''}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
              {res.modeApparentKva && (
                <div className="grid grid-cols-3 gap-1.5 text-[11px] font-mono tabular-nums">
                  {OPERATING_MODES.map((m) => (
                    <div
                      key={m}
                      className={`px-2 py-0.5 rounded ${
                        res.governingMode === m ? 'bg-red-50 text-red-800 font-semibold' : 'text-slate-500'
                      }`}
                      title={res.governingMode === m ? 'Chế độ quyết định dòng tính toán của lộ' : undefined}
                    >
                      {res.modeApparentKva![m].toFixed(1)} kVA
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {isStarterEligible(node) && (
            <div className="flex items-center justify-between gap-2 p-2.5 bg-slate-50 border border-slate-200 rounded">
              <div>
                <div className="text-xs font-semibold text-slate-800">Bộ khởi động</div>
                <div className="text-[11px] text-slate-500">Vẽ ô dưới CB trong sơ đồ nguyên lý (DXF)</div>
              </div>
              <select
                value={node.starter ?? ''}
                onChange={(e) =>
                  onUpdateNode(node.id, (n) => ({
                    ...n,
                    starter: (e.target.value || undefined) as MotorStarter | undefined,
                  }))
                }
                className="text-xs border border-slate-300 rounded px-2 py-1 bg-white"
              >
                <option value="">— Không vẽ —</option>
                {MOTOR_STARTERS.map((s) => (
                  <option key={s} value={s}>
                    {MOTOR_STARTER_INFO[s].label}
                  </option>
                ))}
              </select>
              {(() => {
                const sug = suggestMotorStarter(node.category, node.ratedPowerKw ?? 0, node.name);
                return sug && sug !== node.starter ? (
                  <button
                    type="button"
                    title="Bơm PCCC / quạt hút khói ≤ 11 kW DOL, > 11 kW S/D; động cơ ≤ 7,5 kW DOL, ≤ 45 kW S/D, > 45 kW SS"
                    onClick={() => onUpdateNode(node.id, (n) => ({ ...n, starter: sug }))}
                    className="text-[11px] px-2 py-1 rounded border border-slate-300 bg-white hover:bg-slate-100 whitespace-nowrap"
                  >
                    Tự chọn: {MOTOR_STARTER_INFO[sug].tag}
                  </button>
                ) : null;
              })()}
            </div>
          )}

          {node.kind !== 'LOAD' &&
            (() => {
              // Tự chọn bộ khởi động cho các tải động cơ / bơm / quạt bên dưới tủ chưa khai báo
              const missing: number[] = [0];
              const walk = (n: DistributionNode) => {
                if (n.kind === 'LOAD' && !n.starter && suggestMotorStarter(n.category, n.ratedPowerKw ?? 0, n.name)) missing[0]++;
                n.children.forEach(walk);
              };
              walk(node);
              if (missing[0] === 0) return null;
              const fill = (n: DistributionNode): DistributionNode => ({
                ...n,
                starter:
                  n.kind === 'LOAD' && !n.starter ? suggestMotorStarter(n.category, n.ratedPowerKw ?? 0, n.name) ?? n.starter : n.starter,
                children: n.children.map(fill),
              });
              return (
                <div className="flex items-center justify-between gap-2 p-2.5 bg-slate-50 border border-slate-200 rounded">
                  <div className="text-[11px] text-slate-600">
                    {missing[0]} tải động cơ / bơm / quạt bên dưới chưa có bộ khởi động
                  </div>
                  <button
                    type="button"
                    onClick={() => onUpdateNode(node.id, fill)}
                    className="text-[11px] px-2 py-1 rounded border border-slate-300 bg-white hover:bg-slate-100 whitespace-nowrap"
                  >
                    Tự chọn bộ khởi động
                  </button>
                </div>
              );
            })()}

          {node.kind !== 'MSB' &&
            (() => {
              const parentKind = res.parentId ? calc.nodesById[res.parentId]?.kind : undefined;
              const meter = bmsMeterOf(node, parentKind, res.selectedBreakerInA);
              return (
                <label className="flex items-center justify-between p-2.5 bg-slate-50 border border-slate-200 rounded cursor-pointer">
                  <div>
                    <div className="text-xs font-semibold text-slate-800">
                      Đồng hồ đa năng MM → BMS
                    </div>
                    <div className="text-[11px] text-slate-500">
                      3xMCT {res.selectedBreakerInA}/5A + MM giám sát điện năng gửi về BMS
                      {node.bmsMeter === undefined ? ' · đang theo mặc định (lộ ≥ 63A tủ MSB)' : ''}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={meter.bms}
                    onChange={(e) => onUpdateNode(node.id, (n) => ({ ...n, bmsMeter: e.target.checked }))}
                    className="rounded border-slate-300 text-red-700 focus:ring-red-600"
                  />
                </label>
              );
            })()}

          {node.kind !== 'MSB' && project.settings.fireShuntTripEnabled !== false && (
            <div
              className={`p-2.5 border rounded space-y-1 ${
                res.fireShuntTrip ? 'bg-red-50/60 border-red-200' : 'bg-slate-50 border-slate-200'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold text-slate-800">
                  Shunt Trip (ST) theo báo cháy
                </div>
                <select
                  value={node.fireShuntTripMode ?? 'AUTO'}
                  onChange={(e) =>
                    onUpdateNode(node.id, (n) => ({
                      ...n,
                      fireShuntTripMode: e.target.value as FireShuntTripMode,
                    }))
                  }
                  className="px-2 py-1 text-xs bg-white border border-slate-300 rounded"
                >
                  <option value="AUTO">Tự động</option>
                  <option value="ON">Có ST</option>
                  <option value="OFF">Không ST</option>
                </select>
              </div>
              <div className="text-[11px] font-semibold">
                {res.fireShuntTrip === true ? (
                  <span className="text-red-700">● Gắn cuộn cắt ST — cắt lộ khi có tín hiệu FIRE ALARM</span>
                ) : res.fireShuntTrip === false ? (
                  <span className="text-emerald-700">● Không gắn ST — duy trì cấp điện khi báo cháy</span>
                ) : (
                  <span className="text-slate-500">● Đã bị cắt từ lộ cấp trên (lộ cha có ST)</span>
                )}
              </div>
              {res.fireShuntTripReason && (
                <div className="text-[11px] text-slate-500">{res.fireShuntTripReason}</div>
              )}
            </div>
          )}

          {(node.kind === 'MDB' || node.kind === 'DB') &&
            (() => {
              const eff = resolveIncomerRelay(node.kind, breakerTypeText(res), node.incomerRelay);
              return (
                <div className="p-2.5 bg-slate-50 border border-slate-200 rounded space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-slate-800">Relay bảo vệ đầu vào</div>
                    <select
                      value={node.incomerRelay ?? 'AUTO'}
                      onChange={(e) =>
                        onUpdateNode(node.id, (n) => ({
                          ...n,
                          incomerRelay: e.target.value === 'AUTO' ? undefined : (e.target.value as IncomerRelayMode),
                        }))
                      }
                      className="px-2 py-1 text-xs bg-white border border-slate-300 rounded"
                    >
                      {(Object.keys(INCOMER_RELAY_LABEL) as IncomerRelayMode[]).map((m) => (
                        <option key={m} value={m}>
                          {INCOMER_RELAY_LABEL[m]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {INCOMER_RELAY_DESC[eff]}
                    {(node.incomerRelay ?? 'AUTO') === 'AUTO' ? ' · đang theo mặc định (MDB / CB tổng ACB → OC/EF)' : ''}
                  </div>
                </div>
              );
            })()}

          {node.kind !== 'LOAD' && project.settings.spdEnabled !== false && (
            <div className="p-2.5 bg-slate-50 border border-slate-200 rounded space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold text-slate-800">
                  Chống sét lan truyền (SPD)
                </div>
                <select
                  value={node.spdMode ?? 'AUTO'}
                  onChange={(e) =>
                    onUpdateNode(node.id, (n) => ({ ...n, spdMode: e.target.value as SpdMode }))
                  }
                  className="px-2 py-1 text-xs bg-white border border-slate-300 rounded"
                >
                  <option value="AUTO">Tự động</option>
                  <option value="T1_T2">Type 1+2</option>
                  <option value="T2">Type 2</option>
                  <option value="T3">Type 3</option>
                  <option value="NONE">Không lắp</option>
                </select>
              </div>
              {res.spd ? (
                <>
                  <div className="text-[11px] font-mono text-slate-800 leading-snug">
                    {res.spd.label}
                  </div>
                  <div className="text-[11px] text-slate-600">
                    Bảo vệ dự phòng: <span className="font-mono">{res.spd.backupLabel}</span>
                  </div>
                  <div
                    className={`text-[11px] ${res.spd.required ? 'text-slate-500' : 'text-amber-700'}`}
                  >
                    {res.spd.reason}
                  </div>
                  {res.spd.notes.map((n, i) => (
                    <div key={i} className="text-[11px] text-slate-500">
                      · {n}
                    </div>
                  ))}
                </>
              ) : (
                <div className="text-[11px] text-slate-500">Không lắp SPD tại tủ này.</div>
              )}
            </div>
          )}
        </div>

        {/* Cable Section (also editable directly on each MSB feeder!) */}
        {renderCableFields(
          effectiveCable,
          (nextCable) =>
            onUpdateNode(node.id, (n) => ({ ...n, cable: nextCable })),
          node.kind === 'MSB'
            ? `Cáp đầu nguồn ${substation.code} → ${node.code}`
            : 'Tuyến cáp & Lắp đặt (IEC 60364-5-52)',
          res.raceway
        )}

        {/* Breaker Section */}
        <div className="space-y-3 pt-3 border-t border-slate-200">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold text-slate-800">
              Thiết bị đóng cắt (CB)
            </h4>
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={effectiveBreaker.autoSelect}
                onChange={(e) =>
                  onUpdateNode(node.id, (n) => ({
                    ...n,
                    breaker: { ...effectiveBreaker, autoSelect: e.target.checked },
                  }))
                }
                className="rounded border-slate-300 text-red-700"
              />
              <span>Tự chọn CB</span>
            </label>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Hãng thiết bị đóng cắt
            </label>
            <select
              value={effectiveBreaker.brand || 'PROJECT_DEFAULT'}
              onChange={(e) =>
                onUpdateNode(node.id, (n) => ({
                  ...n,
                  breaker: {
                    ...effectiveBreaker,
                    brand: e.target.value as BreakerBrand | 'PROJECT_DEFAULT',
                  },
                }))
              }
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
            >
              <option value="PROJECT_DEFAULT">
                Theo dự án ({BREAKER_BRAND_LABELS[project.settings.breakerBrand || 'SCHNEIDER']})
              </option>
              {Object.entries(BREAKER_BRAND_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          {node.kind === 'LOAD' && (
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                Chống dòng rò (RCBO / RCD 30mA)
              </label>
              <select
                value={effectiveBreaker.rcdMode ?? 'AUTO'}
                onChange={(e) =>
                  onUpdateNode(node.id, (n) => ({
                    ...n,
                    breaker: { ...effectiveBreaker, rcdMode: e.target.value as RcdMode },
                  }))
                }
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
              >
                <option value="AUTO">Tự động (bắt buộc cho lộ ổ cắm)</option>
                <option value="ON">Luôn lắp</option>
                <option value="OFF">Không lắp</option>
              </select>
              {res?.rcd ? (
                <p className="mt-1 text-[11px] text-emerald-700">
                  ● {res.rcd.device === 'RCBO' ? 'RCBO' : 'MCCB + khối RCD'} {res.rcd.idnMa}mA type {res.rcd.rcdType} ·{' '}
                  {res.rcd.model} — {res.rcd.reason}
                </p>
              ) : (
                (effectiveBreaker.rcdMode ?? 'AUTO') === 'OFF' &&
                node.category === 'SOCKET' && (
                  <p className="mt-1 text-[11px] text-amber-700">
                    Lộ ổ cắm không lắp RCD — trái IEC 60364-4-41 §411.3.3.
                  </p>
                )
              )}
            </div>
          )}

          {res &&
            (res.selectedBreakerType === 'ACB' ||
              (res.selectedBreakerType === 'MCCB' && res.selectedBreakerInA >= MIN_ELECTRONIC_MCCB_A)) && (
              <div className="grid grid-cols-2 gap-2.5 p-2.5 bg-slate-50 border border-slate-200 rounded">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">Bộ cắt</label>
                  <select
                    value={res.selectedBreakerCurve === 'ELEC' ? 'ELEC' : 'TM'}
                    disabled={res.selectedBreakerType === 'ACB'}
                    onChange={(e) =>
                      onUpdateNode(node.id, (n) => ({
                        ...n,
                        breaker: { ...effectiveBreaker, curve: e.target.value as BreakerCurve },
                      }))
                    }
                    className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded disabled:bg-slate-100"
                  >
                    <option value="TM">Nhiệt-từ (Im 12×In)</option>
                    <option value="ELEC">Điện tử (chỉnh Isd)</option>
                  </select>
                </div>
                {res.selectedBreakerCurve === 'ELEC' && (
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Isd (×Ir, trễ tsd ≤ 0,4 s)
                    </label>
                    <input
                      type="number"
                      min={ISD_RANGE.min}
                      max={ISD_RANGE.max}
                      step={0.5}
                      value={res.isdMultiple ?? DEFAULT_ISD_MULTIPLE}
                      onChange={(e) =>
                        onUpdateNode(node.id, (n) => ({
                          ...n,
                          breaker: {
                            ...effectiveBreaker,
                            curve: 'ELEC',
                            isdMultiple: Math.max(ISD_RANGE.min, Math.min(ISD_RANGE.max, Number(e.target.value) || DEFAULT_ISD_MULTIPLE)),
                          },
                        }))
                      }
                      className="w-full px-2 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded"
                    />
                  </div>
                )}
                <p className="col-span-2 text-[10.5px] text-slate-500 leading-tight">
                  Cắt nguồn khi chạm vỏ cần Ik1 min ≥ 1,1 × ngưỡng (Isd × Ir với bộ điện tử). Ik1 min cuối tuyến:{' '}
                  {res.ik1MinKa.toFixed(2)} kA · Lmax {res.maxProtectedLengthM} m.
                </p>
              </div>
            )}

          {!effectiveBreaker.autoSelect && (
            <div className="grid grid-cols-2 gap-2.5 p-2.5 bg-slate-50 border border-slate-200 rounded">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Loại CB
                </label>
                <select
                  value={effectiveBreaker.type}
                  onChange={(e) =>
                    onUpdateNode(node.id, (n) => ({
                      ...n,
                      breaker: { ...effectiveBreaker, type: e.target.value as BreakerType },
                    }))
                  }
                  className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded"
                >
                  <option value="MCB">MCB</option>
                  <option value="MCCB">MCCB</option>
                  <option value="ACB">ACB</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Đặc tính cắt
                </label>
                <select
                  value={effectiveBreaker.curve}
                  onChange={(e) =>
                    onUpdateNode(node.id, (n) => ({
                      ...n,
                      breaker: { ...effectiveBreaker, curve: e.target.value as BreakerCurve },
                    }))
                  }
                  className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded"
                >
                  <option value="B">Đường B (3-5 In)</option>
                  <option value="C">Đường C (5-10 In)</option>
                  <option value="D">Đường D (10-14 In)</option>
                  <option value="TM">Từ-Nhiệt (MCCB)</option>
                  <option value="ELEC">Điện tử (Micrologic)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Dòng định mức In (A)
                </label>
                <select
                  value={effectiveBreaker.manualInA}
                  onChange={(e) =>
                    onUpdateNode(node.id, (n) => ({
                      ...n,
                      breaker: { ...effectiveBreaker, manualInA: Number(e.target.value) },
                    }))
                  }
                  className="w-full px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded"
                >
                  {BREAKER_RATINGS_A.map((r) => (
                    <option key={r} value={r}>
                      {r} A
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Dòng cắt Icu (kA)
                </label>
                <select
                  value={effectiveBreaker.manualIcuKa}
                  onChange={(e) =>
                    onUpdateNode(node.id, (n) => ({
                      ...n,
                      breaker: { ...effectiveBreaker, manualIcuKa: Number(e.target.value) },
                    }))
                  }
                  className="w-full px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded"
                >
                  {BREAKER_ICU_KA.map((k) => (
                    <option key={k} value={k}>
                      {k} kA
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}
        </div>

        {/* Busbar Section for MSB */}
        {node.kind === 'MSB' && msbCalc && (
          <div className="space-y-3 pt-3 border-t border-slate-200">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold text-slate-800">
                Thanh cái tổng MSB (Busbar — IEC 61439-1)
              </h4>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={busbarCfg.autoSelect}
                  onChange={(e) =>
                    onUpdateNode(node.id, (n) => ({
                      ...n,
                      busbar: { ...busbarCfg, autoSelect: e.target.checked },
                    }))
                  }
                  className="rounded border-slate-300 text-red-700"
                />
                <span>Tự chọn Busbar</span>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Vật liệu thanh cái
                </label>
                <select
                  value={busbarCfg.material}
                  onChange={(e) =>
                    onUpdateNode(node.id, (n) => ({
                      ...n,
                      busbar: {
                        ...busbarCfg,
                        material: e.target.value as ConductorMaterial,
                      },
                    }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
                >
                  <option value="Cu">Đồng (Cu)</option>
                  <option value="Al">Nhôm (Al)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Cấu hình cực
                </label>
                <select
                  value={busbarCfg.poles || '3P+N+PE'}
                  onChange={(e) =>
                    onUpdateNode(node.id, (n) => ({
                      ...n,
                      busbar: {
                        ...busbarCfg,
                        poles: e.target.value as '3P+N+PE' | '3P+PE',
                      },
                    }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
                >
                  <option value="3P+N+PE">3P+N+PE</option>
                  <option value="3P+PE">3P+PE</option>
                </select>
              </div>
            </div>

            {!busbarCfg.autoSelect && (
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Dòng định mức Busbar (A)
                </label>
                <select
                  value={busbarCfg.manualRatedA}
                  onChange={(e) =>
                    onUpdateNode(node.id, (n) => ({
                      ...n,
                      busbar: {
                        ...busbarCfg,
                        manualRatedA: Number(e.target.value),
                      },
                    }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
                >
                  {BUSBAR_CATALOG.map((b) => (
                    <option key={b.ratedA} value={b.ratedA}>
                      {b.ratedA} A — {busbarCfg.material === 'Cu' ? b.cuBarMm : b.alBarMm} (Icw {b.icwKa}kA)
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        )}

        {/* UPS Backup Section for DB & MSB panels */}
        {!isLoad && (
          <div className="space-y-3 pt-3 border-t border-slate-200">
            <label className="flex items-center justify-between p-2.5 bg-slate-50 border border-slate-200 rounded cursor-pointer">
              <div>
                <div className="text-xs font-semibold text-slate-800">
                  Trang bị UPS dự phòng (IEC 62040)
                </div>
                <div className="text-[11px] text-slate-500">
                  Bộ lưu điện Online cấp liên tục cho phụ tải tủ {node.code}
                </div>
              </div>
              <input
                type="checkbox"
                checked={upsCfg.enabled}
                onChange={(e) =>
                  onUpdateNode(node.id, (n) => ({
                    ...n,
                    ups: { ...upsCfg, enabled: e.target.checked },
                  }))
                }
                className="rounded border-slate-300 text-red-700 focus:ring-red-600"
              />
            </label>

            {upsCfg.enabled && (
              <div className="space-y-2.5 p-2.5 bg-slate-50/70 border border-slate-200 rounded">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Cấu hình dự phòng
                  </label>
                  <select
                    value={upsCfg.redundancy}
                    onChange={(e) =>
                      onUpdateNode(node.id, (n) => ({
                        ...n,
                        ups: {
                          ...upsCfg,
                          redundancy: e.target.value as UpsRedundancyMode,
                        },
                      }))
                    }
                    className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
                  >
                    {Object.entries(UPS_REDUNDANCY_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">
                      Số bộ chịu tải (N)
                    </label>
                    <select
                      value={upsCfg.parallelActiveCount}
                      onChange={(e) =>
                        onUpdateNode(node.id, (n) => ({
                          ...n,
                          ups: {
                            ...upsCfg,
                            parallelActiveCount: Number(e.target.value) || 1,
                          },
                        }))
                      }
                      className="w-full px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded"
                    >
                      <option value={1}>
                        1 bộ {upsCfg.redundancy === 'N_PLUS_1' ? '(1+1 = 2 bộ)' : ''}
                      </option>
                      <option value={2}>
                        2 bộ {upsCfg.redundancy === 'N_PLUS_1' ? '(2+1 = 3 bộ)' : ''}
                      </option>
                      <option value={3}>
                        3 bộ {upsCfg.redundancy === 'N_PLUS_1' ? '(3+1 = 4 bộ)' : ''}
                      </option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">
                      Kiểu pha vào / ra
                    </label>
                    <select
                      value={upsCfg.phaseMode}
                      onChange={(e) =>
                        onUpdateNode(node.id, (n) => ({
                          ...n,
                          ups: {
                            ...upsCfg,
                            phaseMode: e.target.value as UpsPhaseMode,
                          },
                        }))
                      }
                      className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded"
                    >
                      {Object.entries(UPS_PHASE_MODE_LABELS).map(([k, lbl]) => (
                        <option key={k} value={k}>
                          {lbl.split(' (')[0]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-0.5">
                  <span className="text-[11px] font-semibold text-slate-700">
                    Công suất 1 bộ UPS (kVA)
                  </span>
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={upsCfg.autoSelect}
                      onChange={(e) =>
                        onUpdateNode(node.id, (n) => ({
                          ...n,
                          ups: { ...upsCfg, autoSelect: e.target.checked },
                        }))
                      }
                      className="rounded border-slate-300 text-red-700"
                    />
                    <span>Tự chọn tối ưu</span>
                  </label>
                </div>

                <select
                  disabled={upsCfg.autoSelect}
                  value={res.ups?.unitKva || upsCfg.unitKva}
                  onChange={(e) =>
                    onUpdateNode(node.id, (n) => ({
                      ...n,
                      ups: { ...upsCfg, unitKva: Number(e.target.value) },
                    }))
                  }
                  className="w-full px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded disabled:bg-slate-100 disabled:text-slate-600"
                >
                  {UPS_RATINGS_KVA.map((kva) => (
                    <option key={kva} value={kva}>
                      {kva} kVA ({(kva * upsCfg.outputPf).toFixed(1)} kW @ PF {upsCfg.outputPf})
                    </option>
                  ))}
                </select>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">
                      PF đầu ra
                    </label>
                    <select
                      value={upsCfg.outputPf}
                      onChange={(e) =>
                        onUpdateNode(node.id, (n) => ({
                          ...n,
                          ups: { ...upsCfg, outputPf: Number(e.target.value) },
                        }))
                      }
                      className="w-full px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded"
                    >
                      <option value={0.8}>0.80</option>
                      <option value={0.9}>0.90</option>
                      <option value={1.0}>1.00</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">
                      K dự phòng
                    </label>
                    <input
                      type="number"
                      min={1.0}
                      max={1.6}
                      step={0.05}
                      value={upsCfg.reserveFactor}
                      onChange={(e) =>
                        onUpdateNode(node.id, (n) => ({
                          ...n,
                          ups: {
                            ...upsCfg,
                            reserveFactor: Math.min(1.6, Math.max(1.0, Number(e.target.value) || 1.25)),
                          },
                        }))
                      }
                      className="w-full px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded"
                    />
                  </div>

                  <div className="col-span-3">
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">
                      Thời gian backup
                    </label>
                    <UpsAutonomySelect
                      value={upsCfg.autonomyMinutes}
                      onChange={(m) =>
                        onUpdateNode(node.id, (n) => ({
                          ...n,
                          ups: { ...upsCfg, autonomyMinutes: m },
                        }))
                      }
                    />
                  </div>
                </div>

                <label className="flex items-center justify-between pt-1 text-[11px] text-slate-700 cursor-pointer">
                  <span>Trang bị Bypass bảo trì (Manual Bypass)</span>
                  <input
                    type="checkbox"
                    checked={upsCfg.hasMaintenanceBypass}
                    onChange={(e) =>
                      onUpdateNode(node.id, (n) => ({
                        ...n,
                        ups: { ...upsCfg, hasMaintenanceBypass: e.target.checked },
                      }))
                    }
                    className="rounded border-slate-300 text-red-700"
                  />
                </label>
              </div>
            )}
          </div>
        )}

        {/* Calculation Readout */}
        <div className="pt-3 border-t border-slate-200 space-y-1.5 text-xs">
          <h4 className="font-semibold text-slate-800 mb-2">
            Thông số tính toán (Ecodial & IEC)
          </h4>
          {node.kind === 'MSB' && msbCalc && (
            <>
              <div className="flex justify-between">
                <span className="text-slate-500">Dòng tải thanh cái MSB (Ib)</span>
                <span className="font-mono tabular-nums font-semibold text-red-700">
                  {msbCalc.busbar.loadCurrentA} A ({msbCalc.busbar.loadingPercent}%)
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Thanh cái Busbar đề xuất</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  {msbCalc.busbar.material} {msbCalc.busbar.ratedCurrentA}A ({msbCalc.busbar.barSizeMm})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Chịu ngắn mạch Busbar (Icw)</span>
                <span className="font-mono tabular-nums font-medium">
                  {msbCalc.busbar.icwKa} kA / 1s ({msbCalc.busbar.poles})
                </span>
              </div>
            </>
          )}
          {res.ups?.enabled && (
            <div className="p-2.5 mb-2 bg-red-50/70 border border-red-200 rounded space-y-1">
              <div className="flex justify-between font-semibold text-red-800">
                <span>Hệ thống UPS chọn</span>
                <span className="font-mono tabular-nums">
                  {res.ups.totalUnits} × {res.ups.unitKva} kVA ({res.ups.redundancy === 'N_PLUS_1' ? 'N+1' : 'N'})
                </span>
              </div>
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-600">S_UPS min (theo S / P / nạp)</span>
                <span className="font-mono tabular-nums text-slate-800">
                  {res.ups.minRequiredKva} kVA ({res.ups.requiredKvaByS} / {res.ups.requiredKvaByP} / {res.ups.requiredKvaByCharge ?? "—"})
                </span>
              </div>
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-600">Mang tải khả dụng</span>
                <span className="font-mono tabular-nums font-medium text-slate-900">
                  {res.ups.loadingPercent}% ({res.ups.loadKva}/{res.ups.installedActiveKva} kVA)
                </span>
              </div>
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-600">Dòng vào chỉnh lưu (kèm nạp)</span>
                <span className="font-mono tabular-nums font-semibold text-red-700">
                  {res.ups.inputCurrentWithChargeA} A (CB ≥ {res.ups.recommendedInputCbA}A)
                </span>
              </div>
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-600">Backup {autonomyLabel(res.ups.autonomyMinutes)} · năng lượng xả</span>
                <span className="font-mono tabular-nums text-slate-800">
                  {res.ups.batteryEnergyKwh} kWh
                  {res.ups.dischargeFactor ? ` ÷ ${res.ups.dischargeFactor} = ${res.ups.batteryNominalKwh} kWh` : ''}
                </span>
              </div>
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-600">Tổ ắc quy DC</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  {res.ups.dcBusVoltageV}VDC · ≥{res.ups.batteryBankAh}Ah
                </span>
              </div>
              {res.ups.batteryLabel && (
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-600">Cấu hình bình</span>
                  <span className="font-mono tabular-nums text-slate-800">{res.ups.batteryLabel}</span>
                </div>
              )}
              {res.ups.chargePowerKw !== undefined && (
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-600">Nạp ắc quy 0.1C · S_UPS theo nạp</span>
                  <span
                    className={`font-mono tabular-nums ${res.ups.sizedByCharge ? 'font-semibold text-red-700' : 'text-slate-800'}`}
                  >
                    {res.ups.chargePowerKw} kW · {res.ups.requiredKvaByCharge} kVA
                  </span>
                </div>
              )}
            </div>
          )}
          <div className="flex justify-between">
            <span className="text-slate-500">Công suất tính toán (Ptt / Stt)</span>
            <span className="font-mono tabular-nums font-medium">
              {res.activePowerKw}kW / {res.apparentPowerKva}kVA
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Dòng tính toán Ib (CB: In ≥ {res.safetyFactor.toFixed(2)}×Ib)</span>
            <span className="font-mono tabular-nums font-semibold text-slate-900">
              {res.designCurrentA} A
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Cáp chọn (K={res.deratingFactorK})</span>
            <span className="font-mono tabular-nums font-medium">
              {res.cableLabel}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Trung tính N / Tiếp địa PE</span>
            <span className="font-mono tabular-nums font-medium text-slate-700">
              N:{' '}
              {res.neutralSectionMm2 > 0
                ? `${res.selectedRuns > 1 ? `${res.selectedRuns}×` : ''}1×${res.neutralSectionMm2}mm²`
                : '—'}{' '}
              · PE:{' '}
              {res.selectedRuns > 1 ? `${res.selectedRuns}×` : ''}1×{res.peSectionMm2}mm²
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Ống / Thang cáp (OD={res.raceway.cableOdMm}mm)</span>
            <span className="font-mono tabular-nums font-medium">
              {res.raceway.sizeLabel}
              {res.raceway.kind !== 'NONE' ? ` (${res.raceway.fillPercent}%)` : ''}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Dòng cho phép cáp (Iz)</span>
            <span className="font-mono tabular-nums font-medium">
              {res.correctedAmpacityA} A
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">CB đề xuất</span>
            <span className="font-mono tabular-nums font-medium">
              {res.breakerLabel}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Hãng & Model đề xuất</span>
            <span className="font-medium text-blue-700">
              {res.breakerBrandLabel} · {res.equipmentSeries}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Chọn lọc bảo vệ</span>
            <span className="font-medium text-slate-700">
              {res.selectivityLabel}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Sụt áp đoạn / tích lũy</span>
            <span className="font-mono tabular-nums font-medium">
              {res.segmentDropPercent}% / {res.cumulativeDropPercent}%{' '}
              {res.dropCheckSkipped ? '(bỏ qua kiểm tra)' : `(≤${res.allowedDropPercent}%)`}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Ik3 max / Ik1 min</span>
            <span className="font-mono tabular-nums font-medium">
              {res.ik3MaxKa}kA / {res.ik1MinKa}kA
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Lmax bảo vệ cắt từ</span>
            <span className="font-mono tabular-nums font-medium">
              {res.maxProtectedLengthM} m
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">S min ổn định nhiệt (k²S² ≥ I²t)</span>
            <span className="font-mono tabular-nums font-medium">
              {res.minThermalSectionMm2} mm²
              {res.thermalI2t ? ` · I²t=${(res.thermalI2t / 1e6).toFixed(2)}×10⁶ A²s` : ''}
            </span>
          </div>
          {res.thermalI2tBasis && (
            <div
              className={`text-[11px] leading-snug ${
                res.thermalI2tBasis.includes('ước lượng') ? 'text-amber-700' : 'text-slate-500'
              }`}
            >
              Căn cứ I²t: {res.thermalI2tBasis}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
