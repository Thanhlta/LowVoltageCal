# 12. Phản hồi báo cáo rà soát kỹ thuật và phương án khắc phục

Báo cáo rà soát ngày 16/12/2026 được lập dựa trên tài liệu PDF (phiên bản 4792c76). Từng mục dưới đây đã được **đối chiếu lại với mã nguồn**.

Ý nghĩa cột "Kết luận":
- **Đồng ý**: lỗi có thật trong phần mềm.
- **Một phần**: một phần nhận định đúng.
- **Không đồng ý**: phần mềm tính đúng, có nêu lý do.
- **Do tài liệu**: code đúng, tài liệu viết tắt gây hiểu sai, đã sửa tài liệu.

## 1. Các lỗi mới N1–N17

| Mã | Kết luận | Ý kiến | Giai đoạn |
|---|---|---|---|
| N1 | Không đồng ý / một phần | Logic code đúng nguyên lý. **PMG/AREP** duy trì khoảng 3·Ir nên CB trễ thời gian chỉ tính được trên min(Ik1; 3·Ir). **Shunt** mất kích từ nên CB phải cắt tức thời bằng dòng ban đầu Ik1. Tài liệu chương 05 đã bổ sung giải thích. **Đồng ý** phải cộng dung sai +10% của Isd. | P1 |
| N2 | Đồng ý | Chưa kiểm tra cắt nguồn tự động ở chế độ chạy máy phát cho các lộ ưu tiên / PCCC. Rủi ro an toàn thật. | **P0** |
| N3 | Đồng ý | Gần MBA Dyn, dòng sự cố 1 pha có thể ≥ Ik3. Sẽ tính Ik1 max (c_max, R20) thay cho 0,85·Ik3. | **P0** |
| N4 | Đồng ý | Khi Ik tại CB < ngưỡng cắt từ, thời gian cắt dài. Sẽ kiểm tra ổn định nhiệt ở cả Ik max và Ik min (giống Ecodial). | P1 |
| N5 | Đồng ý | Tách 0,4 s (lộ cuối ≤ 32 A, ổ cắm ≤ 63 A) và 5 s (lộ phân phối) theo IEC 60364-4-41 §411.3.2. Gộp với A3. | **P0** |
| N6 | Đồng ý | Thêm cảnh báo "chọn lọc một phần". CB trên điện tử cũng xét ngưỡng Ii. | P1 |
| N7 | Đồng ý | Thêm kiểm tra Icm ≥ ip (IEC 60947-2 bảng 2) và Ipk thanh cái ≥ ip (IEC 61439-1). | P1 |
| N8 | Do tài liệu | Code chọn 1 pha → 2P **trước**; chỉ lộ 3 pha có RCD mới 4P. Đã sửa câu chữ chương 03. | — |
| N9 | Do tài liệu / một phần | Code có nhánh UPS 1 pha vào – 1 pha ra dùng U pha. Đã sửa chương 07. Hệ số xả ắc quy và V_DC là dữ liệu giả định, **đồng ý** cần thay bằng đường xả của hãng ắc quy. | P2 |
| N10 | Đồng ý | Cáp tủ bù sẽ tính như lộ thường (phương pháp lắp, nhiệt độ, nhóm, song song). Ở chế độ FIRE chỉ bù tối đa bằng lượng cần (bộ điều khiển tụ tự cắt cấp). | P1 |
| N11 | Đồng ý | Ví dụ máy phát 250 kVA (Ir 361 A) đang ra CB 500 A. Sẽ chọn In ≥ Ir, CB có chỉnh định Ir ≈ 1,0–1,05 Ir máy phát. | **P0** |
| N12 | Một phần | Bảng thanh cái là thông tin tham khảo (kích thước thanh). Kiểm tra dòng dựa trên định mức catalog. Sẽ rà soát theo DIN 43671 có hệ số trong vỏ tủ. | P2 |
| N13 | Đồng ý, mức độ nhẹ hơn nhận định | Bảng K1 đúng ở 30–45°C. Dưới 30°C phần mềm lấy hệ số thấp hơn IEC (an toàn). **Từ 50°C trở lên lấy hệ số cao hơn IEC (không an toàn).** Sẽ thay bằng bảng IEC B.52.14 / B.52.15 đầy đủ, có nội suy. | **P0** |
| N14 | Đồng ý, **nghiêm trọng hơn nhận định** | Cột phương pháp D trong code có dạng bảng của bản IEC cũ. Giá trị cao hơn đáng kể so với D1 (ống ngầm) của IEC 60364-5-52:2009, ở 300 mm² có thể chênh tới khoảng 25–30%. Sẽ tách D1 / D2 theo bản 2009. **Toàn bộ bảng Iz0** (cả cột C, E, F) cũng sẽ đối chiếu từng ô với tiêu chuẩn. | **P0** |
| N15 | Đồng ý | Máng xếp nhiều lớp sẽ dùng hệ số nhóm nhiều lớp (IEC bảng B.52.20). Gộp với A2. | **P0** |
| N16 | Một phần | Hai mức lấp đầy ống là chủ ý: mức chọn cỡ ống và mức báo lỗi. Đã ghi rõ trong chương 08. **Đồng ý** giới hạn cáp nhôm ≥ 16 mm². | P1 |
| N17 | Đồng ý | "Tự động khắc phục" sẽ không đổi đặc tính B cho lộ chiếu sáng / LED / thiết bị có dòng xung, và không chốt tay In. Hệ số 1,05 khi chọn Icu là biên thiết kế, không phải đếm trùng với hệ số điện áp c (giữ nguyên). | P1 |

