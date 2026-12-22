import React, { useEffect, useState } from 'react';
import { useSearchParams, useNavigate, Link } from 'react-router-dom';
import { CheckCircle2, XCircle, Loader2, MessageSquare } from 'lucide-react';
import { authAPI } from '../services/api';
import { BackgroundElements } from './AuthPages';
import toast from 'react-hot-toast';

const VerifyEmailPage = () => {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');
  const navigate = useNavigate();
  const [status, setStatus] = useState('loading'); // loading, success, error
  const [message, setMessage] = useState('');

  useEffect(() => {
    const verifyToken = async () => {
      if (!token) {
        setStatus('error');
        setMessage('Invalid or missing verification token.');
        return;
      }

      try {
        const response = await authAPI.verifyEmail(token);
        setStatus('success');
        setMessage(response.data.message || 'Email verified successfully!');
        toast.success('Email verified! You can now log in.');
        
        // Optional: Redirect to login after 3 seconds
        setTimeout(() => {
          navigate('/login');
        }, 5000);
      } catch (error) {
        setStatus('error');
        setMessage(error.response?.data?.message || 'Verification failed. The link may be expired.');
      }
    };

    verifyToken();
  }, [token, navigate]);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#060a0f] flex items-center justify-center p-4 relative overflow-hidden font-sans">
      <BackgroundElements />

      <div className="w-full max-w-md relative z-10 animate-slide-up">
        <div className="bg-white/95 dark:bg-[rgba(255,255,255,0.04)] backdrop-blur-xl border border-slate-200 dark:border-[rgba(37,211,102,0.18)] rounded-3xl p-10 shadow-xl dark:shadow-[0_8px_32px_rgba(0,0,0,0.5)] text-center">
          <div className="mb-8">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl mb-4 bg-gradient-to-br from-[#25D366] to-[#1aab52] shadow-[0_0_20px_rgba(37,211,102,0.3)] dark:shadow-[0_0_20px_rgba(37,211,102,0.4)]">
              <MessageSquare size={30} className="text-white dark:text-[#060a0f]" />
            </div>
            <h1 className="text-3xl font-[800] text-slate-900 dark:text-[#e8f5ee] tracking-tight">
              Zapi<span className="text-emerald-600 dark:text-[#25D366]">AI</span>
            </h1>
          </div>

          {status === 'loading' && (
            <div className="space-y-4">
              <div className="flex justify-center">
                <Loader2 size={48} className="text-emerald-600 dark:text-[#25D366] animate-spin" />
              </div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-[#e8f5ee]">Verifying your email...</h2>
              <p className="text-sm text-slate-600 dark:text-[#7a9b8a]">Please wait while we confirm your account.</p>
            </div>
          )}

          {status === 'success' && (
            <div className="space-y-4">
              <div className="flex justify-center">
                <CheckCircle2 size={64} className="text-emerald-600 dark:text-[#25D366] animate-bounce-slow" />
              </div>
              <h2 className="text-2xl font-bold text-slate-900 dark:text-[#e8f5ee]">Email Verified!</h2>
              <p className="text-sm text-slate-600 dark:text-[#7a9b8a]">{message}</p>
              <div className="pt-4">
                <Link
                  to="/login"
                  className="inline-block w-full bg-gradient-to-r from-[#25D366] to-[#1aab52] text-white dark:text-[#060a0f] font-bold py-3 rounded-xl shadow-lg shadow-emerald-500/20 dark:shadow-[0_0_20px_rgba(37,211,102,0.3)] hover:shadow-emerald-500/35 dark:hover:shadow-[0_0_35px_rgba(37,211,102,0.6)] transition-all"
                >
                  Proceed to Login
                </Link>
              </div>
              <p className="text-xs text-slate-500 dark:text-[#7a9b8a] pt-4">Redirecting you to login in 5 seconds...</p>
            </div>
          )}

          {status === 'error' && (
            <div className="space-y-4">
              <div className="flex justify-center">
                <XCircle size={64} className="text-red-500" />
              </div>
              <h2 className="text-2xl font-bold text-slate-900 dark:text-[#e8f5ee]">Verification Failed</h2>
              <p className="text-sm text-slate-600 dark:text-[#7a9b8a]">{message}</p>
              <div className="pt-4 flex flex-col gap-3">
                <Link
                  to="/register"
                  className="w-full bg-emerald-50 dark:bg-[#25D366]/10 border border-emerald-200 dark:border-[#25D366]/20 text-emerald-700 dark:text-[#25D366] font-bold py-3 rounded-xl hover:bg-emerald-100 dark:hover:bg-[#25D366]/20 transition-all"
                >
                  Back to Signup
                </Link>
                <Link
                  to="/contact"
                  className="text-sm text-slate-600 dark:text-[#7a9b8a] hover:text-emerald-600 dark:hover:text-[#25D366] transition-colors"
                >
                  Need help? Contact support
                </Link>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default VerifyEmailPage;
