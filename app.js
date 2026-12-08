const STORAGE_KEY = 'vct_manager_2026_fm27_pure2d_v15';

// =========================================================================
// 1. TÀI NGUYÊN & TỌA ĐỘ CALLOUTS TỪ VALORANT-API.COM + LƯỚI PIXEL NAVGRID 76x76
// =========================================================================
const RIOT_ASSETS = { loaded: false, agents: {}, weapons: {}, skins: {}, maps: {} };
const DYNAMIC_GRAPH_CACHE = {};
const NAVGRID_CACHE = {};
const GRID_N = 76;

async function fetchOfficialValorantAssets() {
    try {
        const [agRes, wpRes, mpRes] = await Promise.all([
            fetch('https://valorant-api.com/v1/agents?isPlayableCharacter=true'),
            fetch('https://valorant-api.com/v1/weapons'),
            fetch('https://valorant-api.com/v1/maps')
        ]);
        const [agJson, wpJson, mpJson] = await Promise.all([agRes.json(), wpRes.json(), mpRes.json()]);

        if (agJson.data) {
            agJson.data.forEach(a => {
                const iconUrl = a.displayIconSmall || a.displayIcon;
                const imgObj = new Image();
                imgObj.crossOrigin = "anonymous";
                if (iconUrl) imgObj.src = iconUrl;
                RIOT_ASSETS.agents[a.displayName.toLowerCase()] = { icon: iconUrl, imgObj };
            });
        }
        if (wpJson.data) {
            wpJson.data.forEach(w => {
                RIOT_ASSETS.weapons[w.displayName] = { icon: w.displayIcon, killIcon: w.killStreamIcon || w.displayIcon };
                (w.skins || []).forEach(sk => {
                    if (sk.displayName && sk.displayIcon) RIOT_ASSETS.skins[sk.displayName.toLowerCase()] = sk.displayIcon;
                });
            });
        }
        if (mpJson.data) {
            mpJson.data.forEach(m => {
                const imgObj = new Image();
                imgObj.crossOrigin = "anonymous";
                if (m.displayIcon) imgObj.src = m.displayIcon;

                const parsedCallouts = [];
                if (Array.isArray(m.callouts) && m.xMultiplier && m.yMultiplier) {
                    m.callouts.forEach(c => {
                        if (!c.location) return;
                        const rx = c.location.y * m.xMultiplier + m.xScalarToAdd;
                        const ry = c.location.x * m.yMultiplier + m.yScalarToAdd;
                        if (rx > 0.04 && rx < 0.96 && ry > 0.04 && ry < 0.96) {
                            parsedCallouts.push({
                                regionName: c.regionName || "",
                                superRegionName: c.superRegionName || "",
                                fullName: `${c.superRegionName || ""} ${c.regionName || ""}`.trim(),
                                rx, ry
                            });
                        }
                    });
                }
                RIOT_ASSETS.maps[m.displayName.toLowerCase()] = {
                    splash: m.splash || m.listViewIcon,
                    imgObj,
                    callouts: parsedCallouts
                };
            });
        }

        Object.keys(DYNAMIC_GRAPH_CACHE).forEach(k => delete DYNAMIC_GRAPH_CACHE[k]);
        Object.keys(NAVGRID_CACHE).forEach(k => delete NAVGRID_CACHE[k]);
        RIOT_ASSETS.loaded = true;

        if (state) {
            renderAll();
            if (state.match && state.match.vetoStep <= 3) renderBo3MapVeto();
            if (state.match && document.getElementById('draft-section').style.display !== 'none') renderAgentDraft();
            if (state.match && document.getElementById('sim-section').style.display !== 'none') {
                if (state.match.phase === "BUY") assignTacticalRolesAndPositions("BUY");
                renderFM27SidePanels();
            }
        }
    } catch (e) { console.warn("Offline fallback:", e); }
}

function getAgentIconUrl(agentName, code = "AG") {
    const found = RIOT_ASSETS.agents[(agentName || "jett").toLowerCase()];
    if (found && found.icon) return found.icon;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#1b2733"/><text x="50%" y="55%" dominant-baseline="middle" text-anchor="middle" fill="#00e5b0" font-family="sans-serif" font-weight="900" font-size="24">${code}</text></svg>`;
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function getWeaponIconHtml(wName) {
    const wp = RIOT_ASSETS.weapons[wName];
    if (wp && wp.killIcon) return `<img src="${wp.killIcon}" class="kf-gun-img" alt="${wName}">`;
    return `<span>[${wName}]</span>`;
}

function getSkinPreviewUrl(skinName, fallbackWeapon) {
    const lower = skinName.toLowerCase();
    for (const [k, url] of Object.entries(RIOT_ASSETS.skins)) {
        if (k.includes(lower) || (lower.includes("champions") && k.includes("champions") && k.includes("phantom"))) return url;
    }
    return RIOT_ASSETS.weapons[fallbackWeapon]?.icon || "";
}

// =========================================================================
// 2. DỰNG ĐỒ THỊ ĐỊA HÌNH CHÍNH XÁC & LƯỚI VẬT LÝ PIXEL A* (KHÔNG ĐI XUYÊN TƯỜNG)
// =========================================================================
function rotatePoint90CW(x, y, rotSteps) {
    let nx = x, ny = y;
    for (let i = 0; i < rotSteps; i++) { const tx = 1 - ny, ty = nx; nx = tx; ny = ty; }
    return { x: nx, y: ny };
}

function getMapGraph(mapName) {
    const lower = (mapName || "Ascent").toLowerCase();
    if (DYNAMIC_GRAPH_CACHE[lower]) return DYNAMIC_GRAPH_CACHE[lower];

    const mapAsset = RIOT_ASSETS.maps[lower];
    if (!mapAsset || !Array.isArray(mapAsset.callouts) || mapAsset.callouts.length < 6) {
        return {
            rotSteps: 0,
            nodes: {
                atkSpawn: { x: 0.50, y: 0.86, label: "Attacker Spawn" },
                defSpawn: { x: 0.50, y: 0.14, label: "Defender Spawn" },
                aLobby: { x: 0.73, y: 0.70, label: "A Lobby" },
                aMain:  { x: 0.77, y: 0.49, label: "A Main" },
                aSite:  { x: 0.75, y: 0.28, label: "A Site" },
                midBot: { x: 0.50, y: 0.66, label: "Bottom Mid" },
                mid:    { x: 0.50, y: 0.48, label: "Mid Courtyard" },
                midTop: { x: 0.50, y: 0.28, label: "Mid Arch" },
                bLobby: { x: 0.27, y: 0.70, label: "B Lobby" },
                bMain:  { x: 0.23, y: 0.49, label: "B Main" },
                bSite:  { x: 0.25, y: 0.28, label: "B Site" }
            },
            edges: [
                ["atkSpawn","aLobby"],["atkSpawn","midBot"],["atkSpawn","bLobby"],
                ["aLobby","aMain"],["aMain","aSite"],["midBot","mid"],["mid","midTop"],
                ["midTop","aSite"],["midTop","bSite"],["bLobby","bMain"],["bMain","bSite"],
                ["defSpawn","aSite"],["defSpawn","midTop"],["defSpawn","bSite"]
            ],
            sites: { "Site A": "aSite", "Site B": "bSite" },
            chokes: { "Site A": "aMain", "Site B": "bMain" },
            lobbies: { "Site A": "aLobby", "Site B": "bLobby" },
            defHold: ["aSite", "aMain", "midTop", "bMain", "bSite"]
        };
    }

    const atkSpawnRaw = mapAsset.callouts.find(c =>
        c.regionName.toLowerCase() === "spawn" && c.superRegionName.toLowerCase().includes("attacker")
    ) || mapAsset.callouts[0];

    let rotSteps = 0, bestY = -1;
    for (let r = 0; r < 4; r++) {
        const pt = rotatePoint90CW(atkSpawnRaw.rx, atkSpawnRaw.ry, r);
        if (pt.y > bestY) { bestY = pt.y; rotSteps = r; }
    }

    const pad = 22 / 640, scale = (640 - 44) / 640;
    const toNorm = (rx, ry) => {
        const p = rotatePoint90CW(rx, ry, rotSteps);
        return { x: pad + p.x * scale, y: pad + p.y * scale };
    };

    const nodes = {}, sites = {}, chokes = {}, lobbies = {}, defHold = [];
    mapAsset.callouts.forEach((c, idx) => {
        const pt = toNorm(c.rx, c.ry);
        const key = `c_${idx}`;
        const rLow = c.regionName.toLowerCase();
        const sLow = c.superRegionName.toLowerCase();
        nodes[key] = { x: pt.x, y: pt.y, label: c.fullName, superReg: c.superRegionName };

        if (rLow === "spawn" && sLow.includes("attacker")) nodes["atkSpawn"] = { x: pt.x, y: pt.y, label: "Attacker Spawn" };
        if (rLow === "spawn" && sLow.includes("defender")) nodes["defSpawn"] = { x: pt.x, y: pt.y, label: "Defender Spawn" };
        if (rLow === "site" && ["A", "B", "C"].includes(c.superRegionName)) {
            sites[`Site ${c.superRegionName}`] = key;
            defHold.push(key);
        }
    });

    if (!nodes["atkSpawn"]) nodes["atkSpawn"] = { x: 0.50, y: 0.85, label: "Attacker Spawn" };
    if (!nodes["defSpawn"]) nodes["defSpawn"] = { x: 0.50, y: 0.15, label: "Defender Spawn" };
    if (!sites["Site A"]) sites["Site A"] = Object.keys(nodes)[0];
    if (!sites["Site B"]) sites["Site B"] = Object.keys(nodes)[1];

    // Xác định Chokepoint (Cửa vào Site cho Initiator/Controller đứng ném đồ) & Lobby (Vị trí cho Sentinel đứng canh Flank!)
    Object.entries(sites).forEach(([sName, sKey]) => {
        const sNode = nodes[sKey];
        const candidates = Object.keys(nodes).filter(k => k !== sKey && k !== "atkSpawn" && k !== "defSpawn");
        // Chokepoint: Nút nằm phía dưới Site một chút (hướng phe Công đi lên: y lớn hơn Site khoảng 0.08..0.24)
        const chokeKey = candidates
            .filter(k => nodes[k].y > sNode.y + 0.04)
            .sort((a, b) => Math.hypot(nodes[a].x - sNode.x, nodes[a].y - sNode.y) - Math.hypot(nodes[b].x - sNode.x, nodes[b].y - sNode.y))[0] || sKey;
        chokes[sName] = chokeKey;

        // Lobby / Flank Anchor: Nút nằm sâu hơn về nửa sân phe Công (y > 0.56) gần trục X của Site
        const lobbyKey = candidates
            .filter(k => nodes[k].y > 0.54)
            .sort((a, b) => Math.abs(nodes[a].x - sNode.x) - Math.abs(nodes[b].x - sNode.x))[0] || "atkSpawn";
        lobbies[sName] = lobbyKey;
    });

    Object.keys(nodes).forEach(k => {
        if (defHold.length < 7 && nodes[k].y > 0.22 && nodes[k].y < 0.52 && !defHold.includes(k)) defHold.push(k);
    });
    while (defHold.length < 5) defHold.push(sites["Site A"]);

    const allKeys = Object.keys(nodes);
    const edges = [];
    allKeys.forEach(k1 => {
        allKeys.filter(k2 => k2 !== k1)
            .map(k2 => ({ key: k2, d: Math.hypot(nodes[k1].x - nodes[k2].x, nodes[k1].y - nodes[k2].y) }))
            .sort((a, b) => a.d - b.d).slice(0, 3)
            .forEach(nb => {
                if (!edges.some(([u, v]) => (u === k1 && v === nb.key) || (u === nb.key && v === k1))) edges.push([k1, nb.key]);
            });
    });

    DYNAMIC_GRAPH_CACHE[lower] = { rotSteps, nodes, edges, sites, chokes, lobbies, defHold };
    return DYNAMIC_GRAPH_CACHE[lower];
}

function getNavGrid(mapName) {
    const lower = (mapName || "Ascent").toLowerCase();
    if (NAVGRID_CACHE[lower]) return NAVGRID_CACHE[lower];

    const mapAsset = RIOT_ASSETS.maps[lower];
    const graph = getMapGraph(mapName);
    if (!mapAsset || !mapAsset.imgObj || !mapAsset.imgObj.complete || mapAsset.imgObj.naturalWidth === 0) return null;

    const off = document.createElement('canvas');
    off.width = GRID_N; off.height = GRID_N;
    const oCtx = off.getContext('2d');
    const pad = (22 / 640) * GRID_N;

    oCtx.save();
    oCtx.translate(GRID_N / 2, GRID_N / 2);
    oCtx.rotate(((graph.rotSteps || 0) * Math.PI) / 2);
    oCtx.drawImage(mapAsset.imgObj, -(GRID_N / 2) + pad, -(GRID_N / 2) + pad, GRID_N - pad * 2, GRID_N - pad * 2);
    oCtx.restore();

    let data;
    try { data = oCtx.getImageData(0, 0, GRID_N, GRID_N).data; } catch (e) { return null; }

    const walkable = Array.from({ length: GRID_N }, () => Array(GRID_N).fill(false));
    let count = 0;
    for (let y = 0; y < GRID_N; y++) {
        for (let x = 0; x < GRID_N; x++) {
            const idx = (y * GRID_N + x) * 4;
            if (data[idx + 3] > 85 && (data[idx] + data[idx + 1] + data[idx + 2]) / 3 > 50) {
                walkable[y][x] = true; count++;
            }
        }
    }
    if (count < 240) return null;

    Object.values(graph.nodes).forEach(nd => {
        const cx = Math.floor(nd.x * GRID_N), cy = Math.floor(nd.y * GRID_N);
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            if (walkable[cy + dy]?.[cx + dx] !== undefined) walkable[cy + dy][cx + dx] = true;
        }
    });

    NAVGRID_CACHE[lower] = walkable;
    return walkable;
}

function findAStarWaypoints(walkable, x1, y1, x2, y2) {
    if (!walkable) return [{ x: x2, y: y2 }];
    const sx = Math.max(1, Math.min(GRID_N - 2, Math.floor(x1 * GRID_N)));
    const sy = Math.max(1, Math.min(GRID_N - 2, Math.floor(y1 * GRID_N)));
    let tx = Math.max(1, Math.min(GRID_N - 2, Math.floor(x2 * GRID_N)));
    let ty = Math.max(1, Math.min(GRID_N - 2, Math.floor(y2 * GRID_N)));

    if (!walkable[ty][tx]) {
        for (let r = 1; r <= 4; r++) {
            let ok = false;
            for (let dy = -r; dy <= r && !ok; dy++) for (let dx = -r; dx <= r && !ok; dx++) {
                if (walkable[ty + dy]?.[tx + dx]) { tx += dx; ty += dy; ok = true; }
            }
            if (ok) break;
        }
    }

    const key = (x, y) => y * GRID_N + x;
    const open = [{ x: sx, y: sy, g: 0, f: Math.hypot(tx - sx, ty - sy) }];
    const came = new Map(), gMap = new Map([[key(sx, sy), 0]]);
    const dirs = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];

    let steps = 0;
    while (open.length > 0 && steps < 1100) {
        steps++;
        open.sort((a, b) => a.f - b.f);
        const cur = open.shift();
        if (Math.abs(cur.x - tx) <= 1 && Math.abs(cur.y - ty) <= 1) {
            const pts = [];
            let k = key(cur.x, cur.y);
            while (came.has(k)) {
                pts.push({ x: ((k % GRID_N) + 0.5) / GRID_N, y: (Math.floor(k / GRID_N) + 0.5) / GRID_N });
                k = came.get(k);
            }
            pts.reverse();
            return pts.filter((_, i) => i % 2 === 0 || i === pts.length - 1);
        }
        for (const [dx, dy] of dirs) {
            const nx = cur.x + dx, ny = cur.y + dy;
            if (!walkable[ny]?.[nx]) continue;
            const wallPad = (!walkable[ny + 1]?.[nx] || !walkable[ny - 1]?.[nx] || !walkable[ny]?.[nx + 1] || !walkable[ny]?.[nx - 1]) ? 0.35 : 0;
            const ng = cur.g + (dx && dy ? 1.414 : 1) + wallPad;
            const nk = key(nx, ny);
            if (ng < (gMap.get(nk) ?? Infinity)) {
                came.set(nk, key(cur.x, cur.y)); gMap.set(nk, ng);
                open.push({ x: nx, y: ny, g: ng, f: ng + Math.hypot(tx - nx, ty - ny) });
            }
        }
    }
    return [{ x: x2, y: y2 }];
}

function hasClearSight2D(walkable, m, x1, y1, x2, y2, maxDist = 0.25) {
    const dist = Math.hypot(x2 - x1, y2 - y1);
    if (dist > maxDist) return false;

    for (const u of m.activeUtilities) {
        if (u.type === "SMOKE") {
            const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
            if (l2 > 0) {
                const t = Math.max(0, Math.min(1, ((u.x - x1) * dx + (u.y - y1) * dy) / l2));
                if (Math.hypot(u.x - (x1 + t * dx), u.y - (y1 + t * dy)) < 0.04) return false;
            }
        } else if (u.type === "WALL") {
            const ccw = (ax, ay, bx, by, cx, cy) => (cy - ay) * (bx - ax) > (by - ay) * (cx - ax);
            if (ccw(x1, y1, u.x1, u.y1, u.x2, u.y2) !== ccw(x2, y2, u.x1, u.y1, u.x2, u.y2) &&
                ccw(x1, y1, x2, y2, u.x1, u.y1) !== ccw(x1, y1, x2, y2, u.x2, u.y2)) return false;
        }
    }

    if (walkable) {
        const samples = Math.max(6, Math.ceil(dist * GRID_N * 1.3));
        let hits = 0;
        for (let s = 1; s < samples; s++) {
            const r = s / samples;
            const gx = Math.floor((x1 + (x2 - x1) * r) * GRID_N);
            const gy = Math.floor((y1 + (y2 - y1) * r) * GRID_N);
            if (walkable[gy]?.[gx] === false && ++hits >= 2) return false;
        }
    }
    return true;
}

// =========================================================================
// 3. DỮ LIỆU ĐẶC VỤ, VAI TRÒ CÁ NHÂN FM27 (PLAYER ROLES), ĐỘI TUYỂN & VŨ KHÍ
// =========================================================================
const FM_TACTICAL_ROLES = {
    ENTRY:   { label: "⚡ Entry (Mở góc Site)", short: "ENTRY" },
    TRADER:  { label: "🤝 Trader (Đi kèm đổi mạng)", short: "TRADE" },
    SUPPORT: { label: "📡 Support (Đứng sau ném đồ)", short: "SUPPORT" },
    ANCHOR:  { label: "👁️ Anchor / Canh móc lốp", short: "WATCH FLANK" },
    LURKER:  { label: "🥷 Lurker (Đánh lẻ cánh kia)", short: "LURK" }
};

const WEAPON_SHOP = [
    { name: "Classic", cost: 0, power: 0.8 },
    { name: "Ghost", cost: 500, power: 1.8 },
    { name: "Sheriff", cost: 800, power: 2.6 },
    { name: "Spectre", cost: 1600, power: 3.8 },
    { name: "Bulldog", cost: 2050, power: 5.0 },
    { name: "Phantom", cost: 2900, power: 7.4 },
    { name: "Vandal", cost: 2900, power: 7.5 },
    { name: "Operator", cost: 4700, power: 8.8 }
];

