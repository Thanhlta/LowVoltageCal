import { breakerTypeText } from '../utils/breakerText';
import { rcdSvgPoints, rcdSymbolShape } from '../utils/rcdSymbol';
import { isSubPanelKind } from '../utils/nodeKind';
import { isPriorityNode } from '../engine/calculator';
import { cableTextFill } from '../utils/priorityStyle';
import { Download, FileUp, Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import React, { useMemo, useRef, useState } from 'react';
import {
  CheckStatus,
  Project,
  SystemCalculationResult,
} from '../types/electrical';
import { exportSldToDxf } from '../utils/cadExport';
import {
  computeSldLayout,
  MsbLayout,
  PositionedBranch,
  SubstationLayout,
} from '../utils/sldLayout';
import { ensureProjectSubstations } from '../utils/treeHelpers';
import { SelectionTarget } from './DistributionTree';

interface SldCanvasProps {
  project: Project;
  calc: SystemCalculationResult;
  selection: SelectionTarget;
  onSelectTarget: (target: SelectionTarget) => void;
  onUpdateProject?: (updater: (prev: Project) => Project) => void;
  onExportCad?: (filterSubstationId: string) => void;
  onOpenCadTemplateModal?: () => void;
  hasCustomCadTemplate?: boolean;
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

export function SldCanvas({
  project,
  calc,
  selection,
  onSelectTarget,
  onUpdateProject,
  onExportCad,
  onOpenCadTemplateModal,
  hasCustomCadTemplate,
  printMode = false,
  svgId,
}: SldCanvasProps) {
  const [zoom, setZoom] = useState(0.9);
  const [pan, setPan] = useState({ x: 24, y: 20 });
  const [dragging, setDragging] = useState(false);
  const dragStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 });
  const [subFilter, setSubFilter] = useState<string>('ALL');
  const [layers, setLayers] = useState<SldLayers>({
    power: true,
    cable: true,
    shortCircuit: true,
    breaker: true,
  });

  const substations = ensureProjectSubstations(project);
  const activeFilterId =
    !printMode && subFilter !== 'ALL' && substations.some((s) => s.id === subFilter)
      ? subFilter
      : 'ALL';

  const layout = useMemo(
    () => computeSldLayout(project, calc, activeFilterId),
    [project, calc, activeFilterId]
  );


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
    const factor = e.deltaY < 0 ? 1.08 : 0.92;
    setZoom((z) => Math.min(1.8, Math.max(0.35, Number((z * factor).toFixed(2)))));
  };

  const resetView = () => {
    setZoom(layout.subLayouts.length > 1 ? 0.65 : 0.9);
    setPan({ x: 20, y: 18 });
  };

  /** Ký hiệu CB chuẩn IEC 60617 */
  const renderBreakerSymbol = (
    x: number,
    y: number,
    inA: number,
    icuKa: number,
    type: string,
    selected: boolean,
    status: CheckStatus,
    modelHint?: string,
    /** Dòng rò IΔn (mA) — có giá trị = RCBO / MCCB-RCD */
    rcdMa?: number
  ) => {
    const stroke = selected ? '#B91C1C' : getStatusStroke(status);
    const rcd = rcdMa ? rcdSymbolShape(22) : undefined;
    return (
      <g>
        <line x1={x} y1={y - 18} x2={x} y2={y - 8} stroke={stroke} strokeWidth={2} />
        {rcd ? (
          <>
            {rcd.strokes.map((s, i) => (
              <polyline key={i} points={rcdSvgPoints(s, x, y - 8)} fill="none" stroke={stroke} strokeWidth={1.5} />
            ))}
            <polygon points={rcdSvgPoints(rcd.arrow, x, y - 8)} fill={stroke} />
            <polygon points={rcdSvgPoints(rcd.ring, x, y - 8)} fill="none" stroke={stroke} strokeWidth={1.5} />
            <line x1={x} y1={y + 14} x2={x} y2={y + 18} stroke={stroke} strokeWidth={2} />
          </>
        ) : (
          <>
            <line x1={x - 6} y1={y - 10} x2={x} y2={y + 8} stroke={stroke} strokeWidth={2} />
            <line x1={x} y1={y + 8} x2={x} y2={y + 18} stroke={stroke} strokeWidth={2} />
            <line x1={x - 4} y1={y - 12} x2={x + 4} y2={y - 4} stroke={stroke} strokeWidth={1.6} />
            <line x1={x + 4} y1={y - 12} x2={x - 4} y2={y - 4} stroke={stroke} strokeWidth={1.6} />
          </>
        )}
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
              {type} {inA}A
            </text>
            <text
              x={0}
              y={12}
              fontSize={8.8}
              fill="#64748B"
              fontFamily="Plus Jakarta Sans, sans-serif"
            >
              {icuKa}kA{rcdMa ? ` ${rcdMa}mA` : ''}{modelHint ? ` · ${modelHint}` : ''}
            </text>
          </g>
        )}
      </g>
    );
  };

  /** Nhãn cáp MPĐ (2 dòng): tiết diện + L / Iz / ΔU, căn trái (đặt bên phải đường cáp). */
  const renderGenCableLabel = (
    x: number,
    y: number,
    label: string,
    lengthM: number,
    res: { correctedAmpacityA: number; segmentDropPercent: number; status: CheckStatus } | undefined
  ) => {
    const anchor = 'start';
    if (!layers.cable || !label) return null;
    return (
      <g>
        <text
          x={x}
          y={y}
          textAnchor={anchor}
          fontSize={9.5}
          fontWeight={600}
          fill={res && res.status === 'FAIL' ? '#DC2626' : '#334155'}
          fontFamily="JetBrains Mono, monospace"
        >
          {label}
        </text>
        <text
          x={x}
          y={y + 12}
          textAnchor={anchor}
          fontSize={8.8}
          fill="#64748B"
          fontFamily="JetBrains Mono, monospace"
        >
          L={lengthM}m{res ? ` · Iz=${res.correctedAmpacityA}A · ΔU=${res.segmentDropPercent}%` : ''}
        </text>
      </g>
    );
  };

  /** Ký hiệu nối đất PE tại đầu thanh cái tủ */
  const renderPeSymbol = (x: number, busY: number) => (
    <g stroke="#15803D" strokeWidth={1.6}>
      <line x1={x} y1={busY} x2={x} y2={busY + 12} />
      <line x1={x - 8} y1={busY + 12} x2={x + 8} y2={busY + 12} />
      <line x1={x - 5} y1={busY + 16} x2={x + 5} y2={busY + 16} />
      <line x1={x - 2} y1={busY + 20} x2={x + 2} y2={busY + 20} />
      <text
        x={x}
        y={busY + 32}
        textAnchor="middle"
        fontSize={9}
        fontWeight={600}
        fill="#15803D"
        stroke="none"
        fontFamily="JetBrains Mono, monospace"
      >
        PE
      </text>
    </g>
  );

  /** Vẽ nhánh DB hoặc Phụ tải đệ quy */
  const renderBranch = (
    branch: PositionedBranch,
    genEnabledInMsb: boolean,
    feederNo?: number
  ) => {
    const { node, x, parentBusY } = branch;
    const res = calc.nodesById[node.id];
    if (!res) return null;

    const isSelected = selection.type === 'NODE' && selection.nodeId === node.id;
    const stroke = isSelected ? '#B91C1C' : getStatusStroke(res.status);
    const badge = getStatusBadgeFill(res.status);
    const isPriority =
      genEnabledInMsb && isPriorityNode(node);

    const breakerY = parentBusY + 46;
    const cableTopY = breakerY + 18;
    const cableBottomY = isSubPanelKind(node.kind) ? parentBusY + 205 : parentBusY + 200;
    // Chữ cáp viết dọc theo tuyến (đọc từ dưới lên), đặt bên phải đường cáp
    const upsOnFeeder = isSubPanelKind(node.kind) && !!res.ups?.enabled;
    const cableTextX = upsOnFeeder ? x + 78 : x + 14;
    const cableTextMidY = upsOnFeeder
      ? (cableTopY + cableBottomY - 58) / 2
      : (cableTopY + cableBottomY) / 2;
    const brandShort = res.breakerBrandLabel.split(' ')[0];

    const hasChildren = branch.children.length > 0;
    const childMinX = hasChildren
      ? Math.min(...branch.children.map((c) => c.x)) - 40
      : x - 65;
    const childMaxX = hasChildren
      ? Math.max(...branch.children.map((c) => c.x)) + 40
      : x + 65;

    return (
      <g key={node.id}>
        {feederNo !== undefined && (
          <text
            x={x - 7}
            y={parentBusY + 16}
            textAnchor="end"
            fontSize={10}
            fontWeight={600}
            fill="#475569"
            fontFamily="JetBrains Mono, monospace"
          >
            {feederNo}
          </text>
        )}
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
            breakerTypeText(res),
            isSelected,
            res.status,
            brandShort,
            res.rcd?.idnMa
          )}

          <line
            x1={x}
            y1={cableTopY}
            x2={x}
            y2={cableBottomY}
            stroke={stroke}
            strokeWidth={isSubPanelKind(node.kind) ? 2.5 : 1.75}
          />

          {layers.cable && !res.isSpare && (
            <g
              transform={`translate(${cableTextX}, ${cableTextMidY}) rotate(-90)`}
              fontFamily="JetBrains Mono, monospace"
            >
              <text x={0} y={0} textAnchor="middle" fontSize={9.5} fill={cableTextFill(res, '#334155')}>
                {res.cableLabel}
              </text>
              <text x={0} y={12} textAnchor="middle" fontSize={9} fill={cableTextFill(res, '#64748B')}>
                PE {res.peSectionMm2} · L={node.cable.lengthM}m · Iz={res.correctedAmpacityA}A
              </text>
              {res.raceway.kind !== 'NONE' && (
                <text
                  x={0}
                  y={23}
                  textAnchor="middle"
                  fontSize={8.5}
                  fill={
                    res.raceway.status === 'FAIL'
                      ? '#DC2626'
                      : res.raceway.status === 'WARNING'
                        ? '#B45309'
                        : '#0F766E'
                  }
                >
                  {res.raceway.shortLabel} ({res.raceway.fillPercent}%)
                </text>
              )}
            </g>
          )}
          {isSubPanelKind(node.kind) && res.ups?.enabled && (
            <g>
              {/* Inline IEC Online UPS block + Bypass on feeder */}
              <rect
                x={x - 68}
                y={cableBottomY - 58}
                width={136}
                height={48}
                rx={4}
                fill={isSelected ? '#FEF2F2' : '#EFF6FF'}
                stroke={
                  res.ups.status === 'FAIL'
                    ? '#DC2626'
                    : res.ups.status === 'WARNING'
                      ? '#D97706'
                      : '#1D4ED8'
                }
                strokeWidth={1.4}
              />
              {/* IEC AC/DC | DC/AC converter box */}
              <rect
                x={x - 60}
                y={cableBottomY - 48}
                width={26}
                height={22}
                rx={2}
                fill="#FFFFFF"
                stroke="#1D4ED8"
                strokeWidth={1.2}
              />
              <line
                x1={x - 60}
                y1={cableBottomY - 26}
                x2={x - 34}
                y2={cableBottomY - 48}
                stroke="#1D4ED8"
                strokeWidth={1}
              />
              <text
                x={x - 53}
                y={cableBottomY - 39}
                textAnchor="middle"
                fontSize={7.5}
                fontWeight={700}
                fill="#1D4ED8"
                fontFamily="JetBrains Mono, monospace"
              >
                ~
              </text>
              <text
                x={x - 41}
                y={cableBottomY - 29}
                textAnchor="middle"
                fontSize={7.5}
                fontWeight={700}
                fill="#1D4ED8"
                fontFamily="JetBrains Mono, monospace"
              >
                =
              </text>
              {/* Battery icon under converter */}
              <line
                x1={x - 53}
                y1={cableBottomY - 19}
                x2={x - 41}
                y2={cableBottomY - 19}
                stroke="#1E3A8A"
                strokeWidth={1.6}
              />
              <line
                x1={x - 50}
                y1={cableBottomY - 15}
                x2={x - 44}
                y2={cableBottomY - 15}
                stroke="#1E3A8A"
                strokeWidth={1.6}
              />
              {/* Maintenance bypass dashed line */}
              {res.ups.hasMaintenanceBypass && (
                <path
                  d={`M ${x} ${cableBottomY - 62} L ${x + 60} ${cableBottomY - 62} L ${x + 60} ${cableBottomY - 4} L ${x} ${cableBottomY - 4}`}
                  fill="none"
                  stroke="#64748B"
                  strokeWidth={1}
                  strokeDasharray="3 2"
                />
              )}
              <text
                x={x - 28}
                y={cableBottomY - 43}
                fontSize={9}
                fontWeight={700}
                fill="#1E3A8A"
                fontFamily="JetBrains Mono, monospace"
              >
                {res.ups.label}
              </text>
              <text
                x={x - 28}
                y={cableBottomY - 30}
                fontSize={8.5}
                fill="#1E293B"
                fontFamily="JetBrains Mono, monospace"
              >
                Tải {res.ups.loadingPercent}% · {res.ups.redundancy === 'N_PLUS_1' ? 'N+1' : 'N'}
              </text>
              <text
                x={x - 28}
                y={cableBottomY - 17}
                fontSize={8}
                fill="#475569"
                fontFamily="JetBrains Mono, monospace"
              >
                Iin={res.ups.inputCurrentWithChargeA}A · {res.ups.batteryBankAh}Ah
              </text>
            </g>
          )}

          {isSubPanelKind(node.kind) ? (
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
                y2={parentBusY + 270}
                stroke="#0F172A"
                strokeWidth={2.5}
              />
              <line
                x1={childMinX}
                y1={parentBusY + 270}
                x2={childMaxX}
                y2={parentBusY + 270}
                stroke="#0F172A"
                strokeWidth={4}
                strokeLinecap="round"
              />
              {renderPeSymbol(childMinX + 10, parentBusY + 270)}
            </g>
          ) : (
            <g transform={`translate(${x}, ${cableBottomY})`}>
              {node.category === 'MOTOR' || node.category === 'FIRE_PUMP' || node.category === 'SMOKE_FAN' ? (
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
                    points="-12,0 12,0 0,22"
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
                height={74}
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

        {branch.children.map((ch, i) => renderBranch(ch, genEnabledInMsb, i + 1))}
      </g>
    );
  };

  /** Vẽ phần Nguồn dự phòng (MPĐ + Tủ hòa + ATS) cho 1 tủ MSB */
  const renderMsbGeneratorAndAts = (
    subLayout: SubstationLayout,
    mLayout: MsbLayout,
    isSingleMsbSub: boolean
  ) => {
    const { msbUnit, msbCalc, normalInX, atsX, syncCenterX, genSpacing, syncSpan } = mLayout;
    const genCalc = msbCalc.generator;
    const gen = msbUnit.generator;
    const trCalc = subLayout.subCalc.transformer;
    const feeder = msbCalc.feederResult;

    const genSelected =
      selection.type === 'GENERATOR' &&
      selection.substationId === subLayout.sub.id &&
      selection.msbId === msbUnit.id;
    const msbSelected =
      selection.type === 'NODE' && selection.nodeId === msbUnit.rootMsb.id;

    // Tọa độ Y động theo chế độ 1 MSB vs nhiều MSB trên cùng 1 MBA
    const startY = isSingleMsbSub ? 202 : layout.secBusY;
    const feederCbY = isSingleMsbSub ? 262 : 284;
    const elbowY = isSingleMsbSub ? 312 : 332;
    const atsTopY = isSingleMsbSub ? 340 : 458;
    const genCardY = isSingleMsbSub ? 130 : 326;
    const genMultiCardY = isSingleMsbSub ? 82 : 278;
    const genMultiCbY = isSingleMsbSub ? 164 : 348;
    const genSyncBusY = isSingleMsbSub ? 216 : 386;
    const genSyncCbY = isSingleMsbSub ? 270 : 422;

    if (!genCalc.enabled) {
      return (
        <>
          <line
            x1={normalInX}
            y1={startY}
            x2={normalInX}
            y2={feederCbY - 18}
            stroke="#0F172A"
            strokeWidth={3}
          />
          {layers.cable && (
            <g>
              <text
                x={normalInX + 12}
                y={startY + 22}
                fontSize={9.5}
                fill="#334155"
                fontFamily="JetBrains Mono, monospace"
              >
                {feeder.cableLabel} (L=
                {isSingleMsbSub
                  ? subLayout.sub.transformer.feederCable.lengthM
                  : msbUnit.rootMsb.cable.lengthM}
                m)
              </text>
              <text
                x={normalInX + 12}
                y={startY + 34}
                fontSize={9}
                fill="#0F766E"
                fontFamily="JetBrains Mono, monospace"
              >
                {feeder.raceway.shortLabel}
                {feeder.raceway.kind !== 'NONE' ? ` (${feeder.raceway.fillPercent}%)` : ''}
              </text>
            </g>
          )}
          <g
            data-sld-node="true"
            className="cursor-pointer"
            onClick={() => onSelectTarget({ type: 'NODE', nodeId: msbUnit.rootMsb.id })}
          >
            {renderBreakerSymbol(
              normalInX,
              feederCbY,
              feeder.selectedBreakerInA,
              feeder.selectedBreakerIcuKa,
              breakerTypeText(feeder),
              msbSelected,
              feeder.status,
              `${feeder.breakerBrandLabel} · ${feeder.equipmentSeries}`
            )}
          </g>
          <line
            x1={normalInX}
            y1={feederCbY + 18}
            x2={normalInX}
            y2={layout.msbBusY}
            stroke="#0F172A"
            strokeWidth={3}
          />
        </>
      );
    }

    // Chế độ 2 nguồn: Lưới + Máy phát điện -> ATS -> Thanh cái MSB
    return (
      <>
        <line
          x1={normalInX}
          y1={startY}
          x2={normalInX}
          y2={feederCbY - 18}
          stroke="#0F172A"
          strokeWidth={2.5}
        />
        {layers.cable && (
          <text
            x={normalInX - 115}
            y={startY + 22}
            fontSize={9}
            fill="#475569"
            fontFamily="JetBrains Mono, monospace"
          >
            {feeder.cableLabel}
          </text>
        )}
        <g
          data-sld-node="true"
          className="cursor-pointer"
          onClick={() => onSelectTarget({ type: 'NODE', nodeId: msbUnit.rootMsb.id })}
        >
          {renderBreakerSymbol(
            normalInX,
            feederCbY,
            feeder.selectedBreakerInA,
            feeder.selectedBreakerIcuKa,
            breakerTypeText(feeder),
            msbSelected,
            feeder.status
          )}
        </g>
        <polyline
          points={`${normalInX},${feederCbY + 18} ${normalInX},${elbowY} ${atsX - 65},${elbowY} ${atsX - 65},${atsTopY}`}
          fill="none"
          stroke="#0F172A"
          strokeWidth={2.5}
        />

        {!genCalc.requiresSyncPanel ? (
          <g>
            <g
              data-sld-node="true"
              className="cursor-pointer"
              transform={`translate(${syncCenterX}, ${genCardY})`}
              onClick={() =>
                onSelectTarget({
                  type: 'GENERATOR',
                  substationId: subLayout.sub.id,
                  msbId: msbUnit.id,
                })
              }
            >
              <rect
                x={-108}
                y={-28}
                width={216}
                height={96}
                rx={6}
                fill={genSelected ? '#FEF2F2' : '#FFFFFF'}
                stroke={genSelected ? '#B91C1C' : getStatusStroke(genCalc.status)}
                strokeWidth={genSelected ? 2 : 1.2}
              />
              <circle
                cx={-60}
                cy={20}
                r={21}
                fill="#FFFFFF"
                stroke="#B91C1C"
                strokeWidth={2}
              />
              <text
                x={-60}
                y={19}
                textAnchor="middle"
                fontSize={12.5}
                fontWeight={800}
                fill="#B91C1C"
                fontFamily="JetBrains Mono, monospace"
              >
                G1
              </text>
              <text
                x={-60}
                y={32}
                textAnchor="middle"
                fontSize={9.5}
                fill="#475569"
                fontFamily="JetBrains Mono, monospace"
              >
                3~
              </text>
              <text
                x={-30}
                y={-3}
                fontSize={11}
                fontWeight={700}
                fill="#0F172A"
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                MPĐ {genCalc.unitKva} kVA
              </text>
              <text
                x={-30}
                y={13}
                fontSize={9.5}
                fill="#334155"
                fontFamily="JetBrains Mono, monospace"
              >
                400V · cosφ {gen.powerFactor}
              </text>
              <text
                x={-30}
                y={27}
                fontSize={9.5}
                fontWeight={600}
                fill={genCalc.loadingPercent > 100 ? '#DC2626' : '#0F172A'}
                fontFamily="JetBrains Mono, monospace"
              >
                Tải {genCalc.loadingPercent}% · In={genCalc.ratedCurrentPerUnitA}A
              </text>
              <text
                x={-30}
                y={41}
                fontSize={9.5}
                fill="#475569"
                fontFamily="JetBrains Mono, monospace"
              >
                Ik3={genCalc.ik3TotalKa}kA · X''d={gen.xdPrimePercent}%
              </text>
              <text
                x={-30}
                y={55}
                fontSize={9}
                fill="#B91C1C"
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                {gen.operationMode === 'ALL_LOADS'
                  ? 'Cấp 100% tải'
                  : `Ưu tiên (${genCalc.requiredKva}kVA)`}
              </text>
            </g>

            <line
              x1={syncCenterX}
              y1={genCardY + 68}
              x2={syncCenterX}
              y2={genCardY + 86}
              stroke="#B91C1C"
              strokeWidth={2.5}
            />
            <g
              data-sld-node="true"
              className="cursor-pointer"
              onClick={() =>
                onSelectTarget({
                  type: 'GENERATOR',
                  substationId: subLayout.sub.id,
                  msbId: msbUnit.id,
                })
              }
            >
              {renderBreakerSymbol(
                syncCenterX,
                genCardY + 104,
                genCalc.unitBreakerInA,
                genCalc.unitBreakerIcuKa,
                genCalc.unitBreakerType,
                genSelected,
                genCalc.status
              )}
            </g>
            {renderGenCableLabel(
              syncCenterX + 12,
              genCardY + 125,
              genCalc.unitCableLabel,
              genCalc.unitCableLengthM,
              genCalc.unitCable
            )}
            <polyline
              points={`${syncCenterX},${genCardY + 122} ${syncCenterX},${atsTopY - 22} ${atsX + 65},${atsTopY - 22} ${atsX + 65},${atsTopY}`}
              fill="none"
              stroke="#B91C1C"
              strokeWidth={2.5}
            />
          </g>
        ) : (
          <g>
            {Array.from({ length: genCalc.unitCount }).map((_, idx) => {
              const gx = syncCenterX - syncSpan / 2 + idx * genSpacing;
              return (
                <g key={idx}>
                  <g
                    data-sld-node="true"
                    className="cursor-pointer"
                    transform={`translate(${gx}, ${genMultiCardY})`}
                    onClick={() =>
                      onSelectTarget({
                        type: 'GENERATOR',
                        substationId: subLayout.sub.id,
                        msbId: msbUnit.id,
                      })
                    }
                  >
                    <rect
                      x={-60}
                      y={-28}
                      width={120}
                      height={70}
                      rx={5}
                      fill={genSelected ? '#FEF2F2' : '#FFFFFF'}
                      stroke={genSelected ? '#B91C1C' : getStatusStroke(genCalc.status)}
                      strokeWidth={genSelected ? 2 : 1.2}
                    />
                    <circle
                      cx={-34}
                      cy={6}
                      r={15}
                      fill="#FFFFFF"
                      stroke="#B91C1C"
                      strokeWidth={1.8}
                    />
                    <text
                      x={-34}
                      y={10}
                      textAnchor="middle"
                      fontSize={10}
                      fontWeight={800}
                      fill="#B91C1C"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      G{idx + 1}
                    </text>
                    <text
                      x={-11}
                      y={-6}
                      fontSize={10}
                      fontWeight={700}
                      fill="#0F172A"
                      fontFamily="Plus Jakarta Sans, sans-serif"
                    >
                      {genCalc.unitKva} kVA
                    </text>
                    <text
                      x={-11}
                      y={9}
                      fontSize={9}
                      fill="#334155"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      In={genCalc.ratedCurrentPerUnitA}A
                    </text>
                    <text
                      x={-11}
                      y={23}
                      fontSize={9}
                      fill="#475569"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      Ik={genCalc.ik3PerUnitKa}kA
                    </text>
                  </g>

                  <line
                    x1={gx}
                    y1={genMultiCardY + 42}
                    x2={gx}
                    y2={genMultiCbY - 18}
                    stroke="#B91C1C"
                    strokeWidth={2}
                  />
                  <g
                    data-sld-node="true"
                    className="cursor-pointer"
                    onClick={() =>
                      onSelectTarget({
                        type: 'GENERATOR',
                        substationId: subLayout.sub.id,
                        msbId: msbUnit.id,
                      })
                    }
                  >
                    {renderBreakerSymbol(
                      gx,
                      genMultiCbY,
                      genCalc.unitBreakerInA,
                      genCalc.unitBreakerIcuKa,
                      genCalc.unitBreakerType,
                      genSelected,
                      genCalc.status
                    )}
                  </g>
                  <line
                    x1={gx}
                    y1={genMultiCbY + 18}
                    x2={gx}
                    y2={genSyncBusY}
                    stroke="#B91C1C"
                    strokeWidth={2}
                  />
                </g>
              );
            })}

            <g
              data-sld-node="true"
              className="cursor-pointer"
              onClick={() =>
                onSelectTarget({
                  type: 'GENERATOR',
                  substationId: subLayout.sub.id,
                  msbId: msbUnit.id,
                })
              }
            >
              <line
                x1={syncCenterX - syncSpan / 2 - 48}
                y1={genSyncBusY}
                x2={syncCenterX + syncSpan / 2 + 48}
                y2={genSyncBusY}
                stroke="#B91C1C"
                strokeWidth={5}
                strokeLinecap="round"
              />
              <rect
                x={syncCenterX - 130}
                y={genSyncBusY + 5}
                width={260}
                height={20}
                rx={3}
                fill={genSelected ? '#FEF2F2' : '#FFFFFF'}
                stroke="#B91C1C"
                strokeWidth={1}
              />
              <text
                x={syncCenterX}
                y={genSyncBusY + 18}
                textAnchor="middle"
                fontSize={9}
                fontWeight={700}
                fill="#B91C1C"
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                TỦ HÒA {genCalc.syncPanelCode} · {genCalc.unitCount}×{genCalc.unitKva}={genCalc.totalGenKva}kVA
              </text>
            </g>
            {/* Cáp mỗi tổ MPĐ → tủ hòa (giống nhau cho mọi tổ): ghi 1 lần bên phải tủ hòa */}
            {renderGenCableLabel(
              syncCenterX + Math.max(syncSpan / 2 + 56, 142),
              genSyncBusY + 4,
              `Cáp mỗi tổ: ${genCalc.unitCableLabel}`,
              genCalc.unitCableLengthM,
              genCalc.unitCable
            )}
            {renderGenCableLabel(
              syncCenterX + 12,
              genSyncCbY + 21,
              genCalc.syncCableLabel,
              genCalc.syncCableLengthM,
              genCalc.syncCable
            )}

            <g
              data-sld-node="true"
              className="cursor-pointer"
              onClick={() =>
                onSelectTarget({
                  type: 'GENERATOR',
                  substationId: subLayout.sub.id,
                  msbId: msbUnit.id,
                })
              }
            >
              {renderBreakerSymbol(
                syncCenterX,
                genSyncCbY,
                genCalc.syncBreakerInA,
                genCalc.syncBreakerIcuKa,
                genCalc.syncBreakerType,
                genSelected,
                genCalc.status
              )}
            </g>
            <polyline
              points={`${syncCenterX},${genSyncCbY + 18} ${syncCenterX},${atsTopY - 14} ${atsX + 65},${atsTopY - 14} ${atsX + 65},${atsTopY}`}
              fill="none"
              stroke="#B91C1C"
              strokeWidth={2.5}
            />
          </g>
        )}

        {/* ATS Box */}
        <g
          data-sld-node="true"
          className="cursor-pointer"
          onClick={() =>
            onSelectTarget({
              type: 'GENERATOR',
              substationId: subLayout.sub.id,
              msbId: msbUnit.id,
            })
          }
        >
          <rect
            x={atsX - 108}
            y={atsTopY}
            width={216}
            height={54}
            rx={5}
            fill={genSelected ? '#FEF2F2' : '#FFFFFF'}
            stroke={genSelected ? '#B91C1C' : '#334155'}
            strokeWidth={genSelected ? 2 : 1.6}
          />
          <text
            x={atsX}
            y={atsTopY + 17}
            textAnchor="middle"
            fontSize={10.5}
            fontWeight={800}
            fill="#0F172A"
            fontFamily="Plus Jakarta Sans, sans-serif"
          >
            {genCalc.atsLabel}
          </text>
          <text
            x={atsX}
            y={atsTopY + 32}
            textAnchor="middle"
            fontSize={9}
            fontWeight={600}
            fill="#B91C1C"
            fontFamily="JetBrains Mono, monospace"
          >
            LƯỚI ⇄ MÁY PHÁT ({msbUnit.rootMsb.code})
          </text>
          <text
            x={atsX}
            y={atsTopY + 45}
            textAnchor="middle"
            fontSize={8.5}
            fill="#475569"
            fontFamily="JetBrains Mono, monospace"
          >
            Ik3 MBA={trCalc.ik3SecondaryKa}kA · MPĐ={genCalc.ik3TotalKa}kA
          </text>
        </g>

        <line
          x1={atsX}
          y1={atsTopY + 54}
          x2={atsX}
          y2={layout.msbBusY}
          stroke="#0F172A"
          strokeWidth={3.5}
        />
      </>
    );
  };

  return (
    <div className="relative w-full h-full flex flex-col bg-slate-50 overflow-hidden">
      {/* Toolbar HUD */}
      {!printMode && (
        <div className="no-print px-4 py-2 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
            {substations.length > 1 && (
              <>
                <select
                  value={activeFilterId}
                  onChange={(e) => setSubFilter(e.target.value)}
                  className="px-2 py-1 text-xs font-semibold text-slate-800 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
                >
                  <option value="ALL">
                    Tất cả Trạm BA ({substations.length} TBA)
                  </option>
                  {substations.map((s) => (
                    <option key={s.id} value={s.id}>
                      Chỉ xem {s.code} ({s.transformer.kva}kVA)
                    </option>
                  ))}
                </select>
                {onUpdateProject && (
                  <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium text-red-800">
                    <input
                      type="checkbox"
                      checked={!!project.busCouplerEnabled}
                      onChange={(e) =>
                        onUpdateProject((p) => ({
                          ...p,
                          busCouplerEnabled: e.target.checked,
                        }))
                      }
                      className="rounded border-slate-300 text-red-700"
                    />
                    <span>ACB Liên lạc thanh cái (N.O.)</span>
                  </label>
                )}
                <span aria-hidden="true" className="text-slate-300">
                  |
                </span>
              </>
            )}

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
              onClick={() => setZoom((z) => Math.max(0.35, Number((z - 0.1).toFixed(2))))}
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
            {onOpenCadTemplateModal && (
              <button
                type="button"
                onClick={onOpenCadTemplateModal}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border transition-colors ${
                  hasCustomCadTemplate
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                    : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
                }`}
                title="Nạp file khung tên AutoCAD (.dwg / .dxf) từ máy tính để áp dụng khi xuất CAD"
              >
                <FileUp className="w-3.5 h-3.5" />
                <span>Khung tên DWG</span>
                {hasCustomCadTemplate && (
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 shrink-0" />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (onExportCad) {
                  onExportCad(activeFilterId);
                } else {
                  exportSldToDxf(project, calc, activeFilterId);
                }
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded transition-colors"
              title="Xuất bản vẽ sơ đồ đơn tuyến AutoCAD (.dxf — mở trực tiếp bằng AutoCAD để chỉnh sửa hoặc lưu .dwg)"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Xuất CAD (.dxf)</span>
            </button>
          </div>
        </div>
      )}

      {/* Interactive SVG Viewport */}
      <div
        className={`flex-1 overflow-hidden relative ${
          printMode
            ? 'bg-white'
            : `sld-interactive-viewport ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`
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
          className={`select-none ${printMode ? '' : 'sld-interactive-svg'}`}
        >
          <g
            transform={
              printMode
                ? undefined
                : `translate(${pan.x}, ${pan.y}) scale(${zoom})`
            }
          >
            {layout.subLayouts.map((subLayout, sIdx) => {
              const { sub, subCalc, transformerX, secBusLeft, secBusRight, msbs } = subLayout;
              const isSingleMsbSub = msbs.length === 1;
              const trSelected =
                selection.type === 'TRANSFORMER' && selection.substationId === sub.id;

              return (
                <g key={sub.id}>
                  {/* 1. Lưới Trung thế 22kV & Tủ RMU */}
                  <g transform={`translate(${transformerX}, 24)`}>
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
                      fontSize={10.5}
                      fontWeight={700}
                      fill="#991B1B"
                      fontFamily="Plus Jakarta Sans, sans-serif"
                    >
                      {sub.code} · Lưới 22kV (SkQ = {sub.transformer.gridShortCircuitMva} MVA)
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
                    transform={`translate(${transformerX}, 130)`}
                    onClick={() =>
                      onSelectTarget({ type: 'TRANSFORMER', substationId: sub.id })
                    }
                  >
                    <rect
                      x={-122}
                      y={-28}
                      width={244}
                      height={100}
                      rx={6}
                      fill={trSelected ? '#FEF2F2' : '#FFFFFF'}
                      stroke={
                        trSelected ? '#B91C1C' : getStatusStroke(subCalc.transformer.status)
                      }
                      strokeWidth={trSelected ? 2 : 1.2}
                    />
                    <circle cx={-66} cy={12} r={17} fill="none" stroke="#B91C1C" strokeWidth={2} />
                    <circle cx={-66} cy={32} r={17} fill="none" stroke="#0F172A" strokeWidth={2} />
                    <text x={-66} y={16} textAnchor="middle" fontSize={9} fontWeight={700} fill="#B91C1C">
                      Δ
                    </text>
                    <text x={-66} y={36} textAnchor="middle" fontSize={9} fontWeight={700} fill="#0F172A">
                      Yn
                    </text>

                    <text
                      x={-38}
                      y={-2}
                      fontSize={11}
                      fontWeight={700}
                      fill="#0F172A"
                      fontFamily="Plus Jakarta Sans, sans-serif"
                    >
                      {sub.code} · {sub.transformer.kva} kVA
                    </text>
                    <text
                      x={-38}
                      y={14}
                      fontSize={9.8}
                      fill="#334155"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      22/0.4kV · uk={sub.transformer.ukPercent}%
                    </text>
                    <text
                      x={-38}
                      y={29}
                      fontSize={9.8}
                      fontWeight={600}
                      fill={
                        subCalc.transformer.loadingPercentAfter > 100
                          ? '#DC2626'
                          : '#0F172A'
                      }
                      fontFamily="JetBrains Mono, monospace"
                    >
                      Tải {subCalc.transformer.loadingPercentAfter}% · In=
                      {subCalc.transformer.ratedCurrentA}A
                    </text>
                    <text
                      x={-38}
                      y={44}
                      fontSize={9.5}
                      fill="#475569"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      Ik3={subCalc.transformer.ik3SecondaryKa}kA · ipk=
                      {subCalc.transformer.ipkSecondaryKa}kA
                    </text>
                    <text
                      x={-38}
                      y={58}
                      fontSize={9.3}
                      fill="#B91C1C"
                      fontFamily="Plus Jakarta Sans, sans-serif"
                    >
                      cos φ sau bù: {subCalc.transformer.cosPhiAfter} ({sub.msbs.length} MSB)
                    </text>
                  </g>

                  {/* Nếu 1 trạm cấp >= 2 tủ MSB: Thanh cái phân phối đầu cực 0.4kV MBA */}
                  {!isSingleMsbSub && (
                    <g>
                      <line
                        x1={transformerX}
                        y1={202}
                        x2={transformerX}
                        y2={layout.secBusY}
                        stroke="#0F172A"
                        strokeWidth={3.5}
                      />
                      <line
                        x1={secBusLeft}
                        y1={layout.secBusY}
                        x2={secBusRight}
                        y2={layout.secBusY}
                        stroke="#0F172A"
                        strokeWidth={5}
                        strokeLinecap="round"
                      />
                      <text
                        x={transformerX + 10}
                        y={layout.secBusY - 7}
                        fontSize={9}
                        fontWeight={600}
                        fill="#475569"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        BUS 0.4kV ({sub.code}) · I_tải=
                        {((subCalc.transformer.loadAfterKva * 1000) /
                          (Math.sqrt(3) * project.settings.voltageLineV)
                        ).toFixed(0)}
                        A / In={subCalc.transformer.ratedCurrentA}A
                      </text>
                    </g>
                  )}

                  {/* Các tủ tổng MSB thuộc Trạm BA này */}
                  {msbs.map((mLayout) => {
                    const { msbUnit, msbCalc, msbBusLeft, msbBusRight, capacitorX, topBranches } =
                      mLayout;
                    const msbNode = msbUnit.rootMsb;
                    const msbRes = msbCalc.feederResult;
                    const busbar = msbCalc.busbar;
                    const capCalc = msbCalc.capacitor;
                    const msbSelected =
                      selection.type === 'NODE' && selection.nodeId === msbNode.id;
                    const capSelected =
                      selection.type === 'CAPACITOR' &&
                      selection.substationId === sub.id &&
                      selection.msbId === msbUnit.id;
                    const msbCardW = Math.max(320, Math.min(410, msbBusRight - msbBusLeft));

                    return (
                      <g key={msbUnit.id}>
                        {renderMsbGeneratorAndAts(subLayout, mLayout, isSingleMsbSub)}

                        {/* Thanh cái tổng MSB */}
                        <g
                          data-sld-node="true"
                          className="cursor-pointer"
                          onClick={() =>
                            onSelectTarget({ type: 'NODE', nodeId: msbNode.id })
                          }
                        >
                          <line
                            x1={msbBusLeft}
                            y1={layout.msbBusY}
                            x2={msbBusRight}
                            y2={layout.msbBusY}
                            stroke={
                              msbSelected || busbar.status === 'FAIL'
                                ? '#B91C1C'
                                : busbar.status === 'WARNING'
                                  ? '#D97706'
                                  : '#0F172A'
                            }
                            strokeWidth={6}
                            strokeLinecap="round"
                          />
                          <rect
                            x={msbBusLeft}
                            y={layout.msbBusY - (msbRes.ups?.enabled ? 68 : 52)}
                            width={msbCardW}
                            height={msbRes.ups?.enabled ? 60 : 44}
                            rx={4}
                            fill={msbSelected ? '#FEF2F2' : '#FFFFFF'}
                            stroke={
                              msbSelected
                                ? '#B91C1C'
                                : busbar.status === 'FAIL'
                                  ? '#DC2626'
                                  : '#CBD5E1'
                            }
                            strokeWidth={msbSelected ? 1.5 : 1}
                          />
                          <text
                            x={msbBusLeft + 10}
                            y={layout.msbBusY - (msbRes.ups?.enabled ? 51 : 35)}
                            fontSize={10.2}
                            fontWeight={700}
                            fill="#0F172A"
                            fontFamily="Plus Jakarta Sans, sans-serif"
                          >
                            {msbNode.code}: {msbNode.name.slice(0, 16)} ·{' '}
                            <tspan fontFamily="JetBrains Mono, monospace" fontWeight={600}>
                              P={msbRes.activePowerKw}kW · Ik3={msbRes.ik3MaxKa}kA
                            </tspan>
                          </text>
                          <text
                            x={msbBusLeft + 10}
                            y={layout.msbBusY - (msbRes.ups?.enabled ? 34 : 18)}
                            fontSize={9.3}
                            fontWeight={600}
                            fill={
                              busbar.status === 'FAIL'
                                ? '#DC2626'
                                : busbar.status === 'WARNING'
                                  ? '#B45309'
                                  : '#B91C1C'
                            }
                            fontFamily="JetBrains Mono, monospace"
                          >
                            BUSBAR {busbar.material} {busbar.ratedCurrentA}A ({busbar.barSizeMm}) · Tải Ib=
                            {busbar.loadCurrentA}A ({busbar.loadingPercent}%)
                          </text>
                          {msbRes.ups?.enabled && (
                            <text
                              x={msbBusLeft + 10}
                              y={layout.msbBusY - 17}
                              fontSize={9}
                              fontWeight={700}
                              fill="#1D4ED8"
                              fontFamily="JetBrains Mono, monospace"
                            >
                              {msbRes.ups.label} ({msbRes.ups.redundancy === 'N_PLUS_1' ? 'N+1' : 'N'}) · Tải {msbRes.ups.loadingPercent}% · Iin={msbRes.ups.inputCurrentWithChargeA}A
                            </text>
                          )}
                        </g>

                        {/* Tủ bù cos phi của MSB này */}
                        {capCalc.enabled && (
                          <g
                            data-sld-node="true"
                            className="cursor-pointer"
                            onClick={() =>
                              onSelectTarget({
                                type: 'CAPACITOR',
                                substationId: sub.id,
                                msbId: msbUnit.id,
                              })
                            }
                          >
                            <line
                              x1={capacitorX}
                              y1={layout.msbBusY}
                              x2={capacitorX}
                              y2={layout.msbBusY + 28}
                              stroke="#0F172A"
                              strokeWidth={2}
                            />
                            {renderBreakerSymbol(
                              capacitorX,
                              layout.msbBusY + 46,
                              capCalc.breakerInA,
                              capCalc.breakerIcuKa,
                              'MCCB',
                              capSelected,
                              'PASS'
                            )}
                            <line
                              x1={capacitorX}
                              y1={layout.msbBusY + 64}
                              x2={capacitorX}
                              y2={layout.msbBusY + 100}
                              stroke="#0F172A"
                              strokeWidth={2}
                            />
                            <line
                              x1={capacitorX - 16}
                              y1={layout.msbBusY + 100}
                              x2={capacitorX + 16}
                              y2={layout.msbBusY + 100}
                              stroke="#0F172A"
                              strokeWidth={2.5}
                            />
                            <line
                              x1={capacitorX - 16}
                              y1={layout.msbBusY + 108}
                              x2={capacitorX + 16}
                              y2={layout.msbBusY + 108}
                              stroke="#0F172A"
                              strokeWidth={2.5}
                            />
                            <rect
                              x={capacitorX - 72}
                              y={layout.msbBusY + 120}
                              width={144}
                              height={62}
                              rx={4}
                              fill={capSelected ? '#FEF2F2' : '#FFFFFF'}
                              stroke={capSelected ? '#B91C1C' : '#CBD5E1'}
                              strokeWidth={capSelected ? 2 : 1}
                            />
                            <text
                              x={capacitorX}
                              y={layout.msbBusY + 137}
                              textAnchor="middle"
                              fontSize={10}
                              fontWeight={700}
                              fill="#0F172A"
                            >
                              TỦ BÙ {msbNode.code}
                            </text>
                            <text
                              x={capacitorX}
                              y={layout.msbBusY + 153}
                              textAnchor="middle"
                              fontSize={10}
                              fontWeight={600}
                              fill="#15803D"
                              fontFamily="JetBrains Mono, monospace"
                            >
                              {capCalc.recommendedSteps}×{capCalc.stepSizeKvar} ={' '}
                              {capCalc.installedKvar} kVAr
                            </text>
                            <text
                              x={capacitorX}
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

                        {/* Các nhánh DB & Tải xuất tuyến */}
                        {renderPeSymbol(msbBusLeft + 10, layout.msbBusY)}
                        {topBranches.map((branch, i) =>
                          renderBranch(branch, msbCalc.generator.enabled, i + 1)
                        )}

                        {/* ACB liên lạc giữa phân đoạn không ưu tiên (trái) và phân đoạn ưu tiên (phải) */}
                        {msbCalc.generator.enabled &&
                          msbCalc.generator.busCoupler &&
                          !msbCalc.generator.fireCoupler?.merged &&
                          (() => {
                            const bc = msbCalc.generator.busCoupler!;
                            const firstPrio = topBranches.findIndex((b) => isPriorityNode(b.node));
                            const y = layout.msbBusY;
                            const xc =
                              firstPrio < 0
                                ? (topBranches[topBranches.length - 1]?.x ?? msbBusLeft) + 40
                                : firstPrio === 0
                                  ? topBranches[0].x - 40
                                  : (topBranches[firstPrio - 1].x + topBranches[firstPrio].x) / 2;
                            return (
                              <g
                                data-sld-node="true"
                                className="cursor-pointer"
                                onClick={() =>
                                  onSelectTarget({ type: 'GENERATOR', substationId: sub.id, msbId: msbUnit.id })
                                }
                              >
                                <rect x={xc - 17} y={y - 5} width={34} height={10} fill="#FFFFFF" />
                                <circle cx={xc - 13} cy={y} r={3} fill="#FFFFFF" stroke="#0F172A" strokeWidth={1.4} />
                                <circle cx={xc + 13} cy={y} r={3} fill="#FFFFFF" stroke="#0F172A" strokeWidth={1.4} />
                                <path
                                  d={`M ${xc - 13} ${y - 3} Q ${xc} ${y - 16} ${xc + 13} ${y - 3}`}
                                  fill="none"
                                  stroke="#0F172A"
                                  strokeWidth={1.4}
                                />
                                <text
                                  x={xc}
                                  y={y - 30}
                                  textAnchor="middle"
                                  fontSize={9}
                                  fontWeight={700}
                                  fill="#B91C1C"
                                  fontFamily="JetBrains Mono, monospace"
                                >
                                  ACB liên lạc {bc.breakerInA}A
                                </text>
                                <text
                                  x={xc}
                                  y={y - 19}
                                  textAnchor="middle"
                                  fontSize={8}
                                  fill="#475569"
                                  fontFamily="JetBrains Mono, monospace"
                                >
                                  ◄ không ưu tiên · ưu tiên ►
                                </text>
                              </g>
                            );
                          })()}

                        {/* ACB.4: cắt phân đoạn ưu tiên khi báo cháy (giữa lộ PCCC và lộ chỉ có tải ưu tiên) */}
                        {msbCalc.generator.enabled &&
                          msbCalc.generator.fireCoupler &&
                          (() => {
                            const fc = msbCalc.generator.fireCoupler!;
                            const ids = new Set(fc.priorityLineIds);
                            // Gộp 1 ACB: ranh giới là lộ đầu tiên KHÔNG thuộc phân đoạn ưu tiên (lộ ưu tiên nằm trước)
                            const firstPo = fc.merged
                              ? topBranches.findIndex((b) => !ids.has(b.node.id))
                              : topBranches.findIndex((b) => ids.has(b.node.id));
                            if (firstPo < 0) return null;
                            const y = layout.msbBusY;
                            const xc =
                              firstPo === 0
                                ? topBranches[0].x - 40
                                : (topBranches[firstPo - 1].x + topBranches[firstPo].x) / 2;
                            return (
                              <g
                                data-sld-node="true"
                                className="cursor-pointer"
                                onClick={() =>
                                  onSelectTarget({ type: 'GENERATOR', substationId: sub.id, msbId: msbUnit.id })
                                }
                              >
                                <rect x={xc - 17} y={y - 5} width={34} height={10} fill="#FFFFFF" />
                                <circle cx={xc - 13} cy={y} r={3} fill="#FFFFFF" stroke="#0F172A" strokeWidth={1.4} />
                                <circle cx={xc + 13} cy={y} r={3} fill="#FFFFFF" stroke="#0F172A" strokeWidth={1.4} />
                                <path
                                  d={`M ${xc - 13} ${y - 3} Q ${xc} ${y - 16} ${xc + 13} ${y - 3}`}
                                  fill="none"
                                  stroke="#0F172A"
                                  strokeWidth={1.4}
                                />
                                <text
                                  x={xc}
                                  y={y - 30}
                                  textAnchor="middle"
                                  fontSize={9}
                                  fontWeight={700}
                                  fill="#B91C1C"
                                  fontFamily="JetBrains Mono, monospace"
                                >
                                  {fc.merged ? 'ACB.3' : 'ACB.4'} cắt khi cháy {fc.breakerInA}A
                                </text>
                                <text
                                  x={xc}
                                  y={y - 19}
                                  textAnchor="middle"
                                  fontSize={8}
                                  fill="#475569"
                                  fontFamily="JetBrains Mono, monospace"
                                >
                                  {fc.merged ? '◄ ưu tiên · PCCC ►' : '◄ PCCC · ưu tiên ►'}
                                </text>
                              </g>
                            );
                          })()}
                      </g>
                    );
                  })}

                  {/* Khóa liên động liên lạc thanh cái N.O. (Bus Coupler) giữa các trạm kề nhau */}
                  {project.busCouplerEnabled &&
                    sIdx < layout.subLayouts.length - 1 && (() => {
                      const nextSub = layout.subLayouts[sIdx + 1];
                      const xLeft = msbs[msbs.length - 1].msbBusRight;
                      const xRight = nextSub.msbs[0].msbBusLeft;
                      const midX = (xLeft + xRight) / 2;
                      const by = layout.msbBusY;
                      const tieInA = Math.max(
                        msbs[msbs.length - 1].msbCalc.feederResult.selectedBreakerInA,
                        nextSub.msbs[0].msbCalc.feederResult.selectedBreakerInA
                      );
                      return (
                        <g>
                          <line
                            x1={xLeft}
                            y1={by}
                            x2={midX - 14}
                            y2={by}
                            stroke="#B91C1C"
                            strokeWidth={3}
                            strokeDasharray="6 4"
                          />
                          <line
                            x1={midX + 14}
                            y1={by}
                            x2={xRight}
                            y2={by}
                            stroke="#B91C1C"
                            strokeWidth={3}
                            strokeDasharray="6 4"
                          />
                          {/* Biểu tượng ACB liên lạc thường mở (N.O.) */}
                          <rect
                            x={midX - 18}
                            y={by - 14}
                            width={36}
                            height={28}
                            rx={3}
                            fill="#FFFFFF"
                            stroke="#B91C1C"
                            strokeWidth={2}
                          />
                          <line
                            x1={midX - 10}
                            y1={by}
                            x2={midX + 8}
                            y2={by - 8}
                            stroke="#B91C1C"
                            strokeWidth={2}
                          />
                          <text
                            x={midX}
                            y={by - 22}
                            textAnchor="middle"
                            fontSize={9.5}
                            fontWeight={700}
                            fill="#B91C1C"
                            fontFamily="Plus Jakarta Sans, sans-serif"
                          >
                            ACB LIÊN LẠC (N.O.)
                          </text>
                          <text
                            x={midX}
                            y={by + 27}
                            textAnchor="middle"
                            fontSize={9}
                            fontWeight={600}
                            fill="#475569"
                            fontFamily="JetBrains Mono, monospace"
                          >
                            {tieInA}A · Khóa liên động
                          </text>
                        </g>
                      );
                    })()}
                </g>
              );
            })}
          </g>
        </svg>
      </div>
    </div>
  );
}
