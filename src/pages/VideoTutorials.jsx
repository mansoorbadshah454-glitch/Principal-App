import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
    PlayCircle, Search, CheckCircle2, Clock, BookOpen, X,
    ChevronRight, Sparkles, Video, Film
} from 'lucide-react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import {
    TUTORIAL_CATEGORIES,
    DEFAULT_TUTORIAL_VIDEOS,
    extractYouTubeId,
    getYouTubeThumbnail,
    getYouTubeEmbedUrl
} from '../data/tutorialVideos';

const WATCHED_STORAGE_KEY = 'mai_principal_watched_tutorials_v1';

const CATEGORY_COLORS = {
    overview: { bg: '#eff6ff', text: '#1d4ed8', border: '#bfdbfe', grad: 'linear-gradient(135deg, #2563eb, #4f46e5)' },
    academics: { bg: '#eef2ff', text: '#4338ca', border: '#c7d2fe', grad: 'linear-gradient(135deg, #4f46e5, #0ea5e9)' },
    finance_store: { bg: '#ecfdf5', text: '#047857', border: '#a7f3d0', grad: 'linear-gradient(135deg, #059669, #0d9488)' },
    hr_staff: { bg: '#fffbeb', text: '#b45309', border: '#fde68a', grad: 'linear-gradient(135deg, #d97706, #ea580c)' },
    administration: { bg: '#f8fafc', text: '#334155', border: '#cbd5e1', grad: 'linear-gradient(135deg, #334155, #475569)' }
};

