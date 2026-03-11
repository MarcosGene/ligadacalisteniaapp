import React, { useRef, useState, useCallback } from "react";
import {
  StyleSheet,
  View,
  Platform,
  BackHandler,
  Pressable,
  Text,
  ActivityIndicator,
  Animated,
} from "react-native";
import { WebView, WebViewNavigation } from "react-native-webview";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import { useFocusEffect } from "expo-router";
import Colors from "@/constants/colors";

const SITE_URL = "https://calistenapremiada.com";
const theme = Colors.dark;

export default function HomeScreen() {
  const webViewRef = useRef<WebView>(null);
  const insets = useSafeAreaInsets();
  const [canGoBack, setCanGoBack] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [currentUrl, setCurrentUrl] = useState(SITE_URL);
  const fadeAnim = useRef(new Animated.Value(0)).current;

  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== "android") return;

      const onBackPress = () => {
        if (canGoBack && webViewRef.current) {
          webViewRef.current.goBack();
          return true;
        }
        return false;
      };

      const subscription = BackHandler.addEventListener(
        "hardwareBackPress",
        onBackPress
      );
      return () => subscription.remove();
    }, [canGoBack])
  );

  const handleNavigationStateChange = (navState: WebViewNavigation) => {
    setCanGoBack(navState.canGoBack);
    setCurrentUrl(navState.url);
  };

  const handleLoadStart = () => {
    setIsLoading(true);
    setHasError(false);
    Animated.timing(fadeAnim, {
      toValue: 0,
      duration: 150,
      useNativeDriver: true,
    }).start();
  };

  const handleLoadEnd = () => {
    setIsLoading(false);
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: 300,
      useNativeDriver: true,
    }).start();
  };

  const handleError = () => {
    setIsLoading(false);
    setHasError(true);
  };

  const handleReload = () => {
    setHasError(false);
    setIsLoading(true);
    webViewRef.current?.reload();
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {Platform.OS === "android" && canGoBack && (
        <View
          style={[
            styles.androidHeader,
            {
              paddingTop: insets.top,
              backgroundColor: theme.background,
            },
          ]}
        >
          <Pressable
            onPress={() => webViewRef.current?.goBack()}
            style={({ pressed }) => [
              styles.backButton,
              { opacity: pressed ? 0.6 : 1 },
            ]}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Feather name="arrow-left" size={22} color={theme.text} />
          </Pressable>
        </View>
      )}

      {isLoading && !hasError && (
        <View style={styles.loadingOverlay}>
          <View style={styles.loaderContainer}>
            <View style={styles.logoMark}>
              <Feather name="award" size={36} color={theme.gold} />
            </View>
            <ActivityIndicator
              size="large"
              color={theme.gold}
              style={{ marginTop: 24 }}
            />
            <Text style={styles.loadingText}>Carregando...</Text>
          </View>
        </View>
      )}

      {hasError && (
        <View style={styles.errorContainer}>
          <View style={styles.errorContent}>
            <View style={styles.errorIcon}>
              <Feather name="wifi-off" size={40} color={theme.gold} />
            </View>
            <Text style={styles.errorTitle}>Sem conexão</Text>
            <Text style={styles.errorMessage}>
              Verifique sua conexão com a internet e tente novamente.
            </Text>
            <Pressable
              onPress={handleReload}
              style={({ pressed }) => [
                styles.retryButton,
                { opacity: pressed ? 0.8 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] },
              ]}
            >
              <Feather name="refresh-cw" size={16} color="#0A0A0A" />
              <Text style={styles.retryButtonText}>Tentar novamente</Text>
            </Pressable>
          </View>
        </View>
      )}

      {!hasError && (
        <Animated.View style={[styles.webViewContainer, { opacity: fadeAnim }]}>
          <WebView
            ref={webViewRef}
            source={{ uri: SITE_URL }}
            style={styles.webView}
            onNavigationStateChange={handleNavigationStateChange}
            onLoadStart={handleLoadStart}
            onLoadEnd={handleLoadEnd}
            onError={handleError}
            onHttpError={handleError}
            javaScriptEnabled={true}
            domStorageEnabled={true}
            allowsBackForwardNavigationGestures={true}
            allowsInlineMediaPlayback={true}
            mediaPlaybackRequiresUserAction={false}
            startInLoadingState={false}
            renderToHardwareTextureAndroid={true}
            androidLayerType="hardware"
            setSupportMultipleWindows={false}
            userAgent={
              Platform.OS === "ios"
                ? "Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1"
                : "Mozilla/5.0 (Linux; Android 12; Pixel 6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/107.0.0.0 Mobile Safari/537.36"
            }
          />
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  androidHeader: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,255,255,0.08)",
  },
  backButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 22,
  },
  webViewContainer: {
    flex: 1,
  },
  webView: {
    flex: 1,
    backgroundColor: "#0A0A0A",
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "#0A0A0A",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 10,
  },
  loaderContainer: {
    alignItems: "center",
    justifyContent: "center",
  },
  logoMark: {
    width: 80,
    height: 80,
    borderRadius: 20,
    backgroundColor: "rgba(212, 168, 67, 0.12)",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(212, 168, 67, 0.3)",
  },
  loadingText: {
    marginTop: 16,
    fontSize: 14,
    color: "rgba(255,255,255,0.5)",
    fontFamily: "Inter_400Regular",
    letterSpacing: 0.5,
  },
  errorContainer: {
    flex: 1,
    backgroundColor: "#0A0A0A",
    alignItems: "center",
    justifyContent: "center",
    padding: 32,
  },
  errorContent: {
    alignItems: "center",
    maxWidth: 300,
    gap: 16,
  },
  errorIcon: {
    width: 88,
    height: 88,
    borderRadius: 24,
    backgroundColor: "rgba(212, 168, 67, 0.1)",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(212, 168, 67, 0.25)",
    marginBottom: 8,
  },
  errorTitle: {
    fontSize: 22,
    fontWeight: "700",
    color: "#FFFFFF",
    fontFamily: "Inter_700Bold",
    textAlign: "center",
  },
  errorMessage: {
    fontSize: 15,
    color: "rgba(255,255,255,0.55)",
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    lineHeight: 22,
  },
  retryButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#D4A843",
    paddingHorizontal: 28,
    paddingVertical: 14,
    borderRadius: 14,
    marginTop: 8,
  },
  retryButtonText: {
    fontSize: 15,
    fontWeight: "600",
    color: "#0A0A0A",
    fontFamily: "Inter_600SemiBold",
  },
});
