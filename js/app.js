// =========================================================================
// REMINDERS, BROWSER NOTIFICATIONS & IN-APP ALERTS
// =========================================================================
function saveReminderSettings() {
    appState.reminders.preClassEnabled = document.getElementById('toggle-preclass-reminder').checked;
    appState.reminders.dailyLogEnabled = document.getElementById('toggle-daily-reminder').checked;
    appState.reminders.dailyLogTime = document.getElementById('daily-reminder-time').value;
    saveState();
    showToast('Reminder preferences updated.', 'info');
}

function requestBrowserNotificationPermission() {
    if (!('Notification' in window)) {
        showToast('Browser notifications not supported here — in-app alerts are active!', 'info');
        return;
    }
    Notification.requestPermission().then(perm => {
        if (perm === 'granted') {
            showToast('Browser notifications enabled for task and class reminders.', 'success');
        } else {
            showToast('Permission dismissed — in-app banner alerts will still notify you.', 'info');
        }
    }).catch(() => showToast('Could not request browser notification permission.', 'info'));
}

function showBrowserNotification(title, options = {}) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    try {
        new Notification(title, options);
    } catch (error) {
        console.warn('Could not show browser notification:', error);
    }
}

function triggerTestPreClassReminder() {
    const stats = computeAttendanceStats();
    const targetSub = stats.weakest || stats.subjectsList[0];
    const msg = targetSub
        ? `Class in 10 mins: ${targetSub.subject} — Current: ${targetSub.pct.toFixed(1)}%. ${targetSub.isDanger ? `Attend to recover toward ${stats.targetPct}%!` : `Safe buffer: ${targetSub.safeToSkip} class(es).`}`
        : 'Class in 10 mins! Check your BunkVibe schedule.';

    showToast('⏰ ' + msg, 'reminder');
    pushInAppAlert('10-Min Pre-Class Reminder', msg);
    showBrowserNotification('BunkVibe • 10-Min Pre-Class Reminder', { body: msg });
}

function triggerTestDailyCheckReminder() {
    const msg = 'Have you marked today’s Present / Absent status on BunkVibe yet?';
    showToast('📋 ' + msg, 'reminder');
    pushInAppAlert('Daily Attendance Check-In', msg);
    showBrowserNotification('BunkVibe • Daily Attendance Check', { body: msg });
}

function checkDailyAttendanceReminder(now = new Date()) {
    if (!appState.isAuthenticated || !appState.reminders.dailyLogEnabled) return;
    const todayStr = formatLocalDate(now);
    if (isDayHoliday(todayStr) || appState.reminders.dailyLogNotifiedOn === todayStr) return;

    const configuredTime = /^\d{2}:\d{2}$/.test(appState.reminders.dailyLogTime || '')
        ? appState.reminders.dailyLogTime
        : '17:30';
    if (now.toTimeString().slice(0, 5) < configuredTime) return;

    const todayName = getDayNameFromDateStr(todayStr);
    const logs = appState.logs[todayStr] || {};
    const scheduledSlots = appState.routine.filter(slot => slot.day === todayName);
    const scheduledIds = new Set(scheduledSlots.map(slot => slot.id));
    const archivedSlots = Object.values(appState.logSnapshots?.[todayStr] || {})
        .filter(slot => slot.day === todayName && !scheduledIds.has(slot.id));
    const extraClasses = appState.extraClasses[todayStr] || [];
    const unmarkedCount = scheduledSlots.filter(slot => !logs[slot.id]).length
        + archivedSlots.filter(slot => !logs[slot.id]).length
        + extraClasses.filter(slot => !slot.status).length;
    if (!unmarkedCount) return;

    appState.reminders.dailyLogNotifiedOn = todayStr;
    const msg = `You still have ${unmarkedCount} ${unmarkedCount === 1 ? 'class' : 'classes'} without an attendance mark today.`;
    showToast(msg, 'reminder');
    pushInAppAlert('Daily Attendance Check-In', msg);
    showBrowserNotification('BunkVibe • Daily Attendance Check', { body: msg });
}

setInterval(() => {
    if (!appState.isAuthenticated) return;
    const now = new Date();
    checkDailyAttendanceReminder(now);
    if (!appState.reminders.preClassEnabled) return;
    const tenMinsAhead = new Date(now.getTime() + 10 * 60000);
    const targetHHMM = tenMinsAhead.toTimeString().slice(0, 5);
    const todayName = now.toLocaleDateString('en-US', { weekday: 'long' });
    const todayStr = getFormattedDateOffset(0);
    if (isDayHoliday(todayStr)) return;

    appState.routine.forEach(slot => {
        if (slot.day === todayName && slot.time === targetHHMM && slot._notifiedOn !== todayStr) {
            slot._notifiedOn = todayStr;
            const stats = computeAttendanceStats();
            const sub = stats.subjectsList.find(s => s.subject === slot.subject && s.type === slot.type);
            const pct = sub ? `${sub.pct.toFixed(1)}%` : '100%';
            const body = `${slot.subject} (${slot.type}) starts in 10 mins at ${slot.time}. Current attendance: ${pct}.`;
            showToast('⏰ ' + body, 'reminder');
            pushInAppAlert('10-Min Class Alert', body);
            showBrowserNotification('BunkVibe • 10-Min Class Alert', { body });
        }
    });
}, 30000);

