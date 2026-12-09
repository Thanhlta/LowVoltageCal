import type { jsPDF } from 'jspdf';
import { setPdfFont } from './pdfFonts';

interface XmlNode {
  tag: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  textContent: string;
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) =>
      String.fromCodePoint(parseInt(hex, 16))
    );
}

function parseAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe = /([a-zA-Z_:][\w:.-]*)\s*=\s*"([^"]*)"|([a-zA-Z_:][\w:.-]*)\s*=\s*'([^']*)'/g;
  let match: RegExpExecArray | null;
  while ((match = attrRe.exec(raw)) !== null) {
    const key = match[1] || match[3];
    const val = match[2] ?? match[4] ?? '';
    attrs[key] = decodeXmlEntities(val);
  }
  return attrs;
}

function parseSvgXml(svgXml: string): XmlNode | null {
  const root: XmlNode = {
    tag: '__root__',
    attrs: {},
    children: [],
    textContent: '',
  };
  const stack: XmlNode[] = [root];
  const tokenRe = /<[^>]+>|[^<]+/g;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(svgXml)) !== null) {
    const tok = match[0];
    if (tok.startsWith('<?') || tok.startsWith('<!')) {
      continue;
    }

    const top = stack[stack.length - 1];

    if (tok.startsWith('</')) {
      if (stack.length > 1) {
        stack.pop();
      }
      continue;
    }

    if (tok.startsWith('<')) {
      const selfClosing = tok.endsWith('/>');
      const inner = tok.slice(1, selfClosing ? -2 : -1).trim();
      const spaceIdx = inner.search(/\s/);
      const tag = (spaceIdx === -1 ? inner : inner.slice(0, spaceIdx)).toLowerCase();
      const attrRaw = spaceIdx === -1 ? '' : inner.slice(spaceIdx + 1);
      const node: XmlNode = {
        tag,
        attrs: parseAttributes(attrRaw),
        children: [],
        textContent: '',
      };
      top.children.push(node);
      if (!selfClosing) {
        stack.push(node);
      }
    } else {
      const decoded = decodeXmlEntities(tok);
      if (decoded.trim().length > 0 || top.tag === 'text' || top.tag === 'tspan') {
        top.textContent += decoded;
        if (top.tag === 'text' && decoded.length > 0) {
          top.children.push({
            tag: '#text',
            attrs: {},
            children: [],
            textContent: decoded,
          });
        }
      }
    }
  }

  return root.children.find((c) => c.tag === 'svg') ?? root.children[0] ?? null;
}

function parseTranslate(transform?: string): { dx: number; dy: number } {
  if (!transform) return { dx: 0, dy: 0 };
  const m = /translate\(\s*([+-]?[\d.]+)(?:[\s,]+([+-]?[\d.]+))?\s*\)/.exec(
    transform
  );
  if (!m) return { dx: 0, dy: 0 };
  return {
    dx: Number(m[1]) || 0,
    dy: Number(m[2] ?? 0) || 0,
  };
}

function parsePoints(pointsStr?: string): Array<[number, number]> {
  if (!pointsStr) return [];
  const nums = pointsStr
    .trim()
    .split(/[\s,]+/)
    .map(Number)
    .filter((n) => Number.isFinite(n));
  const pts: Array<[number, number]> = [];
  for (let i = 0; i + 1 < nums.length; i += 2) {
    pts.push([nums[i], nums[i + 1]]);
  }
  return pts;
}

function isNoneColor(c?: string): boolean {
  return !c || c === 'none' || c === 'transparent';
}

function blendHexWithWhite(hex: string, opacity: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const rr = Math.round(r * opacity + 255 * (1 - opacity));
  const gg = Math.round(g * opacity + 255 * (1 - opacity));
  const bb = Math.round(b * opacity + 255 * (1 - opacity));
  const toHex = (n: number) =>
    Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');
  return `#${toHex(rr)}${toHex(gg)}${toHex(bb)}`;
}

interface TextSegment {
  text: string;
  mono: boolean;
  bold: boolean;
  fontSizePx: number;
  fill: string;
}

