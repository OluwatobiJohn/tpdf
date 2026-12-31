import { PDFDocument } from "pdf-lib";

/** A4 long side in points; images are scaled so their long side is at most this. */
const MAX_LONG_SIDE = 842;

/**
 * Wraps an image in a single-page PDF sized to the image's aspect ratio.
 * The image is re-encoded through a canvas so EXIF orientation (phone photos)
 * is applied and any browser-decodable format (webp, gif, bmp...) works.
 */
export async function imageFileToPdf(file: File): Promise<ArrayBuffer> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error(`Couldn't read the image "${file.name}".`);
  });
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d")!;
  const keepAlpha = /png|gif|webp/i.test(file.type);
  if (!keepAlpha) {
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();

  const type = keepAlpha ? "image/png" : "image/jpeg";
  const blob: Blob = await new Promise((res, rej) =>
    canvas.toBlob((b) => (b ? res(b) : rej(new Error("Image encoding failed"))), type, 0.92)
  );
  const bytes = new Uint8Array(await blob.arrayBuffer());

  const pdf = await PDFDocument.create();
  const img = keepAlpha ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
  const pxToPt = 0.75;
  const fit = Math.min(1, MAX_LONG_SIDE / (Math.max(img.width, img.height) * pxToPt));
  const w = img.width * pxToPt * fit;
  const h = img.height * pxToPt * fit;
  const page = pdf.addPage([w, h]);
  page.drawImage(img, { x: 0, y: 0, width: w, height: h });
  pdf.setTitle(file.name.replace(/\.[^.]+$/, ""));
  canvas.width = canvas.height = 0;
  const out = await pdf.save();
  return out.slice().buffer as ArrayBuffer;
}
