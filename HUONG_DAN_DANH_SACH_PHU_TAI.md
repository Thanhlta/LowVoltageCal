# Hướng dẫn lập & xử lý file Excel danh sách phụ tải (LowVoltageCal)

Tài liệu này dùng cho **người lập file** và cho **Claude** khi được nhờ kiểm tra / sửa / lập lại
file danh sách phụ tải. Mọi quy tắc dưới đây khớp với bộ đọc thật của phần mềm
(`src/utils/excelImportExport.ts` → `parseLoadMatrix`, `src/utils/excelImportApply.ts`).
Khi code đổi, cập nhật lại tài liệu này.

## 1. Kiểm tra nhanh một file

```powershell
cd D:\OneDrive\CLAUDE_THANHLTA\LowVoltageCal
npx tsx scripts/check-load-list.ts "D:\đường dẫn\file.xlsx" --tree --calc
```

Script dùng **đúng bộ đọc của phần mềm** nên kết quả giống hệt khi bấm "Nhập danh sách tải từ Excel":

- cảnh báo khi nhập, trạm biến áp ↔ MSB, số MDB/DB/tải và P đặt từng MSB;
- dòng có "Tủ cấp nguồn" để trống được gắn vào tủ nào (tự suy ra);
- `--tree`: cây tủ, đánh dấu `[tủ gộp … kW]` và `[TRỐNG]`;
- `--calc`: tính như "Tạo dự án mới & tự gợi ý MBA" (MBA, Ptt, Stt, mang tải từng trạm).

## 2. Cấu trúc file

- Phần mềm **chỉ đọc sheet đầu tiên**. Sheet hướng dẫn / ghi chú phải đặt sau.
- Dòng tiêu đề được tự dò trong **15 dòng đầu** (dòng khớp nhiều tên cột nhất). Phía trên có thể có
  tiêu đề, ghi chú.
- Ô gộp (merge) được điền xuống mọi ô trong vùng gộp → gộp ô "Tủ cấp nguồn" cho nhiều dòng là được.
- Dòng không có cả mã lẫn tên bị bỏ qua (dòng trống, dòng tổng cộng không mã/tên).
- Tên cột nên **giữ nguyên như file mẫu** (tải ở nút "Tải file Excel mẫu"). Bộ đọc so khớp không dấu,
  không phân biệt hoa thường, có chấp nhận một số tên khác (Parent, Code, Kind, Power…), nhưng tên
  chuẩn là an toàn nhất.

### 20 cột chuẩn (thứ tự như file mẫu)

| # | Tiêu đề cột | Bắt buộc | Giá trị hợp lệ | Để trống → |
|---|---|---|---|---|
| 1 | Tủ cấp nguồn | | Mã tủ cha; mã MSB; mã TBA (chỉ ở dòng MSB) | Suy ra theo dòng phía trên (mục 3.3) |
| 2 | Mã lộ / Mã tủ | ✔ | Duy nhất trong file | — |
| 3 | Tên tủ / Phụ tải | ✔ | | — |
| 4 | Loại | | `MSB`, `MDB`, `DB`, `LOAD` | Theo tiền tố mã MSB-/MDB-/DB-/SMDB-; còn lại P = 0 → DB, P > 0 → LOAD |
| 5 | Nhóm tải | | `MOTOR`, `HVAC`, `LIGHTING`, `SOCKET`, `FIRE_PUMP`, `SMOKE_FAN`, `OTHER` | OTHER |
| 6 | Số pha | | `3P`, `1P_L1`, `1P_L2`, `1P_L3` | 3P |
| 7 | P đặt (kW) | ✔ | ≥ 0 | 0 (phụ tải P = 0 → tự gán 5 kW, có cảnh báo) |
| 8 | Hệ số Ksd/Kdt | | Tải: Ksd 0.1–1.0 (0 = thiết bị dự phòng); tủ: Kdt 0.8–1.0 | Tải 0.8; tủ tự gợi ý Kdt |
| 9 | cos phi | | 0.50–0.99 | 0.85 |
| 10 | Hiệu suất η | | 0.60–1.00 | 0.92 cho MOTOR/FIRE_PUMP/SMOKE_FAN, còn lại 1.0 |
| 11 | Chất liệu cáp | | `Cu`, `Al` | Cu |
| 12 | Cách điện | | `XLPE`, `PVC` | XLPE |
| 13 | Phương pháp đi dây | | `A1`, `B1`, `B2`, `C`, `D`, `E`, `F` (IEC 60364-5-52) | E |
| 14 | Chiều dài L (m) | | ≥ 1 | 30 |
| 15 | Nhiệt độ (°C) | | 15–55 | 35 |
| 16 | Số mạch chung | | 1–6 | 2 |
| 17 | Hệ số an toàn (Kat) | | 1.0–2.5 (In ≥ Kat × Ib) | **Để trống** = Kat mặc định của dự án (1.00 tải thường / 1.25 động cơ–HVAC–bơm–quạt / 1.10 tủ). Chỉ điền khi lộ cần Kat riêng |
| 18 | Tải ưu tiên (MPĐ) | | `x` / `Có` | Không ưu tiên |
| 19 | Chế độ vận hành | | `Thường`, `Ưu tiên`, `PCCC`, `Luôn chạy` | Theo Nhóm tải + cột 18 |
| 20 | Khởi động | | `DOL`, `S/D`, `VFD`, `SS`, `TPR` | Không vẽ bộ khởi động |

