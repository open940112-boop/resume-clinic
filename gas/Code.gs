const API_VERSION = 1;

const REGISTRATION_SHEET = 'registrations';
const SETTINGS_SHEET = 'settings';
const REGISTRATION_HEADERS = [
  '時間', '查詢碼', '狀態', '姓名', 'Email', '電話', '時段', '想應徵的職務', '候補順位'
];
const SETTINGS_HEADERS = ['key', 'value'];
const DEFAULT_SETTINGS = [
  ['capacity', '5'],
  ['deadline', '2027-02-28T23:59:00+08:00'],
  ['open', 'true'],
  ['slots', JSON.stringify(['13:00', '13:20', '13:40', '14:00', '14:20', '14:40'])]
];
const STATUSES = { confirmed: '正取', waitlisted: '候補', cancelled: '已取消' };

/** 建立工作表、標題列與缺少的預設設定；重複執行不會清除資料或覆寫設定。 */
function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('請在目標試算表中建立並執行這個綁定指令碼。');
  let registrations = ss.getSheetByName(REGISTRATION_SHEET);
  if (!registrations) registrations = ss.insertSheet(REGISTRATION_SHEET);
  if (registrations.getLastRow() === 0) {
    registrations.getRange(1, 1, 1, REGISTRATION_HEADERS.length).setValues([REGISTRATION_HEADERS]);
    registrations.setFrozenRows(1);
  }
  let settings = ss.getSheetByName(SETTINGS_SHEET);
  if (!settings) settings = ss.insertSheet(SETTINGS_SHEET);
  if (settings.getLastRow() === 0) {
    settings.getRange(1, 1, 1, SETTINGS_HEADERS.length).setValues([SETTINGS_HEADERS]);
    settings.setFrozenRows(1);
  }
  const existing = readSettings_(settings);
  DEFAULT_SETTINGS.forEach(function (entry) {
    if (!Object.prototype.hasOwnProperty.call(existing, entry[0])) {
      settings.appendRow(entry);
    }
  });
  return json_({ ok: true, message: 'SETUP_COMPLETE' });
}

function doGet() {
  try {
    return json_(handleInfo_());
  } catch (error) {
    return serverError_(error);
  }
}

function doPost(e) {
  try {
    const input = JSON.parse(e && e.postData && e.postData.contents ? e.postData.contents : '{}');
    if (!input || typeof input !== 'object' || Array.isArray(input)) return json_(fail_('INVALID', 'body'));
    let result;
    switch (String(input.action || '')) {
      case 'info': result = handleInfo_(); break;
      case 'register': result = withScriptLock_(function () { return handleRegister_(input); }); break;
      case 'lookup': result = handleLookup_(input); break;
      case 'cancel': result = withScriptLock_(function () { return handleCancel_(input); }); break;
      case 'adminList': result = handleAdminList_(input); break;
      case 'adminSet': result = withScriptLock_(function () { return handleAdminSet_(input); }); break;
      default: result = fail_('INVALID', 'action');
    }
    return json_(result);
  } catch (error) {
    return serverError_(error);
  }
}

function handleInfo_() {
  const state = getState_();
  return {
    ok: true,
    apiVersion: API_VERSION,
    title: '第 11 題〈履歷健檢預約〉',
    capacity: state.slots.length,
    configuredCapacity: Number(state.settings.capacity) || 5,
    confirmedCount: state.confirmed.length,
    waitlistCount: state.waitlist.length,
    deadline: state.settings.deadline,
    open: state.isOpen,
    slots: state.slots,
    availableSlots: state.slots.filter(function (slot) { return !state.occupied[slot]; })
  };
}

