importScripts('shared.js');

const {
  UPDATE_CONFIG,
  t,
  extractTargetUrl,
  addRule,
  normalizeVersion,
  compareVersions,
  getState,
  getUpdateInfo,
  saveUpdateInfo
} = globalThis.LinkBlockerShared;

const UPDATE_ALARM_NAME = 'link-mute-update-check';
const UPDATE_NOTIFICATION_PREFIX = 'lm-update-';

/**
 * 現在の言語設定に合わせて右クリックメニューを登録・更新する。
 */
async function registerContextMenus() {
  let lang = 'auto';
  try {
    const state = await getState();
    lang = state.settings.language;
  } catch (_) {
    lang = 'auto';
  }

  const menuItems = [
    {
      id: 'block-link-domain',
      title: t(lang, 'ctxBlockLinkDomain'),
      contexts: ['link']
    },
    {
      id: 'block-link-url',
      title: t(lang, 'ctxBlockLinkUrl'),
      contexts: ['link']
    },
    {
      id: 'block-page-domain',
      title: t(lang, 'ctxBlockPageDomain'),
      contexts: ['page']
    }
  ];

  chrome.contextMenus.removeAll(() => {
    for (const item of menuItems) {
      chrome.contextMenus.create(item, () => {
        // 拡張機能再読み込み時の重複エラー等を無視する
        void chrome.runtime.lastError;
      });
    }
  });
}

/**
 * 24時間ごとのアップデート確認アラームを登録する。
 */
function ensureUpdateAlarm() {
  if (!chrome.alarms) return;
  chrome.alarms.get(UPDATE_ALARM_NAME, (existing) => {
    void chrome.runtime.lastError;
    if (!existing) {
      chrome.alarms.create(UPDATE_ALARM_NAME, {
        periodInMinutes: UPDATE_CONFIG.CHECK_INTERVAL_MINUTES
      });
    }
  });
}

/**
 * GitHub Releases の最新バージョンを確認し、新バージョンがあれば通知と保存を行う。
 */
async function checkForUpdates({ manual = false } = {}) {
  const currentVersion = normalizeVersion(chrome.runtime.getManifest().version);
  const [{ settings }, prev] = await Promise.all([getState(), getUpdateInfo()]);

  if (!manual) {
    if (!settings.checkUpdates) {
      return { ok: false, status: 'disabled', currentVersion };
    }
    if (
      prev.checkedAt &&
      Date.now() - Number(prev.checkedAt) < UPDATE_CONFIG.MIN_AUTO_CHECK_INTERVAL_MS
    ) {
      return {
        ok: true,
        status: prev.lastStatus || 'cached',
        currentVersion,
        latestVersion: prev.latestVersion || '',
        hasUpdate:
          Boolean(prev.latestVersion) &&
          compareVersions(prev.latestVersion, currentVersion) > 0,
        releaseUrl: prev.releaseUrl || UPDATE_CONFIG.RELEASES_URL
      };
    }
  }

  try {
    const res = await fetch(UPDATE_CONFIG.LATEST_RELEASE_API, {
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store'
    });

    // 非公開リポジトリ中・リリース未公開・レート制限時はエラー扱いにせず待機状態として記録する
    if (res.status === 404 || res.status === 403) {
      await saveUpdateInfo({
        checkedAt: Date.now(),
        lastStatus: 'unavailable'
      });
      return { ok: false, status: 'unavailable', currentVersion };
    }

    if (!res.ok) {
      await saveUpdateInfo({
        checkedAt: Date.now(),
        lastStatus: 'error'
      });
      return { ok: false, status: 'error', currentVersion };
    }

    const data = await res.json();
    const latestVersion = normalizeVersion(data && data.tag_name ? data.tag_name : '');
    const releaseUrl = (data && data.html_url) || UPDATE_CONFIG.RELEASES_URL;
    const assets = Array.isArray(data && data.assets) ? data.assets : [];
    const zipAsset = assets.find(
      (a) => a && typeof a.name === 'string' && a.name.toLowerCase().endsWith('.zip')
    );
    const downloadUrl =
      (zipAsset && zipAsset.browser_download_url) || releaseUrl;

    const hasUpdate =
      Boolean(latestVersion) && compareVersions(latestVersion, currentVersion) > 0;

    let notifiedVersion = prev.notifiedVersion || '';
    if (
      hasUpdate &&
      notifiedVersion !== latestVersion &&
      prev.dismissedVersion !== latestVersion &&
      chrome.notifications
    ) {
      chrome.notifications.create(`${UPDATE_NOTIFICATION_PREFIX}${latestVersion}`, {
        type: 'basic',
        iconUrl: chrome.runtime.getURL('icon-128.png'),
        title: t(settings.language, 'notifUpdateTitle'),
        message: t(settings.language, 'notifUpdateMessage', {
          latest: latestVersion,
          current: currentVersion
        }),
        priority: 1
      });
      notifiedVersion = latestVersion;
    }

    await saveUpdateInfo({
      checkedAt: Date.now(),
      lastStatus: hasUpdate ? 'update-available' : 'up-to-date',
      latestVersion,
      releaseUrl,
      downloadUrl,
      notifiedVersion
    });

    return {
      ok: true,
      status: hasUpdate ? 'update-available' : 'up-to-date',
      currentVersion,
      latestVersion,
      hasUpdate,
      releaseUrl,
      downloadUrl
    };
  } catch (_) {
    await saveUpdateInfo({
      checkedAt: Date.now(),
      lastStatus: 'error'
    });
    return { ok: false, status: 'error', currentVersion };
  }
}

