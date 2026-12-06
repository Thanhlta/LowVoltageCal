import {
  ATS_RATINGS_A,
  BREAKER_BRAND_SHORT,
  BREAKER_ICU_KA,
  BREAKER_RATINGS_A,
  CABLE_TABLE,
  GENERATOR_RATINGS_KVA,
  getCableRowElectrical,
  getGroupingFactorK2,
  getTempFactorK1,
  getThermalConstantK,
  resolveEquipmentModel,
  TRANSFORMER_CATALOG,
} from '../data/standards';
import {
  BreakerBrand,
  BreakerCurve,
  BreakerInput,
  BreakerType,
  CableInput,
  CalculatedNodeResult,
  CapacitorCalculation,
  CheckIssue,
  CheckStatus,
  DistributionNode,
  GeneratorCalculation,
  GeneratorConfig,
  Project,
  SystemCalculationResult,
  TransformerCalculation,
} from '../types/electrical';

interface AggregatedLoad {
  installedKw: number;
  activeKw: number;
  reactiveKvar: number;
  apparentKva: number;
  cosPhi: number;
  designCurrentA: number;
  phaseCurrentsA: { L1: number; L2: number; L3: number };
}

function worstStatus(statuses: CheckStatus[]): CheckStatus {
  if (statuses.includes('FAIL')) return 'FAIL';
  if (statuses.includes('WARNING')) return 'WARNING';
  return 'PASS';
}

function pickStandardBreakerIn(designCurrentA: number): number {
  const target = Math.max(6, designCurrentA);
  for (const rating of BREAKER_RATINGS_A) {
    if (rating >= target) return rating;
  }
  return BREAKER_RATINGS_A[BREAKER_RATINGS_A.length - 1];
}

function pickStandardIcu(ik3Ka: number, breakerType: BreakerType): number {
  const minForType = breakerType === 'ACB' ? 50 : breakerType === 'MCCB' ? 25 : 6;
  const target = Math.max(minForType, ik3Ka * 1.05);
  for (const icu of BREAKER_ICU_KA) {
    if (icu >= target) return icu;
  }
  return BREAKER_ICU_KA[BREAKER_ICU_KA.length - 1];
}

function pickDefaultBreakerType(inA: number, kind: 'MSB' | 'DB' | 'LOAD'): BreakerType {
  if (kind === 'MSB' && inA >= 630) return 'ACB';
  if (inA >= 800) return 'ACB';
  if (inA > 63 || kind === 'DB' || kind === 'MSB') return 'MCCB';
  return 'MCB';
}

function pickStandardPeSection(phaseSectionMm2: number): number {
  const target = Math.max(16, phaseSectionMm2 / 2);
  const found = CABLE_TABLE.find((r) => r.sectionMm2 >= target);
  return found ? found.sectionMm2 : 240;
}

function formatCableLabel(
  cable: CableInput,
  sectionMm2: number,
  runs: number,
  isSinglePhase: boolean
): string {
  const cores = isSinglePhase ? '2x' : sectionMm2 >= 50 ? '3x' : '4x';
  const pePart =
    !isSinglePhase && sectionMm2 >= 50
      ? `+1x${pickStandardPeSection(sectionMm2)}`
      : !isSinglePhase
        ? ''
        : '+1E';
  const prefix = runs > 1 ? `${runs}×(` : '';
  const suffix = runs > 1 ? ')' : '';
  return `${prefix}${cable.material}/${cable.insulation} ${cores}${sectionMm2}${pePart}mm²${suffix}`;
}

/**
 * Bước 1: Tổng hợp phụ tải từ các nhánh lá lên các cấp tủ phân phối (TCVN 9206)
 */
function aggregateLoads(
  node: DistributionNode,
  settings: { voltageLineV: number; voltagePhaseV: number },
  map: Record<string, AggregatedLoad>
): AggregatedLoad {
  if (node.kind === 'LOAD') {
    const eff = Math.max(0.5, Math.min(1, node.efficiency || 1));
    const cosPhi = Math.max(0.4, Math.min(0.999, node.cosPhi || 0.85));
    const ksd = Math.max(0.1, Math.min(1.2, node.demandFactor || 1));
    const pInput = node.ratedPowerKw / eff;
    const activeKw = pInput * ksd;
    const tanPhi = Math.sqrt(1 - cosPhi * cosPhi) / cosPhi;
    const reactiveKvar = activeKw * tanPhi;
    const apparentKva = Math.sqrt(activeKw * activeKw + reactiveKvar * reactiveKvar);

    const is1P = node.phase !== '3P';
    const designCurrentA = is1P
      ? (apparentKva * 1000) / settings.voltagePhaseV
      : (apparentKva * 1000) / (Math.sqrt(3) * settings.voltageLineV);

    const phaseCurrentsA = { L1: 0, L2: 0, L3: 0 };
    if (node.phase === '3P') {
      phaseCurrentsA.L1 = designCurrentA;
      phaseCurrentsA.L2 = designCurrentA;
      phaseCurrentsA.L3 = designCurrentA;
    } else if (node.phase === '1P_L1') {
      phaseCurrentsA.L1 = designCurrentA;
    } else if (node.phase === '1P_L2') {
      phaseCurrentsA.L2 = designCurrentA;
    } else {
      phaseCurrentsA.L3 = designCurrentA;
    }

    const res: AggregatedLoad = {
      installedKw: node.ratedPowerKw,
      activeKw,
      reactiveKvar,
      apparentKva,
      cosPhi,
      designCurrentA,
      phaseCurrentsA,
    };
    map[node.id] = res;
    return res;
  }

  // Panel (MSB / DB)
  let sumInstalled = 0;
  let sumP = 0;
  let sumQ = 0;
  let sumL1 = 0;
  let sumL2 = 0;
  let sumL3 = 0;

  for (const child of node.children) {
    const childAgg = aggregateLoads(child, settings, map);
    sumInstalled += childAgg.installedKw;
    sumP += childAgg.activeKw;
    sumQ += childAgg.reactiveKvar;
    sumL1 += childAgg.phaseCurrentsA.L1;
    sumL2 += childAgg.phaseCurrentsA.L2;
    sumL3 += childAgg.phaseCurrentsA.L3;
  }

  const kdt = Math.max(0.2, Math.min(1.0, node.demandFactor || 1));
  const activeKw = sumP * kdt;
  const reactiveKvar = sumQ * kdt;
  const apparentKva = Math.sqrt(activeKw * activeKw + reactiveKvar * reactiveKvar);
  const cosPhi = apparentKva > 0.001 ? Math.min(0.999, activeKw / apparentKva) : 0.9;
  const designCurrentA =
    apparentKva > 0 ? (apparentKva * 1000) / (Math.sqrt(3) * settings.voltageLineV) : 0;

  const res: AggregatedLoad = {
    installedKw: sumInstalled,
    activeKw,
    reactiveKvar,
    apparentKva,
    cosPhi,
    designCurrentA,
    phaseCurrentsA: {
      L1: sumL1 * kdt,
      L2: sumL2 * kdt,
      L3: sumL3 * kdt,
    },
  };
  map[node.id] = res;
  return res;
}

