// =========================================================================
// THEME & NAVIGATION TABS
// =========================================================================
function applyTheme() {
    const html = document.documentElement;
    if (appState.theme === 'dark') {
        html.classList.add('dark');
    } else {
        html.classList.remove('dark');
    }
}

function toggleTheme() {
    appState.theme = appState.theme === 'dark' ? 'light' : 'dark';
    applyTheme();
    saveState();
}

function switchTab(tabId) {
    activeTab = tabId;
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.add('hidden'));
    const target = document.getElementById(`tab-${tabId}`);
    if (target) target.classList.remove('hidden');

    document.querySelectorAll('.nav-tab').forEach(btn => {
        const isSelected = btn.getAttribute('data-tab') === tabId;
        if (isSelected) {
            btn.className = 'nav-tab flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap bg-indigo-600 text-white shadow-sm shadow-indigo-500/20 transition';
        } else {
            btn.className = 'nav-tab flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1F2937] transition';
        }
    });

    refreshAllUI();
}

// =========================================================================
// CORE ATTENDANCE CALCULATION ENGINE
// =========================================================================
function computeAttendanceStats() {
    const subjectsMap = {};

    Object.entries(appState.baseline || {}).forEach(([key, item]) => {
        if (!item || typeof item !== 'object') return;
        const attended = Math.max(0, Number(item.attended) || 0);
        const total = Math.max(attended, Number(item.total) || 0);
        const weight = Math.min(4, Math.max(1, Number(item.weight) || 1));
        subjectsMap[key] = {
            key,
            subject: key.split('::')[0],
            type: item.type,
            weight,
            attendedClasses: attended,
            totalClasses: total,
            weeklySlots: 0
        };
    });

    appState.routine.forEach(slot => {
        if (!slot || !slot.subject || !slot.type) return;
        const key = `${slot.subject}::${slot.type}`;
        if (!subjectsMap[key]) {
            subjectsMap[key] = {
                key,
                subject: slot.subject,
                type: slot.type,
                weight: Number(slot.weight) || (slot.type === 'Lab' ? 2 : 1),
                attendedClasses: 0,
                totalClasses: 0,
                weeklySlots: 0
            };
        }
        subjectsMap[key].weeklySlots += 1;
    });

    Object.entries(appState.logs || {}).forEach(([dateStr, dayRecord]) => {
        if (isDayHoliday(dateStr)) return;
        if (!dayRecord || typeof dayRecord !== 'object' || Array.isArray(dayRecord)) return;
        const dayName = getDayNameFromDateStr(dateStr);
        const dayRoutine = appState.routine.filter(r => r.day === dayName);

        Object.entries(dayRecord).forEach(([slotId, status]) => {
            if (status === 'cancelled' || !status) return;
            const slot = appState.logSnapshots?.[dateStr]?.[slotId] || dayRoutine.find(r => r.id === slotId);
            if (!slot) return;

            const key = `${slot.subject}::${slot.type}`;
            if (!subjectsMap[key]) {
                subjectsMap[key] = {
                    key,
                    subject: slot.subject,
                    type: slot.type,
                    weight: Number(slot.weight) || 1,
                    attendedClasses: 0,
                    totalClasses: 0,
                    weeklySlots: 0
                };
            }
            subjectsMap[key].totalClasses += 1;
            if (status === 'present') {
                subjectsMap[key].attendedClasses += 1;
            }
        });
    });

    Object.entries(appState.extraClasses || {}).forEach(([dateStr, extraList]) => {
        if (isDayHoliday(dateStr)) return;
        if (!Array.isArray(extraList)) return;
        extraList.forEach(ex => {
            if (!ex || typeof ex !== 'object') return;
            if (ex.status === 'cancelled' || !ex.status) return;
            const key = `${ex.subject}::${ex.type}`;
            if (!subjectsMap[key]) {
                subjectsMap[key] = {
                    key,
                    subject: ex.subject,
                    type: ex.type,
                    weight: Number(ex.weight) || 1,
                    attendedClasses: 0,
                    totalClasses: 0,
                    weeklySlots: 0
                };
            }
            subjectsMap[key].totalClasses += 1;
            if (ex.status === 'present') {
                subjectsMap[key].attendedClasses += 1;
            }
        });
    });

    const rawTargetPct = Number(appState.profile.minAttendance);
    const targetPct = Number.isFinite(rawTargetPct) && rawTargetPct > 0
        ? Math.min(100, rawTargetPct)
        : 75;
    const targetRatio = targetPct / 100;

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const examDate = parseLocalDate(appState.profile.examStartDate) || parseLocalDate(getFormattedDateOffset(35));
    const diffMs = examDate - today;
    const daysLeft = Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
    const weeksLeft = Math.max(1, Math.round((daysLeft / 7) * 10) / 10);

    let totalWeightedAttended = 0;
    let totalWeightedHeld = 0;

    const subjectsList = Object.values(subjectsMap).map(sub => {
        const pct = sub.totalClasses > 0 ? (sub.attendedClasses / sub.totalClasses) * 100 : 100;
        totalWeightedAttended += sub.attendedClasses * sub.weight;
        totalWeightedHeld += sub.totalClasses * sub.weight;

        const rawSafeToSkip = Math.floor((sub.attendedClasses - targetRatio * sub.totalClasses) / targetRatio);
        const safeToSkip = Math.max(0, rawSafeToSkip);

        const isUnreachable = pct < targetPct && targetRatio >= 1;
        const classesNeeded = pct >= targetPct ?
            0 :
            (isUnreachable ? Infinity : Math.max(1, Math.ceil((targetRatio * sub.totalClasses - sub.attendedClasses) / (1 - targetRatio))));

        const remainingSemesterClasses = Math.max(0, Math.round(sub.weeklySlots * (daysLeft / 7)));
        const maxPossiblePct = (sub.totalClasses + remainingSemesterClasses) > 0 ?
            ((sub.attendedClasses + remainingSemesterClasses) / (sub.totalClasses + remainingSemesterClasses)) * 100 :
            100;

        const weeklyNeed = pct < targetPct ?
            Math.min(sub.weeklySlots, Math.max(1, Math.ceil(classesNeeded / Math.max(1, weeksLeft)))) :
            Math.max(0, Math.ceil(sub.weeklySlots * targetRatio));

        return {
            ...sub,
            pct,
            safeToSkip,
            classesNeeded,
            remainingSemesterClasses,
            maxPossiblePct,
            weeklyNeed,
            isDanger: pct < targetPct,
            isUnreachable
        };
    });

    const sortedByPct = [...subjectsList].sort((a, b) => a.pct - b.pct);
    const weakest = sortedByPct[0] || null;

    const overallPct = totalWeightedHeld > 0 ? (totalWeightedAttended / totalWeightedHeld) * 100 : 100;
    const overallSafeToSkipHrs = Math.max(0, Math.floor((totalWeightedAttended - targetRatio * totalWeightedHeld) / targetRatio));
    const overallUnreachable = overallPct < targetPct && targetRatio >= 1;
    const overallNeededHrs = overallPct >= targetPct ?
        0 :
        (overallUnreachable ? Infinity : Math.max(1, Math.ceil((targetRatio * totalWeightedHeld - totalWeightedAttended) / (1 - targetRatio))));

    return {
        subjectsList,
        sortedByPct,
        weakest,
        overallPct,
        totalWeightedAttended,
        totalWeightedHeld,
        overallSafeToSkipHrs,
        overallNeededHrs,
        overallUnreachable,
        targetPct,
        daysLeft,
        weeksLeft
    };
}

