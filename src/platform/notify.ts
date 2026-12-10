// Local notifications. A PWA without a push server can only notify while its page is still alive
// (open or backgrounded), so these cover "phone in pocket, app in the background", not "app closed".
export function notificationsSupported() {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function permission(): NotificationPermission | 'unsupported' {
  return notificationsSupported() ? Notification.permission : 'unsupported';
}

export async function requestPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!notificationsSupported()) return 'unsupported';
  if (Notification.permission !== 'default') return Notification.permission;
  return Notification.requestPermission();
}

export async function showNotification(title: string, body: string, tag?: string) {
  if (permission() !== 'granted') return;
  const opts: NotificationOptions = { body, tag, icon: `${import.meta.env.BASE_URL}icon-192.png`, badge: `${import.meta.env.BASE_URL}icon-192.png` };
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) return void (await reg.showNotification(title, opts));
  } catch { /* fall through */ }
  try { new Notification(title, opts); } catch { /* Android Chrome needs the service worker path */ }
}
