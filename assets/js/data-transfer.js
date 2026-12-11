// ============================================================================
// 11C. ENKRIPSI & DEKRIPSI JSON NATIVE WEB CRYPTO API (PBKDF2 + AES-GCM 256)
// ============================================================================
function bufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
}

function base64ToBuffer(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
}

const PBKDF2_ITERATIONS_V2 = 600000;
const PBKDF2_ITERATIONS_V1 = 150000;
const PBKDF2_ITERATIONS_MIN = 100000;
const PBKDF2_ITERATIONS_MAX = 5000000;

async function deriveAesKeyFromPassword(password, saltBuffer, iterations = PBKDF2_ITERATIONS_V2) {
    const enc = new TextEncoder();
    const keyMaterial = await window.crypto.subtle.importKey(
        'raw',
        enc.encode(password),
        { name: 'PBKDF2' },
        false,
        ['deriveKey']
    );
    return window.crypto.subtle.deriveKey(
        {
            name: 'PBKDF2',
            salt: saltBuffer,
            iterations,
            hash: 'SHA-256'
        },
        keyMaterial,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt']
    );
}

async function encryptJsonPayload(plainObject, password) {
    const enc = new TextEncoder();
    const salt = window.crypto.getRandomValues(new Uint8Array(16));
    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    const aesKey = await deriveAesKeyFromPassword(password, salt.buffer);

    const plaintextBytes = enc.encode(JSON.stringify(plainObject));
    const ciphertextBuffer = await window.crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        aesKey,
        plaintextBytes
    );

    return {
        encrypted: true,
        version: 2,
        algorithm: 'PBKDF2-SHA256-AES-GCM-256',
        kdf: { iterations: PBKDF2_ITERATIONS_V2 },
        salt: bufferToBase64(salt.buffer),
        iv: bufferToBase64(iv.buffer),
        ciphertext: bufferToBase64(ciphertextBuffer)
    };
}

async function decryptJsonEnvelope(envelope, password) {
    if (!envelope || !envelope.salt || !envelope.iv || !envelope.ciphertext) {
        throw new Error(t('alerts.encryptedInvalidStructure'));
    }
    const saltBuffer = base64ToBuffer(envelope.salt);
    const ivBuffer = base64ToBuffer(envelope.iv);
    const ciphertextBuffer = base64ToBuffer(envelope.ciphertext);

    // Files without kdf parameters were created with the original iteration count.
    const iterations = Number(envelope?.kdf?.iterations) || PBKDF2_ITERATIONS_V1;
    if (iterations < PBKDF2_ITERATIONS_MIN || iterations > PBKDF2_ITERATIONS_MAX) {
        throw new Error(t('alerts.encryptedInvalidStructure'));
    }
    const aesKey = await deriveAesKeyFromPassword(password, saltBuffer, iterations);
    const decryptedBuffer = await window.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: new Uint8Array(ivBuffer) },
        aesKey,
        ciphertextBuffer
    );

    const dec = new TextDecoder();
    return JSON.parse(dec.decode(decryptedBuffer));
}

// Kontrol Modal Export JSON
const chkEncryptJson = document.getElementById('chk-encrypt-json');
const exportPasswordSection = document.getElementById('export-password-section');
const inputExportPassword = document.getElementById('input-export-password');
const exportJsonError = document.getElementById('export-json-error');
const lblConfirmExportJson = document.getElementById('lbl-confirm-export-json');
const exportJsonTitle = document.getElementById('export-json-title');
const exportJsonDescription = document.getElementById('export-json-description');
const exportEncryptionDescription = document.getElementById('export-encryption-description');

function createTreeExportPayload() {
    return {
        app: 'Kanvas Silsilah Keluarga',
        exportedAt: new Date().toISOString(),
        nodes: appState.nodes,
        edges: appState.edges,
        viewport: appState.viewport
    };
}

function openExportJsonModal(options = {}) {
    exportDestination = {
        type: options.type === 'drive' ? 'drive' : 'download',
        forceNewFile: Boolean(options.forceNewFile)
    };
    chkEncryptJson.checked = false;
    exportPasswordSection.classList.add('hidden');
    inputExportPassword.value = '';
    inputExportPassword.type = 'password';
    exportJsonError.classList.add('hidden');
    const isDrive = exportDestination.type === 'drive';
    exportJsonTitle.textContent = isDrive ? t('modal.jsonTitleDrive') : t('modal.jsonTitleDownload');
    exportJsonDescription.textContent = isDrive
        ? t('modal.jsonDescDrive')
        : t('modal.jsonDescDownload');
    exportEncryptionDescription.textContent = isDrive
        ? t('modal.jsonEncryptDescDrive')
        : t('modal.jsonEncryptDescDownload');
    lblConfirmExportJson.textContent = isDrive ? t('modal.jsonDriveSaveBtn') : t('modal.jsonDownloadBtn');
    exportJsonModal.classList.remove('hidden');
    exportJsonModal.classList.add('flex');
}

