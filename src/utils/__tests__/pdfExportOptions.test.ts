import { describe, expect, it } from 'vitest';
import { createBlankProject, createNewPanelNode } from '../../data/presets';
import { calculateSystem } from '../../engine/calculator';
import {
  ALL_LAYERS_ON,
  DEFAULT_PDF_EXPORT_OPTIONS,
  resolveScheduleColumns,
  sectionNumbers,
} from '../pdfExportOptions';
import { planSldPdfSheets } from '../sldPdfPagination';
import { buildDetailSldSvg, buildOverviewSldSvg } from '../sldPdfSheetRenderer';

describe('pdfExportOptions', () => {
  it('đủ lớp → giống bảng cũ (13 cột 1 MSB, có cột tủ cấp nguồn), tổng độ rộng giữ nguyên', () => {
    const cols = resolveScheduleColumns(ALL_LAYERS_ON, false, 2188);
    expect(cols.map((c) => c.key)).toEqual([
      'parent', 'code', 'name', 'installedKw', 'kFactor', 'activeKw', 'ib', 'cable', 'iz', 'breaker', 'drop', 'ik3', 'lmax', 'status',
    ]);
    expect(Math.abs(cols.reduce((s, c) => s + c.width, 0) - 2188)).toBeLessThan(8);
  });

  it('tắt lớp → bỏ nhóm cột tương ứng', () => {
    const cols = resolveScheduleColumns({ ...ALL_LAYERS_ON, cable: false, ik: false }, true, 2188);
    const keys = cols.map((c) => c.key);
    expect(keys).toContain('scope');
    expect(keys).not.toContain('cable');
    expect(keys).not.toContain('iz');
    expect(keys).not.toContain('ik3');
    expect(keys).toContain('breaker');
  });

  it('đánh lại số mục theo mục được chọn', () => {
    const n = sectionNumbers({
      ...DEFAULT_PDF_EXPORT_OPTIONS,
      sections: { sources: false, spd: true, phase: false, schedule: true, sld: true },
    });
    expect(n).toEqual({ sources: 0, spd: 1, phase: 0, schedule: 2, sld: 3 });
  });
});

describe('Lớp thông số trên bản vẽ SLD PDF', () => {
  const p = createBlankProject();
  const root = p.substations![0].msbs[0].rootMsb;
  const db = createNewPanelNode('DB', 1);
  db.cable = { ...db.cable, lengthM: 25 };
  root.children = [db];
  const calc = calculateSystem(p);
  const plan = planSldPdfSheets(p, calc);
  const overview = plan.sheets.find((s) => s.kind === 'OVERVIEW')!;
  const detail = plan.sheets.find((s) => s.kind === 'DETAIL_DBS')!;

  it('bật Nhánh SPD → vẽ ngăn SPD ở MSB và DB; tắt → không vẽ', () => {
    if (overview.kind !== 'OVERVIEW' || detail.kind !== 'DETAIL_DBS') throw new Error('plan');
    expect(buildOverviewSldSvg(p, calc, overview, plan).svgXml).toContain('SPD 3P+N/PE');
    expect(buildDetailSldSvg(p, calc, detail).svgXml).toContain('SPD 3P+N/PE');
    const off = { ...ALL_LAYERS_ON, spd: false };
    expect(buildOverviewSldSvg(p, calc, overview, plan, off).svgXml).not.toContain('SPD 3P+N/PE');
    expect(buildDetailSldSvg(p, calc, detail, off).svgXml).not.toContain('SPD 3P+N/PE');
  });

  it('tắt Cáp / CB / Ik3 → bỏ chữ tương ứng', () => {
    if (detail.kind !== 'DETAIL_DBS') throw new Error('plan');
    const dbRes = calc.nodesById[db.id];
    const full = buildDetailSldSvg(p, calc, detail).svgXml;
    expect(full).toContain(dbRes.cableLabel);
    expect(full).toContain('Ik3=');
    const bare = buildDetailSldSvg(p, calc, detail, {
      power: false,
      cable: false,
      breaker: false,
      ik: false,
      spd: false,
    }).svgXml;
    expect(bare).not.toContain(dbRes.cableLabel);
    expect(bare).not.toContain('Ik3=');
    expect(bare).not.toContain(`${dbRes.selectedBreakerInA}A (`);
    expect(bare).toContain(db.code); // mã tủ luôn hiện
  });
});
