import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { motion } from "framer-motion";
import { useLogin, useGoogleAuth } from "../../features/auth/authApi";
import Button from "../../components/ui/Button";
import Input from "../../components/ui/Input";
import PasswordInput from "../../components/ui/PasswordInput";
import Checkbox from "../../components/ui/Checkbox";
import SocialLoginButtons from "../../components/ui/SocialLoginButtons";
import AuthLayout from "../../components/auth/AuthLayout";
import { useAuthStore } from "../../store/authStore";
import { AlertCircle, CheckCircle, ShieldCheck } from "lucide-react";
import { canSignUpHere } from "../../features/nativeApp/appPages";
import { isNativeApp } from "../../lib/native/platform";
import { getApiErrorCode } from "../../lib/api-error";

interface LocationState {
  pendingApproval?: boolean;
  message?: string;
  // Set by ProtectedRoute when it bounces an unauthenticated visitor.
  // Carries the original `pathname + search + hash` so deeplinks (e.g.
  // /admin/store?sku=... from the landing storefront) survive login.
  from?: string;
}

// One-shot read of the post-login return path stashed by api.ts's 401
// response interceptor (warm-session expiry → hard reload → React
// Router state would be wiped). Clears on read so a subsequent visit
// to /login doesn't reuse a stale target.
function readAndClearReturnPath(): string | null {
  try {
    const value = window.sessionStorage.getItem("postLoginReturn");
    if (value) window.sessionStorage.removeItem("postLoginReturn");
    return value;
  } catch {
    return null;
  }
}

