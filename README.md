# zooclaw-docs

Public developer documentation for ZooWork Managed Agents.

```bash
pnpm install
pnpm dev        # http://localhost:5175/docs/
pnpm build
```

## Deployment

The site is served from **https://zoowork.ai/docs** by an assets-only Cloudflare
Worker named `zooclaw-docs` — no Worker code runs, every request is answered from
the static build.

Because it lives on a path rather than its own host, two settings in
`docs/.vitepress/config.mts` have to agree with `wrangler.jsonc`:

- `base: '/docs/'` puts the prefix on every generated URL.
- `outDir: '../dist/docs'` mirrors that prefix in the build output, so the asset
  tree matches the public URL space and Cloudflare needs no path rewriting.

Change one and you must change the other, or the site will 404 on its own assets.

`pnpm build` copies the root `_redirects` file into `dist/`, the Worker's static asset root.
Use it for retired documentation URLs. Redirects are applied by Cloudflare and the local
`pnpm preview:worker` runtime; the VitePress preview does not apply them.

Every push to `main` deploys through the `Deploy` GitHub Actions workflow
(`.github/workflows/deploy.yml`). It builds the site and runs `wrangler deploy` with the
organization secret `CLOUDFLARE_WORKER_DEPLOY_TOKEN` (the account ID comes from
`wrangler.jsonc`; this repository is public, so the org-wide `CLOUDFLARE_ACCOUNT_ID` secret is not visible to it). To
redeploy the current `main`, run the workflow manually from the Actions tab.

To deploy by hand from a machine with Cloudflare access:

```bash
pnpm run deploy   # NOT `pnpm deploy` — that is a built-in pnpm command
```

Local preview against the real runtime, including path routing and 404 handling:

```bash
pnpm build && pnpm preview:worker   # http://localhost:8787/docs/
```

## What belongs here

This site is written for **external developers** building products on ZooWork:
the TypeScript SDK, the `/service/v1` gateway, and an API key. It is not the
internal operations manual.

Document what works today. There is no standalone list of unavailable features: when a
limit changes how a reader uses a documented feature, state it on that feature's page.

## Rules

### Documentation images

Upload final public images through the company [asset uploader](https://assets.yesy.site)
or its `POST https://assets.yesy.site/api/upload` endpoint (multipart field `file`).
The [upload API docs](https://assets.yesy.site/docs) describe the response; use the returned
`data.url` in both language pages, with descriptive alt text and a link to the full-size image.
Keep internal drafts and generation notes out of uploads. After updating English copy,
refresh the Chinese page's `source_hash` and review the generated AI docs.

### Content and validation

- **Use the Platform entry flow.** New readers get a key at `platform.zoowork.ai`,
  add funds, and make their first request. SDK examples use the default API address;
  curl configures the address once in Authentication. Keep environment-specific setup
  out of the public guides.
- **Match snippets to implemented SDK methods.** For supported API operations, use
  TypeScript, Python, and curl code groups with the same operation. If an SDK method
  or required typed parameter is absent, use curl for that operation and track the
  gap in the corresponding SDK repository's issue. Do not invent SDK methods.
- **Keep evidence in the internal audit.** Check capability claims against the public
  API and runtime, and record live-test coverage and outstanding checks separately
  from published pages. Public guides describe behavior, prerequisites, and actual
  availability limits; do not publish code-review labels, test logs, or editorial notes.
  Removing an internal verification note does not upgrade a capability's validation status.
- **Bilingual.** English under `docs/en/` is the authored source; `docs/zh/` carries
  `source` + `source_hash` frontmatter pointing at the English revision it tracks.
- **No roadmap.** Do not describe planned or absent capabilities, and do not write
  future-tense promises in a guide.
- **Review the AI output after every documentation change.** Run `pnpm build`, then
  read `dist/docs/llms.txt` and the affected section of `dist/docs/llms-full.txt`.
  Also open the affected `dist/docs/**/*.md` files and follow their internal links.
  `scripts/check-ai-docs.mjs` catches structural drift and broken links, but it cannot
  decide whether the generated summary is accurate or whether an important caveat was
  lost. A documentation change is not finished until both the human page and its AI
  representation have been reviewed and updated together.
