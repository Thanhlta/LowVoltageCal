/**
 * Tách thêm phân đoạn PCCC: không ưu tiên | ACB.3 | PCCC + ACB MBA / MPĐ | ACB.4 | ưu tiên.
 * Báo cháy → ACB.4 mở, nguồn chỉ cấp tải PCCC; lộ ưu tiên không cần ST riêng.
 */
import { describe, expect, it } from 'vitest';
import * as presets from '../../data/presets';
import { calculateSystem } from '../calculator';
import { arrangePriorityBusFeeders } from '../../utils/treeHelpers';
import { buildTemplateSldDxfString } from '../../utils/cadSldTemplateExport';
import type { Project } from '../../types/electrical';

function fireSplitProject(fireSplit = true): Project {
  const list: any = (presets as any).PRESET_PROJECTS ?? Object.values(presets).find(Array.isArray);
  const p0 = list[0];
  const p: Project = structuredClone(typeof p0?.build === 'function' ? p0.build() : (p0.project ?? p0));
  const msb = p.substations![0].msbs[0];
  const kids = msb.rootMsb.children;
  kids.forEach((k) => {
    k.priorityLoad = false;
    delete k.modeRole;
    if (k.category === 'FIRE_PUMP') k.category = 'OTHER';
  });
  kids[0].priorityLoad = true; // lộ ưu tiên (không chạy khi cháy)
  kids[1].modeRole = 'FIRE'; // lộ PCCC
  msb.generator = {
    ...msb.generator,
    enabled: true,
    priorityBusSplit: true,
    fireBusSplit: fireSplit,
    operationMode: 'PRIORITY_ONLY',
  };
  return arrangePriorityBusFeeders(p);
}

describe('Tách phân đoạn PCCC + ACB.4 cắt tải ưu tiên khi cháy', () => {
  it('sắp lộ: không ưu tiên → PCCC → ưu tiên', () => {
    const kids = fireSplitProject().substations![0].msbs[0].rootMsb.children;
    expect(kids[kids.length - 1].priorityLoad).toBe(true);
    expect(kids[kids.length - 2].modeRole).toBe('FIRE');
  });

  it('ACB.4 chọn theo tải phân đoạn ưu tiên; lộ ưu tiên không gắn ST riêng', () => {
    const p = fireSplitProject();
    const calc = calculateSystem(p);
    const g = calc.substations[0].msbs[0].generator;
    const fc = g.fireCoupler!;
    const kids = p.substations![0].msbs[0].rootMsb.children;
    const prio = kids.find((k) => k.priorityLoad)!;
    const fire = kids.find((k) => k.modeRole === 'FIRE')!;
    expect(fc.priorityLineIds).toEqual([prio.id]);
    expect(fc.fireLineIds).toEqual([fire.id]);
    expect(fc.breakerInA).toBeGreaterThanOrEqual(fc.priorityCurrentA);
    expect(fc.breakerFrameA).toBeGreaterThanOrEqual(fc.breakerInA);
    expect(calc.nodesById[prio.id].fireShuntTrip).toBe(false);
    expect(calc.nodesById[prio.id].fireShuntTripReason).toContain('ACB.4');
    expect(calc.nodesById[fire.id].fireShuntTrip).toBe(false);
  });

  it('tắt tùy chọn → không có ACB.4, lộ ưu tiên vẫn gắn ST như cũ', () => {
    const p = fireSplitProject(false);
    const calc = calculateSystem(p);
    expect(calc.substations[0].msbs[0].generator.fireCoupler).toBeUndefined();
    const prio = p.substations![0].msbs[0].rootMsb.children.find((k) => k.priorityLoad)!;
    expect(calc.nodesById[prio.id].fireShuntTrip).toBe(true);
  });

  it('bản vẽ DWG: ACB.4 trên thanh cái, 3 phân đoạn, bảng trạng thái 4 ACB', () => {
    const p = fireSplitProject();
    const dxf = buildTemplateSldDxfString(p, calculateSystem(p), 'ALL', null);
    expect(dxf).toContain('ACB.3-4P');
    expect(dxf).toContain('ACB.4-4P');
    expect(dxf).toContain('PHÂN ĐOẠN PCCC (MBA / MPĐ)');
    expect(dxf).toContain('(CẮT KHI CHÁY)');
    expect(dxf).toContain('TRƯỜNG HỢP 4');
  });

  it('MSB không có lộ không ưu tiên → gộp 1 ACB.3 (cắt khi cháy), lộ ưu tiên sang phía tủ bù, không có ACB.4', () => {
    const p = fireSplitProject();
    const msb = p.substations![0].msbs[0];
    msb.rootMsb.children.forEach((k) => {
      if (k.modeRole !== 'FIRE') k.priorityLoad = true;
    });
    const arranged = arrangePriorityBusFeeders(p);
    const kids = arranged.substations![0].msbs[0].rootMsb.children;
    expect(kids[kids.length - 1].modeRole).toBe('FIRE');
    const calc = calculateSystem(arranged);
    const fc = calc.substations[0].msbs[0].generator.fireCoupler!;
    expect(fc.merged).toBe(true);
    expect(fc.priorityLineIds.length).toBe(kids.length - 1);
    for (const k of kids.slice(0, -1)) expect(calc.nodesById[k.id].fireShuntTripReason).toContain('ACB.3');
    const dxf = buildTemplateSldDxfString(arranged, calc, 'ALL', null);
    expect(dxf).toContain('ACB.3-4P');
    expect(dxf).not.toContain('ACB.4');
    expect(dxf).toContain('PHÂN ĐOẠN PCCC (MBA / MPĐ)');
    expect(dxf).toContain('TRƯỜNG HỢP 4');
  });
});
