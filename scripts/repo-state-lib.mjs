// Pure formatting/threshold logic for the repo-state report (scripts/repo-state.mjs).
// Kept side-effect free so it can be unit tested (see scripts/repo-state.test.js) without
// touching git. All git I/O lives in the CLI wrapper.
//
// Why this exists: on 2026-08-06 CURRENT.md was rewritten 22 times in one day from 3
// different branches, twice one minute apart with contradictory claims about where
// `main` was. Nothing reported worktree count or branch position live, so every agent
// hand-transcribed a fact from its own stale view instead. This module is the source of
// truth those facts should come from — see docs/ai/golden_rules.md.

export const WORKTREE_BUDGET = 6
export const UNMERGED_BRANCH_BUDGET = 8

// The branches deploy actually watches (dev → the dev tier, main → prod). When one of
// these is checked out anywhere but the primary checkout, "git switch dev" refuses
// everywhere else — worth a line before anyone hits that wall (2026-08-09 incident).
export const FLOW_BRANCHES = ['dev', 'main']

const shortSha = (sha) => (sha ? sha.slice(0, 8) : '?')
const lastPathSegment = (p) => p.split('/').filter(Boolean).pop() || p

// Branches that are never meant to reach dev and would otherwise drown the report in
// noise that isn't actionable — dependabot PRs, the legacy cPanel artifact branches,
// and personal scratch branches.
export const NOISE_BRANCH_PATTERNS = [/^dependabot\//, /^cpanel-/, /^emily/]

export const isNoiseBranch = (name) => NOISE_BRANCH_PATTERNS.some((re) => re.test(name))

// The fold branch is the ONE kind of branch that legitimately writes CURRENT.md: CI's
// `land` job cannot push to protected `dev` (GH006, since 2026-09-29), so the hand fold
// through a PR is the writer of record for CURRENT.md. check-agent-docs.mjs exempts
// these names from its "CURRENT.md differs from origin/dev" rule. A detached HEAD (what
// CI checks) has no name, so it stays under the rule.
export const FOLD_BRANCH_PATTERN = /^(chore\/fold-notes-|land\/)/

export const isFoldBranch = (name) => typeof name === 'string' && FOLD_BRANCH_PATTERN.test(name)

// A hand-fold branch (chore/fold-notes-*) IS the thing that empties docs/ai/sessions/, so
// it must not have to leave a note of its own: that note would sit on dev, and the
// pre-push gate refuses every push from a dev checkout while the directory is not empty
// -- and CI's land job cannot push to protected dev, so nothing folds it until the next
// hand fold (2026-10-01: SHOW-LAPTOP's tag push refused by chore-fold-notes-after-686.md).
// land/* branches carry real notes and keep needing one.
export const FOLD_NOTES_BRANCH_PATTERN = /^chore\/fold-notes-/

export const isFoldNotesBranch = (name) => typeof name === 'string' && FOLD_NOTES_BRANCH_PATTERN.test(name)

// `vitest run` (one-shot, exits when done) must NOT count as "live" -- caught during
// development of this module: it briefly still exists during its own exit/report
// phase, long enough for a concurrent repo-state call to misidentify a one-off test
// run as a persistent dev server (it did, on the very first real invocation).
// `vite build` is likewise one-shot. Only the actual long-running forms count.
export const isLiveProcessCmdline = (cmdline) => (
  /src\/index\.js/.test(cmdline) ||
  (/(^|[/\s])vite(\s|$)/.test(cmdline) && !/\bvite\s+build\b/.test(cmdline)) ||
  (/\bvitest\b/.test(cmdline) && !/\bvitest\s+run\b/.test(cmdline))
)

// One verdict per worktree, in priority order. This is the derived replacement for
// CURRENT.md's old hand-written "Trees" line (":5173 = X, :5174 = Y") — cut twice by
// the file's own line budget, and already wrong the second time (stale port mapping)
// before it was cut. live/dirty/mergedIntoDev/hasUpstream are gathered by repo-state.mjs
// (git + /proc I/O); this function only orders the facts into one label.
export const classifyWorktree = (wt) => {
  if (wt.prunable) return 'GONE'
  if (wt.live) return 'LIVE'
  if (!wt.detached && wt.branch && !wt.hasUpstream && !wt.mergedIntoDev) return 'UNPUSHED'
  if (!wt.detached && !wt.mergedIntoDev) return 'UNMERGED'
  return 'STALE'
}

// A worktree repo-state --sweep is allowed to `git worktree remove` on its own,
// without --force and without asking. Deliberately conservative: anything live, dirty,
// or with real unmerged work is left for a human. GONE (prunable) needs no further
// check — there is no working tree left to examine.
export const isSweepSafe = (wt) => {
  if (wt.prunable) return true
  return !wt.live && !wt.dirty && Boolean(wt.mergedIntoDev)
}

// state shape (all fields optional/best-effort — git failures should degrade, not throw):
// {
//   currentBranch, currentPath,
//   primaryPath,                          // the main checkout (first entry of `git worktree list`)
//   dev: { commit, aheadOfMain, behindMain },
//   main: { commit },
//   promotionPlan: { type },              // from getProductionPromotionPlan
//   currentBranchBehindDev,               // number|null
//   headBehindDev,                        // number|null — detached or on dev, HEAD behind origin/dev
//   currentUpstreamGone,                  // boolean — upstream configured but deleted on the remote
//   worktrees: [{ path, head, branch, prunable, detached,
//                 behindOrigin, aheadOfOrigin,   // vs origin/<branch>; null when no such ref
//                 upstreamGone, headInOriginDev }],
//   unmergedBranches: [{ name, aheadOfDev }]
// }

export const formatStateReport = (state) => {
  const lines = ['  di.iiii repo state']

  const branchLine = state.currentBranchBehindDev
    ? `  on ${state.currentBranch} (${state.currentBranchBehindDev} behind origin/dev)`
    : `  on ${state.currentBranch}`
  lines.push(branchLine)

  if (state.promotionPlan) {
    const planText = {
      noop: 'main matches dev — nothing to promote',
      'fast-forward': 'dev is ahead of main — a promotion would fast-forward',
      'abort-main-ahead': 'main has commits dev does not — promotion would refuse',
      merge: 'main and dev have diverged — promotion would need a merge'
    }[state.promotionPlan.type] || state.promotionPlan.type
    lines.push(`  ${planText}`)
  }

  // Who holds dev/main — the fact `git switch dev` refuses on. Flow branches only;
  // one line per feature branch would blow the report's budget for no decision.
  for (const wt of state.worktrees ?? []) {
    if (!wt.branch || !FLOW_BRANCHES.includes(wt.branch)) continue
    if (state.primaryPath && wt.path === state.primaryPath) continue
    lines.push(`  ${wt.branch} is held by ${wt.path}`)
  }

  const worktreeCount = state.worktrees?.length ?? 0
  const unmergedCount = state.unmergedBranches?.length ?? 0
  lines.push(`  ${worktreeCount} worktrees, ${unmergedCount} branches unmerged into dev`)

  return lines.join('\n')
}

// For the SessionStart hook — must stay short (a wall of text nobody reads is the same
// as no report) and must never block or touch the network. Counts, then only the two
// facts worth a glance before fanning out: what's LIVE (so nothing gets torn down or
// duplicated under it) and what's UNPUSHED (single point of failure if this disk dies).
export const formatBriefReport = (state) => {
  const worktrees = state.worktrees ?? []
  const lines = [`di.iiii: ${worktrees.length} worktrees, ${(state.unmergedBranches ?? []).length} unmerged branches`]

  for (const wt of worktrees) {
    if (!wt.live) continue
    const ports = wt.ports?.length ? ` :${wt.ports.join(' :')}` : ''
    lines.push(`  LIVE      ${wt.branch || '(detached)'}${ports}  ${wt.path}`)
  }
  for (const wt of worktrees) {
    if (classifyWorktree(wt) !== 'UNPUSHED') continue
    lines.push(`  UNPUSHED  ${wt.branch} — no remote, exists only on this disk`)
  }

  return lines.join('\n')
}

export const collectStateWarnings = (state, thresholds = {}) => {
  const worktreeBudget = thresholds.worktreeBudget ?? WORKTREE_BUDGET
  const unmergedBranchBudget = thresholds.unmergedBranchBudget ?? UNMERGED_BRANCH_BUDGET
  const warnings = []

  if (state.currentBranchBehindDev) {
    warnings.push(`current branch "${state.currentBranch}" is ${state.currentBranchBehindDev} commits behind origin/dev`)
  }

  // The two shapes of the 2026-08-10 incident: the main checkout served a merged
  // feature branch 115 commits behind origin/dev for two days, and nothing said so.
  if (state.headBehindDev) {
    warnings.push(`this checkout (${state.currentBranch}) is ${state.headBehindDev} commits behind origin/dev — stale viewing surface; git fetch && git checkout --detach origin/dev`)
  }

  if (state.currentUpstreamGone) {
    warnings.push(`current branch "${state.currentBranch}" tracks an upstream that is gone (merged and deleted?) — park this checkout: git fetch && git checkout --detach origin/dev`)
  }

  const worktrees = state.worktrees ?? []

  // 2026-08-09: the primary checkout sat detached, `git switch dev` refused with
  // "'dev' is already used by worktree at .../di.iiii-algomerge", and nothing here
  // said so. Name the holder in the same breath as the refusal it causes.
  const primary = worktrees.find((w) => state.primaryPath && w.path === state.primaryPath)
  if (primary?.detached) {
    for (const flow of FLOW_BRANCHES) {
      const holder = worktrees.find((w) => w.branch === flow && w.path !== primary.path)
      if (!holder) continue
      warnings.push(`primary checkout ${primary.path} is detached and cannot take ${flow} — ${flow} is held by ${holder.path} (git switch ${flow} would refuse)`)
    }
  }

  // A held branch trailing its own origin ref means its name lies: "dev" in that
  // worktree is not origin/dev (the holder above was 10 behind during the incident).
  // Behind-only — ahead of origin is just unpushed work, already reported elsewhere.
  for (const wt of worktrees) {
    if (!wt.branch || !wt.behindOrigin) continue
    const ahead = wt.aheadOfOrigin ? `, ${wt.aheadOfOrigin} ahead` : ''
    warnings.push(`${lastPathSegment(wt.path)} holds ${wt.branch} at ${shortSha(wt.head)} — ${wt.behindOrigin} behind origin/${wt.branch}${ahead}`)
  }

  if (worktrees.length > worktreeBudget) {
    warnings.push(`${worktrees.length} worktrees exceeds the budget of ${worktreeBudget}`)
  }

  const prunable = worktrees.filter((w) => w.prunable)
  if (prunable.length) {
    warnings.push(`${prunable.length} worktree(s) prunable (directory gone): ${prunable.map((w) => w.path).join(', ')}`)
  }

  const detached = worktrees.filter((w) => w.detached)
  if (detached.length) {
    warnings.push(`${detached.length} worktree(s) detached: ${detached.map((w) => w.path).join(', ')}`)
  }

  const unmerged = state.unmergedBranches ?? []
  if (unmerged.length > unmergedBranchBudget) {
    warnings.push(`${unmerged.length} branches unmerged into dev exceeds the budget of ${unmergedBranchBudget}`)
  }

  if (state.promotionPlan?.type === 'fast-forward') {
    warnings.push('dev is ahead of main and would fast-forward on promotion — finished work may not be live')
  }

  return warnings
}

// Hints, not actions — repo-state stays read-only and --sweep keeps its stricter
// gate. A worktree looks finished when its branch's HEAD is contained in origin/dev,
// or when its remote ref is gone: a squash-merged PR leaves a tip that is NOT an
// ancestor of dev, so remote-ref-gone is the signal ancestry alone would miss.
// Detached worktrees are exempt — parking detached at origin/dev is this tool's
// own advice, not a sign of abandonment. So are dirty/live trees (in use), the
// primary checkout, and the worktree the report runs from.
export const collectFinishedHints = (state) => {
  const hints = []
  for (const wt of state.worktrees ?? []) {
    if (!wt.branch || wt.prunable || wt.dirty || wt.live) continue
    if (wt.path === state.primaryPath || wt.path === state.currentPath) continue
    const reasons = []
    if (wt.headInOriginDev) reasons.push('branch merged')
    if (wt.upstreamGone) reasons.push('remote ref gone')
    if (reasons.length) hints.push(`finished? ${wt.path} (${reasons.join(' / ')})`)
  }
  return hints
}

// What counts as "the recap happened" for the CURRENT.md freshness gate (N885,
// 2026-10-20). CURRENT.md is written only by `npm run land` at merge time, and a
// branch must not touch it -- so a branch's own session note IS its recap. Counting
// only CURRENT.md made the gate unsatisfiable from every branch whenever dev's
// last fold was older than the grace (10-19: 107 notes waiting, every push refused).
export const CURRENT_MD_RECAP_PATHSPECS = ['CURRENT.md', 'docs/ai/sessions/*.md', ':(exclude)docs/ai/sessions/README.md']

// The branch the session-note guard must judge. Locally that is the checked-out branch.
// CI checks out a DETACHED merge commit on pull_request, so 
// is empty there and the guard used to return nothing -- it never fired (measured
// 2026-11-04: 243 notes on dev, 205 on main). On a pull request the branch is the PR head
// (GITHUB_HEAD_REF, the branch whose notes are being proposed); on a push it is the pushed
// ref (GITHUB_REF_NAME). A merge-queue run (gh-readonly-queue/...) repeats a PR already
// checked, so it is skipped. Null = nothing to attribute (a truly local detached HEAD).
export const resolveGuardBranch = (gitBranch, env = {}) => {
  if (gitBranch) return gitBranch
  if (env.GITHUB_EVENT_NAME === 'merge_group') return null
  if (env.GITHUB_HEAD_REF) return env.GITHUB_HEAD_REF
  if (env.GITHUB_REF && env.GITHUB_REF.startsWith('refs/heads/')) {
    const name = env.GITHUB_REF.slice('refs/heads/'.length)
    return name.startsWith('gh-readonly-queue/') ? null : name
  }
  return null
}

// On dev/main the sessions directory must be empty (`npm run land` empties it). 242 notes
// were already there on 2026-11-04 (docs/ai/sessions-baseline.txt, never deleted by this
// guard -- the owner decides), so only a note NOT in that baseline is an error: the guard
// stops new ones without failing every build for the old ones.
export const unlandedNoteErrors = (branch, sessionFiles, baseline = []) => {
  if (branch !== 'dev' && branch !== 'main') return []
  const known = new Set(baseline)
  const fresh = sessionFiles.filter((name) => !known.has(name))
  return fresh.length
    ? [`docs/ai/sessions/ is not empty on "${branch}" (new, not in docs/ai/sessions-baseline.txt: ${fresh.join(', ')}) — run \`npm run land\` before pushing.`]
    : []
}
