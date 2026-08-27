import { icon } from '../lib/icons.js';
import {
  getSettings, saveSettings, getStars, toggleStar,
  getAllRuns, getAllRunEntries, getPollState, workflowKey,
} from '../lib/state.js';
import {
  STATUS, STATUS_ORDER, statusOf, isActive, relativeTime, duration,
  escapeHtml, applyTheme,
} from '../lib/format.js';

const $ = (id) => document.getElementById(id);

const state = {
  runs: [],
  entries: {},
  settings: null,
  stars: { repos: [], workflows: [] },
  poll: null,
  busy: new Set(),
  filters: {
    statuses: new Set(),
    repos: new Set(),
    workflows: new Set(),
    query: '',
    repoQuery: '',
  },
};

// --- carregamento ----------------------------------------------------------

async function load() {
  const [settings, stars, runs, entries, poll] = await Promise.all([
    getSettings(), getStars(), getAllRuns(), getAllRunEntries(), getPollState(),
  ]);
  state.settings = settings;
  state.stars = stars;
  state.runs = runs;
  state.entries = entries;
  state.poll = poll;
  applyTheme(settings.theme);
  $('onlyStarred').checked = !!settings.onlyStarredView;
  $('groupByRepo').checked = !!settings.groupByRepo;
  $('sort').value = settings.sort || 'updated';
  applyHash();
  render();
}

// O popup abre o dashboard com um filtro pré-selecionado (ex.: #failure).
let hashApplied = false;
function applyHash() {
  if (hashApplied) return;
  hashApplied = true;
  const hash = decodeURIComponent(location.hash.replace('#', ''));
  if (!hash) return;
  if (hash === 'starred') $('onlyStarred').checked = true;
  else if (STATUS[hash]) state.filters.statuses.add(hash);
  history.replaceState(null, '', location.pathname);
}

// --- filtros ---------------------------------------------------------------

function matchesQuery(run, query) {
  if (!query) return true;
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  const haystack = [
    run.repo, run.workflow, run.branch, run.title, run.actor, run.sha,
    run.event, `#${run.number}`, statusOf(run).label,
  ].join(' ').toLowerCase();
  return terms.every((t) => haystack.includes(t));
}

function isStarred(run) {
  return state.stars.repos.includes(run.repo) || state.stars.workflows.includes(workflowKey(run));
}

function baseRuns() {
  const { query } = state.filters;
  const onlyStarred = $('onlyStarred').checked;
  return state.runs.filter((r) => matchesQuery(r, query) && (!onlyStarred || isStarred(r)));
}

function visibleRuns() {
  const f = state.filters;
  let runs = baseRuns();
  if (f.statuses.size) runs = runs.filter((r) => f.statuses.has(statusOf(r).key));
  if (f.repos.size) runs = runs.filter((r) => f.repos.has(r.repo));
  if (f.workflows.size) runs = runs.filter((r) => f.workflows.has(workflowKey(r)));
  return sortRuns(runs);
}

function sortRuns(runs) {
  const mode = $('sort').value;
  const copy = runs.slice();
  if (mode === 'status') {
    copy.sort((a, b) => {
      const d = STATUS_ORDER.indexOf(statusOf(a).key) - STATUS_ORDER.indexOf(statusOf(b).key);
      return d || new Date(b.updatedAt) - new Date(a.updatedAt);
    });
  } else if (mode === 'duration') {
    const ms = (r) => (isActive(r) ? Date.now() : new Date(r.updatedAt)) - new Date(r.startedAt || r.createdAt);
    copy.sort((a, b) => ms(b) - ms(a));
  } else if (mode === 'repo') {
    copy.sort((a, b) => a.repo.localeCompare(b.repo) || new Date(b.updatedAt) - new Date(a.updatedAt));
  } else {
    copy.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
  }
  return copy;
}

// --- render ----------------------------------------------------------------

