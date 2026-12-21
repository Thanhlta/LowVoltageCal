# 4. Cây phân phối và khung Thông số

## 4.1 Cây phân phối

Cây phân phối thể hiện toàn bộ hệ thống theo cấp: **TBA → MBA → MSB (kèm tủ bù, MPĐ) → MDB / DB → DB con / phụ tải**. Mỗi dòng hiện mã, tên, công suất tính toán và dòng điện; biểu tượng tam giác cam / đỏ báo mục có lưu ý / lỗi.

![Cây phân phối (rê chuột vào một tủ để hiện các nút thao tác)](img/05-cay-phan-phoi.png){55%}

| # | Mục | Chức năng |
|---|---|---|
| 1 | **Excel** | Nhập danh sách phụ tải từ Excel (mục 3.3). |
| 2 | **+ TBA** | Thêm trạm biến áp 22/0,4 kV mới (kèm 1 MSB). |
| 3 | **+ DB** | Thêm tủ phân phối nhánh DB nối thẳng vào MSB đang làm việc (muốn thêm vào tủ khác: dùng nút **+DB** cạnh tủ đó, số 9). |
| 4 | Dòng TBA | Mã trạm, công suất, số MSB; **+ MSB** để thêm tủ tổng vào trạm (nhiều MSB chung một MBA). Mũi tên để thu gọn / mở. |
| 5 | MBA | Bấm để xem / sửa MBA và cáp tổng MBA → MSB trong khung Thông số. |
| 6 | MSB | Tủ phân phối tổng: thanh cái, CB tổng, SPD, chế độ PCCC… |
| 7 | Tủ bù, MPĐ | Bấm để cấu hình tủ bù và máy phát của MSB (chương 7). |
| 8 | Nút kéo thả | Kéo để sắp xếp thứ tự tủ (thứ tự lộ trên sơ đồ, bản vẽ CAD và thuyết minh). |
| 9 | Nút thao tác của tủ | **+DB** / **+MDB** thêm tủ con, **+** thêm lộ phụ tải, nhân bản, xóa. Hiện khi rê chuột vào tủ. |
| 10 | Lộ phụ tải | Bấm để sửa thông số tải, cáp, CB. Phụ tải cũng có nút nhân bản / xóa khi rê chuột. |

> Bấm trực tiếp vào một tủ / lộ trên **Sơ đồ đơn tuyến** cũng chọn mục đó và mở khung Thông số.

## 4.2 Thông số lộ phụ tải

Khung **Thông số** gồm phần nhập liệu phía trên và phần **Thông số tính toán** (kết quả) phía dưới. Ảnh dưới là lộ phụ tải F1.1.

![Thông số lộ phụ tải — phần thông tin tải](img/07-thong-so-phu-tai.png){62%}

| # | Mục | Ý nghĩa |
|---|---|---|
| 1 | **Kiểm tra IEC / TCVN** | Kết quả kiểm tra lộ: Đạt / Cảnh báo / Lỗi; nếu không đạt sẽ hiện nội dung và **Khuyến nghị điều chỉnh**, kèm nút áp dụng nhanh. |
| 2 | **Mã lộ**, **Tên lộ** | Mã dùng trên sơ đồ, bản vẽ, thuyết minh. |
| 3 | **Nhóm phụ tải**, **Số pha** | Nhóm: động cơ, HVAC, chiếu sáng, ổ cắm, bơm PCCC, quạt hút khói, khác. Số pha: 3 pha 400 V hoặc 1 pha L1 / L2 / L3 (dùng để cân bằng pha). |
| 4 | **Công suất đặt P**, **Ksd**, **cos φ**, **Hiệu suất η** | Số liệu tải. Ptt = P × Ksd / η. |
| 5 | **Hệ số an toàn (Kat)** | Riêng cho lộ này; để trống → theo Kat mặc định của dự án. |
| 6 | **Chế độ vận hành** | Tải chạy ở các kịch bản **Bình thường / Cháy / Mất lưới**. Phần mềm chọn MBA, MPĐ, cáp theo kịch bản nặng nhất. |
| 7 | **Bộ khởi động** | DOL, sao – tam giác, biến tần, khởi động mềm, TPR… vẽ dưới CB trong bản vẽ nguyên lý; **Tự chọn** theo công suất. |
| 8 | **Đồng hồ đa năng MM → BMS** | Gắn MCT + đồng hồ đa năng gửi tín hiệu về BMS (mặc định cho lộ ≥ 63 A ở MSB). |
| 9 | **Shunt Trip (ST) theo báo cháy** | Gắn cuộn cắt ST để cắt lộ khi có tín hiệu FIRE ALARM; **Tự động**: cắt các lộ không phục vụ PCCC. |