function handleRegister_(input) {
  const name = cleanString_(input.name);
  const email = cleanString_(input.email).toLowerCase();
  const phone = cleanString_(input.phone);
  const slot = cleanString_(input.slot);
  const jobTitle = cleanString_(input.jobTitle);
  if (!name || name.length > 100) return fail_('INVALID', 'name');
  if (!isValidEmail_(email)) return fail_('INVALID', 'email');
  if (!/^\+?[0-9()\-\s]{6,25}$/.test(phone)) return fail_('INVALID', 'phone');
  if (!(input.consent === true || input.consent === 'true')) return fail_('INVALID', 'consent');
  if (!jobTitle || jobTitle.length > 200) return fail_('INVALID', 'jobTitle');

  const state = getState_();
  if (!state.isOpen) return fail_('CLOSED');
  if (findActiveByEmail_(state.rows, email)) return fail_('DUPLICATE');
  let status;
  let assignedSlot = '';
  if (state.waitlist.length > 0 || state.confirmed.length === state.slots.length) {
    if (slot && state.slots.indexOf(slot) < 0) return fail_('INVALID', 'slot');
    status = STATUSES.waitlisted;
  } else {
    if (!slot || state.slots.indexOf(slot) < 0) return fail_('INVALID', 'slot');
    if (state.occupied[slot]) return fail_('SLOT_TAKEN', 'slot');
    status = STATUSES.confirmed;
    assignedSlot = slot;
  }

  const code = newConfirmationCode_(state.rows);
  const sheet = getSheet_(REGISTRATION_SHEET);
  const nextWaitlistPosition = status === STATUSES.waitlisted ? state.waitlist.length + 1 : '';
  sheet.appendRow([
    new Date(), code, status, safeCell_(name), safeCell_(email), "'" + phone,
    assignedSlot, safeCell_(jobTitle), nextWaitlistPosition
  ]);
  return {
    ok: true,
    code: code,
    status: status,
    slot: assignedSlot || null,
    waitlistPosition: status === STATUSES.waitlisted ? nextWaitlistPosition : null
  };
}

function handleLookup_(input) {
  const pair = findByCodeAndEmail_(input.code, input.email);
  if (!pair) return fail_('NOT_FOUND');
  const row = pair.values;
  return {
    ok: true,
    code: row[1],
    status: row[2],
    name: maskName_(String(row[3] || '')),
    email: maskEmail_(String(row[4] || '')),
    slot: row[6] || null,
    jobTitle: row[7] || '',
    waitlistPosition: row[2] === STATUSES.waitlisted ? Number(row[8]) || null : null
  };
}

function handleCancel_(input) {
  const pair = findByCodeAndEmail_(input.code, input.email);
  if (!pair || pair.values[2] === STATUSES.cancelled) return fail_('NOT_FOUND');
  const wasConfirmed = pair.values[2] === STATUSES.confirmed;
  const releasedSlot = String(pair.values[6] || '');
  const sheet = getSheet_(REGISTRATION_SHEET);
  sheet.getRange(pair.rowNumber, 3).setValue(STATUSES.cancelled);
  sheet.getRange(pair.rowNumber, 7, 1, 3).setValues([['', '', '']]);

  let promoted = null;
  if (wasConfirmed && releasedSlot) {
    const state = getState_();
    if (state.waitlist.length > 0) {
      const first = state.waitlist[0];
      sheet.getRange(first.rowNumber, 3).setValue(STATUSES.confirmed);
      sheet.getRange(first.rowNumber, 7, 1, 3).setValues([[releasedSlot, '', '']]);
      promoted = { code: first.values[1], slot: releasedSlot };
    }
  }
  refreshWaitlistPositions_();
  return { ok: true, status: STATUSES.cancelled, promoted: promoted };
}

function handleAdminList_(input) {
  const auth = checkAdmin_(input.password);
  if (!auth.ok) return auth;
  const values = readRegistrationData_().rows;
  return { ok: true, registrations: values.map(function (row) { return row; }) };
}

function handleAdminSet_(input) {
  const auth = checkAdmin_(input.password);
  if (!auth.ok) return auth;
  if (typeof input.open !== 'boolean') return fail_('INVALID', 'open');
  const sheet = getSheet_(SETTINGS_SHEET);
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === 'open') {
      sheet.getRange(i + 1, 2).setValue(input.open ? 'true' : 'false');
      return { ok: true, open: input.open };
    }
  }
  return fail_('SETTINGS_ERROR');
}

function getState_() {
  const settings = readSettings_(getSheet_(SETTINGS_SHEET));
  let slots;
  try { slots = JSON.parse(settings.slots || '[]'); } catch (error) { throw new Error('settings.slots 不是有效 JSON'); }
  if (!Array.isArray(slots) || slots.length !== 6 || slots.some(function (s) { return typeof s !== 'string'; })) {
    throw new Error('settings.slots 必須是六個時段的 JSON 陣列');
  }
  const data = readRegistrationData_();
  const rows = data.rows;
  const confirmed = [];
  const waitlist = [];
  const occupied = {};
  rows.forEach(function (row) {
    if (row[2] === STATUSES.confirmed) {
      confirmed.push(row);
      if (row[6]) occupied[String(row[6])] = true;
    } else if (row[2] === STATUSES.waitlisted) {
      waitlist.push(row);
    }
  });
  const date = new Date(settings.deadline);
  const flag = String(settings.open).toLowerCase() === 'true';
  return {
    settings: settings, slots: slots, rows: rows, confirmed: confirmed, waitlist: waitlist,
    occupied: occupied, isOpen: flag && !isNaN(date.getTime()) && new Date().getTime() <= date.getTime()
  };
}

