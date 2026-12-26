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
    for (const s of ['3x5A', 'UV/OV', 'EF/OC', 'Power Meter', 'FROM ', 'DỰ PHÒNG KHÔNG GIAN', 'STAR - DELTA STARTER']) {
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

describe('Đầu vào MSB: ATS / liên động, relay chọn được, cuộn cắt ST phía MPĐ', () => {
  const withGen = (ats: 'ATS_4P' | 'ACB_INTERLOCK', relays: 'EF_OC' | 'UV_OV' | 'BOTH') => {
    const project: any = firstPreset();
    for (const s of project.substations ?? []) {
      s.transformer.incomerRelays = relays;
      for (const m of s.msbs) {
        m.generator.enabled = true;
        m.generator.atsInterlockType = ats;
        m.generator.incomerRelays = relays;
      }
    }
    const calc = calculateSystem(project);
    return planTemplateSldSheets(project, calc)[0].rec.prims as any[];
  };
  const texts = (prims: any[]) => prims.filter((p) => p.k === 'text').map((p) => p.value as string);

  it('ATS → khóa chuyển ATS (0/1), không ghi M&E INTERLOCK', () => {
    const t = texts(withGen('ATS_4P', 'BOTH'));
    expect(t.some((s) => /^ATS-\d+A \(4P\)$/.test(s))).toBe(true);
    expect(t).not.toContain('M&E INTERLOCK');
  });

  it('2 ACB liên động → M&E INTERLOCK, không có khóa ATS', () => {
    const t = texts(withGen('ACB_INTERLOCK', 'BOTH'));
    expect(t).toContain('M&E INTERLOCK');
    expect(t.some((s) => /^ATS-\d+A/.test(s))).toBe(false);
  });

  it('relay chỉ EF/OC hoặc chỉ UV/OV; cả MBA và MPĐ đều có ST', () => {
    const ef = texts(withGen('ACB_INTERLOCK', 'EF_OC'));
    expect(ef.filter((s) => s === 'EF/OC').length).toBe(2);
    expect(ef).not.toContain('UV/OV');
    const uv = texts(withGen('ACB_INTERLOCK', 'UV_OV'));
    expect(uv.filter((s) => s === 'UV/OV').length).toBe(2);
    expect(uv).not.toContain('EF/OC');
    const st0 = texts(withGen('ACB_INTERLOCK', 'BOTH')).filter((s) => s === 'ST').length;
    expect(st0).toBeGreaterThanOrEqual(2);
  });
});

describe('Lộ có chống dòng rò', () => {
  it('sơ đồ theo mẫu: RCBO ghi dòng rò và vẽ vòng elip thay ký hiệu CB thường', () => {
    const project = firstPreset();
    const setRcd = (mode: 'ON' | 'OFF') => {
      const visit = (n: any) => {
        if (n.kind === 'LOAD') n.breaker = { ...n.breaker, rcdMode: mode };
        n.children.forEach(visit);
      };
      const p = structuredClone(project) as any;
      visit(p.rootMsb);
      (p.substations ?? []).forEach((s: any) => s.msbs.forEach((m: any) => visit(m.rootMsb)));
      const calc = calculateSystem(p);
      return { calc, prims: planTemplateSldSheets(p, calc).flatMap((s) => s.rec.prims) };
    };
    const on = setRcd('ON');
    const off = setRcd('OFF');
    const rings = (prims: any[]) => prims.filter((x) => x.k === 'pl' && x.closed && x.pts.length === 24).length;
    const withRcd = on.calc.orderedNodes.filter((n) => n.rcd).length;
    expect(withRcd).toBeGreaterThan(0);
    expect(rings(on.prims)).toBe(withRcd);
    expect(on.prims.filter((x: any) => x.k === 'text' && /kA 30mA$/.test(x.value))).toHaveLength(withRcd);
    expect(rings(off.prims)).toBe(0);
    expect(off.prims.some((x: any) => x.k === 'text' && /30mA/.test(x.value))).toBe(false);
  });
});