const LoginPage = () => {
  const { t } = useTranslation(["auth", "validation", "branch"]);
  const [rememberMe, setRememberMe] = useState(false);
  // Shown after a failed sign-in. The most common cause of "my password
  // doesn't work" is an account created via Google (no password set), so the
  // hint steers the user to the Google button / password reset. Generic (shown
  // on every failure) so it leaks no account-existence info.
  const [showAuthHelp, setShowAuthHelp] = useState(false);
  // İki adımlı doğrulama: the first attempt answered TWO_FACTOR_REQUIRED, so
  // keep what was entered and ask for the authenticator code.
  const [secondFactor, setSecondFactor] = useState<
    | { kind: "password"; email: string; password: string }
    | { kind: "google"; credential: string }
    | null
  >(null);
  const [totpCode, setTotpCode] = useState("");
  const location = useLocation();
  const locationState = location.state as LocationState | null;

  const loginSchema = z.object({
    email: z
      .string()
      .email(
        t("validation:validation.email", "Please enter a valid email address"),
      ),
    password: z
      .string()
      .min(
        6,
        t("validation:validation.minLength", {
          count: 6,
          defaultValue: "Must be at least {{count}} characters",
        }),
      ),
  });

  type LoginFormData = z.infer<typeof loginSchema>;

  const navigate = useNavigate();
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const { mutate: login, isPending } = useLogin();
  const { mutate: googleAuth, isPending: isGooglePending } = useGoogleAuth();

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
    mode: "onBlur",
  });

  // Post-login redirect target. Two paths feed it:
  //   1. `state.from` — set by ProtectedRoute when it bounced an
  //      unauthenticated visitor on a cold deeplink (cheap, in-SPA).
  //   2. sessionStorage `postLoginReturn` — set by api.ts's 401
  //      response interceptor when a warm session expires and we
  //      do a hard `window.location.href` reload (history.state
  //      doesn't survive that). One-shot — cleared on read.
  // Either path runs through the same internal-path regex so an
  // attacker can't sneak `//evil.com` or `http://evil.com` in.
  const postLoginTarget = useMemo(() => {
    const candidate =
      locationState?.from ||
      (typeof window !== "undefined" ? readAndClearReturnPath() : null);
    // v2.8.97 — tighter shape check. Pre-fix the regex `^/[^/]` accepted
    // any path starting with a single-slash + non-slash char, which
    // let `/javascript:alert(1)` and other weird shapes through to
    // navigate(). The new check additionally rejects:
    //   - protocol-relative `//evil.com` (already covered by [^/] but
    //     pinned explicitly)
    //   - any `:` in the path (kills `javascript:` and other URIs)
    //   - backslashes (kills `\\evil.com` IE-style absolute URLs)
    //   - the /login self-loop
    if (
      candidate &&
      typeof candidate === "string" &&
      candidate.length < 1024 &&
      /^\/[a-zA-Z0-9_\-/?#=&%.]*$/.test(candidate) &&
      !candidate.startsWith("//") &&
      !candidate.startsWith("/login")
    ) {
      return candidate;
    }
    return "/dashboard";
    // Computed once at mount; failed-login re-renders don't change it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (isAuthenticated) {
      navigate(postLoginTarget, { replace: true });
    }
  }, [isAuthenticated, navigate, postLoginTarget]);

  const onSubmit = (data: LoginFormData) => {
    setShowAuthHelp(false);
    login(data, {
      onSuccess: () => {
        navigate(postLoginTarget, { replace: true });
      },
      // Surface the "did you sign up with Google?" hint. useLogin already
      // toasts the server message; this adds persistent, actionable guidance.
      onError: (error) => {
        if (getApiErrorCode(error) === "TWO_FACTOR_REQUIRED") {
          setSecondFactor({
            kind: "password",
            email: data.email,
            password: data.password,
          });
          return;
        }
        setShowAuthHelp(true);
      },
    });
  };

  const submitSecondFactor = (e: React.FormEvent) => {
    e.preventDefault();
    if (!secondFactor || !totpCode.trim()) return;
    const done = {
      onSuccess: () => navigate(postLoginTarget, { replace: true }),
    };
    if (secondFactor.kind === "password") {
      login(
        {
          email: secondFactor.email,
          password: secondFactor.password,
          totpCode: totpCode.trim(),
        },
        done,
      );
    } else {
      googleAuth(
        { credential: secondFactor.credential, totpCode: totpCode.trim() },
        done,
      );
    }
  };

  // Google sign-in: the official Google Identity Services button hands us an
  // ID token (credential), which the backend verifies (audience + signature).
  // Secure flow — no access token in the browser.
  const handleGoogleSuccess = (credential: string) => {
    googleAuth(credential, {
      onSuccess: () => {
        navigate(postLoginTarget, { replace: true });
      },
      onError: (error) => {
        if (getApiErrorCode(error) === "TWO_FACTOR_REQUIRED") {
          setSecondFactor({ kind: "google", credential });
        }
      },
    });
  };

  const containerVariants = {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: {
        staggerChildren: 0.1,
      },
    },
  };

  const itemVariants = {
    hidden: { opacity: 0, y: 20 },
    visible: {
      opacity: 1,
      y: 0,
      transition: {
        duration: 0.4,
      },
    },
  };

  return (
    <AuthLayout variant="login">
      <motion.div
        variants={containerVariants}
        initial="hidden"
        animate="visible"
        className="w-full"
      >
        {/* Pending Approval Banner */}
        {locationState?.pendingApproval && (
          <motion.div
            variants={itemVariants}
            className="mb-6 p-4 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-3"
          >
            <CheckCircle className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
            <div>
              <p className="text-amber-800 font-medium">
                {t("auth:login.registrationSuccessful")}
              </p>
              <p className="text-amber-700 text-sm mt-1">
                {locationState.message ||
                  t("auth:login.pendingApprovalMessage")}
              </p>
            </div>
          </motion.div>
        )}

        {/* Failed-login helper: most "password doesn't work" cases are
        Google-created accounts (no password). Steer to the Google button /
        reset. Shown generically so it reveals no account-existence info. */}
        {showAuthHelp && (
          <motion.div
            variants={itemVariants}
            className="mb-6 p-4 bg-blue-50 border border-blue-200 rounded-xl flex items-start gap-3"
          >
            <AlertCircle className="w-5 h-5 text-blue-600 flex-shrink-0 mt-0.5" />
            <p className="text-blue-800 text-sm">{isNativeApp() ? t("mobile:login.help") : t("auth:login.authHelp")}</p>
          </motion.div>
        )}

        {/* Header */}
        <motion.div variants={itemVariants} className="mb-8">
          <h1 className="mb-2 pe-14 font-[Gabarito,system-ui] text-[2rem] font-extrabold leading-[1.05] tracking-tight text-[#2c1226] sm:text-[2.5rem] lg:pe-0">
            {t("auth:login.welcomeBack", "Welcome Back")}
          </h1>
          <p className="text-slate-600">
            {t(
              "auth:login.subtitle",
              "Sign in to continue managing your restaurant",
            )}
          </p>
        </motion.div>

        {secondFactor && (
          <form
            onSubmit={submitSecondFactor}
            className="space-y-4"
            aria-label={t("auth:login.twoFactor.title")}
          >
            <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-emerald-600 flex-shrink-0 mt-0.5" />
              <div>
                <p className="text-emerald-900 font-medium">
                  {t("auth:login.twoFactor.title")}
                </p>
                <p className="text-emerald-800 text-sm mt-1">
                  {t("auth:login.twoFactor.hint")}
                </p>
              </div>
            </div>
            <Input
              label={t("auth:login.twoFactor.code")}
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              maxLength={14}
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value)}
            />
            <Button
              type="submit"
              className="w-full bg-[#d4490a] py-3 text-base hover:bg-[#b83c06]"
              isLoading={isPending || isGooglePending}
            >
              {t("auth:login.twoFactor.submit")}
            </Button>
            <button
              type="button"
              className="w-full text-sm text-slate-600 hover:text-slate-800"
              onClick={() => {
                setSecondFactor(null);
                setTotpCode("");
              }}
            >
              {t("auth:login.twoFactor.back")}
            </button>
          </form>
        )}

        {/* Form */}
        {!secondFactor && (
          <motion.form
            variants={containerVariants}
            onSubmit={handleSubmit(onSubmit)}
            className="space-y-5"
          >
            <motion.div variants={itemVariants}>
              <Input
                label={t("auth:login.email")}
                type="email"
                placeholder="you@example.com"
                error={errors.email?.message}
                autoComplete="email"
                {...register("email")}
              />
            </motion.div>

            <motion.div variants={itemVariants}>
              <PasswordInput
                label={t("auth:login.password")}
                placeholder="••••••••"
                error={errors.password?.message}
                autoComplete="current-password"
                {...register("password")}
              />
            </motion.div>

            <motion.div
              variants={itemVariants}
              className="flex items-center justify-between"
            >
              <Checkbox
                label={t("auth:login.rememberMe", "Remember me")}
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
              />
              <Link
                to="/forgot-password"
                className="shrink-0 whitespace-nowrap text-sm font-medium text-[#b83c06] underline-offset-4 hover:underline"
              >
                {t("auth:login.forgotPassword")}
              </Link>
            </motion.div>

            <motion.div variants={itemVariants}>
              <Button
                type="submit"
                className="w-full bg-[#d4490a] py-3 text-base hover:bg-[#b83c06]"
                isLoading={isPending}
                disabled={isGooglePending}
              >
                {t("auth:login.submit")}
              </Button>
            </motion.div>

            <motion.div variants={itemVariants}>
              <SocialLoginButtons
                variant="login"
                onGoogleSuccess={handleGoogleSuccess}
                // Disable while either auth path is already in flight so a
                // double sign-in can't queue two mutations.
                disabled={isPending || isGooglePending}
              />
            </motion.div>

            <motion.div
              variants={itemVariants}
              className="text-center text-sm text-slate-600 pt-2"
            >
              {canSignUpHere() && (
                <>
                  {t("auth:login.noAccount")}{" "}
                  <Link
                    to="/register"
                    className="text-primary-600 hover:text-primary-700 font-semibold transition-colors"
                  >
                    {t("auth:login.register")}
                  </Link>
                </>
              )}
              {/* The app has no Google button, and an account opened with it has no
              password yet: the reset e-mail is how its owner gets one. */}
              {isNativeApp() && (
                <Link to="/forgot-password" className="mt-3 block font-medium text-primary-600 hover:text-primary-700 hover:underline">
                  {t("mobile:login.fromGoogle")}
                </Link>
              )}
              {isNativeApp() && (
                <Link to="/demo" className="mt-3 block text-slate-500 hover:text-slate-800 hover:underline">
                  {t("mobile:login.tryDemo")}
                </Link>
              )}
              <Link to="/ekran" className="mt-3 block text-slate-500 hover:text-slate-800 hover:underline">
                {t("branch:become.fromLogin")}
              </Link>
            </motion.div>
          </motion.form>
        )}
      </motion.div>
    </AuthLayout>
  );
};

export default LoginPage;
