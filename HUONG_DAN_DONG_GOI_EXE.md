# Hướng dẫn đóng gói **LowVoltageCal** thành file `.exe` để gửi đi

File cấu hình đóng gói Windows Desktop (`electron/main.cjs`, `electron/icon.png`, `electron-builder.yml`, `BUILD_EXE.bat`, `.github/workflows/build-exe.yml`) đã được tích hợp sẵn vào dự án.

Sau khi đóng gói, bạn sẽ nhận được **2 file**:
- **`LowVoltageCal-Portable-1.0.0.exe`**: File chạy trực tiếp (**1 file duy nhất**), gửi qua Zalo / Email / Google Drive cho đồng nghiệp bấm mở dùng ngay mà **không cần cài đặt** và **không cần mạng Internet**.
- **`LowVoltageCal-Setup-1.0.0.exe`**: Bộ cài đặt Windows chuẩn (tạo icon **LowVoltageCal** trên Desktop & Start Menu).

---

## Cách 1: Đóng gói tự động trên mây (Không cần cài Node.js trên máy bạn)
1. Xuất mã nguồn dự án (Export / Push lên **GitHub**).
2. Mở repository trên GitHub -> vào tab **Actions** -> chọn **Build Windows EXE (LowVoltageCal)** -> bấm **Run workflow**.
3. Chờ ~2–3 phút hoàn tất, tải file **`LowVoltageCal-Windows-EXE.zip`** ở mục **Artifacts** về giải nén lấy file `.exe`.

---

## Cách 2: Đóng gói trực tiếp trên máy tính Windows
1. Tải & giải nén mã nguồn dự án về máy Windows (cài sẵn [Node.js LTS](https://nodejs.org/) nếu máy chưa có).
2. Nhấp đúp chạy file **`BUILD_EXE.bat`** ngay trong thư mục gốc dự án (hoặc mở CMD/PowerShell chạy lần lượt):
   ```cmd
   npm install
   npm run build
   npm install --no-save electron electron-builder
   npx electron-builder --config electron-builder.yml --win
   ```
3. Mở thư mục **`release/`** vừa tạo để lấy file **`LowVoltageCal-Portable-1.0.0.exe`** gửi đi.
