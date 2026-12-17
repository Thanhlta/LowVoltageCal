import { isPanelKind } from '../utils/nodeKind';
import { FileSpreadsheet, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Project, SystemCalculationResult } from '../types/electrical';
import { SelectionTarget } from './DistributionTree';
import { StatusText } from './StatusText';

interface LoadScheduleTableProps {
  project: Project;
  calc: SystemCalculationResult;
  selection: SelectionTarget;
  onSelectTarget: (target: SelectionTarget) => void;
  onOpenExcelImport: () => void;
}

export function LoadScheduleTable({
  calc,
  selection,
  onSelectTarget,
  onOpenExcelImport,
}: LoadScheduleTableProps) {
  const [query, setQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'ALL' | 'PANELS' | 'ISSUES'>('ALL');
  const [scopeFilter, setScopeFilter] = useState<string>('ALL');

  const isMultiScope = calc.totals.msbCount > 1;

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return calc.orderedNodes.filter((r) => {
      if (scopeFilter.startsWith('sub:')) {
        const subId = scopeFilter.slice(4);
        if (r.substationId !== subId) return false;
      } else if (scopeFilter.startsWith('msb:')) {
        const msbId = scopeFilter.slice(4);
        if (r.msbId !== msbId) return false;
      }
      if (filterMode === 'PANELS' && r.kind === 'LOAD') return false;
      if (filterMode === 'ISSUES' && r.status === 'PASS') return false;
      if (q) {
        return (
          r.code.toLowerCase().includes(q) ||
          r.name.toLowerCase().includes(q) ||
          r.substationCode.toLowerCase().includes(q) ||
          r.msbCode.toLowerCase().includes(q) ||
          r.cableLabel.toLowerCase().includes(q) ||
          r.equipmentSeries.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [calc.orderedNodes, query, filterMode, scopeFilter]);

  return (
    <div className="h-full flex flex-col bg-white overflow-hidden">
      {/* Toolbar */}
      <div className="px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3">
          <h2 className="text-sm font-semibold text-slate-900">
            Bảng tổng hợp Phụ tải, Chọn cáp &amp; Thiết bị đóng cắt
          </h2>
          <span className="text-xs text-slate-500">
            {rows.length} mạch / tủ điện
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenExcelImport}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded transition-colors whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Nhập từ Excel</span>
          </button>

          {isMultiScope && (
            <select
              value={scopeFilter}
              onChange={(e) => setScopeFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-medium bg-slate-50 border border-slate-300 rounded text-slate-700"
            >
              <option value="ALL">
                Tất cả ({calc.totals.substationCount} TBA · {calc.totals.msbCount} MSB)
              </option>
              {calc.substations.map((sub) => (
                <optgroup
                  key={sub.substationId}
                  label={`${sub.substationCode} (${sub.transformer.loadAfterKva} kVA)`}
                >
                  <option value={`sub:${sub.substationId}`}>
                    Cả trạm {sub.substationCode}
                  </option>
                  {sub.msbs.map((msb) => (
                    <option key={msb.msbId} value={`msb:${msb.msbId}`}>
                      ↳ {sub.substationCode} · {msb.msbCode}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          )}

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm mã lộ, tên tải, cáp..."
              className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded w-52 focus:outline-none focus:bg-white focus:ring-2 focus:ring-red-600"
            />
          </div>

          <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded border border-slate-200">
            <button
              type="button"
              onClick={() => setFilterMode('ALL')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                filterMode === 'ALL'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Tất cả
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('PANELS')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                filterMode === 'PANELS'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Chỉ tủ điện
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('ISSUES')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                filterMode === 'ISSUES'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Có cảnh báo ({calc.totalWarningCount + calc.totalFailCount})
            </button>
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="flex-1 overflow-auto">
        {rows.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center p-8 text-center">
            <p className="text-sm font-medium text-slate-700">
              Không tìm thấy mạch điện phù hợp với bộ lọc
            </p>
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setFilterMode('ALL');
                setScopeFilter('ALL');
              }}
              className="mt-3 px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded"
            >
              Xóa bộ lọc
            </button>
          </div>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 z-10">
              <tr className="text-[11px] font-semibold text-slate-600">
                {isMultiScope && (
                  <th className="py-2.5 px-3 whitespace-nowrap">Trạm / MSB</th>
                )}
                <th className="py-2.5 px-3 whitespace-nowrap">Mã lộ</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Tên tủ / Phụ tải</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">P đặt (kW)</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap" title="Ksd của phụ tải / Kdt của tủ">
                  Ksd / Kdt
                </th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">P tt (kW)</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">S tt (kVA)</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">cos φ</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Kat</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Ib (A)</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Cáp chọn</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Iz (A)</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Ống HDPE / Thang cáp</th>
                <th className="py-2.5 px-3 whitespace-nowrap">CB đề xuất</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Hãng &amp; Model thiết bị</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">ΔU tổng (%)</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Trạng thái</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {rows.map((row) => {
                const isSelected =
                  selection.type === 'NODE' && selection.nodeId === row.nodeId;
                const isPanel = isPanelKind(row.kind);
                return (
                  <tr
                    key={row.nodeId}
                    onClick={() => onSelectTarget({ type: 'NODE', nodeId: row.nodeId })}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-red-50/75'
                        : isPanel
                          ? 'bg-slate-50/60 hover:bg-slate-100/80 font-medium'
                          : 'hover:bg-slate-50'
                    }`}
                  >
                    {isMultiScope && (
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                        {row.substationCode} · {row.msbCode}
                      </td>
                    )}
                    <td className="py-2.5 px-3 font-mono font-semibold text-slate-700 whitespace-nowrap">
                      <span
                        style={{ paddingLeft: `${row.level * 10}px` }}
                        className="inline-block"
                      >
                        {row.code}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-900 max-w-[260px]">
                      <div className="truncate">{row.name}</div>
                      {row.kind === 'MSB' && calc.msbsById[row.msbId] && (
                        <div className="text-[10.5px] font-mono text-red-700 truncate">
                          Busbar {calc.msbsById[row.msbId].busbar.material}{' '}
                          {calc.msbsById[row.msbId].busbar.ratedCurrentA}A (
                          {calc.msbsById[row.msbId].busbar.barSizeMm}) · Tải Ib=
                          {calc.msbsById[row.msbId].busbar.loadCurrentA}A (
                          {calc.msbsById[row.msbId].busbar.loadingPercent}%)
                        </div>
                      )}
                      {row.ups?.enabled && (
                        <div className="text-[10.5px] font-mono text-blue-700 truncate">
                          {row.ups.label} ({row.ups.redundancy === 'N_PLUS_1' ? 'N+1' : 'N'}) · Tải{' '}
                          {row.ups.loadingPercent}% · Iin={row.ups.inputCurrentWithChargeA}A ·{' '}
                          {row.ups.dcBusVoltageV}V/{row.ups.batteryBankAh}Ah
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                      {row.installedKw.toFixed(1)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {row.kFactor !== undefined ? `${row.kFactorKind ?? ''} ${row.kFactor.toFixed(2)}` : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-slate-900">
                      {row.activePowerKw.toFixed(1)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                      {row.apparentPowerKva.toFixed(1)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                      {row.cosPhi.toFixed(2)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                      {row.safetyFactor.toFixed(2)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-red-700">
                      {row.designCurrentA.toFixed(1)}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-800 whitespace-nowrap">
                      {row.isSpare ? (
                        <div className="text-slate-400">— (dự phòng)</div>
                      ) : (
                        <>
                          <div>{row.cableLabel}</div>
                          <div className="text-[10.5px] text-slate-500">
                            N={row.neutralSectionMm2 > 0 ? `${row.neutralSectionMm2}mm²` : '—'} · PE={row.peSectionMm2}mm²
                          </div>
                        </>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                      {row.isSpare ? '—' : row.correctedAmpacityA.toFixed(0)}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <div
                        className={`font-mono font-medium ${
                          row.raceway.status === 'FAIL'
                            ? 'text-rose-700'
                            : row.raceway.status === 'WARNING'
                              ? 'text-amber-700'
                              : 'text-slate-800'
                        }`}
                      >
                        {row.raceway.sizeLabel}
                      </div>
                      <div className="text-[10.5px] font-mono text-slate-500">
                        {row.raceway.kind !== 'NONE'
                          ? `OD=${row.raceway.cableOdMm}mm · Đầy ${row.raceway.fillPercent}%`
                          : `OD=${row.raceway.cableOdMm}mm`}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-800 whitespace-nowrap">
                      {row.breakerLabel}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                      <span className="font-medium text-slate-900">
                        {row.breakerBrandLabel}
                      </span>{' '}
                      <span className="text-slate-400">·</span>{' '}
                      <span>{row.equipmentSeries}</span>
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono tabular-nums font-medium ${
                        row.cumulativeDropPercent > row.allowedDropPercent
                          ? 'text-rose-700'
                          : 'text-slate-700'
                      }`}
                    >
                      {row.cumulativeDropPercent.toFixed(2)}%
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <StatusText status={row.status} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
