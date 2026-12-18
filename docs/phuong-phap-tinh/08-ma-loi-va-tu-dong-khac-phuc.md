# 08. Danh mục mã kiểm tra và "Tự động khắc phục"

Mã nguồn: `src/engine/calculator.ts`, `src/engine/autoFix.ts`, `src/engine/fireShuntTrip.ts`.

## 1. Mức độ và trạng thái

- **Mức độ:** Lỗi (FAIL) > Cảnh báo (WARNING) > Đạt (PASS).
- **Ghi chú (INFO, từ 18/12/2026):** trường hợp vẫn **nằm trong phạm vi cho phép** (gần giới hạn nhưng đạt, chọn dư công suất, chọn lọc chưa toàn phần ở lộ thường…). Hiện trong khung xám ở phần thuộc tính để tham khảo, **không tính là cảnh báo**, không đổi trạng thái lộ, không xuất trong thuyết minh PDF / Excel.
- **Trạng thái một lộ** = mức nặng nhất trong các kiểm tra của lộ, kể cả UPS và máng / ống cáp.
- **Trạng thái MSB** = mức nặng nhất của các lộ, thanh cái và máy phát.
- **Trạng thái MBA** = mức nặng nhất của các kiểm tra MBA và các lộ.
- **Số "đạt / lưu ý / lỗi" trên thanh trạng thái** đếm theo **lộ (nút)**, không đếm theo số lỗi. Lỗi của MBA, máy phát, thanh cái không nằm trong con số này.

## 2. Danh mục

| Nhóm | Mã | Mức | Điều kiện | Chi tiết |
|---|---|---|---|---|
| CB | `CB_OVERLOAD` | Lỗi | Ib > In | [03](03-chon-cb.md) |
| | `CB_HIGH_LOAD` | Cảnh báo | Ib > 0,9 In | [03](03-chon-cb.md) |
| | `CB_ICU` | Lỗi | Icu < Ik3 | [03](03-chon-cb.md) |
| | `MAIN_CB_BELOW_TR` | Cảnh báo | CB tổng < In MBA | [03](03-chon-cb.md) |
| | `MAIN_CB_OVERSIZED` | Cảnh báo | CB tổng > 1,25 In MBA | [03](03-chon-cb.md) |
| Cáp | `CABLE_AMPACITY` | Lỗi | Iz < In | [04](04-chon-cap-va-sut-ap.md) |
| | `THERMAL_SC` | Lỗi | S < S_min ổn định nhiệt | [06](06-bao-ve-va-chon-loc.md) |
| | `VOLTAGE_DROP` | Lỗi | ΔU tích lũy > giới hạn | [04](04-chon-cap-va-sut-ap.md) |
| | `VOLTAGE_DROP_NEAR` | Ghi chú | ΔU tích lũy > 95% giới hạn | [04](04-chon-cap-va-sut-ap.md) |
| | `CABLE_MIN_FLOOR_EXCESS` | Ghi chú | Lộ cuối bị giữ ở "tiết diện tối thiểu" cũ, trong khi cáp nhỏ hơn vẫn đạt Iz, ổn định nhiệt, ΔU ≤ 95% giới hạn và Lmax. Tự động khắc phục bỏ mức tối thiểu đó | [04](04-chon-cap-va-sut-ap.md) |
| | `BUSWAY_NOT_FIRE_RATED` | Cảnh báo | Lộ cấp tải PCCC / phải chạy khi cháy nhưng chọn busway thường. Chọn busway chống cháy (Fire Rated) hoặc để Tự động | [04](04-chon-cap-va-sut-ap.md) |
| Bảo vệ | `MAG_TRIP` | Cảnh báo | Ik1 min < ngưỡng cắt từ | [06](06-bao-ve-va-chon-loc.md) |
| | `SELECTIVITY` | Ghi chú (lộ thường) / Cảnh báo (lộ PCCC) | tỷ số In < 1,6 | [06](06-bao-ve-va-chon-loc.md) |
| | `SELECTIVITY_PARTIAL` | Cảnh báo | lộ PCCC / phải chạy khi cháy chỉ đạt chọn lọc một phần | [06](06-bao-ve-va-chon-loc.md) |
| | `FIRE_SHUNT_TRIP_ON_ESSENTIAL` | Cảnh báo | gắn shunt trip cho nhánh thiết yếu | [06](06-bao-ve-va-chon-loc.md) |
| Phụ tải | `KDT_LEVEL` | Cảnh báo | tủ con lớn hơn tủ mẹ | [02](02-tinh-toan-phu-tai.md) |
| | `PHASE_IMBALANCE` | Cảnh báo | lệch pha > 15% tại MSB | [02](02-tinh-toan-phu-tai.md) |
| Máng / ống | `RACEWAY_JAM` | Lỗi | đường kính trong ống < 1,15 OD cáp | |
| | `RACEWAY_FILL_OVER` | Lỗi | hệ số lấp đầy ống > 53% (1 cáp) / 45% | |
| | `RACEWAY_TIGHT` | Cảnh báo | ống nhỏ hơn đường kính khuyến nghị | |
| | `TRAY_OVERWIDTH` | Lỗi | cáp xếp 1 lớp rộng hơn máng | |
| | `TRAY_FILL_OVER` | Lỗi | xếp nhiều lớp, lấp đầy > 50% | |
| | `TRAY_HIGH_FILL` | Ghi chú | lấp đầy > 85% (1 lớp) / 40% (nhiều lớp) | |
| Nguồn | `TR_*`, `COS_PHI_LOW`, `GEN_*`, `UPS_*`, `BUSBAR_*` | | | [07](07-mba-may-phat-tu-bu-ups-thanh-cai.md) |
| | `TR_HIGH_LOAD` (MBA > 85%, chưa quá tải), `GEN_HIGH_LOAD`, `UPS_HIGH_LOAD`, `BUSBAR_HIGH_LOAD`, `TR_OVERSIZED`, `GEN_OVERSIZED` | Ghi chú | mang tải cao nhưng ≤ định mức, hoặc chọn dư công suất | [07](07-mba-may-phat-tu-bu-ups-thanh-cai.md) |

