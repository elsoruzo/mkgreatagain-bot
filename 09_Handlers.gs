// ============================================================
// Update routing: messages, commands, states, callbacks
// ============================================================

function handleUpdate(update) {
  if (!update) return;
  try {
    if (update.callback_query) return handleCallback(update.callback_query);
    const msg = update.message || update.edited_message;
    if (!msg) return;
    const chat = msg.chat || {};
    if (chat.type !== 'private') return;
    const chatId = String(chat.id);
    if (!ensureAccess(chatId, msg)) return;
    return handleMessage(msg, chatId);
  } catch (e) {
    const chatId = extractChatId(update);
    sendError(chatId, 'обработка сообщения', e);
  }
}

function extractChatId(update) {
  try {
    if (update.message) return String(update.message.chat.id);
    if (update.callback_query && update.callback_query.message) return String(update.callback_query.message.chat.id);
    if (update.edited_message) return String(update.edited_message.chat.id);
  } catch (e) {}
  return '';
}

function ensureAccess(chatId, message) {
  if (!prop('OWNER_CHAT_ID')) {
    setProp('OWNER_CHAT_ID', String(chatId));
    logEvent('INFO', 'admin', 'Назначен администратор ' + chatId, chatId);
  }
  try {
    ensureUser(chatId, message);
  } catch (e) {
    logError('user:ensure', e, chatId);
  }
  return checkRateLimit(chatId);
}

function isOwnerChat(chatId) {
  return String(prop('OWNER_CHAT_ID') || '') === String(chatId);
}

// ============================================================
// Messages
// ============================================================

function handleMessage(msg, chatId) {
  if (msg.photo) return handlePhoto(chatId, msg);
  if (msg.document) return handleDocument(chatId, msg);

  const text = String(msg.text || msg.caption || '').trim();
  if (!text) {
    if (msg.voice) {
      sendMessage(chatId, '🎙 Голосовые пока не расшифровываю. Пришли текстом или файлом .txt.');
    }
    return;
  }

  const parsed = parseCommand(text);
  if (parsed.command) {
    return handleCommand(chatId, normalizeCommand(parsed.command), parsed.args, msg);
  }

  const state = getState(chatId);
  if (state.state) return handleState(chatId, state.state, state.data, text, msg);
  return handleFreeText(chatId, text, msg);
}

function handleCommand(chatId, command, args, msg) {
  switch (command) {
    case 'start':
      return showStart(chatId);
    case 'menu':
      return showMainMenu(chatId);
    case 'help':
      return showHelp(chatId);
    case 'article':
      return startOrRunContent(chatId, 'article', args);
    case 'post':
      return startOrRunContent(chatId, 'post', args);
    case 'video':
      return startOrRunContent(chatId, 'video', args);
    case 'research':
      return startOrRunResearch(chatId, args);
    case 'images':
      return startOrRunImages(chatId, args);
    case 'style':
      return showStyleMenu(chatId);
    case 'stylefrom':
      if (!args) {
        setState(chatId, 'stylefrom');
        return sendMessage(chatId, '📥 Пришли ссылку на публичный Telegram-канал или его @username.\n\n' +
          'Например: @nevropsy или https://t.me/nevropsy\n\n' +
          'Я возьму последние посты, разберу манеру и соберу профиль стиля.\n/cancel — отмена');
      }
      return runStyleImport(chatId, args);
    case 'settings':
      return showSettings(chatId);
    case 'drafts':
      return showDrafts(chatId);
    case 'channel':
      if (args) return setChannelFromInput(chatId, args);
      setState(chatId, 'channel');
      return sendMessage(chatId, '📢 Пришли @username канала или его числовой ID (-100…).\n\n' +
        'Бот должен быть администратором канала с правом публикации.\n' +
        'Чтобы убрать канал: отправь «убрать».');
    case 'model':
      if (args === 'text' || args === 'vision') {
        return sendMessage(chatId, args === 'text' ? 'Выбери текстовую модель:' : 'Выбери vision-модель:', {
          reply_markup: getModelMenu(args)
        });
      }
      return showSettings(chatId);
    case 'key':
      if (!args) {
        return sendMessage(chatId, '🔑 КЛЮЧИ\n\n' +
          'Ключи хранятся отдельно для каждого пользователя. Можно добавить свой ключ любого провайдера — он используется первым и даёт больше лимитов.\n\n' +
          'OpenRouter (бесплатные текстовые модели):\n' +
          '/key openrouter sk-or-…\n\n' +
          'Groq (быстрые текстовые модели):\n' +
          '/key groq gsk_…\n\n' +
          'Gemini (текст):\n' +
          '/key gemini AIza…\n\n' +
          'Pollinations (картинки, видео, озвучка, текст):\n' +
          '/key pollinations sk_…\n\n' +
          'Удалить свой ключ:\n' +
          '/key remove openrouter\n' +
          '/key remove groq\n' +
          '/key remove gemini\n' +
          '/key remove pollinations\n\n' +
          'Бесплатные ключи: openrouter.ai/keys · console.groq.com/keys · aistudio.google.com/apikey · enter.pollinations.ai/keys\n' +
          '⚠️ После отправки удали сообщение с ключом из чата вручную.');
      }
      return handleKeyCommand(chatId, args);
    case 'stats':
      return handleStats(chatId);
    case 'debug':
      if (!isOwnerChat(chatId)) return sendMessage(chatId, '⛔ Диагностика доступна только администратору бота.');
      return handleDebug(chatId);
    case 'id':
      return sendMessage(chatId, '🆔 Твой chat_id: `' + chatId + '`' +
        (isOwnerChat(chatId) ? '\nТы администратор бота.' : ''));
    case 'clear':
    case 'cancel':
      clearState(chatId);
      return sendMessage(chatId, 'Отменено. Возвращаюсь в меню.', { reply_markup: mainMenuKeyboard() });
    case 'setup':
      if (!isOwnerChat(chatId)) return sendMessage(chatId, '⛔ Только для владельца.');
      return handleSetupCommand(chatId);
    case 'test':
      if (!isOwnerChat(chatId)) return sendMessage(chatId, '⛔ Только для владельца.');
      return handleSystemTest(chatId);
    default:
      return sendMessage(chatId, 'Не знаю команду /' + command + '. Вот меню:', { reply_markup: mainMenuKeyboard() });
  }
}

function startOrRunContent(chatId, type, args) {
  if (args && args.length >= 3) return runContentPipeline(chatId, type, args);
  return startTopicFlow(chatId, type);
}

function startOrRunResearch(chatId, args) {
  if (args && args.length >= 3) return runResearchPipeline(chatId, args);
  return startTopicFlow(chatId, 'research');
}

function startOrRunImages(chatId, args) {
  if (args && args.length >= 3) return runImagesPipeline(chatId, args);
  return startTopicFlow(chatId, 'images');
}

