// Recording a voice note: starts at once, a timer, Stop to keep it, Cancel to throw it away. The sound is kept in a
// format that is complete at every moment (ADTS), so when Kozu locks in the middle, what was said so far is
// encrypted and kept. The plain recording file is deleted either way. Ten minutes at most (about 2.5 MB).
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState, type RecordingOptions } from "expo-audio";
import { File } from "expo-file-system";
import { useEffect, useRef } from "react";
import { View } from "react-native";
import { friendlyError } from "../../lib/errors";
import type { Block } from "../../lib/notes";
import { away, newFileId, onBeforeLock, saveFile } from "../../lib/vault";
import { Icon } from "../../ui/Icon";
import { Button, T, haptic } from "../../ui/kit";
import { toast } from "../../ui/toast";
import { space, useTheme } from "../../ui/theme";

const OPTIONS: RecordingOptions = {
  ...RecordingPresets.LOW_QUALITY, extension: ".aac", sampleRate: 22050, numberOfChannels: 1, bitRate: 32000,
  android: { extension: ".aac", outputFormat: "aac_adts", audioEncoder: "aac" },
};
const MAX = 600;
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export function VoiceBar({ onDone, onCancel, bottom }: { onDone: (b: Block) => void; onCancel: () => void; bottom: number }) {
  const t = useTheme();
  const rec = useAudioRecorder(OPTIONS);
  const state = useAudioRecorderState(rec, 250);
  const over = useRef(false);
  const cb = useRef({ onDone, onCancel });
  cb.current = { onDone, onCancel };
  // Read while recording: when the page closes, the recorder may already be gone.
  const path = useRef<string | null>(null);
  const secs = useRef(0);
  const file = () => { const u = path.current; return u ? new File(u) : null; };
  const wipe = (f: File | null) => { try { if (f?.exists) f.delete(); } catch { /* the system clears the cache later */ } };
  /** Encrypt what the file holds now and hand over the note line. Runs to the end without waiting for anything. */
  const keep = (f: File | null, sec: number) => {
    if (!f?.exists || sec < 1) return false;
    const id = newFileId();
    const write = saveFile(`data:audio/aac;base64,${f.base64Sync()}`, { id });
    write.catch((e) => toast(friendlyError(e, "Could not save the voice note."), { error: true }));
    cb.current.onDone({ k: "t", text: `Voice note ${clock(sec)}`, au: id, sec: Math.round(sec) });
    return true;
  };
  const end = async (save: boolean) => {
    if (over.current) return;
    over.current = true;
    const sec = secs.current;
    try { await rec.stop(); } catch { /* nothing was recorded yet */ }
    const f = file();
    try {
      if (!save || !keep(f, sec)) cb.current.onCancel();
      else haptic.success();
    } catch (e) { toast(friendlyError(e, "Could not save the voice note."), { error: true }); cb.current.onCancel(); }
    wipe(f);
    void setAudioModeAsync({ allowsRecording: false }).catch(() => {});
  };
  useEffect(() => {
    let live = true;
    (async () => {
      const ok = await away(() => requestRecordingPermissionsAsync());
      if (!live) return;
      if (!ok.granted) { toast("Allow the microphone for Kozu to record.", { error: true }); over.current = true; return cb.current.onCancel(); }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await rec.prepareToRecordAsync();
      if (!live) return;
      path.current = rec.uri || rec.getStatus().url;
      rec.record();
      haptic.light();
    })().catch((e) => { if (!live) return; over.current = true; toast(friendlyError(e, "Could not start recording."), { error: true }); cb.current.onCancel(); });
    const off = onBeforeLock(() => {
      if (over.current) return;
      over.current = true;
      const f = file();
      try { keep(f, secs.current); } finally { void rec.stop().catch(() => {}).then(() => wipe(f)); }
    });
    return () => {
      live = false;
      off();
      // Leaving the page keeps what was said, like the text.
      if (!over.current) { over.current = true; const f = file(); try { keep(f, secs.current); } catch { /* closing */ } wipe(f); }
    };
  }, []);
  const sec = state.durationMillis / 1000;
  if (state.isRecording) secs.current = sec;
  useEffect(() => { if (sec >= MAX) void end(true); }, [sec >= MAX]);
  return (
    <View testID="voice-bar" style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: space.l, paddingTop: 8, paddingBottom: bottom + 8, borderTopWidth: 0.5, borderColor: t.sep }}>
      <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: state.isRecording ? t.red : t.label3 }} />
      <T v="headline" num style={{ flex: 1 }}>{clock(sec)}</T>
      <Icon name="wave" size={22} color={t.label2} />
      <Button small kind="plain" title="Cancel" onPress={() => void end(false)} />
      <Button small testID="voice-stop" title="Keep" icon="check" onPress={() => void end(true)} />
    </View>
  );
}

