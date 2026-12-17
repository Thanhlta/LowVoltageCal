# 09. So sánh với Ecodial, ETAP và bảng tính Excel của công ty

## 1. Sụt áp

| Điểm | Bảng tính Excel (Promea RV04, sheet Load-400V) | LowVoltageCal | Ecodial / ETAP |
|---|---|---|---|
| Công thức | 1,732 × L × I × (R·0,8 + 0,08·0,6) / (400 × 10 × N) | b × Ib × L × (R cosφ + X sinφ) / (1000 × N × U) | phụ lục G IEC 60364-5-52 |
| Lộ 1 pha | Dùng √3 và 400 V, nên ra chỉ khoảng **50%** giá trị đúng | 2 × … / 230 V | 2 × … / U pha |
| Dòng tính | Dòng đã nhân hệ số 1,25, hoặc dòng CB | Ib thực tế | IB (ETAP: dòng chạy tải) |
| cosφ | Cố định 0,8 | Theo từng tải | Theo từng tải |
| R dây dẫn | 50°C | Nhiệt độ làm việc (XLPE 90°C / PVC 70°C) | Ecodial ρ = 1,25 ρ20 (≈ 80°C) |
| X | 0,08 Ω/km | 0,077–0,115 Ω/km theo tiết diện | Ecodial 0,08 mΩ/m |
| Giới hạn | 4% từng đoạn, không cộng dồn | Cộng dồn từ MBA: 3% đèn / 5% tải khác | Cộng dồn từ nguồn |
| Chia ngân sách | — | Có (quy tắc riêng, xem [04](04-chon-cap-va-sut-ap.md)) | Không: chỉ kiểm tra tại tải |

Bảng tính RV04 còn có các ô Vdrop / tiết diện trỏ về chính nó, nên giữ giá trị cũ. 568 / 766 dòng bị tình trạng này, gồm toàn bộ lộ 1 pha.

## 2. Các phần khác

| Hạng mục | LowVoltageCal | Ecodial | ETAP |
|---|---|---|---|
| Ngắn mạch | IEC 60909-0: c_max 1,05, c_min 0,95; không có K_T; không có dòng góp động cơ | IEC 60909 / CENELEC TR 50480 | IEC 60909 / ANSI, đầy đủ |
| Chọn CB | In ≥ Kat × Ib (Kat mặc định 1,00 tải / 1,25 động cơ / 1,10 tủ) | In / Ir ≥ IB | Theo người dùng |
| Cáp | Iz ≥ In, bảng IEC 60364-5-52 | Iz ≥ Ir | Theo bảng IEC / NEC |
| Chọn lọc | Tỷ số In ≥ 1,6 + so ngưỡng cắt từ | Bảng chọn lọc của Schneider | Đường cong TCC |
| Cascading | Chưa có | Có | Có |
| Khởi động động cơ | Chưa có | Có | Có |
| Chế độ vận hành | NORMAL / FIRE / GRID_LOSS | Operating modes | Configurations |
