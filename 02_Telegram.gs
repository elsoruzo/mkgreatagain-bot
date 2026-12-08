// ============================================================
// Telegram Bot API
// ============================================================

function tgToken() {
  const token = prop('TELEGRAM_TOKEN');
  if (!token) throw new Error('TELEGRAM_TOKEN не задан в Script Properties');
  return token;
}

function tgUrl(method) {
  return 'https://api.telegram.org/bot' + tgToken() + '/' + method;
}

function tgApi(method, payload) {
  try {
    const res = UrlFetchApp.fetch(tgUrl(method), {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify(payload || {}),
      muteHttpExceptions: true
    });
    const body = res.getContentText();
    let json = null;
    try { json = JSON.parse(body); } catch (e) {}
    if (!json) json = { ok: false, description: body };
    if (!json.ok) {
      logEvent('WARN', 'telegram:' + method, (json.description || body || '').toString(), payload && payload.chat_id);
    }
    return json;
  } catch (e) {
    logError('telegram:' + method, e, payload && payload.chat_id);
    return { ok: false, description: String(e) };
  }
}

function tgMultipart(method, payload) {
  try {
    const res = UrlFetchApp.fetch(tgUrl(method), {
      method: 'post',
      payload: payload,
      muteHttpExceptions: true
    });
    const body = res.getContentText();
    let json = null;
    try { json = JSON.parse(body); } catch (e) {}
    if (!json) json = { ok: false, description: body };
    if (!json.ok) {
      logEvent('WARN', 'telegram:' + method, (json.description || body || '').toString(), payload && payload.chat_id);
    }
    return json;
  } catch (e) {
    logError('telegram:' + method, e, payload && payload.chat_id);
    return { ok: false, description: String(e) };
  }
}

function tgPrepareExtra(extra) {
  const out = Object.assign({}, extra || {});
  if (out.reply_markup && typeof out.reply_markup !== 'string') {
    out.reply_markup = JSON.stringify(out.reply_markup);
  }
  return out;
}

function sendMessage(chatId, text, extra) {
  const source = String(text == null ? '' : text).trim() || '…';
  const chunks = chunkText(source, APP.MAX_TG_TEXT);
  let last = null;
  for (let i = 0; i < chunks.length; i++) {
    const payload = Object.assign({
      chat_id: String(chatId),
      text: chunks[i],
      disable_web_page_preview: true
    }, tgPrepareExtra(extra || {}));
    if (i > 0) delete payload.reply_markup;
    last = tgApi('sendMessage', payload);
    if (!last.ok) break;
  }
  return last || { ok: false };
}

function editMessage(chatId, messageId, text, extra) {
  const source = String(text == null ? '' : text).trim() || '…';
  const shortened = source.length > APP.MAX_TG_TEXT ? truncate(source, APP.MAX_TG_TEXT - 20, '\n\n…') : source;
  const payload = Object.assign({
    chat_id: String(chatId),
    message_id: messageId,
    text: shortened,
    disable_web_page_preview: true
  }, tgPrepareExtra(extra || {}));
  const result = tgApi('editMessageText', payload);
  if (!result.ok) {
    const desc = String(result.description || '');
    if (desc.indexOf('message is not modified') !== -1) return result;
    if (desc.indexOf("message can't be edited") !== -1 || desc.indexOf('message to edit not found') !== -1) {
      return sendMessage(chatId, source, extra);
    }
  }
  if (result.ok && source.length > shortened.length) {
    sendMessage(chatId, source.slice(shortened.length).trim(), extra);
  }
  return result;
}

function deleteMessage(chatId, messageId) {
  if (!messageId) return { ok: false };
  return tgApi('deleteMessage', { chat_id: String(chatId), message_id: messageId });
}

function sendChatAction(chatId, action) {
  return tgApi('sendChatAction', { chat_id: String(chatId), action: action || 'typing' });
}

