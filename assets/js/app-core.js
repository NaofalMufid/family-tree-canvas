
// ============================================================================
// 1. DEKLARASI EKSPLISIT REFERENSI ELEMEN DOM & KONSTANTA GLOBAL
// ============================================================================
const canvasContainer = document.getElementById('canvas-container');
const viewportEl = document.getElementById('viewport');
const worldLayer = viewportEl; // Alias eksplisit untuk transformasi layer kanvas
const edgesLayer = document.getElementById('edges-layer');
const nodesLayer = document.getElementById('nodes-layer');

const zoomIndicator = document.getElementById('zoom-indicator');
const saveStatusEl = document.getElementById('save-status');
const statsCounterEl = document.getElementById('stats-counter');
const avatarUploadInput = document.getElementById('avatar-upload-input');
const fileImportInput = document.getElementById('file-import-input');
const toastContainer = document.getElementById('toast-container');

const confirmModal = document.getElementById('confirm-modal');
const confirmTitleEl = document.getElementById('confirm-title');
const confirmMessageEl = document.getElementById('confirm-message');
const confirmOkBtn = document.getElementById('confirm-ok');
const confirmCancelBtn = document.getElementById('confirm-cancel');

const privacyWidget = document.getElementById('privacy-widget');
const privacyPopover = document.getElementById('privacy-popover');
const btnPrivacyBadge = document.getElementById('btn-privacy-badge');
const btnClosePrivacy = document.getElementById('btn-close-privacy');

const exportPngModal = document.getElementById('export-png-modal');
const exportJsonModal = document.getElementById('export-json-modal');
const decryptJsonModal = document.getElementById('decrypt-json-modal');

// Konstanta Dimensi Kartu & Zoom
const NODE_WIDTH = 268;
const DEFAULT_NODE_HEIGHT = 176;
const MIN_SCALE = 0.25;
const MAX_SCALE = 2.25;
const STORAGE_KEY = 'family_tree_canvas_v1';
const DB_NAME = 'FamilyTreeCanvasDB';
const DB_STORE = 'trees';

// ============================================================================
// 2. STATE APLIKASI UTAMA (100% CLIENT-SIDE IN-MEMORY)
// ============================================================================
const appState = {
    nodes: [],
    edges: [], // { id, type: 'spouse' | 'parent-child', source, target }
    isReadOnly: false,
    viewport: {
        x: 0,
        y: 0,
        scale: 1
    }
};

const driveState = {
    accessToken: null,
    accessTokenExpiresAt: 0,
    tokenClient: null,
    pickerReady: false,
    shareClientReady: false,
    currentDriveFileId: localStorage.getItem('ftc_drive_file_id') || null,
    currentDriveFileName: localStorage.getItem('ftc_drive_file_name') || null,
    lastKnownModifiedTime: localStorage.getItem('ftc_drive_modified_time') || null,
    isSyncing: false
};

// Variabel Interaksi UI
let activeUploadNodeId = null;
let isPanning = false;
let panStart = { x: 0, y: 0 };
let spacePressed = false;
let saveTimeout = null;
let viewportSaveTimeout = null;
let confirmCallback = null;
let pendingEncryptedEnvelope = null;
let pendingImportContext = null;
let exportDestination = { type: 'download', forceNewFile: false };
let cameraAnimationFrameId = null;

// ============================================================================
// 3. UTILITAS UMUM, TOAST & CONFIRMATION MODAL
// ============================================================================
function generateId(prefix = 'id') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

// Escapes HTML special characters for safe use in text and attribute values.
function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str).replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[c]);
}

// Returns the photo only if it is a base64 raster image data-URL, otherwise null.
const SAFE_PHOTO_RE = /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/;
function safePhotoSrc(photo) {
    return typeof photo === 'string' && SAFE_PHOTO_RE.test(photo) ? photo : null;
}

// Converts a value to a finite number, falling back to 0.
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

function showToast(message, type = 'success') {
    const toast = document.createElement('div');
    const styles = {
        success: 'bg-slate-900 text-white border-slate-700',
        info: 'bg-indigo-600 text-white border-indigo-500',
        error: 'bg-rose-600 text-white border-rose-500'
    };
    const icons = {
        success: 'check-circle-2',
        info: 'info',
        error: 'alert-circle'
    };

    toast.className = `pointer-events-auto flex items-center gap-2 px-4 py-2.5 rounded-full border shadow-xl text-xs sm:text-sm font-medium transition-all duration-300 opacity-0 translate-y-2 ${styles[type] || styles.success}`;
    toast.innerHTML = `<i data-lucide="${icons[type] || 'check-circle-2'}" class="w-4 h-4 shrink-0"></i><span>${escapeHtml(message)}</span>`;
    toastContainer.appendChild(toast);
    if (window.lucide) lucide.createIcons({ root: toast });

    requestAnimationFrame(() => {
        toast.classList.remove('opacity-0', 'translate-y-2');
    });

    setTimeout(() => {
        toast.classList.add('opacity-0', 'translate-y-2');
        setTimeout(() => toast.remove(), 300);
    }, 2800);
}

function openConfirmDialog({ title, message, confirmText = t('modal.confirmOk'), onConfirm }) {
    confirmTitleEl.textContent = title;
    confirmMessageEl.textContent = message;
    confirmOkBtn.textContent = confirmText;
    confirmCallback = onConfirm;
    confirmModal.classList.remove('hidden');
    confirmModal.classList.add('flex');
}

function closeConfirmDialog() {
    confirmModal.classList.add('hidden');
    confirmModal.classList.remove('flex');
    confirmCallback = null;
}

confirmCancelBtn.addEventListener('click', closeConfirmDialog);
confirmOkBtn.addEventListener('click', () => {
    if (typeof confirmCallback === 'function') confirmCallback();
    closeConfirmDialog();
});
confirmModal.addEventListener('pointerdown', (e) => {
    if (e.target === confirmModal) closeConfirmDialog();
});

// ============================================================================
// 4. PERSISTENCE LOKAL (INDEXEDDB + FALLBACK LOCALSTORAGE)
// ============================================================================
function openIndexedDB() {
    return new Promise((resolve, reject) => {
        if (!window.indexedDB) return reject(new Error('IndexedDB tidak didukung'));
        const request = indexedDB.open(DB_NAME, 1);
        request.onupgradeneeded = (e) => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains(DB_STORE)) {
                db.createObjectStore(DB_STORE, { keyPath: 'id' });
            }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

async function saveStateToStorage({ updateStatus = true } = {}) {
    const payload = {
        id: 'primary_tree',
        updatedAt: new Date().toISOString(),
        nodes: appState.nodes,
        edges: appState.edges,
        viewport: appState.viewport
    };

    try {
        const db = await openIndexedDB();
        await new Promise((resolve, reject) => {
            const tx = db.transaction(DB_STORE, 'readwrite');
            tx.objectStore(DB_STORE).put(payload);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
    } catch (err) {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
        } catch (lsErr) {
            console.warn('Gagal menyimpan ke localStorage:', lsErr);
        }
    }

    if (updateStatus && saveStatusEl) {
        saveStatusEl.innerHTML = `<span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span> <span>${escapeHtml(t('header.savedLocal'))}</span>`;
    }
}

async function loadStateFromStorage() {
    try {
        const db = await openIndexedDB();
        const data = await new Promise((resolve, reject) => {
            const tx = db.transaction(DB_STORE, 'readonly');
            const req = tx.objectStore(DB_STORE).get('primary_tree');
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
        if (data && Array.isArray(data.nodes)) return data;
    } catch (err) {
        // Fallback ke localStorage
    }

    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && Array.isArray(parsed.nodes)) return parsed;
        }
    } catch (err) {
        console.warn('Gagal membaca localStorage:', err);
    }
    return null;
}

// Saves the tree shortly after a change. Unless told the change cannot affect
// relationships (text edits, dragging), relation buttons are re-checked too.
function scheduleAutoSave({ relationsChanged = true } = {}) {
    if (relationsChanged) refreshRelationButtons();
    if (saveStatusEl) {
        saveStatusEl.innerHTML = `<span class="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse"></span> <span>${escapeHtml(t('header.saving'))}</span>`;
    }
    clearTimeout(saveTimeout);
    saveTimeout = setTimeout(() => {
        saveStateToStorage();
    }, 350);
}

// Perubahan kamera (pan/zoom/focus) disimpan agar posisi tampilan pulih
// setelah reload, tetapi bukan perubahan data silsilah sehingga status
// "Menyimpan..." tidak perlu ditampilkan.
function scheduleViewportSave() {
    clearTimeout(viewportSaveTimeout);
    viewportSaveTimeout = setTimeout(() => {
        saveStateToStorage({ updateStatus: false });
    }, 500);
}

// ============================================================================
// 5. CONTOH DATA KELUARGA 3 GENERASI
// ============================================================================
function getSampleFamilyData() {
    return {
        nodes: [
            // Generasi 1 (Kakek & Nenek)
            {
                id: 'node_g1_1',
                name: 'H. Ahmad Wijaya',
                years: '1948 - 2021',
                role: 'Kakek • Pensiunan Guru',
                gender: 'male',
                deceased: true,
                photo: null,
                x: -170,
                y: -260
            },
            {
                id: 'node_g1_2',
                name: 'Hj. Siti Aminah',
                years: '1952 - Sekarang',
                role: 'Nenek • Ibu Rumah Tangga',
                gender: 'female',
                photo: null,
                x: 150,
                y: -260
            },
            // Generasi 2 (Orang Tua & Paman/Bibi)
            {
                id: 'node_g2_1',
                name: 'Budi Santoso Wijaya',
                years: '1976 - Sekarang',
                role: 'Anak Pertama • Arsitek',
                gender: 'male',
                photo: null,
                x: -330,
                y: 10
            },
            {
                id: 'node_g2_2',
                name: 'Ratna Dewi Kusuma',
                years: '1979 - Sekarang',
                role: 'Menantu • Dokter Umum',
                gender: 'female',
                photo: null,
                x: -10,
                y: 10
            },
            {
                id: 'node_g2_3',
                name: 'Rina Marlina Wijaya',
                years: '1983 - Sekarang',
                role: 'Anak Kedua • Dosen',
                gender: 'female',
                photo: null,
                x: 330,
                y: 10
            },
            // Generasi 3 (Cucu)
            {
                id: 'node_g3_1',
                name: 'Dimas Pratama Wijaya',
                years: '2004 - Sekarang',
                role: 'Cucu Pertama • Mahasiswa IT',
                gender: 'male',
                photo: null,
                x: -330,
                y: 280
            },
            {
                id: 'node_g3_2',
                name: 'Nadia Putri Wijaya',
                years: '2008 - Sekarang',
                role: 'Cucu Kedua • Pelajar SMA',
                gender: 'female',
                photo: null,
                x: -10,
                y: 280
            }
        ],
        edges: [
            // Pasangan Generasi 1
            { id: 'edge_sp_1', type: 'spouse', source: 'node_g1_1', target: 'node_g1_2' },
            // Anak dari Generasi 1
            { id: 'edge_pc_1', type: 'parent-child', source: 'node_g1_1', target: 'node_g2_1' },
            { id: 'edge_pc_2', type: 'parent-child', source: 'node_g1_2', target: 'node_g2_1' },
            { id: 'edge_pc_3', type: 'parent-child', source: 'node_g1_1', target: 'node_g2_3' },
            { id: 'edge_pc_4', type: 'parent-child', source: 'node_g1_2', target: 'node_g2_3' },
            // Pasangan Generasi 2
            { id: 'edge_sp_2', type: 'spouse', source: 'node_g2_1', target: 'node_g2_2' },
            // Anak dari Generasi 2 (Cucu)
            { id: 'edge_pc_5', type: 'parent-child', source: 'node_g2_1', target: 'node_g3_1' },
            { id: 'edge_pc_6', type: 'parent-child', source: 'node_g2_2', target: 'node_g3_1' },
            { id: 'edge_pc_7', type: 'parent-child', source: 'node_g2_1', target: 'node_g3_2' },
            { id: 'edge_pc_8', type: 'parent-child', source: 'node_g2_2', target: 'node_g3_2' }
        ]
    };
}

// ============================================================================
// 6. TRANSFORMASI KAMERA KANVAS (PAN, ZOOM & DOT GRID SYNC)
// ============================================================================
function applyViewportTransform() {
    const { x, y, scale } = appState.viewport;
    viewportEl.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;

    // Sinkronkan dot-grid background dengan skala dan posisi kanvas
    const gridSpacing = 24 * scale;
    canvasContainer.style.backgroundSize = `${gridSpacing}px ${gridSpacing}px`;
    canvasContainer.style.backgroundPosition = `${x}px ${y}px`;

    if (zoomIndicator) {
        zoomIndicator.textContent = `${Math.round(scale * 100)}%`;
    }
}

function zoomAtPoint(newScale, clientX, clientY) {
    const clampedScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, newScale));
    const oldScale = appState.viewport.scale;
    if (Math.abs(clampedScale - oldScale) < 0.0001) return;

    const worldX = (clientX - appState.viewport.x) / oldScale;
    const worldY = (clientY - appState.viewport.y) / oldScale;

    appState.viewport.scale = clampedScale;
    appState.viewport.x = clientX - worldX * clampedScale;
    appState.viewport.y = clientY - worldY * clampedScale;

    applyViewportTransform();
    scheduleViewportSave();
}