function closeExportJsonModal() {
    exportJsonModal.classList.add('hidden');
    exportJsonModal.classList.remove('flex');
}

document.getElementById('btn-export').addEventListener('click', () => openExportJsonModal());
document.getElementById('btn-close-export-json').addEventListener('click', closeExportJsonModal);
document.getElementById('btn-cancel-export-json').addEventListener('click', closeExportJsonModal);
exportJsonModal.addEventListener('pointerdown', (e) => {
    if (e.target === exportJsonModal) closeExportJsonModal();
});

chkEncryptJson.addEventListener('change', () => {
    exportJsonError.classList.add('hidden');
    if (chkEncryptJson.checked) {
        exportPasswordSection.classList.remove('hidden');
        lblConfirmExportJson.textContent = exportDestination.type === 'drive' ? t('modal.jsonEncryptSaveBtn') : t('modal.jsonEncryptDownloadBtn');
        requestAnimationFrame(() => inputExportPassword.focus());
    } else {
        exportPasswordSection.classList.add('hidden');
        lblConfirmExportJson.textContent = exportDestination.type === 'drive' ? t('modal.jsonDriveSaveBtn') : t('modal.jsonDownloadBtn');
    }
});

document.getElementById('btn-toggle-export-pwd').addEventListener('click', () => {
    inputExportPassword.type = inputExportPassword.type === 'password' ? 'text' : 'password';
});

document.getElementById('btn-confirm-export-json').addEventListener('click', async () => {
    const rawPayload = createTreeExportPayload();
    const dateStr = new Date().toISOString().slice(0, 10);
    const pwd = inputExportPassword.value;
    if (chkEncryptJson.checked && (!pwd || pwd.trim().length < 4)) {
        exportJsonError.textContent = t('modal.jsonPwdMinError');
        exportJsonError.classList.remove('hidden');
        inputExportPassword.focus();
        return;
    }

    try {
        const outputPayload = chkEncryptJson.checked
            ? await encryptJsonPayload(rawPayload, pwd)
            : rawPayload;
        const jsonContent = JSON.stringify(outputPayload, null, 2);
        const destination = { ...exportDestination };
        const wasEncrypted = chkEncryptJson.checked;
        closeExportJsonModal();

        if (destination.type === 'drive') {
            await uploadJsonToGoogleDrive(jsonContent, destination.forceNewFile);
            return;
        }

        const blob = new Blob([jsonContent], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        triggerDownloadUrl(url, wasEncrypted
            ? `silsilah-keluarga-terkunci-${dateStr}.json`
            : `silsilah-keluarga-${dateStr}.json`);
        URL.revokeObjectURL(url);
        showToast(wasEncrypted
            ? t('alerts.jsonEncryptedDownloaded')
            : t('alerts.jsonDownloaded'), 'success');
    } catch (err) {
        if (!exportJsonModal.classList.contains('hidden')) {
            exportJsonError.textContent = t('modal.jsonPrepareError');
            exportJsonError.classList.remove('hidden');
        } else {
            showToast(t('drive.errPrefix', { message: err.message }), 'error');
        }
    }
});

// Kontrol Import & Dekripsi JSON
const inputDecryptPassword = document.getElementById('input-decrypt-password');
const decryptErrorBox = document.getElementById('decrypt-error-box');
const decryptErrorText = document.getElementById('decrypt-error-text');

function openDecryptModal(envelope, context = { source: 'local' }) {
    pendingEncryptedEnvelope = envelope;
    pendingImportContext = context;
    inputDecryptPassword.value = '';
    inputDecryptPassword.type = 'password';
    decryptErrorBox.classList.add('hidden');
    decryptJsonModal.classList.remove('hidden');
    decryptJsonModal.classList.add('flex');
    requestAnimationFrame(() => inputDecryptPassword.focus());
}

function closeDecryptModal() {
    pendingEncryptedEnvelope = null;
    pendingImportContext = null;
    decryptJsonModal.classList.add('hidden');
    decryptJsonModal.classList.remove('flex');
}

document.getElementById('btn-close-decrypt-modal').addEventListener('click', closeDecryptModal);
document.getElementById('btn-cancel-decrypt').addEventListener('click', closeDecryptModal);
decryptJsonModal.addEventListener('pointerdown', (e) => {
    if (e.target === decryptJsonModal) closeDecryptModal();
});

document.getElementById('btn-toggle-decrypt-pwd').addEventListener('click', () => {
    inputDecryptPassword.type = inputDecryptPassword.type === 'password' ? 'text' : 'password';
});

async function handleDecryptSubmit() {
    if (!pendingEncryptedEnvelope) return;
    const pwd = inputDecryptPassword.value;
    if (!pwd) {
        decryptErrorText.textContent = t('modal.decryptEmptyError');
        decryptErrorBox.classList.remove('hidden');
        return;
    }

    try {
        const decryptedData = await decryptJsonEnvelope(pendingEncryptedEnvelope, pwd);
        const importContext = pendingImportContext;
        if (!applyImportedTreeData(decryptedData)) {
            closeDecryptModal();
            return;
        }
        completeImportContext(importContext);
        closeDecryptModal();
        showToast(t('alerts.jsonDecryptedLoaded'), 'success');
    } catch (err) {
        // Jangan ubah state kanvas aktif jika password salah
        decryptErrorText.textContent = t('modal.decryptFailedError');
        decryptErrorBox.classList.remove('hidden');
        inputDecryptPassword.select();
    }
}

document.getElementById('btn-confirm-decrypt').addEventListener('click', handleDecryptSubmit);
inputDecryptPassword.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
        e.preventDefault();
        handleDecryptSubmit();
    }
});

