import { ModeLoadTable } from './ModeLoadTable';
import { Fragment } from 'react';
import { DEFAULT_TPL_FIRM_NAME, getDefaultTplLogoDataUrl } from '../data/tplLogo';
import { Project, SystemCalculationResult } from '../types/electrical';
import { ensureProjectSubstations } from '../utils/treeHelpers';
import { SldCanvas } from './SldCanvas';

interface PrintReportProps {
  project: Project;
  calc: SystemCalculationResult;
}

function formatViDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return isoDate;
}

export function PrintReport({ project, calc }: PrintReportProps) {
  const substations = ensureProjectSubstations(project);
  const isMultiScope = calc.totals.msbCount > 1;
  const effectiveLogo =
    project.logoDataUrl !== undefined
      ? project.logoDataUrl
      : getDefaultTplLogoDataUrl();

  return (
    <div className="hidden print-only bg-white text-slate-900 p-2 space-y-6">
      {/* Title Block matching Excel & PDF header */}
      <div className="border border-slate-400">
        <div className="grid grid-cols-12">
          <div className="col-span-3 border-r border-slate-400 p-2 flex items-center justify-center bg-white">
            {effectiveLogo ? (
              <img
                src={effectiveLogo}
                alt="Logo công ty"
                className="max-h-14 max-w-full object-contain"
              />
            ) : (
              <div className="text-center">
                <div className="text-sm font-bold text-red-700">TPLCONS · LOWVOLTAGECAL</div>
                <div className="text-[10px] font-mono text-slate-500">22kV / 0.4kV</div>
              </div>
            )}
          </div>
          <div className="col-span-9 divide-y divide-slate-300">
            <div className="px-3 py-1.5 text-sm font-bold text-red-700 uppercase">
              {project.designFirm || DEFAULT_TPL_FIRM_NAME}
            </div>
            <div className="px-3 py-1 text-xs font-semibold text-slate-900">
              Dự án: {project.name}
              {project.clientName ? ` · Chủ đầu tư: ${project.clientName}` : ''}
            </div>
            <div className="px-3 py-1 text-[11px] text-slate-600">
              Ngày xuất: {formatViDate(project.updatedAt)} · Kỹ sư thiết kế:{' '}
              {project.engineer || 'Chưa cập nhật'} · Địa điểm:{' '}
              {project.location || 'Chưa cập nhật'}
            </div>
          </div>
        </div>
      </div>

      <div className="border-b-2 border-red-700 pb-1.5 flex items-center justify-between">
        <span className="text-[11px] font-bold text-red-700 uppercase">
          THUYẾT MINH TÍNH TOÁN THIẾT KẾ ĐIỆN HẠ THẾ 22kV/0.4kV
        </span>
        <span className="text-[11px] font-mono text-slate-600">
          3P-4W 400/230V · 50Hz · {project.settings.standardLabel}
        </span>
      </div>

      {/* Section 1: MBA, Generator & Capacitor across all Substations & MSBs */}
      <section className="print-avoid-break">
        <h2 className="text-sm font-bold text-red-700 mb-2">
          1. Kết quả tính toán Nguồn điện: MBA 22/0.4kV, Máy phát điện dự phòng &amp; Tủ bù
        </h2>
        <table className="w-full border border-slate-300 text-xs border-collapse">
          <thead className="bg-slate-700 text-white">
            <tr>
              <th className="border border-slate-600 p-1.5 text-left">Thiết bị</th>
              <th className="border border-slate-600 p-1.5 text-right">Công suất</th>
              <th className="border border-slate-600 p-1.5 text-right">In / Ib (A)</th>
              <th className="border border-slate-600 p-1.5 text-right">Ptt (kW)</th>
              <th className="border border-slate-600 p-1.5 text-right">Stt / Thông số</th>
              <th className="border border-slate-600 p-1.5 text-right">cos φ / Cáp</th>
              <th className="border border-slate-600 p-1.5 text-right">Mang tải (%)</th>
              <th className="border border-slate-600 p-1.5 text-right">Ik3 / Đánh giá</th>
            </tr>
          </thead>
          <tbody>
            {calc.substations.map((subCalc) => {
              const subCfg =
                substations.find((s) => s.id === subCalc.substationId) ??
                substations[0];
              const tr = subCalc.transformer;
              return (
                <Fragment key={subCalc.substationId}>
                  <tr>
                    <td className="border border-slate-300 p-1.5 font-semibold">
                      [{subCalc.substationCode}] {subCfg.transformer.name}
                    </td>
                    <td className="border border-slate-300 p-1.5 text-right font-mono">
                      {subCfg.transformer.kva} kVA
                    </td>
                    <td className="border border-slate-300 p-1.5 text-right font-mono">
                      {tr.ratedCurrentA} A
                    </td>
                    <td className="border border-slate-300 p-1.5 text-right font-mono">
                      {tr.loadAfterKw}
                    </td>
                    <td className="border border-slate-300 p-1.5 text-right font-mono">
                      {tr.loadAfterKva} kVA
                    </td>
                    <td className="border border-slate-300 p-1.5 text-right font-mono">
                      {tr.cosPhiBefore} → {tr.cosPhiAfter}
                    </td>
                    <td className="border border-slate-300 p-1.5 text-right font-mono font-semibold">
                      {tr.loadingPercentAfter}%
                    </td>
                    <td className="border border-slate-300 p-1.5 text-right font-mono font-semibold">
                      {tr.ik3SecondaryKa} kA
                    </td>
                  </tr>
                  {tr.modeLoads && (
                    <tr>
                      <td colSpan={8} className="border border-slate-300 p-1.5">
                        <ModeLoadTable
                          modeLoads={tr.modeLoads}
                          transformerKva={subCfg.transformer.kva}
                          generators={subCalc.msbs.map((m) => m.generator)}
                          governingMode={tr.governingMode}
                          transformerDesignKva={tr.designKva}
                          reservePercent={tr.devReservePercent}
                          fireKeepsEssential={tr.fireKeepsEssential}
                        />
                      </td>
                    </tr>
                  )}

                  {subCalc.msbs.map((msbCalc) => {
                    const msbCfg = subCfg.msbs.find((m) => m.id === msbCalc.msbId);
                    const busbar = msbCalc.busbar;
                    const cap = msbCalc.capacitor;
                    const gen = msbCalc.generator;
                    return (
                      <Fragment key={msbCalc.msbId}>
                        <tr className="bg-slate-50/70">
                          <td className="border border-slate-300 p-1.5 font-medium">
                            [{subCalc.substationCode} · {msbCalc.msbCode}] Thanh cái tổng Busbar ({busbar.material} {busbar.barSizeMm})
                          </td>
                          <td className="border border-slate-300 p-1.5 text-right font-mono font-semibold">
                            In={busbar.ratedCurrentA} A
                          </td>
                          <td className="border border-slate-300 p-1.5 text-right font-mono font-semibold text-red-700">
                            Ib={busbar.loadCurrentA} A
                          </td>
                          <td className="border border-slate-300 p-1.5 text-right font-mono">
                            {msbCalc.feederResult.activePowerKw}
                          </td>
                          <td className="border border-slate-300 p-1.5 text-right font-mono">
                            {msbCalc.feederResult.apparentPowerKva} kVA
                          </td>
                          <td className="border border-slate-300 p-1.5 text-right font-mono">
                            {busbar.poles}
                          </td>
                          <td className="border border-slate-300 p-1.5 text-right font-mono font-semibold">
                            {busbar.loadingPercent}%
                          </td>
                          <td className="border border-slate-300 p-1.5 text-right font-mono">
                            Icw={busbar.icwKa} kA
                          </td>
                        </tr>
                        {cap.enabled && (
                          <tr className="bg-slate-50">
                            <td className="border border-slate-300 p-1.5 font-medium">
                              [{subCalc.substationCode} · {msbCalc.msbCode}] Tủ bù ({cap.recommendedSteps} × {cap.stepSizeKvar} kVAr)
                            </td>
                            <td className="border border-slate-300 p-1.5 text-right font-mono">
                              {cap.installedKvar} kVAr
                            </td>
                            <td className="border border-slate-300 p-1.5 text-right font-mono">
                              {cap.ratedCurrentA} A
                            </td>
                            <td className="border border-slate-300 p-1.5 text-right font-mono">—</td>
                            <td className="border border-slate-300 p-1.5 text-right font-mono">
                              MCCB {cap.breakerInA}A ({cap.breakerIcuKa}kA)
                            </td>
                            <td className="border border-slate-300 p-1.5 text-right font-mono">
                              {cap.cableLabel}
                            </td>
                            <td className="border border-slate-300 p-1.5 text-right font-mono" colSpan={2}>
                              {cap.evnCompliant ? 'Đạt chuẩn EVN (≥0.90)' : 'Dưới 0.90'}
                            </td>
                          </tr>
                        )}
                        {gen.enabled && (
                          <>
                            <tr>
                              <td className="border border-slate-300 p-1.5 font-medium">
                                [{subCalc.substationCode} · {msbCalc.msbCode}] {msbCfg?.generator.name || 'Máy phát điện'} ({gen.unitCount}×{gen.unitKva} kVA)
                              </td>
                              <td className="border border-slate-300 p-1.5 text-right font-mono">
                                {gen.totalGenKva} kVA
                              </td>
                              <td className="border border-slate-300 p-1.5 text-right font-mono">
                                {gen.totalRatedCurrentA} A
                              </td>
                              <td className="border border-slate-300 p-1.5 text-right font-mono">
                                {gen.requiredKw}
                              </td>
                              <td className="border border-slate-300 p-1.5 text-right font-mono">
                                {gen.requiredKva} kVA
                              </td>
                              <td className="border border-slate-300 p-1.5 text-right font-mono">
                                {gen.unitCableLabel}
                              </td>
                              <td className="border border-slate-300 p-1.5 text-right font-mono font-semibold">
                                {gen.loadingPercent}%
                              </td>
                              <td className="border border-slate-300 p-1.5 text-right font-mono">
                                Ik3={gen.ik3TotalKa}kA · {gen.unitBreakerLabel}
                              </td>
                            </tr>
                            <tr className="bg-slate-50">
                              <td className="border border-slate-300 p-1.5 font-medium">
                                [{subCalc.substationCode} · {msbCalc.msbCode}]{' '}
                                {gen.requiresSyncPanel
                                  ? `Tủ hòa đồng bộ ${gen.syncPanelCode} & ${gen.atsLabel}`
                                  : `Bộ chuyển nguồn ${gen.atsLabel}`}
                              </td>
                              <td className="border border-slate-300 p-1.5 text-right font-mono">
                                Khung {gen.atsRatingA}A
                              </td>
                              <td className="border border-slate-300 p-1.5 text-right font-mono">
                                {gen.atsRatingA} A
                              </td>
                              <td className="border border-slate-300 p-1.5 text-right font-mono">—</td>
                              <td className="border border-slate-300 p-1.5 text-right font-mono">
                                {gen.requiresSyncPanel ? gen.syncBreakerLabel : gen.atsLabel}
                              </td>
                              <td className="border border-slate-300 p-1.5 text-right font-mono">
                                {gen.requiresSyncPanel ? gen.syncCableLabel : 'Liên động MBA-MPĐ'}
                              </td>
                              <td className="border border-slate-300 p-1.5 text-right font-mono" colSpan={2}>
                                {gen.status === 'PASS' ? 'Đạt' : gen.status === 'WARNING' ? 'Cảnh báo' : 'Không đạt'}
                              </td>
                            </tr>
                          </>
                        )}
                        {msbCalc.orderedNodes
                          .filter((n) => n.ups?.enabled)
                          .map((n) => {
                            const u = n.ups!;
                            return (
                              <tr key={`ups-${n.nodeId}`} className="bg-blue-50/40">
                                <td className="border border-slate-300 p-1.5 font-medium">
                                  [{subCalc.substationCode} · {msbCalc.msbCode}] UPS tủ {n.code} ({u.redundancy === 'N_PLUS_1' ? 'N+1' : 'N'})
                                </td>
                                <td className="border border-slate-300 p-1.5 text-right font-mono">
                                  {u.totalUnits}×{u.unitKva}={u.installedTotalKva} kVA
                                </td>
                                <td className="border border-slate-300 p-1.5 text-right font-mono">
                                  Iin={u.inputCurrentWithChargeA} A
                                </td>
                                <td className="border border-slate-300 p-1.5 text-right font-mono">
                                  {u.loadKw}
                                </td>
                                <td className="border border-slate-300 p-1.5 text-right font-mono">
                                  Smin={u.minRequiredKva} kVA
                                </td>
                                <td className="border border-slate-300 p-1.5 text-right font-mono">
                                  {u.autonomyMinutes}p · {u.dcBusVoltageV}V/{u.batteryBankAh}Ah
                                </td>
                                <td className="border border-slate-300 p-1.5 text-right font-mono font-semibold">
                                  {u.loadingPercent}%
                                </td>
                                <td className="border border-slate-300 p-1.5 text-right font-mono">
                                  {u.status === 'PASS' ? 'Đạt' : u.status === 'WARNING' ? 'Cảnh báo' : 'Không đạt'}
                                </td>
                              </tr>
                            );
                          })}
                      </Fragment>
                    );
                  })}
                </Fragment>
              );
            })}
            {calc.totals.substationCount > 1 && (
              <tr className="bg-red-50 font-semibold">
                <td className="border border-slate-300 p-1.5 text-red-800">
                  Tổng toàn hệ thống ({calc.totals.substationCount} TBA · {calc.totals.msbCount} MSB)
                </td>
                <td className="border border-slate-300 p-1.5 text-right font-mono text-red-800">
                  {calc.totals.totalTransformerKva} kVA
                </td>
                <td className="border border-slate-300 p-1.5 text-right font-mono">—</td>
                <td className="border border-slate-300 p-1.5 text-right font-mono">
                  {calc.totals.totalLoadBeforeKw}
                </td>
                <td className="border border-slate-300 p-1.5 text-right font-mono">
                  {calc.totals.totalLoadAfterKva} kVA
                </td>
                <td className="border border-slate-300 p-1.5 text-right font-mono">
                  Bù {calc.totals.totalCapacitorKvar} kVAr
                </td>
                <td className="border border-slate-300 p-1.5 text-right font-mono" colSpan={2}>
                  {calc.totals.totalGenKva > 0
                    ? `MPĐ: ${calc.totals.totalGenKva} kVA`
                    : project.busCouplerEnabled
                      ? 'Có liên lạc thanh cái N.O.'
                      : '—'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      {/* Section 2: Load & Cable Schedule */}
      <section>
        <h2 className="text-sm font-bold text-red-700 mb-2">
          2. Bảng tính phụ tải, chọn cáp điện, thiết bị đóng cắt, sụt áp &amp; ngắn mạch
        </h2>
        <table className="w-full border border-slate-300 text-[10.5px] border-collapse">
          <thead className="bg-slate-700 text-white">
            <tr>
              {isMultiScope && (
                <th className="border border-slate-600 p-1 text-left">Trạm / MSB</th>
              )}
              <th className="border border-slate-600 p-1 text-left">Mã</th>
              <th className="border border-slate-600 p-1 text-left">Tên tủ / Phụ tải</th>
              <th className="border border-slate-600 p-1 text-right">Pđặt (kW)</th>
              <th className="border border-slate-600 p-1 text-right">Ksd / Kdt</th>
              <th className="border border-slate-600 p-1 text-right">Ptt (kW)</th>
              <th className="border border-slate-600 p-1 text-right">Ib (A)</th>
              <th className="border border-slate-600 p-1 text-left">Cáp chọn</th>
              <th className="border border-slate-600 p-1 text-right">Iz (A)</th>
              <th className="border border-slate-600 p-1 text-left">Thiết bị đóng cắt</th>
              <th className="border border-slate-600 p-1 text-right">ΔU tổng (%)</th>
              <th className="border border-slate-600 p-1 text-right">Ik3 (kA)</th>
              <th className="border border-slate-600 p-1 text-right">Ik1 min (kA)</th>
              <th className="border border-slate-600 p-1 text-center">Kết quả</th>
            </tr>
          </thead>
          <tbody>
            {calc.orderedNodes.map((row) => (
              <tr key={row.nodeId}>
                {isMultiScope && (
                  <td className="border border-slate-300 p-1 font-mono text-slate-600">
                    {row.substationCode}·{row.msbCode}
                  </td>
                )}
                <td className="border border-slate-300 p-1 font-mono font-semibold">
                  {row.code}
                </td>
                <td className="border border-slate-300 p-1">
                  {row.name}
                  {row.ups?.enabled ? ` [${row.ups.label}]` : ''}
                </td>
                <td className="border border-slate-300 p-1 text-right font-mono">
                  {row.installedKw.toFixed(1)}
                </td>
                <td className="border border-slate-300 p-1 text-right font-mono">
                  {row.kFactor !== undefined ? `${row.kFactorKind ?? ''} ${row.kFactor.toFixed(2)}` : '—'}
                </td>
                <td className="border border-slate-300 p-1 text-right font-mono">
                  {row.activePowerKw.toFixed(1)}
                </td>
                <td className="border border-slate-300 p-1 text-right font-mono">
                  {row.designCurrentA.toFixed(1)}
                </td>
                <td className="border border-slate-300 p-1 font-mono">
                  <div>{row.isSpare ? '— (dự phòng)' : row.cableLabel}</div>
                  <div className="text-[9.5px] text-slate-600">
                    {row.isSpare ? '' : row.raceway.sizeLabel}
                    {row.raceway.kind !== 'NONE' ? ` (${row.raceway.fillPercent}%)` : ''}
                  </div>
                </td>
                <td className="border border-slate-300 p-1 text-right font-mono">
                  {row.correctedAmpacityA.toFixed(0)}
                </td>
                <td className="border border-slate-300 p-1 font-mono">
                  {row.breakerLabel} ({row.breakerBrandLabel} · {row.equipmentSeries})
                </td>
                <td className="border border-slate-300 p-1 text-right font-mono">
                  {row.cumulativeDropPercent.toFixed(2)}%
                </td>
                <td className="border border-slate-300 p-1 text-right font-mono">
                  {row.ik3MaxKa.toFixed(2)}
                </td>
                <td className="border border-slate-300 p-1 text-right font-mono">
                  {row.ik1MinKa.toFixed(2)}
                </td>
                <td className="border border-slate-300 p-1 text-center font-medium">
                  {row.status === 'PASS'
                    ? 'Đạt'
                    : row.status === 'WARNING'
                      ? 'Cảnh báo'
                      : 'Không đạt'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* Section 3: SLD Diagram on Page 2 */}
      <section className="print-break-before">
        <h2 className="text-sm font-bold text-red-700 mb-2">
          3. Sơ đồ nguyên lý đơn tuyến 2 nguồn (MBA + Máy phát điện)
        </h2>
        <div className="border border-slate-300 p-2">
          <SldCanvas
            project={project}
            calc={calc}
            selection={{ type: 'TRANSFORMER', substationId: substations[0].id }}
            onSelectTarget={() => {}}
            printMode
          />
        </div>
      </section>
    </div>
  );
}
