// Global Error Handler removed for better console debugging
console.log("Reactor Simulator Script v38 Loading...");

document.addEventListener('DOMContentLoaded', () => {
    console.log("Reactor Simulator DOM Content Loaded (v38)");
    // --- Constants ---
    const INIT_X_MIN = -330;
    const INIT_X_MAX = 30;

    // --- State Variables ---
    let isRunning = false;
    let requestID;
    let lastTime = 0;
    let lastChartTime = 0;

    let t = 0;
    let n = 1e-6; // Relative 출력 (Source Range)
    let powerChart, rhoChart, sourceChart, detectorChart, flowChart, tempChart, tempCoolantChart; // Charts declared here to avoid TDZ
    let precursorGroups = []; // Array of 6 precursor concentrations
    let currentRhoPCM = 0.0;
    let scramTriggered = false;
    let scramCause = ""; // "manual" or "auto"
    let currentPOV = 'operator'; // 'omniscient' or 'operator'
    let ddrcsConfig = { samplingWindow: 1.0 };
    let signalHistoryBuffer = []; // { t, s }
    let fuelTemperature = 20.0; // Fuel Temperature (Tf)
    let moderatorTemperature = 20.0; // Moderator Temperature (Tm)
    let coolantTemperature = 20.0; // Coolant Temperature (Tc)
    let inletTemperature = 20.0; // Coolant Inlet Temperature (Tin)
    let outletTemperature = 20.0; // Coolant Outlet Temperature (Tout)
    let reflectorTemperature = 20.0; // Reflector Temperature (Tr)
    let environmentTemperature = 20.0;
    const environmentTempData = []; // Added missing declaration
    let fluidTemps = { Tf: 20.0, Tm: 20.0, Tc: 20.0, Tr: 20.0, Te: 20.0 };

    // --- Data Export Logic ---
    const exportModal = document.getElementById('exportModal');
    const exportTextarea = document.getElementById('exportTextarea');
    const exportTitle = document.getElementById('exportTitle');
    const exportSubtitle = document.getElementById('exportSubtitle');
    const downloadExportBtn = document.getElementById('downloadExportBtn');
    const copyExportBtn = document.getElementById('copyExportBtn');
    const closeExportModal = document.getElementById('closeExportModal');

    function openExportModal(type) {
        if (!exportModal || !exportTextarea) return;
        
        let csvContent = "";
        let filename = "";
        let title = "";
        let subtitle = "";
        
        let targetChart = null;
        if (type === 'power') targetChart = powerChart;
        else if (type === 'rho') targetChart = rhoChart;
        else if (type === 'source') targetChart = sourceChart;
        else if (type === 'detector') targetChart = detectorChart;
        else if (type === 'flow') targetChart = flowChart;
        else if (type === 'temp') {
            const chartSelect = document.getElementById('topLeftChartSelect');
            targetChart = (chartSelect && chartSelect.value === 'coolTemp') ? tempCoolantChart : tempChart;
        }

        if (!targetChart) return;

        // Configuration mapping
        const typeMap = {
            'power': { title: "Export Power Data", fn: "power_data" },
            'rho': { title: "Export Reactivity Data", fn: "reactivity_data" },
            'source': { title: "Export Source Data", fn: "source_data" },
            'detector': { title: "Export Detector Data", fn: "detector_data" },
            'temp': { title: "Export Temperature Data", fn: "temp_data" },
            'flow': { title: "Export Flow Data", fn: "flow_data" }
        };

        const config = typeMap[type];
        title = config.title;
        filename = `${config.fn}_${new Date().getTime()}.csv`;

        let sourceDataArrays = [];

        // Determine raw arrays instead of sliced chart data for full history export
        if (type === 'power') {
            if (!targetChart.data.datasets[0].hidden) {
                sourceDataArrays.push({ label: targetChart.data.datasets[0].label, data: (currentPOV === 'operator') ? derivedPowerData : nData });
            }
            if (!targetChart.data.datasets[1].hidden) {
                sourceDataArrays.push({ label: targetChart.data.datasets[1].label, data: derivedThermalPowerData });
            }
        } else if (type === 'rho' && !targetChart.data.datasets[0].hidden) {
            sourceDataArrays.push({ label: targetChart.data.datasets[0].label, data: (currentPOV === 'operator') ? derivedRhoData : rhoData });
        } else if (type === 'source' && !targetChart.data.datasets[0].hidden) {
            sourceDataArrays.push({ label: targetChart.data.datasets[0].label, data: sourceData });
        } else if (type === 'detector') {
            detectors.forEach(d => {
                if (d.data && d.data.length > 0) {
                    sourceDataArrays.push({ label: d.name, data: d.data });
                }
            });
        } else if (type === 'temp') {
            const tempMap = [fuelTempData, modTempData, coolInTempData, coolTempData, coolOutTempData, reflectorTempData, environmentTempData];
            targetChart.data.datasets.forEach((ds, i) => {
                if (!ds.hidden) sourceDataArrays.push({ label: ds.label, data: tempMap[i] });
            });
        } else if (type === 'flow' && !targetChart.data.datasets[0].hidden) {
            sourceDataArrays.push({ label: targetChart.data.datasets[0].label, data: typeof flowData !== 'undefined' ? flowData : [] });
        }
        
        if (sourceDataArrays.length === 0) {
            exportTextarea.value = "No visible data to export.";
            exportTitle.textContent = title;
            exportSubtitle.textContent = "Please enable at least one dataset in the chart.";
            exportModal.style.display = 'block';
            return;
        }

        // 2. Generate CSV
        const pad = (s, w) => s.toString().padEnd(w, ' ');

        // Header
        let headerCells = ["Time [s]"];
        sourceDataArrays.forEach(ds => {
            let label = ds.label;
            if (type === 'rho') {
                const base = label.replace(/ \[\$\]| \(.+\)/g, "");
                headerCells.push(`${base} [$]`, `${base} [pcm]`);
            } else {
                let baseLabel = label.replace(/ \[[^\]]+\]| \([^)]+\)/g, "").trim();
                if (type === 'detector') baseLabel += " [%]";
                else if (type === 'power') baseLabel += " [W]";
                else if (type === 'source') baseLabel += " [n/s]";
                else if (type === 'temp') baseLabel += " [C]";
                else if (type === 'flow') baseLabel += " [kg/s]";
                headerCells.push(baseLabel);
            }
        });
        
        const colWidths = headerCells.map(h => Math.max(h.length, 12));
        colWidths[0] = 10;

        csvContent = headerCells.map((h, j) => pad(h, colWidths[j])).join(", ") + "\n";
        
        // Data
        const refData = sourceDataArrays[0].data;
        const rowCount = refData.length;
        const totalBeta = (typeof delayedNeutronGroups !== 'undefined') ? delayedNeutronGroups.reduce((s, g) => s + g.beta, 0) : 0.0065;
        
        for (let i = 0; i < rowCount; i++) {
            let rowCells = [];
            const tStr = refData[i] ? refData[i].x.toFixed(3) : "";
            rowCells.push(pad(tStr, colWidths[0]));
            
            let colIdx = 1;
            sourceDataArrays.forEach(ds => {
                const point = ds.data[i];
                if (point && !isNaN(point.y)) {
                    if (type === 'rho') {
                        rowCells.push(pad(point.y.toExponential(4), colWidths[colIdx++]));
                        const pcmVal = point.y * totalBeta * 100000;
                        rowCells.push(pad(pcmVal.toExponential(4), colWidths[colIdx++]));
                    } else {
                        rowCells.push(pad(point.y.toExponential(4), colWidths[colIdx++]));
                    }
                } else {
                    rowCells.push(pad("", colWidths[colIdx++]));
                    if (type === 'rho') rowCells.push(pad("", colWidths[colIdx++]));
                }
            });
            csvContent += rowCells.join(", ") + "\n";
        }

        subtitle = `Exporting ${rowCount} rows of visible data channels. (Tabular CSV)`;
        
        // UI Update
        exportTitle.textContent = title;
        exportSubtitle.textContent = subtitle;
        exportTextarea.value = csvContent;
        exportModal.style.display = 'block';

        // Setup actions
        downloadExportBtn.onclick = () => {
            const blob = new Blob([csvContent], { type: 'text/csv' });
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.setAttribute('hidden', '');
            a.setAttribute('href', url);
            a.setAttribute('download', filename);
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
        };

        copyExportBtn.onclick = () => {
            exportTextarea.select();
            document.execCommand('copy');
            const originalText = copyExportBtn.textContent;
            copyExportBtn.textContent = "Copied!";
            setTimeout(() => { copyExportBtn.textContent = originalText; }, 2000);
        };
    }

    if (closeExportModal) {
        closeExportModal.onclick = () => { exportModal.style.display = 'none'; };
    }
    
    window.addEventListener('click', (e) => {
        if (e.target === exportModal) exportModal.style.display = 'none';
    });

    // Add listeners to individual chart download buttons
    ['power', 'rho', 'source', 'detector', 'temp', 'flow'].forEach(type => {
        const btn = document.getElementById(`${type}Download`);
        if (btn) {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                openExportModal(type);
            });
        }
    });

    let currentMassFlowRate = 0.0; // Dynamic mass flow rate for coolant
    let targetMassFlowRate = 0.0; // User-set target mass flow rate
    let isPumpOn = false; // Coolant pump power toggle state
    let massFlowRampRate = 0.5; // Default ramp rate (kg/s per second)
    let currentAlpha = 1.0; // Flow-dependent weighting factor alpha
    let coolantFlowRepeatInterval = null; // For auto-repeat buttons
    let coolantTinRepeatInterval = null; // For auto-repeat Tin buttons
    let thermalConfig = null; // Store T-H config
    let timeAccumulator = 0; // Persistent for physics stepping
    let thermalAccumulator = 0; // For thermal-hydraulics stepping
    let lastSamplePhysicsTime = 0; // For DDRCS sampling

    // --- DDRCS State ---
    let latestDDRCSSample = null; // Shared state for UI sync

    // --- Resize Handler for Needle Sync ---
    window.addEventListener('resize', () => {
        try {
            if (typeof powerChart !== 'undefined' && powerChart) powerChart.resize();
            if (typeof rhoChart !== 'undefined' && rhoChart) rhoChart.resize();
            if (typeof sourceChart !== 'undefined' && sourceChart) sourceChart.resize();
            if (typeof detectorChart !== 'undefined' && detectorChart) detectorChart.resize();
            if (typeof tempChart !== 'undefined' && tempChart) tempChart.resize();
            if (typeof tempCoolantChart !== 'undefined' && tempCoolantChart) tempCoolantChart.resize();
            if (typeof updateNeedle === 'function') requestAnimationFrame(() => updateNeedle());
        } catch (e) {
            console.warn("Resize Sync Deferred:", e.message);
        }
    });

    // Physics Parameters
    let neutronGenerationTime;
    let delayedNeutronGroups = []; // Stores {beta, lambda} for 6 groups
    const DEFAULT_6_GROUPS = [
        { "beta": 0.000215, "lambda": 0.0124 },
        { "beta": 0.001424, "lambda": 0.0305 },
        { "beta": 0.001274, "lambda": 0.111 },
        { "beta": 0.002568, "lambda": 0.301 },
        { "beta": 0.000748, "lambda": 1.14 },
        { "beta": 0.000273, "lambda": 3.01 }
    ];
    let nominalPower, tripSetpoints, S;
    let currentPowerRate = 0; // Ground truth [%/s]
    let currentPeriod = Infinity; // Ground truth [s]
    let measuredPowerRate = 0; // Measured via DDRCS [%/s]
    let measuredPeriod = Infinity; // Measured via DDRCS [s]

    // Chart Scale Levels
    let detectorScaleLevel = 6;
    let sourceScaleLevel = 2;
    let powerScaleLevel = 4;
    let rhoScaleLevel = 0;
    let tempScaleLevel = 3; // Max zoom out is 0, Max zoom in is 3. Start fully zoomed in (3).
    let flowScaleLevel = 4;


    // Control Rod System
    let excessRho = 0;
    let vMin = 0, vMax = 0;
    let powerBaseMax = 150;
    let sourceBaseMax = 1e-6;
    let detectorBaseMax = 150;
    let controlRods = []; // Unified array for all rods
    let selectedRodIndex = 0;
    let currentCrdmLocation = 'top'; // Global reactor-level direction ('top' or 'bottom')
    let currentRodStep = 0.1;

    // Alarm State
    let tripAlarmInterval = null;
    let alarmAudioCtx = null; // % 선택 (0.1, 0.01)

    // Chart Data Buffers
    let maxDataPoints = 36000; // 1 hour memory limit at 10Hz
    const nData = [];
    const derivedPowerData = [];
    const rhoData = [];
    const derivedRhoData = [];
    const derivedThermalPowerData = [];
    const sourceData = [];
    const detectorData3 = [];
    const flowData = [];
    // detectorData3 is used for the single detector chart.
    const fuelTempData = [];
    const modTempData = [];
    const coolTempData = [];
    const coolOutTempData = [];
    const coolInTempData = [];
    const reflectorTempData = [];

    // Detectors array (needed for config loading and state tracking)
    const detectors = [];
    let primaryDetector = null; // Decoupled calculation source
    let lastDerivedRhoPCM = 0; // Cached for chart sync
    // Calibration handled via input element directly

    // --- Chart Initialization ---
    const commonOptions = {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        interaction: { mode: 'nearest', intersect: false },
        plugins: {
            legend: { display: false },
            title: { display: false }
        },
        layout: { padding: { left: 0 } },
        scales: {
            x: {
                type: 'linear',
                grid: { color: 'rgba(148, 163, 184, 0.1)' },
                ticks: {
                    color: '#94a3b8',
                    display: true,
                    maxRotation: 0,
                    autoSkip: false,
                    callback: function (value) {
                        if (value <= this.chart.scales.x.min + 0.1) return '';
                        return this.getLabelForValue(value);
                    }
                },
                afterBuildTicks: function (scale) {
                    const ticks = [];
                    const minStep = Math.floor(scale.min / 60) * 60;
                    const maxStep = Math.floor(scale.max / 60) * 60;
                    for (let v = minStep; v <= maxStep; v += 60) {
                        if (v < scale.min - 1 || v > scale.max + 1) continue;
                        ticks.push({ value: v });
                    }
                    scale.ticks = ticks;
                },
                min: INIT_X_MIN,
                max: INIT_X_MAX
            },
            y: {
                type: 'linear',
                grid: { color: 'rgba(148, 163, 184, 0.1)' },
                ticks: { color: '#94a3b8' },
                afterFit: function (scaleInstance) {
                    scaleInstance.width = 70; // Fixed width for Y-axis
                }
            }
        }
    };


    powerChart = new Chart(document.getElementById('powerChart').getContext('2d'), {
        type: 'line',
        data: {
            datasets: [
                {
                    label: 'Nuclear Power',
                    data: (currentPOV === 'operator') ? derivedPowerData : nData,
                    borderColor: '#f97316', // Orange
                    backgroundColor: 'rgba(249, 115, 22, 0.1)',
                    borderWidth: 2,
                    pointRadius: 0,
                    tension: 0.1,
                    fill: false
                },
                {
                    label: 'Thermal Power',
                    data: derivedThermalPowerData,
                    borderColor: '#ef4444', // Red
                    backgroundColor: 'rgba(239, 68, 68, 0.1)',
                    borderWidth: 2,
                    pointRadius: 0,
                    tension: 0.1,
                    fill: false,
                    hidden: true // Hidden by default, shown conditionally
                }
            ]
        },
        options: {
            ...commonOptions,
            plugins: {
                ...commonOptions.plugins,
                title: { display: true, text: 'Reactor Power', color: '#f97316' },
                legend: { display: false } // Disabled native legend for custom HTML one inside chart
            },
            scales: {
                ...commonOptions.scales,
                y: {
                    ...commonOptions.scales.y,
                    title: { display: true, text: 'Power [W]', color: '#f97316' },
                    type: 'linear',
                    min: 0,
                    ticks: {
                        ...commonOptions.scales.y.ticks,
                        color: '#f97316',
                        callback: function (value) { return value.toExponential(1); }
                    }
                }
            }
        },
        plugins: [{
            id: 'powerLegendHtmlInside',
            afterUpdate(chart, args, options) {
                const container = document.getElementById('powerChartWrapper');
                if (!container) return;

                // Only show legend in operator view
                if (currentPOV !== 'operator') {
                    const existingLegend = document.getElementById('powerLegendHtml');
                    if (existingLegend) existingLegend.style.display = 'none';
                    return;
                }

                let legendDiv = document.getElementById('powerLegendHtml');
                if (!legendDiv) {
                    legendDiv = document.createElement('div');
                    legendDiv.id = 'powerLegendHtml';
                    legendDiv.style.position = 'absolute';
                    legendDiv.style.top = '50px'; // Same as Temp Chart
                    legendDiv.style.left = '85px'; // Same as Temp Chart
                    legendDiv.style.backgroundColor = 'rgba(15, 23, 42, 0.7)';
                    legendDiv.style.border = '1px solid rgba(148, 163, 184, 0.2)';
                    legendDiv.style.borderRadius = '4px';
                    legendDiv.style.padding = '2px 8px';
                    legendDiv.style.fontSize = '12px';
                    legendDiv.style.fontFamily = "'Inter', sans-serif";
                    legendDiv.style.color = '#94a3b8';
                    legendDiv.style.pointerEvents = 'none'; // Allow clicking through to chart
                    legendDiv.style.display = 'flex';
                    legendDiv.style.flexDirection = 'row'; // Horizontal layout
                    legendDiv.style.gap = '10px';
                    container.appendChild(legendDiv);
                }

                legendDiv.style.display = 'flex'; // Ensure it's visible when in operator view
                legendDiv.innerHTML = '';

                chart.data.datasets.forEach((dataset, i) => {
                    // Skip hidden datasets
                    if (dataset.hidden) return;

                    const item = document.createElement('div');
                    item.style.display = 'flex';
                    item.style.alignItems = 'center';
                    item.style.gap = '4px';

                    const line = document.createElement('div');
                    line.style.width = '12px';
                    line.style.height = '2px';
                    line.style.backgroundColor = dataset.borderColor;

                    const text = document.createElement('span');
                    text.textContent = dataset.label;

                    item.appendChild(line);
                    item.appendChild(text);
                    legendDiv.appendChild(item);
                });
            }
        }]
    });


    sourceChart = new Chart(document.getElementById('sourceChart').getContext('2d'), {
        type: 'line',
        data: {
            datasets: [{
                label: 'Total Source [ n / s ]',
                data: sourceData,
                borderColor: '#22d3ee', // Cyan (was Light Gray)
                backgroundColor: 'rgba(34, 211, 238, 0.1)',
                borderWidth: 2,
                pointRadius: 0,
                tension: 0.1,
                fill: true
            }]
        },
        options: {
            ...commonOptions,
            plugins: { ...commonOptions.plugins, title: { display: true, text: ' ', color: 'transparent' } }, // Use transparent title for spacing consistency
            scales: {
                ...commonOptions.scales,
                y: {
                    ...commonOptions.scales.y,
                    title: { display: true, text: 'Source [ n / s ]', color: '#22d3ee' },
                    type: 'linear',
                    min: 0,
                    ticks: {
                        color: '#22d3ee',
                        callback: function (value) { return value.toExponential(1); }
                    }
                }
            }
        }
    });


    rhoChart = new Chart(document.getElementById('rhoChart').getContext('2d'), {
        type: 'line',
        data: {
            datasets: [{
                label: 'Reactivity [$]',
                data: (currentPOV === 'operator') ? derivedRhoData : rhoData,
                borderColor: '#e879f9', // Magenta (was Gold)
                backgroundColor: 'rgba(232, 121, 249, 0.1)',
                borderWidth: 2,
                pointRadius: 0,
                tension: 0.1,
                fill: false // Removed area fill for reactivity chart
            }]
        },
        options: {
            ...commonOptions,
            plugins: { ...commonOptions.plugins, title: { display: true, text: (currentPOV === 'operator') ? 'DDRCS Reactivity' : 'Reactivity', color: '#e879f9' } },
            scales: {
                ...commonOptions.scales,
                y: {
                    ...commonOptions.scales.y,
                    title: { display: true, text: 'Reactivity [$]', color: '#e879f9' },
                    // min and max will be set dynamically in loadReactorConfig
                    ticks: { color: '#e879f9' }
                }
            }
        }
    });



    detectorChart = new Chart(document.getElementById('detectorChart').getContext('2d'), {
        type: 'line',
        data: {
            datasets: [{
                label: 'Signal',
                data: detectorData3,
                borderColor: '#fbbf24', // Gold (was Magenta)
                backgroundColor: 'rgba(251, 191, 36, 0.1)',
                borderWidth: 2,
                pointRadius: 0,
                tension: 0.1,
                fill: false
            }]
        },
        options: {
            ...commonOptions,
            plugins: { ...commonOptions.plugins, title: { display: true, text: ' ', color: 'transparent' } },
            scales: {
                ...commonOptions.scales,
                y: {
                    ...commonOptions.scales.y,
                    title: { display: true, text: 'Signal [%]', color: '#fbbf24' },
                    type: 'linear', // User requested Linear Scale
                    min: 0,
                    ticks: {
                        color: '#fbbf24',
                        callback: function (value) { return value.toFixed(2); }
                    }
                }
            }
        }
    });


    flowChart = new Chart(document.getElementById('flowChart').getContext('2d'), {
        type: 'line',
        data: {
            datasets: [{
                label: 'Mass Flow Rate',
                data: flowData,
                borderColor: '#0d9488',
                backgroundColor: 'rgba(13, 148, 136, 0.1)',
                borderWidth: 2,
                pointRadius: 0,
                tension: 0.1,
                fill: false
            }]
        },
        options: {
            ...commonOptions,
            plugins: { ...commonOptions.plugins, title: { display: true, text: ' ', color: 'transparent', font: { size: 14, weight: 'bold' } } },
            scales: {
                ...commonOptions.scales,
                y: {
                    ...commonOptions.scales.y,
                    title: { display: true, text: 'Flow Rate [kg/s]', color: '#0d9488' },
                    type: 'linear',
                    min: 0,
                    ticks: {
                        color: '#0d9488',
                        callback: function (value) { return value.toFixed(2); }
                    }
                }
            }
        }
    });

    tempChart = new Chart(document.getElementById('tempChart').getContext('2d'), {
        type: 'line',
        data: {
            datasets: [
                { label: 'T_f', data: fuelTempData, borderColor: '#2563eb', borderWidth: 2, pointRadius: 0, tension: 0.1, fill: false, order: 1 },
                { label: 'T_m', data: modTempData, borderColor: '#0d9488', borderWidth: 2, pointRadius: 0, tension: 0.1, fill: false, order: 2 },
                { label: 'T_in', data: coolInTempData, borderColor: '#0d9488', borderWidth: 2, pointRadius: 0, tension: 0.1, fill: false, order: 3 },
                { label: 'T_c', data: coolTempData, borderColor: '#86efac', borderWidth: 2, pointRadius: 0, tension: 0.1, fill: false, order: 4 },
                { label: 'T_out', data: coolOutTempData, borderColor: '#38bdf8', borderWidth: 2, pointRadius: 0, tension: 0.1, fill: false, order: 5 },
                { label: 'T_r', data: reflectorTempData, borderColor: '#38bdf8', borderWidth: 2, pointRadius: 0, tension: 0.1, fill: false, order: 6 },
                { label: 'T_e', data: environmentTempData, borderColor: '#9333ea', borderWidth: 2, pointRadius: 0, tension: 0.1, fill: false, order: 7 }
            ]
        },
        options: {
            ...commonOptions,
            plugins: {
                ...commonOptions.plugins,
                title: { display: true, text: ' ', color: 'transparent', font: { size: 14, weight: 'bold' } },
                legend: { display: false }
            },
            scales: {
                ...commonOptions.scales,
                y: {
                    ...commonOptions.scales.y,
                    title: { display: true, text: 'Temp [°C]', color: '#4f46e5' },
                    type: 'linear', min: 0,
                    ticks: { color: '#4f46e5', callback: function (value) { return Math.round(value); } }
                }
            }
        },
        plugins: [{
            id: 'htmlLegendInside',
            afterUpdate(chart, args, options) {
                const container = chart.canvas.parentElement;
                if (!container) return;
                let legendDiv = container.querySelector('.temp-legend-html');
                if (!legendDiv) {
                    legendDiv = document.createElement('div');
                    legendDiv.className = 'temp-legend-html';
                    legendDiv.style.position = 'absolute';
                    legendDiv.style.top = '35px'; legendDiv.style.left = '85px';
                    legendDiv.style.backgroundColor = 'rgba(15, 23, 42, 0.7)';
                    legendDiv.style.border = '1px solid rgba(148, 163, 184, 0.2)';
                    legendDiv.style.borderRadius = '4px';
                    legendDiv.style.padding = '2px 8px';
                    legendDiv.style.fontSize = '12px';
                    legendDiv.style.fontFamily = "'Inter', sans-serif";
                    legendDiv.style.color = '#94a3b8';
                    legendDiv.style.pointerEvents = 'none';
                    legendDiv.style.display = 'flex';
                    legendDiv.style.flexDirection = 'row';
                    legendDiv.style.gap = '10px';
                    legendDiv.style.zIndex = '30';
                    container.appendChild(legendDiv);
                }
                legendDiv.innerHTML = '';
                chart.data.datasets.forEach((dataset, i) => {
                    if (dataset.hidden) return;
                    const item = document.createElement('div');
                    item.style.display = 'flex'; item.style.alignItems = 'center'; item.style.gap = '4px';
                    const line = document.createElement('div');
                    line.style.width = '12px'; line.style.height = '2px'; line.style.backgroundColor = dataset.borderColor;
                    const text = document.createElement('span'); 
                    text.innerHTML = dataset.label.replace(/_(.+)/, '<sub>$1</sub>');
                    item.appendChild(line); item.appendChild(text);
                    legendDiv.appendChild(item);
                });
            }
        }]
    });


    tempCoolantChart = new Chart(document.getElementById('tempCoolantChart').getContext('2d'), {
        type: 'line',
        data: {
            datasets: [
                { label: 'T_in', data: coolInTempData, borderColor: '#0d9488', borderWidth: 2, pointRadius: 0, tension: 0.1, fill: false, order: 1 },
                { label: 'T_c', data: coolTempData, borderColor: '#86efac', borderWidth: 2, pointRadius: 0, tension: 0.1, fill: false, order: 2 },
                { label: 'T_out', data: coolOutTempData, borderColor: '#38bdf8', borderWidth: 2, pointRadius: 0, tension: 0.1, fill: false, order: 3 }
            ]
        },
        options: {
            ...commonOptions,
            plugins: {
                ...commonOptions.plugins,
                title: { display: true, text: ' ', color: 'transparent', font: { size: 14, weight: 'bold' } },
                legend: { display: false }
            },
            scales: {
                ...commonOptions.scales,
                y: {
                    ...commonOptions.scales.y,
                    title: { display: true, text: 'Temp [°C]', color: '#0d9488' },
                    type: 'linear', min: 0,
                    ticks: { color: '#0d9488', callback: function (value) { return Math.round(value); } }
                }
            }
        },
        plugins: [{
            id: 'htmlLegendInsideSecondary',
            afterUpdate(chart, args, options) {
                const container = chart.canvas.parentElement;
                if (!container) return;
                let legendDiv = container.querySelector('.temp-legend-html');
                if (!legendDiv) {
                    legendDiv = document.createElement('div');
                    legendDiv.className = 'temp-legend-html';
                    legendDiv.style.position = 'absolute';
                    legendDiv.style.top = '35px'; legendDiv.style.left = '85px';
                    legendDiv.style.backgroundColor = 'rgba(15, 23, 42, 0.7)';
                    legendDiv.style.border = '1px solid rgba(148, 163, 184, 0.2)';
                    legendDiv.style.borderRadius = '4px';
                    legendDiv.style.padding = '2px 8px';
                    legendDiv.style.fontSize = '12px';
                    legendDiv.style.fontFamily = "'Inter', sans-serif";
                    legendDiv.style.color = '#94a3b8';
                    legendDiv.style.pointerEvents = 'none';
                    legendDiv.style.display = 'flex';
                    legendDiv.style.flexDirection = 'row';
                    legendDiv.style.gap = '10px';
                    legendDiv.style.zIndex = '30';
                    container.appendChild(legendDiv);
                }
                legendDiv.innerHTML = '';
                chart.data.datasets.forEach((dataset, i) => {
                    if (dataset.hidden) return;
                    const item = document.createElement('div');
                    item.style.display = 'flex'; item.style.alignItems = 'center'; item.style.gap = '4px';
                    const line = document.createElement('div');
                    line.style.width = '12px'; line.style.height = '2px'; line.style.backgroundColor = dataset.borderColor;
                    const text = document.createElement('span'); 
                    text.innerHTML = dataset.label.replace(/_(.+)/, '<sub>$1</sub>');
                    item.appendChild(line); item.appendChild(text);
                    legendDiv.appendChild(item);
                });
            }
        }]
    });

    // Chart Selection Logic
    const chartSelect = document.getElementById('topLeftChartSelect');
    const sourceContainer = document.getElementById('sourceChartContainer');
    const tempContainer = document.getElementById('tempChartContainer');

    function updateChartVisibility(value) {
        const chart1Wrapper = document.getElementById('tempChart1Wrapper');
        const chart2Wrapper = document.getElementById('tempChart2Wrapper');
        
        // Theme Colors: Tf (Blue #2563eb) for Component, Tin (Green #0d9488) for Coolant
        const themeColor = (value === 'coolTemp') ? '#0d9488' : '#2563eb';
        const themeBorder = (value === 'coolTemp') ? 'rgba(13, 148, 136, 0.4)' : 'rgba(37, 99, 235, 0.4)';
        const bgAlpha = (value === 'coolTemp') ? 'rgba(13, 148, 136, 0.15)' : 'rgba(37, 99, 235, 0.15)';

        if (value === 'source') {
            sourceContainer.style.display = 'block';
            tempContainer.style.display = 'none';
            chartSelect.style.color = '#22d3ee';
            chartSelect.style.borderColor = 'rgba(34, 211, 238, 0.4)';
            if (sourceChart) sourceChart.resize();
        } else {
            sourceContainer.style.display = 'none';
            tempContainer.style.display = 'flex';
            chartSelect.style.color = themeColor;
            chartSelect.style.borderColor = themeBorder;

            const upBtn = document.getElementById('tempScaleUp');
            const downBtn = document.getElementById('tempScaleDown');
            if (upBtn && downBtn) {
                upBtn.style.color = themeColor;
                upBtn.style.borderColor = themeBorder;
                upBtn.style.background = bgAlpha;
                downBtn.style.color = themeColor;
                downBtn.style.borderColor = themeBorder;
                downBtn.style.background = bgAlpha;
            }

            if (value === 'compTemp' || value === 'temperature') {
                if (chart1Wrapper) chart1Wrapper.style.display = 'block';
                if (chart2Wrapper) chart2Wrapper.style.display = 'none';
                if (tempChart) {
                    tempChart.options.scales.y.title.color = themeColor;
                    tempChart.options.scales.y.ticks.color = themeColor;
                    const config = thermalConfig || {};
                    const hasMod = config.moderator && config.moderator.mass > 0.001;
                    const hasRef = config.reflector && config.reflector.mass > 0.001;
                    const hasEnv = config.environment && config.environment.mass > 0.001;
                    const hasCoolant = config.coolant && config.coolant.mass > 0.001;
                    
                    // Logic: Split Mode if hasCoolant AND (hasMod || hasRef || hasEnv). 
                    // Otherwise Merged Mode.
                    const isSplit = hasCoolant && (hasMod || hasRef || hasEnv);

                    tempChart.data.datasets.forEach(ds => {
                        const label = ds.label;
                        if (isSplit) {
                            // Split Mode: Component chart shows Tf, Tm, Tr, Te, Tc
                            if (label === 'T_f') ds.hidden = false;
                            else if (label === 'T_m') ds.hidden = !hasMod;
                            else if (label === 'T_r') ds.hidden = !hasRef;
                            else if (label === 'T_e') ds.hidden = !hasEnv;
                            else if (label === 'T_c') ds.hidden = !hasCoolant;
                            else ds.hidden = true; // Hide Tin, Tout in Split-Component View
                        } else {
                            // Merged Mode: Show EVERYTHING defined
                            if (label === 'T_f') ds.hidden = false;
                            else if (label === 'T_m') ds.hidden = !hasMod;
                            else if (label === 'T_r') ds.hidden = !hasRef;
                            else if (label === 'T_e') ds.hidden = !hasEnv;
                            else if (label === 'T_in') ds.hidden = !hasCoolant;
                            else if (label === 'T_c') ds.hidden = !hasCoolant;
                            else if (label === 'T_out') ds.hidden = !hasCoolant;
                        }
                    });
                    tempChart.update('none');
                    tempChart.resize();
                }
            } else if (value === 'coolTemp') {
                if (chart1Wrapper) chart1Wrapper.style.display = 'none';
                if (chart2Wrapper) chart2Wrapper.style.display = 'block';
                if (tempCoolantChart) {
                    tempCoolantChart.options.scales.y.title.color = themeColor;
                    tempCoolantChart.options.scales.y.ticks.color = themeColor;
                    tempCoolantChart.update('none');
                    tempCoolantChart.resize();
                }
            }
        }
        requestAnimationFrame(() => updateNeedle());
    }

    if (chartSelect && sourceContainer && tempContainer) {
        chartSelect.addEventListener('change', (e) => {
            updateChartVisibility(e.target.value);
            e.target.blur();
        });
    }

    const topRightChartSelect = document.getElementById('topRightChartSelect');
    const detectorContainer = document.getElementById('detectorChartContainer');
    const flowContainer = document.getElementById('flowChartContainer');

    function updateRightChartVisibility(value) {
        if (!topRightChartSelect || !detectorContainer || !flowContainer) return;
        const themeColor = (value === 'flow') ? '#0d9488' : '#fbbf24';
        const themeBorder = (value === 'flow') ? 'rgba(13, 148, 136, 0.4)' : 'rgba(251, 191, 36, 0.4)';

        if (value === 'detector') {
            detectorContainer.style.display = 'block';
            flowContainer.style.display = 'none';
            if (detectorChart) detectorChart.resize();
        } else {
            detectorContainer.style.display = 'none';
            flowContainer.style.display = 'block';
            if (flowChart) flowChart.resize();
        }
        topRightChartSelect.style.color = themeColor;
        topRightChartSelect.style.borderColor = themeBorder;
        if (typeof updateNeedle === 'function') updateNeedle();
    }

    if (topRightChartSelect) {
        topRightChartSelect.addEventListener('change', (e) => {
            updateRightChartVisibility(e.target.value);
            e.target.blur();
        });
        updateRightChartVisibility(topRightChartSelect.value);
    }

    // Duplicates removed.
    // calculateReactivity and renderRods are defined correctly at the bottom of the file.

    // Duplicates and orphaned code removed.

    function recalculateTotalSource() {
        let totalVal = 0; // This is the target Power (W) at -1$ reactivity
        neutronSources.forEach(src => {
            if (src.type === 'background') totalVal += src.active ? src.strength : 0;
            else totalVal += src.currentStrength || 0;
        });
        const nominalPowerEl = document.getElementById('nominalPower');
        const nominalPowerVal = nominalPowerEl ? parseFloat(nominalPowerEl.value) : 10;

        // Calibrate S (internal source density rate) such that Power = totalVal at -1$ reactivity.
        // Physics: n = S * lambda / |rho_abs|
        // At -1$ reactivity, rho_abs = -delayedNeutronFraction.
        // So: n_ref = S * neutronGenerationTime / delayedNeutronFraction -> S = n_ref * delayedNeutronFraction / neutronGenerationTime
        // n_ref = totalVal / nominalPowerVal

        // Use total beta from 6-group data
        const totalBeta = delayedNeutronGroups.reduce((sum, g) => sum + g.beta, 0);

        if (neutronGenerationTime > 0 && nominalPowerVal > 0) {
            S = (totalVal / nominalPowerVal) * totalBeta / neutronGenerationTime;
        } else {
            S = totalVal; // Fallback
        }
    }

    function initPhysics() {
        signalHistoryBuffer = [];
        // CRITICAL: Push initial t=0 sample to prevent "---" flash on start
        // We assume n is calculated later, but at start n=1.0 or based on rho. 
        // Actually n is calculated further down. So we should push AFTER n is calculated.
        const nominalPowerEl = document.getElementById('nominalPower');
        nominalPower = nominalPowerEl ? parseFloat(nominalPowerEl.value) : (nominalPower || 100);
        // tripSetpoints is loaded in loadReactorConfig

        t = 0;
        lastTime = 0;
        lastChartTime = 0;
        lastSamplePhysicsTime = 0;
        // Reset rod positions: (Removed from initPhysics to allow pre-adjustment)
        // Do NOT reset detectors.active here; it should be preserved from config/selection.

        let rhoMin = excessRho;
        controlRods.forEach(r => {
            if (r.worth < 0) rhoMin += r.worth; // Max Insertion
            // Fuel at 0 insertion contributes 0
        });

        recalculateTotalSource();
        currentRhoPCM = calculateReactivity();

        // Initial Temperature state (now including Tr and Te)
        fluidTemps = {
            Tf: fuelTemperature,
            Tm: moderatorTemperature,
            Tc: coolantTemperature,
            Tr: reflectorTemperature,
            Te: environmentTemperature
        };

        // Use total beta for base physics
        const totalBeta = delayedNeutronGroups.reduce((sum, g) => sum + g.beta, 0);

        const rhoAbs = currentRhoPCM / 100000;
        if (rhoAbs < -1e-9) n = -S * neutronGenerationTime / rhoAbs;
        else n = 1.0;

        // Always initialize 6 groups from config
        precursorGroups = delayedNeutronGroups.map(g => (g.beta / (neutronGenerationTime * g.lambda)) * n);

        updateChartScales(false); // CRITICAL: Do NOT auto-scale here, respect initial Level 0
        updateDigitalDisplays();
        updateNeedle();

        // Reset Charts - Cleared via array length = 0 below. 
        // Do NOT replace d.data with new [] or reference is lost!
        [powerChart, rhoChart, sourceChart, detectorChart].forEach(c => {
            // Just triggering update is enough if data is cleared below.
            // Actually, we do c.update('none') AFTER pushing initial data.
            // So this block is redundant and harmful.
        });

        // Initialize Data (always clear first)
        nData.length = 0; derivedPowerData.length = 0; derivedThermalPowerData.length = 0;
        rhoData.length = 0; derivedRhoData.length = 0;
        sourceData.length = 0; detectorData3.length = 0; flowData.length = 0;
        fuelTempData.length = 0; modTempData.length = 0; coolTempData.length = 0; coolOutTempData.length = 0; coolInTempData.length = 0;

        const n_init = n * nominalPower;
        const rho_init_PCM = currentRhoPCM;
        nData.push({ x: 0, y: n_init });
        derivedPowerData.push({ x: 0, y: 0 }); // Force 0 for Operator View
        derivedThermalPowerData.push({ x: 0, y: 0 });

        // Convert PCM to Dollars for Chart
        const totalBeta_init = delayedNeutronGroups.reduce((s, g) => s + g.beta, 0);
        const rho_init_Dollars = rho_init_PCM / (totalBeta_init * 100000);

        rhoData.push({ x: 0, y: rho_init_Dollars });

        // Operator View starts at 0 (Calibrating/Reset)
        lastDerivedRhoPCM = 0;
        derivedRhoData.push({ x: 0, y: 0 });

        let totalSource = 0;
        neutronSources.forEach(src => {
            if (src.type === 'background') totalSource += src.active ? src.strength : 0;
            else totalSource += src.currentStrength || 0;
        });
        sourceData.push({ x: 0, y: totalSource });

        // Initialize per-detector data
        detectors.forEach(d => {
            if (!d.data) d.data = [];
            d.data.length = 0;
            const val = 0; // Force 0 for initial detector readings (Operator View)
            d.data.push({ x: 0, y: val });
        });
        
        flowData.push({ x: 0, y: currentMassFlowRate || 0 });

        // Initialize Temp Data
        [fuelTempData, modTempData, coolTempData, coolOutTempData, coolInTempData, reflectorTempData].forEach(arr => {
            arr.push({ x: 0, y: 20.0 });
        });

        // Initialize signalHistoryBuffer with t=0 data
        if (signalHistoryBuffer.length === 0) {
            signalHistoryBuffer.push({ t: 0, s: n * 100 });
        }

        // Initial Chart Data Linkage
        const activeDetector = detectors.find(d => d.active);
        if (activeDetector && detectorChart) {
            detectorChart.data.datasets[0].data = [...activeDetector.data];
        } else {
            const val = n * 100;
            detectorData3.push({ x: 0, y: val });
            if (detectorChart) detectorChart.data.datasets[0].data = [...detectorData3];
        }

        // Re-link ALL other charts to their fresh arrays (clone to avoid reference issues)
        if (powerChart) {
            powerChart.data.datasets[0].data = (currentPOV === 'operator') ? [...derivedPowerData] : [...nData];
            powerChart.data.datasets[1].data = [...derivedThermalPowerData];
        }
        if (rhoChart) {
            rhoChart.data.datasets[0].data = (currentPOV === 'operator') ? [...derivedRhoData] : [...rhoData];
        }
        if (sourceChart) {
            sourceChart.data.datasets[0].data = [...sourceData];
        }
        if (flowChart) {
            flowChart.data.datasets[0].data = [...flowData];
        }
        if (tempChart) {
            tempChart.data.datasets[0].data = [...fuelTempData];
            tempChart.data.datasets[1].data = [...modTempData];
            tempChart.data.datasets[2].data = [...coolInTempData];
            tempChart.data.datasets[3].data = [...coolTempData];
            tempChart.data.datasets[4].data = [...coolOutTempData];
            tempChart.data.datasets[5].data = [...reflectorTempData];
            tempChart.data.datasets[6].data = [...environmentTempData];
        }

        updateChartScales(false); // CRITICAL: Do NOT auto-scale here, respect initial Level 0

        // CRITICAL: Update charts with new data so scales are recalculated
        // AND reset X-axis bounds to current t (which is 0)
        [powerChart, rhoChart, sourceChart, detectorChart, tempChart, flowChart].forEach(c => {
            if (c) {
                c.stop(); // Stop any pending animations
                c.options.scales.x.min = t + INIT_X_MIN;
                c.options.scales.x.max = t + INIT_X_MAX;
                c.update('none'); // Update instantly
            }
        });

        // Use requestAnimationFrame to ensure Chart.js has finished layout calculation before positioning needles
        updateNeedle();
        updateTempDisplay();
        requestAnimationFrame(updateNeedle);
    }

    function getThermalCouplings() {
        const mdot = currentMassFlowRate;
        const Tin = inletTemperature;
        const fallbackRefFlow = 0.25;
        const fallbackRecoveryTime = 10.0;

        const caps = {
            f: thermalConfig.fuel ? thermalConfig.fuel.mass * thermalConfig.fuel.cp : 1.0,
            m: thermalConfig.moderator ? thermalConfig.moderator.mass * thermalConfig.moderator.cp : 1.0,
            c: thermalConfig.coolant ? thermalConfig.coolant.mass * thermalConfig.coolant.cp : 1.0,
            r: thermalConfig.reflector ? thermalConfig.reflector.mass * thermalConfig.reflector.cp : 1.0,
            e: (thermalConfig.environment && thermalConfig.environment.mass > 0.001 && thermalConfig.environment.cp)
                ? (thermalConfig.environment.mass * thermalConfig.environment.cp)
                : 1e9
        };

        const couplings = {};
        const keys = ['f', 'm', 'c', 'r', 'e'];
        const fullNames = { f: 'fuel', m: 'mod', c: 'cool', r: 'ref', e: 'env' };

        // Initialize all-to-all couplings to 0
        keys.forEach(k1 => {
            keys.forEach(k2 => { if (k1 !== k2) couplings[`${k1}${k2}`] = 0; });
        });

        if (thermalConfig && thermalConfig.heatTransfer) {
            const nameMap = {
                fuel: 'fuel',
                mod: 'moderator',
                cool: 'coolant',
                ref: 'reflector',
                env: 'environment'
            };

            Object.keys(thermalConfig.heatTransfer).forEach(path => {
                const match = path.match(/^(fuel|mod|cool|ref|env)To(Fuel|Mod|Cool|Ref|Env)$/i);
                if (match) {
                    const fromKey = nameMap[match[1].toLowerCase()];
                    const toKey = nameMap[match[2].toLowerCase()];
                    const fromComp = thermalConfig[fromKey];
                    const toComp = thermalConfig[toKey];

                    // Skip path if either component has mass <= 0.001
                    if (!fromComp || fromComp.mass <= 0.001 || !toComp || toComp.mass <= 0.001) return;

                    const fromShort = match[1].toLowerCase().charAt(0);
                    const toShort = match[2].toLowerCase().charAt(0);

                    const ht = thermalConfig.heatTransfer[path];
                    let H = 0;
                    if (ht.h === "infinite") {
                        H = 10 * Math.min(caps[fromShort], caps[toShort]);
                    } else {
                        H = (ht.h || 0) * (ht.area || 0);
                    }
                    couplings[`${fromShort}${toShort}`] = H;
                    couplings[`${toShort}${fromShort}`] = H; // Symmetric
                }
            });
        }

        const referenceFlowRate = (thermalConfig.coolant && thermalConfig.coolant.referenceFlowRate) || fallbackRefFlow;
        const stagnantRecoveryTime = (thermalConfig.coolant && thermalConfig.coolant.stagnantRecoveryTime) || fallbackRecoveryTime;

        return { caps, couplings, mdot, Tin, Cpc: (thermalConfig.coolant ? thermalConfig.coolant.cp : 4186), referenceFlowRate, stagnantRecoveryTime };
    }

    function kineticsDerivatives(t, y, rhoVal) {
        const _n = y.n;
        const _c = y.c; // Array of 6

        const totalBeta = delayedNeutronGroups.reduce((sum, g) => sum + g.beta, 0);

        let sumLambdaC = 0;
        for (let i = 0; i < 6; i++) {
            sumLambdaC += delayedNeutronGroups[i].lambda * _c[i];
        }

        const dndt = ((rhoVal - totalBeta) / neutronGenerationTime) * _n + sumLambdaC + S;

        const dcdt = new Array(6);
        for (let i = 0; i < 6; i++) {
            dcdt[i] = (delayedNeutronGroups[i].beta / neutronGenerationTime) * _n - (delayedNeutronGroups[i].lambda * _c[i]);
        }

        return { dn: dndt, dc: dcdt };
    }

    function thermalDerivatives(t, y, current_n) {
        const tc = getThermalCouplings();
        const P = current_n * nominalPower;

        // Determine active components (mass > 1g = 0.001 kg)
        const active = {
            f: !!(thermalConfig.fuel && thermalConfig.fuel.mass > 0.001),
            m: !!(thermalConfig.moderator && thermalConfig.moderator.mass > 0.001),
            c: !!(thermalConfig.coolant && thermalConfig.coolant.mass > 0.001),
            r: !!(thermalConfig.reflector && thermalConfig.reflector.mass > 0.001),
            e: !!(thermalConfig.environment && thermalConfig.environment.mass > 0.001)
        };

        // Temperatures: only active components contribute to heat exchange
        const dT = {
            f: active.f ? y.Tf : 0,
            m: active.m ? y.Tm : 0,
            c: active.c ? y.Tc : 0,
            r: active.r ? y.Tr : 0,
            e: active.e ? y.Te : 0
        };

        // Initial energy rates: nuclear power into fuel, coolant removal
        const dE = {
            f: active.f ? P : 0,
            m: 0,
            c: active.c ? -(tc.mdot * tc.Cpc * (y.Tc - tc.Tin) / currentAlpha) : 0,
            r: 0,
            e: 0
        };

        // Heat exchange: skip inactive components entirely
        const keys = ['f', 'm', 'c', 'r', 'e'];
        keys.forEach(ki => {
            if (!active[ki]) return;
            keys.forEach(kj => {
                if (ki === kj || !active[kj]) return;
                const H = tc.couplings[`${ki}${kj}`] || 0;
                dE[ki] -= H * (dT[ki] - dT[kj]);
            });
        });

        // Only divide for active components (caps guaranteed nonzero for active)
        return {
            dTf: active.f ? dE.f / tc.caps.f : 0,
            dTm: active.m ? dE.m / tc.caps.m : 0,
            dTc: active.c ? dE.c / tc.caps.c : 0,
            dTr: active.r ? dE.r / tc.caps.r : 0,
            dTe: active.e ? dE.e / tc.caps.e : 0
        };
    }

    function stepKineticsRK4(dt) {
        const rhoAbs = currentRhoPCM / 100000;
        const c1 = new Array(6), c2 = new Array(6), c3 = new Array(6);

        const y0 = { n: n, c: precursorGroups };
        const k1 = kineticsDerivatives(t, y0, rhoAbs);

        for (let i = 0; i < 6; i++) c1[i] = precursorGroups[i] + k1.dc[i] * dt / 2;
        const y1 = { n: n + k1.dn * dt / 2, c: c1 };
        const k2 = kineticsDerivatives(t + dt / 2, y1, rhoAbs);

        for (let i = 0; i < 6; i++) c2[i] = precursorGroups[i] + k2.dc[i] * dt / 2;
        const y2 = { n: n + k2.dn * dt / 2, c: c2 };
        const k3 = kineticsDerivatives(t + dt / 2, y2, rhoAbs);

        for (let i = 0; i < 6; i++) c3[i] = precursorGroups[i] + k3.dc[i] * dt;
        const y3 = { n: n + k3.dn * dt, c: c3 };
        const k4 = kineticsDerivatives(t + dt, y3, rhoAbs);

        const n_old = n;
        n = Math.min(1e15, Math.max(n + (dt / 6) * (k1.dn + 2 * k2.dn + 2 * k3.dn + k4.dn), 1e-20));
        currentPowerRate = ((n - n_old) / dt) * 100;

        // Update Period
        if (Math.abs(currentPowerRate) < 1e-4 || n < 1e-12) {
            currentPeriod = Infinity;
        } else {
            const T = (100.0 * n) / currentPowerRate;
            currentPeriod = (Math.abs(T) > 9999) ? Infinity : T;
        }

        for (let i = 0; i < 6; i++) {
            precursorGroups[i] = Math.max(precursorGroups[i] + (dt / 6) * (k1.dc[i] + 2 * k2.dc[i] + 2 * k3.dc[i] + k4.dc[i]), 0);
        }
    }

    function stepThermalRK4(dt) {
        if (!thermalConfig) return;

        const hasFuel = thermalConfig.fuel && thermalConfig.fuel.mass > 0.001;
        const hasMod = thermalConfig.moderator && thermalConfig.moderator.mass > 0.001;
        const hasCool = thermalConfig.coolant && thermalConfig.coolant.mass > 0.001;
        const hasRef = thermalConfig.reflector && thermalConfig.reflector.mass > 0.001;
        const hasEnv = thermalConfig.environment && thermalConfig.environment.mass > 0.001;

        const y0 = { Tf: fuelTemperature, Tm: moderatorTemperature, Tc: coolantTemperature, Tr: reflectorTemperature, Te: environmentTemperature };
        const k1 = thermalDerivatives(t, y0, n);

        const y1 = {
            Tf: hasFuel ? fuelTemperature + k1.dTf * dt / 2 : fuelTemperature,
            Tm: hasMod ? moderatorTemperature + k1.dTm * dt / 2 : moderatorTemperature,
            Tc: hasCool ? coolantTemperature + k1.dTc * dt / 2 : coolantTemperature,
            Tr: hasRef ? reflectorTemperature + k1.dTr * dt / 2 : reflectorTemperature,
            Te: hasEnv ? environmentTemperature + k1.dTe * dt / 2 : environmentTemperature
        };
        const k2 = thermalDerivatives(t + dt / 2, y1, n);

        const y2 = {
            Tf: hasFuel ? fuelTemperature + k2.dTf * dt / 2 : fuelTemperature,
            Tm: hasMod ? moderatorTemperature + k2.dTm * dt / 2 : moderatorTemperature,
            Tc: hasCool ? coolantTemperature + k2.dTc * dt / 2 : coolantTemperature,
            Tr: hasRef ? reflectorTemperature + k2.dTr * dt / 2 : reflectorTemperature,
            Te: hasEnv ? environmentTemperature + k2.dTe * dt / 2 : environmentTemperature
        };
        const k3 = thermalDerivatives(t + dt / 2, y2, n);

        const y3 = {
            Tf: hasFuel ? fuelTemperature + k3.dTf * dt : fuelTemperature,
            Tm: hasMod ? moderatorTemperature + k3.dTm * dt : moderatorTemperature,
            Tc: hasCool ? coolantTemperature + k3.dTc * dt : coolantTemperature,
            Tr: hasRef ? reflectorTemperature + k3.dTr * dt : reflectorTemperature,
            Te: hasEnv ? environmentTemperature + k3.dTe * dt : environmentTemperature
        };
        const k4 = thermalDerivatives(t + dt, y3, n);

        // Only update temperature for components with mass > 1g (0.001 kg)
        if (hasFuel) fuelTemperature += (dt / 6) * (k1.dTf + 2 * k2.dTf + 2 * k3.dTf + k4.dTf);
        if (hasMod) moderatorTemperature += (dt / 6) * (k1.dTm + 2 * k2.dTm + 2 * k3.dTm + k4.dTm);
        if (hasCool) coolantTemperature += (dt / 6) * (k1.dTc + 2 * k2.dTc + 2 * k3.dTc + k4.dTc);
        if (hasRef) reflectorTemperature += (dt / 6) * (k1.dTr + 2 * k2.dTr + 2 * k3.dTr + k4.dTr);
        if (hasEnv) environmentTemperature += (dt / 6) * (k1.dTe + 2 * k2.dTe + 2 * k3.dTe + k4.dTe);
        updateOutletTemperature(dt);
    }

    function updateOutletTemperature(dt) {
        const tc = getThermalCouplings();
        const alphaTarget = 0.5 + 0.5 * Math.exp(-tc.mdot / tc.referenceFlowRate);

        // Variable time constant (tau) calculation
        // Smooth blending of flow-dependent residence time and stagnant recovery time
        // Formula: 1/tau = 1/tau_res + 1/tau_stagnant
        const Mc = (thermalConfig && thermalConfig.coolant) ? thermalConfig.coolant.mass : 100.0;
        const f_scale = 0.1;
        const invTauRes = tc.mdot / (Mc * f_scale);
        const invTauStagnant = 1.0 / tc.stagnantRecoveryTime;
        const tau = 1.0 / (invTauRes + invTauStagnant);

        // Update currentAlpha using 1st order lag
        // Using a simple Euler step for the alpha differential equation
        const dAlpha = (alphaTarget - currentAlpha) * (dt / Math.max(tau, dt));
        currentAlpha += dAlpha;

        // Bounding
        if (currentAlpha > 1.0) currentAlpha = 1.0;
        if (currentAlpha < 0.5) currentAlpha = 0.5;
        outletTemperature = (coolantTemperature - (1 - currentAlpha) * tc.Tin) / currentAlpha;
    }

    function gameLoop(timestamp) {
        // Calculate deltaTime first, as it's used by subsequent sections
        if (!lastTime) lastTime = timestamp; // Initialize lastTime if it's the first call
        let deltaTime = (timestamp - lastTime) / 1000;
        if (deltaTime > 0.1) deltaTime = 0.1; // Cap deltaTime to prevent large jumps after pauses
        lastTime = timestamp; // Update lastTime for the next frame


        // --- Coolant Mass Flow Exponential Approach (Pump Inertia Model) ---
        // Q_new = Q_old + (Q_target - Q_old) * (dt / tau)
        // This models both startup (exponential rise) and coastdown (exponential decay)
        const pumpTarget = targetMassFlowRate;
        const maxFlow = (thermalConfig && thermalConfig.coolant) ? (thermalConfig.coolant.maxFlowRate || 5.0) : 5.0;
        const margin = maxFlow * 0.001;

        if (Math.abs(currentMassFlowRate - pumpTarget) > 1e-6) {
            const tau = (thermalConfig && thermalConfig.coolant && thermalConfig.coolant.pumpTimeConstant > 0)
                ? thermalConfig.coolant.pumpTimeConstant
                : 5.0; // Default time constant: 5 seconds
            const alpha = deltaTime / tau;
            currentMassFlowRate += (pumpTarget - currentMassFlowRate) * Math.min(alpha, 1.0);
            // Snap to target when close enough to avoid infinite approach
            if (Math.abs(currentMassFlowRate - pumpTarget) <= margin) {
                currentMassFlowRate = pumpTarget;
                syncCoolantButtons(); // Flow settled, update button icons
            }
        }

        // Update Readouts even if not running physics
        updateDigitalDisplays();
        // Update Scaler display elements specifically
        const scTime = document.getElementById('scalerTime');
        const scCounts = document.getElementById('scalerCounts');
        const actDet = detectors.find(d => d.active);
        if (actDet) {
            if (scTime) scTime.innerText = (actDet.elapsedTime || 0).toFixed(1);
            if (scCounts) scCounts.innerText = (actDet.totalCounts || 0).toExponential(3);
        } else {
            if (scTime) scTime.innerText = "0.0";
            if (scCounts) scCounts.innerText = (0).toExponential(3);
        }

        if (!isRunning) {
            requestID = requestAnimationFrame(gameLoop);
            return;
        }

        const DT_BASE = 0.01;    // Default physics time step [s]
        const DT_MIN  = 0.0001;  // Minimum time step to prevent infinite loops [s]
        const RK4_SAFETY = 0.8;  // Safety factor for RK4 stability margin
        const RK4_LIMIT  = 2.785; // RK4 stability boundary on negative real axis

        // Pre-compute totalBeta for adaptive step calculation
        const totalBetaLoop = delayedNeutronGroups.reduce((sum, g) => sum + g.beta, 0);

        // --- Control Rod Movement Update (Auto + Manual) ---
        if (isRunning && !scramTriggered) {
            let rodsMoving = false;
            controlRods.forEach((rod, index) => {
                // 1. Process Auto-Movement
                if (rod.autoMoveTarget !== null) {
                    const diff = rod.autoMoveTarget - rod.insertion;
                    const step = rod.autoMoveSpeed * deltaTime;

                    if (Math.abs(diff) <= step) {
                        rod.insertion = rod.autoMoveTarget;
                        rod.autoMoveTarget = null;
                        rod.isMoving = false;
                        syncFastMovementButtons();
                    } else {
                        rod.insertion += (diff > 0 ? step : -step);
                        rod.isMoving = true;
                    }
                    rodsMoving = true;
                }

                // 2. Process Manual-Movement (Continuous)
                if (rod.manualMoveDir) {
                    // Determine if this is a withdrawal move
                    let isWithdrawal = false;
                    if (currentCrdmLocation === 'top') {
                        if (rod.manualMoveDir === 'ArrowUp') isWithdrawal = true;
                    } else {
                        if (rod.manualMoveDir === 'ArrowDown') isWithdrawal = true;
                    }

                    // Check interlock continuously
                    if (checkRodInterlock(rod, index, isWithdrawal)) {
                        const action = isWithdrawal ? "withdrawal" : "insertion";
                        console.log(`Interlock: Rod "${rod.name}" ${action} blocked. Safety condition not met.`);
                        playInterlockSound();
                        rod.manualMoveDir = null;
                        rod.isMoving = false;
                        return;
                    }

                    let speed = rod.driveSpeed || 5.0; // Default 5%/s if not specified
                    if (rod.manualFineMove) speed = speed / 50; // Fine control is 50x slower
                    const step = speed * deltaTime;
                    let delta = 0;

                    if (currentCrdmLocation === 'top') {
                        if (rod.manualMoveDir === 'ArrowUp') delta = -step;
                        else if (rod.manualMoveDir === 'ArrowDown') delta = step;
                    } else {
                        if (rod.manualMoveDir === 'ArrowUp') delta = step;
                        else if (rod.manualMoveDir === 'ArrowDown') delta = -step;
                    }

                    if (delta !== 0) {
                        const oldPos = rod.insertion;
                        rod.insertion = Math.max(0, Math.min(100, rod.insertion + delta));

                        // Check if it's actually moving or hit a limit
                        if (rod.insertion !== oldPos) {
                            rod.isMoving = true;
                            rodsMoving = true;
                        } else {
                            rod.isMoving = false; // Hit limit
                        }
                    }
                }
            });

            if (rodsMoving) {
                currentRhoPCM = calculateReactivity();
                renderRods();
            }
        }

        if (scramTriggered) {
            let stillMoving = false;
            const movingBefore = controlRods.map(r => r.isMoving);

            controlRods.forEach(rod => {
                const globalDropTimeInput = document.getElementById('rodDropTime');
                let effectiveDropTime = rod.scramTime || (globalDropTimeInput ? parseFloat(globalDropTimeInput.value) : 2.0);
                if (isNaN(effectiveDropTime) || effectiveDropTime <= 0) effectiveDropTime = 0.1;

                const dropSpeed = 100 / effectiveDropTime;
                const dropStep = dropSpeed * deltaTime;

                if (rod.worth < 0) { // Absorber -> Insert (Target 100)
                    if (rod.insertion < 100) {
                        rod.insertion = Math.min(100, rod.insertion + dropStep);
                        rod.isMoving = true;
                        stillMoving = true;
                    } else {
                        rod.isMoving = false;
                        rod.autoMoveTarget = null;
                        syncFastMovementButtons();
                    }
                } else { // Fuel/Booster -> Withdraw (Target 0)
                    if (rod.insertion > 0) {
                        rod.insertion = Math.max(0, rod.insertion - dropStep);
                        rod.isMoving = true;
                        stillMoving = true;
                    } else {
                        rod.isMoving = false;
                        rod.autoMoveTarget = null;
                        syncFastMovementButtons();
                    }
                }
            });

            const anyStopped = controlRods.some((r, idx) => movingBefore[idx] && !r.isMoving);

            if (stillMoving || anyStopped) {
                if (stillMoving) currentRhoPCM = calculateReactivity();
                renderRods();
            }
        }

        timeAccumulator += deltaTime;
        let catchUpIterations = 0;
        const maxCatchUp = 200; // Increased to accommodate smaller adaptive steps


        while (timeAccumulator >= DT_MIN && catchUpIterations < maxCatchUp) {
            // --- Adaptive time step based on RK4 stability ---
            const rhoAbsNow = currentRhoPCM / 100000;
            const lambdaPrompt = Math.abs((rhoAbsNow - totalBetaLoop) / neutronGenerationTime);
            const dt_stable = (lambdaPrompt > 0) ? (RK4_SAFETY * RK4_LIMIT / lambdaPrompt) : DT_BASE;
            const dt_step = Math.max(DT_MIN, Math.min(DT_BASE, dt_stable, timeAccumulator));


            stepKineticsRK4(dt_step);
            t += dt_step;
            thermalAccumulator += dt_step;

            // Multi-rate integration: Thermal Hydraulics update every 0.05s (10x slower rate)
            if (thermalAccumulator >= 0.0499) { // Using 0.0499 to handle float precision issues
                stepThermalRK4(thermalAccumulator);
                thermalAccumulator = 0;
            }

            currentRhoPCM = calculateReactivity();
            timeAccumulator -= dt_step;
            catchUpIterations++;

            // DDRCS sampling
            if (t >= lastSamplePhysicsTime + 0.1) {
                const sw = ddrcsConfig.samplingWindow || 1.0;
                let primarySignal = n * 100;
                let primaryCps = 0;

                detectors.forEach(det => {
                    const fixedNoise    = det.fixedNoise    || 0.0;
                    const relativeNoise = det.relativeNoise || 0.0;
                    const u1 = Math.random();
                    const u2 = Math.random();
                    const z0 = Math.sqrt(-2.0 * Math.log(u1 || 1e-9)) * Math.cos(2.0 * Math.PI * u2);
                    const sensVal = det.sensitivity || 1.0e5;
                    const truePower = n * nominalPower;
                    const sigmaProp = relativeNoise * (truePower * sensVal);
                    const sigmaTotal = Math.sqrt(Math.pow(fixedNoise, 2) + Math.pow(sigmaProp, 2));
                    const noiseCPS = z0 * sigmaTotal;
                    const dCpsValue = Math.max(0, (truePower * sensVal) + noiseCPS);
                    const dSignal = (dCpsValue / (nominalPower * sensVal)) * 100;
                    det.lastNoisySignal = dSignal;
                    det.lastNoisyCps = dCpsValue;
                    if (det === (primaryDetector || detectors[0])) {
                        primarySignal = dSignal;
                        primaryCps = dCpsValue;
                    }
                });

                latestDDRCSSample = { t: t, s: primarySignal, dCps: primaryCps };
                signalHistoryBuffer.push({ t, s: primarySignal });
                const maxHistory = (sw * 2) + 1.0;
                while (signalHistoryBuffer.length > 0 && signalHistoryBuffer[0].t < t - maxHistory) {
                    signalHistoryBuffer.shift();
                }
                lastSamplePhysicsTime = t;
            }
        }
        if (catchUpIterations >= maxCatchUp) {
            timeAccumulator = 0;
            console.warn("Physics catch-up safety cap hit.");
        }



        if (!scramTriggered) {
            let triggeredCause = null;
            if (tripSetpoints) {
                if (tripSetpoints.power && (n * 100 > tripSetpoints.power)) {
                    triggeredCause = "Power High";
                } else if (tripSetpoints.fuelTemp && (fuelTemperature > tripSetpoints.fuelTemp)) {
                    triggeredCause = "Fuel Temp High";
                } else if (tripSetpoints.modTemp && (moderatorTemperature > tripSetpoints.modTemp)) {
                    triggeredCause = "Mod Temp High";
                } else if (tripSetpoints.coolantTemp && (coolantTemperature > tripSetpoints.coolantTemp)) {
                    triggeredCause = "Coolant Temp High";
                } else {
                    // Decide which values to use for safety trip based on POV
                    const activeRate = (currentPOV === 'operator') ? measuredPowerRate : currentPowerRate;

                    if (tripSetpoints.powerRate && (activeRate > tripSetpoints.powerRate)) {
                        triggeredCause = "Over Power Rate";
                    }
                }
            }

            if (triggeredCause) {
                scramTriggered = true;
                scramCause = triggeredCause;
                controlRods.forEach(r => r.autoMoveTarget = null);
                const status = document.getElementById('simStatus');
                if (status) {
                    status.textContent = getScramDisplayCause(scramCause);
                    status.className = "status-badge scram";
                }
                playTripAlarm();
            }
        }

        let sourceChanged = false;
        neutronSources.forEach(source => {
            if (source.type === 'background') return;
            const targetStrength = source.active ? source.strength : 0;
            if (Math.abs(source.currentStrength - targetStrength) > 1e-12) {
                const isInserting = targetStrength > source.currentStrength;
                const transitionTime = isInserting ? source.insertionTime : source.withdrawalTime;
                const transitionSpeed = source.strength / transitionTime;
                const step = transitionSpeed * deltaTime;
                if (isInserting) source.currentStrength = Math.min(targetStrength, source.currentStrength + step);
                else source.currentStrength = Math.max(targetStrength, source.currentStrength - step);
                sourceChanged = true;
            }
        });
        if (sourceChanged) recalculateTotalSource();

        lastTime = timestamp;

        if (timestamp - lastChartTime >= 100) {
            let totalSource = 0;
            neutronSources.forEach(src => {
                if (src.type === 'background') totalSource += src.active ? src.strength : 0;
                else totalSource += src.currentStrength || 0;
            });

            const getVisibleData = (arr) => {
                if (!arr || arr.length === 0) return [];
                const xMin = t + INIT_X_MIN;
                let i = arr.length - 1;
                while (i >= 0 && arr[i].x >= xMin) i--;
                return arr.slice(Math.max(0, i));
            };

            // Only push nData/detectorData3 if the timestamp actually advanced to prevent duplicates
            if (nData.length === 0 || nData[nData.length - 1].x !== t) {
                nData.push({ x: t, y: n * nominalPower });
                if (nData.length > maxDataPoints) nData.shift();
                detectorData3.push({ x: t, y: n * 100 });
                if (detectorData3.length > maxDataPoints) detectorData3.shift();
            }

            if (latestDDRCSSample) {
                const pDerived = (latestDDRCSSample.s / 100) * nominalPower;
                // Deduplicate DDRCS points to prevent canvas overlapping lines
                if (derivedPowerData.length === 0 || derivedPowerData[derivedPowerData.length - 1].x !== latestDDRCSSample.t) {
                    derivedPowerData.push({ x: latestDDRCSSample.t, y: pDerived });
                    detectors.forEach(d => {
                        if (!d.data) d.data = [];
                        const signal = d.lastNoisySignal != null ? d.lastNoisySignal : (n * 100);
                        d.data.push({ x: latestDDRCSSample.t, y: signal });
                        if (d.data.length > maxDataPoints) d.data.shift();
                    });
                }
                detectors.forEach(d => {
                    if (d.isCounting) {
                        const cps = d.lastNoisyCps || (latestDDRCSSample ? latestDDRCSSample.dCps : 0);
                        d.totalCounts = (d.totalCounts || 0) + (cps * 0.1);
                        d.elapsedTime = (d.elapsedTime || 0) + 0.1;
                    }
                });
            } else {
                derivedPowerData.push({ x: t, y: n * nominalPower });
            }

            // Calculate Thermal Power (only if coolant loop exists)
            const cCouplings = getThermalCouplings();
            let pThermal = 0;
            if (cCouplings.mdot > 0 && cCouplings.Cpc > 0) {
                pThermal = cCouplings.mdot * cCouplings.Cpc * (outletTemperature - inletTemperature);
                if (pThermal < 0) pThermal = 0; // Prevent negative thermal power values from small fluctuations
            }
            if (derivedThermalPowerData.length === 0 || derivedThermalPowerData[derivedThermalPowerData.length - 1].x !== t) {
                derivedThermalPowerData.push({ x: t, y: pThermal });
                if (derivedThermalPowerData.length > maxDataPoints) derivedThermalPowerData.shift();
            }
            if (derivedPowerData.length > maxDataPoints) derivedPowerData.shift();

            const totalBetaChart = delayedNeutronGroups.reduce((sum, g) => sum + g.beta, 0);
            const rhoDollars = currentRhoPCM / (totalBetaChart * 100000);
            if (rhoData.length === 0 || rhoData[rhoData.length - 1].x !== t) {
                rhoData.push({ x: t, y: rhoDollars });
            }

            const sw = ddrcsConfig.samplingWindow || 1.0;
            const history1 = signalHistoryBuffer.filter(d => d.t >= t - sw);
            const history2 = signalHistoryBuffer.filter(d => d.t >= t - 2 * sw && d.t < t - sw);

            if (history1.length > 2 && history2.length > 2) {
                const sAvg1 = history1.reduce((sum, d) => sum + d.s, 0) / history1.length;
                const tAvg1 = history1.reduce((sum, d) => sum + d.t, 0) / history1.length;
                const sAvg2 = history2.reduce((sum, d) => sum + d.s, 0) / history2.length;
                const tAvg2 = history2.reduce((sum, d) => sum + d.t, 0) / history2.length;
                const dt_eff = tAvg1 - tAvg2;

                if (sAvg2 > 1e-12 && sAvg1 > 1e-12 && dt_eff > 0.01) {
                    const ratio = sAvg1 / sAvg2;
                    let omega = Math.log(ratio) / dt_eff;
                    const poles = delayedNeutronGroups.map(g => g.lambda);
                    poles.forEach(L => {
                        const pole = -L;
                        const upper = -0.999 * L;
                        const lower = -1.001 * L;
                        if (omega > pole && omega < upper) omega = upper;
                        else if (omega < pole && omega > lower) omega = lower;
                    });
                    const totalBeta = delayedNeutronGroups.reduce((s, g) => s + g.beta, 0);
                    let sumTerm = 0;
                    delayedNeutronGroups.forEach(g => {
                        sumTerm += (g.beta / totalBeta) * (omega / (omega + g.lambda));
                    });
                    const rawDollars = (neutronGenerationTime * omega / totalBeta) + sumTerm;
                    lastDerivedRhoPCM = rawDollars * totalBeta * 100000;
                    const maxPCM = 100 * totalBeta * 100000;
                    lastDerivedRhoPCM = Math.max(-maxPCM, Math.min(maxPCM, lastDerivedRhoPCM));

                    // Calculate POV-specific Period and Rate for Operator
                    measuredPeriod = (Math.abs(omega) > 1e-6) ? (1.0 / omega) : Infinity;
                    if (Math.abs(measuredPeriod) > 9999) measuredPeriod = Infinity;

                    measuredPowerRate = (sAvg1 - sAvg2) / dt_eff;
                }
            }
            const totalBetaChartD = delayedNeutronGroups.reduce((sum, g) => sum + g.beta, 0);
            const derivedRhoDollars = lastDerivedRhoPCM / (totalBetaChartD * 100000);
            if (derivedRhoData.length === 0 || derivedRhoData[derivedRhoData.length - 1].x !== t) {
                derivedRhoData.push({ x: t, y: derivedRhoDollars });
                if (derivedRhoData.length > maxDataPoints) derivedRhoData.shift();
                sourceData.push({ x: t, y: totalSource });
                flowData.push({ x: t, y: currentMassFlowRate || 0 });
                if (flowData.length > maxDataPoints) flowData.shift();

                // Update Temp Data
                fuelTempData.push({ x: t, y: fuelTemperature });
                modTempData.push({ x: t, y: moderatorTemperature });
                coolInTempData.push({ x: t, y: inletTemperature });
                coolTempData.push({ x: t, y: coolantTemperature });
                coolOutTempData.push({ x: t, y: outletTemperature });
                reflectorTempData.push({ x: t, y: reflectorTemperature });
                environmentTempData.push({ x: t, y: environmentTemperature });
                
                if (fuelTempData.length > maxDataPoints) {
                    fuelTempData.shift();
                    modTempData.shift();
                    coolInTempData.shift();
                    coolTempData.shift();
                    coolOutTempData.shift();
                    reflectorTempData.shift();
                    environmentTempData.shift();
                }
            }

            // --- Slice Data and Send to Charts (Critical Performance Sync) ---
            if (powerChart) {
                powerChart.data.datasets[0].data = getVisibleData((currentPOV === 'operator') ? derivedPowerData : nData);
                powerChart.data.datasets[1].data = getVisibleData(derivedThermalPowerData);
                const hasCoolant = thermalConfig && thermalConfig.coolant && thermalConfig.coolant.mass > 0.001;
                powerChart.data.datasets[1].hidden = !(currentPOV === 'operator' && hasCoolant);
            }
            if (rhoChart) {
                rhoChart.data.datasets[0].data = getVisibleData((currentPOV === 'operator') ? derivedRhoData : rhoData);
            }
            if (sourceChart) {
                sourceChart.data.datasets[0].data = getVisibleData(sourceData);
            }
            if (flowChart) {
                flowChart.data.datasets[0].data = getVisibleData(flowData);
            }
            if (detectorChart) {
                const activeDetector = detectors.find(d => d.active);
                if (activeDetector) {
                    detectorChart.data.datasets[0].data = getVisibleData(activeDetector.data);
                }
            }
            if (tempChart) {
                tempChart.data.datasets[0].data = getVisibleData(fuelTempData);
                tempChart.data.datasets[1].data = getVisibleData(modTempData);
                tempChart.data.datasets[2].data = getVisibleData(coolInTempData);
                tempChart.data.datasets[3].data = getVisibleData(coolTempData);
                tempChart.data.datasets[4].data = getVisibleData(coolOutTempData);
                tempChart.data.datasets[5].data = getVisibleData(reflectorTempData);
                tempChart.data.datasets[6].data = getVisibleData(environmentTempData);
            }

            updateChartScales();

            const countsEl = document.getElementById('scalerCounts');
            const timeEl = document.getElementById('scalerTime');
            const activeDet = detectors.find(det => det.active);
            if (activeDet && countsEl && timeEl) {
                countsEl.textContent = (activeDet.totalCounts || 0).toExponential(3);
                timeEl.textContent = (activeDet.elapsedTime || 0).toFixed(1);
            } else if (countsEl && timeEl) {
                countsEl.textContent = (0).toExponential(3);
                timeEl.textContent = "0.0 s";
            }

            if (nData.length > maxDataPoints) {
                [nData, rhoData, sourceData].forEach(arr => arr.shift());
            }
            lastChartTime = timestamp;
            updateTempDisplay();

            const refDet = primaryDetector || (detectors && detectors.length > 0 ? detectors[0] : null);
            const refSignal = (refDet && refDet.data && refDet.data.length > 0) ? refDet.data[refDet.data.length - 1].y : (n * 100);
            const effPower = (currentPOV === 'operator' && detectors.length > 0) ?
                ((refSignal / 100) * nominalPower) :
                (n * nominalPower);
            const totalBetaZoom = delayedNeutronGroups.reduce((s, g) => s + g.beta, 0);
            const effRho = ((currentPOV === 'operator') ? lastDerivedRhoPCM : currentRhoPCM) / (totalBetaZoom * 100000);

            if (powerChart && powerScaleLevel > 0) {
                if (effPower > powerChart.scales.y.max / 1.2) { powerScaleLevel--; applyZoom('power'); }
            }
            if (sourceChart && sourceScaleLevel > 0) {
                let totalS = 0;
                neutronSources.forEach(src => {
                    if (src.type === 'background') totalS += src.active ? src.strength : 0;
                    else totalS += src.currentStrength || 0;
                });
                if (totalS > sourceChart.scales.y.max / 1.2) { sourceScaleLevel--; applyZoom('source'); }
            }
            if (detectorChart && detectorScaleLevel > 0) {
                const activeDetector = detectors.find(d => d.active);
                if (activeDetector && activeDetector.data.length > 0) {
                    const signal = activeDetector.data[activeDetector.data.length - 1].y;
                    if (signal > detectorChart.scales.y.max / 1.2) { detectorScaleLevel--; applyZoom('detector'); }
                }
            }
            if (rhoChart && typeof rhoScaleLevel !== 'undefined' && rhoScaleLevel > 0) {
                const currentMax = rhoChart.options.scales.y.max ?? rhoChart.scales.y.max;
                const currentMin = rhoChart.options.scales.y.min ?? rhoChart.scales.y.min;
                const margin_up = currentMax * 0.1;
                const margin_low = Math.abs(currentMin) * 0.1;
                if (effRho > currentMax - margin_up || effRho < currentMin + margin_low) {
                    rhoScaleLevel--; applyZoom('rho');
                }
            }
            if (flowChart && typeof flowScaleLevel !== 'undefined' && flowScaleLevel > 0) {
                if (typeof currentMassFlowRate !== 'undefined' && currentMassFlowRate > flowChart.scales.y.max / 1.2) { 
                    flowScaleLevel--; applyZoom('flow'); 
                }
            }
            if (tempChart && typeof tempScaleLevel !== 'undefined' && tempScaleLevel > 0) {
                const maxTemp = Math.max(
                    fuelTempData.length > 0 ? fuelTempData[fuelTempData.length - 1].y : 0,
                    modTempData.length > 0 ? modTempData[modTempData.length - 1].y : 0,
                    coolTempData.length > 0 ? coolTempData[coolTempData.length - 1].y : 0,
                    coolOutTempData.length > 0 ? coolOutTempData[coolOutTempData.length - 1].y : 0,
                    coolInTempData.length > 0 ? coolInTempData[coolInTempData.length - 1].y : 0,
                    reflectorTempData.length > 0 ? reflectorTempData[reflectorTempData.length - 1].y : 0
                );
                if (maxTemp > tempChart.scales.y.max * 0.9) { // 90% threshold for auto-zoom out
                    tempScaleLevel--; applyZoom('temperature');
                }
            }
        }

        [powerChart, rhoChart, sourceChart, detectorChart, tempChart, tempCoolantChart, flowChart].forEach(c => {
            if (c) {
                c.options.scales.x.min = t + INIT_X_MIN;
                c.options.scales.x.max = t + INIT_X_MAX;
            }
        });

        [powerChart, rhoChart, sourceChart, detectorChart, tempChart, tempCoolantChart, flowChart].forEach(c => { if (c) c.update('none'); });
        updateDigitalDisplays();
        updateNeedle();
        requestID = requestAnimationFrame(gameLoop);
    }

    function updateNeedle() {
        const clamp = (val, min, max) => Math.max(min, Math.min(max, val));
        const margin = 0; // Allow needle to reach full top/bottom
        try {
            // 1. Power Needle
            if (powerChart) {
                const dataSource = (currentPOV === 'operator') ? derivedPowerData : nData;
                if (dataSource.length > 0) {
                    const lastVal = dataSource[dataSource.length - 1].y;
                    const pNeedle = document.getElementById('powerNeedle');
                    if (pNeedle && !isNaN(lastVal)) {
                        const yPix = clamp(powerChart.scales.y.getPixelForValue(lastVal), powerChart.scales.y.top + margin, powerChart.scales.y.bottom - margin);
                        pNeedle.style.borderRightColor = '#f97316'; // Orange color for Nuclear Power
                        pNeedle.style.top = `${yPix + powerChart.canvas.offsetTop}px`;
                        pNeedle.style.left = `${powerChart.scales.x.getPixelForValue(t) + powerChart.canvas.offsetLeft}px`;
                        pNeedle.style.display = 'block';
                    }
                }

                // Thermal Power Needle
                const thNeedle = document.getElementById('thermalPowerNeedle');
                if (thNeedle) {
                    const thDataset = powerChart.data.datasets[1];
                    if (!thDataset.hidden && derivedThermalPowerData.length > 0) {
                        const lastThVal = derivedThermalPowerData[derivedThermalPowerData.length - 1].y;
                        if (!isNaN(lastThVal)) {
                            thNeedle.style.borderRightColor = '#ef4444'; // Red color
                            const yPixTh = clamp(powerChart.scales.y.getPixelForValue(lastThVal), powerChart.scales.y.top + margin, powerChart.scales.y.bottom - margin);
                            thNeedle.style.top = `${yPixTh + powerChart.canvas.offsetTop}px`;
                            thNeedle.style.left = `${powerChart.scales.x.getPixelForValue(t) + powerChart.canvas.offsetLeft}px`;
                            thNeedle.style.display = 'block';
                        } else {
                            thNeedle.style.display = 'none';
                        }
                    } else {
                        thNeedle.style.display = 'none';
                    }
                }
            }

            // 2. Reactivity Needle
            if (rhoChart) {
                const rhoSource = (currentPOV === 'operator') ? derivedRhoData : rhoData;
                if (rhoSource.length > 0) {
                    const lastVal = rhoSource[rhoSource.length - 1].y;
                    const needle = document.getElementById('rhoNeedle');
                    if (needle && !isNaN(lastVal)) {
                        needle.style.borderRightColor = '#e879f9'; // Magenta color
                        const yPix = clamp(rhoChart.scales.y.getPixelForValue(lastVal), rhoChart.scales.y.top + margin, rhoChart.scales.y.bottom - margin);
                        needle.style.top = `${yPix + rhoChart.canvas.offsetTop}px`;
                        needle.style.left = `${rhoChart.scales.x.getPixelForValue(t) + rhoChart.canvas.offsetLeft}px`;
                        needle.style.display = 'block';
                    }
                }
            }
            if (detectorChart) {
                const activeDetector = detectors.find(d => d.active);
                if (activeDetector && activeDetector.data && activeDetector.data.length > 0) {
                    const lastVal = activeDetector.data[activeDetector.data.length - 1].y;
                    const dNeedle = document.getElementById('detectorNeedle');
                    if (dNeedle && lastVal != null && !isNaN(lastVal)) {
                        const yPix = clamp(detectorChart.scales.y.getPixelForValue(lastVal), detectorChart.scales.y.top + margin, detectorChart.scales.y.bottom - margin);
                        const xPix = detectorChart.scales.x.getPixelForValue(t);
                        if (isFinite(yPix) && isFinite(xPix)) {
                            dNeedle.style.borderRightColor = '#fbbf24'; // Match color
                            dNeedle.style.top = `${yPix + detectorChart.canvas.offsetTop}px`;
                            dNeedle.style.left = `${xPix + detectorChart.canvas.offsetLeft}px`;
                            dNeedle.style.display = 'block';
                        }
                    }
                }
            }

            if (flowChart && typeof flowData !== 'undefined' && flowData.length > 0) {
                const lastVal = flowData[flowData.length - 1].y;
                const fNeedle = document.getElementById('flowNeedle');
                if (fNeedle && lastVal != null && !isNaN(lastVal)) {
                    const yPix = clamp(flowChart.scales.y.getPixelForValue(lastVal), flowChart.scales.y.top + margin, flowChart.scales.y.bottom - margin);
                    const xPix = flowChart.scales.x.getPixelForValue(t);
                    if (isFinite(yPix) && isFinite(xPix)) {
                        fNeedle.style.borderRightColor = '#0d9488'; // Match flowChart color
                        fNeedle.style.top = `${yPix + flowChart.canvas.offsetTop}px`;
                        fNeedle.style.left = `${xPix + flowChart.canvas.offsetLeft}px`;
                        fNeedle.style.display = 'block';
                    } else {
                        fNeedle.style.display = 'none';
                    }
                }
            }

            // Source Needle
            const sourceContainer = document.getElementById('sourceChartContainer');
            const isSourceVisible = sourceContainer && sourceContainer.style.display !== 'none' && sourceChart.canvas.clientWidth > 0;

            if (sourceChart && sourceData.length > 0) {
                const lastVal = sourceData[sourceData.length - 1].y;
                const needle = document.getElementById('sourceNeedle');
                if (needle && !isNaN(lastVal)) {
                    if (isSourceVisible) {
                        needle.style.borderRightColor = '#22d3ee'; // Match cyan color
                        const yPix = clamp(sourceChart.scales.y.getPixelForValue(lastVal), sourceChart.scales.y.top + margin, sourceChart.scales.y.bottom - margin);
                        needle.style.top = `${yPix + sourceChart.canvas.offsetTop}px`;
                        needle.style.left = `${sourceChart.scales.x.getPixelForValue(t) + sourceChart.canvas.offsetLeft}px`;
                        needle.style.display = 'block';
                    } else {
                        needle.style.display = 'none';
                    }
                }
            }

            // Temperature Needles
            if (tempChart) {
                const tempNeedles = [
                    { id: 'tempFNeedle',   data: fuelTempData,       color: '#2563eb', z: 100 },
                    { id: 'tempMNeedle',   data: modTempData,         color: '#0d9488', z: 90  },
                    { id: 'tempIn1Needle', data: coolInTempData,      color: '#0d9488', z: 80  },
                    { id: 'tempCNeedle',   data: coolTempData,        color: '#86efac', z: 70  },
                    { id: 'tempOut1Needle',data: coolOutTempData,     color: '#38bdf8', z: 60  },
                    { id: 'tempRNeedle',   data: reflectorTempData,   color: '#38bdf8', z: 50  },
                    { id: 'tempENeedle',   data: environmentTempData, color: '#9333ea', z: 40  }
                ];

                const tempContainer = document.getElementById('tempChartContainer');
                const isTempVisible = tempContainer && tempContainer.style.display !== 'none';
                const isChart1Visible = isTempVisible && document.getElementById('tempChart1Wrapper').style.display !== 'none';
                const isChart2Visible = isTempVisible && document.getElementById('tempChart2Wrapper').style.display !== 'none';

                tempNeedles.forEach((item, index) => {
                    const needle = document.getElementById(item.id);
                    if (!needle) return;

                    const ds = tempChart.data.datasets[index];
                    if (!isChart1Visible || (ds && ds.hidden)) {
                        needle.style.display = 'none';
                        return;
                    }

                    const lastVal = item.data[item.data.length - 1]?.y;
                    if (lastVal !== undefined && !isNaN(lastVal)) {
                        needle.style.borderRightColor = item.color;
                        needle.style.zIndex = item.z;
                        const yPix = clamp(tempChart.scales.y.getPixelForValue(lastVal), tempChart.scales.y.top + margin, tempChart.scales.y.bottom - margin);
                        const xPix = tempChart.scales.x.getPixelForValue(t);
                        if (isFinite(yPix) && isFinite(xPix)) {
                            needle.style.top = `${yPix + tempChart.canvas.offsetTop}px`;
                            needle.style.left = `${xPix + tempChart.canvas.offsetLeft}px`;
                            needle.style.display = 'block';
                        } else {
                            needle.style.display = 'none';
                        }
                    } else {
                        needle.style.display = 'none';
                    }
                });

                // Secondary Coolant Chart Needles
                if (isChart2Visible && tempCoolantChart) {
                    const coolantNeedles = [
                        { id: 'tempInNeedle', data: coolInTempData, color: '#0d9488' },
                        { id: 'tempCNeedleSecondary', data: coolTempData, color: '#86efac' },
                        { id: 'tempOutNeedle', data: coolOutTempData, color: '#38bdf8' }
                    ];
                    coolantNeedles.forEach((item, idx) => {
                        const needle = document.getElementById(item.id);
                        if (needle && item.data.length > 0) {
                            const lastVal = item.data[item.data.length - 1].y;
                            if (!isNaN(lastVal)) {
                                const yPix = clamp(tempCoolantChart.scales.y.getPixelForValue(lastVal), tempCoolantChart.scales.y.top + margin, tempCoolantChart.scales.y.bottom - margin);
                                const xPix = tempCoolantChart.scales.x.getPixelForValue(t);
                                if (isFinite(yPix) && isFinite(xPix)) {
                                    needle.style.top = `${yPix + tempCoolantChart.canvas.offsetTop}px`;
                                    needle.style.left = `${xPix + tempCoolantChart.canvas.offsetLeft}px`;
                                    needle.style.display = 'block';
                                    needle.style.borderRightColor = item.color;
                                }
                            }
                        }
                    });
                }
            }
        } catch (e) {
            console.warn("Needle update error:", e);
        }
    }

    function getScramDisplayCause(cause) {
        if (!cause) return "TRIPPED";
        const map = {
            "Power High": "POWER TRIP",
            "Over Power Rate": "POWER R. TRIP",
            "Fuel Temp High": "FUEL T. TRIP",
            "Mod Temp High": "MOD. T. TRIP",
            "Coolant Temp High": "COOL. T. TRIP"
        };
        return map[cause] || "TRIPPED";
    }

    function toggleSimulation() {
        const btn = document.getElementById('toggleBtn');
        const status = document.getElementById('simStatus');
        if (isRunning) {
            isRunning = false;
            btn.innerHTML = "Resume";
            status.textContent = "Stopped";
            status.className = "status-badge stopped";
        } else {
            isRunning = true;
            if (t === 0) initPhysics();
            // lastTime = 0; // Don't reset time, shared with continuous loop
            btn.innerHTML = "Pause";
            if (scramTriggered) {
                status.textContent = getScramDisplayCause(scramCause);
                status.className = "status-badge scram";
            }
            else { status.textContent = "OPERATING"; status.className = "status-badge running"; }
        }
        updateCoolantPanelUI();
        renderSourceControls();
        renderDetectorControls();
        refreshControlInteractivity();
    }

    /**
     * Updates the enabled/disabled state of all control panel elements 
     * based on whether the simulation is running.
     */
    function refreshControlInteractivity() {
        const controlsSection = document.querySelector('section.controls');
        if (!controlsSection) return;

        // Find all interactive elements within the controls section
        const interactives = controlsSection.querySelectorAll('button, input[type="checkbox"], input[type="radio"], select');

        interactives.forEach(el => {
            // Exceptions: Always keep these enabled
            if (el.id === 'toggleBtn' || el.id === 'loadConfigBtn' || el.id === 'reactorName' || el.id === 'detailBtn') {
                el.disabled = false;
                return;
            }

            // Lock everything else if not running
            el.disabled = !isRunning;

            // Visual feedback for buttons
            if (el.tagName === 'BUTTON') {
                el.style.opacity = isRunning ? "1" : "0.5";
                el.style.pointerEvents = isRunning ? "auto" : "none";
            }
        });

        // Special case: Scram button should only be enabled if isRunning AND not already scrammed
        const scramBtn = document.getElementById('scramBtn');
        if (scramBtn) {
            scramBtn.disabled = !isRunning || scramTriggered;
            scramBtn.style.opacity = (isRunning && !scramTriggered) ? "1" : "0.5";
            scramBtn.style.pointerEvents = (isRunning && !scramTriggered) ? "auto" : "none";
        }
    }

    function updateCoolantPanelUI() {
        const flowGroup = document.getElementById('coolantFlowControlGroup');
        const tinGroup = document.getElementById('coolantTinControlGroup');

        const groups = [flowGroup, tinGroup].filter(g => g !== null);

        groups.forEach(group => {
            const btns = group.querySelectorAll('.ctrl-btn, .coolant-btn-stack');
            btns.forEach(b => {
                b.style.opacity = isRunning ? "1" : "0.5";
                b.style.pointerEvents = isRunning ? "auto" : "none";
                b.style.filter = "none";
            });
        });
    }

    function resetSimulation() {
        if (tripAlarmInterval) stopTripAlarm();
        if (coolantFlowRepeatInterval) {
            clearInterval(coolantFlowRepeatInterval);
            coolantFlowRepeatInterval = null;
        }
        if (coolantTinRepeatInterval) {
            clearInterval(coolantTinRepeatInterval);
            coolantTinRepeatInterval = null;
        }
        isRunning = false;
        t = 0;
        lastChartTime = 0;
        timeAccumulator = 0;
        scramTriggered = false;
        scramCause = "";
        const btn = document.getElementById('toggleBtn');
        btn.innerHTML = "Key On";
        document.getElementById('simStatus').textContent = "Stopped";
        document.getElementById('simStatus').className = "status-badge stopped";
        sourceScaleLevel = 2; powerScaleLevel = 4; detectorScaleLevel = 6; rhoScaleLevel = 0; tempScaleLevel = 3; flowScaleLevel = 4;

        renderDetectorControls();
        refreshControlInteractivity();

        const timeDisplay = document.getElementById('currentTimeDisplay');
        if (timeDisplay) timeDisplay.textContent = '0.0';

        // Reset Chart Selector to Source
        const chartSelect = document.getElementById('topLeftChartSelect');
        if (chartSelect && chartSelect.value !== 'source') {
            chartSelect.value = 'source';
            chartSelect.style.color = '#22d3ee';
            chartSelect.dispatchEvent(new Event('change'));
        }

        if (thermalConfig && thermalConfig.coolant && thermalConfig.coolant.inletTemp !== undefined) {
            inletTemperature = thermalConfig.coolant.inletTemp;
        } else if (thermalConfig && thermalConfig.referenceTemperature !== undefined) {
            inletTemperature = thermalConfig.referenceTemperature;
        } else {
            inletTemperature = 20.0;
        }

        fuelTemperature = inletTemperature;
        moderatorTemperature = inletTemperature;
        coolantTemperature = inletTemperature;
        outletTemperature = inletTemperature;

        updateTempDisplay();

        // Reset Fine Control
        currentRodStep = 0.1;
        // Reset Fine Control Checkbox UI
        const fineChk = document.getElementById('fineControlCheck');
        if (fineChk) fineChk.checked = false;

        // Recalculate vMin to ensure we have the true physical lower bound for Level 0
        if (controlRods && controlRods.length > 0) {
            let tempVMin = excessRho;
            controlRods.forEach(rod => {
                if (rod.worth > 0) tempVMin -= rod.worth;
                else if (rod.worth < 0) tempVMin += rod.worth;
            });
            vMin = tempVMin;
        }

        // 1. Set Scales FIRST so initPhysics renders with correct limits
        // Force Level 0
        rhoScaleLevel = 0;
        tempScaleLevel = 3; // Reset temp scale to default (max zoom in)
        if (rhoChart) {
            const totalBeta = delayedNeutronGroups.reduce((s, g) => s + g.beta, 0);
            const vMinDollars = (vMin !== undefined && !isNaN(vMin)) ? vMin / (totalBeta * 100000) : -2.0;
            rhoChart.options.scales.y.min = Math.floor(vMinDollars);
            if (rhoChart.options.scales.y.min > -2.0) rhoChart.options.scales.y.min = -2.0;
            rhoChart.options.scales.y.max = 1.0;
        }

        // Reset Mass Flow Rate and Pump state
        isPumpOn = false;
        targetMassFlowRate = 0.0;
        currentMassFlowRate = 0.0;
        const fMaxBtn = document.getElementById('coolantFlowMaxBtn');
        const fMinBtn = document.getElementById('coolantFlowMinBtn');
        if (fMaxBtn) fMaxBtn.classList.remove('active');
        if (fMinBtn) fMinBtn.classList.remove('active');
        const coolantFlowDisplay = document.getElementById('coolantFlowDisplay');
        if (coolantFlowDisplay) coolantFlowDisplay.innerText = "0.00";
        syncCoolantButtons();

        // CRITICAL: Stop all animations and reset chart internal state
        [powerChart, rhoChart, sourceChart, detectorChart, tempChart].forEach(c => {
            if (c) {
                c.stop(); // Stop current animations
                // Temporarily disable animations for the reset update
                const anim = c.options.animation;
                c.options.animation = false;

                // Clear data arrays reference (will be re-linked or cleared via length=0)
                // But most importantly, tell Chart.js to forget previous elements
                c.reset();

                c.update('none'); // Instant clear
                c.options.animation = anim; // Restore animation settings
            }
        });

        updateChartScales(false);

        // Reset Control Rods to Initial State
        if (controlRods) {
            controlRods.forEach(rod => {
                rod.insertion = (rod.worth > 0) ? 0 : 100; // Reset Fuel to 0, Absorber to 100
                rod.isMoving = false;
                rod.autoMoveTarget = null; // Clear auto-movement
                if (rod.movementTimeout) {
                    clearTimeout(rod.movementTimeout);
                    rod.movementTimeout = null;
                }
            });
            syncFastMovementButtons();
            renderRods();
        }

        nData.length = 0;
        derivedPowerData.length = 0;
        derivedThermalPowerData.length = 0;
        rhoData.length = 0;
        derivedRhoData.length = 0;
        sourceData.length = 0;
        detectorData3.length = 0;
        flowData.length = 0;
        fuelTempData.length = 0;
        modTempData.length = 0;
        coolTempData.length = 0;
        coolOutTempData.length = 0;
        coolInTempData.length = 0;

        // Clear all detector data and counters
        if (detectors) {
            detectors.forEach(d => {
                if (d.data) d.data.length = 0;
                d.totalCounts = 0;
                d.elapsedTime = 0;
                d.isCounting = false;
            });
            // Update Scaler UI if elements exist
            if (document.getElementById('scalerCounts')) document.getElementById('scalerCounts').textContent = (0).toExponential(3);
            if (document.getElementById('scalerTime')) document.getElementById('scalerTime').textContent = "0.0 s";
        }

        // Clear shared DDRCS state
        latestDDRCSSample = null;
        lastDerivedRhoPCM = 0;

        // Reset Sources BEFORE initPhysics so initial data is 0
        if (neutronSources) {
            neutronSources.forEach(src => {
                if (src.type !== 'background') {
                    src.active = false;
                    src.currentStrength = 0;
                }
            });
        }
        recalculateTotalSource();
        renderSourceControls();

        // 2. Initialize Physics & Data
        initPhysics();

        // Reset Detectors
        if (detectors) {
            // First disable all
            detectors.forEach(d => d.active = false);

            // Find primary and enable
            const primaryIdx = detectors.findIndex(d => d.primary);
            if (primaryIdx !== -1) {
                detectors[primaryIdx].active = true;
            } else if (detectors.length > 0) {
                detectors[0].active = true;
            }
        }
        renderDetectorControls();

        // 3. Final UI Refresh ensuring everything is synced
        rhoScaleLevel = 0; // Force again
        tempScaleLevel = 3; // Force again
        updateChartScales(false);

        // Explicitly update charts one last time with 'none' to settle everything
        [powerChart, rhoChart, sourceChart, detectorChart, tempChart, tempCoolantChart, flowChart].forEach(c => {
            if (c) {
                c.options.scales.x.min = INIT_X_MIN;
                c.options.scales.x.max = INIT_X_MAX;
                c.update('none');
            }
        });

        refreshUI(false);
        updateNeedle();

        // Select first control rod
        if (controlRods && controlRods.length > 0) {
            selectedRodIndex = 0;
            renderRods();
        }
        updateCoolantPanelUI();
    }

    function updateRhoDisplay() {
        const display = document.getElementById('currentRhoDisplay');
        if (!display) return;

        const formatRho = (valPcm) => {
            const absVal = Math.abs(valPcm);
            let s;
            if (absVal >= 10000) {
                s = valPcm.toFixed(0);
            } else if (absVal >= 1000) {
                s = valPcm.toFixed(1);
            } else {
                s = valPcm.toFixed(2);
            }
            if (parseFloat(s) === 0) return "0.00";
            return (valPcm > 0) ? `+${s}` : `${s}`;
        };

        if (currentPOV === 'operator') {
            const sw = ddrcsConfig.samplingWindow;
            // Check if we have fresh data OR if we are at the very beginning (t=0)
            if (t === 0 || (signalHistoryBuffer.length > 0 && signalHistoryBuffer[signalHistoryBuffer.length - 1].t >= t - sw)) {
                // If we have fresh data, use background-calculated lastDerivedRhoPCM (init 0)
                display.textContent = formatRho(lastDerivedRhoPCM);
            } else {
                display.textContent = "---";
            }
        } else {
            display.textContent = formatRho(currentRhoPCM);
        }
    }

    function updateDigitalDisplays() {
        const timeDisplay = document.getElementById('currentTimeDisplay');
        const powerDisplay = document.getElementById('currentPowerDisplay');
        const coolantFlowDisplay = document.getElementById('coolantFlowDisplay');

        if (coolantFlowDisplay) coolantFlowDisplay.innerText = currentMassFlowRate.toFixed(2);
        // Update Rate (POV dependent)
        const displayRate = (currentPOV === 'operator') ? measuredPowerRate : currentPowerRate;

        const powerLabel = document.getElementById('powerLabel');

        const updatePowerDisplay = (rawPower) => {
            if (!powerDisplay) return;
            let unit = "W";
            let scale = 1;

            const sqrt10 = Math.sqrt(10);
            if (nominalPower >= 1e12 * sqrt10) {
                unit = "TW";
                scale = 1e12;
            } else if (nominalPower >= 1e9 * sqrt10) {
                unit = "GW";
                scale = 1e9;
            } else if (nominalPower >= 1e6 * sqrt10) {
                unit = "MW";
                scale = 1e6;
            } else if (nominalPower >= 1e3 * sqrt10) {
                unit = "kW";
                scale = 1e3;
            }

            if (powerLabel) powerLabel.textContent = `Power [${unit}]`;
            
            const scaledVal = rawPower / scale;
            if (Math.abs(scaledVal) < 0.1) {
                powerDisplay.textContent = scaledVal.toExponential(3);
            } else {
                const p = Math.floor(Math.log10(Math.abs(scaledVal)));
                const decimals = Math.max(0, 4 - p);
                powerDisplay.textContent = scaledVal.toFixed(decimals);
            }
        };

        if (currentPOV === 'operator') {
            // Operator sees derived values based on decoupled reference detector
            const refDet = primaryDetector || detectors[0];
            if (refDet && refDet.data.length > 0) {
                const s = refDet.data[refDet.data.length - 1].y; // Detector Signal (%)
                const pDerived = (s / 100) * nominalPower;

                updatePowerDisplay(pDerived);
                if (timeDisplay) timeDisplay.textContent = `${t.toFixed(1)}`;
            } else {
                // Fallback if no detector data
                if (timeDisplay) timeDisplay.textContent = `${t.toFixed(1)}`;
                updatePowerDisplay(n * nominalPower);
            }
        } else {
            // Omniscient sees ground truth
            if (timeDisplay) timeDisplay.textContent = `${t.toFixed(1)}`;
            updatePowerDisplay(n * nominalPower);
        }

        updateRhoDisplay();
    }

    function refreshUI(allowZoomChange = false) {
        updateChartScales(allowZoomChange);
        // Force coordinate sync for needles
        [powerChart, rhoChart, sourceChart, detectorChart, tempChart].forEach(c => {
            if (c) c.update('none');
        });
        updateDigitalDisplays();
        updateNeedle();
    }

    function updateTempDisplay() {
        // --- Static Data Updates ---
        const fDisplay = document.getElementById('tempDisplay');
        const mDisplay = document.getElementById('tempMDisplay');
        const rDisplay = document.getElementById('tempRDisplay');
        const eDisplay = document.getElementById('tempEDisplay');
        const inDisplay = document.getElementById('tempInDisplay');
        const cDisplay = document.getElementById('tempCDisplay');
        const outDisplay = document.getElementById('tempOutDisplay');
        
        if (fDisplay) fDisplay.textContent = fuelTemperature.toFixed(1);
        if (mDisplay) mDisplay.textContent = moderatorTemperature.toFixed(1);
        if (rDisplay) rDisplay.textContent = reflectorTemperature.toFixed(1);
        if (eDisplay) eDisplay.textContent = environmentTemperature.toFixed(1);
        if (inDisplay) inDisplay.textContent = inletTemperature.toFixed(1);
        if (cDisplay) cDisplay.textContent = coolantTemperature.toFixed(1);
        if (outDisplay) outDisplay.textContent = outletTemperature.toFixed(1);

        // --- Dynamic Visibility & Layout Handling ---
        const fGroup = document.getElementById('tempFGroup');
        const mGroup = document.getElementById('tempMGroup');
        const rGroup = document.getElementById('tempRGroup');
        const eGroup = document.getElementById('tempEGroup');
        const inGroup = document.getElementById('tempInGroup');
        const cGroup = document.getElementById('tempCGroup');
        const outGroup = document.getElementById('tempOutGroup');
        
        const primaryRow = document.getElementById('tempRowPrimary');
        const secondaryRow = document.getElementById('tempRowSecondary');

        const hasMod = thermalConfig && thermalConfig.moderator && thermalConfig.moderator.mass > 0.001;
        const hasRef = thermalConfig && thermalConfig.reflector && thermalConfig.reflector.mass > 0.001;
        const hasEnv = thermalConfig && thermalConfig.environment && thermalConfig.environment.mass > 0.001;
        const hasCoolant = thermalConfig && thermalConfig.coolant && thermalConfig.coolant.mass > 0.001;

        // Individual item visibility
        if (mGroup) mGroup.style.display = hasMod ? 'flex' : 'none';
        if (rGroup) rGroup.style.display = hasRef ? 'flex' : 'none';
        if (eGroup) eGroup.style.display = hasEnv ? 'flex' : 'none';
        if (inGroup) inGroup.style.display = hasCoolant ? 'flex' : 'none';
        if (cGroup) cGroup.style.display = hasCoolant ? 'flex' : 'none';
        if (outGroup) outGroup.style.display = hasCoolant ? 'flex' : 'none';

        // Total Count: Fuel(1) + Mod(0/1) + Ref(0/1) + Env(0/1) + Coolant(0/3)
        let totalCount = 1; // Tf is always there
        if (hasMod) totalCount += 1;
        if (hasRef) totalCount += 1;
        if (hasEnv) totalCount += 1;
        if (hasCoolant) totalCount += 3;

        // Decision: 2 rows if coolant exists and total >= 5
        const useTwoRows = hasCoolant && totalCount >= 5;

        if (useTwoRows) {
            // Move coolant groups to secondary row
            if (fGroup) fGroup.style.marginRight = '18px'; // Add spacer for alignment in 2-row mode
            if (secondaryRow) {
                if (inGroup) secondaryRow.appendChild(inGroup);
                if (cGroup) secondaryRow.appendChild(cGroup);
                if (outGroup) secondaryRow.appendChild(outGroup);
                secondaryRow.style.display = 'flex';
            }
        } else {
            // Move coolant groups to primary row
            if (fGroup) fGroup.style.marginRight = '0'; // Remove spacer in 1-row mode
            if (primaryRow) {
                if (inGroup) primaryRow.appendChild(inGroup);
                if (cGroup) primaryRow.appendChild(cGroup);
                if (outGroup) primaryRow.appendChild(outGroup);
            }
            if (secondaryRow) secondaryRow.style.display = 'none';
        }

        // --- Chart Switching Logic ---
        const optCoolTemp = document.getElementById('optCoolTemp');
        const optCompTemp = document.getElementById('optCompTemp');
        
        const isSplit = hasCoolant && (hasMod || hasRef || hasEnv);

        if (optCoolTemp) optCoolTemp.style.display = isSplit ? 'block' : 'none';
        if (optCompTemp) optCompTemp.textContent = isSplit ? 'Component Temp.' : 'Temperature';
        
        const currentView = chartSelect.value;
        if (currentView === 'coolTemp' && !isSplit) {
            chartSelect.value = 'compTemp';
        }
        updateChartVisibility(chartSelect.value);
    }

    function syncCoolantButtons() {
        const btnUp = document.getElementById('coolantFlowMaxBtn');
        const btnDown = document.getElementById('coolantFlowMinBtn');
        if (!btnUp || !btnDown) return;

        const maxFlow = (thermalConfig && thermalConfig.coolant) ? (thermalConfig.coolant.maxFlowRate || 5.0) : 5.0;
        const margin = maxFlow * 0.001; // 0.1% of max flow
        const isRampingUp = (targetMassFlowRate === maxFlow && Math.abs(currentMassFlowRate - maxFlow) > margin);
        const isRampingDown = (targetMassFlowRate === 0 && Math.abs(currentMassFlowRate - 0) > margin);

        btnUp.innerHTML = isRampingUp ? '<span class="stop-btn-icon">■</span>' : '<div class="icon-stack"><span>▲</span><span>▲</span></div>';
        btnDown.innerHTML = isRampingDown ? '<span class="stop-btn-icon">■</span>' : '<div class="icon-stack"><span>▼</span><span>▼</span></div>';
    }

    let neutronSources = [];
    function renderSourceControls() {
        const container = document.getElementById('sourceControls');
        if (!container) return;
        container.innerHTML = '';
        if (!neutronSources || neutronSources.length === 0) { neutronSources = [{ name: 'Background', strength: 1e-6, type: 'background', active: true }]; }
        neutronSources.forEach((source, index) => {
            if (source.type === 'background') return;
            const item = document.createElement('div');
            item.className = 'source-item';

            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.checked = source.active;
            checkbox.disabled = !isRunning;
            checkbox.dataset.index = index;
            checkbox.style.accentColor = '#22d3ee';
            checkbox.style.cursor = 'pointer';

            const label = document.createElement('span');
            label.textContent = source.name;
            label.style.setProperty('color', source.active ? '#22d3ee' : '#94a3b8', 'important');
            label.style.fontWeight = source.active ? '700' : '400';
            label.style.marginLeft = '8px';

            item.appendChild(checkbox);
            item.appendChild(label);
            container.appendChild(item);
        });
        container.querySelectorAll('input[type="checkbox"]').forEach(cb => {
            if (!cb.disabled) {
                cb.addEventListener('change', (e) => {
                    const idx = parseInt(e.target.dataset.index);
                    neutronSources[idx].active = e.target.checked;
                    recalculateTotalSource();
                    renderSourceControls();
                });
            }
        });
    }

    function renderDetectorControls() {
        const container = document.getElementById('detectorControls');
        if (!container) return;
        container.innerHTML = '';

        // Ensure one active
        if (!detectors.some(d => d.active) && detectors.length > 0) detectors[0].active = true;
        const activeDetector = detectors.find(d => d.active);

        // Update Chart Title and Scaling
        if (activeDetector) {
            if (detectorChart) {
                const detOption = document.querySelector('#topRightChartSelect option[value="detector"]');
                if (detOption) detOption.textContent = `Detector Signal (${activeDetector.name})`;
                detectorChart.options.plugins.title.text = ' ';
                
                // Update Scale: Relative Power Max * 100
                const nominalPowerF = nominalPower || 10;
                const tripF = (tripSetpoints && tripSetpoints.power) ? tripSetpoints.power : 110;
                const pMaxF = Math.max(nominalPowerF * 1.2, (tripF / 100) * nominalPowerF);
                const dMax = (pMaxF / nominalPowerF) * 100;
                detectorBaseMax = dMax;
                applyZoom('detector');

                // Relink Data Source
                detectorChart.data.datasets[0].data = activeDetector.data;
                detectorChart.update('none');
            }
        }

        // Create a dedicated container for the horizontal detector radio buttons
        const listContainer = document.createElement('div');
        listContainer.id = 'detectorList';
        listContainer.className = 'detector-list-horizontal';

        detectors.forEach((det, index) => {
            const div = document.createElement('div');
            div.className = 'source-item'; // Reuse source-item style for consistency

            const label = document.createElement('span');
            label.textContent = det.name;
            label.style.fontWeight = det.active ? '600' : '400';
            label.style.color = det.active ? '#fbbf24' : '#94a3b8'; // Gold for active
            label.style.marginLeft = '8px'; // Add spacing between radio and label

            const radio = document.createElement('input');
            radio.type = 'radio';
            radio.name = 'detector_select';
            radio.checked = det.active;
            radio.disabled = !isRunning;
            radio.style.accentColor = '#fbbf24'; // Gold radio button
            radio.style.cursor = 'pointer';
            radio.onclick = () => {
                detectors.forEach(d => d.active = false);
                det.active = true;
                renderDetectorControls(); // Re-render to update styles/titles
            };

            div.appendChild(radio);
            div.appendChild(label);
            listContainer.appendChild(div);
        });
        container.appendChild(listContainer);

        // Add Scaler (Counter) Panel at the bottom
        const scalerPanel = document.createElement('div');
        scalerPanel.className = 'scaler-panel';

        const readoutArea = document.createElement('div');
        readoutArea.className = 'scaler-readout';

        const countsLine = document.createElement('div');
        countsLine.className = 'scaler-block';
        const displayCounts = (activeDetector && activeDetector.totalCounts !== undefined) ? activeDetector.totalCounts : 0;
        countsLine.innerHTML = `<span class="scaler-label">Counts</span><span id="scalerCounts" class="scaler-value">${(displayCounts).toExponential(3)}</span>`;

        const timeLine = document.createElement('div');
        timeLine.className = 'scaler-block';
        const displayTime = (activeDetector && activeDetector.elapsedTime !== undefined) ? activeDetector.elapsedTime : 0;
        timeLine.innerHTML = `<span class="scaler-label">Time [s]</span><span id="scalerTime" class="scaler-value scaler-time-val">${(displayTime).toFixed(1)}</span>`;

        readoutArea.appendChild(countsLine);
        readoutArea.appendChild(timeLine);

        const controlArea = document.createElement('div');
        controlArea.className = 'scaler-controls';

        const isAnyCounting = detectors.some(d => d.isCounting);
        const btnToggle = document.createElement('button');
        btnToggle.className = 'ctrl-btn ctrl-btn-md';
        btnToggle.disabled = !isRunning;
        if (!isRunning) {
            btnToggle.style.opacity = "0.5";
            btnToggle.style.pointerEvents = "none";
        }

        if (isAnyCounting) {
            btnToggle.innerHTML = '<span class="stop-btn-icon">■</span>'; // Stop Icon
            btnToggle.title = 'Stop All Counters';
        } else {
            btnToggle.innerHTML = '<span style="font-size: 0.85rem; position: relative; left: 1px; top: 3px;">▶</span>'; // Start Icon
            btnToggle.title = 'Start All Counters';
        }

        btnToggle.onclick = () => {
            const newState = !isAnyCounting;
            detectors.forEach(d => d.isCounting = newState);
            renderDetectorControls(); // Refresh button state
        };

        const btnReset = document.createElement('button');
        btnReset.className = 'ctrl-btn ctrl-btn-md';
        btnReset.disabled = !isRunning;
        if (!isRunning) {
            btnReset.style.opacity = "0.5";
            btnReset.style.pointerEvents = "none";
        }
        btnReset.innerHTML = '↺'; // Reset Icon
        btnReset.title = 'Reset All Counters';
        btnReset.onclick = () => {
            detectors.forEach(d => {
                d.totalCounts = 0;
                d.elapsedTime = 0;
                d.isCounting = false;
            });
            // Immediate UI refresh
            if (document.getElementById('scalerCounts')) document.getElementById('scalerCounts').textContent = (0).toExponential(3);
            if (document.getElementById('scalerTime')) document.getElementById('scalerTime').textContent = "0.0";
            renderDetectorControls(); // Refresh button state to Play
        };

        controlArea.appendChild(btnToggle);
        controlArea.appendChild(btnReset);

        scalerPanel.appendChild(readoutArea);
        scalerPanel.appendChild(controlArea);
        container.appendChild(scalerPanel);
    }

    function checkRodInterlock(rod, index, isWithdrawal) {
        // Determine the "Safety Condition Met" (SCM) target insertion
        // Negative worth (default): SCM = 0 (fully withdrawn)
        // Positive worth (AGN): SCM = 100 (fully inserted)
        const isPositiveWorth = rod.worth > 0;
        const scmTarget = isPositiveWorth ? 100 : 0;
        
        // Determine if the movement adds reactivity (Reactivity-Adding direction)
        // Negative worth: Withdrawal adds reactivity (insertion decreases)
        // Positive worth: Insertion adds reactivity (insertion increases)
        const isAddingReactivity = isPositiveWorth ? !isWithdrawal : isWithdrawal;

        // Removing reactivity (making reactor safer) is ALWAYS allowed
        if (!isAddingReactivity) return false;

        let interlockActive = false;
        if (rod.type === 'regulation' || rod.type === 'control' || rod.type === 'shim') {
            // Regulation rods cannot move in "Add Rho" direction until ALL safety rods are at SCM
            interlockActive = controlRods.some(r => {
                if (r.type !== 'safety') return false;
                // Use tolerance for floating point comparison
                return Math.abs(r.insertion - scmTarget) > 0.01;
            });
        } else if (rod.type === 'safety') {
            // Safety rods must reach SCM sequentially (move in "Add Rho" direction only if previous ones finished)
            for (let j = 0; j < index; j++) {
                const r = controlRods[j];
                if (r.type === 'safety') {
                    if (Math.abs(r.insertion - scmTarget) > 0.01) {
                        interlockActive = true;
                        break;
                    }
                }
            }
        }
        return interlockActive;
    }

    window.startRodMove = function (index, directionKey) {
        if (!isRunning || scramTriggered) return;
        selectedRodIndex = index;
        const rod = controlRods[index];
        if (!rod) return;

        const fineChk = document.getElementById('fineControlCheck');
        const isFine = fineChk && fineChk.checked;

        // Determine if this is a withdrawal move
        let isWithdrawal = false;
        if (currentCrdmLocation === 'top') {
            if (directionKey === 'ArrowUp') isWithdrawal = true;
        } else {
            if (directionKey === 'ArrowDown') isWithdrawal = true;
        }

        if (checkRodInterlock(rod, index, isWithdrawal)) {
            console.log(`Interlock: Rod "${rod.name}" withdrawal blocked.`);
            playInterlockSound();
            return;
        }

        if (rod.autoMoveTarget !== null) {
            rod.autoMoveTarget = null;
            syncFastMovementButtons();
        }

        rod.manualMoveDir = directionKey;
        rod.manualFineMove = isFine;
    };

    window.stopRodMove = function () {
        controlRods.forEach(rod => {
            rod.manualMoveDir = null;
            // We don't force rod.isMoving = false immediately so the 'active' CSS class 
            // can persist for the timeout duration if desired, 
            // but for manual movement we should probably fade it out.
            if (rod.isMoving) {
                if (rod.movementTimeout) clearTimeout(rod.movementTimeout);
                rod.movementTimeout = setTimeout(() => {
                    rod.isMoving = false;
                    renderRods();
                }, 250);
            }
        });
    };

    window.startRodAutoMove = function (index, key) {
        if (!isRunning || scramTriggered) return;
        selectedRodIndex = index;
        const rod = controlRods[index];
        if (!rod) return;

        // Determine target position
        let targetPos = null;
        if (currentCrdmLocation === 'top') {
            if (key === 'PageUp') targetPos = 0;
            else targetPos = 100;
        } else {
            if (key === 'PageUp') targetPos = 100;
            else targetPos = 0;
        }

        // Toggle: If already moving to this target, stop.
        if (rod.autoMoveTarget === targetPos) {
            rod.autoMoveTarget = null;
            rod.isMoving = false;
            syncFastMovementButtons();
            return;
        }

        // Determine if this is a withdrawal move
        let isWithdrawal = false;
        if (currentCrdmLocation === 'top') {
            if (key === 'PageUp') isWithdrawal = true;
        } else {
            if (key === 'PageDown') isWithdrawal = true;
        }

        if (checkRodInterlock(rod, index, isWithdrawal)) {
            console.log(`Interlock: Rod "${rod.name}" withdrawal blocked.`);
            playInterlockSound();
            return;
        }

        rod.autoMoveTarget = targetPos;
        if (currentCrdmLocation === 'top') {
            if (key === 'PageUp') {
                rod.autoMoveSpeed = rod.driveSpeed || 5.0;
            } else {
                rod.autoMoveSpeed = 100 / (rod.scramTime || 0.25);
            }
        } else { // bottom
            if (key === 'PageUp') {
                rod.autoMoveSpeed = rod.driveSpeed || 5.0;
            } else {
                rod.autoMoveSpeed = 100 / (rod.scramTime || 0.25);
            }
        }
        syncFastMovementButtons();
    };

    function syncFastMovementButtons() {
        const btnUp = document.getElementById('btnFastUp');
        const btnDown = document.getElementById('btnFastDown');
        const rod = selectedRodIndex >= 0 ? controlRods[selectedRodIndex] : null;

        if (btnUp) {
            let isMovingUp = false;
            if (rod && rod.autoMoveTarget !== null) {
                if (currentCrdmLocation === 'top') isMovingUp = (rod.autoMoveTarget === 0);
                else isMovingUp = (rod.autoMoveTarget === 100);
            }
            btnUp.innerHTML = isMovingUp ? '<span class="stop-btn-icon">■</span>' : '<div class="icon-stack"><span>▲</span><span>▲</span></div>';
        }
        if (btnDown) {
            let isMovingDown = false;
            if (rod && rod.autoMoveTarget !== null) {
                if (currentCrdmLocation === 'top') isMovingDown = (rod.autoMoveTarget === 100);
                else isMovingDown = (rod.autoMoveTarget === 0);
            }
            btnDown.innerHTML = isMovingDown ? '<span class="stop-btn-icon">■</span>' : '<div class="icon-stack"><span>▼</span><span>▼</span></div>';
        }
    }

    window.addEventListener('pointerup', window.stopRodMove);
    window.addEventListener('pointercancel', window.stopRodMove);

    // Wire up central control buttons
    const bindCentralButton = (id, action, key) => {
        const btn = document.getElementById(id);
        if (btn) {
            btn.addEventListener('pointerdown', (e) => {
                e.preventDefault();
                e.stopPropagation();

                if (selectedRodIndex >= 0 && selectedRodIndex < controlRods.length) {
                    if (action === 'move') {
                        window.startRodMove(selectedRodIndex, key);
                    } else if (action === 'autoMove') {
                        window.startRodAutoMove(selectedRodIndex, key);
                    }
                } else {
                    console.warn("No rod selected or invalid index.");
                }
            });

            // For regular 'move' buttons, stop on release. 
            // For 'autoMove' (Fast Up/Down), we use toggle behavior instead of hold.
            if (action === 'move') {
                btn.addEventListener('pointerup', window.stopRodMove);
                btn.addEventListener('pointerleave', window.stopRodMove);
                btn.addEventListener('pointercancel', window.stopRodMove);
            }
        } else {
            console.error(`Central button ID ${id} not found.`);
        }
    };

    bindCentralButton('btnFastUp', 'autoMove', 'PageUp');
    bindCentralButton('btnUp', 'move', 'ArrowUp');
    bindCentralButton('btnDown', 'move', 'ArrowDown');
    bindCentralButton('btnFastDown', 'autoMove', 'PageDown');

    function renderRods() {
        const container = document.getElementById('rodControls');
        if (!container) return;

        if (container.children.length !== controlRods.length) {
            container.innerHTML = '';
            controlRods.forEach((rod, index) => {
                const rodDiv = document.createElement('div');
                rodDiv.className = 'rod-item';
                rodDiv.innerHTML = `
                    <div class="rod-name"></div>
                    <div class="rod-position-bar">
                        <div class="crdm-group">
                            <div class="crdm-housing">CRDM</div>
                        </div>
                        <div class="rod-fill"></div>
                    </div>
                    <div class="rod-value"></div>
                `;
                rodDiv.onclick = () => {
                    selectedRodIndex = index;
                    renderRods();
                    syncFastMovementButtons();
                };
                container.appendChild(rodDiv);
            });
        }

        controlRods.forEach((rod, index) => {
            const rodDiv = container.children[index];
            if (!rodDiv) return;

            rodDiv.className = `rod-item ${selectedRodIndex === index ? 'selected' : ''}`;
            
            const nameDiv = rodDiv.querySelector('.rod-name');
            if (nameDiv) nameDiv.textContent = rod.name || (index + 1);

            const housingClass = currentCrdmLocation === 'top' ? 'crdm-top' : 'crdm-bottom';
            const positionBar = rodDiv.querySelector('.rod-position-bar');
            if (positionBar) positionBar.className = `rod-position-bar ${housingClass}`;

            const housingPos = currentCrdmLocation === 'top' ? 'top: -16px; bottom: auto;' : 'bottom: -16px; top: auto;';
            const crdmGroup = rodDiv.querySelector('.crdm-group');
            if (crdmGroup) crdmGroup.style.cssText = housingPos;

            const crdmHousing = rodDiv.querySelector('.crdm-housing');
            if (crdmHousing) crdmHousing.className = `crdm-housing ${rod.isMoving ? 'active' : ''}`;

            const rodFill = rodDiv.querySelector('.rod-fill');
            if (rodFill) {
                if (currentCrdmLocation === 'top') {
                    rodFill.style.cssText = `top: 0; bottom: auto; height: ${rod.insertion}%;`;
                } else {
                    rodFill.style.cssText = `bottom: 0; top: auto; height: ${rod.insertion}%;`;
                }
            }

            const valueDiv = rodDiv.querySelector('.rod-value');
            if (valueDiv) valueDiv.textContent = `${rod.insertion.toFixed(2)}%`;
        });
    }

    const FALLBACK_REGISTRY = {
        "AGN-201K": {
            "nominalPower": 10,
            "tripSetpoints": { "power": 110, "fuelTemp": 600, "modTemp": 300 },
            "neutronGenerationTime": 0.0001,
            "delayedNeutronGroups": [...DEFAULT_6_GROUPS],
            "excessReactivity": 0.2,
            "sources": [
                { "name": "Background", "strength": 1e-6, "type": "background" }
            ],
            "detectors": [],
            "crdmLocation": "bottom",
            "controlRods": [
                { "name": "S1", "worth": 1.0, "type": "safety", "scramTime": 2.0 },
                { "name": "S2", "worth": 1.0, "type": "safety", "scramTime": 2.0 },
                { "name": "CR", "worth": 1.0, "type": "regulation", "scramTime": 2.0 },
                { "name": "FR", "worth": 0.5, "type": "regulation", "scramTime": 2.0 }
            ]
        },
        "Reactor": {
            "nominalPower": 10,
            "tripSetpoints": { "power": 110, "fuelTemp": 600, "modTemp": 300 },
            "neutronGenerationTime": 0.0001,
            "delayedNeutronGroups": [...DEFAULT_6_GROUPS],
            "excessReactivity": 0.2,
            "sources": [
                { "name": "Background", "strength": 1e-6, "type": "background" }
            ],
            "detectors": [],
            "crdmLocation": "top",
            "controlRods": [
                { "name": "1", "worth": -0.5, "type": "safety", "scramTime": 2.0 },
                { "name": "2", "worth": -0.5, "type": "safety", "scramTime": 2.0 },
                { "name": "C", "worth": -0.2, "type": "control", "scramTime": 2.0 },
                { "name": "F", "worth": -0.05, "type": "control", "scramTime": 2.0 },
                { "name": "G", "worth": -0.05, "type": "control", "scramTime": 2.0 },
                { "name": "H", "worth": -0.05, "type": "control", "scramTime": 2.0 },
                { "name": "ROD-P", "worth": 0.1, "type": "control", "scramTime": 2.0 }
            ]
        }
    };

    // --- Natural Cubic Spline Interpolation Class ---
    // Provides C2 continuity (smooth second derivatives)
    class NaturalCubicSpline {
        constructor(x, y) {
            const n = x.length - 1; // number of intervals
            this.x = x;
            this.y = y;

            const h = new Array(n);
            for (let i = 0; i < n; i++) h[i] = x[i + 1] - x[i];

            // Tridiagonal matrix setup for second derivatives (z)
            // A * z = B
            const size = n - 1;
            if (size <= 0) {
                this.z = new Array(n + 1).fill(0);
                return;
            }

            const a = new Array(size);
            const b = new Array(size);
            const c = new Array(size);
            const d = new Array(size);

            for (let i = 0; i < size; i++) {
                const idx = i + 1;
                b[i] = 2 * (h[idx - 1] + h[idx]);
                if (i > 0) a[i] = h[idx - 1];
                if (i < size - 1) c[i] = h[idx];
                d[i] = 6 * ((y[idx + 1] - y[idx]) / h[idx] - (y[idx] - y[idx - 1]) / h[idx - 1]);
            }

            // Thomas Algorithm to solve tridiagonal system
            for (let i = 1; i < size; i++) {
                const m = a[i] / b[i - 1];
                b[i] = b[i] - m * c[i - 1];
                d[i] = d[i] - m * d[i - 1];
            }

            const sol_z = new Array(size);
            sol_z[size - 1] = d[size - 1] / b[size - 1];
            for (let i = size - 2; i >= 0; i--) {
                sol_z[i] = (d[i] - c[i] * sol_z[i + 1]) / b[i];
            }

            this.z = new Array(n + 1);
            this.z[0] = 0;
            this.z[n] = 0;
            for (let i = 0; i < size; i++) this.z[i + 1] = sol_z[i];

            // Pre-calculate coefficients for each interval
            this.coeffs = new Array(n);
            for (let j = 0; j < n; j++) {
                this.coeffs[j] = {
                    a: y[j],
                    b: (y[j + 1] - y[j]) / h[j] - (this.z[j + 1] + 2 * this.z[j]) * h[j] / 6,
                    c: this.z[j] / 2,
                    d: (this.z[j + 1] - this.z[j]) / (6 * h[j])
                };
            }
        }

        interpolate(val) {
            const x = this.x;
            const n = x.length - 1;

            if (val <= x[0]) return this.y[0];
            if (val >= x[n]) return this.y[n];

            // Binary search for the correct interval
            let low = 0, high = n - 1;
            let j = 0;
            while (low <= high) {
                const mid = Math.floor((low + high) / 2);
                if (val < x[mid]) high = mid - 1;
                else if (val > x[mid + 1]) low = mid + 1;
                else { j = mid; break; }
            }

            const dx = val - x[j];
            const co = this.coeffs[j];
            return co.a + co.b * dx + co.c * Math.pow(dx, 2) + co.d * Math.pow(dx, 3);
        }
    }

    function calculateReactivity() {
        let totalLoss = 0;
        controlRods.forEach(rod => {
            const f = rod.insertion; // Percentage 0-100
            let worthProgress = f / 100.0; // Linear default

            if (rod.interpolator) {
                worthProgress = rod.interpolator.interpolate(f);
            } else if (rod.worthProfile === 'sine') {
                const insFrac = f / 100.0;
                worthProgress = insFrac - Math.sin(2 * Math.PI * insFrac) / (2 * Math.PI);
            }

            if (rod.worth < 0) {
                // Absorber: Loss occurs when INSERTED (worthProgress)
                totalLoss += Math.abs(rod.worth) * worthProgress;
            } else {
                // Fuel: Loss occurs when WITHDRAWN (1 - worthProgress)
                totalLoss += rod.worth * (1.0 - worthProgress);
            }
        });

        // Add Thermal Feedback
        let feedbackRho = 0;
        if (thermalConfig && thermalConfig.referenceTemperature !== undefined) {
            const refT = thermalConfig.referenceTemperature;

            if (thermalConfig.fuel && thermalConfig.fuel.mass > 0.001 && thermalConfig.fuel.reactivityCoefficient !== undefined) {
                feedbackRho += thermalConfig.fuel.reactivityCoefficient * (fuelTemperature - (thermalConfig.fuel.temperature !== undefined ? thermalConfig.fuel.temperature : refT));
            }
            if (thermalConfig.moderator && thermalConfig.moderator.mass > 0.001 && thermalConfig.moderator.reactivityCoefficient !== undefined) {
                feedbackRho += thermalConfig.moderator.reactivityCoefficient * (moderatorTemperature - (thermalConfig.moderator.temperature !== undefined ? thermalConfig.moderator.temperature : refT));
            }
            if (thermalConfig.coolant && thermalConfig.coolant.mass > 0.001 && thermalConfig.coolant.reactivityCoefficient !== undefined) {
                feedbackRho += thermalConfig.coolant.reactivityCoefficient * (coolantTemperature - (thermalConfig.coolant.temperature !== undefined ? thermalConfig.coolant.temperature : refT));
            }
            if (thermalConfig.reflector && thermalConfig.reflector.mass > 0.001 && thermalConfig.reflector.reactivityCoefficient !== undefined) {
                feedbackRho += thermalConfig.reflector.reactivityCoefficient * (reflectorTemperature - (thermalConfig.reflector.temperature !== undefined ? thermalConfig.reflector.temperature : refT));
            }
            // Environment intentionally excluded from reactivity per user request
        }

        return excessRho - totalLoss + feedbackRho;
    }

    function loadReactorConfig(reactorName, silent = false) {
        try {
            if (!reactorName) { if (!silent) alert('Please enter a Reactor Name.'); return; }
            let registry = window.REACTOR_CONFIG_REGISTRY;
            if (!registry) {
                console.warn("REACTOR_CONFIG_REGISTRY missing. Using FALLBACK_REGISTRY.");
                if (typeof FALLBACK_REGISTRY !== 'undefined') {
                    registry = FALLBACK_REGISTRY;
                } else {
                    throw new Error("Both REACTOR_CONFIG_REGISTRY and FALLBACK_REGISTRY are missing.");
                }
            }
            if (registry && registry[reactorName]) {
                const config = registry[reactorName];
                const nominalPowerEl = document.getElementById('nominalPower');
                if (config.nominalPower !== undefined && nominalPowerEl) {
                    nominalPowerEl.value = config.nominalPower;
                    nominalPower = config.nominalPower;
                }
                if (config.tripSetpoints !== undefined) {
                    tripSetpoints = config.tripSetpoints;
                } else {
                    tripSetpoints = { power: 110 }; // Default
                }
                if (config.neutronGenerationTime !== undefined) neutronGenerationTime = config.neutronGenerationTime;
                // Legacy 1-group inputs removed from DOM, skipping updates for delayedNeutronFraction and precursorDecayConstant

                // Load 6-group data if exists, else use standard default
                if (config.delayedNeutronGroups && Array.isArray(config.delayedNeutronGroups) && config.delayedNeutronGroups.length === 6) {
                    delayedNeutronGroups = JSON.parse(JSON.stringify(config.delayedNeutronGroups));
                } else {
                    delayedNeutronGroups = JSON.parse(JSON.stringify(DEFAULT_6_GROUPS));
                }

                thermalConfig = config; // Now use the entire config as thermalConfig for convenience

                // Provide sensible defaults for missing components to avoid crashes
                if (!thermalConfig.moderator) {
                    thermalConfig.moderator = { mass: 0.0, cp: 1.0, reactivityCoefficient: 0.0 };
                }
                if (!thermalConfig.coolant) {
                    thermalConfig.coolant = { mass: 0.0, cp: 1.0, reactivityCoefficient: 0.0, maxFlowRate: 0.0, inletTemp: thermalConfig.referenceTemperature !== undefined ? thermalConfig.referenceTemperature : 20.0 };
                }

                // Read pump time constant (replaces old linear rampRate)
                // pumpTimeConstant [s]: time constant for exponential pump inertia model
                // If not defined, defaults to 5.0 seconds in the physics loop
                // (massFlowRampRate kept for backward compatibility but no longer used)
                massFlowRampRate = 0; // Deprecated - kept to avoid reference errors
                isPumpOn = false;
                targetMassFlowRate = 0.0;
                currentMassFlowRate = 0.0;
                const fMaxBtn = document.getElementById('coolantFlowMaxBtn');
                const fMinBtn = document.getElementById('coolantFlowMinBtn');
                if (fMaxBtn) fMaxBtn.classList.remove('active');
                if (fMinBtn) fMinBtn.classList.remove('active');
                if (!thermalConfig.heatTransfer) {
                    thermalConfig.heatTransfer = {};
                }
                const ht = thermalConfig.heatTransfer;
                if (!ht.fuelToMod) ht.fuelToMod = { h: 0, area: 0 };
                if (!ht.fuelToCool) ht.fuelToCool = { h: 0, area: 0 };
                if (!ht.modToCool) ht.modToCool = { h: 0, area: 0 };
                // Conditionally hide T_m, T_c, T_out based on mass thresholds
                const mGrp = document.getElementById('tempMGroup');
                const cGrp = document.getElementById('tempCGroup');
                const outGrp = document.getElementById('tempOutGroup');
                const rGrp = document.getElementById('tempRGroup');

                const hasMod = thermalConfig.moderator && thermalConfig.moderator.mass > 0.001;
                const hasCool = thermalConfig.coolant && thermalConfig.coolant.mass > 0.001;
                const hasRef = thermalConfig.reflector && thermalConfig.reflector.mass > 0.001;
                const hasEnv = thermalConfig.environment && thermalConfig.environment.mass > 0.001;

                if (mGrp) mGrp.style.display = (hasMod) ? 'flex' : 'none';
                if (cGrp) cGrp.style.display = (hasCool) ? 'flex' : 'none';
                if (outGrp) outGrp.style.display = (hasCool) ? 'flex' : 'none';
                if (rGrp) rGrp.style.display = (hasRef) ? 'flex' : 'none';

                // --- Dynamic Chart Selector Population ---
                const chartSelect = document.getElementById('topLeftChartSelect');
                if (chartSelect) {
                    const extraComponents = [hasMod, hasRef, hasEnv].filter(x => x).length;
                    
                    if (extraComponents >= 1 && hasCool) {
                        chartSelect.innerHTML = `
                            <option value="source" style="color: #22d3ee; background: #0f172a;">Total Source</option>
                            <option id="optCompTemp" value="compTemp" style="color: #8b5cf6; background: #0f172a;">Component Temp.</option>
                            <option id="optCoolTemp" value="coolTemp" style="color: #3b82f6; background: #0f172a;">Coolant Temp.</option>
                        `;
                    } else {
                        chartSelect.innerHTML = `
                            <option value="source" style="color: #22d3ee; background: #0f172a;">Total Source</option>
                            <option value="temperature" style="color: #8b5cf6; background: #0f172a;">Temperature</option>
                        `;
                    }
                    chartSelect.value = 'source';
                    updateChartVisibility('source');
                }
                if (tempChart) {
                    const modMass = config.moderator && config.moderator.mass ? config.moderator.mass : 0;
                    const coolMass = config.coolant && config.coolant.mass ? config.coolant.mass : 0;
                    const refMass = config.reflector && config.reflector.mass ? config.reflector.mass : 0;
                    // T_m: dataset index 1 - hide if moderator mass <= 1g (0.001 kg)
                    tempChart.data.datasets[1].hidden = (modMass <= 0.001);
                    // T_in: dataset index 2 - hide if coolant mass <= 1g (0.001 kg)
                    tempChart.data.datasets[2].hidden = (coolMass <= 0.001);
                    // T_c: dataset index 3 - hide if coolant mass <= 1g (0.001 kg)
                    tempChart.data.datasets[3].hidden = (coolMass <= 0.001);
                    // T_out: dataset index 4 - hide if coolant mass <= 1g (0.001 kg)
                    tempChart.data.datasets[4].hidden = (coolMass <= 0.001);
                    tempChart.update('none');

                    // Conditionally hide digital displays
                    const tmGroup = document.getElementById('tempMGroup');
                    if (tmGroup) tmGroup.style.display = (modMass <= 0.001) ? 'none' : 'flex';

                    const tcGroup = document.getElementById('tempCGroup');
                    if (tcGroup) tcGroup.style.display = (coolMass <= 0.001) ? 'none' : 'flex';

                    const toutGroup = document.getElementById('tempOutGroup');
                    if (toutGroup) toutGroup.style.display = (coolMass <= 0.001) ? 'none' : 'flex';

                    // Conditionally show/hide coolant control panel
                    const coolantPanel = document.getElementById('coolantControlSection');
                    if (coolantPanel) coolantPanel.style.display = (coolMass <= 0.001) ? 'none' : 'block';

                    // Conditionally show/hide flow chart option
                    const topChartSelect = document.getElementById('topRightChartSelect');
                    if (topChartSelect) {
                        const flowOption = topChartSelect.querySelector('option[value="flow"]');
                        if (flowOption) {
                            if (coolMass <= 0.001) {
                                flowOption.style.display = 'none';
                                flowOption.disabled = true;
                                if (topChartSelect.value === 'flow') {
                                    topChartSelect.value = 'detector';
                                    if (typeof updateRightChartVisibility === 'function') updateRightChartVisibility('detector');
                                }
                            } else {
                                flowOption.style.display = '';
                                flowOption.disabled = false;
                            }
                        }
                    }
                }

                if (thermalConfig.coolant && thermalConfig.coolant.mass > 0.001 && thermalConfig.coolant.inletTemp !== undefined) {
                    inletTemperature = thermalConfig.coolant.inletTemp;
                } else {
                    inletTemperature = thermalConfig.referenceTemperature !== undefined ? thermalConfig.referenceTemperature : 20.0;
                }

                // Initialize component temperatures from their respective config properties, fallback to inletTemperature
                fuelTemperature = (thermalConfig.fuel && thermalConfig.fuel.temperature !== undefined) ? thermalConfig.fuel.temperature : inletTemperature;
                moderatorTemperature = (thermalConfig.moderator && thermalConfig.moderator.temperature !== undefined) ? thermalConfig.moderator.temperature : inletTemperature;
                coolantTemperature = (thermalConfig.coolant && thermalConfig.coolant.temperature !== undefined) ? thermalConfig.coolant.temperature : inletTemperature;
                reflectorTemperature = (thermalConfig.reflector && thermalConfig.reflector.temperature !== undefined) ? thermalConfig.reflector.temperature : inletTemperature;
                environmentTemperature = (thermalConfig.environment && thermalConfig.environment.temperature !== undefined) ? thermalConfig.environment.temperature : inletTemperature;
                outletTemperature = coolantTemperature;

                ddrcsConfig = config.DDRCS || { samplingWindow: 1.0 };

                // New Source Calculation Properties
                powerConversionFactor = config.powerConversionFactor || 1.0e-9;

                signalHistoryBuffer = [];

                if (config.sources && Array.isArray(config.sources)) {
                    neutronSources = config.sources.map(s => ({
                        ...s,
                        active: s.type === 'background',
                        currentStrength: s.type === 'background' ? s.strength : 0,
                        insertionTime: s.insertionTime || 5.0,
                        withdrawalTime: s.withdrawalTime || 3.0
                    }));
                } else { neutronSources = [{ name: 'Background', strength: 1e-6, type: 'background', active: true, currentStrength: 1e-6 }]; }
                renderSourceControls();

                if (config.excessReactivity !== undefined) excessRho = config.excessReactivity;

                // Set currentCrdmLocation ('top'/'bottom')
                currentCrdmLocation = (config.crdmLocation === 'bottom') ? 'bottom' : 'top';

                if (config.controlRods && Array.isArray(config.controlRods)) {
                    controlRods = [];
                    config.controlRods.forEach(rodConfig => {
                        const rod = {
                            ...rodConfig,
                            insertion: (rodConfig.worth > 0 ? 0 : 100),
                            interpolator: null,
                            driveSpeed: rodConfig.driveSpeed || 5.0,
                            autoMoveTarget: null,
                            autoMoveSpeed: 0
                        };

                        // Validate worthProfile if it's a table
                        if (Array.isArray(rodConfig.worthProfile)) {
                            const table = rodConfig.worthProfile;
                            let errorMsg = "";

                            // 1. Boundary Check
                            if (table[0][0] !== 0 || table[0][1] !== 0) errorMsg += `- Profile must start at [0, 0]. Found [${table[0]}].\n`;
                            if (table[table.length - 1][0] !== 100 || table[table.length - 1][1] !== 1.0)
                                errorMsg += `- Profile must end at [100, 1.0]. Found [${table[table.length - 1]}].\n`;

                            // 2. Ordering & Monotonicity
                            for (let i = 0; i < table.length - 1; i++) {
                                if (table[i + 1][0] <= table[i][0]) errorMsg += `- X values must be strictly increasing. Violation at index ${i}.\n`;
                                if (table[i + 1][1] < table[i][1]) errorMsg += `- Y values must be non-decreasing. Violation at index ${i}.\n`;
                            }

                            if (errorMsg) {
                                console.error(`Invalid worthProfile for rod "${rod.name}":\n${errorMsg}\nFalling back to linear.`);
                                if (!silent) alert(`Invalid worthProfile for rod "${rod.name}":\n${errorMsg}\nFalling back to linear model.`);
                            } else {
                                const xs = table.map(p => p[0]);
                                const ys = table.map(p => p[1]);
                                rod.interpolator = new NaturalCubicSpline(xs, ys);
                            }
                        }
                        controlRods.push(rod);
                    });

                    // Calculate Dynamic Chart Bounds
                    vMax = excessRho;
                    vMin = excessRho;
                    controlRods.forEach(rod => {
                        if (rod.worth > 0) vMin -= rod.worth;
                        else if (rod.worth < 0) vMin += rod.worth;
                    });
                    applyZoom('rho');
                } else {
                    controlRods = [];
                }

                if (config.detectors && Array.isArray(config.detectors)) {
                    detectors.length = 0;
                    config.detectors.forEach(d => detectors.push({
                        ...d,
                        active: false,
                        data: [],
                        totalCounts: 0,
                        elapsedTime: 0,
                        isCounting: false
                    }));
                } else {
                    detectors.length = 0;
                    detectors.push({
                        name: 'Excore A',
                        active: false,
                        data: [],
                        totalCounts: 0,
                        elapsedTime: 0,
                        isCounting: false
                    });
                }

                // Set active detector UI state
                const primaryIdx = detectors.findIndex(d => d.primary);
                if (primaryIdx !== -1) {
                    detectors[primaryIdx].active = true;
                } else if (detectors.length > 0) {
                    detectors[0].active = true;
                }

                // Identify the reference detector for Operator POV calculations
                primaryDetector = detectors.find(d => d.primary);
                if (!primaryDetector) {
                    // Fallback: use minimum noise level
                    primaryDetector = detectors.reduce((min, cur) => {
                        const minNoise = (min && min.fixedNoise !== undefined) ? min.fixedNoise : Infinity;
                        const curNoise = (cur && cur.fixedNoise !== undefined) ? cur.fixedNoise : Infinity;
                        return (curNoise < minNoise) ? cur : min;
                    }, detectors[0]);
                }

                renderDetectorControls();

                // POV Mode Handling
                const omniMode = config.omniscientMode || "disable";
                const povSelect = document.getElementById('povSelect');
                const omniOption = povSelect ? povSelect.querySelector('option[value="omniscient"]') : null;

                if (omniMode === "disable") {
                    currentPOV = 'operator';
                    if (povSelect) povSelect.value = 'operator';
                    if (omniOption) {
                        omniOption.disabled = true;
                        omniOption.style.color = '#64748b'; // Muted grey
                    }

                    // Force dataset swap immediately
                    if (powerChart) powerChart.data.datasets[0].data = derivedPowerData;
                    if (rhoChart) {
                        rhoChart.data.datasets[0].data = derivedRhoData;
                        rhoChart.options.plugins.title.text = 'DDRCS Reactivity';
                    }
                } else {
                    // Enable Omniscient
                    if (omniOption) {
                        omniOption.disabled = false;
                        omniOption.style.color = ''; // Reset
                    }
                    // Default to operator even if omniscient is enabled
                    currentPOV = 'operator';
                    if (povSelect) povSelect.value = 'operator';

                    if (powerChart) powerChart.data.datasets[0].data = (currentPOV === 'operator') ? derivedPowerData : nData;
                    if (rhoChart) {
                        rhoChart.data.datasets[0].data = (currentPOV === 'operator') ? derivedRhoData : rhoData;
                        rhoChart.options.plugins.title.text = (currentPOV === 'operator') ? 'DDRCS Reactivity' : 'Reactivity';
                    }
                }
                if (powerChart) {
                    const hasCoolant = thermalConfig && thermalConfig.coolant && thermalConfig.coolant.mass > 0.001;
                    powerChart.data.datasets[1].hidden = !(currentPOV === 'operator' && hasCoolant);
                    powerChart.update('none');
                }
                if (rhoChart) rhoChart.update('none');

                powerScaleLevel = 4; // Explicitly force Level 4 (Max Zoom In)
                detectorScaleLevel = 6; // Explicitly force Level 6 (Max Zoom In)
                rhoScaleLevel = 0; // Explicitly force Level 0 (Zoomed Out)
                tempScaleLevel = 3; // Explicitly force Level 3 (Zoomed In)
                flowScaleLevel = 4;
                updateChartScales(false); // Apply user-defined dynamic scaling

                selectedRodIndex = 0;
                renderRods();

                // Setup Coolant Flow Button Listeners
                const coolantFlowUpBtn = document.getElementById('coolantFlowUpBtn');
                const coolantFlowDownBtn = document.getElementById('coolantFlowDownBtn');
                const coolantFlowDisplay = document.getElementById('coolantFlowDisplay');

                if (coolantFlowUpBtn && coolantFlowDownBtn && thermalConfig && thermalConfig.coolant) {
                    // Initialize to 0 on load
                    currentMassFlowRate = 0.0;
                    if (coolantFlowDisplay) coolantFlowDisplay.innerText = "0.00";

                    // Note: updateFlowDisplay is now handled by the continuous gameLoop


                    const startFlowRepeat = (dir) => {
                        if (coolantFlowRepeatInterval) return;
                        
                        // User interaction indicates the pump should be active
                        isPumpOn = true;

                        // If currently ramping (from pump toggle), any arrow click stops it here
                        if (Math.abs(targetMassFlowRate - currentMassFlowRate) > 0.05) {
                            targetMassFlowRate = currentMassFlowRate;
                            syncCoolantButtons();
                            return; 
                        }

                        const adjust = () => {
                            if (scramTriggered) {
                                stopFlowRepeat();
                                return;
                            }
                            const maxFlow = thermalConfig.coolant.maxFlowRate || 5.0;
                            // Arrows adjust the TARGET
                            const fineChk = document.getElementById('coolantFineControlCheck');
                            const step = (fineChk && fineChk.checked) ? 0.01 : 0.1;
                            targetMassFlowRate += step * dir;
                            if (targetMassFlowRate > maxFlow) targetMassFlowRate = maxFlow;
                            if (targetMassFlowRate < 0) targetMassFlowRate = 0;
                            
                            // Prevent floating point jitter
                            targetMassFlowRate = Math.round(targetMassFlowRate * 100) / 100;
                            // Note: display will be updated by gameLoop/updateDigitalDisplays
                        };

                        adjust(); // Immediate first step
                        coolantFlowRepeatInterval = setInterval(adjust, 150);
                    };

                    const stopFlowRepeat = () => {
                        if (coolantFlowRepeatInterval) {
                            clearInterval(coolantFlowRepeatInterval);
                            coolantFlowRepeatInterval = null;
                        }
                    };

                    coolantFlowUpBtn.onpointerdown = (e) => {
                        e.preventDefault();
                        if (e.button === 0) startFlowRepeat(1);
                    };
                    coolantFlowDownBtn.onpointerdown = (e) => {
                        e.preventDefault();
                        if (e.button === 0) startFlowRepeat(-1);
                    };

                    const coolantFlowMaxBtn = document.getElementById('coolantFlowMaxBtn');
                    const coolantFlowMinBtn = document.getElementById('coolantFlowMinBtn');

                    if (coolantFlowMaxBtn) {
                        coolantFlowMaxBtn.onclick = () => {
                            if (scramTriggered) return;
                            const maxFlow = thermalConfig.coolant.maxFlowRate || 5.0;
                            const margin = maxFlow * 0.001;
                            if (targetMassFlowRate === maxFlow && Math.abs(currentMassFlowRate - maxFlow) > margin) {
                                // Toggle Stop
                                targetMassFlowRate = currentMassFlowRate;
                            } else {
                                isPumpOn = true;
                                targetMassFlowRate = maxFlow;
                            }
                            syncCoolantButtons();
                        };
                    }
                    if (coolantFlowMinBtn) {
                        coolantFlowMinBtn.onclick = () => {
                            if (scramTriggered) return;
                            const maxFlow = thermalConfig.coolant.maxFlowRate || 5.0;
                            const margin = maxFlow * 0.001;
                            if (targetMassFlowRate === 0 && Math.abs(currentMassFlowRate - 0) > margin) {
                                // Toggle Stop
                                targetMassFlowRate = currentMassFlowRate;
                            } else {
                                isPumpOn = false;
                                targetMassFlowRate = 0.0;
                            }
                            syncCoolantButtons();
                        };
                    }

                    [coolantFlowUpBtn, coolantFlowDownBtn].forEach(btn => {
                        btn.onpointerup = stopFlowRepeat;
                        btn.onpointerleave = stopFlowRepeat;
                        // Prevent context menu on long press (mobile/touch)
                        btn.oncontextmenu = (e) => e.preventDefault();
                    });

                    // Setup Coolant Tin Button Listeners
                    const coolantTinUpBtn = document.getElementById('coolantTinUpBtn');
                    const coolantTinDownBtn = document.getElementById('coolantTinDownBtn');

                    if (coolantTinUpBtn && coolantTinDownBtn && thermalConfig && thermalConfig.coolant) {
                        // Initialize to config value
                        inletTemperature = (thermalConfig.coolant.inletTemp !== undefined) ? thermalConfig.coolant.inletTemp : 20.0;


                        const startTinRepeat = (dir) => {
                            if (coolantTinRepeatInterval) return;
                            const adjust = () => {
                                if (scramTriggered) {
                                    stopTinRepeat();
                                    return;
                                }
                                inletTemperature += (0.1 * dir);
                                // Prevent freezing or extreme heat
                                if (inletTemperature < 0) inletTemperature = 0;
                                if (inletTemperature > 1000) inletTemperature = 1000;
                            };
                            adjust();
                            coolantTinRepeatInterval = setInterval(adjust, 100);
                        };

                        const stopTinRepeat = () => {
                            if (coolantTinRepeatInterval) {
                                clearInterval(coolantTinRepeatInterval);
                                coolantTinRepeatInterval = null;
                            }
                        };

                        coolantTinUpBtn.onpointerdown = (e) => {
                            e.preventDefault();
                            if (e.button === 0) startTinRepeat(1);
                        };
                        coolantTinDownBtn.onpointerdown = (e) => {
                            e.preventDefault();
                            if (e.button === 0) startTinRepeat(-1);
                        };

                        [coolantTinUpBtn, coolantTinDownBtn].forEach(btn => {
                            btn.onpointerup = stopTinRepeat;
                            btn.onpointerleave = stopTinRepeat;
                            btn.oncontextmenu = (e) => e.preventDefault();
                        });
                    }
                }

                updateCoolantPanelUI();
                resetSimulation();
                // if (!silent) alert(`Loaded configuration for ${reactorName}!`);
            } else {
                console.error("Reactor configuration not found for: " + reactorName);
                alert("Reactor configuration not found for: " + reactorName);
            }
        } catch (e) {
            console.error("Critical error while loading reactor configuration:", e);
            alert(`Critical Error Loading Config:\n${e.message}\n\nPlease check reactor_configs.js for errors.`);
        }
    }


    function recalculateTotalSource() {
        let totalSourceDPS = 0;
        neutronSources.forEach(src => {
            if (src.type === 'background') totalSourceDPS += src.active ? src.strength : 0;
            else totalSourceDPS += src.currentStrength || 0;
        });

        // Conversion from DPS to S (neutrons/sec in n-units)
        // Formula: P(-1$) = S_dps * powerConversionFactor
        // Point Kinetics Steady State at -1$: P = P_nom * (S * Lambda / Beta)
        // Equating them: S_dps * powerConversionFactor = P_nom * S * Lambda / Beta
        // Solve for S: S = S_dps * (powerConversionFactor * Beta) / (P_nom * Lambda)

        const totalBeta = delayedNeutronGroups.reduce((s, g) => s + g.beta, 0);

        // Safety check for zeros
        if (nominalPower <= 0 || neutronGenerationTime <= 0) {
            S = 0;
        } else {
            const K = (powerConversionFactor * totalBeta) / (nominalPower * neutronGenerationTime);
            S = totalSourceDPS * K;
        }
    }

    const TEMP_MAX = 2000; // Base max temperature for scaling

    function applyZoom(type) {
        if (type === 'power' && powerChart) {
            const limit = powerBaseMax / Math.pow(Math.sqrt(10), powerScaleLevel);
            powerChart.options.scales.y.max = limit;
            powerChart.update('none');
        } else if (type === 'source' && sourceChart) {
            const limit = sourceBaseMax / Math.pow(Math.sqrt(10), sourceScaleLevel);
            sourceChart.options.scales.y.max = limit;
            sourceChart.update('none');
        } else if (type === 'detector' && detectorChart) {
            const limit = detectorBaseMax / Math.pow(Math.sqrt(10), detectorScaleLevel);
            detectorChart.options.scales.y.max = limit;

            // Dynamic Step Size: L0=10%, L1=5%, L2=1%, L3=0.5%, L4=0.1%
            let step = 10;
            if (detectorScaleLevel === 1) step = 5;
            else if (detectorScaleLevel === 2) step = 1;
            else if (detectorScaleLevel === 3) step = 0.5;
            else if (detectorScaleLevel === 4) step = 0.1;
            else if (detectorScaleLevel === 5) step = 0.05;
            else if (detectorScaleLevel >= 6) step = 0.02;

            detectorChart.options.scales.y.ticks.stepSize = step;
            detectorChart.update('none');
        } else if (type === 'rho' && rhoChart) {
            const totalBeta = delayedNeutronGroups.reduce((s, g) => s + g.beta, 0);
            const vMinDollars = (vMin !== undefined && !isNaN(vMin)) ? vMin / (totalBeta * 100000) : -2.0;
            const excessRhoDollars = excessRho / (totalBeta * 100000);

            // Level 0: floor(vMinDollars) - 0.5 ~ 1.0$ (Wide View)
            let limitMax = 1.0;
            let limitMin = Math.floor(vMinDollars) - 0.5;
            if (limitMin > -2.0) limitMin = -2.0; // Enforce minimum wide range for Level 0

            if (rhoScaleLevel === 1) {
                // Level 1: floor(vMinDollars/2) ~ Min(Excess*2, 1.0)
                limitMax = Math.min(excessRhoDollars * 2.0, 1.0);
                limitMin = Math.floor(vMinDollars / 2.0);
            } else if (rhoScaleLevel === 2) {
                // Level 2: Symmetric Zoom around 0$
                const bound = Math.min(excessRhoDollars * 2.0, 1.0);
                limitMax = bound;
                limitMin = -bound;
            }

            rhoChart.options.scales.y.max = limitMax;
            rhoChart.options.scales.y.min = limitMin;
            rhoChart.update('none');
        } else if (type === 'temperature') {
            const scalingFactor = Math.pow(Math.sqrt(10), tempScaleLevel);
            const yMax = TEMP_MAX / scalingFactor;
            if (tempChart) {
                tempChart.options.scales.y.max = yMax;
                tempChart.options.scales.y.min = 0;
                tempChart.update('none');
            }
            if (tempCoolantChart) {
                tempCoolantChart.options.scales.y.max = yMax;
                tempCoolantChart.options.scales.y.min = 0;
                tempCoolantChart.update('none');
            }
        } else if (type === 'flow' && flowChart) {
            let flowBaseMax = (thermalConfig && thermalConfig.coolant && thermalConfig.coolant.maxFlowRate) ? thermalConfig.coolant.maxFlowRate * 1.2 : 5.0;
            const limit = flowBaseMax / Math.pow(Math.sqrt(10), flowScaleLevel);
            flowChart.options.scales.y.max = limit;
            flowChart.update('none');
        }
    }

    function updateChartScales(allowZoomChange = false) {
        // Helper to find best scale level (0=wide, 1=mid, 2=zoom)
        const getBestLevel = (val, baseMax, maxLevel = 2) => {
            if (val <= 0) return maxLevel; // Default to most zoomed-in for zero/low power
            // Levels: L0 = baseMax, L1 = baseMax/sqrt(10), L2 = baseMax/10, L3 = baseMax/(10*sqrt(10))
            for (let i = maxLevel; i >= 0; i--) {
                const limit = baseMax / Math.pow(Math.sqrt(10), i);
                if (val < limit * 0.75) return i; // Use 75% threshold for hysteresis
            }
            return 0;
        };

        // 1. Power Chart
        const nominalPowerF = nominalPower || 10;
        const tripF = (tripSetpoints && tripSetpoints.power) ? tripSetpoints.power : 110;
        powerBaseMax = Math.max(nominalPowerF * 1.2, (tripF / 100) * nominalPowerF);

        // Auto-select level based on current power ONLY if allowed
        /*
        if (allowZoomChange) {
            const currentP = n * nominalPowerF;
            powerScaleLevel = getBestLevel(currentP, powerBaseMax);
        }
        */
        applyZoom('power');

        // 3. Source Chart
        let totalS = 0;
        neutronSources.forEach(src => totalS += src.strength);
        sourceBaseMax = (totalS > 0 ? totalS : 1e-6) * 1.2;

        // Auto-select level based on current source strength ONLY
        if (allowZoomChange) {
            sourceScaleLevel = getBestLevel(dynamicS, sourceBaseMax);
        }
        applyZoom('source');

        // 4. Detector Chart
        if (detectors.length > 0) {
            detectorBaseMax = (powerBaseMax / nominalPowerF) * 100;
            /*
            if (allowZoomChange) {
                const activeDet = detectors.find(d => d.active) || detectors[0];
                const currentDetSignal = (n * 100); // Use approximate current for leveling
                detectorScaleLevel = getBestLevel(currentDetSignal, detectorBaseMax);
            }
            */
            applyZoom('detector');
        }

        // 5. Rho Chart
        // 5. Rho Chart
        /* 
        // CRITICAL: Auto-scaling disabled to prevent unwanted "Zoom In"
        if (allowZoomChange) {
            const totalBetaZ = delayedNeutronGroups.reduce((s, g) => s + g.beta, 0);
            const effR = ((currentPOV === 'operator') ? lastDerivedRhoPCM : currentRhoPCM) / (totalBetaZ * 100000);
            const bound = (excessRho / (totalBetaZ * 100000)) * 2.0; // excessRho is now PCM
            if (Math.abs(effR) < Math.min(bound, 1.0) / 1.2) rhoScaleLevel = 2;
            else if (effR < 1.0 / 1.2 && effR > (vMin / 2.0) / 1.2) rhoScaleLevel = 1;
            else rhoScaleLevel = 0;
        }
        */
        applyZoom('rho');

        // 6. Flow Chart
        if (flowChart) {
            if (allowZoomChange) {
                const fBaseMax = (thermalConfig && thermalConfig.coolant && thermalConfig.coolant.maxFlowRate) ? thermalConfig.coolant.maxFlowRate * 1.2 : 5.0;
                let currentFlow = 0;
                if (typeof currentMassFlowRate !== 'undefined') currentFlow = currentMassFlowRate;
                flowScaleLevel = getBestLevel(currentFlow, fBaseMax, 2);
            }
            applyZoom('flow');
        }

        // 7. Temperature Chart
        if (tempChart) {
            if (allowZoomChange) {
                const maxTemp = Math.max(
                    fuelTempData.length > 0 ? fuelTempData[fuelTempData.length - 1].y : 0,
                    modTempData.length > 0 ? modTempData[modTempData.length - 1].y : 0,
                    coolTempData.length > 0 ? coolTempData[coolTempData.length - 1].y : 0,
                    coolOutTempData.length > 0 ? coolOutTempData[coolOutTempData.length - 1].y : 0,
                    coolInTempData.length > 0 ? coolInTempData[coolInTempData.length - 1].y : 0
                );
                tempScaleLevel = getBestLevel(maxTemp, TEMP_MAX, 3); // Max level 3 for temperature
            }
            applyZoom('temperature');
        }
    }

    const loadConfigBtn = document.getElementById('loadConfigBtn');
    if (loadConfigBtn) {
        loadConfigBtn.addEventListener('click', () => {
            const reactorName = document.getElementById('reactorName').value.trim();
            loadReactorConfig(reactorName);
        });
    }

    document.getElementById('toggleBtn').addEventListener('click', toggleSimulation);
    document.getElementById('resetBtn').addEventListener('click', resetSimulation);
    document.getElementById('scramBtn').addEventListener('click', () => {
        if (!isRunning || scramTriggered) return;
        scramTriggered = true;
        scramCause = "manual";
        const status = document.getElementById('simStatus');
        if (status) { status.textContent = "SCRAMMED"; status.className = "status-badge scram"; }
    });

    const fsBtn = document.getElementById('fullscreenBtn');
    if (fsBtn) fsBtn.addEventListener('click', () => { if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(e => console.log(e)); else document.exitFullscreen(); });

    function canZoomIn(type, nextLevel) {
        // Predictive check: If we zoom in to 'nextLevel', does the current value exceed limit/1.2?
        const factor = Math.pow(Math.sqrt(10), nextLevel);

        if (type === 'power' && powerChart) {
            const proposedMax = powerBaseMax / factor;
            const currentVal = n * nominalPower;
            return currentVal <= proposedMax / 1.2;
        } else if (type === 'source' && sourceChart) {
            const proposedMax = sourceBaseMax / factor;
            let totalSource = 0;
            neutronSources.forEach(src => {
                if (src.type === 'background') totalSource += src.active ? src.strength : 0;
                else totalSource += src.currentStrength || 0;
            });
            return totalSource <= proposedMax / 1.2;
        } else if (type === 'detector' && detectorChart) {
            const proposedMax = detectorBaseMax / factor;
            const signal = n * 100;
            return signal <= proposedMax / 1.2;
        } else if (type === 'rho' && rhoChart) {
            // Rho zoom levels are custom, not sqrt(10)
            const totalBetaZ = delayedNeutronGroups.reduce((s, g) => s + g.beta, 0);
            const effRho = ((currentPOV === 'operator') ? lastDerivedRhoPCM : currentRhoPCM) / (totalBetaZ * 100000);
            const vMinDollars = vMin / (totalBetaZ * 100000);
            const excessRhoDollars = excessRho / (totalBetaZ * 100000);

            let nextMax = 1.0;
            let nextMin = Math.floor(vMinDollars) - 0.5;
            if (nextMin > -2.0) nextMin = -2.0;
            if (nextLevel === 1) {
                nextMax = Math.min(excessRhoDollars * 2.0, 1.0);
                nextMin = Math.floor(vMinDollars / 2.0);
            } else if (nextLevel === 2) {
                const bound = Math.min(excessRhoDollars * 2.0, 1.0);
                nextMax = bound;
                nextMin = -bound;
            }
            return effRho <= nextMax && effRho >= nextMin;
        } else if (type === 'temperature' && tempChart) {
            const proposedMax = TEMP_MAX / Math.pow(Math.sqrt(10), nextLevel);
            const maxTemp = Math.max(
                fuelTempData.length > 0 ? fuelTempData[fuelTempData.length - 1].y : 0,
                modTempData.length > 0 ? modTempData[modTempData.length - 1].y : 0,
                coolTempData.length > 0 ? coolTempData[coolTempData.length - 1].y : 0,
                coolOutTempData.length > 0 ? coolOutTempData[coolOutTempData.length - 1].y : 0,
                coolInTempData.length > 0 ? coolInTempData[coolInTempData.length - 1].y : 0
            );
            return maxTemp <= proposedMax * 0.9; // Allow some buffer
        }
        return true;
    }

    const setupScaleButtons = (upId, downId, getLevel, setLevel, type, maxLevel = 2) => {
        const upBtn = document.getElementById(upId); // ▲
        const downBtn = document.getElementById(downId); // ▼
        // ▲ (Up) should zoom OUT (decrease level)
        if (upBtn) upBtn.addEventListener('click', () => {
            const c = getLevel();
            if (c > 0) {
                setLevel(c - 1);
                applyZoom(type);
            }
            upBtn.blur(); // Remove focus to prevent keyboard accumulation
        });
        // ▼ (Down) should zoom IN (increase level)
        if (downBtn) downBtn.addEventListener('click', () => {
            const c = getLevel();
            if (c < maxLevel) {
                if (canZoomIn(type, c + 1)) {
                    setLevel(c + 1);
                    applyZoom(type);
                } else {
                    // Visual feedback or ignore?
                    console.log("Zoom blocked: value too high for next level.");
                }
            }
            downBtn.blur(); // Remove focus to prevent keyboard accumulation
        });
    };
    setupScaleButtons('detectorScaleUp', 'detectorScaleDown', () => detectorScaleLevel, (v) => detectorScaleLevel = v, 'detector', 6);
    setupScaleButtons('sourceScaleUp', 'sourceScaleDown', () => sourceScaleLevel, (v) => sourceScaleLevel = v, 'source');
    setupScaleButtons('powerScaleUp', 'powerScaleDown', () => powerScaleLevel, (v) => powerScaleLevel = v, 'power', 4);
    setupScaleButtons('rhoScaleUp', 'rhoScaleDown', () => rhoScaleLevel, (v) => rhoScaleLevel = v, 'rho');
    setupScaleButtons('tempScaleUp', 'tempScaleDown', () => tempScaleLevel, (v) => tempScaleLevel = v, 'temperature', 3);
    setupScaleButtons('flowScaleUp', 'flowScaleDown', () => flowScaleLevel, (v) => flowScaleLevel = v, 'flow', 4);


    function playTripAlarm() {
        if (tripAlarmInterval) return;
        try {
            const AudioContext = window.AudioContext || window.webkitAudioContext;
            if (!AudioContext) return;
            alarmAudioCtx = new AudioContext();

            const triggerPulse = () => {
                try {
                    const now = alarmAudioCtx.currentTime;
                    const freq = 200; // Updated frequency per user request (200Hz)

                    // Low-pass filter for the "thud" effect
                    const filter = alarmAudioCtx.createBiquadFilter();
                    filter.type = 'lowpass';
                    filter.frequency.setValueAtTime(500, now);
                    filter.Q.setValueAtTime(5, now);
                    filter.connect(alarmAudioCtx.destination);

                    // Maximized Volume: Sawtooth for the "bite" (filtered)
                    const osc1 = alarmAudioCtx.createOscillator();
                    const gain1 = alarmAudioCtx.createGain();
                    osc1.type = 'sawtooth';
                    osc1.frequency.setValueAtTime(freq, now);
                    gain1.gain.setValueAtTime(0.5, now);
                    gain1.gain.linearRampToValueAtTime(0, now + 2.5); // 2.5 second duration
                    osc1.connect(gain1);
                    gain1.connect(filter);

                    // Maximized Volume: Triangle for the "body"
                    const osc2 = alarmAudioCtx.createOscillator();
                    const gain2 = alarmAudioCtx.createGain();
                    osc2.type = 'triangle';
                    osc2.frequency.setValueAtTime(freq, now);
                    gain2.gain.setValueAtTime(0.7, now);
                    gain2.gain.linearRampToValueAtTime(0, now + 2.5); // 2.5 second duration
                    osc2.connect(gain2);
                    gain2.connect(alarmAudioCtx.destination);

                    osc1.start();
                    osc2.start();
                    osc1.stop(now + 2.55);
                    osc2.stop(now + 2.55);
                } catch (err) {
                    console.warn("Alarm step failed:", err);
                }
            };

            // Trigger immediately and then start interval
            triggerPulse();
            tripAlarmInterval = setInterval(triggerPulse, 3000); // 2.5s on + 0.5s off = 3-second cycle
        } catch (e) {
            console.warn("Could not start trip alarm:", e);
        }
    }

    function stopTripAlarm() {
        if (tripAlarmInterval) {
            clearInterval(tripAlarmInterval);
            tripAlarmInterval = null;
        }
        if (alarmAudioCtx) {
            alarmAudioCtx.close().catch(() => { });
            alarmAudioCtx = null;
        }
    }

    function playInterlockSound() {
        try {
            const AudioContext = window.AudioContext || window.webkitAudioContext;
            if (!AudioContext) return;
            const audioCtx = new AudioContext();

            const playNote = (freq, startTime, duration) => {
                const osc = audioCtx.createOscillator();
                const gain = audioCtx.createGain();
                osc.type = 'sine';
                osc.frequency.setValueAtTime(freq, startTime);
                gain.gain.setValueAtTime(0.1, startTime);
                gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
                osc.connect(gain);
                gain.connect(audioCtx.destination);
                osc.start(startTime);
                osc.stop(startTime + duration);
            };

            const now = audioCtx.currentTime;
            playNote(880, now, 0.12); // Single Ding
        } catch (e) {
            console.warn("Audio feedback failed:", e);
        }
    }

    window.addEventListener('keydown', (e) => {
        if (!isRunning || scramTriggered) return;

        // Remove focus from any elements to prevent accidental triggering or blocking
        if (document.activeElement && (document.activeElement.tagName === 'BUTTON' || document.activeElement.tagName === 'INPUT')) {
            document.activeElement.blur();
        }

        const fineChk = document.getElementById('fineControlCheck');
        let step = (fineChk && fineChk.checked) ? 0.01 : 0.1;

        if (selectedRodIndex < 0 || selectedRodIndex >= controlRods.length) {
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') e.preventDefault();
            return;
        }

        const rod = controlRods[selectedRodIndex];
        let interlockActive = false;

        if (rod.type === 'control') {
            // Control rods depend on ALL safety rods being in operational position (Absorber Out/0%, Fuel In/100%)
            interlockActive = controlRods.some(r => {
                if (r.type !== 'safety') return false;
                if (r.worth < 0) return r.insertion > 0; // Absorber must be fully withdrawn (0%)
                if (r.worth > 0) return r.insertion < 100; // Fuel must be fully inserted (100%)
                return false;
            });
        } else if (rod.type === 'safety') {
            for (let j = 0; j < selectedRodIndex; j++) {
                const r = controlRods[j];
                if (r.type === 'safety') {
                    if (r.worth < 0 && r.insertion > 0) interlockActive = true;
                    if (r.worth > 0 && r.insertion < 100) interlockActive = true;
                }
                if (interlockActive) break;
            }
        }

        if (interlockActive) {
            console.log(`Interlock: Rod "${rod.name}" operation blocked.`);
            playInterlockSound();
            return;
        }

        // Direction Logic
        // Top-Entry (dir > 0): Up = Withdraw (Ins-), Down = Insert (Ins+)
        // Bottom-Entry (dir < 0): Up = Insert (Ins+), Down = Withdraw (Ins-)

        // Automatic Movement (Page Up / Page Down)
        if (e.key === 'PageUp' || e.key === 'PageDown') {
            e.preventDefault();
            rod.autoMoveTarget = null; // Clear previous

            if (currentCrdmLocation === 'top') {
                if (e.key === 'PageUp') {
                    rod.autoMoveTarget = 0; // Withdraw (Top-Entry)
                    rod.autoMoveSpeed = rod.driveSpeed || 5.0;
                } else {
                    rod.autoMoveTarget = 100; // Insert (Top-Entry)
                    rod.autoMoveSpeed = 100 / (rod.scramTime || 0.25);
                }
            } else { // bottom
                if (e.key === 'PageUp') {
                    rod.autoMoveTarget = 100; // Insert (Bottom-Entry)
                    rod.autoMoveSpeed = rod.driveSpeed || 5.0;
                } else {
                    rod.autoMoveTarget = 0; // Withdraw (Bottom-Entry)
                    rod.autoMoveSpeed = 100 / (rod.scramTime || 0.25);
                }
            }
            syncFastMovementButtons();
            return;
        }

        let delta = 0;
        if (currentCrdmLocation === 'top') {
            if (e.key === 'ArrowUp') delta = -step; // Withdraw
            else if (e.key === 'ArrowDown') delta = step; // Insert
        } else {
            // Bottom-Entry: Up = Insert (Ins+), Down = Withdraw (Ins-)
            if (e.key === 'ArrowUp') delta = step; // Insert
            else if (e.key === 'ArrowDown') delta = -step; // Withdraw
        }

        if (delta !== 0) {
            if (rod.autoMoveTarget !== null) {
                rod.autoMoveTarget = null; // Cancel auto-movement on manual input
                syncFastMovementButtons();
            }
            rod.insertion = Math.max(0, Math.min(100, rod.insertion + delta));

            // Highlight CRDM while moving
            rod.isMoving = true;
            if (rod.movementTimeout) clearTimeout(rod.movementTimeout);
            rod.movementTimeout = setTimeout(() => {
                rod.isMoving = false;
                renderRods();
            }, 250);
        }

        currentRhoPCM = calculateReactivity();
        renderRods();
        refreshUI(true);
    });

    const fineControlCheck = document.getElementById('fineControlCheck');
    if (fineControlCheck) {
        fineControlCheck.addEventListener('change', (e) => {
            currentRodStep = e.target.checked ? 0.01 : 0.1;
            e.target.blur();
            renderRods();
        });
    }

    // Final Init
    const registryLocal = window.REACTOR_CONFIG_REGISTRY || FALLBACK_REGISTRY;
    const defaultReactorNameLocal = registryLocal ? Object.keys(registryLocal)[0] : "Reactor";

    if (registryLocal) {
        const nameSelect = document.getElementById('reactorName');
        if (nameSelect) {
            Object.keys(registryLocal).forEach(name => {
                const opt = document.createElement('option');
                opt.value = name;
                opt.textContent = name;
                nameSelect.appendChild(opt);
            });
            nameSelect.value = defaultReactorNameLocal;
        }
    }
    loadReactorConfig(defaultReactorNameLocal, true);
    requestAnimationFrame(gameLoop);

    // Reactivity manual scale buttons handled via setupScaleButtons above

    // POV Selector Logic
    const povSelect = document.getElementById('povSelect');
    if (povSelect) {
        povSelect.addEventListener('change', (e) => {
            e.target.blur(); // Remove focus to prevent keyboard interference
            currentPOV = e.target.value;

            // Update Reactivity Chart Data Source
            if (rhoChart) {
                rhoChart.data.datasets[0].data = (currentPOV === 'operator') ? derivedRhoData : rhoData;
                rhoChart.options.plugins.title.text = (currentPOV === 'operator') ? 'DDRCS Reactivity' : 'Reactivity';
                rhoChart.update('none');
            }

            // Update Power Chart Data Source and Thermal Power Visibility
            if (powerChart) {
                powerChart.data.datasets[0].data = (currentPOV === 'operator') ? derivedPowerData : nData;
                const hasCoolant = thermalConfig && thermalConfig.coolant && thermalConfig.coolant.mass > 0.001;
                powerChart.data.datasets[1].hidden = !(currentPOV === 'operator' && hasCoolant);
                powerChart.update('none');
            }

            // Update Detector Chart Data Source (Always noisy regardless of POV)
            if (detectorChart) {
                const activeDet = detectors.find(d => d.active);
                if (activeDet) {
                    detectorChart.data.datasets[0].data = activeDet.data;
                    detectorChart.update('none');
                }
            }

            // Force needle update to reflect new value immediately
            updateNeedle();
            refreshUI(false);
        });
    }

    // Fullscreen Toggle Handler
    const fullscreenBtn = document.getElementById('fullscreenBtn');
    if (fullscreenBtn) {
        fullscreenBtn.addEventListener('click', () => {
            if (!document.fullscreenElement) {
                document.documentElement.requestFullscreen().catch(err => {
                    console.warn('Fullscreen request failed:', err);
                });
            } else {
                document.exitFullscreen();
            }
        });
    }

    // Listen for fullscreen changes to ensure proper state handling
    document.addEventListener('fullscreenchange', () => {
        if (document.fullscreenElement) {
            document.body.classList.add('is-fullscreen');
        } else {
            document.body.classList.remove('is-fullscreen');
        }

        // Force charts to resize when toggling fullscreen
        setTimeout(() => {
            document.body.offsetHeight;
            window.dispatchEvent(new Event('resize'));
            if (powerChart) powerChart.resize();
            if (rhoChart) rhoChart.resize();
            if (sourceChart) sourceChart.resize();
            if (detectorChart) detectorChart.resize();
            requestAnimationFrame(() => updateNeedle());
        }, 150);
    });

    // --- Reactor Detail Modal Logic ---
    const detailBtn = document.getElementById('detailBtn');
    const detailModal = document.getElementById('detailModal');
    const closeModal = document.getElementById('closeModal');
    const modalTitle = document.getElementById('modalTitle');
    const modalBody = document.getElementById('modalBody');

    if (detailBtn && detailModal && closeModal) {
        detailBtn.addEventListener('click', () => {
            const reactorKey = document.getElementById('reactorName').value;
            const config = window.REACTOR_CONFIG_REGISTRY[reactorKey];
            if (!config) return;

            modalTitle.textContent = `Reactor Specifications of ${reactorKey}`;
            modalBody.innerHTML = generateDetailHTML(reactorKey, config);
            detailModal.style.display = 'block';
        });

        closeModal.addEventListener('click', () => {
            detailModal.style.display = 'none';
        });

        window.addEventListener('click', (event) => {
            if (event.target === detailModal) {
                detailModal.style.display = 'none';
            }
        });
    }

    function generateDetailHTML(name, config) {
        let html = `<div class="detail-grid">`;

        // Section 1: Core Physics
        const totalBeta = config.delayedNeutronGroups.reduce((sum, g) => sum + g.beta, 0);
        
        let unit = "W";
        let scale = 1;
        const sqrt10 = Math.sqrt(10);
        const pNom = config.nominalPower;

        if (pNom >= 1e12 * sqrt10) { unit = "TW"; scale = 1e12; }
        else if (pNom >= 1e9 * sqrt10) { unit = "GW"; scale = 1e9; }
        else if (pNom >= 1e6 * sqrt10) { unit = "MW"; scale = 1e6; }
        else if (pNom >= 1e3 * sqrt10) { unit = "kW"; scale = 1e3; }

        const powerValueDisplay = `${(pNom / scale).toFixed(1)}`;

        html += `
            <div class="detail-section">
                <h3>Core Physics</h3>
                <table class="detail-table">
                    <tr><th style="text-align: left;">Nominal Power [${unit}]</th><td>${powerValueDisplay}</td></tr>
                    <tr><th style="text-align: left; white-space: nowrap;">Neutron Generation Time, &Lambda; [s]</th><td>${config.neutronGenerationTime.toExponential(2)}</td></tr>
                </table>
                <table class="detail-table compact-table" style="margin-top: 10px;">
                    <tr><th style="width: 20% !important;">Group</th><th style="width: 40% !important;">&beta;<sub>i</sub></th><th style="width: 40% !important;">&lambda;<sub>i</sub> [s<sup>-1</sup>]</th></tr>
        `;
        config.delayedNeutronGroups.forEach((g, i) => {
            html += `<tr><th scope="row">${i + 1}</th><td>${g.beta.toFixed(6)}</td><td>${g.lambda.toFixed(4)}</td></tr>`;
        });
        // Add Sum row
        html += `<tr style="border-top: 1px solid rgba(148, 163, 184, 0.2); font-weight: bold;">
                    <th scope="row">Sum</th>
                    <td>${totalBeta.toFixed(6)}</td>
                    <td>-</td>
                 </tr>`;
        html += `</table>
        </div>
        <div class="detail-section"><h3>Thermal-Hydraulics</h3>

                 <table class="detail-table" style="margin-bottom: 10px;">
                    <tr><th style="width: 8% !important; white-space: nowrap !important;">Comp.</th><th style="width: 55% !important; white-space: nowrap !important;">Description</th><th style="width: 18% !important; white-space: nowrap !important;">Mass [kg]</th><th style="width: 19% !important; white-space: nowrap !important;">C<sub>p</sub> [J/kgK]</th></tr>
        ${(() => {
                let innerHtml = "";
                ['fuel', 'moderator', 'coolant', 'reflector', 'environment'].forEach(comp => {
                    if (config[comp] && config[comp].mass > 0.001) {
                        const label = comp.charAt(0).toUpperCase() + comp.slice(1);
                        const desc = config[comp].description || 'N/A';
                        const massVal = config[comp].mass.toFixed(2);
                        const cpVal = config[comp].cp !== undefined ? config[comp].cp.toFixed(0) : '-';
                        innerHtml += `<tr><th scope="row">${label}</th><td style="white-space: nowrap;">${desc}</td><td>${massVal}</td><td>${cpVal}</td></tr>`;
                    }
                });
                return innerHtml;
            })()}
        </table>
        ${(() => {
                if (config.heatTransfer) {
                    let innerHtml = `
                         <table class="detail-table" style="margin-bottom: 10px;">
                            <tr><th style="width: 40%;">Heat Transfer Path</th><th style="width: 30%;">h [W/m&sup2;K]</th><th style="width: 30%;">Area [m&sup2;]</th></tr>`;
                    Object.keys(config.heatTransfer).forEach(path => {
                        const match = path.match(/^(fuel|mod|cool|ref|env)To(Fuel|Mod|Cool|Ref|Env)$/i);
                        if (!match) return;

                        const nameMap = {
                            fuel: 'fuel',
                            mod: 'moderator',
                            cool: 'coolant',
                            ref: 'reflector',
                            env: 'environment'
                        };

                        const fromKey = nameMap[match[1].toLowerCase()];
                        const toKey = nameMap[match[2].toLowerCase()];
                        const fromComp = config[fromKey];
                        const toComp = config[toKey];

                        // Skip path if either component has mass <= 0.001
                        if (!fromComp || fromComp.mass <= 0.001 || !toComp || toComp.mass <= 0.001) return;

                        const ht = config.heatTransfer[path];
                        if (ht.area > 0 && ht.h !== 'infinite') {
                            const formattedPath = path
                                .replace('fuel', 'Fuel')
                                .replace('mod', 'Mod')
                                .replace('cool', 'Cool')
                                .replace('ref', 'Ref')
                                .replace('env', 'Env')
                                .replace('To', ' -> ');
                            innerHtml += `<tr><th scope="row">${formattedPath}</th><td>${ht.h.toLocaleString()}</td><td>${ht.area.toFixed(2)}</td></tr>`;
                        } else if (ht.h === 'infinite') {
                            const formattedPath = path
                                .replace('fuel', 'Fuel')
                                .replace('mod', 'Mod')
                                .replace('cool', 'Cool')
                                .replace('ref', 'Ref')
                                .replace('env', 'Env')
                                .replace('To', ' -> ');
                            innerHtml += `<tr><th scope="row">${formattedPath}</th><td>&infin;</td><td>-</td></tr>`;
                        }
                    });
                    innerHtml += `</table>`;
                    return innerHtml;
                }
                return "";
            })()}
        ${(() => {
                if (config.coolant && config.coolant.mass > 0.001) {
                    const inletTempDisp = (config.coolant.inletTemp !== undefined) ? config.coolant.inletTemp.toFixed(1) : 'N/A';
                    const maxFlowRateDisp = (config.coolant.maxFlowRate !== undefined) ? config.coolant.maxFlowRate.toFixed(2) : 'N/A';
                    const pumpTauDisp = (config.coolant.pumpTimeConstant !== undefined) ? config.coolant.pumpTimeConstant.toFixed(1) : 'N/A';
                    return `
                         <table class="detail-table">
                            <tr><th style="text-align: left; white-space: nowrap;">Coolant Inlet Temperature [&deg;C]</th><td>${inletTempDisp}</td></tr>
                            <tr><th style="text-align: left; white-space: nowrap;">Maximum Coolant Flow Rate [kg/s]</th><td>${maxFlowRateDisp}</td></tr>
                            <tr><th style="text-align: left; white-space: nowrap;">Pump Time Constant [s]</th><td>${pumpTauDisp}</td></tr>
                        </table>`;
                }
                return "";
            })()}
        </div>
        <div class="detail-section">
             <h3>Trip Setpoints</h3>
             <table class="detail-table">
                ${(() => {
                const order = ['power', 'powerRate', 'fuelTemp', 'modTemp', 'coolantTemp'];
                const entries = Object.entries(config.tripSetpoints || {});
                entries.sort((a, b) => {
                    let idxA = order.indexOf(a[0]);
                    let idxB = order.indexOf(b[0]);
                    if (idxA === -1) idxA = 99;
                    if (idxB === -1) idxB = 99;
                    return idxA - idxB;
                });
                return entries.map(([key, val]) => {
                    let label;
                    if (key === 'power')          label = 'Power [%]';
                    else if (key === 'powerRate') label = 'Power Rate [%/s]';
                    else if (key === 'fuelTemp')  label = 'Fuel Temperature [\u00b0C]';
                    else if (key === 'modTemp')   label = 'Moderator Temperature [\u00b0C]';
                    else if (key === 'coolantTemp') label = 'Coolant Temperature [\u00b0C]';
                    else label = key.charAt(0).toUpperCase() + key.slice(1);

                    const displayVal = val;
                    return `<tr><th style="text-align: left; white-space: nowrap;">${label}</th><td>${displayVal}</td></tr>`;
                }).join('');
            })()}
             </table>
        </div>`;



        // Section 3: External Sources
        html += `
            <div class="detail-section">
                <h3>External Sources</h3>
                <table class="detail-table">
                    <tr><th style="width: 20% !important;">Name</th><th style="width: 40% !important;">Strength [n/s]</th><th style="width: 40% !important; white-space: nowrap !important;">Ins./Wid. Time [s]</th></tr>
        `;
        (config.sources || []).filter(s => s.type === 'external').forEach(s => {
            html += `<tr><th scope="row">${s.name}</th><td>${s.strength.toExponential(1)}</td><td>${s.insertionTime.toFixed(2)} / ${s.withdrawalTime.toFixed(2)}</td></tr>`;
        });
        html += `</table></div>`;

        // Section 4: Neutron Detectors
        if (config.detectors && config.detectors.length > 0) {
            html += `
                <div class="detail-section">
                    <h3>Neutron Detectors</h3>
                    <table class="detail-table">
                        <tr><th style="width: 20% !important;">Name</th><th style="width: 50% !important; white-space: nowrap !important;">Sensitivity [CPS/W]</th><th style="width: 30% !important; text-align: center;">Primary</th></tr>
            `;
            config.detectors.forEach(det => {
                const isPrimary = det.primary ? '✓' : '';
                html += `<tr><th scope="row">${det.name}</th><td>${det.sensitivity.toExponential(2)}</td><td style="text-align: center; font-weight: bold; color: #10b981;">${isPrimary}</td></tr>`;
            });
            html += `</table></div>`;
        }

        // Section 5: Control Rods
        html += `
            <div class="detail-section">
                <h3>Control Rods</h3>
                <table class="detail-table">
                    <tr><th style="width: 15% !important;">Name</th><th style="width: 15% !important;">Type</th><th style="width: 40% !important; white-space: nowrap !important;">Drive Speed [%/s]</th><th style="width: 30% !important; white-space: nowrap !important;">Scram Time [s]</th></tr>
        `;
        config.controlRods.forEach(rod => {
            html += `<tr><th scope="row">${rod.name}</th><td>${rod.type}</td><td>${rod.driveSpeed ? rod.driveSpeed.toFixed(1) : '5.0'}</td><td>${rod.scramTime ? rod.scramTime.toFixed(2) : 'N/A'}</td></tr>`;
        });
        html += `</table></div>`;

        html += `</div>`;
        return html;
    }

});
