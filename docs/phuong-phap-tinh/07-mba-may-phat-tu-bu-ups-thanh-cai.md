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
| `GEN_NO_PRIORITY` | Cảnh báo | chọn "chỉ tải ưu tiên" nhưng không có tải ưu tiên; MSB thuộc tủ SYNC chung không có tải ưu tiên / PCCC |
| `GEN_SPLIT_EMPTY` | Cảnh báo | tách thanh cái nhưng không có lộ ưu tiên |
| `GEN_SPLIT_HIDDEN_PRIORITY` | Cảnh báo | lộ không ưu tiên lại chứa tải ưu tiên |
| `GEN_FIRE_SPLIT_EMPTY` | Cảnh báo | tách phân đoạn PCCC nhưng mọi lộ ưu tiên đều có tải PCCC (sau ACB.4 không còn lộ nào) |
| `GEN_MAG_TRIP` | Cảnh báo | bảo vệ máy phát không đảm bảo cắt sự cố 1 pha (xem [05](05-ngan-mach.md)) |

**Chưa kiểm tra:** sụt áp khi khởi động động cơ, khả năng nhận tải từng bậc.

### 3a0. Bản vẽ đầu vào MSB (MBA / MPĐ)

- **Chuyển nguồn ATS (ATS 3P / 4P):** vẽ khóa chuyển ATS theo mẫu. Hai đầu vào MBA và MPĐ rẽ vào tiếp điểm 0 / 1, lưỡi dao đi xuống thanh cái, ghi `ATS-<In>A (3P/4P)`. Sau ATS có đèn báo pha qua cầu chì 3x5A. Cáp tín hiệu từ MPĐ về bộ điều khiển ATS.
- **2 ACB / MCCB khóa liên động cơ-điện:** không có ATS; hai CB xuống thẳng thanh cái, nối với nhau bằng nét đứt `M&E INTERLOCK`.
- **Relay bảo vệ đầu vào:** chọn riêng cho MBA (mục 1) và MPĐ: EF/OC (qua 4xPCT), UV/OV (lấy áp qua cầu chì 3x5A) hoặc cả hai (mặc định).
- Cả CB phía MBA và phía MPĐ đều có cuộn cắt **ST**, với đường tín hiệu nét đứt từ relay đến ST. Hai phía vẽ đối xứng.

### 3a. Nguyên tắc chung: MPĐ chỉ cấp tải ưu tiên + PCCC (từ 17/12/2026)

- Máy phát chỉ cấp **tải PCCC, tải đánh dấu "Tải ưu tiên (MPĐ)" và tải luôn chạy**. Tải không ưu tiên không cấp từ MPĐ, nên không tính vào công suất máy phát và không dự phòng cho chúng.
- Chế độ "Cấp 100% toàn bộ tải" vẫn giữ cho máy phát riêng của một MSB, nhưng chỉ dùng khi chủ đầu tư yêu cầu (dư công suất, giảm hiệu quả kinh tế). Cảnh báo `GEN_NO_PRIORITY` không còn gợi ý chuyển sang chế độ này.

### 3a1. Tách thanh cái MSB: phân đoạn ưu tiên và phân đoạn PCCC (ACB.3, ACB.4)

Tùy chọn "Tách thanh cái ưu tiên + ACB liên lạc" chia thanh cái MSB thành 2 phân đoạn: không ưu tiên | **ACB.3** | ưu tiên (ACB MBA + ACB MPĐ). ACB.3 mở khi mất lưới hoặc khi báo cháy.

Bật thêm "Tách thêm phân đoạn PCCC + ACB.4 cắt khi cháy" thì thanh cái có 3 phân đoạn:

```
[không ưu tiên] ─ ACB.3 ─ [PCCC: lộ có tải chạy khi cháy + ACB MBA + ACB MPĐ] ─ ACB.4 ─ [ưu tiên: lộ chỉ có tải ưu tiên]
```

- Lộ ra vào phân đoạn PCCC khi trong lộ có ít nhất một tải chạy ở chế độ Cháy (tải PCCC, tải luôn chạy). Lộ ưu tiên còn lại vào phân đoạn ưu tiên, sau ACB.4.
- Nguồn đặt ở phân đoạn giữa nên ACB.4 chỉ mang tải phân đoạn ưu tiên: **In ACB.4 ≥ 1,1 × Ib phân đoạn ưu tiên** (chế độ Bình thường, đã nhân Kdt MSB). Nếu đặt nguồn ở đầu thanh cái, ACB.4 phải mang cả tải không ưu tiên.
- ACB.4 có cuộn cắt ST nối tín hiệu FIRE ALARM. Báo cháy thì ACB.4 mở, MBA / MPĐ chỉ cấp đúng tải PCCC. Lộ ở phân đoạn ưu tiên (chế độ ST Tự động) không gắn ST riêng.
- Kịch bản Cháy khi chọn MPĐ chỉ tính các lộ thuộc phân đoạn PCCC.

| Trường hợp | ACB.1 (MBA) | ACB.2 (MPĐ) | ACB.3 | ACB.4 |
|---|---|---|---|---|
| 1. MBA có điện | 1 | 0 | 1 | 1 |
| 2. Mất lưới | 0 | 1 | 0 | 1 |
| 3. Báo cháy | 1 | 0 | 0 | 0 |
| 4. Báo cháy + mất lưới | 0 | 1 | 0 | 0 |

**MSB không có lộ không ưu tiên: gộp còn 1 ACB.** Khi đó ACB.3 chỉ còn ngăn tủ bù, nên phần mềm tự đưa các lộ ưu tiên sang phía tủ bù:

