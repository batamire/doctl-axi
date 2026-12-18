import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { decode } from "@toon-format/toon";
import { makeFakeDoctl, runCli } from "./helpers.js";
import { ACCOUNT_FLAG_SPECS, ACCOUNT_HELP } from "../src/commands/account.js";
import { APP_FLAG_SPECS, APP_HELP } from "../src/commands/app.js";
import { BALANCE_FLAG_SPECS, BALANCE_HELP } from "../src/commands/balance.js";
import { DATABASE_FLAG_SPECS, DATABASE_HELP } from "../src/commands/database.js";
import { DEDICATED_INFERENCE_FLAG_SPECS, DEDICATED_INFERENCE_HELP } from "../src/commands/dedicated-inference.js";
import { DOCS_FLAG_SPECS, DOCS_HELP } from "../src/commands/docs.js";
import { DROPLET_FLAG_SPECS, DROPLET_HELP } from "../src/commands/droplet.js";
import { INSIGHT_FLAG_SPECS, INSIGHT_HELP } from "../src/commands/insight.js";
import { KUBERNETES_FLAG_SPECS, KUBERNETES_HELP } from "../src/commands/kubernetes.js";
import { MARKETPLACE_FLAG_SPECS, MARKETPLACE_HELP } from "../src/commands/marketplace.js";
import { NETWORK_FLAG_SPECS, NETWORK_HELP } from "../src/commands/network.js";
import { NFS_FLAG_SPECS, NFS_HELP } from "../src/commands/nfs.js";
import { REGION_FLAG_SPECS, REGION_HELP } from "../src/commands/region.js";
import { REGISTRY_FLAG_SPECS, REGISTRY_HELP } from "../src/commands/registry.js";
import { SETUP_FLAG_SPECS, SETUP_HELP } from "../src/commands/setup.js";
import { SPACE_FLAG_SPECS, SPACE_HELP } from "../src/commands/space.js";
import { VOLUME_FLAG_SPECS, VOLUME_HELP } from "../src/commands/volume.js";

// raw is deliberately excluded from flag-spec coverage: it forwards an open-ended
// argument surface to doctl. It has its own shape test below.
const FAMILIES: {
  name: string;
  help: string;
  specs: Record<string, readonly string[]>;
}[] = [
  { name: "account", help: ACCOUNT_HELP, specs: ACCOUNT_FLAG_SPECS },
  { name: "app", help: APP_HELP, specs: APP_FLAG_SPECS },
  { name: "balance", help: BALANCE_HELP, specs: BALANCE_FLAG_SPECS },
  { name: "database", help: DATABASE_HELP, specs: DATABASE_FLAG_SPECS },
  { name: "dedicated-inference", help: DEDICATED_INFERENCE_HELP, specs: DEDICATED_INFERENCE_FLAG_SPECS },
  { name: "docs", help: DOCS_HELP, specs: DOCS_FLAG_SPECS },
  { name: "droplet", help: DROPLET_HELP, specs: DROPLET_FLAG_SPECS },
  { name: "insight", help: INSIGHT_HELP, specs: INSIGHT_FLAG_SPECS },
  { name: "kubernetes", help: KUBERNETES_HELP, specs: KUBERNETES_FLAG_SPECS },
  { name: "marketplace", help: MARKETPLACE_HELP, specs: MARKETPLACE_FLAG_SPECS },
  { name: "network", help: NETWORK_HELP, specs: NETWORK_FLAG_SPECS },
  { name: "nfs", help: NFS_HELP, specs: NFS_FLAG_SPECS },
  { name: "region", help: REGION_HELP, specs: REGION_FLAG_SPECS },
  { name: "registry", help: REGISTRY_HELP, specs: REGISTRY_FLAG_SPECS },
  { name: "setup", help: SETUP_HELP, specs: SETUP_FLAG_SPECS },
  { name: "space", help: SPACE_HELP, specs: SPACE_FLAG_SPECS },
  { name: "volume", help: VOLUME_HELP, specs: VOLUME_FLAG_SPECS },
];

