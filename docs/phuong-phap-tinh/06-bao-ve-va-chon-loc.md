# 06. Bảo vệ chống điện giật, ổn định nhiệt, chọn lọc, SPD, cắt PCCC

Mã nguồn:
- `src/engine/calculator.ts` (`evaluateSegment`, `magTripMultiplier`)
- `src/data/letThrough.ts`
- `src/engine/spd.ts`
- `src/engine/fireShuntTrip.ts`
- `src/engine/genProtection.ts`
- `src/utils/incomerRelay.ts`

## 1. Cắt nguồn tự động: kiểm tra cắt từ và Lmax (IEC 60364-4-41)

**Ngưỡng cắt từ đảm bảo cắt** (lấy cận trên của dung sai) và cận dưới (dùng cho chọn lọc):

| Thiết bị | Ngưỡng chắc chắn cắt, dùng cho Ik1 / Lmax | Ngưỡng thấp nhất, dùng cho chọn lọc |
|---|---|---|
| MCB đặc tính B (IEC 60898-1) | 5 × In | 3 × In |
| MCB đặc tính C | 10 × In | 5 × In |
| MCB đặc tính D | 20 × In | 10 × In |
| MCCB nhiệt – từ (10 In ± 20%) | 12 × In | 8 × In |
| ACB / MCCB bộ cắt điện tử (Isd chỉnh 1,5–10 × Ir, mặc định 8; dung sai ± 10%) | 1,1 × Isd (mặc định 8,8 × In) | 7,2 × In |

- **`MAG_TRIP` (cảnh báo):** Ik1 min < ngưỡng chắc chắn cắt, và lộ **không có RCD**.
  - Lộ có RCD 30 mA được miễn kiểm tra này (IEC 60364-4-41 §411.4.5).
- **Bộ cắt điện tử (từ 16/12/2026):** ACB luôn là điện tử; MCCB từ 100 A trở lên có thể chọn bộ cắt điện tử (Micrologic, ETS…).
  - Ngưỡng ngắn mạch có trễ Isd = k × Ir, trễ tsd ≤ 0,4 s, nên đạt thời gian cắt nguồn của IEC 60364-4-41 cho cả lộ cuối (0,4 s) và lộ phân phối (5 s).
  - Điều kiện cắt nguồn: Ik1 min ≥ 1,1 × Isd.
  - **Giới hạn chọn lọc dòng không giảm theo Isd** (vẫn 7,2 × In): chọn lọc với CB phía dưới dựa vào trễ thời gian tsd.
  - Isd tối thiểu khi đề xuất: động cơ / HVAC / bơm / quạt 6 × Ir (dòng khởi động), tủ 3 × Ir, tải khác 2 × Ir.
- **Lmax:** chiều dài lớn nhất để Ik1 min cuối tuyến còn ≥ ngưỡng cắt. Tính từ phương trình |Z_trên + L·z'| = c_min·U0 / I_m.
- **Gợi ý sửa** (theo thứ tự ưu tiên):
  - Đổi sang MCB đặc tính B, nếu Ik1 min ≥ 5 In.
  - ACB / MCCB ≥ 100 A: dùng bộ cắt điện tử, chỉnh Isd = Ik1 min / (1,1 × In), làm tròn xuống bước 0,5, tối đa 10 và không thấp hơn Isd tối thiểu ở trên.
  - Tăng tiết diện nhỏ nhất đạt Lmax ≥ L.
  - Thêm RCD.
- **RCD tự động:**
  - Chế độ ON, hoặc chế độ AUTO với lộ ổ cắm (SOCKET): RCBO, hoặc MCCB + RCD 30 mA loại A.
  - Không gắn RCD cho ACB.
- **Chưa kiểm tra** thời gian cắt 0,4 s / 5 s một cách tường minh. Phần mềm chỉ so sánh với ngưỡng cắt tức thời.

## 2. Ổn định nhiệt khi ngắn mạch (IEC 60364-4-43)

```
S_min = √(I²t) / k        đạt khi S × số sợi ≥ S_min, nếu không báo THERMAL_SC (lỗi)
k: Cu/XLPE 143 · Cu/PVC 115 · Al/XLPE 94 · Al/PVC 76
Dòng sự cố = Ik3 tại thanh cái đặt CB (lộ 1 pha lấy 0,85 × Ik3)
```

