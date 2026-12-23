// The writing page with its tools: formatting above the keyboard, photos, scans, drawings and voice notes. Notes and
// the diary both use it; they keep the record, this keeps nothing.
import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type ReactNode } from "react";
import { BackHandler, Keyboard, ScrollView, View } from "react-native";
import { KeyboardAvoidingView, useKeyboardState } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { jpegBase64, pickImages, readText, scanDocuments } from "../../lib/capture";
import { friendlyError } from "../../lib/errors";
import type { Look } from "../../lib/notelook";
import { slashItems, type Block, type BlockKind, type MarkCode } from "../../lib/notes";
import type { Cmd, FromPage, PageState } from "../../lib/pagebridge";
import { loadPhoto, savePhoto } from "../../lib/vault";
import { Icon, type IconName } from "../../ui/Icon";
import { MENU_HOLD, Press, haptic } from "../../ui/kit";
import { openMenu, type MenuItem } from "../../ui/menu";
import { PhotoViewer } from "../../ui/PhotoViewer";
import { toast } from "../../ui/toast";
import { DarkCtx, space, useTheme } from "../../ui/theme";
import { VoiceBar } from "./VoiceBar";
import { WritePage, type WritePageRef } from "./WritePage";

export type WriterRef = { cmd: (...c: Cmd) => void; setTitle: (s: string) => void; scan: () => void; photo: () => void; voice: () => void; draw: () => void };
type Props = {
  title: string | null;
  blocks: Block[];
  placeholder?: string;
  focus?: "title" | "start" | "end";
  look: Look;
  around: React.ComponentProps<typeof WritePage>["around"];
  cover?: string;
  header: ReactNode;
  /** A panel over the page, just above the tools. */
  panel?: ReactNode;
  /** The right end of the tool bar (Kozu AI). */
  end?: ReactNode;
  onTitle?: (s: string) => void;
  onBlocks: (b: Block[]) => void;
  onState?: (s: PageState) => void;
  onEvent: (m: Extract<FromPage, { t: "link" | "go" | "labels" | "cover" | "found" }>) => void;
};

