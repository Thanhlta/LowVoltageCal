import { Edit3, SlidersHorizontal } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { DistributionTree, SelectionTarget } from './components/DistributionTree';
import { ExcelImportModal } from './components/ExcelImportModal';
import { LoadScheduleTable } from './components/LoadScheduleTable';
import { NodeInspector } from './components/NodeInspector';
import { PdfPreviewModal } from './components/PdfPreviewModal';
import { PrintReport } from './components/PrintReport';
import { ProjectInfoModal } from './components/ProjectInfoModal';
import { ShortCircuitTable } from './components/ShortCircuitTable';
import { SldCanvas } from './components/SldCanvas';
import { StatusText } from './components/StatusText';
import { TopBar, WorkspaceTab } from './components/TopBar';
import { TransformerCapacitorView } from './components/TransformerCapacitorView';
import {
  createBlankProject,
  createNewDbNode,
  createNewLoadNode,
  DEFAULT_GENERATOR,
  PRESET_PROJECTS,
} from './data/presets';
import {
  BREAKER_BRAND_LABELS,
  TRANSFORMER_CATALOG,
} from './data/standards';
import { DEFAULT_TPL_FIRM_NAME, getDefaultTplLogoDataUrl } from './data/tplLogo';
import { calculateSystem } from './engine/calculator';
import { BreakerBrand, DistributionNode, Project } from './types/electrical';
import {
  downloadSampleExcelTemplate,
  ExcelParseResult,
  exportProjectToXlsx,
} from './utils/excelImportExport';
import { exportProjectJson, exportProjectToCsv } from './utils/exportUtils';
import { exportProjectToPdf } from './utils/pdfExport';
import {
  addChildNode,
  duplicateNodeById,
  findNodeById,
  removeNodeById,
  updateNodeById,
} from './utils/treeHelpers';

const STORAGE_PROJECTS_KEY = 'hathecalc_projects_v1';
const STORAGE_ACTIVE_KEY = 'hathecalc_active_project_v1';
const STORAGE_LOGO_MIGRATED_KEY = 'tpl_official_logo_v2';

function normalizeProject(p: Project, upgradeDefaultLogo = false): Project {
  const firm = p.designFirm || DEFAULT_TPL_FIRM_NAME;
  const shouldUpgradeLogo =
    upgradeDefaultLogo && firm === DEFAULT_TPL_FIRM_NAME && p.logoDataUrl !== '';
  return {
    ...p,
    designFirm: firm,
    logoDataUrl: shouldUpgradeLogo
      ? getDefaultTplLogoDataUrl()
      : p.logoDataUrl !== undefined
        ? p.logoDataUrl
        : getDefaultTplLogoDataUrl(),
    generator: p.generator ?? { ...DEFAULT_GENERATOR, enabled: false },
  };
}

function loadInitialProjects(): Project[] {
  try {
    const raw = localStorage.getItem(STORAGE_PROJECTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Project[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        const alreadyMigrated =
          localStorage.getItem(STORAGE_LOGO_MIGRATED_KEY) === '1';
        if (!alreadyMigrated) {
          localStorage.setItem(STORAGE_LOGO_MIGRATED_KEY, '1');
        }
        return parsed.map((p) => normalizeProject(p, !alreadyMigrated));
      }
    }
  } catch {
    // Fallback to presets
  }
  return PRESET_PROJECTS;
}