| Thiết bị | Năng lượng I²t |
|---|---|
| MCB | Theo In, quy về 10 kA: ≤ 16 A: 35 000; ≤ 32 A: 65 000; ≤ 63 A: 115 000; lớn hơn: 180 000 A²s. Nhân (Ik/10)^1,15, chặn trên bởi Ik² × 0,015. |
| MCCB ≤ 630 A | min(đường I²t cắt giới hạn của hãng, Ik² × t). t = 0,015 s (≤ 100 A), 0,025 s (≤ 250 A), 0,045 s (lớn hơn). Đường I²t có cho Schneider CVS/NSX, ABB XT1–XT5, nội suy log–log; không có dữ liệu thì dùng công thức gần đúng. |
| MCCB > 630 A | S = Ik × √0,045 / k |
| ACB | S = Ik × √0,1 / k |

## 3. Chọn lọc giữa CB trên và CB dưới (IEC 60947-2 phụ lục A, dạng đơn giản)

```
tỷ số = In_trên / In_dưới
Is    = In_trên × ngưỡng cắt từ thấp nhất của CB trên
TOÀN PHẦN : tỷ số ≥ 1,6 và (CB trên là ACB hoặc điện tử có trễ, hoặc Ik3 tại thanh cái ≤ Is)
MỘT PHẦN  : tỷ số ≥ 1,6, các trường hợp còn lại            → không báo lỗi
KHÔNG     : tỷ số < 1,6                                     → SELECTIVITY (cảnh báo)
```

- **Gợi ý:**
  - Giảm CB lộ về cấp chuẩn của Kat·Ib, nếu làm vậy đạt tỷ số 1,6.
  - Tăng CB trên.
- **CB tổng sau MBA:** không được vượt cấp chuẩn của 1,25 × In MBA. Khi đó phần mềm khuyên dùng bảo vệ LSI có các bậc thời gian.
- **Chưa xét:**
  - chọn lọc năng lượng;
  - bảng chọn lọc của hãng;
  - phối hợp cascading / back-up. Mọi CB đều phải có Icu ≥ 1,05 × Ik3.

## 4. Chống sét lan truyền SPD

Tiêu chuẩn: IEC 60364-5-53 §534, IEC 61643-11/-12, IEC 62305, TCVN 9385. Hệ TN-S, đấu nối kiểu "3+1".

**Cách chọn loại SPD:**
- **Tủ MSB:** Type 1+2 nếu công trình có hệ thống chống sét ngoài, ngược lại Type 2.
- **Tủ khác:** Type 2, bắt buộc khi cáp cấp tủ dài ≥ 10 m. Có thể chọn tay T1_T2 / T2 / T3.
- **Iimp theo cấp chống sét:** cấp I 25 kA, cấp II 18,75 kA, cấp III / IV 12,5 kA.
- **Uc:** giá trị nhỏ nhất trong {150, 275, 320, 385, 440} V mà ≥ 1,1 × U0, ra 275 V.
- **Dây nối SPD:** ≤ 0,5 m.

| Bộ | In (kA) | Imax (kA) | Up (kV) | CB dự phòng tối đa (A) | Dây tiếp địa (mm²) |
|---|---|---|---|---|---|
| T1+T2 | 20 | 50 | 2,5 | 100 | 16 |
| T2 tủ chính | 20 | 40 | 1,5 | 63 | 6 |
| T2 tủ nhánh | 10 | 20 | 1,5 | 32 | 6 |
| T3 | 3 | 6 | 1,0 | 16 | 4 |

## 5. Cắt điện tải không thiết yếu khi cháy (shunt trip)

- **"Thiết yếu"** là nhánh có tải chạy ở chế độ FIRE.
- **AUTO:** gắn cuộn cắt shunt cho nhánh không thiết yếu. Với nhánh thiết yếu, phần mềm không gắn mà xét tiếp các nhánh con.
- **Bật tay shunt trip cho nhánh thiết yếu** → `FIRE_SHUNT_TRIP_ON_ESSENTIAL` (cảnh báo).
- Tắt toàn dự án bằng `fireShuntTripEnabled = false`.

## 6. Rơ le lộ vào

Chế độ AUTO: tủ MDB hoặc lộ vào dùng ACB thì có rơ le OC / EF, các trường hợp khác không có. Có thể chọn tay ELR / OCEF / NONE. Phần mềm chưa tính chỉnh định rơ le.
