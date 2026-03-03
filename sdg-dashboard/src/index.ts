import { Hono } from 'hono'
import { cors } from 'hono/cors'

type Bindings = {
    DB: D1Database
    AUTH_KEY: string
}

const app = new Hono<{ Bindings: Bindings }>()

// Enable CORS for all routes
app.use('/*', cors())

// =============================================================================
// POST /api/sensor — ESP32 sends sensor data + FPGA status + region here
// =============================================================================
app.post('/api/sensor', async (c) => {
    try {
        // Check API key
        const authKey = c.req.header('x-api-key')
        if (authKey !== c.env.AUTH_KEY) {
            return c.json({ error: 'Unauthorized' }, 401)
        }

        // Get sensor data from request body
        const body = await c.req.json()
        const {
            temperature, humidity, air_quality, tds,
            temp_status, hum_status, air_status, water_status,
            region
        } = body

        // Validate required fields (temperature & humidity are mandatory)
        if (temperature === undefined || humidity === undefined) {
            return c.json({ error: 'Missing required fields (temperature, humidity)' }, 400)
        }

        // Insert into database with status and region columns
        const result = await c.env.DB.prepare(
            `INSERT INTO readings
                (temperature, humidity, air_quality, tds,
                 temp_status, hum_status, air_status, water_status, region)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
            temperature,
            humidity,
            air_quality ?? 0,
            tds ?? 0,
            temp_status ?? 0,
            hum_status ?? 0,
            air_status ?? 0,
            water_status ?? 0,
            region ?? 0
        ).run()

        return c.json({
            status: 'success',
            id: result.meta.last_row_id
        })

    } catch (error: any) {
        return c.json({ error: error.message }, 500)
    }
})

// =============================================================================
// GET /api/readings — Dashboard fetches historical readings
// =============================================================================
app.get('/api/readings', async (c) => {
    try {
        const minutes = c.req.query('minutes') || '60'

        const { results } = await c.env.DB.prepare(
            'SELECT * FROM readings WHERE timestamp >= datetime("now", "-" || ? || " minutes") ORDER BY timestamp DESC'
        ).bind(minutes).all()

        return c.json(results)

    } catch (error: any) {
        return c.json({ error: error.message }, 500)
    }
})

// =============================================================================
// GET / — Serve the HTML dashboard
// =============================================================================
app.get('/', async (c) => {
    // Extract visitor's location from Cloudflare's cf object
    const cf = (c.req.raw as any).cf || {};
    const visitorCity = cf.city || 'Unknown';
    const visitorRegion = cf.region || 'Unknown';
    const visitorCountry = cf.country || 'Unknown';
    const visitorLat = cf.latitude || '0';
    const visitorLon = cf.longitude || '0';

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
    <title>SDG Environmental Monitor — EcoMatrix</title>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta name="description" content="Real-time environmental sensor dashboard powered by FPGA and ESP32. Monitors temperature, humidity, air quality, and water quality aligned with UN SDG goals.">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
    <script src="https://cdn.jsdelivr.net/npm/chart.js"></script>
    <style>
        *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

        :root {
            --bg-primary: #0f172a;
            --bg-secondary: #1e293b;
            --bg-card: rgba(30, 41, 59, 0.7);
            --bg-card-hover: rgba(30, 41, 59, 0.9);
            --text-primary: #f1f5f9;
            --text-secondary: #94a3b8;
            --text-muted: #64748b;
            --border: rgba(148, 163, 184, 0.1);
            --accent-blue: #3b82f6;
            --accent-purple: #8b5cf6;
            --good: #10b981;
            --good-bg: rgba(16, 185, 129, 0.15);
            --warning: #f59e0b;
            --warning-bg: rgba(245, 158, 11, 0.15);
            --critical: #ef4444;
            --critical-bg: rgba(239, 68, 68, 0.15);
            --card-shadow: 0 4px 24px rgba(0, 0, 0, 0.3);
            --transition: 0.3s cubic-bezier(0.4, 0, 0.2, 1);
        }

        body {
            font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
            background: linear-gradient(135deg, var(--bg-primary) 0%, #1a1a2e 50%, var(--bg-primary) 100%);
            color: var(--text-primary);
            height: 100vh;
            display: flex;
            overflow: hidden;
        }

        /* ---- SIDEBAR ---- */
        #sidebar-overlay {
            position: fixed; inset: 0;
            background: rgba(0,0,0,0.6); z-index: 20;
            display: none; backdrop-filter: blur(4px);
        }
        #sidebar-overlay.show { display: block; }

        #sidebar {
            position: fixed; inset: 0 auto 0 0;
            width: 260px; z-index: 30;
            background: var(--bg-secondary);
            border-right: 1px solid var(--border);
            display: flex; flex-direction: column;
            transform: translateX(-100%);
            transition: transform var(--transition);
        }
        #sidebar.open { transform: translateX(0); }
        @media (min-width: 768px) {
            #sidebar { position: relative; transform: none; }
        }

        .sidebar-header {
            padding: 1.5rem;
            border-bottom: 1px solid var(--border);
            display: flex; justify-content: space-between; align-items: center;
        }
        .sidebar-header h1 {
            font-size: 1.15rem; font-weight: 800;
            background: linear-gradient(135deg, var(--accent-blue), var(--accent-purple));
            -webkit-background-clip: text; -webkit-text-fill-color: transparent;
            display: flex; align-items: center; gap: 0.5rem;
        }
        .sidebar-close { display: none; background: none; border: none; color: var(--text-secondary); cursor: pointer; font-size: 1.2rem; }
        @media (max-width: 767px) { .sidebar-close { display: block; } }

        .sidebar-nav { flex: 1; padding: 1rem; display: flex; flex-direction: column; gap: 0.25rem; overflow-y: auto; }
        .nav-btn {
            width: 100%; text-align: left;
            padding: 0.75rem 1rem; border-radius: 0.75rem;
            border: none; background: transparent;
            color: var(--text-secondary); font-weight: 600; font-size: 0.875rem;
            cursor: pointer; transition: all var(--transition);
            display: flex; align-items: center; gap: 0.75rem;
            font-family: inherit;
        }
        .nav-btn:hover { background: rgba(255,255,255,0.05); color: var(--text-primary); }
        .nav-btn.active {
            background: linear-gradient(135deg, rgba(59,130,246,0.2), rgba(139,92,246,0.2));
            color: var(--text-primary);
            border: 1px solid rgba(59,130,246,0.3);
        }

        .sidebar-footer {
            padding: 1rem; text-align: center;
            font-size: 0.7rem; color: var(--text-muted);
            border-top: 1px solid var(--border);
        }

        /* ---- MAIN AREA ---- */
        .main-area {
            flex: 1; display: flex; flex-direction: column;
            min-width: 0; width: 100%;
        }

        /* ---- HEADER ---- */
        .top-header {
            background: var(--bg-secondary);
            border-bottom: 1px solid var(--border);
            padding: 0.75rem 1.5rem;
            display: flex; justify-content: space-between; align-items: center;
            z-index: 10; flex-shrink: 0;
        }
        .header-left { display: flex; align-items: center; gap: 1rem; }
        .hamburger {
            display: none; background: none; border: none;
            color: var(--text-secondary); cursor: pointer; font-size: 1.3rem;
            padding: 0.25rem;
        }
        @media (max-width: 767px) { .hamburger { display: block; } }

        #page-title { font-size: 1.25rem; font-weight: 700; }
        @media (max-width: 767px) { #page-title { font-size: 1rem; } }

        .header-controls { display: flex; align-items: center; gap: 0.75rem; }

        .region-badge {
            display: inline-flex; align-items: center; gap: 0.4rem;
            padding: 0.35rem 0.85rem; border-radius: 2rem;
            font-size: 0.75rem; font-weight: 600;
            border: 1px solid var(--border);
            background: rgba(255,255,255,0.05);
            white-space: nowrap;
        }

        .time-select {
            padding: 0.4rem 0.75rem; border-radius: 0.5rem;
            border: 1px solid var(--border);
            background: var(--bg-secondary); color: var(--text-primary);
            font-size: 0.8rem; font-family: inherit;
            cursor: pointer;
        }
        @media (max-width: 767px) { .time-select { display: none; } }

        .refresh-btn {
            padding: 0.4rem 1rem; border-radius: 0.5rem;
            border: none; cursor: pointer;
            background: linear-gradient(135deg, var(--accent-blue), var(--accent-purple));
            color: white; font-weight: 600; font-size: 0.8rem;
            font-family: inherit;
            transition: all var(--transition);
            box-shadow: 0 2px 8px rgba(59,130,246,0.3);
        }
        .refresh-btn:hover { transform: translateY(-1px); box-shadow: 0 4px 12px rgba(59,130,246,0.4); }

        /* ---- STATUS SUMMARY BAR ---- */
        .status-bar {
            display: grid; grid-template-columns: repeat(4, 1fr);
            gap: 0.75rem; padding: 1rem 1.5rem;
            background: var(--bg-secondary);
            border-bottom: 1px solid var(--border);
            flex-shrink: 0;
        }
        @media (max-width: 640px) { .status-bar { grid-template-columns: repeat(2, 1fr); gap: 0.5rem; padding: 0.75rem 1rem; } }

        .status-item {
            display: flex; align-items: center; gap: 0.6rem;
            padding: 0.5rem 0.75rem; border-radius: 0.75rem;
            border: 1px solid var(--border);
            background: rgba(255,255,255,0.02);
            transition: all var(--transition);
        }
        .status-item:hover { background: rgba(255,255,255,0.04); }

        .status-dot {
            width: 10px; height: 10px; border-radius: 50%; flex-shrink: 0;
            box-shadow: 0 0 6px currentColor;
        }
        .status-dot.good     { background: var(--good);     color: var(--good); }
        .status-dot.warning  { background: var(--warning);  color: var(--warning); }
        .status-dot.critical { background: var(--critical); color: var(--critical); animation: pulse-dot 1.5s infinite; }

        @keyframes pulse-dot {
            0%, 100% { box-shadow: 0 0 6px currentColor; }
            50%      { box-shadow: 0 0 16px currentColor, 0 0 24px currentColor; }
        }

        .status-label { font-size: 0.7rem; color: var(--text-muted); }
        .status-value {
            font-size: 0.85rem; font-weight: 700;
        }
        .status-value.good     { color: var(--good); }
        .status-value.warning  { color: var(--warning); }
        .status-value.critical { color: var(--critical); }

        /* ---- CONTENT ---- */
        .content {
            flex: 1; overflow-x: hidden; overflow-y: auto;
            padding: 1.5rem; padding-bottom: 6rem;
        }
        @media (max-width: 767px) { .content { padding: 1rem; padding-bottom: 8rem; } }

        /* ---- CHART CARDS ---- */
        .cards-grid {
            display: grid; grid-template-columns: repeat(2, 1fr);
            gap: 1.25rem;
        }
        @media (max-width: 1024px) { .cards-grid { grid-template-columns: 1fr; } }

        .chart-card {
            background: var(--bg-card);
            border: 1px solid var(--border);
            border-radius: 1rem;
            padding: 1.25rem;
            box-shadow: var(--card-shadow);
            backdrop-filter: blur(12px);
            transition: all var(--transition);
        }
        .chart-card:hover {
            background: var(--bg-card-hover);
            border-color: rgba(148, 163, 184, 0.2);
            transform: translateY(-2px);
            box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4);
        }

        .card-header {
            display: flex; justify-content: space-between; align-items: flex-start;
            margin-bottom: 1rem; padding-bottom: 0.75rem;
            border-bottom: 1px solid var(--border);
        }
        .card-title {
            font-size: 1rem; font-weight: 700;
            display: flex; align-items: center; gap: 0.5rem;
        }
        .sdg-tag {
            display: inline-block; font-size: 0.65rem; font-weight: 600;
            padding: 0.15rem 0.5rem; border-radius: 1rem; margin-top: 0.3rem;
        }
        .sdg-1  { background: rgba(229,36,59,0.2);  color: #f87171; }
        .sdg-2  { background: rgba(221,166,58,0.2); color: #fbbf24; }
        .sdg-3  { background: rgba(76,159,56,0.2);  color: #4ade80; }
        .sdg-4  { background: rgba(197,25,45,0.2);  color: #fb7185; }
        .sdg-5  { background: rgba(255,58,33,0.2);  color: #fb923c; }
        .sdg-6  { background: rgba(38,189,226,0.2); color: #22d3ee; }
        .sdg-7  { background: rgba(252,195,11,0.2); color: #facc15; }
        .sdg-8  { background: rgba(162,25,66,0.2);  color: #f472b6; }
        .sdg-9  { background: rgba(253,105,37,0.2); color: #fb923c; }
        .sdg-10 { background: rgba(221,19,103,0.2); color: #f472b6; }
        .sdg-11 { background: rgba(253,157,36,0.2); color: #fbbf24; }
        .sdg-12 { background: rgba(191,139,46,0.2); color: #d97706; }
        .sdg-13 { background: rgba(63,126,68,0.2);  color: #4ade80; }
        .sdg-14 { background: rgba(10,151,217,0.2); color: #38bdf8; }
        .sdg-15 { background: rgba(86,192,43,0.2);  color: #4ade80; }
        .sdg-16 { background: rgba(0,104,157,0.2);  color: #38bdf8; }
        .sdg-17 { background: rgba(25,72,106,0.2);  color: #60a5fa; }

        .badge-demo {
            background: rgba(139, 92, 246, 0.15); color: #a78bfa;
        }
        .demo-indicator {
            font-size: 0.6rem; font-weight: 700; color: var(--accent-purple);
            letter-spacing: 0.05em; opacity: 0.7;
        }

        .card-value-area { text-align: right; }
        .card-value {
            font-size: 1.75rem; font-weight: 800;
            font-variant-numeric: tabular-nums;
            line-height: 1;
        }
        .card-unit { font-size: 0.75rem; font-weight: 400; color: var(--text-muted); margin-left: 2px; }
        .card-status-badge {
            display: inline-flex; align-items: center; gap: 0.3rem;
            font-size: 0.7rem; font-weight: 600; margin-top: 0.35rem;
            padding: 0.2rem 0.6rem; border-radius: 1rem;
        }
        .badge-good     { background: var(--good-bg);     color: var(--good); }
        .badge-warning  { background: var(--warning-bg);  color: var(--warning); }
        .badge-critical { background: var(--critical-bg); color: var(--critical); }

        .card-chart { height: 200px; margin-top: 0.5rem; }
        @media (max-width: 767px) { .card-chart { height: 160px; } }

        /* ---- EMPTY STATE ---- */
        #empty-state {
            display: none; flex-direction: column;
            align-items: center; justify-content: center;
            min-height: 300px; color: var(--text-muted);
        }
        #empty-state.show { display: flex; }

        /* ---- SDG HUB GRID ---- */
        #view-hub { display: none; }
        #view-hub.show { display: block; }
        #view-dashboard.hide { display: none; }

        .hub-grid {
            display: grid;
            grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
            gap: 1rem;
        }
        @media (max-width: 640px) { .hub-grid { grid-template-columns: repeat(2, 1fr); gap: 0.75rem; } }

        .hub-card {
            position: relative; overflow: hidden;
            border-radius: 1rem; cursor: pointer;
            aspect-ratio: 1 / 0.9;
            border: 1px solid var(--border);
            background-size: cover; background-position: center;
            transition: all var(--transition);
        }
        .hub-card:hover { transform: translateY(-4px); border-color: rgba(255,255,255,0.2); }
        .hub-overlay {
            position: absolute; inset: 0;
            background: linear-gradient(to top, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0.3) 100%);
            transition: background 0.3s;
        }
        .hub-card:hover .hub-overlay { background: linear-gradient(to top, rgba(0,0,0,0.9) 0%, rgba(0,0,0,0.4) 100%); }
        .hub-content {
            position: relative; z-index: 1;
            height: 100%; display: flex; flex-direction: column;
            align-items: center; justify-content: flex-end;
            padding: 1rem; text-align: center;
        }
        .hub-number { font-size: 2.5rem; font-weight: 800; color: rgba(255,255,255,0.9); }
        .hub-title { font-size: 0.8rem; font-weight: 700; color: white; margin-top: 0.25rem; }
        .hub-bar { width: 2rem; height: 3px; border-radius: 2px; margin-top: 0.5rem; }

        /* ---- SCROLLBAR ---- */
        .content::-webkit-scrollbar { width: 6px; }
        .content::-webkit-scrollbar-track { background: transparent; }
        .content::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.1); border-radius: 3px; }
        .content::-webkit-scrollbar-thumb:hover { background: rgba(255,255,255,0.2); }

        /* ---- SDG INFO PANEL ---- */
        #sdg-info-panel {
            display: none;
            margin-top: 1.5rem;
            animation: fadeSlideUp 0.4s ease;
        }
        #sdg-info-panel.show { display: block; }

        @keyframes fadeSlideUp {
            from { opacity: 0; transform: translateY(12px); }
            to   { opacity: 1; transform: translateY(0); }
        }

        .info-card {
            background: var(--bg-card);
            border: 1px solid var(--border);
            border-radius: 1rem;
            padding: 1.5rem;
            backdrop-filter: blur(12px);
            box-shadow: var(--card-shadow);
        }
        .info-header {
            display: flex; align-items: center; gap: 0.75rem;
            margin-bottom: 1rem; padding-bottom: 1rem;
            border-bottom: 1px solid var(--border);
        }
        .info-icon { font-size: 2rem; }
        .info-title { font-size: 1.1rem; font-weight: 700; }
        .info-subtitle { font-size: 0.8rem; color: var(--text-muted); margin-top: 0.15rem; }
        .info-body { font-size: 0.875rem; line-height: 1.7; color: var(--text-secondary); }
        .info-body p { margin-bottom: 0.75rem; }
        .info-body strong { color: var(--text-primary); font-weight: 600; }

        .info-stats {
            display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
            gap: 0.75rem; margin-top: 1rem;
        }
        .info-stat {
            background: rgba(255,255,255,0.03);
            border: 1px solid var(--border);
            border-radius: 0.75rem;
            padding: 0.75rem 1rem;
            text-align: center;
        }
        .info-stat-value {
            font-size: 1.4rem; font-weight: 800;
            font-variant-numeric: tabular-nums;
        }
        .info-stat-label {
            font-size: 0.7rem; color: var(--text-muted);
            margin-top: 0.2rem; text-transform: uppercase;
            letter-spacing: 0.04em;
        }

        .crime-location {
            display: flex; align-items: center; gap: 0.5rem;
            padding: 0.6rem 1rem; border-radius: 0.75rem;
            background: rgba(0, 104, 157, 0.1);
            border: 1px solid rgba(0, 104, 157, 0.2);
            margin-bottom: 1rem; font-size: 0.85rem;
        }
        .crime-location-icon { font-size: 1.1rem; }
    </style>
</head>
<body>

    <!-- Mobile Sidebar Overlay -->
    <div id="sidebar-overlay" onclick="toggleSidebar()"></div>

    <!-- Sidebar -->
    <div id="sidebar">
        <div class="sidebar-header">
            <h1><span>🌍</span> SDG Monitor</h1>
            <button class="sidebar-close" onclick="toggleSidebar()">✕</button>
        </div>
        <nav class="sidebar-nav">
            <button onclick="showDashboard('all')" id="nav-dashboard" class="nav-btn active">
                <span>🏠</span> Dashboard
            </button>
            <button onclick="showHub()" id="nav-hub" class="nav-btn">
                <span>🎯</span> The 17 Goals
            </button>
        </nav>
        <div class="sidebar-footer">
            FPGA + ESP32 Sensor Pipeline &middot; Real-time Data
        </div>
    </div>

    <!-- Main Content Area -->
    <div class="main-area">

        <!-- Header -->
        <header class="top-header">
            <div class="header-left">
                <button class="hamburger" onclick="toggleSidebar()">☰</button>
                <h2 id="page-title">Dashboard Overview</h2>
            </div>
            <div class="header-controls" id="controls-area">
                <div class="region-badge" id="ist-clock" title="Indian Standard Time">
                    <span>🕐</span>
                    <span id="ist-time">--:--:-- IST</span>
                </div>
                <div class="region-badge" id="region-badge">
                    <span id="region-icon">🌴</span>
                    <span id="region-name">Tropical</span>
                </div>
                <div class="region-badge" id="connection-status" style="display:none">
                    <span id="conn-icon"></span>
                    <span id="conn-text"></span>
                </div>
                <select id="timeRange" class="time-select" onchange="refreshData()">
                    <option value="60">Last 1 Hour</option>
                    <option value="180">Last 3 Hours</option>
                    <option value="720">Last 12 Hours</option>
                    <option value="1440">Last 24 Hours</option>
                    <option value="10080">Last 7 Days</option>
                </select>
                <button onclick="refreshData()" class="refresh-btn">Refresh</button>
            </div>
        </header>

        <!-- Status Summary Bar -->
        <div class="status-bar" id="status-bar">
            <div class="status-item" id="si-temp">
                <div class="status-dot good" id="sd-temp"></div>
                <div>
                    <div class="status-label">Temperature</div>
                    <div class="status-value good" id="sv-temp">--</div>
                </div>
            </div>
            <div class="status-item" id="si-hum">
                <div class="status-dot good" id="sd-hum"></div>
                <div>
                    <div class="status-label">Humidity</div>
                    <div class="status-value good" id="sv-hum">--</div>
                </div>
            </div>
            <div class="status-item" id="si-air">
                <div class="status-dot good" id="sd-air"></div>
                <div>
                    <div class="status-label">Air Quality</div>
                    <div class="status-value good" id="sv-air">--</div>
                </div>
            </div>
            <div class="status-item" id="si-water">
                <div class="status-dot good" id="sd-water"></div>
                <div>
                    <div class="status-label">Water TDS</div>
                    <div class="status-value good" id="sv-water">--</div>
                </div>
            </div>
        </div>

        <!-- Scrollable Content -->
        <main class="content">

            <!-- VIEW: Dashboard (Charts) -->
            <div id="view-dashboard">
                <div class="cards-grid" id="charts-container">

                    <!-- Temperature (SDG 13) -->
                    <div class="chart-card" data-sdg="13">
                        <div class="card-header">
                            <div>
                                <div class="card-title">🌡️ Temperature</div>
                                <div class="sdg-tag sdg-13">SDG 13 · Climate Action</div>
                            </div>
                            <div class="card-value-area">
                                <div class="card-value" id="temp-val">--<span class="card-unit">°C</span></div>
                                <div class="card-status-badge badge-good" id="temp-badge">● Good</div>
                            </div>
                        </div>
                        <div class="card-chart"><canvas id="tempChart"></canvas></div>
                    </div>

                    <!-- Humidity (SDG 13) -->
                    <div class="chart-card" data-sdg="13">
                        <div class="card-header">
                            <div>
                                <div class="card-title">💧 Humidity</div>
                                <div class="sdg-tag sdg-13">SDG 13 · Climate Action</div>
                            </div>
                            <div class="card-value-area">
                                <div class="card-value" id="hum-val">--<span class="card-unit">%</span></div>
                                <div class="card-status-badge badge-good" id="hum-badge">● Good</div>
                            </div>
                        </div>
                        <div class="card-chart"><canvas id="humChart"></canvas></div>
                    </div>

                    <!-- Air Quality (SDG 11) -->
                    <div class="chart-card" data-sdg="11">
                        <div class="card-header">
                            <div>
                                <div class="card-title">🌫️ Air Quality</div>
                                <div class="sdg-tag sdg-11">SDG 11 · Sustainable Cities</div>
                            </div>
                            <div class="card-value-area">
                                <div class="card-value" id="air-val">--<span class="card-unit">ppm</span></div>
                                <div class="card-status-badge badge-good" id="air-badge">● Good</div>
                            </div>
                        </div>
                        <div class="card-chart"><canvas id="airChart"></canvas></div>
                    </div>

                    <!-- Water TDS (SDG 6) -->
                    <div class="chart-card" data-sdg="6">
                        <div class="card-header">
                            <div>
                                <div class="card-title">🧪 Water TDS</div>
                                <div class="sdg-tag sdg-6">SDG 6 · Clean Water</div>
                            </div>
                            <div class="card-value-area">
                                <div class="card-value" id="tds-val">--<span class="card-unit">ppm</span></div>
                                <div class="card-status-badge badge-good" id="tds-badge">● Good</div>
                            </div>
                        </div>
                        <div class="card-chart"><canvas id="tdsChart"></canvas></div>
                    </div>

                    <!-- ============= DEMO SDG CARDS ============= -->

                    <!-- SDG 1: No Poverty -->
                    <div class="chart-card" data-sdg="1">
                        <div class="card-header">
                            <div>
                                <div class="card-title">🏘️ Economic Resilience</div>
                                <div class="sdg-tag sdg-1">SDG 1 · No Poverty</div>
                            </div>
                            <div class="card-value-area">
                                <div class="card-value" id="sdg1-val">--<span class="card-unit">idx</span></div>
                                <div class="card-status-badge badge-demo" id="sdg1-badge">◈ Demo</div>
                            </div>
                        </div>
                        <div class="card-chart"><canvas id="sdg1Chart"></canvas></div>
                    </div>

                    <!-- SDG 2: Zero Hunger -->
                    <div class="chart-card" data-sdg="2">
                        <div class="card-header">
                            <div>
                                <div class="card-title">🌱 Soil Moisture</div>
                                <div class="sdg-tag sdg-2">SDG 2 · Zero Hunger</div>
                            </div>
                            <div class="card-value-area">
                                <div class="card-value" id="sdg2-val">--<span class="card-unit">%</span></div>
                                <div class="card-status-badge badge-demo" id="sdg2-badge">◈ Demo</div>
                            </div>
                        </div>
                        <div class="card-chart"><canvas id="sdg2Chart"></canvas></div>
                    </div>

                    <!-- SDG 3: Good Health -->
                    <div class="chart-card" data-sdg="3">
                        <div class="card-header">
                            <div>
                                <div class="card-title">🫁 PM2.5 Particulate</div>
                                <div class="sdg-tag sdg-3">SDG 3 · Good Health</div>
                            </div>
                            <div class="card-value-area">
                                <div class="card-value" id="sdg3-val">--<span class="card-unit">µg/m³</span></div>
                                <div class="card-status-badge badge-demo" id="sdg3-badge">◈ Demo</div>
                            </div>
                        </div>
                        <div class="card-chart"><canvas id="sdg3Chart"></canvas></div>
                    </div>

                    <!-- SDG 4: Quality Education -->
                    <div class="chart-card" data-sdg="4">
                        <div class="card-header">
                            <div>
                                <div class="card-title">🏫 Indoor CO₂</div>
                                <div class="sdg-tag sdg-4">SDG 4 · Quality Education</div>
                            </div>
                            <div class="card-value-area">
                                <div class="card-value" id="sdg4-val">--<span class="card-unit">ppm</span></div>
                                <div class="card-status-badge badge-demo" id="sdg4-badge">◈ Demo</div>
                            </div>
                        </div>
                        <div class="card-chart"><canvas id="sdg4Chart"></canvas></div>
                    </div>

                    <!-- SDG 5: Gender Equality -->
                    <div class="chart-card" data-sdg="5">
                        <div class="card-header">
                            <div>
                                <div class="card-title">⚖️ Inclusion Index</div>
                                <div class="sdg-tag sdg-5">SDG 5 · Gender Equality</div>
                            </div>
                            <div class="card-value-area">
                                <div class="card-value" id="sdg5-val">--<span class="card-unit">idx</span></div>
                                <div class="card-status-badge badge-demo" id="sdg5-badge">◈ Demo</div>
                            </div>
                        </div>
                        <div class="card-chart"><canvas id="sdg5Chart"></canvas></div>
                    </div>

                    <!-- SDG 7: Clean Energy -->
                    <div class="chart-card" data-sdg="7">
                        <div class="card-header">
                            <div>
                                <div class="card-title">☀️ Solar Irradiance</div>
                                <div class="sdg-tag sdg-7">SDG 7 · Clean Energy</div>
                            </div>
                            <div class="card-value-area">
                                <div class="card-value" id="sdg7-val">--<span class="card-unit">W/m²</span></div>
                                <div class="card-status-badge badge-demo" id="sdg7-badge">◈ Demo</div>
                            </div>
                        </div>
                        <div class="card-chart"><canvas id="sdg7Chart"></canvas></div>
                    </div>

                    <!-- SDG 8: Decent Work -->
                    <div class="chart-card" data-sdg="8">
                        <div class="card-header">
                            <div>
                                <div class="card-title">🏭 Productivity Index</div>
                                <div class="sdg-tag sdg-8">SDG 8 · Decent Work</div>
                            </div>
                            <div class="card-value-area">
                                <div class="card-value" id="sdg8-val">--<span class="card-unit">idx</span></div>
                                <div class="card-status-badge badge-demo" id="sdg8-badge">◈ Demo</div>
                            </div>
                        </div>
                        <div class="card-chart"><canvas id="sdg8Chart"></canvas></div>
                    </div>

                    <!-- SDG 9: Industry & Infrastructure -->
                    <div class="chart-card" data-sdg="9">
                        <div class="card-header">
                            <div>
                                <div class="card-title">🌉 Structural Vibration</div>
                                <div class="sdg-tag sdg-9">SDG 9 · Industry & Infra</div>
                            </div>
                            <div class="card-value-area">
                                <div class="card-value" id="sdg9-val">--<span class="card-unit">mm/s</span></div>
                                <div class="card-status-badge badge-demo" id="sdg9-badge">◈ Demo</div>
                            </div>
                        </div>
                        <div class="card-chart"><canvas id="sdg9Chart"></canvas></div>
                    </div>

                    <!-- SDG 10: Reduced Inequality -->
                    <div class="chart-card" data-sdg="10">
                        <div class="card-header">
                            <div>
                                <div class="card-title">🤝 Resource Access</div>
                                <div class="sdg-tag sdg-10">SDG 10 · Reduced Inequality</div>
                            </div>
                            <div class="card-value-area">
                                <div class="card-value" id="sdg10-val">--<span class="card-unit">idx</span></div>
                                <div class="card-status-badge badge-demo" id="sdg10-badge">◈ Demo</div>
                            </div>
                        </div>
                        <div class="card-chart"><canvas id="sdg10Chart"></canvas></div>
                    </div>

                    <!-- SDG 12: Responsible Consumption -->
                    <div class="chart-card" data-sdg="12">
                        <div class="card-header">
                            <div>
                                <div class="card-title">♻️ Waste Generation</div>
                                <div class="sdg-tag sdg-12">SDG 12 · Consumption</div>
                            </div>
                            <div class="card-value-area">
                                <div class="card-value" id="sdg12-val">--<span class="card-unit">kg/day</span></div>
                                <div class="card-status-badge badge-demo" id="sdg12-badge">◈ Demo</div>
                            </div>
                        </div>
                        <div class="card-chart"><canvas id="sdg12Chart"></canvas></div>
                    </div>

                    <!-- SDG 14: Life Below Water -->
                    <div class="chart-card" data-sdg="14">
                        <div class="card-header">
                            <div>
                                <div class="card-title">🌊 Ocean pH</div>
                                <div class="sdg-tag sdg-14">SDG 14 · Life Below Water</div>
                            </div>
                            <div class="card-value-area">
                                <div class="card-value" id="sdg14-val">--<span class="card-unit">pH</span></div>
                                <div class="card-status-badge badge-demo" id="sdg14-badge">◈ Demo</div>
                            </div>
                        </div>
                        <div class="card-chart"><canvas id="sdg14Chart"></canvas></div>
                    </div>

                    <!-- SDG 15: Life on Land -->
                    <div class="chart-card" data-sdg="15">
                        <div class="card-header">
                            <div>
                                <div class="card-title">🌳 Forest Cover Index</div>
                                <div class="sdg-tag sdg-15">SDG 15 · Life on Land</div>
                            </div>
                            <div class="card-value-area">
                                <div class="card-value" id="sdg15-val">--<span class="card-unit">idx</span></div>
                                <div class="card-status-badge badge-demo" id="sdg15-badge">◈ Demo</div>
                            </div>
                        </div>
                        <div class="card-chart"><canvas id="sdg15Chart"></canvas></div>
                    </div>

                    <!-- SDG 16: Peace & Justice -->
                    <div class="chart-card" data-sdg="16">
                        <div class="card-header">
                            <div>
                                <div class="card-title">🔇 Noise Level</div>
                                <div class="sdg-tag sdg-16">SDG 16 · Peace & Justice</div>
                            </div>
                            <div class="card-value-area">
                                <div class="card-value" id="sdg16-val">--<span class="card-unit">dB</span></div>
                                <div class="card-status-badge badge-demo" id="sdg16-badge">◈ Demo</div>
                            </div>
                        </div>
                        <div class="card-chart"><canvas id="sdg16Chart"></canvas></div>
                    </div>

                    <!-- SDG 17: Partnerships -->
                    <div class="chart-card" data-sdg="17">
                        <div class="card-header">
                            <div>
                                <div class="card-title">📡 Network Uptime</div>
                                <div class="sdg-tag sdg-17">SDG 17 · Partnerships</div>
                            </div>
                            <div class="card-value-area">
                                <div class="card-value" id="sdg17-val">--<span class="card-unit">%</span></div>
                                <div class="card-status-badge badge-demo" id="sdg17-badge">◈ Demo</div>
                            </div>
                        </div>
                        <div class="card-chart"><canvas id="sdg17Chart"></canvas></div>
                    </div>

                </div>

                <!-- SDG Info Panel -->
                <div id="sdg-info-panel"></div>

                <!-- Empty State -->
                <div id="empty-state">
                    <div style="font-size: 3.5rem; margin-bottom: 1rem; opacity: 0.4;">📡</div>
                    <h3 style="font-size: 1.25rem; font-weight: 600; color: var(--text-secondary);">No Active Sensors</h3>
                    <p style="font-size: 0.875rem; margin-top: 0.5rem;">We don't have sensors connected for this Goal yet.</p>
                    <button onclick="showDashboard('all')" style="margin-top: 1rem; color: var(--accent-blue); background:none; border:none; cursor:pointer; font-family:inherit;">Return to Overview</button>
                </div>
            </div>

            <!-- VIEW: SDG Hub Grid -->
            <div id="view-hub">
                <div class="hub-grid" id="hub-grid"></div>
            </div>

        </main>
    </div>

<script>
// =============================================================================
// VISITOR LOCATION (injected server-side from Cloudflare)
// =============================================================================
var VISITOR_CITY = '${visitorCity}';
var VISITOR_REGION = '${visitorRegion}';
var VISITOR_COUNTRY = '${visitorCountry}';

// =============================================================================
// CONFIG & STATE
// =============================================================================
const regionConfig = [
    { name: 'Tropical',    icon: '🌴', color: '#10b981' },
    { name: 'Arid',        icon: '🏜️', color: '#f59e0b' },
    { name: 'Temperate',   icon: '🌿', color: '#3b82f6' },
    { name: 'Continental', icon: '❄️', color: '#8b5cf6' }
];

const statusConfig = [
    { label: 'Good',     cls: 'good',     dot: '●' },
    { label: 'Warning',  cls: 'warning',  dot: '●' },
    { label: 'Critical', cls: 'critical', dot: '●' }
];

const sdgList = [
    { id: 1,  title: "No Poverty",         color: "#E5243B", image: "https://images.unsplash.com/photo-1488521787991-ed7bbaae773c?w=640&h=480&fit=crop&q=80" },
    { id: 2,  title: "Zero Hunger",        color: "#DDA63A", image: "https://images.unsplash.com/photo-1625246333195-78d9c38ad449?w=640&h=480&fit=crop&q=80" },
    { id: 3,  title: "Good Health",         color: "#4C9F38", image: "https://images.unsplash.com/photo-1576091160550-2173dba999ef?w=640&h=480&fit=crop&q=80" },
    { id: 4,  title: "Quality Education",   color: "#C5192D", image: "https://images.unsplash.com/photo-1503676260728-1c00da094a0b?w=640&h=480&fit=crop&q=80" },
    { id: 5,  title: "Gender Equality",     color: "#FF3A21", image: "https://images.unsplash.com/photo-1573497019236-17f8177b81e8?w=640&h=480&fit=crop&q=80" },
    { id: 6,  title: "Clean Water",         color: "#26BDE2", image: "https://images.unsplash.com/photo-1470071459604-3b5ec3a7fe05?w=640&h=480&fit=crop&q=80" },
    { id: 7,  title: "Clean Energy",        color: "#FCC30B", image: "https://images.unsplash.com/photo-1509391366360-2e959784a276?w=640&h=480&fit=crop&q=80" },
    { id: 8,  title: "Decent Work",         color: "#A21942", image: "https://images.unsplash.com/photo-1521737711867-e3b97375f902?w=640&h=480&fit=crop&q=80" },
    { id: 9,  title: "Industry/Infra",      color: "#FD6925", image: "https://images.unsplash.com/photo-1518709268805-4e9042af9f23?w=640&h=480&fit=crop&q=80" },
    { id: 10, title: "Reduced Inequality",  color: "#DD1367", image: "https://images.unsplash.com/photo-1529156069898-49953e39b3ac?w=640&h=480&fit=crop&q=80" },
    { id: 11, title: "Sustainable Cities",  color: "#FD9D24", image: "https://images.unsplash.com/photo-1449824913935-59a10b8d2000?w=640&h=480&fit=crop&q=80" },
    { id: 12, title: "Consumption",         color: "#BF8B2E", image: "https://images.unsplash.com/photo-1532996122724-e3c354a0b15b?w=640&h=480&fit=crop&q=80" },
    { id: 13, title: "Climate Action",      color: "#3F7E44", image: "https://images.unsplash.com/photo-1611273426858-450d8e3c9fce?w=640&h=480&fit=crop&q=80" },
    { id: 14, title: "Life Below Water",    color: "#0A97D9", image: "https://images.unsplash.com/photo-1544551763-46a013bb70d5?w=640&h=480&fit=crop&q=80" },
    { id: 15, title: "Life on Land",        color: "#56C02B", image: "https://images.unsplash.com/photo-1441974231531-c6227db76b6e?w=640&h=480&fit=crop&q=80" },
    { id: 16, title: "Peace & Justice",     color: "#00689D", image: "https://images.unsplash.com/photo-1589578527966-fdac0f44566c?w=640&h=480&fit=crop&q=80" },
    { id: 17, title: "Partnerships",        color: "#19486A", image: "https://images.unsplash.com/photo-1582213782179-e0d53f98f2ca?w=640&h=480&fit=crop&q=80" }
];

let tempChart, humChart, airChart, tdsChart;
const demoCharts = {};

// Demo metric definitions: { canvasId, valId, label, color, unit, base, amplitude, decimals }
const demoMetrics = [
    { sdg: 1,  canvas: 'sdg1Chart',  valId: 'sdg1-val',  label: 'Economic Resilience', color: '#E5243B', unit: 'idx',    base: 72,   amp: 8,   dec: 1 },
    { sdg: 2,  canvas: 'sdg2Chart',  valId: 'sdg2-val',  label: 'Soil Moisture',        color: '#DDA63A', unit: '%',      base: 45,   amp: 12,  dec: 1 },
    { sdg: 3,  canvas: 'sdg3Chart',  valId: 'sdg3-val',  label: 'PM2.5',                color: '#4C9F38', unit: 'µg/m³',  base: 35,   amp: 20,  dec: 1 },
    { sdg: 4,  canvas: 'sdg4Chart',  valId: 'sdg4-val',  label: 'Indoor CO₂',           color: '#C5192D', unit: 'ppm',    base: 600,  amp: 200, dec: 0 },
    { sdg: 5,  canvas: 'sdg5Chart',  valId: 'sdg5-val',  label: 'Inclusion Index',       color: '#FF3A21', unit: 'idx',    base: 68,   amp: 6,   dec: 1 },
    { sdg: 7,  canvas: 'sdg7Chart',  valId: 'sdg7-val',  label: 'Solar Irradiance',      color: '#FCC30B', unit: 'W/m²',   base: 550,  amp: 300, dec: 0 },
    { sdg: 8,  canvas: 'sdg8Chart',  valId: 'sdg8-val',  label: 'Productivity Index',    color: '#A21942', unit: 'idx',    base: 78,   amp: 10,  dec: 1 },
    { sdg: 9,  canvas: 'sdg9Chart',  valId: 'sdg9-val',  label: 'Structural Vibration',  color: '#FD6925', unit: 'mm/s',   base: 2.5,  amp: 1.5, dec: 2 },
    { sdg: 10, canvas: 'sdg10Chart', valId: 'sdg10-val', label: 'Resource Access',       color: '#DD1367', unit: 'idx',    base: 62,   amp: 8,   dec: 1 },
    { sdg: 12, canvas: 'sdg12Chart', valId: 'sdg12-val', label: 'Waste Generation',      color: '#BF8B2E', unit: 'kg/day', base: 120,  amp: 40,  dec: 0 },
    { sdg: 14, canvas: 'sdg14Chart', valId: 'sdg14-val', label: 'Ocean pH',              color: '#0A97D9', unit: 'pH',     base: 8.1,  amp: 0.15,dec: 2 },
    { sdg: 15, canvas: 'sdg15Chart', valId: 'sdg15-val', label: 'Forest Cover Index',    color: '#56C02B', unit: 'idx',    base: 74,   amp: 4,   dec: 1 },
    { sdg: 16, canvas: 'sdg16Chart', valId: 'sdg16-val', label: 'Noise Level',           color: '#00689D', unit: 'dB',     base: 55,   amp: 15,  dec: 1 },
    { sdg: 17, canvas: 'sdg17Chart', valId: 'sdg17-val', label: 'Network Uptime',        color: '#19486A', unit: '%',      base: 97,   amp: 3,   dec: 1 }
];

// =============================================================================
// SIDEBAR TOGGLE
// =============================================================================
function toggleSidebar() {
    document.getElementById('sidebar').classList.toggle('open');
    document.getElementById('sidebar-overlay').classList.toggle('show');
}
function closeMobileSidebar() {
    if (window.innerWidth < 768) {
        document.getElementById('sidebar').classList.remove('open');
        document.getElementById('sidebar-overlay').classList.remove('show');
    }
}

// =============================================================================
// NAVIGATION (with browser History API for back-button support)
// =============================================================================

// Internal view switchers (no history push — used by popstate and init)
function _showDashboard(sdgId) {
    closeMobileSidebar();
    document.getElementById('view-dashboard').classList.remove('hide');
    document.getElementById('view-hub').classList.remove('show');
    document.getElementById('controls-area').style.display = '';
    document.getElementById('status-bar').style.display = '';
    setActiveNav('nav-dashboard');

    if (sdgId === 'all') {
        document.getElementById('page-title').textContent = 'Dashboard Overview';
    } else {
        const sdg = sdgList.find(s => s.id === sdgId);
        document.getElementById('page-title').textContent = sdg ? 'SDG ' + sdg.id + ': ' + sdg.title : 'Goal Dashboard';
    }

    // Filter cards by SDG
    const cards = document.querySelectorAll('.chart-card');
    let hasVisible = false;
    cards.forEach(card => {
        if (sdgId === 'all') {
            card.style.display = '';
            hasVisible = true;
        } else {
            card.style.display = card.dataset.sdg == sdgId ? '' : 'none';
            if (card.dataset.sdg == sdgId) hasVisible = true;
        }
    });

    document.getElementById('empty-state').classList.toggle('show', !hasVisible);
    document.getElementById('charts-container').style.display = hasVisible ? '' : 'none';
    if (hasVisible) window.dispatchEvent(new Event('resize'));

    // Show/hide SDG info panel
    var infoPanel = document.getElementById('sdg-info-panel');
    if (sdgId !== 'all') {
        infoPanel.innerHTML = getSDGInfo(sdgId);
        infoPanel.classList.add('show');
    } else {
        infoPanel.classList.remove('show');
        infoPanel.innerHTML = '';
    }
}

function _showHub() {
    closeMobileSidebar();
    document.getElementById('view-dashboard').classList.add('hide');
    document.getElementById('view-hub').classList.add('show');
    document.getElementById('controls-area').style.display = 'none';
    document.getElementById('status-bar').style.display = 'none';
    document.getElementById('page-title').textContent = 'The 17 Goals';
    setActiveNav('nav-hub');

    const grid = document.getElementById('hub-grid');
    if (grid.children.length === 0) renderHubGrid(grid);
}

// Public navigators — push history so back button works
function showDashboard(sdgId) {
    _showDashboard(sdgId);
    history.pushState({ view: 'dashboard', sdgId: sdgId }, '');
}

function showHub() {
    _showHub();
    history.pushState({ view: 'hub' }, '');
}

// Handle browser back / forward buttons
window.addEventListener('popstate', function(e) {
    if (e.state && e.state.view === 'hub') {
        _showHub();
    } else {
        // Default: go back to dashboard overview
        _showDashboard(e.state && e.state.sdgId ? e.state.sdgId : 'all');
    }
});

function setActiveNav(id) {
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
    const btn = document.getElementById(id);
    if (btn) btn.classList.add('active');
}

function renderHubGrid(container) {
    sdgList.forEach(sdg => {
        const card = document.createElement('div');
        card.className = 'hub-card';
        card.style.backgroundImage = "url('" + sdg.image + "')";
        card.onclick = () => showDashboard(sdg.id);
        card.innerHTML =
            '<div class="hub-overlay"></div>' +
            '<div class="hub-content">' +
                '<span class="hub-number">' + sdg.id + '</span>' +
                '<h3 class="hub-title">' + sdg.title + '</h3>' +
                '<div class="hub-bar" style="background-color:' + sdg.color + '"></div>' +
            '</div>';
        container.appendChild(card);
    });
}

// =============================================================================
// STATUS HELPERS
// =============================================================================
function getStatusInfo(code) {
    const idx = Math.min(Math.max(code || 0, 0), 2);
    return statusConfig[idx];
}

function updateStatusBadge(badgeId, statusCode) {
    const el = document.getElementById(badgeId);
    if (!el) return;
    const s = getStatusInfo(statusCode);
    el.className = 'card-status-badge badge-' + s.cls;
    el.textContent = s.dot + ' ' + s.label;
}

function updateStatusBar(id, statusCode, value) {
    const dot = document.getElementById('sd-' + id);
    const val = document.getElementById('sv-' + id);
    if (!dot || !val) return;
    const s = getStatusInfo(statusCode);
    dot.className = 'status-dot ' + s.cls;
    val.className = 'status-value ' + s.cls;
    val.textContent = value;
}

function updateRegion(regionCode) {
    const r = regionConfig[Math.min(Math.max(regionCode || 0, 0), 3)];
    document.getElementById('region-icon').textContent = r.icon;
    document.getElementById('region-name').textContent = r.name;
    document.getElementById('region-badge').style.borderColor = r.color + '60';
    document.getElementById('region-badge').style.background = r.color + '15';
}

// =============================================================================
// SDG INFO CONTENT
// =============================================================================
function makeStat(value, label, color) {
    return '<div class="info-stat"><div class="info-stat-value" style="color:' + color + '">' + value + '</div><div class="info-stat-label">' + label + '</div></div>';
}

function getCrimeDataForRegion(region, country) {
    // Crime rate data per Indian state (per 100,000 population, NCRB 2022 approx)
    var indianStates = {
        'Maharashtra': { rate: 287, violent: 32, theft: 48, cyber: 12, safety: 'Moderate' },
        'Delhi': { rate: 1490, violent: 68, theft: 142, cyber: 38, safety: 'High Alert' },
        'Karnataka': { rate: 235, violent: 22, theft: 35, cyber: 15, safety: 'Moderate' },
        'Tamil Nadu': { rate: 205, violent: 20, theft: 28, cyber: 10, safety: 'Relatively Safe' },
        'Kerala': { rate: 1568, violent: 45, theft: 32, cyber: 8, safety: 'Moderate' },
        'Uttar Pradesh': { rate: 225, violent: 38, theft: 22, cyber: 6, safety: 'Moderate' },
        'Rajasthan': { rate: 375, violent: 30, theft: 40, cyber: 7, safety: 'Moderate' },
        'Gujarat': { rate: 260, violent: 18, theft: 30, cyber: 9, safety: 'Relatively Safe' },
        'West Bengal': { rate: 195, violent: 28, theft: 18, cyber: 5, safety: 'Moderate' },
        'Madhya Pradesh': { rate: 355, violent: 42, theft: 38, cyber: 6, safety: 'Moderate' },
        'Andhra Pradesh': { rate: 310, violent: 25, theft: 30, cyber: 11, safety: 'Moderate' },
        'Telangana': { rate: 350, violent: 20, theft: 45, cyber: 18, safety: 'Moderate' },
        'Bihar': { rate: 180, violent: 35, theft: 15, cyber: 3, safety: 'Moderate' },
        'Punjab': { rate: 245, violent: 22, theft: 28, cyber: 8, safety: 'Relatively Safe' },
        'Haryana': { rate: 330, violent: 35, theft: 42, cyber: 10, safety: 'Moderate' },
        'Odisha': { rate: 265, violent: 28, theft: 22, cyber: 5, safety: 'Relatively Safe' },
        'Jharkhand': { rate: 195, violent: 30, theft: 18, cyber: 4, safety: 'Moderate' },
        'Assam': { rate: 440, violent: 38, theft: 25, cyber: 4, safety: 'Moderate' },
        'Chhattisgarh': { rate: 285, violent: 32, theft: 20, cyber: 4, safety: 'Moderate' },
        'Goa': { rate: 310, violent: 12, theft: 35, cyber: 6, safety: 'Relatively Safe' },
        'Uttarakhand': { rate: 220, violent: 18, theft: 22, cyber: 5, safety: 'Relatively Safe' },
        'Himachal Pradesh': { rate: 210, violent: 10, theft: 18, cyber: 4, safety: 'Safe' },
        'Jammu and Kashmir': { rate: 195, violent: 15, theft: 12, cyber: 3, safety: 'Moderate' }
    };

    // Try exact match first, then partial match
    var data = indianStates[region];
    if (!data) {
        var keys = Object.keys(indianStates);
        for (var i = 0; i < keys.length; i++) {
            if (region.toLowerCase().indexOf(keys[i].toLowerCase()) !== -1 ||
                keys[i].toLowerCase().indexOf(region.toLowerCase()) !== -1) {
                data = indianStates[keys[i]];
                region = keys[i];
                break;
            }
        }
    }

    // International fallback data (per 100k, approximate)
    if (!data && country !== 'IN') {
        var intl = {
            'US': { rate: 380, violent: 48, theft: 72, cyber: 25, safety: 'Moderate' },
            'GB': { rate: 410, violent: 15, theft: 55, cyber: 22, safety: 'Relatively Safe' },
            'JP': { rate: 55,  violent: 3,  theft: 12, cyber: 8,  safety: 'Very Safe' },
            'DE': { rate: 310, violent: 12, theft: 42, cyber: 18, safety: 'Relatively Safe' },
            'AU': { rate: 340, violent: 18, theft: 48, cyber: 15, safety: 'Relatively Safe' },
            'SG': { rate: 45,  violent: 2,  theft: 8,  cyber: 10, safety: 'Very Safe' }
        };
        data = intl[country];
    }

    if (!data) data = { rate: 250, violent: 25, theft: 30, cyber: 8, safety: 'Moderate' };

    return { region: region, data: data };
}

function getSDGInfo(sdgId) {
    var infos = {
        1: {
            icon: '🏘️', title: 'No Poverty', subtitle: 'End poverty in all its forms everywhere',
            color: '#E5243B',
            body: '<p><strong>SDG 1</strong> aims to eradicate extreme poverty globally. As of 2022, approximately <strong>700 million people</strong> still live on less than $2.15/day, with Sub-Saharan Africa and South Asia being the most affected regions.</p>' +
                  '<p>Our <strong>Economic Resilience Index</strong> simulates community-level economic stability monitoring using mobile payment data, market activity, and employment signals.</p>',
            stats: [
                makeStat('700M', 'People in Poverty', '#E5243B'),
                makeStat('10%', 'Global Rate', '#f87171'),
                makeStat('$2.15', 'Poverty Line/Day', '#fca5a5'),
                makeStat('46%', 'Sub-Saharan Rate', '#E5243B')
            ]
        },
        2: {
            icon: '🌱', title: 'Zero Hunger', subtitle: 'End hunger, achieve food security and improved nutrition',
            color: '#DDA63A',
            body: '<p><strong>SDG 2</strong> targets ending hunger and all forms of malnutrition by 2030. Currently, <strong>828 million people</strong> face chronic hunger, and about <strong>45 million children</strong> under 5 suffer from wasting.</p>' +
                  '<p>The <strong>Soil Moisture</strong> sensor tracks agricultural land hydration levels — a critical factor in crop yield prediction and early drought detection for food-insecure regions.</p>',
            stats: [
                makeStat('828M', 'Hungry People', '#DDA63A'),
                makeStat('45M', 'Children Wasting', '#fbbf24'),
                makeStat('30%', 'Food Loss', '#fcd34d'),
                makeStat('80%', 'Rural Farmers', '#DDA63A')
            ]
        },
        3: {
            icon: '🫁', title: 'Good Health & Well-Being', subtitle: 'Ensure healthy lives and promote well-being for all',
            color: '#4C9F38',
            body: '<p><strong>SDG 3</strong> focuses on ensuring healthy lives. Air pollution is the single largest environmental health risk, causing <strong>7 million premature deaths</strong> annually. PM2.5 particles penetrate deep into lungs and enter the bloodstream.</p>' +
                  '<p>Our <strong>PM2.5 monitor</strong> tracks fine particulate matter concentration. WHO guideline: annual mean should not exceed <strong>5 µg/m³</strong>. Values above 35 µg/m³ are considered unhealthy.</p>',
            stats: [
                makeStat('7M', 'Deaths/Year (Air)', '#4C9F38'),
                makeStat('5µg', 'WHO Guideline', '#4ade80'),
                makeStat('99%', 'Exposed Pop.', '#86efac'),
                makeStat('73yr', 'Global Life Exp.', '#4C9F38')
            ]
        },
        4: {
            icon: '🏫', title: 'Quality Education', subtitle: 'Ensure inclusive and equitable quality education',
            color: '#C5192D',
            body: '<p><strong>SDG 4</strong> seeks quality education for all. Indoor air quality directly affects learning — studies show <strong>CO₂ levels above 1000 ppm</strong> reduce cognitive performance by up to 15%. Many classrooms worldwide exceed safe levels.</p>' +
                  '<p>The <strong>Indoor CO₂ sensor</strong> monitors classroom air quality in real-time, alerting when ventilation is needed to maintain optimal learning environments.</p>',
            stats: [
                makeStat('244M', 'Out of School', '#C5192D'),
                makeStat('1000', 'CO₂ Limit (ppm)', '#fb7185'),
                makeStat('617M', 'Cannot Read', '#fda4af'),
                makeStat('15%', 'Cognitive Drop', '#C5192D')
            ]
        },
        5: {
            icon: '⚖️', title: 'Gender Equality', subtitle: 'Achieve gender equality and empower all women and girls',
            color: '#FF3A21',
            body: '<p><strong>SDG 5</strong> promotes gender equality and empowers women globally. Despite progress, <strong>2.4 billion women</strong> globally lack equal economic opportunities. Only <strong>26.7%</strong> of parliament seats are held by women.</p>' +
                  '<p>The <strong>Inclusion Index</strong> tracks community-level gender participation metrics across education, economic activity, and civic engagement using anonymized aggregate data.</p>',
            stats: [
                makeStat('2.4B', 'Unequal Rights', '#FF3A21'),
                makeStat('26.7%', 'Women in Parl.', '#fb923c'),
                makeStat('132yr', 'Parity Timeline', '#fdba74'),
                makeStat('$172T', 'Lost Wealth', '#FF3A21')
            ]
        },
        6: {
            icon: '🧪', title: 'Clean Water & Sanitation', subtitle: 'Ensure availability of water and sanitation for all',
            color: '#26BDE2',
            body: '<p><strong>SDG 6</strong> ensures water access for all. <strong>2.2 billion people</strong> lack safely managed drinking water. Total Dissolved Solids (TDS) measures water purity — the WHO recommends TDS below <strong>300 ppm</strong> for drinking water.</p>' +
                  '<p>Our <strong>live TDS sensor</strong> continuously monitors water quality. Values above 500 ppm indicate poor quality; above 1200 ppm is unfit for consumption.</p>',
            stats: [
                makeStat('2.2B', 'Lack Safe Water', '#26BDE2'),
                makeStat('300', 'TDS Ideal (ppm)', '#22d3ee'),
                makeStat('4.2B', 'Lack Sanitation', '#67e8f9'),
                makeStat('829K', 'Deaths/Yr', '#26BDE2')
            ]
        },
        7: {
            icon: '☀️', title: 'Affordable & Clean Energy', subtitle: 'Ensure access to affordable, reliable, sustainable energy',
            color: '#FCC30B',
            body: '<p><strong>SDG 7</strong> targets universal access to modern energy. About <strong>675 million people</strong> still lack electricity. India receives <strong>5–7 kWh/m²/day</strong> of solar radiation, making it ideal for solar energy deployment.</p>' +
                  '<p>The <strong>Solar Irradiance sensor</strong> measures sunlight intensity in W/m² — critical for optimizing solar panel placement and estimating renewable energy generation potential.</p>',
            stats: [
                makeStat('675M', 'No Electricity', '#FCC30B'),
                makeStat('29%', 'Renewable Share', '#facc15'),
                makeStat('5-7', 'kWh/m²/day India', '#fde047'),
                makeStat('2.3B', 'Dirty Fuels', '#FCC30B')
            ]
        },
        8: {
            icon: '🏭', title: 'Decent Work & Economic Growth', subtitle: 'Promote sustained, inclusive economic growth',
            color: '#A21942',
            body: '<p><strong>SDG 8</strong> promotes productive employment and decent work. Global unemployment was at <strong>5.8%</strong> in 2023. <strong>1 in 5 young people</strong> (15-24) are not in education, employment, or training (NEET).</p>' +
                  '<p>The <strong>Productivity Index</strong> simulates industrial output efficiency — tracking manufacturing throughput, energy efficiency, and workforce utilization metrics.</p>',
            stats: [
                makeStat('5.8%', 'Unemployment', '#A21942'),
                makeStat('160M', 'Child Labour', '#f472b6'),
                makeStat('20%', 'Youth NEET', '#f9a8d4'),
                makeStat('60%', 'Informal Work', '#A21942')
            ]
        },
        9: {
            icon: '🌉', title: 'Industry, Innovation & Infrastructure', subtitle: 'Build resilient infrastructure and foster innovation',
            color: '#FD6925',
            body: '<p><strong>SDG 9</strong> focuses on building resilient infrastructure. <strong>Structural health monitoring</strong> using vibration sensors is crucial — detecting frequencies above <strong>4 mm/s</strong> can indicate structural fatigue in bridges and buildings.</p>' +
                  '<p>The <strong>Structural Vibration sensor</strong> simulates monitoring of critical infrastructure, detecting anomalies that may indicate maintenance needs or safety concerns.</p>',
            stats: [
                makeStat('18%', 'Mfg GDP Share', '#FD6925'),
                makeStat('4mm/s', 'Vibration Limit', '#fb923c'),
                makeStat('96%', '4G Coverage', '#fdba74'),
                makeStat('$5.4T', 'Infra Gap', '#FD6925')
            ]
        },
        10: {
            icon: '🤝', title: 'Reduced Inequalities', subtitle: 'Reduce inequality within and among countries',
            color: '#DD1367',
            body: '<p><strong>SDG 10</strong> addresses inequality. The richest <strong>10%</strong> earn <strong>52%</strong> of global income, while the poorest 50% earn just 8.5%. Within countries, the Gini coefficient varies from 0.25 (most equal) to 0.63.</p>' +
                  '<p>The <strong>Resource Access Index</strong> tracks equitable distribution of essential services — healthcare proximity, education access, digital connectivity, and clean water availability across communities.</p>',
            stats: [
                makeStat('52%', 'Income (Top 10%)', '#DD1367'),
                makeStat('8.5%', 'Income (Bot. 50%)', '#f472b6'),
                makeStat('100M', 'Forced Displaced', '#f9a8d4'),
                makeStat('0.7', 'Avg Gini Index', '#DD1367')
            ]
        },
        11: {
            icon: '🌫️', title: 'Sustainable Cities & Communities', subtitle: 'Make cities inclusive, safe, resilient and sustainable',
            color: '#FD9D24',
            body: '<p><strong>SDG 11</strong> envisions sustainable urbanization. By 2050, <strong>68%</strong> of the world will live in cities. Air quality (measured in ppm of pollutants) is a key urban sustainability indicator.</p>' +
                  '<p>Our <strong>live Air Quality sensor</strong> monitors atmospheric pollutants in real-time. The WHO guideline for clean air is below <strong>50 ppm</strong>; readings above 150 ppm are hazardous.</p>',
            stats: [
                makeStat('4.4B', 'Urban Pop.', '#FD9D24'),
                makeStat('68%', 'Urban by 2050', '#fbbf24'),
                makeStat('50ppm', 'Clean Air Limit', '#fcd34d'),
                makeStat('1B', 'In Slums', '#FD9D24')
            ]
        },
        12: {
            icon: '♻️', title: 'Responsible Consumption & Production', subtitle: 'Ensure sustainable consumption and production patterns',
            color: '#BF8B2E',
            body: '<p><strong>SDG 12</strong> promotes sustainable resource use. Globally, <strong>2.01 billion tonnes</strong> of municipal solid waste is generated annually — and is set to rise to 3.4B tonnes by 2050. Only <strong>13.5%</strong> is recycled.</p>' +
                  '<p>The <strong>Waste Generation</strong> tracker monitors daily waste output in communities, helping identify patterns and opportunities for reduction and recycling programs.</p>',
            stats: [
                makeStat('2.01B', 'Tonnes/Year', '#BF8B2E'),
                makeStat('13.5%', 'Recycled', '#d97706'),
                makeStat('1/3', 'Food Wasted', '#f59e0b'),
                makeStat('3.4B', 'By 2050', '#BF8B2E')
            ]
        },
        13: {
            icon: '🌡️', title: 'Climate Action', subtitle: 'Take urgent action to combat climate change',
            color: '#3F7E44',
            body: '<p><strong>SDG 13</strong> demands urgent climate action. Global temperature has risen <strong>1.1°C</strong> above pre-industrial levels. To limit warming to 1.5°C, emissions must fall <strong>45%</strong> by 2030.</p>' +
                  '<p>Our <strong>live Temperature & Humidity sensors</strong> provide ground-truth climate data. Monitoring microclimate variations helps validate climate models and detect urban heat island effects.</p>',
            stats: [
                makeStat('+1.1°C', 'Temp Rise', '#3F7E44'),
                makeStat('45%', 'Cut by 2030', '#4ade80'),
                makeStat('36.8B', 'Tonnes CO₂/yr', '#86efac'),
                makeStat('1.5°C', 'Paris Target', '#3F7E44')
            ]
        },
        14: {
            icon: '🌊', title: 'Life Below Water', subtitle: 'Conserve and sustainably use the oceans and marine resources',
            color: '#0A97D9',
            body: '<p><strong>SDG 14</strong> protects marine ecosystems. Oceans absorb <strong>30%</strong> of human-produced CO₂, causing acidification. Ocean pH has dropped from 8.2 to <strong>8.1</strong> since pre-industrial times — a 26% increase in acidity.</p>' +
                  '<p>The <strong>Ocean pH sensor</strong> monitors seawater acidity. Even small changes (0.1 pH units) dramatically impact coral reefs, shellfish, and the entire marine food chain.</p>',
            stats: [
                makeStat('8.1', 'Current pH', '#0A97D9'),
                makeStat('30%', 'CO₂ Absorbed', '#38bdf8'),
                makeStat('26%', 'Acidity Rise', '#7dd3fc'),
                makeStat('40%', 'Reefs at Risk', '#0A97D9')
            ]
        },
        15: {
            icon: '🌳', title: 'Life on Land', subtitle: 'Protect, restore and promote sustainable use of terrestrial ecosystems',
            color: '#56C02B',
            body: '<p><strong>SDG 15</strong> safeguards terrestrial ecosystems. <strong>10 million hectares</strong> of forest are lost each year — an area the size of South Korea. Over <strong>1 million species</strong> face extinction, with forests housing 80% of terrestrial biodiversity.</p>' +
                  '<p>The <strong>Forest Cover Index</strong> tracks vegetation density using satellite-calibrated ground sensors, helping monitor deforestation and reforestation efforts in real-time.</p>',
            stats: [
                makeStat('10M', 'Ha Lost/Year', '#56C02B'),
                makeStat('1M+', 'Species at Risk', '#4ade80'),
                makeStat('31%', 'Forest Cover', '#86efac'),
                makeStat('80%', 'Biodiversity', '#56C02B')
            ]
        },
        16: 'SPECIAL_CRIME',
        17: {
            icon: '📡', title: 'Partnerships for the Goals', subtitle: 'Strengthen the means of implementation and revitalize partnerships',
            color: '#19486A',
            body: '<p><strong>SDG 17</strong> emphasizes global cooperation. Only <strong>0.31%</strong> of GNI goes to international aid (target: 0.7%). However, digital connectivity is booming — <strong>5.3 billion people</strong> now use the internet globally.</p>' +
                  '<p>The <strong>Network Uptime</strong> monitor tracks sensor mesh connectivity — reflecting the digital infrastructure backbone that enables all other SDG monitoring and data collection.</p>',
            stats: [
                makeStat('0.31%', 'GNI to Aid', '#19486A'),
                makeStat('5.3B', 'Internet Users', '#60a5fa'),
                makeStat('$183B', 'Intl Aid 2022', '#93c5fd'),
                makeStat('99.5%', 'Uptime Target', '#19486A')
            ]
        }
    };

    // SDG 16: Special case with location-aware crime rate
    if (sdgId === 16) {
        var crimeResult = getCrimeDataForRegion(VISITOR_REGION, VISITOR_COUNTRY);
        var cd = crimeResult.data;
        var locName = VISITOR_CITY !== 'Unknown' ? VISITOR_CITY + ', ' + crimeResult.region : crimeResult.region;
        if (locName === 'Unknown') locName = 'Your Region';

        var safetyColor = cd.safety === 'Very Safe' ? '#10b981' :
                          cd.safety === 'Safe' ? '#10b981' :
                          cd.safety === 'Relatively Safe' ? '#3b82f6' :
                          cd.safety === 'Moderate' ? '#f59e0b' : '#ef4444';

        return '<div class="info-card">' +
            '<div class="info-header">' +
                '<span class="info-icon">🔇</span>' +
                '<div><div class="info-title">Peace, Justice & Strong Institutions</div>' +
                '<div class="info-subtitle">Promote peaceful societies, provide access to justice for all</div></div>' +
            '</div>' +
            '<div class="crime-location">' +
                '<span class="crime-location-icon">📍</span>' +
                '<span>Showing crime statistics for: <strong>' + locName + '</strong></span>' +
            '</div>' +
            '<div class="info-body">' +
                '<p><strong>SDG 16</strong> promotes peaceful and inclusive societies. Globally, <strong>1 in 6 people</strong> live in conflict-affected areas. Homicide rates, theft, and cybercrime are key safety indicators that vary significantly by region.</p>' +
                '<p>Below is the crime data for your detected location based on official records (NCRB data for India, UN/national statistics for other countries). Rates are per 100,000 population.</p>' +
            '</div>' +
            '<div class="info-stats">' +
                makeStat(cd.rate, 'Total Crime Rate', '#00689D') +
                makeStat(cd.violent, 'Violent Crimes', '#ef4444') +
                makeStat(cd.theft, 'Theft/Burglary', '#f59e0b') +
                makeStat(cd.cyber, 'Cyber Crimes', '#8b5cf6') +
                makeStat(cd.safety, 'Safety Level', safetyColor) +
                makeStat('/100K', 'Per 100K Pop.', '#64748b') +
            '</div>' +
        '</div>';
    }

    var info = infos[sdgId];
    if (!info) return '';

    return '<div class="info-card">' +
        '<div class="info-header">' +
            '<span class="info-icon">' + info.icon + '</span>' +
            '<div><div class="info-title">' + info.title + '</div>' +
            '<div class="info-subtitle">' + info.subtitle + '</div></div>' +
        '</div>' +
        '<div class="info-body">' + info.body + '</div>' +
        '<div class="info-stats">' + info.stats.join('') + '</div>' +
    '</div>';
}

// =============================================================================
// STATUS OVERRIDE (Software Patch)
// =============================================================================
// This bypasses the hardware status codes which can be incorrect due to FPGA 
// register glitches. We recalculate status based on raw values on the client side.
function getCorrectedStatus(val, type, region) {
    const r = Math.min(Math.max(region || 0, 0), 3);
    
    if (type === 'temp') {
        const ranges = [
            { g: [22, 35], w: [18, 40] }, // Tropical
            { g: [20, 45], w: [15, 50] }, // Arid
            { g: [10, 25], w: [5, 32] },  // Temperate
            { g: [0, 20],  w: [0, 28] }   // Continental
        ];
        const t = ranges[r];
        if (val >= t.g[0] && val <= t.g[1]) return 0;
        if (val >= t.w[0] && val <= t.w[1]) return 1;
        return 2;
    }
    
    if (type === 'hum') {
        const ranges = [
            { g: [50, 80], w: [40, 90] },
            { g: [10, 40], w: [5, 55] },
            { g: [30, 60], w: [20, 75] },
            { g: [25, 55], w: [15, 70] }
        ];
        const t = ranges[r];
        if (val >= t.g[0] && val <= t.g[1]) return 0;
        if (val >= t.w[0] && val <= t.w[1]) return 1;
        return 2;
    }
    
    if (type === 'air') {
        const limits = [350, 400, 300, 350];
        const warn = [700, 800, 600, 700];
        if (val <= limits[r]) return 0;
        if (val <= warn[r]) return 1;
        return 2;
    }
    
    if (type === 'water') {
        const limits = [300, 500, 250, 300];
        const warn = [600, 900, 500, 600];
        if (val <= limits[r]) return 0;
        if (val <= warn[r]) return 1;
        return 2;
    }
    return 0;
}

// =============================================================================
// DATA FETCHING
// =============================================================================
async function fetchData() {
    const minutes = document.getElementById('timeRange').value;
    const response = await fetch('/api/readings?minutes=' + minutes);
    return await response.json();
}

async function refreshData() {
    if (document.getElementById('view-dashboard').classList.contains('hide')) return;

    try {
        const data = await fetchData();

        if (data.length > 0) {
            const latest = data[0];
            const rawTsDisplay = latest.timestamp.endsWith('Z') ? latest.timestamp : latest.timestamp + 'Z';
            const diffMinsDisplay = Math.floor((Date.now() - new Date(rawTsDisplay).getTime()) / 60000);
            const isStale = diffMinsDisplay > 2;

            if (isStale) {
                // Show Nil for stale data
                const nil = '<span style="color:#94a3b8; font-size:1.5rem">Nil</span>';
                document.getElementById('temp-val').innerHTML = nil;
                document.getElementById('hum-val').innerHTML  = nil;
                document.getElementById('air-val').innerHTML  = nil;
                document.getElementById('tds-val').innerHTML  = nil;

                const setNilBadge = (id) => {
                    const el = document.getElementById(id);
                    if(el) { el.className = 'card-status-badge'; el.innerHTML = '● No Data'; el.style.background = '#f1f5f9'; el.style.color = '#64748b'; }
                };
                setNilBadge('temp-badge');
                setNilBadge('hum-badge');
                setNilBadge('air-badge');
                setNilBadge('tds-badge');

                // Set status bar to -- (using -1 to avoid color classes if possible, or just default)
                updateStatusBar('temp',  -1, '--');
                updateStatusBar('hum',   -1, '--');
                updateStatusBar('air',   -1, '--');
                updateStatusBar('water', -1, '--');
                
                // Connection badge shows Offline
                const connBadge = document.getElementById('connection-status');
                const connIcon = document.getElementById('conn-icon');
                const connText = document.getElementById('conn-text');
                if (connBadge && connIcon && connText) {
                    connBadge.style.display = 'inline-flex';
                    connBadge.style.borderColor = 'rgba(239, 68, 68, 0.4)';
                    connBadge.style.background = 'rgba(239, 68, 68, 0.1)';
                    connBadge.style.color = '#f87171'; // Red
                    connIcon.textContent = '⚠️';
                    connText.textContent = 'Offline (' + diffMinsDisplay + 'm ago)';
                }
            } else {
                // Update current values (Live)
                document.getElementById('temp-val').innerHTML = latest.temperature + '<span class="card-unit">°C</span>';
                document.getElementById('hum-val').innerHTML  = latest.humidity    + '<span class="card-unit">%</span>';
                document.getElementById('air-val').innerHTML   = latest.air_quality + '<span class="card-unit">ppm</span>';
                document.getElementById('tds-val').innerHTML   = latest.tds         + '<span class="card-unit">ppm</span>';

                // Calculate corrected statuses (Software Override for FPGA bug)
                const stT = getCorrectedStatus(latest.temperature, 'temp', latest.region);
                const stH = getCorrectedStatus(latest.humidity,    'hum',  latest.region);
                const stA = getCorrectedStatus(latest.air_quality,  'air',  latest.region);
                const stW = getCorrectedStatus(latest.tds,          'water',latest.region);

                // Update status badges on cards
                updateStatusBadge('temp-badge', stT);
                updateStatusBadge('hum-badge',  stH);
                updateStatusBadge('air-badge',  stA);
                updateStatusBadge('tds-badge',  stW);

                // Update status summary bar
                updateStatusBar('temp',  stT, latest.temperature + '°C');
                updateStatusBar('hum',   stH, latest.humidity + '%');
                updateStatusBar('air',   stA, latest.air_quality + ' ppm');
                updateStatusBar('water', stW, latest.tds + ' ppm');

                // Connection badge shows Live
                const connBadge = document.getElementById('connection-status');
                const connIcon = document.getElementById('conn-icon');
                const connText = document.getElementById('conn-text');
                if (connBadge && connIcon && connText) {
                    connBadge.style.display = 'inline-flex';
                    connBadge.style.borderColor = 'rgba(16, 185, 129, 0.4)';
                    connBadge.style.background = 'rgba(16, 185, 129, 0.1)';
                    connBadge.style.color = '#4ade80'; // Green
                    connIcon.textContent = '🟢';
                    connText.textContent = 'Live';
                }
            }

            // Update region badge
            updateRegion(latest.region);

            // Prepare chart data (oldest first)
            const reversed = data.slice().reverse();
            const labels = reversed.map(d => {
                const raw = d.timestamp.endsWith('Z') ? d.timestamp : d.timestamp + 'Z';
                const date = new Date(raw);
                return date.toLocaleString('en-IN', {
                    timeZone: 'Asia/Kolkata',
                    hour: '2-digit', minute: '2-digit', hour12: false
                });
            });

            updateChart(tempChart, labels, reversed.map(d => d.temperature));
            updateChart(humChart,  labels, reversed.map(d => d.humidity));
            updateChart(airChart,  labels, reversed.map(d => d.air_quality));
            updateChart(tdsChart,  labels, reversed.map(d => d.tds));
        }
    } catch (err) {
        console.error('Refresh failed:', err);
    }
}

function updateChart(chart, labels, data) {
    if (!chart) return;
    chart.data.labels = labels;
    chart.data.datasets[0].data = data;
    chart.update();
}

// =============================================================================
// CHART INIT
// =============================================================================
const commonOptions = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { intersect: false, mode: 'index' },
    scales: {
        x: {
            grid: { color: 'rgba(148,163,184,0.06)' },
            ticks: { maxTicksLimit: 6, maxRotation: 0, color: '#64748b', font: { size: 10 } }
        },
        y: {
            beginAtZero: false,
            grid: { color: 'rgba(148,163,184,0.06)' },
            ticks: { color: '#64748b', font: { size: 10 } }
        }
    },
    plugins: { legend: { display: false } },
    elements: {
        point: { radius: 0, hitRadius: 10, hoverRadius: 5 },
        line: { borderWidth: 2.5 }
    }
};

function makeChartConfig(label, color) {
    return {
        type: 'line',
        data: {
            labels: [],
            datasets: [{
                label: label,
                data: [],
                borderColor: color,
                backgroundColor: color + '15',
                fill: true,
                tension: 0.4,
                pointBackgroundColor: color
            }]
        },
        options: commonOptions
    };
}

// =============================================================================
// IST CLOCK
// =============================================================================
function updateISTClock() {
    const now = new Date();
    const istStr = now.toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true
    });
    const el = document.getElementById('ist-time');
    if (el) el.textContent = istStr + ' IST';
}

// =============================================================================
// DEMO DATA GENERATION
// =============================================================================
function generateDemoData(metric, pointCount) {
    const now = Date.now();
    const interval = 5 * 60 * 1000; // 5 minute intervals
    const labels = [];
    const data = [];
    const seed = metric.sdg * 137; // deterministic per-SDG

    for (let i = 0; i < pointCount; i++) {
        const t = now - (pointCount - 1 - i) * interval;
        const date = new Date(t);
        labels.push(date.toLocaleString('en-IN', {
            timeZone: 'Asia/Kolkata',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false
        }));

        // Sine wave + secondary oscillation + pseudo-random noise
        const phase = (i + seed) * 0.15;
        const noise = Math.sin((i + seed) * 2.7) * 0.3 + Math.cos((i + seed) * 4.1) * 0.2;
        const value = metric.base + metric.amp * (Math.sin(phase) * 0.6 + Math.sin(phase * 0.3) * 0.25 + noise * 0.15);
        data.push(parseFloat(value.toFixed(metric.dec)));
    }

    return { labels, data };
}

function populateDemoCharts() {
    demoMetrics.forEach(function(m) {
        var chart = demoCharts[m.canvas];
        if (!chart) return;
        var result = generateDemoData(m, 24);
        chart.data.labels = result.labels;
        chart.data.datasets[0].data = result.data;
        chart.update();

        // Update the current value display
        var latestVal = result.data[result.data.length - 1];
        var el = document.getElementById(m.valId);
        if (el) el.innerHTML = latestVal + '<span class="card-unit">' + m.unit + '</span>';
    });
}

window.onload = async function() {
    // --- Live sensor charts ---
    tempChart = new Chart(document.getElementById('tempChart').getContext('2d'), makeChartConfig('Temperature', '#ef4444'));
    humChart  = new Chart(document.getElementById('humChart').getContext('2d'),  makeChartConfig('Humidity',    '#3b82f6'));
    airChart  = new Chart(document.getElementById('airChart').getContext('2d'),  makeChartConfig('Air Quality', '#10b981'));
    tdsChart  = new Chart(document.getElementById('tdsChart').getContext('2d'),  makeChartConfig('Water TDS',   '#8b5cf6'));

    // --- Demo SDG charts ---
    demoMetrics.forEach(function(m) {
        var el = document.getElementById(m.canvas);
        if (el) {
            demoCharts[m.canvas] = new Chart(el.getContext('2d'), makeChartConfig(m.label, m.color));
        }
    });

    // Set initial history state so first back-press doesn't exit the site
    history.replaceState({ view: 'dashboard', sdgId: 'all' }, '');

    // Start IST clock, updating every second
    updateISTClock();
    setInterval(updateISTClock, 1000);

    // Populate demo charts with simulated data
    populateDemoCharts();
    // Refresh demo data every 5 minutes to keep it alive
    setInterval(populateDemoCharts, 300000);

    await refreshData();
    setInterval(refreshData, 30000);
};
</script>
</body>
</html>`

    return c.html(html)
})

export default app
