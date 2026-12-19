-- Rollback: archive (never delete) the four NES kontör packs.
UPDATE "marketplace_addons" SET "status" = 'archived', "updatedAt" = NOW()
 WHERE "code" IN ('efatura_kontor_100', 'efatura_kontor_500', 'efatura_kontor_1000', 'efatura_kontor_5000');
