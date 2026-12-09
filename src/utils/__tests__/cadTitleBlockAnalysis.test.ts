import { describe, expect, it } from 'vitest';
import type { CadPrimitive } from '../../types/cadTemplate';
import {
  analyzeFrame,
  decodeVni,
  detectLabelFields,
  isVniFontName,
  looksLikeVni,
} from '../cadTitleBlockAnalysis';
import { cleanAutoCadText } from '../cadTitleBlockParser';

const rect = (x: number, y: number, w: number, h: number, closed = false): CadPrimitive => ({
  kind: 'POLYLINE',
  points: [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ],
  closed,
});
const text = (x: number, y: number, t: string, h = 3): CadPrimitive => ({
  kind: 'TEXT',
  x,
  y,
  height: h,
  text: t,
  rotationDeg: 0,
  hAlign: 'LEFT',
  vAlign: 'BOTTOM',
});

describe('VNI → Unicode', () => {
  it('giải mã chữ VNI thường gặp trong khung tên', () => {
    expect(decodeVni('HOAØN COÂNG')).toBe('HOÀN CÔNG');
    expect(decodeVni('HIEÄU CHÆNH')).toBe('HIỆU CHỈNH');
    expect(decodeVni('CHUÛ ÑAÀU TÖ')).toBe('CHỦ ĐẦU TƯ');
    expect(decodeVni('TEÂN BAÛN VEÕ')).toBe('TÊN BẢN VẼ');
    expect(decodeVni('Thieát keá cô sôû')).toBe('Thiết kế cơ sở');
    expect(decodeVni('Taêng tröôûng')).toBe('Tăng trưởng');
  });

  it('không đổi chuỗi đã là Unicode hoặc chữ Latin thường', () => {
    expect(decodeVni('SƠ ĐỒ')).toBe('SƠ ĐỒ');
    expect(decodeVni('DRAWING No:')).toBe('DRAWING No:');
  });

  it('nhận diện font VNI và chuỗi dạng VNI', () => {
    expect(isVniFontName('VHELVCN.TTF')).toBe(true);
    expect(isVniFontName('vni.common.VAVON.ttf')).toBe(true);
    expect(isVniFontName('arial.ttf')).toBe(false);
    expect(looksLikeVni('HOAØN COÂNG')).toBe(true);
    expect(looksLikeVni('HOÀN CÔNG')).toBe(false);
  });
});

describe('cleanAutoCadText', () => {
  it('chỉ \\P là xuống dòng, \\p...; (định dạng đoạn) bị bỏ', () => {
    expect(cleanAutoCadText('\\pxql;ABC\\PDEF')).toBe('ABC\nDEF');
    expect(cleanAutoCadText('\\pxqc;TITLE')).toBe('TITLE');
  });
});

describe('Nhận diện khung bản vẽ & ô tự điền', () => {
  // Khung A1: viền ngoài 841×594, viền trong lề 15/5, dải khung tên 100 bên phải
  const prims: CadPrimitive[] = [
    rect(0, 0, 841, 594),
    rect(15, 5, 821, 584),
    rect(736, 5, 100, 584),
    rect(737, 26, 98, 78), // ô TÊN BẢN VẼ
    rect(737, 6, 98, 10), // ô DRAWING No
    text(739, 99.6, 'TÊN BẢN VẼ/ DRAWING TITLE:'),
    text(742, 9.7, 'DRAWING No:', 2.5),
    text(767, 9.6, 'XYZ-01', 2.2),
    ...Array.from({ length: 5 }, (_, i) => text(740, 300 + i * 10, `GHI CHÚ ${i}`)),
  ];

  it('tìm viền ngoài, dải khung tên bên phải và vùng vẽ', () => {
    const a = analyzeFrame(prims, 841, 594);
    expect(a.frameRect).toEqual({ x: 0, y: 0, w: 841, h: 594 });
    expect(a.titleBlockRect?.x).toBe(736);
    expect(a.drawingArea).toEqual({ x: 15, y: 5, w: 721, h: 584 });
  });

  it('nhận diện ô nhãn, đánh dấu ô đã có nội dung', () => {
    const a = analyzeFrame(prims, 841, 594);
    const fields = detectLabelFields(prims, a, { width: 841, height: 594 });
    const title = fields.find((f) => f.key === 'SHEET_TITLE');
    const no = fields.find((f) => f.key === 'SHEET_NO');
    expect(title?.occupied).toBe(false);
    expect(title?.enabled).toBe(true);
    expect(title!.y).toBeLessThan(99.6);
    expect(title!.y).toBeGreaterThan(26);
    expect(no?.occupied).toBe(true);
    expect(no?.enabled).toBe(false);
    expect(no?.occupiedBy).toEqual([7]);
  });

  it('không có viền kín → không coi là khung trọn bộ', () => {
    expect(analyzeFrame([text(0, 0, 'A'), text(100, 50, 'B')], 100, 50)).toEqual({});
  });
});