function handleState(chatId, state, data, text, msg) {
  const parts = String(state || '').split(':');

  if (parts[0] === 'topic') {
    clearState(chatId);
    if (isUrl(text)) return runContentFromUrl(chatId, parts[1], text);
    return runContentPipeline(chatId, parts[1], text);
  }

  if (state === 'topic_choice') {
    const topic = normalizeWhitespace(text);
    setState(chatId, 'topic_choice', { topic: topic });
    return sendMessage(chatId, 'Тема: «' + truncate(topic, 200, '…') + '»\n\nЧто сделать?', {
      reply_markup: topicChoiceKeyboard()
    });
  }

  if (parts[0] === 'edit') {
    clearState(chatId);
    return safeAction(chatId, 'редактирование', function () {
      return saveEditedDraft(chatId, parts[1], text);
    });
  }

  if (state === 'channel') {
    clearState(chatId);
    return setChannelFromInput(chatId, text);
  }

  if (state === 'stylefrom') {
    clearState(chatId);
    return runStyleImport(chatId, text);
  }

  if (parts[0] === 'key') {
    clearState(chatId);
    return saveKeyFromInput(chatId, parts[1], text);
  }

  if (parts[0] === 'video_prompt') {
    clearState(chatId);
    const draft = getDraftForChat(chatId, parts[1]);
    if (!draft) return sendMessage(chatId, 'Черновик не найден.');
    updateDraft(draft.id, { video_prompt: text });
    return safeAction(chatId, 'видео', function () { return startVideoForDraft(chatId, draft.id); });
  }

  clearState(chatId);
  return handleFreeText(chatId, text, msg);
}

function handleFreeText(chatId, text, msg) {
  if (isUrl(text)) return runUrlResearch(chatId, text);

  const lineCount = text.split(/\n+/).filter(function (l) { return l.trim(); }).length;
  const looksLikeProse = text.length >= 250 || (lineCount >= 3 && text.length >= 120);

  if (looksLikeProse) return saveTextAsStyle(chatId, text);

  if (!isLikelyTopic(text)) {
    return sendMessage(chatId, 'Не понял. Пришли тему короче 300 знаков или выбери действие в меню.', {
      reply_markup: mainMenuKeyboard()
    });
  }

  setState(chatId, 'topic_choice', { topic: text });
  return sendMessage(chatId, 'Тема: «' + truncate(text, 200, '…') + '»\n\nЧто сделать?', {
    reply_markup: topicChoiceKeyboard()
  });
}

function topicChoiceKeyboard() {
  return inlineKeyboard([
    [{ text: '✍️ Статья', callback_data: 'choose:article' }, { text: '📱 Пост', callback_data: 'choose:post' }],
    [{ text: '🎬 Видео', callback_data: 'choose:video' }, { text: '🔎 Исследование', callback_data: 'choose:research' }],
    [{ text: '🎨 Картинки', callback_data: 'choose:images' }],
    [{ text: '✍️ Это мой текст — сохранить стиль', callback_data: 'choose:style' }],
    [{ text: '⬅️ В меню', callback_data: 'menu:main' }]
  ]);
}

function startTopicFlow(chatId, type) {
  const prompts = {
    article: '✍️ Пришли тему статьи. Можно одним предложением или ссылкой.\n\n' +
      'Например: «Почему российские ретейлеры массово запускают собственные торговые марки».',
    post: '📱 Пришли тему поста. Можно одним предложением или ссылкой.\n\n' +
      'Например: «Три ошибки, из-за которых Telegram-канал не растёт».',
    video: '🎬 Пришли тему ролика. Сделаю сценарий, кадр-обложку и MP4 4–8 секунд.\n\n' +
      'Например: «Как выглядит утро предпринимателя, который всё успевает».',
    research: '🔎 Пришли тему исследования. Соберу факты, цифры и источники.\n\n' +
      'Например: «Рынок электромобилей в России в 2026 году».',
    images: '🎨 Пришли тему для картинок. Сделаю 2 варианта обложки.\n\n' +
      'Например: «Футуристичный офис будущего».'
  };
  setState(chatId, 'topic:' + type);
  return sendMessage(chatId, (prompts[type] || prompts.article) + '\n\n/cancel — отмена');
}

// ============================================================
// Pipelines
// ============================================================

function runContentPipeline(chatId, type, topic, options) {
  const clean = normalizeWhitespace(topic);
  if (!clean) return sendMessage(chatId, 'Пустая тема.');
  return startContentPipeline(chatId, type, clean, options || {});
}

function runContentFromUrl(chatId, type, url) {
  const pid = progressMessage(chatId, '🔗 Читаю страницу...');
  try {
    const research = researchFromUrl(chatId, url);
    progressDone(chatId, pid);
    return startContentPipeline(chatId, type, research.topic, { research: research });
  } catch (e) {
    progressDone(chatId, pid);
    sendError(chatId, 'разбор ссылки', e);
    return null;
  }
}

function runResearchPipeline(chatId, topic, options) {
  const opts = options || {};
  const pid = progressMessage(chatId, '🔎 Исследую «' + truncate(topic, 80, '…') + '»...\nИщу источники и проверяю факты.');
  try {
    const research = researchTopic(chatId, topic, { force: !!opts.force });
    progressDone(chatId, pid);
    sendMessage(chatId, '🔎 ИССЛЕДОВАНИЕ\n\n' + truncate(research.brief, 3000, '…'), {
      reply_markup: researchActionsKeyboard(research.id)
    });
    sendMessage(chatId, formatSourcesForTelegram(research.sources));
    return research;
  } catch (e) {
    progressDone(chatId, pid);
    sendError(chatId, 'исследование', e);
    return null;
  }
}

function runUrlResearch(chatId, url) {
  const pid = progressMessage(chatId, '🔗 Читаю страницу и выделяю главное...');
  try {
    const research = researchFromUrl(chatId, url);
    progressDone(chatId, pid);
    sendMessage(chatId, '🔎 ' + research.topic + '\n\n' + truncate(research.brief, 3000, '…'), {
      reply_markup: researchActionsKeyboard(research.id)
    });
    sendMessage(chatId, formatSourcesForTelegram(research.sources));
    return research;
  } catch (e) {
    progressDone(chatId, pid);
    sendError(chatId, 'разбор ссылки', e);
    return null;
  }
}

function runImagesPipeline(chatId, topic) {
  const pid = progressMessage(chatId, '🎨 Генерирую картинки по теме «' + truncate(topic, 80, '…') + '»...');
  try {
    const prompt = defaultImagePrompt(topic, topic);
    let sent = 0;
    let quotaMsg = '';
    for (let i = 0; i < 2; i++) {
      const r = pollinationsImage(prompt, {
        width: 1080,
        height: 1080,
        title: topic,
        chatId: chatId,
        save: true,
        seed: randomSeed()
      });
      if (!r.ok) {
        if (r.quota) { quotaMsg = r.error; break; }
        continue;
      }
      sendImageEntry(chatId, { fileId: r.fileId, url: r.url }, '🎨 Вариант ' + (i + 1) + (r.placeholder ? '\n(заглушка: ключ Pollinations не задан)' : ''));
      sent++;
    }
    progressDone(chatId, pid);
    if (!sent) throw new Error(quotaMsg || 'Не удалось сгенерировать ни одной картинки.');
    sendMessage(chatId, 'Готово. Хочешь ещё?', {
      reply_markup: inlineKeyboard([
        [{ text: '🔄 Ещё 2', callback_data: 'menu:images' }],
        [{ text: '✍️ Статья по теме', callback_data: 'menu:article' }],
        [{ text: '⬅️ В меню', callback_data: 'menu:main' }]
      ])
    });
  } catch (e) {
    progressDone(chatId, pid);
    sendError(chatId, 'картинки', e);
  }
}