export default function VideoTutorials() {
    const [videos, setVideos] = useState(DEFAULT_TUTORIAL_VIDEOS);
    const [activeCategory, setActiveCategory] = useState('all');
    const [searchQuery, setSearchQuery] = useState('');
    const [activeVideo, setActiveVideo] = useState(null);
    const [watchedIds, setWatchedIds] = useState(() => {
        try {
            const raw = localStorage.getItem(WATCHED_STORAGE_KEY);
            return raw ? JSON.parse(raw) : [];
        } catch {
            return [];
        }
    });

    // Real-time sync from Super Admin's Firestore doc: website_content/principal_tutorials
    useEffect(() => {
        const ref = doc(db, 'website_content', 'principal_tutorials');
        const unsub = onSnapshot(
            ref,
            (snap) => {
                if (snap.exists()) {
                    const data = snap.data();
                    if (Array.isArray(data?.videos) && data.videos.length > 0) {
                        const sorted = [...data.videos]
                            .filter((v) => v && v.enabled !== false)
                            .sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
                        setVideos(sorted);
                        return;
                    }
                }
                setVideos(DEFAULT_TUTORIAL_VIDEOS);
            },
            () => {
                setVideos(DEFAULT_TUTORIAL_VIDEOS);
            }
        );
        return () => unsub();
    }, []);

    const toggleWatched = (videoId) => {
        setWatchedIds((prev) => {
            const next = prev.includes(videoId)
                ? prev.filter((id) => id !== videoId)
                : [...prev, videoId];
            try {
                localStorage.setItem(WATCHED_STORAGE_KEY, JSON.stringify(next));
            } catch (_) {}
            return next;
        });
    };

    const markWatched = (videoId) => {
        setWatchedIds((prev) => {
            if (prev.includes(videoId)) return prev;
            const next = [...prev, videoId];
            try {
                localStorage.setItem(WATCHED_STORAGE_KEY, JSON.stringify(next));
            } catch (_) {}
            return next;
        });
    };

    const filteredVideos = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return videos.filter((v) => {
            if (activeCategory !== 'all' && v.category !== activeCategory) return false;
            if (!q) return true;
            return (
                (v.title || '').toLowerCase().includes(q) ||
                (v.description || '').toLowerCase().includes(q) ||
                (v.category || '').toLowerCase().includes(q)
            );
        });
    }, [videos, activeCategory, searchQuery]);

    const publishedVideos = useMemo(
        () => videos.filter((v) => Boolean(extractYouTubeId(v.youtubeUrl))),
        [videos]
    );

    const watchedPublishedCount = useMemo(
        () => publishedVideos.filter((v) => watchedIds.includes(v.id)).length,
        [publishedVideos, watchedIds]
    );

    useEffect(() => {
        if (!activeVideo) return;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') setActiveVideo(null);
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [activeVideo]);

    const openVideo = (video) => {
        if (!extractYouTubeId(video.youtubeUrl)) return;
        setActiveVideo(video);
        markWatched(video.id);
    };

    const nextAvailableVideo = useMemo(() => {
        if (!activeVideo) return null;
        const idx = publishedVideos.findIndex((v) => v.id === activeVideo.id);
        if (idx === -1 || idx >= publishedVideos.length - 1) return null;
        return publishedVideos[idx + 1];
    }, [activeVideo, publishedVideos]);

    return (
        <div style={{ padding: '1.5rem 2rem 3rem', maxWidth: '1480px', margin: '0 auto', fontFamily: "'Inter', 'Segoe UI', system-ui, sans-serif" }}>
            {/* Header Banner */}
            <div style={{
                background: 'linear-gradient(135deg, #1e3a8a 0%, #312e81 55%, #0f172a 100%)',
                borderRadius: '20px',
                padding: '1.75rem 2rem',
                color: '#ffffff',
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '1.25rem',
                boxShadow: '0 14px 36px rgba(30, 58, 138, 0.22)',
                marginBottom: '1.5rem'
            }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                    <div style={{
                        width: '54px',
                        height: '54px',
                        borderRadius: '16px',
                        background: 'rgba(255, 255, 255, 0.14)',
                        border: '1px solid rgba(255, 255, 255, 0.22)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0
                    }}>
                        <PlayCircle size={30} color="#93c5fd" />
                    </div>
                    <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                            <h1 style={{ margin: 0, fontSize: '1.65rem', fontWeight: '800', letterSpacing: '-0.02em' }}>
                                Video Tutorials Hub
                            </h1>
                            <span style={{
                                fontSize: '0.72rem',
                                fontWeight: '700',
                                padding: '0.2rem 0.65rem',
                                borderRadius: '999px',
                                background: 'rgba(56, 189, 248, 0.2)',
                                border: '1px solid rgba(125, 211, 252, 0.4)',
                                color: '#bae6fd',
                                letterSpacing: '0.04em'
                            }}>
                                STEP-BY-STEP VIDEO GUIDES
                            </span>
                        </div>
                        <p style={{ margin: '0.3rem 0 0', fontSize: '0.92rem', color: '#cbd5e1' }}>
                            Practical step-by-step video tutorials to help you master every feature of the Principal Webapp.
                        </p>
                    </div>
                </div>

                {/* Progress Pill */}
                <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.85rem',
                    background: 'rgba(255, 255, 255, 0.1)',
                    border: '1px solid rgba(255, 255, 255, 0.18)',
                    borderRadius: '14px',
                    padding: '0.7rem 1.15rem'
                }}>
                    <CheckCircle2 size={22} color="#34d399" />
                    <div>
                        <div style={{ fontSize: '0.72rem', color: '#cbd5e1', fontWeight: '600', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                            Training Progress
                        </div>
                        <div style={{ fontSize: '1.05rem', fontWeight: '800', color: '#ffffff' }}>
                            {watchedPublishedCount} / {publishedVideos.length} Watched
                        </div>
                    </div>
                </div>
            </div>

            {/* Search + Category Tabs Bar */}
            <div style={{
                background: '#ffffff',
                borderRadius: '16px',
                border: '1px solid #e2e8f0',
                padding: '1rem 1.25rem',
                marginBottom: '1.5rem',
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '1rem',
                boxShadow: '0 2px 8px rgba(15, 23, 42, 0.04)'
            }}>
                {/* Category Tabs */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
                    {TUTORIAL_CATEGORIES.map((cat) => {
                        const isActive = activeCategory === cat.id;
                        return (
                            <button
                                key={cat.id}
                                onClick={() => setActiveCategory(cat.id)}
                                style={{
                                    padding: '0.5rem 1rem',
                                    borderRadius: '10px',
                                    border: isActive ? '1px solid #4f46e5' : '1px solid #e2e8f0',
                                    background: isActive ? 'linear-gradient(135deg, #4f46e5, #2563eb)' : '#f8fafc',
                                    color: isActive ? '#ffffff' : '#475569',
                                    fontSize: '0.84rem',
                                    fontWeight: isActive ? '700' : '600',
                                    cursor: 'pointer',
                                    transition: 'all 0.2s ease'
                                }}
                            >
                                {cat.label}
                            </button>
                        );
                    })}
                </div>

                {/* Search Input */}
                <div style={{ position: 'relative', minWidth: '260px', flex: '0 1 320px' }}>
                    <Search size={17} color="#94a3b8" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }} />
                    <input
                        type="text"
                        placeholder="Search tutorials (e.g. Date Sheet, Exams)..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        style={{
                            width: '100%',
                            padding: '0.58rem 0.9rem 0.58rem 2.3rem',
                            borderRadius: '10px',
                            border: '1px solid #cbd5e1',
                            fontSize: '0.86rem',
                            outline: 'none',
                            background: '#f8fafc',
                            color: '#0f172a',
                            boxSizing: 'border-box'
                        }}
                    />
                </div>
            </div>

            {/* Video Cards Grid */}
            {filteredVideos.length === 0 ? (
                <div style={{
                    background: '#ffffff',
                    borderRadius: '16px',
                    border: '1px dashed #cbd5e1',
                    padding: '3.5rem 2rem',
                    textAlign: 'center',
                    color: '#64748b'
                }}>
                    <Film size={40} color="#94a3b8" style={{ marginBottom: '0.75rem' }} />
                    <h3 style={{ margin: '0 0 0.35rem', color: '#0f172a', fontSize: '1.1rem' }}>No tutorials found</h3>
                    <p style={{ margin: 0, fontSize: '0.88rem' }}>Try another search keyword or switch category tab.</p>
                </div>
            ) : (
                <div style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(330px, 1fr))',
                    gap: '1.25rem'
                }}>
                    {filteredVideos.map((video) => {
                        const ytId = extractYouTubeId(video.youtubeUrl);
                        const hasVideo = Boolean(ytId);
                        const thumbUrl = hasVideo ? getYouTubeThumbnail(ytId) : '';
                        const isWatched = watchedIds.includes(video.id);
                        const catMeta = TUTORIAL_CATEGORIES.find((c) => c.id === video.category);
                        const theme = CATEGORY_COLORS[video.category] || CATEGORY_COLORS.administration;

                        return (
                            <div
                                key={video.id}
                                onClick={() => hasVideo && openVideo(video)}
                                style={{
                                    background: '#ffffff',
                                    borderRadius: '16px',
                                    border: isWatched ? '1.5px solid #86efac' : '1px solid #e2e8f0',
                                    overflow: 'hidden',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    cursor: hasVideo ? 'pointer' : 'default',
                                    boxShadow: '0 4px 14px rgba(15, 23, 42, 0.05)',
                                    transition: 'transform 0.2s ease, box-shadow 0.2s ease',
                                    opacity: hasVideo ? 1 : 0.82
                                }}
                                onMouseEnter={(e) => {
                                    if (hasVideo) {
                                        e.currentTarget.style.transform = 'translateY(-3px)';
                                        e.currentTarget.style.boxShadow = '0 12px 28px rgba(37, 99, 235, 0.14)';
                                    }
                                }}
                                onMouseLeave={(e) => {
                                    e.currentTarget.style.transform = 'translateY(0)';
                                    e.currentTarget.style.boxShadow = '0 4px 14px rgba(15, 23, 42, 0.05)';
                                }}
                            >
                                {/* Thumbnail Area */}
                                <div style={{
                                    position: 'relative',
                                    aspectRatio: '16 / 9',
                                    background: theme.grad,
                                    overflow: 'hidden',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center'
                                }}>
                                    {hasVideo ? (
                                        <>
                                            <img
                                                src={thumbUrl}
                                                alt={video.title}
                                                style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                                            />
                                            <div style={{
                                                position: 'absolute',
                                                inset: 0,
                                                background: 'linear-gradient(to top, rgba(15,23,42,0.55) 0%, rgba(15,23,42,0.1) 50%, transparent 100%)',
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'center'
                                            }}>
                                                <div style={{
                                                    width: '56px',
                                                    height: '56px',
                                                    borderRadius: '50%',
                                                    background: 'rgba(15, 23, 42, 0.78)',
                                                    border: '2px solid rgba(255, 255, 255, 0.85)',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'center',
                                                    boxShadow: '0 8px 24px rgba(0, 0, 0, 0.35)'
                                                }}>
                                                    <PlayCircle size={30} color="#ffffff" />
                                                </div>
                                            </div>
                                        </>
                                    ) : (
                                        <div style={{ textAlign: 'center', color: 'rgba(255,255,255,0.9)', padding: '1rem' }}>
                                            <Video size={36} style={{ opacity: 0.75, marginBottom: '0.45rem' }} />
                                            <div style={{
                                                fontSize: '0.78rem',
                                                fontWeight: '700',
                                                letterSpacing: '0.06em',
                                                textTransform: 'uppercase',
                                                background: 'rgba(15, 23, 42, 0.38)',
                                                padding: '0.28rem 0.75rem',
                                                borderRadius: '999px',
                                                display: 'inline-block'
                                            }}>
                                                Coming Soon
                                            </div>
                                        </div>
                                    )}

                                    {/* Duration Pill */}
                                    {video.duration && video.duration !== '—' && (
                                        <span style={{
                                            position: 'absolute',
                                            bottom: '10px',
                                            right: '10px',
                                            background: 'rgba(15, 23, 42, 0.85)',
                                            color: '#ffffff',
                                            fontSize: '0.74rem',
                                            fontWeight: '700',
                                            padding: '0.22rem 0.55rem',
                                            borderRadius: '6px',
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: '4px'
                                        }}>
                                            <Clock size={12} />
                                            {video.duration}
                                        </span>
                                    )}

                                    {/* Watched Badge */}
                                    {isWatched && hasVideo && (
                                        <span style={{
                                            position: 'absolute',
                                            top: '10px',
                                            left: '10px',
                                            background: '#10b981',
                                            color: '#ffffff',
                                            fontSize: '0.7rem',
                                            fontWeight: '700',
                                            padding: '0.22rem 0.6rem',
                                            borderRadius: '999px',
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: '4px',
                                            boxShadow: '0 2px 8px rgba(16, 185, 129, 0.45)'
                                        }}>
                                            <CheckCircle2 size={12} />
                                            Watched
                                        </span>
                                    )}
                                </div>

                                {/* Card Content */}
                                <div style={{ padding: '1rem 1.15rem 1.15rem', display: 'flex', flexDirection: 'column', flex: 1 }}>
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.5rem' }}>
                                        <span style={{
                                            fontSize: '0.72rem',
                                            fontWeight: '700',
                                            padding: '0.18rem 0.6rem',
                                            borderRadius: '999px',
                                            background: theme.bg,
                                            color: theme.text,
                                            border: `1px solid ${theme.border}`
                                        }}>
                                            {catMeta?.label || video.category}
                                        </span>
                                        {hasVideo && (
                                            <span style={{ fontSize: '0.74rem', fontWeight: '700', color: '#2563eb', display: 'inline-flex', alignItems: 'center', gap: '2px' }}>
                                                Watch Guide <ChevronRight size={14} />
                                            </span>
                                        )}
                                    </div>

                                    <h3 style={{ margin: '0 0 0.45rem', fontSize: '1.02rem', fontWeight: '700', color: '#0f172a', lineHeight: 1.35 }}>
                                        {video.title}
                                    </h3>

                                    <p style={{ margin: 0, fontSize: '0.84rem', color: '#64748b', lineHeight: 1.5, flex: 1 }}>
                                        {video.description}
                                    </p>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {/* Video Player Lightbox Modal (Rendered via Portal — Pure Dark Cinema Frame, Zero White Borders) */}
            {activeVideo && createPortal(
                <div
                    onClick={() => setActiveVideo(null)}
                    style={{
                        position: 'fixed',
                        inset: 0,
                        background: 'rgba(2, 6, 23, 0.88)',
                        backdropFilter: 'blur(8px)',
                        zIndex: 99999,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: '1.25rem',
                        overflowY: 'auto'
                    }}
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        style={{
                            width: '100%',
                            maxWidth: '960px',
                            background: '#0f172a',
                            border: '1px solid rgba(148, 163, 184, 0.2)',
                            borderRadius: '16px',
                            overflow: 'hidden',
                            boxShadow: '0 28px 80px rgba(0, 0, 0, 0.72)',
                            maxHeight: '94vh',
                            display: 'flex',
                            flexDirection: 'column'
                        }}
                    >
                        {/* Modal Top Bar */}
                        <div style={{
                            padding: '0.9rem 1.25rem',
                            background: '#0f172a',
                            borderBottom: '1px solid rgba(148, 163, 184, 0.14)',
                            color: '#ffffff',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '1rem',
                            flexShrink: 0
                        }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem', minWidth: 0 }}>
                                <PlayCircle size={20} color="#60a5fa" style={{ flexShrink: 0 }} />
                                <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: '700', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: '#f8fafc' }}>
                                    {activeVideo.title}
                                </h2>
                            </div>
                            <button
                                onClick={() => setActiveVideo(null)}
                                aria-label="Close Video"
                                style={{
                                    background: 'rgba(255, 255, 255, 0.1)',
                                    border: 'none',
                                    color: '#f8fafc',
                                    width: '32px',
                                    height: '32px',
                                    borderRadius: '8px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    cursor: 'pointer',
                                    flexShrink: 0
                                }}
                            >
                                <X size={18} />
                            </button>
                        </div>

                        {/* Edge-to-Edge 16:9 YouTube Unlisted Embed */}
                        <div style={{
                            position: 'relative',
                            width: '100%',
                            aspectRatio: '16 / 9',
                            background: '#000000',
                            flexShrink: 0,
                            overflow: 'hidden'
                        }}>
                            <iframe
                                src={getYouTubeEmbedUrl(activeVideo.youtubeUrl)}
                                title={activeVideo.title}
                                style={{
                                    position: 'absolute',
                                    inset: 0,
                                    width: '100%',
                                    height: '100%',
                                    border: 'none',
                                    display: 'block',
                                    background: '#000000'
                                }}
                                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
                                allowFullScreen
                            />
                        </div>

                        {/* Modal Footer Details & Controls */}
                        <div style={{
                            padding: '1rem 1.25rem',
                            background: '#0f172a',
                            borderTop: '1px solid rgba(148, 163, 184, 0.14)',
                            overflowY: 'auto'
                        }}>
                            <p style={{ margin: '0 0 0.85rem', fontSize: '0.88rem', color: '#cbd5e1', lineHeight: 1.55 }}>
                                {activeVideo.description}
                            </p>

                            {Array.isArray(activeVideo.steps) && activeVideo.steps.length > 0 && (
                                <div style={{
                                    background: 'rgba(30, 41, 59, 0.7)',
                                    border: '1px solid rgba(148, 163, 184, 0.16)',
                                    borderRadius: '10px',
                                    padding: '0.8rem 1rem',
                                    marginBottom: '0.9rem'
                                }}>
                                    <div style={{ fontSize: '0.74rem', fontWeight: '700', color: '#93c5fd', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.4rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                        <BookOpen size={14} color="#60a5fa" />
                                        What You Will Learn
                                    </div>
                                    <ul style={{ margin: 0, paddingLeft: '1.25rem', color: '#e2e8f0', fontSize: '0.82rem', lineHeight: 1.65 }}>
                                        {activeVideo.steps.map((step, idx) => (
                                            <li key={idx}>{step}</li>
                                        ))}
                                    </ul>
                                </div>
                            )}

                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem' }}>
                                <button
                                    onClick={() => toggleWatched(activeVideo.id)}
                                    style={{
                                        padding: '0.5rem 0.95rem',
                                        borderRadius: '8px',
                                        border: watchedIds.includes(activeVideo.id)
                                            ? '1px solid rgba(16, 185, 129, 0.5)'
                                            : '1px solid rgba(148, 163, 184, 0.3)',
                                        background: watchedIds.includes(activeVideo.id)
                                            ? 'rgba(16, 185, 129, 0.16)'
                                            : 'rgba(255, 255, 255, 0.06)',
                                        color: watchedIds.includes(activeVideo.id) ? '#6ee7b7' : '#e2e8f0',
                                        fontSize: '0.82rem',
                                        fontWeight: '700',
                                        cursor: 'pointer',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '6px'
                                    }}
                                >
                                    <CheckCircle2 size={15} />
                                    {watchedIds.includes(activeVideo.id) ? 'Completed' : 'Mark as Watched'}
                                </button>

                                {nextAvailableVideo && (
                                    <button
                                        onClick={() => openVideo(nextAvailableVideo)}
                                        style={{
                                            padding: '0.5rem 1.1rem',
                                            borderRadius: '8px',
                                            border: 'none',
                                            background: 'linear-gradient(135deg, #2563eb, #4f46e5)',
                                            color: '#ffffff',
                                            fontSize: '0.82rem',
                                            fontWeight: '700',
                                            cursor: 'pointer',
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: '6px',
                                            boxShadow: '0 4px 12px rgba(37, 99, 235, 0.35)'
                                        }}
                                    >
                                        Next: {nextAvailableVideo.title.slice(0, 32)}{nextAvailableVideo.title.length > 32 ? '...' : ''}
                                        <ChevronRight size={15} />
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>
                </div>,
                document.body
            )}
        </div>
    );
}
