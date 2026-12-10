// native-adapter.js
// "The Sidecar Rule": Enhances the core game for Native without touching core files.
import {App} from '@capacitor/app';
import {Directory, Filesystem} from '@capacitor/filesystem';
import {Share} from '@capacitor/share';
import {StatusBar, Style} from '@capacitor/status-bar';
import {FirebaseAnalytics} from '@capacitor-firebase/analytics';
import {log} from './logger.js';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {state} from './state.js';
import {hooks} from './hooks.js';
import {getEffectiveChromeTheme, onChromeThemeChange} from './ui-theme.js';
import {handleMusicVisibility} from './audio.js';
import {setSfxBackgrounded} from './sfx.js';

function isNative() {
  return typeof Capacitor !== 'undefined' && Capacitor.isNativePlatform();
}
export {isNative as isNativePlatform};

let lastSharedCachePath = null;

// Shares a base64-encoded image through the native iOS/Android share sheet via
// @capacitor/filesystem (Cache) + @capacitor/share. Returns null outside
// Capacitor native apps (or if the plugin is unavailable) so callers fall back
// to Web Share / file download.
export async function shareNativePhoto(
  base64,
  {filename = 'chill-flight-photo.jpg', title = 'Chill Flight'} = {}
) {
  if (!isNative()) return null;
  const fsPlugin = Capacitor.Plugins?.Filesystem ?? Filesystem;
  const sharePlugin = Capacitor.Plugins?.Share ?? Share;
  if (!fsPlugin?.writeFile || !sharePlugin?.share) return null;

  try {
    if (lastSharedCachePath && lastSharedCachePath !== filename) {
      await fsPlugin
        .deleteFile({path: lastSharedCachePath, directory: Directory.Cache})
        .catch(() => {});
    }
    const {uri} = await fsPlugin.writeFile({
      path: filename,
      data: base64,
      directory: Directory.Cache,
    });
    lastSharedCachePath = filename;
    await sharePlugin.share({
      title,
      files: [uri],
      dialogTitle: title,
    });
    return {outcome: 'shared'};
  } catch (err) {
    const msg = String(err?.message || err || '').toLowerCase();
    if (
      err?.name === 'AbortError' ||
      msg.includes('cancel') ||
      msg.includes('dismiss')
    ) {
      return {outcome: 'cancelled'};
    }
    log.warn('[Native Share] Failed to share photo via Capacitor Share:', err);
    return null;
  }
}

// Graphics auto-detection: defaults to 'low' or 'mid', allowing the user
// to manually raise to 'high' or 'ultra' in settings if desired.
export async function detectGraphicsPreset() {
  const cores = navigator.hardwareConcurrency || 4;
  const memory = navigator.deviceMemory;
  const ua = navigator.userAgent || '';
  const isCoarsePointer =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(any-pointer: coarse)').matches;

  let nativePlatform = '';
  let nativeModel = '';
  if (isNative()) {
    try {
      if (Capacitor.Plugins && Capacitor.Plugins.Device) {
        const info = await Capacitor.Plugins.Device.getInfo();
        nativePlatform = info.platform || '';
        nativeModel = info.model || '';
      }
    } catch {
      log.warn(
        '[Graphics Auto-Detect] Device plugin failed; falling back to hardware heuristics.'
      );
    }
  }

  const {preset, context} = ChillFlightLogic.chooseAutoGraphicsPreset({
    cores,
    memory,
    ua,
    isCoarsePointer,
    isNative: isNative(),
    nativePlatform,
    nativeModel,
  });

  try {
    localStorage.setItem('chill_flight_graphics_autodetect_v', '2');
  } catch {
    /* ignore */
  }

  log.info(
    `[Graphics Auto-Detect] ${context}. Cores: ${cores}, RAM: ${memory ? `~${memory}GB` : 'Unknown'}. Chose preset: ${preset}`
  );
  return preset;
}

