import {
  serverEnabled,
  checkServerHealth,
  loadServerItems,
  getAdminSession,
  signInAdmin,
  signOutAdmin,
  uploadItemPhoto,
  saveServerItem,
  deleteServerItem,
  createServerClaim,
  cancelServerClaim,
  loadAdminClaims,
  subscribeToItems
  ,saveLostReport
  ,saveStudentItem
  ,submitInquiry
  ,loadAdminInquiries
  ,replyToInquiry
  ,createStudentAccount
  ,signInStudent
  ,signOutStudent
  ,refreshStudentSession
  ,loadAdminStudentAccounts
  ,updateStudentAccountStatus
  ,resetStudentPassword
  ,loadAdminChats
  ,createReturnRequest
  ,toggleFavorite
  ,loadStudentDashboard
  ,saveInterestCondition
  ,deleteInterestCondition
  ,deleteStudentNotification
  ,studentNotificationAction
  ,renewStudentItem
  ,reportContent
  ,loadAdminOperations
  ,runAdminOperation
  ,studentAccountAction
  ,loadAdminReturnRequests
  ,updateReturnRequestStatus
  ,completeServerItem
  ,loadStudentPortal
  ,returnRequestAction
  ,chatBlockState
  ,scheduleReturnMeeting
  ,deleteSentReturnHistory
  ,deleteClosedChatFromList
  ,loadChatMessages
  ,sendChatMessage
  ,sendAdminChatMessage
  ,updateStudentAdminItem
  ,updateStudentProfile
  ,reportChat
  ,updateStudentOwnItem
  ,manageStudentOwnItem
  ,savePushSubscription
  ,savePushPreferences
  ,sendPushTest
  ,loadAnnouncements
  ,manageAnnouncement
  ,loadServiceStatus
  ,setMaintenanceMode
  ,loadAdminBackup
} from "./backend.js";
import { enablePushNotifications, filterInternalNotifications, getNotificationSettings, hasPushSubscription, pushNotificationState, saveNotificationSetting } from "./notifications.js";
import { setupPwa } from "./pwa.js?v=2";

const STORAGE_KEY = "school-lost-and-found-v2";
const ADMIN_SESSION_KEY = "school-lost-and-found-admin";
const STUDENT_SESSION_KEY = "school-lost-and-found-student";
const THEME_KEY = "unjeong-lost-found-theme";
const ACCESSIBILITY_KEY = "unjeong-lost-found-accessibility";
const THEMES = ["navy", "forest", "sunset", "mono"];
let pushSubscribed = false;
function applyTheme(theme){const migrated=theme==="bear"?"forest":theme==="cat"?"sunset":theme;const selected=THEMES.includes(migrated)?migrated:"navy";document.documentElement.dataset.theme=selected;localStorage.setItem(THEME_KEY,selected);document.querySelector('meta[name="theme-color"]')?.setAttribute("content",({navy:"#181b20",forest:"#38634e",sunset:"#825166",mono:"#35383d"})[selected]);document.querySelectorAll("[data-theme-choice]").forEach((button)=>button.classList.toggle("active",button.dataset.themeChoice===selected));}
applyTheme(localStorage.getItem(THEME_KEY)||"navy");
function applyAccessibility(settings={}){const next={largeText:Boolean(settings.largeText),highContrast:Boolean(settings.highContrast)};document.documentElement.classList.toggle("a11y-large",next.largeText);document.documentElement.classList.toggle("a11y-high-contrast",next.highContrast);localStorage.setItem(ACCESSIBILITY_KEY,JSON.stringify(next));const large=$("#access-large-text"),contrast=$("#access-high-contrast");if(large)large.checked=next.largeText;if(contrast)contrast.checked=next.highContrast;}
function currentAccessibility(){try{return JSON.parse(localStorage.getItem(ACCESSIBILITY_KEY)||"{}");}catch{return {};}}
const mobileMenuButton = document.querySelector("#mobile-menu-button");
const topActions = document.querySelector("#top-actions");
function setMobileMenu(open){
  topActions?.classList.toggle("mobile-open", Boolean(open));
  mobileMenuButton?.classList.toggle("active", Boolean(open));
  mobileMenuButton?.setAttribute("aria-expanded", String(Boolean(open)));
  mobileMenuButton?.setAttribute("aria-label", open ? "메뉴 닫기" : "메뉴 열기");
}
window.addEventListener("resize",()=>{if(window.innerWidth>1180)setMobileMenu(false);});
document.addEventListener("keydown",(event)=>{if(event.key==="Escape")setMobileMenu(false);});
const CLAIM_TTL_MS = 24 * 60 * 60 * 1000;

const seedItems = [];

const categoryIcons = { 전자기기: "headphones", 학용품: "pencil", 의류: "shirt", 카드: "card", 기타: "box" };
const ItemRepository = {
  load() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      return Array.isArray(saved) ? saved : seedItems;
    } catch { return seedItems; }
  },
  save(items) { localStorage.setItem(STORAGE_KEY, JSON.stringify(items)); }
};

const state = {
  items: ItemRepository.load(),
  category: "전체",
  place: "전체",
  sort: "newest",
  query: "",
  board: "lost",
  isAdmin: false,
  authAdmin: false,
  studentAdminEnabled: true,
  student: null,
  dashboard: { favorites: [], favoriteIds: [], conditions: [], notifications: [] }, portal: null, announcements: [],
  maintenance: { maintenanceEnabled: false, message: "더 안정적인 서비스를 위해 점검 중입니다.", until: null, updatedAt: null }
};

const $ = (selector) => document.querySelector(selector);
const icon = (name, className = "ui-icon") => `<svg class="${className}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const list = $("#item-list");
const emptyState = $("#empty-state");
const formDialog = $("#form-dialog");
const detailDialog = $("#detail-dialog");
const loginDialog = $("#login-dialog");
const claimDialog = $("#claim-dialog");
const cancelClaimDialog = $("#cancel-claim-dialog");
const claimsDialog = $("#claims-dialog");
const inquiriesDialog = $("#inquiries-dialog");
const studentLoginDialog = $("#student-login-dialog");
const studentAccountsDialog = $("#student-accounts-dialog");
const returnRequestDialog = $("#return-request-dialog");
const meetingDialog = $("#meeting-dialog");
const favoritesDialog = $("#favorites-dialog");
const conditionsDialog = $("#conditions-dialog");
const notificationsDialog = $("#notifications-dialog");
const activityHistoryDialog = $("#activity-history-dialog");
const returnRequestsDialog = $("#return-requests-dialog");
const myPageDialog = $("#my-page-dialog"); const chatPage=$("#chat-page"); const adminPage=$("#admin-page"); const profileDialog=$("#profile-dialog"); const themeDialog=$("#theme-dialog"); const chatDialog=$("#chat-dialog");
applyAccessibility(currentAccessibility());
const pageOverlays = [myPageDialog, chatPage, adminPage];
const syncPageScrollLock = () => document.body.classList.toggle("page-overlay-open", pageOverlays.some((page) => !page.hidden));
const pageOverlayObserver = new MutationObserver(syncPageScrollLock);
pageOverlays.forEach((page) => pageOverlayObserver.observe(page, { attributes: true, attributeFilter: ["hidden"] }));
syncPageScrollLock();
const passwordResetDialog=$("#password-reset-dialog"); const adminChatsDialog=$("#admin-chats-dialog"); const adminChatDetailDialog=$("#admin-chat-detail-dialog");
const helpDialog = $("#help-dialog");
const qrDialog = $("#qr-dialog");
const pushRequiredDialog = $("#push-required-dialog");
const adminOperationsDialog = $("#admin-operations-dialog");
const maintenanceDialog = $("#maintenance-dialog");
const form = $("#item-form");
const photoInput = $("#photo-file");
const uploadZone = $("#upload-zone");
const photoPreview = $("#photo-preview");
const photoPreviewImage = $("#photo-preview-image");

document.querySelectorAll(".icon-button").forEach((button) => {
  if (button.textContent.trim() === "×") button.innerHTML = icon("x");
});

function escapeHtml(value = "") {
  return String(value).replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[character]);
}

function formatDate(value) {
  if (!value) return "미상";
  return new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric" }).format(new Date(`${value}T00:00:00`));
}

function isRecent(item) {
  const days = (new Date() - new Date(item.createdAt)) / 86400000;
  return days >= 0 && days <= 2;
}

function maskStudentId(value) {
  if (!value) return "";
  return value.length <= 2 ? "*".repeat(value.length) : `${value.slice(0, 2)}${"*".repeat(value.length - 2)}`;
}

function maskName(value) {
  if (!value) return "";
  if (value.length === 1) return "*";
  return `${value[0]}${"*".repeat(value.length - 1)}`;
}

function normalizeAnswer(value = "") {
  return value.trim().replace(/\s+/g, "").toLocaleLowerCase("ko");
}

function expireClaims() {
  let changed = false;
  const now = Date.now();
  state.items.forEach((item) => {
    if (item.claim?.claimedAt && now - new Date(item.claim.claimedAt).getTime() >= CLAIM_TTL_MS) {
      delete item.claim;
      changed = true;
    }
  });
  if (changed) ItemRepository.save(state.items);
}

function photoMarkup(item, detail = false) {
  const categoryIcon = categoryIcons[item.category] || "box";
  if (!item.photoUrl) return `<span class="photo-fallback" aria-hidden="true">${icon(categoryIcon,"category-fallback-icon")}</span>`;
  return `<img src="${escapeHtml(item.photoUrl)}" alt="${escapeHtml(item.name)} 사진" loading="${detail ? "eager" : "lazy"}">`;
}

function filteredItems() {
  const query = state.query.trim().toLocaleLowerCase("ko");
  return state.items
    .filter((item) => item.status !== "completed")
    .filter((item) => (item.postType || "found") === state.board)
    .filter((item) => state.category === "전체" || item.category === state.category)
    .filter((item) => state.place === "전체" || item.foundPlace === state.place)
    .filter((item) => !query || [item.name, item.category, item.foundPlace, item.feature, item.storagePlace].some((value) => value.toLocaleLowerCase("ko").includes(query)))
    .sort((a, b) => state.sort === "newest" ? new Date(b.createdAt) - new Date(a.createdAt) : new Date(a.createdAt) - new Date(b.createdAt));
}

function updatePlaceOptions() {
  const select = $("#place-filter");
  const places = [...new Set(state.items.filter((item) => item.status !== "completed").map((item) => item.foundPlace))].sort((a, b) => a.localeCompare(b, "ko"));
  select.innerHTML = `<option value="전체">모든 장소</option>${places.map((place) => `<option value="${escapeHtml(place)}">${escapeHtml(place)}</option>`).join("")}`;
  select.value = places.includes(state.place) ? state.place : "전체";
  if (select.value === "전체") state.place = "전체";
}

function updateAdminUi() {
  state.isAdmin = state.authAdmin || Boolean(state.student?.isAdmin && state.studentAdminEnabled);
  $("#admin-badge").hidden = !state.isAdmin;
  $("#admin-access-button").textContent = state.isAdmin ? "관리 중" : (window.matchMedia("(max-width: 700px)").matches ? "관리" : "관리자");
  $("#admin-page-button").hidden = !state.isAdmin;
  document.body.classList.toggle("admin-mode", state.isAdmin);
  if (!state.isAdmin) adminPage.hidden = true;
  $("#student-access-button").textContent = state.student ? "로그아웃" : (window.matchMedia("(max-width: 700px)").matches ? "로그인" : "학생 로그인");
  const unread=visibleNotifications().filter(n=>!n.is_read).length; const count=$("#notification-count");count.textContent=unread;count.hidden=!unread;
  updateChatBadge();
  document.querySelectorAll("[data-open-form]").forEach((button) => { button.hidden = !state.isAdmin; });
  $("#claims-count").textContent = state.items.filter((item) => item.claim).length;
}

function applyMaintenanceState() {
  const active = Boolean(state.maintenance?.maintenanceEnabled);
  const adminBypass = Boolean(state.authAdmin || state.student?.isAdmin);
  const blocked = active && !adminBypass;
  document.body.classList.toggle("maintenance-active", blocked);
  $("#maintenance-screen").hidden = !blocked;
  $("#maintenance-admin-banner").hidden = !(active && adminBypass);
  $("#maintenance-message").textContent = state.maintenance?.message || "더 안정적인 서비스를 위해 점검 중입니다.";
  const until = $("#maintenance-until");
  if (state.maintenance?.until) {
    until.textContent = `예상 종료: ${new Intl.DateTimeFormat("ko-KR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(state.maintenance.until))}`;
    until.hidden = false;
  } else until.hidden = true;
}

const studentAdminToken = () => state.student?.isAdmin ? state.student.token : null;

function render() {
  if (!serverEnabled) expireClaims();
  updatePlaceOptions();
  updateAdminUi();
  applyMaintenanceState();
  renderAnnouncements();
  const items = filteredItems();
  list.innerHTML = items.map((item) => `
    <article class="item-card ${item.claim ? "claimed" : ""}">
      <button class="card-open" type="button" data-item-id="${item.id}" aria-label="${escapeHtml(item.name)} 상세 보기">
      <div class="card-photo">${photoMarkup(item)}</div>
      <div class="card-body">
        <span class="category">${escapeHtml(item.category)}</span>${isRecent(item) ? '<span class="new-badge">NEW</span>' : ""}${item.claim ? '<span class="claim-badge">찾으러 가는 중</span>' : ""}${item.reporterMasked ? `<span class="reporter-badge">${escapeHtml(item.reporterMasked)}</span>` : ""}${item.postType === "found" && item.handoffType ? `<span class="handoff-badge">${item.handoffType === "box" ? "분실물함" : "직접 보관"}</span>` : ""}
        <h3 class="card-title">${escapeHtml(item.name)}</h3>
        <dl class="meta">
          <dt>${state.board === "lost" ? "분실 의심 장소" : "발견 장소"}</dt><dd>${escapeHtml(item.foundPlace)}</dd>
          <dt>${state.board === "lost" ? "분실 날짜" : "발견 날짜"}</dt><dd>${formatDate(item.foundDate)}</dd>
          ${state.board === "found" ? `<dt>보관 장소</dt><dd>${escapeHtml(item.storagePlace)}</dd>` : ""}
        </dl>
      </div></button>
      ${state.student ? `<button class="favorite-button ${state.dashboard.favoriteIds.includes(item.id) ? "active" : ""}" type="button" data-favorite-id="${item.id}" aria-label="즐겨찾기">${icon("star")}</button>` : ""}
    </article>`).join("");
  list.hidden = items.length === 0;
  emptyState.hidden = items.length !== 0;
  const isFiltered = state.query.trim() || state.category !== "전체" || state.place !== "전체";
  $("#result-count").textContent = isFiltered ? `검색 결과 ${items.length}개` : "";
  $("#stored-count").textContent = state.items.filter((item) => item.status !== "completed" && (item.postType || "found") === state.board).length;
  $("#page-title").textContent = state.board === "lost" ? "이 물건을 보신 적 있나요?" : "혹시 이 물건을 찾고 있나요?";
  $(".intro-copy").textContent = state.board === "lost" ? "잃어버린 물건을 등록하고 친구들의 제보를 기다려보세요." : "특징을 확인한 뒤 보관 장소에서 본인 물건임을 확인받고 수령하세요.";
  $(".list-heading h2").textContent = state.board === "lost" ? "찾고 있는 물건" : "최근 등록된 분실물";
  $("#lost-submit-button").hidden = false;
  $("#lost-submit-button").innerHTML = `${icon("plus")}<span>${state.board === "lost" ? "잃어버린 물건 등록하기" : "습득한 물건 등록하기"}</span>`;
}

