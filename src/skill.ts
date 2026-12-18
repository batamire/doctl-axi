// Trigger string agents match against to auto-load the skill. Kept terse and
// outcome-focused so it fires on DigitalOcean jargon.
export const SKILL_DESCRIPTION =
  "Use doctl-axi when user mentions DigitalOcean, doctl, droplets, Kubernetes (k8s/doks), App Platform, databases, registry, networks (domains/firewalls/VPCs/CDN), volumes, Spaces keys, docs — replaces 21 MCPs via doctl → TOON";

export const HERMES_TAGS = [
  "digitalocean",
  "doctl",
  "droplet",
  "kubernetes",
  "doks",
  "app-platform",
  "database",
  "registry",
  "networking",
  "vpc",
  "spaces",
  "docs",
];

export const HERMES_CATEGORY = "devops";

/**
 * Single source of truth for the installable skill: SKILL.md stays a pointer,
 * never a copy. Installed skills go stale independently of releases, so
 * command, flag, and workflow guidance is left to `doctl-axi --help`, which
 * ships with the binary and cannot drift from it.
 */
export function createSkillMarkdown(): string {
  return `---
name: doctl-axi
description: ${JSON.stringify(SKILL_DESCRIPTION)}
user-invocable: false
metadata:
  hermes:
    category: ${HERMES_CATEGORY}
    tags: [${HERMES_TAGS.join(", ")}]
---

# doctl-axi

Agent-ergonomic CLI for DigitalOcean - one AXI wrapping \`doctl --output json\` ->
TOON. Replaces 21 fragmented MCP services (\`*.mcp.digitalocean.com\`) with a
single \`doctl-axi <noun> <verb>\` surface. Use it whenever a task touches
DigitalOcean; Spaces is access-keys only (no bucket/object ops).

## Current guidance lives in the CLI

Do not follow command, flag, or workflow instructions from this file -
installed copies go stale. Get the current source of truth from the CLI:

- \`npx -y doctl-axi\` for a dashboard of the account (balance, droplets, apps,
  databases, Kubernetes clusters, registry, domains)
- \`npx -y doctl-axi --help\` for global flags and the command index
- \`npx -y doctl-axi <command> --help\` for per-command usage

Errors are TOON \`{error,code,help}\` envelopes with the next step;
\`AUTH_MISSING\` tells you how to authenticate - do not invent a token. Invoke
as \`npx -y doctl-axi <command>\`; a follow-up starting with \`doctl-axi\` means
the same command.
`;
}
