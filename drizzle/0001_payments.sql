CREATE TABLE `ma_orders` (
	`id` text PRIMARY KEY NOT NULL,
	`wall_id` text NOT NULL,
	`site` text NOT NULL,
	`mode` text NOT NULL,
	`merchant_id` text NOT NULL,
	`store_id` text NOT NULL,
	`product_id` text NOT NULL,
	`sku` text NOT NULL,
	`amount` integer NOT NULL,
	`currency` text NOT NULL,
	`binding` text NOT NULL,
	`status` text NOT NULL,
	`checkout_url` text,
	`provider_order_id` text,
	`payment_id` text,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`paid_at` integer,
	`granted_at` integer,
	`revoked_at` integer,
	CONSTRAINT "ma_order_status" CHECK("ma_orders"."status" IN ('pending','paid','canceled','failed','expired','refunded','review')),
	CONSTRAINT "ma_order_mode" CHECK("ma_orders"."mode" IN ('test','prod')),
	CONSTRAINT "ma_order_amount" CHECK("ma_orders"."amount">0)
);
--> statement-breakpoint
CREATE INDEX `ma_wall_orders` ON `ma_orders` (`wall_id`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `ma_checkout_active` ON `ma_orders` (`wall_id`) WHERE "ma_orders"."status" IN ('pending','canceled','failed');--> statement-breakpoint
CREATE UNIQUE INDEX `ma_gold_active` ON `ma_orders` (`wall_id`) WHERE "ma_orders"."granted_at" IS NOT NULL AND "ma_orders"."revoked_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `ma_provider_order` ON `ma_orders` (`mode`,`provider_order_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `ma_provider_payment` ON `ma_orders` (`mode`,`payment_id`);--> statement-breakpoint
CREATE TABLE `ma_payment_events` (
	`mode` text NOT NULL,
	`kind` text NOT NULL,
	`event_id` text NOT NULL,
	`delivery_id` text NOT NULL,
	`order_id` text NOT NULL,
	`amount` integer NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`mode`, `kind`, `event_id`),
	FOREIGN KEY (`order_id`) REFERENCES `ma_orders`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ma_delivery` ON `ma_payment_events` (`mode`,`delivery_id`);--> statement-breakpoint
CREATE INDEX `ma_order_events` ON `ma_payment_events` (`order_id`,`kind`);
--> statement-breakpoint
-- Keep the settlement record, never an actionable checkout for a deleted wall.
CREATE TRIGGER ma_remove_checkout AFTER UPDATE OF deleted_at ON ma_walls
WHEN NEW.deleted_at IS NOT NULL BEGIN
    UPDATE ma_orders SET checkout_url=NULL, updated_at=NEW.deleted_at
    WHERE wall_id=NEW.id AND checkout_url IS NOT NULL;
END;
