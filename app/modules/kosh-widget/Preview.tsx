import { requireNativeViewManager, requireOptionalNativeModule } from "expo-modules-core";
import type { ComponentType } from "react";
import type { ViewProps } from "react-native";
import type { WidgetKind } from "./index";

const Native: ComponentType<ViewProps & { kind: WidgetKind }> | null = requireOptionalNativeModule("KoshWidget") ? requireNativeViewManager("KoshWidget") : null;

/** The real widget, drawn in place (Widgets.kt), in the look chosen in Settings. */
export const WidgetPreview = (p: ViewProps & { kind: WidgetKind }) => (Native ? <Native {...p} /> : null);
