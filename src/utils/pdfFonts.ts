import type { jsPDF } from 'jspdf';

export type PdfFontFamily = 'DejaVuSans' | 'JetBrainsMono';
export type PdfFontStyle = 'normal' | 'bold';

interface PdfFontAssets {
  sansNormal: string;
  sansBold: string;
  monoNormal: string;
  monoBold: string;
}

let cachedFontAssets: PdfFontAssets | null = null;
let loadingPromise: Promise<PdfFontAssets> | null = null;

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(''));
}

async function fetchFontBase64(publicPath: string): Promise<string> {
  if (typeof window === 'undefined') {
    const fs = await import(/* @vite-ignore */ 'node:fs');
    const path = await import(/* @vite-ignore */ 'node:path');
    const cleanRel = publicPath.replace(/^\/+/, '');
    const abs = path.join(process.cwd(), 'public', cleanRel);
    return fs.readFileSync(abs).toString('base64');
  }

  const res = await fetch(publicPath);
  if (!res.ok) {
    throw new Error(`Không thể tải font PDF: ${publicPath} (${res.status})`);
  }
  const buf = await res.arrayBuffer();
  return arrayBufferToBase64(buf);
}

export async function loadPdfFontAssets(): Promise<PdfFontAssets> {
  if (cachedFontAssets) return cachedFontAssets;
  if (!loadingPromise) {
    loadingPromise = Promise.all([
      fetchFontBase64('/fonts/DejaVuSans.ttf'),
      fetchFontBase64('/fonts/DejaVuSans-Bold.ttf'),
      fetchFontBase64('/fonts/JetBrainsMono-Regular.ttf'),
      fetchFontBase64('/fonts/JetBrainsMono-Bold.ttf'),
    ])
      .then(([sansNormal, sansBold, monoNormal, monoBold]) => {
        cachedFontAssets = { sansNormal, sansBold, monoNormal, monoBold };
        return cachedFontAssets;
      })
      .catch((err) => {
        loadingPromise = null;
        throw err;
      });
  }
  return loadingPromise;
}

export async function registerPdfFonts(doc: jsPDF): Promise<void> {
  const assets = await loadPdfFontAssets();

  doc.addFileToVFS('DejaVuSans.ttf', assets.sansNormal);
  doc.addFont('DejaVuSans.ttf', 'DejaVuSans', 'normal');

  doc.addFileToVFS('DejaVuSans-Bold.ttf', assets.sansBold);
  doc.addFont('DejaVuSans-Bold.ttf', 'DejaVuSans', 'bold');

  doc.addFileToVFS('JetBrainsMono-Regular.ttf', assets.monoNormal);
  doc.addFont('JetBrainsMono-Regular.ttf', 'JetBrainsMono', 'normal');

  doc.addFileToVFS('JetBrainsMono-Bold.ttf', assets.monoBold);
  doc.addFont('JetBrainsMono-Bold.ttf', 'JetBrainsMono', 'bold');

  doc.setFont('DejaVuSans', 'normal');
}

/**
 * JetBrains Mono hỗ trợ đầy đủ tiếng Việt nhưng thiếu 3 ký tự đặc biệt: ⇄, ✖, ★.
 * DejaVu Sans hỗ trợ 100% toàn bộ ký tự tiếng Việt và ký hiệu kỹ thuật.
 */
const JETBRAINS_MISSING_RE = /[⇄✖★]/;

export function resolvePdfFontFamily(
  text: string,
  preferMono: boolean
): PdfFontFamily {
  if (!preferMono) return 'DejaVuSans';
  return JETBRAINS_MISSING_RE.test(text) ? 'DejaVuSans' : 'JetBrainsMono';
}

export function setPdfFont(
  doc: jsPDF,
  text: string,
  opts: { mono?: boolean; bold?: boolean; sizePt: number }
): PdfFontFamily {
  const family = resolvePdfFontFamily(text, Boolean(opts.mono));
  const style: PdfFontStyle = opts.bold ? 'bold' : 'normal';
  doc.setFont(family, style);
  doc.setFontSize(opts.sizePt);
  return family;
}
