const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const STAGE = path.join(ROOT, 'build-app');

fs.rmSync(STAGE, { recursive: true, force: true });
fs.mkdirSync(STAGE, { recursive: true });

// Copy compiled Vite output (excluding chat attachment screenshots)
const distSrc = path.join(ROOT, 'dist');
const distDst = path.join(STAGE, 'dist');
fs.cpSync(distSrc, distDst, {
  recursive: true,
  filter: (src) => !src.includes(`${path.sep}aistudio`),
});

// Copy Electron runtime files
const elecSrc = path.join(ROOT, 'electron');
const elecDst = path.join(STAGE, 'electron');
fs.mkdirSync(elecDst, { recursive: true });
for (const file of ['main.cjs', 'icon.png', 'icon.ico']) {
  const from = path.join(elecSrc, file);
  if (fs.existsSync(from)) {
    fs.copyFileSync(from, path.join(elecDst, file));
  }
}

// Write minimal package.json with zero external runtime dependencies
const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const stagePkg = {
  name: rootPkg.name || 'lowvoltagecal',
  productName: 'LowVoltageCal',
  version: rootPkg.version || '1.0.0',
  description: rootPkg.description || 'LowVoltageCal - Tan Phat Long Engineering Corp.',
  author: 'Tan Phat Long Engineering Corp.',
  main: 'electron/main.cjs',
};
fs.writeFileSync(path.join(STAGE, 'package.json'), JSON.stringify(stagePkg, null, 2));
console.log('Prepared clean Electron staging directory at build-app/');
