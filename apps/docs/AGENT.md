# This Nimbus docs site

> `CLAUDE.md` delegates here. Keep project instructions canonical in this file.

Astro-based docs. The `nimbus-docs` package handles content schemas, sidebar/TOC, MDX→markdown, build hooks, and the `nimbus-docs` CLI. Install dependencies first, then run it as `npx @cloudflare/nimbus-docs <command>`: npx uses the project's installed version. Before an install, npx fetches the latest release instead, which may differ from the site's version and give different results. The scoped name keeps npx from fetching the unrelated `nimbus-docs` package. Everything in `src/` is yours to edit.

## markdoc-md: what this site is

The site is called MDScribe and has two tabs: "Template language", the docs of markdoc-md described here, and "MDScribe", described in the next section.

markdoc-md is the template language for medicine, for humans and agents alike (`packages/markdoc-md`, plus the tags the MDScribe app registers with `defineTag`). The name may change later; until then, write markdoc-md.

**The docs on `main` describe what `main` ships.** Every tag, attribute, diagnostic and example on a page must exist in the code on the same commit. A proposed tag or attribute does not go on `main` ahead of its code: its docs page is written in the proposing thread and lands in the same commit as the implementation. The full target design from the first docs draft is on the branch `docs/markdoc-md-draft`, for proposals to start from. `TODO.md` lists the proposals in flight and the work to ship the site.

**Scope: the language, not the filling engine.** markdoc-md defines what a template declares (values, types, sources, rules) and makes templates easy to fill. It does not say who fills them or how. Fill orders, decision models, language models, prompts and review flows belong to MDScribe and its docs, not here.

## MDScribe: the second part of this site

`src/content/mdscribe/` documents MDScribe for people who host it or write plugins. `core/` holds MDScribe Core and its plugin API, `ui/` the components of `@mdscribe/ui`. It is a collection of its own, routed by `src/pages/mdscribe/[...slug].astro`, and shows as the second tab in the header. Link to its pages as `/mdscribe/…`, and to the template language as `/markdoc-md/…`. Everything above about scope applies to `src/content/markdoc-md/` only: markdoc-md pages do not explain Core, plugins or prompts.

Unlike the markdoc-md pages, these pages also describe an API that is agreed or proposed before it is built. **Every such statement carries a mark**, written with children so the Markdown version keeps it:

- `<Badge variant="success">Built</Badge>`: in the code on this commit.
- `<Badge variant="info">Decided</Badge>`: ekpah agreed; not in the code.
- `<Badge variant="warning">Proposed</Badge>`: open. List it under "MDScribe: open decisions" in `TODO.md`.

Change a mark only when the code landed or ekpah decided. When a trigger, its fields or `PromptPart` change, update `core/context.mdx`, `core/plugins/triggers.mdx` and `core/system-prompt.mdx` in the same commit. `core/system-prompt.mdx` quotes `INSTRUCTIONS`, `valuesTask` and `textsTask` from `packages/core/fill.ts` word for word; copy them again when they change.

`core/` covers Core only. A plugin such as `documents` is a package of its own and has no page there; use it at most as an example.

### Component pages

`@mdscribe/ui` holds components for hosts that build their own pages. Every component that `packages/ui/index.ts` exports has a page under `ui/`, in the shadcn style: `<UiExample name="…" height={…} />`, then `## Usage` with the code a host writes, then `## Props`. When a component or its props change, update its page and example in the same commit.

`<UiExample>` runs the real component. Its example is `src/ui-examples/<name>.tsx`, a default export that works alone, because the Code tab shows the whole file. Examples call no server and no model; where a component needs one, stream or return fixed sample data. The preview is a page of its own (`src/pages/ui-preview/[name].astro`) in a frame, since the design system and this site give the same Tailwind names different values. The texts of the components are German, so the sample data is too.

The previews import `markdoc-md` from its `dist`. Run `bun run --cwd packages/markdoc-md build` once before `bun run dev` or `bun run build` here.

## The running example

Every page uses **one patient**, from the introduction through the last tag page, so readers follow one case. Proposals use him too. Use these names and values; derive anything new from them, and add it here when a page needs a value that isn't listed. Only stress cases (review only) may use other values.

**Story.** A 68-year-old man with known COPD arrives at the emergency department by ambulance on 8 Dec 2026 with three days of worsening dyspnoea and purulent sputum: an acute exacerbation. He is admitted, treated for five days, and discharged on 13 Dec 2026 with his maintenance therapy escalated. The documents are the admission note (Quickstart) and the discharge letter with the COPD assessment.

