// Romaji for Spotify: the "Plays" column in playlists, and sorting by clicking column names.
// page.js does the parts that need to happen inside Spotify's own page.
(() => {
  if (globalThis.__playsForSpotify) return;
  globalThis.__playsForSpotify = true;

  const SORT_KEY = 'romaji-for-spotify:sort'; // shared with page.js
  const GRID = '[data-testid="playlist-tracklist"]';
  const JAPANESE = /[぀-ヿ㐀-䶿一-鿿豈-﫿ｦ-ﾟ]/;
  // What clicking each column goes through. One more click goes back to the playlist's own order.
  const TITLE = [['title', 1], ['title', -1]];
  const ARTIST = [['artist', 1], ['artist', -1]];
  const SORTS = {
    TITLE, TITLE_COMPACT: TITLE, TITLE_AND_ARTIST: [...TITLE, ...ARTIST], ARTIST,
    ALBUM: [['album', 1], ['album', -1]],
    ALBUM_OR_PODCAST: [['album', 1], ['album', -1]],
    ADDED_AT: [['addedAt', -1], ['addedAt', 1]],
    DURATION: [['duration', 1], ['duration', -1]],
    RFS_PLAYS: [['plays', -1], ['plays', 1]],
  };

  let settings = {};
  let overrides = {};
  let history = null;       // imported from Spotify: PlayIndex data + { through }
  let log = [];             // heard in this browser: [time, id, title, artist]
  let index = null;
  const romaji = new Map(); // for sorting by what is shown

  const on = () => Boolean(settings.enabled !== false && settings.playCounts);
  const post = (type, data) => window.postMessage({ romajiForSpotify: 'extension', type, ...data }, location.origin);

  // -------------------------------------------------------------------------
  // counts

  function rebuildIndex() {
    index = new PlayIndex(history);
    const through = history?.through ?? 0;
    for (const [time, id, title, artist] of log) if (time > through) index.add(id, title, artist);
  }

  // null means "no idea", as opposed to never played
  function playsOf(song) {
    return index.count(song.id, song.title, song.artists) || (history ? 0 : null);
  }

  // -------------------------------------------------------------------------
  // sorting

  const sorts = () => { try { return JSON.parse(localStorage.getItem(SORT_KEY)) || {}; } catch { return {}; } };

  function setSort(uri, sort) {
    const all = sorts();
    if (sort) all[uri] = sort; else delete all[uri];
    if (Object.keys(all).length) localStorage.setItem(SORT_KEY, JSON.stringify(all));
    else localStorage.removeItem(SORT_KEY);
  }

  function openPlaylist() {
    const id = location.pathname.match(/\/playlist\/(\w+)/)?.[1];
    return id ? `spotify:playlist:${id}` : null;
  }

  let busy = false;
  function nextSort(column) {
    const uri = openPlaylist();
    const steps = SORTS[column] || (column === 'INDEX' ? [] : null);
    if (!uri || !steps) return;
    const current = sorts()[uri];
    if (!current && !steps.length) return;
    const at = steps.findIndex(([field, dir]) => field === current?.field && dir === current?.dir);
    const next = steps[at + 1];
    setSort(uri, next && { field: next[0], dir: next[1] });
    busy = Boolean(next);
    draw();
    post('refresh', { uri });
  }

  async function loadRomaji(texts) {
    if (settings.enabled === false) return;
    const opts = { longVowels: settings.longVowels ?? 'simple', capitalize: settings.capitalize ?? true, overrides };
    const todo = [...new Set(texts)].filter((t) => t && t.length <= 500 && JAPANESE.test(t) && !romaji.has(t));
    for (let i = 0; i < todo.length; i += 200) {
      const batch = todo.slice(i, i + 200);
      const res = await chrome.runtime.sendMessage({ type: 'romanize', texts: batch, opts });
      for (const t of batch) romaji.set(t, res?.results?.[t] ?? null);
    }
  }

  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

  async function orderOf(songs, { field, dir }) {
    const text = { title: (s) => [s.title], artist: (s) => s.artists, album: (s) => [s.album] }[field];
    let values;
    if (text) {
      await loadRomaji(songs.flatMap(text)).catch(() => {});
      values = songs.map((s) => text(s).filter(Boolean).map((t) => romaji.get(t) ?? t).join(', ') || null);
    } else {
      values = songs.map(field === 'plays' ? playsOf : (s) => s[field]);
    }
    const compare = text ? collator.compare : (a, b) => a - b;
    // Songs without a value go last either way; ties keep the playlist's order
    return songs.map((_, i) => i).sort((a, b) =>
      (values[a] == null) - (values[b] == null) || (values[a] == null ? 0 : dir * compare(values[a], values[b])) || a - b);
  }

  window.addEventListener('message', async ({ source, data }) => {
    if (source !== window || data?.romajiForSpotify !== 'page') return;
    await ready;
    if (data.type === 'order?') {
      const order = on() ? await orderOf(data.songs, data.sort).catch(() => null) : null;
      post('order', { id: data.id, order });
    }
    if (data.type === 'sorted' && busy) { busy = false; draw(); }
    if (data.type === 'sort-failed') { setSort(data.uri, null); busy = false; draw(); }
    if (data.type === 'played' && on()) {
      chrome.runtime.sendMessage({ type: 'played', id: data.id, title: data.name, artist: data.artist }).catch(() => {});
    }
  });

  // -------------------------------------------------------------------------
  // drawing

  function songIn(row) {
    const link = row.querySelector('a[href*="/track/"]');
    const id = link?.getAttribute('href').match(/\/track\/(\w+)/)?.[1];
    if (!id) return null;
    const text = (el) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let out = '';
      while (walker.nextNode()) out += globalThis.__romajiOriginalText?.(walker.currentNode) ?? walker.currentNode.data;
      return out;
    };
    return { id, title: text(link), artists: [...row.querySelectorAll('a[href*="/artist/"]')].map(text) };
  }

  function cellIn(row, role) {
    let cell = row.querySelector(':scope > .rfs-cell');
    if (!cell) {
      cell = document.createElement('div');
      cell.className = 'rfs-cell';
      cell.setAttribute('role', role);
    }
    if (cell !== row.lastElementChild) row.append(cell);
    return cell;
  }

  const set = (el, name, value) => {
    if (value == null) el.removeAttribute(name);
    else if (el.getAttribute(name) !== value) el.setAttribute(name, value);
  };
  const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };

  function drawHeader(grid) {
    const row = grid.querySelector('[role="columnheader"]')?.closest('[role="row"]');
    if (!row) return;
    const plays = cellIn(row, 'columnheader');
    set(plays, 'data-rfs-col', 'RFS_PLAYS');
    set(plays, 'data-skip-in-keyboard-nav', 'true');
    plays.tabIndex = 0;
    setText(plays, 'Plays');
    set(plays, 'title', history
      ? 'How many times you have played each song'
      : 'Only counts plays in this browser so far. Import your Spotify history from the extension’s popup to see all of them.');

    if (row.querySelector('[role="columnheader"]:not([data-rfs-col])')) {
      document.dispatchEvent(new Event('romaji-for-spotify:label-columns'));
    }
    const sort = sorts()[openPlaylist()];
    for (const head of row.querySelectorAll('[role="columnheader"]')) {
      const column = head.getAttribute('data-rfs-col');
      const active = sort && SORTS[column]?.some(([field]) => field === sort.field);
      const arrow = active ? (sort.dir > 0 ? '▲' : '▼') : null;
      set(head, 'data-rfs-sortable', SORTS[column] ? '' : null);
      const label = head.querySelector('[data-testid="column-header-context-menu"]') || head;
      set(label, 'data-rfs-arrow', arrow && column === 'TITLE_AND_ARTIST' && sort.field === 'artist' ? `Artist ${arrow}` : arrow);
      if (SORTS[column]) set(head, 'aria-sort', active ? (sort.dir > 0 ? 'ascending' : 'descending') : 'none');
    }
  }

  let grid = null;
  const gridObserver = new MutationObserver(() => queueDraw());

  function draw() {
    const found = document.querySelector(GRID);
    if (found !== grid) {
      gridObserver.disconnect();
      grid = found;
      if (grid) gridObserver.observe(grid, { attributes: true, attributeFilter: ['style', 'class'] });
    }
    if (!grid) return;
    if (!on()) { erase(); return; }

    const columns = grid.style.getPropertyValue('--grid-template-columns');
    if (!columns.includes('[last]')) { erase(); return; } // Spotify changed its layout
    const wider = columns.replace('[last]', '[rfs-plays] 72px [last]');
    if (grid.style.getPropertyValue('--rfs-columns') !== wider) grid.style.setProperty('--rfs-columns', wider);
    if (!grid.classList.contains('rfs-plays')) grid.classList.add('rfs-plays');
    if (grid.classList.contains('rfs-busy') !== busy) grid.classList.toggle('rfs-busy', busy);

    drawHeader(grid);
    for (const row of grid.querySelectorAll('[data-testid="tracklist-row"]')) {
      const song = songIn(row);
      setText(cellIn(row, 'gridcell'), (song && playsOf(song)?.toLocaleString()) ?? '–');
    }
  }

  function erase() {
    if (!grid?.classList.contains('rfs-plays')) return;
    grid.classList.remove('rfs-plays', 'rfs-busy');
    grid.style.removeProperty('--rfs-columns');
    for (const cell of grid.querySelectorAll('.rfs-cell')) cell.remove();
    for (const head of grid.querySelectorAll('[data-rfs-sortable]')) {
      head.removeAttribute('data-rfs-sortable');
      head.setAttribute('aria-sort', 'none');
    }
    for (const label of grid.querySelectorAll('[data-rfs-arrow]')) label.removeAttribute('data-rfs-arrow');
  }

  let queued = false;
  function queueDraw() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; draw(); });
  }

  // -------------------------------------------------------------------------
  // clicks

  const headerOf = (ev) => on() && ev.target.closest?.(`${GRID} [role="columnheader"][data-rfs-sortable], ${GRID} [data-rfs-col="INDEX"]`);

  let pressed = null;
  document.addEventListener('pointerdown', (ev) => { pressed = [ev.clientX, ev.clientY]; }, true);
  document.addEventListener('click', (ev) => {
    const head = headerOf(ev);
    if (!head || ev.target.closest('[role="separator"]')) return; // resizing a column
    if (pressed && Math.hypot(ev.clientX - pressed[0], ev.clientY - pressed[1]) > 5) return; // moving a column
    nextSort(head.getAttribute('data-rfs-col'));
  }, true);
  document.addEventListener('keydown', (ev) => {
    if ((ev.key !== 'Enter' && ev.key !== ' ') || ev.target.getAttribute?.('role') !== 'columnheader') return;
    const head = headerOf(ev);
    if (!head) return;
    ev.preventDefault();
    nextSort(head.getAttribute('data-rfs-col'));
  }, true);

  // Dropping a song somewhere in a sorted list would move it in the real playlist, so don't allow it
  for (const type of ['dragenter', 'dragover', 'drop']) {
    document.addEventListener(type, (ev) => {
      if (on() && ev.target.closest?.(GRID) && sorts()[openPlaylist()]) ev.stopImmediatePropagation();
    }, true);
  }

  // -------------------------------------------------------------------------
  // starting, and changes made in the popup

  async function load() {
    const [{ settings: s }, local] = await Promise.all([
      chrome.storage.sync.get('settings'),
      chrome.storage.local.get(['overrides', 'playHistory', 'playLog']),
    ]);
    settings = s || {};
    overrides = local.overrides || {};
    history = local.playHistory || null;
    log = local.playLog || [];
    rebuildIndex();
    apply();
  }

  function apply() {
    post('on', { on: on() });
    if (!on() && localStorage.getItem(SORT_KEY)) {
      const uri = openPlaylist();
      const wasSorted = uri && sorts()[uri];
      localStorage.removeItem(SORT_KEY);
      busy = false;
      if (wasSorted) post('refresh', { uri });
    }
    draw();
  }

  const ready = load();

  chrome.storage.onChanged.addListener((changes) => {
    if (changes.settings) { settings = changes.settings.newValue || {}; romaji.clear(); }
    if (changes.overrides) { overrides = changes.overrides.newValue || {}; romaji.clear(); }
    if (changes.playHistory) history = changes.playHistory.newValue || null;
    if (changes.playLog) log = changes.playLog.newValue || [];
    if (changes.playHistory || changes.playLog) rebuildIndex();
    if (changes.settings) apply(); else queueDraw();
  });

  new MutationObserver(() => { if (on()) queueDraw(); }).observe(document, { childList: true, subtree: true });
})();
