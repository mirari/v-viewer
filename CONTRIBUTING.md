# Development

Use Node 24 and pnpm 11.25.0. Work directly in the repository. Development and releases use master.

Read [AGENTS.md](./AGENTS.md) for collaboration rules and the [Issue fixing workflow](./.github/ISSUE_FIXING.md) when investigating a reported problem.

```sh
pnpm install
pnpm dev
pnpm check
```

- packages/core: framework-independent Viewer.js lifecycle and temporary galleries.
- packages/vue2: Vue 2 plugin, component and directive.
- packages/vue3: local component, directive and useViewer.
- docs: Chinese and English VitePress documentation, local examples and sandboxed playground.
- dist/vue2 and dist/vue3: generated publishable packages.

Keep both Vue versions and both documentation languages in sync. Runtime changes need lifecycle regression tests. pnpm check validates formatting, types, tests, package builds, SSR import, ES5 syntax, ESM/CommonJS declarations, packed content and documentation.

Run browser checks separately:

```sh
pnpm exec playwright install chromium
pnpm test:docs
```

The suite builds the docs and starts a preview server on port 5191. It covers Vue 2 and Vue 3 examples, reactive options, gallery cleanup, playground editing and errors, and English mobile layout. Set `DOCS_BASE=/v-viewer/` to check the GitHub Pages deployment path. Use `--with-deps` when installing Chromium on Linux CI.

Failed tests retain screenshots and traces in `test-results/docs/`. With `CI=true`, the HTML report is written to `playwright-report/docs/`; open it with `pnpm exec playwright show-report playwright-report/docs`. CI, release validation and Pages upload diagnostics even after test failures and retain them for 14 days.

# Releases

Use Conventional Commits. commit-and-tag-version creates the version bump, changelog, release commit and annotated tag. Legacy commits are excluded using release.config.json; historical changelogs remain available in Git.

```sh
pnpm release vue2 --first-release --dry-run
pnpm release vue2 --first-release
pnpm release vue3 --first-release
# Later releases:
pnpm release vue3 patch
# Review the commit and tags before pushing:
git push --follow-tags origin master
```

Pushing vue2-v* or vue3-v* triggers CI, npm publishing and a GitHub Release. Stable Vue 2 uses legacy; Vue 3 uses latest; prereleases use vue2-beta or vue3-beta. CI publishes the exact tarball it validated. Configure npm Trusted Publishing for mirari/v-viewer, release.yml, environment npm before the first publication. Credentials must not be added to this repository.

Only stable Vue 3 releases are marked as the latest GitHub Release. Vue 2 releases and prereleases do not replace it.

Dependabot remains configured for security updates. Vue major-version upgrades require manual review, and the minimum-version test aliases must stay pinned to the documented compatibility baseline. Dependency updates must include the pnpm lockfile and pass the same checks as other changes.

After CI, the Dependabot workflow verifies a single signed bot commit against GitHub's public npm advisories. The old version must be affected and the new version must have no known advisories. Patch updates may change the lockfile and the matching exact version in its manifest. A minor update is eligible only for a stable major (1 or higher) when the signed metadata identifies one indirect dependency and only the lockfile changes. Major upgrades, Vue, compatibility aliases, grouped updates and unrecognized changes require manual review.

The workflow rechecks the PR after 30 seconds and waits up to 10 minutes for required CI and late checks. Only a lockfile-only update may proceed when GitHub's CodeQL check reports both default configurations (Actions and JavaScript/TypeScript) missing with a neutral conclusion. Other non-success results, a changed head or base, or a timeout leave the PR for review. The workflow uses the default branch's code and the built-in token, never PR code or a personal token. It squash-merges only the verified head SHA.

VitePress uses a scoped `vitepress>vite` override for Vite 6.4.6, including the [development server security fix](https://github.com/advisories/GHSA-p4f5-76q4-ffq7). Keep this override until VitePress supports a patched version directly; verify documentation development, builds and browser tests when changing it. The library build continues to use Vite 8.

The [Vue 2 template-parser advisory](https://github.com/advisories/GHSA-5j4c-8p2g-v4jx) is accepted for the development and minimum-version test dependencies: they compile repository-authored templates, and no public Vue 2 patch is available. Preserve Vue 2 coverage and revisit the decision if a compatible public fix becomes available.

The documentation workflow builds VitePress and publishes to gh-pages. The production site is https://v-viewer.mirari.cc/ and uses the root base path. Cloudflare Pages serves the generated files from gh-pages without an additional build. Keep the CNAME file and hosting domain configuration aligned.