export const Writer = forwardRef<WriterRef, Props>(function Writer({ header, panel, end, onBlocks, onState, onEvent, ...page }, ref) {
  const insets = useSafeAreaInsets();
  const keys = useKeyboardState((s) => s.isVisible);
  const web = useRef<WritePageRef>(null);
  const [state, setState] = useState<PageState | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [voice, setVoice] = useState(false);
  const [big, setBig] = useState<string | null>(null);
  const cmd = (...c: Cmd) => web.current?.cmd(...c);
  const blocks = useRef(page.blocks);
  const changed = (b: Block[]) => { blocks.current = b; onBlocks(b); };

  const closeDraw = () => web.current?.closeDraw();
  useEffect(() => {
    if (!drawing) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => { closeDraw(); return true; });
    return () => sub.remove();
  }, [drawing]);

  const addPhotos = async (scan: boolean) => {
    try {
      const uris = scan ? await scanDocuments(10) : await pickImages(10);
      for (const uri of uris) {
        const text = await savePhoto(await jpegBase64(uri, 1600));
        // The words on a scanned page stay with the picture, so search finds them without filling up the note.
        const ocr = scan ? (await readText(uri).catch(() => "")).trim().slice(0, 20_000) : "";
        cmd("insert", { k: "p", text, ...(ocr ? { ocr } : {}) });
      }
      if (uris.length) haptic.success();
    } catch (e) { toast(friendlyError(e, "Could not add the photo"), { error: true }); }
  };
  const startVoice = () => { Keyboard.dismiss(); cmd("blur"); setVoice(true); };
  const draw = () => { cmd("blur"); web.current?.draw(); };
  useImperativeHandle(ref, () => ({ cmd, setTitle: (s) => web.current?.setTitle(s), scan: () => void addPhotos(true), photo: () => void addPhotos(false), voice: startVoice, draw }));

  const openAdd = () => {
    const from = (id: string, icon: IconName): MenuItem[] => {
      const x = slashItems("").find((i) => i.id === id);
      if (!x) return [];
      const run = () => { if (id === "tb") cmd("insert", { k: "tb", text: "|  |  |\n| --- | --- |\n|  |  |" }); else if (id === "hr") cmd("insert", { k: "hr", text: "" }); };
      return [{ label: x.label, icon, onPress: run, testID: `insert-${id}` }];
    };
    openMenu({ items: [
      { label: "Photo", icon: "photo", onPress: () => void addPhotos(false), testID: "insert-photo" },
      { label: "Scan a page", icon: "scan", onPress: () => void addPhotos(true), testID: "insert-scan" },
      { label: "Drawing", icon: "draw", onPress: draw, testID: "insert-draw" },
      { label: "Voice note", icon: "mic", onPress: startVoice, testID: "insert-voice" },
      ...from("tb", "table"),
      { label: "Quote", icon: "quote", onPress: () => cmd("setKind", "q") },
      { label: "Callout", icon: "callout", onPress: () => cmd("setKind", "co") },
      { label: "Toggle", icon: "toggle", onPress: () => cmd("setKind", "tg") },
      { label: "Code", icon: "code", onPress: () => cmd("setKind", "cd") },
      ...from("hr", "divider"),
    ] });
  };

  const tool = (icon: IconName, label: string, run: () => void, on = false, off = false) => (
    <Tool key={label} icon={icon} label={label} on={on} off={off} onPress={() => { haptic.tap(); run(); }} onHold={icon === "add" ? run : undefined} testID={`tool-${label.toLowerCase().replace(/ /g, "-")}`} />
  );
  const kind = (icon: IconName, label: string, k: BlockKind) => tool(icon, label, () => cmd("setKind", k), state?.k === k);
  const mark = (icon: IconName, label: string, m: MarkCode) => tool(icon, label, () => cmd("mark", m), !!state?.marks.includes(m));
  const listed = !!state?.k && ["c", "b", "n", "tg", "t"].includes(state.k);
  const bottom = keys ? 0 : insets.bottom;
  const [styles, setStyles] = useState(false);
  return (
    <DarkCtx.Provider value={page.look.dark}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: page.look.bg }}>
        {drawing ? <View style={{ height: insets.top }} /> : header}
        <WritePage ref={web} {...page} onBlocks={changed} onState={(s) => { setState(s); onState?.(s); }}
          onEvent={(m) => {
            if (m.t === "drawing") { if (m.open) Keyboard.dismiss(); setDrawing(m.open); }
            else if (m.t === "view") loadPhoto(m.id).then(setBig).catch(() => {});
            else if (m.t === "extra") { if (m.what === "photo") void addPhotos(false); else startVoice(); }
            else onEvent(m);
          }} />
        {drawing ? <View style={{ height: insets.bottom }} /> : (
          <>
            {panel}
            {voice ? (
              <VoiceBar bottom={bottom} onCancel={() => setVoice(false)} onDone={(b) => {
                setVoice(false);
                // Straight into the record as well: when Kozu is locking, the page has no time to answer.
                changed([...blocks.current, b]);
                cmd("insert", b);
              }} />
            ) : (
              <Bar bottom={bottom} end={end}>
                {styles ? (
                  <>
                    {tool("close", "Close styles", () => setStyles(false))}
                    {kind("heading", "Heading", "h")}
                    {mark("bold", "Bold", "b")}
                    {mark("italic", "Italic", "i")}
                    {mark("underline", "Underline", "u")}
                    {mark("marker", "Highlight", "h")}
                    {mark("strike", "Strike", "s")}
                    {kind("numbers", "Numbers", "n")}
                    {listed ? tool("indent", "Indent", () => cmd("indent", 1)) : null}
                    {listed && state?.ind ? tool("outdent", "Outdent", () => cmd("indent", -1)) : null}
                  </>
                ) : (
                  <>
                    {tool("add", "Insert", openAdd)}
                    {kind("checklist", "Checklist", "c")}
                    {kind("bullets", "Bullets", "b")}
                    {tool("bold", "Text styles", () => setStyles(true), !!state?.marks.length || state?.k === "h")}
                    {tool("photo", "Photo", () => void addPhotos(false))}
                    {tool("mic", "Voice", startVoice)}
                    {tool("undo", "Undo", () => cmd("undo"), false, !state?.undo)}
                    {state?.redo ? tool("redo", "Redo", () => cmd("redo")) : null}
                  </>
                )}
              </Bar>
            )}
          </>
        )}
      </KeyboardAvoidingView>
      {big ? <PhotoViewer photos={[big]} title="Photo" onClose={() => setBig(null)} /> : null}
    </DarkCtx.Provider>
  );
});

function Bar({ children, end, bottom }: { children: ReactNode; end?: ReactNode; bottom: number }) {
  const t = useTheme();
  return (
    // Glass: a pill that floats over the page. Classic: a plain bar on its bottom edge.
    <View style={[{ flexDirection: "row", alignItems: "center" }, t.glass
      ? { marginHorizontal: space.m, marginTop: 6, marginBottom: bottom + 8, padding: 4, borderRadius: 26, borderCurve: "continuous", overflow: "hidden", backgroundColor: t.glassFill, ...t.rim }
      : { paddingHorizontal: space.s, paddingTop: 5, paddingBottom: bottom + 5, borderTopWidth: 0.5, borderColor: t.sep }]}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" style={{ flex: 1 }} contentContainerStyle={{ alignItems: "center" }}>{children}</ScrollView>
      {end}
    </View>
  );
}

export function Tool({ icon, label, onPress, onHold, on, off, tint, testID }: { icon: IconName; label: string; onPress: () => void; onHold?: () => void; on?: boolean; off?: boolean; tint?: string; testID?: string }) {
  const t = useTheme();
  return (
    <Press testID={testID} onPress={onPress} onLongPress={onHold} delayLongPress={MENU_HOLD} disabled={off} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: !!on, disabled: !!off }} scaleTo={0.9}
      style={{ width: 44, height: 44, borderRadius: t.glass ? 22 : 14, alignItems: "center", justifyContent: "center", backgroundColor: on ? t.accentSoft : "transparent" }}>
      <Icon name={icon} size={22} color={tint || (off ? t.label3 : on ? t.accent : t.label2)} />
    </Press>
  );
}
