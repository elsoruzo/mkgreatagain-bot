// ============================================================
// Research: DuckDuckGo + Google News + Wikipedia + Jina Reader
// ============================================================

var RESEARCH_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

function researchTopic(chatId, topic, options) {
  const opts = options || {};
  const cleanTopic = normalizeWhitespace(topic);
  if (!cleanTopic) throw new Error('Пустая тема исследования');

  if (!opts.force) {
    const cached = findRecentResearch(chatId, cleanTopic);
    if (cached) return cached;
  }

  const collected = collectSources(cleanTopic);
  const pages = readSources(collected, opts.maxPages || 5);
  const briefData = summarizeResearch(chatId, cleanTopic, pages);
  const brief = formatResearchBrief(briefData);

  const sources = collected.slice(0, 12).map(function (s) {
    return {
      title: s.title || '',
      url: s.url || '',
      snippet: truncate(s.snippet || '', 500, '…'),
      source: s.source || '',
      published_at: s.published_at || ''
    };
  });

  return saveResearch(chatId, cleanTopic, brief, sources);
}

function researchKeywordStems(topic) {
  const stop = {};
  ('и,в,во,на,с,со,для,по,о,об,из,от,до,не,ни,ли,же,бы,что,как,чем,где,когда,зачем,почему,это,этот,эта,эти,который,которая,которые,лучше,хуже,влияет,влияют,улучшает,улучшают,работа,работу,работает,польза,вред,нужно,можно,стоит')
    .split(',').forEach(function (w) { stop[w] = 1; });
  return String(topic || '').toLowerCase()
    .replace(/[^a-zа-яё0-9\s-]/gi, ' ')
    .split(/\s+/)
    .filter(function (w) { return w.length >= 4 && !stop[w]; })
    .map(function (w) { return w.slice(0, 5); });
}

function sourceMatchesTopic(source, stems) {
  if (!stems || !stems.length) return true;
  const title = String(source.title || '').toLowerCase();
  const body = (String(source.snippet || '') + ' ' + String(source.content || '')).toLowerCase();
  let titleHits = 0;
  let allHits = 0;
  stems.forEach(function (stem) {
    if (title.indexOf(stem) !== -1) titleHits++;
    if ((title + ' ' + body).indexOf(stem) !== -1) allHits++;
  });
  return titleHits >= 1 || allHits >= 2;
}

function collectSources(topic) {
  const isRu = isRussianText(topic) || !/[A-Za-z]/.test(topic);
  const queries = isRu
    ? [topic, topic + ' новости', topic + ' анализ']
    : [topic, topic + ' news', topic + ' analysis'];

  const all = [];

  // DuckDuckGo HTML — 4 results per query.
  queries.forEach(function (q) {
    try {
      ddgSearch(q, isRu ? 'ru' : 'en').slice(0, 4).forEach(function (r) { all.push(r); });
    } catch (e) {
      logEvent('WARN', 'research:ddg', String(e));
    }
  });

  // Google News RSS — fresh angle.
  try {
    googleNewsSearch(queries[0], isRu ? 'ru' : 'en').slice(0, 5).forEach(function (r) { all.push(r); });
  } catch (e) {
    logEvent('WARN', 'research:news', String(e));
  }

  // Wikipedia — background and definitions.
  try {
    wikipediaSearch(topic, isRu ? 'ru' : 'en').slice(0, 2).forEach(function (r) { all.push(r); });
  } catch (e) {
    logEvent('WARN', 'research:wiki', String(e));
  }

  // Relevance first, readability second. A Wikipedia page or a fresh news item
  // must not outrank an article that actually matches the topic.
  const blocked = /(^|\.)(facebook|instagram|tiktok|twitter|x|youtube|pinterest|reddit)\./i;
  const stems = researchKeywordStems(topic);
  const primary = stems[0] || '';

  const ranked = all
    .filter(function (s) { return s && s.url && /^https?:/i.test(s.url) && !blocked.test(s.url); })
    .map(function (s) {
      const title = String(s.title || '').toLowerCase();
      const body = (String(s.snippet || '') + ' ' + String(s.content || '')).toLowerCase();
      let titleHits = 0;
      let allHits = 0;
      stems.forEach(function (stem) {
        if (title.indexOf(stem) !== -1) titleHits++;
        if ((title + ' ' + body).indexOf(stem) !== -1) allHits++;
      });
      const primaryHit = primary && title.indexOf(primary) !== -1 ? 1 : 0;
      let score = titleHits * 8 + allHits * 2 + primaryHit * 12;
      if (s.content) score += 4;
      if (/wikipedia\.org/i.test(s.url)) score += 2;
      if (s.source === 'google-news') score += 1;
      if (s.snippet && s.snippet.length > 80) score += 1;
      s._score = score;
      s._titleHits = titleHits;
      s._allHits = allHits;
      s._primaryHit = primaryHit;
      return s;
    })
    .sort(function (a, b) { return b._score - a._score; });

  const relevant = ranked.filter(function (s) {
    return s._primaryHit || s._titleHits >= 2 || s._allHits >= 3;
  });
  const pool = relevant.length ? relevant : ranked;
  return uniqueBy(pool, function (s) {
    const url = canonicalUrl(s.url);
    return url || s.title;
  });
}

