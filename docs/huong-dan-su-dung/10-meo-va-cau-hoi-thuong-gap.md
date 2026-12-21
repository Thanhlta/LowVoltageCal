# 10. Mẹo và câu hỏi thường gặp

**Mất dữ liệu khi đổi máy?** Dữ liệu tự lưu chỉ nằm trên máy đang dùng. Luôn **Lưu file dự án (.json)** vào thư mục dự án (OneDrive / ổ mạng) và mở file đó trên máy khác.

**Nhập Excel báo bỏ qua dòng hoặc tủ sai cấp?** Kiểm tra cột "Tủ cấp nguồn" có ghi đúng mã tủ cha đã khai báo; mã không được trùng; tủ con phải nằm dưới tủ cha cùng nhánh. Xem tài liệu HUONG_DAN_DANH_SACH_PHU_TAI.md.

**Muốn giữ cáp / CB theo ý mình?** Tắt **Tự chọn tiết diện** hoặc **Tự chọn CB** của lộ đó rồi nhập tay. Phần mềm vẫn kiểm tra và báo nếu không đạt.

**Sụt áp lộ chiếu sáng / ổ cắm bị báo dù cáp đủ dòng?** Tick **Bỏ qua kiểm tra sụt áp các lộ chiếu sáng / ổ cắm** trong Thông tin dự án nếu thiết kế lộ cuối theo dòng và ổn định nhiệt.

**Lmax nhỏ hơn chiều dài cáp (không cắt kịp khi chạm vỏ)?** Theo thứ tự chi phí: đổi MCB sang đường cong B (tải không phải động cơ) → tăng tiết diện cáp → lắp RCD / RCBO → dùng bộ cắt điện tử chỉnh Isd. Nút **Tự động khắc phục** làm theo đúng thứ tự này.

**Đổi hãng CB?** Đổi ở ô **Hãng CB** trên thanh tiêu đề (toàn dự án) hoặc trong khung Thông số của từng lộ (riêng lộ đó). Model, Icu và bảng chọn lọc cập nhật theo hãng.

**Máy phát quá tải khi có cháy?** Kiểm tra **Chế độ vận hành** của các tải (Ưu tiên / PCCC / Luôn chạy); chỉ tải thật sự cần mới để chạy ở kịch bản Mất lưới / Cháy. Xem bảng kịch bản vận hành dưới Bảng phụ tải.

**Thứ tự tờ bản vẽ, thứ tự lộ không như mong muốn?** Kéo thả tủ trên cây phân phối (nút kéo bên trái tên tủ).

**Bản vẽ CAD thiếu khung tên?** Nạp khung tên một lần (mục 9.4); lần xuất sau dùng lại.

**Nhiều MSB dùng chung một trạm / một cụm máy phát?** Thêm MSB bằng **+ MSB** trên dòng TBA; cấu hình **Tủ hòa đồng bộ dùng chung** ở tab MBA, MPĐ & Tủ bù.
