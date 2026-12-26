// Counts plays per song. Used by the Spotify page (plays.js) and the import page (history.js).
//
// The same song often has several Spotify ids (single, album, re-release), so plays are
// added up per song: by id when the id is known, otherwise by title + artist.
(() => {
  const clean = (s) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
  const keyOf = (name, artist) => `${clean(name)}\n${clean(artist)}`;

  class PlayIndex {
    constructor(saved) {
      this.counts = saved ? [...saved.counts] : [];
      this.ids = new Map(saved ? Object.entries(saved.ids) : []);
      this.keys = new Map(saved ? Object.entries(saved.keys) : []);
    }

    add(id, name, artist) {
      const key = name ? keyOf(name, artist) : null;
      let i = (id && this.ids.get(id)) ?? (key && this.keys.get(key));
      if (i == null) i = this.counts.push(0) - 1;
      if (id && !this.ids.has(id)) this.ids.set(id, i);
      if (key && !this.keys.has(key)) this.keys.set(key, i);
      this.counts[i]++;
    }

    count(id, name, artists) {
      let i = this.ids.get(id);
      for (const artist of artists) i ??= this.keys.get(keyOf(name, artist));
      return i == null ? 0 : this.counts[i];
    }

    save() {
      return { counts: this.counts, ids: Object.fromEntries(this.ids), keys: Object.fromEntries(this.keys) };
    }
  }

  globalThis.PlayIndex = PlayIndex;
  globalThis.PLAY_MS = 30000; // Spotify counts a play after 30 seconds; so does this
})();
