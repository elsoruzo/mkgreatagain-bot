/**
 * AI CONTENT STUDIO — Telegram bot for style-matched research & content.
 * Version 5.0.0
 *
 * Free-first stack:
 *  - OpenRouter :free models for text, JSON, vision and editing
 *  - Pollinations API key for Flux images, Veo/Seedance video and TTS
 *  - DuckDuckGo + Google News RSS + Wikipedia + Jina Reader for research
 *  - Google Sheets as the database, Drive for media, Docs for the style book
 */

const APP = {
  NAME: 'AI Content Studio',
  VERSION: '5.4.16',

  // OpenRouter free models (verified working on 2026-12-05)
  DEFAULT_TEXT_MODEL: 'nvidia/nemotron-3-ultra-550b-a55b:free',
  TEXT_MODELS: [
    'nvidia/nemotron-3-ultra-550b-a55b:free',
    'baidu/ernie-5.5-flash-preview:free',
    '~recursive/flint-latest:free'
  ],
  DEFAULT_VISION_MODEL: 'particle-ai/particle-1:free',
  VISION_MODELS: [
    'particle-ai/particle-1:free',
    'google/gemma-4-26b-a4b-it:free',
    'google/gemma-4-31b-it:free'
  ],

  // Pollinations
  IMAGE_MODEL: 'black-forest-labs/flux.1-schnell',
  IMAGE_MODEL_FALLBACK: 'black-forest-labs/flux.1-schnell',
  VIDEO_MODEL: 'google/veo-3.1-fast',
  VIDEO_MODEL_FALLBACK: 'bytedance/seedance-2.0-fast',
  VIDEO_DURATION: 4,
  // Free video: LTX Video 0.9.8 Distilled on a public Hugging Face Space.
  VIDEO_PROVIDER: 'ltx',
  LTX_VIDEO_SPACE: 'https://lightricks-ltx-video-distilled.hf.space',
  LTX_VIDEO_MODEL: 'LTX Video 0.9.8 13B Distilled',
  LTX_VIDEO_DURATION: 4,
  LTX_VIDEO_HEIGHT: 704,
  LTX_VIDEO_WIDTH: 512,
  TTS_VOICE: 'nova',
  POLLINATIONS_TEXT_MODEL: 'openai/gpt-5.4-nano',

  // Multi-user quotas. Own keys have higher limits, shared keys are capped.
  FREE_AI_PER_DAY: 12,
  PRO_AI_PER_DAY: 150,
  FREE_IMAGES_PER_DAY: 6,
  PRO_IMAGES_PER_DAY: 80,
  SHARED_AI_PER_DAY: 300,
  SHARED_IMAGES_PER_DAY: 180,
  SHARED_OPENROUTER_PER_DAY: 45,
  RATE_LIMIT_MESSAGES_PER_MIN: 20,
  SHARED_VIDEO_ENABLED: true,

  // Free mode: works without personal API keys.
  // Providers are tried in order. Groq/Gemini need one shared free key in
  // Script Properties (GROQ_API_KEY / GEMINI_API_KEY); Pollinations already
  // has a shared key in this deployment and also has an anonymous fallback.
  FREE_MODE_ENABLED: true,
  FREE_MODE_PROVIDERS: ['groq', 'gemini', 'pollinations'],
  KEY_PROVIDERS: ['openrouter', 'pollinations', 'groq', 'gemini'],
  FREE_MODE_PER_DAY: 0,          // 0 = no per-user daily cap (rate limit still applies)
  FREE_MODE_IMAGES_PER_DAY: 30,  // generous fair-use cap for no-key image generation
  SHARED_FREE_PER_DAY: 3000,     // safety cap for the whole bot
  GROQ_MODEL: 'llama-3.3-70b-versatile',
  GEMINI_MODEL: 'gemini-2.5-flash',
  POLLINATIONS_FREE_MAX_TOKENS: 1400,
  POLLINATIONS_FREE_MAX_PROMPT_CHARS: 15000,

  // Limits
  MAX_STYLE_SAMPLES: 40,
  MAX_STYLE_CHARS: 26000,
  MAX_RESEARCH_SOURCES: 7,
  MAX_PAGE_CHARS: 7000,
  MAX_RESEARCH_CHARS: 20000,
  MAX_TG_TEXT: 3900,
  MAX_IMAGES_PER_DRAFT: 4,
  MAX_POST_CHARS: 1400,
  MIN_ARTICLE_CHARS: 6000,
  MAX_ARTICLE_CHARS: 9000,
  MAX_VIDEO_SCENES: 6,
  QUEUE_BATCH: 2,
  QUEUE_MAX_RUNTIME_MS: 4.5 * 60 * 1000,
  PIPELINE_STAGE_BUDGET_MS: 2 * 60 * 1000,
  PIPELINE_STALE_MINUTES: 8,
  CACHE_TTL_SECONDS: 21600,

  // Research
  RESEARCH_REUSE_HOURS: 24,
  STYLE_PROFILE_TTL_DAYS: 7
};

