import { useEditorStore, type ZoomMode } from "@/lib/store";

/**
 * Lets toolbar code talk to the mounted viewer (scroll container) without
 * prop drilling: zoom around a stable anchor and find the visible part of a page.
 */
export interface ViewerController {
  /** Remembers which document point is under (clientX, clientY) - default: viewport centre. */
  captureAnchor: (clientX?: number, clientY?: number) => void;
  /** Centre of the visible part of a page, in page points. */
  visibleCenter: (index: number) => { x: number; y: number } | null;
}

let controller: ViewerController | null = null;

export function registerViewer(c: ViewerController) {
  controller = c;
  return () => {
    if (controller === c) controller = null;
  };
}

export function zoomTo(scale: number, mode: ZoomMode = "custom") {
  controller?.captureAnchor();
  useEditorStore.getState().setScale(scale, mode);
}

export function zoomBy(factor: number) {
  zoomTo(useEditorStore.getState().scale * factor);
}

export function setFitMode(mode: Exclude<ZoomMode, "custom">) {
  controller?.captureAnchor();
  useEditorStore.getState().setZoomMode(mode);
}

export function visibleCenter(index: number) {
  return controller?.visibleCenter(index) ?? null;
}
