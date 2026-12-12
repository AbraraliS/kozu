// Kozu AI: a full chat with your own AI, like ChatGPT but private.
// - Chats are saved (encrypted, in the vault) with a history drawer: search, pin, delete, start new.
// - "My data" on: the AI sees a money/notes summary (lib/context.ts; card and ID numbers never go in).
//   Off: a plain assistant for anything.
// - Replies stream with Markdown; copy, share, save as a note, or regenerate. Long-press your own
//   message to edit and resend it. Speak instead of typing, or attach a photo to ask about it.
import { friendlyError } from "../lib/errors";
import { useBackClose } from "../lib/back";
import { MODEL_TIPS, modelKind, modelLabel, modelTier, PROVIDERS, providerOf, quickModels } from "../lib/aiproviders";
import { away } from "../lib/vault";
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from "expo-speech-recognition";
import * as Clipboard from "expo-clipboard";
import { Image } from "expo-image";
import { router, useLocalSearchParams } from "expo-router";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FlatList, Share, TextInput, useWindowDimensions, View } from "react-native";
import Animated, { Easing, FadeIn, FadeInDown, FadeOut, SlideInLeft, SlideOutLeft, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from "react-native-reanimated";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ASK_SYSTEM, chat, FREE_SYSTEM } from "../lib/ai";
import { moneyNote } from "../lib/currency";
import { jpegBase64, pickImage } from "../lib/capture";
import { buildContext } from "../lib/context";
import { aiConfig, saveSettings, useBalances, useCards, useHoldings, useNotes, useSettings } from "../lib/hooks";
import { plain } from "../lib/md";
import { isStory } from "../lib/aiplan";
import { readWords } from "../lib/read";
import { useDraft } from "../lib/draft";
import { today } from "../lib/money";
import { loadPhoto, savePhoto, useVault } from "../lib/vault";
import { Icon, type IconName } from "../ui/Icon";
import { Empty, IconButton, Press, T, haptic } from "../ui/kit";
import { Logo } from "../ui/Logo";
import { Markdown } from "../ui/Markdown";
import { openMenu } from "../ui/menu";
import { toast } from "../ui/toast";
import { font, radius, space, useTheme } from "../ui/theme";

type Msg = { role: "user" | "assistant"; content: string; photo?: string; at?: number };
type Chat = { id: string; title: string; msgs: Msg[]; data?: boolean; pinned?: boolean; updatedAt?: number };

const STARTERS: { icon: IconName; q: string; data: boolean }[] = [
  { icon: "cash", q: "How much cash do I have, and whose is it?", data: true },
  { icon: "people", q: "Who owes me money?", data: true },
  { icon: "chart", q: "Where did most money go this month?", data: true },
  { icon: "checklist", q: "What is still open in my notes?", data: true },
  { icon: "bolt", q: "Give me 5 ways to save money on daily spending", data: false },
  { icon: "edit", q: "Write a polite message asking a friend to return money", data: false },
];

const DATA_SYSTEM = ASK_SYSTEM;