chrome.runtime.onInstalled.addListener(() => {
  registerContextMenus();
  ensureUpdateAlarm();
  checkForUpdates({ manual: false });
});

chrome.runtime.onStartup.addListener(() => {
  registerContextMenus();
  ensureUpdateAlarm();
  checkForUpdates({ manual: false });
});

if (chrome.alarms) {
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm && alarm.name === UPDATE_ALARM_NAME) {
      checkForUpdates({ manual: false });
    }
  });
}

if (chrome.notifications) {
  chrome.notifications.onClicked.addListener(async (notificationId) => {
    if (!notificationId || !notificationId.startsWith(UPDATE_NOTIFICATION_PREFIX)) return;
    const info = await getUpdateInfo();
    const targetUrl = info.releaseUrl || UPDATE_CONFIG.RELEASES_URL;
    chrome.tabs.create({ url: targetUrl }).catch(() => {});
    chrome.notifications.clear(notificationId);
  });
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const isLinkAction =
    info.menuItemId === 'block-link-domain' || info.menuItemId === 'block-link-url';
  const rawTarget = isLinkAction
    ? info.linkUrl
    : info.pageUrl || (tab && tab.url) || '';

  if (!rawTarget) return;

  const baseUrl = info.pageUrl || (tab && tab.url) || undefined;
  const targetInfo = extractTargetUrl(rawTarget, baseUrl);
  const mode = info.menuItemId === 'block-link-url' ? 'url' : 'domain';
  const inputToRegister = targetInfo ? targetInfo.href : rawTarget;

  const result = await addRule(inputToRegister, mode);

  if (tab && typeof tab.id === 'number' && tab.id >= 0) {
    const { settings } = await getState();
    let toastText = '';
    if (result.added && result.rule) {
      toastText = t(settings.language, 'toastRegistered', { pattern: result.rule.pattern });
    } else if (result.reason === 'duplicate' && result.rule) {
      toastText = t(settings.language, 'toastDuplicate', { pattern: result.rule.pattern });
    } else {
      toastText = t(settings.language, 'toastInvalidTarget');
    }

    chrome.tabs
      .sendMessage(tab.id, { type: 'SHOW_TOAST', message: toastText })
      .catch(() => {});
  }
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local') return;
  if (changes.settings) {
    registerContextMenus();
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message) return;

  if (message.type === 'CHECK_FOR_UPDATES') {
    checkForUpdates({ manual: true })
      .then((result) => sendResponse(result))
      .catch(() => sendResponse({ ok: false, status: 'error' }));
    return true;
  }

  if (message.type !== 'UPDATE_BADGE') return;
  const tabId = sender && sender.tab && sender.tab.id;
  if (typeof tabId !== 'number' || tabId < 0) return;

  // サブフレームからの0件報告でメインフレームのバッジを上書きしないようにする
  if (sender.frameId !== 0) return;

  const count = Number(message.count) || 0;
  const text = count > 0 ? (count > 99 ? '99+' : String(count)) : '';

  chrome.action.setBadgeText({ tabId, text }).catch(() => {});
  if (count > 0) {
    chrome.action.setBadgeBackgroundColor({ tabId, color: '#d93025' }).catch(() => {});
    if (chrome.action.setBadgeTextColor) {
      chrome.action.setBadgeTextColor({ tabId, color: '#ffffff' }).catch(() => {});
    }
  }
});
