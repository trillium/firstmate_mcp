/**
 * Landing-chain handlers: scout promotion, teardown, PR checks/merges,
 * repo edit/commit/push/merge, pr_open (slice 2 of the tools.ts folder
 * split, task-8pqjb; pattern: brain-ws6lr).
 *
 * Moved verbatim from src/tools.ts; the TOOLS registry entries still live in
 * tools.ts and reference these imports, and tools.ts re-exports them so the
 * `./tools.js` public surface is unchanged.
 */
import fs from "node:fs";
import path from "node:path";
import {
  DEFAULT_PR_BASE,
  MODES,
  PR_BODY_MAX_BYTES,
  PR_TITLE_MAX_CHARS,
  YOLO,
  resolveGhBin,
} from "../constants.js";
import { byteLength, ownedCall } from "../runner.js";
import { argv } from "../tools.js";
import {
  validBaseBranch,
  validBranchName,
  validCommitMessage,
  validFileContent,
  validId,
  validMergeMethod,
  validPrBody,
  validPrTitle,
  validPrUrl,
  validRelpath,
} from "../validators.js";
import type { ToolArgs, ToolContext, ToolResult } from "../tools.js";

export async function toolPromoteScout(args: ToolArgs, ctx: ToolContext): Promise<ToolResult> {
  const taskId = args["task_id"];
  const mode = args["mode"];
  const yolo = args["yolo"];
  if (!validId(taskId)) {
    return { payload: { error: "invalid task_id", expect: "short slug, no slashes" }, isError: true };
  }
  if (!MODES.includes(mode as (typeof MODES)[number])) {
    return { payload: { error: "invalid mode", expect: `must be one of ${MODES.join(", ")}` }, isError: true };
  }
  if (!YOLO.includes(yolo as (typeof YOLO)[number])) {
    return { payload: { error: "invalid yolo", expect: "must be on or off" }, isError: true };
  }
  const cmd = [path.join(ctx.binDir, "fm-promote.sh"), taskId as string, "--mode", mode as string, "--yolo", yolo as string];
  return ownedCall(cmd, "promote_scout", ctx.run);
}

/**
 * Tear down one finished task through fm-teardown.sh, which owns every safety
 * check (unlanded work, incarnation match, endpoint liveness). `legacy_record`
 * maps to --legacy-record for a record that predates spawn_gen. --force is not
 * reachable: it discards unlanded work and is in the doorway's DENIED_FLAGS.
 */
export async function toolTeardownCrew(args: ToolArgs, ctx: ToolContext): Promise<ToolResult> {
  const taskId = args["task_id"];
  const legacy = args["legacy_record"];
  if (!validId(taskId)) {
    return { payload: { error: "invalid task_id", expect: "short slug, no slashes" }, isError: true };
  }
  if (legacy !== undefined && typeof legacy !== "boolean") {
    return { payload: { error: "invalid legacy_record", expect: "boolean" }, isError: true };
  }
  const cmd = argv(
    path.join(ctx.binDir, "fm-teardown.sh"),
    taskId as string,
    ...(legacy === true ? ["--legacy-record"] : []),
  );
  const { payload, isError } = await ownedCall(cmd, "teardown refused or failed", ctx.run);
  if (isError) return { payload, isError: true };
  return { payload: { ...payload, task_id: taskId }, isError: false };
}

/**
 * Record a PR-ready task and arm its merge poll through fm-pr-check.sh
 * <task-id> <pr-url>. The script validates the URL against the forge and
 * refuses a draft; the doorway only bounds the argv.
 */
export async function toolArmPrCheck(args: ToolArgs, ctx: ToolContext): Promise<ToolResult> {
  const taskId = args["task_id"];
  const prUrl = args["pr_url"];
  if (!validId(taskId)) {
    return { payload: { error: "invalid task_id", expect: "short slug, no slashes" }, isError: true };
  }
  if (!validPrUrl(prUrl)) {
    return {
      payload: { error: "invalid pr_url", expect: "https://github.com/<owner>/<repo>/pull/<number>" },
      isError: true,
    };
  }
  const cmd = argv(path.join(ctx.binDir, "fm-pr-check.sh"), taskId as string, prUrl as string);
  const { payload, isError } = await ownedCall(cmd, "pr check refused or failed", ctx.run);
  if (isError) return { payload, isError: true };
  return { payload: { ...payload, task_id: taskId, pr_url: prUrl }, isError: false };
}

/**
 * Merge one task's pull request through the guarded fm-pr-merge.sh
 * <task-id> <pr-url> [-- --<method>]. The script owns the gates: recorded
 * PR match, green checks, yolo/hold posture. The waivers
 * (--attended-override, --allow-red, extra forge flags such as --admin) are
 * deliberately not parameters, so no approval or standing grant can merge
 * past a red check through this tool.
 */
