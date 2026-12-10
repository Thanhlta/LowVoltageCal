import { describe, expect, it } from 'vitest';
import { mccbLetThroughI2t } from '../../data/letThrough';

describe('I²t hạn dòng theo catalogue hãng', () => {
  it('Schneider NSX: chọn đường cong theo khung định mức', () => {
    const small = mccbLetThroughI2t('SCHNEIDER' as never, 'ComPacT NSX100–250', 100, 25);
    const big = mccbLetThroughI2t('SCHNEIDER' as never, 'ComPacT NSX100–250', 250, 25);
    expect(small.fromCatalogue).toBe(true);
    expect(small.i2t).toBeCloseTo(5.6e5, -3);
    expect(big.i2t).toBeCloseTo(7.2e5, -3);
  });
  it('nội suy log–log giữa 10 và 25 kA', () => {
    const r = mccbLetThroughI2t('ABB' as never, 'Tmax XT5', 400, 15.8);
    expect(r.i2t).toBeGreaterThan(1.6e6);
    expect(r.i2t).toBeLessThan(2.6e6);
  });
  it('dòng chưa có số liệu hãng → ước lượng chung', () => {
    const r = mccbLetThroughI2t('MITSUBISHI' as never, 'NF250-SV', 200, 25);
    expect(r.fromCatalogue).toBe(false);
    expect(r.i2t).toBeCloseTo(8e5, -3);
  });
});
