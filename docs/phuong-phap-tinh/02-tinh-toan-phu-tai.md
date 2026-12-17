# 02. Tính toán phụ tải và chế độ vận hành

Mã nguồn: `src/engine/calculator.ts` (`aggregateLoads`, `getNodeSafetyFactor`, `loadKsd`), `src/engine/demandFactor.ts`, `src/engine/operatingModes.ts`, `src/utils/nodeKind.ts`.

Tham chiếu: Schneider Electrical Installation Guide (hệ số ku tại tải, ks theo tủ), UTE C 15-105, cách làm của Ecodial (ks theo thanh cái do người thiết kế đặt).

## 1. Nút được tính như một phụ tải ("power leaf")

| Nút | Điều kiện |
|---|---|
| Phụ tải `LOAD` | luôn luôn |
| Tủ gộp tải | tủ MDB/DB **không có tải con** và có P đặt > 0, được tính như một phụ tải bằng P, Ksd, cosφ, η, số pha của chính tủ |
| Tủ rỗng | MDB/DB không có tải con và P = 0, được tính như tải bằng 0 (có cảnh báo khi nhập Excel) |

Cấp cho phép: MSB → MDB / DB / LOAD; MDB → DB / LOAD; DB → DB / LOAD.

## 2. Công thức cho một phụ tải

```
η     = giới hạn(η nhập, 0,5 … 1)          (mặc định 1)
cosφ  = giới hạn(cosφ nhập, 0,4 … 0,999)   (mặc định 0,85)
Ksd   = để trống → 1; ≤ 0 → 0 (thiết bị dự phòng); còn lại giới hạn 0,1 … 1,2

P_vào = P_đặt / η
P_tt  = P_vào × Ksd × (1 nếu tải chạy trong chế độ đang xét, ngược lại 0)
Q_tt  = P_tt × tanφ
S_tt  = √(P_tt² + Q_tt²)

S_đm  = P_vào / cosφ                       (công suất định mức, không nhân Ksd)

Ib lộ cuối (3 pha) = S_đm × 1000 / (√3 × U_dây)       U_dây = 400 V
Ib lộ cuối (1 pha) = S_đm × 1000 / U_pha              U_pha = 230 V
Dòng cộng lên tủ   = S_tt × 1000 / (√3 × U_dây hoặc U_pha)   (có Ksd)
```

- **Thiết bị dự phòng (Ksd = 0):** không cộng vào tủ cấp nguồn, nhưng CB và cáp của chính lộ vẫn chọn theo công suất đầy đủ `S = P_vào / cosφ`. Ví dụ: bơm PCCC dự phòng.
- **Lộ cuối chọn CB / cáp theo dòng định mức (từ 16/12/2026):** Ksd chỉ dùng khi cộng tải lên tủ, không làm giảm Ib của chính lộ (IEC 60364-4-43, Ecodial). Trên bảng kết quả, Ib của phụ tải vì vậy lớn hơn S_tt / U một hệ số 1/Ksd.
- **Tủ gộp tải** (tủ không có tải con, nhập P đặt): hệ số nhập ở tủ là hệ số đồng thời của các tải bên trong, nên vẫn áp vào dòng của chính tủ.
- **Dòng từng pha:** tải 3P cộng Ib vào L1, L2, L3. Tải `1P_L1` cộng vào L1, `1P_L2` vào L2, giá trị khác vào L3.
- **P đặt tổng (`installedKw`)** = P_đặt, không chia η.

## 3. Hệ số an toàn / khởi động Kat

Kat **không nhân vào Ib** (IEC 60364-4-43: Ib ≤ In ≤ Iz). Kat chỉ dùng khi chọn CB: `In ≥ Kat × Ib`. Xem [03. Chọn CB](03-chon-cb.md).

| Trường hợp | Kat mặc định |
|---|---|
| Nhập tay | giới hạn 1,0 … 2,5 |
| Phụ tải hoặc tủ gộp tải **1 pha**, hoặc nhóm MOTOR / HVAC / FIRE_PUMP / SMOKE_FAN | 1,25 |
| Còn lại (gồm mọi tủ) | 1,20 |