function renderAnnouncements() {
  const region = $("#announcement-region");
  if (!region) return;
  region.hidden = !state.announcements.length;
  region.innerHTML = state.announcements.map((notice) => `<article class="announcement-card"><span aria-hidden="true">${icon("megaphone")}</span><div><strong>${escapeHtml(notice.title)}</strong><p>${escapeHtml(notice.body)}</p></div>${state.isAdmin ? `<button type="button" class="text-button" data-delete-announcement="${notice.id}">공지 내리기</button>` : ""}</article>`).join("");
}

function similarItems(item) {
  return state.items.filter((candidate) => candidate.status !== "completed" && candidate.id !== item.id && candidate.category === item.category && candidate.postType !== item.postType).slice(0, 3);
}

const unknownFeatureNotice = "추가 확인 필요 · 구별되는 특징을 잘 모르겠어요.";

$("#request-unknown-option input").addEventListener("change", (event) => {
  const checkbox = event.currentTarget;
  const field = checkbox.form.elements.confirmation;
  field.required = !checkbox.checked;
  field.maxLength = checkbox.checked ? 300 - unknownFeatureNotice.length - 1 : 300;
  $("#request-confirmation-label").textContent = checkbox.checked
    ? "기억나는 정보 (선택)" : "본인 물건임을 확인할 내용 *";
  field.placeholder = checkbox.checked
    ? "예: 어제 점심시간에 체육관에서 마지막으로 사용했어요."
    : "예: 케이스 안쪽에 이름 스티커가 있습니다.";
});

function requestFlow(itemOrId) {
  const item = typeof itemOrId === "object" ? itemOrId : state.items.find((candidate) => candidate.id === itemOrId);
  return item?.postType === "lost" ? "tip" : "return";
}

function openDetail(itemId) {
  const item = state.items.find((candidate) => candidate.id === itemId);
  if (!item) return;
  const related = similarItems(item);
  $("#detail-content").innerHTML = `
    <div class="detail-visual">${photoMarkup(item, true)}</div>
    <div class="modal-header">
      <div><span class="category">${escapeHtml(item.category)}</span>${isRecent(item) ? '<span class="new-badge">NEW</span>' : ""}${item.claim ? '<span class="claim-badge">찾으러 가는 중</span>' : ""}<h2 class="detail-title">${escapeHtml(item.name)}</h2></div>
      <button class="icon-button" type="button" data-close-detail aria-label="닫기">×</button>
    </div>
    <div class="detail-meta">
      <div><span>${item.postType === "lost" ? "분실 의심 장소" : "발견 장소"}</span><strong>${escapeHtml(item.foundPlace)}</strong></div>
      <div><span>${item.postType === "lost" ? "분실 날짜" : "발견 날짜"}</span><strong>${formatDate(item.foundDate)}</strong></div>
      ${item.postType === "found" ? `<div><span>보관 장소</span><strong>${escapeHtml(item.storagePlace)}</strong></div>` : ""}
      <div class="wide"><span>물건 특징</span><strong>${escapeHtml(item.feature)}</strong></div>
    </div>
    ${item.postType === "found" ? `<div class="receive-note"><strong>수령 안내</strong>${escapeHtml(item.storagePlace)}에서 물건의 특징을 말하고 본인 물건임을 확인받은 뒤 수령하세요.</div>` : ""}
    ${item.claim ? `<div class="claim-info ${state.isAdmin ? "admin-view" : ""}"><strong>${state.isAdmin ? "수령 예정 학생" : "수령 예약됨"}</strong>${state.isAdmin ? `${escapeHtml(item.claim.studentId)} · ${escapeHtml(item.claim.studentName)}` : `${escapeHtml(maskStudentId(item.claim.studentId))} · ${escapeHtml(maskName(item.claim.studentName))}`} 학생이 찾으러 갈 예정입니다.${state.isAdmin && item.privateQuestion ? `<br>확인 질문: ${escapeHtml(item.privateQuestion)}<br>정답: ${escapeHtml(item.privateAnswer)}` : ""}</div>` : ""}
    ${related.length ? `<section class="similar-section"><h3>비슷한 분실물</h3><div class="similar-list">${related.map((candidate) => `<button class="similar-item" type="button" data-similar-id="${candidate.id}"><strong>${escapeHtml(candidate.name)}</strong><span>${escapeHtml(candidate.foundPlace)}</span></button>`).join("")}</div></section>` : ""}
    <div class="detail-actions">
      ${state.isAdmin ? `<button class="secondary-button" type="button" data-edit-item="${item.id}">수정</button><button class="danger-button" type="button" data-delete-item="${item.id}">삭제</button><button class="primary-button" type="button" data-return-item="${item.id}">반환 완료</button>` : `<button class="secondary-button icon-label-button" type="button" data-favorite-id="${item.id}">${icon("star")}<span>${state.dashboard.favoriteIds.includes(item.id) ? "즐겨찾기 해제" : "즐겨찾기"}</span></button>${item.status !== "completed" ? `<button class="primary-button" type="button" data-request-return="${item.id}">${item.postType === "lost" ? "비슷한 물건을 주웠어요 / 습득 제보" : "내 물건 같아요 / 반환 요청"}</button>` : ""}<button class="danger-button" type="button" data-report-item="${item.id}">게시물 신고</button>`}
    </div>`;
  detailDialog.showModal();
}

function resetFormForCreate(postType = "found") {
  form.reset();
  form.elements.postType.value = postType;
  form.elements.itemId.value = "";
  form.elements.existingPhoto.value = "";
  hidePhotoPreview();
  form.elements.foundDate.value = new Date().toISOString().slice(0, 10);
  form.elements.dateUnknown.checked = false;
  form.elements.foundDate.disabled = false;
  form.elements.foundDate.required = true;
  $("#form-eyebrow").textContent = "새 게시물";
  const isLost = postType === "lost";
  $("#form-title").textContent = isLost ? "잃어버린 물건 등록" : "습득한 물건 등록";
  $("#form-privacy-note").textContent = state.isAdmin ? "관리자 권한으로 게시물을 등록합니다." : `${state.student.studentId} ${state.student.studentName} 계정으로 등록합니다.`;
  form.elements.placeUnknown.checked = false;
  form.elements.foundPlace.disabled = false;
  form.elements.foundPlace.required = true;
  form.elements.foundPlace.placeholder = isLost ? "예: 체육관 또는 2층 복도" : "예: 2층 도서관 앞";
  $("#place-label").textContent = isLost ? "분실 의심 장소 *" : "발견 장소 *";
  $(".place-unknown-field").hidden = !isLost;
  $("#date-label").textContent = isLost ? "분실 날짜 *" : "발견 날짜 *";
  document.querySelectorAll(".reporter-field").forEach((field) => { field.hidden = false; });
  document.querySelectorAll(".handoff-field").forEach((field) => { field.hidden = isLost; });
  form.elements.returnLocation.required = !isLost;
  document.querySelectorAll(".found-only").forEach((field) => { field.hidden = isLost || !state.isAdmin; });
  form.elements.storagePlace.required = !isLost && state.isAdmin;
  $("#form-submit-button").textContent = "등록하기";
}

function openEditForm(itemId, studentOwned = false) {
  const item = state.items.find((candidate) => candidate.id === itemId);
  if (!item || (!state.isAdmin && !studentOwned)) return;
  form.reset();
  ["name", "category", "foundPlace", "foundDate", "feature", "storagePlace", "privateQuestion", "privateAnswer"].forEach((key) => { form.elements[key].value = item[key] || ""; });
  form.elements.dateUnknown.checked = !item.foundDate;
  form.elements.placeUnknown.checked = item.postType === "lost" && item.foundPlace === "장소 미상";
  form.elements.foundPlace.disabled = form.elements.placeUnknown.checked;
  form.elements.foundPlace.required = !form.elements.placeUnknown.checked;
  form.elements.foundDate.disabled = !item.foundDate;
  form.elements.foundDate.required = Boolean(item.foundDate);
  form.elements.itemId.value = item.id;
  form.elements.postType.value = item.postType || "found";
  const isLost = item.postType === "lost";
  $("#place-label").textContent = isLost ? "분실 의심 장소 *" : "발견 장소 *";
  $(".place-unknown-field").hidden = !isLost;
  document.querySelectorAll(".handoff-field").forEach((field) => { field.hidden = isLost; });
  form.elements.returnLocation.required = !isLost;
  document.querySelectorAll(".found-only").forEach((field) => { field.hidden = isLost || !state.isAdmin; });
  form.elements.storagePlace.required = !isLost && state.isAdmin;
  form.elements.existingPhoto.value = item.photoUrl || "";
  form.elements.privateAnswer.placeholder = item.privateQuestion ? "기존 정답을 유지하려면 비워두세요" : "정답은 학생 화면에 공개되지 않아요";
  if (item.photoUrl) showPhotoPreview(item.photoUrl);
  else hidePhotoPreview();
  $("#form-eyebrow").textContent = "게시물 관리";
  $("#form-title").textContent = "분실물 수정";
  $("#form-submit-button").textContent = "수정 내용 저장";
  detailDialog.close();
  formDialog.showModal();
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    if (!file) return resolve("");
    if (file.size > 8 * 1024 * 1024) return reject(new Error("사진은 8MB 이하로 선택해 주세요."));
    const reader = new FileReader();
    reader.onload = () => {
      const image = new Image();
      image.onload = () => {
        const scale = Math.min(1, 1200 / Math.max(image.width, image.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(image.width * scale);
        canvas.height = Math.round(image.height * scale);
        canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.78));
      };
      image.onerror = () => reject(new Error("사진 형식을 확인해 주세요."));
      image.src = reader.result;
    };
    reader.onerror = () => reject(new Error("사진을 읽지 못했어요."));
    reader.readAsDataURL(file);
  });
}

function renderClaimsList(serverClaims = null) {
  const claimed = serverClaims || state.items.filter((item) => item.claim).map((item) => ({
    item_id: item.id, student_id: item.claim.studentId, student_name: item.claim.studentName, created_at: item.claim.claimedAt
  }));
  $("#claims-list").innerHTML = claimed.length ? claimed.map((claim) => {
    const item = state.items.find((candidate) => candidate.id === claim.item_id);
    return `
    <div class="claim-row">
      <strong>${escapeHtml(item?.name || "삭제된 게시물")}</strong>
      <span>${escapeHtml(claim.student_id)}</span>
      <span>${escapeHtml(claim.student_name)}</span>
      <button type="button" data-admin-open-item="${claim.item_id}">상세 보기</button>
    </div>`;
  }).join("") : '<div class="claims-empty">현재 수령 예약이 없습니다.</div>';
}