function getNodeActualHeight(nodeId) {
    const el = document.getElementById(`node-el-${nodeId}`);
    return el ? el.offsetHeight : DEFAULT_NODE_HEIGHT;
}

function fitTreeToScreen(animate = true) {
    if (appState.nodes.length === 0) {
        appState.viewport = {
            x: Math.round(window.innerWidth / 2),
            y: Math.round(window.innerHeight / 2),
            scale: 1
        };
        applyViewportTransform();
        return;
    }

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    appState.nodes.forEach(node => {
        const h = getNodeActualHeight(node.id);
        minX = Math.min(minX, node.x);
        minY = Math.min(minY, node.y);
        maxX = Math.max(maxX, node.x + NODE_WIDTH);
        maxY = Math.max(maxY, node.y + h);
    });

    const treeW = Math.max(100, maxX - minX);
    const treeH = Math.max(100, maxY - minY);
    const padding = 110;

    const availW = Math.max(240, window.innerWidth - padding * 2);
    const availH = Math.max(240, window.innerHeight - padding * 2);

    const targetScale = Math.min(1.05, Math.max(MIN_SCALE, Math.min(availW / treeW, availH / treeH)));
    const centerX = minX + treeW / 2;
    const centerY = minY + treeH / 2;

    const targetX = Math.round(window.innerWidth / 2 - centerX * targetScale);
    const targetY = Math.round(window.innerHeight / 2 - centerY * targetScale);

    if (!animate) {
        appState.viewport = { x: targetX, y: targetY, scale: targetScale };
        applyViewportTransform();
        return;
    }

    cancelCameraAnimation();
    const startX = appState.viewport.x;
    const startY = appState.viewport.y;
    const startScale = appState.viewport.scale;
    const duration = 340;
    const startTime = performance.now();

    function step(now) {
        const t = Math.min((now - startTime) / duration, 1);
        const ease = 1 - Math.pow(1 - t, 3);
        appState.viewport.x = startX + (targetX - startX) * ease;
        appState.viewport.y = startY + (targetY - startY) * ease;
        appState.viewport.scale = startScale + (targetScale - startScale) * ease;
        applyViewportTransform();

        if (t < 1) {
            cameraAnimationFrameId = requestAnimationFrame(step);
        } else {
            cameraAnimationFrameId = null;
            scheduleViewportSave();
        }
    }
    cameraAnimationFrameId = requestAnimationFrame(step);
}

// ============================================================================
// 7. RENDERING KARTU NODE & GARIS RELASI SVG DINAMIS
// ============================================================================
function getGenderBadgeInfo(gender) {
    if (gender === 'male') {
        return {
            label: t('node.genderMale'),
            badgeClass: 'bg-blue-100/80 text-blue-700 border-blue-200 hover:bg-blue-200/70',
            avatarBg: 'bg-blue-100 text-blue-700 border-blue-200',
            icon: '♂'
        };
    }
    if (gender === 'female') {
        return {
            label: t('node.genderFemale'),
            badgeClass: 'bg-rose-100/80 text-rose-700 border-rose-200 hover:bg-rose-200/70',
            avatarBg: 'bg-rose-100 text-rose-700 border-rose-200',
            icon: '♀'
        };
    }
    return {
        label: t('node.chooseGender'),
        badgeClass: 'bg-amber-100 text-amber-800 border-amber-300 hover:bg-amber-200/80',
        avatarBg: 'bg-slate-100 text-slate-600 border-slate-200',
        icon: '!',
        isUnset: true
    };
}

// Pill showing whether a person is living or deceased; clicking it switches the
// status. The deceased pill is kept in PNG exports, the living one is not.
function renderLifeStatusPill(node, isReadOnly) {
    const deceased = node.deceased === true;
    const cursor = isReadOnly ? 'cursor-default' : 'cursor-pointer';
    const title = isReadOnly ? '' : `title="${escapeHtml(t(deceased ? 'node.markLivingTitle' : 'node.markDeceasedTitle'))}"`;
    if (deceased) {
        return `<button type="button" data-action="toggle-life" ${isReadOnly ? 'disabled' : ''} aria-pressed="true" class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-semibold transition shrink-0 ${cursor} bg-slate-700 text-white border-slate-700 hover:bg-slate-600" ${title}>
                <i data-lucide="flower-2" class="w-3 h-3"></i><span>${escapeHtml(t('node.lifeDeceased'))}</span>
            </button>`;
    }
    return `<button type="button" data-action="toggle-life" ${isReadOnly ? 'disabled' : ''} aria-pressed="false" class="no-export inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-semibold transition shrink-0 ${cursor} bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100" ${title}>
                <span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span><span>${escapeHtml(t('node.lifeLiving'))}</span>
            </button>`;
}

// Marks a person as deceased (true) or living (false).
function setNodeDeceased(nodeId, deceased) {
    if (appState.isReadOnly) return false;
    const node = appState.nodes.find(n => n.id === nodeId);
    if (!node || (node.deceased === true) === deceased) return false;
    node.deceased = deceased;
    renderAll();
    scheduleAutoSave({ relationsChanged: false });
    return true;
}

// Applies a gender to a node after checking it against the relationship rules.
// Returns true when the change was applied.
function setNodeGender(nodeId, gender) {
    if (appState.isReadOnly) return false;
    const node = appState.nodes.find(n => n.id === nodeId);
    if (!node || node.gender === gender) return false;

    const check = FamilyRules.canSetGender(appState.nodes, appState.edges, nodeId, gender);
    if (!check.ok) {
        showToast(t('alerts.genderChangeRefused', { reason: check.message }), 'error');
        return false;
    }

    node.gender = gender;
    renderAll();
    scheduleAutoSave();
    return true;
}

// Switches a node between male and female. Unset nodes use the gender menu instead.
function toggleNodeGender(nodeId) {
    const node = appState.nodes.find(n => n.id === nodeId);
    if (!node || !FamilyRules.isValidGender(node.gender)) return false;
    return setNodeGender(nodeId, FamilyRules.oppositeGender(node.gender));
}

function closeGenderMenus(exceptMenu = null) {
    document.querySelectorAll('[data-gender-menu]').forEach(menu => {
        if (menu !== exceptMenu) menu.classList.add('hidden');
    });
}

// Opens the male/female menu on a node card that has no gender yet.
function openGenderMenu(nodeId) {
    if (appState.isReadOnly) return;
    const menu = document.querySelector(`#node-el-${CSS.escape(nodeId)} [data-gender-menu]`);
    if (!menu) return;
    closeGenderMenus(menu);
    menu.classList.remove('hidden');
}

document.addEventListener('pointerdown', (e) => {
    if (e.target.closest('[data-gender-menu], [data-action="choose-gender"]')) return;
    closeGenderMenus();
}, true);

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeGenderMenus();
});

// ----------------------------------------------------------------------------
// Spouse status menu: opened by clicking a spouse line, sets the marriage
// status or removes the relationship edge (never the people).
// ----------------------------------------------------------------------------
let spouseStatusMenuEl = null;
let spouseStatusMenuEdgeId = null;

function getSpouseStatusMenu() {
    if (spouseStatusMenuEl) return spouseStatusMenuEl;
    const menu = document.createElement('div');
    menu.id = 'spouse-status-menu';
    menu.setAttribute('role', 'menu');
    menu.className = 'hidden fixed z-[60] min-w-[11rem] p-1 rounded-xl bg-white border border-slate-200 shadow-xl text-xs';
    menu.addEventListener('click', (e) => {
        const item = e.target.closest('[data-spouse-action]');
        if (!item || !spouseStatusMenuEdgeId) return;
        const edgeId = spouseStatusMenuEdgeId;
        closeSpouseStatusMenu();
        if (item.dataset.spouseAction === 'remove') {
            removeSpouseEdge(edgeId);
        } else {
            setSpouseStatus(edgeId, item.dataset.spouseAction);
        }
    });
    document.body.appendChild(menu);
    spouseStatusMenuEl = menu;
    return menu;
}

