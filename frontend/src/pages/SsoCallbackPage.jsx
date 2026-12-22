import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuthStore } from '../store';
import { Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';

export default function SsoCallbackPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { loginWithSsoToken } = useAuthStore();
  const [error, setError] = useState(null);

  useEffect(() => {
    const token = searchParams.get('token');
    
    if (!token) {
      setError('Invalid or missing SSO token.');
      return;
    }

    const authenticate = async () => {
      try {
        const result = await loginWithSsoToken(token);
        
        if (result.success) {
          toast.success('Successfully logged in via Graxion Accounts!');
          navigate('/app/dashboard');
        } else {
          setError(result.message || 'Failed to authenticate via SSO.');
          toast.error(result.message || 'SSO authentication failed.');
        }
      } catch (err) {
        setError('An unexpected error occurred during SSO login.');
        console.error('SSO error', err);
      }
    };

    authenticate();
  }, [searchParams, navigate, loginWithSsoToken]);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#060912] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-white/10 rounded-3xl shadow-xl dark:shadow-2xl p-8 text-center">
        {error ? (
          <div className="bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/20 text-red-700 dark:text-red-400 p-6 rounded-2xl">
            <h2 className="text-xl font-bold mb-2">Authentication Failed</h2>
            <p className="text-sm">{error}</p>
            <button
              onClick={() => navigate('/login')}
              className="mt-4 bg-slate-900 hover:bg-slate-800 dark:bg-white/10 dark:hover:bg-white/20 px-5 py-2.5 rounded-xl text-white text-sm font-semibold transition-colors"
            >
              Return to Login
            </button>
          </div>
        ) : (
          <div className="flex flex-col items-center">
            <div className="w-16 h-16 bg-[#FF6A00]/10 rounded-2xl flex items-center justify-center mb-5">
              <Loader2 size={32} className="animate-spin text-[#FF6A00]" />
            </div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-2">Authenticating...</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">Please wait while we log you in securely.</p>
          </div>
        )}
      </div>
    </div>
  );
}
