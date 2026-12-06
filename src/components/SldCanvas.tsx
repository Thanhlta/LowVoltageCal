import { Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import React, { useMemo, useRef, useState } from 'react';
import {
  CheckStatus,
  DistributionNode,
  Project,
  SystemCalculationResult,
} from '../types/electrical';
import { SelectionTarget } from './DistributionTree';

interface SldCanvasProps {
  project: Project;
  calc: SystemCalculationResult;
  selection: SelectionTarget;
  onSelectTarget: (target: SelectionTarget) => void;
  printMode?: boolean;
  svgId?: string;
}

interface SldLayers {
  power: boolean;
  cable: boolean;
  shortCircuit: boolean;
  breaker: boolean;
}

function getStatusStroke(status: CheckStatus): string {
  if (status === 'FAIL') return '#DC2626';
  if (status === 'WARNING') return '#D97706';
  return '#0F172A';
}

function getStatusBadgeFill(status: CheckStatus): { bg: string; text: string; label: string } {
  if (status === 'FAIL') return { bg: '#FEE2E2', text: '#B91C1C', label: '✖ Lỗi' };
  if (status === 'WARNING') return { bg: '#FEF3C7', text: '#B45309', label: '▲ Lưu ý' };
  return { bg: '#DCFCE7', text: '#15803D', label: '● Đạt' };
}

/** Tính bề rộng cây con để bố trí nhánh SLD không bao giờ chồng chéo */
function measureSubtreeLeaves(node: DistributionNode): number {
  if (node.children.length === 0) return 1;
  return node.children.reduce((sum, ch) => sum + measureSubtreeLeaves(ch), 0);
}

export function SldCanvas({
  project,
  calc,
  selection,
  onSelectTarget,
  printMode = false,
  svgId,
}: SldCanvasProps) {
  const [zoom, setZoom] = useState(0.92);
  const [pan, setPan] = useState({ x: 24, y: 20 });
  const [dragging, setDragging] = useState(false);
  const dragStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 });
  const [layers, setLayers] = useState<SldLayers>({
    power: true,
    cable: true,
    shortCircuit: true,
    breaker: true,
  });

  const msb = project.rootMsb;
  const msbRes = calc.nodesById[msb.id];
  const trCalc = calc.transformer;
  const capCalc = calc.capacitor;
  const genCalc = calc.generator;

  // Bố cục hình học động dựa trên tổng số lá dưới MSB và cấu hình 1 hoặc 2 nguồn (MBA + MPĐ / Tủ hòa)
  const layout = useMemo(() => {
    const leafUnitWidth = 176;
    const totalLeaves = Math.max(3, measureSubtreeLeaves(msb));
    const msbChildrenSpan = totalLeaves * leafUnitWidth;
    const capWidth = capCalc.enabled ? 190 : 0;

    const genEnabled = genCalc.enabled;
    const genCount = genEnabled ? genCalc.unitCount : 0;
    const genSpacing = 148;
    const syncSpan = genCount >= 2 ? (genCount - 1) * genSpacing : 0;

    const msbBusY = genEnabled ? 500 : 390;
    const dbBusY = genEnabled ? 750 : 640;
    const loadY = genEnabled ? 1000 : 890;
    const directLoadY = genEnabled ? 750 : 640;

    const treeStartX = 80;
    const baseMsbCenter = treeStartX + msbChildrenSpan * 0.45;
    const atsX = genEnabled ? Math.max(360, baseMsbCenter) : baseMsbCenter;
    const transformerX = genEnabled ? atsX - 210 : baseMsbCenter;
    const syncCenterX =
      genCount >= 2 ? atsX + 195 + syncSpan / 2 : atsX + 215;

    const msbBusLeft = treeStartX + 30;
    const msbBusRight = Math.max(
      treeStartX + msbChildrenSpan + capWidth - 10,
      atsX + 160
    );
    const capacitorX = msbBusRight - 95;
    const canvasWidth = Math.max(
      1140,
      msbBusRight + 90,
      genEnabled ? syncCenterX + syncSpan / 2 + 150 : 0
    );

    interface PositionedBranch {
      node: DistributionNode;
      x: number;
      parentBusY: number;
      busY: number;
      children: PositionedBranch[];
    }

    const assignPositions = (
      node: DistributionNode,
      startX: number,
      parentBusY: number,
      depth: number
    ): PositionedBranch => {
      const leaves = measureSubtreeLeaves(node);
      const span = leaves * leafUnitWidth;
      const centerX = startX + span / 2;

      const positionedChildren: PositionedBranch[] = [];
      let cursorX = startX;
      const nextBusY = depth === 1 ? dbBusY : loadY;

      for (const ch of node.children) {
        const chLeaves = measureSubtreeLeaves(ch);
        const chSpan = chLeaves * leafUnitWidth;
        positionedChildren.push(assignPositions(ch, cursorX, nextBusY, depth + 1));
        cursorX += chSpan;
      }

      return {
        node,
        x: centerX,
        parentBusY,
        busY: depth === 1 && node.kind === 'LOAD' ? directLoadY : nextBusY,
        children: positionedChildren,
      };
    };

    const topBranches: PositionedBranch[] = [];
    let cursor = treeStartX;
    for (const child of msb.children) {
      const chLeaves = measureSubtreeLeaves(child);
      const chSpan = chLeaves * leafUnitWidth;
      topBranches.push(assignPositions(child, cursor, msbBusY, 1));
      cursor += chSpan;
    }

    const hasDeepLoads = msb.children.some((c) => c.children.length > 0);
    const canvasHeight = genEnabled
      ? hasDeepLoads
        ? 1160
        : 920
      : hasDeepLoads
        ? 1050
        : 810;

    return {
      canvasWidth,
      canvasHeight,
      transformerX,
      atsX,
      syncCenterX,
      genSpacing,
      syncSpan,
      capacitorX,
      msbBusLeft,
      msbBusRight,
      msbBusY,
      topBranches,
    };
  }, [msb, capCalc.enabled, genCalc.enabled, genCalc.unitCount]);

  const handleMouseDown = (e: React.MouseEvent) => {
    if (printMode) return;
    if ((e.target as HTMLElement).closest('[data-sld-node="true"]')) return;
    setDragging(true);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      panX: pan.x,
      panY: pan.y,
    };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!dragging) return;
    setPan({
      x: dragStartRef.current.panX + (e.clientX - dragStartRef.current.x),
      y: dragStartRef.current.panY + (e.clientY - dragStartRef.current.y),
    });
  };

  const handleMouseUp = () => setDragging(false);

  const handleWheel = (e: React.WheelEvent) => {
    if (printMode) return;
    if (e.ctrlKey || e.metaKey || true) {
      const factor = e.deltaY < 0 ? 1.08 : 0.92;
      setZoom((z) => Math.min(1.8, Math.max(0.45, Number((z * factor).toFixed(2)))));
    }
  };

  const resetView = () => {
    setZoom(0.92);
    setPan({ x: 24, y: 20 });
  };

  /** Ký hiệu CB chuẩn IEC 60617 (giống Ecodial) */
  const renderBreakerSymbol = (
    x: number,
    y: number,
    inA: number,
    icuKa: number,
    type: string,
    selected: boolean,
    status: CheckStatus,
    modelHint?: string
  ) => {
    const stroke = selected ? '#B91C1C' : getStatusStroke(status);
    return (
      <g>
        <line x1={x} y1={y - 18} x2={x} y2={y - 8} stroke={stroke} strokeWidth={2} />
        <line x1={x - 6} y1={y - 10} x2={x} y2={y + 8} stroke={stroke} strokeWidth={2} />
        <line x1={x} y1={y + 8} x2={x} y2={y + 18} stroke={stroke} strokeWidth={2} />
        <line x1={x - 4} y1={y - 12} x2={x + 4} y2={y - 4} stroke={stroke} strokeWidth={1.6} />
        <line x1={x + 4} y1={y - 12} x2={x - 4} y2={y - 4} stroke={stroke} strokeWidth={1.6} />
        <rect
          x={x - 10}
          y={y - 15}
          width={20}
          height={30}
          rx={2}
          fill="transparent"
          stroke={selected ? '#B91C1C' : 'transparent'}
          strokeWidth={1.5}
        />
        {layers.breaker && (
          <g transform={`translate(${x + 12}, ${y - 6})`}>
            <text
              x={0}
              y={0}
              fontSize={10}
              fontWeight={600}
              fill="#0F172A"
              fontFamily="JetBrains Mono, monospace"
            >
              {type} {inA}A ({icuKa}kA)
            </text>
            {modelHint && (
              <text
                x={0}
                y={12}
                fontSize={8.8}
                fill="#B91C1C"
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                {modelHint}
              </text>
            )}
          </g>
        )}
      </g>
    );
  };

  /** Vẽ một nhánh phụ tải hoặc tủ DB đệ quy */
  const renderBranch = (
    branch: (typeof layout.topBranches)[number],
    isDbChild: boolean
  ) => {
    const { node, x, parentBusY } = branch;
    const res = calc.nodesById[node.id];
    if (!res) return null;

    const isSelected = selection.type === 'NODE' && selection.nodeId === node.id;
    const stroke = isSelected ? '#B91C1C' : getStatusStroke(res.status);
    const badge = getStatusBadgeFill(res.status);
    const isPriority =
      genCalc.enabled && (node.priorityLoad === true || node.category === 'FIRE_PUMP');

    const breakerY = parentBusY + 46;
    const cableTopY = breakerY + 18;
    const cableBottomY = node.kind === 'DB' ? parentBusY + 185 : parentBusY + 170;

    const hasChildren = branch.children.length > 0;
    const childMinX = hasChildren
      ? Math.min(...branch.children.map((c) => c.x)) - 40
      : x - 65;
    const childMaxX = hasChildren
      ? Math.max(...branch.children.map((c) => c.x)) + 40
      : x + 65;

    return (
      <g key={node.id}>
        <line
          x1={x}
          y1={parentBusY}
          x2={x}
          y2={breakerY - 18}
          stroke={stroke}
          strokeWidth={2}
        />

        <g
          data-sld-node="true"
          className="cursor-pointer"
          onClick={() => onSelectTarget({ type: 'NODE', nodeId: node.id })}
        >
          {renderBreakerSymbol(
            x,
            breakerY,
            res.selectedBreakerInA,
            res.selectedBreakerIcuKa,
            res.selectedBreakerType,
            isSelected,
            res.status,
            `${res.breakerBrandLabel} · ${res.equipmentSeries}`
          )}

          <line
            x1={x}
            y1={cableTopY}
            x2={x}
            y2={cableBottomY}
            stroke={stroke}
            strokeWidth={node.kind === 'DB' ? 2.5 : 1.75}
          />

          {layers.cable && (
            <g transform={`translate(${x + 8}, ${cableTopY + 28})`}>
              <rect
                x={-3}
                y={-10}
                width={126}
                height={26}
                rx={2}
                fill="#FFFFFF"
                fillOpacity={0.92}
              />
              <text
                x={0}
                y={0}
                fontSize={9.5}
                fill="#334155"
                fontFamily="JetBrains Mono, monospace"
              >
                {res.cableLabel}
              </text>
              <text
                x={0}
                y={12}
                fontSize={9.5}
                fill="#64748B"
                fontFamily="JetBrains Mono, monospace"
              >
                L={node.cable.lengthM}m · Iz={res.correctedAmpacityA}A
              </text>
            </g>
          )}

          {node.kind === 'DB' ? (
            <g>
              <rect
                x={x - 74}
                y={cableBottomY}
                width={148}
                height={58}
                rx={4}
                fill={isSelected ? '#FEF2F2' : '#FFFFFF'}
                stroke={isSelected ? '#B91C1C' : isPriority ? '#DC2626' : '#CBD5E1'}
                strokeWidth={isSelected ? 2 : 1.2}
              />
              <text
                x={x}
                y={cableBottomY + 16}
                textAnchor="middle"
                fontSize={11}
                fontWeight={700}
                fill="#0F172A"
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                {node.code} · {node.name.slice(0, 16)}
              </text>
              {layers.power && (
                <text
                  x={x}
                  y={cableBottomY + 32}
                  textAnchor="middle"
                  fontSize={10}
                  fill="#334155"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {res.activePowerKw}kW · {res.designCurrentA}A · cosφ {res.cosPhi}
                </text>
              )}
              {layers.shortCircuit && (
                <text
                  x={x}
                  y={cableBottomY + 46}
                  textAnchor="middle"
                  fontSize={9.5}
                  fill="#475569"
                  fontFamily="JetBrains Mono, monospace"
                >
                  Ik3={res.ik3MaxKa}kA · ΔU={res.cumulativeDropPercent}%
                </text>
              )}

              <line
                x1={x}
                y1={cableBottomY + 58}
                x2={x}
                y2={parentBusY + 250}
                stroke="#0F172A"
                strokeWidth={2.5}
              />
              <line
                x1={childMinX}
                y1={parentBusY + 250}
                x2={childMaxX}
                y2={parentBusY + 250}
                stroke="#0F172A"
                strokeWidth={4}
                strokeLinecap="round"
              />
            </g>
          ) : (
            <g transform={`translate(${x}, ${cableBottomY})`}>
              {node.category === 'MOTOR' || node.category === 'FIRE_PUMP' ? (
                <g>
                  <circle
                    cx={0}
                    cy={16}
                    r={14}
                    fill={isSelected ? '#FEF2F2' : '#FFFFFF'}
                    stroke={stroke}
                    strokeWidth={1.8}
                  />
                  <text
                    x={0}
                    y={20}
                    textAnchor="middle"
                    fontSize={11}
                    fontWeight={700}
                    fill={stroke}
                    fontFamily="JetBrains Mono, monospace"
                  >
                    M
                  </text>
                </g>
              ) : (
                <g>
                  <polygon
                    points="-10,4 10,4 0,24"
                    fill={isSelected ? '#FEF2F2' : '#FFFFFF'}
                    stroke={stroke}
                    strokeWidth={1.8}
                  />
                </g>
              )}

              <rect
                x={-76}
                y={34}
                width={152}
                height={isDbChild ? 74 : 74}
                rx={4}
                fill={isSelected ? '#FEF2F2' : '#FFFFFF'}
                stroke={
                  isSelected
                    ? '#B91C1C'
                    : res.status === 'FAIL'
                      ? '#FCA5A5'
                      : isPriority
                        ? '#DC2626'
                        : '#CBD5E1'
                }
                strokeWidth={isSelected ? 2 : 1}
              />
              <text
                x={0}
                y={49}
                textAnchor="middle"
                fontSize={10.5}
                fontWeight={700}
                fill="#0F172A"
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                {node.code} · {node.phase === '3P' ? '3P' : node.phase.replace('1P_', '')}
                {isPriority ? ' ★MPĐ' : ''}
              </text>
              <text
                x={0}
                y={62}
                textAnchor="middle"
                fontSize={10}
                fill="#334155"
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                {node.name.length > 21 ? `${node.name.slice(0, 20)}…` : node.name}
              </text>
              {layers.power && (
                <text
                  x={0}
                  y={76}
                  textAnchor="middle"
                  fontSize={10}
                  fontWeight={600}
                  fill="#0F172A"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {node.ratedPowerKw}kW · {res.designCurrentA}A
                </text>
              )}
              {layers.shortCircuit && (
                <text
                  x={0}
                  y={89}
                  textAnchor="middle"
                  fontSize={9}
                  fill="#475569"
                  fontFamily="JetBrains Mono, monospace"
                >
                  ΔU={res.cumulativeDropPercent}% · Ik={res.ik3MaxKa}kA
                </text>
              )}
              <rect x={-28} y={94} width={56} height={12} rx={2} fill={badge.bg} />
              <text
                x={0}
                y={103}
                textAnchor="middle"
                fontSize={8.5}
                fontWeight={700}
                fill={badge.text}
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                {badge.label}
              </text>
            </g>
          )}
        </g>

        {branch.children.map((ch) => renderBranch(ch, true))}
      </g>
    );
  };

  const trSelected = selection.type === 'TRANSFORMER';
  const genSelected = selection.type === 'GENERATOR';
  const capSelected = selection.type === 'CAPACITOR';
  const msbSelected = selection.type === 'NODE' && selection.nodeId === msb.id;

  return (
    <div className="relative w-full h-full flex flex-col bg-slate-50 overflow-hidden">
      {/* Toolbar HUD (hidden in print) */}
      {!printMode && (
        <div className="no-print px-4 py-2 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 text-xs text-slate-600">
            <span className="font-semibold text-slate-800">Lớp thông số:</span>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={layers.power}
                onChange={(e) => setLayers((l) => ({ ...l, power: e.target.checked }))}
                className="rounded border-slate-300 text-red-700"
              />
              <span>Công suất & Dòng</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={layers.cable}
                onChange={(e) => setLayers((l) => ({ ...l, cable: e.target.checked }))}
                className="rounded border-slate-300 text-red-700"
              />
              <span>Cáp & Iz</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={layers.breaker}
                onChange={(e) => setLayers((l) => ({ ...l, breaker: e.target.checked }))}
                className="rounded border-slate-300 text-red-700"
              />
              <span>CB (In/Icu)</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={layers.shortCircuit}
                onChange={(e) =>
                  setLayers((l) => ({ ...l, shortCircuit: e.target.checked }))
                }
                className="rounded border-slate-300 text-red-700"
              />
              <span>Sụt áp & Ngắn mạch</span>
            </label>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-xs font-mono tabular-nums text-slate-500 mr-1">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.45, Number((z - 0.1).toFixed(2))))}
              className="p-1.5 text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded"
              title="Thu nhỏ"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.8, Number((z + 0.1).toFixed(2))))}
              className="p-1.5 text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded"
              title="Phóng to"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={resetView}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded"
              title="Đặt lại khung nhìn"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span>Vừa khung</span>
            </button>
          </div>
        </div>
      )}

      {/* Interactive SVG Viewport */}
      <div
        className={`flex-1 overflow-hidden relative ${
          printMode ? 'bg-white' : dragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
        style={
          printMode
            ? undefined
            : {
                backgroundImage: 'radial-gradient(#cbd5e1 1px, transparent 1px)',
                backgroundSize: '20px 20px',
              }
        }
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onWheel={handleWheel}
      >
        <svg
          id={svgId}
          width="100%"
          height={printMode ? 'auto' : '100%'}
          viewBox={
            printMode
              ? `0 0 ${layout.canvasWidth} ${layout.canvasHeight}`
              : undefined
          }
          className="select-none"
        >
          <g
            transform={
              printMode
                ? undefined
                : `translate(${pan.x}, ${pan.y}) scale(${zoom})`
            }
          >
            {/* 1. Lưới Trung thế 22kV & Tủ RMU */}
            <g transform={`translate(${layout.transformerX}, 24)`}>
              <line
                x1={-110}
                y1={12}
                x2={110}
                y2={12}
                stroke="#B91C1C"
                strokeWidth={3.5}
              />
              <text
                x={0}
                y={3}
                textAnchor="middle"
                fontSize={11}
                fontWeight={700}
                fill="#991B1B"
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                Lưới 22kV · 3 Pha 50Hz (SkQ = {project.transformer.gridShortCircuitMva} MVA)
              </text>
              <line x1={0} y1={12} x2={0} y2={38} stroke="#B91C1C" strokeWidth={2} />
              <line x1={-6} y1={38} x2={0} y2={58} stroke="#B91C1C" strokeWidth={2} />
              <line x1={0} y1={58} x2={0} y2={78} stroke="#0F172A" strokeWidth={2} />
              <text
                x={14}
                y={48}
                fontSize={9.5}
                fill="#64748B"
                fontFamily="JetBrains Mono, monospace"
              >
                RMU 24kV / FCO
              </text>
            </g>

            {/* 2. Máy biến áp 22/0.4kV */}
            <g
              data-sld-node="true"
              className="cursor-pointer"
              transform={`translate(${layout.transformerX}, 130)`}
              onClick={() => onSelectTarget({ type: 'TRANSFORMER' })}
            >
              <rect
                x={-118}
                y={-28}
                width={236}
                height={100}
                rx={6}
                fill={trSelected ? '#FEF2F2' : '#FFFFFF'}
                stroke={trSelected ? '#B91C1C' : getStatusStroke(trCalc.status)}
                strokeWidth={trSelected ? 2 : 1.2}
              />
              <circle cx={-62} cy={12} r={17} fill="none" stroke="#B91C1C" strokeWidth={2} />
              <circle cx={-62} cy={32} r={17} fill="none" stroke="#0F172A" strokeWidth={2} />
              <text x={-62} y={16} textAnchor="middle" fontSize={9} fontWeight={700} fill="#B91C1C">
                Δ
              </text>
              <text x={-62} y={36} textAnchor="middle" fontSize={9} fontWeight={700} fill="#0F172A">
                Yn
              </text>

              <text
                x={-34}
                y={-2}
                fontSize={11.5}
                fontWeight={700}
                fill="#0F172A"
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                MBA {project.transformer.kva} kVA
              </text>
              <text
                x={-34}
                y={14}
                fontSize={10}
                fill="#334155"
                fontFamily="JetBrains Mono, monospace"
              >
                22/0.4kV · uk={project.transformer.ukPercent}%
              </text>
              <text
                x={-34}
                y={29}
                fontSize={10}
                fontWeight={600}
                fill={trCalc.loadingPercentAfter > 100 ? '#DC2626' : '#0F172A'}
                fontFamily="JetBrains Mono, monospace"
              >
                Tải {trCalc.loadingPercentAfter}% · In={trCalc.ratedCurrentA}A
              </text>
              <text
                x={-34}
                y={44}
                fontSize={10}
                fill="#475569"
                fontFamily="JetBrains Mono, monospace"
              >
                Ik3={trCalc.ik3SecondaryKa}kA · ipk={trCalc.ipkSecondaryKa}kA
              </text>
              <text
                x={-34}
                y={58}
                fontSize={9.5}
                fill="#B91C1C"
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                cos φ sau bù: {trCalc.cosPhiAfter}
              </text>
            </g>

            {/* 3. Nhánh ra từ MBA tới ACB Tổng -> MSB (hoặc tới ATS khi có Máy phát điện) */}
            {!genCalc.enabled ? (
              <>
                <line
                  x1={layout.transformerX}
                  y1={202}
                  x2={layout.transformerX}
                  y2={252}
                  stroke="#0F172A"
                  strokeWidth={3}
                />
                {layers.cable && (
                  <text
                    x={layout.transformerX + 12}
                    y={230}
                    fontSize={10}
                    fill="#334155"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {trCalc.feederResult.cableLabel} (L={project.transformer.feederCable.lengthM}m)
                  </text>
                )}

                <g
                  data-sld-node="true"
                  className="cursor-pointer"
                  onClick={() => onSelectTarget({ type: 'NODE', nodeId: msb.id })}
                >
                  {renderBreakerSymbol(
                    layout.transformerX,
                    272,
                    trCalc.feederResult.selectedBreakerInA,
                    trCalc.feederResult.selectedBreakerIcuKa,
                    trCalc.feederResult.selectedBreakerType,
                    msbSelected,
                    trCalc.feederResult.status,
                    `${trCalc.feederResult.breakerBrandLabel} · ${trCalc.feederResult.equipmentSeries}`
                  )}
                </g>

                <line
                  x1={layout.transformerX}
                  y1={290}
                  x2={layout.transformerX}
                  y2={layout.msbBusY}
                  stroke="#0F172A"
                  strokeWidth={3}
                />
              </>
            ) : (
              /* CHẾ ĐỘ HAI NGUỒN: MBA + MÁY PHÁT ĐIỆN (+ TỦ HÒA ĐỒNG BỘ) -> ATS -> MSB */
              <>
                {/* Nhánh nguồn Lưới (Trái): MBA -> CB đầu vào Lưới -> ATS */}
                <line
                  x1={layout.transformerX}
                  y1={202}
                  x2={layout.transformerX}
                  y2={244}
                  stroke="#0F172A"
                  strokeWidth={2.5}
                />
                {layers.cable && (
                  <text
                    x={layout.transformerX - 115}
                    y={224}
                    fontSize={9}
                    fill="#475569"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {trCalc.feederResult.cableLabel}
                  </text>
                )}
                <g
                  data-sld-node="true"
                  className="cursor-pointer"
                  onClick={() => onSelectTarget({ type: 'NODE', nodeId: msb.id })}
                >
                  {renderBreakerSymbol(
                    layout.transformerX,
                    262,
                    trCalc.feederResult.selectedBreakerInA,
                    trCalc.feederResult.selectedBreakerIcuKa,
                    trCalc.feederResult.selectedBreakerType,
                    msbSelected,
                    trCalc.feederResult.status
                  )}
                </g>
                <polyline
                  points={`${layout.transformerX},280 ${layout.transformerX},312 ${layout.atsX - 65},312 ${layout.atsX - 65},340`}
                  fill="none"
                  stroke="#0F172A"
                  strokeWidth={2.5}
                />

                {/* Nhánh nguồn Máy phát điện (Phải): 1 máy hoặc nhiều máy + Tủ hòa đồng bộ */}
                {!genCalc.requiresSyncPanel ? (
                  /* 1 Tổ máy phát đơn lẻ */
                  <g>
                    <g
                      data-sld-node="true"
                      className="cursor-pointer"
                      transform={`translate(${layout.syncCenterX}, 130)`}
                      onClick={() => onSelectTarget({ type: 'GENERATOR' })}
                    >
                      <rect
                        x={-112}
                        y={-28}
                        width={224}
                        height={100}
                        rx={6}
                        fill={genSelected ? '#FEF2F2' : '#FFFFFF'}
                        stroke={genSelected ? '#B91C1C' : getStatusStroke(genCalc.status)}
                        strokeWidth={genSelected ? 2 : 1.2}
                      />
                      <circle
                        cx={-62}
                        cy={22}
                        r={22}
                        fill="#FFFFFF"
                        stroke="#B91C1C"
                        strokeWidth={2}
                      />
                      <text
                        x={-62}
                        y={21}
                        textAnchor="middle"
                        fontSize={13}
                        fontWeight={800}
                        fill="#B91C1C"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        G1
                      </text>
                      <text
                        x={-62}
                        y={34}
                        textAnchor="middle"
                        fontSize={10}
                        fill="#475569"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        3~
                      </text>

                      <text
                        x={-30}
                        y={-2}
                        fontSize={11.5}
                        fontWeight={700}
                        fill="#0F172A"
                        fontFamily="Plus Jakarta Sans, sans-serif"
                      >
                        MPĐ {genCalc.unitKva} kVA
                      </text>
                      <text
                        x={-30}
                        y={14}
                        fontSize={10}
                        fill="#334155"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        400V · cosφ {project.generator.powerFactor}
                      </text>
                      <text
                        x={-30}
                        y={29}
                        fontSize={10}
                        fontWeight={600}
                        fill={genCalc.loadingPercent > 100 ? '#DC2626' : '#0F172A'}
                        fontFamily="JetBrains Mono, monospace"
                      >
                        Tải {genCalc.loadingPercent}% · In={genCalc.ratedCurrentPerUnitA}A
                      </text>
                      <text
                        x={-30}
                        y={44}
                        fontSize={10}
                        fill="#475569"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        Ik3={genCalc.ik3TotalKa}kA · X''d={project.generator.xdPrimePercent}%
                      </text>
                      <text
                        x={-30}
                        y={58}
                        fontSize={9.5}
                        fill="#B91C1C"
                        fontFamily="Plus Jakarta Sans, sans-serif"
                      >
                        {project.generator.operationMode === 'ALL_LOADS'
                          ? 'Cấp 100% tải'
                          : `Ưu tiên (${genCalc.requiredKva}kVA)`}
                      </text>
                    </g>

                    <line
                      x1={layout.syncCenterX}
                      y1={202}
                      x2={layout.syncCenterX}
                      y2={244}
                      stroke="#B91C1C"
                      strokeWidth={2.5}
                    />
                    {layers.cable && (
                      <text
                        x={layout.syncCenterX + 12}
                        y={224}
                        fontSize={9.2}
                        fill="#334155"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {genCalc.unitCableLabel}
                      </text>
                    )}
                    <g
                      data-sld-node="true"
                      className="cursor-pointer"
                      onClick={() => onSelectTarget({ type: 'GENERATOR' })}
                    >
                      {renderBreakerSymbol(
                        layout.syncCenterX,
                        262,
                        genCalc.unitBreakerInA,
                        genCalc.unitBreakerIcuKa,
                        genCalc.unitBreakerType,
                        genSelected,
                        genCalc.status,
                        genCalc.unitBreakerModel
                      )}
                    </g>
                    <polyline
                      points={`${layout.syncCenterX},280 ${layout.syncCenterX},312 ${layout.atsX + 65},312 ${layout.atsX + 65},340`}
                      fill="none"
                      stroke="#B91C1C"
                      strokeWidth={2.5}
                    />
                  </g>
                ) : (
                  /* >= 2 Tổ máy phát + Tủ hòa đồng bộ (SYNC PANEL) */
                  <g>
                    {Array.from({ length: genCalc.unitCount }).map((_, idx) => {
                      const gx =
                        layout.syncCenterX -
                        layout.syncSpan / 2 +
                        idx * layout.genSpacing;
                      return (
                        <g key={idx}>
                          <g
                            data-sld-node="true"
                            className="cursor-pointer"
                            transform={`translate(${gx}, 82)`}
                            onClick={() => onSelectTarget({ type: 'GENERATOR' })}
                          >
                            <rect
                              x={-64}
                              y={-32}
                              width={128}
                              height={76}
                              rx={5}
                              fill={genSelected ? '#FEF2F2' : '#FFFFFF'}
                              stroke={
                                genSelected
                                  ? '#B91C1C'
                                  : getStatusStroke(genCalc.status)
                              }
                              strokeWidth={genSelected ? 2 : 1.2}
                            />
                            <circle
                              cx={-36}
                              cy={6}
                              r={16}
                              fill="#FFFFFF"
                              stroke="#B91C1C"
                              strokeWidth={1.8}
                            />
                            <text
                              x={-36}
                              y={10}
                              textAnchor="middle"
                              fontSize={10.5}
                              fontWeight={800}
                              fill="#B91C1C"
                              fontFamily="JetBrains Mono, monospace"
                            >
                              G{idx + 1}
                            </text>
                            <text
                              x={-12}
                              y={-8}
                              fontSize={10.5}
                              fontWeight={700}
                              fill="#0F172A"
                              fontFamily="Plus Jakarta Sans, sans-serif"
                            >
                              {genCalc.unitKva} kVA
                            </text>
                            <text
                              x={-12}
                              y={8}
                              fontSize={9.2}
                              fill="#334155"
                              fontFamily="JetBrains Mono, monospace"
                            >
                              In={genCalc.ratedCurrentPerUnitA}A
                            </text>
                            <text
                              x={-12}
                              y={23}
                              fontSize={9.2}
                              fill="#475569"
                              fontFamily="JetBrains Mono, monospace"
                            >
                              Ik={genCalc.ik3PerUnitKa}kA
                            </text>
                          </g>

                          <line
                            x1={gx}
                            y1={126}
                            x2={gx}
                            y2={146}
                            stroke="#B91C1C"
                            strokeWidth={2}
                          />
                          <g
                            data-sld-node="true"
                            className="cursor-pointer"
                            onClick={() => onSelectTarget({ type: 'GENERATOR' })}
                          >
                            {renderBreakerSymbol(
                              gx,
                              164,
                              genCalc.unitBreakerInA,
                              genCalc.unitBreakerIcuKa,
                              genCalc.unitBreakerType,
                              genSelected,
                              genCalc.status
                            )}
                          </g>
                          <line
                            x1={gx}
                            y1={182}
                            x2={gx}
                            y2={216}
                            stroke="#B91C1C"
                            strokeWidth={2}
                          />
                        </g>
                      );
                    })}

                    {/* Thanh cái Tủ hòa đồng bộ */}
                    <g
                      data-sld-node="true"
                      className="cursor-pointer"
                      onClick={() => onSelectTarget({ type: 'GENERATOR' })}
                    >
                      <line
                        x1={layout.syncCenterX - layout.syncSpan / 2 - 50}
                        y1={216}
                        x2={layout.syncCenterX + layout.syncSpan / 2 + 50}
                        y2={216}
                        stroke="#B91C1C"
                        strokeWidth={5}
                        strokeLinecap="round"
                      />
                      <rect
                        x={layout.syncCenterX - 135}
                        y={222}
                        width={270}
                        height={22}
                        rx={3}
                        fill={genSelected ? '#FEF2F2' : '#FFFFFF'}
                        stroke="#B91C1C"
                        strokeWidth={1}
                      />
                      <text
                        x={layout.syncCenterX}
                        y={236}
                        textAnchor="middle"
                        fontSize={9.5}
                        fontWeight={700}
                        fill="#B91C1C"
                        fontFamily="Plus Jakarta Sans, sans-serif"
                      >
                        TỦ HÒA ĐỒNG BỘ {genCalc.syncPanelCode} · {genCalc.unitCount}×{genCalc.unitKva}={genCalc.totalGenKva}kVA
                      </text>
                    </g>

                    {/* CB tổng tủ hòa đồng bộ -> ATS */}
                    <line
                      x1={layout.syncCenterX}
                      y1={244}
                      x2={layout.syncCenterX}
                      y2={252}
                      stroke="#B91C1C"
                      strokeWidth={2.5}
                    />
                    <g
                      data-sld-node="true"
                      className="cursor-pointer"
                      onClick={() => onSelectTarget({ type: 'GENERATOR' })}
                    >
                      {renderBreakerSymbol(
                        layout.syncCenterX,
                        270,
                        genCalc.syncBreakerInA,
                        genCalc.unitBreakerIcuKa,
                        genCalc.syncBreakerInA >= 630 ? 'ACB' : 'MCCB',
                        genSelected,
                        genCalc.status,
                        genCalc.syncBreakerModel
                      )}
                    </g>
                    <polyline
                      points={`${layout.syncCenterX},288 ${layout.syncCenterX},314 ${layout.atsX + 65},314 ${layout.atsX + 65},340`}
                      fill="none"
                      stroke="#B91C1C"
                      strokeWidth={2.5}
                    />
                  </g>
                )}

                {/* Tủ chuyển nguồn tự động ATS */}
                <g
                  data-sld-node="true"
                  className="cursor-pointer"
                  onClick={() => onSelectTarget({ type: 'GENERATOR' })}
                >
                  <rect
                    x={layout.atsX - 112}
                    y={340}
                    width={224}
                    height={58}
                    rx={5}
                    fill={genSelected ? '#FEF2F2' : '#FFFFFF'}
                    stroke={genSelected ? '#B91C1C' : '#334155'}
                    strokeWidth={genSelected ? 2 : 1.6}
                  />
                  <text
                    x={layout.atsX}
                    y={358}
                    textAnchor="middle"
                    fontSize={11}
                    fontWeight={800}
                    fill="#0F172A"
                    fontFamily="Plus Jakarta Sans, sans-serif"
                  >
                    {genCalc.atsLabel}
                  </text>
                  <text
                    x={layout.atsX}
                    y={374}
                    textAnchor="middle"
                    fontSize={9.5}
                    fontWeight={600}
                    fill="#B91C1C"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    LƯỚI ⇄ MÁY PHÁT (Liên động)
                  </text>
                  <text
                    x={layout.atsX}
                    y={389}
                    textAnchor="middle"
                    fontSize={9}
                    fill="#475569"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    Ik3 MBA={trCalc.ik3SecondaryKa}kA · MPĐ={genCalc.ik3TotalKa}kA
                  </text>
                </g>

                {/* Tuyến tổng từ ATS xuống thanh cái MSB */}
                <line
                  x1={layout.atsX}
                  y1={398}
                  x2={layout.atsX}
                  y2={layout.msbBusY}
                  stroke="#0F172A"
                  strokeWidth={3.5}
                />
              </>
            )}

            {/* 4. Thanh cái tổng MSB 0.4kV */}
            <g
              data-sld-node="true"
              className="cursor-pointer"
              onClick={() => onSelectTarget({ type: 'NODE', nodeId: msb.id })}
            >
              <line
                x1={layout.msbBusLeft}
                y1={layout.msbBusY}
                x2={layout.msbBusRight}
                y2={layout.msbBusY}
                stroke={msbSelected ? '#B91C1C' : '#0F172A'}
                strokeWidth={6}
                strokeLinecap="round"
              />
              <rect
                x={layout.msbBusLeft}
                y={layout.msbBusY - 38}
                width={320}
                height={30}
                rx={4}
                fill={msbSelected ? '#FEF2F2' : '#FFFFFF'}
                stroke={msbSelected ? '#B91C1C' : '#CBD5E1'}
                strokeWidth={1}
              />
              <text
                x={layout.msbBusLeft + 10}
                y={layout.msbBusY - 19}
                fontSize={11}
                fontWeight={700}
                fill="#0F172A"
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                {msb.code}: {msb.name} ·{' '}
                <tspan fontFamily="JetBrains Mono, monospace" fontWeight={600}>
                  {msbRes?.activePowerKw}kW / {msbRes?.designCurrentA}A · Ik3={msbRes?.ik3MaxKa}kA
                </tspan>
              </text>
            </g>

            {/* 5. Tủ bù công suất phản kháng (nếu bật) */}
            {capCalc.enabled && (
              <g
                data-sld-node="true"
                className="cursor-pointer"
                onClick={() => onSelectTarget({ type: 'CAPACITOR' })}
              >
                <line
                  x1={layout.capacitorX}
                  y1={layout.msbBusY}
                  x2={layout.capacitorX}
                  y2={layout.msbBusY + 28}
                  stroke="#0F172A"
                  strokeWidth={2}
                />
                {renderBreakerSymbol(
                  layout.capacitorX,
                  layout.msbBusY + 46,
                  capCalc.breakerInA,
                  capCalc.breakerIcuKa,
                  'MCCB',
                  capSelected,
                  'PASS'
                )}
                <line
                  x1={layout.capacitorX}
                  y1={layout.msbBusY + 64}
                  x2={layout.capacitorX}
                  y2={layout.msbBusY + 100}
                  stroke="#0F172A"
                  strokeWidth={2}
                />
                <line
                  x1={layout.capacitorX - 16}
                  y1={layout.msbBusY + 100}
                  x2={layout.capacitorX + 16}
                  y2={layout.msbBusY + 100}
                  stroke="#0F172A"
                  strokeWidth={2.5}
                />
                <line
                  x1={layout.capacitorX - 16}
                  y1={layout.msbBusY + 108}
                  x2={layout.capacitorX + 16}
                  y2={layout.msbBusY + 108}
                  stroke="#0F172A"
                  strokeWidth={2.5}
                />
                <rect
                  x={layout.capacitorX - 72}
                  y={layout.msbBusY + 120}
                  width={144}
                  height={62}
                  rx={4}
                  fill={capSelected ? '#FEF2F2' : '#FFFFFF'}
                  stroke={capSelected ? '#B91C1C' : '#CBD5E1'}
                  strokeWidth={capSelected ? 2 : 1}
                />
                <text
                  x={layout.capacitorX}
                  y={layout.msbBusY + 137}
                  textAnchor="middle"
                  fontSize={10.5}
                  fontWeight={700}
                  fill="#0F172A"
                >
                  TỦ BÙ COS φ (PFC)
                </text>
                <text
                  x={layout.capacitorX}
                  y={layout.msbBusY + 153}
                  textAnchor="middle"
                  fontSize={10}
                  fontWeight={600}
                  fill="#15803D"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {capCalc.recommendedSteps}×{capCalc.stepSizeKvar} = {capCalc.installedKvar} kVAr
                </text>
                <text
                  x={layout.capacitorX}
                  y={layout.msbBusY + 169}
                  textAnchor="middle"
                  fontSize={9.5}
                  fill="#475569"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {capCalc.cosPhiBefore} → {capCalc.cosPhiAfter}
                </text>
              </g>
            )}

            {/* 6. Các nhánh xuất tuyến từ MSB */}
            {layout.topBranches.map((branch) => renderBranch(branch, false))}
          </g>
        </svg>
      </div>
    </div>
  );
}