/**
 * Tính toán chọn cáp, CB, sụt áp và ngắn mạch cho một đoạn dây dẫn
 */
function evaluateSegment(params: {
  nodeId: string;
  code: string;
  name: string;
  kind: 'MSB' | 'DB' | 'LOAD';
  parentId: string | null;
  level: number;
  isSinglePhase: boolean;
  isLighting: boolean;
  agg: AggregatedLoad;
  cable: CableInput;
  breaker: BreakerInput;
  upstreamImpedance: { rOhm: number; xOhm: number };
  upstreamDropPercent: number;
  upstreamBreakerInA: number | null;
  upstreamBreakerType: BreakerType | null;
  voltageLineV: number;
  voltagePhaseV: number;
  allowedDropPercent: number;
  projectBreakerBrand: BreakerBrand;
}): CalculatedNodeResult {
  const {
    nodeId,
    code,
    name,
    kind,
    parentId,
    level,
    isSinglePhase,
    agg,
    cable,
    breaker,
    upstreamImpedance,
    upstreamDropPercent,
    upstreamBreakerInA,
    upstreamBreakerType,
    voltageLineV,
    voltagePhaseV,
    allowedDropPercent,
    projectBreakerBrand,
  } = params;

  const cMax = 1.05;
  const cMin = 0.95;

  // Ngắn mạch 3 pha tại thanh cái đầu nguồn (vị trí đặt CB)
  const zUp = Math.sqrt(
    upstreamImpedance.rOhm * upstreamImpedance.rOhm +
      upstreamImpedance.xOhm * upstreamImpedance.xOhm
  );
  const upstreamIk3Ka = zUp > 0 ? (cMax * voltageLineV) / (Math.sqrt(3) * zUp * 1000) : 0;

  // Chọn CB
  const ib = agg.designCurrentA;
  const selectedBreakerInA = breaker.autoSelect
    ? pickStandardBreakerIn(ib)
    : breaker.manualInA;
  const selectedBreakerType = breaker.autoSelect
    ? pickDefaultBreakerType(selectedBreakerInA, kind)
    : breaker.type;
  const selectedBreakerIcuKa = breaker.autoSelect
    ? pickStandardIcu(upstreamIk3Ka, selectedBreakerType)
    : breaker.manualIcuKa;
  const selectedBreakerCurve: BreakerCurve = breaker.autoSelect
    ? selectedBreakerType === 'MCB'
      ? 'C'
      : selectedBreakerType === 'ACB'
        ? 'ELEC'
        : 'TM'
    : breaker.curve;

  // Hệ số hiệu chỉnh cáp K1 * K2
  const k1 = getTempFactorK1(cable.ambientTempC, cable.insulation, cable.method);
  const k2 = getGroupingFactorK2(cable.groupingCircuits, cable.method);
  const kTotal = Number((k1 * k2).toFixed(3));
  const thermalK = getThermalConstantK(cable.material, cable.insulation);

  // Thời gian cắt ngắn mạch giả định để tính ổn định nhiệt (s)
  const tripTimeS = selectedBreakerType === 'MCB' ? 0.02 : selectedBreakerType === 'MCCB' ? 0.05 : 0.1;
  const minThermalSectionMm2 =
    (upstreamIk3Ka * 1000 * Math.sqrt(tripTimeS)) / thermalK;

  const cosPhi = agg.cosPhi;
  const sinPhi = Math.sqrt(Math.max(0, 1 - cosPhi * cosPhi));

  const computeCableMetrics = (sectionMm2: number, runs: number) => {
    const row =
      CABLE_TABLE.find((r) => r.sectionMm2 === sectionMm2) ||
      CABLE_TABLE[CABLE_TABLE.length - 1];
    const elec = getCableRowElectrical(
      row,
      cable.material,
      cable.insulation,
      cable.method,
      isSinglePhase
    );
    const baseAmpacityA = elec.iz0;
    const correctedAmpacityA = Number((elec.iz0 * kTotal * runs).toFixed(1));

    const rSeg = (elec.rOhmKm * cable.lengthM) / (1000 * runs);
    const xSeg = (elec.xOhmKm * cable.lengthM) / (1000 * runs);

    const bFactor = isSinglePhase ? 2 : Math.sqrt(3);
    const uRef = isSinglePhase ? voltagePhaseV : voltageLineV;
    const segmentDropPercent =
      uRef > 0
        ? ((bFactor * ib * cable.lengthM * (elec.rOhmKm * cosPhi + elec.xOhmKm * sinPhi)) /
            (1000 * runs * uRef)) *
          100
        : 0;

    return {
      sectionMm2: row.sectionMm2,
      runs,
      baseAmpacityA,
      correctedAmpacityA,
      rSeg,
      xSeg,
      segmentDropPercent,
    };
  };

  let chosen = computeCableMetrics(cable.manualSectionMm2, Math.max(1, cable.manualRuns));

  if (cable.autoSelect) {
    let found = false;
    const fixedRuns =
      cable.preferredRuns && cable.preferredRuns >= 1
        ? Math.min(8, Math.round(cable.preferredRuns))
        : null;

    if (fixedRuns !== null) {
      for (const row of CABLE_TABLE) {
        const candidate = computeCableMetrics(row.sectionMm2, fixedRuns);
        const okAmpacity = candidate.correctedAmpacityA >= selectedBreakerInA;
        const okThermal = candidate.sectionMm2 * fixedRuns >= minThermalSectionMm2;
        const okDrop = upstreamDropPercent + candidate.segmentDropPercent <= allowedDropPercent;
        if (okAmpacity && okThermal && okDrop) {
          chosen = candidate;
          found = true;
          break;
        }
      }
      if (!found) {
        chosen = computeCableMetrics(400, fixedRuns);
      }
    } else {
      const maxRuns = kind === 'MSB' ? 8 : kind === 'DB' ? 4 : 2;
      for (let runs = 1; runs <= maxRuns; runs++) {
        for (const row of CABLE_TABLE) {
          // Bỏ qua tiết diện quá nhỏ với dòng lớn khi tự chia mạch
          if (runs > 1 && row.sectionMm2 < 150) continue;
          const candidate = computeCableMetrics(row.sectionMm2, runs);
          const okAmpacity = candidate.correctedAmpacityA >= selectedBreakerInA;
          const okThermal = candidate.sectionMm2 * runs >= minThermalSectionMm2;
          const okDrop = upstreamDropPercent + candidate.segmentDropPercent <= allowedDropPercent;
          if (okAmpacity && okThermal && okDrop) {
            chosen = candidate;
            found = true;
            break;
          }
        }
        if (found) break;
      }
      if (!found) {
        chosen = computeCableMetrics(400, maxRuns);
      }
    }
  }

  // Tổng trở & ngắn mạch tại cuối đoạn cáp
  const rTot = upstreamImpedance.rOhm + chosen.rSeg;
  const xTot = upstreamImpedance.xOhm + chosen.xSeg;
  const zTot = Math.sqrt(rTot * rTot + xTot * xTot);

  const ik3MaxKa = zTot > 0 ? (cMax * voltageLineV) / (Math.sqrt(3) * zTot * 1000) : 0;
  const rxRatio = xTot > 0 ? rTot / xTot : 1;
  const kappa = 1.02 + 0.98 * Math.exp(-3 * rxRatio);
  const ipkKa = kappa * Math.sqrt(2) * ik3MaxKa;

  // Ngắn mạch 1 pha cực tiểu cuối tuyến (giả sử dây PE/N cùng cỡ hoặc >= 50% pha)
  const rLoop = upstreamImpedance.rOhm + 2 * chosen.rSeg * 1.15;
  const xLoop = upstreamImpedance.xOhm + 2 * chosen.xSeg;
  const zLoop = Math.sqrt(rLoop * rLoop + xLoop * xLoop);
  const ik1MinKa = zLoop > 0 ? (cMin * voltagePhaseV) / (zLoop * 1000) : 0;

  const cumulativeDropPercent = upstreamDropPercent + chosen.segmentDropPercent;

  // Kiểm tra các điều kiện kỹ thuật
  const issues: CheckIssue[] = [];

  if (ib > selectedBreakerInA) {
    issues.push({
      code: 'CB_OVERLOAD',
      severity: 'FAIL',
      message: `Dòng tải Ib (${ib.toFixed(1)}A) vượt quá In CB (${selectedBreakerInA}A).`,
    });
  }
  if (chosen.correctedAmpacityA < selectedBreakerInA) {
    issues.push({
      code: 'CABLE_AMPACITY',
      severity: 'FAIL',
      message: `Dòng cho phép cáp Iz (${chosen.correctedAmpacityA}A) nhỏ hơn In CB (${selectedBreakerInA}A).`,
    });
  }
  if (selectedBreakerIcuKa < upstreamIk3Ka) {
    issues.push({
      code: 'CB_ICU',
      severity: 'FAIL',
      message: `Khả năng cắt Icu (${selectedBreakerIcuKa}kA) nhỏ hơn Ik3 đầu nguồn (${upstreamIk3Ka.toFixed(2)}kA).`,
    });
  }
  if (chosen.sectionMm2 * chosen.runs < minThermalSectionMm2) {
    issues.push({
      code: 'THERMAL_SC',
      severity: 'FAIL',
      message: `Tiết diện cáp (${chosen.sectionMm2 * chosen.runs}mm²) nhỏ hơn S_min ổn định nhiệt (${minThermalSectionMm2.toFixed(1)}mm²).`,
    });
  }
  if (cumulativeDropPercent > allowedDropPercent) {
    issues.push({
      code: 'VOLTAGE_DROP',
      severity: 'FAIL',
      message: `Sụt áp tích lũy ${cumulativeDropPercent.toFixed(2)}% vượt ngưỡng cho phép ${allowedDropPercent}%.`,
    });
  } else if (cumulativeDropPercent > allowedDropPercent * 0.85) {
    issues.push({
      code: 'VOLTAGE_DROP_NEAR',
      severity: 'WARNING',
      message: `Sụt áp tích lũy ${cumulativeDropPercent.toFixed(2)}% tiệm cận giới hạn ${allowedDropPercent}%.`,
    });
  }

  // Kiểm tra cắt từ (magnetic trip) khi ngắn mạch cuối đường dây & tính Lmax theo Ecodial
  const magMultiplier =
    selectedBreakerCurve === 'B'
      ? 5
      : selectedBreakerCurve === 'C'
        ? 10
        : selectedBreakerCurve === 'D'
          ? 14
          : selectedBreakerType === 'ACB'
            ? 8
            : 10;
  const magThresholdA = selectedBreakerInA * magMultiplier;
  const magThresholdKa = magThresholdA / 1000;
  if (ik1MinKa < magThresholdKa && kind === 'LOAD') {
    issues.push({
      code: 'MAG_TRIP',
      severity: 'WARNING',
      message: `Ik1 min (${ik1MinKa.toFixed(2)}kA) < ngưỡng cắt tức thời (${magThresholdKa.toFixed(2)}kA). Cần dùng RCD hoặc tăng tiết diện.`,
    });
  }

  // Lmax theo công thức IEC 60364 / Schneider Ecodial: Lmax = (0.8 * U_phase * S) / (rho * (1 + m) * I_mag)
  const rho20 = cable.material === 'Cu' ? 0.0225 : 0.036; // Ohm.mm2/m (nhiệt độ sự cố)
  const effectiveSection = chosen.sectionMm2 * chosen.runs;
  const maxProtectedLengthM =
    magThresholdA > 0
      ? Math.round((0.8 * voltagePhaseV * effectiveSection) / (2 * rho20 * magThresholdA))
      : 999;

  // Kiểm tra phối hợp chọn lọc (Selectivity) với CB cấp trên
  let selectivityStatus: 'FULL' | 'PARTIAL' | 'NONE' | 'ROOT' = 'ROOT';
  let selectivityLabel = 'Thiết bị tổng đầu nguồn';
  if (upstreamBreakerInA !== null && upstreamBreakerType !== null) {
    const ratio = upstreamBreakerInA / Math.max(1, selectedBreakerInA);
    if (upstreamBreakerType === 'ACB' && ratio >= 1.6) {
      selectivityStatus = 'FULL';
      selectivityLabel = `Chọn lọc toàn phần (Tỷ số ${ratio.toFixed(1)}×)`;
    } else if (ratio >= 2.5) {
      selectivityStatus = 'FULL';
      selectivityLabel = `Chọn lọc toàn phần (Tỷ số ${ratio.toFixed(1)}×)`;
    } else if (ratio >= 1.6) {
      selectivityStatus = 'PARTIAL';
      selectivityLabel = `Chọn lọc một phần (Tỷ số ${ratio.toFixed(1)}×)`;
    } else {
      selectivityStatus = 'NONE';
      selectivityLabel = `Không chọn lọc (${upstreamBreakerInA}A / ${selectedBreakerInA}A)`;
      issues.push({
        code: 'SELECTIVITY',
        severity: 'WARNING',
        message: `Chưa đạt chọn lọc bảo vệ với CB cấp trên (${upstreamBreakerInA}A vs ${selectedBreakerInA}A).`,
      });
    }
  }

  // Tra cứu hãng & model thiết bị đóng cắt theo cấu hình
  const effectiveBrand: BreakerBrand =
    breaker.brand && breaker.brand !== 'PROJECT_DEFAULT'
      ? breaker.brand
      : projectBreakerBrand;
  const breakerBrandLabel = BREAKER_BRAND_SHORT[effectiveBrand];
  const equipmentSeries = resolveEquipmentModel(
    effectiveBrand,
    selectedBreakerType,
    selectedBreakerInA,
    selectedBreakerIcuKa
  );

  const status = worstStatus(issues.map((i) => i.severity));
  const polesLabel = isSinglePhase ? '2P' : '3P';

  return {
    nodeId,
    code,
    name,
    kind,
    parentId,
    level,
    installedKw: Number(agg.installedKw.toFixed(2)),
    activePowerKw: Number(agg.activeKw.toFixed(2)),
    reactivePowerKvar: Number(agg.reactiveKvar.toFixed(2)),
    apparentPowerKva: Number(agg.apparentKva.toFixed(2)),
    cosPhi: Number(agg.cosPhi.toFixed(3)),
    designCurrentA: Number(ib.toFixed(1)),
    phaseCurrentsA: {
      L1: Number(agg.phaseCurrentsA.L1.toFixed(1)),
      L2: Number(agg.phaseCurrentsA.L2.toFixed(1)),
      L3: Number(agg.phaseCurrentsA.L3.toFixed(1)),
    },
    selectedSectionMm2: chosen.sectionMm2,
    selectedRuns: chosen.runs,
    cableLabel: formatCableLabel(cable, chosen.sectionMm2, chosen.runs, isSinglePhase),
    deratingFactorK: kTotal,
    baseAmpacityA: chosen.baseAmpacityA,
    correctedAmpacityA: chosen.correctedAmpacityA,
    selectedBreakerType,
    selectedBreakerInA,
    selectedBreakerIcuKa,
    selectedBreakerCurve,
    breakerLabel: `${selectedBreakerType} ${polesLabel} ${selectedBreakerInA}A (${selectedBreakerIcuKa}kA)`,
    segmentImpedance: {
      rOhm: Number(chosen.rSeg.toFixed(5)),
      xOhm: Number(chosen.xSeg.toFixed(5)),
    },
    totalImpedance: {
      rOhm: Number(rTot.toFixed(5)),
      xOhm: Number(xTot.toFixed(5)),
      zOhm: Number(zTot.toFixed(5)),
    },
    upstreamIk3Ka: Number(upstreamIk3Ka.toFixed(2)),
    ik3MaxKa: Number(ik3MaxKa.toFixed(2)),
    ipkKa: Number(ipkKa.toFixed(2)),
    ik1MinKa: Number(ik1MinKa.toFixed(2)),
    maxProtectedLengthM,
    selectivityStatus,
    selectivityLabel,
    breakerBrand: effectiveBrand,
    breakerBrandLabel,
    equipmentSeries,
    segmentDropPercent: Number(chosen.segmentDropPercent.toFixed(2)),
    cumulativeDropPercent: Number(cumulativeDropPercent.toFixed(2)),
    allowedDropPercent,
    minThermalSectionMm2: Number(minThermalSectionMm2.toFixed(1)),
    status,
    issues,
  };
}