export default function Ask() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const settings = useSettings();
  const { accounts, txns } = useBalances();
  const notes = useNotes();
  const cards = useCards();
  const holdings = useHoldings();
  const chats = useVault((s) => s.data.chat) as unknown as Record<string, Chat>;
  const ai = aiConfig(settings);
  const params = useLocalSearchParams<{ q?: string; voice?: string; chat?: string; photo?: string }>();
  const [chatId, setChatId] = useState<string | undefined>(params.chat);
  const [msgs, setMsgs] = useState<Msg[]>(() => (params.chat ? chats[params.chat]?.msgs || [] : []));
  const [useData, setUseData] = useState(params.chat ? chats[params.chat]?.data !== false : true);
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState<string | null>(null); // base64 waiting to send
  const [busy, setBusy] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [listening, setListening] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const list = useRef<FlatList<Msg>>(null);
  // "Jump to latest" shows once the owner scrolls up from the newest message; set only when it flips.
  const [far, setFar] = useState(false);
  const farRef = useRef(false);
  const idRef = useRef<string | undefined>(chatId);
  const [booking, setBooking] = useState<number | null>(null);
  /** Turn a message that tells what happened with money into entries, then show them for review. */
  const book = async (i: number) => {
    if (booking !== null) return;
    setBooking(i);
    haptic.tap();
    try {
      const day = today();
      const r = await readWords(msgs[i].content, accounts, day, settings, (e) => toast(`Kozu AI not reached. ${friendlyError(e, "Try again.")}`, { error: true }));
      if (!r.entries.length) return toast("No money movement found in that message.");
      useDraft.getState().set({ aiAlt: undefined, aiNote: undefined, proposals: r.entries, words: [], text: msgs[i].content, source: "diary", photo: undefined, pendingIds: [] });
      router.push("/review");
    } finally {
      setBooking(null);
    }
  };

  useEffect(() => {
    if (params.q && ai) setTimeout(() => send(params.q!), 250);
    if (params.voice && ai) setTimeout(listen, 300);
    if (params.photo) setTimeout(async () => { const u = await pickImage(); if (u) setPhoto(await jpegBase64(u, 896, 0.65)); }, 300);
    return () => { abort.current?.abort(); ExpoSpeechRecognitionModule.abort(); };
  }, []);

  // ---- voice ----
  useSpeechRecognitionEvent("result", (e) => setText(e.results[0]?.transcript || ""));
  useSpeechRecognitionEvent("end", () => setListening(false));
  useSpeechRecognitionEvent("error", () => setListening(false));
  const listen = async () => {
    const p = await away(() => ExpoSpeechRecognitionModule.requestPermissionsAsync());
    if (!p.granted) return toast("Microphone is off for Kozu.", { error: true });
    haptic.medium();
    setListening(true);
    ExpoSpeechRecognitionModule.start({ lang: settings.voiceLang || "en-IN", interimResults: true, addsPunctuation: true });
  };

  // ---- saving ----
  const persist = async (next: Msg[], data = useData) => {
    const first = next.find((m) => m.role === "user")?.content || "New chat";
    const title = first.replace(/\s+/g, " ").slice(0, 48);
    const rec = await useVault.getState().put("chat", { ...(idRef.current ? { ...chats[idRef.current], id: idRef.current } : {}), title: idRef.current ? chats[idRef.current]?.title || title : title, msgs: next, data } as any);
    idRef.current = rec.id;
    setChatId(rec.id);
  };

  // ---- asking ----
  const ask = async (history: Msg[]) => {
    if (!ai) return;
    setBusy(true);
    setMsgs([...history, { role: "assistant", content: "" }]);
    abort.current = new AbortController();
    let reply = "";
    try {
      const sys = useData ? `${DATA_SYSTEM}\n\n${buildContext(accounts, txns, notes, cards, ai.provider === "ollama" || !ai.provider, holdings)}` : `${FREE_SYSTEM}\n\n${moneyNote()}`;
      // Only the newest photo travels with the question: older ones were already answered, and resending
      // them made every reply slow.
      const recent = history.slice(-20);
      const lastPhoto = recent.map((m) => !!m.photo).lastIndexOf(true);
      const wire = await Promise.all(recent.map(async (m, i) => {
        const images = m.photo && i === lastPhoto ? [String(await loadPhoto(m.photo)).replace(/^data:image\/\w+;base64,/, "")] : undefined;
        return { role: m.role, content: m.content || (m.photo ? "(photo)" : ""), ...(images ? { images } : {}) };
      }));
      // Paint the streamed reply at most every 60 ms instead of on every token: far fewer renders.
      let paint: ReturnType<typeof setTimeout> | null = null;
      const flush = () => { paint = null; setMsgs((m) => { const c = m.slice(); c[c.length - 1] = { role: "assistant", content: reply }; return c; }); };
      await chat(ai, [{ role: "system", content: sys }, ...wire], {
        signal: abort.current.signal,
        think: !!settings.aiThink,
        onToken: (tok) => {
          reply += tok;
          if (!paint) paint = setTimeout(flush, 60);
        },
      });
      if (paint) clearTimeout(paint);
      flush();
    } catch (e: any) {
      if (e.name !== "AbortError") reply = reply || `Couldn't reach your AI: ${e.message}`;
    } finally {
      setBusy(false);
      const done = [...history, { role: "assistant" as const, content: reply || "(stopped)", at: Date.now() }];
      setMsgs(done);
      persist(done);
      haptic.light();
    }
  };

  const send = async (q: string) => {
    if ((!q.trim() && !photo) || !ai || busy) return;
    haptic.tap();
    if (listening) ExpoSpeechRecognitionModule.stop();
    const pid = photo ? await savePhoto(photo) : undefined;
    setText("");
    setPhoto(null);
    ask([...msgs, { role: "user", content: q.trim() || "What is in this photo?", photo: pid, at: Date.now() }]);
  };

  const regenerate = () => {
    const lastUser = msgs.map((m) => m.role).lastIndexOf("user");
    if (lastUser >= 0 && !busy) ask(msgs.slice(0, lastUser + 1));
  };
  const editAt = (i: number) => {
    setText(msgs[i].content);
    setMsgs(msgs.slice(0, i));
  };
  const newChat = () => {
    abort.current?.abort();
    idRef.current = undefined;
    setChatId(undefined);
    setMsgs([]);
    setDrawer(false);
    haptic.tap();
  };
  const openChat = (c: Chat) => {
    abort.current?.abort();
    idRef.current = c.id;
    setChatId(c.id);
    setMsgs(c.msgs || []);
    setUseData(c.data !== false);
    setDrawer(false);
  };

  useEffect(() => { if (msgs.length) setTimeout(() => list.current?.scrollToEnd({ animated: true }), 60); }, [msgs.length, busy]);

  const title = chatId ? chats[chatId]?.title || "Kozu AI" : "Kozu AI";
  const h = useRef<Handlers>(null as any);
  h.current = { editAt, book, regenerate, title };
  const renderItem = useCallback(({ item, index }: { item: Msg; index: number }) => (
    <MsgRow item={item} index={index} last={index === msgs.length - 1} streaming={busy && index === msgs.length - 1} booking={booking === index} h={h as any} />
  ), [msgs.length, busy, booking]);
  // Quick switch: every provider you saved a key for, with the model you last used there.
  const switchModel = () => {
    const keys = settings.aiKeys || {};
    const ready = PROVIDERS.filter((p) => (p.id === "ollama" || p.id === "custom" ? (settings.aiUrls || {})[p.id] || (p.id === settings.aiProvider && settings.aiUrl) : keys[p.id]));
    const items = ready.flatMap((p) => {
      const last = (settings.aiModels || {})[p.id] || (p.id === settings.aiProvider ? settings.aiModel : "") || "";
      const models = quickModels(p.id, last, (settings.aiLive || {})[p.id]);
      return models.map((m) => {
        const on = p.id === ai?.provider && m === ai?.model;
        const tip = MODEL_TIPS[p.id]?.find((x) => x.id === m);
        const kind = modelKind(p.id, m);
        const name = tip?.label || modelLabel(p.id, m);
        const free = modelTier(p.id, m) === "free" ? " · free" : "";
        return {
        label: `${name} · ${p.name.replace(/ \(.*\)/, "")}${free}`,
        // The current one is ticked; the others show what they are good at.
        icon: (on ? "check" : p.wire === "ollama" ? "laptop" : kind === "fast" ? "bolt" : kind === "photos" ? "photo" : "ask") as IconName,
        onPress: () => {
          const same = p.id === settings.aiProvider;
          saveSettings({
            aiProvider: p.id,
            aiToken: keys[p.id] || (same ? settings.aiToken : "") || "",
            aiUrl: p.id === "ollama" || p.id === "custom" ? (settings.aiUrls || {})[p.id] || (same ? settings.aiUrl : "") || "" : settings.aiUrl,
            aiModel: m,
            // A photo model saved for another provider would be sent to this one: keep it only on the same provider.
            aiVisionModel: same ? (modelKind(p.id, m) === "photos" ? m : settings.aiVisionModel) : modelKind(p.id, m) === "photos" ? m : p.vision || "",
            aiModels: { ...(settings.aiModels || {}), [p.id]: m },
          });
          haptic.tap();
          toast(`Kozu AI · ${name}`);
        },
      };
      });
    });
    openMenu({ title: "Kozu AI model", items: [...items, { label: "Add or change providers", icon: "settings", onPress: () => router.push({ pathname: "/settings", params: { section: "ai" } }) }] });
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      {/* Header: history, title, new chat */}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingTop: insets.top + 8, paddingHorizontal: space.m, paddingBottom: 8 }}>
        <IconButton icon="back" label="Back" onPress={() => router.back()} />
        <IconButton testID="ask-history" icon="bullets" label="Chats" onPress={() => { haptic.tap(); setDrawer(true); }} />
        <Press testID="ask-model" onPress={switchModel} style={{ flex: 1, alignItems: "center" }}>
          <T v="headline" lines={1} center>{title}</T>
          {ai ? <T v="caption" c="label3" lines={1} center>{providerOf(ai.provider).name.replace(/ \(.*\)/, "")} · {ai.model || "default"} ▾</T> : null}
        </Press>
        <IconButton testID="ask-new" icon="edit" label="New chat" onPress={newChat} />
      </View>

      {!ai ? (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: space.xl, paddingBottom: insets.bottom + 80 }}>
          <Logo size={72} animate />
          <Empty title="Kozu AI" sub="Your own private AI. Connect your server once. Your questions never leave it." action="Connect Kozu AI"
            onAction={() => router.replace({ pathname: "/settings", params: { section: "ai" } })} />
        </View>
      ) : (
        <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={-insets.bottom} style={{ flex: 1 }}>
        <View style={{ flex: 1 }}>
        <FlatList ref={list} showsVerticalScrollIndicator={false} style={{ flex: 1 }}
          scrollEventThrottle={120}
          onScroll={(e) => {
            const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
            const next = contentSize.height - contentOffset.y - layoutMeasurement.height > 360;
            if (next !== farRef.current) { farRef.current = next; setFar(next); }
          }}
          // Keyboard opened or the composer grew: keep the newest message in sight.
          onLayout={() => { if (msgs.length) list.current?.scrollToEnd({ animated: false }); }}
          data={msgs}
          keyExtractor={(_, i) => String(i)}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: space.l, paddingTop: space.s, gap: 18, paddingBottom: space.l, flexGrow: 1 }}
          ListEmptyComponent={<Welcome provider={ai.provider} onPick={(s) => { setUseData(s.data); send(s.q); }} />}
          renderItem={renderItem}
        />
          {far ? (
            <Animated.View entering={FadeIn.duration(150)} exiting={FadeOut.duration(120)} style={{ position: "absolute", bottom: 10, alignSelf: "center" }}>
              <Press testID="ask-latest" accessibilityLabel="Jump to latest" onPress={() => { haptic.tap(); list.current?.scrollToEnd({ animated: true }); }} scaleTo={0.92}
                style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: t.surface, alignItems: "center", justifyContent: "center", borderWidth: 0.5, borderColor: t.sep, boxShadow: "0 4px 14px rgba(0,0,0,0.12)" }}>
                <Icon name="down" size={20} color={t.label} />
              </Press>
            </Animated.View>
          ) : null}
        </View>
          <View style={{ paddingHorizontal: space.m, paddingTop: 6, paddingBottom: insets.bottom + 10, backgroundColor: t.bg }}>
            <View style={{ flexDirection: "row", gap: 8, marginBottom: 8 }}>
              <Press testID="ask-data" onPress={() => { haptic.tap(); setUseData(!useData); }} scaleTo={0.95}
                style={{ flexDirection: "row", alignItems: "center", gap: 6, height: 30, paddingHorizontal: 12, borderRadius: 15, backgroundColor: useData ? t.accentSoft : t.fill }}>
                <Icon name={useData ? "lock" : "globe"} size={14} color={useData ? t.accent : t.label2} />
                <T v="label" style={{ color: useData ? t.accent : t.label2 }}>{useData ? "Using my data" : "General chat"}</T>
              </Press>
              {photo ? (
                <Animated.View entering={FadeIn} exiting={FadeOut} style={{ flexDirection: "row", alignItems: "center", gap: 6, height: 30, paddingLeft: 4, paddingRight: 2, borderRadius: 15, backgroundColor: t.fill }}>
                  <Image source={{ uri: `data:image/jpeg;base64,${photo}` }} style={{ width: 24, height: 24, borderRadius: 12 }} />
                  <T v="label" c="label2">Photo</T>
                  <IconButton icon="close" label="Remove photo" size={26} onPress={() => setPhoto(null)} />
                </Animated.View>
              ) : null}
            </View>
            <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 6, borderRadius: 26, backgroundColor: t.surface, padding: 5, borderWidth: 0.5, borderColor: t.sep, boxShadow: t.dark ? "none" : "0 4px 16px rgba(0,0,0,0.06)" }}>
              <IconButton testID="ask-photo" icon="photo" label="Attach a photo" size={40} onPress={async () => { const u = await pickImage(); if (u) setPhoto(await jpegBase64(u, 1024, 0.7)); }} />
              <TextInput testID="ask-input" value={text} onChangeText={setText} placeholder={listening ? "Listening…" : "Message Kozu"} placeholderTextColor={t.label3} multiline
                style={{ flex: 1, maxHeight: 140, minHeight: 40, paddingHorizontal: 6, paddingTop: 9, paddingBottom: 9, color: t.label, fontFamily: font.regular, fontSize: 17 }} />
              {busy ? (
                <IconButton icon="stop" label="Stop" size={40} bg={t.label} tint={t.bg} onPress={() => abort.current?.abort()} />
              ) : text.trim() || photo ? (
                <IconButton testID="ask-send" icon="send" label="Send" size={40} bg={t.accent} tint={t.accentInk} onPress={() => send(text)} />
              ) : (
                <IconButton testID="ask-mic" icon={listening ? "stop" : "mic"} label={listening ? "Stop listening" : "Speak"} size={40} bg={listening ? t.red : t.accentSoft} tint={listening ? "#fff" : t.accent}
                  onPress={() => (listening ? ExpoSpeechRecognitionModule.stop() : listen())} />
              )}
            </View>
          </View>
        </KeyboardAvoidingView>
      )}

      {drawer ? <History chats={chats} current={chatId} onClose={() => setDrawer(false)} onOpen={openChat} onNew={newChat} /> : null}
    </View>
  );
}

