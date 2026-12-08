// ============================================================
// Content: posts, articles, images, Telegraph, publishing, video
// ============================================================

function typeLabel(type) {
  if (type === 'article') return 'статью';
  if (type === 'video') return 'видео';
  return 'пост';
}

function draftTypeName(type) {
  if (type === 'article') return 'Статья';
  if (type === 'video') return 'Видео';
  return 'Пост';
}

function buildContentPrompt(type, topic, style, research, language) {
  const lang = language === 'en' ? 'английском языке' : 'русском языке';
  const common = 'Ты — автор, который пишет в заданном стиле. Не имитируй чужие тексты дословно, ' +
    'но сохраняй манеру, ритм и лексику автора.\n\n' +
    'ПРОФИЛЬ И ПРИМЕРЫ СТИЛЯ АВТОРА:\n' + style + '\n\n' +
    'ФАКТИЧЕСКАЯ БАЗА ИЗ ИССЛЕДОВАНИЯ:\n' + research + '\n\n' +
    'ЖЁСТКИЕ ПРАВИЛА:\n' +
    '1. Используй только факты из исследования. Не выдумывай цифры, даты, имена, цитаты и события.\n' +
    '2. Если факта нет — не упоминай его. Лучше меньше конкретики, чем ложь.\n' +
    '3. Не вставляй ссылки на источники внутрь текста.\n' +
    '4. Никакого канцелярита, штампов и фраз вроде «в современном мире», «не секрет, что», «важно отметить».\n' +
    '5. Пиши на ' + lang + '. Тема: «' + topic + '».\n' +
    '6. Примеры стиля выше — это ТОЛЬКО образец манеры. Не переноси из них темы, факты, диагнозы, ' +
    'препараты, события и структуру конкретных постов. Пиши строго по своей теме и своей фактической базе.\n' +
    '7. Если в фактической базе есть рассуждения о нехватке данных, источниках или выдержках — игнорируй их. ' +
    'Пиши по теме, используя общие проверенные знания; не сообщай читателю, что данных нет.\n';

  if (type === 'post') {
    return common +
      '\nЗАДАЧА: напиши Telegram-пост.\n' +
      '- Объём: 700–950 знаков.\n' +
      '- Первое предложение — сильный крючок, без разгона.\n' +
      '- 2–4 коротких абзаца, конкретика, один практический вывод.\n' +
      '- В конце — вопрос читателю.\n' +
      '- Без markdown-разметки. Эмодзи: 0–3, уместно.\n' +
      '- Хештеги: 3–5 штук, отдельным полем.\n\n' +
      'Верни JSON:\n' +
      '{\n' +
      '  "title": "заголовок до 90 знаков",\n' +
      '  "body": "текст поста без заголовка",\n' +
      '  "hashtags": ["#тег"],\n' +
      '  "image_prompts": ["1-2 промпта на английском для обложки, без текста в кадре"],\n' +
      '  "video_prompt": "английский промпт для короткого видео 4-8 секунд по теме",\n' +
      '  "video_script": "2-3 предложения озвучки на языке текста"\n' +
      '}';
  }

  if (type === 'article') {
    return common +
      '\nЗАДАЧА: напиши авторскую статью для блога.\n' +
      '- Объём: 6000–9000 знаков. Меньше 6000 не принимается.\n' +
      '- Пиши от первого лица, как автор, который сам разобрался в теме.\n' +
      '- Структура: короткая вводка, затем 4–6 разделов с заголовками.\n' +
      '- Заголовки разделов начинай с "## ".\n' +
      '- Абзацы короткие, по 2–4 предложения.\n' +
      '- В каждом разделе — конкретный факт, пример или цифра из исследования.\n' +
      '- Финал: практический вывод или прогноз, без пафоса.\n' +
      '- Не упоминай СМИ, исследования, статьи, источники и ссылки. Не пиши «в этой статье», «как мы видим».\n' +
      '- Не обсуждай источники, выдержки, выборки, p-value и качество доказательств. ' +
      'Не пиши «в источнике», «в выдержке», «в выдаче», «предоставленный материал». ' +
      'Читателю нужна польза по теме, а не разбор того, чего не хватает в источниках.\n' +
      '- Не переноси выводы с других видов активности, продуктов или явлений на основную тему статьи.\n' +
      '- Не повторяй заголовок и подзаголовок в начале тела.\n' +
      '- Без списка источников и URL внутри текста.\n\n' +
      'Верни JSON:\n' +
      '{\n' +
      '  "title": "заголовок до 120 знаков",\n' +
      '  "subtitle": "одно предложение-вводка",\n' +
      '  "body": "полный текст статьи с ## заголовками, без заголовка и подзаголовка в начале",\n' +
      '  "hashtags": ["#тег"],\n' +
      '  "image_prompts": ["2 промпта на английском для обложки и иллюстрации, без текста"],\n' +
      '  "video_prompt": "английский промпт для короткого видео 4-8 секунд",\n' +
      '  "video_script": "2-3 предложения озвучки на языке текста"\n' +
      '}';
  }

  return common +
    '\nЗАДАЧА: придумай короткий ролик (4–8 секунд) по теме.\n' +
    '- Один кадр, одно действие, кинематографично.\n' +
    '- В кадре не должно быть текста, логотипов и водяных знаков.\n' +
    '- Видео должно иллюстрировать главную мысль материала.\n\n' +
    'Верни JSON:\n' +
    '{\n' +
    '  "title": "название ролика до 90 знаков",\n' +
    '  "body": "подпись к видео 400–700 знаков, с крючком и выводом",\n' +
    '  "hashtags": ["#тег"],\n' +
    '  "video_prompt": "очень подробный английский промпт: объект, действие, камера, свет, стиль, 4-8 секунд",\n' +
    '  "video_script": "2-3 предложения озвучки на языке текста",\n' +
    '  "image_prompts": ["промпт на английском для превью ролика"]\n' +
    '}';
}

