// Service worker: faz o polling periódico dos workflow runs, mantém o badge
// atualizado e dispara notificações quando um build quebra (ou volta a passar).

import * as gh from '../lib/github.js';
import {
  getSettings, getStars, getRepoIndex, setRepoIndex,
  getRepoRuns, setRepoRuns, getAllRuns, pruneRuns,
  getPollState, setPollState, getSeen, setSeen, workflowKey,
} from '../lib/state.js';
import { statusOf, isActive, isFailure } from '../lib/format.js';

const ALARM = 'actions-hub-poll';
const REPO_INDEX_TTL = 30 * 60 * 1000; // 30 min
const POLL_TIMEOUT = 3 * 60 * 1000;    // trava do lock
const CONCURRENCY = 6;

// --- ciclo de vida ---------------------------------------------------------

chrome.runtime.onInstalled.addListener(async (details) => {
  await ensureAlarm();
  if (details.reason === 'install') {
    chrome.tabs.create({ url: chrome.runtime.getURL('src/options/options.html') });
  }
  poll({ reason: 'install' });
});

chrome.runtime.onStartup.addListener(async () => {
  await ensureAlarm();
  poll({ reason: 'startup' });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM) poll({ reason: 'alarm' });
});

chrome.commands?.onCommand.addListener((command) => {
  if (command === 'open-dashboard') openDashboard();
});

chrome.notifications.onClicked.addListener(async (id) => {
  const { [`notif:${id}`]: url } = await chrome.storage.session.get(`notif:${id}`);
  if (url) chrome.tabs.create({ url });
  chrome.notifications.clear(id);
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  handleMessage(msg).then(sendResponse).catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));
  return true;
});

async function handleMessage(msg) {
  switch (msg?.type) {
    case 'poll':
      return { ok: true, ...(await poll({ reason: 'manual', force: true })) };
    case 'mark-seen':
      await setSeen({ failures: [] });
      await updateBadge();
      return { ok: true };
    case 'sync-alarm':
      await ensureAlarm(true);
      return { ok: true };
    case 'run-action':
      return runAction(msg);
    case 'refresh-repos': {
      const settings = await getSettings();
      const index = await refreshRepoIndex(settings, true);
      return { ok: true, repos: index.repos };
    }
    default:
      return { ok: false, error: `Mensagem desconhecida: ${msg?.type}` };
  }
}

async function runAction({ action, repo, runId }) {
  const { token } = await getSettings();
  if (!token) return { ok: false, error: 'Nenhum token configurado.' };
  if (action === 'rerun') await gh.rerunRun(token, repo, runId, true);
  else if (action === 'rerun-all') await gh.rerunRun(token, repo, runId, false);
  else if (action === 'cancel') await gh.cancelRun(token, repo, runId);
  else return { ok: false, error: `Ação desconhecida: ${action}` };
  // dá um respiro para o GitHub registrar a mudança antes de reconsultar
  setTimeout(() => poll({ reason: 'after-action', force: true }), 2500);
  return { ok: true };
}

async function ensureAlarm(force = false) {
  const { pollMinutes } = await getSettings();
  const period = Math.max(1, Number(pollMinutes) || 2);
  const existing = await chrome.alarms.get(ALARM);
  if (force || !existing || existing.periodInMinutes !== period) {
    await chrome.alarms.clear(ALARM);
    chrome.alarms.create(ALARM, { periodInMinutes: period, delayInMinutes: force ? 0.1 : period });
  }
}

function openDashboard() {
  const url = chrome.runtime.getURL('src/dashboard/index.html');
  chrome.tabs.query({ url }, (tabs) => {
    if (tabs?.length) {
      chrome.tabs.update(tabs[0].id, { active: true });
      chrome.windows.update(tabs[0].windowId, { focused: true });
    } else {
      chrome.tabs.create({ url });
    }
  });
}

