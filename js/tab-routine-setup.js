// =========================================================================
// TAB 4: ROUTINE & SETUP (MANUAL WEEKLY BUILDER)
// =========================================================================
function clearRoutineForFreshManualEntry() {
    archiveRoutineLogsBeforeChange();
    appState.routine = [];
    saveState();
    showToast('Cleared existing slots. Use "+ Add Class" below to enter your routine.', 'info');
}

function removeRoutineSlot(slotId) {
    archiveRoutineLogsBeforeChange();
    appState.routine = appState.routine.filter(r => r.id !== slotId);
    saveState();
    showToast('Removed class from weekly routine.', 'info');
}

function renderSetupTab() {
    const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const grid = document.getElementById('manual-weekly-grid');

    grid.innerHTML = days.map(day => {
        const slots = appState.routine.filter(r => r.day === day).sort((a, b) => a.time.localeCompare(b.time));
        return `
            <div class="rounded-2xl bg-slate-50/80 dark:bg-[#0B0F19] border border-slate-200 dark:border-[#1F2937] p-3 flex flex-col justify-between gap-3">
                <div>
                    <div class="flex items-center justify-between pb-2 mb-2 border-b border-slate-200 dark:border-[#1F2937]">
                        <span class="font-display font-bold text-xs uppercase tracking-wider text-indigo-600 dark:text-indigo-400">${day.slice(0, 3)}</span>
                        <span class="text-[11px] text-slate-400">${slots.length} cls</span>
                    </div>
                    <div class="space-y-2">
                        ${slots.length === 0 ? '<p class="text-[11px] text-slate-400 italic py-4 text-center">No classes</p>' : slots.map(s => `
                            <div class="p-2.5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200/80 dark:border-[#1F2937] shadow-xs group relative">
                                <div class="flex items-center justify-between text-[10px] font-semibold text-slate-400 mb-0.5">
                                    <span>${escapeHTML(s.time)}</span>
                                    <span class="${s.type === 'Lab' ? 'text-violet-500' : 'text-indigo-500'}">${escapeHTML(s.type)} (${escapeHTML(s.weight)}x)</span>
                                </div>
                                <p class="text-xs font-bold leading-snug pr-4">${escapeHTML(s.subject)}</p>
                                <button onclick="removeRoutineSlot(${inlineJSArg(s.id)})" title="Remove" class="absolute top-2 right-2 text-slate-400 hover:text-rose-500 text-xs">✕</button>
                            </div>
                        `).join('')}
                    </div>
                </div>
                <button onclick="openAddSlotModal('${day}')" class="w-full py-1.5 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-indigo-500 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-indigo-600 transition">
                    + Add Class
                </button>
            </div>
        `;
    }).join('');
}
