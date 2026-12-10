import * as gh from '../lib/github.js';
import { getSettings, saveSettings, getRepoIndex, setRepoIndex, pruneRuns, setSeen, clearAllData } from '../lib/state.js';
import { relativeTime, escapeHtml, applyTheme } from '../lib/format.js';

const $ = (id) => document.getElementById(id);

let settings = null;
let repos = [];
let tracked = new Set();

async function init() {
  settings = await getSettings();
  applyTheme(settings.theme);
  tracked = new Set(settings.trackedRepos);

  $('host').value = settings.host;
  updateTokenLink();
  $('token').value = settings.token;
  $('autoTrack').checked = settings.autoTrack;
  $('autoCount').value = settings.autoTrackCount;
  $('pollMinutes').value = String(settings.pollMinutes);
  $('runsPerRepo').value = String(settings.runsPerRepo);
  $('notifEnabled').checked = settings.notifications.enabled;
  $('notifFailure').checked = settings.notifications.onFailure;
  $('notifFixed').checked = settings.notifications.onFixed;
  $('notifStarred').checked = settings.notifications.onlyStarred;
  $('theme').value = settings.theme;

  if (settings.login) {
    setStatus('tokenStatus', 'ok',
      `${settings.avatar ? `<img src="${escapeHtml(settings.avatar)}" alt="" />` : ''} Connected as <b>${escapeHtml(settings.login)}</b>`);
  }

  const index = await getRepoIndex();
  repos = index.repos;
  renderRepos();
  if (settings.token && !repos.length) loadRepos();
}

function setStatus(id, kind, html) {
  const el = $(id);
  el.className = `status ${kind}`;
  el.innerHTML = html;
}

// --- token -----------------------------------------------------------------

function updateTokenLink() {
  let host = '';
  try { host = gh.normalizeHost($('host').value); } catch { /* keep github.com while typing */ }
  $('tokenLink').href = `https://${host || 'github.com'}/settings/tokens/new?scopes=repo&description=Actions%20Hub`;
}

$('host').addEventListener('input', updateTokenLink);

$('toggleToken').addEventListener('click', () => {
  $('token').type = $('token').type === 'password' ? 'text' : 'password';
});

