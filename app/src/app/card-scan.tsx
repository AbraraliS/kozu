// Card camera: hold a bank card, ID or pass inside the card-shaped frame and tap the shutter. The photo is
// cropped to the frame (with a small margin, so nothing is cut), then read on the phone. Front first, then an
// optional back. A document scanner hunts for paper edges and often crops cards wrong; a fixed frame does not.
import { friendlyError } from "../lib/errors";
import { CameraView, useCameraPermissions } from "expo-camera";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import { router } from "expo-router";
import { useRef, useState } from "react";
import { View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { readText } from "../lib/capture";
import { cropForFrame } from "../lib/cardframe";
import { readIdText, readPaymentCard } from "../lib/scan";
import { away } from "../lib/vault";
import { Button, IconButton, Press, T, haptic } from "../ui/kit";
import { Logo } from "../ui/Logo";
import { toast } from "../ui/toast";
import { cardFromUris, useCardDraft } from "./card-new";

const CARD_RATIO = 1.586; // ID-1: bank cards, Aadhaar, PAN, licences

export default function CardScan() {
  const insets = useSafeAreaInsets();
  const { width: W, height: H } = useWindowDimensions();
  const [perm, ask] = useCameraPermissions();
  const cam = useRef<CameraView>(null);
  const [torch, setTorch] = useState(false);
  const [busy, setBusy] = useState("");
  // Each side: the framed crop and the whole photo (read too when the crop alone is not enough).
  const [sides, setSides] = useState<{ crop: string; full: string }[]>([]);

  const fw = Math.min(W * 0.88, 420);
  const fh = fw / CARD_RATIO;
  const frame = { x: (W - fw) / 2, y: H * 0.4 - fh / 2, w: fw, h: fh };

  if (!perm) return <View style={{ flex: 1, backgroundColor: "#000" }} />;
  if (!perm.granted)
    return (
      <View style={{ flex: 1, backgroundColor: "#000", alignItems: "center", justifyContent: "center", padding: 32, gap: 16 }}>
        <T v="headline" style={{ color: "#fff" }} center>Kozu needs the camera to read cards.</T>
        <Button title="Allow camera" onPress={() => away(ask)} />
        <Button title="Cancel" kind="plain" onPress={() => router.back()} />
      </View>
    );

  const shoot = async () => {
    if (busy || !cam.current) return;
    haptic.medium();
    setBusy("Holding still…");
    try {
      const p = await cam.current.takePictureAsync({ quality: 1, skipProcessing: false });
      if (!p) throw new Error("No photo");
      const r = cropForFrame({ w: p.width, h: p.height }, { w: W, h: H }, frame, 0.06);
      const crop = await manipulateAsync(p.uri, [{ crop: { originX: r.x, originY: r.y, width: r.w, height: r.h } }], { compress: 0.95, format: SaveFormat.JPEG });
      const next = [...sides, { crop: crop.uri, full: p.uri }];
      setSides(next);
      setBusy("");
      haptic.success();
      if (next.length >= 2) finish(next);
    } catch (e: any) {
      setBusy("");
      toast(friendlyError(e, "Could not take the photo"), { error: true });
    }
  };

  const finish = async (list = sides) => {
    if (!list.length) return;
    setBusy("Reading the card");
    try {
      const texts: string[] = [];
      let unread = false;
      for (const s of list) {
        // Google's text reader comes to a new phone a little later. Until then the photo still opens the form.
        const t = await readText(s.crop).catch(() => { unread = true; return ""; });
        // The crop is the card itself; add the whole photo's text only when the crop alone found nothing.
        const enough = !!readPaymentCard(t).fields.number || !!readIdText(t).cardType;
        texts.push(enough ? t : `${t}\n${await readText(s.full).catch(() => "")}`);
      }
      const d = await cardFromUris(list.map((s) => s.crop), { texts });
      haptic.success();
      useCardDraft.getState().set(d);
      router.replace("/card-edit");
      if (unread) toast("The photo is saved with it, but Kozu could not read it. Type the rest.");
    } catch (e: any) {
      setBusy("");
      toast(friendlyError(e, "Could not read the card"), { error: true });
    }
  };

  const dim = "rgba(0,0,0,0.55)";
  return (
    <View style={{ flex: 1, backgroundColor: "#000" }}>
      <CameraView ref={cam} style={{ flex: 1 }} facing="back" enableTorch={torch} autofocus="on" />
      {/* Darken everything outside the card frame. */}
      <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, top: 0, height: frame.y, backgroundColor: dim }} />
      <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, top: frame.y + frame.h, bottom: 0, backgroundColor: dim }} />
      <View pointerEvents="none" style={{ position: "absolute", left: 0, width: frame.x, top: frame.y, height: frame.h, backgroundColor: dim }} />
      <View pointerEvents="none" style={{ position: "absolute", right: 0, width: frame.x, top: frame.y, height: frame.h, backgroundColor: dim }} />
      <View pointerEvents="none" style={{ position: "absolute", left: frame.x, top: frame.y, width: frame.w, height: frame.h, borderRadius: 16, borderWidth: 2.5, borderColor: "rgba(255,255,255,0.9)" }} />

      <View style={{ position: "absolute", top: insets.top + 12, left: 16, right: 16, flexDirection: "row", justifyContent: "space-between" }}>
        <IconButton icon="close" label="Close" onPress={() => router.back()} bg="rgba(0,0,0,0.5)" tint="#fff" />
        <IconButton testID="scan-torch" icon="bolt" label={torch ? "Light off" : "Light on"} onPress={() => { haptic.tap(); setTorch(!torch); }} bg={torch ? "#fff" : "rgba(0,0,0,0.5)"} tint={torch ? "#000" : "#fff"} />
      </View>

      <View pointerEvents="none" style={{ position: "absolute", top: frame.y - 64, left: 24, right: 24 }}>
        <T v="headline" center style={{ color: "#fff" }}>{sides.length ? "Now the back (optional)" : "Front of the card"}</T>
        <T v="footnote" center style={{ color: "rgba(255,255,255,0.75)", marginTop: 4 }}>Fill the frame, flat and in good light</T>
      </View>

      <View style={{ position: "absolute", left: 0, right: 0, bottom: insets.bottom + 28, alignItems: "center", gap: 18 }}>
        {busy ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, height: 76 }}>
            <Logo size={30} loading shadow={false} />
            <T v="callout" style={{ color: "#fff" }}>{busy}</T>
          </View>
        ) : (
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", width: "100%" }}>
            <View style={{ flex: 1 }} />
            <Press testID="scan-shutter" onPress={shoot} scaleTo={0.92} accessibilityLabel="Take photo"
              style={{ width: 76, height: 76, borderRadius: 38, borderWidth: 4, borderColor: "#fff", alignItems: "center", justifyContent: "center" }}>
              <View style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: "#fff" }} />
            </Press>
            <View style={{ flex: 1, alignItems: "center" }}>
              {sides.length ? <Button testID="scan-done" title="Done" small onPress={() => finish()} /> : null}
            </View>
          </View>
        )}
      </View>
    </View>
  );
}
