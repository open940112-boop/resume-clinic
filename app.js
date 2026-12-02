const FRONTEND_VERSION = 2;
const state = { info: null, selectedSlot: "", submitting: false };
const $ = (id) => document.getElementById(id);

function showToast(message) {
  const toast = $("toast"); toast.textContent = message; toast.classList.add("visible");
  window.clearTimeout(showToast.timer); showToast.timer = window.setTimeout(() => toast.classList.remove("visible"), 3200);
}

function formatDeadline(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value || "未設定";
  return new Intl.DateTimeFormat("zh-TW", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Taipei" }).format(date);
}

async function loadInfo() {
  try {
    const info = await apiRequest({ action: "info" }); state.info = info;
    $("capacityText").textContent = `${info.capacity} 個時段・每格 1 位`;
    $("countText").textContent = `${info.confirmedCount} 正取 / ${info.waitlistCount} 候補`;
    $("deadlineText").textContent = formatDeadline(info.deadline);
    $("apiVersion").textContent = `API v${info.apiVersion}`;
    const isOpen = Boolean(info.open);
    const badge = $("openBadge"); badge.textContent = isOpen ? "報名開放中" : "目前未開放"; badge.className = `info-open ${isOpen ? "is-open" : "is-closed"}`;
    const fields = $("registrationFields"); fields.disabled = !isOpen;
    const available = Array.isArray(info.availableSlots) ? info.availableSlots : [];
    const allSlots = Array.isArray(info.slots) ? info.slots : [];
    state.selectedSlot = available.includes(state.selectedSlot) ? state.selectedSlot : "";
    $("slotList").replaceChildren(); $("miniSchedule").replaceChildren();
    allSlots.forEach((slot) => {
      const isAvailable = available.includes(slot);
      const label = document.createElement("label"); label.className = `slot-option${isAvailable ? "" : " is-unavailable"}`;
      const input = document.createElement("input"); input.type = "radio"; input.name = "slot"; input.value = slot; input.disabled = !isAvailable || !isOpen; input.checked = state.selectedSlot === slot; input.setAttribute("aria-describedby", "slotError");
      input.addEventListener("change", () => { state.selectedSlot = slot; clearError("slot"); });
      const text = document.createElement("span"); text.textContent = slot;
      label.append(input, text); $("slotList").append(label);
      const mini = document.createElement("div"); mini.className = `mini-slot ${isAvailable ? "" : "mini-slot-full"}`;
      const time = document.createElement("span"); time.textContent = slot;
      const badgeText = document.createElement("small"); badgeText.textContent = isAvailable ? "可預約" : "已額滿";
      mini.append(time, badgeText); $("miniSchedule").append(mini);
    });
    const notice = $("closedNotice");
    if (!isOpen) {
      notice.textContent = new Date(info.deadline).getTime() < Date.now() ? "報名截止時間已過，現在無法送出預約；查詢與取消功能仍可使用。" : "目前報名未開放，現在無法送出預約；查詢與取消功能仍可使用。";
      notice.classList.remove("hidden");
    } else notice.classList.add("hidden");
    $("submitButton").disabled = !isOpen;
    $("submitButton").setAttribute("aria-disabled", String(!isOpen));
    if (info.waitlistCount >= 0 && available.length === 0) {
      const hint = document.createElement("p"); hint.className = "waitlist-hint"; hint.textContent = "6 個時段皆已額滿；本表單仍可登記候補，空出時段時將依序遞補。";
      $("slotList").append(hint);
    }
  } catch (error) {
    $("openBadge").textContent = "無法讀取狀態"; $("openBadge").className = "info-open is-closed";
    $("closedNotice").textContent = error.message; $("closedNotice").classList.remove("hidden");
    $("registrationFields").disabled = true; $("submitButton").disabled = true;
  }
}

const validators = {
  name: () => $("name").value.trim().length > 0 && $("name").value.trim().length <= 100 ? "" : "請輸入姓名（最多 100 字）。",
  email: () => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test($("email").value.trim()) ? "" : "請輸入有效的 Email。",
  phone: () => /^09\d{8}$/.test($("phone").value.trim()) ? "" : "電話須為 09 開頭的 10 碼數字。",
  jobTitle: () => $("jobTitle").value.trim().length > 0 && $("jobTitle").value.trim().length <= 200 ? "" : "請填寫想應徵的職務（最多 200 字）。",
  slot: () => state.selectedSlot || (state.info && state.info.availableSlots.length === 0) ? "" : "請選擇一個可預約時段。",
  consent: () => $("consent").checked ? "" : "請先閱讀並同意個資告知。"
};

function clearError(field) { const el = $(`${field}Error`); if (el) el.textContent = ""; }
function validateField(field) {
  const message = validators[field](); const error = $(`${field}Error`); if (error) error.textContent = message;
  const input = $(field); if (input) input.setAttribute("aria-invalid", String(Boolean(message)));
  return !message;
}

["name", "email", "phone", "jobTitle"].forEach((field) => {
  $(field).addEventListener("input", () => validateField(field));
  $(field).addEventListener("blur", () => validateField(field));
});
$("consent").addEventListener("change", () => validateField("consent"));

$("registrationForm").addEventListener("submit", async (event) => {
  event.preventDefault(); if (state.submitting) return;
  const valid = Object.keys(validators).map(validateField).every(Boolean); if (!valid) return;
  state.submitting = true; const button = $("submitButton"); button.disabled = true; button.innerHTML = '<span class="spinner"></span><span>處理中…</span>';
  $("formMessage").textContent = "";
  try {
    const result = await apiRequest({ action: "register", name: $("name").value.trim(), email: $("email").value.trim(), phone: $("phone").value.trim(), consent: $("consent").checked, slot: state.selectedSlot, jobTitle: $("jobTitle").value.trim() });
    showRegistrationSuccess(result); $("registrationForm").reset(); state.selectedSlot = ""; Object.keys(validators).forEach(clearError); await loadInfo();
  } catch (error) {
    $("formMessage").textContent = error.message; $("formMessage").className = "form-message is-error";
    if (error.message.includes("時段剛被預約")) await loadInfo();
  } finally {
    state.submitting = false; button.disabled = !state.info || !state.info.open; button.innerHTML = '<span>送出預約</span><span aria-hidden="true">↗</span>';
  }
});

function showRegistrationSuccess(result) {
  const box = document.createElement("div"); box.className = "success-card";
  const title = document.createElement("h3"); title.textContent = result.status === "正取" ? "預約完成" : "已登記候補";
  const intro = document.createElement("p"); intro.textContent = result.status === "正取" ? `你的履歷健檢時段是 ${result.slot}，請記下查詢碼。` : `目前候補第 ${result.waitlistPosition} 位；有人取消時會依序遞補。`;
  const codeRow = document.createElement("div"); codeRow.className = "code-row";
  const code = document.createElement("strong"); code.className = "confirmation-code"; code.textContent = result.code;
  const copy = document.createElement("button"); copy.type = "button"; copy.className = "copy-button"; copy.textContent = "複製查詢碼";
  copy.addEventListener("click", async () => { try { await navigator.clipboard.writeText(result.code); showToast("查詢碼已複製"); } catch (error) { showToast("請手動記下查詢碼"); } });
  codeRow.append(code, copy);
  const detail = document.createElement("p"); detail.className = "result-detail"; detail.textContent = `申請職務：${$("jobTitle").value.trim()}　·　諮詢時間：20 分鐘`;
  const warning = document.createElement("small"); warning.textContent = "查詢碼請妥善保存，日後查詢或取消需同時提供查詢碼和 Email。";
  box.append(title, intro, codeRow, detail, warning);
  const form = $("registrationForm"); const old = $("successCard"); if (old) old.remove(); box.id = "successCard"; form.before(box);
  $("formMessage").textContent = ""; box.scrollIntoView({ behavior: "smooth", block: "center" });
}

$("lookupCode").addEventListener("input", (event) => { event.target.value = event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8); clearError("lookupCode"); });
$("lookupForm").addEventListener("submit", async (event) => {
  event.preventDefault(); const code = $("lookupCode").value.trim(); const email = $("lookupEmail").value.trim();
  $("lookupCodeError").textContent = /^[A-Z0-9]{8}$/.test(code) ? "" : "請輸入 8 碼英數查詢碼。";
  $("lookupEmailError").textContent = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? "" : "請輸入有效的 Email。";
  if ($("lookupCodeError").textContent || $("lookupEmailError").textContent) return;
  const button = $("lookupButton"); button.disabled = true; button.textContent = "查詢中…";
  try { const result = await apiRequest({ action: "lookup", code, email }); renderLookupResult(result, code, email); }
  catch (error) { renderLookupError(error.message); }
  finally { button.disabled = false; button.innerHTML = '查詢預約 <span aria-hidden="true">→</span>'; }
});

