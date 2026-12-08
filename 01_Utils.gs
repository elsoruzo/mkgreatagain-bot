// ============================================================
// Utilities
// ============================================================

function nowIso() {
  return new Date().toISOString();
}

function uuid(prefix) {
  return (prefix || '') + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
}

function hashText(text) {
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, String(text || ''));
  return digest.map(function (b) {
    const v = (b < 0 ? b + 256 : b).toString(16);
    return v.length === 1 ? '0' + v : v;
  }).join('');
}

function truncate(text, max, suffix) {
  const s = String(text || '');
  if (s.length <= max) return s;
  return s.slice(0, Math.max(0, max - (suffix || '…').length)) + (suffix || '…');
}

function escapeHtml(text) {
  return String(text == null ? '' : text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function htmlDecode(text) {
  return String(text == null ? '' : text)
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#x([0-9a-f]+);/gi, function (_, hex) {
      try { return String.fromCharCode(parseInt(hex, 16)); } catch (e) { return ''; }
    })
    .replace(/&#(\d+);/g, function (_, num) {
      try { return String.fromCharCode(parseInt(num, 10)); } catch (e) { return ''; }
    });
}

function stripTags(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr|section|article)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\r/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function normalizeWhitespace(text) {
  return String(text || '')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function chunkText(text, maxLen) {
  const source = String(text || '');
  const limit = maxLen || APP.MAX_TG_TEXT;
  if (source.length <= limit) return [source];
  const chunks = [];
  let rest = source;
  while (rest.length > limit) {
    let cut = rest.lastIndexOf('\n', limit);
    if (cut < Math.floor(limit * 0.5)) cut = rest.lastIndexOf(' ', limit);
    if (cut < Math.floor(limit * 0.5)) cut = limit;
    chunks.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) chunks.push(rest);
  return chunks;
}

function extractJson(text) {
  if (!text) return null;
  let s = String(text).trim();
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  const first = s.indexOf('{');
  const last = s.lastIndexOf('}');
  if (first === -1 || last === -1 || last <= first) return null;
  let candidate = s.slice(first, last + 1);
  try { return JSON.parse(candidate); } catch (e) {}
  let fixed = candidate
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/,\s*([}\]])/g, '$1')
    .replace(/([{,]\s*)([A-Za-z_][A-Za-z0-9_]*)\s*:/g, '$1"$2":')
    .replace(/:\s*'([^']*)'/g, ': "$1"');
  try { return JSON.parse(fixed); } catch (e) {}
  return null;
}

function isUrl(text) {
  return /^https?:\/\/[^\s]+$/i.test(String(text || '').trim());
}

function isRussianText(text) {
  const s = String(text || '');
  const cyr = (s.match(/[А-Яа-яЁё]/g) || []).length;
  const lat = (s.match(/[A-Za-z]/g) || []).length;
  return cyr > lat;
}

function languageName(code) {
  if (code === 'en') return 'English';
  if (code === 'ru+en' || code === 'both') return 'Russian and English';
  return 'Russian';
}

function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1024 / 1024).toFixed(1) + ' MB';
}

function uniqueBy(items, keyFn) {
  const seen = {};
  const out = [];
  (items || []).forEach(function (item) {
    const key = keyFn ? keyFn(item) : item;
    if (!key || seen[key]) return;
    seen[key] = true;
    out.push(item);
  });
  return out;
}

function sleepMs(ms) {
  Utilities.sleep(Math.max(0, Number(ms) || 0));
}

function cacheGet(key) {
  try {
    const raw = CacheService.getScriptCache().get(key);
    return raw ? JSON.parse(raw) : null;
  } catch (e) { return null; }
}

function cachePut(key, value, ttlSeconds) {
  try {
    CacheService.getScriptCache().put(key, JSON.stringify(value), ttlSeconds || APP.CACHE_TTL_SECONDS);
  } catch (e) {
    // Cache is an optimization, never a hard dependency.
  }
}