const AGENTS_DB = [
    { name: "Jett", code: "JT", role: "Duelist", ultMax: 8, isNew: false, counter: ["Cypher"] },
    { name: "Raze", code: "RZ", role: "Duelist", ultMax: 8, isNew: false, counter: ["KAY/O"] },
    { name: "Neon", code: "NN", role: "Duelist", ultMax: 7, isNew: false, counter: ["Cypher"] },
    { name: "Phoenix", code: "PX", role: "Duelist", ultMax: 6, isNew: false, counter: ["KAY/O"] },
    { name: "Reyna", code: "RY", role: "Duelist", ultMax: 6, isNew: false, counter: ["KAY/O"] },
    { name: "Yoru", code: "YR", role: "Duelist", ultMax: 7, isNew: false, counter: ["Fade"] },
    { name: "Iso", code: "IS", role: "Duelist", ultMax: 7, isNew: false, counter: ["Sova"] },
    { name: "Waylay", code: "WL", role: "Duelist", ultMax: 8, isNew: true, counter: ["Veto"] },
    { name: "Hush", code: "HS", role: "Duelist", ultMax: 8, isNew: true, counter: ["Veto"] },

    { name: "Sova", code: "SV", role: "Initiator", ultMax: 8, isNew: false, counter: ["Cypher"] },
    { name: "Breach", code: "BR", role: "Initiator", ultMax: 9, isNew: false, counter: ["Killjoy"] },
    { name: "Skye", code: "SK", role: "Initiator", ultMax: 8, isNew: false, counter: ["Viper"] },
    { name: "KAY/O", code: "KO", role: "Initiator", ultMax: 8, isNew: false, counter: ["Hush"] },
    { name: "Fade", code: "FD", role: "Initiator", ultMax: 8, isNew: false, counter: ["Yoru"] },
    { name: "Gekko", code: "GK", role: "Initiator", ultMax: 7, isNew: false, counter: ["Vyse"] },
    { name: "Tejo", code: "TJ", role: "Initiator", ultMax: 8, isNew: true, counter: ["Killjoy"] },

    { name: "Omen", code: "OM", role: "Controller", ultMax: 7, isNew: false, counter: ["Sova"] },
    { name: "Viper", code: "VP", role: "Controller", ultMax: 9, isNew: false, counter: ["Raze"] },
    { name: "Brimstone", code: "BM", role: "Controller", ultMax: 8, isNew: false, counter: ["Killjoy"] },
    { name: "Astra", code: "AS", role: "Controller", ultMax: 7, isNew: false, counter: ["Tejo"] },
    { name: "Harbor", code: "HB", role: "Controller", ultMax: 7, isNew: false, counter: ["Chamber"] },
    { name: "Clove", code: "CL", role: "Controller", ultMax: 8, isNew: false, counter: ["Iso"] },
    { name: "Miks", code: "MK", role: "Controller", ultMax: 8, isNew: true, counter: ["Cypher"] },

    { name: "Sage", code: "SG", role: "Sentinel", ultMax: 8, isNew: false, counter: ["Neon"] },
    { name: "Cypher", code: "CY", role: "Sentinel", ultMax: 6, isNew: false, counter: ["Jett"] },
    { name: "Killjoy", code: "KJ", role: "Sentinel", ultMax: 9, isNew: false, counter: ["Raze"] },
    { name: "Chamber", code: "CB", role: "Sentinel", ultMax: 8, isNew: false, counter: ["Reyna"] },
    { name: "Deadlock", code: "DL", role: "Sentinel", ultMax: 7, isNew: false, counter: ["Gekko"] },
    { name: "Vyse", code: "VY", role: "Sentinel", ultMax: 8, isNew: false, counter: ["Waylay"] },
    { name: "Veto", code: "VT", role: "Sentinel", ultMax: 8, isNew: true, counter: ["Hush"] }
];

const MAP_META = {
    "Ascent": ["Jett", "Sova", "Omen", "Killjoy", "KAY/O"],
    "Haven":  ["Neon", "Sova", "Omen", "Cypher", "Breach"],
    "Lotus":  ["Raze", "Fade", "Omen", "Viper", "Veto"],
    "Bind":   ["Raze", "Tejo", "Viper", "Vyse", "Gekko"],
    "Sunset": ["Hush", "Sova", "Miks", "Cypher", "Breach"],
    "Abyss":  ["Waylay", "Sova", "Astra", "Veto", "KAY/O"],
    "Pearl":  ["Jett", "Sova", "Astra", "Killjoy", "KAY/O"]
};
const MAPS_POOL = Object.keys(MAP_META);

const REGIONAL_INFO = {
    "Americas": { code: "AMR", hub: "Los Angeles" },
    "EMEA":     { code: "EMEA", hub: "Berlin" },
    "Pacific":  { code: "PAC", hub: "Seoul" },
    "China":    { code: "CN", hub: "Thượng Hải" }
};

const VCT_SEASON_STAGES = [
    { id: "KICKOFF", title: "VCT Regional Kickoff", format: "Triple-Elimination Bo3", desc: "Tranh vé dự Masters Santiago.", matchesCount: 3 },
    { id: "MASTERS_SANTIAGO", title: "VALORANT Masters Santiago", format: "12 Đội Quốc Tế • Chile", desc: "Giải quốc tế đầu năm.", matchesCount: 2 },
    { id: "STAGE_1", title: "VCT Stage 1 Khu Vực", format: "Vòng Bảng Bo3", desc: "Tranh vé đi Masters London.", matchesCount: 3 },
    { id: "MASTERS_LONDON", title: "VALORANT Masters London", format: "12 Đội Quốc Tế • UK", desc: "Đại chiến giữa mùa.", matchesCount: 2 },
    { id: "STAGE_2", title: "VCT Stage 2 & Play-Ins", format: "Vòng Bảng + Play-Ins", desc: "Tranh vé Champions Thượng Hải.", matchesCount: 3 },
    { id: "CHAMPIONS_SHANGHAI", title: "VALORANT Champions Shanghai", format: "16 Đội Mạnh Nhất Thế Giới", desc: "Chung kết thế giới!", matchesCount: 4 }
];

const VCT_2026_TEAMS = [
    {
        id: "t1", name: "T1", tag: "T1", region: "Pacific", bestMap: "Haven", budget: 195000,
        players: [
            { ign: "BuZz", role: "Duelist", agents: "Jett, Raze, Hush", aim: 94, sense: 90, mental: 92, clutch: 91, value: 64000 },
            { ign: "iZu", role: "Duelist", agents: "Yoru, Iso, Waylay", aim: 92, sense: 90, mental: 90, clutch: 89, value: 56000 },
            { ign: "stax", role: "Initiator", agents: "Sova, Breach, Tejo", aim: 89, sense: 95, mental: 94, clutch: 93, value: 58000 },
            { ign: "Munchkin", role: "Controller", agents: "Omen, Viper, Miks", aim: 90, sense: 96, mental: 95, clutch: 94, value: 62000 },
            { ign: "Meteor", role: "Sentinel", agents: "Killjoy, Veto, Cypher", aim: 95, sense: 91, mental: 93, clutch: 94, value: 65000 }
        ]
    },
    {
        id: "prx", name: "Paper Rex", tag: "PRX", region: "Pacific", bestMap: "Lotus", budget: 190000,
        players: [
            { ign: "something", role: "Duelist", agents: "Jett, Waylay, Hush", aim: 95, sense: 88, mental: 91, clutch: 92, value: 66000 },
            { ign: "Jinggg", role: "Duelist", agents: "Raze, Phoenix, Neon", aim: 94, sense: 87, mental: 91, clutch: 90, value: 63000 },
            { ign: "f0rsakeN", role: "Initiator", agents: "KAY/O, Tejo, Sova", aim: 94, sense: 95, mental: 93, clutch: 94, value: 68000 },
            { ign: "invy", role: "Initiator", agents: "Breach, KAY/O, Fade", aim: 93, sense: 92, mental: 92, clutch: 92, value: 60000 },
            { ign: "d4v41", role: "Sentinel", agents: "Vyse, Veto, Omen", aim: 90, sense: 94, mental: 93, clutch: 94, value: 58000 }
        ]
    },
    {
        id: "drx", name: "DRX", tag: "DRX", region: "Pacific", bestMap: "Abyss", budget: 190000,
        players: [
            { ign: "HYUNMIN", role: "Duelist", agents: "Jett, Waylay, Raze", aim: 94, sense: 88, mental: 90, clutch: 91, value: 60000 },
            { ign: "MaKo", role: "Controller", agents: "Omen, Viper, Astra", aim: 93, sense: 97, mental: 95, clutch: 96, value: 68000 },
            { ign: "Flashback", role: "Sentinel", agents: "Cypher, Veto, Vyse", aim: 94, sense: 91, mental: 92, clutch: 93, value: 62000 },
            { ign: "free1ng", role: "Initiator", agents: "Tejo, KAY/O, Sova", aim: 92, sense: 93, mental: 92, clutch: 91, value: 57000 },
            { ign: "BeYN", role: "Initiator", agents: "Fade, Sova, Breach", aim: 90, sense: 92, mental: 91, clutch: 91, value: 54000 }
        ]
    },
    {
        id: "zeta", name: "ZETA DIVISION", tag: "ZETA", region: "Pacific", bestMap: "Ascent", budget: 185000,
        players: [
            { ign: "Dep", role: "Duelist", agents: "Jett, Hush, Yoru", aim: 94, sense: 89, mental: 91, clutch: 92, value: 62000 },
            { ign: "SugarZ3ro", role: "Controller", agents: "Omen, Astra, Miks", aim: 93, sense: 95, mental: 94, clutch: 94, value: 63000 },
            { ign: "CLZ", role: "Initiator", agents: "Sova, KAY/O, Fade", aim: 90, sense: 93, mental: 92, clutch: 91, value: 55000 },
            { ign: "SyouTa", role: "Sentinel", agents: "Cypher, Killjoy, Veto", aim: 92, sense: 91, mental: 91, clutch: 92, value: 56000 },
            { ign: "Xdll", role: "Initiator", agents: "Fade, Breach, Tejo", aim: 90, sense: 90, mental: 90, clutch: 90, value: 52000 }
        ]
    },
    {
        id: "g2", name: "G2 Esports", tag: "G2", region: "Americas", bestMap: "Abyss", budget: 205000,
        players: [
            { ign: "jawgemo", role: "Duelist", agents: "Raze, Hush, Waylay", aim: 95, sense: 91, mental: 94, clutch: 93, value: 67000 },
            { ign: "trent", role: "Initiator", agents: "Tejo, Sova, Fade", aim: 94, sense: 95, mental: 93, clutch: 93, value: 65000 },
            { ign: "valyn", role: "Controller", agents: "Omen, Astra, Miks", aim: 91, sense: 97, mental: 96, clutch: 95, value: 66000 },
            { ign: "leaf", role: "Sentinel", agents: "Veto, Cypher, Viper", aim: 95, sense: 93, mental: 94, clutch: 95, value: 67000 },
            { ign: "babybay", role: "Duelist", agents: "Neon, KAY/O, Jett", aim: 91, sense: 91, mental: 92, clutch: 90, value: 55000 }
        ]
    },
    {
        id: "loud", name: "LOUD", tag: "LOUD", region: "Americas", bestMap: "Ascent", budget: 210000,
        players: [
            { ign: "dgzin", role: "Duelist", agents: "Jett, Neon, Hush", aim: 96, sense: 90, mental: 94, clutch: 93, value: 68000 },
            { ign: "cauanzin", role: "Initiator", agents: "Sova, Breach, Tejo", aim: 94, sense: 95, mental: 95, clutch: 95, value: 67000 },
            { ign: "pANcada", role: "Controller", agents: "Omen, Miks, Astra", aim: 93, sense: 96, mental: 96, clutch: 97, value: 68000 },
            { ign: "luk xo", role: "Sentinel", agents: "Veto, Vyse, Cypher", aim: 97, sense: 95, mental: 96, clutch: 98, value: 74000 },
            { ign: "v1nny", role: "Initiator", agents: "KAY/O, Gekko, Fade", aim: 89, sense: 95, mental: 94, clutch: 92, value: 56000 }
        ]
    },
    {
        id: "vit", name: "Team Vitality", tag: "VIT", region: "EMEA", bestMap: "Lotus", budget: 205000,
        players: [
            { ign: "Derke", role: "Duelist", agents: "Jett, Waylay, Hush", aim: 97, sense: 92, mental: 95, clutch: 94, value: 73000 },
            { ign: "Chronicle", role: "Initiator", agents: "Sova, Breach, Tejo", aim: 93, sense: 97, mental: 96, clutch: 96, value: 70000 },
            { ign: "PROFEK", role: "Controller", agents: "Omen, Miks, Astra", aim: 92, sense: 93, mental: 92, clutch: 93, value: 59000 },
            { ign: "Jamppi", role: "Initiator", agents: "KAY/O, Fade, Chamber", aim: 92, sense: 95, mental: 94, clutch: 93, value: 61000 },
            { ign: "Sayonara", role: "Sentinel", agents: "Veto, Vyse, Killjoy", aim: 94, sense: 91, mental: 92, clutch: 93, value: 62000 }
        ]
    },
    {
        id: "edg", name: "EDward Gaming", tag: "EDG", region: "China", bestMap: "Bind", budget: 205000,
        players: [
            { ign: "ZmjjKK", role: "Duelist", agents: "Hush, Jett, Neon", aim: 98, sense: 90, mental: 95, clutch: 96, value: 76000 },
            { ign: "stew", role: "Duelist", agents: "Yoru, Waylay, Jett", aim: 94, sense: 90, mental: 91, clutch: 92, value: 61000 },
            { ign: "Smoggy", role: "Controller", agents: "Omen, Clove, Miks", aim: 93, sense: 93, mental: 94, clutch: 94, value: 62000 },
            { ign: "CHICHOO", role: "Sentinel", agents: "Veto, Cypher, Viper", aim: 93, sense: 94, mental: 95, clutch: 96, value: 65000 },
            { ign: "nobody", role: "Initiator", agents: "Sova, Tejo, Gekko", aim: 90, sense: 94, mental: 93, clutch: 92, value: 58000 }
        ]
    }
];

const DEFAULT_SKINS = [
    { id: 1, name: "Kuronami Vandal", baseGun: "Vandal", tier: "Exclusive", color: "#00f0ff", costRP: 0, upgradeRP: 45, owned: true, upgraded: false, equipped: true, bonus: "+2.0 Aim & Headshot" },
    { id: 2, name: "Champions 2024 Phantom", baseGun: "Phantom", tier: "Champions", color: "#e5b84b", costRP: 80, upgradeRP: 50, owned: false, upgraded: false, equipped: false, bonus: "+4.5 Bản lĩnh Clutch" },
    { id: 3, name: "Prelude to Chaos Operator", baseGun: "Operator", tier: "Exclusive", color: "#a55eea", costRP: 55, upgradeRP: 40, owned: false, upgraded: false, equipped: false, bonus: "+3.5 Phản xạ Sniper" },
    { id: 4, name: "Neo Frontier Sheriff", baseGun: "Sheriff", tier: "Exclusive", color: "#ff9f43", costRP: 45, upgradeRP: 35, owned: false, upgraded: false, equipped: false, bonus: "+4.5 Sát thương Eco" }
];

// =========================================================================
// 4. WEB AUDIO SFX
// =========================================================================
let audioCtx = null, sfxEnabled = true;
function ensureAudio() {
    if (!sfxEnabled) return null;
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
}
function toggleAudioSFX(btn) { sfxEnabled = !sfxEnabled; btn.classList.toggle('active', sfxEnabled); btn.innerText = sfxEnabled ? "🔊" : "🔇"; }

function playShotSFX(weapon, isKill = false) {
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = weapon === "Operator" ? "sawtooth" : "triangle";
    osc.frequency.setValueAtTime(weapon === "Operator" ? 115 : 210, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.09);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain); gain.connect(ctx.destination);
    osc.start(now); osc.stop(now + 0.11);

    if (isKill) {
        const ding = ctx.createOscillator(), dGain = ctx.createGain();
        ding.type = "sine";
        ding.frequency.setValueAtTime(1046, now + 0.03);
        ding.frequency.exponentialRampToValueAtTime(1568, now + 0.18);
        dGain.gain.setValueAtTime(0.12, now + 0.03);
        dGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
        ding.connect(dGain); dGain.connect(ctx.destination);
        ding.start(now + 0.03); ding.stop(now + 0.23);
    }
}

function playBeepSFX(high = false) {
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime, osc = ctx.createOscillator(), g = ctx.createGain();
    osc.frequency.setValueAtTime(high ? 1320 : 880, now);
    g.gain.setValueAtTime(0.05, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(g); g.connect(ctx.destination); osc.start(now); osc.stop(now + 0.08);
}

// =========================================================================
// 5. QUẢN LÝ TRẠNG THÁI CHUNG, BÚT VẼ HLV & KÉO THẢ SA BÀN BUY PHASE
// =========================================================================
let state = loadGameData();
if (state) state.match = null;

let simSpeedMult = 1, isSimPaused = false;
let fogOfWarEnabled = true, showVisionCones = true, coachPenActive = false;
let teamTempo = 'BALANCED'; // CAUTIOUS | BALANCED | AGGRESSIVE
let currentAgentRoleFilter = 'ALL', currentStandingsMode = 'MY_REGION';
let animFrameId = null, lastFrameTime = performance.now(), secondAccumulator = 0;

let coachStrokes = [], isDrawingStroke = false;
let dragPlayerIdx = -1, rotateAimPlayerIdx = -1;

function toggleFogOfWar(btn) {
    fogOfWarEnabled = !fogOfWarEnabled;
    btn.classList.toggle('active', fogOfWarEnabled);
    btn.innerText = fogOfWarEnabled ? "🌫️ Fog: BẬT" : "👁️ Fog: TẮT";
}
function toggleVisionCones(btn) { showVisionCones = !showVisionCones; btn.classList.toggle('active', showVisionCones); }
function toggleCoachPen(btn) {
    coachPenActive = !coachPenActive;
    btn.classList.toggle('active', coachPenActive);
    document.getElementById('coach-draw-canvas')?.classList.toggle('drawing-mode', coachPenActive);
}
function clearCoachDrawings() {
    coachStrokes = [];
    const c = document.getElementById('coach-draw-canvas');
    if (c) c.getContext('2d').clearRect(0, 0, c.width, c.height);
}
function setTeamTempo(tempo, btn) {
    teamTempo = tempo;
    document.querySelectorAll('.fm-mentality-group .fm-pill').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    const msg = {
        CAUTIOUS: "Nhịp độ Thận trọng: Bắn rỉa trúng đạn hoặc mất máu sẽ lập tức giật lùi sau góc tường bảo toàn mạng!",
        BALANCED: "Nhịp độ Chuẩn kỷ luật: Support cắt Smoke & Flash ở Chokepoint xong Entry mới lao vào mở Site.",
        AGGRESSIVE: "Nhịp độ Áp đặt: Chủ động kẹp đôi Double-Peek đẩy nhanh chiếm khoảng trống!"
    };
    setAssManAdvice(msg[tempo]);
}
function setAssManAdvice(txt) {
    const el = document.getElementById('fm-assman-text');
    if (el) el.innerText = txt;
}

function bindBoardInteractions() {
    const drawCvs = document.getElementById('coach-draw-canvas');
    const mapCvs = document.getElementById('tactical-map-canvas');
    if (!drawCvs || !mapCvs || mapCvs._fmBound) return;
    mapCvs._fmBound = true;

    const getDrawPt = (e) => {
        const r = drawCvs.getBoundingClientRect();
        return { x: ((e.clientX - r.left) / r.width) * drawCvs.width, y: ((e.clientY - r.top) / r.height) * drawCvs.height };
    };
    drawCvs.addEventListener('mousedown', (e) => { if (coachPenActive) { isDrawingStroke = true; coachStrokes.push([getDrawPt(e)]); } });
    drawCvs.addEventListener('mousemove', (e) => {
        if (!isDrawingStroke || !coachPenActive) return;
        coachStrokes[coachStrokes.length - 1].push(getDrawPt(e));
        const ctx = drawCvs.getContext('2d');
        ctx.clearRect(0, 0, drawCvs.width, drawCvs.height);
        ctx.strokeStyle = "#e5b84b"; ctx.lineWidth = 3; ctx.lineCap = "round";
        coachStrokes.forEach(st => {
            if (st.length < 2) return;
            ctx.beginPath(); ctx.moveTo(st[0].x, st[0].y);
            st.forEach(p => ctx.lineTo(p.x, p.y)); ctx.stroke();
        });
    });

    // Tương tác Kéo Thả vị trí (Chuột trái) & Xoay hướng kê tâm (Chuột phải / Lăn chuột) trong Buy Phase
    const getNorm = (e) => {
        const r = mapCvs.getBoundingClientRect();
        return {
            nx: Math.max(0.06, Math.min(0.94, (e.clientX - r.left) / r.width)),
            ny: Math.max(0.06, Math.min(0.94, (e.clientY - r.top) / r.height))
        };
    };
    const hitOurPlayer = (nx, ny) => {
        const m = state?.match;
        if (!m) return -1;
        for (let i = m.playersState.length - 1; i >= 0; i--) {
            const p = m.playersState[i];
            if (p.alive && Math.hypot(p.nx - nx, p.ny - ny) <= 0.032) return i;
        }
        return -1;
    };

    mapCvs.addEventListener('contextmenu', e => e.preventDefault());
    mapCvs.addEventListener('mousedown', (e) => {
        const m = state?.match;
        if (!m || coachPenActive) return;
        const { nx, ny } = getNorm(e);
        const idx = hitOurPlayer(nx, ny);
        if (idx !== -1) {
            m.selectedIdx = idx;
            renderFM27SidePanels();
            if (m.phase === "BUY") {
                if (e.button === 2) { rotateAimPlayerIdx = idx; m.playersState[idx].customPreAim = true; }
                else if (e.button === 0) { dragPlayerIdx = idx; m.playersState[idx].customPinned = true; m.playersState[idx].waypoints = []; }
            }
        }
    });

    mapCvs.addEventListener('mousemove', (e) => {
        const m = state?.match;
        if (!m || m.phase !== "BUY" || coachPenActive) return;
        const { nx, ny } = getNorm(e);
        if (dragPlayerIdx !== -1) {
            const p = m.playersState[dragPlayerIdx];
            p.nx = nx;
            p.ny = m.ourSide === "ATTACKER" ? Math.max(0.53, ny) : Math.min(0.52, ny);
            setAssManAdvice(`📌 Đã đặt ${p.ign} giữ vị trí tùy chỉnh. Chuột phải kéo ra cửa để khóa hướng kê tâm (+15% phản xạ bắn phủ đầu)!`);
        } else if (rotateAimPlayerIdx !== -1) {
            const p = m.playersState[rotateAimPlayerIdx];
            p.lookAngle = Math.atan2(ny - p.ny, nx - p.nx);
            p.customPreAim = true;
        }
    });

    mapCvs.addEventListener('wheel', (e) => {
        const m = state?.match;
        if (!m || m.phase !== "BUY" || coachPenActive) return;
        const { nx, ny } = getNorm(e);
        const idx = hitOurPlayer(nx, ny);
        if (idx !== -1) {
            e.preventDefault();
            m.playersState[idx].lookAngle += (e.deltaY > 0 ? 0.22 : -0.22);
            m.playersState[idx].customPreAim = true;
        }
    }, { passive: false });

    window.addEventListener('mouseup', () => { isDrawingStroke = false; dragPlayerIdx = -1; rotateAimPlayerIdx = -1; });
}

// =========================================================================
// 6. HỆ THỐNG QUẢN LÝ ĐỘI BÓNG (ROSTER, MARKET, SKINS, STANDINGS)
// =========================================================================
function loadGameData() {
    try {
        const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY));
        if (parsed && Array.isArray(parsed.roster) && parsed.roster.length === 5) return parsed;
    } catch (e) {}
    return null;
}
function saveGameData() {
    if (!state) return;
    const { match, ...rest } = state;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(rest));
}
function resetGameData() {
    if (confirm("Đổi đội tuyển hoặc khởi tạo lại mùa giải VCT 2026?")) {
        cancelAnimationFrame(animFrameId);
        localStorage.removeItem(STORAGE_KEY);
        state = null;
        openTeamSelectionModal();
    }
}
function openTeamSelectionModal() { document.getElementById('team-select-modal').style.display = 'flex'; renderFranchiseModal('ALL'); }

