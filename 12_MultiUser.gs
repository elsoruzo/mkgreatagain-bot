// ============================================================
// Multi-user: accounts, per-user API keys, quotas, ownership
// ============================================================

var PROVIDER_KEY_PROPS = {
  openrouter: 'OPENROUTER_API_KEY',
  pollinations: 'POLLINATIONS_API_KEY',
  groq: 'GROQ_API_KEY',
  gemini: 'GEMINI_API_KEY'
};

var PROVIDER_LABELS = {
  openrouter: 'OpenRouter',
  pollinations: 'Pollinations',
  groq: 'Groq',
  gemini: 'Gemini'
};

function todayKey() {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return d.getFullYear() + '-' + m + '-' + day;
}

// ---------- users ----------

function userRow(chatId) {
  const rows = readTable(SHEETS.USER_KEYS).filter(function (r) {
    return String(r.chat_id) === String(chatId);
  });
  return rows.length ? rows[rows.length - 1] : null;
}

function ensureUser(chatId, message) {
  const from = (message && message.from) || {};
  const name = [from.first_name, from.last_name].filter(Boolean).join(' ').trim();
  const username = from.username ? '@' + from.username : '';
  const row = userRow(chatId);
  const now = nowIso();

  if (!row) {
    appendObject(SHEETS.USER_KEYS, {
      chat_id: String(chatId),
      openrouter_key: '',
      pollinations_key: '',
      name: name,
      username: username,
      created_at: now,
      updated_at: now,
      last_seen: now
    });
    invalidateTable(SHEETS.USER_KEYS);
    logEvent('INFO', 'user:new', 'Новый пользователь ' + chatId + (username ? ' ' + username : ''), chatId);
    return userRow(chatId);
  }

  const lastSeen = row.last_seen ? new Date(row.last_seen).getTime() : 0;
  if ((name && name !== row.name) || (username && username !== row.username) || (Date.now() - lastSeen > 6 * 3600 * 1000)) {
    updateObject(SHEETS.USER_KEYS, row._row, {
      name: name || row.name || '',
      username: username || row.username || '',
      last_seen: now,
      updated_at: now
    });
    return userRow(chatId);
  }
  return row;
}

function userCount() {
  return readTable(SHEETS.USER_KEYS).filter(function (r) { return !!r.chat_id; }).length;
}

function userDisplayName(chatId) {
  const row = userRow(chatId);
  if (!row) return 'без имени';
  return row.name || row.username || 'без имени';
}

function isProUser(chatId, provider) {
  const providers = APP.KEY_PROVIDERS || ['openrouter', 'pollinations', 'groq', 'gemini'];
  if (isOwnerChat(chatId)) {
    if (provider) return !!keyInfo(chatId, provider).key;
    return providers.some(function (p) { return !!keyInfo(chatId, p).key; });
  }
  if (provider) return !!getUserKey(chatId, provider);
  return providers.some(function (p) { return !!getUserKey(chatId, p); });
}

function maskKey(value) {
  const key = String(value || '');
  if (!key) return '';
  if (key.length <= 10) return key.slice(0, 3) + '…';
  return key.slice(0, 6) + '…' + key.slice(-4);
}

function keySourceLabel(chatId, provider) {
  const info = keyInfo(chatId, provider);
  if (info.source === 'user') return 'свой ключ ' + maskKey(info.key);
  if (info.source === 'owner') return 'ключ бота (админ) ' + maskKey(info.key);
  if (info.source === 'shared') return 'общий ключ бота';
  return 'не задан';
}

// ---------- keys ----------

function getUserKey(chatId, provider) {
  const row = userRow(chatId);
  if (!row) return '';
  if (!provider || !PROVIDER_KEY_PROPS[provider]) return '';
  return String(row[provider + '_key'] || '');
}

function setUserKey(chatId, provider, value) {
  if (!provider || !PROVIDER_KEY_PROPS[provider]) return false;
  const row = userRow(chatId) || ensureUser(chatId, null);
  if (!row) return false;
  const patch = { updated_at: nowIso() };
  patch[provider + '_key'] = String(value || '');
  updateObject(SHEETS.USER_KEYS, row._row, patch);
  return true;
}

function clearUserKey(chatId, provider) {
  return setUserKey(chatId, provider, '');
}

function keyInfo(chatId, provider) {
  const user = getUserKey(chatId, provider);
  if (user) return { key: user, source: 'user', shared: false };
  const propName = PROVIDER_KEY_PROPS[provider] || '';
  const shared = propName ? prop(propName) : '';
  if (shared) {
    const owner = isOwnerChat(chatId);
    return { key: shared, source: owner ? 'owner' : 'shared', shared: true, owner: owner };
  }
  return { key: '', source: 'none', shared: false };
}

function personalKeyProviders(chatId) {
  return (APP.KEY_PROVIDERS || []).filter(function (p) {
    return !!getUserKey(chatId, p);
  });
}