// =========================================================================
// MODALS (ACCOUNT PROFILE, CLOUD SYNC & ADD SLOT)
// =========================================================================
function openOnboardingModal() {
    const p = appState.profile;
    document.getElementById('modal-account-email-label').textContent = `Signed in as ${appState.account?.email || 'Student'}`;
    document.getElementById('modal-name').value = p.name || '';
    document.getElementById('modal-institute').value = p.institute || '';
    document.getElementById('modal-branch').value = p.branch || '';
    document.getElementById('modal-year').value = p.year || '';
    document.getElementById('modal-batch').value = p.batch || '';
    document.getElementById('modal-phone').value = p.phone || '';
    document.getElementById('modal-min-pct').value = p.minAttendance || '';
    document.getElementById('modal-exam-date').value = p.examStartDate || '';
    document.getElementById('onboarding-modal').classList.remove('hidden');
}

function closeOnboardingModal() {
    document.getElementById('onboarding-modal').classList.add('hidden');
}

function saveModalProfile(e) {
    e.preventDefault();
    const minInput = document.getElementById('modal-min-pct').value.trim();
    appState.profile = {
        name: document.getElementById('modal-name').value.trim(),
        institute: document.getElementById('modal-institute').value.trim(),
        branch: document.getElementById('modal-branch').value.trim(),
        year: document.getElementById('modal-year').value.trim(),
        batch: document.getElementById('modal-batch').value.trim(),
        phone: document.getElementById('modal-phone').value.trim(),
        minAttendance: normalizeAttendanceTarget(minInput),
        examStartDate: document.getElementById('modal-exam-date').value
    };
    closeOnboardingModal();
    saveState();
    showToast(`Profile updated. Target set to ${appState.profile.minAttendance}%.`, 'success');
}

function saveInlineProfile(e) {
    e.preventDefault();
    const minInput = document.getElementById('prof-min-pct').value.trim();
    appState.profile = {
        name: document.getElementById('prof-name').value.trim(),
        institute: document.getElementById('prof-institute').value.trim(),
        phone: document.getElementById('prof-phone').value.trim(),
        branch: document.getElementById('prof-branch').value.trim(),
        year: document.getElementById('prof-year').value.trim(),
        batch: document.getElementById('prof-batch').value.trim(),
        minAttendance: normalizeAttendanceTarget(minInput),
        examStartDate: document.getElementById('prof-exam-date').value
    };
    saveState();
    showToast(`Profile saved (Target: ${appState.profile.minAttendance}%).`, 'success');
}

function openCloudSyncModal() {
    document.getElementById('sync-modal-user-label').textContent = appState.account?.email || 'Signed in';
    document.getElementById('cloud-sync-modal').classList.remove('hidden');
    updateCloudSyncStatus();
    lucide.createIcons();
}

function closeCloudSyncModal() {
    document.getElementById('cloud-sync-modal').classList.add('hidden');
}

async function triggerManualCloudSync() {
    if (!supabaseSession) {
        showToast('Sign in to sync your BunkVibe data.', 'info');
        return;
    }
    clearTimeout(cloudSaveTimer);
    await persistCloudState(true);
}

