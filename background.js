// Romaji for Spotify: service worker.
const IDLE_CLOSE = 'close-dictionary';
const IDLE_MINUTES = 10;
let creating = null;

async function ensureOffscreen() {
  if (await chrome.offscreen.hasDocument()) return;
  if (!creating) {
    creating = chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: ['WORKERS'],
      justification: 'Runs the Japanese dictionary in a worker so Spotify stays responsive.',
    }).finally(() => { creating = null; });
  }
  await creating;
}

async function romanize(texts, opts) {
  await ensureOffscreen();
  // The dictionary uses ~100 MB, so let it go after a while without requests.
  chrome.alarms.create(IDLE_CLOSE, { delayInMinutes: IDLE_MINUTES });
  const msg = { target: 'offscreen', type: 'romanize', texts, opts };
  try {
    return await chrome.runtime.sendMessage(msg);
  } catch {
    // The hidden page may still be starting up; give it a moment and try once more
    await new Promise((r) => setTimeout(r, 300));
    return chrome.runtime.sendMessage(msg);
  }
}

chrome.alarms.onAlarm.addListener(async (a) => {
  if (a.name === IDLE_CLOSE && (await chrome.offscreen.hasDocument())) {
    await chrome.offscreen.closeDocument();
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.target === 'offscreen') return;
  if (msg?.type === 'romanize' && sender.tab) {
    const texts = (Array.isArray(msg.texts) ? msg.texts : []).filter((t) => typeof t === 'string' && t.length <= 500).slice(0, 300);
    romanize(texts, msg.opts || {}).then(
      (res) => sendResponse(res || { error: 'no response' }),
      (err) => sendResponse({ error: String(err) }));
    return true;
  }
});

// Right-click -> "Fix romaji for this name…"
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: 'fix-romaji',
    title: 'Fix romaji for this name…',
    contexts: ['link', 'page', 'selection'],
    documentUrlPatterns: ['https://open.spotify.com/*'],
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'fix-romaji' && tab?.id != null) {
    chrome.tabs.sendMessage(tab.id, { type: 'fix-romaji' }, { frameId: info.frameId ?? 0 }).catch(() => {});
  }
});
