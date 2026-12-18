import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, writeFileSync, chmodSync, rmSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { decode } from "@toon-format/toon";
import { makeFakeDoctl, makeFakeDoctlWithExit, runCli } from "./helpers.js";

describe("token delivery via child env", () => {
  let tmp: string;
  let capture: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "doctl-axi-token-"));
    capture = join(tmp, "args.log");
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  const NO_TOKENS = { DIGITALOCEAN_ACCESS_TOKEN: undefined, DIGITALOCEAN_API_TOKEN: undefined };

  it("reads a stdin token and passes it in child env, never argv", () => {
    const token = "dop_v1_" + "a".repeat(60);
    makeFakeDoctl(tmp, "[]", capture);
    const res = runCli(["droplet", "list"], {
      fakeDir: tmp,
      env: NO_TOKENS,
      stdin: `${token}\n`,
    });
    expect(res.status).toBe(0);
    const args = readFileSync(capture, "utf-8");
    expect(args).not.toContain("-t");
    expect(args).not.toContain(token);
    expect(readFileSync(`${capture}.env`, "utf-8")).toBe(token);
  });

  it("ignores piped non-token stdin", () => {
    makeFakeDoctl(tmp, JSON.stringify({ errors: [{ detail: "access token is required" }] }), capture);
    const junk = '{"hello":"world","this":"is-piped-json"}\n';
    const res = runCli(["droplet", "list"], {
      fakeDir: tmp,
      env: NO_TOKENS,
      stdin: junk,
    });
    expect(res.status).toBe(2);
    const decoded = decode(res.stdout.trim()) as Record<string, unknown>;
    expect(decoded.code).toBe("AUTH_MISSING");
    const args = readFileSync(capture, "utf-8");
    expect(args).not.toContain("-t");
    expect(args).not.toContain("piped-json");
    expect(readFileSync(`${capture}.env`, "utf-8")).toBe("");
  });

  it("--context default still accepts a stdin token via env", () => {
    const token = "dop_v1_" + "b".repeat(60);
    makeFakeDoctl(tmp, "[]", capture);
    const res = runCli(["droplet", "list", "--context", "default"], {
      fakeDir: tmp,
      env: NO_TOKENS,
      stdin: token,
    });
    expect(res.status).toBe(0);
    const args = readFileSync(capture, "utf-8");
    expect(args).toContain("--context default");
    expect(args).not.toContain("-t");
    expect(args).not.toContain(token);
    expect(readFileSync(`${capture}.env`, "utf-8")).toBe(token);
  });

  it("named --context does not read a stdin token", () => {
    const token = "dop_v1_" + "c".repeat(60);
    makeFakeDoctl(tmp, "[]", capture);
    const res = runCli(["droplet", "list", "--context", "myctx"], {
      fakeDir: tmp,
      env: NO_TOKENS,
      stdin: token,
    });
    expect(res.status).toBe(0);
    const args = readFileSync(capture, "utf-8");
    expect(args).toContain("--context myctx");
    expect(args).not.toContain("-t");
    expect(args).not.toContain(token);
    expect(readFileSync(`${capture}.env`, "utf-8")).toBe("");
  });

  it("dashboard's eight fetches carry no token in argv", () => {
    const script = join(tmp, "doctl");
    writeFileSync(
      script,
      `#!/usr/bin/env bash\nprintf '%s\\n' "$*" >> "${capture}"\nprintf '%s\\n' "\${DIGITALOCEAN_ACCESS_TOKEN-}" >> "${capture}.env"\necho '[]'\n`,
    );
    chmodSync(script, 0o755);
    const res = runCli([], {
      fakeDir: tmp,
      env: { DIGITALOCEAN_ACCESS_TOKEN: "secret-token", DIGITALOCEAN_API_TOKEN: undefined },
    });
    expect(res.status).toBe(0);
    const lines = readFileSync(capture, "utf-8").trim().split("\n");
    expect(lines).toHaveLength(8);
    for (const line of lines) {
      expect(line).not.toContain("-t");
      expect(line).not.toContain("secret-token");
    }
    const envLines = readFileSync(`${capture}.env`, "utf-8").trim().split("\n");
    expect(envLines).toEqual(Array(8).fill("secret-token"));
  });

  it("raw surfaces the missing-doctl install hint", () => {
    makeFakeDoctlWithExit(tmp, JSON.stringify({}), 127);
    const res = runCli(["raw", "account", "get"], {
      fakeDir: tmp,
      env: { DIGITALOCEAN_ACCESS_TOKEN: "tok", DIGITALOCEAN_API_TOKEN: undefined },
    });
    expect(res.status).toBe(1);
    const decoded = decode(res.stdout.trim()) as Record<string, unknown>;
    expect(decoded.code).toBe("UNKNOWN");
    expect(String(decoded.error)).toContain("doctl is not installed");
    const help = (decoded.help as string[] | undefined)?.join(" ") ?? "";
    expect(help).toContain("Install doctl");
  });
});
