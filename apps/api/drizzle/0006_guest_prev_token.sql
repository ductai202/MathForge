ALTER TABLE "guests" ADD COLUMN "prev_resume_token_hash" text;--> statement-breakpoint
ALTER TABLE "guests" ADD COLUMN "prev_resume_rotated_at" timestamp with time zone;