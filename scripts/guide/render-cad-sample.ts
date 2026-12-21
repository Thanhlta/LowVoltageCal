/**
 * Dựng ảnh SVG tờ bản vẽ CAD mẫu (MSB của dự án mẫu đầu tiên) cho tài liệu hướng dẫn.
 * Chạy: npx tsx scripts/guide/render-cad-sample.ts
 */
import * as fs from 'fs';
import * as path from 'path';
import { calculateSystem } from '../../src/engine/calculator';
import * as presets from '../../src/data/presets';
import { planTemplateSldSheets, templateSheetToSvg } from '../../src/utils/cadSldTemplateExport';

const list: any[] = (presets as any).PRESET_PROJECTS ?? Object.values(presets).find(Array.isArray);
const p = list[0];
const project = typeof p?.build === 'function' ? p.build() : p.project ?? p;
const calc = calculateSystem(project);
const sheets = planTemplateSldSheets(project, calc);
const out = path.join(process.cwd(), 'docs', 'huong-dan-su-dung', 'img', 'cad');
fs.mkdirSync(out, { recursive: true });
sheets.slice(0, 2).forEach((sh, i) => {
  const svg = templateSheetToSvg(sh);
  fs.writeFileSync(path.join(out, `sheet-${i + 1}.svg`), svg.svgXml);
  console.log('sheet', i + 1, sh.title, Math.round(svg.width), 'x', Math.round(svg.height));
});
