/**
 * Default MiTrack program data (Bé Mi Macro 3), RPE matrix, and client program helpers.
 */
export const DEFAULT_CLIENT_ID = 'be-mi';

const RPE_MATRIX = {
    "10":  [1.00, 0.95, 0.91, 0.87, 0.85, 0.83, 0.81, 0.79, 0.77, 0.75, 0.73, 0.71],
    "9.5": [0.97, 0.93, 0.89, 0.86, 0.84, 0.82, 0.80, 0.78, 0.75, 0.73, 0.70, 0.68],
    "9":   [0.95, 0.91, 0.87, 0.85, 0.83, 0.81, 0.79, 0.76, 0.73, 0.70, 0.67, 0.64],
    "8.5": [0.93, 0.89, 0.86, 0.84, 0.82, 0.80, 0.78, 0.75, 0.72, 0.69, 0.66, 0.63],
    "8":   [0.91, 0.87, 0.85, 0.83, 0.81, 0.79, 0.76, 0.73, 0.70, 0.67, 0.64, 0.61],
    "7.5": [0.89, 0.86, 0.84, 0.82, 0.80, 0.78, 0.75, 0.72, 0.69, 0.66, 0.63, 0.60],
    "7":   [0.87, 0.85, 0.83, 0.81, 0.79, 0.76, 0.73, 0.70, 0.67, 0.64, 0.61, 0.58],
    "6.5": [0.85, 0.84, 0.82, 0.80, 0.78, 0.75, 0.72, 0.69, 0.66, 0.63, 0.60, 0.57],
    "6":   [0.83, 0.82, 0.80, 0.79, 0.77, 0.74, 0.70, 0.67, 0.64, 0.60, 0.57, 0.54],
    "5.5": [0.81, 0.80, 0.79, 0.78, 0.76, 0.73, 0.69, 0.65, 0.62, 0.59, 0.55, 0.52],
    "5":   [0.79, 0.78, 0.78, 0.77, 0.75, 0.71, 0.68, 0.64, 0.60, 0.57, 0.53, 0.50]
};

const EXERCISE_LIBRARY = [
    { name: 'DEADLIFT', target: 'GLUTE & HAMS', unit: 'kg', rest: 120 },
    { name: 'HIP THRUST', target: 'GLUTE', unit: 'kg', rest: 90 },
    { name: 'RDL', target: 'GLUTE', unit: 'kg', rest: 90 },
    { name: 'RDL (BARBELL)', target: 'GLUTE & HAMS', unit: 'kg', rest: 90 },
    { name: 'BULGARIAN SPLIT SQUAT', target: 'GLUTE', unit: 'kg', rest: 90 },
    { name: 'B STANCE RDL', target: 'GLUTE', unit: 'kg', rest: 90 },
    { name: 'HIP EXTENSION', target: 'GLUTE', unit: 'kg', rest: 60 },
    { name: 'CABLE GLUTE KICKBACK', target: 'UPPER GLUTE', unit: 'kg', rest: 60 },
    { name: 'HIP ABDUCTION', target: 'UPPER GLUTE', unit: 'kg', rest: 60 },
    { name: 'ADDUCTOR MACHINE', target: 'GLUTE', unit: 'kg', rest: 60 },
    { name: 'LEG PRESS', target: 'QUADS', unit: 'kg', rest: 90 },
    { name: 'ELEVATED LUNGES', target: 'GLUTE', unit: 'kg', rest: 90 },
    { name: 'SL RDL', target: 'GLUTE & HAMS', unit: 'kg', rest: 60 },
    { name: 'BB BENCH PRESS', target: 'CHEST & SHOULDER', unit: 'kg', rest: 90 },
    { name: 'INCLINE DB PRESS', target: 'CHEST & SHOULDER', unit: 'kg', rest: 60 },
    { name: 'PULLUPS', target: 'MID BACK & TRAPS', unit: 'kg', rest: 120 },
    { name: 'CHINUP', target: 'LAT', unit: 'kg', rest: 120 },
    { name: 'PULLUPS W MACHINE', target: 'LAT', unit: 'kg', rest: 90 },
    { name: 'LAT PULLDOWN (WIDE)', target: 'LAT', unit: 'kg', rest: 90 },
    { name: 'SA LAT PULLDOWN', target: 'LAT', unit: 'kg', rest: 90 },
    { name: 'SA BENT OVER ROW', target: 'MID BACK & TRAPS', unit: 'kg', rest: 90 },
    { name: 'SEATED CABLE ROW', target: 'MID BACK & TRAPS', unit: 'kg', rest: 90 },
    { name: 'T BAR ROW', target: 'MID BACK & TRAPS', unit: 'kg', rest: 90 },
    { name: 'CABLE REAR DELT FLYES', target: 'REAR DELT', unit: 'kg', rest: 60 },
    { name: 'REAR DELT FLYES', target: 'REAR DELT', unit: 'kg', rest: 60 },
    { name: 'CABLE PULLOVER', target: 'LAT', unit: 'kg', rest: 60 },
    { name: 'BENCH LEG RAISES', target: 'ABS & HIP FLEXOR', unit: 'BW', rest: 60 },
    { name: 'DRAGON FLAG', target: 'ABS & HIP FLEXOR', unit: 'BW', rest: 60 }
];

