// ============================================================
// Web app entry points, setup, triggers, diagnostics
// ============================================================

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) return okOutput();
    const update = JSON.parse(e.postData.contents);

    if (updateAlreadySeen(update.update_id)) return okOutput();
    enqueueUpdate(update);

    // Process immediately when possible; the queue trigger is the safety net.
    const lock = LockService.getScriptLock();
    if (lock.tryLock(1500)) {
      try {
        handleUpdate(update);
        removeQueuedUpdate(update.update_id);
      } catch (err) {
        logError('webhook:inline', err, extractChatId(update));
      } finally {
        lock.releaseLock();
      }
    }

    return okOutput();
  } catch (err) {
    logError('webhook', err, '');
    return okOutput();
  }
}

function doGet(e) {
  const params = (e && e.parameter) || {};
  const action = String(params.action || '').toLowerCase();

  if (action === 'health') {
    return textOutput(JSON.stringify(healthReport(), null, 2));
  }

  if (action === 'setup') {
    const required = prop('SETUP_KEY');
    if (!required || String(params.key || '') !== required) {
      return textOutput('forbidden');
    }
    try {
      const result = setupAll();
      return textOutput('OK\n\n' + JSON.stringify(result, null, 2));
    } catch (err) {
      logError('doGet:setup', err, '');
      return textOutput('ERROR\n\n' + String(err && err.stack ? err.stack : err));
    }
  }

  // One-time rotation: works with the legacy key only until ADMIN_KEY exists.
  if (action === 'rotateadmin') {
    const current = prop('ADMIN_KEY');
    if (String(params.key || '') !== current) return textOutput('forbidden');
    const next = String(params.value || '').trim() || Utilities.getUuid().replace(/-/g, '');
    if (next.length < 24) return textOutput('ERROR: key too short');
    setProp('ADMIN_KEY', next);
    if (!hasProp('SETUP_KEY')) setProp('SETUP_KEY', Utilities.getUuid().replace(/-/g, ''));
    return textOutput(JSON.stringify({ ok: true, admin_key: next, setup_key: prop('SETUP_KEY') }, null, 2));
  }

  if (action === 'webhook') {
    try {
      return textOutput(JSON.stringify(setWebhookNow(), null, 2));
    } catch (err) {
      return textOutput('ERROR\n\n' + String(err));
    }
  }

  if (action === 'selftest') {
    if (!adminKeyOk(params)) return textOutput('forbidden');
    try {
      return textOutput(JSON.stringify(runSelfTest(), null, 2));
    } catch (err) {
      return textOutput('ERROR\n\n' + String(err && err.stack ? err.stack : err));
    }
  }

  if (action === 'importstyle') {
    if (!adminKeyOk(params)) return textOutput('forbidden');
    try {
      const chatId = String(params.chat || prop('OWNER_CHAT_ID') || '');
      if (!chatId) return textOutput('ERROR: no chat id');
      const result = importStyleFromChannel(chatId, params.channel || '', { maxPosts: Number(params.max || 8) });
      return textOutput(JSON.stringify(result, null, 2));
    } catch (err) {
      return textOutput('ERROR\n\n' + String(err && err.stack ? err.stack : err));
    }
  }

  if (action === 'styleprofile') {
    if (!adminKeyOk(params)) return textOutput('forbidden');
    const chatId = String(params.chat || prop('OWNER_CHAT_ID') || '');
    const profile = getStyleProfile(chatId);
    const samples = getStyleSamples(chatId).map(function (s) {
      return { kind: s.kind, source: s.source, chars: String(s.text || '').length, head: truncate(s.text, 120, '…') };
    });
    return textOutput(JSON.stringify({ chat: chatId, profile: profile, samples: samples }, null, 2));
  }

  if (action === 'setkey') {
    if (!adminKeyOk(params)) return textOutput('forbidden');
    const provider = String(params.provider || '').toLowerCase();
    const value = String(params.value || '').trim();
    const allowed = {
      pollinations: 'POLLINATIONS_API_KEY',
      openrouter: 'OPENROUTER_API_KEY',
      groq: 'GROQ_API_KEY',
      gemini: 'GEMINI_API_KEY'
    };
    if (!allowed[provider]) return textOutput('ERROR: unknown provider');
    if (!value) return textOutput('ERROR: empty value');
    setProp(allowed[provider], value);
    const out = { ok: true, provider: provider, stored: hasProp(allowed[provider]) };
    if (provider === 'pollinations') out.balance = pollinationsBalance();
    if (provider === 'openrouter') out.key_info = getOpenRouterKeyInfo();
    if (provider === 'groq') out.test = groqText([{ role: 'user', content: 'Say OK only.' }], { maxTokens: 12, temperature: 0 });
    if (provider === 'gemini') out.test = geminiText([{ role: 'user', content: 'Say OK only.' }], { maxTokens: 12, temperature: 0 });
    return textOutput(JSON.stringify(out, null, 2));
  }

  if (action === 'providercheck') {
    if (!adminKeyOk(params)) return textOutput('forbidden');
    try {
      return textOutput(JSON.stringify(providerCheckReport(), null, 2));
    } catch (err) {
      return textOutput('ERROR\n\n' + String(err && err.stack ? err.stack : err));
    }
  }

  if (action === 'freestatus') {
    if (!adminKeyOk(params)) return textOutput('forbidden');
    return textOutput(JSON.stringify({
      free: freeProviderStatus(),
      shared: sharedQuotaSummary()
    }, null, 2));
  }

  if (action === 'freeai') {
    if (!adminKeyOk(params)) return textOutput('forbidden');
    const chatId = String(params.chat || prop('OWNER_CHAT_ID') || '');
    const prompt = String(params.prompt || 'Ответь одним словом: работает');
    const started = Date.now();
    try {
      const r = freeChat([{ role: 'user', content: prompt }], {
        chatId: chatId,
        maxTokens: Number(params.max || 600),
        temperature: params.temp !== undefined ? Number(params.temp) : 0.4,
        action: 'free-test',
        skipQuota: params.skip === '1'
      });
      return textOutput(JSON.stringify({
        ok: r.ok,
        provider: r.provider || '',
        model: r.model || '',
        free: !!r.free,
        quota: !!r.quota,
        content: r.content || '',
        error: r.error || '',
        usage: r.usage || {},
        ms: Date.now() - started
      }, null, 2));
    } catch (err) {
      return textOutput(JSON.stringify({ ok: false, error: String(err && err.message ? err.message : err), ms: Date.now() - started }, null, 2));
    }
  }

  if (action === 'testimage') {
    if (!adminKeyOk(params)) return textOutput('forbidden');
    try {
      const result = pollinationsImage(params.prompt || 'a lighthouse at dawn, cinematic, no text', {
        width: 1024,
        height: 1024,
        save: true,
        title: 'test'
      });
      return textOutput(JSON.stringify({
        ok: result.ok,
        model: result.model || '',
        placeholder: !!result.placeholder,
        fileId: result.fileId || '',
        url: result.url || '',
        bytes: result.blob ? result.blob.getBytes().length : 0,
        error: result.error || ''
      }, null, 2));
    } catch (err) {
      return textOutput('ERROR\n\n' + String(err && err.stack ? err.stack : err));
    }
  }

  if (action === 'testvideo') {
    if (!adminKeyOk(params)) return textOutput('forbidden');
    try {
      const result = pollinationsVideoSubmit(params.prompt || 'a paper boat on a calm river at sunrise, cinematic, no text', {
        duration: Number(params.duration || 4),
        model: params.model || APP.VIDEO_MODEL
      });
      return textOutput(JSON.stringify({
        ok: result.ok,
        jobId: result.jobId || '',
        done: !!result.done,
        url: result.url || '',
        code: result.code || '',
        error: result.error || ''
      }, null, 2));
    } catch (err) {
      return textOutput('ERROR\n\n' + String(err && err.stack ? err.stack : err));
    }
  }

  if (action === 'ltxvideo') {
    if (!adminKeyOk(params)) return textOutput('forbidden');
    try {
      const submit = ltxVideoSubmit(params.prompt || 'a paper boat on a calm river at sunrise, cinematic, no text', {
        duration: Number(params.duration || APP.LTX_VIDEO_DURATION)
      });
      return textOutput(JSON.stringify(submit, null, 2));
    } catch (err) {
      return textOutput('ERROR\n\n' + String(err && err.stack ? err.stack : err));
    }
  }

  if (action === 'ltxstatus') {
    if (!adminKeyOk(params)) return textOutput('forbidden');
    const jobId = String(params.job || params.id || '');
    if (!jobId) return textOutput('ERROR: no job id');
    try {
      return textOutput(JSON.stringify(ltxVideoStatus(jobId), null, 2));
    } catch (err) {
      return textOutput('ERROR\n\n' + String(err && err.stack ? err.stack : err));
    }
  }

  if (action === 'videodraft') {
    if (!adminKeyOk(params)) return textOutput('forbidden');
    const chatId = String(params.chat || prop('OWNER_CHAT_ID') || '');
    const id = String(params.id || '').trim();
    if (!chatId) return textOutput('ERROR: no chat id');
    if (!id) return textOutput('ERROR: no draft id');
    try {
      return textOutput(JSON.stringify(startVideoForDraft(chatId, id), null, 2));
    } catch (err) {
      return textOutput(JSON.stringify({
        ok: false,
        error: String(err && err.message ? err.message : err)
      }, null, 2));
    }
  }

  if (action === 'generate' || action === 'generate_async') {
    if (!adminKeyOk(params)) return textOutput('forbidden');
    const chatId = String(params.chat || prop('OWNER_CHAT_ID') || '');
    if (!chatId) return textOutput('ERROR: no chat id');
    const type = String(params.type || 'post').toLowerCase();
    const topic = String(params.topic || '').trim();
    if (!topic) return textOutput('ERROR: no topic');
    try {
      const result = startContentPipeline(chatId, type, topic, {
        language: params.lang || undefined,
        forceResearch: params.force === '1'
      });
      return textOutput(JSON.stringify(result, null, 2));
    } catch (err) {
      return textOutput('ERROR\n\n' + String(err && err.stack ? err.stack : err));
    }
  }

  if (action === 'research') {
    if (!adminKeyOk(params)) return textOutput('forbidden');
    const chatId = String(params.chat || prop('OWNER_CHAT_ID') || '');
    const topic = String(params.topic || '').trim();
    if (!topic) return textOutput('ERROR: no topic');
    try {
      const r = researchTopic(chatId, topic, { force: params.force === '1' });
      return textOutput(JSON.stringify({
        id: r.id,
        topic: r.topic,
        brief: r.brief,
        sources: r.sources
      }, null, 2));
    } catch (err) {
      return textOutput('ERROR\n\n' + String(err && err.stack ? err.stack : err));
    }
  }

  if (action === 'fetchurl') {
    if (!adminKeyOk(params)) return textOutput('forbidden');
    const url = String(params.url || '').trim();
    if (!url) return textOutput('ERROR: no url');
    try {
      const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true });
      const html = res.getContentText();
      if (params.raw === '1') {
        return textOutput(JSON.stringify({
          status: res.getResponseCode(),
          bytes: html.length,
          html: truncate(html, 40000, '…')
        }, null, 2));
      }
      const text = html.replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, '\n')
        .replace(/\n{2,}/g, '\n')
        .trim();
      return textOutput(JSON.stringify({
        status: res.getResponseCode(),
        bytes: html.length,
        links: (html.match(/<a\s/gi) || []).length,
        hasSourcesSection: /Источники/i.test(text),
        text: truncate(text, 6000, '…')
      }, null, 2));
    } catch (err) {
      return textOutput('ERROR\n\n' + String(err && err.stack ? err.stack : err));
    }
  }

  if (action === 'draft') {
    if (!adminKeyOk(params)) return textOutput('forbidden');
    const draft = getDraft(String(params.id || ''));
    if (!draft) return textOutput('ERROR: draft not found');
    const research = draft.research_id && draft.chat_id
      ? getResearchForChat(draft.chat_id, draft.research_id)
      : null;
    return textOutput(JSON.stringify({
      id: draft.id,
      chat_id: draft.chat_id,
      type: draft.type,
      title: draft.title,
      body: draft.body,
      images: draft.images,
      telegraph_url: draft.telegraph_url || '',
      video_prompt: draft.video_prompt || '',
      video_script: draft.video_script || '',
      video_url: draft.video_url || '',
      video_file_id: draft.video_file_id || '',
      research_id: draft.research_id || '',
      research: research ? {
        id: research.id,
        topic: research.topic,
        brief: research.brief,
        sources: research.sources
      } : null,
      created_at: draft.created_at,
      status: draft.status
    }, null, 2));
  }

  if (action === 'drafts') {
    if (!adminKeyOk(params)) return textOutput('forbidden');
    const chatId = String(params.chat || prop('OWNER_CHAT_ID') || '');
    const drafts = listDrafts(chatId, Number(params.limit || 5)).map(function (d) {
      return {
        id: d.id,
        type: d.type,
        title: d.title,
        chars: String(d.body || '').length,
        images: (d.images || []).length,
        telegraph_url: d.telegraph_url || '',
        status: d.status,
        created_at: d.created_at
      };
    });
    return textOutput(JSON.stringify({ chat: chatId, drafts: drafts }, null, 2));
  }

  if (action === 'deletedraft') {
    if (!adminKeyOk(params)) return textOutput('forbidden');
    const id = String(params.id || '').trim();
    if (!id) return textOutput('ERROR: no draft id');
    const chatId = String(params.chat || '').trim();
    const deleted = deleteDraftById(id, chatId);
    return textOutput(JSON.stringify({
      ok: !!deleted,
      id: id,
      chat: chatId || 'any',
      deleted: deleted
    }, null, 2));
  }

  if (action === 'deletesetting') {
    if (!adminKeyOk(params)) return textOutput('forbidden');
    const chatId = String(params.chat || '').trim();
    if (!chatId) return textOutput('ERROR: no chat id');
    const deleted = deleteSettingByChat(chatId);
    return textOutput(JSON.stringify({ ok: true, chat: chatId, deleted: deleted }, null, 2));
  }

  if (action === 'setchannel') {
    if (!adminKeyOk(params)) return textOutput('forbidden');
    const chatId = String(params.chat || prop('OWNER_CHAT_ID') || '');
    if (!chatId) return textOutput('ERROR: no chat id');
    try {
      return textOutput(JSON.stringify(connectChannelForChat(chatId, params.channel || ''), null, 2));
    } catch (err) {
      return textOutput('ERROR\n\n' + String(err && err.stack ? err.stack : err));
    }
  }

  if (action === 'publish') {
    if (!adminKeyOk(params)) return textOutput('forbidden');
    const chatId = String(params.chat || prop('OWNER_CHAT_ID') || '');
    const id = String(params.id || '').trim();
    if (!chatId) return textOutput('ERROR: no chat id');
    if (!id) return textOutput('ERROR: no draft id');
    try {
      return textOutput(JSON.stringify(publishDraftToChannel(chatId, id), null, 2));
    } catch (err) {
      return textOutput(JSON.stringify({
        ok: false,
        error: String(err && err.message ? err.message : err)
      }, null, 2));
    }
  }

  if (action === 'styleaudit') {
    if (!adminKeyOk(params)) return textOutput('forbidden');
    return textOutput(JSON.stringify(styleIsolationReport(), null, 2));
  }

  if (action === 'styletest') {
    if (!adminKeyOk(params)) return textOutput('forbidden');
    return textOutput(JSON.stringify(styleIsolationSelfTest(), null, 2));
  }

  if (action === 'userinfo') {
    if (!adminKeyOk(params)) return textOutput('forbidden');
    const chatId = String(params.chat || '');
    if (!chatId) return textOutput('ERROR: no chat id');
    const row = userRow(chatId);
    const quota = userQuotaLine(chatId);
    return textOutput(JSON.stringify({
      chat_id: chatId,
      owner: isOwnerChat(chatId),
      user: row ? {
        name: row.name || '',
        username: row.username || '',
        created_at: row.created_at || '',
        last_seen: row.last_seen || '',
        has_openrouter: !!row.openrouter_key,
        has_pollinations: !!row.pollinations_key,
        has_groq: !!row.groq_key,
        has_gemini: !!row.gemini_key
      } : null,
      quota: quota,
      personal_keys: quota.personal || [],
      shared: sharedQuotaSummary(),
      style: {
        samples: countStyleSamples(chatId),
        has_profile: !!getStyleProfile(chatId)
      },
      drafts: listDrafts(chatId, 50).length,
      settings: getSettings(chatId)
    }, null, 2));
  }

  if (action === 'userkeys') {
    if (!adminKeyOk(params)) return textOutput('forbidden');
    const chatId = String(params.chat || '');
    if (!chatId) return textOutput('ERROR: no chat id');
    const keys = {};
    (APP.KEY_PROVIDERS || []).forEach(function (provider) {
      const info = keyInfo(chatId, provider);
      const personal = getUserKey(chatId, provider);
      keys[provider] = {
        personal: !!personal,
        source: info.source,
        masked: maskKey(personal)
      };
    });
    return textOutput(JSON.stringify({
      chat_id: chatId,
      keys: keys,
      quota: userQuotaLine(chatId)
    }, null, 2));
  }

  if (action === 'setuserkey') {
    if (!adminKeyOk(params)) return textOutput('forbidden');
    const chatId = String(params.chat || '');
    const provider = String(params.provider || '').toLowerCase();
    const value = params.value === undefined ? null : String(params.value || '').trim();
    if (!chatId) return textOutput('ERROR: no chat id');
    if (!PROVIDER_KEY_PROPS[provider]) return textOutput('ERROR: unknown provider');
    if (value === null) return textOutput('ERROR: no value');
    ensureUser(chatId, null);
    const saved = setUserKey(chatId, provider, value);
    return textOutput(JSON.stringify({
      ok: saved,
      chat_id: chatId,
      provider: provider,
      personal: !!getUserKey(chatId, provider),
      masked: maskKey(getUserKey(chatId, provider))
    }, null, 2));
  }

  if (action === 'quotas') {
    if (!adminKeyOk(params)) return textOutput('forbidden');
    return textOutput(JSON.stringify({
      shared: sharedQuotaSummary(),
      limits: {
        free_ai: APP.FREE_AI_PER_DAY,
        free_images: APP.FREE_IMAGES_PER_DAY,
        pro_ai: APP.PRO_AI_PER_DAY,
        pro_images: APP.PRO_IMAGES_PER_DAY,
        shared_ai: APP.SHARED_AI_PER_DAY,
        shared_images: APP.SHARED_IMAGES_PER_DAY,
        shared_openrouter: APP.SHARED_OPENROUTER_PER_DAY,
        free_mode_ai: APP.FREE_MODE_PER_DAY,
        free_mode_images: APP.FREE_MODE_IMAGES_PER_DAY,
        shared_free: APP.SHARED_FREE_PER_DAY,
        rate_limit_per_min: APP.RATE_LIMIT_MESSAGES_PER_MIN
      }
    }, null, 2));
  }

  if (action === 'videojobs') {
    if (!adminKeyOk(params)) return textOutput('forbidden');
    const chatId = String(params.chat || '');
    const jobs = listVideoJobs(null)
      .filter(function (j) { return !chatId || String(j.chat_id) === String(chatId); })
      .slice(-12)
      .reverse()
      .map(function (j) {
        return {
          id: j.id,
          chat_id: j.chat_id,
          draft_id: j.draft_id,
          job_id: j.job_id,
          status: j.status,
          model: j.model,
          created_at: j.created_at,
          result_url: j.result_url,
          message_id: j.message_id
        };
      });
    return textOutput(JSON.stringify({ chat: chatId || 'all', jobs: jobs }, null, 2));
  }

  if (action === 'admin') {
    if (!adminKeyOk(params)) return textOutput('forbidden');
    const users = readTable(SHEETS.USER_KEYS).map(function (r) {
      return {
        chat_id: r.chat_id,
        name: r.name || '',
        username: r.username || '',
        openrouter: !!r.openrouter_key,
        pollinations: !!r.pollinations_key,
        groq: !!r.groq_key,
        gemini: !!r.gemini_key,
        created_at: r.created_at || '',
        last_seen: r.last_seen || ''
      };
    });
    const settings = readTable(SHEETS.SETTINGS).map(function (r) {
      return {
        chat_id: r.chat_id,
        channel_id: r.channel_id || '',
        channel_title: r.channel_title || '',
        language: r.language || '',
        autopublish: r.autopublish || ''
      };
    });
    const drafts = readTable(SHEETS.DRAFTS);
    const draftCounts = {};
    drafts.forEach(function (r) {
      draftCounts[r.chat_id] = (draftCounts[r.chat_id] || 0) + 1;
    });
    const publishedRows = readTable(SHEETS.PUBLISHED);
    const published = publishedRows.slice(-10).reverse().map(function (r) {
      return { id: r.id, chat_id: r.chat_id, type: r.type, title: r.title, created_at: r.created_at };
    });
    return textOutput(JSON.stringify({
      users: users,
      settings: settings,
      draft_counts: draftCounts,
      published: published,
      total_drafts: drafts.length,
      total_published: publishedRows.length
    }, null, 2));
  }

  if (action === 'diag') {
    if (!adminKeyOk(params)) return textOutput('forbidden');
    const chatId = String(params.chat || prop('OWNER_CHAT_ID') || '');
    const logs = readTable(SHEETS.LOGS).slice(-12).map(function (r) {
      return { at: r.created_at || r.timestamp || '', level: r.level, action: r.action, message: truncate(r.message, 300, '…'), chat: r.chat_id };
    });
    const usage = readTable(SHEETS.USAGE).slice(-8).map(function (r) {
      return { at: r.timestamp || r.created_at || '', action: r.action, model: r.model, ok: r.ok, chat: r.chat_id };
    });
    const queue = pendingQueueRows(20).map(function (r) {
      return { id: r.update_id, status: r.status, attempts: r.attempts, chat: r.chat_id };
    });
    return textOutput(JSON.stringify({
      chat: chatId,
      settings: chatId ? getSettings(chatId) : null,
      logs: logs,
      usage: usage,
      queue: queue,
      pipeline: listPipelineJobs(null, 100).slice(-6).map(function (j) {
        return {
          id: j.id,
          status: j.status,
          stage: j.stage,
          draft: j.draft_id,
          attempts: j.attempts,
          error: truncate(j.error, 160, '…'),
          updated_at: j.updated_at
        };
      }),
      drafts: readTable(SHEETS.DRAFTS).length
    }, null, 2));
  }

  return textOutput(
    'AI Content Studio v' + APP.VERSION + '\n' +
    'Status: running\n' +
    'Time: ' + nowIso() + '\n\n' +
    'Health: ' + (params.url || 'this URL') + '?action=health\n' +
    'Setup:  ' + (params.url || 'this URL') + '?action=setup\n'
  );
}

