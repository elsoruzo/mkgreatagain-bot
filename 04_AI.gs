// ============================================================
// AI: OpenRouter free models + Pollinations text fallback
// ============================================================

function openRouterChat(messages, options) {
  const opts = Object.assign({}, options || {});
  const chatId = opts.chatId || '';
  const keyData = opts.apiKey
    ? { key: String(opts.apiKey || ''), source: 'user' }
    : keyInfo(chatId, 'openrouter');
  const key = keyData.key;
  const source = keyData.source === 'user' ? 'user'
    : (keyData.source === 'owner' ? 'owner' : 'shared-openrouter');
  let useKey = !!key;

  if (useKey && source === 'shared-openrouter' && readDailyCounter('SHARED_OR') >= APP.SHARED_OPENROUTER_PER_DAY) {
    useKey = false;
  }

  if (useKey && chatId && !opts.skipQuota) {
    try {
      checkAiQuota(chatId, source);
    } catch (e) {
      if (e.isQuota && source === 'shared-openrouter' && !opts.vision &&
          APP.FREE_MODE_ENABLED && opts.allowFreeMode !== false) {
        // No personal key: shared OpenRouter is only a bonus. When its
        // per-user or shared allowance runs out, continue in free mode
        // instead of stopping the user.
        useKey = false;
      } else if (e.isQuota && e.quotaScope === 'shared' && !opts.vision) {
        useKey = false;
      } else if (e.isQuota) {
        return { ok: false, error: e.message, quota: true, quotaScope: e.quotaScope };
      } else {
        throw e;
      }
    }
  }

  if (opts.freeMode && !opts.vision) {
    return freeChat(messages, opts);
  }

  if (!useKey) {
    if (!opts.vision && opts.allowFreeMode !== false && APP.FREE_MODE_ENABLED) {
      const fallback = freeChat(messages, opts);
      if (fallback.ok) return fallback;
      if (fallback.quota) return { ok: false, error: fallback.error, quota: true, quotaScope: fallback.quotaScope };
      return { ok: false, error: (key ? 'Лимит OpenRouter на сегодня исчерпан. ' : 'Ключ OpenRouter не задан. ') + (fallback.error || ''), noKey: !key };
    }
    if (!opts.vision && opts.allowPollinations !== false) {
      const fallback = pollinationsText(messages, opts);
      if (fallback.ok) return fallback;
      if (fallback.quota) return { ok: false, error: fallback.error, quota: true, quotaScope: fallback.quotaScope };
      return { ok: false, error: (key ? 'Лимит OpenRouter на сегодня исчерпан. ' : 'Ключ OpenRouter не задан. ') + (fallback.error || ''), noKey: !key };
    }
    return { ok: false, error: 'Ключ OpenRouter не задан', noKey: true };
  }

  const settings = chatId ? getSettings(chatId) : null;
  const preferred = opts.model || (settings ? (opts.vision ? settings.vision_model : settings.text_model) : '');
  const baseList = opts.vision ? APP.VISION_MODELS : APP.TEXT_MODELS;
  const models = uniqueBy([preferred].concat(opts.models || []).concat(baseList).filter(Boolean), function (m) { return m; });

  let lastError = '';
  let sawAuthError = false;
  let sawRateLimit = false;

  for (let mi = 0; mi < models.length; mi++) {
    const model = models[mi];
    let triedWithoutFormat = false;
    let lengthRetry = false;

    for (let attempt = 0; attempt < 2; attempt++) {
      const payload = {
        model: model,
        messages: messages,
        max_tokens: opts.maxTokens || 3000,
        temperature: opts.temperature === undefined ? 0.7 : opts.temperature
      };
      if (opts.topP !== undefined) payload.top_p = opts.topP;
      if (opts.responseFormat && !triedWithoutFormat) payload.response_format = opts.responseFormat;
      if (opts.stop) payload.stop = opts.stop;

      let res = null;
      try {
        res = httpFetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'post',
          contentType: 'application/json',
          headers: {
            Authorization: 'Bearer ' + key,
            'HTTP-Referer': 'https://script.google.com',
            'X-Title': APP.NAME
          },
          payload: JSON.stringify(payload),
          retries: 0
        });
      } catch (e) {
        lastError = 'network: ' + e;
        break;
      }
      if (!res) { lastError = 'network: no response'; break; }

      const code = res.getResponseCode();
      const body = res.getContentText();

      if (code === 401 || code === 403) {
        sawAuthError = true;
        lastError = code + ': ' + truncate(body, 240);
        break;
      }

      if (code === 429) {
        sawRateLimit = true;
        lastError = '429: ' + truncate(body, 240);
        break;
      }

      if (code === 400 && payload.response_format && !triedWithoutFormat) {
        triedWithoutFormat = true;
        attempt--;
        continue;
      }

      if (code !== 200) {
        lastError = code + ': ' + truncate(body, 260);
        break;
      }

      let json = null;
      try { json = JSON.parse(body); } catch (e) {
        lastError = 'JSON parse error: ' + truncate(body, 200);
        break;
      }

      const choice = json.choices && json.choices[0];
      const message = choice && choice.message;
      const content = message && message.content;
      const finish = choice && choice.finish_reason;

      if (content && String(content).trim()) {
        logUsage(chatId, opts.action || 'chat', model, json.usage);
        recordAiUse(chatId, source);
        return {
          ok: true,
          content: String(content).trim(),
          model: model,
          usage: json.usage || {},
          finish: finish
        };
      }

      lastError = 'empty content (finish=' + finish + ', model=' + model + ')';
      if (finish === 'length' && !lengthRetry) {
        lengthRetry = true;
        opts.maxTokens = Math.min(8000, Math.max(5000, (opts.maxTokens || 3000) * 2));
        attempt--;
        continue;
      }
      break;
    }

    if (sawAuthError || sawRateLimit) break;
    if (mi < models.length - 1) sleepMs(400);
  }

  if (!opts.vision && opts.allowFreeMode !== false && APP.FREE_MODE_ENABLED) {
    const fallback = freeChat(messages, opts);
    if (fallback.ok) return fallback;
    if (fallback.quota) return { ok: false, error: fallback.error, quota: true, quotaScope: fallback.quotaScope };
    if (fallback.error) lastError += ' | free: ' + fallback.error;
  } else if (!opts.vision && opts.allowPollinations !== false) {
    const fallback = pollinationsText(messages, opts);
    if (fallback.ok) return fallback;
    if (fallback.quota) return { ok: false, error: fallback.error, quota: true, quotaScope: fallback.quotaScope };
    if (fallback.error) lastError += ' | fallback: ' + fallback.error;
  }

  return { ok: false, error: lastError || 'Все бесплатные модели недоступны', rateLimited: sawRateLimit };
}

