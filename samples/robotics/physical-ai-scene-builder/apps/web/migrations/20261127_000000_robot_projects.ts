// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-postgres';

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE "robots" ADD COLUMN IF NOT EXISTS "project_id" integer;
    DO $$ BEGIN
      ALTER TABLE "robots"
        ADD CONSTRAINT "robots_project_id_projects_id_fk"
        FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id")
        ON DELETE set null ON UPDATE no action;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
    CREATE INDEX IF NOT EXISTS "robots_project_idx" ON "robots" USING btree ("project_id");
  `);
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
    DROP INDEX IF EXISTS "robots_project_idx";
    ALTER TABLE "robots" DROP CONSTRAINT IF EXISTS "robots_project_id_projects_id_fk";
    ALTER TABLE "robots" DROP COLUMN IF EXISTS "project_id";
  `);
}
