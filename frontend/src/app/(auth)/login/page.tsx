'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useTranslation } from 'react-i18next';
import Image from 'next/image';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ArrowLeft, Eye, EyeOff, Lock, Mail, ArrowRight, ShieldCheck, Star } from 'lucide-react';
import { postLoginPath, useAuthStore } from '@/lib/auth-store';
import { GoogleSignInButton } from '@/features/auth/GoogleSignInButton';

function LoginPageContent() {
  const { t } = useTranslation('auth');
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const router = useRouter();
  const searchParams = useSearchParams();
  const login = useAuthStore((state) => state.login);
  const loginWithGoogle = useAuthStore((state) => state.loginWithGoogle);
  const next = searchParams.get('next');
  const registerHref = next ? `/register?next=${encodeURIComponent(next)}` : '/register';
  const forgotPasswordHref = next ? `/forgot-password?next=${encodeURIComponent(next)}` : '/forgot-password';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);
    try {
      const result = await login(email, password);
      if (!result.success) {
        // Correct password but the email OTP has not been entered yet: go to the OTP screen.
        if (result.code === 'AUTH_EMAIL_NOT_VERIFIED') {
          const verifiedEmail = email.trim().toLowerCase();
          router.push(
            `/verify-email?email=${encodeURIComponent(verifiedEmail)}${
              next ? `&next=${encodeURIComponent(next)}` : ''
            }`,
          );
          return;
        }
        setError(result.message);
        return;
      }

      router.replace(postLoginPath(result.user.role, next));
    } finally {
      setIsLoading(false);
    }
  };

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

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background font-sans antialiased text-foreground">
      <main className="flex min-h-0 flex-1">
        <div className="grid w-full flex-1 grid-cols-1 bg-white lg:grid-cols-12">
          
          {/* Left Form Section */}
          <div className="lg:order-2 lg:col-span-7 overflow-y-auto p-6 sm:p-8 flex flex-col relative pt-14 lg:pt-6">
            <Link href="/" className="absolute top-4 right-4 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
              <ArrowLeft className="size-3.5" aria-hidden /> {t('errorPage.home', { ns: 'common' })}
            </Link>
            <div className="max-w-md mx-auto my-auto w-full">
              <div className="mb-8">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary/10 text-primary text-xs font-semibold mb-3">
                  <ShieldCheck className="size-3.5" /> {t('login.badge')}
                </span>
                <h1 className="text-2xl sm:text-3xl font-bold text-foreground tracking-tight">
                  {t('login.title')}
                </h1>
                <p className="text-muted-foreground text-sm mt-1.5">
                  {t('login.subtitle')}
                </p>
              </div>

              {/* Login Form */}
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="email" className="text-xs sm:text-sm font-semibold">
                    {t('login.emailLabel')}
                  </Label>
                  <div className="relative">
                    <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
                    <Input
                      id="email"
                      type="text"
                      placeholder={t('login.emailPlaceholder')}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="pl-10 h-10 sm:h-11 text-sm focus-visible:ring-primary"
                      required
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="password" className="text-xs sm:text-sm font-semibold">
                      {t('login.password')}
                    </Label>
                    <Link
                      href={forgotPasswordHref}
                      className="text-xs text-primary hover:underline font-medium"
                    >
                      {t('login.forgot')}
                    </Link>
                  </div>
                  <div className="relative">
                    <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
                    <Input
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      placeholder="••••••••"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="pl-10 pr-10 h-10 sm:h-11 text-sm focus-visible:ring-primary"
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

                {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700" role="alert">{error}</p>}

                <Button
                  type="submit"
                  disabled={isLoading}
                  className="w-full h-10 sm:h-11 bg-primary text-primary-foreground hover:bg-[#193b56] font-semibold text-sm transition-all shadow-sm gap-2 mt-2 disabled:opacity-70"
                >
                  <span>{isLoading ? t('login.submitting') : t('login.submit')}</span>
                  {!isLoading && <ArrowRight className="size-4" />}
                </Button>
              </form>

              <GoogleSignInButton onCredential={handleGoogle} disabled={isLoading} />

              <div className="mt-8 text-center text-xs sm:text-sm text-muted-foreground">
                {t('login.noAccount')}{' '}
                <Link href={registerHref} className="font-semibold text-primary hover:underline">
                  {t('login.registerNow')}
                </Link>
              </div>
            </div>
          </div>

          {/* Right Hero Image Section */}
          <div className="hidden lg:order-1 lg:col-span-5 bg-gradient-to-br from-primary/95 to-[#0b1f30] text-white p-8 lg:p-10 flex-col justify-between relative overflow-hidden lg:flex">
            <Image
              src="https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=1000&q=80"
              alt="Hero Resort Background"
              fill
              sizes="(min-width: 1024px) 40vw, 100vw"
              className="object-cover opacity-30 mix-blend-overlay pointer-events-none"
              priority
            />
            <div className="absolute inset-0 opacity-20 bg-[radial-gradient(#ffffff_1px,transparent_1px)] [background-size:16px_16px]" />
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
                {t('hero.title')}
              </h2>
              <p className="text-white/80 text-xs sm:text-sm mt-3 leading-relaxed">
                {t('hero.body')}
              </p>
            </div>

            <div className="relative z-10 mt-12 bg-white/10 backdrop-blur-md rounded-xl p-4 border border-white/20">
              <div className="flex items-center gap-1 text-amber-400 mb-2">
                {[...Array(5)].map((_, i) => (
                  <Star key={i} className="size-4 fill-amber-400" />
                ))}
              </div>
              <p className="text-xs text-white/90 italic leading-relaxed">
                &ldquo;{t('login.quote')}&rdquo;
              </p>
              <div className="mt-3 flex items-center gap-2">
                <div className="size-7 rounded-full bg-amber-400 text-primary font-bold text-xs flex items-center justify-center">
                  MN
                </div>
                <div>
                  <div className="text-xs font-semibold text-white">Minh Nhật</div>
                  <div className="text-[10px] text-white/70">{t('login.quoteRole')}</div>
                </div>
              </div>
            </div>
          </div>

        </div>
      </main>

    </div>
  );
}

export default function LoginPage() {
  return <Suspense fallback={null}><LoginPageContent /></Suspense>;
}
