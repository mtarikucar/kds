-- The real neighbourhood around a venue, made once per place from open map data.
CREATE TABLE "town_maps" (
    "place" VARCHAR(24) NOT NULL,
    "file" BYTEA,
    "houses" INTEGER NOT NULL DEFAULT 0,
    "release" VARCHAR(24),
    "madeBy" INTEGER NOT NULL DEFAULT 0,
    "madeAt" TIMESTAMP(3),
    "tries" INTEGER NOT NULL DEFAULT 0,
    "nextTry" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "town_maps_pkey" PRIMARY KEY ("place")
);
