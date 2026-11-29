import {readFile} from 'node:fs/promises';
import english from './en.json' with {type: 'json'};

export const locales = ['en', 'zh-CN', 'zh-TW', 'ja', 'ko'];

export async function readCatalog(locale) {
  const file = (locales.includes(locale) ? locale : 'en') + '.json';
  return JSON.parse(await readFile(new URL(file, import.meta.url), 'utf8'));
}

// Also embedded in the renderer. Insert runtime values exactly once and verbatim.
export function formatMessage(template, values) {
  if (!values || typeof template !== 'string') return template;
  return template.replace(/\{([a-zA-Z]\w*)\}/g, (placeholder, key) =>
    Object.hasOwn(values, key) ? String(values[key]) : placeholder);
}

export function pluginError(messageId, messageValues, options) {
  const error = new Error(formatMessage(english.plugin[messageId], messageValues), options);
  return Object.assign(error, {messageId, messageValues});
}
