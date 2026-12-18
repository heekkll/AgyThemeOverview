import palettes from './palettes.json' with {type: 'json'};

// Keep the menu's action map and recursive serializer intact. Its minified
// function name changes between builds, and 2.41+ prefers d.nativeLabel??d.label.
const menuSerializer = /\(a,b,c="cmi"\)\{return a\.map\(\(d,f\)=>\{f=d\.id\|\|`\$\{c\}-\$\{f\}`;d\.onClick&&b\.set\(f,d\.onClick\);var g=\{id:f,label:(?<expr>d\.nativeLabel\?\?d\.label|d\.label),/g;

// The picker reads the seed. The renderer filters out default-valued overrides
// before applying the palette, so both sites must match the same build.
const darkSeed = /(?<![\w$])(?<seed>[\w$]+)=\{background:"#070708",foreground:"#FFFFFF",primary:"#2F71E3"\}/g;
const lightSeed = /(?<![\w$])(?<seed>[\w$]+)=\{background:"#FFFFFF",foreground:"#0A0A0C",primary:"#2F75C3"\}/g;
const inlineDefault = /[\w$]+\[(?<mode>[\w$]+)\]\.includes\([\w$]+\[\k<mode>\]\?\?""\)/;
// 2.40 extracts the same default-preset check into a helper. Verify its
// implementation before treating a two-argument call as the default check.
const defaultCall = /(?<helper>[\w$]+)\((?<mode>[\w$]+),[\w$]+\[\k<mode>\]\)/;
const defaultHelper = /function ([\w$]+)\(([\w$]+),([\w$]+)\)\{return [\w$]+\[\2\]\.includes\(\3\?\?""\)\}/g;

function palettePattern(condition) {
  return new RegExp(String.raw`(?<![\w$])(?<values>[\w$]+)=(?<isDefault>${condition.source})` +
    String.raw`\s*\?\s*[\w$]+\((?<custom>[\w$]+),\s*\k<mode>\)\s*:\s*\k<custom>\?\?\{\};(?<apply>[\w$]+\((?:[\w$]+,\s*){3}\k<values>\);)`, 'g');
}

const inlinePalette = palettePattern(inlineDefault);
const helperPalette = palettePattern(defaultCall);

function uniqueMatch(source, pattern) {
  const matches = source.matchAll(pattern);
  const first = matches.next().value;
  return first && matches.next().done ? first : undefined;
}

export function patchWorkbenchScript(source, initialPalette = 'classic', themes = palettes) {
  const seed = uniqueMatch(source, darkSeed);
  const light = uniqueMatch(source, lightSeed);
  const renderer = uniqueMatch(source, inlinePalette) ?? uniqueMatch(source, helperPalette);
  const helper = renderer?.groups.helper;
  const darkPresetPatched = Boolean(seed && renderer && (!helper || uniqueMatch(source, defaultHelper)?.[1] === helper));
  const menuMatch = uniqueMatch(source, menuSerializer);
  const menuPatched = Boolean(menuMatch);
  // The themed permission trigger sits on the left of the composer. Let the
  // native positioner align to that edge and handle collisions and submenus.
  let body = source.replace('align:"end",offset:6,"data-testid":"permissions-menu"',
    'align:"start",offset:6,"data-testid":"permissions-menu"');
  // This summary reuses the same button after completion. Expose the component's
  // native isActive flag on its label, independent of its caption or expanded state.
  body = body.replace(/(className:"text-muted-foreground truncate min-w-0")\},([\w$]+\),dataTestId:"worked-for-collapsible",defaultExpanded:[\w$]+,isActive:([\w$]+)\b)/,
    '$1,"data-agy-live-summary":$3?"":void 0},$2');
  // Keep the host's active-item scrolling and overflow arrows in step with the themed rows.
  const railMetrics = /(for\(let [\w$]+ of [\w$]+\)[\w$]+=)([\w$]+\.kind==="dot"\?\d+:\d+)(?=,[^{};]{1,160};return\{contentHeight:[\w$]+,itemTop:[\w$]+,itemHeight:[\w$]+\})/g;
  const metrics = uniqueMatch(body, railMetrics);
  if (metrics) {
    const spacing = 'parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--agy-turn-spacing"))';
    body = body.slice(0, metrics.index) + `const agySpacing=${spacing};${metrics[1]}agySpacing||(${metrics[2]})` +
      body.slice(metrics.index + metrics[0].length);
  }
  if (darkPresetPatched) {
    const {mode, isDefault, values, apply} = renderer.groups;
    const defaultBackground = (appearance, name) =>
      `if(${mode}==="${appearance}"&&${isDefault}&&!${values}.background)${values}={...${values},background:${name}.background};`;
    // The host rereads these seeds when opening Appearance or applying a preset.
    // Before the renderer mounts, use the preference supplied by the loader.
    const withBackground = (match, index) => {
      const initialColor = (themes[initialPalette] ?? themes.classic).colors.canvas[index];
      const getter = `get background(){return globalThis.__agyPureLanguage?.paletteCanvas?.[${index}]??${JSON.stringify(initialColor)}}`;
      return match[0].replace(/background:"#[0-9A-F]+"/, () => getter);
    };
    let useSeed = defaultBackground('dark', seed.groups.seed);
    if (light) {
      useSeed += defaultBackground('light', light.groups.seed);
      body = body.replace(light[0], () => withBackground(light, 0));
    }
    body = body.replace(seed[0], () => withBackground(seed, 1))
      .replace(renderer[0], () => renderer[0].slice(0, -apply.length) + useSeed + apply);
  }
  if (menuPatched) {
    const expr = menuMatch.groups.expr;
    const target = menuMatch[0];
    const replacement = target.replace(`label:${expr},`, `label:globalThis.__agyPureLanguage?.menuLabel(d.id,${expr})??${expr},`);
    body = body.replace(target, () => replacement);
  }
  return { body, darkPresetPatched, menuPatched };
}

export function themeWorkbenchScript(source) {
  return patchWorkbenchScript(source).body;
}

export async function themeWorkbenchResource(command, event, url, onWarning, initialPalette, themes) {
  const id = {requestId: event.requestId};
  let supplied = false;
  try {
    if (event.request.url !== url || event.request.method !== 'GET' || event.responseStatusCode !== 200) return;
    const result = await command('Fetch.getResponseBody', id);
    const script = result.base64Encoded ? Buffer.from(result.body, 'base64').toString('utf8') : result.body;
    const { body, darkPresetPatched, menuPatched } = patchWorkbenchScript(script, initialPalette, themes);
    if (!darkPresetPatched || !menuPatched) {
      const skipped = [!darkPresetPatched && '默认深色预设', !menuPatched && '原生右键菜单翻译'].filter(Boolean).join('、');
      onWarning?.(`当前 Antigravity 的 /main.js 特征与预期不完全匹配，已自动跳过：${skipped}。`);
    }
    if (body === script) return;
    const responseHeaders = event.responseHeaders.filter(({name}) => !/^(content-length|content-encoding|transfer-encoding|etag|content-md5|digest|cache-control)$/i.test(name));
    responseHeaders.push({name:'Cache-Control', value:'no-store'});
    await command('Fetch.fulfillRequest', {...id, responseCode:200, responseHeaders, body:Buffer.from(body).toString('base64')});
    supplied = true;
  } finally {
    if (!supplied) await command('Fetch.continueRequest', id);
  }
}
