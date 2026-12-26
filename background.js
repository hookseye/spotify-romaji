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

// A song was played for 30 seconds. Written one at a time so plays don't overwrite each other.
let writing = Promise.resolve();

async function addPlay({ id, title, artist }) {
  const [{ settings }, { playLog = [] }] = await Promise.all([
    chrome.storage.sync.get('settings'),
    chrome.storage.local.get('playLog'),
  ]);
  if (settings?.enabled === false || !settings?.playCounts) return;
  const now = Date.now();
  // Two open Spotify tabs both notice the same play
  if (playLog.slice(-5).some(([time, other]) => other === id && now - time < 20000)) return;
  playLog.push([now, id, title, artist]);
  await chrome.storage.local.set({ playLog });
}

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type !== 'played' || !sender.tab || !/^\w{22}$/.test(msg.id)) return;
  const play = { id: msg.id, title: String(msg.title ?? '').slice(0, 500), artist: String(msg.artist ?? '').slice(0, 500) };
  writing = writing.then(() => addPlay(play)).catch(() => {});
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