function sendTyping(chatId) {
  try { sendChatAction(chatId, 'typing'); } catch (e) {}
}

function answerCallback(callbackId, text) {
  return tgApi('answerCallbackQuery', { callback_query_id: callbackId, text: text || '', show_alert: false });
}

function sendPhotoBlob(chatId, blob, caption, extra) {
  if (!blob) return { ok: false, description: 'empty blob' };
  try { blob.setName(blob.getName() || 'image.jpg'); } catch (e) {}
  const payload = Object.assign({
    chat_id: String(chatId),
    caption: truncate(caption || '', 1024, '…')
  }, tgPrepareExtra(extra || {}));
  payload.photo = blob;
  return tgMultipart('sendPhoto', payload);
}

function sendPhotoUrl(chatId, url, caption, extra) {
  const direct = tgApi('sendPhoto', Object.assign({
    chat_id: String(chatId),
    photo: url,
    caption: truncate(caption || '', 1024, '…')
  }, tgPrepareExtra(extra || {})));
  if (direct.ok) return direct;
  try {
    const res = httpFetch(url, { retries: 1 });
    if (res && res.getResponseCode() === 200) {
      return sendPhotoBlob(chatId, res.getBlob(), caption, extra);
    }
  } catch (e) {
    logError('sendPhotoUrl', e, chatId);
  }
  return direct;
}

function sendDocumentText(chatId, filename, text, caption, mimeType) {
  const blob = Utilities.newBlob(String(text || ''), mimeType || 'text/plain', filename || 'document.txt');
  const payload = {
    chat_id: String(chatId),
    caption: truncate(caption || '', 1024, '…')
  };
  payload.document = blob;
  return tgMultipart('sendDocument', payload);
}

function sendVideoBlob(chatId, blob, caption, extra) {
  if (!blob) return { ok: false, description: 'empty video' };
  try { blob.setName(blob.getName() || 'video.mp4'); } catch (e) {}
  const payload = Object.assign({
    chat_id: String(chatId),
    caption: truncate(caption || '', 1024, '…'),
    supports_streaming: true
  }, tgPrepareExtra(extra || {}));
  payload.video = blob;
  return tgMultipart('sendVideo', payload);
}

function sendAudioBlob(chatId, blob, caption, extra) {
  if (!blob) return { ok: false, description: 'empty audio' };
  try { blob.setName(blob.getName() || 'audio.mp3'); } catch (e) {}
  const payload = Object.assign({
    chat_id: String(chatId),
    caption: truncate(caption || '', 1024, '…')
  }, tgPrepareExtra(extra || {}));
  payload.audio = blob;
  return tgMultipart('sendAudio', payload);
}

function getTelegramFile(fileId) {
  const info = tgApi('getFile', { file_id: fileId });
  if (!info.ok || !info.result || !info.result.file_path) return null;
  return info.result;
}

function downloadTelegramFile(fileId) {
  const file = getTelegramFile(fileId);
  if (!file) return null;
  const url = 'https://api.telegram.org/file/bot' + tgToken() + '/' + file.file_path;
  const res = httpFetch(url, { retries: 1 });
  if (!res || res.getResponseCode() !== 200) return null;
  const blob = res.getBlob();
  const name = file.file_path.split('/').pop() || ('telegram_' + Date.now());
  try { blob.setName(name); } catch (e) {}
  return blob;
}

function getMe() {
  return tgApi('getMe', {});
}

function getWebhookInfo() {
  return tgApi('getWebhookInfo', {});
}

function setWebhook(url) {
  const target = url || prop('WEBAPP_URL') || '';
  if (!target) throw new Error('Нет URL веб-приложения. Укажи WEBAPP_URL в Script Properties.');
  const res = UrlFetchApp.fetch('https://api.telegram.org/bot' + tgToken() + '/setWebhook', {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({
      url: target,
      allowed_updates: ['message', 'callback_query'],
      drop_pending_updates: true,
      max_connections: 40
    }),
    muteHttpExceptions: true
  });
  const json = JSON.parse(res.getContentText());
  if (json.ok) setProp('WEBAPP_URL', target);
  return json;
}

