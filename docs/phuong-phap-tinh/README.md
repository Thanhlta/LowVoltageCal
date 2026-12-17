# Phương pháp tính và tiêu chuẩn áp dụng — LowVoltageCal

Bộ tài liệu này mô tả **đúng những gì phần mềm đang tính**: công thức, hằng số, ngưỡng kiểm tra, tiêu chuẩn viện dẫn. Nội dung được rà soát trực tiếp từ mã nguồn (`src/engine`, `src/data`) ngày 16/12/2026.

Dùng để:
- kỹ sư hiểu và đối chiếu kết quả (với Ecodial, ETAP, bảng tính Excel);
- đưa vào thuyết minh tính toán;
- làm căn cứ khi sửa phần mềm. **Sửa công thức trong code thì cập nhật file tương ứng ở đây.**

## Mục lục

| File | Nội dung |
|---|---|
| [01. Mô hình và thông số chung](01-mo-hinh-va-thong-so-chung.md) | Cấu trúc TBA → MSB → MDB / DB → tải; thông số mặc định |
| [02. Tính toán phụ tải](02-tinh-toan-phu-tai.md) | Ib, Ksd, Kdt, Kat, cân bằng pha, chế độ vận hành NORMAL / FIRE / GRID_LOSS |
| [03. Chọn CB](03-chon-cb.md) | In, loại CB, đặc tính, Icu, RCD |
| [04. Chọn cáp và sụt áp](04-chon-cap-va-sut-ap.md) | Iz, K1, K2, sụt áp, chia ngân sách sụt áp, thuật toán tự chọn cáp, N / PE |
| [05. Ngắn mạch](05-ngan-mach.md) | Ik3 max, Ik1 min, κ / ip, máy phát |
| [06. Bảo vệ và chọn lọc](06-bao-ve-va-chon-loc.md) | Cắt từ / Lmax, ổn định nhiệt, chọn lọc, SPD, shunt trip PCCC |
| [07. Nguồn và thiết bị tổng](07-mba-may-phat-tu-bu-ups-thanh-cai.md) | MBA, máy phát, tủ bù, UPS, thanh cái |
| [08. Mã kiểm tra và Tự động khắc phục](08-ma-loi-va-tu-dong-khac-phuc.md) | Danh mục mã lỗi / cảnh báo, máng / ống cáp, thuật toán "Tự động khắc phục" |
| [09. So sánh Ecodial / ETAP / bảng tính](09-so-sanh-ecodial-etap-bang-tinh.md) | Khác biệt phương pháp, lỗi của bảng tính Excel cũ |
| [10. Hạn chế và điểm cần xem xét](10-han-che-va-diem-can-xem-xet.md) | Danh sách việc cần cải tiến, xếp theo mức ảnh hưởng |
| [11. Bảng tra](11-bang-tra.md) | Bảng cáp, K1, K2, k, MBA, thiết bị (**sinh tự động** từ code) |
| [12. Phản hồi audit và phương án](12-phan-hoi-audit.md) | Đối chiếu báo cáo rà soát ngày 16/12/2026, lộ trình P0 / P1 / P2 |

## Tiêu chuẩn viện dẫn trong phần mềm

| Tiêu chuẩn | Dùng cho |
|---|---|
| IEC 60364-4-41 / TCVN 7447-4-41 | Bảo vệ chống điện giật: cắt nguồn tự động, RCD 30 mA |
| IEC 60364-4-43 | Bảo vệ quá dòng: Ib ≤ In ≤ Iz, ổn định nhiệt k²S² ≥ I²t |
| IEC 60364-5-52 / TCVN 9207 | Khả năng mang dòng của cáp, hệ số K1, K2, sụt áp (phụ lục G) |
| IEC 60364-5-53 §534, IEC 61643-11/-12, IEC 62305, TCVN 9385 | Chống sét lan truyền (SPD) |
| IEC 60364-5-54 | Tiết diện dây PE |
| IEC 60909-0 | Ngắn mạch: c_max / c_min, tổng trở lưới, MBA, máy phát, κ |
| IEC 60947-2, IEC 60898-1, IEC 61009-1 | CB, MCB, RCBO: ngưỡng cắt từ, Icu, chọn lọc (phụ lục A) |
| IEC 60076 / TCVN 8525 | Thông số MBA (uk, P0, Pk) |
| IEC 61439-1 / TCVN 7994 | Thanh cái tủ điện |
| IEC 62040-3 | UPS |
| TCVN 9206 | Đặt thiết bị điện trong nhà ở và công trình công cộng |
| Schneider Electrical Installation Guide, UTE C 15-105 | Hệ số sử dụng / đồng thời |

## Ký hiệu

| Ký hiệu | Ý nghĩa |
|---|---|
| Ib | Dòng tính toán (dòng làm việc) của lộ |
| In | Dòng định mức CB |
| Iz | Khả năng mang dòng của cáp sau hiệu chỉnh |
| Ksd | Hệ số sử dụng của tải |
| Kdt | Hệ số đồng thời của tủ |
| Kat | Hệ số an toàn / khởi động khi chọn CB |
| Ik3 max | Dòng ngắn mạch 3 pha lớn nhất (chọn Icu, kiểm tra nhiệt) |
| Ik1 min | Dòng sự cố pha – PE nhỏ nhất (kiểm tra cắt nguồn tự động) |
| ΔU | Sụt áp (%), tích lũy từ thanh cái hạ áp MBA |

## Cập nhật tài liệu

- Bảng tra (file 11) sinh lại bằng: `npx tsx scripts/gen-bang-tra.ts`
- Kiểm tra file danh sách phụ tải: `npx tsx scripts/check-load-list.ts "<file.xlsx>"`
