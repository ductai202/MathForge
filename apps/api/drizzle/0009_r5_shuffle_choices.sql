ALTER TABLE "teacher_settings" ADD COLUMN "default_shuffle_choices" boolean DEFAULT true NOT NULL;--> statement-breakpoint
UPDATE "teacher_settings" SET "default_shuffle_choices" = "default_shuffle";
