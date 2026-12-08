// ============================================================
// Pollinations: images, video, TTS + Google Drive media
// ============================================================

function driveFolderById(id) {
  if (!id) return null;
  try { return DriveApp.getFolderById(id); } catch (e) { return null; }
}

function getMediaFolder() {
  let folder = driveFolderById(prop('DRIVE_FOLDER_ID'));
  if (folder) return folder;
  const name = 'AI Content Studio';
  const it = DriveApp.getFoldersByName(name);
  if (it.hasNext()) folder = it.next();
  else folder = DriveApp.createFolder(name);
  setProp('DRIVE_FOLDER_ID', folder.getId());
  return folder;
}

function getSubfolder(kind) {
  const parent = getMediaFolder();
  const names = { images: 'images', video: 'video', audio: 'audio', docs: 'docs' };
  const name = names[kind] || 'misc';
  const propName = 'DRIVE_' + name.toUpperCase() + '_FOLDER_ID';
  let folder = driveFolderById(prop(propName));
  if (folder) return folder;
  const it = parent.getFoldersByName(name);
  if (it.hasNext()) folder = it.next();
  else folder = parent.createFolder(name);
  setProp(propName, folder.getId());
  return folder;
}

function saveBlobToDrive(blob, name, kind) {
  const folder = getSubfolder(kind || 'images');
  const file = folder.createFile(blob.setName(name));
  return {
    fileId: file.getId(),
    url: file.getUrl(),
    downloadUrl: 'https://drive.google.com/uc?export=download&id=' + file.getId(),
    name: file.getName(),
    size: file.getSize()
  };
}

function randomSeed() {
  return Math.floor(Math.random() * 900000) + 1000;
}