function openSpouseStatusMenu(edgeId, clientX, clientY) {
    if (appState.isReadOnly) return;
    const edge = appState.edges.find(e => e.id === edgeId && e.type === 'spouse');
    if (!edge) return;
    const nodeName = (id) => {
        const n = appState.nodes.find(x => x.id === id);
        return (n && n.name) || t('node.untitled');
    };
    const current = FamilyRules.getSpouseStatus(edge);
    const menu = getSpouseStatusMenu();
    const item = (status) => `
        <button type="button" role="menuitemradio" aria-checked="${status === current}" data-spouse-action="${status}"
            class="w-full flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-lg text-left font-semibold cursor-pointer transition ${status === current ? 'bg-slate-100 text-slate-900' : 'text-slate-600 hover:bg-slate-50'}">
            <span>${escapeHtml(t(`spouseStatus.${status}`))}</span>
            ${status === current ? '<span aria-hidden="true">✓</span>' : ''}
        </button>`;
    menu.innerHTML = `
        <p class="px-2.5 pt-1.5 pb-1 text-[10px] font-semibold text-slate-400 truncate max-w-[14rem]">${escapeHtml(nodeName(edge.source))} &amp; ${escapeHtml(nodeName(edge.target))}</p>
        ${FamilyRules.SPOUSE_STATUSES.map(item).join('')}
        <div class="my-1 h-px bg-slate-100"></div>
        <button type="button" role="menuitem" data-spouse-action="remove"
            class="w-full px-2.5 py-1.5 rounded-lg text-left font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer transition">
            ${escapeHtml(t('spouseStatus.remove'))}
        </button>`;
    spouseStatusMenuEdgeId = edgeId;
    menu.classList.remove('hidden');
    const rect = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(clientX + 6, window.innerWidth - rect.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(clientY + 6, window.innerHeight - rect.height - 8))}px`;
}

function closeSpouseStatusMenu() {
    if (spouseStatusMenuEl) spouseStatusMenuEl.classList.add('hidden');
    spouseStatusMenuEdgeId = null;
}

// Changes a spouse edge's status after checking the active-spouse limits.
function setSpouseStatus(edgeId, status) {
    if (appState.isReadOnly) return false;
    const edge = appState.edges.find(e => e.id === edgeId && e.type === 'spouse');
    if (!edge || FamilyRules.getSpouseStatus(edge) === status) return false;
    const check = FamilyRules.canSetSpouseStatus(appState.nodes, appState.edges, edgeId, status);
    if (!check.ok) {
        showToast(t('alerts.spouseStatusRefused', { reason: check.message }), 'error');
        return false;
    }
    edge.status = status;
    renderAll();
    scheduleAutoSave();
    showToast(t('alerts.spouseStatusChanged', { status: t(`spouseStatus.${status}`) }), 'success');
    return true;
}

// Deletes one spouse edge; both people stay in the tree.
function removeSpouseEdge(edgeId) {
    if (appState.isReadOnly) return false;
    const before = appState.edges.length;
    appState.edges = appState.edges.filter(e => !(e.id === edgeId && e.type === 'spouse'));
    if (appState.edges.length === before) return false;
    renderAll();
    scheduleAutoSave();
    showToast(t('alerts.relationshipRemoved'), 'info');
    return true;
}

edgesLayer.addEventListener('click', (e) => {
    const group = e.target.closest('[data-edge-id]');
    if (!group || appState.isReadOnly) return;
    e.stopPropagation();
    openSpouseStatusMenu(group.dataset.edgeId, e.clientX, e.clientY);
});

document.addEventListener('pointerdown', (e) => {
    if (!spouseStatusMenuEl || spouseStatusMenuEl.classList.contains('hidden')) return;
    if (spouseStatusMenuEl.contains(e.target)) return;
    closeSpouseStatusMenu();
}, true);

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeSpouseStatusMenu();
});

window.addEventListener('wheel', closeSpouseStatusMenu, { passive: true });

const SPOUSE_EDGE_HIT_WIDTH = 14;
const SPOUSE_EDGE_STYLES = {
    married: { stroke: '#f43f5e', opacity: 0.65, dash: null, markerOpacity: 1, markerFill: '#fff1f2', markerStroke: '#fda4af', markerText: '#e11d48' },
    divorced: { stroke: '#64748b', opacity: 0.75, dash: [6, 5], markerOpacity: 1, markerFill: '#f8fafc', markerStroke: '#cbd5e1', markerText: '#64748b' },
    widowed: { stroke: '#64748b', opacity: 0.35, dash: null, markerOpacity: 0.6, markerFill: '#f8fafc', markerStroke: '#cbd5e1', markerText: '#64748b' }
};

// Curve between two spouses in world coordinates, shared by the screen and PNG renderers.
// Side by side, the curve joins the facing card edges at mid-height. When another card
// sits in that path (for example a man's earlier wives between him and a later wife),
// the curve arcs over the cards instead, higher for farther partners.
function getSpouseEdgeGeometry(a, b) {
    const aIsLeft = num(a.x) <= num(b.x);
    const left = aIsLeft ? a : b;
    const right = aIsLeft ? b : a;
    const hLeft = getNodeActualHeight(left.id);
    const hRight = getNodeActualHeight(right.id);
    const lx = num(left.x), ly = num(left.y);
    const rx = num(right.x), ry = num(right.y);

    const x1 = lx + NODE_WIDTH;
    const y1 = ly + hLeft / 2;
    const x2 = rx;
    const y2 = ry + hRight / 2;

    const bandTop = Math.min(y1, y2) - 6;
    const bandBottom = Math.max(y1, y2) + 6;
    const blockers = x2 - x1 > 80 ? appState.nodes.filter(n => {
        if (n.id === left.id || n.id === right.id) return false;
        const nx = num(n.x), ny = num(n.y);
        return nx + NODE_WIDTH > x1 && nx < x2
            && ny < bandBottom && ny + getNodeActualHeight(n.id) > bandTop;
    }).length : 0;

    let p;
    if (blockers > 0) {
        // Arcs over more cards start nearer the card edges and rise higher, so arcs
        // from one person to several partners nest without crossing. The height stays
        // under the auto-layout row gap so it never passes behind the generation above.
        const level = Math.min(blockers, 4);
        const sx = lx + NODE_WIDTH * (0.92 - 0.08 * level);
        const ex = rx + NODE_WIDTH * (0.08 + 0.08 * level);
        const lift = 22 + 16 * level;
        const top = Math.min(ly, ry) - lift;
        p = { x1: sx, y1: ly, c1x: sx, c1y: top, c2x: ex, c2y: top, x2: ex, y2: ry };
    } else {
        const cpx = Math.max(36, Math.abs(x2 - x1) * 0.45);
        p = { x1, y1, c1x: x1 + cpx, c1y: y1, c2x: x2 - cpx, c2y: y2, x2, y2 };
    }
    // Point at t = 0.5 on the cubic curve, where the status marker sits.
    p.midX = (p.x1 + 3 * p.c1x + 3 * p.c2x + p.x2) / 8;
    p.midY = (p.y1 + 3 * p.c1y + 3 * p.c2y + p.y2) / 8;
    return p;
}

function renderEdges() {
    const nodeMap = new Map(appState.nodes.map(n => [n.id, n]));
    const svgParts = [];

    // 1. Spouse lines, styled by marriage status, each with a wide invisible hit path
    const spousePairs = new Map();
    const isReadOnly = Boolean(appState.isReadOnly);
    appState.edges.forEach(edge => {
        if (edge.type !== 'spouse') return;
        const a = nodeMap.get(edge.source);
        const b = nodeMap.get(edge.target);
        if (!a || !b) return;

        const pairKey = [a.id, b.id].sort().join('__');
        spousePairs.set(pairKey, [a, b]);

        const g = getSpouseEdgeGeometry(a, b);
        const status = FamilyRules.getSpouseStatus(edge);
        const style = SPOUSE_EDGE_STYLES[status];
        const d = `M ${g.x1} ${g.y1} C ${g.c1x} ${g.c1y}, ${g.c2x} ${g.c2y}, ${g.x2} ${g.y2}`;
        const tooltip = `${t(`spouseStatus.${status}`)}${isReadOnly ? '' : ` • ${t('spouseStatus.clickHint')}`}`;
        const hitEvents = isReadOnly ? 'none' : 'stroke';
        const markerEvents = isReadOnly ? 'none' : 'all';

        svgParts.push(`
            <g class="spouse-edge" data-edge-id="${escapeHtml(edge.id)}" data-status="${status}" style="cursor:${isReadOnly ? 'default' : 'pointer'}">
                <title>${escapeHtml(tooltip)}</title>
                <path d="${d}" fill="none" stroke="transparent" stroke-width="${SPOUSE_EDGE_HIT_WIDTH}" pointer-events="${hitEvents}" class="spouse-edge-hit" />
                <path d="${d}" fill="none" stroke="${style.stroke}" stroke-width="2.2" stroke-opacity="${style.opacity}"${style.dash ? ` stroke-dasharray="${style.dash.join(' ')}"` : ''} pointer-events="none" class="spouse-edge-path" />
                <g opacity="${style.markerOpacity}">
                    <circle cx="${g.midX}" cy="${g.midY}" r="9" fill="${style.markerFill}" stroke="${style.markerStroke}" stroke-width="1.5" pointer-events="${markerEvents}" />
                    <text x="${g.midX}" y="${g.midY + 3.5}" text-anchor="middle" font-size="10" fill="${style.markerText}" pointer-events="none">♥</text>
                </g>
            </g>
        `);
    });

    // 2. Gambar garis orang tua -> anak (parent-child)
    // Kelompokkan orang tua dari setiap anak agar jika punya 2 orang tua yang berpasangan, garis turun dari titik tengah pasangan
    const childParentsMap = new Map();
    appState.edges.forEach(edge => {
        if (edge.type !== 'parent-child') return;
        if (!nodeMap.has(edge.source) || !nodeMap.has(edge.target)) return;
        if (!childParentsMap.has(edge.target)) {
            childParentsMap.set(edge.target, []);
        }
        childParentsMap.get(edge.target).push(edge.source);
    });

    childParentsMap.forEach((parentIds, childId) => {
        const child = nodeMap.get(childId);
        if (!child) return;

        const targetX = num(child.x) + NODE_WIDTH / 2;
        const targetY = num(child.y);

        // Cek apakah 2 orang tua adalah pasangan
        let usedCombinedCouple = false;
        if (parentIds.length >= 2) {
            for (let i = 0; i < parentIds.length; i++) {
                for (let j = i + 1; j < parentIds.length; j++) {
                    const key = [parentIds[i], parentIds[j]].sort().join('__');
                    if (spousePairs.has(key)) {
                        const p1 = nodeMap.get(parentIds[i]);
                        const p2 = nodeMap.get(parentIds[j]);
                        const h1 = getNodeActualHeight(p1.id);
                        const h2 = getNodeActualHeight(p2.id);

                        const startX = ((num(p1.x) + NODE_WIDTH / 2) + (num(p2.x) + NODE_WIDTH / 2)) / 2;
                        const startY = Math.max(num(p1.y) + h1 / 2, num(p2.y) + h2 / 2);
                        const midY = startY + (targetY - startY) * 0.52;

                        const d = `M ${startX} ${startY} C ${startX} ${midY}, ${targetX} ${midY}, ${targetX} ${targetY}`;
                        svgParts.push(`
                            <g>
                                <path d="${d}" fill="none" stroke="#6366f1" stroke-width="2.2" stroke-opacity="0.65" />
                                <circle cx="${targetX}" cy="${targetY}" r="3.5" fill="#6366f1" />
                            </g>
                        `);
                        usedCombinedCouple = true;
                        break;
                    }
                }
                if (usedCombinedCouple) break;
            }
        }

        if (!usedCombinedCouple) {
            parentIds.forEach(pid => {
                const parent = nodeMap.get(pid);
                if (!parent) return;
                const hP = getNodeActualHeight(parent.id);
                const startX = num(parent.x) + NODE_WIDTH / 2;
                const startY = num(parent.y) + hP;
                const midY = startY + (targetY - startY) * 0.5;
                const d = `M ${startX} ${startY} C ${startX} ${midY}, ${targetX} ${midY}, ${targetX} ${targetY}`;
                svgParts.push(`
                    <g>
                        <path d="${d}" fill="none" stroke="#6366f1" stroke-width="2.2" stroke-opacity="0.65" />
                        <circle cx="${targetX}" cy="${targetY}" r="3.5" fill="#6366f1" />
                    </g>
                `);
            });
        }
    });

    edgesLayer.innerHTML = svgParts.join('');
}

function createNodeElement(node) {
    const isReadOnly = Boolean(appState.isReadOnly);
    const el = document.createElement('div');
    el.id = `node-el-${node.id}`;
    el.className = 'family-node shadow-node p-3.5 select-none';
    el.dataset.nodeId = node.id;
    el.dataset.gender = FamilyRules.isValidGender(node.gender) ? node.gender : 'unset';
    el.classList.toggle('is-deceased', node.deceased === true);
    el.style.left = `${node.x}px`;
    el.style.top = `${node.y}px`;

    const genderInfo = getGenderBadgeInfo(node.gender);
    const initials = (node.name || 'A')
        .split(' ')
        .slice(0, 2)
        .map(w => w[0])
        .join('')
        .toUpperCase();

    const roInputAttr = isReadOnly ? 'readonly tabindex="-1"' : '';
    const roInputClass = isReadOnly ? 'pointer-events-none' : '';
    const photoSrc = safePhotoSrc(node.photo);

    el.innerHTML = `
        <!-- Top Accent Bar -->
        <div class="node-accent-bar absolute top-0 left-4 right-4 h-1 rounded-b-full opacity-80"></div>

        <!-- Header Kartu: Toggle Gender, Status Hidup/Wafat & Hapus -->
        <div class="flex items-center justify-between gap-2 mb-2.5">
            <div class="flex items-center gap-1.5 min-w-0">
            ${genderInfo.isUnset ? `
            <button type="button" data-action="choose-gender" ${isReadOnly ? 'disabled' : ''} aria-haspopup="menu" class="no-export inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-semibold transition ${isReadOnly ? 'cursor-default' : 'cursor-pointer'} ${genderInfo.badgeClass}" title="${escapeHtml(t('node.chooseGenderTitle'))}">
                <i data-lucide="alert-triangle" class="w-3 h-3"></i>
                <span>${genderInfo.label}</span>
            </button>
            ${isReadOnly ? '' : `
            <div data-gender-menu role="menu" class="no-export hidden absolute left-3 top-10 z-30 flex gap-1 p-1 rounded-xl bg-white border border-slate-200 shadow-xl">
                <button type="button" role="menuitem" data-action="set-gender" data-gender="male" class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer transition bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100">
                    <span>♂</span><span>${escapeHtml(t('node.genderMale'))}</span>
                </button>
                <button type="button" role="menuitem" data-action="set-gender" data-gender="female" class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer transition bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100">
                    <span>♀</span><span>${escapeHtml(t('node.genderFemale'))}</span>
                </button>
            </div>`}` : `
            <button type="button" data-action="toggle-gender" ${isReadOnly ? 'disabled' : ''} class="no-export inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-semibold transition ${isReadOnly ? 'cursor-default' : 'cursor-pointer'} ${genderInfo.badgeClass}" ${isReadOnly ? '' : `title="${escapeHtml(t('node.toggleGenderTitle'))}"`}>
                <span>${genderInfo.icon}</span>
                <span>${genderInfo.label}</span>
            </button>`}
            ${renderLifeStatusPill(node, isReadOnly)}
            </div>
            ${isReadOnly ? '' : `
            <button type="button" data-action="delete-node" class="no-export p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer" title="${escapeHtml(t('node.deleteTitle'))}">
                <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
            </button>`}
        </div>

        <!-- Konten Utama: Avatar + Direct Inline Inputs -->
        <div class="flex items-start gap-3">
            <!-- Avatar dengan Upload & Kompresi Lokal -->
            <button type="button" data-action="upload-avatar" ${isReadOnly ? 'disabled' : ''} class="group relative w-12 h-12 rounded-2xl border overflow-hidden flex items-center justify-center shrink-0 transition ${isReadOnly ? 'cursor-default' : 'cursor-pointer'} ${genderInfo.avatarBg}" ${isReadOnly ? '' : `title="${escapeHtml(t('node.uploadAvatarTitle'))}"`}>
                ${photoSrc
                    ? `<img src="${escapeHtml(photoSrc)}" alt="${escapeHtml(node.name)}" class="w-full h-full object-cover">`
                    : `<span class="font-display font-bold text-sm">${escapeHtml(initials) || '?'}</span>`
                }
                ${isReadOnly ? '' : `
                <div class="no-export absolute inset-0 bg-slate-900/50 text-white opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                    <i data-lucide="camera" class="w-4 h-4"></i>
                </div>`}
            </button>

            <!-- Direct Inline Editing Fields -->
            <div class="flex-1 min-w-0 space-y-1">
                <input type="text" data-field="name" value="${escapeHtml(node.name)}" ${roInputAttr} placeholder="${escapeHtml(t('node.namePlaceholder'))}" class="inline-input ${roInputClass} font-display font-bold text-sm text-slate-900 leading-snug" />
                <input type="text" data-field="years" value="${escapeHtml(node.years)}" ${roInputAttr} placeholder="${escapeHtml(t('node.yearsPlaceholder'))}" class="inline-input ${roInputClass} text-[11px] font-medium text-slate-500" />
                <input type="text" data-field="role" value="${escapeHtml(node.role)}" ${roInputAttr} placeholder="${escapeHtml(t('node.rolePlaceholder'))}" class="inline-input ${roInputClass} text-[11px] text-slate-600" />
            </div>
        </div>

        ${isReadOnly ? '' : `
        <!-- Quick Relation Action Buttons (Disembunyikan saat Export PNG) -->
        <div class="no-export grid grid-cols-3 gap-1.5 mt-3 pt-2.5 border-t border-slate-100">
            <button type="button" data-action="add-parent" class="relation-btn flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-lg bg-slate-50 hover:bg-indigo-50 text-slate-600 hover:text-indigo-700 border border-slate-200/70 hover:border-indigo-200 text-[10px] font-semibold transition cursor-pointer whitespace-nowrap" title="${escapeHtml(t('node.addParentTitle'))}">
                <span>${escapeHtml(t('node.addParent'))}</span>
            </button>
            <button type="button" data-action="add-spouse" class="relation-btn flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-lg bg-slate-50 hover:bg-rose-50 text-slate-600 hover:text-rose-700 border border-slate-200/70 hover:border-rose-200 text-[10px] font-semibold transition cursor-pointer whitespace-nowrap" title="${escapeHtml(t('node.addSpouseTitle'))}">
                <span>${escapeHtml(t('node.addSpouse'))}</span>
            </button>
            <button type="button" data-action="add-child" class="relation-btn flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-lg bg-slate-50 hover:bg-emerald-50 text-slate-600 hover:text-emerald-700 border border-slate-200/70 hover:border-emerald-200 text-[10px] font-semibold transition cursor-pointer whitespace-nowrap" title="${escapeHtml(t('node.addChildTitle'))}">
                <span>${escapeHtml(t('node.addChild'))}</span>
            </button>
        </div>`}
    `;

    // Event: Direct Inline Input Updates
    el.querySelectorAll('.inline-input').forEach(input => {
        input.addEventListener('pointerdown', (e) => {
            if (!appState.isReadOnly) e.stopPropagation();
        });
        input.addEventListener('input', (e) => {
            if (appState.isReadOnly) return;
            const field = e.target.dataset.field;
            node[field] = e.target.value;
            if (field === 'name' && !node.photo) {
                const avatarSpan = el.querySelector('[data-action="upload-avatar"] span');
                if (avatarSpan) {
                    const newInitials = (node.name || 'A')
                        .split(' ')
                        .slice(0, 2)
                        .map(w => w[0])
                        .join('')
                        .toUpperCase();
                    avatarSpan.textContent = newInitials || '?';
                }
            }
            if (field === 'name') {
                refreshRelationButtons([node.id, ...FamilyRules.getChildren(appState.nodes, appState.edges, node.id)]);
            }
            scheduleAutoSave({ relationsChanged: false });
        });
    });

    // Event: Quick Buttons on Card
    el.querySelectorAll('[data-action]').forEach(btn => {
        btn.addEventListener('pointerdown', (e) => {
            if (!appState.isReadOnly) e.stopPropagation();
        });
        btn.addEventListener('click', (e) => {
            if (appState.isReadOnly) return;
            e.stopPropagation();
            const action = btn.dataset.action;
            if (action === 'toggle-gender') {
                toggleNodeGender(node.id);
            } else if (action === 'choose-gender') {
                const menu = el.querySelector('[data-gender-menu]');
                if (menu && menu.classList.contains('hidden')) {
                    openGenderMenu(node.id);
                } else {
                    closeGenderMenus();
                }
            } else if (action === 'set-gender') {
                closeGenderMenus();
                setNodeGender(node.id, btn.dataset.gender);
            } else if (action === 'toggle-life') {
                setNodeDeceased(node.id, node.deceased !== true);
            } else if (action === 'delete-node') {
                deleteNode(node.id);
            } else if (action === 'upload-avatar') {
                activeUploadNodeId = node.id;
                avatarUploadInput.value = '';
                avatarUploadInput.click();
            } else if (action === 'add-parent') {
                addRelatedNode(node.id, 'parent');
            } else if (action === 'add-spouse') {
                addRelatedNode(node.id, 'spouse');
            } else if (action === 'add-child') {
                addRelatedNode(node.id, 'child');
            }
        });
    });

    // Event: Drag-and-Drop Kartu Node
    let isDraggingNode = false;
    let dragStartMouse = { x: 0, y: 0 };
    let dragStartNodePos = { x: 0, y: 0 };

    el.addEventListener('pointerdown', (e) => {
        if (appState.isReadOnly) return;
        if (e.button !== 0 || spacePressed) return;
        if (e.target.closest('input') || e.target.closest('button')) return;

        e.stopPropagation();
        cancelCameraAnimation();
        isDraggingNode = true;
        el.classList.add('is-dragging');
        el.classList.remove('is-animating');
        dragStartMouse = { x: e.clientX, y: e.clientY };
        dragStartNodePos = { x: node.x, y: node.y };
        el.setPointerCapture(e.pointerId);
    });

    el.addEventListener('pointermove', (e) => {
        if (!isDraggingNode) return;
        const dx = (e.clientX - dragStartMouse.x) / appState.viewport.scale;
        const dy = (e.clientY - dragStartMouse.y) / appState.viewport.scale;
        node.x = Math.round(dragStartNodePos.x + dx);
        node.y = Math.round(dragStartNodePos.y + dy);
        el.style.left = `${node.x}px`;
        el.style.top = `${node.y}px`;
        renderEdges();
    });

    const finishNodeDrag = (e) => {
        if (!isDraggingNode) return;
        isDraggingNode = false;
        el.classList.remove('is-dragging');
        if (el.hasPointerCapture(e.pointerId)) {
            el.releasePointerCapture(e.pointerId);
        }
        scheduleAutoSave({ relationsChanged: false });
    };

    el.addEventListener('pointerup', finishNodeDrag);
    el.addEventListener('pointercancel', finishNodeDrag);

    return el;
}

function applyReadOnlyState() {
    const isReadOnly = Boolean(appState.isReadOnly);
    const readonlyBadge = document.getElementById('readonly-badge');
    const btnAutoLayout = document.getElementById('btn-auto-layout');
    const editDivider = document.getElementById('toolbar-divider-edit');
    const btnDriveSave = document.getElementById('btn-drive-save');
    const btnDriveQuickSync = document.getElementById('btn-drive-quicksync');

    if (isReadOnly) {
        closeSpouseStatusMenu();
        closeChoiceMenu();
    }
    if (readonlyBadge) {
        readonlyBadge.classList.toggle('hidden', !isReadOnly);
        readonlyBadge.classList.toggle('inline-flex', isReadOnly);
    }
    if (btnAutoLayout) btnAutoLayout.classList.toggle('hidden', isReadOnly);
    if (editDivider) editDivider.classList.toggle('hidden', isReadOnly);
    if (btnDriveSave) btnDriveSave.classList.toggle('hidden', isReadOnly);
    if (btnDriveQuickSync) btnDriveQuickSync.classList.toggle('hidden', isReadOnly);
}

function renderAll() {
    nodesLayer.innerHTML = '';
    appState.nodes.forEach(node => {
        nodesLayer.appendChild(createNodeElement(node));
    });
    if (window.lucide) lucide.createIcons({ root: nodesLayer });
    renderEdges();
    refreshRelationButtons();
    updateStatsCounter();
    applyReadOnlyState();
}

// Rule problems found in the current tree (data saved by older versions can
// break the family rules). While any remain, the tree is re-checked after each
// relation change, and relation-adding actions on the affected people are refused.
let treeRuleIssues = [];
let ruleBlockedNodeIds = new Set();

function setTreeRuleIssues(issues) {
    treeRuleIssues = Array.isArray(issues) ? issues : [];
    ruleBlockedNodeIds = new Set(treeRuleIssues.flatMap(issue => issue.nodeIds || []));
}

function refreshTreeRuleIssues() {
    if (treeRuleIssues.length === 0) return;
    setTreeRuleIssues(FamilyRules.validateTree(appState.nodes, appState.edges));
}

// The first rule problem involving any of the given people, as a failed
// check result, or null when none of them is affected.
function getRuleBlock(...nodeIds) {
    const ids = nodeIds.filter(id => id && ruleBlockedNodeIds.has(id));
    if (ids.length === 0) return null;
    const issue = treeRuleIssues.find(i => (i.nodeIds || []).some(id => ids.includes(id)));
    if (!issue) return null;
    return { ok: false, code: 'TREE_RULE_ISSUE', nodeIds: issue.nodeIds, message: t('rules.blockedByIssue', { reason: issue.message }) };
}

// Re-checks each card's relation buttons against the current tree: a button the
// family rules refuse is marked disabled and its tooltip gives the reason.
// Pass node ids to refresh only those cards.
function refreshRelationButtons(nodeIds = null) {
    refreshTreeRuleIssues();
    if (appState.isReadOnly) return;
    const setState = (btn, check, okTitle) => {
        if (!btn) return;
        btn.setAttribute('aria-disabled', String(!check.ok));
        btn.title = check.ok ? okTitle : check.message;
    };
    const ids = nodeIds || appState.nodes.map(n => n.id);
    ids.forEach(id => {
        const node = appState.nodes.find(n => n.id === id);
        const card = document.getElementById(`node-el-${id}`);
        if (!node || !card) return;
        const block = getRuleBlock(id);
        const genderCheck = block || (FamilyRules.isValidGender(node.gender)
            ? { ok: true }
            : { ok: false, message: t('rules.genderRequired', { name: nodeDisplayName(node) }) });
        const parentCheck = genderCheck.ok ? FamilyRules.canAddParent(appState.nodes, appState.edges, id) : genderCheck;
        const spouseCheck = block || FamilyRules.canAddSpouse(appState.nodes, appState.edges, id);

        setState(card.querySelector('[data-action="add-parent"]'), parentCheck, t('node.addParentTitle'));
        setState(card.querySelector('[data-action="add-spouse"]'), spouseCheck, t('node.addSpouseTitle'));
        setState(card.querySelector('[data-action="add-child"]'), genderCheck, t('node.addChildTitle'));
    });
}

function updateStatsCounter() {
    if (statsCounterEl) {
        statsCounterEl.textContent = t('header.memberCount', { count: appState.nodes.length });
    }
}

// ============================================================================
// 8. MANIPULASI NODE & RELASI (TAMBAH ORTU, PASANGAN, ANAK, HAPUS)
// ============================================================================
// Builds the single starting person of an empty tree, with gender unset.
function createRootNode() {
    return {
        id: generateId('node'),
        name: t('node.resetInitialName'),
        years: t('node.resetInitialYears'),
        role: t('node.resetInitialRole'),
        gender: '',
        deceased: false,
        photo: null,
        x: 0,
        y: 0
    };
}

// First x at or to the right of startX where a card fits in the row at y,
// keeping `gap` pixels from every other card in that row.
function findFreeSlotX(startX, y, gap = 64) {
    const rowTop = y - DEFAULT_NODE_HEIGHT;
    const rowBottom = y + DEFAULT_NODE_HEIGHT;
    let slotX = startX;
    let moved = true;
    while (moved) {
        moved = false;
        for (const n of appState.nodes) {
            if (n.y > rowTop && n.y < rowBottom
                && n.x < slotX + NODE_WIDTH + gap && n.x + NODE_WIDTH + gap > slotX) {
                slotX = n.x + NODE_WIDTH + gap;
                moved = true;
            }
        }
    }
    return Math.round(slotX);
}

function createPersonNode(name, gender, x, y) {
    return { id: generateId('node'), name, years: '', role: '', gender: gender || '', deceased: false, photo: null, x: Math.round(x), y: Math.round(y) };
}

function nodeDisplayName(node) {
    return (node && node.name) || t('node.untitled');
}

function parentRoleLabel(gender) {
    return gender === 'female' ? t('choice.mother') : t('choice.father');
}

// Spouses of a node as { node, edge, active }, active marriages first, each group in creation order.
function getOrderedSpouses(nodeId) {
    const list = FamilyRules.getSpouseEdges(appState.nodes, appState.edges, nodeId)
        .map((edge, order) => ({
            edge,
            order,
            active: FamilyRules.isActiveSpouseEdge(edge),
            node: appState.nodes.find(n => n.id === (edge.source === nodeId ? edge.target : edge.source))
        }))
        .filter(s => s.node);
    return list.sort((a, b) => (a.active === b.active ? a.order - b.order : a.active ? -1 : 1));
}

function commitRelationChange(message) {
    renderAll();
    scheduleAutoSave();
    showToast(message, 'success');
}

// Entry point for the card's Add parent / Add spouse / Add child buttons.
function addRelatedNode(anchorNodeId, relationType) {
    if (appState.isReadOnly) return;
    const anchor = appState.nodes.find(n => n.id === anchorNodeId);
    if (!anchor) return;

    const block = getRuleBlock(anchor.id);
    if (block) {
        showToast(block.message, 'error');
        return;
    }

    if (!FamilyRules.isValidGender(anchor.gender)) {
        showToast(t('alerts.genderRequired', { name: nodeDisplayName(anchor) }), 'error');
        openGenderMenu(anchor.id);
        return;
    }

    if (relationType === 'parent') startAddParent(anchor);
    else if (relationType === 'spouse') addSpouseNode(anchor);
    else if (relationType === 'child') startAddChild(anchor);
}

function addSpouseNode(anchor) {
    const check = FamilyRules.canAddSpouse(appState.nodes, appState.edges, anchor.id);
    if (!check.ok) {
        showToast(check.message, 'error');
        return;
    }
    const x = findFreeSlotX(anchor.x + NODE_WIDTH + 64, anchor.y);
    const newNode = createPersonNode(t('node.newSpouseName'), check.gender, x, anchor.y);
    appState.nodes.push(newNode);
    appState.edges.push({ id: generateId('edge'), type: 'spouse', source: anchor.id, target: newNode.id, status: 'married' });
    commitRelationChange(t('alerts.relationAdded', { relation: t('node.relationSpouse') }));
}

// Adds a parent. With one parent already, that parent's spouses of the needed
// gender are offered first, before creating a new person.
function startAddParent(anchor) {
    const check = FamilyRules.canAddParent(appState.nodes, appState.edges, anchor.id);
    if (!check.ok) {
        showToast(check.message, 'error');
        if (check.code === 'PARENT_GENDER_REQUIRED') openGenderMenu(check.nodeIds[1]);
        return;
    }

    const parentIds = FamilyRules.getParents(appState.nodes, appState.edges, anchor.id);
    const existingParent = parentIds.length === 1 ? appState.nodes.find(n => n.id === parentIds[0]) : null;
    const role = parentRoleLabel(check.gender);

    const candidates = existingParent
        ? getOrderedSpouses(existingParent.id).filter(s => s.node.gender === check.gender
            && FamilyRules.canLinkParent(appState.nodes, appState.edges, s.node.id, anchor.id).ok)
        : [];

    if (candidates.length === 0) {
        createNewParent(anchor.id);
        return;
    }

    openChoiceMenu({
        anchorEl: getCardActionButton(anchor.id, 'add-parent'),
        title: t('choice.parentChooserTitle', { role, name: nodeDisplayName(anchor) }),
        items: [
            ...candidates.map(s => ({
                label: t('choice.linkExistingParent', { name: nodeDisplayName(s.node), role }),
                hint: t(`spouseStatus.${FamilyRules.getSpouseStatus(s.edge)}`),
                onSelect: () => linkExistingParent(anchor.id, s.node.id)
            })),
            { label: t('choice.addNewParent', { role }), tone: 'primary', onSelect: () => createNewParent(anchor.id) }
        ]
    });
}

function linkExistingParent(childId, parentId) {
    if (appState.isReadOnly) return;
    const check = getRuleBlock(parentId, childId) || FamilyRules.canLinkParent(appState.nodes, appState.edges, parentId, childId);
    if (!check.ok) {
        showToast(check.message, 'error');
        return;
    }
    const parent = appState.nodes.find(n => n.id === parentId);
    appState.edges.push({ id: generateId('edge'), type: 'parent-child', source: parentId, target: childId });
    commitRelationChange(t('alerts.parentLinked', { name: nodeDisplayName(parent), role: parentRoleLabel(parent.gender) }));
}

// Creates a new parent of the needed gender. Beside an existing parent, the two
// become spouses only when both are allowed another active spouse.
function createNewParent(childId) {
    if (appState.isReadOnly) return;
    const child = appState.nodes.find(n => n.id === childId);
    if (!child) return;
    const check = getRuleBlock(childId) || FamilyRules.canAddParent(appState.nodes, appState.edges, childId);
    if (!check.ok) {
        showToast(check.message, 'error');
        return;
    }

    const parentIds = FamilyRules.getParents(appState.nodes, appState.edges, childId);
    const existingParent = parentIds.length === 1 ? appState.nodes.find(n => n.id === parentIds[0]) : null;

    let x;
    let y;
    if (existingParent) {
        y = existingParent.y;
        x = findFreeSlotX(existingParent.x + NODE_WIDTH + 64, y);
    } else {
        y = child.y - DEFAULT_NODE_HEIGHT - 95;
        x = findFreeSlotX(child.x - 150, y);
    }

    const newNode = createPersonNode(t('node.newParentName'), check.gender, x, y);
    appState.nodes.push(newNode);
    appState.edges.push({ id: generateId('edge'), type: 'parent-child', source: newNode.id, target: childId });

    if (existingParent
        && FamilyRules.canAddSpouse(appState.nodes, appState.edges, existingParent.id).ok
        && FamilyRules.canAddSpouse(appState.nodes, appState.edges, newNode.id).ok) {
        appState.edges.push({ id: generateId('edge'), type: 'spouse', source: existingParent.id, target: newNode.id, status: 'married' });
    }

    commitRelationChange(t('alerts.relationAdded', { relation: t('node.relationParent') }));
}

// Adds a child. A woman's child also goes to her active husband; a man's child
// goes to his only wife, or the user picks the mother when he has had more than one.
function startAddChild(anchor) {
    const spouses = getOrderedSpouses(anchor.id);

    if (anchor.gender === 'female') {
        const husband = spouses.find(s => s.active);
        createChildNode(anchor.id, husband ? husband.node.id : null);
        return;
    }

    if (spouses.length === 0) {
        createChildNode(anchor.id, null);
        return;
    }
    if (spouses.length === 1 && spouses[0].active) {
        createChildNode(anchor.id, spouses[0].node.id);
        return;
    }

    openChoiceMenu({
        anchorEl: getCardActionButton(anchor.id, 'add-child'),
        title: t('choice.childChooserTitle', { name: nodeDisplayName(anchor) }),
        items: [
            ...spouses.map(s => ({
                label: nodeDisplayName(s.node),
                hint: t(`spouseStatus.${FamilyRules.getSpouseStatus(s.edge)}`),
                onSelect: () => createChildNode(anchor.id, s.node.id)
            })),
            { label: t('choice.motherUnknown'), tone: 'muted', onSelect: () => createChildNode(anchor.id, null) }
        ]
    });
}

// Creates a child of the anchor and, when given, of a second parent, placed
// below the midpoint of its parents in the first free slot.
function createChildNode(anchorId, otherParentId) {
    if (appState.isReadOnly) return;
    const anchor = appState.nodes.find(n => n.id === anchorId);
    if (!anchor) return;
    const other = otherParentId ? appState.nodes.find(n => n.id === otherParentId) : null;
    const parents = other ? [anchor, other] : [anchor];
    const block = getRuleBlock(...parents.map(p => p.id));
    if (block) {
        showToast(block.message, 'error');
        return;
    }

    const y = Math.max(...parents.map(p => p.y)) + DEFAULT_NODE_HEIGHT + 95;
    const midX = parents.reduce((sum, p) => sum + p.x, 0) / parents.length;
    const newNode = createPersonNode(t('node.newChildName'), '', 0, y);
    newNode.x = findFreeSlotX(midX, y);

    appState.nodes.push(newNode);
    parents.forEach(p => {
        appState.edges.push({ id: generateId('edge'), type: 'parent-child', source: p.id, target: newNode.id });
    });
    commitRelationChange(t('alerts.relationAdded', { relation: t('node.relationChild') }));
}

// ----------------------------------------------------------------------------
// Choice menu: a small popover next to a card button listing options to pick.
// ----------------------------------------------------------------------------
let choiceMenuEl = null;
let choiceMenuItems = [];

function getCardActionButton(nodeId, action) {
    return document.querySelector(`#node-el-${CSS.escape(nodeId)} [data-action="${action}"]`);
}

