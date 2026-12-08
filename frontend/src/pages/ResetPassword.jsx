import { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import apiClient from '../utils/apiClient';
import { Lock, AlertCircle, CheckCircle, Eye, EyeOff, ArrowLeft, ArrowRight } from 'lucide-react';
import logo from '../assets/logo.svg';

const styles = {
    wrapper: {
        minHeight: '100vh',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: '#030308',
        fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, sans-serif",
        position: 'relative', overflow: 'hidden',
    },
    backButton: {
        position: 'absolute',
        top: 'clamp(20px, 4vw, 32px)',
        left: 'clamp(20px, 4vw, 32px)',
        zIndex: 50,
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        color: 'rgba(203,213,225,0.8)',
        textDecoration: 'none',
        fontSize: '14px',
        fontWeight: 600,
        padding: '10px 16px',
        borderRadius: '12px',
        background: 'rgba(255,255,255,0.03)',
        border: '1px solid rgba(255,255,255,0.08)',
        backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)',
    },
    orb1: {
        position: 'fixed', top: '-15%', left: '-10%', width: 'min(62vw, 600px)', height: 'min(62vw, 600px)',
        background: 'radial-gradient(circle, rgba(168, 85, 247, 0.15) 0%, transparent 60%)',
        borderRadius: '50%', filter: 'blur(60px)',
        animation: 'float1 15s ease-in-out infinite',
        pointerEvents: 'none', zIndex: 0,
    },
    card: {
        width: '100%', maxWidth: '440px',
        background: 'rgba(20, 20, 28, 0.4)',
        border: '1px solid rgba(255,255,255,0.08)',
        borderRadius: '24px',
        padding: 'clamp(28px, 4vw, 44px) clamp(24px, 3.5vw, 40px)',
        backdropFilter: 'blur(32px)',
        WebkitBackdropFilter: 'blur(32px)',
        boxShadow: '0 24px 60px rgba(0,0,0,0.4), inset 0 1px 0 rgba(255,255,255,0.1)',
        position: 'relative', zIndex: 1,
    },
    logo: {
        display: 'flex', alignItems: 'center', gap: '14px',
        textDecoration: 'none', marginBottom: '32px',
        width: 'fit-content',
    },
    logoText: {
        fontSize: '24px', fontWeight: 800,
        background: 'linear-gradient(135deg, #e879f9, #c084fc, #818cf8)',
        WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent',
        letterSpacing: '-0.02em',
    },
    title: {
        fontSize: '28px', fontWeight: 800, color: '#f8fafc', marginBottom: '8px',
        letterSpacing: '-0.02em',
    },
    subtitle: {
        fontSize: '15px', color: 'rgba(148,163,184,0.8)', marginBottom: '32px', lineHeight: 1.6,
    },
    label: {
        fontSize: '13px', fontWeight: 600, color: 'rgba(203,213,225,0.8)',
        marginBottom: '10px', display: 'block', letterSpacing: '0.01em',
    },
    inputWrapper: { position: 'relative', marginBottom: '24px' },
    inputIcon: {
        position: 'absolute', left: '16px', top: '50%', transform: 'translateY(-50%)',
        color: 'rgba(148,163,184,0.5)', pointerEvents: 'none',
        transition: 'color 0.3s ease',
    },
    input: {
        width: '100%', padding: '14px 16px 14px 48px',
        background: 'rgba(0,0,0,0.2)', border: '1px solid rgba(255,255,255,0.1)',
        borderRadius: '14px', color: '#f8fafc', fontSize: '15px',
        fontFamily: 'inherit', outline: 'none', transition: 'all 0.3s cubic-bezier(0.16, 1, 0.3, 1)', boxSizing: 'border-box',
    },
    passwordToggle: {
        position: 'absolute', right: '16px', top: '50%', transform: 'translateY(-50%)',
        background: 'none', border: 'none', cursor: 'pointer',
        color: 'rgba(148,163,184,0.6)', padding: '4px', display: 'flex', alignItems: 'center',
        transition: 'color 0.2s',
    },
    submitBtn: {
        width: '100%', padding: '16px', borderRadius: '14px', border: 'none',
        background: 'linear-gradient(135deg, #a855f7 0%, #c026d3 50%, #db2777 100%)',
        color: 'white', fontSize: '16px', fontWeight: 700, cursor: 'pointer',
        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px',
        fontFamily: 'inherit', marginTop: '10px',
    },
    errorBox: {
        display: 'flex', alignItems: 'center', gap: '12px', padding: '14px 18px',
        background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.2)',
        borderRadius: '14px', color: '#fca5a5', fontSize: '14px', marginBottom: '24px',
        lineHeight: 1.5,
    },
    successBox: {
        display: 'flex', alignItems: 'flex-start', gap: '12px', padding: '16px 18px',
        background: 'rgba(34,197,94,0.08)', border: '1px solid rgba(34,197,94,0.2)',
        borderRadius: '14px', color: '#86efac', fontSize: '14px', marginBottom: '24px', lineHeight: 1.6,
    },
    loginLink: {
        display: 'flex', alignItems: 'center', gap: '8px',
        color: 'rgba(148,163,184,0.6)', fontSize: '14px', fontWeight: 600,
        textDecoration: 'none', marginTop: '28px', justifyContent: 'center',
        transition: 'color 0.2s',
    },
};