function renderLookupError(message) { const box = $("lookupResult"); box.className = "lookup-result is-error"; box.textContent = message; }
function renderLookupResult(result, code, email) {
  const box = $("lookupResult"); box.replaceChildren(); box.className = "lookup-result";
  const head = document.createElement("div"); head.className = "lookup-result-head";
  const title = document.createElement("strong"); title.textContent = `${result.name} 的預約`;
  const status = document.createElement("span"); status.className = `status-pill ${result.status === "正取" ? "status-confirmed" : result.status === "候補" ? "status-waitlist" : "status-cancelled"}`; status.textContent = result.status;
  head.append(title, status);
  const detail = document.createElement("p");
  detail.textContent = result.status === "候補" ? `候補第 ${result.waitlistPosition || "—"} 位 · ${result.jobTitle}` : `時段：${result.slot || "—"} · ${result.jobTitle}`;
  box.append(head, detail);
  if (result.status !== "已取消") {
    const actions = document.createElement("div"); actions.className = "cancel-actions";
    const cancel = document.createElement("button"); cancel.type = "button"; cancel.className = "button button-danger"; cancel.textContent = "取消這筆預約";
    cancel.addEventListener("click", () => renderCancelConfirmation(box, code, email)); actions.append(cancel); box.append(actions);
  }
}
function renderCancelConfirmation(box, code, email) {
  box.querySelector(".cancel-actions")?.remove();
  const prompt = document.createElement("div"); prompt.className = "cancel-confirmation";
  const text = document.createElement("p"); text.textContent = "確定取消這筆預約嗎？正取取消後，候補第一位會遞補到這個時段。";
  const yes = document.createElement("button"); yes.type = "button"; yes.className = "button button-danger"; yes.textContent = "確認取消";
  const no = document.createElement("button"); no.type = "button"; no.className = "button button-quiet"; no.textContent = "返回";
  no.addEventListener("click", () => prompt.remove());
  yes.addEventListener("click", async () => {
    yes.disabled = true; yes.textContent = "處理中…";
    try { const result = await apiRequest({ action: "cancel", code, email }); prompt.remove(); renderLookupResult({ status: "已取消", name: "這筆預約", slot: null, jobTitle: "" }, code, email); showToast(result.promoted ? `候補已遞補至 ${result.promoted.slot}` : "預約已取消"); await loadInfo(); }
    catch (error) { prompt.remove(); renderLookupError(error.message); }
  });
  prompt.append(text, yes, no); box.append(prompt);
}

loadInfo();
