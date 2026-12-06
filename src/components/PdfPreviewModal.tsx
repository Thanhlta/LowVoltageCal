import { Download, Loader2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Project, SystemCalculationResult } from '../types/electrical';
import { buildPdfReportPages, exportProjectToPdf } from '../utils/pdfExport';

interface PdfPreviewModalProps {
  open: boolean;
  project: Project;
  calc: SystemCalculationResult;
  getSldSvgElement: () => SVGSVGElement | null;
  onClose: () => void;
  onDownloaded: () => void;
}

export function PdfPreviewModal({
  open,
  project,
  calc,
  getSldSvgElement,
  onClose,
  onDownloaded,
}: PdfPreviewModalProps) {
  const [pageDataUrls, setPageDataUrls] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    buildPdfReportPages(project, calc, getSldSvgElement())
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
  }, [open, project, calc, getSldSvgElement]);

  if (!open) return null;

  const handleDownload = async () => {
    setDownloading(true);
    try {
      await exportProjectToPdf(project, calc, getSldSvgElement());
      onDownloaded();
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
                ? `${pageDataUrls.length} trang chuẩn bị tải xuống — Đầy đủ thông số MBA, Máy phát điện, Tủ bù, Bảng tải và Sơ đồ đơn tuyến`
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

        {/* Pages Container */}
        <div className="flex-1 overflow-y-auto bg-slate-200/80 p-6 space-y-6">
          {loading ? (
            <div className="h-72 flex items-center justify-center gap-2.5 text-sm text-slate-600">
              <Loader2 className="w-5 h-5 animate-spin text-red-700" />
              <span>Đang kết xuất thuyết minh kỹ thuật...</span>
            </div>
          ) : (
            pageDataUrls.map((src, idx) => (
              <div
                key={idx}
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