## 3. Cấp tủ và cột "Tủ cấp nguồn"

### 3.1 Cấp tủ cho phép

**TBA → MSB → MDB hoặc DB → DB (tủ phụ tải) / phụ tải → phụ tải**

| Tủ | Được cấp xuống |
|---|---|
| MSB (tủ tổng) | MDB, DB, phụ tải |
| MDB (tủ phân phối chính) | DB, phụ tải |
| DB (tủ nhánh / tủ phụ tải) | DB con, phụ tải — nhiều cấp tùy ý (tủ AHU, tủ điều khiển, tủ tầng…) |
| LOAD (phụ tải) | — |

MDB chỉ đặt dưới MSB. MDB dưới DB/MDB → cảnh báo "không đúng cấp" (vẫn nhập nhưng sai cấp).

### 3.2 Nhiều MSB và trạm biến áp (TBA)

- Mỗi mã MSB khác nhau là một tủ tổng riêng. `MSB-01` ≡ `MSB-1` ≡ `MSB01` (bỏ số 0 đầu, dấu, khoảng trắng).
  Ghi `MSB` trơn = MSB đầu tiên.
- Không cần dòng khai báo MSB: chỉ cần ghi `MSB-1`, `MSB-2` ở cột "Tủ cấp nguồn" của các tủ/tải nối thẳng.
  Khi đó **mỗi MSB một trạm biến áp riêng** (TBA-01 ↔ MSB đầu tiên, TBA-02 ↔ MSB thứ hai…).
- Muốn nhiều MSB **chung một trạm**: khai báo mỗi MSB một dòng `Loại = MSB`, P đặt = 0, cột
  "Tủ cấp nguồn" ghi mã trạm:

  | Tủ cấp nguồn | Mã lộ / Mã tủ | Tên | Loại | P đặt |
  |---|---|---|---|---|
  | TBA-01 | MSB-1 | Tủ tổng 1 | MSB | 0 |
  | TBA-01 | MSB-2 | Tủ tổng 2 | MSB | 0 |
  | TBA-02 | MSB-3 | Tủ tổng 3 | MSB | 0 |

  Cùng mã TBA → chung trạm; dòng MSB để trống "Tủ cấp nguồn" → trạm riêng.
- Ghi mã MSB (thay vì mã TBA) ở cột "Tủ cấp nguồn" của dòng MSB → cảnh báo, coi như trạm riêng.
- Tạo dự án mới: MBA mỗi trạm tự chọn (MBA dầu) theo phụ tải tính toán sau bù, mang tải ≤ 80%; lớn
  nhất 2500 kVA — vượt thì mang tải > 80% và phải xử lý tay.

### 3.3 Để trống "Tủ cấp nguồn"

Phần mềm gắn vào tủ **gần nhất phía trên** (theo thứ tự dòng) được phép chứa loại đó:

- phụ tải → DB hoặc MDB gần nhất phía trên (kể cả DB con, vd tủ AHU);
- DB → MDB gần nhất phía trên (hoặc MSB); **không bao giờ tự suy ra DB con dưới DB**;
- MDB → MSB.

Dòng khai báo MSB (Loại = MSB) mở khu vực mới: các dòng trống tủ cha phía sau không gắn vào tủ của
MSB trước. **Khuyến nghị: ghi đầy đủ "Tủ cấp nguồn" cho mọi dòng** (file Promea làm vậy, không có dòng
nào phải suy ra) — tránh gắn nhầm khi sắp xếp lại dòng.

### 3.4 Tủ con (DB cấp cho DB)

Ví dụ tủ AHU cấp từ tủ MCC:

| Tủ cấp nguồn | Mã lộ / Mã tủ | Tên | Loại | P đặt |
|---|---|---|---|---|
| MCC-F2.AC_1F | F2/1F/AHU/001 | Tủ AHU-001 | DB | 0 |
| F2/1F/AHU/001 | AHU-001.P1 | Quạt AHU | LOAD | 4 |
| F2/1F/AHU/001 | AHU-001.P2 | Bơm coil | LOAD | 0.37 |
| F2/1F/AHU/001 | AHU-001.CO | Điều khiển | LOAD | 0.5 |

Dòng tủ con **phải ghi rõ** mã DB cha.

### 3.5 Tủ chưa có phụ tải con (tủ gộp tải)

- Tủ MDB/DB không có tải con, P đặt > 0 → tính như **một phụ tải** theo P đặt, Ksd, cos φ, η, số pha,
  nhóm tải của chính dòng tủ (không tạo tải giả). Khi thêm tải con, công suất tính từ tải con.
- Ô "Hệ số Ksd/Kdt" của tủ gộp là **Ksd** (để trống → 0.8).
- Tủ không có tải con, P đặt = 0 → cảnh báo "tủ trống".
- Tủ có tải con mà dòng tủ vẫn ghi P đặt → P đó **không dùng** (có cảnh báo). Muốn giữ con số tổng để
  đối chiếu thì ghi ở cột khác (sheet đầu chỉ đọc các cột trên).

## 4. Hệ số Ksd / Kdt

- **Ksd** nhập ở **từng phụ tải**: Ptt tải = P đặt / η × Ksd. Ksd = 0 = thiết bị dự phòng (bơm PCCC dự
  phòng): không cộng vào tủ, CB/cáp riêng vẫn chọn theo công suất đầy đủ.
- **Kdt** nhập ở **tủ** (MDB/DB): chỉ xét các lộ không chạy cùng lúc, thường 0.8–1.0 (HVAC, PCCC, UPS ≈ 1.0).
  Ptt tủ = Kdt × Σ Ptt lộ ra. **Không** lấy trung bình Ksd làm Kdt (nhân Ksd hai lần → tải thiếu).
  Kdt < 0.8 → cảnh báo. Để trống → phần mềm gợi ý theo loại tải bên dưới.

## 5. Chế độ vận hành, ưu tiên, PCCC

- `FIRE_PUMP`, `SMOKE_FAN` tự là tải PCCC: chạy khi Cháy và Mất lưới, luôn được MPĐ cấp.
- Cột "Tải ưu tiên (MPĐ)" = `x` → tải/tủ được MPĐ cấp khi mất lưới. Đánh dấu ở tủ → cả tủ.
- Cột "Chế độ vận hành" ghi đè: `Thường` (chỉ bình thường), `Ưu tiên` (bình thường + mất lưới),
  `PCCC` (cháy + mất lưới), `Luôn chạy` (cả 3 — tủ báo cháy, chiếu sáng sự cố). Ghi ở tủ → tải
  bên trong kế thừa.
- MBA chọn theo chế độ nặng nhất giữa Bình thường và Cháy; MPĐ theo max(mất lưới không cháy, mất lưới khi cháy).

## 6. Lỗi hay gặp

| Hiện tượng | Nguyên nhân | Sửa |
|---|---|---|
| Tải một MSB quá lớn, MSB kia quá nhỏ | (Bản cũ trước 12/2026) mọi mã MSB-x bị gộp chung | Đã sửa; kiểm tra bằng script mục 1 |
| Công suất một tủ bằng 0 | Tủ không có tải con và P đặt = 0 | Nhập P đặt cho tủ hoặc thêm tải con |
| Tải bị gắn sai tủ | "Tủ cấp nguồn" trống, dòng bị sắp xếp lại | Ghi rõ "Tủ cấp nguồn" mọi dòng |
| Tủ con thành tủ ngang cấp | Dòng DB con để trống "Tủ cấp nguồn" | Ghi mã DB cha |
| Tự sinh tủ "Tủ phân phối X" nối thẳng MSB | "Tủ cấp nguồn" ghi mã tủ không có dòng khai báo (gõ sai, thừa khoảng trắng khác ký tự) | Sửa mã cho khớp dòng khai báo tủ |
| Tải bị nối vào tủ khai báo đầu tiên | Trùng mã tủ | Đặt mã tủ duy nhất |
| Nhóm tải sai | Ghi chữ tự do: "Máy bơm chữa cháy" → nhận MOTOR (chữ "máy" được xét trước) | Ghi đúng mã: `FIRE_PUMP`, `SMOKE_FAN`, `HVAC`… |
| Mọi tải 1 pha dồn pha L1 | Ghi `1P` / `1 pha` → hiểu là `1P_L1` | Ghi `1P_L1` / `1P_L2` / `1P_L3`, hoặc dùng "Tự cân pha" trong phần mềm |
| Phụ tải P = 0 thành 5 kW | Thiếu số liệu P | Nhập P đặt; thiết bị dự phòng dùng Ksd = 0 |
| Không đọc được dữ liệu | Danh sách không nằm ở sheet đầu | Đưa sheet danh sách lên đầu |