type HelpDoc = {
  command?: string;
  subcommands?: Record<string, string>;
  flags?: Record<string, string>;
  global_flags?: Record<string, string>;
  examples?: string[];
};

const NO_CREDS = { env: { DIGITALOCEAN_ACCESS_TOKEN: undefined, DIGITALOCEAN_API_TOKEN: undefined } };

describe("family help completeness", () => {
  for (const { name, help, specs } of FAMILIES) {
    it(`${name}: flags match FLAG_SPECS, verbs are attributed, help is newline-terminated`, async () => {
      const res = await runCli([name, "--help"], NO_CREDS);
      expect(res.status).toBe(0);
      expect(res.stdout.endsWith("\n")).toBe(true);
      const doc = decode(res.stdout.trim()) as HelpDoc;
      expect(doc.command).toBe(name);

      const accepted = [...new Set(Object.values(specs).flat())].sort();
      expect(Object.keys(doc.flags ?? {}).sort()).toEqual(accepted);

      for (const flag of accepted) {
        const labels = Object.entries(specs)
          .filter(([, flags]) => flags.includes(flag))
          .map(([label]) => label)
          .sort();
        const desc = doc.flags![flag]!;
        const prefix = desc.slice(0, desc.indexOf(":"));
        expect(prefix.split(", ").sort()).toEqual(labels);
        for (const label of labels) expect(desc).toContain(label);
      }

      for (const label of Object.keys(specs)) {
        expect(doc.subcommands, `${name} subcommands must cover ${label}`).toHaveProperty(label);
      }

      expect(doc.global_flags).toHaveProperty("--context");
      expect(doc.global_flags).toHaveProperty("--help, -h");
      expect(Object.keys(doc.flags ?? {})).not.toContain("--help");
      expect(Object.keys(doc.flags ?? {})).not.toContain("--context");

      expect(Array.isArray(doc.examples)).toBe(true);
      expect((doc.examples ?? []).length).toBeGreaterThanOrEqual(2);
      // the rendered CLI output is exactly the exported constant
      expect(res.stdout).toBe(help);
    });
  }

  it("raw help has no empty sections, lists only --full, and carries global flags", async () => {
    const res = await runCli(["raw", "--help"], NO_CREDS);
    expect(res.status).toBe(0);
    expect(res.stdout.endsWith("\n")).toBe(true);
    expect(res.stdout).not.toContain("\nsubcommands:");
    const doc = decode(res.stdout.trim()) as HelpDoc;
    expect(doc.command).toBe("raw");
    expect(doc.subcommands).toBeUndefined();
    expect(Object.keys(doc.flags ?? {})).toEqual(["--full"]);
    expect(doc.global_flags).toHaveProperty("--context");
  });

  it("setup help lists --check once and leaves --help to global_flags", async () => {
    const res = await runCli(["setup", "--help"], NO_CREDS);
    const doc = decode(res.stdout.trim()) as HelpDoc;
    expect(Object.keys(doc.flags ?? {})).toEqual(["--check"]);
    expect(doc.global_flags).toHaveProperty("--help, -h");
  });

  it("top-level help qualifies --full/--fields scope", async () => {
    const res = await runCli(["--help"], NO_CREDS);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain("not setup");
  });

  it("open-ended subcommands are excluded from specs but remain in help", async () => {
    const open: { family: string; labels: string[] }[] = [
      { family: "database", labels: ["config", "firewall"] },
      { family: "kubernetes", labels: ["node-pool create"] },
    ];
    for (const { family, labels } of open) {
      const entry = FAMILIES.find((f) => f.name === family)!;
      for (const label of labels) {
        expect(Object.keys(entry.specs), `${family} ${label} must be excluded from specs`).not.toContain(label);
        expect(entry.help).toContain(label);
      }
    }
  });
});

