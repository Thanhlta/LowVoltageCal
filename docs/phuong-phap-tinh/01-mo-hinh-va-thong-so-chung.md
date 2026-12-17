# 01. Mô hình hệ thống và thông số chung

## 1. Cấu trúc dự án

```
Dự án
 └─ Trạm biến áp (TBA) ── MBA 22/0,4 kV, lưới trung thế (Sk'')
     └─ MSB (1 hoặc nhiều MSB chung 1 TBA)  ── máy phát + ATS, tủ bù, thanh cái
         ├─ MDB ── DB / phụ tải
         ├─ DB  ── DB (tủ phụ) / phụ tải
         └─ phụ tải
```

- Mỗi đoạn (lộ) gồm **CB đặt ở tủ trên + cáp tới tủ / tải dưới**.
- Các phép kiểm tra đều xét **từ thanh cái hạ áp MBA** xuống:
  - ngắn mạch và sụt áp tích lũy theo đường đi từ nguồn;
  - tổng hợp tải từ dưới lên.
- Hệ thống nối đất: **TN-S**.
- Tủ chưa có tải con nhưng có P đặt được tính như một phụ tải ("tủ gộp tải").
- Nhập từ Excel: xem `HUONG_DAN_DANH_SACH_PHU_TAI.md`.

## 2. Thông số dự án mặc định

| Thông số | Mặc định | Ghi chú |
|---|---|---|
| U dây / U pha | 400 V / 230 V | |
| Giới hạn sụt áp tải động lực | 5% | Chỉnh trong "Thông tin dự án" (1–10%) |
| Giới hạn sụt áp chiếu sáng | 3% | |
| Bỏ qua kiểm tra sụt áp lộ chiếu sáng / ổ cắm | tắt | xem 04 §3a |
| Hãng CB | Schneider | ảnh hưởng tên thiết bị và đường I²t |
| SPD | bật | |
| Hệ chống sét ngoài | không | quyết định SPD Type 1+2 tại MSB |
| Cấp chống sét | III | |
| Cắt tải không thiết yếu khi cháy (shunt trip) | bật | |
| Dự phòng phát triển | 0% | chỉ dùng chọn MBA và máy phát |
| Kịch bản cháy | Chỉ PCCC | hoặc "Giữ tải thiết yếu" |
| Nhãn tiêu chuẩn | IEC 60364 / IEC 60909 & TCVN 9206 / 9207 | |

## 3. Mặc định khi tạo mới

| Đối tượng | Mặc định |
|---|---|
| Cáp | Cu/XLPE, phương pháp E, dài 35 m, 35°C, 2 mạch đi chung, tự chọn |
| CB | tự chọn |
| Tủ mới | Kdt 0,85, Kat theo dự án (1,10), cosφ 0,85, η 1 |
| Phụ tải mới | Động cơ 3 pha, Ksd 0,8, η 0,9, cosφ 0,84, Kat theo dự án (động cơ 1,25, tải thường 1,00) |
| MBA mới | 400 kVA dầu, uk 4%, P0 760 W, Pk 4600 W, Sk'' 300 MVA |
| Máy phát | 250 kVA, PF 0,8, X''d 15%, chỉ cấp tải ưu tiên, ATS 4P, cáp 18 m |
| UPS | PF ra 0,9, dự phòng 1,25, η 0,94, lưu điện 30 phút |
| Tủ bù | cosφ mục tiêu 0,95, cuộn kháng 7% |
