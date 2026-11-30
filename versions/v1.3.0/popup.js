(function () {
  'use strict';

  const Shared = globalThis.LinkBlockerShared;
  if (!Shared) return;

  const {
    extractTargetUrl,
    matchBlockedRule,
    getState,
    addRule,
    importRules,
    removeRule,
    clearAllRules,
    updateSettings
  } = Shared;

  const els = {
    versionBadge: document.getElementById('versionBadge'),
    ruleCountBadge: document.getElementById('ruleCountBadge'),
    statusMessage: document.getElementById('statusMessage'),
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
    oneClickModeSelect: document.getElementById('oneClickModeSelect'),
    hideBlockedSearchResultsToggle: document.getElementById('hideBlockedSearchResultsToggle'),
    collapseSearchResultsToggle: document.getElementById('collapseSearchResultsToggle'),
    warnDirectNavigationToggle: document.getElementById('warnDirectNavigationToggle')
  };

  let currentState = { blockedRules: [], settings: {} };
  let activeTabTarget = null;
  let activeMatchedRule = null;
  let statusTimer = null;
  let clearConfirmArmed = false;
  let clearConfirmTimer = null;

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
      els.currentSiteDomain.textContent = 'このページは対象外です';
      els.currentSiteUrl.textContent = 'ブラウザ内部ページなどはブロック登録できません';
      els.currentBlockedBanner.hidden = true;
      els.blockCurrentDomainBtn.disabled = true;
      els.blockCurrentUrlBtn.disabled = true;
      activeMatchedRule = null;
      return;
    }

    els.currentSiteDomain.textContent =
      activeTabTarget.hostname || 'ローカルファイル / ホスト名なし';
    els.currentSiteUrl.textContent = activeTabTarget.href;
    els.currentSiteUrl.title = activeTabTarget.href;

    activeMatchedRule = matchBlockedRule(activeTabTarget, currentState.blockedRules);

    if (activeMatchedRule) {
      els.currentBlockedBanner.hidden = false;
      els.currentBlockedText.textContent = `🚫 ブロック中 (${activeMatchedRule.pattern})`;
    } else {
      els.currentBlockedBanner.hidden = true;
    }

    els.blockCurrentDomainBtn.disabled = !activeTabTarget.hostname;
    els.blockCurrentUrlBtn.disabled = false;
  }

  function renderRulesList() {
    const query = els.filterInput.value.trim().toLowerCase();
    const rules = currentState.blockedRules || [];
    els.ruleCountBadge.textContent = `${rules.length}件`;

    const filtered = query
      ? rules.filter((r) => r.pattern.toLowerCase().includes(query))
      : rules;

    els.rulesList.textContent = '';

    if (filtered.length === 0) {
      els.emptyRulesMessage.hidden = false;
      els.emptyRulesMessage.textContent =
        rules.length === 0
          ? '登録されているブロックルールはありません。'
          : '検索条件に一致するルールがありません。';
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
      typeBadge.textContent = rule.type === 'url' ? 'URL' : 'ドメイン';

      const patternSpan = document.createElement('span');
      patternSpan.className = 'rule-pattern';
      patternSpan.textContent = rule.pattern;
      patternSpan.title = rule.pattern;

      info.appendChild(typeBadge);
      info.appendChild(patternSpan);

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'rule-remove-btn';
      removeBtn.textContent = '解除';
      removeBtn.addEventListener('click', async () => {
        const res = await removeRule(rule.id);
        if (res.removed) {
          showStatus(`解除しました: ${rule.pattern}`, 'info');
          await refresh();
        }
      });

      li.appendChild(info);
      li.appendChild(removeBtn);
      fragment.appendChild(li);
    }

    els.rulesList.appendChild(fragment);
  }

  const HOVER_MODE_META = {
    off: {
      badge: 'OFF',
      toast: 'ホバー時のブロック表示を OFF にしました',
      prefix: '通常時は表示しません（ページ上で ',
      key: 'Alt + B',
      suffix: ' でも即切替）'
    },
    alt: {
      badge: 'Alt時のみ',
      toast: 'Altキーを押しながら合わせた時だけ表示します',
      prefix: '',
      key: 'Alt',
      suffix: ' キーを押しながらリンクに合わせると表示します'
    },
    always: {
      badge: '常時ON',
      toast: 'ホバー時のブロック表示を 常時ON にしました',
      prefix: 'リンクに合わせると常に表示します（ピルの ',
      key: '× OFF',
      suffix: ' で即消せます）'
    }
  };

  function resolveHoverMode(settings) {
    if (!settings || !settings.showHoverButton || settings.hoverTriggerMode === 'off') {
      return 'off';
    }
    return settings.hoverTriggerMode === 'alt' ? 'alt' : 'always';
  }

  function renderHoverHint(meta) {
    els.hoverModeHint.textContent = '';
    if (meta.prefix) {
      els.hoverModeHint.appendChild(document.createTextNode(meta.prefix));
    }
    const code = document.createElement('code');
    code.textContent = meta.key;
    els.hoverModeHint.appendChild(code);
    if (meta.suffix) {
      els.hoverModeHint.appendChild(document.createTextNode(meta.suffix));
    }
  }

  function renderSettings() {
    const s = currentState.settings || {};
    const hoverMode = resolveHoverMode(s);
    const meta = HOVER_MODE_META[hoverMode];

    els.hoverModeStatusBadge.dataset.mode = hoverMode;
    els.hoverModeStatusBadge.textContent = meta.badge;
    els.hoverModeOffBtn.setAttribute('aria-pressed', String(hoverMode === 'off'));
    els.hoverModeAltBtn.setAttribute('aria-pressed', String(hoverMode === 'alt'));
    els.hoverModeAlwaysBtn.setAttribute('aria-pressed', String(hoverMode === 'always'));
    renderHoverHint(meta);

    els.oneClickModeSelect.value = s.oneClickMode === 'url' ? 'url' : 'domain';
    els.hideBlockedSearchResultsToggle.checked = Boolean(s.hideBlockedSearchResults);
    els.collapseSearchResultsToggle.checked = Boolean(s.collapseSearchResults);
    els.warnDirectNavigationToggle.checked = Boolean(s.warnDirectNavigation);
  }

  async function refresh() {
    currentState = await getState();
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
      showStatus(`🚫 登録しました: ${result.rule.pattern}`, 'success');
      await refresh();
      return true;
    }
    if (result.reason === 'duplicate' && result.rule) {
      showStatus(`既に登録済みです: ${result.rule.pattern}`, 'info');
      return false;
    }
    showStatus('有効なドメインまたはURLを入力してください', 'error');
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
        showStatus(`ブロックを解除しました: ${pattern}`, 'info');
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
      showStatus('現在のブロックリストを表示しました', 'info');
    });

    els.copyBulkBtn.addEventListener('click', async () => {
      const content =
        els.bulkTextarea.value.trim() ||
        formatRulesForBulkExport(currentState.blockedRules);
      if (!content) {
        showStatus('コピーするルールがありません', 'info');
        return;
      }
      try {
        await navigator.clipboard.writeText(content);
        showStatus('クリップボードにコピーしました', 'success');
      } catch (_) {
        els.bulkTextarea.select();
        showStatus('テキストを選択しました（Ctrl+Cでコピーできます）', 'info');
      }
    });

    els.importBulkBtn.addEventListener('click', async () => {
      const entries = parseBulkText(els.bulkTextarea.value);
      if (entries.length === 0) {
        showStatus('インポートする行を入力してください', 'error');
        return;
      }
      const { addedCount, skippedCount } = await importRules(entries);
      showStatus(
        `インポート完了: ${addedCount}件追加（重複・無効 ${skippedCount}件スキップ）`,
        addedCount > 0 ? 'success' : 'info'
      );
      await refresh();
    });

    els.clearAllBtn.addEventListener('click', async () => {
      if (currentState.blockedRules.length === 0) {
        showStatus('削除するルールがありません', 'info');
        return;
      }
      if (!clearConfirmArmed) {
        clearConfirmArmed = true;
        els.clearAllBtn.textContent = '本当に全削除？';
        if (clearConfirmTimer) clearTimeout(clearConfirmTimer);
        clearConfirmTimer = setTimeout(() => {
          clearConfirmArmed = false;
          els.clearAllBtn.textContent = '全削除';
        }, 3000);
        return;
      }
      clearConfirmArmed = false;
      if (clearConfirmTimer) clearTimeout(clearConfirmTimer);
      els.clearAllBtn.textContent = '全削除';
      await clearAllRules();
      showStatus('すべてのブロックルールを削除しました', 'info');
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
        showStatus(HOVER_MODE_META[mode].toast, mode === 'off' ? 'info' : 'success');
        await refresh();
      });
    }

    els.oneClickModeSelect.addEventListener('change', async () => {
      await updateSettings({ oneClickMode: els.oneClickModeSelect.value });
      showStatus('設定を保存しました', 'success');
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

    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'local') return;
      if (changes.blockedRules || changes.settings) {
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