function estimateMessagesChars(messages) {
  return (messages || []).reduce(function (n, m) {
    if (!m || m.content === undefined || m.content === null) return n;
    return n + (typeof m.content === 'string' ? m.content.length : JSON.stringify(m.content).length);
  }, 0);
}

function pollinationsText(messages, options) {
  const opts = options || {};
  const chatId = opts.chatId || '';
  const forcedKey = opts.apiKey !== undefined ? String(opts.apiKey || '') : '';
  const keyData = opts.anonymous
    ? { key: '', source: 'none' }
    : (forcedKey ? { key: forcedKey, source: 'user' } : keyInfo(chatId, 'pollinations'));
  const key = keyData.key;
  const source = keyData.source === 'user' ? 'user'
    : (keyData.source === 'owner' ? 'owner' : (key ? 'shared-pollinations' : 'classic'));

  if (chatId && !opts.skipQuota && !opts.freeMode) {
    try {
      checkAiQuota(chatId, source);
    } catch (e) {
      if (e.isQuota) return { ok: false, error: e.message, quota: true, quotaScope: e.quotaScope, provider: 'pollinations' };
      throw e;
    }
  }

  const promptChars = estimateMessagesChars(messages);
  const keyLimit = Math.min(opts.maxTokens || 2500, 6000);
  const anonLimit = Math.min(opts.maxTokens || 1200, APP.POLLINATIONS_FREE_MAX_TOKENS);
  const attempts = [];

  if (key) {
    attempts.push({
      key: key,
      maxTokens: keyLimit,
      model: opts.pollinationsModel || APP.POLLINATIONS_TEXT_MODEL,
      label: 'pollinations-key'
    });
  }
  if ((!key || opts.freeMode || opts.allowAnonymous) && promptChars <= APP.POLLINATIONS_FREE_MAX_PROMPT_CHARS) {
    attempts.push({ key: '', maxTokens: anonLimit, model: '', label: 'pollinations-anon' });
  }

  if (!attempts.length) {
    return {
      ok: false,
      error: 'запрос слишком длинный для бесплатного Pollinations (' + promptChars + ' символов)',
      provider: 'pollinations',
      tooLong: true
    };
  }

  let lastError = '';
  for (let i = 0; i < attempts.length; i++) {
    const a = attempts[i];
    try {
      const payload = {
        messages: messages,
        max_tokens: a.maxTokens
      };
      if (opts.temperature !== undefined) payload.temperature = opts.temperature;
      if (a.model) payload.model = a.model;

      const headers = {};
      if (a.key) headers.Authorization = 'Bearer ' + a.key;

      const res = httpFetch(a.key ? 'https://gen.pollinations.ai/v1/chat/completions' : 'https://text.pollinations.ai/openai', {
        method: 'post',
        contentType: 'application/json',
        headers: headers,
        payload: JSON.stringify(payload),
        retries: 0
      });
      if (!res) { lastError = a.label + ': no response'; continue; }

      const code = res.getResponseCode();
      const body = res.getContentText();
      if (code === 401 || code === 402 || code === 403 || code === 429) {
        lastError = a.label + ' ' + code + ': ' + truncate(body, 240);
        if (a.key && !opts.anonymous) continue;
        return { ok: false, error: lastError, rateLimited: code === 429, provider: 'pollinations' };
      }
      if (code !== 200) { lastError = a.label + ' ' + code + ': ' + truncate(body, 200); continue; }

      const json = JSON.parse(body);
      const content = json.choices && json.choices[0] && json.choices[0].message && json.choices[0].message.content;
      if (!content || !String(content).trim()) { lastError = a.label + ': empty content'; continue; }

      const usage = json.usage || {};
      const model = a.key ? (opts.pollinationsModel || APP.POLLINATIONS_TEXT_MODEL) : 'pollinations/free';
      if (!opts.freeMode) {
        logUsage(chatId, opts.action || 'chat', model, usage);
        recordAiUse(chatId, source);
      }
      return {
        ok: true,
        content: String(content).trim(),
        model: model,
        usage: usage,
        provider: 'pollinations',
        free: !a.key
      };
    } catch (e) {
      lastError = a.label + ': ' + e;
    }
  }

  return { ok: false, error: 'pollinations: ' + (lastError || 'failed'), provider: 'pollinations' };
}