// ============================================================================
// VALIDASI & NORMALISASI DATA SILSILAH
// ============================================================================
const MAX_IMPORT_BYTES = 25 * 1024 * 1024;
const MAX_NODES = 5000;
const MAX_TEXT = 500;
const MAX_ISSUES_SHOWN = 50;

// Maps a gender value to 'male', 'female' or '' (unset). Besides the stored
// values, the Indonesian labels and one-letter codes used in spreadsheets are accepted.
function normalizeGender(rawGender) {
    const val = String(rawGender ?? '').trim().toLowerCase();
    if (['male', 'm', 'l', 'laki-laki', 'pria'].includes(val)) return 'male';
    if (['female', 'f', 'p', 'perempuan', 'wanita'].includes(val)) return 'female';
    return '';
}

// Whether a years text such as "1948 - 2021" has both a birth and a death year.
function yearsShowDeath(years) {
    return /\d{3,4}\s*[-–—]\s*\d{3,4}\s*$/.test(String(years || '').trim());
}

// Maps a living/deceased value to true, false, or null when it is not one of the
// accepted words. Blank returns false.
function normalizeDeceased(rawValue) {
    const val = String(rawValue ?? '').trim().toLowerCase();
    if (['yes', 'y', 'true', '1', 'ya', 'deceased', 'wafat', 'meninggal'].includes(val)) return true;
    if (['', 'no', 'n', 'false', '0', 'tidak', 'living', 'alive', 'hidup'].includes(val)) return false;
    return null;
}

// Maps a spouse status to one of FamilyRules.SPOUSE_STATUSES. A missing or
// blank status means 'married'; any other unknown value returns null.
function normalizeSpouseStatus(rawStatus) {
    if (rawStatus === undefined || rawStatus === null) return 'married';
    const val = String(rawStatus).trim().toLowerCase();
    if (val === '') return 'married';
    return FamilyRules.SPOUSE_STATUSES.includes(val) ? val : null;
}

// Shortens an id or value from a file for display in an error message.
function displayValue(value, max = 40) {
    const text = String(value ?? '');
    return text.length > max ? `${text.slice(0, max)}…` : text;
}

// "Name (id: x)" for messages that must identify a person unambiguously.
function personLabel(node, id) {
    const name = (node && typeof node.name === 'string' && node.name.trim()) || t('node.untitled');
    return t('importErrors.personLabel', { name, id: displayValue(id) });
}

function unknownPersonIssue(type, source, target, knownIds, label) {
    const sourceKnown = knownIds.has(source);
    const targetKnown = knownIds.has(target);
    if (!sourceKnown && !targetKnown) {
        return {
            code: 'UNKNOWN_PERSON', nodeIds: [],
            message: t('importErrors.unknownBoth', { a: displayValue(source), b: displayValue(target) })
        };
    }
    const knownId = sourceKnown ? source : target;
    const missingId = sourceKnown ? target : source;
    let key = 'importErrors.unknownSpouse';
    if (type === 'parent-child') key = sourceKnown ? 'importErrors.unknownChild' : 'importErrors.unknownParent';
    return { code: 'UNKNOWN_PERSON', nodeIds: [knownId], message: t(key, { name: label(knownId), id: displayValue(missingId) }) };
}

