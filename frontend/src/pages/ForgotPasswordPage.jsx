import React, { useState } from "react";
import { Link } from "react-router-dom";
import { Loader2, ArrowRight, CheckCircle2 } from "lucide-react";
import { authAPI } from "../services/api";
import toast from "react-hot-toast";
import { AuthShell, AuthInput } from "./AuthPages";

const inputClass =
  "w-full px-4 py-3 bg-slate-50/90 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-700/80 rounded-xl text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-500 dark:focus:border-blue-400 transition-all";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  const onSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      await authAPI.forgotPassword(email);
      setSent(true);
      toast.success("Check your email for a reset link");
    } catch (err) {
      toast.error(
        err.response?.data?.message ||
          "Something went wrong. Please check if your email is correct.",
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      title="Reset Password"
      subtitle="Enter your email address and we'll send you a secure recovery link."
    >
      {sent ? (
        <div className="rounded-2xl bg-emerald-50/80 dark:bg-emerald-500/10 border border-emerald-200/80 dark:border-emerald-500/30 p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-emerald-100 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed font-medium">
            We sent a reset link to{" "}
            <strong className="text-slate-900 dark:text-white font-bold">{email}</strong>.
            Check your inbox to continue.
          </p>
          <Link
            to="/login"
            className="inline-flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm py-3 px-7 rounded-full shadow-lg shadow-blue-600/25 transition-all"
          >
            Back to Sign In <ArrowRight size={16} />
          </Link>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-5">
          <AuthInput label="Email Address">
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              placeholder="you@example.com"
              className={inputClass}
            />
          </AuthInput>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-3.5 rounded-full shadow-lg shadow-blue-600/25 transition-all active:scale-[0.99] disabled:opacity-70 flex items-center justify-center gap-2"
          >
            {loading ? (
              <>
                <Loader2 size={18} className="animate-spin" /> Sending...
              </>
            ) : (
              <>
                Send Reset Link <ArrowRight size={16} />
              </>
            )}
          </button>

          <p className="text-center text-sm text-slate-600 dark:text-slate-400 font-medium pt-2">
            Remembered your password?{" "}
            <Link
              to="/login"
              className="text-blue-600 dark:text-blue-400 font-bold hover:text-blue-700 dark:hover:text-blue-300 transition-colors"
            >
              Back to Sign In
            </Link>
          </p>
        </form>
      )}
    </AuthShell>
  );
}