const PHANTOM_MUSCLE_NAMES = new Set([
    'LAT', 'LAT & BACK', 'CHEST & SHOULDER', 'GLUTE', 'GLUTE & HAMS',
    'UPPER GLUTE', 'QUADS', 'MID BACK & TRAPS', 'REAR DELT',
    'REAR DELT & UPPER BACK', 'BACK & RHOMBOIR', 'BACK & RHOMBOID',
    'ABS & HIP FLEXOR'
]);

const DEFAULT_E1RM_HISTORY = [
    { entryId: 'SHEET_DEADLIFT_20260824', date: '24/08/2026', sortKey: 20260824, lift: 'DEADLIFT', load: 70, reps: 3, rpe: 8.5, e1rm: 81.4, source: 'sheet' },
    { entryId: 'SHEET_SQUAT_20260824', date: '24/08/2026', sortKey: 20260824, lift: 'SQUAT', load: 50, reps: 4, rpe: 7.0, e1rm: 61.7, source: 'sheet' },
    { entryId: 'SHEET_BENCH_20260827', date: '27/08/2026', sortKey: 20260827, lift: 'BENCH PRESS', load: 20, reps: 5, rpe: 9.0, e1rm: 24.1, source: 'sheet' },
    { entryId: 'SHEET_DEADLIFT_20260908', date: '08/09/2026', sortKey: 20260908, lift: 'DEADLIFT', load: 75, reps: 2, rpe: 8.0, e1rm: 86.2, source: 'sheet' },
    { entryId: 'SHEET_DEADLIFT_20260925', date: '25/09/2026', sortKey: 20260925, lift: 'DEADLIFT', load: 75, reps: 3, rpe: 8.0, e1rm: 88.2, source: 'sheet' },
    { entryId: 'SHEET_DEADLIFT_20261005', date: '05/10/2026', sortKey: 20261005, lift: 'DEADLIFT', load: 80, reps: 1, rpe: 8.0, e1rm: 87.9, source: 'sheet' },
    { entryId: 'SHEET_BENCH_20261026', date: '26/10/2026', sortKey: 20261026, lift: 'BENCH PRESS', load: 25, reps: 2, rpe: 9.0, e1rm: 27.5, source: 'sheet' },
    { entryId: 'SHEET_HIPTHRUST_20261028', date: '28/10/2026', sortKey: 20261028, lift: 'HIP THRUST', load: 130, reps: 8, rpe: 9.5, e1rm: 166.7, source: 'sheet' }
];

function makeLogs(sets, load, reps, rpe = 8.0) {
    const arr = [];
    for (let i = 1; i <= sets; i++) {
        arr.push({ set: i, load: load, reps: reps, rpe: rpe, done: false });
    }
    return arr;
}

function mkEx(id, name, target, sets, reps, plusSet, load, unit, rest, note = '', rpe = 8.0) {
    return {
        id, name, target, sets, reps, plusSet, load, unit, rest, note,
        traineeNote: '',
        addedByMi: false,
        logs: makeLogs(sets, load, reps, rpe)
    };
}