function hasAnyKey(chatId, provider) {
  return !!keyInfo(chatId, provider).key;
}

// ---------- global counters ----------

function readDailyCounter(name) {
  try {
    return Number(PropertiesService.getScriptProperties().getProperty(name + '_' + todayKey()) || 0);
  } catch (e) { return 0; }
}

function bumpDailyCounter(name) {
  try {
    const props = PropertiesService.getScriptProperties();
    const key = name + '_' + todayKey();
    const next = Number(props.getProperty(key) || 0) + 1;
    props.setProperty(key, String(next));
    return next;
  } catch (e) { return 0; }
}

// ---------- per-user usage ----------

function usageCountToday(chatId, filter) {
  const today = new Date().toDateString();
  return readTable(SHEETS.USAGE).filter(function (r) {
    if (String(r.chat_id) !== String(chatId)) return false;
    try {
      if (new Date(r.timestamp).toDateString() !== today) return false;
    } catch (e) { return false; }
    if (!filter) return true;
    return filter(String(r.action || ''), String(r.model || ''));
  }).length;
}

function aiUsageToday(chatId) {
  return usageCountToday(chatId, function (action) {
    return action !== 'image' && action !== 'video' && action !== 'tts';
  });
}

function imageUsageToday(chatId) {
  return usageCountToday(chatId, function (action) { return action === 'image'; });
}

// ---------- quotas ----------

function quotaError(message, scope) {
  const err = new Error('QUOTA: ' + message);
  err.isQuota = true;
  err.quotaScope = scope || 'user';
  return err;
}

function checkAiQuota(chatId, source) {
  if (source === 'free') {
    const freeLimit = Number(APP.FREE_MODE_PER_DAY || 0);
    if (freeLimit > 0 && aiUsageToday(chatId) >= freeLimit) {
      throw quotaError('Дневной лимит бесплатного режима исчерпан (' + freeLimit + ' AI-запросов). Лимит обновится завтра.', 'user');
    }
    if (readDailyCounter('SHARED_FREE') >= APP.SHARED_FREE_PER_DAY) {
      throw quotaError('Общий бесплатный лимит бота на сегодня закончился.\n\n' +
        'Добавь свой ключ: /key openrouter sk-or-…, /key groq gsk_…, /key gemini AIza… или /key pollinations sk_… — и продолжишь сразу.', 'shared');
    }
    return;
  }

  const own = source === 'user' || source === 'owner';
  const limit = own ? APP.PRO_AI_PER_DAY : APP.FREE_AI_PER_DAY;
  const used = aiUsageToday(chatId);

  if (used >= limit) {
    if (own) {
      throw quotaError('Дневной лимит ' + limit + ' AI-запросов исчерпан. Лимит обновится завтра.', 'user');
    }
    throw quotaError('Бесплатный лимит на сегодня исчерпан (' + limit + ' AI-запросов).\n\n' +
      'Чтобы продолжить без общего лимита, добавь свой ключ:\n' +
      '• OpenRouter — /key openrouter sk-or-… (openrouter.ai/keys)\n' +
      '• Groq — /key groq gsk_… (console.groq.com/keys)\n' +
      '• Gemini — /key gemini AIza… (aistudio.google.com/apikey)\n' +
      '• Pollinations — /key pollinations sk_… (enter.pollinations.ai/keys)\n\n' +
      'Свои ключи дают до ' + APP.PRO_AI_PER_DAY + ' запросов в день и не зависят от других пользователей.', 'user');
  }

  if (source === 'shared-openrouter' && readDailyCounter('SHARED_OR') >= APP.SHARED_OPENROUTER_PER_DAY) {
    throw quotaError('Общий бесплатный лимит OpenRouter на сегодня закончился.\n\n' +
      'Добавь свой ключ OpenRouter: /key openrouter sk-or-… (openrouter.ai/keys) — и продолжишь сразу.', 'shared');
  }

  if ((source === 'shared-pollinations' || source === 'classic') && readDailyCounter('SHARED_AI') >= APP.SHARED_AI_PER_DAY) {
    throw quotaError('Общий бесплатный лимит бота на сегодня закончился.\n\n' +
      'Добавь свой ключ: /key pollinations sk_…, /key groq gsk_… или /key openrouter sk-or-…', 'shared');
  }
}

function recordAiUse(chatId, source) {
  if (!source || source === 'user' || source === 'owner') return;
  if (source === 'free') {
    bumpDailyCounter('SHARED_FREE');
    return;
  }
  bumpDailyCounter('SHARED_AI');
  if (source === 'shared-openrouter') bumpDailyCounter('SHARED_OR');
}

