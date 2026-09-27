const SETTINGS_KEY = "unjeong-notification-settings";
const PUSH_PUBLIC_KEY = "BIih8zuUbwiM_XMc6t1XTeLlKuVlBFT2lPGMIybVCTn0EqfeL2gi7posKDO2yOf1DfT-p1mR9VFLESRaasGCryA";

export function getNotificationSettings() {
  try { return { newItems: true, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}"), messages: true, returns: true }; }
  catch { return { newItems: true, messages: true, returns: true }; }
}

export function saveNotificationSetting(name, enabled) {
  const settings = getNotificationSettings();
  settings[name] = name === "newItems" ? enabled : true;
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export function filterInternalNotifications(notifications = []) {
  const settings = getNotificationSettings();
  return notifications.filter(({ message = "" }) => {
    if (message.includes("채팅") || message.includes("메시지")) return settings.messages;
    if (message.includes("관심") || message.includes("비슷한")) return settings.newItems;
    return settings.returns;
  });
}

const decodeKey = (value) => {
  const padding = "=".repeat((4 - value.length % 4) % 4);
  const raw = atob((value + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((character) => character.charCodeAt(0)));
};

export function pushNotificationState() {
  const supported = "Notification" in window && "serviceWorker" in navigator && "PushManager" in window;
  return { supported, permission: supported ? Notification.permission : "unsupported" };
}

export async function enablePushNotifications(sessionToken, saveSubscription) {
  const state = pushNotificationState();
  if (!state.supported) throw new Error("이 브라우저는 웹 푸시 알림을 지원하지 않습니다.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("브라우저 설정에서 이 사이트의 알림을 허용해 주세요.");
  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: decodeKey(PUSH_PUBLIC_KEY),
    });
  }
  const json = subscription.toJSON();
  await saveSubscription(sessionToken, {
    endpoint: subscription.endpoint,
    p256dh: json.keys?.p256dh,
    auth: json.keys?.auth,
    userAgent: navigator.userAgent,
    notifyNewItems: getNotificationSettings().newItems,
    enabled: true,
  });
  return subscription;
}

export async function disablePushNotifications(sessionToken, saveSubscription) {
  if (!pushNotificationState().supported) return;
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) return;
  await saveSubscription(sessionToken, { endpoint: subscription.endpoint, enabled: false });
  await subscription.unsubscribe();
}

export async function hasPushSubscription() {
  if (!pushNotificationState().supported) return false;
  const registration = await navigator.serviceWorker.ready;
  return Boolean(await registration.pushManager.getSubscription());
}
