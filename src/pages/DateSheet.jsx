import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
    Calendar, CalendarDays, Plus, Trash2, Copy, Printer, Download,
    Save, Sparkles, PaintBucket, MousePointer2, AlertTriangle, Check,
    X, ArrowRight, RotateCcw, FileText, Scissors, LayoutGrid, Eye,
    SlidersHorizontal, BookOpen, Clock, CheckCircle2, Loader2, Eraser,
    Layers, ChevronDown
} from 'lucide-react';
import html2canvas from 'html2canvas';
import { db, auth } from '../firebase';
import {
    collection, doc, getDoc, getDocs, addDoc, updateDoc, deleteDoc,
    query, orderBy, serverTimestamp
} from 'firebase/firestore';
import { getClassOrder } from '../utils/studentSequenceHelper';

// --- Built-in Pakistani School Subject Presets ---
const QUICK_SUBJECTS = [
    'Math', 'English', 'Urdu', 'Science', 'S.st', 'Islamiat',
    'G.K', 'Nazra', 'Computer', 'Physics', 'Chemistry', 'Biology',
    'Pak Studies', 'Tarjuma-tul-Quran', 'Drawing', 'Dictation'
];

const SUBJECT_MODIFIERS = [
    { label: 'Writing', suffix: ' writing' },
    { label: 'Oral', suffix: ' oral' },
    { label: '-A', suffix: '-A' },
    { label: '-B', suffix: '-B' },
    { label: 'Practical', suffix: ' (Practical)' }
];

// --- Ready-made Urdu & English Note Presets (matching real Pakistani school date sheets) ---
const URDU_NOTE_PRESETS = [
    'تمام طلبہ کو مطلع کیا جاتا ہے کہ پرچے کے دوران ریزر، پنسل اور شارپنر لازمی ساتھ لائیں۔',
    'اگر کوئی بچہ مقرر تاریخ کو پرچہ نہیں دے گا تو اسے دوبارہ پرچہ دینے کا موقع نہیں دیا جائے گا۔',
    'برائے مہربانی وقت کی پابندی کریں۔',
    'امتحان سے قبل تمام واجبات (فیس) کلیئر کروانا لازمی ہے۔',
    'پرچے کے دوران کلپ بورڈ اور نیلا/کالا پین ساتھ لانا لازمی ہے۔'
];

const ENGLISH_NOTE_PRESETS = [
    'Students must bring their own stationery (pencil, eraser, sharpener, pen).',
    'No re-exam will be conducted for absentees under any circumstances.',
    'Please ensure punctuality; latecomers will not be allowed extra time.',
    'All pending school dues must be cleared before the start of examinations.'
];

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// Helper: Generate dates between start & end (YYYY-MM-DD)
function generateDateRows(startStr, endStr, skipSundays = true) {
    if (!startStr || !endStr) return [];
    const start = new Date(startStr + 'T00:00:00');
    const end = new Date(endStr + 'T00:00:00');
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || start > end) return [];

    const rows = [];
    const cur = new Date(start);
    let safety = 0;
    while (cur <= end && safety < 60) {
        const dayIdx = cur.getDay();
        if (!skipSundays || dayIdx !== 0) {
            const yyyy = cur.getFullYear();
            const mm = String(cur.getMonth() + 1).padStart(2, '0');
            const dd = String(cur.getDate()).padStart(2, '0');
            const iso = `${yyyy}-${mm}-${dd}`;
            rows.push({
                id: iso,
                iso,
                displayDate: `${parseInt(dd, 10)}-${mm}`,
                day: WEEKDAYS[dayIdx]
            });
        }
        cur.setDate(cur.getDate() + 1);
        safety++;
    }
    return rows;
}

// Helper: Format YYYY-MM-DD to DD-MM
function formatShortDate(iso) {
    if (!iso || !iso.includes('-')) return iso || '';
    const parts = iso.split('-');
    if (parts.length !== 3) return iso;
    return `${parseInt(parts[2], 10)}-${parts[1]}`;
}

function getDayFromIso(iso) {
    if (!iso) return '';
    const d = new Date(iso + 'T00:00:00');
    if (isNaN(d.getTime())) return '';
    return WEEKDAYS[d.getDay()];
}

// Helper: Default academic session string
function getDefaultSession() {
    const y = new Date().getFullYear();
    return `Session ${y}-${y + 1}`;
}

// Helper: Build a clean cell key
const cellKey = (dateId, classId) => `${dateId}__${classId}`;

