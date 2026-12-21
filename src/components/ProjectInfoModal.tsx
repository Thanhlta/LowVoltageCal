import { DEFAULT_KAT, DEFAULT_KAT_PANEL_MIN } from '../engine/calculator';
import { ImagePlus, RotateCcw, Trash2, X } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { BREAKER_BRAND_LABELS } from '../data/standards';
import { DEFAULT_TPL_FIRM_NAME, getDefaultTplLogoDataUrl } from '../data/tplLogo';
import { BreakerBrand, LpsClass, Project } from '../types/electrical';

interface ProjectInfoModalProps {
  open: boolean;
  project: Project;
  onClose: () => void;
  onSave: (updated: Partial<Project>) => void;
}

function formatViDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return isoDate;
}

/** Chuyển ảnh logo tải lên thành PNG data URL gọn nhẹ (max 480x160) để nhúng chuẩn vào Excel & PDF */
async function normalizeLogoToPng(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Không đọc được file ảnh logo.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Định dạng ảnh logo không hợp lệ.'));
    image.src = dataUrl;
  });

  const maxW = 480;
  const maxH = 160;
  const scale = Math.min(1, maxW / img.width, maxH / img.height);
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL('image/png');
}

const clampKatInput = (v: number, fallback: number) =>
  Number.isFinite(v) && v > 0 ? Math.max(1, Math.min(2.5, v)) : fallback;

