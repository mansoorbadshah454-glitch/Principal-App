import React, { useState, useEffect } from 'react';
import { auth, db } from '../firebase';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { doc, getDoc, setDoc, collection, query, where, getDocs } from 'firebase/firestore';
import { Mail, Lock, ArrowRight, ArrowLeft, Globe, Loader2, Layout, UserCheck, Users, Zap, Award, Building, Eye, EyeOff } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { functions } from '../firebase';

const InfoCard = ({ icon: Icon, title, description, color }) => (
    <div style={{
        background: 'rgba(255, 255, 255, 0.03)',
        backdropFilter: 'blur(10px)',
        border: '1px solid rgba(255, 255, 255, 0.05)',
        borderRadius: '20px',
        padding: '1.5rem',
        display: 'flex',
        flexDirection: 'column',
        gap: '0.75rem',
        transition: 'all 0.3s ease',
        cursor: 'default'
    }} className="hover-lift">
        <div style={{
            width: '42px',
            height: '42px',
            borderRadius: '12px',
            background: color,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'white',
            boxShadow: `0 8px 16px -4px ${color}66`
        }}>
            <Icon size={22} />
        </div>
        <div>
            <h3 style={{ fontSize: '1.1rem', fontWeight: '700', color: 'white', marginBottom: '0.25rem' }}>{title}</h3>
            <p style={{ fontSize: '0.85rem', color: '#94a3b8', lineHeight: '1.5' }}>{description}</p>
        </div>
    </div>
);

