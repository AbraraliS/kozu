import { requireOptionalNativeModule } from "expo-modules-core";

type Sms = { _id: string; address: string; body: string; date: number };
export type Notice = { app: string; title: string; text: string; at: number };
const native = requireOptionalNativeModule<{
  list(since: number, max: number): Promise<Sms[]>; setAlerts?(on: boolean): void;
  noticeAccess?(): boolean; openNoticeAccess?(): boolean; payApps?(): Promise<{ id: string; name: string }[]>;
  setNoticeApps?(ids: string[]): Promise<void>; notices?(): Promise<Notice[]>; clearNotices?(upTo: number): Promise<void>;
}>("KoshSms");

/** Inbox SMS since a time (ms), oldest first. Empty on platforms without the module. */
export function listSms(since: number, max = 500): Promise<Sms[]> {
  return native ? native.list(since, max) : Promise.resolve([]);
}

/** Turn the closed-app alert for new bank messages on or off (older builds without it ignore this). */
export function setSmsAlerts(on: boolean) {
  try { native?.setAlerts?.(on); } catch {}
}

// Payment app notifications (Google Pay, BHIM, bank apps). Older builds have none of these.
export const noticesSupported = () => !!native?.notices;
export const noticeAccess = () => { try { return !!native?.noticeAccess?.(); } catch { return false; } };
export const openNoticeAccess = () => { try { return !!native?.openNoticeAccess?.(); } catch { return false; } };
export const payApps = async () => (await native?.payApps?.()) || [];
export const setNoticeApps = async (ids: string[]) => { await native?.setNoticeApps?.(ids); };
export const listNotices = async (): Promise<Notice[]> => (await native?.notices?.()) || [];
export const clearNotices = async (upTo: number) => { await native?.clearNotices?.(upTo); };
