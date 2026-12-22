/**
 * 完全ブラウザ内 PDF テキスト抽出モジュール（サーバー送信ゼロ・外部CDNゼロ）
 * pdfjs-dist とローカルワーカーはファイル選択時のみ動的 import する。
 */

const MAX_PAGES = 24;

let workerInitialized = false;

export async function extractTextFromPdfFile(file: File): Promise<string> {
  const [pdfjsLib, workerUrlMod] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);

  if (!workerInitialized) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrlMod.default;
    workerInitialized = true;
  }

  const buffer = await file.arrayBuffer();
  let bytes: Uint8Array | null = new Uint8Array(buffer);

  const loadingTask = pdfjsLib.getDocument({
    data: bytes,
    cMapUrl: '/pdfjs/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: '/pdfjs/standard_fonts/',
    isEvalSupported: false,
    disableFontFace: true,
  });

  let pdfDoc: Awaited<typeof loadingTask.promise> | null = null;
  try {
    pdfDoc = await loadingTask.promise;
    const pageLimit = Math.min(pdfDoc.numPages, MAX_PAGES);
    const pageTexts: string[] = [];

    for (let pageNum = 1; pageNum <= pageLimit; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      try {
        const content = await page.getTextContent();
        const lines: string[] = [];
        let currentLine = '';
        let prevY: number | null = null;

        for (const item of content.items) {
          if (!('str' in item)) continue;
          const str = item.str;
          const y = Array.isArray(item.transform) ? Number(item.transform[5]) : null;
          const lineBreak = prevY !== null && y !== null && Math.abs(y - prevY) > 4;

          if (lineBreak && currentLine.trim().length > 0) {
            lines.push(currentLine.trim());
            currentLine = '';
          }
          currentLine += str;
          if (item.hasEOL) {
            if (currentLine.trim().length > 0) lines.push(currentLine.trim());
            currentLine = '';
            prevY = null;
          } else {
            currentLine += ' ';
            if (y !== null) prevY = y;
          }
        }
        if (currentLine.trim().length > 0) {
          lines.push(currentLine.trim());
        }
        pageTexts.push(lines.join('\n'));
      } finally {
        page.cleanup();
      }
    }

    return pageTexts.join('\n\n');
  } finally {
    bytes = null;
    if (pdfDoc) {
      await pdfDoc.destroy().catch(() => undefined);
    } else {
      await loadingTask.destroy().catch(() => undefined);
    }
  }
}
