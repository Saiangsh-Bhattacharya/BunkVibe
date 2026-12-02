// =========================================================================
// TAB 1: HOME SCREEN (TODAY'S CLASSES, QUICK MARKING & RECOVERY TIPS)
// =========================================================================
function changeMarkingDate(delta) {
    const [y, m, d] = selectedMarkingDate.split('-').map(Number);
    const dt = new Date(y, m - 1, d + delta);
    selectedMarkingDate = formatLocalDate(dt);
    renderTodayTab();
}

function resetMarkingDateToToday() {
    selectedMarkingDate = getFormattedDateOffset(0);
    renderTodayTab();
}

function storeClassLogSnapshot(dateStr, slot) {
    if (!slot?.id) return;
    appState.logSnapshots = appState.logSnapshots || {};
    appState.logSnapshots[dateStr] = appState.logSnapshots[dateStr] || {};
    if (appState.logSnapshots[dateStr][slot.id]) return;
    const weight = Number(slot.weight);
    appState.logSnapshots[dateStr][slot.id] = {
        id: slot.id,
        day: slot.day || getDayNameFromDateStr(dateStr),
        time: String(slot.time || ''),
        subject: String(slot.subject || 'Unknown subject'),
        type: String(slot.type || 'Theory'),
        weight: Number.isFinite(weight) && weight > 0 ? weight : (slot.type === 'Lab' ? 2 : 1)
    };
}

function isDayHoliday(dateStr) {
    return Boolean(appState.holidays?.[dateStr]);
}

function toggleDayHoliday() {
    appState.holidays = appState.holidays || {};
    if (isDayHoliday(selectedMarkingDate)) {
        delete appState.holidays[selectedMarkingDate];
        saveState();
        showToast(`Removed the holiday from ${selectedMarkingDate}. Existing attendance marks are restored.`, 'info');
    } else {
        appState.holidays[selectedMarkingDate] = true;
        saveState();
        showToast(`${selectedMarkingDate} marked as a holiday. Its attendance marks are preserved.`, 'success');
    }
}

function archiveRoutineLogsBeforeChange() {
    appState.logSnapshots = appState.logSnapshots || {};
    Object.entries(appState.logs || {}).forEach(([dateStr, dayRecord]) => {
        const dayName = getDayNameFromDateStr(dateStr);
        Object.keys(dayRecord || {}).forEach(slotId => {
            if (appState.logSnapshots[dateStr]?.[slotId]) return;
            const slot = appState.routine.find(item => item.id === slotId && item.day === dayName)
                || appState.routine.find(item => item.id === slotId);
            if (slot) storeClassLogSnapshot(dateStr, slot);
        });
    });
}

function setClassStatus(dateStr, slotId, status, isExtra = false) {
    if (isDayHoliday(dateStr)) {
        showToast('Remove the day holiday before marking individual classes.', 'info');
        return;
    }
    if (isExtra) {
        const list = appState.extraClasses[dateStr] || [];
        const item = list.find(x => x.id === slotId);
        if (item) item.status = status;
    } else {
        if (!appState.logs[dateStr]) appState.logs[dateStr] = {};
        appState.logs[dateStr][slotId] = status;
        const slot = appState.routine.find(item => item.id === slotId);
        if (slot) storeClassLogSnapshot(dateStr, slot);
    }
    saveState();
}

function quickMarkFeaturedPresent() {
    const todayStr = getFormattedDateOffset(0);
    if (isDayHoliday(todayStr)) {
        showToast('Today is marked as a holiday. Remove the holiday before marking attendance.', 'info');
        return;
    }
    const todayName = getDayNameFromDateStr(todayStr);
    const todayRoutine = appState.routine.filter(r => r.day === todayName).sort((a, b) => a.time.localeCompare(b.time));
    const dayLog = appState.logs[todayStr] || {};
    const nextUnmarked = todayRoutine.find(s => !dayLog[s.id]);

    if (!nextUnmarked) {
        showToast(todayRoutine.length
            ? 'All scheduled classes for today are already marked.'
            : 'No scheduled classes found for today. Add your routine first!', 'info');
        return;
    }
    selectedMarkingDate = todayStr;
    setClassStatus(todayStr, nextUnmarked.id, 'present', false);
    showToast(`Marked "${nextUnmarked.subject}" as PRESENT.`, 'success');
}