function pollinationsImage(prompt, options) {
  const opts = Object.assign({ width: 1024, height: 1024, seed: randomSeed(), model: APP.IMAGE_MODEL, save: true }, options || {});
  const chatId = opts.chatId || '';
  const keyData = opts.apiKey
    ? { key: String(opts.apiKey || ''), source: 'user' }
    : keyInfo(chatId, 'pollinations');
  const key = keyData.key;
  const source = (keyData.source === 'user' || keyData.source === 'owner') ? 'user' : 'shared';

  if (chatId && !opts.skipQuota) {
    try {
      checkImageQuota(chatId, source);
    } catch (e) {
      if (e.isQuota) return { ok: false, error: e.message, quota: true, quotaScope: e.quotaScope };
      throw e;
    }
  }

  const encoded = encodeURIComponent(String(prompt || '').slice(0, 1800));
  let url;
  const headers = {};

  if (key) {
    url = 'https://gen.pollinations.ai/image/' + encoded +
      '?model=' + encodeURIComponent(opts.model) +
      '&width=' + opts.width + '&height=' + opts.height +
      '&seed=' + opts.seed + '&nologo=true';
    headers.Authorization = 'Bearer ' + key;
  } else {
    const w = Math.min(opts.width, 768);
    const h = Math.min(opts.height, 768);
    url = 'https://image.pollinations.ai/prompt/' + encoded +
      '?width=' + w + '&height=' + h + '&seed=' + opts.seed + '&nologo=true';
  }

  let lastError = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = httpFetch(url, { headers: headers, retries: 0 });
      if (res) {
        const code = res.getResponseCode();
        const contentType = String(res.getHeaders()['Content-Type'] || res.getHeaders()['content-type'] || '');
        if (code === 200 && contentType.indexOf('image') !== -1) {
          const blob = res.getBlob();
          blob.setName('img_' + Date.now() + '_' + opts.seed + '.jpg');
          let saved = null;
          if (opts.save !== false) {
            try { saved = saveBlobToDrive(blob, blob.getName(), 'images'); } catch (e) { logError('drive:image', e, opts.chatId); }
          }
          logUsage(chatId, 'image', key ? opts.model : 'pollinations/classic');
          recordImageUse(chatId, source);
          return {
            ok: true,
            blob: blob,
            fileId: saved ? saved.fileId : '',
            url: saved ? saved.downloadUrl : url,
            prompt: prompt,
            model: key ? opts.model : 'pollinations/classic',
            placeholder: false
          };
        }
        lastError = code + ' ' + truncate(res.getContentText(), 240);
      } else {
        lastError = 'no response';
      }
    } catch (e) {
      lastError = String(e);
    }
    if (attempt === 0) sleepMs(key ? 1500 : 5000);
  }

  // If the shared/user key failed (auth, payment or rate limit), try the
  // official anonymous endpoint. It is slower and smaller, but needs no key.
  if (key) {
    const w = Math.min(opts.width, 768);
    const h = Math.min(opts.height, 768);
    const anonUrl = 'https://image.pollinations.ai/prompt/' + encoded +
      '?width=' + w + '&height=' + h + '&seed=' + opts.seed + '&nologo=true';
    try {
      const anon = httpFetch(anonUrl, { retries: 0 });
      if (anon) {
        const code = anon.getResponseCode();
        const contentType = String(anon.getHeaders()['Content-Type'] || anon.getHeaders()['content-type'] || '');
        if (code === 200 && contentType.indexOf('image') !== -1) {
          const blob = anon.getBlob();
          blob.setName('img_' + Date.now() + '_' + opts.seed + '.jpg');
          let saved = null;
          if (opts.save !== false) {
            try { saved = saveBlobToDrive(blob, blob.getName(), 'images'); } catch (e) { logError('drive:image', e, opts.chatId); }
          }
          logUsage(chatId, 'image', 'pollinations/free');
          recordImageUse(chatId, 'shared');
          return {
            ok: true,
            blob: blob,
            fileId: saved ? saved.fileId : '',
            url: saved ? saved.downloadUrl : anonUrl,
            prompt: prompt,
            model: 'pollinations/free',
            placeholder: false
          };
        }
        lastError += ' | anon ' + code + ': ' + truncate(anon.getContentText(), 200);
      }
    } catch (e) {
      lastError += ' | anon: ' + e;
    }
  }

  logEvent('WARN', 'pollinations:image', lastError, opts.chatId);
  const placeholder = pollinationsPlaceholder(opts.title || prompt, opts);
  if (placeholder.ok) return placeholder;
  return { ok: false, error: lastError || 'image generation failed' };
}

