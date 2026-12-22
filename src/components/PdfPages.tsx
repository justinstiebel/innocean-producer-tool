"use client";

import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { Download } from "lucide-react";
import { openPdf } from "@/lib/pdf-client";

// The vendor's own PDF, page under page, drawn here so it also opens fully on
// a phone. A page is only drawn once it is near the screen.
export function PdfPages({ href, name }: { href: string; name: string }) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    let gone = false;
    let open: PDFDocumentProxy | null = null;
    openPdf(href).then(
      (d) => {
        open = d;
        if (gone) void d.loadingTask.destroy();
        else setDoc(d);
      },
      () => !gone && setFailed(true),
    );
    return () => {
      gone = true;
      void open?.loadingTask.destroy();
    };
  }, [href]);

  return (
    <div className="pdf">
      <div className="pdf-bar">
        <span className="pdf-name">{name}{doc && <span className="faint"> · {doc.numPages} {doc.numPages === 1 ? "page" : "pages"}</span>}</span>
        <span className="wi-options">
          <button type="button" className="wi-pick" aria-label="Smaller" disabled={zoom <= 1} onClick={() => setZoom((z) => Math.max(1, z - 0.5))}>−</button>
          <button type="button" className="wi-pick" aria-label="Larger" disabled={zoom >= 3} onClick={() => setZoom((z) => Math.min(3, z + 0.5))}>+</button>
          <a className="button" href={href}><Download size={14} aria-hidden="true" /> Download</a>
        </span>
      </div>
      {failed ? (
        <p className="notice">This file can’t be shown here. Download it to open it.</p>
      ) : !doc ? (
        <p className="muted" role="status">Opening the PDF…</p>
      ) : (
        <div className="pdf-pages">
          {Array.from({ length: doc.numPages }, (_, i) => <PdfPage key={i} doc={doc} no={i + 1} zoom={zoom} />)}
        </div>
      )}
    </div>
  );
}

function PdfPage({ doc, no, zoom }: { doc: PDFDocumentProxy; no: number; zoom: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(no <= 2);
  const [ratio, setRatio] = useState(1.414);

  useEffect(() => {
    const el = box.current;
    if (!el || near) return;
    const seen = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setNear(true), { rootMargin: "800px" });
    seen.observe(el);
    return () => seen.disconnect();
  }, [near]);

  useEffect(() => {
    if (!near) return;
    let gone = false;
    let task: { cancel: () => void } | null = null;
    (async () => {
      const page = await doc.getPage(no);
      const el = box.current;
      if (gone || !el) return;
      const base = page.getViewport({ scale: 1 });
      setRatio(base.height / base.width);
      // Sharp on dense screens, but never a canvas a phone can't hold.
      const wanted = (el.clientWidth / base.width) * Math.min(window.devicePixelRatio || 1, 2);
      const viewport = page.getViewport({ scale: Math.min(wanted, 2400 / base.width) });
      const canvas = document.createElement("canvas");
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      const render = page.render({ canvas, viewport });
      task = render;
      await render.promise;
      if (!gone) el.replaceChildren(canvas);
    })().catch(() => {});
    return () => {
      gone = true;
      task?.cancel();
    };
  }, [doc, no, near, zoom]);

  return <div ref={box} className="pdf-page" role="img" aria-label={`Page ${no}`} style={{ aspectRatio: `1 / ${ratio}`, width: `${zoom * 100}%` }} />;
}
