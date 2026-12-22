// Draws a stored barcode or QR code (bwip-js, pure JS) for a shop scanner.
import { barcodeSvg, isSquare } from "../lib/barcode";
import { useMemo } from "react";
import { View } from "react-native";
import { SvgXml } from "react-native-svg";
import { T } from "./kit";

export { isSquare };

export function Barcode({ value, format = "qr", width }: { value: string; format?: string; width: number }) {
  const xml = useMemo(() => {
    try {
      return barcodeSvg(value, format);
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