function collectTextSegments(
  node: XmlNode,
  inherited: {
    mono: boolean;
    bold: boolean;
    fontSizePx: number;
    fill: string;
  }
): TextSegment[] {
  const segments: TextSegment[] = [];
  for (const ch of node.children) {
    if (ch.tag === '#text') {
      const cleaned = ch.textContent.replace(/\s+/g, ' ');
      if (cleaned) {
        segments.push({
          text: cleaned,
          mono: inherited.mono,
          bold: inherited.bold,
          fontSizePx: inherited.fontSizePx,
          fill: inherited.fill,
        });
      }
    } else if (ch.tag === 'tspan') {
      const ff = ch.attrs['font-family'] ?? '';
      const fw = Number(ch.attrs['font-weight']);
      const mono = ch.attrs['font-family']
        ? ff.toLowerCase().includes('mono')
        : inherited.mono;
      const bold = ch.attrs['font-weight']
        ? ch.attrs['font-weight'] === 'bold' || (Number.isFinite(fw) && fw >= 600)
        : inherited.bold;
      const fontSizePx = ch.attrs['font-size']
        ? Number(ch.attrs['font-size']) || inherited.fontSizePx
        : inherited.fontSizePx;
      const fill = ch.attrs['fill'] || inherited.fill;
      const tText = ch.textContent.replace(/\s+/g, ' ');
      if (tText) {
        segments.push({ text: tText, mono, bold, fontSizePx, fill });
      }
    }
  }
  return segments;
}

/**
 * Kết xuất SVG vector từ sldPdfSheetRenderer trực tiếp thành vector PDF (jsPDF)
 * giữ độ sắc nét tuyệt đối khi phóng to trên mọi trình đọc PDF.
 */
