import {
  CheckCircle2,
  Download,
  FileCode2,
  FileUp,
  Info,
  Loader2,
  Trash2,
  X,
} from 'lucide-react';
import React, { useMemo, useRef, useState } from 'react';
import {
  CadPlacementMode,
  CadTitleBlockTemplate,
} from '../types/cadTemplate';
import { parseCadTitleBlockFile } from '../utils/cadTitleBlockParser';
import { CAD_FIELD_LABELS } from '../utils/cadTitleBlockAnalysis';

interface CadTemplateModalProps {
  open: boolean;
  template: CadTitleBlockTemplate | null;
  onClose: () => void;
  onSaveTemplate: (tpl: CadTitleBlockTemplate | null) => void;
  onExportCad: () => void;
}

function aciToCssColor(colorIndex?: number): string {
  switch (colorIndex) {
    case 1:
      return '#F87171'; // Red
    case 2:
      return '#FACC15'; // Yellow
    case 3:
      return '#4ADE80'; // Green
    case 4:
      return '#22D3EE'; // Cyan
    case 5:
      return '#60A5FA'; // Blue
    case 6:
      return '#E879F9'; // Magenta
    case 8:
    case 9:
      return '#94A3B8'; // Gray
    default:
      return '#E2E8F0';
  }
}