function textOutput(text) {
  return ContentService.createTextOutput(String(text == null ? '' : text));
}

function okOutput() {
  return HtmlService.createHtmlOutput('ok');
}

// Admin key lives only in Script Properties (ADMIN_KEY), never in source.
// Fail closed: with no property set, every guarded action is denied.
function adminKey() {
  return prop('ADMIN_KEY');
}

function adminKeyOk(params) {
  const expected = adminKey();
  const given = String((params && params.key) || '');
  if (!expected || !given || expected.length !== given.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}

function runSelfTest() {
  const out = { version: APP.VERSION, time: nowIso() };

  try {
    const me = getMe();
    out.telegram = me.ok ? { ok: true, username: me.result.username, id: me.result.id } : { ok: false, error: me.description };
  } catch (e) {
    out.telegram = { ok: false, error: String(e) };
  }

  try {
    const wh = getWebhookInfo();
    out.webhook = wh.ok ? { url: wh.result.url, pending: wh.result.pending_update_count, error: wh.result.last_error_message || '' } : { error: wh.description };
  } catch (e) {
    out.webhook = { error: String(e) };
  }

  out.keys = {
    openrouter: hasProp('OPENROUTER_API_KEY'),
    pollinations: hasProp('POLLINATIONS_API_KEY'),
    groq: hasProp('GROQ_API_KEY'),
    gemini: hasProp('GEMINI_API_KEY')
  };
  out.free_mode = freeProviderStatus();
  out.owner = prop('OWNER_CHAT_ID') || null;
  const ownerChat = prop('OWNER_CHAT_ID') || '';
  out.drive_folder = prop('DRIVE_FOLDER_ID') || null;
  out.style_samples = countStyleSamples(ownerChat);

  try {
    const info = getOpenRouterKeyInfo();
    out.openrouter = info.ok ? {
      free: info.data.free_model_daily_requests || null,
      limit_remaining: info.data.limit_remaining
    } : { error: info.error };
  } catch (e) {
    out.openrouter = { error: String(e) };
  }

  try {
    out.ai = truncate(aiText(ownerChat, 'Ответь одним словом: работает', {
      maxTokens: 30, temperature: 0, action: 'self-test'
    }), 100);
  } catch (e) {
    out.ai = 'ERROR: ' + truncate(String(e.message || e), 300);
  }

  if (hasProp('POLLINATIONS_API_KEY')) {
    try { out.pollinations = pollinationsBalance(); } catch (e) { out.pollinations = { ok: false, error: String(e) }; }
  } else {
    out.pollinations = { ok: false, error: 'no key' };
  }

  return out;
}

function setupAll() {
  const out = { version: APP.VERSION, started_at: nowIso() };

  ensureSchema();
  out.sheets = Object.keys(HEADERS).filter(function (name) {
    try { return !!getSpreadsheet().getSheetByName(name); } catch (e) { return false; }
  });

  try {
    out.folder = getMediaFolder().getName();
    ['images', 'video', 'audio', 'docs'].forEach(function (kind) { getSubfolder(kind); });
  } catch (e) {
    out.folder_error = String(e);
  }

  try {
    out.trigger = installTriggers();
  } catch (e) {
    out.trigger_error = String(e);
  }

  let url = '';
  try { url = ScriptApp.getService().getUrl() || ''; } catch (e) {}
  if (url) setProp('WEBAPP_URL', url);
  out.webapp_url = url || prop('WEBAPP_URL');

  if (url && url.indexOf('/exec') !== -1 && prop('AUTO_WEBHOOK', 'on') !== 'off') {
    try {
      out.webhook = setWebhook(url);
    } catch (e) {
      out.webhook = { ok: false, description: String(e) };
    }
  } else if (!url) {
    out.webhook = { ok: false, description: 'URL веб-приложения не определён. Запусти setup из /exec или задай WEBAPP_URL.' };
  }

  out.keys = {
    telegram: hasProp('TELEGRAM_TOKEN'),
    openrouter: hasProp('OPENROUTER_API_KEY'),
    pollinations: hasProp('POLLINATIONS_API_KEY'),
    groq: hasProp('GROQ_API_KEY'),
    gemini: hasProp('GEMINI_API_KEY')
  };
  out.free_mode = freeProviderStatus();
  return out;
}

// Compatibility with the old project entry points.
function initializeDatabase() {
  return setupAll();
}

function setupQueueTrigger() {
  return installTriggers();
}

function installTriggers() {
  const existing = ScriptApp.getProjectTriggers();
  existing.forEach(function (t) {
    const fn = t.getHandlerFunction();
    if (fn === 'processQueue' || fn === 'processVideoJobs' || fn === 'processPipelineJobs') {
      try { ScriptApp.deleteTrigger(t); } catch (e) {}
    }
  });

  const trigger = ScriptApp.newTrigger('processQueue').timeBased().everyMinutes(1).create();
  const pipeline = ensurePipelineTrigger();
  return {
    id: trigger.getUniqueId(),
    handler: 'processQueue',
    every: '1 minute',
    pipeline_trigger: pipeline ? 'created' : 'exists'
  };
}

function setWebhookNow() {
  let url = prop('WEBAPP_URL');
  if (!url) {
    try { url = ScriptApp.getService().getUrl() || ''; } catch (e) {}
  }
  if (!url) throw new Error('Нет URL веб-приложения. Разверни проект как веб-приложение.');
  if (url.indexOf('/exec') === -1) {
    throw new Error('URL не является /exec: ' + url + '. Нужен production deployment.');
  }
  const result = setWebhook(url);
  Logger.log(JSON.stringify(result));
  return result;
}

function deleteWebhookNow() {
  const result = deleteWebhook();
  Logger.log(JSON.stringify(result));
  return result;
}

function resetOwner() {
  PropertiesService.getScriptProperties().deleteProperty('OWNER_CHAT_ID');
  return 'OWNER_CHAT_ID сброшен. Следующий, кто напишет боту, станет владельцем.';
}

function healthReport() {
  const report = {
    app: APP.NAME,
    version: APP.VERSION,
    time: nowIso(),
    timezone: Session.getScriptTimeZone()
  };

  try {
    report.spreadsheet = getSpreadsheet().getUrl();
  } catch (e) {
    report.spreadsheet_error = String(e);
  }

  report.sheets = {};
  Object.keys(HEADERS).forEach(function (name) {
    try {
      const sh = getSpreadsheet().getSheetByName(name);
      report.sheets[name] = sh ? Math.max(0, sh.getLastRow() - 1) : null;
    } catch (e) {
      report.sheets[name] = 'error';
    }
  });

  report.keys = {
    telegram: hasProp('TELEGRAM_TOKEN'),
    openrouter: hasProp('OPENROUTER_API_KEY'),
    pollinations: hasProp('POLLINATIONS_API_KEY'),
    groq: hasProp('GROQ_API_KEY'),
    gemini: hasProp('GEMINI_API_KEY')
  };
  report.free_mode = freeProviderStatus();
  report.owner = prop('OWNER_CHAT_ID') || null;
  report.drive_folder = prop('DRIVE_FOLDER_ID') || null;

  try { report.webapp_url = ScriptApp.getService().getUrl(); } catch (e) {}

  try {
    const wh = getWebhookInfo();
    report.webhook = wh.ok ? {
      url: wh.result.url || '',
      pending: wh.result.pending_update_count || 0,
      last_error: wh.result.last_error_message || ''
    } : { error: wh.description || 'unknown' };
  } catch (e) {
    report.webhook = { error: String(e) };
  }

  try {
    report.triggers = ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); });
  } catch (e) {
    report.triggers = [];
  }

  return report;
}