function markAllForDay(status) {
    if (isDayHoliday(selectedMarkingDate) && status !== 'cancelled') {
        showToast('Remove the day holiday before marking individual classes.', 'info');
        return;
    }
    const dayName = getDayNameFromDateStr(selectedMarkingDate);
    const daySlots = appState.routine.filter(r => r.day === dayName);
    const currentIds = new Set(daySlots.map(slot => slot.id));
    const archivedSlots = Object.values(appState.logSnapshots?.[selectedMarkingDate] || {})
        .filter(slot => slot.day === dayName && !currentIds.has(slot.id));
    if (!appState.logs[selectedMarkingDate]) appState.logs[selectedMarkingDate] = {};
    [...daySlots, ...archivedSlots].forEach(s => {
        appState.logs[selectedMarkingDate][s.id] = status;
        storeClassLogSnapshot(selectedMarkingDate, s);
    });
    (appState.extraClasses[selectedMarkingDate] || []).forEach(ex => {
        ex.status = status;
    });
    saveState();
    showToast(`Marked all classes on ${selectedMarkingDate} as ${status.toUpperCase()}.`, 'success');
}

function renderTodayTab(stats = computeAttendanceStats()) {
    const todayStr = getFormattedDateOffset(0);
    const dayName = getDayNameFromDateStr(selectedMarkingDate);
    const [y, m, d] = selectedMarkingDate.split('-').map(Number);
    const readableDate = new Date(y, m - 1, d).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric'
    });

    document.getElementById('marking-date-title').textContent = selectedMarkingDate === todayStr ? `Today • ${readableDate}` : readableDate;
    const dayHoliday = isDayHoliday(selectedMarkingDate);
    document.getElementById('marking-day-badge').textContent = dayHoliday ? `${dayName} • Holiday` : dayName;
    const holidayButton = document.getElementById('toggle-day-holiday');
    holidayButton.textContent = dayHoliday ? 'Remove Day Holiday' : 'Mark Day as Holiday';
    holidayButton.className = dayHoliday
        ? 'px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-amber-600 text-white border border-amber-600 hover:bg-amber-700 transition'
        : 'px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300 border border-amber-200 dark:border-amber-500/30 hover:bg-amber-100 transition';
    document.getElementById('mark-all-present-btn').disabled = dayHoliday;
    document.getElementById('mark-all-cancelled-btn').disabled = dayHoliday;
    document.getElementById('mark-all-present-btn').classList.toggle('opacity-50', dayHoliday);
    document.getElementById('mark-all-cancelled-btn').classList.toggle('opacity-50', dayHoliday);

    // Featured next class banner update
    const todayName = getDayNameFromDateStr(todayStr);
    const todayRoutine = appState.routine.filter(r => r.day === todayName).sort((a, b) => a.time.localeCompare(b.time));
    const todayLogs = appState.logs[todayStr] || {};
    const featuredSlot = todayRoutine.find(s => !todayLogs[s.id]);
    const quickPresentButton = document.getElementById('banner-quick-present-btn');
    quickPresentButton.disabled = isDayHoliday(todayStr) || !featuredSlot;
    quickPresentButton.classList.toggle('opacity-50', quickPresentButton.disabled);
    quickPresentButton.classList.toggle('cursor-not-allowed', quickPresentButton.disabled);

    if (isDayHoliday(todayStr)) {
        document.getElementById('next-class-headline').textContent = 'Today is Marked as a Holiday';
        document.getElementById('next-class-subtext').textContent = 'Attendance marks are preserved and excluded from today’s totals.';
    } else if (featuredSlot) {
        const subObj = stats.subjectsList.find(s => s.subject === featuredSlot.subject && s.type === featuredSlot.type);
        const pctStr = subObj ? `${subObj.pct.toFixed(1)}%` : '100%';
        document.getElementById('next-class-headline').textContent = `Next Class: ${featuredSlot.subject} (${featuredSlot.time})`;
        document.getElementById('next-class-subtext').textContent =
            subObj && subObj.isDanger ?
            (subObj.isUnreachable
                ? `⏰ 10-min reminder armed! Current attendance is ${pctStr} — a 100% target cannot be restored after a missed class.`
                : `⏰ 10-min reminder armed! Current attendance is ${pctStr} — attend the next ${subObj.classesNeeded} classes to cross ${stats.targetPct}%.`) :
            `⏰ 10-min reminder armed! Current attendance is ${pctStr} — safe skip buffer: ${subObj ? subObj.safeToSkip : 0} class(es).`;
    } else if (todayRoutine.length) {
        document.getElementById('next-class-headline').textContent = 'All Classes Marked for Today';
        document.getElementById('next-class-subtext').textContent = 'Your scheduled classes for today already have attendance marks.';
    } else {
        document.getElementById('next-class-headline').textContent = appState.routine.length ? 'No Classes Scheduled Today' : 'No Classes in Routine Yet';
        document.getElementById('next-class-subtext').textContent = appState.routine.length
            ? 'There are no weekly classes scheduled for today.'
            : 'Go to Routine & Setup to add classes to your weekly routine.';
    }

    // Render scheduled + extra classes for selectedMarkingDate
    const container = document.getElementById('daily-classes-container');
    const scheduledSlots = appState.routine.filter(r => r.day === dayName).sort((a, b) => a.time.localeCompare(b.time));
    const scheduledIds = new Set(scheduledSlots.map(slot => slot.id));
    const archivedSlots = Object.values(appState.logSnapshots?.[selectedMarkingDate] || {})
        .filter(slot => slot.day === dayName && !scheduledIds.has(slot.id))
        .sort((a, b) => String(a.time).localeCompare(String(b.time)));
    const extraSlots = appState.extraClasses[selectedMarkingDate] || [];
    const dayLog = appState.logs[selectedMarkingDate] || {};

    const totalDayCount = scheduledSlots.length + archivedSlots.length + extraSlots.length;
    const markedDayCount = scheduledSlots.filter(s => dayLog[s.id]).length + archivedSlots.filter(s => dayLog[s.id]).length + extraSlots.filter(ex => ex.status).length;
    document.getElementById('today-progress-summary').textContent = dayHoliday
        ? 'This date is a holiday. Existing attendance marks are preserved and excluded from totals.'
        : totalDayCount > 0 ?
        `${markedDayCount} of ${totalDayCount} classes marked for ${dayName}` :
        `No regular classes scheduled on ${dayName}`;

    if (totalDayCount === 0) {
        container.innerHTML = `
            <div class="bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] rounded-2xl p-8 text-center space-y-2.5">
                <div class="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-[#1F2937] mx-auto flex items-center justify-center text-slate-400">
                    <i data-lucide="coffee" class="w-6 h-6"></i>
                </div>
                <h4 class="font-display font-bold text-base">${dayHoliday ? 'Marked as a Holiday' : `No Classes Scheduled on ${dayName}`}</h4>
                <p class="text-xs text-slate-500 dark:text-slate-400">${dayHoliday ? 'This date is excluded from attendance totals. Remove the holiday above to restore its attendance marks.' : 'Enjoy your off-day, add an extra lecture, or configure your weekly routine.'}</p>
                <div class="pt-1">
                    <button onclick="switchTab('setup')" class="px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold">Edit Weekly Routine</button>
                </div>
            </div>
        `;
    } else {
        const allCards = [
            ...scheduledSlots.map(s => ({...s,
                status: dayHoliday ? 'cancelled' : (dayLog[s.id] || 'unmarked'),
                isExtra: false,
                isArchived: false
            })),
            ...archivedSlots.map(s => ({...s,
                status: dayHoliday ? 'cancelled' : (dayLog[s.id] || 'unmarked'),
                isExtra: false,
                isArchived: true
            })),
            ...extraSlots.map(ex => ({...ex,
                status: dayHoliday ? 'cancelled' : ex.status,
                isExtra: true
            }))
        ];

        container.innerHTML = allCards.map(item => {
                    const subStat = stats.subjectsList.find(st => st.subject === item.subject && st.type === item.type);
                    const pct = subStat ? subStat.pct : 100;
                    const isLow = pct < stats.targetPct;

                    const btnBase = 'flex-1 py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border transition cursor-pointer';
                    const presentActive = item.status === 'present' ?
                        'bg-emerald-600 text-white border-emerald-600 shadow-sm shadow-emerald-500/25' :
                        'bg-slate-50 dark:bg-[#0B0F19] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#1F2937] hover:border-emerald-500';
                    const absentActive = item.status === 'absent' ?
                        'bg-rose-600 text-white border-rose-600 shadow-sm shadow-rose-500/25' :
                        'bg-slate-50 dark:bg-[#0B0F19] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#1F2937] hover:border-rose-500';
                    const cancelActive = item.status === 'cancelled' ?
                        'bg-slate-700 text-white border-slate-700' :
                        'bg-slate-50 dark:bg-[#0B0F19] text-slate-500 dark:text-slate-400 border-slate-200 dark:border-[#1F2937] hover:border-slate-400';

                    return `
                <div class="bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] rounded-2xl p-4 shadow-sm flex flex-col justify-between gap-3.5">
                    <div class="flex items-start justify-between gap-2">
                        <div>
                            <div class="flex flex-wrap items-center gap-1.5 mb-1">
                                <span class="text-xs font-bold px-2 py-0.5 rounded-lg bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">${escapeHTML(item.time)}</span>
                                <span class="text-[11px] font-semibold px-2 py-0.5 rounded-lg ${item.type === 'Lab' ? 'bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300' : 'bg-slate-100 text-slate-600 dark:bg-[#1F2937] dark:text-slate-300'}">${escapeHTML(item.type)} (${escapeHTML(item.weight)}x wt)</span>
                                ${item.isExtra ? '<span class="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-amber-100 text-amber-800">Extra</span>' : ''}
                                ${item.isArchived ? '<span class="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-200">Past schedule</span>' : ''}
                            </div>
                            <h4 class="font-display font-bold text-base">${escapeHTML(item.subject)}</h4>
                        </div>
                        <div class="text-right">
                            <span class="font-display font-extrabold text-sm ${isLow ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}">${pct.toFixed(1)}%</span>
                            <span class="block text-[11px] text-slate-400">${subStat ? `${subStat.attendedClasses}/${subStat.totalClasses}` : '0/0'}</span>
                        </div>
                    </div>

                    <div class="flex items-center gap-2">
                        <button ${dayHoliday ? 'disabled' : ''} onclick="setClassStatus(${inlineJSArg(selectedMarkingDate)}, ${inlineJSArg(item.id)}, 'present', ${Boolean(item.isExtra)})" class="${btnBase} ${presentActive} ${dayHoliday ? 'opacity-50 cursor-not-allowed' : ''}">
                            <i data-lucide="check" class="w-3.5 h-3.5"></i> Present
                        </button>
                        <button ${dayHoliday ? 'disabled' : ''} onclick="setClassStatus(${inlineJSArg(selectedMarkingDate)}, ${inlineJSArg(item.id)}, 'absent', ${Boolean(item.isExtra)})" class="${btnBase} ${absentActive} ${dayHoliday ? 'opacity-50 cursor-not-allowed' : ''}">
                            <i data-lucide="x" class="w-3.5 h-3.5"></i> Absent
                        </button>
                        <button ${dayHoliday ? 'disabled' : ''} onclick="setClassStatus(${inlineJSArg(selectedMarkingDate)}, ${inlineJSArg(item.id)}, 'cancelled', ${Boolean(item.isExtra)})" class="${btnBase} ${cancelActive} ${dayHoliday ? 'opacity-50 cursor-not-allowed' : ''}" title="Cancel this class">
                            <i data-lucide="slash" class="w-3.5 h-3.5"></i> Cancel Class
                        </button>
                    </div>
                </div>
            `;
        }).join('');
    }

    // Render Home Recovery Tips Panel
    const homeTipsEl = document.getElementById('home-recovery-tips-list');
    if (stats.sortedByPct.length === 0) {
        homeTipsEl.innerHTML = `<p class="text-xs text-slate-400">Add your subjects in Routine & Setup to see personalized recovery tips.</p>`;
    } else {
        homeTipsEl.innerHTML = stats.sortedByPct.slice(0, 4).map(sub => {
            if (sub.isDanger) {
                return `
                    <div class="p-3 rounded-xl bg-rose-50/80 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 flex items-start gap-2.5">
                        <i data-lucide="alert-circle" class="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5"></i>
                        <div class="text-xs leading-relaxed">
                            <p class="font-bold text-rose-900 dark:text-rose-200">${escapeHTML(sub.subject)} (${sub.pct.toFixed(1)}%)</p>
                            <p class="text-rose-700 dark:text-rose-300">${sub.isUnreachable ? 'A 100% target cannot be restored after a missed class. Attend every remaining class to keep your final percentage as high as possible.' : `Attend the next <strong>${sub.classesNeeded} consecutive class${sub.classesNeeded > 1 ? 'es' : ''}</strong> to reach ${stats.targetPct}%.`}</p>
                        </div>
                    </div>
                `;
            } else {
                return `
                    <div class="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200/80 dark:border-emerald-500/25 flex items-start gap-2.5">
                        <i data-lucide="shield-check" class="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5"></i>
                        <div class="text-xs leading-relaxed">
                            <p class="font-bold text-emerald-900 dark:text-emerald-200">${escapeHTML(sub.subject)} (${sub.pct.toFixed(1)}%)</p>
                            <p class="text-emerald-700 dark:text-emerald-300">Safe zone! You can bunk up to <strong>${sub.safeToSkip} class${sub.safeToSkip !== 1 ? 'es' : ''}</strong> and stay above ${stats.targetPct}%.</p>
                        </div>
                    </div>
                `;
            }
        }).join('');
    }

    // Render Subject Standing Mini Grid
    const miniGrid = document.getElementById('today-subject-mini-grid');
    miniGrid.innerHTML = stats.sortedByPct.slice(0, 6).map(sub => {
        const isLow = sub.pct < stats.targetPct;
        return `
            <div class="p-3 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border ${isLow ? 'border-rose-200 dark:border-rose-500/30' : 'border-slate-200 dark:border-[#1F2937]'}">
                <div class="flex items-center justify-between gap-1 mb-0.5">
                    <span class="text-xs font-bold truncate">${escapeHTML(sub.subject)}</span>
                    <span class="text-[10px] px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-[#1F2937] font-semibold">${escapeHTML(sub.type)}</span>
                </div>
                <div class="flex items-baseline justify-between">
                    <span class="font-display font-extrabold text-sm ${isLow ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}">${sub.pct.toFixed(1)}%</span>
                    <span class="text-[11px] text-slate-500">${sub.attendedClasses}/${sub.totalClasses}</span>
                </div>
            </div>
        `;
    }).join('');
}
