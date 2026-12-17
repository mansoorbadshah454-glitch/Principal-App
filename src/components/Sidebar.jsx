import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
    LayoutDashboard, UserPlus, Users, UserCheck, GraduationCap,
    Wallet, TrendingUp, UserCog, LogOut, Shield, Settings as SettingsIcon,
    FileText, Tv, FileCheck, Mail, Award, ShoppingBag, ChevronDown, Bus, Lock, DoorOpen,
    Camera, QrCode, CalendarDays, PlayCircle
} from 'lucide-react';
import { auth, db } from '../firebase';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { useAuthPermissions } from '../context/AuthPermissionsContext';
import GalaxyBackground from './GalaxyBackground';
import appIcon from '../assets/app_icon_blue.png';

const NAV_GROUPS = [
    {
        id: 'overview',
        label: 'Overview',
        items: [
            { icon: LayoutDashboard, label: 'Dashboard', path: '/', permission: 'canViewDashboard' },
            { icon: FileText, label: 'News Feeds', path: '/news-feed', permission: 'canManageNewsFeed', module: 'newsFeed' },
            { icon: UserPlus, label: 'New Admission', path: '/admission', permission: 'canManageAdmissions' }
        ]
    },
    {
        id: 'academics',
        label: 'Academics',
        items: [
            { icon: GraduationCap, label: 'Classes & Students', path: '/classes', permission: 'canManageClasses' },
            { icon: FileCheck, label: 'Exam Papers Hub', path: '/paper-generator', permission: 'canManagePaperGenerator', module: 'paperGenerator' },
            { icon: CalendarDays, label: 'Date Sheets', path: '/date-sheet', permission: 'canManageExams', module: 'exams', isNew: true },
            { icon: Award, label: 'Exams & Results', path: '/exams', permission: 'canManageExams', module: 'exams' },
            { icon: TrendingUp, label: 'Promotions', path: '/promotions', permission: 'canManagePromotions' },
            { icon: DoorOpen, label: 'School Leaving (SLC)', path: '/school-leaving', permission: 'canManageSLC', module: 'slc' },
            { icon: QrCode, label: 'Student ID Cards', path: '/id-cards', permission: 'canManageClasses', module: 'gatekeeperQr', isNew: true }
        ]
    },
    {
        id: 'finance_store',
        label: 'Finance & Logistics',
        items: [
            { icon: Wallet, label: 'Fee Collections', path: '/collections', permission: 'canManageCollections', module: 'feeCollections' },
            { icon: ShoppingBag, label: 'Store & Inventory', path: '/store', permission: 'canManageStore', module: 'store' },
            { icon: Bus, label: 'Transport & Fleet', path: '/transport', permission: 'canManageTransport', module: 'transport' }
        ]
    },
    {
        id: 'hr_staff',
        label: 'HR & Staff',
        items: [
            { icon: Users, label: 'Teachers', path: '/teachers', permission: 'canManageTeachers' },
            { icon: UserCheck, label: 'Parents Directory', path: '/parents', permission: 'canManageParents' },
            { icon: UserCog, label: 'User Admin', path: '/users', permission: 'canManageUsers', module: 'subAdmins' },
            { icon: FileCheck, label: 'HR Documents', path: '/hr-documents', permission: 'canManageHRDocs', module: 'hrDocs', isNew: true }
        ]
    },
    {
        id: 'administration',
        label: 'Campus & Admin',
        items: [
            { icon: Tv, label: 'Live Surveillance', path: '/surveillance', permission: 'canManageSurveillance', module: 'surveillance' },
            { icon: Mail, label: 'Inbox', path: '/inbox', permission: 'canManageInbox', module: 'inbox' },
            { icon: PlayCircle, label: 'Video Tutorials', path: '/tutorials', isNew: true },
            { icon: SettingsIcon, label: 'Settings', path: '/settings', permission: 'canManageSettings' }
        ]
    }
];

