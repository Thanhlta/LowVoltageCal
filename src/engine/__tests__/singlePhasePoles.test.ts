/** Số cực CB lộ 1 pha: tải thường MCB 1P, Control MCB 2P, ổ cắm RCBO 2P, tủ 1 pha 2P */
import { describe, expect, it } from 'vitest';
import { singlePhaseBreakerPoles } from '../calculator';

describe('singlePhaseBreakerPoles', () => {
  it('tải 1 pha thường dùng MCB 1P', () => {
    expect(singlePhaseBreakerPoles({ kind: 'LOAD', name: 'Đèn khu A' }, 'MCB')).toBe('1P');
    expect(singlePhaseBreakerPoles({ kind: 'LOAD', name: 'FCU-01' }, 'MCB')).toBe('1P');
  });
  it('Control dùng MCB 2P', () => {
    expect(singlePhaseBreakerPoles({ kind: 'LOAD', name: 'Control' }, 'MCB')).toBe('2P');
    expect(singlePhaseBreakerPoles({ kind: 'LOAD', name: 'Điều khiển AHU' }, 'MCB')).toBe('2P');
  });
  it('ổ cắm RCBO, MCCB 1 pha và tủ 1 pha giữ 2P', () => {
    expect(singlePhaseBreakerPoles({ kind: 'LOAD', name: 'Ổ cắm' }, 'RCBO')).toBe('2P');
    expect(singlePhaseBreakerPoles({ kind: 'LOAD', name: 'Tải lớn' }, 'MCCB')).toBe('2P');
    expect(singlePhaseBreakerPoles({ kind: 'DB', name: 'DB-1P' }, 'MCB')).toBe('2P');
  });
});
