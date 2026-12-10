# Privacy Policy — Actions Hub

**Last updated:** August 27, 2026

Actions Hub is a Chrome extension that displays the GitHub Actions workflow runs
of the repositories you choose to monitor. This policy describes exactly what the
extension does with your data.

## Summary

Actions Hub has no backend. There is no server operated by the developer, no
analytics, no telemetry, and no third party receives your data. Everything the
extension stores stays inside your own browser, and the only network destination
it ever contacts is `https://api.github.com` (or, if you configure one, your own
GitHub Enterprise Server host).

## What the extension stores

All of the following is kept in `chrome.storage.local`, on your device only:

| Data | Why it is stored |
| --- | --- |
| Your GitHub Personal Access Token | To authenticate requests to the GitHub API |
| Your GitHub login and avatar URL | To show which account is connected |
| Your preferences | Polling interval, monitored repositories, notification settings, theme, sorting |
| Your starred repositories and workflows | To keep favorites at the top of the lists |
| A cache of recent workflow runs | To render the dashboard without re-fetching everything |
| The list of your repositories | To populate the repository picker in the settings |

The extension also uses `chrome.storage.session` to hold the target URL of a
notification until you click it. That data is discarded when the browser closes.

## What is sent, and where

The extension makes requests only to `https://api.github.com`, or to the
GitHub Enterprise Server host you enter in the settings instead. Those requests
carry your Personal Access Token in the `Authorization` header, as the GitHub API
requires. They are used to:

- read your repository list (`GET /user/repos`);
- read your account login and avatar (`GET /user`);
- read workflow runs (`GET /repos/{owner}/{repo}/actions/runs`);
- re-run or cancel a run, but **only** when you click the corresponding button
  (`POST .../rerun-failed-jobs`, `POST .../rerun`, `POST .../cancel`).

Your token is never transmitted anywhere else. It is never sent to the developer,
to any analytics service, or to any other host.

## What the extension does not do

- It does not collect or transmit personally identifiable information.
- It does not collect health, financial, location, or authentication data beyond
  the GitHub token you enter yourself.
- It does not read, monitor, or interact with the web pages you visit. It has no
  content scripts and requests no host permission other than `api.github.com`,
  plus — only if you configure one — your GitHub Enterprise Server host.
- It does not read your browsing history, bookmarks, cookies, or saved passwords.
- It does not use analytics, tracking pixels, fingerprinting, or advertising.
- It does not sell or transfer your data to anyone, for any purpose.
- It does not use your data for any purpose unrelated to showing you the state of
  your GitHub Actions workflows.

## Permissions and why they are needed

| Permission | Purpose |
| --- | --- |
| `storage`, `unlimitedStorage` | Save your token, preferences and the run cache locally |
| `alarms` | Schedule the periodic check of the GitHub API |
| `notifications` | Show a desktop notification when a build breaks or recovers |
| `https://api.github.com/*` | The default host the extension is allowed to contact |
| Optional `https://*/*` | Requested at runtime, and granted only for each GitHub Enterprise Server host you enter |

## Data retention and deletion

Data lives in your browser for as long as the extension is installed. You can
erase all of it at any time:

- open the extension settings and click **Erase all data**, which clears the
  token, favorites, filters and the cached runs; or
- remove the extension from `chrome://extensions/`, which deletes its storage.

To revoke the extension's access to GitHub independently, delete the Personal
Access Token at [github.com/settings/tokens](https://github.com/settings/tokens)
(or the same page on your GitHub Enterprise Server).

## Third parties

GitHub is the only third party involved, because the extension reads your data
from the GitHub API on your behalf. Your use of that API is governed by
[GitHub's Privacy Statement](https://docs.github.com/site-policy/privacy-policies/github-privacy-statement).

## Changes to this policy

Any change to this policy will be published in this file, in the extension's
public repository, with an updated date at the top.

## Contact

Questions or concerns: open an issue at
[github.com/danpalmieri/actions-hub-chrome-extension/issues](https://github.com/danpalmieri/actions-hub-chrome-extension/issues).