function closeChoiceMenu() {
    if (choiceMenuEl) choiceMenuEl.classList.add('hidden');
    choiceMenuItems = [];
}

function openChoiceMenu({ anchorEl, title, items }) {
    if (appState.isReadOnly || items.length === 0) return;
    if (!choiceMenuEl) {
        choiceMenuEl = document.createElement('div');
        choiceMenuEl.id = 'relation-choice-menu';
        choiceMenuEl.setAttribute('role', 'menu');
        choiceMenuEl.className = 'hidden fixed z-[60] min-w-[11rem] max-w-[18rem] p-1 rounded-xl bg-white border border-slate-200 shadow-xl text-xs';
        choiceMenuEl.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-choice-index]');
            if (!btn) return;
            const item = choiceMenuItems[Number(btn.dataset.choiceIndex)];
            closeChoiceMenu();
            if (item) item.onSelect();
        });
        document.body.appendChild(choiceMenuEl);
    }

    const toneClass = {
        primary: 'text-indigo-700 hover:bg-indigo-50',
        muted: 'text-slate-500 hover:bg-slate-50',
        default: 'text-slate-700 hover:bg-slate-50'
    };
    choiceMenuItems = items;
    choiceMenuEl.innerHTML = `
        <p class="px-2.5 pt-1.5 pb-1 text-[10px] font-semibold text-slate-400">${escapeHtml(title)}</p>
        ${items.map((item, i) => `
            ${item.tone ? '<div class="my-1 h-px bg-slate-100"></div>' : ''}
            <button type="button" role="menuitem" data-choice-index="${i}"
                class="w-full flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-lg text-left font-semibold cursor-pointer transition ${toneClass[item.tone] || toneClass.default}">
                <span class="truncate">${escapeHtml(item.label)}</span>
                ${item.hint ? `<span class="shrink-0 text-[10px] font-medium text-slate-400">${escapeHtml(item.hint)}</span>` : ''}
            </button>`).join('')}`;

    choiceMenuEl.classList.remove('hidden');
    const menuRect = choiceMenuEl.getBoundingClientRect();
    const anchorRect = anchorEl ? anchorEl.getBoundingClientRect()
        : { left: window.innerWidth / 2, right: window.innerWidth / 2, top: window.innerHeight / 2, bottom: window.innerHeight / 2 };
    const below = anchorRect.bottom + 6;
    const top = below + menuRect.height <= window.innerHeight - 8 ? below : anchorRect.top - menuRect.height - 6;
    choiceMenuEl.style.left = `${Math.max(8, Math.min(anchorRect.left, window.innerWidth - menuRect.width - 8))}px`;
    choiceMenuEl.style.top = `${Math.max(8, top)}px`;
    const first = choiceMenuEl.querySelector('[data-choice-index]');
    if (first) first.focus({ preventScroll: true });
}