/**
 * Hàm tính toán toàn hệ thống điện hạ thế 22kV/0.4kV
 */
export function calculateSystem(project: Project): SystemCalculationResult {
  const { settings, transformer, capacitor, rootMsb } = project;
  const aggMap: Record<string, AggregatedLoad> = {};

  // 1. Tổng hợp tải ngược từ lá về MSB
  const msbAgg = aggregateLoads(rootMsb, settings, aggMap);

  // 2. Thông số trở kháng lưới 22kV & Máy biến áp 22/0.4kV (IEC 60909)
  const uLine = settings.voltageLineV; // 400V
  const uPhase = settings.voltagePhaseV; // 230V
  const cMax = 1.05;

  const zGrid = (cMax * uLine * uLine) / (transformer.gridShortCircuitMva * 1e6);
  const xGrid = 0.995 * zGrid;
  const rGrid = 0.1 * xGrid;

  const sTrVa = transformer.kva * 1000;
  const zTr = (transformer.ukPercent / 100) * ((uLine * uLine) / sTrVa);
  const rTr = (transformer.pkWatts * uLine * uLine) / (sTrVa * sTrVa);
  const xTr = Math.sqrt(Math.max(0, zTr * zTr - rTr * rTr));

  const rSec = rGrid + rTr;
  const xSec = xGrid + xTr;
  const zSec = Math.sqrt(rSec * rSec + xSec * xSec);

  const ik3SecondaryKa = (cMax * uLine) / (Math.sqrt(3) * zSec * 1000);
  const kappaSec = 1.02 + 0.98 * Math.exp(-3 * (rSec / Math.max(1e-6, xSec)));
  const ipkSecondaryKa = kappaSec * Math.sqrt(2) * ik3SecondaryKa;
  const ratedCurrentA = sTrVa / (Math.sqrt(3) * uLine);

  // 3. Tính toán Tủ bù công suất phản kháng (PFC)
  const pBefore = msbAgg.activeKw;
  const qBefore = msbAgg.reactiveKvar;
  const sBefore = msbAgg.apparentKva;
  const cosBefore = msbAgg.cosPhi;

  let capCalc: CapacitorCalculation;
  let qAfter = qBefore;

  if (capacitor.enabled && pBefore > 0) {
    const tanBefore = qBefore / pBefore;
    const targetCos = Math.max(0.85, Math.min(0.99, capacitor.targetCosPhi));
    const tanTarget = Math.sqrt(1 - targetCos * targetCos) / targetCos;
    const requiredKvar = Math.max(0, pBefore * (tanBefore - tanTarget));
    const stepSize = Math.max(5, capacitor.stepSizeKvar);
    const recommendedSteps =
      capacitor.manualSteps && capacitor.manualSteps > 0
        ? capacitor.manualSteps
        : Math.max(0, Math.ceil(requiredKvar / stepSize));
    const installedKvar = recommendedSteps * stepSize;
    qAfter = Math.max(0, qBefore - installedKvar);

    const sAfterTmp = Math.sqrt(pBefore * pBefore + qAfter * qAfter);
    const cosAfter = sAfterTmp > 0 ? Math.min(0.999, pBefore / sAfterTmp) : 1;
    const capCurrentA = (installedKvar * 1000) / (Math.sqrt(3) * uLine);
    const breakerInA = pickStandardBreakerIn(capCurrentA * 1.43);
    const breakerIcuKa = pickStandardIcu(ik3SecondaryKa, 'MCCB');

    // Chọn cáp sơ bộ cho tủ bù
    const capCableTarget = breakerInA;
    const capRow =
      CABLE_TABLE.find((r) => r.iz0CuXlpe.E * 0.91 >= capCableTarget) ||
      CABLE_TABLE[CABLE_TABLE.length - 1];

    capCalc = {
      enabled: true,
      requiredKvar: Number(requiredKvar.toFixed(1)),
      stepSizeKvar: stepSize,
      recommendedSteps,
      installedKvar,
      ratedCurrentA: Number(capCurrentA.toFixed(1)),
      contactorRatingA: Math.ceil(capCurrentA * 1.43),
      breakerInA,
      breakerIcuKa,
      cableLabel: `Cu/XLPE 3x${capRow.sectionMm2}mm²`,
      cosPhiBefore: Number(cosBefore.toFixed(3)),
      cosPhiAfter: Number(cosAfter.toFixed(3)),
      evnCompliant: cosAfter >= 0.9,
    };
  } else {
    capCalc = {
      enabled: false,
      requiredKvar: 0,
      stepSizeKvar: capacitor.stepSizeKvar,
      recommendedSteps: 0,
      installedKvar: 0,
      ratedCurrentA: 0,
      contactorRatingA: 0,
      breakerInA: 0,
      breakerIcuKa: 0,
      cableLabel: '—',
      cosPhiBefore: Number(cosBefore.toFixed(3)),
      cosPhiAfter: Number(cosBefore.toFixed(3)),
      evnCompliant: cosBefore >= 0.9,
    };
  }

  const sAfter = Math.sqrt(pBefore * pBefore + qAfter * qAfter);
  const cosAfterFinal = sAfter > 0 ? Math.min(0.999, pBefore / sAfter) : 1;
  const loadingPercentBefore = (sBefore / transformer.kva) * 100;
  const loadingPercentAfter = (sAfter / transformer.kva) * 100;

  // Tổn thất MBA theo hệ số mang tải sau bù
  const loadRatio = loadingPercentAfter / 100;
  const totalLossesKw = (transformer.p0Watts + transformer.pkWatts * loadRatio * loadRatio) / 1000;
  const efficiencyPercent =
    pBefore > 0 ? (pBefore / (pBefore + totalLossesKw)) * 100 : 100;

  // 4. Tính tuyến cáp tổng từ MBA -> Tủ MSB (dùng dòng sau bù tại MSB hoặc trước bù tùy vị trí tủ bù; đặt tủ bù tại thanh cái MSB nên cáp MBA->MSB mang dòng sau bù hoặc thiết kế)
  const msbAfterAgg: AggregatedLoad = {
    ...msbAgg,
    reactiveKvar: qAfter,
    apparentKva: sAfter,
    cosPhi: cosAfterFinal,
    designCurrentA: sAfter > 0 ? (sAfter * 1000) / (Math.sqrt(3) * uLine) : 0,
  };

  const projectBreakerBrand: BreakerBrand = settings.breakerBrand || 'SCHNEIDER';

  const feederResult = evaluateSegment({
    nodeId: rootMsb.id,
    code: rootMsb.code,
    name: rootMsb.name,
    kind: 'MSB',
    parentId: null,
    level: 0,
    isSinglePhase: false,
    isLighting: false,
    agg: msbAfterAgg,
    cable: transformer.feederCable,
    breaker: transformer.mainBreaker,
    upstreamImpedance: { rOhm: rSec, xOhm: xSec },
    upstreamDropPercent: 0,
    upstreamBreakerInA: null,
    upstreamBreakerType: null,
    voltageLineV: uLine,
    voltagePhaseV: uPhase,
    allowedDropPercent: settings.maxDropPowerPercent,
    projectBreakerBrand,
  });

  // Kiểm tra trạng thái MBA
  const trIssues: CheckIssue[] = [];
  if (loadingPercentAfter > 100) {
    trIssues.push({
      code: 'TR_OVERLOAD',
      severity: 'FAIL',
      message: `Máy biến áp quá tải (${loadingPercentAfter.toFixed(1)}% > 100%). Cần nâng công suất MBA.`,
    });
  } else if (loadingPercentAfter > 85) {
    trIssues.push({
      code: 'TR_HIGH_LOAD',
      severity: 'WARNING',
      message: `MBA mang tải cao (${loadingPercentAfter.toFixed(1)}%), ít dự phòng mở rộng (> 85%).`,
    });
  }
  if (!capCalc.evnCompliant && pBefore > 0) {
    trIssues.push({
      code: 'COS_PHI_LOW',
      severity: 'WARNING',
      message: `Hệ số cos φ (${cosAfterFinal.toFixed(2)}) < 0.90, có nguy cơ bị phạt công suất phản kháng EVN.`,
    });
  }

  // 5. Lan truyền tính toán từ thanh cái MSB xuống các tủ DB và lộ phụ tải
  const nodesById: Record<string, CalculatedNodeResult> = {
    [rootMsb.id]: feederResult,
  };
  const orderedNodes: CalculatedNodeResult[] = [feederResult];

  const traverseDown = (
    parent: DistributionNode,
    parentResult: CalculatedNodeResult,
    level: number
  ) => {
    for (const child of parent.children) {
      const childAgg = aggMap[child.id];
      const isLighting = child.category === 'LIGHTING';
      const allowedDrop = isLighting
        ? settings.maxDropLightingPercent
        : settings.maxDropPowerPercent;

      const childRes = evaluateSegment({
        nodeId: child.id,
        code: child.code,
        name: child.name,
        kind: child.kind,
        parentId: parent.id,
        level,
        isSinglePhase: child.phase !== '3P',
        isLighting,
        agg: childAgg,
        cable: child.cable,
        breaker: child.breaker,
        upstreamImpedance: {
          rOhm: parentResult.totalImpedance.rOhm,
          xOhm: parentResult.totalImpedance.xOhm,
        },
        upstreamDropPercent: parentResult.cumulativeDropPercent,
        upstreamBreakerInA: parentResult.selectedBreakerInA,
        upstreamBreakerType: parentResult.selectedBreakerType,
        voltageLineV: uLine,
        voltagePhaseV: uPhase,
        allowedDropPercent: allowedDrop,
        projectBreakerBrand,
      });

      nodesById[child.id] = childRes;
      orderedNodes.push(childRes);

      if (child.children.length > 0) {
        traverseDown(child, childRes, level + 1);
      }
    }
  };

  traverseDown(rootMsb, feederResult, 1);

  // 6. Tính toán Máy phát điện dự phòng, Tủ hòa đồng bộ & ATS (TCVN 9206 / IEC 60364)
  const genConfig: GeneratorConfig = project.generator || {
    enabled: false,
    name: 'Máy phát điện dự phòng',
    unitCount: 1,
    unitKva: 250,
    powerFactor: 0.8,
    xdPrimePercent: 15,
    operationMode: 'PRIORITY_ONLY',
    atsInterlockType: 'ATS_4P',
    syncPanelCode: 'SYNC-01',
    cableLengthM: 18,
    autoSelect: true,
  };

  const aggregatePriority = (
    node: DistributionNode,
    parentIsPriority: boolean
  ): { pKw: number; qKvar: number } => {
    const isThisPriority =
      parentIsPriority ||
      node.priorityLoad === true ||
      node.category === 'FIRE_PUMP';

    if (node.kind === 'LOAD') {
      if (!isThisPriority) return { pKw: 0, qKvar: 0 };
      const agg = aggMap[node.id];
      return { pKw: agg?.activeKw ?? 0, qKvar: agg?.reactiveKvar ?? 0 };
    }

    let sumP = 0;
    let sumQ = 0;
    for (const child of node.children) {
      const ch = aggregatePriority(child, isThisPriority);
      sumP += ch.pKw;
      sumQ += ch.qKvar;
    }
    const kdt = Math.max(0.2, Math.min(1.0, node.demandFactor || 1));
    return { pKw: sumP * kdt, qKvar: sumQ * kdt };
  };

  let reqKw = pBefore;
  let reqQ = qBefore;
  if (genConfig.operationMode === 'PRIORITY_ONLY') {
    const prio = aggregatePriority(rootMsb, false);
    reqKw = prio.pKw;
    reqQ = prio.qKvar;
  }
  const reqKva = Math.sqrt(reqKw * reqKw + reqQ * reqQ);
  const reqCosPhi = reqKva > 0.001 ? Math.min(0.999, reqKw / reqKva) : 0.85;

  const unitCount = Math.max(1, Math.min(4, Math.round(genConfig.unitCount || 1)));
  const requiresSyncPanel = unitCount >= 2;
  const genPf = Math.max(0.7, Math.min(0.95, genConfig.powerFactor || 0.8));
  const xdPrime = Math.max(8, Math.min(30, genConfig.xdPrimePercent || 15));

  const targetTotalGenKva = Math.max(reqKva / 0.8, reqKw / (0.8 * genPf));
  const targetPerUnitKva = targetTotalGenKva / unitCount;
  const recommendedUnitKva =
    GENERATOR_RATINGS_KVA.find((k) => k >= targetPerUnitKva) ||
    GENERATOR_RATINGS_KVA[GENERATOR_RATINGS_KVA.length - 1];

  const chosenUnitKva = genConfig.autoSelect
    ? recommendedUnitKva
    : Math.max(30, genConfig.unitKva || recommendedUnitKva);
  const totalGenKva = unitCount * chosenUnitKva;
  const totalGenKw = totalGenKva * genPf;

  const ratedCurrentPerUnitA = (chosenUnitKva * 1000) / (Math.sqrt(3) * uLine);
  const totalRatedCurrentA = unitCount * ratedCurrentPerUnitA;
  const genLoadingPercent = totalGenKva > 0 ? (reqKva / totalGenKva) * 100 : 0;

  const ik3PerUnitKa = (1.05 * ratedCurrentPerUnitA) / ((xdPrime / 100) * 1000);
  const ik3TotalKa = unitCount * ik3PerUnitKa;

  const unitBreakerInA = pickStandardBreakerIn(ratedCurrentPerUnitA * 1.15);
  const unitBreakerType: BreakerType =
    unitBreakerInA >= 800 || requiresSyncPanel ? 'ACB' : 'MCCB';
  const unitBreakerIcuKa = pickStandardIcu(
    Math.max(ik3TotalKa, ik3SecondaryKa * 0.5),
    unitBreakerType
  );
  const unitBreakerModel = resolveEquipmentModel(
    projectBreakerBrand,
    unitBreakerType,
    unitBreakerInA,
    unitBreakerIcuKa
  );

  const pickGenFeederCable = (targetA: number, lenM: number): string => {
    const kTemp = getTempFactorK1(35, 'XLPE', 'E');
    const kGrp = getGroupingFactorK2(unitCount > 1 ? 2 : 1, 'E');
    const kTot = kTemp * kGrp;
    for (let runs = 1; runs <= 6; runs++) {
      for (const row of CABLE_TABLE) {
        if (runs > 1 && row.sectionMm2 < 150) continue;
        const iz = row.iz0CuXlpe.E * kTot * runs;
        const dropPct =
          ((Math.sqrt(3) * targetA * lenM * (row.rCuXlpe * 0.8 + row.xOhmKm * 0.6)) /
            (1000 * runs * uLine)) *
          100;
        if (iz >= targetA && dropPct <= 2.5) {
          const prefix = runs > 1 ? `${runs}×(` : '';
          const suffix = runs > 1 ? ')' : '';
          const core = row.sectionMm2 >= 50 ? '3x' : '4x';
          const pe =
            row.sectionMm2 >= 50 ? `+1x${pickStandardPeSection(row.sectionMm2)}` : '';
          return `${prefix}Cu/XLPE ${core}${row.sectionMm2}${pe}mm²${suffix}`;
        }
      }
    }
    return `6×(Cu/XLPE 3x400+1x240mm²)`;
  };

  const genCableLen = Math.max(3, genConfig.cableLengthM || 18);
  const unitCableLabel = pickGenFeederCable(unitBreakerInA, genCableLen);

  const syncBreakerInA = pickStandardBreakerIn(totalRatedCurrentA * 1.1);
  const syncBreakerType: BreakerType = syncBreakerInA >= 630 ? 'ACB' : 'MCCB';
  const syncBreakerIcuKa = pickStandardIcu(ik3TotalKa, syncBreakerType);
  const syncBreakerModel = resolveEquipmentModel(
    projectBreakerBrand,
    syncBreakerType,
    syncBreakerInA,
    syncBreakerIcuKa
  );
  const syncCableLabel = requiresSyncPanel
    ? pickGenFeederCable(syncBreakerInA, Math.max(5, Math.round(genCableLen * 0.7)))
    : unitCableLabel;

  const atsTargetA = Math.max(ratedCurrentA, totalRatedCurrentA);
  const atsRatingA =
    ATS_RATINGS_A.find((r) => r >= atsTargetA) ||
    ATS_RATINGS_A[ATS_RATINGS_A.length - 1];
  const atsTypeTag =
    genConfig.atsInterlockType === 'ATS_3P'
      ? 'ATS 3P'
      : genConfig.atsInterlockType === 'ACB_INTERLOCK'
        ? '2 ACB Khóa liên động'
        : 'ATS 4P';
  const atsLabel = `${atsTypeTag} ${atsRatingA}A`;

  const genIssues: CheckIssue[] = [];
  if (genConfig.enabled) {
    if (genConfig.operationMode === 'PRIORITY_ONLY' && reqKva <= 0.1) {
      genIssues.push({
        code: 'GEN_NO_PRIORITY',
        severity: 'WARNING',
        message:
          'Chế độ tải ưu tiên đang có tổng công suất = 0 kVA. Hãy đánh dấu "Tải ưu tiên" ở tủ DB hoặc phụ tải cần cấp MPĐ.',
      });
    }
    if (genLoadingPercent > 100) {
      genIssues.push({
        code: 'GEN_OVERLOAD',
        severity: 'FAIL',
        message: `Tổng công suất MPĐ (${totalGenKva} kVA) nhỏ hơn phụ tải yêu cầu (${reqKva.toFixed(1)} kVA). Cần tăng công suất hoặc số tổ máy.`,
      });
    } else if (reqKw > totalGenKw) {
      genIssues.push({
        code: 'GEN_KW_LIMIT',
        severity: 'FAIL',
        message: `Công suất P yêu cầu (${reqKw.toFixed(1)} kW) vượt quá công suất tác dụng của MPĐ (${totalGenKw.toFixed(1)} kW ở cos φ ${genPf}).`,
      });
    } else if (genLoadingPercent > 85) {
      genIssues.push({
        code: 'GEN_HIGH_LOAD',
        severity: 'WARNING',
        message: `Máy phát mang tải cao (${genLoadingPercent.toFixed(1)}%), ít dự phòng dòng khởi động động cơ/bơm PCCC.`,
      });
    }
  }

  const genStatus = genConfig.enabled
    ? worstStatus(genIssues.map((i) => i.severity))
    : 'PASS';

  const generatorCalc: GeneratorCalculation = {
    enabled: genConfig.enabled,
    unitCount,
    requiresSyncPanel,
    syncPanelCode: genConfig.syncPanelCode || 'SYNC-01',
    unitKva: chosenUnitKva,
    totalGenKva,
    totalGenKw: Number(totalGenKw.toFixed(1)),
    ratedCurrentPerUnitA: Number(ratedCurrentPerUnitA.toFixed(1)),
    totalRatedCurrentA: Number(totalRatedCurrentA.toFixed(1)),
    requiredKw: Number(reqKw.toFixed(2)),
    requiredKva: Number(reqKva.toFixed(2)),
    requiredCosPhi: Number(reqCosPhi.toFixed(3)),
    loadingPercent: Number(genLoadingPercent.toFixed(1)),
    ik3PerUnitKa: Number(ik3PerUnitKa.toFixed(2)),
    ik3TotalKa: Number(ik3TotalKa.toFixed(2)),
    unitBreakerInA,
    unitBreakerIcuKa,
    unitBreakerType,
    unitBreakerLabel: `${unitBreakerType} 3P ${unitBreakerInA}A (${unitBreakerIcuKa}kA)`,
    unitBreakerModel: `${BREAKER_BRAND_SHORT[projectBreakerBrand]} ${unitBreakerModel}`,
    unitCableLabel,
    syncBreakerInA,
    syncBreakerLabel: `${syncBreakerType} 3P ${syncBreakerInA}A (${syncBreakerIcuKa}kA)`,
    syncBreakerModel: `${BREAKER_BRAND_SHORT[projectBreakerBrand]} ${syncBreakerModel}`,
    syncCableLabel,
    atsRatingA,
    atsLabel,
    recommendedUnitKva,
    status: genStatus,
    issues: genIssues,
  };

  // Kiểm tra cân bằng pha tại MSB
  const { L1, L2, L3 } = msbAgg.phaseCurrentsA;
  const maxPh = Math.max(L1, L2, L3);
  const minPh = Math.min(L1, L2, L3);
  const avgPh = (L1 + L2 + L3) / 3;
  const phaseImbalancePercent = avgPh > 0.1 ? ((maxPh - minPh) / avgPh) * 100 : 0;

  if (phaseImbalancePercent > 15) {
    trIssues.push({
      code: 'PHASE_IMBALANCE',
      severity: 'WARNING',
      message: `Lệch pha tại thanh cái MSB là ${phaseImbalancePercent.toFixed(1)}% (> 15%). Nên phân bổ lại tải 1 pha.`,
    });
  }

  const trStatus = worstStatus([...trIssues.map((i) => i.severity), feederResult.status]);

  let totalPassCount = 0;
  let totalWarningCount = 0;
  let totalFailCount = 0;

  for (const n of orderedNodes) {
    if (n.status === 'PASS') totalPassCount++;
    else if (n.status === 'WARNING') totalWarningCount++;
    else totalFailCount++;
  }

  const overallStatus = worstStatus([
    trStatus,
    ...(genConfig.enabled ? [genStatus] : []),
    ...orderedNodes.map((n) => n.status),
  ]);

  const transformerCalc: TransformerCalculation = {
    ratedCurrentA: Number(ratedCurrentA.toFixed(1)),
    rTransformerOhm: Number(rTr.toFixed(5)),
    xTransformerOhm: Number(xTr.toFixed(5)),
    zTransformerOhm: Number(zTr.toFixed(5)),
    rGridOhm: Number(rGrid.toFixed(5)),
    xGridOhm: Number(xGrid.toFixed(5)),
    ik3SecondaryKa: Number(ik3SecondaryKa.toFixed(2)),
    ipkSecondaryKa: Number(ipkSecondaryKa.toFixed(2)),
    loadBeforeKva: Number(sBefore.toFixed(2)),
    loadBeforeKw: Number(pBefore.toFixed(2)),
    loadBeforeKvar: Number(qBefore.toFixed(2)),
    cosPhiBefore: Number(cosBefore.toFixed(3)),
    loadingPercentBefore: Number(loadingPercentBefore.toFixed(1)),
    loadAfterKva: Number(sAfter.toFixed(2)),
    loadAfterKw: Number(pBefore.toFixed(2)),
    loadAfterKvar: Number(qAfter.toFixed(2)),
    cosPhiAfter: Number(cosAfterFinal.toFixed(3)),
    loadingPercentAfter: Number(loadingPercentAfter.toFixed(1)),
    totalLossesKw: Number(totalLossesKw.toFixed(2)),
    efficiencyPercent: Number(efficiencyPercent.toFixed(2)),
    feederResult,
    status: trStatus,
    issues: trIssues,
  };

  return {
    transformer: transformerCalc,
    capacitor: capCalc,
    generator: generatorCalc,
    nodesById,
    orderedNodes,
    phaseImbalancePercent: Number(phaseImbalancePercent.toFixed(1)),
    overallStatus,
    totalPassCount,
    totalWarningCount,
    totalFailCount,
  };
}

/** Helper tra thông số chuẩn MBA theo loại và công suất */
export function lookupTransformerSpec(type: 'OIL' | 'DRY', kva: number) {
  const list = TRANSFORMER_CATALOG[type];
  return list.find((item) => item.kva === kva) || list[0];
}
