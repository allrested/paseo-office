import type { ViewStyle } from "react-native";

// react-native-web gives a disabled Pressable no pointer events, which would hide the cursor, and
// React Native's types know no "not-allowed". A phone ignores both.
export const NOT_ALLOWED = { pointerEvents: "auto", cursor: "not-allowed" } as unknown as ViewStyle;
