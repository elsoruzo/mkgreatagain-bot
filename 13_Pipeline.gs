// ============================================================
// Resumable content pipeline
// Survives Apps Script's 6-minute execution cap by saving the
// stage after every step and continuing from a 1-minute trigger.
// ============================================================

function createPipelineJob(chatId, type, topic, options) {
  const opts = options || {};
  const job = {
    id: uuid('j_'),
    chat_id: String(chatId),
    type: type || 'post',
    topic: topic || '',
    language: opts.language || '',
    status: 'PENDING',
    stage: 'RESEARCH',
    research_id: opts.researchId || '',
    draft_id: '',
    data_json: '',
    options_json: JSON.stringify({
      forceResearch: !!opts.forceResearch,
      imageCount: Number(opts.imageCount || 0),
      editor: opts.editor !== false
    }),
    progress_message_id: '',
    attempts: 0,
    error: '',
    created_at: nowIso(),
    updated_at: nowIso()
  };
  appendObject(SHEETS.PIPELINE_JOBS, job);
  return job.id;
}

function getPipelineJob(id) {
  const row = readTable(SHEETS.PIPELINE_JOBS).filter(function (r) {
    return String(r.id) === String(id);
  })[0];
  if (!row) return null;
  let data = null;
  let options = {};
  try { data = row.data_json ? JSON.parse(String(row.data_json)) : null; } catch (e) {}
  try { options = row.options_json ? JSON.parse(String(row.options_json)) : {}; } catch (e) {}
  return {
    id: String(row.id),
    chat_id: String(row.chat_id),
    type: String(row.type || 'post'),
    topic: String(row.topic || ''),
    language: String(row.language || ''),
    status: String(row.status || 'PENDING'),
    stage: String(row.stage || 'RESEARCH'),
    research_id: String(row.research_id || ''),
    draft_id: String(row.draft_id || ''),
    data: data,
    options: options,
    progress_message_id: row.progress_message_id,
    attempts: Number(row.attempts || 0),
    error: String(row.error || ''),
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function updatePipelineJob(id, patch) {
  const row = readTable(SHEETS.PIPELINE_JOBS).filter(function (r) {
    return String(r.id) === String(id);
  })[0];
  if (!row) return null;
  const next = Object.assign({ updated_at: nowIso() }, patch || {});
  if (next.data !== undefined) {
    next.data_json = next.data ? JSON.stringify(next.data) : '';
    delete next.data;
  }
  if (next.options !== undefined) {
    next.options_json = JSON.stringify(next.options || {});
    delete next.options;
  }
  updateObject(SHEETS.PIPELINE_JOBS, row._row, next);
  return getPipelineJob(id);
}

function listPipelineJobs(status, limit) {
  const rows = readTable(SHEETS.PIPELINE_JOBS).filter(function (r) {
    return !status || String(r.status) === String(status);
  });
  rows.sort(function (a, b) {
    return String(a.created_at).localeCompare(String(b.created_at));
  });
  return rows.slice(0, limit || 10).map(function (r) { return getPipelineJob(r.id); });
}

function ensurePipelineTrigger() {
  try {
    const triggers = ScriptApp.getProjectTriggers();
    for (let i = 0; i < triggers.length; i++) {
      if (triggers[i].getHandlerFunction() === 'processPipelineJobs') return false;
    }
    ScriptApp.newTrigger('processPipelineJobs').timeBased().everyMinutes(1).create();
    logEvent('INFO', 'pipeline:trigger', 'Создан триггер processPipelineJobs', '');
    return true;
  } catch (e) {
    logError('pipeline:trigger', e, '');
    return false;
  }
}

function resetStalePipelineJobs() {
  const cutoff = Date.now() - APP.PIPELINE_STALE_MINUTES * 60 * 1000;
  readTable(SHEETS.PIPELINE_JOBS).forEach(function (r) {
    if (String(r.status) !== 'RUNNING') return;
    const ts = new Date(r.updated_at).getTime();
    if (!ts || ts < cutoff) {
      updatePipelineJob(r.id, { status: 'PENDING', error: 'stale reset' });
      logEvent('WARN', 'pipeline:stale', 'Задача ' + r.id + ' перезапущена после зависания', r.chat_id);
    }
  });
}

function processPipelineJobs() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    resetStalePipelineJobs();
    const jobs = listPipelineJobs('PENDING', 1);
    if (jobs.length) advancePipelineJob(jobs[0].id);
  } finally {
    lock.releaseLock();
  }
}