## 2. Các mục trong chương 10

Đồng ý cách phân loại của báo cáo. Các mục **A2, A3, A5, A6, B2** vào giai đoạn P0, trừ A5 (sóng hài, cần thêm dữ liệu đầu vào) chuyển P2.

## 3. Phương án khắc phục

### P0: an toàn và bảng tra (làm ngay, trước khi dùng cho hồ sơ thi công)

| # | Việc | Mục |
|---|---|---|
| 1 | Đối chiếu từng ô bảng Iz0 với IEC 60364-5-52:2009 / TCVN 9207. Tách D1 (ống ngầm) / D2 (chôn trực tiếp). Bảng K1 đầy đủ có nội suy. | N13, N14 |
| 2 | Hệ số K2 tính theo **tổng số sợi** (số mạch × số sợi song song), bảng mở rộng tới 9–20 mạch, có hệ số máng nhiều lớp. | A2, N15 |
| 3 | Ib tủ = max(S/√3U; dòng pha lớn nhất). | A6 |
| 4 | Kiểm tra cắt nguồn tự động. **Lộ cuối:** dùng ngưỡng cắt tức thời, không đạt báo **Lỗi**. **Lộ phân phối:** cho phép 5 s, dùng ngưỡng ngắn hạn Isd với CB điện tử. Miễn trừ khi có RCD. | A3, N5 |
| 5 | Tính thêm cây tổng trở ở **chế độ máy phát** và kiểm tra Ik1 min cho các lộ được máy phát cấp. | N2 |
| 6 | Ổn định nhiệt. **Sau ACB:** dùng tsd (mặc định 0,4 s). **Lộ 1 pha:** dùng Ik1 max tính thực. | B2, N3 |
| 7 | CB máy phát chọn In ≥ Ir. | N11 |

Sau P0: cập nhật test, chạy lại 3 dự án mẫu và dự án Promea, ghi bảng so sánh trước / sau, xuất lại tài liệu PDF.

### P1: chuẩn hóa theo Ecodial

- **A1:** lộ cuối không nhân Ksd. Ksd chỉ dùng khi cộng lên tủ. **Đã làm 16/12/2026** (cùng với Kat mặc định 1,00).
- **A4:** tự chuyển MCB sang MCCB khi Ik3 > 10 kA.
- **B1:** hệ số K_T của MBA; tùy chọn c_max 1,05 / 1,10.
- **N1:** cộng dung sai +10% của Isd.
- **N4:** kiểm tra ổn định nhiệt ở Ik min.
- **N6:** cảnh báo chọn lọc một phần.
- **N7:** kiểm tra Icm và Ipk.
- **N10:** tính cáp tủ bù như lộ thường; giới hạn lượng bù ở chế độ FIRE.
- **N16:** cáp nhôm ≥ 16 mm².
- **N17:** sửa quy tắc "Tự động khắc phục".
- **C3, C4:** thống nhất giới hạn nhập liệu; báo lỗi khi cỡ MBA ngoài catalog.

### P2: tính năng nâng cao

- **B7:** chỉnh định Ir / Isd. **Isd đã làm 16/12/2026**, còn Ir.
- **A5:** sóng hài bậc 3 cho dây trung tính.
- **B5:** bảng chọn lọc / cascading của hãng.
- **B6, C1:** dòng góp ngắn mạch và sụt áp khởi động động cơ.
- **N12:** thanh cái theo DIN 43671.
- **N9:** đường xả ắc quy theo hãng.

## 4. Các quy tắc cần lãnh đạo kỹ thuật quyết định

Các mục sau không phải lỗi mà là **lựa chọn thiết kế**. Báo cáo nêu chúng làm cáp và CB lớn hơn Ecodial:

1. **Kat khi chọn CB.** **Đã quyết định 16/12/2026:** Kat mặc định 1,00 cho tải thường (như Ecodial), 1,25 cho động cơ / HVAC / bơm / quạt, 1,10 cho tủ; thêm quy tắc CB cấp tủ ≥ CB lộ ra lớn nhất. Chọn sau khi so 5 phương án trên dự án Promea, xem [03](03-chon-cb.md).
2. **Giới hạn sụt áp 3% / 5% hay 6% / 8%** cho công trình có trạm riêng. Đề xuất: mặc định theo loại công trình, ghi rõ trên thuyết minh.
3. **Cáp tối đa 300 mm², ưu tiên đi nhiều sợi** (đã áp dụng theo yêu cầu ngày 16/12/2026).
