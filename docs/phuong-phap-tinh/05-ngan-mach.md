# 05. Tính ngắn mạch

Mã nguồn: `src/engine/calculator.ts` (nguồn MBA trong `calculateSystem`; đoạn cáp trong `evaluateSegment`; máy phát trong `computeGeneratorForMsb`).

Tiêu chuẩn: IEC 60909-0.

## 1. Hằng số

| Ký hiệu | Giá trị | Dùng cho |
|---|---|---|
| c_max | 1,05 | Ik3 max: chọn Icu, Icw, kiểm tra ổn định nhiệt |
| c_min | 0,95 | Ik1 min: kiểm tra cắt từ, Lmax |
| Sk'' lưới trung thế | nhập theo dự án; mẫu 300–500 MVA | tổng trở lưới |

## 2. Tổng trở nguồn tại thanh cái hạ áp MBA

```
Lưới:  Z_Q = c_max × U² / Sk''      X_Q = 0,995 Z_Q     R_Q = 0,1 X_Q     (IEC 60909-0 §6.2)
MBA:   Z_T = uk% × U² / S_T         R_T = Pk × U² / S_T²                  X_T = √(Z_T² − R_T²)
Thứ tự thuận tại thanh cái:   R = R_Q + R_T,   X = X_Q + X_T
Ik3 thanh cái = c_max × U / (√3 × Z)
κ  = 1,02 + 0,98 × e^(−3R/X)        ip = κ × √2 × Ik3                    (IEC 60909-0 công thức 55)
In MBA = S_T / (√3 × U)
```

- **Vòng sự cố 1 pha tại nguồn** (MBA Dyn, Z0_T ≈ Z1_T; tổ đấu tam giác chặn Z0 của lưới): R_vòng = R_T + ⅔R_Q, X_vòng = X_T + ⅔X_Q.
- Thông số uk, P0, Pk lấy theo cấu hình MBA của dự án. Bảng tra: [11. Bảng tra](11-bang-tra.md#mba).
- Mỗi trạm biến áp tính độc lập. Nhiều MSB chung một trạm thì dùng chung tổng trở nguồn.
- **Chưa mô hình:**
  - MBA vận hành song song;
  - máy phát cùng cấp với lưới;
  - dòng góp của động cơ;
  - hệ số hiệu chỉnh K_T của MBA.

## 3. Lan truyền qua cây phân phối

```
R_đoạn = R(θ làm việc) × L / (1000 × số sợi)      X_đoạn = X × L / (1000 × số sợi)
R lạnh (cho Ik3 max) = R_đoạn / (1 + α(θ − 20))    α Cu 0,00393, Al 0,00403; θ XLPE 90°C, PVC 70°C
R_tổng = R_trên + R_lạnh ;  X_tổng = X_trên + X_đoạn
Ik3 cuối đoạn = c_max × U / (√3 × Z_tổng)
```

- Ik3 tại **đầu** đoạn, tức tại thanh cái đặt CB, dùng để:
  - chọn Icu;
  - kiểm tra `CB_ICU`;
  - kiểm tra ổn định nhiệt cáp;
  - kiểm tra chọn lọc.
- Ik3 cuối đoạn được truyền xuống làm nguồn cho tủ con.

## 4. Ik1 min, vòng pha – PE (hệ TN-S)

```
R_vòng = R_vòng_trên + 1,15 × (R_pha(θ) + R_PE(θ))      (hệ số nóng LOOP_HOT_FACTOR = 1,15)
X_vòng = X_vòng_trên + 2 × X_đoạn
Ik1 min = c_min × U0 / |Z_vòng|          U0 = 230 V
```

Tiết diện PE theo IEC 60364-5-54 bảng 54.2, đi theo từng sợi song song. Xem [04. Chọn cáp](04-chon-cap-va-sut-ap.md#pe).

## 5. Máy phát

```
Ir = S / (√3 U)
Ik3 một tổ = 1,05 × Ir / X''d      (X''d mặc định 15%, giới hạn 8–30%)
Ik3 tổng   = n × Ik3 một tổ
X_G = X''d × U² / S ;  R_G = 0,15 X_G      (IEC 60909, máy phát hạ áp)
```

- Cáp máy phát: Ik3 lấy với n tổ song song, Ik1 lấy với 1 tổ và giả thiết Z0 ≈ Z1.
- Kiểm tra cắt từ phía máy phát được thay bằng đánh giá bảo vệ LSI (`genProtection.ts`). Nguyên lý:
  - Kích từ **Shunt**: dòng ngắn mạch tắt nhanh về dưới Ir, nên CB phải cắt gần như tức thời (tsd ≈ 0–0,1 s) bằng dòng ban đầu Ik1 min.
  - Kích từ **PMG / AREP**: duy trì khoảng 3·Ir trong khoảng 10 s, nên cho phép trễ tsd 0,1–0,3 s để chọn lọc, nhưng dòng dùng để kiểm tra bị chặn ở 3·Ir.
- Cách tính:
  - Isd tối đa = I khả dụng / In. I khả dụng = Ik1 min, hoặc min(Ik1 min; 3·Ir) nếu kích từ PMG / AREP.
  - Đạt khi dùng LSI và Isd ≤ Isd tối đa. Nếu không đạt, báo `GEN_MAG_TRIP` và gợi ý Isd = min(Isd tối đa; 4), tối thiểu 1,5.