function sendImageEntry(chatId, image, caption) {
  try {
    if (image.fileId) {
      const blob = DriveApp.getFileById(image.fileId).getBlob();
      return sendPhotoBlob(chatId, blob, caption);
    }
  } catch (e) {}
  if (image.url) return sendPhotoUrl(chatId, image.url, caption);
  return { ok: false };
}

// ============================================================
// Style
// ============================================================

function runStyleImport(chatId, input) {
  const pid = progressMessage(chatId, '📥 Читаю канал и разбираю манеру...\nЭто может занять до минуты.');
  try {
    const result = importStyleFromChannel(chatId, input, { maxPosts: 8 });
    progressDone(chatId, pid);

    if (!result.ok) {
      sendMessage(chatId, UI.WARN + ' ' + result.error);
      return result;
    }

    const lines = [
      UI.OK + ' Стиль из ' + result.channel + ' сохранён.',
      '',
      'Нашёл постов: ' + result.found,
      'Добавил новых: ' + result.imported,
      'Всего образцов: ' + result.total
    ];
    if (result.built) {
      lines.push('', '🧠 Профиль стиля собран.');
      sendMessage(chatId, lines.join('\n'));
      sendMessage(chatId, truncate(result.summary, 3000, '…'), {
        reply_markup: inlineKeyboard([
          [{ text: '👁 Полный профиль', callback_data: 'style:view' }],
          [{ text: '✍️ Написать статью', callback_data: 'menu:article' }],
          [{ text: '⬅️ В меню', callback_data: 'menu:main' }]
        ])
      });
    } else {
      if (result.error) lines.push('', UI.WARN + ' ' + result.error);
      lines.push('', 'Образцы сохранены. Собери профиль вручную: /style → «Собрать профиль».');
      sendMessage(chatId, lines.join('\n'), { reply_markup: styleMenuKeyboard(chatId) });
    }
    return result;
  } catch (e) {
    progressDone(chatId, pid);
    sendError(chatId, 'импорт стиля из канала', e);
    return null;
  }
}

function saveTextAsStyle(chatId, text) {
  const pid = progressMessage(chatId, '✍️ Разбираю стиль текста...');
  try {
    const result = analyzeStyleText(chatId, text, 'telegram');
    progressDone(chatId, pid);
    if (!result.ok) {
      sendMessage(chatId, UI.WARN + ' ' + result.error);
      return;
    }
    const details = styleAnalysisText(result.analysis);
    sendMessage(chatId, UI.OK + ' Образец стиля №' + result.count + ' сохранён.' +
      (details ? '\n\n' + details : '') +
      (result.aiOk ? '' : '\n\n' + UI.WARN + ' AI-разбор не удался, но текст сохранён.'));

    try {
      const profile = maybeBuildStyleProfile(chatId);
      if (profile.built) {
        sendMessage(chatId, '🧠 Профиль стиля обновлён.\n\n' + truncate(profile.summary, 1500, '…'), {
          reply_markup: inlineKeyboard([
            [{ text: '👁 Полный профиль', callback_data: 'style:view' }],
            [{ text: '✍️ Написать статью', callback_data: 'menu:article' }]
          ])
        });
      }
    } catch (e) {
      logError('style:profile-auto', e, chatId);
    }
  } catch (e) {
    progressDone(chatId, pid);
    sendError(chatId, 'изучение стиля', e);
  }
}

function handlePhoto(chatId, msg) {
  const photo = msg.photo && msg.photo.length ? msg.photo[msg.photo.length - 1] : null;
  const fileId = photo ? photo.file_id : (msg.document ? msg.document.file_id : '');
  if (!fileId) return sendMessage(chatId, 'Не вижу файл картинки.');

  const pid = progressMessage(chatId, '🖼 Разбираю визуальный стиль...');
  try {
    const blob = downloadTelegramFile(fileId);
    if (!blob) throw new Error('Не удалось скачать картинку из Telegram.');
    const result = analyzeStyleImage(chatId, blob, msg.caption || '', 'telegram');
    progressDone(chatId, pid);

    if (result.ok) {
      const details = styleAnalysisText(result.analysis);
      sendMessage(chatId, UI.OK + ' Картинка сохранена как образец визуального стиля.' +
        (details ? '\n\n' + details : ''));
      try {
        const profile = maybeBuildStyleProfile(chatId);
        if (profile.built) {
          sendMessage(chatId, '🧠 Профиль стиля обновлён с учётом картинки.\n\n' + truncate(profile.summary, 1200, '…'));
        }
      } catch (e) {}
    } else {
      sendMessage(chatId, UI.WARN + ' Картинку сохранил, но vision-анализ не удался.\n' +
        truncate(result.error || '', 500));
    }
  } catch (e) {
    progressDone(chatId, pid);
    sendError(chatId, 'анализ картинки', e);
  }
}

function handleDocument(chatId, msg) {
  const doc = msg.document || {};
  const mime = String(doc.mime_type || '');
  const name = String(doc.file_name || 'file');

  if (mime.indexOf('image/') === 0) return handlePhoto(chatId, msg);

  if (!/\.(txt|md|csv|json)$/i.test(name) && mime.indexOf('text/') !== 0) {
    return sendMessage(chatId, '📄 Пока читаю только .txt, .md, .csv и картинки.\n' +
      'Для .docx/.pdf скопируй текст в сообщение или сохрани как .txt.');
  }

  const pid = progressMessage(chatId, '📄 Читаю файл «' + truncate(name, 60, '…') + '»...');
  try {
    const blob = downloadTelegramFile(doc.file_id);
    if (!blob) throw new Error('Не удалось скачать файл.');
    const text = blob.getDataAsString();
    progressDone(chatId, pid);
    if (!text || text.trim().length < 120) throw new Error('Файл пустой или слишком короткий.');
    saveTextAsStyle(chatId, truncate(text, 20000, '…'));
  } catch (e) {
    progressDone(chatId, pid);
    sendError(chatId, 'чтение файла', e);
  }
}

function showStyleMenu(chatId) {
  return sendMessage(chatId, styleStatusText(chatId), { reply_markup: styleMenuKeyboard(chatId) });
}

function showStyleProfile(chatId) {
  const profile = getStyleProfile(chatId);
  if (!profile) {
    return sendMessage(chatId, styleStatusText(chatId), { reply_markup: styleMenuKeyboard(chatId) });
  }
  return sendMessage(chatId, '🧠 ПРОФИЛЬ СТИЛЯ\n\n' + truncate(profile.summary || JSON.stringify(profile.profile), 3500, '…'), {
    reply_markup: inlineKeyboard([
      [{ text: '🔄 Обновить профиль', callback_data: 'style:build' }],
      [{ text: '🧹 Очистить стиль', callback_data: 'style:clear' }],
      [{ text: '⬅️ В меню', callback_data: 'menu:main' }]
    ])
  });
}

