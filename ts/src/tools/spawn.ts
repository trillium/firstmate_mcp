/**
 * Crew spawn + brief scaffolding. (slice 12a of the tools.ts folder split, task-8pqjb; pattern: brain-ws6lr).
 *
 * Both handlers shell out to the owning script (fm-spawn.sh, fm-brief.sh) and
 * cover the three kinds a first mate launches: a ship (delivery contract
 * required), a scout (no contract), and a secondmate (no project dir). Kept
 * out on purpose: a raw --harness launch command (closed adapter list
 * instead), --backend, --dispatch-override, and an explicit secondmate home
 * path — the script picks the home.
 */
import path from "node:path";
import { BRIEF_MODES, MODES, YOLO } from "../constants.js";
import { requireAuth } from "../grants.js";
import { ownedCall } from "../runner.js";
import { argv } from "../tools.js";
import {
  SECONDMATE_PROJECTS_MAX,
  validBranchPrefix,
  validId,
  validProject,
  validSpawnEffort,
  validSpawnHarness,
  validSpawnKind,
  validSpawnModel,
} from "../validators.js";
import type { ToolArgs, ToolContext, ToolResult } from "../tools.js";

function fail(error: string, expect: string): ToolResult {
  return { payload: { error, expect }, isError: true };
}

const PROJECT_EXPECT = "bare name or projects/<name>, no absolute paths or traversal";

/** Refuse a parameter that does not apply to the chosen kind (never silently drop it). */
function refuseInapplicable(args: ToolArgs, kind: string, names: string[]): ToolResult | null {
  for (const name of names) {
    if (args[name] !== undefined) {
      return fail(`${name} does not apply to kind=${kind}`, `omit ${name} for a ${kind}`);
    }
  }
  return null;
}

/** --harness/--model/--effort, shared by every spawn kind. */
function launchOptions(args: ToolArgs): { flags: string[] } | { refusal: ToolResult } {
  const flags: string[] = [];
  const harness = args["harness"];
  const model = args["model"];
  const effort = args["effort"];
  if (harness !== undefined) {
    if (!validSpawnHarness(harness)) {
      return { refusal: fail("invalid harness", "a named harness adapter; raw launch commands are refused") };
    }
    flags.push("--harness", harness);
  }
  if (model !== undefined) {
    if (!validSpawnModel(model)) return { refusal: fail("invalid model", "one model name token, <= 100 chars") };
    flags.push("--model", model);
  }
  if (effort !== undefined) {
    if (!validSpawnEffort(effort)) {
      return { refusal: fail("invalid effort", "one of low, medium, high, xhigh, max, ultra") };
    }
    flags.push("--effort", effort);
  }
  return { flags };
}

export async function toolSpawnCrew(args: ToolArgs, ctx: ToolContext): Promise<ToolResult> {
  const taskId = args["task_id"];
  const project = args["project"];
  const mode = args["mode"];
  const yolo = args["yolo"];
  const kind = args["kind"] !== undefined ? args["kind"] : "ship";
  const branchPrefix = args["branch_prefix"];
  if (!validId(taskId)) {
    return fail("invalid task_id", "short task id, no slashes or traversal");
  }
  if (!validSpawnKind(kind)) return fail("invalid kind", "one of ship, scout, secondmate");
  const script = path.join(ctx.binDir, "fm-spawn.sh");
  let cmd: string[];
  if (kind === "secondmate") {
    const stray = refuseInapplicable(args, kind, ["project", "mode", "yolo", "branch_prefix"]);
    if (stray) return stray;
    const opts = launchOptions(args);
    if ("refusal" in opts) return opts.refusal;
    cmd = argv(script, taskId as string, ...opts.flags, "--secondmate");
  } else {
    if (!validProject(project)) return fail("invalid project", PROJECT_EXPECT);
    if (kind === "scout") {
      const stray = refuseInapplicable(args, kind, ["mode", "yolo", "branch_prefix"]);
      if (stray) return stray;
      const opts = launchOptions(args);
      if ("refusal" in opts) return opts.refusal;
      cmd = argv(script, taskId as string, project as string, "--scout", ...opts.flags);
    } else {
      if (!(MODES as readonly unknown[]).includes(mode)) {
        return fail("invalid mode", "one of no-mistakes, direct-PR, local-only");
      }
      if (!(YOLO as readonly unknown[]).includes(yolo)) return fail("invalid yolo", "one of on, off");
      if (branchPrefix !== undefined && !validBranchPrefix(branchPrefix)) {
        return fail("invalid branch_prefix", "short prefix such as fm/, no traversal");
      }
      const opts = launchOptions(args);
      if ("refusal" in opts) return opts.refusal;
      cmd = argv(
        script,
        taskId as string,
        project as string,
        "--mode",
        mode as string,
        "--yolo",
        yolo as string,
        ...(branchPrefix !== undefined ? ["--branch-prefix", branchPrefix as string] : []),
        ...opts.flags,
      );
    }
  }
  const auth = await requireAuth("spawn_crew", args, ctx);
  if (!auth.ok) return auth.result;
  const { payload, isError } = await ownedCall(cmd, "spawn refused or failed", ctx.run);
  if (isError) return { payload, isError: true };
  if (kind === "ship") {
    return { payload: { ...payload, task_id: taskId, project, mode }, isError: false };
  }
  return {
    payload: { ...payload, task_id: taskId, kind, ...(kind === "scout" ? { project } : {}) },
    isError: false,
  };
}

