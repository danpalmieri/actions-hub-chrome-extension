// Persistence layer on top of chrome.storage.local.
// Keys: settings | stars | repoIndex | pollState | seen | runs:<owner/repo>

export const RUNS_PREFIX = 'runs:';

export const DEFAULT_SETTINGS = {
  host: '', // '' = github.com, otherwise a GitHub Enterprise Server hostname
  token: '',
  login: '',
  avatar: '',
  pollMinutes: 2,
  autoTrack: true,
  autoTrackCount: 30,
  trackedRepos: [],
  affiliation: 'owner,collaborator,organization_member',
  runsPerRepo: 25,
  groupByRepo: false,
  onlyStarredView: false,
  sort: 'updated',
  theme: 'system',
  notifications: {
    enabled: true,
    onFailure: true,
    onFixed: true,
    onlyStarred: false,
  },
};

export const DEFAULT_STARS = { repos: [], workflows: [] };

const local = chrome.storage.local;

export async function getSettings() {
  const { settings } = await local.get('settings');
  return {
    ...DEFAULT_SETTINGS,
    ...(settings || {}),
    notifications: { ...DEFAULT_SETTINGS.notifications, ...(settings?.notifications || {}) },
  };
}

export async function saveSettings(patch) {
  const current = await getSettings();
  const next = {
    ...current,
    ...patch,
    notifications: { ...current.notifications, ...(patch.notifications || {}) },
  };
  await local.set({ settings: next });
  return next;
}

export async function getStars() {
  const { stars } = await local.get('stars');
  return { ...DEFAULT_STARS, ...(stars || {}) };
}

export async function toggleStar(kind, value) {
  const stars = await getStars();
  const list = stars[kind] || [];
  const idx = list.indexOf(value);
  if (idx >= 0) list.splice(idx, 1);
  else list.push(value);
  stars[kind] = list;
  await local.set({ stars });
  return stars;
}

export function workflowKey(run) {
  return `${run.repo}::${run.workflow}`;
}

// Caches are tagged with the server they came from, so a poll still in flight
// when the user switches servers cannot surface the old server's data.
const sameHost = (entry, settings) => (entry?.host ?? '') === (settings?.host ?? '');

export async function getRepoIndex() {
  const { repoIndex, settings } = await local.get(['repoIndex', 'settings']);
  return repoIndex && sameHost(repoIndex, settings) ? repoIndex : { repos: [], fetchedAt: 0 };
}

export async function setRepoIndex(repos, host) {
  const repoIndex = { repos, fetchedAt: Date.now(), host };
  await local.set({ repoIndex });
  return repoIndex;
}

export async function getRepoRuns(fullName) {
  const key = RUNS_PREFIX + fullName;
  const { [key]: entry, settings } = await local.get([key, 'settings']);
  return entry && sameHost(entry, settings) ? entry : null;
}

export async function setRepoRuns(fullName, entry, host) {
  await local.set({ [RUNS_PREFIX + fullName]: { ...entry, host } });
}

export async function getAllRunEntries() {
  const all = await local.get(null);
  const out = {};
  for (const [key, value] of Object.entries(all)) {
    if (key.startsWith(RUNS_PREFIX) && sameHost(value, all.settings)) out[key.slice(RUNS_PREFIX.length)] = value;
  }
  return out;
}

export async function getAllRuns() {
  const entries = await getAllRunEntries();
  const runs = [];
  for (const entry of Object.values(entries)) {
    if (entry?.runs?.length) runs.push(...entry.runs);
  }
  runs.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
  return runs;
}

export async function pruneRuns(keepRepos) {
  const keep = new Set(keepRepos);
  const all = await local.get(null);
  const remove = Object.keys(all).filter(
    (k) => k.startsWith(RUNS_PREFIX) && !keep.has(k.slice(RUNS_PREFIX.length)),
  );
  if (remove.length) await local.remove(remove);
  return remove.length;
}

export async function getPollState() {
  const { pollState } = await local.get('pollState');
  return pollState || { running: false, lastRun: 0, lastError: null, rate: null, repoCount: 0 };
}

export async function setPollState(patch) {
  const current = await getPollState();
  const pollState = { ...current, ...patch };
  await local.set({ pollState });
  return pollState;
}

export async function getSeen() {
  const { seen } = await local.get('seen');
  return seen || { failures: [] };
}

export async function setSeen(seen) {
  await local.set({ seen });
}

export async function clearAllData() {
  await local.clear();
}
