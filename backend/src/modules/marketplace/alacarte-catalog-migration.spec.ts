import { readFileSync } from "fs";
import { join } from "path";
import {
  ALACARTE_CATALOG,
  ALACARTE_CATALOG_BY_CODE,
  RETIRED_ADDON_CODES,
} from "./alacarte-catalog.const";

/**
 * Drift tripwire between the catalog constant and the committed data
 * migration.
 *
 * The migration SQL was GENERATED from ALACARTE_CATALOG, but generated files
 * rot: someone edits a price in the constant, the seed picks it up, and
 * production — which is migrated, not seeded — keeps charging the old amount.
 * That divergence is invisible until a customer is billed the wrong figure.
 *
 * This spec re-parses the committed SQL and asserts it still says exactly what
 * the constant says. If you change a price, regenerate the migration or add a
 * follow-up one; do not "fix" this test.
 */

const MIGRATION_SQL = join(
  __dirname,
  "../../../prisma/migrations/20260811100000_alacarte_catalog/migration.sql",
);
const DOWN_SQL = join(
  __dirname,
  "../../../prisma/migrations/20260811100000_alacarte_catalog/down.sql",
);

/**
 * Follow-up migrations that change what the base catalog migration wrote.
 *
 * The tripwire compares the constant against the COMPOSED state — base
 * migration plus every follow-up listed here — rather than against the base
 * alone. Comparing against the base alone would make any legitimate reprice
 * impossible without rewriting an already-applied migration, which is the one
 * thing a migration may never do. Add a file here whenever a new migration
 * changes a catalog price or retires a product.
 */
const FOLLOW_UP_SQL = [
  // ALWAYS ordered by migration folder stamp. Insert, never append: the fold
  // lets a later row overwrite an earlier one, so an out-of-order entry makes
  // the composed state disagree with what `prisma migrate deploy` produces.
  "20260820120000_reprice_licence_and_stock/migration.sql",
  "20260820140000_delivery_platforms_bundle/migration.sql",
].map((rel) => join(__dirname, "../../../prisma/migrations", rel));

// Addressed BY NAME, never by index. `FOLLOW_UP_SQL[1]` points at a different
// migration the moment someone inserts one above it, and the assertions below
// would then silently verify the wrong file.
const BUNDLE_UP = FOLLOW_UP_SQL.find((f) =>
  f.includes("delivery_platforms_bundle"),
)!;
const BUNDLE_DOWN = BUNDLE_UP.replace("migration.sql", "down.sql");

// Every migration ships as a reversible up/down PAIR, so the down files are
// derived from the same list rather than kept as a second one that can drift
// out of step with it. A follow-up that ships no `down.sql` fails the suite at
// readFileSync — deliberately: the pair is mandatory, not optional.
const FOLLOW_UP_DOWN_SQL = FOLLOW_UP_SQL.map((f) =>
  f.replace("migration.sql", "down.sql"),
);

interface ParsedRow {
  code: string;
  kind: string;
  billing: string;
  priceCents: number;
  status: string;
  requiresLicense: boolean;
}

/**
 * Drop `--` comment lines. Assertions about what the migration DOES must look
 * at executable SQL only — the header prose legitimately names `TenantAddOn`
 * and `plan:PRO` while explaining why neither appears in the statements.
 */
function executableSql(sql: string): string {
  return sql
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("--"))
    .join("\n");
}

function parseUpserts(sql: string): ParsedRow[] {
  const rows: ParsedRow[] = [];
  // The generator emits a fixed shape; anchor on it rather than trying to be
  // a general SQL parser.
  const re =
    /gen_random_uuid\(\)::text, '([a-z0-9_]+)',[\s\S]*?\n\s+'(\w+)', '(\w+)', (\d+), 'TRY',\n[\s\S]*?::jsonb, (?:ARRAY\[[^\]]*\]::TEXT\[\]), '(\w+)', (true|false),/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(sql)) !== null) {
    rows.push({
      code: m[1],
      kind: m[2],
      billing: m[3],
      priceCents: Number(m[4]),
      status: m[5],
      requiresLicense: m[6] === "true",
    });
  }
  return rows;
}

/**
 * Split into per-statement chunks on the UPDATE keyword rather than on `;`.
 * Semicolons appear INSIDE the copy this migration writes (the licence
 * description reads "…yıl dönümü olur; sonradan aldığınız her modül…"), so a
 * naive `split(";")` tears one statement into pieces and silently reads no
 * price at all.
 */