function renderFranchiseModal(reg) {
    const list = reg === 'ALL' ? VCT_2026_TEAMS : VCT_2026_TEAMS.filter(t => t.region === reg);
    document.getElementById('franchise-selection-grid').innerHTML = list.map(t => `
        <div class="team-pick-card" onclick="selectFranchiseTeam('${t.id}')">
            <div>
                <div style="display:flex; justify-content:space-between;">
                    <span class="role-tag">VCT ${t.region}</span>
                    <strong style="color:var(--val-gold);">${calcRosterOVR(t.players, [])} OVR</strong>
                </div>
                <h3 style="color:white; margin:8px 0;">${t.name} (${t.tag})</h3>
                <p style="font-size:0.8rem; color:var(--val-teal); margin-bottom:8px;">${t.players.map(p => p.ign).join(', ')}</p>
            </div>
            <div style="display:flex; justify-content:space-between; font-size:0.76rem; color:#8c9fb3; border-top:1px solid var(--val-border); padding-top:7px;">
                <span>Quỹ: $${t.budget.toLocaleString()}</span><span>Map tủ: ${t.bestMap}</span>
            </div>
        </div>
    `).join('');
}

function selectFranchiseTeam(id) {
    const all = JSON.parse(JSON.stringify(VCT_2026_TEAMS));
    const chosen = all.find(t => t.id === id);
    state = {
        myTeamId: chosen.id, myTeamName: chosen.name, myTeamTag: chosen.tag, myRegion: chosen.region,
        budget: chosen.budget, rp: 180, vctPoints: 0, stageIndex: 0, stageMatchesPlayed: 0, kickoffStrikes: 0,
        transferWindowOpen: true, vodAnalyzed: false, roster: chosen.players,
        aiTeams: all.filter(t => t.id !== id).map(t => ({ ...t, wins: 0, losses: 0, pts: 0 })),
        skins: JSON.parse(JSON.stringify(DEFAULT_SKINS)), ourRecord: { wins: 0, losses: 0 }, match: null
    };
    document.getElementById('team-select-modal').style.display = 'none';
    saveGameData(); renderAll(); setupNewMatch();
}

function calcRosterOVR(players, skins) {
    const avg = players.reduce((a, p) => a + (p.aim * 0.4 + p.sense * 0.3 + p.mental * 0.15 + p.clutch * 0.15), 0) / 5;
    const sb = (skins || []).filter(s => s.equipped).length * 0.9;
    return Number((avg + sb).toFixed(1));
}
function getMyTeamOVR() { return calcRosterOVR(state.roster, state.skins); }
function getCurrentStageObj() { return VCT_SEASON_STAGES[Math.min(state.stageIndex, VCT_SEASON_STAGES.length - 1)]; }

function switchTab(id, btn) {
    document.querySelectorAll('.tab-content').forEach(e => e.classList.remove('active'));
    document.querySelectorAll('nav button').forEach(b => b.classList.remove('active'));
    document.getElementById('tab-' + id).classList.add('active');
    btn.classList.add('active');
    renderAll();
}

function updateHeader() {
    if (!state) return;
    const stg = getCurrentStageObj();
    document.getElementById('ui-team-tag').innerText = state.myTeamTag;
    document.getElementById('ui-my-team-name').innerText = state.myTeamName;
    document.getElementById('ui-tournament-phase').innerText = `● ${stg.title} (Trận Bo3 ${state.stageMatchesPlayed + 1}/${stg.matchesCount})`;
    document.getElementById('ui-budget').innerText = state.budget.toLocaleString();
    document.getElementById('ui-rp').innerText = state.rp;
    document.getElementById('ui-pts').innerText = state.vctPoints;
    document.getElementById('ui-lives-badge').innerText = stg.id === "KICKOFF" ? `Kickoff: ${state.kickoffStrikes}/3 Thua` : `VCT ${state.myRegion}`;
    document.getElementById('ui-transfer-status').innerText = state.transferWindowOpen ? "Chuyển Nhượng: MỞ" : "Chuyển Nhượng: KHÓA";
    document.getElementById('roster-title').innerText = `Đội Hình Chính Thức: ${state.myTeamName}`;
    document.getElementById('ui-my-region').innerText = `VCT ${state.myRegion}`;
    document.getElementById('ui-team-ovr').innerText = `${getMyTeamOVR()} OVR`;
}

function renderRoster() {
    document.getElementById('roster-grid').innerHTML = state.roster.map(p => {
        const sig = p.agents.split(',')[0].trim();
        return `
        <div class="card">
            <div style="display:flex; justify-content:space-between; align-items:center;">
                <span class="role-tag">${p.role}</span>
                <img src="${getAgentIconUrl(sig)}" style="width:34px; height:34px; border-radius:50%; border:1.5px solid var(--val-teal);">
            </div>
            <div class="player-name">${p.ign}</div>
            <div class="agent-pool">Tướng tủ: ${p.agents}</div>
            <div class="stat-row"><span>Aim & Phản xạ</span><strong>${p.aim}</strong></div>
            <div class="stat-bar"><div class="stat-fill" style="width:${p.aim}%"></div></div>
            <div class="stat-row"><span>Kỷ luật & Utility</span><strong>${p.sense}</strong></div>
            <div class="stat-bar"><div class="stat-fill" style="width:${p.sense}%; background:var(--val-gold);"></div></div>
            <div class="stat-row"><span>Bản lĩnh Clutch</span><strong>${p.clutch}</strong></div>
            <div class="stat-bar"><div class="stat-fill" style="width:${p.clutch}%; background:var(--val-teal);"></div></div>
        </div>`;
    }).join('');
}

function trainTeam() {
    if (state.budget < 6000) return alert("Cần $6,000!");
    state.budget -= 6000;
    state.roster.forEach(p => { p.aim = Math.min(99, p.aim + 1); p.sense = Math.min(99, p.sense + 1); p.clutch = Math.min(99, p.clutch + 1); });
    saveGameData(); renderAll(); alert("Bootcamp thành công!");
}
function vodReview() {
    if (state.budget < 3000 || state.vodAnalyzed) return alert(state.vodAnalyzed ? "Đã phân tích rồi!" : "Cần $3,000!");
    state.budget -= 3000; state.vodAnalyzed = true; saveGameData(); updateHeader(); alert("Đã phân tích VOD đối thủ (+2.5 OVR đọc bài)!");
}
function renderFormatTab() {
    document.getElementById('vct-roadmap-cards').innerHTML = VCT_SEASON_STAGES.map((stg, idx) => `
        <div class="card ${idx === state.stageIndex ? 'current-stage' : ''}">
            <span class="role-tag" style="background:${idx === state.stageIndex ? 'var(--val-teal)' : '#2c3e50'}; color:${idx === state.stageIndex ? '#000' : '#fff'};">
                ${idx === state.stageIndex ? 'ĐANG DIỄN RA' : (idx < state.stageIndex ? 'ĐÃ QUA' : 'SẮP TỚI')}
            </span>
            <h3 style="color:white; margin:10px 0 6px;">${stg.title}</h3>
            <p style="color:var(--val-teal); font-size:0.82rem; font-weight:bold; margin-bottom:6px;">${stg.format}</p>
            <p style="color:#9ab; font-size:0.83rem;">${stg.desc}</p>
        </div>
    `).join('');
}

// =========================================================================
// 7. BO3 VETO & AGENT DRAFT
// =========================================================================
function setupNewMatch() {
    if (!state) return;
    cancelAnimationFrame(animFrameId);
    const stg = getCurrentStageObj();
    const isReg = ["KICKOFF", "STAGE_1", "STAGE_2"].includes(stg.id);
    let pool = isReg ? state.aiTeams.filter(t => t.region === state.myRegion) : state.aiTeams.filter(t => t.region !== state.myRegion);
    if (!pool.length) pool = state.aiTeams;
    const opp = pool[Math.floor(Math.random() * pool.length)];

    state.match = {
        opponent: opp, oppOVR: calcRosterOVR(opp.players, []),
        vetoStep: 1, bannedMaps: [], seriesMaps: [], currentMapIdx: 0,
        seriesScoreUs: 0, seriesScoreThem: 0, vodBonus: state.vodAnalyzed ? 2.5 : 0,
        pickedMap: null, ourAgents: [], oppAgents: [], synergyBonus: 0,
        scoreUs: 0, scoreThem: 0, round: 1, ourSide: "ATTACKER",
        lossStreakUs: 0, lossStreakThem: 0, timeoutsLeft: 2, timeoutBoost: 0,
        phase: "IDLE", clockSec: 100, midCallUsed: false, savingMode: false,
        selectedIdx: 0, targetSite: "Site A",
        spikePlanted: false, spikePos: { x: 0.5, y: 0.3 },
        plantingProgress: 0, defusingProgress: 0, halfDefuse: false,
        tapDefuseDone: false, tapDefuseBaitTimer: 0,
        execPhaseState: "DEFAULT_HOLD", // DEFAULT_HOLD -> UTILITY_PREP -> ENTRY_GO -> POST_PLANT
        utilPrepTimer: 0,
        xKillsUs: 0, xKillsThem: 0, fbUs: 0, fbThem: 0, tradeCount: 0, retreatCount: 0,
        firstBloodTaken: false,
        activeUtilities: [], activeTracers: [], soundRipples: [], utilityArcs: [], deadMarkers: [], enemyGhosts: {},
        killfeedList: [], playersState: [], oppPlayersState: [], oppCredsAvg: 800, seriesFinished: false
    };
    state.vodAnalyzed = false; saveGameData();

    document.getElementById('veto-section').style.display = 'block';
    document.getElementById('draft-section').style.display = 'none';
    document.getElementById('sim-section').style.display = 'none';
    document.getElementById('btn-next-bo3-map').style.display = 'none';
    document.getElementById('btn-new-match').style.display = 'none';
    document.getElementById('round-log').innerHTML = '';
    renderBo3MapVeto();
}

function renderBo3MapVeto() {
    const m = state.match;
    const msg = ["", `Lượt 1: CẤM 1 bản đồ trước ${m.opponent.name}.`, `Lượt 2: CHỌN MAP 1 của bạn!`, `Lượt 3: CẤM thêm 1 bản đồ để chốt DECIDER.`, `Hoàn tất Veto!`];
    document.getElementById('veto-instruction').innerText = msg[m.vetoStep];
    document.getElementById('veto-summary-pills').innerHTML = m.seriesMaps.map((s, i) => `<span class="res-badge">MAP ${i + 1}: <strong>${s.map}</strong> (${s.picker})</span>`).join('');

    document.getElementById('map-pool-grid').innerHTML = MAPS_POOL.map(name => {
        const banned = m.bannedMaps.includes(name);
        const pickedObj = m.seriesMaps.find(s => s.map === name);
        const bg = RIOT_ASSETS.maps[name.toLowerCase()]?.splash || "";
        let cls = 'map-card', sub = m.vetoStep === 2 ? 'PICK' : 'BAN';
        if (banned) { cls += ' banned'; sub = 'ĐÃ CẤM'; }
        else if (pickedObj) {
            cls += pickedObj.picker === state.myTeamTag ? ' picked' : (pickedObj.picker === m.opponent.tag ? ' opp-picked' : ' decider-picked');
            sub = `MAP ${m.seriesMaps.indexOf(pickedObj) + 1}`;
        }
        return `<div class="${cls}" style="${bg ? `background-image:url('${bg}')` : ''}" onclick="handleBo3VetoClick('${name}')">
            <div style="font-weight:900; color:#fff;">${name.toUpperCase()}</div>
            <div style="font-size:0.73rem; color:#ddd; margin-top:4px;">${sub}</div>
        </div>`;
    }).join('');
}

function handleBo3VetoClick(mapName) {
    const m = state.match;
    if (m.vetoStep > 3 || m.bannedMaps.includes(mapName) || m.seriesMaps.some(s => s.map === mapName)) return;
    const avail = () => MAPS_POOL.filter(x => !m.bannedMaps.includes(x) && !m.seriesMaps.some(s => s.map === x));

    if (m.vetoStep === 1) {
        m.bannedMaps.push(mapName);
        const aiPool = avail().filter(x => x !== m.opponent.bestMap);
        m.bannedMaps.push((aiPool.length ? aiPool : avail())[0]);
        m.vetoStep = 2;
    } else if (m.vetoStep === 2) {
        m.seriesMaps.push({ map: mapName, picker: state.myTeamTag, winner: null, scoreStr: "" });
        const aiPick = avail().includes(m.opponent.bestMap) ? m.opponent.bestMap : avail()[0];
        m.seriesMaps.push({ map: aiPick, picker: m.opponent.tag, winner: null, scoreStr: "" });
        m.vetoStep = 3;
    } else if (m.vetoStep === 3) {
        m.bannedMaps.push(mapName);
        m.bannedMaps.push(avail()[0]);
        m.seriesMaps.push({ map: avail()[0], picker: "DECIDER", winner: null, scoreStr: "" });
        m.vetoStep = 4; renderBo3MapVeto();
        setTimeout(() => prepareMapInSeries(0), 550); return;
    }
    renderBo3MapVeto();
}

// Gán vai trò chiến thuật mặc định chuẩn VALORANT (Không bao giờ cho 5 người cùng 1 vai trò!)
function defaultTacticalDutyForRole(agentRole, slotIdx) {
    if (agentRole === "Duelist") return slotIdx === 0 ? "ENTRY" : "TRADER";
    if (agentRole === "Initiator") return "SUPPORT";
    if (agentRole === "Controller") return "SUPPORT";
    if (agentRole === "Sentinel") return "ANCHOR"; // Canh sườn / Anti-flank!
    return slotIdx === 4 ? "ANCHOR" : "TRADER";
}

function prepareMapInSeries(mapIdx) {
    const m = state.match;
    cancelAnimationFrame(animFrameId);
    m.currentMapIdx = mapIdx;
    m.pickedMap = m.seriesMaps[mapIdx].map;
    m.ourAgents = []; m.oppAgents = [];
    m.scoreUs = 0; m.scoreThem = 0; m.round = 1;
    m.ourSide = (mapIdx % 2 === 0) ? "ATTACKER" : "DEFENDER";
    m.lossStreakUs = 0; m.lossStreakThem = 0; m.timeoutsLeft = 2; m.oppCredsAvg = 800;
    m.xKillsUs = 0; m.xKillsThem = 0; m.fbUs = 0; m.fbThem = 0; m.tradeCount = 0; m.retreatCount = 0;

    m.playersState = state.roster.map((p, i) => ({
        ign: p.ign, role: p.role, aim: p.aim, sense: p.sense, clutch: p.clutch,
        tacticalDuty: defaultTacticalDutyForRole(p.role, i),
        behaviorTag: "HOLD",
        creds: 800, weapon: "Ghost", armor: 0, hp: 100,
        fireCooldown: 0, retreatTimer: 0, flashedTimer: 0, recentVictimOf: null, recentKillTimer: 0,
        ultPoints: 0, ultMax: 8, agent: "Jett", agentCode: "JT",
        kills: 0, deaths: 0, assists: 0, fb: 0, plants: 0, defuses: 0, combatScoreTotal: 0, alive: true,
        nx: 0.5, ny: 0.82, curNode: "atkSpawn", waypoints: [], lookAngle: -Math.PI / 2, customPinned: false, customPreAim: false
    }));

    m.oppPlayersState = m.opponent.players.map((p, i) => ({
        ign: p.ign, role: p.role, aim: p.aim, sense: p.sense || 90, clutch: p.clutch,
        tacticalDuty: defaultTacticalDutyForRole(p.role, i),
        behaviorTag: "HOLD",
        creds: 800, weapon: "Ghost", armor: 0, hp: 100,
        fireCooldown: 0, retreatTimer: 0, flashedTimer: 0, recentKillTimer: 0, isSpotted: false,
        ultPoints: 0, ultMax: 8, agent: "Jett", agentCode: "JT",
        kills: 0, deaths: 0, assists: 0, fb: 0, plants: 0, defuses: 0, combatScoreTotal: 0, alive: true,
        nx: 0.5, ny: 0.18, curNode: "defSpawn", waypoints: [], lookAngle: Math.PI / 2
    }));

    document.getElementById('veto-section').style.display = 'none';
    document.getElementById('sim-section').style.display = 'none';
    document.getElementById('draft-section').style.display = 'block';
    document.getElementById('btn-next-bo3-map').style.display = 'none';
    document.getElementById('draft-map-header').innerText = `Bước 2: Chọn Đặc Vụ — MAP ${mapIdx + 1}: ${m.pickedMap.toUpperCase()}`;
    document.getElementById('draft-hint').innerText = `Meta khuyến nghị trên ${m.pickedMap}: ${MAP_META[m.pickedMap].join(', ')}`;
    renderAgentDraft();
}

function proceedToNextBo3Map() { if (state.match && !state.match.seriesFinished) prepareMapInSeries(state.match.currentMapIdx + 1); }
function filterAgentRole(r, btn) {
    currentAgentRoleFilter = r;
    btn.parentElement.querySelectorAll('.speed-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active'); renderAgentDraft();
}

