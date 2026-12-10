'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { Trans, useTranslation } from 'react-i18next';
import Image from 'next/image';
import { useRouter, useSearchParams } from 'next/navigation';
import { OtpVerification } from '@/features/auth/OtpVerification';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Eye,
  EyeOff,
  Lock,
  Mail,
  User,
  ArrowRight,
  Sparkles,
  CheckCircle2,
  ArrowLeft,
} from 'lucide-react';
import { postLoginPath, useAuthStore } from '@/lib/auth-store';
import { GoogleSignInButton } from '@/features/auth/GoogleSignInButton';

function RegisterPageContent() {
  const { t } = useTranslation('auth');
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);

  const [formData, setFormData] = useState({
    fullName: '',
    email: '',
    password: '',
    confirmPassword: '',
    agreeTerms: false,
  });

  const searchParams = useSearchParams();
  const register = useAuthStore((state) => state.register);
  const loginWithGoogle = useAuthStore((state) => state.loginWithGoogle);
  const next = searchParams.get('next');
  const loginHref = next ? `/login?next=${encodeURIComponent(next)}` : '/login';

  // Google accounts are verified by Google, so no email code: the customer is signed in at once.
  const handleGoogle = async (idToken: string) => {
    setError('');
    setIsLoading(true);
    try {
      const result = await loginWithGoogle(idToken);
      if (!result.success) {
        setError(result.message);
        return;
      }
      router.replace(postLoginPath(result.user.role, next));
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (formData.password.length < 8) {
      setError(t('register.errors.minLength'));
      return;
    }
    if (!/^(?=.*[A-Za-z])(?=.*\d).+$/.test(formData.password)) {
      setError(t('password.needLetterDigit'));
      return;
    }
    if (formData.password !== formData.confirmPassword) {
      setError(t('password.mismatch'));
      return;
    }
    if (!formData.agreeTerms) {
      setError(t('register.errors.terms'));
      return;
    }

    setIsLoading(true);
    try {
      const result = await register({
        name: formData.fullName,
        email: formData.email,
        password: formData.password,
      });

      if (!result.success) {
        setError(result.message);
        return;
      }

      setPendingEmail(result.email);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background font-sans antialiased text-foreground">
      <main className="flex min-h-0 flex-1">
        <div className="grid w-full flex-1 grid-cols-1 bg-white lg:grid-cols-12">
          
          {/* Left / Branding Section */}
          <div className="hidden lg:col-span-5 bg-gradient-to-br from-primary to-[#122e44] text-white p-8 lg:p-10 flex-col justify-between relative overflow-hidden lg:flex">
            <Image
              src="https://images.unsplash.com/photo-1582719508461-905c673771fd?auto=format&fit=crop&w=1000&q=80"
              alt="Hero Resort Background"
              fill
              sizes="(min-width: 1024px) 40vw, 100vw"
              className="object-cover opacity-30 mix-blend-overlay pointer-events-none"
              priority
            />
            <div className="absolute inset-0 opacity-15 bg-[radial-gradient(#ffffff_1px,transparent_1px)] [background-size:16px_16px]" />
            <div className="relative z-10">
              <div className="flex items-center gap-2 mb-6">
                <Image
                  src="/images/logo_stayreco.png"
                  alt="StayReco Logo"
                  width={120}
                  height={40}
                  className="h-auto w-[120px] brightness-0 invert"
                />
              </div>
              <h2 className="text-2xl font-bold leading-tight">
                {t('register.hero.title')}
              </h2>
              <p className="text-white/80 text-xs sm:text-sm mt-3 leading-relaxed">
                {t('register.hero.body')}
              </p>
            </div>

            <div className="relative z-10 space-y-4 my-8">
              <div className="flex items-start gap-3 bg-white/10 backdrop-blur-md p-3.5 rounded-xl border border-white/15">
                <CheckCircle2 className="size-5 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <h4 className="text-xs sm:text-sm font-semibold">{t('register.hero.aiTitle')}</h4>
                  <p className="text-[11px] text-white/70">{t('register.hero.aiBody')}</p>
                </div>
              </div>
              <div className="flex items-start gap-3 bg-white/10 backdrop-blur-md p-3.5 rounded-xl border border-white/15">
                <CheckCircle2 className="size-5 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <h4 className="text-xs sm:text-sm font-semibold">{t('register.hero.pointsTitle')}</h4>
                  <p className="text-[11px] text-white/70">{t('register.hero.pointsBody')}</p>
                </div>
              </div>
              <div className="flex items-start gap-3 bg-white/10 backdrop-blur-md p-3.5 rounded-xl border border-white/15">
                <CheckCircle2 className="size-5 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <h4 className="text-xs sm:text-sm font-semibold">{t('register.hero.tripsTitle')}</h4>
                  <p className="text-[11px] text-white/70">{t('register.hero.tripsBody')}</p>
                </div>
              </div>
            </div>

            <div className="relative z-10 text-[11px] text-white/60">
              © {new Date().getFullYear()} StayReco. {t('register.rights')}
            </div>
          </div>

          {/* Right / Content Section */}
          <div className="lg:col-span-7 overflow-y-auto p-6 flex flex-col relative pt-14 lg:pt-6">
            <Link href="/" className="absolute top-4 right-4 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
              <ArrowLeft className="size-3.5" aria-hidden /> {t('errorPage.home', { ns: 'common' })}
            </Link>
            <div className="max-w-md mx-auto my-auto w-full">
              {pendingEmail ? (
                /* Email OTP verification step */
                <OtpVerification
                  email={pendingEmail}
                  onVerified={() => router.replace(postLoginPath(useAuthStore.getState().user?.role ?? 'customer', next))}
                />
              ) : (
                /* Registration Form */
                <>
                  <div className="mb-4">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/10 text-amber-600 text-xs font-semibold mb-2">
                      <Sparkles className="size-3.5" /> {t('register.badge')}
                    </span>
                    <h1 className="text-2xl font-bold text-foreground tracking-tight">
                      {t('verifyEmail.createAccount')}
                    </h1>
                    <p className="text-muted-foreground text-sm mt-1.5">
                      {t('register.subtitle')}
                    </p>
                  </div>

                  <form onSubmit={handleSubmit} className="space-y-3">
                    <div className="space-y-1">
                      <Label htmlFor="fullName" className="text-xs sm:text-sm font-semibold">
                        {t('register.fullName')}
                      </Label>
                      <div className="relative">
                        <User className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
                        <Input
                          id="fullName"
                          type="text"
                          placeholder={t('register.fullNamePlaceholder')}
                          value={formData.fullName}
                          onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                          className="pl-10 h-10 text-sm focus-visible:ring-primary"
                          required
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <Label htmlFor="email" className="text-xs sm:text-sm font-semibold">
                        Email
                      </Label>
                      <div className="relative">
                        <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
                        <Input
                          id="email"
                          type="email"
                          placeholder={t('login.emailPlaceholder')}
                          value={formData.email}
                          onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                          className="pl-10 h-10 text-sm focus-visible:ring-primary"
                          required
                        />
                      </div>
                    </div>

                    <div className="grid gap-3.5 sm:grid-cols-2">

                    <div className="space-y-1">
                      <Label htmlFor="password" className="text-xs sm:text-sm font-semibold">
                        {t('login.password')}
                      </Label>
                      <div className="relative">
                        <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
                        <Input
                          id="password"
                          type={showPassword ? 'text' : 'password'}
                          placeholder={t('password.placeholder')}
                          value={formData.password}
                          onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                          className="pl-10 pr-10 h-10 text-sm focus-visible:ring-primary"
                          required
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          className="absolute right-3.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                          aria-label={showPassword ? t('hidePassword') : t('showPassword')}
                        >
                          {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <Label htmlFor="confirmPassword" className="text-xs sm:text-sm font-semibold">
                        {t('register.confirmPassword')}
                      </Label>
                      <div className="relative">
                        <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
                        <Input
                          id="confirmPassword"
                          type={showConfirmPassword ? 'text' : 'password'}
                          placeholder={t('register.confirmPlaceholder')}
                          value={formData.confirmPassword}
                          onChange={(e) => setFormData({ ...formData, confirmPassword: e.target.value })}
                          className="pl-10 pr-10 h-10 text-sm focus-visible:ring-primary"
                          required
                        />
                        <button
                          type="button"
                          onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                          className="absolute right-3.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                          aria-label={showConfirmPassword ? t('hideConfirmPassword') : t('showConfirmPassword')}
                        >
                          {showConfirmPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                        </button>
                      </div>
                    </div>

                    </div>


                    <div className="flex items-start space-x-2 pt-1">
                      <Checkbox
                        id="terms"
                        checked={formData.agreeTerms}
                        onCheckedChange={(checked) => setFormData({ ...formData, agreeTerms: !!checked })}
                        className="mt-0.5"
                      />
                      <label htmlFor="terms" className="text-xs text-muted-foreground leading-relaxed cursor-pointer">
                        <Trans
                          t={t}
                          i18nKey="register.agree"
                          components={{
                            terms: <Link href="/terms" className="text-primary hover:underline font-semibold" />,
                            privacy: <Link href="/privacy" className="text-primary hover:underline font-semibold" />,
                          }}
                        />
                      </label>
                    </div>

                    {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700" role="alert">{error}</p>}

                    <Button
                      type="submit"
                      disabled={isLoading}
                      className="w-full h-10 bg-primary text-primary-foreground hover:bg-[#193b56] font-semibold text-sm transition-all shadow-sm gap-2 mt-2 disabled:opacity-70"
                    >
                      <span>{isLoading ? t('register.submitting') : t('register.submit')}</span>
                      {!isLoading && <ArrowRight className="size-4" />}
                    </Button>
                  </form>

                  <GoogleSignInButton onCredential={handleGoogle} text="signup_with" disabled={isLoading} />

                  <div className="mt-4 text-center text-xs sm:text-sm text-muted-foreground">
                    {t('register.haveAccount')}{' '}
                    <Link href={loginHref} className="font-semibold text-primary hover:underline">
                      {t('register.loginHere')}
                    </Link>
                    <p className="mt-2">
                      {t('register.ownerQuestion')}{' '}
                      <Link href="/register/partner" className="font-semibold text-primary hover:underline">
                        {t('register.becomePartner')}
                      </Link>
                    </p>
                  </div>
                </>
              )}
            </div>
          </div>

        </div>
      </main>

    </div>
  );
}

export default function RegisterPage() {
  return <Suspense fallback={null}><RegisterPageContent /></Suspense>;
}