function render() {
  renderBanner();
  renderStatusFilters();
  renderFacets();
  renderCounts();
  renderResults();
  renderMeta();
}

function renderBanner() {
  const banner = $('banner');
  const { settings, poll } = state;
  let html = '';
  let cls = 'banner';

  if (!settings.token) {
    cls += ' error';
    html = `${icon('alert')}<span>Nenhum token do GitHub configurado — o dashboard está vazio.</span>
            <button id="bannerAction" class="primary">Configurar agora</button>`;
  } else if (poll?.lastError) {
    cls += ' error';
    html = `${icon('alert')}<span>${escapeHtml(poll.lastError)}</span>
            <button id="bannerAction">Abrir configurações</button>`;
  } else if (settings.token && !state.runs.length && poll?.lastRun) {
    html = `${icon('alert')}<span>Nenhum workflow run encontrado nos repositórios monitorados.</span>
            <button id="bannerAction">Escolher repositórios</button>`;
  }

  banner.className = cls;
  banner.hidden = !html;
  banner.innerHTML = html;
  $('bannerAction')?.addEventListener('click', () => chrome.runtime.openOptionsPage());
}

function renderStatusFilters() {
  const runs = baseRuns();
  const counts = {};
  for (const r of runs) {
    const k = statusOf(r).key;
    counts[k] = (counts[k] || 0) + 1;
  }
  const total = runs.length;
  const f = state.filters.statuses;

  const rows = [
    `<button class="status-chip ${f.size === 0 ? 'on' : ''}" data-status="__all">
       ${icon('filter')}<span>Todos</span><span class="count">${total}</span>
     </button>`,
    ...STATUS_ORDER.map((key) => {
      const meta = STATUS[key];
      const count = counts[key] || 0;
      if (!count && !f.has(key)) return '';
      return `<button class="status-chip ${f.has(key) ? 'on' : ''}" data-status="${key}">
        <span class="s-${key}">${icon(meta.icon, key === 'running' ? 'spin' : '')}</span>
        <span>${meta.label}</span><span class="count">${count}</span>
      </button>`;
    }),
  ].join('');
  $('statusFilters').innerHTML = rows;
}

function facetData() {
  const f = state.filters;
  let runs = baseRuns();
  if (f.statuses.size) runs = runs.filter((r) => f.statuses.has(statusOf(r).key));

  const repos = new Map();
  const workflows = new Map();
  for (const run of runs) {
    const rd = repos.get(run.repo) || { key: run.repo, label: run.repo, count: 0, worst: null };
    rd.count++;
    rd.worst = worstOf(rd.worst, run);
    repos.set(run.repo, rd);

    const wk = workflowKey(run);
    const wd = workflows.get(wk) || { key: wk, label: run.workflow, repo: run.repo, count: 0, worst: null };
    wd.count++;
    wd.worst = worstOf(wd.worst, run);
    workflows.set(wk, wd);
  }
  return { repos: [...repos.values()], workflows: [...workflows.values()] };
}

function worstOf(current, run) {
  const key = statusOf(run).key;
  if (!current) return key;
  return STATUS_ORDER.indexOf(key) < STATUS_ORDER.indexOf(current) ? key : current;
}

function facetSorter(starred) {
  return (a, b) => {
    const sa = starred.has(a.key) ? 0 : 1;
    const sb = starred.has(b.key) ? 0 : 1;
    if (sa !== sb) return sa - sb;
    const wa = STATUS_ORDER.indexOf(a.worst);
    const wb = STATUS_ORDER.indexOf(b.worst);
    if (wa !== wb) return wa - wb;
    return a.label.localeCompare(b.label);
  };
}

