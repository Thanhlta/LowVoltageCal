import { UPS_AUTONOMY_OPTIONS } from '../data/standards';
import { UpsAutonomySelect, autonomyLabel } from './UpsAutonomySelect';
import { isPanelKind } from '../utils/nodeKind';
import { useState } from 'react';
import { DEFAULT_UPS_CONFIG } from '../data/presets';
import {
  ATS_INTERLOCK_LABELS,
  PROTECTION_RELAY_LABELS,
  CAPACITOR_STEP_SIZES,
  GENERATOR_RATINGS_KVA,
  TRANSFORMER_CATALOG,
} from '../data/standards';
import { lookupTransformerSpec } from '../engine/calculator';
import {
  AtsInterlockType,
  ProtectionRelaySet,
  CalculatedNodeResult,
  DistributionNode,
  GeneratorOperationMode,
  Project,
  SystemCalculationResult,
} from '../types/electrical';
import {
  ensureProjectSubstations,
  syncLegacyProjectFields,
  updateMsbById,
  updateNodeInSubstations,
  updateSubstationById,
} from '../utils/treeHelpers';
import { StatusText } from './StatusText';
import { SharedSyncPanel } from './SharedSyncPanel';
import { resolveSharedSync } from '../engine/calculator';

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
  const substations = ensureProjectSubstations(project);
  const [selectedSubId, setSelectedSubId] = useState<string>(
    substations[0]?.id ?? 'sub-1'
  );
  const [selectedMsbId, setSelectedMsbId] = useState<string>(
    substations[0]?.msbs[0]?.id ?? project.rootMsb.id
  );

  const activeSub =
    substations.find((s) => s.id === selectedSubId) ?? substations[0];
  const activeSubCalc =
    calc.substations.find((s) => s.substationId === activeSub.id) ??
    calc.substations[0];

  const activeMsb =
    activeSub.msbs.find((m) => m.id === selectedMsbId) ?? activeSub.msbs[0];
  const activeMsbCalc =
    activeSubCalc.msbs.find((m) => m.msbId === activeMsb.id) ??
    activeSubCalc.msbs[0];

  const tr = activeSub.transformer;
  const trCalc = activeSubCalc.transformer;
  const cap = activeMsb.capacitor;
  const capCalc = activeMsbCalc.capacitor;
  const gen = activeMsb.generator;
  const genCalc = activeMsbCalc.generator;
  const catalog = TRANSFORMER_CATALOG[tr.type];

  const updateActiveSubstation = (
    updater: (sub: (typeof substations)[number]) => (typeof substations)[number]
  ) => {
    onUpdateProject((p) => {
      const subs = ensureProjectSubstations(p);
      return syncLegacyProjectFields({
        ...p,
        substations: updateSubstationById(subs, activeSub.id, updater),
      });
    });
  };

  const updateActiveMsb = (
    updater: (msb: (typeof activeSub.msbs)[number]) => (typeof activeSub.msbs)[number]
  ) => {
    onUpdateProject((p) => {
      const subs = ensureProjectSubstations(p);
      return syncLegacyProjectFields({
        ...p,
        substations: updateMsbById(subs, activeSub.id, activeMsb.id, updater),
      });
    });
  };

  return (
    <div className="h-full overflow-y-auto bg-white p-6 space-y-8">
      {/* Multi-Substation & Multi-MSB Selector Banner */}
      {(substations.length > 1 || activeSub.msbs.length > 1) && (
        <div className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                Tổng quan hệ thống đa Trạm biến áp &amp; đa Tủ tổng MSB
              </h2>
              <p className="text-[11px] text-slate-500">
                Chọn Trạm biến áp và Tủ tổng MSB cần tính chọn máy biến áp, máy phát điện &amp; tủ bù riêng biệt
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums text-slate-700">
              <span>
                Số trạm: <strong>{calc.totals.substationCount}</strong>
              </span>
              <span>
                Số tủ MSB: <strong>{calc.totals.msbCount}</strong>
              </span>
              <span>
                Tổng MBA: <strong>{calc.totals.totalTransformerKva} kVA</strong>
              </span>
              <span>
                Tổng sau bù: <strong>{calc.totals.totalLoadAfterKva} kVA</strong>
              </span>
              <span>
                Tổng bù: <strong>{calc.totals.totalCapacitorKvar} kVAr</strong>
              </span>
              {calc.totals.totalGenKva > 0 && (
                <span>
                  Tổng MPĐ: <strong>{calc.totals.totalGenKva} kVA</strong>
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200">
            <span className="text-[11px] font-semibold text-slate-500 mr-1">
              Trạm biến áp:
            </span>
            {substations.map((sub) => {
              const sCalc = calc.substations.find(
                (sc) => sc.substationId === sub.id
              );
              const isCurrent = sub.id === activeSub.id;
              return (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => {
                    setSelectedSubId(sub.id);
                    if (!sub.msbs.some((m) => m.id === selectedMsbId)) {
                      setSelectedMsbId(sub.msbs[0]?.id ?? '');
                    }
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded border transition-colors ${
                    isCurrent
                      ? 'bg-red-700 text-white border-red-700'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  <span className="font-mono font-bold">{sub.code}</span> ·{' '}
                  {sub.transformer.kva} kVA (
                  {sCalc?.transformer.loadingPercentAfter ?? 0}%)
                </button>
              );
            })}
          </div>

          {activeSub.msbs.length > 1 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold text-slate-500 mr-1">
                Tủ tổng MSB thuộc {activeSub.code}:
              </span>
              {activeSub.msbs.map((msb) => {
                const mCalc = activeSubCalc.msbs.find(
                  (mc) => mc.msbId === msb.id
                );
                const isCurrentMsb = msb.id === activeMsb.id;
                return (
                  <button
                    key={msb.id}
                    type="button"
                    onClick={() => setSelectedMsbId(msb.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded border transition-colors ${
                      isCurrentMsb
                        ? 'bg-slate-800 text-white border-slate-800'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    <span className="font-mono font-semibold">
                      {msb.rootMsb.code}
                    </span>{' '}
                    · {mCalc?.feederResult.apparentPowerKva ?? 0} kVA
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Section 1: Transformer Sizing */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              1. Tính chọn &amp; Kiểm tra Máy biến áp 22kV/0.4kV ({activeSub.code})
            </h2>
            <p className="text-xs text-slate-500">
              {tr.name} · So sánh dải công suất tiêu chuẩn TCVN 8525 với phụ tải thực tế sau bù ({trCalc.loadAfterKva} kVA · {activeSub.msbs.length} tủ MSB)
            </p>
          </div>
          <div className="flex items-center gap-3">
            <select
              value={tr.type}
              onChange={(e) => {
                const nextType = e.target.value as 'OIL' | 'DRY';
                const spec = lookupTransformerSpec(nextType, tr.kva);
                updateActiveSubstation((sub) => ({
                  ...sub,
                  transformer: {
                    ...sub.transformer,
                    type: nextType,
                    kva: spec.kva,
                    ukPercent: spec.ukPercent,
                    p0Watts: spec.p0Watts,
                    pkWatts: spec.pkWatts,
                    name: `MBA ${nextType === 'DRY' ? 'Khô' : 'Dầu'} ${sub.code} — ${spec.kva}kVA 22/0.4kV`,
                  },
                }));
              }}
              className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded"
            >
              <option value="OIL">Máy biến áp Dầu (ONAN)</option>
              <option value="DRY">Máy biến áp Khô (Cast Resin)</option>
            </select>
            <select
              title="Relay bảo vệ đầu vào MBA trên bản vẽ"
              value={tr.incomerRelays ?? 'BOTH'}
              onChange={(e) =>
                updateActiveSubstation((sub) => ({
                  ...sub,
                  transformer: { ...sub.transformer, incomerRelays: e.target.value as ProtectionRelaySet },
                }))
              }
              className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded"
            >
              {Object.entries(PROTECTION_RELAY_LABELS).map(([k, lbl]) => (
                <option key={k} value={k}>
                  Relay đầu vào MBA: {lbl}
                </option>
              ))}
            </select>
            <StatusText status={trCalc.status} />
          </div>
        </div>

        {/* Summary Metrics Row */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="p-4 bg-slate-50 border border-slate-200 rounded">
            <div className="text-[11px] font-medium text-slate-500">
              Công suất MBA đang chọn ({activeSub.code})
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
              Tổn thất &amp; Hiệu suất MBA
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
                const estIn = (spec.kva * 1000) / (Math.sqrt(3) * (project.settings.voltageLineV || 400));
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
                            updateActiveSubstation((sub) => ({
                              ...sub,
                              transformer: {
                                ...sub.transformer,
                                kva: spec.kva,
                                ukPercent: spec.ukPercent,
                                p0Watts: spec.p0Watts,
                                pkWatts: spec.pkWatts,
                                name: `MBA ${tr.type === 'DRY' ? 'Khô' : 'Dầu'} ${sub.code} — ${spec.kva}kVA 22/0.4kV`,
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
      <SharedSyncPanel project={project} calc={calc} onUpdateProject={onUpdateProject} />

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              2. Tính chọn Máy phát điện dự phòng, Tủ hòa đồng bộ &amp; ATS ({activeSub.code} · {activeMsb.rootMsb.code})
            </h2>
            <p className="text-xs text-slate-500">
              Tự động phân tích tải ưu tiên / toàn tủ {activeMsb.rootMsb.code} · Nếu chọn từ 2 tổ máy trở lên sẽ tự động bổ sung Tủ hòa đồng bộ trên Sơ đồ đơn tuyến
            </p>
          </div>
          <div className="flex items-center gap-3">
            {activeSub.msbs.length > 1 && (
              <select
                value={activeMsb.id}
                onChange={(e) => setSelectedMsbId(e.target.value)}
                className="px-2.5 py-1 text-xs font-mono bg-white border border-slate-300 rounded"
              >
                {activeSub.msbs.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.rootMsb.code}
                  </option>
                ))}
              </select>
            )}
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={gen.enabled}
                onChange={(e) =>
                  updateActiveMsb((msb) => ({
                    ...msb,
                    generator: { ...msb.generator, enabled: e.target.checked },
                  }))
                }
                className="rounded border-slate-300 text-red-700"
              />
              <span>Trang bị Máy phát điện</span>
            </label>
            {gen.enabled && <StatusText status={genCalc.status} />}
          </div>
        </div>
        {(() => {
          const ss = resolveSharedSync(project);
          return ss && ss.members.some((m) => m.msbId === activeMsb.id) ? (
            <div className="p-3 text-xs bg-sky-50 border border-sky-200 text-sky-900 rounded">
              {activeMsb.rootMsb.code} được cấp từ tủ hòa đồng bộ dùng chung <b>{ss.code}</b> (MPĐ chỉ cấp tải ưu tiên +
              PCCC của {activeMsb.rootMsb.code}). Số tổ / công suất máy phát chọn ở mục tủ SYNC phía trên; phần dưới đây
              chỉ dùng cho ATS, cáp và bảo vệ của {activeMsb.rootMsb.code}.
            </div>
          ) : null;
        })()}

        {gen.enabled && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="p-4 border border-slate-200 rounded space-y-3">
              <h3 className="text-xs font-semibold text-slate-800">
                Thông số tổ máy phát &amp; ATS ({activeMsb.rootMsb.code})
              </h3>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Chế độ cấp tải khi mất điện
                </label>
                <select
                  value={gen.operationMode}
                  onChange={(e) =>
                    updateActiveMsb((msb) => ({
                      ...msb,
                      generator: {
                        ...msb.generator,
                        operationMode: e.target.value as GeneratorOperationMode,
                      },
                    }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded"
                >
                  <option value="PRIORITY_ONLY">Chỉ cấp tải ưu tiên &amp; PCCC</option>
                  <option value="ALL_LOADS">Cấp 100% toàn bộ tải (chỉ khi CĐT yêu cầu — dư công suất)</option>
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
                      updateActiveMsb((msb) => ({
                        ...msb,
                        generator: {
                          ...msb.generator,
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
                      updateActiveMsb((msb) => ({
                        ...msb,
                        generator: {
                          ...msb.generator,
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
                    updateActiveMsb((msb) => ({
                      ...msb,
                      generator: { ...msb.generator, autoSelect: e.target.checked },
                    }))
                  }
                  className="rounded border-slate-300 text-red-700"
                />
                <span>
                  Tự động chọn kVA tối ưu theo tải ({genCalc.recommendedUnitKva} kVA)
                </span>
              </label>

              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Cơ cấu chuyển nguồn ATS
                </label>
                <select
                  value={gen.atsInterlockType}
                  onChange={(e) =>
                    updateActiveMsb((msb) => ({
                      ...msb,
                      generator: {
                        ...msb.generator,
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

              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Relay bảo vệ đầu vào MPĐ (bản vẽ)
                </label>
                <select
                  value={gen.incomerRelays ?? 'BOTH'}
                  onChange={(e) =>
                    updateActiveMsb((msb) => ({
                      ...msb,
                      generator: { ...msb.generator, incomerRelays: e.target.value as ProtectionRelaySet },
                    }))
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
            </div>

            <div className="lg:col-span-2 p-4 border border-slate-200 rounded bg-slate-50/50 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-slate-800">
                  Kết quả chọn Máy phát điện, Cáp nguồn &amp; ATS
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
              3. Tính toán Bù công suất phản kháng — Tủ bù cos φ ({activeSub.code} · {activeMsb.rootMsb.code})
            </h2>
            <p className="text-xs text-slate-500">
              Công thức: Qb = Ptt × (tan φ1 − tan φ2) · Đảm bảo cos φ ≥ 0.90 theo quy định EVN (Tự động khóa liên động cắt khi chạy Máy phát điện)
            </p>
          </div>
          <div className="flex items-center gap-3">
            {activeSub.msbs.length > 1 && (
              <select
                value={activeMsb.id}
                onChange={(e) => setSelectedMsbId(e.target.value)}
                className="px-2.5 py-1 text-xs font-mono bg-white border border-slate-300 rounded"
              >
                {activeSub.msbs.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.rootMsb.code}
                  </option>
                ))}
              </select>
            )}
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={cap.enabled}
                onChange={(e) =>
                  updateActiveMsb((msb) => ({
                    ...msb,
                    capacitor: { ...msb.capacitor, enabled: e.target.checked },
                  }))
                }
                className="rounded border-slate-300 text-red-700"
              />
              <span>Trang bị tủ bù hạ thế</span>
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="p-4 border border-slate-200 rounded space-y-3">
            <h3 className="text-xs font-semibold text-slate-800">
              Tham số thiết kế tủ bù ({activeMsb.rootMsb.code})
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
                  updateActiveMsb((msb) => ({
                    ...msb,
                    capacitor: {
                      ...msb.capacitor,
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
                  updateActiveMsb((msb) => ({
                    ...msb,
                    capacitor: {
                      ...msb.capacitor,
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
                  updateActiveMsb((msb) => ({
                    ...msb,
                    capacitor: {
                      ...msb.capacitor,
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
              Kết quả tính toán &amp; Chọn thiết bị tủ bù (VarSet / EasyCan)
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

      {/* Section 4: Hệ thống Tủ điện có UPS dự phòng & Phương án tính chọn công suất */}
      {(() => {
        const panelNodes: Array<{
          res: CalculatedNodeResult;
          node: DistributionNode;
        }> = [];
        const collectPanels = (node: DistributionNode) => {
          if (isPanelKind(node.kind)) {
            const res = calc.nodesById[node.id];
            if (res) panelNodes.push({ res, node });
            node.children.forEach(collectPanels);
          }
        };
        substations.forEach((s) => s.msbs.forEach((m) => collectPanels(m.rootMsb)));
        const upsPanels = panelNodes.filter((p) => p.res.ups?.enabled);

        const togglePanelUps = (nodeId: string, enable: boolean) => {
          onUpdateProject((p) => {
            const subs = ensureProjectSubstations(p);
            return syncLegacyProjectFields({
              ...p,
              substations: updateNodeInSubstations(subs, nodeId, (n) => ({
                ...n,
                ups: {
                  ...DEFAULT_UPS_CONFIG,
                  ...(n.ups || {}),
                  enabled: enable,
                },
              })),
            });
          });
        };

        const setPanelAutonomy = (nodeIds: string[], minutes: number) => {
          onUpdateProject((p) => {
            let subs = ensureProjectSubstations(p);
            for (const id of nodeIds) {
              subs = updateNodeInSubstations(subs, id, (n) => ({
                ...n,
                ups: { ...DEFAULT_UPS_CONFIG, ...(n.ups || {}), autonomyMinutes: minutes },
              }));
            }
            return syncLegacyProjectFields({ ...p, substations: subs });
          });
        };

        return (
          <section className="bg-white border border-slate-200 rounded p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  4. Hệ thống Tủ điện có UPS dự phòng (Bộ lưu điện Online — IEC 62040)
                </h2>
                <p className="text-xs text-slate-500">
                  Kích hoạt nhanh UPS cho từng tủ MSB / DB và theo dõi công suất khả dụng, dòng chỉnh lưu &amp; ắc quy
                </p>
              </div>
              <div className="text-xs font-mono tabular-nums font-semibold text-red-700">
                {upsPanels.length > 0
                  ? `${upsPanels.length} tủ có UPS · Tổng lắp đặt ${calc.totals.totalUpsKva} kVA`
                  : 'Chưa có tủ nào bật UPS'}
                {upsPanels.length > 1 && (
                  <label className="mt-1 flex items-center justify-end gap-1.5 font-sans font-normal text-slate-600">
                    <span>Backup cho tất cả tủ UPS:</span>
                    <select
                      value=""
                      onChange={(e) => {
                        const m = Number(e.target.value);
                        if (m) setPanelAutonomy(upsPanels.map((x) => x.node.id), m);
                      }}
                      className="px-2 py-1 text-xs font-mono bg-white border border-slate-300 rounded"
                    >
                      <option value="">— chọn —</option>
                      {UPS_AUTONOMY_OPTIONS.map((m) => (
                        <option key={m} value={m}>
                          {autonomyLabel(m)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            </div>

            {/* Phương án tính toán chọn công suất UPS */}
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded space-y-2 text-xs">
              <div className="font-semibold text-slate-800">
                Phương án tính toán chọn công suất UPS chuẩn kỹ thuật:
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-[11.5px] text-slate-700 leading-relaxed">
                <div className="space-y-1">
                  <div>
                    <span className="font-semibold text-slate-900">1. Công suất UPS tối thiểu (kVA):</span>{' '}
                    <span className="font-mono text-red-700">
                      S_UPS_min = max(S_tải × K_dp × K_xung ; P_tải × K_dp × K_xung / PF_UPS)
                    </span>
                  </div>
                  <div className="text-slate-500">
                    • K_dp = 1.25 (vận hành tối ưu ≤ 80% tải); PF_UPS = 0.9–1.0; K_xung = 1.25 nếu tủ có tải động cơ/HVAC.
                  </div>
                </div>
                <div className="space-y-1">
                  <div>
                    <span className="font-semibold text-slate-900">2. Dòng đầu vào &amp; Ắc quy DC:</span>{' '}
                    <span className="font-mono text-red-700">
                      I_in = (P_tải / η_UPS) × K_nạp / (√3 × U × 0.99)
                    </span>
                  </div>
                  <div className="text-slate-500">
                    • Dãy ắc quy: <span className="font-mono">E = P_tải × (t/60) / 0.93 ; C_aq = E / k_xả(t)</span> · N+1: lắp tổng (N + 1) bộ.
                  </div>
                </div>
              </div>
            </div>

            {/* Quick toggle + summary table across all DB / MSB panels */}
            <div className="overflow-x-auto border border-slate-200 rounded">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="py-2 px-3">UPS</th>
                    <th className="py-2 px-3">Trạm / MSB</th>
                    <th className="py-2 px-3">Tủ điện</th>
                    <th className="py-2 px-3 text-right">P / S tải</th>
                    <th className="py-2 px-3 text-right">S_UPS min</th>
                    <th className="py-2 px-3">Cấu hình chọn</th>
                    <th className="py-2 px-3 text-right">Mang tải</th>
                    <th className="py-2 px-3 text-right">I_in (kèm nạp)</th>
                    <th className="py-2 px-3">Thời gian backup</th>
                    <th className="py-2 px-3">Ắc quy DC</th>
                    <th className="py-2 px-3">Trạng thái</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {panelNodes.map(({ res, node }) => {
                    const u = res.ups;
                    return (
                      <tr key={node.id} className={u?.enabled ? 'bg-red-50/30' : 'hover:bg-slate-50'}>
                        <td className="py-2 px-3">
                          <input
                            type="checkbox"
                            checked={!!u?.enabled}
                            onChange={(e) => togglePanelUps(node.id, e.target.checked)}
                            aria-label={`Bật UPS cho ${node.code}`}
                            className="rounded border-slate-300 text-red-700 focus:ring-red-600 cursor-pointer"
                          />
                        </td>
                        <td className="py-2 px-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                          {res.substationCode} · {res.msbCode}
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          <span className="font-mono font-semibold text-slate-800">{node.code}</span>{' '}
                          <span className="text-slate-600">— {node.name}</span>
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">
                          {res.activePowerKw}kW / {res.apparentPowerKva}kVA
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700">
                          {u?.enabled ? `${u.minRequiredKva} kVA` : '—'}
                        </td>
                        <td className="py-2 px-3 font-mono whitespace-nowrap font-medium text-slate-900">
                          {u?.enabled
                            ? `${u.totalUnits}×${u.unitKva}kVA (${u.redundancy === 'N_PLUS_1' ? 'N+1' : 'N'})`
                            : 'Không dùng UPS'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold">
                          {u?.enabled ? `${u.loadingPercent}%` : '—'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-red-700 font-medium">
                          {u?.enabled ? `${u.inputCurrentWithChargeA}A` : '—'}
                        </td>
                        <td className="py-1.5 px-3 min-w-[150px]">
                          {u?.enabled ? (
                            <UpsAutonomySelect
                              value={node.ups?.autonomyMinutes ?? u.autonomyMinutes}
                              onChange={(m) => setPanelAutonomy([node.id], m)}
                            />
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-2 px-3 font-mono text-[11px] whitespace-nowrap" title={u?.batteryLabel}>
                          {u?.enabled
                            ? `${u.dcBusVoltageV}V/${u.batteryBankAh}Ah · nạp ${u.chargePowerKw ?? 0}kW`
                            : '—'}
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          {u?.enabled ? <StatusText status={u.status} /> : <span className="text-slate-400">—</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        );
      })()}
    </div>
  );
}
