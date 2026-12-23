import { requireOptionalNativeModule } from "expo-modules-core";

/** What a widget button asked for. */
export type WidgetAction = "voice" | "write" | "scan" | "note" | "ask" | "askvoice" | "khata" | "wallet" | "notes" | "invest" | "diary";
export type WidgetKind = "bar" | "voice" | "square" | "ask" | "day" | "places" | "date" | "home";
const native = requireOptionalNativeModule<{ takeAction(): string | null; canPin(): boolean; pin(kind: string): boolean; setGlass(on: boolean): void }>("KoshWidget");

/** The button tapped on the home screen, once; null when there is none (or it is more than 5 minutes old). */
export const takeWidgetAction = () => { try { return (native?.takeAction() ?? null) as WidgetAction | null; } catch { return null; } };
export const canPinWidget = () => { try { return !!native?.canPin(); } catch { return false; } };
/** Asks Android to put a widget on the home screen. */
export const pinWidget = (kind: WidgetKind) => { try { return !!native?.pin(kind); } catch { return false; } };
/** Widgets follow the app: see-through glass, or solid classic. */
export const setWidgetGlass = (on: boolean) => { try { native?.setGlass(on); } catch {} };