function renderAgentDraft() {
    const m = state.match, locked = [...m.ourAgents, ...m.oppAgents];
    document.getElementById('our-draft-slots').innerHTML = state.roster.map((p, i) => {
        const ag = m.ourAgents[i];
        return `<div class="draft-slot ${ag ? 'filled' : ''}">
            <div style="display:flex; align-items:center; gap:8px;">
                ${ag ? `<img src="${getAgentIconUrl(ag)}" style="width:30px; height:30px; border-radius:4px;">` : ''}
                <div><small style="color:var(--val-teal); font-weight:bold;">${p.ign}</small> <small style="color:#89a;">(${p.role})</small><br><strong>${ag || 'Chọn...'}</strong></div>
            </div>
            ${ag ? `<button class="btn-reset" onclick="state.match.ourAgents.splice(${i},1);renderAgentDraft();">Xóa</button>` : ''}
        </div>`;
    }).join('');

    const pool = currentAgentRoleFilter === 'ALL' ? AGENTS_DB : AGENTS_DB.filter(a => a.role === currentAgentRoleFilter);
    document.getElementById('agent-selection-grid').innerHTML = pool.map(ag => `
        <button class="agent-btn" ${locked.includes(ag.name) || m.ourAgents.length >= 5 ? 'disabled' : ''} onclick="pickAgent('${ag.name}')">
            <img src="${getAgentIconUrl(ag.name, ag.code)}">
            <div><strong>${ag.name}</strong> ${MAP_META[m.pickedMap].includes(ag.name) ? '⭐' : ''}</div>
            <small>${ag.role}</small>
        </button>
    `).join('');

    document.getElementById('opp-draft-slots').innerHTML = m.opponent.players.map((p, i) => {
        const ag = m.oppAgents[i];
        return `<div class="draft-slot ${ag ? 'opp-filled' : ''}">
            <div style="display:flex; align-items:center; gap:8px;">
                ${ag ? `<img src="${getAgentIconUrl(ag)}" style="width:30px; height:30px; border-radius:4px;">` : ''}
                <div><small style="color:var(--val-red); font-weight:bold;">${p.ign}</small><br><strong>${ag || 'Chờ...'}</strong></div>
            </div>
        </div>`;
    }).join('');
    document.getElementById('btn-confirm-draft').disabled = m.ourAgents.length !== 5;
}

function pickAgent(name) {
    const m = state.match;
    if (m.ourAgents.length >= 5) return;
    m.ourAgents.push(name);
    if (m.oppAgents.length < 5) {
        const role = m.opponent.players[m.oppAgents.length].role;
        const avail = AGENTS_DB.filter(a => ![...m.ourAgents, ...m.oppAgents].includes(a.name));
        const cands = avail.filter(a => a.role === role);
        m.oppAgents.push((cands.length ? cands : avail)[Math.floor(Math.random() * (cands.length || avail.length))].name);
    }
    renderAgentDraft();
}

function confirmDraft() {
    const m = state.match;
    ensureAudio();
    let duelistsSeen = 0;
    m.playersState.forEach((ps, i) => {
        const ag = AGENTS_DB.find(a => a.name === m.ourAgents[i]) || AGENTS_DB[0];
        ps.agent = ag.name; ps.agentCode = ag.code; ps.ultMax = ag.ultMax;
        if (ag.role === "Duelist") { ps.tacticalDuty = duelistsSeen === 0 ? "ENTRY" : "TRADER"; duelistsSeen++; }
        else ps.tacticalDuty = defaultTacticalDutyForRole(ag.role, i);
    });
    // Đảm bảo luôn có ít nhất 1 ENTRY mở góc và 1 ANCHOR canh móc lốp!
    if (!m.playersState.some(p => p.tacticalDuty === "ENTRY")) m.playersState[0].tacticalDuty = "ENTRY";
    if (!m.playersState.some(p => p.tacticalDuty === "ANCHOR")) m.playersState[4].tacticalDuty = "ANCHOR";

    let oppDuel = 0;
    m.oppPlayersState.forEach((ops, i) => {
        const ag = AGENTS_DB.find(a => a.name === m.oppAgents[i]) || AGENTS_DB[0];
        ops.agent = ag.name; ops.agentCode = ag.code; ops.ultMax = ag.ultMax;
        if (ag.role === "Duelist") { ops.tacticalDuty = oppDuel === 0 ? "ENTRY" : "TRADER"; oppDuel++; }
        else ops.tacticalDuty = defaultTacticalDutyForRole(ag.role, i);
    });

    const matched = m.ourAgents.filter(a => MAP_META[m.pickedMap].includes(a)).length;
    m.synergyBonus = Number((matched * 1.0 + m.vodBonus).toFixed(1));

    document.getElementById('draft-section').style.display = 'none';
    document.getElementById('sim-section').style.display = 'block';
    document.getElementById('hud-us-tag').innerText = state.myTeamTag;
    document.getElementById('hud-them-tag').innerText = m.opponent.tag;
    document.getElementById('ui-skin-bonus').innerText = `${m.pickedMap} • Synergy +${m.synergyBonus}`;

    bindBoardInteractions();
    clearCoachDrawings();
    startBuyPhaseFM27();
    lastFrameTime = performance.now();
    startFM27EngineLoop();
}

// =========================================================================
// 8. LÕI AI PHÂN TẦNG VAI TRÒ FM27 (XÓA SỔ ZERG RUSH, THÊM FALL BACK & TAP DEFUSE)
// =========================================================================
function setAgentDestination(agent, mapName, nodeKey, offsetAngle = 0, offsetDist = 0.014) {
    const graph = getMapGraph(mapName);
    const walkable = getNavGrid(mapName);
    const nd = graph.nodes[nodeKey];
    if (!agent.alive || !nd) return;

    const gx = Math.max(0.06, Math.min(0.94, nd.x + Math.cos(offsetAngle) * offsetDist));
    const gy = Math.max(0.06, Math.min(0.94, nd.y + Math.sin(offsetAngle) * offsetDist));
    agent.targetNodeKey = nodeKey;
    agent.waypoints = findAStarWaypoints(walkable, agent.nx, agent.ny, gx, gy);
}

// Phân công vị trí tách biệt rõ ràng theo từng Vai trò Chiến thuật (ENTRY / TRADER / SUPPORT / ANCHOR / LURKER)
function assignTacticalRolesAndPositions(stage) {
    const m = state.match;
    const graph = getMapGraph(m.pickedMap);
    const macro = document.getElementById('select-tactic').value;
    const weAreAtk = m.ourSide === "ATTACKER";
    const atkList = weAreAtk ? m.playersState : m.oppPlayersState;
    const defList = weAreAtk ? m.oppPlayersState : m.playersState;

    const siteKey = graph.sites[m.targetSite] || Object.values(graph.sites)[0];
    const chokeKey = graph.chokes[m.targetSite] || siteKey;
    const lobbyKey = graph.lobbies[m.targetSite] || "atkSpawn";
    const otherSiteName = Object.keys(graph.sites).find(s => s !== m.targetSite) || m.targetSite;
    const otherChokeKey = graph.chokes[otherSiteName] || Object.values(graph.sites)[1] || siteKey;

    if (stage === "BUY") {
        let atkStarts = Object.keys(graph.nodes).filter(k => k !== "atkSpawn" && k !== "defSpawn" && graph.nodes[k].y > 0.56);
        if (!atkStarts.length) atkStarts = ["atkSpawn"];

        atkList.forEach((p, i) => {
            const sk = atkStarts[i % atkStarts.length];
            p.curNode = sk;
            p.nx = graph.nodes[sk].x + (i - 2) * 0.014;
            p.ny = graph.nodes[sk].y;
            p.waypoints = []; p.lookAngle = -Math.PI / 2;
            p.behaviorTag = p.tacticalDuty;
        });

        // Phe Phòng Thủ rải đều giữ tất cả các Site & Mid (2-1-2 hoặc 2-2-1), không tụ 1 cục!
        defList.forEach((p, i) => {
            const hk = graph.defHold[i % graph.defHold.length] || siteKey;
            p.curNode = hk;
            p.nx = graph.nodes[hk].x + (i % 2 === 0 ? 0.012 : -0.012);
            p.ny = graph.nodes[hk].y;
            p.waypoints = []; p.lookAngle = Math.PI / 2;
            p.behaviorTag = "ANCHOR SITE";
        });
        return;
    }

    // GIAI ĐOẠN 1: DEFAULT / DÀN ĐỘI HÌNH CHIẾM KHOẢNG TRỐNG (1:40 -> 1:15)
    if (stage === "DEFAULT_HOLD") {
        atkList.forEach((p, i) => {
            if (!p.alive || (weAreAtk && p.customPinned)) return;
            if (p.tacticalDuty === "ANCHOR") {
                // Sentinel đứng ở Lobby/Sườn, quay mặt canh móc lốp sau lưng!
                setAgentDestination(p, m.pickedMap, lobbyKey, Math.PI / 2, 0.01);
                p.behaviorTag = "WATCH FLANK";
            } else if (p.tacticalDuty === "LURKER" || (macro === "split" && i === 3)) {
                // Lurker âm thầm đi sang Chokepoint cánh đối diện để rình bắt người xoay tua!
                setAgentDestination(p, m.pickedMap, otherChokeKey, 0, 0.01);
                p.behaviorTag = "LURK MID/WEAK";
            } else if (p.tacticalDuty === "SUPPORT") {
                // Initiator & Controller tiến ra giữ ở sau Chokepoint chuẩn bị ném đồ
                setAgentDestination(p, m.pickedMap, chokeKey, Math.PI * 0.6 + i * 0.4, 0.024);
                p.behaviorTag = "PREP UTIL";
            } else {
                // Entry & Trader áp sát mép trước Chokepoint rỉa máu thăm dò
                setAgentDestination(p, m.pickedMap, chokeKey, -Math.PI / 2 + i * 0.3, 0.012);
                p.behaviorTag = p.tacticalDuty === "ENTRY" ? "PROBE ANGLE" : "HOLD TRADE";
            }
        });
        return;
    }

    // GIAI ĐOẠN 2: SUPPORT DỪNG LẠI XẢ SMOKE/RECON/FLASH TRƯỚC KHI ENTRY LAO VÀO!
    if (stage === "UTILITY_PREP") {
        atkList.forEach((p, i) => {
            if (!p.alive) return;
            if (p.tacticalDuty === "ANCHOR") {
                setAgentDestination(p, m.pickedMap, lobbyKey, Math.PI / 2, 0.01);
                p.behaviorTag = "WATCH FLANK";
            } else if (p.tacticalDuty === "LURKER") {
                setAgentDestination(p, m.pickedMap, otherChokeKey, 0, 0.01);
                p.behaviorTag = "LURK PINCH";
            } else {
                // Tập kết trật tự ngay cửa Chokepoint chờ Flash/Smoke nổ (2.5 giây)!
                setAgentDestination(p, m.pickedMap, chokeKey, i * 1.1, 0.018);
                p.behaviorTag = p.tacticalDuty === "SUPPORT" ? "CASTING UTIL" : "WAIT FLASH";
            }
        });
        return;
    }

    // GIAI ĐOẠN 3: PHÂN LỚP TRÀN VÀO SITE (ENTRY VÀO TRƯỚC -> TRADER BÁM SÁT -> SUPPORT BỌC SAU -> ANCHOR GIỮ SƯỜN!)
    if (stage === "ENTRY_GO") {
        atkList.forEach((p, i) => {
            if (!p.alive) return;
            if (p.tacticalDuty === "ANCHOR") {
                // Sentinel KHÔNG BAO GIỜ chạy hùa vào chết chùm, đứng giữ đường rút lui & chống móc lốp ở Choke/Lobby!
                setAgentDestination(p, m.pickedMap, chokeKey, Math.PI / 2, 0.025);
                p.behaviorTag = "WATCH FLANK";
            } else if (p.tacticalDuty === "LURKER") {
                // Lurker đâm thẳng từ cánh phụ ép kẹp sườn Defender đang xoay tua!
                setAgentDestination(p, m.pickedMap, siteKey, Math.PI, 0.022);
                p.behaviorTag = "FLANK PINCH";
            } else if (p.tacticalDuty === "ENTRY") {
                // Duelist lao sâu vào mở góc Site
                setAgentDestination(p, m.pickedMap, siteKey, -Math.PI / 2, 0.018);
                p.behaviorTag = "⚡ ENTRY SITE";
            } else if (p.tacticalDuty === "TRADER") {
                // Trader bám sát ngay sau lưng Entry để bắn đổi mạng
                setAgentDestination(p, m.pickedMap, siteKey, 0.4, 0.016);
                p.behaviorTag = "🤝 TRADE READY";
            } else {
                // Support cầm Spike tiến vào trung tâm Site sau khi Entry đã mở khoảng trống
                setAgentDestination(p, m.pickedMap, siteKey, Math.PI / 2, 0.01);
                p.behaviorTag = "PLANT / COVER";
            }
        });

        // Bên Phòng Thủ: Chỉ xoay tua khi đã thực sự nghe báo động ở Site, nhưng chừa 1 Anchor giữ muộn 6s đề phòng Fake!
        if (m.siteAlerted) {
            defList.forEach((p, i) => {
                if (!p.alive) return;
                if (i === 4 && m.clockSec > 52) {
                    p.behaviorTag = "HOLD FAKE"; // Chống bài Fake Site!
                } else {
                    setAgentDestination(p, m.pickedMap, siteKey, -Math.PI / 2 + i * 0.5, 0.022);
                    p.behaviorTag = "ROTATE HELP";
                }
            });
        }
        return;
    }

    // GIAI ĐOẠN 4: POST-PLANT CROSSFIRE & RETAKE
    if (stage === "POST_PLANT") {
        atkList.forEach((p, i) => {
            if (!p.alive) return;
            if (m.tapDefuseBaitTimer > 0 || m.defusingProgress >= 3) {
                // Nghe tiếng gỡ Spike -> Bắt buộc ló mặt ra kê tâm vào thẳng quả bom (Peek Bomb)!
                setAgentDestination(p, m.pickedMap, siteKey, i * 1.4, 0.018);
                p.behaviorTag = "PEEK SPIKE!";
            } else {
                // Tản ra 3 góc Crossfire quanh Site & Chokepoint câu giờ, không đứng tụm giữa bom!
                const holdSpot = (p.tacticalDuty === "ANCHOR" || i % 2 === 1) ? chokeKey : siteKey;
                setAgentDestination(p, m.pickedMap, holdSpot, i * 1.5, 0.028);
                p.behaviorTag = "POST-PLANT HOLD";
            }
        });

        defList.forEach((p, i) => {
            if (!p.alive) return;
            setAgentDestination(p, m.pickedMap, siteKey, i * 1.2, 0.015);
            p.behaviorTag = i === 0 ? "RETAKE / DEFUSE" : "CLEAR CORNERS";
        });
    }
}

// =========================================================================
// 9. MUA SÚNG CÁ NHÂN, KHỞI ĐỘNG HIỆP & VÒNG LẶP VẬT LÝ ĐẤU SÚNG CÓ GIẬT LÙI (FALL BACK)
// =========================================================================
function changePlayerTacticalDuty(idx, newDuty) {
    const m = state?.match;
    if (!m) return;
    const p = m.playersState[idx];
    p.tacticalDuty = newDuty;
    p.behaviorTag = FM_TACTICAL_ROLES[newDuty]?.short || newDuty;
    if (m.phase === "ACTION") assignTacticalRolesAndPositions(m.execPhaseState);
    renderFM27SidePanels();
}

function changeIndividualWeapon(idx, wName) {
    const m = state?.match;
    if (!m || m.phase !== "BUY") return;
    const p = m.playersState[idx];
    const oldItem = WEAPON_SHOP.find(w => w.name === p.weapon) || WEAPON_SHOP[0];
    const newItem = WEAPON_SHOP.find(w => w.name === wName) || WEAPON_SHOP[0];
    const pool = p.creds + oldItem.cost;
    if (pool < newItem.cost) return alert(`${p.ign} không đủ Creds mua ${wName}!`);
    p.creds = pool - newItem.cost;
    p.weapon = newItem.name;
    renderFM27SidePanels();
}

function applyTeamBuyPolicy() {
    const m = state?.match;
    if (!m || m.phase !== "BUY") return;
    autoEquipTeamWeapons(m);
    renderFM27SidePanels();
}

function autoEquipTeamWeapons(m) {
    const policy = document.getElementById('select-buy').value;
    m.playersState.forEach((ps, idx) => {
        // Hoàn lại tiền súng tạm trong Buy Phase trước khi mua lại
        const curCost = ps._roundSpent || 0;
        ps.creds += curCost;
        ps._roundSpent = 0;

        let spent = 0;
        if (m.round === 1 || m.round === 13) {
            ps.weapon = ps.tacticalDuty === "ENTRY" ? "Ghost" : (idx === 1 ? "Sheriff" : "Ghost");
            spent = ps.weapon === "Sheriff" ? 800 : 500;
            ps.armor = ps.creds - spent >= 400 ? 25 : 0;
            if (ps.armor === 25) spent += 400;
        } else {
            let mode = policy;
            if (mode === 'auto') mode = ps.creds >= 3900 ? 'full' : (ps.creds >= 2500 && m.scoreThem >= 11 ? 'force' : 'eco');

            if (mode === 'full' && ps.creds >= 3900) {
                if (idx === 0 && ps.creds >= 5700 && m.ourSide === "DEFENDER") { ps.weapon = "Operator"; spent = 4700; }
                else { ps.weapon = idx % 2 === 0 ? "Vandal" : "Phantom"; spent = 2900; }
                ps.armor = 50; spent += 1000;
            } else if ((mode === 'half' || mode === 'force') && ps.creds >= 2000) {
                ps.weapon = ps.creds >= 2450 ? "Bulldog" : "Spectre";
                spent = ps.weapon === "Bulldog" ? 2050 : 1600;
                ps.armor = 25; spent += 400;
            } else {
                ps.weapon = ps.creds >= 1600 ? "Sheriff" : "Classic";
                spent = ps.weapon === "Sheriff" ? 800 : 0;
                ps.armor = 0;
            }
        }
        spent = Math.min(ps.creds, spent);
        ps.creds -= spent;
        ps._roundSpent = spent;
    });
}

function startBuyPhaseFM27() {
    const m = state.match;
    if (m.round === 13) {
        m.ourSide = m.ourSide === "ATTACKER" ? "DEFENDER" : "ATTACKER";
        m.lossStreakUs = 0; m.lossStreakThem = 0;
        m.playersState.forEach(p => { p.creds = 800; p._roundSpent = 0; });
        m.oppPlayersState.forEach(p => { p.creds = 800; });
        m.oppCredsAvg = 800;
        addLog(`🔄 <strong>HALF-TIME (${m.scoreUs}-${m.scoreThem}) — ĐỔI BÊN SANG ${m.ourSide}!</strong>`, 'log-sys');
    }
    if (m.round >= 25) {
        m.playersState.forEach(p => { p.creds = 5000; p._roundSpent = 0; });
        m.oppCredsAvg = 5000;
    }

    m.playersState.forEach(p => {
        p.alive = true; p.hp = 100; p._roundSpent = 0;
        p.fireCooldown = 0; p.retreatTimer = 0; p.flashedTimer = 0; p.customPinned = false; p.customPreAim = false;
    });
    m.oppPlayersState.forEach(p => {
        p.alive = true; p.hp = 100; p.fireCooldown = 0; p.retreatTimer = 0; p.flashedTimer = 0; p.isSpotted = false;
    });

    m.killfeedList = []; m.activeUtilities = []; m.activeTracers = []; m.soundRipples = []; m.utilityArcs = []; m.deadMarkers = []; m.enemyGhosts = {};
    m.spikePlanted = false; m.plantingProgress = 0; m.defusingProgress = 0; m.halfDefuse = false;
    m.tapDefuseDone = false; m.tapDefuseBaitTimer = 0;
    m.siteAlerted = false; m.firstBloodTaken = false;
    m.execPhaseState = "DEFAULT_HOLD"; m.utilPrepTimer = 0;
    m.phase = "BUY"; m.clockSec = 30;

    enableMidRoundButtons(false);
    setProgressBar(0, false);

    const graph = getMapGraph(m.pickedMap);
    const sKeys = Object.keys(graph.sites);
    m.targetSite = sKeys[Math.floor(Math.random() * sKeys.length)];
    document.getElementById('stat-target').innerText = m.targetSite;
    document.getElementById('hud-us-side').innerText = m.ourSide === "ATTACKER" ? "ATK" : "DEF";
    document.getElementById('hud-them-side').innerText = m.ourSide === "ATTACKER" ? "DEF" : "ATK";

    autoEquipTeamWeapons(m);
    assignTacticalRolesAndPositions("BUY");
    updateScorebugClock(`BUY R${m.round}`, m.clockSec, false, `BUY PHASE — ROUND ${m.round}`, false);
    updateTelemetryUI(m);
    renderFM27SidePanels();

    const btn = document.getElementById('btn-start-round');
    btn.disabled = false;
    btn.innerText = `Hạ Rào Triển Khai Round ${m.round}`;
    setAssManAdvice(`Buy Phase R${m.round}: Chỉnh Vai trò riêng cho từng tuyển thủ ở cột trái, kéo thả vị trí trên sa bàn hoặc bấm Hạ Rào!`);
}

