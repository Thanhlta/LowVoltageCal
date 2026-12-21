# Giới thiệu

**LowVoltageCal** là phần mềm tính toán và lập hồ sơ thiết kế hệ thống điện hạ thế 22/0,4 kV của Công ty CP Kỹ thuật Tân Phát Long. Từ danh sách phụ tải, phần mềm tự động:

- tính công suất tính toán theo hệ số sử dụng Ksd / đồng thời Kdt, cân bằng pha;
- chọn công suất máy biến áp (MBA), máy phát dự phòng (MPĐ), tủ bù, UPS;
- chọn cáp (tiết diện, số sợi, ống / thang cáp), thanh cái, CB (MCB / MCCB / ACB) theo hãng;
- tính ngắn mạch Ik3 / Ik1, sụt áp, chiều dài bảo vệ Lmax, ổn định nhiệt, chọn lọc CB (có bảng tra Schneider);
- kiểm tra theo IEC / TCVN, báo lỗi, cảnh báo kèm khuyến nghị và **tự động khắc phục** theo phương án kinh tế;
- xuất thuyết minh PDF, bảng tính Excel / CSV và **bản vẽ sơ đồ nguyên lý AutoCAD (.dxf)** theo mẫu của công ty.

Phương pháp tính và tiêu chuẩn áp dụng được trình bày ở tài liệu riêng **"LowVoltageCal — Phương pháp tính và tiêu chuẩn áp dụng"**. Tài liệu này chỉ hướng dẫn thao tác.

## Cài đặt và khởi động

Phần mềm có hai dạng file, đều chạy trên Windows 10/11 và không cần Internet:

| File | Cách dùng |
|---|---|
| `LowVoltageCal-Setup-x.y.z.exe` | Bộ cài đặt: chạy một lần, tạo biểu tượng **LowVoltageCal** trên Desktop và Start Menu. |
| `LowVoltageCal-Portable-x.y.z.exe` | Bản chạy trực tiếp, không cần cài: bấm đúp để mở. |

Bản mới nhất được bộ phận phần mềm cung cấp (tự build từ kho mã nguồn mỗi khi cập nhật).

## Dữ liệu được lưu ở đâu?

- Mọi thay đổi được **lưu tự động** trong bộ nhớ của phần mềm trên máy đang dùng; mở lại phần mềm sẽ thấy các dự án cũ.
- Dữ liệu này **không tự chuyển sang máy khác** và có thể mất nếu cài lại máy. Hãy thường xuyên dùng **Xuất hồ sơ → Lưu file dự án (.json)** để lưu dự án ra file (gửi đồng nghiệp, lưu trữ hồ sơ), và **Mở file dự án (.json)** để nạp lại.

## Quy ước trong tài liệu

- Ảnh chụp màn hình dùng dự án mẫu **"Nhà máy Cơ khí Chính xác KCN Vsip (630 kVA)"** có sẵn trong phần mềm.
- Các **số trong vòng tròn đỏ** trên ảnh tương ứng với bảng chú thích ngay bên dưới ảnh.
- Tên nút, menu, ô nhập được viết **đậm** đúng như trên màn hình.
- Viết tắt: MBA – máy biến áp; MPĐ – máy phát điện; TBA – trạm biến áp; MSB – tủ phân phối tổng; MDB – tủ phân phối chính; DB – tủ phân phối nhánh / tủ phụ tải; PCCC – phòng cháy chữa cháy; ST – cuộn cắt (shunt trip); SPD – thiết bị chống sét lan truyền.
