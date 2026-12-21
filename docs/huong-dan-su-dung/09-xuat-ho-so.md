# 9. Xuất hồ sơ

## 9.1 Menu Xuất hồ sơ

Bấm **Xuất hồ sơ** ở góc trên bên phải.

![Menu Xuất hồ sơ](img/18-xuat-ho-so.png){45%}

| # | Mục | Chức năng |
|---|---|---|
| 1 | Excel / CSV | Xuất bảng tính phụ tải, cáp, CB, ngắn mạch ra Excel (.xlsx, có khung tiêu đề công ty) hoặc CSV. |
| 2 | Thuyết minh PDF | Xuất thuyết minh tính toán PDF trực tiếp. |
| 3 | Bản vẽ AutoCAD | Xuất sơ đồ nguyên lý (.dxf, mở được bằng AutoCAD và lưu lại thành .dwg). |
| 4 | **Nạp khung tên CAD** | Nạp khung tên / khung bản vẽ của công ty (mục 9.4). |
| 5 | **Xem trước PDF** | Mở cửa sổ xem trước và chọn nội dung thuyết minh trước khi tải (mục 9.2). |
| 6 | Nhập Excel, tải file mẫu | Nhập danh sách phụ tải và tải file Excel mẫu (chương 3). |
| 7 | Lưu / mở file dự án (.json) | Lưu toàn bộ dự án ra file để lưu trữ, gửi đồng nghiệp; mở lại file đã lưu. |

## 9.2 Thuyết minh PDF

![Cửa sổ xem trước thuyết minh PDF](img/19-xem-truoc-pdf.png)

| # | Mục | Chức năng |
|---|---|---|
| 1 | Nội dung thuyết minh | Tick các phần cần in: **Nguồn (MBA / MPĐ / Bù)**, **Chống sét SPD**, **Cân bằng pha**, **Bảng phụ tải & Cáp**, **Sơ đồ đơn tuyến**. |
| 2 | Lớp thông số | Nhóm thông số in trên sơ đồ trong PDF: công suất / Ib, cáp & PE, thiết bị CB, Ik3 / ΔU / Lmax, nhánh SPD. |
| 3 | Kiểu sơ đồ đơn tuyến | **Như bản vẽ CAD (theo mẫu)** — giống file DXF; hoặc **Tổng quan + chi tiết** (kiểu cũ). |
| 4 | **Tải file PDF** | Tải thuyết minh về máy. |

> Các ghi chú mức **thông tin** (không phải lỗi / cảnh báo) không đưa vào thuyết minh. Nên xử lý hết lỗi trước khi xuất.

## 9.3 Bản vẽ AutoCAD

Bấm **Xuất CAD (.dxf)** (trên tab Sơ đồ đơn tuyến hoặc trong menu Xuất hồ sơ). Phần mềm tạo một file DXF gồm nhiều tờ **SLD-01, SLD-02…**: tờ đầu là MSB, mỗi tủ MDB / DB một tờ, kèm tờ tủ hòa đồng bộ (nếu có). Thứ tự tờ theo thứ tự tủ trên cây phân phối.

Mỗi tờ vẽ đầy đủ theo mẫu của công ty:

- nguồn MBA / máy phát, cáp tổng, CB đầu vào, **ATS** (khóa chuyển 0 / 1) hoặc **M&E INTERLOCK** giữa 2 ACB, đèn báo pha, bảng diễn giải trạng thái ACB;
- relay bảo vệ **EF/OC**, **UV/OV** qua PCT, cuộn cắt **ST** và đường tín hiệu từ relay, đồng hồ đa năng (Power Meter, MM → BMS), MCT;
- thanh cái, SPD và CB bảo vệ, tủ bù (cấp tụ, cuộn kháng, contactor, bộ điều khiển APFR);
- các lộ ra: CB, ST theo tín hiệu báo cháy (FIRE ALARM), bộ khởi động, cáp, ký hiệu tải;
- bảng phụ tải cuối tờ: tên tủ / tải, công suất, hệ số đồng thời, công suất tính toán.

![Tờ bản vẽ CAD của MSB-01 (dự án mẫu, xuất từ phần mềm)](img/22-ban-ve-cad-1.png)

![Tờ bản vẽ CAD của tủ nhánh DB-CNC](img/22-ban-ve-cad-2.png){70%}

Mở file DXF bằng AutoCAD, kiểm tra rồi **Save As** sang .dwg. Các lớp (layer) được đặt tên theo nhóm đối tượng để dễ chỉnh sửa.

## 9.4 Khung tên CAD

Để các tờ bản vẽ có khung tên công ty, bấm **Khung tên DWG** (tab Sơ đồ đơn tuyến) hoặc **Xuất hồ sơ → Nạp khung tên CAD**:

![Nạp khung tên AutoCAD](img/20-khung-ten-cad.png){80%}

| # | Mục | Chức năng |
|---|---|---|
| 1 | Vùng chọn file | Kéo thả hoặc bấm chọn file khung tên `.dwg` (R14–2024) hoặc `.dxf`. Khung tên được ghi nhớ cho các lần xuất sau. |
| 2 | Mẹo điền thông tin tự động | Nếu khung tên có Block Attribute (SO_HIEU, TEN_BAN_VE, TEN_DU_AN, CHU_DAU_TU…) hoặc chữ dạng {PROJECT}, {SHEET_NO}, {SHEET_TITLE}, {DATE}, phần mềm tự điền số tờ, tên tủ, tên dự án cho từng tờ. Khung tên chỉ có nhãn cố định (TÊN BẢN VẼ, DRAWING No, DỰ ÁN, DATE…) cũng được nhận diện để điền vào ô tương ứng. |
| 3 | **Xuất CAD (.dxf) ngay** | Xuất bản vẽ với khung tên vừa nạp. |
