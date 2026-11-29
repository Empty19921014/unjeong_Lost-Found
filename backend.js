import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL;
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const adminEmail = import.meta.env.VITE_ADMIN_EMAIL;
export const serverEnabled = Boolean(url && publishableKey && !url.includes("YOUR_PROJECT"));
export const supabase = serverEnabled ? createClient(url, publishableKey) : null;

function toItem(row) {
  const masked = (row.claim_student_masked || "").split(" · ");
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    foundPlace: row.found_place,
    foundDate: row.found_date,
    feature: row.feature,
    storagePlace: row.storage_place,
    photoUrl: row.photo_url || "",
    privateQuestion: row.private_question || "",
    postType: row.post_type || "found",
    reporterMasked: row.reporter_masked || "",
    handoffType: row.handoff_type || "",
    returnLocation: row.return_location || "",
    status: row.item_status || "active",
    completedAt: row.completed_at || null,
    claim: row.claimed ? {
      studentId: masked[0] || "예약됨",
      studentName: masked[1] || "",
      claimedAt: row.claim_expires_at ? new Date(new Date(row.claim_expires_at).getTime() - 86400000).toISOString() : new Date().toISOString()
    } : null,
    claimExpiresAt: row.claim_expires_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function toRow(item, userId) {
  return {
    id: item.id,
    name: item.name,
    category: item.category,
    found_place: item.foundPlace,
    found_date: item.foundDate,
    feature: item.feature,
    storage_place: item.storagePlace,
    photo_url: item.photoUrl || null,
    private_question: item.privateQuestion || null,
    post_type: item.postType || "found",
    reporter_student_id: item.reporterStudentId || null,
    reporter_name: item.reporterName || null,
    reporter_anonymous: Boolean(item.reporterAnonymous),
    handoff_type: item.handoffType || null,
    return_location: item.returnLocation || null,
    created_by: userId
  };
}

async function sha256(value) {
  const data = new TextEncoder().encode(value.trim().replace(/\s+/g, "").toLocaleLowerCase("ko"));
  const hash = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function throwIfError(error) {
  if (!error) return;
  const message = error.message || "서버 요청에 실패했습니다.";
  if (typeof window !== "undefined" && /로그인이 만료|세션.*만료/i.test(message)) {
    window.dispatchEvent(new CustomEvent("unjeong:student-session-expired", { detail: { message } }));
  }
  if (/failed to fetch|networkerror|load failed/i.test(message)) {
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("unjeong:server-health", { detail: { online: false } }));
    throw new Error("서버에 연결하지 못했어요. 인터넷 연결을 확인하고 잠시 후 다시 시도해 주세요.");
  }
  if (error.status === 413 || /payload too large|maximum.*size|file.*too large/i.test(message)) throw new Error("사진 용량이 너무 커요. 다른 사진을 선택하거나 사진 크기를 줄여 주세요.");
  if (error.status === 429 || /rate limit|too many requests/i.test(message)) throw new Error("요청이 잠시 몰리고 있어요. 1분 뒤 다시 시도해 주세요.");
  if (error.code === "23505" || /duplicate key|already exists/i.test(message)) throw new Error("이미 처리된 요청이에요. 화면을 새로고침해 확인해 주세요.");
  if (error.code === "42501" || /permission denied|row-level security/i.test(message)) throw new Error("서버 권한 설정 때문에 처리하지 못했어요. 화면을 새로고침한 뒤 계속되면 관리자에게 알려 주세요.");
  if (error.code === "57014" || /timeout|timed out/i.test(message)) throw new Error("서버 응답이 늦어지고 있어요. 잠시 후 다시 시도해 주세요.");
  throw new Error(message);
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const isNetworkFailure = (error) => /failed to fetch|networkerror|load failed|서버에 연결하지 못했어요/i.test(error?.message || "");
async function withNetworkRetry(task) {
  try {
    const result = await task();
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("unjeong:server-health", { detail: { online: true } }));
    return result;
  }
  catch (error) {
    if (!isNetworkFailure(error)) throw error;
    await wait(900);
    return task();
  }
}

export async function checkServerHealth() {
  if (!serverEnabled || !navigator.onLine) return false;
  try {
    const result = await Promise.race([
      supabase.from("lost_items_public").select("id", { head: true, count: "exact" }).limit(1),
      new Promise((_, reject) => setTimeout(() => reject(new Error("health_timeout")), 6500))
    ]);
    const online = !result.error;
    window.dispatchEvent(new CustomEvent("unjeong:server-health", { detail: { online } }));
    return online;
  } catch {
    window.dispatchEvent(new CustomEvent("unjeong:server-health", { detail: { online: false } }));
    return false;
  }
}

export async function loadServerItems() {
  if (!serverEnabled) return null;
  return withNetworkRetry(async () => {
    const { data, error } = await supabase.from("lost_items_public").select("*").order("created_at", { ascending: false });
    throwIfError(error);
    return data.map(toItem);
  });
}

export async function getAdminSession() {
  if (!serverEnabled) return null;
  const { data, error } = await supabase.auth.getSession();
  throwIfError(error);
  const session = data.session;
  return session?.user?.app_metadata?.role === "admin" ? session : null;
}

export async function signInAdmin(password) {
  if (!adminEmail) throw new Error("관리자 계정 연결이 필요합니다.");
  const derivedPassword = await sha256(`unjeong-admin:${password}`);
  const { data, error } = await supabase.auth.signInWithPassword({ email: adminEmail, password: derivedPassword });
  throwIfError(error);
  if (data.user?.app_metadata?.role !== "admin") {
    await supabase.auth.signOut();
    throw new Error("관리자 권한이 없는 계정입니다.");
  }
  return data.session;
}

export async function saveLostReport(item) {
  const row = toRow(item, null);
  delete row.created_by;
  delete row.private_question;
  const { error } = await supabase.from("lost_items").insert(row);
  throwIfError(error);
}

export async function saveStudentItem(item, sessionToken) {
  const { data, error } = await supabase.rpc("student_create_item", {
    p_session_token: sessionToken, p_name: item.name, p_category: item.category,
    p_found_place: item.foundPlace, p_found_date: item.foundDate || null, p_feature: item.feature,
    p_storage_place: item.storagePlace || "", p_photo_url: item.photoUrl || null,
    p_post_type: item.postType, p_reporter_anonymous: Boolean(item.reporterAnonymous),
    p_handoff_type: item.handoffType || null, p_return_location: item.returnLocation || null
  });
  throwIfError(error);
  return data;
}

export async function signOutAdmin() {
  if (serverEnabled) await supabase.auth.signOut();
}

export async function uploadItemPhoto(dataUrl, itemId, studentSessionToken = null) {
  if (!serverEnabled || !dataUrl?.startsWith("data:")) return dataUrl || "";
  const blob = await fetch(dataUrl).then((response) => response.blob());
  const ownerFolder = studentSessionToken ? await sha256(studentSessionToken) : "admin";
  const path = `${ownerFolder}/${itemId}/${crypto.randomUUID()}.jpg`;
  await withNetworkRetry(async () => {
    const { error } = await supabase.storage.from("lost-item-photos").upload(path, blob, { contentType: "image/jpeg", upsert: false });
    if (error && !/already exists|duplicate/i.test(error.message || "")) throwIfError(error);
  });
  return supabase.storage.from("lost-item-photos").getPublicUrl(path).data.publicUrl;
}

export async function saveServerItem(item, privateAnswer, isUpdate = false) {
  const { data: userData, error: userError } = await supabase.auth.getUser();
  throwIfError(userError);
  const row = toRow(item, userData.user.id);
  const query = isUpdate
    ? supabase.from("lost_items").update(row).eq("id", item.id).select().single()
    : supabase.from("lost_items").insert(row).select().single();
  const { error } = await query;
  throwIfError(error);

  if (privateAnswer) {
    const { error: secretError } = await supabase.from("item_secrets").upsert({ item_id: item.id, answer_hash: await sha256(privateAnswer) });
    throwIfError(secretError);
  } else if (isUpdate && !item.privateQuestion) {
    const { error: secretError } = await supabase.from("item_secrets").delete().eq("item_id", item.id);
    throwIfError(secretError);
  }
}

export async function deleteServerItem(item, studentAdminToken = null) {
  if (studentAdminToken) {
    await rpc("student_admin_action", { p_session_token: studentAdminToken, p_action: "delete-item", p_target: item.id, p_value: null });
    return;
  }
  const { error } = await supabase.from("lost_items").delete().eq("id", item.id);
  throwIfError(error);
  if (item.photoUrl?.includes("/lost-item-photos/")) {
    const path = decodeURIComponent(item.photoUrl.split("/lost-item-photos/")[1]);
    if (path) await supabase.storage.from("lost-item-photos").remove([path]);
  }
}

export async function createServerClaim(itemId, studentId, studentName, submittedAnswer) {
  const { error } = await supabase.from("claim_requests").insert({ item_id: itemId, student_id: studentId, student_name: studentName, submitted_answer: submittedAnswer || null });
  throwIfError(error);
}

export async function cancelServerClaim(itemId, studentId, studentName) {
  const { error } = await supabase.from("claim_cancellations").insert({ item_id: itemId, student_id: studentId, student_name: studentName });
  throwIfError(error);
}

export async function loadAdminClaims(studentAdminToken = null) {
  if (studentAdminToken) return rpc("student_admin_data", { p_session_token: studentAdminToken, p_resource: "claims" });
  const { data, error } = await supabase.from("claim_requests").select("item_id, student_id, student_name, created_at, expires_at").gt("expires_at", new Date().toISOString()).order("created_at");
  throwIfError(error);
  return data;
}

export async function createStudentAccount(studentId, studentName, password) {
  const { data, error } = await supabase.rpc("student_sign_up", { p_student_id: studentId, p_student_name: studentName, p_password: password });
  throwIfError(error);
  return data;
}

export async function signInStudent(studentId, studentName, password) {
  const { data, error } = await supabase.rpc("student_sign_in", { p_student_id: studentId, p_student_name: studentName, p_password: password });
  throwIfError(error);
  if (data?._error) throw new Error(data._error);
  return data;
}

export async function signOutStudent(sessionToken) {
  if (!sessionToken) return;
  const { error } = await supabase.rpc("student_sign_out", { p_session_token: sessionToken });
  throwIfError(error);
}

export async function refreshStudentSession(sessionToken) {
  if (!sessionToken) return null;
  const { data, error } = await supabase.rpc("student_refresh_session", { p_session_token: sessionToken });
  throwIfError(error);
  return data || null;
}

export async function submitInquiry(message, sessionToken) {
  const { error } = await supabase.rpc("submit_student_inquiry", { p_session_token: sessionToken, p_message: message.trim() });
  throwIfError(error);
}

export async function loadAdminInquiries(studentAdminToken = null) {
  if (studentAdminToken) return rpc("student_admin_data", { p_session_token: studentAdminToken, p_resource: "inquiries" });
  const { data, error } = await supabase.from("inquiries").select("id, message, student_id, student_name, created_at").order("created_at", { ascending: false });
  throwIfError(error);
  return data;
}

export const replyToInquiry = (sessionToken, inquiryId, reply) => rpc("student_admin_reply_inquiry", { p_session_token: sessionToken, p_inquiry_id: inquiryId, p_reply: reply.trim() });

export async function loadAdminStudentAccounts(studentAdminToken = null) {
  if (studentAdminToken) return rpc("student_admin_data", { p_session_token: studentAdminToken, p_resource: "accounts" });
  const { data, error } = await supabase.from("student_accounts").select("student_id, student_name, account_status, created_at").order("created_at", { ascending: false });
  throwIfError(error);
  return data;
}

export async function updateStudentAccountStatus(studentId, accountStatus, studentAdminToken = null) {
  if (studentAdminToken) return rpc("student_admin_action", { p_session_token: studentAdminToken, p_action: "account-status", p_target: studentId, p_value: accountStatus });
  const { error } = await supabase.from("student_accounts").update({ account_status: accountStatus }).eq("student_id", studentId);
  throwIfError(error);
}

export async function resetStudentPassword(studentId, newPassword, studentAdminToken = null) {
  if (studentAdminToken) return rpc("student_admin_action", { p_session_token: studentAdminToken, p_action: "reset-password", p_target: studentId, p_value: newPassword });
  const { error } = await supabase.rpc("admin_reset_student_password", { p_student_id: studentId, p_new_password: newPassword });
  throwIfError(error);
}

export async function loadAdminChats(studentAdminToken = null) {
  if (studentAdminToken) return rpc("student_admin_data", { p_session_token: studentAdminToken, p_resource: "chats" });
  const { data, error } = await supabase.from("chat_rooms")
    .select("id,item_id,status,created_at,requester_id,owner_id,lost_items(id,name),chat_messages(id,sender_id,message,created_at)")
    .order("created_at", { ascending: false });
  throwIfError(error);
  return data.map((room) => ({ ...room, chat_messages: [...(room.chat_messages || [])].sort((a, b) => new Date(a.created_at) - new Date(b.created_at)) }));
}

export async function createReturnRequest(sessionToken, itemId, confirmation) {
  const { error } = await supabase.rpc("student_create_return_request", { p_session_token: sessionToken, p_item_id: itemId, p_confirmation: confirmation.trim() });
  throwIfError(error);
}

export async function toggleFavorite(sessionToken, itemId) {
  const { data, error } = await supabase.rpc("student_toggle_favorite", { p_session_token: sessionToken, p_item_id: itemId });
  throwIfError(error);
  return data;
}

export async function loadStudentDashboard(sessionToken) {
  const { data, error } = await supabase.rpc("student_dashboard", { p_session_token: sessionToken });
  throwIfError(error);
  return data;
}

export async function saveInterestCondition(sessionToken, condition) {
  const { error } = await supabase.rpc("student_save_interest_condition", {
    p_session_token: sessionToken, p_category: condition.category || null, p_keyword: condition.keyword || null,
    p_color: condition.color || null, p_place: condition.place || null, p_date_from: condition.dateFrom || null, p_date_to: condition.dateTo || null
  });
  throwIfError(error);
}

export async function deleteInterestCondition(sessionToken, conditionId) {
  const { error } = await supabase.rpc("student_delete_interest_condition", { p_session_token: sessionToken, p_condition_id: conditionId });
  throwIfError(error);
}

export async function deleteStudentNotification(sessionToken, notificationId) {
  const { error } = await supabase.rpc("student_delete_notification", { p_session_token: sessionToken, p_notification_id: notificationId });
  throwIfError(error);
}

export const studentNotificationAction = (token, action, notificationId = null) => rpc("student_notification_action", { p_session_token: token, p_action: action, p_notification_id: notificationId });
export const savePushSubscription = (token, subscription) => rpc("student_set_push_subscription", {
  p_session_token: token,
  p_endpoint: subscription.endpoint,
  p_p256dh: subscription.p256dh || null,
  p_auth: subscription.auth || null,
  p_user_agent: subscription.userAgent || null,
  p_enabled: subscription.enabled !== false
});
export const savePushPreferences = (token, notifyNewItems) => rpc("student_update_push_preferences", {
  p_session_token: token,
  p_notify_new_items: Boolean(notifyNewItems)
});
export const sendPushTest = (token) => rpc("student_send_test_push", { p_session_token: token });
export async function loadAnnouncements() {
  const { data, error } = await supabase.from("school_announcements").select("id,title,body,created_at,updated_at").eq("is_active", true).order("created_at", { ascending: false });
  throwIfError(error);
  return data || [];
}
export const manageAnnouncement = (token, action, announcementId = null, title = null, body = null) => rpc("student_admin_announcement", { p_session_token: token, p_action: action, p_announcement_id: announcementId, p_title: title, p_body: body });
export const loadServiceStatus = () => rpc("service_status", {});
export const setMaintenanceMode = (token, enabled, message, until = null) => rpc("student_admin_set_maintenance", { p_session_token: token, p_enabled: Boolean(enabled), p_message: message || null, p_until: until || null });
export const loadAdminBackup = (token) => rpc("student_admin_backup", { p_session_token: token });
export const renewStudentItem = (token, itemId) => rpc("student_renew_item", { p_session_token: token, p_item_id: itemId });
export const reportContent = (token, targetType, targetId, reason) => rpc("student_report_content", { p_session_token: token, p_target_type: targetType, p_target_id: targetId, p_reason: reason });
export const loadAdminOperations = (token, resource) => rpc("student_admin_operations_data", { p_session_token: token, p_resource: resource });
export const runAdminOperation = (token, action, target, value = null) => rpc("student_admin_operations", { p_session_token: token, p_action: action, p_target: target, p_value: value });
export const studentAccountAction = (token, action, currentPassword = null, value = null) => rpc("student_account_action", { p_session_token: token, p_action: action, p_current_password: currentPassword, p_value: value });

export async function loadAdminReturnRequests(studentAdminToken = null) {
  if (studentAdminToken) return rpc("student_admin_data", { p_session_token: studentAdminToken, p_resource: "returns" });
  const { data, error } = await supabase.from("return_requests").select("id,item_id,student_id,student_name,confirmation,status,created_at,updated_at,lost_items(name)").order("created_at", { ascending: false });
  throwIfError(error);
  return data;
}

export async function updateReturnRequestStatus(requestId, status, studentAdminToken = null) {
  if (studentAdminToken) return rpc("student_admin_action", { p_session_token: studentAdminToken, p_action: "return-status", p_target: requestId, p_value: status });
  const { error } = await supabase.from("return_requests").update({ status }).eq("id", requestId);
  throwIfError(error);
}

export async function completeServerItem(itemId, studentAdminToken = null) {
  if (studentAdminToken) return rpc("student_admin_action", { p_session_token: studentAdminToken, p_action: "complete-item", p_target: itemId, p_value: null });
  const { error } = await supabase.from("lost_items").update({ item_status: "completed", completed_at: new Date().toISOString() }).eq("id", itemId);
  throwIfError(error);
}

async function rpc(name, params) { const { data, error } = await supabase.rpc(name, params); throwIfError(error); return data; }
export async function loadStudentPortal(token) { const portal=await rpc("student_portal",{p_session_token:token});portal.chats=await rpc("student_chat_list",{p_session_token:token});return portal; }
export const returnRequestAction = (token, requestId, action) => rpc("student_return_action", { p_session_token: token, p_request_id: requestId, p_action: action });
export const scheduleReturnMeeting = (token, requestId, meetingAt, meetingPlace) => rpc("student_schedule_return", { p_session_token: token, p_request_id: requestId, p_meeting_at: meetingAt, p_meeting_place: meetingPlace });
export const deleteSentReturnHistory = (token, requestId) => rpc("student_delete_sent_return_history", { p_session_token: token, p_request_id: requestId });
export const deleteClosedChatFromList = (token, chatId) => rpc("student_delete_closed_chat_from_list", { p_session_token: token, p_chat_id: chatId });
export const loadChatMessages = (token, chatId) => rpc("student_chat_messages", { p_session_token: token, p_chat_id: chatId });
export const sendChatMessage = (token, chatId, message) => rpc("student_send_message", { p_session_token: token, p_chat_id: chatId, p_message: message });
export const chatBlockState = (token, chatId, unblock = false) =>
  rpc("student_chat_block_state", { p_session_token: token, p_chat_id: chatId, p_unblock: unblock });
export const sendAdminChatMessage = (token, chatId, message) => rpc("student_admin_send_message", { p_session_token: token, p_chat_id: chatId, p_message: message });
export const updateStudentAdminItem = (token, item) => rpc("student_admin_update_item", { p_session_token: token, p_item_id: item.id, p_name: item.name, p_category: item.category, p_found_place: item.foundPlace, p_found_date: item.foundDate || null, p_feature: item.feature, p_storage_place: item.storagePlace || "", p_photo_url: item.photoUrl || null, p_post_type: item.postType, p_handoff_type: item.handoffType || null, p_return_location: item.returnLocation || null });
export async function updateStudentProfile(token,profile){await rpc("student_profile_update",{p_session_token:token,p_nickname:profile.nickname,p_profile_image:profile.profileImage||null,p_bio:profile.bio||null,p_grade:profile.grade||null,p_class_number:profile.classNumber||null});await rpc("student_chat_privacy_update",{p_session_token:token,p_chat_anonymous:Boolean(profile.chatAnonymous)});}
export const reportChat = (token, chatId, reason, block = true) => rpc("student_report_chat", { p_session_token: token, p_chat_id: chatId, p_message_id: null, p_reason: reason, p_block: block });
export const updateStudentOwnItem = (token, item) => rpc("student_update_own_item", { p_session_token: token, p_item_id: item.id, p_name: item.name, p_category: item.category, p_found_place: item.foundPlace, p_found_date: item.foundDate || null, p_feature: item.feature, p_storage_place: item.storagePlace || "", p_photo_url: item.photoUrl || null, p_reporter_anonymous: item.reporterAnonymous, p_handoff_type: item.handoffType || null, p_return_location: item.returnLocation || null });
export const manageStudentOwnItem = (token, itemId, action) => rpc("student_manage_own_item", { p_session_token: token, p_item_id: itemId, p_action: action });

export function subscribeToItems(onChange) {
  if (!serverEnabled) return () => {};
  const channel = supabase.channel("lost-items-live").on("postgres_changes", { event: "*", schema: "public", table: "lost_items" }, onChange).subscribe();
  return () => supabase.removeChannel(channel);
}