// ============================================================
// Callbacks
// ============================================================

function handleCallback(cb) {
  const chatId = cb.message && cb.message.chat ? String(cb.message.chat.id) : '';
  if (!chatId) return;
  answerCallback(cb.id);
  const actor = cb.from ? { from: cb.from, chat: cb.message ? cb.message.chat : null } : cb.message;
  if (!ensureAccess(chatId, actor)) return;

  const data = String(cb.data || '');
  if (!data) return;
  const parts = data.split(':');
  const action = parts[0];

  if (action === 'menu') {
    const target = parts[1] || 'main';
    if (target === 'main') return showMainMenu(chatId);
    if (['article', 'post', 'video', 'research', 'images'].indexOf(target) !== -1) return startTopicFlow(chatId, target);
    if (target === 'style') return showStyleMenu(chatId);
    if (target === 'settings') return showSettings(chatId);
    if (target === 'help') return showHelp(chatId);
    if (target === 'drafts') return showDrafts(chatId);
    return showMainMenu(chatId);
  }

  if (action === 'choose') {
    const state = getState(chatId);
    const topic = state.data && state.data.topic;
    clearState(chatId);
    if (!topic) return sendMessage(chatId, 'Тема потерялась. Пришли её ещё раз.');
    if (parts[1] === 'style') return saveTextAsStyle(chatId, topic);
    if (parts[1] === 'images') return runImagesPipeline(chatId, topic);
    if (parts[1] === 'research') return runResearchPipeline(chatId, topic);
    return runContentPipeline(chatId, parts[1], topic);
  }

  if (action === 'm') {
    const kind = parts[1] === 'v' ? 'vision' : 'text';
    const idx = Number(parts[2]);
    const ids = cacheGet('model_menu_' + kind) || [];
    const modelId = ids[idx];
    if (!modelId) return sendMessage(chatId, 'Модель не найдена. Открой меню заново: /model ' + kind);
    setChatModel(chatId, kind, modelId);
    sendMessage(chatId, UI.OK + ' Модель: ' + modelLabel(modelId));
    return showSettings(chatId);
  }

  if (action === 'approve') {
    return safeAction(chatId, 'публикация', function () { return approveDraft(chatId, parts[1]); });
  }

  if (action === 'publish') {
    return safeAction(chatId, 'публикация в канал', function () { return publishDraftToChannel(chatId, parts[1]); });
  }

  if (action === 'edit') {
    const draft = getDraftForChat(chatId, parts[1]);
    if (!draft) return sendMessage(chatId, 'Черновик не найден.');
    setState(chatId, 'edit:' + draft.id);
    return sendMessage(chatId, '✏️ Пришли новый текст черновика одним сообщением.\n\n' +
      'Заголовок останется прежним. Для отмены: /cancel');
  }

  if (action === 'regen') {
    const pid = progressMessage(chatId, '🔄 Перегенерирую...');
    return safeAction(chatId, 'перегенерация', function () {
      const draft = regenerateDraft(chatId, parts[1]);
      progressDone(chatId, pid);
      return draft;
    });
  }

  if (action === 'images') {
    return safeAction(chatId, 'дополнительные картинки', function () { return moreImages(chatId, parts[1]); });
  }

  if (action === 'video') {
    const pid = progressMessage(chatId, '🎬 Запускаю видео...');
    return safeAction(chatId, 'видео', function () {
      const result = startVideoForDraft(chatId, parts[1]);
      progressDone(chatId, pid);
      return result;
    });
  }

  if (action === 'sources') {
    const draft = getDraftForChat(chatId, parts[1]);
    if (!draft) return sendMessage(chatId, 'Черновик не найден.');
    const research = draft.research_id ? getResearchForChat(chatId, draft.research_id) : null;
    return sendMessage(chatId, research ? formatSourcesForTelegram(research.sources) : 'Источники не сохранены.');
  }

  if (action === 'lang') {
    const pid = progressMessage(chatId, '🌐 Готовлю языковую версию...');
    return safeAction(chatId, 'перевод', function () {
      const draft = translateDraft(chatId, parts[1]);
      progressDone(chatId, pid);
      return draft;
    });
  }

  if (action === 'open') {
    const draft = getDraftForChat(chatId, parts[1]);
    if (!draft) return sendMessage(chatId, 'Черновик не найден.');
    return sendDraftPreview(chatId, draft);
  }

  if (action === 'research') {
    const mode = parts[1];
    const id = parts[2];
    const research = getResearchForChat(chatId, id);
    if (!research) return sendMessage(chatId, 'Исследование не найдено.');
    if (mode === 'again') return runResearchPipeline(chatId, research.topic, { force: true });
    if (['article', 'post', 'video'].indexOf(mode) !== -1) {
      return runContentPipeline(chatId, mode, research.topic, { research: research });
    }
    return showMainMenu(chatId);
  }

  if (action === 'settings') {
    const mode = parts[1];
    if (mode === 'channel') {
      setState(chatId, 'channel');
      return sendMessage(chatId, '📢 Пришли @username канала или ID -100…\n\n' +
        'Бот должен быть админом канала. Чтобы убрать канал: «убрать».');
    }
    if (mode === 'language') {
      const s = getSettings(chatId);
      const next = s.language === 'en' ? 'ru' : 'en';
      saveSettings(chatId, { language: next });
      sendMessage(chatId, '🌐 Язык по умолчанию: ' + (next === 'en' ? 'English' : 'Русский'));
      return showSettings(chatId);
    }
    if (mode === 'autopublish') {
      const s = getSettings(chatId);
      const next = s.autopublish === 'on' ? 'off' : 'on';
      saveSettings(chatId, { autopublish: next });
      sendMessage(chatId, '🚀 Автопубликация: ' + (next === 'on' ? 'включена' : 'выключена'));
      return showSettings(chatId);
    }
    if (mode === 'keys') return showKeys(chatId);
    if (mode === 'stats') return handleStats(chatId);
    if (mode === 'test') {
      if (!isOwnerChat(chatId)) return sendMessage(chatId, '⛔ Проверка системы доступна только администратору бота.');
      return handleSystemTest(chatId);
    }
    if (mode === 'clear') {
      return sendMessage(chatId, '🧹 Удалить все образцы стиля и профиль?', {
        reply_markup: confirmKeyboard('clear_style')
      });
    }
    return showSettings(chatId);
  }

  if (action === 'style') {
    const mode = parts[1];
    if (mode === 'from') {
      setState(chatId, 'stylefrom');
      return sendMessage(chatId, '📥 Пришли ссылку на публичный Telegram-канал или его @username.\n\n' +
        'Например: @nevropsy или https://t.me/nevropsy\n\n/cancel — отмена');
    }
    if (mode === 'build') {
      const pid = progressMessage(chatId, '🧠 Собираю профиль стиля...');
      return safeAction(chatId, 'сборка профиля', function () {
        const result = buildStyleProfile(chatId);
        progressDone(chatId, pid);
        if (!result.built) {
          return sendMessage(chatId, UI.WARN + ' ' + (result.error || 'Не удалось собрать профиль.'));
        }
        return sendMessage(chatId, '🧠 Профиль стиля собран.\n\n' + truncate(result.summary, 3000, '…'), {
          reply_markup: inlineKeyboard([
            [{ text: '✍️ Написать статью', callback_data: 'menu:article' }],
            [{ text: '⬅️ В меню', callback_data: 'menu:main' }]
          ])
        });
      });
    }
    if (mode === 'view') return showStyleProfile(chatId);
    if (mode === 'howtext') {
      return sendMessage(chatId, '📥 КАК ДОБАВИТЬ ТЕКСТ\n\n' +
        'Просто пришли или перешли сюда 2–3 своих текста: посты, статьи, заметки.\n' +
        'Можно отправить .txt или .md файл.\n\n' +
        'Чем больше разных текстов, тем точнее профиль. Минимум — 2–3 абзаца.');
    }
    if (mode === 'howimage') {
      return sendMessage(chatId, '🖼 КАК ДОБАВИТЬ КАРТИНКУ\n\n' +
        'Отправь свои обложки, иллюстрации или скриншоты оформления.\n' +
        'Я разберу цвета, композицию, свет и настроение, а потом буду делать обложки в похожем стиле.');
    }
    if (mode === 'clear') {
      return sendMessage(chatId, '🧹 Удалить все образцы стиля и профиль?', {
        reply_markup: confirmKeyboard('clear_style')
      });
    }
    return showStyleMenu(chatId);
  }

  if (action === 'confirm') {
    if (parts[1] === 'clear_style') {
      clearStyleData(chatId);
      return sendMessage(chatId, UI.OK + ' Стиль очищен. Пришли новые образцы, когда будешь готов.', {
        reply_markup: mainMenuKeyboard()
      });
    }
    return showMainMenu(chatId);
  }

  if (action === 'cancel') {
    clearState(chatId);
    return sendMessage(chatId, 'Отменено.', { reply_markup: mainMenuKeyboard() });
  }

  if (action === 'videojob') {
    return safeAction(chatId, 'статус видео', function () { return handleVideoJobCheck(chatId, parts[1]); });
  }

  return showMainMenu(chatId);
}