(function () {
  log.info('Native Adapter initialized');

  // 1. NATIVE PLATFORM ONLY

  if (isNative()) {
    const statusBarPlugin = Capacitor.Plugins?.StatusBar ?? StatusBar;
    const appPlugin = Capacitor.Plugins?.App ?? App;
    let lastStatusBarStyle = '';

    const syncNativeStatusBar = (force = false) => {
      if (!statusBarPlugin) return;
      // Style.Light = dark text for light backgrounds; Style.Dark = light text
      // for dark backgrounds.
      const nextStyle =
        getEffectiveChromeTheme() === 'light' ? Style.Light : Style.Dark;
      if (!force && nextStyle === lastStatusBarStyle) return;
      lastStatusBarStyle = nextStyle;
      statusBarPlugin.setStyle?.({style: nextStyle}).catch(() => {});
    };

    if (statusBarPlugin) {
      statusBarPlugin.setOverlaysWebView?.({overlay: true}).catch(() => {});
      if (Capacitor.getPlatform?.() === 'android') {
        statusBarPlugin
          .setBackgroundColor?.({color: '#00000000'})
          .catch(() => {});
      }
      syncNativeStatusBar(true);
      statusBarPlugin.show?.({animation: 'NONE'}).catch(() => {});
      onChromeThemeChange(() => syncNativeStatusBar());
    }

    // Hide App Store link on native
    const appStoreContainer = document.getElementById(
      'about-app-store-container'
    );
    if (appStoreContainer) {
      appStoreContainer.style.display = 'none';
    }

    // Register hardware/gesture Back and app lifecycle listeners directly on
    // @capacitor/app (Capacitor 8 does not depend on Cordova deviceready).
    if (appPlugin?.addListener) {
      appPlugin
        .addListener('backButton', () => {
          if (!hooks.navigateBack) {
            const loading = document.getElementById('loading-overlay');
            if (loading && loading.style.display !== 'none') {
              appPlugin.exitApp?.().catch(() => {});
            }
            return;
          }
          const outcome = hooks.navigateBack({source: 'native'});
          if (outcome === 'exit') {
            appPlugin.exitApp?.().catch(() => {});
          }
        })
        .catch(() => {});

      appPlugin
        .addListener('appStateChange', (appState) => {
          setSfxBackgrounded(!appState.isActive);
          handleMusicVisibility(!appState.isActive);
          if (appState.isActive) {
            syncNativeStatusBar(true);
            hooks.onForeground?.();
          } else {
            hooks.onBackground?.();
            if (
              typeof state.isPaused !== 'undefined' &&
              !state.isPaused &&
              hooks.togglePause
            ) {
              hooks.togglePause();
            }
          }
        })
        .catch(() => {});
    }
  }

  // Export a safe external link handler for Capacitor Apps
  window.openExternalLink = async function (url) {
    if (isNative() && Capacitor.Plugins.Browser) {
      await Capacitor.Plugins.Browser.open({url: url});
    } else {
      window.open(url, '_blank');
    }
  };

  // 2. WEB ANALYTICS
  // Dynamically inject Google Analytics for production web environments.
  // Local development, previews, and tests do not load analytics to avoid polluting metrics.
  // Native builds use the native Firebase Analytics bridge instead.
  if (!isNative()) {
    const isLocalHost =
      typeof window !== 'undefined' &&
      (['localhost', '127.0.0.1'].includes(window.location.hostname) ||
        window.location.hostname.startsWith('192.168.') ||
        window.location.hostname.startsWith('10.') ||
        window.location.hostname.endsWith('.local') ||
        window.location.protocol === 'file:');
    const isPreview = import.meta.env.VITE_PREVIEW === 'true';
    const forceAnalytics =
      typeof window !== 'undefined' &&
      (new URLSearchParams(window.location.search).has('analytics') ||
        new URLSearchParams(window.location.search).has('test_analytics'));

    if (
      (import.meta.env.PROD && !isLocalHost && !isPreview) ||
      forceAnalytics
    ) {
      log.info('Web environment detected. Initializing Google Analytics...');
      const script = document.createElement('script');
      script.async = true;
      script.src = 'https://www.googletagmanager.com/gtag/js?id=G-N6RGBLQCZ8';
      document.head.appendChild(script);

      window.dataLayer = window.dataLayer || [];
      function gtag() {
        window.dataLayer.push(arguments);
      }
      window.gtag = gtag;
      gtag('js', new Date());
      gtag('config', 'G-N6RGBLQCZ8');
    } else {
      log.info(
        'Local or preview environment detected. Google Analytics disabled.'
      );
      window.gtag = function () {};
    }
  } else {
    log.info('Native environment detected. Initializing Firebase Analytics...');
    // Expose a compatible window.gtag wrapper that forwards calls to native FirebaseAnalytics
    window.gtag = function (command, eventName, params) {
      if (command === 'event') {
        // setCurrentScreen logs its own screen_view, so don't log another
        if (
          eventName === 'screen_view' &&
          params?.screen_name &&
          FirebaseAnalytics?.setCurrentScreen
        ) {
          FirebaseAnalytics.setCurrentScreen({
            screenName: params.screen_name,
            screenClassOverride: params.screen_class || params.screen_name,
          }).catch(() => {});
          return;
        }
        if (FirebaseAnalytics) {
          FirebaseAnalytics.logEvent({
            name: eventName,
            params: params || {},
          }).catch((err) => {
            console.warn('⚠️ Native Analytics error logging event:', err);
          });
        }
      }
    };

    // Log app launch/init event and set initial screen
    setTimeout(() => {
      if (FirebaseAnalytics) {
        if (FirebaseAnalytics.setCurrentScreen) {
          FirebaseAnalytics.setCurrentScreen({
            screenName: 'splash',
            screenClassOverride: 'splash',
          }).catch(() => {});
        }
        FirebaseAnalytics.logEvent({
          name: 'app_launch',
          params: {platform: Capacitor.getPlatform()},
        }).catch((err) => {
          console.warn('⚠️ Native Analytics error logging app launch:', err);
        });
      }
    }, 1000);
  }
})();
