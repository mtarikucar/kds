-- Kitchen screens and waiter tablets that run in the browser: a name the
-- restaurant gives them, and the account each one signs in with.
ALTER TABLE "devices" ADD COLUMN "name" VARCHAR(60),
ADD COLUMN "userId" TEXT;

CREATE UNIQUE INDEX "devices_userId_key" ON "devices"("userId");

ALTER TABLE "devices" ADD CONSTRAINT "devices_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
