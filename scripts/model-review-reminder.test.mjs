import { describe, expect, it } from 'vitest';
import { remind } from './model-review-reminder.mjs';

const pin = { model: 'MODNet (modnet.onnx)', sha256: 'ab'.repeat(32), reviewBy: '2026-12-11' };
const token = ['test', 'token', 'value'].join('-');

// A fake GitHub API: answers the open issues given, records every call.
function fakeGitHub(openIssues = [], { status = 200 } = {}) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method ?? 'GET', headers: init.headers, body: init.body });
    if (status !== 200) return new Response('{"message":"boom"}', { status });
    if ((init.method ?? 'GET') === 'POST') return Response.json({ number: 42 }, { status: 201 });
    return Response.json(openIssues);
  };
  return { fetch, calls };
}

function run(fetch, today, logs = []) {
  return remind({ pin, today, fetch, token, repo: 'save-the-world-org/humanutility', log: (l) => logs.push(l) });
}

describe('model review reminder', () => {
  it('does nothing before the review date and logs the days left', async () => {
    const gh = fakeGitHub();
    const logs = [];
    await run(gh.fetch, '2026-12-01', logs);
    expect(gh.calls).toEqual([]);
    expect(logs).toEqual(['model review due 2026-12-11: 10 days left, no reminder needed']);
  });

  it('opens exactly one labelled issue naming the model, hash and date once due', async () => {
    const gh = fakeGitHub();
    const logs = [];
    await run(gh.fetch, '2026-12-12', logs);
    const posts = gh.calls.filter((c) => c.method === 'POST');
    expect(posts).toHaveLength(1);
    expect(posts[0].url).toBe('https://api.github.com/repos/save-the-world-org/humanutility/issues');
    expect(posts[0].headers.Authorization).toBe(`Bearer ${token}`);
    const issue = JSON.parse(posts[0].body);
    expect(issue.labels).toEqual(['model-review']);
    expect(issue.title).toContain('MODNet (modnet.onnx)');
    expect(issue.body).toContain(pin.sha256);
    expect(issue.body).toContain('2026-12-11');
    expect(issue.body).toContain(`<!-- model-review sha256=${pin.sha256} -->`);
    expect(logs).toEqual(['model review was due 2026-12-11: opened reminder #42']);
  });

  it('opens the reminder on the review date itself', async () => {
    const gh = fakeGitHub();
    await run(gh.fetch, '2026-12-11');
    expect(gh.calls.filter((c) => c.method === 'POST')).toHaveLength(1);
  });

  it.each([
    ['labelled model-review', { number: 7, labels: [{ name: 'model-review' }], body: '' }],
    ['carrying the marker', { number: 7, labels: [], body: `x <!-- model-review sha256=${pin.sha256} -->` }],
  ])('opens no second issue when one %s is open', async (_name, open) => {
    const gh = fakeGitHub([{ number: 3, labels: [], body: 'other' }, open]);
    const logs = [];
    await run(gh.fetch, '2026-12-12', logs);
    expect(gh.calls.filter((c) => c.method === 'POST')).toEqual([]);
    expect(logs).toEqual(['model review was due 2026-12-11: reminder already open (#7)']);
  });

  it('ignores pull requests when looking for an open reminder', async () => {
    const gh = fakeGitHub([{ number: 5, labels: [{ name: 'model-review' }], pull_request: {} }]);
    await run(gh.fetch, '2026-12-12');
    expect(gh.calls.filter((c) => c.method === 'POST')).toHaveLength(1);
  });

  it('finds an open reminder on a later page of open issues', async () => {
    const calls = [];
    const filler = Array.from({ length: 100 }, (_, n) => ({ number: n + 100, labels: [], body: '' }));
    const fetch = async (url, init = {}) => {
      calls.push({ url: String(url), method: init.method ?? 'GET' });
      return Response.json(String(url).includes('page=2') ? [{ number: 7, labels: [{ name: 'model-review' }] }] : filler);
    };
    const logs = [];
    await run(fetch, '2026-12-12', logs);
    expect(calls.map((c) => c.method)).toEqual(['GET', 'GET']);
    expect(logs).toEqual(['model review was due 2026-12-11: reminder already open (#7)']);
  });

  it('fails on a GitHub API error without putting the token in the message', async () => {
    const gh = fakeGitHub([], { status: 403 });
    const err = await run(gh.fetch, '2026-12-12').catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err.message).toContain('403');
    expect(err.message).not.toContain(token);
  });

  it('refuses to run when due without a token or repository', async () => {
    const gh = fakeGitHub();
    const err = await remind({ pin, today: '2026-12-12', fetch: gh.fetch, token: '', repo: '', log: () => {} }).catch(
      (e) => e,
    );
    expect(err.message).toMatch(/GITHUB_TOKEN and GITHUB_REPOSITORY/);
    expect(gh.calls).toEqual([]);
  });

  it('rejects a review date that is not YYYY-MM-DD', async () => {
    const err = await remind({ pin: { ...pin, reviewBy: 'soon' }, today: '2026-12-12', fetch: fakeGitHub().fetch, log: () => {} }).catch(
      (e) => e,
    );
    expect(err.message).toMatch(/reviewBy/);
  });
});