function canonicalUrl(url) {
  try {
    let u = String(url || '').split('#')[0];
    u = u.replace(/[?&](utm_[^=&]+|fbclid|gclid|yclid|ref|source)=[^&]*/gi, '');
    u = u.replace(/[?&]$/, '').replace(/\?$/, '');
    return u.toLowerCase();
  } catch (e) {
    return String(url || '').toLowerCase();
  }
}

function ddgSearch(query, lang) {
  const url = 'https://html.duckduckgo.com/html/?q=' + encodeURIComponent(query) +
    (lang === 'ru' ? '&kl=ru-ru' : '&kl=us-en');
  const res = httpFetch(url, {
    headers: {
      'User-Agent': RESEARCH_UA,
      'Accept': 'text/html,application/xhtml+xml',
      'Accept-Language': lang === 'ru' ? 'ru-RU,ru;q=0.9,en;q=0.6' : 'en-US,en;q=0.9'
    },
    retries: 0
  });
  if (!res || res.getResponseCode() !== 200) return [];
  const html = res.getContentText();
  const blocks = html.split(/<div[^>]+class="[^"]*result[^"]*"/i).slice(1);
  const out = [];

  blocks.forEach(function (block) {
    const anchors = block.match(/<a\b[^>]*>[\s\S]*?<\/a>/gi) || [];
    let link = null;
    for (let i = 0; i < anchors.length; i++) {
      if (/class="[^"]*result__a/i.test(anchors[i])) {
        const href = anchors[i].match(/href="([^"]+)"/i);
        if (href) {
          link = {
            url: decodeDdgUrl(href[1]),
            title: stripTags(anchors[i])
          };
        }
        break;
      }
    }
    if (!link || !link.url) return;

    let snippet = '';
    const sn = block.match(/<(a|div|span)[^>]+class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/\1>/i);
    if (sn) snippet = stripTags(sn[2]);

    out.push({
      title: truncate(link.title || link.url, 180, '…'),
      url: link.url,
      snippet: truncate(snippet, 500, '…'),
      source: 'duckduckgo',
      published_at: ''
    });
  });

  return out;
}

function decodeDdgUrl(href) {
  let url = htmlDecode(href || '');
  if (url.indexOf('//duckduckgo.com/l/') === 0) url = 'https:' + url;
  if (url.indexOf('uddg=') !== -1) {
    const m = url.match(/[?&]uddg=([^&]+)/);
    if (m) {
      try { url = decodeURIComponent(m[1]); } catch (e) {}
    }
  }
  return url;
}

