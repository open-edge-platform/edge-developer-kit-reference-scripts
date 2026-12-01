// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-postgres';

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE "assets" ADD COLUMN IF NOT EXISTS "robot_asset" boolean DEFAULT false;
    CREATE INDEX IF NOT EXISTS "assets_robot_asset_idx" ON "assets" USING btree ("robot_asset");
    UPDATE "assets" SET "robot_asset" = true
      WHERE "id" IN (
        SELECT "parent_id" FROM "assets_texts"
        WHERE "path" = 'tags' AND "text" = 'imported-robot'
      );
  `);
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
    DROP INDEX IF EXISTS "assets_robot_asset_idx";
    ALTER TABLE "assets" DROP COLUMN IF EXISTS "robot_asset";
  `);
}
