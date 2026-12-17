# 07. Nguồn và thiết bị tổng: MBA, máy phát, tủ bù, UPS, thanh cái

Mã nguồn: `src/engine/calculator.ts` (`calculateSystem`, `computeGeneratorForMsb`, `computeCapacitorForMsb`, `computeUpsForNode`), `src/data/standards.ts`.

## 1. Máy biến áp (TCVN 8525 / IEC 60076)

```
Mức tải %      = S (sau bù, max NORMAL / FIRE) / S_đm × 100      — dùng tải thực, không cộng dự phòng
Tổn thất (kW)  = (P0 + Pk × mức tải²) / 1000 ;   hiệu suất = P / (P + tổn thất)
S thiết kế     = max( S_NORMAL × (1 + dp),  |(S_FIRE − S_PCCC)(1 + dp) + S_PCCC| )     dp = dự phòng phát triển
Gợi ý cỡ MBA   = dp > 0: cỡ đầu tiên ≥ S thiết kế ;  dp = 0: cỡ đầu tiên có mức tải ≤ 85%
```

| Mã | Mức | Điều kiện |
|---|---|---|
| `TR_OVERLOAD` | Lỗi | mức tải > 100% |
| `TR_HIGH_LOAD` | Cảnh báo | mức tải > 85% (khuyến nghị 65–80%), hoặc S thiết kế > S_đm |
| `TR_OVERSIZED` | Cảnh báo | mức tải < 50% và có cỡ nhỏ hơn phù hợp |
| `COS_PHI_LOW` | Cảnh báo | cosφ sau bù < 0,90 (EVN phạt công suất phản kháng) |