export function renderSvgToPdfVector(
  doc: jsPDF,
  svgXml: string,
  svgNaturalW: number,
  svgNaturalH: number,
  targetXMm: number,
  targetYMm: number,
  targetWMm: number,
  targetHMm: number,
  clipBox?: { x: number; y: number; w: number; h: number }
): void {
  const svgRoot = parseSvgXml(svgXml);
  if (!svgRoot) return;

  const scale = targetWMm / Math.max(1, svgNaturalW);
  const pxToMm = (v: number) => v * scale;
  const pxToPt = (px: number) => px * scale * (72 / 25.4);

  if (clipBox) {
    doc.saveGraphicsState();
    doc.rect(clipBox.x, clipBox.y, clipBox.w, clipBox.h, null);
    doc.clip();
    doc.discardPath();
  }

  // Nền trắng khu vực SVG
  doc.setFillColor('#FFFFFF');
  doc.rect(targetXMm, targetYMm, targetWMm, targetHMm, 'F');

  const drawNode = (node: XmlNode, ox: number, oy: number) => {
    const tr = parseTranslate(node.attrs.transform);
    const curX = ox + tr.dx;
    const curY = oy + tr.dy;

    const mapX = (vx: number) => targetXMm + (curX + vx) * scale;
    const mapY = (vy: number) => targetYMm + (curY + vy) * scale;

    switch (node.tag) {
      case 'svg':
      case 'g': {
        for (const child of node.children) {
          drawNode(child, curX, curY);
        }
        return;
      }

      case 'line': {
        const stroke = node.attrs.stroke;
        if (isNoneColor(stroke)) return;
        const x1 = mapX(Number(node.attrs.x1) || 0);
        const y1 = mapY(Number(node.attrs.y1) || 0);
        const x2 = mapX(Number(node.attrs.x2) || 0);
        const y2 = mapY(Number(node.attrs.y2) || 0);
        const sw = pxToMm(Number(node.attrs['stroke-width']) || 1);

        doc.setDrawColor(stroke);
        doc.setLineWidth(Math.max(0.08, sw));
        doc.setLineCap(node.attrs['stroke-linecap'] === 'round' ? 'round' : 'butt');

        if (node.attrs['stroke-dasharray']) {
          const dash = node.attrs['stroke-dasharray']
            .split(/[\s,]+/)
            .map((d) => pxToMm(Number(d) || 0))
            .filter((d) => d > 0);
          doc.setLineDashPattern(dash, 0);
        } else {
          doc.setLineDashPattern([], 0);
        }

        doc.line(x1, y1, x2, y2);
        doc.setLineDashPattern([], 0);
        doc.setLineCap('butt');
        return;
      }

      case 'rect': {
        const x = mapX(Number(node.attrs.x) || 0);
        const y = mapY(Number(node.attrs.y) || 0);
        const w = pxToMm(Number(node.attrs.width) || 0);
        const h = pxToMm(Number(node.attrs.height) || 0);
        if (w <= 0 || h <= 0) return;

        const rx = pxToMm(Number(node.attrs.rx) || 0);
        const fill = node.attrs.fill;
        const fillOpacity = node.attrs['fill-opacity']
          ? Number(node.attrs['fill-opacity'])
          : 1;
        const stroke = node.attrs.stroke;
        const hasFill = !isNoneColor(fill);
        const hasStroke = !isNoneColor(stroke);
        if (!hasFill && !hasStroke) return;

        if (hasFill) {
          const effFill =
            fillOpacity < 1 ? blendHexWithWhite(fill, fillOpacity) : fill;
          doc.setFillColor(effFill);
        }
        if (hasStroke) {
          const sw = pxToMm(Number(node.attrs['stroke-width']) || 1);
          doc.setDrawColor(stroke);
          doc.setLineWidth(Math.max(0.08, sw));
          doc.setLineDashPattern([], 0);
        }

        const style = hasFill && hasStroke ? 'FD' : hasFill ? 'F' : 'D';
        if (rx > 0) {
          const rClamped = Math.min(rx, w / 2, h / 2);
          doc.roundedRect(x, y, w, h, rClamped, rClamped, style);
        } else {
          doc.rect(x, y, w, h, style);
        }
        return;
      }

      case 'circle': {
        const cx = mapX(Number(node.attrs.cx) || 0);
        const cy = mapY(Number(node.attrs.cy) || 0);
        const r = pxToMm(Number(node.attrs.r) || 0);
        if (r <= 0) return;

        const fill = node.attrs.fill;
        const stroke = node.attrs.stroke;
        const hasFill = !isNoneColor(fill);
        const hasStroke = !isNoneColor(stroke);
        if (!hasFill && !hasStroke) return;

        if (hasFill) doc.setFillColor(fill);
        if (hasStroke) {
          const sw = pxToMm(Number(node.attrs['stroke-width']) || 1);
          doc.setDrawColor(stroke);
          doc.setLineWidth(Math.max(0.08, sw));
          doc.setLineDashPattern([], 0);
        }
        const style = hasFill && hasStroke ? 'FD' : hasFill ? 'F' : 'D';
        doc.circle(cx, cy, r, style);
        return;
      }

      case 'polyline':
      case 'polygon': {
        const pts = parsePoints(node.attrs.points);
        if (pts.length < 2) return;
        const isClosed = node.tag === 'polygon';
        const fill = node.attrs.fill;
        const stroke = node.attrs.stroke;
        const hasFill = isClosed && !isNoneColor(fill);
        const hasStroke = !isNoneColor(stroke);
        if (!hasFill && !hasStroke) return;

        if (hasFill) doc.setFillColor(fill);
        if (hasStroke) {
          const sw = pxToMm(Number(node.attrs['stroke-width']) || 1);
          doc.setDrawColor(stroke);
          doc.setLineWidth(Math.max(0.08, sw));
          const dashAttr = node.attrs['stroke-dasharray'];
          const dash = dashAttr
            ? dashAttr
                .split(/[\s,]+/)
                .map((d) => pxToMm(Number(d) || 0))
                .filter((d) => d > 0)
            : [];
          doc.setLineDashPattern(dash, 0);
        }

        doc.moveTo(mapX(pts[0][0]), mapY(pts[0][1]));
        for (let i = 1; i < pts.length; i++) {
          doc.lineTo(mapX(pts[i][0]), mapY(pts[i][1]));
        }
        if (isClosed) {
          doc.close();
        }
        if (hasFill && hasStroke) {
          doc.fillStroke();
        } else if (hasFill) {
          doc.fill();
        } else {
          doc.stroke();
        }
        doc.setLineDashPattern([], 0);
        return;
      }

      case 'text': {
        const baseX = mapX(Number(node.attrs.x) || 0);
        const baseY = mapY(Number(node.attrs.y) || 0);
        const anchor = node.attrs['text-anchor'] || 'start';
        const ff = node.attrs['font-family'] || '';
        const fw = Number(node.attrs['font-weight']);
        const mono = ff.toLowerCase().includes('mono');
        const bold =
          node.attrs['font-weight'] === 'bold' ||
          (Number.isFinite(fw) && fw >= 600);
        const fontSizePx = Number(node.attrs['font-size']) || 10;
        const fill = node.attrs.fill || '#0F172A';

        const segments = collectTextSegments(node, {
          mono,
          bold,
          fontSizePx,
          fill,
        });
        if (segments.length === 0) return;

        // Trim leading/trailing space around full text
        segments[0].text = segments[0].text.replace(/^\s+/, '');
        segments[segments.length - 1].text = segments[
          segments.length - 1
        ].text.replace(/\s+$/, '');

        const nonEmpty = segments.filter((s) => s.text.length > 0);
        if (nonEmpty.length === 0) return;

        if (nonEmpty.length === 1) {
          const seg = nonEmpty[0];
          setPdfFont(doc, seg.text, {
            mono: seg.mono,
            bold: seg.bold,
            sizePt: pxToPt(seg.fontSizePx),
          });
          doc.setTextColor(seg.fill);
          // Chữ xoay: transform="rotate(θ cx cy)" (θ theo chiều kim đồng hồ của SVG) — điểm neo là (x, y)
          const rotM = /rotate\(\s*([+-]?[\d.]+)/.exec(node.attrs.transform ?? '');
          const svgAngle = rotM ? Number(rotM[1]) || 0 : 0;
          if (svgAngle) {
            const angle = -svgAngle; // jsPDF: độ, ngược chiều kim đồng hồ
            const w = doc.getTextWidth(seg.text);
            const shift = anchor === 'middle' ? w / 2 : anchor === 'end' ? w : 0;
            const rad = (angle * Math.PI) / 180;
            doc.text(seg.text, baseX - shift * Math.cos(rad), baseY + shift * Math.sin(rad), { angle });
            return;
          }
          const align =
            anchor === 'middle'
              ? 'center'
              : anchor === 'end'
                ? 'right'
                : 'left';
          doc.text(seg.text, baseX, baseY, { align });
          return;
        }

        // Nhiều đoạn <tspan>: đo tổng bề rộng để căn start / middle / end chính xác
        const widths = nonEmpty.map((seg) => {
          setPdfFont(doc, seg.text, {
            mono: seg.mono,
            bold: seg.bold,
            sizePt: pxToPt(seg.fontSizePx),
          });
          return doc.getTextWidth(seg.text);
        });
        const totalW = widths.reduce((sum, w) => sum + w, 0);
        let cursorMm =
          anchor === 'middle'
            ? baseX - totalW / 2
            : anchor === 'end'
              ? baseX - totalW
              : baseX;

        for (let i = 0; i < nonEmpty.length; i++) {
          const seg = nonEmpty[i];
          setPdfFont(doc, seg.text, {
            mono: seg.mono,
            bold: seg.bold,
            sizePt: pxToPt(seg.fontSizePx),
          });
          doc.setTextColor(seg.fill);
          doc.text(seg.text, cursorMm, baseY);
          cursorMm += widths[i];
        }
        return;
      }

      default:
        for (const child of node.children) {
          drawNode(child, curX, curY);
        }
    }
  };

  drawNode(svgRoot, 0, 0);

  if (clipBox) {
    doc.restoreGraphicsState();
  }
}
