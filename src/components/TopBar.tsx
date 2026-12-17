import {
  ChevronDown,
  Download,
  Eye,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FileUp,
  Moon,
  Sun,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

export type WorkspaceTab = 'sld' | 'loads' | 'shortcircuit' | 'transformer';
export type ThemeMode = 'light' | 'dark';

interface TopBarProps {
  activeTab: WorkspaceTab;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onSelectTab: (tab: WorkspaceTab) => void;
  onExportXlsx: () => void;
  onExportCsv: () => void;
  onExportCad: () => void;
  onOpenCadTemplateModal: () => void;
  hasCustomCadTemplate?: boolean;
  onOpenExcelImport: () => void;
  onDownloadExcelTemplate: () => void;
  onExportPdf: () => void;
  onPreviewPdf: () => void;
  onExportJson: () => void;
  onImportJson: (file: File) => void;
}

const NAV_TABS: { id: WorkspaceTab; label: string }[] = [
  { id: 'sld', label: 'Sơ đồ đơn tuyến' },
  { id: 'loads', label: 'Bảng phụ tải & Cáp' },
  { id: 'shortcircuit', label: 'Ngắn mạch & Sụt áp' },
  { id: 'transformer', label: 'MBA, MPĐ & Tủ bù' },
];

export function TopBar({
  activeTab,
  theme,
  onToggleTheme,
  onSelectTab,
  onExportXlsx,
  onExportCsv,
  onExportCad,
  onOpenCadTemplateModal,
  hasCustomCadTemplate,
  onOpenExcelImport,
  onDownloadExcelTemplate,
  onExportPdf,
  onPreviewPdf,
  onExportJson,
  onImportJson,
}: TopBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Menu "Tệp" của bản Electron (electron/main.cjs) gửi sự kiện 'lvc-menu' vào trang
  const onExportJsonRef = useRef(onExportJson);
  onExportJsonRef.current = onExportJson;
  useEffect(() => {
    const onMenu = (e: Event) => {
      const cmd = (e as CustomEvent<string>).detail;
      if (cmd === 'save-json') onExportJsonRef.current();
      else if (cmd === 'open-json') fileInputRef.current?.click();
    };
    window.addEventListener('lvc-menu', onMenu);
    return () => window.removeEventListener('lvc-menu', onMenu);
  }, []);

  return (
    <header className="no-print h-14 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-6 shrink-0 z-30">
      {/* Zone 1: Official TPL Logo + Single-line Software Brand Wordmark */}
      <button
        type="button"
        onClick={() => onSelectTab('sld')}
        className="whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-600 rounded flex items-center gap-3 py-1"
      >
        <span className="inline-flex items-center dark:bg-white/95 dark:px-1.5 dark:py-0.5 dark:rounded">
          <img
            src="/assets/tpl-logo.png"
            alt="Logo Công ty Cổ phần Kỹ thuật Tân Phát Long"
            className="h-7 w-auto object-contain shrink-0"
          />
        </span>
        <span aria-hidden="true" className="h-5 w-px bg-slate-300 dark:bg-slate-700 shrink-0" />
        <span className="text-base font-bold tracking-tight text-slate-900">
          LowVoltage<span className="text-red-700">Cal</span>
        </span>
      </button>

      {/* Zone 2: 4 concise single-line navigation links */}
      <nav
        aria-label="Điều hướng chính"
        className="flex items-center gap-6 overflow-x-auto h-full"
      >
        {NAV_TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectTab(tab.id)}
              className={`h-full inline-flex items-center text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-600 ${
                isActive
                  ? 'border-red-700 text-red-700'
                  : 'border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-300'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: Theme Toggle + 1 primary CTA */}
      <div className="flex items-center gap-2.5 shrink-0">
        <button
          type="button"
          onClick={onToggleTheme}
          title={theme === 'dark' ? 'Chuyển sang giao diện nền sáng' : 'Chuyển sang giao diện nền tối'}
          aria-label={theme === 'dark' ? 'Chuyển sang giao diện nền sáng' : 'Chuyển sang giao diện nền tối'}
          className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
        >
          {theme === 'dark' ? (
            <>
              <Sun className="w-3.5 h-3.5 text-amber-400" />
              <span className="hidden sm:inline">Nền sáng</span>
            </>
          ) : (
            <>
              <Moon className="w-3.5 h-3.5 text-slate-600" />
              <span className="hidden sm:inline">Nền tối</span>
            </>
          )}
        </button>

        <div className="relative shrink-0" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-md transition-colors whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-600 focus-visible:ring-offset-2"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Xuất hồ sơ</span>
            <ChevronDown className="w-3.5 h-3.5" />
          </button>

        {menuOpen && (
          <div className="absolute right-0 mt-2 w-64 bg-white border border-slate-200 rounded-md shadow-lg py-1.5 z-50">
            <button
              type="button"
              onClick={() => {
                onExportXlsx();
                setMenuOpen(false);
              }}
              className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 flex items-center gap-2.5"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>Xuất bảng tính Excel (.xlsx)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onExportCsv();
                setMenuOpen(false);
              }}
              className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 flex items-center gap-2.5"
            >
              <FileSpreadsheet className="w-4 h-4 text-slate-500 shrink-0" />
              <span>Xuất bảng tính CSV (UTF-8)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onExportPdf();
              }}
              className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 flex items-center gap-2.5"
            >
              <FileText className="w-4 h-4 text-blue-700 shrink-0" />
              <span>Xuất thuyết minh PDF (.pdf)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onExportCad();
              }}
              className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 flex items-center gap-2.5"
            >
              <FileCode2 className="w-4 h-4 text-red-700 shrink-0" />
              <span>Xuất sơ đồ AutoCAD (.dxf → .dwg)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onOpenCadTemplateModal();
              }}
              className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 flex items-center justify-between gap-2"
            >
              <span className="flex items-center gap-2.5">
                <FileUp className="w-4 h-4 text-amber-600 shrink-0" />
                <span>Nạp khung tên CAD (.dwg / .dxf)</span>
              </span>
              {hasCustomCadTemplate && (
                <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" title="Đang dùng khung tên CAD tùy chỉnh" />
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onPreviewPdf();
              }}
              className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 flex items-center gap-2.5"
            >
              <Eye className="w-4 h-4 text-slate-500 shrink-0" />
              <span>Xem trước thuyết minh PDF</span>
            </button>
            <div className="my-1 border-t border-slate-100" />
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onOpenExcelImport();
              }}
              className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 flex items-center gap-2.5"
            >
              <FileUp className="w-4 h-4 text-blue-700 shrink-0" />
              <span>Nhập bảng tải từ Excel (.xlsx)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onDownloadExcelTemplate();
              }}
              className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 flex items-center gap-2.5"
            >
              <Download className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>Tải file Excel mẫu (.xlsx)</span>
            </button>
            <div className="my-1 border-t border-slate-100" />
            <button
              type="button"
              onClick={() => {
                onExportJson();
                setMenuOpen(false);
              }}
              className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 flex items-center gap-2.5"
            >
              <Download className="w-4 h-4 text-slate-500 shrink-0" />
              <span>Lưu file dự án (.json)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                fileInputRef.current?.click();
                setMenuOpen(false);
              }}
              className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 flex items-center gap-2.5"
            >
              <FileUp className="w-4 h-4 text-slate-500 shrink-0" />
              <span>Mở file dự án (.json)</span>
            </button>
          </div>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) {
              onImportJson(file);
              e.target.value = '';
            }
          }}
        />
        </div>
      </div>
    </header>
  );
}
