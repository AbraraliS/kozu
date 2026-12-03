// Shrink a photo before it is encrypted and stored (keeps sync fast and storage small).
export async function compressImage(file, max = 1600, quality = 0.85) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d").drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();
  return canvas.toDataURL("image/jpeg", quality);
}

export function pickFile(accept = "image/*", capture) {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    if (capture) input.capture = capture;
    input.onchange = () => resolve(input.files?.[0] || null);
    input.click();
  });
}

// Read a barcode or QR code from a photo (BarcodeDetector, with a WebAssembly fallback).
export async function scanBarcode(file) {
  let Detector = globalThis.BarcodeDetector;
  if (!Detector) {
    // Use the bundled WebAssembly reader (no CDN download).
    const mod = await import("barcode-detector/ponyfill");
    const wasmUrl = (await import("zxing-wasm/reader/zxing_reader.wasm?url")).default;
    mod.setZXingModuleOverrides({ locateFile: (path, prefix) => (path.endsWith(".wasm") ? wasmUrl : prefix + path) });
    Detector = mod.BarcodeDetector;
  }
  const detector = new Detector();
  const bitmap = await createImageBitmap(file);
  const found = await detector.detect(bitmap);
  bitmap.close?.();
  if (!found.length) return null;
  const { format, rawValue } = found[0];
  return { format, value: rawValue };
}