$('saveToken').addEventListener('click', async () => {
  let host;
  try {
    host = gh.normalizeHost($('host').value);
  } catch {
    setStatus('tokenStatus', 'err', 'Invalid server hostname.');
    return;
  }
  const token = $('token').value.trim();
  const hostChanged = host !== settings.host;
  // the field is pre-filled with the saved token, which belongs to the previous server
  if (hostChanged && token && token === settings.token) {
    $('token').value = '';
    setStatus('tokenStatus', 'err',
      `Enter a token for <code>${escapeHtml(host || 'github.com')}</code>; the saved token belongs to the previous server.`);
    return;
  }
  // must start inside the click's user gesture, before any await; a port-less pattern matches any port
  const granted = host && token
    ? chrome.permissions.request({ origins: [`https://${new URL(`https://${host}`).hostname}/*`] })
    : true;

  if (!token) {
    settings = await saveSettings({ host, token: '', login: '', avatar: '', ...(hostChanged && { trackedRepos: [] }) });
    if (hostChanged) await resetServerData();
    setStatus('tokenStatus', '', 'Token removed.');
    return;
  }
  if (!(await granted)) {
    setStatus('tokenStatus', 'err', `Permission to contact <code>${escapeHtml(host)}</code> was denied.`);
    return;
  }
  setStatus('tokenStatus', '', 'Validating…');
  try {
    const res = await gh.getUser({ token, host });
    const scopes = res.scopes;
    settings = await saveSettings({
      host, token, login: res.data.login, avatar: res.data.avatar_url, ...(hostChanged && { trackedRepos: [] }),
    });
    if (hostChanged) await resetServerData();
    const scopeNote = scopes === null
      ? ' (fine-grained token — make sure the <code>Actions: read</code> permission is granted)'
      : scopes.includes('repo') || scopes.includes('public_repo')
        ? ''
        : ` — <b class="s-failure">heads up:</b> scopes <code>${escapeHtml(scopes || 'none')}</code>, <code>repo</code> is missing`;
    setStatus('tokenStatus', 'ok',
      `<img src="${escapeHtml(res.data.avatar_url)}" alt="" /> Connected as <b>${escapeHtml(res.data.login)}</b>${scopeNote}`);
    await chrome.runtime.sendMessage({ type: 'sync-alarm' });
    loadRepos();
  } catch (err) {
    setStatus('tokenStatus', 'err', escapeHtml(err.message || String(err)));
  }
});

// Repositories, cached runs and unseen failures from the previous server no longer apply.
async function resetServerData() {
  await setSeen({ failures: [] });
  await setRepoIndex([], settings.host);
  await pruneRuns([]);
  repos = [];
  tracked = new Set();
  renderRepos();
}

// --- repositories ----------------------------------------------------------

async function loadRepos() {
  const conn = settings; // a server switch replaces `settings` while this request is in flight
  $('repos').innerHTML = '<div class="repo-empty">Loading repositories…</div>';
  try {
    const res = await gh.listRepos(conn, { affiliation: conn.affiliation });
    if (settings.host !== conn.host) return;
    repos = res.repos;
    await setRepoIndex(repos, conn.host);
    renderRepos();
  } catch (err) {
    if (settings.host !== conn.host) return;
    $('repos').innerHTML = `<div class="repo-empty">${escapeHtml(err.message || String(err))}</div>`;
  }
}

$('reloadRepos').addEventListener('click', loadRepos);
$('repoFilter').addEventListener('input', renderRepos);

function renderRepos() {
  const q = $('repoFilter').value.trim().toLowerCase();
  const list = repos.filter((r) => !q || r.fullName.toLowerCase().includes(q));
  $('repoCount').textContent = `${tracked.size} selected · ${repos.length} available`;

  if (!list.length) {
    $('repos').innerHTML = `<div class="repo-empty">${repos.length ? 'No repository matches this filter.' : 'Save a token to list your repositories.'}</div>`;
    return;
  }

  $('repos').innerHTML = list.slice(0, 400).map((r) => `
    <label class="repo-item">
      <input type="checkbox" data-repo="${escapeHtml(r.fullName)}" ${tracked.has(r.fullName) ? 'checked' : ''} />
      <span class="name">${escapeHtml(r.fullName)}</span>
      ${r.private ? '<span class="tag">private</span>' : ''}
      ${r.archived ? '<span class="tag">archived</span>' : ''}
      <span class="when">${relativeTime(r.pushedAt)}</span>
    </label>
  `).join('');
}

$('repos').addEventListener('change', async (e) => {
  const cb = e.target.closest('[data-repo]');
  if (!cb) return;
  if (cb.checked) tracked.add(cb.dataset.repo);
  else tracked.delete(cb.dataset.repo);
  settings = await saveSettings({ trackedRepos: [...tracked] });
  $('repoCount').textContent = `${tracked.size} selected · ${repos.length} available`;
  await chrome.runtime.sendMessage({ type: 'poll' });
});

// --- remaining preferences ---------------------------------------------------

const simpleBindings = [
  ['autoTrack', (el) => ({ autoTrack: el.checked })],
  ['autoCount', (el) => ({ autoTrackCount: Math.max(1, Math.min(150, Number(el.value) || 30)) })],
  ['runsPerRepo', (el) => ({ runsPerRepo: Number(el.value) })],
  ['notifEnabled', (el) => ({ notifications: { enabled: el.checked } })],
  ['notifFailure', (el) => ({ notifications: { onFailure: el.checked } })],
  ['notifFixed', (el) => ({ notifications: { onFixed: el.checked } })],
  ['notifStarred', (el) => ({ notifications: { onlyStarred: el.checked } })],
];

for (const [id, toPatch] of simpleBindings) {
  $(id).addEventListener('change', async (e) => {
    settings = await saveSettings(toPatch(e.target));
  });
}

$('pollMinutes').addEventListener('change', async (e) => {
  settings = await saveSettings({ pollMinutes: Number(e.target.value) });
  await chrome.runtime.sendMessage({ type: 'sync-alarm' });
});

$('theme').addEventListener('change', async (e) => {
  settings = await saveSettings({ theme: e.target.value });
  applyTheme(e.target.value);
});

$('openDash').addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('src/dashboard/index.html') });
});

$('shortcuts').addEventListener('click', (e) => {
  e.preventDefault();
  chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
});

let confirming = false;
$('clearData').addEventListener('click', async () => {
  if (!confirming) {
    confirming = true;
    $('clearData').textContent = 'Confirm deletion?';
    setStatus('clearStatus', 'err', 'Click again to erase everything.');
    setTimeout(() => {
      confirming = false;
      $('clearData').textContent = 'Erase all data';
      setStatus('clearStatus', '', '');
    }, 5000);
    return;
  }
  await clearAllData();
  location.reload();
});

init();
