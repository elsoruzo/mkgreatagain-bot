// ============================================================
// Google Sheets storage
// ============================================================

var _SS = null;
var _TABLE_CACHE = {};

function getSpreadsheet() {
  if (_SS) return _SS;
  const id = prop('SPREADSHEET_ID');
  if (!id) throw new Error('SPREADSHEET_ID не задан в Script Properties');
  _SS = SpreadsheetApp.openById(id);
  return _SS;
}

function getSheet(name) {
  const ss = getSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    writeHeaders(sh, HEADERS[name] || []);
  }
  return sh;
}

function writeHeaders(sheet, headers) {
  if (!headers || !headers.length) return;
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  sheet.getRange(1, 1, 1, headers.length)
    .setFontWeight('bold')
    .setBackground('#eef2f7')
    .setFontColor('#1f2937');
  sheet.setFrozenRows(1);
  try {
    for (let i = 0; i < headers.length; i++) {
      sheet.setColumnWidth(i + 1, i === 0 ? 180 : 150);
    }
  } catch (e) {}
}

function invalidateTable(name) {
  if (!name) { _TABLE_CACHE = {}; return; }
  delete _TABLE_CACHE[name];
}

function ensureSchema() {
  const ss = getSpreadsheet();
  Object.keys(HEADERS).forEach(function (name) {
    const expected = HEADERS[name].map(String);
    let sh = ss.getSheetByName(name);
    if (!sh) {
      sh = ss.insertSheet(name);
      writeHeaders(sh, expected);
      return;
    }
    const lastCol = Math.max(sh.getLastColumn(), 0);
    const current = lastCol ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String) : [];
    let matches = expected.every(function (h, i) { return current[i] === h; }) && current.length >= expected.length;
    if (matches) return;

    // New trailing columns (for example UserKeys groq_key/gemini_key):
    // keep existing data and just append the missing headers.
    if (current.length && current.length < expected.length &&
        expected.slice(0, current.length).every(function (h, i) { return current[i] === h; })) {
      sh.getRange(1, current.length + 1, 1, expected.length - current.length)
        .setValues([expected.slice(current.length)]);
      invalidateTable(name);
      return;
    }

    // Settings: migrate old "chat_id, model" layout.
    if (name === SHEETS.SETTINGS && current.indexOf('model') !== -1) {
      const rows = sh.getDataRange().getValues();
      const oldHeaders = rows.shift().map(String);
      const chatIdx = oldHeaders.indexOf('chat_id');
      const modelIdx = oldHeaders.indexOf('model');
      const newSheet = ss.insertSheet(name + '_v5_' + Date.now());
      writeHeaders(newSheet, expected);
      rows.forEach(function (row) {
        if (!row[chatIdx]) return;
        const mapped = { chat_id: String(row[chatIdx]), text_model: modelIdx >= 0 ? String(row[modelIdx] || '') : '', updated_at: nowIso() };
        newSheet.appendRow(expected.map(function (h) { return mapped[h] === undefined ? '' : mapped[h]; }));
      });
      ss.deleteSheet(sh);
      newSheet.setName(name);
      invalidateTable(name);
      return;
    }

    // Queue: old layout without attempts/update_id — append the new columns.
    if (name === SHEETS.QUEUE && current.indexOf('timestamp') === 0 && current.indexOf('attempts') === -1) {
      sh.getRange(1, current.length + 1, 1, expected.length - current.length)
        .setValues([expected.slice(current.length)]);
      invalidateTable(name);
      return;
    }

    // Empty sheet: just rewrite headers.
    if (sh.getLastRow() <= 1) {
      writeHeaders(sh, expected);
      invalidateTable(name);
      return;
    }

    // Unknown old layout with data: preserve it and start fresh.
    const oldName = name + '_old_' + Date.now();
    sh.setName(oldName);
    sh = ss.insertSheet(name);
    writeHeaders(sh, expected);
    invalidateTable(name);
    logEvent('WARN', 'schema', 'Лист ' + name + ' имел старую структуру и сохранён как ' + oldName);
  });
}

