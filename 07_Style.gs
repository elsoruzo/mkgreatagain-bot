// ============================================================
// Style learning: texts, images, profile
// ============================================================

function analyzeStyleText(chatId, text, source) {
  const clean = normalizeWhitespace(text);
  if (clean.length < 120) {
    return { ok: false, error: 'Текст слишком короткий. Пришли хотя бы 2–3 абзаца (от 120 символов).' };
  }

  const prompt = 'Проанализируй этот текст как редактор. Опиши авторский стиль так, ' +
    'чтобы другой автор смог написать новый текст в этом же стиле, но на другую тему.\n\n' +
    'Не пересказывай содержание. Фиксируй манеру: ритм, длину фраз, лексику, структуру, ' +
    'как автор начинает и заканчивает, что делает текст живым, чего избегает.\n\n' +
    'Верни JSON:\n' +
    '{\n' +
    '  "voice": "кто говорит и с какой позиции",\n' +
    '  "tone": ["3-6 прилагательных"],\n' +
    '  "rhythm": "как чередуются короткие и длинные фразы",\n' +
    '  "sentence_length": "средняя длина и разброс",\n' +
    '  "paragraphs": "как автор строит абзацы",\n' +
    '  "vocabulary": ["8-15 характерных слов и выражений"],\n' +
    '  "structure": "как разворачивается мысль",\n' +
    '  "openings": ["2-4 типичных зачина"],\n' +
    '  "closings": ["2-4 типичных финала"],\n' +
    '  "humor": "есть ли ирония, сарказм, самоирония",\n' +
    '  "punctuation": "тире, многоточия, скобки, восклицания",\n' +
    '  "favorite_devices": ["5-8 приёмов"],\n' +
    '  "avoid": ["что автор не делает"],\n' +
    '  "summary": "6-10 предложений: подробная инструкция по стилю"\n' +
    '}\n\n' +
    'ТЕКСТ АВТОРА:\n' + truncate(clean, 16000, '…');

  const result = aiJson(chatId, prompt, {
    system: 'Ты — литературный редактор и стилист. Ты описываешь стиль точно, без общих слов.',
    maxTokens: 3600,
    temperature: 0.3,
    action: 'style-text'
  });

  let analysis = result.ok ? result.data : null;
  if (!analysis) {
    analysis = {
      voice: 'авторский голос не определён',
      tone: [],
      summary: 'AI-анализ не удался. Текст сохранён как образец, профиль можно собрать позже.',
      error: result.error || ''
    };
  }

  const sample = addStyleSample(chatId, 'text', clean, '', JSON.stringify(analysis), source || 'telegram');
  return {
    ok: true,
    sample: sample,
    analysis: analysis,
    aiOk: !!result.ok,
    count: countStyleSamples(chatId)
  };
}

function analyzeStyleImage(chatId, blob, caption, source) {
  if (!blob) return { ok: false, error: 'Пустой файл изображения.' };
  const size = blob.getBytes().length;
  if (size > 8 * 1024 * 1024) {
    return { ok: false, error: 'Картинка больше 8 МБ. Пришли версию поменьше.' };
  }

  let saved = null;
  try { saved = saveBlobToDrive(blob, 'style_' + Date.now() + '.jpg', 'images'); } catch (e) {}

  let visionUrl = '';
  try {
    if (size <= 4 * 1024 * 1024) {
      visionUrl = blobToDataUrl(blob);
    } else if (saved && saved.fileId) {
      visionUrl = publicDriveImageUrl(saved.fileId);
    }
  } catch (e) {}

  if (!visionUrl) {
    return { ok: false, error: 'Не удалось подготовить картинку для анализа.' };
  }

  const prompt = 'Опиши визуальный стиль этого изображения как арт-директор. ' +
    'Нужно, чтобы другой дизайнер смог повторить похожую обложку для статьи.\n\n' +
    'Верни JSON:\n' +
    '{\n' +
    '  "subject": "что изображено",\n' +
    '  "composition": "композиция, план, точка съёмки",\n' +
    '  "colors": ["5-8 цветов и оттенков"],\n' +
    '  "lighting": "свет и тени",\n' +
    '  "texture": "фактуры, плёнка, шум, глянец",\n' +
    '  "typography": "есть ли текст и как оформлен",\n' +
    '  "mood": "настроение",\n' +
    '  "recurring_elements": ["повторяющиеся детали"],\n' +
    '  "prompt_to_replicate": "подробный промпт на английском для генерации похожего изображения"\n' +
    '}\n\n' +
    (caption ? 'ПОДПИСЬ АВТОРА: ' + truncate(caption, 500, '…') : '');

  const result = aiVisionJson(chatId, prompt, visionUrl, {
    maxTokens: 2400,
    temperature: 0.25,
    action: 'style-image'
  });

  const analysis = result.ok ? result.data : {
    note: 'vision-анализ не удался',
    error: result.error || ''
  };

  const sample = addStyleSample(
    chatId,
    'image',
    caption || '',
    saved ? saved.url : '',
    JSON.stringify(analysis),
    source || 'telegram'
  );

  return {
    ok: !!result.ok,
    sample: sample,
    analysis: analysis,
    error: result.ok ? '' : (result.error || 'vision-анализ не удался'),
    count: countStyleSamples(chatId)
  };
}

