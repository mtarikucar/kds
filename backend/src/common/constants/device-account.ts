/**
 * A kitchen screen or waiter tablet connected with a pair code signs in with
 * an account of its own (User.authProvider = "device"). It is a machine, not
 * a colleague, so lists and counts of people leave it out.
 */
export const DEVICE_AUTH_PROVIDER = "device";

/** Spread into a User `where` to get people only. */
export const PEOPLE_ONLY = {
  authProvider: { not: DEVICE_AUTH_PROVIDER },
} as const;
