import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  authorizationServerMetadata,
  protectedResourceMetadata,
} from "./mcp.constants";

/**
 * The public copies of these documents live in the site's nginx, because the
 * standards want them at the root of the domain. If the two disagree, every
 * assistant fails to connect.
 */
describe("OAuth metadata served at the site's root", () => {
  const conf = readFileSync(
    join(__dirname, "../../../../frontend/nginx.conf"),
    "utf8",
  );
  const served = (path: string) => {
    const block = conf.split(`location = ${path} {`)[1]?.split("\n    }")[0];
    const body = /return 200 '([^']+)';/.exec(block ?? "")?.[1];
    return JSON.parse(body.replace(/\$host/g, "hummytummy.com"));
  };
  const origin = "https://hummytummy.com";

  it.each([
    ["/.well-known/oauth-protected-resource"],
    ["/.well-known/oauth-protected-resource/api/mcp"],
  ])("%s is the protected resource document", (path) => {
    expect(served(path)).toEqual(protectedResourceMetadata(origin));
  });

  it("serves the authorization server document", () => {
    expect(served("/.well-known/oauth-authorization-server")).toEqual(
      authorizationServerMetadata(origin),
    );
  });

  it("names the address people paste as the resource, letter for letter", () => {
    expect(protectedResourceMetadata(origin).resource).toBe(
      "https://hummytummy.com/api/mcp",
    );
  });
});
