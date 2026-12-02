// =========================================================================
// AUTOMATIC ROUTINE IMPORT (CLIENT-SIDE PDF / IMAGE OCR)
// =========================================================================
let routineImportState = { draft: [], batchRequired: false, skippedNonClass: 0, usedDefaultTimes: false, scanMethod: '', sourceName: '' };
const ROUTINE_OCR_MAX_BYTES = 12 * 1024 * 1024;
const ROUTINE_OCR_MAX_PDF_PAGES = 8;
const ROUTINE_PDFJS_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
const ROUTINE_PDFJS_WORKER_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
const ROUTINE_TESSERACT_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
const routineImportScriptPromises = {};

function setRoutineImportStatus(message, kind = 'info') {
    const status = document.getElementById('routine-import-status');
    if (!status) return;
    status.textContent = message;
    status.classList.remove('hidden', 'text-rose-700', 'dark:text-rose-300', 'text-emerald-700', 'dark:text-emerald-300');
    if (kind === 'error') status.classList.add('text-rose-700', 'dark:text-rose-300');
    else if (kind === 'success') status.classList.add('text-emerald-700', 'dark:text-emerald-300');
}

function loadRoutineImportScript(url, globalName) {
    if (window[globalName]) return Promise.resolve(window[globalName]);
    if (routineImportScriptPromises[url]) return routineImportScriptPromises[url];
    routineImportScriptPromises[url] = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = url;
        script.async = true;
        script.onload = () => {
            if (window[globalName]) resolve(window[globalName]);
            else {
                delete routineImportScriptPromises[url];
                script.remove();
                reject(new Error('The scanning library did not initialize.'));
            }
        };
        script.onerror = () => {
            delete routineImportScriptPromises[url];
            script.remove();
            reject(new Error('Could not load a scanning library. Check your internet connection and retry.'));
        };
        document.head.appendChild(script);
    });
    return routineImportScriptPromises[url];
}

async function renderRoutineFilePages(file, pdfjs = null) {
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    if (isPdf) {
        pdfjs = pdfjs || await loadRoutineImportScript(ROUTINE_PDFJS_URL, 'pdfjsLib');
        pdfjs.GlobalWorkerOptions.workerSrc = ROUTINE_PDFJS_WORKER_URL;
        const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
        const pages = [];
        const pageLimit = Math.min(pdf.numPages, ROUTINE_OCR_MAX_PDF_PAGES);
        for (let pageNumber = 1; pageNumber <= pageLimit; pageNumber++) {
            setRoutineImportStatus(`Preparing timetable page ${pageNumber} of ${pageLimit}…`);
            const page = await pdf.getPage(pageNumber);
            const initialViewport = page.getViewport({ scale: 1 });
            const scale = Math.min(3, 1900 / initialViewport.width);
            const viewport = page.getViewport({ scale });
            const canvas = document.createElement('canvas');
            canvas.width = Math.ceil(viewport.width);
            canvas.height = Math.ceil(viewport.height);
            await page.render({ canvasContext: canvas.getContext('2d', { willReadFrequently: true }), viewport }).promise;
            let textWords = [];
            if (![90, 270].includes(page.rotate)) {
                try {
                    const textContent = await page.getTextContent();
                    textWords = pdfTextContentToWords(textContent, viewport, pageNumber);
                } catch (error) {
                    console.warn(`Could not read embedded text from PDF page ${pageNumber}:`, error);
                }
            }
            pages.push({ canvas, textWords });
        }
        if (pdf.numPages > ROUTINE_OCR_MAX_PDF_PAGES) {
            setRoutineImportStatus(`This PDF has ${pdf.numPages} pages. Scanning its first ${ROUTINE_OCR_MAX_PDF_PAGES} pages.`);
        }
        return pages;
    }

    const imageUrl = URL.createObjectURL(file);
    try {
        const image = new Image();
        image.decoding = 'async';
        image.src = imageUrl;
        await image.decode();
        const maxDimension = Math.max(image.naturalWidth, image.naturalHeight);
        const scale = Math.min(2, 2600 / maxDimension);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        canvas.getContext('2d', { willReadFrequently: true }).drawImage(image, 0, 0, canvas.width, canvas.height);
        return [{ canvas, textWords: [] }];
    } finally {
        URL.revokeObjectURL(imageUrl);
    }
}

function pdfTextContentToWords(textContent, viewport, pageNumber) {
    const output = [];
    for (const item of (textContent?.items || [])) {
        if (!item.str || !item.str.trim() || !item.transform || !Number.isFinite(item.width)) continue;
        const content = item.str;
        const startX = item.transform[4], baselineY = item.transform[5];
        const fontHeight = Math.max(4, Math.abs(item.height || item.transform[3] || 8));
        const linePoint = viewport.convertToViewportPoint(startX, baselineY);
        const lineNumber = Math.round(linePoint[1] / Math.max(4, fontHeight * viewport.scale * 0.7));
        const tokenPattern = /\S+/g;
        let token;
        while ((token = tokenPattern.exec(content))) {
            const fractionStart = token.index / content.length;
            const fractionEnd = tokenPattern.lastIndex / content.length;
            const leftPoint = viewport.convertToViewportPoint(startX + item.width * fractionStart, baselineY);
            const rightPoint = viewport.convertToViewportPoint(startX + item.width * fractionEnd, baselineY);
            const height = fontHeight * viewport.scale;
            output.push({
                text: token[0],
                confidence: 100,
                page_num: pageNumber,
                block_num: 1,
                par_num: 1,
                line_num: lineNumber,
                bbox: {
                    x0: Math.min(leftPoint[0], rightPoint[0]),
                    x1: Math.max(leftPoint[0], rightPoint[0]),
                    y0: Math.min(leftPoint[1], rightPoint[1]) - height * 0.85,
                    y1: Math.max(leftPoint[1], rightPoint[1]) + height * 0.15
                }
            });
        }
    }
    return output;
}

