/**
 * First-mate supervision handlers (task-fm-mcp-full): the acknowledgement,
 * checkpoint, inbox and brief-fill steps a first mate takes by hand between
 * spawn and landing.
 *
 * Every script-backed handler shells out to the owning fm-*.sh and passes its
 * output through; none reimplements what the script decides. brief_fill is
 * the one doorway-native tool here: no script fills a scaffolded brief (the
 * first mate edits the file), and fm-spawn.sh refuses a brief that still
 * carries a placeholder, so without it a brief scaffolded through the doorway
 * could never be spawned through the doorway.
 */
import fs from "node:fs";
import path from "node:path";
import { byteLength, ownedCall } from "../runner.js";
import { argv } from "../tools.js";
import {
  INBOX_ACK_MAX_IDS,
  INBOX_REPLY_MAX_CHARS,
  WATCH_CHECKPOINT_DEFAULT_S,
  WATCH_CHECKPOINT_MAX_S,
  validBriefFillText,
  validCheckpointSeconds,
  validId,
  validIdList,
  validNonnegInt,
  validProject,
  validRecoveryGeneration,
  validSingleLine,
} from "../validators.js";
import type { ToolArgs, ToolContext, ToolResult } from "../tools.js";

const TASK_PLACEHOLDER = "{TASK}";
const SPEC_PLACEHOLDER = "{FIRSTMATE_SPEC}";

function fail(error: string, expect: string): ToolResult {
  return { payload: { error, expect }, isError: true };
}

function homeOf(ctx: ToolContext): string {
  return path.normalize(path.join(ctx.stateDir, ".."));
}

/**
 * Acknowledge handled wakes: fm-wake-drain.sh --ack-through <sequence>
 * --recovery-generation <generation>. Both values come from the
 * WAKE_ACK_REQUIRED line the preceding wake_drain printed; the script refuses
 * a cutoff or generation it did not present.
 */
export async function toolWakeAck(args: ToolArgs, ctx: ToolContext): Promise<ToolResult> {
  const sequence = validNonnegInt(args["sequence"]);
  const generation = args["recovery_generation"];
  if (sequence === null) {
    return fail("invalid sequence", "non-negative integer from the WAKE_ACK_REQUIRED line");
  }
  if (!validRecoveryGeneration(generation)) {
    return fail("invalid recovery_generation", "generation token from the WAKE_ACK_REQUIRED line");
  }
  const { payload, isError } = await ownedCall(
    argv(
      path.join(ctx.binDir, "fm-wake-drain.sh"),
      "--ack-through",
      String(sequence),
      "--recovery-generation",
      generation,
    ),
    "wake ack refused or failed",
    ctx.run,
  );
  if (isError) return { payload, isError: true };
  return { payload: { ...payload, sequence, recovery_generation: generation }, isError: false };
}

/**
 * One bounded foreground watcher checkpoint: fm-watch-checkpoint.sh
 * --seconds <n>. Exit 0 is an actionable wake (watcher output passed
 * through); exit 124 is the script's quiet-checkpoint result and is returned
 * as a non-error with `wake: false`.
 *
 * Refused on a home opted into config/supervision-host: there the script
 * parks a supervision host for up to an hour instead of running the watcher,
 * which no bounded call can own.
 */
export async function toolWatchCheckpoint(args: ToolArgs, ctx: ToolContext): Promise<ToolResult> {
  const seconds = args["seconds"] !== undefined ? args["seconds"] : WATCH_CHECKPOINT_DEFAULT_S;
  if (!validCheckpointSeconds(seconds)) {
    return fail("invalid seconds", `integer 1..${WATCH_CHECKPOINT_MAX_S}`);
  }
  if (fs.existsSync(path.join(homeOf(ctx), "config", "supervision-host"))) {
    return {
      payload: {
        error: "watch_checkpoint unavailable on a supervision-host home",
        detail:
          "config/supervision-host makes the checkpoint park a supervision host past any bounded call; supervise this home from its own session",
      },
      isError: true,
    };
  }
  const { payload, isError } = await ownedCall(
    argv(path.join(ctx.binDir, "fm-watch-checkpoint.sh"), "--seconds", String(seconds)),
    "watch checkpoint failed",
    ctx.run,
  );
  if (!isError) return { payload: { ...payload, wake: true, seconds }, isError: false };
  if (payload["exit"] === 124) {
    return {
      payload: {
        ok: true,
        wake: false,
        seconds,
        stdout: payload["stdout"],
        stderr: payload["stderr"],
      },
      isError: false,
    };
  }
  return { payload, isError: true };
}

/** Acknowledge handled inbox notes: fm-inbox.sh drain --ack <id>... */
export async function toolInboxAck(args: ToolArgs, ctx: ToolContext): Promise<ToolResult> {
  const ids = validIdList(args["ids"], INBOX_ACK_MAX_IDS);
  if (ids === null) {
    return fail("invalid ids", `1..${INBOX_ACK_MAX_IDS} note ids, each a short slug`);
  }
  const { payload, isError } = await ownedCall(
    argv(path.join(ctx.binDir, "fm-inbox.sh"), "drain", "--ack", ...ids),
    "inbox ack refused or failed",
    ctx.run,
  );
  if (isError) return { payload, isError: true };
  return { payload: { ...payload, ids }, isError: false };
}

