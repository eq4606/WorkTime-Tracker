
"use strict";

// =============================================
// WORKTIME TRACKER
// =============================================

// Global variables
let fileHandle = null;
let db = { sessions: [] };
let messageTimeout = null;

// IndexedDB settings
const IDB_NAME = "WorkTimeSettings";
const IDB_STORE = "settings";
const IDB_KEY = "lastSelectedFile";

// HTML elements
const $ = id => document.getElementById(id);

const clock = $("clock");
const todayDate = $("todayDate");

const startBtn = $("startBtn");
const endBtn = $("endBtn");

const connectBtn = $("connectBtn");
const createBtn = $("createBtn");

const backupBtn = $("backupBtn");
const exportBtn = $("exportBtn");

const monthPicker = $("monthPicker");
const historyBody = $("historyBody");

const message = $("message");

// =============================================
// DATE AND TIME HELPERS
// =============================================

function pad(value) {
    return String(value).padStart(2, "0");
}

function localDate(date = new Date()) {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function localDateTime(date) {
    return `${localDate(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatDate(value) {
    return new Date(value).toLocaleDateString("he-IL");
}

function formatTime(value) {
    if (!value) return "--:--";

    return new Date(value).toLocaleTimeString("he-IL", {
        hour: "2-digit",
        minute: "2-digit"
    });
}

function formatDuration(minutes) {
    return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

function getDuration(session) {
    const end = session.end
        ? new Date(session.end).getTime()
        : Date.now();

    const start = new Date(session.start).getTime();

    return Math.max(0, Math.floor((end - start) / 60000));
}

// =============================================
// BROWSER SUPPORT
// =============================================

function checkBrowserSupport() {
    if (
        !window.showOpenFilePicker ||
        !window.showSaveFilePicker
    ) {
        alert("יש לפתוח את המערכת ב-Google Chrome דרך localhost");
        return false;
    }

    return true;
}

// =============================================
// INDEXEDDB
// =============================================

function openSettingsDB() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(IDB_NAME, 1);

        request.onupgradeneeded = () => {
            const database = request.result;

            if (!database.objectStoreNames.contains(IDB_STORE)) {
                database.createObjectStore(IDB_STORE);
            }
        };

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

async function saveFileHandle(handle) {
    const database = await openSettingsDB();

    return new Promise((resolve, reject) => {
        const transaction = database.transaction(
            IDB_STORE,
            "readwrite"
        );

        transaction.objectStore(IDB_STORE).put(
            handle,
            IDB_KEY
        );

        transaction.oncomplete = () => {
            database.close();
            resolve();
        };

        transaction.onerror = () => {
            database.close();
            reject(transaction.error);
        };
    });
}

async function getSavedFileHandle() {
    const database = await openSettingsDB();

    return new Promise((resolve, reject) => {
        const transaction = database.transaction(
            IDB_STORE,
            "readonly"
        );

        const request = transaction
            .objectStore(IDB_STORE)
            .get(IDB_KEY);

        request.onsuccess = () => {
            const result = request.result || null;
            database.close();
            resolve(result);
        };

        request.onerror = () => {
            database.close();
            reject(request.error);
        };
    });
}

// =============================================
// JSON VALIDATION
// =============================================

function validateDatabase(data) {
    if (!data || !Array.isArray(data.sessions)) {
        throw new Error("מבנה JSON לא תקין");
    }

    const active = data.sessions.filter(s => !s.end);

    if (active.length > 1) {
        throw new Error("נמצאו מספר משמרות פתוחות");
    }

    const ids = new Set();

    for (const session of data.sessions) {
        if (
            !session.id ||
            ids.has(session.id) ||
            !session.start ||
            !Number.isFinite(new Date(session.start).getTime())
        ) {
            throw new Error("נמצאה רשומה לא תקינה");
        }

        ids.add(session.id);

        if (session.end) {
            if (
                !Number.isFinite(new Date(session.end).getTime()) ||
                new Date(session.end) < new Date(session.start)
            ) {
                throw new Error("נמצאו זמני עבודה לא תקינים");
            }
        }
    }

    return data;
}

// =============================================
// LOAD EXISTING JSON FILE
// =============================================

async function connectFile() {
    if (!checkBrowserSupport()) return;

    try {
        const [handle] = await window.showOpenFilePicker({
            multiple: false,
            types: [{
                description: "JSON File",
                accept: {
                    "application/json": [".json"]
                }
            }]
        });

        const permission = await handle.requestPermission({
            mode: "readwrite"
        });

        if (permission !== "granted") {
            throw new Error("אין הרשאת כתיבה לקובץ");
        }

        const file = await handle.getFile();
        const content = await file.text();

        if (!content.trim()) {
            throw new Error("קובץ הנתונים ריק");
        }

        const loadedData = validateDatabase(
            JSON.parse(content)
        );

        await saveFileHandle(handle);

        fileHandle = handle;
        db = loadedData;

        render();
        showMessage("קובץ הנתונים נטען בהצלחה");

    } catch (error) {
        if (error.name !== "AbortError") {
            console.error(error);
            alert("שגיאה בטעינת הקובץ:\n" + error.message);
        }
    }
}

// =============================================
// CREATE NEW JSON FILE
// =============================================

async function createNewFile() {
    if (!checkBrowserSupport()) return;

    if (
        db.sessions.length > 0 &&
        !confirm("יצירת קובץ חדש תחליף את הנתונים הפעילים בזיכרון. להמשיך?")
    ) {
        return;
    }

    if (
        fileHandle &&
        getActiveSession() &&
        !confirm("קיימת משמרת פעילה. יצירת קובץ חדש תנתק אותה מהקובץ הנוכחי. להמשיך?")
    ) {
        return;
    }

    try {
        const handle = await window.showSaveFilePicker({
            suggestedName: "worktime.json",
            types: [{
                description: "JSON File",
                accept: {
                    "application/json": [".json"]
                }
            }]
        });

        const permission = await handle.requestPermission({
            mode: "readwrite"
        });

        if (permission !== "granted") {
            throw new Error("אין הרשאת כתיבה לקובץ");
        }

        const newData = { sessions: [] };

        const writable = await handle.createWritable();

        try {
            await writable.write(
                JSON.stringify(newData, null, 4)
            );

            await writable.close();

        } catch (error) {
            await writable.abort().catch(() => {});
            throw error;
        }

        await saveFileHandle(handle);

        fileHandle = handle;
        db = newData;

        render();
        showMessage("קובץ חדש נוצר בהצלחה");

    } catch (error) {
        if (error.name !== "AbortError") {
            console.error(error);
            alert("שגיאה ביצירת הקובץ:\n" + error.message);
        }
    }
}

// =============================================
// RESTORE LAST SELECTED FILE
// =============================================

async function restoreSavedFile() {
    try {
        const handle = await getSavedFileHandle();

        if (!handle) {
            showMessage("לא נמצא קובץ נתונים שמור");
            return;
        }

        const permission = await handle.queryPermission({
            mode: "readwrite"
        });

        if (permission !== "granted") {
            showMessage(
                "נמצא קובץ שמור. יש לטעון אותו מחדש ולאשר הרשאה."
            );
            return;
        }

        const file = await handle.getFile();
        const content = await file.text();

        const loadedData = validateDatabase(
            JSON.parse(content)
        );

        fileHandle = handle;
        db = loadedData;

        render();

        showMessage("קובץ הנתונים נטען אוטומטית בהצלחה");

    } catch (error) {
        console.error("Auto restore failed:", error);

        fileHandle = null;
        db = { sessions: [] };

        render();

        showMessage(
            "טעינה אוטומטית נכשלה. יש לטעון את הקובץ ידנית."
        );
    }
}

// =============================================
// SAVE DATABASE TO JSON
// =============================================

async function saveDatabase() {
    if (!fileHandle) {
        throw new Error("לא נבחר קובץ נתונים");
    }

    const permission = await fileHandle.requestPermission({
        mode: "readwrite"
    });

    if (permission !== "granted") {
        throw new Error("אין הרשאת כתיבה לקובץ");
    }

    const writable = await fileHandle.createWritable();

    try {
        await writable.write(
            JSON.stringify(db, null, 4)
        );

        await writable.close();

    } catch (error) {
        await writable.abort().catch(() => {});
        throw error;
    }
}

// =============================================
// COMMIT DATABASE CHANGES
// =============================================

async function commit(nextData) {
    const previousData = db;

    try {
        db = nextData;

        await saveDatabase();

        render();

        return true;

    } catch (error) {
        db = previousData;

        render();

        alert(
            "שמירת הנתונים נכשלה:\n" + error.message
        );

        return false;
    }
}

// =============================================
// ACTIVE SESSION
// =============================================

function getActiveSession() {
    return db.sessions.find(session => !session.end);
}

// =============================================
// START WORK
// =============================================

async function startWork() {
    if (!fileHandle || getActiveSession()) {
        return;
    }

    const now = new Date();

    const session = {
        id: crypto.randomUUID(),
        date: localDate(now),
        start: now.toISOString(),
        end: null
    };

    const nextData = {
        ...db,
        sessions: [
            ...db.sessions,
            session
        ]
    };

    if (await commit(nextData)) {
        showMessage("התחלת העבודה נשמרה בהצלחה");
    }
}

// =============================================
// END WORK
// =============================================

async function endWork() {
    const active = getActiveSession();

    if (!fileHandle || !active) {
        return;
    }

    const now = new Date();

    const nextData = {
        ...db,

        sessions: db.sessions.map(session =>
            session.id === active.id
                ? {
                    ...session,
                    end: now.toISOString()
                }
                : session
        )
    };

    if (await commit(nextData)) {
        showMessage("סיום העבודה נשמר בהצלחה");
    }
}

// =============================================
// EDIT SESSION
// =============================================

async function editSession(id) {
    const session = db.sessions.find(s => s.id === id);

    if (!session) return;

    const newStart = prompt(
        "שעת התחלה (YYYY-MM-DDTHH:mm):",
        localDateTime(new Date(session.start))
    );

    if (newStart === null) return;

    const newEnd = prompt(
        "שעת סיום (ריק = פעיל):",
        session.end
            ? localDateTime(new Date(session.end))
            : ""
    );

    if (newEnd === null) return;

    const start = new Date(newStart);
    const end = newEnd ? new Date(newEnd) : null;

    if (
        !Number.isFinite(start.getTime()) ||
        (end && !Number.isFinite(end.getTime()))
    ) {
        alert("תאריך או שעה לא תקינים");
        return;
    }

    if (end && end < start) {
        alert("שעת הסיום חייבת להיות אחרי ההתחלה");
        return;
    }

    if (
        !end &&
        db.sessions.some(s => s.id !== id && !s.end)
    ) {
        alert("כבר קיימת משמרת פעילה אחרת");
        return;
    }

    const updated = {
        ...session,
        date: localDate(start),
        start: start.toISOString(),
        end: end ? end.toISOString() : null
    };

    const nextData = {
        ...db,

        sessions: db.sessions.map(s =>
            s.id === id ? updated : s
        )
    };

    if (await commit(nextData)) {
        showMessage("הרשומה עודכנה");
    }
}

// =============================================
// DELETE SESSION
// =============================================

async function deleteSession(id) {
    if (!confirm("למחוק את הרשומה?")) {
        return;
    }

    const nextData = {
        ...db,

        sessions: db.sessions.filter(
            s => s.id !== id
        )
    };

    if (await commit(nextData)) {
        showMessage("הרשומה נמחקה");
    }
}

// =============================================
// HISTORY
// =============================================

function renderHistory() {
    const sessions = [...db.sessions].sort(
        (a, b) => new Date(b.start) - new Date(a.start)
    );

    if (!sessions.length) {
        historyBody.innerHTML = `
            <tr>
                <td colspan="5" class="empty">
                    עדיין אין נתוני עבודה
                </td>
            </tr>
        `;
        return;
    }

    historyBody.innerHTML = sessions.map(s => `
        <tr>
            <td>${formatDate(s.start)}</td>

            <td>${formatTime(s.start)}</td>

            <td>
                ${s.end
                    ? formatTime(s.end)
                    : '<span style="color:#16a34a">פעיל</span>'
                }
            </td>

            <td>${formatDuration(getDuration(s))}</td>

            <td>
                <button
                    class="edit-btn"
                    data-action="edit"
                    data-id="${s.id}">
                    עריכה
                </button>

                <button
                    class="delete-btn"
                    data-action="delete"
                    data-id="${s.id}">
                    מחיקה
                </button>
            </td>
        </tr>
    `).join("");
}

// =============================================
// MONTHLY SUMMARY
// =============================================

function renderSummary() {
    const month = monthPicker.value;

    const sessions = db.sessions.filter(
        s => s.date.startsWith(month)
    );

    const total = sessions.reduce(
        (sum, s) => sum + getDuration(s),
        0
    );

    const days = new Set(
        sessions.map(s => s.date)
    ).size;

    const average = days
        ? Math.round(total / days)
        : 0;

    $("daysCount").textContent = days;

    $("totalHours").textContent =
        formatDuration(total);

    $("averageHours").textContent =
        formatDuration(average);
}

// =============================================
// CONNECTION STATUS
// =============================================

function setConnected(connected) {
    $("connectionStatus").textContent = connected
        ? "מחובר לקובץ JSON"
        : "לא מחובר לקובץ";

    $("connectionStatus").className = connected
        ? "status connected"
        : "status disconnected";

    const active = getActiveSession();

    startBtn.disabled = !connected || !!active;

    endBtn.disabled = !connected || !active;

    backupBtn.disabled = !connected;

    exportBtn.disabled = !connected;
}

// =============================================
// MAIN RENDER
// =============================================

function render() {
    renderHistory();

    renderSummary();

    setConnected(!!fileHandle);

    const active = getActiveSession();

    $("workStatus").textContent = active
        ? "יום עבודה פעיל"
        : "לא התחלת לעבוד";

    $("workStatus").classList.toggle(
        "active",
        !!active
    );
}

// =============================================
// CSV EXPORT
// =============================================

function exportCSV() {
    const month = monthPicker.value;

    const sessions = db.sessions.filter(
        s => s.date.startsWith(month)
    );

    const rows = [
        ["Date", "Start", "End", "Duration"]
    ];

    sessions.forEach(s => {
        rows.push([
            s.date,
            formatTime(s.start),
            s.end ? formatTime(s.end) : "Active",
            formatDuration(getDuration(s))
        ]);
    });

    const csv = "\uFEFF" + rows.map(row =>
        row.map(value =>
            `"${String(value).replace(/"/g, '""')}"`
        ).join(",")
    ).join("\r\n");

    const blob = new Blob(
        [csv],
        { type: "text/csv;charset=utf-8;" }
    );

    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");

    link.href = url;

    link.download = `worktime-${month}.csv`;

    link.click();

    setTimeout(
        () => URL.revokeObjectURL(url),
        1000
    );
}

