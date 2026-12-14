import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..");
const TSX_CLI = path.join(ROOT, "node_modules", "tsx", "dist", "cli.mjs");
const CLI_PATH = path.join(ROOT, "scripts", "cli.ts");

function runCliJson(args: string[]) {
  const result = spawnSync(process.execPath, [TSX_CLI, CLI_PATH, ...args, "--json"], {
    cwd: ROOT,
    encoding: "utf-8",
    timeout: 45_000,
  });
  const stdout = (result.stdout || "").trim();
  let json: Record<string, unknown>;
  try {
    json = JSON.parse(stdout) as Record<string, unknown>;
  } catch (err) {
    assert.fail(
      `CLI stdout was not valid JSON for [${args.join(" ")}]:\nSTDOUT:\n${stdout}\nSTDERR:\n${result.stderr}\n(${err})`
    );
  }
  return { status: result.status, json };
}

describe("CLI Live Non-Destructive Smoke Suite ($0 AI Spend)", () => {
  it("lists configured models for discover task", () => {
    const { status, json } = runCliJson(["models", "--task", "discover"]);
    assert.equal(status, 0);
    assert.equal(json.ok, true);
    assert.ok(Array.isArray(json.models) && json.models.length > 0);
  });

  it("returns AI spend summary cleanly", () => {
    const { status, json } = runCliJson(["spend", "--limit", "5"]);
    assert.equal(status, 0);
    assert.equal(json.ok, true);
    assert.equal(typeof json.todayUsd, "number");
    assert.equal(typeof json.last30dUsd, "number");
    assert.ok(Array.isArray(json.recentRuns));
  });

  it("audits knives readiness cleanly", () => {
    const { status, json } = runCliJson(["check-ready", "--niche", "knives", "--status", "all"]);
    assert.equal(status, 0);
    assert.equal(json.ok, true);
    const summary = json.summary as { total: number; ready: number; blocked: number };
    assert.ok(summary.total >= 10);
  });

  it("skips existing product BEFORE calling AI when --on-conflict skip is set ($0 cost)", () => {
    const { status, json } = runCliJson([
      "research",
      "--niche",
      "knives",
      "--name",
      "Wusthof Classic 8-Inch Chef's Knife",
      "--on-conflict",
      "skip",
    ]);
    assert.equal(status, 0);
    assert.equal(json.ok, true);
    assert.equal(json.action, "skipped");
    assert.equal(json.costUsd, 0);
    assert.equal((json.result as { skippedBeforeAi?: boolean })?.skippedBeforeAi, true);
  });

  it("blocks publishing an incomplete draft unless --force is passed", () => {
    // First locate any currently blocked draft dynamically so test is resilient to catalog edits
    const check = runCliJson(["check-ready", "--status", "draft"]);
    assert.equal(check.status, 0);
    const products = check.json.products as Array<{ productId: number; ready: boolean }>;
    const blocked = products.find((p) => !p.ready);
    if (!blocked) {
      // No blocked drafts exist right now; verify nonexistent ID exits cleanly with 1
      const missing = runCliJson(["publish", "--id", "9999999"]);
      assert.equal(missing.status, 1);
      assert.equal(missing.json.ok, false);
      return;
    }

    const pub = runCliJson(["publish", "--id", String(blocked.productId)]);
    assert.equal(pub.status, 1);
    assert.equal(pub.json.ok, false);
    const readiness = pub.json.readiness as { ready: boolean; missing: string[] };
    assert.equal(readiness.ready, false);
    assert.ok(readiness.missing.length > 0);
  });

  it("runs backfill-listings in --dry-run mode without DB writes", () => {
    const { status, json } = runCliJson([
      "backfill-listings",
      "--niche",
      "cheese",
      "--limit",
      "1",
      "--dry-run",
    ]);
    assert.equal(status, 0);
    assert.equal(json.ok, true);
    assert.equal(json.dryRun, true);
  });
});