// ---------- free mode: shared providers that need no personal keys ----------

function groqText(messages, options) {
  const opts = options || {};
  const keyData = opts.apiKey !== undefined
    ? { key: String(opts.apiKey || ''), source: 'user' }
    : keyInfo(opts.chatId || '', 'groq');
  const key = keyData.key;
  if (!key) return { ok: false, error: 'GROQ_API_KEY не задан', noKey: true, provider: 'groq' };

  const model = opts.groqModel || APP.GROQ_MODEL;
  const payload = {
    model: model,
    messages: messages,
    max_tokens: Math.min(opts.maxTokens || 4000, 8000),
    temperature: opts.temperature === undefined ? 0.7 : opts.temperature
  };
  if (opts.topP !== undefined) payload.top_p = opts.topP;
  if (opts.responseFormat) payload.response_format = opts.responseFormat;

  try {
    const res = httpFetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + key },
      payload: JSON.stringify(payload),
      retries: 0
    });
    if (!res) return { ok: false, error: 'groq: no response', provider: 'groq' };
    const code = res.getResponseCode();
    const body = res.getContentText();
    if (code === 429) return { ok: false, error: 'groq 429: ' + truncate(body, 240), rateLimited: true, provider: 'groq' };
    if (code !== 200) return { ok: false, error: 'groq ' + code + ': ' + truncate(body, 240), provider: 'groq' };
    const json = JSON.parse(body);
    const content = json.choices && json.choices[0] && json.choices[0].message && json.choices[0].message.content;
    if (!content || !String(content).trim()) return { ok: false, error: 'groq: empty content', provider: 'groq' };
    return { ok: true, content: String(content).trim(), model: model, usage: json.usage || {}, provider: 'groq', keySource: keyData.source };
  } catch (e) {
    return { ok: false, error: 'groq: ' + e, provider: 'groq' };
  }
}