function comparableLine(text) {
  return normalizeWhitespace(String(text || ''))
    .replace(/^#+\s*/, '')
    .replace(/[«»"'“”]/g, '')
    .replace(/[.!?:;—–-]+$/g, '')
    .trim()
    .toLowerCase();
}

function stripLeadingDuplicate(body, value) {
  let text = String(body || '').trim();
  const target = comparableLine(value);
  if (!text || !target) return text;
  const lines = text.split('\n');
  if (comparableLine(lines[0]) !== target) return text;
  lines.shift();
  while (lines.length && !lines[0].trim()) lines.shift();
  return lines.join('\n').trim();
}

function stripArticleSources(text) {
  let out = String(text || '');
  out = out.replace(/\n\s*(?:---\s*\n+)?\s*#{0,3}\s*(?:Источники|Ссылки|Sources|References)\s*:?\s*\n[\s\S]*$/i, '');
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1');
  out = out.replace(/https?:\/\/[^\s)]+/g, '');
  return out
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Remove explicit source/research meta-talk while keeping headings and useful
// sentences. The article must be about the topic, not about the research process.
function stripResearchMeta(text) {
  const pattern = /(в одном из источников|в источниках|в источнике|в выдержке|в выдаче|предоставленн\w+ (материал|фрагмент|выдержк)|источник утверждает|по данным источника|доступн\w+ выдержк|фактическ\w+ баз|не раскрыт|данных (в источниках )?нет|не подтвержд|p-value|выборк|\bСМИ\b)/i;
  const blocks = String(text || '').split(/\n{2,}/);
  const out = [];
  let skipping = false;
  blocks.forEach(function (p) {
    const t = p.trim();
    if (!t) return;
    if (/^##\s+/.test(t)) {
      skipping = pattern.test(t);
      if (!skipping) out.push(t);
      return;
    }
    if (skipping) return;
    const sentences = t.match(/[^.!?]+[.!?]+(?:\s|$)/g) || [t];
    const kept = sentences.filter(function (s) { return !pattern.test(s); });
    const joined = kept.join(' ').replace(/\s+/g, ' ').trim();
    if (joined) out.push(joined);
  });
  return out.join('\n\n').trim();
}

function trimToLastSentence(text) {
  const t = String(text || '').trim();
  if (!t) return '';
  const idx = Math.max(
    t.lastIndexOf('. '), t.lastIndexOf('! '), t.lastIndexOf('? '),
    t.lastIndexOf('.\n'), t.lastIndexOf('!\n'), t.lastIndexOf('?\n')
  );
  if (idx > 0) return t.slice(0, idx + 1).trim();
  return t;
}

// Keep long articles inside the allowed range without cutting mid-word.
function fitArticleBody(text, max) {
  const t = String(text || '').trim();
  if (!t || t.length <= max) return t;
  const window = t.slice(0, max);
  let cut = window.lastIndexOf('\n\n');
  if (cut >= APP.MIN_ARTICLE_CHARS) {
    const part = trimToLastSentence(window.slice(0, cut));
    if (part.length >= APP.MIN_ARTICLE_CHARS) return part;
  }
  const sentence = trimToLastSentence(window);
  if (sentence.length >= APP.MIN_ARTICLE_CHARS) return sentence;
  return truncate(t, max, '…');
}

function normalizeContentResult(data, type, topic, language) {
  if (!data) throw new Error('AI вернул пустой ответ.');
  const out = {};
  out.title = truncate(normalizeWhitespace(String(data.title || topic || 'Без названия')), 160, '…');
  out.subtitle = normalizeWhitespace(String(data.subtitle || ''));

  let body = String(data.body || data.text || data.caption || '').trim();
  body = body.replace(/^```(?:markdown|md|text)?\s*/i, '').replace(/```\s*$/i, '').trim();
  body = normalizeWhitespace(body);

  if (!body || body.length < 120) throw new Error('AI вернул слишком короткий текст. Попробуй ещё раз.');

  if (type === 'article') {
    body = stripArticleSources(body);
    body = stripResearchMeta(body);
    body = stripLeadingDuplicate(body, out.title);
    if (out.subtitle) body = stripLeadingDuplicate(body, out.subtitle);
    if (body.length < 120) throw new Error('AI вернул слишком короткий текст статьи. Попробуй ещё раз.');
    out.body = fitArticleBody(body, APP.MAX_ARTICLE_CHARS);
  } else if (type === 'video') {
    out.body = truncate(body, 1600, '…');
  } else {
    out.body = truncate(body, 1600, '…');
  }

  out.hashtags = normalizeHashtags(data.hashtags);
  if (type === 'post' && out.hashtags.length && out.body.indexOf('#') === -1) {
    out.body = out.body + '\n\n' + out.hashtags.join(' ');
  }
  out.image_prompts = asStringArray(data.image_prompts).filter(Boolean).slice(0, 4);
  out.video_prompt = normalizeWhitespace(String(data.video_prompt || ''));
  out.video_script = String(data.video_script || '').trim();
  return out;
}

function normalizeHashtags(value) {
  const list = asStringArray(value);
  const out = [];
  list.forEach(function (tag) {
    let t = String(tag || '').trim().replace(/\s+/g, '_').replace(/^#+/, '');
    if (!t) return;
    if (t.length > 40) t = t.slice(0, 40);
    out.push('#' + t);
  });
  return uniqueBy(out, function (t) { return t.toLowerCase(); }).slice(0, 6);
}

function editorReviewDraft(chatId, data, type, topic, research, language) {
  if (!research || !research.brief) return data;
  const lang = language === 'en' ? 'English' : 'Russian';
  const prompt =
    'Ты — научный редактор и фактчекер. Проверь черновик перед публикацией.\n\n' +
    'ТЕМА: «' + topic + '»\n' +
    'ЯЗЫК: ' + lang + '\n\n' +
    'ФАКТИЧЕСКАЯ БАЗА (единственный источник фактов):\n' + truncate(research.brief, 9000, '…') + '\n\n' +
    'ЧЕРНОВИК (JSON):\n' + JSON.stringify({
      title: data.title,
      subtitle: data.subtitle || '',
      body: data.body,
      hashtags: data.hashtags || [],
      image_prompts: data.image_prompts || [],
      video_prompt: data.video_prompt || '',
      video_script: data.video_script || ''
    }) + '\n\n' +
    'ЧТО ПРОВЕРИТЬ:\n' +
    '1. Заголовок должен точно соответствовать теме и содержанию. Если он обещает другое — перепиши.\n' +
    '2. Каждый термин, диагноз и механизм должны быть корректными. Несуществующие или искажённые термины замени или убери.\n' +
    '3. Удали факты, цифры, даты и утверждения, которых нет в фактической базе. Новых фактов не добавляй.\n' +
    '4. Убери следы чужих тем из примеров стиля, если они просочились.\n' +
    '5. Проверь логику и связность: каждый абзац должен продолжать мысль.\n' +
    '6. Удали любые абзацы и предложения, где обсуждаются источники, выдержки, СМИ, исследования, выборки, p-value или качество доказательств. Статья должна быть о теме, а не о процессе её изучения.\n' +
    '7. Не переноси выводы с других видов активности, продуктов или явлений на основную тему.\n' +
    '8. Если в тексте остались фразы о нехватке данных, источниках или выдержках — перепиши эти фрагменты ' +
    'как содержательные абзацы по теме, не оставляя мета-обсуждение.\n\n' +
    'ЧЕГО НЕ ДЕЛАТЬ:\n' +
    '- Не переписывай стиль, голос и ритм.\n' +
    (type === 'article' ? '- Не сокращай статью ниже ' + APP.MIN_ARTICLE_CHARS + ' знаков и не удаляй разделы.\n' : '- Не сокращай текст больше чем на 10%.\n') +
    '- Не добавляй вступлений вроде «вот исправленный текст».\n' +
    '- Не повторяй title и subtitle в начале body.\n' +
    '- Не добавляй ссылки, URL и раздел «Источники».\n\n' +
    'Верни ТОЛЬКО JSON с теми же полями: title, subtitle, body, hashtags, image_prompts, video_prompt, video_script.';

  const result = aiJson(chatId, prompt, {
    system: 'Ты — строгий научный редактор. Ты исправляешь ошибки, но сохраняешь авторский стиль.',
    maxTokens: type === 'article' ? 8000 : 3600,
    temperature: 0.2,
    action: 'editor-' + type
  });
  if (!result.ok || !result.data) return data;

  const fixed = result.data;
  const merged = Object.assign({}, data);
  ['title', 'subtitle', 'body', 'video_prompt', 'video_script'].forEach(function (key) {
    if (fixed[key] && String(fixed[key]).trim()) merged[key] = String(fixed[key]);
  });
  if (Array.isArray(fixed.hashtags) && fixed.hashtags.length) merged.hashtags = fixed.hashtags;
  if (Array.isArray(fixed.image_prompts) && fixed.image_prompts.length) merged.image_prompts = fixed.image_prompts;

  try {
    return normalizeContentResult(merged, type, topic, language);
  } catch (e) {
    logError('editor:normalize', e, chatId);
    return data;
  }
}

function expandArticleDraft(chatId, data, topic, research, language) {
  if (!data || !data.body || data.body.length >= APP.MIN_ARTICLE_CHARS) return data;
  const lang = language === 'en' ? 'English' : 'Russian';
  const prompt =
    'Ты — автор и редактор. Нужно превратить короткий черновик в полноценную статью.\n\n' +
    'ТЕМА: «' + topic + '»\n' +
    'ТЕКУЩИЙ ОБЪЁМ: ' + data.body.length + ' знаков.\n' +
    'ЦЕЛЕВОЙ ОБЪЁМ: 6500–7500 знаков. Не превышай ' + APP.MAX_ARTICLE_CHARS + ' знаков. ' +
    'Итоговый body короче ' + APP.MIN_ARTICLE_CHARS + ' знаков не принимается.\n' +
    'ЯЗЫК: ' + lang + '\n\n' +
    'ФАКТИЧЕСКАЯ БАЗА (единственный источник фактов):\n' + truncate(research && research.brief ? research.brief : '', 9000, '…') + '\n\n' +
    'ТЕКУЩАЯ СТАТЬЯ:\n' + data.body + '\n\n' +
    'ЗАДАЧА:\n' +
    '1. Разверни каждый раздел в 3–5 абзацев. Добавляй объяснения механизмов, бытовые примеры, ' +
    'переходы и практические шаги — но только на основе фактов из базы.\n' +
    '2. Если после развёртывания разделов текста всё ещё меньше 6500 знаков, добавь 1–2 новых раздела ' +
    'с заголовками "## " и раскрой их.\n' +
    '3. Сохрани автора, голос, ритм и существующие разделы. Не повторяй заголовок и подзаголовок в начале body.\n' +
    '4. Не добавляй новых цифр, дат, имён, диагнозов, цитат, ссылок и событий, которых нет в базе. ' +
    'Не упоминай СМИ, источники и «эту статью».\n' +
    '5. Не обсуждай источники, выдержки, выборки, p-value и качество доказательств. ' +
    'Если в базе есть рассуждения о нехватке данных — игнорируй их и пиши по теме. ' +
    'Не переноси выводы с других видов активности на основную тему.\n' +
    '6. Верни body с заголовками разделов "## " и общим объёмом 6500–7500 знаков.\n\n' +
    'Верни ТОЛЬКО JSON: {"title":"...","subtitle":"...","body":"...","hashtags":["#тег"],"image_prompts":["..."],"video_prompt":"...","video_script":"..."}';

  const result = aiJsonFast(chatId, prompt, {
    system: 'Ты — сильный автор. Ты расширяешь текст, не выдумывая фактов и не ломая авторский стиль. Верни только валидный JSON.',
    maxTokens: 7000,
    temperature: 0.75,
    action: 'article-expand'
  });
  if (!result.ok || !result.data) return data;

  const merged = Object.assign({}, data);
  ['title', 'subtitle', 'body', 'video_prompt', 'video_script'].forEach(function (key) {
    if (result.data[key] && String(result.data[key]).trim()) merged[key] = String(result.data[key]);
  });
  if (Array.isArray(result.data.hashtags) && result.data.hashtags.length) merged.hashtags = result.data.hashtags;
  if (Array.isArray(result.data.image_prompts) && result.data.image_prompts.length) merged.image_prompts = result.data.image_prompts;

  try {
    const normalized = normalizeContentResult(merged, 'article', topic, language);
    return normalized.body.length > data.body.length ? normalized : data;
  } catch (e) {
    logError('article:expand', e, chatId);
    return data;
  }
}

function generateContent(chatId, type, topic, options) {
  const opts = options || {};
  const language = opts.language || appLanguage(chatId);
  const job = opts.job || null;
  const deadline = opts.deadline || 0;
  let stage = job ? String(job.stage || 'RESEARCH') : 'FULL';

  let research = opts.research || null;
  if (!research && job && job.research_id) research = getResearchForChat(chatId, job.research_id);

  function saveStage(nextStage, patch) {
    if (!job) return;
    const updated = updatePipelineJob(job.id, Object.assign({ status: 'PENDING', stage: nextStage }, patch || {}));
    if (!updated) return;
    job.stage = updated.stage;
    job.status = updated.status;
    job.data = updated.data;
    job.draft_id = updated.draft_id;
    job.research_id = updated.research_id;
  }

  function budgetLeft() {
    return !deadline || Date.now() < deadline;
  }

  let data = job && job.data ? job.data : null;
  let draft = null;

  if (stage === 'FULL' || stage === 'RESEARCH') {
    if (!research) {
      research = researchTopic(chatId, topic, {
        force: !!opts.forceResearch || !!(job && job.options && job.options.forceResearch)
      });
    }
    if (job) saveStage('CONTENT', { research_id: research.id });
    stage = 'CONTENT';
    if (!budgetLeft()) return { paused: true, job: getPipelineJob(job.id) };
  }

  if (stage === 'CONTENT') {
    const style = getStyleContext(chatId);
    const prompt = buildContentPrompt(type, topic, style, getResearchContext(research), language);

    const result = aiJson(chatId, prompt, {
      system: 'Ты — сильный автор и редактор. Ты пишешь живо, конкретно и без AI-штампов.',
      maxTokens: type === 'article' ? 7000 : 3200,
      temperature: 0.8,
      action: 'content-' + type
    });
    if (!result.ok || !result.data) {
      throw aiError(result, 'Не удалось сгенерировать текст');
    }

    data = normalizeContentResult(result.data, type, topic, language);
    if (opts.onStage) opts.onStage('text');
    if (job) saveStage('EXPAND', { data: data });
    stage = 'EXPAND';
    if (!budgetLeft()) return { paused: true, job: getPipelineJob(job.id) };
  }

  if (!data) throw new Error('Данные статьи потерялись между этапами');

  if (stage === 'EXPAND') {
    if (type === 'article') data = expandArticleDraft(chatId, data, topic, research, language);
    if (job) saveStage('EDITOR', { data: data });
    stage = 'EDITOR';
    if (!budgetLeft()) return { paused: true, job: getPipelineJob(job.id) };
  }

  if (stage === 'EDITOR') {
    if (opts.editor !== false) {
      data = editorReviewDraft(chatId, data, type, topic, research, language);
    }
    if (job) saveStage('EXPAND2', { data: data });
    stage = 'EXPAND2';
    if (!budgetLeft()) return { paused: true, job: getPipelineJob(job.id) };
  }

  if (stage === 'EXPAND2') {
    if (type === 'article' && data.body.length < APP.MIN_ARTICLE_CHARS) {
      const expanded = expandArticleDraft(chatId, data, topic, research, language);
      if (expanded.body.length > data.body.length) data = expanded;
    }
    if (type === 'article' && data.body.length < APP.MIN_ARTICLE_CHARS) {
      logEvent('WARN', 'article:short', 'Статья короче нормы: ' + data.body.length + ' знаков', chatId);
    }
    if (opts.onStage) opts.onStage('checked');
    if (job) saveStage('DRAFT', { data: data });
    stage = 'DRAFT';
    if (!budgetLeft()) return { paused: true, job: getPipelineJob(job.id) };
  }

  if (job && job.draft_id) draft = getDraft(job.draft_id);

  if (stage === 'DRAFT') {
    if (!draft) {
      draft = createDraft(chatId, type, topic, data.title, data.body, [], research ? research.id : '', language, {
        video_prompt: data.video_prompt,
        video_script: data.video_script
      });
      if (job) saveStage('IMAGES', { draft_id: draft.id });
    } else if (job) {
      saveStage('IMAGES', {});
    }
    stage = 'IMAGES';
    if (!budgetLeft()) return { paused: true, job: getPipelineJob(job.id) };
  }

  if (stage === 'IMAGES') {
    if (opts.images !== false) {
      if (opts.onStage) opts.onStage('images');
      const count = opts.imageCount || (type === 'article' ? 2 : 1);
      const images = generateDraftImages(chatId, draft, data, count);
      if (images.quotaError) sendMessage(chatId, UI.WARN + ' ' + images.quotaError);
      draft = updateDraft(draft.id, { images: images });
    }
    if (job) saveStage('TELEGRAPH', {});
    stage = 'TELEGRAPH';
    if (!budgetLeft()) return { paused: true, job: getPipelineJob(job.id) };
  }

  if (stage === 'TELEGRAPH') {
    if (type === 'article' && draft.body.length > 800 && !draft.telegraph_url) {
      if (opts.onStage) opts.onStage('telegraph');
      const page = createTelegraphPage(draft.title, articleMarkdown(draft, research));
      if (page.ok) draft = updateDraft(draft.id, { telegraph_url: page.url });
    }
    if (job) saveStage('DONE', { draft_id: draft.id });
    stage = 'DONE';
  }

  return { draft: draft, data: data, research: research, job: job };
}

function defaultImagePrompt(topic, title) {
  return 'Editorial illustration about ' + (topic || title) + '. ' +
    'Cinematic lighting, bold composition, strong focal point, ' +
    'photorealistic details, no text, no watermark, no logo, high detail.';
}

function generateDraftImages(chatId, draft, data, count) {
  const prompts = (data && data.image_prompts ? data.image_prompts : []).slice();
  const total = Math.max(1, Math.min(count || 1, APP.MAX_IMAGES_PER_DRAFT));
  while (prompts.length < total) prompts.push(defaultImagePrompt(draft.topic, draft.title));

  const size = draft.type === 'article'
    ? { width: 1200, height: 630 }
    : (draft.type === 'video' ? { width: 1280, height: 720 } : { width: 1080, height: 1080 });

  const images = [];
  let quotaError = '';
  for (let i = 0; i < total; i++) {
    const prompt = prompts[i];
    const r = pollinationsImage(prompt, {
      width: size.width,
      height: size.height,
      title: draft.title,
      chatId: chatId,
      save: true
    });
    if (r.ok) {
      images.push({
        url: r.url || '',
        fileId: r.fileId || '',
        prompt: prompt,
        model: r.model || '',
        placeholder: !!r.placeholder
      });
    } else if (r.quota) {
      quotaError = r.error;
      break;
    }
  }

  if (!images.length) {
    const fallback = pollinationsPlaceholder(draft.title, { save: true, chatId: chatId });
    if (fallback.ok) {
      images.push({
        url: fallback.url || '',
        fileId: fallback.fileId || '',
        prompt: draft.title,
        model: 'placeholder',
        placeholder: true
      });
    }
  }
  if (quotaError) images.quotaError = quotaError;
  return images;
}

// ============================================================
// Draft preview
// ============================================================

function sendDraftPreview(chatId, draft, options) {
  const opts = options || {};
  const keyboard = draftKeyboard(draft);
  const cover = draft.images && draft.images[0];
  let last = null;

  if (draft.type === 'article') {
    if (cover) {
      const extra = draft.telegraph_url
        ? { reply_markup: inlineKeyboard([[{ text: '📖 Читать на Telegraph', url: draft.telegraph_url }]]) }
        : {};
      sendDraftCover(chatId, draft, truncate(draft.title, 200, '…'), extra);
    }
    try {
      const research = draft.research_id ? getResearchForChat(chatId, draft.research_id) : null;
      sendDocumentText(chatId, slugify(draft.title) + '.md', articleMarkdown(draft, research, { includeTitle: true }), '📄 Полная статья файлом');
    } catch (e) {
      logError('draft:document', e, chatId);
    }
    const preview = truncate(stripMarkdownForTelegram(draft.body), 3000, '\n\n…');
    last = sendMessage(chatId, '📝 ЧЕРНОВИК · СТАТЬЯ\n\n' + preview, { reply_markup: keyboard });
  } else if (draft.type === 'video') {
    const caption = truncate(draft.title + '\n\n' + stripMarkdownForTelegram(draft.body), 1000, '…');
    if (cover) {
      last = sendDraftCover(chatId, draft, caption, { reply_markup: keyboard });
    } else {
      last = sendMessage(chatId, '🎬 ЧЕРНОВИК · ВИДЕО\n\n' + caption, { reply_markup: keyboard });
    }
    if (draft.video_script) {
      sendMessage(chatId, '🎙 СЦЕНАРИЙ ОЗВУЧКИ\n\n' + truncate(draft.video_script, 1800, '…'));
    }
    if (!draft.video_url) {
      sendMessage(chatId, 'Видео ещё не отрендерено. Нажми «🎬 Видео» ниже — запущу генерацию MP4.');
    }
  } else {
    if (cover) {
      sendDraftCover(chatId, draft, truncate(draft.title, 200, '…'));
    }
    last = sendMessage(chatId, '📝 ЧЕРНОВИК · ПОСТ\n\n' + stripMarkdownForTelegram(draft.body), { reply_markup: keyboard });
  }

  if (last && last.ok && last.result && last.result.message_id) {
    updateDraft(draft.id, { message_id: last.result.message_id });
  }
  return last;
}

function sendDraftCover(chatId, draft, caption, extra) {
  const image = draft.images && draft.images[0];
  if (!image) return { ok: false, description: 'no image' };
  try {
    if (image.fileId) {
      const blob = DriveApp.getFileById(image.fileId).getBlob();
      return sendPhotoBlob(chatId, blob, caption, extra || {});
    }
    if (image.url) return sendPhotoUrl(chatId, image.url, caption, extra || {});
  } catch (e) {
    logError('draft:cover', e, chatId);
    if (image.url) return sendPhotoUrl(chatId, image.url, caption, extra || {});
  }
  return { ok: false, description: 'cover failed' };
}

function stripMarkdownForTelegram(text) {
  return String(text || '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .trim();
}

function articleMarkdown(draft, research, options) {
  const opts = options || {};
  let body = stripArticleSources(String(draft.body || ''));
  body = stripLeadingDuplicate(body, draft.title);
  let out = '';
  if (opts.includeTitle) out += '# ' + draft.title + '\n\n';
  out += body;
  if (opts.includeSources && research && research.sources && research.sources.length) {
    out += '\n\n---\n\n## Источники\n\n';
    research.sources.slice(0, 10).forEach(function (s, i) {
      out += (i + 1) + '. [' + (s.title || 'Источник') + '](' + (s.url || '') + ')\n';
    });
  }
  return out;
}

function slugify(text) {
  const map = {
    'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'е': 'e', 'ё': 'e', 'ж': 'zh',
    'з': 'z', 'и': 'i', 'й': 'y', 'к': 'k', 'л': 'l', 'м': 'm', 'н': 'n', 'о': 'o',
    'п': 'p', 'р': 'r', 'с': 's', 'т': 't', 'у': 'u', 'ф': 'f', 'х': 'h', 'ц': 'ts',
    'ч': 'ch', 'ш': 'sh', 'щ': 'sch', 'ъ': '', 'ы': 'y', 'ь': '', 'э': 'e', 'ю': 'yu', 'я': 'ya'
  };
  return String(text || '').toLowerCase().split('').map(function (ch) {
    return map[ch] !== undefined ? map[ch] : ch;
  }).join('').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'article';
}

// ============================================================
// Telegraph
// ============================================================

function telegraphAccount() {
  const existing = prop('TELEGRAPH_TOKEN');
  if (existing) return existing;
  try {
    const res = fetchJson('https://api.telegra.ph/createAccount', {
      method: 'post',
      payload: {
        short_name: 'ai_content_studio',
        author_name: APP.NAME
      },
      retries: 0
    });
    if (!res.ok || !res.data || !res.data.ok || !res.data.result) return '';
    const token = res.data.result.access_token || '';
    if (token) setProp('TELEGRAPH_TOKEN', token);
    return token;
  } catch (e) {
    logError('telegraph:account', e, '');
    return '';
  }
}

function telegraphNodes(text) {
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  const nodes = [];
  let paragraph = [];
  let bullets = [];

  function flushParagraph() {
    if (!paragraph.length) return;
    const value = paragraph.join(' ').trim();
    paragraph = [];
    if (value) nodes.push({ tag: 'p', children: [value] });
  }
  function flushBullets() {
    if (!bullets.length) return;
    nodes.push({
      tag: 'ul',
      children: bullets.map(function (b) { return { tag: 'li', children: [b] }; })
    });
    bullets = [];
  }

  lines.forEach(function (line) {
    const t = line.trim();
    if (!t) {
      flushParagraph();
      flushBullets();
      return;
    }
    if (/^#{1,3}\s+/.test(t)) {
      flushParagraph();
      flushBullets();
      nodes.push({ tag: 'h3', children: [t.replace(/^#{1,3}\s+/, '')] });
      return;
    }
    if (/^[-•*]\s+/.test(t)) {
      flushParagraph();
      bullets.push(t.replace(/^[-•*]\s+/, ''));
      return;
    }
    flushBullets();
    paragraph.push(t);
  });

  flushParagraph();
  flushBullets();
  return nodes;
}

function createTelegraphPage(title, body) {
  const token = telegraphAccount();
  if (!token) return { ok: false, error: 'Telegraph недоступен' };

  const nodes = telegraphNodes(body);
  let content = JSON.stringify(nodes);
  if (content.length > 60000) {
    content = JSON.stringify(telegraphNodes(truncate(body, 45000, '…')));
  }

  try {
    const res = fetchJson('https://api.telegra.ph/createPage', {
      method: 'post',
      payload: {
        access_token: token,
        title: truncate(String(title || 'Статья'), 250, '…'),
        author_name: APP.NAME,
        content: content,
        return_content: false
      },
      retries: 0
    });
    if (!res.ok || !res.data || !res.data.ok || !res.data.result) {
      const err = res.data && res.data.error ? res.data.error : ('HTTP ' + res.code);
      logEvent('WARN', 'telegraph:create', err);
      if (String(err).indexOf('ACCESS_TOKEN') !== -1) {
        PropertiesService.getScriptProperties().deleteProperty('TELEGRAPH_TOKEN');
      }
      return { ok: false, error: err };
    }
    return {
      ok: true,
      url: res.data.result.url,
      path: res.data.result.path
    };
  } catch (e) {
    logError('telegraph:create', e, '');
    return { ok: false, error: String(e) };
  }
}

// ============================================================
// Publishing
// ============================================================

function approveDraft(chatId, draftId) {
  const draft = getDraftForChat(chatId, draftId);
  if (!draft) throw new Error('Черновик не найден.');
  const settings = getSettings(chatId);

  if (settings.channel_id) {
    try {
      return publishDraftToChannel(chatId, draftId);
    } catch (e) {
      updateDraft(draftId, { status: 'APPROVED' });
      savePublished(draft);
      sendMessage(chatId, UI.WARN + ' Одобрено, но в канал опубликовать не удалось:\n' +
        truncate(String(e.message || e), 500) + '\n\nПроверь /settings → канал.');
      return { ok: false, error: String(e) };
    }
  }

  updateDraft(draftId, { status: 'APPROVED' });
  savePublished(draft);
  sendMessage(chatId, UI.OK + ' Черновик одобрен и сохранён в Published.\n\n' +
    'Канал не задан. Пришли /channel @username — и я смогу публиковать туда по кнопке.');
  return { ok: true, local: true };
}

function publishDraftToChannel(chatId, draftId) {
  const draft = getDraftForChat(chatId, draftId);
  if (!draft) throw new Error('Черновик не найден.');
  const settings = getSettings(chatId);
  const channel = settings.channel_id;
  if (!channel) throw new Error('Канал не задан. Пришли /channel @username или -100…');

  if (draft.type === 'article' && !draft.telegraph_url) {
    const research = draft.research_id ? getResearchForChat(chatId, draft.research_id) : null;
    const page = createTelegraphPage(draft.title, articleMarkdown(draft, research));
    if (page.ok) {
      draft.telegraph_url = page.url;
      updateDraft(draft.id, { telegraph_url: page.url });
    }
  }

  const caption = buildChannelCaption(draft);
  const extra = draft.telegraph_url
    ? { reply_markup: inlineKeyboard([[{ text: '📖 Читать статью', url: draft.telegraph_url }]]) }
    : {};

  let result = null;
  if (draft.type === 'video' && (draft.video_file_id || draft.video_url)) {
    result = sendVideoForDraft(channel, draft, caption, extra);
  } else if (draft.images && draft.images.length) {
    result = sendDraftCover(channel, draft, caption, extra);
  } else {
    result = sendMessage(channel, caption, extra);
  }

  if (!result || !result.ok) {
    throw new Error((result && result.description) || 'Telegram отклонил публикацию');
  }

  updateDraft(draft.id, { status: 'PUBLISHED' });
  savePublished(draft);

  const messageId = result.result && result.result.message_id;
  let link = '';
  if (settings.channel_title && String(settings.channel_title).charAt(0) === '@' && messageId) {
    link = '\nhttps://t.me/' + String(settings.channel_title).slice(1) + '/' + messageId;
  }
  sendMessage(chatId, UI.OK + ' Опубликовано в канале' + (settings.channel_title ? ' ' + settings.channel_title : '') + '.' + link);
  return { ok: true, messageId: messageId, link: link };
}

function buildChannelCaption(draft) {
  if (draft.type === 'article') {
    const teaser = truncate(stripMarkdownForTelegram(draft.body), 500, '…');
    let caption = draft.title + '\n\n' + teaser;
    if (draft.telegraph_url) caption += '\n\n📖 Полная статья: ' + draft.telegraph_url;
    return truncate(caption, 1000, '…');
  }

  let caption = stripMarkdownForTelegram(draft.body);
  if (draft.type === 'video' && draft.title && caption.indexOf(draft.title) === -1) {
    caption = draft.title + '\n\n' + caption;
  }
  return truncate(caption, 1000, '…');
}

function sendVideoForDraft(chatId, draft, caption, extra) {
  let blob = null;
  try {
    if (draft.video_file_id) {
      blob = DriveApp.getFileById(draft.video_file_id).getBlob();
    } else if (draft.video_url) {
      const id = driveFileIdFromUrl(draft.video_url);
      if (id) blob = DriveApp.getFileById(id).getBlob();
    }
  } catch (e) {
    logError('video:blob', e, chatId);
  }

  if (blob) return sendVideoBlob(chatId, blob, caption, extra);
  if (draft.video_url) {
    return tgApi('sendVideo', Object.assign({
      chat_id: String(chatId),
      video: draft.video_url,
      caption: truncate(caption || '', 1024, '…'),
      supports_streaming: true
    }, tgPrepareExtra(extra || {})));
  }
  return { ok: false, description: 'Видео ещё не готово' };
}

function driveFileIdFromUrl(url) {
  const m = String(url || '').match(/[?&]id=([^&]+)/);
  return m ? m[1] : '';
}

// ============================================================
// Editing / regeneration / translation
// ============================================================

function saveEditedDraft(chatId, draftId, newText) {
  const draft = getDraftForChat(chatId, draftId);
  if (!draft) throw new Error('Черновик не найден.');
  const body = normalizeWhitespace(newText);
  if (body.length < 50) throw new Error('Новый текст слишком короткий.');

  let patch = { body: body, status: 'DRAFT' };
  if (draft.type === 'article' && draft.telegraph_url) {
    const research = draft.research_id ? getResearchForChat(chatId, draft.research_id) : null;
    const page = createTelegraphPage(draft.title, articleMarkdown({ title: draft.title, body: body }, research));
    if (page.ok) patch.telegraph_url = page.url;
  }
  const updated = updateDraft(draftId, patch);
  sendMessage(chatId, UI.OK + ' Текст обновлён.', {
    reply_markup: inlineKeyboard([
      [{ text: '👁 Показать черновик', callback_data: 'open:' + draftId }],
      [{ text: '⬅️ В меню', callback_data: 'menu:main' }]
    ])
  });
  return updated;
}

function regenerateDraft(chatId, draftId) {
  const old = getDraftForChat(chatId, draftId);
  if (!old) throw new Error('Черновик не найден.');
  const research = old.research_id ? getResearchForChat(chatId, old.research_id) : null;
  updateDraft(draftId, { status: 'SUPERSEDED' });
  const result = generateContent(chatId, old.type, old.topic, {
    research: research,
    language: old.language,
    imageCount: old.type === 'article' ? 2 : 1
  });
  sendDraftPreview(chatId, result.draft);
  return result.draft;
}

function translateDraft(chatId, draftId) {
  const old = getDraftForChat(chatId, draftId);
  if (!old) throw new Error('Черновик не найден.');
  const language = old.language === 'en' ? 'ru' : 'en';
  const research = old.research_id ? getResearchForChat(chatId, old.research_id) : null;
  const result = generateContent(chatId, old.type, old.topic, {
    research: research,
    language: language,
    imageCount: old.type === 'article' ? 1 : 1
  });
  sendMessage(chatId, '🌐 Готова версия на ' + (language === 'en' ? 'английском' : 'русском') + '.');
  sendDraftPreview(chatId, result.draft);
  return result.draft;
}

// ============================================================
// Video
// ============================================================

function buildVideoConcept(chatId, draft) {
  const research = draft.research_id ? getResearchForChat(chatId, draft.research_id) : null;
  const prompt = 'Придумай короткий ролик 4–8 секунд по материалу.\n\n' +
    'Заголовок: ' + draft.title + '\n' +
    'Текст: ' + truncate(draft.body, 2500, '…') + '\n\n' +
    (research ? 'Факты: ' + truncate(research.brief, 3000, '…') + '\n\n' : '') +
    'Верни JSON: {"video_prompt":"подробный английский промпт: объект, действие, камера, свет, стиль, без текста в кадре","video_script":"2-3 предложения озвучки на русском","title":"название до 90 знаков"}';

  const result = aiJson(chatId, prompt, {
    system: 'Ты — режиссёр коротких вертикальных видео. Ты мыслишь одним сильным кадром.',
    maxTokens: 1800,
    temperature: 0.8,
    action: 'video-concept'
  });
  if (!result.ok || !result.data) throw aiError(result, 'Не удалось придумать видео');
  return {
    video_prompt: normalizeWhitespace(String(result.data.video_prompt || '')),
    video_script: String(result.data.video_script || ''),
    title: String(result.data.title || draft.title)
  };
}

function startVideoForDraft(chatId, draftId) {
  let draft = getDraftForChat(chatId, draftId);
  if (!draft) throw new Error('Черновик не найден.');

  if (!draft.video_prompt) {
    const concept = buildVideoConcept(chatId, draft);
    draft = updateDraft(draft.id, {
      video_prompt: concept.video_prompt,
      video_script: concept.video_script
    });
  }

  sendMessage(chatId, '🎬 Запускаю рендер видео...\nМодель: ' + APP.LTX_VIDEO_MODEL +
    '\nДлительность: ' + APP.LTX_VIDEO_DURATION + ' сек.\nЭто бесплатно.');
  const submit = ltxVideoSubmit(draft.video_prompt, {
    duration: APP.LTX_VIDEO_DURATION,
    height: APP.LTX_VIDEO_HEIGHT,
    width: APP.LTX_VIDEO_WIDTH
  });

  if (!submit.ok) {
    sendMessage(chatId, UI.ERR + ' Видео не запустилось.\n\n' + truncate(submit.error || '', 700));
    sendVideoPackage(chatId, draft, submit.error || '');
    return submit;
  }

  const job = createVideoJob(chatId, draft.id, submit.jobId || '', draft.video_prompt, APP.LTX_VIDEO_MODEL, '');
  const msg = sendMessage(chatId, '🎬 Видео в очереди.\n\n' +
    'Обычно рендер занимает 30–90 секунд. Я пришлю MP4 сюда автоматически.\n' +
    'Можно закрыть чат — работа продолжится.', {
    reply_markup: inlineKeyboard([
      [{ text: '🔄 Проверить статус', callback_data: 'videojob:' + job.id }],
      [{ text: '⬅️ В меню', callback_data: 'menu:main' }]
    ])
  });
  if (msg.ok && msg.result) updateVideoJob(job.id, { message_id: msg.result.message_id });
  return { ok: true, jobId: job.id };
}

function sendVideoPackage(chatId, draft, reason) {
  const lines = ['🎬 ВИДЕО-ПАКЕТ'];
  if (reason) lines.push(UI.WARN + ' ' + truncate(reason, 300));
  lines.push('', 'Промпт для генерации (EN):');
  lines.push(draft.video_prompt || defaultImagePrompt(draft.topic, draft.title));
  if (draft.video_script) {
    lines.push('', 'Текст озвучки:');
    lines.push(draft.video_script);
  }
  lines.push('', 'Бесплатная модель иногда перегружена. Промпт уже сохранён — нажми «🎬 Видео» ещё раз через минуту.');
  sendMessage(chatId, lines.join('\n'));
}

function sendVideoJobResult(chatId, videoJobId) {
  const job = getVideoJob(videoJobId);
  if (!job) return { ok: false, error: 'job not found' };
  if (chatId && String(job.chat_id) !== String(chatId)) return { ok: false, error: 'access denied' };
  const draft = job.draft_id ? getDraftForChat(job.chat_id, job.draft_id) : null;

  let blob = null;
  let fileId = '';
  let url = '';

  if (job.result_url) {
    const id = driveFileIdFromUrl(job.result_url);
    if (id) {
      try { blob = DriveApp.getFileById(id).getBlob(); fileId = id; url = job.result_url; } catch (e) {}
    }
    if (!blob) {
      const saved = downloadUrlToDrive(job.result_url, 'video_' + Date.now() + '.mp4', 'video', chatId);
      if (saved) { blob = saved.blob; fileId = saved.fileId; url = saved.downloadUrl; }
    }
  }

  if (!blob && job.job_id) {
    const downloaded = videoProviderDownload(job.job_id, { chatId: job.chat_id });
    if (downloaded.ok) {
      blob = downloaded.blob;
      fileId = downloaded.fileId || '';
      url = downloaded.url || '';
    }
  }

  if (!blob) {
    updateVideoJob(job.id, { status: 'FAILED' });
    sendMessage(chatId, UI.ERR + ' Видео не удалось скачать. Попробуй ещё раз позже.');
    return { ok: false };
  }

  const caption = draft
    ? truncate(stripMarkdownForTelegram(draft.body), 900, '…')
    : '🎬 Готовое видео';
  const extra = draft ? { reply_markup: draftKeyboard(draft) } : {};

  const sent = sendVideoBlob(chatId, blob, caption, extra);
  updateVideoJob(job.id, { status: 'DONE', result_url: url || job.result_url });

  if (draft) {
    updateDraft(draft.id, {
      video_url: url || job.result_url || '',
      video_file_id: fileId || '',
      status: 'DRAFT'
    });
  }

  if (!sent.ok) {
    sendMessage(chatId, UI.WARN + ' Видео готово, но Telegram не принял файл: ' +
      truncate(sent.description || '', 400));
  }
  return { ok: sent.ok, blob: blob, fileId: fileId };
}

function downloadUrlToDrive(url, name, kind, chatId) {
  try {
    const res = httpFetch(url, { retries: 1 });
    if (!res || res.getResponseCode() !== 200) return null;
    const blob = res.getBlob();
    if (blob.getBytes().length < 5000) return null;
    blob.setName(name);
    const saved = saveBlobToDrive(blob, name, kind || 'video');
    saved.blob = blob;
    return saved;
  } catch (e) {
    logError('download:drive', e, chatId);
    return null;
  }
}