async function handleRoutineFileSelection(event) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    const supported = file.type === 'application/pdf' || /^image\/(jpeg|png)$/i.test(file.type) || /\.(pdf|jpe?g|png)$/i.test(file.name);
    if (!supported) {
        setRoutineImportStatus('Choose a PDF, JPG, JPEG, or PNG timetable.', 'error');
        input.value = '';
        return;
    }
    if (file.size > ROUTINE_OCR_MAX_BYTES) {
        setRoutineImportStatus('This file is over 12 MB. Choose a smaller PDF or image.', 'error');
        input.value = '';
        return;
    }

    const uploadButton = document.getElementById('routine-upload-button');
    uploadButton.disabled = true;
    uploadButton.classList.add('opacity-60', 'pointer-events-none');
    document.getElementById('routine-import-preview').classList.add('hidden');
    setRoutineImportStatus('Loading the in-browser timetable scanner…');
    let worker = null;
    try {
        const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
        const pdfjs = isPdf ? await loadRoutineImportScript(ROUTINE_PDFJS_URL, 'pdfjsLib') : null;
        const pages = await renderRoutineFilePages(file, pdfjs);
        const parsedPages = pages.map(page => {
            const textParsed = page.textWords?.length
                ? parseRoutineOCRPage(page.textWords, page.canvas.width, page.canvas.height, 'PDF text')
                : null;
            const textIsComplete = textParsed && textParsed.draft.length >= 6 && textParsed.dayCount >= 3 && textParsed.periodCount >= 3 && !textParsed.usedDefaultTimes;
            return { textParsed, parsed: textIsComplete ? textParsed : null, method: textIsComplete ? 'PDF text' : '' };
        });
        const needsOCR = parsedPages.some(page => !page.parsed);
        let ocrSetupError = '';
        if (needsOCR) {
            try {
                const Tesseract = await loadRoutineImportScript(ROUTINE_TESSERACT_URL, 'Tesseract');
                worker = await Tesseract.createWorker('eng', 1, {
                    logger: progress => {
                        if (progress.status === 'recognizing text') {
                            const percent = Math.round((progress.progress || 0) * 100);
                            setRoutineImportStatus(`Reading timetable text… ${percent}%`);
                        }
                    }
                });
            } catch (error) {
                if (!parsedPages.some(page => page.textParsed?.draft.length)) throw error;
                ocrSetupError = error.message || 'OCR could not start.';
            }
        }

        for (let i = 0; i < pages.length; i++) {
            if (parsedPages[i].parsed) continue;
            if (!worker) {
                parsedPages[i].parsed = parsedPages[i].textParsed;
                parsedPages[i].method = parsedPages[i].textParsed ? 'PDF text' : '';
                continue;
            }
            setRoutineImportStatus(`Scanning timetable page ${i + 1} of ${pages.length}…`);
            const result = await worker.recognize(pages[i].canvas);
            const ocrParsed = parseRoutineOCRPage(result.data?.words || [], pages[i].canvas.width, pages[i].canvas.height, 'OCR');
            const choice = chooseRoutineParseResults(parsedPages[i].textParsed, ocrParsed);
            parsedPages[i].parsed = choice.parsed;
            parsedPages[i].method = choice.method;
        }
        const usablePages = parsedPages.map(page => page.parsed).filter(page => page?.draft.length);
        const draft = usablePages.flatMap(page => page.draft);
        if (!draft.length) {
            throw new Error('I could not map the day and period grid. Try a clearer, straight-on image or use the manual routine grid.');
        }

        routineImportState = {
            draft,
            batchRequired: draft.some(slot => slot.batchSpecific),
            skippedNonClass: usablePages.reduce((sum, page) => sum + page.skippedNonClass, 0),
            usedDefaultTimes: usablePages.some(page => page.usedDefaultTimes),
            scanMethod: [...new Set(parsedPages.map(page => page.method).filter(Boolean))].join(' + '),
            sourceName: file.name
        };
        const batchSelect = document.getElementById('routine-import-batch');
        batchSelect.value = '';
        document.getElementById('routine-batch-picker').classList.toggle('hidden', !routineImportState.batchRequired);
        document.getElementById('routine-import-preview').classList.remove('hidden');
        renderRoutineImportPreview();
        const fallbackNote = ocrSetupError ? ' OCR could not load, so available PDF text was used.' : '';
        setRoutineImportStatus(`Scan complete using ${routineImportState.scanMethod || 'available text'}. Found ${draft.length} candidate classes in “${file.name}”. Review the preview below.${fallbackNote}`, 'success');
        document.getElementById('routine-import-preview').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (error) {
        console.error('Routine timetable scan failed:', error);
        setRoutineImportStatus(error.message || 'The timetable could not be scanned. Try another file or use the manual grid.', 'error');
        if (routineImportState.draft.length) {
            document.getElementById('routine-import-preview').classList.remove('hidden');
            renderRoutineImportPreview();
        }
    } finally {
        if (worker) {
            try { await worker.terminate(); } catch (error) { console.warn('Could not stop OCR worker:', error); }
        }
        uploadButton.disabled = false;
        uploadButton.classList.remove('opacity-60', 'pointer-events-none');
        input.value = '';
    }
}