![Thông số lộ phụ tải — cáp, CB và kết quả tính](img/08-thong-so-cap-cb.png){62%}

| # | Mục | Ý nghĩa |
|---|---|---|
| 1 | **Tuyến cáp & Lắp đặt** / **Tự chọn tiết diện** | Bật: phần mềm tự chọn tiết diện nhỏ nhất đạt dòng, sụt áp, ngắn mạch. Tắt: nhập tiết diện tay. |
| 2 | **Dây dẫn** | Cáp (mặc định) hoặc busway. |
| 3 | **Lõi dẫn / Cách điện**, **Chiều dài L** | Đồng / nhôm, XLPE / PVC; chiều dài tuyến (m). |
| 4 | **Phương pháp lắp đặt**, **Nhiệt độ**, **Số mạch đi chung** | Theo IEC 60364-5-52 (A1, B1, B2, C, D, E, F) để tính hệ số hiệu chỉnh dòng cho phép. |
| 5 | **Số sợi cáp / pha** | Tự động (ưu tiên 1 sợi / pha) hoặc chọn số sợi song song. |
| 6 | **Ống HDPE ngầm / Thang cáp** | Tự chọn cỡ ống / thang cáp theo đường kính cáp và % dự phòng (TCVN 9207). |
| 7 | **Thiết bị đóng cắt (CB)** / **Tự chọn CB** | Bật: tự chọn loại (MCB / MCCB / ACB), dòng định mức, Icu. Tắt: nhập tay. |
| 8 | **Hãng thiết bị**, **Chống dòng rò** | Hãng riêng cho lộ (mặc định theo dự án); RCBO / RCD 30 mA (tự động bắt buộc cho lộ ổ cắm). |
| 9 | **Bộ cắt** | MCCB / ACB: **Nhiệt-từ** hoặc **Điện tử (chỉnh Isd)**; MCB: đường cong B / C / D. Dòng dưới cho biết điều kiện cắt khi chạm vỏ (Ik1 min) và Lmax. |
| 10 | **Thông số tính toán** | Kết quả: Ptt / Stt, Ib, cáp chọn, N / PE, ống – thang, Iz, CB và model đề xuất, chọn lọc, sụt áp đoạn / tích lũy, Ik3 / Ik1 min, Lmax, tiết diện ổn định nhiệt. |

## 4.3 Thông số tủ phân phối (MSB / MDB / DB)

Tủ có thêm các mục riêng (ngoài cáp và CB cấp đến tủ, giống lộ phụ tải):

![Thông số tủ DB-CNC](img/09-thong-so-tu.png){62%}

| # | Mục | Ý nghĩa |
|---|---|---|
| 1 | **Hệ số đồng thời tủ (Kdt)**, **Kat tủ** | Ptt tủ = Kdt × Σ Ptt các lộ ra. |
| 2 | Gợi ý Kdt | Giá trị Kdt phần mềm đề xuất theo loại và số lượng tải. |
| 3 | **Tự chọn bộ khởi động** | Gán bộ khởi động cho toàn bộ động cơ / bơm / quạt bên dưới chưa có. |
| 4 | **Đồng hồ đa năng MM → BMS** | Đo lường đầu vào tủ. |
| 5 | **Shunt Trip (ST)** | Cắt lộ cấp tủ khi báo cháy (tủ không có tải PCCC). |
| 6 | **Relay bảo vệ đầu vào** | **Không dùng relay** / **ELR** (dòng rò, qua ZCT) / **OC/EF – OV/UV/PF** (qua PCT). **Tự động**: tủ MDB hoặc CB tổng là ACB → OC/EF; tủ DB dùng MCCB → không relay. |
| 7 | **Chống sét lan truyền (SPD)** | Tự chọn loại SPD (Type 1 / 2), In / Imax, Up, CB bảo vệ dự phòng; tự bổ sung SPD khi tủ cách SPD cấp trên > 10 m. |

Cuối khung Thông số của tủ có mục **Trang bị UPS dự phòng (IEC 62040)** để bật bộ lưu điện cho tủ:

![Bật UPS cho tủ](img/09b-thong-so-tu-ups.png){62%}

Khi chọn **MBA** trên cây (ảnh ở chương 1, khung số 11), khung Thông số cho sửa mã trạm, tên, loại MBA (dầu / khô), công suất, uk %, công suất ngắn mạch lưới SkQ 22 kV và cáp tổng MBA → MSB; phần **Ghi chú / Gợi ý** đề xuất cỡ MBA kinh tế kèm nút áp dụng (ví dụ **Giảm MBA → 400kVA**).
