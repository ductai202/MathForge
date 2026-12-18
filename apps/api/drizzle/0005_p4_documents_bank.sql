CREATE TABLE "documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"teacher_id" uuid NOT NULL,
	"title" text NOT NULL,
	"category" text NOT NULL,
	"kind" text NOT NULL,
	"r2_key" text,
	"bytes" integer,
	"page_count" integer,
	"video_url" text,
	"video_minutes" integer,
	"visibility" text NOT NULL,
	"class_id" uuid,
	"downloads" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "documents_kind_check" CHECK ("documents"."kind" in ('pdf','video')),
	CONSTRAINT "documents_visibility_check" CHECK ("documents"."visibility" in ('class','students','public')),
	CONSTRAINT "documents_kind_fields_check" CHECK (("documents"."kind" = 'pdf' and "documents"."r2_key" is not null and "documents"."bytes" is not null and "documents"."video_url" is null) or ("documents"."kind" = 'video' and "documents"."video_url" is not null and "documents"."r2_key" is null)),
	CONSTRAINT "documents_visibility_class_check" CHECK (("documents"."visibility" = 'class') = ("documents"."class_id" is not null))
);
--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "search_text" text;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_teacher_id_users_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_class_id_classes_id_fk" FOREIGN KEY ("class_id") REFERENCES "public"."classes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "documents_teacher_created_idx" ON "documents" USING btree ("teacher_id","created_at");--> statement-breakpoint
CREATE INDEX "documents_class_idx" ON "documents" USING btree ("class_id");--> statement-breakpoint
CREATE INDEX "questions_tags_gin" ON "questions" USING gin ("tags");