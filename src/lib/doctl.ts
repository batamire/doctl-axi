import { execFile } from "node:child_process";
import { AxiError } from "axi-sdk-js";

// Doctl JSON embeds the full app spec in every deployment, so a single
// `apps list-deployments` response can exceed 10 MiB (10.3 MiB observed).
export const MAX_BUFFER = 256 * 1024 * 1024;

/**
 * Unwrap a doctl payload to an array: an array passes through; an object
 * yields the first named key holding an array; anything else is empty.
 */
export function unwrapArray(raw: unknown, ...keys: string[]): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    for (const k of keys) {
      if (Array.isArray(obj[k])) return obj[k] as unknown[];
    }
  }
  return [];
}

type ExecResult = {
  stdout: string;
  stderr: string;
  exitCode: number;
};

export function toExecResult(error: unknown, stdout: string, stderr: string): ExecResult {
  const e = (error && typeof error === "object" ? error : null) as
    | { code?: unknown; errno?: unknown; status?: unknown }
    | null;
  const out = stdout ?? "";
  const err = stderr ?? "";

  // Numeric coercion that never yields NaN: non-numeric input resolves to null.
  const asExitCode = (value: unknown): number | null => {
    if (value === null || value === undefined) return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  };

  // 1. The doctl binary itself is missing.
  if (e?.code === "ENOENT") {
    return { stdout: "", stderr: "ENOENT", exitCode: 127 };
  }
  // 2. stdout/stderr exceeded maxBuffer. The captured bytes are a truncated
  // payload, not a doctl error: never feed them to error classification.
  if (e?.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") {
    return {
      stdout: "",
      stderr: `doctl output exceeded the ${MAX_BUFFER} byte buffer`,
      exitCode: 1,
    };
  }
  // 3. Exit status reported by the spawned process.
  const status = asExitCode(e?.status);
  if (status !== null) {
    return { stdout: out, stderr: err, exitCode: status };
  }
  // 4. Numeric error code (e.g. killed by signal N).
  const code = asExitCode(e?.code);
  if (code !== null) {
    return { stdout: out, stderr: err, exitCode: code };
  }
  // 5. Numeric errno.
  const errno = asExitCode(e?.errno);
  if (errno !== null) {
    return { stdout: out, stderr: err, exitCode: errno };
  }
  // 6. Any other error (non-numeric code/errno such as "EACCES"): generic failure.
  if (e) {
    return { stdout: out, stderr: err, exitCode: 1 };
  }
  // 7. Success.
  return { stdout: out, stderr: err, exitCode: 0 };
}

function execDoctl(args: string[], env?: NodeJS.ProcessEnv): Promise<ExecResult> {
  return new Promise((resolve) => {
    execFile("doctl", args, { maxBuffer: MAX_BUFFER, env: env ?? process.env }, (error, stdout, stderr) => {
      resolve(toExecResult(error, stdout as string, stderr as string));
    });
  });
}

// A piped token must look like a single unscoped blob, not arbitrary stdin.
const STDIN_TOKEN_SHAPE = /^[A-Za-z0-9._-]{20,}$/;
const STDIN_WAIT_MS = 1000;
const STDIN_MAX_CHARS = 4096;

function acceptStdinToken(raw: string): string | undefined {
  const data = raw.trim();
  if (!data) return undefined;
  return STDIN_TOKEN_SHAPE.test(data) ? data : undefined;
}

/**
 * Read a piped token without blocking indefinitely. Waits up to
 * STDIN_WAIT_MS for a newline/EOF (or accepts a token-shaped blob already
 * received when the writer keeps the pipe open).
 */
function readStdinToken(): Promise<string | undefined> {
  if (process.stdin.isTTY) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    let data = "";
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      process.stdin.off("data", onData);
      process.stdin.off("end", onEnd);
      process.stdin.off("error", onError);
      process.stdin.pause();
      // A pending read on fd 0 keeps the event loop alive after pause();
      // unref so a writer that never closes stdin cannot stall process exit.
      if (typeof process.stdin.unref === "function") process.stdin.unref();
      resolve(acceptStdinToken(data));
    };
    const onData = (chunk: string | Buffer) => {
      data += chunk.toString();
      if (data.length > STDIN_MAX_CHARS) {
        data = "";
        finish();
        return;
      }
      if (data.includes("\n") || data.includes("\r")) finish();
    };
    const onEnd = () => finish();
    const onError = () => finish();
    const timer = setTimeout(finish, STDIN_WAIT_MS);
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", onData);
    process.stdin.on("end", onEnd);
    process.stdin.on("error", onError);
    process.stdin.resume();
    if ((process.stdin as unknown as { readableEnded?: boolean }).readableEnded) finish();
  });
}

let stdinTokenPromise: Promise<string | undefined> | undefined;

function resolveTokenFromStdin(): Promise<string | undefined> {
  if (!stdinTokenPromise) stdinTokenPromise = readStdinToken();
  return stdinTokenPromise;
}