// Normalizes tree data: allowed fields only, coerced types, unique node and
// edge IDs, a gender of 'male', 'female' or '' (unset), a deceased flag (taken
// from a death year in `years` when the data has none), a spouse status from
// FamilyRules.SPOUSE_STATUSES ('married' when missing) and a clamped viewport.
// A tree with no people gets one root node so the canvas always has a node to
// add relatives from.
// Problems that cannot be normalized away are returned in `issues`: duplicate
// person IDs, relations pointing at unknown or identical people (those edges are
// left out) and unknown spouse statuses (kept as 'married'). Imports reject the
// data when there are any; data restored from local storage ignores them.
function sanitizeTreeData(parsed, { enforceNodeLimit = true } = {}) {
    if (!parsed || !Array.isArray(parsed.nodes)) throw new Error(t('alerts.jsonInvalidFormat'));
    if (enforceNodeLimit && parsed.nodes.length > MAX_NODES) throw new Error(t('alerts.jsonInvalidFormat'));

    const issues = [];
    const ids = new Set();
    const str = (v, max = MAX_TEXT) => (typeof v === 'string' ? v : v == null ? '' : String(v)).slice(0, max);

    const nodes = parsed.nodes.filter(n => n && typeof n === 'object').map(n => {
        let id = str(n.id, 128) || generateId('node');
        if (ids.has(id)) {
            issues.push({ code: 'DUPLICATE_ID', nodeIds: [id], message: t('importErrors.duplicateId', { id: displayValue(id) }) });
            id = generateId('node');
        }
        ids.add(id);
        return {
            id,
            name: str(n.name), years: str(n.years), role: str(n.role),
            gender: normalizeGender(n.gender),
            deceased: typeof n.deceased === 'boolean' ? n.deceased : yearsShowDeath(n.years),
            photo: safePhotoSrc(n.photo),
            x: num(n.x), y: num(n.y)
        };
    });

    const byId = new Map(nodes.map(n => [n.id, n]));
    const label = (id) => personLabel(byId.get(id), id);
    const edgeIds = new Set();
    const edges = [];

    (Array.isArray(parsed.edges) ? parsed.edges : [])
        .filter(e => e && typeof e === 'object' && (e.type === 'spouse' || e.type === 'parent-child'))
        .forEach(e => {
            const source = str(e.source, 128);
            const target = str(e.target, 128);
            if (!ids.has(source) || !ids.has(target)) {
                issues.push(unknownPersonIssue(e.type, source, target, ids, label));
                return;
            }
            if (source === target) {
                issues.push({ code: 'SELF_RELATION', nodeIds: [source], message: t('rules.selfRelation', { name: label(source) }) });
                return;
            }

            let id = str(e.id, 128) || generateId('edge');
            if (edgeIds.has(id)) id = generateId('edge');
            edgeIds.add(id);
            const edge = { id, type: e.type, source, target };
            if (e.type === 'spouse') {
                const status = normalizeSpouseStatus(e.status);
                if (!status) {
                    issues.push({
                        code: 'INVALID_STATUS', nodeIds: [source, target],
                        message: t('importErrors.invalidStatus', { a: label(source), b: label(target), status: displayValue(str(e.status, 80)) })
                    });
                }
                edge.status = status || 'married';
            }
            edges.push(edge);
        });

    if (nodes.length === 0) nodes.push(createRootNode());

    const vp = parsed.viewport;
    const viewport = vp && [vp.x, vp.y, vp.scale].every(Number.isFinite)
        ? { x: vp.x, y: vp.y, scale: Math.min(MAX_SCALE, Math.max(MIN_SCALE, vp.scale)) }
        : null;

    return { nodes, edges, viewport, issues };
}

// Family-rule problems of a sanitized tree, with each person named as "Name (id: x)".
function findTreeRuleIssues(clean) {
    const labeledNodes = clean.nodes.map(n => ({ ...n, name: personLabel(n, n.id) }));
    return FamilyRules.validateTree(labeledNodes, clean.edges);
}

// Every reason to refuse an import: problems found while reading the file,
// while sanitizing it, and family-rule violations.
function findImportIssues(clean, fileIssues = []) {
    return [...fileIssues, ...clean.issues, ...findTreeRuleIssues(clean)];
}

// Shows the problems and returns true when the sanitized import must be refused.
// The current tree is not touched in either case.
function rejectInvalidImport(clean, fileIssues = []) {
    const issues = findImportIssues(clean, fileIssues);
    if (issues.length === 0) return false;
    openTreeIssuesModal({ kind: 'import', issues });
    return true;
}

function commitImportedTree(clean) {
    appState.nodes = clean.nodes;
    appState.edges = clean.edges;
    setTreeRuleIssues([]);
    renderAll();
}

// Validates and applies imported JSON tree data. Returns false, leaving the
// current tree as it was, when the data breaks a rule.
function applyImportedTreeData(parsed) {
    const clean = sanitizeTreeData(parsed);
    if (rejectInvalidImport(clean)) return false;
    commitImportedTree(clean);
    requestAnimationFrame(() => fitTreeToScreen(true));
    scheduleAutoSave();
    return true;
}

function completeImportContext(context) {
    if (context && context.source === 'drive') {
        driveState.currentDriveFileId = context.fileId;
        driveState.currentDriveFileName = context.fileName || t('drive.defaultFileName');
        driveState.lastKnownModifiedTime = context.modifiedTime || null;
        appState.isReadOnly = context.canEdit === false;
        if (typeof applyReadOnlyState === 'function') applyReadOnlyState();
        renderAll();
        updateDriveUI();
    } else {
        appState.isReadOnly = false;
        if (typeof applyReadOnlyState === 'function') applyReadOnlyState();
        unlinkDriveFile(false);
    }
}