function blobToDataUrl(blob) {
  const bytes = blob.getBytes();
  if (bytes.length > 4 * 1024 * 1024) throw new Error('too large for data url');
  const type = blob.getContentType() || 'image/jpeg';
  return 'data:' + type + ';base64,' + Utilities.base64Encode(bytes);
}

function publicDriveImageUrl(fileId) {
  try {
    const file = DriveApp.getFileById(fileId);
    try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) {}
    return 'https://drive.google.com/thumbnail?id=' + fileId + '&sz=w1600';
  } catch (e) {
    return '';
  }
}

function maybeBuildStyleProfile(chatId) {
  const count = countStyleSamples(chatId);
  if (count < 2) return { built: false, reason: 'Мало образцов (нужно минимум 2).' };

  const current = getStyleProfile(chatId);
  const ageDays = current ? (Date.now() - new Date(current.updated_at).getTime()) / 86400000 : 999;
  const grown = current ? count >= Number(current.samples_count || 0) + 3 : false;
  if (current && ageDays < APP.STYLE_PROFILE_TTL_DAYS && !grown) {
    return { built: false, reason: 'Профиль ещё актуален.', profile: current };
  }

  const result = buildStyleProfile(chatId);
  return result;
}

function buildStyleProfile(chatId) {
  const samples = getStyleSamples(chatId);
  const texts = samples.filter(function (s) { return s.kind !== 'image' && s.text; });
  const images = samples.filter(function (s) { return s.kind === 'image' && s.analysis; });
  if (!texts.length && !images.length) {
    return { built: false, error: 'Нет образцов стиля. Пришли текст или картинку.' };
  }

  let material = '';
  texts.slice(-8).forEach(function (s, i) {
    let analysis = '';
    try {
      const a = JSON.parse(s.analysis || '{}');
      analysis = a.summary || a.voice || '';
    } catch (e) {}
    material += '\n\n[ТЕКСТ ' + (i + 1) + ']' +
      (analysis ? '\nРазбор: ' + truncate(analysis, 700, '…') : '') +
      '\n' + truncate(s.text, 1800, '…');
  });
  images.slice(-4).forEach(function (s, i) {
    material += '\n\n[КАРТИНКА ' + (i + 1) + ']\n' + truncate(s.analysis, 1000, '…');
  });
  material = truncate(material, APP.MAX_STYLE_CHARS, '…');

  const prompt = 'Ниже несколько текстов и разборов изображений одного автора. ' +
    'Собери единый профиль авторского стиля. Это инструкция для AI, который будет писать новые тексты от имени автора.\n\n' +
    'Верни JSON:\n' +
    '{\n' +
    '  "voice": "кто говорит, от какого лица, с какой позиции",\n' +
    '  "tone": ["5-8 характеристик"],\n' +
    '  "rhythm": "ритм и длина фраз",\n' +
    '  "paragraphs": "как строятся абзацы",\n' +
    '  "vocabulary": ["10-20 характерных слов и выражений"],\n' +
    '  "structure": "типичная драматургия текста",\n' +
    '  "openings": ["3-5 типичных зачинов"],\n' +
    '  "closings": ["3-5 типичных финалов"],\n' +
    '  "humor": "ирония, сарказм, самоирония",\n' +
    '  "punctuation": "особенности пунктуации",\n' +
    '  "favorite_devices": ["5-10 приёмов"],\n' +
    '  "avoid": ["чего автор избегает"],\n' +
    '  "visual_style": "как выглядят его картинки и обложки",\n' +
    '  "summary": "10-14 предложений: подробная инструкция по стилю"\n' +
    '}\n\n' +
    'МАТЕРИАЛЫ АВТОРА:\n' + material;

  const result = aiJson(chatId, prompt, {
    system: 'Ты — литературный редактор. Ты обобщаешь стиль автора и не добавляешь свои вкусы.',
    maxTokens: 4200,
    temperature: 0.25,
    action: 'style-profile'
  });

  if (!result.ok || !result.data) {
    return { built: false, error: result.error || 'Не удалось собрать профиль.' };
  }

  const profile = result.data;
  const summary = String(profile.summary || '').trim() || JSON.stringify(profile);
  saveStyleProfile(chatId, profile, summary, samples.length);

  return { built: true, profile: profile, summary: summary };
}

