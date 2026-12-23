import { requireOptionalNativeModule } from "expo-modules-core";

/** An app that may read and press the screen (Accessibility). */
export type Reader = { id: string; name: string };
const native = requireOptionalNativeModule<{ setSmooth(on: boolean): void; setSecure(on: boolean): void; readers(): Reader[]; rates(): number[]; saving(): boolean }>("KoshDisplay");

/** True: the screen's fastest rate (120 Hz where there is one). False: about 60, easier on the battery. */
export const setSmooth = (on: boolean) => { try { native?.setSmooth(on); } catch {} };
/** The fastest rate this screen has. */
export const topRate = () => { try { return native?.rates()[0] ?? 60; } catch { return 60; } };
/** The phone's battery saver is on. */
export const powerSaving = () => { try { return !!native?.saving(); } catch { return false; } };
/** Blocks screenshots, screen recording and the recent-apps picture, also after Android remakes the window. */
export const setSecure = (on: boolean) => { native?.setSecure(on); };
/** Apps, other than the phone's own, that may read and press this screen right now. */
export const screenReaders = (): Reader[] => { try { return native?.readers() ?? []; } catch { return []; } };
