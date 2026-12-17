# 03. Chọn CB (thiết bị bảo vệ)

Mã nguồn: `src/engine/calculator.ts` (`evaluateSegment`, `pickStandardBreakerIn`, `pickDefaultBreakerType`, `pickStandardIcu`, `magTripMultiplier`).

Tiêu chuẩn: IEC 60364-4-43, IEC 60947-2, IEC 60898-1, IEC 61009-1.

## 1. Dòng định mức In

```
I_lộ = max(Ib, dòng vào UPS có sạc)           nếu tủ có UPS
In   = cấp chuẩn nhỏ nhất ≥ max(6 A, Kat × I_lộ, In tối thiểu, max(Kat × Ib) của các lộ ra)
```

- **Cấp chuẩn (A):** 6, 10, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3200, 4000.
- **Kat** (quyết định thiết kế 16/12/2026): lộ nhập Kat riêng thì dùng Kat riêng; còn lại dùng Kat mặc định của dự án (sửa trong "Thông tin dự án"):

  | Loại lộ | Kat mặc định | Lý do |
  |---|---|---|
  | Tải thường (chiếu sáng, ổ cắm, tải 1 pha / 3 pha khác) | 1,00 | Đúng IEC 60364-4-43 (Ib ≤ In ≤ Iz), như Ecodial |
  | Động cơ, HVAC, bơm PCCC, quạt hút khói | 1,25 | Dự phòng dòng khởi động |
  | Tủ phân phối (MSB / MDB / DB) | 1,10 | Dự phòng 10% cho Kdt / Ksd ước lượng thấp, CB trong tủ nóng, và giữ chọn lọc |

  Đo trên dự án Promea (844 tải, giới hạn sụt áp 3% / 5%), so với Kat cũ 1,2 / 1,25: tổng In CB −7%, tổng tiết diện cáp −5%, cảnh báo chọn lọc 30 → 22, không còn CB tủ trên nhỏ hơn CB lộ ra. Đặt cả tủ về 1,00 thì có 8–9 tủ có CB tổng nhỏ hơn CB động cơ cấp ra, nên không dùng.

  Kat 1,00 chỉ an toàn khi lộ cuối chọn theo dòng định mức (không nhân Ksd, xem [02](02-tinh-toan-phu-tai.md)); hai thay đổi được áp dụng cùng lúc. Kết quả chung trên Promea (giới hạn 6% / 8%), so với phương pháp cũ: tổng In CB +3%, tổng tiết diện cáp +3,5%. Phần giảm nhờ Kat được dùng để bù phần lộ cuối trước đây bị chọn thiếu theo 80% dòng định mức.
- **CB cấp tủ ≥ CB lộ ra lớn nhất:** In tối thiểu của CB cấp tủ = max(Kat × Ib) của các lộ ra trực tiếp. Quy tắc này cần khi Kat lệch nhau, vd tủ 1,10 cấp cho 1 động cơ 1,25.
- **CB tổng sau MBA** (trạm chỉ có 1 MSB):
  - In ≥ In MBA. Nếu nhỏ hơn → `MAIN_CB_BELOW_TR`.
  - In ≤ cấp chuẩn của 1,25 × In MBA. Nếu lớn hơn → `MAIN_CB_OVERSIZED`.
- Chọn tay: dùng In nhập.

## 2. Loại CB và đặc tính cắt (khi tự chọn)

| Điều kiện | Loại |
|---|---|
| MSB có In ≥ 630 A, hoặc mọi lộ có In ≥ 800 A | ACB |
| In > 63 A, hoặc lộ cấp cho tủ | MCCB |
| Phụ tải có In ≤ 63 A | MCB |

| Loại | Đặc tính |
|---|---|
| MCB | C. Giữ B nếu "Tự động khắc phục" đã đổi sang B. |
| MCCB | nhiệt – từ (TM) |
| ACB | điện tử (ELEC) |

- Số cực: lộ 1 pha luôn 2P (1P+N), kể cả RCBO; lộ 3 pha MCB/MCCB 3P, lộ 3 pha có RCD thì 4P.
- **ACB luôn 4P** (ACB tổng, ACB lộ, ACB máy phát, ACB tủ hòa, ACB liên lạc): cắt cả trung tính khi chuyển nguồn MBA ↔ MPĐ và khi liên lạc 2 thanh cái, tránh dòng trung tính chạy vòng qua nhiều điểm nối đất N–PE (TN-S). Các dòng ACB của mọi hãng trong phần mềm (MasterPact MTZ, AE-SW, Metasol/Susol, Emax 2, 3WA/3WL, NXA) đều có bản 4P.
- Kiểu khởi động động cơ (DOL / sao – tam giác / biến tần / khởi động mềm) chỉ dùng để vẽ, không ảnh hưởng tính toán.

## 3. Khả năng cắt Icu

```
Icu ≥ max(Icu tối thiểu theo loại, 1,05 × Ik3 tại thanh cái đặt CB)
Icu tối thiểu: ACB 50 kA · MCCB 25 kA · MCB 6 kA
Cấp Icu: 6, 10, 15, 25, 36, 50, 65, 85, 100 kA
```

- Icu < Ik3 → `CB_ICU` (lỗi).
- Chưa xét cascading (back-up) và Ics.

## 4. RCD / RCBO (IEC 60364-4-41 §411.3.3)

- Chế độ RCD theo lộ: AUTO (mặc định), ON, OFF. Chỉ áp cho **phụ tải**.
- **AUTO:** chỉ lộ **ổ cắm** (SOCKET) có RCD.
- Thiết bị: MCB thành RCBO, MCCB thành MCCB + RCD. ACB không gắn RCD. IΔn 30 mA, loại A.
- Lộ có RCD được miễn kiểm tra cắt từ Ik1 min (§411.4.5). Xem [06](06-bao-ve-va-chon-loc.md).

## 5. Kiểm tra liên quan CB

| Mã | Mức | Điều kiện |
|---|---|---|
| `CB_OVERLOAD` | Lỗi | Ib > In |
| `UPS_FEEDER_CB` | Lỗi | dòng vào UPS có sạc > In |
| `CB_HIGH_LOAD` | Cảnh báo | Ib > 0,9 In và cấp chuẩn của Kat·Ib > In |
| `CB_ICU` | Lỗi | Icu < Ik3 |
| `MAG_TRIP` | Cảnh báo | Ik1 min < ngưỡng cắt từ, lộ không có RCD |
| `SELECTIVITY` | Cảnh báo | In trên / In dưới < 1,6 |
