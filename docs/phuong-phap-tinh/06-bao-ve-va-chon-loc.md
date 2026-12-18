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

## 3. Chọn lọc giữa CB trên và CB dưới (IEC 60947-2 phụ lục A)

**Bảng chọn lọc của hãng (từ 18/12/2026).** Khi hãng CB là Schneider và cả hai CB thuộc dòng có trong bảng, phần mềm tra giới hạn chọn lọc Is của hãng thay cho ước tính:

- **Nguồn:** Schneider Electric LVPED318033EN *Selectivity, Cascading and Coordination Guide* (bản 08/2026), 380–415 V AC. Dùng các trang A-29, A-31, A-33 (iC60 / iC60), A-66, A-70 (NSX TM-D / iC60, iC60 RCBO, NSX), A-68, A-71 (NSX MicroLogic / …), A-72 (NSX400–630 MicroLogic / …). Tổng cộng khoảng 1.300 cặp CB, trong `src/data/selectivitySchneider.ts`.
- **Cách lấy số liệu:** trích tự động từ PDF theo toạ độ chữ, kiểm tra chéo từng hàng với công cụ đọc PDF thứ hai (364/364 hàng khớp), không sửa tay. Đối chiếu đúng hai ví dụ mẫu ở trang A-1: NSX100F TM-D 100 A / iC60N C32 → Is = 1 kA; NSX100F MicroLogic 100 A / iC60N C32 → toàn phần.
- **Đánh giá:** ô "T" hoặc Is ≥ Ik3 tại thanh cái tủ → toàn phần; Is < Ik3 → một phần; ô trống → không chọn lọc. Nhãn ghi trang bảng, vd "bảng Schneider A-66: NSX100 TM-D 63A / iC60 32A".
- **Cỡ không có trong bảng:** dùng cột CB trên nhỏ hơn gần nhất và hàng CB dưới lớn hơn gần nhất (bảo thủ). Ô trùng (vd NSX100 B/F và N/H) lấy giá trị nhỏ hơn.
- **Ánh xạ dòng sản phẩm** theo đúng CB được đề xuất: MCB ≤ 63 A → Acti9 iC60 (lộ có RCBO → hàng iC60 RCBO); MCCB ≤ 250 A, Icu ≥ 36 kA → ComPacT NSX100–250 (TM-D, hoặc MicroLogic nếu chọn bộ cắt điện tử); MCCB 315–630 A → ComPacT NSX400/630, **luôn là MicroLogic** (Schneider không có bản nhiệt-từ ở cỡ này).
- **Chưa có bảng → ước tính như dưới:** EasyPact CVS / MVS (không có trong tài liệu này), ACB, hãng khác, MCCB < 16 A, iC60 RCBO dưới iC60.
- **Giả định của hãng:** CB trên MicroLogic đặt Isd = 10 × Ir, tức thời "standard".

**Ước tính khi không có bảng hãng:**

```
tỷ số = In_trên / In_dưới
Is    = In_trên × ngưỡng cắt từ thấp nhất của CB trên
TOÀN PHẦN : tỷ số ≥ 1,6 và (CB trên là ACB hoặc điện tử có trễ, hoặc Ik3 tại thanh cái ≤ Is)
MỘT PHẦN  : tỷ số ≥ 1,6, các trường hợp còn lại            → lộ thường: không báo; lộ PCCC: SELECTIVITY_PARTIAL (cảnh báo)
KHÔNG     : tỷ số < 1,6                                     → lộ thường: SELECTIVITY (ghi chú); lộ PCCC: cảnh báo
```

- **Vì sao lộ thường chỉ là ghi chú** (từ 18/12/2026): chọn lọc không phải điều kiện an toàn. An toàn được kiểm tra riêng (Icu, ổn định nhiệt, cắt nguồn tự động). Chọn lọc chỉ ảnh hưởng **liên tục cấp điện**: sự cố lớn có thể làm cắt cả CB tủ. Sự cố thực tế ở cuối dây thường nhỏ hơn Ik3 tại thanh cái, và chọn lọc năng lượng của CB hạn dòng thường tốt hơn ước tính.
- **Lộ PCCC / phải chạy khi cháy** (cùng tiêu chí cáp chống cháy): sự cố ở một mạch không được làm mất các mạch an toàn khác (IEC 60364-5-56 §560.7, QCVN 06:2022), nên cần chọn lọc **toàn phần**. Một phần hoặc không chọn lọc đều báo cảnh báo, kèm phương án xử lý **xếp theo chi phí tăng dần** và nút áp dụng:
  1. **Tăng cỡ CB cấp trên cùng loại** (nhiệt-từ) tới cỡ nhỏ nhất mà bảng hãng cho "T" hoặc Is ≥ Ik3 tại tủ (≤ 2,5 × cỡ cần cho tỷ số 1,6); nhắc kiểm tra cáp cấp tủ Iz ≥ In mới.
  2. **Giữ cỡ, đổi bộ cắt sang MicroLogic** (ComPacT NSX100–250) nếu bảng hãng cho toàn phần — không đổi cáp; hoặc **đổi EasyPact CVS sang ComPacT NSX** cùng cỡ (Icu ≥ 36 kA) nếu bảng NSX cho toàn phần.
  3. Không có bảng hãng: **CB nhiệt-từ cấp trên đủ lớn** theo ước tính (Is ≥ Ik3).
  4. Không có cách đổi CB hợp lý (vd CB lộ bằng CB cấp tủ): **cấp trực tiếp** lộ PCCC từ tủ phía trên, bỏ CB cấp tủ trung gian.
  5. **Cuối cùng, chi phí cao nhất:** CB cấp trên bộ cắt điện tử LSI có trễ ngắn hạn, Ir = max(1,6 × In dưới; In hiện tại; 16 A).
  - "Tự động khắc phục" **không** tự áp dụng phương án nào — người thiết kế chọn (các phương án đều tăng chi phí).
- **Cỡ CB trên gợi ý:**
  - Chọn lọc một phần: cấp chuẩn ≥ 1,6 × In dưới.
  - Toàn phần bằng CB nhiệt-từ: cấp chuẩn nhỏ nhất có In × bội số cắt từ thấp nhất ≥ Ik3 tại thanh cái. Bội số lấy theo loại CB **ở cỡ mới** (≤ 63 A: MCB cùng đường cong; > 63 A: MCCB nhiệt-từ 8×). Chỉ gợi ý khi không vượt 2,5 × cỡ đạt chọn lọc một phần (trước đây dùng bội số của CB hiện tại, có lúc gợi ý nâng 63 A lên 800 A).
  - Toàn phần theo thời gian: MCCB điện tử (LSI) / ACB, cỡ ≥ max(1,6 × In dưới; 100 A).
  - Luôn kèm lời nhắc tra bảng chọn lọc của hãng trước khi nâng cỡ.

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
