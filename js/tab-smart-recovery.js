// =========================================================================
// TAB 3: SMART RECOVERY
// =========================================================================
function renderRecoveryTab(stats = computeAttendanceStats()) {
    const targetPct = stats.targetPct;

    document.getElementById('rec-overall-pct').textContent = `${stats.overallPct.toFixed(1)}%`;
    document.getElementById('rec-overall-fraction').textContent = `(${stats.totalWeightedAttended}/${stats.totalWeightedHeld} weighted hrs)`;

    const ovBadge = document.getElementById('rec-overall-badge');
    const ovTip = document.getElementById('rec-overall-tip');
    if (stats.overallPct >= targetPct) {
        ovBadge.textContent = 'Safe Zone';
        ovBadge.className = 'text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300';
        ovTip.textContent = `Your overall attendance is ${stats.overallPct.toFixed(1)}%, so you can safely skip ${stats.overallSafeToSkipHrs} weighted class hour(s) and stay above ${targetPct}%.`;
    } else {
        ovBadge.textContent = 'Danger Zone';
        ovBadge.className = 'text-xs font-bold px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300';
        ovTip.textContent = stats.overallUnreachable
            ? 'A 100% overall target cannot be restored after a missed class. Attend every remaining class to keep the final percentage as high as possible.'
            : `Overall attendance is below ${targetPct}%. Attend the next ${stats.overallNeededHrs} weighted class hour(s) without missing to recover.`;
    }

    if (stats.weakest) {
        document.getElementById('rec-weakest-name').textContent = `${stats.weakest.subject} (${stats.weakest.type})`;
        document.getElementById('rec-weakest-pct').textContent = `${stats.weakest.pct.toFixed(1)}%`;
        document.getElementById('rec-weakest-fraction').textContent = `(${stats.weakest.attendedClasses}/${stats.weakest.totalClasses})`;
        document.getElementById('rec-weakest-tip').textContent = stats.weakest.isDanger
            ? (stats.weakest.isUnreachable
                ? `You're at ${stats.weakest.pct.toFixed(1)}% in ${stats.weakest.subject}. A 100% target cannot be restored after a missed class.`
                : `You're at ${stats.weakest.pct.toFixed(1)}% in ${stats.weakest.subject} — attend the next ${stats.weakest.classesNeeded} classes in a row to cross ${targetPct}%.`)
            : `Even your lowest subject is safe! You can miss ${stats.weakest.safeToSkip} more class(es).`;
    }

    const totalWeeklyClasses = stats.subjectsList.reduce((acc, s) => acc + s.weeklySlots, 0);
    const totalWeeklyNeeded = stats.subjectsList.reduce((acc, s) => acc + s.weeklyNeed, 0);
    document.getElementById('rec-weeks-left-badge').textContent = `${stats.weeksLeft} Weeks Left`;
    document.getElementById('rec-weekly-goal-headline').textContent = `Attend ${Math.min(totalWeeklyClasses, totalWeeklyNeeded)} / ${totalWeeklyClasses} classes`;
    document.getElementById('rec-weekly-goal-sub').textContent =
        `With ${stats.daysLeft} days left until exams (${appState.profile.examStartDate}), hitting this weekly target keeps every subject above ${targetPct}%.`;

    const tipsList = document.getElementById('actionable-tips-list');
    tipsList.innerHTML = stats.sortedByPct.map(sub => {
        if (sub.isDanger) {
            const projectedIfFullWeek = (sub.totalClasses + sub.weeklySlots) > 0
                ? (((sub.attendedClasses + sub.weeklySlots) / (sub.totalClasses + sub.weeklySlots)) * 100).toFixed(1)
                : sub.pct.toFixed(1);

            return `
                <div class="p-3.5 rounded-2xl bg-rose-50/80 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 flex items-start gap-3">
                    <i data-lucide="alert-octagon" class="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5"></i>
                    <div class="text-xs leading-relaxed">
                        <p class="font-bold text-rose-900 dark:text-rose-200">
                            Catch-Up Required: ${escapeHTML(sub.subject)} (${escapeHTML(sub.type)}) is at ${sub.pct.toFixed(1)}%
                        </p>
                        <p class="text-rose-800 dark:text-rose-300 mt-0.5">
                            ${sub.isUnreachable
                                ? `Attend all ${sub.weeklySlots} scheduled ${escapeHTML(sub.subject)} classes this week to keep your final percentage as high as possible; a 100% target cannot be restored after a missed class.`
                                : `Attend at least <strong>${Math.min(sub.weeklySlots, sub.classesNeeded)} out of ${sub.weeklySlots}</strong> ${escapeHTML(sub.subject)} classes this week to move toward ${projectedIfFullWeek}% (need ${sub.classesNeeded} consecutive classes total to cross ${targetPct}%).`}
                        </p>
                    </div>
                </div>
            `;
        } else {
            return `
                <div class="p-3.5 rounded-2xl bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200/80 dark:border-emerald-500/25 flex items-start gap-3">
                    <i data-lucide="shield-check" class="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5"></i>
                    <div class="text-xs leading-relaxed">
                        <p class="font-bold text-emerald-900 dark:text-emerald-200">
                            Bunk Safety: You can miss ${sub.safeToSkip} more ${escapeHTML(sub.subject)} (${escapeHTML(sub.type)}) class${sub.safeToSkip !== 1 ? 'es' : ''} and stay above ${targetPct}%
                        </p>
                        <p class="text-emerald-800/90 dark:text-emerald-300/90 mt-0.5">
                            Currently at <strong>${sub.pct.toFixed(1)}%</strong> (${sub.attendedClasses}/${sub.totalClasses}) with ~${sub.remainingSemesterClasses} classes remaining before exams.
                        </p>
                    </div>
                </div>
            `;
        }
    }).join('');

    const meterList = document.getElementById('bunk-meter-list');
    meterList.innerHTML = stats.sortedByPct.map(sub => {
        const badge = sub.isDanger
            ? `<span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300">${sub.isUnreachable ? 'Unreachable at 100%' : `Attend +${sub.classesNeeded}`}</span>`
            : `<span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">Skip Buffer: ${sub.safeToSkip}</span>`;

        return `
            <div class="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-[#0B0F19] border border-slate-200/80 dark:border-[#1F2937]">
                <div class="min-w-0">
                    <p class="text-xs font-bold truncate">${escapeHTML(sub.subject)} <span class="text-slate-400 font-normal">(${escapeHTML(sub.type)})</span></p>
                    <p class="text-[11px] text-slate-500">${sub.attendedClasses}/${sub.totalClasses} attended • ${sub.remainingSemesterClasses} left in sem</p>
                </div>
                <div class="flex items-center gap-2.5 shrink-0">
                    <span class="font-display font-bold text-sm ${sub.isDanger ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}">${sub.pct.toFixed(1)}%</span>
                    ${badge}
                </div>
            </div>
        `;
    }).join('');

}
