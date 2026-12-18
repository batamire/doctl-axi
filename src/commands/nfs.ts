import { suggest } from "../lib/suggestions.js";
import { AxiError } from "axi-sdk-js";
import { doctlJson, unwrapArray } from "../lib/doctl.js";
import { projectFields } from "../lib/mappers/common.js";
import { toNfsToon } from "../lib/mappers/nfs.js";
import { encode } from "@toon-format/toon";
import { parseFields, rejectUnknownFlags, takeBoolFlag, takeFlagValue, type DoctlContext } from "../lib/args.js";
import { familyHelp } from "../lib/help.js";

const ALLOWED_FIELDS = ["id", "name", "region", "status"];

const ALLOWED_FLAGS = ["--full", "--fields"];

export const NFS_FLAG_SPECS: Record<string, string[]> = {
  list: ALLOWED_FLAGS,
  get: ALLOWED_FLAGS,
};

export const NFS_HELP = familyHelp({
  command: "nfs",
  description: "Manage NFS file shares",
  usage: "doctl-axi nfs <subcommand> [flags]",
  subcommands: { list: "List NFS shares", get: "Get an NFS share by id" },
  flagSpecs: NFS_FLAG_SPECS,
  flagDocs: {
    "--full": "Disable truncation (show complete field values)",
    "--fields": "Comma-separated fields to display (id,name,region,status)",
  },
  examples: ["doctl-axi nfs list", "doctl-axi nfs list --fields id,name", "doctl-axi nfs get <id>"],
});


export async function nfsCommand(args: string[], ctx?: DoctlContext): Promise<string> {
  const sub = args[0];
  if (!sub || sub.startsWith("-")) {
    if (sub === "--help" || sub === "-h") return NFS_HELP;
    throw new AxiError("Missing subcommand for nfs", "VALIDATION_ERROR", ["Available: list, get", "Run `doctl-axi nfs --help`"]);
  }
  if (sub === "--help" || sub === "-h") return NFS_HELP;
  if (sub === "list") return nfsList(args.slice(1), ctx);
  if (sub === "get") return nfsGet(args.slice(1), ctx);
  throw new AxiError(`Unknown subcommand: ${sub}`, "VALIDATION_ERROR", ["Available: list, get", "Run `doctl-axi nfs --help`"]);
}

async function nfsList(rawArgs: string[], ctx?: DoctlContext): Promise<string> {
  if (rawArgs.includes("--help") || rawArgs.includes("-h")) return NFS_HELP;
  rejectUnknownFlags(rawArgs, ALLOWED_FLAGS, "Run `doctl-axi nfs list --help` for available flags");
  const args = [...rawArgs];
  const full = takeBoolFlag(args, "--full");
  const fieldsArg = takeFlagValue(args, "--fields");
  if (args.length > 0) throw new AxiError(`Unexpected argument: ${args[0]}`, "VALIDATION_ERROR", ["Run `doctl-axi nfs list --help`"]);
  const fields = parseFields(fieldsArg, ALLOWED_FIELDS);
  // try primary doctl nfs list, fallback to compute nfs if needed via wrapper? For now use nfs list
  const raw = await doctlJson<unknown>(["nfs", "list"], ctx?.context);
  const rawArray: unknown[] = unwrapArray(raw, "shares", "nfs");
  if (rawArray.length === 0) return "0 nfs shares";
  const mapped = rawArray.map((item) => toNfsToon(item as never, full));
  const filtered = projectFields(mapped as unknown as Record<string, unknown>[], fields);
  const available = mapped.filter((d) => d.status === "available").length;
  const payload: Record<string, unknown> = {
    count: `${mapped.length}`,
    status: `available ${available}/${mapped.length}`,
    nfs: filtered,
    help: [suggest(ctx, `nfs get ${mapped[0].id}`, "for detail"), suggest(ctx, "nfs list --full", "for complete fields")],
  };
  return encode(payload);
}

async function nfsGet(rawArgs: string[], ctx?: DoctlContext): Promise<string> {
  if (rawArgs.includes("--help") || rawArgs.includes("-h")) return NFS_HELP;
  const args = [...rawArgs];
  rejectUnknownFlags(args, ALLOWED_FLAGS, "Run `doctl-axi nfs get --help` for available flags");
  const full = takeBoolFlag(args, "--full");
  const fieldsArg = takeFlagValue(args, "--fields");
  const fields = parseFields(fieldsArg, ALLOWED_FIELDS);
  const id = args[0];
  if (!id) throw new AxiError("Missing id for nfs get", "VALIDATION_ERROR", ["Usage: doctl-axi nfs get <id>"]);
  if (args.length > 1) throw new AxiError(`Unexpected argument: ${args[1]}`, "VALIDATION_ERROR", ["Run `doctl-axi nfs get --help`"]);
  const raw = await doctlJson<unknown>(["nfs", "get", id], ctx?.context);
  const unwrapped = Array.isArray(raw) ? (raw[0] as unknown) : raw;
  const obj = unwrapped !== null && typeof unwrapped === "object" && "share" in (unwrapped as Record<string, unknown>)
    ? ((unwrapped as Record<string, unknown>).share as unknown)
    : unwrapped;
  const mapped = toNfsToon(obj as never, full);
  const filtered = projectFields([mapped as unknown as Record<string, unknown>], fields)[0];
  return encode({ nfs: filtered as unknown as Record<string, unknown>, help: [suggest(ctx, "doctl-axi nfs list", "for overview")] });
}