function renderInquiriesList(inquiries) {
  $("#inquiries-list").innerHTML = inquiries.length ? inquiries.map((inquiry) => `
    <article class="inquiry-row">
      <strong class="inquiry-sender">${escapeHtml(inquiry.student_id || "기존 문의")} · ${escapeHtml(inquiry.student_name || "작성자 정보 없음")}</strong>
      <p>${escapeHtml(inquiry.message)}</p>
      <time datetime="${escapeHtml(inquiry.created_at)}">${new Intl.DateTimeFormat("ko-KR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(inquiry.created_at))}</time>
      ${inquiry.admin_reply ? `<aside class="inquiry-reply"><strong>관리자 답변</strong><p>${escapeHtml(inquiry.admin_reply)}</p><time datetime="${escapeHtml(inquiry.replied_at)}">${new Intl.DateTimeFormat("ko-KR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(inquiry.replied_at))}</time></aside>` : ""}
      <form class="inquiry-reply-form" data-inquiry-reply-form="${escapeHtml(inquiry.id)}"><label><span>${inquiry.admin_reply ? "답변 수정" : "답변 작성"}</span><textarea name="reply" required maxlength="500" rows="3" placeholder="학생에게 전달할 답변을 입력해 주세요">${escapeHtml(inquiry.admin_reply || "")}</textarea></label><button class="primary-button" type="submit">${inquiry.admin_reply ? "답변 수정" : "답변 보내기"}</button></form>
    </article>`).join("") : '<div class="claims-empty">접수된 문의가 없습니다.</div>';
  $("#inquiries-count").textContent = inquiries.length;
}

function renderStudentAccounts(accounts) {
  $("#student-accounts-list").innerHTML = accounts.length ? `<div class="student-table-wrap"><table class="student-account-table"><thead><tr><th scope="col">학번</th><th scope="col">이름</th><th scope="col">상태</th><th scope="col">등록 일시</th><th scope="col">관리</th></tr></thead><tbody>${accounts.map((account) => `
    <tr data-account-search="${escapeHtml(`${account.student_id} ${account.student_name}`.toLowerCase())}">
      <td data-label="학번"><strong>${escapeHtml(account.student_id)}</strong></td>
      <td data-label="이름">${escapeHtml(account.student_name)}</td>
      <td data-label="상태"><span class="account-status-chip">${account.is_student_admin ? "학생 관리자" : account.account_status === "approved" ? "이용 중" : account.account_status === "pending" ? "승인 대기" : "이용 제한"}</span></td>
      <td data-label="등록 일시"><time datetime="${escapeHtml(account.created_at)}">${new Intl.DateTimeFormat("ko-KR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(account.created_at))}</time></td>
      <td data-label="관리"><div class="account-table-actions">${account.account_status === "pending" ? `<button class="primary-button" type="button" data-student-status="approved" data-student-id="${escapeHtml(account.student_id)}">승인</button>` : ""}${account.is_student_admin ? '<span class="account-admin-note">관리자 계정</span>' : `<button class="secondary-button" type="button" data-reset-password="${escapeHtml(account.student_id)}" data-student-name="${escapeHtml(account.student_name)}">비밀번호 초기화</button>${account.account_status !== "rejected" ? `<button class="danger-button" type="button" data-student-status="rejected" data-student-id="${escapeHtml(account.student_id)}">제한</button>` : `<button class="secondary-button" type="button" data-student-status="approved" data-student-id="${escapeHtml(account.student_id)}">이용 복구</button>`}`}</div></td>
    </tr>`).join("")}</tbody></table></div>` : '<div class="claims-empty">가입한 학생 계정이 없습니다.</div>';
}

function renderAdminChats(rooms) {
  $("#admin-chats-list").innerHTML = rooms.length ? rooms.map((room, index) => `
    <button class="admin-chat-row" type="button" data-admin-chat-index="${index}">
      <strong>${escapeHtml(room.lost_items?.name || "삭제된 분실물")}</strong>
      <span>${escapeHtml(room.requester_id)} ↔ ${escapeHtml(room.owner_id)}</span>
      <small>${room.chat_messages.length}개 메시지 · ${room.status === "closed" ? "종료됨" : "진행 중"}</small>
    </button>`).join("") : '<div class="claims-empty">생성된 학생 채팅이 없습니다.</div>';
  $("#admin-chats-list").dataset.rooms = JSON.stringify(rooms);
}

async function openAdminOperations(){
  const [metrics,reports,audit]=await Promise.all([loadAdminOperations(studentAdminToken(),"metrics"),loadAdminOperations(studentAdminToken(),"reports"),loadAdminOperations(studentAdminToken(),"audit")]);
  $("#admin-metrics").innerHTML=`<div><strong>${metrics.todayPosts}</strong><span>오늘 등록</span></div><div><strong>${metrics.weekPosts||0}</strong><span>최근 7일 등록</span></div><div><strong>${metrics.weekReturns||0}</strong><span>최근 7일 반환</span></div><div><strong>${metrics.averageReturnHours||0}</strong><span>평균 반환 시간</span></div><div><strong>${metrics.openReports}</strong><span>처리할 신고</span></div><div><strong>${metrics.restrictedUsers||0}</strong><span>등록 제한 계정</span></div><div><strong>${metrics.autoHidden||0}</strong><span>자동 숨김</span></div><div><strong>${metrics.expiredPosts}</strong><span>만료 게시물</span></div><div><strong>${metrics.pendingReturns}</strong><span>진행 중 반환</span></div>`;
  const auditLabels={"auto-hide-reported-item":"신고 누적 자동 숨김","auto-restrict-reported-user":"신고 누적 등록 제한","student-create-item":"학생 게시물 등록","student-chat-started":"학생 채팅 시작","student-complete-item":"학생 반환 완료","return-meeting-scheduled":"반환 약속 설정","report-resolve":"신고 처리","hide-item":"게시물 숨김","restore-item":"게시물 복구","account-status":"학생 계정 상태 변경","reset-password":"학생 비밀번호 초기화","return-status":"반환 상태 변경","complete-item":"관리자 반환 완료","delete-item":"게시물 삭제","inquiry-reply":"문의 답변","admin-chat-message":"관리자 채팅 전송","admin-update-item":"게시물 수정","announcement-create":"공지 작성","announcement-delete":"공지 내림","data-backup":"데이터 백업"};
  $("#admin-reports-list").innerHTML=(reports.length?reports.map(r=>`<article class="request-row"><strong>${escapeHtml(r.target_type)} 신고 ${r.report_count?`<span class="status-chip">누적 ${r.report_count}건</span>`:''}</strong><span>신고자 ${escapeHtml(r.reporter_id)} · ${r.status}${r.auto_hidden?' · 자동 숨김':''}</span><p>${escapeHtml(r.reason)}</p>${r.target_type==='chat'?`<div class="detail-actions"><button class="secondary-button" type="button" data-open-reported-chat="${escapeHtml(r.target_id)}">채팅 바로가기</button></div>`:''}${r.status==='open'?`<div class="detail-actions">${r.target_type==='item'?`<button class="danger-button" data-report-action="hide-item" data-report-id="${escapeHtml(r.target_id)}">게시물 숨김</button><button class="secondary-button" data-report-action="restore-item" data-report-id="${escapeHtml(r.target_id)}">게시물 복구</button>`:''}<button class="primary-button" data-report-action="report-resolve" data-report-id="${r.id}" data-value="resolved">처리 완료</button><button class="secondary-button" data-report-action="report-resolve" data-report-id="${r.id}" data-value="dismissed">문제없음</button></div>`:''}</article>`).join(''):'<div class="claims-empty">접수된 신고가 없습니다.</div>')+`<h3 class="admin-log-title">최근 관리자 작업</h3>${audit.slice(0,50).map(a=>`<article class="request-row"><strong>${escapeHtml(auditLabels[a.action]||a.action)}</strong><span>${escapeHtml(a.admin_id==='SYSTEM'?'자동 시스템':a.admin_id)} · ${new Intl.DateTimeFormat('ko-KR',{dateStyle:'short',timeStyle:'short'}).format(new Date(a.created_at))}</span><small>${escapeHtml(a.target||'')}${a.detail?` · ${escapeHtml(a.detail)}`:''}</small></article>`).join('')||'<div class="claims-empty">작업 기록이 없습니다.</div>'}`;
  if(!adminOperationsDialog.open)adminOperationsDialog.showModal();
}

async function downloadOperationsCsv(){
  const accounts=serverEnabled?await loadAdminStudentAccounts(studentAdminToken()):[];
  const currentItems=state.items.filter((item)=>item.status==="active");
  const formatDateTime=(value)=>value?new Intl.DateTimeFormat("ko-KR",{dateStyle:"medium",timeStyle:"short"}).format(new Date(value)):"";
  const rows=[["현재 게시 중인 분실물"],["종류","이름","상태","등록일시"],...currentItems.map(i=>[i.postType,i.name,"게시 중",formatDateTime(i.createdAt)]),[],["현재 학생 계정"],["학번","이름","계정 상태","관리자 여부","등록일시"],...accounts.map(account=>[account.student_id,account.student_name,account.account_status,account.is_student_admin?"관리자":"일반 학생",formatDateTime(account.created_at)])];
  const csv='\ufeff'+rows.map(row=>row.map(value=>`"${String(value??'').replaceAll('"','""')}"`).join(',')).join('\n');
  const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));link.download=`unjeong-lost-found-${new Date().toISOString().slice(0,10)}.csv`;link.click();URL.revokeObjectURL(link.href);
}

async function downloadFullBackup(){
  const backup=await loadAdminBackup(studentAdminToken());
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([JSON.stringify(backup,null,2)],{type:'application/json;charset=utf-8'}));
  link.download=`unjeong-lost-found-backup-${new Date().toISOString().slice(0,10)}.json`;
  link.click();
  URL.revokeObjectURL(link.href);
}

function openAdminChat(room) {
  $("#admin-chat-form").elements.chatId.value = room.id;
  $("#admin-chat-title").textContent = room.lost_items?.name || "채팅 내용";
  const itemId = room.item_id || room.lost_items?.id;
  $("#admin-chat-item-context").innerHTML = itemId ? `<button type="button" data-admin-chat-item="${escapeHtml(itemId)}"><strong>${escapeHtml(room.lost_items?.name || "관련 분실물")}</strong><span>채팅과 관련된 분실물 게시물</span></button>` : "";
  $("#admin-chat-messages").innerHTML = room.chat_messages.length ? room.chat_messages.map((message) => `
    <div class="chat-message"><strong>${message.sent_as_admin ? "관리자" : escapeHtml(message.sender_id)}</strong><p>${escapeHtml(message.message)}</p><time>${new Intl.DateTimeFormat("ko-KR", { dateStyle: "short", timeStyle: "short" }).format(new Date(message.created_at))}</time></div>`).join("") : '<p class="claims-empty">아직 메시지가 없습니다.</p>';
  adminChatDetailDialog.showModal();
}

function saveStudentSession(student) {
  state.student = student;
  state.studentAdminEnabled = true;
  localStorage.setItem(STUDENT_SESSION_KEY, JSON.stringify(student));
  window.dispatchEvent(new Event("unjeong:student-session"));
  studentLoginDialog.close();
  $("#student-signup-dialog").close();
  render();
}

function clearStudentSession() {
  state.student = null;
  state.dashboard = { favorites: [], favoriteIds: [], conditions: [], notifications: [] };
  state.portal = null;
  state.studentAdminEnabled = false;
  state.isAdmin = state.authAdmin;
  localStorage.removeItem(STUDENT_SESSION_KEY);
  myPageDialog.hidden = true;
  window.dispatchEvent(new Event("unjeong:student-session"));
  render();
}

function isExpiredStudentSession(error) {
  return /로그인이 만료|세션.*만료/i.test(error?.message || "");
}

async function refreshStudentDashboard() {
  if (!state.student || !serverEnabled) return;
  state.dashboard = await loadStudentDashboard(state.student.token);
  render();
}

function requireStudent(message = "먼저 학생 로그인이 필요해요.") {
  if (state.student) return true;
  $("#student-login-error").textContent = message;
  studentLoginDialog.showModal();
  return false;
}

function pushRequirementGuide() {
  const state = pushNotificationState();
  const isiOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
  const installed = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  if (state.permission === "denied") return "알림이 차단되어 있어요. 휴대폰 설정 → 브라우저 또는 이 사이트 → 알림에서 허용한 뒤 다시 눌러주세요.";
  if (isiOS && !installed) return "iPhone·iPad는 Safari 공유 버튼 → 홈 화면에 추가로 앱을 설치한 뒤, 설치된 앱에서 다시 켜주세요.";
  if (!state.supported) return "현재 브라우저는 푸시를 지원하지 않아요. Chrome·삼성 인터넷을 사용하거나 홈 화면 앱으로 설치해 주세요.";
  return "버튼을 누른 뒤 브라우저 알림 요청에서 ‘허용’을 선택해 주세요.";
}

function showPushRequirement() {
  $("#push-required-guide").textContent = pushRequirementGuide();
  if (!pushRequiredDialog.open) pushRequiredDialog.showModal();
}

async function refreshPushRequirement({ prompt = false } = {}) {
  if (!state.student) return false;
  pushSubscribed = pushNotificationState().permission === "granted" && await hasPushSubscription();
  if (!pushSubscribed && prompt) showPushRequirement();
  return pushSubscribed;
}

function renderFavorites() {
  $("#favorites-list").innerHTML = state.dashboard.favorites.length ? state.dashboard.favorites.map((item) => `
    <article class="request-row"><button class="favorite-open" type="button" data-favorite-open="${item.id}" ${item.status === "completed" ? "disabled" : ""}><strong>${escapeHtml(item.name)}</strong><span>${escapeHtml(item.foundPlace)} · ${formatDate(item.foundDate)}</span><span class="${item.status === "completed" ? "status-completed" : ""}">상태: ${item.status === "completed" ? "반환 완료" : "게시 중"}</span></button><button class="secondary-button icon-label-button" type="button" data-favorite-id="${item.id}">${icon("star")}<span>즐겨찾기 해제</span></button></article>`).join("") : '<div class="claims-empty">즐겨찾기한 물품이 없습니다.</div>';
}

function renderConditions() {
  $("#conditions-list").innerHTML = state.dashboard.conditions.length ? state.dashboard.conditions.map((c) => `
    <article class="request-row"><strong>${escapeHtml(c.category || "전체")} · ${escapeHtml(c.keyword || "키워드 없음")}</strong><span>${escapeHtml(c.color || "색상 전체")} · ${escapeHtml(c.place || "장소 전체")}</span><span>${c.date_from || "시작일 없음"} ~ ${c.date_to || "종료일 없음"}</span><button class="danger-button" type="button" data-delete-condition="${c.id}">삭제</button></article>`).join("") : '<div class="claims-empty">저장한 관심 조건이 없습니다.</div>';
}

function renderNotifications() {
  const notifications=visibleNotifications();
  $("#notifications-list").innerHTML = notifications.length ? notifications.map((n) => `<article class="request-row notification-row ${n.is_read?'read':'unread'}"><button type="button" class="notification-open" data-open-notification="${n.id}" data-notification-item="${n.item_id||""}"><strong>${escapeHtml(n.message)}</strong><time>${new Intl.DateTimeFormat("ko-KR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(n.created_at))}</time><span class="notification-link">관련 화면 보기 →</span></button><button type="button" class="notification-delete" data-delete-notification="${n.id}" aria-label="알림 삭제">삭제</button></article>`).join("") : '<div class="claims-empty">표시할 알림이 없습니다.</div>';
}

function renderAdminReturnRequests(requests) {
  const labels = { requested: "반환 요청", accepted: "요청 수락", chatting: "채팅 중", meeting: "반환 약속", completed: "반환 완료", rejected: "요청 거절", cancelled: "요청 취소" };
  $("#return-requests-list").innerHTML = requests.length ? requests.map((r) => { const tip=r.item_post_type==='lost' || r.lost_items?.post_type==='lost'; return `<article class="request-row"><strong>${escapeHtml(r.lost_items?.name || "삭제된 물품")}</strong><span class="status-chip">${tip?"LOST 습득 제보":"FOUND 반환 요청"}</span><span>${escapeHtml(r.student_id)} · ${escapeHtml(r.student_name)}</span><p>${escapeHtml(r.confirmation)}</p><time>${new Intl.DateTimeFormat("ko-KR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(r.created_at))}</time><span class="status-chip">${tip&&r.status==="requested"?"습득 제보":labels[r.status] || escapeHtml(r.status)}</span></article>`; }).join("") : '<div class="claims-empty">접수된 제보·반환 요청이 없습니다.</div>';
}