function safeAction(chatId, label, fn) {
  try {
    return fn();
  } catch (e) {
    sendError(chatId, label, e);
    return null;
  }
}

// ============================================================
// Draft actions
// ============================================================

function moreImages(chatId, draftId) {
  const draft = getDraftForChat(chatId, draftId);
  if (!draft) throw new Error('Черновик не найден.');
  const pid = progressMessage(chatId, '🖼 Генерирую ещё 2 варианта...');
  try {
    const extra = generateDraftImages(chatId, draft, { image_prompts: [] }, 2);
    if (extra.quotaError) throw new Error(extra.quotaError);
    const all = (draft.images || []).concat(extra);
    updateDraft(draftId, { images: all });
    progressDone(chatId, pid);
    if (!extra.length) throw new Error('Не удалось сгенерировать картинки.');
    extra.forEach(function (img, i) {
      sendImageEntry(chatId, img, '🖼 Вариант ' + (all.length - extra.length + i + 1));
    });
    sendMessage(chatId, 'Готово. Обложка черновика — первый вариант.', { reply_markup: draftKeyboard(getDraftForChat(chatId, draftId)) });
  } catch (e) {
    progressDone(chatId, pid);
    throw e;
  }
}

function handleVideoJobCheck(chatId, videoJobId) {
  const job = getVideoJobForChat(chatId, videoJobId);
  if (!job) return sendMessage(chatId, 'Задание не найдено.');
  if (job.status === 'DONE') return sendVideoJobResult(chatId, job.id);
  if (!job.job_id) return sendMessage(chatId, 'У задания нет ID. Запусти видео заново.');

  const st = videoProviderStatus(job.job_id, { chatId: chatId });
  if (!st.ok) return sendMessage(chatId, UI.WARN + ' Не удалось проверить статус: ' + truncate(st.error || '', 400));

  const status = String(st.status || '').toLowerCase();
  if (status === 'succeeded' || status === 'completed' || status === 'done' || status === 'success') {
    updateVideoJob(job.id, { status: 'DONE', result_url: st.resultUrl || job.result_url });
    return sendVideoJobResult(chatId, job.id);
  }
  if (status === 'failed' || status === 'error' || status === 'canceled' || status === 'cancelled') {
    updateVideoJob(job.id, { status: 'FAILED' });
    return sendMessage(chatId, UI.ERR + ' Рендер не удался.\n' + truncate(st.error || '', 500));
  }
  return sendMessage(chatId, '⏳ Ещё рендерится. Статус: ' + (st.status || 'pending') +
    '\nПроверю автоматически и пришлю MP4.');
}

// ============================================================
// Settings / keys / diagnostics
// ============================================================

function showStart(chatId) {
  const samples = countStyleSamples(chatId);
  const settings = getSettings(chatId);
  const quota = userQuotaLine(chatId);
  const ownKeys = isProUser(chatId);
  const lines = [
    '👋 Привет! Я AI Content Studio.',
    '',
    'Умею:',
    '• изучать твой стиль по текстам и картинкам;',
    '• исследовать тему в интернете;',
    '• писать посты и статьи в твоей манере;',
    '• делать обложки и короткие MP4;',
    '• публиковать в Telegram-канал по кнопке.',
    '',
    'Сейчас:',
    '• образцов стиля: ' + samples,
    '• AI-запросов сегодня: ' + quota.ai + (quota.freeMode ? ' (🎁 бесплатный режим)' : ''),
    '• картинок сегодня: ' + quota.images + (quota.freeImages ? ' (🎁 бесплатный режим)' : ''),
    '• ключи: ' + (isOwnerChat(chatId) ? 'бот (админ)' : (ownKeys ? '✅ свои' : (quota.freeMode ? '🎁 бесплатный режим без ключей' : 'общие лимиты бота'))),
    '• канал: ' + (settings.channel_id ? '✅ ' + (settings.channel_title || settings.channel_id) : 'не задан'),
    '',
    samples < 2
      ? 'Начни с 2–3 своих текстов: просто пришли их сюда. Потом выбери действие в меню.'
      : 'Выбери, что делаем:'
  ];
  return sendMessage(chatId, lines.join('\n'), { reply_markup: mainMenuKeyboard() });
}

function showMainMenu(chatId) {
  return sendMessage(chatId, 'Главное меню. Что делаем?', { reply_markup: mainMenuKeyboard() });
}