| Variable | Value | Notes |
| --- | --- | --- |
| `arrival` | ambulance | `info` with `options` ambulance, walk-in, referral |
| `bp_sys` / `bp_dia` | 142 / 86 mmHg | `map` = calc `([bp_sys] + 2 * [bp_dia]) / 3`, round 0 → **105 mmHg** |
| `hr` | 104 /min | FHIR LOINC 8867-4 |
| `rr` | 24 /min | |
| `temp` | 37.9 °C | condition: ≥ 38.0 febrile, ≥ 37.5 subfebrile, else afebrile → **subfebrile** |
| `spo2` | 86 % on room air | condition: < 88 below the COPD target of 88–92 % → controlled oxygen 2 l/min started. LOINC 59408-5 |
| `age` | 68 | |
| `smoking` | former, quit 2022 | `switch` current / former / never |
| `cigs_per_day`, `smoking_years` | 20, 40 | `pack_years` = calc `[cigs_per_day] * [smoking_years] / 20` → **40** |
| `fev1` | 1.25 l (stable, 14 Sep 2026) | predicted `fev1_pred` 2.80 l, `fev1_lln` 2.10 l. LOINC 20150-9, resource `fhir://Observation/spiro-14` |
| `fvc` | 2.40 l | `fvc_pred` 3.65 l, `fvc_lln` 2.85 l |
| `fev1_pct` | calc `[fev1] / [fev1_pred] * 100`, round 0 → **45 %** | condition GOLD grade: ≥ 80 GOLD 1, ≥ 50 GOLD 2, ≥ 30 GOLD 3, else GOLD 4 → **GOLD 3** |
| `fev1_fvc` | calc `[fev1] / [fvc]`, round 2 → **0.52** | LLN 0.66; condition < 0.70 → obstruction confirmed |
| FEV1 history | 12 Sep 2022 1.55 · 19 Sep 2023 1.48 · 10 Sep 2024 1.41 · 16 Sep 2025 1.32 · 14 Sep 2026 1.25 l | about 75 ml lost per year; `fev1_2024`, `fev1_2025`; 2024 was 50 % (GOLD 2) |
| Post-bronchodilator FEV1 | 1.31 l (+60 ml, +5 %) | not significantly reversible |
| CAT items | cough 3, phlegm 4, chest tightness 2, breathlessness 4, activities 3, confidence 1, sleep 2, energy 3 | names `cat_cough`, `cat_phlegm`, `cat_chest`, `cat_breath`, `cat_activity`, `cat_confidence`, `cat_sleep`, `cat_energy`, each 0–5 |
| `cat` | calc, sum of the eight items → **22** | condition ≥ 10 → high symptom burden. Previous (2025): 14. Impact bands: < 10 low, 10–20 medium, 21–30 high, ≥ 31 very high |
| `exac_count`, `exac_hosp` | 2, 1 (last 12 months) | |
| `gold_group` | **E** | `{% condition ["exac_count", "exac_hosp", "cat"] %}` with cases `gte=[2, null, null]` → E, `gte=[null, 1, null]` → E, `gte=[null, null, 10]` → B, default → A. 2025: B (CAT 14, one exacerbation without hospital, `exac_count_2025` 1) |
| `eos` | 340 /µl (14 Sep 2026) | condition ≥ 300 → inhaled corticosteroid recommended; ≥ 100 → consider; else not recommended. LOINC 711-2 |
| `crp` | 48 mg/l on admission, `crp_discharge` 9 mg/l | change −39 mg/l |
| Blood gas, admission on room air | pH 7.36, pCO₂ 49 mmHg, pO₂ 54 mmHg, HCO₃⁻ 27 mmol/l | at discharge on room air: pH 7.39, pCO₂ 46 mmHg, pO₂ 66 mmHg, HCO₃⁻ 27 mmol/l |
| Exacerbations (`list`) | 2 Mar 2026 moderate, outpatient, prednisolone and amoxicillin · 8 Dec 2026 severe, hospitalised | |
| Maintenance therapy | tiotropium (LAMA) Jan 2021–May 2024 · tiotropium/olodaterol 2.5/2.5 µg 2 puffs once daily (LAMA + LABA) May 2024–13 Dec 2026 · beclometasone/formoterol/glycopyrronium 87/5/9 µg (triple) from 13 Dec 2026, 2 puffs twice daily | plus salbutamol 100 µg 1–2 puffs as needed, unchanged; prednisolone 40 mg 8–12 Dec 2026 and amoxicillin/clavulanate during the stay |
| Therapy decision (`pathway`) | on LAMA + LABA, still exacerbating, eosinophils ≥ 100 → escalate to triple therapy | GOLD follow-up algorithm |
| Vaccinations | influenza Oct 2026 · pneumococcal unknown · RSV unknown | the unknowns are what a `checklist` flags |
| Texts (the docs' example `text://` source) | `background`: "Known COPD since 2019, former smoker, quit 2022. Spirometry 14 Sep 2026: FEV1 1.25 l, FVC 2.40 l. Eosinophils 340 /µl. Labs on admission: CRP 48 mg/l." · `admission`: "HR 104/min, RR 24/min, SpO2 86 % on room air, temp 37.9 °C" · `ed-notes`: the ED notes | read with `text://<name>?regex=…`; encode `+` as `%2B`. The docs show markdoc-md only, never how MDScribe implements its sources |
| Citation sources | ED notes `text://ed-notes`, spirometry PDF `documents://spirometry-2026-09.pdf`, guideline `https://goldcopd.org/2025-gold-report/` | any absolute URL is valid. Onset 5 Dec 2026; quote at 0:42–0:47: "for three days now I can hardly breathe and I'm coughing up green phlegm" |
| Second patient (only to contrast) | FEV1 2.10 of 3.20 l → 66 %, GOLD 2; CAT 7; no exacerbations → group A | used on the concepts overview |

Keep the clinical content correct (GOLD 2025 report); if a value would be implausible for this patient, change it here first, then on the pages.

## Proposing or changing a tag

Whenever a thread proposes a new tag, or changes a tag's syntax, attributes, validation or rendering, prepare a **draft** with all of the following before reporting back, even when nothing in `packages/` changes yet. Work in the thread's own checkout; start from the tag's page on `docs/markdoc-md-draft` when it has one. The docs part of the draft is committed only together with the implementation.

1. **Write a short summary for the user**: what the tag does, its syntax, what it changes in existing tags, and the open decisions.
2. **Update the docs page** `src/content/markdoc-md/tags/<name>.mdx`, and every other page the change touches: the table in `tags/index.mdx`, the concept pages (`concepts/tags`, `concepts/filling`, `concepts/values`, …) and other tag pages that show the tag. A new tag gets a new page with a `sidebar.order` next to its group (value tags 1–9, text tags 10–19, view tags 20+).
3. **Follow the tag page structure** of the existing pages, in this order:
   - a main `<Example>` at the top: the **Preview** tab with the rendered result, the **Code** tab with the `markdoc-md` template;
   - `## Usage` with the minimal syntax and what the tag does;
   - `## Examples`, each an `<Example>` with both tabs;
   - `## API reference` (attribute tables with Type and Default), `## Rules` (validation codes). No `## Filling` section: what a filler needs belongs in Usage or the attribute descriptions.
4. **Write five stress cases for review, not for the docs.** Stress cases never go on a docs page. Put them in `__preview__/stress/<name>.mdx` (gitignored): **exactly five** `<Example title="…" note="…">`, each with Preview and Code, no frontmatter. Pick the five extremes that can break this tag: a lot of text, very little text, very high numbers, very low, negative or tiny numbers, empty or missing values, many children or comparisons, values outside the axis or scale. Use realistic clinical values. The dev server shows them at `/docs/review/<name>`; production builds never include that route. Delete the file once the user has decided on the tag.
5. **Build previews from the components** in `src/components/markdoc-md/` (`Doc`, `V`, `Example`, `Source`; the draft branch also has `NormBar`, `NormTable`, `Bands`, `Chart`, `Plane`, `Timeline`, `Rows`, `Fields` and `AiText`). A new view tag gets its own preview component there. When a stress case renders badly (overflow, truncation, wrong rounding, collapsed layout), fix the component, or record the open design question in `TODO.md`. Never hide it by choosing tamer values.
6. **Show the user** the docs page and a clickable view inside Amp:
   - Start or restart the docs server: `amp orb service start markdoc-md-docs --command 'cd <repo>/apps/docs && __VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS=.onamp.dev bun run dev --host 127.0.0.1 --port $PORT' --portal` (or `amp orb service restart markdoc-md-docs`).
   - Screenshot the docs page's main example (Preview tab and Code tab; click "Code" with agent-browser) and the review page `/docs/review/<name>`. Inspect every screenshot, embed them in the reply, and link both pages on the portal.
   - Publish one visual artifact for the tag (load the `creating-artifacts` skill; `kind: "visual"`) and embed it in the reply with `![<name> tag](URL)`, so the user can click through the proposal without leaving the thread. It has a picker for the main example and the five stress cases, and **Preview** and **Code** tabs for the picked case. It opens on the main example's Preview; switching cases keeps the selected tab.
   - Build the view from the running docs pages: Preview uses the rendered HTML of each `<Example>` with the CSS it needs inlined, and Code shows its exact `markdoc-md` template. A hand-drawn imitation would hide rendering bugs. Controls inside the preview, such as `switch` options, work when the tag is interactive.
   - Before replying, click every case and both tabs in a browser, in light and dark mode and at 360px width. When the proposal changes, republish the same artifact so it matches the docs page.
7. **Update `TODO.md`**: add the decisions the proposal leaves open and the parts that exist only in the docs; remove items that are now settled.
8. Run `bun run build` in `apps/docs` and the repository checks from the root `AGENTS.md`.

## File layout

```
astro.config.ts              # imports nimbus + defineNimbusConfig
nimbus.json                  # records the last reviewed Nimbus package version
src/
├── components.ts            # MDX globals — components every .mdx can use without an import
├── components/              # AgentDirective, Header, Logo (drawn from logo.ts), Render + ui/<slug>/
├── content/
│   ├── markdoc-md/*.mdx     # the template language
│   ├── mdscribe/{core,ui}/  # MDScribe Core with plugins, MDScribe UI
│   └── partials/*.mdx       # referenced via <Render file="..." />
├── content.config.ts        # registers docsCollection() + partialsCollection()
├── layouts/                 # BaseLayout (NimbusHead), DocsLayout (sidebar/TOC/breadcrumbs)
├── lib/cn.ts                # Tailwind className merger
├── ui-examples/*.tsx        # the examples of the MDScribe UI pages
├── pages/
│   ├── markdoc-md/[...slug].astro  # serves the markdoc-md collection
│   ├── mdscribe/[...slug].astro  # serves the mdscribe collection
│   ├── ui-preview/[name].astro   # the page inside a <UiExample> frame
│   ├── [...slug]/index.md.ts   # Markdown version of every page, all collections
│   ├── [...slug]/index.mdx.ts  # authored source of every page, all collections
│   ├── [...section]/llms.txt.ts  # per-section llms.txt, nested sections included
│   ├── 404.astro
│   ├── llms.txt.ts
│   ├── llms-full.txt.ts
│   ├── og.png.ts                # site-level OG card
│   ├── og/
│   │   ├── _card.ts             # the card's look, shared by both routes (underscore = not a route)
│   │   ├── _fonts/              # the card's fonts
│   │   └── [...slug].ts         # per-page OG cards
│   └── robots.txt.ts
└── styles/                  # globals.css, prose.css
```

Cloudflare deploys also have `wrangler.jsonc` at the project root.

## Writing docs

Frontmatter validates against the schema from `docsCollection()` (`@cloudflare/nimbus-docs/content`). Required: `title`.

```mdx
---
title: My page
description: One-line summary.
---

Content here. The page H1 comes from `title` — don't repeat it in the body.

## Section heading
```

Rules:

- **Components are PascalCase.** Register one in `src/components.ts` to use it in every `.mdx` without an import, or import it in the file that uses it. A pre-build validator catches unresolved names with a "did you mean" hint.
- **Partials use `<Render file="..." />`.** Don't import `.mdx` directly. Shared content lives in `src/content/partials/<slug>.mdx`.
- **Icons use Nimbus's `Icon` + Phosphor.** `<Icon name="ph:<glyph>" class="w-4 h-4" />` from `@cloudflare/nimbus-docs/components/Icon.astro`. Glyphs: [phosphoricons.com](https://phosphoricons.com).
- **Don't remove `<AgentDirective />` from `BaseLayout.astro`.** It points agents at `/llms.txt`.

## Adding things

| Goal | Action |
|---|---|
| New doc page | Create `src/content/markdoc-md/<slug>.mdx`. Sidebar picks it up. |
| New partial | Create `src/content/partials/<slug>.mdx`. Use via `<Render file="<slug>" />`. |
| UI from registry | `npx @cloudflare/nimbus-docs add <slug>`. Register in `src/components.ts` if used in MDX. |
| Feature recipe | `npx @cloudflare/nimbus-docs add <feature-slug> --print`. Prints the recipe for you to follow; it changes no files itself. |
| Check it builds | `npx @cloudflare/nimbus-docs check` — build-free preflight (env + structure + authoring + types). `--json` for an agent loop, `--fix` to repair what's safe. |
| Custom page route | Add a file under `src/pages/`. |
| Custom OG style | Edit `src/pages/og/_card.ts`. The card draws the logo from `src/components/logo.ts`, the same drawing as the header. |
| Check for updates | `npx @cloudflare/nimbus-docs outdated` — starter files behind their tag + registry components behind. |
| Upgrade Nimbus | Update the package, then run `npx @cloudflare/nimbus-docs migrate --dry-run --diff`. Review every change and required manual step before applying. |
| Upgrade a starter file | `npx @cloudflare/nimbus-docs diff <file>` to review, `diff --apply <file>` to pull a clean upstream change. |
| Upgrade a registry component | `npx @cloudflare/nimbus-docs add <slug> --overwrite`, then review with `git diff`. Components you edited are kept and listed. To compare one with upstream, commit, run the `--overwrite --yes` command it prints, and read `git diff`; unless the user decided to discard their edits, undo the whole run with `git checkout -- . && git clean -fd`, since it also rewrote `nimbus.json`. |

Sätteri is Nimbus's default Markdown and MDX processor. Extend it using `markdown.mdastPlugins` for Markdown AST transformations or `markdown.hastPlugins` for HTML AST transformations.
If the site replaces Sätteri with another processor, set `admonitions: false` and keep that processor's existing callout implementation.

List installable items: `npx @cloudflare/nimbus-docs list`.

## Sidebar

The sidebar mirrors `src/content/markdoc-md/`. A folder becomes a group, and its `index.mdx` is the group's landing page; set `sidebar.group.label` there to rename the group. Within a group, `sidebar.order` sorts entries (lowest first, otherwise alphabetical), `sidebar.label` shortens a page's rail title, and `sidebar.hidden: true` builds a page without listing it.

To add an external link or fix the top-level order, set `sidebar.items` in `defineNimbusConfig` in `astro.config.ts`. Items you list replace the generated top level, and a listed item's `label` wins over the folder's `sidebar.group.label`:

```ts
sidebar: {
  items: [
    { label: "Guides", autogenerate: { directory: "guides" } },
    { label: "GitHub", link: "https://github.com/you/repo" },
  ],
},
```

The header's section tabs come from the same list: each top-level item that autogenerates from another collection (`{ label: "API", autogenerate: { collection: "api", prefix: "/reference" } }`) becomes a tab, and the tabs show once there are two. Folders of `src/content/markdoc-md/` and external links stay in the sidebar. For any other header link, edit `src/components/Header.astro`.

Everything else: <https://nimbus-docs.com/navigation/sidebar/>.

## Agent interfaces

Read the release-matched guide at [`node_modules/@cloudflare/nimbus-docs/dist/docs-for-agents.md`](node_modules/@cloudflare/nimbus-docs/dist/docs-for-agents.md), especially for preview packages. Nimbus publishes discovery automatically; add project-owned Skills under `skills/<name>/SKILL.md`. Keep `<WebMCP />` in `BaseLayout.astro` for browser-agent search with default Pagefind, and render `<ConnectMcp />` in `DocsLayout.astro` only when `capabilities.mcpUrl` is set (`agents: { mcp: true }`; needs a server adapter and `@modelcontextprotocol/server`). Markdown negotiation applies to request-rendered pages; static hosting and response headers follow the deployment target's setup.

## Upgrading Nimbus

Keep `nimbus.json` committed. Its `lastReviewedNimbusVersion` is the baseline Nimbus uses to select the versioned reviews crossed by a package upgrade; state-detected migrations come from the current project files. It is not a package pin and should not be edited by hand.

1. Update `@cloudflare/nimbus-docs` with the project's package manager.
2. Preview the complete plan with `npx @cloudflare/nimbus-docs migrate --dry-run --diff`. If no baseline exists yet, add `--from <previous-version>`.
3. Review every versioned entry and resolve each blocked/manual item.
4. Apply safe edits only with explicit consent: `npx @cloudflare/nimbus-docs migrate --yes`. Review the resulting diff, then rerun the preview.
5. When no migration remains, run `npx @cloudflare/nimbus-docs migrate --yes` again to record the completed review in `nimbus.json`.
6. Pull in starter fixes: `npx @cloudflare/nimbus-docs outdated` lists starter files that changed upstream. For each one, review it with `npx @cloudflare/nimbus-docs diff <file>`, and take a clean update with `diff --apply <file>`. Merge files you've edited by hand. `migrate` doesn't cover these.
7. Run the project's typecheck and production build, then run `npx @cloudflare/nimbus-docs check` again for post-build coverage.

Except for task-printing mode (`--print`), `migrate` exits nonzero while work or review remains; that is a pending-upgrade signal, not necessarily a command failure. Never skip versions by changing `nimbus.json` directly.

## Audit this site

First set `site` in `astro.config.ts` to the production URL; a fresh site still has the placeholder. Ask the user for the URL if you don't know it, and never make one up.

Then run `npx @cloudflare/nimbus-docs check --json`. It runs the environment, structural, authoring, and type checks build-free — config validity, `site` placeholder, route collisions, MDX component resolution, the lint rules, and a `tsc` type-check — and returns three top-level signals plus per-scope detail:

- **`status`** (`passed` | `failed` | `partial`) and **`readiness`** (`buildable` | `blocked` | `unknown`) are the primary signals. `status` is the whole-run verdict; `readiness` answers "does env + structure say it builds?". `ok` (=== zero errors) is kept for back-compat only.
- **`findings[{scope,code,severity,file,line,message,fixable,fix}]`** are problems we evaluated. Apply each `fix` (or `check --fix`).
- **`scopes[].notes[{code,reason,requiresBuild?,requiresInput?}]`** are checks we *couldn't* evaluate yet (e.g. types before a build). A note is never a finding and never carries a `fix` — you resolve it by making the missing thing exist (usually a build), not by `--fix`. `summary.notes` counts them.

Loop until `status !== "failed"` and no finding has a `fix` without `fix.requiresInput` — `summary.fixable` also counts fixes that need input (a placeholder `site`), which `--fix` can't apply for you. An error with no `fix` (such as `nimbus/dependencies-missing`) ends the loop too: do what its message says (install dependencies), then run `check` again, or stop and report it. A `partial` run with nothing left to fix is a **stop** (optionally build, then re-check), not a `--fix` retry. Exit is `1` only when `status` is `"failed"`. For full coverage (types + link-checking) run a build first, then `check` again. With server output, `check` stays `partial` with the note `nimbus/request-rendering-build-required` even after a build: it doesn't verify request-rendered pages, so a passing production build is the gate.

Then walk the categories below for what `check` doesn't cover yet — route-file existence, registry hygiene, the AI surface, post-build search, and Cloudflare config. Emit findings as:

```
- [error|warn|info] FILE:LINE — what + why + fix.
```

End with `Summary: N errors, N warnings.`

- **Config** — `astro.config.ts` calls `nimbus(defineNimbusConfig({ ... }))`; `site` is set; `editPattern` (if set) contains `{path}`; `output:` matches the deploy target.
- **Content** — `content.config.ts` registers `docsCollection()` (and `partialsCollection()` if used); every `.mdx` is inside a registered collection; frontmatter validates.
- **Sidebar** — every sidebar ref resolves to a content entry; no orphans; no slug collisions.
- **MDX** — every PascalCase component in `*.mdx` is registered or imported; every `<Render file=...>` resolves; code-fence languages are valid.
- **Routes** — `llms.txt.ts`, `robots.txt.ts`, `[...slug]/index.md.ts`, `og.png.ts`, `og/[...slug].ts` all exist.
- **Registry hygiene** — every `src/components/ui/<slug>/` is either MDX-registered or imported in `src/`; transitive deps (`lib/cn.ts`, etc.) exist.
- **AI surface** — `<AgentDirective />` renders in `BaseLayout.astro`; doc `<head>` has `<link rel="alternate" type="text/markdown" ...>`.
- **Search** — `data-pagefind-body` is on the docs main wrapper; after a production build, `dist/pagefind/` exists with ≥1 indexed page.
- **Cloudflare** (if applicable) — `wrangler.jsonc` has `name` and `compatibility_date`. Static output: `assets.directory = "./dist"` and `assets.not_found_handling = "404-page"`. Server output (`@astrojs/cloudflare`): no `assets.directory` or `main`; the adapter writes the deploy config to `dist/server/wrangler.json` at build time, so check that file after a build.

## Don't

- Hand-add components under `src/components/ui/` that exists in the Nimbus registry — use `npx @cloudflare/nimbus-docs add <slug>` so deps resolve.
- Import `.mdx` files directly — use `<Render file="..." />`.
- Remove `<AgentDirective />` unless asked.

## Project home

[nimbus-docs.com](https://nimbus-docs.com)
