import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
  X,
} from 'lucide-react';
import React, { useRef, useState } from 'react';
import {
  downloadSampleExcelTemplate,
  EXCEL_COLUMNS_SPEC,
  ExcelParseResult,
  parseLoadExcelFile,
} from '../utils/excelImportExport';
import type { DistributionNode } from '../types/electrical';
import { isPowerLeaf } from '../utils/nodeKind';

/** Tổng P đặt các phụ tải bên dưới (kW) */
function installedKwOf(nodes: DistributionNode[]): number {
  const sum = (ns: DistributionNode[]): number =>
    ns.reduce((acc, n) => acc + (isPowerLeaf(n) ? n.ratedPowerKw : sum(n.children)), 0);
  return Number(sum(nodes).toFixed(1));
}

interface ExcelImportModalProps {
  open: boolean;
  activeProjectName: string;
  onClose: () => void;
  onConfirmImport: (
    result: ExcelParseResult,
    mode: 'REPLACE_CURRENT' | 'NEW_PROJECT',
    newProjectName?: string
  ) => void;
}

export function ExcelImportModal({
  open,
  activeProjectName,
  onClose,
  onConfirmImport,
}: ExcelImportModalProps) {
  const [activeTab, setActiveTab] = useState<'upload' | 'schema'>('upload');
  const [dragActive, setDragActive] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const [parseResult, setParseResult] = useState<ExcelParseResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [importMode, setImportMode] = useState<'REPLACE_CURRENT' | 'NEW_PROJECT'>(
    'REPLACE_CURRENT'
  );
  const [newProjectName, setNewProjectName] = useState('Dự án nhập từ Excel');
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const handleFile = async (file: File) => {
    setError(null);
    setFileName(file.name);
    try {
      const res = await parseLoadExcelFile(file);
      setParseResult(res);
      const baseName = file.name.replace(/\.(xlsx|xls|csv)$/i, '');
      setNewProjectName(baseName || 'Dự án nhập từ Excel');
    } catch (err) {
      setParseResult(null);
      setError(
        err instanceof Error
          ? err.message
          : 'Không thể đọc file Excel. Vui lòng kiểm tra định dạng bảng.'
      );
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleFile(file);
    }
  };

  const handleReset = () => {
    setFileName(null);
    setParseResult(null);
    setError(null);
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="excel-import-title"
    >
      <div className="bg-white border border-slate-200 rounded-lg shadow-xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2
              id="excel-import-title"
              className="text-base font-bold text-slate-900"
            >
              Nhập danh sách phụ tải từ Excel (.xlsx / .csv)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Tải file biểu mẫu chuẩn, điền danh sách tủ phân phối & phụ tải, sau đó nạp vào phần mềm để tự động tính toán.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => void downloadSampleExcelTemplate()}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Tải file Excel mẫu (.xlsx)</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng hộp thoại"
              className="p-1.5 text-slate-400 hover:text-slate-700 rounded"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Sub-navigation Tabs */}
        <div className="px-6 border-b border-slate-200 bg-slate-50 flex items-center gap-6 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('upload')}
            className={`py-2.5 text-xs font-semibold border-b-2 transition-colors ${
              activeTab === 'upload'
                ? 'border-red-700 text-red-700'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            1. Tải lên & Xem trước dữ liệu
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('schema')}
            className={`py-2.5 text-xs font-semibold border-b-2 transition-colors ${
              activeTab === 'schema'
                ? 'border-red-700 text-red-700'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            2. Cấu trúc các cột dữ liệu biểu mẫu ({EXCEL_COLUMNS_SPEC.length} cột)
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {activeTab === 'schema' ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-slate-600">
                  Bảng bên dưới quy định các trường dữ liệu trong sheet{' '}
                  <strong className="font-mono text-slate-800">Danh_sach_phu_tai</strong>. Phần mềm tự động nhận diện tiêu đề tiếng Việt có dấu hoặc không dấu và tự điền giá trị mặc định cho các cột tùy chọn.
                </p>
                <button
                  type="button"
                  onClick={() => void downloadSampleExcelTemplate()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Tải ngay file mẫu</span>
                </button>
              </div>

              <div className="border border-slate-200 rounded overflow-hidden">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr className="text-[11px] font-semibold text-slate-600">
                      <th className="py-2 px-3">STT</th>
                      <th className="py-2 px-3">Tên cột Excel</th>
                      <th className="py-2 px-3">Mức độ</th>
                      <th className="py-2 px-3">Giá trị ví dụ</th>
                      <th className="py-2 px-3">Ý nghĩa kỹ thuật & Mặc định</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {EXCEL_COLUMNS_SPEC.map((col, idx) => (
                      <tr key={col.key} className="hover:bg-slate-50/70">
                        <td className="py-2 px-3 font-mono text-slate-500">
                          {idx + 1}
                        </td>
                        <td className="py-2 px-3 font-semibold text-slate-900 whitespace-nowrap">
                          {col.header}
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          <span
                            className={`text-[11px] font-medium ${
                              col.required ? 'text-rose-700' : 'text-slate-500'
                            }`}
                          >
                            {col.required ? '● Bắt buộc' : 'Tùy chọn'}
                          </span>
                        </td>
                        <td className="py-2 px-3 font-mono text-[11px] text-red-800">
                          {col.example}
                        </td>
                        <td className="py-2 px-3 text-slate-600">{col.description}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Dropzone */}
              {!parseResult ? (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  className={`border-2 border-dashed rounded-lg p-10 text-center cursor-pointer transition-colors ${
                    dragActive
                      ? 'border-red-600 bg-red-50/70'
                      : 'border-slate-300 bg-slate-50/50 hover:border-red-500 hover:bg-slate-50'
                  }`}
                >
                  <Upload className="w-8 h-8 text-red-700 mx-auto mb-3" />
                  <p className="text-sm font-semibold text-slate-900">
                    Kéo thả file Excel (.xlsx, .xls, .csv) vào đây hoặc bấm để chọn file
                  </p>
                  <p className="text-xs text-slate-500 mt-1.5">
                    Chưa có file đúng chuẩn? Bấm nút{' '}
                    <span className="font-semibold text-emerald-700">
                      Tải file Excel mẫu (.xlsx)
                    </span>{' '}
                    ở góc trên để lấy bảng mẫu có sẵn công thức và hướng dẫn.
                  </p>
                </div>
              ) : (
                /* Preview State */
                <div className="space-y-4">
                  {/* Summary & Mode Picker */}
                  <div className="p-4 bg-slate-50 border border-slate-200 rounded flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
                      <div>
                        <div className="text-xs font-semibold text-slate-900">
                          Đã đọc file: <span className="font-mono">{fileName}</span>
                        </div>
                        <div className="text-xs text-slate-600 font-mono tabular-nums mt-0.5">
                          {parseResult.mdbCount > 0 ? `${parseResult.mdbCount} tủ MDB · ` : ''}{parseResult.dbCount} tủ nhánh DB · {parseResult.loadCount}{' '}
                          lộ phụ tải · Tổng công suất đặt:{' '}
                          <strong className="text-slate-900">
                            {parseResult.totalInstalledKw} kW
                          </strong>
                        </div>
                        {parseResult.msbGroups.length > 1 && (
                          <div className="text-xs text-slate-700 font-mono tabular-nums mt-0.5">
                            {parseResult.msbGroups.length} tủ MSB → {parseResult.msbGroups.length} trạm biến áp:{' '}
                            {parseResult.msbGroups
                              .map(
                                (g, i) =>
                                  `TBA-0${i + 1} ↔ ${g.code} (${g.children.length} lộ, ${installedKwOf(g.children)} kW)`
                              )
                              .join(' · ')}
                          </div>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleReset}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded"
                    >
                      Chọn file khác
                    </button>
                  </div>

                  {/* Warnings if any */}
                  {parseResult.warnings.length > 0 && (
                    <div className="p-3 bg-amber-50 border border-amber-200 rounded space-y-1">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-800">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>Lưu ý chuẩn hóa dữ liệu ({parseResult.warnings.length}):</span>
                      </div>
                      <ul className="text-xs text-amber-800 space-y-0.5 pl-5 list-disc">
                        {parseResult.warnings.slice(0, 5).map((w, i) => (
                          <li key={i}>{w}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Import Mode Options */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <label
                      className={`p-3 border rounded cursor-pointer transition-colors ${
                        importMode === 'REPLACE_CURRENT'
                          ? 'border-red-600 bg-red-50/50'
                          : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="importMode"
                          checked={importMode === 'REPLACE_CURRENT'}
                          onChange={() => setImportMode('REPLACE_CURRENT')}
                          className="text-red-700 focus:ring-red-600"
                        />
                        <span className="text-xs font-semibold text-slate-900">
                          Cập nhật vào dự án hiện tại
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1 pl-5">
                        {parseResult.msbGroups.length > 1
                          ? `Thay danh sách tủ & tải của các MSB trùng mã trong "${activeProjectName}"; MSB chưa có sẽ được thêm trạm biến áp mới. Giữ cấu hình MBA hiện có.`
                          : `Thay thế danh sách tủ & tải của "${activeProjectName}", giữ cấu hình MBA hiện có.`}
                      </p>
                    </label>

                    <label
                      className={`p-3 border rounded cursor-pointer transition-colors ${
                        importMode === 'NEW_PROJECT'
                          ? 'border-red-600 bg-red-50/50'
                          : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="importMode"
                          checked={importMode === 'NEW_PROJECT'}
                          onChange={() => setImportMode('NEW_PROJECT')}
                          className="text-red-700 focus:ring-red-600"
                        />
                        <span className="text-xs font-semibold text-slate-900">
                          Tạo dự án mới & Tự gợi ý công suất MBA
                        </span>
                      </div>
                      {importMode === 'NEW_PROJECT' ? (
                        <input
                          type="text"
                          value={newProjectName}
                          onChange={(e) => setNewProjectName(e.target.value)}
                          onClick={(e) => e.stopPropagation()}
                          placeholder="Nhập tên dự án mới..."
                          className="mt-2 ml-5 w-[calc(100%-1.25rem)] px-2.5 py-1 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
                        />
                      ) : (
                        <p className="text-[11px] text-slate-500 mt-1 pl-5">
                          Khởi tạo công trình mới và tự chọn MBA 22/0.4kV phù hợp tổng công suất.
                        </p>
                      )}
                    </label>
                  </div>

                  {/* Data Preview Table */}
                  <div className="border border-slate-200 rounded overflow-hidden max-h-64 overflow-y-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="sticky top-0 bg-slate-50 border-b border-slate-200">
                        <tr className="text-[11px] font-semibold text-slate-600">
                          <th className="py-2 px-2.5">Tủ cha</th>
                          <th className="py-2 px-2.5">Mã lộ</th>
                          <th className="py-2 px-2.5">Tên tủ / Phụ tải</th>
                          <th className="py-2 px-2.5">Loại</th>
                          <th className="py-2 px-2.5">Pha</th>
                          <th className="py-2 px-2.5 text-right">P đặt (kW)</th>
                          <th className="py-2 px-2.5 text-right">Ksd/Kdt</th>
                          <th className="py-2 px-2.5 text-right">cos φ</th>
                          <th className="py-2 px-2.5">Cáp / PP</th>
                          <th className="py-2 px-2.5 text-right">L (m)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {parseResult.rows.map((r, i) => (
                          <tr
                            key={i}
                            className={
                              r.kind !== 'LOAD' ? 'bg-slate-50/70 font-medium' : ''
                            }
                          >
                            <td
                              className={`py-1.5 px-2.5 font-mono ${
                                r.parentSource === 'inferred' ? 'text-amber-700' : 'text-slate-500'
                              }`}
                              title={
                                r.parentSource === 'inferred'
                                  ? 'Không ghi tủ cấp nguồn — tự gắn vào tủ gần nhất phía trên'
                                  : r.parentSource === 'default'
                                    ? 'Nối thẳng vào MSB'
                                    : 'Theo cột Tủ cấp nguồn trong file'
                              }
                            >
                              {r.parentSource === 'inferred' ? `↑ ${r.parentCode}` : r.parentCode}
                            </td>
                            <td className="py-1.5 px-2.5 font-mono font-semibold text-slate-800">
                              {r.code}
                            </td>
                            <td className="py-1.5 px-2.5 text-slate-900 max-w-[200px] truncate">
                              {r.name}
                            </td>
                            <td className="py-1.5 px-2.5 font-mono text-slate-600">
                              {r.kind}
                            </td>
                            <td className="py-1.5 px-2.5 font-mono text-slate-600">
                              {r.phase}
                            </td>
                            <td className="py-1.5 px-2.5 text-right font-mono tabular-nums">
                              {r.ratedPowerKw}
                            </td>
                            <td className="py-1.5 px-2.5 text-right font-mono tabular-nums">
                              {r.demandFactor}
                            </td>
                            <td className="py-1.5 px-2.5 text-right font-mono tabular-nums">
                              {r.cosPhi}
                            </td>
                            <td className="py-1.5 px-2.5 font-mono text-slate-600">
                              {r.material}/{r.insulation} ({r.method})
                            </td>
                            <td className="py-1.5 px-2.5 text-right font-mono tabular-nums">
                              {r.lengthM}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {error && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded text-xs text-rose-800">
                  {error}
                </div>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    void handleFile(file);
                    e.target.value = '';
                  }
                }}
              />
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
          <span className="text-xs text-slate-500">
            Hỗ trợ định dạng <span className="font-mono">.xlsx, .xls, .csv</span> (Excel tiếng Việt & Anh)
          </span>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={!parseResult}
              onClick={() => {
                if (parseResult) {
                  onConfirmImport(parseResult, importMode, newProjectName);
                }
              }}
              className={`px-4 py-2 text-xs font-semibold text-white rounded transition-colors ${
                parseResult
                  ? 'bg-red-700 hover:bg-red-800'
                  : 'bg-slate-300 cursor-not-allowed'
              }`}
            >
              Nạp dữ liệu & Tính toán ngay
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
