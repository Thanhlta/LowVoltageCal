import { GENERATOR_RATINGS_KVA, PROTECTION_RELAY_LABELS } from '../data/standards';
import { sharedSyncMembers } from '../engine/calculator';
import type { Project, ProtectionRelaySet, SharedSyncConfig, SharedSyncMember, SystemCalculationResult } from '../types/electrical';
import { ensureProjectSubstations } from '../utils/treeHelpers';
import { StatusText } from './StatusText';

interface Props {
  project: Project;
  calc: SystemCalculationResult;
  onUpdateProject: (updater: (prev: Project) => Project) => void;
}

/**
 * Tủ hòa đồng bộ (SYNC) dùng chung cho 2 MSB trở lên: n tổ MPĐ hòa lên thanh cái SYNC, mỗi MSB một lộ ra.
 * MPĐ chỉ cấp tải ưu tiên + tải luôn chạy + PCCC của từng MSB; tải không ưu tiên không tính.
 */
export function SharedSyncPanel({ project, calc, onUpdateProject }: Props) {
  const msbs = ensureProjectSubstations(project).flatMap((s) =>
    s.msbs.map((m) => ({ id: m.id, label: `${s.code} · ${m.rootMsb.code}` }))
  );
  if (msbs.length < 2) return null;

  const cfg: SharedSyncConfig = project.sharedSync ?? {
    enabled: false,
    code: 'SYNC-01',
    members: msbs.map((m, i) => ({ msbId: m.id, cableLengthM: 30 + 30 * i })),
    unitCount: 2,
    unitKva: 1000,
    autoSelect: true,
  };
  const members = sharedSyncMembers(cfg);
  const set = (patch: Partial<SharedSyncConfig>) =>
    onUpdateProject((p) => ({ ...p, sharedSync: { ...cfg, ...p.sharedSync, ...patch } }));
  /** Ghi danh sách thành viên mới (bỏ các trường cũ 2 MSB) */
  const setMembers = (list: SharedSyncMember[]) =>
    set({
      members: list,
      priorityMsbId: undefined,
      nonPriorityMsbId: undefined,
      nonPriorityOnGridLoss: undefined,
      priorityCableLengthM: undefined,
      nonPriorityCableLengthM: undefined,
      priorityConductor: undefined,
      nonPriorityConductor: undefined,
    });
  const toggle = (id: string, on: boolean) =>
    setMembers(
      on
        ? [...members, { msbId: id, cableLengthM: 30 }].sort(
            (a, b) => msbs.findIndex((m) => m.id === a.msbId) - msbs.findIndex((m) => m.id === b.msbId)
          )
        : members.filter((m) => m.msbId !== id)
    );
  const patchMember = (id: string, patch: Partial<SharedSyncMember>) =>
    setMembers(members.map((m) => (m.msbId === id ? { ...m, ...patch } : m)));

  const r = calc.sharedSync;
  const input = 'w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded';
  const lbl = 'block text-[11px] font-medium text-slate-500 mb-1';

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-slate-200">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Tủ hòa đồng bộ dùng chung nhiều MSB {cfg.enabled ? `(${cfg.code})` : ''}
          </h2>
          <p className="text-xs text-slate-500">
            n tổ MPĐ hòa lên thanh cái SYNC, mỗi MSB một lộ ra (ACB / MCCB). MPĐ chỉ cấp tải ưu tiên, tải luôn chạy và tải
            PCCC của từng MSB — tải không ưu tiên không tính, không dự phòng công suất.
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
              <div className="col-span-2">
                <label className={lbl}>Dẫn điện tổ máy → SYNC</label>
                <select
                  className={input}
                  value={cfg.unitConductor ?? 'CABLE'}
                  onChange={(e) => set({ unitConductor: e.target.value as 'CABLE' | 'BUSWAY' })}
                >
                  <option value="CABLE">Cáp</option>
                  <option value="BUSWAY">Busway</option>
                </select>
              </div>
              <div className="col-span-2">
                <label className={lbl}>Relay bảo vệ CB tủ hòa (bản vẽ)</label>
                <select
                  className={input}
                  value={cfg.relays ?? 'EF_OC'}
                  onChange={(e) => set({ relays: e.target.value as ProtectionRelaySet })}
                >
                  {Object.entries(PROTECTION_RELAY_LABELS).map(([k, l]) => (
                    <option key={k} value={k}>
                      {l}
                    </option>
                  ))}
                </select>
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

            <div>
              <div className="text-[11px] font-semibold text-slate-700 mb-1">MSB dùng chung tủ SYNC · lộ SYNC → MSB</div>
              <div className="space-y-1.5">
                {msbs.map((m) => {
                  const mem = members.find((x) => x.msbId === m.id);
                  return (
                    <div key={m.id} className="p-2 border border-slate-200 rounded">
                      <label className="flex items-center gap-1.5 text-xs cursor-pointer">
                        <input type="checkbox" checked={!!mem} onChange={(e) => toggle(m.id, e.target.checked)} />
                        <span className="font-mono">{m.label}</span>
                      </label>
                      {mem && (
                        <div className="mt-1.5 grid grid-cols-2 gap-2">
                          <div>
                            <label className={lbl}>Lộ SYNC → MSB L (m)</label>
                            <input
                              type="number"
                              min={3}
                              className={input}
                              value={mem.cableLengthM}
                              onChange={(e) => patchMember(m.id, { cableLengthM: Math.max(3, Number(e.target.value) || 3) })}
                            />
                          </div>
                          <div>
                            <label className={lbl}>Dẫn điện</label>
                            <select
                              className={input}
                              value={mem.conductor ?? 'CABLE'}
                              onChange={(e) => patchMember(m.id, { conductor: e.target.value as 'CABLE' | 'BUSWAY' })}
                            >
                              <option value="CABLE">Cáp</option>
                              <option value="BUSWAY">Busway</option>
                            </select>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
            <p className="text-[10.5px] text-slate-500 leading-tight">
              Mỗi MSB: MPĐ cấp các lộ đánh dấu "Tải ưu tiên (MPĐ)" + tải luôn chạy khi mất lưới, tải PCCC khi cháy. Công
              suất tổ máy theo kịch bản nặng hơn của tổng các MSB. CB, cáp / busway lộ SYNC → MSB và ATS theo tải ưu tiên /
              PCCC của riêng MSB đó. cosφ, X''d, kích từ, bộ cắt và cáp tổ máy lấy theo cấu hình MPĐ của MSB đầu tiên.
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
                    {r.memberMsbCodes.map((c) => (
                      <th key={c} className="text-right p-2">
                        Lộ → {c}
                      </th>
                    ))}
                    <th className="text-right p-2">Tổng</th>
                    <th className="text-right p-2">Cỡ tổ máy cần</th>
                  </tr>
                </thead>
                <tbody>
                  {r.scenarios.map((s) => (
                    <tr
                      key={s.key}
                      className={`border-t border-slate-100 ${s.key === r.governingCase ? 'font-semibold bg-red-50' : ''}`}
                    >
                      <td className="p-2">
                        {s.label}
                        {s.key === r.governingCase && ' — quyết định'}
                      </td>
                      {s.perMsb.map((x) => (
                        <td key={x.msbId} className="p-2 text-right font-mono">
                          {x.kva} kVA
                        </td>
                      ))}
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
                    <th className="text-left p-2">Cáp / busway</th>
                    <th className="text-left p-2">Chuyển nguồn tại MSB</th>
                  </tr>
                </thead>
                <tbody>
                  {r.outputs.map((o) => (
                    <tr key={o.msbId} className="border-t border-slate-100">
                      <td className="p-2 font-mono">→ {o.msbCode}</td>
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

              {[...r.issues, ...(r.memberIssues ?? [])].map((i, k) => (
                <div
                  key={k}
                  className={`p-3 text-xs rounded border ${
                    i.severity === 'FAIL'
                      ? 'bg-red-50 border-red-200 text-red-800'
                      : i.severity === 'INFO'
                        ? 'bg-slate-50 border-slate-200 text-slate-700'
                        : 'bg-amber-50 border-amber-200 text-amber-800'
                  }`}
                >
                  <div className="font-semibold">{i.message}</div>
                  <div>{i.recommendation}</div>
                </div>
              ))}
            </div>
          ) : (
            <div className="lg:col-span-2 p-4 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded">
              Chọn ít nhất 2 MSB dùng chung tủ SYNC.
            </div>
          )}
        </div>
      )}
    </section>
  );
}
