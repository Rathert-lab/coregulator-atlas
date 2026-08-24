CREATE TABLE `page_metrics` (
	`key` text PRIMARY KEY NOT NULL,
	`total_count` integer DEFAULT 0 NOT NULL,
	`updated_at` text NOT NULL
);