function googleNewsSearch(query, lang) {
  const locale = lang === 'ru'
    ? 'hl=ru&gl=RU&ceid=RU:ru'
    : 'hl=en-US&gl=US&ceid=US:en';
  const url = 'https://news.google.com/rss/search?q=' + encodeURIComponent(query) + '&' + locale;
  const res = httpFetch(url, {
    headers: { 'User-Agent': RESEARCH_UA, 'Accept': 'application/rss+xml,application/xml,text/xml' },
    retries: 0
  });
  if (!res || res.getResponseCode() !== 200) return [];
  const xml = res.getContentText();
  const items = xml.match(/<item>[\s\S]*?<\/item>/gi) || [];
  const out = [];

  items.slice(0, 8).forEach(function (item) {
    const title = extractXmlTag(item, 'title');
    const link = extractXmlTag(item, 'link');
    if (!title || !link) return;
    out.push({
      title: truncate(htmlDecode(title), 180, '…'),
      url: htmlDecode(link),
      snippet: truncate(htmlDecode(extractXmlTag(item, 'description')), 400, '…'),
      source: 'google-news',
      published_at: extractXmlTag(item, 'pubDate')
    });
  });

  return out;
}

function extractXmlTag(xml, tag) {
  const re = new RegExp('<' + tag + '[^>]*>([\\s\\S]*?)<\\/' + tag + '>', 'i');
  const m = String(xml || '').match(re);
  if (!m) return '';
  return String(m[1]).replace(/^<!\[CDATA\[/, '').replace(/\]\]>$/, '').trim();
}

function wikipediaSearch(topic, lang) {
  const base = 'https://' + (lang === 'ru' ? 'ru' : 'en') + '.wikipedia.org/w/api.php';
  const searchUrl = base + '?action=query&list=search&srsearch=' + encodeURIComponent(topic) +
    '&format=json&utf8=1&srlimit=2&origin=*';
  const res = fetchJson(searchUrl, { headers: { 'User-Agent': RESEARCH_UA }, retries: 0 });
  if (!res.ok || !res.data || !res.data.query || !res.data.query.search) return [];

  const out = [];
  res.data.query.search.forEach(function (item) {
    const title = item.title;
    const extractUrl = base + '?action=query&prop=extracts&explaintext=1&exintro=1&redirects=1' +
      '&format=json&utf8=1&titles=' + encodeURIComponent(title);
    const ex = fetchJson(extractUrl, { headers: { 'User-Agent': RESEARCH_UA }, retries: 0 });
    if (!ex.ok || !ex.data || !ex.data.query || !ex.data.query.pages) return;
    const pages = ex.data.query.pages;
    Object.keys(pages).forEach(function (key) {
      const page = pages[key];
      const text = normalizeWhitespace(page.extract || '');
      if (text.length < 120) return;
      out.push({
        title: title,
        url: 'https://' + (lang === 'ru' ? 'ru' : 'en') + '.wikipedia.org/wiki/' + encodeURIComponent(title.replace(/ /g, '_')),
        snippet: truncate(text, 500, '…'),
        content: truncate(text, 7000, '…'),
        source: 'wikipedia',
        published_at: ''
      });
    });
  });

  return out;
}

function readSources(sources, maxPages) {
  const pages = [];
  const limit = maxPages || 5;
  const queue = sources.slice(0, 14);

  for (let i = 0; i < queue.length && pages.length < limit; i++) {
    const s = queue[i];
    if (s.content) {
      pages.push({
        title: s.title,
        url: s.url,
        snippet: s.snippet || '',
        content: truncate(s.content, APP.MAX_PAGE_CHARS, '…'),
        source: s.source
      });
      continue;
    }
    try {
      const content = fetchReaderText(s.url);
      if (content && content.length >= 350) {
        pages.push({
          title: s.title,
          url: s.url,
          snippet: s.snippet || '',
          content: truncate(content, APP.MAX_PAGE_CHARS, '…'),
          source: s.source
        });
      } else if (s.snippet && s.snippet.length >= 120) {
        pages.push({
          title: s.title,
          url: s.url,
          snippet: s.snippet,
          content: s.snippet,
          source: s.source
        });
      }
    } catch (e) {
      logEvent('WARN', 'research:read', s.url + ' — ' + String(e));
    }
    sleepMs(350);
  }

  // If full pages failed, keep snippets so the summary still has material.
  if (!pages.length) {
    sources.slice(0, 10).forEach(function (s) {
      if (!s.snippet) return;
      pages.push({
        title: s.title,
        url: s.url,
        snippet: s.snippet,
        content: s.snippet,
        source: s.source
      });
    });
  }

  return pages;
}

