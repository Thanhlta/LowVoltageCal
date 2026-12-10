import { Undo2, Wand2, X } from 'lucide-react';
import type { AutoFixReport } from '../engine/autoFix';

const REASON_LABEL: Record<string, string> = {
  VOLTAGE_DROP: 'Sụt áp',
  MAG_TRIP: 'Cắt từ / Lmax',
  CB_OVERLOAD: 'Quá tải CB',
  CB_HIGH_LOAD: 'CB sát tải',
  CB_ICU: 'Icu',
  MAIN_CB_BELOW_TR: 'CB tổng < In MBA',
  CABLE_AMPACITY: 'Iz cáp',
  THERMAL_SC: 'Ổn định nhiệt',
  UPS_FEEDER_CB: 'CB UPS',
  UPS_FEEDER_CABLE: 'Cáp UPS',
  TR_OVERLOAD: 'MBA quá tải',
  TR_OVERSIZED: 'MBA dư công suất',
  GEN_OVERLOAD: 'MPĐ quá tải',
  GEN_KW_LIMIT: 'MPĐ thiếu kW',
  GEN_OVERSIZED: 'MPĐ dư công suất',
};

interface Props {
  report: AutoFixReport;
  onClose: () => void;
  onUndo: () => void;
  onSelectNode: (nodeId: string) => void;
}

export function AutoFixModal({ report, onClose, onUndo, onSelectNode }: Props) {
  const { before, after, nodeChanges, systemChanges, remaining } = report;
  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
      <div className="flex max-h-[88vh] w-full max-w-5xl flex-col rounded-lg bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <div className="flex items-center gap-2">
            <Wand2 className="h-4 w-4 text-red-700" />
            <h2 className="text-sm font-semibold text-slate-900">Tự động khắc phục — phương án tối ưu kinh tế</h2>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 text-slate-500 hover:bg-slate-100" aria-label="Đóng">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-3 border-b border-slate-200 px-5 py-3 text-xs">
          <div>
            <div className="text-slate-500">Lỗi</div>
            <div className="font-mono text-base tabular-nums">
              {before.fail} → <span className={after.fail ? 'text-red-700' : 'text-emerald-700'}>{after.fail}</span>
            </div>
          </div>
          <div>
            <div className="text-slate-500">Lưu ý</div>
            <div className="font-mono text-base tabular-nums">
              {before.warning} → {after.warning}
            </div>
          </div>
          <div>
            <div className="text-slate-500">Lộ đã điều chỉnh</div>
            <div className="font-mono text-base tabular-nums">{nodeChanges.length + systemChanges.length}</div>
          </div>
          <p className="col-span-3 text-[11px] leading-relaxed text-slate-500">
            Nguyên tắc: CB, MBA, MPĐ chọn cấp chuẩn nhỏ nhất đạt yêu cầu. Sụt áp: so sánh tăng cáp từng đoạn trên đường
            từ MBA đến lộ lỗi, chọn đoạn có ΔU giảm được / khối lượng đồng tăng thêm lớn nhất. Cắt từ: ưu tiên đổi MCB
            sang đường cong B (không phát sinh chi phí) cho tải không phải động cơ. Cáp vẫn giữ chế độ "Tự chọn" với
            tiết diện tối thiểu mới. Lưu ý "sụt áp tiệm cận" có thể tăng vì cáp được chọn vừa đủ, không dư.
          </p>
        </div>

        <div className="min-h-0 flex-1 overflow-auto px-5 py-3 text-xs">
          {systemChanges.length > 0 && (
            <div className="mb-3">
              <h3 className="mb-1 font-semibold text-slate-700">MBA / MPĐ / Tủ bù</h3>
              {systemChanges.map((c, i) => (
                <div key={i} className="text-slate-700">
                  <span className="font-mono">{c.code}</span>: {c.what}{' '}
                  <span className="text-slate-400">({REASON_LABEL[c.reason] ?? c.reason})</span>
                </div>
              ))}
            </div>
          )}

          <h3 className="mb-1 font-semibold text-slate-700">Thay đổi theo lộ</h3>
          <table className="w-full border-collapse">
            <thead className="sticky top-0 bg-slate-50 text-left text-[11px] text-slate-500">
              <tr>
                <th className="px-2 py-1">Mã lộ</th>
                <th className="px-2 py-1">Cáp trước → sau</th>
                <th className="px-2 py-1">CB trước → sau</th>
                <th className="px-2 py-1">Lý do</th>
              </tr>
            </thead>
            <tbody>
              {nodeChanges.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-2 py-3 text-center text-slate-500">
                    Không có lỗi cần tự điều chỉnh. Các lưu ý còn lại (vd. sụt áp tiệm cận ngưỡng) chỉ mang tính tham khảo.
                  </td>
                </tr>
              )}
              {nodeChanges.map((c) => (
                <tr key={c.nodeId} className="border-t border-slate-100 align-top">
                  <td className="px-2 py-1">
                    <button type="button" className="font-mono text-red-700 hover:underline" onClick={() => onSelectNode(c.nodeId)}>
                      {c.code}
                    </button>
                    <div className="max-w-[180px] truncate text-[11px] text-slate-400">{c.name}</div>
                  </td>
                  <td className="px-2 py-1 font-mono text-[11px]">
                    {c.cableBefore === c.cableAfter ? (
                      <span className="text-slate-400">—</span>
                    ) : (
                      <>
                        <div className="text-slate-400">{c.cableBefore}</div>
                        <div className="text-slate-900">→ {c.cableAfter}</div>
                      </>
                    )}
                  </td>
                  <td className="px-2 py-1 font-mono text-[11px]">
                    {c.cbBefore === c.cbAfter ? (
                      <span className="text-slate-400">—</span>
                    ) : (
                      <>
                        <div className="text-slate-400">{c.cbBefore}</div>
                        <div className="text-slate-900">→ {c.cbAfter}</div>
                      </>
                    )}
                  </td>
                  <td className="px-2 py-1 text-[11px] text-slate-600">
                    {c.reasons.length ? c.reasons.map((r) => REASON_LABEL[r] ?? r).join(', ') : 'Theo lộ cấp trên'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {remaining.length > 0 && (
            <div className="mt-4">
              <h3 className="mb-1 font-semibold text-red-700">
                Lỗi còn lại — cần người thiết kế quyết định ({remaining.length})
              </h3>
              <ul className="list-disc space-y-0.5 pl-5 text-slate-700">
                {remaining.slice(0, 40).map((r, i) => (
                  <li key={i}>
                    <span className="font-mono">{r.nodeCode}</span>: {r.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3">
          <button
            type="button"
            onClick={onUndo}
            className="inline-flex items-center gap-1.5 rounded border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Undo2 className="h-3.5 w-3.5" /> Hoàn tác
          </button>
          <button type="button" onClick={onClose} className="rounded bg-red-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-800">
            Giữ thay đổi
          </button>
        </div>
      </div>
    </div>
  );
}
