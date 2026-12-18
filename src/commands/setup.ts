import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { encode } from "@toon-format/toon";
import { AxiError, installSessionStartHooks } from "axi-sdk-js";
import { suggest } from "../lib/suggestions.js";
import { rejectUnknownFlags } from "../lib/args.js";
import { familyHelp } from "../lib/help.js";

export const SETUP_FLAG_SPECS: Record<string, string[]> = {
  hooks: ["--check"],
};

export const SETUP_HELP = familyHelp({
  command: "setup",
  description: "Manage doctl-axi setup including ambient hooks",
  usage: "doctl-axi setup <subcommand> [flags]",
  subcommands: {
    hooks: "Install ambient SessionStart hooks for Claude/Codex/OpenCode",
  },
  flagSpecs: SETUP_FLAG_SPECS,
  flagDocs: {
    "--check": "Verify installed hooks vs expected (report OK or DRIFT)",
  },
  examples: ["doctl-axi setup hooks", "doctl-axi setup hooks --check"],
});

const MARKER = "doctl-axi";

function hasMarkerInFile(path: string, marker: string): boolean {
  try {
    if (!existsSync(path)) return false;
    const content = readFileSync(path, "utf-8");
    return content.includes(marker);
  } catch {
    return false;
  }
}

function checkHooksDrift(): { drift: boolean; details: Record<string, unknown> } {
  const home = homedir();
  const claudeSettings = join(home, ".claude", "settings.json");
  const codexHooks = join(home, ".codex", "hooks.json");
  const opencodePlugin = join(home, ".config", "opencode", "plugins", `axi-${MARKER}.js`);
  const codexConfig = join(home, ".codex", "config.toml");

  const claudeOk = hasMarkerInFile(claudeSettings, MARKER);
  const codexOk = hasMarkerInFile(codexHooks, MARKER);
  const opencodeOk = hasMarkerInFile(opencodePlugin, MARKER);
  // codex config should contain hooks = true when hooks installed
  let codexConfigOk = true;
  try {
    if (existsSync(codexConfig)) {
      const c = readFileSync(codexConfig, "utf-8");
      // if file exists, it should contain hooks = true
      if (claudeOk || codexOk) {
        codexConfigOk = c.includes("hooks");
      }
    } else {
      // config is auto-created by installer; missing when hooks are expected
      // is drift regardless of which hook files exist
      codexConfigOk = false;
    }
  } catch {
    codexConfigOk = false;
  }

  // For check, drift if any of the required files missing marker
  // Require at least claude and codex hooks, opencode and codex config are also required
  const drift = !(claudeOk && codexOk && opencodeOk && codexConfigOk);
  const details: Record<string, unknown> = {
    claude: claudeOk ? "ok" : "missing",
    codex: codexOk ? "ok" : "missing",
    opencode: opencodeOk ? "ok" : "missing",
    codexConfig: codexConfigOk ? "ok" : "missing",
  };
  return { drift, details };
}

/** Shared DRIFT/OK envelope for the --check and post-install paths. */
function hookStatusPayload(drift: boolean, details: Record<string, unknown>): string {
  if (drift) {
    return encode({
      code: "DRIFT",
      status: "drift detected",
      hooks: details,
      help: [suggest(undefined, "setup hooks", "to reinstall")],
    });
  }
  return encode({
    code: "OK",
    status: "hooks installed",
    hooks: details,
    help: [suggest(undefined, "setup hooks --check", "to verify")],
  });
}

export async function setupCommand(args: string[], _context: unknown): Promise<string> {
  if (args.length === 0 || args[0] === "--help" || args[0] === "-h") {
    return SETUP_HELP;
  }
  const sub = args[0];
  if (sub !== "hooks") {
    throw new AxiError(`Unknown subcommand: ${sub}`, "VALIDATION_ERROR", ["Available: hooks", "Run `doctl-axi setup --help`"]);
  }
  const rest = args.slice(1);
  if (rest.includes("--help") || rest.includes("-h")) {
    return SETUP_HELP;
  }
  // validate flags (also rejects duplicate --check)
  const hookFlags = rest.filter((a) => a.startsWith("-"));
  rejectUnknownFlags(hookFlags, SETUP_FLAG_SPECS.hooks, "Run `doctl-axi setup hooks --help` for available flags");
  const check = rest.includes("--check");
  if (check) {
    const { drift, details } = checkHooksDrift();
    return hookStatusPayload(drift, details);
  }

  // install hooks idempotent
  try {
    // axi-sdk-js installSessionStartHooks handles marker inference from execPath
    // It writes to homedir() which respects HOME env override
    installSessionStartHooks();
  } catch (e) {
    // if SDK not available, fallback manual already done via SDK, but handle error
    const msg = e instanceof Error ? e.message : String(e);
    throw new AxiError(`Failed to install hooks: ${msg}`, "UNKNOWN", []);
  }

  // after install, verify — if still drift (e.g., execPath ends with .ts via tsx), report DRIFT not OK
  const { drift: driftAfter, details: detailsAfter } = checkHooksDrift();
  return hookStatusPayload(driftAfter, detailsAfter);
}
