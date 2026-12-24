import { QueryClientProvider } from "@tanstack/react-query";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { ActivityIndicator, LogBox, StyleSheet, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";

import { useBrowserAccessibility } from "@/src/a11y";
import { DemoBanner } from "@/src/components/demo-banner";
import { DesktopFrame } from "@/src/components/desktop";
import { ErrorBoundary } from "@/src/components/error-boundary";
import { useNotificationTaps } from "@/src/notifications";
import { queryClient } from "@/src/query-client";
import { useTheme } from "@/src/theme";

LogBox.ignoreAllLogs(true);

export default function RootLayout() {
  const { colors } = useTheme();
  useBrowserAccessibility();
  const [loaded] = useFonts({
    Lora: require("../assets/fonts/Lora.ttf"),
    "Lora-Italic": require("../assets/fonts/Lora-Italic.ttf"),
    DMSans: require("../assets/fonts/DMSans.ttf"),
  });

  return (
    <GestureHandlerRootView style={styles.root}>
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <KeyboardProvider>
            <StatusBar style="dark" />
            <DemoBanner />
            {loaded ? (
              <>
                <DesktopFrame>
                  <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.surface } }} />
                </DesktopFrame>
                <NotificationTaps />
              </>
            ) : (
              <View style={[styles.root, styles.center, { backgroundColor: colors.surface }]}>
                <ActivityIndicator color={colors.brandPrimary} />
              </View>
            )}
          </KeyboardProvider>
        </QueryClientProvider>
      </ErrorBoundary>
    </GestureHandlerRootView>
  );
}

// Toccando una notifica si apre la schermata giusta
function NotificationTaps() {
  useNotificationTaps();
  return null;
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { alignItems: "center", justifyContent: "center" },
});