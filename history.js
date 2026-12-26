// Reads the data export from Spotify's privacy page and stores plays per song.
const $ = (id) => document.getElementById(id);
const say = (text) => { $('status').textContent = text; };

// ---------------------------------------------------------------------------
// reading files

// Just enough of a .zip reader: finds the listening history files and unpacks them
async function* filesInZip(file) {
  const tail = new DataView(await file.slice(-65557).arrayBuffer());
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error(`${file.name} is not a complete .zip file. Try downloading it again.`);
  const count = tail.getUint16(end + 10, true);
  const start = tail.getUint32(end + 16, true);
  const dir = new DataView(await file.slice(start, start + tail.getUint32(end + 12, true)).arrayBuffer());

  for (let i = 0, at = 0; i < count; i++) {
    const method = dir.getUint16(at + 10, true);
    const size = dir.getUint32(at + 20, true);
    const nameLength = dir.getUint16(at + 28, true);
    const header = dir.getUint32(at + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(dir.buffer, at + 46, nameLength));
    at += 46 + nameLength + dir.getUint16(at + 30, true) + dir.getUint16(at + 32, true);
    if (!/(stream|endsong)[^/]*\.json$/i.test(name)) continue;

    const local = new DataView(await file.slice(header, header + 30).arrayBuffer());
    const from = header + 30 + local.getUint16(26, true) + local.getUint16(28, true);
    const data = file.slice(from, from + size);
    yield method === 0 ? await data.text()
      : await new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
  }
}

async function* textsIn(files) {
  for (const file of files) {
    if (/\.zip$/i.test(file.name)) yield* filesInZip(file);
    else yield await file.text();
  }
}

// Spotify has two exports with different field names: "extended" (everything, with song ids)
// and "account data" (the last year, titles only)
function readPlay(row) {
  if (row?.ms_played != null && row.ts) {
    const id = row.spotify_track_uri?.match(/^spotify:track:(\w+)$/)?.[1];
    return id ? {
      extended: true, id, ms: row.ms_played, time: Date.parse(row.ts),
      title: row.master_metadata_track_name, artist: row.master_metadata_album_artist_name,
    } : null; // podcasts, audiobooks
  }
  if (row?.msPlayed != null && row.endTime && row.trackName) {
    return {
      extended: false, id: null, ms: row.msPlayed, time: Date.parse(row.endTime.replace(' ', 'T') + 'Z'),
      title: row.trackName, artist: row.artistName,
    };
  }
  return null;
}

// ---------------------------------------------------------------------------
// importing

async function importFiles(files) {
  const plays = [];
  for await (const text of textsIn(files)) {
    let rows;
    try { rows = JSON.parse(text); } catch { continue; }
    if (Array.isArray(rows)) for (const row of rows) { const p = readPlay(row); if (p) plays.push(p); }
    say(`Reading… ${plays.length.toLocaleString()} songs so far`);
  }
  if (!plays.length) throw new Error('No listening history in there. Look for a file called my_spotify_data.zip.');

  // The two exports cover the same plays, so never add them together
  const extended = plays.some((p) => p.extended);
  const index = new PlayIndex();
  const seen = new Set();
  let count = 0, from = Infinity, through = 0;
  for (const p of plays) {
    if (p.extended !== extended || !p.time) continue;
    from = Math.min(from, p.time);
    through = Math.max(through, p.time);
    if (p.ms < PLAY_MS) continue;
    if (extended) { // the same file chosen twice
      const same = `${p.time} ${p.id} ${p.ms}`;
      if (seen.has(same)) continue;
      seen.add(same);
    }
    index.add(p.id, p.title, p.artist);
    count++;
  }
  const info = { plays: count, songs: index.counts.length, from, through, extended };
  await chrome.storage.local.set({ playHistory: { ...index.save(), through }, playHistoryInfo: info });
}

async function show() {
  const { playHistoryInfo: info } = await chrome.storage.local.get('playHistoryInfo');
  $('remove').hidden = !info;
  if (!info) { say(''); return; }
  const day = (t) => new Date(t).toLocaleDateString(undefined, { dateStyle: 'long' });
  say(`Imported ${info.plays.toLocaleString()} plays of ${info.songs.toLocaleString()} songs, from ${day(info.from)} to ${day(info.through)}.`
    + (info.extended ? '' : ' This is the one-year export. For everything, request “Extended streaming history”.'));
}

async function run(files) {
  if (!files.length) return;
  say('Reading…');
  try {
    await importFiles([...files]);
    await show();
  } catch (err) {
    say(err.message);
  }
  $('files').value = '';
}

$('files').addEventListener('change', () => run([...$('files').files]));
for (const type of ['dragover', 'dragleave', 'drop']) {
  $('drop').addEventListener(type, (ev) => {
    ev.preventDefault();
    $('drop').classList.toggle('over', type === 'dragover');
    if (type === 'drop') run([...ev.dataTransfer.files]);
  });
}
$('remove').addEventListener('click', async () => {
  await chrome.storage.local.remove(['playHistory', 'playHistoryInfo']);
  show();
});
show();
