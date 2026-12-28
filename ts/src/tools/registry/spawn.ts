/**
 * Registry fragment: spawn (slice 16 of the tools.ts folder split, task-8pqjb).
 *
 * Moved verbatim from the TOOLS literal in src/tools.ts. Key order
 * within this fragment matches the canonical order; index.ts spreads
 * fragments in canonical order so tools/list output is unchanged.
 */
import { lifecycleTool } from "../digests-write.js";
import { toolSpawnCrew, toolScaffoldBrief } from "../spawn.js";
import { BRIEF_MODES, MODES } from "../../constants.js";
import { SPAWN_EFFORTS, SPAWN_HARNESSES, SPAWN_KINDS } from "../../validators.js";
import { approvalSchema, idApprovalSchema } from "./shared.js";
import type { ToolDef } from "./shared.js";

export const SpawnRegistry: Record<string, ToolDef> = {
  lifecycle_interrupt: {
    description:
      "Authority write: deliver the harness interrupt sequence to one crew; agent keeps running.",
    inputSchema: idApprovalSchema(),
    handler: (args, ctx) => lifecycleTool(args, ctx, "interrupt", false),
  },
  lifecycle_exit: {
    description:
      "Authority write: stop one agent, preserving its endpoint, worktree, and uncommitted changes.",
    inputSchema: idApprovalSchema(),
    handler: (args, ctx) => lifecycleTool(args, ctx, "exit", false),
  },
  lifecycle_relaunch: {
    description:
      "Authority write: transactionally replace one running agent in the same endpoint and worktree.",
    inputSchema: approvalSchema({
      id: { type: "string", description: "Task id" },
      note: { type: "string", description: "Progress note, single line 1..500 chars" },
    }),
    handler: (args, ctx) => lifecycleTool(args, ctx, "relaunch", true),
  },
  lifecycle_suspend: {
    description: "Authority write: park one persistent secondmate with a durable note.",
    inputSchema: approvalSchema({
      id: { type: "string", description: "Task id" },
      note: { type: "string", description: "Park note, single line 1..500 chars" },
    }),
    handler: (args, ctx) => lifecycleTool(args, ctx, "suspend", true),
  },
  lifecycle_resume: {
    description: "Authority write: restore one parked secondmate with a durable note.",
    inputSchema: approvalSchema({
      id: { type: "string", description: "Task id" },
      note: { type: "string", description: "Resume note, single line 1..500 chars" },
    }),
    handler: (args, ctx) => lifecycleTool(args, ctx, "resume", true),
  },
  spawn_crew: {
    description:
      "Authority write: spawn one direct report via fm-spawn.sh. kind=ship (default) needs project, mode and yolo; kind=scout needs project only; kind=secondmate needs neither.",
    inputSchema: approvalSchema(
      {
        task_id: { type: "string" },
        kind: { type: "string", enum: [...SPAWN_KINDS], default: "ship" },
        project: { type: "string", description: "Bare name or projects/<name> (ship, scout)" },
        mode: { type: "string", enum: [...MODES], description: "Delivery mode (ship only)" },
        yolo: { type: "string", enum: ["on", "off"], description: "Ship only" },
        branch_prefix: { type: "string", description: "Ship-branch prefix such as fm/ (ship only)" },
        harness: { type: "string", enum: [...SPAWN_HARNESSES] },
        model: { type: "string", description: "Model name token" },
        effort: { type: "string", enum: [...SPAWN_EFFORTS] },
      },
      ["task_id"],
    ),
    handler: toolSpawnCrew,
  },
  scaffold_brief: {
    description:
      "Authority write: scaffold one brief via fm-brief.sh; does not launch anything. Ship and scout briefs need project (and mode for a ship); kind=secondmate needs projects or no_projects. Fill the placeholders with brief_fill.",
    inputSchema: approvalSchema(
      {
        task_id: { type: "string" },
        kind: { type: "string", enum: [...SPAWN_KINDS] },
        project: { type: "string", description: "Bare name or projects/<name> (ship, scout)" },
        mode: { type: "string", enum: [...BRIEF_MODES] },
        branch_prefix: { type: "string", description: "Ship-branch prefix such as fm/ (ship only)" },
        projects: {
          type: "array",
          items: { type: "string" },
          minItems: 1,
          maxItems: 16,
          description: "Projects a secondmate charter covers (kind=secondmate)",
        },
        no_projects: { type: "boolean", description: "Project-less secondmate charter" },
      },
      ["task_id"],
    ),
    handler: toolScaffoldBrief,
  },
};