function exportCloudBackupJSON() {
    const blob = new Blob([JSON.stringify(appState, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeAccount = String(appState.account?.email || 'account').replace(/[^a-z0-9._-]/gi, '_');
    a.download = 'BunkVibe_Backup_' + safeAccount + '.json';
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('BunkVibe backup JSON downloaded.', 'success');
}

function openAddSlotModal(defaultDay = 'Monday') {
    document.getElementById('slot-mode').value = 'routine';
    document.getElementById('slot-modal-title').textContent = 'Add Class to Weekly Routine';
    document.getElementById('slot-day-wrapper').classList.remove('hidden');
    document.getElementById('slot-day').value = defaultDay;
    document.getElementById('slot-subject').value = '';
    document.getElementById('slot-modal').classList.remove('hidden');
}

function openExtraClassModal() {
    if (isDayHoliday(selectedMarkingDate)) {
        showToast('Remove the day holiday before adding an extra class.', 'info');
        return;
    }
    document.getElementById('slot-mode').value = 'extra';
    document.getElementById('slot-modal-title').textContent = `Add Extra Class (${selectedMarkingDate})`;
    document.getElementById('slot-day-wrapper').classList.add('hidden');
    document.getElementById('slot-subject').value = '';
    document.getElementById('slot-modal').classList.remove('hidden');
}

function closeSlotModal() {
    document.getElementById('slot-modal').classList.add('hidden');
}

function autoAdjustWeight() {
    const t = document.getElementById('slot-type').value;
    document.getElementById('slot-weight').value = t === 'Lab' ? 2 : 1;
}

function saveNewSlot(e) {
    e.preventDefault();
    const mode = document.getElementById('slot-mode').value;
    const time = document.getElementById('slot-time').value;
    const type = document.getElementById('slot-type').value;
    const subject = document.getElementById('slot-subject').value.trim();
    const weight = Math.min(4, Math.max(1, Number(document.getElementById('slot-weight').value) || 1));

    if (mode === 'extra') {
        if (isDayHoliday(selectedMarkingDate)) {
            closeSlotModal();
            showToast('Remove the day holiday before adding an extra class.', 'info');
            return;
        }
        if (!appState.extraClasses[selectedMarkingDate]) appState.extraClasses[selectedMarkingDate] = [];
        appState.extraClasses[selectedMarkingDate].push({
            id: `ex_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
            time,
            subject,
            type,
            weight
        });
        showToast(`Added extra ${subject} class on ${selectedMarkingDate}.`, 'success');
    } else {
        const day = document.getElementById('slot-day').value;
        appState.routine.push({
            id: `r_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
            day,
            time,
            subject,
            type,
            weight
        });
        showToast(`Added ${subject} (${type}) to ${day} routine.`, 'success');
    }

    closeSlotModal();
    saveState();
}

// =========================================================================
// TOAST NOTIFICATION HELPER
// =========================================================================
function showToast(message, variant = 'info') {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    const styles = {
        success: 'bg-emerald-600 text-white border-emerald-500',
        reminder: 'bg-indigo-600 text-white border-indigo-400 shadow-indigo-500/30',
        info: 'bg-slate-900 dark:bg-slate-800 text-white border-slate-700'
    };
    toast.className = `pointer-events-auto p-3.5 rounded-2xl border shadow-xl text-xs font-semibold flex items-start gap-2.5 transition-all duration-300 ${styles[variant] || styles.info}`;
    const icon = document.createElement('span');
    icon.className = 'mt-0.5 shrink-0';
    icon.textContent = variant === 'reminder' ? '⏰' : (variant === 'success' ? '✓' : 'ℹ');
    const text = document.createElement('span');
    text.className = 'leading-relaxed';
    text.textContent = String(message);
    toast.append(icon, text);
    container.appendChild(toast);
    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(8px)';
        setTimeout(() => toast.remove(), 300);
    }, 4200);
}

// =========================================================================
// MASTER REFRESH & INITIALIZATION
// =========================================================================
function refreshAllUI() {
    const stats = computeAttendanceStats();
    renderHeaderAndProfile(stats);
    if (document.getElementById('daily-classes-container')) renderTodayTab(stats);
    if (document.getElementById('monthly-calendar-grid')) renderCalendarTab(stats);
    if (document.getElementById('rec-overall-pct')) renderRecoveryTab(stats);
    if (document.getElementById('manual-weekly-grid')) renderSetupTab();
    if (document.getElementById('todo-task-list')) renderTodoTab();
    if (document.getElementById('report-table-body')) renderReportsTab(stats);
    lucide.createIcons();
}

// =========================================================================
// DYNAMIC TAB PARTIAL LOADER
// =========================================================================
const TAB_PARTIAL_FILES = {
    'today': 'tabs/home-today.html',
    'calendar': 'tabs/calendar-subjects.html',
    'todos': 'tabs/todo-list.html',
    'recovery': 'tabs/smart-recovery-simulator.html',
    'setup': 'tabs/routine-setup.html',
    'routine-import': 'tabs/automatic-routine.html',
    'reports': 'tabs/reports-reminders.html',
    'coffee': 'tabs/buy-me-a-coffee.html'
};

async function loadTabPartials() {
    const entries = Object.entries(TAB_PARTIAL_FILES);
    await Promise.all(entries.map(async ([tabId, filePath]) => {
        const container = document.getElementById(`tab-${tabId}`);
        if (!container) return;
        try {
            const response = await fetch(filePath);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            container.innerHTML = await response.text();
        } catch (err) {
            console.warn(`Could not fetch ${filePath} (if opening via file://, serve over a local web server):`, err);
            container.innerHTML = `
                <div class="m-4 rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300" role="alert">
                    Could not load this section. Run BunkVibe from a local web server or check your connection, then reload.
                </div>
            `;
        }
    }));
}

window.addEventListener('DOMContentLoaded', async () => {
    await loadTabPartials();
    try {
        await initializeSupabaseAuth();
    } catch (error) {
        console.error('Could not initialize Supabase authentication:', error);
        showToast(error.message || 'Could not initialize cloud accounts.', 'info');
    }
    applyTheme();
    renderAuthGate();
    document.getElementById('developer-intro-modal').classList.remove('hidden');
    lucide.createIcons();
    switchTab(appState.isNewSignupOnboarding ? 'setup' : 'today');
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
            if (!document.getElementById('developer-intro-modal').classList.contains('hidden')) {
                closeDeveloperIntro();
            } else {
                closeCoffeeModal();
            }
        }
    });
    checkTodoNotifications();
    setInterval(checkTodoNotifications, 30000);
});
