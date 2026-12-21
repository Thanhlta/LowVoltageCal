# 7. Nguồn: MBA, máy phát, tủ bù, UPS

Tab **MBA, MPĐ & Tủ bù** tập trung phần nguồn của trạm / MSB đang chọn trên cây phân phối (TBA-01, MSB-01…).

## 7.1 Máy biến áp

![Chọn và kiểm tra máy biến áp](img/12-mba.png){90%}

| # | Mục | Chức năng |
|---|---|---|
| 1 | Loại MBA | **Máy biến áp Dầu (ONAN)** hoặc **Khô (Cast Resin)** — thông số uk, P0, Pk lấy theo bảng tiêu chuẩn. |
| 2 | **Relay đầu vào MBA** | Relay vẽ ở đầu vào MBA trên bản vẽ CAD: **EF/OC + UV/OV**, chỉ **EF/OC** hoặc chỉ **UV/OV**. |
| 3 | Chỉ số MBA | Công suất đang chọn, hệ số mang tải (sau / trước bù), ngắn mạch đầu cực thứ cấp, tổn thất và hiệu suất. |
| 4 | **Chọn máy này** | Bảng so sánh các cỡ MBA tiêu chuẩn (TCVN 8525) với phụ tải sau bù: mang tải dự kiến và đánh giá (Quá tải / Mang tải cao / **Tối ưu kinh tế 45–85%** / Dự phòng lớn). Bấm để đổi sang cỡ đó. |
| 5 | **Đang chọn** | Cỡ MBA hiện tại. |

## 7.2 Máy phát dự phòng và tủ bù

![Máy phát dự phòng, ATS và tủ bù](img/13-mpd-tu-bu.png){90%}

| # | Mục | Chức năng |
|---|---|---|
| 1 | **Trang bị Máy phát điện** | Bật / tắt máy phát dự phòng cho MSB. |
| 2 | Thông số tổ máy & ATS | **Chế độ cấp tải khi mất điện**: chỉ tải ưu tiên & PCCC (khuyến nghị) hoặc 100% tải (chỉ khi chủ đầu tư yêu cầu); số tổ máy (≥ 2 tổ → tự thêm tủ hòa đồng bộ); công suất 1 tổ (hoặc tự chọn tối ưu); **Cơ cấu chuyển nguồn**: ATS 4P / ATS 3P / 2 ACB/MCCB khóa liên động cơ-điện; **Relay bảo vệ đầu vào MPĐ**. |
| 3 | Kết quả chọn máy phát | Phụ tải chạy máy phát, công suất đặt, mang tải, Ik3 máy phát, CB tổ máy, cáp, ATS, model thiết bị. |
| 4 | Tham số tủ bù | cos φ mục tiêu, dung lượng mỗi cấp tụ, cuộn kháng lọc sóng hài (không dùng / 7% / 14%). |
| 5 | Kết quả tủ bù | Công suất bù cần (Qb = Ptt × (tan φ1 − tan φ2)), dung lượng lắp đặt và số cấp, cos φ trước → sau bù, CB tổng và cáp tủ bù, đánh giá theo quy định EVN (≥ 0,90). |

Trên bản vẽ CAD: chọn **ATS** → vẽ khóa chuyển ATS (tiếp điểm 0 / 1) và đèn báo pha sau ATS; chọn **2 ACB/MCCB khóa liên động** → vẽ "M&E INTERLOCK" giữa CB phía MBA và CB phía máy phát. Cả hai CB đầu vào đều có cuộn cắt ST nối từ relay.

## 7.3 Cấu hình chi tiết máy phát (khung Thông số)

Bấm **MPĐ** trên cây phân phối để mở cấu hình đầy đủ:

![Thông số máy phát điện & ATS](img/15-mpd-thong-so.png){62%}

| # | Mục | Chức năng |
|---|---|---|
| 1 | **Trang bị Máy phát điện cho MSB** | Bật / tắt. |
| 2 | Cảnh báo máy phát | Ví dụ: dòng ngắn mạch máy phát nhỏ, CB tổ máy không cắt tức thời được; kèm **Khuyến nghị điều chỉnh**. |
| 3 | Nút áp dụng nhanh | Ví dụ **Dùng CB LSI, Isd = 3.9×In** hoặc **MPĐ kích từ PMG/AREP**. |
| 4 | **Chế độ cấp tải khi mất điện lưới** | Như mục 7.2. |
| 5 | **Tách thanh cái ưu tiên + ACB liên lạc** | Chia thanh cái MSB thành phân đoạn ưu tiên (MBA + MPĐ) và không ưu tiên nối qua ACB liên lạc; có thể tách thêm phân đoạn PCCC (ACB.4 cắt khi cháy). |
| 6 | **Số tổ máy phát**, **Chuyển nguồn ATS** | Số tổ (≥ 2 tổ có tủ hòa đồng bộ, mã tủ hòa nhập bên dưới) và kiểu chuyển nguồn. |
| 7 | **Relay bảo vệ đầu vào MPĐ (bản vẽ)** | EF/OC + UV/OV, EF/OC hoặc UV/OV. |

