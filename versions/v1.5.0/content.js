(function () {
  'use strict';

  const Shared = globalThis.LinkBlockerShared;
  if (!Shared) return;

  const {
    DEFAULT_SETTINGS,
    resolveLanguage,
    t,
    extractTargetUrl,
    matchBlockedRule,
    getState,
    addRule,
    removeRule,
    updateSettings
  } = Shared;

  let currentRules = [];
  let currentSettings = { ...DEFAULT_SETTINGS };

  /**
   * 現在の設定言語に基づいて翻訳文字列を取得する。
   */
  function getActiveLanguage() {
    return resolveLanguage(currentSettings.language);
  }

  function tr(key, params) {
    return t(currentSettings.language, key, params);
  }
  let isApplyingDomChanges = false;
  let scanScheduled = false;
  let scanTimer = null;
  let dismissedDirectWarning = false;
  let lastReportedBadgeCount = -1;
  // 検索画面のヘッダーボタンでブロック中サイトを一時表示しているかどうか
  let showBlockedSearchResultsInPage = false;

  // Hover pill state
  let hoverPillEl = null;
  let hoverPrimaryBtn = null;
  let hoverAltBtn = null;
  let hoverOffBtn = null;
  let activeHoverAnchor = null;
  let activeHoverTarget = null;
  let lastHoveredAnchor = null;
  let hoverHideTimer = null;

  // Toast state
  let toastEl = null;
  let toastTimer = null;

  const INVALID_BADGE_PARENTS = new Set(['TR', 'TBODY', 'THEAD', 'TFOOT', 'TABLE', 'UL', 'OL']);
  const anchorToBadge = new WeakMap();

  function safeExtensionCall(fn, fallback = undefined) {
    try {
      return fn();
    } catch (_) {
      return fallback;
    }
  }

  function showToast(message) {
    if (!document.documentElement) return;
    if (!toastEl || !toastEl.isConnected) {
      toastEl = document.createElement('div');
      toastEl.className = 'lb-toast';
      toastEl.setAttribute('data-lb-ui', 'true');
      (document.body || document.documentElement).appendChild(toastEl);
    }

    toastEl.textContent = message;
    toastEl.setAttribute('data-visible', 'true');

    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (toastEl) {
        toastEl.removeAttribute('data-visible');
      }
    }, 2600);
  }

  async function handleAddRule(rawUrl, mode) {
    const result = await safeExtensionCall(() => addRule(rawUrl, mode));
    if (!result) return;

    if (result.added && result.rule) {
      showToast(tr('toastRegistered', { pattern: result.rule.pattern }));
      await loadStateAndScan();
    } else if (result.reason === 'duplicate' && result.rule) {
      showToast(tr('toastDuplicate', { pattern: result.rule.pattern }));
      await loadStateAndScan();
    } else {
      showToast(tr('toastInvalidTarget'));
    }
  }

  async function handleRemoveRule(ruleId, label) {
    const result = await safeExtensionCall(() => removeRule(ruleId));
    if (result && result.removed) {
      showToast(
        label ? tr('toastUnblockedWithLabel', { label }) : tr('toastUnblocked')
      );
      await loadStateAndScan();
    }
  }

  function createBlockedBadge(rule, targetInfo) {
    const badge = document.createElement('span');
    badge.className = 'lb-blocked-badge';
    badge.setAttribute('data-lb-ui', 'true');
    badge.title = tr('badgeTooltip', { pattern: rule.pattern, href: targetInfo.href });

    const textSpan = document.createElement('span');
    textSpan.className = 'lb-blocked-badge-text';
    textSpan.setAttribute('data-lb-ui', 'true');
    textSpan.textContent = tr('badgeBlocked');

    const unblockBtn = document.createElement('button');
    unblockBtn.type = 'button';
    unblockBtn.className = 'lb-unblock-inline-btn';
    unblockBtn.setAttribute('data-lb-ui', 'true');
    unblockBtn.title = tr('btnUnblockTooltip', { pattern: rule.pattern });
    unblockBtn.textContent = tr('btnUnblockShort');
    unblockBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      handleRemoveRule(rule.id, rule.pattern);
    });

    badge.appendChild(textSpan);
    badge.appendChild(unblockBtn);
    return badge;
  }

  function removeBadgeForAnchor(anchor) {
    const existing = anchorToBadge.get(anchor);
    if (existing && existing.isConnected) {
      existing.remove();
    }
    anchorToBadge.delete(anchor);
  }

  function ensureBadgeForAnchor(anchor, rule, targetInfo) {
    const activeLang = getActiveLanguage();
    const existing = anchorToBadge.get(anchor);
    if (
      existing &&
      existing.isConnected &&
      existing.dataset.lbRuleId === rule.id &&
      existing.dataset.lbLang === activeLang
    ) {
      return;
    }

    removeBadgeForAnchor(anchor);

    const badge = createBlockedBadge(rule, targetInfo);
    badge.dataset.lbRuleId = rule.id;
    badge.dataset.lbLang = activeLang;

    const parentTag = anchor.parentElement ? anchor.parentElement.tagName : '';
    if (INVALID_BADGE_PARENTS.has(parentTag) || !anchor.parentNode) {
      anchor.appendChild(badge);
    } else {
      anchor.insertAdjacentElement('afterend', badge);
    }
    anchorToBadge.set(anchor, badge);
  }

  function applyBlockToAnchor(anchor, rule, targetInfo) {
    anchor.setAttribute('data-lb-blocked', 'true');
    anchor.setAttribute('data-lb-rule-id', rule.id);
    anchor.setAttribute('data-lb-target', rule.pattern);
    if (!anchor.getAttribute('data-lb-orig-title') && anchor.title) {
      anchor.setAttribute('data-lb-orig-title', anchor.title);
    }
    anchor.title = tr('badgeAnchorTitle', { pattern: rule.pattern });

    // 検索結果タイトル内のリンクなど、カード側バナーで十分な場合でもリンク自体はブロック表示を付与
    ensureBadgeForAnchor(anchor, rule, targetInfo);
  }

  function clearBlockFromAnchor(anchor) {
    if (anchor.hasAttribute('data-lb-blocked')) {
      anchor.removeAttribute('data-lb-blocked');
      anchor.removeAttribute('data-lb-rule-id');
      anchor.removeAttribute('data-lb-target');
      const origTitle = anchor.getAttribute('data-lb-orig-title');
      if (origTitle !== null) {
        anchor.title = origTitle;
        anchor.removeAttribute('data-lb-orig-title');
      } else if (anchor.title.startsWith('🚫 ')) {
        anchor.removeAttribute('title');
      }
    }
    removeBadgeForAnchor(anchor);
  }

  function scanLinks() {
    const anchors = document.querySelectorAll('a[href]');
    let blockedCount = 0;

    for (const anchor of anchors) {
      if (!(anchor instanceof HTMLAnchorElement)) continue;
      if (anchor.closest('[data-lb-ui="true"]')) continue;

      const rawHref = anchor.getAttribute('href');
      const targetInfo = extractTargetUrl(rawHref, location.href);
      const rule = targetInfo ? matchBlockedRule(targetInfo, currentRules) : null;

      if (rule) {
        applyBlockToAnchor(anchor, rule, targetInfo);
        blockedCount++;
      } else {
        clearBlockFromAnchor(anchor);
      }
    }

    return blockedCount;
  }

  function isGoogleSearchPage() {
    const host = location.hostname.toLowerCase();
    return /(^|\.)google\.[a-z.]+$/.test(host) && location.pathname.startsWith('/search');
  }

  function hasMockSearchContainer() {
    return Boolean(document.querySelector('[data-lb-mock-search="true"]'));
  }

  function findSearchResultCard(mainLink) {
    const mockItem = mainLink.closest('[data-lb-search-item]');
    if (mockItem) return mockItem;

    // 単一検索結果のラッパー (div.MjjYud) を優先し、非表示時の余白残りを防ぐ
    const outerMjj = mainLink.closest('div.MjjYud');
    if (outerMjj && outerMjj.querySelectorAll('a[href] h3').length <= 1) {
      return outerMjj;
    }

    return mainLink.closest('div.g, div.tF2Cxc') || outerMjj || null;
  }

  function isInternalGoogleSearchLink(targetInfo) {
    if (!targetInfo || !targetInfo.hostname) return false;
    const isGoogle = /(^|\.)google\.[a-z.]+$/.test(targetInfo.hostname);
    if (!isGoogle) return false;
    try {
      const u = new URL(targetInfo.href);
      return u.pathname.startsWith('/search') || u.pathname.startsWith('/preferences');
    } catch (_) {
      return false;
    }
  }

  function clearSearchBannerAndState(card) {
    card.classList.remove('lb-search-result-blocked', 'lb-search-collapsed', 'lb-search-hidden');
    delete card.dataset.lbExpanded;
    const banner = card.querySelector(':scope > .lb-search-blocked-banner');
    if (banner) banner.remove();
  }

  function ensureSearchBlockButton(card, mainLink, targetInfo) {
    let btn = card.querySelector('.lb-search-block-btn');
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'lb-search-block-btn';
      btn.setAttribute('data-lb-ui', 'true');
      if (mainLink.parentNode) {
        mainLink.insertAdjacentElement('afterend', btn);
      } else {
        card.appendChild(btn);
      }
    }

    btn.textContent = tr('searchBlockBtn');
    const mode = currentSettings.oneClickMode === 'url' ? 'url' : 'domain';
    btn.title =
      mode === 'url'
        ? tr('searchBlockUrlTooltip', { target: targetInfo.normalizedUrl })
        : tr('searchBlockDomainTooltip', { target: targetInfo.displayTarget });

    btn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      handleAddRule(targetInfo.href, currentSettings.oneClickMode);
    };
  }

  function ensureSearchBlockedBanner(card, rule, targetInfo) {
    const existingBtn = card.querySelector('.lb-search-block-btn');
    if (existingBtn) existingBtn.remove();

    card.classList.add('lb-search-result-blocked');

    let banner = card.querySelector(':scope > .lb-search-blocked-banner');
    if (!banner) {
      banner = document.createElement('div');
      banner.className = 'lb-search-blocked-banner';
      banner.setAttribute('data-lb-ui', 'true');

      const label = document.createElement('span');
      label.className = 'lb-search-banner-label';
      label.setAttribute('data-lb-ui', 'true');

      const prefix = document.createTextNode('🚫 ');
      const strong = document.createElement('strong');
      const openParen = document.createTextNode(' (');
      const targetSpan = document.createElement('span');
      targetSpan.className = 'lb-banner-target';
      const closeParen = document.createTextNode(')');

      label.appendChild(prefix);
      label.appendChild(strong);
      label.appendChild(openParen);
      label.appendChild(targetSpan);
      label.appendChild(closeParen);

      const actions = document.createElement('div');
      actions.className = 'lb-search-banner-actions';
      actions.setAttribute('data-lb-ui', 'true');

      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'lb-toggle-preview-btn';
      toggleBtn.setAttribute('data-lb-ui', 'true');

      const unblockBtn = document.createElement('button');
      unblockBtn.type = 'button';
      unblockBtn.className = 'lb-unblock-btn';
      unblockBtn.setAttribute('data-lb-ui', 'true');

      actions.appendChild(toggleBtn);
      actions.appendChild(unblockBtn);

      banner.appendChild(label);
      banner.appendChild(actions);
      card.insertBefore(banner, card.firstChild);
    }

    const strongLabel = banner.querySelector('.lb-search-banner-label strong');
    if (strongLabel) {
      strongLabel.textContent = tr('searchBannerBlocked');
    }

    const targetSpan = banner.querySelector('.lb-banner-target');
    if (targetSpan) {
      targetSpan.textContent = rule.pattern;
      targetSpan.title = targetInfo.href;
    }

    const shouldHideCard =
      Boolean(currentSettings.hideBlockedSearchResults) && !showBlockedSearchResultsInPage;
    card.classList.toggle('lb-search-hidden', shouldHideCard);

    const shouldCollapse =
      Boolean(currentSettings.collapseSearchResults) && card.dataset.lbExpanded !== 'true';
    card.classList.toggle('lb-search-collapsed', shouldCollapse);

    const toggleBtn = banner.querySelector('.lb-toggle-preview-btn');
    if (toggleBtn) {
      if (currentSettings.collapseSearchResults) {
        toggleBtn.style.removeProperty('display');
        toggleBtn.textContent = shouldCollapse
          ? tr('searchBtnShow')
          : tr('searchBtnCollapse');
        toggleBtn.onclick = (e) => {
          e.preventDefault();
          e.stopPropagation();
          const currentlyCollapsed = card.classList.contains('lb-search-collapsed');
          card.dataset.lbExpanded = currentlyCollapsed ? 'true' : 'false';
          card.classList.toggle('lb-search-collapsed', !currentlyCollapsed);
          toggleBtn.textContent = currentlyCollapsed
            ? tr('searchBtnCollapse')
            : tr('searchBtnShow');
        };
      } else {
        toggleBtn.style.setProperty('display', 'none', 'important');
      }
    }

    const unblockBtn = banner.querySelector('.lb-unblock-btn');
    if (unblockBtn) {
      unblockBtn.textContent = tr('searchBtnUnblock');
      unblockBtn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        handleRemoveRule(rule.id, rule.pattern);
      };
    }
  }

  function removeSearchHeaderSummary() {
    const existing = document.querySelector('.lb-search-header-bar');
    if (existing) existing.remove();
  }

  function isElementVisible(el) {
    if (!(el instanceof Element)) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function mountSearchHeaderBar(bar) {
    // テストページ内の疑似検索レイアウト用配置
    if (hasMockSearchContainer() && !isGoogleSearchPage()) {
      const mockContainer = document.querySelector('[data-lb-mock-search="true"]');
      if (!mockContainer) return false;
      const heading = mockContainer.querySelector(':scope > h2');
      if (heading) {
        if (bar.parentElement !== mockContainer || bar.previousElementSibling !== heading) {
          heading.insertAdjacentElement('afterend', bar);
        }
      } else if (bar.parentElement !== mockContainer || mockContainer.firstElementChild !== bar) {
        mockContainer.insertAdjacentElement('afterbegin', bar);
      }
      return true;
    }

    // Google検索画面のヘッダー／結果一覧上部への配置
    const resultStats = document.getElementById('result-stats');
    if (resultStats && resultStats.parentElement && isElementVisible(resultStats.parentElement)) {
      if (bar.parentElement !== resultStats.parentElement) {
        resultStats.parentElement.appendChild(bar);
      }
      return true;
    }

    const appbar = document.getElementById('appbar');
    if (appbar && isElementVisible(appbar)) {
      if (bar.parentElement !== appbar) {
        appbar.appendChild(bar);
      }
      return true;
    }

    const beforeAppbar = document.getElementById('before-appbar');
    if (beforeAppbar && beforeAppbar.parentElement) {
      if (bar.previousElementSibling !== beforeAppbar) {
        beforeAppbar.insertAdjacentElement('afterend', bar);
      }
      return true;
    }

    const centerCol = document.getElementById('center_col');
    if (centerCol) {
      if (bar.parentElement !== centerCol || centerCol.firstElementChild !== bar) {
        centerCol.insertAdjacentElement('afterbegin', bar);
      }
      return true;
    }

    const searchAnchor = document.getElementById('search') || document.getElementById('rso');
    if (searchAnchor && searchAnchor.parentElement) {
      if (bar.nextElementSibling !== searchAnchor) {
        searchAnchor.insertAdjacentElement('beforebegin', bar);
      }
      return true;
    }

    return false;
  }

  function updateSearchHeaderSummary(blockedCount) {
    if (blockedCount <= 0) {
      showBlockedSearchResultsInPage = false;
      removeSearchHeaderSummary();
      return;
    }

    if (!currentSettings.hideBlockedSearchResults) {
      removeSearchHeaderSummary();
      return;
    }

    let bar = document.querySelector('.lb-search-header-bar');
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'lb-search-header-bar';
      bar.setAttribute('data-lb-ui', 'true');

      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'lb-search-header-toggle';
      toggleBtn.setAttribute('data-lb-ui', 'true');

      const textSpan = document.createElement('span');
      textSpan.className = 'lb-search-header-text';
      textSpan.setAttribute('data-lb-ui', 'true');

      const actionSpan = document.createElement('span');
      actionSpan.className = 'lb-search-header-action';
      actionSpan.setAttribute('data-lb-ui', 'true');

      toggleBtn.appendChild(textSpan);
      toggleBtn.appendChild(actionSpan);
      toggleBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        showBlockedSearchResultsInPage = !showBlockedSearchResultsInPage;
        scanAndProcessPage();
      });

      bar.appendChild(toggleBtn);
    }

    if (!mountSearchHeaderBar(bar)) {
      return;
    }

    const toggleBtn = bar.querySelector('.lb-search-header-toggle');
    const textSpan = bar.querySelector('.lb-search-header-text');
    const actionSpan = bar.querySelector('.lb-search-header-action');
    const showing = Boolean(showBlockedSearchResultsInPage);

    if (toggleBtn) {
      toggleBtn.setAttribute('aria-pressed', String(showing));
      toggleBtn.setAttribute('data-showing', String(showing));
      toggleBtn.title = showing
        ? tr('searchHeaderTitleHide')
        : tr('searchHeaderTitleShow');
    }
    if (textSpan) {
      textSpan.textContent = showing
        ? tr('searchHeaderShowingText', { count: blockedCount })
        : tr('searchHeaderHidingText', { count: blockedCount });
    }
    if (actionSpan) {
      actionSpan.textContent = showing
        ? tr('searchHeaderActionHide')
        : tr('searchHeaderActionShow');
    }
  }

  function processGoogleSearchResults() {
    if (!isGoogleSearchPage() && !hasMockSearchContainer()) {
      removeSearchHeaderSummary();
      return;
    }

    const headings = document.querySelectorAll(
      '#rso a[href] h3, #search a[href] h3, #center_col a[href] h3, [data-lb-mock-search="true"] a[href] h3'
    );
    const processedCards = new Set();
    let blockedCardCount = 0;

    for (const heading of headings) {
      const mainLink = heading.closest('a[href]');
      if (!mainLink || mainLink.closest('[data-lb-ui="true"]')) continue;

      const card = findSearchResultCard(mainLink);
      if (!card || processedCards.has(card)) continue;
      processedCards.add(card);

      const targetInfo = extractTargetUrl(mainLink.getAttribute('href'), location.href);
      if (!targetInfo || isInternalGoogleSearchLink(targetInfo)) continue;

      const rule = matchBlockedRule(targetInfo, currentRules);
      if (rule) {
        blockedCardCount++;
        ensureSearchBlockedBanner(card, rule, targetInfo);
      } else {
        clearSearchBannerAndState(card);
        ensureSearchBlockButton(card, mainLink, targetInfo);
      }
    }

    updateSearchHeaderSummary(blockedCardCount);
  }

  function checkCurrentPageBlocked() {
    if (window !== window.top) return;

    const existingBar = document.querySelector('.lb-direct-warning-bar');
    const pageTarget = extractTargetUrl(location.href);
    const rule = pageTarget ? matchBlockedRule(pageTarget, currentRules) : null;
    const activeLang = getActiveLanguage();

    if (!rule || !currentSettings.warnDirectNavigation || dismissedDirectWarning) {
      if (existingBar) existingBar.remove();
      return;
    }

    if (
      existingBar &&
      existingBar.dataset.lbRuleId === rule.id &&
      existingBar.dataset.lbLang === activeLang
    ) {
      return;
    }
    if (existingBar) existingBar.remove();

    const bar = document.createElement('div');
    bar.className = 'lb-direct-warning-bar';
    bar.setAttribute('data-lb-ui', 'true');
    bar.dataset.lbRuleId = rule.id;
    bar.dataset.lbLang = activeLang;

    const text = document.createElement('span');
    text.className = 'lb-direct-warning-text';
    text.textContent = tr('directWarningText', { pattern: rule.pattern });

    const actions = document.createElement('div');
    actions.className = 'lb-direct-warning-actions';

    if (history.length > 1) {
      const backBtn = document.createElement('button');
      backBtn.type = 'button';
      backBtn.className = 'lb-direct-btn';
      backBtn.textContent = tr('directWarningBack');
      backBtn.onclick = () => history.back();
      actions.appendChild(backBtn);
    }

    const unblockBtn = document.createElement('button');
    unblockBtn.type = 'button';
    unblockBtn.className = 'lb-direct-btn lb-direct-btn-unblock';
    unblockBtn.textContent = tr('searchBtnUnblock');
    unblockBtn.onclick = () => handleRemoveRule(rule.id, rule.pattern);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'lb-direct-btn';
    closeBtn.textContent = tr('directWarningClose');
    closeBtn.onclick = () => {
      dismissedDirectWarning = true;
      bar.remove();
    };

    actions.appendChild(unblockBtn);
    actions.appendChild(closeBtn);
    bar.appendChild(text);
    bar.appendChild(actions);

    (document.body || document.documentElement).appendChild(bar);
  }

  function reportBadgeCount(count) {
    if (window !== window.top) return;
    if (count === lastReportedBadgeCount) return;
    lastReportedBadgeCount = count;
    safeExtensionCall(() => {
      const maybePromise = chrome.runtime.sendMessage({ type: 'UPDATE_BADGE', count });
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {});
      }
    });
  }

  function getHoverTriggerMode() {
    if (!currentSettings.showHoverButton || currentSettings.hoverTriggerMode === 'off') {
      return 'off';
    }
    return currentSettings.hoverTriggerMode === 'alt' ? 'alt' : 'always';
  }

  function isEditableElement(el) {
    if (!(el instanceof Element)) return false;
    if (el.matches('input, textarea, select')) return true;
    return Boolean(el.isContentEditable || el.closest('[contenteditable="true"]'));
  }

  function getEligibleHoverInfo(anchor) {
    if (!(anchor instanceof HTMLAnchorElement)) return null;
    if (anchor.closest('[data-lb-ui="true"]')) return null;
    if (anchor.getAttribute('data-lb-blocked') === 'true') return null;

    // 検索結果のメイン見出しには常設ボタンがあるため重複表示しない
    if (
      (isGoogleSearchPage() || hasMockSearchContainer()) &&
      anchor.querySelector('h3')
    ) {
      return null;
    }

    return extractTargetUrl(anchor.getAttribute('href'), location.href);
  }

  function scanAndProcessPage() {
    if (isApplyingDomChanges) return;
    isApplyingDomChanges = true;
    try {
      const blockedCount = scanLinks();
      processGoogleSearchResults();
      checkCurrentPageBlocked();
      reportBadgeCount(blockedCount);
      if (
        getHoverTriggerMode() === 'off' ||
        (activeHoverAnchor &&
          (!activeHoverAnchor.isConnected ||
            activeHoverAnchor.getAttribute('data-lb-blocked') === 'true'))
      ) {
        hideHoverPill();
      }
    } finally {
      isApplyingDomChanges = false;
    }
  }

  function scheduleScan() {
    if (scanScheduled) return;
    scanScheduled = true;
    if (scanTimer) clearTimeout(scanTimer);
    scanTimer = setTimeout(() => {
      scanScheduled = false;
      scanAndProcessPage();
    }, 80);
  }

  async function loadStateAndScan() {
    const state = await safeExtensionCall(() => getState());
    if (!state) return;
    currentRules = state.blockedRules;
    currentSettings = state.settings;
    scanAndProcessPage();
  }

  // --- Hover one-click block pill ---
  function ensureHoverPill() {
    if (hoverPillEl && hoverPillEl.isConnected) return hoverPillEl;

    hoverPillEl = document.createElement('div');
    hoverPillEl.className = 'lb-hover-pill';
    hoverPillEl.setAttribute('data-lb-ui', 'true');

    hoverPrimaryBtn = document.createElement('button');
    hoverPrimaryBtn.type = 'button';
    hoverPrimaryBtn.className = 'lb-hover-btn-primary';
    hoverPrimaryBtn.setAttribute('data-lb-ui', 'true');
    hoverPrimaryBtn.textContent = tr('hoverPrimaryBtn');

    hoverAltBtn = document.createElement('button');
    hoverAltBtn.type = 'button';
    hoverAltBtn.className = 'lb-hover-btn-alt';
    hoverAltBtn.setAttribute('data-lb-ui', 'true');

    hoverOffBtn = document.createElement('button');
    hoverOffBtn.type = 'button';
    hoverOffBtn.className = 'lb-hover-btn-off';
    hoverOffBtn.setAttribute('data-lb-ui', 'true');
    hoverOffBtn.textContent = '× OFF';
    hoverOffBtn.title = tr('hoverOffTitle');

    hoverPrimaryBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      if (!activeHoverTarget) return;
      const mode = currentSettings.oneClickMode === 'url' ? 'url' : 'domain';
      const targetHref = activeHoverTarget.href;
      hideHoverPill();
      handleAddRule(targetHref, mode);
    });

    hoverAltBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      if (!activeHoverTarget) return;
      const altMode = currentSettings.oneClickMode === 'url' ? 'domain' : 'url';
      const targetHref = activeHoverTarget.href;
      hideHoverPill();
      handleAddRule(targetHref, altMode);
    });

    hoverOffBtn.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      hideHoverPill();
      const updated = await safeExtensionCall(() =>
        updateSettings({ showHoverButton: false, hoverTriggerMode: 'off' })
      );
      if (updated) {
        currentSettings = updated;
      }
      showToast(tr('toastHoverOff'));
    });

    hoverPillEl.addEventListener('mouseenter', () => {
      if (hoverHideTimer) {
        clearTimeout(hoverHideTimer);
        hoverHideTimer = null;
      }
    });

    hoverPillEl.addEventListener('mouseleave', (e) => {
      const to = e.relatedTarget;
      if (activeHoverAnchor && to instanceof Node && activeHoverAnchor.contains(to)) {
        return;
      }
      scheduleHideHoverPill();
    });

    hoverPillEl.appendChild(hoverPrimaryBtn);
    hoverPillEl.appendChild(hoverAltBtn);
    hoverPillEl.appendChild(hoverOffBtn);
    (document.body || document.documentElement).appendChild(hoverPillEl);
    return hoverPillEl;
  }

  function hideHoverPill() {
    if (hoverHideTimer) {
      clearTimeout(hoverHideTimer);
      hoverHideTimer = null;
    }
    activeHoverAnchor = null;
    activeHoverTarget = null;
    if (hoverPillEl) {
      hoverPillEl.removeAttribute('data-visible');
    }
  }

  function scheduleHideHoverPill() {
    if (hoverHideTimer) clearTimeout(hoverHideTimer);
    hoverHideTimer = setTimeout(() => {
      hideHoverPill();
    }, 220);
  }

  function showHoverPillForAnchor(anchor, targetInfo) {
    const rect = anchor.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const pill = ensureHoverPill();
    activeHoverAnchor = anchor;
    activeHoverTarget = targetInfo;

    const isUrlDefault = currentSettings.oneClickMode === 'url';
    hoverPrimaryBtn.textContent = tr('hoverPrimaryBtn');
    hoverPrimaryBtn.title = isUrlDefault
      ? tr('searchBlockUrlTooltip', { target: targetInfo.normalizedUrl })
      : tr('searchBlockDomainTooltip', { target: targetInfo.displayTarget });

    hoverAltBtn.textContent = isUrlDefault ? tr('hoverAltDomain') : tr('hoverAltUrl');
    hoverAltBtn.title = isUrlDefault
      ? tr('hoverAltDomainTooltip', { target: targetInfo.displayTarget })
      : tr('hoverAltUrlTooltip', { target: targetInfo.normalizedUrl });

    if (hoverOffBtn) {
      hoverOffBtn.title = tr('hoverOffTitle');
    }

    pill.setAttribute('data-visible', 'true');

    const pillRect = pill.getBoundingClientRect();
    const margin = 6;
    let top = rect.top - pillRect.height - margin;
    if (top < 6) {
      top = Math.min(window.innerHeight - pillRect.height - 6, rect.bottom + margin);
    }
    let left = Math.min(
      window.innerWidth - pillRect.width - 8,
      Math.max(8, rect.right - pillRect.width)
    );
    if (rect.width < 120) {
      left = Math.min(window.innerWidth - pillRect.width - 8, Math.max(8, rect.left));
    }

    pill.style.setProperty('top', `${Math.round(top)}px`, 'important');
    pill.style.setProperty('left', `${Math.round(left)}px`, 'important');
  }

  function tryShowHoverPill(anchor) {
    const targetInfo = getEligibleHoverInfo(anchor);
    if (!targetInfo) return;
    if (hoverHideTimer) {
      clearTimeout(hoverHideTimer);
      hoverHideTimer = null;
    }
    showHoverPillForAnchor(anchor, targetInfo);
  }

  function initHoverListeners() {
    document.addEventListener(
      'mouseover',
      (e) => {
        if (!(e.target instanceof Element)) return;
        if (e.target.closest('[data-lb-ui="true"]')) return;

        const anchor = e.target.closest('a[href]');
        if (!(anchor instanceof HTMLAnchorElement)) return;
        lastHoveredAnchor = anchor;

        const mode = getHoverTriggerMode();
        if (mode === 'off') return;
        if (mode === 'alt' && !e.altKey) return;

        tryShowHoverPill(anchor);
      },
      true
    );

    document.addEventListener(
      'mouseout',
      (e) => {
        if (!(e.target instanceof Element)) return;
        const fromAnchor = e.target.closest('a[href]');
        if (!fromAnchor) return;

        const to = e.relatedTarget;
        const movingInsideSameAnchor = to instanceof Node && fromAnchor.contains(to);
        const movingIntoPill = Boolean(hoverPillEl && to instanceof Node && hoverPillEl.contains(to));

        if (fromAnchor === lastHoveredAnchor && !movingInsideSameAnchor && !movingIntoPill) {
          lastHoveredAnchor = null;
        }

        if (activeHoverAnchor && fromAnchor === activeHoverAnchor) {
          if (movingInsideSameAnchor || movingIntoPill) return;
          scheduleHideHoverPill();
        }
      },
      true
    );

    window.addEventListener(
      'keydown',
      async (e) => {
        if (
          e.altKey &&
          !e.ctrlKey &&
          !e.metaKey &&
          e.code === 'KeyB' &&
          !isEditableElement(e.target)
        ) {
          e.preventDefault();
          e.stopPropagation();
          const nextMode = getHoverTriggerMode() === 'off' ? 'always' : 'off';
          const updated = await safeExtensionCall(() =>
            updateSettings({
              hoverTriggerMode: nextMode,
              showHoverButton: nextMode !== 'off'
            })
          );
          if (updated) {
            currentSettings = updated;
          }
          if (nextMode === 'always') {
            showToast(tr('toastShortcutOn'));
            if (lastHoveredAnchor && lastHoveredAnchor.isConnected) {
              tryShowHoverPill(lastHoveredAnchor);
            }
          } else {
            hideHoverPill();
            showToast(tr('toastShortcutOff'));
          }
          return;
        }

        if (
          getHoverTriggerMode() === 'alt' &&
          (e.key === 'Alt' || e.altKey) &&
          lastHoveredAnchor &&
          lastHoveredAnchor.isConnected &&
          !activeHoverAnchor
        ) {
          tryShowHoverPill(lastHoveredAnchor);
        }
      },
      true
    );

    window.addEventListener(
      'keyup',
      (e) => {
        if (
          getHoverTriggerMode() === 'alt' &&
          (e.key === 'Alt' || !e.altKey) &&
          activeHoverAnchor
        ) {
          hideHoverPill();
        }
      },
      true
    );

    window.addEventListener('blur', () => {
      lastHoveredAnchor = null;
      hideHoverPill();
    });

    window.addEventListener('scroll', hideHoverPill, { passive: true, capture: true });
  }

  // --- Capture-phase click/navigation blocker ---
  function handlePotentialBlockedNavigation(e) {
    if (!(e.target instanceof Element)) return;
    if (e.target.closest('[data-lb-ui="true"]')) return;

    const anchor = e.target.closest('a[href]');
    if (!(anchor instanceof HTMLAnchorElement)) return;

    let blockedTarget = anchor.getAttribute('data-lb-target');
    const isMarkedBlocked = anchor.getAttribute('data-lb-blocked') === 'true';

    if (!isMarkedBlocked && currentRules.length > 0) {
      const targetInfo = extractTargetUrl(anchor.getAttribute('href'), location.href);
      const liveRule = targetInfo ? matchBlockedRule(targetInfo, currentRules) : null;
      if (!liveRule) return;
      blockedTarget = liveRule.pattern;
      applyBlockToAnchor(anchor, liveRule, targetInfo);
    } else if (!isMarkedBlocked) {
      return;
    }

    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    showToast(
      tr('toastNavigationBlocked', {
        target: blockedTarget || 'URL'
      })
    );
  }

  function initNavigationBlocker() {
    window.addEventListener('click', handlePotentialBlockedNavigation, true);
    window.addEventListener(
      'auxclick',
      (e) => {
        if (e.button === 2) return; // 右クリックメニューは妨げない
        handlePotentialBlockedNavigation(e);
      },
      true
    );
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.key !== 'Enter') return;
        handlePotentialBlockedNavigation(e);
      },
      true
    );
  }

  // --- MutationObserver for dynamic content / SPAs ---
  function isExtensionOnlyMutation(mutation) {
    const targetEl = mutation.target instanceof Element ? mutation.target : null;
    if (targetEl && targetEl.closest('[data-lb-ui="true"]')) {
      return true;
    }
    if (mutation.type === 'attributes') {
      return Boolean(mutation.attributeName && mutation.attributeName.startsWith('data-lb-'));
    }
    if (mutation.type === 'childList') {
      const nodes = [...mutation.addedNodes, ...mutation.removedNodes];
      if (
        nodes.length > 0 &&
        nodes.every((node) => node instanceof Element && node.hasAttribute('data-lb-ui'))
      ) {
        return true;
      }
    }
    return false;
  }

  function initMutationObserver() {
    const root = document.body || document.documentElement;
    if (!root) return;

    const observer = new MutationObserver((mutations) => {
      if (isApplyingDomChanges) return;
      for (const mutation of mutations) {
        if (!isExtensionOnlyMutation(mutation)) {
          scheduleScan();
          break;
        }
      }
    });

    observer.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['href']
    });
  }

  // --- Storage & Runtime listeners ---
  function initExtensionListeners() {
    safeExtensionCall(() => {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== 'local') return;
        if (changes.blockedRules || changes.settings) {
          loadStateAndScan();
        }
      });

      chrome.runtime.onMessage.addListener((message) => {
        if (message && message.type === 'SHOW_TOAST' && message.message) {
          showToast(message.message);
        }
      });
    });
  }

  function init() {
    initNavigationBlocker();
    initHoverListeners();
    initMutationObserver();
    initExtensionListeners();
    loadStateAndScan();
  }

  init();
})();
