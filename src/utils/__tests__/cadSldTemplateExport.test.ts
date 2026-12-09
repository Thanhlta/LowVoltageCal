import { describe, expect, it } from 'vitest';
import { calculateSystem } from '../../engine/calculator';
import * as presets from '../../data/presets';
import { buildTemplateSldDxfString, planTemplateSldSheets, splitCableLabel } from '../cadSldTemplateExport';
import type { Project } from '../../types/electrical';

const firstPreset = (): Project => {
  const list: any = (presets as any).PRESET_PROJECTS ?? Object.values(presets).find(Array.isArray);
  const p = list[0];
  return typeof p?.build === 'function' ? p.build() : (p.project ?? p);
};

describe('Xuất CAD theo bản vẽ mẫu SLD', () => {
  it('tách dây PE khỏi nhãn cáp như bản vẽ mẫu', () => {
    expect(splitCableLabel('Cu/XLPE 3x185+1x95+1E95mm²', 95, 30)).toEqual({
      main: 'Cu/XLPE 3x185+1x95mm2',
      pe: 'E 95mm2 Cu/PVC - L=30m',
    });
  });

  it('mỗi tủ có lộ ra là một tờ, tờ đầu là MSB', () => {
    const project = firstPreset();
    const calc = calculateSystem(project);
    const sheets = planTemplateSldSheets(project, calc);
    expect(sheets.length).toBeGreaterThan(1);
    expect(sheets[0].title).toContain('TỦ ĐIỆN TỔNG');
  });

  it('DXF có bảng thông số, lớp theo mẫu và ngăn tụ bù riêng', () => {
    const project = firstPreset();
    const calc = calculateSystem(project);
    const dxf = buildTemplateSldDxfString(project, calc, 'ALL', null);
    for (const s of ['NAME PANEL', 'LOAD TYPE', 'Capacity (kW)', 'Demand factor (DF)', 'Demand Capacity (kW)', 'MCCB-3P']) {
      expect(dxf).toContain(s);
    }
    for (const layer of ['\nday\n', '\nTHIETBI\n', '\nKhung\n', '\nE-TEXT\n']) {
      expect(dxf.replace(/\r/g, '')).toContain(layer);
    }
    const hasCap = Object.values(calc.msbsById).some((m) => m.capacitor.enabled && m.capacitor.installedKvar > 0);
    if (hasCap) {
      expect(dxf).toContain('CAPACITOR PANEL');
      expect(dxf).toContain('CONTACTOR');
      expect(dxf).not.toContain('TỦ BÙ\n'); // tụ bù không còn là một cột lộ ra
    }
  });
});
