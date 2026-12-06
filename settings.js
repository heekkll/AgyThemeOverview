// Mounted inside the host settings dialog. The native sidebar and close button stay in place.
function createSettings(pluginVersion, palettes, getPreference, save, localize) {
  const t = (id, values) => localize(getPreference().locale, id, values);
  let view;
  let openOnMount = false;
  let audioStatus = 'idle';
  let release = {status: 'idle', revision: -1};
  const pendingKey = 'agy-pure:pending-update';
  let justUpdated = false;
  try {
    justUpdated = sessionStorage.getItem(pendingKey) === pluginVersion;
    if (justUpdated) sessionStorage.removeItem(pendingKey);
  } catch {}

  function updateRelease() {
    const {status, version, notes, detail, managed} = release;
    const busy = ['checking', 'installing', 'restarting'].includes(status);
    const apply = status === 'available';
    view.action.disabled = busy || release.revision < 0 || (apply && !managed);
    view.action.textContent = apply ? t('update.install') : t('update.check');
    const messages = {
      idle: justUpdated ? t('update.complete') : '',
      checking: t('update.checking'),
      current: t('update.current'),
      unpublished: t('update.unpublished'),
      available: t('update.available', {version}) +
        (managed ? '' : t('update.managedOnly')),
      installing: t('update.installing'),
      restarting: t('update.restarting'),
      error: t('update.failed') + (release.errorId ? t(release.errorId, release.errorValues) : detail || '')
    };
    view.status.textContent = messages[status] || '';
    view.notes.hidden = !apply;
    view.notes.querySelector('summary').textContent = t('update.notes');
    view.notes.querySelector('div').textContent = notes || t('update.noNotes');
  }

  function show(active, fromAccount = false) {
    view.content.toggleAttribute('data-agy-settings-active', active);
    view.sidebar.toggleAttribute('data-agy-settings-active', active);
    view.page.hidden = !active;
    if (active) {
      view.button.setAttribute('aria-current', 'page');
      if (release.status === 'available') view.notes.open = true;
      if (fromAccount && release.status === 'available') {
        view.status.focus({preventScroll: true});
        view.action.scrollIntoView({block: 'center'});
      } else {
        view.page.querySelector('h2').focus({preventScroll: true});
      }
    } else {
      view.button.removeAttribute('aria-current');
    }
  }

  function open(nativeButton) {
    if (view?.page.isConnected) {
      show(true, true);
    } else if (nativeButton?.isConnected) {
      openOnMount = true;
      nativeButton.click();
    }
  }

  function remove() {
    if (!view) return;
    show(false);
    view.sidebar.removeEventListener('click', view.onNavigate, true);
    view.entry.remove();
    view.page.remove();
    view.style.remove();
    view = undefined;
  }

  function update() {
    if (!view) return;
    const {locale, smoothing, palette, font, sidebarStyle, composerGlow, showContextUsage, showGeminiQuota, audioVisualizer} = getPreference();
    const title = t('settings.menuLabel');
    view.button.textContent = title;
    view.page.querySelector('#agy-plugin-settings-heading').textContent = title;
    view.page.querySelector('#agy-plugin-version-label').textContent = t('settings.version');
    view.page.querySelector('[for="agy-interface-language"]').textContent = t('settings.displayLanguage');
    view.page.querySelector('[for="agy-font-smoothing"]').textContent = t('settings.fontSmoothing');
    view.page.querySelector('[for="agy-color-palette"]').textContent = t('settings.colorScheme');
    view.page.querySelector('[for="agy-font-scheme"]').textContent = t('settings.fontScheme');
    view.page.querySelector('[for="agy-sidebar-style"]').textContent = t('settings.sidebarStyle');
    view.language.value = locale;
    view.smoothing.checked = smoothing;
    view.glow.labels[0].textContent = t('settings.composerGlow');
    view.glow.checked = composerGlow;
    view.page.querySelector('[for="agy-show-context-usage"]').textContent = t('settings.contextUsage');
    view.page.querySelector('[for="agy-show-gemini-quota"]').textContent = t('settings.sidebarGeminiQuota');
    view.contextUsage.checked = showContextUsage;
    view.geminiQuota.checked = showGeminiQuota;
    view.autoCheck.checked = getPreference().autoCheckUpdates;
    view.autoCheck.labels[0].textContent = t('settings.autoCheckUpdates');
    view.audio.checked = audioVisualizer;
    view.audio.labels[0].textContent = t('settings.audioVisualizer');
    const hint = {
      unsupported: t('audio.unsupported'),
      unavailable: t('audio.unavailable'),
      'build-error': t('audio.buildError'),
      starting: t('audio.starting')
    };
    if (/^Win/.test(navigator.platform)) {
      hint.starting = t('audio.windowsStarting');
      hint.unavailable = t('audio.windowsUnavailable');
      hint['build-error'] = t('audio.windowsBuildError');
    }
    view.audioHint.textContent = (audioVisualizer && hint[audioStatus]) ||
      t('audio.description');
    for (const option of view.palette.options) option.textContent = palettes[option.value].label[locale];
    view.palette.value = palette;
    for (const option of view.font.options) option.textContent = t('font.' + option.value);
    view.font.value = font;
    for (const option of view.sidebarStyle.options) option.textContent = t('sidebarStyle.' + option.value);
    view.sidebarStyle.value = sidebarStyle;
    updateRelease();
  }

  function mount() {
    const sidebar = document.querySelector('[data-testid="settings-sidebar"]');
    const anchor = sidebar?.querySelector('[data-testid="settings-nav-item-Appearance"]')?.parentElement;
    const content = sidebar?.closest('[data-split-root]')?.querySelector(':scope > [data-split-fill-edge]');
    if (view && view.sidebar === sidebar && view.content === content && view.entry.isConnected && view.page.isConnected) return;
    remove();
    if (!anchor || !content) return;

    const entry = document.createElement('div');
    entry.className = 'relative group/nav-item mx-2';
    entry.dataset.agyPluginSettings = '';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'w-full rounded-lg px-2 py-1 text-left text-secondary-foreground hover:bg-sidebar-muted';
    button.setAttribute('aria-controls', 'agy-plugin-settings-page');
    entry.append(button);

    const page = document.createElement('section');
    page.id = 'agy-plugin-settings-page';
    page.dataset.agyPluginSettings = '';
    page.hidden = true;
    page.setAttribute('aria-labelledby', 'agy-plugin-settings-heading');
    page.innerHTML = `<div class="mx-auto w-full max-w-2xl">
      <h2 id="agy-plugin-settings-heading" tabindex="-1"></h2>
      <div class="agy-setting"><label for="agy-interface-language"></label>
        <select id="agy-interface-language">
          <option value="en" lang="en">English</option>
          <option value="zh-CN" lang="zh-CN">简体中文</option>
          <option value="zh-TW" lang="zh-TW">繁體中文</option>
          <option value="ja" lang="ja">日本語</option>
          <option value="ko" lang="ko">한국어</option>
        </select></div>
      <div class="agy-setting"><label for="agy-font-smoothing"></label>
        <input id="agy-font-smoothing" type="checkbox" role="switch"></div>
      <div class="agy-setting"><label for="agy-color-palette"></label>
        <select id="agy-color-palette"></select></div>
      <div class="agy-setting"><label for="agy-font-scheme"></label>
        <select id="agy-font-scheme"></select></div>
      <div class="agy-setting"><label for="agy-sidebar-style"></label>
        <select id="agy-sidebar-style"></select></div>
      <div class="agy-setting"><label for="agy-composer-glow"></label>
        <input id="agy-composer-glow" type="checkbox" role="switch"></div>
      <div class="agy-setting"><label for="agy-show-context-usage"></label>
        <input id="agy-show-context-usage" type="checkbox" role="switch"></div>
      <div class="agy-setting"><label for="agy-show-gemini-quota"></label>
        <input id="agy-show-gemini-quota" type="checkbox" role="switch"></div>
      <div class="agy-setting"><div><label for="agy-audio-visualizer"></label>
        <div id="agy-audio-hint" role="status"></div></div>
        <input id="agy-audio-visualizer" type="checkbox" role="switch" aria-describedby="agy-audio-hint"></div>
      <div class="agy-setting"><span>GitHub</span>
        <a href="https://github.com/heekkll/AgyThemeOverview" target="_blank" rel="noopener noreferrer">github.com/heekkll/AgyThemeOverview</a></div>
      <div class="agy-setting"><label for="agy-auto-check-updates"></label>
        <input id="agy-auto-check-updates" type="checkbox" role="switch"></div>
      <div class="agy-setting"><span id="agy-plugin-version-label"></span>
        <div class="agy-update-actions"><span id="agy-plugin-version"></span><button type="button" id="agy-update-action"></button></div></div>
      <div role="status" tabindex="-1" class="agy-update-status"></div>
      <details class="agy-update-notes" hidden><summary></summary><div></div></details>
    </div>`;
    page.querySelector('#agy-plugin-version').textContent = 'v' + pluginVersion;
    const style = document.createElement('style');
    style.textContent = `
      [data-agy-settings-active][data-split-fill-edge] > :not(#agy-plugin-settings-page) { display: none !important; }
      [data-testid="settings-sidebar"][data-agy-settings-active] [data-testid^="settings-nav-item-"].bg-sidebar-secondary { background: transparent; }
      [data-agy-plugin-settings] button[aria-current="page"] { background: var(--sidebar-secondary); color: var(--foreground); }
      #agy-plugin-settings-page { box-sizing: border-box; height: 100%; width: 100%; overflow: auto; padding: 2rem clamp(1rem, 4vw, 3rem); }
      #agy-plugin-settings-heading { margin: 0 0 1rem; font-size: 1.25rem; font-weight: 600; outline: none; }
      .agy-setting { display: flex; align-items: center; justify-content: space-between; gap: 1rem; min-height: 3.25rem; border-bottom: 1px solid var(--border); }
      .agy-setting a { color: var(--link, currentColor); overflow-wrap: anywhere; text-decoration: underline; text-underline-offset: .15em; }
      #agy-audio-hint { font-size: .85em; color: var(--muted-foreground); margin: .2rem 0 .4rem; }
      .agy-update-actions { display: flex; align-items: center; gap: .75rem; }
      .agy-update-actions button { padding: .3rem .65rem; border: 1px solid var(--border); border-radius: .5rem; cursor: pointer; }
      .agy-update-actions button:disabled { opacity: .6; cursor: default; }
      .agy-update-status:not(:empty), .agy-update-notes { margin-top: .65rem; }
      .agy-update-notes div { white-space: pre-wrap; overflow-wrap: anywhere; }
      .agy-setting select { font: inherit; color: inherit; background: var(--card); border: 1px solid var(--border); border-radius: .5rem; padding: .3rem .6rem; }
      .agy-setting input { appearance: none; display: inline-flex; align-items: center; width: 2.25rem; height: 1.35rem; padding: 2px; border: 1px solid var(--border); border-radius: 2rem; background: var(--muted); cursor: pointer; }
      .agy-setting input::before { content: ""; width: .95rem; height: .95rem; border-radius: 50%; background: var(--muted-foreground); }
      .agy-setting input:checked { justify-content: flex-end; background: var(--foreground); }
      .agy-setting input:checked::before { background: var(--background); }
      .agy-setting :is(input, select):focus-visible { outline: 2px solid var(--foreground); outline-offset: 2px; }
    `;
    const action = page.querySelector('#agy-update-action');
    const status = page.querySelector('.agy-update-status');
    const notes = page.querySelector('.agy-update-notes');
    action.addEventListener('click', event => {
      if (!event.isTrusted || action.disabled) return;
      const apply = release.status === 'available' && release.managed;
      if (apply) {
        try { sessionStorage.setItem(pendingKey, release.version); } catch {}
      }
      justUpdated = false;
      window.__agyPureUpdate(apply ? 'apply:' + release.version : 'check');
      release = {...release, status: apply ? 'installing' : 'checking'};
      updateRelease();
    });
    const autoCheck = page.querySelector('#agy-auto-check-updates');
    autoCheck.addEventListener('change', () => save({autoCheckUpdates: autoCheck.checked}));
    const audio = page.querySelector('#agy-audio-visualizer');
    const audioHint = page.querySelector('#agy-audio-hint');
    audio.addEventListener('change', () => save({audioVisualizer: audio.checked}));
    const language = page.querySelector('#agy-interface-language');
    const smoothing = page.querySelector('#agy-font-smoothing');
    if (/^Win/.test(navigator.platform)) smoothing.closest('.agy-setting').style.display = 'none';
    const palette = page.querySelector('#agy-color-palette');
    for (const id of Object.keys(palettes)) palette.add(new Option(palettes[id].label.en, id));
    const font = page.querySelector('#agy-font-scheme');
    for (const id of ['system', 'harmony', 'misans', 'noto', 'wenkai', 'macos']) font.add(new Option(id, id));
    const sidebarStyle = page.querySelector('#agy-sidebar-style');
    for (const id of ['amber', 'glacier', 'card', 'gold', 'plain']) sidebarStyle.add(new Option(id, id));
    const glow = page.querySelector('#agy-composer-glow');
    glow.addEventListener('change', () => save({composerGlow: glow.checked}));
    const contextUsage = page.querySelector('#agy-show-context-usage');
    const geminiQuota = page.querySelector('#agy-show-gemini-quota');
    language.addEventListener('change', () => save({locale: language.value}));
    smoothing.addEventListener('change', () => save({smoothing: smoothing.checked}));
    palette.addEventListener('change', () => save({palette: palette.value}));
    font.addEventListener('change', () => save({font: font.value}));
    sidebarStyle.addEventListener('change', () => save({sidebarStyle: sidebarStyle.value}));
    contextUsage.addEventListener('change', () => save({showContextUsage: contextUsage.checked}));
    geminiQuota.addEventListener('change', () => save({showGeminiQuota: geminiQuota.checked}));
    const onNavigate = event => {
      if (!page.hidden && !entry.contains(event.target) && event.target.closest('button, a, input')) show(false);
    };
    view = {sidebar, content, entry, button, page, style, language, smoothing, palette, font, sidebarStyle, glow, contextUsage, geminiQuota, audio, audioHint, autoCheck, action, status, notes, onNavigate};
    button.addEventListener('click', () => show(true));
    sidebar.addEventListener('click', onNavigate, true);
    document.head.append(style);
    anchor.parentElement.append(entry);
    content.append(page);
    update();
    if (openOnMount || justUpdated) show(true, openOnMount);
    openOnMount = false;
  }
  function setUpdateState(state) {
    const newVersion = state.status === 'available' && (release.status !== 'available' || release.version !== state.version);
    release = state;
    document.documentElement.toggleAttribute('data-agy-update-available', state.status === 'available');
    if (view && newVersion) view.notes.open = true;
    if (state.status === 'error') {
      try { sessionStorage.removeItem(pendingKey); } catch {}
    }
    if (view) updateRelease();
  }
  function setAudioStatus(value) {
    if (audioStatus === value) return;
    audioStatus = value;
    update();
  }
  return {mount, open, update, remove, setUpdateState, setAudioStatus, get revision() { return release.revision; }, detached: () => view && (!view.entry.isConnected || !view.page.isConnected)};
}
