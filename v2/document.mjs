// A PDF turned into pages the phone can show.
//
// The app reads a document with the same image path it already uses for receipt photos, which is
// what makes it work on his tablet without a PDF library inside the app. The renderer is MuPDF
// compiled to WebAssembly: it needs no native build, it shapes Arabic correctly (a PDF library
// that leaves Arabic as empty boxes is worse than no viewer), and it renders a page in about a
// tenth of a second.
import * as mupdf from 'mupdf';

// A page is rendered wide enough to read an invoice on a tablet, and never larger than the photo
// limit the storage already enforces.
export const PAGE_WIDTH = 1240;
export const PAGE_QUALITY = 80;
// An entry is an invoice, not a book. Anything longer is stored whole, and the first pages are
// what the app shows; the count tells the reader how much it is holding.
export const MAX_RENDERED_PAGES = 30;

// Returns { pageCount, pages: Buffer[] } or throws. A file that is not a PDF, or is broken, is
// refused by the caller as INVALID_DOCUMENT: nothing is stored before this succeeds.
export function renderDocument(bytes, { width = PAGE_WIDTH, quality = PAGE_QUALITY, maxPages = MAX_RENDERED_PAGES } = {}) {
  const doc = mupdf.Document.openDocument(bytes, 'application/pdf');
  try {
    const pageCount = doc.countPages();
    const pages = [];
    for (let i = 0; i < Math.min(pageCount, maxPages); i++) {
      const page = doc.loadPage(i);
      try {
        const [x0, y0, x1, y1] = page.getBounds();
        const pageWidth = Math.max(1, x1 - x0);
        const scale = width / pageWidth;
        const pixmap = page.toPixmap(mupdf.Matrix.scale(scale, scale), mupdf.ColorSpace.DeviceRGB, false, true);
        try {
          pages.push(Buffer.from(pixmap.asJPEG(quality)));
        } finally {
          pixmap.destroy?.();
        }
      } finally {
        page.destroy?.();
      }
    }
    return { pageCount, pages };
  } finally {
    doc.destroy?.();
  }
}