type Handlers = { editAt: (i: number) => void; book: (i: number) => void; regenerate: () => void; title: string };
type RowProps = { item: Msg; index: number; last: boolean; streaming: boolean; booking: boolean; h: { current: Handlers } };

// One message. Memoized: typing in the box or a new token re-renders only the message that changed, and the
// markdown of older replies is not parsed again.
const MsgRow = memo(function MsgRow({ item, index, last, streaming, booking, h }: RowProps) {
  const t = useTheme();
  if (item.role === "user") return (
    <Animated.View entering={FadeInDown.duration(200)} style={{ alignSelf: "flex-end", maxWidth: "84%", gap: 6, alignItems: "flex-end" }}>
      {item.photo ? <ChatPhoto id={item.photo} /> : null}
      <Press onLongPress={() => openMenu({ title: "Your message", items: [
        { label: "Edit and resend", icon: "edit", onPress: () => h.current.editAt(index) },
        { label: "Copy", icon: "copy", onPress: () => { Clipboard.setStringAsync(item.content); toast("Copied"); } },
      ] })} scaleTo={0.98}
        style={{ borderRadius: 22, borderBottomRightRadius: 6, paddingHorizontal: 15, paddingVertical: 10, backgroundColor: t.accent }}>
        <T v="callout" style={{ color: t.accentInk, lineHeight: 23 }}>{item.content}</T>
      </Press>
      {isStory(item.content) || /^\s*\S.*\d{2,}/.test(item.content) && /(diye|liye|gave|paid|sent|bheje|transfer|jama|kharch|spent|got|mila|aaye)/i.test(item.content) ? (
        <Press testID={`book-${index}`} onPress={() => h.current.book(index)} scaleTo={0.95}
          style={{ flexDirection: "row", alignItems: "center", gap: 6, height: 32, paddingHorizontal: 12, borderRadius: 16, backgroundColor: t.accentSoft }}>
          {booking ? <Logo size={18} loading shadow={false} /> : <Icon name="khata" size={15} color={t.accent} />}
          <T v="label" style={{ color: t.accent }}>{booking ? "Reading…" : "Book these in Khata"}</T>
        </Press>
      ) : null}
    </Animated.View>
  );
  return (
    <Animated.View entering={FadeIn.duration(200)} style={{ flexDirection: "row", gap: 10 }}>
      <View style={{ marginTop: 2 }}><Logo size={26} loading={streaming} shadow={false} /></View>
      <View style={{ flex: 1, gap: 8 }}>
        {item.content ? (
          <View>
            <Markdown text={item.content} />
            {streaming ? <Caret /> : null}
          </View>
        ) : <Typing />}
        {item.content && !(streaming) ? (
          <View style={{ flexDirection: "row", gap: 2, marginLeft: -8 }}>
            <Tiny icon="copy" label="Copy" onPress={() => { Clipboard.setStringAsync(plain(item.content)); haptic.light(); toast("Copied"); }} />
            <Tiny icon="share" label="Share" onPress={() => Share.share({ message: plain(item.content) })} />
            <Tiny icon="notes" label="Save as note" onPress={async () => {
              const lines = plain(item.content).split("\n").filter((l) => l.trim());
              await useVault.getState().put("note", { title: h.current.title.slice(0, 60), blocks: lines.map((l) => ({ k: /^\s*[-•*]\s/.test(l) ? "b" : "t", text: l.replace(/^\s*[-•*]\s/, "") })), labels: ["ai"] } as any);
              haptic.success(); toast("Saved to Notes");
            }} />
            {last ? <Tiny icon="sync" label="Regenerate" onPress={() => h.current.regenerate()} /> : null}
          </View>
        ) : null}
      </View>
    </Animated.View>
  );
});

