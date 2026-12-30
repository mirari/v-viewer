// @vitest-environment node
import { expect, it, vi } from 'vitest'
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
  const checks = [
    'check (22)',
    'check (24)',
    'Analyze (javascript-typescript)',
    'Analyze (actions)',
  ].map((name) => ({
    name,
    conclusion: 'success' as string | null,
    app: { slug: 'github-actions' },
  }))
  const before = [{ ghsa_id: 'advisory' }]
  const after: typeof before = []
  const wait = vi.fn(async (_ms: number) => {})
  const verify = () =>
    eligiblePullRequest(
      run,
      'owner/repo',
      (path: string) => {
        if (path.endsWith('/pulls/1')) return pr
        if (path.endsWith('/commits/head')) return head
        if (path.endsWith('/check-runs'))
          return { total_count: checks.length, check_runs: checks }
        if (path.endsWith('%408.3.4')) return before
        if (path.endsWith('%408.3.7')) return after
        if (path.endsWith('node-forge%401.4.4')) return before
        if (path.endsWith('node-forge%401.5.0')) return after
        throw new Error(`Unexpected request: ${path}`)
      },
      wait,
    )
  return { run, pr, head, checks, before, after, verify, wait }
}

it('accepts a signed security patch only when the new version is clean', async () => {
  const { verify, before, after } = scenario()
  expect(await verify()).toBe(1)
  after.push(before[0])
  expect(await verify()).toBeUndefined()
  after.pop()
  before.pop()
  expect(await verify()).toBeUndefined()
})

it('also accepts lockfile-only security patches', async () => {
  const { verify, pr, head } = scenario()
  pr.changed_files = 1
  head.files = [{ status: 'modified', filename: 'pnpm-lock.yaml' }]
  expect(await verify()).toBe(1)
})

function indirectUpdate() {
  const s = scenario()
  s.pr.changed_files = 1
  s.head.files = [{ status: 'modified', filename: 'pnpm-lock.yaml' }]
  s.head.commit.message = `Bumps [node-forge](https://github.com/digitalbazaar/forge) from 1.4.4 to 1.5.0.

---
updated-dependencies:
- dependency-name: node-forge
  dependency-version: 1.5.0
  dependency-type: indirect
...`
  const codeql = {
    name: 'CodeQL',
    app: { slug: 'github-advanced-security', id: 57789 },
    conclusion: 'neutral',
    output: {
      title: '2 configurations not found',
      summary: '`/language:actions` and `/language:javascript-typescript`',
    },
  }
  s.checks.splice(-2, 2, codeql)
  return { ...s, codeql }
}

it('accepts an indirect lock-only minor with missing default scans only if it fixes advisories', async () => {
  const { verify, before, after, wait } = indirectUpdate()
  expect(await verify()).toBe(1)
  expect(wait).toHaveBeenCalledTimes(1)
  after.push(before[0])
  expect(await verify()).toBeUndefined()
  after.pop()
  before.pop()
  expect(await verify()).toBeUndefined()
})

it('rejects unsafe or ambiguous minor bumps even with green checks', async () => {
  for (const [from, to] of [
    ['indirect', 'direct:development'],
    ['dependency-name: node-forge', 'dependency-name: other'],
    ['dependency-version: 1.5.0', 'dependency-version: 1.5.1'],
    ['...', '- dependency-name: other\n...'],
    ['updated-dependencies:', 'missing:'],
    ['1.4.4', '1.6.0'],
    ['1.5.0', '2.0.0'],
    ['1.', '0.'],
    ['node-forge', 'vue2-min'],
  ]) {
    const { head, codeql, verify } = indirectUpdate()
    codeql.conclusion = 'success'
    head.commit.message = head.commit.message.replaceAll(from, to)
    expect(await verify()).toBeUndefined()
  }
})

it('never treats other neutral checks or missing scans on manifest edits as success', async () => {
  for (const change of [
    { app: { slug: 'github-actions', id: 15368 } },
    { app: { slug: 'github-advanced-security', id: 1 } },
    { name: 'check (22)' },
    { output: { title: '2 configurations not found', summary: 'other' } },
    { output: { title: 'Analysis incomplete' } },
    { conclusion: 'failure' },
  ]) {
    const { codeql, verify } = indirectUpdate()
    Object.assign(codeql, change)
    expect(await verify()).toBeUndefined()
  }
  const { checks, verify } = scenario()
  checks.push(indirectUpdate().codeql)
  expect(await verify()).toBeUndefined()
})

it('still requires the expected lockfile and successful CI for indirect updates', async () => {
  const { head, checks, verify } = indirectUpdate()
  checks[0].conclusion = 'failure'
  expect(await verify()).toBeUndefined()
  checks[0].conclusion = 'success'
  head.files[0].filename = 'package.json'
  expect(await verify()).toBeUndefined()
})

it('leaves direct non-patch versions and compatibility aliases for review', async () => {
  for (const target of ['8.4.0', '9.0.0', '8.3.3', '8.3.7-beta.1', '8.3.4']) {
    const { head, verify } = scenario()
    head.commit.message = head.commit.message.replace('8.3.7', target)
    expect(await verify()).toBeUndefined()
  }
  const { head, verify } = scenario()
  head.commit.message = head.commit.message.replace('[vite]', '[vue]')
  head.files[0].patch = head.files[0].patch!.replaceAll('vite', 'vue')
  expect(await verify()).toBeUndefined()
})

it('rejects stale or untrusted updates and failed or missing checks', async () => {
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
      checks.shift()
    },
  ]
  for (const modify of cases) {
    const s = scenario()
    modify(s)
    expect(await s.verify()).toBeUndefined()
  }
})

it('waits for CodeQL to appear and finish before accepting a patch', async () => {
  const { verify, pr, checks, wait } = scenario()
  const scan = checks.pop()!
  // Initially green: a late CodeQL check has not been registered yet.
  wait
    .mockImplementationOnce(async () => {
      pr.mergeable_state = 'unstable'
      scan.conclusion = null
      checks.push(scan)
    })
    .mockImplementationOnce(async () => {
      pr.mergeable_state = 'clean'
      scan.conclusion = 'success'
    })
  expect(await verify()).toBe(1)
  expect(wait).toHaveBeenCalledTimes(2)
})

it('stops waiting if the head, base or check outcome changes', async () => {
  for (const change of ['head', 'base', 'failure', 'cancelled', 'skipped']) {
    const { verify, pr, checks, wait } = scenario()
    const scan = checks.at(-1)!
    scan.conclusion = null
    wait.mockImplementationOnce(async () => {
      if (change === 'head' || change === 'base') pr[change].sha = 'new'
      else scan.conclusion = change
    })
    expect(await verify()).toBeUndefined()
    expect(wait).toHaveBeenCalledTimes(1)
  }
})

it('rechecks a green CI run without inventing checks GitHub never attached', async () => {
  const { verify, checks, wait } = scenario()
  checks.splice(-2)
  expect(await verify()).toBe(1)
  expect(wait).toHaveBeenCalledTimes(1)
})

it('leaves a pending CodeQL check for review after a bounded wait', async () => {
  const { verify, checks, wait } = scenario()
  checks.at(-1)!.conclusion = null
  expect(await verify()).toBeUndefined()
  expect(wait).toHaveBeenCalledTimes(20)
  expect(wait).toHaveBeenCalledWith(30_000)
})
