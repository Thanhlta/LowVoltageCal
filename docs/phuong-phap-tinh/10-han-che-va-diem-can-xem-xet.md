# 10. Hạn chế và điểm cần xem xét

Danh sách rà soát phương pháp tính hiện tại so với IEC / Ecodial / ETAP, ngày 16/12/2026. Mỗi mục ghi **ảnh hưởng** và **hướng xử lý đề xuất**. Mục nào đã sửa thì chuyển xuống phần "Đã xử lý" và ghi ngày.

## A. Ảnh hưởng trực tiếp đến kết quả chọn thiết bị

| # | Vấn đề | Ảnh hưởng | Hướng xử lý |
|---|---|---|---|
| A1 <a id="tai"></a> | ~~**Ksd làm giảm Ib của chính lộ cuối.**~~ **Đã xử lý 16/12/2026.** CB và cáp của tải Ksd 0,8 được chọn theo 80% dòng định mức. Ecodial / Schneider chỉ dùng ku khi cộng lên tủ; lộ cuối mang dòng định mức. | CB / cáp lộ cuối có thể nhỏ hơn thực tế. Kat 1,25 đang che bớt phần thiếu. | Lộ cuối dùng Ib = P/η/(√3 U cosφ) không nhân Ksd; Ksd chỉ dùng khi cộng lên tủ. |
| A2 | **Số sợi song song không tính vào hệ số nhóm K2.** IEC 60364-5-52 coi mỗi sợi song song là một mạch trong nhóm. | Tuyến nhiều sợi (vd 8×240) được tính Iz quá cao. | K2 theo (số mạch nhập × số sợi), giới hạn bảng mở rộng tới 9–12 mạch. |
| A3 | **`MAG_TRIP` chỉ là cảnh báo.** IEC 60364-4-41 bắt buộc cắt nguồn tự động; Ecodial báo lỗi. | Lộ dài không đảm bảo cắt sự cố vẫn "đạt". | Nâng lên Lỗi, giữ miễn trừ khi có RCD. |
| A4 | **MCB có thể được gán Icu 15–100 kA** (không tồn tại MCB như vậy). | Đề xuất thiết bị không có thật khi Ik3 lớn. | Khi Ik3 > 10 kA (hoặc 15 kA), tự chuyển MCB lên MCCB. |
| A5 | **Dây trung tính giảm từ 50 mm² mà không xét sóng hài bậc 3** (IEC 60364-5-52 phụ lục E). | Tải LED / IT / UPS có thể quá tải trung tính. | Thêm thông số THD3 theo tủ; THD3 > 15% thì dùng N = pha, > 33% thì chọn cáp theo dòng trung tính. |
| A6 | **Tủ có tải 1 pha vẫn tính Ib cân bằng 3 pha** (S/√3U); dòng pha lớn nhất không được dùng để chọn cáp / CB tủ. | Tủ lệch pha nhiều bị chọn nhỏ. | Ib tủ = max(S/√3U, I pha lớn nhất). |

## B. Ngắn mạch và bảo vệ

