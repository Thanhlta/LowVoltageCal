/** Đổi ảnh (webp…) sang PNG bằng Edge headless. Chạy: node scripts/guide/webp-to-png.mjs vào.webp ra.png */
import fs from 'fs';
import { pathToFileURL } from 'url';
import { launch, sleep } from './cdp.mjs';
const [src, dst] = process.argv.slice(2);
const b = await launch({ width: 400, height: 300, scale: 1 });
await b.goto(pathToFileURL(src).href);
await sleep(800);
const data = await b.evaluate(`(() => { const i = document.querySelector('img'); const c = document.createElement('canvas');
  c.width = i.naturalWidth; c.height = i.naturalHeight; c.getContext('2d').drawImage(i, 0, 0); return c.toDataURL('image/png').split(',')[1]; })()`);
fs.writeFileSync(dst, Buffer.from(data, 'base64'));
console.log('Đã ghi', dst);
b.close();
process.exit(0);
