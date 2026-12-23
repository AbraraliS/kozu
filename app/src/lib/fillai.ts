// Fill a form from words: the phone reads first, and Kozu AI (when connected) is asked only if something needed is missing.
import { create } from "zustand";
import { chatRetry, extractJson, type AiConfig } from "./ai";
import { cleanForm, formPrompt, mergeForm, missing, readForm, type Form, type FormKind } from "./fill";
import { today, type Account } from "./money";
import { redact } from "./redact";

/** A filled form on its way to its screen. Kept in memory only and taken once. */
export const useFill = create<{ form?: Form; text?: string; set(form: Form, text: string): void; take(kind: FormKind): { form: Form; text: string } | undefined }>((set, get) => ({
  set: (form, text) => set({ form, text }),
  take: (kind) => {
    const { form, text } = get();
    if (!form || form.kind !== kind) return undefined;
    set({ form: undefined, text: undefined });
    return { form, text: text || "" };
  },
}));

export async function fillForm(cfg: AiConfig | null | undefined, kind: FormKind, text: string, accounts: Account[], signal?: AbortSignal): Promise<{ form: Form; failed?: boolean }> {
  const day = today();
  const quick = readForm(kind, text, day, accounts);
  if (!cfg || !missing(quick).length) return { form: quick };
  try {
    // Numbers that identify a person or an account are masked for every server here, the owner's own too.
    const reply = await chatRetry(cfg, [{ role: "system", content: formPrompt(kind, day) }, { role: "user", content: redact(text).slice(0, 2000) }], { json: true, maxTokens: 400, signal });
    return { form: mergeForm(quick, cleanForm(kind, extractJson(reply))) };
  } catch { return { form: quick, failed: true }; }
}
