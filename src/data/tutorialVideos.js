// Shared Tutorial Catalog & YouTube Unlisted URL Helpers
// Synced live from Firestore: website_content / principal_tutorials

export const TUTORIAL_CATEGORIES = [
    { id: 'all', label: 'All Guides' },
    { id: 'overview', label: 'Overview' },
    { id: 'academics', label: 'Academics' },
    { id: 'finance_store', label: 'Finance & Logistics' },
    { id: 'hr_staff', label: 'HR & Staff' },
    { id: 'administration', label: 'Campus & Admin' }
];

export const DEFAULT_TUTORIAL_VIDEOS = [
    {
        id: 'overview_complete',
        category: 'overview',
        order: 1,
        title: 'Overview Section (Dashboard, News Feeds & New Admission)',
        duration: '2:05',
        description: 'Step-by-step guide to live school KPIs, performance charts, school announcements newsfeed, and new student admissions.',
        youtubeUrl: '',
        enabled: true,
        steps: [
            'Dashboard KPI cards & School Performance graphs',
            'News Feeds announcements & Teacher Posts filter',
            'New Admission form, fee structure & Admissions History'
        ]
    },
    {
        id: 'academics_classes',
        category: 'academics',
        order: 2,
        title: 'Classes & Students Management',
        duration: '2:18',
        description: 'Switch between Grid & Table views, create a new class, assign teachers and subjects, and explore all 5 tabs in Class Details.',
        youtubeUrl: '',
        enabled: true,
        steps: [
            'Grid & Table view switch + Add New Class modal',
            'Class Details 5 tabs: Students Overview, Homework, Tests, Exam & Photo Studio',
            'Student Profile & Attendance filters'
        ]
    },
    {
        id: 'academics_exam_papers',
        category: 'academics',
        order: 3,
        title: 'Exam Papers Hub (Review, Approval & Print)',
        duration: '1:49',
        description: 'Review all 4 status tabs (All, Pending, Approved, Printed), use Search & List View, preview Question Papers + Answer Keys, and run Term Cleanup.',
        youtubeUrl: '',
        enabled: true,
        steps: [
            '4 Status Tabs: All Papers, Pending Review, Approved & Printed',
            'Search, Class/Subject filters & List View toggle',
            'Live Question Paper + Answer Key preview, Print & Term Cleanup'
        ]
    },
    {
        id: 'academics_datesheet',
        category: 'academics',
        order: 4,
        title: 'Exam Date Sheet Studio (Step-by-Step)',
        duration: '2:04',
        description: 'Configure exam details, auto-generate dates, assign subjects rapidly using Fast Paint Brush, print Classic/WhatsApp/Diary Slips, and publish to parents.',
        youtubeUrl: '',
        enabled: true,
        steps: [
            'Exam Title, Timing, Date Range & Generate Dates',
            'Fill the entire Date Sheet in seconds using Fast Paint Brush',
            'Classic B&W, Modern Branded (WhatsApp) & Class Diary Slips + Publish'
        ]
    },
    {
        id: 'academics_exams_results',
        category: 'academics',
        order: 5,
        title: 'Exams & Result Center (Gazette, Grace Marks & DMC)',
        duration: '2:18',
        description: 'Create a new Exam Term, sync live marks into Class Gazette, apply Edit & Grace Marks, and print or publish Official DMCs.',
        youtubeUrl: '',
        enabled: true,
        steps: [
            'Create New Exam Term modal & presets',
            'Class Gazette, Sync Live Marks, Filters & Export CSV',
            'Official Result Cards (DMC), Edit & Grace Marks + Bulk Publish'
        ]
    },
    {
        id: 'academics_promotions',
        category: 'academics',
        order: 6,
        title: 'Annual Promotions & History',
        duration: '1:24',
        description: 'Top-down class selection, Auto-Set Decisions by Result, manage Promote/Retain/Demote decisions, and review Promoted History.',
        youtubeUrl: '',
        enabled: true,
        steps: [
            'Active Promotions & Promoted History tabs',
            'Auto-Set Decisions by Result & Download Report',
            'Student-wise Promote, Retain & Demote decisions'
        ]
    },
    {
        id: 'academics_slc',
        category: 'academics',
        order: 7,
        title: 'School Leaving Certificate (SLC) & 50-Year Vault',
        duration: '1:35',
        description: 'Explore Growth Analytics Dashboard, issue QR-verified certificates with 360° clearance in Live SLC Studio, and manage the 50-Year Digital Vault.',
        youtubeUrl: '',
        enabled: true,
        steps: [
            'Overview Dashboard & 5-Year Retention Analytics',
            'Live SLC Studio: Class/Student selection & QR Certificate',
            '50-Year Archive Vault & Digitize Old Manual Register'
        ]
    },
    {
        id: 'academics_id_cards',
        category: 'academics',
        order: 8,
        title: 'Student ID Cards & Gate QR Studio',
        duration: '1:27',
        description: 'Filter by class, choose Vertical (9/A4) or Horizontal (8/A4) layouts, customize brand colors, and bulk print A4 sheets or download PDFs.',
        youtubeUrl: '',
        enabled: true,
        steps: [
            'Class filter, search & Select All / Clear',
            'Vertical & Horizontal layouts, Color theme & Cutting Lines',
            'Single Print 1, Print A4 Sheet & Bulk PDF Download'
        ]
    },
    {
        id: 'finance_collections',
        category: 'finance_store',
        order: 9,
        title: 'Fee Collections & Online Submissions',
        duration: '—',
        description: 'Manage monthly fee collections, fee challans, arrears tracking, and approve parents’ online payment receipts.',
        youtubeUrl: '',
        enabled: true,
        steps: []
    },
    {
        id: 'finance_store',
        category: 'finance_store',
        order: 10,
        title: 'Store & Inventory Management',
        duration: '—',
        description: 'Track books, uniforms, and stationery inventory and manage student store billing.',
        youtubeUrl: '',
        enabled: true,
        steps: []
    },
    {
        id: 'finance_transport',
        category: 'finance_store',
        order: 11,
        title: 'Transport & Fleet Tracking',
        duration: '—',
        description: 'Manage school vans, routes, drivers, and student transport assignments.',
        youtubeUrl: '',
        enabled: true,
        steps: []
    },
    {
        id: 'hr_teachers_parents',
        category: 'hr_staff',
        order: 12,
        title: 'Teachers, Parents Directory & HR Documents',
        duration: '—',
        description: 'Manage staff profiles, attendance, payroll, parents directory, and official HR letters.',
        youtubeUrl: '',
        enabled: true,
        steps: []
    },
    {
        id: 'admin_settings',
        category: 'administration',
        order: 13,
        title: 'Campus Settings, Inbox & Live Surveillance',
        duration: '—',
        description: 'Configure school profile, logo, fee rules, teacher inbox, and campus administration settings.',
        youtubeUrl: '',
        enabled: true,
        steps: []
    }
];

export function extractYouTubeId(input) {
    if (!input || typeof input !== 'string') return '';
    const trimmed = input.trim();
    if (!trimmed) return '';
    if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
    const patterns = [
        /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/shorts\/)([a-zA-Z0-9_-]{11})/,
        /[?&]v=([a-zA-Z0-9_-]{11})/
    ];
    for (const rx of patterns) {
        const match = trimmed.match(rx);
        if (match && match[1]) return match[1];
    }
    return '';
}

export function getYouTubeThumbnail(urlOrId) {
    const id = extractYouTubeId(urlOrId);
    return id ? `https://img.youtube.com/vi/${id}/hqdefault.jpg` : '';
}

export function getYouTubeEmbedUrl(urlOrId) {
    const id = extractYouTubeId(urlOrId);
    return id ? `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&modestbranding=1` : '';
}