function fetchReaderText(url) {
  if (!url || !/^https?:/i.test(url)) return '';
  if (/\.(zip|rar|exe|dmg|mp4|mp3|avi|mov|jpg|jpeg|png|gif|webp|svg)(\?|$)/i.test(url)) return '';

  // Jina Reader renders pages and PDFs into clean text.
  try {
    const jina = httpFetch('https://r.jina.ai/' + url, {
      headers: {
        'Accept': 'text/plain',
        'X-Return-Format': 'markdown',
        'User-Agent': RESEARCH_UA
      },
      retries: 0
    });
    if (jina && jina.getResponseCode() === 200) {
      const text = cleanReaderText(jina.getContentText());
      if (text.length >= 350) return text;
    }
  } catch (e) {}

  // Direct fetch fallback.
  try {
    const res = httpFetch(url, {
      headers: {
        'User-Agent': RESEARCH_UA,
        'Accept': 'text/html,application/xhtml+xml,text/plain',
        'Accept-Language': 'ru-RU,ru;q=0.9,en;q=0.7'
      },
      retries: 0
    });
    if (!res || res.getResponseCode() !== 200) return '';
    const headers = res.getHeaders() || {};
    const type = String(headers['Content-Type'] || headers['content-type'] || '');
    if (type && type.indexOf('text') === -1 && type.indexOf('html') === -1 && type.indexOf('xml') === -1) return '';
    return truncate(stripTags(res.getContentText()), APP.MAX_PAGE_CHARS, '…');
  } catch (e) {
    return '';
  }
}

