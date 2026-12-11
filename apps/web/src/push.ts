import { api } from './api';
import { games } from './games';

// Notifications on this device: the browser's Web Push subscription, mirrored to the server. The
// server makes its own key pair and hands out the public half (GET /api/push-key).
export type PushState = 'unsupported' | 'blocked' | 'off' | 'on';

function supported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

async function currentSubscription() {
  const registration = await navigator.serviceWorker.ready;
  return registration.pushManager.getSubscription();
}

export async function pushState(): Promise<PushState> {
  if (!supported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  return (await currentSubscription()) ? 'on' : 'off';
}

function keyBytes(base64url: string) {
  const bin = atob(base64url.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

function sameKey(current: ArrayBuffer | null, key: Uint8Array) {
  if (!current) return false;
  const bytes = new Uint8Array(current);
  return bytes.length === key.length && bytes.every((b, i) => b === key[i]);
}

export async function turnOn(): Promise<PushState> {
  if ((await Notification.requestPermission()) !== 'granted') return 'blocked';
  const registration = await navigator.serviceWorker.ready;
  const { publicKey } = await api<{ publicKey: string }>('GET', 'push-key');
  const key = keyBytes(publicKey);
  let subscription = await registration.pushManager.getSubscription();
  // A subscription made with another key (the server's key pair was made anew) cannot be pushed to.
  if (subscription && !sameKey(subscription.options.applicationServerKey, key)) {
    await games.removePushSubscription(subscription.endpoint).catch(() => {});
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: key,
  });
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
