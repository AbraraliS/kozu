import { requireNativeViewManager, requireOptionalNativeModule } from "expo-modules-core";
import type { ComponentType } from "react";
import { Platform, View, type ViewProps } from "react-native";

const native = Platform.OS === "android" ? requireOptionalNativeModule<{ holdPages?(): void }>("KoshDisplay") : null;
const Native: ComponentType<ViewProps> = native?.holdPages ? requireNativeViewManager("KoshDisplay") : View;

/** Pages inside spring back from their ends (BounceView.kt), in place of Android's stretch. */
export const Bounce = (p: ViewProps) => <Native {...p} />;
/** A menu opened under a finger that is still down: pages stay put until it lifts. */
export const holdPages = () => { try { native?.holdPages?.(); } catch {} };