const Login = () => {
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [schoolIdInput, setSchoolIdInput] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [securityNotice, setSecurityNotice] = useState('');
    const navigate = useNavigate();

    useEffect(() => {
        localStorage.removeItem('manual_session');

        // Check if user was redirected here due to a multi-device security logout
        try {
            const params = new URLSearchParams(window.location.search);
            const sessionReason = sessionStorage.getItem('logout_reason');
            if (params.get('reason') === 'password_changed' || sessionReason === 'password_changed') {
                setSecurityNotice('Security Alert: Your password was recently updated on another device. For your account security, all other active sessions have been terminated. Please enter your new password to continue.');
                sessionStorage.removeItem('logout_reason');
            }
        } catch (_) {}

        const savedCredentials = localStorage.getItem('principal_saved_credentials');
        if (savedCredentials) {
            try {
                const parsed = JSON.parse(savedCredentials);
                if (parsed.email) setEmail(parsed.email);
                if (parsed.schoolIdInput) setSchoolIdInput(parsed.schoolIdInput);
                // Security safeguard: NEVER populate password from storage. Clean up legacy saved password.
                if (parsed.password) {
                    delete parsed.password;
                    localStorage.setItem('principal_saved_credentials', JSON.stringify(parsed));
                }
            } catch (e) {
                console.error("Could not parse saved credentials", e);
            }
        }
    }, []);

    const matchSchoolId = (id1, id2) => {
        if (!id1 || !id2) return false;
        const s1 = String(id1).trim().toUpperCase();
        const s2 = String(id2).trim().toUpperCase();
        if (s1 === s2) return true;
        const clean1 = s1.replace(/^SCHOOL_/i, '').trim();
        const clean2 = s2.replace(/^SCHOOL_/i, '').trim();
        return clean1 === clean2;
    };

    const handleLogin = async (e) => {
        e.preventDefault();
        setLoading(true);
        setError('');

        const normalizedEmail = email.toLowerCase().trim();
        const rawSchoolInput = schoolIdInput.trim();
        let normalizedSchoolId = rawSchoolInput;

        // Auto-format School ID: 
        // If they typed just numeric digits (e.g., "6257" or "2255"), automatically add the "SCHOOL_" prefix.
        if (/^\d+$/.test(normalizedSchoolId)) {
            normalizedSchoolId = `SCHOOL_${normalizedSchoolId}`;
        } else {
            // Ensure text-based inputs are fully uppercase (e.g., "school_6257" -> "SCHOOL_6257")
            normalizedSchoolId = normalizedSchoolId.toUpperCase();
        }

        if (!rawSchoolInput) {
            setError('Please enter your School ID.');
            setLoading(false);
            return;
        }

        try {
            // Step 1: Attempt standard Firebase Auth
            const userCredential = await signInWithEmailAndPassword(auth, normalizedEmail, password);
            const user = userCredential.user;

            // Secure Claim Check with Force Refresh
            let tokenResult = await user.getIdTokenResult(true);
            let claims = tokenResult.claims;
            let role = claims?.role;
            let schoolId = claims?.schoolId;

            // Document Fallback: If custom claims are still propagating, check global_users directly
            if (!schoolId || !role) {
                try {
                    const userDocRef = doc(db, 'global_users', user.uid);
                    const userDocSnap = await getDoc(userDocRef);
                    if (userDocSnap.exists()) {
                        const uData = userDocSnap.data();
                        if (uData.schoolId) schoolId = uData.schoolId;
                        if (uData.role) role = uData.role;
                    } else {
                        const gq = query(collection(db, 'global_users'), where('email', '==', normalizedEmail));
                        const gSnap = await getDocs(gq);
                        if (!gSnap.empty) {
                            const uData = gSnap.docs[0].data();
                            if (uData.schoolId) schoolId = uData.schoolId;
                            if (uData.role) role = uData.role;
                        }
                    }
                } catch (docErr) {
                    console.warn("Could not fetch global_users doc for fallback claims", docErr);
                }
            }

            // Fallback: Check school user doc for role if schoolId is known
            const effectiveSchoolId = schoolId || normalizedSchoolId;
            if (!role && effectiveSchoolId) {
                try {
                    const schoolUserRef = doc(db, `schools/${effectiveSchoolId}/users`, user.uid);
                    const schoolUserSnap = await getDoc(schoolUserRef);
                    if (schoolUserSnap.exists()) {
                        role = schoolUserSnap.data().role;
                    }
                } catch (e) {
                    console.warn("Could not check school user doc for role", e);
                }
            }

            const cleanRole = (role || 'principal').toLowerCase().trim();
            const isAllowedRole = ['principal', 'super_admin', 'school admin', 'school_admin', 'admin'].includes(cleanRole);

            if (isAllowedRole) {
                // If account has an explicit schoolId, verify it matches the user's input (tolerant of SCHOOL_ prefix)
                if (schoolId && !matchSchoolId(schoolId, rawSchoolInput) && cleanRole !== 'super_admin') {
                    await auth.signOut();
                    setError('Security Error: The provided School ID does not match your account.');
                    return;
                }

                const finalSchoolId = schoolId || normalizedSchoolId;

                // Sync latest sessionVersion so this newly authenticated login is recognized as valid
                let currentSessionVersion = Date.now().toString();
                try {
                    const gRef = doc(db, 'global_users', user.uid);
                    const gSnap = await getDoc(gRef);
                    if (gSnap.exists() && gSnap.data().sessionVersion) {
                        currentSessionVersion = String(gSnap.data().sessionVersion);
                    } else {
                        const uRef = doc(db, `schools/${finalSchoolId}/users`, user.uid);
                        const uSnap = await getDoc(uRef);
                        if (uSnap.exists() && uSnap.data().sessionVersion) {
                            currentSessionVersion = String(uSnap.data().sessionVersion);
                        } else {
                            await setDoc(gRef, { sessionVersion: currentSessionVersion }, { merge: true });
                            await setDoc(uRef, { sessionVersion: currentSessionVersion }, { merge: true });
                        }
                    }
                } catch (e) {
                    console.warn("Session version sync notice:", e);
                }
                localStorage.setItem('session_password_version', currentSessionVersion);

                localStorage.setItem('manual_session', JSON.stringify({
                    uid: user.uid,
                    schoolId: finalSchoolId,
                    role: role || 'principal',
                    email: user.email,
                    isManual: false
                }));

                localStorage.setItem('principal_saved_credentials', JSON.stringify({
                    email: email,
                    schoolIdInput: schoolIdInput
                }));

                window.location.href = '/';
                return;
            } else {
                await auth.signOut();
                setError('Access Denied: Not a Principal account.');
                return;
            }
        } catch (authErr) {
            console.log("Auth failed, checking for manual bypass...", authErr);

            try {
                const q = query(collection(db, "global_users"), where("email", "==", normalizedEmail));
                let querySnapshot = await getDocs(q);
                if (querySnapshot.empty && email.trim() !== normalizedEmail) {
                    const q2 = query(collection(db, "global_users"), where("email", "==", email.trim()));
                    querySnapshot = await getDocs(q2);
                }

                if (!querySnapshot.empty) {
                    let userData = null;
                    for (const docSnap of querySnapshot.docs) {
                        const d = docSnap.data();
                        if (matchSchoolId(d.schoolId, rawSchoolInput)) {
                            userData = d;
                            break;
                        }
                    }

                    if (userData) {
                        const schoolId = userData.schoolId;
                        const uid = userData.uid || userData.id;

                        const schoolUserRef = doc(db, `schools/${schoolId}/users`, uid);
                        const schoolUserDoc = await getDoc(schoolUserRef);

                        if (schoolUserDoc.exists()) {
                            const storedManualPassword = schoolUserDoc.data().manualPassword;
                            const userRole = schoolUserDoc.data().role || 'principal';

                            if (storedManualPassword && (storedManualPassword === password || storedManualPassword.trim() === password.trim())) {
                                let displayNameFinal = normalizedEmail.split('@')[0];

                                if ((userRole || '').toLowerCase().includes('admin')) {
                                    // Fetch custom display name from admin_users
                                    const adminDocRef = doc(db, `schools/${schoolId}/admin_users`, schoolUserDoc.id);
                                    const adminDocSnap = await getDoc(adminDocRef);
                                    if (adminDocSnap.exists()) {
                                        displayNameFinal = adminDocSnap.data().displayName || adminDocSnap.data().name || displayNameFinal;
                                    }
                                } else {
                                    displayNameFinal = schoolUserDoc.data().displayName || schoolUserDoc.data().name || displayNameFinal;
                                }

                                let currentSessionVersion = Date.now().toString();
                                try {
                                    const gRef = doc(db, 'global_users', uid);
                                    const gSnap = await getDoc(gRef);
                                    if (gSnap.exists() && gSnap.data().sessionVersion) {
                                        currentSessionVersion = String(gSnap.data().sessionVersion);
                                    } else {
                                        const uRef = doc(db, `schools/${schoolId}/users`, uid);
                                        const uSnap = await getDoc(uRef);
                                        if (uSnap.exists() && uSnap.data().sessionVersion) {
                                            currentSessionVersion = String(uSnap.data().sessionVersion);
                                        } else {
                                            await setDoc(gRef, { sessionVersion: currentSessionVersion }, { merge: true });
                                            await setDoc(uRef, { sessionVersion: currentSessionVersion }, { merge: true });
                                        }
                                    }
                                } catch (e) {
                                    console.warn("Manual session version sync notice:", e);
                                }
                                localStorage.setItem('session_password_version', currentSessionVersion);

                                localStorage.setItem('manual_session', JSON.stringify({
                                    uid: uid,
                                    schoolId: schoolId,
                                    role: userRole,
                                    email: normalizedEmail,
                                    displayName: displayNameFinal,
                                    isManual: true
                                }));

                                localStorage.setItem('principal_saved_credentials', JSON.stringify({
                                    email: email,
                                    schoolIdInput: schoolIdInput
                                }));

                                window.location.href = '/';
                                return;
                            }
                        }
                    }
                }
            } catch (fallbackErr) {
                console.error("Fallback check failed:", fallbackErr);
            }

            let errMsg = "Invalid credentials. Please verify your email and password.";
            if (authErr?.code === 'auth/user-not-found') {
                errMsg = "No account found with this email.";
            } else if (authErr?.code === 'auth/wrong-password') {
                errMsg = "Incorrect password. Please try again.";
            } else if (authErr?.code === 'auth/invalid-credential') {
                errMsg = "Invalid email or password. Please verify your credentials.";
            } else if (authErr?.code === 'auth/too-many-requests') {
                errMsg = "Too many failed login attempts. Please try again later or reset password.";
            }

            setError(errMsg);
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="login-page" style={{
            minHeight: '100vh',
            width: '100vw',
            background: '#020617',
            fontFamily: "'Outfit', sans-serif",
            display: 'flex',
            color: 'white',
            overflowX: 'hidden'
        }}>
            {/* Background Decorations */}
            <div style={{ position: 'fixed', top: '-10%', left: '-5%', width: '50%', height: '50%', background: 'radial-gradient(circle, rgba(79, 70, 229, 0.1) 0%, transparent 70%)', zIndex: 1 }} />
            <div style={{ position: 'fixed', bottom: '-10%', right: '-5%', width: '50%', height: '50%', background: 'radial-gradient(circle, rgba(6, 182, 212, 0.1) 0%, transparent 70%)', zIndex: 1 }} />

            {/* Top-Left Back to Main Website Button */}
            <a
                href="https://maischools.com"
                style={{
                    position: 'fixed',
                    top: '1.5rem',
                    left: '1.5rem',
                    zIndex: 50,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    padding: '0.6rem 1.1rem',
                    borderRadius: '999px',
                    background: 'rgba(15, 23, 42, 0.75)',
                    backdropFilter: 'blur(12px)',
                    border: '1px solid rgba(255, 255, 255, 0.14)',
                    color: '#e2e8f0',
                    textDecoration: 'none',
                    fontSize: '0.85rem',
                    fontWeight: '600',
                    boxShadow: '0 8px 20px rgba(0, 0, 0, 0.3)',
                    transition: 'all 0.2s ease'
                }}
            >
                <ArrowLeft size={16} color="#38bdf8" />
                <span>Back to Mai SMS Website</span>
            </a>

            {/* Left Content: Info Section (Desktop) */}
            <div style={{
                flex: 1.2,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                padding: '4rem 6rem',
                zIndex: 10,
                background: 'rgba(2, 6, 23, 0.5)',
                borderRight: '1px solid rgba(255, 255, 255, 0.05)',
                position: 'relative'
            }} className="desktop-info-section">
                <div style={{ maxWidth: '640px' }}>
                    <div style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.75rem',
                        padding: '0.5rem 1.25rem',
                        background: 'rgba(79, 70, 229, 0.1)',
                        border: '1px solid rgba(79, 70, 229, 0.2)',
                        borderRadius: '100px',
                        marginBottom: '2rem',
                        color: '#818cf8',
                        fontSize: '0.85rem',
                        fontWeight: '600'
                    }}>
                        <Zap size={16} fill="currentColor" />
                        Next-Gen School Management Ecosystem
                    </div>

                    <h1 style={{ fontSize: '3.5rem', fontWeight: '800', lineHeight: '1.2', marginBottom: '1.5rem', background: 'linear-gradient(to right, #fff, #94a3b8)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
                        Empowering Digital <br /> Educational <span style={{ background: 'linear-gradient(to right, #6366f1, #06b6d4)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>Excellence</span>
                    </h1>

                    <p style={{ fontSize: '1.1rem', color: '#94a3b8', marginBottom: '3.5rem', lineHeight: '1.7' }}>
                        A comprehensive PRIME professional suite bridging Principals, Teachers, and Parents for a seamless academic experience.
                    </p>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.5rem' }}>
                        <InfoCard
                            icon={Layout}
                            title="Principal Portal"
                            description="Deep analytical insights, automated finance tracking, and strategic academic oversight."
                            color="#4f46e5"
                        />
                        <InfoCard
                            icon={UserCheck}
                            title="Teacher App"
                            description="Digital attendance reports, instant exam processing, and daily teaching feeds."
                            color="#8b5cf6"
                        />
                        <InfoCard
                            icon={Users}
                            title="Parents App"
                            description="Real-time performance tracking, history fees ledger, and direct branding."
                            color="#06b6d4"
                        />
                        <InfoCard
                            icon={Award}
                            title="Premium Branding"
                            description="Professional ecosystem customized for your school's unique identity."
                            color="#ec4899"
                        />
                    </div>
                </div>
            </div>

            {/* Right Content: Login Section */}
            <div style={{
                flex: 0.8,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                alignItems: 'center',
                padding: '2rem',
                zIndex: 10,
                background: '#020617'
            }} className="login-form-section">
                <div style={{ width: '100%', maxWidth: '400px' }}>
                    <div style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: '2.5rem',
                        marginBottom: '6rem'
                    }}>
                        <svg
                            width="380"
                            height="200"
                            viewBox="0 0 320 160"
                            fill="none"
                            xmlns="http://www.w3.org/2000/svg"
                        >
                            <defs>
                                <linearGradient id="nexusGradient" x1="160" y1="5" x2="160" y2="85" gradientUnits="userSpaceOnUse">
                                    <stop stopColor="#818cf8" />
                                    <stop offset="1" stopColor="#4f46e5" />
                                </linearGradient>
                                <filter id="primeGlow" x="-20%" y="-20%" width="140%" height="140%">
                                    <feGaussianBlur stdDeviation="3" result="blur" />
                                    <feComposite in="SourceGraphic" in2="blur" operator="over" />
                                </filter>
                            </defs>

                            {/* Scholastic Nexus Icon (Study + Tech) */}
                            {/* Graduation Cap Top (Mortarboard) */}
                            <path
                                d="M160 5L215 28L160 51L105 28L160 5Z"
                                fill="url(#nexusGradient)"
                                fillOpacity="0.8"
                                stroke="white"
                                strokeWidth="2.5"
                                strokeOpacity="0.5"
                            />

                            {/* Tech Tassel with Digital Node */}
                            <path d="M215 28V55L225 65" stroke="#818cf8" strokeWidth="2.5" strokeLinecap="round" />
                            <circle cx="225" cy="65" r="5" fill="white" filter="url(#primeGlow)" />

                            {/* Cap Base / Technology Matrix */}
                            <path
                                d="M125 40V65C125 65 145 78 160 78C175 78 195 65 195 65V40"
                                stroke="white"
                                strokeWidth="3"
                                strokeLinecap="round"
                                strokeOpacity="0.8"
                            />

                            {/* Internal Tech Facets */}
                            <path d="M160 5V51" stroke="white" strokeWidth="1" strokeOpacity="0.2" />
                            <path d="M105 28H215" stroke="white" strokeWidth="1" strokeOpacity="0.2" />

                            {/* Central Nexus Core */}
                            <circle cx="160" cy="40" r="12" fill="white" fillOpacity="0.05" stroke="white" strokeWidth="1" strokeDasharray="3 3" />
                            <circle cx="160" cy="40" r="6" fill="white" filter="url(#primeGlow)" />

                            {/* Typography: MAI SMS */}
                            <text
                                x="160"
                                y="132"
                                fill="white"
                                style={{
                                    fontFamily: "'Outfit', sans-serif",
                                    fontWeight: '900',
                                    fontSize: '46px',
                                    letterSpacing: '0.12em'
                                }}
                                textAnchor="middle"
                            >
                                MAI SMS
                            </text>

                            {/* Typography: Subtitle */}
                            <text
                                x="160"
                                y="158"
                                fill="#94a3b8"
                                style={{
                                    fontFamily: "'Outfit', sans-serif",
                                    fontWeight: '600',
                                    fontSize: '11px',
                                    letterSpacing: '0.5em',
                                    textTransform: 'uppercase'
                                }}
                                textAnchor="middle"
                            >
                                School Management System
                            </text>
                        </svg>

                        <div style={{ textAlign: 'center' }}>
                            <h2 style={{ fontSize: '2.25rem', fontWeight: '800', color: 'white', marginBottom: '0.25rem' }}>Principal Access</h2>
                            <p style={{ color: '#64748b', fontSize: '1rem' }}>Securely login to your management portal</p>
                        </div>
                    </div>

                    {securityNotice && (
                        <div style={{
                            background: 'rgba(239, 68, 68, 0.12)',
                            border: '1px solid rgba(239, 68, 68, 0.35)',
                            color: '#fca5a5',
                            padding: '1rem 1.25rem',
                            borderRadius: '16px',
                            marginBottom: '1.5rem',
                            fontSize: '0.88rem',
                            lineHeight: '1.5',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.75rem'
                        }}>
                            <div style={{ fontWeight: '800', background: 'rgba(239, 68, 68, 0.25)', borderRadius: '50%', width: '24px', height: '24px', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, color: '#f87171' }}>!</div>
                            <div>{securityNotice}</div>
                        </div>
                    )}

                    {error && (
                        <div style={{
                            background: 'rgba(239, 68, 68, 0.08)',
                            border: '1px solid rgba(239, 68, 68, 0.2)',
                            color: '#f87171',
                            padding: '1rem',
                            borderRadius: '16px',
                            marginBottom: '2rem',
                            fontSize: '0.9rem',
                            display: 'flex',
                            gap: '0.75rem'
                        }}>
                            <div style={{ fontWeight: '700' }}>!</div>
                            {error}
                        </div>
                    )}

                    <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                        <div style={{ position: 'relative' }}>
                            <Building style={{ position: 'absolute', left: '1.25rem', top: '50%', transform: 'translateY(-50%)', color: '#475569' }} size={20} />
                            <input
                                type="text"
                                style={{
                                    width: '100%',
                                    background: 'rgba(255, 255, 255, 0.02)',
                                    border: '1px solid rgba(255, 255, 255, 0.1)',
                                    borderRadius: '16px',
                                    padding: '1.1rem 1.1rem 1.1rem 3.5rem',
                                    color: 'white',
                                    fontSize: '1rem',
                                    outline: 'none',
                                    transition: 'all 0.3s ease'
                                }}
                                className="login-input"
                                placeholder="School ID"
                                value={schoolIdInput}
                                onChange={(e) => setSchoolIdInput(e.target.value)}
                                required
                            />
                        </div>

                        <div style={{ position: 'relative' }}>
                            <Mail style={{ position: 'absolute', left: '1.25rem', top: '50%', transform: 'translateY(-50%)', color: '#475569' }} size={20} />
                            <input
                                type="email"
                                style={{
                                    width: '100%',
                                    background: 'rgba(255, 255, 255, 0.02)',
                                    border: '1px solid rgba(255, 255, 255, 0.1)',
                                    borderRadius: '16px',
                                    padding: '1.1rem 1.1rem 1.1rem 3.5rem',
                                    color: 'white',
                                    fontSize: '1rem',
                                    outline: 'none',
                                    transition: 'all 0.3s ease'
                                }}
                                className="login-input"
                                placeholder="Email Address"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                required
                            />
                        </div>

                        <div style={{ position: 'relative' }}>
                            <Lock style={{ position: 'absolute', left: '1.25rem', top: '50%', transform: 'translateY(-50%)', color: '#475569' }} size={20} />
                            <input
                                type={showPassword ? "text" : "password"}
                                autoComplete="new-password"
                                style={{
                                    width: '100%',
                                    background: 'rgba(255, 255, 255, 0.02)',
                                    border: '1px solid rgba(255, 255, 255, 0.1)',
                                    borderRadius: '16px',
                                    padding: '1.1rem 3.5rem 1.1rem 3.5rem',
                                    color: 'white',
                                    fontSize: '1rem',
                                    outline: 'none',
                                    transition: 'all 0.3s ease'
                                }}
                                className="login-input"
                                placeholder="Password"
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                required
                            />
                            <button
                                type="button"
                                onClick={() => setShowPassword(!showPassword)}
                                style={{
                                    position: 'absolute',
                                    right: '1.25rem',
                                    top: '50%',
                                    transform: 'translateY(-50%)',
                                    background: 'transparent',
                                    border: 'none',
                                    color: '#475569',
                                    cursor: 'pointer',
                                    padding: 0,
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center'
                                }}
                            >
                                {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                            </button>
                        </div>

                        <button
                            type="submit"
                            disabled={loading}
                            style={{
                                width: '100%',
                                background: 'linear-gradient(to right, #4f46e5, #6366f1)',
                                border: 'none',
                                borderRadius: '16px',
                                padding: '1.1rem',
                                color: 'white',
                                fontSize: '1.05rem',
                                fontWeight: '700',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: '0.75rem',
                                boxShadow: '0 10px 20px -6px rgba(79, 70, 229, 0.5)',
                                transition: 'all 0.3s ease'
                            }}
                        >
                            {loading ? <Loader2 className="animate-spin" size={24} /> : (
                                <>
                                    Sign In Portal
                                    <ArrowRight size={20} />
                                </>
                            )}
                        </button>
                    </form>

                    <div style={{ textAlign: 'center', marginTop: '2.5rem', display: 'flex', flexDirection: 'column', gap: '0.85rem', alignItems: 'center' }}>
                        <a
                            href="https://maischools.com"
                            style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.5rem',
                                padding: '0.6rem 1.2rem',
                                borderRadius: '12px',
                                background: 'rgba(99, 102, 241, 0.12)',
                                border: '1px solid rgba(99, 102, 241, 0.28)',
                                color: '#c7d2fe',
                                textDecoration: 'none',
                                fontSize: '0.88rem',
                                fontWeight: '600'
                            }}
                        >
                            <Globe size={16} color="#38bdf8" />
                            <span>Visit Mai SMS Official Website</span>
                        </a>
                        <p style={{ color: '#64748b', fontSize: '0.88rem', margin: 0 }}>
                            System issues? <a href="mailto:support@maischools.com" style={{ color: '#818cf8', fontWeight: '700', textDecoration: 'none' }}>Contact Support</a> • Powered by <strong style={{ color: '#94a3b8' }}>MAI Tech</strong>
                        </p>
                    </div>
                </div>
            </div>

            {/* Custom Styles */}
            <style>
                {`
                    @media (max-width: 1024px) {
                        .desktop-info-section { display: none !important; }
                        .login-form-section { flex: 1 !important; }
                    }
                    .hover-lift:hover {
                        transform: translateY(-8px);
                        background: rgba(255, 255, 255, 0.05) !important;
                        border-color: rgba(255, 255, 255, 0.1) !important;
                    }
                    .login-input:focus {
                        border-color: rgba(99, 102, 241, 0.5) !important;
                        background: rgba(255, 255, 255, 0.04) !important;
                        box-shadow: 0 0 0 4px rgba(99, 102, 241, 0.1);
                    }
                    @keyframes slideUp {
                        from { opacity: 0; transform: translateY(20px); }
                        to { opacity: 1; transform: translateY(0); }
                    }
                    .animate-fade-in-up {
                        animation: slideUp 0.6s ease-out forwards;
                    }
                `}
            </style>
        </div>
    );
};

export default Login;
