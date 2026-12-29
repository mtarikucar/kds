import {
  describeRedirect,
  isAllowedRedirectUri,
  matchesRegistered,
} from "./redirect-uri";

describe("assistant redirect addresses", () => {
  it.each([
    "https://claude.ai/api/mcp/auth_callback",
    "http://localhost/callback",
    "http://127.0.0.1:3118/callback",
    "cursor://anysphere.cursor-retrieval/oauth/callback",
    "com.example.app:/callback",
  ])("accepts %s", (uri) => expect(isAllowedRedirectUri(uri)).toBe(true));

  it.each([
    "http://claude.ai/callback",
    "http://localhost.evil.test/callback",
    "javascript:alert(1)",
    "JavaScript://%0aalert(1)",
    "data:text/html,x",
    "https://user:pw@claude.ai/callback",
    "https://claude.ai/callback#token",
    "",
    42,
  ])("refuses %s", (uri) => expect(isAllowedRedirectUri(uri)).toBe(false));

  it("matches exactly, but lets a program on this computer pick its port", () => {
    const web = ["https://claude.ai/api/mcp/auth_callback"];
    expect(matchesRegistered(web[0], web)).toBe(true);
    expect(matchesRegistered(`${web[0]}/x`, web)).toBe(false);
    expect(
      matchesRegistered("https://claude.ai:444/api/mcp/auth_callback", web),
    ).toBe(false);

    const local = ["http://localhost/callback"];
    expect(matchesRegistered("http://localhost:51234/callback", local)).toBe(
      true,
    );
    expect(matchesRegistered("http://localhost:51234/other", local)).toBe(
      false,
    );
    expect(matchesRegistered("http://127.0.0.1:51234/callback", local)).toBe(
      false,
    );
    expect(matchesRegistered("https://localhost:51234/callback", local)).toBe(
      false,
    );
  });

  it("says where the access goes", () => {
    expect(describeRedirect("https://claude.ai/x")).toEqual({
      host: "claude.ai",
      onThisDevice: false,
    });
    expect(describeRedirect("http://127.0.0.1:99/x")).toEqual({
      host: "127.0.0.1",
      onThisDevice: true,
    });
  });
});
