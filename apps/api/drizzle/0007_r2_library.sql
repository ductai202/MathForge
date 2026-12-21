CREATE TABLE "catalog_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"node_id" uuid NOT NULL,
	"exam_id" uuid,
	"document_id" uuid,
	"assignment_id" uuid,
	"purpose" text,
	"search_text" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "catalog_items_assignment_id_unique" UNIQUE("assignment_id"),
	CONSTRAINT "catalog_items_node_exam" UNIQUE("node_id","exam_id"),
	CONSTRAINT "catalog_items_node_document" UNIQUE("node_id","document_id"),
	CONSTRAINT "catalog_items_one_check" CHECK (("catalog_items"."exam_id" is null) <> ("catalog_items"."document_id" is null)),
	CONSTRAINT "catalog_items_purpose_check" CHECK ("catalog_items"."purpose" is null or "catalog_items"."purpose" in ('practice','selftest','graded')),
	CONSTRAINT "catalog_items_kind_check" CHECK (("catalog_items"."document_id" is not null and "catalog_items"."purpose" is null and "catalog_items"."assignment_id" is null) or ("catalog_items"."exam_id" is not null and "catalog_items"."purpose" is not null and (("catalog_items"."purpose" = 'graded') = ("catalog_items"."assignment_id" is null))))
);
--> statement-breakpoint
CREATE TABLE "catalog_nodes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"teacher_id" uuid NOT NULL,
	"parent_id" uuid,
	"track" text NOT NULL,
	"title" text NOT NULL,
	"search_text" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "catalog_nodes_sibling_title" UNIQUE NULLS NOT DISTINCT("teacher_id","track","parent_id","search_text"),
	CONSTRAINT "catalog_nodes_id_track" UNIQUE("id","track"),
	CONSTRAINT "catalog_nodes_track_check" CHECK ("catalog_nodes"."track" in ('toan10','toan11','toan12','thptqg','hsa'))
);
--> statement-breakpoint
CREATE TABLE "class_catalog_access" (
	"class_id" uuid NOT NULL,
	"node_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "class_catalog_access_class_id_node_id_pk" PRIMARY KEY("class_id","node_id")
);
--> statement-breakpoint
ALTER TABLE "assignments" DROP CONSTRAINT "assignments_audience_check";--> statement-breakpoint
ALTER TABLE "classes" ADD COLUMN "grade" text;--> statement-breakpoint
ALTER TABLE "exams" ADD COLUMN "catalog_path" text[];--> statement-breakpoint
ALTER TABLE "catalog_items" ADD CONSTRAINT "catalog_items_node_id_catalog_nodes_id_fk" FOREIGN KEY ("node_id") REFERENCES "public"."catalog_nodes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog_items" ADD CONSTRAINT "catalog_items_exam_id_exams_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exams"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog_items" ADD CONSTRAINT "catalog_items_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog_items" ADD CONSTRAINT "catalog_items_assignment_id_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."assignments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog_nodes" ADD CONSTRAINT "catalog_nodes_teacher_id_users_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog_nodes" ADD CONSTRAINT "catalog_nodes_parent_track_fk" FOREIGN KEY ("parent_id","track") REFERENCES "public"."catalog_nodes"("id","track") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_catalog_access" ADD CONSTRAINT "class_catalog_access_class_id_classes_id_fk" FOREIGN KEY ("class_id") REFERENCES "public"."classes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_catalog_access" ADD CONSTRAINT "class_catalog_access_node_id_catalog_nodes_id_fk" FOREIGN KEY ("node_id") REFERENCES "public"."catalog_nodes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "catalog_items_exam_idx" ON "catalog_items" USING btree ("exam_id");--> statement-breakpoint
CREATE INDEX "catalog_items_document_idx" ON "catalog_items" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX "catalog_nodes_teacher_track_idx" ON "catalog_nodes" USING btree ("teacher_id","track");--> statement-breakpoint
CREATE INDEX "catalog_nodes_parent_idx" ON "catalog_nodes" USING btree ("parent_id");--> statement-breakpoint
CREATE INDEX "class_catalog_access_node_idx" ON "class_catalog_access" USING btree ("node_id");--> statement-breakpoint
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_audience_check" CHECK ("assignments"."audience" in ('students','guests','library'));--> statement-breakpoint
ALTER TABLE "classes" ADD CONSTRAINT "classes_grade_check" CHECK ("classes"."grade" is null or "classes"."grade" in ('10','11','12','hsa'));
--> statement-breakpoint
UPDATE documents SET category = CASE category WHEN 'Lý thuyết' THEN 'Sách lý thuyết' WHEN 'Công thức' THEN 'Sách tóm tắt' WHEN 'Đề + đáp án' THEN 'Đề thi' WHEN 'Khác' THEN 'Chuyên đề ôn' ELSE category END;
