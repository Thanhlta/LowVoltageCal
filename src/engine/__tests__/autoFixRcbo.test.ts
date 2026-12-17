import { describe, expect, it } from 'vitest';
import * as presets from '../../data/presets';
import { autoFixProject } from '../autoFix';
import { calculateSystem } from '../calculator';

const baseProject = () => {
  const list: any = (presets as any).PRESET_PROJECTS ?? Object.values(presets).find(Array.isArray);
  const p0 = list[0];
  return structuredClone(typeof p0?.build === 'function' ? p0.build() : (p0.project ?? p0));
};

/** Thêm 1 tủ ở xa với 1 đèn + 1 ổ cắm để tạo lỗi sụt áp do tuyến cấp tủ */
const withFarPanel = () => {
  const p = baseProject();
  const msb = p.substations[0].msbs[0].rootMsb;
  const db = structuredClone(msb.children.find((c: any) => c.kind === 'DB'));
  const tpl = db.children[0];
  const mk = (id: string, category: string, kw: number, phase: string) => ({
    ...structuredClone(tpl), id, code: id, name: id, category, ratedPowerKw: kw, phase, children: [],
    cable: { ...tpl.cable, lengthM: 25, autoSelect: true, preferredRuns: undefined },
    breaker: { ...tpl.breaker, autoSelect: true, rcdMode: undefined },
  });
  Object.assign(db, {
    id: 'far-db', code: 'DB-FAR',
    children: [mk('far-light', 'LIGHTING', 2, '1P_L1'), mk('far-so', 'SOCKET', 3, '1P_L2'), mk('far-m', 'MOTOR', 30, '3P')],
    cable: { ...db.cable, lengthM: 260, autoSelect: true, preferredRuns: undefined },
    breaker: { ...db.breaker, autoSelect: true },
  });
  msb.children.push(db);
  return p;
};

describe('RCBO cho lộ ổ cắm', () => {
  it('lộ ổ cắm tự động dùng RCBO 30mA, lộ chiếu sáng không', () => {
    const c = calculateSystem(withFarPanel());
    expect(c.nodesById['far-so'].rcd?.device).toBe('RCBO');
    expect(c.nodesById['far-so'].rcd?.idnMa).toBe(30);
    expect(c.nodesById['far-so'].breakerLabel).toMatch(/^RCBO/);
    expect(c.nodesById['far-light'].rcd).toBeUndefined();
  });
});

describe('Tự động khắc phục', () => {
  it('đèn không bị phóng cáp lên cỡ lớn nhất khi sụt áp cấp trên đã vượt ngưỡng', () => {
    const c = calculateSystem(withFarPanel());
    const light = c.nodesById['far-light'];
    expect(light.selectedRuns * light.selectedSectionMm2).toBeLessThan(50);
  });

  it('chia ngân sách sụt áp theo cấp: tuyến cấp tủ xa tự lớn, lộ đèn không lỗi sụt áp ngay khi tính', () => {
    const p = withFarPanel();
    const c = calculateSystem(p);
    const light = c.nodesById['far-light'];
    const db = c.nodesById['far-db'];
    // Tủ có tải chiếu sáng → ngân sách nhánh theo giới hạn chiếu sáng; tuyến 260m chỉ dùng 1/2 phần đó
    expect(light.issues.some((i) => i.code === 'VOLTAGE_DROP')).toBe(false);
    expect(light.cumulativeDropPercent).toBeLessThanOrEqual(light.allowedDropPercent);
    expect(db.segmentDropPercent).toBeLessThanOrEqual(light.allowedDropPercent / 2);
    expect(db.selectedSectionMm2 * db.selectedRuns).toBeGreaterThan(light.selectedSectionMm2);
    // Tự động khắc phục không làm tệ hơn
    const r = autoFixProject(p);
    expect(r.after.fail).toBeLessThanOrEqual(r.before.fail);
  });
});
