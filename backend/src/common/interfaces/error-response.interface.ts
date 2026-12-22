/**
 * Standardized error response interface
 * All API errors will follow this structure
 */
export interface ErrorResponse {
  /**
   * HTTP status code
   */
  statusCode: number;

  /**
   * Error message (user-friendly)
   */
  message: string | string[];

  /**
   * Error type/category label (human/category, sometimes localized or
   * class-validator's "Bad Request").
   */
  error: string;

  /**
   * Machine-readable, stable error code the client branches on for
   * actionable remediation (e.g. PROFILE_PHONE_REQUIRED → inline phone
   * prompt). Present only when the thrown exception attaches one; carries
   * no PII, so it is surfaced in every environment.
   */
  errorCode?: string;

  /**
   * Request timestamp
   */
  timestamp: string;

  /**
   * Request path
   */
  path: string;

  /**
   * Structured, actionable payload the client branches on. Present only when
   * the thrown exception attaches it.
   *
   * Today this carries the entitlement denial detail — what was required, the
   * cheapest product that satisfies it (priced for this tenant, today), and
   * whether the blocker is a missing licence or a lapsed one. The filter
   * rebuilds every error body from scratch, so anything not listed on this
   * interface is dropped; before this field existed the resolver did a catalog
   * read and a proration on EVERY 403 and the result never left the process.
   *
   * Carries no PII and is surfaced in every environment — the UI's
   * buy-this-to-continue flow depends on it in production.
   */
  actionable?: Record<string, unknown>;

  /**
   * Error details (only in development mode)
   */
  details?: any;

  /**
   * Stack trace (only in development mode)
   */
  stack?: string;

  /**
   * Request ID for tracking
   */
  requestId?: string;
}

/**
 * Business logic error codes
 */
export enum ErrorCode {
  // Authentication errors
  INVALID_CREDENTIALS = "INVALID_CREDENTIALS",
  TOKEN_EXPIRED = "TOKEN_EXPIRED",
  TOKEN_INVALID = "TOKEN_INVALID",
  UNAUTHORIZED = "UNAUTHORIZED",
  ACCOUNT_ROLE_INVALID = "ACCOUNT_ROLE_INVALID",
  // Staff account exists but an admin hasn't approved it yet (login rejected).
  ACCOUNT_PENDING_APPROVAL = "ACCOUNT_PENDING_APPROVAL",
  // Password-reset token unknown, expired, or already consumed.
  RESET_TOKEN_INVALID = "RESET_TOKEN_INVALID",
  // Email-verification code unknown, expired, or already consumed.
  VERIFICATION_CODE_INVALID = "VERIFICATION_CODE_INVALID",

  // Authorization errors
  FORBIDDEN = "FORBIDDEN",
  INSUFFICIENT_PERMISSIONS = "INSUFFICIENT_PERMISSIONS",

  // Resource errors
  RESOURCE_NOT_FOUND = "RESOURCE_NOT_FOUND",
  RESOURCE_ALREADY_EXISTS = "RESOURCE_ALREADY_EXISTS",
  RESOURCE_CONFLICT = "RESOURCE_CONFLICT",

  // Validation errors
  VALIDATION_ERROR = "VALIDATION_ERROR",
  INVALID_INPUT = "INVALID_INPUT",
  MISSING_REQUIRED_FIELD = "MISSING_REQUIRED_FIELD",

  // Business logic errors
  INSUFFICIENT_STOCK = "INSUFFICIENT_STOCK",
  ORDER_ALREADY_PAID = "ORDER_ALREADY_PAID",
  TABLE_OCCUPIED = "TABLE_OCCUPIED",
  INVALID_ORDER_STATUS = "INVALID_ORDER_STATUS",
  SUBSCRIPTION_REQUIRED = "SUBSCRIPTION_REQUIRED",
  FEATURE_NOT_AVAILABLE = "FEATURE_NOT_AVAILABLE",
  QUOTA_EXCEEDED = "QUOTA_EXCEEDED",

  // Guest (QR-menu) ordering refusals. These reach a diner's phone in
  // whatever language they picked, so they MUST carry a code the SPA can
  // localize — the raw messages are Turkish prose.
  // Tenant has coordinates configured but the browser sent none
  // (permission denied, no GPS fix, insecure origin).
  LOCATION_REQUIRED = "LOCATION_REQUIRED",
  // Guest is further from the restaurant than the tenant's configured
  // locationRadius. The body carries `geofence` (distance + radius, metres)
  // so the client can tell them how far off they are.
  LOCATION_OUT_OF_RANGE = "LOCATION_OUT_OF_RANGE",
  // Own online delivery: the tenant limits delivery to a radius, and the
  // guest sent no delivery location / a location outside it. The body of the
  // out-of-zone refusal carries `deliveryZone` (distanceKm + radiusKm).
  DELIVERY_LOCATION_REQUIRED = "DELIVERY_LOCATION_REQUIRED",
  DELIVERY_OUT_OF_ZONE = "DELIVERY_OUT_OF_ZONE",
  WHEEL_COOLDOWN = "WHEEL_COOLDOWN",
  DOMAIN_INVALID = "DOMAIN_INVALID",
  DOMAIN_PLATFORM = "DOMAIN_PLATFORM",
  DOMAIN_TOO_LONG = "DOMAIN_TOO_LONG",
  DOMAIN_TAKEN = "DOMAIN_TAKEN",
  DOMAIN_LIMIT = "DOMAIN_LIMIT",
  // Menu import: neither AI provider answered / the picture or source did
  // not yield a menu.
  MENU_AI_UNAVAILABLE = "MENU_AI_UNAVAILABLE",
  MENU_PHOTO_UNREADABLE = "MENU_PHOTO_UNREADABLE",
  MENU_SOURCE_UNREADABLE = "MENU_SOURCE_UNREADABLE",
  PUSH_DAILY_LIMIT = "PUSH_DAILY_LIMIT",
  // A COMBO product with no groups defined — a menu-setup fault the diner
  // can do nothing about except tell staff.
  COMBO_NOT_CONFIGURED = "COMBO_NOT_CONFIGURED",
  // One of the components resolved for the combo line is sold out.
  COMBO_ITEM_UNAVAILABLE = "COMBO_ITEM_UNAVAILABLE",

  // Payment errors
  PAYMENT_FAILED = "PAYMENT_FAILED",
  PAYMENT_PROCESSING_ERROR = "PAYMENT_PROCESSING_ERROR",
  INVALID_PAYMENT_METHOD = "INVALID_PAYMENT_METHOD",
  DEMO_PAYMENT_BLOCKED = "DEMO_PAYMENT_BLOCKED",
  // Veresiye: the charge would take the customer past their credit limit.
  CREDIT_LIMIT_EXCEEDED = "CREDIT_LIMIT_EXCEEDED",

  // System errors
  INTERNAL_SERVER_ERROR = "INTERNAL_SERVER_ERROR",
  SERVICE_UNAVAILABLE = "SERVICE_UNAVAILABLE",
  DATABASE_ERROR = "DATABASE_ERROR",
  EXTERNAL_SERVICE_ERROR = "EXTERNAL_SERVICE_ERROR",

  // Rate limiting
  TOO_MANY_REQUESTS = "TOO_MANY_REQUESTS",

  // Tenant errors
  TENANT_NOT_FOUND = "TENANT_NOT_FOUND",
  INVALID_TENANT = "INVALID_TENANT",
}
