# 3. Dự án, thông tin dự án và nhập Excel

## 3.1 Tạo, chọn, xóa dự án

Ở khung **Công trình tính toán** (cột trái, phía trên):

- Ô chọn: chuyển giữa các dự án đã có (kể cả 3 dự án mẫu).
- **Mới**: tạo dự án trống. Thường nên tạo dự án từ file Excel (mục 3.3) để có sẵn cây phân phối.
- Biểu tượng thùng rác: xóa dự án đang mở (có hỏi xác nhận). Nên **Lưu file dự án (.json)** trước khi xóa.
- Dòng **KS:**: sửa nhanh tên kỹ sư thiết kế.

## 3.2 Thông tin dự án

Bấm tên dự án trên thanh tiêu đề (biểu tượng bút chì) để mở hộp **Thông tin dự án & Khung tiêu đề xuất Excel / PDF**.

![Hộp thông tin dự án](img/02-thong-tin-du-an.png){78%}

| # | Mục | Ý nghĩa |
|---|---|---|
| 1 | Xem trước khung tiêu đề | Khung đầu trang của thuyết minh PDF và bảng Excel, cập nhật theo các ô bên dưới. |
| 2 | **Logo công ty** | Đổi logo (PNG / JPG) hoặc xóa. |
| 3 | **Tên công ty / Đơn vị thiết kế** | Dòng tiêu đề đỏ. |
| 4 | **Tên công trình / Dự án** | Tên dự án, cũng là tên hiển thị trên thanh tiêu đề. |
| 5 | **Kỹ sư thiết kế**, **Địa điểm xây dựng** | In trên thuyết minh. |
| 6 | **Chủ đầu tư**, **Ngày xuất hồ sơ** | In trên thuyết minh. |
| 7 | **Hãng CB mặc định** | Hãng thiết bị đóng cắt (giống ô Hãng CB trên thanh tiêu đề). |
| 8 | Giới hạn sụt áp | Sụt áp tối đa cho lộ động lực (mặc định 5%) và chiếu sáng (3%), tính từ MBA đến cuối lộ. |
| 9 | **Bỏ qua kiểm tra sụt áp các lộ chiếu sáng / ổ cắm** | Tick khi lộ cuối được chọn cáp theo dòng và ổn định nhiệt, không báo lỗi sụt áp (ΔU vẫn được tính để tham khảo). |
| 10 | **Hệ số an toàn chọn CB (Kat mặc định)** | Điều kiện In ≥ Kat × Ib cho tải thường / động cơ – HVAC – bơm – quạt / tủ phân phối (mặc định 1,00 / 1,25 / 1,10). Áp dụng cho các lộ không nhập Kat riêng. |
| 11 | **Lưu thông tin dự án** | Lưu và tính lại toàn bộ. |

## 3.3 Nhập danh sách phụ tải từ Excel

Bấm nút **Excel** trên tiêu đề "Cây phân phối", hoặc **Xuất hồ sơ → Nhập bảng tải từ Excel (.xlsx)**.

![Hộp nhập danh sách phụ tải từ Excel](img/03-excel-nhap.png)

| # | Mục | Chức năng |
|---|---|---|
| 1 | **Tải file Excel mẫu (.xlsx)** | Tải file mẫu 20 cột, có danh sách xổ xuống và ví dụ. Nên lập danh sách từ file này. |
| 2 | **1. Tải lên & Xem trước dữ liệu** | Tab chọn file và xem trước kết quả đọc. |
| 3 | **2. Cấu trúc các cột dữ liệu** | Tab giải thích ý nghĩa, giá trị hợp lệ của từng cột. |
| 4 | Vùng thả file | Kéo thả hoặc bấm để chọn file `.xlsx`, `.xls`, `.csv`. Sau khi chọn, phần mềm hiện bảng xem trước, cây tủ và các cảnh báo khi đọc. |
| 5 | **Nạp dữ liệu & Tính toán ngay** | Nạp vào dự án. Có lựa chọn **Tạo dự án mới & Tự gợi ý công suất MBA** để phần mềm chọn sẵn MBA theo phụ tải. |

![Tab "Cấu trúc các cột dữ liệu biểu mẫu"](img/04-excel-cot.png)

Những điểm chính khi lập file (chi tiết đầy đủ trong tài liệu **HUONG_DAN_DANH_SACH_PHU_TAI.md** kèm phần mềm):

- Phần mềm chỉ đọc **sheet đầu tiên**; dòng tiêu đề được tự dò trong 15 dòng đầu. Giữ nguyên tên cột như file mẫu.
- Ba cột bắt buộc: **Mã lộ / Mã tủ** (không trùng), **Tên tủ / Phụ tải**, **P đặt (kW)**.
- Cột **Tủ cấp nguồn** ghi mã tủ cha. Cấp cho phép: TBA → MSB → MDB hoặc DB → DB → phụ tải. Nhiều MSB: ghi MSB-1, MSB-2…; muốn nhiều MSB chung một trạm thì khai báo dòng `Loại = MSB` với "Tủ cấp nguồn" là mã trạm (TBA-01…).
- Cột **Chế độ vận hành**: Thường / Ưu tiên / PCCC / Luôn chạy; cột **Tải ưu tiên (MPĐ)** ghi `x` cho tải được cấp từ máy phát.
- Cột **Khởi động**: DOL / S/D / VFD / SS / TPR (để trống → phần mềm tự chọn theo công suất).
- Cột **Hệ số an toàn (Kat)**: để trống để dùng Kat mặc định của dự án.

> Sau khi nạp, luôn xem lại các cảnh báo khi đọc file (dòng bị bỏ qua, tải P = 0 được gán 5 kW, tủ sai cấp…) và cây phân phối trước khi tính tiếp.
