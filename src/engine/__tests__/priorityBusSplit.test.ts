/**
 * Tách thanh cái MSB: phân đoạn ưu tiên (ACB MBA + ACB MPĐ) và phân đoạn không ưu tiên nối qua
 * ACB liên lạc (theo bản vẽ mẫu SLD).
 */
import { describe, expect, it } from 'vitest';
import * as presets from '../../data/presets';
import { calculateSystem } from '../calculator';
import { arrangePriorityBusFeeders } from '../../utils/treeHelpers';
import { buildTemplateSldDxfString } from '../../utils/cadSldTemplateExport';
import type { Project } from '../../types/electrical';

function splitProject(): Project {
  const list: any = (presets as any).PRESET_PROJECTS ?? Object.values(presets).find(Array.isArray);
  const p0 = list[0];
  const p: Project = structuredClone(typeof p0?.build === 'function' ? p0.build() : (p0.project ?? p0));
  const msb = p.substations![0].msbs[0];
  const kids = msb.rootMsb.children;
  // lộ đầu tiên là tải ưu tiên, các lộ khác không ưu tiên
  kids.forEach((k, i) => {
    k.priorityLoad = i === 0;
    if (k.category === 'FIRE_PUMP') k.category = 'OTHER';
  });
  msb.generator = { ...msb.generator, enabled: true, priorityBusSplit: true, operationMode: 'PRIORITY_ONLY' };
  return p;
}

describe('Tách thanh cái ưu tiên + ACB liên lạc', () => {
  it('tự sắp lộ: không ưu tiên trước, ưu tiên sau', () => {
    const p = arrangePriorityBusFeeders(splitProject());
    const kids = p.substations![0].msbs[0].rootMsb.children;
    expect(kids[kids.length - 1].priorityLoad).toBe(true);
    expect(kids.slice(0, -1).every((k) => !k.priorityLoad)).toBe(true);
  });

  it('ACB liên lạc chọn theo tải phân đoạn không ưu tiên; MPĐ theo tải phân đoạn ưu tiên', () => {
    const calc = calculateSystem(splitProject());
    const g = calc.substations[0].msbs[0].generator;
    const bc = g.busCoupler!;
    expect(bc).toBeDefined();
    expect(bc.priorityLineCodes.length).toBe(1);
    expect(bc.breakerInA).toBeGreaterThanOrEqual(bc.nonPriorityCurrentA);
    expect(bc.breakerFrameA).toBeGreaterThanOrEqual(bc.breakerInA);
    expect(g.requiredKva).toBeCloseTo(bc.priorityKva, 0);
  });

  it('bản vẽ DWG: ACB.3 trên thanh cái, 2 phân đoạn, bảng trạng thái 3 ACB', () => {
    const p = splitProject();
    const dxf = buildTemplateSldDxfString(p, calculateSystem(p), 'ALL', null);
    expect(dxf).toContain('ACB.3-4P');
    expect(dxf).toContain('PHÂN ĐOẠN KHÔNG ƯU TIÊN');
    expect(dxf).toContain('PHÂN ĐOẠN ƯU TIÊN');
  });

  it('tủ không ưu tiên chứa phụ tải ưu tiên bên trong → cảnh báo', () => {
    const p = splitProject();
    const second = p.substations![0].msbs[0].rootMsb.children.find((k) => !k.priorityLoad && k.children.length > 0);
    if (!second) return;
    second.children[0].priorityLoad = true;
    const g = calculateSystem(p).substations[0].msbs[0].generator;
    expect(g.issues.some((i) => i.code === 'GEN_SPLIT_HIDDEN_PRIORITY')).toBe(true);
  });
});

describe('Cờ priorityFed lộ ưu tiên (chữ cáp đỏ chỉ dành cho PCCC)', () => {
  it('bộ tính đánh dấu priorityFed cho lộ ưu tiên và các lộ con của nó, không cho lộ thường', () => {
    const p = splitProject();
    const calc = calculateSystem(p);
    const kids = p.substations![0].msbs[0].rootMsb.children;
    const prio = kids.find((k) => k.priorityLoad)!;
    const normal = kids.find((k) => !k.priorityLoad)!;
    expect(calc.nodesById[prio.id].priorityFed).toBe(true);
    for (const ch of prio.children) expect(calc.nodesById[ch.id].priorityFed).toBe(true);
    expect(calc.nodesById[normal.id].priorityFed).toBeFalsy();
  });

  it('MPĐ cấp toàn bộ tải → không tô đỏ', () => {
    const p = splitProject();
    const g = p.substations![0].msbs[0].generator;
    p.substations![0].msbs[0].generator = { ...g, priorityBusSplit: false, operationMode: 'ALL_LOADS' };
    const calc = calculateSystem(p);
    expect(Object.values(calc.nodesById).some((r) => r.priorityFed)).toBe(false);
  });

  it('bản vẽ DWG: chữ cáp đỏ (ACI 1) chỉ cho lộ PCCC (cáp chống cháy), lộ ưu tiên giữ màu thường', () => {
    const p = splitProject();
    const kids = p.substations![0].msbs[0].rootMsb.children;
    const fire = kids.find((k) => !k.priorityLoad)!;
    fire.modeRole = 'FIRE';
    const calc = calculateSystem(p);
    const prio = kids.find((k) => k.priorityLoad)!;
    const dxf = buildTemplateSldDxfString(p, calc, 'ALL', null).replace(/\r/g, '');
    // Thực thể MTEXT chứa nhãn: đoạn từ "MTEXT" gần nhất phía trước tới nhãn
    const blocksOf = (label: string) => {
      const key = label.split('+1E')[0].replace(/mm²/g, 'mm2');
      const out: string[] = [];
      for (let i = dxf.indexOf(key); i >= 0; i = dxf.indexOf(key, i + 1)) {
        out.push(dxf.slice(dxf.lastIndexOf('MTEXT', i), i));
      }
      return out;
    };
    const red = (b: string) => /\n\s*62\s*\n\s*1\s*\n/.test(b);
    const fireLabel = calc.nodesById[fire.id].cableLabel;
    expect(fireLabel).toContain('PVC-Fr');
    expect(blocksOf(fireLabel).some(red)).toBe(true);
    expect(blocksOf(calc.nodesById[prio.id].cableLabel).some(red)).toBe(false);
  });
});
