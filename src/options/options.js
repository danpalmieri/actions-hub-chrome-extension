import * as gh from '../lib/github.js';
import { getSettings, saveSettings, getRepoIndex, setRepoIndex, clearAllData } from '../lib/state.js';
import { relativeTime, escapeHtml, applyTheme } from '../lib/format.js';

const $ = (id) => document.getElementById(id);

let settings = null;
let repos = [];
let tracked = new Set();

async function init() {
  settings = await getSettings();
  applyTheme(settings.theme);
  tracked = new Set(settings.trackedRepos);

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
      `${settings.avatar ? `<img src="${escapeHtml(settings.avatar)}" alt="" />` : ''} Conectado como <b>${escapeHtml(settings.login)}</b>`);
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

$('toggleToken').addEventListener('click', () => {
  $('token').type = $('token').type === 'password' ? 'text' : 'password';
});

$('saveToken').addEventListener('click', async () => {
  const token = $('token').value.trim();
  if (!token) {
    settings = await saveSettings({ token: '', login: '', avatar: '' });
    setStatus('tokenStatus', '', 'Token removido.');
    return;
  }
  setStatus('tokenStatus', '', 'Validando…');
  try {
    const res = await gh.getUser(token);
    const scopes = res.scopes;
    settings = await saveSettings({ token, login: res.data.login, avatar: res.data.avatar_url });
    const scopeNote = scopes === null
      ? ' (fine-grained token — garanta a permissão <code>Actions: read</code>)'
      : scopes.includes('repo') || scopes.includes('public_repo')
        ? ''
        : ` — <b class="s-failure">atenção:</b> escopos <code>${escapeHtml(scopes || 'nenhum')}</code>, faltam <code>repo</code>`;
    setStatus('tokenStatus', 'ok',
      `<img src="${escapeHtml(res.data.avatar_url)}" alt="" /> Conectado como <b>${escapeHtml(res.data.login)}</b>${scopeNote}`);
    await chrome.runtime.sendMessage({ type: 'sync-alarm' });
    loadRepos();
  } catch (err) {
    setStatus('tokenStatus', 'err', escapeHtml(err.message || String(err)));
  }
});

// --- repositórios ----------------------------------------------------------

async function loadRepos() {
  $('repos').innerHTML = '<div class="repo-empty">Carregando repositórios…</div>';
  try {
    const res = await gh.listRepos(settings.token, { affiliation: settings.affiliation });
    repos = res.repos;
    await setRepoIndex(repos);
    renderRepos();
  } catch (err) {
    $('repos').innerHTML = `<div class="repo-empty">${escapeHtml(err.message || String(err))}</div>`;
  }
}

$('reloadRepos').addEventListener('click', loadRepos);
$('repoFilter').addEventListener('input', renderRepos);

function renderRepos() {
  const q = $('repoFilter').value.trim().toLowerCase();
  const list = repos.filter((r) => !q || r.fullName.toLowerCase().includes(q));
  $('repoCount').textContent = `${tracked.size} selecionado(s) · ${repos.length} disponível(is)`;

  if (!list.length) {
    $('repos').innerHTML = `<div class="repo-empty">${repos.length ? 'Nenhum repositório com esse filtro.' : 'Salve um token para listar seus repositórios.'}</div>`;
    return;
  }

  $('repos').innerHTML = list.slice(0, 400).map((r) => `
    <label class="repo-item">
      <input type="checkbox" data-repo="${escapeHtml(r.fullName)}" ${tracked.has(r.fullName) ? 'checked' : ''} />
      <span class="name">${escapeHtml(r.fullName)}</span>
      ${r.private ? '<span class="tag">privado</span>' : ''}
      ${r.archived ? '<span class="tag">arquivado</span>' : ''}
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
  $('repoCount').textContent = `${tracked.size} selecionado(s) · ${repos.length} disponível(is)`;
  await chrome.runtime.sendMessage({ type: 'poll' });
});

// --- demais preferências ---------------------------------------------------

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
    $('clearData').textContent = 'Confirmar exclusão?';
    setStatus('clearStatus', 'err', 'Clique novamente para apagar tudo.');
    setTimeout(() => {
      confirming = false;
      $('clearData').textContent = 'Apagar todos os dados';
      setStatus('clearStatus', '', '');
    }, 5000);
    return;
  }
  await clearAllData();
  location.reload();
});

init();
