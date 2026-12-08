// Full-screen photos: swipe between them, pinch-free fit, Share and Save at the bottom.
import { friendlyError } from "../lib/errors";
import { Image } from "expo-image";
import { useEffect, useRef, useState } from "react";
import { FlatList, Modal, Pressable, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { downloadPhoto, sharePhoto } from "../lib/photoshare";
import { verifyUser } from "../lib/biometric";
import { Icon } from "./Icon";
import { Button, IconButton, Press, T, haptic } from "./kit";
import { toast } from "./toast";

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
        <FlatList ref={list} data={photos} horizontal pagingEnabled showsHorizontalScrollIndicator={false} keyExtractor={(p, k) => `${k}`}
          getItemLayout={(_, index) => ({ length: width, offset: width * index, index })}
          onMomentumScrollEnd={(e) => setI(Math.round(e.nativeEvent.contentOffset.x / width))}
          renderItem={({ item }) => (
            <Pressable onPress={onClose} style={{ width, height, alignItems: "center", justifyContent: "center" }}>
              <Image source={{ uri: item }} style={{ width: width - 16, height: height * 0.7 }} contentFit="contain" />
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
            try { await sharePhoto(photos[i], name); } catch (e: any) { toast(friendlyError(e, "Could not share"), { error: true }); }
          }} />
          {/* The viewer is always black: white on glass, whatever the app theme. */}
          <Press testID="photo-save" accessibilityRole="button" accessibilityLabel="Save" scaleTo={0.97} onPress={async () => {
            if (!(await verifyUser("Save this photo"))) return;
            try { if (await downloadPhoto(photos[i], name)) { haptic.success(); toast("Saved"); } } catch (e: any) { toast(friendlyError(e, "Could not save"), { error: true }); }
          }} style={{ flex: 1, height: 54, borderRadius: 16, backgroundColor: "rgba(255,255,255,0.16)", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 }}>
            <Icon name="download" size={20} color="#fff" />
            <T v="headline" style={{ color: "#fff" }}>Save</T>
          </Press>
        </View>
      </View>
    </Modal>
  );
}