function parseRoutineOCRPage(words, pageWidth, pageHeight, source = 'OCR') {
    const normalizeWord = value => String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const dayAliases = { mon: 'Monday', monday: 'Monday', tue: 'Tuesday', tues: 'Tuesday', tuesday: 'Tuesday', wed: 'Wednesday', weds: 'Wednesday', wednesday: 'Wednesday', thu: 'Thursday', thur: 'Thursday', thurs: 'Thursday', thursday: 'Thursday', fri: 'Friday', friday: 'Friday', sat: 'Saturday', saturday: 'Saturday' };
    const cleanWords = (words || []).map((word, index) => {
        const box = word.bbox || {};
        const x0 = Number(box.x0 ?? word.x0 ?? 0), x1 = Number(box.x1 ?? word.x1 ?? 0);
        const y0 = Number(box.y0 ?? word.y0 ?? 0), y1 = Number(box.y1 ?? word.y1 ?? 0);
        return { ...word, index, text: String(word.text || '').trim(), cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, x0, x1, y0, y1 };
    }).filter(word => word.text && (word.confidence === undefined || word.confidence >= 15));
    const dayMarkers = [];
    cleanWords.forEach(word => {
        const token = normalizeWord(word.text);
        let day = dayAliases[token];
        if (!day) {
            day = Object.entries(dayAliases).find(([alias]) => alias.length >= 5 && editDistanceAtMostOne(alias, token))?.[1];
        }
        if (day) dayMarkers.push({ day, word });
    });
    if (dayMarkers.length < 3) return { draft: [], skippedNonClass: 0, usedDefaultTimes: false };

    const xValues = dayMarkers.map(item => item.word.cx), yValues = dayMarkers.map(item => item.word.cy);
    const xSpan = Math.max(...xValues) - Math.min(...xValues), ySpan = Math.max(...yValues) - Math.min(...yValues);
    const dayAxis = xSpan > ySpan * 1.25 ? 'x' : 'y';
    const dayCoord = word => dayAxis === 'x' ? word.cx : word.cy;
    const periodCoord = word => dayAxis === 'x' ? word.cy : word.cx;
    const extentDay = dayAxis === 'x' ? pageWidth : pageHeight;
    const extentPeriod = dayAxis === 'x' ? pageHeight : pageWidth;
    const orderedMarkerList = dayMarkers.slice().sort((a, b) => dayCoord(a.word) - dayCoord(b.word));
    const uniqueDays = [];
    orderedMarkerList.forEach(marker => {
        const coord = dayCoord(marker.word);
        const existing = uniqueDays.find(item => item.day === marker.day && Math.abs(item.coord - coord) < extentDay * 0.035);
        if (!existing) uniqueDays.push({ day: marker.day, coord, wordIndex: marker.word.index });
    });
    if (uniqueDays.length < 3) return { draft: [], skippedNonClass: 0, usedDefaultTimes: false };
    const uniqueByDay = new Set(uniqueDays.map(item => item.day));
    if (uniqueByDay.size < 3) return { draft: [], skippedNonClass: 0, usedDefaultTimes: false };

    const sortedDayCoords = uniqueDays.map(item => item.coord).sort((a, b) => a - b);
    const dayGaps = sortedDayCoords.slice(1).map((value, index) => value - sortedDayCoords[index]).filter(value => value > 0);
    const medianDayGap = dayGaps.sort((a, b) => a - b)[Math.floor(dayGaps.length / 2)] || extentDay / 6;
    const firstDayCoord = Math.min(...sortedDayCoords);
    const headerLimit = firstDayCoord - medianDayGap * 0.35;
    const isHeaderWord = word => dayAxis === 'x' ? word.cx < headerLimit : word.cy < headerLimit;
    const headerWords = cleanWords.filter(isHeaderWord);
    const lineKey = word => {
        const ids = [word.page_num, word.block_num, word.par_num, word.line_num];
        const hasLineId = ids.slice(0, 3).some(value => value !== undefined && value !== null) || Number.isFinite(Number(word.line_num));
        return hasLineId ? ids.map(value => value ?? '').join(':') : `y${Math.round(word.cy / 8)}`;
    };
    const headerLines = new Map();
    headerWords.forEach(word => {
        const key = lineKey(word);
        if (!headerLines.has(key)) headerLines.set(key, []);
        headerLines.get(key).push(word);
    });

    const periodAnchors = [];
    const timeAnchors = [];
    const headerWordIndices = new Set();
    headerLines.forEach(lineWords => {
        lineWords.sort((a, b) => a.cx - b.cx);
        const lineText = lineWords.map(word => word.text).join(' ');
        let match;
        lineWords.forEach((word, wordIndex) => {
            const token = normalizeWord(word.text);
            const combined = /^(?:p|period)(\d{1,2})$/.exec(token);
            if (combined) {
                periodAnchors.push({ number: Number(combined[1]), coord: periodCoord(word), time: '' });
                headerWordIndices.add(word.index);
                return;
            }
            if (token === 'p' || token === 'period') {
                const numberWord = lineWords.slice(wordIndex + 1, wordIndex + 3).find(candidate => /^\d{1,2}$/.test(candidate.text) && Math.abs(candidate.cx - word.cx) < extentPeriod * 0.08);
                if (numberWord) {
                    periodAnchors.push({ number: Number(numberWord.text), coord: (periodCoord(word) + periodCoord(numberWord)) / 2, time: '' });
                    headerWordIndices.add(word.index);
                    headerWordIndices.add(numberWord.index);
                }
            }
        });
        const timeRegex = /(\d{1,2})[:.](\d{2})\s*(am|pm)?/ig;
        while ((match = timeRegex.exec(lineText))) {
            const hour = Number(match[1]), minute = Number(match[2]);
            if (hour > 23 || minute > 59) continue;
            const targetText = match[0].trim();
            const normalizedTarget = targetText.replace(/\./g, ':').toLowerCase();
            const tokenWord = lineWords.find(word => word.text.replace(/\./g, ':').toLowerCase().includes(normalizedTarget));
            let coord = tokenWord ? periodCoord(tokenWord) : null;
            if (coord === null) {
                const timeOnlyWord = lineWords.find(word => /\d{1,2}[:.]\d{2}/.test(word.text));
                coord = timeOnlyWord ? periodCoord(timeOnlyWord) : null;
            }
            if (coord !== null) {
                const suffix = /\b(pm|am)\b/i.exec(match[0])?.[1]?.toLowerCase() || '';
                timeAnchors.push({ coord, rawTime: `${hour}:${String(minute).padStart(2, '0')}`, suffix });
            }
        }
    });

    let periods = [];
    if (periodAnchors.length >= 2) {
        const byNumber = new Map();
        periodAnchors.forEach(anchor => {
            if (!byNumber.has(anchor.number)) byNumber.set(anchor.number, anchor);
            else if (Math.abs(byNumber.get(anchor.number).coord - anchor.coord) < extentPeriod * 0.04) byNumber.set(anchor.number, { ...byNumber.get(anchor.number), coord: (byNumber.get(anchor.number).coord + anchor.coord) / 2 });
        });
        periods = [...byNumber.values()].sort((a, b) => a.number - b.number);
        timeAnchors.forEach(time => {
            const nearest = periods.reduce((best, item) => Math.abs(item.coord - time.coord) < Math.abs(best.coord - time.coord) ? item : best, periods[0]);
            if (Math.abs(nearest.coord - time.coord) < extentPeriod * 0.09 && !nearest.time) {
                nearest.time = time.rawTime;
                nearest.suffix = time.suffix;
            }
        });
    } else {
        const sortedTimes = timeAnchors.slice().sort((a, b) => a.coord - b.coord);
        sortedTimes.forEach(time => {
            const existing = periods.find(item => Math.abs(item.coord - time.coord) < extentPeriod * 0.035);
            if (!existing) periods.push({ number: periods.length + 1, coord: time.coord, time: time.rawTime, suffix: time.suffix });
        });
    }
    periods.sort((a, b) => a.coord - b.coord);
    if (periods.length < 2) return { draft: [], skippedNonClass: 0, usedDefaultTimes: false };
    const periodTimes = normalizeRoutineTimeSequence(periods);
    const usedDefaultTimes = periodTimes.some(time => !time);
    let previousTimeMinutes = 8 * 60;
    periods.forEach((period, index) => {
        period.index = index;
        if (periodTimes[index]) {
            period.time = periodTimes[index];
            const [hour, minute] = period.time.split(':').map(Number);
            previousTimeMinutes = hour * 60 + minute;
        } else {
            const guessed = index === 0 ? 9 * 60 : previousTimeMinutes + 60;
            period.time = `${String(Math.floor(guessed / 60) % 24).padStart(2, '0')}:${String(guessed % 60).padStart(2, '0')}`;
            previousTimeMinutes = guessed;
        }
    });

    const dayMarkerIndices = new Set(uniqueDays.map(item => item.wordIndex));
    const dayCenters = uniqueDays.map(item => item.coord);
    const periodCenters = periods.map(period => period.coord);
    const getGridIndex = (coord, centers) => {
        let nearestIndex = 0;
        for (let index = 1; index < centers.length; index++) {
            if (Math.abs(centers[index] - coord) < Math.abs(centers[nearestIndex] - coord)) nearestIndex = index;
        }
        const center = centers[nearestIndex];
        const left = nearestIndex === 0 ? center - (centers[1] - center) * 0.55 : (centers[nearestIndex - 1] + center) / 2;
        const right = nearestIndex === centers.length - 1 ? center + (center - centers[nearestIndex - 1]) * 0.55 : (center + centers[nearestIndex + 1]) / 2;
        return coord < left || coord > right ? -1 : nearestIndex;
    };
    const cellWords = new Map();
    cleanWords.forEach(word => {
        if (dayMarkerIndices.has(word.index)) return;
        const textNorm = normalizeWord(word.text);
        if (/^(?:p|period)\d{1,2}$/.test(textNorm) || /^\d{1,2}[:.]\d{2}(?:am|pm)?$/i.test(word.text)) return;
        if (isHeaderWord(word) || word.index !== undefined && headerWordIndices.has(word.index)) return;
        const dayIndex = getGridIndex(dayCoord(word), dayCenters);
        const periodIndex = getGridIndex(periodCoord(word), periodCenters);
        if (dayIndex < 0 || periodIndex < 0) return;
        const day = uniqueDays[dayIndex];
        const period = periods[periodIndex];
        const key = `${day.day}|${period.index}`;
        if (!cellWords.has(key)) cellWords.set(key, { day: day.day, period, lines: new Map() });
        const cell = cellWords.get(key);
        const keyLine = lineKey(word);
        if (!cell.lines.has(keyLine)) cell.lines.set(keyLine, []);
        cell.lines.get(keyLine).push(word);
    });

    const draft = [];
    let skippedNonClass = 0;
    cellWords.forEach(cell => {
        const cellLines = [...cell.lines.values()].map(line => line.sort((a, b) => a.cx - b.cx).map(word => word.text).join(' '));
        const rawText = cellLines.join('\n').replace(/\s+/g, ' ').trim();
        if (!rawText) return;
        const plainCellText = cleanRoutineSubject(rawText).replace(/[\[\](){}.,:;|]/g, ' ').replace(/\s+/g, ' ').trim();
        if (/^(?:lunch(?: break)?|tea break|break|free(?: period)?|library(?: period)?)$/i.test(plainCellText)) {
            skippedNonClass++;
            return;
        }
        const batchParts = getRoutineBatchParts(rawText);
        const batch1Subject = batchParts.batchSpecific ? cleanRoutineSubject(batchParts.B1) : '';
        const batch2Subject = batchParts.batchSpecific ? cleanRoutineSubject(batchParts.B2) : '';
        const plainSubject = batchParts.batchSpecific ? '' : cleanRoutineSubject(rawText);
        const typeSource = batchParts.batchSpecific ? `${batchParts.B1} ${batchParts.B2}` : rawText;
        const type = /\b(lab|practical)\b/i.test(typeSource) ? 'Lab' : 'Theory';
        const confidences = [...cell.lines.values()].flat().map(word => Number(word.confidence)).filter(value => Number.isFinite(value) && value > 0);
        const confidence = confidences.length ? Math.round(confidences.reduce((sum, value) => sum + value, 0) / confidences.length) : 100;
        const needsReview = confidence < 70 || confidences.some(value => value < 40);
        if (batchParts.batchSpecific ? (!batch1Subject && !batch2Subject) : !plainSubject) return;
        draft.push({
            day: cell.day,
            time: cell.period.time || '',
            subject: plainSubject,
            type,
            weight: type === 'Lab' ? 2 : 1,
            periodIndex: cell.period.index,
            batchSpecific: batchParts.batchSpecific,
            batch1Subject,
            batch2Subject,
            confidence,
            needsReview,
            batch1Confidence: confidence,
            batch2Confidence: confidence,
            batch1NeedsReview: batchParts.batchSpecific && needsReview,
            batch2NeedsReview: batchParts.batchSpecific && needsReview,
            source
        });
    });

    const merged = mergeRoutineImportLabs(draft);
    return { draft: merged, skippedNonClass, usedDefaultTimes, dayCount: uniqueByDay.size, periodCount: periods.length };
}

