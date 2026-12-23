import { requireOptionalNativeModule } from "expo-modules-core";

const native = requireOptionalNativeModule<{ setSmooth(on: boolean): void; rates(): number[]; saving(): boolean }>("KoshDisplay");

/** True: the screen's fastest rate (120 Hz where there is one). False: about 60, easier on the battery. */
export const setSmooth = (on: boolean) => { try { native?.setSmooth(on); } catch {} };
/** The fastest rate this screen has. */
export const topRate = () => { try { return native?.rates()[0] ?? 60; } catch { return 60; } };
/** The phone's battery saver is on. */
export const powerSaving = () => { try { return !!native?.saving(); } catch { return false; } };