document.addEventListener('pointerdown', (e) => {
    if (!choiceMenuEl || choiceMenuEl.classList.contains('hidden')) return;
    if (choiceMenuEl.contains(e.target)) return;
    closeChoiceMenu();
}, true);

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeChoiceMenu();
});

window.addEventListener('wheel', closeChoiceMenu, { passive: true });

function deleteNode(nodeId) {
    if (appState.isReadOnly) return;
    if (!appState.nodes.some(n => n.id === nodeId)) return;
    if (appState.nodes.length <= 1) {
        showToast(t('alerts.lastNodeDeleteBlocked'), 'error');
        return;
    }
    appState.nodes = appState.nodes.filter(n => n.id !== nodeId);
    appState.edges = appState.edges.filter(e => e.source !== nodeId && e.target !== nodeId);
    renderAll();
    scheduleAutoSave();
    showToast(t('alerts.memberDeleted'), 'info');
}

// ============================================================================
// 9. KOMPRESI FOTO PROFIL SISI KLIEN (MAX 200x200px JPEG)
// ============================================================================
const MAX_AVATAR_BYTES = 15 * 1024 * 1024;
const MAX_AVATAR_PIXELS = 12000 * 12000;

avatarUploadInput.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file || !activeUploadNodeId) return;

    const targetNode = appState.nodes.find(n => n.id === activeUploadNodeId);
    if (!targetNode) return;

    if (!file.type.startsWith('image/') || file.size > MAX_AVATAR_BYTES) {
        showToast(t('alerts.avatarInvalid'), 'error');
        return;
    }

    const reader = new FileReader();
    reader.onload = (ev) => {
        const img = new Image();
        img.onerror = () => showToast(t('alerts.avatarInvalid'), 'error');
        img.onload = () => {
            if (img.width * img.height > MAX_AVATAR_PIXELS) {
                showToast(t('alerts.avatarInvalid'), 'error');
                return;
            }
            const MAX_SIZE = 200;
            const canvas = document.createElement('canvas');
            canvas.width = MAX_SIZE;
            canvas.height = MAX_SIZE;
            const ctx = canvas.getContext('2d');

            // Center crop persegi agar foto tidak gepeng
            const minSide = Math.min(img.width, img.height);
            const sx = (img.width - minSide) / 2;
            const sy = (img.height - minSide) / 2;

            ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, MAX_SIZE, MAX_SIZE);
            targetNode.photo = canvas.toDataURL('image/jpeg', 0.82);

            renderAll();
            scheduleAutoSave();
            showToast(t('alerts.avatarUpdated'), 'success');
        };
        img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
});