| # | Vấn đề | Ảnh hưởng | Hướng xử lý |
|---|---|---|---|
| B1 | Chưa có hệ số hiệu chỉnh K_T của MBA (IEC 60909-0 §6.3.3). c_max = 1,05; IEC cho hệ thống hạ áp dung sai +10% dùng 1,10. | Ik3 max thấp hơn khoảng 3–8%, nên Icu và Icw có thể thiếu. | Thêm K_T; cho chọn c_max 1,05 / 1,10. |
| B2 | Ổn định nhiệt với ACB giả thiết cắt trong 0,1 s, trong khi phần chọn lọc coi ACB có trễ thời gian (tsd 0,2–0,4 s). | Cáp sau ACB có thể thiếu tiết diện ổn định nhiệt. | Dùng tsd thực của ACB (mặc định 0,4 s). |
| B3 | Bảng I²t MCB là ước lượng; > 32 A không có nguồn tiêu chuẩn. Sự cố 1 pha lấy 0,85 Ik3. | Sai số nhỏ khi kiểm tra ổn định nhiệt. | Dùng số liệu IEC 60898-1 phụ lục ZA cấp 3 / catalog hãng. |
| B4 | Hệ số nóng cho Ik1 min (1,15 × R làm việc) ≈ 1,38 R20 với PVC, thấp hơn 1,5 R20 của CENELEC TR 50480. | Lmax của cáp PVC hơi lạc quan. | Dùng 1,5 × R20 cho mọi loại cách điện. |
| B5 | Đã có bảng chọn lọc Schneider (iC60, iC60 RCBO, ComPacT NSX100–630) từ 18/12/2026. Còn ước tính cho: EasyPact CVS / MVS, ACB, iC60 RCBO dưới iC60, C120 / NG125, các hãng khác; chưa có cascading / Ics. | Các cặp chưa có bảng có thể khác Ecodial. | Bổ sung bảng EasyPact, ACB (MTZ), bảng ABB; thêm cascading. |
| B6 | Chưa mô hình dòng góp ngắn mạch của động cơ, MBA song song, máy phát + lưới cùng cấp. | Ik3 thấp hơn thực tế ở nhà máy nhiều động cơ. | Thêm tùy chọn dòng góp động cơ (IEC 60909-0 §3.8). |
| B7 | **Isd đã có từ 16/12/2026.** Chưa có chỉnh định Ir cho MCCB / ACB điện tử; In là cố định. | Không tối ưu được cáp theo Ir như Ecodial. | Thêm Ir (0,4–1 In) cho thiết bị điện tử; điều kiện cáp dùng Ir. |

## C. Phụ tải, nguồn

| # | Vấn đề | Hướng xử lý |
|---|---|---|
| C1 | Chưa kiểm tra sụt áp khi khởi động động cơ; kiểu khởi động (DOL / sao – tam giác / biến tần) chỉ dùng để vẽ. | Kiểm tra sụt áp khởi động theo dòng khởi động từng kiểu; khả năng nhận tải từng bậc của máy phát. |
| C2 | Tủ bù tính theo chế độ NORMAL, dùng lại ở FIRE; cuộn kháng 7% / 14% không tham gia tính toán; cáp tủ bù không xét phương pháp lắp, nhiệt độ, chiều dài. | Tính cáp tủ bù bằng `evaluateSegment` như lộ thường; xét cuộn kháng khi chọn tụ. |
| C3 | Giới hạn nhập Ksd / Kdt / Kat / cosφ / η khác nhau giữa engine, giao diện và Excel (vd Ksd 0,1–1,2 với 0,1–1,0). | Thống nhất một bộ giới hạn dùng chung. |
| C4 | Cỡ MBA không có trong catalog thì phần mềm âm thầm lấy dữ liệu cỡ đầu tiên. | Báo lỗi hoặc nội suy. |
| C5 | Mức tải MBA / máy phát tính trên tải thực; chọn cỡ tính trên tải có dự phòng phát triển. Hai con số này có thể gây hiểu nhầm. | Hiển thị cả hai. |
| C6 | Hệ số K1 ở nhiệt độ > 50°C dùng giá trị của 50°C (IEC: XLPE 55°C là 0,76). | Mở rộng bảng K1. |
| C7 | Cân bằng pha chỉ kiểm tra tại MSB. | Kiểm tra từng tủ. |

## D. Quy tắc riêng của phần mềm (không phải tiêu chuẩn)

Các quy tắc sau là lựa chọn thiết kế của công ty, cần nêu rõ khi đối chiếu với Ecodial / ETAP:
- Kat mặc định 1,00 tải thường / 1,25 động cơ / 1,10 tủ (IEC chỉ yêu cầu Ib ≤ In ≤ Iz; 1,25 và 1,10 là dự phòng của công ty).
- CB cấp tủ ≥ max(Kat × Ib) của các lộ ra.
- Chia ngân sách sụt áp theo cấp, sàn 30%, nới ×1,5 / ×2 / ×3; phần thừa trả lại cho tuyến cấp tủ (04 §3).
- Không dùng cáp > 300 mm²; đi song song từ 120 mm²; ưu tiên nhiều sợi khi bằng tổng tiết diện.
- Giới hạn sụt áp mặc định 3% / 5% (IEC loại A), chặt hơn mức cho trạm riêng (6% / 8%).
- Máy phát chọn theo mục tiêu tải 80%; MBA gợi ý theo mức tải ≤ 85%.

