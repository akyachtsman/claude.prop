// Keeps the locked count on a branch of its own, through GitHub's API. GitHub refuses a save whose
// `sha` is not the stored copy's, so two writers cannot overwrite each other.
const BRANCH = 'review-count';
const FILE = 'count.json';

export function githubStore({ repo, token, api = 'https://api.github.com', fetch = globalThis.fetch }) {
  async function call(method, path, body, missingIsFine = false) {
    const res = await fetch(`${api}/repos/${repo}/${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' },
      body: body && JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(30_000),
    });
    if (missingIsFine && res.status === 404) return null;
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    return res.json();
  }
  return {
    async load() {
      const file = await call('GET', `contents/${FILE}?ref=${BRANCH}`, undefined, true);
      return file && { text: Buffer.from(file.content, 'base64').toString('utf8'), tag: file.sha };
    },
    // Fails when the branch is already there.
    async create(text) {
      const tree = await call('POST', 'git/trees', { tree: [{ path: FILE, mode: '100644', type: 'blob', content: text }] });
      const commit = await call('POST', 'git/commits', { message: 'Start the count', tree: tree.sha, parents: [] });
      await call('POST', 'git/refs', { ref: `refs/heads/${BRANCH}`, sha: commit.sha });
    },
    async save(text, tag) {
      const done = await call('PUT', `contents/${FILE}`, {
        message: 'Update the count', branch: BRANCH, sha: tag, content: Buffer.from(text).toString('base64'),
      });
      return done.content.sha;
    },
  };
}