const requestLabels={requested:"반환 요청",accepted:"확인 완료",chatting:"채팅 중",meeting:"전달 약속",completed:"전달 완료",rejected:"종료",cancelled:"취소"};
const requestNextSteps={requested:"채팅에서 특징을 확인하고 작성자의 응답을 기다려 주세요.",accepted:"채팅에서 반환 시간과 장소를 정해 주세요.",chatting:"채팅에서 반환 시간과 장소를 정해 주세요.",meeting:"물건을 받은 학생이 수령을 확인해 주세요.",completed:"반환 절차가 완료되었습니다.",rejected:"작성자가 요청을 거절했습니다.",cancelled:"취소된 요청입니다."};
function notificationSettings(){return getNotificationSettings();}
function visibleNotifications(){return filterInternalNotifications(state.dashboard.notifications);}
function seenChatKey() { return `unjeong-read-rooms:${state.student?.studentId}`; }
function seenChatRooms() {
  try { return new Set(JSON.parse(localStorage.getItem(seenChatKey()) || "[]")); }
  catch { return new Set(); }
}
function updateChatBadge() {
  const seen = seenChatRooms();
  const incoming = new Set((state.portal?.received || []).filter(r => r.status === "requested").map(r => r.id));
  const unread = Boolean(state.student && state.portal?.chats?.some(chat =>
    Number(chat.unread) > 0 || (chat.status === "active" && incoming.has(chat.requestId) && !seen.has(chat.id))));
  $("#chat-nav-button").classList.toggle("has-chat-alert", unread);
}
async function refreshPortal() {
  const token = state.student?.token;
  if (!token) return;
  const portal = await loadStudentPortal(token);
  if (state.student?.token !== token) return;
  state.portal = portal;
  updateChatBadge();
}
function requestItemName(r){return state.items.find(i=>i.id===r.item_id)?.name||state.portal?.myPosts?.find(i=>i.id===r.item_id)?.name||"분실물";}
function requestChat(r){return state.portal?.chats?.find(c=>c.requestId===r.id);}

function chatIdentity(chat) {
  if (!chat) return "학생";
  if (chat.otherAnonymous) return "익명 학생";
  return [maskStudentId(chat.otherId), maskName(chat.otherName)].filter(Boolean).join(" · ") || "학생";
}

function renderChatReceipt(chat) {
  const spot = $("#chat-receipt-action");
  const sent = state.portal?.sent?.find(request => request.id === chat?.requestId);
  const received = state.portal?.received?.find(request => request.id === chat?.requestId);
  const request = sent || received;
  const eligible = chat?.status === "active" && ["requested", "accepted", "chatting", "meeting"].includes(request?.status) &&
    ((sent && request.item_post_type === "found") || (received && request.item_post_type === "lost"));
  spot.innerHTML = eligible ? `<button type="button" class="secondary-button" data-return-action="confirm-receipt" data-request-id="${escapeHtml(request.id)}">물건 받았어요</button>` : "";
}
function requestCard(r,received=false){const tip=r.item_post_type==='lost';const chat=requestChat(r);const active=['requested','accepted','chatting','meeting'].includes(r.status);const status=tip&&r.status==='requested'?'습득 제보':requestLabels[r.status]||r.status;const next=tip&&r.status==='requested'?'분실자와 채팅에서 발견 상황을 알려주세요.':requestNextSteps[r.status]||"상태를 확인해 주세요.";const meeting=r.meeting_at?`<div class="meeting-summary"><strong>전달 약속</strong><span>${new Intl.DateTimeFormat('ko-KR',{month:'long',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(r.meeting_at))} · ${escapeHtml(r.meeting_place||'장소 확인 중')}</span></div>`:'';const waiting=tip?'제보 확인':'요청 수락';return `<article class="request-row"><strong>${escapeHtml(requestItemName(r))}</strong><span class="status-chip">${tip?'LOST 습득 제보':'FOUND 반환 요청'}</span><span>현재 상태: ${status}</span><small class="request-next-step">다음 단계 · ${escapeHtml(next)}</small><p>${escapeHtml(r.confirmation||"")}</p>${meeting}<div class="detail-actions">${chat&&!['rejected','cancelled'].includes(r.status)?`<button class="secondary-button" data-open-chat="${chat.id}" data-chat-name="${escapeHtml(chat.itemName)}" data-chat-status="${chat.status}">채팅 바로가기</button>`:""}${active&&(tip?received:!received)?`<button class="primary-button" data-return-action="confirm-receipt" data-request-id="${r.id}">물건 받았어요</button>`:""}${!received&&r.status==='requested'?`<button class="danger-button" data-return-action="cancel" data-request-id="${r.id}">${tip?'제보 취소':'요청 취소'}</button>`:""}${!received&&r.status==='completed'?`<button class="danger-button" data-delete-sent-return="${r.id}">기록 삭제</button>`:""}</div></article>`}
function renderMyPage(){
  const p=state.portal,pr=p.profile,s=p.stats,n=notificationSettings();
  const pushState=pushNotificationState();
  const activePosts=p.myPosts.filter(i=>i.status!=='completed');
  const activeReceived=p.received.filter(r=>r.status!=='completed');
  p.sent=p.sent.filter(r=>!r.requester_hidden_at);
  $("#my-page-content").innerHTML=`<section class="profile-card"><div class="profile-avatar">${pr.profile_image?`<img src="${escapeHtml(pr.profile_image)}" alt="프로필">`:icon("user","profile-placeholder-icon")}</div><div><h3>${escapeHtml(pr.nickname)}</h3><p>${escapeHtml(pr.bio||"함께 분실물을 찾아주는 운정고 학생")}</p><small>${pr.grade?`${escapeHtml(pr.grade)}학년 ${escapeHtml(pr.class_number||"")}반 · `:""}가입 ${new Intl.DateTimeFormat('ko-KR').format(new Date(pr.created_at))}</small></div><button class="secondary-button" id="edit-profile-button">${icon("user-edit")}<span>프로필 편집</span></button></section><section class="my-shortcuts" aria-label="마이페이지 메뉴"><button type="button" data-my-favorites><span>${icon("star")}</span><strong>내 관심목록</strong></button><button type="button" data-my-conditions><span>${icon("filter")}</span><strong>관심 조건</strong></button><button type="button" data-my-notifications><span>${icon("bell")}</span><strong>알림</strong></button><button type="button" data-edit-profile><span>${icon("user-edit")}</span><strong>프로필 수정</strong></button><button type="button" data-install-app><span>${icon("download")}</span><strong>앱 설치</strong></button></section><p class="contribution">${s.returns}개의 분실물이 주인에게 돌아가도록 도왔어요.</p><section class="stats-grid"><div><strong>${s.allPosts}</strong><span>전체 게시물</span></div><div><strong>${s.foundPosts}</strong><span>습득물 등록</span></div><div><strong>${s.lostPosts}</strong><span>분실 신고</span></div><div><strong>${s.sentRequests}</strong><span>보낸 제보·요청</span></div><button type="button" data-open-received-history><strong>${s.receivedRequests}</strong><span>받은 제보·요청</span><small>기록 보기</small></button><button type="button" data-open-return-history><strong>${s.returns}</strong><span>반환 성공</span><small>기록 보기</small></button><button type="button" data-my-favorites><strong>${s.favorites}</strong><span>즐겨찾기</span><small>목록 보기</small></button><div><strong>${s.conditions}</strong><span>관심 조건</span></div></section><section class="notification-settings"><h3>알림 설정</h3><p>이 기기에서 확인할 알림을 선택하세요.</p><label><span>관심 조건과 비슷한 새 물품</span><input type="checkbox" data-notification-setting="newItems" ${n.newItems?'checked':''}></label><label><span>새 채팅 메시지</span><input type="checkbox" data-notification-setting="messages" ${n.messages?'checked':''}></label><label><span>습득 제보·반환 요청과 상태 변경</span><input type="checkbox" data-notification-setting="returns" ${n.returns?'checked':''}></label></section><div class="activity-grid"><section><h3>내 게시물</h3>${activePosts.length?activePosts.map(i=>`<article class="request-row"><strong>${escapeHtml(i.name)}</strong><span>${i.postType==='found'?'습득물':'분실 신고'} · 게시 중</span><div class="detail-actions"><button class="secondary-button" data-owner-edit="${i.id}">수정</button><button class="secondary-button" data-owner-complete="${i.id}">반환 완료</button><button class="danger-button" data-owner-delete="${i.id}">삭제</button></div></article>`).join(''):'<p>게시 중인 물품이 없습니다.</p>'}</section><section><h3>보낸 제보·요청</h3>${p.sent.length?p.sent.map(r=>requestCard(r)).join(''):'<p>보낸 제보·요청이 없습니다.</p>'}</section><section><h3>받은 제보·요청</h3>${activeReceived.length?activeReceived.map(r=>requestCard(r,true)).join(''):'<p>진행 중인 제보·요청이 없습니다.</p>'}</section><section id="my-chat-section"><h3>채팅</h3>${p.chats.length?p.chats.map(c=>`<button class="chat-list-item" data-open-chat="${c.id}" data-chat-name="${escapeHtml(c.itemName)}" data-chat-status="${c.status}"><strong>${escapeHtml(c.itemName)}</strong><span>${escapeHtml(c.lastMessage||'대화를 시작해보세요')} ${c.unread?`<b>${c.unread}</b>`:''}</span></button>`).join(''):'<p>채팅이 없습니다.</p>'}</section></div>`;
  document.querySelectorAll("[data-owner-edit]").forEach((button)=>button.insertAdjacentHTML("beforebegin",`<button class="secondary-button" data-renew-item="${button.dataset.ownerEdit}">30일 연장</button>`));
  activeReceived.forEach((request)=>{
    const completeButton=document.querySelector(`[data-owner-complete="${request.item_id}"]`);
    if(!completeButton)return;
    const status=document.createElement("span");status.className="status-chip";status.textContent="양쪽 반환 확인 진행 중";completeButton.replaceWith(status);
  });
  $("#my-page-content .notification-settings p")?.insertAdjacentHTML("afterend",`<div class="push-setting"><span><strong>휴대폰 푸시 알림 <em>${pushSubscribed?'권장 설정 완료':'권장'}</em></strong><small>${!pushState.supported?'이 브라우저에서는 지원하지 않아요.':pushState.permission==='denied'?'브라우저 설정에서 알림을 허용해 주세요.':pushSubscribed?'앱을 닫아도 새 알림을 받을 수 있어요.':'앱을 닫아도 채팅과 반환 알림을 받으려면 켜주세요.'}</small></span><div class="push-setting-actions"><button class="${pushSubscribed?'secondary-button':'primary-button'}" type="button" data-toggle-push ${pushSubscribed?'disabled':''}>${pushSubscribed?'켜짐 ✓':'푸시 켜기'}</button>${pushSubscribed?'<button class="secondary-button" type="button" data-test-push>테스트 알림</button>':''}</div></div>`);
  $("#my-page-content .notification-settings")?.insertAdjacentHTML("afterend",`<section class="account-settings"><h3>계정 보안</h3><div class="detail-actions"><button class="secondary-button" type="button" data-account-action="change-password">비밀번호 변경</button><button class="secondary-button" type="button" data-account-action="logout-all">모든 기기 로그아웃</button>${state.student?.isAdmin?'':`<button class="danger-button" type="button" data-account-action="deactivate">계정 비활성화</button>`}</div></section>`);
}

function openActivityHistory(type){
  const received=state.portal?.received||[];
  const rows=type==='returns'?received.filter(r=>r.status==='completed'):received;
  $("#activity-history-title").textContent=type==='returns'?"반환 성공 기록":"받은 제보·요청 기록";
  $("#activity-history-list").innerHTML=rows.length?rows.map(r=>requestCard(r,true)).join(''):`<div class="claims-empty">${type==='returns'?"완료된 전달 기록이 없습니다.":"받은 제보·요청 기록이 없습니다."}</div>`;
  activityHistoryDialog.showModal();
}
async function openChat(id,name,status='active'){const [messages, blockState]=await Promise.all([loadChatMessages(state.student.token,id),chatBlockState(state.student.token,id)]);const chat=state.portal?.chats?.find(c=>c.id===id);status=chat?.status||status;const seen=seenChatRooms();seen.add(id);try{localStorage.setItem(seenChatKey(),JSON.stringify([...seen]));}catch{}if(chat)chat.unread=0;updateChatBadge();if(!chatPage.hidden)renderChatInbox();const item=state.items.find(i=>i.id===chat?.itemId);$("#chat-title").textContent=name;$("#chat-counterpart").textContent=`상대: ${chatIdentity(chat)}`;$("#chat-item-context").innerHTML=item?`<button type="button" data-chat-item="${item.id}"><strong>${escapeHtml(item.name)}</strong><span>${escapeHtml(item.foundPlace)} · ${formatDate(item.foundDate)}</span></button>`:'';renderChatReceipt(chat);const chatForm=$("#chat-form");chatForm.elements.chatId.value=id;chatForm.hidden=status==='closed'||blockState!=='available';$("#unblock-chat-button").hidden=blockState!=='self';$("#chat-block-note").textContent=blockState==='self'?'차단한 상대입니다. 차단을 해제하면 다시 대화할 수 있어요.':blockState==='unavailable'?'현재 이 상대에게 메시지를 보낼 수 없어요.':'';$("#chat-closed-note").hidden=status!=='closed';$("#chat-messages").innerHTML=messages.length?messages.map(m=>`<div class="chat-message ${m.mine?'mine':''} ${m.sentAsAdmin?'admin-message':''}">${m.sentAsAdmin?'<strong>관리자</strong>':''}<p>${escapeHtml(m.message)}</p><time>${new Intl.DateTimeFormat('ko-KR',{hour:'2-digit',minute:'2-digit'}).format(new Date(m.createdAt))}${m.mine&&m.readAt?' · 읽음':''}</time></div>`).join(''):'<p class="claims-empty">아직 메시지가 없습니다.</p>';if(!chatDialog.open)chatDialog.showModal();$("#chat-messages").scrollTop=$("#chat-messages").scrollHeight;}

function renderChatInbox(){
  const chats=state.portal?.chats||[];
  $("#chat-inbox-list").innerHTML=chats.length?chats.map((chat)=>`<button class="chat-thread" type="button" data-open-chat="${chat.id}" data-chat-name="${escapeHtml(chat.itemName)}" data-chat-status="${chat.status}"><span class="chat-thread-avatar">${escapeHtml((chat.otherName||"?").trim().slice(0,1))}</span><span class="chat-thread-copy"><strong>${escapeHtml(chat.itemName)}</strong><small>${escapeHtml(chatIdentity(chat))}</small><span>${escapeHtml(chat.lastMessage||"대화를 시작해보세요")}</span></span><span class="chat-thread-meta"><span>${chat.status==='closed'?'종료됨':'1:1 대화'}</span>${chat.unread?`<b>${chat.unread}</b>`:''}</span></button>`).join(''):`<div class="chat-inbox-empty"><span class="paper-plane-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><path d="M21 3 9.8 14.2M21 3l-7.1 18-4.1-6.8L3 10.1 21 3Z" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></span><strong>아직 대화가 없습니다.</strong><p>습득 제보나 반환 요청을 보내거나 받으면 이곳에 채팅방이 표시됩니다.</p></div>`;
  document.querySelectorAll("#chat-inbox-list .chat-thread[data-chat-status='closed']").forEach((button)=>{
    const row=document.createElement("article");row.className="chat-thread-row";button.replaceWith(row);row.append(button);
    const remove=document.createElement("button");remove.type="button";remove.className="chat-thread-delete";remove.dataset.deleteClosedChat=button.dataset.openChat;remove.textContent="삭제";remove.setAttribute("aria-label","종료된 채팅 삭제");row.append(remove);
  });
}

