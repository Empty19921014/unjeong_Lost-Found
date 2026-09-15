const INSTALL_DISMISSED_KEY = "unjeong-pwa-install-dismissed";
const OFFLINE_MESSAGE = "인터넷 연결이 필요합니다. 연결 상태를 확인한 뒤 다시 시도해 주세요.";

export function setupPwa({ showToast }) {
  const installButton = document.querySelector("#install-button");
  const installCard = document.querySelector("#install-card");
  const installCardButton = document.querySelector("#install-card-button");
  const installCardClose = document.querySelector("#install-card-close");
  const installGuide = document.querySelector("#install-guide");
  const offlineBanner = document.querySelector("#offline-banner");
  let installPrompt = null;
  let refreshing = false;
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const isiOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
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
    if (isiOS && !installPrompt) {
      installGuide.textContent = "공유 버튼 → 홈 화면에 추가를 선택하면 앱처럼 사용할 수 있습니다.";
      installCardButton.textContent = "설치 방법 보기";
    }
  }
  async function requestInstall() {
    if (!installPrompt) {
      showInstallChoice();
      showToast(isiOS ? "공유 버튼에서 ‘홈 화면에 추가’를 선택해 주세요." : "브라우저 메뉴에서 ‘앱 설치’를 선택해 주세요.");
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
  installCardClose.addEventListener("click", () => {
    if (!hasStudentSession()) return;
    installCard.hidden = true;
    sessionStorage.setItem(INSTALL_DISMISSED_KEY, "true");
  });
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
    const offerUpdate = (worker) => {
      if (worker && navigator.serviceWorker.controller && confirm("새로운 버전이 있습니다. 업데이트하시겠습니까?")) worker.postMessage({ type: "SKIP_WAITING" });
    };
    offerUpdate(registration.waiting);
    registration.addEventListener("updatefound", () => registration.installing?.addEventListener("statechange", (event) => {
      if (event.target.state === "installed") offerUpdate(event.target);
    }));
  }).catch(() => {});
}