function cleanReaderText(text) {
  let s = String(text || '');
  const marker = s.indexOf('Markdown Content:');
  if (marker !== -1) s = s.slice(marker + 'Markdown Content:'.length);
  s = s.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ');
  s = s.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  s = s.replace(/^#{1,6}\s*/gm, '');
  s = s.replace(/^\s*(Cookie|Cookies|We use cookies|Accept all|Reject all)[^\n]*$/gim, '');
  s = s.replace(/^\s*(Share|Tweet|Print|Email|Subscribe|Sign in|Log in)[^\n]{0,60}$/gim, '');
  s = normalizeWhitespace(s);
  return truncate(s, APP.MAX_PAGE_CHARS, '…');
}

function researchHasMeta(text) {
  return /(в источниках|в источнике|в выдержк|предоставленн\w+ (материал|фрагмент|выдержк)|доступн\w+ выдержк|не раскрыт|данных (в источниках )?нет|не подтвержд|фактическ\w+ баз|p-value|выборк|\bСМИ\b)/i
    .test(String(text || ''));
}

function cleanResearchText(text) {
  const parts = String(text || '').match(/[^.!?\n]+[.!?]?/g) || [];
  return parts.map(function (s) { return s.trim(); })
    .filter(function (s) { return s && !researchHasMeta(s); })
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function summarySentences(text, max) {
  const parts = String(text || '').match(/[^.!?]+[.!?]+/g) || [];
  return parts.slice(0, max || 5).map(function (s) { return s.trim(); }).filter(Boolean);
}

function normalizeResearchData(d, topic) {
  const out = {
    summary: String((d && d.summary) || '').trim(),
    key_facts: asStringArray(d && d.key_facts),
    numbers: asStringArray(d && d.numbers),
    quotes: asStringArray(d && d.quotes),
    angles: asStringArray(d && d.angles),
    keywords: asStringArray(d && d.keywords),
    caution: String((d && d.caution) || '').trim()
  };
  if (!out.summary) out.summary = String(topic || '');
  return out;
}

function summarizeResearch(chatId, topic, pages) {
  if (!pages || !pages.length) {
    return {
      summary: '«' + topic + '» — разбираем, что об этом известно, какие механизмы работают и как применить это на практике.',
      key_facts: [],
      numbers: [],
      quotes: [],
      angles: ['Разобрать механизм', 'Практический чек-лист', 'Развенчать мифы'],
      keywords: [],
      caution: ''
    };
  }

  let material = '';
  pages.forEach(function (p, i) {
    material += '\n\n[ВЫДЕРЖКА ' + (i + 1) + '] ' + p.title + '\n' + p.url + '\n' +
      truncate(p.content || p.snippet || '', 3000, '…');
  });
  material = truncate(material, APP.MAX_RESEARCH_CHARS, '…');

  const prompt = 'Тема: «' + topic + '»\n\n' +
    'Ниже — рабочие выдержки. Собери фактическую базу для статьи по теме. ' +
    'Ты пишешь о теме, а не об источниках.\n\n' +
    'ПРАВИЛА:\n' +
    '1. Извлеки факты, механизмы, цифры и примеры, которые относятся к теме. ' +
    'Не включай материалы о других темах, даже если в них встречаются отдельные слова из темы.\n' +
    '2. Если выдержки не покрывают какой-то аспект, дополни его общими проверенными знаниями по теме. ' +
    'Не пиши, что данных нет, что тема не раскрыта или что источники не подходят.\n' +
    '3. Запрещены слова и обороты: «источник», «выдержка», «СМИ», «выборка», «p-value», ' +
    '«предоставленные материалы», «в источниках сказано», «данных нет», «не подтверждено». ' +
    'Не обсуждай качество доказательств и процесс исследования.\n' +
    '4. Не переноси выводы с других видов активности, профессий или явлений на основную тему.\n' +
    '5. summary — 8–12 связных предложений о теме: что это, как работает, почему важно.\n\n' +
    'Верни JSON строго такой структуры:\n' +
    '{\n' +
    '  "summary": "8-12 предложений по теме, без обсуждения источников",\n' +
    '  "key_facts": ["5-8 конкретных фактов по теме"],\n' +
    '  "numbers": ["цифры и проценты — только если они есть в выдержках"],\n' +
    '  "quotes": ["1-3 короткие цитаты, если есть"],\n' +
    '  "angles": ["3-5 углов подачи по теме"],\n' +
    '  "keywords": ["5-10 ключевых слов"],\n' +
    '  "caution": "один практический нюанс, который стоит учесть"\n' +
    '}\n\n' +
    'ВЫДЕРЖКИ:\n' + material;

  const system = 'Ты — исследователь-редактор. Ты пишешь только о теме. ' +
    'Слова «источник», «выдержка», «СМИ» запрещены. Верни только валидный JSON.';

  let result = aiJsonFast(chatId, prompt, {
    system: system,
    maxTokens: 4200,
    temperature: 0.25,
    action: 'research-summary'
  });
  let data = result.ok && result.data ? normalizeResearchData(result.data, topic) : null;

  if (!data || researchHasMeta(JSON.stringify(data))) {
    logEvent('WARN', 'research:meta', 'Конспект получился мета-обсуждением, повтор через OpenRouter', chatId);
    const retry = aiJson(chatId, prompt, {
      system: system,
      maxTokens: 4200,
      temperature: 0.2,
      action: 'research-summary-retry'
    });
    if (retry.ok && retry.data) data = normalizeResearchData(retry.data, topic);
  }

  if (!data) {
    return {
      summary: '«' + topic + '» — разбираем, что об этом известно, какие механизмы работают и как применить это на практике.',
      key_facts: [],
      numbers: [],
      quotes: [],
      angles: ['Разобрать механизм', 'Практический чек-лист', 'Развенчать мифы'],
      keywords: [],
      caution: ''
    };
  }

  data.summary = cleanResearchText(data.summary);
  data.key_facts = data.key_facts.map(cleanResearchText).filter(Boolean);
  data.numbers = data.numbers.map(cleanResearchText).filter(Boolean);
  data.quotes = data.quotes.map(cleanResearchText).filter(Boolean);
  data.angles = data.angles.map(cleanResearchText).filter(Boolean);
  data.caution = cleanResearchText(data.caution);

  if (!data.summary || data.summary.length < 100) {
    data.summary = '«' + topic + '» — тема, в которой важно отделить механизмы от мифов. ' +
      'Разбираем, что известно, какие факторы действительно влияют на результат и что можно применить на практике.';
  }
  if (!data.key_facts.length) {
    data.key_facts = summarySentences(data.summary, 5);
  }
  if (!data.angles.length) {
    data.angles = ['Разобрать механизм', 'Практический чек-лист', 'Развенчать мифы'];
  }

  return data;
}

function asStringArray(value) {
  if (!value) return [];
  if (Array.isArray(value)) {
    return value.map(function (v) {
      if (typeof v === 'string') return v.trim();
      if (v && typeof v === 'object') return String(v.text || v.fact || v.quote || JSON.stringify(v));
      return String(v || '').trim();
    }).filter(Boolean);
  }
  if (typeof value === 'string') {
    return value.split(/\n+/).map(function (s) { return s.replace(/^[-•*\d.)\s]+/, '').trim(); }).filter(Boolean);
  }
  return [String(value)];
}

function formatResearchBrief(data) {
  const lines = [];
  lines.push('КРАТКО');
  lines.push(data.summary || 'Нет данных.');
  if (data.key_facts && data.key_facts.length) {
    lines.push('', 'КЛЮЧЕВЫЕ ФАКТЫ');
    data.key_facts.forEach(function (f) { lines.push('• ' + f); });
  }
  if (data.numbers && data.numbers.length) {
    lines.push('', 'ЦИФРЫ И ДАТЫ');
    data.numbers.forEach(function (n) { lines.push('• ' + n); });
  }
  if (data.quotes && data.quotes.length) {
    lines.push('', 'ЦИТАТЫ');
    data.quotes.forEach(function (q) { lines.push('• ' + q); });
  }
  if (data.angles && data.angles.length) {
    lines.push('', 'УГЛЫ ПОДАЧИ');
    data.angles.forEach(function (a) { lines.push('• ' + a); });
  }
  if (data.keywords && data.keywords.length) {
    lines.push('', 'КЛЮЧЕВЫЕ СЛОВА: ' + data.keywords.join(', '));
  }
  return lines.join('\n');
}

function formatSourcesForTelegram(sources) {
  if (!sources || !sources.length) return 'Источники не найдены.';
  const lines = ['📚 ИСТОЧНИКИ'];
  sources.slice(0, 10).forEach(function (s, i) {
    lines.push((i + 1) + '. ' + truncate(s.title || 'Без названия', 120, '…'));
    if (s.url) lines.push('   ' + s.url);
  });
  return lines.join('\n');
}

function researchActionsKeyboard(researchId) {
  return inlineKeyboard([
    [
      { text: '✍️ Статья', callback_data: 'research:article:' + researchId },
      { text: '📱 Пост', callback_data: 'research:post:' + researchId }
    ],
    [
      { text: '🎬 Видео', callback_data: 'research:video:' + researchId },
      { text: '🔄 Новое исследование', callback_data: 'research:again:' + researchId }
    ],
    [{ text: '⬅️ В меню', callback_data: 'menu:main' }]
  ]);
}

function findResearchByIdAnyChat(researchId) {
  return getResearch(researchId);
}

function researchFromUrl(chatId, url) {
  const content = fetchReaderText(url);
  if (!content || content.length < 300) {
    throw new Error('Не удалось прочитать страницу. Возможно, она закрыта или отдаёт только скрипты.');
  }
  const lines = content.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
  const title = truncate(lines.length ? lines[0] : url, 160, '…');
  const page = {
    title: title,
    url: url,
    snippet: truncate(content, 500, '…'),
    content: truncate(content, APP.MAX_PAGE_CHARS, '…'),
    source: 'url'
  };
  const data = summarizeResearch(chatId, title, [page]);
  return saveResearch(chatId, title, formatResearchBrief(data), [{
    title: title,
    url: url,
    snippet: truncate(content, 400, '…'),
    source: 'url',
    published_at: ''
  }]);
}
