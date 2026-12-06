import { Project, SystemCalculationResult } from '../types/electrical';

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
  const lines: string[] = [];
  lines.push(`HỒ SƠ TÍNH TOÁN ĐIỆN HẠ THẾ 22kV/0.4kV — ${project.name}`);
  lines.push(
    `Địa điểm:,${escapeCsv(project.location)},Kỹ sư:,${escapeCsv(project.engineer)},Tiêu chuẩn:,${escapeCsv(project.settings.standardLabel)}`
  );
  lines.push('');

  lines.push('1. THÔNG SỐ MÁY BIẾN ÁP & TỦ BÙ CÔNG SUẤT PHẢN KHÁNG');
  lines.push(
    [
      'Máy biến áp',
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

  lines.push(
    [
      project.transformer.name,
      project.transformer.type === 'OIL' ? 'MBA Dầu' : 'MBA Khô',
      project.transformer.kva,
      project.transformer.ukPercent,
      calc.transformer.ratedCurrentA,
      calc.transformer.loadAfterKw,
      calc.transformer.loadBeforeKva,
      calc.transformer.cosPhiBefore,
      calc.capacitor.installedKvar,
      calc.transformer.loadAfterKva,
      calc.transformer.cosPhiAfter,
      calc.transformer.loadingPercentAfter,
      calc.transformer.ik3SecondaryKa,
    ]
      .map(escapeCsv)
      .join(',')
  );

  lines.push('');
  lines.push('2. BẢNG TỔNG HỢP PHỤ TẢI, CHỌN CÁP, CB, SỤT ÁP & NGẮN MẠCH');
  lines.push(
    [
      'Mã lộ',
      'Tên tủ / Phụ tải',
      'Cấp',
      'P đặt (kW)',
      'P_tt (kW)',
      'Q_tt (kVAr)',
      'S_tt (kVA)',
      'cos φ',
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
      row.kind === 'MSB' ? 'Tủ tổng' : row.kind === 'DB' ? 'Tủ nhánh' : 'Phụ tải';
    const statusLabel =
      row.status === 'PASS' ? 'Đạt' : row.status === 'WARNING' ? 'Cảnh báo' : 'Không đạt';
    lines.push(
      [
        row.code,
        row.name,
        kindLabel,
        row.installedKw,
        row.activePowerKw,
        row.reactivePowerKvar,
        row.apparentPowerKva,
        row.cosPhi,
        row.designCurrentA,
        row.cableLabel,
        row.correctedAmpacityA,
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
