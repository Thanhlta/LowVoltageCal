import { useMemo, useState } from 'react';
import { Project, SystemCalculationResult } from '../types/electrical';
import { SelectionTarget } from './DistributionTree';
import { StatusText } from './StatusText';

interface ShortCircuitTableProps {
  project: Project;
  calc: SystemCalculationResult;
  selection: SelectionTarget;
  onSelectTarget: (target: SelectionTarget) => void;
}

export function ShortCircuitTable({
  calc,
  selection,
  onSelectTarget,
}: ShortCircuitTableProps) {
  const isMultiScope = calc.totals.msbCount > 1;
  const firstMsb = calc.substations[0]?.msbs[0];
  const [selectedMsbId, setSelectedMsbId] = useState<string>(
    firstMsb?.msbId ?? ''
  );
  const [tableScope, setTableScope] = useState<'ALL' | 'SELECTED'>('ALL');

  const activeMsb =
    calc.msbsById[selectedMsbId] ?? firstMsb;
  const activeSub =
    calc.substations.find((s) => s.substationId === activeMsb?.substationId) ??
    calc.substations[0];

  const tr = activeSub.transformer;
  const msbNode = activeMsb?.feederResult ?? calc.orderedNodes[0];
  const l1 = msbNode?.phaseCurrentsA.L1 ?? 0;
  const l2 = msbNode?.phaseCurrentsA.L2 ?? 0;
  const l3 = msbNode?.phaseCurrentsA.L3 ?? 0;
  const maxPhase = Math.max(1, l1, l2, l3);
  const imbalance = activeMsb?.phaseImbalancePercent ?? calc.phaseImbalancePercent;

  const displayedRows = useMemo(() => {
    if (!isMultiScope || tableScope === 'ALL' || !activeMsb) {
      return calc.orderedNodes;
    }
    return calc.orderedNodes.filter((r) => r.msbId === activeMsb.msbId);
  }, [calc.orderedNodes, isMultiScope, tableScope, activeMsb]);

  return (
    <div className="h-full flex flex-col bg-white overflow-hidden">
      {/* Header & Impedance/Phase Strip */}
      <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/60 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Tính toán Ngắn mạch (IEC 60909), Sụt áp &amp; Phối hợp Chọn lọc
            </h2>
            <p className="text-xs text-slate-500">
              Kiểm tra dòng cắt Icu, dòng ngắn mạch 1 pha cực tiểu Ik1 min, chiều dài bảo vệ Lmax và ổn định nhiệt cáp Smin
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums">
            {isMultiScope && (
              <div className="flex items-center gap-2 font-sans">
                <select
                  value={activeMsb?.msbId ?? ''}
                  onChange={(e) => setSelectedMsbId(e.target.value)}
                  className="px-2.5 py-1 text-xs font-medium bg-white border border-slate-300 rounded text-slate-800"
                >
                  {calc.substations.map((sub) =>
                    sub.msbs.map((msb) => (
                      <option key={msb.msbId} value={msb.msbId}>
                        {sub.substationCode} · {msb.msbCode}
                      </option>
                    ))
                  )}
                </select>
                <button
                  type="button"
                  onClick={() =>
                    setTableScope((prev) => (prev === 'ALL' ? 'SELECTED' : 'ALL'))
                  }
                  className={`px-2.5 py-1 text-xs font-medium rounded border transition-colors ${
                    tableScope === 'SELECTED'
                      ? 'bg-red-700 text-white border-red-700'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  {tableScope === 'SELECTED' ? 'Đang lọc MSB này' : 'Hiện tất cả'}
                </button>
              </div>
            )}
            <span>
              Z_lưới ({activeSub.substationCode}): {(tr.rGridOhm * 1000).toFixed(2)} + j
              {(tr.xGridOhm * 1000).toFixed(2)} mΩ
            </span>
            <span className="text-slate-300">|</span>
            <span>
              Z_MBA: {(tr.rTransformerOhm * 1000).toFixed(2)} + j
              {(tr.xTransformerOhm * 1000).toFixed(2)} mΩ
            </span>
          </div>
        </div>

        {/* Phase Balance Strip */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 pt-3 border-t border-slate-200">
          <div className="flex flex-col justify-center">
            <span className="text-[11px] font-medium text-slate-500">
              Cân bằng pha tại thanh cái {activeMsb?.msbCode ?? 'MSB'}
            </span>
            <span
              className={`text-sm font-mono tabular-nums font-semibold ${
                imbalance > 15 ? 'text-amber-700' : 'text-emerald-700'
              }`}
            >
              Độ lệch pha: {imbalance}%{' '}
              {imbalance <= 15 ? '(● Đạt ≤ 15%)' : '(▲ Lệch cao)'}
            </span>
          </div>
          {[
            { label: 'Pha L1', val: l1, color: 'bg-amber-600' },
            { label: 'Pha L2', val: l2, color: 'bg-emerald-600' },
            { label: 'Pha L3', val: l3, color: 'bg-blue-700' },
          ].map((ph) => (
            <div key={ph.label} className="space-y-1">
              <div className="flex justify-between text-xs font-mono tabular-nums">
                <span className="font-semibold text-slate-700">{ph.label}</span>
                <span className="text-slate-900">{ph.val.toFixed(1)} A</span>
              </div>
              <div className="h-2 bg-slate-200 rounded-sm overflow-hidden">
                <div
                  className={`h-full ${ph.color}`}
                  style={{ width: `${Math.min(100, (ph.val / maxPhase) * 100)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Short-circuit & Voltage Drop Table */}
      <div className="flex-1 overflow-auto">
        <table className="w-full text-left border-collapse">
          <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 z-10">
            <tr className="text-[11px] font-semibold text-slate-600">
              {isMultiScope && (
                <th className="py-2.5 px-3 whitespace-nowrap">Trạm / MSB</th>
              )}
              <th className="py-2.5 px-3 whitespace-nowrap">Mã lộ</th>
              <th className="py-2.5 px-3 whitespace-nowrap">Tên mạch / Tủ</th>
              <th className="py-2.5 px-3 text-right whitespace-nowrap">Z tổng (mΩ)</th>
              <th className="py-2.5 px-3 text-right whitespace-nowrap">Ik3 max (kA)</th>
              <th className="py-2.5 px-3 text-right whitespace-nowrap">ipk (kA)</th>
              <th className="py-2.5 px-3 text-right whitespace-nowrap">Icu CB (kA)</th>
              <th className="py-2.5 px-3 text-right whitespace-nowrap">Ik1 min (kA)</th>
              <th className="py-2.5 px-3 text-right whitespace-nowrap">Lmax (m)</th>
              <th className="py-2.5 px-3 text-right whitespace-nowrap">Smin nhiệt (mm²)</th>
              <th className="py-2.5 px-3 text-right whitespace-nowrap">ΔU đoạn (%)</th>
              <th className="py-2.5 px-3 text-right whitespace-nowrap">ΔU tổng (%)</th>
              <th className="py-2.5 px-3 whitespace-nowrap">Chọn lọc CB</th>
              <th className="py-2.5 px-3 whitespace-nowrap">Trạng thái</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-xs">
            {displayedRows.map((row) => {
              const isSelected =
                selection.type === 'NODE' && selection.nodeId === row.nodeId;
              const icuFail = row.selectedBreakerIcuKa < row.upstreamIk3Ka;
              return (
                <tr
                  key={row.nodeId}
                  onClick={() => onSelectTarget({ type: 'NODE', nodeId: row.nodeId })}
                  className={`cursor-pointer transition-colors ${
                    isSelected ? 'bg-red-50/75' : 'hover:bg-slate-50'
                  }`}
                >
                  {isMultiScope && (
                    <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                      {row.substationCode} · {row.msbCode}
                    </td>
                  )}
                  <td className="py-2.5 px-3 font-mono font-semibold text-slate-700 whitespace-nowrap">
                    {row.code}
                  </td>
                  <td className="py-2.5 px-3 text-slate-900 max-w-[200px] truncate">
                    {row.name}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                    {(row.totalImpedance.zOhm * 1000).toFixed(2)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                    {row.ik3MaxKa.toFixed(2)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                    {row.ipkKa.toFixed(2)}
                  </td>
                  <td
                    className={`py-2.5 px-3 text-right font-mono tabular-nums font-medium ${
                      icuFail ? 'text-rose-700' : 'text-emerald-700'
                    }`}
                  >
                    {row.selectedBreakerIcuKa}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                    {row.ik1MinKa.toFixed(2)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                    {row.maxProtectedLengthM}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                    {row.minThermalSectionMm2.toFixed(1)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                    {row.segmentDropPercent.toFixed(2)}%
                  </td>
                  <td
                    className={`py-2.5 px-3 text-right font-mono tabular-nums font-semibold ${
                      row.cumulativeDropPercent > row.allowedDropPercent
                        ? 'text-rose-700'
                        : 'text-slate-900'
                    }`}
                  >
                    {row.cumulativeDropPercent.toFixed(2)}% / {row.allowedDropPercent}%
                  </td>
                  <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                    {row.selectivityLabel}
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    <StatusText status={row.status} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
