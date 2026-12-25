-- AlterTable
ALTER TABLE "suppliers" ADD COLUMN     "accountCode" TEXT;

-- AlterTable
ALTER TABLE "accounting_settings" ADD COLUMN     "exportAccountCodes" JSONB;
