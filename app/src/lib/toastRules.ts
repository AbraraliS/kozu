// How long a toast stays and what happens when a new one arrives while one shows. Pure, so it is tested.

export type ToastInfo = { text: string; error?: boolean; action?: unknown };

/** Info goes after 2.5 s; errors and toasts with an action (Undo) stay 5 s so there is time to read or tap. */
export function toastMs(t: ToastInfo, ms?: number): number {
  if (ms && ms > 0) return ms;
  return t.error || t.action ? 5000 : 2500;
}

/** What to do with a new toast:
 *  - "refresh": the same text is showing; keep it and restart its time (no flicker, no pile-up).
 *  - "queue": a plain note must not push away an Undo or an error; it waits its turn (only the last one waits).
 *  - "replace": show the new one now. */
export function decideToast(current: ToastInfo | null, next: ToastInfo): "refresh" | "queue" | "replace" {
  if (!current) return "replace";
  if (current.text === next.text && !!current.error === !!next.error) return "refresh";
  if ((current.action || current.error) && !next.action && !next.error) return "queue";
  return "replace";
}
