CREATE TABLE "document_classes" (
	"document_id" uuid NOT NULL,
	"class_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "document_classes_document_id_class_id_pk" PRIMARY KEY("document_id","class_id")
);
--> statement-breakpoint
ALTER TABLE "documents" DROP CONSTRAINT "documents_visibility_class_check";--> statement-breakpoint
ALTER TABLE "document_classes" ADD CONSTRAINT "document_classes_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_classes" ADD CONSTRAINT "document_classes_class_id_classes_id_fk" FOREIGN KEY ("class_id") REFERENCES "public"."classes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "document_classes_class_idx" ON "document_classes" USING btree ("class_id");--> statement-breakpoint
INSERT INTO document_classes (document_id, class_id) SELECT id, class_id FROM documents WHERE visibility = 'class' AND class_id IS NOT NULL ON CONFLICT DO NOTHING;