function showHelp(chatId) {
  return sendMessage(chatId, [
    '📚 КАК ПОЛЬЗОВАТЬСЯ',
    '',
    '1️⃣ СТИЛЬ',
    'Пришли 2–3 своих текста или картинки. Я разберу манеру и соберу профиль.',
    'Команда: /style',
    'Взять стиль из публичного канала: /stylefrom @username',
    '',
    '2️⃣ КЛЮЧИ',
    'Без ключей работает 🎁 бесплатный режим: AI-запросы без дневного лимита и до ' +
      APP.FREE_MODE_IMAGES_PER_DAY + ' картинок в день.',
    'Ключи нужны только для картинок/видео сверх бесплатных лимитов и для своих моделей.',
    'Можно добавить свой ключ любого провайдера:',
    '/key openrouter sk-or-… — openrouter.ai/keys',
    '/key groq gsk_… — console.groq.com/keys',
    '/key gemini AIza… — aistudio.google.com/apikey',
    '/key pollinations sk_… — enter.pollinations.ai/keys',
    'Свои ключи в бесплатном режиме используются первыми и не расходуют общий лимит.',
    '',
    'Удалить свой ключ: /key remove openrouter, groq, gemini или pollinations.',
    '',
    '3️⃣ КОНТЕНТ',
    '/article тема — статья + обложка + Telegraph',
    '/post тема — Telegram-пост + обложка',
    '/video тема — сценарий, обложка и MP4',
    '/research тема — факты и источники',
    '/images тема — 2 картинки',
    '',
    '4️⃣ ПУБЛИКАЦИЯ',
    '/channel @username — подключить канал',
    'В черновике: «✅ Опубликовать» или «📢 В канал».',
    '',
    'Ещё: /drafts, /settings, /stats, /debug, /id, /cancel.',
    'Язык: русский по умолчанию, кнопка «🌐 English» делает английскую версию.'
  ].join('\n'), { reply_markup: backToMenuKeyboard() });
}

function showSettings(chatId) {
  const s = getSettings(chatId);
  const quota = userQuotaLine(chatId);
  const lines = [
    '⚙️ НАСТРОЙКИ',
    '',
    '🧠 Текст: ' + modelLabel(s.text_model),
    '👁 Vision: ' + modelLabel(s.vision_model),
    '📢 Канал: ' + (s.channel_id ? (s.channel_title || s.channel_id) : 'не задан'),
    '🚀 Автопубликация: ' + (s.autopublish === 'on' ? 'вкл' : 'выкл'),
    '🌐 Язык: ' + (s.language === 'en' ? 'English' : 'Русский'),
    '✍️ Образцов стиля: ' + countStyleSamples(chatId),
    '🎁 Бесплатный режим: ' + (quota.freeMode ? 'вкл — без ключей' : 'выкл'),
    '🔑 OpenRouter: ' + keySourceLabel(chatId, 'openrouter'),
    '🔑 Groq: ' + keySourceLabel(chatId, 'groq'),
    '🔑 Gemini: ' + keySourceLabel(chatId, 'gemini'),
    '🔑 Pollinations: ' + keySourceLabel(chatId, 'pollinations'),
    '📊 AI сегодня: ' + quota.ai,
    '🖼 Картинки сегодня: ' + quota.images
  ];
  return sendMessage(chatId, lines.join('\n'), { reply_markup: settingsKeyboard(chatId) });
}

function showDrafts(chatId) {
  const drafts = listDrafts(chatId, 6);
  if (!drafts.length) {
    return sendMessage(chatId, '📚 Черновиков пока нет. Создай первый:', { reply_markup: mainMenuKeyboard() });
  }
  const rows = drafts.map(function (d) {
    return [{
      text: truncate(draftTypeName(d.type) + ' · ' + d.title, 55, '…'),
      callback_data: 'open:' + d.id
    }];
  });
  rows.push([{ text: '⬅️ В меню', callback_data: 'menu:main' }]);
  return sendMessage(chatId, '📚 Последние черновики:', { reply_markup: inlineKeyboard(rows) });
}

function showKeys(chatId) {
  const orInfo = keyInfo(chatId, 'openrouter');
  const pollInfo = keyInfo(chatId, 'pollinations');
  const quota = userQuotaLine(chatId);
  const free = freeProviderStatus(chatId);
  const personal = quota.personal || [];
  const lines = [
    '🔑 КЛЮЧИ',
    '',
    'Свои ключи (хранятся только для тебя):',
    '• OpenRouter: ' + keySourceLabel(chatId, 'openrouter'),
    '• Groq: ' + keySourceLabel(chatId, 'groq'),
    '• Gemini: ' + keySourceLabel(chatId, 'gemini'),
    '• Pollinations: ' + keySourceLabel(chatId, 'pollinations'),
    '',
    personal.length
      ? '✅ Свои ключи: ' + personal.map(function (p) { return PROVIDER_LABELS[p] || p; }).join(', ') +
        '\nВ бесплатном режиме они используются первыми и не расходуют общий лимит.'
      : 'Своих ключей нет — работает бесплатный режим.',
    '',
    '🎁 Бесплатный режим: ' + (free.enabled ? 'включён — ключи не обязательны' : 'выключен'),
    '• Groq: ' + (free.providers.groq.configured ? '✅' : '—') + (free.providers.groq.personal ? ' (твой ключ)' : ''),
    '• Gemini: ' + (free.providers.gemini.configured ? '✅' : '—') + (free.providers.gemini.personal ? ' (твой ключ)' : ''),
    '• Pollinations: ' + (free.providers.pollinations.configured ? '✅' : '—') + (free.providers.pollinations.personal ? ' (твой ключ)' : ''),
    '• Картинки в бесплатном режиме: до ' + APP.FREE_MODE_IMAGES_PER_DAY + ' в день',
    '',
    '📊 AI сегодня: ' + quota.ai,
    '🖼 Картинки сегодня: ' + quota.images
  ];

  if (pollInfo.source === 'user' || pollInfo.source === 'owner') {
    const bal = pollinationsBalance(pollInfo.key);
    if (bal.ok) lines.push('Баланс Pollinations: ' + bal.balanceText);
    else lines.push('Баланс Pollinations: не удалось проверить (' + (bal.error || '') + ')');
  } else if (pollInfo.source === 'shared') {
    lines.push('', 'Используется общий ключ бота. Свои ключи дают больше лимитов.');
  }

  if (orInfo.source === 'user' || orInfo.source === 'owner') {
    const info = getOpenRouterKeyInfo(orInfo.key);
    if (info.ok) {
      const freeOr = info.data.free_model_daily_requests || {};
      lines.push('OpenRouter free: ' + (freeOr.used || 0) + ' / ' + (freeOr.limit || '?') +
        (freeOr.remaining !== undefined ? ' (осталось ' + freeOr.remaining + ')' : ''));
    }
  }

  lines.push('', 'Добавить или заменить свой ключ:');
  lines.push('/key openrouter sk-or-…');
  lines.push('/key groq gsk_…');
  lines.push('/key gemini AIza…');
  lines.push('/key pollinations sk_…');
  lines.push('', 'Удалить свой ключ:');
  lines.push('/key remove openrouter · /key remove groq · /key remove gemini · /key remove pollinations');
  lines.push('', '⚠️ Удаляй сообщения с ключами из чата вручную.');
  return sendMessage(chatId, lines.join('\n'), { reply_markup: backToMenuKeyboard() });
}

