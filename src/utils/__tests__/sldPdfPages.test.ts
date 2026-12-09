import { describe, expect, it } from 'vitest';
import * as presets from '../../data/presets';
import { calculateSystem } from '../../engine/calculator';
import { planTemplateSldSheets, templateSheetToSvg } from '../cadSldTemplateExport';
import { buildPdfSldPages } from '../sldPdfPages';
import { ALL_LAYERS_ON } from '../pdfExportOptions';
import type { Project } from '../../types/electrical';

const firstPreset = (): Project => {
  const list: any = (presets as any).PRESET_PROJECTS ?? Object.values(presets).find(Array.isArray);
  const p = list[0];
  return typeof p?.build === 'function' ? p.build() : (p.project ?? p);
};

describe('PDF thuyết minh: sơ đồ đơn tuyến kiểu CAD', () => {
  it('mỗi tờ CAD → 1 trang PDF, tờ đầu là tủ tổng', () => {
    const p = firstPreset();
    const calc = calculateSystem(p);
    const pages = buildPdfSldPages(p, calc, { layers: ALL_LAYERS_ON, sldStyle: 'CAD' });
    expect(pages.length).toBe(planTemplateSldSheets(p, calc).length);
    expect(pages[0].title).toContain('TỦ ĐIỆN TỔNG');
    expect(pages[0].kind).toBe('OVERVIEW');
  });

  it('SVG có đủ chữ của bản vẽ CAD (bảng thông số, CB, cáp)', () => {
    const p = firstPreset();
    const calc = calculateSystem(p);
    const svg = templateSheetToSvg(planTemplateSldSheets(p, calc)[0]);
    expect(svg.width).toBeGreaterThan(100);
    for (const s of ['NAME PANEL', 'Demand factor (DF)', 'MCCB-3P', 'Cu/XLPE']) expect(svg.svgXml).toContain(s);
    expect(svg.svgXml.startsWith('<svg')).toBe(true);
  });

  it('kiểu cũ vẫn dùng trang tổng quan + chi tiết', () => {
    const p = firstPreset();
    const calc = calculateSystem(p);
    const pages = buildPdfSldPages(p, calc, { layers: ALL_LAYERS_ON, sldStyle: 'CLASSIC' });
    expect(pages[0].kind).toBe('OVERVIEW');
    expect(pages[0].rendered.svgXml).toContain('<svg');
  });
});

import { fitCellText } from '../cadSldTemplateExport';

describe('Chữ tên tải trong ô bảng không tràn', () => {
  it('tên dài được ngắt dòng, mỗi dòng nằm trong bề rộng ô', () => {
    const f = fitCellText('TỦ ĐIỆN CHIẾU SÁNG VÀ Ổ CẮM VĂN PHÒNG TẦNG 2 KHU B', 15, 239, 125);
    const lines = f.text.split('\P');
    expect(lines.length).toBeGreaterThan(1);
    for (const l of lines) expect(l.length * 0.7 * f.h).toBeLessThanOrEqual(239);
    expect(f.h * (1 + (lines.length - 1) * 1.5)).toBeLessThanOrEqual(125);
  });
  it('mã tủ dài 1 từ thì thu nhỏ chữ thay vì tràn', () => {
    const f = fitCellText('DB-T2-VP-KHU-B-01', 15, 127, 38);
    expect(f.h).toBeLessThan(15);
    expect(f.text.length * 0.7 * f.h).toBeLessThanOrEqual(127);
  });
});
