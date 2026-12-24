import {
  Controller,
  Post,
  Get,
  Body,
  UseGuards,
  Req,
  Res,
} from "@nestjs/common";
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiResponse,
} from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { Request, Response } from "express";
import { AuthService } from "./auth.service";
import { RegisterDto } from "./dto/register.dto";
import { CompleteProfileDto } from "./dto/complete-profile.dto";
import { LoginDto } from "./dto/login.dto";
import { GoogleAuthDto, AppleAuthDto } from "./dto/social-auth.dto";
import { AuthResponseDto } from "./dto/auth-response.dto";
import {
  ForgotPasswordDto,
  ResetPasswordDto,
  ChangePasswordDto,
} from "./dto/password-reset.dto";
import { VerifyEmailCodeDto } from "./dto/verify-email-code.dto";
import { Public } from "./decorators/public.decorator";
import { CurrentUser } from "./decorators/current-user.decorator";
import { SkipBranchScope } from "./decorators/skip-branch-scope.decorator";
import { TokenService } from "./services/token.service";
import { DemoService } from "../demo/demo.service";
import { JwtAuthGuard } from "./guards/jwt-auth.guard";
import { UnauthorizedException } from "@nestjs/common";
import { getClientIp } from "../../common/helpers/client-ip.helper";
// Cloudflare's word for who is calling, as in the throttler guard: `req.ip`
// changes with every request behind it.
import { getClientIp as getCallerIp } from "../../common/utils/ip-detection.util";

// Per-endpoint throttle budgets for sensitive auth actions
const LOGIN_THROTTLE = { default: { limit: 5, ttl: 60_000 } };
const REGISTER_THROTTLE = { default: { limit: 3, ttl: 3_600_000 } };
const FORGOT_THROTTLE = { default: { limit: 5, ttl: 60_000 } };
const VERIFY_THROTTLE = { default: { limit: 5, ttl: 60_000 } };
// Iter-82: /refresh is @Public and does a DB updateMany + findUnique
// per call; without a throttle an attacker spamming bogus refresh
// tokens triggers ~2 writes per request plus JWT verification CPU.
// Real clients rotate ~once per access-token lifetime (default 15
// minutes), so 10/min/IP is generous for a tab burst and tight enough
// to collapse the abuse window.
const REFRESH_THROTTLE = { default: { limit: 10, ttl: 60_000 } };
// Iter-82: /change-password is auth-gated, but with a stolen access
// token an attacker can brute-force the current password via repeated
// bcrypt.compare attempts. iter-43 capped the input length (anti-CPU-
// DoS); the matching throttle bounds attempt count. 5/min mirrors
// LOGIN_THROTTLE — a legitimate user changing their password retries
// at most a couple of times before they get it right.
const CHANGE_PASSWORD_THROTTLE = { default: { limit: 5, ttl: 60_000 } };

// Refresh-token cookie. `/api/auth` path scopes it to refresh + logout;
// httpOnly blocks JS access (XSS mitigation), sameSite: strict blocks
// CSRF. Secure is on outside development.
const REFRESH_COOKIE = "refreshToken";
const REFRESH_COOKIE_OPTS = (maxAgeMs: number) => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "strict" as const,
  path: "/api/auth",
  maxAge: maxAgeMs,
});
// Default 30 days — service-side lifetime still governed by JWT exp.
const REFRESH_COOKIE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

function setRefreshCookie(res: Response, token: string) {
  res.cookie(
    REFRESH_COOKIE,
    token,
    REFRESH_COOKIE_OPTS(REFRESH_COOKIE_MAX_AGE_MS),
  );
}

function clearRefreshCookie(res: Response) {
  res.clearCookie(REFRESH_COOKIE, { path: "/api/auth" });
}

/**
 * Strip the refresh token from the response body so the only channel it
 * travels in is the httpOnly cookie (not readable by JS; not persisted
 * in localStorage).
 */
function stripRefresh(
  result: AuthResponseDto,
): Omit<AuthResponseDto, "refreshToken"> {
  const { refreshToken: _r, ...rest } = result;
  return rest;
}

