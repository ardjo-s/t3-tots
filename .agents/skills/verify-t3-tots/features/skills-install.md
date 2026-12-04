# Install skills

`t3ctl skills` copies the T3 Tots skills from a release folder or repo checkout into an agent's skills folder. It needs no T3 and no token. Before writing anything it checks every file against `manifest.json`, installs only missing or changed skills, keeps a skill the user edited unless `--force` is passed, and backs up what it replaces. Any hash mismatch installs nothing.

## Sub-features

- `skills-list` lists the skills in a source and says whether their hashes were verified.
- `skills-dry-run` prints what `install` would do and writes nothing.
- `skills-install` installs new skills and records them in `<to>/.t3-tots-skills.json`.
- `skills-same` reports an unchanged second install as up to date.
- `skills-edited` reports a skill edited in `--to` as `kept: changed here` and doesn't touch it.
- `skills-force` replaces an edited skill and moves the old copy to `out/skills-backup/<stamp>/` next to `t3ctl`.
- `skills-tampered` fails with `HASH_MISMATCH` when a source file doesn't match `manifest.json`, and installs nothing.

## How to get to it (user POV)

- Run `node tools/t3ctl skills install --to <skills folder> --dry-run`, then without `--dry-run` (README "Install").
- Run `node t3ctl skills list [--from dir] [--to dir]`.
- Ask an agent "update my T3 Tots skills" (t3-install-tools).

## Driving it with vt

Preconditions:

- A prepared run with `$V doctor` printing `DOCTOR OK`. No mock is needed. The repo root is the current directory, so `--from "$PWD"` is the checkout under test.
- `$VT_RUN/skills-to` doesn't exist yet.

- **List.** Run `$V run sk-list node t3ctl skills list --from "$PWD"`. Exit `0`. The first line reads `skills v<VERSION> from <repo>/skills (hashes verified)` and the last reads `<n> skills. Add --to <folder> to compare with an installed copy.`, where `<n>` is the number of folders in `skills/`.
- **Dry run.** Run `$V run sk-dry node t3ctl skills install --from "$PWD" --to "$VT_RUN/skills-to" --only t3-status,t3-waiting --dry-run`. Exit `0`. Stdout shows `t3-status  install`, `t3-waiting  install` and `dry run: would install 2 new, update 0, 0 up to date, 0 kept (changed here)`. Then `ls "$VT_RUN/skills-to"` fails with `No such file or directory`.
- **Install.** Run the same command without `--dry-run` as label `sk-install`. Exit `0`. The last line reads `installed 2 new, updated 0, 0 up to date, 0 kept (changed here)`, and `$VT_RUN/skills-to/t3-status/SKILL.md` matches `skills/t3-status/SKILL.md` (`cmp` is silent).
- **Up to date.** Run it again as `sk-again`. The rows read `up to date` and the last line reads `installed 0 new, updated 0, 2 up to date, 0 kept (changed here)`.
- **Local edit kept.** Run `echo "local edit" >> "$VT_RUN/skills-to/t3-status/SKILL.md"`, then `$V run sk-kept node t3ctl skills list --from "$PWD" --to "$VT_RUN/skills-to" --only t3-status,t3-waiting`. It shows `t3-status  kept: changed here (--force replaces it)` and `0 not installed, 0 to update, 1 up to date, 1 changed here`.
- **Force with backup.** Run `$V run sk-force node t3ctl skills install --from "$PWD" --to "$VT_RUN/skills-to" --only t3-status --force`. Exit `0`. Stdout shows `replace (changed here; old copy kept in out/skills-backup)` and `old copy: <VT_RUN>/tools/out/skills-backup/<stamp>/t3-status`. Then `cmp skills/t3-status/SKILL.md "$VT_RUN/skills-to/t3-status/SKILL.md"` is silent, and the backup's last line is `local edit`.
- **Tampered source.** Run `mkdir -p "$VT_RUN/tampered" && cp -r skills manifest.json "$VT_RUN/tampered/" && echo x >> "$VT_RUN/tampered/skills/t3-status/SKILL.md"`, then `$V run sk-tampered node t3ctl skills install --from "$VT_RUN/tampered" --to "$VT_RUN/skills-to2"`. Exit `1`. Stderr reads `HASH_MISMATCH: skills/t3-status/SKILL.md differ from <VT_RUN>/tampered/manifest.json. Nothing installed.`, and `$VT_RUN/skills-to2` doesn't exist.

## Gotchas

- Backups land in `out/` next to the `t3ctl` that ran, so running the repo's own `tools/t3ctl` would write into the checkout. `$V run` uses the copy in `$VT_RUN/tools`.
- `--from` must hold `manifest.json` beside `skills/`. Without it, `install` stops with `BAD_MANIFEST` and `list` says `unversioned`.
- An uncommitted edit under `skills/` makes `--from "$PWD"` fail with `HASH_MISMATCH` until `scripts/make-manifest.py` runs. That is the tool working, not a harness fault.
- Never pass `--to` a real agent folder (`~/.claude/skills`, `~/.agents/skills`). Keep it under `$VT_RUN`.