function findDuplicate(values) {
  const targetDate = values.foundDate ? new Date(`${values.foundDate}T00:00:00`).getTime() : null;
  return state.items.find((item) => item.id !== values.itemId && item.category === values.category &&
    (item.foundPlace === values.foundPlace || item.name.includes(values.name) || values.name.includes(item.name)) &&
    (targetDate === null ? !item.foundDate : Boolean(item.foundDate) && Math.abs(new Date(`${item.foundDate}T00:00:00`).getTime() - targetDate) <= 2 * 86400000));
}

function showPhotoPreview(source) {
  photoPreviewImage.src = source;
  photoPreview.hidden = false;
  uploadZone.hidden = true;
}

function hidePhotoPreview() {
  photoInput.value = "";
  photoPreviewImage.removeAttribute("src");
  photoPreview.hidden = true;
  uploadZone.hidden = false;
}

async function previewSelectedPhoto(file) {
  if (!file) return;
  try {
    showPhotoPreview(await fileToDataUrl(file));
  } catch (error) {
    hidePhotoPreview();
    showToast(error.message);
  }
}

async function refreshFromServer() {
  if (!serverEnabled) return;
  state.items = await loadServerItems();
  render();
}

async function removeItem(itemId, message) {
  const item = state.items.find((candidate) => candidate.id === itemId);
  if (serverEnabled) {
    await deleteServerItem(item, studentAdminToken());
    await refreshFromServer();
  } else {
    state.items = state.items.filter((candidate) => candidate.id !== itemId);
    ItemRepository.save(state.items);
  }
  detailDialog.close();
  render();
  showToast(message);
}

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 2200);
}

document.addEventListener("click", async (event) => {
  if(event.target.closest("#mobile-menu-button")){
    setMobileMenu(!topActions.classList.contains("mobile-open"));
    return;
  }
  if(topActions?.classList.contains("mobile-open")){
    if(event.target.closest("#top-actions .nav-button") || !event.target.closest("#top-actions")) setMobileMenu(false);
  }
  const itemCard = event.target.closest("[data-item-id]");
  const similar = event.target.closest("[data-similar-id]");
  const edit = event.target.closest("[data-edit-item]");
  const remove = event.target.closest("[data-delete-item]");
  const returned = event.target.closest("[data-return-item]");
  const claim = event.target.closest("[data-claim-item]");
  const cancelClaim = event.target.closest("[data-cancel-claim]");
  const adminOpenItem = event.target.closest("[data-admin-open-item]");
  const favorite = event.target.closest("[data-favorite-id]");
  const requestReturn = event.target.closest("[data-request-return]");
  const deleteCondition = event.target.closest("[data-delete-condition]");
  const returnAction=event.target.closest("[data-return-action]"); const openChatButton=event.target.closest("[data-open-chat]");
  const scheduleMeeting=event.target.closest("[data-schedule-return]");
  const openNotification=event.target.closest("[data-open-notification]"); const favoriteOpen=event.target.closest("[data-favorite-open]");
  const deleteNotification=event.target.closest("[data-delete-notification]");
  const notificationAction=event.target.closest("[data-notification-action]"); const reportItem=event.target.closest("[data-report-item]"); const renewItem=event.target.closest("[data-renew-item]");
  const reportAction=event.target.closest("[data-report-action]");
  const reportedChat=event.target.closest("[data-open-reported-chat]");
  const accountAction=event.target.closest("[data-account-action]");
  const resetPassword=event.target.closest("[data-reset-password]"); const adminChatRow=event.target.closest("[data-admin-chat-index]");
  const ownerEdit=event.target.closest("[data-owner-edit]"); const ownerDelete=event.target.closest("[data-owner-delete]"); const ownerComplete=event.target.closest("[data-owner-complete]"); const chatItem=event.target.closest("[data-chat-item]"); const adminChatItem=event.target.closest("[data-admin-chat-item]"); const deleteSentReturn=event.target.closest("[data-delete-sent-return]"); const deleteClosedChat=event.target.closest("[data-delete-closed-chat]");
  if (event.target.closest("[data-open-form]")) { if (state.isAdmin) { resetFormForCreate("found"); formDialog.showModal(); } }
  if (event.target.closest("[data-close]")) formDialog.close();
  if (event.target.closest("[data-close-login]")) loginDialog.close();
  if (event.target.closest("[data-close-claim]")) claimDialog.close();
  if (event.target.closest("[data-close-cancel-claim]")) cancelClaimDialog.close();
  if (event.target.closest("[data-close-claims]")) claimsDialog.close();
  if (event.target.closest("[data-close-inquiries]")) inquiriesDialog.close();
  if (event.target.closest("[data-close-student-login]")) studentLoginDialog.close();
  if (event.target.closest("[data-close-student-accounts]")) studentAccountsDialog.close();
  if (event.target.closest("[data-close-password-reset]")) passwordResetDialog.close();
  if (event.target.closest("[data-close-admin-chats]")) adminChatsDialog.close();
  if (event.target.closest("[data-close-admin-chat-detail]")) adminChatDetailDialog.close();
  if (event.target.closest("[data-close-admin-page]")) { adminPage.hidden=true; document.querySelectorAll(".bottom-nav-button").forEach(b=>b.classList.toggle("active",b.id==="home-nav-button")); }
  if (event.target.closest("[data-close-return-request]")) returnRequestDialog.close();
  if (event.target.closest("[data-close-meeting]")) meetingDialog.close();
  if (event.target.closest("[data-close-favorites]")) favoritesDialog.close();
  if (event.target.closest("[data-close-conditions]")) conditionsDialog.close();
  if (event.target.closest("[data-close-notifications]")) notificationsDialog.close();
  if (event.target.closest("[data-close-admin-operations]")) adminOperationsDialog.close();
  if (event.target.closest("[data-close-activity-history]")) activityHistoryDialog.close();
  if (event.target.closest("[data-close-return-requests]")) returnRequestsDialog.close();
  if(event.target.closest("[data-close-my-page]")){myPageDialog.hidden=true;selectBottomNav("home-nav-button");document.querySelector(`[data-board="${state.board}"]`)?.classList.add("active");}if(event.target.closest("[data-close-chat-page]")){chatPage.hidden=true;selectBottomNav("home-nav-button");}if(event.target.closest("[data-close-profile]"))profileDialog.close();if(event.target.closest("[data-close-chat]"))chatDialog.close();
  if(event.target.closest("[data-close-theme]"))themeDialog.close();
  if (event.target.closest("[data-close-help]")) helpDialog.close();
  if (event.target.closest("[data-close-detail]")) detailDialog.close();
  if (itemCard && !favorite) openDetail(itemCard.dataset.itemId);
  if (similar) { detailDialog.close(); openDetail(similar.dataset.similarId); }
  if (edit) openEditForm(edit.dataset.editItem);
  if (remove && state.isAdmin && confirm("이 게시물을 삭제할까요?")) await removeItem(remove.dataset.deleteItem, "게시물을 삭제했어요.");
  if (returned && state.isAdmin && confirm("반환 완료 처리하면 일반 목록에서 숨겨집니다. 계속할까요?")) {
    if (serverEnabled) { await completeServerItem(returned.dataset.returnItem, studentAdminToken()); await refreshFromServer(); }
    else { const item=state.items.find((x)=>x.id===returned.dataset.returnItem); if(item) item.status="completed"; ItemRepository.save(state.items); }
    detailDialog.close(); render(); showToast("반환 완료 처리했어요.");
  }
  if (favorite) {
    event.preventDefault(); event.stopPropagation(); if (!requireStudent("즐겨찾기를 사용하려면 로그인해 주세요.")) return;
    try { await toggleFavorite(state.student.token, favorite.dataset.favoriteId); await refreshStudentDashboard(); renderFavorites(); showToast("관심목록을 업데이트했어요."); } catch (error) { showToast(error.message); }
  }
  if (requestReturn) {
    const item=state.items.find(candidate=>candidate.id===requestReturn.dataset.requestReturn); const tip=requestFlow(item)==="tip";
    if (!requireStudent(tip?"습득 제보를 보내려면 로그인해 주세요.":"반환 요청을 보내려면 로그인해 주세요.")) return;
    const requestForm=$("#return-request-form");requestForm.reset();requestForm.elements.itemId.value=requestReturn.dataset.requestReturn;$("#return-request-error").textContent="";
    $("#request-unknown-option").hidden = tip;
    requestForm.elements.confirmation.required = true;
    requestForm.elements.confirmation.maxLength = 300;
    $("#request-dialog-eyebrow").textContent=tip?"비슷한 물건을 주웠어요":"내 물건 같아요";
    $("#request-dialog-title").textContent=tip?"습득 제보":"반환 요청";
    $("#request-dialog-copy").textContent=tip?"어디서 언제 발견했는지와 물건의 특징을 알려주세요. 제보를 보내면 분실자와 바로 채팅할 수 있습니다.":"본인 물건임을 확인할 수 있는 특징을 적어주세요. 요청을 보내면 보관자와 바로 채팅할 수 있습니다.";
    $("#request-confirmation-label").textContent=tip?"발견 상황과 특징 *":"본인 물건임을 확인할 내용 *";
    requestForm.elements.confirmation.placeholder=tip?"예: 오늘 점심시간에 2층 복도에서 주웠고 검정색 케이스입니다.":"예: 케이스 안쪽에 이름 스티커가 있습니다.";
    $("#request-submit-button").textContent=tip?"습득 제보 보내기":"반환 요청 보내기";
    detailDialog.close(); returnRequestDialog.showModal();
  }
  if (deleteCondition) {
    try { await deleteInterestCondition(state.student.token, deleteCondition.dataset.deleteCondition); await refreshStudentDashboard(); renderConditions(); } catch(error) { showToast(error.message); }
  }
  if(returnAction){if(returnAction.dataset.returnAction==="confirm-receipt"&&!confirm("물건을 실제로 받았나요?"))return;try{await returnRequestAction(state.student.token,returnAction.dataset.requestId,returnAction.dataset.returnAction);await refreshPortal();renderMyPage();await refreshStudentDashboard();if(returnAction.dataset.returnAction==="confirm-receipt"&&chatDialog.open)chatDialog.close();if(returnAction.dataset.returnAction==="accept"&&chatDialog.open)await openChat($("#chat-form").elements.chatId.value,$("#chat-title").textContent);showToast("상태를 변경했어요.");}catch(error){showToast(error.message);}}
  if(scheduleMeeting){const request=[...(state.portal?.sent||[]),...(state.portal?.received||[])].find(value=>String(value.id)===String(scheduleMeeting.dataset.scheduleReturn));const meetingForm=$("#meeting-form");meetingForm.reset();meetingForm.elements.requestId.value=scheduleMeeting.dataset.scheduleReturn;if(request?.meeting_at)meetingForm.elements.meetingAt.value=new Date(new Date(request.meeting_at).getTime()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,16);meetingForm.elements.meetingAt.min=new Date(Date.now()+5*60000-new Date().getTimezoneOffset()*60000).toISOString().slice(0,16);meetingForm.elements.meetingPlace.value=request?.meeting_place||"";meetingDialog.showModal();}
  if(deleteSentReturn&&confirm("완료된 제보·요청 기록을 마이페이지에서 삭제할까요?")){try{await deleteSentReturnHistory(state.student.token,deleteSentReturn.dataset.deleteSentReturn);await refreshPortal();renderMyPage();showToast("완료된 제보·요청 기록을 삭제했어요.");}catch(error){showToast(error.message);}}
  if(deleteClosedChat&&confirm("종료된 채팅을 내 목록에서 삭제할까요?")){try{await deleteClosedChatFromList(state.student.token,deleteClosedChat.dataset.deleteClosedChat);await refreshPortal();renderChatInbox();showToast("종료된 채팅을 목록에서 삭제했어요.");}catch(error){showToast(error.message);}return;}
  if(openChatButton){try{await openChat(openChatButton.dataset.openChat,openChatButton.dataset.chatName,openChatButton.dataset.chatStatus);}catch(error){showToast(error.message);}}
  if(openNotification){await navigateFromNotification(openNotification.dataset.openNotification);}
  if(deleteNotification){try{await deleteStudentNotification(state.student.token,deleteNotification.dataset.deleteNotification);await refreshStudentDashboard();renderNotifications();showToast("알림을 삭제했어요.");}catch(error){showToast(error.message);}}
  if(notificationAction){if(notificationAction.dataset.notificationAction==='delete-all'&&!confirm("모든 알림을 삭제할까요?"))return;try{await studentNotificationAction(state.student.token,notificationAction.dataset.notificationAction);await refreshStudentDashboard();renderNotifications();showToast(notificationAction.dataset.notificationAction==='read-all'?"모든 알림을 읽음 처리했어요.":"모든 알림을 삭제했어요.");}catch(error){showToast(error.message);}}
  if(reportItem){if(!requireStudent("게시물을 신고하려면 로그인해 주세요."))return;const reason=prompt("게시물 신고 사유를 입력해 주세요.");if(reason){try{await reportContent(state.student.token,"item",reportItem.dataset.reportItem,reason);detailDialog.close();showToast("관리자에게 신고를 보냈어요.");}catch(error){showToast(error.message);}}}
  if(renewItem){try{await renewStudentItem(state.student.token,renewItem.dataset.renewItem);showToast("게시 기간을 30일 연장했어요.");}catch(error){showToast(error.message);}}
  if(reportAction){try{await runAdminOperation(studentAdminToken(),reportAction.dataset.reportAction,reportAction.dataset.reportId,reportAction.dataset.value||null);await openAdminOperations();showToast("신고를 처리했어요.");}catch(error){showToast(error.message);}}
  if(reportedChat){try{const rooms=await loadAdminChats(studentAdminToken());const room=rooms.find(value=>String(value.id)===String(reportedChat.dataset.openReportedChat));if(!room)throw new Error("신고된 채팅방을 찾을 수 없어요.");adminOperationsDialog.close();openAdminChat(room);}catch(error){showToast(error.message);}}
  if(accountAction){const action=accountAction.dataset.accountAction;try{if(action==='change-password'){const current=prompt("현재 비밀번호를 입력해 주세요.");if(!current)return;const next=prompt("새 비밀번호를 8자 이상 입력해 주세요.");if(!next)return;await studentAccountAction(state.student.token,action,current,next);showToast("비밀번호를 변경했어요.");}else{const warning=action==='deactivate'?"계정을 비활성화하면 관리자 복구 전까지 로그인할 수 없습니다. 계속할까요?":"모든 기기의 로그인을 종료할까요?";if(!confirm(warning))return;await studentAccountAction(state.student.token,action);clearStudentSession();showToast(action==='deactivate'?"계정을 비활성화했어요.":"모든 기기에서 로그아웃했어요.");}}catch(error){showToast(error.message);}}
  if(favoriteOpen&&!favoriteOpen.disabled){favoritesDialog.close();openDetail(favoriteOpen.dataset.favoriteOpen);}
  if(chatItem){chatDialog.close();openDetail(chatItem.dataset.chatItem);}
  if(adminChatItem){adminChatDetailDialog.close();openDetail(adminChatItem.dataset.adminChatItem);}
  if(resetPassword){const form=$("#password-reset-form");form.reset();form.elements.studentId.value=resetPassword.dataset.resetPassword;$("#password-reset-student").textContent=`${resetPassword.dataset.resetPassword} · ${resetPassword.dataset.studentName}`;$("#password-reset-error").textContent="";studentAccountsDialog.close();passwordResetDialog.showModal();}
  if(adminChatRow){const rooms=JSON.parse($("#admin-chats-list").dataset.rooms||"[]");openAdminChat(rooms[Number(adminChatRow.dataset.adminChatIndex)]);}
  if(ownerEdit){myPageDialog.hidden=true;openEditForm(ownerEdit.dataset.ownerEdit,true);}
  if(ownerDelete&&confirm("내 게시물을 삭제할까요?")){try{await manageStudentOwnItem(state.student.token,ownerDelete.dataset.ownerDelete,"delete");await refreshFromServer();await refreshPortal();renderMyPage();showToast("게시물을 삭제했어요.");}catch(error){showToast(error.message);}}
  if(ownerComplete&&confirm("반환 완료 처리하면 게시물이 일반 목록에서 숨겨집니다. 계속할까요?")){try{await manageStudentOwnItem(state.student.token,ownerComplete.dataset.ownerComplete,"complete");await refreshFromServer();await refreshPortal();renderMyPage();showToast("반환 완료 처리했어요.");}catch(error){showToast(error.message);}}
  if(event.target.closest("#edit-profile-button,[data-edit-profile]")){const p=state.portal.profile,f=$("#profile-form");f.elements.nickname.value=p.nickname||"";f.elements.profileImage.value=p.profile_image||"";f.elements.bio.value=p.bio||"";f.elements.grade.value=p.grade||"";f.elements.classNumber.value=p.class_number||"";f.elements.chatAnonymous.checked=Boolean(p.chat_anonymous);profileDialog.showModal();}
  if(event.target.closest("[data-theme-settings]")){applyTheme(localStorage.getItem(THEME_KEY)||"navy");themeDialog.showModal();}
  const themeChoice=event.target.closest("[data-theme-choice]");if(themeChoice){applyTheme(themeChoice.dataset.themeChoice);showToast("테마를 변경했어요.");}
  if(event.target.closest("[data-my-favorites]"))$("#favorites-button").click();
  if(event.target.closest("[data-open-received-history]"))openActivityHistory("received");
  if(event.target.closest("[data-open-return-history]"))openActivityHistory("returns");
  if(event.target.closest("[data-my-notifications]"))$("#notifications-button").click();
  if(event.target.closest("[data-my-conditions]")){try{await refreshStudentDashboard();renderConditions();conditionsDialog.showModal();}catch(error){showToast(error.message);}}
  if (claim) {
    const item = state.items.find((candidate) => candidate.id === claim.dataset.claimItem);
    const claimForm = $("#claim-form");
    claimForm.reset();
    claimForm.elements.itemId.value = claim.dataset.claimItem;
    const hasQuestion = Boolean(item?.privateQuestion && item?.privateAnswer);
    $("#claim-private-question").hidden = !hasQuestion;
    $("#claim-answer-field").hidden = !hasQuestion;
    claimForm.elements.privateAnswer.required = hasQuestion;
    if (hasQuestion) $("#claim-private-question").innerHTML = `<strong>본인 확인 질문</strong><br>${escapeHtml(item.privateQuestion)}`;
    detailDialog.close();
    claimDialog.showModal();
  }
  if (cancelClaim) {
    const cancelForm = $("#cancel-claim-form");
    cancelForm.reset();
    cancelForm.elements.itemId.value = cancelClaim.dataset.cancelClaim;
    $("#cancel-claim-error").textContent = "";
    detailDialog.close();
    cancelClaimDialog.showModal();
  }
  if (adminOpenItem) { claimsDialog.close(); openDetail(adminOpenItem.dataset.adminOpenItem); }
});