Bảng uk / P0 / Pk dầu và khô: [11. Bảng tra](11-bang-tra.md#mba).

## 2. Tủ bù công suất phản kháng

```
Q_cần = max(0, P × (tanφ1 − tanφ2))      cosφ mục tiêu mặc định 0,95 (giới hạn 0,85–0,99), tính theo chế độ NORMAL
Số cấp = ⌈Q_cần / bước⌉ (hoặc nhập tay) ;  Q_lắp = số cấp × bước     bước: 10, 15, 20, 25, 30, 40, 50 kvar
I_C = Q_lắp × 1000 / (√3 U) ;  CB tủ bù = cấp chuẩn ≥ 1,43 × I_C ;  contactor ≥ 1,43 × I_C
```

- Lượng bù lắp đặt được trừ ở cả chế độ NORMAL và FIRE. Khi mất lưới, tủ bù cắt.
- Cuộn kháng lọc sóng hài (7% / 14%) hiện chỉ dùng để ghi và vẽ, không tham gia tính toán.

## 3. Máy phát dự phòng

**Tải tính chọn máy phát:**

| Trường hợp | Tải |
|---|---|
| 1. Mất lưới | Cấp toàn bộ: tải NORMAL. Chỉ tải ưu tiên (mặc định): tải GRID_LOSS. |
| 2. Mất lưới khi cháy | tải FIRE |

- Dùng Q trước bù, có Kdt của MSB.
- Dự phòng phát triển: nhân với (1 + dp), riêng tải PCCC không nhân.

**Công thức:**

```
S_đm tổng = max(S_cần / 0,8 ;  P_cần / (0,8 × PF))        PF máy phát mặc định 0,8 → mục tiêu tải 80%
S một tổ  = S_đm tổng / số tổ → chọn cỡ chuẩn (30 … 2500 kVA) ; 1–4 tổ, ≥ 2 tổ cần tủ hòa đồng bộ
CB tổ máy = cấp chuẩn ≥ 1,15 × Ir ;  CB tủ hòa = ≥ 1,1 × ΣIr ;  ATS ≥ max(dòng nguồn lưới, ΣIr)
```

| Mã | Mức | Điều kiện |
|---|---|---|
| `GEN_OVERLOAD` | Lỗi | mức tải > 100% |
| `GEN_KW_LIMIT` | Lỗi | P cần > kW máy phát |
| `GEN_HIGH_LOAD` | Cảnh báo | mức tải > 85% |
| `GEN_OVERSIZED` | Cảnh báo | mức tải < 50% (nguy cơ wet-stacking) |
| `GEN_NO_PRIORITY` | Cảnh báo | chọn "chỉ tải ưu tiên" nhưng không có tải ưu tiên |
| `GEN_SPLIT_EMPTY` | Cảnh báo | tách thanh cái nhưng không có lộ ưu tiên |
| `GEN_SPLIT_HIDDEN_PRIORITY` | Cảnh báo | lộ không ưu tiên lại chứa tải ưu tiên |
| `GEN_MAG_TRIP` | Cảnh báo | bảo vệ máy phát không đảm bảo cắt sự cố 1 pha (xem [05](05-ngan-mach.md)) |

**Chưa kiểm tra:** sụt áp khi khởi động động cơ, khả năng nhận tải từng bậc.

### 3a. Tủ hòa đồng bộ dùng chung 2 MSB (từ 16/12/2026)

Cấu hình: n tổ máy phát hòa lên thanh cái SYNC. Tủ SYNC có 2 lộ ra (ACB / MCCB): 1 lộ → MSB ưu tiên, 1 lộ → MSB không ưu tiên. Tại mỗi MSB, ATS hoặc cặp ACB liên động chuyển giữa MBA của trạm đó và lộ từ SYNC (theo cấu hình máy phát của MSB).

**Tải qua từng lộ theo trạng thái vận hành** (đã nhân dự phòng phát triển, trừ tải PCCC):

| Trạng thái | Lộ → MSB ưu tiên | Lộ → MSB không ưu tiên |
|---|---|---|
| Mất lưới, phương án "chỉ MSB ưu tiên" | lộ đánh dấu "Tải ưu tiên (MPĐ)" + tải luôn chạy | mở |
| Mất lưới, phương án "cả 2 MSB" | như trên | toàn bộ tải của MSB |
| Mất lưới khi cháy | tải PCCC + luôn chạy | tải PCCC (nếu có) |

```
S_yêu cầu = max(S kịch bản mất lưới theo phương án đã chọn, S kịch bản cháy)     (tổng 2 lộ)
S mỗi tổ  = cỡ chuẩn nhỏ nhất ≥ max(S_yêu cầu / 0,8 ; P_yêu cầu / (0,8 × cosφ_MPĐ)) / n
```

- Phần mềm hiện cỡ tổ máy cần cho **cả 2 phương án mất lưới** để so sánh, phương án đang chọn đánh dấu "quyết định".
- **CB và cáp mỗi lộ ra** chọn theo dòng lớn nhất qua lộ trong các trạng thái lộ đóng, không vượt tổng dòng định mức MPĐ. Lộ không ưu tiên không đóng tự động thì chọn theo tải MSB (đóng tay), giới hạn bởi tổng dòng MPĐ.
- cosφ, X''d, kích từ, bộ cắt, cáp tổ máy lấy theo cấu hình máy phát của MSB ưu tiên. Ngắn mạch phía MPĐ của cả 2 MSB tính với đúng n tổ máy chung.
- Công suất máy phát chỉ kiểm tra ở cấp tủ SYNC (tổng 2 MSB); MSB thành viên không báo quá tải MPĐ riêng. Tổng số tổ máy của dự án chỉ tính 1 lần.
- Cỡ lớn nhất trong bảng tra vẫn không đủ thì báo số tổ máy cần (mang tải ≤ 80%).
- Xuất CAD / PDF: thêm tờ "SƠ ĐỒ NGUYÊN LÝ TỦ HÒA ĐỒNG BỘ DÙNG CHUNG" theo mẫu DB-SYNC (tổ máy → ACB Q1…Qn có MCT/đồng hồ đa năng, đèn pha, 4xPCT – EF/OC – ST → thanh cái + bộ điều khiển hòa tự động → 2 ACB lộ ra → MSB) và bảng trạng thái ACB theo 3 trường hợp (có lưới / mất lưới / báo cháy). Tờ MSB thành viên ghi nguồn dự phòng "TỪ TỦ HÒA ĐỒNG BỘ".
- Ví dụ Promea (MSB-1 ưu tiên 12 lộ, MSB-2 không ưu tiên): chỉ MSB ưu tiên 2.318 kVA → 2 × 1.500 kVA (77%); cả 2 MSB 5.161 kVA → cần ≥ 3 tổ 2.500 kVA; cháy 480 kVA.

## 4. UPS (IEC 62040-3)

```
S theo kVA = S × hệ số dự phòng (1,25) × hệ số khởi động (1,25 nếu có động cơ phía sau, ngược lại 1)
S theo kW  = P × dự phòng × khởi động / PF ra (0,9)
Năng lượng ắc quy = P × t / 60 / 0,93 ;  dung lượng danh định = năng lượng / hệ số xả(t)
Công suất sạc = 0,1 C ;  S theo sạc = (P + P_sạc) / (1,2 × PF ra)
S yêu cầu = max(ba giá trị trên) → chia số module (N+1 nếu chọn) → chọn cỡ chuẩn
P_vào   = max((P + P_sạc)/η ; P/η × hệ số sạc) ;  cosφ vào 0,99
Dòng vào = P_vào / (U pha × 0,99) với UPS 1 pha vào – 1 pha ra ; = P_vào / (√3 U × 0,99) với UPS vào 3 pha
CB vào khuyến nghị ≥ 1,12 × I_vào
Điện áp DC: 480 V (≥ 100 kVA), 384 V (≥ 30 kVA), 240 V ;  Ah = năng lượng / V_DC ;  chuỗi 200 Ah
```

| Mã | Mức | Điều kiện |
|---|---|---|
| `UPS_OVERLOAD` | Lỗi | mức tải > 100% |
| `UPS_HIGH_LOAD` | Cảnh báo | mức tải > 85% |
| `UPS_NO_LOAD` | Cảnh báo | không có tải |
| `UPS_CHARGER_SIZING` | Cảnh báo | công suất sạc quyết định cỡ UPS |
| `UPS_MOTOR_LOAD` | Cảnh báo | có động cơ phía sau UPS |

CB và cáp cấp UPS chọn theo dòng vào có sạc. Không đạt thì báo `UPS_FEEDER_CB` / `UPS_FEEDER_CABLE`.

## 5. Thanh cái MSB (IEC 61439-1 / TCVN 7994)

- **Dòng yêu cầu** = max(In CB tổng, Ib, In ATS nếu có máy phát).
- **Tự chọn:** cỡ đầu tiên có dòng định mức ≥ dòng yêu cầu và Icw ≥ Ik3.

| Mã | Mức | Điều kiện |
|---|---|---|
| `BUSBAR_OVERLOAD` | Lỗi | Ib > định mức |
| `BUSBAR_UNDER_CB` | Cảnh báo | định mức < In CB tổng |
| `BUSBAR_ICW` | Lỗi | Ik3 > Icw |
| `BUSBAR_HIGH_LOAD` | Cảnh báo | mức tải > 90% |
