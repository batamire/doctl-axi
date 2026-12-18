# doctl-axi

Agent-ergonomic CLI for DigitalOcean - one AXI wrapping `doctl --output json` → [TOON](https://github.com/toon-format/toon).

Replaces 21 fragmented MCP services (`*.mcp.digitalocean.com`) with a single `doctl-axi <noun> <verb>` surface. No global install required - the skill is the primary entry point.

## Quick start - skill is the intended usage

Requires [`doctl`](https://docs.digitalocean.com/reference/doctl/how-to/install/) authenticated (`doctl auth init` or `DIGITALOCEAN_ACCESS_TOKEN`).

You don't need `doctl-axi` installed globally. The agent discovers it via its skill:

```bash
npx skills add doctl-axi --skill doctl-axi   # one-time: registers the skill (hermes devops, user-invocable: false)
```

Then just mention DigitalOcean jargon - `droplet`, `Kubernetes`/`k8s`, `App Platform`, `database`, `registry`, `network`/`VPC`, `Spaces`, `docs` - the agent auto-loads `skills/doctl-axi/SKILL.md` on keyword match and runs:

```bash
npx -y doctl-axi droplet list
npx -y doctl-axi droplet list --fields id,name
npx -y doctl-axi kubernetes cluster list
npx -y doctl-axi app list
npx -y doctl-axi database list
npx -y doctl-axi network domain list
npx -y doctl-axi docs search "droplet resize"
npx -y doctl-axi --help
npx -y doctl-axi droplet list --help
```

Bare `npx -y doctl-axi` (no args) prints the TOON dashboard - account, balance, and counts - on demand only. No per-session pre-fetch.

## Install alternatives (optional)

```bash
# ad-hoc, zero install - what the skill does under the hood
npx -y doctl-axi droplet list

# global, if you prefer a bare binary
npm i -g doctl-axi        # or pnpm add -g doctl-axi
doctl-axi droplet list
```

## Setup hooks - opt-in with performance penalty

By default **nothing runs at SessionStart** - clean sessions have zero overhead (skill stays on-demand via keyword).

If you want ambient inventory before the first turn, opt in explicitly:

```bash
doctl-axi setup hooks          # writes ~/.claude/settings.json + ~/.codex/hooks.json+config.toml + ~/.config/opencode/plugins/axi-doctl-axi.js
doctl-axi setup hooks --check  # TOON OK vs DRIFT
```

**Penalty:** every new Claude/Codex/OpenCode SessionStart spawns `doctl-axi` (bare dashboard → 8 parallel `doctl --output json` for `account, balance, and counts for droplets, apps, databases, Kubernetes clusters, registry, domains`). Typically `1–3s` depending on fleet size (10s timeout, degrades to `—` on failure). Skip it and the skill remains keyword-discoverable with no per-session cost.

`skills/doctl-axi/SKILL.md` is a pointer to the CLI: `npx -y doctl-axi --help` and `npx -y doctl-axi <command> --help` carry the current workflow, flags, and examples, so the installed skill cannot drift from the binary.

## Auth and contexts

`--context` goes after the command (`doctl-axi droplet list --context work`). Tokens are never placed in doctl's argv; they reach the child through `DIGITALOCEAN_ACCESS_TOKEN` in its environment.

| Input | When it applies | Behavior |
|---|---|---|
| `DIGITALOCEAN_ACCESS_TOKEN` env | No named context | Used directly; inherited by the doctl child |
| `DIGITALOCEAN_API_TOKEN` env | `DIGITALOCEAN_ACCESS_TOKEN` absent, no named context | Passed to the child as `DIGITALOCEAN_ACCESS_TOKEN` (doctl does not read the API_TOKEN name) |
| Piped stdin token | Non-TTY stdin, no env token; also with `--context default` | Accepted only as one token-shaped blob (`[A-Za-z0-9._-]{20,}`); waits up to 1s for newline/EOF, then accepts a token-shaped blob if the writer keeps stdin open. Arbitrary piped text is ignored. |
| `--context <name>` | Named context | Config auth only: doctl reads the context's token from `auth-contexts`; env/stdin tokens are not injected (named contexts ignore the inherited env var too) |
| `--context default` | Explicit default context | Resolves env/API/stdin tokens and passes them through the child env |
| No env/stdin token | No named context | doctl still runs and uses its own config auth (`doctl auth init`); if doctl reports a missing/invalid token, the error maps to `AUTH_MISSING` with the fix in `help:` (`export DIGITALOCEAN_ACCESS_TOKEN=...` or `doctl auth init`) |

Commands that call doctl without an env token and without a named context read non-TTY stdin and wait up to 1s before proceeding; stdin over 4096 characters is discarded. Named-context and `docs` invocations never read stdin. `--context` must not be repeated; repeated or empty values are `VALIDATION_ERROR`.

## Exit codes

| Code | Meaning |
|---|---|
| `0` | Success, including definitive empty lists (`0 droplets`) and idempotent deletes (`already_deleted`) |
| `2` | `VALIDATION_ERROR` (unknown/duplicate/blank flags, bad `--fields`, missing args) and `AUTH_MISSING` |
| `1` | Everything else: `NOT_FOUND`, `FORBIDDEN`, `RATE_LIMITED`, `UNKNOWN` (doctl missing, transport/parse/docs failures) |

This deliberately differs from axi-sdk-js's `exitCodeForError` (which maps only `VALIDATION_ERROR` to 2): the ha-axi family keeps `AUTH_MISSING` at exit 2 so scripts can branch on both fixable-input classes together.

## Output, flags, and truncation

- Output is TOON. `--fields` is validated per command against its allowed field names; an unknown field is `VALIDATION_ERROR` listing the available fields. An empty `--fields` is also `VALIDATION_ERROR` on most commands, but currently returns an empty object/rows on `droplet get`, `app get`, `app list-deployments`, `database get`, `kubernetes cluster create`, `registry tag list`, `registry manifest list`, and `registry garbage-collection list`.
- Values longer than 8000 characters are truncated with `... [truncated N chars, use --full]`; `--full` disables truncation.
- `--help` and `-h` return the family help offline (before credentials or network) wherever they appear after a known command, including after `--` and in `raw`; a leading `--help`/`-h` with other arguments, or `--help` on an unknown command, exits 2. `doctl-axi --help` lists commands and flags.
- Wrapper-parsed commands reject unknown, repeated, or valueless flags with exit 2. `raw`, `kubernetes node-pool create`, `database config update`, and `database firewall update`/`create` forward extra flags to doctl; `database config get` and `database firewall list` silently drop unrecognized flags and still exit 0.
- `raw` forwards arguments verbatim to doctl and appends `--output json` unless an exact `--output` token is present; with an exact `--format` token and no `--output`/`-o` token it appends `--output text` instead. Detection is exact-token, so `--output=text` still gets `--output json`, `--format=ID` gets `--output json` rather than text, and a bare `-o` still gets `--output json` appended. Parsed JSON is returned as a TOON structure without truncation; text output is truncated at 8000 chars unless `--full`. `--help`/`-h` are reserved for doctl-axi help and are not forwarded (even after `--`).

## Development

```bash
pnpm build        # tsc + tsx scripts/build-skill.ts → dist/ + dist/skills
pnpm test         # pnpm build && vitest run - 275 tests (CLI-seam against a fake doctl on PATH, plus unit tests for doctl exit-code mapping, skill generation, and docs fetching)
```

Node >=20 required.

## License

MIT