const SHEETS = {
  SETTINGS: 'Settings',
  STYLE_SAMPLES: 'StyleSamples',
  STYLE_PROFILE: 'StyleProfile',
  RESEARCH: 'Research',
  DRAFTS: 'Drafts',
  PUBLISHED: 'Published',
  QUEUE: 'Queue',
  PIPELINE_JOBS: 'PipelineJobs',
  VIDEO_JOBS: 'VideoJobs',
  USAGE: 'Usage',
  LOGS: 'Logs',
  USER_KEYS: 'UserKeys'
};

const HEADERS = {
  Settings: ['chat_id', 'text_model', 'vision_model', 'channel_id', 'channel_title', 'autopublish', 'language', 'state', 'state_data', 'updated_at'],
  StyleSamples: ['id', 'chat_id', 'created_at', 'kind', 'text', 'image_url', 'analysis', 'source'],
  StyleProfile: ['chat_id', 'updated_at', 'profile_json', 'summary', 'samples_count'],
  Research: ['id', 'chat_id', 'created_at', 'topic', 'brief', 'sources_json', 'status'],
  Drafts: ['id', 'chat_id', 'created_at', 'type', 'topic', 'title', 'body', 'images_json', 'video_url', 'video_file_id', 'video_prompt', 'video_script', 'telegraph_url', 'research_id', 'status', 'message_id', 'language'],
  Published: ['id', 'created_at', 'chat_id', 'type', 'topic', 'body', 'media_json'],
  Queue: ['timestamp', 'chat_id', 'payload', 'status', 'attempts', 'update_id'],
  PipelineJobs: ['id', 'chat_id', 'type', 'topic', 'language', 'status', 'stage', 'research_id', 'draft_id', 'data_json', 'options_json', 'progress_message_id', 'attempts', 'error', 'created_at', 'updated_at'],
  VideoJobs: ['id', 'chat_id', 'draft_id', 'job_id', 'status', 'prompt', 'model', 'created_at', 'result_url', 'message_id'],
  Usage: ['timestamp', 'chat_id', 'action', 'model', 'prompt_tokens', 'completion_tokens', 'cost'],
  Logs: ['timestamp', 'level', 'chat_id', 'action', 'message'],
  UserKeys: ['chat_id', 'openrouter_key', 'pollinations_key', 'name', 'username', 'created_at', 'updated_at', 'last_seen', 'groq_key', 'gemini_key']
};

const UI = {
  OK: '✅',
  ERR: '❌',
  WARN: '⚠️',
  INFO: 'ℹ️',
  AI: '🧠',
  RESEARCH: '🔎',
  IMAGE: '🖼️',
  VIDEO: '🎬',
  STYLE: '✍️',
  PUBLISH: '📢',
  EDIT: '✏️',
  REGEN: '🔄',
  BACK: '⬅️',
  NEXT: '➡️'
};

function prop(name, fallback) {
  const value = PropertiesService.getScriptProperties().getProperty(name);
  return (value === null || value === undefined || value === '') ? (fallback || '') : value;
}

function setProp(name, value) {
  PropertiesService.getScriptProperties().setProperty(name, String(value));
}

function hasProp(name) {
  return !!prop(name);
}

function appLanguage(chatId) {
  const settings = getSettings(chatId);
  return settings.language || 'ru';
}

function defaultSettings() {
  return {
    text_model: APP.DEFAULT_TEXT_MODEL,
    vision_model: APP.DEFAULT_VISION_MODEL,
    channel_id: '',
    channel_title: '',
    autopublish: 'off',
    language: 'ru',
    state: '',
    state_data: ''
  };
}
