// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { type MigrateUpArgs, type MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE \`users_sessions\` (
  	\`_order\` integer NOT NULL,
  	\`_parent_id\` integer NOT NULL,
  	\`id\` text PRIMARY KEY NOT NULL,
  	\`created_at\` text,
  	\`expires_at\` text NOT NULL,
  	FOREIGN KEY (\`_parent_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`users_sessions_order_idx\` ON \`users_sessions\` (\`_order\`);`)
  await db.run(sql`CREATE INDEX \`users_sessions_parent_id_idx\` ON \`users_sessions\` (\`_parent_id\`);`)
  await db.run(sql`CREATE TABLE \`users\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`name\` text,
  	\`role\` text DEFAULT 'teacher',
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`email\` text NOT NULL,
  	\`reset_password_token\` text,
  	\`reset_password_expiration\` text,
  	\`salt\` text,
  	\`hash\` text,
  	\`reset_password_requested_at\` text,
  	\`login_attempts\` numeric DEFAULT 0,
  	\`lock_until\` text
  );
  `)
  await db.run(sql`CREATE INDEX \`users_updated_at_idx\` ON \`users\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`users_created_at_idx\` ON \`users\` (\`created_at\`);`)
  await db.run(sql`CREATE UNIQUE INDEX \`users_email_idx\` ON \`users\` (\`email\`);`)
  await db.run(sql`CREATE TABLE \`students\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`student_id\` text NOT NULL,
  	\`full_name\` text NOT NULL,
  	\`gender\` text,
  	\`dob\` text,
  	\`grade\` text,
  	\`class_section\` text,
  	\`enrollment_date\` text,
  	\`guardian_name\` text,
  	\`contact_number\` text,
  	\`contact_email\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE INDEX \`students_updated_at_idx\` ON \`students\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`students_created_at_idx\` ON \`students\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`attendance\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`student_id\` text NOT NULL,
  	\`full_name\` text,
  	\`date_str\` text NOT NULL,
  	\`status\` text,
  	\`excuse_reason\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE INDEX \`attendance_updated_at_idx\` ON \`attendance\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`attendance_created_at_idx\` ON \`attendance\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`behavioral\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`student_id\` text NOT NULL,
  	\`week_key\` text NOT NULL,
  	\`participation\` numeric,
  	\`collaboration\` numeric,
  	\`discipline\` numeric,
  	\`responsibility\` numeric,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE INDEX \`behavioral_updated_at_idx\` ON \`behavioral\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`behavioral_created_at_idx\` ON \`behavioral\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`mastery_assessments\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`student_id\` text NOT NULL,
  	\`full_name\` text,
  	\`subject\` text,
  	\`term\` text,
  	\`exam_grade\` text,
  	\`overall_level\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE INDEX \`mastery_assessments_updated_at_idx\` ON \`mastery_assessments\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`mastery_assessments_created_at_idx\` ON \`mastery_assessments\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`standard_records\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`student_id\` text NOT NULL,
  	\`full_name\` text,
  	\`subject\` text,
  	\`term\` text,
  	\`exam_grade\` text,
  	\`achieved_level\` text,
  	\`standard_code\` text,
  	\`description\` text,
  	\`status\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE INDEX \`standard_records_updated_at_idx\` ON \`standard_records\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`standard_records_created_at_idx\` ON \`standard_records\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`upload_log\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`file_name\` text,
  	\`type\` text,
  	\`display_date_time\` text,
  	\`attendance_date\` text,
  	\`status\` text,
  	\`record_count\` numeric,
  	\`flag_detail\` text,
  	\`is_flagged\` integer,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE INDEX \`upload_log_updated_at_idx\` ON \`upload_log\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`upload_log_created_at_idx\` ON \`upload_log\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`observations\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`student_id\` text NOT NULL,
  	\`date\` text,
  	\`note\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE INDEX \`observations_updated_at_idx\` ON \`observations\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`observations_created_at_idx\` ON \`observations\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`curriculum_standards\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`standard_code\` text NOT NULL,
  	\`description\` text,
  	\`level\` text,
  	\`subject\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE INDEX \`curriculum_standards_updated_at_idx\` ON \`curriculum_standards\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`curriculum_standards_created_at_idx\` ON \`curriculum_standards\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`attendance_insights\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`type\` text,
  	\`student_id\` text,
  	\`insight\` text,
  	\`generated_at\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE INDEX \`attendance_insights_updated_at_idx\` ON \`attendance_insights\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`attendance_insights_created_at_idx\` ON \`attendance_insights\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`behavioral_insights\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`type\` text,
  	\`student_id\` text,
  	\`insight\` text,
  	\`generated_at\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE INDEX \`behavioral_insights_updated_at_idx\` ON \`behavioral_insights\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`behavioral_insights_created_at_idx\` ON \`behavioral_insights\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`mastery_insights\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`type\` text,
  	\`student_id\` text,
  	\`insight\` text,
  	\`generated_at\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE INDEX \`mastery_insights_updated_at_idx\` ON \`mastery_insights\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`mastery_insights_created_at_idx\` ON \`mastery_insights\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`correlation_insights\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`student_id\` text NOT NULL,
  	\`insight\` text,
  	\`generated_at\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE INDEX \`correlation_insights_updated_at_idx\` ON \`correlation_insights\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`correlation_insights_created_at_idx\` ON \`correlation_insights\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`reports\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`student_id\` text NOT NULL,
  	\`student_name\` text,
  	\`grade\` text,
  	\`class_section\` text,
  	\`generated_at\` text,
  	\`approved_at\` text,
  	\`status\` text DEFAULT 'pending',
  	\`summary_text\` text,
  	\`teacher_notes\` text,
  	\`attendance_rate\` numeric,
  	\`behavior_avg\` numeric,
  	\`mastery_level\` text,
  	\`evidence\` text,
  	\`evidence_hash\` text,
  	\`period_from\` text,
  	\`period_to\` text,
  	\`model\` text,
  	\`ai_draft\` text,
  	\`content\` text,
  	\`language\` text,
  	\`approved_by\` text,
  	\`approval_hash\` text,
  	\`approved_with_issues\` numeric,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE INDEX \`reports_updated_at_idx\` ON \`reports\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`reports_created_at_idx\` ON \`reports\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`exam_records\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`record_id\` text NOT NULL,
  	\`timestamp\` text NOT NULL,
  	\`student_name\` text,
  	\`student_id\` text,
  	\`data_entries_json\` text,
  	\`ocr_text\` text,
  	\`ocr_image_preview\` text,
  	\`ocr_overlay_image\` text,
  	\`llm_result_json\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE INDEX \`exam_records_updated_at_idx\` ON \`exam_records\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`exam_records_created_at_idx\` ON \`exam_records\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`marking_schemes\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`name\` text NOT NULL,
  	\`subject\` text,
  	\`entries_json\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE INDEX \`marking_schemes_updated_at_idx\` ON \`marking_schemes\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`marking_schemes_created_at_idx\` ON \`marking_schemes\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`agent_tasks\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`agent\` text NOT NULL,
  	\`kind\` text NOT NULL,
  	\`title\` text NOT NULL,
  	\`summary\` text,
  	\`status\` text DEFAULT 'queued' NOT NULL,
  	\`trigger\` text DEFAULT 'manual',
  	\`student_id\` text,
  	\`target_view\` text,
  	\`completed_at\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE INDEX \`agent_tasks_updated_at_idx\` ON \`agent_tasks\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`agent_tasks_created_at_idx\` ON \`agent_tasks\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`payload_kv\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`key\` text NOT NULL,
  	\`data\` text NOT NULL
  );
  `)
  await db.run(sql`CREATE UNIQUE INDEX \`payload_kv_key_idx\` ON \`payload_kv\` (\`key\`);`)
  await db.run(sql`CREATE TABLE \`payload_locked_documents\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`global_slug\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_global_slug_idx\` ON \`payload_locked_documents\` (\`global_slug\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_updated_at_idx\` ON \`payload_locked_documents\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_created_at_idx\` ON \`payload_locked_documents\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`payload_locked_documents_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`users_id\` integer,
  	\`students_id\` integer,
  	\`attendance_id\` integer,
  	\`behavioral_id\` integer,
  	\`mastery_assessments_id\` integer,
  	\`standard_records_id\` integer,
  	\`upload_log_id\` integer,
  	\`observations_id\` integer,
  	\`curriculum_standards_id\` integer,
  	\`attendance_insights_id\` integer,
  	\`behavioral_insights_id\` integer,
  	\`mastery_insights_id\` integer,
  	\`correlation_insights_id\` integer,
  	\`reports_id\` integer,
  	\`exam_records_id\` integer,
  	\`marking_schemes_id\` integer,
  	\`agent_tasks_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`payload_locked_documents\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`students_id\`) REFERENCES \`students\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`attendance_id\`) REFERENCES \`attendance\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`behavioral_id\`) REFERENCES \`behavioral\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`mastery_assessments_id\`) REFERENCES \`mastery_assessments\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`standard_records_id\`) REFERENCES \`standard_records\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`upload_log_id\`) REFERENCES \`upload_log\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`observations_id\`) REFERENCES \`observations\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`curriculum_standards_id\`) REFERENCES \`curriculum_standards\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`attendance_insights_id\`) REFERENCES \`attendance_insights\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`behavioral_insights_id\`) REFERENCES \`behavioral_insights\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`mastery_insights_id\`) REFERENCES \`mastery_insights\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`correlation_insights_id\`) REFERENCES \`correlation_insights\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`reports_id\`) REFERENCES \`reports\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`exam_records_id\`) REFERENCES \`exam_records\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`marking_schemes_id\`) REFERENCES \`marking_schemes\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`agent_tasks_id\`) REFERENCES \`agent_tasks\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_order_idx\` ON \`payload_locked_documents_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_parent_idx\` ON \`payload_locked_documents_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_path_idx\` ON \`payload_locked_documents_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_users_id_idx\` ON \`payload_locked_documents_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_students_id_idx\` ON \`payload_locked_documents_rels\` (\`students_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_attendance_id_idx\` ON \`payload_locked_documents_rels\` (\`attendance_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_behavioral_id_idx\` ON \`payload_locked_documents_rels\` (\`behavioral_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_mastery_assessments_id_idx\` ON \`payload_locked_documents_rels\` (\`mastery_assessments_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_standard_records_id_idx\` ON \`payload_locked_documents_rels\` (\`standard_records_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_upload_log_id_idx\` ON \`payload_locked_documents_rels\` (\`upload_log_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_observations_id_idx\` ON \`payload_locked_documents_rels\` (\`observations_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_curriculum_standards_id_idx\` ON \`payload_locked_documents_rels\` (\`curriculum_standards_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_attendance_insights_id_idx\` ON \`payload_locked_documents_rels\` (\`attendance_insights_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_behavioral_insights_id_idx\` ON \`payload_locked_documents_rels\` (\`behavioral_insights_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_mastery_insights_id_idx\` ON \`payload_locked_documents_rels\` (\`mastery_insights_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_correlation_insights_id_idx\` ON \`payload_locked_documents_rels\` (\`correlation_insights_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_reports_id_idx\` ON \`payload_locked_documents_rels\` (\`reports_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_exam_records_id_idx\` ON \`payload_locked_documents_rels\` (\`exam_records_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_marking_schemes_id_idx\` ON \`payload_locked_documents_rels\` (\`marking_schemes_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_agent_tasks_id_idx\` ON \`payload_locked_documents_rels\` (\`agent_tasks_id\`);`)
  await db.run(sql`CREATE TABLE \`payload_preferences\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`key\` text,
  	\`value\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE INDEX \`payload_preferences_key_idx\` ON \`payload_preferences\` (\`key\`);`)
  await db.run(sql`CREATE INDEX \`payload_preferences_updated_at_idx\` ON \`payload_preferences\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`payload_preferences_created_at_idx\` ON \`payload_preferences\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`payload_preferences_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`payload_preferences\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`payload_preferences_rels_order_idx\` ON \`payload_preferences_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`payload_preferences_rels_parent_idx\` ON \`payload_preferences_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_preferences_rels_path_idx\` ON \`payload_preferences_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`payload_preferences_rels_users_id_idx\` ON \`payload_preferences_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`payload_migrations\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`name\` text,
  	\`batch\` numeric,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE INDEX \`payload_migrations_updated_at_idx\` ON \`payload_migrations\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`payload_migrations_created_at_idx\` ON \`payload_migrations\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`assistant_settings\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`last_scheduled_run\` text,
  	\`last_briefing_date\` text,
  	\`updated_at\` text,
  	\`created_at\` text
  );
  `)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP TABLE \`users_sessions\`;`)
  await db.run(sql`DROP TABLE \`users\`;`)
  await db.run(sql`DROP TABLE \`students\`;`)
  await db.run(sql`DROP TABLE \`attendance\`;`)
  await db.run(sql`DROP TABLE \`behavioral\`;`)
  await db.run(sql`DROP TABLE \`mastery_assessments\`;`)
  await db.run(sql`DROP TABLE \`standard_records\`;`)
  await db.run(sql`DROP TABLE \`upload_log\`;`)
  await db.run(sql`DROP TABLE \`observations\`;`)
  await db.run(sql`DROP TABLE \`curriculum_standards\`;`)
  await db.run(sql`DROP TABLE \`attendance_insights\`;`)
  await db.run(sql`DROP TABLE \`behavioral_insights\`;`)
  await db.run(sql`DROP TABLE \`mastery_insights\`;`)
  await db.run(sql`DROP TABLE \`correlation_insights\`;`)
  await db.run(sql`DROP TABLE \`reports\`;`)
  await db.run(sql`DROP TABLE \`exam_records\`;`)
  await db.run(sql`DROP TABLE \`marking_schemes\`;`)
  await db.run(sql`DROP TABLE \`agent_tasks\`;`)
  await db.run(sql`DROP TABLE \`payload_kv\`;`)
  await db.run(sql`DROP TABLE \`payload_locked_documents\`;`)
  await db.run(sql`DROP TABLE \`payload_locked_documents_rels\`;`)
  await db.run(sql`DROP TABLE \`payload_preferences\`;`)
  await db.run(sql`DROP TABLE \`payload_preferences_rels\`;`)
  await db.run(sql`DROP TABLE \`payload_migrations\`;`)
  await db.run(sql`DROP TABLE \`assistant_settings\`;`)
}
