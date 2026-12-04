// Draws a stored barcode or QR code (bwip-js, pure JS, any format) for a shop scanner.
import bwipjs from "bwip-js/generic";
import { useMemo } from "react";
import { View } from "react-native";
import { SvgXml } from "react-native-svg";
import { T } from "./kit";

// expo-camera format names -> bwip-js encoder names
const ENCODER: Record<string, string> = {
  qr: "qrcode", pdf417: "pdf417", aztec: "azteccode", datamatrix: "datamatrix", code128: "code128", code39: "code39",
  code93: "code93", ean13: "ean13", ean8: "ean8", upc_a: "upca", upc_e: "upce", itf14: "itf14", codabar: "rationalizedCodabar",
};
export const isSquare = (f?: string) => ["qr", "aztec", "datamatrix"].includes(String(f));

export function Barcode({ value, format = "qr", width }: { value: string; format?: string; width: number }) {
  const xml = useMemo(() => {
    try {
      return bwipjs.toSVG({ bcid: ENCODER[format] || "code128", text: value, scale: 3, includetext: !isSquare(format), textxalign: "center", paddingwidth: 4, paddingheight: 4 } as any);
    } catch {
      return null;
    }
  }, [value, format]);
  if (!xml) return <T v="title3" center selectable>{value}</T>;
  const h = isSquare(format) ? width : format === "pdf417" ? width * 0.4 : width * 0.45;
  return (
    <View style={{ width, height: h, backgroundColor: "#fff" }}>
      <SvgXml xml={xml} width={width} height={h} />
    </View>
  );
}