// =========================================================================
// RENDER HEADER KPIs, SYNC STATUS & IN-APP ALERT DRAWER
// =========================================================================
function updateCloudSyncStatus() {
    const connected = Boolean(supabaseSession && appState.isAuthenticated);
    const headerLabel = document.getElementById('header-sync-label');
    const statusTitle = document.getElementById('sync-status-title-text');
    const statusLine = document.getElementById('sync-last-timestamp');
    const connectButton = document.getElementById('sync-connect-button');
    const conflictActions = document.getElementById('sync-conflict-actions');
    if (headerLabel) {
        headerLabel.textContent = cloudSyncError ?
            'Sync issue' :
            (cloudSyncInProgress ? 'Syncing' : (connected ? 'Cloud saved' : 'Saved locally'));
    }
    if (statusTitle) {
        statusTitle.textContent = cloudSyncError ?
            'Cloud sync needs attention' :
            (cloudSyncInProgress ? 'Syncing your data' : (connected ? 'Cloud storage connected' : 'Cloud storage unavailable'));
    }
    if (statusLine) {
        if (cloudSyncError) {
            statusLine.textContent = cloudSyncError;
        } else if (connected && appState.account?.lastSynced) {
            const lastSyncDate = new Date(appState.account.lastSynced);
            const lastSyncText = Number.isNaN(lastSyncDate.getTime()) ?
                appState.account.lastSynced :
                lastSyncDate.toLocaleString([], {
                    dateStyle: 'short',
                    timeStyle: 'short'
                });
            statusLine.textContent = 'Last saved ' + lastSyncText + '. New changes sync automatically.';
        } else if (connected) {
            statusLine.textContent = 'Connected. Your BunkVibe data syncs automatically.';
        } else {
            statusLine.textContent = 'Your current changes are stored on this device.';
        }
    }
    if (connectButton) connectButton.classList.add('hidden');
    if (conflictActions) conflictActions.classList.add('hidden');
}

