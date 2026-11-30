(function () {
  'use strict';

  const Shared = globalThis.LinkBlockerShared;
  if (!Shared) return;

  const {
    UPDATE_CONFIG,
    resolveLanguage,
    t,
    extractTargetUrl,
    matchBlockedRule,
    getState,
    addRule,
    importRules,
    removeRule,
    clearAllRules,
    updateSettings,
    normalizeVersion,
    compareVersions,
    getUpdateInfo,
    dismissUpdateVersion
  } = Shared;

  const els = {
    versionBadge: document.getElementById('versionBadge'),
    ruleCountBadge: document.getElementById('ruleCountBadge'),
    statusMessage: document.getElementById('statusMessage'),
    updateBanner: document.getElementById('updateBanner'),
    updateBannerTitle: document.getElementById('updateBannerTitle'),
    updateBannerSub: document.getElementById('updateBannerSub'),
    openReleasePageBtn: document.getElementById('openReleasePageBtn'),
    dismissUpdateBtn: document.getElementById('dismissUpdateBtn'),
    hoverModeStatusBadge: document.getElementById('hoverModeStatusBadge'),
    hoverModeOffBtn: document.getElementById('hoverModeOffBtn'),
    hoverModeAltBtn: document.getElementById('hoverModeAltBtn'),
    hoverModeAlwaysBtn: document.getElementById('hoverModeAlwaysBtn'),
    hoverModeHint: document.getElementById('hoverModeHint'),
    currentSiteDomain: document.getElementById('currentSiteDomain'),
    currentSiteUrl: document.getElementById('currentSiteUrl'),
    currentBlockedBanner: document.getElementById('currentBlockedBanner'),
    currentBlockedText: document.getElementById('currentBlockedText'),
    unblockCurrentBtn: document.getElementById('unblockCurrentBtn'),
    blockCurrentDomainBtn: document.getElementById('blockCurrentDomainBtn'),
    blockCurrentUrlBtn: document.getElementById('blockCurrentUrlBtn'),
    manualAddForm: document.getElementById('manualAddForm'),
    manualInput: document.getElementById('manualInput'),
    manualModeSelect: document.getElementById('manualModeSelect'),
    toggleBulkBtn: document.getElementById('toggleBulkBtn'),
    clearAllBtn: document.getElementById('clearAllBtn'),
    bulkPanel: document.getElementById('bulkPanel'),
    bulkTextarea: document.getElementById('bulkTextarea'),
    exportBulkBtn: document.getElementById('exportBulkBtn'),
    copyBulkBtn: document.getElementById('copyBulkBtn'),
    importBulkBtn: document.getElementById('importBulkBtn'),
    filterInput: document.getElementById('filterInput'),
    rulesList: document.getElementById('rulesList'),
    emptyRulesMessage: document.getElementById('emptyRulesMessage'),
    languageSelect: document.getElementById('languageSelect'),
    oneClickModeSelect: document.getElementById('oneClickModeSelect'),
    hideBlockedSearchResultsToggle: document.getElementById('hideBlockedSearchResultsToggle'),
    collapseSearchResultsToggle: document.getElementById('collapseSearchResultsToggle'),
    warnDirectNavigationToggle: document.getElementById('warnDirectNavigationToggle'),
    checkUpdatesToggle: document.getElementById('checkUpdatesToggle'),
    checkUpdatesNowBtn: document.getElementById('checkUpdatesNowBtn'),
    updateCheckStatus: document.getElementById('updateCheckStatus')
  };

  let currentState = { blockedRules: [], settings: {} };
  let currentUpdateInfo = {};
  let activeTabTarget = null;
  let activeMatchedRule = null;
  let statusTimer = null;
  let clearConfirmArmed = false;
  let clearConfirmTimer = null;

  /**
   * 現在の言語設定に基づいて翻訳文字列を取得する。
   */
  function getLangSetting() {
    return (currentState.settings && currentState.settings.language) || 'auto';
  }

  function tr(key, params) {
    return t(getLangSetting(), key, params);
  }

  /**
   * HTML内の data-i18n 属性を持つ静的要素を現在の言語へ書き換える。
   */
  function applyStaticTranslations() {
    document.documentElement.lang = resolveLanguage(getLangSetting());

    for (const el of document.querySelectorAll('[data-i18n]')) {
      const key = el.getAttribute('data-i18n');
      if (key) {
        el.textContent = tr(key);
      }
    }
    for (const el of document.querySelectorAll('[data-i18n-placeholder]')) {
      const key = el.getAttribute('data-i18n-placeholder');
      if (key) {
        el.setAttribute('placeholder', tr(key));
      }
    }
    for (const el of document.querySelectorAll('[data-i18n-aria-label]')) {
      const key = el.getAttribute('data-i18n-aria-label');
      if (key) {
        el.setAttribute('aria-label', tr(key));
      }
    }
    if (clearConfirmArmed) {
      els.clearAllBtn.textContent = tr('btnClearAllConfirm');
    }
  }

  function showStatus(text, tone = 'info') {
    els.statusMessage.textContent = text;
    els.statusMessage.setAttribute('data-tone', tone);
    els.statusMessage.hidden = false;
    if (statusTimer) clearTimeout(statusTimer);
    statusTimer = setTimeout(() => {
      els.statusMessage.hidden = true;
    }, 3000);
  }

  async function loadActiveTabTarget() {
    try {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      const tab = tabs && tabs[0];
      if (!tab || !tab.url) {
        activeTabTarget = null;
        return;
      }
      activeTabTarget = extractTargetUrl(tab.url);
    } catch (_) {
      activeTabTarget = null;
    }
  }

  function renderCurrentPageSection() {
    if (!activeTabTarget) {
      els.currentSiteDomain.textContent = tr('currentUnsupportedDomain');
      els.currentSiteUrl.textContent = tr('currentUnsupportedUrl');
      els.currentBlockedBanner.hidden = true;
      els.blockCurrentDomainBtn.disabled = true;
      els.blockCurrentUrlBtn.disabled = true;
      activeMatchedRule = null;
      return;
    }

    els.currentSiteDomain.textContent =
      activeTabTarget.hostname || tr('currentLocalFile');
    els.currentSiteUrl.textContent = activeTabTarget.href;
    els.currentSiteUrl.title = activeTabTarget.href;

    activeMatchedRule = matchBlockedRule(activeTabTarget, currentState.blockedRules);

    if (activeMatchedRule) {
      els.currentBlockedBanner.hidden = false;
      els.currentBlockedText.textContent = tr('currentBlockedStatus', {
        pattern: activeMatchedRule.pattern
      });
    } else {
      els.currentBlockedBanner.hidden = true;
    }

    els.blockCurrentDomainBtn.disabled = !activeTabTarget.hostname;
    els.blockCurrentUrlBtn.disabled = false;
  }

  function renderRulesList() {
    const query = els.filterInput.value.trim().toLowerCase();
    const rules = currentState.blockedRules || [];
    els.ruleCountBadge.textContent = tr('ruleCount', { count: rules.length });

    const filtered = query
      ? rules.filter((r) => r.pattern.toLowerCase().includes(query))
      : rules;

    els.rulesList.textContent = '';

    if (filtered.length === 0) {
      els.emptyRulesMessage.hidden = false;
      els.emptyRulesMessage.textContent =
        rules.length === 0 ? tr('emptyRules') : tr('emptyFilteredRules');
      return;
    }

    els.emptyRulesMessage.hidden = true;

    const fragment = document.createDocumentFragment();
    for (const rule of filtered) {
      const li = document.createElement('li');
      li.className = 'rule-item';

      const info = document.createElement('div');
      info.className = 'rule-info';

      const typeBadge = document.createElement('span');
      typeBadge.className = 'rule-type-badge';
      typeBadge.setAttribute('data-type', rule.type);
      typeBadge.textContent =
        rule.type === 'url' ? tr('ruleBadgeUrl') : tr('ruleBadgeDomain');

      const patternSpan = document.createElement('span');
      patternSpan.className = 'rule-pattern';
      patternSpan.textContent = rule.pattern;
      patternSpan.title = rule.pattern;

      info.appendChild(typeBadge);
      info.appendChild(patternSpan);

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'rule-remove-btn';
      removeBtn.textContent = tr('btnUnblockShort');
      removeBtn.addEventListener('click', async () => {
        const res = await removeRule(rule.id);
        if (res.removed) {
          showStatus(tr('statusRemoved', { pattern: rule.pattern }), 'info');
          await refresh();
        }
      });

      li.appendChild(info);
      li.appendChild(removeBtn);
      fragment.appendChild(li);
    }

    els.rulesList.appendChild(fragment);
  }

  const HOVER_MODE_KEYS = {
    off: {
      badge: 'hoverBadgeOff',
      toast: 'hoverToastOff',
      prefix: 'hoverHintOffPrefix',
      key: 'hoverHintOffKey',
      suffix: 'hoverHintOffSuffix'
    },
    alt: {
      badge: 'hoverBadgeAlt',
      toast: 'hoverToastAlt',
      prefix: 'hoverHintAltPrefix',
      key: 'hoverHintAltKey',
      suffix: 'hoverHintAltSuffix'
    },
    always: {
      badge: 'hoverBadgeAlways',
      toast: 'hoverToastAlways',
      prefix: 'hoverHintAlwaysPrefix',
      key: 'hoverHintAlwaysKey',
      suffix: 'hoverHintAlwaysSuffix'
    }
  };

  function resolveHoverMode(settings) {
    if (!settings || !settings.showHoverButton || settings.hoverTriggerMode === 'off') {
      return 'off';
    }
    return settings.hoverTriggerMode === 'alt' ? 'alt' : 'always';
  }

  function renderHoverHint(keys) {
    els.hoverModeHint.textContent = '';
    const prefixText = tr(keys.prefix);
    const keyText = tr(keys.key);
    const suffixText = tr(keys.suffix);

    if (prefixText) {
      els.hoverModeHint.appendChild(document.createTextNode(prefixText));
    }
    const code = document.createElement('code');
    code.textContent = keyText;
    els.hoverModeHint.appendChild(code);
    if (suffixText) {
      els.hoverModeHint.appendChild(document.createTextNode(suffixText));
    }
  }

  function renderSettings() {
    const s = currentState.settings || {};
    const hoverMode = resolveHoverMode(s);
    const keys = HOVER_MODE_KEYS[hoverMode];

    els.hoverModeStatusBadge.dataset.mode = hoverMode;
    els.hoverModeStatusBadge.textContent = tr(keys.badge);
    els.hoverModeOffBtn.setAttribute('aria-pressed', String(hoverMode === 'off'));
    els.hoverModeAltBtn.setAttribute('aria-pressed', String(hoverMode === 'alt'));
    els.hoverModeAlwaysBtn.setAttribute('aria-pressed', String(hoverMode === 'always'));
    renderHoverHint(keys);

    els.languageSelect.value = s.language || 'auto';
    els.oneClickModeSelect.value = s.oneClickMode === 'url' ? 'url' : 'domain';
    els.hideBlockedSearchResultsToggle.checked = Boolean(s.hideBlockedSearchResults);
    els.collapseSearchResultsToggle.checked = Boolean(s.collapseSearchResults);
    els.warnDirectNavigationToggle.checked = Boolean(s.warnDirectNavigation);
    els.checkUpdatesToggle.checked = s.checkUpdates !== false;
  }

  function getCurrentExtensionVersion() {
    try {
      const manifest = chrome.runtime.getManifest();
      return normalizeVersion((manifest && manifest.version) || '') || '1.5.0';
    } catch (_) {
      return '1.5.0';
    }
  }

  function formatCheckedTime(timestamp) {
    if (!timestamp) return '';
    try {
      const d = new Date(timestamp);
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      return `${m}/${day} ${hh}:${mm}`;
    } catch (_) {
      return '';
    }
  }

  function renderUpdateBanner() {
    const currentVer = getCurrentExtensionVersion();
    const info = currentUpdateInfo || {};
    const latestVer = normalizeVersion(info.latestVersion || '');
    const hasUpdate = Boolean(latestVer) && compareVersions(latestVer, currentVer) > 0;
    const isDismissed = hasUpdate && info.dismissedVersion === latestVer;

    if (hasUpdate && !isDismissed) {
      els.updateBanner.hidden = false;
      els.updateBannerTitle.textContent = tr('updateBannerTitle', { version: latestVer });
      els.updateBannerSub.textContent = tr('updateBannerSub', { current: currentVer });
    } else {
      els.updateBanner.hidden = true;
    }

    const timeLabel = formatCheckedTime(info.checkedAt);
    const time = timeLabel ? ` (${timeLabel})` : '';
    if (hasUpdate) {
      els.updateCheckStatus.textContent = tr('updateStatusAvailable', {
        version: latestVer,
        time
      });
    } else if (info.lastStatus === 'up-to-date') {
      els.updateCheckStatus.textContent = tr('updateStatusUpToDate', {
        version: currentVer,
        time
      });
    } else if (info.lastStatus === 'unavailable') {
      els.updateCheckStatus.textContent = tr('updateStatusUnavailable', { time });
    } else if (info.lastStatus === 'error') {
      els.updateCheckStatus.textContent = tr('updateStatusError', { time });
    } else {
      els.updateCheckStatus.textContent = tr('updateStatusUnchecked');
    }
  }

  async function refresh() {
    const [state, updateInfo] = await Promise.all([getState(), getUpdateInfo()]);
    currentState = state;
    currentUpdateInfo = updateInfo;
    applyStaticTranslations();
    renderUpdateBanner();
    renderCurrentPageSection();
    renderRulesList();
    renderSettings();
  }

  function formatRulesForBulkExport(rules) {
    return rules
      .map((rule) => (rule.type === 'url' ? `url:${rule.pattern}` : rule.pattern))
      .join('\n');
  }

  function parseBulkText(text) {
    const lines = text.split(/\r?\n/);
    const entries = [];
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      if (line.toLowerCase().startsWith('url:')) {
        entries.push({ input: line.slice(4).trim(), mode: 'url' });
      } else if (line.toLowerCase().startsWith('domain:')) {
        entries.push({ input: line.slice(7).trim(), mode: 'domain' });
      } else {
        entries.push({ input: line, mode: 'domain' });
      }
    }
    return entries;
  }

  async function registerAndNotify(rawInput, mode) {
    const result = await addRule(rawInput, mode);
    if (result.added && result.rule) {
      showStatus(tr('statusAdded', { pattern: result.rule.pattern }), 'success');
      await refresh();
      return true;
    }
    if (result.reason === 'duplicate' && result.rule) {
      showStatus(tr('statusDuplicate', { pattern: result.rule.pattern }), 'info');
      return false;
    }
    showStatus(tr('statusInvalid'), 'error');
    return false;
  }

  function bindEvents() {
    els.blockCurrentDomainBtn.addEventListener('click', () => {
      if (!activeTabTarget) return;
      registerAndNotify(activeTabTarget.href, 'domain');
    });

    els.blockCurrentUrlBtn.addEventListener('click', () => {
      if (!activeTabTarget) return;
      registerAndNotify(activeTabTarget.href, 'url');
    });

    els.unblockCurrentBtn.addEventListener('click', async () => {
      if (!activeMatchedRule) return;
      const pattern = activeMatchedRule.pattern;
      const res = await removeRule(activeMatchedRule.id);
      if (res.removed) {
        showStatus(tr('statusUnblocked', { pattern }), 'info');
        await refresh();
      }
    });

    els.manualAddForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = els.manualInput.value;
      const mode = els.manualModeSelect.value;
      const added = await registerAndNotify(input, mode);
      if (added) {
        els.manualInput.value = '';
      }
    });

    els.filterInput.addEventListener('input', () => {
      renderRulesList();
    });

    els.toggleBulkBtn.addEventListener('click', () => {
      const opening = els.bulkPanel.hidden;
      els.bulkPanel.hidden = !opening;
      if (opening && !els.bulkTextarea.value.trim()) {
        els.bulkTextarea.value = formatRulesForBulkExport(currentState.blockedRules);
      }
    });

    els.exportBulkBtn.addEventListener('click', () => {
      els.bulkTextarea.value = formatRulesForBulkExport(currentState.blockedRules);
      showStatus(tr('statusBulkLoaded'), 'info');
    });

    els.copyBulkBtn.addEventListener('click', async () => {
      const content =
        els.bulkTextarea.value.trim() ||
        formatRulesForBulkExport(currentState.blockedRules);
      if (!content) {
        showStatus(tr('statusBulkEmpty'), 'info');
        return;
      }
      try {
        await navigator.clipboard.writeText(content);
        showStatus(tr('statusCopied'), 'success');
      } catch (_) {
        els.bulkTextarea.select();
        showStatus(tr('statusSelectToCopy'), 'info');
      }
    });

    els.importBulkBtn.addEventListener('click', async () => {
      const entries = parseBulkText(els.bulkTextarea.value);
      if (entries.length === 0) {
        showStatus(tr('statusImportEmpty'), 'error');
        return;
      }
      const { addedCount, skippedCount } = await importRules(entries);
      showStatus(
        tr('statusImported', { added: addedCount, skipped: skippedCount }),
        addedCount > 0 ? 'success' : 'info'
      );
      await refresh();
    });

    els.clearAllBtn.addEventListener('click', async () => {
      if (currentState.blockedRules.length === 0) {
        showStatus(tr('statusNoRulesToClear'), 'info');
        return;
      }
      if (!clearConfirmArmed) {
        clearConfirmArmed = true;
        els.clearAllBtn.textContent = tr('btnClearAllConfirm');
        if (clearConfirmTimer) clearTimeout(clearConfirmTimer);
        clearConfirmTimer = setTimeout(() => {
          clearConfirmArmed = false;
          els.clearAllBtn.textContent = tr('btnClearAll');
        }, 3000);
        return;
      }
      clearConfirmArmed = false;
      if (clearConfirmTimer) clearTimeout(clearConfirmTimer);
      els.clearAllBtn.textContent = tr('btnClearAll');
      await clearAllRules();
      showStatus(tr('statusClearedAll'), 'info');
      await refresh();
    });

    const hoverModeButtons = [
      els.hoverModeOffBtn,
      els.hoverModeAltBtn,
      els.hoverModeAlwaysBtn
    ];
    for (const btn of hoverModeButtons) {
      btn.addEventListener('click', async () => {
        const mode = btn.getAttribute('data-hover-mode') || 'off';
        await updateSettings({
          hoverTriggerMode: mode,
          showHoverButton: mode !== 'off'
        });
        showStatus(
          tr(HOVER_MODE_KEYS[mode].toast),
          mode === 'off' ? 'info' : 'success'
        );
        await refresh();
      });
    }

    els.languageSelect.addEventListener('change', async () => {
      await updateSettings({ language: els.languageSelect.value });
      await refresh();
      showStatus(tr('statusSettingsSaved'), 'success');
    });

    els.oneClickModeSelect.addEventListener('change', async () => {
      await updateSettings({ oneClickMode: els.oneClickModeSelect.value });
      showStatus(tr('statusSettingsSaved'), 'success');
    });

    els.hideBlockedSearchResultsToggle.addEventListener('change', async () => {
      await updateSettings({
        hideBlockedSearchResults: els.hideBlockedSearchResultsToggle.checked
      });
    });

    els.collapseSearchResultsToggle.addEventListener('change', async () => {
      await updateSettings({
        collapseSearchResults: els.collapseSearchResultsToggle.checked
      });
    });

    els.warnDirectNavigationToggle.addEventListener('change', async () => {
      await updateSettings({
        warnDirectNavigation: els.warnDirectNavigationToggle.checked
      });
    });

    els.openReleasePageBtn.addEventListener('click', () => {
      const targetUrl =
        (currentUpdateInfo && currentUpdateInfo.releaseUrl) || UPDATE_CONFIG.RELEASES_URL;
      chrome.tabs.create({ url: targetUrl }).catch(() => {});
    });

    els.dismissUpdateBtn.addEventListener('click', async () => {
      if (currentUpdateInfo && currentUpdateInfo.latestVersion) {
        await dismissUpdateVersion(currentUpdateInfo.latestVersion);
        await refresh();
      } else {
        els.updateBanner.hidden = true;
      }
    });

    els.checkUpdatesToggle.addEventListener('change', async () => {
      await updateSettings({ checkUpdates: els.checkUpdatesToggle.checked });
    });

    els.checkUpdatesNowBtn.addEventListener('click', async () => {
      els.checkUpdatesNowBtn.disabled = true;
      els.updateCheckStatus.textContent = tr('updateStatusChecking');
      try {
        const res = await chrome.runtime.sendMessage({ type: 'CHECK_FOR_UPDATES' });
        await refresh();
        if (res && res.hasUpdate && res.latestVersion) {
          showStatus(
            tr('statusUpdateFound', { version: res.latestVersion }),
            'info'
          );
        } else if (res && res.ok) {
          showStatus(
            tr('statusUpdateLatest', { version: res.currentVersion }),
            'success'
          );
        } else if (res && res.status === 'unavailable') {
          showStatus(tr('statusUpdateUnavailable'), 'info');
        } else {
          showStatus(tr('statusUpdateError'), 'error');
        }
      } catch (_) {
        showStatus(tr('statusUpdateError'), 'error');
      } finally {
        els.checkUpdatesNowBtn.disabled = false;
      }
    });

    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'local') return;
      if (changes.blockedRules || changes.settings || changes.updateInfo) {
        refresh();
      }
    });
  }

  function renderVersionBadge() {
    if (!els.versionBadge) return;
    try {
      const manifest = chrome.runtime.getManifest();
      if (manifest && manifest.version) {
        els.versionBadge.textContent = `v${manifest.version}`;
      }
    } catch (_) {
      // Keep fallback HTML text when runtime manifest is unavailable
    }
  }

  async function init() {
    renderVersionBadge();
    bindEvents();
    await loadActiveTabTarget();
    await refresh();
  }

  init();
})();
