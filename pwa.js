const INSTALL_DISMISSED_KEY = "unjeong-pwa-install-dismissed";
const OFFLINE_MESSAGE = "인터넷 연결이 필요합니다. 연결 상태를 확인한 뒤 다시 시도해 주세요.";

export function setupPwa({ showToast }) {
  const installButton = document.querySelector("#install-button");
  const installCard = document.querySelector("#install-card");
  const installCardButton = document.querySelector("#install-card-button");
  const installCardClose = document.querySelector("#install-card-close");
  const installGuide = document.querySelector("#install-guide");
  const installHelpDialog = document.querySelector("#install-help-dialog");
  const installHelpSummary = document.querySelector("#install-help-summary");
  const offlineBanner = document.querySelector("#offline-banner");
  let installPrompt = null;
  let refreshing = false;
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const isiOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const isSamsung = /SamsungBrowser/i.test(navigator.userAgent);
  const isAndroid = /Android/i.test(navigator.userAgent);
  const installPlatform = isiOS ? "ios" : isSamsung ? "samsung" : isAndroid ? "android-chrome" : "desktop";
  const hasStudentSession = () => Boolean(localStorage.getItem("school-lost-and-found-student"));

  function updateConnectivity() {
    offlineBanner.hidden = navigator.onLine;
    document.documentElement.classList.toggle("is-offline", !navigator.onLine);
  }
  function showInstallChoice() {
    const loggedIn = hasStudentSession();
    installCardClose.hidden = !loggedIn;
    if (standalone || (loggedIn && sessionStorage.getItem(INSTALL_DISMISSED_KEY) === "true")) return;
    installCard.hidden = false;
    if (!installPrompt) {
      installGuide.textContent = isiOS ? "Safari의 공유 버튼에서 ‘홈 화면에 추가’를 선택하세요." : isSamsung ? "삼성 인터넷 메뉴에서 ‘현재 페이지 추가 → 홈 화면’을 선택하세요." : isAndroid ? "Chrome 메뉴에서 ‘앱 설치’ 또는 ‘홈 화면에 추가’를 선택하세요." : "브라우저 주소창의 설치 아이콘이나 메뉴에서 설치할 수 있어요.";
      installCardButton.textContent = "설치 방법 보기";
    }
  }
  function showInstallHelp() {
    document.querySelectorAll("[data-install-platform]").forEach((card) => card.classList.toggle("recommended", card.dataset.installPlatform === installPlatform));
    installHelpSummary.textContent = isiOS ? "iPhone·iPad에서는 Safari로 열고 공유 버튼을 사용하세요." : isSamsung ? "현재 갤럭시 삼성 인터넷에 맞는 방법을 먼저 표시했어요." : isAndroid ? "현재 Android Chrome에 맞는 방법을 먼저 표시했어요." : "현재 PC·Mac 브라우저에 맞는 방법을 먼저 표시했어요.";
    installHelpDialog.showModal();
  }
  async function requestInstall() {
    if (!installPrompt) {
      showInstallChoice();
      showInstallHelp();
      return;
    }
    installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === "accepted") installCard.hidden = true;
    installPrompt = null;
    installButton.hidden = true;
  }

  window.addEventListener("beforeinstallprompt", (event) => { event.preventDefault(); installPrompt = event; installButton.hidden = false; showInstallChoice(); });
  window.addEventListener("appinstalled", () => { installPrompt = null; installButton.hidden = true; installCard.hidden = true; showToast("앱 설치가 완료됐어요."); });
  installButton.addEventListener("click", requestInstall);
  installCardButton.addEventListener("click", requestInstall);
  document.addEventListener("click", (event) => {
    if (event.target.closest("[data-install-app]")) requestInstall();
  });
  installCardClose.addEventListener("click", () => {
    if (!hasStudentSession()) return;
    installCard.hidden = true;
    sessionStorage.setItem(INSTALL_DISMISSED_KEY, "true");
  });
  document.querySelectorAll("[data-close-install-help]").forEach((button) => button.addEventListener("click", () => installHelpDialog.close()));
  installHelpDialog.addEventListener("click", (event) => { if (event.target === installHelpDialog) installHelpDialog.close(); });
  window.addEventListener("unjeong:student-session", () => {
    sessionStorage.removeItem(INSTALL_DISMISSED_KEY);
    showInstallChoice();
  });
  window.addEventListener("online", updateConnectivity);
  window.addEventListener("offline", updateConnectivity);
  updateConnectivity();
  if (isiOS || !hasStudentSession()) showInstallChoice();

  const offlineForms = new Set(["item-form", "return-request-form", "condition-form", "profile-form", "chat-form", "claim-form", "cancel-claim-form", "inquiry-form", "student-login-form", "login-form", "password-reset-form"]);
  document.addEventListener("submit", (event) => {
    if (navigator.onLine || !offlineForms.has(event.target.id)) return;
    event.preventDefault(); event.stopImmediatePropagation(); showToast(OFFLINE_MESSAGE);
  }, true);
  document.addEventListener("click", (event) => {
    if (navigator.onLine || !event.target.closest("[data-favorite-id],[data-delete-condition],[data-return-action],[data-owner-delete],[data-owner-complete],[data-delete-item],[data-return-item],[data-student-status]")) return;
    event.preventDefault(); event.stopImmediatePropagation(); showToast(OFFLINE_MESSAGE);
  }, true);
  document.addEventListener("change", (event) => {
    if (navigator.onLine || !event.target.matches("[data-request-status]")) return;
    event.preventDefault(); event.stopImmediatePropagation(); showToast(OFFLINE_MESSAGE);
  }, true);

  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (!refreshing) { refreshing = true; location.reload(); } });
  navigator.serviceWorker.register("/service-worker.js").then((registration) => {
    registration.update().catch(() => {});
    const offerUpdate = (worker) => {
      if (worker && navigator.serviceWorker.controller && confirm("새로운 버전이 있습니다. 업데이트하시겠습니까?")) worker.postMessage({ type: "SKIP_WAITING" });
    };
    offerUpdate(registration.waiting);
    registration.addEventListener("updatefound", () => registration.installing?.addEventListener("statechange", (event) => {
      if (event.target.state === "installed") offerUpdate(event.target);
    }));
  }).catch(() => {});
}
