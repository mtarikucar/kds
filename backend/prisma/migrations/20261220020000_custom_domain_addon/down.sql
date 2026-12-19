-- Rollback: archive (never delete) the own-domain add-on.
UPDATE "marketplace_addons" SET "status" = 'archived', "updatedAt" = NOW()
 WHERE "code" = 'custom_domain';
