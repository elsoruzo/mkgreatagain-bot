// ============================================================
// Queue + background video polling
// ============================================================

function updateAlreadySeen(updateId) {
  if (!updateId) return false;
  const key = 'tg_upd_' + updateId;
  if (cacheGet(key)) return true;
  cachePut(key, 1, 21600);
  return false;
}

function removeQueuedUpdate(updateId) {
  if (!updateId) return;
  try {
    const rows = readTable(SHEETS.QUEUE).filter(function (r) {
      return String(r.update_id) === String(updateId);
    });
    rows.sort(function (a, b) { return b._row - a._row; }).forEach(function (r) {
      deleteQueueRow(r._row);
    });
  } catch (e) {}
}

function processQueue() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  const started = Date.now();
  try {
    const rows = pendingQueueRows(APP.QUEUE_BATCH);
    for (let i = 0; i < rows.length; i++) {
      if (Date.now() - started > APP.QUEUE_MAX_RUNTIME_MS) break;
      const row = rows[i];
      const attempts = Number(row.attempts || 0) + 1;
      updateQueueRow(row._row, { status: 'PROCESSING', attempts: attempts });
      try {
        const update = JSON.parse(String(row.payload || '{}'));
        handleUpdate(update);
        deleteQueueRow(row._row);
      } catch (e) {
        logError('queue', e, row.chat_id);
        if (attempts >= 3) {
          updateQueueRow(row._row, { status: 'ERROR' });
          try {
            sendMessage(row.chat_id, UI.ERR + ' Не удалось обработать запрос после 3 попыток.\n' +
              'Попробуй ещё раз или посмотри /debug.');
          } catch (ignore) {}
        } else {
          updateQueueRow(row._row, { status: 'PENDING', attempts: attempts });
        }
      }
    }

    try { trimSheet(SHEETS.QUEUE, 500); } catch (e) {}
    processVideoJobs();
  } finally {
    lock.releaseLock();
  }
}

function processVideoJobs() {
  let jobs = [];
  try {
    jobs = listVideoJobs('PENDING').concat(listVideoJobs('RUNNING'));
  } catch (e) {
    logError('video:list', e, '');
    return;
  }
  if (!jobs.length) return;

  const now = Date.now();
  jobs.slice(0, 2).forEach(function (job) {
    if (!job.job_id) return;
    const age = now - new Date(job.created_at).getTime();
    if (age < 15000) return;

    const st = videoProviderStatus(job.job_id, { chatId: job.chat_id });
    if (!st.ok) {
      logEvent('WARN', 'video:status', st.error || '', job.chat_id);
      return;
    }

    const status = String(st.status || '').toLowerCase();
    if (status === 'succeeded' || status === 'completed' || status === 'done' || status === 'success') {
      updateVideoJob(job.id, { status: 'DONE', result_url: st.resultUrl || job.result_url });
      try {
        sendVideoJobResult(job.chat_id, job.id);
      } catch (e) {
        logError('video:send', e, job.chat_id);
        sendMessage(job.chat_id, UI.ERR + ' Видео готово, но не удалось отправить файл. Попробуй /debug.');
      }
      return;
    }

    if (status === 'failed' || status === 'error' || status === 'canceled' || status === 'cancelled') {
      updateVideoJob(job.id, { status: 'FAILED' });
      sendMessage(job.chat_id, UI.ERR + ' Рендер видео не удался.\n' + truncate(st.error || '', 500));
      return;
    }

    updateVideoJob(job.id, { status: 'RUNNING' });
  });
}