function renderFacets() {
  const { repos, workflows } = facetData();
  const starRepos = new Set(state.stars.repos);
  const starWorkflows = new Set(state.stars.workflows);
  const rq = state.filters.repoQuery.toLowerCase();

  const repoRows = repos
    .filter((r) => !rq || r.label.toLowerCase().includes(rq))
    .sort(facetSorter(starRepos))
    .map((r) => facetRow(r, 'repo', state.filters.repos.has(r.key), starRepos.has(r.key)));
  $('repoList').innerHTML = repoRows.join('') || '<div class="facet-empty">Nenhum repositório</div>';

  const wfRows = workflows
    .sort(facetSorter(starWorkflows))
    .slice(0, 200)
    .map((w) => facetRow(w, 'workflow', state.filters.workflows.has(w.key), starWorkflows.has(w.key)));
  $('workflowList').innerHTML = wfRows.join('') || '<div class="facet-empty">Nenhum workflow</div>';
}

function facetRow(item, kind, on, starred) {
  const title = kind === 'workflow' ? `${item.label} — ${item.repo}` : item.label;
  return `<div class="facet ${on ? 'on' : ''}" data-facet="${kind}" data-key="${escapeHtml(item.key)}" title="${escapeHtml(title)}">
    <span class="dot s-${item.worst}"></span>
    <span class="label">${escapeHtml(item.label)}</span>
    ${kind === 'workflow' ? `<span class="in-repo">${escapeHtml(item.repo.split('/')[1] || item.repo)}</span>` : ''}
    <span class="count">${item.count}</span>
    <button class="star ${starred ? 'star-on' : ''}" data-star="${kind}" data-key="${escapeHtml(item.key)}"
      title="${starred ? 'Remover dos favoritos' : 'Favoritar'}">${icon('star')}</button>
  </div>`;
}

function renderCounts() {
  const runs = visibleRuns();
  const counts = {};
  for (const r of runs) {
    const k = statusOf(r).key;
    counts[k] = (counts[k] || 0) + 1;
  }
  const parts = [`<span><b>${runs.length}</b> runs</span>`];
  for (const key of ['running', 'queued', 'failure', 'success']) {
    if (!counts[key]) continue;
    parts.push(`<span class="s-${key}"><b>${counts[key]}</b> ${STATUS[key].label.toLowerCase()}</span>`);
  }
  const repoCount = new Set(runs.map((r) => r.repo)).size;
  parts.push(`<span>em <b>${repoCount}</b> repos</span>`);
  $('counts').innerHTML = parts.join('');
}

function renderResults() {
  const container = $('results');
  const runs = visibleRuns();

  if (!state.settings.token) {
    container.innerHTML = emptyState('gear', 'Conecte sua conta do GitHub',
      'Crie um Personal Access Token com escopo <code>repo</code> e cole nas configurações para começar a monitorar seus workflows.');
    return;
  }
  if (!state.runs.length && !state.poll?.lastRun) {
    container.innerHTML = '<div class="skeleton"></div>'.repeat(6);
    return;
  }
  if (!runs.length) {
    container.innerHTML = emptyState('search', 'Nada por aqui',
      'Nenhum run corresponde aos filtros atuais. Tente limpar a busca ou os filtros da barra lateral.');
    return;
  }

  container.classList.toggle('grouped', $('groupByRepo').checked);
  if ($('groupByRepo').checked) {
    const groups = new Map();
    for (const run of runs) {
      if (!groups.has(run.repo)) groups.set(run.repo, []);
      groups.get(run.repo).push(run);
    }
    container.innerHTML = [...groups.entries()].map(([repo, list]) => `
      <div class="group-head">${icon('repo')}<span>${escapeHtml(repo)}</span><span class="count">${list.length}</span></div>
      ${list.map(runRow).join('')}
    `).join('');
  } else {
    container.innerHTML = runs.slice(0, 500).map(runRow).join('');
  }
}

function emptyState(iconName, title, body) {
  return `<div class="empty">${icon(iconName)}<h3>${title}</h3><p>${body}</p></div>`;
}

