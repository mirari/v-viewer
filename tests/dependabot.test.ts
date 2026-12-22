// @vitest-environment node
import { expect, it } from 'vitest'
import { eligiblePullRequest } from '../.github/scripts/dependabot.mjs'

function scenario() {
  const bot = { login: 'dependabot[bot]' }
  const base = { ref: 'master', sha: 'base' }
  const run = {
    actor: bot,
    head_sha: 'head',
    pull_requests: [{ number: 1, base }],
  }
  const pr = {
    user: bot,
    head: { repo: { full_name: 'owner/repo' }, sha: 'head' },
    base: { ...base },
    state: 'open',
    draft: false,
    mergeable_state: 'clean',
    commits: 1,
    changed_files: 2,
  }
  const head = {
    author: bot,
    committer: { login: 'web-flow' },
    commit: {
      verification: { verified: true },
      message:
        'Bumps [vite](https://github.com/vitejs/vite) from 8.3.4 to 8.3.7.',
    },
    files: [
      {
        status: 'modified',
        filename: 'package.json',
        changes: 2,
        patch: '-    "vite": "8.3.4",\n+    "vite": "8.3.7",',
      },
      { status: 'modified', filename: 'pnpm-lock.yaml' },
    ],
  }
  const checks = ['check (22)', 'check (24)'].map((name) => ({
    name,
    conclusion: 'success',
    app: { slug: 'github-actions' },
  }))
  const before = [{ ghsa_id: 'advisory' }]
  const after: typeof before = []
  const verify = () =>
    eligiblePullRequest(run, 'owner/repo', (path: string) => {
      if (path.endsWith('/pulls/1')) return pr
      if (path.endsWith('/commits/head')) return head
      if (path.endsWith('/check-runs'))
        return { total_count: checks.length, check_runs: checks }
      if (path.endsWith('%408.3.4')) return before
      if (path.endsWith('%408.3.7')) return after
      throw new Error(`Unexpected request: ${path}`)
    })
  return { run, pr, head, checks, before, after, verify }
}

it('accepts a signed security patch only when the new version is clean', () => {
  const { verify, before, after } = scenario()
  expect(verify()).toBe(1)
  after.push(before[0])
  expect(verify()).toBeUndefined()
  after.pop()
  before.pop()
  expect(verify()).toBeUndefined()
})

it('also accepts lockfile-only security patches', () => {
  const { verify, pr, head } = scenario()
  pr.changed_files = 1
  head.files = [{ status: 'modified', filename: 'pnpm-lock.yaml' }]
  expect(verify()).toBe(1)
})

it('leaves non-patch versions and compatibility aliases for review', () => {
  for (const target of ['8.4.0', '9.0.0', '8.3.3', '8.3.7-beta.1', '8.3.4']) {
    const { head, verify } = scenario()
    head.commit.message = head.commit.message.replace('8.3.7', target)
    expect(verify()).toBeUndefined()
  }
  const { head, verify } = scenario()
  head.commit.message = head.commit.message.replace('[vite]', '[vue]')
  head.files[0].patch = head.files[0].patch!.replaceAll('vite', 'vue')
  expect(verify()).toBeUndefined()
})

it('rejects stale or untrusted updates and failed or missing checks', () => {
  const cases: ((s: ReturnType<typeof scenario>) => void)[] = [
    ({ pr }) => {
      pr.user = { login: 'other' }
    },
    ({ pr }) => {
      pr.head.repo.full_name = 'fork/repo'
    },
    ({ pr }) => {
      pr.head.sha = 'new'
    },
    ({ pr }) => {
      pr.base.sha = 'new'
    },
    ({ pr }) => {
      pr.commits++
    },
    ({ head }) => {
      head.commit.verification.verified = false
    },
    ({ head }) => {
      head.files[0].filename = '.github/workflows/ci.yml'
    },
    ({ head }) => {
      head.files[0].patch += '\n+    "scripts": {}'
    },
    ({ checks }) => {
      checks[0].conclusion = 'failure'
    },
    ({ checks }) => {
      checks.pop()
    },
  ]
  for (const modify of cases) {
    const s = scenario()
    modify(s)
    expect(s.verify()).toBeUndefined()
  }
})
