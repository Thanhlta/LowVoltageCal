# 04. Chọn cáp và sụt áp

Mã nguồn: `src/engine/calculator.ts` (`evaluateSegment`, `makeDropBudget`, `pickStandardPeSection`, `pickStandardNeutralSection`), `src/data/standards.ts` (`CABLE_TABLE`, `getTempFactorK1`, `getGroupingFactorK2`, `getCableRowElectrical`).

Tiêu chuẩn: IEC 60364-5-52 (khả năng mang dòng, phụ lục G sụt áp), IEC 60364-5-54 (PE), TCVN 9207.

## 1. Khả năng mang dòng

```
Iz0  = giá trị bảng (Cu/XLPE, 3 dây mang tải, 30°C không khí / 20°C trong đất)
       × 0,82 nếu PVC × 0,78 nếu nhôm × 1,12 nếu 1 pha (2 dây mang tải)
k    = K1 (nhiệt độ môi trường) × K2 (số mạch đi chung)
Iz   = Iz0 × k × số sợi song song
Điều kiện: Iz ≥ In   (không đạt → CABLE_AMPACITY, lỗi)
```

- Bảng tra Iz0, K1, K2: [11. Bảng tra](11-bang-tra.md).
- K2 lấy theo số mạch người dùng nhập (1–6). **Số sợi song song không được tính thêm vào số mạch.**
- Phương pháp lắp đặt: A1, B1, B2, C, D (trong đất), E, F (khay / thang cáp).
- **Tiết diện lớn nhất: 300 mm².** Không dùng cáp 400 mm² trở lên. Tuyến dòng lớn đi nhiều sợi ≤ 300 mm² song song.
- Chỉ đi song song khi tiết diện ≥ **120 mm²**.

## 2. Điện trở và sụt áp

```
R làm việc = R bảng (XLPE 90°C, PVC 70°C)
ΔU% đoạn = b × Ib × L × (R cosφ + X sinφ) / (1000 × số sợi × U) × 100
   3 pha: b = √3, U = 400 V     1 pha: b = 2, U = 230 V
ΔU% tích lũy = ΔU tích lũy tủ trên + ΔU đoạn       (tính từ thanh cái hạ áp MBA)
```

- Dùng **Ib thực tế** và **cosφ thực tế** của lộ (IEC 60364-5-52 phụ lục G, giống Ecodial).
- **Giới hạn tích lũy:** chiếu sáng 3%, các tải khác 5%. Chỉnh trong "Thông tin dự án".
  - IEC phụ lục G bảng G.52.1: 3% / 5% áp cho công trình lấy điện từ lưới hạ thế công cộng.
  - Công trình có trạm biến áp riêng được 6% / 8%.

| Mã | Mức | Điều kiện |
|---|---|---|
| `VOLTAGE_DROP` | Lỗi | tích lũy > giới hạn. Nếu riêng cấp trên đã ≥ giới hạn − 0,2%, thông báo ghi rõ nguyên nhân ở cấp trên. |
| `VOLTAGE_DROP_NEAR` | Cảnh báo | tích lũy > 95% giới hạn (trước 16/12/2026: 85%) |

## 3. Chia ngân sách sụt áp khi tự chọn cáp

Đây là quy tắc riêng của phần mềm, không phải tiêu chuẩn. Ecodial / ETAP chỉ kiểm tra sụt áp tích lũy. Mục đích: tránh tuyến cấp tủ dùng hết giới hạn khiến lộ cuối vài kW phải đi cáp hàng chục mm².

```
n           = số cấp cáp còn lại phía dưới đoạn (lộ cuối n = 0)
giới hạn    = giới hạn nhỏ nhất của các tải bên dưới (có đèn → 3%)
phần đều    = (giới hạn − ΔU tích lũy phía trên) / (n + 1)
sàn         = 30% × giới hạn / (n + 1)
trần đoạn   = max(phần đều, sàn)
```

- **Sàn:** khi cấp trên đã dùng gần hết giới hạn, đoạn dưới không phóng cáp lên cỡ khổng lồ. Phần mềm chọn cáp hợp lý và **báo lỗi sụt áp** để người thiết kế xử lý tuyến cấp phía trên.
- **Không đạt trần với cả số sợi tối đa:** nới dần trần ×1,5, ×2, ×3 (không vượt phần còn lại) và chọn phương án gần mục tiêu nhất.

**Trả phần sụt áp thừa cho tuyến cấp tủ (từ 22/12/2026).** Chia đều theo số cấp không xét lộ dưới thực cần bao nhiêu, nên tuyến cấp tủ có thể bị chọn dư. Phần mềm tính hai lượt:

1. **Lượt 1:** chọn cáp theo trần ở trên.
2. **Lượt 2:** với mỗi tuyến cấp tủ, tính phần còn thừa sau khi các lộ dưới giữ nguyên cáp lượt 1:

```
mức cho phép tại lộ = 95% × giới hạn của lộ
mức cho phép tại tủ = min(95% × giới hạn của tủ, mức cho phép từng lộ ra − ΔU đoạn của lộ đó ở lượt 1)
trần mới của đoạn   = max(trần lượt 1, mức cho phép tại tủ − ΔU tích lũy phía trên)
```

- Tuyến gần nguồn được dùng phần thừa trước. Nhánh không còn phần thừa giữ trần lượt 1.
- Nhánh nào phát sinh lỗi / cảnh báo mới (cắt từ, chọn lọc…) so với lượt 1 thì chỉ được dùng 50%, rồi 25% phần thừa; vẫn không đạt thì quay về trần lượt 1.
- Lộ đèn / ổ cắm đang bỏ qua sụt áp (§3a) không tham gia.

## 3a. Tùy chọn bỏ qua sụt áp lộ chiếu sáng / ổ cắm

Thông tin dự án → "Bỏ qua kiểm tra sụt áp các lộ chiếu sáng / ổ cắm" (mặc định tắt). Khi bật, áp dụng cho **lộ cuối** (phụ tải không có lộ con) thuộc nhóm Chiếu sáng hoặc Ổ cắm:

- Tự chọn cáp: phương án rẻ nhất đạt Iz ≥ In CB và ổn định nhiệt, không xét trần ΔU.
- Không báo lỗi / cảnh báo sụt áp (VOLTAGE_DROP, VOLTAGE_DROP_NEAR). ΔU đoạn và tích lũy vẫn tính, hiển thị "(bỏ qua kiểm tra)".
- Chia ngân sách (§3): các lộ này không tính là một cấp và không kéo giới hạn nhánh về 3%. Tủ chỉ có lộ đèn / ổ cắm được xem như lộ cuối với giới hạn động lực.
- Vẫn kiểm tra ngắn mạch, ổn định nhiệt, cắt từ / Lmax (lộ ổ cắm có RCD 30 mA thì theo RCD).

Dùng khi tuyến lộ cuối chưa có chiều dài thực tế hoặc sụt áp lộ đèn / ổ cắm được kiểm tra riêng ở bản vẽ chiếu sáng.

## 4. Thuật toán tự chọn cáp

1. **Phương án ứng viên:** mọi tổ hợp tiết diện × số sợi, từ 1 sợi đến số sợi tối đa.

   | Cấp | Số sợi tối đa |
   |---|---|
   | MSB | 10 |
   | MDB | 8 |
   | DB | 6 |
   | Phụ tải | 4 |

   Nếu lộ có nhập "số sợi" cố định thì chỉ xét đúng số sợi đó.
2. Loại phương án có tổng tiết diện < tiết diện tối thiểu (do người dùng hoặc "Tự động khắc phục" đặt).
3. **Sắp xếp:** tổng tiết diện tăng dần, tức ít đồng nhất và rẻ nhất. Bằng nhau thì **ưu tiên nhiều sợi hơn**, ví dụ 2×150 trước 1×300.
4. **Chọn phương án đầu tiên thỏa cả ba điều kiện:**
   - Iz ≥ In;
   - tổng tiết diện ≥ S_min ổn định nhiệt (xem [06](06-bao-ve-va-chon-loc.md));
   - ΔU đoạn ≤ trần (mục 3).
5. **Không có phương án nào đạt:** thử lại với ΔU đoạn ≤ phần còn lại. Nếu phần còn lại < 50% giới hạn, thử ΔU đoạn ≤ 30% giới hạn. Cuối cùng lấy 300 mm² × số sợi tối đa.

## 5. Dây trung tính và dây PE <a id="pe"></a>

| Dây | Tiết diện pha S | Tiết diện chọn |
|---|---|---|
| PE (IEC 60364-5-54 bảng 54.2) | ≤ 16 | S |
| | 16 < S ≤ 35 | 16 |
| | > 35 | cấp chuẩn ≥ S/2 |
| N | < 50 | S |
| | ≥ 50 | cấp chuẩn ≥ S/2 |

**Cách ghi tên cáp:**
- 1 pha: `2xS+1E PE`.
- 3 pha có S < 50: `4xS+1E PE`.
- 3 pha có S ≥ 50: `3xS+1xN+1E PE`.
- Lộ động cơ 3 pha qua bộ khởi động / biến tần (bơm, quạt, AHU, chiller… có ô "Khởi động" DOL, S/D, VFD, SS, TPR): không có trung tính → `3xS+1E PE` (3C+E) với mọi tiết diện, N = 0.
- Riêng **chiller** (tên chứa "chiller" / "máy làm lạnh nước"): cấp nguồn đến tủ điều khiển riêng của chiller nên không gắn bộ khởi động trên lộ (bỏ qua cả khi ô "Khởi động" có ghi), cáp ghi như tủ: 4C+E, hoặc `3xS+1xN+1E` khi ≥ 50 mm².
- Nhiều sợi song song: `n×(...)`.