export async function toolScaffoldBrief(args: ToolArgs, ctx: ToolContext): Promise<ToolResult> {
  const taskId = args["task_id"];
  const project = args["project"];
  const mode = args["mode"];
  const kind = args["kind"];
  const branchPrefix = args["branch_prefix"];
  if (!validId(taskId)) {
    return fail("invalid task_id", "short task id, no slashes or traversal");
  }
  if (kind !== undefined && !validSpawnKind(kind)) {
    return fail("invalid kind", "one of ship, scout, secondmate");
  }
  const script = path.join(ctx.binDir, "fm-brief.sh");
  if (kind === "secondmate") {
    const stray = refuseInapplicable(args, kind, ["project", "mode", "branch_prefix"]);
    if (stray) return stray;
    const projects = args["projects"];
    const noProjects = args["no_projects"];
    if (noProjects !== undefined && typeof noProjects !== "boolean") {
      return fail("invalid no_projects", "boolean");
    }
    let tail: string[];
    if (noProjects === true) {
      if (projects !== undefined) {
        return fail("invalid projects", "omit projects when no_projects is true");
      }
      tail = ["--no-projects"];
    } else {
      if (
        !Array.isArray(projects) ||
        projects.length < 1 ||
        projects.length > SECONDMATE_PROJECTS_MAX ||
        !projects.every((p) => validProject(p))
      ) {
        return fail(
          "invalid projects",
          `1..${SECONDMATE_PROJECTS_MAX} project names, or no_projects: true for a project-less charter`,
        );
      }
      tail = [...(projects as string[])];
    }
    const auth = await requireAuth("scaffold_brief", args, ctx);
    if (!auth.ok) return auth.result;
    const { payload, isError } = await ownedCall(
      argv(script, taskId as string, "--secondmate", ...tail),
      "brief refused or failed",
      ctx.run,
    );
    if (isError) return { payload, isError: true };
    return { payload: { ...payload, task_id: taskId, kind }, isError: false };
  }
  const stray = refuseInapplicable(args, kind === "scout" ? "scout" : "ship", ["projects", "no_projects"]);
  if (stray) return stray;
  if (!validProject(project)) return fail("invalid project", PROJECT_EXPECT);
  // `mode: "scout"` is the original spelling of a scout brief; `kind: "scout"`
  // is the same request. A scout carries no delivery mode, so the two must agree.
  const scout = kind === "scout" || (kind === undefined && mode === "scout");
  if (scout) {
    if (mode !== undefined && mode !== "scout") {
      return fail("mode does not apply to kind=scout", "omit mode for a scout");
    }
    if (branchPrefix !== undefined) {
      return fail("branch_prefix does not apply to kind=scout", "omit branch_prefix for a scout");
    }
  } else {
    if (!(BRIEF_MODES as readonly unknown[]).includes(mode) || mode === "scout") {
      return fail(
        "invalid mode",
        kind === "ship"
          ? "one of no-mistakes, direct-PR, local-only"
          : "one of no-mistakes, direct-PR, local-only, scout",
      );
    }
    if (branchPrefix !== undefined && !validBranchPrefix(branchPrefix)) {
      return fail("invalid branch_prefix", "short prefix such as fm/, no traversal");
    }
  }
  const auth = await requireAuth("scaffold_brief", args, ctx);
  if (!auth.ok) return auth.result;
  const base = [script, taskId as string, project as string];
  const cmd = scout
    ? argv(...base, "--scout")
    : argv(
        ...base,
        "--mode",
        mode as string,
        ...(branchPrefix !== undefined ? ["--branch-prefix", branchPrefix as string] : []),
      );
  const { payload, isError } = await ownedCall(cmd, "brief refused or failed", ctx.run);
  if (!isError) {
    return { payload: { ...payload, task_id: taskId, project, mode: scout ? "scout" : mode }, isError: false };
  }
  return { payload, isError: true };
}
