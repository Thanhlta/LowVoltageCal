import { GENERATOR_RATINGS_KVA } from '../data/standards';
import type { Project, SharedSyncConfig, SystemCalculationResult } from '../types/electrical';
import { ensureProjectSubstations } from '../utils/treeHelpers';
import { StatusText } from './StatusText';

interface Props {
  project: Project;
  calc: SystemCalculationResult;
  onUpdateProject: (updater: (prev: Project) => Project) => void;
}

/**
 * Tủ hòa đồng bộ (SYNC) dùng chung cho 2 MSB: n tổ MPĐ hòa lên thanh cái SYNC, 2 lộ ra
 * → MSB ưu tiên / MSB không ưu tiên. Công suất tổ máy chọn theo kịch bản vận hành nặng nhất.
 */
export function SharedSyncPanel({ project, calc, onUpdateProject }: Props) {
  const msbs = ensureProjectSubstations(project).flatMap((s) =>
    s.msbs.map((m) => ({ id: m.id, label: `${s.code} · ${m.rootMsb.code}` }))
  );
  if (msbs.length < 2) return null;

  const cfg: SharedSyncConfig = project.sharedSync ?? {
    enabled: false,
    code: 'SYNC-01',
    priorityMsbId: msbs[0].id,
    nonPriorityMsbId: msbs[1].id,
    nonPriorityOnGridLoss: false,
    unitCount: 2,
    unitKva: 1000,
    autoSelect: true,
    priorityCableLengthM: 30,
    nonPriorityCableLengthM: 60,
  };
  const set = (patch: Partial<SharedSyncConfig>) =>
    onUpdateProject((p) => ({ ...p, sharedSync: { ...cfg, ...p.sharedSync, ...patch } }));
  const r = calc.sharedSync;
  const input = 'w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded';
  const lbl = 'block text-[11px] font-medium text-slate-500 mb-1';

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-slate-200">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Tủ hòa đồng bộ dùng chung 2 MSB {cfg.enabled ? `(${cfg.code})` : ''}
          </h2>
          <p className="text-xs text-slate-500">
            n tổ MPĐ hòa lên thanh cái SYNC, 2 lộ ra (ACB / MCCB): 1 lộ → MSB ưu tiên, 1 lộ → MSB không ưu tiên. Tổ máy
            chọn theo trạng thái vận hành nặng nhất của các lộ đang đóng.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={cfg.enabled}
              onChange={(e) => set({ enabled: e.target.checked })}
              className="rounded border-slate-300 text-red-700"
            />
            <span>Dùng tủ SYNC chung</span>
          </label>
          {cfg.enabled && r && <StatusText status={r.status} />}
        </div>
      </div>

      {cfg.enabled && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="p-4 border border-slate-200 rounded space-y-3">
            <h3 className="text-xs font-semibold text-slate-800">Cấu hình tủ SYNC</h3>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className={lbl}>Mã tủ</label>
                <input className={input} value={cfg.code} onChange={(e) => set({ code: e.target.value })} />
              </div>
              <div>
                <label className={lbl}>Số tổ máy</label>
                <select className={input} value={cfg.unitCount} onChange={(e) => set({ unitCount: Number(e.target.value) })}>
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <option key={n} value={n}>
                      {n} tổ
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={lbl}>MSB ưu tiên</label>
                <select className={input} value={cfg.priorityMsbId} onChange={(e) => set({ priorityMsbId: e.target.value })}>
                  {msbs.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={lbl}>MSB không ưu tiên</label>
                <select className={input} value={cfg.nonPriorityMsbId} onChange={(e) => set({ nonPriorityMsbId: e.target.value })}>
                  {msbs.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-span-2">
                <label className={lbl}>Khi mất lưới (không cháy)</label>
                <select
                  className={input}
                  value={cfg.nonPriorityOnGridLoss ? 'BOTH' : 'PRIORITY'}
                  onChange={(e) => set({ nonPriorityOnGridLoss: e.target.value === 'BOTH' })}
                >
                  <option value="PRIORITY">Chỉ cấp MSB ưu tiên (lộ không ưu tiên mở)</option>
                  <option value="BOTH">Cấp cả 2 MSB (đóng cả 2 lộ)</option>
                </select>
              </div>
              <div>
                <label className={lbl}>Cáp SYNC → MSB ưu tiên (m)</label>
                <input
                  type="number"
                  min={3}
                  className={input}
                  value={cfg.priorityCableLengthM}
                  onChange={(e) => set({ priorityCableLengthM: Math.max(3, Number(e.target.value) || 3) })}
                />
              </div>
              <div>
                <label className={lbl}>Cáp SYNC → MSB không ưu tiên (m)</label>
                <input
                  type="number"
                  min={3}
                  className={input}
                  value={cfg.nonPriorityCableLengthM}
                  onChange={(e) => set({ nonPriorityCableLengthM: Math.max(3, Number(e.target.value) || 3) })}
                />
              </div>
              <label className="col-span-2 inline-flex items-center gap-2 text-xs text-slate-700">
                <input type="checkbox" checked={cfg.autoSelect} onChange={(e) => set({ autoSelect: e.target.checked })} />
                Tự chọn công suất tổ máy
              </label>
              {!cfg.autoSelect && (
                <div className="col-span-2">
                  <label className={lbl}>Công suất mỗi tổ (kVA)</label>
                  <select className={input} value={cfg.unitKva} onChange={(e) => set({ unitKva: Number(e.target.value) })}>
                    {GENERATOR_RATINGS_KVA.map((k) => (
                      <option key={k} value={k}>
                        {k} kVA
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
            <p className="text-[10.5px] text-slate-500 leading-tight">
              MSB ưu tiên: MPĐ cấp các lộ đánh dấu "Tải ưu tiên (MPĐ)" + tải luôn chạy. MSB không ưu tiên khi đóng: cấp toàn
              bộ tải. Khi cháy: tải PCCC của cả 2 MSB. cosφ, X''d, kích từ, bộ cắt và cáp tổ máy lấy theo cấu hình MPĐ của
              MSB ưu tiên; ATS / ACB liên động theo cấu hình MPĐ của từng MSB.
            </p>
          </div>

          {r ? (
            <div className="lg:col-span-2 space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 bg-slate-50 rounded">
                  <div className="text-slate-500">Tổ máy</div>
                  <div className="font-mono font-semibold text-slate-900">
                    {r.unitCount} × {r.unitKva} kVA
                  </div>
                </div>
                <div className="p-3 bg-slate-50 rounded">
                  <div className="text-slate-500">Tải yêu cầu</div>
                  <div className="font-mono font-semibold text-slate-900">
                    {r.requiredKva} kVA / {r.requiredKw} kW
                  </div>
                </div>
                <div className="p-3 bg-slate-50 rounded">
                  <div className="text-slate-500">Mang tải</div>
                  <div className="font-mono font-semibold text-slate-900">{r.loadingPercent}%</div>
                </div>
                <div className="p-3 bg-slate-50 rounded">
                  <div className="text-slate-500">CB mỗi tổ máy</div>
                  <div className="font-mono font-semibold text-slate-900">{r.unitBreakerLabel}</div>
                </div>
              </div>

              <table className="w-full text-xs border border-slate-200">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="text-left p-2">Kịch bản vận hành</th>
                    <th className="text-right p-2">Lộ → {r.priorityMsbCode}</th>
                    <th className="text-right p-2">Lộ → {r.nonPriorityMsbCode}</th>
                    <th className="text-right p-2">Tổng</th>
                    <th className="text-right p-2">Cỡ tổ máy cần</th>
                  </tr>
                </thead>
                <tbody>
                  {r.scenarios.map((s) => (
                    <tr
                      key={s.key}
                      className={`border-t border-slate-100 ${s.applies ? '' : 'text-slate-400'} ${
                        s.key === r.governingCase ? 'font-semibold bg-red-50' : ''
                      }`}
                    >
                      <td className="p-2">
                        {s.label}
                        {!s.applies && ' (phương án không chọn)'}
                        {s.key === r.governingCase && ' — quyết định'}
                      </td>
                      <td className="p-2 text-right font-mono">{s.priorityKva} kVA</td>
                      <td className="p-2 text-right font-mono">{s.nonPriorityKva} kVA</td>
                      <td className="p-2 text-right font-mono">{s.totalKva} kVA</td>
                      <td className="p-2 text-right font-mono">
                        {s.unitCountAtMax
                          ? `≥ ${s.unitCountAtMax} × ${GENERATOR_RATINGS_KVA[GENERATOR_RATINGS_KVA.length - 1]} kVA`
                          : `${r.unitCount} × ${s.unitKvaNeeded} kVA`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <table className="w-full text-xs border border-slate-200">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="text-left p-2">Lộ ra tủ {r.code}</th>
                    <th className="text-left p-2">Đóng khi</th>
                    <th className="text-right p-2">I max</th>
                    <th className="text-left p-2">CB lộ ra</th>
                    <th className="text-left p-2">Cáp</th>
                    <th className="text-left p-2">Chuyển nguồn tại MSB</th>
                  </tr>
                </thead>
                <tbody>
                  {r.outputs.map((o) => (
                    <tr key={o.role} className="border-t border-slate-100">
                      <td className="p-2 font-mono">
                        → {o.msbCode} {o.role === 'PRIORITY' ? '(ưu tiên)' : '(không ưu tiên)'}
                      </td>
                      <td className="p-2">{o.energizedIn.join(', ')}</td>
                      <td className="p-2 text-right font-mono">{o.maxCurrentA} A</td>
                      <td className="p-2 font-mono">{o.breakerLabel}</td>
                      <td className="p-2 font-mono">
                        {o.cableLabel} · {o.cableLengthM} m
                      </td>
                      <td className="p-2 font-mono">{o.atsLabel}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {r.issues.map((i, k) => (
                <div
                  key={k}
                  className={`p-3 text-xs rounded border ${
                    i.severity === 'FAIL' ? 'bg-red-50 border-red-200 text-red-800' : 'bg-amber-50 border-amber-200 text-amber-800'
                  }`}
                >
                  <div className="font-semibold">{i.message}</div>
                  <div>{i.recommendation}</div>
                </div>
              ))}
            </div>
          ) : (
            <div className="lg:col-span-2 p-4 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded">
              Chọn 2 MSB khác nhau cho lộ ưu tiên và không ưu tiên.
            </div>
          )}
        </div>
      )}
    </section>
  );
}