// ============================================================================
// 10. AUTO-LAYOUT HIERARKIS ANTI-TUMPUK ("RAPIKAN POSISI")
// ============================================================================
function runAutoLayout() {
    if (appState.isReadOnly || appState.nodes.length === 0) return;

    const nodeIds = appState.nodes.map(n => n.id);
    const levelMap = new Map(nodeIds.map(id => [id, 0]));

    // Propagasi level generasi: anak selalu minimal +1 di bawah orang tua, pasangan sejajar
    let changed = true;
    let guard = 0;
    while (changed && guard < 50) {
        changed = false;
        guard++;

        appState.edges.forEach(edge => {
            if (edge.type === 'parent-child') {
                const pLvl = levelMap.get(edge.source) ?? 0;
                const cLvl = levelMap.get(edge.target) ?? 0;
                if (cLvl < pLvl + 1) {
                    levelMap.set(edge.target, pLvl + 1);
                    changed = true;
                }
            } else if (edge.type === 'spouse') {
                const l1 = levelMap.get(edge.source) ?? 0;
                const l2 = levelMap.get(edge.target) ?? 0;
                const maxL = Math.max(l1, l2);
                if (l1 !== maxL) {
                    levelMap.set(edge.source, maxL);
                    changed = true;
                }
                if (l2 !== maxL) {
                    levelMap.set(edge.target, maxL);
                    changed = true;
                }
            }
        });
    }

    // Kelompokkan per generasi dan rapatkan pasangan agar berdampingan
    const generations = new Map();
    appState.nodes.forEach(node => {
        const lvl = levelMap.get(node.id) ?? 0;
        if (!generations.has(lvl)) generations.set(lvl, []);
        generations.get(lvl).push(node);
    });

    // Every spouse of each person, in edge (creation) order, with whether the marriage is active.
    const spouseAdj = new Map();
    appState.edges.forEach((e, order) => {
        if (e.type !== 'spouse' || e.source === e.target) return;
        const active = FamilyRules.isActiveSpouseEdge(e);
        [[e.source, e.target], [e.target, e.source]].forEach(([from, to]) => {
            if (!spouseAdj.has(from)) spouseAdj.set(from, []);
            spouseAdj.get(from).push({ id: to, active, order });
        });
    });
    const spousesInOrder = (id) => (spouseAdj.get(id) || [])
        .slice()
        .sort((x, y) => (x.active === y.active ? x.order - y.order : x.active ? -1 : 1));

    const sortedLevels = Array.from(generations.keys()).sort((a, b) => a - b);
    const H_GAP = 56;
    const V_GAP = 105;

    sortedLevels.forEach((lvl, rowIdx) => {
        const rowNodes = generations.get(lvl);
        // Urutkan berdasarkan posisi x lama terlebih dahulu agar urutan keluarga tetap alami
        rowNodes.sort((a, b) => a.x - b.x);

        const ordered = [];
        const visited = new Set();

        const rowById = new Map(rowNodes.map(n => [n.id, n]));
        const rowSpouses = (id) => spousesInOrder(id).filter(s => rowById.has(s.id) && !visited.has(s.id));

        // A household is placed as its hub followed by the hub's spouses (active first,
        // then ex-spouses, each in creation order). The hub is whoever in the couple has
        // more spouses in this row, so a man with several wives keeps all of them beside him.
        rowNodes.forEach(node => {
            if (visited.has(node.id)) return;
            let hub = node;
            rowSpouses(node.id).forEach(s => {
                if (rowSpouses(s.id).length > rowSpouses(hub.id).length) hub = rowById.get(s.id);
            });

            visited.add(hub.id);
            ordered.push(hub);
            rowSpouses(hub.id).forEach(s => {
                if (visited.has(s.id)) return;
                visited.add(s.id);
                ordered.push(rowById.get(s.id));
            });
            if (!visited.has(node.id)) {
                visited.add(node.id);
                ordered.push(node);
            }
        });

        const totalRowWidth = ordered.length * NODE_WIDTH + Math.max(0, ordered.length - 1) * H_GAP;
        let cursorX = -totalRowWidth / 2;
        const targetY = rowIdx * (DEFAULT_NODE_HEIGHT + V_GAP) - 240;

        ordered.forEach(node => {
            node.x = Math.round(cursorX);
            node.y = Math.round(targetY);
            cursorX += NODE_WIDTH + H_GAP;
        });
    });

    // Animasi perpindahan kartu secara halus
    appState.nodes.forEach(node => {
        const el = document.getElementById(`node-el-${node.id}`);
        if (el) {
            el.classList.add('is-animating');
            el.style.left = `${node.x}px`;
            el.style.top = `${node.y}px`;
        }
    });

    // Perbarui garis selama dan setelah animasi
    let frameCount = 0;
    function syncEdgesDuringLayout() {
        renderEdges();
        frameCount++;
        if (frameCount < 30) {
            requestAnimationFrame(syncEdgesDuringLayout);
        } else {
            appState.nodes.forEach(node => {
                const el = document.getElementById(`node-el-${node.id}`);
                if (el) el.classList.remove('is-animating');
            });
            renderEdges();
            fitTreeToScreen(true);
            scheduleAutoSave();
        }
    }
    requestAnimationFrame(syncEdgesDuringLayout);
    showToast(t('alerts.layoutTidied'), 'success');
}