// --- polling ---------------------------------------------------------------

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const i = cursor++;
      results[i] = await worker(items[i], i);
    }
  });
  await Promise.all(runners);
  return results;
}

async function refreshRepoIndex(settings, force = false) {
  const index = await getRepoIndex();
  if (!force && index.repos.length && Date.now() - index.fetchedAt < REPO_INDEX_TTL) return index;
  const { repos } = await gh.listRepos(settings.token, { affiliation: settings.affiliation });
  return setRepoIndex(repos);
}

async function resolveTrackedRepos(settings) {
  if (!settings.autoTrack) {
    return settings.trackedRepos.slice(0, 200);
  }
  const index = await refreshRepoIndex(settings);
  const auto = index.repos
    .filter((r) => !r.archived)
    .slice(0, Math.max(1, Number(settings.autoTrackCount) || 30))
    .map((r) => r.fullName);
  // repositórios marcados manualmente entram sempre, mesmo no modo automático
  return [...new Set([...settings.trackedRepos, ...auto])];
}

export async function poll({ reason = 'alarm', force = false } = {}) {
  const state = await getPollState();
  if (state.running && !force && Date.now() - (state.startedAt || 0) < POLL_TIMEOUT) {
    return { skipped: true };
  }

  const settings = await getSettings();
  if (!settings.token) {
    await setPollState({ running: false, lastError: 'Configure um token do GitHub.', lastRun: Date.now() });
    await chrome.action.setBadgeText({ text: '!' });
    await chrome.action.setBadgeBackgroundColor({ color: '#d29922' });
    return { ok: false, error: 'sem token' };
  }

  await setPollState({ running: true, startedAt: Date.now(), reason });

  let repos = [];
  try {
    repos = await resolveTrackedRepos(settings);
  } catch (err) {
    await setPollState({ running: false, lastRun: Date.now(), lastError: String(err.message || err) });
    return { ok: false, error: String(err.message || err) };
  }

  if (!repos.length) {
    await setPollState({
      running: false,
      lastRun: Date.now(),
      lastError: 'Nenhum repositório monitorado. Ative o modo automático ou selecione repositórios nas configurações.',
      repoCount: 0,
    });
    await updateBadge();
    return { ok: true, repoCount: 0 };
  }

  const stars = await getStars();
  const notifications = [];
  let rate = null;
  let errors = 0;
  let lastError = null;

  await mapLimit(repos, CONCURRENCY, async (fullName) => {
    const previous = await getRepoRuns(fullName);
    try {
      const res = await gh.listRuns(settings.token, fullName, {
        etag: previous?.etag,
        perPage: settings.runsPerRepo,
      });
      if (res.rate) rate = res.rate;
      if (res.notModified) {
        await setRepoRuns(fullName, { ...previous, fetchedAt: Date.now(), error: null });
        return;
      }
      if (previous?.runs) {
        notifications.push(...diffForNotifications(previous.runs, res.runs, settings, stars));
      }
      await setRepoRuns(fullName, {
        etag: res.etag,
        runs: res.runs,
        fetchedAt: Date.now(),
        error: null,
        firstSync: !previous,
      });
    } catch (err) {
      errors++;
      lastError = String(err.message || err);
      await setRepoRuns(fullName, {
        ...(previous || { runs: [] }),
        fetchedAt: Date.now(),
        error: lastError,
      });
      if (err instanceof gh.GitHubError && (err.status === 401 || err.status === 403)) {
        throw err; // aborta o ciclo: token inválido ou rate limit
      }
    }
  }).catch((err) => {
    lastError = String(err.message || err);
  });

  await pruneRuns(repos);
  await recordFailures(notifications);
  await fireNotifications(notifications, settings);
  await updateBadge();

  await setPollState({
    running: false,
    lastRun: Date.now(),
    lastError: errors ? lastError : null,
    repoCount: repos.length,
    rate,
  });

  return { ok: true, repoCount: repos.length, notified: notifications.length, rate };
}

