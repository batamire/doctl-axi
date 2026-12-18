import { describe, it, expect } from "vitest";
import { runCli } from "./helpers.js";

const NO_CREDS = { env: { DIGITALOCEAN_ACCESS_TOKEN: undefined, DIGITALOCEAN_API_TOKEN: undefined } };

const FAMILIES = [
  "account",
  "app",
  "balance",
  "database",
  "dedicated-inference",
  "docs",
  "droplet",
  "insight",
  "kubernetes",
  "marketplace",
  "network",
  "nfs",
  "raw",
  "region",
  "registry",
  "setup",
  "space",
  "volume",
];

describe("-h parity", () => {
  it("top-level -h prints TOP_HELP and exits 0", async () => {
    const res = await runCli(["-h"], NO_CREDS);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain("usage:");
    expect(res.stdout).toContain("commands:");
    expect(res.stdout.endsWith("\n")).toBe(true);
  });

  for (const family of FAMILIES) {
    it(`${family} -h returns that family's help offline`, async () => {
      const res = await runCli([family, "-h"], NO_CREDS);
      expect(res.status).toBe(0);
      expect(res.stdout).toContain(`command: ${family}`);
      expect(res.stdout).toContain("global_flags:");
      expect(res.stdout.endsWith("\n")).toBe(true);
    });
  }

  it("k8s alias -h resolves to kubernetes help", async () => {
    const res = await runCli(["k8s", "-h"], NO_CREDS);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain("command: kubernetes");
  });

  it("subcommand -h resolves without running the handler", async () => {
    const droplet = await runCli(["droplet", "list", "-h"], NO_CREDS);
    expect(droplet.status).toBe(0);
    expect(droplet.stdout).toContain("command: droplet");
    // docs search would fetch the network if the handler ran; -h must not.
    const docs = await runCli(["docs", "search", "-h"], NO_CREDS);
    expect(docs.status).toBe(0);
    expect(docs.stdout).toContain("command: docs");
  });

  it("unknown flags still fail validation with exit 2", async () => {
    const res = await runCli(["droplet", "list", "--not-a-flag"], NO_CREDS);
    expect(res.status).toBe(2);
    expect(res.stdout).toContain("VALIDATION_ERROR");
    expect(res.stdout).toContain("Unknown flag");
  });

  it("help output advertises -h next to --help", async () => {
    const res = await runCli(["droplet", "--help"], NO_CREDS);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('"--help, -h"');
    expect(res.stdout).not.toContain('"--help":');
  });
});
