import { X } from 'lucide-react';
import {
  ATS_INTERLOCK_LABELS,
  BREAKER_BRAND_LABELS,
  BREAKER_ICU_KA,
  BREAKER_RATINGS_A,
  CABLE_TABLE,
  CAPACITOR_STEP_SIZES,
  GENERATOR_RATINGS_KVA,
  INSTALLATION_METHOD_LABELS,
  LOAD_CATEGORY_LABELS,
  TRANSFORMER_CATALOG,
} from '../data/standards';
import { lookupTransformerSpec } from '../engine/calculator';
import {
  AtsInterlockType,
  BreakerBrand,
  BreakerCurve,
  BreakerType,
  CableInput,
  DistributionNode,
  GeneratorOperationMode,
  InstallationMethod,
  LoadCategory,
  PhaseConfig,
  Project,
  SystemCalculationResult,
} from '../types/electrical';
import { findNodeById } from '../utils/treeHelpers';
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
  onClose?: () => void;
}

export function NodeInspector({
  project,
  calc,
  selection,
  onUpdateProject,
  onUpdateNode,
  onClose,
}: NodeInspectorProps) {
  const renderCableFields = (
    cable: CableInput,
    onChange: (next: CableInput) => void
  ) => (
    <div className="space-y-3 pt-3 border-t border-slate-200">
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-semibold text-slate-800">
          Tuyến cáp & Lắp đặt (IEC 60364-5-52)
        </h4>
        <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
          <input
            type="checkbox"
            checked={cable.autoSelect}
            onChange={(e) => onChange({ ...cable, autoSelect: e.target.checked })}
            className="rounded border-slate-300 text-red-700 focus:ring-red-600"
          />
          <span>Tự chọn tiết diện</span>
        </label>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">
            Lõi dẫn / Cách điện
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

      <div>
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
      </div>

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

      {cable.autoSelect ? (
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
              max={8}
              value={cable.manualRuns}
              onChange={(e) =>
                onChange({
                  ...cable,
                  manualRuns: Math.max(1, Math.min(8, Number(e.target.value) || 1)),
                })
              }
              className="w-full px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded"
            />
          </div>
        </div>
      )}
    </div>
  );

  // 1. TRANSFORMER INSPECTOR
  if (selection.type === 'TRANSFORMER') {
    const tr = project.transformer;
    const trCalc = calc.transformer;
    const catalog = TRANSFORMER_CATALOG[tr.type];

    return (
      <aside className="no-print w-80 xl:w-96 bg-white border-l border-slate-200 flex flex-col shrink-0 h-full overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Máy biến áp 22/0.4kV
            </h3>
            <p className="text-xs text-slate-500">
              Thông số nguồn trung thế & cáp tổng
            </p>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1 text-slate-400 hover:text-slate-700 rounded"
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

          {trCalc.issues.length > 0 && (
            <div className="space-y-1.5">
              {trCalc.issues.map((issue, i) => (
                <div
                  key={i}
                  className={`px-3 py-2 text-xs rounded border ${
                    issue.severity === 'FAIL'
                      ? 'bg-rose-50 border-rose-200 text-rose-800'
                      : 'bg-amber-50 border-amber-200 text-amber-800'
                  }`}
                >
                  {issue.message}
                </div>
              ))}
            </div>
          )}

          <div className="space-y-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                Tên công trình
              </label>
              <input
                type="text"
                value={project.name}
                onChange={(e) =>
                  onUpdateProject((p) => ({ ...p, name: e.target.value }))
                }
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Kỹ sư thiết kế
                </label>
                <input
                  type="text"
                  value={project.engineer}
                  placeholder="Nhập tên kỹ sư..."
                  onChange={(e) =>
                    onUpdateProject((p) => ({ ...p, engineer: e.target.value }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Địa điểm
                </label>
                <input
                  type="text"
                  value={project.location}
                  placeholder="Nhập địa điểm..."
                  onChange={(e) =>
                    onUpdateProject((p) => ({ ...p, location: e.target.value }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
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
                    onUpdateProject((p) => ({
                      ...p,
                      transformer: {
                        ...p.transformer,
                        type: nextType,
                        kva: spec.kva,
                        ukPercent: spec.ukPercent,
                        p0Watts: spec.p0Watts,
                        pkWatts: spec.pkWatts,
                        name: `MBA ${nextType === 'DRY' ? 'Khô' : 'Dầu'} T1 — ${spec.kva}kVA 22/0.4kV`,
                      },
                    }));
                  }}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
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
                    onUpdateProject((p) => ({
                      ...p,
                      transformer: {
                        ...p.transformer,
                        kva: spec.kva,
                        ukPercent: spec.ukPercent,
                        p0Watts: spec.p0Watts,
                        pkWatts: spec.pkWatts,
                        name: `MBA ${tr.type === 'DRY' ? 'Khô' : 'Dầu'} T1 — ${spec.kva}kVA 22/0.4kV`,
                      },
                    }));
                  }}
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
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
                    onUpdateProject((p) => ({
                      ...p,
                      transformer: {
                        ...p.transformer,
                        ukPercent: Math.max(2, Number(e.target.value) || 4),
                      },
                    }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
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
                    onUpdateProject((p) => ({
                      ...p,
                      transformer: {
                        ...p.transformer,
                        gridShortCircuitMva: Math.max(50, Number(e.target.value) || 250),
                      },
                    }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>
          </div>

          {renderCableFields(tr.feederCable, (nextCable) =>
            onUpdateProject((p) => ({
              ...p,
              transformer: { ...p.transformer, feederCable: nextCable },
            }))
          )}

          {/* Readout Summary */}
          <div className="pt-3 border-t border-slate-200 space-y-1.5 text-xs">
            <h4 className="font-semibold text-slate-800 mb-2">
              Kết quả tại đầu cực 0.4kV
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
            <div className="flex justify-between">
              <span className="text-slate-500">Ngắn mạch 3 pha Ik3</span>
              <span className="font-mono tabular-nums font-medium">
                {trCalc.ik3SecondaryKa} kA
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Cáp tổng MBA → MSB</span>
              <span className="font-mono tabular-nums font-medium">
                {trCalc.feederResult.cableLabel}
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
          </div>
        </div>
      </aside>
    );
  }

  // 2. CAPACITOR BANK INSPECTOR
  if (selection.type === 'CAPACITOR') {
    const cap = project.capacitor;
    const capCalc = calc.capacitor;

    return (
      <aside className="no-print w-80 xl:w-96 bg-white border-l border-slate-200 flex flex-col shrink-0 h-full overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Tủ bù công suất phản kháng
            </h3>
            <p className="text-xs text-slate-500">
              Nâng cao hệ số cos φ tại thanh cái MSB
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
                onUpdateProject((p) => ({
                  ...p,
                  capacitor: { ...p.capacitor, enabled: e.target.checked },
                }))
              }
              className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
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
                  onUpdateProject((p) => ({
                    ...p,
                    capacitor: {
                      ...p.capacitor,
                      targetCosPhi: Math.min(0.99, Math.max(0.85, Number(e.target.value) || 0.95)),
                    },
                  }))
                }
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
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
                    onUpdateProject((p) => ({
                      ...p,
                      capacitor: {
                        ...p.capacitor,
                        stepSizeKvar: Number(e.target.value),
                      },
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
                    onUpdateProject((p) => ({
                      ...p,
                      capacitor: {
                        ...p.capacitor,
                        manualSteps: Math.max(0, Number(e.target.value) || 0),
                      },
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
                  onUpdateProject((p) => ({
                    ...p,
                    capacitor: {
                      ...p.capacitor,
                      detunedReactor: e.target.value as 'NONE' | '7_PERCENT' | '14_PERCENT',
                    },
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
              Kết quả chọn thiết bị tủ bù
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
    const gen = project.generator;
    const genCalc = calc.generator;

    return (
      <aside className="no-print w-80 xl:w-96 bg-white border-l border-slate-200 flex flex-col shrink-0 h-full overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Máy phát điện & Tủ hòa / ATS
            </h3>
            <p className="text-xs text-slate-500">
              Cấu hình nguồn dự phòng & chuyển nguồn tự động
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
              Trang bị Máy phát điện dự phòng
            </span>
            <input
              type="checkbox"
              checked={gen.enabled}
              onChange={(e) =>
                onUpdateProject((p) => ({
                  ...p,
                  generator: { ...p.generator, enabled: e.target.checked },
                }))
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

              {genCalc.issues.length > 0 && (
                <div className="space-y-1.5">
                  {genCalc.issues.map((issue, i) => (
                    <div
                      key={i}
                      className={`px-3 py-2 text-xs rounded border ${
                        issue.severity === 'FAIL'
                          ? 'bg-rose-50 border-rose-200 text-rose-800'
                          : 'bg-amber-50 border-amber-200 text-amber-800'
                      }`}
                    >
                      {issue.message}
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Chế độ cấp tải khi mất điện lưới
                  </label>
                  <select
                    value={gen.operationMode}
                    onChange={(e) =>
                      onUpdateProject((p) => ({
                        ...p,
                        generator: {
                          ...p.generator,
                          operationMode: e.target.value as GeneratorOperationMode,
                        },
                      }))
                    }
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
                  >
                    <option value="PRIORITY_ONLY">
                      Chỉ cấp tải ưu tiên & PCCC ({genCalc.requiredKva} kVA)
                    </option>
                    <option value="ALL_LOADS">
                      Cấp 100% toàn bộ phụ tải ({calc.transformer.loadBeforeKva} kVA)
                    </option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">
                      Số tổ máy phát
                    </label>
                    <select
                      value={gen.unitCount}
                      onChange={(e) => {
                        const count = Number(e.target.value);
                        onUpdateProject((p) => ({
                          ...p,
                          generator: { ...p.generator, unitCount: count },
                        }));
                      }}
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
                        onUpdateProject((p) => ({
                          ...p,
                          generator: {
                            ...p.generator,
                            atsInterlockType: e.target.value as AtsInterlockType,
                          },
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
                          onUpdateProject((p) => ({
                            ...p,
                            generator: { ...p.generator, syncPanelCode: e.target.value },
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
                        onUpdateProject((p) => ({
                          ...p,
                          generator: { ...p.generator, autoSelect: e.target.checked },
                        }))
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
                    onUpdateProject((p) => ({
                      ...p,
                      generator: {
                        ...p.generator,
                        unitKva: Number(e.target.value),
                      },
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
                        onUpdateProject((p) => ({
                          ...p,
                          generator: {
                            ...p.generator,
                            powerFactor: Math.min(0.95, Math.max(0.7, Number(e.target.value) || 0.8)),
                          },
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
                        onUpdateProject((p) => ({
                          ...p,
                          generator: {
                            ...p.generator,
                            xdPrimePercent: Math.min(30, Math.max(8, Number(e.target.value) || 15)),
                          },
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
                        onUpdateProject((p) => ({
                          ...p,
                          generator: {
                            ...p.generator,
                            cableLengthM: Math.max(3, Number(e.target.value) || 18),
                          },
                        }))
                      }
                      className="w-full px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded"
                    />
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
  const node = findNodeById(project.rootMsb, selection.nodeId);
  const res = calc.nodesById[selection.nodeId];

  if (!node || !res) {
    return null;
  }

  const isLoad = node.kind === 'LOAD';

  return (
    <aside className="no-print w-80 xl:w-96 bg-white border-l border-slate-200 flex flex-col shrink-0 h-full overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs font-semibold text-blue-700">
              {node.code}
            </span>
            <h3 className="text-sm font-semibold text-slate-900 truncate">
              {node.name}
            </h3>
          </div>
          <p className="text-xs text-slate-500">
            {node.kind === 'MSB'
              ? 'Tủ phân phối tổng hạ thế'
              : node.kind === 'DB'
                ? 'Tủ phân phối nhánh'
                : 'Lộ phụ tải tiêu thụ'}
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
        {/* Verification status */}
        <div className="flex items-center justify-between py-2 px-3 bg-slate-50 border border-slate-200 rounded">
          <span className="text-xs font-medium text-slate-600">
            Kiểm tra IEC / TCVN
          </span>
          <StatusText status={res.status} />
        </div>

        {res.issues.length > 0 && (
          <div className="space-y-1.5">
            {res.issues.map((issue, idx) => (
              <div
                key={idx}
                className={`px-3 py-2 text-xs rounded border ${
                  issue.severity === 'FAIL'
                    ? 'bg-rose-50 border-rose-200 text-rose-800'
                    : 'bg-amber-50 border-amber-200 text-amber-800'
                }`}
              >
                {issue.message}
              </div>
            ))}
          </div>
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
                className="w-full px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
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
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          {isLoad ? (
            <>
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
                    min={0.1}
                    max={2000}
                    step={0.5}
                    value={node.ratedPowerKw}
                    onChange={(e) =>
                      onUpdateNode(node.id, (n) => ({
                        ...n,
                        ratedPowerKw: Math.max(0.1, Number(e.target.value) || 0.1),
                      }))
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Hệ số sử dụng (Ksd)
                  </label>
                  <input
                    type="number"
                    min={0.1}
                    max={1.0}
                    step={0.05}
                    value={node.demandFactor}
                    onChange={(e) =>
                      onUpdateNode(node.id, (n) => ({
                        ...n,
                        demandFactor: Math.min(1, Math.max(0.1, Number(e.target.value) || 0.8)),
                      }))
                    }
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
                    value={node.cosPhi}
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
                    value={node.efficiency}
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
            </>
          ) : (
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                Hệ số đồng thời tủ (Kdt — TCVN 9206)
              </label>
              <input
                type="number"
                min={0.3}
                max={1.0}
                step={0.05}
                value={node.demandFactor}
                onChange={(e) =>
                  onUpdateNode(node.id, (n) => ({
                    ...n,
                    demandFactor: Math.min(1, Math.max(0.3, Number(e.target.value) || 0.85)),
                  }))
                }
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded"
              />
            </div>
          )}
          {node.kind !== 'MSB' && (
            <label className="flex items-center justify-between p-2.5 bg-slate-50 border border-slate-200 rounded cursor-pointer">
              <div>
                <div className="text-xs font-semibold text-slate-800">
                  Phụ tải ưu tiên (Chạy Máy phát điện)
                </div>
                <div className="text-[11px] text-slate-500">
                  Tự động cấp nguồn qua ATS khi mất điện lưới
                </div>
              </div>
              <input
                type="checkbox"
                checked={node.priorityLoad === true || node.category === 'FIRE_PUMP'}
                onChange={(e) =>
                  onUpdateNode(node.id, (n) => ({
                    ...n,
                    priorityLoad: e.target.checked,
                  }))
                }
                className="rounded border-slate-300 text-red-700 focus:ring-red-600"
              />
            </label>
          )}
        </div>

        {/* Cable Section (if not MSB, MSB feeder is configured on transformer) */}
        {node.kind !== 'MSB' &&
          renderCableFields(node.cable, (nextCable) =>
            onUpdateNode(node.id, (n) => ({ ...n, cable: nextCable }))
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
                checked={node.breaker.autoSelect}
                onChange={(e) =>
                  onUpdateNode(node.id, (n) => ({
                    ...n,
                    breaker: { ...n.breaker, autoSelect: e.target.checked },
                  }))
                }
                className="rounded border-slate-300 text-blue-700"
              />
              <span>Tự chọn CB</span>
            </label>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Hãng thiết bị đóng cắt
            </label>
            <select
              value={node.breaker.brand || 'PROJECT_DEFAULT'}
              onChange={(e) =>
                onUpdateNode(node.id, (n) => ({
                  ...n,
                  breaker: {
                    ...n.breaker,
                    brand: e.target.value as BreakerBrand | 'PROJECT_DEFAULT',
                  },
                }))
              }
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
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

          {!node.breaker.autoSelect && (
            <div className="grid grid-cols-2 gap-2.5 p-2.5 bg-slate-50 border border-slate-200 rounded">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Loại CB
                </label>
                <select
                  value={node.breaker.type}
                  onChange={(e) =>
                    onUpdateNode(node.id, (n) => ({
                      ...n,
                      breaker: { ...n.breaker, type: e.target.value as BreakerType },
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
                  value={node.breaker.curve}
                  onChange={(e) =>
                    onUpdateNode(node.id, (n) => ({
                      ...n,
                      breaker: { ...n.breaker, curve: e.target.value as BreakerCurve },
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
                  value={node.breaker.manualInA}
                  onChange={(e) =>
                    onUpdateNode(node.id, (n) => ({
                      ...n,
                      breaker: { ...n.breaker, manualInA: Number(e.target.value) },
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
                  value={node.breaker.manualIcuKa}
                  onChange={(e) =>
                    onUpdateNode(node.id, (n) => ({
                      ...n,
                      breaker: { ...n.breaker, manualIcuKa: Number(e.target.value) },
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

        {/* Calculation Readout */}
        <div className="pt-3 border-t border-slate-200 space-y-1.5 text-xs">
          <h4 className="font-semibold text-slate-800 mb-2">
            Thông số tính toán (Ecodial & IEC)
          </h4>
          <div className="flex justify-between">
            <span className="text-slate-500">Công suất tính toán (Ptt / Stt)</span>
            <span className="font-mono tabular-nums font-medium">
              {res.activePowerKw}kW / {res.apparentPowerKva}kVA
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Dòng thiết kế Ib</span>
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
              {res.segmentDropPercent}% / {res.cumulativeDropPercent}% (≤{res.allowedDropPercent}%)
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
        </div>
      </div>
    </aside>
  );
}
