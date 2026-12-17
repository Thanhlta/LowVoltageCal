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

describe('Đầu vào tủ & bộ khởi động theo 3 loại SĐNL mẫu', () => {
  it('quy tắc đo lường / relay đầu vào tủ nhánh', async () => {
    const { subIncomerStyle } = await import('../cadSldTemplateExport');
    expect(subIncomerStyle('MDB', 'MCCB')).toEqual({ meter: 'MM', relay: 'OCEF' });
    expect(subIncomerStyle('DB', 'ACB')).toEqual({ meter: 'MM', relay: 'OCEF' });
    expect(subIncomerStyle('DB', 'MCCB')).toEqual({ meter: 'VA', relay: 'NONE' });
    expect(subIncomerStyle('DB', 'MCCB', 'ELR')).toEqual({ meter: 'VA', relay: 'ELR' });
    expect(subIncomerStyle('MDB', 'ACB', 'NONE')).toEqual({ meter: 'MM', relay: 'NONE' });
  });

  it('MSB có đèn báo pha, relay & Power Meter; tủ nhánh có FROM, đèn pha, chú thích khởi động, bảng gọn', () => {
    const project = firstPreset();
    let n = 0;
    const tag = (node: any) => {
      if (node.kind === 'LOAD' && node.category === 'MOTOR') node.starter = n++ % 2 ? 'SD' : 'VFD';
      else if (node.kind === 'LOAD' && !['FIRE_PUMP', 'SMOKE_FAN', 'HVAC'].includes(node.category)) node.starter = 'TPR';
      node.children.forEach(tag);
    };
    tag(project.rootMsb);
    for (const s of project.substations ?? []) for (const m of s.msbs) tag(m.rootMsb);
    const calc = calculateSystem(project);
    const dxf = buildTemplateSldDxfString(project, calc, 'ALL', null);
    for (const s of ['3x6A', 'UV/OV', 'EF/OC', 'Power Meter', 'Fuse', 'FROM ', 'DỰ PHÒNG KHÔNG GIAN', 'STAR - DELTA STARTER']) {
      expect(dxf).toContain(s);
    }
    // Tải không phải động cơ (chiếu sáng…) không được vẽ ô khởi động dù có giá trị
    const motorCount = JSON.stringify(project).match(/"category":"MOTOR"/g)?.length ?? 0;
    expect(motorCount).toBeGreaterThan(0);
    expect(dxf).not.toContain('THYRISTOR CONTROL HEATER');
  });

  it('đọc ô Excel "Khởi động"', async () => {
    const { parseMotorStarter, isStarterEligible } = await import('../motorStarter');
    expect(parseMotorStarter('Biến tần')).toBe('VFD');
    expect(parseMotorStarter('S/D')).toBe('SD');
    expect(parseMotorStarter('Sao - tam giác')).toBe('SD');
    expect(parseMotorStarter('DOL')).toBe('DOL');
    expect(parseMotorStarter('Khởi động mềm')).toBe('SOFT');
    expect(parseMotorStarter('')).toBeUndefined();
    expect(isStarterEligible({ kind: 'LOAD', category: 'MOTOR' })).toBe(true);
    expect(isStarterEligible({ kind: 'LOAD', category: 'LIGHTING' })).toBe(false);
    expect(isStarterEligible({ kind: 'DB', category: 'MOTOR' })).toBe(false);
  });
});

describe('Relay đầu vào tủ DB: ELR qua ZCT', () => {
  it('tủ DB chọn ELR → DXF có ZCT và ELR', () => {
    const project = firstPreset();
    const setElr = (node: any) => {
      if (node.kind === 'DB') node.incomerRelay = 'ELR';
      node.children.forEach(setElr);
    };
    setElr(project.rootMsb);
    for (const s of project.substations ?? []) for (const m of s.msbs) setElr(m.rootMsb);
    const dxf = buildTemplateSldDxfString(project, calculateSystem(project), 'ALL', null);
    expect(dxf).toContain('ZCT');
    expect(dxf).toContain('ELR');
  });
});