export function CadTemplateModal({
  open,
  template,
  onClose,
  onSaveTemplate,
  onExportCad,
}: CadTemplateModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const previewSvgContent = useMemo(() => {
    if (!template || template.primitives.length === 0) return null;
    const { width, height } = template.bounds;
    const padX = width * 0.03;
    const padY = height * 0.03;
    const strokeW = Math.max(width, height) * 0.0022;

    // Giữ tối đa 2500 entity để preview SVG luôn mượt
    const list = template.primitives.slice(0, 2500);

    const elements = list.map((p, idx) => {
      const col = aciToCssColor(p.colorIndex);
      if (p.kind === 'LINE') {
        return (
          <line
            key={idx}
            x1={p.x1}
            y1={height - p.y1}
            x2={p.x2}
            y2={height - p.y2}
            stroke={col}
            strokeWidth={strokeW}
            strokeDasharray={p.lineType === 'DASHED' ? `${strokeW * 4} ${strokeW * 2}` : undefined}
          />
        );
      }
      if (p.kind === 'POLYLINE' && p.points.length >= 2) {
        const pts = p.points.map((pt) => `${pt.x},${height - pt.y}`).join(' ');
        return p.closed ? (
          <polygon
            key={idx}
            points={pts}
            fill="none"
            stroke={col}
            strokeWidth={strokeW}
            strokeDasharray={p.lineType === 'DASHED' ? `${strokeW * 4} ${strokeW * 2}` : undefined}
          />
        ) : (
          <polyline
            key={idx}
            points={pts}
            fill="none"
            stroke={col}
            strokeWidth={strokeW}
            strokeDasharray={p.lineType === 'DASHED' ? `${strokeW * 4} ${strokeW * 2}` : undefined}
          />
        );
      }
      if (p.kind === 'SOLID' && p.points.length >= 3) {
        const pts = p.points.map((pt) => `${pt.x},${height - pt.y}`).join(' ');
        return (
          <polygon
            key={idx}
            points={pts}
            fill={col}
            fillOpacity={0.35}
            stroke={col}
            strokeWidth={strokeW * 0.6}
          />
        );
      }
      if (p.kind === 'CIRCLE') {
        return (
          <circle
            key={idx}
            cx={p.cx}
            cy={height - p.cy}
            r={p.r}
            fill="none"
            stroke={col}
            strokeWidth={strokeW}
          />
        );
      }
      if (p.kind === 'ARC') {
        const sRad = (p.startDeg * Math.PI) / 180;
        const eRad = (p.endDeg * Math.PI) / 180;
        const sx = p.cx + p.r * Math.cos(sRad);
        const sy = height - (p.cy + p.r * Math.sin(sRad));
        const ex = p.cx + p.r * Math.cos(eRad);
        const ey = height - (p.cy + p.r * Math.sin(eRad));
        let sweep = ((p.endDeg - p.startDeg) % 360 + 360) % 360;
        const largeArc = sweep > 180 ? 1 : 0;
        const d = `M ${sx} ${sy} A ${p.r} ${p.r} 0 ${largeArc} 0 ${ex} ${ey}`;
        return (
          <path
            key={idx}
            d={d}
            fill="none"
            stroke={col}
            strokeWidth={strokeW}
          />
        );
      }
      if (p.kind === 'TEXT') {
        const firstLine = p.text.split('\n')[0] || '';
        const anchor =
          p.hAlign === 'CENTER'
            ? 'middle'
            : p.hAlign === 'RIGHT'
              ? 'end'
              : 'start';
        const svgY = height - p.y;
        const rot = p.rotationDeg ? -p.rotationDeg : 0;
        return (
          <text
            key={idx}
            x={p.x}
            y={svgY}
            fontSize={Math.max(p.height * 1.1, strokeW * 3)}
            fill={p.attribTag ? '#FACC15' : col}
            textAnchor={anchor}
            transform={rot ? `rotate(${rot} ${p.x} ${svgY})` : undefined}
            fontFamily="Arial, sans-serif"
          >
            {firstLine}
          </text>
        );
      }
      return null;
    });

    // Lớp phủ: vùng vẽ (xanh), dải khung tên (cam), ô tự điền (vàng)
    const rectEl = (
      r: { x: number; y: number; w: number; h: number } | undefined,
      color: string,
      key: string
    ) =>
      r ? (
        <rect
          key={key}
          x={r.x}
          y={height - r.y - r.h}
          width={r.w}
          height={r.h}
          fill={color}
          fillOpacity={0.08}
          stroke={color}
          strokeWidth={strokeW * 1.5}
          strokeDasharray={`${strokeW * 6} ${strokeW * 3}`}
        />
      ) : null;
    const overlays = [
      template.placementMode === 'FULL_FRAME' ? rectEl(template.drawingArea, '#34D399', 'ov-da') : null,
      rectEl(template.titleBlockRect, '#FB923C', 'ov-tb'),
      ...(template.fields ?? [])
        .filter((fd) => fd.enabled)
        .map((fd) =>
          rectEl(
            { x: fd.x, y: fd.y - fd.height * 0.7, w: fd.maxWidth, h: fd.height * 1.4 },
            '#FACC15',
            `ov-f-${fd.key}`
          )
        ),
    ];

    return {
      viewBox: `${-padX} ${-padY} ${width + padX * 2} ${height + padY * 2}`,
      elements: [...elements, ...overlays],
    };
  }, [template]);

  if (!open) return null;

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.dwg') && !lower.endsWith('.dxf')) {
      setErrorMsg('Vui lòng chọn file AutoCAD định dạng .dwg hoặc .dxf.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      const parsed = await parseCadTitleBlockFile(file, '/wasm');
      onSaveTemplate(parsed);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Không đọc được file CAD. Vui lòng thử lại với file .dwg hoặc .dxf khác.'
      );
    } finally {
      setLoading(false);
    }
  };

  const updateTemplateField = (patch: Partial<CadTitleBlockTemplate>) => {
    if (!template) return;
    onSaveTemplate({ ...template, ...patch });
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-lg shadow-xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-md bg-red-50 border border-red-200 flex items-center justify-center">
              <FileCode2 className="w-4 h-4 text-red-700" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Nạp khung tên & khung bản vẽ AutoCAD (.dwg / .dxf)
              </h2>
              <p className="text-xs text-slate-500">
                Dùng mẫu khung tên công ty của bạn để đóng khung cho tất cả tờ SLD-01, SLD-02... khi xuất CAD
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100"
            aria-label="Đóng"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          {/* Upload Zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const f = e.dataTransfer.files?.[0];
              void handleFile(f);
            }}
            onClick={() => !loading && fileInputRef.current?.click()}
            className={`border-2 border-dashed rounded-lg p-5 text-center cursor-pointer transition-colors ${
              dragOver
                ? 'border-red-600 bg-red-50/60'
                : 'border-slate-300 hover:border-red-500 hover:bg-slate-50'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".dwg,.dxf"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                void handleFile(f);
              }}
            />
            {loading ? (
              <div className="flex flex-col items-center gap-2 py-2">
                <Loader2 className="w-6 h-6 text-red-700 animate-spin" />
                <p className="text-xs font-semibold text-slate-700">
                  Đang giải mã cấu trúc Block & Layer từ file AutoCAD...
                </p>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-1.5">
                <FileUp className="w-6 h-6 text-red-700" />
                <p className="text-xs font-semibold text-slate-800">
                  {template
                    ? 'Nhấp hoặc kéo thả file .DWG / .DXF mới để thay đổi khung tên'
                    : 'Nhấp chọn hoặc kéo thả file khung tên .DWG / .DXF từ máy tính'}
                </p>
                <p className="text-[11px] text-slate-500">
                  Hỗ trợ trực tiếp file AutoCAD .dwg (R14–2024) và .dxf (kể cả Block / Attribute khung tên)
                </p>
              </div>
            )}
          </div>

          {errorMsg && (
            <div className="px-3.5 py-2.5 rounded-md bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
              {errorMsg}
            </div>
          )}

          {/* Loaded Template Info & Preview */}
          {template && (
            <div className="border border-slate-200 rounded-lg overflow-hidden bg-slate-50">
              <div className="px-4 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="text-xs font-bold text-slate-900">
                    {template.fileName}
                  </span>
                  <span className="px-1.5 py-0.5 text-[10px] font-mono font-semibold bg-slate-100 text-slate-700 rounded border border-slate-200">
                    {template.sourceFormat}
                  </span>
                </div>
                <div className="flex items-center gap-3 text-[11px] font-mono text-slate-500">
                  <span>
                    KT: {Math.round(template.bounds.width)} ×{' '}
                    {Math.round(template.bounds.height)}
                  </span>
                  <span>{template.stats.entityCount} đối tượng</span>
                  {template.stats.blockCount > 0 && (
                    <span>{template.stats.blockCount} block</span>
                  )}
                </div>
              </div>

              {/* Vector Preview */}
              {previewSvgContent && (
                <div className="p-3 bg-[#0B1220] flex items-center justify-center">
                  <svg
                    viewBox={previewSvgContent.viewBox}
                    className="w-full h-56 max-h-56"
                    preserveAspectRatio="xMidYMid meet"
                  >
                    {previewSvgContent.elements}
                  </svg>
                </div>
              )}

              {/* Configuration Controls */}
              <div className="p-4 space-y-3 bg-white border-t border-slate-200">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Kiểu bố trí khi ghép vào sơ đồ xuất CAD:
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {(
                      [
                        {
                          id: 'FULL_FRAME' as CadPlacementMode,
                          title: 'Khung bản vẽ trọn bộ (Viền + Khung tên)',
                          desc: 'Dùng toàn bộ viền & khung tên trong file để bọc từng tờ SLD-01, SLD-02... giữ đúng tỷ lệ gốc.',
                        },
                        {
                          id: 'TITLE_BLOCK_ONLY' as CadPlacementMode,
                          title: 'Chỉ góc khung tên (Gắn góc phải dưới)',
                          desc: 'Giữ viền bản vẽ chuẩn của phần mềm và thay góc khung tên mặc định bằng mẫu của bạn.',
                        },
                      ] as const
                    ).map((opt) => {
                      const active = template.placementMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            updateTemplateField({ placementMode: opt.id })
                          }
                          className={`text-left p-2.5 rounded-md border transition-colors ${
                            active
                              ? 'border-red-600 bg-red-50/70'
                              : 'border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <div className="text-xs font-bold text-slate-900">
                            {opt.title}
                          </div>
                          <div className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                            {opt.desc}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-5 pt-1">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={template.enabled}
                      onChange={(e) =>
                        updateTemplateField({ enabled: e.target.checked })
                      }
                      className="rounded border-slate-300 text-red-700 focus:ring-red-600"
                    />
                    <span>Áp dụng mẫu này khi xuất AutoCAD (.dxf)</span>
                  </label>

                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={template.stampSheetBadge}
                      onChange={(e) =>
                        updateTemplateField({
                          stampSheetBadge: e.target.checked,
                        })
                      }
                      className="rounded border-slate-300 text-red-700 focus:ring-red-600"
                    />
                    <span>Ghi tiêu đề [SLD-01/N] ở góc trên mỗi tờ bản vẽ</span>
                  </label>
                </div>

                <div className="text-[11px] text-slate-600 leading-relaxed space-y-0.5">
                  {template.frameRect ? (
                    <div>
                      <span className="font-semibold text-emerald-700">✓ Nhận diện viền khung bản vẽ</span>{' '}
                      {Math.round(template.frameRect.w)} × {Math.round(template.frameRect.h)}
                      {template.drawingArea && (
                        <>
                          {' '}· vùng vẽ sơ đồ{' '}
                          <span className="font-mono">
                            {Math.round(template.drawingArea.w)} × {Math.round(template.drawingArea.h)}
                          </span>{' '}
                          (khung xanh — sơ đồ SLD được đặt gọn trong vùng này)
                        </>
                      )}
                    </div>
                  ) : (
                    <div>Không thấy viền khung kín — coi file là góc khung tên.</div>
                  )}
                  {(template.vniConvertedCount ?? 0) > 0 && (
                    <div>
                      <span className="font-semibold text-emerald-700">✓ Chữ font VNI</span> đã chuyển sang
                      Unicode ({template.vniConvertedCount} dòng) để hiển thị đúng dấu tiếng Việt.
                    </div>
                  )}
                </div>

                {(template.fields?.length ?? 0) > 0 && (
                  <div className="pt-1">
                    <div className="text-xs font-semibold text-slate-700 mb-1">
                      Ô tự điền nhận diện theo nhãn khung tên (khung vàng trên hình):
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
                      {template.fields!.map((fd) => (
                        <label
                          key={fd.key}
                          className="inline-flex items-start gap-2 text-[11px] text-slate-700 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={fd.enabled}
                            onChange={(e) =>
                              updateTemplateField({
                                fields: template.fields!.map((x) =>
                                  x.key === fd.key ? { ...x, enabled: e.target.checked } : x
                                ),
                              })
                            }
                            className="mt-0.5 rounded border-slate-300 text-red-700 focus:ring-red-600"
                          />
                          <span>
                            <span className="font-semibold">{CAD_FIELD_LABELS[fd.key]}</span>{' '}
                            <span className="text-slate-400">— nhãn “{fd.labelText}”</span>
                            {fd.occupied && (
                              <span className="block text-amber-700">
                                Ô đang có sẵn nội dung{fd.enabled ? ' — sẽ thay bằng giá trị tự điền' : ' — giữ nguyên'}
                              </span>
                            )}
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                {template.detectedTags.length > 0 && (
                  <div className="pt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
                    <span className="font-semibold">
                      Thuộc tính tự điền phát hiện:
                    </span>
                    {template.detectedTags.map((tag) => (
                      <span
                        key={tag}
                        className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-mono text-[10px]"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Auto-fill placeholder tip */}
          <div className="flex items-start gap-2.5 p-3 rounded-md bg-slate-50 border border-slate-200 text-[11px] text-slate-600 leading-relaxed">
            <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold text-slate-800">
                Mẹo tự điền thông tin theo từng tờ SLD-01, SLD-02:
              </span>{' '}
              Nếu khung tên AutoCAD của bạn có Block Attribute (tag như{' '}
              <code className="font-mono text-slate-800">SO_HIEU</code>,{' '}
              <code className="font-mono text-slate-800">TEN_BAN_VE</code>,{' '}
              <code className="font-mono text-slate-800">TEN_DU_AN</code>,{' '}
              <code className="font-mono text-slate-800">CHU_DAU_TU</code>) hoặc
              text dạng{' '}
              <code className="font-mono text-slate-800">{'{PROJECT}'}</code>,{' '}
              <code className="font-mono text-slate-800">{'{SHEET_NO}'}</code>,{' '}
              <code className="font-mono text-slate-800">{'{SHEET_TITLE}'}</code>,{' '}
              <code className="font-mono text-slate-800">{'{DATE}'}</code>, phần mềm
              sẽ tự động điền đúng số tờ &amp; tên tủ DB cho từng bản vẽ. Khung tên chỉ có nhãn cố định
              (TÊN BẢN VẼ, DRAWING No, DỰ ÁN, DATE...) cũng được nhận diện để điền giá trị vào ô tương ứng.
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
          <div>
            {template && (
              <button
                type="button"
                onClick={() => onSaveTemplate(null)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 rounded-md border border-red-200 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Xóa mẫu khung tên</span>
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-md"
            >
              Đóng
            </button>
            <button
              type="button"
              onClick={() => {
                onExportCad();
                onClose();
              }}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-md transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Xuất CAD (.dxf) ngay</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