## 4. Tổng hợp lên tủ

```
ΣP, ΣQ, ΣL1/L2/L3 = cộng số học các lộ ra
Kdt  = giới hạn(Kdt nhập, 0,2 … 1,0)   (để trống → 1)
P    = Kdt × ΣP ;  Q = Kdt × ΣQ ;  S = √(P² + Q²)
cosφ = P / S   (S ≈ 0 → 0,9)
Ib   = S × 1000 / (√3 × 400)            luôn tính 3 pha cân bằng
I_pha(Lx) = ΣLx × Kdt                   cộng độ lớn, không cộng vectơ
```

**Nguyên tắc:** Ksd nhập ở từng tải. Kdt của tủ chỉ thể hiện các lộ ra không chạy đồng thời, thường từ 0,8 đến 1,0.

**Gợi ý Kdt khi để trống** (`suggestPanelKdt`, dùng khi nhập Excel). Tỷ lệ tính theo P đặt của các tải bên dưới; xét lần lượt, gặp dòng nào khớp thì dừng:

| Điều kiện | Kdt |
|---|---|
| Tủ chỉ có ≤ 1 lộ ra | 1,0 |
| Tổng P đặt = 0 | 0,9 |
| Bơm PCCC + quạt hút khói ≥ 50% | 1,0 |
| Tủ ưu tiên, hoặc tải ưu tiên ≥ 70% | 1,0 |
| HVAC ≥ 70% (UTE C 15-105) | 1,0 |
| Chiếu sáng + ổ cắm ≥ 70% | 0,9 |
| Còn lại | 0,8 |

**Cảnh báo `KDT_LEVEL`:** tủ con có S lớn hơn tủ mẹ × 1,02 + 0,5 kVA, nghĩa là Kdt đặt sai cấp. Đề xuất: Kdt tủ con = max(0,8; Kdt mẹ × Kdt con), Kdt tủ mẹ = 1.

**Cân bằng pha:** chỉ kiểm tra tại thanh cái MSB.
- Độ lệch = (I_max − I_min) / I_trung bình × 100.
- Lớn hơn 15% → `PHASE_IMBALANCE` (cảnh báo), kèm nút "Tự cân bằng pha".

## 5. Chế độ vận hành

Có 3 chế độ: **NORMAL** (bình thường), **FIRE** (sự cố cháy), **GRID_LOSS** (mất điện lưới, chạy máy phát). Cách làm tương tự operating modes của Ecodial.

| Vai trò tải | NORMAL | FIRE | GRID_LOSS |
|---|---|---|---|
| NORMAL (thường) | chạy | cắt | cắt |
| PRIORITY (ưu tiên) | chạy | cắt | chạy |
| FIRE (PCCC) | cắt | chạy | cắt |
| ALWAYS (luôn chạy) | chạy | chạy | chạy |

**Xác định vai trò** (gặp dòng nào khớp thì dùng): đặt tay → nhóm FIRE_PUMP / SMOKE_FAN thành FIRE → đánh dấu ưu tiên thành PRIORITY → kế thừa vai trò của tủ mẹ → NORMAL.
- Tích tay "chạy / không chạy" theo từng chế độ được ưu tiên hơn mọi quy tắc trên.
- Kịch bản "Giữ tải thiết yếu khi cháy" (`fireScenario = KEEP_ESSENTIAL`): ở chế độ FIRE, tải PRIORITY vẫn chạy, trừ nhóm HVAC.

**Dùng kết quả các chế độ như sau:**
- Mỗi lộ chọn CB và cáp theo chế độ có **Ib lớn nhất**.
- Lộ MBA → MSB và MBA lấy S lớn nhất của NORMAL và FIRE, sau bù. GRID_LOSS do máy phát cấp nên không xét.
- Máy phát: xem [07. Nguồn](07-mba-may-phat-tu-bu-ups-thanh-cai.md).
- **Dự phòng phát triển** (`developmentReservePercent`, mặc định 0%): chỉ nhân vào phần chọn công suất MBA và máy phát, không áp cho tải PCCC.
