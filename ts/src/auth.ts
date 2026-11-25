/**
 * Authorization tiers + JSON-lines audit log.
 *
 * Contract (shared with auth/tiers.py and auth/audit.py):
 * - Tier 1 (open reads): fleet_snapshot, backlog, crew_state, status_tail,
 *   fleet_poll, peek, fleet_view, review_diff, bearings_snapshot,
 *   wake_drain, forge_detect, guard_check, remote_doctor, remote_file, remote_delta,
 *   handoff_status, harness_detect, project_mode, lock_status,
 *   lease_check, bearings_board_path, inbox_status, inbox_list,
 *   home_summary, home_summary_refresh, contributions_snapshot, contributions_pending,
 *   mail_status, mail_read, mail_check, voice_status, lint_versions,
 *   tool_update_check, vendor_auth_probe, startup_memory,
 *   startup_network_report, doc_audience_check, home_seed_validate,
 *   stow_cascade, test_isolation_list, test_run_list, pr_state,
 *   pr_poll, pr_reviewers, arm_policy_check, cd_policy_check,
 *   subagent_policy_check, supervision_instructions, quota_choose,
 *   relay_poll, public_followup_pending, public_followup_collect,
 *   tasks_list, tasks_show, tasks_ready, dispatch_resolve, sessionstart_nudge,
 *   extension_list, extension_inspect,
 *   receipt_submit, receipt_status — no approval.
 *   (receipt_submit detaches one call past the 30s budget; authority
 *   targets still need their own nested approval string.)
 * - Tier 2 (reversible steer): send_message — no approval, validated text.
 * - Tier 3 (launch-authorized writes): lifecycle_*, spawn_crew,
 *   scaffold_brief, brief_fill, decision_hold, decision_resolve,
 *   decision_release, decision_complete, review_decision,
 *   secondmate_nudge, secondmate_restart, secondmate_report,
 *   remote_control, handoff_move, voice_queue, promote_scout, arm_pr_check,
 *   and the first-mate function set: teardown_crew, merge_pr, merge_local,
 *   wake_ack, watch_checkpoint, inbox_ack, inbox_reply, backlog_receive,
 *   fleet_sync, inactive_reconcile, relay_link —
 *   explicit per-call approval (or a scoped standing grant) required.
 *   ./auth/tiers.ts is the table of record; this is a summary.
 * - Tier 4 (external sends): relay_reply, relay_dismiss, relay_followup,
 *   mail_send —
 *   approval plus relay consent inside the owning scripts.
 * - Forbidden (FORBIDDEN_TOOLS in ./auth/tiers.ts, refused before approval
 *   or grant is considered): repo_merge, daemon_start, daemon_stop,
 *   daemon_restart, watch_start, watch_stop, public_followup_emit, session
 *   launch machinery (session_start, sessionstart_run, sessionstart_cursor,
 *   session_cleanup, claude_trust, agy_trust, claude_stop_autoarm), Herdr
 *   and backend lifecycle (herdr_lab, herdr_ci_cleanup, herdr_eventwait,
 *   herdr_workspace_move, herdr_spur, backend_select), every cross-machine
 *   verb (on_execute, config_push, remote_entrypoint, remote_herdr_guard,
 *   remote_provision, remote_seed, inherit_push, remote_inherit,
 *   reap_orphans, remote_worker), and every installs mutator (bootstrap,
 *   check_register, check_unregister, agents_md_ensure, install_actionlint,
 *   install_herdr, install_shellcheck, install_treehouse, update,
 *   workflow_lint).
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Context, Effect, Layer } from "effect";
import {
  ApprovalInvalidError,
  ApprovalRequiredError,
  AuditError,
  ForbiddenToolError,
  UnknownToolError,
} from "./errors.js";

// Tier/approval/forbidden tables live in ./auth/tiers.ts (slice 23, task-8pqjb).
import {
  APPROVAL_PREFIX,
  APPROVAL_MAX_CHARS,
  TIER_OPEN,
  TIER_STEER,
  TIER_AUTHORITY,
  TIER_EXTERNAL,
  TIER_FORBIDDEN,
  Tier,
  TOOL_TIERS,
  FORBIDDEN_TOOLS,
  TIER_NAMES,
} from "./auth/tiers.js";
export {
  APPROVAL_PREFIX,
  APPROVAL_MAX_CHARS,
  TIER_OPEN,
  TIER_STEER,
  TIER_AUTHORITY,
  TIER_EXTERNAL,
  TIER_FORBIDDEN,
  Tier,
  TOOL_TIERS,
  FORBIDDEN_TOOLS,
  TIER_NAMES,
};

// Tier queries + check() live in ./auth/tier-check.ts (slice 23, task-8pqjb).
import {
  tierOf,
  requiresApproval,
  validApproval,
  approvalRef,
  CheckReason,
  check,
} from "./auth/tier-check.js";
export {
  tierOf,
  requiresApproval,
  validApproval,
  approvalRef,
  CheckReason,
  check,
};

// --- Audit log (JSON lines) ---

// Audit log primitives live in ./auth/audit-log.ts (slice 23, task-8pqjb).
import {
  AUDIT_VERSION,
  AUDIT_KEYS,
  TransportType,
  AuditLine,
  buildLine,
  formatLine,
  appendAudit,
  readAuditLines,
} from "./auth/audit-log.js";
export {
  AUDIT_VERSION,
  AUDIT_KEYS,
  TransportType,
  AuditLine,
  buildLine,
  formatLine,
  appendAudit,
  readAuditLines,
};
// Effect service + layers live in ./auth/audit-service.ts (slice 23, task-8pqjb).
import {
  AuthCheckError,
  checkEffect,
  appendAuditEffect,
  AuditApi,
  AuditService,
  AuditLive,
  makeTestAuditLayer,
} from "./auth/audit-service.js";
export {
  AuthCheckError,
  checkEffect,
  appendAuditEffect,
  AuditApi,
  AuditService,
  AuditLive,
  makeTestAuditLayer,
};
