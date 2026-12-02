const FRONTEND_VERSION = 3;
const SESSION_KEY = "resumeClinicAdminSession";
const HEADERS = ["時間", "查詢碼", "狀態", "姓名", "Email", "電話", "時段", "想應徵的職務", "候補順位"];
const adminState = { password: "", registrations: [], info: null };
const $ = (id) => document.getElementById(id);

function setLoginMessage(message, isError = true) { const el = $("loginMessage"); el.textContent = message; el.className = `form-message${isError ? " is-error" : ""}`; }
function showAdminToast(message) { const toast = $("toast"); toast.textContent = message; toast.classList.add("visible"); window.clearTimeout(showAdminToast.timer); showAdminToast.timer = window.setTimeout(() => toast.classList.remove("visible"), 3000); }

async function loadDashboard(password) {
  const [list, info] = await Promise.all([apiRequest({ action: "adminList", password }), apiRequest({ action: "info" })]);
  adminState.password = password; adminState.registrations = Array.isArray(list.registrations) ? list.registrations : []; adminState.info = info;
  sessionStorage.setItem(SESSION_KEY, password);
  $("apiVersion").textContent = `API v${info.apiVersion}`;
  $("loginPanel").classList.add("hidden"); $("dashboard").classList.remove("hidden");
  renderDashboard();
}

$("loginForm").addEventListener("submit", async (event) => {
  event.preventDefault(); const button = $("loginButton"); const password = $("adminPassword").value;
  button.disabled = true; button.textContent = "驗證中…"; setLoginMessage("");
  try { await loadDashboard(password); $("adminPassword").value = ""; }
  catch (error) { setLoginMessage(error.message); }
  finally { button.disabled = false; button.innerHTML = '登入後台 <span aria-hidden="true">→</span>'; }
});

$("logoutButton").addEventListener("click", () => {
  sessionStorage.removeItem(SESSION_KEY); adminState.password = ""; adminState.registrations = [];
  $("dashboard").classList.add("hidden"); $("loginPanel").classList.remove("hidden"); setLoginMessage("已登出。", false);
});

function renderDashboard() {
  renderStats(); renderTable();
  const open = Boolean(adminState.info.open); $("adminOpenLabel").textContent = open ? "報名目前開放中" : "報名目前已關閉";
  $("adminOpenLabel").className = open ? "open-label" : "closed-label";
  $("adminMessage").textContent = "";
  let toggle = $("openToggle");
  if (!toggle) {
    toggle = document.createElement("button"); toggle.id = "openToggle"; toggle.type = "button"; toggle.className = "button button-primary toggle-button";
    $("adminOpenLabel").parentElement.append(toggle);
    toggle.addEventListener("click", toggleOpen);
  }
  toggle.textContent = open ? "關閉報名" : "開放報名";
  toggle.classList.toggle("button-danger", open); toggle.classList.toggle("button-primary", !open);
}

function renderStats() {
  const rows = adminState.registrations;
  const count = (status) => rows.filter((r) => r[2] === status).length;
  const confirmed = count("正取"), waitlist = count("候補"), cancelled = count("已取消");
  const slotCounts = {};
  (adminState.info.slots || []).forEach((slot) => { slotCounts[slot] = rows.filter((r) => r[2] === "正取" && r[6] === slot).length; });
  const filled = Object.values(slotCounts).filter((n) => n > 0).length;
  const metrics = [
    ["有效報名", confirmed + waitlist, "正取與候補"], ["正取", confirmed, `${filled} / ${(adminState.info.slots || []).length} 時段已安排`],
    ["候補", waitlist, "依登記順序遞補"], ["已取消", cancelled, "保留取消紀錄"], ["時段使用率", `${filled}/${(adminState.info.slots || []).length}`, "每時段限 1 位"]
  ];
  const grid = $("statsGrid"); grid.replaceChildren();
  metrics.forEach(([label, value, sub], i) => { const card = document.createElement("article"); card.className = "stat-card"; const eyebrow = document.createElement("span"); eyebrow.textContent = label; const number = document.createElement("strong"); number.textContent = value; const note = document.createElement("small"); note.textContent = sub; if (i === 1) card.classList.add("stat-accent"); card.append(eyebrow, number, note); grid.append(card); });
}

function renderTable() {
  const query = $("searchInput").value.trim().toLocaleLowerCase("zh-TW");
  const filtered = adminState.registrations.filter((row) => !query || row.some((value) => String(value ?? "").toLocaleLowerCase("zh-TW").includes(query)));
  const head = $("tableHead"); head.replaceChildren(); const tr = document.createElement("tr");
  HEADERS.forEach((header) => { const th = document.createElement("th"); th.textContent = header; tr.append(th); }); head.append(tr);
  const body = $("tableBody"); body.replaceChildren();
  if (!filtered.length) { const trEmpty = document.createElement("tr"); const td = document.createElement("td"); td.colSpan = HEADERS.length; td.className = "empty-cell"; td.textContent = query ? "找不到符合搜尋條件的資料。" : "目前沒有報名紀錄。"; trEmpty.append(td); body.append(trEmpty); }
  filtered.forEach((row) => {
    const trRow = document.createElement("tr");
    HEADERS.forEach((_, i) => { const td = document.createElement("td"); let value = row[i];
      if (i === 0 && value) { const date = new Date(value); value = Number.isNaN(date.getTime()) ? String(value) : new Intl.DateTimeFormat("zh-TW", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Taipei" }).format(date); }
      if (i === 2) { const pill = document.createElement("span"); pill.className = `status-pill ${value === "正取" ? "status-confirmed" : value === "候補" ? "status-waitlist" : "status-cancelled"}`; pill.textContent = value || "—"; td.append(pill); }
      else td.textContent = value === null || value === undefined ? "" : String(value);
      trRow.append(td);
    }); body.append(trRow);
  });
  $("listCount").textContent = `顯示 ${filtered.length} / ${adminState.registrations.length} 筆`;
}

$("searchInput").addEventListener("input", renderTable);

async function toggleOpen() {
  const button = $("openToggle"); button.disabled = true;
  try {
    const result = await apiRequest({ action: "adminSet", password: adminState.password, open: !adminState.info.open });
    const info = await apiRequest({ action: "info" }); adminState.info = info; renderDashboard(); showAdminToast(result.open ? "報名已開放" : "報名已關閉");
  } catch (error) { $("adminMessage").textContent = error.message; $("adminMessage").className = "admin-message is-error"; }
  finally { const active = $("openToggle"); if (active) active.disabled = false; }
}

$("exportButton").addEventListener("click", () => {
  const csvCell = (value) => `"${String(value ?? "").replace(/"/g, '""')}"`;
  const lines = [HEADERS, ...adminState.registrations].map((row) => row.map(csvCell).join(","));
  const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob); const link = document.createElement("a"); link.href = url; link.download = `履歷健檢報名名單_${new Date().toISOString().slice(0, 10)}.csv`; link.click(); URL.revokeObjectURL(url);
});

const saved = sessionStorage.getItem(SESSION_KEY);
if (saved) loadDashboard(saved).catch((error) => { sessionStorage.removeItem(SESSION_KEY); setLoginMessage(error.message); });
apiRequest({ action: "info" }).then((info) => {
  adminState.info = info;
  $("apiVersion").textContent = `API v${info.apiVersion}`;
}).catch(() => {});