function importJsonText(rawText, context = { source: 'local' }) {
    const parsed = JSON.parse(rawText);
    if (parsed && parsed.encrypted === true) {
        openDecryptModal(parsed, context);
        return false;
    }
    if (!applyImportedTreeData(parsed)) return false;
    completeImportContext(context);
    if (context && context.source === 'drive' && context.canEdit === false) {
        showToast(t('drive.loadedViewOnlyToast', { fileName: driveState.currentDriveFileName }), 'info');
    } else if (context && context.reloadedLatest) {
        showToast(t('drive.reloadedLatestToast'), 'success');
    } else {
        showToast(t('alerts.jsonImportSuccess', { count: appState.nodes.length }), 'success');
    }
    return true;
}

// ============================================================================
// DAFTAR MASALAH SILSILAH (IMPORT DITOLAK / DATA LAMA MELANGGAR ATURAN)
// ============================================================================
const treeIssuesModal = document.getElementById('tree-issues-modal');
const treeIssuesIcon = document.getElementById('tree-issues-icon');
const treeIssuesTitle = document.getElementById('tree-issues-title');
const treeIssuesMessage = document.getElementById('tree-issues-message');
const treeIssuesList = document.getElementById('tree-issues-list');
const treeIssuesMore = document.getElementById('tree-issues-more');
let treeIssuesCopyText = '';

// Lists problems in a modal, at most MAX_ISSUES_SHOWN of them with a "+N more"
// line. kind 'import' explains that a file was refused; kind 'saved' warns that
// the tree restored from this browser breaks the rules.
function openTreeIssuesModal({ kind, issues }) {
    const isImport = kind === 'import';
    const count = issues.length;
    treeIssuesTitle.textContent = t(isImport ? 'treeIssues.importTitle' : 'treeIssues.savedTitle');
    treeIssuesMessage.textContent = t(isImport ? 'treeIssues.importMessage' : 'treeIssues.savedMessage', { count });
    treeIssuesIcon.className = `w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${isImport ? 'bg-rose-100 text-rose-600' : 'bg-amber-100 text-amber-600'}`;

    treeIssuesList.replaceChildren(...issues.slice(0, MAX_ISSUES_SHOWN).map(issue => {
        const li = document.createElement('li');
        li.textContent = issue.message;
        return li;
    }));
    const hidden = count - MAX_ISSUES_SHOWN;
    treeIssuesMore.textContent = hidden > 0 ? t('treeIssues.more', { count: hidden }) : '';
    treeIssuesMore.classList.toggle('hidden', hidden <= 0);

    treeIssuesCopyText = [
        treeIssuesTitle.textContent,
        treeIssuesMessage.textContent,
        '',
        ...issues.map((issue, index) => `${index + 1}. ${issue.message}`)
    ].join('\n');

    treeIssuesModal.classList.remove('hidden');
    treeIssuesModal.classList.add('flex');
    treeIssuesList.scrollTop = 0;
    requestAnimationFrame(() => document.getElementById('btn-ok-tree-issues').focus());
}

function closeTreeIssuesModal() {
    treeIssuesModal.classList.add('hidden');
    treeIssuesModal.classList.remove('flex');
}

async function copyTextToClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return;
    }
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const copied = document.execCommand('copy');
    area.remove();
    if (!copied) throw new Error('copy failed');
}

document.getElementById('btn-copy-tree-issues').addEventListener('click', async () => {
    try {
        await copyTextToClipboard(treeIssuesCopyText);
        showToast(t('treeIssues.copied'), 'success');
    } catch (err) {
        showToast(t('treeIssues.copyFailed'), 'error');
    }
});
document.getElementById('btn-ok-tree-issues').addEventListener('click', closeTreeIssuesModal);
document.getElementById('btn-close-tree-issues').addEventListener('click', closeTreeIssuesModal);
treeIssuesModal.addEventListener('pointerdown', (e) => {
    if (e.target === treeIssuesModal) closeTreeIssuesModal();
});
treeIssuesModal.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeTreeIssuesModal();
});

const SAVED_ISSUES_WARNED_KEY = 'ftc_rule_issues_warned';

// 32-bit FNV-1a hash, used to remember which set of problems was already shown.
function hashText(text) {
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(36);
}

// Warns once about family-rule problems in the tree restored from this browser.
// The same set of problems is not shown again on later visits; once the tree
// is clean the reminder is reset.
function warnAboutSavedTreeIssues(tree) {
    const issues = findTreeRuleIssues(tree);
    let warnedHash = null;
    try {
        warnedHash = localStorage.getItem(SAVED_ISSUES_WARNED_KEY);
    } catch (e) {
        // Ignore storage errors
    }
    if (issues.length === 0) {
        if (warnedHash) {
            try { localStorage.removeItem(SAVED_ISSUES_WARNED_KEY); } catch (e) { /* ignore */ }
        }
        return;
    }
    const hash = hashText(issues.map(i => `${i.code}:${i.nodeIds.join(',')}`).sort().join('|'));
    if (hash === warnedHash) return;
    try {
        localStorage.setItem(SAVED_ISSUES_WARNED_KEY, hash);
    } catch (e) {
        // Ignore storage errors
    }
    openTreeIssuesModal({ kind: 'saved', issues });
}

