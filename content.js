// Romaji for Spotify: swaps Japanese song titles and artist names for romaji.
// Only text inside title/artist/album/playlist links and page headings is touched.
(() => {
  if (globalThis.__romajiForSpotify) return;
  globalThis.__romajiForSpotify = true;

  const TARGETS = [
    'a[href*="/track/"]', 'a[href*="/album/"]', 'a[href*="/artist/"]', 'a[href*="/playlist/"]',
    '[data-testid="entityTitle"]', '[data-testid="topbar-content"]',
    '[data-testid="context-item-info-title"]', '[data-testid="context-item-info-subtitles"]',
    'head > title',
  ].join(',');
  const JAPANESE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff66-\uff9f]/;
  const DEFAULTS = { enabled: true, display: 'replace', longVowels: 'simple', capitalize: true };
  const CACHE_KEY = 'romajiCache';
  const CACHE_MAX = 4000;

  let settings = { ...DEFAULTS };
  let overrides = {};
  let cache = new Map();          // original -> romaji | null
  const state = new WeakMap();    // text node -> { original, shown }
  const touched = new Set();      // text nodes we changed, so we can put them back
  const waiting = new Map();      // original -> Set<text node>
  let lastRightClicked = null;

  // -------------------------------------------------------------------------
  // storage

  async function loadState() {
    const [{ settings: s }, { overrides: o, [CACHE_KEY]: c }] = await Promise.all([
      chrome.storage.sync.get('settings'),
      chrome.storage.local.get(['overrides', CACHE_KEY]),
    ]);
    settings = { ...DEFAULTS, ...s };
    overrides = o || {};
    cache = new Map(c?.key === cacheKey() ? c.entries : []);
  }

  function cacheKey() {
    return JSON.stringify([settings.longVowels, settings.capitalize, overrides]);
  }

  let saveTimer;
  function saveCache() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      const entries = [...cache.entries()].slice(-CACHE_MAX);
      chrome.storage.local.set({ [CACHE_KEY]: { key: cacheKey(), entries } }).catch(() => {});
    }, 1500);
  }

  // For plays.js: the text as Spotify wrote it, before any romaji
  globalThis.__romajiOriginalText = (node) => state.get(node)?.original ?? node.data;

  // -------------------------------------------------------------------------
  // applying

  function display(original, romaji) {
    const lead = original.match(/^\s*/)[0];
    const trail = original.match(/\s*$/)[0];
    const core = original.trim();
    const shown = settings.display === 'both' ? `${core} (${romaji})` : romaji;
    return lead + shown + trail;
  }

  function apply(node, original, romaji) {
    if (!node.isConnected) return;
    if (romaji == null || romaji === original.trim()) {
      state.set(node, { original, shown: original });
      return;
    }
    const shown = display(original, romaji);
    state.set(node, { original, shown });
    touched.add(node);
    if (node.data !== shown) node.data = shown;
  }

  function consider(node) {
    const data = node.data;
    const s = state.get(node);
    if (s && data === s.shown) return; // our own text, or already checked
    if (!JAPANESE.test(data)) { if (s) state.delete(node); return; }
    const original = data;
    const key = original.trim();
    if (cache.has(key)) { apply(node, original, cache.get(key)); return; }
    if (!waiting.has(key)) waiting.set(key, new Set());
    waiting.get(key).add(node);
    state.set(node, { original, shown: null });
    scheduleFetch();
  }

  function scan(root) {
    if (!settings.enabled) return;
    const els = [];
    if (root.nodeType === Node.TEXT_NODE) root = root.parentElement;
    if (!root) return;
    const own = root.closest(TARGETS);
    if (own) els.push(own);
    els.push(...root.querySelectorAll(TARGETS));
    for (const el of els) {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = walker.nextNode())) consider(n);
    }
  }

  // -------------------------------------------------------------------------
  // asking the dictionary

  let fetchTimer = null;
  let inFlight = false;

  function scheduleFetch() {
    if (fetchTimer || inFlight) return;
    fetchTimer = setTimeout(fetchPending, 60);
  }

  async function fetchPending() {
    fetchTimer = null;
    if (!waiting.size) return;
    inFlight = true;
    const batch = [...waiting.keys()].slice(0, 200);
    const opts = { longVowels: settings.longVowels, capitalize: settings.capitalize, overrides };
    let res;
    try {
      res = await chrome.runtime.sendMessage({ type: 'romanize', texts: batch, opts });
    } catch {
      res = null; // extension was reloaded; this page needs a refresh
    }
    inFlight = false;
    if (!res || res.error) {
      // Try again later rather than hammering a broken dictionary
      if (res?.error) setTimeout(scheduleFetch, 5000);
      return;
    }
    for (const text of batch) {
      const romaji = res.results?.[text] ?? null;
      cache.set(text, romaji);
      for (const node of waiting.get(text) || []) {
        const s = state.get(node);
        if (s && s.shown === null && node.data === s.original) apply(node, s.original, romaji);
      }
      waiting.delete(text);
    }
    saveCache();
    if (waiting.size) scheduleFetch();
  }

  // -------------------------------------------------------------------------
  // undo / redo when settings change

  function restoreAll() {
    for (const node of touched) {
      const s = state.get(node);
      if (node.isConnected && s && node.data === s.shown) node.data = s.original;
      state.delete(node);
    }
    touched.clear();
  }

  async function reload() {
    restoreAll();
    waiting.clear();
    await loadState();
    if (settings.enabled) scan(document.documentElement);
  }

  chrome.storage.onChanged.addListener((changes) => {
    if (changes.settings || changes.overrides) reload();
  });

  // -------------------------------------------------------------------------
  // "Fix romaji for this name…" from the right-click menu

  document.addEventListener('contextmenu', (ev) => { lastRightClicked = ev.target; }, true);

  function textNodesUnder(el) {
    const target = el.closest?.(TARGETS) || el;
    const out = [];
    const walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) if (state.get(n)) out.push(n);
    return out;
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type !== 'fix-romaji' || !lastRightClicked) return;
    const el = lastRightClicked.nodeType === Node.ELEMENT_NODE ? lastRightClicked : lastRightClicked.parentElement;
    const node = textNodesUnder(el)[0];
    const s = node && state.get(node);
    if (!s) {
      alert('Romaji for Spotify: right-click a Japanese song title or artist name to fix it.');
      return;
    }
    const original = s.original.trim();
    const current = cache.get(original) ?? '';
    const answer = prompt(`Romaji for “${original}”\n(leave empty to go back to the automatic reading)`, current);
    if (answer === null) return;
    const next = { ...overrides };
    if (answer.trim()) next[original] = answer.trim();
    else delete next[original];
    chrome.storage.local.set({ overrides: next });
  });

  // -------------------------------------------------------------------------
  // watching the page

  const pendingRoots = new Set();
  let scanQueued = false;

  const observer = new MutationObserver((mutations) => {
    if (!settings.enabled) return;
    for (const m of mutations) {
      if (m.type === 'characterData') pendingRoots.add(m.target);
      else for (const n of m.addedNodes) pendingRoots.add(n);
    }
    if (!scanQueued) {
      scanQueued = true;
      requestAnimationFrame(() => {
        scanQueued = false;
        const roots = [...pendingRoots];
        pendingRoots.clear();
        for (const r of roots) if (r.isConnected) scan(r);
      });
    }
  });

  loadState().then(() => {
    observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    scan(document.documentElement);
  });
})();