**Cách tính máng / ống:**
- **Hệ số lấp đầy dùng để chọn cỡ ống:** 45% (1 cáp), 31% (2 cáp), 40% (≥ 3 cáp).
- **Ngưỡng báo lỗi:** > 53% (1 cáp), > 45% (≥ 2 cáp). Khoảng giữa hai mức này báo cảnh báo "ống chật".
- **Máng cáp:** dự phòng mặc định 25%. Chiều cao máng: 100 mm khi rộng ≥ 500 mm, 75 mm khi ≥ 300 mm, còn lại 50 mm.
- **Loại máng / ống tự chọn:** phương pháp D dùng ống HDPE; E / F dùng máng cáp; A1 / B1 / B2 dùng ống uPVC.

## 3. "Tự động khắc phục"

Phần mềm lặp tối đa 60 lượt, mỗi lượt tính lại toàn hệ thống. Lượt nào không còn thay đổi thì dừng. Mỗi lộ chỉ sửa 1 lần trong một lượt.

1. **Lỗi CB** (`CB_OVERLOAD`, `CB_HIGH_LOAD`, `CB_ICU`, `MAIN_CB_BELOW_TR`, `UPS_FEEDER_CB`):
   - CB chọn tay chuyển về tự chọn.
   - CB đang tự chọn mà có đề xuất In lớn hơn thì chốt tay In đó.
2. **Lỗi cáp** (`CABLE_AMPACITY`, `THERMAL_SC`, `UPS_FEEDER_CABLE`):
   - Cáp chọn tay chuyển về tự chọn.
   - Cáp đang tự chọn thì đặt **tiết diện tổng tối thiểu** (vẫn giữ chế độ tự chọn).
3. **`MAG_TRIP`:**
   - Lộ không phải động cơ: đổi MCB sang đặc tính B.
   - ACB / MCCB ≥ 100 A: chuyển sang bộ cắt điện tử và chỉnh Isd (không tăng cáp).
   - Còn lại: tăng cáp. Chỉ áp cho lộ có In ≤ 250 A.
4. **Lỗi sụt áp:**
   - Xét mọi đoạn trên đường từ lộ lỗi về nguồn.
   - Mỗi đoạn chỉ tăng 1 bước: lên 1 cấp tiết diện; đã là 300 mm² thì thêm 1 sợi, tối đa 10 sợi.
   - Chọn đoạn có **mức giảm sụt áp / lượng đồng tăng thêm** tốt nhất. Thường đó là tuyến cấp tủ, tức rẻ hơn tăng từng lộ.
5. **Hệ thống:**
   - MBA quá tải hoặc quá lớn: đổi cỡ theo gợi ý (có thể giảm cỡ) và nạp lại uk, P0, Pk từ catalog.
   - MBA quá tải: bật tủ bù.
   - Máy phát và thanh cái chọn tay chuyển về tự chọn.

**Để lại cho người thiết kế quyết định:**
- `SELECTIVITY`, `VOLTAGE_DROP_NEAR`, `KDT_LEVEL`, `PHASE_IMBALANCE`, `COS_PHI_LOW`;
- lỗi máng / ống, lỗi UPS;
- `MAG_TRIP` không xử lý được bằng đặc tính B / Isd, của lộ động cơ hoặc lộ > 250 A (thường cần RCD).

> Lưu ý: "tiết diện tổng tối thiểu" do "Tự động khắc phục" đặt được **lưu trong dự án**. Khi phương pháp tính thay đổi, các giá trị cũ có thể làm cáp lớn hơn cần thiết. Bấm nút **"Xóa tiết diện tối thiểu (N)"** trên thanh trạng thái (chỉ hiện khi dự án có giá trị này) để phần mềm chọn lại toàn bộ cáp. Cáp chọn tay không bị ảnh hưởng.
