// Runs in the workbench renderer. Only owned UI strings are eligible for translation.
function mountLanguage(catalogs, preference, version, normalizePreference, createSettings, pluginVersion, palettes, localize, formatMessage) {
  const previous = window.__agyPureLanguage;
  if (previous?.version === version) {
    previous.sync(preference);
    return;
  }
  previous?.remove();
  const key = 'agy-pure:display-language';
  const originalLang = document.documentElement.getAttribute('lang');
  const attributes = ['aria-label', 'title', 'placeholder', 'aria-description', 'data-tooltip-content', 'data-tooltip', 'data-placeholder', 'data-slot-out'];
  const normalize = text => text.trim().toLowerCase().replace(/…/g, '...').replace(/’/g, "'").replace(/\s+/g, ' ');
  let current = '';
  let dictionary;
  const t = (source, values) => formatMessage(Object.hasOwn(dictionary.phrases, source) ? dictionary.phrases[source] : source, values);
  const lookup = section => {
    const index = new Map(Object.keys(catalogs.en.host[section]).map(source => [normalize(source), source]));
    return {has: key => index.has(key), get: key => dictionary[section][index.get(key)]};
  };
  const dateFormatters = new Map();
  function formatDate(locale, cacheId, options, value) {
    const cacheKey = (locale || 'en') + '|' + cacheId;
    let formatter = dateFormatters.get(cacheKey);
    if (!formatter) {
      formatter = new Intl.DateTimeFormat(locale || 'en', options);
      dateFormatters.set(cacheKey, formatter);
    }
    return formatter.format(value);
  }
  const common = lookup('ui');
  const pickerDescription = '[data-mention-menu] [data-testid=menu-option-description]';
  const queuedMessages = lookup('queuedMessages');
  const overview = lookup('overview');
  const fork = lookup('fork');
  const review = lookup('review');
  const feedbackConfirmation = lookup('feedbackConfirmation');
  const settings = lookup('settings');
  const original = new WeakMap();
  let pref = preference;

  try {
    const saved = normalizePreference(JSON.parse(localStorage.getItem(key)), palettes);
    if (saved && saved.time > pref.time) pref = saved;
  } catch { /* local storage can be unavailable in temporary windows */ }

  const settingPage = '.settings-modal-container';
  const archiveToast = '[data-testid="toast-notification"][data-notification-tag^="archive-conversation-"]';
  const forkToast = '[data-testid="toast-notification"][data-notification-tag^="conversation-fork-"]';
  const archiveText = lookup('archiveNotification');
  // The 2.40 tab surface also contains connection UI. Skip only the live terminal.
  const terminalOutput = '[data-testid=terminal-surface],[data-testid=terminal-active]';
  const excluded = [
    'script', 'style', 'svg', 'code', 'pre', 'kbd', 'samp', 'iframe',
    '.agy-pure-home', '.agy-account-button', '#agy-account-popover', '[data-agy-plugin-settings]', '.agy-context-card', '[data-agy-account-identity]', '.agy-avatar', '.agy-quota-button', '#agy-quota-panel', '.monaco-editor', '.cm-editor', '.xterm',
    `:is(.prose,.markdown-body):not(${archiveToast} *, ${forkToast} *)`,
    '[data-testid=user-message-content]', '[data-testid=sidecar-logs-content]', terminalOutput,
    '[data-testid=transcript-line-text]', '[data-testid=background-task-command]', '[data-testid=ssh-host-project-item]',
    '[data-testid=ssh-connect-host-option] span.truncate', '[data-testid=ssh-config-file-name][tabindex]'
  ].join(',');
  const dynamic = [
    '.agy-sidebar-row', '[data-testid=project-header]', '[data-testid=breadcrumb-segment]', '[data-main-content-header] nav a',
    '[data-testid=user-message-bubble]', '[data-testid=agent-response]', '[data-testid=conversation-navigator]',
    '[data-testid=sidecar-row]', '[data-testid=customization-card]', '[data-testid=model-selector-item]',
    '[data-testid=model-selector-custom-item]', '[data-testid=settings-nav-item-Account]',
    '[data-testid=fastpick] [role=option]', '[data-testid=input-attachment]', '[data-testid=sidecar-detail] h1',
    '[data-testid=sidecar-detail] h2', '[data-testid=sidecar-detail] h3', '[data-testid=sidecar-project-link]',
    '[data-testid=project-selector-item]', '[data-testid=project-selector-github-repo-item]', '[data-testid=branch-pill-label]',
    '[data-testid=featured-carousel-headline]', '[data-testid=featured-carousel-description]', '[data-testid=plugin-suggested-prompt-row]',
    '[data-testid=doc-row-title]', '[data-testid=permission-trigger-command]', '[data-testid=step-plan-item]',
    '[data-testid=webview-prompt-message]', '[data-testid=webview-prompt-origin]', '[data-testid=sidecar-untrusted-doc-link]'
  ].join(',');
  const surfaces = [
    settingPage, '[role=navigation]', '[role=menu]', '[role=menuitem]', '[role=dialog]', '[role=tooltip]', '[role=alert]',
    '[role=status]', '[role=listbox]', 'button', '[role=button]', '[data-testid=fastpick]', '.react-tooltip',
    '.surface-composer-card', '[data-testid=agent-input-box]', '[data-testid=model-selector-panel]',
    '[data-testid=workspace-customizations-view]', '[data-testid=project-customizations-content]', '[data-testid=sidecars-view]',
    '[data-testid=bottom-terminal-panel]', '[data-testid=terminal-tab-connecting]', '[data-testid=bottom-terminal-panel-empty]', '[data-testid^="toast-"]', '[data-testid=context-menu-popup]',
    '[data-testid=context-menu-submenu-popup]', '[data-testid=inline-permission-in-chat]', '[data-testid=browser-initial-state]',
    '[data-testid=schedule-editor-panel]', '[data-testid=new-sidecar-modal]', '[data-testid=sidecar-detail]',
    'nav[data-testid=plugins-tabs]', '.sticky:has([data-testid=plugins-tabs])', '[data-testid=customizations-marketplace]',
    '[data-testid=customizations-installed]', '[data-testid=plugin-detail-footer]', '[data-testid=side-panel-new-tab-view]',
    '[data-testid=suggested-actions-section]', '[data-testid=home-greeting]', '[data-testid=project-folder-selection-step]',
    '[data-testid=permissions-menu]', '[data-testid=inline-permission-card]', '[data-testid=changed-files-card-header]',
    '[data-testid=side-question-tab-empty]', '[data-testid=terminal-empty]', '[data-testid=post-onboarding-welcome-modal]',
    '[data-testid=sidecar-list-empty]', '[data-testid=conversation-view] .sr-only', '[data-main-content-header]'
  ].join(',');

  const toolWords = lookup('tools');
  const approvals = lookup('approval');
  const menuWords = lookup('menu');
  const hints = lookup('hints');
  const menuSurface = '[role=menu],[role=menuitem],[data-testid=context-menu-popup],[data-testid=context-menu-submenu-popup],[data-testid=app-logo-menu],[data-testid=title-menu-bar]';
  // 2.40 puts code-block toolbar buttons inside <pre>. Only localize the
  // controls' attributes, never the body of the rendered code or Markdown.
  const markdownRoot = '.prose,.markdown-body,pre';
  const markdownControl = 'button[data-testid=markdown-table-menu],pre > .md-code-surface > .justify-between > .justify-end > button[data-tooltip-id]';
  const timedSummary = '[data-testid=worked-for-collapsible],[data-testid=progress-updates-collapsible],[data-testid=subagent-group-collapsible]';
  const liveStatus = '[data-testid=agent-loading],[data-testid=ephemeral-tool-status],[data-testid=idle-status-text],[data-testid=live-status-row],[data-testid=tool-group-collapsible] .shimmer-text-content';
  const thinkingStatus = '[data-testid=thinking-collapsible-trigger],.tabular-nums .shimmer-text-content';
  const durationText = duration => duration.replace(/(\d+)([hms])/g, (_, count, unit) =>
    t('{count}' + unit, {count}));
  const toolSummary = '[data-testid=tool-group-collapsible],[data-testid=ephemeral-tool-status],[data-testid=agent-loading]';
  const toolLabel = `:is(${toolSummary}, [data-testid=idle-status-text]) > .animate-shimmer-text,
    [data-testid=worked-for-collapsible] > [data-agy-live-summary]`;
  const pendingLabels = new Set();
  const toolRows = new Map();
  // Remember the last rendered width, including intermediate frames during a transition.
  const labelWidths = new WeakMap();
  const labelSizes = new ResizeObserver(entries => {
    for (const entry of entries) labelWidths.set(entry.target, entry.borderBoxSize[0].inlineSize);
  });
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let labelFrame = 0;

  function queueLabel(label) {
    pendingLabels.add(label);
    if (!labelFrame) labelFrame = requestAnimationFrame(() => refreshLabels(true));
  }

  // Read after React and the language observer have both finished updating this frame.
  function refreshLabels(animate) {
    cancelAnimationFrame(labelFrame);
    labelFrame = 0;
    const replaced = new Map();
    const updatedRows = new Set([...pendingLabels].map(label => label.parentElement));
    for (const [row, state] of toolRows) {
      // A new caption can replace the old span inside the same native button.
      if (row.isConnected && (updatedRows.has(row) || state.label.matches(toolLabel) && state.label.isConnected)) continue;
      if (!row.isConnected) replaced.set(state.parent, state);
      labelSizes.unobserve(state.label);
      state.stop?.();
      toolRows.delete(row);
    }
    for (const label of pendingLabels) {
      if (!label.isConnected || !label.matches(toolLabel)) continue;
      const row = label.parentElement;
      const last = toolRows.get(row) ?? replaced.get(row.parentElement);
      const text = label.textContent.trim();
      if (last?.label === label && last.text === text) continue;
      const fromWidth = last && labelWidths.get(last.label);
      if (last && last.label !== label) labelSizes.unobserve(last.label);
      last?.stop?.();
      if (label.nextElementSibling) labelSizes.observe(label, {box: 'border-box'});
      const state = {label, text, parent: row.parentElement};
      toolRows.set(row, state);
      if (!animate || !text || text === last?.text || reducedMotion.matches) continue;
      const toWidth = label.getBoundingClientRect().width;
      if (!toWidth) continue;

      // Let flex layout carry the elapsed time and chevron together as the caption changes size.
      let resize;
      if (fromWidth > 0 && label.nextElementSibling && Math.abs(toWidth - fromWidth) >= 1) {
        resize = label.animate([{width: fromWidth + 'px'}, {width: toWidth + 'px'}],
          {duration: 480, easing: 'cubic-bezier(.25,.7,.25,1)'});
      }
      // In the recording, each glyph first appears faint, then a softer trailing edge fills it in.
      // Both gradients turn transparent halfway across a double-width image, plus their feather.
      // Use the final caption width so resizing the timer's flex sibling cannot speed up the sweep.
      const maskImage = 'linear-gradient(to right, #0005 50%, transparent 51.5%), ' +
        'linear-gradient(to right, black 50%, transparent 60.5%)';
      const revealFrame = (leadingEdge, trailingEdge) => ({
        maskImage, maskSize: (2 * toWidth) + 'px 100%', maskRepeat: 'no-repeat',
        maskPosition: [leadingEdge, trailingEdge].map(edge => (edge - 1) * toWidth + 'px center').join(', ')
      });
      const reveal = label.animate([revealFrame(-0.10, -0.43), revealFrame(1.18, 1)],
        {duration: 560, easing: 'linear'});
      let fade;
      if (last?.text) {
        const left = label.getBoundingClientRect().left - row.getBoundingClientRect().left;
        row.style.setProperty('--agy-tool-label-left', left + 'px');
        row.dataset.agyPreviousToolLabel = last.text;
        fade = row.animate([{opacity: 1}, {opacity: 0}], {
          pseudoElement: '::after', duration: 135, easing: 'cubic-bezier(.33,.67,.67,1)', fill: 'forwards'
        });
      }
      function clearFade() {
        fade?.cancel();
        delete row.dataset.agyPreviousToolLabel;
        row.style.removeProperty('--agy-tool-label-left');
      }
      if (fade) fade.onfinish = clearFade;
      state.stop = () => { resize?.cancel(); reveal.cancel(); clearFade(); };
    }
    pendingLabels.clear();
  }
  const approvalPanel = '[data-testid=inline-permission-card],.no-focus-agent-input:has([data-testid=permission-title])';
  const rawData = '[data-testid=permission-trigger-command] .font-mono,[data-testid=permission-app-header],[data-testid=permission-download-details] dd,[data-testid=subagent-permission-source] .truncate';
  // Keep dynamic entries (e.g. user-named projects in a submenu) verbatim.
  const menuActions = new Set((
    'copy cut paste select-all undo undo-to-here redo rename delete restore remove archive mark-read pin pin-workspace ' +
    'inbox-resolve inbox-snooze inbox-unsnooze group-new group-remove project-new project-remove move-to-group move-to-project move-up move-down ' +
    'settings reveal view-debug reply-agent-message feedback-good feedback-bad quote comment share stop telemetry fork split ' +
    'interruptAgent proceedWithPlan reset edit add open-image-in-new-tab toggle-mute-tab close-tab'
  ).split(' '));
  const ageUnits = {s:'second', m:'minute', h:'hour', d:'day', w:'week', mo:'month', y:'year'};
  function relativeTime(word) {
    if (word === 'just now') return t('just now');
    const match = /^(\d+)(?:\s+(second|minute|hour|day|week|month|year)s?|(mo|[smhdwy])) ago$/.exec(word);
    if (match) return t('{count} {unit} ago', {count: match[1], unit: t(match[2] ?? ageUnits[match[3]])});
  }

  function quotaLimit(label) {
    if (label === 'Weekly limit') return t('Weekly limit');
    if (label === 'Daily limit') return t('Daily limit');
    const window = /^(\d+)([smhd]) limit$/.exec(label);
    if (window) return t('{count}{unit} limit', {count: window[1], unit: t(ageUnits[window[2]])});
  }

  function quotaText(el, node, source, word) {
    if (word === 'gemini models' || word === 'claude and gpt models') return settings.get(word);
    // React renders the number and "% left" separately and can update just the number.
    if (/^\d+$/.test(source) && ['% left', '%'].includes(node.nextSibling?.data)) return t('{count}', {count: source});
    if (source === '% left') return '%';
    const percent = /^(\d+)% left$/.exec(source);
    if (percent) return t('{percent}% left', {percent: percent[1]});

    // A single-bucket group can put the limit and countdown on the same line.
    const reset = /^(?:(.+), )?resets in (<1m|\d+[dhm](?: \d+[hm])?)$/i.exec(source);
    if (reset) {
      const prefix = reset[1] ? (quotaLimit(reset[1]) ?? reset[1]) + '，' : '';
      if (reset[2] === '<1m') return prefix + t('resets in <1m');
      const duration = reset[2].replace(/(\d+)([dhm])/g, (_, n, unit) => n + ' ' + t(ageUnits[unit]));
      return prefix + t('resets in {duration}', {duration});
    }
    return quotaLimit(source);
  }

  function menuLabel(id, label) {
    if (current === 'en' || typeof label !== 'string') return label;
    if (id === 'message-timestamp') return relativeTime(normalize(label)) ?? label;
    if (!menuActions.has(id) && !/^(?:copy-[a-z-]+|snooze-[a-z0-9_-]+|(?:copy|split|fork)-\d+|open-(?:link-)?in-[a-z-]+|link-context-menu-[a-z-]+)$/.test(id)) return label;
    const key = normalize(label);
    return menuWords.get(key) ?? common.get(key) ?? label;
  }

  function approvalTitle(source) {
    const rule = /^Save rule to always allow (.+)\?$/.exec(source);
    const action = rule || /^Allow (.+)\?$/.exec(source);
    if (!action) return;
    const target = Object.hasOwn(dictionary.approvalActions, action[1]) ? dictionary.approvalActions[action[1]] : t('{action}', {action: action[1]});
    return rule ? t('Save rule to always allow {action}?', {action: target}) : t('Allow {action}?', {action: target});
  }

  function approvalChoice(node, source) {
    // Antigravity renders the target as <strong> between two React text nodes.
    // Look up its suffix from the original text even after an observer pass.
    const target = node.nextSibling;
    if (target?.nodeName === 'STRONG') {
      const tail = target.nextSibling;
      const suffix = (original.get(tail)?.get('')?.source ?? tail?.textContent ?? '').trim();
      const scope = suffix.includes('this conversation') ? t('in this conversation') : t('globally');
      switch (source) {
        case 'Yes, allow downloads from': return suffix === 'for this run' ? t('Yes, allow downloads from {target} for this run', {target: ''}) : t('Yes, allow downloads from {target} in this conversation', {target: ''});
        case 'Yes, always allow downloads from': return t('Yes, always allow downloads from');
        case 'Yes, allow': return t('Yes, allow');
        case 'Yes, always allow': return t('Yes, always allow');
        case "Yes, save rule for '": return t('Yes, save rule for \'{target}\' {scope}', {scope, target: ''});
        case "Yes, and always allow '": return t('Yes, and always allow \'{target}\' {scope}', {scope, target: ''});
      }
    }
    if (node.previousSibling?.nodeName === 'STRONG') {
      if (/^(?:'?(?: in this conversation| globally)|in this conversation|for this run|')$/.test(source)) {
        const prefix = node.previousSibling.previousSibling;
        const text = original.get(prefix)?.get('')?.source ?? prefix?.textContent ?? '';
        return text.includes('downloads from') ? t('for this run') : '';
      }
    }
    return approvals.get(normalize(source));
  }

  function summaryText(source) {
    const parts = source.split(', ');
    const translated = parts.map(part => toolWords.get(normalize(part)));
    if (translated.every(Boolean)) return translated.join('，');
    const activity = /^(Running|Editing|Reading|Listing|Searching) (.+)$/s.exec(source);
    if (activity) {
      const verbs = {Running:t('Running'), Editing:t('Editing'), Reading:t('Reading'), Listing:t('Listing'), Searching:t('Searching')};
      return verbs[activity[1]] + ' ' + activity[2];
    }
  }

  function interactionText(el, node, attr, source, word) {
    // null explicitly exempts dynamic values from the ordinary workbench dictionary.
    if (el.closest(rawData)) return null;
    const hint = el.closest('[role=tooltip],.compact-tooltip,[data-hover-card-popup]');
    if (hint && el.closest('[data-testid^="hover-card-title"],[data-testid=lsp-hover-body],[data-testid=lsp-hover-signature]')) return null;
    const isHint = hint || (attr && ['title','aria-label','aria-description','data-tooltip-content','data-tooltip'].includes(attr));
    // Some 2.40 labels live on the region or fieldset instead of its buttons.
    if (attr === 'aria-label') {
      if (word === 'notifications' && el.matches('[role=region]')) return settings.get(word);
      if (el.matches('[data-testid=conversation-navigator], [data-testid=aux-pane-floating-composer], [data-testid=model-selector-effort-info], fieldset') && hints.has(word))
        return hints.get(word);
    }
    if (el.closest('[data-testid=permission-trigger-command]'))
      return !attr && word === 'command:' ? approvals.get(word) : null;
    const option = el.closest('[data-testid^="inline-permission-scope-"],[data-testid=ask-question-option-text],[data-testid=ask-question-option-hover-card]');
    if (option && (el.closest(approvalPanel) || option.dataset.testid === 'ask-question-option-hover-card')) {
      if (el.closest('strong')) return null;
      if (!attr) return approvalChoice(node, source) ?? null;
    }
    if (el.matches('[data-testid=permission-title],[data-testid=inline-permission-card] span.text-compact.font-semibold.leading-snug'))
      return approvals.get(word) ?? approvalTitle(source) ?? null;
    if (!attr && el.closest('[data-testid=permission-download-details] dt,[data-testid=inline-permission-badge],[data-testid=plugin-grant-card] .text-xs'))
      return approvals.get(word);
    if (el.closest(approvalPanel)) {
      if (el.matches('p') || el.closest('[data-testid=inline-permission-error]')) return null;
      if (approvals.has(word)) return approvals.get(word);
      if (word === 'confirm the command is safe to run outside of the sandbox with full network and disk access.')
        return common.get(word);
    }
    if (el.closest(menuSurface)) {
      const item = el.closest('[data-testid^="conversation-group-"],[data-testid^="conversation-project-"]');
      if (item) return null;
      if (overview.has(word)) {
        const trigger = el.closest('[role=menu]')?.getAttribute('aria-labelledby');
        if (trigger && document.getElementById(trigger)?.matches('[data-testid=overview-panel-customize-trigger]'))
          return overview.get(word);
      }
      if (!attr && el.matches('div.pointer-events-none.select-none') &&
          el.closest(menuSurface).querySelector('[data-testid=user-message-undo-menu-item]')) return relativeTime(word);
      if (!attr && /^Version (.+)$/.test(source) && el.closest('[data-testid=app-logo-menu],[data-testid=title-menu-bar],[role=menu]'))
        return t('Version {version}', {version: source.slice('Version '.length)});
      return menuWords.get(word) ?? common.get(word);
    }
    const groupPrefix = 'Models within this group: ';
    if (source.startsWith(groupPrefix) && (el.closest(settingPage) ||
        (hint?.matches('.compact-tooltip') && document.querySelector(settingPage + ' span.cursor-pointer[data-tooltip-id]')))) {
      return t('Models within this group: ') + source.slice(groupPrefix.length);
    }
    if (isHint) {
      if (hint && el.matches('kbd')) return null;
      if (!attr && hint?.hasAttribute('data-hover-card-popup') && source.startsWith('Forked from ') &&
          el.matches('span.truncate') && el.previousElementSibling?.querySelector('svg path[d^="M530-140V-290.77"]'))
        return t('Forked from {name}', {name: source.slice('Forked from '.length)});
      // The clock and the project name use the same metadata row markup.
      if (!attr && source.startsWith('Updated ') && hint?.hasAttribute('data-hover-card-popup') &&
          el.matches('span.truncate') && el.previousElementSibling?.querySelector('svg path[d^="M618.92-298.92"]')) {
        return t('Updated ') + source.slice('Updated '.length);
      }
      for (const prefix of ['Requires manual confirmation: ', 'Conflicts with your configured Ask permission: ']) {
        if (source.startsWith(prefix)) return t(prefix) + source.slice(prefix.length);
      }
      if (el.matches('[data-testid=input-attachment-remove]') && attr === 'aria-label' && source.startsWith('Remove '))
        return t('Remove ') + source.slice(7);
      if (hint || el.matches('button,[role=button],[data-tooltip-id]')) {
        const fixed = hints.get(word) ?? menuWords.get(word);
        if (fixed) return fixed;
        const skip = /^Skip \(([^()]+)\), Skip All \(([^()]+)\)$/.exec(source);
        if (skip) return t('Skip ({skip}), Skip All ({all})', {skip: skip[1], all: skip[2]});
        const shortcut = /^(.+) \(([^()]*[⌘⌥⇧⌃]|(?:Enter|Escape|Esc|Tab|Ctrl|Shift|Alt|Cmd))([^()]*)\)$/.exec(source);
        if (shortcut) {
          const key = normalize(shortcut[1]);
          const prefix = hints.get(key) ?? menuWords.get(key) ?? common.get(key);
          if (prefix) return prefix + '（' + shortcut[2] + shortcut[3] + '）';
        }
      }
    }
    if (hint || el.closest(toolSummary + ',[role=status]')) {
      const pending = /^Waiting for approval to (run \(unsandboxed\)|grant administrator access for|download from|read|write|run|use|access)(?:: ([\s\S]+))?$/.exec(source);
      if (pending) {
        const verbs = {read:t('read'),write:t('write'),run:t('run'),use:t('use'),access:t('access'),'run (unsandboxed)':t('run (unsandboxed)'),'download from':t('download from'),'grant administrator access for':t('grant administrator access for')};
        return t('Waiting for approval to {action}', {action: verbs[pending[1]]}) + (pending[2] ? '：' + pending[2] : '');
      }
      if (word === 'waiting for approval to grant administrator access' || word === 'waiting for your approval') return toolWords.get(word);
    }
    if (el.closest(timedSummary)) {
      const work = /^Worked for ((?:\d+[hms] ?)+)(?: · (\d+) updates?)?$/.exec(source);
      if (work) return t('Worked for {duration}', {duration: durationText(work[1])}) + (work[2] ? ' · ' + t('{count} updates', {count: work[2]}) : '');
      const updates = /^(\d+) updates?$/.exec(source);
      if (updates) return t('{count} updates', {count: updates[1]});
      if (word === 'worked') return t('Worked');
      if (word === 'working' || word === 'working...') return t(word === 'working' ? 'Working' : 'Working...');
    }
    if (el.closest(toolSummary)) {
      if (el.closest('[data-testid=tool-group-elapsed]'))
        return /^\d+h \d+m \d+s$|^\d+m \d+s$|^\d+s$/.test(source) ? durationText(source) : undefined;
      return summaryText(source);
    }
    const step = el.closest('[data-step-list],[data-step-rows],[data-testid=mcp-tool-step]');
    if (step && !el.closest('.font-mono,.whitespace-pre-wrap,.break-all,a,strong')) {
      const header = el.closest('.group.min-h-8.select-none');
      const caption = el.matches('span.text-secondary-foreground') && el.closest('.hidden-if-empty,[data-testid=mcp-tool-step]');
      if (header || caption || el.matches('[data-testid=browser-subagent-steps-earlier]')) {
        if (header && el.matches('.truncate') && !el.classList.contains('text-secondary-foreground') && el.previousElementSibling) return null;
        const wait = /^Waiting for command completion \(up to (\d+) seconds\)$/.exec(source);
        if (wait) return t('Waiting for command completion (up to {count} seconds)', {count: wait[1]});
        return toolWords.get(word);
      }
    }
  }

  const credentials = lookup('credentials');
  const credentialTemplates = Object.keys(catalogs.en.host.credentials).filter(k => k.includes('{')).map(k => {
    const parts = k.split(/\{(\w+)\}/);
    const pattern = parts.map((part, i) => i % 2 ? '(?<' + part + '>.+?)' : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('');
    return [k, new RegExp('^' + pattern + '$', 's')];
  });
  const credentialFields = '[data-testid="environment-env-vars-section"],[data-testid="environment-network-secrets-section"],[data-testid^="credential-"],[data-testid="credentials-error-banner"]';
  const credentialModalInner = '[data-testid="credential-modal"],[data-testid="delete-credential-modal"],[data-testid="mcp-config-modal"]';

  function credentialText(source, word) {
    const fixed = credentials.get(word);
    if (fixed) return fixed;
    for (const [tplKey, pattern] of credentialTemplates) {
      const args = pattern.exec(source)?.groups;
      if (!args) continue;
      if (args.owner) args.owner = args.owner.replace(/^(an Environment Variable|a Network Secret|another credential)(?= \("|$)/,
        owner => credentials.get(normalize(owner)));
      if (args.surface) args.surface = common.get(normalize(args.surface)) ?? args.surface;
      return formatMessage(dictionary.credentials[tplKey], args);
    }
    return settings.get(word) ?? common.get(word);
  }

  const scheduleDates = '[data-testid=automation-next-run],[data-testid=automation-last-run]';
  const scheduleValues = '[data-testid=automation-schedule-value],[data-testid=schedule-repeat],[data-testid=schedule-repeat-option]';
  function scheduleText(source) {
    const time = value => value.replace(/\b(\d{1,2})(?::(\d{2}))? (AM|PM)\b/g, (_, h, m, period) =>
      formatDate(current, 'hm-utc', {hour:'numeric', minute:'2-digit', timeZone:'UTC'},
        Date.UTC(2000, 0, 1, +h % 12 + (period === 'PM' ? 12 : 0), +(m || 0))));
    const calendarDate = value => {
      const match = /^([A-Z][a-z]+) (\d{1,2})(?:, (\d{4}))?$/.exec(value);
      if (!match) return;
      const date = new Date(match[1] + ' ' + match[2] + ', ' + (match[3] ?? '2000') + ' 00:00:00 GMT');
      if (!Number.isNaN(+date)) return date.toLocaleDateString(current, {month:'short', day:'numeric', year:match[3] ? 'numeric' : undefined, timeZone:'UTC'});
    };
    const day = value => {
      if (/^(?:today|tomorrow|weekdays|weekends)$/i.test(value)) {
        const lower = value.toLowerCase();
        return t(lower === 'today' || lower === 'tomorrow' ? lower[0].toUpperCase() + lower.slice(1) : lower);
      }
      const days = value.replace(/(day)s\b/gi, '$1').split(/,? and |, /);
      if (days.every(d => common.has(normalize(d)))) return days.map(d => common.get(normalize(d))).join('、');
      return calendarDate(value) ?? value;
    };
    source = source.charAt(0).toUpperCase() + source.slice(1);
    let m;
    if ((m = /^Keep: (.+)$/.exec(source))) return t('Keep: {schedule}', {schedule: scheduleText(m[1]) ?? m[1]});
    if ((m = /^Next run (?:on )?(.+) around (.+)$/.exec(source))) return t('Next run {day} around {time}', {day: day(m[1]), time: time(m[2])});
    if ((m = /^(Today|Tomorrow|Yesterday) (.+)$/.exec(source))) return t('{time} ' + m[1].toLowerCase(), {time: time(m[2])});
    if ((m = /^Monthly on the (\d+)(?:st|nd|rd|th) at (.+)$/.exec(source))) return t('Monthly on the {day} at {time}', {day: m[1], time: time(m[2]).replaceAll(' and ', '、')});
    if ((m = /^(.+) at (\d.+ [AP]M)$/.exec(source))) {
      const times = time(m[2]).replaceAll(' and ', '、');
      return m[1] === 'Daily' ? t('Daily at {time}', {time: times}) : t('{days} at {time}', {days: day(m[1]), time: times});
    }
    if ((m = /^(Every .+?),? on (.+)$/.exec(source))) return t('{days} at {time}', {days: day(m[2]), time: scheduleText(m[1]) ?? m[1]});
    if ((m = /^Every (\d+) (minutes|hours)$/.exec(source))) return t('Every {count} ' + m[2], {count: m[1]});
    if ((m = /^Every hour at :(\d\d)$/.exec(source))) return t('Every hour at :{minute}', {minute: m[1]});
    if ((m = /^Every hour, (.+) to (.+)$/.exec(source))) return t('Every hour, {from} to {to}', {from: time(m[1]), to: time(m[2])});
    if ((m = /^(\d+)(?:st|nd|rd|th)$/.exec(source))) return t('{day}th', {day: m[1]});
    if ((m = /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat) (.+)$/.exec(source))) return day(m[1]) + ' ' + time(m[2]);
    if ((m = /^([A-Z][a-z]+ \d{1,2}(?:, \d{4})?)(?:, (\d.+))?$/.exec(source))) {
      const date = calendarDate(m[1]);
      if (date) return m[2] ? date + ' ' + time(m[2]) : date;
    }
    if (common.has(normalize(source))) return common.get(normalize(source));
    const formatted = time(source);
    return formatted !== source ? formatted : undefined;
  }

  function translation(el, value, attr, node) {
    const source = value.trim();
    if (attr && el.matches(markdownControl)) return hints.get(normalize(source)) ?? common.get(normalize(source));
    if (el.closest(excluded) || (el.closest('textarea,[contenteditable=true]') && !attr)) return;
    const word = normalize(source);
    if (!attr && el.matches('[data-testid=fork-target-option]')) return menuWords.get(word);
    if (el.closest('[data-agy-fork-source]')) {
      const link = el.closest('button');
      if (link) {
        if (attr === 'title' && el === link && source.startsWith('Open '))
          return t('Open {name}', {name: source.slice(5)});
        return;
      }
      return fork.get(word);
    }
    if (!attr && el.closest(forkToast)) return fork.get(word);
    if (fork.has(word)) {
      const row = el.closest('[data-testid=system-message-row]');
      if (row) {
        const heading = row.querySelector('button[aria-expanded] [title]');
        const title = original.get(heading)?.get('title')?.source ?? heading?.title;
        if (title === 'Conversation Forked' || title === 'Fork Environment Notice') {
          if (el === heading || (!attr && el.matches('p') && (source !== '.' || node.previousSibling?.nodeName === 'CODE')))
            return fork.get(word);
        }
      }
    }
    // A select popup can be portalled outside the settings dialog. Its trigger owns the listbox.
    if (settings.has(word) && el.closest('[role=option]')) {
      const list = el.closest('[role=listbox]');
      if (list?.id && document.querySelector(settingPage + ' button[role=combobox][aria-controls="' + CSS.escape(list.id) + '"]'))
        return settings.get(word);
    }
    if (!attr && el.matches('[data-testid=settings-search-empty]')) {
      const noMatch = /^No settings match \u201c([\s\S]+)\u201d$/.exec(source);
      if (noMatch) return t('No settings match “{query}”', {query: noMatch[1]});
      if (node === el.firstChild || node === el.lastChild) return t(source);
      return;
    }
    if (el.closest('[data-testid=plugin-permission-row],[data-testid=plugin-permission-group]') && !el.closest('[data-testid=plugin-permission-name]')) {
      const label = /^(Allowed in |Revoke: |Revoke all: )(.+)$/.exec(source);
      if (label && (attr === 'aria-label' || el.matches('span.text-muted-foreground,span.text-sm'))) return t(label[1] + '{name}', {name: label[2]});
    }
    const modal = el.closest('[data-modal-shell],[role=dialog]');
    if (/^(Revoke all: |All \d+ will be revoked)/.test(source) && modal?.querySelector('[data-testid=plugin-permission-revoke-all-modal]')) {
      const title = /^Revoke all: (.+)$/.exec(source);
      if (title) return t('Revoke all: {name}', {name: title[1]});
      const count = /^All (\d+) will be revoked\. The plugin will ask before doing this again\.$/.exec(source);
      if (count) return t('All {count} will be revoked. The plugin will ask before doing this again.', {count: count[1]});
    }
    // Credential names, hosts, plugin field labels and editable values belong to the user.
    if (!attr && el.closest('[data-testid^="credential-row-"]') && !el.closest('button,[data-testid=credential-auth-pill],[data-testid=credential-plugin-pill]') && (word !== 'global' || el.matches('span.font-medium.text-foreground'))) return;
    if (!attr && el.closest('[data-testid=credential-host-chips],[data-testid=delete-credential-modal] strong,[data-testid=mcp-config-variable]')) return;
    if (el.closest(credentialFields) || (modal && modal.querySelector(credentialModalInner)) ||
        (source.startsWith('Configure global network secrets') && el.closest(settingPage))) {
      if (el.closest('[data-testid=delete-credential-modal]') && source === 'Are you sure you want to delete') return t(source);
      return credentialText(source, word);
    }
    if (el.closest('[data-testid=automation-name]')) return;
    const scheduleField = el.closest(scheduleDates + ',' + scheduleValues + ',[data-testid^="schedule-time"],[data-testid^="schedule-day-of-month"]');
    // Only the first text node in the automation subtitle is the schedule. Later nodes are project names.
    const subtitle = !attr && el.matches('[data-testid=sidecar-list] .truncate') && el.previousElementSibling?.querySelector('[data-testid=automation-name]');
    if (subtitle && node !== el.firstChild) return;
    if (subtitle || scheduleField && (!attr || attr === 'aria-label' || scheduleField.dataset.testid === 'automation-next-run' && attr === 'title')) {
      const result = scheduleText(source);
      if (result !== undefined) return result;
    }
    if (!attr && el.closest('[data-testid=automation-schedule-editor]')) {
      if (word === 'on') return common.get('day of the week');
      const button = el.closest('[role=group] button[aria-label]');
      if (button && /^[MTWFS]$/.test(source)) {
        const weekday = original.get(button)?.get('aria-label')?.source ?? button.getAttribute('aria-label');
        const index = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'].indexOf(weekday);
        if (index >= 0) return formatDate(current, 'wd-narrow-utc', {weekday:'narrow', timeZone:'UTC'}, Date.UTC(2000, 0, 2 + index));
      }
    }
    if (el.closest('[data-testid^="schedule-custom-unit"]') && ['week','month'].includes(word)) return t(word);
    if (el.closest('[data-testid=automation-model-value]') && source.includes(' · This computer')) {
      return source.replace(/ · This computer( · Same conversation)?$/, (_, same) =>
        ' · ' + common.get('this computer') + (same ? ' · ' + t('Same conversation') : ''));
    }
    if (source.startsWith('Connect an account for ') && el.closest('[data-testid*=consent-callout],[data-testid=new-sidecar-modal]')) {
      const consent = /^Connect an account for (.+) so the agent can run automations while you're offline\.$/.exec(source);
      if (consent) return t("Connect an account for {services} so the agent can run automations while you're offline.", {services: consent[1]});
    }
    if (el.closest('[data-testid=new-sidecar-summary]')) {
      const step = /^Step (\d+) of (\d+)$/.exec(source);
      if (step) return t('Step {step} of {total}', {step: step[1], total: step[2]});
      const parts = source.split(' · ');
      if (parts.length === 2) return (scheduleText(parts[0]) ?? parts[0]) + ' · ' + (common.get(normalize(parts[1])) ?? parts[1]);
    }
    if (!attr && el.closest(archiveToast) && archiveText.has(word)) return archiveText.get(word);
    if (el.closest('.mt-4 > .flex-col.gap-3:has(> .flex-col > .rounded-full > [title])')) {
      // Expanded rows contain user-defined rule, skill, server and tool names.
      if (el.closest('span.truncate')) return;
      if (!attr && el.closest('button')) {
        const show = /^Show (\d+) breakdowns?$/.exec(source);
        if (show) return t('Show {count} breakdowns', {count: show[1]});
        if (source === 'Hide breakdown') return t('Hide breakdown');
        const tools = /^(\d+) tools?$/.exec(source);
        if (tools) return t('{count} tools', {count: tools[1]});
        if (source === 'Hide tools') return t('Hide tools');
      }
      if (!attr && el.matches('.font-medium.text-secondary-foreground') && word === 'other customizations')
        return t('Other customizations');
      if (!attr && el.matches('.tabular-nums')) {
        if (['tokens (', '%)', '(', 'tokens)'].includes(word)) return t(word);
        const ratio = /^([\d\s.,]+ \/ [\d\s.,]+) tokens \(([\d.]+)%\)$/.exec(source);
        if (ratio) return ratio[1] + ' ' + t('tokens (') + ratio[2] + t('%)');
        const paren = /^\(([\d\s.,]+) tokens\)(.*)$/.exec(source);
        if (paren) return t('(') + paren[1] + ' ' + t('tokens)') + paren[2];
      }
      if (attr === 'title') {
        const segment = /^(.+): ([\d\s.,]+) tokens$/.exec(source);
        if (segment) {
          const label = settings.get(normalize(segment[1])) ?? common.get(normalize(segment[1])) ?? segment[1];
          return t('{label}: {count} tokens', {label, count: segment[2]});
        }
      }
    }
    if (!attr && el.matches('.settings-modal-container h2 + .text-muted-foreground')) {
      const caption = /^Manage (project|workspace) (folders|resources)( and settings|, agent settings, and permissions)\.$/.exec(source);
      if (caption) return t(source);
    }
    if (!attr && el.closest('[data-mention-menu]')) {
      if (el.matches('[data-testid=menu-section-header]')) {
        if (word === 'browse') return t('Browse');
        if (word === 'recently opened') return t('Recently opened');
      }
      const field = el.closest('[data-testid=menu-option-label], [data-testid=menu-option-description]');
      if (field?.parentElement?.matches('[data-testid=menu-category-row]')) {
        const option = pickerOption(field);
        if (!option?.isCategoryOption || option.providerId) return;
        const labels = dictionary.mentionCategories[option.trigger];
        return labels && Object.hasOwn(labels, source) ? labels[source] : undefined;
      }
      if (el.closest('[data-testid=menu-option-description], [data-testid=hover-card-description]')) return;
      // Non-category rows display identifiers (commands, skills, files, etc.).
      // The native picker also splits them into spans to highlight typed matches.
      if (el.closest('[data-testid=menu-option-label], [data-testid=menu-option-trailing-label], [data-testid=hover-card-title], [data-testid=hover-card-subtitle]') &&
          !el.closest('[data-testid=menu-category-row]')) return;
      if (word === 'no matching results') return t('No matching results');
      if (el.closest('[data-testid=mention-menu-searching-row]')) return word === 'searching...' ? t('Searching...') : undefined;
      if (word === 'to exit' && el.closest('[data-testid=mention-menu-footer]')) return t('to exit');
    }
    if (!attr && el.closest('[role=menu]') &&
        el.closest('.select-none.flex-col:has(> div > [role=status][aria-live=polite])')) {
      const quota = quotaText(el, node, source, word);
      if (quota !== undefined) return quota;
    }
    if (el.closest('[data-testid=queued-messages-card]')) {
      if (el.closest('[data-queued-msg-id]')) {
        if (!el.closest('button,[role=button]') && !attr) return;
      } else {
        const label = queuedMessages.get(word);
        if (label) return label;
        if (el.matches('[data-testid=queued-messages-status]')) {
          const waiting = /^Waiting on (?:(\d+) subagents?(?: and )?)?(?:(\d+) background tasks?)?(?:: (.+))?$/s.exec(source);
          if (waiting && (waiting[1] || waiting[2])) {
            const [, agents, tasks, titles] = waiting;
            const items = [agents && t('{count} subagents', {count: agents}), tasks && t('{count} background tasks', {count: tasks})].filter(Boolean);
            return t('Waiting on {items}', {items: items.join(t('and'))}) + (titles ? '（' + titles + '）' : '');
          }
        }
        return;
      }
    }
    if (el.closest('[data-testid=conversation-navigator-card]')) {
      if (attr === 'aria-label') {
        const jump = /^Go to turn (\d+) of (\d+)$/.exec(source);
        if (jump) return t('Go to turn {turn} of {total}', {turn: jump[1], total: jump[2]});
      }
      if (!attr && el.matches('.line-clamp-2 > .text-muted-foreground')) {
        if (word === 'no message text') return t('No message text');
        if (word === "couldn't load message") return t('Couldn\'t load message');
      }
      if (!attr && word === 'of' && el.closest('.tabular-nums')) return '/';
      if (!attr && el.matches('.sr-only') && word === 'loading...') return t('Loading...');
      return;
    }
    if (attr === 'aria-label' && el.matches('[data-testid=conversation-navigator-turn]')) {
      const turn = /^Turn (\d+) of (\d+)$/.exec(source);
      if (turn) return t('Turn {turn} of {total}', {turn: turn[1], total: turn[2]});
    }
    // The ref next to the mode name is repository data, even when named "Branch" or "New".
    if (el.closest('[data-testid=diff-view-mode-detail]') ||
        el.matches('[data-testid=diff-view-mode-option] ~ *')) return;
    if (review.has(word) || source.startsWith('All changes since ')) {
      if (el.matches('[data-testid=diff-view-mode-option], [data-testid=diff-view-mode-trigger] > span:first-child') ||
          (el.matches('.line-clamp-2') && el.closest('[role=option]')?.querySelector('[data-testid=diff-view-mode-option]'))) {
        return review.get(word) ?? t('All changes since {ref}', {ref: source.slice('All changes since '.length)});
      }
      const section = el.closest('[data-testid^="review-changes-section-"]');
      if (section && (section.firstElementChild?.contains(el) || (word === 'no file changes' && el.matches('div.text-muted-foreground.text-sm.px-2'))))
        return review.get(word);
      if (word === 'no changes to review' && el.matches('div.items-center.justify-center') && el.closest('[role=region]'))
        return review.get(word);
    }
    if (el.matches('[data-testid=find-bar-match-count]')) {
      const match = /^(\d+) of (\d+\+?)$/.exec(source);
      return match ? match[1] + ' / ' + match[2] : common.get(word);
    }
    if (attr === 'aria-label' && el.closest('[data-side-panel-body]') &&
        ['review', 'review header', 'review changes'].includes(word)) return hints.get(word) ?? common.get(word);
    if ((!attr && el.matches('.agy-hover-label.opacity-50') && el.closest('[data-testid=overview-panel]')) ||
        (attr === 'aria-label' && el.matches('[data-testid=overview-panel-host-overlay]'))) {
      return overview.get(word) ?? common.get(word);
    }
    if (word === 'new conversation') {
      const button = document.querySelector('[data-testid=new-conversation-button]');
      const tooltipId = el.closest('[role=tooltip]')?.id;
      if (button?.contains(el) || (tooltipId && tooltipId === button?.dataset.tooltipId)) return t('New conversation');
    }
    if (word === 'conversations' && el.closest('[data-testid=section-header][data-section-id=standalone] h2'))
      return common.get('recent conversations');
    const sideQuestionName = el.closest('[data-testid=side-question-tab-header-name]');
    if (sideQuestionName) {
      const prefix = 'Edit side question title: ';
      if (attr === 'aria-label' && el === sideQuestionName && source.startsWith(prefix))
        return t('Edit side question title: ') + source.slice(prefix.length);
      return;
    }
    if (el.matches('[data-testid=side-question-tab-header-title],[data-testid=side-question-tab-header-prefix]')) {
      if (source.startsWith('Side Question:')) return t('Side Question:') + source.slice('Side Question:'.length).trimStart();
      return common.get(word);
    }
    if (word === 'quote' && el.closest('.agy-selection-pill button')) return menuWords.get(word);
    // With text transitions enabled the timer has separate prefix, digit and unit nodes.
    if (/^(?:thinking|thought|for\b|\d*s$)/i.test(source) && el.closest(thinkingStatus)) {
      const timer = /^(Thinking for|Thought for) (\d+)s$/.exec(source);
      if (timer) return t(timer[1] === 'Thinking for' ? 'Thinking for {count}s' : 'Thought for {count}s', {count: timer[2]});
      if (word === 'thinking' || word === 'thought process') return common.get(word);
      if (el.closest('[data-slot]') || el.querySelector(':scope > [data-slot]')) {
        if (word === 'thinking for') return t('Thinking for');
        if (word === 'thought for') return t('Thought for');
        if (/^(?:for )?\d*s$/.test(word)) return word.replace(/^for /, t('for ')).replace(/s$/, t('{count}s', {count: ''}));
      }
    }
    if (attr === 'data-slot-out') return;
    if (!attr && feedbackConfirmation.has(word) && el.matches('.animate-fade-in.bg-secondary') &&
        el.closest('[data-testid=conversation-view]')) return feedbackConfirmation.get(word);
    if (!attr && el.matches('span[data-screenshot-volatile][data-tooltip-id]') && el.closest('[data-testid=conversation-view]')) {
      const age = relativeTime(word);
      if (age) return age;
    }
    if (word === 'working' && el.closest(liveStatus)) return t('Working');
    if (word === 'new' && el.closest('[data-testid=model-selector-panel]')) return 'New';
    const reviewed = interactionText(el, node, attr, source, word);
    if (reviewed !== undefined) return reviewed ?? undefined;
    if (/^\d+[smhdw]$/.test(word) && el.closest('.agy-row-status')) {
      const units = {s:t('s'), m:t('m'), h:t('h'), d:t('d'), w:t('w')};
      return word.slice(0, -1) + units[word.at(-1)];
    }
    if (!attr && el.classList.contains('home-greeting-title')) {
      const forms = [
        [/^Hey (.+), what should we build today\?$/, name => name === 'there' ? t('Hey there, what should we build today?') : t('Hey {name}, what should we build today?', {name})],
        [/^Welcome back(?:, (.+))?\. Where should we pick up\?$/, name => name ? t('Welcome back, {name}. Where should we pick up?', {name}) : t('Welcome back. Where should we pick up?')],
        [/^Good to see you(?:, (.+))?\. What's next\?$/, name => name ? t('Good to see you, {name}. What\'s next?', {name}) : t('Good to see you. What\'s next?')]
      ];
      for (const [pattern, render] of forms) {
        const match = pattern.exec(source);
        if (match) return render(match[1]);
      }
    }
    const inSettings = settings.has(word);
    if (inSettings && el.closest('[data-modal-shell], [role=dialog]')?.querySelector('[data-testid=confirm-delete-all-user-data]'))
      return settings.get(word);
    const known = inSettings || common.has(word);
    if (!known && !/^(?:no$|yet$|at$|match “$|”\.$|required to |select (?:model|project), current:|agent permissions preset|branch, current:|where the agent runs, current:|details for |add |you have used |your plan:|thinking|thought for |show \d+ earlier steps|\d+ files? changed)/i.test(source)) return;
    if (el.matches('option:not([value])')) return;
    const id = el.closest('[data-testid]')?.dataset.testid;
    // The standalone label has no leading project or warning icon.
    const standalone = id === 'project-selector-trigger' &&
      el.closest('[data-testid]').firstElementChild?.matches('span.truncate');
    if (attr === 'aria-label') {
      const prefixes = {
        'model-selector-trigger': 'Select model, current: ',
        'project-selector-trigger': 'Select project, current: ',
        'branch-pill-trigger': 'Branch, current: ',
        'location-selector-trigger': 'Where the agent runs, current: ',
        'permissions-selector-trigger': 'Agent permissions preset selector, current: '
      };
      const prefix = Object.hasOwn(prefixes, id) && prefixes[id];
      if (prefix && source.startsWith(prefix)) {
        const name = source.slice(prefix.length);
        if (standalone && name === 'No Project') return t(prefix) + common.get('no project');
        const nameIsMode = id === 'permissions-selector-trigger' || id === 'location-selector-trigger';
        return t(prefix) + (nameIsMode ? common.get(name.toLowerCase()) || name : name);
      }
    }
    if (id === 'project-selector-trigger' && !attr)
      return standalone && source === 'No Project' ? common.get(word) : undefined;
    if (el.closest('[data-testid=featured-carousel]') && el.closest('a,button')) {
      if (source.startsWith('Details for ')) return t('Details for {name}', {name: source.slice(12)});
      if (source.startsWith('Add ')) return t('Add {name}', {name: source.slice(4)});
    }
    if (id === 'sidecar-list-empty' && !attr) {
      if (el.dataset.testid === id && el.childNodes.length > 2) {
        const nodeIndex = Array.prototype.indexOf.call(el.childNodes, node);
        // One React text node contains the search query, including any dictionary words.
        if (nodeIndex === 0) return t('No');
        if (nodeIndex === 1 && word === 'automations') return t('automations');
        if (word === 'match “' && nodeIndex === 2) return t('match “');
        if (word === '”.' && nodeIndex === 4) return '”。';
        return;
      }
      if (word === 'no') return dictionary.emptyList.No;
      if (word === 'yet') return '';
    }
    if (word === 'at' && el.closest('[data-testid*=schedule], [data-testid=new-sidecar-modal]')) return '';
    if (/^required to (create|continue): /i.test(source) && el.closest('[data-testid=new-sidecar-modal]')) {
      const [action, rest] = source.split(': ');
      const fields = rest.split(', ').map(f => Object.hasOwn(dictionary.phrases, f) ? t(f) : undefined);
      if (fields.every(Boolean)) return t(action.toLowerCase().endsWith('create') ? 'Required to create: {fields}' : 'Required to continue: {fields}', {fields: fields.join('、')});
    }
    if (el.closest(settingPage) && word.startsWith('you have used ')) {
      const m = /^You have used some of your (weekly|5-hour) limit, it will fully refresh in (.+)\.$/i.exec(source);
      if (m && /^(?:\d+ (?:days?|hours?|minutes?)(?:, | and )?)+$/.test(m[2])) {
        const duration = m[2].replace(/(\d+) (days?|hours?|minutes?)/g, (_, n, unit) =>
          n + ({d:t(' days'),h:t(' hours'),m:t(' minutes')})[unit[0]]).replace(/, | and /g, ' ');
        return t('You have used some of your ' + m[1].toLowerCase() + ' limit, it will fully refresh in {duration}.', {duration});
      }
    }
    if (word.startsWith('your plan: ') && el.closest(settingPage))
      return t('Your plan: ') + source.slice(11);
    if (el.closest('[data-testid=changed-files-card-header]')) {
      const count = /^(\d+) files? changed$/.exec(source);
      if (count) return t('{count} files changed', {count: count[1]});
    }
    if (el.closest('[data-testid=agent-response]') && el.closest('button,[aria-expanded]')) {
      const duration = /^(Thinking for|Thought for) (\d+)s$/.exec(source);
      if (duration) return t(duration[1] === 'Thinking for' ? 'Thinking for {count}s' : 'Thought for {count}s', {count: duration[2]});
    }
    if (id === 'browser-subagent-steps-earlier') {
      const earlier = /^Show (\d+) earlier steps?$/.exec(source);
      if (earlier) return t('Show {count} earlier steps', {count: earlier[1]});
    }
    if (!known) return;
    const inPrefs = el.closest(settingPage);
    const dataContainer = el.closest(dynamic);
    if (dataContainer) {
      // Native actions may be nested inside rows displaying user or third-party content.
      const action = el.closest('button,[role=button],[role=menuitem]');
      const safeAction = action && action !== dataContainer && /(?:-button|-action|-toggle|-trigger|-settings|-review)$/.test(action.dataset.testid || '');
      const chatAction = dataContainer.matches('[data-testid=agent-response],[data-testid=user-message-bubble]') &&
        (el.closest('[data-testid=inline-permission-card],[data-testid=user-message-actions],[data-testid=changed-files-card-header]') ||
         (el.closest('button,[aria-expanded]') && /^(?:copy|copied|good response|bad response|thinking(?:\.\.\.)?|thought process|show|hide|hide earlier steps)$/.test(word)) ||
         (el.matches('h6.sr-only') && ['agent said','agent working','you said'].includes(word)));
      const status = el.matches('.text-secondary-foreground.px-2.py-1') && word === 'user cancelled agent execution.';
      const effort = el.closest('[data-testid=model-selector-effort-option]');
      const tooltip = (attr && ['project settings','more options'].includes(word)) ||
        (word === 'notice' && dataContainer.matches('[data-testid=model-selector-item]') && dataContainer.dataset.modelLabel?.toLowerCase() !== word);
      if (!safeAction && !status && !effort && !tooltip && !chatAction) return;
    }
    if (!attr && word === 'system' && el.matches('[data-testid=settings-sidebar] h2')) return t('System');
    if (el.closest('[data-testid^="settings-nav-item-"]')) {
      const tab = el.closest('[data-testid^="settings-nav-item-"]').dataset.testid.slice('settings-nav-item-'.length);
      if (!['General','App','Appearance','Voice','Shortcuts','Notifications','Models','Usage','Permissions','Browser','Conversations','Provide Feedback','Developer','Agents','Environments','Credentials','Running'].includes(tab)) return;
    }
    if (!attr && el.closest('[data-testid=section-header][data-section-id^="convgroup:"]')) return;
    if (!attr && el.closest('[data-testid=model-selector-trigger]') && !/^(?:select model|no model selected|low|medium|high|very high|extra high|minimal)$/.test(word)) return;
    // On project settings pages the large page heading is the editable project name.
    if (!attr && inPrefs && el.closest('h2') && el.closest('.max-w-2xl')?.querySelector('[data-testid=project-customizations-content], [data-testid=delete-project-button]')) return;
    if (!attr && !dataContainer && el.closest('[data-testid=autoscroll-viewport]') &&
        !el.closest('button,[role=button],[role=menu],[data-testid=inline-permission-in-chat],.sr-only') &&
        !(el.matches('.text-secondary-foreground.px-2.py-1') && word === 'user cancelled agent execution.')) return;
    if (!inPrefs && !el.closest(surfaces) && !(attr && el.matches('input,textarea,[contenteditable=true]')) && !el.matches('[aria-label="Go Back"],[aria-label="Go Forward"],[data-agy-history]') &&
        !(word === 'user cancelled agent execution.' && el.matches('.text-secondary-foreground.px-2.py-1'))) return;
    if (word === 'new' && el.closest('[data-testid=customization-new-badge]')) return t('New');
    if (inPrefs && inSettings) return settings.get(word);
    return common.get(word);
  }

  function conversationCounts(text) {
    return text.replace(/(\d+) active conversations?/g, (_, count) => t('{count} active conversations', {count}))
      .replace(/(\d+) archived conversations?/g, (_, count) => t('{count} archived conversations', {count})).replace(' and ', t(' and '));
  }

  function projectDeletionRow(node, el) {
    if (!el.matches('span, strong, [data-testid=delete-project-button]')) return;
    const row = el.closest('.settings-modal-container .justify-between.gap-4');
    if (!row?.querySelector('[data-testid=delete-project-button]')) return;
    // The first strong contains the project or automation name, even when it looks like UI text.
    if (el.matches('strong')) return el.previousElementSibling ? conversationCounts(node.data) : node.data;
    switch (node.data) {
      case 'Delete project': return t('Delete project');
      case 'Delete workspace': return t('Delete workspace');
      case 'Delete ': return t('Delete ');
      case 'project': case 'Project': return t('project');
      case 'workspace': case 'Workspace': return t('workspace');
      case 'Permanently delete': return t('Permanently delete');
      case ' including ': return t(' including ');
      case 'This ': return t('This ');
      case ' is managed by the': return t(' is managed by the');
      case ' automation and can only be deleted by deleting that automation.': return t(' automation and can only be deleted by deleting that automation.');
      case ' ': return '';
      case '.': return '。';
    }
  }

  // The host renders the noun, name, count and punctuation as separate React nodes.
  // Translate the surrounding fragments verbatim so Chinese punctuation needs no spacer.
  function deleteDialogText(node, el) {
    if (!el.matches('h2,p,p > strong')) return;
    const dialog = el.closest('[data-modal-shell]');
    if (!dialog) return;
    const heading = dialog.querySelector('h2');
    const title = original.get(heading?.firstChild)?.get('')?.source ?? heading?.textContent;
    if (title !== 'Delete Project' && title !== 'Delete Workspace') return;
    if (el === heading) return title === 'Delete Project' ? menuWords.get('delete project') : t('Delete workspace');
    const question = dialog.querySelector('p');
    if (el === question) {
      if (node === el.firstChild) return t('Are you sure you want to delete');
      if (node.nextSibling?.nodeName === 'STRONG') return '“';
      if (node.previousSibling?.nodeName === 'STRONG') return t('”?');
      return common.get(normalize(node.data));
    }
    if (el.parentElement === question) return node.data;
    const warning = question?.nextElementSibling;
    if (warning?.tagName !== 'P') return;
    if (el === warning) {
      if (node === el.firstChild) return t('This will also permanently delete ');
      if (node.data === 'within it.') return '。';
      if (!node.data.trim()) return '';
    }
    if (el.parentElement === warning) {
      return conversationCounts(node.data);
    }
  }

  function field(node, attr = '', recheck = false) {
    const el = attr ? node : node.parentElement;
    if (!el) return;
    if (!attr && (el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
    let value = attr ? node.getAttribute(attr) : node.data;
    if (value == null) return;
    const entry = original.get(node)?.get(attr);
    if (entry && value === entry.translated) {
      if (entry.locale === current && !recheck) return;
      value = entry.source;
      if (attr) node.setAttribute(attr, value); else node.data = value;
    }
    if (entry) original.get(node).delete(attr);
    if (!current) return;
    let sidebarLabel;
    if (!attr && el.matches('[data-testid="sidebar-split"] [role=navigation] button') && !el.closest(dynamic)) {
      const source = value.trim();
      if (/^(?:See all \(\d+\)|Show \d+ More)$/.test(source)) sidebarLabel = localize(current, 'sidebar.showMore');
      if (source === 'See less' || source === 'Show Less') sidebarLabel = localize(current, 'sidebar.showLess');
    }
    if (current === 'en' && sidebarLabel === undefined) return;
    const fragment = sidebarLabel ?? (attr ? undefined : projectDeletionRow(node, el) ?? deleteDialogText(node, el));
    if (fragment === undefined && !value.trim()) return;
    const result = fragment ?? translation(el, value, attr, node);
    if (result === undefined) return;
    const translated = fragment !== undefined || el.closest('[data-testid=sidecar-list-empty]') ? result : value.replace(/\S(?:[\s\S]*\S)?/, () => result);
    if (translated === value) return;
    if (!original.has(node)) original.set(node, new Map());
    original.get(node).set(attr, {source:value, translated, locale:current});
    if (attr) node.setAttribute(attr, translated); else node.data = translated;
  }

  function pickerOption(el) {
    const row = el.closest('[role=option]');
    const key = row && Object.keys(row).find(k => k.startsWith('__reactFiber$'));
    if (!key) return;
    // The option object belongs to the child rendering the label, below the
    // listbox's option wrapper. Different sources can share a name and text.
    for (let fiber = el.parentElement?.[key]; fiber && fiber.stateNode !== row; fiber = fiber.return) {
      const option = fiber.memoizedProps?.item;
      if (option?.item?.scopeItem) return option;
    }
  }

  function systemCommandOption(el) {
    const option = pickerOption(el);
    const scope = option?.item.scopeItem;
    const info = scope?.value?.info;
    if (scope?.case === 'slashCommand' && info?.type === 1 && !info.plugin && !info.definitionPath)
      return {name:info.name, source:option.customDescription};
    // The host inserts /btw as a recipe with this literal ID.
    if (scope?.case === 'recipe' && scope.value.recipeId === 'btw' && scope.value.title === 'btw')
      return {name:'btw', source:scope.value.description};
  }

  function localizePickerDescription(el) {
    const command = current && current !== 'en' && systemCommandOption(el);
    const entry = command && dictionary.systemCommandDescriptions[command.name];
    if (entry && Object.hasOwn(entry, command.source)) el.dataset.agyCommandDescription = entry[command.source];
    else el.removeAttribute('data-agy-command-description');
  }

  function element(el) {
    if (el.matches(toolLabel)) queueLabel(el);
    if (el.matches(pickerDescription)) localizePickerDescription(el);
    const label = el.getAttribute('aria-label');
    if (el.title === 'Open side-by-side view' && el.closest('[data-testid=conversation-view]') && el.querySelector('button[title]'))
      el.setAttribute('data-agy-fork-source', '');
    if (!el.hasAttribute('data-agy-history') && el.tagName === 'BUTTON' && el.closest('.agy-inset-shell > .absolute.top-0.left-0')) {
      if (label === 'Go Back' || el.querySelector('svg path[d^="M294.92-450"]')) el.dataset.agyHistory = 'back';
      else if (label === 'Go Forward' || el.querySelector('svg path[d^="M665.08-450"]')) el.dataset.agyHistory = 'forward';
    }
    for (const attr of attributes) if (el.hasAttribute(attr)) field(el, attr);
  }

  function visit(root) {
    if (root.nodeType === Node.TEXT_NODE) { field(root); return; }
    if (root.nodeType !== Node.ELEMENT_NODE) return;
    // Fields on editable controls may have a placeholder; skip only their descendants.
    if (root.closest(excluded)) {
      if (root.matches(markdownControl)) element(root);
      else if (root.closest(markdownRoot)) root.querySelectorAll(markdownControl).forEach(element);
      return;
    }
    element(root);
    if (root.matches('textarea,[contenteditable=true]')) return;
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (node.nodeType === 1) {
          if (node.matches(excluded)) {
            if (node.matches(markdownRoot)) node.querySelectorAll(markdownControl).forEach(element);
            return NodeFilter.FILTER_REJECT;
          }
          if (node.matches('textarea,[contenteditable=true]')) {
            element(node);
            return NodeFilter.FILTER_REJECT;
          }
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    while (walk.nextNode()) {
      if (walk.currentNode.nodeType === 3) field(walk.currentNode);
      else element(walk.currentNode);
    }
  }

  const settingsUI = createSettings(pluginVersion, palettes, () => pref, change => {
    sync({...pref, ...change, time: Math.max(Date.now(), pref.time + 1)});
    window.__agyPureSaveLanguage?.(JSON.stringify(pref));
  }, localize);

  function sync(input) {
    const value = normalizePreference(input, palettes);
    if (!value || value.time < pref.time) return;
    pref = value;
    document.documentElement.dataset.agyPalette = value.palette;
    document.documentElement.dataset.agyFont = value.font;
    document.documentElement.dataset.agySidebarStyle = value.sidebarStyle;
    document.documentElement.dataset.agyFontSmoothing = value.smoothing ? 'on' : 'off';
    document.documentElement.toggleAttribute('data-agy-composer-glow', value.composerGlow);
    document.documentElement.toggleAttribute('data-agy-audio-visualizer', value.audioVisualizer);
    document.documentElement.dataset.agyContextUsage = value.showContextUsage ? 'on' : 'off';
    document.documentElement.dataset.agyGeminiQuota = value.showGeminiQuota ? 'on' : 'off';
    settingsUI.update();
    globalThis.__agyPureSidebar?.syncPinnedProjects?.();
    if (value.time) {
      try { const json = JSON.stringify(value); if (localStorage.getItem(key) !== json) localStorage.setItem(key,json); } catch {}
    }
    if (current === value.locale) return;
    current = value.locale;
    dictionary = catalogs[current].host;
    document.documentElement.lang = current;
    visit(document.body);
    settingsUI.mount();
  }
  const onStorage = event => {
    if (event.key === key && event.newValue) { try { sync(JSON.parse(event.newValue)); } catch {} }
  };
  sync(pref);
  refreshLabels(false);
  const observer = new MutationObserver(records => {
    const added = new Set();
    let checkSettings = false;
    for (const record of records) {
      if ((record.target.nodeType === 1 ? record.target : record.target.parentElement)?.closest('[data-agy-plugin-settings]')) continue;
      if (record.type === 'attributes') { element(record.target); continue; }
      const targetElement = record.target.nodeType === 1 ? record.target : record.target.parentElement;
      const label = targetElement?.closest(toolLabel);
      if (label) queueLabel(label);
      const optionDescription = targetElement?.closest(pickerDescription);
      if (optionDescription) { localizePickerDescription(optionDescription); continue; }
      if (record.type === 'characterData') { field(record.target); continue; }
      // React can reuse the label when a real project is also named "No Project".
      if (targetElement?.matches('[data-testid=project-selector-trigger]')) {
        field(targetElement, 'aria-label', true);
        const label = targetElement.querySelector(':scope > span.truncate')?.firstChild;
        if (label?.nodeType === Node.TEXT_NODE) field(label, '', true);
      }
      if (targetElement?.closest('[data-testid=settings-sidebar]') || settingsUI.detached()) checkSettings = true;
      for (const n of record.addedNodes) {
        if (!n.isConnected) continue;
        added.add(n);
        if (n.nodeType === 1 && (n.matches('.settings-modal-container,[data-testid=settings-sidebar],h2') ||
            n.querySelector('.settings-modal-container,[data-testid=settings-sidebar],#project4kMode,h2'))) checkSettings = true;
      }
    }
    for (const node of added) if (!added.has(node.parentNode)) visit(node);
    if (!labelFrame && [...toolRows.values()].some(state => !state.label.isConnected)) refreshLabels(false);
    if (checkSettings) settingsUI.mount();
  });
  observer.observe(document.body, {subtree:true, childList:true, characterData:true, attributes:true, attributeFilter:attributes});
  window.addEventListener('storage', onStorage);
  window.__agyPureLanguage = {
    openThemeSettings: settingsUI.open,
    togglePinnedProject(projectId) {
      if (typeof projectId !== 'string' || !projectId) return;
      const list = pref.pinnedProjects || [];
      const next = list.includes(projectId) ? list.filter(id => id !== projectId) : [projectId, ...list];
      sync({...pref, pinnedProjects: next, time: Math.max(Date.now(), pref.time + 1)});
      window.__agyPureSaveLanguage?.(JSON.stringify(pref));
    },
    setAudioStatus: settingsUI.setAudioStatus, setUpdateState: settingsUI.setUpdateState, get updateRevision() { return settingsUI.revision; },
    version, menuLabel, get preference() { return pref; }, sync,
    get paletteCanvas() { return palettes[pref.palette].canvas; },
    remove() {
      observer.disconnect();
      labelSizes.disconnect();
      window.removeEventListener('storage', onStorage);
      current = '';
      visit(document.body);
      cancelAnimationFrame(labelFrame);
      for (const state of toolRows.values()) state.stop?.();
      settingsUI.remove();
      document.documentElement.removeAttribute('data-agy-update-available');
      delete document.documentElement.dataset.agyPalette;
      delete document.documentElement.dataset.agyFont;
      delete document.documentElement.dataset.agySidebarStyle;
      delete document.documentElement.dataset.agyFontSmoothing;
      document.documentElement.removeAttribute('data-agy-composer-glow');
      document.documentElement.removeAttribute('data-agy-audio-visualizer');
      delete document.documentElement.dataset.agyContextUsage;
      delete document.documentElement.dataset.agyGeminiQuota;
      for (const el of document.querySelectorAll('[data-agy-history]')) el.removeAttribute('data-agy-history');
      for (const el of document.querySelectorAll('[data-agy-fork-source]')) el.removeAttribute('data-agy-fork-source');
      if (originalLang == null) document.documentElement.removeAttribute('lang'); else document.documentElement.lang = originalLang;
      delete window.__agyPureLanguage;
    }
  };
}
