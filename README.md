# 第 11 題〈履歷健檢預約〉

職涯中心一對一履歷諮詢預約系統，每個諮詢時段 20 分鐘、每格 1 位。

- **作者：** 資通四勤 121271026 高權伯
- **GitHub Pages：** https://open940112-boop.github.io/resume-clinic/
- **GitHub 儲存庫：** https://github.com/open940112-boop/resume-clinic
- **試算表檢視：** [履歷健檢預約資料](https://docs.google.com/spreadsheets/d/1v5ogiPZ0F8Hj_vYk6JUOFDd_FGBwT-yW4tNOe0dg9ig/edit?usp=sharing)
- **版本：** 前端 v4；後端 API v1

## 架構與報名流程

```mermaid
flowchart LR
  U[使用者瀏覽器] -->|讀取靜態頁面| P[GitHub Pages<br/>index.html / admin.html]
  P -->|POST JSON<br/>不設定 Content-Type| G[Google Apps Script<br/>doPost / API]
  G -->|讀取與寫入| S[(Google 試算表<br/>registrations / settings)]
  S -->|資料與設定| G
  G -->|JSON 回應| P
```

1. 預約頁載入時呼叫 `info`，取得活動狀態、六個時段及目前可預約的時段；已被正取占用的時段不提供選擇。
2. 使用者填寫姓名、Email、電話、同意狀態、時段和想應徵的職務後，前端以 POST JSON 呼叫 `register`。
3. Apps Script 以 `LockService.getScriptLock()` 鎖住報名流程，在鎖內重新驗證資料、截止時間、Email 是否已有有效報名及時段是否仍可用，再寫入試算表並回傳查詢碼。前端顯示正取或候補結果。
4. 正取者取消時，後端將原列標記為「已取消」，並把候補隊首改為正取，分配剛空出的時段。

GitHub Pages 提供靜態前端；報名資料只由 Apps Script 後端存取 Google 試算表。瀏覽器呼叫後端時不設定 `Content-Type`，避免 CORS 預檢。預約頁與管理頁載入時都會讀取 `info`，顯示目前 API 版本。

## API 說明

所有 POST 請求均以 JSON body 傳送，欄位 `action` 指定操作。每個回應都有 `ok`；失敗回應格式為 `{"ok":false,"error":"代碼"}`，欄位驗證失敗會額外附上 `field`。`doGet` 不需 body，直接回傳與 `info` 相同的活動資訊。

| action | 要送的欄位 | 成功回傳 |
| --- | --- | --- |
| `info` | `action` | `apiVersion`、有效 `capacity`（6）、正取 `confirmedCount`、候補 `waitlistCount`、`deadline`、`open`、`slots`、`availableSlots`。 |
| `register` | `action`, `name`, `email`, `phone`, `consent: true`, `slot`, `jobTitle` | `code`（8 碼英數查詢碼）、`status`、`slot`；候補另有 `waitlistPosition`。六格全滿時 `slot` 可留空，直接登記候補。 |
| `lookup` | `action`, `code`, `email` | `status`、遮蔽的 `name` 和 `email`、`slot`、`jobTitle`、`waitlistPosition`。 |
| `cancel` | `action`, `code`, `email` | 取消後的 `status` 及 `promoted`；有候補遞補時會包含遞補者查詢碼與時段。 |
| `adminList` | `action`, `password` | `registrations` 報名列陣列（含所有欄位）。 |
| `adminSet` | `action`, `password`, `open`（boolean） | 更新後的 `open` 狀態。 |

管理密碼由 Apps Script「指令碼屬性」中的 `ADMIN_PASSWORD` 設定；不應放在前端程式碼或公開 README。

### 錯誤代碼

| 代碼 | 說明 |
| --- | --- |
| `INVALID` | 請求或欄位格式不正確；有 `field` 欄位指出問題欄位。 |
| `CLOSED` | 報名已關閉或已超過截止時間。 |
| `DUPLICATE` | 同一個 Email 已有有效報名（Email 不分大小寫）。 |
| `SLOT_TAKEN` | 指定時段已被預約；請重新讀取 `info`。 |
| `NOT_FOUND` | 查詢碼／Email 不符，或找不到可取消的報名。 |
| `UNAUTHORIZED` | 後台密碼錯誤。 |
| `ADMIN_NOT_CONFIGURED` | 尚未設定 `ADMIN_PASSWORD` 指令碼屬性。 |
| `SETTINGS_ERROR` | 設定表缺少必要的 `open` 設定。 |
| `SERVER` | 未預期的伺服器錯誤；後端會記錄 `console.error`。 |

## 試算表欄位

### `registrations`

每筆報名一列。候補順位會依序更新；取消紀錄保留，不刪列。

| 欄位 | 說明 |
| --- | --- |
| 時間 | 報名建立時間。 |
| 查詢碼 | 系統產生的 8 碼英數字。 |
| 狀態 | `正取`、`候補` 或 `已取消`。 |
| 姓名 | 報名姓名。 |
| Email | 報名 Email。 |
| 電話 | 以文字方式儲存，保留開頭的 0。 |
| 時段 | 正取者的時段；候補及取消後清空。 |
| 想應徵的職務 | 本題專屬欄位。 |
| 候補順位 | 候補者目前排序，遞補後清空。 |

### `settings`

兩欄為 `key` 和 `value`。`setup()` 預設建立以下設定；重複執行不覆蓋已存在的值。

| key | 預設值 | 說明 |
| --- | --- | --- |
| `capacity` | `5` | 通用活動預設名額；本題特殊規則採六格各一位，因此有效名額為 6。 |
| `deadline` | `2027-02-28T23:59:00+08:00` | 報名截止時間，後端以伺服器時間判斷。 |
| `open` | `true` | 報名開關；後台可開啟或關閉。 |
| `slots` | `13:00`, `13:20`, `13:40`, `14:00`, `14:20`, `14:40` | 六個 20 分鐘時段的 JSON 陣列。 |

## 本題特殊規則

- 不使用通用設定的 5 人上限；實際名額由六個時段各 1 位決定。
- 前端透過 `info.availableSlots` 隱藏已被預約的時段；後端在鎖內再次判斷時段，避免兩人同時搶同一格時重複成功。
- 六格皆滿後才接受候補。候補不佔用時段，候補順位按報名先後排列。
- 正取者取消時，後端在鎖內將其狀態改為「已取消」，保留資料列，並讓候補第一位遞補至剛空出的時段。
- 同一 Email（不分大小寫）只可有一筆有效報名；取消後可再次報名。
- 關閉報名或截止後禁止新報名，但查詢與取消仍可使用。

## 測試紀錄

以下項目待使用者回報實際測試結果後更新；目前不宣稱已完成端到端測試。

| 測試項目 | 結果 |
| --- | --- |
| 額滿後候補 | 待測 |
| 取消後候補遞補 | 待測 |
| 同一個 Email 重複報名 | 待測 |
| 關閉報名 | 待測 |
| 後台登入 | 待測 |
| 選過的時段，重新整理後變成不能選 | 待測 |
| 兩個分頁同時送出同一時段，只有一個成功 | 待測 |
| 六格全滿後報名是候補；取消一格後候補取得該時段 | 待測 |