// ============================================================================
// PARSER CSV RINGAN (EXCEL / GOOGLE SHEETS) & UNDUH TEMPLATE CSV
// ============================================================================
const CSV_COLUMNS = ['id', 'name', 'gender', 'years', 'role', 'father_id', 'mother_id', 'spouse_id', 'spouse_status', 'deceased'];

function detectCsvDelimiter(headerLine) {
    let commas = 0;
    let semicolons = 0;
    let inQuotes = false;
    for (let i = 0; i < headerLine.length; i++) {
        const ch = headerLine[i];
        if (ch === '"') {
            inQuotes = !inQuotes;
        } else if (!inQuotes) {
            if (ch === ',') commas++;
            else if (ch === ';') semicolons++;
        }
    }
    return semicolons > commas ? ';' : ',';
}

function parseCsvRows(rawText) {
    const cleaned = String(rawText || '').replace(/^﻿/, '');
    const firstLineBreak = cleaned.search(/\r?\n/);
    const headerSample = firstLineBreak === -1 ? cleaned : cleaned.slice(0, firstLineBreak);
    const delimiter = detectCsvDelimiter(headerSample);

    const rows = [];
    let currentRow = [];
    let currentCell = '';
    let inQuotes = false;

    for (let i = 0; i < cleaned.length; i++) {
        const ch = cleaned[i];
        const next = cleaned[i + 1];

        if (ch === '"') {
            if (inQuotes && next === '"') {
                currentCell += '"';
                i++;
            } else {
                inQuotes = !inQuotes;
            }
        } else if (ch === delimiter && !inQuotes) {
            currentRow.push(currentCell.trim());
            currentCell = '';
        } else if ((ch === '\r' || ch === '\n') && !inQuotes) {
            if (ch === '\r' && next === '\n') i++;
            currentRow.push(currentCell.trim());
            if (currentRow.some(cell => cell !== '')) {
                rows.push(currentRow);
            }
            currentRow = [];
            currentCell = '';
        } else {
            currentCell += ch;
        }
    }

    currentRow.push(currentCell.trim());
    if (currentRow.some(cell => cell !== '')) {
        rows.push(currentRow);
    }
    return rows;
}

// Reads a CSV cell, removing the apostrophe that export puts in front of
// values a spreadsheet would otherwise run as a formula.
function readCsvCell(row, index) {
    if (index === -1) return '';
    const value = String(row[index] || '').trim();
    return /^'[=+\-@\t\r]/.test(value) ? value.slice(1) : value;
}