const keyframes = `
  @keyframes float1 {
    0%, 100% { transform: translate(0, 0) scale(1); }
    33% { transform: translate(50px, 30px) scale(1.05); }
    66% { transform: translate(-30px, 50px) scale(0.95); }
  }
  @keyframes fadeInUp {
    from { opacity: 0; transform: translateY(20px); filter: blur(4px); }
    to { opacity: 1; transform: translateY(0); filter: blur(0); }
  }
  
  .fade-in-up {
    animation: fadeInUp 0.8s cubic-bezier(0.16, 1, 0.3, 1) forwards;
    opacity: 0;
  }
  .delay-100 { animation-delay: 100ms; }
  
  .auth-back-btn:hover {
    background: rgba(255,255,255,0.08) !important;
    border-color: rgba(255,255,255,0.15) !important;
    color: #f8fafc !important;
    transform: translateX(-4px) !important;
  }
  
  .auth-input:focus {
    border-color: rgba(192, 132, 252, 0.5) !important;
    box-shadow: 0 0 0 4px rgba(192, 132, 252, 0.1) !important;
    background: rgba(255, 255, 255, 0.05) !important;
  }
  .auth-input-wrapper:focus-within .auth-input-icon {
    color: #c084fc !important;
  }
  
  .auth-submit-btn {
    transition: all 0.4s cubic-bezier(0.16, 1, 0.3, 1) !important;
    position: relative;
    overflow: hidden;
    z-index: 1;
  }
  .auth-submit-btn::before {
    content: '';
    position: absolute; top: 0; left: 0; right: 0; bottom: 0;
    background: linear-gradient(135deg, #c026d3 0%, #db2777 50%, #a855f7 100%);
    z-index: -1;
    opacity: 0;
    transition: opacity 0.4s ease;
  }
  .auth-submit-btn:hover:not(:disabled) {
    transform: translateY(-2px) !important;
    box-shadow: 0 12px 30px rgba(168, 85, 247, 0.35) !important;
  }
  .auth-submit-btn:hover:not(:disabled)::before {
    opacity: 1;
  }
  .auth-submit-btn:active:not(:disabled) {
    transform: translateY(1px) !important;
  }

  .auth-password-toggle:hover {
    color: #f8fafc !important;
  }

  .auth-link:hover {
    color: #f8fafc !important;
  }
`;