function Welcome({ onPick, provider }: { onPick: (s: (typeof STARTERS)[number]) => void; provider?: string }) {
  const t = useTheme();
  return (
    <View style={{ flex: 1, justifyContent: "center", gap: space.l, paddingVertical: space.xl }}>
      <View style={{ alignItems: "center", gap: 10 }}>
        <Logo size={64} animate />
        <T v="title" center>What can I help with?</T>
        <T v="sub" c="label2" center>{!provider || provider === "ollama" ? "Private: it runs on your own AI server." : `Answers by ${providerOf(provider).name.replace(/ \(.*\)/, "")}. Card, ID and account numbers are masked.`}</T>
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
        {STARTERS.map((s, i) => (
          <Animated.View key={s.q} entering={FadeInDown.delay(60 + i * 40).duration(220)} style={{ width: "48%" }}>
            <Press onPress={() => onPick(s)} scaleTo={0.96} style={{ minHeight: 92, borderRadius: radius.l, backgroundColor: t.surface, padding: 14, gap: 8 }}>
              <Icon name={s.icon} size={20} color={t.accent} weight="duotone" />
              <T v="footnote" lines={3}>{s.q}</T>
            </Press>
          </Animated.View>
        ))}
      </View>
    </View>
  );
}

function Tiny({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Press onPress={onPress} accessibilityLabel={label} hitSlop={6} scaleTo={0.85} style={{ width: 34, height: 32, alignItems: "center", justifyContent: "center", borderRadius: 10 }}>
      <Icon name={icon} size={17} color={t.label2} />
    </Press>
  );
}