// Builds tree data from CSV text. Each row is a person; father_id, mother_id
// and spouse_id refer to other rows' ids, and the optional spouse_status
// (married, divorced or widowed; blank means married) applies to the row's
// spouse_id pair. A later row with an id already used and an empty or equal
// name adds relations to that person, which is how a person with several
// spouses can be written. References are kept even when they point at unknown
// ids so validation can report them; row-level problems are returned in `issues`.
function parseCsvToTreeData(rawText) {
    const rows = parseCsvRows(rawText);
    if (rows.length === 0) {
        throw new Error(t('alerts.csvEmptyData'));
    }

    const headers = rows[0].map(h => h.toLowerCase().trim());
    const colIndex = (name) => headers.indexOf(name);

    const idIdx = colIndex('id');
    const nameIdx = colIndex('name');
    if (idIdx === -1 || nameIdx === -1) {
        throw new Error(t('alerts.csvMissingColumns'));
    }

    const genderIdx = colIndex('gender');
    const yearsIdx = colIndex('years');
    const roleIdx = colIndex('role');
    const fatherIdx = colIndex('father_id');
    const motherIdx = colIndex('mother_id');
    const spouseIdx = colIndex('spouse_id');
    const spouseStatusIdx = colIndex('spouse_status');
    const deceasedIdx = colIndex('deceased');

    const dataRows = rows.slice(1);
    if (dataRows.length === 0) {
        throw new Error(t('alerts.csvEmptyData'));
    }

    const nodes = [];
    const nameById = new Map();
    const rowRelations = [];
    const issues = [];
    const rowIssue = (code, key, params) => issues.push({ code, nodeIds: [], message: t(key, params) });

    dataRows.forEach((row, index) => {
        const rowNumber = index + 2;
        const id = readCsvCell(row, idIdx);
        const name = readCsvCell(row, nameIdx);
        if (!id) {
            rowIssue('CSV_MISSING_ID', 'importErrors.csvMissingId', { row: rowNumber });
            return;
        }

        if (nameById.has(id)) {
            if (name && name !== nameById.get(id)) {
                rowIssue('DUPLICATE_ID', 'importErrors.csvDuplicateId', { row: rowNumber, id: displayValue(id) });
                return;
            }
        } else {
            if (!name) {
                rowIssue('CSV_MISSING_NAME', 'importErrors.csvMissingName', { row: rowNumber, id: displayValue(id) });
                return;
            }
            nameById.set(id, name);
            const years = readCsvCell(row, yearsIdx);
            const deceasedCell = readCsvCell(row, deceasedIdx);
            let deceased = normalizeDeceased(deceasedCell);
            if (deceased === null) {
                rowIssue('CSV_INVALID_DECEASED', 'importErrors.csvInvalidDeceased', { row: rowNumber, value: displayValue(deceasedCell) });
                deceased = false;
            } else if (!deceasedCell) {
                deceased = yearsShowDeath(years);
            }
            nodes.push({
                id,
                name,
                gender: normalizeGender(readCsvCell(row, genderIdx)),
                years,
                role: readCsvCell(row, roleIdx),
                deceased,
                photo: null,
                x: 0,
                y: 0
            });
        }

        rowRelations.push({
            id,
            rowNumber,
            fatherId: readCsvCell(row, fatherIdx),
            motherId: readCsvCell(row, motherIdx),
            spouseId: readCsvCell(row, spouseIdx),
            spouseStatus: readCsvCell(row, spouseStatusIdx)
        });
    });

    if (nodes.length === 0 && issues.length === 0) {
        throw new Error(t('alerts.csvEmptyData'));
    }

    const edges = [];
    const parentChildSeen = new Set();
    const spouseEdgeByPair = new Map();
    const explicitStatus = new Map();

    rowRelations.forEach((rel) => {
        [rel.fatherId, rel.motherId].forEach(parentId => {
            if (!parentId) return;
            const pcKey = `${parentId}\u0000${rel.id}`;
            if (parentChildSeen.has(pcKey)) return;
            parentChildSeen.add(pcKey);
            edges.push({ id: generateId('edge'), type: 'parent-child', source: parentId, target: rel.id });
        });

        if (!rel.spouseId) return;

        const pairKey = [rel.id, rel.spouseId].sort().join('\u0000');
        const existing = spouseEdgeByPair.get(pairKey);
        if (!existing) {
            const edge = { id: generateId('edge'), type: 'spouse', source: rel.id, target: rel.spouseId };
            if (rel.spouseStatus) {
                edge.status = rel.spouseStatus;
                explicitStatus.set(pairKey, rel.spouseStatus);
            }
            spouseEdgeByPair.set(pairKey, edge);
            edges.push(edge);
            return;
        }
        if (!rel.spouseStatus) return;
        const earlier = explicitStatus.get(pairKey);
        if (!earlier) {
            existing.status = rel.spouseStatus;
            explicitStatus.set(pairKey, rel.spouseStatus);
        } else if (earlier.toLowerCase() !== rel.spouseStatus.toLowerCase()) {
            rowIssue('CSV_STATUS_CONFLICT', 'importErrors.csvStatusConflict', {
                row: rel.rowNumber,
                a: displayValue(rel.id),
                b: displayValue(rel.spouseId),
                first: displayValue(earlier),
                second: displayValue(rel.spouseStatus)
            });
        }
    });

    return { nodes, edges, issues };
}

// Validates and applies CSV text. Returns false, leaving the current tree as
// it was, when the data breaks a rule.
function importCsvText(rawText) {
    const parsed = parseCsvToTreeData(rawText);
    let clean;
    try {
        clean = sanitizeTreeData(parsed);
    } catch (err) {
        throw new Error(t('alerts.csvInvalidFile'));
    }
    if (rejectInvalidImport(clean, parsed.issues)) return false;

    commitImportedTree(clean);
    appState.isReadOnly = false;
    if (typeof applyReadOnlyState === 'function') applyReadOnlyState();
    unlinkDriveFile(false);
    if (typeof runAutoLayout === 'function') {
        runAutoLayout();
    } else {
        requestAnimationFrame(() => fitTreeToScreen(true));
        scheduleAutoSave();
    }
    showToast(t('alerts.csvImportSuccess', { count: appState.nodes.length }), 'success');
    return true;
}

