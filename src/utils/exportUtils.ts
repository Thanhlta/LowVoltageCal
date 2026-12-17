import { NODE_KIND_LABEL } from './nodeKind';
import { Project, SystemCalculationResult } from '../types/electrical';
import { ensureProjectSubstations } from './treeHelpers';

function escapeCsv(val: string | number): string {
  const str = String(val);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Xuất bảng tính CSV chuẩn UTF-8 BOM (mở trực tiếp trên Microsoft Excel không lỗi font tiếng Việt)
 */
export function exportProjectToCsv(
  project: Project,
  calc: SystemCalculationResult
): void {
  const substations = ensureProjectSubstations(project);
  const lines: string[] = [];
  lines.push(`HỒ SƠ TÍNH TOÁN ĐIỆN HẠ THẾ 22kV/0.4kV — ${project.name}`);
  lines.push(
    `Địa điểm:,${escapeCsv(project.location)},Kỹ sư:,${escapeCsv(project.engineer)},Tiêu chuẩn:,${escapeCsv(project.settings.standardLabel)}`
  );
  lines.push('');

  lines.push('1. THÔNG SỐ MÁY BIẾN ÁP, TỦ BÙ & MÁY PHÁT ĐIỆN');
  lines.push(
    [
      'Trạm BA / Tủ MSB',
      'Máy biến áp / Hạng mục',
      'Loại',
      'S_dm (kVA)',
      'uk (%)',
      'I_n MBA (A)',
      'P_tt (kW)',
      'S trước bù (kVA)',
      'cos φ trước bù',
      'Dung lượng bù (kVAr)',
      'S sau bù (kVA)',
      'cos φ sau bù',
      'Mang tải sau bù (%)',
      'Ik3 thứ cấp (kA)',
    ]
      .map(escapeCsv)
      .join(',')
  );

  for (const subCalc of calc.substations) {
    const subCfg =
      substations.find((s) => s.id === subCalc.substationId) ?? substations[0];
    const tr = subCalc.transformer;
    const subCapKvar = subCalc.msbs.reduce(
      (sum, m) => sum + (m.capacitor.enabled ? m.capacitor.installedKvar : 0),
      0
    );

    lines.push(
      [
        subCalc.substationCode,
        subCfg.transformer.name,
        subCfg.transformer.type === 'OIL' ? 'MBA Dầu' : 'MBA Khô',
        subCfg.transformer.kva,
        subCfg.transformer.ukPercent,
        tr.ratedCurrentA,
        tr.loadAfterKw,
        tr.loadBeforeKva,
        tr.cosPhiBefore,
        subCapKvar,
        tr.loadAfterKva,
        tr.cosPhiAfter,
        tr.loadingPercentAfter,
        tr.ik3SecondaryKa,
      ]
        .map(escapeCsv)
        .join(',')
    );

    for (const msbCalc of subCalc.msbs) {
      if (msbCalc.generator.enabled) {
        const g = msbCalc.generator;
        lines.push(
          [
            `${subCalc.substationCode} / ${msbCalc.msbCode}`,
            `MPĐ dự phòng (${g.unitCount}×${g.unitKva} kVA)${
              g.requiresSyncPanel ? ` + ${g.syncPanelCode}` : ''
            } + ${g.atsLabel}`,
            'Máy phát điện',
            g.totalGenKva,
            '—',
            g.totalRatedCurrentA,
            g.requiredKw,
            g.requiredKva,
            g.requiredCosPhi,
            0,
            g.requiredKva,
            g.requiredCosPhi,
            g.loadingPercent,
            g.ik3TotalKa,
          ]
            .map(escapeCsv)
            .join(',')
        );
      }
    }
  }

  if (calc.totals.substationCount > 1) {
    lines.push(
      [
        `TỔNG (${calc.totals.substationCount} TBA · ${calc.totals.msbCount} MSB)`,
        'Tổng cộng toàn hệ thống',
        '—',
        calc.totals.totalTransformerKva,
        '—',
        '—',
        calc.totals.totalLoadBeforeKw,
        calc.totals.totalLoadBeforeKva,
        '—',
        calc.totals.totalCapacitorKvar,
        calc.totals.totalLoadAfterKva,
        '—',
        '—',
        '—',
      ]
        .map(escapeCsv)
        .join(',')
    );
  }

  lines.push('');
  lines.push('2. BẢNG TỔNG HỢP PHỤ TẢI, CHỌN CÁP, CB, SỤT ÁP & NGẮN MẠCH');
  lines.push(
    [
      'Trạm BA / Tủ MSB',
      'Mã lộ',
      'Tên tủ / Phụ tải',
      'Cấp',
      'P đặt (kW)',
      'Ksd (tải) / Kdt (tủ)',
      'P_tt (kW)',
      'Q_tt (kVAr)',
      'S_tt (kVA)',
      'cos φ',
      'Hệ số an toàn Kat',
      'Ib (A)',
      'Cáp chọn',
      'Iz (A)',
      'CB chọn',
      'Hãng & Model CB',
      'Chọn lọc',
      'ΔU đoạn (%)',
      'ΔU tích lũy (%)',
      'Ik3 max (kA)',
      'Ik1 min (kA)',
      'Lmax bảo vệ (m)',
      'S_min nhiệt (mm²)',
      'Trạng thái',
    ]
      .map(escapeCsv)
      .join(',')
  );

  for (const row of calc.orderedNodes) {
    const kindLabel =
      NODE_KIND_LABEL[row.kind];
    const statusLabel =
      row.status === 'PASS' ? 'Đạt' : row.status === 'WARNING' ? 'Cảnh báo' : 'Không đạt';
    lines.push(
      [
        `${row.substationCode} / ${row.msbCode}`,
        row.code,
        row.name,
        kindLabel,
        row.installedKw,
        row.kFactor ?? '',
        row.activePowerKw,
        row.reactivePowerKvar,
        row.apparentPowerKva,
        row.cosPhi,
        row.safetyFactor,
        row.designCurrentA,
        row.isSpare ? '— (dự phòng)' : row.cableLabel,
        row.isSpare ? '' : row.correctedAmpacityA,
        row.breakerLabel,
        `${row.breakerBrandLabel} - ${row.equipmentSeries}`,
        row.selectivityLabel,
        row.segmentDropPercent,
        row.cumulativeDropPercent,
        row.ik3MaxKa,
        row.ik1MinKa,
        row.maxProtectedLengthM,
        row.minThermalSectionMm2,
        statusLabel,
      ]
        .map(escapeCsv)
        .join(',')
    );
  }

  // UTF-8 BOM để Excel đọc chuẩn tiếng Việt
  const bom = '\uFEFF';
  const blob = new Blob([bom + lines.join('\r\n')], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safeName = project.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-|-$/g, '');
  link.href = url;
  link.download = `tinh-toan-ha-the-${safeName || 'du-an'}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportProjectJson(project: Project): void {
  const blob = new Blob([JSON.stringify(project, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${project.id}.hathecalc.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
