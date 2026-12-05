// App entry: expo-router's app ("main"), plus "KozuFill", the window Android opens to fill or save a password
// in another app (modules/kosh-autofill, KozuFillActivity).
import "expo-router/entry";
import { AppRegistry } from "react-native";
import FillRoot from "./src/features/autofill/FillRoot";

AppRegistry.registerComponent("KozuFill", () => FillRoot);
