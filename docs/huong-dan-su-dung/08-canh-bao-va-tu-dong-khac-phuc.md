# 8. Cảnh báo và tự động khắc phục

Phần mềm kiểm tra mọi lộ, tủ và nguồn theo IEC / TCVN, gồm: dòng cho phép của cáp, sụt áp, Icu ≥ Ik3, cắt khi chạm vỏ (Lmax), ổn định nhiệt, chọn lọc CB, mang tải MBA / MPĐ, cos φ. Kết quả chia ba mức:

- **Đạt** (xanh);
- **Lưu ý / Cảnh báo** (cam ▲): vẫn dùng được nhưng nên xem lại;
- **Lỗi** (đỏ ✖): không đạt tiêu chuẩn, phải sửa trước khi xuất hồ sơ.

Ví dụ dưới đây: tăng chiều dài cáp lộ F1.1 lên 420 m, dòng chạm vỏ Ik1 min (1,33 kA) nhỏ hơn ngưỡng cắt tức thời của CB (3 kA) nên CB không cắt kịp khi chạm vỏ — lộ bị cảnh báo.

![Cảnh báo hiển thị trên cây phân phối và khung Thông số](img/16-canh-bao.png)

| # | Mục | Chức năng |
|---|---|---|
| 1 | **Tự động khắc phục** | Xuất hiện khi dự án còn lưu ý / lỗi. Phần mềm tự sửa toàn bộ theo phương án kinh tế (xem mục 8.1). |
| 2 | **Kiểm tra IEC / TCVN** của lộ | Nội dung lỗi / cảnh báo và **Khuyến nghị điều chỉnh** kèm nút áp dụng từng đề xuất. |
| 3 | Dòng trên cây | Lộ có vấn đề được đánh dấu ▲ / ✖ để tìm nhanh. |
| 4 | Bộ đếm trạng thái | Tổng số mục đạt / lưu ý / lỗi của dự án. Mục tiêu: 0 lỗi. |

Cách xử lý từng lộ:

1. Bấm lộ có dấu ▲ / ✖ trên cây (hoặc lọc **Có cảnh báo** trong Bảng phụ tải).
2. Đọc khung **Kiểm tra IEC / TCVN** và **Khuyến nghị điều chỉnh**.
3. Bấm nút đề xuất phù hợp (ví dụ tăng tiết diện, thêm sợi song song, đổi bộ cắt điện tử…) hoặc sửa tay thông số.

## 8.1 Tự động khắc phục

Bấm **Tự động khắc phục** trên thanh tiêu đề. Phần mềm sửa toàn dự án rồi hiện báo cáo các thay đổi:

![Báo cáo tự động khắc phục](img/17-tu-dong-khac-phuc.png)

| # | Mục | Ý nghĩa |
|---|---|---|
| 1 | Tóm tắt | Số **Lỗi**, **Lưu ý** trước → sau, số **Lộ đã điều chỉnh** và nguyên tắc sửa: CB, MBA, MPĐ chọn cấp chuẩn nhỏ nhất đạt yêu cầu; sụt áp — tăng cáp ở đoạn giảm ΔU hiệu quả nhất trên khối lượng đồng; cắt từ — ưu tiên đổi MCB sang đường cong B (không phát sinh chi phí). |
| 2 | Thay đổi nguồn | Điều chỉnh MBA, máy phát, tủ bù (nếu có). |
| 3 | **Thay đổi theo lộ** | Bảng từng lộ: **Cáp trước → sau**, **CB trước → sau** và **Lý do** (ví dụ "Theo lộ cấp trên": CB / Icu chọn lại theo thay đổi của tầng trên). |
| 4 | **Hoàn tác** / **Giữ thay đổi** | Hoàn tác: trả dự án về trạng thái trước khi sửa. Giữ thay đổi: chấp nhận kết quả. |

> Tự động khắc phục không xử lý được mọi trường hợp (ví dụ lộ quá dài cần đổi phương án cấp điện). Các mục còn lại cần kỹ sư quyết định — đọc khuyến nghị của từng lộ.
