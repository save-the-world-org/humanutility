// Opens one reminder issue once the pinned background-removal model is due for
// review (reviewBy in model-pin.json). Run daily by a scheduled job, never by
// the server or the build: a lapsed date must not take the site down.
//
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo node scripts/model-review-reminder.mjs
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const LABEL = 'model-review';
const API = 'https://api.github.com';
const DAY = 24 * 60 * 60 * 1000;

const marker = (sha256) => `<!-- ${LABEL} sha256=${sha256} -->`;

/**
 * Checks the pin against today (YYYY-MM-DD, UTC) and, when due, opens a
 * reminder unless one is already open. Logs one line saying what it did.
 */
export async function remind({ pin, today, fetch, token, repo, log }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(pin.reviewBy ?? '')) {
    throw new Error(`model-pin.json: reviewBy must be YYYY-MM-DD, got ${JSON.stringify(pin.reviewBy)}`);
  }
  if (today < pin.reviewBy) {
    const days = Math.round((Date.parse(pin.reviewBy) - Date.parse(today)) / DAY);
    log(`model review due ${pin.reviewBy}: ${days} days left, no reminder needed`);
    return;
  }
  if (!token || !repo) throw new Error('model review is due: set GITHUB_TOKEN and GITHUB_REPOSITORY to open a reminder');

  const github = async (method, path, body) => {
    const res = await fetch(`${API}/repos/${repo}${path}`, {
      method,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'humanutility-model-review-reminder',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error(`GitHub API ${method} /repos/${repo}${path} answered ${res.status}`);
    return res.json();
  };

  // Every open issue, so one whose label was renamed still counts by its marker.
  for (let page = 1; ; page++) {
    const issues = await github('GET', `/issues?state=open&per_page=100&page=${page}`);
    const open = issues.find(
      (i) =>
        !i.pull_request &&
        ((i.labels ?? []).some((l) => (typeof l === 'string' ? l : l.name) === LABEL) ||
          (i.body ?? '').includes(marker(pin.sha256))),
    );
    if (open) {
      log(`model review was due ${pin.reviewBy}: reminder already open (#${open.number})`);
      return;
    }
    if (issues.length < 100) break;
  }

  const issue = await github('POST', '/issues', {
    title: `Review the pinned background-removal model: ${pin.model}`,
    labels: [LABEL],
    body: [
      `The pinned background-removal model was due for review on **${pin.reviewBy}**.`,
      '',
      `- Model: ${pin.model}`,
      `- Pinned sha256: \`${pin.sha256}\``,
      `- Review date: ${pin.reviewBy}`,
      '',
      'Check the model and its licence, then move `reviewBy` in `model-pin.json` forward',
      '(and update `sha256` if the weights change) in a pull request. The site keeps',
      'serving whatever the date; closing this issue without moving the date lets the',
      'next daily run open a new reminder.',
      '',
      marker(pin.sha256),
    ].join('\n'),
  });
  log(`model review was due ${pin.reviewBy}: opened reminder #${issue.number}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  try {
    await remind({
      pin: JSON.parse(readFileSync(join(root, 'model-pin.json'), 'utf8')),
      today: new Date().toISOString().slice(0, 10),
      fetch: globalThis.fetch,
      token: process.env.GITHUB_TOKEN,
      repo: process.env.GITHUB_REPOSITORY,
      log: (line) => console.log(line),
    });
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
