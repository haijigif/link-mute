(function (global) {
  'use strict';

  const DEFAULT_SETTINGS = Object.freeze({
    oneClickMode: 'domain',        // 'domain' | 'url'
    showHoverButton: false,        // デフォルトは邪魔にならないようOFF
    hoverTriggerMode: 'off',       // 'off' | 'alt' | 'always'
    hideBlockedSearchResults: true, // Google検索結果でブロック中のサイト自体を非表示にする
    collapseSearchResults: true,   // Google検索結果を表示した際に本文を折りたたむ
    warnDirectNavigation: true,    // ブロック対象ページを直接開いた場合に上部警告バーを表示
    checkUpdates: true             // GitHub Releases の新バージョンを自動確認して通知する
  });

  const VALID_HOVER_MODES = new Set(['off', 'alt', 'always']);

  const STORAGE_KEYS = Object.freeze({
    RULES: 'blockedRules',
    SETTINGS: 'settings',
    UPDATE_INFO: 'updateInfo'
  });

  const UPDATE_CONFIG = Object.freeze({
    REPO: 'haijigif/link-blocker',
    LATEST_RELEASE_API: 'https://api.github.com/repos/haijigif/link-blocker/releases/latest',
    RELEASES_URL: 'https://github.com/haijigif/link-blocker/releases',
    CHECK_INTERVAL_MINUTES: 60 * 24,
    MIN_AUTO_CHECK_INTERVAL_MS: 6 * 60 * 60 * 1000
  });

  const IGNORED_PROTOCOLS = new Set([
    'javascript:',
    'mailto:',
    'tel:',
    'sms:',
    'blob:',
    'data:',
    'about:',
    'chrome:',
    'chrome-extension:',
    'edge:',
    'devtools:'
  ]);

  function normalizeHostname(hostname) {
    if (!hostname) return '';
    return hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  }

  function buildNormalizedUrl(urlObj) {
    const protocol = urlObj.protocol.toLowerCase();
    const host = urlObj.host.toLowerCase();
    const cleanPath = urlObj.pathname.replace(/\/+$/, '');
    return `${protocol}//${host}${cleanPath}${urlObj.search}`;
  }

  function isGoogleRedirectUrl(urlObj) {
    const host = urlObj.hostname.toLowerCase();
    const isGoogleHost = /(^|\.)google\.[a-z.]+$/.test(host);
    return isGoogleHost && urlObj.pathname === '/url';
  }

  function unwrapGoogleRedirect(urlObj) {
    let current = urlObj;
    for (let i = 0; i < 2; i++) {
      if (!isGoogleRedirectUrl(current)) break;
      const target = current.searchParams.get('q') || current.searchParams.get('url');
      if (!target) break;
      try {
        const nextUrl = new URL(target, current.href);
        if (nextUrl.protocol === 'http:' || nextUrl.protocol === 'https:') {
          current = nextUrl;
        } else {
          break;
        }
      } catch (_) {
        break;
      }
    }
    return current;
  }

  /**
   * リンクのhrefやURL文字列から、実際の遷移先URL情報を抽出・正規化する。
   */
  function extractTargetUrl(rawHref, baseUrl) {
    if (typeof rawHref !== 'string') return null;
    const trimmed = rawHref.trim();
    if (!trimmed || trimmed.startsWith('#')) return null;

    let urlObj;
    try {
      urlObj = baseUrl ? new URL(trimmed, baseUrl) : new URL(trimmed);
    } catch (_) {
      return null;
    }

    if (IGNORED_PROTOCOLS.has(urlObj.protocol.toLowerCase())) {
      return null;
    }

    // 同一ページ内のハッシュ遷移のみの場合は除外
    if (baseUrl) {
      try {
        const baseObj = new URL(baseUrl);
        if (
          urlObj.origin === baseObj.origin &&
          urlObj.pathname === baseObj.pathname &&
          urlObj.search === baseObj.search &&
          urlObj.hash
        ) {
          return null;
        }
      } catch (_) {
        // ignore invalid baseUrl
      }
    }

    urlObj = unwrapGoogleRedirect(urlObj);

    if (IGNORED_PROTOCOLS.has(urlObj.protocol.toLowerCase())) {
      return null;
    }

    const hostname = normalizeHostname(urlObj.hostname);
    const normalizedUrl = buildNormalizedUrl(urlObj);

    return {
      href: urlObj.href,
      hostname,
      normalizedUrl,
      displayTarget: hostname || normalizedUrl
    };
  }

  function createRuleId() {
    if (global.crypto && typeof global.crypto.randomUUID === 'function') {
      return global.crypto.randomUUID();
    }
    return `lb-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  }

  /**
   * ユーザー入力またはURLから正規化されたブロックルールを生成する。
   */
  function normalizeRuleInput(rawInput, mode = 'domain') {
    if (typeof rawInput !== 'string') return null;
    const trimmed = rawInput.trim();
    if (!trimmed) return null;

    const normalizedMode = mode === 'url' ? 'url' : 'domain';
    const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed);
    const candidate = hasScheme ? trimmed : `https://${trimmed}`;

    let urlObj;
    try {
      urlObj = new URL(candidate);
    } catch (_) {
      return null;
    }

    if (IGNORED_PROTOCOLS.has(urlObj.protocol.toLowerCase())) {
      return null;
    }

    urlObj = unwrapGoogleRedirect(urlObj);

    if (normalizedMode === 'domain') {
      const hostname = normalizeHostname(urlObj.hostname);
      if (!hostname || hostname.includes(' ')) return null;
      return {
        id: createRuleId(),
        pattern: hostname,
        type: 'domain',
        createdAt: Date.now()
      };
    }

    const normalizedUrl = buildNormalizedUrl(urlObj);
    if (!normalizedUrl) return null;
    return {
      id: createRuleId(),
      pattern: normalizedUrl,
      type: 'url',
      createdAt: Date.now()
    };
  }

  /**
   * 抽出済みURL情報がブロックルールに一致するか判定し、一致した最初のルールを返す。
   */
  function matchBlockedRule(targetInfo, rules) {
    if (!targetInfo || !Array.isArray(rules) || rules.length === 0) {
      return null;
    }

    for (const rule of rules) {
      if (!rule || !rule.pattern) continue;

      if (rule.type === 'domain') {
        if (
          targetInfo.hostname &&
          (targetInfo.hostname === rule.pattern ||
            targetInfo.hostname.endsWith(`.${rule.pattern}`))
        ) {
          return rule;
        }
      } else if (rule.type === 'url') {
        const u = targetInfo.normalizedUrl;
        const p = rule.pattern;
        if (
          u === p ||
          u.startsWith(`${p}/`) ||
          u.startsWith(`${p}?`) ||
          (p.includes('?') && u.startsWith(`${p}&`))
        ) {
          return rule;
        }
      }
    }

    return null;
  }

  function normalizeSettings(rawSettings) {
    const src = rawSettings && typeof rawSettings === 'object' ? rawSettings : {};
    const merged = {
      ...DEFAULT_SETTINGS,
      ...src
    };

    if (typeof src.hoverTriggerMode === 'string' && VALID_HOVER_MODES.has(src.hoverTriggerMode)) {
      merged.hoverTriggerMode = src.hoverTriggerMode;
      merged.showHoverButton = merged.hoverTriggerMode !== 'off';
    } else if (typeof src.showHoverButton === 'boolean') {
      merged.showHoverButton = src.showHoverButton;
      merged.hoverTriggerMode = src.showHoverButton ? 'always' : 'off';
    } else {
      merged.hoverTriggerMode = DEFAULT_SETTINGS.hoverTriggerMode;
      merged.showHoverButton = DEFAULT_SETTINGS.showHoverButton;
    }

    return merged;
  }

  async function getState() {
    const result = await chrome.storage.local.get([
      STORAGE_KEYS.RULES,
      STORAGE_KEYS.SETTINGS
    ]);
    const blockedRules = Array.isArray(result[STORAGE_KEYS.RULES])
      ? result[STORAGE_KEYS.RULES]
      : [];
    const settings = normalizeSettings(result[STORAGE_KEYS.SETTINGS]);
    return { blockedRules, settings };
  }

  async function addRule(rawInput, mode = 'domain') {
    const rule = normalizeRuleInput(rawInput, mode);
    if (!rule) {
      return { added: false, reason: 'invalid', rule: null };
    }

    const state = await getState();
    const duplicate = state.blockedRules.find(
      (r) => r.type === rule.type && r.pattern === rule.pattern
    );
    if (duplicate) {
      return { added: false, reason: 'duplicate', rule: duplicate };
    }

    const updated = [rule, ...state.blockedRules];
    await chrome.storage.local.set({ [STORAGE_KEYS.RULES]: updated });
    return { added: true, reason: null, rule };
  }

  async function importRules(entries) {
    if (!Array.isArray(entries) || entries.length === 0) {
      return { addedCount: 0, skippedCount: 0 };
    }

    const state = await getState();
    const existingKeys = new Set(
      state.blockedRules.map((r) => `${r.type}:${r.pattern}`)
    );
    const toAdd = [];
    let skippedCount = 0;

    for (const entry of entries) {
      const rule = normalizeRuleInput(entry.input, entry.mode);
      if (!rule) {
        skippedCount++;
        continue;
      }
      const key = `${rule.type}:${rule.pattern}`;
      if (existingKeys.has(key)) {
        skippedCount++;
        continue;
      }
      existingKeys.add(key);
      toAdd.push(rule);
    }

    if (toAdd.length > 0) {
      const updated = [...toAdd, ...state.blockedRules];
      await chrome.storage.local.set({ [STORAGE_KEYS.RULES]: updated });
    }

    return { addedCount: toAdd.length, skippedCount };
  }

  async function removeRule(ruleId) {
    if (!ruleId) return { removed: false };
    const state = await getState();
    const filtered = state.blockedRules.filter((r) => r.id !== ruleId);
    if (filtered.length === state.blockedRules.length) {
      return { removed: false };
    }
    await chrome.storage.local.set({ [STORAGE_KEYS.RULES]: filtered });
    return { removed: true };
  }

  async function clearAllRules() {
    await chrome.storage.local.set({ [STORAGE_KEYS.RULES]: [] });
  }

  async function updateSettings(partialSettings) {
    const state = await getState();
    const patch =
      partialSettings && typeof partialSettings === 'object' ? { ...partialSettings } : {};

    if (
      typeof patch.hoverTriggerMode === 'string' &&
      VALID_HOVER_MODES.has(patch.hoverTriggerMode)
    ) {
      patch.showHoverButton = patch.hoverTriggerMode !== 'off';
    } else if (typeof patch.showHoverButton === 'boolean') {
      patch.hoverTriggerMode = patch.showHoverButton ? 'always' : 'off';
    }

    const merged = normalizeSettings({
      ...state.settings,
      ...patch
    });
    await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: merged });
    return merged;
  }

  /**
   * バージョン文字列（例: "v1.4.0-beta"）から先頭の "v" やサフィックスを除いた "x.y.z" を返す。
   */
  function normalizeVersion(rawVersion) {
    if (typeof rawVersion !== 'string') return '';
    const cleaned = rawVersion.trim().replace(/^v/i, '').split(/[-+]/)[0];
    return /^\d+(\.\d+)*$/.test(cleaned) ? cleaned : '';
  }

  /**
   * 2つのセマンティックバージョンを比較する（a > b: 1, a < b: -1, 同値: 0）。
   */
  function compareVersions(a, b) {
    const normA = normalizeVersion(a);
    const normB = normalizeVersion(b);
    if (!normA && !normB) return 0;
    if (!normA) return -1;
    if (!normB) return 1;

    const partsA = normA.split('.').map(Number);
    const partsB = normB.split('.').map(Number);
    const maxLen = Math.max(partsA.length, partsB.length);

    for (let i = 0; i < maxLen; i++) {
      const numA = partsA[i] || 0;
      const numB = partsB[i] || 0;
      if (numA > numB) return 1;
      if (numA < numB) return -1;
    }
    return 0;
  }

  /**
   * 保存済みのアップデート確認情報を取得する。
   */
  async function getUpdateInfo() {
    const result = await chrome.storage.local.get([STORAGE_KEYS.UPDATE_INFO]);
    const info = result[STORAGE_KEYS.UPDATE_INFO];
    return info && typeof info === 'object' ? info : {};
  }

  /**
   * アップデート確認情報をマージして保存する。
   */
  async function saveUpdateInfo(partial) {
    const prev = await getUpdateInfo();
    const merged = {
      ...prev,
      ...(partial && typeof partial === 'object' ? partial : {})
    };
    await chrome.storage.local.set({ [STORAGE_KEYS.UPDATE_INFO]: merged });
    return merged;
  }

  /**
   * 指定バージョンのアップデート通知バナーを非表示として記録する。
   */
  async function dismissUpdateVersion(version) {
    return saveUpdateInfo({
      dismissedVersion: normalizeVersion(version) || version || ''
    });
  }

  global.LinkBlockerShared = Object.freeze({
    DEFAULT_SETTINGS,
    STORAGE_KEYS,
    UPDATE_CONFIG,
    extractTargetUrl,
    normalizeRuleInput,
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
    saveUpdateInfo,
    dismissUpdateVersion
  });
})(globalThis);