function handleKeyCommand(chatId, args) {
  const raw = String(args || '').trim();
  const remove = raw.match(/^remove\s+(openrouter|pollinations|groq|gemini)$/i);
  if (remove) {
    const provider = remove[1].toLowerCase();
    clearUserKey(chatId, provider);
    return sendMessage(chatId, UI.OK + ' Свой ключ ' + (PROVIDER_LABELS[provider] || provider) +
      ' удалён. Бот снова использует общий ключ и общие лимиты.');
  }
  const m = raw.match(/^(openrouter|pollinations|groq|gemini)\s+(\S+)/i);
  if (!m) {
    return sendMessage(chatId, 'Формат: /key openrouter sk-or-…, /key groq gsk_…, /key gemini AIza… или /key pollinations sk_…\n' +
      'Удалить: /key remove openrouter|groq|gemini|pollinations');
  }
  return saveKeyFromInput(chatId, m[1].toLowerCase(), m[2]);
}

function saveKeyFromInput(chatId, provider, key) {
  const value = String(key || '').trim();
  if (provider === 'pollinations') {
    if (!/^sk_/.test(value)) {
      setState(chatId, 'key:pollinations');
      return sendMessage(chatId, 'Ключ Pollinations должен начинаться с sk_. Пришли его ещё раз или /cancel.');
    }
    setUserKey(chatId, 'pollinations', value);
    logEvent('INFO', 'key:user', 'Пользователь сохранил свой ключ Pollinations', chatId);
    const bal = pollinationsBalance(value);
    return sendMessage(chatId, UI.OK + ' Твой ключ Pollinations сохранён.' +
      (bal.ok ? '\nБаланс: ' + bal.balanceText : '\nБаланс проверить не удалось: ' + (bal.error || '')) +
      '\n\nТеперь лимиты картинок выше и не зависят от других пользователей.' +
      '\n⚠️ Удали сообщение с ключом из чата вручную.');
  }

  if (provider === 'groq') {
    const test = groqText([{ role: 'user', content: 'Say OK only.' }], {
      apiKey: value,
      maxTokens: 64,
      temperature: 0
    });
    if (!test.ok && /401|403|invalid|unauthorized|incorrect/i.test(String(test.error || ''))) {
      setState(chatId, 'key:groq');
      return sendMessage(chatId, UI.ERR + ' Groq отклонил ключ. Проверь его и пришли ещё раз или /cancel.\n' +
        'Ключ создаётся на console.groq.com/keys.');
    }
    setUserKey(chatId, 'groq', value);
    logEvent('INFO', 'key:user', 'Пользователь сохранил свой ключ Groq', chatId);
    return sendMessage(chatId, UI.OK + ' Твой ключ Groq сохранён.' +
      (test.ok ? '\nПроверка: ' + test.model + ' отвечает.' : '\nПроверить сейчас не удалось: ' + truncate(test.error || '', 160)) +
      '\n\nТеперь он используется первым в бесплатном режиме и не расходует общий лимит.' +
      '\n⚠️ Удали сообщение с ключом из чата вручную.');
  }

  if (provider === 'gemini') {
    const test = geminiText([{ role: 'user', content: 'Say OK only.' }], {
      apiKey: value,
      maxTokens: 64,
      temperature: 0
    });
    if (!test.ok && /400|401|403|API key not valid|API_KEY_INVALID|invalid/i.test(String(test.error || ''))) {
      setState(chatId, 'key:gemini');
      return sendMessage(chatId, UI.ERR + ' Gemini отклонил ключ. Проверь его и пришли ещё раз или /cancel.\n' +
        'Ключ создаётся на aistudio.google.com/apikey.');
    }
    setUserKey(chatId, 'gemini', value);
    logEvent('INFO', 'key:user', 'Пользователь сохранил свой ключ Gemini', chatId);
    return sendMessage(chatId, UI.OK + ' Твой ключ Gemini сохранён.' +
      (test.ok ? '\nПроверка: ' + test.model + ' отвечает.' : '\nПроверить сейчас не удалось: ' + truncate(test.error || '', 160)) +
      '\n\nТеперь он используется первым в бесплатном режиме и не расходует общий лимит.' +
      '\n⚠️ Удали сообщение с ключом из чата вручную.');
  }

  if (provider === 'openrouter') {
    if (!/^sk-or-/.test(value)) {
      setState(chatId, 'key:openrouter');
      return sendMessage(chatId, 'Ключ OpenRouter должен начинаться с sk-or-. Пришли его ещё раз или /cancel.');
    }
    const info = getOpenRouterKeyInfo(value);
    if (!info.ok && /HTTP (401|403)/.test(String(info.error || ''))) {
      setState(chatId, 'key:openrouter');
      return sendMessage(chatId, UI.ERR + ' OpenRouter отклонил ключ. Проверь его и пришли ещё раз или /cancel.');
    }
    setUserKey(chatId, 'openrouter', value);
    logEvent('INFO', 'key:user', 'Пользователь сохранил свой ключ OpenRouter', chatId);
    let extra = '';
    if (info.ok) {
      const free = info.data.free_model_daily_requests || {};
      extra = '\nЛимит: ' + (free.used || 0) + ' / ' + (free.limit || '?') + ' бесплатных запросов сегодня.';
    }
    return sendMessage(chatId, UI.OK + ' Твой ключ OpenRouter сохранён.' + extra +
      '\n\nТеперь AI-лимиты выше и не зависят от других пользователей.' +
      '\n⚠️ Удали сообщение с ключом из чата вручную.');
  }

  return sendMessage(chatId, 'Неизвестный провайдер. Используй openrouter, groq, gemini или pollinations.');
}

function connectChannelForChat(chatId, input) {
  const raw = normalizeWhitespace(input);
  if (/^(убрать|нет|off|0|-)$/i.test(raw)) {
    saveSettings(chatId, { channel_id: '', channel_title: '' });
    return { ok: true, disconnected: true };
  }

  if (!/^@[A-Za-z0-9_]{4,}$/.test(raw) && !/^-100\d{6,}$/.test(raw)) {
    return {
      ok: false,
      error: 'format',
      message: 'Нужен @username канала или числовой ID вида -100…'
    };
  }

  const info = getChatInfo(raw);
  if (!info.ok || !info.result) {
    return {
      ok: false,
      error: 'not_found',
      message: 'Не нашёл канал: ' + truncate(info.description || raw, 300)
    };
  }

  const me = getMe();
  const member = me.ok ? getChatMember(info.result.id, me.result.id) : { ok: false };
  const status = member.ok && member.result ? String(member.result.status) : '';
  if (['administrator', 'creator'].indexOf(status) === -1) {
    return {
      ok: false,
      error: 'not_admin',
      message: 'Бот не админ канала «' + (info.result.title || raw) + '».',
      bot_username: me.ok && me.result ? me.result.username : ''
    };
  }

  const channelTitle = info.result.username ? '@' + info.result.username : (info.result.title || raw);
  saveSettings(chatId, {
    channel_id: String(info.result.id),
    channel_title: channelTitle
  });
  return {
    ok: true,
    channel_id: String(info.result.id),
    channel_title: channelTitle,
    title: info.result.title || raw,
    username: info.result.username || ''
  };
}