function readRegistrationData_() {
  const sheet = getSheet_(REGISTRATION_SHEET);
  const last = sheet.getLastRow();
  if (last < 2) return { rows: [] };
  return { rows: sheet.getRange(2, 1, last - 1, REGISTRATION_HEADERS.length).getValues() };
}

function readSettings_(sheet) {
  const last = sheet.getLastRow();
  const out = {};
  if (last < 2) return out;
  sheet.getRange(2, 1, last - 1, 2).getValues().forEach(function (row) {
    if (row[0] !== '') out[String(row[0])] = row[1];
  });
  return out;
}

function findActiveByEmail_(rows, email) {
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i][4] || '').replace(/^'/, '').trim().toLowerCase() === email && rows[i][2] !== STATUSES.cancelled) return rows[i];
  }
  return null;
}

function findByCodeAndEmail_(code, email) {
  const normalizedCode = cleanString_(code).toUpperCase();
  const normalizedEmail = cleanString_(email).toLowerCase();
  if (!/^[A-Z0-9]{8}$/.test(normalizedCode) || !isValidEmail_(normalizedEmail)) return null;
  const data = readRegistrationData_();
  for (let i = 0; i < data.rows.length; i++) {
    const row = data.rows[i];
    if (String(row[1]).toUpperCase() === normalizedCode && String(row[4] || '').replace(/^'/, '').trim().toLowerCase() === normalizedEmail) {
      return { values: row, rowNumber: i + 2 };
    }
  }
  return null;
}

function refreshWaitlistPositions_() {
  const data = readRegistrationData_();
  let position = 0;
  data.rows.forEach(function (row, index) {
    if (row[2] === STATUSES.waitlisted) {
      position++;
      getSheet_(REGISTRATION_SHEET).getRange(index + 2, 9).setValue(position);
    } else if (row[8] !== '' && row[8] != null) {
      getSheet_(REGISTRATION_SHEET).getRange(index + 2, 9).clearContent();
    }
  });
}

function checkAdmin_(provided) {
  const expected = PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD');
  if (!expected) return fail_('ADMIN_NOT_CONFIGURED');
  if (typeof provided !== 'string' || provided !== expected) return fail_('UNAUTHORIZED');
  return { ok: true };
}

function withScriptLock_(callback) {
  const lock = LockService.getScriptLock();
  let acquired = false;
  try {
    lock.waitLock(30000);
    acquired = true;
    return callback();
  } finally {
    if (acquired) lock.releaseLock();
  }
}

function newConfirmationCode_(rows) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 30; attempt++) {
    const hex = Utilities.getUuid().replace(/-/g, '').toUpperCase();
    const bits = hex.split('').map(function (digit) {
      return parseInt(digit, 16).toString(2).padStart(4, '0');
    }).join('');
    let code = '';
    for (let i = 0; i < 8; i++) code += alphabet.charAt(parseInt(bits.slice(i * 5, i * 5 + 5), 2));
    if (!rows.some(function (row) { return String(row[1]) === code; })) return code;
  }
  throw new Error('無法產生唯一查詢碼');
}

function maskName_(name) {
  const chars = Array.from(name);
  if (chars.length <= 1) return chars.length ? 'Ｏ' : '';
  return chars.length === 2 ? chars[0] + 'Ｏ' : chars[0] + 'Ｏ'.repeat(chars.length - 2) + chars[chars.length - 1];
}

function maskEmail_(email) {
  const at = email.indexOf('@');
  if (at < 1) return '***';
  const local = email.slice(0, at);
  return (local.charAt(0) || '*') + '***@' + email.slice(at + 1);
}

function safeCell_(value) {
  return /^[=+\-@\t\r]/.test(value) ? "'" + value : value;
}

function cleanString_(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function isValidEmail_(email) {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function getSheet_(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss && ss.getSheetByName(name);
  if (!sheet) throw new Error('找不到工作表：' + name + '；請先執行 setup()');
  return sheet;
}

function fail_(error, field) {
  const result = { ok: false, error: error };
  if (field) result.field = field;
  return result;
}

function serverError_(error) {
  console.error(error && error.stack ? error.stack : error);
  return json_(fail_('SERVER'));
}

function json_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}
