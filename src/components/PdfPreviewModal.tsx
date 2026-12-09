import { isSubPanelKind } from '../utils/nodeKind';
import {
  ArrowLeft,
  ArrowRight,
  Download,
  GripVertical,
  Loader2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Project, SystemCalculationResult } from '../types/electrical';
import { buildPdfReportPages, exportProjectToPdf } from '../utils/pdfExport';
import { planSldPdfSheets } from '../utils/sldPdfPagination';
import { planTemplateSldSheets } from '../utils/cadSldTemplateExport';
import {
  loadPdfExportOptions,
  PDF_LAYER_LABELS,
  PDF_LAYER_ORDER,
  PDF_SECTION_LABELS,
  PDF_SECTION_ORDER,
  PdfExportOptions,
  PdfLayerKey,
  PdfSectionKey,
  savePdfExportOptions,
} from '../utils/pdfExportOptions';

interface PdfPreviewModalProps {
  open: boolean;
  project: Project;
  calc: SystemCalculationResult;
  getSldSvgElement: () => SVGSVGElement | null;
  onReorderMsbChild?: (
    msbId: string,
    sourceNodeId: string,
    targetNodeId: string,
    placeAfter?: boolean
  ) => void;
  onMoveMsbChildStep?: (msbId: string, nodeId: string, delta: -1 | 1) => void;
  onClose: () => void;
  onDownloaded: () => void;
}

