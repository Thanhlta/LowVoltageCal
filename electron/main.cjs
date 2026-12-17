const { app, BrowserWindow, Menu, protocol, net, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const DIST_DIR = path.join(__dirname, '..', 'dist');

// Register custom privileged scheme so root-relative paths (/assets/...)
// and localStorage persist reliably across desktop launches.
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

function resolveDistFile(requestUrl) {
  const url = new URL(requestUrl);
  let pathname = decodeURIComponent(url.pathname);
  if (pathname === '/' || pathname === '') {
    pathname = '/index.html';
  }
  const candidate = path.normalize(path.join(DIST_DIR, pathname));
  if (!candidate.startsWith(DIST_DIR)) {
    return path.join(DIST_DIR, 'index.html');
  }
  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    return candidate;
  }
  return path.join(DIST_DIR, 'index.html');
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    title: 'LowVoltageCal — Công ty Cổ phần Kỹ thuật Tân Phát Long',
    icon: path.join(__dirname, 'icon.png'),
    backgroundColor: '#f8fafc',
    autoHideMenuBar: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.maximize();

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  /** Gửi lệnh menu vào trang (TopBar lắng nghe sự kiện 'lvc-menu'); userGesture để mở hộp chọn file */
  const sendMenu = (cmd) =>
    win.webContents
      .executeJavaScript(`window.dispatchEvent(new CustomEvent('lvc-menu', { detail: ${JSON.stringify(cmd)} }))`, true)
      .catch(() => {});

  const menuTemplate = [
    {
      label: 'Tệp',
      submenu: [
        {
          label: 'Lưu file dự án (.json)',
          accelerator: 'CmdOrCtrl+S',
          click: () => sendMenu('save-json'),
        },
        {
          label: 'Mở file dự án (.json)',
          accelerator: 'CmdOrCtrl+O',
          click: () => sendMenu('open-json'),
        },
        { type: 'separator' },
        {
          label: 'In báo cáo (Ctrl+P)',
          accelerator: 'CmdOrCtrl+P',
          click: () => win.webContents.print(),
        },
        { type: 'separator' },
        {
          label: 'Tải lại ứng dụng',
          accelerator: 'CmdOrCtrl+R',
          click: () => win.reload(),
        },
        { type: 'separator' },
        { label: 'Thoát', role: 'quit' },
      ],
    },
    {
      label: 'Chỉnh sửa',
      submenu: [
        { label: 'Hoàn tác', role: 'undo' },
        { label: 'Làm lại', role: 'redo' },
        { type: 'separator' },
        { label: 'Cắt', role: 'cut' },
        { label: 'Sao chép', role: 'copy' },
        { label: 'Dán', role: 'paste' },
        { label: 'Chọn tất cả', role: 'selectAll' },
      ],
    },
    {
      label: 'Hiển thị',
      submenu: [
        { label: 'Phóng to', role: 'zoomIn' },
        { label: 'Thu nhỏ', role: 'zoomOut' },
        { label: 'Kích thước mặc định', role: 'resetZoom' },
        { type: 'separator' },
        { label: 'Toàn màn hình', role: 'togglefullscreen' },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate));
  win.loadURL('app://local/index.html');
}

app.whenReady().then(() => {
  protocol.handle('app', (request) => {
    const filePath = resolveDistFile(request.url);
    return net.fetch(pathToFileURL(filePath).href);
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
