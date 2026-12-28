CREATE TABLE "question_revisions" (
	"question_id" uuid NOT NULL,
	"last_revision" integer NOT NULL,
	"content" jsonb NOT NULL,
	"choices" jsonb,
	"statements" jsonb,
	"answer" jsonb,
	"accept" jsonb,
	"solution" jsonb,
	"replaced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"replaced_by" uuid,
	CONSTRAINT "question_revisions_question_id_last_revision_pk" PRIMARY KEY("question_id","last_revision"),
	CONSTRAINT "question_revisions_last_check" CHECK ("question_revisions"."last_revision" >= 1)
);
--> statement-breakpoint
ALTER TABLE "attempts" ADD COLUMN "exam_revision" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "exams" ADD COLUMN "revision" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "question_revisions" ADD CONSTRAINT "question_revisions_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_revisions" ADD CONSTRAINT "question_revisions_replaced_by_users_id_fk" FOREIGN KEY ("replaced_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;