function ChatPhoto({ id }: { id: string }) {
  const [uri, setUri] = useState<string | null>(null);
  useEffect(() => { loadPhoto(id).then(setUri); }, [id]);
  return uri ? <Image source={{ uri }} style={{ width: 180, height: 135, borderRadius: 16 }} contentFit="cover" /> : null;
}

/** Chat history: slides in from the left. Search, pinned first, newest next; long-press to pin or delete. */
function History({ chats, current, onClose, onOpen, onNew }: { chats: Record<string, Chat>; current?: string; onClose: () => void; onOpen: (c: Chat) => void; onNew: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [q, setQ] = useState("");
  useBackClose(true, onClose);
  const list = useMemo(() => Object.values(chats)
    .filter((c) => !q.trim() || (c.title + " " + c.msgs.map((m) => m.content).join(" ")).toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || (b.updatedAt || 0) - (a.updatedAt || 0)), [chats, q]);
  return (
    <View style={{ position: "absolute", inset: 0, zIndex: 50 }}>
      <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(140)} style={{ position: "absolute", inset: 0, backgroundColor: "rgba(0,0,0,0.35)" }}>
        <Press onPress={onClose} scaleTo={1} accessibilityLabel="Close chats" style={{ flex: 1 }} />
      </Animated.View>
      <Animated.View entering={SlideInLeft.duration(260)} exiting={SlideOutLeft.duration(200)}
        style={{ position: "absolute", top: 0, bottom: 0, left: 0, width: Math.min(340, width * 0.84), backgroundColor: t.bg, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12, borderTopRightRadius: 28, borderBottomRightRadius: 28 }}>
        <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: space.l, marginBottom: space.m }}>
          <T v="title" style={{ flex: 1 }}>Chats</T>
          <IconButton icon="edit" label="New chat" onPress={onNew} />
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, height: 40, borderRadius: radius.m, backgroundColor: t.fill, paddingHorizontal: 12, marginHorizontal: space.l, marginBottom: space.m }}>
          <Icon name="search" size={16} color={t.label2} />
          <TextInput value={q} onChangeText={setQ} placeholder="Search chats" placeholderTextColor={t.label3} style={{ flex: 1, color: t.label, fontFamily: font.regular, fontSize: 16, padding: 0 }} />
        </View>
        <FlatList showsVerticalScrollIndicator={false} data={list} keyExtractor={(c) => c.id}
          contentContainerStyle={{ paddingHorizontal: space.s }}
          ListEmptyComponent={<T v="footnote" c="label3" center style={{ marginTop: space.xl }}>{q ? "No chat has that." : "Your chats appear here."}</T>}
          renderItem={({ item: c }) => (
            <Press onPress={() => onOpen(c)} scaleTo={0.98}
              onLongPress={() => openMenu({ title: c.title, items: [
                { label: c.pinned ? "Unpin" : "Pin", icon: "pin", onPress: () => useVault.getState().put("chat", { ...c, pinned: !c.pinned } as any) },
                { label: "Delete", icon: "trash", danger: true, onPress: () => { useVault.getState().remove("chat", c.id); if (c.id === current) onNew(); } },
              ] })}
              style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 12, borderRadius: radius.m, backgroundColor: c.id === current ? t.accentSoft : "transparent" }}>
              <Icon name={c.pinned ? "pin" : c.data === false ? "ask" : "chart"} size={16} color={c.id === current ? t.accent : t.label3} />
              <View style={{ flex: 1 }}>
                <T v="callout" lines={1}>{c.title}</T>
                <T v="caption" c="label3" lines={1}>{plain(c.msgs[c.msgs.length - 1]?.content || "").slice(0, 60)}</T>
              </View>
            </Press>
          )}
        />
      </Animated.View>
    </View>
  );
}

