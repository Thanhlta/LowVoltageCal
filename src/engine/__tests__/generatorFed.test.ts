/**
 * Đánh dấu tủ / phụ tải được cấp từ máy phát (mục 3).
 */
import { describe, expect, it } from 'vitest';
import { createBlankProject, createNewPanelNode, DEFAULT_GENERATOR } from '../../data/presets';
import { calculateSystem } from '../calculator';
import type { Project } from '../../types/electrical';

/** MSB → DB-01 (ưu tiên) → F01.1 ; MSB → DB-02 → F02.1 (thường) + F02.2 bơm PCCC */
function project(mode: 'PRIORITY_ONLY' | 'ALL_LOADS', enabled = true): Project {
  const p = createBlankProject();
  const msb = p.substations![0].msbs[0];
  const db1 = createNewPanelNode('DB', 1);
  db1.priorityLoad = true;
  const db2 = createNewPanelNode('DB', 2);
  const pump = { ...db2.children[0], id: 'pump', code: 'F02.2', category: 'FIRE_PUMP' as const };
  db2.children = [db2.children[0], pump];
  msb.rootMsb.children = [db1, db2];
  msb.generator = { ...DEFAULT_GENERATOR, enabled, operationMode: mode };
  return p;
}

const fedCodes = (p: Project) =>
  calculateSystem(p)
    .orderedNodes.filter((n) => n.fedByGenerator)
    .map((n) => n.code)
    .sort();

describe('fedByGenerator', () => {
  it('chế độ tải ưu tiên: tủ ưu tiên + toàn bộ nút con, bơm PCCC; không gồm MSB và tủ thường', () => {
    expect(fedCodes(project('PRIORITY_ONLY'))).toEqual(['DB-01', 'F01.1', 'F02.2']);
  });

  it('chế độ cấp toàn bộ tải: mọi nút kể cả MSB', () => {
    const all = calculateSystem(project('ALL_LOADS')).orderedNodes;
    expect(all.every((n) => n.fedByGenerator)).toBe(true);
  });

  it('máy phát tắt: không nút nào', () => {
    expect(fedCodes(project('PRIORITY_ONLY', false))).toEqual([]);
  });
});
