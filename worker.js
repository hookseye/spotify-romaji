// Runs kuromoji off the main thread. Loaded by offscreen.html.
importScripts('vendor/kuromoji.js', 'lib/romaji.js');

let tokenizerPromise = null;

function tokenizer() {
  if (!tokenizerPromise) {
    tokenizerPromise = new Promise((resolve, reject) => {
      // Relative path: resolved against this worker's own extension URL
      kuromoji.builder({ dicPath: 'dict/' }).build((err, t) => (err ? reject(err) : resolve(t)));
    });
    tokenizerPromise.catch(() => { tokenizerPromise = null; });
  }
  return tokenizerPromise;
}

self.onmessage = async ({ data }) => {
  const { id, texts, opts } = data;
  try {
    const t = await tokenizer();
    const results = {};
    for (const text of texts) {
      try { results[text] = Romaji.romanize(text, t, opts); }
      catch { results[text] = null; }
    }
    self.postMessage({ id, results });
  } catch (err) {
    self.postMessage({ id, error: String(err) });
  }
};