function readTable(name) {
  if (_TABLE_CACHE[name]) return _TABLE_CACHE[name];
  const sh = getSheet(name);
  const values = sh.getDataRange().getValues();
  if (values.length < 2) {
    _TABLE_CACHE[name] = [];
    return [];
  }
  const headers = values[0].map(String);
  const rows = [];
  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    let hasData = false;
    const obj = { _row: i + 1 };
    for (let j = 0; j < headers.length; j++) {
      const value = row[j];
      obj[headers[j]] = value;
      if (value !== '' && value !== null && value !== undefined) hasData = true;
    }
    if (hasData) rows.push(obj);
  }
  _TABLE_CACHE[name] = rows;
  return rows;
}

function appendObject(name, obj) {
  const sh = getSheet(name);
  const headers = HEADERS[name] || sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  const row = headers.map(function (h) {
    const value = obj[h];
    return value === undefined || value === null ? '' : value;
  });
  sh.appendRow(row);
  invalidateTable(name);
  return sh.getLastRow();
}

function updateObject(name, rowNumber, patch) {
  const sh = getSheet(name);
  const headers = HEADERS[name] || sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  const current = sh.getRange(rowNumber, 1, 1, headers.length).getValues()[0];
  const next = headers.map(function (h, i) {
    return patch[h] === undefined ? current[i] : patch[h];
  });
  sh.getRange(rowNumber, 1, 1, headers.length).setValues([next]);
  invalidateTable(name);
}

function deleteSheetRow(name, rowNumber) {
  getSheet(name).deleteRow(rowNumber);
  invalidateTable(name);
}

function trimSheet(name, keepRows) {
  const sh = getSheet(name);
  const extra = sh.getLastRow() - 1 - (keepRows || 500);
  if (extra > 0) {
    sh.deleteRows(2, extra);
    invalidateTable(name);
  }
}

// ============================================================
// Settings & state
// ============================================================

function getSettings(chatId) {
  const base = defaultSettings();
  const rows = readTable(SHEETS.SETTINGS);
  const found = rows.filter(function (r) { return String(r.chat_id) === String(chatId); }).pop();
  if (!found) return Object.assign({ chat_id: String(chatId) }, base);
  return Object.assign(base, {
    chat_id: String(found.chat_id),
    text_model: String(found.text_model || base.text_model),
    vision_model: String(found.vision_model || base.vision_model),
    channel_id: String(found.channel_id || ''),
    channel_title: String(found.channel_title || ''),
    autopublish: String(found.autopublish || 'off'),
    language: String(found.language || 'ru'),
    state: String(found.state || ''),
    state_data: String(found.state_data || ''),
    updated_at: found.updated_at || ''
  });
}

function saveSettings(chatId, patch) {
  const rows = readTable(SHEETS.SETTINGS);
  const found = rows.filter(function (r) { return String(r.chat_id) === String(chatId); }).pop();
  const merged = Object.assign({}, found || { chat_id: String(chatId) }, patch, { updated_at: nowIso() });
  if (found) updateObject(SHEETS.SETTINGS, found._row, merged);
  else appendObject(SHEETS.SETTINGS, merged);
  return getSettings(chatId);
}

function deleteSettingByChat(chatId) {
  const rows = readTable(SHEETS.SETTINGS)
    .filter(function (r) { return String(r.chat_id) === String(chatId); })
    .sort(function (a, b) { return b._row - a._row; });
  rows.forEach(function (r) { deleteSheetRow(SHEETS.SETTINGS, r._row); });
  return rows.length;
}

function setState(chatId, state, data) {
  saveSettings(chatId, { state: state || '', state_data: data ? JSON.stringify(data) : '' });
}

function getState(chatId) {
  const settings = getSettings(chatId);
  let data = null;
  if (settings.state_data) {
    try { data = JSON.parse(settings.state_data); } catch (e) {}
  }
  return { state: settings.state, data: data };
}

function clearState(chatId) {
  saveSettings(chatId, { state: '', state_data: '' });
}

