import React, { useState, useEffect, useMemo } from 'react';
import {
    QrCode, Printer, Download, Search, CheckSquare, Square,
    Palette, LayoutTemplate, Users, Loader2, CheckCircle2,
    Sparkles, RefreshCw, CreditCard, Scissors, Phone, GraduationCap
} from 'lucide-react';
import { db, auth } from '../firebase';
import { collection, doc, getDoc, getDocs, query } from 'firebase/firestore';
import QRCodeLib from 'qrcode';
import QRCodeSVG from 'react-qr-code';
import jsPDF from 'jspdf';
import CachedImage from '../components/CachedImage';
import { getStudentAvatar } from '../utils/defaultAvatar';
import { getClassOrder } from '../utils/studentSequenceHelper';

// Theme Color Presets for School ID Cards
const THEME_PRESETS = [
    { id: 'navy', name: 'Classic Navy', primary: '#1e3a8a', secondary: '#2563eb', light: '#eff6ff', accent: '#1d4ed8' },
    { id: 'indigo', name: 'Royal Indigo', primary: '#312e81', secondary: '#4f46e5', light: '#eef2ff', accent: '#4338ca' },
    { id: 'emerald', name: 'Emerald Green', primary: '#064e3b', secondary: '#059669', light: '#ecfdf5', accent: '#047857' },
    { id: 'crimson', name: 'Crimson Maroon', primary: '#7f1d1d', secondary: '#dc2626', light: '#fef2f2', accent: '#991b1b' },
    { id: 'teal', name: 'Ocean Teal', primary: '#134e4a', secondary: '#0d9488', light: '#f0fdfa', accent: '#0f766e' },
    { id: 'slate', name: 'Executive Slate', primary: '#0f172a', secondary: '#334155', light: '#f8fafc', accent: '#1e293b' }
];

// Build compact, fast-scanning Gate QR payload
// Format: SV5|<schoolId>|<classId>|<studentId>
export const buildStudentQrPayload = (schoolId, classId, studentId) => {
    return `SV5|${schoolId || ''}|${classId || ''}|${studentId || ''}`;
};

// Multi-strategy image loader for CORS-safe jsPDF embedding
async function fetchImageAsBase64(url) {
    if (!url || typeof url !== 'string') return null;
    const cleanUrl = url.trim();
    if (!cleanUrl) return null;
    if (cleanUrl.startsWith('data:image/')) return cleanUrl;

    try {
        const res = await fetch(cleanUrl, { mode: 'cors' });
        if (res.ok) {
            const blob = await res.blob();
            const base64 = await new Promise((resolve) => {
                const reader = new FileReader();
                reader.onloadend = () => resolve(reader.result);
                reader.onerror = () => resolve(null);
                reader.readAsDataURL(blob);
            });
            if (base64 && base64.startsWith('data:image/')) return base64;
        }
    } catch (e) {}

    try {
        const canvasBase64 = await new Promise((resolve) => {
            const img = new Image();
            img.crossOrigin = 'Anonymous';
            img.onload = () => {
                try {
                    const canvas = document.createElement('canvas');
                    canvas.width = img.naturalWidth || img.width || 200;
                    canvas.height = img.naturalHeight || img.height || 200;
                    const ctx = canvas.getContext('2d');
                    ctx.drawImage(img, 0, 0);
                    resolve(canvas.toDataURL('image/png'));
                } catch (err) {
                    resolve(null);
                }
            };
            img.onerror = () => resolve(null);
            img.src = cleanUrl;
        });
        if (canvasBase64 && canvasBase64.startsWith('data:image/')) return canvasBase64;
    } catch (e) {}

    return null;
}

// Convert hex color to [r, g, b] for jsPDF
function hexToRgb(hex) {
    const clean = (hex || '#1e3a8a').replace('#', '');
    const bigint = parseInt(clean, 16);
    return [(bigint >> 16) & 255, (bigint >> 8) & 255, bigint & 255];
}

// Safely extract display fields from any student document shape
function normalizeStudent(docData, studentId, cls) {
    const fatherName =
        docData.fatherName ||
        docData.parentDetails?.fatherName ||
        docData.guardianName ||
        '—';
    const phone =
        docData.phone ||
        docData.parentPhone ||
        docData.parentDetails?.phone ||
        docData.parentDetails?.emergencyPhone ||
        docData.contact ||
        '—';
    const rollNo =
        docData.rollNo ||
        docData.rollNumber ||
        docData.admissionNo ||
        docData.registrationNo ||
        '—';
    const photo =
        docData.avatar ||
        docData.photoUrl ||
        docData.image ||
        docData.profileImage ||
        '';

    return {
        id: studentId,
        classId: cls.id,
        className: cls.name || docData.className || 'Class',
        section: docData.section || cls.section || '',
        name: docData.name || 'Unnamed Student',
        fatherName,
        phone,
        rollNo: String(rollNo),
        photo,
        gender: docData.gender || ''
    };
}

