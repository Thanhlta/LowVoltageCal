import { describe, expect, it } from 'vitest';
import type { DistributionNode } from '../../types/electrical';
import { computeFireShuntTrip, computeFireShuntTripIds, markFireShuntTrip } from '../fireShuntTrip';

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
  it('chế độ Cháy: cắt lộ không PCCC (kể cả tải ưu tiên thường), giữ bơm PCCC & chiếu sáng sự cố', () => {
    const root = n('MSB', [
      n('DB-HVAC', [n('AHU-1'), n('AHU-2')]), // không ưu tiên → ST cả lộ
      n('FP', [], { category: 'FIRE_PUMP' }), // bơm PCCC → giữ
      n('DB-MIX', [n('EM-LIGHT', [], { modeRole: 'ALWAYS' }), n('SOCKET')]), // tủ hỗn hợp
      n('SERVER', [], { priorityLoad: true }), // ưu tiên (chạy MPĐ) nhưng không phải PCCC → cắt khi cháy
      n('SMOKE', [], { category: 'SMOKE_FAN' }), // quạt hút khói → giữ
      n('LIGHT-OFFICE'),
    ]);
    root.kind = 'MSB';
    const ids = computeFireShuntTripIds(root);
    expect([...ids].sort()).toEqual(['DB-HVAC', 'LIGHT-OFFICE', 'SERVER', 'SOCKET']);
    // Lộ con của lộ đã gắn ST không gắn thêm
    expect(ids.has('AHU-1')).toBe(false);
    expect(ids.has('FP')).toBe(false);
    expect(ids.has('DB-MIX')).toBe(false);
  });

  it('chọn cứng Có / Không và cảnh báo khi ép ST lên lộ có tải ưu tiên', () => {
    const root = n('MSB', [
      n('DB-HVAC', [n('AHU-1'), n('AHU-2', [], { fireShuntTripMode: 'ON' })], { fireShuntTripMode: 'OFF' }),
      n('FP', [], { category: 'FIRE_PUMP', fireShuntTripMode: 'ON' }),
    ]);
    const d = computeFireShuntTrip(root);
    expect(d.get('DB-HVAC')?.shuntTrip).toBe(false); // OFF → giữ, xét tiếp bên trong
    expect(d.get('AHU-1')?.shuntTrip).toBe(true); // AUTO bên trong tủ không ST
    expect(d.get('AHU-2')?.shuntTrip).toBe(true);
    expect(d.get('FP')).toMatchObject({ shuntTrip: true, conflict: true });
    expect(computeFireShuntTrip(root, false).size).toBe(0); // tắt cấp dự án
  });

  it('ghi kết quả & cảnh báo vào kết quả tính', () => {
    const root = n('MSB', [n('FP', [], { category: 'FIRE_PUMP', fireShuntTripMode: 'ON' }), n('L1')]);
    const mk = () => ({ issues: [], status: 'PASS' }) as any;
    const nodesById: Record<string, any> = { MSB: mk(), FP: mk(), L1: mk() };
    markFireShuntTrip(root, nodesById, { fireShuntTripEnabled: true } as any);
    expect(nodesById.L1.fireShuntTrip).toBe(true);
    expect(nodesById.FP.status).toBe('WARNING');
    expect(nodesById.FP.issues[0].code).toBe('FIRE_SHUNT_TRIP_ON_ESSENTIAL');
    expect(nodesById.MSB.fireShuntTrip).toBeUndefined();
  });
});
