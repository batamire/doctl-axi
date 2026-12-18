import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, chmodSync, rmSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { decode } from "@toon-format/toon";
import {
  BIN,
  capturedArgv,
  capturedEnvToken,
  makeFakeDoctl,
  runCli,
  runCliNoDoctl,
} from "./helpers.js";

function runCliSpawningStdin(
  args: string[],
  opts: { fakeDir: string; env: Record<string, string | undefined>; write: (stdin: NodeJS.WritableStream) => void; keepOpen?: boolean },
): Promise<{ status: number | null; stdout: string; stderr: string }> {
  const env: Record<string, string> = { ...process.env } as Record<string, string>;
  for (const [k, v] of Object.entries(opts.env)) {
    if (v === undefined) delete env[k];
    else env[k] = v;
  }
  env.PATH = `${opts.fakeDir}:${env.PATH}`;
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BIN, ...args], {
      cwd: process.cwd(),
      env,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("CLI did not exit"));
    }, 8000);
    child.on("close", (status) => {
      clearTimeout(timer);
      try {
        child.stdin.destroy();
      } catch {}
      resolve({ status, stdout, stderr });
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    opts.write(child.stdin);
    if (!opts.keepOpen) child.stdin.end();
  });
}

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
    expect(readFileSync(capture, "utf-8")).not.toContain(token);
    const argv = capturedArgv(capture);
    expect(argv).not.toContain("-t");
    expect(argv).not.toContain(token);
    expect(capturedEnvToken(capture)).toBe(token);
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
    const argv = capturedArgv(capture);
    expect(argv).not.toContain("-t");
    expect(argv).not.toContain("piped-json");
    expect(capturedEnvToken(capture)).toBe("");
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
    const argv = capturedArgv(capture);
    expect(argv).toContain("--context");
    expect(argv).toContain("default");
    expect(argv).not.toContain("-t");
    expect(argv).not.toContain(token);
    expect(capturedEnvToken(capture)).toBe(token);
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
    const argv = capturedArgv(capture);
    expect(argv).toContain("--context");
    expect(argv).toContain("myctx");
    expect(argv).not.toContain("-t");
    expect(argv).not.toContain(token);
    expect(capturedEnvToken(capture)).toBe("");
  });

  it("accepts a stdin token written slowly by a producer", async () => {
    const token = "dop_v1_" + "d".repeat(60);
    makeFakeDoctl(tmp, "[]", capture);
    const res = await runCliSpawningStdin(["droplet", "list"], {
      fakeDir: tmp,
      env: NO_TOKENS,
      keepOpen: true,
      write: (stdin) => {
        setTimeout(() => {
          stdin.write(`${token}\n`);
          stdin.end();
        }, 250);
      },
    });
    expect(res.status).toBe(0);
    expect(capturedArgv(capture)).not.toContain("-t");
    expect(capturedEnvToken(capture)).toBe(token);
  });

  it("accepts a newline-terminated token while stdin stays open", async () => {
    const token = "dop_v1_" + "f".repeat(60);
    makeFakeDoctl(tmp, "[]", capture);
    const res = await runCliSpawningStdin(["droplet", "list"], {
      fakeDir: tmp,
      env: NO_TOKENS,
      keepOpen: true,
      write: (stdin) => stdin.write(`${token}\n`),
    });
    expect(res.status).toBe(0);
    expect(capturedArgv(capture)).not.toContain("-t");
    expect(capturedEnvToken(capture)).toBe(token);
  });

  it("rejects oversized stdin and exits even with stdin left open", async () => {
    makeFakeDoctl(tmp, "[]", capture);
    const res = await runCliSpawningStdin(["droplet", "list"], {
      fakeDir: tmp,
      env: NO_TOKENS,
      keepOpen: true,
      write: (stdin) => stdin.write("x".repeat(5000)),
    });
    expect(res.status).toBe(0);
    expect(capturedArgv(capture)).not.toContain("-t");
    expect(capturedEnvToken(capture)).toBe("");
  });

  it("accepts a token-shaped blob even when stdin stays open without EOF", async () => {
    const token = "dop_v1_" + "e".repeat(60);
    makeFakeDoctl(tmp, "[]", capture);
    const res = await runCliSpawningStdin(["droplet", "list"], {
      fakeDir: tmp,
      env: NO_TOKENS,
      keepOpen: true,
      write: (stdin) => stdin.write(token),
    });
    expect(res.status).toBe(0);
    expect(capturedArgv(capture)).not.toContain("-t");
    expect(capturedEnvToken(capture)).toBe(token);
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
      const tokens = line.split(/\s+/);
      expect(tokens).not.toContain("-t");
      expect(tokens).not.toContain("secret-token");
    }
    const envLines = readFileSync(`${capture}.env`, "utf-8").trim().split("\n");
    expect(envLines).toEqual(Array(8).fill("secret-token"));
  });

  it("raw surfaces the missing-doctl install hint on a real ENOENT", () => {
    const res = runCliNoDoctl(["raw", "account", "get"], {
      env: { DIGITALOCEAN_ACCESS_TOKEN: "tok", DIGITALOCEAN_API_TOKEN: undefined },
    });
    expect(res.status).toBe(1);
    const decoded = decode(res.stdout.trim()) as Record<string, unknown>;
    expect(decoded.code).toBe("UNKNOWN");
    expect(String(decoded.error)).toContain("doctl is not installed");
    const help = (decoded.help as string[] | undefined)?.join(" ") ?? "";
    expect(help).toContain("Install doctl");
  });

  it("normal commands surface the missing-doctl install hint on a real ENOENT", () => {
    const res = runCliNoDoctl(["droplet", "list"], {
      env: { DIGITALOCEAN_ACCESS_TOKEN: "tok", DIGITALOCEAN_API_TOKEN: undefined },
    });
    expect(res.status).toBe(1);
    const decoded = decode(res.stdout.trim()) as Record<string, unknown>;
    expect(String(decoded.error)).toContain("doctl is not installed");
  });

  it("dashboard surfaces the missing-doctl install hint instead of empty placeholders", () => {
    const res = runCliNoDoctl([], {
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
