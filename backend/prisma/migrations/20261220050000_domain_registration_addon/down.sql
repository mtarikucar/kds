-- Rollback: archive (never delete) the domain purchase add-on.
UPDATE "marketplace_addons" SET "status" = 'archived', "updatedAt" = NOW()
 WHERE "code" = 'domain_registration';