export function ProjectInfoModal({
  open,
  project,
  onClose,
  onSave,
}: ProjectInfoModalProps) {
  const [name, setName] = useState(project.name);
  const [location, setLocation] = useState(project.location);
  const [clientName, setClientName] = useState(project.clientName || '');
  const [designFirm, setDesignFirm] = useState(project.designFirm || '');
  const [logoDataUrl, setLogoDataUrl] = useState(project.logoDataUrl || '');
  const [engineer, setEngineer] = useState(project.engineer);
  const [updatedAt, setUpdatedAt] = useState(project.updatedAt);
  const [standardLabel, setStandardLabel] = useState(project.settings.standardLabel);
  const [breakerBrand, setBreakerBrand] = useState<BreakerBrand>(
    project.settings.breakerBrand || 'SCHNEIDER'
  );
  const [maxDropPower, setMaxDropPower] = useState(
    project.settings.maxDropPowerPercent
  );
  const [maxDropLight, setMaxDropLight] = useState(
    project.settings.maxDropLightingPercent
  );
  const [spdEnabled, setSpdEnabled] = useState(project.settings.spdEnabled !== false);
  const [skipDropLS, setSkipDropLS] = useState(!!project.settings.skipDropLightingSocket);
  const [hasExternalLps, setHasExternalLps] = useState(!!project.settings.hasExternalLps);
  const [fireShuntTripEnabled, setFireShuntTripEnabled] = useState(project.settings.fireShuntTripEnabled !== false);
  const [lpsClass, setLpsClass] = useState<LpsClass>(project.settings.lpsClass ?? 'III');
  const [devReserve, setDevReserve] = useState(project.settings.developmentReservePercent ?? 0);
  const [fireScenario, setFireScenario] = useState<'PCCC_ONLY' | 'KEEP_ESSENTIAL'>(
    project.settings.fireScenario ?? 'PCCC_ONLY'
  );
  const [katLoad, setKatLoad] = useState(project.settings.katLoad ?? DEFAULT_KAT.load);
  const [katMotor, setKatMotor] = useState(project.settings.katMotor ?? DEFAULT_KAT.motor);
  const [katPanel, setKatPanel] = useState(project.settings.katPanel ?? DEFAULT_KAT.panel);
  const [cbDownsize, setCbDownsize] = useState(project.settings.cbDownsizeEnabled !== false);
  const [katPanelMin, setKatPanelMin] = useState(project.settings.katPanelMin ?? DEFAULT_KAT_PANEL_MIN);
  const [cbElecIr, setCbElecIr] = useState(project.settings.cbElectronicIrEnabled !== false);
  const logoInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setName(project.name);
    setLocation(project.location);
    setClientName(project.clientName || '');
    setDesignFirm(project.designFirm || '');
    setLogoDataUrl(project.logoDataUrl || '');
    setEngineer(project.engineer);
    setUpdatedAt(project.updatedAt);
    setStandardLabel(project.settings.standardLabel);
    setBreakerBrand(project.settings.breakerBrand || 'SCHNEIDER');
    setMaxDropPower(project.settings.maxDropPowerPercent);
    setMaxDropLight(project.settings.maxDropLightingPercent);
    setSpdEnabled(project.settings.spdEnabled !== false);
    setSkipDropLS(!!project.settings.skipDropLightingSocket);
    setHasExternalLps(!!project.settings.hasExternalLps);
    setFireShuntTripEnabled(project.settings.fireShuntTripEnabled !== false);
    setLpsClass(project.settings.lpsClass ?? 'III');
    setDevReserve(project.settings.developmentReservePercent ?? 0);
    setFireScenario(project.settings.fireScenario ?? 'PCCC_ONLY');
    setKatLoad(project.settings.katLoad ?? DEFAULT_KAT.load);
    setKatMotor(project.settings.katMotor ?? DEFAULT_KAT.motor);
    setKatPanel(project.settings.katPanel ?? DEFAULT_KAT.panel);
    setCbDownsize(project.settings.cbDownsizeEnabled !== false);
    setKatPanelMin(project.settings.katPanelMin ?? DEFAULT_KAT_PANEL_MIN);
    setCbElecIr(project.settings.cbElectronicIrEnabled !== false);
  }, [open, project]);

  if (!open) return null;

  const handleLogoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const pngUrl = await normalizeLogoToPng(file);
      setLogoDataUrl(pngUrl);
    } catch {
      // Ignore invalid image
    }
    e.target.value = '';
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      name: name.trim() || project.name,
      location: location.trim(),
      clientName: clientName.trim(),
      designFirm: designFirm.trim() || DEFAULT_TPL_FIRM_NAME,
      logoDataUrl,
      engineer: engineer.trim(),
      updatedAt: updatedAt || project.updatedAt,
      settings: {
        ...project.settings,
        standardLabel: standardLabel.trim() || project.settings.standardLabel,
        breakerBrand,
        maxDropPowerPercent: Math.max(1, Math.min(10, Number(maxDropPower) || 5)),
        maxDropLightingPercent: Math.max(1, Math.min(10, Number(maxDropLight) || 3)),
        skipDropLightingSocket: skipDropLS,
        spdEnabled,
        hasExternalLps,
        fireShuntTripEnabled,
        lpsClass,
        developmentReservePercent: Math.max(0, Math.min(100, Number(devReserve) || 0)),
        fireScenario,
        katLoad: clampKatInput(katLoad, DEFAULT_KAT.load),
        katMotor: clampKatInput(katMotor, DEFAULT_KAT.motor),
        katPanel: clampKatInput(katPanel, DEFAULT_KAT.panel),
        cbDownsizeEnabled: cbDownsize,
        katPanelMin: clampKatInput(katPanelMin, DEFAULT_KAT_PANEL_MIN),
        cbElectronicIrEnabled: cbElecIr,
      },
    });
    onClose();
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="project-info-title"
    >
      <form
        onSubmit={handleSubmit}
        className="bg-white border border-slate-200 rounded-lg shadow-xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2
              id="project-info-title"
              className="text-base font-bold text-slate-900"
            >
              Thông tin dự án & Khung tiêu đề xuất Excel / PDF
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Logo, tên công ty, dự án, kỹ sư thiết kế và ngày xuất sẽ hiển thị ở khung tiêu đề đầu trang Excel và PDF.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-4 text-xs">
          {/* Live Header Block Preview matching TPLCONS reference */}
          <div className="paper-preview border border-slate-300 rounded overflow-hidden bg-white">
            <div className="grid grid-cols-12">
              <div className="col-span-4 border-r border-slate-300 p-3 flex items-center justify-center bg-white min-h-[76px]">
                {logoDataUrl ? (
                  <img
                    src={logoDataUrl}
                    alt="Logo công ty"
                    className="max-h-14 max-w-full object-contain"
                  />
                ) : (
                  <span className="text-[11px] text-slate-400 text-center">
                    Logo công ty
                  </span>
                )}
              </div>
              <div className="col-span-8 divide-y divide-slate-200">
                <div className="px-3 py-1.5 font-bold text-sm text-red-600 uppercase truncate">
                  {designFirm || 'CÔNG TY / ĐƠN VỊ THIẾT KẾ'}
                </div>
                <div className="px-3 py-1.5 text-slate-800 truncate">
                  Dự án: <span className="font-medium">{name || '—'}</span>
                </div>
                <div className="px-3 py-1.5 text-slate-600 truncate">
                  Ngày xuất: {formatViDate(updatedAt)} · Kỹ sư:{' '}
                  {engineer || 'Chưa nhập'}
                </div>
              </div>
            </div>
          </div>

          {/* Logo Upload + Company Name */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Logo công ty (PNG/JPG)
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => logoInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded transition-colors"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  <span>{logoDataUrl ? 'Đổi logo' : 'Tải logo lên'}</span>
                </button>
                {logoDataUrl ? (
                  <button
                    type="button"
                    onClick={() => setLogoDataUrl('')}
                    title="Xóa logo"
                    className="p-2 text-slate-400 hover:text-rose-700 border border-slate-200 rounded"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setLogoDataUrl(getDefaultTplLogoDataUrl())}
                    title="Khôi phục logo Tân Phát Long"
                    className="p-2 text-slate-500 hover:text-red-700 border border-slate-200 rounded"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                )}
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  className="hidden"
                  onChange={handleLogoChange}
                />
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">
                Tên công ty / Đơn vị thiết kế (Dòng tiêu đề đỏ)
              </label>
              <input
                type="text"
                value={designFirm}
                onChange={(e) => setDesignFirm(e.target.value)}
                placeholder="Ví dụ: CÔNG TY CỔ PHẦN KỸ THUẬT TÂN PHÁT LONG"
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Tên công trình / Dự án
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ví dụ: Nhà máy sản xuất ABC — Trạm 630kVA"
              className="w-full px-3 py-2 bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Kỹ sư thiết kế
              </label>
              <input
                type="text"
                value={engineer}
                onChange={(e) => setEngineer(e.target.value)}
                placeholder="Nhập họ tên kỹ sư thiết kế..."
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Địa điểm xây dựng
              </label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Ví dụ: KCN Vsip, Bình Dương"
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Chủ đầu tư / Khách hàng
              </label>
              <input
                type="text"
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="Tên chủ đầu tư"
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Ngày xuất hồ sơ
              </label>
              <input
                type="date"
                value={updatedAt}
                onChange={(e) => setUpdatedAt(e.target.value)}
                className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Hãng CB mặc định
              </label>
              <select
                value={breakerBrand}
                onChange={(e) => setBreakerBrand(e.target.value as BreakerBrand)}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
              >
                {Object.entries(BREAKER_BRAND_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-200">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Sụt áp động lực tối đa (%)
              </label>
              <input
                type="number"
                min={1}
                max={10}
                step={0.5}
                value={maxDropPower}
                onChange={(e) => setMaxDropPower(Number(e.target.value))}
                className="w-full px-3 py-2 font-mono tabular-nums bg-white border border-slate-300 rounded"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Sụt áp chiếu sáng tối đa (%)
              </label>
              <input
                type="number"
                min={1}
                max={10}
                step={0.5}
                value={maxDropLight}
                onChange={(e) => setMaxDropLight(Number(e.target.value))}
                className="w-full px-3 py-2 font-mono tabular-nums bg-white border border-slate-300 rounded"
              />
            </div>
            <div className="col-span-full">
              <label className="flex items-center gap-2 text-slate-700">
                <input
                  type="checkbox"
                  checked={skipDropLS}
                  onChange={(e) => setSkipDropLS(e.target.checked)}
                />
                Bỏ qua kiểm tra sụt áp các lộ chiếu sáng / ổ cắm
              </label>
              <div className="text-[11px] text-slate-500">
                Lộ cuối loại Chiếu sáng / Ổ cắm chọn cáp theo Iz và ổn định nhiệt, không báo lỗi sụt áp; tuyến cấp lên tủ
                không chừa ngân sách sụt áp cho các lộ này. ΔU vẫn được tính để tham khảo; vẫn kiểm tra ngắn mạch, Lmax.
              </div>
            </div>
            <div className="col-span-full border border-slate-200 rounded p-3 space-y-2">
              <div className="font-semibold text-slate-700">Hệ số an toàn chọn CB (Kat mặc định)</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {(
                  [
                    ['Tải thường', katLoad, setKatLoad],
                    ['Động cơ / HVAC / bơm / quạt', katMotor, setKatMotor],
                    ['Tủ phân phối', katPanel, setKatPanel],
                  ] as const
                ).map(([label, value, set]) => (
                  <label key={label} className="flex items-center justify-between gap-2 text-slate-700">
                    {label}
                    <input
                      type="number"
                      min={1}
                      max={2.5}
                      step={0.05}
                      value={value}
                      onChange={(e) => set(Number(e.target.value))}
                      className="w-20 px-2 py-1 font-mono tabular-nums bg-white border border-slate-300 rounded"
                    />
                  </label>
                ))}
              </div>
              <div className="text-[11px] text-slate-500">
                In ≥ Kat × Ib. Áp cho lộ không nhập Kat riêng (ô Kat trống trong Excel). Mặc định 1.00 / 1.25 / 1.10:
                tải thường theo IEC (Ib ≤ In ≤ Iz), động cơ giữ dự phòng dòng khởi động, tủ dự phòng 10% để giữ chọn lọc.
                CB cấp tủ luôn ≥ CB lộ ra lớn nhất.
              </div>
              <div className="border-t border-slate-200 pt-2 space-y-2">
                <div className="font-semibold text-slate-700">Tự tối ưu CB tủ</div>
                <label className="flex items-center gap-2 text-slate-700">
                  <input type="checkbox" checked={cbDownsize} onChange={(e) => setCbDownsize(e.target.checked)} />
                  A. Hạ 1 cấp CB tủ khi cấp chọn theo Kat dư &gt; 15%, nếu cấp dưới vẫn ≥ Kat tối thiểu × Ib
                  <input
                    type="number"
                    min={1}
                    max={2.5}
                    step={0.05}
                    value={katPanelMin}
                    disabled={!cbDownsize}
                    onChange={(e) => setKatPanelMin(Number(e.target.value))}
                    className="w-20 px-2 py-1 font-mono tabular-nums bg-white border border-slate-300 rounded disabled:opacity-50"
                    aria-label="Kat tối thiểu của tủ"
                  />
                </label>
                <label className="flex items-center gap-2 text-slate-700">
                  <input type="checkbox" checked={cbElecIr} onChange={(e) => setCbElecIr(e.target.checked)} />
                  B. ACB / MCCB điện tử chỉnh Ir sát Kat × Ib (bước 0,05 In), chọn cáp theo Ir
                </label>
                <div className="text-[11px] text-slate-500">
                  VD Ib 526A, Kat 1.2: không tối ưu → CB 800A; A → 630A. Ib 1.677A: A → ACB 2000A; chỉ B → ACB 2500AF Ir
                  2125A. MCCB tủ ≥ 400A tự dùng bộ cắt điện tử (NSX400/630 chỉ có Micrologic). Lộ nhập tay CB và lộ tải
                  cuối không áp dụng A.
                </div>
              </div>
            </div>
            <div className="col-span-full border border-slate-200 rounded p-3 space-y-2">
              <div className="font-semibold text-slate-700">Chọn MBA / máy phát</div>
              <label className="flex items-center gap-2 text-slate-700">
                Dự phòng phát triển phụ tải (%)
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={5}
                  value={devReserve}
                  onChange={(e) => setDevReserve(Number(e.target.value))}
                  className="w-20 px-2 py-1 font-mono tabular-nums bg-white border border-slate-300 rounded"
                />
              </label>
              <div className="text-[11px] text-slate-500">
                S thiết kế = S tính toán × (1 + dự phòng) để chọn MBA và MPĐ; tải PCCC không nhân dự phòng.
                % mang tải vẫn hiển thị theo tải thực. VD 20%.
              </div>
              <label className="flex items-center gap-2 text-slate-700">
                Kịch bản khi có cháy
                <select
                  value={fireScenario}
                  onChange={(e) => setFireScenario(e.target.value as 'PCCC_ONLY' | 'KEEP_ESSENTIAL')}
                  className="px-2 py-1 bg-white border border-slate-300 rounded"
                >
                  <option value="PCCC_ONLY">Chỉ tải PCCC hoạt động</option>
                  <option value="KEEP_ESSENTIAL">Cắt HVAC, giữ tải ưu tiên khác (KB2b)</option>
                </select>
              </label>
              <div className="text-[11px] text-slate-500">
                KB2b: khi cháy chỉ cắt AHU / quạt / điều hòa; chiếu sáng, UPS, thiết bị thuộc tải ưu tiên vẫn chạy
                cùng tải PCCC.
              </div>
            </div>
            <div className="col-span-full border border-slate-200 rounded p-3 space-y-1">
              <div className="font-semibold text-slate-700">Cắt tải khi có báo cháy (Shunt Trip)</div>
              <label className="flex items-center gap-2 text-slate-700">
                <input
                  type="checkbox"
                  checked={fireShuntTripEnabled}
                  onChange={(e) => setFireShuntTripEnabled(e.target.checked)}
                />
                Tính chọn cuộn cắt Shunt Trip (ST) cho các lộ không ưu tiên — tác động theo tín hiệu FIRE ALARM
              </label>
              <div className="text-[11px] text-slate-500">
                Tự động: lộ không chứa bơm PCCC / tải ưu tiên gắn ST; tủ có tải ưu tiên thì xét từng lộ bên trong.
                Có thể chọn cứng Có / Không cho từng lộ trong bảng thông số.
              </div>
            </div>
            <div className="col-span-full border border-slate-200 rounded p-3 space-y-2">
              <div className="font-semibold text-slate-700">Chống sét lan truyền (SPD)</div>
              <label className="flex items-center gap-2 text-slate-700">
                <input type="checkbox" checked={spdEnabled} onChange={(e) => setSpdEnabled(e.target.checked)} />
                Tính chọn SPD cho các tủ MSB / MDB / DB (IEC 60364-5-53)
              </label>
              <label className="flex items-center gap-2 text-slate-700">
                <input
                  type="checkbox"
                  checked={hasExternalLps}
                  disabled={!spdEnabled}
                  onChange={(e) => setHasExternalLps(e.target.checked)}
                />
                Công trình có kim / lưới thu sét (chống sét đánh thẳng) → MSB dùng SPD Type 1+2
              </label>
              {hasExternalLps && spdEnabled && (
                <div className="flex items-center gap-2">
                  <span className="text-slate-600">Cấp bảo vệ chống sét LPL (IEC 62305):</span>
                  <select
                    value={lpsClass}
                    onChange={(e) => setLpsClass(e.target.value as LpsClass)}
                    className="px-2 py-1 bg-white border border-slate-300 rounded"
                  >
                    <option value="I">I (Iimp 25kA/cực)</option>
                    <option value="II">II (Iimp 18.75kA/cực)</option>
                    <option value="III">III (Iimp 12.5kA/cực)</option>
                    <option value="IV">IV (Iimp 12.5kA/cực)</option>
                  </select>
                </div>
              )}
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Tiêu chuẩn áp dụng
              </label>
              <input
                type="text"
                value={standardLabel}
                onChange={(e) => setStandardLabel(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded"
              />
            </div>
          </div>
        </div>

        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded"
          >
            Hủy
          </button>
          <button
            type="submit"
            className="px-4 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded"
          >
            Lưu thông tin dự án
          </button>
        </div>
      </form>
    </div>
  );
}
