import React, { useRef, useState, useCallback, useEffect } from "react";
import {
  StyleSheet,
  View,
  Platform,
  BackHandler,
  Pressable,
  Text,
  ActivityIndicator,
  Image,
  PermissionsAndroid,
  AppState,
} from "react-native";
import { WebView, WebViewNavigation } from "react-native-webview";
import { Feather } from "@expo/vector-icons";
import { useFocusEffect } from "expo-router";
import Colors from "@/constants/colors";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import * as AppleAuthentication from "expo-apple-authentication";
import * as Notifications from "expo-notifications";
import * as Device from "expo-device";
import Constants from "expo-constants";
import Purchases, { LOG_LEVEL } from "react-native-purchases";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

const SITE_URL = "https://calisteniapremiada.com";
const theme = Colors.dark;
const AUTO_RETRY_DELAY = 5000;
const ANDROID_MAX_LOAD_MS = 4000;

const RC_IOS_KEY = (Constants.expoConfig?.extra as any)?.revenueCat?.iosKey as
  | string
  | undefined;
const RC_ANDROID_KEY = (Constants.expoConfig?.extra as any)?.revenueCat
  ?.androidKey as string | undefined;
const RC_ENTITLEMENT = "premium";

let rcConfigured = false;
function configureRevenueCat() {
  if (rcConfigured) return;
  if (Platform.OS === "web") return;
  try {
    if (__DEV__) {
      try {
        Purchases.setLogLevel(LOG_LEVEL.DEBUG);
      } catch {}
    }
    const apiKey = Platform.OS === "ios" ? RC_IOS_KEY : RC_ANDROID_KEY;
    if (apiKey) {
      Purchases.configure({ apiKey });
      rcConfigured = true;
    }
  } catch (e) {
    console.warn("[RC] configure failed", e);
  }
}