// ============================================================
// Import style from a public Telegram channel
// ============================================================

function normalizeChannelName(input) {
  let value = String(input || '').trim();
  value = value.replace(/^https?:\/\//i, '').replace(/^t\.me\//i, '').replace(/^@/, '');
  value = value.split(/[/?#]/)[0];
  if (!/^[A-Za-z0-9_]{4,64}$/.test(value)) return '';
  return value;
}

function htmlToPlainText(html) {
  let text = String(html || '');
  text = text.replace(/<br\s*\/?>/gi, '\n');
  text = text.replace(/<\/p>/gi, '\n\n');
  text = text.replace(/<a\b[^>]*>/gi, '');
  text = text.replace(/<\/a>/gi, '');
  text = text.replace(/<[^>]+>/g, '');
  text = text
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, function (m, code) {
      try { return String.fromCharCode(Number(code)); } catch (e) { return m; }
    });
  return text.replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

function fetchChannelPosts(channel, maxPosts) {
  const url = 'https://t.me/s/' + channel;
  const res = httpFetch(url, {
    retries: 1,
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AI-Content-Studio/5.0)' }
  });
  if (!res || res.getResponseCode() !== 200) {
    throw new Error('Не удалось открыть канал @' + channel + ' (HTTP ' + (res ? res.getResponseCode() : '?') + ').');
  }

  const html = res.getContentText();
  const marker = 'data-post="' + channel + '/';
  const chunks = html.split(marker);
  const posts = [];
  for (let i = 1; i < chunks.length; i++) {
    const chunk = chunks[i];
    const idMatch = chunk.match(/^(\d+)"/);
    const textMatch = chunk.match(/<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/);
    if (!textMatch) continue;

    let text = htmlToPlainText(textMatch[1]);
    // Remove trailing hashtag rows, they are navigation noise.
    text = text.replace(/(\n?#[^\s#]+)+\s*$/g, '').trim();
    if (text.length < 350) continue;

    posts.push({
      id: idMatch ? idMatch[1] : '',
      text: text
    });
  }

  posts.sort(function (a, b) { return Number(a.id) - Number(b.id); });
  const limit = Math.max(1, Math.min(maxPosts || 8, 20));
  return posts.slice(-limit);
}

function importStyleFromChannel(chatId, channelInput, options) {
  const opts = options || {};
  const channel = normalizeChannelName(channelInput);
  if (!channel) {
    return { ok: false, error: 'Нужен публичный канал вида @nevropsy или https://t.me/nevropsy.' };
  }

  const posts = fetchChannelPosts(channel, opts.maxPosts || 8);
  if (!posts.length) {
    return { ok: false, error: 'В канале @' + channel + ' не нашлось текстовых постов. Возможно, он закрыт или состоит из картинок.' };
  }

  const existing = getStyleSamples(chatId).map(function (s) {
    return normalizeWhitespace(s.text).slice(0, 160);
  });
  const seen = {};
  existing.forEach(function (t) { seen[t] = true; });

  let imported = 0;
  posts.forEach(function (post) {
    const key = normalizeWhitespace(post.text).slice(0, 160);
    if (seen[key]) return;
    seen[key] = true;
    addStyleSample(
      chatId,
      'text',
      truncate(post.text, 12000, '…'),
      '',
      '',
      'channel:@' + channel + '/' + post.id
    );
    imported++;
  });

  const profile = buildStyleProfile(chatId);
  return {
    ok: true,
    channel: '@' + channel,
    found: posts.length,
    imported: imported,
    total: countStyleSamples(chatId),
    built: !!profile.built,
    error: profile.error || '',
    summary: profile.summary || '',
    profile: profile.profile || null
  };
}

function styleStatusText(chatId) {
  const samples = getStyleSamples(chatId);
  const textCount = samples.filter(function (s) { return s.kind !== 'image' && s.text; }).length;
  const imageCount = samples.filter(function (s) { return s.kind === 'image'; }).length;
  const profile = getStyleProfile(chatId);
  const lines = ['✍️ ТВОЙ СТИЛЬ', ''];
  lines.push('Образцов: ' + samples.length + ' (текстов: ' + textCount + ', картинок: ' + imageCount + ')');
  if (profile) {
    lines.push('Профиль: собран ' + formatDateShort(profile.updated_at));
    if (profile.summary) lines.push('', truncate(profile.summary, 900, '…'));
  } else if (samples.length) {
    lines.push('Профиль: ещё не собран — нажми «Собрать профиль».');
  } else {
    lines.push('', 'Пока пусто. Пришли 2–3 своих текста (посты, статьи, заметки) — я разберу манеру.');
    lines.push('Можно переслать сюда сообщения из другого канала или отправить .txt файл.');
    lines.push('Картинки тоже полезны: я разберу визуальный стиль обложек.');
  }
  return lines.join('\n');
}

function formatDateShort(value) {
  try {
    return Utilities.formatDate(new Date(value), Session.getScriptTimeZone(), 'dd.MM.yyyy HH:mm');
  } catch (e) {
    return String(value || '');
  }
}

function styleMenuKeyboard(chatId) {
  const count = countStyleSamples(chatId);
  const rows = [
    [{ text: '📥 Импорт из канала', callback_data: 'style:from' }],
    [{ text: '📥 Как добавить текст', callback_data: 'style:howtext' }],
    [{ text: '🖼 Как добавить картинку', callback_data: 'style:howimage' }],
    [{ text: '🧠 Собрать профиль', callback_data: 'style:build' }, { text: '👁 Посмотреть', callback_data: 'style:view' }]
  ];
  if (count) rows.push([{ text: '🧹 Очистить стиль', callback_data: 'style:clear' }]);
  rows.push([{ text: '⬅️ В меню', callback_data: 'menu:main' }]);
  return inlineKeyboard(rows);
}

function styleAnalysisText(analysis) {
  if (!analysis) return '';
  const lines = [];
  if (analysis.voice) lines.push('Голос: ' + analysis.voice);
  if (analysis.tone && analysis.tone.length) lines.push('Тон: ' + analysis.tone.join(', '));
  if (analysis.rhythm) lines.push('Ритм: ' + analysis.rhythm);
  if (analysis.structure) lines.push('Структура: ' + analysis.structure);
  if (analysis.visual_style) lines.push('Визуал: ' + analysis.visual_style);
  if (analysis.mood) lines.push('Настроение: ' + analysis.mood);
  return truncate(lines.join('\n'), 900, '…');
}

// ============================================================
// Style isolation diagnostics
// ============================================================

function styleIsolationReport() {
  const samples = readTable(SHEETS.STYLE_SAMPLES);
  const profiles = readTable(SHEETS.STYLE_PROFILE);
  const users = {};
  const issues = [];
  const seenProfiles = {};

  function ensure(chatId) {
    const key = String(chatId || '');
    if (!users[key]) {
      users[key] = {
        chat_id: key,
        text_samples: 0,
        image_samples: 0,
        profiles: 0,
        profile_updated_at: '',
        sample_ids: []
      };
    }
    return users[key];
  }

  samples.forEach(function (r) {
    const chat = String(r.chat_id || '');
    if (!chat) {
      issues.push('StyleSamples row ' + r._row + ' has no chat_id');
      return;
    }
    const user = ensure(chat);
    if (String(r.kind) === 'image') user.image_samples++;
    else user.text_samples++;
    if (r.id) user.sample_ids.push(String(r.id));
  });

  profiles.forEach(function (r) {
    const chat = String(r.chat_id || '');
    if (!chat) {
      issues.push('StyleProfile row ' + r._row + ' has no chat_id');
      return;
    }
    const user = ensure(chat);
    user.profiles++;
    user.profile_updated_at = String(r.updated_at || '');
    if (seenProfiles[chat]) issues.push('Duplicate StyleProfile rows for chat ' + chat);
    seenProfiles[chat] = true;
  });

  Object.keys(users).forEach(function (chat) {
    const user = users[chat];
    if (user.profiles > 1) {
      issues.push('Chat ' + chat + ' has ' + user.profiles + ' style profiles');
    }
  });

  return {
    ok: issues.length === 0,
    users: Object.keys(users).sort().map(function (chat) { return users[chat]; }),
    issues: issues,
    totals: {
      samples: samples.length,
      profiles: profiles.length,
      users: Object.keys(users).length
    }
  };
}

function styleIsolationSelfTest() {
  const testA = '__style_isolation_test_a__';
  const testB = '__style_isolation_test_b__';
  const stamp = String(Date.now());
  const markerA = 'ALPHA_' + stamp;
  const markerB = 'BETA_' + stamp;
  const checks = [];

  function check(name, ok, detail) {
    checks.push({ name: name, ok: !!ok, detail: detail || '' });
  }

  try {
    clearStyleData(testA);
    clearStyleData(testB);

    addStyleSample(testA, 'text', markerA + ' — образец стиля пользователя A. ' +
      'Этот текст существует только для проверки изоляции и не должен попадать в контекст B.', '', JSON.stringify({ summary: markerA + '_PROFILE' }), 'selftest');
    addStyleSample(testB, 'text', markerB + ' — образец стиля пользователя B. ' +
      'Этот текст существует только для проверки изоляции и не должен попадать в контекст A.', '', JSON.stringify({ summary: markerB + '_PROFILE' }), 'selftest');
    saveStyleProfile(testA, { summary: markerA + '_PROFILE' }, markerA + '_PROFILE — профиль только для A.', 1);
    saveStyleProfile(testB, { summary: markerB + '_PROFILE' }, markerB + '_PROFILE — профиль только для B.', 1);

    const contextA = getStyleContext(testA);
    const contextB = getStyleContext(testB);

    check('A context contains A sample', contextA.indexOf(markerA) !== -1);
    check('A context contains A profile', contextA.indexOf(markerA + '_PROFILE') !== -1);
    check('A context excludes B sample', contextA.indexOf(markerB) === -1);
    check('A context excludes B profile', contextA.indexOf(markerB + '_PROFILE') === -1);
    check('B context contains B sample', contextB.indexOf(markerB) !== -1);
    check('B context contains B profile', contextB.indexOf(markerB + '_PROFILE') !== -1);
    check('B context excludes A sample', contextB.indexOf(markerA) === -1);
    check('B context excludes A profile', contextB.indexOf(markerA + '_PROFILE') === -1);
    check('A and B contexts differ', contextA !== contextB);
  } catch (e) {
    check('exception', false, String(e && e.stack ? e.stack : e));
  } finally {
    try { clearStyleData(testA); } catch (e) {}
    try { clearStyleData(testB); } catch (e) {}
  }

  return {
    ok: checks.length > 0 && checks.every(function (c) { return c.ok; }),
    checks: checks
  };
}
