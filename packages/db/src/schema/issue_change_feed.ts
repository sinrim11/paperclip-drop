import { pgTable, uuid, text, timestamp, jsonb, index, bigserial } from "drizzle-orm/pg-core";
import { companies } from "./companies.js";
import { issues } from "./issues.js";

/**
 * Append-only change journal for issue-scoped mutations.
 *
 * Powers delta sync APIs that let clients request "what changed since
 * `afterSeq`" instead of full reloads. A monotonic `change_seq` is generated
 * by the DB (bigserial) and ordered globally per company.
 *
 * Producers (services that mutate issues / comments / documents / approvals /
 * attachments) must insert a row into this table inside the **same transaction**
 * as the mutation, so consumers observe a consistent snapshot.
 *
 * Consumers query:
 *   WHERE company_id = $1 AND change_seq > $afterSeq AND change_seq <= $snapshotSeq
 * and include `snapshotSeq = max(change_seq)` in the response so clients can
 * detect gaps and request a full resync when needed.
 */
export const issueChangeFeed = pgTable(
  "issue_change_feed",
  {
    changeSeq: bigserial("change_seq", { mode: "bigint" }).primaryKey(),
    companyId: uuid("company_id").notNull().references(() => companies.id),
    issueId: uuid("issue_id").references(() => issues.id, { onDelete: "cascade" }),
    entityType: text("entity_type").notNull(), // "issue" | "comment" | "document" | "approval" | "attachment" | "relation" | "status"
    entityId: text("entity_id"),
    changeKind: text("change_kind").notNull(), // "created" | "updated" | "deleted" | "status_changed"
    actorAgentId: uuid("actor_agent_id"),
    actorUserId: text("actor_user_id"),
    summary: text("summary"),
    detailJson: jsonb("detail_json").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    companySeqIdx: index("issue_change_feed_company_seq_idx").on(table.companyId, table.changeSeq),
    companyIssueSeqIdx: index("issue_change_feed_company_issue_seq_idx").on(
      table.companyId,
      table.issueId,
      table.changeSeq,
    ),
    companyEntitySeqIdx: index("issue_change_feed_company_entity_seq_idx").on(
      table.companyId,
      table.entityType,
      table.changeSeq,
    ),
  }),
);
