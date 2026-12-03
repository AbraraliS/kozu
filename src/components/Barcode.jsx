import { useEffect, useRef } from "react";
import { renderSVG } from "uqr";

const LINEAR = { code_128: "CODE128", ean_13: "EAN13", ean_8: "EAN8", upc_a: "UPC", code_39: "CODE39", itf: "ITF", codabar: "codabar" };
export const BARCODE_FORMATS = [
  ["qr_code", "QR code"],
  ["code_128", "Code 128"],
  ["ean_13", "EAN-13"],
  ["code_39", "Code 39"],
  ["upc_a", "UPC-A"],
  ["pdf417", "PDF417 (shown as text)"],
];

// Draws the code black on white, the way scanners like it.
export default function Barcode({ format, value, className = "" }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!ref.current || !value) return;
    if (LINEAR[format]) {
      import("jsbarcode").then(({ default: JsBarcode }) => {
        try {
          JsBarcode(ref.current, value, { format: LINEAR[format], displayValue: true, margin: 8, height: 90, fontSize: 16, background: "#fff", lineColor: "#000" });
        } catch {
          ref.current.innerHTML = "";
        }
      });
    }
  }, [format, value]);
  if (!value) return null;
  if (format === "qr_code" || format === "aztec" || format === "data_matrix") {
    const svg = renderSVG(value, { border: 2, ecc: "M" });
    return <div className={`bg-white rounded-xl p-3 mx-auto w-60 [&>svg]:w-full [&>svg]:h-auto ${className}`} dangerouslySetInnerHTML={{ __html: svg }} />;
  }
  if (LINEAR[format]) return <div className={`bg-white rounded-xl p-2 ${className}`}><svg ref={ref} className="w-full h-auto" /></div>;
  return <div className={`bg-white text-black rounded-xl p-4 font-mono text-center text-lg break-all ${className}`}>{value}</div>;
}