// ============================================================================
// 11A. FLOATING PRIVACY BADGE & POPOVER
// ============================================================================
btnPrivacyBadge.addEventListener('click', (e) => {
    e.stopPropagation();
    privacyPopover.classList.toggle('hidden');
});

btnClosePrivacy.addEventListener('click', (e) => {
    e.stopPropagation();
    privacyPopover.classList.add('hidden');
});

document.addEventListener('pointerdown', (e) => {
    if (!privacyWidget.contains(e.target)) {
        privacyPopover.classList.add('hidden');
    }
});

// ============================================================================
// 11B. EXPORT GAMBAR HD (PNG) DENGAN AUTO-CROP (RETINA 2X)
// ============================================================================
function openExportPngModal() {
    if (appState.nodes.length === 0) {
        showToast(t('alerts.exportEmptyCanvas'), 'error');
        return;
    }
    exportPngModal.classList.remove('hidden');
    exportPngModal.classList.add('flex');
}

function closeExportPngModal() {
    exportPngModal.classList.add('hidden');
    exportPngModal.classList.remove('flex');
}

document.getElementById('btn-export-png').addEventListener('click', openExportPngModal);
document.getElementById('btn-close-png-modal').addEventListener('click', closeExportPngModal);
document.getElementById('btn-cancel-png').addEventListener('click', closeExportPngModal);
exportPngModal.addEventListener('pointerdown', (e) => {
    if (e.target === exportPngModal) closeExportPngModal();
});

document.getElementById('btn-confirm-png').addEventListener('click', async () => {
    const bgRadio = document.querySelector('input[name="png-bg-style"]:checked');
    const bgStyle = bgRadio ? bgRadio.value : 'white';
    closeExportPngModal();
    await exportTreeToHDImage(bgStyle);
});

function loadImageAsync(src) {
    return new Promise((resolve) => {
        if (!src) return resolve(null);
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = src;
    });
}

function drawCanvasTruncatedText(ctx, text, x, y, maxWidth) {
    if (!text) return;
    let str = String(text);
    if (ctx.measureText(str).width <= maxWidth) {
        ctx.fillText(str, x, y);
        return;
    }
    while (str.length > 1 && ctx.measureText(`${str}…`).width > maxWidth) {
        str = str.slice(0, -1);
    }
    ctx.fillText(`${str}…`, x, y);
}

