// Romaji for Spotify: the part that runs inside Spotify's own page (plays.js can't reach these).
//
// 1. Sorting. Spotify only keeps the visible rows on the page, so rows can't be shuffled there.
//    Instead, when a playlist has a sort picked, the song list is reordered as it arrives from
//    Spotify, and Spotify draws it like any other playlist. The playlist itself is never changed.
// 2. Noticing when a song has been played for 30 seconds.
//
// Does nothing until plays.js says the setting is on.
(() => {
  if (window.__romajiForSpotifyPage) return;
  window.__romajiForSpotifyPage = true;

  const SORT_KEY = 'romaji-for-spotify:sort'; // localStorage: { [playlist uri]: { field, dir } }
  const PAGE = 100;
  const PARALLEL = 4;
  const PLAY_MS = 30000;
  const nativeFetch = window.fetch;
  let on = false;

  const post = (type, data) => window.postMessage({ romajiForSpotify: 'page', type, ...data }, location.origin);

  function sortFor(uri) {
    try { return JSON.parse(localStorage.getItem(SORT_KEY))?.[uri] ?? null; } catch { return null; }
  }

  // -------------------------------------------------------------------------
  // sorting

  const lists = new Map();    // playlist uri -> { items: Promise, orders: Map }
  const keepItems = new Set(); // playlists where only the sort changed, so the songs can be reused
  const loading = new Map();  // playlist uri -> number of requests Spotify is waiting for
  const refreshing = new Set(); // playlists about to be loaded again
  const asked = new Map();    // question id -> resolve
  let nextId = 1;

  window.fetch = function (input, init) {
    let sorted = null;
    try { sorted = sortedFetch(input, init); } catch { /* not ours */ }
    return sorted || nativeFetch.apply(this, arguments);
  };

  // Returns a promise for the reordered response, or null to leave the request alone
  function sortedFetch(input, init) {
    const url = typeof input === 'string' ? input : input?.url ?? String(input);
    if (!url.includes('/pathfinder/') || !(on || localStorage.getItem(SORT_KEY))) return null;
    if (typeof init?.body === 'string') {
      const query = playlistQuery(init.body);
      return query && respond(query, () => nativeFetch(input, init), (body) => nativeFetch(input, { ...init, body, signal: undefined }));
    }
    if (!(input instanceof Request)) return null;
    const copy = input.clone();
    return copy.clone().text().then((text) => {
      const query = playlistQuery(text);
      if (!query) return nativeFetch(input, init);
      const { url: to, method, headers, credentials, mode } = copy;
      return respond(query, () => nativeFetch(input, init), (body) => nativeFetch(to, { method, headers, credentials, mode, body }));
    });
  }

  function playlistQuery(text) {
    if (!text.includes('"fetchPlaylist')) return null;
    const body = JSON.parse(text);
    if (body.operationName !== 'fetchPlaylist' && body.operationName !== 'fetchPlaylistContents') return null;
    const sort = sortFor(body.variables?.uri);
    return { body, uri: body.variables?.uri, sort };
  }

  async function respond(query, original, replay) {
    const { uri, sort } = query;
    loading.set(uri, (loading.get(uri) ?? 0) + 1);
    try {
      return await (sort ? sortedResponse(query, original, replay) : original());
    } finally {
      // Leave Spotify a moment to read the answer
      setTimeout(() => loading.set(uri, loading.get(uri) - 1), 150);
    }
  }

  async function sortedResponse({ body, uri, sort }, original, replay) {
    // A fresh fetchPlaylist means the page was opened or the playlist changed: load the songs again
    const reload = body.operationName === 'fetchPlaylist' && !keepItems.delete(uri);
    if (reload || !lists.has(uri)) {
      lists.delete(uri);
      lists.set(uri, { items: allItems(body, replay), orders: new Map() });
      if (lists.size > 3) lists.delete(lists.keys().next().value);
    }
    const list = lists.get(uri); // another click may replace this or clear its orders meanwhile
    const sortId = `${sort.field} ${sort.dir}`;
    if (!list.orders.has(sortId)) {
      const order = list.items.then((items) => askOrder(items, sort));
      order.catch(() => {}); // reported below
      list.orders.set(sortId, order);
    }
    const ordered = list.orders.get(sortId);

    const res = await original();
    if (!res.ok) return res;
    try {
      const [items, order, json] = await Promise.all([list.items, ordered, res.clone().json()]);
      const { offset = 0, limit = 50 } = body.variables;
      json.data.playlistV2.content.items = order.slice(offset, offset + limit).map((i) => items[i]);
      post('sorted', { uri });
      const reply = new Response(JSON.stringify(json), { status: res.status, headers: { 'content-type': 'application/json' } });
      Object.defineProperty(reply, 'url', { value: res.url });
      return reply;
    } catch (err) {
      console.warn('Romaji for Spotify: could not sort this playlist', err);
      if (lists.get(uri) === list) lists.delete(uri);
      post('sort-failed', { uri });
      return res;
    }
  }

  async function allItems(body, replay) {
    const load = async (offset) => {
      for (let tries = 0; ; tries++) {
        const res = await replay(JSON.stringify({ ...body, variables: { ...body.variables, offset, limit: PAGE } }));
        if (res.ok) {
          const content = (await res.json()).data.playlistV2.content;
          if (!content.items.length && offset < content.totalCount) throw new Error('empty page');
          return content;
        }
        if (tries === 2) throw new Error(`Spotify answered ${res.status}`);
        await new Promise((r) => setTimeout(r, 1000 * (Number(res.headers.get('retry-after')) || tries + 1)));
      }
    };
    const first = await load(0);
    const pages = [first.items];
    const offsets = [];
    for (let o = PAGE; o < first.totalCount; o += PAGE) offsets.push(o);
    await Promise.all(Array.from({ length: PARALLEL }, async () => {
      while (offsets.length) {
        const o = offsets.shift();
        pages[o / PAGE] = (await load(o)).items;
      }
    }));
    const items = pages.flat();
    if (items.length !== first.totalCount) throw new Error(`got ${items.length} of ${first.totalCount} songs`);
    return items;
  }

  // plays.js knows the play counts and the romaji, so it decides the order
  function askOrder(items, sort) {
    const songs = items.map((item) => {
      const d = item?.itemV2?.data ?? {};
      return {
        id: d.uri?.match(/^spotify:track:(\w+)$/)?.[1] ?? null,
        title: d.name ?? null,
        artists: (d.artists?.items ?? []).map((a) => a?.profile?.name).filter(Boolean),
        album: d.albumOfTrack?.name ?? d.podcastV2?.data?.name ?? null,
        addedAt: Date.parse(item?.addedAt?.isoString) || null,
        duration: (d.trackDuration ?? d.duration)?.totalMilliseconds ?? null,
      };
    });
    return new Promise((resolve, reject) => {
      const id = nextId++;
      asked.set(id, (order) => (order?.length === songs.length ? resolve(order) : reject(new Error('no order'))));
      setTimeout(() => { asked.delete(id); reject(new Error('sorting took too long')); }, 60000);
      post('order?', { id, sort, songs });
    });
  }

  // -------------------------------------------------------------------------
  // Spotify's own services, found through React

  function fiberOf(el) {
    const key = el && Object.keys(el).find((k) => k.startsWith('__reactFiber$'));
    return key ? el[key] : null;
  }

  let registry = null;
  function service(name) {
    if (!registry) {
      const el = document.querySelector('[data-testid="home-button"], [data-testid="now-playing-bar"], [data-testid="playlist-tracklist"]');
      for (let f = fiberOf(el); f && !registry; f = f.return) {
        const v = f.memoizedProps?.value;
        if (v?._map instanceof Map && typeof v.resolve === 'function') registry = v;
      }
    }
    if (registry) for (const [key, entry] of registry._map) if (key?.description === name) return entry?.instance ?? null;
    return null;
  }

  // Makes Spotify load the open playlist again, without reloading the page
  async function refresh(uri) {
    if (refreshing.has(uri)) return;
    refreshing.add(uri);
    // Spotify doesn't repeat a request it is still waiting for, and would show the old order
    for (let i = 0; loading.get(uri) > 0 && i < 100; i++) await new Promise((r) => setTimeout(r, 50));
    refreshing.delete(uri);
    if (sortFor(uri) && lists.has(uri)) {
      keepItems.add(uri);
      lists.get(uri).orders.clear();
    } else {
      keepItems.delete(uri);
      lists.delete(uri);
    }
    try {
      service('PlaylistAPI').emitUpdate(uri);
    } catch {
      location.reload();
    }
  }

  // plays.js needs to know which column is which, in any language
  document.addEventListener('romaji-for-spotify:label-columns', () => {
    for (const head of document.querySelectorAll('[data-testid="playlist-tracklist"] [role="columnheader"]:not([data-rfs-col])')) {
      let f = fiberOf(head);
      for (let i = 0; f && i < 10 && !f.memoizedProps?.columnType; i++) f = f.return;
      head.setAttribute('data-rfs-col', f?.memoizedProps?.columnType ?? '');
    }
  });

  // -------------------------------------------------------------------------
  // the player

  let player = null;
  let now = null; // the song being played: { uri, name, artist, heard, counted, playing, at, position }

  function connectPlayer() {
    const api = service('PlayerAPI');
    if (!api) return;
    player = api;
    // Clicking a row plays "this song, at this position". In a sorted list the position is
    // wrong, so only send the song.
    const play = api.play;
    api.play = function (context, origin, options, ...rest) {
      if (options?.skipTo?.uid && options.skipTo.index != null && sortFor(context?.uri)) {
        const { index, ...skipTo } = options.skipTo;
        options = { ...options, skipTo };
      }
      return play.call(this, context, origin, options, ...rest);
    };
  }

  function tick() {
    if (!on) { now = null; return; }
    if (!player) connectPlayer();
    const s = player?.getState();
    const t = Date.now();
    // Background tabs may only get to check once a minute
    if (now?.playing) now.heard += Math.min(t - now.at, 65000);
    if (now && !now.counted && now.heard >= PLAY_MS) {
      now.counted = true;
      post('played', { id: now.uri.split(':')[2], name: now.name, artist: now.artist });
    }
    const uri = s?.item?.uri;
    if (!uri?.startsWith('spotify:track:')) { now = null; return; }
    const playing = !s.isPaused && !s.isBuffering;
    const position = s.positionAsOfTimestamp + (playing ? t - s.timestamp : 0);
    // On repeat, the same song starts over right after it ends
    const again = now?.uri === uri && position < now.position && now.position + (t - now.at) > s.duration - 5000;
    if (now?.uri !== uri || again) {
      now = { uri, name: s.item.name, artist: s.item.artists?.[0]?.name, heard: 0, counted: false };
    }
    Object.assign(now, { playing, position, at: t });
  }

  // -------------------------------------------------------------------------

  window.addEventListener('message', ({ source, data }) => {
    if (source !== window || data?.romajiForSpotify !== 'extension') return;
    if (data.type === 'order') { asked.get(data.id)?.(data.order); asked.delete(data.id); }
    if (data.type === 'refresh') refresh(data.uri);
    if (data.type === 'on') on = data.on;
  });
  setInterval(tick, 1000);
})();