function buildDefaultState() {
    return {
        activeTab: 'TRAINEE',
        selectedWeekId: 'MACRO3_B1_W2_1',
        selectedDayIndex: 0,
        selectedChartLift: 'DEADLIFT',
        updatedAtMs: 0,
        anchors: {
            'DEADLIFT': { anchor: 88.0, latest: 87.9, peak: 88.2, tests: 4 },
            'HIP THRUST': { anchor: 166.7, latest: 166.7, peak: 166.7, tests: 1 },
            'SQUAT': { anchor: 61.7, latest: 61.7, peak: 61.7, tests: 1 },
            'BENCH PRESS': { anchor: 27.5, latest: 27.5, peak: 27.5, tests: 2 }
        },
        e1rmHistory: JSON.parse(JSON.stringify(DEFAULT_E1RM_HISTORY)),
        weeks: [
            {
                id: 'MACRO3_B1_W1_0',
                blockName: 'Block 1',
                weekNumber: 1,
                label: 'Block 1 • Week 1 (30/11 - 04/12/2026) — Mechanical Tension',
                targetGluteSets: 24,
                targetBackSets: 16,
                sessions: [
                    {
                        id: 'S_M3_0_0_0', dayOrder: 1, dayShort: 'Mon (30/11)', dateLabel: 'Mon, 30/11 • Block 1 • Week 1',
                        title: 'LOWER A', focus: 'Block 1 • Mechanical Tension • Target RPE 8', cardio: '15-min post-workout cardio', cardioDone: false,
                        exercises: [
                            mkEx('EX_M3_0_0_0_0', 'DEADLIFT', 'GLUTE & HAMS', 2, 1, true, 80, 'kg', 120, '', 8.0),
                            mkEx('EX_M3_0_0_0_1', 'RDL', 'GLUTE', 2, 5, true, 70, 'kg', 120, '', 8.0),
                            mkEx('EX_M3_0_0_0_2', 'BULGARIAN SPLIT SQUAT', 'GLUTE', 3, 6, true, 17.5, 'kg', 120, '', 6.0),
                            mkEx('EX_M3_0_0_0_3', 'B STANCE RDL', 'GLUTE', 3, 6, true, 32.5, 'kg', 90, '', 8.0)
                        ]
                    },
                    {
                        id: 'S_M3_0_1_0', dayOrder: 2, dayShort: 'Tue (01/12)', dateLabel: 'Tue, 01/12 • Block 1 • Week 1',
                        title: 'UPPER A', focus: 'Block 1 • Mechanical Tension', cardio: '15-min post-workout cardio', cardioDone: false,
                        exercises: [
                            mkEx('EX_M3_0_1_0_0', 'PULLUPS', 'MID BACK & TRAPS', 2, 4, false, 51, 'kg', 120, '', 8.0),
                            mkEx('EX_M3_0_1_0_1', 'BB BENCH PRESS', 'CHEST & SHOULDER', 2, 6, true, 20, 'kg', 90, '', 8.0),
                            mkEx('EX_M3_0_1_0_2', 'LAT PULLDOWN (WIDE/NEUTRAL)', 'LAT', 2, 8, false, 30, 'kg', 90, 'Suggested 3x6,8', 8.0),
                            mkEx('EX_M3_0_1_0_3', 'SA BENT OVER ROW', 'MID BACK & TRAPS', 2, 10, false, 15, 'kg', 90, '', 8.0),
                            mkEx('EX_M3_0_1_0_4', 'CABLE REAR DELT FLYES', 'REAR DELT', 2, 10, false, 12, 'kg', 60, '', 8.0)
                        ]
                    },
                    {
                        id: 'S_M3_0_2_0', dayOrder: 3, dayShort: 'Wed (02/12)', dateLabel: 'Wed, 02/12 • Block 1 • Week 1',
                        title: 'LOWER B', focus: 'Block 1 • Mechanical Tension', cardio: '15-min post-workout cardio', cardioDone: false,
                        exercises: [
                            mkEx('EX_M3_0_2_0_0', 'HIP THRUST', 'GLUTE', 2, 6, true, 135, 'kg', 90, '', 8.0),
                            mkEx('EX_M3_0_2_0_1', 'CABLE GLUTE KICKBACK', 'UPPER GLUTE', 3, 10, false, 30, 'kg', 60, '', 8.0),
                            mkEx('EX_M3_0_2_0_2', 'HIP ABDUCTION', 'UPPER GLUTE', 2, 10, false, 36, 'kg', 60, '', 8.0),
                            mkEx('EX_M3_0_2_0_3', 'BENCH LEG RAISES', 'ABS & HIP FLEXOR', 2, 12, false, 0, 'BW', 60, '', 8.0)
                        ]
                    },
                    {
                        id: 'S_M3_0_3_0', dayOrder: 4, dayShort: 'Thu (03/12)', dateLabel: 'Thu, 03/12 • Block 1 • Week 1',
                        title: 'UPPER B', focus: 'Block 1 • Mechanical Tension', cardio: '10-min light walk', cardioDone: false,
                        exercises: [
                            mkEx('EX_M3_0_3_0_0', 'CHINUP', 'LAT', 2, 4, false, 51, 'kg', 120, '2x7', 8.0),
                            mkEx('EX_M3_0_3_0_1', 'INCLINE DB PRESS', 'CHEST & SHOULDER', 2, 8, false, 8, 'kg', 90, '', 8.0),
                            mkEx('EX_M3_0_3_0_2', 'SA LAT PULLDOWN', 'LAT', 2, 8, false, 30, 'kg', 90, '3x6', 8.0),
                            mkEx('EX_M3_0_3_0_3', 'T BAR ROW', 'MID BACK & TRAPS', 3, 8, false, 12.5, 'kg', 90, '', 8.0),
                            mkEx('EX_M3_0_3_0_4', 'CABLE PULLOVER', 'LAT', 3, 10, false, 18, 'kg', 60, '24x2x8', 8.0)
                        ]
                    },
                    {
                        id: 'S_M3_0_4_0', dayOrder: 5, dayShort: 'Fri (04/12)', dateLabel: 'Fri, 04/12 • Block 1 • Week 1',
                        title: 'LOWER C', focus: 'Block 1 • Mechanical Tension', cardio: '10-min post-workout stretching', cardioDone: false,
                        exercises: [
                            mkEx('EX_M3_0_4_0_0', 'LEG PRESS', 'QUADS', 2, 8, true, 140, 'kg', 90, '', 8.0),
                            mkEx('EX_M3_0_4_0_1', 'RDL (BARBELL)', 'GLUTE & HAMS', 4, 8, true, 65, 'kg', 90, '', 8.0),
                            mkEx('EX_M3_0_4_0_2', 'HIP EXTENSION', 'GLUTE', 3, 10, true, 35, 'kg', 60, '', 8.0)
                        ]
                    }
                ]
            },
            {
                id: 'MACRO3_B1_W2_1',
                blockName: 'Block 1',
                weekNumber: 2,
                label: 'Block 1 • Week 2 (07/12 - 11/12/2026) — Mechanical Tension (2–3 RIR)',
                targetGluteSets: 26,
                targetBackSets: 18,
                sessions: [
                    {
                        id: 'S_M3_1_0_0', dayOrder: 1, dayShort: 'Mon (07/12)', dateLabel: 'Mon, 07/12 • Block 1 • Week 2',
                        title: 'GLUTE - DEADLIFT', focus: 'Block 1 • Mechanical Tension • 2–3 RIR', cardio: '10-min post-workout stretching', cardioDone: false,
                        exercises: [
                            mkEx('EX_M3_1_0_0_0', 'DEADLIFT', 'GLUTE & HAMS', 2, 1, true, 80, 'kg', 120, '', 8.0),
                            mkEx('EX_M3_1_0_0_1', 'RDL', 'GLUTE', 2, 6, true, 70, 'kg', 90, '3x7', 8.0),
                            mkEx('EX_M3_1_0_0_2', 'BULGARIAN SPLIT SQUAT', 'GLUTE', 3, 6, false, 17.5, 'kg', 90, '', 8.0),
                            mkEx('EX_M3_1_0_0_3', 'B STANCE RDL', 'GLUTE', 3, 8, false, 32.5, 'kg', 90, '', 8.0)
                        ]
                    },
                    {
                        id: 'S_M3_1_1_0', dayOrder: 2, dayShort: 'Tue (08/12)', dateLabel: 'Tue, 08/12 • Block 1 • Week 2',
                        title: 'UPPER', focus: 'Block 1 • Mechanical Tension • 2–3 RIR', cardio: '15-min incline walk', cardioDone: false,
                        exercises: [
                            mkEx('EX_M3_1_1_0_0', 'PULLUPS', 'LAT', 2, 4, false, 51, 'kg', 120, '', 8.0),
                            mkEx('EX_M3_1_1_0_1', 'BB BENCH PRESS', 'CHEST & SHOULDER', 2, 6, true, 20, 'kg', 90, '', 8.0),
                            mkEx('EX_M3_1_1_0_2', 'LAT PULLDOWN (WIDE)', 'LAT', 3, 8, false, 30, 'kg', 90, '', 8.0),
                            mkEx('EX_M3_1_1_0_3', 'SA BENT OVER ROW', 'MID BACK & TRAPS', 2, 10, false, 15, 'kg', 90, '', 8.0),
                            mkEx('EX_M3_1_1_0_4', 'CABLE REAR DELT FLYES', 'REAR DELT', 2, 10, false, 12, 'kg', 60, '', 8.0)
                        ]
                    },
                    {
                        id: 'S_M3_1_2_0', dayOrder: 3, dayShort: 'Wed (09/12)', dateLabel: 'Wed, 09/12 • Block 1 • Week 2',
                        title: 'LOWER / GLUTE FOCUS', focus: 'Block 1 • Mechanical Tension • 2–3 RIR', cardio: '10-min post-workout stretching', cardioDone: false,
                        exercises: [
                            mkEx('EX_M3_1_2_0_0', 'HIP THRUST', 'GLUTE', 2, 6, true, 135, 'kg', 90, '2x8', 8.0),
                            mkEx('EX_M3_1_2_0_1', 'CABLE GLUTE KICKBACK', 'UPPER GLUTE', 3, 10, false, 30, 'kg', 60, '', 8.0),
                            mkEx('EX_M3_1_2_0_2', 'HIP ABDUCTION', 'UPPER GLUTE', 3, 10, false, 36, 'kg', 60, '', 8.0),
                            mkEx('EX_M3_1_2_0_3', 'BENCH LEG RAISES', 'ABS & HIP FLEXOR', 3, 12, true, 0, 'BW', 60, '35 TOTAL', 8.0)
                        ]
                    },
                    {
                        id: 'S_M3_1_3_0', dayOrder: 4, dayShort: 'Thu (10/12)', dateLabel: 'Thu, 10/12 • Block 1 • Week 2',
                        title: 'UPPER', focus: 'Block 1 • Mechanical Tension • 2–3 RIR', cardio: '10-min light walk', cardioDone: false,
                        exercises: [
                            mkEx('EX_M3_1_3_0_0', 'CHINUP', 'LAT', 3, 5, false, 51, 'kg', 120, '2x7', 8.0),
                            mkEx('EX_M3_1_3_0_1', 'INCLINE DB PRESS', 'CHEST & SHOULDER', 2, 8, false, 8, 'kg', 90, '2-3 RIR', 8.0),
                            mkEx('EX_M3_1_3_0_2', 'SA LAT PULLDOWN', 'LAT', 3, 8, false, 30, 'kg', 90, '2-3 RIR', 8.0),
                            mkEx('EX_M3_1_3_0_3', 'T BAR ROW', 'MID BACK & TRAPS', 3, 8, false, 15, 'kg', 90, '', 8.0),
                            mkEx('EX_M3_1_3_0_4', 'CABLE PULLOVER', 'LAT', 3, 8, false, 24, 'kg', 60, '24x2x8', 8.0)
                        ]
                    },
                    {
                        id: 'S_M3_1_4_0', dayOrder: 5, dayShort: 'Fri (11/12)', dateLabel: 'Fri, 11/12 • Block 1 • Week 2',
                        title: 'HYPERTROPHY (LOWER)', focus: 'Block 1 • Mechanical Tension • 2–3 RIR', cardio: '10-min post-workout stretching', cardioDone: false,
                        exercises: [
                            mkEx('EX_M3_1_4_0_0', 'LEG PRESS', 'QUADS', 2, 8, false, 140, 'kg', 90, '', 8.0),
                            mkEx('EX_M3_1_4_0_1', 'RDL (BARBELL)', 'GLUTE & HAMS', 4, 8, false, 65, 'kg', 90, '', 8.0),
                            mkEx('EX_M3_1_4_0_2', 'HIP EXTENSION', 'GLUTE', 4, 10, false, 35, 'kg', 60, '', 8.0)
                        ]
                    }
                ]
            },
            {
                id: 'MACRO3_B2_W3_2',
                blockName: 'Block 2',
                weekNumber: 3,
                label: 'Block 2 • Week 3 (14/12 - 18/12/2026) — Hypertrophy (2 RIR)',
                targetGluteSets: 28,
                targetBackSets: 20,
                sessions: [
                    {
                        id: 'S_M3_2_0_0', dayOrder: 1, dayShort: 'Mon (14/12)', dateLabel: 'Mon, 14/12 • Block 2 • Week 3',
                        title: 'GLUTE - DEADLIFT', focus: 'Block 2 • Hypertrophy • 2 RIR', cardio: '10-min post-workout stretching', cardioDone: false,
                        exercises: [
                            mkEx('EX_M3_2_0_0_0', 'DEADLIFT', 'GLUTE & HAMS', 2, 1, true, 80, 'kg', 120, '', 8.0),
                            mkEx('EX_M3_2_0_0_1', 'RDL', 'GLUTE', 2, 6, true, 70, 'kg', 90, '', 8.0),
                            mkEx('EX_M3_2_0_0_2', 'BULGARIAN SPLIT SQUAT', 'GLUTE', 4, 8, false, 17.5, 'kg', 90, '', 8.0),
                            mkEx('EX_M3_2_0_0_3', 'B STANCE RDL', 'GLUTE', 3, 8, false, 32.5, 'kg', 90, '', 8.0)
                        ]
                    },
                    {
                        id: 'S_M3_2_1_0', dayOrder: 2, dayShort: 'Tue (15/12)', dateLabel: 'Tue, 15/12 • Block 2 • Week 3',
                        title: 'UPPER', focus: 'Block 2 • Hypertrophy • 2 RIR', cardio: '15-min incline walk', cardioDone: false,
                        exercises: [
                            mkEx('EX_M3_2_1_0_0', 'PULLUPS', 'MID BACK & TRAPS', 2, 4, true, 51, 'kg', 120, '2 RIR', 8.0),
                            mkEx('EX_M3_2_1_0_1', 'BB BENCH PRESS', 'CHEST & SHOULDER', 2, 6, true, 20, 'kg', 90, '2 RIR', 8.0),
                            mkEx('EX_M3_2_1_0_2', 'LAT PULLDOWN (WIDE)', 'LAT', 3, 8, true, 30, 'kg', 90, '2 RIR', 8.0),
                            mkEx('EX_M3_2_1_0_3', 'SA BENT OVER ROW', 'MID BACK & TRAPS', 3, 10, false, 15, 'kg', 90, '2 RIR', 8.0),
                            mkEx('EX_M3_2_1_0_4', 'CABLE REAR DELT FLYES', 'REAR DELT', 2, 10, true, 12, 'kg', 60, '2 RIR', 8.0)
                        ]
                    },
                    {
                        id: 'S_M3_2_2_0', dayOrder: 3, dayShort: 'Wed (16/12)', dateLabel: 'Wed, 16/12 • Block 2 • Week 3',
                        title: 'LOWER / GLUTE FOCUS', focus: 'Block 2 • Hypertrophy • 2 RIR', cardio: '10-min post-workout stretching', cardioDone: false,
                        exercises: [
                            mkEx('EX_M3_2_2_0_0', 'HIP THRUST', 'GLUTE', 2, 6, true, 135, 'kg', 90, 'Keep 2 sets, 2 RIR', 8.0),
                            mkEx('EX_M3_2_2_0_1', 'CABLE GLUTE KICKBACK', 'UPPER GLUTE', 4, 10, false, 30, 'kg', 60, '2 RIR', 8.0),
                            mkEx('EX_M3_2_2_0_2', 'HIP ABDUCTION', 'UPPER GLUTE', 3, 10, true, 36, 'kg', 60, '2 RIR', 8.0),
                            mkEx('EX_M3_2_2_0_3', 'BENCH LEG RAISES', 'ABS & HIP FLEXOR', 2, 12, false, 0, 'BW', 60, '2 RIR', 8.0)
                        ]
                    },
                    {
                        id: 'S_M3_2_3_0', dayOrder: 4, dayShort: 'Thu (17/12)', dateLabel: 'Thu, 17/12 • Block 2 • Week 3',
                        title: 'UPPER', focus: 'Block 2 • Hypertrophy • 2 RIR', cardio: '10-min light walk', cardioDone: false,
                        exercises: [
                            mkEx('EX_M3_2_3_0_0', 'CHINUP', 'LAT', 2, 4, true, 51, 'kg', 120, '2 RIR', 8.0),
                            mkEx('EX_M3_2_3_0_1', 'INCLINE DB PRESS', 'CHEST & SHOULDER', 2, 8, true, 8, 'kg', 90, '2 RIR', 8.0),
                            mkEx('EX_M3_2_3_0_2', 'SA LAT PULLDOWN', 'LAT', 3, 8, true, 30, 'kg', 90, '2 RIR', 8.0),
                            mkEx('EX_M3_2_3_0_3', 'T BAR ROW', 'MID BACK & TRAPS', 4, 8, false, 15, 'kg', 90, '2 RIR', 8.0),
                            mkEx('EX_M3_2_3_0_4', 'CABLE PULLOVER', 'LAT', 3, 8, true, 24, 'kg', 60, '2 RIR', 8.0)
                        ]
                    },
                    {
                        id: 'S_M3_2_4_0', dayOrder: 5, dayShort: 'Fri (18/12)', dateLabel: 'Fri, 18/12 • Block 2 • Week 3',
                        title: 'HYPERTROPHY (LOWER)', focus: 'Block 2 • Hypertrophy • 2 RIR', cardio: '10-min post-workout stretching', cardioDone: false,
                        exercises: [
                            mkEx('EX_M3_2_4_0_0', 'LEG PRESS', 'QUADS', 2, 8, true, 140, 'kg', 90, '2 RIR', 8.0),
                            mkEx('EX_M3_2_4_0_1', 'RDL (BARBELL)', 'GLUTE & HAMS', 4, 8, true, 65, 'kg', 90, '2 RIR', 8.0),
                            mkEx('EX_M3_2_4_0_2', 'HIP EXTENSION', 'GLUTE', 4, 10, true, 35, 'kg', 60, '2 RIR', 8.0)
                        ]
                    }
                ]
            },
            {
                id: 'MACRO3_B2_W4_3',
                blockName: 'Block 2',
                weekNumber: 4,
                label: 'Block 2 • Week 4 (21/12 - 25/12/2026) — Hypertrophy Peak (1–2 RIR)',
                targetGluteSets: 30,
                targetBackSets: 22,
                sessions: [
                    {
                        id: 'S_M3_3_0_0', dayOrder: 1, dayShort: 'Mon (21/12)', dateLabel: 'Mon, 21/12 • Block 2 • Week 4',
                        title: 'GLUTE - DEADLIFT', focus: 'Block 2 • Hypertrophy Peak • 1–2 RIR', cardio: '10-min post-workout stretching', cardioDone: false,
                        exercises: [
                            mkEx('EX_M3_3_0_0_0', 'DEADLIFT', 'GLUTE & HAMS', 2, 1, true, 80, 'kg', 120, '', 8.5),
                            mkEx('EX_M3_3_0_0_1', 'RDL', 'GLUTE', 2, 6, true, 70, 'kg', 90, '', 8.5),
                            mkEx('EX_M3_3_0_0_2', 'BULGARIAN SPLIT SQUAT', 'GLUTE', 4, 8, true, 17.5, 'kg', 90, '', 8.5),
                            mkEx('EX_M3_3_0_0_3', 'B STANCE RDL', 'GLUTE', 4, 8, true, 32.5, 'kg', 90, '', 8.5)
                        ]
                    },
                    {
                        id: 'S_M3_3_1_0', dayOrder: 2, dayShort: 'Tue (22/12)', dateLabel: 'Tue, 22/12 • Block 2 • Week 4',
                        title: 'UPPER', focus: 'Block 2 • Hypertrophy Peak • 1–2 RIR', cardio: '15-min incline walk', cardioDone: false,
                        exercises: [
                            mkEx('EX_M3_3_1_0_0', 'PULLUPS', 'MID BACK & TRAPS', 3, 4, true, 51, 'kg', 120, '1-2 RIR', 8.5),
                            mkEx('EX_M3_3_1_0_1', 'BB BENCH PRESS', 'CHEST & SHOULDER', 2, 6, true, 22.5, 'kg', 90, '1-2 RIR', 8.5),
                            mkEx('EX_M3_3_1_0_2', 'LAT PULLDOWN (WIDE)', 'LAT', 3, 8, true, 30, 'kg', 90, '1-2 RIR', 8.5),
                            mkEx('EX_M3_3_1_0_3', 'SA BENT OVER ROW', 'MID BACK & TRAPS', 3, 10, true, 15, 'kg', 90, '1-2 RIR', 8.5),
                            mkEx('EX_M3_3_1_0_4', 'CABLE REAR DELT FLYES', 'REAR DELT', 2, 10, true, 12, 'kg', 60, '1-2 RIR', 8.5)
                        ]
                    },
                    {
                        id: 'S_M3_3_2_0', dayOrder: 3, dayShort: 'Wed (23/12)', dateLabel: 'Wed, 23/12 • Block 2 • Week 4',
                        title: 'LOWER / GLUTE FOCUS', focus: 'Block 2 • Hypertrophy Peak • 1–2 RIR', cardio: '10-min post-workout stretching', cardioDone: false,
                        exercises: [
                            mkEx('EX_M3_3_2_0_0', 'HIP THRUST', 'GLUTE', 2, 6, true, 135, 'kg', 90, 'Keep 2 sets, 1-2 RIR', 8.5),
                            mkEx('EX_M3_3_2_0_1', 'CABLE GLUTE KICKBACK', 'UPPER GLUTE', 4, 10, true, 30, 'kg', 60, '1-2 RIR', 8.5),
                            mkEx('EX_M3_3_2_0_2', 'HIP ABDUCTION', 'UPPER GLUTE', 4, 10, true, 36, 'kg', 60, '1-2 RIR', 8.5),
                            mkEx('EX_M3_3_2_0_3', 'BENCH LEG RAISES', 'ABS & HIP FLEXOR', 2, 12, true, 0, 'BW', 60, '1-2 RIR', 8.5)
                        ]
                    },
                    {
                        id: 'S_M3_3_3_0', dayOrder: 4, dayShort: 'Thu (24/12)', dateLabel: 'Thu, 24/12 • Block 2 • Week 4',
                        title: 'UPPER', focus: 'Block 2 • Hypertrophy Peak • 1–2 RIR', cardio: '10-min light walk', cardioDone: false,
                        exercises: [
                            mkEx('EX_M3_3_3_0_0', 'CHINUP', 'LAT', 3, 4, true, 51, 'kg', 120, '1-2 RIR', 8.5),
                            mkEx('EX_M3_3_3_0_1', 'INCLINE DB PRESS', 'CHEST & SHOULDER', 2, 8, true, 8, 'kg', 90, '1-2 RIR', 8.5),
                            mkEx('EX_M3_3_3_0_2', 'SA LAT PULLDOWN', 'LAT', 3, 8, true, 30, 'kg', 90, '1-2 RIR', 8.5),
                            mkEx('EX_M3_3_3_0_3', 'T BAR ROW', 'MID BACK & TRAPS', 4, 8, true, 15, 'kg', 90, '1-2 RIR', 8.5),
                            mkEx('EX_M3_3_3_0_4', 'CABLE PULLOVER', 'LAT', 3, 8, true, 24, 'kg', 60, '1-2 RIR', 8.5)
                        ]
                    },
                    {
                        id: 'S_M3_3_4_0', dayOrder: 5, dayShort: 'Fri (25/12)', dateLabel: 'Fri, 25/12 • Block 2 • Week 4',
                        title: 'HYPERTROPHY (LOWER)', focus: 'Block 2 • Hypertrophy Peak • 1–2 RIR', cardio: '10-min post-workout stretching', cardioDone: false,
                        exercises: [
                            mkEx('EX_M3_3_4_0_0', 'LEG PRESS', 'QUADS', 2, 8, true, 140, 'kg', 90, '1-2 RIR', 8.5),
                            mkEx('EX_M3_3_4_0_1', 'RDL (BARBELL)', 'GLUTE & HAMS', 4, 8, true, 65, 'kg', 90, '1-2 RIR', 8.5),
                            mkEx('EX_M3_3_4_0_2', 'HIP EXTENSION', 'GLUTE', 4, 10, true, 35, 'kg', 60, '1-2 RIR', 8.5)
                        ]
                    }
                ]
            }
        ]
    };
}