function beginBuyPhaseOrSkip() {
    const m = state.match;
    if (!m || m.seriesFinished) return;
    ensureAudio();
    if (m.phase === "BUY") launchActionFM27();
    else if (m.phase === "ENDROUND" || m.phase === "IDLE") startBuyPhaseFM27();
}

function launchActionFM27() {
    const m = state.match;
    m.phase = "ACTION"; m.clockSec = 100;
    m.midCallUsed = false; m.savingMode = false;
    m.playersState.forEach(p => p._roundSpent = 0);
    enableMidRoundButtons(true);

    const btn = document.getElementById('btn-start-round');
    btn.disabled = true; btn.innerText = `Round ${m.round} Đang Diễn Ra...`;

    // Mua súng cho Máy
    let oppGun = "Vandal", oppArm = 50;
    if (m.round === 1 || m.round === 13) { oppGun = "Ghost"; oppArm = 25; m.oppCredsAvg = 100; }
    else if (m.oppCredsAvg >= 3900) { m.oppCredsAvg -= 3900; }
    else if (m.round === 2 || m.round === 14) { oppGun = "Spectre"; oppArm = 25; m.oppCredsAvg = 200; }
    else { oppGun = "Sheriff"; oppArm = 0; }
    m.oppPlayersState.forEach((op, i) => {
        op.weapon = (oppGun === "Vandal" && i === 0 && m.ourSide === "ATTACKER") ? "Operator" : oppGun;
        op.armor = oppArm; op.creds = m.oppCredsAvg;
    });

    const ourPow = m.playersState.reduce((a, p) => a + (WEAPON_SHOP.find(w => w.name === p.weapon)?.power || 1), 0) / 5;
    const oppPow = m.oppPlayersState.reduce((a, p) => a + (WEAPON_SHOP.find(w => w.name === p.weapon)?.power || 1), 0) / 5;
    m.liveAdvantage = (getMyTeamOVR() + m.synergyBonus + ourPow + m.timeoutBoost) - (m.oppOVR + oppPow);
    m.timeoutBoost = 0;

    m.execPhaseState = "DEFAULT_HOLD";
    assignTacticalRolesAndPositions("DEFAULT_HOLD");
    updateScorebugClock(`ROUND ${m.round}`, m.clockSec, false, null, false);
    renderFM27SidePanels();

    addLog(`<span class="log-time">[1:40]</span> 🔔 <strong>ROUND ${m.round} BẮT ĐẦU!</strong> Đội hình tách lớp chiếm Chokepoint & cử Anchor canh móc lốp hướng tới <strong>${m.targetSite}</strong>.`, 'log-sys');
}

// Quăng đồ bài bản từ vị trí của Initiator & Controller đang sống!
function castLayeredSiteUtilities(m, siteKey) {
    const graph = getMapGraph(m.pickedMap);
    const sitePt = graph.nodes[siteKey] || { x: 0.5, y: 0.3 };
    const atkList = (m.ourSide === "ATTACKER" ? m.playersState : m.oppPlayersState).filter(p => p.alive);

    const controller = atkList.find(p => p.role === "Controller") || atkList[0];
    const initiator = atkList.find(p => p.role === "Initiator") || atkList[0];

    if (controller) {
        m.utilityArcs.push({ x1: controller.nx, y1: controller.ny, x2: sitePt.x - 0.036, y2: sitePt.y - 0.03, prog: 0, col: "#00e5b0" });
        m.utilityArcs.push({ x1: controller.nx, y1: controller.ny, x2: sitePt.x + 0.036, y2: sitePt.y - 0.026, prog: 0, col: "#8c7ae6" });
        m.activeUtilities.push({ type: "SMOKE", x: sitePt.x - 0.036, y: sitePt.y - 0.03, r: 22, ttl: 15, maxTtl: 15, col: "rgba(0, 229, 176, 0.32)", border: "#00e5b0" });
        m.activeUtilities.push({ type: "SMOKE", x: sitePt.x + 0.036, y: sitePt.y - 0.026, r: 22, ttl: 15, maxTtl: 15, col: "rgba(140, 122, 230, 0.34)", border: "#8c7ae6" });
    }
    if (initiator) {
        m.utilityArcs.push({ x1: initiator.nx, y1: initiator.ny, x2: sitePt.x, y2: sitePt.y + 0.02, prog: 0, col: "#fff799" });
        m.activeUtilities.push({ type: "RECON", x: sitePt.x, y: sitePt.y, r: 62, ttl: 3.2, maxTtl: 3.2 });
        m.activeUtilities.push({ type: "FLASH", x: sitePt.x, y: sitePt.y + 0.025, r: 34, ttl: 1.2, maxTtl: 1.2 });

        const defList = m.ourSide === "ATTACKER" ? m.oppPlayersState : m.playersState;
        defList.forEach(d => {
            if (d.alive && Math.hypot(d.nx - sitePt.x, d.ny - sitePt.y) < 0.12) d.flashedTimer = 1.9;
        });
    }
}

function startFM27EngineLoop() {
    cancelAnimationFrame(animFrameId);
    const loop = (now) => {
        const m = state.match;
        if (!m || document.getElementById('sim-section').style.display === 'none') return;
        const rawDt = Math.min(0.08, (now - lastFrameTime) / 1000);
        lastFrameTime = now;
        const dt = isSimPaused ? 0 : rawDt * simSpeedMult;

        if (dt > 0) stepFM27Simulation(m, dt);
        drawPureFM27Board(m);

        animFrameId = requestAnimationFrame(loop);
    };
    animFrameId = requestAnimationFrame(loop);
}

// Kích hoạt Giật Lùi Nấp Sau Góc Tường (Jiggle & Fall Back) khi bị bắn rỉa trúng máu!
function triggerTacticalFallBack(agent, m, isOurTeam) {
    const graph = getMapGraph(m.pickedMap);
    const safeDirY = ((m.ourSide === "ATTACKER") === isOurTeam) ? 1 : -1; // Lùi về hướng sân nhà!
    let retreatKey = agent.curNode;
    let bestScore = -999;

    Object.entries(graph.nodes).forEach(([k, nd]) => {
        const dist = Math.hypot(nd.x - agent.nx, nd.y - agent.ny);
        if (dist > 0.05 && dist < 0.24) {
            const score = (nd.y - agent.ny) * safeDirY * 3 - dist;
            if (score > bestScore) { bestScore = score; retreatKey = k; }
        }
    });

    agent.retreatTimer = 2.4; // Rút lui ẩn nấp hồi tâm trong 2.4s!
    agent.behaviorTag = "↩ FALL BACK";
    setAgentDestination(agent, m.pickedMap, retreatKey, 0, 0.008);

    // Gọi đồng đội Initiator đứng gần ném 1 quả Flash bọc lót đường rút!
    const allies = (isOurTeam ? m.playersState : m.oppPlayersState).filter(a => a !== agent && a.alive);
    const helper = allies.find(a => Math.hypot(a.nx - agent.nx, a.ny - agent.ny) < 0.18);
    if (helper && Math.random() < 0.65) {
        m.activeUtilities.push({ type: "FLASH", x: agent.nx, y: agent.ny - safeDirY * 0.04, r: 28, ttl: 1.0, maxTtl: 1.0 });
    }
    if (isOurTeam) {
        m.retreatCount++;
        updateTelemetryUI(m);
    }
}

function stepFM27Simulation(m, dt) {
    const graph = getMapGraph(m.pickedMap);
    const walkable = getNavGrid(m.pickedMap);

    m.activeUtilities = m.activeUtilities.filter(u => (u.ttl -= dt) > 0);
    m.activeTracers = m.activeTracers.filter(t => (t.ttl -= dt) > 0);
    m.soundRipples = m.soundRipples.filter(r => (r.ttl -= dt) > 0);
    m.utilityArcs = m.utilityArcs.filter(a => (a.prog += dt * 2.2) < 1);
    if (m.tapDefuseBaitTimer > 0) m.tapDefuseBaitTimer = Math.max(0, m.tapDefuseBaitTimer - dt);

    Object.keys(m.enemyGhosts).forEach(k => {
        m.enemyGhosts[k].age += dt;
        if (m.enemyGhosts[k].age > 14) delete m.enemyGhosts[k];
    });

    // Đếm ngược 2.4s chờ Smoke & Flash nở xong ở Chokepoint rồi mới phát lệnh ENTRY_GO!
    if (m.phase === "ACTION" && m.execPhaseState === "UTILITY_PREP") {
        m.utilPrepTimer -= dt;
        if (m.utilPrepTimer <= 0) {
            m.execPhaseState = "ENTRY_GO";
            assignTacticalRolesAndPositions("ENTRY_GO");
            addLog(`<span class="log-time">[${formatTime(m.clockSec)}]</span> ⚡ <strong>LAYERED ENTRY!</strong> Smoke & Flash đã nở — Entry lao vào mở góc, Trader bám sát đổi mạng, Anchor đứng lại giữ sườn!`, 'log-info');
        }
    }

    if (m.phase === "ACTION" || m.phase === "POSTPLANT") {
        const stepAgent = (p, idx, allies, isUs) => {
            if (!p.alive) return;
            if (p.fireCooldown > 0) p.fireCooldown = Math.max(0, p.fireCooldown - dt);
            if (p.flashedTimer > 0) p.flashedTimer = Math.max(0, p.flashedTimer - dt);
            if (p.recentKillTimer > 0) p.recentKillTimer = Math.max(0, p.recentKillTimer - dt);
            if (p.combatFreeze > 0) { p.combatFreeze = Math.max(0, p.combatFreeze - dt); return; }

            if (p.retreatTimer > 0) {
                p.retreatTimer = Math.max(0, p.retreatTimer - dt);
                if (p.retreatTimer === 0) p.behaviorTag = p.tacticalDuty;
            }

            const isShiftWalk = (p.tacticalDuty === "LURKER" || p.tacticalDuty === "ANCHOR" || (isUs && teamTempo === "CAUTIOUS")) && !m.spikePlanted && p.retreatTimer <= 0;
            let spd = p.retreatTimer > 0 ? 0.088 : (isShiftWalk ? 0.045 : 0.072);
            if (isUs && teamTempo === "AGGRESSIVE") spd *= 1.14;
            // Trader đi chậm hơn Entry nửa nhịp nếu đang tiến cùng hướng để không vượt mặt Entry!
            if (p.tacticalDuty === "TRADER" && m.execPhaseState === "ENTRY_GO") spd *= 0.92;

            if (p.waypoints && p.waypoints.length > 0) {
                const wp = p.waypoints[0];
                const dx = wp.x - p.nx, dy = wp.y - p.ny, d = Math.hypot(dx, dy);
                if (d < 0.01) {
                    p.waypoints.shift();
                    let bestK = p.curNode, bestD = 99;
                    Object.entries(graph.nodes).forEach(([k, nd]) => {
                        const dd = Math.hypot(nd.x - p.nx, nd.y - p.ny);
                        if (dd < bestD) { bestD = dd; bestK = k; }
                    });
                    p.curNode = bestK;
                } else {
                    p.nx += (dx / d) * Math.min(d, spd * dt);
                    p.ny += (dy / d) * Math.min(d, spd * dt);

                    // Nếu đang rút lui (Fall Back): vẫn hướng súng nhìn ngược về phía địch để bắn trả chứ không quay lưng!
                    if (p.retreatTimer <= 0) {
                        const lookWp = p.waypoints[Math.min(2, p.waypoints.length - 1)];
                        const tAng = Math.atan2(lookWp.y - p.ny, lookWp.x - p.nx);
                        p.lookAngle += Math.atan2(Math.sin(tAng - p.lookAngle), Math.cos(tAng - p.lookAngle)) * 0.22;
                    }
                    if (!isShiftWalk && Math.random() < 0.05) {
                        m.soundRipples.push({ x: p.nx, y: p.ny, isUs, ttl: 0.65, maxTtl: 0.65 });
                    }
                }
            } else {
                // Khi đã tới vị trí đứng giữ: Nếu là ANCHOR canh móc lốp thì quay nón tầm nhìn ngược 180 độ về sau lưng!
                if (p.tacticalDuty === "ANCHOR" && !p.customPreAim && ((m.ourSide === "ATTACKER") === isUs) && !m.spikePlanted) {
                    const backAngle = Math.PI / 2 + Math.sin(performance.now() * 0.002 + idx) * 0.35;
                    p.lookAngle += Math.atan2(Math.sin(backAngle - p.lookAngle), Math.cos(backAngle - p.lookAngle)) * 0.1;
                } else if (!p.customPreAim) {
                    p.lookAngle += Math.sin(performance.now() * 0.003 + idx) * 0.008;
                }
            }

            // Tách cự ly đội hình (Buddy Spacing) không bao giờ chồng đè nút tròn lên nhau
            allies.forEach(al => {
                if (al === p || !al.alive) return;
                const sdx = p.nx - al.nx, sdy = p.ny - al.ny, sd = Math.hypot(sdx, sdy);
                if (sd > 0.0001 && sd < 0.028) {
                    const push = (0.028 - sd) * 0.32;
                    const tx = p.nx + (sdx / sd) * push, ty = p.ny + (sdy / sd) * push;
                    if (!walkable || walkable[Math.floor(ty * GRID_N)]?.[Math.floor(tx * GRID_N)]) { p.nx = tx; p.ny = ty; }
                }
            });
        };

        m.playersState.forEach((p, i) => stepAgent(p, i, m.playersState, true));
        m.oppPlayersState.forEach((p, i) => stepAgent(p, i, m.oppPlayersState, false));

        // CẬP NHẬT TẦM NHÌN FOG OF WAR & GIAO TRANH NHẤP NHẢ (JIGGLE-PEEK / TAGGING / FALL BACK / TRADE)
        const aliveUs = m.playersState.filter(p => p.alive);
        const aliveThem = m.oppPlayersState.filter(p => p.alive);
        const recons = m.activeUtilities.filter(u => u.type === "RECON");

        m.oppPlayersState.forEach((e, eIdx) => {
            if (!e.alive) { delete m.enemyGhosts[eIdx]; return; }
            let seen = recons.some(r => Math.hypot(r.x - e.nx, r.y - e.ny) < 0.13);
            if (!seen) {
                for (const u of aliveUs) {
                    if (hasClearSight2D(walkable, m, u.nx, u.ny, e.nx, e.ny, 0.25)) { seen = true; break; }
                }
            }
            e.isSpotted = seen;
            if (seen) m.enemyGhosts[eIdx] = { nx: e.nx, ny: e.ny, age: 0, code: e.agentCode };
        });

        for (const u of aliveUs) {
            for (const e of aliveThem) {
                if (!u.alive || !e.alive) continue;
                if (hasClearSight2D(walkable, m, u.nx, u.ny, e.nx, e.ny, 0.23)) {
                    m.siteAlerted = true;
                    const angU = Math.atan2(e.ny - u.ny, e.nx - u.nx);
                    const angE = Math.atan2(u.ny - e.ny, u.nx - e.nx);
                    const uPreAimBonus = Math.abs(Math.atan2(Math.sin(angU - u.lookAngle), Math.cos(angU - u.lookAngle))) < 0.5 ? 4.0 : 0;
                    const ePreAimBonus = Math.abs(Math.atan2(Math.sin(angE - e.lookAngle), Math.cos(angE - e.lookAngle))) < 0.5 ? 4.0 : 0;

                    u.lookAngle = angU; e.lookAngle = angE;

                    if (u.fireCooldown <= 0 && e.fireCooldown <= 0) {
                        u.combatFreeze = 0.35; e.combatFreeze = 0.35;
                        resolveTacticalSkirmishBurst(m, graph, walkable, u, e, uPreAimBonus - ePreAimBonus);
                    }
                }
            }
        }
    }

    secondAccumulator += dt;
    if (secondAccumulator >= 1.0) {
        secondAccumulator -= 1.0;
        onFM27SecondTick(m, graph);
    }
}

