// =========================================================================
// TO-DO LIST & DEADLINE REMINDERS
// =========================================================================
function getTodoDeadline(task) {
    if (!task || !/^\d{4}-\d{2}-\d{2}$/.test(task.deadlineDate || '')) return null;
    const deadline = parseLocalDate(task.deadlineDate);
    if (!deadline) return null;

    const timeMatch = /^(\d{2}):(\d{2})$/.exec(task.deadlineTime || '');
    const hours = timeMatch ? Number(timeMatch[1]) : 9;
    const minutes = timeMatch ? Number(timeMatch[2]) : 0;
    if (hours > 23 || minutes > 59) {
        deadline.setHours(9, 0, 0, 0);
    } else {
        deadline.setHours(hours, minutes, 0, 0);
    }
    return deadline;
}

function formatTodoDeadline(deadline) {
    return deadline.toLocaleString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit'
    });
}

function getTodoDueLabel(deadline, now = new Date()) {
    if (deadline <= now) return 'Overdue';
    const deadlineDay = new Date(deadline.getFullYear(), deadline.getMonth(), deadline.getDate());
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const daysAway = Math.round((deadlineDay - today) / 86400000);
    if (daysAway === 0) return 'Due today';
    if (daysAway === 1) return 'Due tomorrow';
    return `Due in ${daysAway} days`;
}