function checkImageQuota(chatId, source) {
  const own = source === 'user';
  const freeMode = !!APP.FREE_MODE_ENABLED && !own;
  const limit = own ? APP.PRO_IMAGES_PER_DAY
    : (freeMode ? APP.FREE_MODE_IMAGES_PER_DAY : APP.FREE_IMAGES_PER_DAY);
  const used = imageUsageToday(chatId);

  if (used >= limit) {
    if (own) {
      throw quotaError('Дневной лимит ' + limit + ' картинок исчерпан. Лимит обновится завтра.', 'user');
    }
    if (freeMode) {
      throw quotaError('Лимит картинок в бесплатном режиме на сегодня исчерпан (' + limit + ').\n\n' +
        'Лимит обновится завтра. Свой ключ Pollinations: /key pollinations sk_… — до ' +
        APP.PRO_IMAGES_PER_DAY + ' картинок в день.', 'user');
    }
    throw quotaError('Бесплатный лимит картинок на сегодня исчерпан (' + limit + ').\n\n' +
      'Свой ключ Pollinations: /key pollinations sk_… — до ' + APP.PRO_IMAGES_PER_DAY + ' картинок в день.', 'user');
  }

  if (!own && readDailyCounter('SHARED_IMG') >= APP.SHARED_IMAGES_PER_DAY) {
    throw quotaError('Общий лимит картинок на сегодня закончился.\n\n' +
      'Добавь свой ключ Pollinations: /key pollinations sk_…', 'shared');
  }
}

function recordImageUse(chatId, source) {
  if (!source || source === 'user') return;
  bumpDailyCounter('SHARED_IMG');
}

// ---------- rate limit ----------

function checkRateLimit(chatId) {
  const key = 'rl_' + chatId;
  const now = Date.now();
  let data = cacheGet(key);
  if (!data || !data.start || now - data.start > 60000) data = { start: now, count: 0 };
  data.count++;
  cachePut(key, data, 120);
  if (data.count > APP.RATE_LIMIT_MESSAGES_PER_MIN) {
    if (data.count === APP.RATE_LIMIT_MESSAGES_PER_MIN + 1) {
      sendMessage(chatId, '⏳ Слишком много сообщений. Подожди минуту и продолжи.');
    }
    return false;
  }
  return true;
}

// ---------- ownership ----------

function getDraftForChat(chatId, id) {
  const draft = getDraft(id);
  if (!draft || String(draft.chat_id) !== String(chatId)) return null;
  return draft;
}

function getResearchForChat(chatId, id) {
  const research = getResearch(id);
  if (!research || String(research.chat_id) !== String(chatId)) return null;
  return research;
}

function getVideoJobForChat(chatId, id) {
  const job = getVideoJob(id);
  if (!job || String(job.chat_id) !== String(chatId)) return null;
  return job;
}

// ---------- admin summary ----------

function todayTotals() {
  const today = new Date().toDateString();
  const rows = readTable(SHEETS.USAGE);
  let ai = 0;
  let images = 0;
  rows.forEach(function (r) {
    try {
      if (new Date(r.timestamp).toDateString() !== today) return;
    } catch (e) { return; }
    if (String(r.action) === 'image') images++;
    else if (String(r.action) !== 'video' && String(r.action) !== 'tts') ai++;
  });
  return { ai: ai, images: images };
}

function userQuotaLine(chatId) {
  const ownAi = isProUser(chatId, 'openrouter');
  const ownImages = isProUser(chatId, 'pollinations');
  const personal = personalKeyProviders(chatId);
  const freeMode = !!APP.FREE_MODE_ENABLED && !ownAi;
  const freeImages = !!APP.FREE_MODE_ENABLED && !ownImages;
  const aiLimit = ownAi ? APP.PRO_AI_PER_DAY
    : (freeMode ? (Number(APP.FREE_MODE_PER_DAY || 0) > 0 ? APP.FREE_MODE_PER_DAY : '∞') : APP.FREE_AI_PER_DAY);
  const imgLimit = ownImages ? APP.PRO_IMAGES_PER_DAY
    : (freeImages ? APP.FREE_MODE_IMAGES_PER_DAY : APP.FREE_IMAGES_PER_DAY);
  return {
    pro: ownAi || ownImages,
    ownAi: ownAi,
    ownImages: ownImages,
    freeMode: freeMode,
    freeImages: freeImages,
    personal: personal,
    ai: aiUsageToday(chatId) + ' / ' + aiLimit,
    aiUsed: aiUsageToday(chatId),
    aiLimit: aiLimit,
    images: imageUsageToday(chatId) + ' / ' + imgLimit,
    imagesUsed: imageUsageToday(chatId),
    imagesLimit: imgLimit
  };
}

function sharedQuotaSummary() {
  return {
    openrouter: readDailyCounter('SHARED_OR') + ' / ' + APP.SHARED_OPENROUTER_PER_DAY,
    ai: readDailyCounter('SHARED_AI') + ' / ' + APP.SHARED_AI_PER_DAY,
    free: readDailyCounter('SHARED_FREE') + ' / ' + APP.SHARED_FREE_PER_DAY,
    images: readDailyCounter('SHARED_IMG') + ' / ' + APP.SHARED_IMAGES_PER_DAY
  };
}
