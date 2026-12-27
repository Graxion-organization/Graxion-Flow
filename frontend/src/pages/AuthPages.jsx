import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Eye,
  EyeOff,
  Loader2,
  Sparkles,
  ArrowRight,
  ArrowLeft,
  ShieldCheck,
  CheckCircle2,
  Sun,
  Moon,
  Mail,
  RotateCcw,
} from 'lucide-react';
import { useAuthStore, useBrandingStore } from '../store';
import { authAPI } from '../services/api';
import SecurityChallengeModal from '../components/auth/SecurityChallengeModal';
import { MetaLogo } from '../components/common/BrandLogos';
import toast from 'react-hot-toast';

/* ─── Background Effects (exported for AdminAuthPage compatibility) ─── */
export const CursorGlow = () => {
  const ref = useRef(null);
  useEffect(() => {
    const move = (e) => {
      if (ref.current) {
        ref.current.style.left = `${e.clientX}px`;
        ref.current.style.top = `${e.clientY}px`;
      }
    };
    window.addEventListener('mousemove', move);
    return () => window.removeEventListener('mousemove', move);
  }, []);
  return (
    <div
      ref={ref}
      className="fixed w-64 h-64 sm:w-[320px] sm:h-[320px] rounded-full pointer-events-none z-[5] -translate-x-1/2 -translate-y-1/2 transition-[left_top] duration-100 ease-out"
      style={{ background: 'radial-gradient(circle, rgba(37,99,235,0.08) 0%, transparent 70%)' }}
    />
  );
};

export const BackgroundElements = () => (
  <div className="absolute inset-0 overflow-hidden pointer-events-none">
    <div className="absolute -top-24 right-1/4 w-[480px] h-[480px] bg-gradient-to-br from-blue-200/45 via-indigo-200/30 to-purple-200/20 dark:from-blue-600/15 dark:via-indigo-600/10 dark:to-transparent rounded-full blur-[90px]" />
    <div className="absolute bottom-0 -left-24 w-[420px] h-[420px] bg-gradient-to-tr from-emerald-100/50 via-blue-100/40 to-transparent dark:from-emerald-500/10 dark:to-transparent rounded-full blur-[80px]" />
  </div>
);

const loginSchema = z.object({
  email: z.string().email('Invalid email'),
  password: z.string().min(1, 'Password required'),
});

