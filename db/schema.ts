import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const pageMetrics = sqliteTable("page_metrics", {
  key: text("key").primaryKey(),
  totalCount: integer("total_count").notNull().default(0),
  updatedAt: text("updated_at").notNull(),
});
