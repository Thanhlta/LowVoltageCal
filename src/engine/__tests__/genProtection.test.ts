import { describe, expect, it } from 'vitest';
import { assessGenProtection } from '../genProtection';

// Ví dụ màn hình: MPĐ 125 kVA (Ir ≈ 180A), CB 160A, Ik1 min 0.58 kA
const base = { ik1MinA: 580, breakerInA: 160, unitRatedCurrentA: 180 };

describe('assessGenProtection', () => {
  it('CB nhiệt-từ → cảnh báo, có nút đổi sang LSI với Isd ≤ Ik1min/In và nút PMG/AREP', () => {
    const r = assessGenProtection(base);
    expect(r.ok).toBe(false);
    expect(r.maxIsdMultiple).toBe(3.2); // 3,6 / 1,1 (dung sai ngưỡng cắt ±10%);
    expect(r.action).toMatchObject({ kind: 'SET_GEN_BREAKER_LSI', valueNum: 3.2 });
    expect(r.secondaryAction?.kind).toBe('SET_GEN_EXCITATION_PMG');
  });
  it('LSI với Isd trong giới hạn → đạt', () => {
    expect(assessGenProtection({ ...base, tripUnit: 'LSI', isdMultiple: 3 }).ok).toBe(true);
  });
  it('LSI chỉnh Isd quá cao → vẫn cảnh báo, gợi ý giảm Isd', () => {
    const r = assessGenProtection({ ...base, tripUnit: 'LSI', isdMultiple: 5 });
    expect(r.ok).toBe(false);
    expect(r.recommendation).toContain('giảm Isd');
  });
  it('PMG/AREP: giới hạn theo dòng duy trì 3×Ir', () => {
    const r = assessGenProtection({ ...base, ik1MinA: 1000, excitation: 'PMG_AREP' });
    expect(r.maxIsdMultiple).toBe(3.0); // 3×180/160 / 1,1
    expect(r.secondaryAction).toBeUndefined();
  });
  it('Ik1 min < 1.5×In → không gợi ý LSI, khuyên xử lý cáp / MPĐ', () => {
    const r = assessGenProtection({ ...base, ik1MinA: 200 });
    expect(r.action).toBeUndefined();
    expect(r.recommendation).toContain('tăng tiết diện');
  });
});
