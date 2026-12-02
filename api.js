const API_ERRORS = {
  INVALID: "資料格式不正確，請檢查標示的欄位。",
  CLOSED: "目前未開放報名，或已超過報名截止時間。",
  DUPLICATE: "這個 Email 已有有效報名。",
  SLOT_TAKEN: "這個時段剛被預約，請重新整理後選擇其他時段。",
  NOT_FOUND: "查無資料，請確認查詢碼與 Email 是否正確。",
  UNAUTHORIZED: "管理密碼不正確。",
  ADMIN_NOT_CONFIGURED: "後端尚未設定管理密碼，請聯絡管理者。",
  SETTINGS_ERROR: "後端設定不完整，請聯絡管理者。",
  SERVER: "伺服器發生問題，請稍後再試。"
};

async function apiRequest(data) {
  let response;
  try {
    // 不設定 headers，讓瀏覽器以簡單 POST 呼叫 Apps Script。
    response = await fetch(API_URL, { method: "POST", body: JSON.stringify(data) });
  } catch (error) {
    throw new Error("連線失敗，請檢查網路後再試。若從本機直接開啟仍無法連線，請使用本機伺服器預覽。 ");
  }
  let result;
  try {
    result = await response.json();
  } catch (error) {
    throw new Error("無法讀取伺服器回應，請確認 Apps Script 網頁應用程式部署及存取權限。 ");
  }
  if (!result || result.ok !== true) {
    const message = (result && API_ERRORS[result.error]) || "伺服器拒絕了這項操作。";
    const fieldNames = { name: "姓名", email: "Email", phone: "電話", consent: "個資告知同意", slot: "時段", jobTitle: "想應徵的職務", open: "開放狀態" };
    const field = result && result.field && fieldNames[result.field];
    throw new Error(field ? `${message}（${field}）` : message);
  }
  return result;
}