// ============================================================
// Manual tests from the Apps Script editor
// ============================================================

function testAll() {
  const result = {
    telegram: getMe(),
    webhook: getWebhookInfo(),
    keys: {
      openrouter: hasProp('OPENROUTER_API_KEY'),
      pollinations: hasProp('POLLINATIONS_API_KEY')
    },
    pollinations: pollinationsBalance()
  };
  try {
    result.ai = truncate(aiText(prop('OWNER_CHAT_ID') || '', 'Ответь одним словом: работает', { maxTokens: 30, temperature: 0 }), 100);
  } catch (e) {
    result.ai = { error: String(e) };
  }
  Logger.log(JSON.stringify(result, null, 2));
  return result;
}

function testImage() {
  const result = pollinationsImage('a lighthouse at dawn, cinematic, no text', {
    width: 768,
    height: 768,
    save: false,
    title: 'test'
  });
  const out = {
    ok: result.ok,
    model: result.model || '',
    error: result.error || '',
    bytes: result.blob ? result.blob.getBytes().length : 0,
    placeholder: !!result.placeholder
  };
  Logger.log(JSON.stringify(out, null, 2));
  return out;
}

function testVideo() {
  const result = pollinationsVideoSubmit('a paper boat on a calm river at sunrise, cinematic, no text', {
    duration: 4,
    model: APP.VIDEO_MODEL
  });
  Logger.log(JSON.stringify(result, null, 2));
  return result;
}

function testResearch() {
  const result = researchTopic('', 'искусственный интеллект в образовании 2026', { force: true });
  Logger.log(JSON.stringify({
    id: result.id,
    topic: result.topic,
    sources: result.sources.length,
    brief: truncate(result.brief, 1500)
  }, null, 2));
  return result;
}

