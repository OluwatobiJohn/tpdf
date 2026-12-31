/** The currently displayed raster of each page, used to sample colours for "Edit text". */
const canvases = new Map<string, { canvas: HTMLCanvasElement; pxPerPt: number }>();

export function registerPageCanvas(pageId: string, canvas: HTMLCanvasElement, pxPerPt: number) {
  canvases.set(pageId, { canvas, pxPerPt });
}

export function unregisterPageCanvas(pageId: string, canvas?: HTMLCanvasElement) {
  const cur = canvases.get(pageId);
  if (cur && (!canvas || cur.canvas === canvas)) canvases.delete(pageId);
}

export function getPageCanvas(pageId: string) {
  return canvases.get(pageId) ?? null;
}
