/** Triggers a browser download of `bytes`. */
export function saveBytes(bytes: Uint8Array, fileName: string, mime = "application/pdf") {
  // Copy into a plain ArrayBuffer-backed view; newer TS DOM libs are strict
  // about Uint8Array<ArrayBufferLike> vs BlobPart.
  const blob = new Blob([bytes.slice().buffer as ArrayBuffer], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoking immediately can cancel the download in some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/**
 * Opens the bytes in a tab (for printing). Pass a window opened synchronously
 * in the click handler: popup blockers reject window.open after an await.
 */
export function openBytesInNewTab(bytes: Uint8Array, target?: Window | null, mime = "application/pdf") {
  const blob = new Blob([bytes.slice().buffer as ArrayBuffer], { type: mime });
  const url = URL.createObjectURL(blob);
  if (target && !target.closed) target.location.href = url;
  else if (!window.open(url, "_blank")) return false;
  setTimeout(() => URL.revokeObjectURL(url), 300_000);
  return true;
}

export function editedFileName(name: string, outputName?: string) {
  const chosen = outputName?.trim().replace(/[\\/:*?"<>|]+/g, "-");
  if (chosen) return /\.pdf$/i.test(chosen) ? chosen : `${chosen}.pdf`;
  const base = name.replace(/\.[^.]+$/, "") || "document";
  return /-edited$/.test(base) ? `${base}.pdf` : `${base}-edited.pdf`;
}
