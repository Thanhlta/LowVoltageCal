/**
 * Danh sách trang Sơ đồ đơn tuyến cho PDF thuyết minh.
 *  - Kiểu CAD (mặc định): đúng các tờ của bản vẽ CAD theo mẫu (tờ đầu là tủ tổng MSB, sau đó từng
 *    tủ có lộ ra) — dựng SVG từ cùng dữ liệu hình học với file .dxf xuất ra.
 *  - Kiểu cũ: trang tổng quan + trang chi tiết tủ DB (sldPdfSheetRenderer).
 */
import type { Project, SystemCalculationResult } from '../types/electrical';
import type { PdfExportOptions } from './pdfExportOptions';
import { planTemplateSldSheets, templateSheetToSvg } from './cadSldTemplateExport';
import { buildDetailSldSvg, buildOverviewSldSvg } from './sldPdfSheetRenderer';
import { planSldPdfSheets } from './sldPdfPagination';

export interface PdfSldPage {
  kind: 'OVERVIEW' | 'DETAIL';
  sheetNumber: number;
  title: string;
  subtitle: string;
  rendered: { svgXml: string; width: number; height: number };
}

export function buildPdfSldPages(
  project: Project,
  calc: SystemCalculationResult,
  opts: Pick<PdfExportOptions, 'layers' | 'sldStyle'>
): PdfSldPage[] {
  if (opts.sldStyle !== 'CLASSIC') {
    return planTemplateSldSheets(project, calc).map((sheet, i) => ({
      kind: i === 0 ? 'OVERVIEW' : 'DETAIL',
      sheetNumber: i + 1,
      title: sheet.title,
      subtitle: 'Theo bản vẽ CAD (SLD theo mẫu)',
      rendered: templateSheetToSvg(sheet),
    }));
  }
  const plan = planSldPdfSheets(project, calc);
  return plan.sheets.map((sheet) => ({
    kind: sheet.kind === 'OVERVIEW' ? 'OVERVIEW' : 'DETAIL',
    sheetNumber: sheet.sheetNumber,
    title: sheet.title,
    subtitle: sheet.subtitle,
    rendered:
      sheet.kind === 'OVERVIEW'
        ? buildOverviewSldSvg(project, calc, sheet, plan, opts.layers)
        : buildDetailSldSvg(project, calc, sheet, opts.layers),
  }));
}