describe("runtime flag smoke per family", () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "doctl-axi-help-"));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  const CASES: {
    name: string;
    args: string[];
    flag: string;
    acceptsArgs?: boolean;
    rejectsUnknown?: boolean;
  }[] = [
    { name: "account", args: ["account", "get"], flag: "--full" },
    { name: "app", args: ["app", "list"], flag: "--full" },
    { name: "balance", args: ["balance", "get"], flag: "--full" },
    { name: "database", args: ["database", "list"], flag: "--full" },
    { name: "dedicated-inference", args: ["dedicated-inference", "list"], flag: "--full" },
    { name: "droplet", args: ["droplet", "list"], flag: "--full" },
    { name: "insight", args: ["insight", "uptime", "list"], flag: "--full" },
    { name: "kubernetes", args: ["kubernetes", "cluster", "list"], flag: "--full" },
    { name: "marketplace", args: ["marketplace", "list"], flag: "--full" },
    { name: "network", args: ["network", "domain", "list"], flag: "--full" },
    { name: "nfs", args: ["nfs", "list"], flag: "--full" },
    { name: "region", args: ["region", "list"], flag: "--full" },
    { name: "registry", args: ["registry", "repository", "list"], flag: "--full" },
    { name: "space", args: ["space", "key", "list"], flag: "--full" },
    { name: "volume", args: ["volume", "list"], flag: "--full" },
    { name: "setup", args: ["setup", "hooks"], flag: "--check" },
  ];

  for (const { name, args, flag, rejectsUnknown = true } of CASES) {
    it(`${name}: ${flag} is accepted, unknown flags exit 2`, () => {
      makeFakeDoctl(tmp, "{}");
      const env = { DIGITALOCEAN_ACCESS_TOKEN: "tok", DIGITALOCEAN_API_TOKEN: undefined };
      const opts = { fakeDir: tmp, env, homeDir: tmp };
      const ok = runCli([...args, flag], opts);
      expect(ok.status, ok.stdout + ok.stderr).toBe(0);
      if (rejectsUnknown) {
        const bad = runCli([...args, "--definitely-not-a-flag"], opts);
        expect(bad.status).toBe(2);
        expect(bad.stdout).toContain("VALIDATION_ERROR");
      }
    });
  }

  it("docs rejects unknown flags before fetching (offline)", () => {
    const res = runCli(["docs", "search", "droplet", "--definitely-not-a-flag"], NO_CREDS);
    expect(res.status).toBe(2);
    expect(res.stdout).toContain("VALIDATION_ERROR");
  });
});

describe("spec <-> parser alignment probe", () => {
  const VALUE_FLAGS = new Set([
    "--fields",
    "--type",
    "--tail",
    "--deployment",
    "--event-id",
    "--job-invocation",
    "--region",
    "--size",
    "--image",
    "--ssh-keys",
    "--tag-names",
    "--snapshot-name",
    "--name",
    "--version",
    "--vpc-uuid",
    "--node-pool",
    "--tag",
    "--maintenance-window",
    "--engine",
    "--num-nodes",
    "--private-network-uuid",
    "--storage-size-mib",
    "--registry",
  ]);

  let tmp: string;
  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "doctl-axi-probe-"));
    makeFakeDoctl(tmp, "{}");
  });
  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  for (const { name, specs } of FAMILIES.filter((f) => f.name !== "docs")) {
    it(`${name}: every FLAG_SPECS pair passes flag validation`, () => {
      const opts = {
        fakeDir: tmp,
        homeDir: tmp,
        env: { DIGITALOCEAN_ACCESS_TOKEN: "tok", DIGITALOCEAN_API_TOKEN: undefined },
      };
      for (const [label, flags] of Object.entries(specs)) {
        const tokens = name === "network" ? [name, ...label.split(" "), "list"] : [name, ...label.split(" ")];
        for (const flag of flags) {
          const flagArgs = VALUE_FLAGS.has(flag) ? [flag, flag === "--fields" ? "name" : "x"] : [flag];
          const res = runCli([...tokens, ...flagArgs], opts);
          const out = res.stdout + res.stderr;
          expect(out, `${name} ${label} ${flag}`).not.toMatch(/Unknown flag|Duplicate flag|Missing value/);
          expect([0, 2], `${name} ${label} ${flag}`).toContain(res.status);
        }
      }
    });
  }
});