function startContentPipeline(chatId, type, topic, options) {
  const opts = options || {};
  const clean = normalizeWhitespace(topic);
  if (!clean) return { ok: false, error: 'empty topic' };

  ensurePipelineTrigger();
  const jobId = createPipelineJob(chatId, type, clean, {
    language: opts.language || appLanguage(chatId),
    forceResearch: !!opts.forceResearch,
    imageCount: opts.imageCount,
    editor: opts.editor,
    researchId: opts.research && opts.research.id ? opts.research.id : ''
  });

  const pid = progressMessage(chatId, '🔎 Исследую тему «' + truncate(clean, 80, '…') + '»...\nГотовлю материал в фоне, это может занять несколько минут.');
  updatePipelineJob(jobId, { progress_message_id: pid });
  logEvent('INFO', 'pipeline:queued', jobId + ' · ' + type + ' · ' + truncate(clean, 120), chatId);
  return { ok: true, job_id: jobId, queued: true, chat: String(chatId), type: type, topic: clean };
}

function advancePipelineJob(jobId) {
  const job = getPipelineJob(jobId);
  if (!job || (job.status !== 'PENDING' && job.status !== 'RUNNING')) return;

  const started = Date.now();
  const deadline = started + APP.PIPELINE_STAGE_BUDGET_MS;
  updatePipelineJob(job.id, { status: 'RUNNING' });

  const chatId = job.chat_id;
  const pid = job.progress_message_id;
  const onStage = function (stage) {
    if (stage === 'text') progressEdit(chatId, pid, '🧠 Пишу ' + typeLabel(job.type) + ' в твоём стиле...');
    if (stage === 'images') progressEdit(chatId, pid, '🎨 Делаю обложку...');
    if (stage === 'editor') progressEdit(chatId, pid, '🔍 Проверяю факты и термины...');
    if (stage === 'telegraph') progressEdit(chatId, pid, '📖 Собираю статью на Telegraph...');
  };

  try {
    const research = job.research_id ? getResearchForChat(chatId, job.research_id) : null;
    const result = generateContent(chatId, job.type, job.topic, {
      research: research,
      language: job.language || undefined,
      imageCount: (job.options && job.options.imageCount) || undefined,
      editor: !job.options || job.options.editor !== false,
      job: job,
      deadline: deadline,
      onStage: onStage
    });

    if (result && result.paused) {
      logEvent('INFO', 'pipeline:pause', job.id + ' → ' + result.job.stage, chatId);
      return;
    }

    const draft = result && result.draft;
    if (!draft) throw new Error('Черновик не создан');

    updatePipelineJob(job.id, { status: 'DONE', stage: 'DONE', draft_id: draft.id });
    progressDone(chatId, pid);
    sendDraftPreview(chatId, draft);
    logEvent('INFO', 'pipeline:done', job.id + ' · ' + draft.id, chatId);
  } catch (e) {
    const attempts = Number(job.attempts || 0) + 1;
    const quota = !!(e && e.isQuota);
    logError('pipeline:' + job.stage, e, chatId);

    if (quota || attempts >= 3) {
      updatePipelineJob(job.id, {
        status: 'ERROR',
        attempts: attempts,
        error: truncate(String(e && e.message ? e.message : e), 500, '…')
      });
      progressDone(chatId, pid);
      sendError(chatId, 'генерация ' + typeLabel(job.type), e);
    } else {
      updatePipelineJob(job.id, {
        status: 'PENDING',
        attempts: attempts,
        error: truncate(String(e && e.message ? e.message : e), 500, '…')
      });
      progressEdit(chatId, pid, '⚠️ Сбой на этапе. Пробую ещё раз...');
    }
  }
}