$("#student-access-button").addEventListener("click", async () => {
  if (state.student) {
    if (!confirm(`${state.student.studentId} ${state.student.studentName} 계정에서 로그아웃할까요?`)) return;
    try { if (serverEnabled) await signOutStudent(state.student.token); } catch { /* 로컬 세션은 항상 정리 */ }
    clearStudentSession();
    showToast("로그아웃했어요.");
    return;
  }
  $("#student-login-error").textContent = "";
  $("#student-login-form").reset();
  studentLoginDialog.showModal();
});

async function handleStudentAccess(mode) {
  const studentForm = $(`#student-${mode}-form`);
  const errorMessage = $(`#student-${mode}-error`);
  const values = Object.fromEntries(new FormData(studentForm));
  errorMessage.textContent = "";
  try {
    if (!serverEnabled) throw new Error("학생 계정은 서버에 연결된 사이트에서 이용할 수 있어요.");
    if (mode === "signup" && !values.passwordConfirm) throw new Error("비밀번호 확인을 입력해 주세요.");
    if (mode === "signup" && values.password !== values.passwordConfirm) throw new Error("비밀번호가 서로 일치하지 않아요.");
    if (mode === "signup" && !values.privacyConsent) throw new Error("개인정보 수집·이용 안내에 동의해 주세요.");
    const student = mode === "signup"
      ? await createStudentAccount(values.studentId.trim(), values.studentName.trim(), values.password)
      : await signInStudent(values.studentId.trim(), values.studentName.trim(), values.password);
    saveStudentSession(student);
    await refreshStudentDashboard();
    showToast(mode === "signup" ? "회원가입과 로그인이 완료됐어요." : "로그인했어요.");
    await refreshPushRequirement({ prompt: true });
  } catch (error) { errorMessage.textContent = error.message; }
}

$("#student-login-form").addEventListener("submit", async (event) => { event.preventDefault(); await handleStudentAccess("login"); });
$("#student-signup-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  await handleStudentAccess("signup");
});
$("#student-signup-button").addEventListener("click", () => {
  $("#student-signup-form").reset();
  $("#student-signup-error").textContent = "";
  studentLoginDialog.close();
  $("#student-signup-dialog").showModal();
});
$("#student-back-to-login").addEventListener("click", () => {
  $("#student-signup-dialog").close();
  studentLoginDialog.showModal();
});
$("[data-close-student-signup]").addEventListener("click", () => $("#student-signup-dialog").close());

$("#student-accounts-button").addEventListener("click", async () => {
  try {
    renderStudentAccounts(serverEnabled ? await loadAdminStudentAccounts(studentAdminToken()) : []);
    studentAccountsDialog.showModal();
  } catch (error) { showToast(error.message); }
});

$("#student-accounts-list").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-student-status]");
  if (!button) return;
  try {
    await updateStudentAccountStatus(button.dataset.studentId, button.dataset.studentStatus, studentAdminToken());
    renderStudentAccounts(await loadAdminStudentAccounts(studentAdminToken()));
    showToast(button.dataset.studentStatus === "approved" ? "학생 계정을 승인했어요." : "학생 계정 이용을 제한했어요.");
  } catch (error) { showToast(error.message); }
});

$("#return-request-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const values=Object.fromEntries(new FormData(event.currentTarget));
  const tip=requestFlow(values.itemId)==="tip";
  const confirmation = !tip && values.unknownFeature
    ? (unknownFeatureNotice + " " + values.confirmation.trim()).trim()
    : values.confirmation;
  try { await createReturnRequest(state.student.token, values.itemId, confirmation); returnRequestDialog.close(); await Promise.all([refreshStudentDashboard(),refreshPortal()]); showToast(tip?"습득 제보를 보냈어요. 분실자와 바로 채팅할 수 있습니다.":"반환 요청이 접수됐어요. 보관자와 바로 채팅할 수 있습니다."); }
  catch(error) { $("#return-request-error").textContent=error.message; }
});

$("#meeting-form").addEventListener("submit",async(event)=>{event.preventDefault();const values=Object.fromEntries(new FormData(event.currentTarget));try{await scheduleReturnMeeting(state.student.token,values.requestId,new Date(values.meetingAt).toISOString(),values.meetingPlace);meetingDialog.close();await Promise.all([refreshPortal(),refreshStudentDashboard()]);renderMyPage();showToast("반환 약속을 저장하고 상대에게 알렸어요.");}catch(error){$("#meeting-error").textContent=error.message;}});

$("#access-large-text").addEventListener("change",event=>applyAccessibility({...currentAccessibility(),largeText:event.currentTarget.checked}));
$("#access-high-contrast").addEventListener("change",event=>applyAccessibility({...currentAccessibility(),highContrast:event.currentTarget.checked}));

$("#favorites-button").addEventListener("click", async () => {
  if (!requireStudent("관심목록을 보려면 로그인해 주세요.")) return;
  try { await refreshStudentDashboard(); renderFavorites(); favoritesDialog.showModal(); } catch(error) { showToast(error.message); }
});

$("#notifications-button").addEventListener("click", async () => {
  if (!requireStudent("알림을 보려면 로그인해 주세요.")) return;
  try { await refreshStudentDashboard(); renderNotifications(); notificationsDialog.showModal(); } catch(error) { showToast(error.message); }
});

const publicSiteUrl = new URL("/", location.origin).href;
$("#qr-button").addEventListener("click", () => {
  qrDialog.querySelector(".qr-url").textContent = publicSiteUrl;
  qrDialog.querySelector("img").src = `https://api.qrserver.com/v1/create-qr-code/?size=320x320&data=${encodeURIComponent(publicSiteUrl)}`;
  qrDialog.showModal();
});
$("#copy-site-link-button").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(publicSiteUrl); showToast("사이트 링크를 복사했어요."); }
  catch { showToast("주소를 길게 눌러 복사해 주세요."); }
});
$("#share-site-button").addEventListener("click", async () => {
  if (!navigator.share) return navigator.clipboard.writeText(publicSiteUrl).then(() => showToast("사이트 링크를 복사했어요.")).catch(() => showToast("공유 기능을 사용할 수 없어요."));
  try { await navigator.share({ title: "운정 Lost & Found", text: "운정고 교내 분실물 게시판", url: publicSiteUrl }); } catch (error) { if (error.name !== "AbortError") showToast("공유하지 못했어요."); }
});

$("#open-conditions-button").addEventListener("click", () => { favoritesDialog.close(); renderConditions(); conditionsDialog.showModal(); });
$("#condition-form").addEventListener("submit", async (event) => {
  event.preventDefault(); const values=Object.fromEntries(new FormData(event.currentTarget));
  if (!Object.values(values).some(Boolean)) return showToast("관심 조건을 하나 이상 입력해 주세요.");
  try { await saveInterestCondition(state.student.token, values); event.currentTarget.reset(); await refreshStudentDashboard(); renderConditions(); showToast("관심 조건을 저장했어요."); } catch(error) { showToast(error.message); }
});

$("#return-requests-button").addEventListener("click", async () => {
  try { renderAdminReturnRequests(await loadAdminReturnRequests(studentAdminToken())); returnRequestsDialog.showModal(); } catch(error) { showToast(error.message); }
});

$("#return-requests-list").addEventListener("change", async (event) => {
  const select=event.target.closest("[data-request-status]"); if(!select) return;
  try { await updateReturnRequestStatus(select.dataset.requestStatus,select.value,studentAdminToken()); renderAdminReturnRequests(await loadAdminReturnRequests(studentAdminToken())); await refreshFromServer(); showToast("반환 요청 상태를 변경했어요."); } catch(error) { showToast(error.message); }
});

