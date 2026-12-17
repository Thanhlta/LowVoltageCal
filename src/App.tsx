import { Edit3, Eraser, SlidersHorizontal, Wand2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AutoFixModal } from './components/AutoFixModal';
import { CadTemplateModal } from './components/CadTemplateModal';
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
import { ThemeMode, TopBar, WorkspaceTab } from './components/TopBar';
import { TransformerCapacitorView } from './components/TransformerCapacitorView';
import {
  createBlankProject,
  createNewLoadNode,
  createNewPanelNode,
  createNewMsbUnit,
  createNewSubstation,
  DEFAULT_GENERATOR,
  PRESET_PROJECTS,
} from './data/presets';
import { BREAKER_BRAND_LABELS } from './data/standards';
import { DEFAULT_TPL_FIRM_NAME, getDefaultTplLogoDataUrl } from './data/tplLogo';
import { autoFixProject, clearMinCableSections, countMinCableSections, type AutoFixReport } from './engine/autoFix';
import { calculateSystem } from './engine/calculator';
import { CadTitleBlockTemplate } from './types/cadTemplate';
import {
  BreakerBrand,
  DistributionNode,
  Project,
} from './types/electrical';
import { exportSldToDxf } from './utils/cadExport';
import {
  clearSavedCadTemplate,
  loadSavedCadTemplate,
  saveCadTemplate,
} from './utils/cadTitleBlockParser';
import {
  downloadSampleExcelTemplate,
  ExcelParseResult,
  exportProjectToXlsx,
} from './utils/excelImportExport';
import { buildProjectFromExcel, replaceIntoProject } from './utils/excelImportApply';
import { exportProjectJson, exportProjectToCsv } from './utils/exportUtils';
import { loadCodePrefixForParent } from './utils/nodeKind';
import { exportProjectToPdf } from './utils/pdfExport';
import { loadPdfExportOptions } from './utils/pdfExportOptions';
import {
  addChildNodeInSubstations,
  duplicateNodeInSubstations,
  ensureProjectSubstations,
  findNodeInSubstations,
  locateNodeContext,
  moveMsbChildStepInSubstations,
  removeNodeInSubstations,
  reorderMsbChildInSubstations,
  syncLegacyProjectFields,
  updateNodeInSubstations,
  updateSubstationById,
  arrangePriorityBusFeeders,
} from './utils/treeHelpers';

const STORAGE_PROJECTS_KEY = 'hathecalc_projects_v1';
const STORAGE_ACTIVE_KEY = 'hathecalc_active_project_v1';
const STORAGE_LOGO_MIGRATED_KEY = 'tpl_official_logo_v2';
const STORAGE_THEME_KEY = 'hathecalc_theme_v1';

function normalizeProject(p: Project, upgradeDefaultLogo = false): Project {
  const firm = p.designFirm || DEFAULT_TPL_FIRM_NAME;
  const shouldUpgradeLogo =
    upgradeDefaultLogo && firm === DEFAULT_TPL_FIRM_NAME && p.logoDataUrl !== '';
  const base: Project = {
    ...p,
    designFirm: firm,
    logoDataUrl: shouldUpgradeLogo
      ? getDefaultTplLogoDataUrl()
      : p.logoDataUrl !== undefined
        ? p.logoDataUrl
        : getDefaultTplLogoDataUrl(),
    generator: p.generator ?? { ...DEFAULT_GENERATOR, enabled: false },
  };
  return syncLegacyProjectFields(base);
}