## Đã thử và loại bỏ

| Ngày | Đề xuất | Lý do loại bỏ (đo trên dự án Promea, 844 tải) |
|---|---|---|
| 16/12/2026 | Tuyến cấp tủ chỉ theo giới hạn chiếu sáng khi đèn chiếm ≥ 30% công suất tủ | Lộ lỗi sụt áp tăng từ 3 lên 78. Sụt áp đã mất ở tuyến trên không thể bù bằng cách tăng cáp lộ đèn, nên tuyến cấp tủ có đèn **phải** chừa ngân sách theo giới hạn chiếu sáng. |
| 16/12/2026 | Chặn lộ cuối không tăng quá 2 cấp tiết diện vì sụt áp | Không làm cáp nhỏ đi: tải < 10 A vẫn tối đa 6 mm² vì sàn 30% đã giới hạn sẵn. Chỉ sinh thêm lỗi giả, lộ lỗi tăng lên 95 (chặn 2 cấp) / 79 (chặn 3 cấp). |

## Đã xử lý

| Ngày | Nội dung |
|---|---|
| 22/12/2026 | Tuyến cấp tủ được dùng phần sụt áp mà các lộ dưới không cần tới (04 §3), thay vì chỉ chia đều theo số cấp. Promea: 13 tuyến cấp tủ giảm một cỡ cáp, không lộ nào tăng cáp, không thêm lỗi / cảnh báo. |
| 16/12/2026 | Chia ngân sách sụt áp theo cấp (trước đây tuyến cấp tủ dùng hết ngân sách → lộ cuối phóng cáp). |
| 16/12/2026 | Bỏ cáp 400 mm²; tuyến lớn ưu tiên nhiều sợi ≤ 300 mm². |
| 17/12/2026 | Thêm tùy chọn dự án bỏ qua kiểm tra sụt áp lộ cuối chiếu sáng / ổ cắm (04 §3a). |
| 17/12/2026 | Lộ động cơ 3 pha có bộ khởi động / biến tần ghi cáp 3C+E (không trung tính) thay cho 4C (04 §5); chiller (nhận theo tên) bỏ qua bộ khởi động, giữ 4C+E. |
| 18/12/2026 | Lộ điều khiển (Control) của tải PCCC ghi cáp **Cu/PVC-Fr** thay cho Cu/XLPE/PVC-Fr; lộ cấp nguồn cho tủ điều khiển vẫn là cáp động lực XLPE chống cháy. |
| 18/12/2026 | Thêm mức **Ghi chú** (không tính cảnh báo, không xuất thuyết minh) cho các trường hợp trong phạm vi cho phép: sụt áp > 95% giới hạn nhưng đạt, MBA / MPĐ / UPS / thanh cái mang tải cao nhưng ≤ định mức, chọn dư MBA / MPĐ, máng cáp gần đầy, tiết diện tối thiểu thừa, chọn lọc chưa toàn phần ở lộ thường. Lộ PCCC phải chọn lọc toàn phần: một phần cũng cảnh báo (`SELECTIVITY_PARTIAL`). Sửa gợi ý cỡ CB trên để chọn lọc toàn phần (dùng bội số cắt từ của loại CB ở cỡ mới, bỏ gợi ý quá lớn). Promea: 37 mục cảnh báo → 13 (4 cắt từ, 9 chọn lọc lộ PCCC). Cảnh báo chọn lọc lộ PCCC có phương án xử lý cụ thể + nút (CB cấp trên điện tử LSI cùng cỡ / đúng cỡ, CB nhiệt-từ lớn hơn); Tra **bảng chọn lọc Schneider** LVPED318033EN (≈ 1.300 cặp CB, trích tự động + kiểm tra chéo) thay cho ước tính khi có số liệu. Phương án xử lý lộ PCCC xếp theo chi phí: tăng cỡ CB nhiệt-từ theo bảng hãng → MicroLogic cùng cỡ / CVS → NSX → cấp trực tiếp → LSI (cuối cùng). Tự động khắc phục không tự đổi bộ cắt điện tử. Promea: 13 → 10 cảnh báo (MCC-FP 315 A là NSX400 MicroLogic → 3 lộ PCCC đạt toàn phần theo bảng hãng). |
| 17/12/2026 | Busway: chọn lõi Đồng / Nhôm và loại busway (Tự động / thường / chống cháy Fire Rated). Mặc định lộ cấp tải PCCC đi busway chống cháy, chữ đỏ (trước ghi busway thường, không đổi theo PCCC). Xuất CAD / PDF dự án nhiều MSB: 2 tủ MSB đặt cạnh nhau trên cùng một tờ, rồi tới các tờ tủ nhánh của chúng; MSB phải chia nhiều tờ giữ tờ riêng. |
| 17/12/2026 | Mọi ACB ghi 4P (trước ghi 3P); ABB Emax 2 chọn đúng khung E1.2 / E2.2 / E4.2 / E6.2 theo In. |
| 16/12/2026 | Nút "Xóa tiết diện tối thiểu" để chọn lại cáp sau khi phương pháp tính thay đổi. |
| 16/12/2026 | Kat mặc định theo dự án (1,00 / 1,25 / 1,10), Excel để trống Kat thì theo dự án; CB cấp tủ ≥ CB lộ ra lớn nhất (xét nhiều cấp). |
| 17/12/2026 | Cáp chống cháy: lộ cấp tải PCCC / luôn chạy và tủ chứa chúng ghi Cu/XLPE/PVC-Fr (trước ghi Cu/XLPE như tải thường). Chữ cáp đỏ trên SLD / PDF / CAD chỉ dành cho cáp chống cháy; trước đây tô đỏ mọi lộ ưu tiên chạy MPĐ. Promea: 47 lộ đổi sang cáp chống cháy. |
| 17/12/2026 | Nhãn cáp ghi đủ kết cấu: cáp 2C / 3C / 4C và cáp 1 lõi ≥ 10 mm² ghi Cu/XLPE/PVC, cáp 1 lõi < 10 mm² và lộ chọn cách điện PVC ghi Cu/PVC/PVC, PE ghi Cu/PVC (trước chỉ ghi Cu/XLPE hoặc Cu/PVC). Promea: 474 lộ Cu/XLPE/PVC, 47 lộ Cu/XLPE/PVC-Fr, dây 1 lõi < 6 mm² ghi Cu/PVC (Promea: 282 mạch chiếu sáng, ổ cắm, HVAC nhỏ khai PVC). |
| 17/12/2026 | MSB không có lộ không ưu tiên: tự gộp còn 1 ACB liên lạc (ACB.3 mở khi báo cháy), lộ ưu tiên sang phía tủ bù, bớt 1 ACB. Sắp lộ tách thanh cái áp dụng cả MSB lấy MPĐ từ tủ SYNC dùng chung. Promea MSB-1: 7 lộ ưu tiên + tủ bù ─ ACB.3 4000 A ─ 5 lộ PCCC. |
| 17/12/2026 | Tách thêm phân đoạn PCCC trên thanh cái MSB: ACB.4 có ST cắt các lộ chỉ có tải ưu tiên khi báo cháy, nguồn chỉ cấp tải PCCC; ACB.4 chọn theo tải phân đoạn ưu tiên; lộ ưu tiên không gắn ST riêng; bảng trạng thái 4 ACB / 4 trường hợp. Sắp lộ tách thanh cái dùng cùng tiêu chí ưu tiên với bộ tính (trước chỉ xét "Tải ưu tiên" và bơm chữa cháy). |
| 17/12/2026 | MPĐ chỉ cấp tải ưu tiên + luôn chạy + PCCC. Tủ SYNC dùng chung mở rộng cho 2 MSB trở lên, bỏ khái niệm "MSB không ưu tiên" (trước đó tính theo toàn bộ tải MSB). Công suất tổ máy = max(Σ tải ưu tiên, Σ tải PCCC) của các MSB. CB, cáp / busway, ATS lộ SYNC → MSB theo tải ưu tiên / PCCC của MSB đó. MSB không có tải ưu tiên / PCCC thì không có lộ. Cấu hình cũ tự chuyển. |
| 17/12/2026 | Tủ SYNC dùng chung: trạng thái bảng SYNC gộp cả lỗi cáp / CB tổ máy và lộ ra (trước chỉ xét công suất → báo "Đạt" khi lộ SYNC → MSB quá tải CB). Cáp / CB tổ máy không báo trùng ở MSB không ưu tiên. Thêm cấp CB / ATS 5000 A, 6300 A (trước dừng ở 4000 A). Lộ SYNC → MSB không ưu tiên khi chỉ đóng tay: CB / cáp theo công suất MPĐ còn dư sau khi cấp MSB ưu tiên, không theo toàn bộ tải MSB; ATS của MSB thành viên theo dòng lộ SYNC → MSB đó (không theo tổng các tổ máy). Tùy chọn busway cho đoạn MPĐ → ATS / tủ hòa, tủ hòa → ATS và 3 đoạn của tủ SYNC dùng chung. |
| 17/12/2026 | "Tiết diện tối thiểu" do Tự động khắc phục đặt trước đây được giữ mãi, kể cả khi sụt áp tuyến trên đã giảm. Ví dụ lộ đèn 1,02 kW bị giữ ở 2×10 mm². Nay lộ cuối có mức tối thiểu thừa báo `CABLE_MIN_FLOOR_EXCESS`, kèm nút bỏ. Chỉ báo khi cáp nhỏ hơn vẫn đạt sụt áp (có biên 95%) và Lmax, để Tự động khắc phục không lặp. |
| 17/12/2026 | Rà soát code: (1) CSV thiếu cột Ksd/Kdt làm lệch 18 cột; (2) cáp tủ bù chạy song song khi In CB lớn (trước chỉ 1 sợi ≤ 300 mm²); (3) CB máy phát LSI: kiểm tra cắt từ/Lmax theo Isd đã chỉnh, biên 1,1 × Isd như lộ thường, cập nhật trạng thái sau khi bỏ lỗi; (4) tủ 1 pha có nhánh con và tủ UPS 1P/1P tính Ib theo U pha; (5) cảnh báo MPĐ thiếu dự phòng phát triển (GEN_DEV_RESERVE) như MBA; (6) bảng chọn MBA dùng U dây dự án, Iz lộ dự phòng hiện "—". |
| 17/12/2026 | Lộ dự phòng "Spare…" chỉ chọn CB, không chọn / ghi cỡ cáp. Xuất CAD/PDF có tờ tủ hòa đồng bộ dùng chung. |
| 16/12/2026 | Tùy chọn busway thay cáp cho từng lộ 3 pha (R, X, Icw tham khảo — cần cập nhật theo catalogue hãng). |
| 16/12/2026 | Tủ hòa đồng bộ dùng chung 2 MSB (2 lộ ra ưu tiên / không ưu tiên), chọn tổ máy theo kịch bản vận hành. Ngưỡng nhắc sụt áp gần giới hạn 85% → 95%. |
| 16/12/2026 | Bộ cắt điện tử chỉnh Isd (ACB, MCCB ≥ 100 A): lỗi cắt từ ưu tiên xử lý bằng Isd trước khi tăng cáp. Promea: cảnh báo cắt từ 130 → 1 sau "Tự động khắc phục". |
| 16/12/2026 | A1: lộ cuối chọn CB / cáp theo dòng định mức, Ksd chỉ dùng khi cộng lên tủ. Bắt buộc đi kèm Kat 1,00: nếu không, 131 / 844 tải của Promea có CB nhỏ hơn dòng định mức. |