function addTodoTask(event) {
    event.preventDefault();
    const titleInput = document.getElementById('todo-task-title');
    const dateInput = document.getElementById('todo-task-date');
    const timeInput = document.getElementById('todo-task-time');
    const title = titleInput.value.trim();
    if (!title || !dateInput.value) {
        showToast('Add a task and choose its deadline date.', 'info');
        return;
    }

    const taskId = window.crypto?.randomUUID ? window.crypto.randomUUID() : `todo_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    appState.todoTasks = Array.isArray(appState.todoTasks) ? appState.todoTasks : [];
    appState.todoTasks.unshift({
        id: taskId,
        title,
        deadlineDate: dateInput.value,
        deadlineTime: timeInput.value || '09:00',
        completed: false,
        notified: false,
        createdAt: new Date().toISOString()
    });
    event.currentTarget.reset();
    document.getElementById('todo-task-time').value = '09:00';
    saveState();
    showToast('Task added. Its deadline reminder is set.', 'success');
}

function toggleTodoTask(taskId) {
    const task = (appState.todoTasks || []).find(item => item.id === taskId);
    if (!task) return;
    task.completed = !task.completed;
    if (!task.completed) task.notified = false;
    saveState();
}

function deleteTodoTask(taskId) {
    appState.todoTasks = (appState.todoTasks || []).filter(task => task.id !== taskId);
    saveState();
    showToast('Task deleted.', 'info');
}

function renderTodoTab() {
    const dateInput = document.getElementById('todo-task-date');
    const list = document.getElementById('todo-task-list');
    const count = document.getElementById('todo-task-count');
    if (!dateInput || !list || !count) return;
    if (!dateInput.value) {
        const today = new Date();
        const pad = value => String(value).padStart(2, '0');
        dateInput.value = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
    }

    const tasks = Array.isArray(appState.todoTasks) ? appState.todoTasks : [];
    const activeCount = tasks.filter(task => !task.completed).length;
    const completedCount = tasks.length - activeCount;
    count.textContent = tasks.length === 0
        ? 'No tasks yet'
        : `${activeCount} active · ${completedCount} completed`;

    if (tasks.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'rounded-2xl border border-dashed border-slate-300 dark:border-[#374151] px-4 py-10 text-center';
        const icon = document.createElement('i');
        icon.setAttribute('data-lucide', 'clipboard-list');
        icon.className = 'w-7 h-7 mx-auto text-slate-400';
        const message = document.createElement('p');
        message.className = 'mt-3 text-sm font-semibold text-slate-600 dark:text-slate-300';
        message.textContent = 'Your task list is empty.';
        const hint = document.createElement('p');
        hint.className = 'mt-1 text-xs text-slate-500 dark:text-slate-400';
        hint.textContent = 'Add your first task and its deadline on the left.';
        empty.append(icon, message, hint);
        list.replaceChildren(empty);
        return;
    }

    const now = new Date();
    const sortedTasks = [...tasks].sort((a, b) => {
        if (Boolean(a.completed) !== Boolean(b.completed)) return a.completed ? 1 : -1;
        return (getTodoDeadline(a)?.getTime() ?? Number.MAX_SAFE_INTEGER) - (getTodoDeadline(b)?.getTime() ?? Number.MAX_SAFE_INTEGER);
    });
    const cards = sortedTasks.map(task => {
        const deadline = getTodoDeadline(task);
        const isOverdue = !task.completed && deadline && deadline <= now;
        const card = document.createElement('article');
        card.className = `flex items-start gap-3 rounded-2xl border p-4 ${task.completed ? 'border-slate-200 bg-slate-50/70 dark:border-[#293241] dark:bg-[#0B0F19]/60' : (isOverdue ? 'border-rose-200 bg-rose-50/60 dark:border-rose-900/50 dark:bg-rose-950/20' : 'border-slate-200 bg-white dark:border-[#293241] dark:bg-[#0B0F19]')}`;

        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.checked = Boolean(task.completed);
        checkbox.setAttribute('aria-label', `${task.completed ? 'Mark incomplete' : 'Mark complete'}: ${task.title}`);
        checkbox.className = 'mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500';
        checkbox.addEventListener('change', () => toggleTodoTask(task.id));

        const content = document.createElement('div');
        content.className = 'min-w-0 flex-1';
        const title = document.createElement('p');
        title.className = `break-words text-sm font-semibold ${task.completed ? 'text-slate-400 line-through' : 'text-slate-800 dark:text-slate-100'}`;
        title.textContent = task.title;
        const deadlineText = document.createElement('p');
        deadlineText.className = 'mt-1.5 text-xs text-slate-500 dark:text-slate-400';
        deadlineText.textContent = deadline
            ? `${formatTodoDeadline(deadline)} · ${task.completed ? 'Completed' : getTodoDueLabel(deadline, now)}`
            : 'Deadline unavailable';
        content.append(title, deadlineText);

        const remove = document.createElement('button');
        remove.type = 'button';
        remove.title = 'Delete task';
        remove.setAttribute('aria-label', `Delete task: ${task.title}`);
        remove.className = 'shrink-0 rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10 transition';
        const removeIcon = document.createElement('i');
        removeIcon.setAttribute('data-lucide', 'trash-2');
        removeIcon.className = 'h-4 w-4';
        remove.append(removeIcon);
        remove.addEventListener('click', () => deleteTodoTask(task.id));

        card.append(checkbox, content, remove);
        return card;
    });
    list.replaceChildren(...cards);
}

function checkTodoNotifications() {
    const now = new Date();
    const dueTasks = (appState.todoTasks || []).filter(task => {
        const deadline = getTodoDeadline(task);
        return !task.completed && !task.notified && deadline && deadline <= now;
    });
    if (dueTasks.length === 0) return;

    const newAlerts = [];
    dueTasks.forEach(task => {
        task.notified = true;
        const deadline = getTodoDeadline(task);
        const alertTitle = `Task deadline: ${task.title}`;
        const alertBody = `Deadline: ${formatTodoDeadline(deadline)}`;
        showBrowserNotification(alertTitle, { body: alertBody, tag: `bunkwise-${task.id}` });
        newAlerts.push({
            id: `todo_alert_${task.id}_${Date.now()}`,
            title: alertTitle,
            body: alertBody,
            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        });
    });
    appState.inAppAlerts = [...newAlerts, ...(appState.inAppAlerts || [])].slice(0, 12);
    saveState();
    showToast(`${dueTasks.length === 1 ? 'A task deadline has' : `${dueTasks.length} task deadlines have`} arrived. Check your To-do List.`, 'reminder');
}
