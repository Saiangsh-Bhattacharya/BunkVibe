const STORAGE_KEY = "bunkvibe_subjects_v1";
const TARGET_KEY = "bunkvibe_target_v1";

function createStableId() {
    return window.crypto?.randomUUID
        ? window.crypto.randomUUID()
        : `subject_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

const DEFAULT_SUBJECTS = [
    { id: createStableId(), name: "Operating Systems", attended: 21, total: 26 },
    { id: createStableId(), name: "Database Management", attended: 16, total: 24 },
    { id: createStableId(), name: "Computer Networks", attended: 22, total: 25 },
    { id: createStableId(), name: "Software Engineering", attended: 13, total: 20 }
];

let subjects = loadSubjects();
let targetPercent = Number(localStorage.getItem(TARGET_KEY)) || 75;
let activeFilter = "all";

// DOM Elements
const subjectsContainer = document.getElementById("subjectsContainer");
const targetSelect = document.getElementById("targetPercent");
const overallPercentEl = document.getElementById("overallPercent");
const overallClassesTextEl = document.getElementById("overallClassesText");
const totalSafeBunksEl = document.getElementById("totalSafeBunks");
const totalNeededClassesEl = document.getElementById("totalNeededClasses");
const atRiskCountEl = document.getElementById("atRiskCount");
const statusBannerTextEl = document.getElementById("statusBannerText");

const simSubjectSelect = document.getElementById("simSubjectSelect");
const simBunkInput = document.getElementById("simBunkInput");
const simAttendInput = document.getElementById("simAttendInput");
const simProjectedPctEl = document.getElementById("simProjectedPct");
const simVerdictEl = document.getElementById("simVerdict");

const modalBackdrop = document.getElementById("addSubjectModal");
const openAddModalBtn = document.getElementById("openAddModalBtn");
const closeModalBtn = document.getElementById("closeModalBtn");
const cancelModalBtn = document.getElementById("cancelModalBtn");
const addSubjectForm = document.getElementById("addSubjectForm");
const resetDemoBtn = document.getElementById("resetDemoBtn");
const printBtn = document.getElementById("printBtn");

function loadSubjects() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return [...DEFAULT_SUBJECTS];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) && parsed.length ? parsed : [...DEFAULT_SUBJECTS];
    } catch {
        return [...DEFAULT_SUBJECTS];
    }
}

function saveState() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(subjects));
    localStorage.setItem(TARGET_KEY, String(targetPercent));
}

function calculateMetrics(attended, total, targetPct) {
    const pct = total > 0 ? (attended / total) * 100 : 100;
    const t = targetPct / 100;

    // Max additional bunks allowed while staying >= target
    const maxBunks = total > 0 ? Math.max(0, Math.floor(attended / t - total)) : 0;

    // Classes needed to attend consecutively to reach target
    let neededToRecover = 0;
    if (pct < targetPct && t < 1) {
        neededToRecover = Math.max(0, Math.ceil((t * total - attended) / (1 - t)));
    }

    return { pct, maxBunks, neededToRecover };
}

function getStatusTone(pct, targetPct) {
    if (pct >= targetPct) return "safe";
    if (pct >= targetPct - 5) return "warn";
    return "risk";
}

function renderAll() {
    saveState();
    targetSelect.value = String(targetPercent);

    renderOverview();
    renderSubjects();
    renderSimulatorOptions();
    updateSimulator();
}

function renderOverview() {
    const totalAttended = subjects.reduce((sum, s) => sum + s.attended, 0);
    const totalClasses = subjects.reduce((sum, s) => sum + s.total, 0);
    const overallPct = totalClasses > 0 ? (totalAttended / totalClasses) * 100 : 0;

    let safeBunksSum = 0;
    let neededSum = 0;
    let riskCount = 0;

    subjects.forEach((s) => {
        const m = calculateMetrics(s.attended, s.total, targetPercent);
        safeBunksSum += m.maxBunks;
        neededSum += m.neededToRecover;
        if (m.pct < targetPercent) riskCount += 1;
    });

    overallPercentEl.textContent = `${overallPct.toFixed(1)}%`;
    overallPercentEl.className = `stat-value ${
    overallPct >= targetPercent ? "accent-green" : overallPct >= targetPercent - 5 ? "accent-amber" : "accent-red"
  }`;
    overallClassesTextEl.textContent = `${totalAttended} / ${totalClasses} classes attended`;
    totalSafeBunksEl.textContent = String(safeBunksSum);
    totalNeededClassesEl.textContent = String(neededSum);
    atRiskCountEl.textContent = String(riskCount);
    statusBannerTextEl.textContent = riskCount === 0 ? "All subjects on track" : `${riskCount} below ${targetPercent}%`;
}

function renderSubjects() {
    const filtered = subjects.filter((s) => {
        const { pct } = calculateMetrics(s.attended, s.total, targetPercent);
        if (activeFilter === "safe") return pct >= targetPercent;
        if (activeFilter === "risk") return pct < targetPercent;
        return true;
    });

    if (!filtered.length) {
        subjectsContainer.innerHTML = `<div class="empty-state">No subjects in this view. Click "+ Subject" to add one.</div>`;
        return;
    }

    subjectsContainer.innerHTML = filtered
        .map((s) => {
            const { pct, maxBunks, neededToRecover } = calculateMetrics(s.attended, s.total, targetPercent);
            const tone = getStatusTone(pct, targetPercent);
            const badgeClass = tone === "safe" ? "badge-safe" : tone === "warn" ? "badge-warn" : "badge-risk";
            const barColor =
                tone === "safe" ? "var(--accent-green)" : tone === "warn" ? "var(--accent-amber)" : "var(--accent-red)";

            const advice =
                pct >= targetPercent ?
                `Can bunk ${maxBunks} more ${maxBunks === 1 ? "class" : "classes"}` :
                `Attend next ${neededToRecover} ${neededToRecover === 1 ? "class" : "classes"} to hit ${targetPercent}%`;

            return `
        <article class="subject-card" data-id="${s.id}">
          <div class="subject-top">
            <div>
              <div class="subject-title">${escapeHtml(s.name)}</div>
              <div class="subject-count">${s.attended} / ${s.total} classes</div>
            </div>
            <span class="pct-badge ${badgeClass}">${pct.toFixed(1)}%</span>
          </div>

          <div class="progress-track">
            <div class="progress-fill" style="width:${Math.min(100, Math.max(0, pct))}%; background:${barColor};"></div>
          </div>

          <div class="subject-bottom">
            <span class="advice-text">${advice}</span>
            <div class="action-group">
              <button class="mini-btn present" data-action="present" type="button">+ Present</button>
              <button class="mini-btn bunk" data-action="bunk" type="button">+ Bunk</button>
              <button class="mini-btn delete" data-action="delete" type="button">Remove</button>
            </div>
          </div>
        </article>
      `;
        })
        .join("");
}

function renderSimulatorOptions() {
    const prevSelected = simSubjectSelect.value;
    simSubjectSelect.innerHTML = subjects
        .map((s) => `<option value="${s.id}">${escapeHtml(s.name)} (${((s.attended / (s.total || 1)) * 100).toFixed(1)}%)</option>`)
        .join("");

    if (subjects.some((s) => s.id === prevSelected)) {
        simSubjectSelect.value = prevSelected;
    }
}

function updateSimulator() {
    const subj = subjects.find((s) => s.id === simSubjectSelect.value) || subjects[0];
    if (!subj) {
        simProjectedPctEl.textContent = "0.0%";
        simVerdictEl.textContent = "No subject available.";
        return;
    }

    const extraBunks = Math.max(0, Number(simBunkInput.value) || 0);
    const extraAttends = Math.max(0, Number(simAttendInput.value) || 0);

    const newAttended = subj.attended + extraAttends;
    const newTotal = subj.total + extraBunks + extraAttends;
    const projectedPct = newTotal > 0 ? (newAttended / newTotal) * 100 : 0;

    simProjectedPctEl.textContent = `${projectedPct.toFixed(1)}%`;
    simProjectedPctEl.style.color =
        projectedPct >= targetPercent ? "var(--accent-green)" : "var(--accent-red)";

    simVerdictEl.textContent =
        projectedPct >= targetPercent ?
        `Safe! Stays at or above your ${targetPercent}% target.` :
        `Warning: Drops below your ${targetPercent}% target.`;
}

function escapeHtml(str) {
    return String(str)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;");
}

// Event Listeners
targetSelect.addEventListener("change", (e) => {
    targetPercent = Number(e.target.value);
    renderAll();
});

document.querySelectorAll(".filter-pills .pill").forEach((btn) => {
    btn.addEventListener("click", () => {
        document.querySelectorAll(".filter-pills .pill").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        activeFilter = btn.dataset.filter;
        renderSubjects();
    });
});

subjectsContainer.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const card = btn.closest(".subject-card");
    const id = card?.dataset.id;
    const action = btn.dataset.action;

    const idx = subjects.findIndex((s) => s.id === id);
    if (idx === -1) return;

    if (action === "present") {
        subjects[idx].attended += 1;
        subjects[idx].total += 1;
    } else if (action === "bunk") {
        subjects[idx].total += 1;
    } else if (action === "delete") {
        subjects.splice(idx, 1);
    }

    renderAll();
});

simSubjectSelect.addEventListener("change", updateSimulator);
simBunkInput.addEventListener("input", updateSimulator);
simAttendInput.addEventListener("input", updateSimulator);

openAddModalBtn.addEventListener("click", () => {
    modalBackdrop.classList.remove("hidden");
    document.getElementById("subjectName").focus();
});

function closeModal() {
    modalBackdrop.classList.add("hidden");
    addSubjectForm.reset();
}

closeModalBtn.addEventListener("click", closeModal);
cancelModalBtn.addEventListener("click", closeModal);
modalBackdrop.addEventListener("click", (e) => {
    if (e.target === modalBackdrop) closeModal();
});

addSubjectForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const name = document.getElementById("subjectName").value.trim();
    const attended = Math.max(0, Number(document.getElementById("attendedClasses").value) || 0);
    const total = Math.max(1, Number(document.getElementById("totalClasses").value) || 1);

    if (!name) return;

    subjects.push({
        id: createStableId(),
        name,
        attended: Math.min(attended, total),
        total
    });

    closeModal();
    renderAll();
});

resetDemoBtn.addEventListener("click", () => {
    subjects = DEFAULT_SUBJECTS.map((s) => ({...s, id: createStableId() }));
    targetPercent = 75;
    renderAll();
});

printBtn.addEventListener("click", () => window.print());

renderAll();