export default function ResetPassword() {
    const NEW_PASSWORD_LABEL = 'New Password';
    const CONFIRM_PASSWORD_LABEL = 'Confirm Password';
    const PASSWORD_RULES = [
        { id: 'length', label: 'At least 8 characters', test: (value) => value.length >= 8 },
        { id: 'uppercase', label: 'One uppercase letter', test: (value) => /[A-Z]/.test(value) },
        { id: 'lowercase', label: 'One lowercase letter', test: (value) => /[a-z]/.test(value) },
        { id: 'number', label: 'One number', test: (value) => /[0-9]/.test(value) },
        { id: 'special', label: 'One special character', test: (value) => /[^A-Za-z0-9]/.test(value) },
    ];
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [success, setSuccess] = useState(false);
    const [ready, setReady] = useState(false);
    const [resetAccessToken, setResetAccessToken] = useState('');
    const navigate = useNavigate();
    const redirectTimerRef = useRef(null);

    useEffect(() => {
        return () => clearTimeout(redirectTimerRef.current);
    }, []);

    useEffect(() => {
        const hash = window.location.hash || '';
        const search = window.location.search || '';
        const hashParams = new URLSearchParams(hash.replace(/^#/, ''));
        const searchParams = new URLSearchParams(search);

        const errorDesc = hashParams.get('error_description') || searchParams.get('error_description');
        if (errorDesc) {
            const decoded = decodeURIComponent(errorDesc.replace(/\+/g, ' '));
            if (/expired|invalid|not found/i.test(decoded)) {
                setError('This password reset link has expired or has already been used. Please request a new link.');
            } else {
                setError(decoded);
            }
        }

        const accessToken = hashParams.get('access_token');
        const refreshToken = hashParams.get('refresh_token');
        const code = searchParams.get('code');

        // Immediately scrub sensitive recovery tokens from URL address bar and history
        if (typeof window !== 'undefined' && (accessToken || refreshToken || code || hash || search)) {
            try {
                window.history.replaceState(null, '', window.location.pathname);
            } catch {
                // Ignore if history API unavailable
            }
        }

        if (accessToken) {
            setResetAccessToken(accessToken);
            setReady(true);
        }

        if (supabase) {
            const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
                if (event === 'PASSWORD_RECOVERY' || (event === 'SIGNED_IN' && session)) {
                    if (session?.access_token) setResetAccessToken(session.access_token);
                    setReady(true);
                }
            });

            if (accessToken) {
                supabase.auth.setSession({
                    access_token: accessToken,
                    refresh_token: refreshToken || '',
                }).then(({ data, error: sessionErr }) => {
                    if (!sessionErr && data?.session) {
                        setResetAccessToken(data.session.access_token);
                        setReady(true);
                    } else if (sessionErr) {
                        console.warn('Recovery session setup failed; using the recovery access token directly.', sessionErr);
                    }
                }).catch(() => {});
            } else if (code) {
                supabase.auth.exchangeCodeForSession(code).then(({ data, error: codeErr }) => {
                    if (!codeErr && data?.session) {
                        setResetAccessToken(data.session.access_token);
                        setReady(true);
                    } else if (codeErr) {
                        setError(codeErr.message);
                    }
                }).catch(() => {});
            } else {
                supabase.auth.getSession().then(({ data: { session } }) => {
                    if (session) {
                        setResetAccessToken(session.access_token);
                        setReady(true);
                    }
                });
            }

            return () => subscription?.unsubscribe?.();
        }
    }, []);

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');

        if (password !== confirmPassword) {
            setError('Passwords do not match');
            return;
        }
        const failedRule = PASSWORD_RULES.find((rule) => !rule.test(password));
        if (failedRule) {
            setError(`Password must include: ${failedRule.label.toLowerCase()}`);
            return;
        }
        if (!resetAccessToken) {
            setError('This reset link is invalid or expired. Please request a new one.');
            return;
        }

        setLoading(true);
        try {
            await apiClient.post(
                '/api/auth/reset-password',
                {
                    accessToken: resetAccessToken,
                    newPassword: password,
                },
                { skipAuthRefresh: true, skipRetry: true }
            );
            setSuccess(true);
            clearTimeout(redirectTimerRef.current);
            redirectTimerRef.current = setTimeout(() => navigate('/login'), 3000);
        } catch (err) {
            if (!err?.response) {
                setError('Unable to reach the server. Please check your connection and try again.');
            } else {
                setError(err.response?.data?.error || 'Failed to reset password. Please try again.');
            }
        } finally {
            setLoading(false);
        }
    };

    return (
        <>
        <style>{keyframes}</style>
        <div style={styles.wrapper}>
            <Link to="/" style={styles.backButton} className="auth-back-btn fade-in-up">
                <ArrowLeft size={16} /> Back to Home
            </Link>
            <div style={styles.orb1} />
            <div style={styles.card} className="fade-in-up delay-100">
                <Link to="/" style={styles.logo}>
                    <img src={logo} alt="PrepLoop" style={{ width: 36, height: 36, objectFit: 'contain' }} />
                    <span style={styles.logoText}>PrepLoop</span>
                </Link>

                <h1 style={styles.title}>Set new password</h1>
                <p style={styles.subtitle}>Choose a strong password for your account.</p>

                {error && (
                    <div id="reset-error" role="alert" aria-live="polite" style={styles.errorBox} className="fade-in-up">
                        <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', width: '100%' }}>
                            <span>{error}</span>
                            {/expired|invalid|request a new/i.test(error) && (
                                <Link to="/forgot-password" style={{ color: '#c084fc', textDecoration: 'underline', fontWeight: 600, fontSize: '13px' }}>
                                    Request a new password reset link →
                                </Link>
                            )}
                        </div>
                    </div>
                )}

                {!ready && !success && (
                    <div className="fade-in-up" style={{ ...styles.errorBox, background: 'rgba(234,179,8,0.08)', border: '1px solid rgba(234,179,8,0.2)', color: '#fef08a' }}>
                        <AlertCircle size={18} style={{ flexShrink: 0 }} />
                        Waiting for recovery session... If you arrived here without clicking a reset link, please request a new one from the login page.
                    </div>
                )}

                {success ? (
                    <div className="fade-in-up">
                        <div style={styles.successBox}>
                            <CheckCircle size={20} style={{ flexShrink: 0, marginTop: 2 }} />
                            <div>
                                <strong style={{ color: '#bbf7d0', fontSize: '15px' }}>Password reset successful!</strong><br />
                                <div style={{ marginTop: '6px' }}>
                                    Redirecting you to the login page...
                                </div>
                            </div>
                        </div>
                        <Link to="/login" style={styles.loginLink} className="auth-link">
                            Go to Sign In <ArrowRight size={16} />
                        </Link>
                    </div>
                ) : (
                    <form onSubmit={handleSubmit}>
                        <div style={styles.inputWrapper} className="auth-input-wrapper">
                            <label htmlFor="reset-password" style={styles.label}>{NEW_PASSWORD_LABEL}</label>
                            <div style={{ position: 'relative' }}>
                                <Lock size={18} style={styles.inputIcon} className="auth-input-icon" />
                                <input
                                    id="reset-password"
                                    name="newPassword"
                                    type={showPassword ? 'text' : 'password'}
                                    autoComplete="new-password"
                                    value={password} onChange={e => setPassword(e.target.value)}
                                    placeholder="••••••••" required minLength={8}
                                    aria-invalid={Boolean(error)}
                                    aria-describedby={error ? 'reset-error' : undefined}
                                    style={styles.input}
                                    className="auth-input"
                                />
                                <button type="button" onClick={() => setShowPassword(!showPassword)} style={styles.passwordToggle} className="auth-password-toggle">
                                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                                </button>
                            </div>
                            <ul style={{ listStyle: 'none', margin: '10px 0 0', padding: 0, display: 'grid', gap: '5px' }}>
                                {PASSWORD_RULES.map((rule) => {
                                    const met = rule.test(password);
                                    return (
                                        <li key={rule.id} style={{
                                            display: 'flex', alignItems: 'center', gap: '8px',
                                            fontSize: '12px',
                                            color: met ? '#86efac' : 'rgba(148,163,184,0.65)',
                                            transition: 'color 0.2s ease',
                                        }}>
                                            {met
                                                ? <CheckCircle size={13} style={{ flexShrink: 0 }} />
                                                : <span aria-hidden="true" style={{ width: 13, height: 13, borderRadius: '50%', border: '1px solid rgba(148,163,184,0.35)', flexShrink: 0 }} />}
                                            {rule.label}
                                        </li>
                                    );
                                })}
                            </ul>
                        </div>

                        <div style={styles.inputWrapper} className="auth-input-wrapper">
                            <label htmlFor="reset-confirm-password" style={styles.label}>{CONFIRM_PASSWORD_LABEL}</label>
                            <div style={{ position: 'relative' }}>
                                <Lock size={18} style={styles.inputIcon} className="auth-input-icon" />
                                <input
                                    id="reset-confirm-password"
                                    name="confirmPassword"
                                    type={showPassword ? 'text' : 'password'}
                                    autoComplete="new-password"
                                    value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)}
                                    placeholder="••••••••" required minLength={8}
                                    aria-invalid={Boolean(error)}
                                    aria-describedby={error ? 'reset-error' : undefined}
                                    style={styles.input}
                                    className="auth-input"
                                />
                            </div>
                            {confirmPassword.length > 0 && (
                                <p style={{
                                    fontSize: '12px', marginTop: '6px', fontWeight: 600,
                                    color: password === confirmPassword ? '#34d399' : '#f87171',
                                }}>
                                    {password === confirmPassword ? 'Passwords match' : 'Passwords do not match'}
                                </p>
                            )}
                        </div>

                        <button type="submit" disabled={loading || !ready} style={{
                            ...styles.submitBtn,
                            ...((loading || !ready) ? { opacity: 0.7, cursor: 'not-allowed' } : {}),
                        }} className="auth-submit-btn">
                            {loading ? 'Resetting...' : 'Reset Password'}
                            {!loading && <ArrowRight size={18} />}
                        </button>

                        <Link to="/login" style={styles.loginLink} className="auth-link">
                            <ArrowLeft size={16} /> Back to Sign In
                        </Link>
                    </form>
                )}
            </div>
        </div>
        </>
    );
}