/** Kozu AI is thinking: three gold dots in a soft wave (opacity and a small lift only). */
function Typing() {
  const t = useTheme();
  return (
    <View accessibilityRole="progressbar" accessibilityLabel="Kozu AI is thinking" style={{ flexDirection: "row", alignItems: "center", gap: 6, height: 26 }}>
      {[0, 1, 2].map((i) => <Dot key={i} delay={i * 140} color={t.accent} />)}
    </View>
  );
}
function Dot({ delay, color }: { delay: number; color: string }) {
  const v = useSharedValue(0);
  useEffect(() => {
    v.set(withDelay(delay, withRepeat(withSequence(withTiming(1, { duration: 320, easing: Easing.bezier(0.23, 1, 0.32, 1) }), withTiming(0, { duration: 420 })), -1)));
  }, []);
  const st = useAnimatedStyle(() => ({ opacity: 0.35 + v.get() * 0.65, transform: [{ translateY: -v.get() * 4 }] }));
  return <Animated.View style={[{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }, st]} />;
}
/** A soft gold cursor at the end of a reply while it streams in. */
function Caret() {
  const t = useTheme();
  const v = useSharedValue(1);
  useEffect(() => { v.set(withRepeat(withSequence(withTiming(0.2, { duration: 450 }), withTiming(1, { duration: 450 })), -1)); }, []);
  const st = useAnimatedStyle(() => ({ opacity: v.get() }));
  return <Animated.View style={[{ width: 9, height: 9, borderRadius: 5, backgroundColor: t.accent, marginTop: 4 }, st]} />;
}