@ApiTags("auth")
@Controller("auth")
// The entire auth surface is tenant/user-level — never branch-scoped. The
// frontend treats every '/auth/' path as tenant-wide and omits X-Branch-Id, so
// the JWT-guarded routes here (profile, complete-profile, logout,
// change-password) MUST skip BranchGuard or they 400 with "X-Branch-Id header
// required". (@Public routes already bypass it; this covers the authed ones.)
@SkipBranchScope()
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly demoService: DemoService,
    private readonly tokenService: TokenService,
  ) {}

  @Public()
  @Throttle(REGISTER_THROTTLE)
  @Post("register")
  @ApiOperation({ summary: "Register a new user" })
  @ApiResponse({ status: 201, description: "User successfully registered" })
  @ApiResponse({ status: 409, description: "Email already in use" })
  async register(
    @Body() registerDto: RegisterDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.register(registerDto);
    if (result.refreshToken) {
      setRefreshCookie(res, result.refreshToken);
    }
    return stripRefresh(result);
  }

  @Public()
  @Throttle(LOGIN_THROTTLE)
  @Post("login")
  @ApiOperation({ summary: "Login user" })
  @ApiResponse({ status: 200, description: "User successfully logged in" })
  @ApiResponse({ status: 401, description: "Invalid credentials" })
  async login(
    @Body() loginDto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const ip = getClientIp(req);
    const userAgent = req.headers["user-agent"];
    const result = await this.authService.login(loginDto, ip, userAgent);
    if (result.refreshToken) {
      setRefreshCookie(res, result.refreshToken);
    }
    return stripRefresh(result);
  }

  @Public()
  @Throttle(REFRESH_THROTTLE)
  @Post("refresh")
  @ApiOperation({
    summary: "Refresh access token using httpOnly refresh cookie",
  })
  @ApiResponse({ status: 200, description: "Token successfully refreshed" })
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const token = req.cookies?.[REFRESH_COOKIE];
    if (!token) {
      throw new UnauthorizedException("Missing refresh token");
    }
    const ip = getClientIp(req);
    const userAgent = req.headers["user-agent"];
    const result = await this.authService.refreshToken(token, ip, userAgent);
    setRefreshCookie(res, result.refreshToken);
    return stripRefresh(result);
  }

  @UseGuards(JwtAuthGuard)
  @Get("profile")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Get current user profile" })
  @ApiResponse({ status: 200, description: "User profile retrieved" })
  async getProfile(@CurrentUser("id") userId: string) {
    return this.authService.getProfile(userId);
  }

  /**
   * Mint a demo-scoped access token so any logged-in user can switch into the
   * shared demo restaurant and explore the system with real data. Returns an
   * access token ONLY (no refresh cookie set) — the SPA keeps the real token in
   * memory and restores it on "exit demo". The demo tenant is lazily seeded on
   * first call so it exists everywhere with no manual seed step.
   */
  @UseGuards(JwtAuthGuard)
  @Post("demo-session")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Enter the interactive demo restaurant" })
  @ApiResponse({ status: 201, description: "Demo session token issued" })
  async demoSession() {
    const demoAdmin = await this.demoService.ensureDemoTenant();
    const { accessToken, primaryBranchId } =
      await this.tokenService.issueDemoAccessToken(demoAdmin);
    return {
      accessToken,
      user: {
        id: demoAdmin.id,
        email: demoAdmin.email,
        firstName: demoAdmin.firstName,
        lastName: demoAdmin.lastName,
        phone: demoAdmin.phone ?? null,
        locale: demoAdmin.locale ?? null,
        role: demoAdmin.role,
        tenantId: demoAdmin.tenantId,
        primaryBranchId,
        allowedBranchIds: [] as string[],
        isDemo: true,
      },
    };
  }

  /**
   * The same demo restaurant for a visitor who has no account yet — the
   * marketing site's "Kayıt olmadan dene". Before this, seeing the product
   * at work required signing up first. Identical token to the logged-in
   * variant (demo tenant only, no refresh cookie; DemoGuardService still
   * blocks every real-money path), rate-limited per IP because it is public.
   */
  @Public()
  @Throttle({ default: { limit: 20, ttl: 60 * 60_000 } })
  @Post("demo-session/public")
  @ApiOperation({ summary: "Enter the demo restaurant without an account" })
  @ApiResponse({ status: 201, description: "Demo session token issued" })
  async publicDemoSession() {
    return this.demoSession();
  }

  // Post-social-login (and any incomplete-profile) onboarding: collects the
  // required phone + optional name/business/address/tax/timezone/language.
  // The SPA's completion gate routes here when the user has no phone yet.
  @UseGuards(JwtAuthGuard)
  @Post("complete-profile")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Complete onboarding (phone + business details)" })
  @ApiResponse({ status: 200, description: "Profile completed" })
  async completeProfile(
    @CurrentUser("id") userId: string,
    @CurrentUser("tenantId") tenantId: string,
    @Body() dto: CompleteProfileDto,
  ) {
    return this.authService.completeProfile(userId, tenantId, dto);
  }

  @UseGuards(JwtAuthGuard)
  @Post("logout")
  @ApiBearerAuth()
  @ApiOperation({
    summary: "Log out and revoke all refresh tokens for this user",
  })
  @ApiResponse({ status: 200, description: "Logged out" })
  async logout(
    @CurrentUser("id") userId: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const ip = getClientIp(req);
    const userAgent = req.headers["user-agent"];
    const result = await this.authService.logout(userId, ip, userAgent);
    clearRefreshCookie(res);
    return result;
  }

  @Public()
  @Throttle(FORGOT_THROTTLE)
  @Post("forgot-password")
  @ApiOperation({ summary: "Request password reset" })
  @ApiResponse({
    status: 200,
    description: "Password reset email sent (if user exists)",
  })
  async forgotPassword(@Body() forgotPasswordDto: ForgotPasswordDto) {
    return this.authService.forgotPassword(forgotPasswordDto);
  }

  @Public()
  @Throttle(FORGOT_THROTTLE)
  @Post("reset-password")
  @ApiOperation({ summary: "Reset password with token" })
  @ApiResponse({ status: 200, description: "Password successfully reset" })
  @ApiResponse({ status: 400, description: "Invalid or expired token" })
  async resetPassword(@Body() resetPasswordDto: ResetPasswordDto) {
    return this.authService.resetPassword(resetPasswordDto);
  }

  @UseGuards(JwtAuthGuard)
  @Throttle(CHANGE_PASSWORD_THROTTLE)
  @Post("change-password")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Change password for authenticated user" })
  @ApiResponse({ status: 200, description: "Password successfully changed" })
  @ApiResponse({ status: 400, description: "Current password incorrect" })
  async changePassword(
    @CurrentUser("id") userId: string,
    @Body() changePasswordDto: ChangePasswordDto,
  ) {
    return this.authService.changePassword(userId, changePasswordDto);
  }

  @Public()
  @Throttle(VERIFY_THROTTLE)
  @Post("verify-email")
  @ApiOperation({ summary: "Verify email with 6-digit code" })
  @ApiResponse({ status: 200, description: "Email successfully verified" })
  @ApiResponse({
    status: 400,
    description: "Invalid or expired verification code",
  })
  async verifyEmail(@Body() dto: VerifyEmailCodeDto) {
    return this.authService.verifyEmailWithCode(dto.email, dto.code);
  }

  @UseGuards(JwtAuthGuard)
  @Throttle(VERIFY_THROTTLE)
  @Post("resend-verification")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Resend email verification" })
  @ApiResponse({ status: 200, description: "Verification email sent" })
  async resendVerification(@CurrentUser("id") userId: string) {
    return this.authService.sendEmailVerification(userId);
  }

  // Like a password: everybody in a restaurant comes from the same address.
  // The first sign-in also makes a restaurant; AuthService keeps those rare.
  @Public()
  @Throttle(LOGIN_THROTTLE)
  @Post("google")
  @ApiOperation({ summary: "Authenticate with Google OAuth" })
  @ApiResponse({
    status: 200,
    description: "Successfully authenticated with Google",
  })
  @ApiResponse({ status: 401, description: "Invalid Google token" })
  async googleAuth(
    @Body() googleAuthDto: GoogleAuthDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.googleAuth(
      googleAuthDto,
      getCallerIp(req),
    );
    setRefreshCookie(res, result.refreshToken);
    return stripRefresh(result);
  }

  @Public()
  @Throttle(LOGIN_THROTTLE)
  @Post("apple")
  @ApiOperation({ summary: "Authenticate with Apple Sign-In" })
  @ApiResponse({
    status: 200,
    description: "Successfully authenticated with Apple",
  })
  @ApiResponse({ status: 401, description: "Invalid Apple token" })
  async appleAuth(
    @Body() appleAuthDto: AppleAuthDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.appleAuth(
      appleAuthDto,
      getCallerIp(req),
    );
    setRefreshCookie(res, result.refreshToken);
    return stripRefresh(result);
  }
}