// ============================================================
// Style samples & profile
// ============================================================

function addStyleSample(chatId, kind, text, imageUrl, analysis, source) {
  if (!chatId) throw new Error('addStyleSample: chat_id is required — стили не должны быть общими');
  const clean = normalizeWhitespace(text || '');
  const obj = {
    id: uuid('s_'),
    chat_id: String(chatId),
    created_at: nowIso(),
    kind: kind || 'text',
    text: truncate(clean, 20000, '…'),
    image_url: imageUrl || '',
    analysis: analysis ? truncate(String(analysis), 8000, '…') : '',
    source: source || 'telegram'
  };
  appendObject(SHEETS.STYLE_SAMPLES, obj);
  return obj;
}

function getStyleSamples(chatId, limit) {
  const rows = readTable(SHEETS.STYLE_SAMPLES).filter(function (r) {
    return String(r.chat_id) === String(chatId);
  });
  rows.sort(function (a, b) { return String(a.created_at).localeCompare(String(b.created_at)); });
  const sliced = limit ? rows.slice(-limit) : rows;
  return sliced.map(function (r) {
    return {
      id: r.id,
      created_at: r.created_at,
      kind: r.kind,
      text: String(r.text || ''),
      image_url: r.image_url || '',
      analysis: String(r.analysis || ''),
      source: r.source || ''
    };
  });
}

function countStyleSamples(chatId) {
  return getStyleSamples(chatId).length;
}

function clearStyleData(chatId) {
  const rows = readTable(SHEETS.STYLE_SAMPLES).filter(function (r) {
    return String(r.chat_id) === String(chatId);
  });
  rows.sort(function (a, b) { return b._row - a._row; }).forEach(function (r) {
    deleteSheetRow(SHEETS.STYLE_SAMPLES, r._row);
  });
  const profiles = readTable(SHEETS.STYLE_PROFILE).filter(function (r) {
    return String(r.chat_id) === String(chatId);
  });
  profiles.sort(function (a, b) { return b._row - a._row; }).forEach(function (r) {
    deleteSheetRow(SHEETS.STYLE_PROFILE, r._row);
  });
}

function getStyleProfile(chatId) {
  const rows = readTable(SHEETS.STYLE_PROFILE).filter(function (r) {
    return String(r.chat_id) === String(chatId);
  });
  if (!rows.length) return null;
  const row = rows[rows.length - 1];
  let profile = null;
  try { profile = JSON.parse(String(row.profile_json || '{}')); } catch (e) {}
  return {
    updated_at: row.updated_at,
    profile: profile || {},
    summary: String(row.summary || ''),
    samples_count: Number(row.samples_count || 0)
  };
}

function saveStyleProfile(chatId, profile, summary, samplesCount) {
  if (!chatId) throw new Error('saveStyleProfile: chat_id is required — стили не должны быть общими');
  const rows = readTable(SHEETS.STYLE_PROFILE).filter(function (r) {
    return String(r.chat_id) === String(chatId);
  });
  const obj = {
    chat_id: String(chatId),
    updated_at: nowIso(),
    profile_json: JSON.stringify(profile || {}),
    summary: truncate(summary || '', 12000, '…'),
    samples_count: samplesCount || 0
  };
  if (rows.length) updateObject(SHEETS.STYLE_PROFILE, rows[rows.length - 1]._row, obj);
  else appendObject(SHEETS.STYLE_PROFILE, obj);
}

// ============================================================
// Research
// ============================================================

function saveResearch(chatId, topic, brief, sources) {
  const obj = {
    id: uuid('r_'),
    chat_id: String(chatId),
    created_at: nowIso(),
    topic: String(topic),
    brief: truncate(brief || '', 30000, '…'),
    sources_json: JSON.stringify(sources || []),
    status: 'READY'
  };
  appendObject(SHEETS.RESEARCH, obj);
  return {
    id: obj.id,
    chat_id: obj.chat_id,
    created_at: obj.created_at,
    topic: obj.topic,
    brief: obj.brief,
    sources: sources || [],
    status: obj.status
  };
}