function updateStatements(sql: string): string[] {
  return executableSql(sql)
    .split(/(?=UPDATE\s+"marketplace_addons")/)
    .filter((s) => /UPDATE\s+"marketplace_addons"/.test(s));
}

/** code -> new priceCents, from a follow-up migration's `UPDATE ... SET`. */
function parseRepricing(sql: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const stmt of updateStatements(sql)) {
    // First price after SET is the new one; the WHERE guard deliberately
    // carries the OLD value and must not be mistaken for it.
    const price = /SET[\s\S]*?"priceCents"\s*=\s*(\d+)/.exec(stmt);
    const code = /WHERE[\s\S]*?"code"\s*=\s*'([a-z0-9_]+)'/.exec(stmt);
    if (price && code) out.set(code[1], Number(price[1]));
  }
  return out;
}

/** Codes a follow-up migration archives — retired, but never deleted. */
function parseArchived(sql: string): string[] {
  const codes: string[] = [];
  for (const stmt of updateStatements(sql)) {
    if (!/SET\s+"status"\s*=\s*'archived'/.test(stmt)) continue;
    const list = /"code"\s+IN\s*\(([^)]*)\)/.exec(stmt);
    if (list) codes.push(...[...list[1].matchAll(/'([a-z0-9_]+)'/g)].map((x) => x[1]));
  }
  return codes;
}