function deleteWebhook() {
  return tgApi('deleteWebhook', { drop_pending_updates: false });
}

function getChatInfo(chatId) {
  return tgApi('getChat', { chat_id: String(chatId) });
}

function getChatMember(chatId, userId) {
  return tgApi('getChatMember', { chat_id: String(chatId), user_id: String(userId) });
}

// ============================================================
// Keyboards
// ============================================================

function inlineKeyboard(rows) {
  return { inline_keyboard: rows };
}

function mainMenuKeyboard() {
  return inlineKeyboard([
    [{ text: '✍️ Статья', callback_data: 'menu:article' }, { text: '📱 Пост', callback_data: 'menu:post' }],
    [{ text: '🎬 Видео', callback_data: 'menu:video' }, { text: '🔎 Исследование', callback_data: 'menu:research' }],
    [{ text: '🎨 Картинки', callback_data: 'menu:images' }, { text: '✍️ Стиль', callback_data: 'menu:style' }],
    [{ text: '⚙️ Настройки', callback_data: 'menu:settings' }, { text: '📚 Помощь', callback_data: 'menu:help' }]
  ]);
}

function draftKeyboard(draft) {
  const id = draft.id;
  const rows = [
    [{ text: '✅ Опубликовать', callback_data: 'approve:' + id }, { text: '✏️ Редактировать', callback_data: 'edit:' + id }],
    [{ text: '🔄 Перегенерировать', callback_data: 'regen:' + id }, { text: '🖼 Ещё картинки', callback_data: 'images:' + id }]
  ];
  const second = [];
  if (draft.type !== 'video') second.push({ text: '🎬 Видео', callback_data: 'video:' + id });
  if (draft.research_id) second.push({ text: '📚 Источники', callback_data: 'sources:' + id });
  if (second.length) rows.push(second);
  const third = [{ text: '🌐 English', callback_data: 'lang:' + id }];
  if (getSettings(draft.chat_id).channel_id) {
    third.push({ text: '📢 В канал', callback_data: 'publish:' + id });
  }
  rows.push(third);
  return inlineKeyboard(rows);
}

function settingsKeyboard(chatId) {
  const settings = getSettings(chatId);
  const rows = [
    [{ text: '🧠 Текстовая модель', callback_data: 'model:text' }, { text: '👁 Vision-модель', callback_data: 'model:vision' }],
    [{ text: '📢 Канал: ' + (settings.channel_id ? 'задан' : 'не задан'), callback_data: 'settings:channel' }],
    [{ text: '🌐 Язык: ' + (settings.language === 'en' ? 'English' : 'Русский'), callback_data: 'settings:language' },
     { text: '🚀 Автопубликация: ' + (settings.autopublish === 'on' ? 'вкл' : 'выкл'), callback_data: 'settings:autopublish' }],
    [{ text: '🔑 Ключи', callback_data: 'settings:keys' }, { text: '📊 Статистика', callback_data: 'settings:stats' }]
  ];
  const last = [];
  if (isOwnerChat(chatId)) last.push({ text: '🔄 Проверить систему', callback_data: 'settings:test' });
  last.push({ text: '🧹 Очистить стиль', callback_data: 'settings:clear' });
  rows.push(last);
  rows.push([{ text: '⬅️ В меню', callback_data: 'menu:main' }]);
  return inlineKeyboard(rows);
}

function confirmKeyboard(action) {
  return inlineKeyboard([
    [{ text: '✅ Да', callback_data: 'confirm:' + action }, { text: '❌ Отмена', callback_data: 'cancel' }]
  ]);
}

function backToMenuKeyboard() {
  return inlineKeyboard([[{ text: '⬅️ В меню', callback_data: 'menu:main' }]]);
}
