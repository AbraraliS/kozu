// Barcode and QR drawing as SVG text, for the formats a wallet card can have.
import * as B from "../vendor/barcode";

// expo-camera format names -> bwip-js encoders
const ENCODER: Record<string, B.Encoder> = {
  qr: B.qrcode, pdf417: B.pdf417, aztec: B.azteccode, datamatrix: B.datamatrix, code128: B.code128, code39: B.code39, code93: B.code93,
  ean13: B.ean13, ean8: B.ean8, upc_a: B.upca, upc_e: B.upce, itf14: B.itf14, codabar: B.rationalizedCodabar,
};
export const isSquare = (f?: string) => ["qr", "aztec", "datamatrix"].includes(String(f));

/** Throws when the value does not fit the format. */
export function barcodeSvg(value: string, format: string): string {
  const draw = ENCODER[format] || B.code128;
  return draw({ text: value, scale: 3, includetext: !isSquare(format), textxalign: "center", paddingwidth: 4, paddingheight: 4 }, B.drawingSVG());
}