```
[tủ bù + lộ ưu tiên] ─ ACB.3 (ST, mở khi báo cháy) ─ [lộ PCCC + ACB MBA + ACB MPĐ]
```

- ACB.3 đóng khi mất lưới (MPĐ cấp tải ưu tiên), mở khi báo cháy. Chọn theo tải phân đoạn ưu tiên. Không cần ACB.4.
- Bảng trạng thái 3 ACB: có lưới 1 / 0 / 1; mất lưới 0 / 1 / 1; báo cháy 1 / 0 / 0; báo cháy + mất lưới 0 / 1 / 0.
- MSB có lộ không ưu tiên vẫn cần 2 ACB: lộ không ưu tiên phải cắt cả khi mất lưới, còn lộ ưu tiên chỉ cắt khi cháy.

### 3b. Tủ hòa đồng bộ dùng chung nhiều MSB

Cấu hình: n tổ máy phát hòa lên thanh cái SYNC. Tủ SYNC có **một lộ ra (ACB / MCCB) cho mỗi MSB dùng chung** (2 MSB trở lên). Tại mỗi MSB, ATS hoặc cặp ACB liên động chuyển giữa MBA của trạm đó và lộ từ SYNC.

**Tải qua lộ SYNC → MSB i** (đã nhân dự phòng phát triển, trừ tải PCCC):

| Trạng thái | Lộ → MSB i |
|---|---|
| Mất lưới (không cháy) | lộ đánh dấu "Tải ưu tiên (MPĐ)" + tải luôn chạy của MSB i |
| Mất lưới khi cháy | tải PCCC + luôn chạy của MSB i |

```
S_mất lưới = Σ_i S_ưu tiên,i          S_cháy = Σ_i S_PCCC,i
S_yêu cầu  = max(S_mất lưới ; S_cháy)
S mỗi tổ   = cỡ chuẩn nhỏ nhất ≥ max(S_yêu cầu / 0,8 ; P_yêu cầu / (0,8 × cosφ_MPĐ)) / n
I lộ i     = min(Σ Ir MPĐ ; max(I_ưu tiên,i ; I_PCCC,i))
CB lộ i ≥ 1,1 × I lộ i ;  cáp / busway lộ i theo In CB ;  ATS MSB i ≥ max(I nguồn lưới ; I lộ i)
```

- Mỗi lộ ra chọn CB, cáp / busway và ATS theo tải ưu tiên / PCCC của **riêng MSB đó**, không theo tổng MPĐ và không theo toàn bộ tải MSB. Tránh dự phòng thừa.
- MSB không có tải ưu tiên / PCCC: MPĐ không cấp, không chọn lộ ra (báo `GEN_NO_PRIORITY` để đánh dấu tải ưu tiên hoặc bỏ MSB khỏi tủ SYNC). Tờ CAD không vẽ lộ đó.
- Lộ chỉ có tải PCCC đóng khi cháy; lộ có tải ưu tiên đóng khi mất lưới.
- cosφ, X''d, kích từ, bộ cắt, cáp tổ máy lấy theo cấu hình máy phát của MSB đầu tiên. Ngắn mạch phía MPĐ của mọi MSB tính với đúng n tổ máy chung.
- Công suất máy phát chỉ kiểm tra ở cấp tủ SYNC (tổng các MSB); MSB thành viên không báo quá tải MPĐ riêng. Tổng số tổ máy của dự án chỉ tính 1 lần. Lỗi cáp / CB tổ máy và các lộ ra gộp vào trạng thái tủ SYNC, cáp / CB tổ máy chỉ báo 1 lần.
- Cỡ lớn nhất trong bảng tra vẫn không đủ thì báo số tổ máy cần (mang tải ≤ 80%).
- Dẫn điện tổ máy → SYNC và từng lộ SYNC → MSB chọn được Cáp hoặc Busway (busway tự chọn cỡ theo In CB, Icw ≥ I²t, sụt áp).
- Cấu hình cũ (MSB ưu tiên / MSB không ưu tiên) tự chuyển sang danh sách MSB dùng chung; MSB "không ưu tiên" cũ nay cũng chỉ tính tải ưu tiên / PCCC của nó.
- Xuất CAD / PDF: tờ "SƠ ĐỒ NGUYÊN LÝ TỦ HÒA ĐỒNG BỘ DÙNG CHUNG" theo mẫu DB-SYNC (tổ máy → ACB Q1…Qn có MCT / đồng hồ đa năng, đèn pha, 4xPCT – relay (EF/OC mặc định; chọn được UV/OV hoặc cả hai ở cấu hình tủ SYNC) – ST → thanh cái + bộ điều khiển hòa tự động → các ACB lộ ra → MSB) và bảng trạng thái ACB theo 3 trường hợp (có lưới / mất lưới / báo cháy). Tờ MSB thành viên ghi nguồn dự phòng "TỪ TỦ HÒA ĐỒNG BỘ".
- Ví dụ Promea: MSB-1 có 12 lộ ưu tiên (2.314 kVA), MSB-2 không có tải ưu tiên / PCCC → 2 × 1.500 kVA (77%), lộ → MSB-1 ACB 4000 A, không có lộ → MSB-2; cháy 480 kVA.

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

**Busway cho MPĐ / tủ hòa:** đoạn MPĐ → ATS (hoặc → tủ hòa) và tủ hòa → ATS chọn được Cáp hoặc Busway; tủ SYNC dùng chung xem mục 3b.

