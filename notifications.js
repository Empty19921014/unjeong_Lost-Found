const SETTINGS_KEY = "unjeong-notification-settings";

export function getNotificationSettings() {
  try { return { newItems: true, messages: true, returns: true, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}") }; }
  catch { return { newItems: true, messages: true, returns: true }; }
}

export function saveNotificationSetting(name, enabled) {
  const settings = getNotificationSettings();
  settings[name] = enabled;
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

// 추후 Web Push 권한 요청과 구독 처리는 이 모듈에 연결한다.
export async function preparePushNotifications() {
  return { supported: "Notification" in window && "serviceWorker" in navigator };
}
