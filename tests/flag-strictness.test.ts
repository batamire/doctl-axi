import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { existsSync, mkdtempSync, rmSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { decode } from "@toon-format/toon";
import { makeFakeDoctl, runCli } from "./helpers.js";

describe("flag strictness", () => {
  let tmp: string;
  let capture: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "doctl-axi-strict-"));
    capture = join(tmp, "args.log");
    makeFakeDoctl(tmp, "[]", capture);
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  const opts = () => ({
    fakeDir: tmp,
    homeDir: tmp,
    env: { DIGITALOCEAN_ACCESS_TOKEN: "tok", DIGITALOCEAN_API_TOKEN: undefined },
  });

  for (const bad of ["--full=true", "--full="]) {
    it(`rejects boolean value form ${bad} without calling doctl`, () => {
      const res = runCli(["droplet", "list", bad], opts());
      expect(res.status).toBe(2);
      const decoded = decode(res.stdout.trim()) as Record<string, unknown>;
      expect(decoded.code).toBe("VALIDATION_ERROR");
      expect(String(decoded.error)).toContain("--full takes no value");
      expect(existsSync(capture)).toBe(false);
    });
  }

  it("rejects --force=yes without calling doctl", () => {
    const res = runCli(["droplet", "delete", "42", "--force=yes"], opts());
    expect(res.status).toBe(2);
    const decoded = decode(res.stdout.trim()) as Record<string, unknown>;
    expect(decoded.code).toBe("VALIDATION_ERROR");
    expect(String(decoded.error)).toContain("--force takes no value");
    expect(existsSync(capture)).toBe(false);
  });

  it("rejects repeated --context in all forms", () => {
    for (const args of [
      ["droplet", "list", "--context", "a", "--context", "b"],
      ["droplet", "list", "--context=a", "--context", "b"],
      ["droplet", "list", "--context", "a", "--context=b"],
      ["droplet", "list", "--context=a", "--context=b"],
    ]) {
      const res = runCli(args, opts());
      expect(res.status, args.join(" ")).toBe(2);
      const decoded = decode(res.stdout.trim()) as Record<string, unknown>;
      expect(decoded.code).toBe("VALIDATION_ERROR");
      expect(String(decoded.error)).toContain("Duplicate flag: --context");
      expect(existsSync(capture)).toBe(false);
    }
  });

  it("rejects empty --context values (spaced and equals)", () => {
    for (const args of [
      ["droplet", "list", "--context", ""],
      ["droplet", "list", "--context="],
    ]) {
      const res = runCli(args, opts());
      expect(res.status, args.join(" ")).toBe(2);
      const decoded = decode(res.stdout.trim()) as Record<string, unknown>;
      expect(decoded.code).toBe("VALIDATION_ERROR");
      expect(String(decoded.error)).toContain("Missing value for --context");
      expect(existsSync(capture)).toBe(false);
    }
  });

  it("valid --context still works", () => {
    const res = runCli(["droplet", "list", "--context", "myctx"], opts());
    expect(res.status).toBe(0);
    const argv = readFileSync(capture, "utf-8").trim().split(/\s+/);
    expect(argv).toEqual(expect.arrayContaining(["--context", "myctx"]));
  });

  it("rejects duplicate setup hooks --check", () => {
    const res = runCli(["setup", "hooks", "--check", "--check"], opts());
    expect(res.status).toBe(2);
    const decoded = decode(res.stdout.trim()) as Record<string, unknown>;
    expect(decoded.code).toBe("VALIDATION_ERROR");
    expect(String(decoded.error)).toContain("Duplicate flag: --check");
  });

  it("rejects setup hooks --check=value instead of installing", () => {
    const res = runCli(["setup", "hooks", "--check=true"], opts());
    expect(res.status).toBe(2);
    const decoded = decode(res.stdout.trim()) as Record<string, unknown>;
    expect(decoded.code).toBe("VALIDATION_ERROR");
    expect(String(decoded.error)).toContain("--check takes no value");
  });

  it("forwards a boolean-looking flag after -- instead of rejecting it", () => {
    const res = runCli(["raw", "--", "--full=x"], opts());
    expect(res.status).toBe(0);
    const argv = readFileSync(capture, "utf-8").trim().split(/\s+/);
    expect(argv).toEqual(expect.arrayContaining(["--", "--full=x"]));
  });
});