export default function HomeScreen() {
  const webViewRef = useRef<WebView>(null);
  const [canGoBack, setCanGoBack] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  const autoRetryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const maxLoadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const iosLoadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadingDone = useRef(false);
  const pushTokenRef = useRef<string | null>(null);

  const registerForPushNotifications = async () => {
    if (!Device.isDevice) {
      return;
    }
    if (Platform.OS === "android") {
      try {
        await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS as any
        );
        await Notifications.setNotificationChannelAsync("default", {
          name: "default",
          importance: Notifications.AndroidImportance.MAX,
          vibrationPattern: [0, 250, 250, 250],
        });
      } catch (e) {}
    }
    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;
    if (existingStatus !== "granted") {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }
    if (finalStatus !== "granted") {
      // Notify web app that permission was denied
      webViewRef.current?.injectJavaScript(`
        window.__pushPermissionDenied = true;
        if (typeof window.onPushPermissionResult === 'function') {
          window.onPushPermissionResult({ granted: false });
        }
        true;
      `);
      return;
    }
    try {
      const projectId = Constants.expoConfig?.extra?.eas?.projectId;
      const tokenData = await Notifications.getExpoPushTokenAsync(
        projectId ? { projectId } : undefined
      );
      const token = tokenData.data;
      pushTokenRef.current = token;
      injectPushToken();
    } catch (e) {
      // Notify web app of failure
      webViewRef.current?.injectJavaScript(`
        if (typeof window.onPushPermissionResult === 'function') {
          window.onPushPermissionResult({ granted: true, tokenError: true });
        }
        true;
      `);
    }
  };

  const injectPushToken = () => {
    const token = pushTokenRef.current;
    if (!token || !webViewRef.current) return;
    const script = `
      window.__nativePushToken = ${JSON.stringify(token)};
      if (typeof window.setNativePushToken === 'function') {
        window.setNativePushToken(${JSON.stringify(token)});
      }
      true;
    `;
    webViewRef.current.injectJavaScript(script);
  };

  const startAndroidMaxTimer = () => {
    if (maxLoadTimer.current) clearTimeout(maxLoadTimer.current);
    loadingDone.current = false;
    maxLoadTimer.current = setTimeout(() => {
      if (!loadingDone.current) {
        loadingDone.current = true;
        setIsLoading(false);
      }
    }, ANDROID_MAX_LOAD_MS);
  };

  useEffect(() => {
    if (Platform.OS === "android") {
      startAndroidMaxTimer();
    }
    configureRevenueCat();
    registerForPushNotifications();
    return () => {
      if (maxLoadTimer.current) clearTimeout(maxLoadTimer.current);
      if (iosLoadTimer.current) clearTimeout(iosLoadTimer.current);
      if (autoRetryTimer.current) clearTimeout(autoRetryTimer.current);
    };
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active" && pushTokenRef.current && webViewRef.current) {
        webViewRef.current.injectJavaScript(
          `window.setNativePushToken && window.setNativePushToken(${JSON.stringify(pushTokenRef.current)}); true;`
        );
      }
    });
    return () => sub.remove();
  }, []);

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
      const subscription = BackHandler.addEventListener("hardwareBackPress", onBackPress);
      return () => subscription.remove();
    }, [canGoBack])
  );

  const silentReload = () => {
    if (autoRetryTimer.current) clearTimeout(autoRetryTimer.current);
    loadingDone.current = false;
    setHasError(false);
    if (Platform.OS === "android") {
      startAndroidMaxTimer();
    }
    webViewRef.current?.reload();
  };

  const scheduleAutoRetry = () => {
    if (autoRetryTimer.current) clearTimeout(autoRetryTimer.current);
    autoRetryTimer.current = setTimeout(() => {
      silentReload();
    }, AUTO_RETRY_DELAY);
  };

  const handleNavigationStateChange = (navState: WebViewNavigation) => {
    setCanGoBack(navState.canGoBack);
  };

  const handleLoadStart = () => {
    setHasError(false);
    if (Platform.OS === "ios" && !loadingDone.current) {
      if (iosLoadTimer.current) clearTimeout(iosLoadTimer.current);
      iosLoadTimer.current = setTimeout(() => {
        setIsLoading(false);
        setHasError(true);
        scheduleAutoRetry();
      }, 20000);
    }
  };

  const finishLoading = () => {
    loadingDone.current = true;
    setIsLoading(false);
    setHasError(false);
    setRetryCount(0);
    if (maxLoadTimer.current) clearTimeout(maxLoadTimer.current);
    if (iosLoadTimer.current) clearTimeout(iosLoadTimer.current);
    if (autoRetryTimer.current) clearTimeout(autoRetryTimer.current);
  };

  const handleLoadEnd = () => {
    finishLoading();
    injectPushToken();
  };
  const handleLoad = () => finishLoading();

  const handleLoadProgress = ({
    nativeEvent,
  }: {
    nativeEvent: { progress: number };
  }) => {
    if (nativeEvent.progress >= 1) finishLoading();
  };

  const handleError = (syntheticEvent: any) => {
    const { nativeEvent } = syntheticEvent;
    console.warn("[WebView] onError:", JSON.stringify(nativeEvent));
    if (maxLoadTimer.current) clearTimeout(maxLoadTimer.current);
    if (iosLoadTimer.current) clearTimeout(iosLoadTimer.current);
    setIsLoading(false);
    setHasError(true);
    scheduleAutoRetry();
  };

  const handleHttpError = (syntheticEvent: any) => {
    const { nativeEvent } = syntheticEvent;
    console.warn("[WebView] onHttpError:", nativeEvent.statusCode, nativeEvent.url);
    if (nativeEvent.statusCode >= 500) {
      if (maxLoadTimer.current) clearTimeout(maxLoadTimer.current);
      if (iosLoadTimer.current) clearTimeout(iosLoadTimer.current);
      setIsLoading(false);
      setHasError(true);
      scheduleAutoRetry();
    }
  };

  const handleMessage = async (event: any) => {
    const raw = event.nativeEvent.data;
    if (raw === "REQUEST_NOTIFICATIONS") {
      registerForPushNotifications();
      return;
    }
    try {
      const data = JSON.parse(raw);
      if (data.type === "GOOGLE_LOGIN_REQUEST") {
        const redirectScheme = "calisteniapremiada";
        const authUrl = `https://calisteniapremiada.com/api/auth/google/xiaomi/start?redirectScheme=${redirectScheme}`;
        const result = await WebBrowser.openAuthSessionAsync(authUrl, `${redirectScheme}://`);
        if (result.type === "success" && result.url) {
          const parsed = Linking.parse(result.url);
          const token = parsed.queryParams?.token as string | undefined;
          const udata = parsed.queryParams?.udata as string | undefined;
          if (token) {
            const callbackPath = `/auth-callback?token=${encodeURIComponent(token)}${udata ? `&udata=${encodeURIComponent(udata)}` : ""}`;
            webViewRef.current?.injectJavaScript(`
              window.location.href = ${JSON.stringify(callbackPath)};
              true;
            `);
          }
        }
        return;
      }
      if (data.type === "REQUEST_FCM_TOKEN") {
        const sendFCMToken = (token: string) => {
          const isExpo = token.startsWith("ExponentPushToken") || token.startsWith("ExpoPushToken");
          const payload = JSON.stringify({ type: isExpo ? "EXPO_PUSH_TOKEN" : "FCM_TOKEN", token });
          webViewRef.current?.injectJavaScript(`
            window.dispatchEvent(new MessageEvent('message', {
              data: ${JSON.stringify(payload)}
            }));
            true;
          `);
        };
        if (pushTokenRef.current) {
          sendFCMToken(pushTokenRef.current);
        } else {
          registerForPushNotifications().then(() => {
            if (pushTokenRef.current) sendFCMToken(pushTokenRef.current);
          });
        }
        return;
      }
      if (
        data.type === "REQUEST_NOTIFICATION_PERMISSION" ||
        data.type === "REQUEST_NOTIFICATIONS"
      ) {
        const { idToken, apiUrl } = data;
        if (idToken && apiUrl) {
          // Chamar backend diretamente via HTTP (resolve Xiaomi MIUI)
          (async () => {
            try {
              if (!Device.isDevice) return;
              if (Platform.OS === "android") {
                try {
                  await PermissionsAndroid.request(
                    PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS as any
                  );
                  await Notifications.setNotificationChannelAsync("default", {
                    name: "default",
                    importance: Notifications.AndroidImportance.MAX,
                    vibrationPattern: [0, 250, 250, 250],
                  });
                } catch (e) {}
              }
              const { status } = await Notifications.requestPermissionsAsync();
              if (status !== "granted") return;
              const projectId = Constants.expoConfig?.extra?.eas?.projectId;
              const tokenData = await Notifications.getExpoPushTokenAsync(
                projectId ? { projectId } : undefined
              );
              const expoPushToken = tokenData.data;
              pushTokenRef.current = expoPushToken;
              // HTTP direto ao backend
              try {
                await fetch(`${apiUrl}/push-token`, {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${idToken}`,
                  },
                  body: JSON.stringify({ token: expoPushToken }),
                });
              } catch (fetchErr) {}
              // Fallback via injectJavaScript
              webViewRef.current?.injectJavaScript(
                `window.setNativePushToken && window.setNativePushToken(${JSON.stringify(expoPushToken)}); true;`
              );
            } catch (err) {}
          })();
        } else {
          registerForPushNotifications();
        }
        return;
      }
      if (data.type === "openExternalURL" && data.url) {
        Linking.openURL(data.url);
        return;
      }
      if (data.type === "OPEN_SETTINGS") {
        Linking.openSettings();
        return;
      }
      if (data.type === "REQUEST_APPLE_SIGN_IN" || data.type === "appleSignIn") {
        handleAppleSignIn();
        return;
      }
      if (data.type === "userLoggedIn" && data.uid) {
        configureRevenueCat();
        Purchases.logIn(String(data.uid)).catch((e) =>
          console.warn("[RC] logIn failed", e)
        );
        return;
      }
      if (data.type === "userLoggedOut") {
        Purchases.logOut().catch(() => {});
        return;
      }
      if (data.type === "showPaywall") {
        handleShowPaywall(data);
        return;
      }
      if (data.type === "restorePurchases") {
        handleRestorePurchases(data);
        return;
      }
      if (data.type === "getCustomerInfo") {
        handleGetCustomerInfo(data);
        return;
      }
    } catch (e) {}
    console.log("[WebView][JS]", raw);
  };

  const injectJS = (jsCode: string) => {
    webViewRef.current?.injectJavaScript(
      `(function(){try{${jsCode}}catch(e){console.error(e);}true;})();`
    );
  };

  const handleShowPaywall = async (msg: any) => {
    try {
      configureRevenueCat();
      if (msg.uid) {
        try {
          await Purchases.logIn(String(msg.uid));
        } catch {}
      }
      if (msg.email) {
        try {
          await Purchases.setEmail(String(msg.email));
        } catch {}
      }
      const offerings = await Purchases.getOfferings();
      const monthlyPackage = offerings.current?.monthly;
      if (!monthlyPackage) {
        injectJS(
          `window.__nativePurchaseResult && window.__nativePurchaseResult({ success: false, error: 'Nenhum pacote disponível' });`
        );
        return;
      }
      const { customerInfo, productIdentifier } =
        await Purchases.purchasePackage(monthlyPackage);
      const isPremium =
        customerInfo.entitlements.active[RC_ENTITLEMENT] != null;
      injectJS(
        `window.__nativePurchaseResult && window.__nativePurchaseResult(${JSON.stringify(
          {
            success: isPremium,
            productId: productIdentifier,
            customerInfo: { entitlements: customerInfo.entitlements.active },
          }
        )});`
      );
    } catch (err: any) {
      const isCancel =
        err?.userCancelled || /cancel/i.test(err?.message || "");
      injectJS(
        `window.__nativePurchaseResult && window.__nativePurchaseResult(${JSON.stringify(
          {
            success: false,
            error: isCancel
              ? "Compra cancelada pelo usuário"
              : err?.message || "Erro desconhecido",
          }
        )});`
      );
    }
  };

  const handleRestorePurchases = async (msg: any) => {
    try {
      configureRevenueCat();
      if (msg.uid) {
        try {
          await Purchases.logIn(String(msg.uid));
        } catch {}
      }
      const customerInfo = await Purchases.restorePurchases();
      const isPremium =
        customerInfo.entitlements.active[RC_ENTITLEMENT] != null;
      injectJS(
        `window.__nativeRestoreResult && window.__nativeRestoreResult(${JSON.stringify(
          {
            success: isPremium,
            customerInfo: { entitlements: customerInfo.entitlements.active },
          }
        )});`
      );
    } catch (err: any) {
      injectJS(
        `window.__nativeRestoreResult && window.__nativeRestoreResult(${JSON.stringify(
          {
            success: false,
            error: err?.message || "Erro ao restaurar",
          }
        )});`
      );
    }
  };

  const handleGetCustomerInfo = async (msg: any) => {
    try {
      configureRevenueCat();
      if (msg.uid) {
        try {
          await Purchases.logIn(String(msg.uid));
        } catch {}
      }
      const customerInfo = await Purchases.getCustomerInfo();
      injectJS(
        `window.__nativeCustomerInfo && window.__nativeCustomerInfo(${JSON.stringify(
          { entitlements: customerInfo.entitlements.active }
        )});`
      );
    } catch (err: any) {
      injectJS(
        `window.__nativeCustomerInfo && window.__nativeCustomerInfo(${JSON.stringify(
          { error: err?.message }
        )});`
      );
    }
  };

  const handleAppleSignIn = async () => {
    if (Platform.OS !== "ios") return;
    try {
      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
        ],
      });
      const payload = JSON.stringify({
        identityToken: credential.identityToken,
        fullName: credential.fullName,
      });
      const script = `
        if (window.__appleSignInResolve) {
          window.__appleSignInResolve(${payload});
        }
        if (typeof window.handleAppleSignInCredential === 'function') {
          window.handleAppleSignInCredential(${JSON.stringify({
            identityToken: credential.identityToken,
            authorizationCode: credential.authorizationCode,
            user: credential.user,
            email: credential.email,
            fullName: credential.fullName,
          })});
        }
        true;
      `;
      webViewRef.current?.injectJavaScript(script);
    } catch (e: any) {
      if (e.code !== "ERR_REQUEST_CANCELED") {
        const script = `
          if (window.__appleSignInResolve) { window.__appleSignInResolve(null); }
          if (typeof window.handleAppleSignInError === 'function') {
            window.handleAppleSignInError(${JSON.stringify(e.message)});
          }
          true;
        `;
        webViewRef.current?.injectJavaScript(script);
      }
    }
  };

  const handlePermissionRequest = (request: any) => {
    request.grant(request.resources);
  };

  const handleReload = () => {
    if (autoRetryTimer.current) clearTimeout(autoRetryTimer.current);
    if (iosLoadTimer.current) clearTimeout(iosLoadTimer.current);
    loadingDone.current = false;
    setHasError(false);
    setIsLoading(true);
    setRetryCount((c) => c + 1);
    if (Platform.OS === "android") {
      startAndroidMaxTimer();
    }
    webViewRef.current?.reload();
  };

  return (
    <View style={styles.container}>
      {isLoading && !hasError && (
        <View style={styles.loadingOverlay}>
          <View style={styles.loaderContainer}>
            <View style={styles.logoMark}>
              <Image
                source={require("../assets/images/loading-logo.png")}
                style={{ width: 160, height: 160, borderRadius: 32 }}
                resizeMode="cover"
              />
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
                {
                  opacity: pressed ? 0.8 : 1,
                  transform: [{ scale: pressed ? 0.97 : 1 }],
                },
              ]}
            >
              <Feather name="refresh-cw" size={16} color="#0A0A0A" />
              <Text style={styles.retryButtonText}>Tentar novamente</Text>
            </Pressable>
            {retryCount > 0 && (
              <Text style={styles.retryHint}>
                Tentativa {retryCount} • Reconectando automaticamente...
              </Text>
            )}
          </View>
        </View>
      )}

      <View
        style={[
          styles.webViewContainer,
          { display: hasError ? "none" : "flex" },
        ]}
      >
        <View style={{ flex: 1 }}>
          <WebView
            ref={webViewRef}
            source={{ uri: SITE_URL }}
            style={styles.webView}
            onNavigationStateChange={handleNavigationStateChange}
            onLoadStart={handleLoadStart}
            onLoad={handleLoad}
            onLoadEnd={handleLoadEnd}
            onLoadProgress={handleLoadProgress}
            onError={handleError}
            onHttpError={handleHttpError}
            onMessage={handleMessage}
            onPermissionRequest={handlePermissionRequest}
            javaScriptEnabled={true}
            domStorageEnabled={true}
            geolocationEnabled={true}
            sharedCookiesEnabled={true}
            thirdPartyCookiesEnabled={true}
            allowsBackForwardNavigationGestures={true}
            allowsInlineMediaPlayback={true}
            mediaPlaybackRequiresUserAction={false}
            mediaCapturePermissionGrantType="grant"
            startInLoadingState={false}
            androidLayerType="hardware"
            setSupportMultipleWindows={false}
            originWhitelist={["*"]}
            mixedContentMode="always"
            allowUniversalAccessFromFileURLs={true}
            cacheEnabled={true}
            cacheMode="LOAD_DEFAULT"
            injectedJavaScript={`
              (function() {
                window.onerror = function(msg, src, line, col, err) {
                  try { window.ReactNativeWebView.postMessage('ERROR:' + msg + ' at ' + src + ':' + line); } catch(e) {}
                };

                // Flag para o site saber que está dentro do app nativo
                window.__isNativeApp = true;
                window.__isAndroid = ${Platform.OS === "android"};
                window.__isIOS = ${Platform.OS === "ios"};

                // Override Notification API — SEMPRE no WebView nativo (push é tratado via FCM/Expo, não Web Push)
                (function() {
                  var notifRequestPermission = function() {
                    try { window.ReactNativeWebView.postMessage('REQUEST_NOTIFICATIONS'); } catch(e) {}
                    return Promise.resolve('granted');
                  };

                  // Criar ou sobrescrever Notification completamente
                  try {
                    var FakeNotification = function(title, options) {};
                    FakeNotification.requestPermission = notifRequestPermission;
                    FakeNotification.permission = 'granted';
                    Object.defineProperty(FakeNotification, 'permission', {
                      get: function() { return 'granted'; },
                      configurable: true,
                      enumerable: true
                    });
                    window.Notification = FakeNotification;
                  } catch(e) {
                    // Fallback: tentar sobrescrever propriedades individualmente
                    if (typeof window.Notification !== 'undefined') {
                      try {
                        Object.defineProperty(window.Notification, 'permission', {
                          get: function() { return 'granted'; },
                          configurable: true
                        });
                      } catch(e2) {}
                      window.Notification.requestPermission = notifRequestPermission;
                    }
                  }

                  // Interceptar também via ServiceWorker pushManager (alguns sites usam isso)
                  if (navigator.serviceWorker && navigator.serviceWorker.ready) {
                    navigator.serviceWorker.ready.then(function(reg) {
                      if (reg.pushManager) {
                        var origSubscribe = reg.pushManager.subscribe;
                        reg.pushManager.subscribe = function() {
                          window.ReactNativeWebView.postMessage('REQUEST_NOTIFICATIONS');
                          return Promise.resolve({ endpoint: 'native-app', toJSON: function() { return {}; } });
                        };
                      }
                    }).catch(function(){});
                  }
                })();

                // Função global que o site pode chamar diretamente
                window.requestNativeNotifications = function(options) {
                  if (options && options.idToken && options.apiUrl) {
                    window.ReactNativeWebView.postMessage(JSON.stringify({
                      type: 'REQUEST_NOTIFICATION_PERMISSION',
                      idToken: options.idToken,
                      apiUrl: options.apiUrl
                    }));
                  } else {
                    window.ReactNativeWebView.postMessage('REQUEST_NOTIFICATIONS');
                  }
                };

                function hidePWAPrompts() {
                  var selectors = [
                    '[class*="install"]','[class*="pwa"]','[class*="add-to-home"]',
                    '[id*="install"]','[id*="pwa"]','[id*="add-to-home"]',
                    '[class*="banner"]','[class*="prompt"]'
                  ];
                  selectors.forEach(function(sel) {
                    try {
                      document.querySelectorAll(sel).forEach(function(el) {
                        var text = (el.innerText || '').toLowerCase();
                        if (text.includes('instalar') || text.includes('install') || text.includes('adicionar') || text.includes('add to home')) {
                          el.style.display = 'none';
                        }
                      });
                    } catch(e) {}
                  });
                }
                hidePWAPrompts();
                window.addEventListener('beforeinstallprompt', function(e) { e.preventDefault(); });
                var observer = new MutationObserver(hidePWAPrompts);
                observer.observe(document.body, { childList: true, subtree: true });
              })();
              true;
            `}
            userAgent={
              Platform.OS === "ios"
                ? "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
                : "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36"
            }
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#0A0A0A",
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
    borderRadius: 18,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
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
  retryHint: {
    fontSize: 12,
    color: "rgba(255,255,255,0.3)",
    fontFamily: "Inter_400Regular",
    textAlign: "center",
  },
});