// Đấu súng theo từng loạt ngắn (Skirmish Burst): Có cấu rỉa máu + Giật lùi nấp góc (Fall Back) chứ không chết lẹ như tung xu!
function resolveTacticalSkirmishBurst(m, graph, walkable, ourP, oppP, preAimDelta) {
    // Cooldown giữa mỗi nhịp nhấp góc Jiggle-peek là ~0.85s - 1.25s (nhịp độ đĩnh đạc, có thể quan sát rõ trên sa bàn!)
    ourP.fireCooldown = 0.85 + Math.random() * 0.4;
    oppP.fireCooldown = 0.85 + Math.random() * 0.4;

    const aliveUs = m.playersState.filter(p => p.alive);
    const aliveThem = m.oppPlayersState.filter(p => p.alive);

    // Đếm đồng đội cùng bọc lót góc bắn (Crossfire / Double-Peek)
    const usCross = aliveUs.filter(a => a !== ourP && hasClearSight2D(walkable, m, a.nx, a.ny, oppP.nx, oppP.ny, 0.24)).length;
    const oppCross = aliveThem.filter(a => a !== oppP && hasClearSight2D(walkable, m, a.nx, a.ny, ourP.nx, ourP.ny, 0.24)).length;

    const flashDelta = (oppP.flashedTimer > 0 ? 7.0 : 0) - (ourP.flashedTimer > 0 ? 7.0 : 0);
    const tradeBoost = (oppP.recentKillTimer > 0 ? 6.5 : 0) - (ourP.recentKillTimer > 0 ? 6.5 : 0);
    const netAdv = m.liveAdvantage + preAimDelta + (usCross - oppCross) * 5.5 + flashDelta + tradeBoost + ((ourP.aim - oppP.aim) * 0.35);

    const winBurstProb = Math.min(0.84, Math.max(0.16, 0.5 + netAdv * 0.018));
    m.xKillsUs += winBurstProb * 0.28;
    m.xKillsThem += (1 - winBurstProb) * 0.28;

    const usHitsBurst = Math.random() < winBurstProb;
    const shooter = usHitsBurst ? ourP : oppP;
    const victim = usHitsBurst ? oppP : ourP;
    const eqSkin = state.skins.find(s => s.equipped) || DEFAULT_SKINS[0];

    m.activeTracers.push({ x1: shooter.nx, y1: shooter.ny, x2: victim.nx, y2: victim.ny, col: usHitsBurst ? eqSkin.color : "#ff4655", ttl: 0.28 });

    // Tỷ lệ One-tap Headshot ở nhịp rỉa đầu tiên chỉ ~22% (trừ Operator = 75%), phần lớn là bắn rỉa trúng thân 36-76 sát thương để diễn ra pha Rút lui / Phối hợp!
    const dist = Math.hypot(shooter.nx - victim.nx, shooter.ny - victim.ny);
    let hsChance = shooter.weapon === "Operator" ? 0.78 : (dist > 0.14 ? 0.20 : 0.32);
    if (victim.flashedTimer > 0 || (usHitsBurst ? usCross : oppCross) > 0) hsChance += 0.18; // Địch bị mù hoặc bị kẹp 2v1 thì dễ bị kết liễu hơn

    const isCleanKillShot = Math.random() < hsChance;
    let dmg = shooter.weapon === "Operator" ? 150 : (isCleanKillShot ? 156 : (38 + Math.floor(Math.random() * 38)));
    if (shooter.weapon === "Spectre" || shooter.weapon === "Ghost") dmg = isCleanKillShot ? 92 : 32;

    const totalVitals = victim.hp + victim.armor;
    const locName = graph.nodes[victim.curNode]?.label || "Chokepoint";

    if (dmg >= totalVitals) {
        // KẾT LIỄU MẠNG
        playShotSFX(shooter.weapon, true);
        victim.hp = 0; victim.armor = 0; victim.alive = false;
        m.deadMarkers.push({ x: victim.nx, y: victim.ny, isUs: !usHitsBurst });

        const wasFB = !m.firstBloodTaken;
        const isTrade = victim.recentKillTimer > 0;
        m.firstBloodTaken = true;
        if (isTrade) m.tradeCount++;

        shooter.kills++; victim.deaths++;
        shooter.recentKillTimer = 1.8;
        shooter.ultPoints = Math.min(shooter.ultMax, shooter.ultPoints + 1);
        shooter.combatScoreTotal += wasFB ? 215 : 170;
        if (wasFB) { shooter.fb++; if (usHitsBurst) m.fbUs++; else m.fbThem++; }

        // Cộng Assist cho đồng đội tham gia Crossfire hoặc ném Flash
        const shooterTeam = usHitsBurst ? aliveUs : aliveThem;
        const helper = shooterTeam.find(a => a !== shooter && (a.tacticalDuty === "SUPPORT" || Math.hypot(a.nx - shooter.nx, a.ny - shooter.ny) < 0.15));
        if (helper) { helper.assists++; helper.combatScoreTotal += 45; }

        const tagNote = wasFB ? ' <strong style="color:var(--val-gold);">[FIRST BLOOD]</strong>' : (isTrade ? ' <strong style="color:var(--val-cyan);">[TRADE KILL]</strong>' : '');
        m.killfeedList.push({ killer: shooter.ign, victim: victim.ign, gun: shooter.weapon, hs: isCleanKillShot, usKill: usHitsBurst });

        if (usHitsBurst) {
            addLog(`<span class="log-time">[${formatTime(m.clockSec)}]</span> 🔫 <strong>${ourP.ign}</strong> [${ourP.weapon}${isCleanKillShot ? ' 🎯' : ''}] hạ <strong>${oppP.ign}</strong> tại <em>${locName}</em>${tagNote}`, 'log-kill-us');
        } else {
            addLog(`<span class="log-time">[${formatTime(m.clockSec)}]</span> 💀 <strong>${oppP.ign}</strong> [${oppP.weapon}${isCleanKillShot ? ' 🎯' : ''}] hạ <strong>${ourP.ign}</strong> tại <em>${locName}</em>${tagNote}`, 'log-kill-them');
            // Đồng đội Trader gần nhất lập tức xoay nòng súng sang kê hướng kẻ vừa bắn để Trade Kill!
            const trader = aliveUs.find(a => a.alive && Math.hypot(a.nx - ourP.nx, a.ny - ourP.ny) < 0.14);
            if (trader) { trader.lookAngle = Math.atan2(oppP.ny - trader.ny, oppP.nx - trader.nx); trader.fireCooldown = 0.15; }
        }

        m.defusingProgress = 0;
        setProgressBar(0, false);
    } else {
        // BẮN RỈA CẤU MÁU (JIGGLE & TAG) -> NGƯỜI TRÚNG ĐẠN LẬP TỨC GIẬT LÙI NẤP SAU GÓC TƯỜNG (FALL BACK)!
        playShotSFX(shooter.weapon, false);
        const absorb = Math.min(victim.armor, Math.round(dmg * 0.66));
        victim.armor -= absorb;
        victim.hp = Math.max(4, victim.hp - (dmg - absorb));
        shooter.combatScoreTotal += 28;
        victim.behaviorTag = "↩ FALL BACK";

        // Nếu máu tụt xuống dưới 68 HP (hoặc đang bật nhịp độ Thận trọng) -> Giật lùi về sau góc tường hồi nhịp & gọi Flash!
        const shouldRetreat = victim.hp <= 68 || (!usHitsBurst && teamTempo === "CAUTIOUS");
        if (shouldRetreat && victim.retreatTimer <= 0 && !m.spikePlanted) {
            triggerTacticalFallBack(victim, m, !usHitsBurst);
            addLog(`<span class="log-time">[${formatTime(m.clockSec)}]</span> 🛡️ <strong>JIGGLE & FALL BACK:</strong> ${victim.ign} bị ${shooter.ign} bắn rỉa còn <strong>${victim.hp} HP</strong> tại <em>${locName}</em>, lập tức giật lùi sau góc tường gọi Flash bọc lót!`, 'log-info');
        }
    }

    updateTelemetryUI(m);
    renderFM27SidePanels();
}

function onFM27SecondTick(m, graph) {
    if (m.phase === "BUY") {
        m.clockSec--;
        updateScorebugClock(`BUY R${m.round}`, m.clockSec, false, m.clockSec <= 5 ? `HẠ RÀO TRONG ${m.clockSec}s` : null, false);
        if (m.clockSec <= 0) launchActionFM27();
        return;
    }
    if (m.phase !== "ACTION" && m.phase !== "POSTPLANT") return;

    m.clockSec--;
    const siteKey = graph.sites[m.targetSite] || Object.values(graph.sites)[0];
    const sitePt = graph.nodes[siteKey] || { x: 0.5, y: 0.3 };

    // BƯỚC CHUYỂN TRẠNG THÁI BÀI BẢN (1:14): DỪNG Ở CHOKE NÉM SMOKE/RECON/FLASH (2.5s) -> RỒI ENTRY MỚI LAO VÀO!
    const macro = document.getElementById('select-tactic').value;
    const triggerTime = macro === "exec" ? 86 : 74;
    if (!m.spikePlanted && m.execPhaseState === "DEFAULT_HOLD" && m.clockSec <= triggerTime) {
        if (macro === "fake" && !m._fakedOnce) {
            m._fakedOnce = true;
            castLayeredSiteUtilities(m, siteKey);
            const altSites = Object.keys(graph.sites).filter(s => s !== m.targetSite);
            m.targetSite = altSites[0] || m.targetSite;
            document.getElementById('stat-target').innerText = `${m.targetSite} (ROTATED)`;
            assignTacticalRolesAndPositions("DEFAULT_HOLD");
            addLog(`<span class="log-time">[${formatTime(m.clockSec)}]</span> 🎭 <strong>FAKE UTILITY & ROTATE!</strong> Xả Smoke giả kéo đội hình địch rồi âm thầm xoay sang đánh <strong>${m.targetSite}</strong>!`, 'log-sys');
        } else {
            m.execPhaseState = "UTILITY_PREP";
            m.utilPrepTimer = 2.4;
            assignTacticalRolesAndPositions("UTILITY_PREP");
            castLayeredSiteUtilities(m, siteKey);
            addLog(`<span class="log-time">[${formatTime(m.clockSec)}]</span> 📡 <strong>SETUP UTILITY:</strong> Support dừng ở Chokepoint cắt 2 Smoke & bắn Recon quét góc trước khi cho Entry mở cửa <strong>${m.targetSite}</strong>!`, 'log-info');
        }
    } else if (m.spikePlanted) {
        assignTacticalRolesAndPositions("POST_PLANT");
    } else if (m.execPhaseState === "ENTRY_GO" && m.siteAlerted) {
        assignTacticalRolesAndPositions("ENTRY_GO");
    }

    const aliveUs = m.playersState.filter(p => p.alive);
    const aliveThem = m.oppPlayersState.filter(p => p.alive);
    const weAreAtk = m.ourSide === "ATTACKER";
    const atkAlive = weAreAtk ? aliveUs : aliveThem;
    const defAlive = weAreAtk ? aliveThem : aliveUs;

    if (m.spikePlanted) playBeepSFX(m.clockSec <= 10);

    if (aliveThem.length === 0 && (!m.spikePlanted || weAreAtk)) return concludeRoundFM27(true, `ELIMINATION! Quét sạch đội hình ${m.opponent.name}!`);
    if (aliveUs.length === 0 && !m.spikePlanted) return concludeRoundFM27(false, `ELIMINATION! Toàn đội nằm xuống.`);

    // ĐẶT SPIKE (4s - Support ưu tiên đặt trong khi Entry đứng kê cửa!)
    if (!m.spikePlanted && !m.savingMode && atkAlive.length > 0) {
        const planter = atkAlive.find(p => Math.hypot(p.nx - sitePt.x, p.ny - sitePt.y) < 0.068);
        if (planter || m.clockSec <= 32) {
            const p = planter || atkAlive[0];
            // Có 25% xác suất nhử Fake Plant 1 giây nếu nghe địch đang ở rất gần Site!
            const enemyClose = defAlive.some(d => Math.hypot(d.nx - sitePt.x, d.ny - sitePt.y) < 0.14);
            if (m.plantingProgress === 1 && enemyClose && !m._fakePlantedOnce && Math.random() < 0.35) {
                m._fakePlantedOnce = true;
                m.plantingProgress = 0;
                p.behaviorTag = "FAKE PLANT!";
                setProgressBar(0, false);
                addLog(`<span class="log-time">[${formatTime(m.clockSec)}]</span> 🎭 <strong>FAKE PLANT!</strong> ${p.ign} nhấp đặt Spike giả rồi giật ra kê tâm bắt bài người lao vào!`, 'log-info');
                return;
            }

            m.plantingProgress++;
            p.behaviorTag = `PLANTING (${m.plantingProgress}/4)`;
            setProgressBar((m.plantingProgress / 4) * 100, true, 'var(--val-gold)');
            updateScorebugClock(`ROUND ${m.round}`, m.clockSec, false, `PLANTING SPIKE (${m.plantingProgress}/4s)`, false);

            if (m.plantingProgress >= 4) {
                m.spikePlanted = true; m.plantingProgress = 0; m.phase = "POSTPLANT"; m.execPhaseState = "POST_PLANT"; m.clockSec = 45;
                m.spikePos = { x: sitePt.x, y: sitePt.y };
                setProgressBar(0, false);
                p.plants++; p.combatScoreTotal += 35; p.ultPoints = Math.min(p.ultMax, p.ultPoints + 1);
                assignTacticalRolesAndPositions("POST_PLANT");
                playBeepSFX(true);
                updateScorebugClock(`POST-PLANT`, m.clockSec, true, "SPIKE PLANTED", true);
                setAssManAdvice(`Spike đã đặt tại ${m.targetSite}! Đội hình tự động tản ra giữ Crossfire, chỉ lộ diện khi nghe tiếng gỡ bom.`);
                addLog(`<span class="log-time">[0:45]</span> 💣 <strong>SPIKE PLANTED!</strong> ${p.ign} đặt Spike tại <strong>${m.targetSite}</strong> — Đội hình lùi ra giữ góc Crossfire!`, weAreAtk ? 'log-kill-us' : 'log-kill-them');
                renderFM27SidePanels();
            }
            return;
        }
    }

    // RETAKE, NHỬ GỠ BOM (TAP DEFUSE BAIT) & ĐÈ GỠ SPIKE (7s)
    if (m.spikePlanted) {
        updateScorebugClock(`SPIKE`, m.clockSec, true, m.defusingProgress > 0 ? `DEFUSING (${m.defusingProgress}/7s)` : null, true);

        const defNear = defAlive.find(p => Math.hypot(p.nx - m.spikePos.x, p.ny - m.spikePos.y) < 0.08);
        if (defAlive.length > 0 && defNear) {
            // ĐẤU TRÍ TAP DEFUSE: Nếu phe Công vẫn còn người sống đang nấp kín và còn trên 18s -> Nhấp chạm gỡ bom 1 tiếng "Bíp" rồi thả ra kê súng dụ địch ló mặt!
            if (atkAlive.length > 0 && !m.tapDefuseDone && m.clockSec > 18) {
                m.tapDefuseDone = true;
                m.tapDefuseBaitTimer = 3.2; // Kéo phe Công đang nấp phải chạy ra Peek bom!
                defNear.behaviorTag = "🔔 TAP BAIT!";
                playBeepSFX(true);
                assignTacticalRolesAndPositions("POST_PLANT");
                addLog(`<span class="log-time">[${formatTime(m.clockSec)}]</span> 🔔 <strong>TAP DEFUSE BAIT!</strong> ${defNear.ign} nhấp gỡ Spike giả rồi giương súng kê sẵn để câu người đang nấp lộ mặt!`, 'log-sys');
                return;
            }

            const canStick = atkAlive.length === 0 || defAlive.length > atkAlive.length || m.clockSec <= 17 || m.tapDefuseDone;
            if (canStick && m.tapDefuseBaitTimer <= 1.2) {
                defNear.nx = m.spikePos.x; defNear.ny = m.spikePos.y;
                if (m.defusingProgress === 0 && m.clockSec < (m.halfDefuse ? 4 : 7)) {
                    defAlive.forEach(d => { setAgentDestination(d, m.pickedMap, "defSpawn"); d.behaviorTag = "SAVE GUN"; });
                    setAssManAdvice(`Không còn đủ ${m.halfDefuse ? 4 : 7}s để gỡ bom! Phe Thủ rút chạy bảo toàn súng!`);
                } else {
                    m.defusingProgress++;
                    defNear.behaviorTag = `DEFUSING (${m.defusingProgress}/7)`;
                    if (m.defusingProgress >= 4) m.halfDefuse = true;
                    setProgressBar((m.defusingProgress / 7) * 100, true, 'var(--val-teal)');

                    if (m.defusingProgress >= 7) {
                        setProgressBar(0, false);
                        defNear.defuses++; defNear.combatScoreTotal += 50;
                        return concludeRoundFM27(!weAreAtk, `SPIKE DEFUSED! ${defNear.ign} gỡ Spike thành công!`);
                    }
                }
            }
        }
    } else {
        updateScorebugClock(`ROUND ${m.round}`, m.clockSec, false, null, false);
    }

    if (m.clockSec <= 0) {
        if (!m.spikePlanted) return concludeRoundFM27(!weAreAtk, `TIME EXPIRED (0:00)! Phe Tấn Công không kịp đặt Spike!`);
        else return concludeRoundFM27(weAreAtk, `💥 SPIKE DETONATED! Bom nổ tại ${m.targetSite}!`);
    }
}

