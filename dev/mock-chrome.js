// Stub of the chrome.* APIs to preview the dashboard outside the extension.
// Used only by dev/preview.html — not part of the extension package.
(() => {
  const REPOS = [
    'acme/checkout-api', 'acme/web-app', 'acme/infra-terraform',
    'acme/design-system', 'danielpalmieri/dotfiles', 'acme/mobile-app',
  ];
  const WORKFLOWS = ['CI', 'Build & Test', 'Deploy Production', 'Lint', 'E2E', 'Release'];
  const BRANCHES = ['main', 'develop', 'feat/checkout-v2', 'fix/session-timeout', 'renovate/deps'];
  const TITLES = [
    'fix: correct checkout session timeout',
    'feat: add support for installment payments',
    'chore(deps): bump actions/checkout to v4',
    'refactor: extract shared HTTP client',
    'test: cover the refund flow',
  ];
  const ACTORS = ['danielpalmieri', 'ana-souza', 'renovate[bot]', 'lucas-m'];
  const STATES = [
    { status: 'in_progress', conclusion: null },
    { status: 'queued', conclusion: null },
    { status: 'completed', conclusion: 'success' },
    { status: 'completed', conclusion: 'success' },
    { status: 'completed', conclusion: 'failure' },
    { status: 'completed', conclusion: 'cancelled' },
    { status: 'completed', conclusion: 'timed_out' },
  ];

  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

  const store = { settings: {
      token: 'ghp_exemplo_para_preview', login: 'danielpalmieri', avatar: '',
      pollMinutes: 2, theme: 'system', autoTrack: true, autoTrackCount: 30, runsPerRepo: 25,
      trackedRepos: ['acme/checkout-api'],
      notifications: { enabled: true, onFailure: true, onFixed: true, onlyStarred: false },
    },
    stars: { repos: ['acme/checkout-api'], workflows: ['acme/web-app::Deploy Production'] },
    repoIndex: { fetchedAt: Date.now(), repos: [
      { fullName: 'acme/checkout-api', private: true, archived: false, pushedAt: new Date(Date.now() - 3.6e6).toISOString() },
      { fullName: 'acme/web-app', private: true, archived: false, pushedAt: new Date(Date.now() - 7.2e6).toISOString() },
      { fullName: 'acme/design-system', private: false, archived: false, pushedAt: new Date(Date.now() - 8.6e7).toISOString() },
      { fullName: 'acme/infra-terraform', private: true, archived: false, pushedAt: new Date(Date.now() - 1.7e8).toISOString() },
      { fullName: 'danielpalmieri/dotfiles', private: false, archived: false, pushedAt: new Date(Date.now() - 4.3e8).toISOString() },
      { fullName: 'acme/legacy-php', private: true, archived: true, pushedAt: new Date(Date.now() - 3.1e10).toISOString() },
    ] },
    pollState: { running: false, lastRun: Date.now() - 45_000, rate: { limit: 5000, remaining: 4712, reset: Date.now() + 1.8e6 } } };

  for (const repo of REPOS) {
    const runs = [];
    for (let i = 0; i < 9; i++) {
      const state = pick(STATES);
      const updated = Date.now() - Math.floor(rnd() * 36 * 3600 * 1000);
      const started = updated - Math.floor(rnd() * 900_000);
      runs.push({
        id: Math.floor(rnd() * 1e9), repo, workflow: pick(WORKFLOWS), workflowId: 1,
        number: 100 + Math.floor(rnd() * 900), attempt: rnd() > 0.9 ? 2 : 1,
        event: pick(['push', 'pull_request', 'schedule', 'workflow_dispatch']),
        status: state.status, conclusion: state.conclusion,
        branch: pick(BRANCHES), sha: Math.random().toString(16).slice(2, 9),
        title: pick(TITLES), actor: pick(ACTORS), avatar: '',
        url: `https://github.com/${repo}/actions/runs/1`,
        createdAt: new Date(started).toISOString(),
        startedAt: new Date(started).toISOString(),
        updatedAt: new Date(state.status === 'completed' ? updated : Date.now() - Math.floor(rnd() * 400_000)).toISOString(),
      });
    }
    store['runs:' + repo] = { etag: 'x', runs, fetchedAt: Date.now() };
  }

  window.chrome = {
    storage: {
      local: {
        get: async (keys) => {
          if (keys == null) return { ...store };
          const list = Array.isArray(keys) ? keys : [keys];
          return Object.fromEntries(list.filter((k) => k in store).map((k) => [k, store[k]]));
        },
        set: async (obj) => Object.assign(store, obj),
        remove: async () => {},
        clear: async () => {},
      },
      onChanged: { addListener: () => {} },
    },
    runtime: {
      getURL: (p) => '../' + p.replace(/^src\//, 'src/'),
      sendMessage: async () => ({ ok: true }),
      openOptionsPage: () => window.open('../src/options/options.html'),
    },
    tabs: { query: (_q, cb) => cb([]), create: ({ url }) => window.open(url), update: () => {} },
    windows: { update: () => {} },
    permissions: { request: async () => true },
  };
})();
