// =========================================================================
// TAB 6: REPORTS & REMINDERS
// =========================================================================
function renderReportsTab(stats = computeAttendanceStats()) {
    const p = appState.profile;
    document.getElementById('rep-student-name').textContent = p.name;
    document.getElementById('rep-institute-details').textContent = `${p.institute} • ${p.branch} • ${p.year} • ${p.batch}`;

    const ovEl = document.getElementById('rep-overall-standing');
    ovEl.textContent = `${stats.overallPct.toFixed(1)}%`;
    ovEl.className = `font-display font-extrabold text-lg ${stats.overallPct >= stats.targetPct ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`;

    const tbody = document.getElementById('report-table-body');
    tbody.innerHTML = stats.subjectsList.map(sub => {
        const safe = sub.pct >= stats.targetPct;
        return `
            <tr>
                <td class="py-2 font-semibold">${escapeHTML(sub.subject)}</td>
                <td class="py-2 text-slate-500">${escapeHTML(sub.type)} (${escapeHTML(sub.weight)}x)</td>
                <td class="py-2 text-center font-medium">${sub.attendedClasses} / ${sub.totalClasses}</td>
                <td class="py-2 text-right font-bold ${safe ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}">${sub.pct.toFixed(1)}%</td>
                <td class="py-2 text-right">
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${safe ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300' : 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'}">
                        ${safe ? 'Safe' : 'Low'}
                    </span>
                </td>
            </tr>
        `;
    }).join('');

    document.getElementById('toggle-preclass-reminder').checked = appState.reminders.preClassEnabled;
    document.getElementById('toggle-daily-reminder').checked = appState.reminders.dailyLogEnabled;
    document.getElementById('daily-reminder-time').value = appState.reminders.dailyLogTime || '17:30';
}

function exportCSVReport() {
    const stats = computeAttendanceStats();
    const p = appState.profile;
    const lines = [
        ['BunkVibe Official Attendance Summary'],
        ['Student Name', p.name],
        ['Institute', p.institute],
        ['Department / Year / Batch', `${p.branch} / ${p.year} / ${p.batch}`],
        ['Target Minimum %', `${stats.targetPct}%`],
        ['Overall Weighted Attendance %', `${stats.overallPct.toFixed(2)}%`],
        [],
        ['Subject', 'Type', 'Credit Weight', 'Attended', 'Total Held', 'Percentage', 'Status / Tip']
    ];

    stats.subjectsList.forEach(s => {
        const tip = s.isDanger
            ? (s.isUnreachable ? '100% target cannot be restored after missed classes' : `Attend next ${s.classesNeeded} classes`)
            : `Safe to skip ${s.safeToSkip} classes`;
        lines.push([s.subject, s.type, s.weight, s.attendedClasses, s.totalClasses, `${s.pct.toFixed(2)}%`, tip]);
    });

    const csvCell = value => {
        let text = String(value ?? '');
        if (/^\s*[=+\-@]/.test(text)) text = "'" + text;
        return `"${text.replace(/"/g, '""')}"`;
    };
    const csvContent = lines.map(row => row.map(csvCell).join(',')).join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeName = String(p.name || 'Student').replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').replace(/\s+/g, '_');
    a.download = `BunkVibe_${safeName}_Report.csv`;
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('Excel/CSV attendance report downloaded!', 'success');
}

function downloadICSFile() {
    const dayMap = { Monday: 'MO', Tuesday: 'TU', Wednesday: 'WE', Thursday: 'TH', Friday: 'FR', Saturday: 'SA' };
    const dayNumberMap = { Monday: 1, Tuesday: 2, Wednesday: 3, Thursday: 4, Friday: 5, Saturday: 6 };
    const nowStamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
    const now = new Date();
    const escapeICSText = value => String(value ?? '').replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
    const formatICSDateTime = date => {
        const pad = value => String(value).padStart(2, '0');
        return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}T${pad(date.getHours())}${pad(date.getMinutes())}00`;
    };

    let ics = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//BunkVibe//College Timetable//EN'
    ];

    appState.routine.forEach((slot, idx) => {
        const byDay = dayMap[slot.day] || 'MO';
        const timeMatch = /^(\d{1,2}):(\d{2})$/.exec(slot.time || '');
        const startHour = timeMatch ? Math.min(23, Math.max(0, Number(timeMatch[1]))) : 9;
        const startMinute = timeMatch ? Math.min(59, Math.max(0, Number(timeMatch[2]))) : 0;
        const eventStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), startHour, startMinute);
        const targetDay = dayNumberMap[slot.day] || 1;
        let daysUntilClass = (targetDay - now.getDay() + 7) % 7;
        if (daysUntilClass === 0 && eventStart <= now) daysUntilClass = 7;
        eventStart.setDate(eventStart.getDate() + daysUntilClass);
        const eventEnd = new Date(eventStart.getTime() + (slot.type === 'Lab' ? 120 : 60) * 60000);

        ics.push(
            'BEGIN:VEVENT',
            `UID:bunkwise-${escapeICSText(slot.id)}-${idx}@bunkwise.app`,
            `DTSTAMP:${nowStamp}`,
            `DTSTART:${formatICSDateTime(eventStart)}`,
            `DTEND:${formatICSDateTime(eventEnd)}`,
            `RRULE:FREQ=WEEKLY;BYDAY=${byDay}`,
            `SUMMARY:${escapeICSText(slot.subject)} (${escapeICSText(slot.type)})`,
            'DESCRIPTION:BunkVibe 10-Min Pre-Class Reminder',
            'BEGIN:VALARM',
            'TRIGGER:-PT10M',
            'ACTION:DISPLAY',
            `DESCRIPTION:${escapeICSText(slot.subject)} starts in 10 minutes!`,
            'END:VALARM',
            'END:VEVENT'
        );
    });

    ics.push('END:VCALENDAR');
    const blob = new Blob([ics.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'BunkVibe_10Min_Class_Reminders.ics';
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('Downloaded .ICS calendar file with 10-minute alarms!', 'success');
}