function renderHeaderAndProfile(stats) {
    const p = appState.profile;
    const minPct = Number(p.minAttendance) || 75;

    document.getElementById('header-target-badge').textContent = `${minPct}% Target`;
    document.getElementById('header-student-meta').textContent = `${p.name} • ${p.institute} (${p.branch}, ${p.year}, ${p.batch})`;
    updateCloudSyncStatus();

    const overallEl = document.getElementById('header-overall-pct');
    const overallDot = document.getElementById('header-overall-dot');
    const hasAttendanceData = stats.totalWeightedHeld > 0;
    overallEl.textContent = hasAttendanceData ? `${stats.overallPct.toFixed(1)}%` : '—';
    if (!hasAttendanceData) {
        overallEl.className = 'font-display font-bold text-sm sm:text-base text-slate-500 leading-tight';
        overallDot.className = 'w-2.5 h-2.5 rounded-full bg-slate-400';
    } else if (stats.overallPct >= minPct) {
        overallEl.className = 'font-display font-bold text-sm sm:text-base text-emerald-600 dark:text-emerald-400 leading-tight';
        overallDot.className = 'w-2.5 h-2.5 rounded-full bg-emerald-500';
    } else {
        overallEl.className = 'font-display font-bold text-sm sm:text-base text-rose-600 dark:text-rose-400 leading-tight';
        overallDot.className = 'w-2.5 h-2.5 rounded-full bg-rose-500 animate-ping';
    }

    const weakEl = document.getElementById('header-weakest-text');
    const weakIcon = document.getElementById('header-weakest-icon');
    if (stats.weakest && stats.weakest.totalClasses > 0) {
        weakEl.textContent = `${stats.weakest.subject} (${stats.weakest.pct.toFixed(1)}%)`;
        if (stats.weakest.pct < minPct) {
            weakEl.className = 'font-display font-bold text-xs sm:text-sm text-rose-600 dark:text-rose-400 leading-tight truncate max-w-[140px] sm:max-w-[190px] block';
            weakIcon.className = 'text-rose-500';
        } else {
            weakEl.className = 'font-display font-bold text-xs sm:text-sm text-emerald-600 dark:text-emerald-400 leading-tight truncate max-w-[140px] sm:max-w-[190px] block';
            weakIcon.className = 'text-emerald-500';
        }
    } else {
        weakEl.textContent = 'Add Routine';
        weakEl.className = 'font-display font-bold text-xs sm:text-sm text-slate-500 leading-tight block';
    }

    document.getElementById('header-exam-countdown').textContent = `${stats.daysLeft} Days (${stats.weeksLeft}w)`;

    // Sync inline profile form inputs
    document.getElementById('prof-name').value = p.name || '';
    document.getElementById('prof-institute').value = p.institute || '';
    document.getElementById('prof-phone').value = p.phone || '';
    document.getElementById('prof-branch').value = p.branch || '';
    document.getElementById('prof-year').value = p.year || '';
    document.getElementById('prof-batch').value = p.batch || '';
    document.getElementById('prof-min-pct').value = p.minAttendance || '';
    document.getElementById('prof-exam-date').value = p.examStartDate || '';

    // Render In-App Alerts Badge & List
    const alerts = appState.inAppAlerts || [];
    const badge = document.getElementById('alert-badge-count');
    badge.textContent = alerts.length;
    badge.classList.toggle('hidden', alerts.length === 0);

    const alertListEl = document.getElementById('in-app-alerts-list');
    if (alerts.length === 0) {
        alertListEl.innerHTML = `<p class="p-4 text-xs text-slate-400 text-center">No unread alerts right now.</p>`;
    } else {
        alertListEl.replaceChildren(...alerts.map(a => {
            const item = document.createElement('div');
            item.className = 'p-3 hover:bg-slate-50 dark:hover:bg-[#1F2937]/40 transition';
            const heading = document.createElement('div');
            heading.className = 'flex items-center justify-between gap-2';
            const title = document.createElement('span');
            title.className = 'text-xs font-bold text-indigo-600 dark:text-indigo-400';
            title.textContent = a.title || 'Alert';
            const time = document.createElement('span');
            time.className = 'text-[10px] text-slate-400';
            time.textContent = a.time || '';
            const body = document.createElement('p');
            body.className = 'text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed';
            body.textContent = a.body || '';
            heading.append(title, time);
            item.append(heading, body);
            return item;
        }));
    }
}

