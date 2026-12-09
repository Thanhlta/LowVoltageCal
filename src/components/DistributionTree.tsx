import {
  ChevronDown,
  ChevronRight,
  Copy,
  Edit3,
  FileSpreadsheet,
  FolderPlus,
  Gauge,
  GripVertical,
  Plus,
  Power,
  Trash2,
  Zap,
} from 'lucide-react';
import { useState } from 'react';
import {
  DistributionNode,
  Project,
  SystemCalculationResult,
} from '../types/electrical';
import { ALLOWED_CHILD_KINDS, isPanelKind } from '../utils/nodeKind';
import { ensureProjectSubstations } from '../utils/treeHelpers';
import { StatusText } from './StatusText';

export type SelectionTarget =
  | { type: 'TRANSFORMER'; substationId: string }
  | { type: 'GENERATOR'; substationId: string; msbId: string }
  | { type: 'CAPACITOR'; substationId: string; msbId: string }
  | { type: 'NODE'; nodeId: string };

interface DistributionTreeProps {
  projects: Project[];
  activeProject: Project;
  calc: SystemCalculationResult;
  selection: SelectionTarget;
  onSelectProject: (projectId: string) => void;
  onCreateProject: () => void;
  onDeleteProject: (projectId: string) => void;
  onSelectTarget: (target: SelectionTarget) => void;
  onAddSubstation: () => void;
  onDeleteSubstation: (substationId: string) => void;
  onAddMsb: (substationId: string) => void;
  onDeleteMsb: (substationId: string, msbId: string) => void;
  onAddPanel: (kind: 'MDB' | 'DB', parentId?: string, msbId?: string) => void;
  onAddLoad: (parentId: string) => void;
  onDuplicateNode: (nodeId: string) => void;
  onDeleteNode: (nodeId: string) => void;
  onReorderMsbChild?: (
    msbId: string,
    sourceNodeId: string,
    targetNodeId: string,
    placeAfter?: boolean
  ) => void;
  onOpenExcelImport: () => void;
  onOpenProjectInfo: () => void;
}

