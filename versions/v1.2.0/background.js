importScripts('shared.js');

const { extractTargetUrl, addRule } = globalThis.LinkBlockerShared;

const MENU_ITEMS = [
  {
    id: 'block-link-domain',
    title: '🚫 このリンク先のドメインをブロックリストに登録',
    contexts: ['link']
  },
  {
    id: 'block-link-url',
    title: '🚫 このリンク先のURLのみをブロックリストに登録',
    contexts: ['link']
  },
  {
    id: 'block-page-domain',
    title: '🚫 このページのドメインをブロックリストに登録',
    contexts: ['page']
  }
];

function registerContextMenus() {
  chrome.contextMenus.removeAll(() => {
    for (const item of MENU_ITEMS) {
      chrome.contextMenus.create(item, () => {
        // Ignore duplicate/startup errors during extension reload
        void chrome.runtime.lastError;
      });
    }
  });
}

chrome.runtime.onInstalled.addListener(() => {
  registerContextMenus();
});

chrome.runtime.onStartup.addListener(() => {
  registerContextMenus();
});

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
    let toastText = '';
    if (result.added && result.rule) {
      toastText = `🚫 ブロック登録完了: ${result.rule.pattern}（リンク先ブロック中）`;
    } else if (result.reason === 'duplicate' && result.rule) {
      toastText = `既にブロックリストに登録済みです: ${result.rule.pattern}`;
    } else {
      toastText = 'このリンク先はブロック対象として登録できません';
    }

    chrome.tabs
      .sendMessage(tab.id, { type: 'SHOW_TOAST', message: toastText })
      .catch(() => {});
  }
});

chrome.runtime.onMessage.addListener((message, sender) => {
  if (!message || message.type !== 'UPDATE_BADGE') return;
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