/** Reply to one inbox note: fm-inbox.sh reply <id> <text>. */
export async function toolInboxReply(args: ToolArgs, ctx: ToolContext): Promise<ToolResult> {
  const id = args["id"];
  const text = args["text"];
  if (!validId(id)) return fail("invalid id", "note id, short slug");
  // A lone "-" tells the script to read the reply from stdin, and a leading
  // "-" is flag-shaped; neither is a reply.
  if (!validSingleLine(text, INBOX_REPLY_MAX_CHARS) || text.startsWith("-") || text.trim() === "") {
    return fail(
      "invalid text",
      `single line, 1..${INBOX_REPLY_MAX_CHARS} chars, not starting with '-'`,
    );
  }
  const { payload, isError } = await ownedCall(
    argv(path.join(ctx.binDir, "fm-inbox.sh"), "reply", id, text),
    "inbox reply refused or failed",
    ctx.run,
  );
  if (isError) return { payload, isError: true };
  return { payload: { ...payload, id }, isError: false };
}

/**
 * Proposal-only forge read: fm-forge-detect.sh <clone-dir>. The clone is
 * named as a project (bare name or projects/<name>) and resolved under this
 * home's projects/, so the caller can never point the script at another tree.
 */
export async function toolForgeDetect(args: ToolArgs, ctx: ToolContext): Promise<ToolResult> {
  const project = args["project"];
  if (!validProject(project)) {
    return fail("invalid project", "bare name or projects/<name>, no absolute paths or traversal");
  }
  const home = homeOf(ctx);
  const rel = (project as string).startsWith("projects/") ? (project as string) : path.join("projects", project as string);
  const cloneDir = path.normalize(path.join(home, rel));
  if (!cloneDir.startsWith(path.join(home, "projects") + path.sep)) {
    return fail("invalid project", "a clone under this home's projects/");
  }
  const { payload, isError } = await ownedCall(
    argv(path.join(ctx.binDir, "fm-forge-detect.sh"), cloneDir),
    "forge detect failed",
    ctx.run,
  );
  if (isError) return { payload, isError: true };
  return { payload: { ...payload, project }, isError: false };
}

/**
 * Fill the scaffold placeholders of data/<task_id>/brief.md: `{TASK}`
 * (captain's intent, or the charter of a secondmate brief) and
 * `{FIRSTMATE_SPEC}`. Bounded on purpose: it only replaces placeholders that
 * are present, refuses a brief with none left (never overwrites a filled
 * brief), refuses to leave one behind, and writes atomically.
 */
export async function toolBriefFill(args: ToolArgs, ctx: ToolContext): Promise<ToolResult> {
  const taskId = args["task_id"];
  const task = args["task"];
  const spec = args["spec"];
  if (!validId(taskId)) return fail("invalid task_id", "short task id, no slashes or traversal");
  if (task !== undefined && !validBriefFillText(task)) {
    return fail("invalid task", "non-empty text <= 16000 chars with no scaffold placeholder");
  }
  if (spec !== undefined && !validBriefFillText(spec)) {
    return fail("invalid spec", "non-empty text <= 16000 chars with no scaffold placeholder");
  }
  const dataDir = path.normalize(ctx.dataDir);
  const briefPath = path.join(dataDir, taskId, "brief.md");
  let original: string;
  try {
    // The brief and its task directory must be real entries inside this
    // home's data/: a link there would move the write somewhere else.
    if (fs.lstatSync(path.dirname(briefPath)).isSymbolicLink() || !fs.lstatSync(briefPath).isFile()) {
      return fail("brief is not a regular file", "data/<task_id>/brief.md scaffolded by scaffold_brief");
    }
    original = fs.readFileSync(briefPath, "utf8");
  } catch {
    return fail("no brief for this task", "run scaffold_brief first; it writes data/<task_id>/brief.md");
  }
  const hasTask = original.includes(TASK_PLACEHOLDER);
  const hasSpec = original.includes(SPEC_PLACEHOLDER);
  if (!hasTask && !hasSpec) {
    return fail("brief has no placeholder left", "a freshly scaffolded brief; a filled brief is never overwritten");
  }
  if (hasTask && task === undefined) return fail("missing task", "text for the {TASK} placeholder");
  if (hasSpec && spec === undefined) return fail("missing spec", "text for the {FIRSTMATE_SPEC} placeholder");
  if (!hasTask && task !== undefined) return fail("task does not apply", "this brief has no {TASK} placeholder left");
  if (!hasSpec && spec !== undefined) {
    return fail("spec does not apply", "this brief has no {FIRSTMATE_SPEC} placeholder");
  }
  let filled = original;
  const replaced: string[] = [];
  if (hasTask) {
    filled = filled.split(TASK_PLACEHOLDER).join(task as string);
    replaced.push(TASK_PLACEHOLDER);
  }
  if (hasSpec) {
    filled = filled.split(SPEC_PLACEHOLDER).join(spec as string);
    replaced.push(SPEC_PLACEHOLDER);
  }
  const tmp = `${briefPath}.fill-${process.pid}-${Date.now()}`;
  try {
    fs.writeFileSync(tmp, filled, { encoding: "utf8", mode: fs.statSync(briefPath).mode & 0o777, flag: "wx" });
    fs.renameSync(tmp, briefPath);
  } catch (err) {
    try {
      fs.unlinkSync(tmp);
    } catch {
      // nothing staged to remove
    }
    return { payload: { error: "failed to fill brief", detail: String(err) }, isError: true };
  }
  return {
    payload: {
      status: "filled",
      task_id: taskId,
      path: path.join("data", taskId, "brief.md"),
      replaced,
      bytes: byteLength(filled),
    },
    isError: false,
  };
}