## 6. Cáp máy phát và cáp tủ bù

- **Cáp máy phát:**
  - Mặc định Cu/XLPE, phương pháp E, 35°C, dài 18 m.
  - Giới hạn sụt áp riêng 2,5% (chỉnh được 0,5–5%).
  - Kat = 1; CB máy phát chọn theo 1,15 × Ir.
- **Cáp tủ bù:**
  - Chọn hàng bảng đầu tiên có Iz0 (phương pháp E) × 0,91 ≥ In CB tủ bù, luôn 1 sợi.
  - Không xét chiều dài, sụt áp, ghép nhóm.

## 7. Tùy chọn thanh dẫn busway thay cáp (từ 16/12/2026)

Mỗi lộ 3 pha có ô **Dây dẫn: Cáp / Busway**. Mặc định là cáp; busway chỉ dùng khi người thiết kế chọn (thường cho tuyến MBA → MSB, MSB → MDB, trục đứng dòng lớn).

| Hạng mục | Cáp | Busway (IEC 61439-6) |
|---|---|---|
| Dòng cho phép | Iz = Iz0 × K1 × K2 × số sợi | Iz = In busway × k nhiệt độ (định mức 35°C, giảm 1%/°C, tối thiểu 0,6). Không có K2 |
| Điện trở, điện kháng | Bảng tra cáp / số sợi | R, X pha theo cấp dòng (mΩ/m, ở nhiệt độ làm việc). Nhôm: R × 1,6 |
| Sụt áp | ΔU = √3·Ib·L·(R cosφ + X sinφ)/U | như cáp, dùng R, X busway |
| Ổn định nhiệt ngắn mạch | S ≥ √(I²t)/k | Icw² × 1 s ≥ I²t xuyên qua CB |
| Dây PE (Ik1 min) | Theo tiết diện PE | Vỏ/thanh PE, lấy R_PE = R pha (thiên an toàn) |
| Ống / thang cáp | Có | Không tính |

**Tự chọn cấp dòng**: cấp nhỏ nhất có Iz ≥ In CB và Icw đạt; rồi theo trần sụt áp của đoạn như cáp (trần, trần × 2, phần ngân sách còn lại).
- **Chọn tay**: chọn cấp dòng trong bảng; thiếu thì báo lỗi kèm nút "Busway → cấp lớn hơn".
- **"Tự động khắc phục"**: với lỗi sụt áp, busway được nâng 1 cấp dòng. Chi phí quy đổi theo đồng thanh dẫn (≈ 1,6 A/mm² × 4 thanh) để so với phương án tăng cáp.

Bảng tra (giá trị tham khảo trung bình LS / Schneider / Siemens — **cần đối chiếu catalogue hãng khi chốt**):

| In (A) | 400 | 630 | 800 | 1000 | 1250 | 1600 | 2000 | 2500 | 3200 | 4000 | 5000 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| R Cu (mΩ/m) | 0,150 | 0,098 | 0,077 | 0,062 | 0,048 | 0,037 | 0,029 | 0,023 | 0,018 | 0,014 | 0,011 |
| X (mΩ/m) | 0,040 | 0,030 | 0,025 | 0,021 | 0,017 | 0,014 | 0,012 | 0,010 | 0,008 | 0,007 | 0,006 |
| Icw 1 s (kA) | 25 | 36 | 50 | 50 | 65 | 65 | 80 | 100 | 100 | 120 | 120 |

**Lõi thanh dẫn và loại busway** (từ 17/12/2026). Khi chọn busway, ô "Lõi dẫn / Cách điện" đổi thành **Lõi thanh dẫn / Loại busway**:
- Lõi **Đồng (Cu)** hoặc **Nhôm (Al)**. Nhôm cùng cấp dòng có R ≈ 1,6 × đồng, nên sụt áp lớn hơn. Nhãn ghi "Busway Cu …" hoặc "Busway Al …".
- Loại **Tự động** (mặc định): lộ phải chạy khi cháy (cùng tiêu chí cáp chống cháy, mục 7a) dùng **busway chống cháy (Fire Rated Busway)**, duy trì cấp điện khi cháy theo IEC 60331 / BS 6387 CWZ. Nhãn ghi "Busway chống cháy (Fire Rated) Cu 1250A 3P+N+PE (Icw 65kA)", chữ màu đỏ như cáp chống cháy. Lộ khác dùng busway thường.
- **Chống cháy (Fire Rated)**: luôn dùng loại chống cháy. **Busway thường**: lộ cấp tải PCCC báo cảnh báo `BUSWAY_NOT_FIRE_RATED`.
- R, X, Icw của busway chống cháy tạm lấy như busway thường. Cần đối chiếu catalogue hãng, vì busway chống cháy thường có vỏ / lớp cách nhiệt dày hơn và có thể phải giảm dòng.