function geminiText(messages, options) {
  const opts = options || {};
  const keyData = opts.apiKey !== undefined
    ? { key: String(opts.apiKey || ''), source: 'user' }
    : keyInfo(opts.chatId || '', 'gemini');
  const key = keyData.key;
  if (!key) return { ok: false, error: 'GEMINI_API_KEY не задан', noKey: true, provider: 'gemini' };

  const model = opts.geminiModel || APP.GEMINI_MODEL;
  const system = [];
  const contents = [];
  (messages || []).forEach(function (m) {
    if (!m || m.content === undefined || m.content === null) return;
    if (m.role === 'system') { system.push(String(m.content)); return; }
    const role = m.role === 'assistant' ? 'model' : 'user';
    let text = '';
    if (typeof m.content === 'string') text = m.content;
    else if (Array.isArray(m.content)) {
      text = m.content.filter(function (p) { return p && p.type === 'text'; })
        .map(function (p) { return p.text || ''; }).join('\n');
    } else text = String(m.content);
    if (!text.trim()) return;
    const last = contents[contents.length - 1];
    if (last && last.role === role) last.parts[0].text += '\n\n' + text;
    else contents.push({ role: role, parts: [{ text: text }] });
  });
  if (!contents.length) return { ok: false, error: 'gemini: empty prompt', provider: 'gemini' };

  const body = {
    contents: contents,
    generationConfig: { maxOutputTokens: Math.min(opts.maxTokens || 4000, 8192) }
  };
  if (system.length) body.systemInstruction = { parts: [{ text: system.join('\n\n') }] };
  if (opts.temperature !== undefined) body.generationConfig.temperature = opts.temperature;
  if (opts.responseMimeType) body.generationConfig.responseMimeType = opts.responseMimeType;

  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' +
    encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(key);

  try {
    const res = httpFetch(url, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify(body),
      retries: 0
    });
    if (!res) return { ok: false, error: 'gemini: no response', provider: 'gemini' };
    const code = res.getResponseCode();
    const text = res.getContentText();
    if (code === 429) return { ok: false, error: 'gemini 429: ' + truncate(text, 240), rateLimited: true, provider: 'gemini' };
    if (code !== 200) return { ok: false, error: 'gemini ' + code + ': ' + truncate(text, 240), provider: 'gemini' };
    const json = JSON.parse(text);
    if (json.promptFeedback && json.promptFeedback.blockReason) {
      return { ok: false, error: 'gemini blocked: ' + json.promptFeedback.blockReason, provider: 'gemini' };
    }
    const cand = json.candidates && json.candidates[0];
    const parts = (cand && cand.content && cand.content.parts) || [];
    const content = parts.map(function (p) { return p.text || ''; }).join('').trim();
    if (!content) return { ok: false, error: 'gemini: empty content', provider: 'gemini' };
    return { ok: true, content: content, model: model, usage: json.usageMetadata || {}, provider: 'gemini', keySource: keyData.source };
  } catch (e) {
    return { ok: false, error: 'gemini: ' + e, provider: 'gemini' };
  }
}

function freeProviderStatus(chatId) {
  const personal = {
    groq: chatId ? !!getUserKey(chatId, 'groq') : false,
    gemini: chatId ? !!getUserKey(chatId, 'gemini') : false,
    pollinations: chatId ? !!getUserKey(chatId, 'pollinations') : false
  };
  return {
    enabled: !!APP.FREE_MODE_ENABLED,
    order: APP.FREE_MODE_PROVIDERS.slice(),
    per_day: APP.FREE_MODE_PER_DAY,
    shared_used: readDailyCounter('SHARED_FREE'),
    shared_limit: APP.SHARED_FREE_PER_DAY,
    providers: {
      groq: { configured: hasProp('GROQ_API_KEY') || personal.groq, personal: personal.groq, model: APP.GROQ_MODEL },
      gemini: { configured: hasProp('GEMINI_API_KEY') || personal.gemini, personal: personal.gemini, model: APP.GEMINI_MODEL },
      pollinations: {
        configured: hasProp('POLLINATIONS_API_KEY') || personal.pollinations,
        personal: personal.pollinations,
        model: APP.POLLINATIONS_TEXT_MODEL,
        anonymous: true
      }
    }
  };
}

