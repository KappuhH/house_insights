// Verwerking van bestanden in de browser: PDF renderen, afbeeldingen verkleinen, bijsnijden, EXIF-datum.

let pdfjsPromise;
function pdfjs() {
  pdfjsPromise ||= import("../vendor/pdf.min.mjs").then((lib) => {
    lib.GlobalWorkerOptions.workerSrc = new URL("../vendor/pdf.worker.min.mjs", import.meta.url).href;
    return lib;
  });
  return pdfjsPromise;
}

export function isPdf(file) {
  return file.type === "application/pdf" || /\.pdf$/i.test(file.name || "");
}

export async function openPdf(file) {
  const lib = await pdfjs();
  return lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
}

/** Render een PDF-pagina zodat de langste zijde `longSide` pixels is. */
export async function renderPdfPage(pdf, pageNo, longSide) {
  const page = await pdf.getPage(pageNo);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: longSide / Math.max(base.width, base.height) });
  const canvas = makeCanvas(viewport.width, viewport.height);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;
  return canvas;
}

/** Laad een afbeelding in een canvas, verkleind tot max. `maxSide` pixels (EXIF-rotatie wordt toegepast). */
export async function imageToCanvas(file, maxSide) {
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const canvas = makeCanvas(bmp.width * s, bmp.height * s);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close?.();
  return canvas;
}

export function scaleCanvas(src, maxSide) {
  const s = Math.min(1, maxSide / Math.max(src.width, src.height));
  if (s === 1) return src;
  const canvas = makeCanvas(src.width * s, src.height * s);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** Snij bij; rect in fracties (0..1) van breedte/hoogte. */
export function cropCanvas(src, rect) {
  if (!rect) return src;
  const x = Math.round(rect.x * src.width), y = Math.round(rect.y * src.height);
  const w = Math.max(1, Math.round(rect.w * src.width)), hgt = Math.max(1, Math.round(rect.h * src.height));
  const canvas = makeCanvas(w, hgt);
  canvas.getContext("2d").drawImage(src, x, y, w, hgt, 0, 0, w, hgt);
  return canvas;
}

export function toBlob(canvas, type = "image/png", quality) {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Afbeelding kon niet worden gemaakt."))), type, quality));
}

function makeCanvas(w, h) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

/** Lees de opnamedatum (DateTimeOriginal) uit een JPEG. Geeft "YYYY-MM-DD" of null. */
export async function readExifDate(file) {
  try {
    if (!/jpe?g$/i.test(file.type) && !/\.jpe?g$/i.test(file.name || "")) return null;
    const v = new DataView(await file.slice(0, 256 * 1024).arrayBuffer());
    if (v.getUint16(0) !== 0xffd8) return null;
    let off = 2;
    while (off + 4 < v.byteLength) {
      const marker = v.getUint16(off);
      const size = v.getUint16(off + 2);
      if (marker === 0xffe1 && v.getUint32(off + 4) === 0x45786966) return parseTiffDate(v, off + 10);
      if ((marker & 0xff00) !== 0xff00) return null;
      off += 2 + size;
    }
  } catch { /* geen bruikbare EXIF */ }
  return null;
}

function parseTiffDate(v, tiff) {
  const le = v.getUint16(tiff) === 0x4949;
  const u16 = (o) => v.getUint16(o, le);
  const u32 = (o) => v.getUint32(o, le);
  const readIfd = (ifd) => {
    const tags = {};
    const n = u16(ifd);
    for (let i = 0; i < n; i++) {
      const e = ifd + 2 + i * 12;
      tags[u16(e)] = { type: u16(e + 2), count: u32(e + 4), valueOff: e + 8 };
    }
    return tags;
  };
  const ascii = (t) => {
    if (!t || t.type !== 2) return null;
    const start = t.count > 4 ? tiff + u32(t.valueOff) : t.valueOff;
    let s = "";
    for (let i = 0; i < t.count - 1 && start + i < v.byteLength; i++) s += String.fromCharCode(v.getUint8(start + i));
    return s;
  };
  const ifd0 = readIfd(tiff + u32(tiff + 4));
  let date = null;
  if (ifd0[0x8769]) date = ascii(readIfd(tiff + u32(ifd0[0x8769].valueOff))[0x9003]);
  date ||= ascii(ifd0[0x0132]);
  const m = date && date.match(/^(\d{4}):(\d{2}):(\d{2})/);
  return m && m[1] !== "0000" ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/** Maak een plattegrond- of detailafbeelding van een bestand (PDF of afbeelding). */
export async function fileToCanvas(file, { page = 1, longSide = 3000 } = {}) {
  if (isPdf(file)) {
    const pdf = await openPdf(file);
    return renderPdfPage(pdf, Math.min(page, pdf.numPages), longSide);
  }
  return imageToCanvas(file, longSide);
}