function defaultAnchorsForNewClient() {
    return {
        'DEADLIFT': { anchor: 60, latest: 60, peak: 60, tests: 0 },
        'HIP THRUST': { anchor: 80, latest: 80, peak: 80, tests: 0 },
        'SQUAT': { anchor: 50, latest: 50, peak: 50, tests: 0 },
        'BENCH PRESS': { anchor: 30, latest: 30, peak: 30, tests: 0 }
    };
}

function buildBlankProgramState(opts) {
    const o = opts || {};
    const sessionsPerWeek = Math.min(6, Math.max(1, parseInt(o.sessionsPerWeek, 10) || 3));
    const weekCount = Math.min(12, Math.max(1, parseInt(o.weekCount, 10) || 4));
    const dayPatterns = { 1: [1], 2: [1, 4], 3: [1, 3, 5], 4: [1, 2, 4, 5], 5: [1, 2, 3, 4, 5], 6: [1, 2, 3, 4, 5, 6] };
    const dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const stamp = Date.now().toString(36);
    const weeks = [];
    for (let w = 1; w <= weekCount; w++) {
        weeks.push({
            id: `W_${stamp}_${w}`,
            blockName: 'Block 1',
            weekNumber: w,
            label: `Week ${w}`,
            sessions: dayPatterns[sessionsPerWeek].map((d, i) => ({
                id: `S_${stamp}_${w}_${i}`,
                dayOrder: d,
                dayShort: dayNames[d - 1],
                dateLabel: `${dayNames[d - 1]} • Week ${w}`,
                title: `SESSION ${i + 1}`,
                focus: 'Program in progress',
                cardio: '',
                cardioDone: false,
                isBlankSession: true,
                exercises: []
            }))
        });
    }
    return {
        activeTab: 'TRAINEE',
        selectedWeekId: weeks[0].id,
        selectedDayIndex: 0,
        selectedChartLift: 'DEADLIFT',
        updatedAtMs: 0,
        anchors: defaultAnchorsForNewClient(),
        e1rmHistory: [],
        weeks: weeks
    };
}

function cloneProgramForNewClient(sourceWeeks) {
    const weeks = JSON.parse(JSON.stringify(sourceWeeks || []));
    const stamp = Date.now().toString(36);
    weeks.forEach((w, wIdx) => {
        w.id = `${w.id || 'W_' + wIdx}_${stamp}`;
        w.sessions = (w.sessions || []).filter(s => !s.isCustomSaturday);
        w.sessions.forEach(s => {
            s.cardioDone = false;
            s.exercises = (s.exercises || []).filter(ex => !ex.addedByMi);
            s.exercises.forEach(ex => {
                ex.traineeNote = '';
                ex.logs = (ex.logs || []).map((l, idx) => Object.assign({}, l, { set: idx + 1, done: false }));
            });
            if (s.exercises.length === 0) s.isBlankSession = true;
        });
    });
    return weeks.filter(w => w.sessions.length > 0);
}

export {
  RPE_MATRIX,
  EXERCISE_LIBRARY,
  PHANTOM_MUSCLE_NAMES,
  DEFAULT_E1RM_HISTORY,
  makeLogs,
  mkEx,
  buildDefaultState,
  defaultAnchorsForNewClient,
  buildBlankProgramState,
  cloneProgramForNewClient
};
