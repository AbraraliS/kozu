// Live barcode / QR camera. "pick" hands the code back to the card form; "view" reads any code
// (an Aadhaar QR opens a new Aadhaar card already filled in).
import { CameraView, useCameraPermissions } from "expo-camera";
import { router, useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";
import { linkBrowser, parsePairCode } from "../lib/sync";
import { verifyUser } from "../lib/biometric";
import { friendlyError } from "../lib/errors";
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
  // "pair": a Kozu web code. Ask before linking (fingerprint/face/PIN), show which server it is for.
  const [pair, setPair] = useState<{ qr: string; host: string } | null>(null);
  const [busy, setBusy] = useState(false);
  if (!perm) return <View style={{ flex: 1, backgroundColor: "#000" }} />;
  if (!perm.granted)
    return (
      <View style={{ flex: 1, backgroundColor: "#000", alignItems: "center", justifyContent: "center", padding: 32, gap: 16 }}>
        <T v="headline" style={{ color: "#fff" }} center>Kozu needs the camera to read codes.</T>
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
          if (mode === "pair") {
            const p = parsePairCode(r.data);
            if (!p) { toast("That is not a Kozu web code", { error: true }); setTimeout(() => { done.current = false; }, 1500); return; }
            return setPair({ qr: r.data, host: p.origin.replace(/^https:\/\//, "") });
          }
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
      {pair ? (
        <View style={{ position: "absolute", left: 16, right: 16, bottom: insets.bottom + 24, backgroundColor: "#1C1C1E", borderRadius: 24, padding: 20, gap: 12 }}>
          <T v="headline" style={{ color: "#fff" }}>Link this browser?</T>
          <T v="footnote" style={{ color: "rgba(255,255,255,0.7)" }}>It will open your diary, khata and notes from {pair.host}. Cards and passwords stay on this phone. Only link a computer you are using now.</T>
          <Button testID="pair-yes" title="Link browser" loading={busy} onPress={async () => {
            if (!(await verifyUser("Link a browser"))) return;
            setBusy(true);
            try { await linkBrowser(pair.qr); haptic.success(); toast("Browser linked"); router.back(); }
            catch (e) { setBusy(false); toast(friendlyError(e, "Could not link. Show a new code on the computer."), { error: true }); }
          }} />
          <Button title="Cancel" kind="plain" onPress={() => router.back()} />
        </View>
      ) : (
        <T v="callout" center style={{ position: "absolute", bottom: insets.bottom + 48, left: 0, right: 0, color: "#fff" }}>{mode === "pair" ? "Scan the code on kozu web" : "Point at a barcode or QR code"}</T>
      )}
    </View>
  );
}