function editDistanceAtMostOne(a, b) {
    if (!b || Math.abs(a.length - b.length) > 1) return false;
    let i = 0, j = 0, differences = 0;
    while (i < a.length && j < b.length) {
        if (a[i] === b[j]) { i++; j++; continue; }
        if (++differences > 1) return false;
        if (a.length > b.length) i++;
        else if (b.length > a.length) j++;
        else { i++; j++; }
    }
    if (i < a.length || j < b.length) differences++;
    return differences <= 1;
}

function normalizeRoutineTimeSequence(periods) {
    let lastMinutes = -1;
    return periods.map(period => {
        if (!period.time) return '';
        const match = /^(\d{1,2}):(\d{2})$/.exec(period.time);
        if (!match) return '';
        let hour = Number(match[1]), minute = Number(match[2]);
        if (period.suffix === 'pm' && hour < 12) hour += 12;
        if (period.suffix === 'am' && hour === 12) hour = 0;
        let minutes = hour * 60 + minute;
        if (!period.suffix) while (minutes <= lastMinutes && hour + 12 <= 23) { hour += 12; minutes = hour * 60 + minute; }
        if (minutes > lastMinutes) lastMinutes = minutes;
        return `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
    });
}

function getRoutineBatchParts(rawText) {
    const text = String(rawText || '').replace(/\bB\s*[Il|]\b/gi, 'B1');
    const regex = /(?:^|\s)(B[12])\s*[:\-]?\s*/ig;
    const markers = [];
    let match;
    while ((match = regex.exec(text))) markers.push({ batch: match[1].toUpperCase(), start: match.index + match[0].indexOf(match[1]), contentStart: regex.lastIndex });
    if (!markers.length) return { batchSpecific: false, B1: '', B2: '' };
    const parts = { batchSpecific: true, B1: '', B2: '' };
    markers.forEach((marker, index) => {
        const end = markers[index + 1]?.start ?? text.length;
        parts[marker.batch] = [parts[marker.batch], text.slice(marker.contentStart, end)].filter(Boolean).join(' ');
    });
    return parts;
}

function cleanRoutineSubject(value) {
    return String(value || '')
        .replace(/\bB\s*[12Il|]\b/gi, ' ')
        .replace(/\b(?:theory|lab|practical)\b/ig, ' ')
        .replace(/\((?:theory|lab|practical)\)/ig, ' ')
        .replace(/\(\s*\)/g, ' ')
        .replace(/\[[^\]]*\]/g, ' ')
        .replace(/\b(?:room|classroom|teacher|faculty)\s*[:#-]?\s*[A-Z0-9-]+\b/ig, ' ')
        .replace(/[|•·]+/g, ' ')
        .replace(/\s+/g, ' ')
        .replace(/^[\s:;,\-]+|[\s:;,\-]+$/g, '')
        .trim();
}

function mergeRoutineImportLabs(draft) {
    const dayOrder = { Monday: 1, Tuesday: 2, Wednesday: 3, Thursday: 4, Friday: 5, Saturday: 6 };
    const sorted = draft.slice().sort((a, b) => (dayOrder[a.day] || 99) - (dayOrder[b.day] || 99) || a.periodIndex - b.periodIndex || a.subject.localeCompare(b.subject));
    const merged = [];
    sorted.forEach(slot => {
        const subject1 = slot.batchSpecific ? slot.batch1Subject : slot.subject;
        const subject2 = slot.batchSpecific ? slot.batch2Subject : slot.subject;
        const previous = merged[merged.length - 1];
        const sameOptions = previous && previous.day === slot.day && previous.type === 'Lab' && slot.type === 'Lab' && previous.periodIndex + previous._periodCount === slot.periodIndex &&
            previous.batchSpecific === slot.batchSpecific &&
            (slot.batchSpecific ? previous.batch1Subject === subject1 && previous.batch2Subject === subject2 : normalizeSubjectForCompare(previous.subject) === normalizeSubjectForCompare(slot.subject));
        if (sameOptions) {
            previous._periodCount++;
            previous.weight = previous._periodCount;
            previous.confidence = Math.round(((previous.confidence || 100) * (previous._periodCount - 1) + (slot.confidence || 100)) / previous._periodCount);
            previous.needsReview = previous.needsReview || slot.needsReview;
            previous.batch1Confidence = Math.round(((previous.batch1Confidence || 100) * (previous._periodCount - 1) + (slot.batch1Confidence || 100)) / previous._periodCount);
            previous.batch2Confidence = Math.round(((previous.batch2Confidence || 100) * (previous._periodCount - 1) + (slot.batch2Confidence || 100)) / previous._periodCount);
            previous.batch1NeedsReview = previous.batch1NeedsReview || slot.batch1NeedsReview;
            previous.batch2NeedsReview = previous.batch2NeedsReview || slot.batch2NeedsReview;
            previous.type = 'Lab';
        } else {
            merged.push({ ...slot, _periodCount: 1 });
        }
    });
    return merged.map(({ _periodCount, ...slot }) => slot);
}

function normalizeSubjectForCompare(value) {
    return String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function chooseRoutineParseResults(textParsed, ocrParsed) {
    if (!textParsed?.draft.length) return { parsed: ocrParsed, method: 'OCR' };
    if (!ocrParsed?.draft.length) return { parsed: textParsed, method: 'PDF text' };
    const textPreferred = textParsed.draft.length >= ocrParsed.draft.length;
    const primary = textPreferred ? textParsed : ocrParsed;
    const secondary = textPreferred ? ocrParsed : textParsed;
    const secondaryByCell = new Map(secondary.draft.map(slot => [`${slot.day}|${slot.periodIndex}`, slot]));
    let usedSecondary = false;
    const matchedAllForTime = primary.draft.every(slot => secondaryByCell.has(`${slot.day}|${slot.periodIndex}`));
    const draft = primary.draft.map(slot => {
        const other = secondaryByCell.get(`${slot.day}|${slot.periodIndex}`);
        if (!other) return { ...slot };
        const result = { ...slot };
        if (primary.usedDefaultTimes && !secondary.usedDefaultTimes && other.time) {
            result.time = other.time;
            usedSecondary = true;
        }
        if (other.batchSpecific && !result.batchSpecific) {
            Object.assign(result, {
                batchSpecific: true,
                subject: '',
                type: other.type,
                weight: other.weight,
                batch1Subject: other.batch1Subject,
                batch2Subject: other.batch2Subject,
                batch1Confidence: other.batch1Confidence,
                batch2Confidence: other.batch2Confidence,
                batch1NeedsReview: other.batch1NeedsReview,
                batch2NeedsReview: other.batch2NeedsReview
            });
            usedSecondary = true;
        } else if (other.source === 'PDF text' && result.needsReview && !other.needsReview && result.batchSpecific === other.batchSpecific) {
            Object.assign(result, {
                subject: other.subject,
                batchSpecific: other.batchSpecific,
                type: other.type,
                weight: other.weight,
                batch1Subject: other.batch1Subject,
                batch2Subject: other.batch2Subject,
                confidence: other.confidence,
                needsReview: other.needsReview,
                batch1Confidence: other.batch1Confidence,
                batch2Confidence: other.batch2Confidence,
                batch1NeedsReview: other.batch1NeedsReview,
                batch2NeedsReview: other.batch2NeedsReview
            });
            usedSecondary = true;
        }
        return result;
    });
    const parsed = {
        ...primary,
        draft,
        skippedNonClass: Math.max(primary.skippedNonClass, secondary.skippedNonClass),
        usedDefaultTimes: primary.usedDefaultTimes && !(matchedAllForTime && !secondary.usedDefaultTimes)
    };
    return { parsed, method: usedSecondary ? 'PDF text + OCR' : (textPreferred ? 'PDF text' : 'OCR') };
}

function getRoutineImportPreviewRows() {
    const batch = document.getElementById('routine-import-batch')?.value || '';
    return routineImportState.draft.map((slot, index) => {
        if (!slot.batchSpecific) return { ...slot, draftIndex: index };
        if (!batch) return null;
        return {
            ...slot,
            subject: batch === 'B1' ? slot.batch1Subject : slot.batch2Subject,
            confidence: batch === 'B1' ? slot.batch1Confidence : slot.batch2Confidence,
            needsReview: batch === 'B1' ? slot.batch1NeedsReview : slot.batch2NeedsReview,
            draftIndex: index
        };
    }).filter(slot => slot);
}

function renderRoutineImportPreview() {
    const preview = document.getElementById('routine-import-preview');
    if (!preview || preview.classList.contains('hidden')) return;
    const rows = getRoutineImportPreviewRows();
    const summary = document.getElementById('routine-preview-summary');
    const batch = document.getElementById('routine-import-batch')?.value || '';
    const batchText = routineImportState.batchRequired ? (batch ? ` · ${batch} selected` : ' · choose a batch to preview its practicals') : '';
    summary.textContent = `${routineImportState.sourceName} · ${routineImportState.scanMethod || 'text scan'} · ${rows.length} classes shown${batchText}. Edit any field before saving.`;

    const notes = [];
    if (routineImportState.skippedNonClass) notes.push(`Skipped ${routineImportState.skippedNonClass} lunch, break, library, or free-period cell${routineImportState.skippedNonClass === 1 ? '' : 's'}.`);
    if (routineImportState.usedDefaultTimes) notes.push('Some period times were not readable and use editable suggested times.');
    if (rows.some(slot => !slot.subject.trim() || !/^\d{2}:\d{2}$/.test(slot.time))) notes.push('Fill in every blank subject and start time before saving.');
    const lowConfidenceCount = rows.filter(slot => slot.needsReview).length;
    if (lowConfidenceCount) notes.push(`${lowConfidenceCount} row${lowConfidenceCount === 1 ? '' : 's'} have low OCR confidence; check the amber-marked subjects.`);
    const incomingStarts = new Set();
    const duplicateStarts = new Set();
    rows.forEach(slot => {
        const key = `${slot.day}|${slot.time}`;
        if (incomingStarts.has(key)) duplicateStarts.add(key);
        incomingStarts.add(key);
    });
    const existingStarts = new Set((appState.routine || []).map(slot => `${slot.day}|${slot.time}`));
    const existingConflicts = rows.filter(slot => existingStarts.has(`${slot.day}|${slot.time}`)).length;
    if (duplicateStarts.size) notes.push('Some imported classes share a start time with each other. Check these rows before applying.');
    if (existingConflicts) notes.push('Some imported classes start at the same time as your current routine; check them if you choose Add to Current Routine.');
    const notesEl = document.getElementById('routine-import-notes');
    notesEl.textContent = notes.join(' ');
    notesEl.classList.toggle('hidden', !notes.length);

    const rowsEl = document.getElementById('routine-import-rows');
    if (!rows.length) {
        rowsEl.innerHTML = `<tr><td colspan="6" class="p-5 text-center text-slate-500">${routineImportState.batchRequired && !batch ? 'Choose B1 or B2 above to see and save batch classes.' : 'No class rows were detected. Try a clearer upload or edit your routine manually.'}</td></tr>`;
    } else {
        rowsEl.innerHTML = rows.map((slot, visibleIndex) => `
            <tr data-import-row="${visibleIndex}" class="align-top">
                <td class="p-2"><select aria-label="Class day" onchange="updateImportedRoutineSlot(${slot.draftIndex}, 'day', this.value)" class="w-full min-w-28 rounded-lg bg-white dark:bg-[#0B0F19] border border-slate-200 dark:border-[#1F2937] px-2 py-2">${['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map(day => `<option value="${day}" ${slot.day === day ? 'selected' : ''}>${day}</option>`).join('')}</select></td>
                <td class="p-2"><input aria-label="Class start time" type="time" value="${escapeHTML(slot.time || '09:00')}" onchange="updateImportedRoutineSlot(${slot.draftIndex}, 'time', this.value)" class="w-28 rounded-lg bg-white dark:bg-[#0B0F19] border border-slate-200 dark:border-[#1F2937] px-2 py-2" /></td>
                <td class="p-2"><input aria-label="Subject name" type="text" value="${escapeHTML(slot.subject)}" onchange="updateImportedRoutineSlot(${slot.draftIndex}, 'subject', this.value)" class="w-full min-w-56 rounded-lg bg-white dark:bg-[#0B0F19] border border-slate-200 dark:border-[#1F2937] px-2 py-2" />${slot.needsReview ? `<p class="mt-1 text-[10px] font-bold text-amber-700 dark:text-amber-300">Check subject text · ${Number(slot.confidence)}% OCR confidence</p>` : ''}</td>
                <td class="p-2"><select aria-label="Class type" onchange="updateImportedRoutineSlot(${slot.draftIndex}, 'type', this.value)" class="w-24 rounded-lg bg-white dark:bg-[#0B0F19] border border-slate-200 dark:border-[#1F2937] px-2 py-2"><option value="Theory" ${slot.type === 'Theory' ? 'selected' : ''}>Theory</option><option value="Lab" ${slot.type === 'Lab' ? 'selected' : ''}>Lab</option></select></td>
                <td class="p-2"><input aria-label="Attendance weight" type="number" min="1" max="4" value="${Number(slot.weight) || 1}" onchange="updateImportedRoutineSlot(${slot.draftIndex}, 'weight', this.value)" class="w-20 rounded-lg bg-white dark:bg-[#0B0F19] border border-slate-200 dark:border-[#1F2937] px-2 py-2" /></td>
                <td class="p-2"><button type="button" onclick="removeImportedRoutineSlot(${slot.draftIndex})" class="px-2.5 py-2 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10 font-semibold">Remove</button></td>
            </tr>`).join('');
    }

    const actions = document.getElementById('routine-import-actions');
    const needsBatch = routineImportState.batchRequired && !batch;
    const ready = rows.length > 0 && !needsBatch && rows.every(slot => slot.subject.trim() && /^\d{2}:\d{2}$/.test(slot.time));
    if (appState.routine.length) {
        actions.innerHTML = `<button type="button" onclick="applyImportedRoutine('add')" ${ready ? '' : 'disabled'} class="px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#0B0F19] border border-slate-300 dark:border-[#1F2937] text-xs font-semibold disabled:opacity-40">Add to Current Routine</button><button type="button" onclick="applyImportedRoutine('replace')" ${ready ? '' : 'disabled'} class="px-3.5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold disabled:opacity-40">Replace Current Routine</button>`;
    } else {
        actions.innerHTML = `<button type="button" onclick="applyImportedRoutine('replace')" ${ready ? '' : 'disabled'} class="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold disabled:opacity-40">Use Imported Routine</button>`;
    }
}

function updateImportedRoutineSlot(index, field, value) {
    const slot = routineImportState.draft[index];
    if (!slot) return;
    if (field === 'subject' && slot.batchSpecific) {
        const batch = document.getElementById('routine-import-batch')?.value;
        if (!batch) return;
        slot[batch === 'B1' ? 'batch1Subject' : 'batch2Subject'] = value.trim();
        slot[batch === 'B1' ? 'batch1NeedsReview' : 'batch2NeedsReview'] = false;
        slot[batch === 'B1' ? 'batch1Confidence' : 'batch2Confidence'] = 100;
    } else if (field === 'weight') slot.weight = Math.min(4, Math.max(1, Number(value) || 1));
    else if (field === 'type') {
        slot.type = value === 'Lab' ? 'Lab' : 'Theory';
        if (slot.type === 'Lab' && Number(slot.weight) < 2) slot.weight = 2;
        if (slot.type === 'Theory') slot.weight = 1;
    } else if (field === 'day' && ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].includes(value)) slot.day = value;
    else if (field === 'time' && /^\d{2}:\d{2}$/.test(value)) slot.time = value;
    else if (field === 'subject' && !slot.batchSpecific) {
        slot.subject = value.trim();
        slot.needsReview = false;
        slot.confidence = 100;
    }
    renderRoutineImportPreview();
}

function removeImportedRoutineSlot(index) {
    routineImportState.draft.splice(index, 1);
    routineImportState.batchRequired = routineImportState.draft.some(slot => slot.batchSpecific);
    if (!routineImportState.batchRequired) document.getElementById('routine-import-batch').value = '';
    document.getElementById('routine-batch-picker').classList.toggle('hidden', !routineImportState.batchRequired);
    renderRoutineImportPreview();
}

function addImportedRoutineSlot() {
    routineImportState.draft.push({
        day: 'Monday', time: '09:00', subject: '', type: 'Theory', weight: 1,
        periodIndex: 1000 + routineImportState.draft.length, batchSpecific: false,
        batch1Subject: '', batch2Subject: '', confidence: 100, needsReview: false,
        batch1Confidence: 100, batch2Confidence: 100, batch1NeedsReview: false, batch2NeedsReview: false,
        source: 'Manual edit'
    });
    renderRoutineImportPreview();
}

function discardRoutineImport() {
    routineImportState = { draft: [], batchRequired: false, skippedNonClass: 0, usedDefaultTimes: false, scanMethod: '', sourceName: '' };
    document.getElementById('routine-import-preview').classList.add('hidden');
    document.getElementById('routine-import-rows').replaceChildren();
    setRoutineImportStatus('Scan discarded. Your saved routine was not changed.');
}

function applyImportedRoutine(mode) {
    const rows = getRoutineImportPreviewRows();
    if (!rows.length || (routineImportState.batchRequired && !document.getElementById('routine-import-batch').value)) {
        showToast('Choose a batch and make sure the preview has class rows.', 'info');
        return;
    }
    if (rows.some(slot => !slot.subject.trim() || !/^\d{2}:\d{2}$/.test(slot.time))) {
        showToast('Fill in the subject and start time for every preview row before saving.', 'info');
        return;
    }
    const currentCount = appState.routine.length;
    if (mode === 'replace' && currentCount && !window.confirm(`Replace your ${currentCount} current routine classes with ${rows.length} imported classes? Attendance history will be archived.`)) return;
    if (mode === 'add' && currentCount && !window.confirm(`Add ${rows.length} imported classes to your current ${currentCount} classes?`)) return;

    archiveRoutineLogsBeforeChange();
    const imported = rows.map((slot, index) => ({
        id: `r_import_${Date.now()}_${index}_${Math.random().toString(36).slice(2, 7)}`,
        day: slot.day,
        time: slot.time,
        subject: slot.subject.trim(),
        type: slot.type === 'Lab' ? 'Lab' : 'Theory',
        weight: Math.min(4, Math.max(1, Number(slot.weight) || (slot.type === 'Lab' ? 2 : 1)))
    }));
    appState.routine = mode === 'add' ? appState.routine.concat(imported) : imported;
    saveState();
    setRoutineImportStatus(`Saved ${imported.length} classes to your weekly routine.`, 'success');
    showToast(`${imported.length} imported classes saved to your routine.`, 'success');
    switchTab('setup');
}
