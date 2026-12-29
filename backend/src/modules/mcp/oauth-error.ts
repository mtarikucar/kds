/** An OAuth 2.1 error answer: { error, error_description } as RFC 6749 has it. */
export class OAuthError extends Error {
  constructor(
    readonly code:
      | "invalid_request"
      | "invalid_client"
      | "invalid_client_metadata"
      | "invalid_redirect_uri"
      | "invalid_grant"
      | "invalid_target"
      | "unsupported_grant_type"
      | "unsupported_response_type"
      | "access_denied",
    description: string,
    readonly status = 400,
  ) {
    super(description);
  }

  toJSON() {
    return { error: this.code, error_description: this.message };
  }
}
