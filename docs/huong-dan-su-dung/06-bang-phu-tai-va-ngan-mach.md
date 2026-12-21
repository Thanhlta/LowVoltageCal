# 6. Bảng phụ tải & Cáp, Ngắn mạch & Sụt áp

## 6.1 Bảng phụ tải & Cáp

Tab **Bảng phụ tải & Cáp** liệt kê mọi tủ và lộ theo thứ tự cây phân phối, kèm kết quả chọn cáp và thiết bị.

![Tab Bảng phụ tải & Cáp](img/10-bang-phu-tai.png)

| # | Mục | Chức năng |
|---|---|---|
| 1 | **Nhập từ Excel** | Mở hộp nhập danh sách phụ tải (mục 3.3). |
| 2 | Ô tìm kiếm | Lọc theo mã lộ, tên tải, cáp… |
| 3 | Bộ lọc | **Tất cả** / **Chỉ tủ điện** / **Có cảnh báo** (số trong ngoặc là số lộ đang có lưu ý / lỗi). |
| 4 | Tiêu đề cột | Mã lộ, Tên, P đặt, Ksd / Kdt, P tt, S tt, cos φ, Kat, Ib, **Cáp chọn** (kèm N / PE), Iz, ống HDPE / thang cáp, **CB đề xuất**, hãng & model, ΔU tổng, trạng thái. Kéo ngang để xem hết các cột. |
| 5 | Dòng tủ | Dòng tủ in đậm, lộ con thụt vào bên dưới. Bấm vào một dòng để mở khung Thông số của lộ đó. |
| 6 | **Mở thông số** | Mở lại khung Thông số khi đã đóng (bảng sẽ hẹp lại). |

Phía dưới bảng có bảng **phụ tải theo kịch bản vận hành** (Bình thường, Cháy, Mất lưới…): P, S, cos φ và nguồn cấp / % tải cho từng kịch bản, để kiểm tra MBA và MPĐ được chọn theo kịch bản nặng nhất.

## 6.2 Ngắn mạch & Sụt áp

![Tab Ngắn mạch & Sụt áp](img/11-ngan-mach.png)

| # | Mục | Ý nghĩa |
|---|---|---|
| 1 | Tổng trở nguồn | Tổng trở lưới 22 kV và MBA quy về 0,4 kV (mΩ) — điểm xuất phát tính ngắn mạch. |
| 2 | **Cân bằng pha tại thanh cái** | Dòng các pha L1 / L2 / L3 tại MSB và độ lệch pha (đạt khi ≤ 15%). Phân bổ tải 1 pha đều cho 3 pha nếu lệch lớn. |
| 3 | Bảng ngắn mạch | Theo từng lộ: Z tổng, **Ik3 max**, dòng xung kích ipk, **Icu CB** (phải ≥ Ik3), **Ik1 min** (để kiểm tra cắt khi chạm vỏ), **Lmax** (chiều dài cáp tối đa còn được bảo vệ), Smin ổn định nhiệt, ΔU đoạn / tổng, **Chọn lọc CB** với tầng trên, trạng thái. |

> Đọc nhanh: Icu màu xanh là đạt; Lmax nhỏ hơn chiều dài thực hoặc ΔU vượt giới hạn sẽ có lưu ý — xem khuyến nghị trong khung Thông số của lộ (chương 8).
