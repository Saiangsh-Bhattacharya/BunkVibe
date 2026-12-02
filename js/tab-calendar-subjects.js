// =========================================================================
// TAB 2: MONTHLY CALENDAR & SUBJECT-WISE LEDGER
// =========================================================================
function changeCalendarMonth(delta) {
    calendarViewDate = new Date(calendarViewDate.getFullYear(), calendarViewDate.getMonth() + delta, 1);
    renderCalendarTab();
}

function setSubjectFilter(filterVal) {
    subjectFilter = filterVal;
    renderCalendarTab();
}

function quickAdjustBaseline(subjectKey, deltaAttended, deltaTotal) {
    if (!appState.baseline[subjectKey]) {
        const [subject, type] = subjectKey.split('::');
        appState.baseline[subjectKey] = { attended: 0, total: 0, type, weight: type === 'Lab' ? 2 : 1 };
    }
    appState.baseline[subjectKey].attended = Math.max(0, appState.baseline[subjectKey].attended + deltaAttended);
    appState.baseline[subjectKey].total = Math.max(appState.baseline[subjectKey].attended, appState.baseline[subjectKey].total + deltaTotal);
    saveState();
    showToast('Subject attendance counter updated.', 'success');
}

function inspectCalendarDate(dateStr) {
    selectedMarkingDate = dateStr;
    switchTab('today');
    showToast(`Opened ${dateStr} for attendance inspection & editing.`, 'info');
}

function renderCalendarTab(stats = computeAttendanceStats()) {
    const year = calendarViewDate.getFullYear();
    const month = calendarViewDate.getMonth();
    const monthName = calendarViewDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    document.getElementById('calendar-month-year').textContent = monthName;

    const firstDayIndex = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const todayStr = getFormattedDateOffset(0);

    const grid = document.getElementById('monthly-calendar-grid');
    let cellsHtml = '';

    for (let i = 0; i < firstDayIndex; i++) {
        cellsHtml += `<div class="h-12 rounded-xl"></div>`;
    }

    for (let day = 1; day <= daysInMonth; day++) {
        const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const dayLog = appState.logs[dateStr] || {};
        const extraStatuses = Array.isArray(appState.extraClasses[dateStr])
            ? appState.extraClasses[dateStr].map(slot => slot.status)
            : [];
        const statuses = [...Object.values(dayLog), ...extraStatuses].filter(Boolean);
        const isHoliday = isDayHoliday(dateStr);

        let dotClass = 'bg-slate-300 dark:bg-slate-700';
        if (isHoliday) {
            dotClass = 'bg-amber-500';
        } else if (statuses.length > 0) {
            const presentCount = statuses.filter(s => s === 'present').length;
            const absentCount = statuses.filter(s => s === 'absent').length;
            const activeClasses = presentCount + absentCount;

            if (activeClasses === 0) {
                dotClass = 'bg-slate-400';
            } else if (presentCount === activeClasses) {
                dotClass = 'bg-emerald-500';
            } else if (presentCount === 0 && absentCount > 0) {
                dotClass = 'bg-rose-500';
            } else {
                dotClass = 'bg-amber-500';
            }
        }

        const isToday = dateStr === todayStr;
        cellsHtml += `
            <button onclick="inspectCalendarDate(${inlineJSArg(dateStr)})" title="${isHoliday ? 'Marked as holiday' : 'Open date'}" aria-label="${isHoliday ? 'Holiday' : 'Open'} ${dateStr}" class="h-12 rounded-xl flex flex-col items-center justify-center gap-1 border ${isToday ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-500/15 font-bold' : 'border-slate-100 dark:border-[#1F2937] hover:bg-slate-50 dark:hover:bg-[#1F2937]/70'} transition">
                <span class="text-xs">${day}</span>
                <span class="w-2 h-2 rounded-full ${dotClass}"></span>
            </button>
        `;
    }
    grid.innerHTML = cellsHtml;

    document.querySelectorAll('.sub-filter-btn').forEach(btn => {
        const active = btn.getAttribute('data-subfilter') === subjectFilter;
        btn.className = active
            ? 'sub-filter-btn px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-[#111827] text-indigo-600 dark:text-indigo-400 shadow-sm transition'
            : 'sub-filter-btn px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-400 transition';
    });

    const filteredSubjects = stats.subjectsList.filter(s => subjectFilter === 'ALL' || s.type === subjectFilter);
    const ledgerGrid = document.getElementById('subject-ledger-grid');

    if (filteredSubjects.length === 0) {
        ledgerGrid.innerHTML = `<p class="col-span-full text-xs text-slate-400 py-6 text-center">No subjects configured yet. Add classes in Routine & Setup.</p>`;
        return;
    }

    ledgerGrid.innerHTML = filteredSubjects.map(sub => {
        const isLow = sub.pct < stats.targetPct;
        const barColor = isLow ? 'bg-rose-500' : (sub.pct < stats.targetPct + 5 ? 'bg-amber-500' : 'bg-emerald-500');
        const clampedWidth = Math.min(100, Math.max(4, sub.pct));

        return `
            <div class="rounded-2xl bg-slate-50/80 dark:bg-[#0B0F19] border ${isLow ? 'border-rose-200 dark:border-rose-500/30' : 'border-slate-200 dark:border-[#1F2937]'} p-4 flex flex-col justify-between gap-3">
                <div>
                    <div class="flex items-start justify-between gap-2">
                        <div>
                            <span class="inline-block text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md mb-1 ${sub.type === 'Lab' ? 'bg-violet-100 text-violet-700 dark:bg-violet-500/20 dark:text-violet-300' : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300'}">
                                ${escapeHTML(sub.type)} • ${escapeHTML(sub.weight)}x Weight
                            </span>
                            <h4 class="font-display font-bold text-sm sm:text-base">${escapeHTML(sub.subject)}</h4>
                        </div>
                        <div class="text-right">
                            <span class="font-display font-extrabold text-lg ${isLow ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}">${sub.pct.toFixed(1)}%</span>
                            <span class="block text-xs font-semibold text-slate-500">${sub.attendedClasses}/${sub.totalClasses}</span>
                        </div>
                    </div>

                    <div class="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 mt-3 overflow-hidden">
                        <div class="h-full rounded-full ${barColor} transition-all duration-300" style="width: ${clampedWidth}%"></div>
                    </div>
                </div>

                <div class="flex items-center justify-between pt-2 border-t border-slate-200/70 dark:border-[#1F2937]">
                    <span class="text-xs font-semibold ${isLow ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}">
                        ${isLow ? (sub.isUnreachable ? '100% target is unreachable' : `Need ${sub.classesNeeded} more class${sub.classesNeeded > 1 ? 'es' : ''}`) : `Can skip ${sub.safeToSkip} class${sub.safeToSkip !== 1 ? 'es' : ''}`}
                    </span>
                    <div class="flex items-center gap-1">
                        <button onclick="quickAdjustBaseline(${inlineJSArg(sub.key)}, 1, 1)" title="Quick +1 Present" class="px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold transition">+P</button>
                        <button onclick="quickAdjustBaseline(${inlineJSArg(sub.key)}, 0, 1)" title="Quick +1 Absent" class="px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 text-[11px] font-bold transition">+A</button>
                    </div>
                </div>
            </div>
        `;
    }).join('');
}