function toggleAlertDrawer() {
    const drawer = document.getElementById('in-app-alert-drawer');
    drawer.classList.toggle('hidden');
    positionAlertDrawer();
}

function positionAlertDrawer() {
    const drawer = document.getElementById('in-app-alert-drawer');
    if (drawer.classList.contains('hidden')) return;

    if (window.matchMedia('(max-width: 639px)').matches) {
        const button = document.getElementById('alert-bell-button');
        const buttonRect = button.getBoundingClientRect();
        const parentRect = drawer.parentElement.getBoundingClientRect();
        const padding = 16;
        const width = Math.min(384, window.innerWidth - padding * 2);
        const left = Math.max(padding, Math.min(buttonRect.right - width, window.innerWidth - padding - width));

        drawer.style.position = 'absolute';
        drawer.style.left = `${left - parentRect.left}px`;
        drawer.style.right = 'auto';
        drawer.style.top = `${buttonRect.bottom + 8 - parentRect.top}px`;
        drawer.style.width = `${width}px`;
        drawer.style.marginTop = '0';
    } else {
        drawer.style.position = '';
        drawer.style.left = '';
        drawer.style.right = '';
        drawer.style.top = '';
        drawer.style.width = '';
        drawer.style.marginTop = '';
    }
}

window.addEventListener('resize', positionAlertDrawer);

function clearInAppAlerts() {
    appState.inAppAlerts = [];
    saveState();
}

function pushInAppAlert(title, body) {
    if (!appState.inAppAlerts) appState.inAppAlerts = [];
    appState.inAppAlerts.unshift({
        id: 'al_' + Date.now(),
        title,
        body,
        time: new Date().toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit'
        })
    });
    appState.inAppAlerts = appState.inAppAlerts.slice(0, 12);
    saveState();
}
