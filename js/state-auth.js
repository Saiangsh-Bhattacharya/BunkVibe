// =========================================================================
// STATE MANAGEMENT, AUTHENTICATION & CROSS-DEVICE SYNC ENGINE
// =========================================================================
const STORAGE_KEY = 'bunkwise_app_state_v2';
const ACCOUNT_STORAGE_PREFIX = STORAGE_KEY + ':';
const ACTIVE_ACCOUNT_STORAGE_KEY = 'bunkwise_active_account_v2';
const USERS_DB_KEY = 'bunkwise_registered_users_v2';
function escapeHTML(value) {
    return String(value ?? '').replace(/[&<>"']/g, character => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    }[character]));
}

function inlineJSArg(value) {
    const jsonValue = JSON.stringify(String(value)).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
    return escapeHTML(jsonValue);
}

let supabaseSession = null;
let pendingAuthUserId = null;
let cloudSaveTimer = null;
let cloudSyncInProgress = false;
let cloudSyncPending = false;
let cloudSyncPendingManual = false;
let cloudSavePromise = null;
let cloudSyncError = '';
let activeStorageKey = STORAGE_KEY;

function formatLocalDate(d) {
    const pad = value => String(value).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function parseLocalDate(dateStr) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
    if (!match) return null;

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const date = new Date(year, month - 1, day);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
    date.setHours(0, 0, 0, 0);
    return date;
}

function normalizeAttendanceTarget(value, fallback = 75) {
    if (value === null || value === undefined || String(value).trim() === '') return fallback;
    const target = Number(value);
    return Number.isFinite(target) ? Math.min(100, Math.max(1, target)) : fallback;
}

function loadUsersDb() {
    try {
        const parsed = JSON.parse(localStorage.getItem(USERS_DB_KEY) || '{}');
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (error) {
        console.error('Could not read local account records:', error);
        return {};
    }
}

function getFormattedDateOffset(daysOffset = 0) {
    const d = new Date();
    d.setDate(d.getDate() + daysOffset);
    return formatLocalDate(d);
}

function getDayNameFromDateStr(dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const dateObj = new Date(y, m - 1, d);
    return dateObj.toLocaleDateString('en-US', {
        weekday: 'long'
    });
}

function createDefaultState() {
    return {
        theme: 'light',
        isAuthenticated: false,
        isNewSignupOnboarding: false,
        account: {
            email: '',
            provider: '',
            googleSub: '',
            syncKey: '',
            lastSynced: '',
            driveVersion: '',
            dataUpdatedAt: ''
        },
        profile: {
            name: '',
            institute: '',
            branch: '',
            year: '',
            batch: '',
            phone: '',
            minAttendance: 75,
            examStartDate: ''
        },
        routine: [],
        baseline: {},
        logs: {},
        logSnapshots: {},
        holidays: {},
        extraClasses: {},
        todoTasks: [],
        reminders: {
            preClassEnabled: true,
            dailyLogEnabled: true,
            dailyLogTime: '17:30',
            dailyLogNotifiedOn: ''
        },
        inAppAlerts: []
    };
}

function normalizeAppState(value) {
    const defaults = createDefaultState();
    const source = value && typeof value === 'object' ? value : {};
    const validRoutineDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return {
        ...defaults,
        ...source,
        account: {...defaults.account,
            ...(source.account || {}),
            dataUpdatedAt: typeof source.account?.dataUpdatedAt === 'string' ? source.account.dataUpdatedAt : ''
        },
        profile: {...defaults.profile,
            ...(source.profile || {}),
            minAttendance: normalizeAttendanceTarget(source.profile?.minAttendance)
        },
        routine: Array.isArray(source.routine)
            ? source.routine
                .filter(slot => slot &&
                    typeof slot === 'object' &&
                    typeof slot.id === 'string' &&
                    validRoutineDays.includes(slot.day) &&
                    typeof slot.time === 'string' &&
                    /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(slot.time) &&
                    typeof slot.subject === 'string' &&
                    Boolean(slot.subject.trim()) &&
                    (slot.type === 'Theory' || slot.type === 'Lab'))
                .map(slot => {
                    const defaultWeight = slot.type === 'Lab' ? 2 : 1;
                    const weight = Number(slot.weight);
                    return {
                        ...slot,
                        weight: Number.isFinite(weight) ? Math.min(4, Math.max(1, weight)) : defaultWeight
                    };
                })
            : [],
        baseline: source.baseline && typeof source.baseline === 'object' && !Array.isArray(source.baseline) ? source.baseline : {},
        logs: source.logs && typeof source.logs === 'object' ? source.logs : {},
        logSnapshots: source.logSnapshots && typeof source.logSnapshots === 'object' ? source.logSnapshots : {},
        holidays: source.holidays && typeof source.holidays === 'object' && !Array.isArray(source.holidays) ? source.holidays : {},
        extraClasses: source.extraClasses && typeof source.extraClasses === 'object' ? source.extraClasses : {},
        todoTasks: Array.isArray(source.todoTasks) ? source.todoTasks.filter(task => task && typeof task === 'object' && typeof task.title === 'string' && typeof task.deadlineDate === 'string') : [],
        reminders: {...defaults.reminders,
            ...(source.reminders || {})
        },
        inAppAlerts: Array.isArray(source.inAppAlerts) ? source.inAppAlerts : []
    };
}

function getAccountStorageKey(account) {
    const email = String(account?.email || '').trim().toLowerCase();
    if (!email) return STORAGE_KEY;
    const provider = account?.provider === 'google' ? 'google' : 'email';
    return ACCOUNT_STORAGE_PREFIX + provider + ':' + encodeURIComponent(email);
}

function getStoredAccountState(account) {
    const key = getAccountStorageKey(account);
    try {
        const raw = localStorage.getItem(key);
        return { key, state: raw ? normalizeAppState(JSON.parse(raw)) : null };
    } catch (error) {
        console.error('Could not read saved account data:', error);
        return { key, state: null };
    }
}

function removeLegacyLocalCredentials(email) {
    try {
        const users = loadUsersDb();
        if (!Object.prototype.hasOwnProperty.call(users, email)) return;
        delete users[email];
        if (Object.keys(users).length) {
            localStorage.setItem(USERS_DB_KEY, JSON.stringify(users));
        } else {
            localStorage.removeItem(USERS_DB_KEY);
        }
    } catch (error) {
        console.error('Could not remove the legacy local account record:', error);
    }
}

let appState = loadState();
let activeTab = 'today';
let coffeePromptShownForAuth = false;
let developerIntroPending = true;
let selectedMarkingDate = getFormattedDateOffset(0);
let calendarViewDate = new Date();
let subjectFilter = 'ALL';

function loadState() {
    try {
        const activeKey = localStorage.getItem(ACTIVE_ACCOUNT_STORAGE_KEY) || '';
        if (activeKey.startsWith(ACCOUNT_STORAGE_PREFIX)) {
            const activeRaw = localStorage.getItem(activeKey);
            if (activeRaw) {
                const activeState = normalizeAppState(JSON.parse(activeRaw));
                if (getAccountStorageKey(activeState.account) === activeKey) {
                    const demoEmails = ['student@bunkwise.app', 'aarav.cse@nit.edu.in'];
                    if (demoEmails.includes(String(activeState.account.email || '').toLowerCase())) {
                        localStorage.removeItem(activeKey);
                        localStorage.removeItem(ACTIVE_ACCOUNT_STORAGE_KEY);
                        const usersDb = loadUsersDb();
                        demoEmails.forEach(email => delete usersDb[email]);
                        localStorage.setItem(USERS_DB_KEY, JSON.stringify(usersDb));
                        return createDefaultState();
                    }
                    activeStorageKey = activeKey;
                    return activeState;
                }
            }
        }

        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            const demoEmails = ['student@bunkwise.app', 'aarav.cse@nit.edu.in'];
            if (demoEmails.includes(String(parsed.account ?.email || '').toLowerCase())) {
                localStorage.removeItem(STORAGE_KEY);
                localStorage.removeItem(ACTIVE_ACCOUNT_STORAGE_KEY);
                const usersDb = loadUsersDb();
                demoEmails.forEach(email => delete usersDb[email]);
                localStorage.setItem(USERS_DB_KEY, JSON.stringify(usersDb));
                return createDefaultState();
            }
            const state = normalizeAppState(parsed);
            const accountKey = getAccountStorageKey(state.account);
            if (accountKey !== STORAGE_KEY) {
                const existing = localStorage.getItem(accountKey);
                let migratedState = state;
                if (existing) {
                    try {
                        migratedState = normalizeAppState(JSON.parse(existing));
                    } catch (migrationError) {
                        console.error('Could not read the existing account migration record:', migrationError);
                        localStorage.setItem(accountKey, JSON.stringify(state));
                        migratedState = state;
                    }
                } else {
                    localStorage.setItem(accountKey, JSON.stringify(state));
                }
                localStorage.removeItem(STORAGE_KEY);
                localStorage.setItem(ACTIVE_ACCOUNT_STORAGE_KEY, accountKey);
                activeStorageKey = accountKey;
                return migratedState;
            }
            activeStorageKey = STORAGE_KEY;
            return state;
        }
    } catch (e) {
        console.error('Failed to load state:', e);
    }
    activeStorageKey = STORAGE_KEY;
    return createDefaultState();
}

function saveState(options = {}) {
    try {
        if (!options.preserveDataUpdatedAt) {
            appState.account.dataUpdatedAt = new Date().toISOString();
        }
        activeStorageKey = getAccountStorageKey(appState.account);
        if (activeStorageKey !== STORAGE_KEY) {
            localStorage.setItem(ACTIVE_ACCOUNT_STORAGE_KEY, activeStorageKey);
        } else {
            localStorage.removeItem(ACTIVE_ACCOUNT_STORAGE_KEY);
        }
        localStorage.setItem(activeStorageKey, JSON.stringify(appState));
    } catch (e) {
        console.error('Failed to save state:', e);
    }
    refreshAllUI();
    if (appState.isAuthenticated && supabaseSession) {
        clearTimeout(cloudSaveTimer);
        cloudSaveTimer = setTimeout(() => persistCloudState(), 900);
    }
}

window.addEventListener('storage', event => {
    if (!appState.isAuthenticated || !supabaseSession || event.key !== activeStorageKey || !event.newValue) return;
    try {
        const incomingState = normalizeAppState(JSON.parse(event.newValue));
        if (incomingState.account?.userId !== supabaseSession.user.id) return;
        appState = incomingState;
        applyTheme();
        renderAuthGate();
        refreshAllUI();
    } catch (error) {
        console.error('Could not synchronize saved account data:', error);
    }
});

// =========================================================================
// AUTHENTICATION HANDLERS (LOGIN, SIGN UP, GOOGLE AUTH, LOGOUT)
// =========================================================================
function switchAuthMode(mode) {
    const loginBtn = document.getElementById('auth-tab-login');
    const signupBtn = document.getElementById('auth-tab-signup');
    const loginPanel = document.getElementById('auth-login-panel');
    const signupPanel = document.getElementById('auth-signup-panel');

    if (mode === 'login') {
        loginBtn.className = 'flex-1 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-white dark:bg-[#0A0A0A] text-red-600 dark:text-red-400 shadow-sm transition';
        signupBtn.className = 'flex-1 py-2.5 rounded-xl text-xs sm:text-sm font-bold text-slate-600 dark:text-slate-400 transition';
        loginPanel.classList.remove('hidden');
        signupPanel.classList.add('hidden');
    } else {
        signupBtn.className = 'flex-1 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-white dark:bg-[#0A0A0A] text-red-600 dark:text-red-400 shadow-sm transition';
        loginBtn.className = 'flex-1 py-2.5 rounded-xl text-xs sm:text-sm font-bold text-slate-600 dark:text-slate-400 transition';
        signupPanel.classList.remove('hidden');
        loginPanel.classList.add('hidden');
    }
    lucide.createIcons();
}

async function handleEmailLogin(e) {
    e.preventDefault();
    const email = document.getElementById('login-email').value.trim().toLowerCase();
    const password = document.getElementById('login-password').value;
    try {
        const client = getSupabaseClient();
        const { data, error } = await client.auth.signInWithPassword({ email, password });
        if (error) throw error;
        if (!data.session) throw new Error('Sign-in did not return an active session.');
        await activateSupabaseSession(data.session);
        showToast(`Welcome back, ${appState.profile.name || email}! Your data is synced to your account.`, 'success');
    } catch (error) {
        console.error('Email sign-in failed:', error);
        showToast(error.message || 'Email sign-in could not finish.', 'info');
    }
}

async function handleEmailSignUp(e) {
    e.preventDefault();
    if (!document.getElementById('signup-legal-consent').checked) {
        showToast('Please agree to the Terms and acknowledge the Privacy Policy to create an account.', 'info');
        return;
    }
    const name = document.getElementById('su-name').value.trim();
    const institute = document.getElementById('su-institute').value.trim();
    const department = document.getElementById('su-department').value.trim();
    const batch = document.getElementById('su-batch').value.trim();
    const year = document.getElementById('su-year').value;
    const phone = document.getElementById('su-phone').value.trim();
    const minPctVal = document.getElementById('su-min-pct').value.trim();
    const email = document.getElementById('su-email').value.trim().toLowerCase();
    const password = document.getElementById('su-password').value;
    try {
        const client = getSupabaseClient();
        const newProfile = {
            name,
            institute,
            branch: department,
            batch,
            year,
            phone,
            minAttendance: normalizeAttendanceTarget(minPctVal),
            examStartDate: getFormattedDateOffset(45)
        };
        const { data, error } = await client.auth.signUp({
            email,
            password,
            options: {
                data: {
                    bunkvibe_profile: newProfile,
                    bunkvibe_new_account: true
                },
                emailRedirectTo: window.location.origin + window.location.pathname
            }
        });
        if (error) throw error;
        if (!data.session) {
            showToast('Account created. Check your email to confirm it, then sign in.', 'success');
            switchAuthMode('login');
            document.getElementById('login-email').value = email;
            return;
        }
        await activateSupabaseSession(data.session);
        showToast(`Account created for ${name}. Finish setting up your routine.`, 'success');
    } catch (error) {
        console.error('Email sign-up failed:', error);
        showToast(error.message || 'Account could not be created.', 'info');
    }
}

function getSupabaseClient() {
    if (!window.bunkvibeSupabase) {
        throw new Error('Cloud accounts are not configured. Set the Supabase environment variables in Vercel.');
    }
    return window.bunkvibeSupabase;
}

async function requestCloudState(method, state) {
    const response = await fetch('/api/state', {
        method,
        headers: {
            Authorization: `Bearer ${supabaseSession.access_token}`,
            ...(method === 'PUT' ? { 'Content-Type': 'application/json' } : {})
        },
        ...(method === 'PUT' ? { body: JSON.stringify({ state }) } : {})
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `Cloud storage request failed (${response.status}).`);
    return result;
}

async function activateSupabaseSession(session) {
    getSupabaseClient();
    supabaseSession = session;
    pendingAuthUserId = session.user.id;
    cloudSyncError = '';
    const user = session.user;
    const email = String(user.email || '').trim().toLowerCase();
    if (!email) {
        pendingAuthUserId = null;
        throw new Error('Your account did not provide an email address.');
    }

    let remote;
    try {
        remote = await requestCloudState('GET');
    } catch (error) {
        pendingAuthUserId = null;
        throw error;
    }
    const identityProvider = user.app_metadata?.provider || user.identities?.[0]?.provider;
    const provider = identityProvider === 'google' ? 'google' : 'email';
    const savedLocal = getStoredAccountState({ email, provider }).state;
    const localMatches = savedLocal &&
        String(savedLocal.account?.email || '').trim().toLowerCase() === email;
    const localUpdatedAt = Date.parse(savedLocal?.account?.dataUpdatedAt || '');
    const remoteUpdatedAt = Date.parse(remote.state?.account?.dataUpdatedAt || '');
    const preferLocalState = localMatches &&
        Number.isFinite(localUpdatedAt) &&
        (!Number.isFinite(remoteUpdatedAt) || localUpdatedAt > remoteUpdatedAt);
    const nextState = remote.state
        ? (preferLocalState ? savedLocal : normalizeAppState(remote.state))
        : localMatches
            ? savedLocal
            : createDefaultState();

    if (!remote.state && !localMatches) {
        const metadataProfile = user.user_metadata?.bunkvibe_profile;
        const displayName = user.user_metadata?.full_name || user.user_metadata?.name || '';
        nextState.profile = {
            ...nextState.profile,
            ...(metadataProfile && typeof metadataProfile === 'object' ? metadataProfile : {}),
            name: metadataProfile?.name || displayName || nextState.profile.name
        };
        nextState.isNewSignupOnboarding = true;
    }

    nextState.account = {
        ...nextState.account,
        email,
        provider,
        userId: user.id,
        syncKey: '',
        googleSub: '',
        driveVersion: '',
        lastSynced: remote.updatedAt || ''
    };
    nextState.isAuthenticated = true;
    appState = nextState;
    activeStorageKey = getAccountStorageKey(appState.account);
    removeLegacyLocalCredentials(email);
    saveState({ preserveDataUpdatedAt: true });
    renderAuthGate();
    applyTheme();
    switchTab(appState.isNewSignupOnboarding ? 'setup' : 'today');
    updateCloudSyncStatus();
    pendingAuthUserId = null;
}

function persistCloudState(manual = false) {
    if (!supabaseSession || !appState.isAuthenticated) return Promise.resolve(false);
    if (cloudSyncInProgress) {
        cloudSyncPending = true;
        cloudSyncPendingManual = cloudSyncPendingManual || manual;
        return cloudSavePromise || Promise.resolve(false);
    }

    cloudSyncInProgress = true;
    cloudSavePromise = (async() => {
        let showSuccess = manual;
        let success = true;
        do {
            cloudSyncPending = false;
            showSuccess = showSuccess || cloudSyncPendingManual;
            cloudSyncPendingManual = false;
            const session = supabaseSession;
            if (!session || !appState.isAuthenticated) break;

            const snapshot = normalizeAppState(appState);
            snapshot.isAuthenticated = false;
            snapshot.account.lastSynced = new Date().toISOString();
            try {
                const result = await requestCloudState('PUT', snapshot);
                appState.account.lastSynced = result.updatedAt || snapshot.account.lastSynced;
                cloudSyncError = '';
                localStorage.setItem(activeStorageKey, JSON.stringify(appState));
            } catch (error) {
                console.error('Could not sync BunkVibe data:', error);
                cloudSyncError = error.message || 'Cloud sync failed.';
                cloudSyncPending = false;
                success = false;
            }
        } while (cloudSyncPending && supabaseSession && success);

        cloudSyncInProgress = false;
        cloudSavePromise = null;
        updateCloudSyncStatus();
        if (showSuccess && success) showToast('Your BunkVibe data is synced to your account.', 'success');
        else if (manual && !success) showToast('Cloud sync failed: ' + cloudSyncError, 'info');
        return success;
    })();
    return cloudSavePromise;
}

async function initializeSupabaseAuth() {
    const client = window.bunkvibeSupabase;
    if (!client) {
        appState = createDefaultState();
        activeStorageKey = STORAGE_KEY;
        return;
    }

    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    supabaseSession = data.session;
    if (supabaseSession) {
        try {
            await activateSupabaseSession(supabaseSession);
        } catch (authError) {
            pendingAuthUserId = null;
            console.error('Could not load the signed-in account:', authError);
            appState = createDefaultState();
            activeStorageKey = STORAGE_KEY;
            showToast(authError.message || 'Could not load your cloud data.', 'info');
        }
    } else {
        appState = createDefaultState();
        activeStorageKey = STORAGE_KEY;
    }

    client.auth.onAuthStateChange((event, session) => {
        if (event === 'SIGNED_OUT') {
            supabaseSession = null;
            clearTimeout(cloudSaveTimer);
            appState = createDefaultState();
            activeStorageKey = STORAGE_KEY;
            applyTheme();
            renderAuthGate();
            refreshAllUI();
            return;
        }
        if (session) supabaseSession = session;
        if (session && session.user.id !== appState.account?.userId && session.user.id !== pendingAuthUserId) {
            setTimeout(() => {
                if (session.user.id === appState.account?.userId || session.user.id === pendingAuthUserId) return;
                activateSupabaseSession(session).catch(authError => {
                    pendingAuthUserId = null;
                    console.error('Could not load the signed-in account:', authError);
                    showToast(authError.message || 'Could not load your cloud data.', 'info');
                });
            }, 0);
        }
    });
}

function handleGoogleAuth(mode) {
    if (mode === 'signup' && !document.getElementById('signup-legal-consent').checked) {
        showToast('Please agree to the Terms and acknowledge the Privacy Policy to create an account.', 'info');
        document.getElementById('signup-legal-consent').focus();
        return;
    }
    const client = window.bunkvibeSupabase;
    if (!client) {
        showToast('Cloud accounts are not configured. Set the Supabase environment variables in Vercel.', 'info');
        return;
    }
    client.auth.signInWithOAuth({
        provider: 'google',
        options: {
            redirectTo: window.location.origin + window.location.pathname
        }
    }).then(({ error }) => {
        if (error) throw error;
    }).catch(error => {
        console.error('Google sign-in could not start:', error);
        showToast(error.message || 'Google sign-in could not start.', 'info');
    });
}

async function logoutUser() {
    clearTimeout(cloudSaveTimer);
    const email = appState.account?.email || '';
    if (supabaseSession && !await persistCloudState()) {
        showToast('Your latest changes could not be synced. You are still signed in; try syncing again before logging out.', 'info');
        return;
    }
    const client = window.bunkvibeSupabase;
    if (client) {
        const { error } = await client.auth.signOut();
        if (error) {
            console.error('Could not sign out:', error);
            showToast(error.message || 'Could not sign out.', 'info');
            return;
        }
    }
    supabaseSession = null;
    appState.isAuthenticated = false;
    saveState({ preserveDataUpdatedAt: true });
    renderAuthGate();
    switchAuthMode('login');
    showToast(`Logged out${email ? ' from ' + email : ''}. Your cloud account and device copy remain saved.`, 'info');
}

function finishOnboardingToHome() {
    appState.isNewSignupOnboarding = false;
    saveState();
    switchTab('today');
    showToast('Routine saved! Welcome to your BunkVibe Home dashboard.', 'success');
}

function renderAuthGate() {
    const authScreen = document.getElementById('auth-screen');
    const mainShell = document.getElementById('main-app-shell');
    const postSignupBanner = document.getElementById('post-signup-guide-banner');
    const coffeeFloatingTab = document.getElementById('coffee-floating-tab');

    if (appState.isAuthenticated) {
        authScreen.classList.add('hidden');
        mainShell.classList.remove('hidden');
        coffeeFloatingTab.classList.remove('hidden');
        coffeeFloatingTab.classList.add('flex');
        if (appState.isNewSignupOnboarding) {
            postSignupBanner.classList.remove('hidden');
        } else {
            postSignupBanner.classList.add('hidden');
        }
        if (!coffeePromptShownForAuth && !developerIntroPending) {
            coffeePromptShownForAuth = true;
            openCoffeeModal();
        }
    } else {
        authScreen.classList.remove('hidden');
        mainShell.classList.add('hidden');
        coffeeFloatingTab.classList.add('hidden');
        coffeeFloatingTab.classList.remove('flex');
        coffeePromptShownForAuth = false;
        closeCoffeeModal();
    }
}

function openCoffeeModal() {
    document.getElementById('coffee-modal').classList.remove('hidden');
    lucide.createIcons();
}

function closeDeveloperIntro() {
    const modal = document.getElementById('developer-intro-modal');
    if (modal.classList.contains('hidden')) return;
    modal.classList.add('hidden');
    developerIntroPending = false;
    if (appState.isAuthenticated && !coffeePromptShownForAuth) {
        coffeePromptShownForAuth = true;
        openCoffeeModal();
    }
}

function closeCoffeeModal() {
    document.getElementById('coffee-modal').classList.add('hidden');
}

async function copyUPIId() {
    try {
        await navigator.clipboard.writeText('9863434600@fam');
        showToast('UPI ID copied to clipboard.', 'success');
    } catch (error) {
        console.error('Could not copy UPI ID:', error);
        showToast('Could not access the clipboard. Please copy the UPI ID manually.', 'info');
    }
}
