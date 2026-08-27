import { icon } from '../lib/icons.js';
import { getSettings, getAllRuns, getPollState, getStars, workflowKey } from '../lib/state.js';
import { STATUS, statusOf, isActive, isFailure, relativeTime, duration, escapeHtml, applyTheme } from '../lib/format.js';

const $ = (id) => document.getElementById(id);
const DASHBOARD = chrome.runtime.getURL('src/dashboard/index.html');

let runs = [];
let settings = null;
let stars = { repos: [], workflows: [] };
let filter = null; // null = overview; otherwise 'failure' | 'running' | 'queued' | 'starred'
let lastPoll = null;

async function load() {
  [settings, runs, stars] = await Promise.all([getSettings(), getAllRuns(), getStars()]);
  lastPoll = await getPollState();
  applyTheme(settings.theme);
  render(lastPoll);
}

function render(poll) {
  $('refresh').innerHTML = icon('refresh', poll.running ? 'spin' : '');
  $('settings').innerHTML = icon('gear');
  $('synced').textContent = poll.lastRun ? `synced ${relativeTime(new Date(poll.lastRun).toISOString())}` : '';

  if (!settings.token) {
    $('summary').innerHTML = '';
    $('list').innerHTML = `<div class="p-empty">${icon('gear')}<div>Set up your GitHub token to get started.</div></div>`;
    return;
  }

  const groups = {
    failure: runs.filter(isFailure),
    running: runs.filter((r) => statusOf(r).key === 'running'),
    queued: runs.filter((r) => statusOf(r).key === 'queued'),
    starred: runs.filter((r) => stars.repos.includes(r.repo) || stars.workflows.includes(workflowKey(r))),
  };

  $('summary').innerHTML = [
    stat('failure', 'Failed', groups.failure.length),
    stat('running', 'Running', groups.running.length),
    stat('queued', 'Queued', groups.queued.length),
    groups.starred.length
      ? `<div class="stat ${filter === 'starred' ? 'on' : ''}" data-filter="starred">
           <span class="star-on">${icon('star')}</span><b>${groups.starred.length}</b>
         </div>`
      : '',
  ].join('');

  const list = (filter ? groups[filter] : defaultOrder(runs)).slice(0, 20);

  if (!list.length) {
    $('list').innerHTML = `<div class="p-empty">${icon('check')}<div>${
      filter ? 'Nothing in this filter.' : 'No recent runs.'
    }</div></div>`;
    return;
  }

  $('list').innerHTML = list.map((run) => {
    const st = statusOf(run);
    return `<div class="p-run" data-url="${escapeHtml(run.url)}">
      <span class="s-${st.key}" title="${st.label}">${icon(st.icon, st.key === 'running' ? 'spin' : '')}</span>
      <div class="p-main">
        <div class="p-title">${escapeHtml(run.workflow)}</div>
        <div class="p-sub">${escapeHtml(run.repo)} · ${escapeHtml(run.branch || run.event)}</div>
      </div>
      <div class="p-time">${relativeTime(run.updatedAt)}<br />${isActive(run) ? duration(run) : ''}</div>
    </div>`;
  }).join('');
}

// With no filter the popup shows an overview: what is happening right now
// first, then the recent breakages, then the normal history (successes
// included) in chronological order.
const RECENT_FAILURE_WINDOW = 24 * 60 * 60 * 1000;

function defaultOrder(runs) {
  const rank = (run) => {
    if (isActive(run)) return statusOf(run).key === 'running' ? 0 : 1;
    if (isFailure(run) && Date.now() - new Date(run.updatedAt) < RECENT_FAILURE_WINDOW) return 2;
    return 3;
  };
  return runs.slice().sort((a, b) => rank(a) - rank(b) || new Date(b.updatedAt) - new Date(a.updatedAt));
}

function stat(key, label, count) {
  return `<div class="stat ${filter === key ? 'on' : ''}" data-filter="${key}">
    <span class="s-${key}">${icon(STATUS[key].icon, key === 'running' ? 'spin' : '')}</span>
    <b>${count}</b><span>${label}</span>
  </div>`;
}

$('list').addEventListener('click', (e) => {
  const row = e.target.closest('[data-url]');
  if (row) chrome.tabs.create({ url: row.dataset.url });
});

// The chips filter inside the popup itself; the dashboard inherits the active filter.
$('summary').addEventListener('click', (e) => {
  const chip = e.target.closest('[data-filter]');
  if (!chip) return;
  filter = filter === chip.dataset.filter ? null : chip.dataset.filter;
  render(lastPoll);
});

$('open').addEventListener('click', () => {
  const url = filter ? `${DASHBOARD}#${filter}` : DASHBOARD;
  chrome.tabs.query({ url: DASHBOARD }, (tabs) => {
    if (tabs?.length && !filter) {
      chrome.tabs.update(tabs[0].id, { active: true });
      chrome.windows.update(tabs[0].windowId, { focused: true });
    } else {
      chrome.tabs.create({ url });
    }
    window.close();
  });
});

$('refresh').addEventListener('click', async () => {
  $('refresh').innerHTML = icon('refresh', 'spin');
  await chrome.runtime.sendMessage({ type: 'poll' });
  await load();
});

$('settings').addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
  window.close();
});

load();
chrome.runtime.sendMessage({ type: 'mark-seen' }).catch(() => {});
