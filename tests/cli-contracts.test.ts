import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..");
const TSX_CLI = path.join(ROOT, "node_modules", "tsx", "dist", "cli.mjs");
const CLI_PATH = path.join(ROOT, "scripts", "cli.ts");

function runCli(args: string[]) {
  const result = spawnSync(process.execPath, [TSX_CLI, CLI_PATH, ...args], {
    cwd: ROOT,
    encoding: "utf-8",
    timeout: 15_000,
  });
  return {
    status: result.status,
    stdout: (result.stdout || "").trim(),
    stderr: (result.stderr || "").trim(),
  };
}

describe("CLI Offline Contracts & Flag Validation", () => {
  it("prints top-level and subcommand help with exit code 0", () => {
    const mainHelp = runCli(["--help"]);
    assert.equal(mainHelp.status, 0);
    assert.match(mainHelp.stdout, /discover/i);
    assert.match(mainHelp.stdout, /draft/i);
    assert.match(mainHelp.stdout, /check-ready/i);

    for (const cmd of ["models", "discover", "draft", "research", "check-ready", "publish", "backfill-listings", "spend"]) {
      const res = runCli([cmd, "--help"]);
      assert.equal(res.status, 0, `${cmd} --help should exit 0`);
      assert.match(res.stdout, new RegExp(`Usage:.*${cmd}`));
    }
  });

  it("emits strictly valid JSON on stdout with exit code 1 for invalid commands & flags", () => {
    const cases: string[][] = [
      ["unknown-command", "--json"],
      ["models", "--task", "bogus", "--json"],
      ["discover", "--niche", "knives", "--json"], // missing --query
      ["draft", "--niche", "knives", "--query", "test", "--on-conflict", "explode", "--json"],
      ["draft", "--niche", "knives", "--query", "test", "--max-items", "0", "--json"],
      ["draft", "--niche", "knives", "--query", "test", "--max-cost", "-5", "--json"],
      ["publish", "--id", "not-a-number", "--json"],
      ["check-ready", "--status", "invalid", "--json"],
    ];

    for (const args of cases) {
      const res = runCli(args);
      assert.equal(res.status, 1, `Expected exit code 1 for: ${args.join(" ")}`);
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(res.stdout) as Record<string, unknown>;
      } catch (err) {
        assert.fail(
          `Expected pure JSON on stdout for [${args.join(" ")}], got:\n${res.stdout}\n(${err})`
        );
      }
      assert.equal(parsed.ok, false);
      assert.equal(typeof parsed.error, "string");
      assert.ok((parsed.error as string).length > 0);
    }
  });
});