function diffForNotifications(previousRuns, nextRuns, settings, stars) {
  const prevById = new Map(previousRuns.map((r) => [r.id, r]));
  const out = [];
  for (const run of nextRuns) {
    const before = prevById.get(run.id);
    const status = statusOf(run);
    if (status.key !== 'failure' && status.key !== 'success') continue;
    const wasActive = before ? isActive(before) : false;
    const changed = !before || before.conclusion !== run.conclusion || before.status !== run.status;
    if (!changed) continue;
    // só interessa a transição para um estado final
    if (before && !wasActive) continue;

    if (status.key === 'failure' && settings.notifications.onFailure) {
      out.push({ run, kind: 'failure' });
    } else if (status.key === 'success' && settings.notifications.onFixed && before) {
      // "voltou a passar": houve uma falha anterior no mesmo workflow/branch
      const hadFailure = previousRuns.some(
        (r) => r.workflow === run.workflow && r.branch === run.branch && r.id !== run.id && isFailure(r),
      );
      if (hadFailure) out.push({ run, kind: 'fixed' });
    }
  }
  if (settings.notifications.onlyStarred) {
    const repoStars = new Set(stars.repos);
    const wfStars = new Set(stars.workflows);
    return out.filter((n) => repoStars.has(n.run.repo) || wfStars.has(workflowKey(n.run)));
  }
  return out;
}

async function recordFailures(notifications) {
  const failures = notifications.filter((n) => n.kind === 'failure');
  if (!failures.length) return;
  const seen = await getSeen();
  const ids = new Set(seen.failures.map((f) => f.id));
  for (const { run } of failures) {
    if (ids.has(run.id)) continue;
    seen.failures.push({ id: run.id, repo: run.repo, workflow: run.workflow, url: run.url, at: Date.now() });
  }
  seen.failures = seen.failures.slice(-50);
  await setSeen(seen);
}

async function fireNotifications(notifications, settings) {
  if (!settings.notifications.enabled || !notifications.length) return;
  // evita avalanche de toasts
  const list = notifications.slice(0, 5);
  for (const { run, kind } of list) {
    const id = `run-${run.id}-${kind}`;
    const failed = kind === 'failure';
    try {
      await chrome.notifications.create(id, {
        type: 'basic',
        iconUrl: chrome.runtime.getURL('icons/icon128.png'),
        title: failed ? `Falhou: ${run.workflow}` : `Recuperado: ${run.workflow}`,
        message: `${run.repo} · ${run.branch || run.event}`,
        contextMessage: run.title ? run.title.slice(0, 120) : `#${run.number} por ${run.actor}`,
        priority: failed ? 2 : 0,
      });
      await chrome.storage.session.set({ [`notif:${id}`]: run.url });
    } catch { /* notificações podem estar bloqueadas pelo SO */ }
  }
  if (notifications.length > list.length) {
    chrome.notifications.create(`batch-${Date.now()}`, {
      type: 'basic',
      iconUrl: chrome.runtime.getURL('icons/icon128.png'),
      title: `+${notifications.length - list.length} outras mudanças de status`,
      message: 'Abra o dashboard para ver tudo.',
    });
  }
}

async function updateBadge() {
  const runs = await getAllRuns();
  const seen = await getSeen();
  const unseen = seen.failures.length;
  const active = runs.filter(isActive).length;

  let text = '';
  let color = '#1f6feb';
  if (unseen > 0) {
    text = String(unseen > 99 ? '99+' : unseen);
    color = '#f85149';
  } else if (active > 0) {
    text = String(active > 99 ? '99+' : active);
    color = '#d29922';
  }
  await chrome.action.setBadgeText({ text });
  if (text) await chrome.action.setBadgeBackgroundColor({ color });
  chrome.action.setTitle({
    title: text
      ? `Actions Hub — ${unseen ? `${unseen} falha(s) nova(s)` : `${active} run(s) ativo(s)`}`
      : 'Actions Hub',
  });
}