function freeChat(messages, options) {
  const opts = Object.assign({}, options || {});
  const chatId = opts.chatId || '';

  if (!APP.FREE_MODE_ENABLED) {
    return { ok: false, error: 'Бесплатный режим выключен', freeMode: true };
  }

  const requested = (opts.providers || APP.FREE_MODE_PROVIDERS).slice();
  const ownProviders = requested.filter(function (provider) {
    if (!chatId) return false;
    const source = keyInfo(chatId, provider).source;
    return source === 'user' || source === 'owner';
  });
  const order = ownProviders.concat(requested.filter(function (provider) {
    return ownProviders.indexOf(provider) === -1;
  }));

  const errors = [];
  for (let i = 0; i < order.length; i++) {
    const provider = order[i];
    const info = chatId ? keyInfo(chatId, provider) : { source: 'none' };
    const own = info.source === 'user' || info.source === 'owner';
    const source = own ? info.source : 'free';

    if (chatId && !opts.skipQuota) {
      try {
        checkAiQuota(chatId, source);
      } catch (e) {
        if (!e.isQuota) throw e;
        errors.push(provider + ': ' + e.message);
        if (e.quotaScope === 'shared') break;
        continue;
      }
    }

    let result = null;
    try {
      if (provider === 'groq') result = groqText(messages, Object.assign({}, opts, { chatId: chatId }));
      else if (provider === 'gemini') result = geminiText(messages, Object.assign({}, opts, { chatId: chatId }));
      else if (provider === 'pollinations') result = pollinationsText(messages, Object.assign({}, opts, { chatId: chatId, freeMode: true }));
      else result = { ok: false, error: 'unknown provider' };
    } catch (e) {
      result = { ok: false, error: String(e) };
    }

    if (result && result.ok) {
      result.provider = provider;
      result.freeMode = !own;
      if (chatId) {
        try { recordAiUse(chatId, source); } catch (e) {}
        try { logUsage(chatId, opts.action || 'chat', result.model || provider, result.usage || {}); } catch (e) {}
      }
      return result;
    }

    if (result && result.quota) return result;
    errors.push(provider + ': ' + truncate((result && result.error) || 'нет ответа', 180));
  }

  return {
    ok: false,
    error: 'Бесплатный режим недоступен: ' + errors.join(' | '),
    freeMode: true
  };
}

function providerCheckReport() {
  const messages = [{ role: 'user', content: 'Ответь одним словом: работает' }];
  const out = { at: nowIso(), free: freeProviderStatus(), providers: {} };
  const tests = [
    ['groq', function () { return groqText(messages, { maxTokens: 20, temperature: 0 }); }],
    ['gemini', function () { return geminiText(messages, { maxTokens: 20, temperature: 0 }); }],
    ['pollinations_key', function () {
      return pollinationsText(messages, { maxTokens: 20, temperature: 0, skipQuota: true, freeMode: true, action: 'provider-check' });
    }],
    ['pollinations_anon', function () {
      return pollinationsText(messages, { maxTokens: 20, temperature: 0, skipQuota: true, freeMode: true, anonymous: true, action: 'provider-check' });
    }],
    ['openrouter', function () {
      return openRouterChat(messages, {
        maxTokens: 20,
        temperature: 0,
        skipQuota: true,
        apiKey: prop('OPENROUTER_API_KEY'),
        action: 'provider-check',
        allowFreeMode: false,
        allowPollinations: false
      });
    }]
  ];

  tests.forEach(function (t) {
    const started = Date.now();
    try {
      const r = t[1]();
      out.providers[t[0]] = {
        ok: !!r.ok,
        ms: Date.now() - started,
        model: r.model || '',
        provider: r.provider || '',
        free: !!r.free,
        error: r.ok ? '' : truncate(r.error || '', 300)
      };
    } catch (e) {
      out.providers[t[0]] = { ok: false, ms: Date.now() - started, error: String(e) };
    }
  });
  return out;
}