export async function toolMergePr(args: ToolArgs, ctx: ToolContext): Promise<ToolResult> {
  const taskId = args["task_id"];
  const prUrl = args["pr_url"];
  const method = args["method"] !== undefined ? args["method"] : "squash";
  if (!validId(taskId)) {
    return { payload: { error: "invalid task_id", expect: "short slug, no slashes" }, isError: true };
  }
  if (!validPrUrl(prUrl)) {
    return {
      payload: { error: "invalid pr_url", expect: "https://github.com/<owner>/<repo>/pull/<number>" },
      isError: true,
    };
  }
  if (!validMergeMethod(method)) {
    return { payload: { error: "invalid method", expect: "must be squash, merge, or rebase" }, isError: true };
  }
  const cmd = argv(
    path.join(ctx.binDir, "fm-pr-merge.sh"),
    taskId as string,
    prUrl as string,
    "--",
    `--${method}`,
  );
  const { payload, isError } = await ownedCall(cmd, "merge refused or failed", ctx.run);
  if (isError) return { payload, isError: true };
  return { payload: { ...payload, task_id: taskId, pr_url: prUrl, method }, isError: false };
}

/**
 * Land a mode=local-only task through fm-merge-local.sh <task-id>: a
 * fast-forward of the local default branch, refused by the script when the
 * branch is not a clean fast-forward or the task is not local-only.
 */
export async function toolMergeLocal(args: ToolArgs, ctx: ToolContext): Promise<ToolResult> {
  const taskId = args["task_id"];
  if (!validId(taskId)) {
    return { payload: { error: "invalid task_id", expect: "short slug, no slashes" }, isError: true };
  }
  const cmd = argv(path.join(ctx.binDir, "fm-merge-local.sh"), taskId as string);
  const { payload, isError } = await ownedCall(cmd, "local merge refused or failed", ctx.run);
  if (isError) return { payload, isError: true };
  return { payload: { ...payload, task_id: taskId }, isError: false };
}

export async function toolRepoEdit(args: ToolArgs, ctx: ToolContext): Promise<ToolResult> {
  const relpath = args["path"];
  const content = args["content"];
  if (!validRelpath(relpath)) {
    return { payload: { error: "invalid path", expect: "home-relative path required" }, isError: true };
  }
  if (!validFileContent(content)) {
    return { payload: { error: "invalid content", expect: "string <= 256KB" }, isError: true };
  }
  const targetPath = path.resolve(ctx.dataDir, "..", relpath as string);
  try {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, content as string, "utf8");
    return {
      payload: { status: "edited", path: relpath, bytes: byteLength(content as string) },
      isError: false,
    };
  } catch (err) {
    return { payload: { error: "failed to edit file", detail: String(err) }, isError: true };
  }
}

export async function toolRepoCommit(args: ToolArgs, ctx: ToolContext): Promise<ToolResult> {
  const message = args["message"];
  if (!validCommitMessage(message)) {
    return { payload: { error: "invalid message", expect: "1..500 chars, single line required" }, isError: true };
  }
  const cmd = ["git", "commit", "-m", message as string];
  return ownedCall(cmd, "repo_commit", ctx.run);
}

export async function toolRepoPush(args: ToolArgs, ctx: ToolContext): Promise<ToolResult> {
  const branch = args["branch"];
  if (!validBranchName(branch)) {
    return { payload: { error: "invalid branch", expect: "non-default branch name, no traversal" }, isError: true };
  }
  const cmd = ["git", "push", "origin", branch as string];
  return ownedCall(cmd, "repo_push", ctx.run);
}

export async function toolRepoMerge(args: ToolArgs, ctx: ToolContext): Promise<ToolResult> {
  const branch = args["branch"];
  if (!validBranchName(branch)) {
    return { payload: { error: "invalid branch", expect: "valid branch name" }, isError: true };
  }
  const cmd = ["git", "merge", "--no-ff", "-m", `Merge branch ${branch}`, branch as string];
  return ownedCall(cmd, "repo_merge", ctx.run);
}

/**
 * Open a pull request for an already-pushed branch.
 *
 * Completes the delivery chain: repo_commit and repo_push could publish a
 * branch but nothing could open the PR, so an agent had to shell out to gh
 * outside the doorway. This tool stops at opening and never merges; landing is
 * merge_pr, a separate approval-gated call through fm-pr-merge.sh.
 */
export async function toolPrOpen(args: ToolArgs, ctx: ToolContext): Promise<ToolResult> {
  const title = args["title"];
  if (!validPrTitle(title)) {
    return {
      payload: {
        error: "invalid title",
        expect: `1..${PR_TITLE_MAX_CHARS} chars, single line required`,
      },
      isError: true,
    };
  }
  const body = args["body"];
  if (!validPrBody(body)) {
    return {
      payload: { error: "invalid body", expect: `non-empty, <= ${PR_BODY_MAX_BYTES} bytes` },
      isError: true,
    };
  }
  const head = args["head"];
  if (!validBranchName(head)) {
    return {
      payload: { error: "invalid head", expect: "non-default source branch name, no traversal" },
      isError: true,
    };
  }
  const base = args["base"] ?? DEFAULT_PR_BASE;
  if (!validBaseBranch(base)) {
    return { payload: { error: "invalid base", expect: "branch name, no traversal" }, isError: true };
  }
  const draft = args["draft"] ?? false;
  if (typeof draft !== "boolean") {
    return { payload: { error: "invalid draft", expect: "boolean" }, isError: true };
  }
  const cmd = [
    // Resolved, not a bare "gh": the serving process has a launchd PATH.
    resolveGhBin(),
    "pr",
    "create",
    "--title",
    title,
    "--body",
    body,
    "--head",
    head,
    "--base",
    base,
  ];
  if (draft) cmd.push("--draft");
  return ownedCall(cmd, "pr_open", ctx.run);
}
