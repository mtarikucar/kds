import { INestApplication } from "@nestjs/common";
import * as bodyParser from "body-parser";

/**
 * Paths whose bodies are legitimately larger than the 100 KB every other
 * request gets, which stays tight to block DoS:
 *  - webhooks: a delivery platform's order can carry 200 KB+ of line items;
 *  - menu import: a reviewed 500-row draft measures ~116 KB, and the DTO's own
 *    caps allow far more. Refusing it would discard a draft the operator may
 *    have spent import credits on;
 *  - stock import: 2000 lines are ~250 KB.
 */
const LARGE_BODIES = [
  "/api/webhooks",
  "/api/menu/import",
  "/api/stock-management/items/import",
];

/** For an app created with `bodyParser: false`. */
export function useBodyParsers(app: INestApplication) {
  const json = (limit: string) =>
    bodyParser.json({
      limit,
      verify: (req: any, _res, buf) => {
        req.rawBody = buf;
      },
    });
  // First match wins (body-parser no-ops once a parser has read the body), so
  // the path-scoped ones go before the generic one.
  for (const path of LARGE_BODIES) app.use(path, json("2mb"));
  app.use(json("100kb"));
  app.use(bodyParser.urlencoded({ limit: "100kb", extended: true }));
}
