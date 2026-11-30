(function (global) {
  'use strict';

  const DEFAULT_SETTINGS = Object.freeze({
    language: 'auto',              // 'auto' | 'ja' | 'en'
    oneClickMode: 'domain',        // 'domain' | 'url'
    showHoverButton: false,        // デフォルトは邪魔にならないようOFF
    hoverTriggerMode: 'off',       // 'off' | 'alt' | 'always'
    hideBlockedSearchResults: true, // Google検索結果でブロック中のサイト自体を非表示にする
    collapseSearchResults: true,   // Google検索結果を表示した際に本文を折りたたむ
    warnDirectNavigation: true,    // ブロック対象ページを直接開いた場合に上部警告バーを表示
    checkUpdates: true             // GitHub Releases の新バージョンを自動確認して通知する
  });

  const VALID_HOVER_MODES = new Set(['off', 'alt', 'always']);
  const VALID_LANGUAGES = new Set(['auto', 'ja', 'en']);

  const STORAGE_KEYS = Object.freeze({
    RULES: 'blockedRules',
    SETTINGS: 'settings',
    UPDATE_INFO: 'updateInfo'
  });

  const UPDATE_CONFIG = Object.freeze({
    REPO: 'haijigif/link-mute',
    LATEST_RELEASE_API: 'https://api.github.com/repos/haijigif/link-mute/releases/latest',
    RELEASES_URL: 'https://github.com/haijigif/link-mute/releases',
    CHECK_INTERVAL_MINUTES: 60 * 24,
    MIN_AUTO_CHECK_INTERVAL_MS: 6 * 60 * 60 * 1000
  });

  const TRANSLATIONS = Object.freeze({
    ja: {
      ctxBlockLinkDomain: '🚫 このリンク先のドメインをブロックリストに登録',
      ctxBlockLinkUrl: '🚫 このリンク先のURLのみをブロックリストに登録',
      ctxBlockPageDomain: '🚫 このページのドメインをブロックリストに登録',
      toastRegistered: '🚫 ブロック登録完了: {pattern}（リンク先ブロック中）',
      toastDuplicate: '既にブロック対象です: {pattern}',
      toastInvalidTarget: 'このリンク先はブロック対象として登録できません',
      toastUnblockedWithLabel: '✅ ブロックを解除しました: {label}',
      toastUnblocked: '✅ ブロックを解除しました',
      toastNavigationBlocked: '🚫 リンク先ブロック中 ({target}) — 遷移をブロックしました',
      toastHoverOff: 'ホバー時の「🚫ブロック」表示をOFFにしました（右上アイコンまたは Alt+B で切替可能）',
      toastShortcutOn: 'ホバー時の「🚫ブロック」表示を【常時ON】にしました（Alt+B で切替）',
      toastShortcutOff: 'ホバー時の「🚫ブロック」表示を【OFF】にしました（Alt+B で切替）',
      notifUpdateTitle: 'LinkMute のアップデートがあります',
      notifUpdateMessage: '新しいバージョン v{latest}（現在 v{current}）が公開されました。クリックしてダウンロードページを開きます。',
      badgeBlocked: '🚫 リンク先ブロック中',
      badgeTooltip: 'ブロック対象: {pattern}\n遷移先: {href}',
      badgeAnchorTitle: '🚫 リンク先ブロック中 ({pattern})',
      btnUnblockShort: '解除',
      btnUnblockTooltip: '{pattern} のブロックを解除',
      searchBlockBtn: '🚫 ブロック',
      searchBlockUrlTooltip: 'このURLをブロック: {target}',
      searchBlockDomainTooltip: 'このドメインをブロック: {target}',
      searchBannerBlocked: 'リンク先ブロック中',
      searchBtnShow: '内容を表示',
      searchBtnCollapse: '折りたたむ',
      searchBtnUnblock: 'ブロック解除',
      searchHeaderHidingText: '🚫 ブロック中 {count}個を除く',
      searchHeaderShowingText: '🚫 ブロック中 {count}個を表示中',
      searchHeaderActionShow: '表示する',
      searchHeaderActionHide: '隠す',
      searchHeaderTitleShow: 'クリックしてブロック中の検索結果を表示する',
      searchHeaderTitleHide: 'クリックしてブロック中の検索結果を再び非表示にする',
      directWarningText: '🚫 このページはブロックリストに登録されています（リンク先ブロック中: {pattern}）',
      directWarningBack: '前のページに戻る',
      directWarningClose: '閉じる',
      hoverPrimaryBtn: '🚫 ブロック',
      hoverAltDomain: 'ドメイン',
      hoverAltUrl: 'URLのみ',
      hoverAltDomainTooltip: 'ドメイン全体 ({target}) をブロック',
      hoverAltUrlTooltip: 'このURL ({target}) のみブロック',
      hoverOffTitle: 'ホバー時の「🚫ブロック」表示をOFFにする',
      popupSubtitle: '検索結果＆ページ内リンクをブロック',
      ruleCount: '{count}件',
      updateBannerFallbackTitle: '🆕 新しいバージョンがあります',
      updateBannerTitle: '🆕 新しいバージョン v{version} が公開されました',
      updateBannerSub: '現在: v{current}（ダウンロードページを開けます）',
      btnDownload: 'ダウンロード',
      btnHide: '非表示',
      hoverSectionTitle: 'リンク上の「🚫 ブロック」表示',
      hoverGroupAria: 'リンクホバー時の表示モード',
      hoverModeOffBtn: 'OFF（非表示）',
      hoverModeAltBtn: 'Altキー時のみ',
      hoverModeAlwaysBtn: '常時ON',
      hoverBadgeOff: 'OFF',
      hoverBadgeAlt: 'Alt時のみ',
      hoverBadgeAlways: '常時ON',
      hoverToastOff: 'ホバー時のブロック表示を OFF にしました',
      hoverToastAlt: 'Altキーを押しながら合わせた時だけ表示します',
      hoverToastAlways: 'ホバー時のブロック表示を 常時ON にしました',
      hoverHintOffPrefix: '通常時は表示しません（ページ上で ',
      hoverHintOffKey: 'Alt + B',
      hoverHintOffSuffix: ' でも即切替）',
      hoverHintAltPrefix: '',
      hoverHintAltKey: 'Alt',
      hoverHintAltSuffix: ' キーを押しながらリンクに合わせると表示します',
      hoverHintAlwaysPrefix: 'リンクに合わせると常に表示します（ピルの ',
      hoverHintAlwaysKey: '× OFF',
      hoverHintAlwaysSuffix: ' で即消せます）',
      currentPageTitle: '現在のページ',
      loadingText: '読み込み中...',
      currentUnsupportedDomain: 'このページは対象外です',
      currentUnsupportedUrl: 'ブラウザ内部ページなどはブロック登録できません',
      currentLocalFile: 'ローカルファイル / ホスト名なし',
      currentBlockedStatus: '🚫 ブロック中 ({pattern})',
      btnUnblockCurrent: 'ブロック中 — 解除する',
      btnBlockCurrentDomain: '🚫 このドメインをブロック',
      btnBlockCurrentUrl: '🚫 このURLのみブロック',
      manualAddTitle: '手動でブロックリストに追加',
      manualInputPlaceholder: '例: example.com または https://example.com/spam',
      manualModeAria: 'ブロック種別',
      optionDomain: 'ドメイン全体',
      optionUrlPrefix: 'URL前方一致',
      optionUrlSingle: '個別URL',
      btnAdd: '追加',
      rulesListTitle: '登録済みブロックリスト',
      btnBulkToggle: '一括入出力',
      btnClearAll: '全削除',
      btnClearAllConfirm: '本当に全削除？',
      bulkHelp1: '1行につき1件入力します。ドメインはそのまま（例: ',
      bulkHelp2: '）、URL前方一致は先頭に ',
      bulkHelp3: ' を付けます（例: ',
      bulkHelp4: '）。',
      bulkTextareaPlaceholder: 'example.com\nurl:https://spam.example.net/article',
      btnExportBulk: '現在のリストを表示',
      btnCopyBulk: 'コピー',
      btnImportBulk: 'インポートして追加',
      filterPlaceholder: '登録済みリストを検索...',
      emptyRules: '登録されているブロックルールはありません。',
      emptyFilteredRules: '検索条件に一致するルールがありません。',
      ruleBadgeDomain: 'ドメイン',
      ruleBadgeUrl: 'URL',
      settingsTitle: '動作設定',
      settingLanguage: '表示言語 / Language',
      langAuto: '自動（ブラウザ設定）',
      langJa: '日本語',
      langEn: 'English',
      settingOneClickMode: 'ワンクリック登録のデフォルト単位',
      settingHideSearchResults: 'Google検索結果でブロック中のサイトを非表示にする（ヘッダーから切替）',
      settingCollapseSearchResults: 'ブロック中の検索結果を表示した際に本文を折りたたむ',
      settingWarnDirectNav: 'ブロック対象ページを直接開いた時に上部警告バーを表示',
      settingCheckUpdates: '新しいリリース（アップデート）を自動で確認して通知する',
      btnCheckUpdatesNow: 'アップデートを今すぐ確認',
      updateStatusChecking: '確認中...',
      updateStatusUnchecked: '未確認',
      updateStatusAvailable: '新バージョン v{version} あり{time}',
      updateStatusUpToDate: '最新です (v{version}){time}',
      updateStatusUnavailable: '公開後に自動確認されます{time}',
      updateStatusError: '確認失敗{time}',
      shortcutNote1: 'ショートカット: ページ上で ',
      shortcutNote2: ' を押すとホバー表示の ON / OFF を即切り替えできます。リンク上の右クリックメニューからも登録できます。',
      footerCredit: 'AIを活用して作成 · GNU GPL-3.0',
      statusAdded: '🚫 登録しました: {pattern}',
      statusDuplicate: '既に登録済みです: {pattern}',
      statusInvalid: '有効なドメインまたはURLを入力してください',
      statusRemoved: '解除しました: {pattern}',
      statusUnblocked: 'ブロックを解除しました: {pattern}',
      statusBulkLoaded: '現在のブロックリストを表示しました',
      statusBulkEmpty: 'コピーするルールがありません',
      statusCopied: 'クリップボードにコピーしました',
      statusSelectToCopy: 'テキストを選択しました（Ctrl+Cでコピーできます）',
      statusImportEmpty: 'インポートする行を入力してください',
      statusImported: 'インポート完了: {added}件追加（重複・無効 {skipped}件スキップ）',
      statusNoRulesToClear: '削除するルールがありません',
      statusClearedAll: 'すべてのブロックルールを削除しました',
      statusSettingsSaved: '設定を保存しました',
      statusUpdateFound: '🆕 新しいバージョン v{version} が公開されています',
      statusUpdateLatest: '最新バージョン (v{version}) を使用中です',
      statusUpdateUnavailable: 'リリース情報を取得できませんでした（非公開中または未公開）',
      statusUpdateError: 'アップデートの確認に失敗しました'
    },
    en: {
      ctxBlockLinkDomain: '🚫 Block destination domain',
      ctxBlockLinkUrl: '🚫 Block this destination URL only',
      ctxBlockPageDomain: "🚫 Block this page's domain",
      toastRegistered: '🚫 Blocked: {pattern} (Link Blocked)',
      toastDuplicate: 'Already in blocklist: {pattern}',
      toastInvalidTarget: 'This link target cannot be added to the blocklist',
      toastUnblockedWithLabel: '✅ Unblocked: {label}',
      toastUnblocked: '✅ Unblocked',
      toastNavigationBlocked: '🚫 Link Blocked ({target}) — Navigation prevented',
      toastHoverOff: 'Hover "🚫 Block" button turned OFF (toggle via toolbar icon or Alt+B)',
      toastShortcutOn: 'Hover "🚫 Block" button set to [Always ON] (press Alt+B to toggle)',
      toastShortcutOff: 'Hover "🚫 Block" button set to [OFF] (press Alt+B to toggle)',
      notifUpdateTitle: 'LinkMute Update Available',
      notifUpdateMessage: 'Version v{latest} is now available (current: v{current}). Click to open the download page.',
      badgeBlocked: '🚫 Link Blocked',
      badgeTooltip: 'Blocked rule: {pattern}\nDestination: {href}',
      badgeAnchorTitle: '🚫 Link Blocked ({pattern})',
      btnUnblockShort: 'Unblock',
      btnUnblockTooltip: 'Unblock {pattern}',
      searchBlockBtn: '🚫 Block',
      searchBlockUrlTooltip: 'Block this URL: {target}',
      searchBlockDomainTooltip: 'Block this domain: {target}',
      searchBannerBlocked: 'Link Blocked',
      searchBtnShow: 'Show',
      searchBtnCollapse: 'Collapse',
      searchBtnUnblock: 'Unblock',
      searchHeaderHidingText: '🚫 Hiding {count} blocked',
      searchHeaderShowingText: '🚫 Showing {count} blocked',
      searchHeaderActionShow: 'Show',
      searchHeaderActionHide: 'Hide',
      searchHeaderTitleShow: 'Click to show blocked search results',
      searchHeaderTitleHide: 'Click to hide blocked search results again',
      directWarningText: '🚫 This page is on your blocklist (Link Blocked: {pattern})',
      directWarningBack: 'Go Back',
      directWarningClose: 'Close',
      hoverPrimaryBtn: '🚫 Block',
      hoverAltDomain: 'Domain',
      hoverAltUrl: 'URL only',
      hoverAltDomainTooltip: 'Block entire domain ({target})',
      hoverAltUrlTooltip: 'Block only this URL ({target})',
      hoverOffTitle: 'Turn OFF hover "🚫 Block" button',
      popupSubtitle: 'Block search & webpage links',
      ruleCount: '{count}',
      updateBannerFallbackTitle: '🆕 Update available',
      updateBannerTitle: '🆕 New version v{version} is available',
      updateBannerSub: 'Current: v{current} (open download page)',
      btnDownload: 'Download',
      btnHide: 'Dismiss',
      hoverSectionTitle: 'On-Link "🚫 Block" Pill',
      hoverGroupAria: 'Link hover pill display mode',
      hoverModeOffBtn: 'OFF (Hidden)',
      hoverModeAltBtn: 'Alt Key Only',
      hoverModeAlwaysBtn: 'Always ON',
      hoverBadgeOff: 'OFF',
      hoverBadgeAlt: 'Alt Only',
      hoverBadgeAlways: 'Always ON',
      hoverToastOff: 'Hover block pill turned OFF',
      hoverToastAlt: 'Hover block pill set to Alt Key Only',
      hoverToastAlways: 'Hover block pill set to Always ON',
      hoverHintOffPrefix: 'Hidden during normal browsing (press ',
      hoverHintOffKey: 'Alt + B',
      hoverHintOffSuffix: ' on any page to toggle)',
      hoverHintAltPrefix: 'Hold ',
      hoverHintAltKey: 'Alt',
      hoverHintAltSuffix: ' while hovering over a link to show',
      hoverHintAlwaysPrefix: 'Always shown when hovering links (click ',
      hoverHintAlwaysKey: '× OFF',
      hoverHintAlwaysSuffix: ' on the pill to hide)',
      currentPageTitle: 'Current Page',
      loadingText: 'Loading...',
      currentUnsupportedDomain: 'Page not supported',
      currentUnsupportedUrl: 'Browser internal pages cannot be added',
      currentLocalFile: 'Local file / No hostname',
      currentBlockedStatus: '🚫 Blocked ({pattern})',
      btnUnblockCurrent: 'Blocked — Unblock',
      btnBlockCurrentDomain: '🚫 Block This Domain',
      btnBlockCurrentUrl: '🚫 Block This URL Only',
      manualAddTitle: 'Add Rule Manually',
      manualInputPlaceholder: 'e.g. example.com or https://example.com/spam',
      manualModeAria: 'Block rule type',
      optionDomain: 'Entire Domain',
      optionUrlPrefix: 'URL Prefix',
      optionUrlSingle: 'Specific URL',
      btnAdd: 'Add',
      rulesListTitle: 'Blocked List',
      btnBulkToggle: 'Import / Export',
      btnClearAll: 'Clear All',
      btnClearAllConfirm: 'Confirm Clear?',
      bulkHelp1: 'One rule per line. Plain domain (e.g. ',
      bulkHelp2: '), or prefix URL rules with ',
      bulkHelp3: ' (e.g. ',
      bulkHelp4: ').',
      bulkTextareaPlaceholder: 'example.com\nurl:https://spam.example.net/article',
      btnExportBulk: 'Load Current',
      btnCopyBulk: 'Copy',
      btnImportBulk: 'Import & Add',
      filterPlaceholder: 'Filter blocked list...',
      emptyRules: 'No block rules registered yet.',
      emptyFilteredRules: 'No rules match your filter.',
      ruleBadgeDomain: 'Domain',
      ruleBadgeUrl: 'URL',
      settingsTitle: 'Settings',
      settingLanguage: 'Language / 表示言語',
      langAuto: 'Auto (Browser)',
      langJa: '日本語',
      langEn: 'English',
      settingOneClickMode: 'Default one-click block scope',
      settingHideSearchResults: 'Hide blocked sites in Google Search (toggle from header)',
      settingCollapseSearchResults: 'Collapse snippet when showing blocked search results',
      settingWarnDirectNav: 'Show top warning bar when visiting a blocked page directly',
      settingCheckUpdates: 'Automatically check for updates and notify',
      btnCheckUpdatesNow: 'Check for Updates',
      updateStatusChecking: 'Checking...',
      updateStatusUnchecked: 'Not checked',
      updateStatusAvailable: 'Update v{version} available{time}',
      updateStatusUpToDate: 'Up to date (v{version}){time}',
      updateStatusUnavailable: 'Checks automatically once public{time}',
      updateStatusError: 'Check failed{time}',
      shortcutNote1: 'Shortcut: Press ',
      shortcutNote2: ' on any page to toggle the hover pill. You can also block via the right-click menu.',
      footerCredit: 'Built with AI · GNU GPL-3.0',
      statusAdded: '🚫 Added: {pattern}',
      statusDuplicate: 'Already blocked: {pattern}',
      statusInvalid: 'Please enter a valid domain or URL',
      statusRemoved: 'Removed: {pattern}',
      statusUnblocked: 'Unblocked: {pattern}',
      statusBulkLoaded: 'Loaded current blocklist',
      statusBulkEmpty: 'No rules to copy',
      statusCopied: 'Copied to clipboard',
      statusSelectToCopy: 'Text selected (press Ctrl+C to copy)',
      statusImportEmpty: 'Please enter rules to import',
      statusImported: 'Imported {added} rule(s) ({skipped} skipped)',
      statusNoRulesToClear: 'No rules to clear',
      statusClearedAll: 'Cleared all block rules',
      statusSettingsSaved: 'Settings saved',
      statusUpdateFound: '🆕 Version v{version} is available',
      statusUpdateLatest: 'You are on the latest version (v{version})',
      statusUpdateUnavailable: 'Release info unavailable (repository private or no release yet)',
      statusUpdateError: 'Failed to check for updates'
    }
  });

  /**
   * 言語設定（'auto' | 'ja' | 'en'）から実際に使用する言語コード（'ja' | 'en'）を解決する。
   */
  function resolveLanguage(langSetting) {
    if (langSetting === 'ja' || langSetting === 'en') {
      return langSetting;
    }
    let uiLang = '';
    try {
      if (typeof chrome !== 'undefined' && chrome.i18n && chrome.i18n.getUILanguage) {
        uiLang = chrome.i18n.getUILanguage();
      }
    } catch (_) {
      uiLang = '';
    }
    if (!uiLang && typeof navigator !== 'undefined' && navigator.language) {
      uiLang = navigator.language;
    }
    return String(uiLang).toLowerCase().startsWith('ja') ? 'ja' : 'en';
  }

  /**
   * 翻訳キーに対応する文言を取得し、{param} プレースホルダを置換して返す。
   */
  function t(langSetting, key, params) {
    const lang = resolveLanguage(langSetting);
    const dict = TRANSLATIONS[lang] || TRANSLATIONS.en;
    const template =
      Object.prototype.hasOwnProperty.call(dict, key)
        ? dict[key]
        : Object.prototype.hasOwnProperty.call(TRANSLATIONS.en, key)
          ? TRANSLATIONS.en[key]
          : key;
    if (!params) return template;
    return template.replace(/\{(\w+)\}/g, (_, k) =>
      Object.prototype.hasOwnProperty.call(params, k) ? String(params[k]) : `{${k}}`
    );
  }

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

    if (typeof src.language === 'string' && VALID_LANGUAGES.has(src.language)) {
      merged.language = src.language;
    } else {
      merged.language = DEFAULT_SETTINGS.language;
    }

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
    TRANSLATIONS,
    resolveLanguage,
    t,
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
