# Demo film tools

These tools shoot the QC demo film: a two-minute, silent, captioned film of the real system showing invented companies, people and numbers. They are separate from the app. Nothing in `src/` imports them, and they never write to the database or send an email.

The film itself lives in `docs/demo-film/` (stills, `scenes.json`, the built page and the MP4). The design is in `docs/superpowers/specs/2026-12-15-demo-film-design.md`.

## How it stays safe

1. **The swap.** A second copy of the app runs on this machine against the live database. A guard sits in front of every request the app's server and the capture browser make. What is read comes back with invented identities; what would be written is answered locally and never sent; every other host is refused.
2. **The scan.** A still enters `docs/demo-film/stills/` only through `promote()`. It reads the text behind the still and every QR code in it, and refuses the still if it finds a real name, a real certificate or contract number, an internal sample number, an outside email address, an emoji, or a QR code that does not open `https://www.wolthers.com`.
3. **The write check.** Row counts and newest-change times are read before and after the capture and compared.

Invented certificate and contract numbers always start with 9. Real ones never do, and the dictionary build stops if one does. The scan cannot read logos or photographs: check those by eye.

## What is never committed

Everything under `.private/` (ignored): the dictionary of real to invented names, the list of real names, the chosen lots, raw captures, the browser profile with the sign-in, and logs. `.env.local` is never read aloud or printed by any script here.

## Shooting the film

Run from `scripts/demo-film/`. `.env.local` must be in the repository root.

| Step | Command |
|---|---|
| Install | `npm install` |
| List candidate lots | `node --env-file=../../.env.local dictionary/find-lots.mjs` |
| Choose lots | write `.private/lots.json` (shape below) |
| Build the dictionary | `node --env-file=../../.env.local dictionary/build-dictionary.mjs` |
| Save the write-check reading | `node --env-file=../../.env.local capture/baseline.mjs` |
| Start the guarded app | `capture/app.sh` (builds first; `capture/app.sh start-only` skips the build) |
| Sign in, once | `node --env-file=../../.env.local capture/login.mjs` |
| Shoot a scene | `node --env-file=../../.env.local capture/scenes/<scene>.mjs` |
| Draw the invented report | from the repository root: `npx vitest run --config scripts/demo-film/reports/vitest.render.config.ts`, then `node capture/scenes/12-reports.mjs` |
| Stop the app | `capture/app.sh stop` (also takes the QR patch back out of `src/`) |
| Compare the write check | `node --env-file=../../.env.local capture/baseline.mjs check` |
| Final safety pass | `node scan/leak-scan.mjs` |
| Build the page | `npm run build` |
| Render the MP4 | `npm run render` |
| Tests | `npm test` |

`.private/lots.json`:

```json
{
  "mainstream": { "sampleId": "", "sessionId": "", "certificatePath": "" },
  "specialty": { "sampleId": "", "cvaSessionId": "" },
  "rejected": { "sampleId": "" },
  "intakeContract": "",
  "roles": { "buyer": "", "importer": "", "shipper": "", "producer": null, "otherShippers": [] }
}
```

The `roles` are company ids. Those companies take the film's fixed names from `dictionary/pool.mjs`; every other company and person gets a generated name. Optional keys: `lotNameColumns` (text columns on lot rows that hold a name), `lotSkipColumns` (columns to leave alone).

## When the scan refuses a still

Read the finding. A real name means the swap missed a place where that name is stored: fix the dictionary rules and rebuild, do not allow it. If the "name" is an ordinary word that a real person or company happens to be called, add the word to `.private/not-names.json` (a list of words) and rebuild the dictionary. `.private/scan-allow.json` exists for the rare finding that is certainly invented.

## Adding an invented name

Every fixed name in `dictionary/pool.mjs` was checked by web search against real coffee businesses. Check any name you add the same way.

## Layout

| Folder | What it holds |
|---|---|
| `guard/` | the swap (`swap.mjs`), the request rules (`rules.mjs`), the server guard and the browser guard |
| `dictionary/` | the invented names, the lot finder, the dictionary builder |
| `scan/` | the leak scan, `promote()`, the final safety pass |
| `capture/` | the app script, the QR patch, sign-in, the shooting functions, one script per scene |
| `reports/` | the weekly report drawn from invented figures |
| `player/` | the film's timeline, the page template and its build |
| `render/` | the MP4 renderer |
