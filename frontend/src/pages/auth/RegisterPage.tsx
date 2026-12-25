import { useEffect, useMemo, useState } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, useNavigate } from 'react-router-dom';
import { Trans, useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import { useRegister, useGoogleAuth } from '../../features/auth/authApi';
import { useGetPublicTenants } from '../../api/tenantsApi';
import Button from '../../components/ui/Button';
import Input from '../../components/ui/Input';
import PasswordInput from '../../components/ui/PasswordInput';
import PasswordStrength from '../../components/ui/PasswordStrength';
import PhoneInput from '../../components/ui/PhoneInput';
import { splitE164 } from '../../components/ui/phoneInputLogic';
import FormSelect from '../../components/ui/FormSelect';
import SocialLoginButtons from '../../components/ui/SocialLoginButtons';
import AuthLayout from '../../components/auth/AuthLayout';
import { UserRole, RegisterRequest } from '../../types';
import { DEFAULT_COUNTRY_CODE, isSupportedCountryCode } from '../../lib/countries';
import { isNativeApp } from '../../lib/native/platform';

/**
 * Sign-up, shaped for a restaurant owner who has never seen the product:
 * business name first, only the fields we really need, Google on top, and
 * straight into quick setup afterwards (no second trip through /login).
 *
 * Staff who join an existing restaurant are a different, rarer path; it
 * sits behind a link instead of a "role" select every owner had to read.
 * The country is taken from the phone number (Türkiye by default) instead
 * of asking — the operator can still change it later in settings.
 */
const RegisterPage = () => {
  const { t } = useTranslation(['auth', 'validation']);
  const navigate = useNavigate();
  const { mutate: registerUser, isPending } = useRegister();
  const { mutate: googleAuth, isPending: isGooglePending } = useGoogleAuth();
  const [joinMode, setJoinMode] = useState(false);

  // Staff join an existing restaurant by typing its address (subdomain);
  // the backend answers with at most that one tenant.
  const [restaurantCode, setRestaurantCode] = useState('');
  const [debouncedCode, setDebouncedCode] = useState('');
  useEffect(() => {
    const id = setTimeout(() => setDebouncedCode(restaurantCode), 400);
    return () => clearTimeout(id);
  }, [restaurantCode]);
  const { data: tenants, isFetching: tenantsLoading } = useGetPublicTenants(
    joinMode ? debouncedCode : '',
  );

  const required = t('validation:validation.required', 'This field is required');
  const registerSchema = z
    .object({
      email: z
        .string()
        .email(t('validation:validation.email', 'Please enter a valid email address')),
      password: z
        .string()
        .min(
          8,
          t('validation:validation.minLength', {
            count: 8,
            defaultValue: 'Must be at least {{count}} characters',
          }),
        )
        // Mirrors the backend RegisterDto complexity rule.
        .regex(
          /(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/,
          t(
            'validation:validation.passwordRequirements',
            'Password must contain at least 8 characters, including uppercase, lowercase, and numbers',
          ),
        ),
      firstName: z.string().trim().min(1, required),
      lastName: z.string().trim().min(1, required),
      // Required: PayTR checkout needs a phone. PhoneInput emits E.164 or ''.
      phone: z
        .string()
        .regex(
          /^\+[1-9]\d{6,14}$/,
          t('auth:profile.phoneInvalid', 'Lütfen geçerli bir telefon numarası girin.'),
        ),
      role: z.nativeEnum(UserRole),
      restaurantName: z.string().optional(),
      tenantId: z.string().optional(),
    })
    .superRefine((data, ctx) => {
      if (data.role === UserRole.ADMIN) {
        if (!data.restaurantName?.trim()) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: required, path: ['restaurantName'] });
        }
      } else if (!data.tenantId) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: required, path: ['tenantId'] });
      }
    });

  type RegisterFormData = z.infer<typeof registerSchema>;

  const {
    register,
    handleSubmit,
    watch,
    control,
    setValue,
    formState: { errors },
  } = useForm<RegisterFormData>({
    resolver: zodResolver(registerSchema),
    defaultValues: { role: UserRole.ADMIN },
  });

  const [password = '', businessName = '', firstName, lastName, phone = '', email = ''] = watch([
    'password', 'restaurantName', 'firstName', 'lastName', 'phone', 'email',
  ]);
  // The restaurant beside the form is furnished one answer at a time.
  const answered = [
    joinMode || businessName.trim(),
    firstName?.trim() && lastName?.trim(),
    /^\+[1-9]\d{6,14}$/.test(phone),
    /^\S+@\S+\.\S+$/.test(email),
    password.length >= 8,
  ].filter(Boolean).length;

  const switchMode = (staff: boolean) => {
    setJoinMode(staff);
    setValue('role', staff ? UserRole.WAITER : UserRole.ADMIN);
  };

  const foundTenant = useMemo(() => {
    const code = debouncedCode.trim().toLowerCase();
    if (!joinMode || !tenants || code.length < 2) return null;
    return tenants.find((tenant) => tenant.subdomain === code) ?? null;
  }, [tenants, debouncedCode, joinMode]);

  const foundTenantId = foundTenant?.id ?? '';
  useEffect(() => {
    setValue('tenantId', foundTenantId, { shouldValidate: !!foundTenantId });
  }, [foundTenantId, setValue]);

  const onSubmit = (data: RegisterFormData) => {
    const region = splitE164(data.phone)?.country as string | undefined;
    const payload: RegisterRequest = {
      email: data.email.trim(),
      password: data.password,
      firstName: data.firstName.trim(),
      lastName: data.lastName.trim(),
      phone: data.phone,
      role: data.role,
      countryCode: isSupportedCountryCode(region) ? region : DEFAULT_COUNTRY_CODE,
    };
    if (!joinMode) payload.restaurantName = data.restaurantName?.trim();
    else payload.tenantId = data.tenantId;

    registerUser(payload, {
      onSuccess: (response) => {
        if (response.pendingApproval) {
          navigate('/login', { state: { pendingApproval: true, message: response.message } });
        } else if (response.accessToken) {
          navigate(joinMode ? '/dashboard' : '/setup', { replace: true });
        } else {
          navigate('/login');
        }
      },
    });
  };

  const staffRoleOptions = [
    { value: UserRole.WAITER, label: t('auth:register.waiterRole') },
    { value: UserRole.KITCHEN, label: t('auth:register.kitchenRole') },
    { value: UserRole.COURIER, label: t('auth:register.courierRole') },
    { value: UserRole.MANAGER, label: t('auth:register.managerRole') },
  ];

  // Google sign-up: a new Google account without a restaurant is sent to
  // /welcome by the profile gate, which then continues to quick setup.
  const handleGoogleSuccess = (credential: string) => {
    googleAuth(credential, { onSuccess: () => navigate('/dashboard') });
  };

  const item = {
    hidden: { opacity: 0, y: 12 },
    visible: { opacity: 1, y: 0, transition: { duration: 0.3 } },
  };

  return (
    <AuthLayout
      variant="register"
      sign={businessName.trim() || t('auth:branding.panel.sign', 'Your place')}
      build={[0.1, 0.34, 0.5, 0.68, 0.84, 1][answered]}
    >
      <motion.div
        initial="hidden"
        animate="visible"
        variants={{ visible: { transition: { staggerChildren: 0.05 } } }}
        className="w-full"
      >
        <motion.div variants={item} className="mb-6">
          <h1 className="mb-2 pe-14 font-[Gabarito,system-ui] text-[2rem] font-extrabold leading-[1.05] tracking-tight text-[#2c1226] sm:text-[2.5rem] lg:pe-0">
            {joinMode
              ? t('auth:register.staffTitle', 'Join your team')
              : isNativeApp()
                ? t('mobile:login.openAccount')
                : t('auth:register.ownerTitle', 'Try free for 14 days')}
          </h1>
          <p className="text-slate-600">
            {joinMode
              ? t('auth:register.staffSubtitle', 'Enter the restaurant address your manager gave you.')
              : !isNativeApp() && t('auth:register.ownerSubtitle', 'No credit card needed. The core system is free.')}
          </p>
        </motion.div>

        {!joinMode && (
          <motion.div variants={item} className="mb-4">
            <SocialLoginButtons
              variant="register"
              placement="before"
              onGoogleSuccess={handleGoogleSuccess}
              disabled={isPending || isGooglePending}
            />
          </motion.div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          <motion.div variants={item}>
            {joinMode ? (
              <div className="space-y-4">
                <div>
                  <Input
                    label={t('auth:register.selectRestaurant')}
                    placeholder={t('auth:register.selectRestaurantPlaceholder')}
                    value={restaurantCode}
                    onChange={(e) => setRestaurantCode(e.target.value)}
                    autoCapitalize="none"
                    autoCorrect="off"
                    error={
                      errors.tenantId?.message ??
                      (!tenantsLoading && debouncedCode.trim().length >= 2 && !foundTenant
                        ? t('auth:register.restaurantNotFound')
                        : undefined)
                    }
                  />
                  <input type="hidden" {...register('tenantId')} />
                  {foundTenant && (
                    <p className="mt-1 text-sm text-green-700">
                      {t('auth:register.restaurantFound', { name: foundTenant.name })}
                    </p>
                  )}
                </div>
                <FormSelect
                  label={t('auth:register.staffRole', 'Your job')}
                  options={staffRoleOptions}
                  error={errors.role?.message}
                  {...register('role')}
                />
              </div>
            ) : (
              <Input
                label={t('auth:register.businessName', 'Business name')}
                placeholder={t('auth:register.restaurantNamePlaceholder', 'My Restaurant')}
                error={errors.restaurantName?.message}
                autoComplete="organization"
                {...register('restaurantName')}
              />
            )}
          </motion.div>

          <motion.div variants={item} className="grid grid-cols-2 gap-3">
            <Input
              label={t('auth:register.firstName')}
              error={errors.firstName?.message}
              autoComplete="given-name"
              {...register('firstName')}
            />
            <Input
              label={t('auth:register.lastName')}
              error={errors.lastName?.message}
              autoComplete="family-name"
              {...register('lastName')}
            />
          </motion.div>

          <motion.div variants={item}>
            <Controller
              name="phone"
              control={control}
              defaultValue=""
              render={({ field }) => (
                <PhoneInput
                  label={t('auth:register.phoneMobile', 'Mobile phone')}
                  value={field.value || ''}
                  onChange={field.onChange}
                  error={errors.phone?.message}
                />
              )}
            />
          </motion.div>

          <motion.div variants={item}>
            <Input
              label={t('auth:register.email')}
              type="email"
              inputMode="email"
              placeholder="ornek@isletme.com"
              error={errors.email?.message}
              autoComplete="email"
              autoCapitalize="none"
              {...register('email')}
            />
          </motion.div>

          <motion.div variants={item}>
            <PasswordInput
              label={t('auth:register.password')}
              error={errors.password?.message}
              autoComplete="new-password"
              {...register('password')}
            />
            {password.length > 0 && <PasswordStrength password={password} showRequirements />}
          </motion.div>

          <motion.div variants={item}>
            <Button
              type="submit"
              className="w-full bg-[#d4490a] py-3 text-base hover:bg-[#b83c06]"
              isLoading={isPending}
              disabled={isGooglePending}
            >
              {joinMode
                ? t('auth:register.submitStaff', 'Send join request')
                : isNativeApp()
                  ? t('mobile:login.openAccount')
                  : t('auth:register.submitOwner', 'Open my account and start the trial')}
            </Button>
            <p className="mt-3 text-xs leading-relaxed text-slate-500 text-center">
              <Trans
                t={t}
                i18nKey="auth:register.clickwrap"
                defaults="By creating an account you accept the <terms>Terms of Service</terms> and the <privacy>Privacy Policy</privacy>."
                components={{
                  terms: <Link to="/terms" className="underline hover:text-slate-700" />,
                  privacy: <Link to="/privacy" className="underline hover:text-slate-700" />,
                }}
              />
            </p>
          </motion.div>
        </form>

        <motion.div variants={item} className="mt-6 space-y-2 text-center text-sm text-slate-600">
          <p>
            {t('auth:register.haveAccount')}{' '}
            <Link to="/login" className="text-primary-600 hover:text-primary-700 font-semibold">
              {t('auth:register.login')}
            </Link>
          </p>
          {joinMode ? (
            <p>
              {t('auth:register.ownerQuestion', 'Opening your own business?')}{' '}
              <button
                type="button"
                onClick={() => switchMode(false)}
                className="text-primary-600 hover:text-primary-700 font-semibold"
              >
                {t('auth:register.ownerLink', 'Open a business account')}
              </button>
            </p>
          ) : (
            <>
              <p>
                {t('auth:register.staffQuestion', 'Joining a restaurant you work at?')}{' '}
                <button
                  type="button"
                  onClick={() => switchMode(true)}
                  className="text-primary-600 hover:text-primary-700 font-semibold"
                >
                  {t('auth:register.staffLink', 'Join as staff')}
                </button>
              </p>
              <p>
                <Link to="/demo" className="text-slate-500 underline hover:text-slate-700">
                  {t('auth:register.tryDemo', 'Try the demo first, no sign-up')}
                </Link>
              </p>
            </>
          )}
        </motion.div>
      </motion.div>
    </AuthLayout>
  );
};

export default RegisterPage;