function aiError(result, prefix) {
  if (result && result.quota) {
    const err = new Error(result.error || 'QUOTA: лимит исчерпан');
    err.isQuota = true;
    err.quotaScope = result.quotaScope;
    return err;
  }
  return new Error((prefix ? prefix + ': ' : '') + ((result && result.error) || 'AI request failed'));
}

function aiText(chatId, prompt, options) {
  const opts = Object.assign({ chatId: chatId }, options || {});
  const messages = [];
  if (opts.system) messages.push({ role: 'system', content: opts.system });
  messages.push({ role: 'user', content: prompt });
  const result = openRouterChat(messages, opts);
  if (!result.ok) throw aiError(result);
  return result.content;
}

function aiJson(chatId, prompt, options) {
  const opts = Object.assign({ chatId: chatId, temperature: 0.35, maxTokens: 4500 }, options || {});
  const system = (opts.system || '') +
    '\n\nКРИТИЧЕСКИ ВАЖНО: верни ТОЛЬКО валидный JSON. Без markdown, без ```json, без комментариев и без текста до или после JSON.';
  const messages = [
    { role: 'system', content: system },
    { role: 'user', content: prompt }
  ];
  const result = openRouterChat(messages, opts);
  if (!result.ok) return { ok: false, error: result.error, raw: '', model: '', quota: result.quota, quotaScope: result.quotaScope };

  const data = extractJson(result.content);
  if (data) return { ok: true, data: data, raw: result.content, model: result.model, usage: result.usage };

  if (opts.repair !== false) {
    try {
      const repair = openRouterChat([
        { role: 'system', content: 'Ты исправляешь JSON. Верни только валидный JSON, без markdown и пояснений.' },
        { role: 'user', content: 'Исправь и верни только этот JSON:\n\n' + truncate(result.content, 12000) }
      ], { chatId: chatId, models: opts.models, maxTokens: opts.maxTokens, temperature: 0, action: 'json-repair', apiKey: opts.apiKey });
      if (repair.ok) {
        const fixed = extractJson(repair.content);
        if (fixed) return { ok: true, data: fixed, raw: repair.content, model: repair.model, usage: repair.usage, repaired: true };
      }
    } catch (e) {}
  }

  return { ok: false, error: 'JSON parse failed', raw: result.content, model: result.model };
}

// Fast JSON pass through Pollinations (gpt-5.4-nano). Used for long auxiliary
// passes where speed matters more than raw model size. Falls back to OpenRouter.
function aiJsonFast(chatId, prompt, options) {
  const opts = Object.assign({ chatId: chatId, temperature: 0.35, maxTokens: 5000 }, options || {});
  const system = (opts.system || '') +
    '\n\nКРИТИЧЕСКИ ВАЖНО: верни ТОЛЬКО валидный JSON. Без markdown, без ```json, без комментариев и без текста до или после JSON.';
  const messages = [
    { role: 'system', content: system },
    { role: 'user', content: prompt }
  ];

  const fast = freeChat(messages, Object.assign({}, opts, {
    responseFormat: opts.responseFormat || { type: 'json_object' },
    responseMimeType: opts.responseMimeType || 'application/json'
  }));
  if (fast.ok) {
    const data = extractJson(fast.content);
    if (data) {
      return { ok: true, data: data, raw: fast.content, model: fast.model, usage: fast.usage, fast: true };
    }
    logEvent('WARN', 'ai:fast-json', 'Бесплатный режим вернул не-JSON', chatId);
  } else if (fast.quota) {
    return { ok: false, error: fast.error, quota: true, quotaScope: fast.quotaScope };
  } else {
    logEvent('WARN', 'ai:fast', fast.error || 'Бесплатный режим недоступен', chatId);
  }

  return aiJson(chatId, prompt, Object.assign({}, opts, {
    action: (opts.action || 'chat') + '-fallback'
  }));
}

