CREATE TABLE "guest_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"teacher_id" uuid NOT NULL,
	"assignment_id" uuid NOT NULL,
	"name" text NOT NULL,
	"code" text NOT NULL,
	"kind" text NOT NULL,
	"show_answers" boolean NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"locked_at" timestamp with time zone,
	"open_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "guest_links_assignment_id_unique" UNIQUE("assignment_id"),
	CONSTRAINT "guest_links_code_unique" UNIQUE("code"),
	CONSTRAINT "guest_links_kind_check" CHECK ("guest_links"."kind" in ('invite','public'))
);
--> statement-breakpoint
CREATE TABLE "guests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"link_id" uuid NOT NULL,
	"teacher_id" uuid NOT NULL,
	"name" text NOT NULL,
	"phone" text NOT NULL,
	"grade" text,
	"school" text,
	"src" text,
	"consent_at" timestamp with time zone NOT NULL,
	"consent_text" text NOT NULL,
	"status" text DEFAULT 'new' NOT NULL,
	"callback_requested_at" timestamp with time zone,
	"contacted_at" timestamp with time zone,
	"resume_token_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "guests_resume_token_hash_unique" UNIQUE("resume_token_hash"),
	CONSTRAINT "guests_link_phone" UNIQUE("link_id","phone"),
	CONSTRAINT "guests_status_check" CHECK ("guests"."status" in ('new','wants_callback','called_enrolled','called_pending'))
);
--> statement-breakpoint
CREATE TABLE "teacher_settings" (
	"teacher_id" uuid PRIMARY KEY NOT NULL,
	"cta_title" text,
	"cta_body" text,
	"zalo_url" text,
	"facebook_url" text,
	"logo_asset_id" uuid,
	"default_shuffle" boolean DEFAULT true NOT NULL,
	"default_reveal_after_due" boolean DEFAULT true NOT NULL,
	"default_auto_approve" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "attempts" ALTER COLUMN "student_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "assignments" ADD COLUMN "audience" text DEFAULT 'students' NOT NULL;--> statement-breakpoint
ALTER TABLE "attempts" ADD COLUMN "guest_id" uuid;--> statement-breakpoint
ALTER TABLE "guest_links" ADD CONSTRAINT "guest_links_teacher_id_users_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guest_links" ADD CONSTRAINT "guest_links_assignment_id_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."assignments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guests" ADD CONSTRAINT "guests_link_id_guest_links_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."guest_links"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guests" ADD CONSTRAINT "guests_teacher_id_users_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teacher_settings" ADD CONSTRAINT "teacher_settings_teacher_id_users_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teacher_settings" ADD CONSTRAINT "teacher_settings_logo_asset_id_assets_id_fk" FOREIGN KEY ("logo_asset_id") REFERENCES "public"."assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "guest_links_teacher_idx" ON "guest_links" USING btree ("teacher_id");--> statement-breakpoint
CREATE INDEX "guests_teacher_created_idx" ON "guests" USING btree ("teacher_id","created_at");--> statement-breakpoint
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_guest_id_guests_id_fk" FOREIGN KEY ("guest_id") REFERENCES "public"."guests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "attempts_one_per_guest" ON "attempts" USING btree ("guest_id") WHERE "attempts"."guest_id" is not null;--> statement-breakpoint
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_audience_check" CHECK ("assignments"."audience" in ('students','guests'));--> statement-breakpoint
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_owner_check" CHECK (("attempts"."student_id" is null) <> ("attempts"."guest_id" is null));