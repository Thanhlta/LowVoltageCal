import { describe, expect, it } from 'vitest';
import { bmsMeterOf } from '../bmsMeter';
import { calculateSystem } from '../../engine/calculator';
import { buildTemplateSldDxfString } from '../cadSldTemplateExport';
import * as presets from '../../data/presets';
import type { DistributionNode, Project } from '../../types/electrical';

describe('Đồng hồ đa năng MM → BMS theo từng lộ', () => {
  it('mặc định: lộ ≥ 63A tủ MSB có MM + BMS; ô tích ghi đè', () => {
    expect(bmsMeterOf({}, 'MSB', 100)).toEqual({ meter: true, bms: true });
    expect(bmsMeterOf({}, 'MSB', 40)).toEqual({ meter: false, bms: false });
    expect(bmsMeterOf({}, 'MDB', 100)).toEqual({ meter: true, bms: false });
    expect(bmsMeterOf({ bmsMeter: false }, 'MSB', 400)).toEqual({ meter: false, bms: false });
    expect(bmsMeterOf({ bmsMeter: true }, 'DB', 32)).toEqual({ meter: true, bms: true });
  });

  it('bỏ tích toàn bộ lộ MSB → bản vẽ không còn MM/BMS', () => {
    const list: any = (presets as any).PRESET_PROJECTS ?? Object.values(presets).find(Array.isArray);
    const p0 = list[0];
    const project: Project = typeof p0?.build === 'function' ? p0.build() : (p0.project ?? p0);
    const msb = project.substations![0].msbs[0].rootMsb;
    const withAll = buildTemplateSldDxfString(project, calculateSystem(project), 'ALL', null);
    expect(withAll).toContain('\nBMS');
    const off = (n: DistributionNode): DistributionNode => ({ ...n, bmsMeter: false, children: n.children.map(off) });
    project.substations![0].msbs[0].rootMsb = { ...msb, children: msb.children.map(off) };
    const dxf = buildTemplateSldDxfString(project, calculateSystem(project), 'ALL', null).replace(/\r/g, '');
    expect(dxf).not.toMatch(/\nBMS\n/);
  });
});