const registerSchema = z
  .object({
    name: z.string().min(2, 'Name too short'),
    email: z.string().email('Invalid email'),
    password: z.string().min(8, 'Min 8 characters'),
    confirmPassword: z.string(),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

/* ─── Input Wrapper (Light + Dark matched to Home) ─── */
export const AuthInput = ({ label, rightElement, error, children }) => (
  <div>
    <div className="flex items-center justify-between gap-2 mb-1.5">
      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 tracking-wide">
        {label}
      </label>
      {rightElement}
    </div>
    {children}
    {error && <p className="text-rose-600 dark:text-rose-400 text-xs font-medium mt-1.5">{error}</p>}
  </div>
);

/* ─── Auth Shell (Matches Home Page Look, Typography, Light/Dark Theme & Brand Logos) ─── */
export function AuthShell({ children, subtitle, title }) {
  const { branding, fetchBranding } = useBrandingStore();
  const brandName = 'Graxion Flow';
  const logoUrl =
    branding?.branding_logo_url ||
    'https://res.cloudinary.com/dh6uiegxw/image/upload/f_auto,q_auto,w_280/v1784957805/social_hub/qth6s6bzkoawy0q1qprl.png';

  const [theme, setTheme] = useState(() => localStorage.getItem('app-theme') || 'light');

  useEffect(() => {
    fetchBranding?.().catch(() => {});
  }, [fetchBranding]);

  useEffect(() => {
    const handleThemeChange = (e) => {
      if (e.detail?.theme) setTheme(e.detail.theme);
    };
    window.addEventListener('app-theme-change', handleThemeChange);
    return () => window.removeEventListener('app-theme-change', handleThemeChange);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    localStorage.setItem('app-theme', theme);
  }, [theme]);

  const toggleTheme = () => {
    const nextTheme = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
    window.dispatchEvent(new CustomEvent('app-theme-change', { detail: { theme: nextTheme } }));
  };

  return (
    <div className="min-h-screen flex flex-col bg-gradient-to-b from-blue-50/70 via-[#F8FAFC] to-white dark:from-blue-950/20 dark:via-[#080C15] dark:to-[#080C15] text-slate-900 dark:text-slate-100 relative overflow-x-clip font-sans">
      <BackgroundElements />

      {/* ─── Matching Header Bar ─── */}
      <header className="sticky top-0 z-40 bg-white/95 dark:bg-[#0B0F19]/95 backdrop-blur-xl border-b border-slate-200/70 dark:border-slate-800/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
          <Link to="/" className="flex items-center gap-2.5 group shrink-0">
            <img
              src={logoUrl}
              alt={brandName}
              className="h-8 w-auto max-w-[140px] object-contain shrink-0 group-hover:scale-105 transition-transform"
            />
            <span className="text-lg sm:text-xl font-extrabold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
              {brandName}
            </span>
          </Link>

          <div className="flex items-center gap-2.5 shrink-0">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs sm:text-sm font-bold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Home</span>
            </Link>
            <button
              onClick={toggleTheme}
              type="button"
              aria-label="Toggle theme"
              className="w-9 h-9 rounded-full border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors"
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4 text-slate-600" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* ─── Main Centered Split Card ─── */}
      <main className="flex-1 flex items-center justify-center px-4 py-8 sm:py-12 relative z-10">
        <div className="w-full max-w-5xl grid lg:grid-cols-12 rounded-3xl overflow-hidden border border-slate-200/90 dark:border-slate-800 bg-white/95 dark:bg-slate-900/90 backdrop-blur-xl shadow-2xl shadow-slate-900/10 dark:shadow-black/50">
          {/* Left Panel: Home-Aligned Brand Showcase */}
          <aside className="hidden lg:flex lg:col-span-5 flex-col justify-between p-9 border-r border-slate-200/80 dark:border-slate-800 bg-gradient-to-br from-blue-50/90 via-slate-50 to-white dark:from-slate-900 dark:via-[#0B1222] dark:to-[#080C15] relative overflow-hidden">
            <div className="absolute -top-20 -right-20 w-64 h-64 bg-blue-400/15 dark:bg-blue-600/15 blur-[80px] rounded-full pointer-events-none" />

            <div className="relative z-10">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white dark:bg-slate-800/90 border border-blue-100 dark:border-slate-700 shadow-xs mb-6">
                <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span className="text-xs font-bold text-blue-700 dark:text-blue-400">
                  AI-Powered Social Workspace
                </span>
              </div>

              <h2 className="text-3xl font-extrabold tracking-tight leading-[1.12] text-slate-900 dark:text-white">
                Automate every social channel in{' '}
                <span className="text-blue-600 dark:text-blue-400">one smart workspace.</span>
              </h2>

              <p className="mt-4 text-sm text-slate-600 dark:text-slate-400 leading-relaxed font-medium">
                Unify WhatsApp Business, Instagram, Facebook, YouTube, LinkedIn, and Telegram with 24/7 AI replies and scheduling.
              </p>
            </div>

            <div className="relative z-10 space-y-5 mt-8">
              <div className="space-y-2.5 text-sm text-slate-600 dark:text-slate-300 font-medium">
                {[
                  'Unified rich-media inbox for all 6 channels',
                  '24/7 AI replies + 1-click human handoff',
                  'Encrypted OAuth & role-based workspace security',
                ].map((item) => (
                  <div key={item} className="flex items-center gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    <span>{item}</span>
                  </div>
                ))}
              </div>

              {/* Matching KPI Strip */}
              <div className="grid grid-cols-3 gap-2 pt-4 border-t border-slate-200/80 dark:border-slate-800 text-center">
                <div className="bg-white/90 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/60 rounded-xl py-2.5 px-2">
                  <p className="text-sm font-extrabold text-slate-900 dark:text-white">98.4%</p>
                  <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">AI Resolution</p>
                </div>
                <div className="bg-blue-50/80 dark:bg-blue-500/10 border border-blue-200/70 dark:border-blue-500/25 rounded-xl py-2.5 px-2">
                  <p className="text-sm font-extrabold text-blue-600 dark:text-blue-400">1.2s</p>
                  <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">Avg. Reply</p>
                </div>
                <div className="bg-emerald-50/80 dark:bg-emerald-500/10 border border-emerald-200/70 dark:border-emerald-500/25 rounded-xl py-2.5 px-2">
                  <p className="text-sm font-extrabold text-emerald-600 dark:text-emerald-400">24/7</p>
                  <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">Coverage</p>
                </div>
              </div>

              <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
                <MetaLogo className="w-5 h-3.5" />
                <span>Official Meta Cloud API Partner</span>
              </div>
            </div>
          </aside>

          {/* Right Panel: Form */}
          <section className="lg:col-span-7 p-6 sm:p-9 lg:p-11 flex flex-col justify-center">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-600 dark:text-blue-400 uppercase tracking-wider">
              <ShieldCheck className="w-4 h-4" />
              Secure Access
            </div>
            <h1 className="mt-2.5 text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              {title}
            </h1>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 font-medium">{subtitle}</p>

            <div className="mt-6">{children}</div>

            <div className="mt-7 pt-5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs font-medium text-slate-400 dark:text-slate-500">
              <Link to="/privacy-policy" className="hover:text-slate-700 dark:hover:text-slate-300 transition-colors">
                Privacy Policy
              </Link>
              <span>·</span>
              <Link to="/terms-of-service" className="hover:text-slate-700 dark:hover:text-slate-300 transition-colors">
                Terms of Service
              </Link>
              <span>·</span>
              <Link to="/security" className="hover:text-slate-700 dark:hover:text-slate-300 transition-colors">
                Security
              </Link>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}

const inputClass =
  'w-full px-4 py-3 bg-slate-50/90 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-700/80 rounded-xl text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-500 dark:focus:border-blue-400 transition-all';

export function LoginPage() {
  const [showPass, setShowPass] = useState(false);
  const { login, isLoading } = useAuthStore();
  const { branding } = useBrandingStore();
  const navigate = useNavigate();
  const logoUrl =
    branding?.branding_logo_url ||
    'https://res.cloudinary.com/dh6uiegxw/image/upload/f_auto,q_auto,w_280/v1784957805/social_hub/qth6s6bzkoawy0q1qprl.png';

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm({ resolver: zodResolver(loginSchema) });

  const [challenge, setChallenge] = useState({ isOpen: false, type: null, data: null });
  const [formData, setFormData] = useState(null);

  const onSubmit = async (data) => {
    setFormData(data);
    const result = await login(data);

    if (result.success) {
      toast.success('Welcome back!');
      navigate('/app/dashboard');
    } else if (result.action) {
      setChallenge({ isOpen: true, type: result.action, data: { otpToken: result.otpToken } });
    } else {
      toast.error(result.message || 'Login failed');
    }
  };

  const handleVerifyChallenge = async (verificationData) => {
    const result = await login({ ...formData, ...verificationData, otpToken: challenge.data?.otpToken });

    if (result.success) {
      setChallenge({ isOpen: false, type: null, data: null });
      toast.success('Security verified. Welcome back!');
      navigate('/app/dashboard');
    } else if (result.action) {
      setChallenge((prev) => ({ ...prev, data: { ...prev.data, otpToken: result.otpToken } }));
      toast.error(result.message);
    } else {
      setChallenge({ isOpen: false, type: null, data: null });
      toast.error(result.message || 'Verification failed');
    }
  };

  return (
    <AuthShell title="Welcome Back" subtitle="Sign in to continue managing conversations and growth.">
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        {/* SSO Button with real Graxion logo */}
        <button
          type="button"
          onClick={() =>
            (window.location.href = `https://accounts.graxion.in/login?redirect_to=${encodeURIComponent(
              `${window.location.origin}/sso-callback`,
            )}&product=flow`)
          }
          className="w-full bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/80 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-white font-bold text-sm py-3 rounded-xl transition-all flex items-center justify-center gap-2.5 shadow-xs"
        >
          <img src={logoUrl} alt="" aria-hidden="true" className="h-5 w-5 object-contain shrink-0" />
          Continue with Graxion Account
        </button>

        <div className="relative flex items-center py-2">
          <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
          <span className="flex-shrink-0 mx-3 text-[11px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
            Or sign in with email
          </span>
          <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
        </div>

        <AuthInput label="Email Address" error={errors.email?.message}>
          <input
            {...register('email')}
            type="email"
            placeholder="you@example.com"
            className={inputClass}
          />
        </AuthInput>

        <AuthInput
          label="Password"
          rightElement={
            <Link
              to="/forgot-password"
              className="text-xs text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 transition-colors font-bold"
            >
              Forgot password?
            </Link>
          }
          error={errors.password?.message}
        >
          <div className="relative">
            <input
              {...register('password')}
              type={showPass ? 'text' : 'password'}
              placeholder="Enter your password"
              className={`${inputClass} pr-12`}
            />
            <button
              type="button"
              onClick={() => setShowPass(!showPass)}
              aria-label={showPass ? 'Hide password' : 'Show password'}
              className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors p-1"
            >
              {showPass ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
        </AuthInput>

        <button
          type="submit"
          disabled={isLoading}
          className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-3.5 rounded-full shadow-lg shadow-blue-600/25 transition-all active:scale-[0.99] disabled:opacity-70 flex items-center justify-center gap-2 mt-2"
        >
          {isLoading ? (
            <>
              <Loader2 size={18} className="animate-spin" /> Signing in...
            </>
          ) : (
            <>
              Sign In <ArrowRight size={16} />
            </>
          )}
        </button>
      </form>

      <p className="text-center text-sm text-slate-600 dark:text-slate-400 font-medium mt-6">
        Don&apos;t have an account?{' '}
        <Link
          to="/register"
          className="text-blue-600 dark:text-blue-400 font-bold hover:text-blue-700 dark:hover:text-blue-300 transition-colors"
        >
          Sign up free
        </Link>
      </p>

      <SecurityChallengeModal
        isOpen={challenge.isOpen}
        type={challenge.type}
        isLoading={isLoading}
        onVerify={handleVerifyChallenge}
        onCancel={() => setChallenge({ isOpen: false, type: null, data: null })}
      />
    </AuthShell>
  );
}

export function RegisterPage() {
  const [showPass, setShowPass] = useState(false);
  const [step, setStep] = useState('details'); // 'details' | 'otp'
  const [otpDigits, setOtpDigits] = useState(['', '', '', '', '', '']);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [emailVerificationToken, setEmailVerificationToken] = useState('');
  const otpRefs = useRef([]);

  const { register: registerUser, isLoading } = useAuthStore();
  const { branding } = useBrandingStore();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const logoUrl =
    branding?.branding_logo_url ||
    'https://res.cloudinary.com/dh6uiegxw/image/upload/f_auto,q_auto,w_280/v1784957805/social_hub/qth6s6bzkoawy0q1qprl.png';

  const invitedEmail = searchParams.get('email') || '';

  useEffect(() => {
    const refCode = searchParams.get('ref') || searchParams.get('partnerCode') || searchParams.get('ref_code');
    if (refCode) {
      localStorage.setItem('referralCode', refCode);
    }
  }, [searchParams]);

  useEffect(() => {
    if (resendCooldown <= 0) return undefined;
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  useEffect(() => {
    if (step === 'otp') {
      setTimeout(() => otpRefs.current[0]?.focus(), 50);
    }
  }, [step]);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(registerSchema),
    defaultValues: { email: invitedEmail },
  });

  const [challenge, setChallenge] = useState({ isOpen: false, type: null, data: null });
  const [formData, setFormData] = useState(null);

  const onSubmitDetails = async (data) => {
    const refCode =
      searchParams.get('ref') ||
      searchParams.get('partnerCode') ||
      searchParams.get('ref_code') ||
      localStorage.getItem('referralCode');
    const cleanEmail = data.email.trim().toLowerCase();
    const payload = { ...data, email: cleanEmail, ref: refCode || undefined };
    setFormData(payload);
    setEmailVerificationToken('');
    setOtpDigits(['', '', '', '', '', '']);
    setSendingOtp(true);

    try {
      const res = await authAPI.sendRegisterOtp({
        name: data.name.trim(),
        email: cleanEmail,
      });
      const cooldown = res.data?.data?.resendCooldownSeconds || 45;
      setResendCooldown(cooldown);
      setStep('otp');
      toast.success('6-digit OTP sent to your email.');
    } catch (err) {
      const retrySec = err.response?.data?.retryAfterSeconds;
      if (retrySec) {
        setResendCooldown(retrySec);
        setStep('otp');
      }
    } finally {
      setSendingOtp(false);
    }
  };

  const handleResendOtp = async () => {
    if (!formData?.email || resendCooldown > 0 || sendingOtp) return;
    setSendingOtp(true);
    try {
      const res = await authAPI.sendRegisterOtp({
        name: formData.name?.trim(),
        email: formData.email,
      });
      const cooldown = res.data?.data?.resendCooldownSeconds || 45;
      setResendCooldown(cooldown);
      setOtpDigits(['', '', '', '', '', '']);
      setEmailVerificationToken('');
      toast.success('New verification OTP sent.');
      setTimeout(() => otpRefs.current[0]?.focus(), 50);
    } catch (err) {
      const retrySec = err.response?.data?.retryAfterSeconds;
      if (retrySec) setResendCooldown(retrySec);
    } finally {
      setSendingOtp(false);
    }
  };

  const handleOtpChange = (index, value) => {
    const digitsOnly = value.replace(/\D/g, '');
    if (!digitsOnly) {
      setOtpDigits((prev) => {
        const next = [...prev];
        next[index] = '';
        return next;
      });
      return;
    }

    if (digitsOnly.length > 1) {
      const pasted = digitsOnly.slice(0, 6).split('');
      setOtpDigits((prev) => {
        const next = [...prev];
        for (let i = 0; i < 6; i++) {
          next[i] = pasted[i] || '';
        }
        return next;
      });
      const focusIdx = Math.min(pasted.length, 5);
      otpRefs.current[focusIdx]?.focus();
      return;
    }

    setOtpDigits((prev) => {
      const next = [...prev];
      next[index] = digitsOnly;
      return next;
    });
    if (index < 5) {
      otpRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (index, e) => {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
      otpRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      otpRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 5) {
      otpRefs.current[index + 1]?.focus();
    }
  };

  const handleVerifyOtpAndCreate = async (e) => {
    e.preventDefault();
    if (!formData) return;

    const otpCode = otpDigits.join('');
    if (!emailVerificationToken && otpCode.length !== 6) {
      toast.error('Please enter the 6-digit verification code.');
      return;
    }

    setVerifyingOtp(true);
    let verifiedToken = emailVerificationToken;

    try {
      if (!verifiedToken) {
        const verifyRes = await authAPI.verifyRegisterOtp({
          email: formData.email,
          otp: otpCode,
        });
        verifiedToken = verifyRes.data?.data?.emailVerificationToken;
        if (!verifiedToken) {
          toast.error('Verification failed. Please request a new OTP.');
          setVerifyingOtp(false);
          return;
        }
        setEmailVerificationToken(verifiedToken);
      }
    } catch {
      setVerifyingOtp(false);
      return;
    }

    setVerifyingOtp(false);
    const result = await registerUser({
      ...formData,
      emailVerificationToken: verifiedToken,
    });

    if (result.success) {
      toast.success('Email verified! Account created.');
      navigate('/app/dashboard');
    } else if (result.action) {
      setChallenge({ isOpen: true, type: result.action, data: { otpToken: result.otpToken } });
    } else {
      if (result.message?.toLowerCase().includes('verification required or expired')) {
        setEmailVerificationToken('');
      }
    }
  };

  const handleVerifyChallenge = async (verificationData) => {
    const result = await registerUser({
      ...formData,
      emailVerificationToken,
      ...verificationData,
      otpToken: challenge.data?.otpToken,
    });

    if (result.success) {
      setChallenge({ isOpen: false, type: null, data: null });
      toast.success('Security verified. Account created!');
      navigate('/app/dashboard');
    } else if (result.action) {
      setChallenge((prev) => ({ ...prev, data: { ...prev.data, otpToken: result.otpToken } }));
      toast.error(result.message);
    } else {
      setChallenge({ isOpen: false, type: null, data: null });
      toast.error(result.message || 'Verification failed');
    }
  };

  const isSubmittingOtp = verifyingOtp || isLoading;
  const otpComplete = otpDigits.every((d) => d.length === 1);

  return (
    <AuthShell
      title={step === 'otp' ? 'Verify Your Email' : 'Create Account'}
      subtitle={
        step === 'otp'
          ? 'Enter the 6-digit code we sent to confirm your email address.'
          : 'Go live in under 10 minutes — no credit card required.'
      }
    >
      {step === 'details' ? (
        <form onSubmit={handleSubmit(onSubmitDetails)} className="space-y-4">
          {/* SSO Button with real Graxion logo */}
          <button
            type="button"
            onClick={() =>
              (window.location.href = `https://accounts.graxion.in/register?redirect_to=${encodeURIComponent(
                `${window.location.origin}/sso-callback`,
              )}&product=flow`)
            }
            className="w-full bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/80 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-white font-bold text-sm py-3 rounded-xl transition-all flex items-center justify-center gap-2.5 shadow-xs"
          >
            <img src={logoUrl} alt="" aria-hidden="true" className="h-5 w-5 object-contain shrink-0" />
            Sign up with Graxion Account
          </button>

          <div className="relative flex items-center py-1.5">
            <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
            <span className="flex-shrink-0 mx-3 text-[11px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
              Or create with email
            </span>
            <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
          </div>

          {[
            { name: 'name', label: 'Full Name', type: 'text', placeholder: 'Priya Sharma' },
            { name: 'email', label: 'Email Address', type: 'email', placeholder: 'you@example.com' },
            {
              name: 'password',
              label: 'Password',
              type: showPass ? 'text' : 'password',
              placeholder: 'Minimum 8 characters',
              hasToggle: true,
            },
            {
              name: 'confirmPassword',
              label: 'Confirm Password',
              type: showPass ? 'text' : 'password',
              placeholder: 'Re-enter password',
            },
          ].map((field) => (
            <AuthInput key={field.name} label={field.label} error={errors[field.name]?.message}>
              <div className="relative">
                <input
                  {...register(field.name)}
                  type={field.type}
                  placeholder={field.placeholder}
                  className={`${inputClass} ${field.hasToggle ? 'pr-12' : ''}`}
                />
                {field.hasToggle && (
                  <button
                    type="button"
                    onClick={() => setShowPass(!showPass)}
                    aria-label={showPass ? 'Hide password' : 'Show password'}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors p-1"
                  >
                    {showPass ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                )}
              </div>
            </AuthInput>
          ))}

          <button
            type="submit"
            disabled={sendingOtp}
            className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-3.5 rounded-full shadow-lg shadow-blue-600/25 transition-all active:scale-[0.99] disabled:opacity-70 flex items-center justify-center gap-2 mt-2"
          >
            {sendingOtp ? (
              <>
                <Loader2 size={18} className="animate-spin" /> Sending OTP...
              </>
            ) : (
              <>
                Send Verification OTP <ArrowRight size={16} />
              </>
            )}
          </button>
        </form>
      ) : (
        <form onSubmit={handleVerifyOtpAndCreate} className="space-y-5">
          {/* Email summary card */}
          <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-blue-50/80 dark:bg-blue-500/10 border border-blue-200/80 dark:border-blue-500/25">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-blue-600/10 dark:bg-blue-500/20 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                <Mail className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wider text-blue-700 dark:text-blue-400">
                  Verification code sent to
                </p>
                <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                  {formData?.email}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setStep('details');
                setOtpDigits(['', '', '', '', '', '']);
                setEmailVerificationToken('');
              }}
              className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 shrink-0 px-2.5 py-1.5 rounded-lg hover:bg-blue-100/70 dark:hover:bg-blue-500/20 transition-colors"
            >
              Change
            </button>
          </div>

          {/* 6-digit OTP inputs */}
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 tracking-wide mb-2.5">
              Enter 6-Digit Email OTP
            </label>
            <div className="grid grid-cols-6 gap-2 sm:gap-3">
              {otpDigits.map((digit, idx) => (
                <input
                  key={idx}
                  ref={(el) => {
                    otpRefs.current[idx] = el;
                  }}
                  type="text"
                  inputMode="numeric"
                  autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                  maxLength={6}
                  value={digit}
                  onChange={(e) => handleOtpChange(idx, e.target.value)}
                  onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                  aria-label={`OTP digit ${idx + 1}`}
                  className="w-full h-12 sm:h-14 text-center text-lg sm:text-xl font-extrabold font-mono bg-slate-50/90 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-700/80 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 dark:focus:border-blue-400 transition-all"
                />
              ))}
            </div>
            <div className="mt-3 flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
              <span>Code expires in 10 minutes</span>
              <button
                type="button"
                onClick={handleResendOtp}
                disabled={resendCooldown > 0 || sendingOtp}
                className="inline-flex items-center gap-1.5 font-bold text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                <RotateCcw className={`w-3.5 h-3.5 ${sendingOtp ? 'animate-spin' : ''}`} />
                {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend OTP'}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmittingOtp || (!otpComplete && !emailVerificationToken)}
            className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-3.5 rounded-full shadow-lg shadow-blue-600/25 transition-all active:scale-[0.99] disabled:opacity-60 flex items-center justify-center gap-2"
          >
            {isSubmittingOtp ? (
              <>
                <Loader2 size={18} className="animate-spin" />
                {verifyingOtp ? 'Verifying OTP...' : 'Creating account...'}
              </>
            ) : (
              <>
                Verify &amp; Create Account <ArrowRight size={16} />
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setStep('details');
              setOtpDigits(['', '', '', '', '', '']);
              setEmailVerificationToken('');
            }}
            className="w-full inline-flex items-center justify-center gap-1.5 text-xs font-bold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 py-1.5 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to account details
          </button>
        </form>
      )}

      <p className="text-center text-sm text-slate-600 dark:text-slate-400 font-medium mt-6">
        Already have an account?{' '}
        <Link
          to="/login"
          className="text-blue-600 dark:text-blue-400 font-bold hover:text-blue-700 dark:hover:text-blue-300 transition-colors"
        >
          Sign in
        </Link>
      </p>

      <SecurityChallengeModal
        isOpen={challenge.isOpen}
        type={challenge.type}
        isLoading={isLoading}
        onVerify={handleVerifyChallenge}
        onCancel={() => setChallenge({ isOpen: false, type: null, data: null })}
      />
    </AuthShell>
  );
}