function aiVisionJson(chatId, prompt, imageUrl, options) {
  const opts = Object.assign({ chatId: chatId, vision: true, temperature: 0.3, maxTokens: 2600 }, options || {});
  const messages = [
    {
      role: 'system',
      content: 'Ты — арт-директор и редактор. Анализируешь изображения и возвращаешь только валидный JSON, без markdown и пояснений.'
    },
    {
      role: 'user',
      content: [
        { type: 'text', text: prompt + '\n\nВерни ТОЛЬКО валидный JSON.' },
        { type: 'image_url', image_url: { url: imageUrl } }
      ]
    }
  ];

  const result = openRouterChat(messages, opts);
  if (!result.ok) return { ok: false, error: result.error, raw: '', model: '', quota: result.quota, quotaScope: result.quotaScope };
  const data = extractJson(result.content);
  if (data) return { ok: true, data: data, raw: result.content, model: result.model, usage: result.usage };

  try {
    const repair = openRouterChat([
      { role: 'system', content: 'Ты исправляешь JSON. Верни только валидный JSON.' },
      { role: 'user', content: 'Исправь и верни только этот JSON:\n\n' + truncate(result.content, 12000) }
    ], { chatId: chatId, models: opts.models, maxTokens: opts.maxTokens, temperature: 0, action: 'vision-json-repair', apiKey: opts.apiKey });
    if (repair.ok) {
      const fixed = extractJson(repair.content);
      if (fixed) return { ok: true, data: fixed, raw: repair.content, model: repair.model, usage: repair.usage, repaired: true };
    }
  } catch (e) {}

  return { ok: false, error: 'JSON parse failed', raw: result.content, model: result.model };
}

function getOpenRouterKeyInfo(apiKey) {
  const key = apiKey || prop('OPENROUTER_API_KEY');
  if (!key) return { ok: false, error: 'нет ключа' };
  const res = fetchJson('https://openrouter.ai/api/v1/auth/key', {
    headers: { Authorization: 'Bearer ' + key },
    retries: 0
  });
  if (!res.ok || !res.data || !res.data.data) return { ok: false, error: 'HTTP ' + res.code };
  return { ok: true, data: res.data.data };
}

function getFreeModels() {
  const cached = cacheGet('or_free_models_v2');
  if (cached) return cached;
  const fallback = {
    text: APP.TEXT_MODELS.map(function (id) { return { id: id, name: id }; }),
    vision: APP.VISION_MODELS.map(function (id) { return { id: id, name: id }; })
  };
  try {
    const res = fetchJson('https://openrouter.ai/api/v1/models', { retries: 0 });
    if (!res.ok || !res.data || !res.data.data) return fallback;
    const text = [];
    const vision = [];
    res.data.data.forEach(function (m) {
      if (!m.id || m.id.indexOf(':free') === -1) return;
      const input = (m.architecture && m.architecture.input_modalities) || [];
      const item = {
        id: m.id,
        name: m.name || m.id,
        context: m.context_length || 0,
        image: input.indexOf('image') !== -1,
        video: input.indexOf('video') !== -1
      };
      if (item.image || item.video) vision.push(item);
      if (input.indexOf('text') !== -1) text.push(item);
    });
    text.sort(function (a, b) { return b.context - a.context; });
    vision.sort(function (a, b) { return b.context - a.context; });
    const result = { text: text.slice(0, 40), vision: vision.slice(0, 20), fetched_at: nowIso() };
    cachePut('or_free_models_v2', result, 86400);
    return result;
  } catch (e) {
    return fallback;
  }
}