// Quotes a CSV cell when needed. Values starting with a formula character get
// a leading apostrophe so spreadsheets show them as text; import removes it.
function escapeCsvCell(value) {
    let cell = value == null ? '' : String(value);
    if (/^[=+\-@\t\r]/.test(cell)) cell = `'${cell}`;
    return /[,"\n\r;]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
}

function toCsvText(rows) {
    return `﻿${rows.map(row => row.map(escapeCsvCell).join(',')).join('\r\n')}`;
}

// Turns a tree into CSV rows (header first), one row per person. A male
// parent goes in father_id and a female one in mother_id; a parent with no
// gender takes the free column. Each spouse pair is written on one row: the
// wife's row when it is free, so a man with several wives is written as each
// wife pointing at him. A pair that finds no free row, or a parent beyond the
// two columns, goes on an extra row with the same id and an empty name.
function buildTreeCsvRows(nodes, edges) {
    const byId = new Map(nodes.map(n => [n.id, n]));
    const genderOf = (id) => (byId.get(id) || {}).gender || '';
    const spouseCell = new Map();
    const extraRows = [];
    const blankRow = (id) => [id, '', '', '', '', '', '', '', '', ''];

    edges.forEach(edge => {
        if (edge.type !== 'spouse' || edge.source === edge.target) return;
        if (!byId.has(edge.source) || !byId.has(edge.target)) return;
        const status = FamilyRules.getSpouseStatus(edge);
        const sourceIsHusband = genderOf(edge.source) === 'male' && genderOf(edge.target) !== 'male';
        const ends = sourceIsHusband ? [edge.target, edge.source] : [edge.source, edge.target];
        const owner = ends.find(id => !spouseCell.has(id));
        if (owner) {
            spouseCell.set(owner, { spouseId: owner === ends[0] ? ends[1] : ends[0], status });
        } else {
            const row = blankRow(ends[0]);
            row[7] = ends[1];
            row[8] = status;
            extraRows.push(row);
        }
    });

    const personRows = nodes.map(node => {
        let fatherId = '';
        let motherId = '';
        FamilyRules.getParents(nodes, edges, node.id).forEach(parentId => {
            const gender = genderOf(parentId);
            if (gender === 'female' && !motherId) motherId = parentId;
            else if (gender === 'male' && !fatherId) fatherId = parentId;
            else if (!fatherId && gender !== 'female') fatherId = parentId;
            else if (!motherId && gender !== 'male') motherId = parentId;
            else {
                const row = blankRow(node.id);
                row[5] = parentId;
                extraRows.push(row);
            }
        });
        const spouse = spouseCell.get(node.id);
        return [
            node.id,
            node.name,
            FamilyRules.isValidGender(node.gender) ? node.gender : '',
            node.years,
            node.role,
            fatherId,
            motherId,
            spouse ? spouse.spouseId : '',
            spouse ? spouse.status : '',
            node.deceased === true ? 'yes' : 'no'
        ];
    });

    return [CSV_COLUMNS, ...personRows, ...extraRows];
}

function exportTreeAsCsv() {
    const csvText = toCsvText(buildTreeCsvRows(appState.nodes, appState.edges));
    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    triggerDownloadUrl(url, `silsilah-keluarga-${new Date().toISOString().slice(0, 10)}.csv`);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(t('alerts.csvDownloaded'), 'success');
}

function downloadCsvTemplate() {
    const templateRows = [
        CSV_COLUMNS,
        ['1', 'Budi Santoso', 'Laki-laki', '1945 - 2015', 'Kepala Keluarga', '', '', '', '', 'yes'],
        ['2', 'Siti Aminah', 'Perempuan', '1950 - Sekarang', 'Istri pertama', '', '', '1', 'widowed', 'no'],
        ['3', 'Rina Wati', 'Perempuan', '1955 - Sekarang', 'Istri kedua', '', '', '1', 'divorced', 'no'],
        ['4', 'Andi Pratama', 'Laki-laki', '1975 - Sekarang', 'Anak dari Siti', '1', '2', '', '', 'no'],
        ['5', 'Nadia Putri', 'Perempuan', '1980 - Sekarang', 'Anak dari Rina', '1', '3', '', '', 'no']
    ];

    const blob = new Blob([toCsvText(templateRows)], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    triggerDownloadUrl(url, 'template-silsilah.csv');
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(t('alerts.csvTemplateDownloaded'), 'success');
}

document.getElementById('btn-import').addEventListener('click', () => {
    fileImportInput.value = '';
    fileImportInput.click();
});

document.getElementById('btn-export-csv')?.addEventListener('click', exportTreeAsCsv);
document.getElementById('btn-download-csv-template')?.addEventListener('click', downloadCsvTemplate);

fileImportInput.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;

    const isCsv = file.name.toLowerCase().endsWith('.csv') || file.type === 'text/csv';
    if (file.size > MAX_IMPORT_BYTES) {
        showToast(t(isCsv ? 'alerts.csvInvalidFile' : 'alerts.jsonInvalidFile'), 'error');
        return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
        if (isCsv) {
            try {
                importCsvText(ev.target.result);
            } catch (err) {
                showToast(err?.message || t('alerts.csvInvalidFile'), 'error');
            }
            return;
        }
        try {
            importJsonText(ev.target.result, { source: 'local' });
        } catch (err) {
            showToast(t('alerts.jsonInvalidFile'), 'error');
        }
    };
    reader.readAsText(file);
});