function getDefaultSelection(project: Project): SelectionTarget {
  const subs = ensureProjectSubstations(project);
  return { type: 'TRANSFORMER', substationId: subs[0].id };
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
        const normalized = parsed.map((p) => normalizeProject(p, !alreadyMigrated));
        // Đảm bảo mẫu đa trạm mới cũng có sẵn nếu chưa tồn tại trong localStorage cũ
        const existingIds = new Set(normalized.map((p) => p.id));
        const missingPresets = PRESET_PROJECTS.filter(
          (preset) => preset.id === 'preset-multi-substation-tpl' && !existingIds.has(preset.id)
        );
        return [...normalized, ...missingPresets];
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

  const substations = useMemo(
    () => ensureProjectSubstations(activeProject),
    [activeProject]
  );

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('sld');
  const [selection, setSelection] = useState<SelectionTarget>(() =>
    getDefaultSelection(activeProject)
  );
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [excelModalOpen, setExcelModalOpen] = useState(false);
  const [pdfPreviewOpen, setPdfPreviewOpen] = useState(false);
  const [projectInfoOpen, setProjectInfoOpen] = useState(false);
  const [cadTemplateModalOpen, setCadTemplateModalOpen] = useState(false);
  const [cadTemplate, setCadTemplate] = useState<CadTitleBlockTemplate | null>(() =>
    loadSavedCadTemplate()
  );
  const [toast, setToast] = useState<string | null>(null);
  const [autoFix, setAutoFix] = useState<{ report: AutoFixReport; prev: Project } | null>(null);
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_THEME_KEY);
      if (saved === 'dark' || saved === 'light') return saved;
    } catch {
      // Ignore
    }
    return 'light';
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem(STORAGE_THEME_KEY, theme);
    } catch {
      // Ignore
    }
  }, [theme]);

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

  // Tự động khắc phục toàn bộ lỗi / cảnh báo theo phương án kinh tế nhất (engine/autoFix.ts)
  const handleAutoFix = () => {
    const prev = activeProject;
    const report = autoFixProject(prev);
    handleUpdateProject(() => report.project);
    setAutoFix({ report, prev });
  };
  // Xóa tiết diện tối thiểu đã lưu (thường do Tự động khắc phục đặt theo phương pháp tính cũ)
  const minSectionCount = useMemo(() => countMinCableSections(activeProject), [activeProject]);
  const handleClearMinSections = () => {
    if (
      !window.confirm(
        `Xóa "tiết diện tối thiểu" đã lưu ở ${minSectionCount} lộ cáp để phần mềm chọn lại cáp theo phương pháp tính hiện tại?\n(Cáp chọn tay không bị ảnh hưởng.)`
      )
    )
      return;
    const { project, count } = clearMinCableSections(activeProject);
    handleUpdateProject(() => project);
    showToast(`Đã xóa tiết diện tối thiểu ở ${count} lộ cáp — cáp được chọn lại.`);
  };
  const handleUndoAutoFix = () => {
    if (!autoFix) return;
    const prev = autoFix.prev;
    setProjects((list) => list.map((p) => (p.id === prev.id ? prev : p)));
    setAutoFix(null);
    showToast("Đã hoàn tác Tự động khắc phục.");
  };

  const handleUpdateProject = (updater: (prev: Project) => Project) => {
    setProjects((prevList) =>
      prevList.map((p) =>
        p.id === activeProject.id
          ? syncLegacyProjectFields({
              // Tách thanh cái ưu tiên: lộ ưu tiên tự dời về phân đoạn MPĐ
              ...arrangePriorityBusFeeders(updater(syncLegacyProjectFields(p))),
              updatedAt: new Date().toISOString().slice(0, 10),
            })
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
      substations: updateNodeInSubstations(ensureProjectSubstations(p), nodeId, updater),
    }));
  };

  const handleSelectProject = (projectId: string) => {
    setActiveProjectId(projectId);
    const target = projects.find((p) => p.id === projectId) || projects[0];
    setSelection(getDefaultSelection(target));
  };

  const handleCreateProject = () => {
    const fresh = createBlankProject();
    setProjects((prev) => [fresh, ...prev]);
    setActiveProjectId(fresh.id);
    setSelection(getDefaultSelection(fresh));
    showToast('Đã khởi tạo dự án trạm biến áp mới.');
  };

  const handleDeleteProject = (projectId: string) => {
    if (projects.length <= 1) return;
    const remaining = projects.filter((p) => p.id !== projectId);
    setProjects(remaining);
    setActiveProjectId(remaining[0].id);
    setSelection(getDefaultSelection(remaining[0]));
    showToast('Đã xóa dự án.');
  };

  const handleAddSubstation = () => {
    const totalMsbs = substations.reduce((s, sub) => s + sub.msbs.length, 0);
    const newSub = createNewSubstation(substations.length + 1, totalMsbs + 1);
    handleUpdateProject((p) => ({
      ...p,
      substations: [...ensureProjectSubstations(p), newSub],
    }));
    setSelection({ type: 'TRANSFORMER', substationId: newSub.id });
    setInspectorOpen(true);
    showToast(`Đã thêm ${newSub.code} vào công trình.`);
  };

  const handleDeleteSubstation = (substationId: string) => {
    if (substations.length <= 1) return;
    const remaining = substations.filter((s) => s.id !== substationId);
    handleUpdateProject((p) => ({
      ...p,
      substations: ensureProjectSubstations(p).filter((s) => s.id !== substationId),
    }));
    setSelection({ type: 'TRANSFORMER', substationId: remaining[0].id });
    showToast('Đã xóa Trạm biến áp.');
  };

  const handleAddMsb = (substationId: string) => {
    const targetSub = substations.find((s) => s.id === substationId) || substations[0];
    const totalMsbs = substations.reduce((s, sub) => s + sub.msbs.length, 0);
    const newMsb = createNewMsbUnit(targetSub.code, totalMsbs + 1);
    handleUpdateProject((p) => ({
      ...p,
      substations: updateSubstationById(
        ensureProjectSubstations(p),
        targetSub.id,
        (sub) => ({
          ...sub,
          msbs: [...sub.msbs, newMsb],
        })
      ),
    }));
    setSelection({ type: 'NODE', nodeId: newMsb.rootMsb.id });
    setInspectorOpen(true);
    showToast(`Đã thêm tủ tổng ${newMsb.rootMsb.code} vào ${targetSub.code}.`);
  };

  const handleDeleteMsb = (substationId: string, msbId: string) => {
    const sub = substations.find((s) => s.id === substationId);
    if (!sub || sub.msbs.length <= 1) return;
    const remaining = sub.msbs.filter((m) => m.id !== msbId);
    handleUpdateProject((p) => ({
      ...p,
      substations: updateSubstationById(
        ensureProjectSubstations(p),
        substationId,
        (s) => ({
          ...s,
          msbs: s.msbs.filter((m) => m.id !== msbId),
        })
      ),
    }));
    setSelection({ type: 'NODE', nodeId: remaining[0].rootMsb.id });
    showToast('Đã xóa tủ phân phối tổng MSB.');
  };

  const resolveTargetMsb = (preferredMsbId?: string) => {
    if (preferredMsbId) {
      for (const s of substations) {
        const found = s.msbs.find((m) => m.id === preferredMsbId);
        if (found) return { substation: s, msb: found };
      }
    }
    if (selection.type === 'NODE') {
      const ctx = locateNodeContext(substations, selection.nodeId);
      if (ctx) return { substation: ctx.substation, msb: ctx.msb };
    } else if (selection.type === 'CAPACITOR' || selection.type === 'GENERATOR') {
      const s = substations.find((sub) => sub.id === selection.substationId);
      const m = s?.msbs.find((msb) => msb.id === selection.msbId);
      if (s && m) return { substation: s, msb: m };
    } else if (selection.type === 'TRANSFORMER') {
      const s = substations.find((sub) => sub.id === selection.substationId);
      if (s) return { substation: s, msb: s.msbs[0] };
    }
    return { substation: substations[0], msb: substations[0].msbs[0] };
  };

  /**
   * Thêm tủ MDB / DB. parentId bỏ trống → thêm vào MSB đang chọn.
   * Số thứ tự = số tủ cùng loại trong MSB + 1 để tránh trùng mã.
   */
  const handleAddPanel = (kind: 'MDB' | 'DB', parentId?: string, msbId?: string) => {
    const { msb } = resolveTargetMsb(msbId);
    const targetParentId = parentId || msb.rootMsb.id;
    const countKind = (n: DistributionNode): number =>
      (n.kind === kind ? 1 : 0) + n.children.reduce((s, c) => s + countKind(c), 0);
    const newPanel = createNewPanelNode(kind, countKind(msb.rootMsb) + 1);
    handleUpdateProject((p) => ({
      ...p,
      substations: addChildNodeInSubstations(
        ensureProjectSubstations(p),
        targetParentId,
        newPanel
      ),
    }));
    setSelection({ type: 'NODE', nodeId: newPanel.id });
    setInspectorOpen(true);
  };

  const handleAddLoad = (parentId: string) => {
    const parent = findNodeInSubstations(substations, parentId);
    const prefix = loadCodePrefixForParent(parent ?? undefined);
    const nextIdx = (parent?.children.length || 0) + 1;
    const newLoad = createNewLoadNode(prefix, nextIdx);
    handleUpdateProject((p) => ({
      ...p,
      substations: addChildNodeInSubstations(
        ensureProjectSubstations(p),
        parentId,
        newLoad
      ),
    }));
    setSelection({ type: 'NODE', nodeId: newLoad.id });
    setInspectorOpen(true);
  };

  const handleDuplicateNode = (nodeId: string) => {
    handleUpdateProject((p) => ({
      ...p,
      substations: duplicateNodeInSubstations(ensureProjectSubstations(p), nodeId),
    }));
    showToast('Đã nhân bản mạch điện.');
  };

  const handleDeleteNode = (nodeId: string) => {
    const ctx = locateNodeContext(substations, nodeId);
    handleUpdateProject((p) => ({
      ...p,
      substations: removeNodeInSubstations(ensureProjectSubstations(p), nodeId),
    }));
    if (selection.type === 'NODE' && selection.nodeId === nodeId) {
      setSelection({
        type: 'NODE',
        nodeId: ctx?.msb.rootMsb.id || substations[0].msbs[0].rootMsb.id,
      });
    }
  };

  const handleReorderMsbChild = (
    msbId: string,
    sourceNodeId: string,
    targetNodeId: string,
    placeAfter = false
  ) => {
    handleUpdateProject((p) => ({
      ...p,
      substations: reorderMsbChildInSubstations(
        ensureProjectSubstations(p),
        msbId,
        sourceNodeId,
        targetNodeId,
        placeAfter
      ),
    }));
  };

  const handleMoveMsbChildStep = (
    msbId: string,
    nodeId: string,
    delta: -1 | 1
  ) => {
    handleUpdateProject((p) => ({
      ...p,
      substations: moveMsbChildStepInSubstations(
        ensureProjectSubstations(p),
        msbId,
        nodeId,
        delta
      ),
    }));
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
      setSelection(getDefaultSelection(uniqueProject));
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
      const { msb } = resolveTargetMsb();
      // Tính trước trên dự án hiện tại để báo kết quả (updater của setState chạy trễ)
      const preview = replaceIntoProject(syncLegacyProjectFields(activeProject), result, msb.id);
      handleUpdateProject((p) => replaceIntoProject(p, result, msb.id).project);
      setSelection({ type: 'NODE', nodeId: msb.rootMsb.id });
      setExcelModalOpen(false);
      const added =
        preview.added.length > 0 ? ` · thêm trạm biến áp mới cho ${preview.added.join(', ')}` : '';
      showToast(
        `Đã nhập ${result.dbCount} tủ DB và ${result.loadCount} phụ tải vào ${
          preview.replaced.length > 0 ? preview.replaced.join(', ') : msb.rootMsb.code
        }${added}.`
      );
      return;
    }

    const created = buildProjectFromExcel(
      result,
      newProjectName?.trim() || 'Dự án nhập từ Excel'
    );
    const createdSubs = ensureProjectSubstations(created);

    setProjects((prev) => [created, ...prev]);
    setActiveProjectId(created.id);
    setSelection(getDefaultSelection(created));
    setExcelModalOpen(false);
    showToast(
      `Đã tạo dự án mới: ${createdSubs
        .map((s) => `${s.code} ${s.transformer.kva}kVA → ${s.msbs.map((m) => m.rootMsb.code).join(', ')}`)
        .join(' · ')} với ${result.loadCount} lộ tải từ Excel.`
    );
  };

  const firstGenMsb =
    calc.substations.flatMap((s) => s.msbs).find((m) => m.generator.enabled) ||
    calc.substations[0].msbs[0];

  const maxIk3SecondaryKa = Math.max(
    ...calc.substations.map((s) => s.transformer.ik3SecondaryKa)
  );

  return (
    <div className="h-screen w-screen flex flex-col bg-slate-50 text-slate-900 overflow-hidden">
      {/* Top Bar (3-zone contract) */}
      <TopBar
        activeTab={activeTab}
        theme={theme}
        onToggleTheme={() =>
          setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))
        }
        onSelectTab={setActiveTab}
        onExportXlsx={async () => {
          await exportProjectToXlsx(activeProject, calc);
          showToast('Đã xuất bảng tính Excel (.xlsx) chuẩn định dạng.');
        }}
        onExportCsv={() => {
          exportProjectToCsv(activeProject, calc);
          showToast('Đã xuất bảng tính CSV UTF-8.');
        }}
        onExportCad={() => {
          exportSldToDxf(activeProject, calc, 'ALL', cadTemplate);
          showToast(
            cadTemplate?.enabled
              ? `Đã xuất file AutoCAD (.dxf) kèm khung tên "${cadTemplate.fileName}" cho từng tờ SLD-01, SLD-02...`
              : 'Đã xuất file AutoCAD (.dxf) phân trang từng bản vẽ SLD-01, SLD-02... — mở bằng AutoCAD để chỉnh sửa hoặc lưu .dwg.'
          );
        }}
        onOpenCadTemplateModal={() => setCadTemplateModalOpen(true)}
        hasCustomCadTemplate={Boolean(cadTemplate?.enabled)}
        onOpenExcelImport={() => setExcelModalOpen(true)}
        onDownloadExcelTemplate={async () => {
          await downloadSampleExcelTemplate();
          showToast('Đã tải file Excel mẫu (.xlsx).');
        }}
        onExportPdf={async () => {
          showToast('Đang tạo file PDF thuyết minh...');
          try {
            await exportProjectToPdf(activeProject, calc, getExportSldSvg(), loadPdfExportOptions());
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

      {/* Contextual Summary Ribbon */}
      <div className="no-print px-6 py-2 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-4 text-xs shrink-0">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-600">
          <button
            type="button"
            onClick={() => setProjectInfoOpen(true)}
            title="Chỉnh sửa thông tin dự án & kỹ sư thiết kế"
            className="inline-flex items-center gap-1.5 font-semibold text-slate-900 hover:text-red-700 truncate max-w-[240px] transition-colors"
          >
            <span className="truncate">{activeProject.name}</span>
            <Edit3 className="w-3 h-3 text-slate-400 shrink-0" />
          </button>
          <span aria-hidden="true" className="text-slate-300">
            ·
          </span>
          {calc.totals.substationCount > 1 ? (
            <span className="font-mono tabular-nums">
              <strong className="text-red-700">{calc.totals.substationCount} Trạm BA</strong>{' '}
              ({calc.totals.totalTransformerKva} kVA · {calc.totals.msbCount} MSB)
            </span>
          ) : (
            <span className="font-mono tabular-nums">
              MBA <strong className="text-slate-900">{activeProject.transformer.kva} kVA</strong> (
              {calc.transformer.loadingPercentAfter}% tải
              {calc.totals.msbCount > 1 ? ` · ${calc.totals.msbCount} MSB` : ''})
            </span>
          )}
          {calc.totals.totalGenCount > 0 && (
            <>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <button
                type="button"
                onClick={() =>
                  handleSelectTarget({
                    type: 'GENERATOR',
                    substationId: firstGenMsb.substationId,
                    msbId: firstGenMsb.msbId,
                  })
                }
                className="font-mono tabular-nums hover:text-red-700 transition-colors"
                title="Xem cấu hình Máy phát điện dự phòng & ATS"
              >
                MPĐ{' '}
                <strong className="text-slate-900">
                  {calc.totals.totalGenCount} tổ ({calc.totals.totalGenKva} kVA)
                </strong>
              </button>
            </>
          )}
          <span aria-hidden="true" className="text-slate-300">
            ·
          </span>
          <span className="font-mono tabular-nums">
            Tổng Ptt <strong className="text-slate-900">{calc.totals.totalLoadBeforeKw} kW</strong>
          </span>
          {calc.totals.substationCount === 1 && (
            <>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span className="font-mono tabular-nums">
                cos φ{' '}
                <strong className="text-slate-900">
                  {calc.transformer.cosPhiBefore} → {calc.transformer.cosPhiAfter}
                </strong>
              </span>
            </>
          )}
          <span aria-hidden="true" className="text-slate-300">
            ·
          </span>
          <span className="font-mono tabular-nums">
            Ik3 max{' '}
            <strong className="text-slate-900">
              {maxIk3SecondaryKa} kA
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
            {calc.totalFailCount + calc.totalWarningCount > 0 && (
              <button
                type="button"
                onClick={handleAutoFix}
                title="Sửa toàn bộ lỗi / cảnh báo theo phương án tối ưu kinh tế (có thể hoàn tác)"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded transition-colors"
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span>Tự động khắc phục</span>
              </button>
            )}
            {minSectionCount > 0 && (
              <button
                type="button"
                onClick={handleClearMinSections}
                title="Xóa tiết diện cáp tối thiểu đã lưu (do Tự động khắc phục đặt trước đây) để chọn lại cáp theo phương pháp tính hiện tại"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded transition-colors"
              >
                <Eraser className="w-3.5 h-3.5" />
                <span>Xóa tiết diện tối thiểu ({minSectionCount})</span>
              </button>
            )}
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
          onAddSubstation={handleAddSubstation}
          onDeleteSubstation={handleDeleteSubstation}
          onAddMsb={handleAddMsb}
          onDeleteMsb={handleDeleteMsb}
          onAddPanel={handleAddPanel}
          onAddLoad={handleAddLoad}
          onDuplicateNode={handleDuplicateNode}
          onDeleteNode={handleDeleteNode}
          onReorderMsbChild={handleReorderMsbChild}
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
              onUpdateProject={handleUpdateProject}
              onExportCad={(filterSubId) => {
                exportSldToDxf(activeProject, calc, filterSubId, cadTemplate);
                showToast(
                  cadTemplate?.enabled
                    ? `Đã xuất file AutoCAD (.dxf) kèm khung tên "${cadTemplate.fileName}" cho từng tờ SLD-01, SLD-02...`
                    : 'Đã xuất file AutoCAD (.dxf) phân trang từng bản vẽ SLD-01, SLD-02... — mở bằng AutoCAD để chỉnh sửa hoặc lưu .dwg.'
                );
              }}
              onOpenCadTemplateModal={() => setCadTemplateModalOpen(true)}
              hasCustomCadTemplate={Boolean(cadTemplate?.enabled)}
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
            onSelectTarget={handleSelectTarget}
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

      {autoFix && (
        <AutoFixModal
          report={autoFix.report}
          onClose={() => setAutoFix(null)}
          onUndo={handleUndoAutoFix}
          onSelectNode={(nodeId) => {
            setSelection({ type: "NODE", nodeId });
            setInspectorOpen(true);
            setAutoFix(null);
          }}
        />
      )}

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
        onReorderMsbChild={handleReorderMsbChild}
        onMoveMsbChildStep={handleMoveMsbChildStep}
        onClose={() => setPdfPreviewOpen(false)}
        onDownloaded={() => showToast('Đã tải xuống file thuyết minh PDF (.pdf).')}
      />

      {/* Custom CAD Title Block (.dwg / .dxf) Modal */}
      <CadTemplateModal
        open={cadTemplateModalOpen}
        template={cadTemplate}
        onClose={() => setCadTemplateModalOpen(false)}
        onSaveTemplate={(tpl) => {
          setCadTemplate(tpl);
          if (!tpl) {
            clearSavedCadTemplate();
            showToast('Đã xóa mẫu khung tên CAD tùy chỉnh.');
          } else {
            const ok = saveCadTemplate(tpl);
            showToast(
              ok
                ? `Đã nạp khung tên "${tpl.fileName}" (${tpl.stats.entityCount} đối tượng).`
                : `Đã nạp khung tên "${tpl.fileName}" (file lớn, chỉ áp dụng trong phiên hiện tại).`
            );
          }
        }}
        onExportCad={() => {
          exportSldToDxf(activeProject, calc, 'ALL', cadTemplate);
          showToast(
            cadTemplate?.enabled
              ? `Đã xuất file AutoCAD (.dxf) kèm khung tên "${cadTemplate.fileName}" cho từng tờ SLD-01, SLD-02...`
              : 'Đã xuất file AutoCAD (.dxf) phân trang từng bản vẽ SLD-01, SLD-02...'
          );
        }}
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
          selection={getDefaultSelection(activeProject)}
          onSelectTarget={() => {}}
          printMode
        />
      </div>

      {/* Print-Only Technical Report */}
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
