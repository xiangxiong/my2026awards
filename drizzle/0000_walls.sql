CREATE TABLE `ma_events` (
	`id` text PRIMARY KEY NOT NULL,
	`event` text NOT NULL,
	`wall_id` text,
	`actor` text,
	`detail` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `ma_wall_events` ON `ma_events` (`wall_id`);--> statement-breakpoint
CREATE INDEX `ma_event_period` ON `ma_events` (`event`,`created_at`);--> statement-breakpoint
CREATE TABLE `ma_limits` (
	`hash` text PRIMARY KEY NOT NULL,
	`hits` integer NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `ma_limits_expiry` ON `ma_limits` (`expires_at`);--> statement-breakpoint
CREATE TABLE `ma_owners` (
	`wall_id` text NOT NULL,
	`session_hash` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`wall_id`, `session_hash`),
	FOREIGN KEY (`wall_id`) REFERENCES `ma_walls`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `ma_owner_lookup` ON `ma_owners` (`session_hash`);--> statement-breakpoint
CREATE TABLE `ma_referrals` (
	`wall_id` text PRIMARY KEY NOT NULL,
	`source_wall_id` text NOT NULL,
	`channel` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`wall_id`) REFERENCES `ma_walls`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`source_wall_id`) REFERENCES `ma_walls`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `ma_origin_wall` ON `ma_referrals` (`source_wall_id`);--> statement-breakpoint
CREATE TABLE `ma_reports` (
	`trophy_id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`trophy_id`) REFERENCES `ma_trophies`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `ma_trophies` (
	`id` text PRIMARY KEY NOT NULL,
	`wall_id` text NOT NULL,
	`award_id` text,
	`note` text,
	`anonymous` integer NOT NULL,
	`signature` text,
	`sender_hash` text NOT NULL,
	`request_hash` text NOT NULL,
	`created_at` integer NOT NULL,
	`opened_at` integer,
	`state` text DEFAULT 'active' NOT NULL,
	`removed_at` integer,
	FOREIGN KEY (`wall_id`) REFERENCES `ma_walls`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "ma_valid_state" CHECK("ma_trophies"."state" IN ('active','withdrawn','blocked')),
	CONSTRAINT "ma_no_anonymous_signature" CHECK("ma_trophies"."anonymous"=0 OR "ma_trophies"."signature" IS NULL)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ma_trophy_request` ON `ma_trophies` (`wall_id`,`sender_hash`,`request_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `ma_sender_slot` ON `ma_trophies` (`wall_id`,`sender_hash`) WHERE "ma_trophies"."state" <> 'withdrawn';--> statement-breakpoint
CREATE INDEX `ma_active_slots` ON `ma_trophies` (`wall_id`,`state`);--> statement-breakpoint
CREATE TABLE `ma_walls` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`request_hash` text NOT NULL,
	`name` text,
	`recovery_hash` text,
	`year` integer NOT NULL,
	`theme` text NOT NULL,
	`predictions` text,
	`mode` text NOT NULL,
	`time_zone` text,
	`unlock_at` integer,
	`capacity` integer NOT NULL,
	`gold_at` integer,
	`first_award_at` integer,
	`created_at` integer NOT NULL,
	`closed_at` integer,
	`deleted_at` integer,
	CONSTRAINT "ma_mode" CHECK(("ma_walls"."mode" = 'anytime' AND "ma_walls"."unlock_at" IS NULL) OR ("ma_walls"."mode" = 'nye' AND "ma_walls"."unlock_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ma_walls_code_unique` ON `ma_walls` (`code`);--> statement-breakpoint
CREATE UNIQUE INDEX `ma_walls_request_hash_unique` ON `ma_walls` (`request_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `ma_walls_recovery_hash_unique` ON `ma_walls` (`recovery_hash`);