function modelLabel(modelId) {
  return String(modelId || '')
    .replace(':free', '')
    .replace(/^[^/]+\//, '')
    .replace(/-/g, ' ')
    .replace(/\b\w/g, function (c) { return c.toUpperCase(); });
}

function getModelMenu(kind) {
  const models = getFreeModels();
  const list = (kind === 'vision' ? models.vision : models.text) || [];
  const items = list.filter(function (m) { return String(m.id).length <= 80; }).slice(0, 10);
  cachePut('model_menu_' + kind, items.map(function (m) { return m.id; }), 3600);
  const rows = items.map(function (m, index) {
    return [{
      text: truncate(modelLabel(m.id) + (m.context ? ' · ' + Math.round(m.context / 1000) + 'k' : ''), 60, '…'),
      callback_data: (kind === 'vision' ? 'm:v:' : 'm:t:') + index
    }];
  });
  rows.push([{ text: '⬅️ Настройки', callback_data: 'menu:settings' }]);
  return inlineKeyboard(rows);
}

function setChatModel(chatId, kind, modelId) {
  const patch = kind === 'vision' ? { vision_model: modelId } : { text_model: modelId };
  saveSettings(chatId, patch);
}

function getStyleContext(chatId) {
  const profile = getStyleProfile(chatId);
  const samples = getStyleSamples(chatId, 40);
  const textSamples = samples.filter(function (s) { return s.kind !== 'image' && s.text; });
  const imageSamples = samples.filter(function (s) { return s.kind === 'image' && s.analysis; });

  let out = '';
  if (profile && profile.summary) {
    out += 'ПРОФИЛЬ СТИЛЯ АВТОРА:\n' + profile.summary + '\n\n';
  } else if (profile && profile.profile && Object.keys(profile.profile).length) {
    out += 'ПРОФИЛЬ СТИЛЯ АВТОРА:\n' + JSON.stringify(profile.profile, null, 2) + '\n\n';
  }

  if (textSamples.length) {
    out += 'ПРИМЕРЫ ТЕКСТОВ АВТОРА (последние, только для манеры — не для тем и фактов):\n';
    const selected = textSamples.slice(-4);
    selected.forEach(function (s, i) {
      out += '\n[ПРИМЕР ' + (i + 1) + ']\n' + truncate(s.text, 1100, '…') + '\n';
    });
  }

  if (imageSamples.length) {
    out += '\nВИЗУАЛЬНЫЙ СТИЛЬ АВТОРА:\n';
    imageSamples.slice(-4).forEach(function (s, i) {
      out += '\n[КАРТИНКА ' + (i + 1) + ']\n' + truncate(s.analysis, 700, '…') + '\n';
    });
  }

  if (!out) {
    out = 'Профиль стиля пока не собран. Пиши живо, конкретно, без канцелярита, ' +
      'короткими абзацами, с сильным первым предложением и практическим выводом. ' +
      'Не используй шаблонные фразы вроде «в современном мире» и «не секрет, что».';
  }

  return truncate(out, APP.MAX_STYLE_CHARS, '\n\n…');
}

function getResearchContext(research) {
  if (!research) return '';
  let out = 'ФАКТИЧЕСКАЯ БАЗА ПО ТЕМЕ «' + research.topic + '»:\n\n' + research.brief;
  out += '\n\nНе упоминай источники, выдержки и процесс исследования. Пиши только по теме.';
  return truncate(out, APP.MAX_RESEARCH_CHARS, '\n\n…');
}

function aiStatusReport() {
  const orInfo = getOpenRouterKeyInfo();
  const lines = [];
  if (orInfo.ok) {
    const d = orInfo.data;
    const free = d.free_model_daily_requests || {};
    lines.push('OpenRouter: ' + (d.is_free_tier ? 'free tier' : 'paid tier'));
    lines.push('Бесплатные запросы: ' + (free.used || 0) + ' / ' + (free.limit || '?') +
      (free.remaining !== undefined ? ' (осталось ' + free.remaining + ')' : ''));
    lines.push('Баланс: $' + (d.limit_remaining || 0));
  } else {
    lines.push('OpenRouter: ❌ ' + (orInfo.error || 'нет данных'));
  }
  const poll = pollinationsBalance();
  if (poll.ok) {
    lines.push('Pollinations: ✅ ключ есть, баланс ' + (poll.balanceText || poll.balance));
  } else if (hasProp('POLLINATIONS_API_KEY')) {
    lines.push('Pollinations: ⚠️ ключ есть, но баланс не получен (' + (poll.error || '') + ')');
  } else {
    lines.push('Pollinations: ❌ ключ не задан — картинки/видео будут нестабильны');
  }

  const free = freeProviderStatus();
  lines.push('');
  lines.push('🎁 Бесплатный режим: ' + (free.enabled ? '✅ включён (без ключей пользователя)' : 'выключен'));
  lines.push('• Groq: ' + (free.providers.groq.configured ? '✅ ' + free.providers.groq.model : '— нет общего ключа'));
  lines.push('• Gemini: ' + (free.providers.gemini.configured ? '✅ ' + free.providers.gemini.model : '— нет общего ключа'));
  lines.push('• Pollinations: ' + (free.providers.pollinations.configured ? '✅ ключ бота' : '✅ без ключа, лимит 45 сек'));
  lines.push('Сегодня бесплатных запросов: ' + free.shared_used + ' / ' + free.shared_limit);
  return lines.join('\n');
}
