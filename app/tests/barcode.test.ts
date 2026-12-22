import bwipjs from "bwip-js/generic";
import { expect, it } from "vitest";
import { barcodeSvg, isSquare } from "../src/lib/barcode";

// The trimmed copy must draw exactly what the full library draws, or a shop scanner could refuse the card.
it.each([
  ["qr", "qrcode", "KOZU-TEST-12345"], ["pdf417", "pdf417", "KOZU TEST"], ["aztec", "azteccode", "KOZU TEST"], ["datamatrix", "datamatrix", "KOZU TEST"],
  ["code128", "code128", "ABC123456"], ["code39", "code39", "ABC123"], ["code93", "code93", "ABC123"], ["ean13", "ean13", "5901234123457"], ["ean8", "ean8", "96385074"],
  ["upc_a", "upca", "036000291452"], ["upc_e", "upce", "01234565"], ["itf14", "itf14", "00012345600012"], ["codabar", "rationalizedCodabar", "A12345B"], ["unknown", "code128", "X1"],
])("%s is drawn like bwip-js draws it", (format, bcid, text) => {
  const full = bwipjs.toSVG({ bcid, text, scale: 3, includetext: !isSquare(format), textxalign: "center", paddingwidth: 4, paddingheight: 4 } as any);
  expect(barcodeSvg(text, format)).toBe(full);
});
it("says no to a value that does not fit", () => { expect(() => barcodeSvg("not digits", "ean13")).toThrow(); });
