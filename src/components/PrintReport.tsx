import { DEFAULT_TPL_FIRM_NAME, getDefaultTplLogoDataUrl } from '../data/tplLogo';
import { Project, SystemCalculationResult } from '../types/electrical';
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
  const tr = calc.transformer;
  const cap = calc.capacitor;
  const gen = calc.generator;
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

      {/* Section 1: MBA, Generator & Capacitor */}
      <section className="print-avoid-break">
        <h2 className="text-sm font-bold text-red-700 mb-2">
          1. Kết quả tính toán Nguồn điện: MBA 22/0.4kV, Máy phát điện dự phòng & Tủ bù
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
            <tr>
              <td className="border border-slate-300 p-1.5 font-medium">
                {project.transformer.name}
              </td>
              <td className="border border-slate-300 p-1.5 text-right font-mono">
                {project.transformer.kva} kVA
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
            {cap.enabled && (
              <tr className="bg-slate-50">
                <td className="border border-slate-300 p-1.5 font-medium">
                  Tủ bù tự động ({cap.recommendedSteps} × {cap.stepSizeKvar} kVAr)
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
                    {project.generator.name} ({gen.unitCount}×{gen.unitKva} kVA)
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
          </tbody>
        </table>
      </section>

      {/* Section 2: Load & Cable Schedule */}
      <section>
        <h2 className="text-sm font-bold text-red-700 mb-2">
          2. Bảng tính phụ tải, chọn cáp điện, thiết bị đóng cắt, sụt áp & ngắn mạch
        </h2>
        <table className="w-full border border-slate-300 text-[10.5px] border-collapse">
          <thead className="bg-slate-700 text-white">
            <tr>
              <th className="border border-slate-600 p-1 text-left">Mã</th>
              <th className="border border-slate-600 p-1 text-left">Tên tủ / Phụ tải</th>
              <th className="border border-slate-600 p-1 text-right">Pđặt (kW)</th>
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
                <td className="border border-slate-300 p-1 font-mono font-semibold">
                  {row.code}
                </td>
                <td className="border border-slate-300 p-1">{row.name}</td>
                <td className="border border-slate-300 p-1 text-right font-mono">
                  {row.installedKw.toFixed(1)}
                </td>
                <td className="border border-slate-300 p-1 text-right font-mono">
                  {row.activePowerKw.toFixed(1)}
                </td>
                <td className="border border-slate-300 p-1 text-right font-mono">
                  {row.designCurrentA.toFixed(1)}
                </td>
                <td className="border border-slate-300 p-1 font-mono">
                  {row.cableLabel}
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
            selection={{ type: 'TRANSFORMER' }}
            onSelectTarget={() => {}}
            printMode
          />
        </div>
      </section>
    </div>
  );
}