Phía dưới còn có: công suất 1 tổ máy (tự chọn tối ưu), cos φ, X''d, kích từ, chiều dài và loại dây dẫn máy phát → ATS (cáp / busway), bộ cắt CB máy phát.

> Nhiều MSB dùng chung một cụm máy phát: xem mục 7.4.

## 7.4 Tủ hòa đồng bộ dùng chung nhiều MSB

Khi dự án có từ 2 MSB trở lên (nhiều MSB chung một trạm hoặc nhiều trạm), có thể dùng **một cụm máy phát chung**: n tổ MPĐ hòa lên thanh cái của tủ hòa đồng bộ (SYNC), từ đó mỗi MSB có một lộ ra riêng (ACB / MCCB) đến bộ chuyển nguồn (ATS) tại MSB. Mục này nằm cuối tab **MBA, MPĐ & Tủ bù** và chỉ hiện khi dự án có ≥ 2 MSB. Ảnh dưới dùng dự án mẫu **"KCN Đa trạm TPL (2 Trạm BA · 3 Tủ tổng MSB)"**.

![Tủ hòa đồng bộ dùng chung cho 3 MSB](img/23-tu-hoa-dong-bo.png)

| # | Mục | Chức năng |
|---|---|---|
| 1 | **Dùng tủ SYNC chung** | Bật / tắt tủ hòa đồng bộ dùng chung. Bên cạnh là trạng thái kiểm tra của cả cụm (Đạt / Cảnh báo / Lỗi). |
| 2 | **Cấu hình tủ SYNC** | **Mã tủ** (in trên bản vẽ), **Số tổ máy**, **Dẫn điện tổ máy → SYNC** (cáp / busway), **Relay bảo vệ CB tủ hòa (bản vẽ)** (EF/OC, UV/OV hoặc cả hai), **Tự chọn công suất tổ máy** (bỏ tick để chọn tay công suất mỗi tổ). |
| 3 | **MSB dùng chung tủ SYNC** | Tick các MSB nhận điện từ tủ SYNC; với mỗi MSB nhập chiều dài **Lộ SYNC → MSB L (m)** và loại dẫn điện (cáp / busway). |
| 4 | Kết quả tổ máy | Số tổ × công suất, tải yêu cầu (kVA / kW), mang tải và CB mỗi tổ máy. |
| 5 | Bảng kịch bản vận hành | Công suất từng MSB cần lấy từ MPĐ ở các kịch bản **Mất lưới** (tải ưu tiên + luôn chạy) và **Mất lưới khi cháy** (tải PCCC), tổng và cỡ tổ máy cần. Dòng tô hồng là kịch bản quyết định công suất tổ máy. |
| 6 | Bảng lộ ra tủ SYNC | Theo từng MSB: lộ đóng khi nào, dòng I max, CB lộ ra, cáp / busway và ATS tại MSB. |

Lưu ý khi dùng:

- MPĐ chỉ cấp cho các lộ được đánh dấu **Tải ưu tiên (MPĐ)**, tải **Luôn chạy** khi mất lưới và tải **PCCC** khi cháy; tải không ưu tiên không được tính. MSB không có tải nào như vậy sẽ bị cảnh báo "không chọn lộ SYNC → MSB" — đánh dấu tải ưu tiên cho MSB đó hoặc bỏ tick MSB khỏi tủ SYNC.
- cos φ, X''d, kích từ, bộ cắt và cáp tổ máy lấy theo cấu hình MPĐ của MSB đầu tiên (khung Thông số của MPĐ, mục 7.3).
- Các cảnh báo phía dưới (ví dụ dòng ngắn mạch MPĐ nhỏ, CB không cắt tức thời) kèm khuyến nghị: dùng bộ cắt điện tử LSI với Isd phù hợp hoặc MPĐ kích từ PMG / AREP.
- Khi xuất CAD, phần mềm vẽ thêm một tờ riêng cho tủ hòa đồng bộ (các tổ máy, thanh cái SYNC, relay, các lộ ra MSB), đặt trước các tờ MSB.

## 7.5 UPS

![Bảng chọn UPS cho các tủ](img/14-ups.png){90%}

Tick tủ cần UPS (hoặc bật trong khung Thông số của tủ). Phần mềm tính công suất UPS tối thiểu theo phụ tải, hệ số dự phòng và hệ số khởi động, dòng đầu vào, ắc quy theo thời gian lưu điện, và vẽ UPS vào sơ đồ.
