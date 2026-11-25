/**
 * Registry fragment: first-mate supervision (task-fm-mcp-full).
 *
 * The acknowledgement, checkpoint, inbox, forge and brief-fill steps between
 * spawn and landing. Every write here is Tier 3 (ts/src/auth/tiers.ts).
 */
import {
  toolBriefFill,
  toolForgeDetect,
  toolInboxAck,
  toolInboxReply,
  toolWakeAck,
  toolWatchCheckpoint,
} from "../supervise.js";
import { approvalSchema } from "./shared.js";
import type { ToolDef } from "./shared.js";

export const SuperviseRegistry: Record<string, ToolDef> = {
  wake_ack: {
    description:
      "Authority write: acknowledge handled wakes via fm-wake-drain.sh --ack-through, using the sequence and recovery generation the preceding wake_drain reported.",
    inputSchema: approvalSchema({
      sequence: { type: "integer", minimum: 0, description: "Highest handled wake sequence" },
      recovery_generation: {
        type: "string",
        description: "Recovery generation from the WAKE_ACK_REQUIRED line",
      },
    }),
    handler: toolWakeAck,
  },
  watch_checkpoint: {
    description:
      "Authority write: run one bounded foreground watcher checkpoint via fm-watch-checkpoint.sh. Returns wake:true with the watcher output, or wake:false when quiet. Over 25 seconds, submit through receipt_submit.",
    inputSchema: approvalSchema(
      {
        seconds: {
          type: "integer",
          minimum: 1,
          maximum: 170,
          default: 20,
          description: "Checkpoint bound in seconds",
        },
      },
      [],
    ),
    handler: toolWatchCheckpoint,
  },
  inbox_ack: {
    description: "Authority write: acknowledge handled inbox notes via fm-inbox.sh drain --ack.",
    inputSchema: approvalSchema({
      ids: {
        type: "array",
        items: { type: "string" },
        minItems: 1,
        maxItems: 50,
        description: "Note ids from inbox_list",
      },
    }),
    handler: toolInboxAck,
  },
  inbox_reply: {
    description: "Authority write: record a reply to one inbox note via fm-inbox.sh reply.",
    inputSchema: approvalSchema({
      id: { type: "string", description: "Note id from inbox_list" },
      text: { type: "string", description: "Reply, single line 1..2000 chars" },
    }),
    handler: toolInboxReply,
  },
  forge_detect: {
    description:
      "Read-only: report the forge a project clone points at via fm-forge-detect.sh (proposal only, reads git config).",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Bare name or projects/<name>" },
      },
      required: ["project"],
      additionalProperties: false,
    },
    handler: toolForgeDetect,
  },
  brief_fill: {
    description:
      "Authority write: fill the {TASK} and {FIRSTMATE_SPEC} placeholders of a brief scaffolded by scaffold_brief, so spawn_crew accepts it. Never overwrites a filled brief.",
    inputSchema: approvalSchema(
      {
        task_id: { type: "string" },
        task: { type: "string", description: "Captain's intent (or secondmate charter), <= 16000 chars" },
        spec: { type: "string", description: "Firstmate spec, <= 16000 chars; omit for a secondmate charter" },
      },
      ["task_id"],
    ),
    handler: toolBriefFill,
  },
};
