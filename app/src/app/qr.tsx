// Live barcode / QR camera. "pick" hands the code back to the card form; "view" reads any code
// (an Aadhaar QR opens a new Aadhaar card already filled in).
import { CameraView, useCameraPermissions } from "expo-camera";
import { router, useLocalSearchParams } from "expo-router";
import { useRef } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { create } from "zustand";
import { readAadhaarQr } from "../lib/scan";
import { useCardDraft } from "./card-new";
import { Button, IconButton, T, haptic } from "../ui/kit";
import { toast } from "../ui/toast";

export const useQrResult = create<{ r: { value: string; format: string } | null; set(r: any): void }>((set) => ({ r: null, set: (r) => set({ r }) }));

export default function Qr() {
  const insets = useSafeAreaInsets();
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const [perm, ask] = useCameraPermissions();
  const done = useRef(false);
  if (!perm) return <View style={{ flex: 1, backgroundColor: "#000" }} />;
  if (!perm.granted)
    return (
      <View style={{ flex: 1, backgroundColor: "#000", alignItems: "center", justifyContent: "center", padding: 32, gap: 16 }}>
        <T v="headline" style={{ color: "#fff" }} center>Kosh needs the camera to read codes.</T>
        <Button title="Allow camera" onPress={ask} />
        <Button title="Cancel" kind="plain" onPress={() => router.back()} />
      </View>
    );
  return (
    <View style={{ flex: 1, backgroundColor: "#000" }}>
      <CameraView
        style={{ flex: 1 }}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ["qr", "pdf417", "code128", "code39", "code93", "ean13", "ean8", "upc_a", "upc_e", "itf14", "codabar", "aztec", "datamatrix"] }}
        onBarcodeScanned={(r) => {
          if (done.current) return;
          done.current = true;
          haptic.success();
          const res = { value: r.data, format: String(r.type) };
          if (mode === "pick") {
            useQrResult.getState().set(res);
            return router.back();
          }
          const a = readAadhaarQr(r.data);
          if (a) {
            useCardDraft.getState().set({ cardType: "aadhaar", fields: a.fields, photos: [], found: a.found });
            return router.replace("/card-edit");
          }
          useCardDraft.getState().set({ cardType: "other", fields: { number: r.data.slice(0, 120) }, photos: [], found: ["number"], barcode: res });
          toast("Code read");
          router.replace("/card-edit");
        }}
      />
      <View style={{ position: "absolute", top: insets.top + 12, left: 16 }}>
        <IconButton icon="close" label="Close" onPress={() => router.back()} bg="rgba(0,0,0,0.5)" tint="#fff" />
      </View>
      <View pointerEvents="none" style={{ position: "absolute", top: "30%", alignSelf: "center", width: 260, height: 260, borderRadius: 28, borderWidth: 3, borderColor: "rgba(255,255,255,0.85)" }} />
      <T v="callout" center style={{ position: "absolute", bottom: insets.bottom + 48, left: 0, right: 0, color: "#fff" }}>Point at a barcode or QR code</T>
    </View>
  );
}
