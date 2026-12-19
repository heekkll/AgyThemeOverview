// Invoked inside a verified Antigravity document by the local loader.
function mountSidebar(css, version, localize, capabilities = {}) {
  const navSelector = '[data-testid="sidebar-split"] [role="navigation"]';
  const nav = document.querySelector(navSelector);
  if (!document.querySelector('.agy-shell,.settings-modal-container')) return null;
  const previous = globalThis.__agyPureSidebar;
  if (previous?.version === version && previous.nav === nav) return version;
  previous?.remove();
  const root = document.documentElement;
  root.dataset.agyPlatform = /Win/i.test(navigator.platform || navigator.userAgent) ? 'win32' : 'darwin';
  const t = (id, values) => localize(root.lang, id, values);
  const style = document.createElement('style');
  style.id = 'agy-pure-sidebar-style';
  style.textContent = css;
  document.head.append(style);
  root.setAttribute('data-agy-pure-sidebar', /^Win/.test(navigator.platform) ? 'windows' : '');
  if (!nav) {
    globalThis.__agyPureSidebar = {nav, version, remove() {
      style.remove();
      root.removeAttribute('data-agy-pure-sidebar');
      delete root.dataset.agyPlatform;
      delete globalThis.__agyPureSidebar;
    }};
    return version;
  }
  const observer = new ResizeObserver(([entry]) => {
    const width = entry.borderBoxSize[0]?.inlineSize ?? nav.offsetWidth;
    root.style.setProperty('--agy-pure-width', width + 'px');
  });
  observer.observe(nav);

  // Animate only the title under the pointer (or keyboard focus). Its available
  // width changes when actions appear, the sidebar resizes, or a row is recycled.
  const titleMotion = matchMedia('(min-width: 760px) and (prefers-reduced-motion: no-preference)');
  const titleSelector = 'span.truncate.inline-block.text-left';
  let activeRow, activeTitle, titleAnimation, titleFrame, measurement;
  const titleSize = new ResizeObserver(queueTitle);
  const titleChanges = new MutationObserver(queueTitle);
  function queueTitle() {
    if (!titleFrame) titleFrame = requestAnimationFrame(measureTitle);
  }
  function measureTitle() {
    titleFrame = 0;
    const row = titleMotion.matches && (nav.querySelector('.agy-sidebar-row:hover') ||
      nav.querySelector('.agy-sidebar-row:has(:focus-visible)'));
    if (row !== activeRow) {
      titleChanges.disconnect();
      activeRow = row;
      if (row) titleChanges.observe(row, {subtree:true, childList:true, characterData:true});
    }
    const title = row && row.querySelector(titleSelector);
    if (title !== activeTitle) {
      titleAnimation?.cancel();
      titleSize.disconnect();
      activeTitle = title;
      measurement = undefined;
      if (title) titleSize.observe(title);
    }
    if (!title) return;
    const range = document.createRange();
    range.selectNodeContents(title);
    const overflow = Math.max(0, range.getBoundingClientRect().width - title.clientWidth);
    const key = [row.dataset.cascadeId, title.textContent, Math.round(overflow)].join('/');
    if (key === measurement) return;
    measurement = key;
    titleAnimation?.cancel();
    if (overflow < 1) return;
    const speed = parseFloat(getComputedStyle(title).fontSize) * 2;
    titleAnimation = title.animate([{textIndent:'0px'}, {textIndent:-overflow + 'px'}], {
      delay:350, duration:overflow / speed * 1000, easing:'cubic-bezier(.49,.6,.7,1)', fill:'forwards'
    });
  }
  const titleEvents = ['pointerover', 'pointerout', 'focusin', 'focusout'];
  for (const event of titleEvents) nav.addEventListener(event, queueTitle);
  titleMotion.addEventListener('change', queueTitle);
  queueTitle();

  // Project children are virtual rows, positioned independently rather than in a
  // collapsible container. Clip them at one moving edge without changing their measurements.
  const foldMotion = matchMedia('(min-width: 760px) and (prefers-reduced-motion: no-preference)');
  const foldTiming = {duration: 300, easing: 'cubic-bezier(.19,1,.22,1)'};
  const folds = new Map();
  const movingLists = new Map();
  function animateProject(event) {
    const header = event.target.closest?.('[data-testid="project-header"]');
    if (!header || !foldMotion.matches) return;
    const headRow = header.closest('[data-index]');
    const list = headRow?.parentElement;
    if (!list) return;
    const expanded = () => header.getAttribute('aria-expanded') === 'true';
    const wasOpen = expanded();
    function children() {
      const rows = [];
      for (let row = headRow.nextElementSibling; row?.hasAttribute('data-index'); row = row.nextElementSibling) {
        if (row.querySelector('[data-testid="project-header"],[data-testid="section-header"]')) break;
        rows.push(row);
      }
      return rows;
    }
    const before = children();
    list.classList.add('agy-project-folding');
    // Resolve the old transforms before React commits the new virtual positions.
    const anchor = headRow.getBoundingClientRect().bottom;
    const oldTops = before.map(row => row.getBoundingClientRect().top - anchor);
    clearTimeout(movingLists.get(list));
    movingLists.set(list, setTimeout(() => {
      list.classList.remove('agy-project-folding');
      movingLists.delete(list);
    }, foldTiming.duration + 80));

    requestAnimationFrame(() => {
      if (!header.isConnected || !style.isConnected || !foldMotion.matches || expanded() === wasOpen) return;
      const opening = !wasOpen;
      const previousFold = folds.get(header);
      const initial = previousFold ? previousFold.fraction() : Number(wasOpen);
      previousFold?.stop();
      const rows = opening ? children().filter(row => !before.includes(row)) : before.filter(row => !row.isConnected);
      if (!rows.length) return;
      const top = opening ? headRow.getBoundingClientRect().bottom : anchor;
      const offsets = rows.map(row => opening ? row.getBoundingClientRect().top - top : oldTops[before.indexOf(row)]);
      let layer;
      if (!opening) {
        layer = document.createElement('div');
        layer.className = 'agy-project-fold-exit';
        layer.inert = true;
        layer.setAttribute('aria-hidden', 'true');
        layer.style.top = (headRow.getBoundingClientRect().bottom - list.getBoundingClientRect().top) + 'px';
        list.append(layer);
      }
      const painted = rows.map((row, index) => {
        if (opening) return row;
        const copy = row.cloneNode(true);
        copy.removeAttribute('data-index');
        copy.style.transform = 'none';
        copy.style.top = offsets[index] + 'px';
        layer.append(copy);
        return copy;
      });
      const bottoms = painted.map((row, index) => offsets[index] + row.offsetHeight);
      const height = Math.max(...bottoms);
      const end = Number(opening);
      const animations = painted.map((row, index) => row.animate([initial, end].map(fraction => ({
        clipPath: 'inset(0 0 ' + (bottoms[index] - height * fraction) + 'px 0)',
        opacity: fraction
      })), {...foldTiming, duration: foldTiming.duration * Math.abs(end - initial), fill: 'both'}));
      function stop() {
        animations[0].onfinish = null;
        for (const animation of animations) animation.cancel();
        layer?.remove();
        folds.delete(header);
      }
      folds.set(header, {stop, fraction: () =>
        initial + (end - initial) * (animations[0].effect.getComputedTiming().progress ?? 0)});
      animations[0].onfinish = stop;
    });
  }
  nav.addEventListener('click', animateProject, true);
  function clearProjectMotion() {
    for (const fold of folds.values()) fold.stop();
    for (const [list, timer] of movingLists) {
      clearTimeout(timer);
      list.classList.remove('agy-project-folding');
    }
    movingLists.clear();
  }
  foldMotion.addEventListener('change', clearProjectMotion);

  const home = document.createElement('a');
  home.className = 'agy-pure-home';
  function renderHome() {
    home.title = t('home.tooltip');
    home.setAttribute('aria-label', t('home.label'));
  }
  renderHome();
  function isChatLocation(url) {
    return url.origin === location.origin && url.searchParams.get('settingsOpen') !== 'true' &&
      (url.pathname === '/' || /^\/(c|battle|forked)\//.test(url.pathname));
  }
  const lastChatKey = 'agy-pure:last-chat';
  const savedChat = sessionStorage.getItem(lastChatKey);
  // A first install may find the user on a tools page with a chat already in this window's history.
  const recentChat = savedChat || window.navigation?.entries()
    .slice(0, window.navigation.currentEntry.index + 1).reverse()
    .find(entry => entry.url && isChatLocation(new URL(entry.url)))?.url;
  const initialChat = new URL(recentChat || '/', location.origin);
  home.href = isChatLocation(initialChat) ? initialChat.href : '/';
  home.addEventListener('click', event => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    if (isChatLocation(new URL(location.href))) {
      event.preventDefault();
      return;
    }
    const router = window.__TSR_ROUTER__;
    if (typeof router?.navigate === 'function') {
      event.preventDefault();
      router.navigate({ href: home.pathname + home.search + home.hash });
    }
  });
  nav.firstElementChild.after(home);

  // Reuse the providers behind Settings > Account and the native View Usage menu.
  const fiberKey = Object.keys(nav).find(key => key.startsWith('__reactFiber$'));
  let store, quotaService;
  for (let fiber = nav[fiberKey]; fiber && !(store && quotaService); fiber = fiber.return) {
    const value = fiber.memoizedProps?.value;
    const provider = value?.store ?? fiber.memoizedProps?.store;
    if (!store && provider?.subscribe && provider.getState?.()?.userStatus !== undefined) store = provider;
    if (value?.core?.cloudCodeService?.retrieveUserQuotaSummary) quotaService = value.core.cloudCodeService;
  }

  function installAccountMenu() {
    const nativeSettings = () => nav.querySelector('[data-testid="settings-button"]');
    if (!store || !nativeSettings()) return;

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'agy-account-button';
    const panel = document.createElement('div');
    panel.id = 'agy-account-popover';
    panel.popover = 'auto';
    panel.setAttribute('role', 'dialog');
    button.popoverTargetElement = panel;
    button.setAttribute('aria-haspopup', 'dialog');
    panel.innerHTML = `<div class="agy-account-profile">
      <span class="agy-avatar"></span>
      <div class="agy-account-details">
        <span class="agy-account-name"></span>
        <span class="agy-account-email" data-agy-account-identity></span>
      </div>
    </div>
    <button type="button" class="agy-account-settings" data-action="account-switch" autofocus>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/>
        <circle cx="9" cy="7" r="4"/>
        <path d="m17 11 2 2 4-4"/>
      </svg><span></span>
    </button>
    <button type="button" class="agy-account-settings" data-action="theme-settings">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M10.2 13.1 18.7 3a1.6 1.6 0 0 1 2.4 2.1l-7.9 10.7z"/>
        <path d="M10.2 13.1c-2.5-.7-4.5.8-4.6 3.2-.1 1.6-.9 2.6-2.4 3.1 2.1 1.3 5.1 1.6 7.4.2 1.6-1 2.5-2.4 2.6-3.8"/>
      </svg><span></span>
    </button>
    <button type="button" class="agy-account-settings" data-action="settings"><span></span></button>`;
    let pendingAccountObs;
    let pendingAccountTimer;
    function clearPendingAccount() {
      pendingAccountObs?.disconnect();
      pendingAccountObs = undefined;
      clearTimeout(pendingAccountTimer);
      pendingAccountTimer = undefined;
    }
    function openAccountSettings() {
      clearPendingAccount();
      const existing = document.querySelector('[data-testid="settings-nav-item-Account"]');
      if (existing) {
        existing.click();
        return;
      }
      const btn = nativeSettings();
      if (!btn) return;
      pendingAccountObs = new MutationObserver(() => {
        const target = document.querySelector('[data-testid="settings-nav-item-Account"]');
        if (!target) return;
        clearPendingAccount();
        target.click();
      });
      pendingAccountObs.observe(document.body, {childList: true, subtree: true});
      pendingAccountTimer = setTimeout(clearPendingAccount, 3000);
      btn.click();
    }
    const accountSwitch = panel.querySelector('[data-action="account-switch"]');
    accountSwitch.addEventListener('click', () => {
      panel.hidePopover();
      openAccountSettings();
    });
    const themeSettings = panel.querySelector('[data-action="theme-settings"]');
    themeSettings.addEventListener('click', () => {
      panel.hidePopover();
      window.__agyPureLanguage?.openThemeSettings(nativeSettings());
    });
    const settings = panel.querySelector('[data-action="settings"]');
    const gear = nativeSettings().querySelector('svg')?.cloneNode(true);
    if (gear) settings.prepend(gear);
    settings.addEventListener('click', () => {
      panel.hidePopover();
      nativeSettings()?.click();
    });
    const avatar = document.createElement('span');
    avatar.className = 'agy-avatar';
    button.append(avatar);
    const avatars = [avatar, panel.querySelector('.agy-avatar')];
    const name = panel.querySelector('.agy-account-name');
    const email = panel.querySelector('.agy-account-email');
    const accountSwitchLabel = accountSwitch.querySelector('span');
    const settingsLabel = settings.querySelector('span');
    const themeSettingsLabel = themeSettings.querySelector('span');
    let previousName, previousEmail, previousPhoto, previousLocale;
    function renderAccount() {
      const user = store.getState().userStatus;
      const address = user?.email?.trim() || '';
      const label = user?.name?.trim() || address;
      const photo = user?.profilePictureUrl || '';
      if (label === previousName && address === previousEmail && photo === previousPhoto && previousLocale === root.lang) return;
      previousLocale = root.lang;
      button.title = t('account.title');
      button.setAttribute('aria-label', button.title);
      panel.setAttribute('aria-label', button.title);
      accountSwitchLabel.textContent = t('account.switchAccount');
      settingsLabel.textContent = t('account.settings');
      themeSettingsLabel.textContent = t('account.themeSettings');
      previousName = label;
      previousEmail = address;
      previousPhoto = photo;
      name.toggleAttribute('data-agy-account-identity', !!label);
      name.textContent = label || t('account.title');
      name.title = label;
      email.textContent = address;
      email.title = address;
      email.hidden = !address || address === label;
      const initials = label.split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase() || '?';
      for (const target of avatars) {
        target.setAttribute('aria-hidden', 'true');
        target.textContent = initials;
        if (!photo) continue;
        const img = document.createElement('img');
        img.alt = '';
        img.draggable = false;
        img.addEventListener('error', () => img.remove(), {once:true});
        img.src = photo;
        target.append(img);
      }
    }
    renderAccount();
    const unsubscribe = store.subscribe(renderAccount);
    home.after(button, panel);
    return {render: renderAccount, remove() { clearPendingAccount(); unsubscribe(); panel.remove(); button.remove(); }};
  }
  const accountMenu = installAccountMenu();
  const navLanguage = new MutationObserver(() => { renderHome(); accountMenu?.render(); });
  navLanguage.observe(root, {attributes:true, attributeFilter:['lang']});
  let quotaController;
  function syncQuota() {
    if (root.dataset.agyGeminiQuota === 'on') {
      quotaController ??= installQuota();
    } else if (quotaController) {
      quotaController.remove();
      quotaController = undefined;
    }
  }
  const quotaPreferenceObserver = new MutationObserver(syncQuota);
  quotaPreferenceObserver.observe(root, {attributes:true, attributeFilter:['data-agy-gemini-quota']});
  syncQuota();
  function installQuota() {
    const button = document.createElement('button');
    button.className = 'agy-quota-button';
    button.type = 'button';
    button.setAttribute('aria-haspopup', 'dialog');
    const windows = [
      {key:'5h', label:'quota.fiveHours'},
      {key:'weekly', label:'quota.weekly'}
    ];
    const diamondD = 'M11.1 7.1q.9-.9 1.8 0l4 4q.9.9 0 1.8l-4 4q-.9.9-1.8 0l-4-4q-.9-.9 0-1.8Z';
    button.innerHTML = `<svg class="agy-quota-gauge" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
      <defs>
        <linearGradient id="agy-hour-grad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" class="agy-quota-hour-top"/>
          <stop offset="100%" class="agy-quota-hour-bot"/>
        </linearGradient>
        <linearGradient id="agy-weekly-grad" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" class="agy-quota-week-bot"/>
          <stop offset="100%" class="agy-quota-week-top"/>
        </linearGradient>
        <linearGradient id="agy-glass-gloss" x1="0" y1="0" x2="0.8" y2="1">
          <stop offset="0%" class="agy-quota-gloss-top"/>
          <stop offset="52%" class="agy-quota-gloss-bot"/>
        </linearGradient>
        <clipPath id="agy-weekly-clip"><path d="${diamondD}"/></clipPath>
      </defs>
      <circle class="agy-quota-outline" cx="12" cy="12" r="10.4"/>
      <circle class="agy-quota-progress" cx="12" cy="12" r="10.4" pathLength="100" transform="rotate(-90 12 12)"/>
      <path class="agy-quota-diamond-chamber" d="${diamondD}"/>
      <g clip-path="url(#agy-weekly-clip)">
        <rect class="agy-quota-liquid" x="5" y="17.35" width="14" height="0" fill="url(#agy-weekly-grad)"/>
        <line class="agy-quota-meniscus" x1="6" y1="17.35" x2="18" y2="17.35"/>
        <path class="agy-quota-gloss" d="M6 6L18 6L12 12.2L6 11Z" fill="url(#agy-glass-gloss)"/>
      </g>
      <path class="agy-quota-diamond-rim" d="${diamondD}"/>
    </svg>`;
    const progress = button.querySelector('.agy-quota-progress');
    const liquid = button.querySelector('.agy-quota-liquid');
    const meniscus = button.querySelector('.agy-quota-meniscus');
    const mixRgb = (a, b, t) => `rgb(${Math.round(a[0] + (b[0] - a[0]) * t)} ${Math.round(a[1] + (b[1] - a[1]) * t)} ${Math.round(a[2] + (b[2] - a[2]) * t)})`;
    const mixRgba = (a, b, t) => `rgb(${Math.round(a[0] + (b[0] - a[0]) * t)} ${Math.round(a[1] + (b[1] - a[1]) * t)} ${Math.round(a[2] + (b[2] - a[2]) * t)} / ${Math.round((a[3] + (b[3] - a[3]) * t) * 100)}%)`;
    // Smooth Liquid Glass Green -> Amber Yellow -> Coral Red ramp (both dark & light calibrated).
    const ramp = (level, stops) => {
      const f = Math.max(0, Math.min(1, level));
      let i = 0;
      while (i < stops.length - 2 && f > stops[i + 1][0]) i++;
      const [p0, c0] = stops[i], [p1, c1] = stops[i + 1];
      const t = p1 === p0 ? 0 : Math.max(0, Math.min(1, (f - p0) / (p1 - p0)));
      return c0.length === 4 ? mixRgba(c0, c1, t) : mixRgb(c0, c1, t);
    };
    // 4-color Liquid Glass ramp: Green (75-100%) -> Blue (50-75%) -> Yellow (25-50%) -> Red (0-25%).
    const PALETTE_STOPS = {
      darkBot:  [[0, [220,38,38]], [0.22, [220,38,38]], [0.28, [234,88,12]], [0.48, [234,88,12]], [0.52, [37,99,235]], [0.72, [37,99,235]], [0.78, [5,150,105]], [1, [5,150,105]]],
      darkTop:  [[0, [253,164,175]], [0.22, [253,164,175]], [0.28, [253,224,71]], [0.48, [253,224,71]], [0.52, [56,189,248]], [0.72, [56,189,248]], [0.78, [110,231,183]], [1, [110,231,183]]],
      lightBot: [[0, [220,38,38]], [0.22, [220,38,38]], [0.28, [217,119,6]], [0.48, [217,119,6]], [0.52, [29,78,216]], [0.72, [29,78,216]], [0.78, [5,150,105]], [1, [5,150,105]]],
      lightTop: [[0, [251,113,133]], [0.22, [251,113,133]], [0.28, [251,191,36]], [0.48, [251,191,36]], [0.52, [14,165,233]], [0.72, [14,165,233]], [0.78, [52,211,153]], [1, [52,211,153]]],
      darkMen:  [[0, [255,228,230]], [0.22, [255,228,230]], [0.28, [254,249,195]], [0.48, [254,249,195]], [0.52, [224,242,254]], [0.72, [224,242,254]], [0.78, [209,250,229]], [1, [209,250,229]]],
      lightMen: [[0, [255,241,242]], [0.22, [255,241,242]], [0.28, [255,251,235]], [0.48, [255,251,235]], [0.52, [240,249,255]], [0.72, [240,249,255]], [0.78, [236,253,245]], [1, [236,253,245]]],
      darkRim:  [[0, [253,164,175,0.68]], [0.22, [253,164,175,0.68]], [0.28, [253,224,71,0.62]], [0.48, [253,224,71,0.62]], [0.52, [125,211,252,0.64]], [0.72, [125,211,252,0.64]], [0.78, [110,231,183,0.60]], [1, [110,231,183,0.60]]],
      lightRim: [[0, [220,38,38,0.58]], [0.22, [220,38,38,0.58]], [0.28, [217,119,6,0.54]], [0.48, [217,119,6,0.54]], [0.52, [14,165,233,0.54]], [0.72, [14,165,233,0.54]], [0.78, [5,150,105,0.54]], [1, [5,150,105,0.54]]]
    };
    const applyLevelColors = (prefix, level) => {
      button.style.setProperty(`--agy-${prefix}-bot`, `light-dark(${ramp(level, PALETTE_STOPS.lightBot)}, ${ramp(level, PALETTE_STOPS.darkBot)})`);
      button.style.setProperty(`--agy-${prefix}-top`, `light-dark(${ramp(level, PALETTE_STOPS.lightTop)}, ${ramp(level, PALETTE_STOPS.darkTop)})`);
      if (prefix === 'week') {
        button.style.setProperty('--agy-week-meniscus', `light-dark(${ramp(level, PALETTE_STOPS.lightMen)}, ${ramp(level, PALETTE_STOPS.darkMen)})`);
        button.style.setProperty('--agy-week-rim', `light-dark(${ramp(level, PALETTE_STOPS.lightRim)}, ${ramp(level, PALETTE_STOPS.darkRim)})`);
      }
    };
    const panel = document.createElement('div');
    panel.id = 'agy-quota-panel';
    panel.popover = 'auto';
    panel.setAttribute('role', 'dialog');
    button.popoverTargetElement = panel;
    nav.append(button, panel);

    let groups = [], pending = false, generation = 0, lastRead = 0;
    let deferredTimer = 0, deferredPending = false, resetTimer = 0;
    const TURN_SETTLE_MS = 3000;
    const MIN_REFRESH_GAP_MS = 60000;
    const FOCUS_REFRESH_GAP_MS = 120000;
    const POLL_INTERVAL_MS = 10 * 60 * 1000;
    const RESET_SETTLE_MS = 3000;
    const account = () => store?.getState().userStatus?.email;
    let owner = account();
    function render() {
      const localized = root.lang.startsWith('zh') || root.lang === 'ja' || root.lang === 'ko';
      const title = t('quota.title');
      const unavailable = t('quota.unavailable');
      panel.setAttribute('aria-label', title);
      const heading = document.createElement('strong');
      heading.textContent = title;
      panel.replaceChildren(heading);
      const geminiQuota = new Map();
      for (const group of groups) {
        if (!group.buckets?.length) continue;
        const isGemini = /^gemini(?: models)?$/i.test(group.displayName?.trim() ?? '');
        const section = document.createElement('section');
        const isClaude = /^claude and gpt models$/i.test(group.displayName?.trim() ?? '');
        const groupName = (isGemini && t('quota.gemini')) || (isClaude && t('quota.claudeGpt')) ||
          group.displayName || t('quota.model');
        const groupTitle = document.createElement('h3');
        groupTitle.textContent = groupName;
        if (isGemini || isClaude) {
          const icon = document.createElement('span');
          icon.className = isGemini ? 'agy-quota-gemini' : 'agy-quota-claude';
          icon.setAttribute('aria-hidden', 'true');
          icon.textContent = isGemini ? '✦' : '✺';
          groupTitle.prepend(icon);
        }
        section.append(groupTitle);
        const order = {'5h': 0, weekly: 1};
        const buckets = [...group.buckets].sort((a, b) => (order[a.window] ?? 2) - (order[b.window] ?? 2));
        for (const bucket of buckets) {
          const windowName = {weekly:t('quota.thisWeek'), '5h':t('quota.fiveHours')}[bucket.window] ||
            bucket.displayName || bucket.window || title;
          const fraction = bucket.remaining?.case === 'remainingFraction' ? bucket.remaining.value : undefined;
          const valid = !bucket.disabled && Number.isFinite(fraction) && fraction >= 0 && fraction <= 1;
          const percent = valid ? Math.round(fraction * 100) : null;
          if (isGemini && valid) geminiQuota.set(bucket.window, fraction);
          const row = document.createElement('div');
          row.className = 'agy-quota-row';
          row.dataset.window = bucket.window;
          const label = document.createElement('span'), amount = document.createElement('span');
          label.textContent = windowName;
          row.append(label, amount);
          if (valid) {
            const remaining = t('quota.remaining', {percent});
            let detail = '';
            const ms = Number(bucket.resetTime?.seconds) * 1000;
            if (fraction === 1) detail = t('quota.available');
            else if (Number.isFinite(ms) && ms > 0) {
              const weekly = bucket.window === 'weekly';
              let time = new Intl.DateTimeFormat(root.lang || 'en', {
                weekday: weekly && !localized ? 'short' : undefined, hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
              }).format(ms);
              if (weekly && localized) time = new Intl.DateTimeFormat(root.lang, {weekday: 'short'}).format(ms) + ' ' + time;
              detail = t('quota.resetsAt', {time});
              amount.title = new Date(ms).toLocaleString(root.lang || 'en');
            }
            amount.textContent = detail ? remaining + ' · ' + detail : remaining;
            const bar = document.createElement('progress');
            bar.max = 1;
            bar.value = fraction;
            bar.setAttribute('aria-label', groupName + ' · ' + windowName);
            bar.setAttribute('aria-valuetext', remaining);
            row.append(bar);
          } else {
            amount.textContent = bucket.disabled ? t('quota.disabled') : unavailable;
          }
          section.append(row);
        }
        panel.append(section);
      }
      const state = pending ? t('quota.loading') : unavailable;
      if (!panel.querySelector('section')) {
        const empty = document.createElement('small');
        empty.textContent = state;
        panel.append(empty);
      }
      const lines = [t('quota.remainingGemini')];
      for (const period of windows) {
        const fraction = geminiQuota.get(period.key);
        const level = fraction ?? 0;
        if (period.key === '5h') {
          progress.style.strokeDasharray = level * 100 + ' 100';
          progress.style.visibility = level > 0 ? 'visible' : 'hidden';
          applyLevelColors('hour', level);
          button.toggleAttribute('data-hour-unknown', fraction === undefined);
        } else {
          const yTop = 6.65, yBot = 17.35;
          const fillY = yBot - (yBot - yTop) * Math.max(0, Math.min(1, level));
          liquid.setAttribute('y', fillY.toFixed(2));
          liquid.setAttribute('height', (level > 0 ? yBot - fillY + 1 : 0).toFixed(2));
          meniscus.setAttribute('y1', fillY.toFixed(2));
          meniscus.setAttribute('y2', fillY.toFixed(2));
          meniscus.style.visibility = fraction !== undefined && level > 0.02 && level < 0.98 ? 'visible' : 'hidden';
          applyLevelColors('week', level);
          button.toggleAttribute('data-week-unknown', fraction === undefined);
        }
        const value = fraction === undefined ? state : Math.round(fraction * 100) + '%';
        const position = period.key === '5h' ? t('quota.ring') : t('quota.diamond');
        lines.push(position + ' · ' + t(period.label) + '  ' + value);
      }
      button.title = lines.join('\n');
      button.setAttribute('aria-label', lines.join('，'));
    }
    function scheduleResetRefresh() {
      clearTimeout(resetTimer);
      resetTimer = 0;
      const now = Date.now();
      let earliest = Infinity;
      for (const group of groups) {
        for (const bucket of group.buckets ?? []) {
          const ms = Number(bucket.resetTime?.seconds) * 1000;
          if (Number.isFinite(ms) && ms > now && ms < earliest) earliest = ms;
        }
      }
      if (!Number.isFinite(earliest)) return;
      const delay = Math.min(earliest - now + RESET_SETTLE_MS, 24 * 60 * 60 * 1000);
      resetTimer = setTimeout(() => {
        resetTimer = 0;
        if (document.hidden || pending) {
          deferredPending = true;
          return;
        }
        refresh({force: true, bypassCache: true});
      }, delay);
    }
    function scheduleTurnRefresh(delay = TURN_SETTLE_MS) {
      if (!quotaService || document.hidden || pending) return;
      const remaining = lastRead ? lastRead + MIN_REFRESH_GAP_MS - Date.now() : 0;
      const wait = Math.max(delay, remaining);
      clearTimeout(deferredTimer);
      deferredTimer = setTimeout(() => {
        deferredTimer = 0;
        if (!deferredPending || document.hidden || pending) return;
        if (lastRead && Date.now() - lastRead < MIN_REFRESH_GAP_MS) {
          scheduleTurnRefresh(0);
          return;
        }
        refresh({force: true, bypassCache: true});
      }, wait);
    }
    function notifyTurnComplete() {
      if (!quotaService) return;
      deferredPending = true;
      scheduleTurnRefresh(TURN_SETTLE_MS);
    }
    async function refresh({force = false, bypassCache = true, minGap = MIN_REFRESH_GAP_MS} = {}) {
      if (!quotaService || pending || document.hidden) return false;
      if (!force && lastRead && Date.now() - lastRead < minGap) return false;
      clearTimeout(deferredTimer);
      deferredTimer = 0;
      deferredPending = false;
      const ticket = ++generation;
      pending = true;
      lastRead = Date.now();
      try {
        const result = await quotaService.retrieveUserQuotaSummary(bypassCache);
        if (ticket === generation) groups = result?.response?.groups ?? [];
      } catch {
        if (ticket === generation) groups = [];
      } finally {
        if (ticket === generation) {
          pending = false;
          scheduleResetRefresh();
          render();
          if (deferredPending) scheduleTurnRefresh(TURN_SETTLE_MS);
        }
      }
      return true;
    }
    const pollRefresh = () => refresh({bypassCache: true, minGap: MIN_REFRESH_GAP_MS});
    const onForeground = () => {
      if (document.hidden) return;
      if (deferredPending) {
        scheduleTurnRefresh(0);
        return;
      }
      refresh({bypassCache: true, minGap: FOCUS_REFRESH_GAP_MS});
    };
    const unsubscribe = store?.subscribe(() => {
      if (account() === owner) return;
      owner = account();
      generation++; pending = false; lastRead = 0; deferredPending = false;
      clearTimeout(deferredTimer); deferredTimer = 0;
      clearTimeout(resetTimer); resetTimer = 0;
      groups = [];
      refresh({bypassCache: true}); render();
    });
    panel.addEventListener('toggle', () => { if (panel.matches(':popover-open')) refresh({force: true, bypassCache: true}); });
    const language = new MutationObserver(render);
    language.observe(root, {attributes:true, attributeFilter:['lang']});
    document.addEventListener('visibilitychange', onForeground);
    window.addEventListener('focus', onForeground);
    const interval = setInterval(pollRefresh, POLL_INTERVAL_MS);
    refresh({bypassCache: false}); render();
    return {
      notifyTurnComplete,
      remove() {
        generation++;
        clearTimeout(deferredTimer);
        clearTimeout(resetTimer);
        clearInterval(interval);
        unsubscribe?.();
        language.disconnect();
        document.removeEventListener('visibilitychange', onForeground);
        window.removeEventListener('focus', onForeground);
        panel.remove(); button.remove();
      }
    };
  }

  function createContextCard() {
    const panel = document.createElement('section');
    panel.className = 'agy-context-card';
    panel.popover = 'auto';
    panel.id = 'agy-context-' + crypto.randomUUID();
    panel.setAttribute('role', 'dialog');
    document.body.append(panel);
    const heading = document.createElement('h3');
    panel.append(heading);
    function detail(parent = panel, className = 'agy-usage-detail') {
      const row = document.createElement('div');
      row.className = className;
      row.innerHTML = '<span></span><span></span>';
      parent.append(row);
      return (name, value) => {
        row.firstChild.textContent = name;
        row.lastChild.textContent = value;
      };
    }

    function metric() {
      const row = document.createElement('div');
      row.className = 'agy-usage-metric';
      row.innerHTML = '<div><span></span><strong></strong></div><progress max="100" value="0"></progress>';
      const [label, amount] = row.firstChild.children;
      const bar = row.lastChild;
      panel.append(row);
      return (name, ratio, prefix, groups) => {
        const value = ratio === null ? null : Math.max(0, Math.min(100, ratio * 100));
        let text = t('usage.noData');
        if (value !== null) text = prefix + value.toLocaleString(root.lang || 'en', {maximumFractionDigits: 1}) + '%';
        if (label.textContent !== name) label.textContent = name;
        if (amount.textContent !== text) amount.textContent = text;
        if (bar.value !== (value ?? 0)) bar.value = value ?? 0;
        const total = groups.reduce((sum, group) => sum + group.numTokens, 0);
        if (total > 0) {
          let end = 0;
          const stops = groups.filter(group => group.numTokens > 0).map(group => {
            const start = end;
            end += group.numTokens;
            return group.color + ' ' + (100 * start / total) + '% ' + (100 * end / total) + '%';
          });
          // A gradient needs at least two stops. One category uses its solid color.
          const fill = stops.length === 1 ? groups[0].color : 'linear-gradient(to right, ' + stops.join(', ') + ')';
          bar.style.setProperty('--agy-context-fill', fill);
        } else {
          bar.style.removeProperty('--agy-context-fill');
        }
        bar.setAttribute('aria-label', name);
        bar.setAttribute('aria-valuetext', text);
        bar.setAttribute('aria-hidden', String(value === null));
      };
    }
    const context = metric();
    const breakdown = document.createElement('details');
    breakdown.className = 'agy-context-breakdown';
    breakdown.innerHTML = '<summary><span></span><span></span></summary><table><thead><tr><th scope="col"></th><th scope="col"></th><th scope="col"></th></tr></thead><tbody></tbody></table>';
    panel.append(breakdown);
    const [summary, table] = breakdown.children;
    const [detailsLabel, actionLabel] = summary.children;
    const categories = new Map([
      ['System Prompt', ['usage.group.systemPrompt', 'light-dark(#8067b3, #b59cde)']],
      ['Subagents', ['usage.group.subagents', 'light-dark(#ac5d88, #d795b9)']],
      ['Skills', ['usage.group.skills', 'light-dark(#4c875c, #88be96)']],
      ['Plugins', ['usage.group.plugins', 'light-dark(#b46e39, #e2a474)']],
      ['Rules', ['usage.group.rules', 'light-dark(#aa8734, #d7b560)']],
      ['Tools', ['usage.group.tools', 'light-dark(#338987, #75bfbb)']],
      ['Chat Messages', ['usage.group.chatMessages', 'light-dark(#537cc0, #91b3ed)']]
    ]);
    function category(name) {
      if (categories.has(name)) {
        const [label, color] = categories.get(name);
        return {label: t(label), color};
      }
      let hash = 0;
      for (const char of name) hash = (Math.imul(hash, 31) + char.codePointAt(0)) >>> 0;
      const hue = hash % 360;
      return {label: name, color: `light-dark(hsl(${hue} 43% 46%), hsl(${hue} 53% 69%))`};
    }
    const compact = new Intl.NumberFormat('en', {notation: 'compact', maximumFractionDigits: 1});
    const modelRow = detail(), cache = detail(panel, 'agy-usage-detail agy-cache-rate');
    const answerSection = document.createElement('section');
    answerSection.className = 'agy-last-answer';
    const answerTitle = document.createElement('h4');
    answerSection.append(answerTitle);
    panel.append(answerSection);
    const outputRow = detail(answerSection), speedRow = detail(answerSection), firstTokenRow = detail(answerSection);
    const answerCache = detail(answerSection, 'agy-usage-detail agy-cache-rate');
    let id, usage, counts, modelName, answerTokens, answerStep;
    const visible = () => !document.hidden && panel.matches(':popover-open');
    let painted;
    function paint() {
      const reported = (usage?.tokenGroups ?? []).filter(g => typeof g?.name === 'string' && g.name && Number.isSafeInteger(g.numTokens) && g.numTokens >= 0);
      const answer = counts?.answer?.step === answerStep ? counts?.answer : null;
      const key = JSON.stringify([root.lang, usage?.estimatedTokensUsed, usage?.maxContextTokens,
        counts?.read, counts?.total, counts === undefined, modelName, answerTokens, answer, breakdown.open,
        reported.map(g => [g.name, g.numTokens])]);
      if (key === painted) return;
      painted = key;
      const name = t('usage.session');
      heading.textContent = name;
      panel.setAttribute('aria-label', name);
      const prefix = usage ? compact.format(usage.estimatedTokensUsed) + ' / ' + compact.format(usage.maxContextTokens) + ' · ' : '';
      const groups = reported.map(group => ({...category(group.name), numTokens: group.numTokens}));
      const accounted = groups.reduce((sum, group) => sum + group.numTokens, 0);
      if (groups.length && accounted < usage.estimatedTokensUsed) {
        groups.push({label: t('usage.group.uncategorized'), color: 'light-dark(#89909c, #a5afbf)', numTokens: usage.estimatedTokensUsed - accounted});
      }
      groups.sort((a, b) => b.numTokens - a.numTokens);
      context(t('usage.context'), usage ? usage.estimatedTokensUsed / usage.maxContextTokens : null, prefix, groups);
      breakdown.hidden = !groups.length;
      detailsLabel.textContent = t('usage.details');
      actionLabel.textContent = breakdown.open ? t('usage.collapse') : t('usage.expand');
      if (breakdown.open) {
        const headers = table.tHead.rows[0].cells;
        headers[0].textContent = t('usage.category');
        headers[1].textContent = t('usage.amount');
        headers[2].textContent = t('usage.share');
        const locale = root.lang || 'en';
        const body = table.tBodies[0];
        body.replaceChildren();
        for (const group of groups) {
          const row = body.insertRow();
          const label = row.insertCell();
          label.textContent = group.label;
          label.style.setProperty('--agy-category-color', group.color);
          const thousands = group.numTokens / 1000;
          row.insertCell().textContent = thousands.toLocaleString(locale, {maximumFractionDigits: thousands < 1 ? 3 : 1}) + 'K';
          row.insertCell().textContent = usage.estimatedTokensUsed > 0
            ? (group.numTokens / usage.estimatedTokensUsed).toLocaleString(locale, {style: 'percent', maximumFractionDigits: 1}) : '—';
        }
      }
      modelRow(t('usage.model'), modelName || '—');
      const cacheLabel = t('usage.cacheHitRate');
      const cachePercent = stats => stats?.total > 0
        ? (stats.read / stats.total).toLocaleString(root.lang || 'en', {style: 'percent', maximumFractionDigits: 1})
        : '—';
      cache(cacheLabel, cachePercent(counts));
      answerTitle.textContent = t('usage.lastAnswer');
      outputRow(t('usage.responseTokens'), answerTokens == null ? '—' : answerTokens.toLocaleString(root.lang || 'en') + ' tok');
      speedRow(t('usage.generationSpeed'), answer?.tps == null ? '—' : answer.tps.toFixed(1) + ' TPS');
      firstTokenRow(t('usage.firstToken'), answer?.ttft == null ? '—' : answer.ttft.toFixed(2) + ' s');
      answerCache(cacheLabel, cachePercent(answer));
    }
    breakdown.addEventListener('toggle', paint);
    return {
      panel,
      usageRequest: () => visible() ? {id, answerStep} : null,
      update(nextId, nextUsage, nextModel, nextAnswer, nextStep) {
        if (nextId !== id) {
          counts = undefined;
          breakdown.open = false;
        }
        id = nextId;
        usage = nextUsage;
        modelName = nextModel;
        answerTokens = nextAnswer;
        answerStep = nextStep;
        paint();
      },
      receive(conversation, result) {
        if (id !== conversation || !visible()) return;
        counts = result;
        paint();
      },
      remove() { panel.remove(); }
    };
  }

  const usageUI = installContextMeters();
  function installContextMeters() {
    const meters = new Map();
    const composerActivity = new Map();
    const modelSelector = '[data-testid="agent-input-box"] .agy-composer-footer [data-testid="model-selector-trigger"]';
    function watchComposer(frame, agent, id) {
      let wasRunning = false;
      const update = () => {
        const state = agent.getState();
        // Native CascadeRunStatus values: RUNNING = 2, BUSY = 4.
        const running = state?.conversationId === id && (state.status === 2 || state.status === 4);
        if (wasRunning && !running) quotaController?.notifyTurnComplete();
        wasRunning = running;
        frame.toggleAttribute('data-agy-processing', running);
      };
      const listener = agent.onDidChange(update);
      update();
      return {agent, id, remove() {
        listener.dispose();
        frame.removeAttribute('data-agy-processing');
      }};
    }
    function createMeter(model) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'agy-context-meter';
      button.innerHTML = '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="6" cy="6" r="5" opacity=".16"/><circle cx="6" cy="6" r="5" pathLength="100" stroke-dasharray="100" stroke-linecap="round" transform="rotate(-90 6 6)"/></svg>';
      const arc = button.querySelector('circle:last-child');
      const card = createContextCard();
      const tip = card.panel;
      button.setAttribute('aria-controls', tip.id);
      button.setAttribute('aria-haspopup', 'dialog');
      button.setAttribute('aria-expanded', 'false');
      let closeTimer;
      const cancelClose = () => clearTimeout(closeTimer);
      const scheduleClose = () => {
        cancelClose();
        closeTimer = setTimeout(() => {
          if (!button.matches(':hover, :focus') && !tip.matches(':hover, :focus-within') && tip.matches(':popover-open')) tip.hidePopover();
        }, 180);
      };
      function show() {
        cancelClose();
        if (tip.matches(':popover-open')) return;
        tip.showPopover({source:button});
        refresh();
      }
      button.addEventListener('pointerenter', show);
      button.addEventListener('pointerleave', scheduleClose);
      button.addEventListener('focus', show);
      button.addEventListener('blur', scheduleClose);
      button.addEventListener('click', event => {
        show();
        if (!event.detail && tip.matches(':popover-open')) tip.querySelector('summary')?.focus();
      });
      tip.addEventListener('pointerenter', cancelClose);
      tip.addEventListener('pointerleave', scheduleClose);
      tip.addEventListener('focusout', scheduleClose);
      tip.addEventListener('toggle', () => button.setAttribute('aria-expanded', String(tip.matches(':popover-open'))));
      (model.closest('.no-focus-agent-input') || model).before(button);
      let last;
      return {
        card,
        update(used, total) {
          const key = [root.lang, used, total].join('/');
          if (last === key) return;
          last = key;
          const locale = root.lang || 'en';
          const percent = Math.min(100, used / total * 100);
          const label = percent.toLocaleString(locale, {maximumFractionDigits:1}) + '%';
          button.setAttribute('aria-label', t('usage.indicator', {percent: label}));
          arc.style.strokeDashoffset = String(100 - percent);
          arc.style.opacity = used === 0 ? '0' : '1';
        },
        remove() { cancelClose(); button.remove(); card.remove(); }
      };
    }

    function refresh() {
      const visible = new Set();
      const frames = new Set();
      if (!document.hidden) for (const model of document.querySelectorAll(modelSelector)) {
        const id = model.closest('[data-cascade-id]')?.dataset.cascadeId;
        if (!id) continue;
        // Read the same already-mounted agent state that the conversation receives as it streams.
        let agent;
        for (let fiber = model[fiberKey]; fiber; fiber = fiber.return) {
          const registry = fiber.memoizedProps?.value;
          if (registry?.getAgentStates && registry.peek) {
            agent = registry.peek(id);
            break;
          }
        }
        const frame = model.closest('.surface-composer');
        if (frame && agent?.onDidChange && root.hasAttribute('data-agy-composer-glow')) {
          frames.add(frame);
          const previous = composerActivity.get(frame);
          if (previous?.agent !== agent || previous.id !== id) {
            previous?.remove();
            composerActivity.set(frame, watchComposer(frame, agent, id));
          }
        }
        const state = agent?.getState();
        const usage = state?.conversationId === id ? state.contextWindowUsage : null;
        const valid = Number.isSafeInteger(usage?.estimatedTokensUsed) && usage.estimatedTokensUsed >= 0 &&
          Number.isSafeInteger(usage.maxContextTokens) && usage.maxContextTokens > 0;
        if (!valid || root.dataset.agyContextUsage === 'off') continue;
        visible.add(model);
        if (!meters.has(model)) meters.set(model, createMeter(model));
        const meter = meters.get(model);
        meter.update(usage.estimatedTokensUsed, usage.maxContextTokens);
        if (meter.card.panel.matches(':popover-open')) {
          const trajectory = state?.conversationId === id ? state.trajectorySlice : null;
          const steps = trajectory?.stepsInSlice;
          const index = steps?.findLastIndex(step =>
            step?.step?.case === 'plannerResponse' && step.step.value?.response && step.metadata?.completedAt) ?? -1;
          const output = steps?.[index]?.metadata?.modelUsage?.responseOutputTokens;
          const start = trajectory?.stepsSlice?.startIndex ?? 0;
          const offset = start >= 0 ? start : Math.max(0, trajectory.totalStepsLength + start);
          const tokens = Number(output);
          meter.card.update(id, usage, model.innerText.trim(),
            Number.isSafeInteger(tokens) && tokens > 0 ? tokens : null, index >= 0 ? offset + index : null);
        }
      }
      for (const [frame, watcher] of composerActivity) if (!frames.has(frame)) {
        watcher.remove();
        composerActivity.delete(frame);
      }
      for (const [model, meter] of meters) if (!visible.has(model)) {
        meter.remove();
        meters.delete(model);
      }
    }
    refresh();
    const timer = setInterval(refresh, 1000);
    const preferenceObserver = new MutationObserver(refresh);
    preferenceObserver.observe(root, {attributes: true, attributeFilter: ['data-agy-context-usage', 'data-agy-composer-glow']});
    document.addEventListener('visibilitychange', refresh);
    return {
      usageRequest() {
        for (const {card} of meters.values()) {
          const request = card.usageRequest();
          if (request) return request;
        }
        return null;
      },
      receive(id, result) {
        for (const {card} of meters.values()) card.receive(id, result);
      },
      remove() {
        clearInterval(timer);
        preferenceObserver.disconnect();
        document.removeEventListener('visibilitychange', refresh);
        for (const meter of meters.values()) meter.remove();
        for (const watcher of composerActivity.values()) watcher.remove();
      }
    };
  }

  // Project headers expose a group ID, while the active project comes from the native router.
  // A CSS rule works for virtualized rows as they enter and leave the viewport.
  const projectStyle = document.createElement('style');
  projectStyle.id = 'agy-pure-project-selection';
  document.head.append(projectStyle);
  function syncLocation() {
    const url = new URL(location.href);
    if (isChatLocation(url)) {
      home.setAttribute('aria-current', 'page');
      home.href = url.href;
      sessionStorage.setItem(lastChatKey, url.pathname + url.search + url.hash);
    } else {
      home.removeAttribute('aria-current');
    }
    const project = url.searchParams.get('project');
    projectStyle.textContent = project ? `@media (min-width: 760px) {
      ${navSelector}:not(:has(.agy-sidebar-row[data-selected="true"]))
      [data-sidebar-section-drop-id="${CSS.escape(project)}"] [data-testid="project-header"] {
        background-color: var(--agy-selected) !important;
        color: var(--agy-ink) !important;
      }
    }` : '';
  }
  syncLocation();
  window.navigation?.addEventListener('currententrychange', syncLocation);
  const railSelector = '[data-testid="conversation-navigator"]';
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  function wantsAudio() {
    return root.hasAttribute('data-agy-audio-visualizer') && !document.hidden && !reducedMotion.matches &&
      Array.from(document.querySelectorAll(railSelector)).some(rail => rail.getClientRects().length && rail.querySelector('li > button'));
  }
  function audioFrame(bands) {
    for (const rail of document.querySelectorAll(railSelector)) {
      const ticks = rail.querySelectorAll('li > button > span[aria-hidden]');
      ticks.forEach((tick, index) => {
        if (!bands) {
          tick.style.removeProperty('--agy-audio-level');
          return;
        }
        // Each tick represents its own interval of the low-to-high spectrum.
        const start = Math.floor(index * bands.length / ticks.length);
        const end = Math.ceil((index + 1) * bands.length / ticks.length);
        let level = 0;
        for (let band = start; band < end; band++) level = Math.max(level, bands[band]);
        tick.style.setProperty('--agy-audio-level', String(level / 100));
      });
    }
  }
  const fileContextMenu = installFileContextMenu();
  const projectPinning = installProjectPinning();
  function installProjectPinning() {
    const PIN_OUTLINE = '<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true"><path d="m640-480 80 80v80H520v240l-40 40-40-40v-240H240v-80l80-80v-280h-40v-80h400v80h-40v280Zm-286 80h252l-46-46v-314H400v314l-46 46Zm126 0Z"/></svg>';
    const PIN_FILLED = '<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true"><path d="m640-480 80 80v80H520v240l-40 40-40-40v-240H240v-80l80-80v-280h-40v-80h400v80h-40v280Z"/></svg>';
    let applying = false;
    let frame = 0;

    function getPinned() {
      const live = globalThis.__agyPureLanguage?.preference?.pinnedProjects;
      if (Array.isArray(live)) return live;
      try {
        const saved = JSON.parse(localStorage.getItem('agy-pure:display-language') || 'null');
        if (Array.isArray(saved?.pinnedProjects)) return saved.pinnedProjects;
      } catch {}
      return [];
    }

    function nativeY(row) {
      const tf = row.style.transform || '';
      if (!tf || tf === 'none') return 0;
      const m = /translateY\(\s*(-?\d+(?:\.\d+)?)px\s*\)/.exec(tf);
      return m ? parseFloat(m[1]) : NaN;
    }

    function isSpacerRow(row) {
      return !row.textContent.trim() && !row.querySelector('a, button, svg');
    }

    function pinLabel(pinned) {
      return t(pinned ? 'project.unpin' : 'project.pin');
    }

    function syncProjects() {
      frame = 0;
      if (applying || !nav.isConnected) return;
      applying = true;
      try {
        const pinned = getPinned();
        const allNavRows = [...nav.querySelectorAll('[data-index]')];
        const shifted = new Set();
        const headers = [...nav.querySelectorAll('[data-testid="project-header"]')];
        const headerRows = new Set();
        for (const header of headers) {
          const row = header.closest('[data-index]');
          const projectId = row?.dataset.sidebarSectionDropId;
          if (!projectId) continue;
          headerRows.add(row);
          const isPinned = pinned.includes(projectId);
          if (isPinned) {
            if (row.dataset.agyProjectPinned !== 'true') row.dataset.agyProjectPinned = 'true';
          } else if (row.hasAttribute('data-agy-project-pinned')) {
            delete row.dataset.agyProjectPinned;
          }

          // Subtle pin badge inside header next to project title when pinned.
          const titleSpan = header.querySelector('span.truncate');
          if (titleSpan?.parentElement) {
            let badge = titleSpan.parentElement.querySelector('.agy-project-pin-badge');
            if (isPinned) {
              if (!badge) {
                badge = document.createElement('span');
                badge.className = 'agy-project-pin-badge';
                badge.setAttribute('aria-hidden', 'true');
                badge.innerHTML = PIN_FILLED;
                titleSpan.parentElement.append(badge);
              }
            } else {
              badge?.remove();
            }
          }

          // 1-click Pin/Unpin button inside hover actions bar.
          const actions = row.querySelector('[data-testid="project-header-actions"]');
          if (actions) {
            let btn = actions.querySelector('.agy-project-pin-btn');
            if (!btn) {
              btn = document.createElement('button');
              btn.type = 'button';
              btn.className = 'agy-project-pin-btn agy-button agy-button-icon inline-flex items-center font-medium transition-colors select-none outline-none cursor-pointer justify-center bg-transparent text-muted-foreground hover:text-foreground hover:bg-sidebar-secondary h-6 w-6 shrink-0 rounded-md';
              btn.setAttribute('data-no-drag', '');
              btn.addEventListener('click', event => {
                event.preventDefault();
                event.stopPropagation();
                const id = btn.closest('[data-sidebar-section-drop-id]')?.dataset.sidebarSectionDropId;
                if (id) globalThis.__agyPureLanguage?.togglePinnedProject?.(id);
              });
              actions.prepend(btn);
            }
            const label = pinLabel(isPinned);
            const state = isPinned ? 'true' : 'false';
            if (btn.dataset.pinned !== state) {
              btn.dataset.pinned = state;
              btn.innerHTML = isPinned ? PIN_FILLED : PIN_OUTLINE;
            }
            if (btn.getAttribute('aria-label') !== label) {
              btn.setAttribute('aria-label', label);
              btn.title = label;
            }
          }
        }

        // Clean stale pinned attributes on recycled rows that are no longer project headers.
        for (const row of allNavRows) {
          if (!headerRows.has(row) && row.hasAttribute('data-agy-project-pinned')) {
            delete row.dataset.agyProjectPinned;
          }
        }

        // Reorder contiguous project groups visually via CSS translate (composes with React transform).
        const childRows = new Set();
        const moreRows = new Set();
        const firstRow = headers[0]?.closest('[data-index]');
        const list = firstRow?.parentElement;
        if (list) {
          const rows = [...list.children]
            .filter(el => el.hasAttribute('data-index'))
            .sort((a, b) => Number(a.dataset.index) - Number(b.dataset.index));
          const groups = [];
          let current = null;
          for (let i = 0; i < rows.length; i++) {
            const row = rows[i];
            const header = row.querySelector('[data-testid="project-header"]');
            const dropId = row.dataset.sidebarSectionDropId;
            if (header && dropId) {
              if (current) {
                current.nativeBottom = nativeY(row);
                current = null;
              }
              const top = nativeY(row);
              if (!Number.isFinite(top)) continue;
              current = {id: dropId, rows: [row], nativeTop: top, nativeBottom: NaN};
              groups.push(current);
              continue;
            }
            if (!current) continue;
            if (row.querySelector('[data-testid="section-header"]') || isSpacerRow(row)) {
              current.nativeBottom = nativeY(row);
              current = null;
              continue;
            }
            current.rows.push(row);
            if (row.querySelector('.agy-sidebar-row')) childRows.add(row);
            else if (row.querySelector('button')) moreRows.add(row);
          }
          if (current) {
            const last = current.rows[current.rows.length - 1];
            const lastIdx = rows.indexOf(last);
            const next = rows[lastIdx + 1];
            const nextTop = next ? nativeY(next) : NaN;
            current.nativeBottom = Number.isFinite(nextTop)
              ? nextTop
              : nativeY(last) + Math.round(last.getBoundingClientRect().height);
          }

          let contiguous = groups.length > 1;
          for (const g of groups) {
            g.height = Math.round(g.nativeBottom - g.nativeTop);
            if (!Number.isFinite(g.height) || g.height <= 0) contiguous = false;
          }
          for (let i = 0; contiguous && i < groups.length - 1; i++) {
            if (Math.abs(groups[i].nativeBottom - groups[i + 1].nativeTop) > 4) contiguous = false;
          }

          const hasActivePin = contiguous && groups.some(g => pinned.includes(g.id));
          if (hasActivePin) {
            const rank = id => {
              const idx = pinned.indexOf(id);
              return idx === -1 ? Infinity : idx;
            };
            const ordered = [...groups].sort((a, b) => rank(a.id) - rank(b.id));
            let cursor = groups[0].nativeTop;
            for (const g of ordered) {
              const delta = Math.round(cursor - g.nativeTop);
              const value = delta ? `0 ${delta}px` : '';
              for (const row of g.rows) {
                shifted.add(row);
                if (row.style.translate !== value) row.style.translate = value;
              }
              cursor += g.height;
            }
          }
        }

        // Always sync project-child markers and clear stale translate offsets on all rows.
        for (const row of allNavRows) {
          if (childRows.has(row)) {
            if (row.dataset.agyProjectChild !== 'true') row.dataset.agyProjectChild = 'true';
          } else if (row.hasAttribute('data-agy-project-child')) {
            delete row.dataset.agyProjectChild;
          }
          if (moreRows.has(row)) {
            if (row.dataset.agyProjectMore !== 'true') row.dataset.agyProjectMore = 'true';
          } else if (row.hasAttribute('data-agy-project-more')) {
            delete row.dataset.agyProjectMore;
          }
          if (!shifted.has(row) && row.style.translate) row.style.translate = '';
        }
      } finally {
        applying = false;
      }
    }

    function scheduleSync() {
      if (applying || frame) return;
      frame = requestAnimationFrame(syncProjects);
    }

    function enhanceProjectMenu(menu) {
      if (!menu || menu.classList.contains('agy-file-menu')) return;
      const copyItem = menu.querySelector('[data-testid="group-header-copy-item"]');
      if (!copyItem) return;
      const triggerId = menu.getAttribute('aria-labelledby');
      const trigger = triggerId ? document.getElementById(triggerId) : null;
      const projectId = trigger?.closest('[data-sidebar-section-drop-id]')?.dataset.sidebarSectionDropId;
      if (!projectId) return;
      const isPinned = getPinned().includes(projectId);
      const label = pinLabel(isPinned);
      let item = menu.querySelector('[data-agy-project-pin-item]');
      if (!item) {
        item = document.createElement('div');
        item.setAttribute('role', 'menuitem');
        item.tabIndex = -1;
        item.dataset.agyProjectPinItem = 'true';
        item.className = copyItem.className;
        item.addEventListener('pointerenter', () => {
          item.setAttribute('data-highlighted', '');
        });
        item.addEventListener('pointerleave', () => {
          item.removeAttribute('data-highlighted');
        });
        item.addEventListener('click', event => {
          event.preventDefault();
          event.stopPropagation();
          globalThis.__agyPureLanguage?.togglePinnedProject?.(projectId);
          if (trigger?.getAttribute('aria-expanded') === 'true') trigger.click();
          else document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
        });
        menu.prepend(item);
      }
      item.innerHTML = (isPinned ? PIN_FILLED : PIN_OUTLINE) + '<span></span>';
      item.querySelector('span').textContent = label;
    }

    const navObs = new MutationObserver(() => scheduleSync());
    navObs.observe(nav, {childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'aria-expanded', 'data-index']});

    const menuObs = new MutationObserver(records => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node.nodeType !== 1) continue;
          if (node.matches?.('[role="menu"]')) enhanceProjectMenu(node);
          node.querySelectorAll?.('[role="menu"]').forEach(enhanceProjectMenu);
        }
      }
    });
    menuObs.observe(document.body, {childList: true, subtree: true});
    syncProjects();

    return {
      sync() {
        cancelAnimationFrame(frame);
        frame = 0;
        syncProjects();
      },
      remove() {
        cancelAnimationFrame(frame);
        navObs.disconnect();
        menuObs.disconnect();
        for (const el of nav.querySelectorAll('.agy-project-pin-btn, .agy-project-pin-badge')) el.remove();
        for (const el of document.querySelectorAll('[data-agy-project-pin-item]')) el.remove();
        for (const row of nav.querySelectorAll('[data-index]')) {
          if (row.style.translate) row.style.translate = '';
          delete row.dataset.agyProjectPinned;
          delete row.dataset.agyProjectChild;
          delete row.dataset.agyProjectMore;
        }
      }
    };
  }
  function installFileContextMenu() {
    const isWin = root.dataset.agyPlatform === 'win32';
    const hasVsCode = Boolean(capabilities?.hasVsCode);
    const openWithApps = Array.isArray(capabilities?.openWithApps) ? capabilities.openWithApps : [];
    const icons = {
      vscode: '<svg class="agy-file-menu-icon" viewBox="0 0 24 24" aria-hidden="true"><path fill="#0065A9" d="M23.15 2.587L18.21.21a1.494 1.494 0 0 0-1.705.29l-9.46 8.63-4.12-3.128a.999.999 0 0 0-1.276.057L.327 7.261A1 1 0 0 0 .326 8.74L3.899 12 .326 15.26a1 1 0 0 0 .001 1.479L1.65 17.94a.999.999 0 0 0 1.276.057l4.12-3.128 9.46 8.63a1.492 1.492 0 0 0 1.704.29l4.942-2.377A1.5 1.5 0 0 0 24 20.06V3.939a1.5 1.5 0 0 0-.85-1.352zm-5.146 14.861L10.826 12l7.178-5.448v10.896z"/><path fill="#007ACC" d="M23.15 2.587L18.21.21a1.494 1.494 0 0 0-1.705.29l-9.46 8.63 3.781 2.87 7.178-5.448v10.896l5.146 2.612A1.5 1.5 0 0 0 24 20.06V3.939a1.5 1.5 0 0 0-.85-1.352z"/><path fill="#1F9CF0" d="M18.004 17.448V6.552L24 3.939v16.121l-5.996-2.612z"/></svg>',
      visualstudio: '<svg class="agy-file-menu-icon" viewBox="0 0 24 24" aria-hidden="true"><path fill="#7B43B8" d="M17.5 1.5L9 9.7 3.8 5.8 1.5 7v10l2.3 1.2L9 14.3l8.5 8.2 5-2.1V3.6l-5-2.1zm0 6.2v8.6L12.1 12l5.4-4.3z"/><path fill="#A66EE8" d="M17.5 1.5v6.2L12.1 12l5.4 4.3v6.2l5-2.1V3.6l-5-2.1z"/></svg>',
      sublime: '<svg class="agy-file-menu-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="2" width="20" height="20" rx="4" fill="#4D4D4E"/><path fill="#FF9800" d="M17.8 7.4L6.2 11.1V7.9l11.6-3.7v3.2zm0 5.4L6.2 16.5v-3.2l11.6-3.7v3.2zm0 5.4l-11.6 3.6v-3.2l11.6-3.6v3.2z"/></svg>',
      cursor: '<svg class="agy-file-menu-icon" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2L3 7v10l9 5 9-5V7l-9-5zm0 2.3L18.7 8 12 11.7 5.3 8 12 4.3zm-7 5.4l6 3.3v6.7l-6-3.3V9.7zm8 10v-6.7l6-3.3v6.7l-6 3.3z"/></svg>',
      notepadpp: '<svg class="agy-file-menu-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="2" width="18" height="20" rx="3" fill="#70B953"/><path fill="#fff" d="M7 7h10v2H7zm0 4h10v2H7zm0 4h7v2H7z"/></svg>',
      typora: '<svg class="agy-file-menu-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="2.5" width="19" height="19" rx="3.5" fill="#F2F2F2" stroke="#999" stroke-width="1"/><path fill="#222" d="M7.5 7h9v2.2h-3.3V17h-2.4V9.2H7.5z"/></svg>',
      antigravity: '<svg class="agy-file-menu-icon" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M12 3.2c-3.8 0-4.6 9.8-8.2 14.3-1.2 1.5.5 2.4 1.8 1.5 3.1-2.2 3.2-6.4 6.4-6.4s3.3 4.2 6.4 6.4c1.3.9 3 0 1.8-1.5C16.6 13 15.8 3.2 12 3.2z"/></svg>',
      addToChat: '<svg class="agy-file-menu-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5c-1.4 0-2.7-.3-3.9-.9L3 20.5l1.4-5.2A8.5 8.5 0 1 1 21 11.5Z"/><path d="M12 8.5v6"/><path d="M9 11.5h6"/></svg>',
      notepad: '<svg class="agy-file-menu-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="2.5" fill="#4BA3E3"/><path fill="#fff" d="M7.5 8h9v1.5h-9zm0 3.5h9V13h-9zm0 3.5h6v1.5h-6z"/></svg>',
      defaultApp: '<svg class="agy-file-menu-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path fill="currentColor" d="M3 8h18v1.5H3z"/><circle cx="6.2" cy="6.2" r="0.9" fill="#E66465"/><circle cx="9.2" cy="6.2" r="0.9" fill="#F5B942"/><circle cx="12.2" cy="6.2" r="0.9" fill="#52C46E"/></svg>',
      explorer: '<svg class="agy-file-menu-icon" viewBox="0 0 24 24" aria-hidden="true"><path fill="#F3C14B" d="M3 6.5A2.5 2.5 0 0 1 5.5 4h4.2l2 2h6.8A2.5 2.5 0 0 1 21 8.5v9A2.5 2.5 0 0 1 18.5 20h-13A2.5 2.5 0 0 1 3 17.5v-11z"/><path fill="#E3A92B" d="M3 9h18v1.2H3z"/></svg>',
      terminal: '<svg class="agy-file-menu-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="4" width="19" height="16" rx="2.5" fill="#2B2B2B" stroke="#666" stroke-width="1.2"/><path fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M6.8 9.2l3.1 2.8-3.1 2.8M12 15h4.5"/></svg>'
    };

    const menu = document.createElement('div');
    menu.className = 'agy-file-menu';
    menu.popover = 'manual';
    menu.setAttribute('role', 'menu');
    document.body.append(menu);

    let currentHref = null;
    let currentSource = null;
    let open = false;
    let subCloseTimer = 0;

    function clearSubCloseTimer() {
      if (subCloseTimer) {
        clearTimeout(subCloseTimer);
        subCloseTimer = 0;
      }
    }

    function looksLikeLocalFile(value) {
      if (typeof value !== 'string') return false;
      const v = value.trim();
      return /^file:\/\//i.test(v) || /^vscode:\/\/file\//i.test(v) ||
        /^[a-zA-Z]:[\\/]/.test(v) || /^\/(?:Users|home|Applications|opt|etc|tmp|var|Volumes)\//.test(v);
    }

    function resolveFileTarget(target) {
      const el = target instanceof Element ? target : target?.parentElement;
      if (!el) return null;
      const anchor = el.closest('a[href]');
      if (anchor) {
        const raw = anchor.getAttribute('href') || anchor.href || '';
        if (looksLikeLocalFile(raw)) return raw;
      }
      const dataEl = el.closest('[data-href],[data-path],[data-file-path]');
      if (dataEl) {
        for (const attr of ['data-href', 'data-path', 'data-file-path']) {
          const raw = dataEl.getAttribute(attr);
          if (looksLikeLocalFile(raw)) return raw;
        }
      }
      const scope = el.closest('[data-testid="agent-response"], [data-testid="user-message-content"], [data-markdown-root]');
      if (scope && fiberKey) {
        for (let cur = el; cur && cur !== scope.parentElement; cur = cur.parentElement) {
          const fiber = cur[fiberKey];
          for (let f = fiber, depth = 0; f && depth < 8; f = f.return, depth++) {
            const props = f.memoizedProps;
            if (!props || typeof props !== 'object') continue;
            for (const key of ['href', 'url', 'uri', 'filePath', 'path', 'absolutePath', 'fsPath']) {
              if (looksLikeLocalFile(props[key])) return props[key];
            }
            if (looksLikeLocalFile(props.node?.properties?.href)) return props.node.properties.href;
          }
          if (cur === scope) break;
        }
      }
      return null;
    }

    function hide() {
      clearSubCloseTimer();
      if (!open) return;
      open = false;
      currentHref = null;
      currentSource = null;
      try { if (menu.matches(':popover-open')) menu.hidePopover(); } catch {}
    }

    function toFileUri(raw) {
      const clean = String(raw || '').trim().replace(/#.*$/, '');
      if (/^file:\/\//i.test(clean)) {
        try { return new URL(clean).href; } catch { return clean; }
      }
      if (/^[A-Za-z]:[\\/]/.test(clean)) {
        const normalized = clean.replace(/\\/g, '/');
        return 'file:///' + normalized.split('/').map((seg, i) => i === 0 ? seg : encodeURIComponent(seg)).join('/');
      }
      if (clean.startsWith('/')) {
        return 'file://' + clean.split('/').map(seg => encodeURIComponent(seg)).join('/');
      }
      return clean;
    }

    function addFileToChat(href, sourceTarget) {
      const uri = toFileUri(href);
      if (!uri) return;
      const scope = sourceTarget instanceof Element
        ? sourceTarget.closest('[data-testid="conversation-view"], [data-pane-id]')
        : null;
      const findEditable = rootEl => {
        const list = rootEl ? [...rootEl.querySelectorAll('[data-testid="agent-input-box"] [contenteditable="true"]')] : [];
        return list.find(el => el.offsetParent !== null) || list[0] || null;
      };
      const editable = findEditable(scope) || findEditable(document);
      if (!editable) return;
      let dropped = false;
      try {
        const dt = new DataTransfer();
        dt.setData('application/vnd.code.uri-list', uri);
        dt.setData('text/uri-list', uri);
        const ev = new Event('drop', { bubbles: true, cancelable: true });
        Object.defineProperty(ev, 'dataTransfer', { value: dt });
        editable.dispatchEvent(ev);
        dropped = ev.defaultPrevented;
      } catch {}
      editable.focus();
      if (!dropped) {
        let displayPath = uri.replace(/^file:\/\/\//i, '');
        if (!/^[A-Za-z]:/.test(displayPath) && /^file:\/\//i.test(uri)) displayPath = '/' + displayPath;
        try { displayPath = decodeURIComponent(displayPath); } catch {}
        try { document.execCommand('insertText', false, displayPath + ' '); } catch {}
      }
    }

    function trigger(action, appId) {
      const href = currentHref;
      const sourceTarget = currentSource;
      hide();
      if (!href) return;
      if (action === 'addToChat') {
        addFileToChat(href, sourceTarget);
        return;
      }
      if (typeof window.__agyPureFileAction !== 'function') return;
      const payload = appId ? { action, appId, href } : { action, href };
      window.__agyPureFileAction(JSON.stringify(payload));
    }

    function makeItem(label, action, iconHtml = '', appId) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'agy-file-menu-item';
      btn.setAttribute('role', 'menuitem');
      const slot = document.createElement('span');
      slot.className = 'agy-file-menu-slot';
      if (iconHtml) slot.innerHTML = iconHtml;
      const text = document.createElement('span');
      text.className = 'agy-file-menu-label';
      text.textContent = label;
      btn.append(slot, text);
      btn.addEventListener('click', () => trigger(action, appId));
      return btn;
    }

    function positionSubmenu(subWrap, submenu) {
      submenu.style.top = '-5px';
      const rect = submenu.getBoundingClientRect();
      if (!rect.height) return;
      const pad = 8;
      const overflowBottom = rect.bottom - (window.innerHeight - pad);
      if (overflowBottom > 0) {
        const wrapRect = subWrap.getBoundingClientRect();
        const maxUp = wrapRect.top - pad;
        const shift = Math.min(overflowBottom, Math.max(0, maxUp));
        submenu.style.top = (-5 - shift) + 'px';
      }
    }

    function buildMenu() {
      menu.replaceChildren();
      menu.append(makeItem(t('fileMenu.addToChat'), 'addToChat', icons.addToChat));
      const topSep = document.createElement('div');
      topSep.className = 'agy-file-menu-sep';
      menu.append(topSep);
      menu.append(makeItem(t('fileMenu.open'), 'open'));
      if (hasVsCode) {
        menu.append(makeItem(t('fileMenu.openInVscode'), 'openInVscode', icons.vscode));
      }

      if (isWin) {
        const subWrap = document.createElement('div');
        subWrap.className = 'agy-file-menu-subwrap';
        const subTrigger = document.createElement('button');
        subTrigger.type = 'button';
        subTrigger.className = 'agy-file-menu-item agy-file-menu-has-sub';
        subTrigger.setAttribute('role', 'menuitem');
        subTrigger.setAttribute('aria-haspopup', 'menu');
        subTrigger.setAttribute('aria-expanded', 'false');
        subTrigger.innerHTML = '<span class="agy-file-menu-slot"></span><span class="agy-file-menu-label"></span><span class="agy-file-menu-chevron" aria-hidden="true">›</span>';
        subTrigger.querySelector('.agy-file-menu-label').textContent = t('fileMenu.openWith');

        const submenu = document.createElement('div');
        submenu.className = 'agy-file-submenu';
        submenu.setAttribute('role', 'menu');
        const subScroll = document.createElement('div');
        subScroll.className = 'agy-file-submenu-scroll';

        const editorIds = ['vscode', 'visualstudio', 'sublime', 'cursor', 'notepadpp', 'typora', 'antigravity', 'notepad'];
        for (const id of editorIds) {
          const app = openWithApps.find(item => item.id === id);
          if (!app) continue;
          const label = id === 'notepad' ? t('fileMenu.openInNotepad') : app.label;
          subScroll.append(makeItem(label, 'openApp', icons[id] || '', id));
        }

        subScroll.append(makeItem(t('fileMenu.defaultApp'), 'open', icons.defaultApp));
        subScroll.append(makeItem(t('fileMenu.fileExplorer'), 'reveal', icons.explorer));

        const shellIds = ['terminal', 'gitbash', 'wsl'];
        for (const id of shellIds) {
          const app = openWithApps.find(item => item.id === id);
          if (!app) continue;
          const label = id === 'terminal' ? t('fileMenu.terminal') : app.label;
          subScroll.append(makeItem(label, 'openApp', icons[id] || '', id));
        }

        const subSep = document.createElement('div');
        subSep.className = 'agy-file-menu-sep';
        subScroll.append(subSep);
        subScroll.append(makeItem(t('fileMenu.chooseApp'), 'openWith'));
        submenu.append(subScroll);

        function openSubmenu() {
          clearSubCloseTimer();
          subWrap.dataset.open = 'true';
          subTrigger.setAttribute('aria-expanded', 'true');
          requestAnimationFrame(() => positionSubmenu(subWrap, submenu));
        }
        function scheduleCloseSubmenu(delayMs = 280) {
          clearSubCloseTimer();
          subCloseTimer = setTimeout(() => {
            delete subWrap.dataset.open;
            subTrigger.setAttribute('aria-expanded', 'false');
          }, delayMs);
        }

        subTrigger.addEventListener('click', event => {
          event.preventDefault();
          event.stopPropagation();
          openSubmenu();
        });
        subWrap.addEventListener('pointerenter', openSubmenu);
        submenu.addEventListener('pointerenter', openSubmenu);
        subWrap.addEventListener('pointerleave', () => scheduleCloseSubmenu(280));
        subWrap.addEventListener('focusin', openSubmenu);

        subWrap.append(subTrigger, submenu);
        menu.append(subWrap);

        // Gently close submenu if hovering another top-level item directly (with short grace for diagonal moves).
        menu.onpointerover = event => {
          if (subWrap.contains(event.target)) {
            clearSubCloseTimer();
            return;
          }
          if (subWrap.dataset.open === 'true' && event.target.closest('.agy-file-menu-item')) {
            scheduleCloseSubmenu(180);
          }
        };
      }

      const sep = document.createElement('div');
      sep.className = 'agy-file-menu-sep';
      menu.append(sep);

      menu.append(makeItem(t('fileMenu.saveAs'), 'saveAs'));
      menu.append(makeItem(t('fileMenu.copyPath'), 'copyPath'));
      menu.append(makeItem(t('fileMenu.copyContent'), 'copyContent'));
      menu.append(makeItem(t(isWin ? 'fileMenu.revealWin' : 'fileMenu.revealMac'), 'reveal'));
    }

    function showAt(x, y, href, sourceTarget) {
      currentHref = href;
      currentSource = sourceTarget || null;
      buildMenu();
      menu.style.left = '0px';
      menu.style.top = '0px';
      menu.classList.remove('agy-submenu-left');
      if (!menu.matches(':popover-open')) menu.showPopover();
      open = true;
      const rect = menu.getBoundingClientRect();
      const pad = 8;
      const left = Math.max(pad, Math.min(x, window.innerWidth - rect.width - pad));
      const top = Math.max(pad, Math.min(y, window.innerHeight - rect.height - pad));
      menu.style.left = left + 'px';
      menu.style.top = top + 'px';
      if (left + rect.width + 210 > window.innerWidth) {
        menu.classList.add('agy-submenu-left');
      }
    }

    function onContextMenu(event) {
      if (event.shiftKey) return;
      const href = resolveFileTarget(event.target);
      if (!href) {
        hide();
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      showAt(event.clientX, event.clientY, href, event.target);
    }

    function onPointerDown(event) {
      if (open && !menu.contains(event.target)) hide();
    }
    function onKeyDown(event) {
      if (open && event.key === 'Escape') {
        event.preventDefault();
        hide();
      }
    }

    document.addEventListener('contextmenu', onContextMenu, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('blur', hide);
    window.addEventListener('resize', hide);
    document.addEventListener('scroll', hide, true);

    return {
      remove() {
        hide();
        document.removeEventListener('contextmenu', onContextMenu, true);
        document.removeEventListener('pointerdown', onPointerDown, true);
        document.removeEventListener('keydown', onKeyDown, true);
        window.removeEventListener('blur', hide);
        window.removeEventListener('resize', hide);
        document.removeEventListener('scroll', hide, true);
        menu.remove();
      }
    };
  }

  globalThis.__agyPureSidebar = {
    nav, version, wantsAudio, audioFrame, usageRequest: usageUI.usageRequest, setCacheUsage: usageUI.receive,
    syncPinnedProjects: () => projectPinning?.sync?.(),
    remove() {
      projectPinning?.remove();
      fileContextMenu?.remove();
      observer.disconnect();
      for (const event of titleEvents) nav.removeEventListener(event, queueTitle);
      audioFrame(null);
      titleMotion.removeEventListener('change', queueTitle);
      titleChanges.disconnect();
      titleSize.disconnect();
      cancelAnimationFrame(titleFrame);
      titleAnimation?.cancel();
      nav.removeEventListener('click', animateProject, true);
      foldMotion.removeEventListener('change', clearProjectMotion);
      clearProjectMotion();
      window.navigation?.removeEventListener('currententrychange', syncLocation);
      navLanguage.disconnect();
      accountMenu?.remove();
      quotaPreferenceObserver.disconnect();
      quotaController?.remove();
      usageUI.remove();
      home.remove();
      projectStyle.remove();
      style.remove();
      root.removeAttribute('data-agy-pure-sidebar');
      delete root.dataset.agyPlatform;
      root.style.removeProperty('--agy-pure-width');
      delete globalThis.__agyPureSidebar;
    }
  };
  return version;
}