function cacheRemove(key) {
  try { CacheService.getScriptCache().remove(key); } catch (e) {}
}

function httpFetch(url, options) {
  const opts = Object.assign({}, options || {});
  const retries = opts.retries === undefined ? 1 : opts.retries;
  delete opts.retries;
  opts.muteHttpExceptions = true;
  if (opts.followRedirects === undefined) opts.followRedirects = true;
  let lastError = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = UrlFetchApp.fetch(url, opts);
      const code = res.getResponseCode();
      if ((code === 429 || code === 502 || code === 503 || code === 504) && attempt < retries) {
        sleepMs(1200 * (attempt + 1));
        continue;
      }
      return res;
    } catch (e) {
      lastError = e;
      if (attempt < retries) {
        sleepMs(1000 * (attempt + 1));
        continue;
      }
    }
  }
  if (lastError) throw lastError;
  return null;
}

function fetchJson(url, options) {
  const res = httpFetch(url, options);
  if (!res) return { ok: false, code: 0, error: 'no response', body: '' };
  const code = res.getResponseCode();
  const body = res.getContentText();
  let data = null;
  try { data = JSON.parse(body); } catch (e) {}
  return { ok: code >= 200 && code < 300, code: code, data: data, body: body };
}

function logEvent(level, action, message, chatId) {
  const line = String(message == null ? '' : message);
  try { Logger.log('[' + level + '] ' + action + ': ' + line); } catch (e) {}
  if (level === 'INFO' && !prop('LOG_INFO', 'off').match(/^(1|on|true|yes)$/i)) return;
  try {
    const sheet = getSheet(SHEETS.LOGS);
    sheet.appendRow([new Date(), level, chatId || '', action || '', truncate(line, 4500, '…')]);
    if (sheet.getLastRow() > 700) {
      sheet.deleteRows(2, sheet.getLastRow() - 600);
    }
  } catch (e) {
    // Logging must never break the bot.
  }
}

function logError(action, error, chatId) {
  const msg = error && error.stack ? (error.message + '\n' + error.stack) : String(error);
  logEvent('ERROR', action, msg, chatId);
}

function sendError(chatId, action, error) {
  logError(action, error, chatId);
  try {
    const raw = String(error && error.message ? error.message : error);
    if ((error && error.isQuota) || raw.indexOf('QUOTA:') === 0) {
      const message = raw.replace(/^QUOTA:\s*/, '');
      sendMessage(chatId, UI.WARN + ' ' + message);
      return;
    }
    sendMessage(chatId, UI.ERR + ' Ошибка в «' + action + '».\n\n' + truncate(raw, 600) +
      '\n\nПопробуй ещё раз или посмотри /debug.');
  } catch (e) {}
}

function parseCommand(text) {
  const clean = String(text || '').trim();
  const match = clean.match(/^\/([^\s@]+)(?:@[^\s]+)?(?:\s+([\s\S]+))?$/);
  if (!match) return { command: null, args: null };
  return { command: match[1].toLowerCase(), args: match[2] ? match[2].trim() : null };
}

function normalizeCommand(cmd) {
  const map = {
    'старт': 'start',
    'помощь': 'help',
    'статья': 'article',
    'пост': 'post',
    'видео': 'video',
    'исследование': 'research',
    'стиль': 'style',
    'настройки': 'settings',
    'модель': 'model',
    'канал': 'channel',
    'черновики': 'drafts',
    'картинки': 'images',
    'очистить': 'clear'
  };
  return map[cmd] || cmd;
}

function shortTopic(text, max) {
  const t = normalizeWhitespace(text).replace(/^https?:\/\/\S+\s*/i, '');
  return truncate(t, max || 80);
}

function isLikelyTopic(text) {
  const s = String(text || '').trim();
  if (!s || s.length < 3 || s.length > 300) return false;
  if (isUrl(s)) return false;
  if (/^(https?:\/\/|www\.)/i.test(s)) return false;
  return true;
}