const Sidebar = () => {
    const navigate = useNavigate();
    const location = useLocation();
    const { schoolId, hasAccess, isPrincipal, hasModule } = useAuthPermissions();
    const [pendingOnlineCount, setPendingOnlineCount] = useState(0);
    const [unreadMessagesCount, setUnreadMessagesCount] = useState(0);

    const [openGroups, setOpenGroups] = useState({
        overview: true,
        academics: false,
        finance_store: false,
        hr_staff: false,
        administration: true
    });

    const toggleGroup = (groupId) => {
        setOpenGroups(prev => ({
            ...prev,
            [groupId]: !prev[groupId]
        }));
    };

    // Live listener for pending online fee submissions
    useEffect(() => {
        if (!schoolId) return;
        const subsRef = collection(db, `schools/${schoolId}/paymentSubmissions`);
        const q = query(subsRef);
        const unsub = onSnapshot(q, (snapshot) => {
            let pending = 0;
            snapshot.forEach(doc => {
                const data = doc.data();
                if ((data.status || 'pending') === 'pending') {
                    pending++;
                }
            });
            setPendingOnlineCount(pending);
        }, () => {});
        return () => unsub();
    }, [schoolId]);

    // Live listener for unread teacher messages
    useEffect(() => {
        if (!schoolId) return;
        const session = localStorage.getItem('manual_session');
        let myId = 'principal';
        if (session) {
            try {
                const parsed = JSON.parse(session);
                if (parsed.role && parsed.role !== 'principal' && parsed.uid) {
                    myId = parsed.uid;
                }
            } catch (e) {}
        }

        const msgsRef = collection(db, `schools/${schoolId}/messages`);
        const qMsgs = query(msgsRef, where('participants', 'array-contains', myId));
        const unsub = onSnapshot(qMsgs, (snapshot) => {
            let unread = 0;
            snapshot.forEach(docSnap => {
                const data = docSnap.data();
                const isFromMe = (data.fromId === myId || data.from === myId);
                if (!isFromMe && data.read === false) {
                    unread++;
                }
            });
            setUnreadMessagesCount(unread);
        }, () => {});
        return () => unsub();
    }, [schoolId]);

    // Auto expand the group of current route
    useEffect(() => {
        NAV_GROUPS.forEach(group => {
            const hasActiveRoute = group.items.some(item => 
                location.pathname === item.path || (item.path !== '/' && location.pathname.startsWith(item.path))
            );
            if (hasActiveRoute && !openGroups[group.id]) {
                setOpenGroups(prev => ({ ...prev, [group.id]: true }));
            }
        });
    }, [location.pathname]);

    const handleLogout = async () => {
        localStorage.removeItem('manual_session');
        try {
            await auth.signOut();
        } catch (e) {
            console.log("Firebase signout skipped or failed");
        }
        window.location.href = '/login';
    };

    return (
        <aside style={{
            width: '280px',
            height: '100vh',
            background: '#0f172a',
            color: '#ffffff',
            position: 'fixed',
            left: 0,
            top: 0,
            display: 'flex',
            flexDirection: 'column',
            zIndex: 100,
            boxShadow: '4px 0 20px rgba(0, 0, 0, 0.25)',
            borderRight: '1px solid rgba(255, 255, 255, 0.05)',
            overflow: 'hidden'
        }}>
            {/* Infinite Cosmic Galaxy Animation Layer */}
            <GalaxyBackground />

            {/* Header / Brand */}
            <div style={{
                padding: '1.25rem 1.5rem',
                display: 'flex',
                alignItems: 'center',
                gap: '0.85rem',
                borderBottom: '1px solid rgba(255, 255, 255, 0.06)',
                background: 'rgba(15, 23, 42, 0.75)',
                backdropFilter: 'blur(16px)',
                WebkitBackdropFilter: 'blur(16px)',
                position: 'relative',
                zIndex: 1
            }}>
                <div style={{
                    width: '42px',
                    height: '42px',
                    borderRadius: '12px',
                    overflow: 'hidden',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    boxShadow: '0 4px 14px rgba(37, 99, 235, 0.35)',
                    flexShrink: 0
                }}>
                    <img src={appIcon} alt="MAI SMS" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                </div>
                <div>
                    <h2 style={{ fontSize: '1.15rem', fontWeight: '800', letterSpacing: '-0.02em', margin: 0, lineHeight: 1.2 }}>
                        MAI <span style={{ color: '#818cf8' }}>SMS</span>
                    </h2>
                    <p style={{ fontSize: '0.68rem', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.08em', margin: 0, fontWeight: '600' }}>
                        Principal Portal
                    </p>
                </div>
            </div>

            {/* Scrollable Navigation */}
            <nav style={{
                flex: 1,
                overflowY: 'auto',
                padding: '0.85rem 0.75rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.65rem',
                position: 'relative',
                zIndex: 1
            }}>
                <style>{`
                    nav::-webkit-scrollbar {
                        width: 4px;
                    }
                    nav::-webkit-scrollbar-thumb {
                        background: rgba(255, 255, 255, 0.15);
                        border-radius: 4px;
                    }
                    nav::-webkit-scrollbar-thumb:hover {
                        background: rgba(255, 255, 255, 0.3);
                    }
                `}</style>

                {NAV_GROUPS.map((group) => {
                    const accessibleItems = group.items.filter(item => {
                        if (isPrincipal || !item.permission) return true;
                        return hasAccess(item.permission);
                    });

                    if (accessibleItems.length === 0) return null;

                    const isOpen = openGroups[group.id] !== false;

                    return (
                        <div key={group.id} style={{ marginBottom: '0.25rem' }}>
                            {/* Group Header */}
                            <button
                                onClick={() => toggleGroup(group.id)}
                                style={{
                                    width: '100%',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    padding: '0.4rem 0.6rem',
                                    background: 'transparent',
                                    border: 'none',
                                    color: '#64748b',
                                    fontSize: '0.72rem',
                                    fontWeight: '700',
                                    textTransform: 'uppercase',
                                    letterSpacing: '0.08em',
                                    cursor: 'pointer',
                                    borderRadius: '6px',
                                    transition: 'color 0.2s ease'
                                }}
                                onMouseEnter={(e) => e.currentTarget.style.color = '#94a3b8'}
                                onMouseLeave={(e) => e.currentTarget.style.color = '#64748b'}
                            >
                                <span>{group.label}</span>
                                <ChevronDown
                                    size={14}
                                    style={{
                                        transform: isOpen ? 'rotate(0deg)' : 'rotate(-90deg)',
                                        transition: 'transform 0.25s ease'
                                    }}
                                />
                            </button>

                            {/* Group Links */}
                            {isOpen && (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', marginTop: '0.2rem' }}>
                                    {accessibleItems.map((item) => {
                                        const isActive = location.pathname === item.path || (item.path !== '/' && location.pathname.startsWith(item.path));
                                        const isModuleLocked = item.module && !hasModule(item.module);
                                        return (
                                            <a
                                                key={item.path}
                                                href={item.path}
                                                onClick={(e) => {
                                                    e.preventDefault();
                                                    if (location.pathname !== item.path) {
                                                        navigate(item.path);
                                                    }
                                                }}
                                                style={{
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    gap: '0.75rem',
                                                    padding: '0.65rem 0.85rem',
                                                    color: isActive ? '#ffffff' : (isModuleLocked ? '#94a3b8' : '#cbd5e1'),
                                                    background: isActive
                                                        ? 'linear-gradient(135deg, #4f46e5 0%, #4338ca 100%)'
                                                        : (isModuleLocked ? 'rgba(15, 23, 42, 0.55)' : 'rgba(15, 23, 42, 0.72)'),
                                                    backdropFilter: 'blur(16px)',
                                                    WebkitBackdropFilter: 'blur(16px)',
                                                    border: isActive
                                                        ? '1px solid rgba(99, 102, 241, 0.5)'
                                                        : (isModuleLocked ? '1px dashed rgba(245, 158, 11, 0.25)' : '1px solid rgba(255, 255, 255, 0.05)'),
                                                    textDecoration: 'none',
                                                    borderRadius: '10px',
                                                    fontWeight: isActive ? '600' : '500',
                                                    fontSize: '0.88rem',
                                                    boxShadow: isActive
                                                        ? '0 4px 12px rgba(79, 70, 229, 0.35)'
                                                        : '0 2px 6px rgba(0, 0, 0, 0.15)',
                                                    transition: 'all 0.2s ease',
                                                    position: 'relative'
                                                }}
                                                onMouseEnter={(e) => {
                                                    if (!isActive) {
                                                        e.currentTarget.style.background = 'rgba(30, 41, 59, 0.88)';
                                                        e.currentTarget.style.color = '#ffffff';
                                                        e.currentTarget.style.borderColor = isModuleLocked ? 'rgba(245, 158, 11, 0.5)' : 'rgba(255, 255, 255, 0.12)';
                                                        e.currentTarget.style.transform = 'translateX(3px)';
                                                    }
                                                }}
                                                onMouseLeave={(e) => {
                                                    if (!isActive) {
                                                        e.currentTarget.style.background = isModuleLocked ? 'rgba(15, 23, 42, 0.55)' : 'rgba(15, 23, 42, 0.72)';
                                                        e.currentTarget.style.color = isModuleLocked ? '#94a3b8' : '#cbd5e1';
                                                        e.currentTarget.style.borderColor = isModuleLocked ? 'rgba(245, 158, 11, 0.25)' : 'rgba(255, 255, 255, 0.05)';
                                                        e.currentTarget.style.transform = 'translateX(0)';
                                                    }
                                                }}
                                            >
                                                <item.icon size={18} color={isActive ? '#ffffff' : (isModuleLocked ? '#f59e0b' : '#818cf8')} />
                                                <span style={{ flex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.label}</span>
                                                {isModuleLocked ? (
                                                    <span style={{
                                                        fontSize: '0.62rem',
                                                        padding: '0.15rem 0.45rem',
                                                        borderRadius: '6px',
                                                        background: 'rgba(245, 158, 11, 0.15)',
                                                        color: '#fbbf24',
                                                        border: '1px solid rgba(245, 158, 11, 0.35)',
                                                        fontWeight: '800',
                                                        letterSpacing: '0.04em',
                                                        display: 'inline-flex',
                                                        alignItems: 'center',
                                                        gap: '3px'
                                                    }}>
                                                        <Lock size={10} />
                                                        PREMIUM
                                                    </span>
                                                 ) : (item.path === '/collections' && pendingOnlineCount > 0) ? (
                                                    <span style={{
                                                        fontSize: '0.7rem',
                                                        padding: '0.15rem 0.5rem',
                                                        borderRadius: '9999px',
                                                        background: '#ef4444',
                                                        color: 'white',
                                                        fontWeight: '800',
                                                        letterSpacing: '0.02em',
                                                        boxShadow: '0 0 10px rgba(239, 68, 68, 0.6)',
                                                        animation: 'pulse 2s infinite'
                                                    }}>
                                                        {pendingOnlineCount}
                                                    </span>
                                                ) : (item.path === '/inbox' && unreadMessagesCount > 0) ? (
                                                    <span style={{
                                                        fontSize: '0.7rem',
                                                        padding: '0.15rem 0.5rem',
                                                        borderRadius: '9999px',
                                                        background: '#6366f1',
                                                        color: 'white',
                                                        fontWeight: '800',
                                                        letterSpacing: '0.02em',
                                                        boxShadow: '0 0 10px rgba(99, 102, 241, 0.6)',
                                                        animation: 'pulse 2s infinite'
                                                    }}>
                                                        {unreadMessagesCount}
                                                    </span>
                                                ) : item.isNew && (
                                                    <span style={{
                                                        fontSize: '0.62rem',
                                                        padding: '0.15rem 0.45rem',
                                                        borderRadius: '9999px',
                                                        background: 'linear-gradient(135deg, #10b981, #059669)',
                                                        color: 'white',
                                                        fontWeight: '700',
                                                        letterSpacing: '0.04em',
                                                        boxShadow: '0 2px 6px rgba(16, 185, 129, 0.4)'
                                                    }}>
                                                        NEW
                                                    </span>
                                                )}
                                            </a>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    );
                })}
            </nav>

            {/* Footer / User & Logout */}
            <div style={{
                padding: '0.85rem 1rem',
                borderTop: '1px solid rgba(255, 255, 255, 0.06)',
                background: 'rgba(15, 23, 42, 0.75)',
                backdropFilter: 'blur(16px)',
                WebkitBackdropFilter: 'blur(16px)',
                position: 'relative',
                zIndex: 1
            }}>
                <button
                    onClick={handleLogout}
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.75rem',
                        padding: '0.65rem 0.85rem',
                        color: '#f87171',
                        background: 'rgba(239, 68, 68, 0.08)',
                        border: '1px solid rgba(239, 68, 68, 0.2)',
                        borderRadius: '10px',
                        fontWeight: '600',
                        fontSize: '0.86rem',
                        width: '100%',
                        cursor: 'pointer',
                        transition: 'all 0.2s ease'
                    }}
                    onMouseEnter={(e) => {
                        e.currentTarget.style.background = 'rgba(239, 68, 68, 0.18)';
                        e.currentTarget.style.color = '#ffffff';
                    }}
                    onMouseLeave={(e) => {
                        e.currentTarget.style.background = 'rgba(239, 68, 68, 0.08)';
                        e.currentTarget.style.color = '#f87171';
                    }}
                >
                    <LogOut size={18} />
                    <span>Logout Session</span>
                </button>
            </div>
        </aside>
    );
};

export default Sidebar;
