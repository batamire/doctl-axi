import { encode } from "@toon-format/toon";

/** Global flags available on every command family (documented once per block). */
export const GLOBAL_FLAGS: Record<string, string> = {
  "--context": "doctl context name (place after the command)",
  "--help, -h": "Show help for a command",
  "--version": "Show version (top level only)",
};

export type FlagSpecs = Record<string, readonly string[]>;

export interface HelpSpec {
  command: string;
  description: string;
  usage: string;
  subcommands?: Record<string, string>;
  verbs?: Record<string, string>;
  /** Explicit flag help for commands with an open-ended flag surface (raw). */
  flags?: Record<string, string>;
  /** Accepted flags per subcommand; rendered into the flat flags map. */
  flagSpecs?: FlagSpecs;
  /** One-line description for every flag named in flagSpecs. */
  flagDocs?: Record<string, string>;
  examples: string[];
}

/**
 * Render one family's help: TOON, trailing newline, no empty sections, global
 * flags listed once, and every accepted flag annotated with the subcommands
 * that accept it (so accepted flags cannot drift out of help).
 */
export function familyHelp(spec: HelpSpec): string {
  if (spec.flags && spec.flagSpecs) {
    throw new Error(`familyHelp(${spec.command}): pass flags or flagSpecs, not both`);
  }
  const body: Record<string, unknown> = {
    command: spec.command,
    description: spec.description,
    usage: spec.usage,
  };
  if (spec.subcommands && Object.keys(spec.subcommands).length > 0) {
    body.subcommands = spec.subcommands;
  }
  if (spec.verbs && Object.keys(spec.verbs).length > 0) body.verbs = spec.verbs;
  if (spec.flags) body.flags = spec.flags;
  if (spec.flagSpecs) {
    const labels = Object.keys(spec.flagSpecs);
    const ordered: string[] = [];
    for (const label of labels) {
      for (const flag of spec.flagSpecs[label] ?? []) {
        if (!ordered.includes(flag)) ordered.push(flag);
      }
    }
    const docs = spec.flagDocs ?? {};
    const flags: Record<string, string> = {};
    for (const flag of ordered) {
      const base = docs[flag];
      if (!base) throw new Error(`familyHelp(${spec.command}): missing flagDocs for ${flag}`);
      const acceptedBy = labels.filter((label) => spec.flagSpecs![label]!.includes(flag));
      flags[flag] = `${acceptedBy.join(", ")}: ${base}`;
    }
    if (Object.keys(flags).length > 0) body.flags = flags;
  }
  body.global_flags = GLOBAL_FLAGS;
  body.examples = spec.examples;
  return `${encode(body)}\n`;
}