// =============================================
// JSON BACKUP
// =============================================

function backupJSON() {
    const blob = new Blob(
        [JSON.stringify(db, null, 4)],
        { type: "application/json" }
    );

    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");

    link.href = url;

    link.download =
        `worktime-backup-${localDate()}.json`;

    link.click();

    setTimeout(
        () => URL.revokeObjectURL(url),
        1000
    );
}

// =============================================
// CLOCK
// =============================================

function updateClock() {
    const now = new Date();

    clock.textContent =
        now.toLocaleTimeString("he-IL");

    todayDate.textContent =
        now.toLocaleDateString("he-IL", {
            weekday: "long",
            year: "numeric",
            month: "long",
            day: "numeric"
        });

    if (fileHandle) {
        renderSummary();
        renderHistory();
    }
}

// =============================================
// MESSAGES
// =============================================

function showMessage(text) {
    message.textContent = text;

    clearTimeout(messageTimeout);

    messageTimeout = setTimeout(() => {
        message.textContent = "";
    }, 5000);
}

// =============================================
// EVENT LISTENERS
// =============================================

// File buttons
connectBtn.addEventListener(
    "click",
    connectFile
);

createBtn.addEventListener(
    "click",
    createNewFile
);

// Work buttons
startBtn.addEventListener(
    "click",
    startWork
);

endBtn.addEventListener(
    "click",
    endWork
);

// Backup and export
backupBtn.addEventListener(
    "click",
    backupJSON
);

exportBtn.addEventListener(
    "click",
    exportCSV
);

// Monthly summary
monthPicker.addEventListener(
    "change",
    renderSummary
);

// History actions
historyBody.addEventListener("click", event => {

    const button = event.target.closest(
        "button[data-action]"
    );

    if (!button) return;

    const id = button.dataset.id;

    if (button.dataset.action === "edit") {
        editSession(id);
    }

    if (button.dataset.action === "delete") {
        deleteSession(id);
    }
});

// =============================================
// INITIALIZATION
// =============================================

async function initialize() {

    // Set current month
    monthPicker.value = localDate().slice(0, 7);

    // Start clock
    updateClock();

    setInterval(updateClock, 1000);

    // Initial screen
    render();

    // Restore previously selected JSON file
    await restoreSavedFile();

}

// Start application
initialize();
