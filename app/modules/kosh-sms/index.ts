import { requireOptionalNativeModule } from "expo-modules-core";

type Sms = { _id: string; address: string; body: string; date: number };
const native = requireOptionalNativeModule<{ list(since: number, max: number): Promise<Sms[]>; setAlerts?(on: boolean): void }>("KoshSms");

/** Inbox SMS since a time (ms), newest first. Empty on platforms without the module. */
export function listSms(since: number, max = 500): Promise<Sms[]> {
  return native ? native.list(since, max) : Promise.resolve([]);
}

/** Turn the closed-app alert for new bank messages on or off (older builds without it ignore this). */
export function setSmsAlerts(on: boolean) {
  try { native?.setAlerts?.(on); } catch {}
}
