import { describe, expect, it } from 'vitest';
import type { DistributionNode } from '../../types/electrical';
import { computeFireShuntTripIds } from '../fireShuntTrip';

const n = (id: string, children: DistributionNode[] = [], extra: Partial<DistributionNode> = {}): DistributionNode =>
  ({
    id,
    code: id,
    name: id,
    kind: children.length ? 'DB' : 'LOAD',
    phase: '3P',
    ratedPowerKw: 10,
    demandFactor: 1,
    cosPhi: 0.85,
    children,
    ...extra,
  }) as unknown as DistributionNode;

describe('Shunt Trip theo tín hiệu báo cháy', () => {
  it('cắt lộ không ưu tiên, giữ bơm PCCC & tải ưu tiên; xét tiếp bên trong tủ hỗn hợp', () => {
    const root = n('MSB', [
      n('DB-HVAC', [n('AHU-1'), n('AHU-2')]), // không ưu tiên → ST cả lộ
      n('FP', [], { category: 'FIRE_PUMP' }), // bơm PCCC → giữ
      n('DB-MIX', [n('EM-LIGHT', [], { priorityLoad: true }), n('SOCKET')]), // tủ hỗn hợp
      n('LIGHT-OFFICE'),
    ]);
    root.kind = 'MSB';
    const ids = computeFireShuntTripIds(root);
    expect([...ids].sort()).toEqual(['DB-HVAC', 'LIGHT-OFFICE', 'SOCKET']);
    // Lộ con của lộ đã gắn ST không gắn thêm
    expect(ids.has('AHU-1')).toBe(false);
    expect(ids.has('FP')).toBe(false);
    expect(ids.has('DB-MIX')).toBe(false);
  });
});
