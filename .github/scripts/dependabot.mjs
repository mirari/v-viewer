import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'

const bot = 'dependabot[bot]'
const required = ['check (22)', 'check (24)']

// Read the signed commit, not the editable PR title or release notes.
function securityCandidate(commit, files) {
  const bump = commit.message.match(
    /^Bumps \[([@\w./-]+)\]\([^\n]+\) from (\d+\.\d+)\.(\d+) to \2\.(\d+)\.$/m,
  )
  if (!bump || Number(bump[4]) <= Number(bump[3])) return
  const [, name, minor, before, after] = bump
  if (/^(vue|vue2|vue3)$|-min$/.test(name)) return

  const oldVersion = `${minor}.${before}`
  const newVersion = `${minor}.${after}`
  const lock = 'pnpm-lock.yaml'
  if (!files.some((file) => file.filename === lock)) return
  for (const file of files) {
    if (file.status !== 'modified') return
    if (file.filename === lock) continue
    if (file.filename !== 'package.json' || !file.patch) return
    const changes = file.patch.split('\n').filter((line) => /^[+-]/.test(line))
    const value = (line) => line.slice(1).trim().replace(/,$/, '')
    if (
      changes.length !== 2 ||
      file.changes !== 2 ||
      value(changes[0]) !== `"${name}": "${oldVersion}"` ||
      value(changes[1]) !== `"${name}": "${newVersion}"`
    )
      return
  }
  return { name, oldVersion, newVersion }
}

function verifiedSecurityPatch(head, changedFiles, get) {
  const { author, committer, commit, files } = get(head)
  if (
    author?.login !== bot ||
    committer?.login !== 'web-flow' ||
    !commit.verification.verified ||
    !files.length ||
    files.length !== changedFiles
  )
    return
  const update = securityCandidate(commit, files)
  if (!update) return

  // Match public GitHub advisories without a PAT or private alert access.
  const affected = (version) =>
    get(
      `advisories?ecosystem=npm&affects=${encodeURIComponent(`${update.name}@${version}`)}`,
    ).length
  return affected(update.oldVersion) > 0 && affected(update.newVersion) === 0
}

// CodeQL and external checks can finish after the CI workflow_run event.
export async function eligiblePullRequest(run, repo, get, wait = delay) {
  if (run.actor.login !== bot || run.pull_requests.length !== 1) return
  const { number, base } = run.pull_requests[0]
  const root = `repos/${repo}`
  const head = `${root}/commits/${run.head_sha}`
  for (let attempt = 0; attempt <= 20; attempt++) {
    if (attempt) await wait(30_000)
    const pr = get(`${root}/pulls/${number}`)
    if (
      pr.user.login !== bot ||
      pr.head.repo?.full_name !== repo ||
      pr.head.sha !== run.head_sha ||
      pr.base.ref !== 'master' ||
      base.ref !== 'master' ||
      pr.base.sha !== base.sha ||
      pr.state !== 'open' ||
      pr.draft ||
      !['clean', 'unknown', 'unstable'].includes(pr.mergeable_state) ||
      pr.commits !== 1
    )
      return

    const { total_count, check_runs } = get(`${head}/check-runs`)
    if (
      total_count !== check_runs.length ||
      check_runs.some(
        (check) => check.conclusion !== null && check.conclusion !== 'success',
      )
    )
      return
    // Let late checks register even if the first read is green. GitHub does
    // not attach the same CodeQL jobs to every PR as it does to setup scans.
    if (
      attempt === 0 ||
      pr.mergeable_state !== 'clean' ||
      check_runs.some((check) => check.conclusion === null) ||
      !required.every((name) =>
        check_runs.some(
          (check) =>
            check.name === name && check.app?.slug === 'github-actions',
        ),
      )
    )
      continue
    if (verifiedSecurityPatch(head, pr.changed_files, get)) return number
    return
  }
  console.log('Checks did not clear in time. Leaving for manual review.')
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const { GITHUB_EVENT_PATH, GITHUB_REPOSITORY, GITHUB_OUTPUT } = process.env
  const { workflow_run } = JSON.parse(readFileSync(GITHUB_EVENT_PATH, 'utf8'))
  const number = await eligiblePullRequest(
    workflow_run,
    GITHUB_REPOSITORY,
    (path) =>
      JSON.parse(execFileSync('gh', ['api', path], { encoding: 'utf8' })),
  )
  if (number) appendFileSync(GITHUB_OUTPUT, `number=${number}\n`)
  else console.log('Not an eligible security patch. Leaving for manual review.')
}
