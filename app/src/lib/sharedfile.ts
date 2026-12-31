// A PDF another app shares into Kozu (a statement from the mail app). Kept only as an address in memory until the
// bills screen reads it; the copy Android made for us is deleted after that. Anything that is not a PDF is dropped.
import * as Sharing from "expo-sharing";
import { create } from "zustand";
import { friendlyError } from "./errors";

export const useSharedFile = create<{ uri?: string }>(() => ({}));
let busy = false;
/** True when a PDF was waiting. Android only here: the iPhone build has no share target yet. */
export async function takeShared(): Promise<"pdf" | "other" | null> {
  if (busy) return null;
  busy = true;
  try {
    if (!Sharing.getSharedPayloads().length) return null;
    const got = (await Sharing.getResolvedSharedPayloadsAsync())[0];
    const pdf = got?.contentUri && (got.contentMimeType || got.mimeType) === "application/pdf" ? got.contentUri : undefined;
    // Forgetting the request also deletes the copy, so the screen clears it once the file is read.
    if (!pdf) { Sharing.clearSharedPayloads(); return "other"; }
    useSharedFile.setState({ uri: pdf });
    return "pdf";
  } catch (e) { friendlyError(e); try { Sharing.clearSharedPayloads(); } catch {} return null; } finally { busy = false; }
}
export const doneShared = () => { useSharedFile.setState({ uri: undefined }); try { Sharing.clearSharedPayloads(); } catch {} };