export default function App() {
  const [projects, setProjects] = useState<Project[]>(loadInitialProjects);
  const [activeProjectId, setActiveProjectId] = useState<string>(() => {
    try {
      const savedId = localStorage.getItem(STORAGE_ACTIVE_KEY);
      if (savedId) return savedId;
    } catch {
      // Ignore
    }
    return PRESET_PROJECTS[0].id;
  });

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) || projects[0],
    [projects, activeProjectId]
  );

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('sld');
  const [selection, setSelection] = useState<SelectionTarget>({
    type: 'TRANSFORMER',
  });
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [excelModalOpen, setExcelModalOpen] = useState(false);
  const [pdfPreviewOpen, setPdfPreviewOpen] = useState(false);
  const [projectInfoOpen, setProjectInfoOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const getExportSldSvg = useCallback((): SVGSVGElement | null => {
    const el = document.getElementById('hathecalc-sld-export-svg');
    return el instanceof SVGSVGElement ? el : null;
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PROJECTS_KEY, JSON.stringify(projects));
      localStorage.setItem(STORAGE_ACTIVE_KEY, activeProject.id);
    } catch {
      // Ignore storage quota errors
    }
  }, [projects, activeProject.id]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3200);
  };

  const calc = useMemo(() => calculateSystem(activeProject), [activeProject]);

  const handleUpdateProject = (updater: (prev: Project) => Project) => {
    setProjects((prevList) =>
      prevList.map((p) =>
        p.id === activeProject.id
          ? {
              ...updater(p),
              updatedAt: new Date().toISOString().slice(0, 10),
            }
          : p
      )
    );
  };

  const handleUpdateNode = (
    nodeId: string,
    updater: (node: DistributionNode) => DistributionNode
  ) => {
    handleUpdateProject((p) => ({
      ...p,
      rootMsb: updateNodeById(p.rootMsb, nodeId, updater),
    }));
  };

  const handleSelectProject = (projectId: string) => {
    setActiveProjectId(projectId);
    setSelection({ type: 'TRANSFORMER' });
  };

  const handleCreateProject = () => {
    const fresh = createBlankProject();
    setProjects((prev) => [fresh, ...prev]);
    setActiveProjectId(fresh.id);
    setSelection({ type: 'TRANSFORMER' });
    showToast('Đã khởi tạo dự án trạm biến áp mới.');
  };

  const handleDeleteProject = (projectId: string) => {
    if (projects.length <= 1) return;
    const remaining = projects.filter((p) => p.id !== projectId);
    setProjects(remaining);
    setActiveProjectId(remaining[0].id);
    setSelection({ type: 'TRANSFORMER' });
    showToast('Đã xóa dự án.');
  };

  const handleAddDb = () => {
    const nextIndex = activeProject.rootMsb.children.length + 1;
    const newDb = createNewDbNode(nextIndex);
    handleUpdateProject((p) => ({
      ...p,
      rootMsb: addChildNode(p.rootMsb, p.rootMsb.id, newDb),
    }));
    setSelection({ type: 'NODE', nodeId: newDb.id });
    setInspectorOpen(true);
  };

  const handleAddLoad = (parentId: string) => {
    const parent = findNodeById(activeProject.rootMsb, parentId);
    const prefix = parent?.kind === 'MSB' ? 'F0' : parent?.code.replace('DB-', 'F') || 'F';
    const nextIdx = (parent?.children.length || 0) + 1;
    const newLoad = createNewLoadNode(prefix, nextIdx);
    handleUpdateProject((p) => ({
      ...p,
      rootMsb: addChildNode(p.rootMsb, parentId, newLoad),
    }));
    setSelection({ type: 'NODE', nodeId: newLoad.id });
    setInspectorOpen(true);
  };

  const handleDuplicateNode = (nodeId: string) => {
    handleUpdateProject((p) => ({
      ...p,
      rootMsb: duplicateNodeById(p.rootMsb, nodeId),
    }));
    showToast('Đã nhân bản mạch điện.');
  };

  const handleDeleteNode = (nodeId: string) => {
    handleUpdateProject((p) => ({
      ...p,
      rootMsb: removeNodeById(p.rootMsb, nodeId),
    }));
    if (selection.type === 'NODE' && selection.nodeId === nodeId) {
      setSelection({ type: 'NODE', nodeId: activeProject.rootMsb.id });
    }
  };

  const handleSelectTarget = (target: SelectionTarget) => {
    setSelection(target);
    setInspectorOpen(true);
  };

  const handleImportJson = async (file: File) => {
    try {
      const text = await file.text();
      const imported = JSON.parse(text) as Project;
      if (!imported.transformer || !imported.rootMsb) {
        showToast('File JSON không đúng định dạng dự án LowVoltageCal.');
        return;
      }
      const uniqueProject: Project = normalizeProject({
        ...imported,
        id: `imported-${Date.now().toString(36)}`,
      });
      setProjects((prev) => [uniqueProject, ...prev]);
      setActiveProjectId(uniqueProject.id);
      setSelection({ type: 'TRANSFORMER' });
      showToast(`Đã nạp dự án "${uniqueProject.name}".`);
    } catch {
      showToast('Không thể đọc file JSON. Vui lòng kiểm tra lại.');
    }
  };

  const handleConfirmExcelImport = (
    result: ExcelParseResult,
    mode: 'REPLACE_CURRENT' | 'NEW_PROJECT',
    newProjectName?: string
  ) => {
    if (mode === 'REPLACE_CURRENT') {
      handleUpdateProject((p) => ({
        ...p,
        rootMsb: {
          ...p.rootMsb,
          children: result.childrenTree,
        },
      }));
      setSelection({ type: 'NODE', nodeId: activeProject.rootMsb.id });
      setExcelModalOpen(false);
      showToast(
        `Đã nhập ${result.dbCount} tủ DB và ${result.loadCount} phụ tải từ Excel và tính toán lại.`
      );
      return;
    }

    // Tạo dự án mới & tự gợi ý công suất MBA tối ưu (~70% tải)
    const blank = createBlankProject();
    const estS = result.totalInstalledKw * 0.95; // ước lượng kVA sau hệ số đồng thời & cos phi
    const targetKva = estS / 0.7;
    const oilList = TRANSFORMER_CATALOG.OIL;
    const pickedSpec =
      oilList.find((s) => s.kva >= targetKva) || oilList[oilList.length - 1];

    const created: Project = {
      ...blank,
      name: newProjectName?.trim() || 'Dự án nhập từ Excel',
      transformer: {
        ...blank.transformer,
        kva: pickedSpec.kva,
        ukPercent: pickedSpec.ukPercent,
        p0Watts: pickedSpec.p0Watts,
        pkWatts: pickedSpec.pkWatts,
        name: `MBA Dầu T1 — ${pickedSpec.kva}kVA 22/0.4kV`,
      },
      rootMsb: {
        ...blank.rootMsb,
        children: result.childrenTree,
      },
    };

    setProjects((prev) => [created, ...prev]);
    setActiveProjectId(created.id);
    setSelection({ type: 'TRANSFORMER' });
    setExcelModalOpen(false);
    showToast(
      `Đã tạo dự án mới (${pickedSpec.kva}kVA) với ${result.loadCount} lộ tải từ Excel.`
    );
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-slate-50 text-slate-900 overflow-hidden">
      {/* Top Bar (3-zone contract) */}
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onExportXlsx={async () => {
          await exportProjectToXlsx(activeProject, calc);
          showToast('Đã xuất bảng tính Excel (.xlsx) chuẩn định dạng.');
        }}
        onExportCsv={() => {
          exportProjectToCsv(activeProject, calc);
          showToast('Đã xuất bảng tính CSV UTF-8.');
        }}
        onOpenExcelImport={() => setExcelModalOpen(true)}
        onDownloadExcelTemplate={async () => {
          await downloadSampleExcelTemplate();
          showToast('Đã tải file Excel mẫu (.xlsx).');
        }}
        onExportPdf={async () => {
          showToast('Đang tạo file PDF thuyết minh...');
          try {
            await exportProjectToPdf(activeProject, calc, getExportSldSvg());
            showToast('Đã tải xuống file thuyết minh PDF (.pdf).');
          } catch {
            showToast('Có lỗi khi tạo file PDF. Vui lòng thử lại.');
          }
        }}
        onPreviewPdf={() => setPdfPreviewOpen(true)}
        onExportJson={() => {
          exportProjectJson(activeProject);
          showToast('Đã lưu file dự án JSON.');
        }}
        onImportJson={handleImportJson}
      />

      {/* Contextual Summary Ribbon (unboxed engineering metadata) */}
      <div className="no-print px-6 py-2 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-4 text-xs shrink-0">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-600">
          <button
            type="button"
            onClick={() => setProjectInfoOpen(true)}
            title="Chỉnh sửa thông tin dự án & kỹ sư thiết kế"
            className="inline-flex items-center gap-1.5 font-semibold text-slate-900 hover:text-red-700 truncate max-w-[260px] transition-colors"
          >
            <span className="truncate">{activeProject.name}</span>
            <Edit3 className="w-3 h-3 text-slate-400 shrink-0" />
          </button>
          <span aria-hidden="true" className="text-slate-300">
            ·
          </span>
          <span className="font-mono tabular-nums">
            MBA <strong className="text-slate-900">{activeProject.transformer.kva} kVA</strong> (
            {calc.transformer.loadingPercentAfter}% tải)
          </span>
          {calc.generator.enabled && (
            <>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <button
                type="button"
                onClick={() => handleSelectTarget({ type: 'GENERATOR' })}
                className="font-mono tabular-nums hover:text-red-700 transition-colors"
                title="Xem cấu hình Máy phát điện dự phòng & ATS"
              >
                MPĐ{' '}
                <strong className="text-slate-900">
                  {calc.generator.unitCount}×{calc.generator.unitKva} kVA
                </strong>
                {calc.generator.requiresSyncPanel
                  ? ` (Hòa ${calc.generator.syncPanelCode})`
                  : ''}
              </button>
            </>
          )}
          <span aria-hidden="true" className="text-slate-300">
            ·
          </span>
          <span className="font-mono tabular-nums">
            Ptt <strong className="text-slate-900">{calc.transformer.loadAfterKw} kW</strong>
          </span>
          <span aria-hidden="true" className="text-slate-300">
            ·
          </span>
          <span className="font-mono tabular-nums">
            cos φ{' '}
            <strong className="text-slate-900">
              {calc.transformer.cosPhiBefore} → {calc.transformer.cosPhiAfter}
            </strong>
          </span>
          <span aria-hidden="true" className="text-slate-300">
            ·
          </span>
          <span className="font-mono tabular-nums">
            Ik3(0.4kV){' '}
            <strong className="text-slate-900">
              {calc.transformer.ik3SecondaryKa} kA
            </strong>
          </span>
        </div>

        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1.5">
            <label
              htmlFor="global-breaker-brand"
              className="text-slate-500 whitespace-nowrap"
            >
              Hãng CB:
            </label>
            <select
              id="global-breaker-brand"
              value={activeProject.settings.breakerBrand || 'SCHNEIDER'}
              onChange={(e) =>
                handleUpdateProject((p) => ({
                  ...p,
                  settings: {
                    ...p.settings,
                    breakerBrand: e.target.value as BreakerBrand,
                  },
                }))
              }
              className="px-2 py-1 text-xs font-semibold text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
            >
              {Object.entries(BREAKER_BRAND_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <span aria-hidden="true" className="text-slate-300">
            ·
          </span>

          <div className="flex items-center gap-2">
            <StatusText status={calc.overallStatus} />
            <span className="text-slate-400 font-mono tabular-nums">
              ({calc.totalPassCount} đạt · {calc.totalWarningCount} lưu ý ·{' '}
              {calc.totalFailCount} lỗi)
            </span>
          </div>

          {!inspectorOpen && (
            <button
              type="button"
              onClick={() => setInspectorOpen(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded transition-colors"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Mở thông số</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Split Console Workspace */}
      <div className="no-print flex-1 flex min-h-0 overflow-hidden">
        {/* Left Distribution Tree */}
        <DistributionTree
          projects={projects}
          activeProject={activeProject}
          calc={calc}
          selection={selection}
          onSelectProject={handleSelectProject}
          onCreateProject={handleCreateProject}
          onDeleteProject={handleDeleteProject}
          onSelectTarget={handleSelectTarget}
          onAddDb={handleAddDb}
          onAddLoad={handleAddLoad}
          onDuplicateNode={handleDuplicateNode}
          onDeleteNode={handleDeleteNode}
          onOpenExcelImport={() => setExcelModalOpen(true)}
          onOpenProjectInfo={() => setProjectInfoOpen(true)}
        />

        {/* Center Main Viewport */}
        <main className="flex-1 min-w-0 h-full overflow-hidden">
          {activeTab === 'sld' && (
            <SldCanvas
              project={activeProject}
              calc={calc}
              selection={selection}
              onSelectTarget={handleSelectTarget}
            />
          )}
          {activeTab === 'loads' && (
            <LoadScheduleTable
              project={activeProject}
              calc={calc}
              selection={selection}
              onSelectTarget={handleSelectTarget}
              onOpenExcelImport={() => setExcelModalOpen(true)}
            />
          )}
          {activeTab === 'shortcircuit' && (
            <ShortCircuitTable
              project={activeProject}
              calc={calc}
              selection={selection}
              onSelectTarget={handleSelectTarget}
            />
          )}
          {activeTab === 'transformer' && (
            <TransformerCapacitorView
              project={activeProject}
              calc={calc}
              onUpdateProject={handleUpdateProject}
            />
          )}
        </main>

        {/* Right Contextual Inspector */}
        {inspectorOpen && (
          <NodeInspector
            project={activeProject}
            calc={calc}
            selection={selection}
            onUpdateProject={handleUpdateProject}
            onUpdateNode={handleUpdateNode}
            onClose={() => setInspectorOpen(false)}
          />
        )}
      </div>

      {/* Excel Import Modal */}
      <ExcelImportModal
        open={excelModalOpen}
        activeProjectName={activeProject.name}
        onClose={() => setExcelModalOpen(false)}
        onConfirmImport={handleConfirmExcelImport}
      />

      {/* Project Info Modal */}
      <ProjectInfoModal
        open={projectInfoOpen}
        project={activeProject}
        onClose={() => setProjectInfoOpen(false)}
        onSave={(updated) => {
          handleUpdateProject((p) => ({ ...p, ...updated }));
          showToast('Đã cập nhật thông tin dự án.');
        }}
      />

      {/* PDF Preview & Download Modal */}
      <PdfPreviewModal
        open={pdfPreviewOpen}
        project={activeProject}
        calc={calc}
        getSldSvgElement={getExportSldSvg}
        onClose={() => setPdfPreviewOpen(false)}
        onDownloaded={() => showToast('Đã tải xuống file thuyết minh PDF (.pdf).')}
      />

      {/* Off-screen clean SLD SVG for reliable PDF rasterization across all tabs */}
      <div
        className="fixed -left-[9999px] top-0 w-[1280px] pointer-events-none opacity-0"
        aria-hidden="true"
      >
        <SldCanvas
          svgId="hathecalc-sld-export-svg"
          project={activeProject}
          calc={calc}
          selection={{ type: 'TRANSFORMER' }}
          onSelectTarget={() => {}}
          printMode
        />
      </div>

      {/* Print-Only Technical Report (fallback for browser print) */}
      <PrintReport project={activeProject} calc={calc} />

      {/* Quiet Toast Feedback */}
      {toast && (
        <div
          role="status"
          className="no-print fixed bottom-4 right-4 px-4 py-2.5 bg-slate-900 text-white text-xs font-medium rounded shadow-lg z-50"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