describe("à-la-carte catalog migration", () => {
  const sql = readFileSync(MIGRATION_SQL, "utf8");
  const down = readFileSync(DOWN_SQL, "utf8");
  const sqlOnly = executableSql(sql);
  const downOnly = executableSql(down);
  const parsed = parseUpserts(sql);

  const followUps = FOLLOW_UP_SQL.map((p) => readFileSync(p, "utf8"));
  const followUpDowns = FOLLOW_UP_DOWN_SQL.map((p) => readFileSync(p, "utf8"));
  const reprices = new Map(
    followUps.flatMap((f) => [...parseRepricing(f).entries()]),
  );
  const archivedLater = new Set(followUps.flatMap(parseArchived));

  // Codes a follow-up migration INSERTS (not just reprices/archives). Before
  // v3.6.8 every catalog row was born in the base migration, so the fold only
  // needed reprice + archive; `delivery_platforms` is the first row introduced
  // by a follow-up.
  const insertedLater = followUps.flatMap(parseUpserts);

  /** What a fully migrated database actually holds, as sellable rows. */
  const effective = [...parsed, ...insertedLater]
    .filter((r) => !archivedLater.has(r.code))
    .map((r) => ({ ...r, priceCents: reprices.get(r.code) ?? r.priceCents }));

  it("retires products only through RETIRED_ADDON_CODES", () => {
    // A follow-up that archives a row without listing it in the constant would
    // leave the seed re-publishing it on every fresh database.
    for (const code of archivedLater) {
      expect([...RETIRED_ADDON_CODES]).toContain(code);
    }
  });

  it("upserts exactly the products in the catalog constant", () => {
    expect(effective.map((r) => r.code).sort()).toEqual(
      ALACARTE_CATALOG.map((p) => p.code).sort(),
    );
  });

  it("carries the same kind, billing and PRICE as the constant", () => {
    for (const row of effective) {
      const product = ALACARTE_CATALOG_BY_CODE.get(row.code)!;
      expect({
        code: row.code,
        kind: row.kind,
        billing: row.billing,
        priceCents: row.priceCents,
        requiresLicense: row.requiresLicense,
      }).toEqual({
        code: product.code,
        kind: product.kind,
        billing: product.billing,
        priceCents: product.priceCents,
        requiresLicense: product.requiresLicense,
      });
    }
  });

  it("lands every annual and credit product as draft, then publishes them in P2", () => {
    // P1 could not publish an annual row: QuoteService still mapped a
    // non-recurring cadence to oneTime and purchase() still gave it a 30-day
    // period, so a published ₺2.990/yr licence would have been sold as a flat
    // 30-day charge. The follow-up migration takes them live alongside the
    // proration engine — and must cover EVERY product it drafted, or a
    // product silently stays unbuyable forever.
    const publishSql = readFileSync(
      join(
        __dirname,
        "../../../prisma/migrations/20260811110000_alacarte_publish_catalog/migration.sql",
      ),
      "utf8",
    );
    for (const row of parsed) {
      if (row.kind === "service") {
        expect(row.status).toBe("published");
      } else {
        expect(row.status).toBe("draft");
        expect(publishSql).toContain(`'${row.code}'`);
      }
    }
    expect(publishSql).toMatch(/SET "status" = 'published'/);
  });

  it("archives — never deletes — the retired device-capacity products", () => {
    // code is not reusable and TenantAddOn.addOnId is onDelete: Restrict.
    for (const code of RETIRED_ADDON_CODES) {
      expect(sql).toContain(`'${code}'`);
    }
    expect(sqlOnly).toMatch(/SET "status" = 'archived'/);
    expect(sqlOnly).not.toMatch(/DELETE FROM "marketplace_addons"/);
  });

  it("clears the retired plan: dep from fiscal_hugin", () => {
    const hugin = parsed.find((r) => r.code === "fiscal_hugin");
    expect(hugin).toBeDefined();
    // No executable statement may carry a plan: dep. Plans are retired, so
    // such a dep can never resolve and would 400 every Hugin purchase.
    expect(sqlOnly).not.toContain("plan:");
  });

  it("uses the snake_case mapped table name everywhere", () => {
    // A hand-written migration that says "MarketplaceAddOn" takes 42P01 in
    // production and passes every test that runs against a db-push database.
    expect(sqlOnly).not.toMatch(/"MarketplaceAddOn"|"TenantAddOn"|"Tenant"/);
    expect(downOnly).not.toMatch(/"MarketplaceAddOn"|"TenantAddOn"|"Tenant"/);
    expect(sqlOnly).toContain('"marketplace_addons"');
    expect(downOnly).toContain('"tenant_addons"');
  });

  it("has a down that restores every pre-3.3 code and guards paid deletes", () => {
    const preExisting = [
      "kds_extra_screen",
      "kds_extra_station",
      "extra_tablet",
      "extra_branch",
      "fiscal_efatura",
      "fiscal_hugin",
      "delivery_yemeksepeti",
      "delivery_getir",
      "delivery_trendyol_yemek",
      "caller_id_integration",
      "advanced_reports",
      "api_access",
      "priority_support",
      "onsite_install_full",
    ];
    for (const code of preExisting) {
      expect(downOnly).toContain(`'${code}'`);
    }
    // The rollback restores the original (buggy) dep — that WAS the state.
    expect(downOnly).toContain("ARRAY['plan:PRO']::TEXT[]");
    // And it must never strand a purchase.
    expect(downOnly).toMatch(
      /DELETE FROM "marketplace_addons"[\s\S]*NOT EXISTS[\s\S]*"tenant_addons"/,
    );
  });

  it("deletes in the down exactly the codes the up introduced", () => {
    const preExisting = new Set([
      "kds_extra_screen",
      "kds_extra_station",
      "extra_tablet",
      "extra_branch",
      "fiscal_efatura",
      "fiscal_hugin",
      "delivery_yemeksepeti",
      "delivery_getir",
      "delivery_trendyol_yemek",
      "caller_id_integration",
      "advanced_reports",
      "api_access",
      "priority_support",
      "onsite_install_full",
    ]);
    // The codes the BASE migration actually created. Deriving them from the
    // catalog constant is wrong: every code a FOLLOW-UP migration inserts
    // (delivery_platforms today, the card-shift row next) would join this list
    // and then be looked for in P1's down — which never created it, so it can
    // never delete it. `parsed` is the base file's own INSERTs.
    const introduced = parsed
      .map((r) => r.code)
      .filter((c) => !preExisting.has(c))
      .sort();
    const deleteBlock = downOnly.slice(downOnly.indexOf("DELETE FROM"));
    for (const code of introduced) {
      expect(deleteBlock).toContain(`'${code}'`);
    }
    // ...and nothing that pre-existed.
    for (const code of preExisting) {
      expect(deleteBlock).not.toContain(`'${code}'`);
    }
  });

  it("keeps every follow-up migration on snake_case table names", () => {
    // A hand-written migration that says "TenantAddOn" takes 42P01 in
    // production and passes every test that runs against a db-push database.
    // The DOWN files are swept too: a PascalCase name there stays invisible
    // until a production ROLLBACK runs it, which is the worst possible moment
    // to discover it — the rollback then dies half-applied.
    for (const f of [...followUps, ...followUpDowns]) {
      expect(executableSql(f)).not.toMatch(
        /"MarketplaceAddOn"|"TenantAddOn"|"Tenant"|"RenewalCycle"|"CheckoutIntent"|"AuditLog"/,
      );
    }
  });

  it("moves delivery ownership instead of stranding it at renewal", () => {
    // Archiving alone keeps the grant (the projector never reads the catalog
    // row's status) but silently drops the line from the renewal invoice:
    // RenewalCycleService builds the cart from owned codes, QuoteService drops
    // an unpublished row with "addon_not_purchasable", the sweeper expires the
    // ownership row, and addon-purchasability then BLOCKS buying the package
    // with ADDON_ALREADY_GRANTED. So ownership has to move.
    const exec = executableSql(readFileSync(BUNDLE_UP, "utf8"));
    expect(exec).toMatch(/UPDATE "tenant_addons"[\s\S]*SET "addOnId"/);
    expect(exec).toContain("'migratedFrom'");
    expect(exec).toMatch(/DELETE FROM "renewal_cycles"[\s\S]*'open'/);
  });

  it("dedupes per (tenantId, branchId) so a second branch keeps what it paid for", () => {
    // Partitioning by tenantId ALONE cancels the delivery row a tenant bought
    // separately for its second branch, and the projector grants row by row
    // (plan-projector.service.ts:306 — scope: ta.branchId ? "branch" :
    // "tenant"), so that branch silently loses access it PAID for. That is the
    // exact failure the ownership transfer exists to prevent, so it must not
    // be re-introduced one level down. PARTITION BY uses GROUP BY's equality
    // rules, so tenant-wide (branchId IS NULL) rows still collapse into one
    // partition and still dedupe.
    const exec = executableSql(readFileSync(BUNDLE_UP, "utf8"));
    expect(exec).toMatch(/PARTITION BY\s+ta\."tenantId",\s*ta\."branchId"/);

    // The 3c guard has to match that scope: one bundle row per branch, never a
    // second for the SAME branch. IS NOT DISTINCT FROM, not `=`: NULL = NULL is
    // NULL rather than true, so `=` would let a duplicate through on every
    // tenant-wide row.
    const guard = exec.slice(exec.indexOf('SET "addOnId"'));
    expect(guard).toMatch(
      /x\."branchId"\s+IS NOT DISTINCT FROM\s+"tenant_addons"\."branchId"/,
    );
  });

  it("stamps the closed dedupe row's prior state before cancelling it", () => {
    // down.sql's restore (statement 1) has exactly ONE source of truth for
    // the pre-migration status/cancelledAt/endedAt of a row that 3b closes:
    // this jsonb_build_object stamp, written in the SAME UPDATE that sets
    // "status" = 'cancelled'. If this stamp is ever dropped from 3b, the up
    // still runs clean (nothing here reads it back), every other tripwire in
    // this file stays green, and a rollback later leaves the row PERMANENTLY
    // cancelled with no data left to reconstruct from — the exact failure
    // the down.sql restore exists to prevent, introduced one migration
    // earlier where nothing catches it.
    //
    // Scoped to the 3b UPDATE itself (from its "status" = 'cancelled' SET
    // clause to the statement's closing `;`) rather than the whole file, so a
    // mutation that deletes just the pricingMeta stamp — leaving the
    // "status"/"cancelledAt"/"endedAt" SETs intact — cannot be masked by
    // some other jsonb_build_object elsewhere (statement 2a's audit_logs
    // insert also mentions 'migratedPriorStatus', but against a DIFFERENT
    // column on a DIFFERENT table).
    const up = executableSql(readFileSync(BUNDLE_UP, "utf8"));
    const stmt3bStart = up.indexOf('SET "status" = \'cancelled\'');
    const stmt3b = up.slice(stmt3bStart, up.indexOf(";", stmt3bStart) + 1);
    expect(stmt3b).toMatch(
      /jsonb_build_object\(\s*'migratedPriorStatus',\s*r\.prior_status/,
    );
    expect(stmt3b).toMatch(
      /'migratedPriorCancelledAt',\s*to_jsonb\(r\.prior_cancelled_at\)/,
    );
    expect(stmt3b).toMatch(
      /'migratedPriorEndedAt',\s*to_jsonb\(r\.prior_ended_at\)/,
    );
  });

  it("guards the bundle up against in-flight checkout intents", () => {
    // A paid-but-unprovisioned intent names an archived SKU; settlement
    // re-quotes, the row drops out, the 1-kuruş tolerance blows and provision
    // is REFUSED with the card already charged (checkout.service.ts:233-243).
    // There is no automatic refund rail, so the migration must refuse to run.
    //
    // Scoped to the DO block and pinned to the THRESHOLD. A file-spanning
    // /"checkout_intents"[\s\S]*RAISE EXCEPTION/ passes just as happily when
    // the guard is neutered to `IF n > 999999999 THEN` — a guard that can
    // never fire is worse than none, because the file still reads protected.
    const exec = executableSql(readFileSync(BUNDLE_UP, "utf8"));
    const doBlock = exec.slice(exec.indexOf("DO $$"), exec.indexOf("END $$;"));
    expect(doBlock).toContain('FROM "checkout_intents"');
    expect(doBlock).toMatch(/IF\s+n\s*>\s*0\s+THEN\s+RAISE EXCEPTION/);
  });

  it("aborts on open cycles too close to the anniversary to be rebuilt", () => {
    // The mirror of the intent guard. Statement 4 deliberately leaves open
    // cycles whose anniversary is inside a day, because nextAnniversary()
    // jumps to NEXT year once today >= the anniversary and the generator can
    // never put them back. But LEAVING them is not harmless: the frozen cart
    // still names a retired SKU, quote.service drops the archived line, the
    // buyer is charged the reduced total, confirmAndProvision provisions the
    // reduced cart, and the bundle row 3c just created is never renewed —
    // past_due, then expired at grace. That is precisely the failure the
    // ownership transfer exists to prevent, displaced by a day plus grace.
    // So the deploy STOPS instead of trusting someone to have run a query.
    //
    // The two thresholds must stay complementary — `>` in the DELETE, `<=`
    // here — so every open unpaid cycle is either removed or blocks the
    // deploy, and none is silently left behind.
    const exec = executableSql(readFileSync(BUNDLE_UP, "utf8"));
    const doBlock = exec.slice(exec.indexOf("DO $$"), exec.indexOf("END $$;"));
    expect(doBlock).toContain('FROM "renewal_cycles"');
    expect(doBlock).toMatch(
      /"anniversaryAt"\s*<=\s*NOW\(\)\s*\+\s*INTERVAL\s+'1 day'/,
    );
    expect(doBlock).toMatch(/IF\s+due_n\s*>\s*0\s+THEN\s+RAISE EXCEPTION/);
  });

  it("only deletes renewal cycles the 06:00 generator can rebuild", () => {
    // nextAnniversary() (anniversary.ts:114-121) jumps to NEXT year once today
    // >= the anniversary, so deleting an already-due open cycle destroys both
    // the invoice and the only trigger lapseUnpaidCycles has.
    const exec = executableSql(readFileSync(BUNDLE_UP, "utf8"));
    // Pinned to the REAL threshold. /"anniversaryAt"\s*>\s*NOW\(\)/ alone
    // still passes when the protection is rewritten to
    // `> NOW() - INTERVAL '10 years'`, which deletes every open cycle there
    // is — the precise regression this test exists to catch.
    const del = exec.slice(exec.indexOf('DELETE FROM "renewal_cycles"'));
    expect(del).toMatch(
      /"anniversaryAt"\s*>\s*NOW\(\)\s*\+\s*INTERVAL\s+'1 day'/,
    );
  });

  it("never deletes a marketplace_addons row from the bundle up", () => {
    expect(executableSql(readFileSync(BUNDLE_UP, "utf8"))).not.toMatch(
      /DELETE FROM "marketplace_addons"/,
    );
  });

  it("guards the bundle down's delete with a tenant_addons NOT EXISTS", () => {
    const down = executableSql(readFileSync(BUNDLE_DOWN, "utf8"));
    expect(down).toMatch(
      /DELETE FROM "marketplace_addons"[\s\S]*NOT EXISTS[\s\S]*"tenant_addons"/,
    );
  });

  it("restores the archived catalog rows to their stamped prior status", () => {
    // The down must NOT write 'published' unconditionally: the up only
    // archives rows that WERE published, so a row an operator archived before
    // the migration must not come back on sale. The stamp lives in audit_logs
    // because marketplace_addons has no free-form meta column.
    const up = executableSql(readFileSync(BUNDLE_UP, "utf8"));
    const down = executableSql(readFileSync(BUNDLE_DOWN, "utf8"));
    expect(up).toMatch(/INSERT INTO "audit_logs"[\s\S]*migratedPriorStatus/);
    expect(down).toContain("migratedPriorStatus");
    expect(down).not.toMatch(/SET "status" = 'published'/);

    // ...and it reverts ONLY what the up actually wrote. The stamp alone
    // cannot tell "the up archived it" from "the up archived it and an
    // operator then moved it to draft"; without this guard the rollback
    // overwrites that operator decision and re-publishes the row into the
    // store. A rollback that rewrites operator state is not a faithful
    // inverse.
    expect(down).toMatch(/AND m\."status" = 'archived'/);
  });

  it("restores the dedupe timestamps instead of nulling them", () => {
    // A faithful inverse writes the pre-migration cancelledAt/endedAt back
    // from the stamp. The negative lookahead matters: NULLIF(...) legitimately
    // starts with NULL, and a bare /= NULL/ would flag the correct code.
    //
    // Scoped to statement 1 (the dedupe-timestamp restore, up to its closing
    // `;`) rather than the whole file. A bare toContain("migratedPriorCancelledAt")
    // is satisfied by the SAME statement's pricingMeta key-strip expression
    // (`- 'migratedPriorCancelledAt'`, a jsonb `-` delete-key, a few lines
    // below the SET this test is meant to guard) — so deleting the two SET
    // clauses below and leaving only the key-strip still reads "contains the
    // string" and passes. Anchoring on the `->>` text-extraction operator
    // pins it to the actual restore assignment, which is the only place in
    // the file that operator is paired with these two key names.
    const down = executableSql(readFileSync(BUNDLE_DOWN, "utf8"));
    const stmt1Start = down.indexOf('UPDATE "tenant_addons" t');
    const stmt1 = down.slice(stmt1Start, down.indexOf(";", stmt1Start) + 1);
    expect(stmt1).toMatch(
      /"cancelledAt"\s*=\s*NULLIF\(t\."pricingMeta"\s*->>\s*'migratedPriorCancelledAt',\s*'null'\)::timestamp/,
    );
    expect(stmt1).toMatch(
      /"endedAt"\s*=\s*NULLIF\(t\."pricingMeta"\s*->>\s*'migratedPriorEndedAt',\s*'null'\)::timestamp/,
    );
    expect(stmt1).not.toMatch(/"cancelledAt"\s*=\s*NULL(?![A-Z])/);
  });

  it("collapses an emptied pricingMeta back to NULL instead of leaving {} behind", () => {
    // up always writes pricingMeta via COALESCE(t."pricingMeta", '{}'::jsonb)
    // || …, so a row whose pricingMeta was NULL before the migration carries
    // a real jsonb object afterwards. Stripping the migration's own keys back
    // out at rollback then leaves an empty object, `{}`, not the original
    // NULL — a rolled-back row would no longer be byte-for-byte identical to
    // its pre-migration self. The NULLIF(…, '{}'::jsonb) wrapper is the only
    // thing that turns that empty object back into NULL, and BOTH restore
    // statements need their own copy of it (statement 1 rewrites the dedupe
    // stamp away, statement 2 rewrites the migratedFrom stamp away) — a
    // mutation dropping the wrapper from just one of the two must not be
    // maskable by the other, so each is asserted against its OWN sliced
    // statement rather than the file as a whole.
    const down = executableSql(readFileSync(BUNDLE_DOWN, "utf8"));

    const stmt1Start = down.indexOf('UPDATE "tenant_addons" t');
    const stmt1End = down.indexOf(";", stmt1Start) + 1;
    const stmt1 = down.slice(stmt1Start, stmt1End);
    expect(stmt1).toMatch(/"pricingMeta"\s*=\s*NULLIF\([\s\S]*?'\{\}'::jsonb\)/);

    const stmt2Start = down.indexOf('UPDATE "tenant_addons" t', stmt1End);
    const stmt2 = down.slice(stmt2Start, down.indexOf(";", stmt2Start) + 1);
    expect(stmt2).toMatch(
      /"pricingMeta"\s*=\s*NULLIF\(t\."pricingMeta"\s*-\s*'migratedFrom',\s*'\{\}'::jsonb\)/,
    );
  });
});