**Lưu ý khi so sánh**: busway gọn, lắp nhanh, dễ rẽ nhánh, nhưng R của busway thường **lớn hơn** bó 6–8 sợi cáp song song đã được nâng cỡ vì sụt áp.

Ví dụ Promea, 8 lộ đang đi ≥ 3 sợi/pha, chuyển sang busway: vẫn 0 lỗi, cấp busway phần lớn bằng In CB. Riêng MDB-F2.1 (Ib 1.924 A, CB 2.500 A) phải lên busway 4.000 A để giữ trần sụt áp; cáp đang là 8 × 240 mm². Với tuyến dài, nên so sánh cả chi phí trước khi chọn.

## 6a. Kết cấu cáp ghi trên nhãn (quy ước TPL, từ 17/12/2026)

| Loại cáp | Ghi |
|---|---|
| Cáp nhiều lõi 2C / 3C / 4C (tiết diện < 50 mm², ghi `4x16`, `2x6`) | Cu/XLPE/PVC |
| Cáp 1 lõi động lực ≥ 10 mm² (tiết diện ≥ 50 mm², ghi `3x185+1x95`) | Cu/XLPE/PVC |
| Cáp 1 lõi động lực 6 … < 10 mm² | Cu/PVC/PVC |
| Dây 1 lõi < 6 mm² (lộ khai cách điện PVC = dây luồn ống, mọi loại tải) | Cu/PVC |
| Dây tiếp địa PE 1 lõi | Cu/PVC (dòng "E … Cu/PVC" trên bản vẽ) |
| Lộ chọn cách điện PVC (bảng dòng PVC), từ 6 mm² | Cu/PVC/PVC |
| Cáp chống cháy (tải PCCC, mục 7a) | Cu/XLPE/PVC-Fr |
| Cáp chống cháy lộ điều khiển (Control) của tải PCCC | Cu/PVC-Fr |

Áp dụng cho mọi nhãn: lộ ra, cáp MBA → MSB, cáp máy phát, cáp tủ bù. Nhôm thay "Cu" bằng "Al".

## 7a. Cáp chống cháy cho tải PCCC (từ 17/12/2026)

- Lộ phải duy trì cấp điện khi cháy dùng cáp chống cháy, ghi **Cu/XLPE/PVC-Fr** (QCVN 06:2022). Gồm: tải PCCC (bơm chữa cháy, quạt hút khói / tăng áp, lộ chế độ PCCC), tải luôn chạy (tủ báo cháy, chiếu sáng sự cố) và mọi tủ cấp tới các tải đó.
- Xét theo vai trò tải. Kịch bản "giữ tải thiết yếu khi cháy" không làm tải ưu tiên thành cáp chống cháy.
- Cáp chống cháy lộ động lực luôn ghi cách điện XLPE, kể cả khi lộ chọn PVC.
- **Lộ điều khiển** của tải PCCC (lộ tải cuối có tên "Control" / "Điều khiển" / "ĐK" / "CTRL") ghi **Cu/PVC-Fr**, không dùng XLPE (từ 18/12/2026). Lộ cấp nguồn cho **tủ** điều khiển ("Tủ điều khiển…", "Control panel", "MCC…") là cáp động lực, vẫn ghi Cu/XLPE/PVC-Fr. Cỡ cáp vẫn tính như cáp thường. Lộ dự phòng không đổi. Lộ đi busway dùng busway chống cháy (mục 7).
- Bản vẽ SLD / PDF / CAD: **chỉ chữ cáp chống cháy (tải PCCC) màu đỏ**. Tải ưu tiên chạy MPĐ nhưng không phải PCCC giữ màu như tải thường.

## 8. Lộ dự phòng (Spare)

Phụ tải có tên bắt đầu bằng **"Spare"** hoặc **"Dự phòng"** (vd. "Spare 1P", "Spare 3P") được coi là lộ dự phòng:
- Chỉ chọn CB theo P khai báo (Ksd = 0 nên không cộng vào tải tủ).
- **Không chọn cáp**, không kiểm tra Iz, sụt áp, ổn định nhiệt, cắt từ / Lmax, ống – thang cáp; chỉ giữ các kiểm tra CB (mã CB_…).
- Bản vẽ CAD / PDF / sơ đồ không ghi cỡ cáp; bảng phụ tải ghi "— (dự phòng)".

