import { requireNativeViewManager, requireOptionalNativeModule } from "expo-modules-core";
import type { ComponentType, ReactNode } from "react";
import { Platform, View, type StyleProp, type ViewStyle } from "react-native";

type Props = { children?: ReactNode; style?: StyleProp<ViewStyle>; pointerEvents?: "none"; radius: number; light: number; /** [id, x, y]: a new id sends a wave from that point. */ wave?: number[] };

/** Android 13 and newer can bend what is behind the glass. */
export const canBend = Platform.OS === "android" && Number(Platform.Version) >= 33 && !!requireOptionalNativeModule("KoshDisplay");
const Native: ComponentType<Props> | null = canBend ? requireNativeViewManager("KoshDisplay") : null;

/** Bends its child like a drop of water (LensView.kt). Elsewhere it is a plain view. */
export const Lens = ({ radius, light, wave, ...rest }: Props) => (Native ? <Native radius={radius} light={light} wave={wave} {...rest} /> : <View {...rest} />);