function setChannelFromInput(chatId, input) {
  const result = connectChannelForChat(chatId, input);
  if (!result.ok) {
    setState(chatId, 'channel');
    if (result.error === 'format') {
      return sendMessage(chatId, result.message + '\n' +
        'Например: @my_channel\n\nЧтобы отменить: /cancel');
    }
    if (result.error === 'not_found') {
      return sendMessage(chatId, UI.ERR + ' ' + result.message +
        '\n\nПроверь username и пришли ещё раз. Или /cancel.');
    }
    if (result.error === 'not_admin') {
      return sendMessage(chatId, UI.WARN + ' ' + result.message + '\n\n' +
        'Добавь @' + (result.bot_username || 'бота') + ' в администраторы с правом публикации и пришли канал ещё раз.');
    }
    return sendMessage(chatId, UI.ERR + ' ' + (result.message || 'Не удалось подключить канал.'));
  }

  if (result.disconnected) {
    return sendMessage(chatId, UI.OK + ' Канал отключён.');
  }

  return sendMessage(chatId, UI.OK + ' Канал подключён: ' + result.title +
    (result.username ? '\nhttps://t.me/' + result.username : '') +
    '\n\nТеперь в черновиках будет кнопка «📢 В канал».');
}

function handleStats(chatId) {
  const drafts = readTable(SHEETS.DRAFTS).filter(function (r) { return String(r.chat_id) === String(chatId); });
  const published = readTable(SHEETS.PUBLISHED).filter(function (r) { return String(r.chat_id) === String(chatId); });
  const usage = readTable(SHEETS.USAGE).filter(function (r) { return String(r.chat_id) === String(chatId); });
  const totalAi = usage.filter(function (r) {
    const action = String(r.action || '');
    return action !== 'image' && action !== 'video' && action !== 'tts';
  }).length;
  const quota = userQuotaLine(chatId);
  const lines = [
    '📊 СТАТИСТИКА',
    '',
    'Черновиков: ' + drafts.length,
    'Опубликовано: ' + published.length,
    'Образцов стиля: ' + countStyleSamples(chatId),
    'AI-запросов сегодня: ' + quota.ai,
    'Картинок сегодня: ' + quota.images,
    'Всего AI-запросов: ' + totalAi,
    '',
    'OpenRouter: ' + keySourceLabel(chatId, 'openrouter'),
    'Groq: ' + keySourceLabel(chatId, 'groq'),
    'Gemini: ' + keySourceLabel(chatId, 'gemini'),
    'Pollinations: ' + keySourceLabel(chatId, 'pollinations')
  ];
  if (!quota.pro) lines.push('', 'Свой ключ любого провайдера повышает лимит: /key openrouter, groq, gemini или pollinations.');
  return sendMessage(chatId, lines.join('\n'), { reply_markup: backToMenuKeyboard() });
}

function handleDebug(chatId) {
  const lines = ['🛠 ДИАГНОСТИКА', '', 'Версия: ' + APP.VERSION];
  const totals = todayTotals();
  const shared = sharedQuotaSummary();
  lines.push('Пользователей: ' + userCount());
  lines.push('Сегодня: AI ' + totals.ai + ', картинок ' + totals.images);
  lines.push('Общий лимит OpenRouter: ' + shared.openrouter);
  lines.push('Общий лимит AI: ' + shared.ai);
  lines.push('Бесплатный режим: ' + shared.free);
  lines.push('Общий лимит картинок: ' + shared.images);
  try {
    const me = getMe();
    lines.push('Бот: ' + (me.ok ? '@' + me.result.username : '❌ ' + (me.description || '')));
    const wh = getWebhookInfo();
    if (wh.ok) {
      lines.push('Webhook: ' + (wh.result.url || '❌ не установлен'));
      lines.push('Pending: ' + (wh.result.pending_update_count || 0));
      if (wh.result.last_error_message) lines.push('Ошибка webhook: ' + truncate(wh.result.last_error_message, 200));
    }
  } catch (e) {
    lines.push('Telegram: ❌ ' + truncate(String(e.message || e), 200));
  }

  lines.push('', aiStatusReport());
  lines.push('', 'Владелец: ' + (prop('OWNER_CHAT_ID') || 'не назначен'));
  lines.push('Deploy URL: ' + (prop('WEBAPP_URL') || 'не сохранён'));
  lines.push('Стиль: ' + countStyleSamples(chatId) + ' образцов');
  lines.push('Очередь: ' + pendingQueueRows(50).length + ' в ожидании');
  const jobs = listVideoJobs();
  lines.push('Видео-заданий: ' + jobs.length + ' (в работе: ' + jobs.filter(function (j) { return j.status === 'PENDING' || j.status === 'RUNNING'; }).length + ')');

  try {
    const logs = readTable(SHEETS.LOGS).filter(function (r) { return String(r.level) === 'ERROR'; });
    if (logs.length) {
      lines.push('', 'Последние ошибки:');
      logs.slice(-3).forEach(function (r) {
        lines.push('• ' + truncate(String(r.action || '') + ': ' + String(r.message || ''), 180));
      });
    }
  } catch (e) {}

  return sendMessage(chatId, lines.join('\n'), { reply_markup: backToMenuKeyboard() });
}

function handleSystemTest(chatId) {
  const pid = progressMessage(chatId, '🔄 Проверяю систему...');
  const lines = [aiStatusReport()];
  try {
    const wh = getWebhookInfo();
    lines.push('Webhook: ' + (wh.ok && wh.result.url ? '✅ ' + wh.result.url : '❌ не установлен'));
  } catch (e) {
    lines.push('Webhook: ❌ ' + truncate(String(e.message || e), 120));
  }
  lines.push('Стиль: ' + countStyleSamples(chatId) + ' образцов');
  lines.push('Очередь: ' + pendingQueueRows(50).length);
  try {
    const answer = aiText(chatId, 'Ответь одним словом: работает', { maxTokens: 30, temperature: 0, action: 'self-test' });
    lines.push('AI: ✅ ' + truncate(answer, 60));
  } catch (e) {
    lines.push('AI: ❌ ' + truncate(String(e.message || e), 200));
  }
  progressDone(chatId, pid);
  return sendMessage(chatId, lines.join('\n'), { reply_markup: backToMenuKeyboard() });
}

function handleSetupCommand(chatId) {
  try {
    const result = setupAll();
    return sendMessage(chatId, UI.OK + ' Система настроена.\n\n' + truncate(JSON.stringify(result, null, 2), 2500, '…'));
  } catch (e) {
    return sendError(chatId, 'setup', e);
  }
}

// ============================================================
// Progress helpers
// ============================================================

function progressMessage(chatId, text) {
  const r = sendMessage(chatId, text);
  return r && r.ok && r.result ? r.result.message_id : 0;
}

function progressEdit(chatId, messageId, text) {
  if (!messageId) return;
  try { editMessage(chatId, messageId, text); } catch (e) {}
}

function progressDone(chatId, messageId) {
  if (!messageId) return;
  try { deleteMessage(chatId, messageId); } catch (e) {}
}