export function DistributionTree({
  projects,
  activeProject,
  calc,
  selection,
  onSelectProject,
  onCreateProject,
  onDeleteProject,
  onSelectTarget,
  onAddSubstation,
  onDeleteSubstation,
  onAddMsb,
  onDeleteMsb,
  onAddPanel,
  onAddLoad,
  onDuplicateNode,
  onDeleteNode,
  onReorderMsbChild,
  onOpenExcelImport,
  onOpenProjectInfo,
}: DistributionTreeProps) {
  const [collapsedIds, setCollapsedIds] = useState<Record<string, boolean>>({});
  const [dragInfo, setDragInfo] = useState<{
    msbId: string;
    nodeId: string;
  } | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    msbId: string;
    nodeId: string;
    placeAfter: boolean;
  } | null>(null);
  const substations = ensureProjectSubstations(activeProject);

  const toggleCollapse = (id: string) => {
    setCollapsedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const renderNode = (
    node: DistributionNode,
    depth: number,
    subId: string,
    msbId: string,
    canDeleteMsb: boolean,
    genEnabledInMsb: boolean,
    extraMsbHeaderSlot?: React.ReactNode
  ) => {
    const res = calc.nodesById[node.id];
    const isSelected =
      selection.type === 'NODE' && selection.nodeId === node.id;
    const isCollapsed = !!collapsedIds[node.id];
    const hasChildren = node.children.length > 0;
    const isPanel = isPanelKind(node.kind);

    const isDraggableTopChild = depth === 1 && !!onReorderMsbChild;
    const isDraggingThis = dragInfo?.nodeId === node.id;
    const isDropBefore =
      dropTarget?.msbId === msbId &&
      dropTarget.nodeId === node.id &&
      !dropTarget.placeAfter;
    const isDropAfter =
      dropTarget?.msbId === msbId &&
      dropTarget.nodeId === node.id &&
      dropTarget.placeAfter;

    return (
      <div key={node.id}>
        <div
          draggable={isDraggableTopChild}
          onDragStart={(e) => {
            if (!isDraggableTopChild) return;
            e.stopPropagation();
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', node.id);
            setDragInfo({ msbId, nodeId: node.id });
          }}
          onDragOver={(e) => {
            if (!isDraggableTopChild || !dragInfo || dragInfo.msbId !== msbId) {
              return;
            }
            if (dragInfo.nodeId === node.id) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            const rect = e.currentTarget.getBoundingClientRect();
            const placeAfter = e.clientY - rect.top > rect.height / 2;
            setDropTarget({ msbId, nodeId: node.id, placeAfter });
          }}
          onDragLeave={() => {
            if (dropTarget?.nodeId === node.id) {
              setDropTarget(null);
            }
          }}
          onDrop={(e) => {
            if (!isDraggableTopChild || !dragInfo || dragInfo.msbId !== msbId) {
              return;
            }
            e.preventDefault();
            e.stopPropagation();
            const rect = e.currentTarget.getBoundingClientRect();
            const placeAfter = e.clientY - rect.top > rect.height / 2;
            if (dragInfo.nodeId !== node.id) {
              onReorderMsbChild?.(msbId, dragInfo.nodeId, node.id, placeAfter);
            }
            setDragInfo(null);
            setDropTarget(null);
          }}
          onDragEnd={() => {
            setDragInfo(null);
            setDropTarget(null);
          }}
          className={`group flex items-center justify-between gap-1.5 py-1.5 pr-2 rounded transition-colors cursor-pointer ${
            isSelected
              ? 'bg-red-50 text-red-900 font-medium'
              : 'text-slate-700 hover:bg-slate-100'
          } ${isDraggingThis ? 'opacity-45' : ''} ${
            isDropBefore ? 'border-t-2 border-red-600' : ''
          } ${isDropAfter ? 'border-b-2 border-red-600' : ''}`}
          style={{ paddingLeft: `${depth * 14 + 6}px` }}
          onClick={() => onSelectTarget({ type: 'NODE', nodeId: node.id })}
        >
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            {isDraggableTopChild && (
              <span
                title="Kéo thả để sắp xếp thứ tự tủ DB khi dàn trang PDF"
                className="text-slate-300 group-hover:text-slate-500 cursor-grab active:cursor-grabbing shrink-0"
              >
                <GripVertical className="w-3 h-3" />
              </span>
            )}
            {isPanel ? (
              <button
                type="button"
                aria-label={isCollapsed ? 'Mở rộng' : 'Thu gọn'}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleCollapse(node.id);
                }}
                className="p-0.5 text-slate-400 hover:text-slate-700 rounded shrink-0"
              >
                {hasChildren || node.kind === 'MSB' ? (
                  isCollapsed ? (
                    <ChevronRight className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )
                ) : (
                  <span className="w-3.5 h-3.5 inline-block" />
                )}
              </button>
            ) : (
              <span className="w-3.5 shrink-0 text-center text-slate-400 text-[10px]">
                └
              </span>
            )}

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span
                  className={`font-mono text-[11px] font-semibold shrink-0 ${
                    node.kind === 'MSB' ? 'text-red-700' : node.kind === 'MDB' ? 'text-amber-700' : 'text-slate-500'
                  }`}
                >
                  {node.code}
                </span>
                <span className="text-xs truncate">{node.name}</span>
              </div>
              {res && (
                <div className="flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-slate-500">
                  <span>{res.activePowerKw.toFixed(1)}kW</span>
                  <span aria-hidden="true">·</span>
                  <span>{res.designCurrentA.toFixed(0)}A</span>
                  {(node.priorityLoad || node.category === 'FIRE_PUMP') &&
                    genEnabledInMsb && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-red-700 font-semibold">MPĐ</span>
                      </>
                    )}
                  {res.ups?.enabled && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-blue-700 font-semibold">
                        UPS {res.ups.installedTotalKva}kVA
                      </span>
                    </>
                  )}
                  {res.status !== 'PASS' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <StatusText status={res.status} compact />
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Actions on hover or selected */}
          <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
            {ALLOWED_CHILD_KINDS[node.kind]
              .filter((k): k is 'MDB' | 'DB' => k === 'MDB' || k === 'DB')
              .map((k) => (
                <button
                  key={k}
                  type="button"
                  title={
                    k === 'MDB'
                      ? `Thêm tủ phân phối chính MDB vào ${node.code}`
                      : `Thêm tủ nhánh DB vào ${node.code}`
                  }
                  onClick={(e) => {
                    e.stopPropagation();
                    onAddPanel(k, node.id, msbId);
                  }}
                  className="px-1 py-0.5 text-[10px] font-semibold text-slate-600 hover:text-red-700 hover:bg-red-50 rounded"
                >
                  +{k}
                </button>
              ))}
            {isPanel && (
              <button
                type="button"
                title="Thêm lộ phụ tải"
                onClick={(e) => {
                  e.stopPropagation();
                  onAddLoad(node.id);
                }}
                className="p-1 text-slate-500 hover:text-blue-700 hover:bg-blue-100/60 rounded"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            )}
            {node.kind === 'MSB' && canDeleteMsb && (
              <button
                type="button"
                title="Xóa tủ tổng MSB này"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteMsb(subId, msbId);
                }}
                className="p-1 text-slate-400 hover:text-rose-700 hover:bg-rose-100/70 rounded"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            )}
            {node.kind !== 'MSB' && (
              <>
                <button
                  type="button"
                  title="Nhân bản"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDuplicateNode(node.id);
                  }}
                  className="p-1 text-slate-500 hover:text-slate-800 hover:bg-slate-200/70 rounded"
                >
                  <Copy className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  title="Xóa"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteNode(node.id);
                  }}
                  className="p-1 text-slate-500 hover:text-rose-700 hover:bg-rose-100/70 rounded"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </>
            )}
          </div>
        </div>

        {!isCollapsed && (
          <>
            {extraMsbHeaderSlot}
            {hasChildren &&
              node.children.map((child) =>
                renderNode(child, depth + 1, subId, msbId, canDeleteMsb, genEnabledInMsb)
              )}
          </>
        )}
      </div>
    );
  };

  return (
    <aside className="no-print w-72 xl:w-80 bg-white border-r border-slate-200 flex flex-col shrink-0 h-full overflow-hidden">
      {/* Project Selector */}
      <div className="p-3.5 border-b border-slate-200 bg-slate-50/70">
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <label
            htmlFor="project-select"
            className="text-xs font-semibold text-slate-600"
          >
            Công trình tính toán
          </label>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onCreateProject}
              title="Tạo dự án mới"
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50 rounded transition-colors"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span>Mới</span>
            </button>
            {projects.length > 1 && (
              <button
                type="button"
                onClick={() => onDeleteProject(activeProject.id)}
                title="Xóa dự án hiện tại"
                className="p-1 text-slate-400 hover:text-rose-700 rounded transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
        <select
          id="project-select"
          value={activeProject.id}
          onChange={(e) => onSelectProject(e.target.value)}
          className="w-full px-2.5 py-1.5 text-xs font-medium text-slate-900 bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
        >
          {projects.map((p) => {
            const pSubs = ensureProjectSubstations(p);
            const totalKva = pSubs.reduce((sum, s) => sum + s.transformer.kva, 0);
            const prefix = pSubs.length > 1 ? `${pSubs.length} TBA · ` : '';
            return (
              <option key={p.id} value={p.id}>
                {p.name} ({prefix}{totalKva}kVA)
              </option>
            );
          })}
        </select>

        <button
          type="button"
          onClick={onOpenProjectInfo}
          className="mt-2 w-full px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded flex items-center justify-between transition-colors"
        >
          <span className="truncate">
            {activeProject.engineer
              ? `KS: ${activeProject.engineer}`
              : 'Điền thông tin dự án & kỹ sư'}
          </span>
          <Edit3 className="w-3 h-3 text-red-700 shrink-0 ml-1.5" />
        </button>
      </div>

      {/* Tree Header & Quick Add */}
      <div className="px-3 py-2 border-b border-slate-200 flex items-center justify-between gap-1">
        <span className="text-xs font-semibold text-slate-700 truncate">
          Cây phân phối ({substations.length} TBA)
        </span>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onOpenExcelImport}
            title="Nhập danh sách tải từ Excel"
            className="inline-flex items-center gap-1 px-1.5 py-1 text-[11px] font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded transition-colors whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3 h-3" />
            <span>Excel</span>
          </button>
          <button
            type="button"
            onClick={onAddSubstation}
            title="Thêm Trạm biến áp 22/0.4kV mới"
            className="inline-flex items-center gap-0.5 px-1.5 py-1 text-[11px] font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded transition-colors whitespace-nowrap"
          >
            <Plus className="w-3 h-3" />
            <span>TBA</span>
          </button>
          <button
            type="button"
            onClick={() => onAddPanel('DB')}
            title="Thêm tủ phân phối nhánh DB"
            className="inline-flex items-center gap-0.5 px-1.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded transition-colors whitespace-nowrap"
          >
            <Plus className="w-3 h-3" />
            <span>DB</span>
          </button>
        </div>
      </div>

      {/* Scrollable Multi-Substation Tree */}
      <div className="flex-1 overflow-y-auto p-2 space-y-2.5">
        {substations.map((sub, sIdx) => {
          const subCalc = calc.substations[sIdx];
          if (!subCalc) return null;
          const trSelected =
            selection.type === 'TRANSFORMER' && selection.substationId === sub.id;
          const subCollapsed = !!collapsedIds[`sub-${sub.id}`];

          return (
            <div
              key={sub.id}
              className="border border-slate-200/90 rounded-md bg-white overflow-hidden"
            >
              {/* Substation Group Bar */}
              <div className="px-2 py-1.5 bg-slate-50 border-b border-slate-200/80 flex items-center justify-between gap-1">
                <button
                  type="button"
                  onClick={() => toggleCollapse(`sub-${sub.id}`)}
                  className="flex items-center gap-1 min-w-0 text-left flex-1"
                >
                  {subCollapsed ? (
                    <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  )}
                  <span className="font-mono text-[11px] font-bold text-red-700 shrink-0">
                    {sub.code}
                  </span>
                  <span className="text-[11px] font-semibold text-slate-700 truncate">
                    · {sub.transformer.kva}kVA ({sub.msbs.length} MSB)
                  </span>
                </button>
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onAddMsb(sub.id)}
                    title={`Thêm tủ tổng MSB vào ${sub.code}`}
                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-semibold text-red-700 hover:bg-red-100/70 rounded transition-colors"
                  >
                    <Plus className="w-2.5 h-2.5" />
                    <span>MSB</span>
                  </button>
                  {substations.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onDeleteSubstation(sub.id)}
                      title={`Xóa ${sub.code}`}
                      className="p-1 text-slate-400 hover:text-rose-700 rounded"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>

              {!subCollapsed && (
                <div className="p-1.5 space-y-1">
                  {/* Transformer Item */}
                  <div
                    onClick={() =>
                      onSelectTarget({ type: 'TRANSFORMER', substationId: sub.id })
                    }
                    className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded cursor-pointer transition-colors ${
                      trSelected
                        ? 'bg-red-50 text-red-900 font-medium'
                        : 'text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Zap className="w-3.5 h-3.5 text-red-700 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">
                          {sub.transformer.name}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-500">
                          Tải {subCalc.transformer.loadingPercentAfter.toFixed(1)}% · Ik3{' '}
                          {subCalc.transformer.ik3SecondaryKa}kA
                        </div>
                      </div>
                    </div>
                    <StatusText status={subCalc.transformer.status} compact />
                  </div>

                  {/* Each MSB Unit under this Substation */}
                  {sub.msbs.map((msbUnit, mIdx) => {
                    const msbCalc = subCalc.msbs[mIdx];
                    if (!msbCalc) return null;
                    const capSelected =
                      selection.type === 'CAPACITOR' &&
                      selection.substationId === sub.id &&
                      selection.msbId === msbUnit.id;
                    const genSelected =
                      selection.type === 'GENERATOR' &&
                      selection.substationId === sub.id &&
                      selection.msbId === msbUnit.id;

                    const msbUtilityItems = (
                      <div className="ml-4 pl-2 border-l border-slate-200 my-0.5 space-y-0.5">
                        {/* Capacitor Bank for this MSB */}
                        <div
                          onClick={() =>
                            onSelectTarget({
                              type: 'CAPACITOR',
                              substationId: sub.id,
                              msbId: msbUnit.id,
                            })
                          }
                          className={`flex items-center justify-between gap-2 px-2 py-1 rounded cursor-pointer transition-colors ${
                            capSelected
                              ? 'bg-red-50 text-red-900 font-medium'
                              : 'text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <Gauge className="w-3 h-3 text-slate-600 shrink-0" />
                            <div className="min-w-0">
                              <div className="text-[11px] truncate">
                                Tủ bù (
                                {msbCalc.capacitor.enabled
                                  ? `${msbCalc.capacitor.installedKvar}kVAr`
                                  : 'Tắt'}
                                )
                              </div>
                              <div className="text-[10px] font-mono tabular-nums text-slate-500">
                                cosφ {msbCalc.capacitor.cosPhiBefore.toFixed(2)} →{' '}
                                {msbCalc.capacitor.cosPhiAfter.toFixed(2)}
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Generator for this MSB */}
                        <div
                          onClick={() =>
                            onSelectTarget({
                              type: 'GENERATOR',
                              substationId: sub.id,
                              msbId: msbUnit.id,
                            })
                          }
                          className={`flex items-center justify-between gap-2 px-2 py-1 rounded cursor-pointer transition-colors ${
                            genSelected
                              ? 'bg-red-50 text-red-900 font-medium'
                              : 'text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <Power
                              className={`w-3 h-3 shrink-0 ${
                                msbCalc.generator.enabled
                                  ? 'text-red-700'
                                  : 'text-slate-400'
                              }`}
                            />
                            <div className="min-w-0">
                              <div className="text-[11px] truncate">
                                {msbCalc.generator.enabled
                                  ? msbCalc.generator.requiresSyncPanel
                                    ? `MPĐ ${msbCalc.generator.unitCount}×${msbCalc.generator.unitKva}kVA (Hòa)`
                                    : `MPĐ ${msbCalc.generator.unitKva}kVA`
                                  : 'MPĐ dự phòng (Tắt)'}
                              </div>
                              {msbCalc.generator.enabled && (
                                <div className="text-[10px] font-mono tabular-nums text-slate-500">
                                  Tải {msbCalc.generator.loadingPercent}% ·{' '}
                                  {msbCalc.generator.atsLabel}
                                </div>
                              )}
                            </div>
                          </div>
                          {msbCalc.generator.enabled && (
                            <StatusText status={msbCalc.generator.status} compact />
                          )}
                        </div>
                      </div>
                    );

                    return (
                      <div key={msbUnit.id} className="pt-1 border-t border-slate-100">
                        {renderNode(
                          msbUnit.rootMsb,
                          0,
                          sub.id,
                          msbUnit.id,
                          sub.msbs.length > 1,
                          msbCalc.generator.enabled,
                          msbUtilityItems
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </aside>
  );
}