function runRow(run) {
  const st = statusOf(run);
  const starred = isStarred(run);
  const busy = state.busy.has(run.id);
  const [owner, name] = run.repo.split('/');
  const active = isActive(run);

  return `<div class="run" data-run="${run.id}" data-repo="${escapeHtml(run.repo)}" data-url="${escapeHtml(run.url)}" tabindex="0">
    <span class="run-status s-${st.key}" title="${st.label}">${icon(st.icon, st.key === 'running' ? 'spin' : '')}</span>
    <div class="run-main">
      <div class="run-top">
        <span class="run-wf">${escapeHtml(run.workflow)}</span>
        <span class="run-repo"><span class="owner">${escapeHtml(owner)}/</span>${escapeHtml(name)}</span>
        <span class="run-num">#${run.number}${run.attempt > 1 ? ` · tentativa ${run.attempt}` : ''}</span>
      </div>
      <div class="run-sub">
        ${run.branch ? `<span class="chip" title="branch">${icon('branch')}${escapeHtml(run.branch)}</span>` : ''}
        <span class="chip">${escapeHtml(run.event)}</span>
        ${run.avatar ? `<img class="run-avatar" src="${escapeHtml(run.avatar)}" alt="" loading="lazy" />` : ''}
        <span class="run-title" title="${escapeHtml(run.title)}">${escapeHtml(run.title)}</span>
      </div>
    </div>
    <div class="run-right">
      <div class="run-time">${relativeTime(run.updatedAt)}</div>
      <div class="run-dur">${duration(run)}</div>
    </div>
    <div class="run-actions">
      <button data-act="star" class="${starred ? 'star-on' : ''}" title="${starred ? 'Desfavoritar workflow' : 'Favoritar workflow'}">${icon('star')}</button>
      ${active
        ? `<button data-act="cancel" title="Cancelar run" ${busy ? 'disabled' : ''}>${icon('square')}</button>`
        : `<button data-act="rerun" title="Re-executar jobs que falharam" ${busy ? 'disabled' : ''}>${icon('refresh', busy ? 'spin' : '')}</button>`}
      <a href="${escapeHtml(run.url)}" target="_blank" rel="noreferrer" title="Abrir no GitHub" data-act="open">${icon('external')}</a>
    </div>
  </div>`;
}

function renderMeta() {
  const poll = state.poll || {};
  $('synced').textContent = poll.lastRun ? `sinc. ${relativeTime(new Date(poll.lastRun).toISOString())}` : '';
  const rate = poll.rate;
  const rateEl = $('rate');
  if (rate?.limit) {
    rateEl.textContent = `API ${rate.remaining}/${rate.limit}`;
    rateEl.classList.toggle('low', rate.remaining / rate.limit < 0.15);
    rateEl.title = rate.reset ? `Renova ${new Date(rate.reset).toLocaleTimeString('pt-BR')}` : '';
  } else {
    rateEl.textContent = '';
  }
  $('refresh').innerHTML = `${icon('refresh', poll.running ? 'spin' : '')}<span>Atualizar</span>`;
}

// --- eventos ---------------------------------------------------------------

