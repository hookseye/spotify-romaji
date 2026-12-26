const DEFAULTS = { enabled: true, display: 'replace', longVowels: 'simple', capitalize: true, playCounts: false };
const $ = (id) => document.getElementById(id);
let settings, overrides, historyInfo;

async function load() {
  const [{ settings: s }, { overrides: o, playHistoryInfo }] = await Promise.all([
    chrome.storage.sync.get('settings'),
    chrome.storage.local.get(['overrides', 'playHistoryInfo']),
  ]);
  settings = { ...DEFAULTS, ...s };
  overrides = o || {};
  historyInfo = playHistoryInfo;
  render();
}

const save = () => chrome.storage.sync.set({ settings });
const saveOverrides = () => chrome.storage.local.set({ overrides });

function render() {
  $('enabled').checked = settings.enabled;
  document.body.classList.toggle('off', !settings.enabled);
  for (const r of document.querySelectorAll('input[name=display]')) r.checked = r.value === settings.display;
  for (const r of document.querySelectorAll('input[name=longVowels]')) r.checked = r.value === settings.longVowels;
  $('capitalize').checked = settings.capitalize;
  $('playCounts').checked = settings.playCounts;
  $('history').hidden = !settings.playCounts;
  $('historyInfo').textContent = historyInfo
    ? `${historyInfo.plays.toLocaleString()} plays imported, up to ${new Date(historyInfo.through).toLocaleDateString()}.`
    : 'Only counting plays in this browser from now on.';
  $('historyLink').textContent = historyInfo ? 'Update' : 'Import your full history';

  const list = $('fixes');
  list.replaceChildren();
  const entries = Object.entries(overrides);
  if (!entries.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = 'No fixes yet.';
    list.append(li);
  }
  for (const [jp, ro] of entries) {
    const li = document.createElement('li');
    const a = document.createElement('span'); a.className = 'jp'; a.textContent = jp;
    const b = document.createElement('span'); b.className = 'ro'; b.textContent = ro;
    const x = document.createElement('button'); x.textContent = '×'; x.title = 'Remove';
    x.addEventListener('click', () => { delete overrides[jp]; saveOverrides(); render(); });
    li.append(a, b, x);
    list.append(li);
  }
}

$('enabled').addEventListener('change', () => { settings.enabled = $('enabled').checked; save(); render(); });
$('capitalize').addEventListener('change', () => { settings.capitalize = $('capitalize').checked; save(); });
$('playCounts').addEventListener('change', () => { settings.playCounts = $('playCounts').checked; save(); render(); });
for (const name of ['display', 'longVowels']) {
  for (const r of document.querySelectorAll(`input[name=${name}]`)) {
    r.addEventListener('change', () => { settings[name] = r.value; save(); });
  }
}
$('add').addEventListener('submit', (ev) => {
  ev.preventDefault();
  overrides[$('jp').value.trim()] = $('ro').value.trim();
  $('jp').value = ''; $('ro').value = '';
  saveOverrides();
  render();
});

load();