function pollinationsPlaceholder(text, options) {
  const opts = options || {};
  const label = truncate(String(text || 'AI Content Studio').replace(/\s+/g, ' ').trim(), 60, '…');
  const url = 'https://placehold.co/1200x630/0f172a/ffffff/png?text=' + encodeURIComponent(label);
  try {
    const res = httpFetch(url, { retries: 1 });
    if (!res || res.getResponseCode() !== 200) return { ok: false, error: 'placeholder failed' };
    const blob = res.getBlob();
    blob.setName('cover_' + Date.now() + '.png');
    let saved = null;
    if (opts.save !== false) {
      try { saved = saveBlobToDrive(blob, blob.getName(), 'images'); } catch (e) {}
    }
    return {
      ok: true,
      blob: blob,
      fileId: saved ? saved.fileId : '',
      url: saved ? saved.downloadUrl : url,
      prompt: text,
      model: 'placeholder',
      placeholder: true
    };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

function pollinationsVideoSubmit(prompt, options) {
  const opts = Object.assign({ model: APP.VIDEO_MODEL, duration: APP.VIDEO_DURATION }, options || {});
  const chatId = opts.chatId || '';
  const keyData = opts.apiKey
    ? { key: String(opts.apiKey || ''), source: 'user' }
    : keyInfo(chatId, 'pollinations');
  const key = keyData.key;
  if (!key) return { ok: false, code: 401, error: 'Ключ Pollinations не задан' };

  const encoded = encodeURIComponent(String(prompt || '').slice(0, 1800));
  let url = 'https://gen.pollinations.ai/video/' + encoded +
    '?model=' + encodeURIComponent(opts.model);
  if (opts.duration) url += '&duration=' + encodeURIComponent(opts.duration);

  try {
    const res = httpFetch(url, {
      headers: {
        Authorization: 'Bearer ' + key,
        Prefer: 'respond-async'
      },
      retries: 0
    });
    if (!res) return { ok: false, error: 'no response' };
    const code = res.getResponseCode();
    const contentType = String(res.getHeaders()['Content-Type'] || res.getHeaders()['content-type'] || '');
    const body = res.getContentText();

    if (code === 200 && contentType.indexOf('video') !== -1) {
      const blob = res.getBlob();
      blob.setName('video_' + Date.now() + '.mp4');
      let saved = null;
      try { saved = saveBlobToDrive(blob, blob.getName(), 'video'); } catch (e) { logError('drive:video', e, opts.chatId); }
      return { ok: true, done: true, blob: blob, fileId: saved ? saved.fileId : '', url: saved ? saved.downloadUrl : '' };
    }

    if (code === 202) {
      let json = null;
      try { json = JSON.parse(body); } catch (e) {}
      const jobId = (json && (json.id || json.job_id || json.jobId)) || '';
      const location = res.getHeaders()['Location'] || res.getHeaders()['location'] || '';
      if (!jobId && location) {
        const m = String(location).match(/\/v1\/jobs\/([^\/?]+)/);
        if (m) return { ok: true, jobId: m[1], raw: json };
      }
      if (jobId) return { ok: true, jobId: String(jobId), raw: json };
      return { ok: false, error: '202 без job id: ' + truncate(body, 300) };
    }

    if (code === 200 && body && body.trim().charAt(0) === '{') {
      let json = null;
      try { json = JSON.parse(body); } catch (e) {}
      if (json && (json.url || json.result_url)) {
        return { ok: true, done: true, url: json.url || json.result_url, raw: json };
      }
    }

    if (code === 402) return { ok: false, code: 402, error: 'Недостаточно средств на Pollinations. Пополни баланс или уменьши длительность видео.' };
    if (code === 401) return { ok: false, code: 401, error: 'Pollinations отклонил ключ (401).' };
    return { ok: false, code: code, error: code + ': ' + truncate(body, 400) };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

function pollinationsVideoStatus(jobId, options) {
  const opts = options || {};
  const keyData = opts.apiKey
    ? { key: String(opts.apiKey || ''), source: 'user' }
    : keyInfo(opts.chatId || '', 'pollinations');
  const key = keyData.key;
  if (!key) return { ok: false, error: 'Ключ Pollinations не задан' };
  try {
    const res = httpFetch('https://gen.pollinations.ai/v1/jobs/' + encodeURIComponent(jobId), {
      headers: { Authorization: 'Bearer ' + key },
      retries: 0
    });
    if (!res) return { ok: false, error: 'no response' };
    const code = res.getResponseCode();
    const body = res.getContentText();
    if (code !== 200) return { ok: false, code: code, error: truncate(body, 300) };
    const json = JSON.parse(body);
    return {
      ok: true,
      status: String(json.status || json.state || ''),
      resultUrl: json.result_url || json.resultUrl || json.url || '',
      error: json.error || '',
      raw: json
    };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

function pollinationsVideoDownload(jobId, options) {
  const opts = options || {};
  const keyData = opts.apiKey
    ? { key: String(opts.apiKey || ''), source: 'user' }
    : keyInfo(opts.chatId || '', 'pollinations');
  const key = keyData.key;
  if (!key) return { ok: false, error: 'Ключ Pollinations не задан' };
  try {
    const res = httpFetch('https://gen.pollinations.ai/v1/jobs/' + encodeURIComponent(jobId) + '/result', {
      headers: { Authorization: 'Bearer ' + key },
      retries: 0
    });
    if (!res) return { ok: false, error: 'no response' };
    const code = res.getResponseCode();
    if (code === 409) return { ok: false, pending: true, error: 'ещё рендерится' };
    if (code !== 200) return { ok: false, code: code, error: truncate(res.getContentText(), 300) };
    const blob = res.getBlob();
    blob.setName('video_' + Date.now() + '.mp4');
    let saved = null;
    try { saved = saveBlobToDrive(blob, blob.getName(), 'video'); } catch (e) { logError('drive:video', e, ''); }
    return { ok: true, blob: blob, fileId: saved ? saved.fileId : '', url: saved ? saved.downloadUrl : '' };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

// ============================================================
// Free video provider: LTX Video on Hugging Face Spaces
// ============================================================

function ltxSseData(body) {
  const lines = String(body || '').split(/\r?\n/);
  let last = '';
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.indexOf('data:') === 0) {
      const value = line.slice(5).trim();
      if (value && value !== '[DONE]') last = value;
    }
  }
  return last;
}

function ltxVideoSubmit(prompt, options) {
  const opts = Object.assign({
    duration: APP.LTX_VIDEO_DURATION,
    height: APP.LTX_VIDEO_HEIGHT,
    width: APP.LTX_VIDEO_WIDTH,
    seed: Math.floor(Math.random() * 2147483000)
  }, options || {});

  const payload = {
    data: [
      String(prompt || '').slice(0, 1500),
      'worst quality, inconsistent motion, blurry, jittery, distorted',
      null,
      null,
      Number(opts.height) || 704,
      Number(opts.width) || 512,
      'text-to-video',
      Number(opts.duration) || 4,
      9,
      Number(opts.seed) || 42,
      false,
      1,
      true
    ]
  };

  try {
    const res = httpFetch(APP.LTX_VIDEO_SPACE + '/gradio_api/call/text_to_video', {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify(payload),
      headers: { Accept: 'application/json' },
      retries: 1
    });
    if (!res) return { ok: false, error: 'no response' };
    const code = res.getResponseCode();
    const body = res.getContentText();
    if (code !== 200) {
      return {
        ok: false,
        code: code,
        error: 'HF Space ' + code + ': ' + truncate(body, 400)
      };
    }
    let json = null;
    try { json = JSON.parse(body); } catch (e) {}
    const eventId = json && json.event_id ? String(json.event_id) : '';
    if (!eventId) return { ok: false, error: 'HF Space не вернул event_id: ' + truncate(body, 300) };
    return { ok: true, jobId: 'ltx:' + eventId, provider: 'ltx', raw: json };
  } catch (e) {
    return {
      ok: false,
      error: 'HF Space недоступен (возможно, просыпается). Попробуй ещё раз через минуту. ' + truncate(String(e), 300)
    };
  }
}

function ltxVideoStatus(jobId, options) {
  const eventId = String(jobId || '').replace(/^ltx:/, '');
  if (!eventId) return { ok: false, error: 'нет event id' };

  try {
    const res = httpFetch(APP.LTX_VIDEO_SPACE + '/gradio_api/call/text_to_video/' + encodeURIComponent(eventId), {
      headers: { Accept: 'text/event-stream' },
      retries: 0
    });
    if (!res) return { ok: false, error: 'no response' };
    const code = res.getResponseCode();
    const body = res.getContentText();

    if (code !== 200) {
      if (code === 404) return { ok: true, status: 'failed', error: 'Задание не найдено на HF Space' };
      return { ok: false, code: code, error: truncate(body, 300) };
    }

    if (/event:\s*error/i.test(body)) {
      const raw = ltxSseData(body);
      let message = raw;
      try {
        const parsed = JSON.parse(raw);
        message = parsed.error || parsed.message || raw;
      } catch (e) {}
      return { ok: true, status: 'failed', error: truncate(String(message || 'ошибка HF Space'), 400) };
    }

    if (/event:\s*complete/i.test(body)) {
      const raw = ltxSseData(body);
      let parsed = null;
      try { parsed = JSON.parse(raw); } catch (e) {}
      const first = Array.isArray(parsed) ? parsed[0] : parsed;
      const video = first && (first.video || first);
      const url = video && video.url ? String(video.url) : '';
      return { ok: true, status: 'succeeded', resultUrl: url, raw: parsed };
    }

    return { ok: true, status: 'running' };
  } catch (e) {
    // UrlFetch can time out while the Space is still rendering; retry next tick.
    return { ok: true, status: 'running', note: String(e) };
  }
}

function ltxVideoDownload(jobId, options) {
  const st = ltxVideoStatus(jobId, options);
  if (!st.ok) return st;
  if (st.status === 'failed') return { ok: false, error: st.error || 'рендер не удался' };
  if (st.status !== 'succeeded' || !st.resultUrl) {
    return { ok: false, pending: true, error: 'видео ещё рендерится' };
  }

  try {
    const res = httpFetch(st.resultUrl, { retries: 1 });
    if (!res) return { ok: false, error: 'no response' };
    const code = res.getResponseCode();
    if (code !== 200) return { ok: false, code: code, error: truncate(res.getContentText(), 300) };
    const blob = res.getBlob();
    if (!blob || blob.getBytes().length < 5000) return { ok: false, error: 'пустой видеофайл' };
    blob.setName('video_' + Date.now() + '.mp4');
    let saved = null;
    try { saved = saveBlobToDrive(blob, blob.getName(), 'video'); } catch (e) { logError('drive:video', e, options && options.chatId); }
    return { ok: true, blob: blob, fileId: saved ? saved.fileId : '', url: saved ? saved.downloadUrl : '' };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

function videoProviderStatus(jobId, options) {
  const id = String(jobId || '');
  if (id.indexOf('ltx:') === 0) return ltxVideoStatus(id, options);
  return pollinationsVideoStatus(id, options);
}

function videoProviderDownload(jobId, options) {
  const id = String(jobId || '');
  if (id.indexOf('ltx:') === 0) return ltxVideoDownload(id, options);
  return pollinationsVideoDownload(id, options);
}

function pollinationsTTS(text, options) {
  const opts = Object.assign({ voice: APP.TTS_VOICE }, options || {});
  const keyData = opts.apiKey
    ? { key: String(opts.apiKey || ''), source: 'user' }
    : keyInfo(opts.chatId || '', 'pollinations');
  const key = keyData.key;
  if (!key) return { ok: false, error: 'Ключ Pollinations не задан' };
  try {
    const url = 'https://gen.pollinations.ai/audio/' + encodeURIComponent(String(text || '').slice(0, 3000)) +
      '?voice=' + encodeURIComponent(opts.voice);
    const res = httpFetch(url, { headers: { Authorization: 'Bearer ' + key }, retries: 0 });
    if (!res) return { ok: false, error: 'no response' };
    if (res.getResponseCode() !== 200) return { ok: false, error: truncate(res.getContentText(), 300) };
    const blob = res.getBlob();
    blob.setName('voice_' + Date.now() + '.mp3');
    let saved = null;
    try { saved = saveBlobToDrive(blob, blob.getName(), 'audio'); } catch (e) {}
    return { ok: true, blob: blob, fileId: saved ? saved.fileId : '', url: saved ? saved.downloadUrl : '' };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

function pollinationsBalance(apiKey) {
  const key = apiKey || prop('POLLINATIONS_API_KEY');
  if (!key) return { ok: false, error: 'ключ не задан' };
  try {
    const res = fetchJson('https://gen.pollinations.ai/account/balance', {
      headers: { Authorization: 'Bearer ' + key },
      retries: 0
    });
    if (!res.ok) return { ok: false, error: 'HTTP ' + res.code };
    const data = res.data || {};
    const balance = data.balance !== undefined ? data.balance : (data.pollen !== undefined ? data.pollen : data);
    let text = '';
    if (typeof balance === 'number') text = '$' + balance.toFixed(2);
    else if (typeof balance === 'string') text = balance;
    else text = JSON.stringify(balance);
    return { ok: true, balance: balance, balanceText: text, raw: data };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}
