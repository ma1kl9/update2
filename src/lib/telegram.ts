interface TelegramSafeAreaInset {
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
}

interface TelegramWebApp {
  initData: string;
  version?: string;
  isExpanded?: boolean;
  isFullscreen?: boolean;
  safeAreaInset?: TelegramSafeAreaInset;
  contentSafeAreaInset?: TelegramSafeAreaInset;
  initDataUnsafe?: {
    user?: {
      id: number;
      first_name?: string;
      username?: string;
    };
  };
  ready: () => void;
  expand: () => void;
  requestFullscreen?: () => void;
  exitFullscreen?: () => void;
  disableVerticalSwipes?: () => void;
  enableVerticalSwipes?: () => void;
  isVersionAtLeast?: (version: string) => boolean;
  onEvent?: (eventType: string, callback: () => void) => void;
  offEvent?: (eventType: string, callback: () => void) => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  HapticFeedback?: {
    impactOccurred: (style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft') => void;
    notificationOccurred: (type: 'error' | 'success' | 'warning') => void;
  };
  BackButton?: {
    show: () => void;
    hide: () => void;
    onClick: (cb: () => void) => void;
    offClick: (cb: () => void) => void;
  };
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TelegramWebApp;
    };
  }
}

export function getTelegramWebApp(): TelegramWebApp | null {
  if (typeof window === 'undefined') return null;
  return window.Telegram?.WebApp ?? null;
}

let tgInitialized = false;

export function applyTelegramSafeAreaVars(tg?: TelegramWebApp | null): void {
  if (typeof document === 'undefined') return;
  const app = tg ?? getTelegramWebApp();
  const root = document.documentElement;
  if (!app) return;

  const safeTop = Number(app.safeAreaInset?.top || 0);
  const contentTop = Number(app.contentSafeAreaInset?.top || 0);
  const totalTop = Math.max(0, Math.round(safeTop + contentTop));

  const safeBottom = Number(app.safeAreaInset?.bottom || 0);
  const contentBottom = Number(app.contentSafeAreaInset?.bottom || 0);
  const totalBottom = Math.max(0, Math.round(safeBottom + contentBottom));

  if (totalTop > 0) {
    root.style.setProperty('--rw-tg-top-inset', `${totalTop}px`);
  } else if (app.isFullscreen) {
    // Fallback clearance if a Telegram client reports fullscreen before inset metrics arrive
    root.style.setProperty('--rw-tg-top-inset', '48px');
  } else {
    root.style.removeProperty('--rw-tg-top-inset');
  }

  if (totalBottom > 0) {
    root.style.setProperty('--rw-tg-bottom-inset', `${totalBottom}px`);
  } else {
    root.style.removeProperty('--rw-tg-bottom-inset');
  }
}

export function supportsTelegramVersion(tg: TelegramWebApp | null, minVersion: string): boolean {
  if (!tg) return false;
  if (typeof tg.isVersionAtLeast === 'function') {
    try {
      return tg.isVersionAtLeast(minVersion);
    } catch {
      return false;
    }
  }
  if (!tg.version) return false;
  const parse = (v: string) => v.split('.').map((n) => parseInt(n, 10) || 0);
  const cur = parse(tg.version);
  const req = parse(minVersion);
  for (let i = 0; i < Math.max(cur.length, req.length); i++) {
    const a = cur[i] || 0;
    const b = req[i] || 0;
    if (a > b) return true;
    if (a < b) return false;
  }
  return true;
}

function tryRequestFullscreen(tg: TelegramWebApp): void {
  try {
    if (!tg.isExpanded) {
      tg.expand();
    }
    if (supportsTelegramVersion(tg, '7.7')) {
      tg.disableVerticalSwipes?.();
    }
    if (
      supportsTelegramVersion(tg, '8.0') &&
      typeof tg.requestFullscreen === 'function' &&
      !tg.isFullscreen
    ) {
      tg.requestFullscreen();
    }
  } catch {
    // Ignore on Telegram clients older than Bot API 8.0 or outside Telegram
  }
}

export function initTelegramMiniApp(): void {
  const tg = getTelegramWebApp();
  if (!tg) return;
  try {
    tg.ready();
    if (supportsTelegramVersion(tg, '6.1')) {
      tg.setHeaderColor?.('#0A0B0E');
      tg.setBackgroundColor?.('#0A0B0E');
    }

    tryRequestFullscreen(tg);
    applyTelegramSafeAreaVars(tg);

    if (!tgInitialized) {
      tgInitialized = true;
      const sync = () => {
        applyTelegramSafeAreaVars(tg);
      };
      tg.onEvent?.('fullscreenChanged', sync);
      tg.onEvent?.('safeAreaChanged', sync);
      tg.onEvent?.('contentSafeAreaChanged', sync);
      tg.onEvent?.('viewportChanged', sync);

      // Some iOS/Android Telegram clients ignore requestFullscreen on the very first tick
      if (supportsTelegramVersion(tg, '8.0')) {
        window.setTimeout(() => {
          tryRequestFullscreen(tg);
          applyTelegramSafeAreaVars(tg);
        }, 150);
      }
    }
  } catch {
    // Ignore outside Telegram
  }
}

export function getTelegramInitData(): string {
  const tg = getTelegramWebApp();
  return tg?.initData || '';
}

export function getOrCreateGuestDeviceId(): string {
  const key = 'rawwave_device_id';
  try {
    const existing = localStorage.getItem(key);
    if (existing && /^[a-zA-Z0-9_-]{6,40}$/.test(existing)) {
      return existing;
    }
    const generated = `web_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36).slice(-4)}`;
    localStorage.setItem(key, generated);
    return generated;
  } catch {
    return 'web_preview';
  }
}

export function hapticImpact(style: 'light' | 'medium' | 'heavy' = 'light'): void {
  try {
    getTelegramWebApp()?.HapticFeedback?.impactOccurred(style);
  } catch {
    // No-op outside Telegram
  }
}

export function hapticSuccess(): void {
  try {
    getTelegramWebApp()?.HapticFeedback?.notificationOccurred('success');
  } catch {
    // No-op outside Telegram
  }
}
