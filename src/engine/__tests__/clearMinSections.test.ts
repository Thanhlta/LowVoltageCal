import { describe, expect, it } from 'vitest';
import * as presets from '../../data/presets';
import { autoFixProject, clearMinCableSections, countMinCableSections } from '../autoFix';

const base = () => {
  const list: any = (presets as any).PRESET_PROJECTS;
  const p0 = list[0];
  return structuredClone(typeof p0?.build === 'function' ? p0.build() : (p0.project ?? p0));
};

describe('Xóa tiết diện tối thiểu đã lưu', () => {
  it('xóa hết giá trị tối thiểu, giữ nguyên cáp chọn tay và cấu trúc cây', () => {
    const p = base();
    const msb = p.substations[0].msbs[0].rootMsb;
    msb.children[0].cable.minTotalSectionMm2 = 95;
    msb.children[0].children[0] && (msb.children[0].children[0].cable.minTotalSectionMm2 = 16);
    const before = countMinCableSections(p);
    expect(before).toBeGreaterThan(0);
    const { project, count } = clearMinCableSections(p);
    expect(count).toBe(before);
    expect(countMinCableSections(project)).toBe(0);
    expect(project.substations![0].msbs[0].rootMsb.children.length).toBe(msb.children.length);
    // dự án gốc không bị sửa
    expect(countMinCableSections(p)).toBe(before);
  });

  it('dự án không có giá trị tối thiểu → đếm 0', () => {
    const r = autoFixProject(base());
    const { project } = clearMinCableSections(r.project);
    expect(countMinCableSections(project)).toBe(0);
  });
});
