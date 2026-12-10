// Minimal GitHub REST API client, with ETag support (304 responses do not
// consume the rate limit) and workflow run normalization.

// Empty host = github.com; anything else is a GitHub Enterprise Server hostname.
export function apiBase(host) {
  return host ? `https://${host}/api/v3` : 'https://api.github.com';
}

// Accepts "ghe.example.com", "https://ghe.example.com/" or a full URL; returns "" for github.com.
export function normalizeHost(input) {
  const raw = String(input || '').trim();
  if (!raw) return '';
  const host = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).host.toLowerCase();
  return host === 'github.com' || host === 'api.github.com' ? '' : host;
}

export class GitHubError extends Error {
  constructor(message, status, body) {
    super(message);
    this.name = 'GitHubError';
    this.status = status;
    this.body = body;
  }
}

const num = (v) => (v == null || v === '' ? null : Number(v));

export async function request(pathOrUrl, options = {}) {
  const { token, host, etag, method = 'GET', body, accept = 'application/vnd.github+json' } = options;
  const base = apiBase(host);
  const url = pathOrUrl.startsWith('http') ? pathOrUrl : base + pathOrUrl;
  // Link-header URLs come from the server; never send the token to another origin
  if (new URL(url).origin !== new URL(base).origin) {
    throw new GitHubError(`Refusing to send the token to ${new URL(url).origin}.`, 0, null);
  }

  const headers = { Accept: accept, 'X-GitHub-Api-Version': '2022-11-28' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (etag) headers['If-None-Match'] = etag;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  let res;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (err) {
    throw new GitHubError('Network error while contacting the GitHub API.', 0, { cause: String(err) });
  }

  const meta = {
    status: res.status,
    etag: res.headers.get('etag'),
    link: res.headers.get('link'),
    scopes: res.headers.get('x-oauth-scopes'),
    rate: {
      limit: num(res.headers.get('x-ratelimit-limit')),
      remaining: num(res.headers.get('x-ratelimit-remaining')),
      reset: num(res.headers.get('x-ratelimit-reset')) ? num(res.headers.get('x-ratelimit-reset')) * 1000 : null,
    },
  };

  if (res.status === 304) return { ...meta, notModified: true, data: null };

  const text = await res.text();
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch { /* non-JSON body */ }
  }

  if (!res.ok) {
    let message = data?.message || `HTTP ${res.status}`;
    if (res.status === 401) message = 'Invalid or expired token (401).';
    else if (res.status === 403 && meta.rate.remaining === 0) message = 'GitHub API rate limit reached.';
    else if (res.status === 403) message = data?.message || 'Access denied (403). Check the token scopes / your org SSO authorization.';
    else if (res.status === 404) message = 'Not found (404). The token may not have access to this resource.';
    throw new GitHubError(message, res.status, data);
  }

  return { ...meta, data };
}

function nextLink(link) {
  if (!link) return null;
  for (const part of link.split(',')) {
    const m = part.match(/<([^>]+)>;\s*rel="next"/);
    if (m) return m[1];
  }
  return null;
}

export async function paginate(path, options = {}, maxPages = 5) {
  const out = [];
  let url = path;
  let pages = 0;
  let last = null;
  while (url && pages < maxPages) {
    const res = await request(url, options);
    last = res;
    if (Array.isArray(res.data)) out.push(...res.data);
    url = nextLink(res.link);
    pages++;
  }
  return { items: out, rate: last?.rate ?? null, scopes: last?.scopes ?? null };
}

// --- endpoints -------------------------------------------------------------

// Endpoints take `{ token, host }`; the settings object works as-is.
export function getUser({ token, host }) {
  return request('/user', { token, host });
}

export async function listRepos({ token, host }, { affiliation, maxPages = 4 } = {}) {
  const q = new URLSearchParams({
    per_page: '100',
    sort: 'pushed',
    direction: 'desc',
    affiliation: affiliation || 'owner,collaborator,organization_member',
  });
  const { items, rate } = await paginate(`/user/repos?${q}`, { token, host }, maxPages);
  return {
    rate,
    repos: items.map((r) => ({
      fullName: r.full_name,
      owner: r.owner?.login || r.full_name.split('/')[0],
      name: r.name,
      private: !!r.private,
      fork: !!r.fork,
      archived: !!r.archived,
      pushedAt: r.pushed_at,
      url: r.html_url,
    })),
  };
}

export async function listRuns({ token, host }, fullName, { etag, perPage = 25 } = {}) {
  const res = await request(`/repos/${fullName}/actions/runs?per_page=${perPage}`, { token, host, etag });
  if (res.notModified) return { notModified: true, etag, rate: res.rate, runs: null };
  const runs = (res.data?.workflow_runs || []).map((run) => normalizeRun(run, fullName));
  return { notModified: false, etag: res.etag, rate: res.rate, runs };
}

export function rerunRun({ token, host }, fullName, runId, failedOnly = true) {
  const suffix = failedOnly ? 'rerun-failed-jobs' : 'rerun';
  return request(`/repos/${fullName}/actions/runs/${runId}/${suffix}`, { token, host, method: 'POST', body: {} });
}

export function cancelRun({ token, host }, fullName, runId) {
  return request(`/repos/${fullName}/actions/runs/${runId}/cancel`, { token, host, method: 'POST', body: {} });
}

export function normalizeRun(run, fullName) {
  const actor = run.triggering_actor || run.actor || null;
  return {
    id: run.id,
    repo: fullName,
    workflow: run.name || `Workflow ${run.workflow_id}`,
    workflowId: run.workflow_id,
    number: run.run_number,
    attempt: run.run_attempt || 1,
    event: run.event,
    status: run.status,
    conclusion: run.conclusion,
    branch: run.head_branch,
    sha: (run.head_sha || '').slice(0, 7),
    title: run.display_title || (run.head_commit?.message || '').split('\n')[0] || '',
    actor: actor?.login || '',
    avatar: actor?.avatar_url || '',
    url: run.html_url,
    createdAt: run.created_at,
    updatedAt: run.updated_at,
    startedAt: run.run_started_at || run.created_at,
  };
}