export function PdfPreviewModal({
  open,
  project,
  calc,
  getSldSvgElement,
  onReorderMsbChild,
  onMoveMsbChildStep,
  onClose,
  onDownloaded,
}: PdfPreviewModalProps) {
  const [pageDataUrls, setPageDataUrls] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [dragDb, setDragDb] = useState<{ msbId: string; dbId: string } | null>(
    null
  );
  const [dropDb, setDropDb] = useState<{
    msbId: string;
    dbId: string;
    placeAfter: boolean;
  } | null>(null);
  const pageRefs = useRef<Array<HTMLDivElement | null>>([]);
  const [options, setOptions] = useState<PdfExportOptions>(() => loadPdfExportOptions());
  const [fallbackWarning, setFallbackWarning] = useState<string | null>(null);

  const updateOptions = (next: PdfExportOptions) => {
    setOptions(next);
    savePdfExportOptions(next);
  };
  const toggleSection = (k: PdfSectionKey) =>
    updateOptions({ ...options, sections: { ...options.sections, [k]: !options.sections[k] } });
  const toggleLayer = (k: PdfLayerKey) =>
    updateOptions({ ...options, layers: { ...options.layers, [k]: !options.layers[k] } });
  const selectedSectionCount = PDF_SECTION_ORDER.filter((k) => options.sections[k]).length;

  const sldPlan = useMemo(
    () => planSldPdfSheets(project, calc),
    [project, calc]
  );
  // Số tờ sơ đồ kiểu CAD (đúng các tờ của bản vẽ CAD theo mẫu)
  const cadSheetCount = useMemo(() => planTemplateSldSheets(project, calc).length, [project, calc]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    buildPdfReportPages(project, calc, getSldSvgElement(), options)
      .then((canvases) => {
        if (cancelled) return;
        setPageDataUrls(canvases.map((c) => c.toDataURL('image/png')));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, project, calc, getSldSvgElement, options]);

  if (!open) return null;

  const totalPages = pageDataUrls.length;
  const sldSheetCount = options.sections.sld
    ? options.sldStyle === 'CLASSIC'
      ? sldPlan.sheets.length
      : cadSheetCount
    : 0;
  const sldStartPageIndex = Math.max(0, totalPages - sldSheetCount);

  const scrollToSldSheet = (sheetIdx: number) => {
    const targetIdx = sldStartPageIndex + sheetIdx;
    const el = pageRefs.current[targetIdx];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleDownload = async () => {
    setDownloading(true);
    try {
      const result = await exportProjectToPdf(project, calc, getSldSvgElement(), options);
      if (result.mode === 'RASTER_FALLBACK') {
        setFallbackWarning(
          `Bộ xuất Vector gặp lỗi (${result.fallbackReason ?? 'không rõ'}) nên file đã được xuất dạng ảnh PNG 300 DPI dự phòng. Vui lòng báo lại lỗi này.`
        );
      } else {
        setFallbackWarning(null);
        onDownloaded();
      }
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdf-preview-title"
    >
      <div className="bg-white border border-slate-200 rounded-lg shadow-xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2
              id="pdf-preview-title"
              className="text-base font-bold text-slate-900"
            >
              Xem trước Thuyết minh Tính toán PDF (A4 Ngang)
            </h2>
            <p className="text-xs text-slate-500">
              {pageDataUrls.length > 0
                ? `${pageDataUrls.length} trang chuẩn bị tải xuống (PDF Vector) — Đã chọn ${selectedSectionCount}/${PDF_SECTION_ORDER.length} mục thuyết minh và ${sldSheetCount} bản vẽ Sơ đồ đơn tuyến`
                : 'Đang dựng bản xem trước...'}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={downloading || loading}
              onClick={handleDownload}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 disabled:bg-slate-400 rounded transition-colors whitespace-nowrap"
            >
              {downloading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>{downloading ? 'Đang tạo PDF...' : 'Tải file PDF (.pdf)'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng"
              className="p-1.5 text-slate-400 hover:text-slate-700 rounded"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Chọn nội dung & lớp thông số khi xuất */}
        <div className="px-6 py-2.5 border-b border-slate-200 shrink-0 space-y-1.5 text-xs">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="font-semibold text-slate-800 w-40 shrink-0">Nội dung thuyết minh:</span>
            {PDF_SECTION_ORDER.map((k) => (
              <label key={k} className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700">
                <input
                  type="checkbox"
                  checked={options.sections[k]}
                  onChange={() => toggleSection(k)}
                  className="rounded border-slate-300 text-red-700"
                />
                <span>{PDF_SECTION_LABELS[k]}</span>
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="font-semibold text-slate-800 w-40 shrink-0">Lớp thông số hiển thị:</span>
            {PDF_LAYER_ORDER.map((k) => (
              <label key={k} className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700">
                <input
                  type="checkbox"
                  checked={options.layers[k]}
                  onChange={() => toggleLayer(k)}
                  className="rounded border-slate-300 text-red-700"
                />
                <span>{PDF_LAYER_LABELS[k]}</span>
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="font-semibold text-slate-800 w-40 shrink-0">Kiểu sơ đồ đơn tuyến:</span>
            {(
              [
                ['CAD', 'Như bản vẽ CAD (theo mẫu)'],
                ['CLASSIC', 'Tổng quan + chi tiết (kiểu cũ)'],
              ] as const
            ).map(([k, lbl]) => (
              <label key={k} className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700">
                <input
                  type="radio"
                  name="pdf-sld-style"
                  checked={options.sldStyle === k}
                  onChange={() => updateOptions({ ...options, sldStyle: k })}
                  className="border-slate-300 text-red-700"
                />
                <span>{lbl}</span>
              </label>
            ))}
            {options.sldStyle === 'CAD' && (
              <span className="text-[11px] text-slate-500">Lớp thông số không áp dụng cho sơ đồ kiểu CAD (vẽ đầy đủ như file CAD).</span>
            )}
          </div>
          {fallbackWarning && (
            <div className="text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 px-2 py-1 rounded">
              {fallbackWarning}
            </div>
          )}
        </div>

        {/* Interactive SLD Sheet Organizer (Drag & Drop DB positions) */}
        {options.sections.sld && options.sldStyle === 'CLASSIC' && (
        <div className="px-6 py-2.5 bg-slate-50 border-b border-slate-200 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-slate-800">
                Dàn trang Sơ đồ đơn tuyến ({sldPlan.sheets.length} bản vẽ):
              </span>
              <span className="text-slate-500">
                Kéo thả các tủ DB để sắp xếp vị trí ghép trang (~10 lộ/trang A4)
              </span>
            </div>
            {sldPlan.hasSeparatedSmallDbs && (
              <span className="text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                Gợi ý: Có tủ DB &lt; 6 lộ đang nằm rời nhau — kéo thả lại cạnh nhau để dàn chung 1 trang
              </span>
            )}
          </div>

          <div className="flex items-stretch gap-2 overflow-x-auto pb-1">
            {sldPlan.sheets.map((sheet, sIdx) => {
              if (sheet.kind === 'OVERVIEW') {
                return (
                  <button
                    key={`sheet-${sheet.sheetNumber}`}
                    type="button"
                    onClick={() => scrollToSldSheet(sIdx)}
                    className="text-left px-2.5 py-1.5 rounded border border-red-200 bg-red-50/70 hover:bg-red-50 transition-colors shrink-0 min-w-[148px]"
                  >
                    <div className="text-[10px] font-mono font-bold text-red-700">
                      SLD {sheet.sheetNumber} · Tổng quan
                    </div>
                    <div className="text-[11px] font-semibold text-slate-800 truncate max-w-[165px]">
                      TBA + MPĐ + MSB
                    </div>
                    <div className="text-[10px] text-slate-500">
                      Không hiện tải MSB
                    </div>
                  </button>
                );
              }

              if (sheet.kind === 'DETAIL_DIRECT_LOADS') {
                return (
                  <button
                    key={`sheet-${sheet.sheetNumber}`}
                    type="button"
                    onClick={() => scrollToSldSheet(sIdx)}
                    className="text-left px-2.5 py-1.5 rounded border border-slate-200 bg-white hover:border-slate-300 transition-colors shrink-0 min-w-[155px]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-mono font-bold text-slate-700">
                        SLD {sheet.sheetNumber}
                      </span>
                      <span className="text-[10px] font-mono text-slate-500">
                        {sheet.totalLoadsOnSheet} lộ
                      </span>
                    </div>
                    <div className="text-[11px] font-semibold text-slate-800 truncate">
                      Tải trực tiếp {sheet.block.msbUnit.rootMsb.code}
                    </div>
                  </button>
                );
              }

              // DETAIL_DBS
              const isPaired = sheet.blocks.length > 1;
              return (
                <div
                  key={`sheet-${sheet.sheetNumber}`}
                  onClick={() => scrollToSldSheet(sIdx)}
                  className={`px-2 py-1.5 rounded border transition-colors shrink-0 cursor-pointer ${
                    isPaired
                      ? 'border-emerald-200 bg-emerald-50/40 hover:border-emerald-300'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3 mb-1">
                    <span className="text-[10px] font-mono font-bold text-slate-700">
                      SLD {sheet.sheetNumber}
                      {isPaired ? ' (Ghép 2 tủ)' : ''}
                    </span>
                    <span className="text-[10px] font-mono font-semibold text-slate-600">
                      {sheet.totalLoadsOnSheet}/10 lộ
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {sheet.blocks.map((blk) => {
                      const msbId = blk.msbUnit.id;
                      const dbId = blk.db.id;
                      const dbList = blk.msbUnit.rootMsb.children.filter(
                        (c) => isSubPanelKind(c.kind)
                      );
                      const dbIdxInMsb = dbList.findIndex((c) => c.id === dbId);
                      const isDragging = dragDb?.dbId === dbId;
                      const isDropLeft =
                        dropDb?.msbId === msbId &&
                        dropDb.dbId === dbId &&
                        !dropDb.placeAfter;
                      const isDropRight =
                        dropDb?.msbId === msbId &&
                        dropDb.dbId === dbId &&
                        dropDb.placeAfter;

                      return (
                        <div
                          key={`${dbId}-${blk.sliceIndex}`}
                          draggable={!!onReorderMsbChild}
                          onClick={(e) => e.stopPropagation()}
                          onDragStart={(e) => {
                            if (!onReorderMsbChild) return;
                            e.dataTransfer.effectAllowed = 'move';
                            e.dataTransfer.setData('text/plain', dbId);
                            setDragDb({ msbId, dbId });
                          }}
                          onDragOver={(e) => {
                            if (
                              !onReorderMsbChild ||
                              !dragDb ||
                              dragDb.msbId !== msbId ||
                              dragDb.dbId === dbId
                            ) {
                              return;
                            }
                            e.preventDefault();
                            const rect = e.currentTarget.getBoundingClientRect();
                            const placeAfter =
                              e.clientX - rect.left > rect.width / 2;
                            setDropDb({ msbId, dbId, placeAfter });
                          }}
                          onDragLeave={() => {
                            if (dropDb?.dbId === dbId) setDropDb(null);
                          }}
                          onDrop={(e) => {
                            if (
                              !onReorderMsbChild ||
                              !dragDb ||
                              dragDb.msbId !== msbId ||
                              dragDb.dbId === dbId
                            ) {
                              return;
                            }
                            e.preventDefault();
                            e.stopPropagation();
                            const rect = e.currentTarget.getBoundingClientRect();
                            const placeAfter =
                              e.clientX - rect.left > rect.width / 2;
                            onReorderMsbChild(
                              msbId,
                              dragDb.dbId,
                              dbId,
                              placeAfter
                            );
                            setDragDb(null);
                            setDropDb(null);
                          }}
                          onDragEnd={() => {
                            setDragDb(null);
                            setDropDb(null);
                          }}
                          title="Kéo thả để thay đổi vị trí tủ DB khi dàn trang PDF"
                          className={`group inline-flex items-center gap-1 px-1.5 py-1 rounded border bg-white text-[11px] select-none transition-all ${
                            onReorderMsbChild
                              ? 'cursor-grab active:cursor-grabbing'
                              : ''
                          } ${
                            isDragging
                              ? 'opacity-40 border-red-400'
                              : 'border-slate-300 hover:border-red-400'
                          } ${isDropLeft ? 'border-l-4 border-l-red-600' : ''} ${
                            isDropRight ? 'border-r-4 border-r-red-600' : ''
                          }`}
                        >
                          {onReorderMsbChild && (
                            <GripVertical className="w-3 h-3 text-slate-400 group-hover:text-red-600 shrink-0" />
                          )}
                          <span className="font-mono font-bold text-slate-900">
                            {blk.db.code}
                          </span>
                          <span className="font-mono text-[10px] text-slate-500">
                            ({blk.visibleLeaves}l
                            {blk.sliceTotal > 1
                              ? `·${blk.sliceIndex + 1}/${blk.sliceTotal}`
                              : ''}
                            )
                          </span>
                          {onMoveMsbChildStep && blk.sliceIndex === 0 && dbList.length > 1 && (
                            <span className="inline-flex items-center ml-0.5 opacity-60 group-hover:opacity-100">
                              <button
                                type="button"
                                disabled={dbIdxInMsb <= 0}
                                onClick={() =>
                                  onMoveMsbChildStep(msbId, dbId, -1)
                                }
                                title="Đưa tủ DB sang trái"
                                className="p-0.5 text-slate-500 hover:text-red-700 disabled:opacity-25"
                              >
                                <ArrowLeft className="w-2.5 h-2.5" />
                              </button>
                              <button
                                type="button"
                                disabled={dbIdxInMsb >= dbList.length - 1}
                                onClick={() =>
                                  onMoveMsbChildStep(msbId, dbId, 1)
                                }
                                title="Đưa tủ DB sang phải"
                                className="p-0.5 text-slate-500 hover:text-red-700 disabled:opacity-25"
                              >
                                <ArrowRight className="w-2.5 h-2.5" />
                              </button>
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        )}

        {/* Pages Container */}
        <div className="flex-1 overflow-y-auto bg-slate-200/80 p-6 space-y-6">
          {!loading && totalPages === 0 ? (
            <div className="h-72 flex items-center justify-center text-sm text-slate-600">
              Chưa chọn mục nào để xuất.
            </div>
          ) : loading ? (
            <div className="h-72 flex items-center justify-center gap-2.5 text-sm text-slate-600">
              <Loader2 className="w-5 h-5 animate-spin text-red-700" />
              <span>Đang kết xuất thuyết minh kỹ thuật...</span>
            </div>
          ) : (
            pageDataUrls.map((src, idx) => (
              <div
                key={idx}
                ref={(el) => {
                  pageRefs.current[idx] = el;
                }}
                className="bg-white shadow-md border border-slate-300 mx-auto max-w-5xl"
              >
                <img
                  src={src}
                  alt={`Trang ${idx + 1} thuyết minh tính toán`}
                  className="w-full h-auto block"
                />
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
