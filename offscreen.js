// Hidden page that owns the dictionary worker. Service workers can't start workers,
// so the background asks this page, and this page asks the worker.
const worker = new Worker('worker.js');
const pending = new Map();
let nextId = 1;

worker.onmessage = ({ data }) => {
  const done = pending.get(data.id);
  if (!done) return;
  pending.delete(data.id);
  done(data);
};

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.target !== 'offscreen' || msg.type !== 'romanize') return;
  const id = nextId++;
  pending.set(id, sendResponse);
  worker.postMessage({ id, texts: msg.texts, opts: msg.opts });
  return true;
});
