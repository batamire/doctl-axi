import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { COMMANDS, COMMAND_SUMMARY } from "../src/cli.js";
import { createSkillMarkdown } from "../src/skill.js";

// Aliases share a help entry with their canonical noun and are not listed.
const ALIASES = ["k8s", "doks"];

describe("command summary coherence", () => {
  it("COMMAND_SUMMARY lists every registered command", () => {
    const listed = COMMAND_SUMMARY.match(/commands\[\d+\]: (.*)/)![1].split(",").map((s) => s.trim().split(" ")[0]);
    const registered = Object.keys(COMMANDS).filter((c) => !ALIASES.includes(c)).sort();
    expect(listed.sort()).toEqual(registered);
    expect(COMMAND_SUMMARY).toMatch(`commands[${registered.length}]:`);
  });
});

describe("skill generation (pointer, not a copy)", () => {
  it("generated SKILL.md matches the committed file byte-for-byte", () => {
    const committed = readFileSync("skills/doctl-axi/SKILL.md", "utf-8");
    expect(createSkillMarkdown()).toBe(committed);
  });

  it("frontmatter keeps trigger-shaped metadata", () => {
    const skill = createSkillMarkdown();
    expect(skill).toContain("name: doctl-axi");
    expect(skill).toContain("user-invocable: false");
    expect(skill).toContain("category: devops");
  });

  it("SKILL.md defers command guidance to the CLI instead of embedding it", () => {
    const md = readFileSync("skills/doctl-axi/SKILL.md", "utf-8");
    expect(md).toContain("- `npx -y doctl-axi` for a dashboard");
    expect(md).toContain("npx -y doctl-axi --help");
    expect(md).toContain("npx -y doctl-axi <command> --help");
    // Duplicated surfaces drift between releases; keep them out.
    expect(md).not.toContain("commands[");
    expect(md).not.toContain("## Workflow");
    expect(md).not.toContain("## When to use");
    expect(md).not.toContain("DIGITALOCEAN_ACCESS_TOKEN");
    expect(md).not.toContain("truncated N chars");
  });
});
