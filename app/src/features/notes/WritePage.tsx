// The writing page on the phone: one continuous page in a WebView (vendor/page.js, made from web/src/editor), so the
// caret and the selection move across lines like in any notes app. It works offline and can reach nothing: no
// network, no files, no storage, and it may not open another address. The vault stays here; the page only gets the
// note that is open and the pictures it asks for, and reports each change as it is typed.
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { View } from "react-native";
import { showKeyboard } from "../../../modules/kosh-crypto";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { friendlyError } from "../../lib/errors";
import type { Look } from "../../lib/notelook";
import type { Block } from "../../lib/notes";
import { fromPage, toPage, type Cmd, type FromPage, type PageState, type ToPage } from "../../lib/pagebridge";
import { loadInk, loadPhoto, saveFile } from "../../lib/vault";
import { toast } from "../../ui/toast";
import { PAGE } from "../../vendor/page";

const SOURCE = { html: PAGE, baseUrl: "about:blank" };
export type WritePageRef = { cmd: (...c: Cmd) => void; draw: () => void; closeDraw: () => void; setTitle: (s: string) => void; focus: () => void };
type Around = Omit<Extract<ToPage, { t: "around" }>, "t" | "cover">;
type Props = {
  /** null: a page without a title (the diary). */
  title: string | null;
  /** What to show when the page opens. Later changes come from the page itself, or through cmd("replace"). */
  blocks: Block[];
  placeholder?: string;
  focus?: "title" | "start" | "end";
  look: Look;
  bottom?: number;
  around: Around;
  cover?: string;
  onTitle?: (s: string) => void;
  onBlocks: (b: Block[]) => void;
  onState?: (s: PageState) => void;
  /** Links, chips, large view, "/photo", find results and the drawing page opening or closing. */
  onEvent: (m: Extract<FromPage, { t: "link" | "go" | "labels" | "cover" | "view" | "extra" | "found" | "drawing" }>) => void;
};

export const WritePage = forwardRef<WritePageRef, Props>(function WritePage(props, ref) {
  const web = useRef<WebView<{}>>(null);
  const p = useRef(props);
  p.current = props;
  const [life, setLife] = useState(0); // a new page when Android had to close the old one to free memory
  const [ready, setReady] = useState(false);
  const now = useRef({ title: props.title, blocks: props.blocks });
  const send = useCallback((m: ToPage) => web.current?.injectJavaScript(toPage(m)), []);
  const { look, around, cover, bottom = 0 } = props;

  useImperativeHandle(ref, () => ({
    cmd: (...cmd) => send({ t: "cmd", cmd }),
    draw: () => send({ t: "draw" }),
    closeDraw: () => send({ t: "closeDraw" }),
    setTitle: (title) => { now.current.title = title; send({ t: "title", title }); },
    focus: () => { web.current?.requestFocus(); send({ t: "cmd", cmd: ["focus", "end"] }); },
  }), [send]);

  const theme = JSON.stringify(look.vars);
  useEffect(() => { if (ready) send({ t: "theme", dark: look.dark, bottom, vars: look.vars }); }, [ready, theme, look.dark, bottom]);
  const picture = (id: string | undefined, give: (url: string | null) => void) => {
    if (!ready) return;
    if (!id) return give(null);
    let live = true;
    loadPhoto(id).then((u) => { if (live) give(u); }).catch(() => {});
    return () => { live = false; };
  };
  useEffect(() => picture(look.photo, (photo) => send({ t: "theme", dark: p.current.look.dark, bottom: p.current.bottom || 0, vars: p.current.look.vars, photo })), [ready, look.photo]);
  const side = JSON.stringify(around);
  useEffect(() => { if (ready) send({ t: "around", ...around }); }, [ready, side]);
  useEffect(() => picture(cover, (url) => send({ t: "around", ...p.current.around, cover: url })), [ready, cover]);

  // Drawings are saved one after the other, so the first save has made the picture before the next one replaces it.
  const made = useRef(new Map<string, string>());
  const saving = useRef(Promise.resolve());
  const drawn = (m: Extract<FromPage, { t: "drawn" }>) => {
    const known = m.id || made.current.get(m.key);
    const save = async () => {
      const id = m.id || made.current.get(m.key);
      const saved = await saveFile(m.jpeg, { id, ink: m.ink });
      send({ t: "file", id: saved, url: m.jpeg });
      if (!id) { made.current.set(m.key, saved); send({ t: "cmd", cmd: ["insert", { k: "p", text: saved, ink: true }] }); }
    };
    // A picture that exists is written at once (encrypted in this very call); only a new one waits its turn.
    const run = known ? save() : saving.current.then(save);
    saving.current = run.catch((e) => toast(friendlyError(e, "Could not save the drawing."), { error: true }));
  };

  const onMessage = (e: WebViewMessageEvent) => {
    const m = fromPage(e.nativeEvent.data);
    if (!m) return;
    const now_ = now.current;
    switch (m.t) {
      case "ready": {
        const { look: l, focus, placeholder, around: a, bottom: b = 0 } = p.current;
        send({ t: "theme", dark: l.dark, bottom: b, vars: l.vars });
        const at = life ? undefined : focus;
        if (at) web.current?.requestFocus(); // without this Android moves the caret but shows no keyboard
        send({ t: "open", title: now_.title, blocks: now_.blocks, titles: a.titles, placeholder, focus: at });
        if (at) setTimeout(showKeyboard, 250); // once the page has put its caret there
        setReady(true);
        return;
      }
      case "title": now_.title = m.title; p.current.onTitle?.(m.title); return;
      case "blocks": if (Array.isArray(m.blocks)) { now_.blocks = m.blocks; p.current.onBlocks(m.blocks); } return;
      case "state": p.current.onState?.(m.state); return;
      case "file": loadPhoto(m.id).then((url) => send({ t: "file", id: m.id, url })).catch(() => send({ t: "file", id: m.id, url: null })); return;
      case "ink": loadInk(m.id).then((ink) => send({ t: "ink", id: m.id, ink })).catch(() => send({ t: "ink", id: m.id, ink: null })); return;
      case "drawn": drawn(m); return;
      default: p.current.onEvent(m);
    }
  };
  return (
    <View style={{ flex: 1, backgroundColor: look.bg }}>
      <WebView<{}>
        key={life} ref={web} testID="write-page" source={SOURCE} onMessage={onMessage}
        originWhitelist={["about:blank"]} onShouldStartLoadWithRequest={(r) => r.url === "about:blank" || r.url.startsWith("about:blank#")}
        onRenderProcessGone={() => { setReady(false); setLife((n) => n + 1); }}
        javaScriptEnabled domStorageEnabled={false} cacheEnabled={false} incognito thirdPartyCookiesEnabled={false} sharedCookiesEnabled={false}
        allowFileAccess={false} allowFileAccessFromFileURLs={false} allowUniversalAccessFromFileURLs={false} setSupportMultipleWindows={false} geolocationEnabled={false}
        saveFormDataDisabled webviewDebuggingEnabled={__DEV__} mediaPlaybackRequiresUserAction={false} keyboardDisplayRequiresUserAction={false} hideKeyboardAccessoryView
        textZoom={100} overScrollMode="never" bounces={false} showsVerticalScrollIndicator={false}
        style={{ flex: 1, backgroundColor: look.bg, opacity: ready ? 1 : 0 }} containerStyle={{ backgroundColor: look.bg }}
      />
    </View>
  );
});
