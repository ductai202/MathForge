CREATE TABLE "essay_images" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"attempt_id" uuid NOT NULL,
	"question_number" integer NOT NULL,
	"position" integer NOT NULL,
	"r2_key" text NOT NULL,
	"bytes" integer NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "essay_images_r2_key_unique" UNIQUE("r2_key"),
	CONSTRAINT "essay_images_slot" UNIQUE("attempt_id","question_number","position"),
	CONSTRAINT "essay_images_position_check" CHECK ("essay_images"."position" between 1 and 4),
	CONSTRAINT "essay_images_size_check" CHECK ("essay_images"."bytes" > 0 and "essay_images"."width" between 1 and 1600 and "essay_images"."height" between 1 and 1600)
);
--> statement-breakpoint
CREATE TABLE "essay_reviews" (
	"attempt_id" uuid NOT NULL,
	"question_number" integer NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"steps" jsonb,
	"points" numeric,
	"comment" text,
	"confirmed_by" uuid,
	"confirmed_at" timestamp with time zone,
	"ai_status" text DEFAULT 'none' NOT NULL,
	"ai_provider" text,
	"ai_model" text,
	"ai_steps" jsonb,
	"ai_note" text,
	"ai_error_code" text,
	"ai_error_message" text,
	"ai_requested_at" timestamp with time zone,
	"ai_finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "essay_reviews_attempt_id_question_number_pk" PRIMARY KEY("attempt_id","question_number"),
	CONSTRAINT "essay_reviews_status_check" CHECK ("essay_reviews"."status" in ('pending','confirmed')),
	CONSTRAINT "essay_reviews_ai_status_check" CHECK ("essay_reviews"."ai_status" in ('none','running','suggested','error','refused')),
	CONSTRAINT "essay_reviews_confirmed_check" CHECK (("essay_reviews"."status" = 'confirmed') = ("essay_reviews"."points" is not null and "essay_reviews"."confirmed_at" is not null)),
	CONSTRAINT "essay_reviews_ai_check" CHECK (("essay_reviews"."ai_status" = 'suggested') = ("essay_reviews"."ai_steps" is not null))
);
--> statement-breakpoint
CREATE TABLE "teacher_ai_keys" (
	"teacher_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"key_enc" text,
	"key_last4" text,
	"model" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "teacher_ai_keys_teacher_id_provider_pk" PRIMARY KEY("teacher_id","provider"),
	CONSTRAINT "teacher_ai_keys_provider_check" CHECK ("teacher_ai_keys"."provider" in ('claude','openai','gemini')),
	CONSTRAINT "teacher_ai_keys_last4_check" CHECK (("teacher_ai_keys"."key_enc" is null) = ("teacher_ai_keys"."key_last4" is null))
);
--> statement-breakpoint
CREATE TABLE "teacher_ai_settings" (
	"teacher_id" uuid PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"provider" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "teacher_ai_settings_provider_check" CHECK ("teacher_ai_settings"."provider" is null or "teacher_ai_settings"."provider" in ('claude','openai','gemini'))
);
--> statement-breakpoint
ALTER TABLE "attempts" DROP CONSTRAINT "attempts_status_check";--> statement-breakpoint
ALTER TABLE "questions" DROP CONSTRAINT "questions_type_check";--> statement-breakpoint
ALTER TABLE "questions" ALTER COLUMN "answer" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "rubric" jsonb;--> statement-breakpoint
ALTER TABLE "essay_images" ADD CONSTRAINT "essay_images_attempt_id_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."attempts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "essay_reviews" ADD CONSTRAINT "essay_reviews_attempt_id_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."attempts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "essay_reviews" ADD CONSTRAINT "essay_reviews_confirmed_by_users_id_fk" FOREIGN KEY ("confirmed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teacher_ai_keys" ADD CONSTRAINT "teacher_ai_keys_teacher_id_users_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teacher_ai_settings" ADD CONSTRAINT "teacher_ai_settings_teacher_id_users_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "essay_images_attempt_idx" ON "essay_images" USING btree ("attempt_id","question_number");--> statement-breakpoint
CREATE INDEX "essay_reviews_status_idx" ON "essay_reviews" USING btree ("status","created_at");--> statement-breakpoint
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_status_check" CHECK ("attempts"."status" in ('in_progress','submitted','awaiting_review'));--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_essay_fields_check" CHECK (("questions"."type" = 'essay') = ("questions"."rubric" is not null) and ("questions"."type" = 'essay') = ("questions"."answer" is null));--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_type_check" CHECK ("questions"."type" in ('mcq','true_false','short_answer','essay'));