function getResearch(id) {
  const row = readTable(SHEETS.RESEARCH).filter(function (r) { return String(r.id) === String(id); })[0];
  if (!row) return null;
  let sources = [];
  try { sources = JSON.parse(String(row.sources_json || '[]')); } catch (e) {}
  return {
    id: row.id,
    chat_id: String(row.chat_id),
    created_at: row.created_at,
    topic: String(row.topic || ''),
    brief: String(row.brief || ''),
    sources: sources,
    status: row.status
  };
}

function findRecentResearch(chatId, topic, hours) {
  const cutoff = Date.now() - (hours || APP.RESEARCH_REUSE_HOURS) * 3600 * 1000;
  const normalized = normalizeWhitespace(topic).toLowerCase();
  const rows = readTable(SHEETS.RESEARCH).filter(function (r) {
    return String(r.chat_id) === String(chatId) &&
      normalizeWhitespace(String(r.topic || '')).toLowerCase() === normalized &&
      new Date(r.created_at).getTime() >= cutoff;
  });
  if (!rows.length) return null;
  return getResearch(rows[rows.length - 1].id);
}

// ============================================================
// Drafts
// ============================================================

function createDraft(chatId, type, topic, title, body, images, researchId, language, extra) {
  const more = extra || {};
  const obj = {
    id: uuid('d_'),
    chat_id: String(chatId),
    created_at: nowIso(),
    type: type || 'post',
    topic: topic || '',
    title: title || '',
    body: body || '',
    images_json: JSON.stringify(images || []),
    video_url: '',
    video_file_id: '',
    video_prompt: more.video_prompt || '',
    video_script: more.video_script || '',
    telegraph_url: '',
    research_id: researchId || '',
    status: 'DRAFT',
    message_id: '',
    language: language || appLanguage(chatId)
  };
  appendObject(SHEETS.DRAFTS, obj);
  return getDraft(obj.id);
}

function getDraft(id) {
  const row = readTable(SHEETS.DRAFTS).filter(function (r) { return String(r.id) === String(id); })[0];
  if (!row) return null;
  let images = [];
  try { images = JSON.parse(String(row.images_json || '[]')); } catch (e) {}
  return {
    id: row.id,
    chat_id: String(row.chat_id),
    created_at: row.created_at,
    type: String(row.type || 'post'),
    topic: String(row.topic || ''),
    title: String(row.title || ''),
    body: String(row.body || ''),
    images: images,
    video_url: String(row.video_url || ''),
    video_file_id: String(row.video_file_id || ''),
    video_prompt: String(row.video_prompt || ''),
    video_script: String(row.video_script || ''),
    telegraph_url: String(row.telegraph_url || ''),
    research_id: String(row.research_id || ''),
    status: String(row.status || 'DRAFT'),
    message_id: row.message_id,
    language: String(row.language || 'ru')
  };
}

function updateDraft(id, patch) {
  const row = readTable(SHEETS.DRAFTS).filter(function (r) { return String(r.id) === String(id); })[0];
  if (!row) return null;
  const next = Object.assign({}, patch);
  if (next.images) { next.images_json = JSON.stringify(next.images); delete next.images; }
  updateObject(SHEETS.DRAFTS, row._row, next);
  return getDraft(id);
}

function deleteDraftById(id, chatId) {
  const row = readTable(SHEETS.DRAFTS).filter(function (r) {
    if (String(r.id) !== String(id)) return false;
    if (chatId && String(r.chat_id) !== String(chatId)) return false;
    return true;
  })[0];
  if (!row) return null;
  const deleted = {
    id: String(row.id),
    chat_id: String(row.chat_id),
    title: String(row.title || ''),
    type: String(row.type || ''),
    chars: String(row.body || '').length
  };
  deleteSheetRow(SHEETS.DRAFTS, row._row);
  return deleted;
}

