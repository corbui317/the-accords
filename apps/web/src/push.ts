import { games } from './games';

// Notifications on this device: the browser's Web Push subscription, mirrored to the server.
// 'unconfigured' = the app was built without VITE_VAPID_PUBLIC_KEY.
export type PushState = 'unsupported' | 'unconfigured' | 'blocked' | 'off' | 'on';

const publicKey = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined;

function supported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

async function currentSubscription() {
  const registration = await navigator.serviceWorker.ready;
  return registration.pushManager.getSubscription();
}

export async function pushState(): Promise<PushState> {
  if (!supported()) return 'unsupported';
  if (!publicKey) return 'unconfigured';
  if (Notification.permission === 'denied') return 'blocked';
  return (await currentSubscription()) ? 'on' : 'off';
}

function keyBytes(base64url: string) {
  const bin = atob(base64url.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export async function turnOn(): Promise<PushState> {
  if ((await Notification.requestPermission()) !== 'granted') return 'blocked';
  const registration = await navigator.serviceWorker.ready;
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(publicKey as string),
    }));
  const { endpoint, keys } = subscription.toJSON();
  if (!endpoint || !keys?.p256dh || !keys.auth) throw new Error('The browser gave no push keys');
  await games.savePushSubscription({ endpoint, p256dh: keys.p256dh, auth: keys.auth });
  return 'on';
}

export async function turnOff(): Promise<PushState> {
  const subscription = await currentSubscription();
  if (subscription) {
    await games.removePushSubscription(subscription.endpoint);
    await subscription.unsubscribe();
  }
  return 'off';
}