async function resolveToken(contextFlag: string | undefined): Promise<string | undefined> {
  // Named contexts read their token from doctl's config only; `default` reads
  // the resolver chain, so stdin tokens must still reach doctl for it.
  if (contextFlag && contextFlag !== "default") return undefined;
  const access = process.env.DIGITALOCEAN_ACCESS_TOKEN;
  if (access && access.trim().length > 0) return access.trim();
  const labs = process.env.DIGITALOCEAN_API_TOKEN;
  if (labs && labs.trim().length > 0) return labs.trim();
  const stdinToken = await resolveTokenFromStdin();
  if (stdinToken) return stdinToken;
  return undefined;
}

export function mapDoctlError(detail: string): AxiError {
  const lower = detail.toLowerCase();
  if (
    lower.includes("access token is required") ||
    lower.includes("unable to initialize digitalocean api client") ||
    lower.includes("unable to authenticate") ||
    lower.includes("401")
  ) {
    return new AxiError(detail, "AUTH_MISSING", [
      "export DIGITALOCEAN_ACCESS_TOKEN=... or run: doctl auth init",
    ]);
  }
  if (lower.includes("not found") || lower.includes("404")) {
    return new AxiError(detail, "NOT_FOUND", []);
  }
  if (lower.includes("not authorized") || lower.includes("403") || lower.includes("forbidden")) {
    return new AxiError(detail, "FORBIDDEN", []);
  }
  if (lower.includes("rate limit") || lower.includes("429")) {
    return new AxiError(detail, "RATE_LIMITED", []);
  }
  return new AxiError(detail, "UNKNOWN", []);
}

function parseDetailFromErrors(json: unknown): string | null {
  if (typeof json === "object" && json !== null && "errors" in json) {
    const errors = (json as { errors?: unknown }).errors;
    if (Array.isArray(errors) && errors.length > 0) {
      const first = errors[0] as unknown;
      if (typeof first === "string") return first;
      if (typeof first === "object" && first !== null && "detail" in first) {
        const d = (first as { detail?: unknown }).detail;
        if (typeof d === "string") return d;
      }
      try {
        return JSON.stringify(first);
      } catch {
        return String(first);
      }
    }
  }
  return null;
}

export const DOCTL_MISSING_MESSAGE = "doctl is not installed or not on PATH";

export function isDoctlMissingError(error: unknown): boolean {
  return error instanceof AxiError && error.code === "UNKNOWN" && error.message === DOCTL_MISSING_MESSAGE;
}

export async function doctlRaw(baseArgs: string[], contextFlag?: string): Promise<ExecResult> {
  const token = await resolveToken(contextFlag);
  const args: string[] = [];
  if (contextFlag) args.push("--context", contextFlag);
  args.push(...baseArgs);
  if (!args.includes("--output")) args.push("--output", "json");
  // Never put the token in argv (visible in ps/proc cmdline); hand it to the
  // child through the env var doctl reads natively.
  const env = token ? { ...process.env, DIGITALOCEAN_ACCESS_TOKEN: token } : undefined;
  const result = await execDoctl(args, env);
  if (result.stderr === "ENOENT" || result.exitCode === 127) {
    throw new AxiError(DOCTL_MISSING_MESSAGE, "UNKNOWN", [
      "Install doctl: https://docs.digitalocean.com/reference/doctl/how-to/install/",
    ]);
  }
  return result;
}

export async function doctlJson<T>(baseArgs: string[], contextFlag?: string): Promise<T> {
  const result = await doctlRaw(baseArgs, contextFlag);

  const combined = (result.stdout + result.stderr).trim();
  // Try to parse stdout as JSON even when exitCode !=0, because errors are JSON on stdout
  let parsed: unknown = null;
  let parsedText = result.stdout.trim();
  if (parsedText.length > 0) {
    try {
      parsed = JSON.parse(parsedText);
    } catch {
      // not JSON, maybe text error
    }
  }
  if (parsed === null && combined.length > 0) {
    try {
      parsed = JSON.parse(combined);
    } catch {}
  }

  const detail = parsed !== null ? parseDetailFromErrors(parsed) : null;
  if (detail !== null) {
    throw mapDoctlError(detail);
  }

  // If exitCode !=0 but no errors field, treat as error
  if (result.exitCode !== 0) {
    const msg = combined.length > 0 ? combined : `doctl exited with code ${result.exitCode}`;
    throw mapDoctlError(msg);
  }

  if (parsed === null) {
    // empty or not JSON: try stdout
    if (parsedText.length === 0) {
      return [] as unknown as T;
    }
    throw new AxiError(`Failed to parse doctl output: ${parsedText.slice(0, 200)}`, "UNKNOWN", []);
  }

  return parsed as T;
}

// Delete seam: upstream 404 on a delete resolves to null so callers can report
// an idempotent no-op success instead of an error. Other errors rethrow.
export async function doctlDelete<T>(baseArgs: string[], contextFlag?: string): Promise<T | null> {
  try {
    return await doctlJson<T>(baseArgs, contextFlag);
  } catch (err) {
    if (err instanceof AxiError && err.code === "NOT_FOUND") return null;
    throw err;
  }
}