function drawExportEdges(ctx, offsetX, offsetY) {
    const nodeMap = new Map(appState.nodes.map(n => [n.id, n]));
    const spousePairs = new Map();

    // 1. Garis pasangan (spouse)
    appState.edges.forEach(edge => {
        if (edge.type !== 'spouse') return;
        const a = nodeMap.get(edge.source);
        const b = nodeMap.get(edge.target);
        if (!a || !b) return;

        spousePairs.set([a.id, b.id].sort().join('__'), [a, b]);

        const g = getSpouseEdgeGeometry(a, b);
        const style = SPOUSE_EDGE_STYLES[FamilyRules.getSpouseStatus(edge)];

        ctx.save();
        ctx.strokeStyle = style.stroke;
        ctx.globalAlpha = style.opacity;
        ctx.lineWidth = 2.2;
        ctx.setLineDash(style.dash || []);
        ctx.beginPath();
        ctx.moveTo(g.x1 + offsetX, g.y1 + offsetY);
        ctx.bezierCurveTo(g.c1x + offsetX, g.c1y + offsetY, g.c2x + offsetX, g.c2y + offsetY, g.x2 + offsetX, g.y2 + offsetY);
        ctx.stroke();
        ctx.setLineDash([]);

        const midX = g.midX + offsetX;
        const midY = g.midY + offsetY;
        ctx.globalAlpha = style.markerOpacity;
        ctx.fillStyle = style.markerFill;
        ctx.strokeStyle = style.markerStroke;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(midX, midY, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = style.markerText;
        ctx.font = '10px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('♥', midX, midY + 0.5);
        ctx.restore();
    });

    // 2. Garis orang tua -> anak (parent-child)
    const childParentsMap = new Map();
    appState.edges.forEach(edge => {
        if (edge.type !== 'parent-child') return;
        if (!nodeMap.has(edge.source) || !nodeMap.has(edge.target)) return;
        if (!childParentsMap.has(edge.target)) childParentsMap.set(edge.target, []);
        childParentsMap.get(edge.target).push(edge.source);
    });

    childParentsMap.forEach((parentIds, childId) => {
        const child = nodeMap.get(childId);
        if (!child) return;

        const targetX = child.x + NODE_WIDTH / 2 + offsetX;
        const targetY = child.y + offsetY;

        let usedCombinedCouple = false;
        if (parentIds.length >= 2) {
            for (let i = 0; i < parentIds.length; i++) {
                for (let j = i + 1; j < parentIds.length; j++) {
                    const key = [parentIds[i], parentIds[j]].sort().join('__');
                    if (spousePairs.has(key)) {
                        const p1 = nodeMap.get(parentIds[i]);
                        const p2 = nodeMap.get(parentIds[j]);
                        const h1 = getNodeActualHeight(p1.id);
                        const h2 = getNodeActualHeight(p2.id);

                        const startX = ((p1.x + NODE_WIDTH / 2) + (p2.x + NODE_WIDTH / 2)) / 2 + offsetX;
                        const startY = Math.max(p1.y + h1 / 2, p2.y + h2 / 2) + offsetY;
                        const midY = startY + (targetY - startY) * 0.52;

                        ctx.save();
                        ctx.strokeStyle = 'rgba(99, 102, 241, 0.65)';
                        ctx.lineWidth = 2.2;
                        ctx.beginPath();
                        ctx.moveTo(startX, startY);
                        ctx.bezierCurveTo(startX, midY, targetX, midY, targetX, targetY);
                        ctx.stroke();

                        ctx.fillStyle = '#6366f1';
                        ctx.beginPath();
                        ctx.arc(targetX, targetY, 3.5, 0, Math.PI * 2);
                        ctx.fill();
                        ctx.restore();

                        usedCombinedCouple = true;
                        break;
                    }
                }
                if (usedCombinedCouple) break;
            }
        }

        if (!usedCombinedCouple) {
            parentIds.forEach(pid => {
                const parent = nodeMap.get(pid);
                if (!parent) return;
                const hP = getNodeActualHeight(parent.id);
                const startX = parent.x + NODE_WIDTH / 2 + offsetX;
                const startY = parent.y + hP + offsetY;
                const midY = startY + (targetY - startY) * 0.5;

                ctx.save();
                ctx.strokeStyle = 'rgba(99, 102, 241, 0.65)';
                ctx.lineWidth = 2.2;
                ctx.beginPath();
                ctx.moveTo(startX, startY);
                ctx.bezierCurveTo(startX, midY, targetX, midY, targetX, targetY);
                ctx.stroke();

                ctx.fillStyle = '#6366f1';
                ctx.beginPath();
                ctx.arc(targetX, targetY, 3.5, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
            });
        }
    });
}

async function exportTreeToHDImage(bgStyle = 'white') {
    if (appState.nodes.length === 0) return;

    const PADDING = 48;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

    appState.nodes.forEach(node => {
        const h = getNodeActualHeight(node.id);
        minX = Math.min(minX, node.x);
        minY = Math.min(minY, node.y);
        maxX = Math.max(maxX, node.x + NODE_WIDTH);
        maxY = Math.max(maxY, node.y + h);
    });

    const exportWidth = Math.ceil((maxX - minX) + PADDING * 2);
    const exportHeight = Math.ceil((maxY - minY) + PADDING * 2);
    const offsetX = -minX + PADDING;
    const offsetY = -minY + PADDING;

    // Preload seluruh foto avatar (Data URL lokal) sebelum menggambar ke Canvas 2D
    const loadedPhotos = new Map();
    await Promise.all(
        appState.nodes.map(async (node) => {
            if (node.photo) {
                const img = await loadImageAsync(node.photo);
                if (img) loadedPhotos.set(node.id, img);
            }
        })
    );

    const scale = 2; // Retina 2x DPI
    const canvas = document.createElement('canvas');
    canvas.width = exportWidth * scale;
    canvas.height = exportHeight * scale;
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);

    // 1. Latar Belakang
    ctx.fillStyle = bgStyle === 'grid' ? '#f8fafc' : '#ffffff';
    ctx.fillRect(0, 0, exportWidth, exportHeight);

    if (bgStyle === 'grid') {
        ctx.fillStyle = '#cbd5e1';
        for (let gx = 0; gx < exportWidth; gx += 24) {
            for (let gy = 0; gy < exportHeight; gy += 24) {
                ctx.beginPath();
                ctx.arc(gx, gy, 1.2, 0, Math.PI * 2);
                ctx.fill();
            }
        }
    }

    // 2. Garis Relasi (Spouse & Parent-Child)
    drawExportEdges(ctx, offsetX, offsetY);

    // 3. Kartu Anggota Keluarga
    const genderTheme = {
        male: { border: '#bfdbfe', accent: '#3b82f6', badgeBg: '#dbeafe', badgeBorder: '#bfdbfe', badgeText: '#1d4ed8' },
        female: { border: '#fbcfe8', accent: '#f43f5e', badgeBg: '#ffe4e6', badgeBorder: '#fecdd3', badgeText: '#be123c' },
        unset: { border: '#e2e8f0', accent: '#64748b', badgeBg: '#f1f5f9', badgeBorder: '#e2e8f0', badgeText: '#475569' }
    };

    appState.nodes.forEach(node => {
        const x = node.x + offsetX;
        const y = node.y + offsetY;
        const h = Math.max(118, getNodeActualHeight(node.id) - 34);
        const deceased = node.deceased === true;
        const baseTheme = genderTheme[node.gender] || genderTheme.unset;
        const theme = deceased ? { ...baseTheme, border: '#94a3b8', accent: '#64748b' } : baseTheme;
        const genderInfo = getGenderBadgeInfo(node.gender);

        // Bayangan & badan kartu
        ctx.save();
        ctx.shadowColor = 'rgba(15, 23, 42, 0.08)';
        ctx.shadowBlur = 16;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 4;
        ctx.fillStyle = deceased ? '#f1f5f9' : '#ffffff';
        ctx.beginPath();
        ctx.roundRect(x, y, NODE_WIDTH, h, 16);
        ctx.fill();
        ctx.restore();

        ctx.strokeStyle = theme.border;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(x, y, NODE_WIDTH, h, 16);
        ctx.stroke();

        // Top accent bar
        ctx.fillStyle = theme.accent;
        ctx.globalAlpha = 0.85;
        ctx.beginPath();
        ctx.roundRect(x + 16, y, NODE_WIDTH - 32, 4, [0, 0, 4, 4]);
        ctx.fill();
        ctx.globalAlpha = 1;

        // Gender badge pill (omitted for nodes without a gender; the on-screen flag is an editing prompt)
        let pillX = x + 14;
        if (!genderInfo.isUnset) {
            const badgeText = `${genderInfo.icon} ${genderInfo.label}`;
            ctx.font = '600 10px Inter, sans-serif';
            const badgeW = Math.min(NODE_WIDTH - 28, ctx.measureText(badgeText).width + 16);
            pillX = x + 14 + badgeW + 6;
            ctx.fillStyle = theme.badgeBg;
            ctx.strokeStyle = theme.badgeBorder;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.roundRect(x + 14, y + 14, badgeW, 18, 9);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = theme.badgeText;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.fillText(badgeText, x + 22, y + 23.5);
        }

        // Deceased pill beside the gender badge
        if (deceased) {
            const lifeText = `✿ ${t('node.lifeDeceased')}`;
            ctx.font = '600 10px Inter, sans-serif';
            const lifeW = ctx.measureText(lifeText).width + 16;
            ctx.fillStyle = '#334155';
            ctx.beginPath();
            ctx.roundRect(pillX, y + 14, lifeW, 18, 9);
            ctx.fill();
            ctx.fillStyle = '#ffffff';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.fillText(lifeText, pillX + 8, y + 23.5);
        }

        // Avatar (48x48)
        const avX = x + 14;
        const avY = y + 42;
        const avSize = 48;
        const photoImg = loadedPhotos.get(node.id);

        ctx.save();
        ctx.beginPath();
        ctx.roundRect(avX, avY, avSize, avSize, 14);
        ctx.clip();

        if (photoImg) {
            if (deceased) ctx.filter = 'grayscale(1)';
            const minSide = Math.min(photoImg.width, photoImg.height);
            const sx = (photoImg.width - minSide) / 2;
            const sy = (photoImg.height - minSide) / 2;
            ctx.drawImage(photoImg, sx, sy, minSide, minSide, avX, avY, avSize, avSize);
        } else {
            ctx.fillStyle = theme.badgeBg;
            ctx.fillRect(avX, avY, avSize, avSize);
            const initials = (node.name || 'A')
                .split(' ')
                .slice(0, 2)
                .map(w => w[0])
                .join('')
                .toUpperCase() || '?';
            ctx.fillStyle = theme.badgeText;
            ctx.font = '700 14px "Plus Jakarta Sans", Inter, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(initials, avX + avSize / 2, avY + avSize / 2 + 0.5);
        }
        ctx.restore();

        ctx.strokeStyle = theme.badgeBorder;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(avX, avY, avSize, avSize, 14);
        ctx.stroke();

        // Teks Nama, Tahun, & Peran
        const textX = avX + avSize + 12;
        const textMaxW = (x + NODE_WIDTH - 14) - textX;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';

        ctx.fillStyle = '#0f172a';
        ctx.font = '700 14px "Plus Jakarta Sans", Inter, sans-serif';
        drawCanvasTruncatedText(ctx, node.name || t('node.untitled'), textX, avY + 2, textMaxW);

        if (node.years) {
            ctx.fillStyle = '#64748b';
            ctx.font = '500 11px Inter, sans-serif';
            drawCanvasTruncatedText(ctx, node.years, textX, avY + 22, textMaxW);
        }

        if (node.role) {
            ctx.fillStyle = '#475569';
            ctx.font = '400 11px Inter, sans-serif';
            drawCanvasTruncatedText(ctx, node.role, textX, avY + (node.years ? 39 : 22), textMaxW);
        }
    });

    // 4. Watermark pojok kanan bawah
    ctx.save();
    ctx.fillStyle = '#94a3b8';
    ctx.font = '10px Inter, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(t('app.watermark'), exportWidth - 14, exportHeight - 10);
    ctx.restore();

    const filename = `silsilah-keluarga-hd-${new Date().toISOString().slice(0, 10)}.png`;
    if (typeof canvas.toBlob === 'function') {
        canvas.toBlob((blob) => {
            if (!blob) {
                triggerDownloadUrl(canvas.toDataURL('image/png'), filename);
            } else {
                const url = URL.createObjectURL(blob);
                triggerDownloadUrl(url, filename);
                setTimeout(() => URL.revokeObjectURL(url), 1000);
            }
            showToast(t('alerts.pngHdDownloaded'), 'success');
        }, 'image/png');
    } else {
        triggerDownloadUrl(canvas.toDataURL('image/png'), filename);
        showToast(t('alerts.pngHdDownloaded'), 'success');
    }
}

function triggerDownloadUrl(url, filename) {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
}