export default function DateSheet() {
    // --- Core App / Firestore State ---
    const [schoolId, setSchoolId] = useState(null);
    const [schoolProfile, setSchoolProfile] = useState({
        name: 'School Name',
        logo: '',
        address: '',
        phone: ''
    });
    const [availableClasses, setAvailableClasses] = useState([]);
    const [savedSheets, setSavedSheets] = useState([]);
    const [activeSheetId, setActiveSheetId] = useState(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [exportingPng, setExportingPng] = useState(false);
    const [toast, setToast] = useState(null);

    // --- Active Workspace Tab ---
    const [activeTab, setActiveTab] = useState('builder'); // 'builder' | 'preview'

    // --- Date Sheet Document State ---
    const [examTitle, setExamTitle] = useState('Mid Exam Date Sheet');
    const [sessionText, setSessionText] = useState(getDefaultSession());
    const [timingText, setTimingText] = useState('08:30 AM to 11:30 AM');
    const [showTiming, setShowTiming] = useState(true);
    const [startDate, setStartDate] = useState(() => {
        const d = new Date();
        return d.toISOString().split('T')[0];
    });
    const [endDate, setEndDate] = useState(() => {
        const d = new Date();
        d.setDate(d.getDate() + 14);
        return d.toISOString().split('T')[0];
    });
    const [skipSundays, setSkipSundays] = useState(true);
    const [dateRows, setDateRows] = useState(() => {
        const s = new Date();
        const e = new Date();
        e.setDate(e.getDate() + 14);
        return generateDateRows(s.toISOString().split('T')[0], e.toISOString().split('T')[0], true);
    });
    const [selectedClassIds, setSelectedClassIds] = useState([]);
    const [customClasses, setCustomClasses] = useState([]); // extra ad-hoc columns if school has no classes yet
    const [newCustomClassName, setNewCustomClassName] = useState('');
    const [gridData, setGridData] = useState({}); // { `${dateId}__${classId}`: 'Math' }
    const [showEmptyAsOff, setShowEmptyAsOff] = useState(true);

    // --- Notes / Instructions State ---
    const [showNoteBox, setShowNoteBox] = useState(true);
    const [noteLang, setNoteLang] = useState('urdu'); // 'urdu' | 'english'
    const [noteLines, setNoteLines] = useState([
        URDU_NOTE_PRESETS[0],
        URDU_NOTE_PRESETS[1],
        URDU_NOTE_PRESETS[2]
    ]);
    const [showSignatureFooter, setShowSignatureFooter] = useState(true);

    // --- Interactive Paint Brush State ---
    const [brushValue, setBrushValue] = useState('Math');
    const [isPainting, setIsPainting] = useState(false);
    const [addDateIso, setAddDateIso] = useState('');

    // --- Print & Preview Studio Settings ---
    const [printMode, setPrintMode] = useState('classic_bw'); // 'classic_bw' | 'modern_branded' | 'diary_slips'
    const [orientation, setOrientation] = useState('portrait'); // 'portrait' | 'landscape'
    const [brandColor, setBrandColor] = useState('#1e3a8a');
    const [slipClassId, setSlipClassId] = useState('');
    const [slipsPerPage, setSlipsPerPage] = useState(4); // 4 or 6

    const previewRef = useRef(null);

    const showToast = (message, type = 'success') => {
        setToast({ message, type });
        setTimeout(() => setToast(null), 3200);
    };

    // Stop brush drag if mouse released anywhere
    useEffect(() => {
        const handleUp = () => setIsPainting(false);
        window.addEventListener('mouseup', handleUp);
        return () => window.removeEventListener('mouseup', handleUp);
    }, []);

    // 1. Resolve School ID
    useEffect(() => {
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
    }, []);

    // 2. Load School Profile, Classes & Saved Date Sheets
    useEffect(() => {
        if (!schoolId) return;

        const loadAll = async () => {
            setLoading(true);
            try {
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
                        'School Name',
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

                // Load school classes
                const classesSnap = await getDocs(query(collection(db, `schools/${schoolId}/classes`)));
                const clsList = classesSnap.docs.map((d) => ({
                    id: d.id,
                    name: d.data().name || d.id,
                    subjects: Array.isArray(d.data().subjects) ? d.data().subjects : []
                }));
                clsList.sort((a, b) => getClassOrder(a.name) - getClassOrder(b.name));
                setAvailableClasses(clsList);

                // Select up to first 8 classes by default for clean Portrait fit (user can select all with 1 click)
                if (clsList.length > 0) {
                    setSelectedClassIds(clsList.slice(0, Math.min(clsList.length, 10)).map((c) => c.id));
                    setSlipClassId(clsList[0].id);
                } else {
                    // Fallback default columns if school hasn't created classes yet
                    const fallbackCols = ['P.G', 'Nursery', 'Prep', 'One', 'Two', 'Three', 'Four', 'Five'].map(
                        (n, idx) => ({ id: `custom_${idx}`, name: n, subjects: [] })
                    );
                    setCustomClasses(fallbackCols);
                    setSelectedClassIds(fallbackCols.map((c) => c.id));
                    setSlipClassId(fallbackCols[0].id);
                }

                // Load saved Date Sheets
                try {
                    const sheetsSnap = await getDocs(
                        query(collection(db, `schools/${schoolId}/dateSheets`), orderBy('updatedAt', 'desc'))
                    );
                    setSavedSheets(sheetsSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
                } catch (err) {
                    // Fallback without orderBy if index missing
                    const sheetsSnap = await getDocs(collection(db, `schools/${schoolId}/dateSheets`));
                    setSavedSheets(sheetsSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
                }
            } catch (err) {
                console.error('[DateSheet] Load error:', err);
            } finally {
                setLoading(false);
            }
        };

        loadAll();
    }, [schoolId]);

    // Merged list of all classes (Firestore + custom ad-hoc)
    const allClassOptions = useMemo(() => {
        return [...availableClasses, ...customClasses];
    }, [availableClasses, customClasses]);

    // Active selected columns in proper order
    const activeColumns = useMemo(() => {
        const set = new Set(selectedClassIds);
        return allClassOptions.filter((c) => set.has(c.id));
    }, [allClassOptions, selectedClassIds]);

    // Ensure slipClassId is valid
    useEffect(() => {
        if (activeColumns.length > 0 && !activeColumns.some((c) => c.id === slipClassId)) {
            setSlipClassId(activeColumns[0].id);
        }
    }, [activeColumns, slipClassId]);

    // Auto-recommend Landscape if > 9 classes
    useEffect(() => {
        if (activeColumns.length > 9 && orientation === 'portrait') {
            setOrientation('landscape');
        }
    }, [activeColumns.length]);

    // Collect dynamic subjects from school classes + built-in presets
    const subjectPalette = useMemo(() => {
        const set = new Set(QUICK_SUBJECTS);
        availableClasses.forEach((c) => {
            if (Array.isArray(c.subjects)) {
                c.subjects.forEach((s) => {
                    const label = typeof s === 'string' ? s : s?.name;
                    if (label && label.trim()) set.add(label.trim());
                });
            }
        });
        return Array.from(set);
    }, [availableClasses]);

    // Duplicate Subject Detector per Class Column
    const duplicateMap = useMemo(() => {
        const dupes = new Set(); // cellKeys that are duplicates within same class
        const summary = []; // readable warnings

        activeColumns.forEach((col) => {
            const seen = {};
            dateRows.forEach((row) => {
                const key = cellKey(row.id, col.id);
                const raw = (gridData[key] || '').trim();
                if (!raw || raw.toLowerCase() === 'off') return;
                const norm = raw.toLowerCase().replace(/\s+/g, ' ').replace(/\s*-\s*/g, '-');
                if (!seen[norm]) seen[norm] = [];
                seen[norm].push({ key, date: row.displayDate, raw });
            });

            Object.values(seen).forEach((entries) => {
                if (entries.length > 1) {
                    entries.forEach((e) => dupes.add(e.key));
                    summary.push(`${col.name}: "${entries[0].raw}" scheduled ${entries.length}x (${entries.map((e) => e.date).join(', ')})`);
                }
            });
        });

        return { dupes, summary };
    }, [activeColumns, dateRows, gridData]);

    // Paper count per class (for progress badges)
    const classPaperCounts = useMemo(() => {
        const counts = {};
        activeColumns.forEach((col) => {
            let n = 0;
            dateRows.forEach((row) => {
                const v = (gridData[cellKey(row.id, col.id)] || '').trim();
                if (v && v.toLowerCase() !== 'off') n++;
            });
            counts[col.id] = n;
        });
        return counts;
    }, [activeColumns, dateRows, gridData]);

    // --- Handlers ---
    const handleApplyDateRange = () => {
        const generated = generateDateRows(startDate, endDate, skipSundays);
        if (generated.length === 0) {
            showToast('Please select a valid Start and End date.', 'error');
            return;
        }
        setDateRows(generated);
        showToast(`Generated ${generated.length} exam dates (${skipSundays ? 'Sundays skipped' : 'all days'}).`);
    };

    const handleRemoveDateRow = (rowId) => {
        setDateRows((prev) => prev.filter((r) => r.id !== rowId));
    };

    const handleAddSingleDate = () => {
        if (!addDateIso) return;
        if (dateRows.some((r) => r.id === addDateIso)) {
            showToast('That date is already in the table.', 'error');
            return;
        }
        const newRow = {
            id: addDateIso,
            iso: addDateIso,
            displayDate: formatShortDate(addDateIso),
            day: getDayFromIso(addDateIso)
        };
        setDateRows((prev) => [...prev, newRow].sort((a, b) => a.iso.localeCompare(b.iso)));
        setAddDateIso('');
    };

    const toggleClassSelection = (classId) => {
        setSelectedClassIds((prev) =>
            prev.includes(classId) ? prev.filter((id) => id !== classId) : [...prev, classId]
        );
    };

    const handleAddCustomClass = () => {
        const trimmed = newCustomClassName.trim();
        if (!trimmed) return;
        const id = `custom_${Date.now()}`;
        setCustomClasses((prev) => [...prev, { id, name: trimmed, subjects: [] }]);
        setSelectedClassIds((prev) => [...prev, id]);
        setNewCustomClassName('');
    };

    const applyWingFilter = (wing) => {
        if (wing === 'all') {
            setSelectedClassIds(allClassOptions.map((c) => c.id));
            return;
        }
        if (wing === 'junior') {
            const junior = allClassOptions.filter((c) => getClassOrder(c.name) <= 5);
            if (junior.length > 0) setSelectedClassIds(junior.map((c) => c.id));
            else showToast('No Junior/Primary classes (PG–5) matched.', 'error');
            return;
        }
        if (wing === 'senior') {
            const senior = allClassOptions.filter((c) => getClassOrder(c.name) > 5);
            if (senior.length > 0) setSelectedClassIds(senior.map((c) => c.id));
            else showToast('No Senior classes (6–10) matched.', 'error');
        }
    };

    const setCellValue = (dateId, classId, value) => {
        const key = cellKey(dateId, classId);
        setGridData((prev) => {
            const next = { ...prev };
            const clean = (value || '').trim();
            if (!clean || clean.toLowerCase() === 'off') {
                delete next[key];
            } else {
                next[key] = clean;
            }
            return next;
        });
    };

    const handleCellMouseDown = (row, col) => {
        setIsPainting(true);
        setCellValue(row.id, col.id, brushValue === '__CLEAR__' ? '' : brushValue);
    };

    const handleCellMouseEnter = (row, col) => {
        if (isPainting) {
            setCellValue(row.id, col.id, brushValue === '__CLEAR__' ? '' : brushValue);
        }
    };

    // Load a realistic Pakistani school sample (like Royal Model School reference)
    const handleLoadSampleDemo = () => {
        const sampleCols = activeColumns.length >= 3 ? activeColumns : allClassOptions.slice(0, 8);
        if (sampleCols.length === 0) return;

        const demoDates = generateDateRows('2026-11-27', '2026-12-11', true);
        setStartDate('2026-11-27');
        setEndDate('2026-12-11');
        setDateRows(demoDates);
        setExamTitle('Mid Exam Date Sheet');
        setSessionText('Session 2026-2027');

        const juniorPattern = [
            '', 'Math writing', 'G.K + Nazra', 'English oral', '', 'Math oral',
            '', 'Urdu Oral', '', 'Urdu writing', '', 'English writing', ''
        ];
        const primaryLowPattern = [
            'Math', '', 'English-A', '', 'G.K', '', 'Eng-B', '', 'Urdu B', '', 'Islamiat', '', 'Urdu A'
        ];
        const primaryHighPattern = [
            'Math', '', 'English-A', 'Science', '', 'Eng-B', '', 'Urdu A', 'S.st', '', 'Islamiat', '', 'Urdu B'
        ];

        const nextGrid = {};
        sampleCols.forEach((col, cIdx) => {
            const order = getClassOrder(col.name);
            const pattern =
                order <= 0 || cIdx < 3
                    ? juniorPattern
                    : cIdx < 5
                    ? primaryLowPattern
                    : primaryHighPattern;

            demoDates.forEach((row, rIdx) => {
                const subj = pattern[rIdx];
                if (subj) nextGrid[cellKey(row.id, col.id)] = subj;
            });
        });

        setGridData(nextGrid);
        showToast('Sample Date Sheet loaded! Try Brush Mode or Live Print Preview.');
    };

    // --- Firestore Save / Load / Clone / Delete ---
    const handleSaveToCloud = async () => {
        if (!schoolId) {
            showToast('School ID not ready yet.', 'error');
            return;
        }
        setSaving(true);
        try {
            const payload = {
                examTitle: examTitle.trim() || 'Exam Date Sheet',
                sessionText: sessionText.trim(),
                timingText: timingText.trim(),
                showTiming,
                startDate,
                endDate,
                skipSundays,
                dateRows,
                selectedClassIds,
                customClasses,
                gridData,
                showEmptyAsOff,
                showNoteBox,
                noteLang,
                noteLines,
                showSignatureFooter,
                printMode,
                orientation,
                brandColor,
                updatedAt: serverTimestamp()
            };

            if (activeSheetId) {
                await updateDoc(doc(db, `schools/${schoolId}/dateSheets`, activeSheetId), payload);
                setSavedSheets((prev) =>
                    prev.map((s) => (s.id === activeSheetId ? { ...s, ...payload } : s))
                );
                showToast('Date Sheet updated in cloud!');
            } else {
                const ref = await addDoc(collection(db, `schools/${schoolId}/dateSheets`), {
                    ...payload,
                    createdAt: serverTimestamp()
                });
                setActiveSheetId(ref.id);
                setSavedSheets((prev) => [{ id: ref.id, ...payload }, ...prev]);
                showToast('Date Sheet saved to cloud!');
            }
        } catch (err) {
            console.error('[DateSheet] Save error:', err);
            showToast('Could not save Date Sheet: ' + (err.message || 'Unknown error'), 'error');
        } finally {
            setSaving(false);
        }
    };

    const handleLoadSavedSheet = (sheetId) => {
        if (!sheetId) {
            setActiveSheetId(null);
            return;
        }
        const sheet = savedSheets.find((s) => s.id === sheetId);
        if (!sheet) return;
        setActiveSheetId(sheet.id);
        setExamTitle(sheet.examTitle || 'Exam Date Sheet');
        setSessionText(sheet.sessionText || getDefaultSession());
        setTimingText(sheet.timingText || '');
        setShowTiming(sheet.showTiming !== false);
        if (sheet.startDate) setStartDate(sheet.startDate);
        if (sheet.endDate) setEndDate(sheet.endDate);
        if (typeof sheet.skipSundays === 'boolean') setSkipSundays(sheet.skipSundays);
        if (Array.isArray(sheet.dateRows)) setDateRows(sheet.dateRows);
        if (Array.isArray(sheet.customClasses)) setCustomClasses(sheet.customClasses);
        if (Array.isArray(sheet.selectedClassIds)) setSelectedClassIds(sheet.selectedClassIds);
        setGridData(sheet.gridData || {});
        setShowEmptyAsOff(sheet.showEmptyAsOff !== false);
        setShowNoteBox(sheet.showNoteBox !== false);
        setNoteLang(sheet.noteLang || 'urdu');
        if (Array.isArray(sheet.noteLines)) setNoteLines(sheet.noteLines);
        setShowSignatureFooter(sheet.showSignatureFooter !== false);
        if (sheet.printMode) setPrintMode(sheet.printMode);
        if (sheet.orientation) setOrientation(sheet.orientation);
        if (sheet.brandColor) setBrandColor(sheet.brandColor);
        showToast(`Loaded "${sheet.examTitle}"`);
    };

    const handleCloneCurrent = () => {
        setActiveSheetId(null);
        setExamTitle((prev) => (prev.includes('(Copy)') ? prev : `${prev} (Copy)`));
        showToast('Cloned as a new draft! Change dates or title and click Save.');
    };

    const handleDeleteActiveSheet = async () => {
        if (!activeSheetId || !schoolId) return;
        if (!window.confirm('Delete this saved Date Sheet permanently?')) return;
        try {
            await deleteDoc(doc(db, `schools/${schoolId}/dateSheets`, activeSheetId));
            setSavedSheets((prev) => prev.filter((s) => s.id !== activeSheetId));
            setActiveSheetId(null);
            showToast('Saved Date Sheet deleted.');
        } catch (err) {
            showToast('Delete failed: ' + err.message, 'error');
        }
    };

    // --- Export: Clean A4 Print Window ---
    const handlePrintSheet = () => {
        if (!previewRef.current) {
            setActiveTab('preview');
            setTimeout(() => handlePrintSheet(), 250);
            return;
        }

        const contentHtml = previewRef.current.innerHTML;
        const win = window.open('', '_blank', 'width=1050,height=800');
        if (!win) {
            showToast('Pop-up blocked! Please allow pop-ups to print.', 'error');
            return;
        }

        const pageOrientation = printMode === 'diary_slips' ? 'portrait' : orientation;
        win.document.write(`
            <!DOCTYPE html>
            <html>
            <head>
                <meta charset="UTF-8" />
                <title>${examTitle} - ${schoolProfile.name}</title>
                <link rel="preconnect" href="https://fonts.googleapis.com">
                <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
                <link href="https://fonts.googleapis.com/css2?family=Noto+Nastaliq+Urdu:wght@400;600;700&family=Noto+Sans+Arabic:wght@400;600;700&display=swap" rel="stylesheet">
                <style>
                    @page {
                        size: A4 ${pageOrientation};
                        margin: 10mm;
                    }
                    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
                    body {
                        margin: 0;
                        padding: 0;
                        background: #ffffff;
                        font-family: 'Segoe UI', Arial, sans-serif;
                        color: #111827;
                    }
                    .urdu-font {
                        font-family: 'Noto Nastaliq Urdu', 'Noto Sans Arabic', serif !important;
                        line-height: 2.15 !important;
                    }
                    table { border-collapse: collapse; width: 100%; }
                </style>
            </head>
            <body>
                ${contentHtml}
                <script>
                    window.onload = function() {
                        setTimeout(function() {
                            window.focus();
                            window.print();
                        }, 450);
                    };
                </script>
            </body>
            </html>
        `);
        win.document.close();
    };

    // --- Export: HD WhatsApp PNG Image ---
    const handleDownloadPng = async () => {
        if (!previewRef.current) {
            setActiveTab('preview');
            showToast('Switched to Print Preview — click Download PNG again.');
            return;
        }
        setExportingPng(true);
        try {
            const canvas = await html2canvas(previewRef.current, {
                scale: 2.2,
                useCORS: true,
                backgroundColor: '#ffffff',
                logging: false
            });
            const url = canvas.toDataURL('image/png');
            const a = document.createElement('a');
            const safeName = (examTitle || 'Date_Sheet').replace(/[^a-zA-Z0-9_-]+/g, '_');
            a.href = url;
            a.download = `${safeName}_${printMode}.png`;
            a.click();
            showToast('HD WhatsApp Image (PNG) downloaded!');
        } catch (err) {
            console.error('[DateSheet] PNG export error:', err);
            showToast('PNG export failed. Try Print -> Save as PDF.', 'error');
        } finally {
            setExportingPng(false);
        }
    };

    // --- Render: Printable Sheet Content (Shared by Preview, Print & PNG) ---
    const renderPrintableContent = () => {
        if (printMode === 'diary_slips') {
            const targetCol = activeColumns.find((c) => c.id === slipClassId) || activeColumns[0];
            if (!targetCol) {
                return <div className="p-8 text-center text-slate-500">Select at least one class to generate diary slips.</div>;
            }
            const classPapers = dateRows
                .map((row) => ({
                    date: row.displayDate,
                    day: row.day,
                    subject: (gridData[cellKey(row.id, targetCol.id)] || '').trim()
                }))
                .filter((item) => item.subject && item.subject.toLowerCase() !== 'off');

            const slipCount = slipsPerPage === 6 ? 6 : 4;
            return (
                <div
                    style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(2, 1fr)',
                        gap: '12px',
                        padding: '8px',
                        background: '#ffffff'
                    }}
                >
                    {Array.from({ length: slipCount }).map((_, idx) => (
                        <div
                            key={idx}
                            style={{
                                border: '1.5px dashed #334155',
                                borderRadius: '6px',
                                padding: '10px 12px',
                                background: '#ffffff',
                                pageBreakInside: 'avoid'
                            }}
                        >
                            <div style={{ textAlign: 'center', borderBottom: '1px solid #cbd5e1', paddingBottom: '6px', marginBottom: '6px' }}>
                                <div style={{ fontSize: '13px', fontWeight: 800, color: '#0f172a' }}>{schoolProfile.name}</div>
                                <div style={{ fontSize: '11px', fontWeight: 700, color: '#1e293b' }}>
                                    {examTitle} — <span style={{ textDecoration: 'underline' }}>Class: {targetCol.name}</span>
                                </div>
                                <div style={{ fontSize: '10px', color: '#475569' }}>
                                    {sessionText}{showTiming && timingText ? ` | Timing: ${timingText}` : ''}
                                </div>
                            </div>
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px' }}>
                                <thead>
                                    <tr style={{ background: '#f1f5f9' }}>
                                        <th style={{ border: '1px solid #64748b', padding: '3px 5px', textAlign: 'left', width: '24%' }}>Date</th>
                                        <th style={{ border: '1px solid #64748b', padding: '3px 5px', textAlign: 'left', width: '28%' }}>Day</th>
                                        <th style={{ border: '1px solid #64748b', padding: '3px 5px', textAlign: 'left' }}>Subject / Paper</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {classPapers.length === 0 ? (
                                        <tr>
                                            <td colSpan={3} style={{ border: '1px solid #64748b', padding: '8px', textAlign: 'center', color: '#64748b' }}>
                                                No papers scheduled for {targetCol.name}
                                            </td>
                                        </tr>
                                    ) : (
                                        classPapers.map((p, pIdx) => (
                                            <tr key={pIdx}>
                                                <td style={{ border: '1px solid #64748b', padding: '3px 5px', fontWeight: 600 }}>{p.date}</td>
                                                <td style={{ border: '1px solid #64748b', padding: '3px 5px' }}>{p.day}</td>
                                                <td style={{ border: '1px solid #64748b', padding: '3px 5px', fontWeight: 700 }}>{p.subject}</td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                            {showNoteBox && noteLines.filter((l) => l.trim()).length > 0 && (
                                <div
                                    className={noteLang === 'urdu' ? 'urdu-font' : ''}
                                    dir={noteLang === 'urdu' ? 'rtl' : 'ltr'}
                                    style={{
                                        marginTop: '6px',
                                        fontSize: noteLang === 'urdu' ? '10px' : '9.5px',
                                        color: '#1e293b',
                                        lineHeight: noteLang === 'urdu' ? 1.9 : 1.35
                                    }}
                                >
                                    <strong>{noteLang === 'urdu' ? 'نوٹ: ' : 'Note: '}</strong>
                                    {noteLines.filter((l) => l.trim())[0]}
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            );
        }

        const isModern = printMode === 'modern_branded';
        const borderColor = isModern ? '#cbd5e1' : '#334155';
        const colCount = activeColumns.length;
        const compactFont = colCount > 10 ? '10.5px' : colCount > 7 ? '11.5px' : '12.5px';

        return (
            <div style={{ background: '#ffffff', padding: '18px 20px', color: '#0f172a' }}>
                {/* Header */}
                {isModern ? (
                    <div
                        style={{
                            background: brandColor,
                            color: '#ffffff',
                            borderRadius: '10px',
                            padding: '14px 18px',
                            marginBottom: '12px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '14px'
                        }}
                    >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                            {schoolProfile.logo && (
                                <img
                                    src={schoolProfile.logo}
                                    alt="Logo"
                                    crossOrigin="anonymous"
                                    style={{
                                        width: '54px',
                                        height: '54px',
                                        borderRadius: '10px',
                                        objectFit: 'contain',
                                        background: '#ffffff',
                                        padding: '4px'
                                    }}
                                />
                            )}
                            <div>
                                <div style={{ fontSize: '20px', fontWeight: 800, letterSpacing: '0.2px' }}>
                                    {schoolProfile.name}
                                </div>
                                {schoolProfile.address && (
                                    <div style={{ fontSize: '11px', opacity: 0.88 }}>{schoolProfile.address}</div>
                                )}
                            </div>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                            <div style={{ fontSize: '16px', fontWeight: 800 }}>{examTitle}</div>
                            <div style={{ fontSize: '12px', opacity: 0.92 }}>{sessionText}</div>
                            {showTiming && timingText && (
                                <div style={{ fontSize: '11px', marginTop: '2px', background: 'rgba(255,255,255,0.16)', padding: '2px 8px', borderRadius: '99px', display: 'inline-block' }}>
                                    Timing: {timingText}
                                </div>
                            )}
                        </div>
                    </div>
                ) : (
                    <div style={{ textAlign: 'center', marginBottom: '12px' }}>
                        <div style={{ fontSize: '17px', fontWeight: 700, color: '#0f172a' }}>{examTitle}</div>
                        <div style={{ fontSize: '14px', fontWeight: 600, color: '#1e293b', marginTop: '2px' }}>{sessionText}</div>
                        <div style={{ fontSize: '16px', fontWeight: 800, color: '#0f172a', marginTop: '2px' }}>{schoolProfile.name}</div>
                        {showTiming && timingText && (
                            <div style={{ fontSize: '12px', fontWeight: 600, color: '#334155', marginTop: '3px' }}>
                                Paper Timing: {timingText}
                            </div>
                        )}
                    </div>
                )}

                {/* Note Box Right Above Table (Exact Reference Layout) */}
                {showNoteBox && noteLines.filter((l) => l.trim()).length > 0 && (
                    <div
                        className={noteLang === 'urdu' ? 'urdu-font' : ''}
                        dir={noteLang === 'urdu' ? 'rtl' : 'ltr'}
                        style={{
                            border: `1px solid ${borderColor}`,
                            borderBottom: 'none',
                            padding: noteLang === 'urdu' ? '8px 14px' : '8px 12px',
                            background: isModern ? '#f8fafc' : '#ffffff',
                            fontSize: noteLang === 'urdu' ? '13px' : '11.5px',
                            lineHeight: noteLang === 'urdu' ? 2.1 : 1.5,
                            textAlign: noteLang === 'urdu' ? 'right' : 'left'
                        }}
                    >
                        <div style={{ fontWeight: 700, marginBottom: '2px' }}>
                            {noteLang === 'urdu' ? 'نوٹ:' : 'Instructions / Note:'}
                        </div>
                        {noteLines
                            .filter((l) => l.trim())
                            .map((line, i) => (
                                <div key={i} style={{ paddingRight: noteLang === 'urdu' ? '8px' : 0, paddingLeft: noteLang === 'urdu' ? 0 : '8px' }}>
                                    • {line}
                                </div>
                            ))}
                    </div>
                )}

                {/* Main Matrix Table */}
                <table
                    style={{
                        width: '100%',
                        borderCollapse: 'collapse',
                        fontSize: compactFont,
                        tableLayout: 'fixed'
                    }}
                >
                    <thead>
                        <tr
                            style={{
                                background: isModern ? `${brandColor}14` : '#f8fafc',
                                color: isModern ? brandColor : '#0f172a'
                            }}
                        >
                            <th style={{ border: `1px solid ${borderColor}`, padding: '6px 5px', textAlign: 'left', width: '64px', fontWeight: 700 }}>
                                Date
                            </th>
                            <th style={{ border: `1px solid ${borderColor}`, padding: '6px 5px', textAlign: 'left', width: '82px', fontWeight: 700 }}>
                                Days
                            </th>
                            {activeColumns.map((col) => (
                                <th
                                    key={col.id}
                                    style={{
                                        border: `1px solid ${borderColor}`,
                                        padding: '6px 4px',
                                        textAlign: 'left',
                                        fontWeight: 700,
                                        wordBreak: 'break-word'
                                    }}
                                >
                                    {col.name}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {dateRows.map((row, rIdx) => (
                            <tr
                                key={row.id}
                                style={{
                                    background: isModern && rIdx % 2 === 1 ? '#f8fafc' : '#ffffff'
                                }}
                            >
                                <td style={{ border: `1px solid ${borderColor}`, padding: '6px 5px', fontWeight: 600, verticalAlign: 'top' }}>
                                    {row.displayDate}
                                </td>
                                <td style={{ border: `1px solid ${borderColor}`, padding: '6px 5px', verticalAlign: 'top' }}>
                                    {row.day}
                                </td>
                                {activeColumns.map((col) => {
                                    const val = (gridData[cellKey(row.id, col.id)] || '').trim();
                                    const isOff = !val || val.toLowerCase() === 'off';
                                    return (
                                        <td
                                            key={col.id}
                                            style={{
                                                border: `1px solid ${borderColor}`,
                                                padding: '6px 4px',
                                                verticalAlign: 'top',
                                                fontWeight: isOff ? 400 : 600,
                                                color: isOff ? (isModern ? '#94a3b8' : '#475569') : '#0f172a',
                                                wordBreak: 'break-word'
                                            }}
                                        >
                                            {isOff ? (showEmptyAsOff ? 'Off' : '') : val}
                                        </td>
                                    );
                                })}
                            </tr>
                        ))}
                    </tbody>
                </table>

                {/* Optional Signature Footer */}
                {showSignatureFooter && (
                    <div
                        style={{
                            marginTop: '28px',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'flex-end',
                            padding: '0 10px',
                            fontSize: '11.5px',
                            color: '#334155'
                        }}
                    >
                        <div style={{ textAlign: 'center', minWidth: '150px' }}>
                            <div style={{ borderTop: '1px solid #475569', paddingTop: '4px', fontWeight: 600 }}>
                                Controller of Examinations
                            </div>
                        </div>
                        <div style={{ textAlign: 'center', minWidth: '150px' }}>
                            <div style={{ borderTop: '1px solid #475569', paddingTop: '4px', fontWeight: 600 }}>
                                Principal Signature & Stamp
                            </div>
                        </div>
                    </div>
                )}
            </div>
        );
    };

    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3 text-slate-500">
                <Loader2 className="w-8 h-8 animate-spin text-indigo-600" />
                <p className="text-sm font-medium">Loading Date Sheet Studio...</p>
            </div>
        );
    }

    return (
        <div className="p-4 md:p-6 max-w-[1600px] mx-auto space-y-5">
            {/* Toast Notification (Portaled to body so it sticks to viewport) */}
            {toast && createPortal(
                <div
                    style={{ position: 'fixed', bottom: '20px', right: '20px', zIndex: 10000 }}
                    className={`flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-xl border text-sm font-semibold transition-all ${
                        toast.type === 'error'
                            ? 'bg-rose-600 text-white border-rose-700'
                            : 'bg-slate-900 text-white border-slate-700'
                    }`}
                >
                    {toast.type === 'error' ? <AlertTriangle className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
                    <span>{toast.message}</span>
                </div>,
                document.body
            )}

            {/* Top Header Bar */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 md:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                <div className="flex items-start gap-3.5">
                    <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-indigo-600 to-blue-600 text-white flex items-center justify-center shadow-md shrink-0">
                        <CalendarDays className="w-6 h-6" />
                    </div>
                    <div>
                        <div className="flex items-center gap-2 flex-wrap">
                            <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">Exam Date Sheet Studio</h1>
                            <span className="text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                                Fast Visual Builder
                            </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5">
                            Create, paint, preview & print A4 Master Date Sheets, WhatsApp PNGs, and Class Diary Slips in minutes.
                        </p>
                    </div>
                </div>

                {/* Saved Sheets & Primary Actions */}
                <div className="flex flex-wrap items-center gap-2">
                    <select
                        value={activeSheetId || ''}
                        onChange={(e) => handleLoadSavedSheet(e.target.value)}
                        className="text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 max-w-[210px]"
                    >
                        <option value="">+ New Draft ({savedSheets.length} saved)</option>
                        {savedSheets.map((s) => (
                            <option key={s.id} value={s.id}>
                                {s.examTitle} ({s.sessionText || 'Draft'})
                            </option>
                        ))}
                    </select>

                    <button
                        onClick={handleLoadSampleDemo}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 transition"
                        title="Fill a sample Mid Exam Date Sheet to test immediately"
                    >
                        <Sparkles className="w-3.5 h-3.5" />
                        Load Sample
                    </button>

                    <button
                        onClick={handleCloneCurrent}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 transition"
                        title="Duplicate current Date Sheet as a new draft"
                    >
                        <Copy className="w-3.5 h-3.5" />
                        Clone
                    </button>

                    {activeSheetId && (
                        <button
                            onClick={handleDeleteActiveSheet}
                            className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-semibold bg-rose-50 text-rose-600 hover:bg-rose-100 transition"
                            title="Delete this saved Date Sheet"
                        >
                            <Trash2 className="w-3.5 h-3.5" />
                        </button>
                    )}

                    <button
                        onClick={handleSaveToCloud}
                        disabled={saving}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 text-white hover:bg-indigo-700 shadow-sm transition disabled:opacity-60"
                    >
                        {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                        {activeSheetId ? 'Update' : 'Save'}
                    </button>

                    <button
                        onClick={handlePrintSheet}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-slate-900 text-white hover:bg-slate-800 shadow-sm transition"
                    >
                        <Printer className="w-3.5 h-3.5" />
                        Print / PDF
                    </button>

                    <button
                        onClick={handleDownloadPng}
                        disabled={exportingPng}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-700 shadow-sm transition disabled:opacity-60"
                    >
                        {exportingPng ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                        WhatsApp PNG
                    </button>
                </div>
            </div>

            {/* Mode Switcher Tabs */}
            <div className="flex items-center justify-between flex-wrap gap-3">
                <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200">
                    <button
                        onClick={() => setActiveTab('builder')}
                        className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition ${
                            activeTab === 'builder'
                                ? 'bg-white text-indigo-700 shadow-sm'
                                : 'text-slate-600 hover:text-slate-900'
                        }`}
                    >
                        <LayoutGrid className="w-4 h-4" />
                        1. Fast Grid Builder
                    </button>
                    <button
                        onClick={() => setActiveTab('preview')}
                        className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition ${
                            activeTab === 'preview'
                                ? 'bg-white text-indigo-700 shadow-sm'
                                : 'text-slate-600 hover:text-slate-900'
                        }`}
                    >
                        <Eye className="w-4 h-4" />
                        2. Live Print & Slips Preview
                    </button>
                </div>

                {/* Live Duplicate Warning Pill */}
                {duplicateMap.summary.length > 0 && (
                    <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-semibold">
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                        <span>
                            {duplicateMap.summary.length} duplicate paper{duplicateMap.summary.length > 1 ? 's' : ''} detected: {duplicateMap.summary[0]}
                        </span>
                    </div>
                )}
            </div>

            {/* ================= TAB 1: FAST GRID BUILDER ================= */}
            {activeTab === 'builder' && (
                <div className="space-y-4">
                    {/* Setup Card: Title, Dates, Classes */}
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-4">
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
                            <div>
                                <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Exam Title</label>
                                <input
                                    type="text"
                                    value={examTitle}
                                    onChange={(e) => setExamTitle(e.target.value)}
                                    placeholder="e.g. Mid Exam Date Sheet"
                                    className="w-full text-sm font-semibold px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                />
                            </div>
                            <div>
                                <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Session</label>
                                <input
                                    type="text"
                                    value={sessionText}
                                    onChange={(e) => setSessionText(e.target.value)}
                                    placeholder="Session 2026-2027"
                                    className="w-full text-sm font-semibold px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                />
                            </div>
                            <div>
                                <div className="flex items-center justify-between mb-1">
                                    <label className="text-[11px] font-bold text-slate-500 uppercase">Paper Timing</label>
                                    <label className="inline-flex items-center gap-1 text-[11px] text-slate-500 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={showTiming}
                                            onChange={(e) => setShowTiming(e.target.checked)}
                                            className="rounded text-indigo-600"
                                        />
                                        Show
                                    </label>
                                </div>
                                <input
                                    type="text"
                                    value={timingText}
                                    onChange={(e) => setTimingText(e.target.value)}
                                    placeholder="08:30 AM to 11:30 AM"
                                    className="w-full text-sm font-semibold px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                />
                            </div>
                            <div className="lg:col-span-2">
                                <div className="flex items-center justify-between mb-1">
                                    <label className="text-[11px] font-bold text-slate-500 uppercase">Exam Date Range</label>
                                    <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={skipSundays}
                                            onChange={(e) => setSkipSundays(e.target.checked)}
                                            className="rounded text-indigo-600"
                                        />
                                        Auto-Skip Sundays
                                    </label>
                                </div>
                                <div className="flex items-center gap-2">
                                    <input
                                        type="date"
                                        value={startDate}
                                        onChange={(e) => setStartDate(e.target.value)}
                                        className="flex-1 text-xs font-semibold px-2.5 py-2 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                    />
                                    <span className="text-xs text-slate-400 font-bold">to</span>
                                    <input
                                        type="date"
                                        value={endDate}
                                        onChange={(e) => setEndDate(e.target.value)}
                                        className="flex-1 text-xs font-semibold px-2.5 py-2 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                    />
                                    <button
                                        onClick={handleApplyDateRange}
                                        className="px-3 py-2 rounded-xl text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100 transition whitespace-nowrap"
                                    >
                                        Generate Dates
                                    </button>
                                </div>
                            </div>
                        </div>

                        {/* Classes Selector Row */}
                        <div className="pt-3 border-t border-slate-100 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                    <span className="text-xs font-bold text-slate-700">Classes in Date Sheet ({activeColumns.length}):</span>
                                    <button onClick={() => applyWingFilter('all')} className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700">All</button>
                                    <button onClick={() => applyWingFilter('junior')} className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-blue-50 hover:bg-blue-100 text-blue-700">Junior (PG–5)</button>
                                    <button onClick={() => applyWingFilter('senior')} className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-purple-50 hover:bg-purple-100 text-purple-700">Senior (6–10)</button>
                                </div>
                                <div className="flex items-center gap-1.5">
                                    <input
                                        type="text"
                                        value={newCustomClassName}
                                        onChange={(e) => setNewCustomClassName(e.target.value)}
                                        onKeyDown={(e) => e.key === 'Enter' && handleAddCustomClass()}
                                        placeholder="Add custom column..."
                                        className="text-xs px-2.5 py-1 rounded-lg border border-slate-200 w-36 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                    />
                                    <button
                                        onClick={handleAddCustomClass}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold bg-slate-800 text-white hover:bg-slate-700"
                                    >
                                        <Plus className="w-3 h-3" /> Add
                                    </button>
                                </div>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                                {allClassOptions.map((cls) => {
                                    const active = selectedClassIds.includes(cls.id);
                                    return (
                                        <button
                                            key={cls.id}
                                            onClick={() => toggleClassSelection(cls.id)}
                                            className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
                                                active
                                                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                                    : 'bg-white text-slate-500 border-slate-200 hover:border-slate-300'
                                            }`}
                                        >
                                            {cls.name}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    </div>

                    {/* Paint Brush & Quick-Fill Toolbar */}
                    <div className="bg-gradient-to-r from-indigo-50/80 via-white to-blue-50/80 rounded-2xl border border-indigo-200/80 p-3.5 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-indigo-600 text-white shadow-xs">
                                    <PaintBucket className="w-3.5 h-3.5" />
                                    Fast Paint Brush
                                </span>
                                <span className="text-xs text-slate-600 hidden sm:inline">
                                    Pick a subject below (or type custom), then click or drag across cells to paint!
                                </span>
                            </div>

                            <div className="flex items-center gap-3">
                                <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={showEmptyAsOff}
                                        onChange={(e) => setShowEmptyAsOff(e.target.checked)}
                                        className="rounded text-indigo-600"
                                    />
                                    Empty = "Off"
                                </label>
                                <button
                                    onClick={() => {
                                        if (window.confirm('Clear all subjects from the grid?')) setGridData({});
                                    }}
                                    className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:text-rose-700"
                                >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                    Clear Grid
                                </button>
                            </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            <button
                                onClick={() => setBrushValue('__CLEAR__')}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold border transition ${
                                    brushValue === '__CLEAR__'
                                        ? 'bg-rose-600 text-white border-rose-600'
                                        : 'bg-white text-rose-600 border-rose-200 hover:bg-rose-50'
                                }`}
                            >
                                <Eraser className="w-3.5 h-3.5" />
                                Off / Eraser
                            </button>
                            {subjectPalette.map((subj) => (
                                <button
                                    key={subj}
                                    onClick={() => {
                                        setBrushValue((prev) => {
                                            if (prev && prev !== '__CLEAR__' && prev.trim().endsWith('+')) {
                                                return `${prev.trim()} ${subj}`;
                                            }
                                            return subj;
                                        });
                                    }}
                                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
                                        brushValue === subj
                                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                            : 'bg-white text-slate-700 border-slate-200 hover:border-indigo-300'
                                    }`}
                                >
                                    {subj}
                                </button>
                            ))}
                            <div className="flex flex-wrap items-center gap-1 ml-1 pl-2 border-l border-slate-300">
                                <input
                                    type="text"
                                    value={brushValue === '__CLEAR__' ? '' : brushValue}
                                    onChange={(e) => setBrushValue(e.target.value)}
                                    placeholder="Custom brush text..."
                                    className="text-xs font-semibold px-2.5 py-1 rounded-lg border border-indigo-300 bg-white w-44 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                />
                                {SUBJECT_MODIFIERS.slice(0, 4).map((m) => (
                                    <button
                                        key={m.label}
                                        onClick={() => {
                                            if (brushValue && brushValue !== '__CLEAR__') {
                                                setBrushValue((prev) => `${prev}${m.suffix}`);
                                            }
                                        }}
                                        className="px-2 py-1 rounded-md text-[11px] font-bold bg-indigo-100 text-indigo-800 hover:bg-indigo-200"
                                        title={`Append "${m.suffix}" to current brush`}
                                    >
                                        +{m.label}
                                    </button>
                                ))}
                                <button
                                    onClick={() => {
                                        if (brushValue && brushValue !== '__CLEAR__') {
                                            setBrushValue((prev) => `${prev.trim()} + `);
                                        }
                                    }}
                                    className="px-2 py-1 rounded-md text-[11px] font-bold bg-purple-100 text-purple-800 hover:bg-purple-200"
                                    title="Combine with a 2nd subject (e.g. G.K + Nazra)"
                                >
                                    + Combine
                                </button>
                            </div>
                        </div>
                    </div>

                    {/* Interactive Date Sheet Matrix Grid */}
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden select-none">
                        <div className="overflow-x-auto">
                            <table className="w-full border-collapse text-sm">
                                <thead>
                                    <tr className="bg-slate-900 text-white">
                                        <th className="p-2.5 text-left text-xs font-bold border-r border-slate-700 w-24 sticky left-0 bg-slate-900 z-10">
                                            Date
                                        </th>
                                        <th className="p-2.5 text-left text-xs font-bold border-r border-slate-700 w-28">
                                            Day
                                        </th>
                                        {activeColumns.map((col) => (
                                            <th key={col.id} className="p-2.5 text-left text-xs font-bold border-r border-slate-700 min-w-[115px]">
                                                <div className="flex items-center justify-between gap-1">
                                                    <span>{col.name}</span>
                                                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-white/15 text-slate-200">
                                                        {classPaperCounts[col.id] || 0}
                                                    </span>
                                                </div>
                                            </th>
                                        ))}
                                        <th className="p-2 text-center text-xs font-bold w-10">
                                            ×
                                        </th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {dateRows.length === 0 ? (
                                        <tr>
                                            <td colSpan={activeColumns.length + 3} className="p-10 text-center text-slate-400">
                                                No dates generated yet. Pick a Start & End Date above and click <strong>Generate Dates</strong>.
                                            </td>
                                        </tr>
                                    ) : (
                                        dateRows.map((row) => (
                                            <tr key={row.id} className="border-b border-slate-200 hover:bg-slate-50/70">
                                                <td className="p-2.5 text-xs font-bold text-slate-800 border-r border-slate-200 sticky left-0 bg-white">
                                                    {row.displayDate}
                                                </td>
                                                <td className="p-2.5 text-xs font-medium text-slate-600 border-r border-slate-200">
                                                    {row.day}
                                                </td>
                                                {activeColumns.map((col) => {
                                                    const k = cellKey(row.id, col.id);
                                                    const val = (gridData[k] || '').trim();
                                                    const isOff = !val || val.toLowerCase() === 'off';
                                                    const isDupe = duplicateMap.dupes.has(k);
                                                    const isOral = !isOff && val.toLowerCase().includes('oral');

                                                    return (
                                                        <td
                                                            key={col.id}
                                                            onMouseDown={() => handleCellMouseDown(row, col)}
                                                            onMouseEnter={() => handleCellMouseEnter(row, col)}
                                                            className={`p-2 border-r border-slate-200 transition cursor-pointer hover:ring-2 hover:ring-inset hover:ring-indigo-400 ${
                                                                isDupe
                                                                    ? 'bg-amber-100/80 ring-1 ring-inset ring-amber-400'
                                                                    : isOral
                                                                    ? 'bg-purple-50/60'
                                                                    : !isOff
                                                                    ? 'bg-blue-50/40'
                                                                    : ''
                                                            }`}
                                                        >
                                                            {isOff ? (
                                                                <span className="text-xs text-slate-400 font-medium">
                                                                    {showEmptyAsOff ? 'Off' : '—'}
                                                                </span>
                                                            ) : (
                                                                <div className="flex items-start justify-between gap-1">
                                                                    <span className={`text-xs font-bold leading-snug ${isOral ? 'text-purple-800' : 'text-slate-900'}`}>
                                                                        {val}
                                                                    </span>
                                                                    {isDupe && (
                                                                        <AlertTriangle
                                                                            className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5"
                                                                            title="Duplicate subject in this class!"
                                                                        />
                                                                    )}
                                                                </div>
                                                            )}
                                                        </td>
                                                    );
                                                })}
                                                <td className="p-1.5 text-center">
                                                    <button
                                                        onClick={() => handleRemoveDateRow(row.id)}
                                                        className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition"
                                                        title="Remove this date (e.g. Public Holiday)"
                                                    >
                                                        <Trash2 className="w-3.5 h-3.5" />
                                                    </button>
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>

                        {/* Add Extra Single Date Footer */}
                        <div className="p-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                                <span className="text-xs font-semibold text-slate-600">Add extra date:</span>
                                <input
                                    type="date"
                                    value={addDateIso}
                                    onChange={(e) => setAddDateIso(e.target.value)}
                                    className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                                />
                                <button
                                    onClick={handleAddSingleDate}
                                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold bg-white border border-slate-300 text-slate-700 hover:bg-slate-100"
                                >
                                    <Plus className="w-3.5 h-3.5" /> Add Row
                                </button>
                            </div>
                            <button
                                onClick={() => setActiveTab('preview')}
                                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-bold bg-indigo-600 text-white hover:bg-indigo-700"
                            >
                                Preview & Print Sheet
                                <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                        </div>
                    </div>

                    {/* Urdu / English Note Box Editor */}
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-3">
                                <label className="inline-flex items-center gap-2 text-sm font-bold text-slate-800 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={showNoteBox}
                                        onChange={(e) => setShowNoteBox(e.target.checked)}
                                        className="rounded text-indigo-600"
                                    />
                                    Instructions / Note Box (Above Table)
                                </label>
                                {showNoteBox && (
                                    <div className="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                                        <button
                                            onClick={() => {
                                                setNoteLang('urdu');
                                                setNoteLines(URDU_NOTE_PRESETS.slice(0, 3));
                                            }}
                                            className={`px-2.5 py-1 rounded-md text-xs font-bold ${
                                                noteLang === 'urdu' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600'
                                            }`}
                                        >
                                            اردو (Urdu RTL)
                                        </button>
                                        <button
                                            onClick={() => {
                                                setNoteLang('english');
                                                setNoteLines(ENGLISH_NOTE_PRESETS.slice(0, 3));
                                            }}
                                            className={`px-2.5 py-1 rounded-md text-xs font-bold ${
                                                noteLang === 'english' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600'
                                            }`}
                                        >
                                            English
                                        </button>
                                    </div>
                                )}
                            </div>
                            <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={showSignatureFooter}
                                    onChange={(e) => setShowSignatureFooter(e.target.checked)}
                                    className="rounded text-indigo-600"
                                />
                                Show Principal / Controller Signature Footer
                            </label>
                        </div>

                        {showNoteBox && (
                            <div className="space-y-2.5">
                                <div className="flex flex-wrap gap-1.5">
                                    <span className="text-[11px] font-bold text-slate-400 uppercase self-center mr-1">1-Click Presets:</span>
                                    {(noteLang === 'urdu' ? URDU_NOTE_PRESETS : ENGLISH_NOTE_PRESETS).map((preset, idx) => {
                                        const added = noteLines.includes(preset);
                                        return (
                                            <button
                                                key={idx}
                                                onClick={() => {
                                                    if (added) setNoteLines((prev) => prev.filter((l) => l !== preset));
                                                    else setNoteLines((prev) => [...prev, preset]);
                                                }}
                                                className={`px-2.5 py-1 rounded-lg text-xs border transition ${
                                                    added
                                                        ? 'bg-emerald-50 text-emerald-800 border-emerald-300 font-semibold'
                                                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                                                }`}
                                                dir={noteLang === 'urdu' ? 'rtl' : 'ltr'}
                                            >
                                                {added ? '✓ ' : '+ '}
                                                {preset.slice(0, 42)}...
                                            </button>
                                        );
                                    })}
                                </div>

                                <div className="space-y-2">
                                    {noteLines.map((line, i) => (
                                        <div key={i} className="flex items-center gap-2">
                                            <input
                                                type="text"
                                                dir={noteLang === 'urdu' ? 'rtl' : 'ltr'}
                                                value={line}
                                                onChange={(e) => {
                                                    const val = e.target.value;
                                                    setNoteLines((prev) => prev.map((item, idx) => (idx === i ? val : item)));
                                                }}
                                                style={{
                                                    fontFamily: noteLang === 'urdu' ? "'Noto Nastaliq Urdu', 'Noto Sans Arabic', serif" : 'inherit'
                                                }}
                                                className="flex-1 text-sm px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                            />
                                            <button
                                                onClick={() => setNoteLines((prev) => prev.filter((_, idx) => idx !== i))}
                                                className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                                            >
                                                <X className="w-4 h-4" />
                                            </button>
                                        </div>
                                    ))}
                                    <button
                                        onClick={() => setNoteLines((prev) => [...prev, ''])}
                                        className="inline-flex items-center gap-1 text-xs font-bold text-indigo-600 hover:text-indigo-700"
                                    >
                                        <Plus className="w-3.5 h-3.5" /> Add Custom Note Line
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* ================= TAB 2: LIVE PRINT & SLIPS PREVIEW ================= */}
            {activeTab === 'preview' && (
                <div className="space-y-4">
                    {/* Print Style Controls */}
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex flex-wrap items-center justify-between gap-4">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-bold text-slate-500 uppercase">Template:</span>
                            {[
                                { id: 'classic_bw', label: 'Classic B&W (Photocopy)', icon: FileText },
                                { id: 'modern_branded', label: 'Modern Branded (WhatsApp)', icon: Sparkles },
                                { id: 'diary_slips', label: 'Class Diary Slips (Cut & Paste)', icon: Scissors }
                            ].map((t) => {
                                const Icon = t.icon;
                                return (
                                    <button
                                        key={t.id}
                                        onClick={() => setPrintMode(t.id)}
                                        className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition ${
                                            printMode === t.id
                                                ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                                                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                                        }`}
                                    >
                                        <Icon className="w-3.5 h-3.5" />
                                        {t.label}
                                    </button>
                                );
                            })}
                        </div>

                        <div className="flex flex-wrap items-center gap-3">
                            {printMode !== 'diary_slips' && (
                                <div className="inline-flex bg-slate-100 p-0.5 rounded-xl border border-slate-200">
                                    <button
                                        onClick={() => setOrientation('portrait')}
                                        className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                                            orientation === 'portrait' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                                        }`}
                                    >
                                        A4 Portrait
                                    </button>
                                    <button
                                        onClick={() => setOrientation('landscape')}
                                        className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                                            orientation === 'landscape' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                                        }`}
                                    >
                                        A4 Landscape
                                    </button>
                                </div>
                            )}

                            {printMode === 'modern_branded' && (
                                <div className="flex items-center gap-1.5">
                                    {['#1e3a8a', '#0f766e', '#7f1d1d', '#312e81', '#0f172a'].map((hex) => (
                                        <button
                                            key={hex}
                                            onClick={() => setBrandColor(hex)}
                                            style={{ background: hex }}
                                            className={`w-6 h-6 rounded-full border-2 transition ${
                                                brandColor === hex ? 'border-slate-900 scale-110' : 'border-white shadow-sm'
                                            }`}
                                        />
                                    ))}
                                </div>
                            )}

                            {printMode === 'diary_slips' && (
                                <div className="flex items-center gap-2">
                                    <select
                                        value={slipClassId}
                                        onChange={(e) => setSlipClassId(e.target.value)}
                                        className="text-xs font-bold px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50"
                                    >
                                        {activeColumns.map((c) => (
                                            <option key={c.id} value={c.id}>
                                                Class: {c.name}
                                            </option>
                                        ))}
                                    </select>
                                    <select
                                        value={slipsPerPage}
                                        onChange={(e) => setSlipsPerPage(Number(e.target.value))}
                                        className="text-xs font-bold px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50"
                                    >
                                        <option value={4}>4 Slips / A4</option>
                                        <option value={6}>6 Slips / A4</option>
                                    </select>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* A4 Paper Canvas */}
                    <div className="bg-slate-200/70 rounded-2xl p-4 md:p-8 overflow-x-auto flex justify-center">
                        <div
                            ref={previewRef}
                            style={{
                                width: printMode !== 'diary_slips' && orientation === 'landscape' ? '1060px' : '794px',
                                minHeight: printMode !== 'diary_slips' && orientation === 'landscape' ? '740px' : '1060px',
                                background: '#ffffff',
                                boxShadow: '0 20px 50px -12px rgba(15, 23, 42, 0.25)',
                                borderRadius: '4px'
                            }}
                        >
                            {renderPrintableContent()}
                        </div>
                    </div>
                </div>
            )}

        </div>
    );
}
