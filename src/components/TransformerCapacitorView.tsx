import {
  ATS_INTERLOCK_LABELS,
  CAPACITOR_STEP_SIZES,
  GENERATOR_RATINGS_KVA,
  TRANSFORMER_CATALOG,
} from '../data/standards';
import { lookupTransformerSpec } from '../engine/calculator';
import {
  AtsInterlockType,
  GeneratorOperationMode,
  Project,
  SystemCalculationResult,
} from '../types/electrical';
import { StatusText } from './StatusText';

interface TransformerCapacitorViewProps {
  project: Project;
  calc: SystemCalculationResult;
  onUpdateProject: (updater: (prev: Project) => Project) => void;
}

export function TransformerCapacitorView({
  project,
  calc,
  onUpdateProject,
}: TransformerCapacitorViewProps) {
  const tr = project.transformer;
  const trCalc = calc.transformer;
  const cap = project.capacitor;
  const capCalc = calc.capacitor;
  const gen = project.generator;
  const genCalc = calc.generator;
  const catalog = TRANSFORMER_CATALOG[tr.type];

  return (
    <div className="h-full overflow-y-auto bg-white p-6 space-y-8">
      {/* Section 1: Transformer Sizing */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              1. Tính chọn & Kiểm tra Máy biến áp 22kV/0.4kV
            </h2>
            <p className="text-xs text-slate-500">
              So sánh dải công suất tiêu chuẩn TCVN 8525 với phụ tải tính toán thực tế sau bù ({trCalc.loadAfterKva} kVA)
            </p>
          </div>
          <div className="flex items-center gap-3">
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
              className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded"
            >
              <option value="OIL">Máy biến áp Dầu (ONAN)</option>
              <option value="DRY">Máy biến áp Khô (Cast Resin)</option>
            </select>
            <StatusText status={trCalc.status} />
          </div>
        </div>

        {/* Summary Metrics Row */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="p-4 bg-slate-50 border border-slate-200 rounded">
            <div className="text-[11px] font-medium text-slate-500">
              Công suất MBA đang chọn
            </div>
            <div className="mt-1 text-2xl font-mono tabular-nums font-bold text-slate-900">
              {tr.kva} <span className="text-xs font-normal text-slate-500">kVA</span>
            </div>
            <div className="mt-1 text-xs font-mono text-slate-600">
              In = {trCalc.ratedCurrentA} A · uk = {tr.ukPercent}%
            </div>
          </div>

          <div className="p-4 bg-slate-50 border border-slate-200 rounded">
            <div className="text-[11px] font-medium text-slate-500">
              Hệ số mang tải (Sau bù / Trước bù)
            </div>
            <div
              className={`mt-1 text-2xl font-mono tabular-nums font-bold ${
                trCalc.loadingPercentAfter > 100
                  ? 'text-rose-700'
                  : trCalc.loadingPercentAfter > 85
                    ? 'text-amber-700'
                    : 'text-emerald-700'
              }`}
            >
              {trCalc.loadingPercentAfter}%
            </div>
            <div className="mt-1 text-xs font-mono text-slate-600">
              Trước bù: {trCalc.loadingPercentBefore}% ({trCalc.loadBeforeKva} kVA)
            </div>
          </div>

          <div className="p-4 bg-slate-50 border border-slate-200 rounded">
            <div className="text-[11px] font-medium text-slate-500">
              Ngắn mạch đầu cực thứ cấp 0.4kV
            </div>
            <div className="mt-1 text-2xl font-mono tabular-nums font-bold text-slate-900">
              {trCalc.ik3SecondaryKa}{' '}
              <span className="text-xs font-normal text-slate-500">kA</span>
            </div>
            <div className="mt-1 text-xs font-mono text-slate-600">
              Xung kích ipk = {trCalc.ipkSecondaryKa} kA
            </div>
          </div>

          <div className="p-4 bg-slate-50 border border-slate-200 rounded">
            <div className="text-[11px] font-medium text-slate-500">
              Tổn thất & Hiệu suất MBA
            </div>
            <div className="mt-1 text-2xl font-mono tabular-nums font-bold text-slate-900">
              {trCalc.efficiencyPercent}%
            </div>
            <div className="mt-1 text-xs font-mono text-slate-600">
              Tổng tổn thất ΔP = {trCalc.totalLossesKw} kW
            </div>
          </div>
        </div>

        {/* Interactive Catalog Table */}
        <div className="border border-slate-200 rounded overflow-hidden">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-slate-50 border-b border-slate-200">
              <tr className="text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 px-3">Công suất (kVA)</th>
                <th className="py-2.5 px-3 text-right">In (A)</th>
                <th className="py-2.5 px-3 text-right">uk (%)</th>
                <th className="py-2.5 px-3 text-right">P0 / Pk (W)</th>
                <th className="py-2.5 px-3 text-right">Mang tải dự kiến</th>
                <th className="py-2.5 px-3">Đánh giá chọn máy</th>
                <th className="py-2.5 px-3 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {catalog.map((spec) => {
                const isActive = spec.kva === tr.kva;
                const estIn = (spec.kva * 1000) / (Math.sqrt(3) * 400);
                const estLoad = (trCalc.loadAfterKva / spec.kva) * 100;
                let verdict = 'Dự phòng lớn';
                let verdictColor = 'text-slate-600';
                if (estLoad > 100) {
                  verdict = '✖ Quá tải';
                  verdictColor = 'text-rose-700 font-medium';
                } else if (estLoad > 85) {
                  verdict = '▲ Mang tải cao';
                  verdictColor = 'text-amber-700 font-medium';
                } else if (estLoad >= 45) {
                  verdict = '● Tối ưu kinh tế (45–85%)';
                  verdictColor = 'text-emerald-700 font-semibold';
                }

                return (
                  <tr
                    key={spec.kva}
                    className={isActive ? 'bg-red-50/70' : 'hover:bg-slate-50'}
                  >
                    <td className="py-2 px-3 font-mono font-semibold text-slate-900">
                      {spec.kva} kVA
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700">
                      {estIn.toFixed(1)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600">
                      {spec.ukPercent.toFixed(1)}%
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600">
                      {spec.p0Watts} / {spec.pkWatts}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums font-medium">
                      {estLoad.toFixed(1)}%
                    </td>
                    <td className={`py-2 px-3 ${verdictColor}`}>{verdict}</td>
                    <td className="py-2 px-3 text-right">
                      {isActive ? (
                        <span className="text-xs font-semibold text-red-700">
                          Đang chọn
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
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
                            }))
                          }
                          className="px-2.5 py-1 text-[11px] font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded transition-colors"
                        >
                          Chọn máy này
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Section 2: Backup Generator, Sync Panel & ATS */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              2. Tính chọn Máy phát điện dự phòng, Tủ hòa đồng bộ & ATS
            </h2>
            <p className="text-xs text-slate-500">
              Tự động phân tích tải ưu tiên / toàn hệ thống · Nếu chọn từ 2 tổ máy trở lên sẽ tự động bổ sung Tủ hòa đồng bộ trên Sơ đồ đơn tuyến
            </p>
          </div>
          <div className="flex items-center gap-3">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={gen.enabled}
                onChange={(e) =>
                  onUpdateProject((p) => ({
                    ...p,
                    generator: { ...p.generator, enabled: e.target.checked },
                  }))
                }
                className="rounded border-slate-300 text-red-700"
              />
              <span>Trang bị Máy phát điện</span>
            </label>
            {gen.enabled && <StatusText status={genCalc.status} />}
          </div>
        </div>

        {gen.enabled && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="p-4 border border-slate-200 rounded space-y-3">
              <h3 className="text-xs font-semibold text-slate-800">
                Thông số tổ máy phát & ATS
              </h3>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Chế độ cấp tải khi mất điện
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
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded"
                >
                  <option value="PRIORITY_ONLY">Chỉ cấp tải ưu tiên & PCCC</option>
                  <option value="ALL_LOADS">Cấp 100% toàn bộ phụ tải</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Số lượng tổ máy
                  </label>
                  <select
                    value={gen.unitCount}
                    onChange={(e) =>
                      onUpdateProject((p) => ({
                        ...p,
                        generator: {
                          ...p.generator,
                          unitCount: Number(e.target.value),
                        },
                      }))
                    }
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded"
                  >
                    <option value={1}>1 máy (Đơn lẻ)</option>
                    <option value={2}>2 máy (Hòa đồng bộ)</option>
                    <option value={3}>3 máy (Hòa đồng bộ)</option>
                    <option value={4}>4 máy (Hòa đồng bộ)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Công suất 1 tổ (kVA)
                  </label>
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
                    className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded disabled:bg-slate-100"
                  >
                    {GENERATOR_RATINGS_KVA.map((k) => (
                      <option key={k} value={k}>
                        {k} kVA
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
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
                <span>Tự động chọn kVA tối ưu theo tải ({genCalc.recommendedUnitKva} kVA)</span>
              </label>

              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Cơ cấu chuyển nguồn ATS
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

            <div className="lg:col-span-2 p-4 border border-slate-200 rounded bg-slate-50/50 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-slate-800">
                  Kết quả chọn Máy phát điện, Cáp nguồn & ATS
                </h3>
                {genCalc.requiresSyncPanel && (
                  <span className="text-[11px] font-semibold text-red-700">
                    ● Có Tủ hòa đồng bộ {genCalc.syncPanelCode}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                <div>
                  <div className="text-slate-500 text-[11px]">Phụ tải chạy MPĐ</div>
                  <div className="font-mono text-lg font-bold text-slate-900">
                    {genCalc.requiredKva} kVA
                  </div>
                  <div className="font-mono text-[11px] text-slate-500">
                    {genCalc.requiredKw} kW (cos φ {genCalc.requiredCosPhi})
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 text-[11px]">Tổng công suất đặt MPĐ</div>
                  <div className="font-mono text-lg font-bold text-red-700">
                    {genCalc.unitCount} × {genCalc.unitKva} kVA
                  </div>
                  <div className="font-mono text-[11px] text-slate-600">
                    Tổng {genCalc.totalGenKva} kVA / {genCalc.totalGenKw} kW
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 text-[11px]">Mang tải / Ik3 MPĐ</div>
                  <div
                    className={`font-mono text-lg font-bold ${
                      genCalc.loadingPercent > 100
                        ? 'text-rose-700'
                        : genCalc.loadingPercent > 85
                          ? 'text-amber-700'
                          : 'text-emerald-700'
                    }`}
                  >
                    {genCalc.loadingPercent}%
                  </div>
                  <div className="font-mono text-[11px] text-slate-500">
                    Ik3 = {genCalc.ik3TotalKa} kA
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="flex justify-between">
                  <span className="text-slate-500">CB mỗi tổ máy phát:</span>
                  <span className="font-mono font-medium">{genCalc.unitBreakerLabel}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Cáp nhánh tổ MPĐ:</span>
                  <span className="font-mono font-medium">{genCalc.unitCableLabel}</span>
                </div>
                {genCalc.requiresSyncPanel && (
                  <>
                    <div className="flex justify-between">
                      <span className="text-slate-500">CB tổng {genCalc.syncPanelCode}:</span>
                      <span className="font-mono font-medium text-red-700">
                        {genCalc.syncBreakerLabel}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Cáp {genCalc.syncPanelCode} → ATS:</span>
                      <span className="font-mono font-medium">{genCalc.syncCableLabel}</span>
                    </div>
                  </>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-500">Tủ chuyển nguồn ATS:</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {genCalc.atsLabel}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Model đóng cắt đề xuất:</span>
                  <span className="font-medium text-slate-700">
                    {genCalc.unitBreakerModel}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Section 3: Capacitor Bank Sizing */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              3. Tính toán Bù công suất phản kháng (Tủ bù cos φ)
            </h2>
            <p className="text-xs text-slate-500">
              Công thức: Qb = Ptt × (tan φ1 − tan φ2) · Đảm bảo cos φ ≥ 0.90 theo quy định EVN (Tự động khóa liên động cắt khi chạy Máy phát điện)
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={cap.enabled}
              onChange={(e) =>
                onUpdateProject((p) => ({
                  ...p,
                  capacitor: { ...p.capacitor, enabled: e.target.checked },
                }))
              }
              className="rounded border-slate-300 text-red-700"
            />
            <span>Trang bị tủ bù hạ thế</span>
          </label>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="p-4 border border-slate-200 rounded space-y-3">
            <h3 className="text-xs font-semibold text-slate-800">
              Tham số thiết kế tủ bù
            </h3>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                Hệ số công suất mục tiêu (cos φ2)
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
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                Dung lượng mỗi cấp tụ (kVAr)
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
                    {s} kVAr / cấp
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                Cuộn kháng bảo vệ sóng hài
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
                <option value="NONE">Không dùng cuộn kháng</option>
                <option value="7_PERCENT">Cuộn kháng 7% (189Hz — Lọc hài bậc 5)</option>
                <option value="14_PERCENT">Cuộn kháng 14% (134Hz — Lọc hài bậc 3)</option>
              </select>
            </div>
          </div>

          <div className="lg:col-span-2 p-4 border border-slate-200 rounded bg-slate-50/50 space-y-3 text-xs">
            <h3 className="font-semibold text-slate-800">
              Kết quả tính toán & Chọn thiết bị tủ bù (VarSet / EasyCan)
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
              <div>
                <div className="text-slate-500 text-[11px]">Công suất bù cần thiết</div>
                <div className="font-mono text-lg font-bold text-slate-900">
                  {capCalc.requiredKvar} kVAr
                </div>
              </div>
              <div>
                <div className="text-slate-500 text-[11px]">Dung lượng lắp đặt</div>
                <div className="font-mono text-lg font-bold text-red-700">
                  {capCalc.installedKvar} kVAr
                </div>
                <div className="font-mono text-[11px] text-slate-600">
                  ({capCalc.recommendedSteps} cấp × {capCalc.stepSizeKvar} kVAr)
                </div>
              </div>
              <div>
                <div className="text-slate-500 text-[11px]">Cải thiện hệ số cos φ</div>
                <div className="font-mono text-lg font-bold text-emerald-700">
                  {capCalc.cosPhiBefore} → {capCalc.cosPhiAfter}
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="flex justify-between">
                <span className="text-slate-500">Dòng định mức tủ bù (Ib):</span>
                <span className="font-mono font-medium">{capCalc.ratedCurrentA} A</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">MCCB tổng tủ bù (1.43×Ib):</span>
                <span className="font-mono font-medium">
                  MCCB 3P {capCalc.breakerInA}A ({capCalc.breakerIcuKa}kA)
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Cáp cấp tủ bù:</span>
                <span className="font-mono font-medium">{capCalc.cableLabel}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Đánh giá phạt EVN:</span>
                <span
                  className={`font-medium ${
                    capCalc.evnCompliant ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {capCalc.evnCompliant
                    ? '● Đạt (≥ 0.90, không bị phạt)'
                    : '✖ Chưa đạt (< 0.90)'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
