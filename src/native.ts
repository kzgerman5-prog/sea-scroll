// Phone features for the installed Android app. In a browser every function here does nothing.
import { Capacitor } from '@capacitor/core';

export const IS_APP = Capacitor.isNativePlatform();

/**
 * Status bar colour and the phone's back button.
 * onBack returns true when it handled the press (closed a sheet, went back a page).
 * Otherwise the app goes to the background, like other Android apps.
 */
export async function setupNative(onBack: () => boolean): Promise<void> {
  if (!IS_APP) return;
  try {
    const { StatusBar, Style } = await import('@capacitor/status-bar');
    const dark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
    await StatusBar.setOverlaysWebView({ overlay: false });
    await StatusBar.setBackgroundColor({ color: dark ? '#2a241e' : '#f7f0e1' });
    await StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light });
  } catch {
    // Older phones may not support every setting. The app works without them.
  }
  const { App } = await import('@capacitor/app');
  await App.addListener('backButton', () => {
    if (onBack()) return;
    void App.minimizeApp();
  });
}

/** A short vibration for taps that matter (send, keep, a letter arriving). */
export function buzz(kind: 'light' | 'success' = 'light'): void {
  if (!IS_APP) return;
  void import('@capacitor/haptics')
    .then(({ Haptics, ImpactStyle, NotificationType }) =>
      kind === 'success'
        ? Haptics.notification({ type: NotificationType.Success })
        : Haptics.impact({ style: ImpactStyle.Light }),
    )
    .catch(() => undefined);
}

/** Notification ids must be 32-bit integers. This turns a letter id into a stable one. */
function idFor(key: string): number {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (Math.imul(31, h) + key.charCodeAt(i)) | 0;
  return Math.abs(h) % 2_000_000_000;
}

/**
 * Tells you on the phone when your letter reaches its destination, even if the app is closed.
 * Asks for notification permission the first time. Returns false if notifications are off.
 */
export async function remindOnArrival(letterId: string, destName: string, arriveAt: number, how: string): Promise<boolean> {
  if (!IS_APP || arriveAt <= Date.now()) return false;
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    let perm = await LocalNotifications.checkPermissions();
    if (perm.display === 'prompt' || perm.display === 'prompt-with-rationale') {
      perm = await LocalNotifications.requestPermissions();
    }
    if (perm.display !== 'granted') return false;
    await LocalNotifications.schedule({
      notifications: [
        {
          id: idFor(letterId),
          title: `Your ${how} reached ${destName}`,
          body: 'It has landed. Open Sea Scroll to see who kept it.',
          schedule: { at: new Date(arriveAt), allowWhileIdle: true },
        },
      ],
    });
    return true;
  } catch {
    return false;
  }
}

/** Watches the connection, so the app can say when it is offline. Returns a function that stops watching. */
export function watchOnline(cb: (online: boolean) => void): () => void {
  const on = () => cb(true);
  const off = () => cb(false);
  window.addEventListener('online', on);
  window.addEventListener('offline', off);
  cb(navigator.onLine);
  return () => {
    window.removeEventListener('online', on);
    window.removeEventListener('offline', off);
  };
}
