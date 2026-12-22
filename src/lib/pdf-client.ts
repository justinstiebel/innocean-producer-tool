// Opens a job's PDF in the browser. Loaded only when someone looks at one.

import type { PDFDocumentProxy } from "pdfjs-dist";
import type { PdfWord } from "./scope-budget";

export async function openPdf(url: string): Promise<PDFDocumentProxy> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
  const res = await fetch(url);
  if (!res.ok) throw new Error("The file could not be opened.");
  return pdfjs.getDocument({ data: new Uint8Array(await res.arrayBuffer()) }).promise;
}

// Every word with its place on the page.
export async function pdfWords(doc: PDFDocumentProxy): Promise<PdfWord[][]> {
  const pages: PdfWord[][] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const { items } = await page.getTextContent();
    pages.push(items.flatMap((it) => ("str" in it && it.str.trim() ? [{ t: it.str, x: it.transform[4], y: it.transform[5], w: it.width }] : [])));
  }
  return pages;
}