function selectBottomNav(id){document.querySelectorAll(".bottom-nav-button").forEach((button)=>{const active=button.id===id;button.classList.toggle("active",active);button.setAttribute("aria-selected",String(active));});}
async function openStudentPage(){if(!requireStudent("마이페이지를 보려면 로그인해 주세요."))return;try{await refreshPortal();await refreshPushRequirement();renderMyPage();chatPage.hidden=true;adminPage.hidden=true;myPageDialog.hidden=false;myPageDialog.scrollTop=0;selectBottomNav("my-page-button");}catch(error){showToast(error.message);}}
async function openChatPage(){if(!requireStudent("채팅을 보려면 로그인해 주세요."))return;try{await refreshPortal();renderChatInbox();myPageDialog.hidden=true;adminPage.hidden=true;chatPage.hidden=false;chatPage.scrollTop=0;selectBottomNav("chat-nav-button");}catch(error){showToast(error.message);}}
async function navigateFromNotification(notificationId){
  const notification=state.dashboard.notifications.find(n=>String(n.id)===String(notificationId));
  if(!notification)return;
  if(!notification.is_read){try{await studentNotificationAction(state.student.token,"read",notification.id);notification.is_read=true;render();}catch{/* 이동은 계속 진행 */}}
  notificationsDialog.close();
  if(notification.message.includes("채팅")){
    await openChatPage();
    return;
  }
  const item=notification.item_id&&state.items.find(candidate=>candidate.id===notification.item_id);
  if(item){
    myPageDialog.hidden=true;chatPage.hidden=true;adminPage.hidden=true;
    state.board=item.postType;
    document.querySelectorAll("[data-board]").forEach(tab=>{const active=tab.dataset.board===state.board;tab.classList.toggle("active",active);tab.setAttribute("aria-selected",String(active));});
    selectBottomNav("home-nav-button");render();openDetail(item.id);
    return;
  }
  await openStudentPage();
  if(notification.message.includes("새로운 반환 요청")||notification.message.includes("새로운 습득 제보"))openActivityHistory("received");
  else if(notification.message.includes("반환 완료"))openActivityHistory("returns");
  else document.querySelector("#my-page-content .activity-grid")?.scrollIntoView({behavior:"smooth",block:"start"});
}
$("#my-page-button").addEventListener("click",openStudentPage);
$("#chat-nav-button").addEventListener("click",openChatPage);
$("#home-nav-button").addEventListener("click",()=>{myPageDialog.hidden=true;chatPage.hidden=true;adminPage.hidden=true;selectBottomNav("home-nav-button");window.scrollTo({top:0,behavior:"smooth"});});
$("#admin-page-button").addEventListener("click",()=>{if(!state.isAdmin)return;myPageDialog.hidden=true;chatPage.hidden=true;adminPage.hidden=false;adminPage.scrollTop=0;selectBottomNav("admin-page-button");});
$("#profile-form").addEventListener("submit",async event=>{event.preventDefault();try{await updateStudentProfile(state.student.token,Object.fromEntries(new FormData(event.currentTarget)));await refreshPortal();renderMyPage();profileDialog.close();showToast("프로필을 저장했어요.");}catch(error){showToast(error.message);}});
$("#chat-form").addEventListener("submit",async event=>{event.preventDefault();const f=event.currentTarget;try{await sendChatMessage(state.student.token,f.elements.chatId.value,f.elements.message.value);const id=f.elements.chatId.value,name=$("#chat-title").textContent;f.elements.message.value="";await openChat(id,name);}catch(error){showToast(error.message);}});
$("#unblock-chat-button").addEventListener("click", async () => {
  if (!confirm("이 상대의 차단을 해제할까요? 신고 기록은 유지됩니다.")) return;
  const chatId = $("#chat-form").elements.chatId.value;
  try {
    await chatBlockState(state.student.token, chatId, true);
    await openChat(chatId, $("#chat-title").textContent);
    showToast("차단을 해제했어요.");
  } catch (error) { showToast(error.message); }
});
$("#report-chat-button").addEventListener("click",async()=>{const reason=prompt("신고 사유를 입력해 주세요. 신고 시 상대방도 차단됩니다.");if(!reason)return;try{await reportChat(state.student.token,$("#chat-form").elements.chatId.value,reason,true);chatDialog.close();showToast("신고하고 사용자를 차단했어요.");}catch(error){showToast(error.message);}});
$("#password-reset-form").addEventListener("submit",async event=>{event.preventDefault();const form=event.currentTarget;const studentId=form.elements.studentId.value;const password=form.elements.newPassword.value;const confirmation=form.elements.newPasswordConfirm.value;$("#password-reset-error").textContent="";if(password!==confirmation){$("#password-reset-error").textContent="비밀번호가 서로 일치하지 않습니다.";return;}try{await resetStudentPassword(studentId,password,studentAdminToken());passwordResetDialog.close();showToast("학생 비밀번호를 초기화했어요. 기존 로그인은 모두 종료됩니다.");}catch(error){$("#password-reset-error").textContent=error.message;}});
$("#admin-chat-form").addEventListener("submit",async event=>{event.preventDefault();const f=event.currentTarget;try{await sendAdminChatMessage(studentAdminToken(),f.elements.chatId.value,f.elements.message.value);f.elements.message.value="";const rooms=await loadAdminChats(studentAdminToken());renderAdminChats(rooms);const room=rooms.find(value=>value.id===f.elements.chatId.value);if(room)openAdminChat(room);showToast("관리자 이름으로 메시지를 보냈어요.");}catch(error){showToast(error.message);}});
setInterval(async () => {
  if (!state.student || !chatDialog.open) return;
  const id = $("#chat-form").elements.chatId.value;
  try {
    await refreshPortal();
    if (!chatDialog.open || $("#chat-form").elements.chatId.value !== id) return;
    await openChat(id, $("#chat-title").textContent);
  } catch { /* Retry on the next refresh. */ }
}, 4000);

$("#admin-access-button").addEventListener("click", () => {
  if (state.isAdmin) $("#admin-page-button").click();
  else if (state.student?.isAdmin) { state.studentAdminEnabled = true; render(); showToast("관리자 모드로 전환했어요."); }
  else { $("#login-error").textContent = ""; $("#login-form").reset(); loginDialog.showModal(); }
});

$("#login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  $("#login-error").textContent = "";
  try {
    if (serverEnabled) {
      await signInAdmin(event.currentTarget.elements.password.value);
    } else throw new Error("서버가 연결된 배포 사이트에서 이용해 주세요.");
    state.authAdmin = true;
    state.isAdmin = true;
    if (!serverEnabled) sessionStorage.setItem(ADMIN_SESSION_KEY, "true");
    loginDialog.close();
    render();
    showToast("관리자 모드로 전환했어요.");
  } catch (error) {
    $("#login-error").textContent = error.message;
  }
});

$("#admin-logout-button").addEventListener("click", async () => {
  if (state.authAdmin) await signOutAdmin();
  state.authAdmin = false;
  state.studentAdminEnabled = false;
  state.isAdmin = false;
  adminPage.hidden = true;
  sessionStorage.removeItem(ADMIN_SESSION_KEY);
  render();
  showToast("일반 보기로 돌아왔어요.");
});

$("#claim-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(event.currentTarget));
  const item = state.items.find((candidate) => candidate.id === values.itemId);
  if (!item || item.claim) return;
  try {
    if (serverEnabled) {
      await createServerClaim(item.id, values.studentId.trim(), values.studentName.trim(), values.privateAnswer);
      await refreshFromServer();
    } else {
      if (item.privateAnswer && normalizeAnswer(values.privateAnswer) !== normalizeAnswer(item.privateAnswer)) throw new Error("본인 확인 답변이 맞지 않아요.");
      item.claim = { studentId: values.studentId.trim(), studentName: values.studentName.trim(), claimedAt: new Date().toISOString() };
      ItemRepository.save(state.items);
    }
    claimDialog.close();
    render();
    showToast("찾으러 간다고 표시했어요.");
  } catch (error) {
    showToast(error.message);
  }
});

$("#cancel-claim-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(event.currentTarget));
  const item = state.items.find((candidate) => candidate.id === values.itemId);
  try {
    if (serverEnabled) {
      await cancelServerClaim(item.id, values.studentId.trim(), values.studentName.trim());
      await refreshFromServer();
    } else {
      if (!item?.claim || item.claim.studentId !== values.studentId.trim() || item.claim.studentName !== values.studentName.trim()) throw new Error("예약 정보가 일치하지 않아요.");
      delete item.claim;
      ItemRepository.save(state.items);
    }
    cancelClaimDialog.close();
    render();
    showToast("수령 예약을 취소했어요.");
  } catch (error) {
    $("#cancel-claim-error").textContent = error.message;
  }
});

$("#claims-list-button").addEventListener("click", async () => {
  try {
    renderClaimsList(serverEnabled ? await loadAdminClaims(studentAdminToken()) : null);
    claimsDialog.showModal();
  } catch (error) { showToast(error.message); }
});

$("#inquiries-list-button").addEventListener("click", async () => {
  try {
    const inquiries = serverEnabled ? await loadAdminInquiries(studentAdminToken()) : JSON.parse(localStorage.getItem("school-inquiries") || "[]");
    renderInquiriesList(inquiries);
    inquiriesDialog.showModal();
  } catch (error) { showToast(error.message); }
});

$("#inquiries-list").addEventListener("submit", async (event) => {
  const replyForm=event.target.closest("[data-inquiry-reply-form]");
  if(!replyForm)return;
  event.preventDefault();
  const button=replyForm.querySelector("button[type='submit']");
  button.disabled=true;
  try{await replyToInquiry(studentAdminToken(),replyForm.dataset.inquiryReplyForm,replyForm.elements.reply.value);renderInquiriesList(await loadAdminInquiries(studentAdminToken()));showToast("문의 답변을 학생 알림으로 보냈어요.");}
  catch(error){showToast(error.message);}
  finally{button.disabled=false;}
});

$("#student-account-search").addEventListener("input",(event)=>{
  const query=event.currentTarget.value.trim().toLowerCase();
  const rows=[...document.querySelectorAll("#student-accounts-list [data-account-search]")];
  let visible=0;
  rows.forEach((row)=>{const matches=!query||row.dataset.accountSearch.includes(query);row.hidden=!matches;if(matches)visible+=1;});
  $("#student-account-search-result").textContent=query?`${visible}명`:"";
});

$("#admin-chats-button").addEventListener("click",async()=>{try{renderAdminChats(await loadAdminChats(studentAdminToken()));adminChatsDialog.showModal();}catch(error){showToast(error.message);}});
$("#admin-operations-button").addEventListener("click",async()=>{try{await openAdminOperations();}catch(error){showToast(error.message);}});
$("#admin-export-button").addEventListener("click",async()=>{try{await downloadOperationsCsv();showToast("운영 자료 CSV를 저장했어요.");}catch(error){showToast(error.message);}});
$("#admin-backup-button").addEventListener("click",async()=>{try{await downloadFullBackup();showToast("전체 운영 데이터 백업을 저장했어요.");}catch(error){showToast(error.message);}});
$("#admin-announcement-button").addEventListener("click",()=>{$("#announcement-form").reset();$("#announcement-dialog").showModal();});
$("#maintenance-settings-button").addEventListener("click",()=>{
  if (!state.student?.isAdmin) return showToast("학생 관리자 계정으로 로그인해야 설정할 수 있어요.");
  const f=$("#maintenance-form");
  f.elements.enabled.checked=Boolean(state.maintenance.maintenanceEnabled);
  f.elements.message.value=state.maintenance.message||"더 안정적인 서비스를 위해 점검 중입니다.";
  f.elements.until.value=state.maintenance.until ? new Date(new Date(state.maintenance.until).getTime()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,16) : "";
  $("#maintenance-current-status").textContent=state.maintenance.maintenanceEnabled?"현재 점검 모드가 켜져 있습니다.":"현재 정상 운영 중입니다.";
  maintenanceDialog.showModal();
});
$("#maintenance-form").addEventListener("submit",async(event)=>{
  event.preventDefault(); const f=event.currentTarget, button=f.querySelector("button[type='submit']"); button.disabled=true;
  try { state.maintenance=await setMaintenanceMode(studentAdminToken(),f.elements.enabled.checked,f.elements.message.value.trim(),f.elements.until.value?new Date(f.elements.until.value).toISOString():null); maintenanceDialog.close(); render(); showToast(state.maintenance.maintenanceEnabled?"서비스 점검 모드를 켰어요.":"정상 운영 상태로 전환했어요."); }
  catch(error){showToast(error.message);} finally{button.disabled=false;}
});
$("#maintenance-refresh-button").addEventListener("click",async()=>{try{state.maintenance=await loadServiceStatus();render();showToast("점검 상태를 다시 확인했어요.");}catch(error){showToast(error.message);}});
$("#maintenance-admin-login").addEventListener("click",()=>{$("#student-login-error").textContent="관리자 계정으로 로그인해 점검 모드를 해제할 수 있어요.";studentLoginDialog.showModal();});
document.querySelectorAll("[data-close-announcement]").forEach((button)=>button.addEventListener("click",()=>$("#announcement-dialog").close()));
$("#announcement-form").addEventListener("submit",async(event)=>{event.preventDefault();const f=event.currentTarget;const button=f.querySelector("button[type='submit']");button.disabled=true;try{await manageAnnouncement(studentAdminToken(),"create",null,f.elements.title.value,f.elements.body.value);state.announcements=await loadAnnouncements();render();$("#announcement-dialog").close();showToast("학교 공지를 게시했어요.");}catch(error){showToast(error.message);}finally{button.disabled=false;}});
document.addEventListener("click",async(event)=>{const button=event.target.closest("[data-delete-announcement]");if(!button||!state.isAdmin)return;if(!confirm("이 공지를 내릴까요?"))return;try{await manageAnnouncement(studentAdminToken(),"delete",button.dataset.deleteAnnouncement);state.announcements=await loadAnnouncements();render();showToast("공지를 내렸어요.");}catch(error){showToast(error.message);}});

$("#inquiry-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const message = event.currentTarget.elements.message.value.trim();
  if (!message) return;
  if (!state.student) {
    $("#student-login-error").textContent = "문의하려면 먼저 학생 로그인이 필요해요.";
    studentLoginDialog.showModal();
    return;
  }
  try {
    if (serverEnabled) await submitInquiry(message, state.student.token);
    else {
      const inquiries = JSON.parse(localStorage.getItem("school-inquiries") || "[]");
      inquiries.unshift({ id: crypto.randomUUID(), message, student_id: state.student.studentId, student_name: state.student.studentName, created_at: new Date().toISOString() });
      localStorage.setItem("school-inquiries", JSON.stringify(inquiries));
    }
    event.currentTarget.reset();
    showToast("문의가 관리자에게 전달됐어요.");
  } catch (error) { showToast(error.message); }
});

$("#help-button").addEventListener("click", () => helpDialog.showModal());

$("#refresh-button").addEventListener("click", async () => {
  const button = $("#refresh-button");
  if (button.disabled) return;
  button.disabled = true;
  button.classList.add("refreshing");
  try {
    const registration = "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration() : null;
    if (registration) {
      await registration.update();
      if (registration.waiting) {
        registration.waiting.postMessage({ type: "SKIP_WAITING" });
        return;
      }
    }
    if (serverEnabled) {
      await refreshFromServer();
      state.authAdmin = Boolean(await getAdminSession());
      if (state.student) {
        const sessionInfo = await refreshStudentSession(state.student.token);
        if (!sessionInfo) throw new Error("로그인이 만료됐어요. 다시 로그인해 주세요.");
        state.student = { ...state.student, ...sessionInfo };
        localStorage.setItem(STUDENT_SESSION_KEY, JSON.stringify(state.student));
        await refreshStudentDashboard();
        if (!myPageDialog.hidden) {
          await refreshPortal();
          renderMyPage();
        }
        if (!chatPage.hidden) {
          await refreshPortal();
          renderChatInbox();
        }
      }
    }
    render();
    showToast("최신 정보로 새로고침했어요.");
  } catch (error) {
    showToast(error.message);
  } finally {
    button.disabled = false;
    button.classList.remove("refreshing");
  }
});

$("#category-filters").addEventListener("click", (event) => {
  const button = event.target.closest("[data-category]");
  if (!button) return;
  state.category = button.dataset.category;
  document.querySelectorAll(".filter").forEach((filter) => filter.classList.toggle("active", filter === button));
  render();
});
$("#search-input").addEventListener("input", (event) => { state.query = event.target.value; render(); });
$("#place-filter").addEventListener("change", (event) => { state.place = event.target.value; render(); });
$("#sort-select").addEventListener("change", (event) => { state.sort = event.target.value; render(); });
photoInput.addEventListener("change", () => previewSelectedPhoto(photoInput.files[0]));
$("#remove-photo-button").addEventListener("click", () => {
  form.elements.existingPhoto.value = "";
  hidePhotoPreview();
});
["dragenter", "dragover"].forEach((type) => uploadZone.addEventListener(type, (event) => {
  event.preventDefault();
  uploadZone.classList.add("dragging");
}));
["dragleave", "drop"].forEach((type) => uploadZone.addEventListener(type, (event) => {
  event.preventDefault();
  uploadZone.classList.remove("dragging");
}));
uploadZone.addEventListener("drop", (event) => {
  const file = event.dataTransfer.files[0];
  if (!file || !file.type.startsWith("image/")) return showToast("이미지 파일을 선택해 주세요.");
  const transfer = new DataTransfer();
  transfer.items.add(file);
  photoInput.files = transfer.files;
  previewSelectedPhoto(file);
});

