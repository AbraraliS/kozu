// Full-screen photos: swipe between them, pinch-free fit, Share and Save at the bottom.
import { friendlyError } from "../lib/errors";
import { Image, type ImageStyle } from "expo-image";
import { useEffect, useRef, useState } from "react";
import { FlatList, Modal, Pressable, View, useWindowDimensions, type StyleProp } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { loadPhoto } from "../lib/vault";
import { downloadPhoto, sharePhoto } from "../lib/photoshare";
import { verifyUser } from "../lib/biometric";
import { Icon } from "./Icon";
import { Button, IconButton, Press, T, haptic } from "./kit";
import { toast } from "./toast";

/** A picture by address, or by the id of an encrypted photo: that one is opened only when its page is near. */
const open = async (p: string) => (p.startsWith("p_") ? (await loadPhoto(p)) || "" : p);
function Picture({ p, style, fit }: { p: string; style: StyleProp<ImageStyle>; fit: "cover" | "contain" }) {
  const [uri, setUri] = useState(p.startsWith("p_") ? "" : p);
  useEffect(() => { let live = true; open(p).then((u) => { if (live) setUri(u); }).catch(() => {}); return () => { live = false; }; }, [p]);
  return uri ? <Image source={{ uri }} style={style} contentFit={fit} transition={fit === "cover" ? 120 : 0} /> : null;
}
export { Picture };

export function PhotoViewer({ photos, start = 0, title, onClose }: { photos: string[]; start?: number; title?: string; onClose: () => void }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [i, setI] = useState(start);
  const list = useRef<FlatList<string>>(null);
  useEffect(() => { setI(start); setTimeout(() => list.current?.scrollToIndex({ index: start, animated: false }), 0); }, [start, photos.length]);
  const name = `${title || "Kozu photo"}${photos.length > 1 ? ` ${i + 1}` : ""}`;
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: "#000" }}>
        <FlatList ref={list} data={photos} horizontal pagingEnabled showsHorizontalScrollIndicator={false} keyExtractor={(p, k) => `${k}`} initialNumToRender={1} windowSize={3}
          getItemLayout={(_, index) => ({ length: width, offset: width * index, index })}
          onMomentumScrollEnd={(e) => setI(Math.round(e.nativeEvent.contentOffset.x / width))}
          renderItem={({ item }) => (
            <Pressable onPress={onClose} style={{ width, height, alignItems: "center", justifyContent: "center" }}>
              <Picture p={item} style={{ width: width - 16, height: height * 0.7 }} fit="contain" />
            </Pressable>
          )} />
        <View style={{ position: "absolute", top: insets.top + 8, left: 12, right: 12, flexDirection: "row", alignItems: "center" }}>
          <IconButton icon="close" label="Close" onPress={onClose} bg="rgba(255,255,255,0.16)" tint="#fff" />
          <T v="headline" lines={1} center style={{ flex: 1, color: "#fff" }}>{title || "Photo"}</T>
          <T v="footnote" style={{ color: "#bbb", minWidth: 44, textAlign: "right" }}>{photos.length > 1 ? `${i + 1}/${photos.length}` : ""}</T>
        </View>
        <View style={{ position: "absolute", bottom: insets.bottom + 20, left: 20, right: 20, flexDirection: "row", gap: 12 }}>
          <Button testID="photo-share" title="Share" icon="share" style={{ flex: 1 }} onPress={async () => {
            haptic.tap();
            if (!(await verifyUser("Share this photo"))) return;
            try { await sharePhoto(await open(photos[i]), name); } catch (e: any) { toast(friendlyError(e, "Could not share"), { error: true }); }
          }} />
          {/* The viewer is always black: white on glass, whatever the app theme. */}
          <Press testID="photo-save" accessibilityRole="button" accessibilityLabel="Save" scaleTo={0.97} onPress={async () => {
            if (!(await verifyUser("Save this photo"))) return;
            try { if (await downloadPhoto(await open(photos[i]), name)) { haptic.success(); toast("Saved"); } } catch (e: any) { toast(friendlyError(e, "Could not save"), { error: true }); }
          }} style={{ flex: 1, height: 54, borderRadius: 16, backgroundColor: "rgba(255,255,255,0.16)", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 }}>
            <Icon name="download" size={20} color="#fff" />
            <T v="headline" style={{ color: "#fff" }}>Save</T>
          </Press>
        </View>
      </View>
    </Modal>
  );
}