function bind() {
  $('searchIcon').innerHTML = icon('search');
  $('settings').innerHTML = icon('gear');

  let searchTimer;
  $('search').addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.filters.query = e.target.value.trim();
      render();
    }, 120);
  });

  $('repoSearch').addEventListener('input', (e) => {
    state.filters.repoQuery = e.target.value.trim();
    renderFacets();
  });

  $('statusFilters').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-status]');
    if (!btn) return;
    const key = btn.dataset.status;
    if (key === '__all') state.filters.statuses.clear();
    else if (state.filters.statuses.has(key)) state.filters.statuses.delete(key);
    else state.filters.statuses.add(key);
    render();
  });

  for (const [listId, filterKey] of [['repoList', 'repos'], ['workflowList', 'workflows']]) {
    $(listId).addEventListener('click', async (e) => {
      const starBtn = e.target.closest('[data-star]');
      if (starBtn) {
        e.stopPropagation();
        const kind = starBtn.dataset.star === 'repo' ? 'repos' : 'workflows';
        state.stars = await toggleStar(kind, starBtn.dataset.key);
        renderFacets();
        renderResults();
        return;
      }
      const facet = e.target.closest('[data-facet]');
      if (!facet) return;
      const set = state.filters[filterKey];
      const key = facet.dataset.key;
      if (e.metaKey || e.ctrlKey) {
        set.has(key) ? set.delete(key) : set.add(key);
      } else if (set.has(key) && set.size === 1) {
        set.clear();
      } else {
        set.clear();
        set.add(key);
      }
      render();
    });
  }

  $('clearRepos').addEventListener('click', () => { state.filters.repos.clear(); render(); });
  $('clearWorkflows').addEventListener('click', () => { state.filters.workflows.clear(); render(); });

  $('results').addEventListener('click', onResultsClick);
  $('results').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const row = e.target.closest('[data-url]');
      if (row) window.open(row.dataset.url, '_blank');
    }
  });

  $('onlyStarred').addEventListener('change', async (e) => {
    await saveSettings({ onlyStarredView: e.target.checked });
    render();
  });
  $('groupByRepo').addEventListener('change', async (e) => {
    await saveSettings({ groupByRepo: e.target.checked });
    renderResults();
  });
  $('sort').addEventListener('change', async (e) => {
    await saveSettings({ sort: e.target.value });
    renderResults();
  });

  $('refresh').addEventListener('click', refreshNow);
  $('settings').addEventListener('click', () => chrome.runtime.openOptionsPage());
  $('themeBtn').addEventListener('click', async () => {
    const order = ['system', 'dark', 'light'];
    const next = order[(order.indexOf(state.settings.theme) + 1) % order.length];
    state.settings = await saveSettings({ theme: next });
    applyTheme(next);
  });

  document.addEventListener('keydown', (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
    if (e.key === '/' && !typing) { e.preventDefault(); $('search').focus(); }
    if (e.key === 'Escape' && document.activeElement === $('search')) {
      $('search').value = '';
      state.filters.query = '';
      $('search').blur();
      render();
    }
    if ((e.key === 'r' || e.key === 'R') && !typing && !e.metaKey && !e.ctrlKey) refreshNow();
  });
}

async function onResultsClick(e) {
  const actionBtn = e.target.closest('button[data-act]');
  const row = e.target.closest('[data-run]');
  if (!row) return;

  if (e.target.closest('a[data-act="open"]')) return; // deixa o link agir

  if (actionBtn) {
    e.stopPropagation();
    const runId = Number(row.dataset.run);
    const repo = row.dataset.repo;
    const act = actionBtn.dataset.act;

    if (act === 'star') {
      const run = state.runs.find((r) => r.id === runId);
      state.stars = await toggleStar('workflows', workflowKey(run));
      renderFacets();
      renderResults();
      return;
    }

    state.busy.add(runId);
    renderResults();
    const res = await chrome.runtime.sendMessage({
      type: 'run-action',
      action: act === 'cancel' ? 'cancel' : 'rerun',
      repo,
      runId,
    });
    state.busy.delete(runId);
    if (!res?.ok) {
      state.poll = { ...state.poll, lastError: res?.error || 'Ação falhou.' };
      renderBanner();
    }
    renderResults();
    return;
  }

  window.open(row.dataset.url, '_blank');
}

async function refreshNow() {
  state.poll = { ...state.poll, running: true };
  renderMeta();
  await chrome.runtime.sendMessage({ type: 'poll' });
  await load();
}

// --- sincronização ---------------------------------------------------------

let reloadTimer;
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(load, 250);
});

setInterval(() => {
  renderResults();
  renderMeta();
}, 30_000);

bind();
load();
chrome.runtime.sendMessage({ type: 'mark-seen' }).catch(() => {});
