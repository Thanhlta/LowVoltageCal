# 1. Tổng quan giao diện

Màn hình chính gồm thanh tiêu đề phía trên, cột dự án / cây phân phối bên trái, vùng làm việc ở giữa và khung **Thông số** bên phải.

![Màn hình chính của LowVoltageCal](img/01-tong-quan.png)

| # | Thành phần | Chức năng |
|---|---|---|
| 1 | Các tab làm việc | **Sơ đồ đơn tuyến**, **Bảng phụ tải & Cáp**, **Ngắn mạch & Sụt áp**, **MBA, MPĐ & Tủ bù**. Bấm để chuyển vùng làm việc ở giữa. |
| 2 | **Nền tối** | Chuyển giao diện nền tối / nền sáng (dễ nhìn khi làm việc lâu). |
| 3 | **Xuất hồ sơ** | Menu xuất Excel, CSV, thuyết minh PDF, bản vẽ AutoCAD, nhập Excel, lưu / mở file dự án (xem chương 9). |
| 4 | Tên dự án | Bấm vào để mở hộp **Thông tin dự án** (logo, tên công ty, kỹ sư, giới hạn sụt áp, hệ số an toàn…). |
| 5 | Chỉ số tổng hợp | Công suất và mức mang tải MBA, số tổ MPĐ, tổng Ptt, cos φ trước → sau bù, Ik3 lớn nhất. Cập nhật ngay khi sửa số liệu. |
| 6 | **Hãng CB** | Hãng thiết bị đóng cắt mặc định của dự án (Schneider, Mitsubishi, LS, ABB, Siemens, CHINT). Đổi hãng → phần mềm chọn lại model CB và Icu theo hãng. |
| 7 | Trạng thái kiểm tra | Kết quả kiểm tra toàn dự án: số mục đạt, lưu ý (cảnh báo) và lỗi. Khi có lưu ý / lỗi sẽ xuất hiện nút **Tự động khắc phục** (chương 8). |
| 8 | Công trình tính toán | Chọn dự án đang làm, tạo dự án **Mới**, xóa dự án, sửa tên kỹ sư. |
| 9 | Cây phân phối | Cấu trúc TBA → MBA → MSB → MDB / DB → phụ tải. Bấm vào một mục để xem / sửa thông số (chương 4). |
| 10 | Vùng làm việc | Nội dung của tab đang chọn; ở đây là sơ đồ đơn tuyến tương tác. |
| 11 | Khung **Thông số** | Thông số nhập và kết quả tính của mục đang chọn trên cây hoặc trên sơ đồ. Bấm dấu × để đóng, nút **Mở thông số** để mở lại. |

> Mọi phép tính chạy tức thời: sửa một ô bất kỳ, các bảng, sơ đồ và chỉ số tổng hợp cập nhật ngay, không cần bấm "Tính".

## Giao diện nền tối

![Giao diện nền tối (bấm nút Nền tối / Nền sáng để đổi)](img/21-nen-toi.png){80%}