## 7. Quy trình cho Claude khi xử lý lại file danh sách tải

1. **Không ghi đè file gốc.** Lưu bản mới cùng thư mục, thêm hậu tố phiên bản (`…-R01.xlsx`, `-R02`…).
2. Chạy `scripts/check-load-list.ts --tree --calc` trên file gốc, ghi nhận cảnh báo, P đặt từng MSB,
   Ptt từng trạm (để so sánh sau).
3. Đọc file bằng Node (Python không có sẵn trên máy). Dùng **exceljs** để sửa ô tại chỗ khi cần giữ
   định dạng; SheetJS (`xlsx`) chỉ dùng để đọc. Ghi rõ dòng số mấy, ô nào đổi gì.
4. Sửa theo các mục 3–6: Loại đúng cấp, "Tủ cấp nguồn" đầy đủ, mã tủ cha khớp dòng khai báo, Nhóm tải
   bằng mã chuẩn, số pha L1/L2/L3, Kdt tủ 0.8–1.0 và Ksd ở tải, khai báo MSB/TBA nếu nhiều MSB chung trạm.
   Không tự đổi số liệu kỹ thuật (P, Ksd, cos φ, chiều dài) khi người dùng chưa đồng ý — chỉ báo.
5. Chạy lại script trên file mới. Báo cho người dùng: thay đổi theo từng nhóm, cảnh báo còn lại, so sánh
   P đặt / Ptt / MBA trước–sau.
6. Script đọc file bằng code trong `src/` của repo: nếu người dùng dùng bản EXE cũ hơn repo, kết quả có
   thể khác — hỏi phiên bản khi có chênh lệch.

## 8. Dự án đang dùng

- **Promea** — `D:\OneDrive\4. Du_An\2026\7.Prome\Promea-Danh sach-phu-tai-lowvoltagecal.xlsx`
  (sheet `Danh_sach_phu_tai`, tiêu đề dòng 4, 20 cột chuẩn). 2 MSB không khai báo dòng MSB → 2 trạm:
  MSB-1 (12 lộ, 4 121 kW đặt) và MSB-2 (10 lộ, 3 053 kW đặt). Mọi dòng đã ghi "Tủ cấp nguồn".
  Các tải `F2/1F/AHU/xxx` dưới `MCC-F2.AC_1F` đang là LOAD; nếu là tủ AHU có nhiều lộ thì đổi sang DB
  và thêm tải con (mục 3.4), hoặc để DB không tải con để tính theo P đặt (mục 3.5).

## Lộ dự phòng (Spare)

Đặt tên phụ tải bắt đầu bằng "Spare" hoặc "Dự phòng" (vd. "Spare 1P", "Spare 3P"), Ksd = 0. Phần mềm chỉ chọn CB, không chọn cáp và không ghi cỡ cáp trên bản vẽ. Cột chiều dài có thể để bất kỳ.

## Bộ khởi động (cột "Khởi động")

Áp dụng cho Nhóm tải MOTOR, FIRE_PUMP, SMOKE_FAN, HVAC (nhóm khác bỏ qua). Nhóm HVAC (quạt, AHU, bơm nước lạnh, máy lạnh cục bộ…) không tự chọn: ghi rõ DOL / VFD… cho thiết bị cần vẽ bộ khởi động, để trống nếu thiết bị có bộ điều khiển riêng. Giá trị: DOL, S/D, VFD, SS (khởi động mềm), TPR, hoặc "Không".
Để trống → phần mềm tự chọn khi nhập:

| Nhóm tải | P đặt | Bộ khởi động |
|---|---|---|
| FIRE_PUMP, SMOKE_FAN | ≤ 11 kW | DOL |
| FIRE_PUMP, SMOKE_FAN | > 11 kW | S/D |
| MOTOR | ≤ 7,5 kW | DOL |
| MOTOR | 7,5 – 45 kW | S/D |
| MOTOR | > 45 kW | SS |

Muốn biến tần (VFD) thì ghi rõ VFD. Ghi "Không" nếu thiết bị có tủ điều khiển riêng (không vẽ bộ khởi động trong tủ).