form.elements.dateUnknown.addEventListener("change", () => {
  const unknown = form.elements.dateUnknown.checked;
  form.elements.foundDate.disabled = unknown;
  form.elements.foundDate.required = !unknown;
  if (unknown) form.elements.foundDate.value = "";
  else if (!form.elements.foundDate.value) form.elements.foundDate.value = new Date().toISOString().slice(0, 10);
});

form.elements.placeUnknown.addEventListener("change", () => {
  const unknown = form.elements.placeUnknown.checked;
  form.elements.foundPlace.disabled = unknown;
  form.elements.foundPlace.required = !unknown;
  if (unknown) form.elements.foundPlace.value = "";
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const isLostReport = form.elements.postType.value === "lost";
  if (!state.student && !state.isAdmin) {
    formDialog.close();
    $("#student-login-error").textContent = "게시물을 등록하려면 먼저 학생 로그인이 필요해요.";
    studentLoginDialog.showModal();
    return;
  }
  if (!serverEnabled && !state.isAdmin && !isLostReport) return;
  const requiredChecks = [
    [form.elements.name, "물건 종류를 입력해 주세요."],
    [form.elements.feature, "물건의 특징을 입력해 주세요."],
    [form.elements.foundPlace, isLostReport ? "분실 의심 장소를 입력하거나 장소 미상을 선택해 주세요." : "발견 장소를 입력해 주세요.", isLostReport && form.elements.placeUnknown.checked],
    [form.elements.foundDate, `${isLostReport ? "분실" : "발견"} 날짜를 입력하거나 날짜 미상을 선택해 주세요.`, form.elements.dateUnknown.checked],
    [form.elements.returnLocation, "돌려줄 위치 또는 넣어둔 위치를 입력해 주세요.", isLostReport]
  ];
  const missing = requiredChecks.find(([input,, skipped]) => !skipped && !input.value.trim());
  if (missing) { showToast(missing[1]); missing[0].focus(); return; }
  const values = Object.fromEntries(new FormData(form));
  const submitButton = $("#form-submit-button");
  submitButton.disabled = true;
  submitButton.textContent = values.itemId ? "저장 중…" : "등록 중…";
  try {
    const existingItem = values.itemId ? state.items.find((item) => item.id === values.itemId) : null;
    const selectedPhoto = await fileToDataUrl(form.elements.photoFile.files[0]);
    const itemId = values.itemId || crypto.randomUUID();
    const publicSubmission = !state.isAdmin;
    const photoFolder = publicSubmission || isLostReport ? `missing/${itemId}` : itemId;
    const photoUrl = serverEnabled && selectedPhoto ? await uploadItemPhoto(selectedPhoto, photoFolder, state.student?.token || null) : selectedPhoto || values.existingPhoto || "";
    const itemData = {
      id: itemId,
      name: values.name, category: values.category, foundPlace: values.placeUnknown === "on" ? "장소 미상" : values.foundPlace,
      foundDate: values.dateUnknown === "on" ? null : values.foundDate, feature: values.feature, storagePlace: isLostReport ? "" : values.storagePlace,
      privateQuestion: values.privateQuestion?.trim() || "",
      postType: isLostReport ? "lost" : "found",
      reporterStudentId: existingItem?.reporterStudentId || state.student?.studentId || null,
      reporterName: existingItem?.reporterName || state.student?.studentName || null,
      reporterAnonymous: values.reporterAnonymous === "on", handoffType: values.handoffType,
      returnLocation: values.returnLocation?.trim(),
      photoUrl,
      createdAt: values.itemId ? state.items.find((item) => item.id === values.itemId)?.createdAt : new Date().toISOString()
    };
    const duplicate = findDuplicate({ ...values, foundPlace: itemData.foundPlace, foundDate: itemData.foundDate });
    if (duplicate && !confirm(`비슷한 게시물 “${duplicate.name}”이 이미 있어요. 그래도 저장할까요?`)) return;
    if (serverEnabled) {
      let createdId = null;
      if (values.itemId && state.student?.isAdmin && state.isAdmin) await updateStudentAdminItem(state.student.token, itemData);
      else if (values.itemId && state.student) await updateStudentOwnItem(state.student.token, itemData);
      else if (state.student) createdId = await saveStudentItem(itemData, state.student.token);
      else await saveServerItem(itemData, values.privateAnswer?.trim() || "", Boolean(values.itemId));
      if (createdId) itemData.id = createdId;
      try {
        await refreshFromServer();
      } catch {
        const index = state.items.findIndex((item) => item.id === itemData.id);
        if (index >= 0) state.items[index] = { ...state.items[index], ...itemData };
        else state.items.unshift({ ...itemData, status: "active" });
      }
    } else if (values.itemId) {
      const index = state.items.findIndex((item) => item.id === values.itemId);
      if (index !== -1) state.items[index] = { ...state.items[index], ...itemData, privateAnswer: values.privateAnswer?.trim() || state.items[index].privateAnswer || "" };
    } else {
      state.items.unshift({ ...itemData, privateAnswer: values.privateAnswer?.trim() || "" });
    }
    if (!serverEnabled) ItemRepository.save(state.items);
    state.sort = "newest";
    $("#sort-select").value = "newest";
    formDialog.close();
    render();
    showToast(values.itemId ? "수정 내용을 저장했어요." : "분실물을 등록했어요.");
  } catch (error) { showToast(error.message); }
  finally { submitButton.disabled = false; submitButton.textContent = values.itemId ? "수정 내용 저장" : "등록하기"; }
});

[formDialog, detailDialog, loginDialog, claimDialog, cancelClaimDialog, claimsDialog, inquiriesDialog, studentLoginDialog, studentAccountsDialog, passwordResetDialog, adminChatsDialog, adminChatDetailDialog, adminOperationsDialog, returnRequestDialog, meetingDialog, favoritesDialog, conditionsDialog, notificationsDialog, activityHistoryDialog, returnRequestsDialog,profileDialog,themeDialog,chatDialog,helpDialog,qrDialog].forEach((dialog) => dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); }));

document.querySelectorAll("[data-close-qr]").forEach((button) => button.addEventListener("click", () => qrDialog.close()));

setupPwa({ showToast });

const serverStatusBanner=$("#server-status-banner");
function setServerStatus(online){
  if(!serverEnabled){serverStatusBanner.hidden=true;return;}
  serverStatusBanner.hidden=online;
  if(!online){
    serverStatusBanner.querySelector("strong").textContent=navigator.onLine?"서버 연결이 원활하지 않아요.":"인터넷 연결이 끊겼어요.";
    serverStatusBanner.querySelector("span").textContent="이전에 불러온 정보는 볼 수 있지만 등록·채팅·습득 제보·반환 요청은 연결 후 이용해 주세요.";
  }
}
async function refreshServerHealth(){
  const button=$("#server-retry-button");button.disabled=true;button.textContent="확인 중";
  const online=await checkServerHealth();setServerStatus(online);
  button.disabled=false;button.textContent="다시 연결";
  if(online)showToast("서버에 다시 연결됐어요.");
}
window.addEventListener("unjeong:server-health",event=>setServerStatus(Boolean(event.detail?.online)));
window.addEventListener("offline",()=>setServerStatus(false));
window.addEventListener("online",refreshServerHealth);
$("#server-retry-button").addEventListener("click",refreshServerHealth);

window.addEventListener("unjeong:student-session-expired", () => {
  if (!state.student) return;
  clearStudentSession();
  $("#student-login-error").textContent = "로그인이 만료됐어요. 다시 로그인해 주세요.";
  if (!studentLoginDialog.open) studentLoginDialog.showModal();
});

async function initializeApp() {
  try { state.student = JSON.parse(localStorage.getItem(STUDENT_SESSION_KEY) || "null"); } catch { localStorage.removeItem(STUDENT_SESSION_KEY); }
  $("#password-hint").textContent = "등록된 관리자 비밀번호를 입력하세요.";
  try {
    if (serverEnabled) {
      [state.items,state.announcements,state.maintenance] = await Promise.all([loadServerItems(),loadAnnouncements(),loadServiceStatus()]);
      setServerStatus(true);
      state.authAdmin = Boolean(await getAdminSession());
      if (state.student) {
        try {
          const sessionInfo = await refreshStudentSession(state.student.token);
          if (!sessionInfo) throw new Error("로그인이 만료됐어요. 다시 로그인해 주세요.");
          state.student = { ...state.student, ...sessionInfo };
          localStorage.setItem(STUDENT_SESSION_KEY, JSON.stringify(state.student));
          await refreshStudentDashboard();
          await refreshPushRequirement();
        } catch (error) {
          if (isExpiredStudentSession(error)) {
            clearStudentSession();
            $("#student-login-error").textContent = "로그인이 만료됐어요. 다시 로그인해 주세요.";
            if (!studentLoginDialog.open) studentLoginDialog.showModal();
          } else {
            showToast(`학생 정보를 불러오지 못했어요: ${error.message}`);
          }
        }
      }
      subscribeToItems(async () => {
        try { await refreshFromServer(); } catch { /* 다음 새로고침에서 다시 시도 */ }
      });
    } else {
      state.authAdmin = sessionStorage.getItem(ADMIN_SESSION_KEY) === "true";
      setInterval(() => { expireClaims(); render(); }, 60000);
    }
  } catch (error) {
    setServerStatus(false);
    showToast(`서버 연결 오류: ${error.message}`);
  }
  render();
  const pushedNotificationId = new URLSearchParams(location.search).get("notification");
  if (pushedNotificationId && state.student) {
    history.replaceState(null, "", location.pathname + location.hash);
    setTimeout(() => navigateFromNotification(pushedNotificationId), 0);
  }
}

initializeApp();
if(serverEnabled)setInterval(()=>{if(navigator.onLine)checkServerHealth();},60*1000);
if(serverEnabled)setInterval(async()=>{if(!navigator.onLine)return;try{const next=await loadServiceStatus();if(JSON.stringify(next)!==JSON.stringify(state.maintenance)){state.maintenance=next;render();}}catch{/* 수동 새로고침에서 안내 */}},60*1000);

let backgroundRefreshRunning = false;
async function refreshStudentActivityInBackground() {
  if (backgroundRefreshRunning || !serverEnabled || !state.student || !navigator.onLine) return;
  backgroundRefreshRunning = true;
  try {
    await refreshStudentDashboard();
    await refreshPortal();
    if (!myPageDialog.hidden || !chatPage.hidden) {
      if (!myPageDialog.hidden) renderMyPage();
      if (!chatPage.hidden) renderChatInbox();
    }
  } catch (error) {
    if (isExpiredStudentSession(error)) window.dispatchEvent(new Event("unjeong:student-session-expired"));
  } finally {
    backgroundRefreshRunning = false;
  }
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") refreshStudentActivityInBackground();
});
window.addEventListener("online", refreshStudentActivityInBackground);
setInterval(refreshStudentActivityInBackground, 60 * 1000);

setInterval(async () => {
  if (!serverEnabled || !state.student || !navigator.onLine) return;
  try {
    const sessionInfo = await refreshStudentSession(state.student.token);
    if (!sessionInfo) window.dispatchEvent(new Event("unjeong:student-session-expired"));
    else { state.student = { ...state.student, ...sessionInfo }; localStorage.setItem(STUDENT_SESSION_KEY, JSON.stringify(state.student)); render(); }
  } catch { /* 다음 앱 실행 또는 주기에서 다시 확인 */ }
}, 6 * 60 * 60 * 1000);

document.querySelectorAll("[data-board]").forEach((tab) => tab.addEventListener("click", () => {
  myPageDialog.hidden=true;
  chatPage.hidden=true;
  adminPage.hidden=true;
  state.board = tab.dataset.board;
  document.querySelectorAll("[data-board]").forEach((button) => {
    const active = button === tab;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", String(active));
  });
  document.querySelectorAll(".bottom-nav-button").forEach((button)=>button.classList.toggle("active",button.id==="home-nav-button"));
  state.place = "전체";
  render();
}));

document.addEventListener("change",async(event)=>{const input=event.target.closest("[data-notification-setting]");if(!input||input.disabled)return;if(input.dataset.notificationSetting!=="newItems"){input.checked=true;showToast("채팅과 반환 알림은 안전한 연락을 위해 항상 켜져 있어요.");return;}saveNotificationSetting("newItems",input.checked);try{if(state.student&&pushSubscribed)await savePushPreferences(state.student.token,input.checked);showToast("알림 설정을 저장했어요.");}catch(error){input.checked=!input.checked;saveNotificationSetting("newItems",input.checked);showToast(error.message);}});

async function activateRequiredPush(button) {
  if (!state.student) return;
  button.disabled = true;
  try {
    await enablePushNotifications(state.student.token, savePushSubscription);
    await savePushPreferences(state.student.token, getNotificationSettings().newItems);
    pushSubscribed = true;
    if (pushRequiredDialog.open) pushRequiredDialog.close();
    if (!myPageDialog.hidden && state.portal) renderMyPage();
    showToast("푸시 알림을 켰어요. 앱을 닫아도 새 알림을 받을 수 있습니다.");
  } catch (error) {
    $("#push-required-guide").textContent = `${pushRequirementGuide()} ${error.message}`;
    showToast(error.message);
    button.disabled = false;
  }
}

document.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-toggle-push]");
  if (!button || !state.student) return;
  await activateRequiredPush(button);
});

document.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-test-push]");
  if (!button || !state.student) return;
  button.disabled = true;
  try { await sendPushTest(state.student.token); showToast("테스트 알림을 보냈어요. 잠시 후 기기 알림을 확인해 주세요."); }
  catch (error) { showToast(error.message); }
  finally { button.disabled = false; }
});

$("#enable-required-push").addEventListener("click", async (event) => activateRequiredPush(event.currentTarget));
$("#browse-without-push").addEventListener("click", () => pushRequiredDialog.close());

$("#lost-submit-button").addEventListener("click", () => {
  if (!state.student && !state.isAdmin) {
    $("#student-login-error").textContent = "게시물을 등록하려면 먼저 학생 로그인이 필요해요.";
    studentLoginDialog.showModal();
    return;
  }
  resetFormForCreate(state.board);
  formDialog.showModal();
});
