import {spawnSync} from 'node:child_process';
import palettes from './palettes.json' with {type: 'json'};

function readSystemLocaleRaw() {
  if (process.platform === 'darwin') {
    return spawnSync('/usr/bin/defaults', ['read', '-g', 'AppleLanguages'], {
      encoding: 'utf8', timeout: 2000
    }).stdout;
  }
  if (process.platform === 'win32') {
    try {
      return Intl.DateTimeFormat().resolvedOptions().locale;
    } catch {
      return '';
    }
  }
  return '';
}

// Read the first OS UI language, independently of the shell or service's locale.
export function systemDefaultLocale(rawLocale = readSystemLocaleRaw()) {
  if (typeof rawLocale !== 'string') return 'en';
  const trimmed = rawLocale.trimStart();
  const match = trimmed.startsWith('(')
    ? /^\(\s*"?([\w-]+)/.exec(trimmed)
    : /^"?([a-zA-Z][\w-]*)/.exec(trimmed);
  const first = match?.[1] ?? '';
  const [language, ...parts] = first.toLowerCase().split(/[-_]/);
  if (language === 'ja' || language === 'ko') return language;
  if (!['zh', 'yue', 'cmn'].includes(language)) return 'en';
  if (parts.includes('hans')) return 'zh-CN';
  if (parts.includes('hant') || parts.some(part => ['tw', 'hk', 'mo'].includes(part))) return 'zh-TW';
  return language === 'yue' ? 'zh-TW' : 'zh-CN';
}

// This function is also embedded in the renderer. Older files contain only locale and time.
export function normalizePreference(value, catalog = palettes) {
  if (!value || !['zh-CN', 'zh-TW', 'en', 'ja', 'ko'].includes(value.locale) ||
      !Number.isSafeInteger(value.time) || value.time < 0) return null;
  const {palette = 'classic', font = 'system', sidebarStyle = 'amber', pinnedProjects = [], smoothing = true, composerGlow = true, showContextUsage = true, showGeminiQuota = true, audioVisualizer = false, autoCheckUpdates = true} = value;
  if (typeof palette !== 'string' || !Object.hasOwn(catalog, palette) ||
      typeof font !== 'string' || !['system', 'harmony', 'misans', 'noto', 'wenkai', 'macos'].includes(font) ||
      typeof sidebarStyle !== 'string' || !['amber', 'glacier', 'card', 'gold', 'plain'].includes(sidebarStyle) ||
      !Array.isArray(pinnedProjects) || pinnedProjects.length > 50 ||
      !pinnedProjects.every(id => typeof id === 'string' && id.length > 0 && id.length <= 128) ||
      typeof smoothing !== 'boolean' ||
      typeof composerGlow !== 'boolean' || typeof showContextUsage !== 'boolean' || typeof showGeminiQuota !== 'boolean' ||
      typeof audioVisualizer !== 'boolean' || typeof autoCheckUpdates !== 'boolean') return null;
  return {locale: value.locale, palette, font, sidebarStyle, pinnedProjects: [...new Set(pinnedProjects)], smoothing, composerGlow, showContextUsage, showGeminiQuota, audioVisualizer, autoCheckUpdates, time: value.time};
}
