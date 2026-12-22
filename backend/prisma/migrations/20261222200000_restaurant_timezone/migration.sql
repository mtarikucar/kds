-- Signup never wrote a timezone, so every restaurant that skipped the setting
-- sat on the schema default "UTC" and its day ran 03:00-03:00. Give those the
-- timezone of their country; anything already chosen is left alone.
UPDATE "branches" b
SET "timezone" = CASE t."countryCode" WHEN 'UZ' THEN 'Asia/Tashkent' ELSE 'Europe/Istanbul' END
FROM "tenants" t
WHERE b."tenantId" = t."id" AND b."timezone" = 'UTC' AND t."countryCode" IN ('TR', 'UZ');

UPDATE "tenants"
SET "timezone" = CASE "countryCode" WHEN 'UZ' THEN 'Asia/Tashkent' ELSE 'Europe/Istanbul' END
WHERE "timezone" = 'UTC' AND "countryCode" IN ('TR', 'UZ');