const StudentIdCards = () => {
    const [schoolId, setSchoolId] = useState(null);
    const [schoolProfile, setSchoolProfile] = useState({
        name: 'School Management System',
        logo: '',
        address: '',
        phone: ''
    });

    const [classes, setClasses] = useState([]);
    const [selectedClassId, setSelectedClassId] = useState('ALL');
    const [students, setStudents] = useState([]);
    const [loading, setLoading] = useState(true);
    const [loadingStudents, setLoadingStudents] = useState(false);

    // Filters & Selection
    const [searchTerm, setSearchTerm] = useState('');
    const [selectedIds, setSelectedIds] = useState(new Set());

    // Card Customization
    const [orientation, setOrientation] = useState('portrait'); // 'portrait' | 'landscape'
    const [themeId, setThemeId] = useState('navy');
    const [sessionText, setSessionText] = useState(() => {
        const year = new Date().getFullYear();
        return `${year}–${String(year + 1).slice(-2)}`;
    });
    const [showCutMarks, setShowCutMarks] = useState(true);

    // Export / Print state
    const [exportingPdf, setExportingPdf] = useState(false);
    const [exportProgress, setExportProgress] = useState('');
    const [toastMsg, setToastMsg] = useState('');

    const activeTheme = useMemo(
        () => THEME_PRESETS.find((t) => t.id === themeId) || THEME_PRESETS[0],
        [themeId]
    );

    const showToast = (msg) => {
        setToastMsg(msg);
        setTimeout(() => setToastMsg(''), 3500);
    };

    // 1. Resolve School ID (Manual session + Firebase Auth claims)
    useEffect(() => {
        const resolveSchool = async () => {
            try {
                const manual = localStorage.getItem('manual_session');
                if (manual) {
                    const parsed = JSON.parse(manual);
                    if (parsed.schoolId) {
                        setSchoolId(parsed.schoolId);
                        return;
                    }
                }
            } catch (e) {}

            const unsub = auth.onAuthStateChanged(async (user) => {
                if (user) {
                    try {
                        const token = await user.getIdTokenResult();
                        setSchoolId(token.claims.schoolId || user.uid);
                    } catch (e) {
                        setSchoolId(user.uid);
                    }
                }
            });
            return () => unsub();
        };
        resolveSchool();
    }, []);

    // 2. Fetch School Profile & Classes
    useEffect(() => {
        if (!schoolId) return;

        const loadBaseData = async () => {
            setLoading(true);
            try {
                // Instant local logo hydration
                const cachedLogo =
                    localStorage.getItem('schoolLogo') ||
                    localStorage.getItem(`school_logo_base64_${schoolId}`) ||
                    '';

                let profileData = null;
                try {
                    const pSnap = await getDoc(doc(db, `schools/${schoolId}/settings`, 'profile'));
                    if (pSnap.exists()) profileData = pSnap.data();
                } catch (e) {}

                let rootData = null;
                try {
                    const rSnap = await getDoc(doc(db, 'schools', schoolId));
                    if (rSnap.exists()) rootData = rSnap.data();
                } catch (e) {}

                setSchoolProfile({
                    name:
                        profileData?.name ||
                        profileData?.schoolName ||
                        rootData?.schoolName ||
                        rootData?.name ||
                        'Official School Portal',
                    logo:
                        profileData?.profileImage ||
                        profileData?.logo ||
                        profileData?.logoUrl ||
                        rootData?.profileImage ||
                        rootData?.logoUrl ||
                        rootData?.logo ||
                        cachedLogo ||
                        '',
                    address: profileData?.address || rootData?.address || '',
                    phone:
                        profileData?.phone ||
                        profileData?.landline ||
                        rootData?.phone ||
                        rootData?.contact ||
                        ''
                });

                // Load Classes
                const classesSnap = await getDocs(query(collection(db, `schools/${schoolId}/classes`)));
                const clsList = classesSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
                clsList.sort((a, b) => getClassOrder(a.name || '') - getClassOrder(b.name || ''));
                setClasses(clsList);

                // Default to first class for instant snappy load (user can switch to ALL anytime)
                if (clsList.length > 0) {
                    setSelectedClassId(clsList[0].id);
                }
            } catch (err) {
                console.error('[StudentIdCards] Base load error:', err);
            } finally {
                setLoading(false);
            }
        };

        loadBaseData();
    }, [schoolId]);

    // 3. Fetch Students for selected class (or ALL classes)
    useEffect(() => {
        if (!schoolId || classes.length === 0) return;

        const loadStudents = async () => {
            setLoadingStudents(true);
            try {
                const targetClasses =
                    selectedClassId === 'ALL'
                        ? classes
                        : classes.filter((c) => c.id === selectedClassId);

                const allResults = await Promise.all(
                    targetClasses.map(async (cls) => {
                        const snap = await getDocs(
                            collection(db, `schools/${schoolId}/classes/${cls.id}/students`)
                        );
                        return snap.docs.map((d) => normalizeStudent(d.data(), d.id, cls));
                    })
                );

                const merged = allResults.flat().sort((a, b) => {
                    const clsDiff = getClassOrder(a.className) - getClassOrder(b.className);
                    if (clsDiff !== 0) return clsDiff;
                    return (a.name || '').localeCompare(b.name || '');
                });

                setStudents(merged);
                // Auto-select all loaded students for quick printing
                setSelectedIds(new Set(merged.map((s) => `${s.classId}_${s.id}`)));
            } catch (err) {
                console.error('[StudentIdCards] Student load error:', err);
            } finally {
                setLoadingStudents(false);
            }
        };

        loadStudents();
    }, [schoolId, classes, selectedClassId]);

    // Filtered students by search query
    const filteredStudents = useMemo(() => {
        const q = searchTerm.trim().toLowerCase();
        if (!q) return students;
        return students.filter(
            (s) =>
                (s.name || '').toLowerCase().includes(q) ||
                (s.fatherName || '').toLowerCase().includes(q) ||
                (s.rollNo || '').toLowerCase().includes(q) ||
                (s.className || '').toLowerCase().includes(q)
        );
    }, [students, searchTerm]);

    // Selected students ready to print
    const selectedStudents = useMemo(() => {
        return filteredStudents.filter((s) => selectedIds.has(`${s.classId}_${s.id}`));
    }, [filteredStudents, selectedIds]);

    const toggleStudent = (key) => {
        setSelectedIds((prev) => {
            const next = new Set(prev);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            return next;
        });
    };

    const selectAllFiltered = () => {
        setSelectedIds(new Set(filteredStudents.map((s) => `${s.classId}_${s.id}`)));
    };

    const clearSelection = () => {
        setSelectedIds(new Set());
    };

    // 4. Direct A4 Browser Print (Crisp Vector QR + Exact CR80 Card Size)
    const handleDirectPrint = async (targetList = selectedStudents) => {
        if (!targetList || targetList.length === 0) {
            showToast('Please select at least 1 student to print.');
            return;
        }

        try {
            setExportingPdf(true);
            setExportProgress(`Preparing ${targetList.length} card(s) for print...`);

            // Pre-generate crisp QR data URLs for all cards
            const qrMap = {};
            await Promise.all(
                targetList.map(async (st) => {
                    const payload = buildStudentQrPayload(schoolId, st.classId, st.id);
                    qrMap[`${st.classId}_${st.id}`] = await QRCodeLib.toDataURL(payload, {
                        width: 260,
                        margin: 1,
                        errorCorrectionLevel: 'M',
                        color: { dark: '#000000', light: '#ffffff' }
                    });
                })
            );

            const isPortrait = orientation === 'portrait';
            const cardsPerPage = isPortrait ? 9 : 8;
            const pages = [];
            for (let i = 0; i < targetList.length; i += cardsPerPage) {
                pages.push(targetList.slice(i, i + cardsPerPage));
            }

            const escapeHtml = (str) =>
                String(str || '')
                    .replace(/&/g, '&amp;')
                    .replace(/</g, '&lt;')
                    .replace(/>/g, '&gt;')
                    .replace(/"/g, '&quot;');

            const cardHtml = (st) => {
                const key = `${st.classId}_${st.id}`;
                const qrSrc = qrMap[key];
                const avatarSrc = st.photo || getStudentAvatar(st.name, st.gender);
                const clsLabel = st.section ? `${st.className} (${st.section})` : st.className;

                if (isPortrait) {
                    return `
                        <div class="id-card portrait ${showCutMarks ? 'cut-marks' : ''}">
                            <div class="p-header" style="background: linear-gradient(135deg, ${activeTheme.primary}, ${activeTheme.secondary});">
                                <div class="p-school-row">
                                    ${schoolProfile.logo ? `<img class="p-logo" src="${escapeHtml(schoolProfile.logo)}" />` : ''}
                                    <div class="p-school-info">
                                        <div class="p-school-name">${escapeHtml(schoolProfile.name)}</div>
                                        <div class="p-session">STUDENT ID • ${escapeHtml(sessionText)}</div>
                                    </div>
                                </div>
                            </div>
                            <div class="p-photo-wrap">
                                <img class="p-photo" src="${escapeHtml(avatarSrc)}" style="border-color: ${activeTheme.secondary};" />
                            </div>
                            <div class="p-name" style="color: ${activeTheme.primary};">${escapeHtml(st.name)}</div>
                            <div class="p-class-pill" style="background: ${activeTheme.light}; color: ${activeTheme.accent}; border-color: ${activeTheme.secondary}33;">
                                ${escapeHtml(clsLabel)} • Roll: ${escapeHtml(st.rollNo)}
                            </div>
                            <div class="p-meta">
                                <div><span>Father:</span> <strong>${escapeHtml(st.fatherName)}</strong></div>
                                <div><span>Contact:</span> <strong>${escapeHtml(st.phone)}</strong></div>
                            </div>
                            <div class="p-qr-box">
                                <img class="p-qr" src="${qrSrc}" />
                                <div class="p-qr-caption">SCAN AT SCHOOL GATE</div>
                            </div>
                        </div>
                    `;
                }

                // Landscape Card
                return `
                    <div class="id-card landscape ${showCutMarks ? 'cut-marks' : ''}">
                        <div class="l-header" style="background: linear-gradient(135deg, ${activeTheme.primary}, ${activeTheme.secondary});">
                            ${schoolProfile.logo ? `<img class="l-logo" src="${escapeHtml(schoolProfile.logo)}" />` : ''}
                            <div class="l-school-name">${escapeHtml(schoolProfile.name)}</div>
                            <div class="l-session">${escapeHtml(sessionText)}</div>
                        </div>
                        <div class="l-body">
                            <div class="l-left">
                                <div class="l-top-student">
                                    <img class="l-photo" src="${escapeHtml(avatarSrc)}" style="border-color: ${activeTheme.secondary};" />
                                    <div class="l-title-block">
                                        <div class="l-name" style="color: ${activeTheme.primary};">${escapeHtml(st.name)}</div>
                                        <div class="l-class-pill" style="background: ${activeTheme.light}; color: ${activeTheme.accent};">
                                            ${escapeHtml(clsLabel)}
                                        </div>
                                    </div>
                                </div>
                                <div class="l-meta">
                                    <div><span>Roll No:</span> <strong>${escapeHtml(st.rollNo)}</strong></div>
                                    <div><span>Father:</span> <strong>${escapeHtml(st.fatherName)}</strong></div>
                                    <div><span>Contact:</span> <strong>${escapeHtml(st.phone)}</strong></div>
                                </div>
                            </div>
                            <div class="l-right">
                                <img class="l-qr" src="${qrSrc}" />
                                <div class="l-qr-caption">GATE PASS</div>
                            </div>
                        </div>
                    </div>
                `;
            };

            const pagesHtml = pages
                .map(
                    (pg) => `
                <div class="a4-page">
                    <div class="grid ${isPortrait ? 'grid-portrait' : 'grid-landscape'}">
                        ${pg.map(cardHtml).join('')}
                    </div>
                </div>
            `
                )
                .join('');

            const printWindow = window.open('', '_blank', 'width=1024,height=768');
            if (!printWindow) {
                showToast('Popup blocked! Please allow popups or use Download PDF.');
                return;
            }

            printWindow.document.write(`
                <!DOCTYPE html>
                <html>
                <head>
                    <title>Student ID Cards - ${escapeHtml(schoolProfile.name)}</title>
                    <style>
                        @page { size: A4 portrait; margin: 8mm; }
                        * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
                        body { margin: 0; padding: 0; font-family: 'Segoe UI', Arial, sans-serif; background: #e2e8f0; }
                        .a4-page {
                            width: 194mm;
                            min-height: 281mm;
                            margin: 8mm auto;
                            background: #ffffff;
                            padding: 4mm;
                            page-break-after: always;
                            display: flex;
                            align-items: flex-start;
                            justify-content: center;
                        }
                        .a4-page:last-child { page-break-after: auto; }
                        .grid { display: grid; gap: 5mm; justify-content: center; align-content: start; }
                        .grid-portrait { grid-template-columns: repeat(3, 54mm); }
                        .grid-landscape { grid-template-columns: repeat(2, 85.6mm); }

                        .id-card {
                            background: #ffffff;
                            border-radius: 3mm;
                            overflow: hidden;
                            border: 0.35mm solid #cbd5e1;
                            position: relative;
                            display: flex;
                            flex-direction: column;
                        }
                        .id-card.cut-marks {
                            outline: 0.25mm dashed #94a3b8;
                            outline-offset: 1.2mm;
                        }
                        .id-card.portrait { width: 54mm; height: 85.6mm; align-items: center; text-align: center; }
                        .id-card.landscape { width: 85.6mm; height: 54mm; }

                        /* Portrait Card */
                        .p-header { width: 100%; padding: 2.5mm 2.5mm 6mm 2.5mm; color: #fff; }
                        .p-school-row { display: flex; align-items: center; justify-content: center; gap: 1.8mm; }
                        .p-logo { width: 6.5mm; height: 6.5mm; border-radius: 50%; object-fit: cover; background: #fff; padding: 0.4mm; flex-shrink: 0; }
                        .p-school-info { text-align: left; overflow: hidden; }
                        .p-school-name { font-size: 7.2pt; font-weight: 800; line-height: 1.15; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 39mm; }
                        .p-session { font-size: 5.5pt; opacity: 0.9; font-weight: 600; letter-spacing: 0.3px; }
                        .p-photo-wrap { margin-top: -5mm; z-index: 2; }
                        .p-photo { width: 17mm; height: 17mm; border-radius: 50%; object-fit: cover; border: 0.8mm solid #2563eb; background: #fff; box-shadow: 0 1mm 2mm rgba(0,0,0,0.12); }
                        .p-name { font-size: 9pt; font-weight: 800; margin: 1mm 2mm 0.5mm 2mm; line-height: 1.15; max-width: 50mm; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
                        .p-class-pill { font-size: 6.2pt; font-weight: 700; padding: 0.6mm 2.5mm; border-radius: 10mm; border: 0.2mm solid transparent; margin-bottom: 1.5mm; }
                        .p-meta { width: 100%; padding: 0 3mm; font-size: 6.2pt; color: #334155; text-align: left; line-height: 1.35; }
                        .p-meta div { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
                        .p-meta span { color: #64748b; }
                        .p-qr-box { margin-top: auto; padding-bottom: 2mm; display: flex; flex-direction: column; align-items: center; }
                        .p-qr { width: 22mm; height: 22mm; display: block; border: 0.3mm solid #e2e8f0; border-radius: 1.5mm; padding: 0.8mm; background: #fff; }
                        .p-qr-caption { font-size: 5pt; font-weight: 800; letter-spacing: 0.6px; color: #475569; margin-top: 0.8mm; }

                        /* Landscape Card */
                        .l-header { width: 100%; height: 11mm; padding: 0 3mm; display: flex; align-items: center; gap: 2mm; color: #fff; }
                        .l-logo { width: 7mm; height: 7mm; border-radius: 50%; object-fit: cover; background: #fff; padding: 0.4mm; flex-shrink: 0; }
                        .l-school-name { font-size: 8pt; font-weight: 800; flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
                        .l-session { font-size: 6pt; font-weight: 700; background: rgba(255,255,255,0.2); padding: 0.6mm 1.8mm; border-radius: 2mm; }
                        .l-body { flex: 1; display: flex; padding: 2.5mm 3mm; gap: 2.5mm; align-items: center; }
                        .l-left { flex: 1; display: flex; flex-direction: column; gap: 1.8mm; overflow: hidden; }
                        .l-top-student { display: flex; align-items: center; gap: 2.2mm; }
                        .l-photo { width: 15mm; height: 15mm; border-radius: 2.5mm; object-fit: cover; border: 0.6mm solid #2563eb; background: #fff; flex-shrink: 0; }
                        .l-title-block { overflow: hidden; }
                        .l-name { font-size: 9pt; font-weight: 800; line-height: 1.15; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
                        .l-class-pill { display: inline-block; font-size: 6.2pt; font-weight: 700; padding: 0.5mm 2mm; border-radius: 2mm; margin-top: 0.8mm; }
                        .l-meta { font-size: 6.6pt; color: #334155; line-height: 1.4; }
                        .l-meta div { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
                        .l-meta span { color: #64748b; }
                        .l-right { width: 25mm; display: flex; flex-direction: column; align-items: center; justify-content: center; border-left: 0.25mm dashed #cbd5e1; padding-left: 2mm; }
                        .l-qr { width: 22mm; height: 22mm; display: block; }
                        .l-qr-caption { font-size: 5.5pt; font-weight: 800; letter-spacing: 0.5px; color: #475569; margin-top: 0.8mm; }

                        @media print {
                            body { background: #fff; }
                            .a4-page { margin: 0; padding: 0; min-height: auto; }
                        }
                    </style>
                </head>
                <body>
                    ${pagesHtml}
                    <script>
                        window.onload = function() {
                            setTimeout(function() { window.print(); }, 450);
                        };
                    </script>
                </body>
                </html>
            `);
            printWindow.document.close();
        } catch (err) {
            console.error('[StudentIdCards] Print error:', err);
            showToast('Failed to prepare print view.');
        } finally {
            setExportingPdf(false);
            setExportProgress('');
        }
    };

    // 5. High-Resolution Vector A4 PDF Export (jsPDF — Ready for PVC Card Printers)
    const handleDownloadPdf = async (targetList = selectedStudents) => {
        if (!targetList || targetList.length === 0) {
            showToast('Please select at least 1 student to download PDF.');
            return;
        }

        try {
            setExportingPdf(true);
            setExportProgress('Loading school logo & generating QR codes...');

            const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
            const isPortrait = orientation === 'portrait';
            const cardW = isPortrait ? 54 : 85.6;
            const cardH = isPortrait ? 85.6 : 54;
            const cols = isPortrait ? 3 : 2;
            const rows = isPortrait ? 3 : 4;
            const cardsPerPage = cols * rows;

            const gapX = isPortrait ? 8 : 10;
            const gapY = isPortrait ? 8 : 10;
            const totalW = cols * cardW + (cols - 1) * gapX;
            const totalH = rows * cardH + (rows - 1) * gapY;
            const startX = (210 - totalW) / 2;
            const startY = (297 - totalH) / 2;

            const primaryRgb = hexToRgb(activeTheme.primary);
            const secondaryRgb = hexToRgb(activeTheme.secondary);
            const lightRgb = hexToRgb(activeTheme.light);

            const logoBase64 = schoolProfile.logo
                ? await fetchImageAsBase64(schoolProfile.logo)
                : null;

            for (let i = 0; i < targetList.length; i++) {
                const st = targetList[i];
                setExportProgress(`Building card ${i + 1} of ${targetList.length}...`);

                const pageIndex = Math.floor(i / cardsPerPage);
                const posInPage = i % cardsPerPage;
                if (pageIndex > 0 && posInPage === 0) {
                    pdf.addPage();
                }

                const col = posInPage % cols;
                const row = Math.floor(posInPage / cols);
                const x = startX + col * (cardW + gapX);
                const y = startY + row * (cardH + gapY);

                // Optional Cut Marks
                if (showCutMarks) {
                    pdf.setDrawColor(180, 190, 205);
                    pdf.setLineWidth(0.2);
                    pdf.setLineDashPattern([1.5, 1.5], 0);
                    pdf.rect(x - 1.5, y - 1.5, cardW + 3, cardH + 3);
                    pdf.setLineDashPattern([], 0);
                }

                // Card Base
                pdf.setFillColor(255, 255, 255);
                pdf.setDrawColor(203, 213, 225);
                pdf.setLineWidth(0.35);
                pdf.roundedRect(x, y, cardW, cardH, 2.5, 2.5, 'FD');

                // QR Data URL
                const qrDataUrl = await QRCodeLib.toDataURL(
                    buildStudentQrPayload(schoolId, st.classId, st.id),
                    { width: 300, margin: 1, errorCorrectionLevel: 'M' }
                );

                // Student Photo Base64
                const photoBase64 = st.photo ? await fetchImageAsBase64(st.photo) : null;
                const clsLabel = st.section ? `${st.className} (${st.section})` : st.className;

                if (isPortrait) {
                    // Header banner
                    pdf.setFillColor(...primaryRgb);
                    pdf.roundedRect(x, y, cardW, 17, 2.5, 2.5, 'F');
                    pdf.rect(x, y + 12, cardW, 5, 'F');

                    if (logoBase64) {
                        try {
                            pdf.addImage(logoBase64, 'PNG', x + 3, y + 2.5, 7, 7);
                        } catch (e) {}
                    }

                    pdf.setTextColor(255, 255, 255);
                    pdf.setFont('helvetica', 'bold');
                    pdf.setFontSize(7.5);
                    const nameX = logoBase64 ? x + 11.5 : x + cardW / 2;
                    pdf.text(
                        (schoolProfile.name || '').slice(0, 26),
                        nameX,
                        y + 5.8,
                        { align: logoBase64 ? 'left' : 'center' }
                    );
                    pdf.setFont('helvetica', 'normal');
                    pdf.setFontSize(5.5);
                    pdf.text(`STUDENT ID • ${sessionText}`, nameX, y + 9.2, {
                        align: logoBase64 ? 'left' : 'center'
                    });

                    // Photo frame
                    const photoSize = 17;
                    const photoX = x + (cardW - photoSize) / 2;
                    const photoY = y + 12.5;
                    pdf.setFillColor(241, 245, 249);
                    pdf.setDrawColor(...secondaryRgb);
                    pdf.setLineWidth(0.7);
                    pdf.roundedRect(photoX, photoY, photoSize, photoSize, 2, 2, 'FD');

                    if (photoBase64) {
                        try {
                            pdf.addImage(photoBase64, 'JPEG', photoX + 0.4, photoY + 0.4, photoSize - 0.8, photoSize - 0.8);
                        } catch (e) {}
                    } else {
                        pdf.setTextColor(...primaryRgb);
                        pdf.setFont('helvetica', 'bold');
                        pdf.setFontSize(12);
                        pdf.text((st.name || 'S')[0].toUpperCase(), x + cardW / 2, photoY + 10.5, {
                            align: 'center'
                        });
                    }

                    // Student Name
                    pdf.setTextColor(...primaryRgb);
                    pdf.setFont('helvetica', 'bold');
                    pdf.setFontSize(9);
                    pdf.text((st.name || '').slice(0, 24), x + cardW / 2, y + 34.5, { align: 'center' });

                    // Class & Roll Pill
                    pdf.setFillColor(...lightRgb);
                    pdf.roundedRect(x + 5, y + 36.5, cardW - 10, 5.2, 2.5, 2.5, 'F');
                    pdf.setTextColor(...secondaryRgb);
                    pdf.setFont('helvetica', 'bold');
                    pdf.setFontSize(6.5);
                    pdf.text(`${clsLabel} • Roll: ${st.rollNo}`.slice(0, 30), x + cardW / 2, y + 40, {
                        align: 'center'
                    });

                    // Father & Contact
                    pdf.setTextColor(71, 85, 105);
                    pdf.setFont('helvetica', 'normal');
                    pdf.setFontSize(6.3);
                    pdf.text(`Father: ${(st.fatherName || '—').slice(0, 24)}`, x + 4, y + 46.5);
                    pdf.text(`Contact: ${(st.phone || '—').slice(0, 22)}`, x + 4, y + 50.5);

                    // Crisp Front QR Code
                    const qrSize = 25;
                    const qrX = x + (cardW - qrSize) / 2;
                    const qrY = y + 54;
                    pdf.setDrawColor(226, 232, 240);
                    pdf.setLineWidth(0.3);
                    pdf.roundedRect(qrX - 1, qrY - 1, qrSize + 2, qrSize + 2, 1.5, 1.5, 'S');
                    pdf.addImage(qrDataUrl, 'PNG', qrX, qrY, qrSize, qrSize);

                    pdf.setTextColor(100, 116, 139);
                    pdf.setFont('helvetica', 'bold');
                    pdf.setFontSize(5.2);
                    pdf.text('SCAN AT SCHOOL GATE', x + cardW / 2, y + 83, { align: 'center' });
                } else {
                    // Landscape Header
                    pdf.setFillColor(...primaryRgb);
                    pdf.roundedRect(x, y, cardW, 11.5, 2.5, 2.5, 'F');
                    pdf.rect(x, y + 8, cardW, 3.5, 'F');

                    if (logoBase64) {
                        try {
                            pdf.addImage(logoBase64, 'PNG', x + 2.5, y + 2, 7.2, 7.2);
                        } catch (e) {}
                    }

                    pdf.setTextColor(255, 255, 255);
                    pdf.setFont('helvetica', 'bold');
                    pdf.setFontSize(8.2);
                    pdf.text(
                        (schoolProfile.name || '').slice(0, 34),
                        logoBase64 ? x + 11.5 : x + 4,
                        y + 7
                    );
                    pdf.setFontSize(6);
                    pdf.text(sessionText, x + cardW - 3, y + 7, { align: 'right' });

                    // Left: Photo + Info
                    const photoSize = 16;
                    const photoX = x + 3.5;
                    const photoY = y + 14.5;
                    pdf.setFillColor(241, 245, 249);
                    pdf.setDrawColor(...secondaryRgb);
                    pdf.setLineWidth(0.6);
                    pdf.roundedRect(photoX, photoY, photoSize, photoSize, 2, 2, 'FD');

                    if (photoBase64) {
                        try {
                            pdf.addImage(photoBase64, 'JPEG', photoX + 0.4, photoY + 0.4, photoSize - 0.8, photoSize - 0.8);
                        } catch (e) {}
                    } else {
                        pdf.setTextColor(...primaryRgb);
                        pdf.setFont('helvetica', 'bold');
                        pdf.setFontSize(12);
                        pdf.text((st.name || 'S')[0].toUpperCase(), photoX + photoSize / 2, photoY + 10, {
                            align: 'center'
                        });
                    }

                    pdf.setTextColor(...primaryRgb);
                    pdf.setFont('helvetica', 'bold');
                    pdf.setFontSize(9);
                    pdf.text((st.name || '').slice(0, 20), x + 21.5, y + 19.5);

                    pdf.setFillColor(...lightRgb);
                    pdf.roundedRect(x + 21.5, y + 21.5, 34, 5, 1.5, 1.5, 'F');
                    pdf.setTextColor(...secondaryRgb);
                    pdf.setFontSize(6.5);
                    pdf.text(clsLabel.slice(0, 22), x + 23, y + 25);

                    pdf.setTextColor(71, 85, 105);
                    pdf.setFont('helvetica', 'normal');
                    pdf.setFontSize(6.8);
                    pdf.text(`Roll No: ${st.rollNo}`, x + 3.5, y + 36);
                    pdf.text(`Father: ${(st.fatherName || '—').slice(0, 26)}`, x + 3.5, y + 41);
                    pdf.text(`Contact: ${(st.phone || '—').slice(0, 24)}`, x + 3.5, y + 46);

                    // Divider
                    pdf.setDrawColor(203, 213, 225);
                    pdf.setLineWidth(0.25);
                    pdf.setLineDashPattern([1, 1], 0);
                    pdf.line(x + 58, y + 14, x + 58, y + 51);
                    pdf.setLineDashPattern([], 0);

                    // Right: Crisp Front QR Code
                    const qrSize = 23;
                    const qrX = x + 60.5;
                    const qrY = y + 16;
                    pdf.addImage(qrDataUrl, 'PNG', qrX, qrY, qrSize, qrSize);

                    pdf.setTextColor(100, 116, 139);
                    pdf.setFont('helvetica', 'bold');
                    pdf.setFontSize(5.5);
                    pdf.text('GATE PASS', qrX + qrSize / 2, y + 43.5, { align: 'center' });
                }
            }

            const clsNameSlug =
                selectedClassId === 'ALL'
                    ? 'All_Classes'
                    : (classes.find((c) => c.id === selectedClassId)?.name || 'Class').replace(/\s+/g, '_');

            pdf.save(`Student_ID_Cards_${clsNameSlug}_${orientation}.pdf`);
            showToast(`Downloaded PDF with ${targetList.length} Student ID Card(s)!`);
        } catch (err) {
            console.error('[StudentIdCards] PDF Export Error:', err);
            showToast('PDF generation failed. Please try Direct Print.');
        } finally {
            setExportingPdf(false);
            setExportProgress('');
        }
    };

    if (loading) {
        return (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '65vh', gap: '1rem' }}>
                <Loader2 size={38} className="animate-spin" color="#4f46e5" />
                <p style={{ color: '#64748b', fontWeight: 600 }}>Loading Student ID Card Studio...</p>
            </div>
        );
    }

    return (
        <div style={{ padding: '1.5rem 2rem', maxWidth: '1480px', margin: '0 auto', fontFamily: "'Inter', 'Segoe UI', sans-serif" }}>
            {/* Toast Banner */}
            {toastMsg && (
                <div style={{
                    position: 'fixed', top: '1.25rem', right: '1.5rem', zIndex: 9999,
                    background: '#0f172a', color: '#fff', padding: '0.85rem 1.25rem',
                    borderRadius: '12px', boxShadow: '0 10px 25px rgba(15,23,42,0.28)',
                    display: 'flex', alignItems: 'center', gap: '0.6rem', fontSize: '0.9rem', fontWeight: 600
                }}>
                    <CheckCircle2 size={18} color="#34d399" />
                    {toastMsg}
                </div>
            )}

            {/* Page Header */}
            <div style={{
                display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between',
                gap: '1rem', marginBottom: '1.5rem',
                background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 60%, #312e81 100%)',
                padding: '1.5rem 1.75rem', borderRadius: '18px', color: '#fff',
                boxShadow: '0 10px 30px rgba(15, 23, 42, 0.16)'
            }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                    <div style={{
                        width: '52px', height: '52px', borderRadius: '14px',
                        background: 'rgba(99, 102, 241, 0.25)', border: '1px solid rgba(129, 140, 248, 0.4)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center'
                    }}>
                        <QrCode size={28} color="#a5b4fc" />
                    </div>
                    <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                            <h1 style={{ margin: 0, fontSize: '1.45rem', fontWeight: 800, letterSpacing: '-0.02em' }}>
                                Student ID Cards & Gate QR Studio
                            </h1>
                            <span style={{
                                fontSize: '0.68rem', fontWeight: 800, padding: '0.2rem 0.55rem',
                                borderRadius: '999px', background: '#10b981', color: '#fff', letterSpacing: '0.04em'
                            }}>
                                FRONT QR
                            </span>
                        </div>
                        <p style={{ margin: '0.25rem 0 0 0', fontSize: '0.88rem', color: '#cbd5e1' }}>
                            Generate standard CR80 student ID cards with fast-scanning Gate Attendance QR codes.
                        </p>
                    </div>
                </div>

                {/* Primary Action Buttons */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                    <button
                        onClick={() => handleDirectPrint(selectedStudents)}
                        disabled={exportingPdf || selectedStudents.length === 0}
                        style={{
                            display: 'inline-flex', alignItems: 'center', gap: '0.5rem',
                            padding: '0.72rem 1.2rem', borderRadius: '11px', border: '1px solid rgba(255,255,255,0.22)',
                            background: 'rgba(255,255,255,0.12)', color: '#fff', fontWeight: 700, fontSize: '0.88rem',
                            cursor: selectedStudents.length === 0 ? 'not-allowed' : 'pointer',
                            opacity: selectedStudents.length === 0 ? 0.5 : 1
                        }}
                    >
                        <Printer size={17} />
                        Print A4 Sheet ({selectedStudents.length})
                    </button>

                    <button
                        onClick={() => handleDownloadPdf(selectedStudents)}
                        disabled={exportingPdf || selectedStudents.length === 0}
                        style={{
                            display: 'inline-flex', alignItems: 'center', gap: '0.5rem',
                            padding: '0.72rem 1.3rem', borderRadius: '11px', border: 'none',
                            background: 'linear-gradient(135deg, #4f46e5, #6366f1)', color: '#fff',
                            fontWeight: 700, fontSize: '0.88rem',
                            boxShadow: '0 4px 14px rgba(99, 102, 241, 0.45)',
                            cursor: selectedStudents.length === 0 ? 'not-allowed' : 'pointer',
                            opacity: selectedStudents.length === 0 ? 0.5 : 1
                        }}
                    >
                        {exportingPdf ? <Loader2 size={17} className="animate-spin" /> : <Download size={17} />}
                        {exportingPdf ? (exportProgress || 'Generating...') : `Download PDF (${selectedStudents.length})`}
                    </button>
                </div>
            </div>

            {/* Control & Customization Bar */}
            <div style={{
                background: '#ffffff', borderRadius: '16px', padding: '1.25rem',
                border: '1px solid #e2e8f0', boxShadow: '0 2px 10px rgba(15,23,42,0.04)',
                marginBottom: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem'
            }}>
                {/* Row 1: Class, Search, Selection */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.85rem', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: '220px' }}>
                        <GraduationCap size={18} color="#4f46e5" />
                        <select
                            value={selectedClassId}
                            onChange={(e) => setSelectedClassId(e.target.value)}
                            style={{
                                flex: 1, padding: '0.6rem 0.85rem', borderRadius: '10px',
                                border: '1px solid #cbd5e1', fontWeight: 600, fontSize: '0.88rem',
                                color: '#0f172a', background: '#f8fafc', outline: 'none'
                            }}
                        >
                            <option value="ALL">All Classes ({classes.length})</option>
                            {classes.map((cls) => (
                                <option key={cls.id} value={cls.id}>
                                    {cls.name} {cls.section ? `(${cls.section})` : ''}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div style={{ position: 'relative', flex: '1 1 240px' }}>
                        <Search size={16} color="#94a3b8" style={{ position: 'absolute', left: '0.85rem', top: '50%', transform: 'translateY(-50%)' }} />
                        <input
                            type="text"
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            placeholder="Search student name, father name, or roll no..."
                            style={{
                                width: '100%', padding: '0.6rem 0.9rem 0.6rem 2.4rem',
                                borderRadius: '10px', border: '1px solid #cbd5e1',
                                fontSize: '0.88rem', color: '#0f172a', outline: 'none'
                            }}
                        />
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <button
                            onClick={selectAllFiltered}
                            style={{
                                display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
                                padding: '0.55rem 0.9rem', borderRadius: '9px',
                                border: '1px solid #cbd5e1', background: '#f8fafc',
                                color: '#334155', fontSize: '0.82rem', fontWeight: 600, cursor: 'pointer'
                            }}
                        >
                            <CheckSquare size={15} color="#4f46e5" />
                            Select All ({filteredStudents.length})
                        </button>
                        <button
                            onClick={clearSelection}
                            style={{
                                display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
                                padding: '0.55rem 0.9rem', borderRadius: '9px',
                                border: '1px solid #e2e8f0', background: '#fff',
                                color: '#64748b', fontSize: '0.82rem', fontWeight: 600, cursor: 'pointer'
                            }}
                        >
                            <Square size={15} />
                            Clear
                        </button>
                    </div>
                </div>

                {/* Row 2: Design Options */}
                <div style={{
                    display: 'flex', flexWrap: 'wrap', gap: '1.25rem', alignItems: 'center',
                    paddingTop: '0.9rem', borderTop: '1px dashed #e2e8f0'
                }}>
                    {/* Orientation Toggle */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <LayoutTemplate size={16} color="#64748b" />
                        <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#475569' }}>Layout:</span>
                        <div style={{ display: 'inline-flex', background: '#f1f5f9', padding: '3px', borderRadius: '9px' }}>
                            {[
                                { id: 'portrait', label: 'Vertical (9/A4)' },
                                { id: 'landscape', label: 'Horizontal (8/A4)' }
                            ].map((opt) => (
                                <button
                                    key={opt.id}
                                    onClick={() => setOrientation(opt.id)}
                                    style={{
                                        padding: '0.38rem 0.75rem', borderRadius: '7px', border: 'none',
                                        fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer',
                                        background: orientation === opt.id ? '#4f46e5' : 'transparent',
                                        color: orientation === opt.id ? '#fff' : '#475569',
                                        transition: 'all 0.15s ease'
                                    }}
                                >
                                    {opt.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Theme Color Picker */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <Palette size={16} color="#64748b" />
                        <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#475569' }}>Color:</span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                            {THEME_PRESETS.map((preset) => (
                                <button
                                    key={preset.id}
                                    title={preset.name}
                                    onClick={() => setThemeId(preset.id)}
                                    style={{
                                        width: '24px', height: '24px', borderRadius: '50%',
                                        background: preset.primary, border: themeId === preset.id ? '2.5px solid #0f172a' : '2px solid #fff',
                                        boxShadow: themeId === preset.id ? '0 0 0 2px #818cf8' : '0 1px 3px rgba(0,0,0,0.2)',
                                        cursor: 'pointer'
                                    }}
                                />
                            ))}
                        </div>
                    </div>

                    {/* Session Text */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                        <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#475569' }}>Session:</span>
                        <input
                            type="text"
                            value={sessionText}
                            onChange={(e) => setSessionText(e.target.value)}
                            style={{
                                width: '98px', padding: '0.38rem 0.6rem', borderRadius: '8px',
                                border: '1px solid #cbd5e1', fontSize: '0.82rem', fontWeight: 600,
                                color: '#0f172a', textAlign: 'center'
                            }}
                        />
                    </div>

                    {/* Cut Marks Toggle */}
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 600, color: '#475569' }}>
                        <input
                            type="checkbox"
                            checked={showCutMarks}
                            onChange={(e) => setShowCutMarks(e.target.checked)}
                            style={{ accentColor: '#4f46e5', width: '15px', height: '15px' }}
                        />
                        <Scissors size={14} />
                        Cutting Lines
                    </label>
                </div>
            </div>

            {/* Cards Preview Grid */}
            {loadingStudents ? (
                <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '4rem', gap: '0.75rem', color: '#64748b' }}>
                    <Loader2 size={24} className="animate-spin" color="#4f46e5" />
                    <span style={{ fontWeight: 600 }}>Loading students...</span>
                </div>
            ) : filteredStudents.length === 0 ? (
                <div style={{
                    background: '#fff', borderRadius: '16px', padding: '4rem 2rem',
                    textAlign: 'center', border: '1px dashed #cbd5e1', color: '#64748b'
                }}>
                    <Users size={40} color="#94a3b8" style={{ marginBottom: '0.75rem' }} />
                    <h3 style={{ margin: '0 0 0.35rem 0', color: '#0f172a' }}>No Students Found</h3>
                    <p style={{ margin: 0, fontSize: '0.9rem' }}>Select a different class or clear your search filter.</p>
                </div>
            ) : (
                <div style={{
                    display: 'grid',
                    gridTemplateColumns:
                        orientation === 'portrait'
                            ? 'repeat(auto-fill, minmax(230px, 1fr))'
                            : 'repeat(auto-fill, minmax(345px, 1fr))',
                    gap: '1.35rem'
                }}>
                    {filteredStudents.map((st) => {
                        const key = `${st.classId}_${st.id}`;
                        const isSelected = selectedIds.has(key);
                        const qrPayload = buildStudentQrPayload(schoolId, st.classId, st.id);
                        const clsLabel = st.section ? `${st.className} (${st.section})` : st.className;

                        return (
                            <div
                                key={key}
                                style={{
                                    display: 'flex', flexDirection: 'column', alignItems: 'center',
                                    gap: '0.55rem', padding: '0.85rem', borderRadius: '16px',
                                    background: isSelected ? '#eef2ff' : '#f8fafc',
                                    border: isSelected ? '2px solid #6366f1' : '1px solid #e2e8f0',
                                    transition: 'all 0.15s ease'
                                }}
                            >
                                {/* Card Top Action Strip */}
                                <div style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                    <button
                                        onClick={() => toggleStudent(key)}
                                        style={{
                                            display: 'inline-flex', alignItems: 'center', gap: '0.35rem',
                                            background: 'transparent', border: 'none', cursor: 'pointer',
                                            color: isSelected ? '#4338ca' : '#64748b', fontWeight: 700, fontSize: '0.78rem'
                                        }}
                                    >
                                        {isSelected ? <CheckSquare size={16} color="#4f46e5" /> : <Square size={16} />}
                                        {isSelected ? 'Selected' : 'Select'}
                                    </button>
                                    <button
                                        onClick={() => handleDirectPrint([st])}
                                        title="Print Only This Card"
                                        style={{
                                            display: 'inline-flex', alignItems: 'center', gap: '0.3rem',
                                            padding: '0.25rem 0.55rem', borderRadius: '7px',
                                            border: '1px solid #cbd5e1', background: '#fff',
                                            color: '#334155', fontSize: '0.73rem', fontWeight: 600, cursor: 'pointer'
                                        }}
                                    >
                                        <Printer size={13} />
                                        Print 1
                                    </button>
                                </div>

                                {/* Actual Live ID Card Preview */}
                                {orientation === 'portrait' ? (
                                    <div
                                        onClick={() => toggleStudent(key)}
                                        style={{
                                            width: '205px', height: '325px', background: '#fff',
                                            borderRadius: '12px', overflow: 'hidden', cursor: 'pointer',
                                            border: '1px solid #cbd5e1',
                                            boxShadow: '0 8px 20px rgba(15, 23, 42, 0.10)',
                                            display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center'
                                        }}
                                    >
                                        {/* Header */}
                                        <div style={{
                                            width: '100%', padding: '10px 10px 24px 10px',
                                            background: `linear-gradient(135deg, ${activeTheme.primary}, ${activeTheme.secondary})`,
                                            color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '7px'
                                        }}>
                                            {schoolProfile.logo && (
                                                <img
                                                    src={schoolProfile.logo}
                                                    alt="Logo"
                                                    style={{ width: '26px', height: '26px', borderRadius: '50%', objectFit: 'cover', background: '#fff', padding: '1.5px', flexShrink: 0 }}
                                                />
                                            )}
                                            <div style={{ textAlign: 'left', overflow: 'hidden' }}>
                                                <div style={{ fontSize: '10.5px', fontWeight: 800, lineHeight: 1.15, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '148px' }}>
                                                    {schoolProfile.name}
                                                </div>
                                                <div style={{ fontSize: '8px', opacity: 0.9, fontWeight: 600 }}>
                                                    STUDENT ID • {sessionText}
                                                </div>
                                            </div>
                                        </div>

                                        {/* Student Photo */}
                                        <div style={{ marginTop: '-19px', zIndex: 2 }}>
                                            <CachedImage
                                                src={st.photo || getStudentAvatar(st.name, st.gender)}
                                                fallbackSrc={getStudentAvatar(st.name, st.gender)}
                                                alt={st.name}
                                                style={{
                                                    width: '64px', height: '64px', borderRadius: '50%',
                                                    objectFit: 'cover', border: `3px solid ${activeTheme.secondary}`,
                                                    background: '#fff', boxShadow: '0 4px 10px rgba(0,0,0,0.12)'
                                                }}
                                            />
                                        </div>

                                        {/* Student Name & Class */}
                                        <div style={{
                                            fontSize: '13px', fontWeight: 800, color: activeTheme.primary,
                                            marginTop: '5px', padding: '0 8px', width: '100%',
                                            whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis'
                                        }}>
                                            {st.name}
                                        </div>
                                        <div style={{
                                            fontSize: '9.5px', fontWeight: 700, padding: '2px 9px',
                                            borderRadius: '999px', marginTop: '3px',
                                            background: activeTheme.light, color: activeTheme.accent
                                        }}>
                                            {clsLabel} • Roll: {st.rollNo}
                                        </div>

                                        {/* Meta */}
                                        <div style={{ width: '100%', padding: '7px 12px 4px 12px', fontSize: '9.5px', color: '#334155', textAlign: 'left', lineHeight: 1.4 }}>
                                            <div style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                                <span style={{ color: '#64748b' }}>Father: </span>
                                                <strong>{st.fatherName}</strong>
                                            </div>
                                            <div style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                                <span style={{ color: '#64748b' }}>Contact: </span>
                                                <strong>{st.phone}</strong>
                                            </div>
                                        </div>

                                        {/* Front QR Code */}
                                        <div style={{ marginTop: 'auto', paddingBottom: '8px', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                                            <div style={{ padding: '4px', background: '#fff', border: '1px solid #e2e8f0', borderRadius: '6px' }}>
                                                <QRCodeSVG value={qrPayload} size={78} level="M" />
                                            </div>
                                            <span style={{ fontSize: '7.5px', fontWeight: 800, letterSpacing: '0.07em', color: '#475569', marginTop: '3px' }}>
                                                SCAN AT SCHOOL GATE
                                            </span>
                                        </div>
                                    </div>
                                ) : (
                                    /* Landscape Preview Card */
                                    <div
                                        onClick={() => toggleStudent(key)}
                                        style={{
                                            width: '322px', height: '204px', background: '#fff',
                                            borderRadius: '12px', overflow: 'hidden', cursor: 'pointer',
                                            border: '1px solid #cbd5e1',
                                            boxShadow: '0 8px 20px rgba(15, 23, 42, 0.10)',
                                            display: 'flex', flexDirection: 'column'
                                        }}
                                    >
                                        {/* Header */}
                                        <div style={{
                                            height: '42px', padding: '0 12px',
                                            background: `linear-gradient(135deg, ${activeTheme.primary}, ${activeTheme.secondary})`,
                                            color: '#fff', display: 'flex', alignItems: 'center', gap: '8px'
                                        }}>
                                            {schoolProfile.logo && (
                                                <img
                                                    src={schoolProfile.logo}
                                                    alt="Logo"
                                                    style={{ width: '26px', height: '26px', borderRadius: '50%', objectFit: 'cover', background: '#fff', padding: '1.5px', flexShrink: 0 }}
                                                />
                                            )}
                                            <div style={{ flex: 1, fontSize: '11.5px', fontWeight: 800, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                                {schoolProfile.name}
                                            </div>
                                            <span style={{ fontSize: '8.5px', fontWeight: 700, background: 'rgba(255,255,255,0.2)', padding: '2px 7px', borderRadius: '6px' }}>
                                                {sessionText}
                                            </span>
                                        </div>

                                        {/* Body */}
                                        <div style={{ flex: 1, display: 'flex', padding: '10px 12px', gap: '10px', alignItems: 'center' }}>
                                            {/* Left Details */}
                                            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '7px', overflow: 'hidden' }}>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                    <CachedImage
                                                        src={st.photo || getStudentAvatar(st.name, st.gender)}
                                                        fallbackSrc={getStudentAvatar(st.name, st.gender)}
                                                        alt={st.name}
                                                        style={{
                                                            width: '54px', height: '54px', borderRadius: '10px',
                                                            objectFit: 'cover', border: `2px solid ${activeTheme.secondary}`,
                                                            background: '#fff', flexShrink: 0
                                                        }}
                                                    />
                                                    <div style={{ overflow: 'hidden' }}>
                                                        <div style={{ fontSize: '13px', fontWeight: 800, color: activeTheme.primary, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                                            {st.name}
                                                        </div>
                                                        <div style={{
                                                            display: 'inline-block', fontSize: '9.5px', fontWeight: 700,
                                                            padding: '2px 7px', borderRadius: '6px', marginTop: '3px',
                                                            background: activeTheme.light, color: activeTheme.accent
                                                        }}>
                                                            {clsLabel}
                                                        </div>
                                                    </div>
                                                </div>

                                                <div style={{ fontSize: '10px', color: '#334155', lineHeight: 1.45 }}>
                                                    <div style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                                        <span style={{ color: '#64748b' }}>Roll No: </span><strong>{st.rollNo}</strong>
                                                    </div>
                                                    <div style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                                        <span style={{ color: '#64748b' }}>Father: </span><strong>{st.fatherName}</strong>
                                                    </div>
                                                    <div style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                                        <span style={{ color: '#64748b' }}>Contact: </span><strong>{st.phone}</strong>
                                                    </div>
                                                </div>
                                            </div>

                                            {/* Right Front QR */}
                                            <div style={{
                                                width: '94px', borderLeft: '1px dashed #cbd5e1', paddingLeft: '10px',
                                                display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center'
                                            }}>
                                                <QRCodeSVG value={qrPayload} size={80} level="M" />
                                                <span style={{ fontSize: '8px', fontWeight: 800, letterSpacing: '0.06em', color: '#475569', marginTop: '4px' }}>
                                                    GATE PASS
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
};

export default StudentIdCards;