// =========================================================================
// 10. VẼ SA BÀN 2D THUẦN KHIẾT FM27 (SẮC LẠNH, NHÃN TRẠNG THÁI DƯỚI CHÂN, FOG OF WAR)
// =========================================================================
function drawPureFM27Board(m) {
    const canvas = document.getElementById('tactical-map-canvas');
    if (!canvas || !m) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);

    // Nền đen xám chiến thuật & Lưới tọa độ mảnh chuẩn FM27
    ctx.fillStyle = "#080c12";
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.025)";
    ctx.lineWidth = 1;
    for (let g = 32; g < W; g += 32) {
        ctx.beginPath(); ctx.moveTo(g, 0); ctx.lineTo(g, H); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, g); ctx.lineTo(W, g); ctx.stroke();
    }

    const graph = getMapGraph(m.pickedMap);
    const mapAsset = RIOT_ASSETS.maps[m.pickedMap?.toLowerCase()];
    if (mapAsset && mapAsset.imgObj && mapAsset.imgObj.complete && mapAsset.imgObj.naturalWidth > 0) {
        ctx.save();
        ctx.globalAlpha = 0.92;
        ctx.translate(W / 2, H / 2);
        ctx.rotate(((graph.rotSteps || 0) * Math.PI) / 2);
        ctx.drawImage(mapAsset.imgObj, -(W / 2) + 22, -(H / 2) + 22, W - 44, H - 44);
        ctx.restore();
    }

    // Khu vực đặt bom Site A / B / C
    Object.entries(graph.sites).forEach(([sLabel, nKey]) => {
        const pt = graph.nodes[nKey];
        if (!pt) return;
        const active = m.targetSite === sLabel;
        ctx.beginPath(); ctx.arc(pt.x * W, pt.y * H, 22, 0, Math.PI * 2);
        ctx.fillStyle = active ? "rgba(229, 184, 75, 0.20)" : "rgba(255, 255, 255, 0.05)";
        ctx.fill();
        ctx.strokeStyle = active ? "#e5b84b" : "rgba(255,255,255,0.2)";
        ctx.lineWidth = active ? 2 : 1; ctx.stroke();
        ctx.fillStyle = "#fff"; ctx.font = "900 15px Segoe UI"; ctx.textAlign = "center";
        ctx.fillText(sLabel.replace("Site ", ""), pt.x * W, pt.y * H + 5);
    });

    // Vạch rào chắn Buy Barrier & Đường dự kiến di chuyển của đội hình trong Buy Phase
    if (m.phase === "BUY") {
        const by = m.ourSide === "ATTACKER" ? H * 0.53 : H * 0.52;
        const col = m.ourSide === "ATTACKER" ? "#00e5b0" : "#e5b84b";
        ctx.save();
        ctx.strokeStyle = col; ctx.setLineDash([7, 5]); ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.moveTo(26, by); ctx.lineTo(W - 26, by); ctx.stroke();
        ctx.fillStyle = col; ctx.font = "bold 10px Segoe UI"; ctx.textAlign = "right";
        ctx.fillText(`BUY BARRIER • KÉO CHUỘT TRÁI ĐẶT VỊ TRÍ • CHUỘT PHẢI XOAY GÓC KÊ`, W - 28, by - 6);
        ctx.restore();
    }

    // Sóng âm thanh bước chân
    m.soundRipples.forEach(r => {
        if (!r.isUs && fogOfWarEnabled && !m.playersState.some(u => u.alive && Math.hypot(u.nx - r.x, u.ny - r.y) < 0.27)) return;
        const p = 1 - r.ttl / r.maxTtl;
        ctx.beginPath(); ctx.arc(r.x * W, r.y * H, 8 + p * 24, 0, Math.PI * 2);
        ctx.strokeStyle = r.isUs ? `rgba(0, 229, 176, ${(1 - p) * 0.3})` : `rgba(255, 170, 60, ${(1 - p) * 0.55})`;
        ctx.lineWidth = 1.3; ctx.stroke();
    });

    // Quỹ đạo bay của quả Smoke / Flash ném từ phía sau
    m.utilityArcs.forEach(a => {
        const cx = a.x1 + (a.x2 - a.x1) * a.prog;
        const cy = a.y1 + (a.y2 - a.y1) * a.prog - Math.sin(a.prog * Math.PI) * 0.045;
        ctx.save();
        ctx.strokeStyle = a.col; ctx.setLineDash([3, 3]); ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(a.x1 * W, a.y1 * H); ctx.lineTo(cx * W, cy * H); ctx.stroke();
        ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(cx * W, cy * H, 3.2, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
    });

    // Kỹ năng đang hoạt động (Smoke đồng hồ tròn, Recon, Flash)
    m.activeUtilities.forEach(u => {
        if (u.type === "SMOKE") {
            ctx.beginPath(); ctx.arc(u.x * W, u.y * H, u.r, 0, Math.PI * 2);
            ctx.fillStyle = u.col; ctx.fill();
            ctx.beginPath(); ctx.arc(u.x * W, u.y * H, u.r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (u.ttl / u.maxTtl));
            ctx.strokeStyle = u.border; ctx.lineWidth = 2.4; ctx.stroke();
        } else if (u.type === "RECON") {
            const p = 1 - u.ttl / u.maxTtl;
            ctx.beginPath(); ctx.arc(u.x * W, u.y * H, u.r * p, 0, Math.PI * 2);
            ctx.strokeStyle = `rgba(0, 240, 255, ${1 - p})`; ctx.lineWidth = 2; ctx.stroke();
        } else if (u.type === "FLASH") {
            ctx.beginPath(); ctx.arc(u.x * W, u.y * H, u.r * (u.ttl / u.maxTtl), 0, Math.PI * 2);
            ctx.fillStyle = `rgba(255, 248, 175, ${u.ttl / u.maxTtl})`; ctx.fill();
        }
    });

    // Dấu X vị trí chết & Spike
    m.deadMarkers.forEach(d => {
        ctx.save(); ctx.translate(d.x * W, d.y * H);
        ctx.strokeStyle = d.isUs ? "rgba(0, 229, 176, 0.55)" : "rgba(255, 70, 85, 0.55)"; ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.moveTo(-5, -5); ctx.lineTo(5, 5); ctx.moveTo(5, -5); ctx.lineTo(-5, 5); ctx.stroke();
        ctx.restore();
    });

    if (m.spikePlanted) {
        const sx = m.spikePos.x * W, sy = m.spikePos.y * H;
        const pulse = Math.abs(Math.sin(performance.now() * 0.008));
        ctx.beginPath(); ctx.arc(sx, sy, 14 + pulse * 20, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 70, 85, ${0.18 + pulse * 0.24})`; ctx.fill();
        ctx.fillStyle = "#ff4655"; ctx.beginPath(); ctx.arc(sx, sy, 7, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.8; ctx.stroke();
    }

    // Đường đạn bắn
    m.activeTracers.forEach(t => {
        ctx.save(); ctx.strokeStyle = t.col; ctx.lineWidth = 2.6; ctx.shadowColor = t.col; ctx.shadowBlur = 8;
        ctx.beginPath(); ctx.moveTo(t.x1 * W, t.y1 * H); ctx.lineTo(t.x2 * W, t.y2 * H); ctx.stroke();
        ctx.restore();
    });

    // Bóng mờ dấu hỏi (?) vị trí thấy địch lần cuối (Last-Known Ghost)
    if (fogOfWarEnabled && (m.phase === "ACTION" || m.phase === "POSTPLANT")) {
        Object.entries(m.enemyGhosts).forEach(([eIdx, gh]) => {
            const realE = m.oppPlayersState[Number(eIdx)];
            if (!realE || !realE.alive || realE.isSpotted) return;
            const gx = gh.nx * W, gy = gh.ny * H;
            ctx.save();
            ctx.globalAlpha = Math.max(0.25, 0.85 - gh.age * 0.05);
            ctx.beginPath(); ctx.arc(gx, gy, 11, 0, Math.PI * 2);
            ctx.fillStyle = "#291218"; ctx.fill();
            ctx.setLineDash([3, 2]); ctx.strokeStyle = "#ff7675"; ctx.lineWidth = 1.6; ctx.stroke();
            ctx.fillStyle = "#ffb8b8"; ctx.font = "900 11px Segoe UI"; ctx.textAlign = "center";
            ctx.fillText("?", gx, gy + 4);
            ctx.restore();
        });
    }

    // VẼ NÚT TRÒN TUYỂN THỦ SẮC NÉT CHUẨN FM27 + NHÃN TRẠNG THÁI HÀNH VI DƯỚI CHÂN (ENTRY / WATCH FLANK / ↩ FALL BACK)!
    const drawDisc = (p, isUs, isSel) => {
        if (!p.alive) return;
        if (!isUs && fogOfWarEnabled && (m.phase === "ACTION" || m.phase === "POSTPLANT") && !p.isSpotted) return;

        const px = p.nx * W, py = p.ny * H;
        const col = isUs ? "#00e5b0" : "#ff4655";

        // Vẽ đường chấm mờ chỉ hướng di chuyển của người đang chọn (giống đường chạy chiến thuật trong FM27)
        if (isSel && p.waypoints && p.waypoints.length > 0) {
            ctx.save();
            ctx.strokeStyle = "rgba(229, 184, 75, 0.38)"; ctx.setLineDash([4, 4]); ctx.lineWidth = 1.5;
            ctx.beginPath(); ctx.moveTo(px, py);
            p.waypoints.forEach(wp => ctx.lineTo(wp.x * W, wp.y * H));
            ctx.stroke();
            ctx.restore();
        }

        if (showVisionCones && p.flashedTimer <= 0) {
            ctx.save();
            ctx.translate(px, py); ctx.rotate(p.lookAngle);
            const grad = ctx.createRadialGradient(0, 0, 5, 0, 0, 66);
            grad.addColorStop(0, isUs ? "rgba(0, 229, 176, 0.28)" : "rgba(255, 70, 85, 0.28)");
            grad.addColorStop(1, "rgba(0,0,0,0)");
            ctx.fillStyle = grad;
            ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 66, -0.33, 0.33); ctx.closePath(); ctx.fill();
            ctx.restore();
        }

        const r = isSel ? 13.5 : 12;
        ctx.beginPath(); ctx.arc(px, py + 2, r + 1, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(0,0,0,0.6)"; ctx.fill();

        ctx.save();
        ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.closePath(); ctx.clip();
        const agImg = RIOT_ASSETS.agents[(p.agent || "jett").toLowerCase()]?.imgObj;
        if (agImg && agImg.complete && agImg.naturalWidth > 0) {
            ctx.drawImage(agImg, px - r, py - r, r * 2, r * 2);
        } else {
            ctx.fillStyle = isUs ? "#0f3830" : "#42141c"; ctx.fillRect(px - r, py - r, r * 2, r * 2);
            ctx.fillStyle = "#fff"; ctx.font = "bold 9px Segoe UI"; ctx.textAlign = "center"; ctx.fillText(p.agentCode, px, py + 3);
        }
        ctx.restore();

        // Vòng nhẫn viền & Cung máu hiện tại
        ctx.beginPath(); ctx.arc(px, py, r + 1.5, 0, Math.PI * 2);
        ctx.strokeStyle = isSel ? "#e5b84b" : "#080c12"; ctx.lineWidth = isSel ? 3 : 2; ctx.stroke();

        ctx.beginPath(); ctx.arc(px, py, r + 1.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (p.hp / 100));
        ctx.strokeStyle = p.retreatTimer > 0 ? "#e5b84b" : col; ctx.lineWidth = 2.6; ctx.stroke();

        // Mũi chỉ hướng nhìn trên vành đĩa tròn
        ctx.fillStyle = isSel ? "#e5b84b" : col;
        ctx.beginPath(); ctx.arc(px + Math.cos(p.lookAngle) * (r + 4.5), py + Math.sin(p.lookAngle) * (r + 4.5), 2.5, 0, Math.PI * 2); ctx.fill();

        if (p.flashedTimer > 0) {
            ctx.fillStyle = "#fff799"; ctx.font = "bold 12px sans-serif"; ctx.textAlign = "center";
            ctx.fillText("✦ BLIND", px, py - r - 5);
        }

        // Nhãn Tên + Trạng Thái Tác Chiến (Ví dụ: Meteor • WATCH FLANK hoặc BuZz • ↩ FALL BACK)
        ctx.fillStyle = "rgba(7, 11, 16, 0.86)";
        ctx.fillRect(px - 28, py + r + 3, 56, isUs ? 21 : 12);
        ctx.fillStyle = isSel ? "#e5b84b" : "#ffffff";
        ctx.font = "bold 9.5px Segoe UI"; ctx.textAlign = "center";
        ctx.fillText(p.ign, px, py + r + 12);

        if (isUs) {
            ctx.fillStyle = p.retreatTimer > 0 ? "#e5b84b" : "#00e5b0";
            ctx.font = "800 7.5px Segoe UI";
            ctx.fillText(p.behaviorTag || p.tacticalDuty, px, py + r + 21.5);
        }
    };

    m.playersState.forEach((p, i) => drawDisc(p, true, m.selectedIdx === i));
    m.oppPlayersState.forEach(p => drawDisc(p, false, false));
}

// =========================================================================
// 11. CẬP NHẬT CỘT TRÁI (CHỈ ĐẠO CÁ NHÂN), CỘT PHẢI (TELEMETRY) & KẾT THÚC HIỆP
// =========================================================================
function renderFM27SidePanels() {
    const m = state?.match;
    if (!m) return;

    document.getElementById('score-us').innerText = m.scoreUs;
    document.getElementById('score-them').innerText = m.scoreThem;

    document.getElementById('hud-series-maps').innerHTML = m.seriesMaps.map((sm, idx) => {
        if (sm.winner) return `<span class="done-map">MAP ${idx + 1} (${sm.map}): <strong>${sm.winner} ${sm.scoreStr}</strong></span>`;
        if (idx === m.currentMapIdx) return `<span class="active-map">ĐANG ĐẤU: <strong>${sm.map.toUpperCase()}</strong></span>`;
        return `<span>TIẾP: <strong>${sm.map.toUpperCase()}</strong></span>`;
    }).join('');

    document.getElementById('us-series-pips').innerHTML = `<span class="pip ${m.seriesScoreUs >= 1 ? 'won' : ''}"></span><span class="pip ${m.seriesScoreUs >= 2 ? 'won' : ''}"></span>`;
    document.getElementById('them-series-pips').innerHTML = `<span class="pip ${m.seriesScoreThem >= 1 ? 'won' : ''}"></span><span class="pip ${m.seriesScoreThem >= 2 ? 'won' : ''}"></span>`;

    const avgCreds = Math.round(m.playersState.reduce((a, b) => a + b.creds, 0) / 5);
    document.getElementById('ui-our-creds').innerText = `TB: $${avgCreds.toLocaleString()}`;

    // CỘT TRÁI: 5 THẺ CHỈ ĐẠO CÁ NHÂN (CHO PHÉP ĐỔI VAI TRÒ NGAY GIỮA TRẬN & MUA SÚNG LẺ TỪNG NGƯỜI!)
    document.getElementById('fm-our-player-cards').innerHTML = m.playersState.map((p, idx) => {
        const badgeCls = p.retreatTimer > 0 ? 'fm-state-badge retreat' : (p.combatFreeze > 0 ? 'fm-state-badge combat' : 'fm-state-badge');
        const roleOpts = Object.entries(FM_TACTICAL_ROLES).map(([k, v]) =>
            `<option value="${k}" ${p.tacticalDuty === k ? 'selected' : ''}>${v.label}</option>`
        ).join('');
        const gunOpts = WEAPON_SHOP.map(w =>
            `<option value="${w.name}" ${p.weapon === w.name ? 'selected' : ''}>${w.name} ($${w.cost})</option>`
        ).join('');

        return `
            <div class="fm-pcard ${m.selectedIdx === idx ? 'selected' : ''} ${!p.alive ? 'dead' : ''}">
                <div class="fm-pcard-row1" onclick="state.match.selectedIdx=${idx};renderFM27SidePanels();">
                    <div class="fm-pcard-id">
                        <img src="${getAgentIconUrl(p.agent, p.agentCode)}">
                        <div>
                            <div class="fm-pcard-name">${p.ign} <small style="color:#8fa3b8; font-weight:600;">(${p.kills}/${p.deaths}/${p.assists})</small></div>
                            <small style="color:#8fa3b8; font-size:0.7rem;">${p.agent} • Giáp ${p.armor} • ¤${p.creds.toLocaleString()}</small>
                        </div>
                    </div>
                    <span class="${badgeCls}">${p.alive ? (p.behaviorTag || p.tacticalDuty) : 'DEAD'}</span>
                </div>
                <div class="fm-hp-mini-bar"><div class="fm-hp-mini-fill" style="width:${p.alive ? p.hp : 0}%; background:${p.hp < 45 ? 'var(--val-gold)' : 'var(--val-teal)'};"></div></div>
                <div class="fm-pcard-controls">
                    <select class="fm-role-select" onchange="changePlayerTacticalDuty(${idx}, this.value)" title="Giao nhiệm vụ di chuyển riêng trên sa bàn">
                        ${roleOpts}
                    </select>
                    <select class="fm-role-select" ${m.phase !== 'BUY' ? 'disabled' : ''} onchange="changeIndividualWeapon(${idx}, this.value)" title="Mua súng riêng trong Buy Phase">
                        ${gunOpts}
                    </select>
                </div>
            </div>
        `;
    }).join('');

    // Danh sách 5 tuyển thủ đối phương thu gọn
    document.getElementById('fm-opp-player-cards').innerHTML = m.oppPlayersState.map(op => {
        const statusTxt = !op.alive ? 'DEAD' : (fogOfWarEnabled && m.phase !== 'BUY' && !op.isSpotted ? '? ẨN (FOG)' : `${op.hp} HP • ${op.weapon}`);
        return `
            <div class="fm-opp-row ${!op.alive ? 'dead' : ''}">
                <div style="display:flex; align-items:center; gap:7px;">
                    <img src="${getAgentIconUrl(op.agent, op.agentCode)}">
                    <div>
                        <strong style="color:#fff;">${op.ign}</strong> <small style="color:#8fa3b8;">(${op.kills}/${op.deaths}/${op.assists})</small>
                    </div>
                </div>
                <span style="font-size:0.71rem; color:${op.isSpotted ? 'var(--val-red)' : '#8fa3b8'}; font-weight:700;">${statusTxt}</span>
            </div>
        `;
    }).join('');

    document.getElementById('hud-killfeed').innerHTML = m.killfeedList.slice(-4).map(kf => `
        <div class="kf-item ${kf.usKill ? '' : 'enemy-kill'}">
            <span class="${kf.usKill ? 'kf-us' : 'kf-them'}">${kf.killer}</span>
            <span>${getWeaponIconHtml(kf.gun)} ${kf.hs ? '🎯' : ''}</span>
            <span class="${kf.usKill ? 'kf-them' : 'kf-us'}">${kf.victim}</span>
        </div>
    `).join('');

    renderKDAScoreboard();
}

function updateTelemetryUI(m) {
    const uAlive = m.playersState.filter(p => p.alive).length;
    const tAlive = m.oppPlayersState.filter(p => p.alive).length;
    let pct = 50 + (uAlive - tAlive) * 14 + (m.liveAdvantage || 0) * 1.1;
    if (m.spikePlanted) pct += (m.ourSide === "ATTACKER" ? 13 : -13);
    pct = Math.min(96, Math.max(4, Math.round(pct)));

    document.getElementById('prob-bar-fill').style.width = `${pct}%`;
    document.getElementById('prob-us-txt').innerText = `${state.myTeamTag} WIN: ${pct}%`;
    document.getElementById('prob-them-txt').innerText = `${100 - pct}%`;
    document.getElementById('stat-xk').innerText = `${m.xKillsUs.toFixed(2)} - ${m.xKillsThem.toFixed(2)}`;
    document.getElementById('stat-fb').innerText = `${m.fbUs} - ${m.fbThem}`;
    document.getElementById('stat-trades').innerText = `${m.tradeCount} Trade / ${m.retreatCount} Lùi`;
}

function renderKDAScoreboard() {
    const m = state?.match, tbody = document.getElementById('kda-scoreboard-body');
    if (!m || !tbody) return;
    const rds = Math.max(1, m.scoreUs + m.scoreThem + (m.phase === "ACTION" || m.phase === "POSTPLANT" ? 1 : 0));

    const all = [
        ...m.playersState.map(p => ({ ...p, isUs: true, tag: state.myTeamTag })),
        ...m.oppPlayersState.map(p => ({ ...p, isUs: false, tag: m.opponent.tag }))
    ].map(p => ({
        ...p,
        acs: Math.round((p.combatScoreTotal || 0) / rds),
        diff: p.kills - p.deaths
    })).sort((a, b) => b.acs - a.acs || b.kills - a.kills);

    if (all[0]) {
        document.getElementById('kda-mvp-badge').innerText = `★ MATCH MVP: ${all[0].tag} ${all[0].ign} (${all[0].acs} ACS • ${all[0].kills}/${all[0].deaths}/${all[0].assists})`;
    }

    tbody.innerHTML = all.map((p, i) => `
        <tr class="${p.isUs ? 'kda-row-us' : 'kda-row-them'} ${i === 0 && p.acs > 0 ? 'kda-row-mvp' : ''}">
            <td>
                <div class="kda-player-cell">
                    <img src="${getAgentIconUrl(p.agent, p.agentCode)}">
                    <div><strong style="color:${p.isUs ? 'var(--val-teal)' : '#ff8a93'};">${p.ign}</strong> <small style="color:#8fa3b8;">(${p.agent})</small></div>
                </div>
            </td>
            <td><strong>${p.tag}</strong></td>
            <td style="font-size:0.73rem; color:#b8c7d6;">${FM_TACTICAL_ROLES[p.tacticalDuty]?.short || p.tacticalDuty}</td>
            <td class="acs-highlight">${p.acs}</td>
            <td style="font-weight:800; color:#fff;">${p.kills}</td>
            <td>${p.deaths}</td>
            <td>${p.assists}</td>
            <td class="${p.diff >= 0 ? 'kd-pos' : 'kd-neg'}">${p.diff > 0 ? '+' + p.diff : p.diff}</td>
            <td style="color:var(--val-gold); font-weight:bold;">${p.fb}</td>
            <td>${p.plants}</td>
            <td>${p.defuses}</td>
            <td style="font-size:0.75rem;">${p.weapon} (¤${p.creds.toLocaleString()})</td>
        </tr>
    `).join('');
}

function toggleScoreboardOverlay() {
    const el = document.getElementById('vct-kda-panel');
    if (!el) return;
    el.style.display = el.style.display === 'none' ? 'block' : 'none';
    if (el.style.display === 'block') el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
window.addEventListener('keydown', e => {
    if (e.key === 'Tab' && document.getElementById('tab-match')?.classList.contains('active') && document.getElementById('sim-section')?.style.display !== 'none') {
        e.preventDefault(); toggleScoreboardOverlay();
    }
});

function formatTime(sec) {
    const s = Math.max(0, Math.ceil(sec));
    return `${Math.floor(s / 60)}:${(s % 60) < 10 ? '0' : ''}${s % 60}`;
}
function updateScorebugClock(lbl, sec, spike, bannerTxt, danger) {
    document.getElementById('ui-phase-label').innerText = lbl;
    document.getElementById('ui-round-clock').innerText = formatTime(sec);
    document.getElementById('clock-box').classList.toggle('spike-active', spike);
    const b = document.getElementById('hud-big-banner');
    if (bannerTxt) { b.style.display = 'block'; b.innerText = bannerTxt; b.classList.toggle('danger', danger); }
    else b.style.display = 'none';
}
function setProgressBar(pct, show, col = 'var(--val-teal)') {
    document.getElementById('action-progress-wrap').style.display = show ? 'block' : 'none';
    const f = document.getElementById('action-progress-bar');
    f.style.width = `${Math.min(100, Math.max(0, pct))}%`; f.style.background = col;
}
function setSimSpeed(mult, btn) {
    simSpeedMult = mult; isSimPaused = false;
    btn.parentElement.querySelectorAll('.speed-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active'); document.getElementById('spd-pause').innerText = "⏸";
}
function togglePauseSim(btn) { isSimPaused = !isSimPaused; btn.classList.toggle('active', isSimPaused); btn.innerText = isSimPaused ? "▶" : "⏸"; }
function enableMidRoundButtons(en) { ['call-exec', 'call-rotate', 'call-save'].forEach(id => document.getElementById(id).disabled = !en); }

function issueMidRoundCall(type) {
    const m = state.match;
    if (!m || m.midCallUsed || (m.phase !== "ACTION" && m.phase !== "POSTPLANT")) return;
    m.midCallUsed = true; enableMidRoundButtons(false);
    const graph = getMapGraph(m.pickedMap);

    if (type === 'exec') {
        m.liveAdvantage += 2.2;
        m.execPhaseState = "UTILITY_PREP"; m.utilPrepTimer = 1.8;
        assignTacticalRolesAndPositions("UTILITY_PREP");
        castLayeredSiteUtilities(m, graph.sites[m.targetSite]);
        addLog(`📢 <strong>IGL CALL — EXECUTE NGAY!</strong> Support đồng loạt xả Smoke & Pop-Flash cho Entry ập vào <strong>${m.targetSite}</strong>!`, 'log-sys');
    } else if (type === 'rotate') {
        m.liveAdvantage += 2.6;
        const alt = Object.keys(graph.sites).filter(k => k !== m.targetSite);
        m.targetSite = alt[Math.floor(Math.random() * alt.length)] || m.targetSite;
        document.getElementById('stat-target').innerText = `${m.targetSite} (ROTATED)`;
        m.execPhaseState = "DEFAULT_HOLD";
        assignTacticalRolesAndPositions("DEFAULT_HOLD");
        addLog(`📢 <strong>IGL CALL — ROTATE ĐỔI CÁNH!</strong> Rút quân khỏi Chokepoint cũ, di chuyển trật tự sang vây hãm <strong>${m.targetSite}</strong>!`, 'log-sys');
    } else if (type === 'save') {
        m.savingMode = true;
        const safe = m.ourSide === "ATTACKER" ? "atkSpawn" : "defSpawn";
        m.playersState.forEach(p => { if (p.alive) { setAgentDestination(p, m.pickedMap, safe); p.behaviorTag = "SAVE GUN"; } });
        addLog(`🛡️ <strong>IGL CALL — SAVE SÚNG!</strong> Rút toàn bộ người còn sống về Spawn bảo toàn vũ khí.`, 'log-sys');
    }
    updateTelemetryUI(m);
}

function callTacticalTimeout() {
    const m = state.match;
    if (!m || m.timeoutsLeft <= 0) return;
    m.timeoutsLeft--; m.timeoutBoost = 4.5;
    if (m.phase === "BUY") m.clockSec = 30;
    document.getElementById('btn-timeout').innerText = `Timeout (${m.timeoutsLeft})`;
    if (m.timeoutsLeft === 0) document.getElementById('btn-timeout').disabled = true;
    addLog(`⏸️ <strong>TACTICAL TIMEOUT!</strong> HLV điều chỉnh lại phân tầng vị trí (+4.5 OVR hiệp tới).`, 'log-sys');
}

function concludeRoundFM27(weWin, reason) {
    const m = state.match;
    m.phase = "ENDROUND"; enableMidRoundButtons(false); setProgressBar(0, false);

    if (weWin) {
        m.scoreUs++; m.lossStreakUs = 0; m.lossStreakThem = Math.min(2, m.lossStreakThem + 1);
        m.oppCredsAvg = Math.min(9000, m.oppCredsAvg + 1900 + m.lossStreakThem * 500);
        m.playersState.forEach(p => p.creds = Math.min(9000, p.creds + 3000));
        updateScorebugClock(`END R${m.round}`, 0, false, `${state.myTeamTag} THẮNG HIỆP`, false);
        addLog(`✅ <strong>R${m.round} THẮNG (${m.scoreUs}-${m.scoreThem}):</strong> ${reason}`, 'log-win');
    } else {
        m.scoreThem++; m.lossStreakThem = 0; m.lossStreakUs = Math.min(2, m.lossStreakUs + 1);
        const bonus = 1900 + m.lossStreakUs * 500 + (m.spikePlanted && m.ourSide === "ATTACKER" ? 300 : 0);
        m.playersState.forEach(p => p.creds = Math.min(9000, p.creds + (p.alive && m.savingMode ? 1000 : bonus)));
        m.oppCredsAvg = Math.min(9000, m.oppCredsAvg + 3000);
        updateScorebugClock(`END R${m.round}`, 0, false, `${m.opponent.tag} THẮNG HIỆP`, true);
        addLog(`❌ <strong>R${m.round} THUA (${m.scoreUs}-${m.scoreThem}):</strong> ${reason}`, 'log-loss');
    }

    renderFM27SidePanels();
    m.round++;
    if (!checkBo3SeriesCompletion()) {
        const btn = document.getElementById('btn-start-round');
        btn.disabled = false; btn.innerText = `Sang Buy Phase Round ${m.round}`;
    }
}

function checkBo3SeriesCompletion() {
    const m = state.match;
    const won = (m.scoreUs >= 13 || m.scoreThem >= 13) && Math.abs(m.scoreUs - m.scoreThem) >= 2;
    if (!won) return false;

    const usMapWin = m.scoreUs > m.scoreThem;
    const cur = m.seriesMaps[m.currentMapIdx];
    cur.winner = usMapWin ? state.myTeamTag : m.opponent.tag;
    cur.scoreStr = `${m.scoreUs}-${m.scoreThem}`;
    if (usMapWin) m.seriesScoreUs++; else m.seriesScoreThem++;

    renderFM27SidePanels();
    document.getElementById('btn-start-round').disabled = true;

    if (m.seriesScoreUs < 2 && m.seriesScoreThem < 2) {
        const nxt = m.seriesMaps[m.currentMapIdx + 1].map;
        const nb = document.getElementById('btn-next-bo3-map');
        nb.style.display = 'block'; nb.innerText = `Sang Map ${m.currentMapIdx + 2}: ${nxt.toUpperCase()}`;
        return true;
    }

    m.seriesFinished = true; cancelAnimationFrame(animFrameId);
    const stg = getCurrentStageObj(); state.stageMatchesPlayed++;
    document.getElementById('btn-next-bo3-map').style.display = 'none';
    document.getElementById('btn-new-match').style.display = 'block';

    const oppRef = state.aiTeams.find(t => t.id === m.opponent.id);
    const pts = (stg.id.includes("MASTERS") || stg.id.includes("CHAMPIONS")) ? 3 : 1;
    if (m.seriesScoreUs > m.seriesScoreThem) {
        state.budget += 30000; state.rp += 40; state.vctPoints += pts; state.ourRecord.wins++;
        if (oppRef) oppRef.losses++;
    } else {
        state.budget += 9000; state.rp += 15; state.ourRecord.losses++;
        if (oppRef) { oppRef.wins++; oppRef.pts += pts; }
        if (stg.id === "KICKOFF") state.kickoffStrikes++;
    }

    if (state.stageMatchesPlayed >= stg.matchesCount || (stg.id === "KICKOFF" && state.kickoffStrikes >= 3)) {
        state.stageIndex = (stg.id === "KICKOFF" && state.kickoffStrikes >= 3) ? 2 : (state.stageIndex + 1) % VCT_SEASON_STAGES.length;
        state.stageMatchesPlayed = 0; state.transferWindowOpen = true;
    } else state.transferWindowOpen = false;

    saveGameData(); updateHeader();
    return true;
}

function addLog(html, cls) {
    const box = document.getElementById('round-log');
    if (!box) return;
    const d = document.createElement('div'); d.className = `log-entry ${cls}`; d.innerHTML = html;
    box.appendChild(d); box.scrollTop = box.scrollHeight;
}

// =========================================================================
// 12. CHUYỂN NHƯỢNG, KHO VŨ KHÍ & BẢNG XẾP HẠNG
// =========================================================================
function renderMarket() {
    let all = [];
    state.aiTeams.forEach(t => t.players.forEach((p, idx) => all.push({ ...p, teamId: t.id, teamName: t.name, region: t.region, idx })));
    all.sort((a, b) => b.value - a.value);
    document.getElementById('market-grid').innerHTML = all.map(mp => `
        <div class="card">
            <div style="display:flex; justify-content:space-between;"><span class="role-tag">${mp.role}</span><strong style="color:var(--val-gold); font-size:0.8rem;">${mp.teamName}</strong></div>
            <div class="player-name">${mp.ign}</div>
            <div class="agent-pool">${mp.agents}</div>
            <div class="stat-row"><span>Aim: <strong>${mp.aim}</strong></span><span>Sense: <strong>${mp.sense}</strong></span><span>Clutch: <strong>${mp.clutch}</strong></span></div>
            <button class="btn" style="width:100%; margin-top:8px;" ${!state.transferWindowOpen ? 'disabled' : ''} onclick="buyPlayerFromTeam('${mp.teamId}', ${mp.idx})">
                ${state.transferWindowOpen ? `Mua Đứt ($${mp.value.toLocaleString()})` : 'Khóa Chuyển Nhượng'}
            </button>
        </div>
    `).join('');
}
function buyPlayerFromTeam(tid, pidx) {
    const t = state.aiTeams.find(x => x.id === tid), tp = t.players[pidx];
    if (state.budget < tp.value) return alert("Không đủ ngân sách!");
    let mi = state.roster.findIndex(r => r.role === tp.role); if (mi === -1) mi = 0;
    if (!confirm(`Mua ${tp.ign} thay cho ${state.roster[mi].ign}?`)) return;
    state.budget -= tp.value;
    const old = state.roster[mi]; state.roster[mi] = { ...tp }; t.players[pidx] = { ...old };
    saveGameData(); renderAll();
}
function simulateAITransfers() {
    if (!state.transferWindowOpen) return alert("Đang khóa chuyển nhượng!");
    const t1 = state.aiTeams[0], t2 = state.aiTeams[1];
    const tmp = t1.players[0]; t1.players[0] = t2.players[0]; t2.players[0] = tmp;
    saveGameData(); renderAll(); alert(`Tin chuyển nhượng: ${t1.name} trao đổi tuyển thủ với ${t2.name}!`);
}
function renderSkins() {
    document.getElementById('skins-grid').innerHTML = state.skins.map(s => {
        const url = getSkinPreviewUrl(s.name, s.baseGun);
        return `
        <div class="card">
            <div style="display:flex; justify-content:space-between;"><span class="skin-tier">${s.tier}</span>${s.equipped ? '<span class="equipped-badge">ĐANG DÙNG</span>' : ''}</div>
            <h3 style="color:white; margin:8px 0 4px;">${s.name}</h3>
            <div class="skin-preview-box">${url ? `<img src="${url}">` : ''}</div>
            <p style="color:${s.color}; font-size:0.84rem; margin-bottom:12px;">${s.bonus}</p>
            ${!s.owned ? `<button class="btn" onclick="if(state.rp>=${s.costRP}){state.rp-=${s.costRP};state.skins.find(x=>x.id===${s.id}).owned=true;saveGameData();renderAll();}">Mở Khóa (${s.costRP} RP)</button>` :
            `<button class="btn btn-outline" onclick="const sk=state.skins.find(x=>x.id===${s.id});sk.equipped=!sk.equipped;saveGameData();renderAll();">${s.equipped ? 'Tháo' : 'Trang Bị'}</button>`}
        </div>`;
    }).join('');
}
function renderStandings(mode, btn) {
    if (mode) currentStandingsMode = mode;
    if (btn) { btn.parentElement.querySelectorAll('.speed-btn').forEach(b => b.classList.remove('active')); btn.classList.add('active'); }
    let list = [
        { name: `${state.myTeamName} (Bạn)`, region: state.myRegion, lineup: state.roster.map(p => p.ign).join(', '), ovr: getMyTeamOVR(), wins: state.ourRecord.wins, losses: state.ourRecord.losses, pts: state.vctPoints, us: true },
        ...state.aiTeams.map(t => ({ name: t.name, region: t.region, lineup: t.players.map(p => p.ign).join(', '), ovr: calcRosterOVR(t.players, []), wins: t.wins, losses: t.losses, pts: t.pts, us: false }))
    ];
    if (currentStandingsMode === 'MY_REGION') list = list.filter(t => t.region === state.myRegion);
    list.sort((a, b) => b.pts - a.pts || b.wins - a.wins || b.ovr - a.ovr);
    document.getElementById('standings-body').innerHTML = list.map((t, i) => `
        <tr style="background:${t.us ? 'rgba(0,229,176,0.08)' : 'transparent'}">
            <td><strong>#${i + 1}</strong></td>
            <td style="color:${t.us ? 'var(--val-teal)' : '#fff'}; font-weight:${t.us ? '800' : '400'};">${t.name}</td>
            <td>VCT ${t.region}</td><td style="color:#8fa3b8;">${t.lineup}</td><td>${t.ovr}</td>
            <td>${t.wins}W - ${t.losses}L</td><td style="color:var(--val-gold); font-weight:bold;">${t.pts} Pts</td>
        </tr>
    `).join('');
}

function renderAll() {
    if (!state) return;
    updateHeader(); renderRoster(); renderFormatTab(); renderMarket(); renderSkins(); renderStandings();
}

fetchOfficialValorantAssets();
if (!state) openTeamSelectionModal();
else { renderAll(); setupNewMatch(); }
// =========================================================================
// 13. KHÔI PHỤC 2 CỘT THANH MÁU 5v5 ĐỐI XỨNG CHUẨN VCT BROADCAST CHO CẢ 2 ĐỘI
// =========================================================================
function buildUltDots(cur, max) {
    let s = '';
    for (let i = 0; i < max; i++) s += i < cur ? '•' : '◦';
    return s;
}

function getCardWeaponImg(wName) {
    const wp = RIOT_ASSETS.weapons[wName];
    if (wp && wp.killIcon) return `<img src="${wp.killIcon}" class="vhp-gun-icon" alt="${wName}">`;
    return `<span style="font-size:0.72rem; font-weight:700; color:#fff;">${wName}</span>`;
}

renderFM27SidePanels = function() {
    const m = state?.match;
    if (!m) return;

    document.getElementById('score-us').innerText = m.scoreUs;
    document.getElementById('score-them').innerText = m.scoreThem;

    const leftHdr = document.getElementById('left-team-header');
    const rightHdr = document.getElementById('right-team-header');
    if (leftHdr) leftHdr.innerText = `${state.myTeamName.toUpperCase()} (${m.ourSide === 'ATTACKER' ? 'ATK' : 'DEF'})`;
    if (rightHdr) rightHdr.innerText = `${m.opponent.name.toUpperCase()} (${m.ourSide === 'ATTACKER' ? 'DEF' : 'ATK'})`;

    document.getElementById('hud-series-maps').innerHTML = m.seriesMaps.map((sm, idx) => {
        if (sm.winner) return `<span class="done-map">MAP ${idx + 1} (${sm.map}): <strong>${sm.winner} ${sm.scoreStr}</strong></span>`;
        if (idx === m.currentMapIdx) return `<span class="active-map">ĐANG ĐẤU: <strong>${sm.map.toUpperCase()}</strong></span>`;
        return `<span>TIẾP: <strong>${sm.map.toUpperCase()}</strong></span>`;
    }).join('');

    document.getElementById('us-series-pips').innerHTML = `<span class="pip ${m.seriesScoreUs >= 1 ? 'won' : ''}"></span><span class="pip ${m.seriesScoreUs >= 2 ? 'won' : ''}"></span>`;
    document.getElementById('them-series-pips').innerHTML = `<span class="pip ${m.seriesScoreThem >= 1 ? 'won' : ''}"></span><span class="pip ${m.seriesScoreThem >= 2 ? 'won' : ''}"></span>`;

    const avgCreds = Math.round(m.playersState.reduce((a, b) => a + b.creds, 0) / 5);
    document.getElementById('ui-our-creds').innerText = `TB: $${avgCreds.toLocaleString()}`;

    // 1. CỘT TRÁI: 5 THẺ THANH MÁU XANH NGỌC ĐỘI BẠN + CHỈ ĐẠO VAI TRÒ FM27
    document.getElementById('fm-our-player-cards').innerHTML = m.playersState.map((p, idx) => {
        const ultReady = p.ultPoints >= p.ultMax;
        const hpPct = p.alive ? Math.max(0, Math.min(100, p.hp)) : 0;
        const badgeCls = p.retreatTimer > 0 ? 'fm-state-badge retreat' : (p.combatFreeze > 0 ? 'fm-state-badge combat' : 'fm-state-badge');

        const roleOpts = Object.entries(FM_TACTICAL_ROLES).map(([k, v]) =>
            `<option value="${k}" ${p.tacticalDuty === k ? 'selected' : ''}>${v.label}</option>`
        ).join('');
        const gunOpts = WEAPON_SHOP.map(w =>
            `<option value="${w.name}" ${p.weapon === w.name ? 'selected' : ''}>${w.name} ($${w.cost})</option>`
        ).join('');

        return `
            <div class="vct-hp-card ${m.selectedIdx === idx ? 'selected' : ''} ${!p.alive ? 'is-dead' : ''}">
                <div class="vhp-top" style="cursor:pointer;" onclick="state.match.selectedIdx=${idx};renderFM27SidePanels();">
                    <div class="vhp-agent-wrap">
                        <div class="vhp-avatar"><img src="${getAgentIconUrl(p.agent, p.agentCode)}" alt="${p.agent}"></div>
                        <div>
                            <div style="font-weight:800; color:#b8c7d6; font-size:0.72rem;">${p.kills}/${p.deaths}/${p.assists}</div>
                            <span class="${badgeCls}">${p.alive ? (p.behaviorTag || p.tacticalDuty) : 'DEAD'}</span>
                        </div>
                    </div>
                    <div class="vhp-weapon-box">
                        ${getCardWeaponImg(p.weapon)}
                        <span class="vhp-creds">¤${p.creds.toLocaleString()}</span>
                    </div>
                </div>

                <!-- Thanh máu chuẩn VCT với Vòng Giáp + Số Máu To Rõ -->
                <div class="vhp-bar-track" style="cursor:pointer;" onclick="state.match.selectedIdx=${idx};renderFM27SidePanels();">
                    <div class="vhp-bar-fill ${p.hp < 45 ? 'low-hp' : ''}" style="width:${hpPct}%;"></div>
                    <span class="vhp-ign">${p.ign}</span>
                    <span class="vhp-ult ${ultReady ? 'ready' : ''}">${ultReady ? '★ ULT' : buildUltDots(p.ultPoints, p.ultMax)}</span>
                    <div class="vhp-vitals">
                        ${p.alive && p.armor > 0 ? `<span class="vhp-armor-ring">${p.armor}</span>` : ''}
                        <span class="vhp-hp-num">${p.alive ? p.hp : 'DEAD'}</span>
                    </div>
                </div>

                <div class="vhp-role-footer">
                    <select class="fm-role-select" onchange="changePlayerTacticalDuty(${idx}, this.value)">${roleOpts}</select>
                    <select class="fm-role-select" ${m.phase !== 'BUY' ? 'disabled' : ''} onchange="changeIndividualWeapon(${idx}, this.value)">${gunOpts}</select>
                </div>
            </div>
        `;
    }).join('');

    // 2. CỘT PHẢI: 5 THẺ THANH MÁU ĐỎ ĐỐI PHƯƠNG ĐỐI XỨNG CHUẨN VCT BROADCAST
    document.getElementById('fm-opp-player-cards').innerHTML = m.oppPlayersState.map((op) => {
        const ultReady = op.ultPoints >= op.ultMax;
        const hpPct = op.alive ? Math.max(0, Math.min(100, op.hp)) : 0;
        const stateNote = !op.alive ? 'DEAD' : (fogOfWarEnabled && m.phase !== 'BUY' && !op.isSpotted ? '🌫️ KHUẤT TẦM NHÌN' : `👁️ LỘ VỊ TRÍ • ${op.behaviorTag || op.tacticalDuty}`);

        return `
            <div class="vct-hp-card ${!op.alive ? 'is-dead' : ''}">
                <div class="vhp-top">
                    <div class="vhp-agent-wrap">
                        <div class="vhp-avatar"><img src="${getAgentIconUrl(op.agent, op.agentCode)}" alt="${op.agent}"></div>
                        <div style="text-align:right;">
                            <div style="font-weight:800; color:#b8c7d6; font-size:0.72rem;">${op.kills}/${op.deaths}/${op.assists}</div>
                            <small style="font-size:0.64rem; color:${op.isSpotted ? '#ff8a93' : '#7f93a8'}; font-weight:700;">${stateNote}</small>
                        </div>
                    </div>
                    <div class="vhp-weapon-box">
                        ${getCardWeaponImg(op.weapon)}
                        <span class="vhp-creds">¤${op.creds.toLocaleString()}</span>
                    </div>
                </div>

                <!-- Thanh máu đỏ chạy từ phải sang trái chuẩn VCT Broadcast -->
                <div class="vhp-bar-track">
                    <div class="vhp-bar-fill" style="width:${hpPct}%;"></div>
                    <span class="vhp-ign">${op.ign}</span>
                    <span class="vhp-ult ${ultReady ? 'ready' : ''}">${ultReady ? '★ ULT' : buildUltDots(op.ultPoints, op.ultMax)}</span>
                    <div class="vhp-vitals">
                        ${op.alive && op.armor > 0 ? `<span class="vhp-armor-ring">${op.armor}</span>` : ''}
                        <span class="vhp-hp-num">${op.alive ? op.hp : 'DEAD'}</span>
                    </div>
                </div>
            </div>
        `;
    }).join('');

    // 3. KILLFEED GỌN TRÊN GÓC PHẢI SA BÀN
    document.getElementById('hud-killfeed').innerHTML = m.killfeedList.slice(-4).map(kf => `
        <div class="kf-item ${kf.usKill ? '' : 'enemy-kill'}" style="gap:7px; background:rgba(10,15,22,0.92);">
            <span class="${kf.usKill ? 'kf-us' : 'kf-them'}">${kf.killer}</span>
            <span>${getWeaponIconHtml(kf.gun)} ${kf.hs ? '🎯' : ''}</span>
            <span class="${kf.usKill ? 'kf-them' : 'kf-us'}">${kf.victim}</span>
        </div>
    `).join('');

    renderKDAScoreboard();
};