function listDrafts(chatId, limit) {
  const rows = readTable(SHEETS.DRAFTS).filter(function (r) { return String(r.chat_id) === String(chatId); });
  rows.sort(function (a, b) { return String(b.created_at).localeCompare(String(a.created_at)); });
  return rows.slice(0, limit || 10).map(function (r) { return getDraft(r.id); });
}

function getLatestDraft(chatId) {
  const drafts = listDrafts(chatId, 1);
  return drafts.length ? drafts[0] : null;
}

function savePublished(draft) {
  const obj = {
    id: uuid('p_'),
    created_at: nowIso(),
    chat_id: String(draft.chat_id),
    type: draft.type,
    topic: draft.topic,
    body: truncate(draft.body || '', 30000, '…'),
    media_json: JSON.stringify(draft.images || [])
  };
  appendObject(SHEETS.PUBLISHED, obj);
  return obj;
}

// ============================================================
// Video jobs
// ============================================================

function createVideoJob(chatId, draftId, jobId, prompt, model, messageId) {
  const obj = {
    id: uuid('v_'),
    chat_id: String(chatId),
    draft_id: draftId || '',
    job_id: jobId || '',
    status: 'PENDING',
    prompt: prompt || '',
    model: model || '',
    created_at: nowIso(),
    result_url: '',
    message_id: messageId || ''
  };
  appendObject(SHEETS.VIDEO_JOBS, obj);
  return obj;
}

function getVideoJob(id) {
  const row = readTable(SHEETS.VIDEO_JOBS).filter(function (r) { return String(r.id) === String(id); })[0];
  if (!row) return null;
  return {
    id: row.id,
    chat_id: String(row.chat_id),
    draft_id: String(row.draft_id || ''),
    job_id: String(row.job_id || ''),
    status: String(row.status || 'PENDING'),
    prompt: String(row.prompt || ''),
    model: String(row.model || ''),
    created_at: row.created_at,
    result_url: String(row.result_url || ''),
    message_id: row.message_id,
    _row: row._row
  };
}

function updateVideoJob(id, patch) {
  const row = readTable(SHEETS.VIDEO_JOBS).filter(function (r) { return String(r.id) === String(id); })[0];
  if (!row) return null;
  updateObject(SHEETS.VIDEO_JOBS, row._row, patch);
  return getVideoJob(id);
}

function listVideoJobs(status) {
  return readTable(SHEETS.VIDEO_JOBS)
    .filter(function (r) { return !status || String(r.status) === status; })
    .map(function (r) { return getVideoJob(r.id); });
}

// ============================================================
// Usage & queue
// ============================================================

function logUsage(chatId, action, model, usage) {
  try {
    const u = usage || {};
    appendObject(SHEETS.USAGE, {
      timestamp: new Date(),
      chat_id: String(chatId || ''),
      action: action || '',
      model: model || '',
      prompt_tokens: u.prompt_tokens || 0,
      completion_tokens: u.completion_tokens || 0,
      cost: u.cost || 0
    });
    if (getSheet(SHEETS.USAGE).getLastRow() > 1200) {
      trimSheet(SHEETS.USAGE, 900);
    }
  } catch (e) {}
}

function enqueueUpdate(update) {
  const chatId = update.message ? update.message.chat.id :
    (update.callback_query && update.callback_query.message ? update.callback_query.message.chat.id : '');
  appendObject(SHEETS.QUEUE, {
    timestamp: Date.now(),
    chat_id: chatId,
    payload: JSON.stringify(update),
    status: 'PENDING',
    attempts: 0,
    update_id: update.update_id || ''
  });
}

function pendingQueueRows(limit) {
  return readTable(SHEETS.QUEUE)
    .filter(function (r) { return String(r.status) === 'PENDING'; })
    .sort(function (a, b) { return Number(a.timestamp) - Number(b.timestamp); })
    .slice(0, limit || APP.QUEUE_BATCH);
}

function updateQueueRow(rowNumber, patch) {
  updateObject(SHEETS.QUEUE, rowNumber, patch);
}

function deleteQueueRow(rowNumber) {
  deleteSheetRow(SHEETS.QUEUE, rowNumber);
}
