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
// =========================================================================
// 14. MODULE CHIÊU CUỐI CHIẾN THUẬT FM27 (TỰ ĐỘNG THEO TÌNH HUỐNG + NÚT BẤM HLV)
// =========================================================================
const AGENT_ULT_NAMES = {
    "Jett": "Blade Storm", "Raze": "Showstopper", "Neon": "Overdrive", "Phoenix": "Run It Back",
    "Reyna": "Empress", "Yoru": "Dimensional Drift", "Iso": "Kill Contract", "Waylay": "Convergent Paths", "Hush": "Suspension",
    "Sova": "Hunter's Fury", "Breach": "Rolling Thunder", "Skye": "Seekers", "KAY/O": "NULL/cmd",
    "Fade": "Nightfall", "Gekko": "Thrash", "Tejo": "Armageddon",
    "Omen": "From the Shadows", "Viper": "Viper's Pit", "Brimstone": "Orbital Strike",
    "Astra": "Cosmic Divide", "Harbor": "Reckoning", "Clove": "Not Dead Yet", "Miks": "Bassquake",
    "Sage": "Resurrection", "Cypher": "Neural Theft", "Killjoy": "Lockdown",
    "Chamber": "Tour De Force", "Deadlock": "Annihilation", "Vyse": "Steel Garden", "Veto": "Evolution"
};

function playUltimateSFX() {
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;
    [261.63, 329.63, 392.00, 523.25].forEach((freq, i) => {
        const osc = ctx.createOscillator(), g = ctx.createGain();
        osc.type = i === 0 ? "sawtooth" : "triangle";
        osc.frequency.setValueAtTime(freq, now + i * 0.04);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.06, now + 0.75);
        g.gain.setValueAtTime(0.09, now + i * 0.04);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.8);
        osc.connect(g); g.connect(ctx.destination);
        osc.start(now + i * 0.04); osc.stop(now + 0.82);
    });
}

// Hàm thực thi hiệu ứng thật của Ultimate lên Sa bàn 2D (tùy theo Hệ Đặc Vụ & Chiêu thức!)
function executeAgentUltimate(m, caster, isOurTeam, manualTrigger = false) {
    if (!m || !caster || !caster.alive || caster.ultPoints < caster.ultMax) return false;
    if (m.phase !== "ACTION" && m.phase !== "POSTPLANT") {
        if (manualTrigger) alert("Chỉ có thể kích hoạt Ultimate khi đã hạ rào bước vào giao tranh!");
        return false;
    }

    const graph = getMapGraph(m.pickedMap);
    const siteKey = graph.sites[m.targetSite] || Object.values(graph.sites)[0];
    const sitePt = graph.nodes[siteKey] || { x: caster.nx, y: caster.ny };
    const allies = isOurTeam ? m.playersState : m.oppPlayersState;
    const enemies = isOurTeam ? m.oppPlayersState : m.playersState;
    const ultTitle = AGENT_ULT_NAMES[caster.agent] || "Ultimate";

    // Trừ điểm Ultimate & gắn hào quang đang bật Ult
    caster.ultPoints = 0;
    caster.ultActiveTimer = 11.0;
    caster.combatScoreTotal = (caster.combatScoreTotal || 0) + 45;
    playUltimateSFX();

    const sideSign = isOurTeam ? 1 : -1;
    let effectDesc = "";

    // 1. ĐẶC BIỆT: SAGE HỒI SINH ĐỒNG ĐỘI ĐÃ NGÃ XUỐNG (RESURRECTION)!
    if (caster.agent === "Sage") {
        const fallen = allies.find(a => !a.alive);
        if (fallen) {
            fallen.alive = true;
            fallen.hp = 100;
            fallen.armor = 0;
            fallen.nx = Math.max(0.08, Math.min(0.92, caster.nx + 0.018));
            fallen.ny = Math.max(0.08, Math.min(0.92, caster.ny + 0.018));
            fallen.behaviorTag = "✨ REVIVED!";
            m.activeUtilities.push({ type: "ULT_PULSE", x: fallen.nx, y: fallen.ny, r: 44, ttl: 2.5, maxTtl: 2.5, col: "#00f0ff", label: "RESURRECTION" });
            effectDesc = `hồi sinh <strong>${fallen.ign}</strong> trở lại chiến trường với 100 HP!`;
        } else {
            m.liveAdvantage += 3.0 * sideSign;
            effectDesc = `dựng tường băng bọc lót toàn đội tại ${m.targetSite}!`;
        }
    }
    // 2. INITIATOR (Breach, Fade, KAY/O, Sova, Skye, Gekko, Tejo): Sóng chấn động làm choáng & lộ diện sạch Fog of War tại Site!
    else if (caster.role === "Initiator") {
        m.activeUtilities.push({
            type: "ULT_ZONE", x: sitePt.x, y: sitePt.y, r: 68, ttl: 5.5, maxTtl: 5.5,
            col: isOurTeam ? "rgba(229, 184, 75, 0.22)" : "rgba(255, 70, 85, 0.22)",
            border: isOurTeam ? "#e5b84b" : "#ff4655", label: ultTitle.toUpperCase()
        });
        let hitCount = 0;
        enemies.forEach((e, idx) => {
            if (e.alive && Math.hypot(e.nx - sitePt.x, e.ny - sitePt.y) < 0.19) {
                e.flashedTimer = 3.0; // Choáng / Câm lặng 3 giây!
                e.isSpotted = true;
                if (isOurTeam) m.enemyGhosts[idx] = { nx: e.nx, ny: e.ny, age: 0, code: e.agentCode };
                hitCount++;
            }
        });
        m.liveAdvantage += 3.6 * sideSign;
        effectDesc = `quét sạch <strong>${m.targetSite}</strong>${hitCount > 0 ? `, làm choáng & lộ vị trí <strong>${hitCount} kẻ địch</strong>` : ' mở toang đường vào Site'}!`;
    }
    // 3. SENTINEL (Killjoy Lockdown, Vyse, Deadlock, Veto, Cypher, Chamber): Khóa cứng Site ép địch phải tháo chạy (Fall Back) hoặc rút súng vàng!
    else if (caster.role === "Sentinel") {
        if (caster.agent === "Chamber") {
            caster._preUltGun = caster.weapon;
            caster.weapon = "Operator"; // Tour De Force!
            m.liveAdvantage += 3.8 * sideSign;
            effectDesc = `rút súng bắn tỉa vàng <strong>Tour De Force</strong> kê chặt đường vào!`;
        } else if (caster.agent === "Cypher") {
            enemies.forEach((e, idx) => {
                if (e.alive) {
                    e.isSpotted = true;
                    if (isOurTeam) m.enemyGhosts[idx] = { nx: e.nx, ny: e.ny, age: 0, code: e.agentCode };
                }
            });
            m.liveAdvantage += 3.0 * sideSign;
            effectDesc = `hack bản đồ làm <strong>lộ toàn bộ vị trí đối phương</strong> xuyên sương mù!`;
        } else {
            // Killjoy Lockdown / Vyse Steel Garden: Dựng vòm khóa Site bán kính cực rộng ép kẻ địch phải chạy trốn khỏi Site!
            m.activeUtilities.push({
                type: "ULT_ZONE", x: sitePt.x, y: sitePt.y, r: 74, ttl: 8.0, maxTtl: 8.0,
                col: isOurTeam ? "rgba(0, 240, 255, 0.16)" : "rgba(255, 70, 85, 0.18)",
                border: isOurTeam ? "#00f0ff" : "#ff4655", label: ultTitle.toUpperCase()
            });
            enemies.forEach(e => {
                if (e.alive && Math.hypot(e.nx - sitePt.x, e.ny - sitePt.y) < 0.18) {
                    triggerTacticalFallBack(e, m, !isOurTeam);
                }
            });
            m.liveAdvantage += 3.8 * sideSign;
            effectDesc = `dựng vòm khóa cứng <strong>${m.targetSite}</strong>, ép đối phương phải tháo chạy khỏi khu vực!`;
        }
    }
    // 4. CONTROLLER (Viper's Pit, Brimstone Orbital Strike, Astra, Harbor, Omen, Clove, Miks): Kiểm soát không gian & đốt máu Site!
    else if (caster.role === "Controller") {
        m.activeUtilities.push({
            type: "ULT_ZONE", x: sitePt.x, y: sitePt.y, r: 54, ttl: 10.0, maxTtl: 10.0,
            col: caster.agent === "Viper" ? "rgba(46, 204, 113, 0.30)" : "rgba(155, 89, 182, 0.28)",
            border: caster.agent === "Viper" ? "#2ecc71" : "#a55eea", label: ultTitle.toUpperCase()
        });
        if (caster.agent === "Brimstone") {
            enemies.forEach(e => {
                if (e.alive && Math.hypot(e.nx - sitePt.x, e.ny - sitePt.y) < 0.11) {
                    e.hp = Math.max(12, e.hp - 55);
                    triggerTacticalFallBack(e, m, !isOurTeam);
                }
            });
        }
        m.liveAdvantage += 3.5 * sideSign;
        effectDesc = `phủ chiêu cuối kiểm soát hoàn toàn không gian tại <strong>${m.targetSite}</strong>!`;
    }
    // 5. DUELIST (Jett, Raze, Neon, Reyna, Yoru, Iso, Phoenix, Waylay, Hush): Cường hóa hỏa lực Entry (Eco vẫn có súng mạnh ngang Vandal!)
    else {
        if (["Classic", "Ghost", "Sheriff", "Spectre"].includes(caster.weapon)) {
            caster._preUltGun = caster.weapon;
            caster.weapon = "Vandal"; // Mô phỏng sát thương chuẩn của Blade Storm / Showstopper / Overdrive!
        }
        caster.behaviorTag = `⚡ ${ultTitle.toUpperCase()}`;
        m.activeUtilities.push({ type: "ULT_PULSE", x: caster.nx, y: caster.ny, r: 46, ttl: 2.2, maxTtl: 2.2, col: "#e5b84b", label: ultTitle.toUpperCase() });
        m.liveAdvantage += 4.0 * sideSign;
        effectDesc = `kích hoạt trạng thái săn mạng, tăng mạnh tốc độ mở góc và sát thương kết liễu!`;
    }

    const prefix = manualTrigger ? "🎯 <strong>HLV LỆNH ULT!</strong>" : "⚡ <strong>ULTIMATE!</strong>";
    addLog(`<span class="log-time">[${formatTime(m.clockSec)}]</span> ${prefix} <strong>${caster.ign} (${caster.agent})</strong> tung chiêu cuối <strong style="color:var(--val-gold);">"${ultTitle}"</strong> — ${effectDesc}`, isOurTeam ? 'log-kill-us' : 'log-kill-them');
    setAssManAdvice(`⚡ ${caster.ign} vừa kích hoạt "${ultTitle}"! Thế trận tại ${m.targetSite} đang nghiêng mạnh!`);

    updateScorebugClock(`ULTIMATE!`, m.clockSec, m.spikePlanted, `${caster.ign.toUpperCase()} • ${ultTitle.toUpperCase()}`, !isOurTeam);
    updateTelemetryUI(m);
    renderFM27SidePanels();
    return true;
}

// Cho phép HLV bấm trực tiếp vào chữ [⚡ BẬT ULT] trên thẻ tuyển thủ bên trái để tung chiêu ngay theo ý đồ!
function coachManualCastUlt(playerIdx, event) {
    if (event) event.stopPropagation();
    const m = state?.match;
    if (!m) return;
    executeAgentUltimate(m, m.playersState[playerIdx], true, true);
}

// Bọc hàm onFM27SecondTick để AI tự động đánh giá tình huống tung Ultimate thông minh (Execute, Retake, Clutch, Sage Revive, Jett Eco Knives)
const _ultOrigSecondTick = onFM27SecondTick;
onFM27SecondTick = function(m, graph) {
    if (m && (m.phase === "ACTION" || m.phase === "POSTPLANT") && !m.savingMode) {
        // Đếm ngược thời gian hiệu lực hào quang Ultimate trên người tuyển thủ
        [...m.playersState, ...m.oppPlayersState].forEach(p => {
            if (p.ultActiveTimer > 0) {
                p.ultActiveTimer = Math.max(0, p.ultActiveTimer - 1);
                if (p.ultActiveTimer === 0 && p._preUltGun) {
                    p.weapon = p._preUltGun;
                    p._preUltGun = null;
                }
            }
        });

        // Kiểm tra điều kiện chiến thuật tự động bật Ultimate (Mỗi đội tối đa bật 1-2 Ult thông minh mỗi hiệp, không xả phí lúc 5v1!)
        const trySmartAutoUlt = (teamList, enemyList, isUs) => {
            const aliveAllies = teamList.filter(p => p.alive);
            const aliveFoes = enemyList.filter(p => p.alive);
            if (aliveAllies.length === 0 || aliveFoes.length === 0) return;
            // Không phí Ultimate khi đang áp đảo quân số (ví dụ 5v1 hoặc 4v1)
            if (aliveAllies.length - aliveFoes.length >= 3) return;

            const readyCasters = aliveAllies.filter(p => p.ultPoints >= p.ultMax);
            if (readyCasters.length === 0) return;

            for (const c of readyCasters) {
                // 1. Sage thấy có đồng đội vừa chết và thế trận vẫn còn cứu được -> Hồi sinh ngay!
                if (c.agent === "Sage" && teamList.some(a => !a.alive) && aliveFoes.length >= 2) {
                    if (executeAgentUltimate(m, c, isUs, false)) break;
                }
                // 2. Duelist / Chamber cầm súng Eco (Classic/Ghost/Sheriff) đầu hiệp -> Rút ngay Dao Jett / Súng Chamber ở giây 88!
                if ((c.role === "Duelist" || c.agent === "Chamber") && ["Classic", "Ghost", "Sheriff"].includes(c.weapon) && m.clockSec <= 90) {
                    if (executeAgentUltimate(m, c, isUs, false)) break;
                }
                // 3. Thời điểm vàng: Chuẩn bị ập vào Site (UTILITY_PREP / ENTRY_GO) HOẶC Post-Plant Retake / Giữ bom căng thẳng!
                const isExecuteMoment = (m.execPhaseState === "UTILITY_PREP" || m.execPhaseState === "ENTRY_GO") && m.clockSec <= 76;
                const isPostPlantCrunch = m.spikePlanted && m.clockSec <= 38;
                const isClutchSituation = aliveAllies.length <= 2 && aliveFoes.length >= 2;

                if ((isExecuteMoment || isPostPlantCrunch || isClutchSituation) && Math.random() < 0.42) {
                    if (executeAgentUltimate(m, c, isUs, false)) break;
                }
            }
        };

        trySmartAutoUlt(m.playersState, m.oppPlayersState, true);
        trySmartAutoUlt(m.oppPlayersState, m.playersState, false);
    }

    _ultOrigSecondTick(m, graph);
};

// Bọc hàm drawPureFM27Board để vẽ Vòm Ultimate (Lockdown / Viper's Pit / Rolling Thunder) & Hào quang Vàng quanh người đang bật Ult!
const _ultOrigDrawBoard = drawPureFM27Board;
drawPureFM27Board = function(m) {
    _ultOrigDrawBoard(m);
    const canvas = document.getElementById('tactical-map-canvas');
    if (!canvas || !m) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;

    // 1. Vẽ vùng tác dụng của Ultimate trên Sa bàn 2D
    m.activeUtilities.forEach(u => {
        if (u.type === "ULT_ZONE") {
            const cx = u.x * W, cy = u.y * H;
            const pulse = 1 + Math.sin(performance.now() * 0.007) * 0.04;
            ctx.save();
            ctx.beginPath(); ctx.arc(cx, cy, u.r * pulse, 0, Math.PI * 2);
            ctx.fillStyle = u.col; ctx.fill();
            ctx.setLineDash([6, 4]);
            ctx.strokeStyle = u.border; ctx.lineWidth = 2.6; ctx.stroke();

            ctx.fillStyle = "#ffffff";
            ctx.font = "900 10px Segoe UI";
            ctx.textAlign = "center";
            ctx.fillText(`⚡ ${u.label} (${Math.ceil(u.ttl)}s)`, cx, cy - u.r - 5);
            ctx.restore();
        } else if (u.type === "ULT_PULSE") {
            const prog = 1 - (u.ttl / u.maxTtl);
            ctx.save();
            ctx.beginPath(); ctx.arc(u.x * W, u.y * H, u.r * (0.4 + prog * 0.9), 0, Math.PI * 2);
            ctx.strokeStyle = u.col; ctx.lineWidth = 3 * (1 - prog); ctx.stroke();
            ctx.restore();
        }
    });

    // 2. Vẽ vòng hào quang vàng rực xoay quanh nút tròn của tuyển thủ đang trong trạng thái Ultimate!
    const drawActiveUltAura = (p, isUs) => {
        if (!p.alive || !(p.ultActiveTimer > 0)) return;
        if (!isUs && fogOfWarEnabled && !p.isSpotted) return;
        const px = p.nx * W, py = p.ny * H;
        ctx.save();
        ctx.strokeStyle = "#e5b84b";
        ctx.lineWidth = 2.4;
        ctx.shadowColor = "#e5b84b";
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.arc(px, py, 16.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
    };
    m.playersState.forEach(p => drawActiveUltAura(p, true));
    m.oppPlayersState.forEach(p => drawActiveUltAura(p, false));
};

// Nâng cấp nút `★ ULT` bên cột thẻ tuyển thủ đội bạn thành nút bấm `[⚡ BẬT ULT]` tương tác trực tiếp!
const _ultOrigRenderPanels = renderFM27SidePanels;
renderFM27SidePanels = function() {
    _ultOrigRenderPanels();
    const m = state?.match;
    if (!m) return;

    const cards = document.querySelectorAll('#fm-our-player-cards .vct-hp-card');
    m.playersState.forEach((p, idx) => {
        const card = cards[idx];
        if (!card) return;
        const ultSpan = card.querySelector('.vhp-ult');
        if (ultSpan && p.alive && p.ultPoints >= p.ultMax) {
            ultSpan.innerHTML = `<button class="btn-cast-ult" onclick="coachManualCastUlt(${idx}, event)" title="Bấm để ra lệnh cho ${p.ign} tung Ultimate ngay lập tức!">⚡ BẬT ULT</button>`;
        } else if (ultSpan && p.alive && p.ultActiveTimer > 0) {
            ultSpan.innerHTML = `<span style="color:var(--val-gold); font-weight:900;">🔥 ĐANG ULT (${Math.ceil(p.ultActiveTimer)}s)</span>`;
        }
    });
};
// =========================================================================
// 15. TRUE VALORANT ECONOMY ENGINE (100% RIOT CREDITS RULES, CARRYOVER, LOOTING & DROP)
// =========================================================================

// Giá vũ khí, giáp & kỹ năng chuẩn cửa hàng VALORANT
const TRUE_WEAPON_CATALOG = [
    { name: "Classic",  cost: 0,    power: 0.8, tier: 0 },
    { name: "Ghost",    cost: 500,  power: 1.8, tier: 1 },
    { name: "Sheriff",  cost: 800,  power: 2.6, tier: 2 },
    { name: "Spectre",  cost: 1600, power: 3.8, tier: 3 },
    { name: "Bulldog",  cost: 2050, power: 5.0, tier: 4 },
    { name: "Guardian", cost: 2250, power: 5.8, tier: 4.5 },
    { name: "Phantom",  cost: 2900, power: 7.4, tier: 5 },
    { name: "Vandal",   cost: 2900, power: 7.5, tier: 5 },
    { name: "Operator", cost: 4700, power: 8.8, tier: 6 }
];

// Đồng bộ thêm khẩu Guardian vào danh sách cửa hàng chung nếu chưa có
if (!WEAPON_SHOP.some(w => w.name === "Guardian")) {
    WEAPON_SHOP.splice(5, 0, { name: "Guardian", cost: 2250, power: 5.8 });
}

function getWeaponInfo(wName) {
    return TRUE_WEAPON_CATALOG.find(w => w.name === wName) || TRUE_WEAPON_CATALOG[0];
}

// Tính số tiền tối thiểu chắc chắn có ở hiệp tiếp theo (Min Next Round giống góc phải Buy Menu trong game!)
function calcNextRoundMinCreds(currentCreds, lossStreakCount) {
    // Nếu hiệp này thua, chuỗi thua sẽ tăng thêm 1 (tối đa mốc 3 = +2900)
    const nextLossTier = Math.min(2, lossStreakCount); // 0 -> 1900 | 1 -> 2400 | 2 -> 2900
    const minLossBonus = 1900 + nextLossTier * 500;
    return Math.min(9000, currentCreds + minLossBonus);
}

// 1. GHI NHẬN TIỀN THƯỞNG NÓNG TRONG HIỆP: +$200 MỖI MẠNG HẠ GỤC & +$300 CHO CẢ ĐỘI KHI ĐẶT SPIKE!
const _econOrigSkirmish = resolveTacticalSkirmishBurst;
resolveTacticalSkirmishBurst = function(m, graph, walkable, ourP, oppP, preAimDelta) {
    const prevUsKills = ourP.kills;
    const prevOppKills = oppP.kills;

    _econOrigSkirmish(m, graph, walkable, ourP, oppP, preAimDelta);

    // Thưởng nóng +$200 Kill Reward chuẩn VALORANT ngay lập tức!
    if (ourP.kills > prevUsKills) {
        ourP.creds = Math.min(9000, ourP.creds + 200);
        // Lưu khẩu súng của người vừa chết xuống mặt đất để cuối hiệp ai cầm súng yếu có thể nhặt!
        if (!m.droppedWeapons) m.droppedWeapons = [];
        if (getWeaponInfo(oppP.weapon).tier >= 3) m.droppedWeapons.push(oppP.weapon);
        renderFM27SidePanels();
    } else if (oppP.kills > prevOppKills) {
        oppP.creds = Math.min(9000, (oppP.creds || 0) + 200);
        if (!m.droppedWeapons) m.droppedWeapons = [];
        if (getWeaponInfo(ourP.weapon).tier >= 3) m.droppedWeapons.push(ourP.weapon);
        renderFM27SidePanels();
    }
};

const _econOrigSecondTick = onFM27SecondTick;
onFM27SecondTick = function(m, graph) {
    const wasPlanted = m ? m.spikePlanted : false;
    _econOrigSecondTick(m, graph);

    // Ngay khoảnh khắc Đặt Spike hoàn tất (4s): Toàn bộ 5 thành viên phe Tấn Công được cộng nóng +$300 Spike Plant Bonus!
    if (m && !wasPlanted && m.spikePlanted) {
        const atkTeam = m.ourSide === "ATTACKER" ? m.playersState : m.oppPlayersState;
        atkTeam.forEach(p => { p.creds = Math.min(9000, (p.creds || 0) + 300); });
        addLog(`💰 <strong>SPIKE PLANT BONUS:</strong> Toàn bộ 5 thành viên phe Tấn Công nhận nóng <strong>+$300 Creds</strong>!`, 'log-sys');
        renderFM27SidePanels();
    }
};

// 2. XỬ LÝ DÒNG TIỀN CUỐI HIỆP CHUẨN 100% LUẬT RIOT GAMES (GIỮ SÚNG SỐNG SÓT, NHẶT SÚNG RƠI & PHẠT SAVE $1,000)
concludeRoundFM27 = function(weWin, reason) {
    const m = state.match;
    m.phase = "ENDROUND";
    enableMidRoundButtons(false);
    setProgressBar(0, false);

    // Cơ chế Nhặt Súng Rơi Cuối Hiệp (Post-Round Weapon Looting): Người sống sót tự động nhặt Vandal/Phantom/Operator dưới đất!
    const lootGroundWeapons = (survivors) => {
        if (!m.droppedWeapons || m.droppedWeapons.length === 0) return;
        m.droppedWeapons.sort((a, b) => getWeaponInfo(b).tier - getWeaponInfo(a).tier);

        survivors.filter(p => p.alive).forEach(p => {
            if (m.droppedWeapons.length === 0) return;
            const curTier = getWeaponInfo(p.weapon).tier;
            const bestDrop = m.droppedWeapons[0];
            if (getWeaponInfo(bestDrop).tier > curTier) {
                const oldW = p.weapon;
                p.weapon = m.droppedWeapons.shift();
                if (curTier >= 3) m.droppedWeapons.push(oldW);
                if (m.playersState.includes(p)) {
                    addLog(`🎒 <strong>LOOT WEAPON:</strong> <strong>${p.ign}</strong> nhặt được khẩu <strong>${p.weapon}</strong> dưới đất mang sang hiệp sau!`, 'log-info');
                }
            }
        });
    };

    lootGroundWeapons(m.playersState);
    lootGroundWeapons(m.oppPlayersState);

    // Đánh dấu người sống sót giữ nguyên súng & giáp còn lại sang hiệp sau, người chết mất sạch về Classic + 0 Giáp!
    const processSurvivalLoadout = (teamList) => {
        teamList.forEach(p => {
            if (p.alive) {
                p.keptWeaponFromPrev = true; // Sống sót -> Giữ nguyên súng & số giáp còn lại!
            } else {
                p.keptWeaponFromPrev = false;
                p.weapon = "Classic";
                p.armor = 0;
            }
        });
    };
    processSurvivalLoadout(m.playersState);
    processSurvivalLoadout(m.oppPlayersState);

    // TÍNH DÒNG TIỀN THẮNG / CHUỖI THUA / PHẠT SAVE $1,000 CHUẨN VALORANT:
    if (weWin) {
        m.scoreUs++;
        const theirLossTier = m.lossStreakThem; // 0 -> 1900, 1 -> 2400, 2 -> 2900
        const theirLossPay = 1900 + Math.min(2, theirLossTier) * 500;

        // Cập nhật chuỗi thua cho hiệp kế tiếp
        m.lossStreakUs = 0;
        m.lossStreakThem = Math.min(2, m.lossStreakThem + 1);

        // Đội ta thắng: Tất cả 5 người nhận đều +$3,000
        m.playersState.forEach(p => { p.creds = Math.min(9000, p.creds + 3000); });

        // Đội địch thua: Ai chết nhận đủ Loss Bonus ($1,900/$2,400/$2,900), ai sống sót Save súng CHỈ NHẬN ĐÚNG +$1,000!
        m.oppPlayersState.forEach(op => {
            const payout = op.keptWeaponFromPrev ? 1000 : theirLossPay;
            op.creds = Math.min(9000, (op.creds || 0) + payout);
        });
        m.oppCredsAvg = Math.round(m.oppPlayersState.reduce((a, b) => a + b.creds, 0) / 5);

        updateScorebugClock(`END R${m.round}`, 0, false, `${state.myTeamTag} THẮNG HIỆP`, false);
        addLog(`✅ <strong>R${m.round} THẮNG (${m.scoreUs}-${m.scoreThem}):</strong> ${reason} <span class="econ-breakdown-pill">Thắng hiệp: +$3,000</span>`, 'log-win');
    } else {
        m.scoreThem++;
        const ourLossTier = m.lossStreakUs; // 0 -> 1900, 1 -> 2400, 2 -> 2900
        const ourLossPay = 1900 + Math.min(2, ourLossTier) * 500;
        const streakLabel = ourLossTier === 0 ? "Thua đầu" : (ourLossTier === 1 ? "Chuỗi thua 2" : "Chuỗi thua 3+ Max");

        m.lossStreakThem = 0;
        m.lossStreakUs = Math.min(2, m.lossStreakUs + 1);

        // Đội ta thua: Người chết nhận đủ tiền chuỗi thua; Người còn sống (Save súng) bị phạt luật Riot chỉ nhận đúng +$1,000!
        let savedNames = [];
        m.playersState.forEach(p => {
            if (p.keptWeaponFromPrev) {
                p.creds = Math.min(9000, p.creds + 1000);
                savedNames.push(`${p.ign} (${p.weapon})`);
            } else {
                p.creds = Math.min(9000, p.creds + ourLossPay);
            }
        });

        // Đội địch thắng: Tất cả 5 người nhận +$3,000
        m.oppPlayersState.forEach(op => { op.creds = Math.min(9000, (op.creds || 0) + 3000); });
        m.oppCredsAvg = Math.round(m.oppPlayersState.reduce((a, b) => a + b.creds, 0) / 5);

        const saveMsg = savedNames.length > 0
            ? ` • 🛡️ <em>Save súng (+$1,000): ${savedNames.join(', ')}</em>`
            : '';
        updateScorebugClock(`END R${m.round}`, 0, false, `${m.opponent.tag} THẮNG HIỆP`, true);
        addLog(`❌ <strong>R${m.round} THUA (${m.scoreUs}-${m.scoreThem}):</strong> ${reason} <span class="econ-breakdown-pill">${streakLabel}: +$${ourLossPay.toLocaleString()}</span>${saveMsg}`, 'log-loss');
    }

    m.droppedWeapons = [];
    renderFM27SidePanels();

    m.round++;
    if (!checkBo3SeriesCompletion()) {
        const btn = document.getElementById('btn-start-round');
        btn.disabled = false;
        btn.innerText = `Sang Buy Phase Round ${m.round}`;
    }
};

// 3. MUA SẮM THÔNG MINH ĐẦU HIỆP: TÔN TRỌNG SÚNG ĐÃ SAVE, TRỪ TIỀN KỸ NĂNG ($200-$600), MUA GIÁP & ĐỒNG ĐỘI MUA HỘ (DROP)!
startBuyPhaseFM27 = function() {
    const m = state.match;

    // Reset toàn bộ tiền & súng ở Hiệp 1, Hiệp 13 (Đổi bên Half-time = $800) và Hiệp 25+ (Overtime = $5,000)
    if (m.round === 1 || m.round === 13) {
        if (m.round === 13) {
            m.ourSide = m.ourSide === "ATTACKER" ? "DEFENDER" : "ATTACKER";
            addLog(`🔄 <strong>HALF-TIME (${m.scoreUs}-${m.scoreThem}) — ĐỔI BÊN SANG ${m.ourSide}!</strong> Toàn bộ Súng, Giáp & Tiền reset về <strong>$800 Creds</strong>.`, 'log-sys');
        }
        m.lossStreakUs = 0; m.lossStreakThem = 0;
        [...m.playersState, ...m.oppPlayersState].forEach(p => {
            p.creds = 800; p.weapon = "Classic"; p.armor = 0; p.keptWeaponFromPrev = false;
        });
        m.oppCredsAvg = 800;
    } else if (m.round >= 25) {
        [...m.playersState, ...m.oppPlayersState].forEach(p => {
            p.creds = 5000; p.weapon = "Classic"; p.armor = 0; p.keptWeaponFromPrev = false;
        });
        m.oppCredsAvg = 5000;
    }

    // Lưu snapshot đầu Buy Phase cho từng tuyển thủ để có thể Bán lại (Sell / Refund 100%) như cửa hàng thật trong game!
    m.playersState.forEach(p => {
        p.alive = true; p.hp = 100;
        p.fireCooldown = 0; p.retreatTimer = 0; p.flashedTimer = 0; p.customPinned = false; p.customPreAim = false;
        p._startRoundCreds = p.creds;
        p._startRoundWeapon = p.keptWeaponFromPrev ? p.weapon : "Classic";
        p._startRoundArmor = p.keptWeaponFromPrev ? p.armor : 0;
    });
    m.oppPlayersState.forEach(p => {
        p.alive = true; p.hp = 100;
        p.fireCooldown = 0; p.retreatTimer = 0; p.flashedTimer = 0; p.isSpotted = false;
        if (!p.keptWeaponFromPrev) { p.weapon = "Classic"; p.armor = 0; }
    });

    m.killfeedList = []; m.activeUtilities = []; m.activeTracers = []; m.soundRipples = []; m.utilityArcs = []; m.deadMarkers = []; m.enemyGhosts = {}; m.droppedWeapons = [];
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

    const nextMinAvg = Math.round(m.playersState.reduce((a, p) => a + calcNextRoundMinCreds(p.creds, m.lossStreakUs), 0) / 5);
    setAssManAdvice(`💰 Kinh tế R${m.round}: Chuỗi thua hiện tại (${m.lossStreakUs}) • Tiền tối thiểu hiệp sau TB: ¤${nextMinAvg.toLocaleString()}. Ai thiếu tiền có thể bấm [🤝 Xin Súng]!`);
};

// Thuật toán Mua sắm IGL chuẩn Esports: Hoàn trả 100% trong Buy Phase, giữ súng Save, trừ tiền Kỹ năng + Giáp + Tự động Drop súng cho Duelist!
autoEquipTeamWeapons = function(m) {
    const policy = document.getElementById('select-buy').value;

    // Bước 1: Hoàn lại đúng trạng thái đầu Buy Phase trước khi tính toán mua mới
    m.playersState.forEach(p => {
        p.creds = p._startRoundCreds ?? p.creds;
        p.weapon = p._startRoundWeapon ?? "Classic";
        p.armor = p._startRoundArmor ?? 0;
        p._utilSpent = 0;
    });

    const avgTeamCreds = m.playersState.reduce((a, p) => a + p.creds, 0) / 5;
    const isPistol = (m.round === 1 || m.round === 13);
    // Quyết định của IGL khi để chế độ "Tự động": Nếu cả đội trung bình >= $3,800 (hoặc có người đã giữ sẵn Rifle) -> Full Buy; Nếu hiệp 2 sau khi thắng Pistol -> Bonus/Anti-Eco Buy; Còn lại nếu thiếu tiền thì Half-Buy sao cho hiệp sau Min >= $3,900!
    let teamDecision = policy;
    if (policy === 'auto') {
        if (isPistol) teamDecision = 'pistol';
        else if (avgTeamCreds >= 3850 || m.scoreThem === 12 || m.round === 12 || m.round === 24) teamDecision = 'full';
        else if (m.round === 2 && m.scoreUs === 1) teamDecision = 'anti_eco';
        else {
            const canHalfAndFullNext = m.playersState.filter(p => calcNextRoundMinCreds(p.creds - 1800, m.lossStreakUs) >= 3900).length >= 3;
            teamDecision = canHalfAndFullNext ? 'half' : 'eco';
        }
    }

    m.playersState.forEach((ps, idx) => {
        const curTier = getWeaponInfo(ps.weapon).tier;

        if (isPistol || teamDecision === 'pistol') {
            // Pistol Round ($800): Duelist mua Ghost ($500) + 1 Kỹ năng ($200) hoặc Reyna/Jett mua Sheriff ($800); Support mua Classic + Giáp nhẹ ($400) + Full Kỹ năng ($400)!
            if (ps.tacticalDuty === "ENTRY") {
                ps.weapon = "Ghost"; ps.creds -= 500;
                ps._utilSpent = Math.min(ps.creds, 200); ps.creds -= ps._utilSpent;
            } else if (idx === 1 && ps.aim >= 93) {
                ps.weapon = "Sheriff"; ps.creds -= 800;
            } else {
                ps.weapon = "Classic"; ps.armor = 25; ps.creds -= 400;
                ps._utilSpent = Math.min(ps.creds, 350); ps.creds -= ps._utilSpent;
            }
            return;
        }

        if (teamDecision === 'eco') {
            // Full Eco: Giữ nguyên súng đang có, chỉ mua thêm 1-2 kỹ năng rẻ nếu dư tiền sao cho hiệp sau chắc chắn >= $3,900
            if (curTier === 0 && calcNextRoundMinCreds(ps.creds - 500, m.lossStreakUs) >= 4100) {
                ps.weapon = "Ghost"; ps.creds -= 500;
            }
            return;
        }

        if (teamDecision === 'half' || teamDecision === 'anti_eco') {
            // Mua nửa tiền (Half-Buy) hoặc Anti-Eco R2: Mua giáp trước, nếu chưa có súng tốt thì lên Spectre / Bulldog / Sheriff nhưng giữ tiền hiệp sau >= $3,900
            if (ps.armor < 25 && ps.creds >= 400) { ps.armor = 25; ps.creds -= 400; }
            const utilCost = Math.min(ps.creds, 300); ps.creds -= utilCost; ps._utilSpent = utilCost;

            if (curTier < 3) {
                if (teamDecision === 'anti_eco' && ps.creds >= 2050) { ps.weapon = "Bulldog"; ps.creds -= 2050; }
                else if (ps.creds >= 1600 && (teamDecision === 'anti_eco' || calcNextRoundMinCreds(ps.creds - 1600, m.lossStreakUs) >= 3700)) {
                    ps.weapon = "Spectre"; ps.creds -= 1600;
                } else if (curTier < 2 && ps.creds >= 800) {
                    ps.weapon = "Sheriff"; ps.creds -= 800;
                }
            }
            return;
        }

        // FULL BUY hoặc FORCE BUY:
        // 1. Ưu tiên nếu đã giữ sẵn Vandal/Phantom/Operator từ hiệp trước (Carryover) -> KHÔNG TỐN $2,900 MUA LẠI SÚNG, chỉ mua bù Giáp Nặng ($1,000) nếu giáp mẻ < 35 và mua đầy Kỹ năng ($400)!
        if (curTier >= 5) {
            if (ps.armor < 35 && ps.creds >= 1000) { ps.armor = 50; ps.creds -= 1000; }
            else if (ps.armor < 25 && ps.creds >= 400) { ps.armor = 25; ps.creds -= 400; }
            const uCost = Math.min(ps.creds, 400); ps.creds -= uCost; ps._utilSpent = uCost;
            return;
        }

        // 2. Nếu chưa có súng hạng nặng: Mua Vandal/Phantom ($2,900) hoặc Operator ($4,700) + Giáp 50 ($1,000) + Kỹ năng ($300-$500)
        if (idx === 0 && ps.creds >= 6000 && m.ourSide === "DEFENDER") {
            ps.weapon = "Operator"; ps.creds -= 4700;
            ps.armor = 50; ps.creds -= 1000;
        } else if (ps.creds >= 3900) {
            ps.weapon = idx % 2 === 0 ? "Vandal" : "Phantom"; ps.creds -= 2900;
            ps.armor = 50; ps.creds -= 1000;
        } else if (ps.creds >= 3300) {
            // Đủ Vandal + Giáp nhẹ 25 ($2,900 + $400 = $3,300 - bài mua cực kỳ phổ biến của Pro VCT!)
            ps.weapon = idx % 2 === 0 ? "Vandal" : "Phantom"; ps.creds -= 2900;
            ps.armor = 25; ps.creds -= 400;
        } else if (ps.creds >= 2450) {
            ps.weapon = ps.creds >= 2650 ? "Guardian" : "Bulldog";
            ps.creds -= getWeaponInfo(ps.weapon).cost;
            if (ps.creds >= 400) { ps.armor = 25; ps.creds -= 400; }
        } else if (ps.creds >= 2000) {
            ps.weapon = "Spectre"; ps.creds -= 1600;
            ps.armor = 25; ps.creds -= 400;
        } else if (ps.creds >= 800) {
            ps.weapon = "Sheriff"; ps.creds -= 800;
        }

        const utilSpend = Math.min(ps.creds, 350);
        ps.creds -= utilSpend;
        ps._utilSpent = utilSpend;
    });

    // Bước 3: Tự động Mua Hộ (IGL Auto Weapon Drop) nếu đang Full Buy mà có người thiếu tiền phải cầm súng lục/SMG, trong khi đồng đội còn dư >= $2,900!
    if (teamDecision === 'full') {
        m.playersState.forEach((needy, nIdx) => {
            if (getWeaponInfo(needy.weapon).tier < 5) {
                const richDonor = m.playersState.find((d, dIdx) => dIdx !== nIdx && d.creds >= 2900);
                if (richDonor) {
                    // Hoàn lại khẩu súng tạm mà người nghèo vừa tự mua trước khi nhận Vandal drop!
                    if (!needy.keptWeaponFromPrev) needy.creds += getWeaponInfo(needy.weapon).cost;
                    richDonor.creds -= 2900;
                    needy.weapon = "Vandal";
                    needy._droppedBy = richDonor.ign;
                    // Giờ người nghèo đã rảnh tiền tự mua Giáp 50!
                    if (needy.armor < 50 && needy.creds >= 1000) { needy.armor = 50; needy.creds -= 1000; }
                    else if (needy.armor < 25 && needy.creds >= 400) { needy.armor = 25; needy.creds -= 400; }
                }
            }
        });
    }
};

// Mua súng cho đội Máy cũng tuân thủ đúng tiền cá nhân từng tuyển thủ Máy (không còn đồng phục 5 khẩu y hệt nhau phi lý!)
const _econOrigLaunchAction = launchActionFM27;
launchActionFM27 = function() {
    const m = state.match;
    const isPistol = (m.round === 1 || m.round === 13);

    // Pre-compute kinh tế thực cho từng người bên đội Máy trước khi gọi hàm gốc
    const savedOppLoadouts = m.oppPlayersState.map((op, idx) => {
        const curTier = getWeaponInfo(op.weapon).tier;
        if (isPistol) {
            const w = idx === 0 ? "Sheriff" : "Ghost";
            const c = w === "Sheriff" ? 800 : 500;
            return { weapon: w, armor: op.creds - c >= 350 ? 25 : 0, creds: Math.max(0, op.creds - c - (op.creds - c >= 350 ? 350 : 0)) };
        }
        if (curTier >= 5) {
            // Máy sống sót giữ nguyên súng, chỉ mua bù giáp
            const needArm = op.armor < 35 && op.creds >= 1000;
            return { weapon: op.weapon, armor: needArm ? 50 : op.armor, creds: Math.max(0, op.creds - (needArm ? 1000 : 0) - Math.min(300, op.creds)) };
        }
        if (op.creds >= 3900) {
            const useOp = idx === 0 && op.creds >= 5700 && m.ourSide === "ATTACKER";
            const gun = useOp ? "Operator" : (idx % 2 === 0 ? "Vandal" : "Phantom");
            const cost = (useOp ? 4700 : 2900) + 1000;
            return { weapon: gun, armor: 50, creds: Math.max(0, op.creds - cost - Math.min(300, op.creds - cost)) };
        }
        if (op.creds >= 3300) {
            return { weapon: "Vandal", armor: 25, creds: op.creds - 3300 };
        }
        if (op.creds >= 2000 && (m.scoreUs >= 11 || m.oppCredsAvg >= 2600)) {
            return { weapon: "Spectre", armor: 25, creds: op.creds - 2000 };
        }
        if (op.creds >= 1400) {
            return { weapon: "Sheriff", armor: 0, creds: op.creds - 800 };
        }
        return { weapon: op.weapon || "Classic", armor: op.armor || 0, creds: op.creds };
    });

    _econOrigLaunchAction();

    // Khôi phục đúng túi tiền & súng phân hóa thực tế của 5 tuyển thủ Máy
    m.oppPlayersState.forEach((op, idx) => {
        op.weapon = savedOppLoadouts[idx].weapon;
        op.armor = savedOppLoadouts[idx].armor;
        op.creds = savedOppLoadouts[idx].creds;
        op.keptWeaponFromPrev = false;
    });
    m.playersState.forEach(p => { p.keptWeaponFromPrev = false; p._droppedBy = null; });
    m.oppCredsAvg = Math.round(m.oppPlayersState.reduce((a, b) => a + b.creds, 0) / 5);
    renderFM27SidePanels();
};

// Cho phép HLV tự bấm đổi súng lẻ (Hoàn trả 100% giá súng vừa mua trong Buy Phase, nhưng súng nhặt/giữ từ hiệp trước thì không bán lấy tiền được - chuẩn luật VALORANT!)
changeIndividualWeapon = function(idx, wName) {
    const m = state?.match;
    if (!m || m.phase !== "BUY") return;
    const p = m.playersState[idx];
    const targetInfo = getWeaponInfo(wName);
    const curInfo = getWeaponInfo(p.weapon);

    // Nếu khẩu súng hiện tại là mới mua trong Buy Phase này (khác với khẩu mang sang từ hiệp trước) -> được Refund 100% tiền!
    const refundable = (p.weapon !== p._startRoundWeapon && !p._droppedBy) ? curInfo.cost : 0;
    const availablePool = p.creds + refundable;

    if (wName === p._startRoundWeapon) {
        p.creds = availablePool;
        p.weapon = wName;
        renderFM27SidePanels();
        return;
    }

    if (availablePool < targetInfo.cost) {
        return alert(`${p.ign} chỉ có ¤${availablePool.toLocaleString()} (Súng giữ từ hiệp trước không thể bán lấy tiền), không đủ mua ${wName} ($${targetInfo.cost.toLocaleString()})! Hãy bấm nút [🤝 Xin Súng] nếu có đồng đội giàu!`);
    }
    p.creds = availablePool - targetInfo.cost;
    p.weapon = targetInfo.name;
    p._droppedBy = null;
    renderFM27SidePanels();
};

// Nút [🤝 Xin Súng (Request Drop)]: Đồng đội giàu nhất tự bỏ $2,900 mua Vandal ném sang cho tuyển thủ này!
function requestTeammateWeaponDrop(receiverIdx, event) {
    if (event) event.stopPropagation();
    const m = state?.match;
    if (!m || m.phase !== "BUY") return;
    const receiver = m.playersState[receiverIdx];

    // Tìm đồng đội nhiều tiền nhất còn dư >= $2,900
    const donors = m.playersState
        .map((p, i) => ({ p, i }))
        .filter(x => x.i !== receiverIdx && x.p.creds >= 2900)
        .sort((a, b) => b.p.creds - a.p.creds);

    if (donors.length === 0) {
        return alert("Không có đồng đội nào đang dư từ ¤2,900 trở lên để mua hộ Vandal!");
    }

    const donor = donors[0].p;
    // Hoàn lại tiền khẩu súng rẻ mà người xin vừa tự mua (nếu không phải súng Save từ hiệp trước)
    if (receiver.weapon !== receiver._startRoundWeapon && !receiver._droppedBy) {
        receiver.creds += getWeaponInfo(receiver.weapon).cost;
    }

    donor.creds -= 2900;
    receiver.weapon = "Vandal";
    receiver._droppedBy = donor.ign;

    // Dùng tiền vừa tiết kiệm được tự đắp thêm Giáp nếu thiếu
    if (receiver.armor < 50 && receiver.creds >= 1000) { receiver.armor = 50; receiver.creds -= 1000; }
    else if (receiver.armor < 25 && receiver.creds >= 400) { receiver.armor = 25; receiver.creds -= 400; }

    addLog(`🤝 <strong>TEAMWORK DROP:</strong> <strong>${donor.ign}</strong> bỏ $2,900 mua hộ khẩu <strong>Vandal</strong> ném cho <strong>${receiver.ign}</strong>!`, 'log-sys');
    renderFM27SidePanels();
}

// 4. HIỂN THỊ DÒNG THÔNG TIN DÒNG TIỀN (`Next Min`, `SAVED GUN`, NÚT `🤝 XIN SÚNG`) NGAY TRÊN TỪNG THẺ TUYỂN THỦ!
const _econOrigRenderPanels = renderFM27SidePanels;
renderFM27SidePanels = function() {
    _econOrigRenderPanels();
    const m = state?.match;
    if (!m) return;

    const avgCreds = Math.round(m.playersState.reduce((a, b) => a + b.creds, 0) / 5);
    const lossNext = 1900 + Math.min(2, m.lossStreakUs) * 500;
    const hdrCreds = document.getElementById('ui-our-creds');
    if (hdrCreds) {
        hdrCreds.innerText = `TB: ¤${avgCreds.toLocaleString()} | Thua nhận: +¤${lossNext.toLocaleString()}`;
    }

    const cards = document.querySelectorAll('#fm-our-player-cards .vct-hp-card');
    const someoneCanDrop = m.phase === "BUY" && m.playersState.some(d => d.creds >= 2900);

    m.playersState.forEach((p, idx) => {
        const card = cards[idx];
        if (!card) return;

        let econBar = card.querySelector('.econ-sub-bar');
        if (!econBar) {
            econBar = document.createElement('div');
            econBar.className = 'econ-sub-bar';
            card.appendChild(econBar);
        }

        const nextMin = calcNextRoundMinCreds(p.creds, m.lossStreakUs);
        const savedBadge = (m.phase === "BUY" && p.keptWeaponFromPrev && getWeaponInfo(p._startRoundWeapon).tier >= 3)
            ? `<span class="econ-saved-tag">🛡️ GIỮ ${p._startRoundWeapon.toUpperCase()}</span>`
            : (p._droppedBy ? `<span class="econ-saved-tag" style="color:var(--val-cyan);">🤝 DROP TỪ ${p._droppedBy.toUpperCase()}</span>` : '');

        const needDropBtn = (m.phase === "BUY" && getWeaponInfo(p.weapon).tier < 5 && someoneCanDrop && p.creds < 2900)
            ? `<button class="btn-drop-gun" onclick="requestTeammateWeaponDrop(${idx}, event)" title="Nhờ đồng đội dư tiền mua hộ Vandal ($2,900)">🤝 Xin Súng</button>`
            : '';

        econBar.innerHTML = `
            <span>Min hiệp sau: <strong style="color:${nextMin >= 3900 ? 'var(--val-teal)' : '#dce4ec'};">¤${nextMin.toLocaleString()}</strong></span>
            <div style="display:flex; align-items:center; gap:5px;">${savedBadge}${needDropBtn}</div>
        `;
    });
};
// =========================================================================
// 16. MODULE CHIỀU SÂU CHIẾN THUẬT (HƯỚNG 2: BẪY SENTINEL | HƯỚNG 3: SỔ TAY PLAYBOOK | HƯỚNG 5: TÂM LÝ & AI ANTI-STRAT)
// =========================================================================

const PLAYBOOK_STORAGE_KEY = 'vct_fm27_custom_playbook_v1';
let savedPlaybooks = {};
try {
    savedPlaybooks = JSON.parse(localStorage.getItem(PLAYBOOK_STORAGE_KEY)) || {};
} catch (e) { savedPlaybooks = {}; }

const ADV_TACTICS = {
    trapPlacementMode: false,
    maxTrapsPerRound: 2,
    recordingSlot: null, // 'F1' | 'F2' | 'F3'
    recordStep: 0,       // 0: Smoke 1, 1: Smoke 2, 2: Flash, 3: Entry Target
    tempPlay: null
};

const SENTINEL_TRAP_INFO = {
    "Cypher":   { name: "Trapwire", color: "#00f0ff", radius: 0.042 },
    "Killjoy":  { name: "Alarmbot + Nanoswarm", color: "#e5b84b", radius: 0.045 },
    "Chamber":  { name: "Trademark", color: "#ff9f43", radius: 0.044 },
    "Vyse":     { name: "Shear + Razorvine", color: "#a55eea", radius: 0.043 },
    "Deadlock": { name: "Sonic Sensor", color: "#74b9ff", radius: 0.046 },
    "Veto":     { name: "Interceptor Mine", color: "#00e5b0", radius: 0.044 },
    "Sage":     { name: "Slow Trap Zone", color: "#81ecec", radius: 0.042 }
};

function savePlaybooksToDisk() {
    localStorage.setItem(PLAYBOOK_STORAGE_KEY, JSON.stringify(savedPlaybooks));
}

function getMapPlaybook(mapName) {
    const key = (mapName || "Ascent").toLowerCase();
    if (!savedPlaybooks[key]) {
        const g = getMapGraph(mapName);
        const sA = g.nodes[g.sites["Site A"]] || { x: 0.74, y: 0.28 };
        const sB = g.nodes[g.sites["Site B"]] || { x: 0.26, y: 0.28 };
        const mid = g.nodes[Object.keys(g.nodes).find(k => g.nodes[k].label.toLowerCase().includes("mid"))] || { x: 0.50, y: 0.45 };
        // Khởi tạo sẵn 3 bài tủ mẫu chuẩn Meta nếu HLV chưa tự vẽ bài riêng
        savedPlaybooks[key] = {
            F1: {
                title: "A-Exec Chéo Khói",
                smoke1: { x: Math.max(0.08, sA.x - 0.042), y: Math.max(0.08, sA.y - 0.035) },
                smoke2: { x: Math.min(0.92, sA.x + 0.040), y: Math.max(0.08, sA.y - 0.025) },
                flash:  { x: sA.x, y: Math.min(0.90, sA.y + 0.035) },
                entry:  { x: sA.x, y: sA.y }
            },
            F2: {
                title: "B-Split Phối Hợp",
                smoke1: { x: Math.max(0.08, sB.x - 0.038), y: Math.max(0.08, sB.y - 0.032) },
                smoke2: { x: Math.min(0.92, sB.x + 0.042), y: Math.max(0.08, sB.y - 0.028) },
                flash:  { x: sB.x, y: Math.min(0.90, sB.y + 0.032) },
                entry:  { x: sB.x, y: sB.y }
            },
            F3: {
                title: "Kiểm Soát Mid Đột Kích",
                smoke1: { x: mid.x - 0.03, y: Math.max(0.12, mid.y - 0.07) },
                smoke2: { x: mid.x + 0.03, y: Math.max(0.12, mid.y - 0.07) },
                flash:  { x: mid.x, y: mid.y - 0.02 },
                entry:  { x: mid.x, y: Math.max(0.14, mid.y - 0.04) }
            }
        };
    }
    return savedPlaybooks[key];
}

// 1. TIÊM GIAO DIỆN NÚT ĐẶT BẪY SENTINEL (HƯỚNG 2) & SỔ TAY BÀI ĐÁNH TỦ F1-F2-F3 (HƯỚNG 3)
function injectAdvancedTacticalControls() {
    // Nút Đặt Bẫy Sentinel trên thanh công cụ Sa bàn
    const viewTools = document.querySelector('.fm-view-tools');
    if (viewTools && !document.getElementById('btn-place-trap')) {
        const trapBtn = document.createElement('button');
        trapBtn.id = 'btn-place-trap';
        trapBtn.className = 'speed-btn';
        trapBtn.onclick = () => toggleTrapPlacementMode(trapBtn);
        trapBtn.innerHTML = '🪤 Đặt Bẫy (2)';
        trapBtn.title = 'Click để tự đặt Dây bẫy Sentinel trên Sa bàn trong Buy Phase';
        viewTools.insertBefore(trapBtn, viewTools.firstChild);
    }

    // Ngăn kéo Sổ tay Bài đánh tủ (Custom Playbook F1 / F2 / F3) bên dưới bảng điều khiển HLV
    const leftDeskPanel = document.querySelector('.fm-bottom-desk .fm-panel');
    if (leftDeskPanel && !document.getElementById('fm-playbook-drawer')) {
        const drawer = document.createElement('div');
        drawer.id = 'fm-playbook-drawer';
        drawer.className = 'playbook-drawer';
        drawer.innerHTML = `
            <div class="playbook-header">
                <span>📒 SỔ TAY BÀI ĐÁNH TỦ (SET PLAYS • PHÍM TẮT F1 / F2 / F3)</span>
                <span id="pb-record-hint" style="color:var(--val-gold); font-weight:700;">Bấm [Sửa] trong Buy Phase để tự chấm Lineup lên Sa bàn</span>
            </div>
            <div class="playbook-slots-row" id="playbook-slots-container"></div>
        `;
        leftDeskPanel.appendChild(drawer);
    }
    renderPlaybookSlotsUI();
}

function renderPlaybookSlotsUI() {
    const container = document.getElementById('playbook-slots-container');
    const m = state?.match;
    if (!container || !m) return;

    const pb = getMapPlaybook(m.pickedMap);
    container.innerHTML = ['F1', 'F2', 'F3'].map(slot => {
        const item = pb[slot];
        const isRec = ADV_TACTICS.recordingSlot === slot;
        return `
            <div class="pb-slot-btn ${item ? 'has-play' : ''} ${isRec ? 'recording' : ''}" onclick="executeCustomSetPlay('${slot}')">
                <div style="display:flex; justify-content:space-between; align-items:center;">
                    <strong style="color:var(--val-cyan);">[${slot}] ${item ? item.title : 'Trống'}</strong>
                    <span style="font-size:0.62rem; color:var(--val-gold); text-decoration:underline;" onclick="startRecordingSetPlay('${slot}', event)" title="Chấm vị trí 2 Smoke + 1 Flash + 1 Đích Entry mới trên Sa bàn">
                        ${isRec ? 'Đang chấm...' : '✏️ Sửa'}
                    </span>
                </div>
                <small>${isRec ? getRecordStepText() : 'Click hoặc nhấn ' + slot + ' để tung bài'}</small>
            </div>
        `;
    }).join('');

    // Cập nhật số lượng Bẫy Sentinel còn lại trên nút
    const trapBtn = document.getElementById('btn-place-trap');
    if (trapBtn && m.traps) {
        const ourSentinel = getOurAliveSentinel(m);
        const placedUs = m.traps.filter(t => t.isUs && !t.destroyed).length;
        const left = ourSentinel ? Math.max(0, ADV_TACTICS.maxTrapsPerRound - placedUs) : 0;
        trapBtn.innerHTML = ourSentinel ? `🪤 Đặt Bẫy ${ourSentinel.agent} (${left})` : `🪤 Không có Sentinel`;
        trapBtn.disabled = !ourSentinel || m.phase !== "BUY";
    }
}

function getRecordStepText() {
    const steps = ["1/4: Click điểm rơi SMOKE 1", "2/4: Click điểm rơi SMOKE 2", "3/4: Click điểm nổ FLASH", "4/4: Click đích ENTRY ập vào"];
    return steps[ADV_TACTICS.recordStep] || "";
}

function getOurAliveSentinel(m) {
    return m.playersState.find(p => p.alive && (p.role === "Sentinel" || SENTINEL_TRAP_INFO[p.agent]));
}

// 2. XỬ LÝ CLICK TRÊN SA BÀN ĐỂ ĐẶT BẪY SENTINEL (HƯỚNG 2) HOẶC CHẤM LINEUP PLAYBOOK (HƯỚNG 3)
function bindTrapAndPlaybookCanvasClicks() {
    const mapCvs = document.getElementById('tactical-map-canvas');
    if (!mapCvs || mapCvs._advClickBound) return;
    mapCvs._advClickBound = true;

    mapCvs.addEventListener('click', (e) => {
        const m = state?.match;
        if (!m || coachPenActive) return;

        const rect = mapCvs.getBoundingClientRect();
        const nx = Math.max(0.06, Math.min(0.94, (e.clientX - rect.left) / rect.width));
        const ny = Math.max(0.06, Math.min(0.94, (e.clientY - rect.top) / rect.height));

        // CHẾ ĐỘ A: ĐANG GHI TỌA ĐỘ LINEUP VÀO SỔ TAY PLAYBOOK (F1/F2/F3)
        if (ADV_TACTICS.recordingSlot) {
            const tp = ADV_TACTICS.tempPlay;
            if (ADV_TACTICS.recordStep === 0) { tp.smoke1 = { x: nx, y: ny }; ADV_TACTICS.recordStep = 1; }
            else if (ADV_TACTICS.recordStep === 1) { tp.smoke2 = { x: nx, y: ny }; ADV_TACTICS.recordStep = 2; }
            else if (ADV_TACTICS.recordStep === 2) { tp.flash = { x: nx, y: ny }; ADV_TACTICS.recordStep = 3; }
            else if (ADV_TACTICS.recordStep === 3) {
                tp.entry = { x: nx, y: ny };
                const pb = getMapPlaybook(m.pickedMap);
                const customName = prompt(`Đặt tên cho bài đánh tủ [${ADV_TACTICS.recordingSlot}] trên ${m.pickedMap}:`, pb[ADV_TACTICS.recordingSlot]?.title || `Bài Tủ ${ADV_TACTICS.recordingSlot}`);
                tp.title = (customName && customName.trim()) ? customName.trim().slice(0, 20) : `Bài Tủ ${ADV_TACTICS.recordingSlot}`;
                pb[ADV_TACTICS.recordingSlot] = tp;
                savePlaybooksToDisk();

                const doneSlot = ADV_TACTICS.recordingSlot;
                ADV_TACTICS.recordingSlot = null;
                ADV_TACTICS.tempPlay = null;
                document.getElementById('pb-record-hint').innerText = `✅ Đã lưu bài [${doneSlot}]! Nhấn phím ${doneSlot} trong trận để tung Lineup.`;
                setAssManAdvice(`📒 Đã lưu bài đánh "${tp.title}" vào phím [${doneSlot}]. Khi vào hiệp chỉ cần bấm ${doneSlot} để cả đội thực thi!`);
            }
            if (ADV_TACTICS.recordingSlot) {
                document.getElementById('pb-record-hint').innerText = `📍 Đang ghi [${ADV_TACTICS.recordingSlot}] — ${getRecordStepText()}`;
            }
            renderPlaybookSlotsUI();
            return;
        }

        // CHẾ ĐỘ B: ĐANG ĐẶT DÂY BẪY SENTINEL TRONG BUY PHASE
        if (ADV_TACTICS.trapPlacementMode && m.phase === "BUY") {
            const sentinel = getOurAliveSentinel(m);
            if (!sentinel) {
                ADV_TACTICS.trapPlacementMode = false;
                return;
            }
            if (!m.traps) m.traps = [];
            // Rào chắn Buy Phase: Chỉ được đặt bẫy ở phần sân phe mình kiểm soát trước khi hạ rào
            const validY = m.ourSide === "ATTACKER" ? Math.max(0.50, ny) : Math.min(0.54, ny);

            const myTraps = m.traps.filter(t => t.isUs);
            if (myTraps.length >= ADV_TACTICS.maxTrapsPerRound) {
                // Xóa bẫy cũ nhất để đặt lại vị trí mới
                const firstIdx = m.traps.findIndex(t => t.isUs);
                if (firstIdx !== -1) m.traps.splice(firstIdx, 1);
            }

            const info = SENTINEL_TRAP_INFO[sentinel.agent] || SENTINEL_TRAP_INFO["Cypher"];
            m.traps.push({
                isUs: true,
                ownerIgn: sentinel.ign,
                agent: sentinel.agent,
                trapName: info.name,
                color: info.color,
                radius: info.radius,
                x: nx,
                y: validY,
                triggered: false,
                destroyed: false
            });

            setAssManAdvice(`🪤 ${sentinel.ign} đã gài ${info.name} trên hành lang! Kẻ địch đi Lurk dẫm vào sẽ bị trói 1.6s & lộ sáng trên bản đồ.`);
            renderPlaybookSlotsUI();
        }
    });
}

function toggleTrapPlacementMode(btn) {
    const m = state?.match;
    if (!m || m.phase !== "BUY") return;
    ADV_TACTICS.recordingSlot = null;
    ADV_TACTICS.trapPlacementMode = !ADV_TACTICS.trapPlacementMode;
    btn.classList.toggle('trap-mode-active', ADV_TACTICS.trapPlacementMode);
    if (ADV_TACTICS.trapPlacementMode) {
        setAssManAdvice(`🪤 CHẾ ĐỘ ĐẶT BẪY: Click chuột trái lên cửa hành lang / đường Mid trong phần sân của bạn để gài tối đa 2 Bẫy Sentinel!`);
    }
}

function startRecordingSetPlay(slot, event) {
    if (event) event.stopPropagation();
    const m = state?.match;
    if (!m) return;
    ADV_TACTICS.trapPlacementMode = false;
    document.getElementById('btn-place-trap')?.classList.remove('trap-mode-active');

    if (ADV_TACTICS.recordingSlot === slot) {
        ADV_TACTICS.recordingSlot = null;
        ADV_TACTICS.tempPlay = null;
        document.getElementById('pb-record-hint').innerText = 'Đã hủy chế độ ghi bài.';
    } else {
        ADV_TACTICS.recordingSlot = slot;
        ADV_TACTICS.recordStep = 0;
        ADV_TACTICS.tempPlay = { title: `Bài ${slot}`, smoke1: null, smoke2: null, flash: null, entry: null };
        document.getElementById('pb-record-hint').innerText = `📍 Đang ghi [${slot}] — ${getRecordStepText()}`;
        setAssManAdvice(`📒 Đang thiết kế bài tủ [${slot}]: Hãy click lần lượt 4 điểm trên Sa bàn (Smoke 1 -> Smoke 2 -> Pop-Flash -> Đích Entry)!`);
    }
    renderPlaybookSlotsUI();
}

// Thực thi Bài Đánh Tủ F1/F2/F3 ngay trong trận (Hướng 3)!
function executeCustomSetPlay(slot) {
    const m = state?.match;
    if (!m || ADV_TACTICS.recordingSlot) return;
    if (m.phase !== "ACTION" && m.phase !== "POSTPLANT") {
        setAssManAdvice(`📒 Bài đánh [${slot}] đã sẵn sàng! Hãy đợi Hạ Rào vào hiệp rồi nhấn phím ${slot} để tung bài.`);
        return;
    }
    if (m._setPlayUsedThisRound) {
        setAssManAdvice(`⚠️ Đội bạn đã bung hết lượt Lineup bài tủ trong hiệp này rồi!`);
        return;
    }

    const pb = getMapPlaybook(m.pickedMap)[slot];
    if (!pb || !pb.smoke1 || !pb.entry) return;

    m._setPlayUsedThisRound = true;
    const walkable = getNavGrid(m.pickedMap);
    const graph = getMapGraph(m.pickedMap);
    const aliveUs = m.playersState.filter(p => p.alive);
    if (aliveUs.length === 0) return;

    // Tự động cập nhật Target Site gần với điểm đích Entry nhất
    let closestSite = m.targetSite, bestD = 99;
    Object.entries(graph.sites).forEach(([sName, sKey]) => {
        const nd = graph.nodes[sKey];
        const d = Math.hypot(nd.x - pb.entry.x, nd.y - pb.entry.y);
        if (d < bestD) { bestD = d; closestSite = sName; }
    });
    m.targetSite = closestSite;
    document.getElementById('stat-target').innerText = `${closestSite} (${slot})`;

    const controller = aliveUs.find(p => p.role === "Controller") || aliveUs[0];
    const initiator = aliveUs.find(p => p.role === "Initiator") || aliveUs[0];

    // 1. Ném 2 quả Smoke đúng chính xác từng milimet tọa độ HLV đã chấm!
    [pb.smoke1, pb.smoke2].forEach(sm => {
        if (!sm) return;
        m.utilityArcs.push({ x1: controller.nx, y1: controller.ny, x2: sm.x, y2: sm.y, prog: 0, col: "#00e5b0" });
        m.activeUtilities.push({ type: "SMOKE", x: sm.x, y: sm.y, r: 22, ttl: 15.5, maxTtl: 15.5, col: "rgba(0, 229, 176, 0.34)", border: "#00e5b0" });
    });

    // 2. Ném Pop-Flash & Quét Recon làm mù mọi kẻ địch nấp quanh điểm Flash HLV đã chấm!
    if (pb.flash) {
        m.utilityArcs.push({ x1: initiator.nx, y1: initiator.ny, x2: pb.flash.x, y2: pb.flash.y, prog: 0, col: "#fff799" });
        m.activeUtilities.push({ type: "FLASH", x: pb.flash.x, y: pb.flash.y, r: 36, ttl: 1.4, maxTtl: 1.4 });
        m.activeUtilities.push({ type: "RECON", x: pb.entry.x, y: pb.entry.y, r: 58, ttl: 3.0, maxTtl: 3.0 });

        m.oppPlayersState.forEach((op, eIdx) => {
            if (op.alive && Math.hypot(op.nx - pb.flash.x, op.ny - pb.flash.y) < 0.13) {
                op.flashedTimer = 2.4;
                op.isSpotted = true;
                m.enemyGhosts[eIdx] = { nx: op.nx, ny: op.ny, age: 0, code: op.agentCode };
            }
        });
    }

    // 3. Điều phối Entry, Trader & Support chạy theo đường A* ép thẳng vào điểm Entry đã chấm (Anchor vẫn giữ sườn!)
    m.execPhaseState = "ENTRY_GO";
    m.liveAdvantage += 2.8; // Thưởng cộng hưởng Set-Play chuẩn xác!

    aliveUs.forEach((p, i) => {
        if (p.tacticalDuty === "ANCHOR") {
            p.behaviorTag = "WATCH FLANK";
            return;
        }
        const spreadX = Math.max(0.06, Math.min(0.94, pb.entry.x + Math.cos(i * 1.6) * 0.016));
        const spreadY = Math.max(0.06, Math.min(0.94, pb.entry.y + Math.sin(i * 1.6) * 0.016));
        p.waypoints = findAStarWaypoints(walkable, p.nx, p.ny, spreadX, spreadY);
        p.behaviorTag = `📒 ${slot} EXEC`;
    });

    playBeepSFX(true);
    addLog(`<span class="log-time">[${formatTime(m.clockSec)}]</span> 📒 <strong>SET PLAY [${slot}]: "${pb.title}"!</strong> Lineup Smoke & Pop-Flash rơi chuẩn từng centimet mở đường đánh vào <strong>${m.targetSite}</strong>!`, 'log-sys');
    setAssManAdvice(`📒 Đang thực thi bài tủ [${slot}] "${pb.title}"! Entry và Trader đang tràn vào điểm nổ Flash!`);
    updateTelemetryUI(m);
    renderFM27SidePanels();
}

// Hỗ trợ bấm phím tắt F1 / F2 / F3 trực tiếp trên bàn phím!
window.addEventListener('keydown', (e) => {
    if (['F1', 'F2', 'F3'].includes(e.key) && document.getElementById('tab-match')?.classList.contains('active')) {
        if (document.getElementById('sim-section')?.style.display !== 'none') {
            e.preventDefault();
            executeCustomSetPlay(e.key);
        }
    }
});

// =========================================================================
// 3. HƯỚNG 5: HỆ THỐNG TÂM LÝ THỰC CHIẾN (CONFIDENCE / TILT) & AI BẮT BÀI STACK SITE
// =========================================================================
function ensurePsychAndTrapState(m) {
    if (!m) return;
    if (!m.traps) m.traps = [];
    if (!m.ourAttackSiteHistory) m.ourAttackSiteHistory = [];

    [...m.playersState, ...m.oppPlayersState].forEach(p => {
        if (typeof p.confidence !== 'number') p.confidence = 50; // 0..100 (Mặc định 50: Điềm tĩnh)
        if (typeof p.noKillRoundStreak !== 'number') p.noKillRoundStreak = 0;
        if (typeof p.trappedTimer !== 'number') p.trappedTimer = 0;
    });
}

function getPlayerMentalStatus(p) {
    if ((p.confidence ?? 50) >= 74) return { code: "HOT", label: "🔥 NÓNG TAY", cls: "mental-hot", aimMod: +4.5 };
    if ((p.confidence ?? 50) <= 28) return { code: "TILT", label: "😰 TÂM LÝ", cls: "mental-tilt", aimMod: -5.0 };
    return { code: "CALM", label: "😎 Ổn định", cls: "mental-calm", aimMod: 0 };
}

// Đầu mỗi Buy Phase: Tự động rải Bẫy Sentinel cho Máy (và đặt giúp cho bạn nếu bạn quên đặt), đồng thời AI phân tích bắt bài Stack Site!
const _advOrigStartBuy = startBuyPhaseFM27;
startBuyPhaseFM27 = function() {
    _advOrigStartBuy();
    const m = state?.match;
    if (!m) return;

    ensurePsychAndTrapState(m);
    m.traps = [];
    m._setPlayUsedThisRound = false;
    m._aiStackedSite = null;
    ADV_TACTICS.trapPlacementMode = false;
    document.getElementById('btn-place-trap')?.classList.remove('trap-mode-active');

    const graph = getMapGraph(m.pickedMap);

    // A. Rải Bẫy Sentinel mặc định thông minh cho cả 2 bên (HLV vẫn có thể click đặt lại theo ý trong Buy Phase!)
    const autoSetupTeamTraps = (teamList, isUs) => {
        const sent = teamList.find(p => p.alive && (p.role === "Sentinel" || SENTINEL_TRAP_INFO[p.agent]));
        if (!sent) return;
        const info = SENTINEL_TRAP_INFO[sent.agent] || SENTINEL_TRAP_INFO["Cypher"];
        const teamIsDef = ((m.ourSide === "DEFENDER") === isUs);

        if (teamIsDef) {
            // Phe Phòng Thủ gài 2 bẫy ở 2 cửa Chokepoint dẫn vào Site A & Site B!
            const sKeys = Object.keys(graph.sites);
            sKeys.slice(0, 2).forEach(sName => {
                const ck = graph.chokes[sName] || graph.sites[sName];
                const pt = graph.nodes[ck];
                if (pt) {
                    m.traps.push({
                        isUs, ownerIgn: sent.ign, agent: sent.agent, trapName: info.name,
                        color: info.color, radius: info.radius,
                        x: pt.x, y: Math.min(0.51, pt.y - 0.02),
                        triggered: false, destroyed: false
                    });
                }
            });
        } else {
            // Phe Tấn Công gài 1 bẫy chống móc lốp (Anti-Flank Trapwire) ở Mid / Sườn sau lưng!
            const flankNode = Object.values(graph.nodes).find(nd => nd.y > 0.56 && Math.abs(nd.x - 0.5) < 0.22) || { x: 0.50, y: 0.64 };
            m.traps.push({
                isUs, ownerIgn: sent.ign, agent: sent.agent, trapName: info.name,
                color: info.color, radius: info.radius,
                x: flankNode.x, y: Math.max(0.54, flankNode.y),
                triggered: false, destroyed: false
            });
        }
    };

    autoSetupTeamTraps(m.playersState, true);
    autoSetupTeamTraps(m.oppPlayersState, false);

    // B. HƯỚNG 5 — AI ADAPTIVE ANTI-STRAT: Kiểm tra nếu bạn là Attacker và đã đánh lặp lại cùng 1 Site 2 hiệp liên tiếp!
    if (m.ourSide === "ATTACKER" && m.ourAttackSiteHistory.length >= 2) {
        const last1 = m.ourAttackSiteHistory[m.ourAttackSiteHistory.length - 1];
        const last2 = m.ourAttackSiteHistory[m.ourAttackSiteHistory.length - 2];
        if (last1 && last1 === last2) {
            m._aiStackedSite = last1;
            const stackedKey = graph.sites[last1];
            const chokeKey = graph.chokes[last1] || stackedKey;

            // IGL Máy âm thầm kéo 4 tuyển thủ + dồn toàn bộ Bẫy Sentinel sang Stack cứng ngay tại Site bạn hay đánh!
            m.oppPlayersState.forEach((op, idx) => {
                if (idx < 4 && graph.nodes[stackedKey]) {
                    const holdNode = (idx % 2 === 0) ? graph.nodes[stackedKey] : graph.nodes[chokeKey];
                    op.nx = holdNode.x + (idx - 1.5) * 0.015;
                    op.ny = holdNode.y - 0.01;
                    op.curNode = (idx % 2 === 0) ? stackedKey : chokeKey;
                    op.behaviorTag = "🧠 ANTI-STRAT STACK";
                }
            });

            // Cảnh báo tinh tế từ Trợ lý HLV nếu có tuyển thủ đang bị Tilt hoặc nghi ngờ địch bắt bài
            const tiltedPlayers = m.playersState.filter(p => p.confidence <= 28).map(p => p.ign);
            const tiltNote = tiltedPlayers.length > 0 ? ` ⚠️ ${tiltedPlayers.join(', ')} đang bị TÂM LÝ (Tilted) — nên gọi Timeout!` : '';
            setAssManAdvice(`🧠 TRỢ LÝ CẢNH BÁO: Ta đã đánh ${last1} 2 hiệp liên tiếp, coi chừng IGL ${m.opponent.tag} đọc bài xếp 4 người Stack cứng ở ${last1}!${tiltNote}`);
        }
    }

    injectAdvancedTacticalControls();
};

// Ghi lại Site mà người chơi đã thực tế tấn công cuối mỗi hiệp để AI học thói quen & Cập nhật Tâm lý chuỗi tịt ngòi
const _advOrigConclude = concludeRoundFM27;
concludeRoundFM27 = function(weWin, reason) {
    const m = state?.match;
    if (m) {
        ensurePsychAndTrapState(m);
        if (m.ourSide === "ATTACKER") {
            m.ourAttackSiteHistory.push(m.targetSite);
        }
        m.playersState.forEach(p => {
            if (p.alive && weWin) p.confidence = Math.min(100, p.confidence + 7);
            else if (!p.alive && !weWin) p.confidence = Math.max(10, p.confidence - 8);
        });
    }
    _advOrigConclude(weWin, reason);
};

// Khi HLV gọi Tactical Timeout -> Хóa sạch trạng thái Căng thẳng / Tilted cho toàn bộ 5 tuyển thủ & Reset bộ đếm bắt bài của AI!
const _advOrigTimeout = callTacticalTimeout;
callTacticalTimeout = function() {
    const m = state?.match;
    const hadTimeouts = m && m.timeoutsLeft > 0;
    _advOrigTimeout();
    if (hadTimeouts && m) {
        ensurePsychAndTrapState(m);
        m.playersState.forEach(p => {
            if (p.confidence < 55) p.confidence = 60; // Bình ổn lại tinh thần cho học trò đang cóng tay!
        });
        m.ourAttackSiteHistory = []; // Xóa dấu vết bài cũ khiến AI không bắt bài được nữa
        m._aiStackedSite = null;
        setAssManAdvice(`⏸️ TIMEOUT HIỆU QUẢ: Toàn đội đã giải tỏa sạch áp lực tâm lý (Hết Tilted) và đổi hệ thống ký hiệu chiến thuật mới!`);
        renderFM27SidePanels();
    }
};

// 4. VÒNG LẶP VẬT LÝ BẪY SENTINEL (DẪM BẪY TRÓI CHÂN + PHÁ BẪY BẰNG ĐỒ) & TÁC ĐỘNG TÂM LÝ VÀO ĐẤU SÚNG
const _advOrigStepSim = stepFM27Simulation;
stepFM27Simulation = function(m, dt) {
    ensurePsychAndTrapState(m);

    if (m.phase === "ACTION" || m.phase === "POSTPLANT") {
        // Đếm ngược thời gian bị Dây bẫy Cypher / Alarmbot trói đứng chân!
        [...m.playersState, ...m.oppPlayersState].forEach(p => {
            if (p.trappedTimer > 0) {
                p.trappedTimer = Math.max(0, p.trappedTimer - dt);
                p.combatFreeze = Math.max(p.combatFreeze || 0, 0.2); // Khóa di chuyển khi đang vướng dây bẫy!
                if (p.trappedTimer === 0 && p.alive) p.behaviorTag = p.tacticalDuty;
            }
        });

        // Kiểm tra va chạm với Bẫy Sentinel hoặc dùng kỹ năng Sova/Raze/KAY/O phá bẫy từ xa!
        (m.traps || []).forEach(trap => {
            if (trap.destroyed || trap.triggered) return;
            const enemies = trap.isUs ? m.oppPlayersState : m.playersState;

            for (let i = 0; i < enemies.length; i++) {
                const foe = enemies[i];
                if (!foe.alive) continue;
                const d = Math.hypot(foe.nx - trap.x, foe.ny - trap.y);

                // Phá bẫy thông minh: Nếu người tiến đến gần (khoảng cách 0.068) là Raze / Sova / KAY/O / Tejo / Breach đi chậm dò đường -> Có 38% cơ hội bắn nổ bẫy trước khi dẫm vào!
                if (d < trap.radius + 0.024 && d > trap.radius && ["Raze", "Sova", "KAY/O", "Tejo", "Breach"].includes(foe.agent) && !trap._checkedClear) {
                    trap._checkedClear = true;
                    if (Math.random() < 0.40) {
                        trap.destroyed = true;
                        m.activeUtilities.push({ type: "ULT_PULSE", x: trap.x, y: trap.y, r: 22, ttl: 0.9, maxTtl: 0.9, col: "#ff9f43" });
                        addLog(`<span class="log-time">[${formatTime(m.clockSec)}]</span> 💥 <strong>COUNTER-UTILITY:</strong> <strong>${foe.ign} (${foe.agent})</strong> dùng kỹ năng dọn nổ <strong>${trap.trapName}</strong> của ${trap.ownerIgn} trước khi ập vào!`, 'log-info');
                        break;
                    }
                }

                // Dẫm thẳng vào bẫy!
                if (d <= trap.radius) {
                    trap.triggered = true;
                    foe.trappedTimer = 1.65;
                    foe.hp = Math.max(15, foe.hp - 15); // Bẫy làm suy yếu / cấu nhẹ 15 máu (Vulnerable)
                    foe.behaviorTag = "🪤 DÍNH BẪY!";

                    if (trap.isUs) {
                        foe.isSpotted = true;
                        m.enemyGhosts[i] = { nx: foe.nx, ny: foe.ny, age: 0, code: foe.agentCode };
                        playBeepSFX(true);
                        addLog(`<span class="log-time">[${formatTime(m.clockSec)}]</span> 🪤 <strong>BẪY KÍCH HOẠT!</strong> <strong>${foe.ign}</strong> vướng phải <strong>${trap.trapName}</strong> của ${trap.ownerIgn} — Bị trói chân 1.6s & lộ sáng đỏ xuyên bản đồ!`, 'log-kill-us');
                        setAssManAdvice(`🪤 BÁO ĐỘNG! ${foe.ign} vừa dính ${trap.trapName} của ${trap.ownerIgn}! Mau xoay quân tận dụng mạng miễn phí hoặc đọc hướng địch!`);
                    } else {
                        m.siteAlerted = true;
                        playBeepSFX(false);
                        addLog(`<span class="log-time">[${formatTime(m.clockSec)}]</span> ⚠️ <strong>DÍNH BẪY ĐỊCH!</strong> <strong>${foe.ign}</strong> dẫm trúng <strong>${trap.trapName}</strong> của ${trap.ownerIgn}, bị khựng lại và lộ vị trí cho toàn đội ${m.opponent.tag}!`, 'log-kill-them');
                        if (m._aiStackedSite) {
                            setAssManAdvice(`🚨 BỊ BẮT BÀI RỒI! ${m.opponent.tag} đã gài bẫy & Stack quân dày đặc ở ${m.targetSite}! Hãy bấm [🔄 Rotate Đổi Site] ngay lập tức!`);
                        }
                    }
                    break;
                }
            }
        });
    }

    _advOrigStepSim(m, dt);
};

// Áp dụng Thưởng/Phạt Tâm Lý (Hot vs Tilted) và Trạng thái Dính Bẫy vào kết quả Đấu súng!
const _advOrigResolveBurst = resolveTacticalSkirmishBurst;
resolveTacticalSkirmishBurst = function(m, graph, walkable, ourP, oppP, preAimDelta) {
    ensurePsychAndTrapState(m);

    const ourMental = getPlayerMentalStatus(ourP);
    const oppMental = getPlayerMentalStatus(oppP);
    const trapBonus = (oppP.trappedTimer > 0 ? 8.5 : 0) - (ourP.trappedTimer > 0 ? 8.5 : 0);
    const totalPsychDelta = ourMental.aimMod - oppMental.aimMod + trapBonus;

    const prevUsKills = ourP.kills;
    const prevUsDeaths = ourP.deaths;
    const wasFB = !m.firstBloodTaken;

    _advOrigResolveBurst(m, graph, walkable, ourP, oppP, preAimDelta + totalPsychDelta);

    // Cập nhật chỉ số tự tin (Confidence) ngay sau pha giao tranh
    if (ourP.kills > prevUsKills) {
        ourP.confidence = Math.min(100, ourP.confidence + (wasFB ? 18 : 13));
        oppP.confidence = Math.max(8, oppP.confidence - (wasFB ? 18 : 12));
    } else if (ourP.deaths > prevUsDeaths) {
        // Bị chết đầu tiên (First Death) tụt tâm lý rất nặng!
        ourP.confidence = Math.max(8, ourP.confidence - (wasFB ? 20 : 12));
        oppP.confidence = Math.min(100, oppP.confidence + (wasFB ? 16 : 12));

        if (ourP.confidence <= 28) {
            setAssManAdvice(`😰 ${ourP.ign} vừa nằm xuống sớm và đang bị TÂM LÝ (Tilted -5 Aim)! Cân nhắc gọi Timeout hoặc đổi cậu ấy xuống làm Support/Trader!`);
        }
    } else if (ourMental.code === "TILT" && ourP.retreatTimer > 0) {
        // Cầu thủ đang bị Tilted thường cay cú đứng lại bắn cố thay vì chịu giật lùi an toàn!
        if (Math.random() < 0.45) {
            ourP.retreatTimer = 0;
            ourP.behaviorTag = "😡 OVER-PEEK!";
        }
    }
};

// 5. VẼ DÂY BẪY SENTINEL & CÁC ĐIỂM ĐÁNH DẤU LINEUP PLAYBOOK TRỰC QUAN LÊN SA BÀN 2D
const _advOrigDrawBoard = drawPureFM27Board;
drawPureFM27Board = function(m) {
    _advOrigDrawBoard(m);
    const canvas = document.getElementById('tactical-map-canvas');
    if (!canvas || !m) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;

    // A. Vẽ các Bẫy Sentinel (Dây Trapwire / Vòng cảm biến Alarmbot)
    (m.traps || []).forEach(trap => {
        if (trap.destroyed) return;
        // Bẫy của đối phương hoàn toàn TÀNG HÌNH trong Fog of War cho tới khi bị kích hoạt (trừ khi bạn tắt Fog of War)!
        if (!trap.isUs && fogOfWarEnabled && !trap.triggered && m.phase !== "IDLE") return;

        const tx = trap.x * W, ty = trap.y * H;
        const rPx = trap.radius * W;
        ctx.save();

        if (trap.triggered) {
            // Bẫy đã sập nổ: Vòng cảnh báo đỏ nhấp nháy
            ctx.strokeStyle = "#ff4655";
            ctx.lineWidth = 2;
            ctx.beginPath(); ctx.arc(tx, ty, rPx * 0.7, 0, Math.PI * 2); ctx.stroke();
        } else {
            // Vòng cảm biến nét đứt & Thanh dây Tripwire chắn ngang hành lang
            ctx.strokeStyle = trap.isUs ? trap.color : "#ff6b81";
            ctx.fillStyle = trap.isUs ? "rgba(0, 240, 255, 0.08)" : "rgba(255, 70, 85, 0.08)";
            ctx.lineWidth = 1.4;
            ctx.setLineDash([4, 3]);
            ctx.beginPath(); ctx.arc(tx, ty, rPx, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

            // Vẽ trục dây laser Tripwire ở tâm
            ctx.setLineDash([]);
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(tx - rPx * 0.75, ty);
            ctx.lineTo(tx + rPx * 0.75, ty);
            ctx.stroke();

            ctx.fillStyle = "#ffffff";
            ctx.beginPath(); ctx.arc(tx, ty, 3.2, 0, Math.PI * 2); ctx.fill();

            if (trap.isUs) {
                ctx.fillStyle = trap.color;
                ctx.font = "bold 8px Segoe UI";
                ctx.textAlign = "center";
                ctx.fillText(`🪤 ${trap.agent}`, tx, ty - rPx - 3);
            }
        }
        ctx.restore();
    });

    // B. Vẽ các điểm đang chấm khi HLV thiết kế Bài Đánh Tủ (Playbook Recording Preview)
    if (ADV_TACTICS.recordingSlot && ADV_TACTICS.tempPlay) {
        const tp = ADV_TACTICS.tempPlay;
        const drawMarker = (pt, col, txt) => {
            if (!pt) return;
            ctx.save();
            ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.arc(pt.x * W, pt.y * H, 14, 0, Math.PI * 2); ctx.stroke();
            ctx.font = "900 9px Segoe UI"; ctx.textAlign = "center";
            ctx.fillText(txt, pt.x * W, pt.y * H + 3);
            ctx.restore();
        };
        drawMarker(tp.smoke1, "#00e5b0", "SMK 1");
        drawMarker(tp.smoke2, "#00e5b0", "SMK 2");
        drawMarker(tp.flash,  "#fff799", "FLASH");
        drawMarker(tp.entry,  "#ff4655", "ENTRY");
    }

    // C. Vẽ vòng đỏ cảnh báo quanh kẻ địch đang bị Dây bẫy trói chân trên Sa bàn
    m.oppPlayersState.forEach(op => {
        if (!op.alive || !(op.trappedTimer > 0)) return;
        const px = op.nx * W, py = op.ny * H;
        ctx.save();
        ctx.strokeStyle = "#00f0ff"; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(px, py, 17, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = "#00f0ff"; ctx.font = "900 9px Segoe UI"; ctx.textAlign = "center";
        ctx.fillText("🪤 TRAPPED!", px, py - 18);
        ctx.restore();
    });
};

// 6. HIỂN THỊ HUY HIỆU TÂM LÝ (`🔥 NÓNG TAY` / `😰 TÂM LÝ`) TRỰC TIẾP TRÊN THẺ TUYỂN THỦ BÊN TRÁI
const _advOrigRenderPanels = renderFM27SidePanels;
renderFM27SidePanels = function() {
    _advOrigRenderPanels();
    const m = state?.match;
    if (!m) return;
    ensurePsychAndTrapState(m);

    const cards = document.querySelectorAll('#fm-our-player-cards .vct-hp-card');
    m.playersState.forEach((p, idx) => {
        const card = cards[idx];
        if (!card) return;
        const ignEl = card.querySelector('.vhp-ign');
        if (ignEl && p.alive) {
            const st = getPlayerMentalStatus(p);
            if (st.code !== "CALM") {
                ignEl.innerHTML = `${p.ign} <span class="mental-chip ${st.cls}">${st.label}</span>`;
            }
        }
    });

    injectAdvancedTacticalControls();
    bindTrapAndPlaybookCanvasClicks();
};

// Khởi chạy ngay nếu đang mở sẵn trận đấu
setTimeout(() => {
    injectAdvancedTacticalControls();
    bindTrapAndPlaybookCanvasClicks();
}, 250);
// =========================================================================
// 17. MEGA EXPANSION PACK (HƯỚNG 1: CƠ CHẾ MAP | HƯỚNG 2: CLUTCH & COMMS |
//     HƯỚNG 3: VẬT LÝ RƠI SPIKE & NGỌC ULT | HƯỚNG 6: RIOT PATCH, TÀI TRỢ & HỌP BÁO)
// =========================================================================

// --- DỮ LIỆU HƯỚNG 6: CÁC BẢN VÁ RIOT PATCH NOTES & HỢP ĐỒNG NHÀ TÀI TRỢ ---
const RIOT_PATCH_CYCLES = [
    {
        version: "PATCH 12.02 • KICKOFF META",
        note: "Tăng tốc độ lướt của Waylay & Sova Recon; giảm thời gian hồi độc của Viper và tầm khóa của Tejo.",
        buffed: ["Waylay", "Sova", "Astra", "Chamber"],
        nerfed: ["Viper", "Tejo", "Neon"]
    },
    {
        version: "PATCH 12.05 • MASTERS SANTIAGO",
        note: "Đợt đại tu Sentinel & Duelist: Cypher, Jett và Miks lên ngôi; Raze và Veto bị giảm sát thương kỹ năng.",
        buffed: ["Jett", "Cypher", "Miks", "Breach"],
        nerfed: ["Raze", "Veto", "Omen"]
    },
    {
        version: "PATCH 12.08 • MID-SEASON UPDATE",
        note: "Khuyến khích lối chơi kiểm soát chậm: Killjoy, Fade và Hush được tăng sức mạnh; KAY/O và Vyse bị giảm thời lượng chiêu.",
        buffed: ["Hush", "Killjoy", "Fade", "Harbor"],
        nerfed: ["KAY/O", "Vyse", "Yoru"]
    },
    {
        version: "PATCH 12.11 • CHAMPIONS SHANGHAI PATCH",
        note: "Bản vá Chung Kết Thế Giới: Cân bằng đỉnh cao cho Omen, Raze, Veto và Gekko tỏa sáng trên sân khấu lớn!",
        buffed: ["Omen", "Raze", "Veto", "Gekko"],
        nerfed: ["Chamber", "Clove", "Reyna"]
    }
];

const SPONSOR_PACKAGES = [
    { id: "redbull", name: "Red Bull Gaming", desc: "Thưởng nóng +$14,000 & +12 RP mỗi loạt Bo3 chiến thắng", winCash: 14000, winRP: 12, lossCash: 0 },
    { id: "zowie",   name: "ZOWIE Gear",      desc: "Tài trợ cố định +$8,500 mỗi trận Bo3 (kể cả thắng hay thua)", winCash: 8500,  winRP: 6,  lossCash: 8500 },
    { id: "razer",   name: "Team Razer",      desc: "Cược lớn: Thắng 2-0 trắng thưởng +$24,000 & +25 RP!", winCash: 10000, sweepBonus: 14000, winRP: 25, lossCash: 0 }
];

function getActiveRiotPatch() {
    const idx = (state?.stageIndex || 0) % RIOT_PATCH_CYCLES.length;
    return RIOT_PATCH_CYCLES[idx];
}

// Hiển thị Bảng Riot Patch Notes & Chọn Nhà Tài Trợ ngay trên đầu Tab 1 (Đội Hình) + Đánh dấu ▲BUFF / ▼NERF trong lúc Draft Tướng!
const _expOrigRenderRoster = renderRoster;
renderRoster = function() {
    _expOrigRenderRoster();
    if (!state) return;
    if (!state.activeSponsorId) state.activeSponsorId = "redbull";
    if (typeof state.fanBase !== 'number') state.fanBase = 125000;

    const rosterTab = document.getElementById('tab-roster');
    const rosterGrid = document.getElementById('roster-grid');
    if (!rosterTab || !rosterGrid) return;

    let metaWrap = document.getElementById('fm-patch-sponsor-wrap');
    if (!metaWrap) {
        metaWrap = document.createElement('div');
        metaWrap.id = 'fm-patch-sponsor-wrap';
        metaWrap.className = 'patch-sponsor-grid';
        rosterTab.insertBefore(metaWrap, rosterGrid);
    }

    const patch = getActiveRiotPatch();
    metaWrap.innerHTML = `
        <div class="patch-box">
            <div style="display:flex; justify-content:space-between; align-items:center;">
                <strong style="color:var(--val-red); font-size:0.84rem;">🛠️ RIOT GAMES ${patch.version}</strong>
                <small style="color:#9fb3c8;">Lượng Fan: <strong style="color:var(--val-cyan);">${state.fanBase.toLocaleString()}</strong></small>
            </div>
            <p style="font-size:0.78rem; color:#cdd9e5; margin:5px 0 7px;">${patch.note}</p>
            <div>
                ${patch.buffed.map(a => `<span class="buff-pill">▲ BUFF: ${a} (+1.5 Aim/Synergy)</span>`).join('')}
                ${patch.nerfed.map(a => `<span class="nerf-pill">▼ NERF: ${a} (-1.5 Aim/Synergy)</span>`).join('')}
            </div>
        </div>
        <div class="sponsor-box">
            <strong style="color:var(--val-gold); font-size:0.84rem;">🤝 HỢP ĐỒNG NHÀ TÀI TRỢ CHÍNH (SPONSOR KPI)</strong>
            <p style="font-size:0.76rem; color:#9fb3c8; margin-top:3px;">Chọn gói tài trợ phù hợp với phong độ đội tuyển của bạn:</p>
            <div class="sponsor-btn-row">
                ${SPONSOR_PACKAGES.map(sp => `
                    <div class="sponsor-choice ${state.activeSponsorId === sp.id ? 'active' : ''}" onclick="selectTeamSponsor('${sp.id}')">
                        <strong style="color:#fff; display:block;">${sp.name}</strong>
                        <span style="color:#9fb3c8; font-size:0.68rem;">${sp.desc}</span>
                    </div>
                `).join('')}
            </div>
        </div>
    `;
};

function selectTeamSponsor(spId) {
    if (!state) return;
    state.activeSponsorId = spId;
    saveGameData();
    renderRoster();
}

// Gắn ký hiệu ▲/▼ trực tiếp lên nút chọn Đặc vụ ở màn hình Agent Draft & Cộng/Trừ Synergy thực tế!
const _expOrigRenderDraft = renderAgentDraft;
renderAgentDraft = function() {
    _expOrigRenderDraft();
    const patch = getActiveRiotPatch();
    document.querySelectorAll('#agent-selection-grid .agent-btn').forEach(btn => {
        const strongEl = btn.querySelector('strong');
        if (!strongEl) return;
        const agName = strongEl.innerText.trim();
        if (patch.buffed.includes(agName)) {
            strongEl.innerHTML = `${agName} <span style="color:#2ecc71; font-size:0.7rem;" title="Đang được Riot Buff ở Patch này!">▲</span>`;
        } else if (patch.nerfed.includes(agName)) {
            strongEl.innerHTML = `${agName} <span style="color:#ff4655; font-size:0.7rem;" title="Đang bị Riot Nerf ở Patch này!">▼</span>`;
        }
    });
};

const _expOrigConfirmDraft = confirmDraft;
confirmDraft = function() {
    _expOrigConfirmDraft();
    const m = state?.match;
    if (!m) return;
    const patch = getActiveRiotPatch();
    let patchDelta = 0;
    m.ourAgents.forEach(a => {
        if (patch.buffed.includes(a)) patchDelta += 0.9;
        if (patch.nerfed.includes(a)) patchDelta -= 0.9;
    });
    m.oppAgents.forEach(a => {
        if (patch.buffed.includes(a)) patchDelta -= 0.7;
        if (patch.nerfed.includes(a)) patchDelta += 0.7;
    });
    m.synergyBonus = Number((m.synergyBonus + patchDelta).toFixed(1));
    document.getElementById('ui-skin-bonus').innerText = `${m.pickedMap} • Patch Synergy ${m.synergyBonus >= 0 ? '+' : ''}${m.synergyBonus}`;
};

// =========================================================================
// HƯỚNG 1 (TELEPORTER / CỬA SẮT) + HƯỚNG 2 (COMMS & CLUTCH) + HƯỚNG 3 (SPIKE RƠI & ULT ORBS)
// =========================================================================

// Thêm Bong bóng Hội thoại (Team Radio Comms Bubble) ngay trên đầu nút tròn tuyển thủ
function pushAgentComm(agent, text, duration = 2.6) {
    if (!agent || !agent.alive) return;
    agent._commText = text;
    agent._commTimer = duration;
}

// Khởi tạo Vật thể Bản đồ (Cổng Teleporter trên Bind, Cửa cơ khí trên Ascent/Lotus, 2 Ngọc Ult Orbs & Người cầm Spike) mỗi đầu hiệp!
const _expOrigStartBuy = startBuyPhaseFM27;
startBuyPhaseFM27 = function() {
    _expOrigStartBuy();
    const m = state?.match;
    if (!m) return;

    const graph = getMapGraph(m.pickedMap);
    const mapLower = (m.pickedMap || "Ascent").toLowerCase();
    const sA = graph.nodes[graph.sites["Site A"]] || { x: 0.74, y: 0.28 };
    const sB = graph.nodes[graph.sites["Site B"]] || { x: 0.26, y: 0.28 };
    const cA = graph.nodes[graph.chokes["Site A"]] || { x: 0.75, y: 0.48 };
    const cB = graph.nodes[graph.chokes["Site B"]] || { x: 0.25, y: 0.48 };

    // 1. HƯỚNG 3: CHỈ ĐỊNH NGƯỜI CẦM SPIKE VẬT LÝ (Ưu tiên Support / Initiator thay vì Duelist đi đầu dễ chết rơi bom!)
    const atkTeam = m.ourSide === "ATTACKER" ? m.playersState : m.oppPlayersState;
    [...m.playersState, ...m.oppPlayersState].forEach(p => { p.hasSpike = false; p.tpCooldown = 0; p._commTimer = 0; p.claimingOrbTimer = 0; });
    let carrier = atkTeam.find(p => p.tacticalDuty === "SUPPORT") || atkTeam.find(p => p.role === "Controller" || p.role === "Initiator") || atkTeam[0];
    if (carrier) {
        carrier.hasSpike = true;
        pushAgentComm(carrier, "💣 Tôi cầm Spike!", 3.5);
    }
    m.droppedSpike = null; // { x, y } khi người cầm Spike bị bắn gục!
    m._clutchPromptShownThisRound = false;

    // 2. HƯỚNG 3: ĐẶT 2 VIÊN NGỌC CHIÊU CUỐI (◈ ULTIMATE ORBS) Ở 2 HÀNH LANG MAIN
    m.ultOrbs = [
        { id: "orbA", label: "A Main Orb", x: cA.x, y: Math.min(0.62, Math.max(0.38, (cA.y + 0.56) / 2)), taken: false, claimProg: 0 },
        { id: "orbB", label: "B Main Orb", x: cB.x, y: Math.min(0.62, Math.max(0.38, (cB.y + 0.56) / 2)), taken: false, claimProg: 0 }
    ];

    // 3. HƯỚNG 1: CƠ CHẾ ĐẶC THÙ TỪNG BẢN ĐỒ (BIND TELEPORTERS / ASCENT & LOTUS MECHANICAL DOORS)
    m.mapGimmicks = { teleporters: [], doors: [] };
    if (mapLower === "bind") {
        // 2 Cổng dịch chuyển 1 chiều đặc trưng của Bind: Từ quanh A Choke bay sang B Lobby & Từ B Long bay sang A Lobby!
        m.mapGimmicks.teleporters = [
            { id: "TP_AB", label: "TP A→B", inX: (sA.x + cA.x) / 2 - 0.04, inY: (sA.y + cA.y) / 2, outX: cB.x + 0.06, outY: cB.y + 0.05, color: "#00f0ff" },
            { id: "TP_BA", label: "TP B→A", inX: (sB.x + cB.x) / 2 + 0.04, inY: (sB.y + cB.y) / 2, outX: cA.x - 0.06, outY: cA.y + 0.05, color: "#ff9f43" }
        ];
    } else if (mapLower === "ascent" || mapLower === "lotus") {
        // Cửa sắt A Tree / B Market trên Ascent hoặc Cửa xoay A / C trên Lotus (Có thể bấm Đóng sập 400 HP!)
        m.mapGimmicks.doors = [
            { id: "doorA", label: mapLower === "lotus" ? "Cửa Xoay A" : "Cửa Sắt A", x: (sA.x + 0.5) / 2, y: sA.y + 0.05, closed: false, hp: 400, maxHp: 400 },
            { id: "doorB", label: mapLower === "lotus" ? "Cửa Xoay C/B" : "Cửa Sắt B", x: (sB.x + 0.5) / 2, y: sB.y + 0.05, closed: false, hp: 400, maxHp: 400 }
        ];
    }

    injectMapAndSpikeToolbarButtons();
    renderFM27SidePanels();
};

// Chèn thêm các nút điều khiển Cửa Cơ Khí (Ascent/Lotus), Ăn Ngọc Ult & Cứu Spike Rơi lên giao diện HLV
function injectMapAndSpikeToolbarButtons() {
    const m = state?.match;
    if (!m) return;

    // Nút Đóng/Mở Cửa Sắt trên thanh công cụ đầu trang (Chỉ hiện khi bản đồ có Cửa cơ khí như Ascent / Lotus)
    const viewTools = document.querySelector('.fm-view-tools');
    let doorBtn = document.getElementById('btn-map-door');
    if (viewTools && !doorBtn) {
        doorBtn = document.createElement('button');
        doorBtn.id = 'btn-map-door';
        doorBtn.className = 'speed-btn';
        doorBtn.onclick = () => triggerMapMechanicalDoors();
        viewTools.insertBefore(doorBtn, viewTools.firstChild);
    }
    if (doorBtn) {
        if (m.mapGimmicks?.doors?.length > 0) {
            doorBtn.style.display = 'inline-block';
            const anyClosed = m.mapGimmicks.doors.some(d => d.closed && d.hp > 0);
            doorBtn.innerHTML = anyClosed ? '🔓 Mở Cửa Sắt' : '🚪 Đóng Cửa Cơ Khí';
            doorBtn.classList.toggle('active', anyClosed);
        } else {
            doorBtn.style.display = 'none';
        }
    }

    // Nút Chiến thuật phụ: [◈ Chiếm Ngọc Ult] & [💣 Smoke Cứu Spike Rơi] ngay dưới hàng nút Mid-Round Call
    const midBtns = document.querySelector('.midround-btns');
    if (midBtns && !document.getElementById('extra-tactical-row')) {
        const extraRow = document.createElement('div');
        extraRow.id = 'extra-tactical-row';
        extraRow.style.cssText = 'display:grid; grid-template-columns: 1fr 1fr; gap:5px; margin-top:5px;';
        extraRow.innerHTML = `
            <button class="btn-mid" id="call-orb" onclick="orderClaimUltOrb()" title="Cử tuyển thủ gần nhất ra hành lang nhặt viên Ngọc Chiêu Cuối (+1 Ult Point)">◈ Chiếm Ngọc Ult</button>
            <button class="btn-mid" id="call-recover-spike" onclick="orderSmokeAndRecoverSpike()" style="border-color:var(--val-gold); color:var(--val-gold);" disabled title="Ném Smoke che xác bom và điều người lao ra nhặt lại Spike bị rơi!">💣 Smoke Nhặt Spike</button>
        `;
        midBtns.insertAdjacentElement('afterend', extraRow);
    }
}

// Cho phép HLV tự chọn ai là người cầm Spike trong Buy Phase ở cột thẻ bên trái!
function assignSpikeCarrier(idx, event) {
    if (event) event.stopPropagation();
    const m = state?.match;
    if (!m || m.phase !== "BUY" || m.ourSide !== "ATTACKER") return;
    m.playersState.forEach((p, i) => { p.hasSpike = (i === idx); });
    pushAgentComm(m.playersState[idx], "💣 Đưa Spike tôi giữ cho!");
    renderFM27SidePanels();
}

function triggerMapMechanicalDoors() {
    const m = state?.match;
    if (!m || (m.phase !== "ACTION" && m.phase !== "POSTPLANT")) {
        setAssManAdvice("🚪 Chỉ có thể bấm công tắc đóng/mở Cửa Cơ Khí khi hiệp đấu đang diễn ra!");
        return;
    }
    if (!m.mapGimmicks?.doors?.length) return;
    const anyIntact = m.mapGimmicks.doors.some(d => d.hp > 0);
    if (!anyIntact) {
        setAssManAdvice("💥 Cửa sắt trên bản đồ đã bị bắn vỡ nát trong hiệp này rồi!");
        return;
    }

    const willClose = !m.mapGimmicks.doors.some(d => d.closed && d.hp > 0);
    m.mapGimmicks.doors.forEach(d => { if (d.hp > 0) d.closed = willClose; });
    playBeepSFX(true);
    injectMapAndSpikeToolbarButtons();
    addLog(`<span class="log-time">[${formatTime(m.clockSec)}]</span> 🚪 <strong>MAP MECHANIC:</strong> Công tắc kích hoạt — <strong>${willClose ? 'ĐÓNG SẬP CỬA CƠ KHÍ (400 HP)' : 'MỞ CỬA CƠ KHÍ'}</strong> chặn đường xoay tua!`, 'log-sys');
}

function orderClaimUltOrb() {
    const m = state?.match;
    if (!m || m.phase !== "ACTION") return;
    const availOrbs = (m.ultOrbs || []).filter(o => !o.taken);
    const aliveUs = m.playersState.filter(p => p.alive && p.ultPoints < p.ultMax);
    if (availOrbs.length === 0 || aliveUs.length === 0) {
        setAssManAdvice("◈ Không còn Ngọc Ult nào trên bản đồ hoặc toàn đội đã đầy Ultimate!");
        return;
    }

    // Tìm cặp tuyển thủ - viên ngọc gần nhau nhất và điều đường A* ra ăn ngọc (kèm 1 Smoke che nếu cần)
    let bestP = aliveUs[0], bestOrb = availOrbs[0], minD = 99;
    aliveUs.forEach(p => {
        availOrbs.forEach(o => {
            const d = Math.hypot(p.nx - o.x, p.ny - o.y);
            if (d < minD) { minD = d; bestP = p; bestOrb = o; }
        });
    });

    const walkable = getNavGrid(m.pickedMap);
    bestP.waypoints = findAStarWaypoints(walkable, bestP.nx, bestP.ny, bestOrb.x, bestOrb.y);
    bestP.behaviorTag = "◈ CLAIM ORB";
    pushAgentComm(bestP, "◈ Để tôi ăn Ngọc Ult!");
    addLog(`<span class="log-time">[${formatTime(m.clockSec)}]</span> ◈ <strong>ORB CONTROL:</strong> <strong>${bestP.ign}</strong> tách ra hành lang kiểm soát <strong>${bestOrb.label}</strong>!`, 'log-info');
}

function orderSmokeAndRecoverSpike() {
    const m = state?.match;
    if (!m || !m.droppedSpike || m.ourSide !== "ATTACKER") return;
    const aliveUs = m.playersState.filter(p => p.alive);
    if (aliveUs.length === 0) return;

    // Ném ngay 1 quả Smoke che kín xác Spike rơi và cử người gần nhất chạy ra nhặt!
    m.activeUtilities.push({
        type: "SMOKE", x: m.droppedSpike.x, y: m.droppedSpike.y - 0.02, r: 22, ttl: 14, maxTtl: 14,
        col: "rgba(0, 229, 176, 0.38)", border: "#00e5b0"
    });
    const runner = aliveUs.sort((a, b) => Math.hypot(a.nx - m.droppedSpike.x, a.ny - m.droppedSpike.y) - Math.hypot(b.nx - m.droppedSpike.x, b.ny - m.droppedSpike.y))[0];
    const walkable = getNavGrid(m.pickedMap);
    runner.waypoints = findAStarWaypoints(walkable, runner.nx, runner.ny, m.droppedSpike.x, m.droppedSpike.y);
    runner.behaviorTag = "💣 RECOVER SPIKE!";
    pushAgentComm(runner, "💨 Cắt khói rồi, tôi ra nhặt Spike!");
    addLog(`<span class="log-time">[${formatTime(m.clockSec)}]</span> 💨 <strong>SMOKE & RECOVER:</strong> Bọc khói che xác bom cho <strong>${runner.ign}</strong> lao ra thu hồi Spike!`, 'log-sys');
}

// =========================================================================
// VÒNG LẶP VẬT LÝ: RƠI SPIKE, CANH XÁC BOM, ĂN NGỌC ULT, CỔNG BIND TP & CỬA ASCENT
// =========================================================================
const _expOrigStepSim = stepFM27Simulation;
stepFM27Simulation = function(m, dt) {
    if (m && (m.phase === "ACTION" || m.phase === "POSTPLANT")) {
        const walkable = getNavGrid(m.pickedMap);

        // 1. Đếm ngược bong bóng hội thoại Comms & Cooldown cổng dịch chuyển
        [...m.playersState, ...m.oppPlayersState].forEach(p => {
            if (p._commTimer > 0) p._commTimer = Math.max(0, p._commTimer - dt);
            if (p.tpCooldown > 0) p.tpCooldown = Math.max(0, p.tpCooldown - dt);
        });

        // 2. HƯỚNG 3 — KIỂM TRA NGƯỜI CẦM SPIKE BỊ BẮN HẠ -> VĂNG SPIKE RA ĐẤT & ĐỊCH KÉO QUÂN RA CAMP XÁC BOM!
        if (!m.spikePlanted && !m.droppedSpike) {
            const atkTeam = m.ourSide === "ATTACKER" ? m.playersState : m.oppPlayersState;
            const deadCarrier = atkTeam.find(p => p.hasSpike && !p.alive);
            if (deadCarrier) {
                deadCarrier.hasSpike = false;
                m.droppedSpike = { x: deadCarrier.nx, y: deadCarrier.ny };
                m.plantingProgress = 0;
                setProgressBar(0, false);

                const defTeam = m.ourSide === "DEFENDER" ? m.playersState : m.oppPlayersState;
                const aliveDef = defTeam.filter(d => d.alive);
                aliveDef.slice(0, 3).forEach((d, idx) => {
                    d.waypoints = findAStarWaypoints(walkable, d.nx, d.ny, m.droppedSpike.x + (idx - 1) * 0.025, m.droppedSpike.y - 0.025);
                    d.behaviorTag = "🛑 CAMP SPIKE!";
                });
                if (aliveDef[0]) pushAgentComm(aliveDef[0], "🛑 Spike rơi kìa! Canh chặt xác bom!");

                addLog(`<span class="log-time">[${formatTime(m.clockSec)}]</span> 💣 <strong>SPIKE DROPPED!</strong> <strong>${deadCarrier.ign}</strong> ngã xuống làm rơi Spike giữa đường — Phe Phòng Thủ lập tức kéo người ra canh xác bom!`, 'log-loss');
                if (m.ourSide === "ATTACKER") {
                    setAssManAdvice(`🚨 RƠI SPIKE RỒI! Phải nhặt lại Spike mới đặt bom được — Hãy bấm nút [💣 Smoke Nhặt Spike] ở bảng điều khiển!`);
                }
            }
        }

        // Kiểm tra đồng đội phe Tấn Công chạy qua xác Spike để nhặt lại (hoặc AI tự đi nhặt nếu còn < 48s)
        if (m.droppedSpike && !m.spikePlanted) {
            const atkTeam = (m.ourSide === "ATTACKER" ? m.playersState : m.oppPlayersState).filter(p => p.alive);
            const picker = atkTeam.find(p => Math.hypot(p.nx - m.droppedSpike.x, p.ny - m.droppedSpike.y) < 0.036);
            if (picker) {
                picker.hasSpike = true;
                m.droppedSpike = null;
                pushAgentComm(picker, "💣 Đã nhặt lại Spike!");
                addLog(`<span class="log-time">[${formatTime(m.clockSec)}]</span> 🎒 <strong>SPIKE RECOVERED:</strong> <strong>${picker.ign}</strong> đã thu hồi thành công cục Spike!`, 'log-info');
            } else if (m.clockSec <= 52 && atkTeam.length > 0) {
                // Tự động điều người gần nhất quay lại nhặt Spike nếu chưa ai đi nhặt!
                const nearest = atkTeam[0];
                if (nearest.behaviorTag !== "💣 RECOVER SPIKE!") {
                    nearest.waypoints = findAStarWaypoints(walkable, nearest.nx, nearest.ny, m.droppedSpike.x, m.droppedSpike.y);
                    nearest.behaviorTag = "💣 RECOVER SPIKE!";
                }
            }
        }

        // Bật/Tắt nút [💣 Smoke Nhặt Spike]
        const recBtn = document.getElementById('call-recover-spike');
        if (recBtn) recBtn.disabled = !(m.droppedSpike && m.ourSide === "ATTACKER" && m.phase === "ACTION");
        const orbBtn = document.getElementById('call-orb');
        if (orbBtn) orbBtn.disabled = !(m.phase === "ACTION" && (m.ultOrbs || []).some(o => !o.taken));

        // 3. HƯỚNG 3 — XỬ LÝ ĐỨNG ĂN NGỌC CHIÊU CUỐI (◈ ULTIMATE ORBS - Mất 2.2s đứng cạnh để hoàn tất +1 Ult Point)
        (m.ultOrbs || []).forEach(orb => {
            if (orb.taken) return;
            const allAlive = [
                ...m.playersState.filter(p => p.alive).map(p => ({ p, isUs: true })),
                ...m.oppPlayersState.filter(p => p.alive).map(p => ({ p, isUs: false }))
            ];
            const claimer = allAlive.find(x => Math.hypot(x.p.nx - orb.x, x.p.ny - orb.y) < 0.038 && x.p.ultPoints < x.p.ultMax);
            if (claimer) {
                orb.claimProg += dt;
                claimer.p.behaviorTag = "◈ CAPTURING ORB";
                if (orb.claimProg >= 2.0) {
                    orb.taken = true;
                    claimer.p.ultPoints = Math.min(claimer.p.ultMax, claimer.p.ultPoints + 1);
                    pushAgentComm(claimer.p, "◈ +1 Điểm Ult!");
                    playBeepSFX(true);
                    addLog(`<span class="log-time">[${formatTime(m.clockSec)}]</span> ◈ <strong>ULTIMATE ORB:</strong> <strong>${claimer.p.ign}</strong> thu thập <strong>${orb.label}</strong> (+1 Ult Point: ${claimer.p.ultPoints}/${claimer.p.ultMax})!`, claimer.isUs ? 'log-kill-us' : 'log-kill-them');
                    renderFM27SidePanels();
                }
            } else {
                orb.claimProg = Math.max(0, orb.claimProg - dt);
            }
        });

        // 4. HƯỚNG 1 — CỔNG DỊCH CHUYỂN BIND TELEPORTERS & BẮN PHÁ CỬA SẮT ASCENT/LOTUS!
        if (m.mapGimmicks) {
            // Bind Teleporters
            (m.mapGimmicks.teleporters || []).forEach(tp => {
                [...m.playersState, ...m.oppPlayersState].forEach(p => {
                    if (!p.alive || p.tpCooldown > 0) return;
                    if (Math.hypot(p.nx - tp.inX, p.ny - tp.inY) < 0.032) {
                        p.nx = tp.outX;
                        p.ny = tp.outY;
                        p.tpCooldown = 9.0; // Không dịch chuyển lặp liên tục
                        p.waypoints = [];
                        const isUs = m.playersState.includes(p);
                        // Phát ra 2 vòng sóng âm thanh khổng lồ báo động tiếng cửa Teleporter mở!
                        m.soundRipples.push({ x: tp.outX, y: tp.outY, isUs, ttl: 1.4, maxTtl: 1.4 });
                        pushAgentComm(p, `🌀 Đã nhảy ${tp.label}!`);
                        playBeepSFX(false);
                        addLog(`<span class="log-time">[${formatTime(m.clockSec)}]</span> 🌀 <strong>BIND TELEPORTER!</strong> Tiếng cửa dịch chuyển <strong>${tp.label}</strong> vang lớn toàn bản đồ!`, 'log-sys');
                    }
                });
            });

            // Ascent / Lotus Closed Doors: Kẻ địch tiến sát cửa đang đóng sẽ đứng bắn vỡ cửa (130 dmg/s) làm lộ tiếng súng!
            (m.mapGimmicks.doors || []).forEach(door => {
                if (!door.closed || door.hp <= 0) return;
                [...m.playersState, ...m.oppPlayersState].forEach(p => {
                    if (!p.alive) return;
                    if (Math.hypot(p.nx - door.x, p.ny - door.y) < 0.052) {
                        door.hp = Math.max(0, door.hp - 135 * dt);
                        p.behaviorTag = "💥 BREAKING DOOR";
                        if (Math.random() < 0.15) {
                            m.activeTracers.push({ x1: p.nx, y1: p.ny, x2: door.x, y2: door.y, col: "#e5b84b", ttl: 0.12 });
                        }
                        if (door.hp <= 0) {
                            door.closed = false;
                            injectMapAndSpikeToolbarButtons();
                            addLog(`<span class="log-time">[${formatTime(m.clockSec)}]</span> 💥 <strong>DOOR DESTROYED!</strong> <strong>${door.label}</strong> đã bị bắn vỡ tung!`, 'log-info');
                        }
                    }
                });
            });
        }

        // Bổ sung phát thoại Comms tự nhiên khi phát hiện nhiều địch!
        const spottedEnemies = m.oppPlayersState.filter(e => e.alive && e.isSpotted);
        if (spottedEnemies.length >= 2 && Math.random() < 0.015) {
            const caller = m.playersState.find(u => u.alive && !u._commTimer);
            if (caller) pushAgentComm(caller, `👁️ Thấy ${spottedEnemies.length} địch bên ${m.targetSite}!`);
        }
    }

    _expOrigStepSim(m, dt);
};

// Chặn tuyệt đối việc Đặt Spike nếu cục Spike đang bị rơi ngoài đường (`m.droppedSpike !== null`), và kiểm tra kích hoạt Hộp thoại Dừng hình Clutch 1v1 / 1v2 (Hướng 2)!
const _expOrigSecondTick = onFM27SecondTick;
onFM27SecondTick = function(m, graph) {
    if (m && m.droppedSpike && !m.spikePlanted) {
        // Không ai giữ Spike thì khóa tiến trình đặt bom, ép phải đi nhặt lại Spike!
        m.plantingProgress = 0;
        setProgressBar(0, false);
        const savedClock = m.clockSec;
        // Tạm gán savingMode trong tích tắc để hàm gốc không tự cộng plantingProgress khi Spike đang rơi dưới đất
        const prevSave = m.savingMode;
        m.savingMode = true;
        _expOrigSecondTick(m, graph);
        m.savingMode = prevSave;
        if (m.clockSec === savedClock) m.clockSec--;
    } else {
        _expOrigSecondTick(m, graph);
    }

    // HƯỚNG 2 — KÍCH HOẠT HỘP THOẠI DỪNG HÌNH ĐẤU TRÍ SINH TỬ (CLUTCH FREEZE-FRAME 1v1 / 1v2)!
    if (m && (m.phase === "ACTION" || m.phase === "POSTPLANT") && !m._clutchPromptShownThisRound && !isSimPaused) {
        const aliveUs = m.playersState.filter(p => p.alive);
        const aliveThem = m.oppPlayersState.filter(p => p.alive);

        // Điều kiện vàng của một pha Clutch kinh điển: Đội bạn chỉ còn đúng 1 tuyển thủ sống sót đối đầu 1 hoặc 2 kẻ địch (1v1 hoặc 1v2)!
        if (aliveUs.length === 1 && (aliveThem.length === 1 || aliveThem.length === 2) && (m.spikePlanted || m.clockSec <= 55)) {
            m._clutchPromptShownThisRound = true;
            openClutchFreezeDecisionModal(m, aliveUs[0], aliveThem);
        }
    }
};

// Hộp Thoại Dừng Hình Clutch 1v1 / 1v2 (Kéo - Búa - Bao Tâm Lý theo chỉ số Clutch & Aim của Tuyển Thủ!)
function openClutchFreezeDecisionModal(m, hero, enemies) {
    const boardBox = document.querySelector('.fm-board-container');
    if (!boardBox) return;

    isSimPaused = true;
    const pauseBtn = document.getElementById('spd-pause');
    if (pauseBtn) { pauseBtn.classList.add('active'); pauseBtn.innerText = "▶"; }

    let modal = document.getElementById('fm-clutch-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'fm-clutch-modal';
        modal.className = 'clutch-freeze-overlay';
        boardBox.appendChild(modal);
    }

    const situationTitle = `⚡ TÌNH HUỐNG CLUTCH 1v${enemies.length} SINH TỬ!`;
    const contextSub = m.spikePlanted
        ? (m.ourSide === "ATTACKER" ? `Spike đã đặt (${m.clockSec}s còn lại) • ${hero.ign} (${hero.hp} HP, Clutch ${hero.clutch}) đang giữ bom!` : `Spike địch đang đếm ngược (${m.clockSec}s) • ${hero.ign} buộc phải Retake 1v${enemies.length}!`)
        : `Đồng hồ còn ${m.clockSec}s • Một mình ${hero.ign} (${hero.agent} • Aim ${hero.aim}, Clutch ${hero.clutch}) đối mặt với ${enemies.map(e => e.ign).join(' & ')}!`;

    modal.style.display = 'flex';
    modal.innerHTML = `
        <div class="clutch-card">
            <span class="role-tag" style="background:var(--val-gold); color:#000;">FM27 TACTICAL FREEZE-FRAME</span>
            <h3 style="color:#fff; font-size:1.15rem; margin:8px 0 4px;">${situationTitle}</h3>
            <p style="font-size:0.77rem; color:#cdd9e5; margin-bottom:10px;">${contextSub}</p>

            <button class="clutch-option-btn" onclick="resolveClutchDecision('SWING')">
                <strong>1. 🔥 Chủ Động Wide-Swing Bắn Phủ Đầu (Dựa vào Aim: ${hero.aim})</strong>
                <small>Lao rộng ra bắt bài đối phương đang chủ quan di chuyển. Rất mạnh nếu Aim cao, nhưng mạo hiểm nếu địch đang kê sẵn Crossfire.</small>
            </button>

            <button class="clutch-option-btn" onclick="resolveClutchDecision('MINDGAME')">
                <strong>2. 🧠 Nhấp Nhử Jiggle-Peek / Fake Sound Câu Giờ (Dựa vào Clutch: ${hero.clutch})</strong>
                <small>Lộ tiếng chân giả rồi nấp kín chờ địch mất bình tĩnh tách lẻ 1v1, hoặc chỉ thò ra đúng giây địch cúi xuống đè gỡ bom!</small>
            </button>

            <button class="clutch-option-btn" onclick="resolveClutchDecision('OFFANGLE')">
                <strong>3. 🎯 Đứng Kê Góc Dị (Off-Angle Discipline • Sense: ${hero.sense})</strong>
                <small>Đứng im tuyệt đối ở một góc lỡ nhịp tâm ngắm của địch để ăn chắc mạng đầu tiên trong im lặng.</small>
            </button>
        </div>
    `;
}

function resolveClutchDecision(choice) {
    const modal = document.getElementById('fm-clutch-modal');
    if (modal) modal.style.display = 'none';

    const m = state?.match;
    if (m) {
        const hero = m.playersState.find(p => p.alive);
        // Đối phương ngẫu nhiên chọn 1 trong 3 phản ứng (HOLD_CROSSFIRE | RUSH_HUNT | TAP_BAIT)
        const aiMoves = ['HOLD_CROSSFIRE', 'RUSH_HUNT', 'TAP_BAIT'];
        const aiPick = aiMoves[Math.floor(Math.random() * aiMoves.length)];

        if (hero) {
            let bonus = 0, story = "";
            if (choice === 'SWING') {
                const statEdge = (hero.aim - 90) * 0.6;
                bonus = (aiPick === 'TAP_BAIT' ? 9.5 : (aiPick === 'HOLD_CROSSFIRE' ? -2.0 : 4.5)) + statEdge;
                hero.hp = Math.min(100, hero.hp);
                pushAgentComm(hero, "🔥 Để tôi Swing bắn luôn!");
                story = `${hero.ign} quyết định Wide-Swing mở góc phủ đầu (${bonus >= 3 ? 'Bắt trúng lúc địch chưa kịp kê tâm!' : 'Đấu súng sòng phẳng!'})`;
            } else if (choice === 'MINDGAME') {
                const statEdge = (hero.clutch - 90) * 0.7;
                bonus = (aiPick === 'HOLD_CROSSFIRE' ? 8.5 : (aiPick === 'RUSH_HUNT' ? 3.5 : 5.5)) + statEdge;
                hero.confidence = Math.min(100, (hero.confidence || 50) + 20);
                pushAgentComm(hero, "🧠 Bình tĩnh, để tôi câu lẻ từng người!");
                story = `${hero.ign} tung hỏa mù tâm lý tách lẻ đối phương thành các pha 1v1 thuận lợi!`;
            } else {
                const statEdge = (hero.sense - 90) * 0.65;
                bonus = (aiPick === 'RUSH_HUNT' ? 10.0 : 4.5) + statEdge;
                hero.customPreAim = true;
                pushAgentComm(hero, "🎯 Kê góc dị chờ chúng lao vào!");
                story = `${hero.ign} nép vào góc Off-Angle hiểm hóc đón lõng bước chân truy lùng của địch!`;
            }

            m.liveAdvantage += bonus;
            addLog(`<span class="log-time">[${formatTime(m.clockSec)}]</span> ⚡ <strong>CLUTCH DECISION:</strong> ${story}`, 'log-sys');
            setAssManAdvice(`⚡ CLUTCH MODE: ${story}`);
        }
    }

    isSimPaused = false;
    const pauseBtn = document.getElementById('spd-pause');
    if (pauseBtn) { pauseBtn.classList.remove('active'); pauseBtn.innerText = "⏸"; }
}

// =========================================================================
// VẼ CỔNG TELEPORTER, CỬA SẮT ASCENT/LOTUS, NGỌC ULT ORB, SPIKE RƠI & RADIO COMMS LÊN SA BÀN 2D
// =========================================================================
const _expOrigDrawBoard = drawPureFM27Board;
drawPureFM27Board = function(m) {
    _expOrigDrawBoard(m);
    const canvas = document.getElementById('tactical-map-canvas');
    if (!canvas || !m) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;

    // 1. Vẽ Cổng Dịch Chuyển Bind Teleporters & Cửa Cơ Khí Ascent/Lotus (Hướng 1)
    if (m.mapGimmicks) {
        (m.mapGimmicks.teleporters || []).forEach(tp => {
            ctx.save();
            // Đường nối mờ chỉ hướng bay từ Cổng Vào -> Cổng Ra
            ctx.strokeStyle = tp.color; ctx.globalAlpha = 0.25; ctx.setLineDash([4, 4]); ctx.lineWidth = 1.5;
            ctx.beginPath(); ctx.moveTo(tp.inX * W, tp.inY * H); ctx.lineTo(tp.outX * W, tp.outY * H); ctx.stroke();

            // Cổng Vào xoay tròn sáng rực
            ctx.globalAlpha = 0.9; ctx.setLineDash([]);
            ctx.beginPath(); ctx.arc(tp.inX * W, tp.inY * H, 10, 0, Math.PI * 2);
            ctx.fillStyle = "rgba(8, 14, 22, 0.9)"; ctx.fill();
            ctx.strokeStyle = tp.color; ctx.lineWidth = 2.2; ctx.stroke();
            ctx.fillStyle = tp.color; ctx.font = "900 8px Segoe UI"; ctx.textAlign = "center";
            ctx.fillText(tp.label, tp.inX * W, tp.inY * H - 13);
            ctx.fillText("🌀", tp.inX * W, tp.inY * H + 3);
            ctx.restore();
        });

        (m.mapGimmicks.doors || []).forEach(door => {
            if (door.hp <= 0) return;
            const dx = door.x * W, dy = door.y * H;
            ctx.save();
            ctx.strokeStyle = door.closed ? "#ff9f43" : "rgba(255, 255, 255, 0.35)";
            ctx.lineWidth = door.closed ? 5 : 2;
            if (!door.closed) ctx.setLineDash([3, 3]);
            ctx.beginPath(); ctx.moveTo(dx - 16, dy); ctx.lineTo(dx + 16, dy); ctx.stroke();

            if (door.closed) {
                ctx.fillStyle = "#ff9f43"; ctx.font = "900 8.5px Segoe UI"; ctx.textAlign = "center";
                ctx.fillText(`🚪 ${Math.ceil(door.hp)} HP`, dx, dy - 7);
            }
            ctx.restore();
        });
    }

    // 2. Vẽ 2 Viên Ngọc Chiêu Cuối (◈ Ultimate Orbs) ngoài hành lang (Hướng 3)
    (m.ultOrbs || []).forEach(orb => {
        if (orb.taken) return;
        const ox = orb.x * W, oy = orb.y * H;
        ctx.save();
        ctx.beginPath(); ctx.arc(ox, oy, 7.5, 0, Math.PI * 2);
        ctx.fillStyle = "#0b1118"; ctx.fill();
        ctx.strokeStyle = "#a55eea"; ctx.lineWidth = 2; ctx.stroke();

        if (orb.claimProg > 0) {
            ctx.beginPath();
            ctx.arc(ox, oy, 10, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (orb.claimProg / 2.0));
            ctx.strokeStyle = "#00f0ff"; ctx.lineWidth = 2.5; ctx.stroke();
        }
        ctx.fillStyle = "#e056fd"; ctx.font = "bold 9px Segoe UI"; ctx.textAlign = "center";
        ctx.fillText("◈", ox, oy + 3);
        ctx.restore();
    });

    // 3. Vẽ Cục Spike Bị Đánh Rơi Giữa Đường (Dropped Spike Vàng Nhấp Nháy!) & Huy hiệu 💣 trên người đang giữ Spike!
    if (m.droppedSpike && !m.spikePlanted) {
        const sx = m.droppedSpike.x * W, sy = m.droppedSpike.y * H;
        const pulse = Math.abs(Math.sin(performance.now() * 0.009));
        ctx.save();
        ctx.beginPath(); ctx.arc(sx, sy, 12 + pulse * 10, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(229, 184, 75, ${0.22 + pulse * 0.25})`; ctx.fill();
        ctx.strokeStyle = "#e5b84b"; ctx.lineWidth = 2; ctx.stroke();
        ctx.fillStyle = "#fff"; ctx.font = "900 9px Segoe UI"; ctx.textAlign = "center";
        ctx.fillText("💣 SPIKE RƠI!", sx, sy - 15);
        ctx.fillText("💣", sx, sy + 4);
        ctx.restore();
    }

    // 4. Vẽ Ký hiệu 💣 Người Cầm Spike & Bong Bóng Thoại Team Radio Comms trên đầu tuyển thủ!
    const drawExtrasOnAgent = (p, isUs) => {
        if (!p.alive) return;
        if (!isUs && fogOfWarEnabled && (m.phase === "ACTION" || m.phase === "POSTPLANT") && !p.isSpotted) return;
        const px = p.nx * W, py = p.ny * H;

        if (p.hasSpike && !m.spikePlanted) {
            ctx.font = "11px sans-serif"; ctx.textAlign = "center";
            ctx.fillText("💣", px + 13, py - 9);
        }

        if (p._commTimer > 0 && p._commText && isUs) {
            ctx.save();
            ctx.font = "bold 9px Segoe UI";
            const tw = ctx.measureText(p._commText).width + 12;
            const bx = Math.max(8, Math.min(W - tw - 8, px - tw / 2));
            const by = Math.max(10, py - 33);
            ctx.fillStyle = "rgba(10, 18, 28, 0.92)";
            ctx.strokeStyle = "#00e5b0";
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.roundRect ? ctx.roundRect(bx, by, tw, 16, 4) : ctx.rect(bx, by, tw, 16);
            ctx.fill(); ctx.stroke();

            ctx.fillStyle = "#ece8e1";
            ctx.textAlign = "center";
            ctx.fillText(p._commText, bx + tw / 2, by + 11.5);
            ctx.restore();
        }
    };
    m.playersState.forEach(p => drawExtrasOnAgent(p, true));
    m.oppPlayersState.forEach(p => drawExtrasOnAgent(p, false));
};

// Thêm nút chỉ định Người Cầm Spike (`💣 Spike`) trên thẻ tuyển thủ bên trái trong Buy Phase
const _expOrigRenderPanels = renderFM27SidePanels;
renderFM27SidePanels = function() {
    _expOrigRenderPanels();
    const m = state?.match;
    if (!m) return;

    injectMapAndSpikeToolbarButtons();
    if (m.ourSide === "ATTACKER") {
        const cards = document.querySelectorAll('#fm-our-player-cards .vct-hp-card');
        m.playersState.forEach((p, idx) => {
            const card = cards[idx];
            if (!card) return;
            const econBar = card.querySelector('.econ-sub-bar div');
            if (econBar && !econBar.querySelector('.spike-carrier-btn')) {
                const btn = document.createElement('button');
                btn.className = `spike-carrier-btn ${p.hasSpike ? '' : 'inactive'}`;
                btn.innerText = p.hasSpike ? '💣 CẦM SPIKE' : '💣 Giao Spike';
                btn.disabled = m.phase !== "BUY";
                btn.onclick = (e) => assignSpikeCarrier(idx, e);
                econBar.prepend(btn);
            }
        });
    }
};

// =========================================================================
// HƯỚNG 6: THANH TOÁN TIỀN NHÀ TÀI TRỢ & MỞ PHÒNG HỌP BÁO SAU LOẠT TRẬN BO3
// =========================================================================
const _expOrigCheckBo3 = checkBo3SeriesCompletion;
checkBo3SeriesCompletion = function() {
    const m = state?.match;
    const wasFinished = m ? m.seriesFinished : true;
    const res = _expOrigCheckBo3();

    // Ngay khoảnh khắc loạt trận Bo3 vừa khép lại: Trả thưởng Nhà Tài Trợ & Mở Hộp Thoại Họp Báo Truyền Thông!
    if (m && !wasFinished && m.seriesFinished) {
        const weWonSeries = m.seriesScoreUs > m.seriesScoreThem;
        const isSweep20 = weWonSeries && m.seriesScoreThem === 0;
        const sp = SPONSOR_PACKAGES.find(s => s.id === (state.activeSponsorId || "redbull")) || SPONSOR_PACKAGES[0];

        let spCash = weWonSeries ? sp.winCash + (isSweep20 && sp.sweepBonus ? sp.sweepBonus : 0) : sp.lossCash;
        let spRP = weWonSeries ? sp.winRP : 0;

        if (spCash > 0 || spRP > 0) {
            state.budget += spCash;
            state.rp += spRP;
            addLog(`🤝 <strong>SPONSOR PAYOUT (${sp.name}):</strong> Nhận thưởng tài trợ <strong>+$${spCash.toLocaleString()}</strong> & <strong>+${spRP} RP</strong>!`, 'log-sys');
        }
        saveGameData();
        updateHeader();
        openPostMatchPressConference(weWonSeries, m.opponent.name, `${m.seriesScoreUs}-${m.seriesScoreThem}`);
    }
    return res;
};

function openPostMatchPressConference(weWon, oppName, scoreStr) {
    const boardBox = document.querySelector('.fm-board-container');
    if (!boardBox) return;

    let modal = document.getElementById('fm-press-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'fm-press-modal';
        modal.className = 'clutch-freeze-overlay';
        boardBox.appendChild(modal);
    }

    modal.style.display = 'flex';
    modal.innerHTML = `
        <div class="clutch-card" style="border-color:var(--val-cyan);">
            <span class="role-tag" style="background:var(--val-cyan); color:#000;">🎙️ VCT POST-MATCH PRESS CONFERENCE</span>
            <h3 style="color:#fff; margin:8px 0 4px;">HỌP BÁO SAU TRẬN (${weWon ? 'THẮNG' : 'THUA'} ${scoreStr} TRƯỚC ${oppName.toUpperCase()})</h3>
            <p style="font-size:0.76rem; color:#cdd9e5; margin-bottom:10px;">Phóng viên quốc tế đặt câu hỏi về màn trình diễn chiến thuật hôm nay của ${state.myTeamName}. Bạn chọn phát biểu thế nào?</p>

            <button class="clutch-option-btn" onclick="answerPressConference('HUMBLE', ${weWon})">
                <strong>1. 🤝 Khiêm tốn & Tôn trọng đối thủ (+$4,000 Quỹ truyền thông, Bình ổn tâm lý)</strong>
                <small>"${oppName} đã ép chúng tôi tới giới hạn. Toàn đội sẽ về xem lại băng hình để hoàn thiện hơn nữa."</small>
            </button>

            <button class="clutch-option-btn" onclick="answerPressConference('TRASHTALK', ${weWon})">
                <strong>2. 🔥 Phát ngôn Gây Sốc / Trash-Talk khuấy động giải đấu (+18,000 Fan & +15 RP mở Skin!)</strong>
                <small>"${weWon ? 'Thành thật mà nói bài vở của họ quá dễ đoán trên sa bàn của tôi!' : 'Hôm nay họ chỉ gặp may ở vài pha bắn rùa thôi, gặp lại ở Playoffs sẽ khác!'}"</small>
            </button>

            <button class="clutch-option-btn" onclick="answerPressConference('PROTECT', ${weWon})">
                <strong>3. 🛡️ Bảo vệ & Ca ngợi các học trò (+1 Điểm Kỹ Năng Sense/Mental ngẫu nhiên cho tuyển thủ)</strong>
                <small>"Mọi trách nhiệm chiến thuật thuộc về tôi, các tuyển thủ đã tuân thủ kỷ luật tuyệt vời trên sân khấu."</small>
            </button>
        </div>
    `;
}

function answerPressConference(style, weWon) {
    const modal = document.getElementById('fm-press-modal');
    if (modal) modal.style.display = 'none';
    if (!state) return;
    if (typeof state.fanBase !== 'number') state.fanBase = 125000;

    if (style === 'HUMBLE') {
        state.budget += 4000;
        state.fanBase += 5000;
        addLog(`🎙️ <strong>HỌP BÁO:</strong> Phát biểu điềm đạm của bạn được giới chuyên môn đánh giá cao (+$4,000 & +5,000 Fan).`, 'log-info');
    } else if (style === 'TRASHTALK') {
        state.rp += 15;
        state.fanBase += weWon ? 22000 : 9000;
        addLog(`🎙️ <strong>HỌP BÁO DẬY SÓNG!</strong> Màn Trash-talk của bạn viral khắp mạng xã hội VCT (+${(weWon ? 22000 : 9000).toLocaleString()} Fan & +15 RP)!`, 'log-sys');
    } else {
        const luckyP = state.roster[Math.floor(Math.random() * state.roster.length)];
        luckyP.mental = Math.min(99, luckyP.mental + 1);
        luckyP.clutch = Math.min(99, luckyP.clutch + 1);
        state.fanBase += 7500;
        addLog(`🎙️ <strong>HỌP BÁO:</strong> Các học trò cực kỳ cảm kích sự bảo vệ của HLV — <strong>${luckyP.ign}</strong> tăng +1 Mental & +1 Clutch!`, 'log-win');
    }

    saveGameData();
    updateHeader();
    renderRoster();
}

// Khởi chạy ngay lập tức
setTimeout(() => {
    renderRoster();
    injectMapAndSpikeToolbarButtons();
}, 300);
// =========================================================================
// 18. VCT 2027 GLOBAL ECOSYSTEM EXPANSION:
//     32 PARTNER TEAMS (GAM, CR, GEN, SEN, FNC...) + OPEN QUALIFIER TIER-2 CAREER MODE
//     + TOURNAMENT-FIRST ROADMAP (SEOUL -> VALENCIA -> AUSTIN) & $100K/$200K/$400K STIPENDS
// =========================================================================

// 1. CẬP NHẬT TRỤ SỞ THI ĐẤU LAN VCT 2027
Object.assign(REGIONAL_INFO, {
    "Americas": { code: "AMR", hub: "Kickoff São Paulo • VCT Americas" },
    "EMEA":     { code: "EMEA", hub: "Kickoff Berlin • VCT EMEA" },
    "Pacific":  { code: "PAC", hub: "Kickoff Bangkok • VCT Pacific" },
    "China":    { code: "CN", hub: "Kickoff Hangzhou • VCT CN" }
});

// 2. CẬP NHẬT LỘ TRÌNH GIẢI ĐẤU TOÀN CẦU "TOURNAMENT-FIRST" VCT 2027
VCT_SEASON_STAGES.length = 0;
VCT_SEASON_STAGES.push(
    {
        id: "OPEN_QUALIFIERS",
        title: "VCT Regional Open Qualifiers (Tier 2 -> VCT)",
        format: "Vòng Loại Mở 16 Tiểu Khu Vực • Bo3 Sinh Tử",
        desc: "Dành cho các đội ngoài Partner (Open/Challengers/Premier). Thắng 2 loạt Bo3 để giành vé lên VCT Kickoff kèm gói tài trợ nóng $100,000 USD từ Riot!",
        matchesCount: 2,
        stipendReward: 100000,
        nextMilestoneName: "VCT Regional Kickoff"
    },
    {
        id: "KICKOFF",
        title: "VCT 2027 Regional Kickoff (Bangkok / São Paulo / Berlin / Hangzhou)",
        format: "12 Đội (8 Partner + 4 Open) • Triple-Elimination Bo3",
        desc: "Giải duy nhất 32 đội Partner được vào thẳng. Thua 3 trận bị loại xuống nhánh Open; Top đội xuất sắc giành vé đi VALORANT Masters Seoul (+$200,000 cho đội Open)!",
        matchesCount: 3,
        stipendReward: 200000,
        nextMilestoneName: "VALORANT Masters Seoul"
    },
    {
        id: "MASTERS_SEOUL",
        title: "VALORANT Masters Seoul 2027 (Hàn Quốc)",
        format: "12 Đội Quốc Tế • Swiss Stage & Double-Elimination Bo3",
        desc: "Giải quốc tế đầu tiên trong năm tại Seoul quy tụ 12 đại diện xuất sắc nhất từ 4 khu vực!",
        matchesCount: 3,
        stipendReward: 0
    },
    {
        id: "STAGE_1",
        title: "VCT Stage 1 Open Playoffs & Stage 1 Cup",
        format: "12 Đội Mỗi Khu Vực • Double-Elimination Cup Bo3",
        desc: "Không còn suất mặc định! Các đội Partner và Open cạnh tranh sòng phẳng tại Stage 1 Cup để tranh 3 tấm vé bay sang Tây Ban Nha dự Masters Valencia!",
        matchesCount: 3,
        stipendReward: 200000,
        nextMilestoneName: "VALORANT Masters Valencia"
    },
    {
        id: "MASTERS_VALENCIA",
        title: "VALORANT Masters Valencia 2027 (Tây Ban Nha)",
        format: "12 Đội Quốc Tế • Swiss Stage & Playoffs Bo3",
        desc: "Đại chiến quốc tế giữa mùa tại Valencia. Hạt giống số 1 được quyền tự chọn đối thủ ở Tứ kết!",
        matchesCount: 3,
        stipendReward: 0
    },
    {
        id: "STAGE_2",
        title: "VCT Stage 2 Open Playoffs & Stage 2 Cup",
        format: "12 Đội Khu Vực • Cuộc Đua Điểm Championship Points",
        desc: "Chặng quyết định chọn ra Top 2 đội Stage 2 Cup và 2 đội cao điểm Championship Points nhất mỗi khu vực tiến vào Chung Kết Thế Giới tại Mỹ (+$400,000 cho đội Open)!",
        matchesCount: 3,
        stipendReward: 400000,
        nextMilestoneName: "VALORANT Champions Austin"
    },
    {
        id: "CHAMPIONS_AUSTIN",
        title: "VALORANT Champions Austin 2027 (Texas, Hoa Kỳ)",
        format: "16 Đội Mạnh Nhất Hành Tinh • GSL Groups & Playoffs",
        desc: "Đỉnh cao danh vọng thế giới tại Austin, Texas! Giành cúp Vô Địch Thế Giới VCT 2027!",
        matchesCount: 4,
        stipendReward: 0
    }
);

// Hàm tạo nhanh cấu trúc 5 tuyển thủ chuẩn chỉ số cho toàn bộ 32 đội Partner & các đội Open nổi tiếng
function buildRoster2027(list) {
    // list: [[ign, role, agents, aim, sense, mental, clutch, val], ...]
    return list.map(item => ({
        ign: item[0], role: item[1], agents: item[2],
        aim: item[3], sense: item[4], mental: item[5], clutch: item[6], value: item[7]
    }));
}

const ALL_VCT_2027_TEAMS = [
    // ==================== VCT PACIFIC (8 PARTNER + 2 OPEN CHALLENGERS) ====================
    {
        id: "gam", name: "GAM Esports", tag: "GAM", region: "Pacific", tier: "PARTNER", bestMap: "Lotus", budget: 175000,
        players: buildRoster2027([
            ["Nhatthong2k", "Duelist",    "Jett, Raze, Waylay",   93, 88, 90, 91, 56000],
            ["Crazyguy",    "Initiator",  "Sova, Tejo, Fade",     91, 95, 94, 94, 60000],
            ["P1nA",        "Initiator",  "KAY/O, Breach, Skye",  91, 91, 91, 90, 52000],
            ["Suka",        "Controller", "Omen, Viper, Miks",    90, 93, 92, 92, 53000],
            ["YesicaN",     "Sentinel",   "Cypher, Killjoy, Veto",92, 92, 92, 93, 55000]
        ])
    },
    {
        id: "prx", name: "Paper Rex", tag: "PRX", region: "Pacific", tier: "PARTNER", bestMap: "Lotus", budget: 200000,
        players: buildRoster2027([
            ["something", "Duelist",    "Jett, Waylay, Yoru",   96, 89, 92, 93, 70000],
            ["Jinggg",    "Duelist",    "Raze, Phoenix, Neon",  95, 88, 92, 91, 66000],
            ["f0rsakeN",  "Initiator",  "KAY/O, Tejo, Sova",    94, 96, 94, 95, 71000],
            ["mindfreak", "Controller", "Omen, Astra, Viper",   90, 94, 95, 96, 61000],
            ["d4v41",     "Sentinel",   "Vyse, Veto, Killjoy",  91, 94, 94, 94, 62000]
        ])
    },
    {
        id: "t1", name: "T1", tag: "T1", region: "Pacific", tier: "PARTNER", bestMap: "Haven", budget: 205000,
        players: buildRoster2027([
            ["BuZz",   "Duelist",    "Jett, Raze, Hush",     95, 91, 92, 92, 67000],
            ["iZu",    "Duelist",    "Yoru, Iso, Waylay",    93, 90, 91, 90, 58000],
            ["stax",   "Initiator",  "Breach, Sova, Tejo",   90, 96, 95, 94, 61000],
            ["Sylvan", "Controller", "Omen, Astra, Clove",   91, 93, 92, 92, 57000],
            ["Meteor", "Sentinel",   "Killjoy, Veto, Cypher",96, 92, 94, 95, 69000]
        ])
    },
    {
        id: "geng", name: "Gen.G", tag: "GEN", region: "Pacific", tier: "PARTNER", bestMap: "Ascent", budget: 205000,
        players: buildRoster2027([
            ["t3xture",  "Duelist",    "Jett, Raze, Neon",     97, 91, 94, 95, 74000],
            ["Munchkin", "Initiator",  "KAY/O, Viper, Skye",   92, 97, 96, 95, 68000],
            ["Karon",    "Controller", "Omen, Astra, Miks",    95, 94, 95, 96, 70000],
            ["yoman",    "Initiator",  "Sova, Fade, Breach",   90, 94, 93, 92, 57000],
            ["Foxy9",    "Sentinel",   "Killjoy, Cypher, Veto",93, 90, 91, 92, 58000]
        ])
    },
    {
        id: "cr", name: "Crazy Raccoon", tag: "CR", region: "Pacific", tier: "PARTNER", bestMap: "Bind", budget: 185000,
        players: buildRoster2027([
            ["Meiy",      "Duelist",    "Jett, Neon, Raze",     96, 90, 93, 94, 68000],
            ["neth",      "Initiator",  "KAY/O, Raze, Breach",  91, 94, 93, 93, 58000],
            ["popogachi", "Initiator",  "Sova, Fade, Gekko",    92, 92, 91, 92, 56000],
            ["makiba",    "Controller", "Omen, Viper, Astra",   91, 93, 92, 92, 55000],
            ["Medusa",    "Sentinel",   "Cypher, Killjoy, Vyse",92, 92, 92, 93, 56000]
        ])
    },
    {
        id: "zeta", name: "ZETA DIVISION", tag: "ZETA", region: "Pacific", tier: "PARTNER", bestMap: "Ascent", budget: 190000,
        players: buildRoster2027([
            ["Dep",       "Duelist",    "Jett, Hush, Yoru",     95, 89, 91, 92, 64000],
            ["SugarZ3ro", "Controller", "Omen, Astra, Miks",    93, 95, 94, 95, 65000],
            ["CLZ",       "Initiator",  "Sova, KAY/O, Fade",    90, 93, 92, 91, 55000],
            ["SyouTa",    "Sentinel",   "Cypher, Killjoy, Veto",93, 91, 91, 92, 58000],
            ["Xdll",      "Initiator",  "Fade, Breach, Tejo",   90, 91, 90, 90, 53000]
        ])
    },
    {
        id: "rrq", name: "Rex Regum Qeon", tag: "RRQ", region: "Pacific", tier: "PARTNER", bestMap: "Abyss", budget: 180000,
        players: buildRoster2027([
            ["Jemkin",   "Duelist",    "Jett, Waylay, Raze",   95, 89, 91, 92, 63000],
            ["monyet",   "Controller", "Omen, Clove, Astra",   93, 92, 92, 92, 59000],
            ["Estrella", "Initiator",  "Sova, Breach, KAY/O",  89, 94, 93, 92, 54000],
            ["Kushy",    "Initiator",  "Fade, Tejo, Gekko",    92, 91, 91, 91, 55000],
            ["xffero",   "Sentinel",   "Cypher, Vyse, Killjoy",91, 92, 92, 93, 55000]
        ])
    },
    {
        id: "fs", name: "FULL SENSE", tag: "FS", region: "Pacific", tier: "PARTNER", bestMap: "Bind", budget: 180000,
        players: buildRoster2027([
            ["JohnOlsen", "Duelist",    "Jett, Raze, Neon",     93, 89, 91, 91, 57000],
            ["PTC",       "Initiator",  "KAY/O, Breach, Tejo",  91, 94, 93, 92, 56000],
            ["sScary",    "Controller", "Omen, Viper, Astra",   92, 95, 94, 96, 62000],
            ["foxz",      "Initiator",  "Sova, Fade, Skye",     90, 92, 91, 91, 53000],
            ["Leviathan", "Sentinel",   "Cypher, Killjoy, Veto",91, 91, 91, 91, 53000]
        ])
    },
    {
        id: "drx_open", name: "DRX (Open Qualifier)", tag: "DRX", region: "Pacific", tier: "OPEN", bestMap: "Abyss", budget: 85000,
        players: buildRoster2027([
            ["HYUNMIN",   "Duelist",    "Jett, Waylay, Raze",   94, 88, 90, 91, 59000],
            ["MaKo",      "Controller", "Omen, Viper, Astra",   93, 97, 95, 96, 68000],
            ["Flashback", "Sentinel",   "Cypher, Veto, Vyse",   94, 91, 92, 93, 61000],
            ["free1ng",   "Initiator",  "Tejo, KAY/O, Sova",    92, 93, 92, 91, 56000],
            ["BeYN",      "Initiator",  "Fade, Sova, Breach",   90, 92, 91, 91, 53000]
        ])
    },
    {
        id: "ns_open", name: "Nongshim RedForce (Open)", tag: "NS", region: "Pacific", tier: "OPEN", bestMap: "Haven", budget: 75000,
        players: buildRoster2027([
            ["Dambi",   "Duelist",    "Neon, Jett, Waylay",   94, 89, 91, 91, 58000],
            ["Ivy",     "Initiator",  "Sova, Fade, Tejo",     91, 92, 91, 91, 54000],
            ["Margaret","Controller", "Omen, Miks, Viper",    91, 92, 91, 92, 54000],
            ["Persia",  "Controller", "Astra, Brimstone, Omen",90, 92, 91, 91, 52000],
            ["Francis", "Sentinel",   "Cypher, Veto, Killjoy",91, 91, 91, 92, 53000]
        ])
    },

    // ==================== VCT AMERICAS (8 PARTNER + 2 OPEN CHALLENGERS) ====================
    {
        id: "loud", name: "LOUD (ĐKVĐ Champions)", tag: "LOUD", region: "Americas", tier: "PARTNER", bestMap: "Ascent", budget: 220000,
        players: buildRoster2027([
            ["dgzin",    "Duelist",    "Jett, Neon, Hush",     96, 91, 95, 94, 71000],
            ["cauanzin", "Initiator",  "Sova, Breach, Tejo",   95, 95, 95, 95, 70000],
            ["pANcada",  "Controller", "Omen, Miks, Astra",    93, 96, 96, 97, 70000],
            ["luk xo",   "Sentinel",   "Veto, Vyse, Cypher",   97, 95, 96, 98, 76000],
            ["v1nny",    "Initiator",  "KAY/O, Gekko, Fade",   90, 96, 95, 93, 59000]
        ])
    },
    {
        id: "sen", name: "Sentinels", tag: "SEN", region: "Americas", tier: "PARTNER", bestMap: "Sunset", budget: 215000,
        players: buildRoster2027([
            ["zekken",   "Duelist",    "Raze, Neon, Jett",     97, 93, 95, 95, 75000],
            ["N4RRATE",  "Initiator",  "Fade, Sova, Gekko",    95, 93, 93, 94, 67000],
            ["bang",     "Controller", "Omen, Astra, Viper",   93, 94, 94, 95, 64000],
            ["johnqt",   "Sentinel",   "Cypher, Veto, Vyse",   91, 97, 96, 96, 68000],
            ["Zellsis",  "Initiator",  "KAY/O, Breach, Vyse",  90, 94, 96, 94, 60000]
        ])
    },
    {
        id: "g2", name: "G2 Esports", tag: "G2", region: "Americas", tier: "PARTNER", bestMap: "Abyss", budget: 210000,
        players: buildRoster2027([
            ["jawgemo", "Duelist",    "Raze, Hush, Waylay",   96, 92, 94, 94, 69000],
            ["trent",   "Initiator",  "Tejo, Sova, Fade",     94, 95, 94, 94, 66000],
            ["valyn",   "Controller", "Omen, Astra, Miks",    92, 97, 96, 95, 68000],
            ["JonahP",  "Initiator",  "KAY/O, Breach, Viper", 91, 95, 94, 94, 61000],
            ["leaf",    "Sentinel",   "Veto, Cypher, Chamber",95, 94, 94, 95, 68000]
        ])
    },
    {
        id: "nrg", name: "NRG", tag: "NRG", region: "Americas", tier: "PARTNER", bestMap: "Bind", budget: 200000,
        players: buildRoster2027([
            ["mada",   "Duelist",    "Jett, Raze, Waylay",   94, 90, 91, 91, 61000],
            ["Ethan",  "Initiator",  "KAY/O, Skye, Breach",  92, 96, 95, 95, 66000],
            ["s0m",    "Controller", "Omen, Clove, Harbor",  94, 94, 93, 94, 65000],
            ["brawk",  "Initiator",  "Sova, Gekko, Tejo",    92, 92, 92, 92, 57000],
            ["FNS",    "Sentinel",   "Killjoy, Cypher, Vyse",86, 98, 96, 93, 58000]
        ])
    },
    {
        id: "lev", name: "Leviatán", tag: "LEV", region: "Americas", tier: "PARTNER", bestMap: "Lotus", budget: 200000,
        players: buildRoster2027([
            ["Demon1",  "Duelist",    "Jett, Iso, Chamber",   97, 92, 95, 96, 73000],
            ["kiNgg",   "Controller", "Viper, Omen, Miks",    94, 96, 95, 95, 69000],
            ["C0M",     "Initiator",  "Sova, Fade, Gekko",    90, 94, 94, 95, 61000],
            ["tex",     "Sentinel",   "Chamber, Killjoy, Veto",94, 91, 92, 93, 62000],
            [" Rossy",  "Initiator",  "KAY/O, Breach, Skye",  91, 93, 92, 92, 57000]
        ])
    },
    {
        id: "100t", name: "100 Thieves", tag: "100T", region: "Americas", tier: "PARTNER", bestMap: "Bind", budget: 195000,
        players: buildRoster2027([
            ["Cryocells","Duelist",   "Jett, Chamber, Iso",   95, 91, 92, 93, 66000],
            ["Asuna",   "Duelist",    "Raze, KAY/O, Gekko",   93, 92, 93, 91, 61000],
            ["eeiu",    "Initiator",  "Fade, Sova, Tejo",     93, 95, 94, 95, 64000],
            ["zander",  "Controller", "Omen, Astra, Viper",   92, 94, 93, 93, 60000],
            ["Boostio", "Sentinel",   "Killjoy, Cypher, Veto",90, 96, 95, 93, 62000]
        ])
    },
    {
        id: "kru", name: "KRÜ Esports", tag: "KRU", region: "Americas", tier: "PARTNER", bestMap: "Haven", budget: 185000,
        players: buildRoster2027([
            ["keznit",  "Duelist",    "Raze, Jett, Reyna",    96, 90, 93, 94, 67000],
            ["Mazino",  "Initiator",  "KAY/O, Harbor, Breach",92, 94, 93, 93, 60000],
            ["Melser",  "Controller", "Omen, Astra, Viper",   90, 94, 94, 94, 58000],
            ["Shyy",    "Sentinel",   "Killjoy, Cypher, Vyse",92, 92, 92, 93, 58000],
            ["adverso", "Initiator",  "Sova, Fade, Tejo",     90, 92, 91, 91, 54000]
        ])
    },
    {
        id: "mibr", name: "MIBR", tag: "MIBR", region: "Americas", tier: "PARTNER", bestMap: "Sunset", budget: 195000,
        players: buildRoster2027([
            ["aspas",   "Duelist",    "Jett, Raze, Waylay",   99, 94, 96, 98, 82000],
            ["nzr",     "Initiator",  "Sova, Breach, KAY/O",  91, 94, 93, 93, 59000],
            ["cortezia","Sentinel",   "Cypher, Vyse, Killjoy",93, 91, 91, 92, 57000],
            ["xenom",   "Controller", "Omen, Astra, Clove",   92, 92, 91, 92, 56000],
            ["artzin",  "Initiator",  "Gekko, KAY/O, Tejo",   91, 92, 91, 91, 55000]
        ])
    },
    {
        id: "c9_open", name: "Cloud9 (Open Qualifier)", tag: "C9", region: "Americas", tier: "OPEN", bestMap: "Lotus", budget: 80000,
        players: buildRoster2027([
            ["OXY",     "Duelist",    "Jett, Raze, Neon",     96, 89, 91, 92, 65000],
            ["Xeppaa",  "Initiator",  "KAY/O, Skye, Fade",    91, 92, 91, 91, 55000],
            ["v1c",     "Controller", "Omen, Clove, Astra",   92, 92, 91, 92, 55000],
            ["neT",     "Sentinel",   "Viper, Killjoy, Cypher",90, 93, 92, 92, 53000],
            ["mitch",   "Initiator",  "Sova, Breach, Killjoy",89, 94, 93, 92, 53000]
        ])
    },

    // ==================== VCT EMEA (8 PARTNER + 2 OPEN CHALLENGERS) ====================
    {
        id: "fnc", name: "Fnatic", tag: "FNC", region: "EMEA", tier: "PARTNER", bestMap: "Lotus", budget: 215000,
        players: buildRoster2027([
            ["kaajak",    "Duelist",    "Jett, Yoru, Waylay",   95, 90, 92, 92, 64000],
            ["Chronicle", "Initiator",  "Sova, Breach, Viper",  94, 97, 96, 96, 72000],
            ["Leo",       "Initiator",  "Fade, Sova, Skye",     94, 98, 97, 98, 75000],
            ["Boaster",   "Controller", "Omen, Astra, Brimstone",86, 99, 96, 93, 62000],
            ["Alfajer",   "Sentinel",   "Killjoy, Cypher, Iso", 98, 93, 95, 97, 76000]
        ])
    },
    {
        id: "vit", name: "Team Vitality (Á Quân TG)", tag: "VIT", region: "EMEA", tier: "PARTNER", bestMap: "Bind", budget: 215000,
        players: buildRoster2027([
            ["Derke",    "Duelist",    "Jett, Raze, Waylay",   97, 93, 95, 95, 74000],
            ["Less",     "Sentinel",   "Viper, Killjoy, Cypher",96, 95, 95, 97, 74000],
            ["trexx",    "Initiator",  "Sova, Fade, Gekko",    94, 94, 93, 94, 65000],
            ["Sayf",     "Initiator",  "KAY/O, Tejo, Skye",    94, 95, 94, 94, 66000],
            ["Kicks",    "Controller", "Omen, Clove, Astra",   91, 93, 92, 92, 58000]
        ])
    },
    {
        id: "th", name: "Team Heretics", tag: "TH", region: "EMEA", tier: "PARTNER", bestMap: "Sunset", budget: 210000,
        players: buildRoster2027([
            ["MiniBoo", "Duelist",    "Neon, Raze, Yoru",     96, 91, 93, 93, 69000],
            ["RieNs",   "Initiator",  "Sova, Fade, Gekko",    95, 94, 94, 95, 68000],
            ["Wo0t",    "Initiator",  "KAY/O, Jett, Tejo",    96, 93, 94, 95, 70000],
            ["Boo",     "Controller", "Omen, Astra, Viper",   89, 96, 95, 94, 61000],
            ["benjyfishy","Sentinel", "Cypher, Killjoy, Vyse",94, 93, 95, 96, 66000]
        ])
    },
    {
        id: "tl", name: "Team Liquid", tag: "TL", region: "EMEA", tier: "PARTNER", bestMap: "Ascent", budget: 195000,
        players: buildRoster2027([
            ["Keiko",   "Duelist",    "Jett, Raze, Omen",     94, 91, 92, 93, 62000],
            ["nAts",    "Sentinel",   "Cypher, Viper, Veto",  94, 97, 97, 98, 72000],
            ["paTiTek", "Initiator",  "KAY/O, Gekko, Breach", 91, 93, 94, 93, 58000],
            ["kamo",    "Duelist",    "Waylay, Yoru, Jett",   94, 89, 90, 91, 59000],
            ["kamyk",   "Controller", "Omen, Astra, Miks",    91, 92, 92, 92, 56000]
        ])
    },
    {
        id: "kc", name: "Karmine Corp", tag: "KC", region: "EMEA", tier: "PARTNER", bestMap: "Abyss", budget: 195000,
        players: buildRoster2027([
            ["marteen",  "Duelist",    "Jett, Yoru, Neon",     95, 90, 92, 92, 63000],
            ["SUYGETSU", "Sentinel",   "Cypher, Veto, Viper",  95, 94, 94, 96, 67000],
            ["avez",     "Initiator",  "Breach, KAY/O, Gekko", 92, 92, 91, 91, 56000],
            ["Elite",    "Sentinel",   "Killjoy, Vyse, Cypher",92, 91, 91, 92, 56000],
            ["Saadhak",  "Controller", "Omen, KAY/O, Viper",   89, 99, 98, 96, 68000]
        ])
    },
    {
        id: "fut", name: "FUT Esports", tag: "FUT", region: "EMEA", tier: "PARTNER", bestMap: "Bind", budget: 190000,
        players: buildRoster2027([
            ["xeus",      "Duelist",    "Jett, Raze, Iso",      96, 90, 92, 93, 64000],
            ["cNed",      "Duelist",    "Jett, Chamber, Yoru",  95, 91, 92, 93, 63000],
            ["qRaxs",     "Initiator",  "KAY/O, Gekko, Fade",   92, 92, 92, 92, 57000],
            ["ATA KAPTAN","Controller", "Omen, Viper, Brimstone",91, 94, 93, 94, 59000],
            ["yetujey",   "Sentinel",   "Cypher, Killjoy, Veto",94, 92, 93, 94, 61000]
        ])
    },
    {
        id: "bbl", name: "BBL Esports", tag: "BBL", region: "EMEA", tier: "PARTNER", bestMap: "Ascent", budget: 185000,
        players: buildRoster2027([
            ["LewN",    "Duelist",    "Jett, Neon, Hush",     94, 90, 91, 91, 60000],
            ["Jamppi",  "Initiator",  "Sova, KAY/O, Breach",  92, 95, 94, 93, 61000],
            ["PROFEK",  "Controller", "Omen, Astra, Clove",   92, 92, 92, 92, 57000],
            ["sociablEE","Initiator", "Fade, Tejo, Skye",     91, 91, 91, 91, 54000],
            ["chiwa",   "Sentinel",   "Cypher, Vyse, Killjoy",93, 92, 92, 93, 58000]
        ])
    },
    {
        id: "m8", name: "Gentle Mates", tag: "M8", region: "EMEA", tier: "PARTNER", bestMap: "Haven", budget: 185000,
        players: buildRoster2027([
            ["Click",   "Duelist",    "Jett, Raze, Waylay",   93, 89, 90, 91, 56000],
            ["Zyppan",  "Initiator",  "Raze, KAY/O, Fade",    93, 92, 92, 92, 59000],
            ["RobbieBk","Initiator",  "Sova, Breach, Skye",   90, 94, 93, 92, 55000],
            ["kAdavra", "Controller", "Omen, Viper, Astra",   91, 92, 91, 92, 55000],
            ["Minny",   "Sentinel",   "Killjoy, Cypher, Veto",92, 91, 91, 92, 56000]
        ])
    },
    {
        id: "navi_open", name: "NAVI (Open Qualifier)", tag: "NAVI", region: "EMEA", tier: "OPEN", bestMap: "Ascent", budget: 80000,
        players: buildRoster2027([
            ["koalanoob","Duelist",   "Jett, Omen, Raze",     93, 90, 91, 92, 57000],
            ["Shao",    "Controller", "Omen, Fade, Astra",    94, 95, 95, 97, 65000],
            ["ANGE1",   "Controller", "Omen, Brimstone, Viper",87, 97, 95, 91, 54000],
            ["hiro",    "Sentinel",   "Cypher, Killjoy, Fade",93, 92, 93, 94, 59000],
            ["Ruxic",   "Initiator",  "KAY/O, Sova, Breach",  92, 91, 91, 91, 55000]
        ])
    },

    // ==================== VCT CHINA (8 PARTNER + 2 GUEST VISITOR) ====================
    {
        id: "edg", name: "EDward Gaming", tag: "EDG", region: "China", tier: "PARTNER", bestMap: "Sunset", budget: 215000,
        players: buildRoster2027([
            ["ZmjjKK",  "Duelist",    "Jett, Neon, Raze",     98, 92, 96, 97, 79000],
            ["S1Mon",   "Initiator",  "KAY/O, Breach, Fade",  90, 95, 94, 93, 60000],
            ["Smoggy",  "Controller", "Omen, Clove, Astra",   94, 94, 95, 95, 66000],
            ["CHICHOO", "Sentinel",   "Cypher, Viper, Veto",  94, 95, 96, 97, 69000],
            ["nobody",  "Initiator",  "Sova, Tejo, Gekko",    91, 95, 94, 94, 62000]
        ])
    },
    {
        id: "blg", name: "Bilibili Gaming", tag: "BLG", region: "China", tier: "PARTNER", bestMap: "Lotus", budget: 195000,
        players: buildRoster2027([
            ["whzy",     "Duelist",    "Raze, Jett, Neon",     95, 90, 93, 93, 65000],
            ["Knight",   "Initiator",  "Fade, Gekko, Sova",    92, 92, 92, 92, 58000],
            ["Levius",   "Sentinel",   "Cypher, Vyse, Killjoy",92, 91, 92, 92, 57000],
            ["nephh",    "Initiator",  "KAY/O, Breach, Skye",  91, 94, 93, 92, 58000],
            ["rushia",   "Controller", "Omen, Viper, Miks",    91, 92, 91, 92, 55000]
        ])
    },
    {
        id: "te", name: "Trace Esports", tag: "TE", region: "China", tier: "PARTNER", bestMap: "Bind", budget: 190000,
        players: buildRoster2027([
            ["Kai",      "Duelist",    "Jett, Chamber, Waylay",94, 90, 92, 93, 61000],
            ["FengF",    "Duelist",    "Raze, Cypher, Killjoy",93, 91, 92, 92, 59000],
            ["heybay",   "Initiator",  "KAY/O, Viper, Breach", 90, 94, 94, 93, 58000],
            ["LuoK1ng",  "Controller", "Omen, Astra, Brimstone",92, 93, 93, 94, 59000],
            ["biank",    "Initiator",  "Sova, Fade, Tejo",     92, 93, 92, 93, 58000]
        ])
    },
    {
        id: "xlg", name: "Xi Lai Gaming", tag: "XLG", region: "China", tier: "PARTNER", bestMap: "Haven", budget: 185000,
        players: buildRoster2027([
            ["Rarga",    "Duelist",    "Jett, Neon, Raze",     95, 89, 92, 92, 62000],
            ["happywei", "Sentinel",   "Cypher, Vyse, Viper",  93, 92, 92, 93, 58000],
            ["Viva",     "Initiator",  "Sova, Fade, Tejo",     91, 93, 92, 92, 56000],
            ["coconut",  "Initiator",  "Breach, KAY/O, Gekko", 90, 92, 91, 91, 53000],
            ["MarT1n",   "Controller", "Omen, Astra, Clove",   91, 92, 91, 91, 54000]
        ])
    },
    {
        id: "jdg", name: "JD Gaming", tag: "JDG", region: "China", tier: "PARTNER", bestMap: "Ascent", budget: 190000,
        players: buildRoster2027([
            ["stew",     "Duelist",    "Yoru, Jett, Waylay",   95, 90, 91, 92, 62000],
            ["jkuro",    "Controller", "Omen, Viper, Astra",   92, 92, 92, 92, 57000],
            ["Z1yan",    "Sentinel",   "Cypher, Killjoy, Veto",92, 91, 91, 92, 56000],
            ["MrCANI",   "Initiator",  "Sova, Breach, KAY/O",  90, 92, 91, 91, 54000],
            ["Babyblue", "Initiator",  "Fade, Gekko, Tejo",    91, 91, 91, 91, 54000]
        ])
    },
    {
        id: "ag", name: "All Gamers", tag: "AG", region: "China", tier: "PARTNER", bestMap: "Pearl", budget: 180000,
        players: buildRoster2027([
            ["Spitfires","Duelist",    "Jett, Raze, Neon",     92, 89, 90, 90, 54000],
            ["deLb",     "Sentinel",   "Cypher, Killjoy, Vyse",92, 91, 91, 92, 55000],
            ["K1ra",     "Controller", "Omen, Astra, Miks",    91, 91, 90, 91, 53000],
            ["bunt",     "Initiator",  "Sova, Fade, Skye",     90, 91, 90, 90, 52000],
            ["monk",     "Initiator",  "KAY/O, Breach, Gekko", 89, 92, 91, 90, 51000]
        ])
    },
    {
        id: "tyloo", name: "TYLOO", tag: "TYL", region: "China", tier: "PARTNER", bestMap: "Bind", budget: 180000,
        players: buildRoster2027([
            ["Ninebody", "Duelist",    "Jett, Raze, Iso",      93, 89, 90, 91, 56000],
            ["hfmi0dzjc9z7","Initiator","Sova, Tejo, Fade",    92, 91, 90, 91, 55000],
            ["Eren",     "Controller", "Omen, Viper, Clove",   91, 91, 91, 91, 53000],
            ["slowly",   "Initiator",  "KAY/O, Breach, Skye",  91, 92, 92, 92, 55000],
            ["Coldfish", "Sentinel",   "Killjoy, Cypher, Veto",90, 91, 90, 91, 52000]
        ])
    },
    {
        id: "wbg", name: "Weibo Gaming", tag: "WBG", region: "China", tier: "PARTNER", bestMap: "Haven", budget: 185000,
        players: buildRoster2027([
            ["Life",     "Duelist",    "Jett, Neon, Yoru",     95, 88, 91, 92, 62000],
            ["BerLIN",   "Controller", "Omen, Harbor, Astra",  91, 96, 95, 93, 60000],
            ["ayoM",     "Initiator",  "Sova, Fade, Breach",   91, 91, 91, 91, 54000],
            ["pl1xx",    "Initiator",  "KAY/O, Gekko, Skye",   91, 92, 91, 91, 54000],
            ["Yuicaw",   "Sentinel",   "Cypher, Killjoy, Chamber",92, 91, 92, 92, 56000]
        ])
    },
    {
        id: "drg_guest", name: "Dragon Ranger Gaming (CN Guest)", tag: "DRG", region: "China", tier: "GUEST", bestMap: "Ascent", budget: 110000,
        players: buildRoster2027([
            ["vo0kashu", "Sentinel",   "Cypher, Veto, Chamber",96, 93, 94, 96, 68000],
            ["TvirusLuke","Duelist",   "Jett, Raze, Waylay",   93, 89, 90, 91, 57000],
            ["Nicc",     "Initiator",  "KAY/O, Breach, Gekko", 90, 93, 92, 92, 55000],
            ["Shion7",   "Initiator",  "Sova, Fade, Tejo",     91, 91, 91, 91, 53000],
            ["Cangshu",  "Controller", "Omen, Viper, Astra",   90, 92, 91, 91, 53000]
        ])
    },
    {
        id: "nova_guest", name: "Nova Esports (CN Guest)", tag: "NOVA", region: "China", tier: "GUEST", bestMap: "Lotus", budget: 110000,
        players: buildRoster2027([
            ["SWERL",    "Duelist",    "Raze, Jett, Neon",     95, 89, 92, 92, 62000],
            ["cb",       "Initiator",  "Sova, Fade, Gekko",    92, 91, 91, 91, 55000],
            ["GuanG",    "Sentinel",   "Cypher, Killjoy, Vyse",92, 91, 91, 92, 55000],
            ["o0o0o",    "Initiator",  "KAY/O, Breach, Tejo",  90, 92, 91, 91, 53000],
            ["OBONE",    "Controller", "Omen, Astra, Viper",   90, 92, 91, 91, 53000]
        ])
    }
];

// Ghi đè kho dữ liệu đội tuyển bằng toàn bộ 38 đội VCT 2027 (32 Partner + 6 Open/Guest nổi bật)
VCT_2026_TEAMS.length = 0;
ALL_VCT_2027_TEAMS.forEach(t => VCT_2026_TEAMS.push(t));

// =========================================================================
// 3. NÂNG CẤP MODAL CHỌN ĐỘI: HIỂN THỊ 32 PARTNER + NÚT TẠO ĐỘI KHỞI NGHIỆP TIER 2 (OPEN QUALIFIER)
// =========================================================================
renderFranchiseModal = function(regionFilter) {
    const grid = document.getElementById('franchise-selection-grid');
    if (!grid) return;

    const list = regionFilter === 'ALL'
        ? VCT_2026_TEAMS
        : (regionFilter === 'OPEN_ONLY' ? VCT_2026_TEAMS.filter(t => t.tier !== 'PARTNER') : VCT_2026_TEAMS.filter(t => t.region === regionFilter));

    // Thẻ Đặc Biệt đầu tiên: TỰ TẠO CLB KHỞI NGHIỆP TỪ VÒNG LOẠI MỞ (ROAD TO VCT • TIER 2 -> CHAMPIONS)
    const customOpenCardHtml = `
        <div class="team-pick-card" style="border:2px dashed var(--val-gold); background:linear-gradient(180deg, #1b2418 0%, #111922 100%);" onclick="startCustomOpenQualifierClub()">
            <div>
                <div style="display:flex; justify-content:space-between; align-items:center;">
                    <span class="role-tag" style="background:var(--val-gold); color:#000;">🚀 CHẾ ĐỘ KHỞI NGHIỆP TIER 2</span>
                    <strong style="color:var(--val-cyan);">~85.0 OVR</strong>
                </div>
                <h3 style="color:#fff; margin:8px 0;">+ TẠO ĐỘI OPEN QUALIFIER MỚI</h3>
                <p style="font-size:0.79rem; color:#dce6f0; margin-bottom:8px;">
                    Tự đặt tên CLB & chọn khu vực (ví dụ Việt Nam / Pacific). Khởi đầu với <strong>$45,000</strong> từ Vòng Loại Mở, săn thưởng nóng Riot: <strong>+$100K</strong> (lên Kickoff), <strong>+$200K</strong> (lên Masters), <strong>+$400K</strong> (lên Champions)!
                </p>
            </div>
            <div style="display:flex; justify-content:space-between; font-size:0.75rem; color:var(--val-gold); border-top:1px solid rgba(229,184,75,0.3); padding-top:7px; font-weight:800;">
                <span>Vốn khởi điểm: $45,000</span>
                <span>Bấm để Khởi Nghiệp →</span>
            </div>
        </div>
    `;

    const teamCardsHtml = list.map(t => {
        const isPartner = t.tier === "PARTNER";
        const badgeBg = isPartner ? "var(--val-red)" : (t.tier === "GUEST" ? "#8c7ae6" : "#e67e22");
        const tierLabel = isPartner ? `VCT ${t.region} PARTNER` : (t.tier === "GUEST" ? `VCT CN GUEST` : `OPEN QUALIFIER (${t.region})`);
        return `
            <div class="team-pick-card" onclick="selectFranchiseTeam('${t.id}')">
                <div>
                    <div style="display:flex; justify-content:space-between; align-items:center;">
                        <span class="role-tag" style="background:${badgeBg};">${tierLabel}</span>
                        <strong style="color:var(--val-gold);">${calcRosterOVR(t.players, [])} OVR</strong>
                    </div>
                    <h3 style="color:white; margin:8px 0;">${t.name} (${t.tag})</h3>
                    <p style="font-size:0.79rem; color:var(--val-teal); margin-bottom:8px;">${t.players.map(p => p.ign).join(', ')}</p>
                </div>
                <div style="display:flex; justify-content:space-between; font-size:0.75rem; color:#8c9fb3; border-top:1px solid var(--val-border); padding-top:7px;">
                    <span>Quỹ: $${t.budget.toLocaleString()}</span>
                    <span>${isPartner ? 'Vào thẳng Kickoff' : 'Đấu từ Open (+Stipend)'}</span>
                </div>
            </div>
        `;
    }).join('');

    grid.innerHTML = customOpenCardHtml + teamCardsHtml;
};

// Chọn Đội Partner (vào thẳng Stage 1: KICKOFF) hoặc Đội Open Qualifier có sẵn (bắt đầu từ Stage 0: OPEN_QUALIFIERS!)
selectFranchiseTeam = function(id) {
    const all = JSON.parse(JSON.stringify(VCT_2026_TEAMS));
    const chosen = all.find(t => t.id === id);
    if (!chosen) return;

    const isOpenTeam = chosen.tier === "OPEN";
    state = {
        myTeamId: chosen.id,
        myTeamName: chosen.name.replace(" (Open Qualifier)", "").replace(" (Open)", ""),
        myTeamTag: chosen.tag,
        myRegion: chosen.region,
        myTeamTier: chosen.tier || "PARTNER", // PARTNER | GUEST | OPEN
        budget: chosen.budget,
        rp: isOpenTeam ? 90 : 180,
        vctPoints: 0,
        // Đội Partner/Guest được đặc cách vào thẳng Kickoff (index 1); Đội Open phải leo từ Open Qualifiers (index 0)!
        stageIndex: isOpenTeam ? 0 : 1,
        stageMatchesPlayed: 0,
        kickoffStrikes: 0,
        transferWindowOpen: true,
        vodAnalyzed: false,
        roster: chosen.players,
        aiTeams: all.filter(t => t.id !== id).map(t => ({ ...t, wins: 0, losses: 0, pts: 0 })),
        skins: JSON.parse(JSON.stringify(DEFAULT_SKINS)),
        ourRecord: { wins: 0, losses: 0 },
        stipendsEarnedTotal: 0,
        match: null
    };

    document.getElementById('team-select-modal').style.display = 'none';
    saveGameData();
    renderAll();
    setupNewMatch();
};

// Tự tạo Đội Tuyển Open Qualifier Của Riêng Bạn (Ví dụ đội Việt Nam / Challengers leo lên VCT)
function startCustomOpenQualifierClub() {
    const clubName = prompt("Nhập tên Đội Tuyển Khởi Nghiệp của bạn (Ví dụ: Fancy United, Saigon Phantom, Rapid Lofi...):", "Fancy United Esports");
    if (!clubName) return;
    const clubTag = prompt("Nhập Mã Tag viết tắt (2-4 ký tự, ví dụ: FCY, SGP, VNM):", "FCY") || "OPEN";
    const regInput = prompt("Chọn khu vực đăng ký Vòng loại Mở (Nhập: Pacific, Americas, EMEA hoặc China):", "Pacific") || "Pacific";
    const validReg = ["Pacific", "Americas", "EMEA", "China"].find(r => r.toLowerCase() === regInput.trim().toLowerCase()) || "Pacific";

    const customRoster = buildRoster2027([
        [`${clubTag}_Ace`,     "Duelist",    "Jett, Raze, Waylay",   87, 84, 85, 86, 22000],
        [`${clubTag}_Flash`,   "Initiator",  "KAY/O, Breach, Tejo",  85, 86, 85, 85, 20000],
        [`${clubTag}_Recon`,   "Initiator",  "Sova, Fade, Gekko",    85, 87, 86, 85, 20000],
        [`${clubTag}_Smoke`,   "Controller", "Omen, Viper, Miks",    84, 87, 86, 86, 20000],
        [`${clubTag}_Anchor`,  "Sentinel",   "Cypher, Killjoy, Veto",86, 86, 85, 87, 21000]
    ]);

    const all = JSON.parse(JSON.stringify(VCT_2026_TEAMS));
    state = {
        myTeamId: "custom_open_club",
        myTeamName: clubName.trim(),
        myTeamTag: clubTag.trim().toUpperCase().slice(0, 4),
        myRegion: validReg,
        myTeamTier: "OPEN",
        budget: 45000, // Ngân sách ít ỏi của đội Tier 2 tự lập, phải thắng vòng loại để lấy gói $100K - $400K của Riot!
        rp: 80,
        vctPoints: 0,
        stageIndex: 0, // Bắt đầu từ Vòng Loại Mở (OPEN_QUALIFIERS)
        stageMatchesPlayed: 0,
        kickoffStrikes: 0,
        transferWindowOpen: true,
        vodAnalyzed: false,
        roster: customRoster,
        aiTeams: all.map(t => ({ ...t, wins: 0, losses: 0, pts: 0 })),
        skins: JSON.parse(JSON.stringify(DEFAULT_SKINS)),
        ourRecord: { wins: 0, losses: 0 },
        stipendsEarnedTotal: 0,
        match: null
    };

    document.getElementById('team-select-modal').style.display = 'none';
    saveGameData();
    renderAll();
    setupNewMatch();
}

// =========================================================================
// 4. LOGIC GIẢI NGÂN TIỀN HỖ TRỢ RIOT ($100,000 / $200,000 / $400,000) CHO ĐỘI OPEN QUALIFIER!
// =========================================================================
const _vct27OrigUpdateHeader = updateHeader;
updateHeader = function() {
    _vct27OrigUpdateHeader();
    if (!state) return;
    const tierBadge = document.getElementById('ui-lives-badge');
    const stg = getCurrentStageObj();
    if (tierBadge) {
        if (stg.id === "KICKOFF") {
            tierBadge.innerText = `${state.myTeamTier === 'OPEN' ? '🚀 OPEN' : '⭐ PARTNER'} • Kickoff: ${state.kickoffStrikes}/3 Thua`;
        } else {
            tierBadge.innerText = `${state.myTeamTier === 'OPEN' ? '🚀 ĐỘI OPEN QUALIFIER' : '⭐ VCT PARTNER'} (${state.myRegion})`;
        }
    }
};

// Theo dõi khoảnh khắc chuyển giao Chặng Giải Đấu (Stage Promotion) để trao Gói Hỗ Trợ Tài Chính Riot Games ($100K / $200K / $400K)!
const _vct27OrigCheckBo3 = checkBo3SeriesCompletion;
checkBo3SeriesCompletion = function() {
    const m = state?.match;
    const prevStageIdx = state ? state.stageIndex : 0;
    const prevStageObj = getCurrentStageObj();
    const wasFinished = m ? m.seriesFinished : true;

    const result = _vct27OrigCheckBo3();

    if (m && !wasFinished && m.seriesFinished && state) {
        const weWonSeries = m.seriesScoreUs > m.seriesScoreThem;

        // 1. Nếu là Đội Partner thì khi hết Champions Austin quay vòng mùa mới sẽ vào thẳng Kickoff (index 1), còn đội Open quay về đấu Open Qualifiers (index 0)
        if (prevStageObj.id === "CHAMPIONS_AUSTIN" && state.stageIndex === 0 && state.myTeamTier !== "OPEN") {
            state.stageIndex = 1;
        }

        // 2. NẾU ĐỘI OPEN QUALIFIER VỪA THĂNG HẠNG QUA CHẶNG MỚI -> TRAO THƯỞNG STIPEND CHUẨN RIOT ($100,000 / $200,000 / $400,000)!
        if (state.stageIndex > prevStageIdx && weWonSeries && state.myTeamTier === "OPEN" && prevStageObj.stipendReward > 0) {
            const grant = prevStageObj.stipendReward;
            state.budget += grant;
            state.stipendsEarnedTotal = (state.stipendsEarnedTotal || 0) + grant;
            addLog(`🏆 <strong>RIOT OPEN QUALIFIER STIPEND!</strong> Chúc mừng đội tuyển Open <strong>${state.myTeamName}</strong> giành vé dự <strong>${prevStageObj.nextMilestoneName}</strong> — Riot Games giải ngân nóng <strong style="color:var(--val-green);">+$${grant.toLocaleString()} USD</strong> vào ngân sách CLB!`, 'log-win');
        }

        // 3. Nếu Đội Open bị thua ở vòng Open Qualifiers (0W-2L) -> Vẫn được làm lại ở chu kỳ Open Qualifier tiếp theo thay vì kẹt game
        if (prevStageObj.id === "OPEN_QUALIFIERS" && state.stageIndex > prevStageIdx && !weWonSeries && state.ourRecord.wins === 0) {
            state.stageIndex = 0;
            addLog(`⚠️ <strong>THẤT BẠI Ở VÒNG LOẠI MỞ:</strong> Đội chưa đủ trận thắng để lên Kickoff. Hãy củng cố lực lượng thử sức lại ở chu kỳ Vòng loại Mở kế tiếp!`, 'log-loss');
        }

        saveGameData();
        updateHeader();
    }
    return result;
};

// Cập nhật ngay hiển thị trên màn hình hiện tại
if (state) {
    if (!state.myTeamTier) state.myTeamTier = "PARTNER";
    renderAll();
}
// =========================================================================
// 19. MODULE HIỂN THỊ RÕ RÀNG CHIÊU THỨC AGENT (C / Q / E / X ICONS, CHARGES,
//     CLICK TUNG CHIÊU THỦ CÔNG, HIỆU ỨNG MOLLY/RECON/FLASH & ICON TRÊN SA BÀN 2D)
// =========================================================================

const ABILITY_DATA_CACHE = {}; // { "jett": { C: {name, icon, img}, Q: {...}, E: {...}, X: {...} } }

// Dữ liệu tên chiêu dự phòng chuẩn 30 Đặc Vụ nếu mạng chậm chưa tải kịp API
const FALLBACK_AGENT_SKILLS = {
    "Jett":      { C: "Cloudburst", Q: "Updraft", E: "Tailwind", X: "Blade Storm" },
    "Raze":      { C: "Boom Bot", Q: "Blast Pack", E: "Paint Shells", X: "Showstopper" },
    "Neon":      { C: "Fast Lane", Q: "Relay Bolt", E: "High Gear", X: "Overdrive" },
    "Phoenix":   { C: "Blaze", Q: "Curveball", E: "Hot Hands", X: "Run It Back" },
    "Reyna":     { C: "Leer", Q: "Devour", E: "Dismiss", X: "Empress" },
    "Yoru":      { C: "Fakeout", Q: "Blindside", E: "Gatecrash", X: "Dimensional Drift" },
    "Iso":       { C: "Contingency", Q: "Undercut", E: "Double Tap", X: "Kill Contract" },
    "Waylay":    { C: "Refract", Q: "Saturate", E: "Light Speed", X: "Convergent Paths" },
    "Hush":      { C: " Quiet Step", Q: "Void Flash", E: "Displacement", X: "Suspension" },
    "Sova":      { C: "Owl Drone", Q: "Shock Bolt", E: "Recon Bolt", X: "Hunter's Fury" },
    "Breach":    { C: "Aftershock", Q: "Flashpoint", E: "Fault Line", X: "Rolling Thunder" },
    "Skye":      { C: "Regrowth", Q: "Trailblazer", E: "Guiding Light", X: "Seekers" },
    "KAY/O":     { C: "FRAG/ment", Q: "FLASH/drive", E: "ZERO/point", X: "NULL/cmd" },
    "Fade":      { C: "Prowler", Q: "Seize", E: "Haunt", X: "Nightfall" },
    "Gekko":     { C: "Mosh Pit", Q: "Wingman", E: "Dizzy", X: "Thrash" },
    "Tejo":      { C: "Stealth Drone", Q: "Special Delivery", E: "Guided Salvo", X: "Armageddon" },
    "Omen":      { C: "Shrouded Step", Q: "Paranoia", E: "Dark Cover", X: "From the Shadows" },
    "Viper":     { C: "Snake Bite", Q: "Poison Cloud", E: "Toxic Screen", X: "Viper's Pit" },
    "Brimstone": { C: "Stim Beacon", Q: "Incendiary", E: "Sky Smoke", X: "Orbital Strike" },
    "Astra":     { C: "Gravity Well", Q: "Nova Pulse", E: "Nebula", X: "Cosmic Divide" },
    "Harbor":    { C: "Cascade", Q: "Cove", E: "High Tide", X: "Reckoning" },
    "Clove":     { C: "Pick-Me-Up", Q: "Meddle", E: "Ruse", X: "Not Dead Yet" },
    "Miks":      { C: "Sub-Bass", Q: "Echo Pulse", E: "Waveform Smoke", X: "Bassquake" },
    "Sage":      { C: "Barrier Orb", Q: "Slow Orb", E: "Healing Orb", X: "Resurrection" },
    "Cypher":    { C: "Trapwire", Q: "Cyber Cage", E: "Spycam", X: "Neural Theft" },
    "Killjoy":   { C: "Nanoswarm", Q: "Alarmbot", E: "Turret", X: "Lockdown" },
    "Chamber":   { C: "Trademark", Q: "Headhunter", E: "Rendezvous", X: "Tour De Force" },
    "Deadlock":  { C: "GravNet", Q: "Sonic Sensor", E: "Barrier Mesh", X: "Annihilation" },
    "Vyse":      { C: "Razorvine", Q: "Shear", E: "Arc Rose", X: "Steel Garden" },
    "Veto":      { C: "Interceptor", Q: "Null Field", E: "Aegis Gate", X: "Evolution" }
};

// 1. Tải toàn bộ Icon & Tên chính thức của 4 Kỹ năng (C, Q, E, X) từ Valorant-API để vẽ lên Thẻ & Canvas
async function hydrateAgentAbilityIcons() {
    try {
        const res = await fetch('https://valorant-api.com/v1/agents?isPlayableCharacter=true');
        const json = await res.json();
        if (!json.data) return;

        json.data.forEach(a => {
            const key = a.displayName.toLowerCase();
            const map = {};
            (a.abilities || []).forEach(ab => {
                let slot = null;
                if (ab.slot === "Grenade") slot = "C";
                else if (ab.slot === "Ability1") slot = "Q";
                else if (ab.slot === "Ability2") slot = "E";
                else if (ab.slot === "Ultimate") slot = "X";
                if (!slot) return;

                const img = new Image();
                img.crossOrigin = "anonymous";
                if (ab.displayIcon) img.src = ab.displayIcon;

                map[slot] = {
                    name: ab.displayName || slot,
                    icon: ab.displayIcon || "",
                    img: img
                };
            });
            ABILITY_DATA_CACHE[key] = map;
        });

        if (state?.match && document.getElementById('sim-section')?.style.display !== 'none') {
            renderFM27SidePanels();
        }
    } catch (err) {
        console.warn("Dùng bộ tên chiêu thức dự phòng:", err);
    }
}

function getAgentSkillMeta(agentName, slot) {
    const lower = (agentName || "Jett").toLowerCase();
    const apiData = ABILITY_DATA_CACHE[lower]?.[slot];
    const fbName = FALLBACK_AGENT_SKILLS[agentName]?.[slot] || `${agentName} ${slot}`;
    return {
        name: apiData?.name || fbName,
        icon: apiData?.icon || "",
        img: apiData?.img || null
    };
}

// 2. Cấp phát số lượng Kỹ năng C / Q / E thực tế dựa trên số tiền mua đồ đầu mỗi hiệp!
function initRoundAbilityCharges(m) {
    if (!m) return;
    const assignForList = (list) => {
        list.forEach(p => {
            // Chiêu E (Signature Ability) luôn được miễn phí tối đa 1-2 lượt theo hệ tướng
            const maxE = (p.role === "Controller" || p.agent === "Jett") ? 2 : 1;
            const richUtil = (p._utilSpent >= 300) || (p.creds >= 1200) || (getWeaponInfo(p.weapon).tier >= 4);
            const midUtil = (p._utilSpent >= 150) || (p.creds >= 400);

            p.abilCharges = {
                C: richUtil ? 1 : (midUtil ? 1 : 0),
                Q: richUtil ? 2 : (midUtil ? 1 : 0),
                E: maxE
            };
            p.abilMax = { C: 1, Q: 2, E: maxE };
            p._recentCastSlot = null;
            p._recentCastTimer = 0;
            p._castBanner = null;
        });
    };
    assignForList(m.playersState);
    assignForList(m.oppPlayersState);
}

// Gắn thông báo nổi trên đầu Nút Tròn trên Sa bàn khi tung kỹ năng + Lưu lịch sử vừa bấm chiêu
function announceSkillCastOnBoard(caster, slot, customTargetPt = null) {
    const meta = getAgentSkillMeta(caster.agent, slot);
    caster._recentCastSlot = slot;
    caster._recentCastTimer = 2.2;
    caster._castBanner = {
        slot: slot,
        name: meta.name,
        img: meta.img,
        timer: 2.6
    };
    if (slot !== "X" && caster.abilCharges && caster.abilCharges[slot] > 0) {
        caster.abilCharges[slot]--;
    }
    return meta;
}

// 3. CHO PHÉP HLV BẤM TRỰC TIẾP VÀO Ô CHIÊU [C], [Q], [E], [X] TRÊN THẺ TUYỂN THỦ ĐỂ TUNG KỸ NĂNG THẬT LÊN SA BÀN!
function coachTriggerAgentSkill(playerIdx, slot, event) {
    if (event) event.stopPropagation();
    const m = state?.match;
    if (!m) return;
    const caster = m.playersState[playerIdx];
    if (!caster || !caster.alive) return;

    if (slot === "X") {
        coachManualCastUlt(playerIdx, event);
        return;
    }

    if (m.phase !== "ACTION" && m.phase !== "POSTPLANT") {
        setAssManAdvice(`💡 Đợi Hạ Rào bước vào hiệp đấu rồi bấm vào ô [${slot}] để ra lệnh cho ${caster.ign} tung "${getAgentSkillMeta(caster.agent, slot).name}"!`);
        return;
    }

    if (!caster.abilCharges || caster.abilCharges[slot] <= 0) {
        setAssManAdvice(`⚠️ ${caster.ign} đã dùng hết lượt kỹ năng [${slot}] trong hiệp này!`);
        return;
    }

    castSpecificAgentSkillToBoard(m, caster, slot, true, true);
}

// Xử lý vật lý chuyên biệt cho từng loại chiêu C / Q / E của từng Đặc Vụ trên Sa bàn 2D!
function castSpecificAgentSkillToBoard(m, caster, slot, isOurTeam, isManual = false) {
    const graph = getMapGraph(m.pickedMap);
    const siteKey = graph.sites[m.targetSite] || Object.values(graph.sites)[0];
    const chokeKey = graph.chokes[m.targetSite] || siteKey;
    const enemies = isOurTeam ? m.oppPlayersState : m.playersState;

    // Chọn mục tiêu thông minh: Ưu tiên kẻ địch đang lộ diện gần nhất, nếu không có thì ném vào Site / Chokepoint
    const visibleFoe = enemies.filter(e => e.alive && (!isOurTeam || e.isSpotted))
        .sort((a, b) => Math.hypot(a.nx - caster.nx, a.ny - caster.ny) - Math.hypot(b.nx - caster.nx, b.ny - caster.ny))[0];

    const baseTarget = visibleFoe
        ? { x: visibleFoe.nx, y: visibleFoe.ny }
        : (graph.nodes[m.spikePlanted ? siteKey : (isOurTeam && m.ourSide === "DEFENDER" ? chokeKey : siteKey)] || { x: 0.5, y: 0.35 });

    const tx = Math.max(0.08, Math.min(0.92, baseTarget.x + (Math.random() * 0.03 - 0.015)));
    const ty = Math.max(0.08, Math.min(0.92, baseTarget.y + (Math.random() * 0.03 - 0.015)));
    const meta = announceSkillCastOnBoard(caster, slot);
    playBeepSFX(true);

    const skillLower = meta.name.toLowerCase();
    let effectSummary = "";

    // PHÂN LOẠI HIỆU ỨNG VẬT LÝ THEO ĐÚNG TÍNH CHẤT CHIÊU THỨC VALORANT:
    // A. Chiêu Khói / Che tầm nhìn (Dark Cover, Cloudburst, Sky Smoke, Ruse, Nebula, Poison Cloud, Cyber Cage, Cove...)
    if (slot === "E" && caster.role === "Controller" || ["cloudburst", "cyber cage", "cove", "poison cloud", "blaze", "fast lane", "high tide"].some(k => skillLower.includes(k))) {
        m.utilityArcs.push({ x1: caster.nx, y1: caster.ny, x2: tx, y2: ty, prog: 0, col: isOurTeam ? "#00e5b0" : "#ff6b81", img: meta.img });
        m.activeUtilities.push({
            type: "SMOKE", x: tx, y: ty, r: 23, ttl: 14.5, maxTtl: 14.5,
            col: isOurTeam ? "rgba(0, 229, 176, 0.34)" : "rgba(255, 70, 85, 0.32)",
            border: isOurTeam ? "#00e5b0" : "#ff4655",
            skillName: meta.name, skillImg: meta.img, casterIgn: caster.ign, slot
        });
        m.liveAdvantage += isOurTeam ? 1.2 : -1.2;
        effectSummary = `phủ khói che kín tầm nhìn góc kê`;
    }
    // B. Chiêu Trinh sát / Dò vị trí (Recon Bolt, Haunt, Owl Drone,ZERO/point, Spycam, Trailblazer, Stealth Drone...)
    else if (["recon", "haunt", "drone", "zero/point", "spycam", "trailblazer", "seekers", "echo"].some(k => skillLower.includes(k))) {
        m.utilityArcs.push({ x1: caster.nx, y1: caster.ny, x2: tx, y2: ty, prog: 0, col: "#00f0ff", img: meta.img });
        m.activeUtilities.push({
            type: "RECON", x: tx, y: ty, r: 64, ttl: 3.8, maxTtl: 3.8,
            skillName: meta.name, skillImg: meta.img, casterIgn: caster.ign, slot
        });
        let revealed = 0;
        enemies.forEach((e, idx) => {
            if (e.alive && Math.hypot(e.nx - tx, e.ny - ty) < 0.16) {
                e.isSpotted = true;
                if (isOurTeam) m.enemyGhosts[idx] = { nx: e.nx, ny: e.ny, age: 0, code: e.agentCode };
                revealed++;
            }
        });
        m.liveAdvantage += isOurTeam ? 1.4 : -1.4;
        effectSummary = revealed > 0 ? `quét radar phát hiện <strong>${revealed} mục tiêu</strong> xuyên tường!` : `quét kiểm tra an toàn khu vực`;
    }
    // C. Chiêu Làm Mù / Làm Choáng (Curveball, Guiding Light, FLASH/drive, Paranoia, Blindside, Leer, Dizzy, Flashpoint, Fault Line, Nova Pulse, Relay Bolt...)
    else if (["curveball", "guiding", "flash", "paranoia", "blindside", "leer", "dizzy", "arc rose", "fault", "nova", "relay", "void"].some(k => skillLower.includes(k))) {
        m.utilityArcs.push({ x1: caster.nx, y1: caster.ny, x2: tx, y2: ty, prog: 0, col: "#fff799", img: meta.img });
        m.activeUtilities.push({
            type: "FLASH", x: tx, y: ty, r: 36, ttl: 1.7, maxTtl: 1.7,
            skillName: meta.name, skillImg: meta.img, casterIgn: caster.ign, slot
        });
        let blinded = 0;
        enemies.forEach(e => {
            if (e.alive && Math.hypot(e.nx - tx, e.ny - ty) < 0.13) {
                e.flashedTimer = 2.3;
                blinded++;
            }
        });
        m.liveAdvantage += isOurTeam ? 1.6 : -1.6;
        effectSummary = blinded > 0 ? `nổ mù trắng màn hình <strong>${blinded} kẻ địch</strong>!` : `ép kẻ địch phải quay mặt né Flash`;
    }
    // D. Chiêu Lướt / Cơ động / Hồi phục / Cường hóa bản thân (Tailwind, Light Speed, Gatecrash, Dismiss, Devour, Healing Orb, Double Tap, Updraft...)
    else if (["tailwind", "light speed", "gatecrash", "dismiss", "devour", "healing", "regrowth", "double tap", "pick-me-up", "updraft", "high gear", "rendezvous"].some(k => skillLower.includes(k))) {
        if (skillLower.includes("heal") || skillLower.includes("regrowth") || skillLower.includes("devour") || skillLower.includes("pick-me-up")) {
            const hurtAlly = (isOurTeam ? m.playersState : m.oppPlayersState).filter(a => a.alive && a.hp < 95).sort((a, b) => a.hp - b.hp)[0] || caster;
            hurtAlly.hp = Math.min(100, hurtAlly.hp + 45);
            effectSummary = `hồi phục +45 HP cho <strong>${hurtAlly.ign}</strong> (${hurtAlly.hp} HP)!`;
        } else if (skillLower.includes("double tap")) {
            caster.armor = Math.min(50, caster.armor + 25);
            effectSummary = `bật khiên năng lượng chặn 1 lần sát thương!`;
        } else {
            // Lướt Dash mở góc nhanh hoặc rút lui tức thời
            const dashAng = caster.lookAngle;
            const walkable = getNavGrid(m.pickedMap);
            const nx = Math.max(0.08, Math.min(0.92, caster.nx + Math.cos(dashAng) * 0.045));
            const ny = Math.max(0.08, Math.min(0.92, caster.ny + Math.sin(dashAng) * 0.045));
            if (!walkable || walkable[Math.floor(ny * GRID_N)]?.[Math.floor(nx * GRID_N)]) {
                m.activeTracers.push({ x1: caster.nx, y1: caster.ny, x2: nx, y2: ny, col: "#00f0ff", ttl: 0.45 });
                caster.nx = nx; caster.ny = ny;
            }
            effectSummary = `lướt cơ động đột phá cự ly cực nhanh!`;
        }
        m.activeUtilities.push({
            type: "SELF_BUFF", x: caster.nx, y: caster.ny, r: 22, ttl: 1.8, maxTtl: 1.8,
            col: "#00f0ff", skillName: meta.name, skillImg: meta.img, casterIgn: caster.ign, slot
        });
        m.liveAdvantage += isOurTeam ? 1.3 : -1.3;
    }
    // E. Chiêu Lựu đạn nổ / Molly lửa / Đốt góc nấp (Paint Shells, Nanoswarm, Snake Bite, Incendiary, FRAG/ment, Mosh Pit, Shock Bolt, Hot Hands, Aftershock, Seize, Razorvine...)
    else {
        m.utilityArcs.push({ x1: caster.nx, y1: caster.ny, x2: tx, y2: ty, prog: 0, col: "#ff7f50", img: meta.img });
        m.activeUtilities.push({
            type: "MOLLY", x: tx, y: ty, r: 24, ttl: 5.5, maxTtl: 5.5,
            col: "rgba(255, 99, 72, 0.34)", border: "#ff6348",
            skillName: meta.name, skillImg: meta.img, casterIgn: caster.ign, slot, isUs: isOurTeam
        });
        enemies.forEach(e => {
            if (e.alive && Math.hypot(e.nx - tx, e.ny - ty) < 0.08) {
                e.hp = Math.max(10, e.hp - 26);
                triggerTacticalFallBack(e, m, !isOurTeam);
            }
        });
        m.liveAdvantage += isOurTeam ? 1.4 : -1.4;
        effectSummary = `ném sát thương đốt cháy góc nấp, ép địch bật ra ngoài!`;
    }

    const tagPrefix = isManual ? `🎯 <strong>HLV LỆNH [${slot}]:</strong>` : `✨ <strong>SKILL [${slot}]:</strong>`;
    addLog(`<span class="log-time">[${formatTime(m.clockSec)}]</span> ${tagPrefix} <strong>${caster.ign} (${caster.agent})</strong> dùng <strong style="color:var(--val-cyan);">"${meta.name}"</strong> — ${effectSummary}`, isOurTeam ? 'log-info' : 'log-kill-them');
    renderFM27SidePanels();
}

// 4. MÓC NỐI VÀO CÁC HÀM GỐC ĐỂ MỌI PHA NÉM ĐỒ TRONG TRẬN ĐỀU MANG ĐÚNG ICON & TÊN CHIÊU THỨC CỦA AGENT ĐÓ!
const _abilOrigLaunch = launchActionFM27;
launchActionFM27 = function() {
    _abilOrigLaunch();
    if (state?.match) {
        initRoundAbilityCharges(state.match);
        renderFM27SidePanels();
    }
};

const _abilOrigStartBuy = startBuyPhaseFM27;
startBuyPhaseFM27 = function() {
    _abilOrigStartBuy();
    if (state?.match) {
        initRoundAbilityCharges(state.match);
        renderFM27SidePanels();
    }
};

// Gắn đúng Icon chiêu E của Controller / Initiator khi đội tự động ném gói đồ Execute Site!
const _abilOrigCastLayered = castLayeredSiteUtilities;
castLayeredSiteUtilities = function(m, siteKey) {
    const prevLen = m.activeUtilities.length;
    _abilOrigCastLayered(m, siteKey);

    const atkList = (m.ourSide === "ATTACKER" ? m.playersState : m.oppPlayersState).filter(p => p.alive);
    const controller = atkList.find(p => p.role === "Controller") || atkList[0];
    const initiator = atkList.find(p => p.role === "Initiator") || atkList[0];

    for (let i = prevLen; i < m.activeUtilities.length; i++) {
        const u = m.activeUtilities[i];
        if (u.type === "SMOKE" && controller) {
            const meta = announceSkillCastOnBoard(controller, "E");
            u.skillName = meta.name; u.skillImg = meta.img; u.casterIgn = controller.ign; u.slot = "E";
        } else if (u.type === "RECON" && initiator) {
            const meta = announceSkillCastOnBoard(initiator, "E");
            u.skillName = meta.name; u.skillImg = meta.img; u.casterIgn = initiator.ign; u.slot = "E";
        } else if (u.type === "FLASH" && initiator) {
            const meta = announceSkillCastOnBoard(initiator, "Q");
            u.skillName = meta.name; u.skillImg = meta.img; u.casterIgn = initiator.ign; u.slot = "Q";
        }
    }
    renderFM27SidePanels();
};

// Gắn Icon chiêu X khi bật Ultimate!
const _abilOrigExecUlt = executeAgentUltimate;
executeAgentUltimate = function(m, caster, isOurTeam, manualTrigger = false) {
    const prevLen = m ? m.activeUtilities.length : 0;
    const ok = _abilOrigExecUlt(m, caster, isOurTeam, manualTrigger);
    if (ok && m && caster) {
        const meta = announceSkillCastOnBoard(caster, "X");
        for (let i = prevLen; i < m.activeUtilities.length; i++) {
            m.activeUtilities[i].skillImg = meta.img;
            m.activeUtilities[i].skillName = meta.name;
        }
    }
    return ok;
};

// AI Tự động sử dụng linh hoạt các chiêu lẻ C / Q / E (Molly đốt góc, Dash, Heal, Flash lẻ) trong lúc giao tranh!
const _abilOrigStepSim = stepFM27Simulation;
stepFM27Simulation = function(m, dt) {
    if (m && (m.phase === "ACTION" || m.phase === "POSTPLANT")) {
        [...m.playersState, ...m.oppPlayersState].forEach(p => {
            if (p._recentCastTimer > 0) p._recentCastTimer = Math.max(0, p._recentCastTimer - dt);
            if (p._castBanner && p._castBanner.timer > 0) {
                p._castBanner.timer = Math.max(0, p._castBanner.timer - dt);
                if (p._castBanner.timer <= 0) p._castBanner = null;
            }
        });

        // Sát thương đốt theo giây của vùng lửa Molly / Lựu đạn trên mặt đất
        m.activeUtilities.forEach(u => {
            if (u.type !== "MOLLY") return;
            const targets = u.isUs ? m.oppPlayersState : m.playersState;
            targets.forEach(t => {
                if (t.alive && Math.hypot(t.nx - u.x, t.ny - u.y) < 0.048) {
                    t.hp = Math.max(5, Math.round(t.hp - 14 * dt));
                }
            });
        });

        // Nhịp độ tung kỹ năng C / Q thông minh của các tuyển thủ trong hiệp (trung bình mỗi vài giây có 1 pha đổi chiêu thức!)
        if (!isSimPaused && Math.random() < 0.014 * dt * 60) {
            const pickUs = Math.random() < 0.52;
            const pool = (pickUs ? m.playersState : m.oppPlayersState).filter(p =>
                p.alive && p.abilCharges && (p.abilCharges.Q > 0 || p.abilCharges.C > 0)
            );
            if (pool.length > 0 && (m.siteAlerted || m.spikePlanted || m.clockSec < 82)) {
                const actor = pool[Math.floor(Math.random() * pool.length)];
                const chosenSlot = actor.abilCharges.Q > 0 ? "Q" : "C";
                castSpecificAgentSkillToBoard(m, actor, chosenSlot, pickUs, false);
            }
        }
    }
    _abilOrigStepSim(m, dt);
};

// 5. VẼ TRỰC QUAN ICON CHIÊU THỨC, TIA QUÉT RADAR, LỬA MOLLY & THẺ TUNG CHIÊU NỔI TRÊN ĐẦU NÚT TRÒN SA BÀN 2D!
const _abilOrigDrawBoard = drawPureFM27Board;
drawPureFM27Board = function(m) {
    _abilOrigDrawBoard(m);
    const canvas = document.getElementById('tactical-map-canvas');
    if (!canvas || !m) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;

    // A. Vẽ hiệu ứng riêng cho Molly / Self-Buff + Vẽ Icon Chiêu Thức Thật & Nhãn Tên Chiêu ở tâm mọi vùng kỹ năng!
    m.activeUtilities.forEach(u => {
        const cx = u.x * W, cy = u.y * H;
        ctx.save();

        if (u.type === "MOLLY") {
            const flicker = 0.88 + Math.sin(performance.now() * 0.02) * 0.12;
            ctx.beginPath(); ctx.arc(cx, cy, u.r * flicker, 0, Math.PI * 2);
            ctx.fillStyle = u.col; ctx.fill();
            ctx.strokeStyle = u.border; ctx.lineWidth = 2.2; ctx.stroke();
        } else if (u.type === "RECON") {
            // Thêm kim quét Radar xoay tròn 360 độ cực rõ cho chiêu Trinh sát!
            const sweepAng = (performance.now() * 0.006) % (Math.PI * 2);
            ctx.strokeStyle = "rgba(0, 240, 255, 0.75)";
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.lineTo(cx + Math.cos(sweepAng) * 28, cy + Math.sin(sweepAng) * 28);
            ctx.stroke();
        } else if (u.type === "FLASH") {
            // Tia chớp sao 8 cánh cho Flashbang
            ctx.strokeStyle = "#fff799"; ctx.lineWidth = 2;
            for (let k = 0; k < 8; k++) {
                const a = (k * Math.PI) / 4;
                ctx.beginPath();
                ctx.moveTo(cx + Math.cos(a) * 6, cy + Math.sin(a) * 6);
                ctx.lineTo(cx + Math.cos(a) * 18, cy + Math.sin(a) * 18);
                ctx.stroke();
            }
        } else if (u.type === "SELF_BUFF") {
            const p = 1 - u.ttl / u.maxTtl;
            ctx.strokeStyle = "#00f0ff"; ctx.lineWidth = 2 * (1 - p);
            ctx.beginPath(); ctx.arc(cx, cy, 14 + p * 16, 0, Math.PI * 2); ctx.stroke();
        }

        // Vẽ Icon trắng của Kỹ năng ngay chính giữa quả Smoke / Molly / Recon / Ultimate trên Sa bàn!
        if (u.skillImg && u.skillImg.complete && u.skillImg.naturalWidth > 0) {
            ctx.save();
            ctx.beginPath(); ctx.arc(cx, cy, 10, 0, Math.PI * 2);
            ctx.fillStyle = "rgba(7, 12, 18, 0.82)"; ctx.fill();
            ctx.filter = "brightness(0) invert(1)";
            ctx.drawImage(u.skillImg, cx - 7.5, cy - 7.5, 15, 15);
            ctx.restore();
        }

        // Nhãn tên chiêu thức + thời gian đếm ngược gọn sắc nét ngay dưới vùng kỹ năng
        if (u.skillName && u.type !== "ULT_ZONE") {
            const lbl = u.ttl > 2.0 ? `${u.skillName} (${Math.ceil(u.ttl)}s)` : u.skillName;
            ctx.font = "800 8.5px Segoe UI";
            const tw = ctx.measureText(lbl).width + 8;
            ctx.fillStyle = "rgba(6, 10, 16, 0.86)";
            ctx.fillRect(cx - tw / 2, cy + (u.r || 18) + 2, tw, 12);
            ctx.fillStyle = "#e6ecf2";
            ctx.textAlign = "center";
            ctx.fillText(lbl, cx, cy + (u.r || 18) + 10.5);
        }
        ctx.restore();
    });

    // B. Vẽ Huy Hiệu Nổi [Icon + Tên Chiêu!] ngay trên đầu Nút Tròn tuyển thủ vừa ra chiêu!
    const drawFloatingCastPill = (p, isUs) => {
        if (!p.alive || !p._castBanner || p._castBanner.timer <= 0) return;
        if (!isUs && fogOfWarEnabled && (m.phase === "ACTION" || m.phase === "POSTPLANT") && !p.isSpotted) return;

        const px = p.nx * W, py = p.ny * H;
        const b = p._castBanner;
        const txt = `[${b.slot}] ${b.name}!`;

        ctx.save();
        ctx.font = "900 9px Segoe UI";
        const hasIcon = b.img && b.img.complete && b.img.naturalWidth > 0;
        const iconPad = hasIcon ? 15 : 0;
        const tw = ctx.measureText(txt).width + 12 + iconPad;
        const bx = Math.max(6, Math.min(W - tw - 6, px - tw / 2));
        const by = Math.max(8, py - 35);

        ctx.fillStyle = isUs ? "rgba(8, 26, 26, 0.95)" : "rgba(36, 12, 18, 0.95)";
        ctx.strokeStyle = b.slot === "X" ? "#e5b84b" : (isUs ? "#00f0ff" : "#ff6b81");
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.roundRect ? ctx.roundRect(bx, by, tw, 17, 4) : ctx.rect(bx, by, tw, 17);
        ctx.fill(); ctx.stroke();

        if (hasIcon) {
            ctx.save();
            ctx.filter = "brightness(0) invert(1)";
            ctx.drawImage(b.img, bx + 4, by + 2, 13, 13);
            ctx.restore();
        }

        ctx.fillStyle = b.slot === "X" ? "#e5b84b" : "#ffffff";
        ctx.textAlign = "left";
        ctx.fillText(txt, bx + 6 + iconPad, by + 12);
        ctx.restore();
    };

    m.playersState.forEach(p => drawFloatingCastPill(p, true));
    m.oppPlayersState.forEach(p => drawFloatingCastPill(p, false));
};

// 6. HIỂN THỊ THANH 4 Ô KỸ NĂNG [C] [Q] [E] [X] VỚI ICON RIOT & SỐ LƯỢT CÒN LẠI TRÊN TẤT CẢ 10 THẺ TUYỂN THỦ!
function buildAbilityStripHtml(p, playerIdx, isOurTeam, matchPhase) {
    if (!p.abilCharges) {
        p.abilCharges = { C: 1, Q: 1, E: 1 };
        p.abilMax = { C: 1, Q: 2, E: 1 };
    }

    const slots = ["C", "Q", "E", "X"];
    return `
        <div class="vhp-ability-strip">
            ${slots.map(slot => {
                const meta = getAgentSkillMeta(p.agent, slot);
                const isUlt = slot === "X";
                const ultReady = isUlt && p.ultPoints >= p.ultMax;
                const charges = isUlt ? p.ultPoints : (p.abilCharges[slot] || 0);
                const depleted = !p.alive || (!isUlt && charges <= 0);
                const isCasting = p._recentCastSlot === slot && p._recentCastTimer > 0;
                const canClick = isOurTeam && p.alive && (isUlt ? ultReady : charges > 0);

                let pipsTxt = "";
                if (isUlt) {
                    pipsTxt = ultReady ? "★ MAX" : `${p.ultPoints}/${p.ultMax}`;
                } else {
                    const maxC = Math.max(1, p.abilMax?.[slot] || 1);
                    for (let i = 0; i < maxC; i++) pipsTxt += i < charges ? "●" : "○";
                }

                const clickAttr = (isOurTeam && p.alive)
                    ? `onclick="coachTriggerAgentSkill(${playerIdx}, '${slot}', event)"`
                    : "";
                const tooltip = `${slot}: ${meta.name} ${isOurTeam ? (isUlt ? '(Đủ điểm bấm để tung Ult)' : '(Bấm để ra lệnh tung chiêu ngay)') : ''}`;

                return `
                    <div class="vhp-abil-box ${canClick ? 'usable' : ''} ${depleted && !isUlt ? 'depleted' : ''} ${isCasting ? 'casting-now' : ''} ${ultReady ? 'ult-ready' : ''}"
                         title="${tooltip}" ${clickAttr}>
                        ${meta.icon
                            ? `<img src="${meta.icon}" class="vhp-abil-icon" alt="${meta.name}">`
                            : `<strong style="font-size:0.72rem; color:#fff;">${slot}</strong>`}
                        <div class="vhp-abil-meta">
                            <span class="vhp-abil-key">${slot}</span>
                            <span class="vhp-abil-pips">${pipsTxt}</span>
                        </div>
                    </div>
                `;
            }).join('')}
        </div>
    `;
}

const _abilOrigRenderPanels = renderFM27SidePanels;
renderFM27SidePanels = function() {
    _abilOrigRenderPanels();
    const m = state?.match;
    if (!m) return;

    const ourCards = document.querySelectorAll('#fm-our-player-cards .vct-hp-card');
    m.playersState.forEach((p, idx) => {
        const card = ourCards[idx];
        if (!card || card.querySelector('.vhp-ability-strip')) return;
        const barTrack = card.querySelector('.vhp-bar-track');
        if (barTrack) {
            barTrack.insertAdjacentHTML('afterend', buildAbilityStripHtml(p, idx, true, m.phase));
        }
    });

    const oppCards = document.querySelectorAll('#fm-opp-player-cards .vct-hp-card');
    m.oppPlayersState.forEach((op, idx) => {
        const card = oppCards[idx];
        if (!card || card.querySelector('.vhp-ability-strip')) return;
        const barTrack = card.querySelector('.vhp-bar-track');
        if (barTrack) {
            barTrack.insertAdjacentHTML('afterend', buildAbilityStripHtml(op, idx, false, m.phase));
        }
    });
};

// Tải ngay bộ Icon Kỹ năng chính thức từ Riot API khi khởi động
hydrateAgentAbilityIcons();
// =========================================================================
// 20. TACTICAL DISCIPLINE & SPOTLIGHT PATCH (MỤC 2 + MỤC 3 + MỤC 4)
//     - Mục 2: Giảm 35% tốc độ, Hút sát mép tường (Wall Snap) & Khóa cứng góc kê
//     - Mục 3: Cấm AI spam chiêu lẻ; Chỉ đánh đúng 3 Đợt (1:32 Recon / Exec / Post-Plant Molly)
//     - Mục 4: Camera Auto-Zoom 1.6x mượt vào tâm giao tranh & khu đặt Spike
// =========================================================================

const TACTICAL_CAMERA = {
    autoZoomEnabled: true,
    curScale: 1.0,
    curX: 0.5,
    curY: 0.5,
    targetScale: 1.0,
    targetX: 0.5,
    targetY: 0.5,
    combatFocusTimer: 0,
    lastCombatPt: { x: 0.5, y: 0.35 }
};

// Thêm nút Bật/Tắt Auto-Zoom Camera ngay trên thanh công cụ Sa bàn
function injectZoomToggleBtn() {
    const tools = document.querySelector('.fm-view-tools');
    if (!tools || document.getElementById('btn-auto-zoom')) return;
    const btn = document.createElement('button');
    btn.id = 'btn-auto-zoom';
    btn.className = 'speed-btn active';
    btn.innerHTML = '🔍 Auto-Zoom: BẬT';
    btn.title = 'Tự động phóng cận cảnh 1.6x vào khu vực đang đấu súng / đặt Spike';
    btn.onclick = () => {
        TACTICAL_CAMERA.autoZoomEnabled = !TACTICAL_CAMERA.autoZoomEnabled;
        btn.classList.toggle('active', TACTICAL_CAMERA.autoZoomEnabled);
        btn.innerHTML = TACTICAL_CAMERA.autoZoomEnabled ? '🔍 Auto-Zoom: BẬT' : '🔍 Zoom: Toàn Cảnh';
        if (!TACTICAL_CAMERA.autoZoomEnabled) {
            TACTICAL_CAMERA.targetScale = 1.0;
            TACTICAL_CAMERA.targetX = 0.5;
            TACTICAL_CAMERA.targetY = 0.5;
        }
    };
    tools.insertBefore(btn, tools.firstChild);
}

// Chuyển đổi tọa độ Click chuột trên màn hình về đúng tọa độ thực của Bản đồ khi Camera đang Zoom!
function screenToWorldNorm(clientX, clientY, canvas) {
    const rect = canvas.getBoundingClientRect();
    const sx = (clientX - rect.left) / rect.width;
    const sy = (clientY - rect.top) / rect.height;
    const sc = TACTICAL_CAMERA.curScale || 1.0;
    return {
        nx: Math.max(0.05, Math.min(0.95, (sx - 0.5) / sc + TACTICAL_CAMERA.curX)),
        ny: Math.max(0.05, Math.min(0.95, (sy - 0.5) / sc + TACTICAL_CAMERA.curY))
    };
}

// =========================================================================
// MỤC 2: THUẬT TOÁN HÚT SÁT MÉP TƯỜNG CHE CHẮN (COVER SNAPPING) & KHÓA GÓC SÚNG TĨNH
// =========================================================================
function snapAgentToNearestWallCover(p, walkable, graph, isOurTeam, m) {
    if (!walkable || p._snappedCover) return;
    const gx = Math.floor(p.nx * GRID_N);
    const gy = Math.floor(p.ny * GRID_N);

    // Tìm ô đi bộ nằm sát cạnh vách tường nhất trong bán kính 3 ô để nép người vào Cover!
    let bestCell = null, bestScore = -999;
    for (let dy = -3; dy <= 3; dy++) {
        for (let dx = -3; dx <= 3; dx++) {
            const cx = gx + dx, cy = gy + dy;
            if (!walkable[cy]?.[cx]) continue;

            // Đếm số ô tường bao quanh (1-3 mặt tường là góc nấp lý tưởng; 0 là đứng phơi giữa đường trống!)
            let adjacentWalls = 0;
            if (!walkable[cy - 1]?.[cx]) adjacentWalls++;
            if (!walkable[cy + 1]?.[cx]) adjacentWalls++;
            if (!walkable[cy]?.[cx - 1]) adjacentWalls++;
            if (!walkable[cy]?.[cx + 1]) adjacentWalls++;

            if (adjacentWalls >= 1 && adjacentWalls <= 3) {
                const distPenalty = Math.hypot(dx, dy) * 0.4;
                const score = adjacentWalls * 1.5 - distPenalty;
                if (score > bestScore) {
                    bestScore = score;
                    bestCell = { x: (cx + 0.5) / GRID_N, y: (cy + 0.5) / GRID_N };
                }
            }
        }
    }

    if (bestCell) {
        p.nx = bestCell.x;
        p.ny = bestCell.y;
    }

    // Khóa cứng hướng súng cố định chĩa thẳng về hướng cửa địch (Không lắc qua lắc lại gây rối mắt!)
    if (!p.customPreAim) {
        const siteKey = graph.sites[m.targetSite] || Object.values(graph.sites)[0];
        const siteNode = graph.nodes[siteKey] || { x: 0.5, y: 0.3 };
        const teamIsAtk = ((m.ourSide === "ATTACKER") === isOurTeam);

        if (p.tacticalDuty === "ANCHOR" && teamIsAtk && !m.spikePlanted) {
            p.lockedHoldAngle = Math.PI / 2; // Canh sườn khóa thẳng góc 180 độ về phía sau
        } else if (teamIsAtk) {
            p.lockedHoldAngle = Math.atan2(siteNode.y - p.ny, siteNode.x - p.nx);
        } else {
            // Phe Thủ khóa tâm thẳng ra hướng Chokepoint / Cửa chính của khu vực đang đứng
            const chokeKey = graph.chokes[m.targetSite] || "atkSpawn";
            const chokeNode = graph.nodes[chokeKey] || { x: 0.5, y: 0.7 };
            p.lockedHoldAngle = Math.atan2(chokeNode.y - p.ny, chokeNode.x - p.nx);
        }
        p.lookAngle = p.lockedHoldAngle;
    }
    p._snappedCover = true;
}

// =========================================================================
// MỤC 3: TẮT HOÀN TOÀN AI SPAM CHIÊU LẺ — CHỈ ĐÁNH ĐÚNG 3 ĐỢT KỸ NĂNG KỶ LUẬT
// =========================================================================
// Ghi đè lại vòng lặp của Module 19 bằng cách bỏ hẳn hàm Math.random() tự quăng chiêu lẻ mỗi khung hình!
stepFM27Simulation = function(m, dt) {
    ensurePsychAndTrapState(m);

    // 1. Giảm 35% tốc độ di chuyển bằng hệ số nhịp độ kỷ luật (0.65x Pace) để các chấm tròn đi đĩnh đạc, không chạy loạn!
    const disciplinedMoveDt = (m.phase === "ACTION" || m.phase === "POSTPLANT") ? dt * 0.65 : dt;
    // Bù lại dt thời gian thực cho đồng hồ hiệp đấu để 1 giây trên đồng hồ vẫn đúng bằng 1 giây thật
    secondAccumulator += (dt - disciplinedMoveDt);

    if (m.phase === "ACTION" || m.phase === "POSTPLANT") {
        // Cập nhật bộ đếm hiển thị huy hiệu chiêu thức & sát thương lửa Molly trên đất (KHÔNG CÒN RANDOM SPAM CHIÊU!)
        [...m.playersState, ...m.oppPlayersState].forEach(p => {
            if (p._recentCastTimer > 0) p._recentCastTimer = Math.max(0, p._recentCastTimer - dt);
            if (p._castBanner && p._castBanner.timer > 0) {
                p._castBanner.timer = Math.max(0, p._castBanner.timer - dt);
                if (p._castBanner.timer <= 0) p._castBanner = null;
            }
            if (p._commTimer > 0) p._commTimer = Math.max(0, p._commTimer - dt);
            if (p.tpCooldown > 0) p.tpCooldown = Math.max(0, p.tpCooldown - dt);

            // Nếu đang có đường chạy mới thì mở khóa Snap; khi vừa dừng lại đến đích thì Hút sát vào mép tường & Đứng im tuyệt đối!
            if (p.waypoints && p.waypoints.length > 0) {
                p._snappedCover = false;
                p.lockedHoldAngle = null;
            }
        });

        m.activeUtilities.forEach(u => {
            if (u.type !== "MOLLY") return;
            const targets = u.isUs ? m.oppPlayersState : m.playersState;
            targets.forEach(t => {
                if (t.alive && Math.hypot(t.nx - u.x, t.ny - u.y) < 0.048) {
                    t.hp = Math.max(5, Math.round(t.hp - 15 * dt));
                }
            });
        });

        // Gọi chuỗi xử lý Vật thể Map (Module 17) + Bẫy Sentinel (Module 16) + Di chuyển gốc với tốc độ đã siết chậm 35%!
        _expOrigStepSim(m, disciplinedMoveDt);

        // Sau bước di chuyển: Bất kỳ tuyển thủ nào đã tới điểm dừng (waypoints rỗng) sẽ ghim cứng vào góc tường & khóa góc súng không lắc lư!
        const walkable = getNavGrid(m.pickedMap);
        const graph = getMapGraph(m.pickedMap);
        m.playersState.forEach(p => {
            if (!p.alive) return;
            if (!p.waypoints || p.waypoints.length === 0) {
                snapAgentToNearestWallCover(p, walkable, graph, true, m);
                if (p.lockedHoldAngle !== null && p.lockedHoldAngle !== undefined && !p.customPreAim && p.combatFreeze <= 0) {
                    p.lookAngle = p.lockedHoldAngle;
                }
            }
        });
        m.oppPlayersState.forEach(op => {
            if (!op.alive) return;
            if (!op.waypoints || op.waypoints.length === 0) {
                snapAgentToNearestWallCover(op, walkable, graph, false, m);
                if (op.lockedHoldAngle !== null && op.lockedHoldAngle !== undefined && op.combatFreeze <= 0) {
                    op.lookAngle = op.lockedHoldAngle;
                }
            }
        });

        // Tách cự ly tối thiểu rộng hơn (0.036) để khi đứng giữ Site các hình tròn không bao giờ dính chùm lên nhau
        const enforceCleanSpacing = (list) => {
            for (let i = 0; i < list.length; i++) {
                for (let j = i + 1; j < list.length; j++) {
                    const a = list[i], b = list[j];
                    if (!a.alive || !b.alive) continue;
                    const dx = a.nx - b.nx, dy = a.ny - b.ny, d = Math.hypot(dx, dy);
                    if (d > 0.0001 && d < 0.036) {
                        const push = (0.036 - d) * 0.4;
                        const ax = a.nx + (dx / d) * push, ay = a.ny + (dy / d) * push;
                        const bx = b.nx - (dx / d) * push, by = b.ny - (dy / d) * push;
                        if (!walkable || walkable[Math.floor(ay * GRID_N)]?.[Math.floor(ax * GRID_N)]) { a.nx = ax; a.ny = ay; }
                        if (!walkable || walkable[Math.floor(by * GRID_N)]?.[Math.floor(bx * GRID_N)]) { b.nx = bx; b.ny = by; }
                    }
                }
            }
        };
        enforceCleanSpacing(m.playersState);
        enforceCleanSpacing(m.oppPlayersState);
    } else {
        _expOrigStepSim(m, dt);
    }

    // Cập nhật nội suy mượt cho ống kính Auto-Zoom (Mục 4)
    updateDynamicSpotlightCamera(m, dt);
};

// ĐIỀU PHỐI ĐÚNG 3 ĐỢT KỸ NĂNG CỐ ĐỊNH TRONG HIỆP (WAVE 1: 1:32 EARLY RECON | WAVE 2: SITE EXEC | WAVE 3: POST-PLANT MOLLY DENIAL)
const _waveOrigSecondTick = onFM27SecondTick;
onFM27SecondTick = function(m, graph) {
    _waveOrigSecondTick(m, graph);
    if (!m || (m.phase !== "ACTION" && m.phase !== "POSTPLANT")) return;

    // ĐỢT 1 (1:32 - EARLY INFO WAVE): Đúng giây 92, Initiator phe Công bắn duy nhất 1 mũi tên Recon dò cửa Chokepoint rồi cả đội đứng ghim góc!
    if (m.phase === "ACTION" && m.clockSec === 92 && !m._wave1ReconDone) {
        m._wave1ReconDone = true;
        const atkTeam = (m.ourSide === "ATTACKER" ? m.playersState : m.oppPlayersState).filter(p => p.alive);
        const initAgent = atkTeam.find(p => p.role === "Initiator");
        if (initAgent && initAgent.abilCharges?.E > 0) {
            castSpecificAgentSkillToBoard(m, initAgent, "E", m.ourSide === "ATTACKER", false);
        }
    }

    // (ĐỢT 2 — SITE EXECUTE WAVE đã được xử lý tập trung trong castLayeredSiteUtilities / Set Play F1-F3 khi đồng hồ điểm Execute!)

    // ĐỢT 3 (POST-PLANT MOLLY DENIAL WAVE): Chỉ khi Spike đã đặt và kẻ địch chạm gỡ bom (hoặc còn <= 16s), mới ném đúng 1 quả Molly/Lựu đạn thẳng vào cục Spike!
    if (m.spikePlanted && !m._wave3MollyDone && (m.defusingProgress >= 1 || m.tapDefuseBaitTimer > 0 || m.clockSec <= 16)) {
        const atkIsUs = (m.ourSide === "ATTACKER");
        const atkAlive = (atkIsUs ? m.playersState : m.oppPlayersState).filter(p => p.alive);
        const mollyHolder = atkAlive.find(p => p.abilCharges && (p.abilCharges.C > 0 || p.abilCharges.Q > 0));

        if (mollyHolder) {
            m._wave3MollyDone = true;
            const slot = mollyHolder.abilCharges.C > 0 ? "C" : "Q";
            const meta = announceSkillCastOnBoard(mollyHolder, slot);

            m.utilityArcs.push({ x1: mollyHolder.nx, y1: mollyHolder.ny, x2: m.spikePos.x, y2: m.spikePos.y, prog: 0, col: "#ff6348", img: meta.img });
            m.activeUtilities.push({
                type: "MOLLY", x: m.spikePos.x, y: m.spikePos.y, r: 24, ttl: 6.0, maxTtl: 6.0,
                col: "rgba(255, 99, 72, 0.38)", border: "#ff6348",
                skillName: meta.name, skillImg: meta.img, casterIgn: mollyHolder.ign, slot, isUs: atkIsUs
            });
            addLog(`<span class="log-time">[${formatTime(m.clockSec)}]</span> 🔥 <strong>WAVE 3 — POST-PLANT DENIAL:</strong> <strong>${mollyHolder.ign}</strong> ném chuẩn <strong>"${meta.name}"</strong> đốt thẳng vào tâm Spike ngăn đối phương gỡ bom!`, atkIsUs ? 'log-kill-us' : 'log-kill-them');
            renderFM27SidePanels();
        }
    }
};

// Reset cờ 3 Đợt Kỹ năng & Trả Camera về Toàn cảnh 1.0x mỗi khi bước vào Buy Phase hiệp mới
const _zoomOrigStartBuy = startBuyPhaseFM27;
startBuyPhaseFM27 = function() {
    _zoomOrigStartBuy();
    const m = state?.match;
    if (m) {
        m._wave1ReconDone = false;
        m._wave3MollyDone = false;
    }
    TACTICAL_CAMERA.combatFocusTimer = 0;
    TACTICAL_CAMERA.targetScale = 1.0;
    TACTICAL_CAMERA.targetX = 0.5;
    TACTICAL_CAMERA.targetY = 0.5;
    injectZoomToggleBtn();
};

// =========================================================================
// MỤC 4: ỐNG KÍNH DYNAMIC TACTICAL ZOOM 1.6X TỰ ĐỘNG BÁM ĐIỂM NÓNG GIAO TRANH
// =========================================================================

// Ghi nhận tọa độ tâm điểm ngay khi có hai tuyển thủ nổ súng đọ đạn với nhau!
const _zoomOrigSkirmish = resolveTacticalSkirmishBurst;
resolveTacticalSkirmishBurst = function(m, graph, walkable, ourP, oppP, preAimDelta) {
    TACTICAL_CAMERA.lastCombatPt = {
        x: (ourP.nx + oppP.nx) / 2,
        y: (ourP.ny + oppP.ny) / 2
    };
    TACTICAL_CAMERA.combatFocusTimer = 4.2; // Giữ ống kính cận cảnh tại khu vực vừa nổ súng trong 4.2 giây
    _zoomOrigSkirmish(m, graph, walkable, ourP, oppP, preAimDelta);
};

function updateDynamicSpotlightCamera(m, dt) {
    if (TACTICAL_CAMERA.combatFocusTimer > 0) {
        TACTICAL_CAMERA.combatFocusTimer = Math.max(0, TACTICAL_CAMERA.combatFocusTimer - dt);
    }

    if (!TACTICAL_CAMERA.autoZoomEnabled || !m || m.phase === "BUY" || m.phase === "ENDROUND" || ADV_TACTICS.recordingSlot) {
        TACTICAL_CAMERA.targetScale = 1.0;
        TACTICAL_CAMERA.targetX = 0.5;
        TACTICAL_CAMERA.targetY = 0.5;
    } else {
        const graph = getMapGraph(m.pickedMap);
        const siteKey = graph.sites[m.targetSite] || Object.values(graph.sites)[0];
        const sitePt = graph.nodes[siteKey] || { x: 0.5, y: 0.3 };

        // Ưu tiên 1: Post-Plant -> Zoom 1.65x thẳng vào khu vực bảo vệ / Retake Spike!
        if (m.spikePlanted) {
            TACTICAL_CAMERA.targetScale = 1.65;
            TACTICAL_CAMERA.targetX = m.spikePos.x;
            TACTICAL_CAMERA.targetY = m.spikePos.y;
        }
        // Ưu tiên 2: Đang nổ súng giao tranh -> Zoom 1.58x vào điểm chạm mặt giữa 2 tuyển thủ!
        else if (TACTICAL_CAMERA.combatFocusTimer > 0) {
            TACTICAL_CAMERA.targetScale = 1.58;
            TACTICAL_CAMERA.targetX = TACTICAL_CAMERA.lastCombatPt.x;
            TACTICAL_CAMERA.targetY = TACTICAL_CAMERA.lastCombatPt.y;
        }
        // Ưu tiên 3: Đội hình đang đồng loạt ập vào Site (UTILITY_PREP / ENTRY_GO) -> Zoom 1.52x vào Site mục tiêu!
        else if (m.execPhaseState === "UTILITY_PREP" || m.execPhaseState === "ENTRY_GO") {
            TACTICAL_CAMERA.targetScale = 1.52;
            TACTICAL_CAMERA.targetX = sitePt.x;
            TACTICAL_CAMERA.targetY = sitePt.y + 0.04;
        }
        // Bình thường (Giai đoạn dàn đội hình Default tĩnh): Trả mượt về góc Toàn cảnh 1.0x để HLV bao quát cả 3 cánh!
        else {
            TACTICAL_CAMERA.targetScale = 1.0;
            TACTICAL_CAMERA.targetX = 0.5;
            TACTICAL_CAMERA.targetY = 0.5;
        }
    }

    // Kẹp biên an toàn để khi Zoom cận cảnh không bị hở viền đen ngoài bản đồ
    const sc = TACTICAL_CAMERA.targetScale;
    const minBound = 0.5 / sc;
    const maxBound = 1.0 - minBound;
    const clampedTX = Math.max(minBound, Math.min(maxBound, TACTICAL_CAMERA.targetX));
    const clampedTY = Math.max(minBound, Math.min(maxBound, TACTICAL_CAMERA.targetY));

    // Nội suy Easing mượt như máy quay truyền hình (Lerp)
    const lerpSpeed = Math.min(1, dt * 3.4);
    TACTICAL_CAMERA.curScale += (sc - TACTICAL_CAMERA.curScale) * lerpSpeed;
    TACTICAL_CAMERA.curX += (clampedTX - TACTICAL_CAMERA.curX) * lerpSpeed;
    TACTICAL_CAMERA.curY += (clampedTY - TACTICAL_CAMERA.curY) * lerpSpeed;
}

// Áp dụng Ma trận Phóng đại Camera (Canvas Transform) bọc quanh toàn bộ hàm vẽ Sa bàn 2D + Vẽ Mini-Indicator báo mức Zoom!
const _zoomOrigDrawBoard = drawPureFM27Board;
drawPureFM27Board = function(m) {
    const canvas = document.getElementById('tactical-map-canvas');
    if (!canvas || !m) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;
    const sc = TACTICAL_CAMERA.curScale || 1.0;

    if (sc > 1.01) {
        ctx.clearRect(0, 0, W, H);
        ctx.save();
        // Đưa tâm điểm nóng về giữa khung hình 620x620 và phóng đại sắc nét!
        ctx.translate(W / 2, H / 2);
        ctx.scale(sc, sc);
        ctx.translate(-TACTICAL_CAMERA.curX * W, -TACTICAL_CAMERA.curY * H);
        _zoomOrigDrawBoard(m);
        ctx.restore();

        // Hiển thị nhãn báo trạng thái Ống kính Spotlight gọn ở góc trái dưới Sa bàn
        ctx.save();
        ctx.fillStyle = "rgba(8, 14, 22, 0.86)";
        ctx.strokeStyle = "rgba(0, 229, 176, 0.45)";
        ctx.lineWidth = 1;
        ctx.fillRect(12, H - 28, 152, 18);
        ctx.strokeRect(12, H - 28, 152, 18);
        ctx.fillStyle = "#00e5b0";
        ctx.font = "800 9.5px Segoe UI";
        ctx.textAlign = "left";
        ctx.fillText(`🔍 SPOTLIGHT ZOOM ${sc.toFixed(2)}x`, 19, H - 15.5);
        ctx.restore();
    } else {
        _zoomOrigDrawBoard(m);
    }
};

// Kích hoạt nút Auto-Zoom ngay khi nạp
setTimeout(injectZoomToggleBtn, 200);
// =========================================================================
// 21. KẾT THÚC HIỆP TỨC THÌ KHI PHE TẤN CÔNG QUÉT SẠCH PHE PHÒNG THỦ (INSTANT ATK WIPEOUT)
//     Chuẩn luật VALORANT:
//     - Phe Tấn Công hạ sạch 5 người Phe Phòng Thủ -> Thắng ngay lập tức (dù đã đặt Spike hay chưa)!
//     - Phe Phòng Thủ hạ sạch 5 người Phe Tấn Công -> Thắng ngay nếu CHƯA đặt Spike (nếu ĐÃ đặt thì phải gỡ)!
// =========================================================================

function checkInstantEliminationWin(m) {
    if (!m || (m.phase !== "ACTION" && m.phase !== "POSTPLANT")) return false;

    const weAreAtk = (m.ourSide === "ATTACKER");
    const aliveUs = m.playersState.filter(p => p.alive).length;
    const aliveThem = m.oppPlayersState.filter(p => p.alive).length;

    const atkAliveCount = weAreAtk ? aliveUs : aliveThem;
    const defAliveCount = weAreAtk ? aliveThem : aliveUs;

    // 1. PHE TẤN CÔNG QUÉT SẠCH 5 NGƯỜI PHE PHÒNG THỦ -> KẾT THÚC ROUND NGAY LẬP TỨC!
    if (defAliveCount === 0 && atkAliveCount > 0) {
        // Đóng hộp thoại dừng hình Clutch (nếu đang mở)
        const clutchModal = document.getElementById('fm-clutch-modal');
        if (clutchModal) clutchModal.style.display = 'none';
        isSimPaused = false;

        if (weAreAtk) {
            concludeRoundFM27(true, `ELIMINATION! Phe Tấn Công (${state.myTeamTag}) quét sạch toàn bộ đội hình phòng ngự ${m.opponent.name}!`);
        } else {
            concludeRoundFM27(false, `ELIMINATION! Phe Tấn Công (${m.opponent.name}) hạ gục toàn bộ 5 thành viên phòng ngự của bạn!`);
        }
        return true;
    }

    // 2. PHE PHÒNG THỦ QUÉT SẠCH 5 NGƯỜI PHE TẤN CÔNG KHI CHƯA ĐẶT SPIKE -> KẾT THÚC ROUND NGAY!
    if (atkAliveCount === 0 && !m.spikePlanted) {
        const clutchModal = document.getElementById('fm-clutch-modal');
        if (clutchModal) clutchModal.style.display = 'none';
        isSimPaused = false;

        if (!weAreAtk) {
            concludeRoundFM27(true, `ELIMINATION! Phe Phòng Thủ (${state.myTeamTag}) bẻ gãy hoàn toàn đợt tấn công trước khi Spike được đặt!`);
        } else {
            concludeRoundFM27(false, `ELIMINATION! Toàn bộ đội hình Tấn Công đã nằm xuống trước khi kịp đặt Spike!`);
        }
        return true;
    }

    return false;
}

// Gắn kiểm tra tức thì ngay sau mỗi pha đấu súng (không cần đợi hết 1 giây đồng hồ)
const _wipeOrigSkirmish = resolveTacticalSkirmishBurst;
resolveTacticalSkirmishBurst = function(m, graph, walkable, ourP, oppP, preAimDelta) {
    _wipeOrigSkirmish(m, graph, walkable, ourP, oppP, preAimDelta);
    checkInstantEliminationWin(m);
};

// Gắn kiểm tra dự phòng ở mỗi nhịp đồng hồ (phòng trường hợp người cuối cùng chết do lửa Molly đốt hoặc Orbital Strike)
const _wipeOrigSecondTick = onFM27SecondTick;
onFM27SecondTick = function(m, graph) {
    if (checkInstantEliminationWin(m)) return;
    _wipeOrigSecondTick(m, graph);
};
// =========================================================================
// 22. LIVE TERRITORY CONTROL HEATMAP (MỤC 1) & OPERATOR SIGHTLINE LASER (MỤC 3)
// =========================================================================

const TERRITORY_ENGINE = {
    showOverlay: true,
    gridRes: 19,          // Chia lưới 19x19 khối không gian mượt và cực nhẹ CPU (chia ước số của 76)
    cells: [],            // Lưu điểm kiểm soát [-1.0 (Đỏ) .. 0 (Trung lập) .. +1.0 (Xanh)]
    usPct: 35,
    themPct: 35,
    updateAccum: 0,
    activeOpLasers: []    // Danh sách các tia Laser Operator đang ghim góc: { x1, y1, x2, y2, shooter, isUs, blockedBySmoke }
};

// 1. TIÊM THANH KÉO CO "MAP CONTROL %" TRÊN ĐẦU SA BÀN & NÚT BẬT/TẮT LỚP MÀU LÃNH THỔ
function injectTerritoryAndOpUI() {
    const pitch = document.querySelector('.fm-center-pitch');
    const boardBox = document.querySelector('.fm-board-container');
    if (pitch && boardBox && !document.getElementById('fm-map-control-bar')) {
        const strip = document.createElement('div');
        strip.id = 'fm-map-control-bar';
        strip.className = 'fm-map-control-strip';
        strip.innerHTML = `
            <span class="mc-label-us" id="mc-txt-us">🗺️ KIỂM SOÁT: 35%</span>
            <div class="mc-bar-track" title="Tỷ lệ không gian bản đồ đang làm chủ (Xanh: Đội bạn • Xám: Tranh chấp • Đỏ: Đối phương)">
                <div class="mc-bar-us" id="mc-fill-us" style="width:35%;"></div>
                <div class="mc-bar-neutral" id="mc-fill-neu" style="width:30%;"></div>
            </div>
            <span class="mc-label-them" id="mc-txt-them">35% ĐỊCH</span>
        `;
        pitch.insertBefore(strip, boardBox);
    }

    const tools = document.querySelector('.fm-view-tools');
    if (tools && !document.getElementById('btn-territory-layer')) {
        const btn = document.createElement('button');
        btn.id = 'btn-territory-layer';
        btn.className = 'speed-btn active';
        btn.innerHTML = '🗺️ Lãnh Thổ: BẬT';
        btn.title = 'Hiển thị vùng không gian kiểm soát Xanh/Đỏ thời gian thực trên Sa bàn';
        btn.onclick = () => {
            TERRITORY_ENGINE.showOverlay = !TERRITORY_ENGINE.showOverlay;
            btn.classList.toggle('active', TERRITORY_ENGINE.showOverlay);
            btn.innerHTML = TERRITORY_ENGINE.showOverlay ? '🗺️ Lãnh Thổ: BẬT' : '🗺️ Lãnh Thổ: TẮT';
        };
        tools.insertBefore(btn, tools.firstChild);
    }
}

// =========================================================================
// MỤC 3: QUÉT TIA LASER VẬT LÝ CHO TUYỂN THỦ CẦM OPERATOR (CHẠM TƯỜNG HOẶC CHẠM SMOKE LÀ DỪNG!)
// =========================================================================
function computeOperatorLaserRay(m, walkable, shooter, isUs) {
    // Chỉ bật tia Laser ghim góc khi tuyển thủ cầm Operator còn sống, không bị mù Flash và đang đứng kê tâm (không chạy nước rút rút lui)
    if (!shooter.alive || shooter.weapon !== "Operator" || shooter.flashedTimer > 0 || shooter.retreatTimer > 0) {
        return null;
    }
    // Kẻ địch đang di chuyển nhanh (chưa ghim góc đứng lại) thì chưa bật ống ngắm Scope
    if (shooter.waypoints && shooter.waypoints.length > 1) return null;

    const maxRange = 0.46; // Tầm ngắm cực xa xuyên suốt hành lang dài Mid / Long của Operator!
    const stepSize = 0.008;
    const cosA = Math.cos(shooter.lookAngle);
    const sinA = Math.sin(shooter.lookAngle);

    let endX = shooter.nx;
    let endY = shooter.ny;
    let blockedBySmoke = false;

    for (let dist = 0.016; dist <= maxRange; dist += stepSize) {
        const tx = shooter.nx + cosA * dist;
        const ty = shooter.ny + sinA * dist;
        if (tx < 0.04 || tx > 0.96 || ty < 0.04 || ty > 0.96) break;

        // 1. Kiểm tra xem tia ngắm có đâm trúng quả Smoke hoặc Tường Viper nào không (Cơ chế khắc chế Operator kinh điển!)
        let hitSmoke = false;
        for (const u of m.activeUtilities) {
            if (u.type === "SMOKE" && Math.hypot(tx - u.x, ty - u.y) <= 0.038) {
                hitSmoke = true; break;
            }
            if (u.type === "WALL") {
                const ccw = (ax, ay, bx, by, cx, cy) => (cy - ay) * (bx - ax) > (by - ay) * (cx - ax);
                if (ccw(shooter.nx, shooter.ny, u.x1, u.y1, u.x2, u.y2) !== ccw(tx, ty, u.x1, u.y1, u.x2, u.y2) &&
                    ccw(shooter.nx, shooter.ny, tx, ty, u.x1, u.y1) !== ccw(shooter.nx, shooter.ny, tx, ty, u.x2, u.y2)) {
                    hitSmoke = true; break;
                }
            }
        }
        if (hitSmoke) {
            blockedBySmoke = true;
            endX = tx; endY = ty;
            break;
        }

        // 2. Kiểm tra xem tia ngắm có chạm bức tường cứng trên Pixel NavGrid không
        if (walkable) {
            const gx = Math.floor(tx * GRID_N);
            const gy = Math.floor(ty * GRID_N);
            if (walkable[gy]?.[gx] === false) break;
        }

        endX = tx;
        endY = ty;
    }

    if (Math.hypot(endX - shooter.nx, endY - shooter.ny) < 0.03) return null;
    return {
        x1: shooter.nx, y1: shooter.ny,
        x2: endX, y2: endY,
        shooter, isUs, blockedBySmoke
    };
}

// Tính khoảng cách vuông góc từ 1 tuyển thủ tới đoạn thẳng Tia Laser của Operator
function distPointToSegment(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) return Math.hypot(px - x1, py - y1);
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

// Xử lý trừng phạt tức thì khi bất kỳ ai chạy chay (Dry-Peek) cắt ngang Tia Laser của Operator!
function evaluateOperatorLaserIntercepts(m, graph) {
    const walkable = getNavGrid(m.pickedMap);
    TERRITORY_ENGINE.activeOpLasers = [];

    m.playersState.forEach(p => {
        const ray = computeOperatorLaserRay(m, walkable, p, true);
        if (ray) TERRITORY_ENGINE.activeOpLasers.push(ray);
    });
    m.oppPlayersState.forEach(op => {
        const ray = computeOperatorLaserRay(m, walkable, op, false);
        if (ray) TERRITORY_ENGINE.activeOpLasers.push(ray);
    });

    if (m.phase !== "ACTION" && m.phase !== "POSTPLANT") return;

    for (const ray of TERRITORY_ENGINE.activeOpLasers) {
        const sniper = ray.shooter;
        if (!sniper.alive || sniper.fireCooldown > 0) continue;

        const targets = ray.isUs ? m.oppPlayersState : m.playersState;
        for (const victim of targets) {
            if (!victim.alive) continue;
            // Nạn nhân bước cắt thẳng vào đường tia Laser (bán kính 0.017)!
            const dToRay = distPointToSegment(victim.nx, victim.ny, ray.x1, ray.y1, ray.x2, ray.y2);
            if (dToRay <= 0.017) {
                m.siteAlerted = true;
                // Operator có thời gian lên đạn (Bolt-action reload) lâu hơn Vandal: 1.55 giây!
                sniper.fireCooldown = 1.55;
                sniper.combatFreeze = 0.45;

                // Nếu đối phương Dry-Peek không Flash, tỷ lệ Sniper bắn trúng 1 viên chí mạng 150 DMG lên tới 85-92% (tùy chỉ số Aim)!
                let hitProb = 0.78 + (sniper.aim - 85) * 0.012;
                // Nếu nạn nhân đang lướt Dash hoặc có đồng đội đi sát kẹp đôi thì khó trúng hơn một chút
                if (victim._recentCastTimer > 0) hitProb -= 0.22;
                hitProb = Math.min(0.93, Math.max(0.45, hitProb));

                const eqSkin = state.skins.find(s => s.equipped && s.baseGun === "Operator") || { color: "#ff9f43" };
                const beamCol = ray.isUs ? eqSkin.color : "#ff4655";
                m.activeTracers.push({ x1: sniper.nx, y1: sniper.ny, x2: victim.nx, y2: victim.ny, col: beamCol, ttl: 0.42 });

                // Nếu là Sniper địch bắn thì ngay lập tức lộ vị trí của Sniper đó trên bản đồ để người chơi biết đường thả Smoke khắc chế!
                if (!ray.isUs) {
                    sniper.isSpotted = true;
                    const sIdx = m.oppPlayersState.indexOf(sniper);
                    if (sIdx !== -1) m.enemyGhosts[sIdx] = { nx: sniper.nx, ny: sniper.ny, age: 0, code: sniper.agentCode };
                }

                const locName = graph.nodes[victim.curNode]?.label || "Long Sightline";

                if (Math.random() < hitProb) {
                    // ONE-SHOT 150 DAMAGE XUYÊN GIÁP NẶNG CHUẨN OPERATOR!
                    playShotSFX("Operator", true);
                    victim.hp = 0; victim.armor = 0; victim.alive = false;
                    m.deadMarkers.push({ x: victim.nx, y: victim.ny, isUs: !ray.isUs });

                    const wasFB = !m.firstBloodTaken;
                    m.firstBloodTaken = true;
                    sniper.kills++; victim.deaths++;
                    sniper.creds = Math.min(9000, (sniper.creds || 0) + 200);
                    sniper.recentKillTimer = 1.8;
                    sniper.ultPoints = Math.min(sniper.ultMax, sniper.ultPoints + 1);
                    sniper.combatScoreTotal = (sniper.combatScoreTotal || 0) + (wasFB ? 230 : 180);
                    if (wasFB) { sniper.fb++; if (ray.isUs) m.fbUs++; else m.fbThem++; }

                    m.xKillsUs += ray.isUs ? 0.88 : 0;
                    m.xKillsThem += !ray.isUs ? 0.88 : 0;
                    m.killfeedList.push({ killer: sniper.ign, victim: victim.ign, gun: "Operator", hs: false, usKill: ray.isUs });

                    const fbBadge = wasFB ? ' <strong style="color:var(--val-gold);">[FIRST BLOOD]</strong>' : '';
                    if (ray.isUs) {
                        addLog(`<span class="log-time">[${formatTime(m.clockSec)}]</span> 🎯 <strong>OPERATOR LOCKDOWN!</strong> <strong>${sniper.ign}</strong> kê tia ngắm bắn hạ 1 viên 150 DMG <strong>${victim.ign}</strong> vừa bước qua <em>${locName}</em>!${fbBadge}`, 'log-kill-us');
                        setAssManAdvice(`🎯 Cây Operator ($4,700) của ${sniper.ign} vừa khóa chết hành lang ${locName}! Đối phương chắc chắn không dám đi chay qua đó nữa.`);
                    } else {
                        addLog(`<span class="log-time">[${formatTime(m.clockSec)}]</span> 💀 <strong>DÍNH GÓC OPERATOR!</strong> <strong>${victim.ign}</strong> Dry-Peek cắt ngang tia ngắm của <strong>${sniper.ign}</strong> tại <em>${locName}</em> và bốc hơi ngay tức khắc!${fbBadge}`, 'log-kill-them');
                        setAssManAdvice(`🚨 CẢNH BÁO OPERATOR ĐỊCH! ${sniper.ign} đang cầm Op kê chết đường ${locName}! Đừng đi chay vào nữa — Hãy thả Smoke [E] cắt tia Laser, ném Flash [Q] hoặc bấm [🔄 Rotate]!`);
                    }

                    updateTelemetryUI(m);
                    renderFM27SidePanels();
                    checkInstantEliminationWin(m);
                } else {
                    // Viên Operator sượt qua tai (Whiffed Shot!) -> Nạn nhân hoảng hồn giật lùi ngay lập tức vào sau tường trong khi Sniper mất 1.55s lên đạn!
                    playShotSFX("Operator", false);
                    triggerTacticalFallBack(victim, m, !ray.isUs);
                    addLog(`<span class="log-time">[${formatTime(m.clockSec)}]</span> 💨 <strong>OP WHIFF & RETREAT!</strong> ${sniper.ign} bắn trượt viên Operator trong gang tấc tại <em>${locName}</em> — ${victim.ign} lập tức rụt người về sau tường bảo toàn mạng!`, 'log-info');
                    if (!ray.isUs) {
                        setAssManAdvice(`⚠️ Tiếng súng Operator của ${sniper.ign} vừa nổ ở ${locName}! Hãy dùng Smoke che đường ngắm trước khi tiến lên!`);
                    }
                }
                break; // Sniper cần 1.55s kéo khóa nòng cho viên tiếp theo
            }
        }
    }
}

// =========================================================================
// MỤC 1: TÍNH TOÁN MA TRẬN LÃNH THỔ XANH / ĐỎ (TERRITORY CONTROL %) MỖI 0.25 GIÂY
// =========================================================================
function recomputeTerritoryInfluence(m) {
    const walkable = getNavGrid(m.pickedMap);
    const R = TERRITORY_ENGINE.gridRes;
    const step = GRID_N / R; // 76 / 19 = 4 ô NavGrid mỗi khối lãnh thổ

    let usCells = 0, themCells = 0, totalWalkable = 0;
    const newCells = [];

    // Tập hợp các nguồn gây ảnh hưởng của Đội Bạn (Vị trí đứng + Hướng nón kê súng + Bẫy Sentinel + Tia Laser Op)
    const aliveUs = m.playersState.filter(p => p.alive);
    // Tập hợp nguồn ảnh hưởng Địch (Tôn trọng Fog of War: Khi bật Fog, chỉ tính vùng Đỏ từ kẻ địch ĐÃ LỘ DIỆN, Bóng mờ dấu hỏi ? và phần Sâu trong Site phòng thủ của địch!)
    const knownFoes = [];
    m.oppPlayersState.forEach((op, idx) => {
        if (!op.alive) return;
        if (!fogOfWarEnabled || m.phase === "BUY" || op.isSpotted) {
            knownFoes.push({ x: op.nx, y: op.ny, angle: op.lookAngle, weight: 1.0, hasCone: true });
        } else if (m.enemyGhosts[idx]) {
            knownFoes.push({ x: m.enemyGhosts[idx].nx, y: m.enemyGhosts[idx].ny, angle: 0, weight: 0.72, hasCone: false });
        }
    });

    // Mặc định vùng Spawn & Hậu phương chưa dò tới của Đối phương vẫn mang áp lực Đỏ nhẹ để bản đồ có biên giới chiến tuyến rõ ràng!
    const graph = getMapGraph(m.pickedMap);
    const enemyAnchorKey = m.ourSide === "ATTACKER" ? "defSpawn" : "atkSpawn";
    if (graph.nodes[enemyAnchorKey]) {
        knownFoes.push({ x: graph.nodes[enemyAnchorKey].x, y: graph.nodes[enemyAnchorKey].y, angle: 0, weight: 0.65, hasCone: false });
    }
    if (m.ourSide === "ATTACKER" && !m.spikePlanted) {
        Object.values(graph.sites).forEach(sk => {
            if (graph.nodes[sk]) knownFoes.push({ x: graph.nodes[sk].x, y: graph.nodes[sk].y, angle: Math.PI / 2, weight: 0.52, hasCone: false });
        });
    }

    for (let ry = 0; ry < R; ry++) {
        for (let rx = 0; rx < R; rx++) {
            // Kiểm tra khối 4x4 này có phải là đường đi bộ trên bản đồ không (chỉ tô màu lên lòng đường, KHÔNG tô lem ra nền đen ngoài tường!)
            let walkableSub = 0;
            if (walkable) {
                for (let sy = 0; sy < step; sy++) {
                    for (let sx = 0; sx < step; sx++) {
                        if (walkable[ry * step + sy]?.[rx * step + sx]) walkableSub++;
                    }
                }
                if (walkableSub < 4) continue;
            }

            const cx = (rx + 0.5) / R;
            const cy = (ry + 0.5) / R;
            totalWalkable++;

            let usPower = 0;
            for (const u of aliveUs) {
                const d = Math.hypot(cx - u.nx, cy - u.ny);
                if (d < 0.20) {
                    // Ảnh hưởng xung quanh vị trí đứng
                    let pwr = (1 - d / 0.20) * 1.15;
                    // Cộng thêm quyền kiểm soát mạnh theo hướng nòng súng đang kê!
                    const angToCell = Math.atan2(cy - u.ny, cx - u.nx);
                    const diff = Math.abs(Math.atan2(Math.sin(angToCell - u.lookAngle), Math.cos(angToCell - u.lookAngle)));
                    if (diff < 0.48 && (!walkable || hasClearSight2D(walkable, m, u.nx, u.ny, cx, cy, 0.22))) {
                        pwr += 0.65;
                    }
                    usPower += pwr;
                }
            }
            // Bẫy Sentinel của đội ta giữ quyền kiểm soát thông tin vùng sườn (Flank Control)!
            (m.traps || []).forEach(tr => {
                if (tr.isUs && !tr.destroyed) {
                    const d = Math.hypot(cx - tr.x, cy - tr.y);
                    if (d < 0.11) usPower += (1 - d / 0.11) * 0.65;
                }
            });

            let themPower = 0;
            for (const f of knownFoes) {
                const d = Math.hypot(cx - f.x, cy - f.y);
                if (d < 0.20) {
                    let pwr = (1 - d / 0.20) * 1.15 * f.weight;
                    if (f.hasCone) {
                        const angToCell = Math.atan2(cy - f.y, cx - f.x);
                        const diff = Math.abs(Math.atan2(Math.sin(angToCell - f.angle), Math.cos(angToCell - f.angle)));
                        if (diff < 0.48 && (!walkable || hasClearSight2D(walkable, m, f.x, f.y, cx, cy, 0.22))) {
                            pwr += 0.65;
                        }
                    }
                    themPower += pwr;
                }
            }

            // Tia Laser của Operator cộng quyền khống chế tuyệt đối dọc theo hành lang ngắm bắn!
            TERRITORY_ENGINE.activeOpLasers.forEach(ray => {
                if (distPointToSegment(cx, cy, ray.x1, ray.y1, ray.x2, ray.y2) < 0.045) {
                    if (ray.isUs) usPower += 1.25;
                    else if (!fogOfWarEnabled || ray.shooter.isSpotted) themPower += 1.25;
                }
            });

            const net = usPower - themPower;
            if (net > 0.22) {
                usCells++;
                newCells.push({ rx, ry, val: Math.min(1, net) });
            } else if (net < -0.22) {
                themCells++;
                newCells.push({ rx, ry, val: Math.max(-1, net) });
            }
        }
    }

    TERRITORY_ENGINE.cells = newCells;
    if (totalWalkable > 0) {
        TERRITORY_ENGINE.usPct = Math.round((usCells / totalWalkable) * 100);
        TERRITORY_ENGINE.themPct = Math.round((themCells / totalWalkable) * 100);
    }

    // Cập nhật Thanh Kéo Co Map Control % trên giao diện
    const neuPct = Math.max(0, 100 - TERRITORY_ENGINE.usPct - TERRITORY_ENGINE.themPct);
    const elUs = document.getElementById('mc-txt-us');
    const elThem = document.getElementById('mc-txt-them');
    const fillUs = document.getElementById('mc-fill-us');
    const fillNeu = document.getElementById('mc-fill-neu');

    if (elUs && fillUs) {
        const bonusTag = TERRITORY_ENGINE.usPct >= 55 ? ' 🔥(+SPACE)' : '';
        elUs.innerText = `🗺️ ${state.myTeamTag} CONTROL: ${TERRITORY_ENGINE.usPct}%${bonusTag}`;
        elThem.innerText = `${TERRITORY_ENGINE.themPct}% ${m.opponent.tag}`;
        fillUs.style.width = `${TERRITORY_ENGINE.usPct}%`;
        fillNeu.style.width = `${neuPct}%`;
    }
}

// Gắn tính toán Tia Laser Operator & Quyền Kiểm Soát Bản Đồ vào vòng lặp chính (Thưởng lợi thế chiến thuật khi kiểm soát > 55% bản đồ!)
const _terrOrigStepSim = stepFM27Simulation;
stepFM27Simulation = function(m, dt) {
    _terrOrigStepSim(m, dt);
    if (!m) return;

    const graph = getMapGraph(m.pickedMap);
    evaluateOperatorLaserIntercepts(m, graph);

    TERRITORY_ENGINE.updateAccum += dt;
    if (TERRITORY_ENGINE.updateAccum >= 0.24) {
        TERRITORY_ENGINE.updateAccum = 0;
        recomputeTerritoryInfluence(m);

        // Thưởng/Phạt chiến thuật thật từ Map Control: Đội nào bóp nghẹt không gian (> 55% bản đồ) sẽ dễ bắt bài đường xoay tua của địch hơn!
        if (m.phase === "ACTION" || m.phase === "POSTPLANT") {
            const prevSpaceBonus = m._appliedSpaceBonus || 0;
            let newSpaceBonus = 0;
            if (TERRITORY_ENGINE.usPct - TERRITORY_ENGINE.themPct >= 18) newSpaceBonus = 1.8;
            else if (TERRITORY_ENGINE.themPct - TERRITORY_ENGINE.usPct >= 18) newSpaceBonus = -1.8;

            if (newSpaceBonus !== prevSpaceBonus) {
                m.liveAdvantage = (m.liveAdvantage || 0) - prevSpaceBonus + newSpaceBonus;
                m._appliedSpaceBonus = newSpaceBonus;
                updateTelemetryUI(m);
            }
        }
    }
};

const _terrOrigStartBuy = startBuyPhaseFM27;
startBuyPhaseFM27 = function() {
    _terrOrigStartBuy();
    injectTerritoryAndOpUI();
    if (state?.match) {
        state.match._appliedSpaceBonus = 0;
        recomputeTerritoryInfluence(state.match);
    }
};

// =========================================================================
// VẼ LỚP PHỦ LÃNH THỔ (XANH NGỌC / ĐỎ CAM) & TIA LASER OPERATOR LÊN SA BÀN 2D (TƯƠNG THÍCH AUTO-ZOOM!)
// =========================================================================
const _terrOrigZoomInnerDraw = _zoomOrigDrawBoard; // Hàm vẽ trong hệ tọa độ thế giới trước khi đóng khung Zoom!
drawPureFM27Board = function(m) {
    const canvas = document.getElementById('tactical-map-canvas');
    if (!canvas || !m) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;
    const sc = TACTICAL_CAMERA.curScale || 1.0;

    const renderWorldWithTerritoryAndLasers = () => {
        // 1. Vẽ bản đồ gốc và toàn bộ tuyển thủ / kỹ năng
        _terrOrigZoomInnerDraw(m);

        // 2. Phủ lớp màu Lãnh Thổ Kiểm Soát (Soft Territory Influence Tiles - Độ trong suốt tinh tế 0.14 nên không che khuất bất cứ chi tiết nào!)
        if (TERRITORY_ENGINE.showOverlay && TERRITORY_ENGINE.cells.length > 0) {
            const R = TERRITORY_ENGINE.gridRes;
            const cellW = W / R;
            const cellH = H / R;
            ctx.save();
            for (const c of TERRITORY_ENGINE.cells) {
                const intensity = Math.min(0.19, 0.07 + Math.abs(c.val) * 0.12);
                ctx.fillStyle = c.val > 0
                    ? `rgba(0, 229, 176, ${intensity})`
                    : `rgba(255, 70, 85, ${intensity})`;
                ctx.fillRect(c.rx * cellW + 1, c.ry * cellH + 1, cellW - 2, cellH - 2);
            }
            ctx.restore();
        }

        // 3. Vẽ Tia Laser Sắc Lạnh của Khẩu Operator ($4,700) & Điểm Chặn Cắt Tia Khi Bị Đè Smoke!
        TERRITORY_ENGINE.activeOpLasers.forEach(ray => {
            // Tôn trọng Fog of War: Chỉ thấy tia Laser của Sniper địch khi Sniper địch đã bị phát hiện (hoặc tắt Fog of War)!
            if (!ray.isUs && fogOfWarEnabled && (m.phase === "ACTION" || m.phase === "POSTPLANT") && !ray.shooter.isSpotted) {
                return;
            }

            const x1 = ray.x1 * W, y1 = ray.y1 * H;
            const x2 = ray.x2 * W, y2 = ray.y2 * H;
            const laserCol = ray.isUs ? "#00f0ff" : "#ff2e43";

            ctx.save();
            // Ánh sáng Laser mảnh xuyên hành lang
            ctx.strokeStyle = laserCol;
            ctx.lineWidth = ray.shooter.fireCooldown > 0 ? 1.0 : 2.0;
            ctx.globalAlpha = ray.shooter.fireCooldown > 0 ? 0.35 : 0.88; // Mờ đi trong 1.55s khi Sniper đang kéo khóa nòng nạp đạn!
            ctx.shadowColor = laserCol;
            ctx.shadowBlur = 8;
            if (ray.blockedBySmoke) ctx.setLineDash([5, 3]);

            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();

            // Chấm tâm Hồng ngoại (Red Dot) ở điểm cuối chạm tường hoặc chạm Smoke
            ctx.setLineDash([]);
            ctx.fillStyle = ray.blockedBySmoke ? "#e5b84b" : laserCol;
            ctx.beginPath();
            ctx.arc(x2, y2, ray.blockedBySmoke ? 4.2 : 3.0, 0, Math.PI * 2);
            ctx.fill();

            // Nếu tia Operator bị Smoke chặn cụt -> Hiện ký hiệu nhỏ báo đã khóa góc Op thành công!
            if (ray.blockedBySmoke) {
                ctx.fillStyle = "#e5b84b";
                ctx.font = "900 8px Segoe UI";
                ctx.textAlign = "center";
                ctx.fillText("💨 BLOCKED", x2, y2 - 7);
            } else if (ray.shooter.fireCooldown <= 0) {
                // Ký hiệu cảnh báo đường ngắm tử thần ở giữa tia
                const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
                ctx.fillStyle = "rgba(8, 12, 18, 0.85)";
                ctx.fillRect(mx - 20, my - 7, 40, 12);
                ctx.fillStyle = laserCol;
                ctx.font = "900 8px Segoe UI";
                ctx.textAlign = "center";
                ctx.fillText("🎯 OP LINE", mx, my + 2);
            }
            ctx.restore();
        });
    };

    if (sc > 1.01) {
        ctx.clearRect(0, 0, W, H);
        ctx.save();
        ctx.translate(W / 2, H / 2);
        ctx.scale(sc, sc);
        ctx.translate(-TACTICAL_CAMERA.curX * W, -TACTICAL_CAMERA.curY * H);
        renderWorldWithTerritoryAndLasers();
        ctx.restore();

        ctx.save();
        ctx.fillStyle = "rgba(8, 14, 22, 0.86)";
        ctx.strokeStyle = "rgba(0, 229, 176, 0.45)";
        ctx.lineWidth = 1;
        ctx.fillRect(12, H - 28, 152, 18);
        ctx.strokeRect(12, H - 28, 152, 18);
        ctx.fillStyle = "#00e5b0";
        ctx.font = "800 9.5px Segoe UI";
        ctx.textAlign = "left";
        ctx.fillText(`🔍 SPOTLIGHT ZOOM ${sc.toFixed(2)}x`, 19, H - 15.5);
        ctx.restore();
    } else {
        renderWorldWithTerritoryAndLasers();
    }
};

// Khởi chạy ngay lập tức
setTimeout(() => {
    injectTerritoryAndOpUI();
    if (state?.match) recomputeTerritoryInfluence(state.match);
}, 250);
// =========================================================================
// 23. HỆ THỐNG AUTO TRONG TRẬN ĐẤU (AUTO-PLAY LIÊN TỤC, AUTO-IGL CẦM QUÂN & QUICK SIM)
// =========================================================================

const AUTO_COACH = {
    autoPlayRounds: false,   // Tự động Hạ Rào -> Qua Hiệp -> Tự xử lý Clutch Modal
    autoIGLDecisions: false, // Trợ lý tự gọi Rotate / Execute / Save / Timeout / Cứu Spike
    transitionTimer: 0,      // Đếm nhịp nghỉ 1.5s giữa các hiệp để kịp nhìn bảng điểm
    lastIGLCallRound: -1,
    lastLossStreakChecked: 0,
    supervisorInterval: null
};

// 1. TIÊM GIAO DIỆN NÚT AUTO NGAY TRÊN THANH TỐC ĐỘ & BẢNG ĐIỀU KHIỂN CHIẾN THUẬT
function injectAutoMatchControls() {
    // A. Nút [🤖 AUTO] gọn ngay cạnh nút tốc độ 1x 2x 4x dưới chân Sa bàn
    const speedGroup = document.querySelector('.fm-speed-group');
    if (speedGroup && !document.getElementById('spd-auto-btn')) {
        const quickAutoBtn = document.createElement('button');
        quickAutoBtn.id = 'spd-auto-btn';
        quickAutoBtn.className = 'speed-btn';
        quickAutoBtn.innerHTML = '🤖 AUTO: TẮT';
        quickAutoBtn.title = 'Tự động chạy liên tục qua các hiệp & để IGL tự điều phối bài đánh';
        quickAutoBtn.onclick = () => toggleFullAutoMatch();
        speedGroup.insertBefore(quickAutoBtn, speedGroup.firstChild);
    }

    // B. Thanh 4 nút điều khiển Auto chuyên sâu & Tua nhanh kết quả ngay phía trên nút Hạ Rào
    const startBtn = document.getElementById('btn-start-round');
    if (startBtn && startBtn.parentElement && !document.getElementById('fm-auto-control-bar')) {
        const bar = document.createElement('div');
        bar.id = 'fm-auto-control-bar';
        bar.className = 'fm-auto-bar';
        bar.innerHTML = `
            <button class="btn-auto-mode" id="btn-toggle-autoplay" onclick="toggleAutoPlayRounds()" title="Tự động mua súng, hạ rào và chuyển sang hiệp tiếp theo không cần bấm tay">
                🤖 Auto Qua Hiệp: TẮT
            </button>
            <button class="btn-auto-mode" id="btn-toggle-autoigl" onclick="toggleAutoIGL()" title="Trợ lý IGL tự động gọi Xả đồ, Rotate khi địch Stack, Cứu Spike, Lùi Save súng và gọi Timeout">
                🧠 Auto-IGL Gọi Bài: TẮT
            </button>
            <button class="btn-sim-fast" onclick="quickSimSingleRound()" title="Tính toán kết quả nhanh cho riêng hiệp đấu hiện tại">
                ⏩ Sim Hiệp Này
            </button>
            <button class="btn-sim-fast" onclick="quickSimEntireMap()" title="Mô phỏng nhanh toàn bộ các hiệp còn lại của Map đấu này">
                ⚡ Sim Hết Map
            </button>
        `;
        startBtn.parentElement.insertAdjacentElement('beforebegin', bar);
    }

    syncAutoButtonsUI();
}

function syncAutoButtonsUI() {
    const spdBtn = document.getElementById('spd-auto-btn');
    const playBtn = document.getElementById('btn-toggle-autoplay');
    const iglBtn = document.getElementById('btn-toggle-autoigl');

    const fullOn = AUTO_COACH.autoPlayRounds;
    if (spdBtn) {
        spdBtn.classList.toggle('active', fullOn);
        spdBtn.innerHTML = fullOn ? '🤖 AUTO: BẬT' : '🤖 AUTO: TẮT';
    }
    if (playBtn) {
        playBtn.classList.toggle('active-auto', AUTO_COACH.autoPlayRounds);
        playBtn.innerHTML = AUTO_COACH.autoPlayRounds ? '🤖 Auto Qua Hiệp: BẬT' : '🤖 Auto Qua Hiệp: TẮT';
    }
    if (iglBtn) {
        iglBtn.classList.toggle('active-igl', AUTO_COACH.autoIGLDecisions);
        iglBtn.innerHTML = AUTO_COACH.autoIGLDecisions ? '🧠 Auto-IGL Gọi Bài: BẬT' : '🧠 Auto-IGL Gọi Bài: TẮT';
    }
}

// Bấm nút [🤖 AUTO] trên thanh tốc độ sẽ bật/tắt đồng thời cả Auto Qua Hiệp lẫn Auto-IGL
function toggleFullAutoMatch() {
    const nextState = !AUTO_COACH.autoPlayRounds;
    AUTO_COACH.autoPlayRounds = nextState;
    AUTO_COACH.autoIGLDecisions = nextState;
    AUTO_COACH.transitionTimer = 0;
    syncAutoButtonsUI();

    if (nextState) {
        if (isSimPaused) {
            const pauseBtn = document.getElementById('spd-pause');
            if (pauseBtn) togglePauseSim(pauseBtn);
        }
        setAssManAdvice('🤖 ĐÃ BẬT CHẾ ĐỘ AUTO TOÀN DIỆN: Trợ lý HLV & IGL sẽ tự động điều hành mua súng, gọi bài giữa hiệp và chuyển round liên tục!');
    } else {
        setAssManAdvice('✋ Đã tắt Auto — Toàn quyền điều khiển nhịp độ hiệp đấu trở lại tay bạn.');
    }
}

function toggleAutoPlayRounds() {
    AUTO_COACH.autoPlayRounds = !AUTO_COACH.autoPlayRounds;
    AUTO_COACH.transitionTimer = 0;
    syncAutoButtonsUI();
}

function toggleAutoIGL() {
    AUTO_COACH.autoIGLDecisions = !AUTO_COACH.autoIGLDecisions;
    syncAutoButtonsUI();
}

// =========================================================================
// 2. BỘ NÃO GIÁM SÁT AUTO ĐỘC LẬP (CHẠY MỖI 350MS ĐỂ KHÔNG BAO GIỜ KẸT Ở BUY / ENDROUND / CLUTCH)
// =========================================================================
function runAutoSupervisorTick() {
    const m = state?.match;
    const simSec = document.getElementById('sim-section');
    if (!m || !simSec || simSec.style.display === 'none') return;

    // Nếu Map hoặc Series Bo3 đã kết thúc hoàn toàn -> Tạm nghỉ chờ HLV bấm sang Map mới (để còn kịp chọn Tướng!)
    const nextMapBtn = document.getElementById('btn-next-bo3-map');
    const newMatchBtn = document.getElementById('btn-new-match');
    if (m.seriesFinished || (nextMapBtn && nextMapBtn.style.display !== 'none') || (newMatchBtn && newMatchBtn.style.display !== 'none')) {
        return;
    }

    // A. TỰ ĐỘNG GIẢI QUYẾT HỘP THOẠI DỪNG HÌNH CLUTCH 1vX NẾU ĐANG BẬT AUTO!
    const clutchModal = document.getElementById('fm-clutch-modal');
    if (clutchModal && clutchModal.style.display === 'flex' && (AUTO_COACH.autoPlayRounds || AUTO_COACH.autoIGLDecisions)) {
        AUTO_COACH.transitionTimer += 0.35;
        if (AUTO_COACH.transitionTimer >= 1.2) {
            AUTO_COACH.transitionTimer = 0;
            const hero = m.playersState.find(p => p.alive);
            let bestChoice = 'MINDGAME';
            if (hero) {
                if (hero.aim >= hero.clutch && hero.aim >= hero.sense) bestChoice = 'SWING';
                else if (hero.sense > hero.clutch) bestChoice = 'OFFANGLE';
            }
            resolveClutchDecision(bestChoice);
        }
        return;
    }

    if (isSimPaused) return;

    // B. AUTO-IGL: TỰ ĐỘNG GỌI TIMEOUT KHI ĐỘI BỊ TÂM LÝ HOẶC ĐỊCH LÊN CHUỖI THẮNG DÀI (TRONG BUY PHASE)
    if (AUTO_COACH.autoIGLDecisions && m.phase === "BUY" && m.timeoutsLeft > 0) {
        const tiltedCount = m.playersState.filter(p => (p.confidence ?? 50) <= 28).length;
        const losingMomentum = m.lossStreakUs >= 2 && m.round >= 4 && AUTO_COACH.lastLossStreakChecked !== m.round;
        if (tiltedCount >= 2 || (losingMomentum && m.scoreThem > m.scoreUs)) {
            AUTO_COACH.lastLossStreakChecked = m.round;
            callTacticalTimeout();
        }
    }

    // C. AUTO-PLAY: TỰ ĐỘNG HẠ RÀO TỪ BUY PHASE & TỰ QUA HIỆP MỚI TỪ ENDROUND
    if (AUTO_COACH.autoPlayRounds && (m.phase === "BUY" || m.phase === "ENDROUND")) {
        const startBtn = document.getElementById('btn-start-round');
        if (startBtn && !startBtn.disabled) {
            AUTO_COACH.transitionTimer += 0.35;
            // Nghỉ 1.4 giây ở Buy Phase / End Round để người xem kịp nhìn kinh tế và tỉ số rồi tự bấm tiếp!
            if (AUTO_COACH.transitionTimer >= 1.4) {
                AUTO_COACH.transitionTimer = 0;
                // Nếu ở Buy Phase và bật Auto-IGL, tự động chọn cấu trúc vây hãm linh hoạt để AI địch không bắt bài!
                if (m.phase === "BUY" && AUTO_COACH.autoIGLDecisions) {
                    const tacSel = document.getElementById('select-tactic');
                    const buySel = document.getElementById('select-buy');
                    if (buySel && buySel.value !== 'auto') {
                        buySel.value = 'auto';
                        applyTeamBuyPolicy();
                    }
                    if (tacSel) {
                        const opts = ['default', 'split', 'exec', 'fake'];
                        tacSel.value = opts[(m.round + m.scoreUs) % opts.length];
                    }
                }
                startBtn.click();
            }
        }
        return;
    }

    // D. AUTO-IGL GIỮA HIỆP (MID-ROUND TACTICAL AI CO-PILOT)
    if (AUTO_COACH.autoIGLDecisions && (m.phase === "ACTION" || m.phase === "POSTPLANT")) {
        const aliveUs = m.playersState.filter(p => p.alive);
        const aliveThem = m.oppPlayersState.filter(p => p.alive);
        if (aliveUs.length === 0 || aliveThem.length === 0) return;

        // 1. Ưu tiên khẩn cấp: Spike đang bị rơi dưới đất ở phe Công -> Tự động cắt Smoke ra nhặt lại Spike ngay!
        if (m.ourSide === "ATTACKER" && m.droppedSpike && !m.spikePlanted) {
            const runners = aliveUs.some(p => p.behaviorTag === "💣 RECOVER SPIKE!");
            if (!runners && typeof orderSmokeAndRecoverSpike === 'function') {
                orderSmokeAndRecoverSpike();
                return;
            }
        }

        // 2. Quyết định Bảo Toàn Kinh Tế (Save Súng): Nếu quân số thua thiệt quá nặng (1v4, 1v5, hoặc 2v5 cầm súng đắt tiền) -> Gọi Lùi Save Súng!
        const hasExpensiveGuns = aliveUs.some(p => ["Vandal", "Phantom", "Operator"].includes(p.weapon));
        const impossibleRetake = (m.ourSide === "DEFENDER" && m.spikePlanted && aliveThem.length - aliveUs.length >= 3 && m.clockSec <= 26);
        const impossibleAttack = (m.ourSide === "ATTACKER" && !m.spikePlanted && aliveUs.length === 1 && aliveThem.length >= 4 && m.clockSec <= 38);

        if (!m.savingMode && hasExpensiveGuns && (impossibleRetake || impossibleAttack) && m.scoreThem < 12) {
            issueMidRoundCall('save');
            addLog(`<span class="log-time">[${formatTime(m.clockSec)}]</span> 🧠 <strong>AUTO-IGL:</strong> Đánh giá tỷ lệ thắng quá thấp — Ra lệnh <strong>Lùi Save Súng</strong> giữ kinh tế cho hiệp sau!`, 'log-sys');
            return;
        }

        // Mỗi hiệp IGL chỉ ra 1-2 quyết định chuyển hướng lớn (Rotate hoặc Set-Play/Execute) để đội hình không bị giật cục
        if (AUTO_COACH.lastIGLCallRound === m.round || m.spikePlanted || m.savingMode) return;

        if (m.ourSide === "ATTACKER") {
            // 3. Phát hiện ổ phục kích / Địch Stack đông (>= 3 kẻ địch lộ diện trước mặt hoặc trúng bài Anti-Strat) -> Gọi Rotate đổi Site ngay!
            const graph = getMapGraph(m.pickedMap);
            const siteNode = graph.nodes[graph.sites[m.targetSite]];
            const enemiesNearTarget = siteNode
                ? aliveThem.filter(e => e.isSpotted && Math.hypot(e.nx - siteNode.x, e.ny - siteNode.y) < 0.24).length
                : 0;
            const enemyOpHolding = typeof TERRITORY_ENGINE !== 'undefined' &&
                TERRITORY_ENGINE.activeOpLasers.some(r => !r.isUs && r.shooter.isSpotted && !r.blockedBySmoke);

            if ((enemiesNearTarget >= 3 || enemyOpHolding) && m.clockSec >= 42) {
                AUTO_COACH.lastIGLCallRound = m.round;
                issueMidRoundCall('rotate');
                addLog(`<span class="log-time">[${formatTime(m.clockSec)}]</span> 🧠 <strong>AUTO-IGL READ:</strong> Phát hiện phòng tuyến địch dày đặc${enemyOpHolding ? ' (có Tia Operator)' : ''} tại ${m.targetSite} — Lập tức gọi <strong>Rotate Đổi Cánh</strong>!`, 'log-sys');
                return;
            }

            // 4. Đúng nhịp chín muồi (Đồng hồ xuống 64s hoặc Đội kiểm soát >= 54% Bản đồ) -> Tự tung Bài Tủ Playbook (F1/F2) hoặc lệnh Xả Đồ Vào Site!
            const goodSpace = typeof TERRITORY_ENGINE !== 'undefined' && TERRITORY_ENGINE.usPct >= 54;
            if ((m.clockSec <= 65 || goodSpace) && m.execPhaseState === "DEFAULT_HOLD") {
                AUTO_COACH.lastIGLCallRound = m.round;
                if (!m._setPlayUsedThisRound && typeof executeCustomSetPlay === 'function' && Math.random() < 0.55) {
                    const slot = m.targetSite.includes("B") ? "F2" : "F1";
                    executeCustomSetPlay(slot);
                } else {
                    issueMidRoundCall('exec');
                }
            }
        } else {
            // 5. Khi ở phe Phòng Thủ: Nếu có tuyển thủ sát mốc đầy Ultimate và đầu hiệp đang yên tĩnh -> Điều ra ăn Ngọc Ult Orb!
            const nearUlt = aliveUs.some(p => p.ultMax - p.ultPoints === 1);
            if (nearUlt && m.clockSec >= 75 && m.clockSec <= 86 && typeof orderClaimUltOrb === 'function') {
                AUTO_COACH.lastIGLCallRound = m.round;
                orderClaimUltOrb();
            }
        }

        // 6. Tự động kích hoạt Ultimate của tuyển thủ nếu họ đầy điểm trong pha giao tranh căng thẳng mà chưa kịp bật
        const ultReadyPlayerIdx = m.playersState.findIndex(p => p.alive && p.ultPoints >= p.ultMax);
        if (ultReadyPlayerIdx !== -1 && (m.spikePlanted || m.execPhaseState === "ENTRY_GO") && aliveUs.length <= aliveThem.length + 1) {
            executeAgentUltimate(m, m.playersState[ultReadyPlayerIdx], true, false);
        }
    }
}

// =========================================================================
// 3. TÍNH NĂNG MÔ PHỎNG NHANH TỨC THÌ (⏩ SIM HIỆP NÀY & ⚡ SIM HẾT MAP CHUẨN FM)
// =========================================================================
function quickSimSingleRound() {
    const m = state?.match;
    if (!m || m.seriesFinished) return false;

    const nextMapBtn = document.getElementById('btn-next-bo3-map');
    const newMatchBtn = document.getElementById('btn-new-match');
    if ((nextMapBtn && nextMapBtn.style.display !== 'none') || (newMatchBtn && newMatchBtn.style.display !== 'none')) {
        return false;
    }

    // Nếu đang dừng ở màn hình kết thúc hiệp trước -> Chuyển sang Buy Phase hiệp mới trước khi tính toán
    if (m.phase === "ENDROUND") {
        startBuyPhaseFM27();
    }
    // Nếu đang ở Buy Phase -> Triển khai trang bị súng ống thật cho cả 2 đội trước khi đọ sức mạnh!
    if (m.phase === "BUY") {
        launchActionFM27();
    }

    // Đóng hộp thoại Clutch nếu đang mở
    const clutchModal = document.getElementById('fm-clutch-modal');
    if (clutchModal) clutchModal.style.display = 'none';
    isSimPaused = false;

    // Tính tỷ lệ thắng thực tế dựa trên: Hỏa lực Súng + Giáp + Chỉ số OVR Tuyển thủ + Patch Synergy
    const calcTeamCombatPower = (list) => list.reduce((sum, p) => {
        if (!p.alive) return sum;
        const gunPwr = (typeof getWeaponInfo === 'function' ? getWeaponInfo(p.weapon).power : 4.0) * 8.5;
        const armorPwr = (p.armor || 0) * 0.35;
        const skillPwr = (p.aim * 0.4 + p.sense * 0.3 + p.clutch * 0.3);
        const mentalMod = ((p.confidence ?? 50) - 50) * 0.15;
        return sum + gunPwr + armorPwr + skillPwr + mentalMod;
    }, 0);

    const usPower = calcTeamCombatPower(m.playersState) + (m.synergyBonus || 0) * 6;
    const themPower = calcTeamCombatPower(m.oppPlayersState);
    const winProb = Math.max(0.15, Math.min(0.85, 0.5 + (usPower - themPower) / 360));
    const weWin = Math.random() < winProb;

    // Phân bổ K/D/A, ACS, Tiền thưởng mạng (+$200) và số người sống sót giữ súng (Carryover) hợp lý như đấu thật!
    const winners = weWin ? m.playersState : m.oppPlayersState;
    const losers = weWin ? m.oppPlayersState : m.playersState;

    // Số người ngã xuống bên đội thắng (0 đến 4 người)
    const winnerDeaths = Math.min(4, Math.floor(Math.random() * (Math.abs(usPower - themPower) > 65 ? 3 : 5)));
    // Đội thua chết hết 5 người (hoặc 1 người sống sót Save súng 20% trường hợp)
    const loserSavedOne = Math.random() < 0.18;
    const loserDeaths = loserSavedOne ? 4 : 5;

    // Đánh dấu người sống / chết để Engine Kinh Tế Riot tính chuẩn tiền giữ súng và phạt Save $1,000!
    const shuffledWin = [...winners].sort(() => Math.random() - 0.5);
    shuffledWin.forEach((p, idx) => {
        if (idx < winnerDeaths) { p.alive = false; p.hp = 0; p.deaths++; }
        else { p.alive = true; p.hp = Math.max(22, Math.round(100 - Math.random() * 55)); }
    });

    const shuffledLose = [...losers].sort(() => Math.random() - 0.5);
    shuffledLose.forEach((p, idx) => {
        if (idx < loserDeaths) { p.alive = false; p.hp = 0; p.deaths++; }
        else { p.alive = true; p.hp = Math.max(30, p.hp); }
    });

    // Cộng Kills, Assists, Ult Points & +$200 Creds mỗi mạng
    const distributeKills = (team, totalKillsToAward, isFirstBloodTeam) => {
        for (let k = 0; k < totalKillsToAward; k++) {
            const fragger = team.sort((a, b) => (b.aim + Math.random() * 25) - (a.aim + Math.random() * 25))[0];
            fragger.kills++;
            fragger.creds = Math.min(9000, (fragger.creds || 0) + 200);
            fragger.ultPoints = Math.min(fragger.ultMax, fragger.ultPoints + 1);
            fragger.combatScoreTotal = (fragger.combatScoreTotal || 0) + (k === 0 && isFirstBloodTeam ? 210 : 155);
            if (k === 0 && isFirstBloodTeam) {
                fragger.fb = (fragger.fb || 0) + 1;
                if (team === m.playersState) m.fbUs++; else m.fbThem++;
            }
            const assister = team.find(a => a !== fragger && Math.random() < 0.45);
            if (assister) assister.assists++;
        }
    };

    const usGotFB = Math.random() < winProb;
    distributeKills(winners, loserDeaths, weWin ? usGotFB : !usGotFB);
    distributeKills(losers, winnerDeaths, weWin ? !usGotFB : usGotFB);

    // Ghi nhận Đặt / Gỡ Spike hợp lý cho chỉ số thống kê
    const plantedSim = Math.random() < 0.58;
    if (plantedSim) {
        const atkList = m.ourSide === "ATTACKER" ? m.playersState : m.oppPlayersState;
        const planter = atkList[Math.floor(Math.random() * atkList.length)];
        planter.plants = (planter.plants || 0) + 1;
        atkList.forEach(p => { p.creds = Math.min(9000, (p.creds || 0) + 300); });

        if ((weWin && m.ourSide === "DEFENDER") || (!weWin && m.ourSide === "ATTACKER")) {
            const defList = (m.ourSide === "DEFENDER" ? m.playersState : m.oppPlayersState).filter(p => p.alive);
            if (defList[0]) defList[0].defuses = (defList[0].defuses || 0) + 1;
        }
    }

    const winReason = loserSavedOne
        ? `QUICK SIM • Kiểm soát hoàn toàn ${m.targetSite} (Địch phải rút 1 người Save súng)`
        : (plantedSim ? `QUICK SIM • Giao tranh Post-Plant thắng lợi tại ${m.targetSite}` : `QUICK SIM • Quét sạch đội hình đối phương tại ${m.targetSite}`);

    concludeRoundFM27(weWin, winReason);
    return true;
}

// Mô phỏng tức thì toàn bộ các hiệp còn lại cho tới khi phân định thắng thua Map hiện tại!
function quickSimEntireMap() {
    const m = state?.match;
    if (!m || m.seriesFinished) return;

    let guard = 0;
    while (guard < 40) {
        guard++;
        const nextMapBtn = document.getElementById('btn-next-bo3-map');
        const newMatchBtn = document.getElementById('btn-new-match');
        if (m.seriesFinished || (nextMapBtn && nextMapBtn.style.display !== 'none') || (newMatchBtn && newMatchBtn.style.display !== 'none')) {
            break;
        }
        const ok = quickSimSingleRound();
        if (!ok) break;
    }
    setAssManAdvice(`⚡ Đã mô phỏng hoàn tất Map ${m.pickedMap} với tỉ số ${m.scoreUs} - ${m.scoreThem}!`);
}

// Tự động gắn các nút Auto mỗi khi dựng giao diện trận đấu & khởi chạy bộ giám sát 350ms
const _autoOrigRenderPanels = renderFM27SidePanels;
renderFM27SidePanels = function() {
    _autoOrigRenderPanels();
    injectAutoMatchControls();
};

if (!AUTO_COACH.supervisorInterval) {
    AUTO_COACH.supervisorInterval = setInterval(runAutoSupervisorTick, 350);
}
setTimeout(injectAutoMatchControls, 250);
// =========================================================================
// 25. RIOT VALORANT GRAPHICS & VCT BROADCAST RENDER ENGINE OVERHAUL
//     - Chế độ VCT Spectator Cinema tự động (không cần điều khiển thủ công)
//     - Đồ họa Canvas Volumetric Smokes, Glowing Muzzle Flash, Bullet Hit-Sparks & Agent Bust Portraits
//     - Thẻ POV Spectator dưới đáy màn hình + Vòng Huy Hiệu Hạ Gục (1K -> 5K ACE) & Âm thanh Pitch chuẩn Riot!
// =========================================================================

const RIOT_VISUAL_FX = {
    bustPortraits: {},     // Ảnh bán thân độ phân giải cao của 30 Agents từ valorant-api.com
    povTarget: null,       // Tuyển thủ đang được máy quay truyền hình theo dõi { p, isUs }
    povSwitchTimer: 0,
    muzzleFlashes: [],     // Chớp lửa đầu nòng khi bóp cò: { x, y, angle, col, ttl }
    hitSparks: [],         // Tia lửa & Chữ X đỏ chuẩn tâm VALORANT khi trúng đạn: { x, y, lethal, col, ttl, maxTtl }
    killBannerTimer: 0
};

// 1. Tải ảnh Chân dung Bán thân (Full Portrait / Bust) chính thức của Riot cho thẻ POV dưới đáy màn hình
async function loadRiotAgentPortraits() {
    try {
        const res = await fetch('https://valorant-api.com/v1/agents?isPlayableCharacter=true');
        const json = await res.json();
        if (!json.data) return;
        json.data.forEach(a => {
            RIOT_VISUAL_FX.bustPortraits[a.displayName.toLowerCase()] = a.bustPortrait || a.fullPortrait || a.displayIcon;
        });
    } catch (e) {}
}

// 2. Âm thanh Kill Sound chuẩn VALORANT (Tăng dần cao độ nốt nhạc từ Kill 1 -> Kill 2 -> Kill 3 -> Kill 4 -> ACE 5 Kills!)
function playValorantKillBannerSFX(roundKillCount) {
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Bậc thang tần số chuẩn cảm giác âm thanh "Reaver / Default VALORANT Kill Stinger"
    const baseFreqs = [329.63, 392.00, 466.16, 554.37, 659.25]; // E4 -> G4 -> Bb4 -> C#5 -> E5 (ACE!)
    const f = baseFreqs[Math.min(4, Math.max(1, roundKillCount) - 1)];

    // Tiếng Thump trầm + Chuông kim loại sắc lẹm
    const sub = ctx.createOscillator(), subG = ctx.createGain();
    sub.type = "sine";
    sub.frequency.setValueAtTime(130, now);
    sub.frequency.exponentialRampToValueAtTime(42, now + 0.24);
    subG.gain.setValueAtTime(0.22, now);
    subG.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    sub.connect(subG); subG.connect(ctx.destination);
    sub.start(now); sub.stop(now + 0.27);

    const chime = ctx.createOscillator(), chimeG = ctx.createGain();
    chime.type = roundKillCount >= 5 ? "sawtooth" : "triangle";
    chime.frequency.setValueAtTime(f, now);
    chime.frequency.exponentialRampToValueAtTime(f * 1.015, now + (roundKillCount >= 5 ? 0.75 : 0.35));
    chimeG.gain.setValueAtTime(0.14, now);
    chimeG.gain.exponentialRampToValueAtTime(0.001, now + (roundKillCount >= 5 ? 0.78 : 0.38));
    chime.connect(chimeG); chimeG.connect(ctx.destination);
    chime.start(now); chime.stop(now + (roundKillCount >= 5 ? 0.8 : 0.4));

    // Nếu là ACE (5 mạng trong 1 hiệp) -> Điểm thêm hợp âm chiến thắng rực rỡ!
    if (roundKillCount >= 5) {
        [f * 1.25, f * 1.5, f * 2].forEach((af, idx) => {
            const o = ctx.createOscillator(), g = ctx.createGain();
            o.type = "triangle";
            o.frequency.setValueAtTime(af, now + 0.08 * (idx + 1));
            g.gain.setValueAtTime(0.11, now + 0.08 * (idx + 1));
            g.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
            o.connect(g); g.connect(ctx.destination);
            o.start(now + 0.08 * (idx + 1)); o.stop(now + 0.92);
        });
    }
}

// 3. Khởi tạo lớp giao diện VCT Broadcast HUD (Thẻ POV dưới đáy + Kill Banner + Nút Bật/Tắt gọn Bàn HLV)
function setupVCTBroadcastEnvironment() {
    document.body.classList.add('vct-broadcast-mode');

    const canvasA = document.getElementById('tactical-map-canvas');
    const canvasB = document.getElementById('coach-draw-canvas');
    if (canvasA && canvasA.width !== 650) { canvasA.width = 650; canvasA.height = 650; }
    if (canvasB && canvasB.width !== 650) { canvasB.width = 650; canvasB.height = 650; }

    const boardBox = document.querySelector('.fm-board-container');
    if (boardBox && !document.getElementById('vct-pov-card')) {
        const pov = document.createElement('div');
        pov.id = 'vct-pov-card';
        pov.className = 'vct-pov-hud';
        boardBox.appendChild(pov);

        const kb = document.createElement('div');
        kb.id = 'val-kill-banner';
        kb.className = 'val-kill-banner';
        boardBox.appendChild(kb);
    }

    // Tinh gọn lại thanh công cụ: Đưa nút [🎛️ Bàn HLV] vào góc nếu ai muốn mở lại bảng chỉnh sâu, còn mặc định tự động chạy mượt như xem giải VCT!
    const tools = document.querySelector('.fm-view-tools');
    if (tools && !document.getElementById('btn-toggle-coach-desk')) {
        const deskBtn = document.createElement('button');
        deskBtn.id = 'btn-toggle-coach-desk';
        deskBtn.className = 'speed-btn';
        deskBtn.innerHTML = '🎛️ Bàn HLV';
        deskBtn.title = 'Ẩn/Hiện bảng điều chỉnh chiến thuật và nhật ký chi tiết phía dưới';
        deskBtn.onclick = () => {
            document.body.classList.toggle('show-coach-drawer');
            deskBtn.classList.toggle('active', document.body.classList.contains('show-coach-drawer'));
        };
        tools.appendChild(deskBtn);
    }

    // Thêm nút [▶ BẮT ĐẦU PHÁT SÓNG TRỰC TIẾP] ngay trên thanh Touchline dưới chân Sa bàn để không cần mở Bàn HLV vẫn xem/bấm qua hiệp được!
    const touchline = document.querySelector('.fm-touchline-bar');
    if (touchline && !document.getElementById('vct-quick-action-btn')) {
        const qBtn = document.createElement('button');
        qBtn.id = 'vct-quick-action-btn';
        qBtn.className = 'btn';
        qBtn.style.cssText = 'padding: 5px 14px; font-size: 0.85rem;';
        qBtn.innerHTML = '▶ PHÁT SÓNG VCT (AUTO)';
        qBtn.onclick = () => {
            if (typeof AUTO_COACH !== 'undefined' && !AUTO_COACH.autoPlayRounds) {
                toggleFullAutoMatch();
            }
            const startBtn = document.getElementById('btn-start-round');
            const nextMapBtn = document.getElementById('btn-next-bo3-map');
            const newMatchBtn = document.getElementById('btn-new-match');
            if (nextMapBtn && nextMapBtn.style.display !== 'none') nextMapBtn.click();
            else if (newMatchBtn && newMatchBtn.style.display !== 'none') newMatchBtn.click();
            else if (startBtn && !startBtn.disabled) startBtn.click();
        };
        touchline.insertBefore(qBtn, touchline.firstChild);
    }
}

// Hiển thị Huy hiệu Xương Sọ Hạ Gục VALORANT (1K -> II -> III -> IV -> ACE!)
function triggerValorantKillBanner(killer, roundKills, isUsKill) {
    const kb = document.getElementById('val-kill-banner');
    if (!kb) return;
    const isAce = roundKills >= 5;
    const roman = ["I", "II", "III", "IV", "ACE"][Math.min(4, Math.max(1, roundKills) - 1)];
    const subTxt = isAce ? `★ ACE • ${killer.ign.toUpperCase()} ★` : (roundKills >= 3 ? `${roundKills}K MULTI-KILL • ${killer.ign.toUpperCase()}` : `${killer.ign.toUpperCase()} ELIMINATION`);

    let pips = '';
    for (let i = 0; i < Math.min(5, roundKills); i++) pips += `<span class="val-k-pip"></span>`;

    kb.innerHTML = `
        <div class="val-skull-emblem ${isAce ? 'ace-gold' : ''}" style="${!isUsKill && !isAce ? 'border-color:#ff4655;' : ''}">
            <span class="val-skull-inner">${isAce ? '★' : roman}</span>
        </div>
        <div class="val-kill-pips">${pips}</div>
        <div class="val-kill-label">${subTxt}</div>
    `;
    kb.classList.add('show');
    RIOT_VISUAL_FX.killBannerTimer = isAce ? 3.2 : 1.55;
    playValorantKillBannerSFX(roundKills);
}

// Cập nhật Thẻ POV Spectator ở đáy màn hình (Đạo diễn hình ảnh tự động bám theo ngôi sao đang bắn nhau giống hệt Observer giải VCT!)
function updateVCTObserverPOVCard(m) {
    const povEl = document.getElementById('vct-pov-card');
    if (!povEl || !m) return;

    // Nếu người đang được POV bị hạ gục hoặc hết timer -> Tự động chuyển Camera sang người còn sống đang giao tranh hoặc nhiều mạng nhất!
    if (!RIOT_VISUAL_FX.povTarget || !RIOT_VISUAL_FX.povTarget.p.alive || RIOT_VISUAL_FX.povSwitchTimer <= 0) {
        const candidates = [
            ...m.playersState.filter(p => p.alive).map(p => ({ p, isUs: true })),
            ...m.oppPlayersState.filter(p => p.alive && (!fogOfWarEnabled || p.isSpotted)).map(p => ({ p, isUs: false }))
        ];
        if (candidates.length > 0) {
            candidates.sort((a, b) => ((b.p.recentKillTimer || 0) * 10 + (b.p._roundKills || 0) * 3 + b.p.kills) - ((a.p.recentKillTimer || 0) * 10 + (a.p._roundKills || 0) * 3 + a.p.kills));
            RIOT_VISUAL_FX.povTarget = candidates[0];
            RIOT_VISUAL_FX.povSwitchTimer = 3.5;
        }
    }

    const cur = RIOT_VISUAL_FX.povTarget;
    if (!cur || !cur.p) { povEl.style.display = 'none'; return; }
    povEl.style.display = 'grid';
    povEl.classList.toggle('enemy-pov', !cur.isUs);

    const p = cur.p;
    const teamTag = cur.isUs ? state.myTeamTag : m.opponent.tag;
    const bustUrl = RIOT_VISUAL_FX.bustPortraits[(p.agent || "Jett").toLowerCase()] || getAgentIconUrl(p.agent, p.agentCode);
    const wpObj = RIOT_ASSETS.weapons[p.weapon];
    const gunHtml = wpObj?.killIcon ? `<img src="${wpObj.killIcon}" class="pov-gun-img" alt="${p.weapon}">` : `<strong style="color:#fff;">${p.weapon}</strong>`;

    const skillsHtml = ["C", "Q", "E", "X"].map(slot => {
        const meta = typeof getAgentSkillMeta === 'function' ? getAgentSkillMeta(p.agent, slot) : { icon: "" };
        const isUlt = slot === "X";
        const ready = isUlt ? (p.ultPoints >= p.ultMax) : ((p.abilCharges?.[slot] || 0) > 0);
        return `
            <div class="pov-skill-cell ${!ready && !isUlt ? 'off' : ''} ${isUlt && ready ? 'ult-max' : ''}">
                ${meta.icon ? `<img src="${meta.icon}" alt="${slot}">` : ''}
                <strong style="font-size:0.7rem; color:${isUlt && ready ? 'var(--riot-gold)' : '#ece8e1'};">
                    ${isUlt ? (ready ? 'MAX' : `${p.ultPoints}/${p.ultMax}`) : slot}
                </strong>
            </div>
        `;
    }).join('');

    povEl.innerHTML = `
        <div class="pov-bust-wrap"><img src="${bustUrl}" alt="${p.agent}"></div>
        <div class="pov-center-info">
            <div class="pov-name-row">
                <span class="pov-team-tag">${teamTag}</span>
                <span class="pov-player-ign">${p.ign}</span>
                <small style="color:#9fb3c8; font-weight:700;">${p.agent.toUpperCase()}</small>
                <span class="pov-kda-pill">${p.kills} / ${p.deaths} / ${p.assists}</span>
            </div>
            <div class="pov-skills-row">${skillsHtml}</div>
        </div>
        <div class="pov-right-vitals">
            <div class="pov-hp-big">
                <span class="pov-shield-num">🛡️${p.armor || 0}</span>
                <span class="pov-health-num">${p.hp}</span>
            </div>
            ${gunHtml}
        </div>
    `;

    // Đánh dấu viền trắng trên thẻ tuyển thủ đang được Observer chiếu POV ở 2 cột bên cạnh
    document.querySelectorAll('#fm-our-player-cards .vct-hp-card').forEach((el, idx) => {
        el.classList.toggle('spectating-pov', cur.isUs && m.playersState[idx] === p);
    });
    document.querySelectorAll('#fm-opp-player-cards .vct-hp-card').forEach((el, idx) => {
        el.classList.toggle('spectating-pov', !cur.isUs && m.oppPlayersState[idx] === p);
    });
}

// 4. Bắt sự kiện Đấu súng để tạo Chớp Lửa Đầu Nòng (Muzzle Flash), Tia Lửa Trúng Đạn (Hit-Spark), Chuyển POV ngay tới người bắn & Nổ Huy Hiệu ACE!
const _riotOrigStartBuy = startBuyPhaseFM27;
startBuyPhaseFM27 = function() {
    _riotOrigStartBuy();
    setupVCTBroadcastEnvironment();
    const m = state?.match;
    if (m) {
        [...m.playersState, ...m.oppPlayersState].forEach(p => { p._roundKills = 0; });
        RIOT_VISUAL_FX.muzzleFlashes = [];
        RIOT_VISUAL_FX.hitSparks = [];
        RIOT_VISUAL_FX.povTarget = { p: m.playersState[0], isUs: true };
        // Mặc định bật sẵn Auto-Play + Auto-IGL để người chơi thưởng thức trận đấu như xem Broadcast (không phải điều binh thủ công)
        if (typeof AUTO_COACH !== 'undefined' && m.round === 1 && !m._autoInitializedOnce) {
            m._autoInitializedOnce = true;
            AUTO_COACH.autoPlayRounds = true;
            AUTO_COACH.autoIGLDecisions = true;
            if (typeof syncAutoButtonsUI === 'function') syncAutoButtonsUI();
        }
    }
};

const _riotOrigSkirmish = resolveTacticalSkirmishBurst;
resolveTacticalSkirmishBurst = function(m, graph, walkable, ourP, oppP, preAimDelta) {
    const prevUsK = ourP.kills;
    const prevOppK = oppP.kills;

    // Tạo hiệu ứng Chớp lửa đầu nòng (Muzzle Flash) cho cả 2 tay súng đang đấu đạn
    RIOT_VISUAL_FX.muzzleFlashes.push(
        { x: ourP.nx, y: ourP.ny, angle: Math.atan2(oppP.ny - ourP.ny, oppP.nx - ourP.nx), col: "#00f5d4", ttl: 0.14 },
        { x: oppP.nx, y: oppP.ny, angle: Math.atan2(ourP.ny - oppP.ny, ourP.nx - oppP.nx), col: "#ff4655", ttl: 0.14 }
    );

    _riotOrigSkirmish(m, graph, walkable, ourP, oppP, preAimDelta);

    if (ourP.kills > prevUsK) {
        ourP._roundKills = (ourP._roundKills || 0) + 1;
        RIOT_VISUAL_FX.povTarget = { p: ourP, isUs: true };
        RIOT_VISUAL_FX.povSwitchTimer = 4.5;
        RIOT_VISUAL_FX.hitSparks.push({ x: oppP.nx, y: oppP.ny, lethal: true, col: "#00f5d4", ttl: 0.85, maxTtl: 0.85 });
        triggerValorantKillBanner(ourP, ourP._roundKills, true);
    } else if (oppP.kills > prevOppK) {
        oppP._roundKills = (oppP._roundKills || 0) + 1;
        RIOT_VISUAL_FX.povTarget = { p: oppP, isUs: false };
        RIOT_VISUAL_FX.povSwitchTimer = 4.0;
        RIOT_VISUAL_FX.hitSparks.push({ x: ourP.nx, y: ourP.ny, lethal: true, col: "#ff4655", ttl: 0.85, maxTtl: 0.85 });
        triggerValorantKillBanner(oppP, oppP._roundKills, false);
    } else {
        // Bắn rỉa trúng máu (Hit Tag Spark)
        RIOT_VISUAL_FX.hitSparks.push({ x: (ourP.nx + oppP.nx) / 2, y: (ourP.ny + oppP.ny) / 2, lethal: false, col: "#ffeaa7", ttl: 0.28, maxTtl: 0.28 });
    }
};

// Cập nhật Timer cho hiệu ứng ánh sáng hạt (Particles) & HUD POV
const _riotOrigStep = stepFM27Simulation;
stepFM27Simulation = function(m, dt) {
    _riotOrigStep(m, dt);

    RIOT_VISUAL_FX.povSwitchTimer -= dt;
    if (RIOT_VISUAL_FX.killBannerTimer > 0) {
        RIOT_VISUAL_FX.killBannerTimer -= dt;
        if (RIOT_VISUAL_FX.killBannerTimer <= 0) {
            document.getElementById('val-kill-banner')?.classList.remove('show');
        }
    }

    RIOT_VISUAL_FX.muzzleFlashes.forEach(f => f.ttl -= dt);
    RIOT_VISUAL_FX.muzzleFlashes = RIOT_VISUAL_FX.muzzleFlashes.filter(f => f.ttl > 0);
    RIOT_VISUAL_FX.hitSparks.forEach(s => s.ttl -= dt);
    RIOT_VISUAL_FX.hitSparks = RIOT_VISUAL_FX.hitSparks.filter(s => s.ttl > 0);

    // Đồng bộ chữ trên nút Phát Sóng Nhanh ở dưới chân Sa bàn
    const qBtn = document.getElementById('vct-quick-action-btn');
    if (qBtn && m) {
        const nextMapBtn = document.getElementById('btn-next-bo3-map');
        const newMatchBtn = document.getElementById('btn-new-match');
        if (nextMapBtn && nextMapBtn.style.display !== 'none') qBtn.innerHTML = '▶ SANG MAP BO3 TIẾP THEO';
        else if (newMatchBtn && newMatchBtn.style.display !== 'none') qBtn.innerHTML = '▶ SANG TRẬN BO3 MỚI';
        else if (typeof AUTO_COACH !== 'undefined' && AUTO_COACH.autoPlayRounds) qBtn.innerHTML = '🔴 LIVE VCT BROADCAST';
        else qBtn.innerHTML = '▶ BẬT LIVE AUTO';
    }
};

// =========================================================================
// 5. LỚP SHADER ĐỒ HỌA CANVAS CHUẨN VALORANT IN-GAME (VOLUMETRIC SMOKE, GLOW TRACER,
//    KILL X MARKER, SPIKE DETONATION WAVE & RIOT SPECULAR AGENT TOKENS)
// =========================================================================
const _riotOrigDrawBoard = drawPureFM27Board;
drawPureFM27Board = function(m) {
    _riotOrigDrawBoard(m);
    const canvas = document.getElementById('tactical-map-canvas');
    if (!canvas || !m) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;
    const sc = (typeof TACTICAL_CAMERA !== 'undefined' && TACTICAL_CAMERA.curScale) ? TACTICAL_CAMERA.curScale : 1.0;

    ctx.save();
    if (sc > 1.01 && typeof TACTICAL_CAMERA !== 'undefined') {
        ctx.translate(W / 2, H / 2);
        ctx.scale(sc, sc);
        ctx.translate(-TACTICAL_CAMERA.curX * W, -TACTICAL_CAMERA.curY * H);
    }

    // A. Nâng cấp Khói Volumetric 3D (Giống quả cầu khói xoay năng lượng của Omen / Astra / Clove trong game thật!)
    const nowT = performance.now() * 0.0025;
    (m.activeUtilities || []).forEach(u => {
        if (u.type !== "SMOKE") return;
        const sx = u.x * W, sy = u.y * H, sr = (u.r || 22) * 1.08;
        ctx.save();
        const grad = ctx.createRadialGradient(sx - sr * 0.25, sy - sr * 0.25, sr * 0.1, sx, sy, sr);
        const isTeal = (u.border || "").includes("00e5b0");
        grad.addColorStop(0, isTeal ? "rgba(38, 95, 92, 0.88)" : "rgba(92, 34, 52, 0.88)");
        grad.addColorStop(0.72, isTeal ? "rgba(15, 42, 48, 0.92)" : "rgba(46, 16, 28, 0.92)");
        grad.addColorStop(1, isTeal ? "rgba(0, 245, 212, 0.55)" : "rgba(255, 70, 85, 0.55)");

        ctx.beginPath(); ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fillStyle = grad; ctx.fill();

        // Viền vòng cung năng lượng xoay quanh mép quả khói chuẩn Riot VFX
        ctx.strokeStyle = isTeal ? "#00f5d4" : "#ff4655";
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.arc(sx, sy, sr, nowT, nowT + Math.PI * 1.35);
        ctx.stroke();
        ctx.restore();
    });

    // B. Vẽ Đường Đạn Phát Sáng Kép (Glowing Laser Core + Bloom) & Chớp Lửa Đầu Nòng (Muzzle Flash Cone)!
    ctx.save();
    ctx.globalCompositeOperation = "lighter";

    (m.activeTracers || []).forEach(tr => {
        const x1 = tr.x1 * W, y1 = tr.y1 * H, x2 = tr.x2 * W, y2 = tr.y2 * H;
        // Quầng sáng ngoài
        ctx.strokeStyle = tr.col || "#ffeaa7";
        ctx.lineWidth = 4.2;
        ctx.globalAlpha = 0.45;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
        // Lõi đạn trắng rực ở tâm
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.5;
        ctx.globalAlpha = 0.95;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    });

    RIOT_VISUAL_FX.muzzleFlashes.forEach(mf => {
        const mx = mf.x * W, my = mf.y * H;
        ctx.save();
        ctx.translate(mx, my);
        ctx.rotate(mf.angle);
        ctx.fillStyle = "#fff5cc";
        ctx.globalAlpha = Math.min(1, mf.ttl * 7);
        ctx.beginPath();
        ctx.moveTo(11, 0);
        ctx.lineTo(25, -5.5);
        ctx.lineTo(21, 0);
        ctx.lineTo(25, 5.5);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
    });

    // C. Hiệu ứng Tia Lửa Trúng Đạn & Dấu X Hạ Gục Chuẩn Crosshair Kill-Confirm của VALORANT!
    RIOT_VISUAL_FX.hitSparks.forEach(sp => {
        const hx = sp.x * W, hy = sp.y * H;
        const p = 1 - (sp.ttl / sp.maxTtl);
        ctx.save();
        ctx.strokeStyle = sp.col;
        ctx.lineWidth = sp.lethal ? 2.6 : 1.6;
        ctx.globalAlpha = 1 - p;

        const inner = sp.lethal ? 4 + p * 6 : 2;
        const outer = sp.lethal ? 13 + p * 11 : 7 + p * 5;
        for (let k = 0; k < 4; k++) {
            const ang = Math.PI / 4 + (k * Math.PI) / 2;
            ctx.beginPath();
            ctx.moveTo(hx + Math.cos(ang) * inner, hy + Math.sin(ang) * inner);
            ctx.lineTo(hx + Math.cos(ang) * outer, hy + Math.sin(ang) * outer);
            ctx.stroke();
        }
        ctx.restore();
    });

    ctx.restore(); // Kết thúc chế độ hòa trộn ánh sáng 'lighter'

    // D. Vòng xung nhịp C4 Spike đỏ rực chuẩn hiệu ứng Spike Beep tăng tốc khi sắp nổ!
    if (m.spikePlanted && m.spikePos) {
        const bx = m.spikePos.x * W, by = m.spikePos.y * H;
        const freq = m.clockSec <= 10 ? 0.026 : (m.clockSec <= 20 ? 0.015 : 0.008);
        const wave = (performance.now() * freq) % 1;
        ctx.save();
        ctx.strokeStyle = `rgba(255, 70, 85, ${1 - wave})`;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(bx, by, 10 + wave * 34, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
    }

    // E. Đánh dấu Vòng Tâm Ngắm Trắng Sáng quanh Tuyển Thủ đang được Camera POV chiếu dưới đáy màn hình!
    if (RIOT_VISUAL_FX.povTarget && RIOT_VISUAL_FX.povTarget.p.alive) {
        const tp = RIOT_VISUAL_FX.povTarget.p;
        if (RIOT_VISUAL_FX.povTarget.isUs || !fogOfWarEnabled || tp.isSpotted) {
            const px = tp.nx * W, py = tp.ny * H;
            ctx.save();
            ctx.strokeStyle = "#ece8e1";
            ctx.lineWidth = 1.8;
            ctx.setLineDash([5, 4]);
            ctx.beginPath(); ctx.arc(px, py, 18.5, 0, Math.PI * 2); ctx.stroke();
            ctx.restore();
        }
    }

    ctx.restore();

    // F. Lớp Viền Khung Ngắm Kỹ Thuật 4 Góc (Riot Spectator Corner Brackets & Vignette)
    ctx.save();
    ctx.strokeStyle = "rgba(236, 232, 225, 0.32)";
    ctx.lineWidth = 2;
    const pad = 8, len = 18;
    // 4 góc khung ngắm Broadcast
    [[pad, pad, 1, 1], [W - pad, pad, -1, 1], [pad, H - pad, 1, -1], [W - pad, H - pad, -1, -1]].forEach(([gx, gy, sx, sy]) => {
        ctx.beginPath();
        ctx.moveTo(gx, gy + sy * len);
        ctx.lineTo(gx, gy);
        ctx.lineTo(gx + sx * len, gy);
        ctx.stroke();
    });
    ctx.restore();

    updateVCTObserverPOVCard(m);
};

// Tự động nạp ảnh Bust Portrait từ Riot API & kích hoạt giao diện VCT Broadcast ngay khi mở trang
loadRiotAgentPortraits();
setTimeout(setupVCTBroadcastEnvironment, 250);
// =========================================================================
// 26. FIXED VCT / LHM.GG BROADCAST HUD 1:1 (TỰ ĐÓNG GÓI CSS KHÓA CỨNG KHÔNG BAO GIỜ VỠ ẢNH)
// =========================================================================

function injectLockedLHMStyles() {
    if (document.getElementById('lhm-locked-style-tag')) return;
    const st = document.createElement('style');
    st.id = 'lhm-locked-style-tag';
    st.textContent = `
        /* Ép cứng bố cục 3 cột: Trái 290px - Giữa Bản Đồ 620px - Phải 290px */
        body.vct-lhm-replica .fm-symmetric-arena {
            display: grid !important;
            grid-template-columns: 290px minmax(580px, 1fr) 290px !important;
            align-items: center !important;
            gap: 14px !important;
            max-width: 1340px !important;
            margin: 0 auto !important;
        }
        body.vct-lhm-replica .fm-center-pitch {
            display: flex !important;
            flex-direction: column !important;
            align-items: center !important;
            min-width: 580px !important;
        }
        body.vct-lhm-replica .fm-board-container {
            width: 600px !important;
            height: 600px !important;
            min-width: 600px !important;
            min-height: 600px !important;
            position: relative !important;
            overflow: hidden !important;
            background: radial-gradient(circle at 50% 50%, #101722 0%, #06090e 74%) !important;
            border: 1px solid rgba(255,255,255,0.12) !important;
        }
        body.vct-lhm-replica #tactical-map-canvas,
        body.vct-lhm-replica #coach-draw-canvas {
            width: 600px !important;
            height: 600px !important;
        }
        body.vct-lhm-replica .side-col-header { display: none !important; }

        /* Thanh Winged Scorebug chuẩn VCT chính giữa đỉnh màn hình */
        .lhm-top-scorebug {
            width: 760px; max-width: 96%; height: 52px;
            display: grid; grid-template-columns: 1fr 166px 1fr;
            margin: 0 auto; filter: drop-shadow(0 6px 16px rgba(0,0,0,0.85));
        }
        .lhm-wing {
            display: flex; align-items: center; justify-content: space-between; padding: 0 20px;
        }
        .lhm-wing.left {
            background: linear-gradient(90deg, #1248a8 0%, #0f203a 75%, #090e16 100%);
            border-top: 3px solid #38bdf8;
            clip-path: polygon(0 0, 100% 0, 100% 100%, 16px 100%);
        }
        .lhm-wing.right {
            background: linear-gradient(270deg, #b82032 0%, #3a101a 75%, #090e16 100%);
            border-top: 3px solid #ff4655;
            clip-path: polygon(0 0, 100% 0, calc(100% - 16px) 100%, 0 100%);
        }
        .lhm-center-clock {
            background: #080c12; border-top: 3px solid rgba(255,255,255,0.28);
            display: flex; flex-direction: column; align-items: center; justify-content: center;
        }
        .lhm-players-left-notch {
            margin: 0 auto 8px auto; width: 166px; height: 18px;
            background: #080c12;
            clip-path: polygon(0 0, 100% 0, calc(100% - 12px) 100%, 12px 100%);
            display: flex; align-items: center; justify-content: space-between;
            padding: 0 16px; font-size: 0.68rem; font-weight: 800; color: #cbd5e1;
        }

        /* Hộp Sponsor phía trên 2 cột thẻ */
        .lhm-sponsor-banner {
            background: linear-gradient(180deg, #121b28, #090e15);
            border: 1px solid rgba(255,255,255,0.1);
            height: 52px; margin-bottom: 10px;
            display: flex; flex-direction: column; align-items: center; justify-content: center;
            clip-path: polygon(0 0, 100% 0, 100% calc(100% - 10px), calc(100% - 12px) 100%, 12px 100%, 0 calc(100% - 10px));
        }

        /* KHÓA CỨNG THẺ TUYỂN THỦ CAO ĐÚNG 62PX & ẢNH AGENT 62x62PX KHÔNG BAO GIỜ TRÀN! */
        .lhm-player-card {
            width: 100% !important;
            height: 62px !important;
            max-height: 62px !important;
            background: linear-gradient(90deg, rgba(12, 18, 27, 0.96), rgba(18, 27, 39, 0.94));
            display: grid !important;
            grid-template-columns: 62px minmax(0, 1fr) !important;
            overflow: hidden !important;
            border: 1px solid rgba(255,255,255,0.09);
            box-sizing: border-box !important;
        }
        .lhm-player-card.right-side {
            grid-template-columns: minmax(0, 1fr) 62px !important;
            background: linear-gradient(270deg, rgba(12, 18, 27, 0.96), rgba(29, 15, 22, 0.94));
        }
        .lhm-player-card.dead { opacity: 0.28 !important; filter: grayscale(100%) !important; }
        .lhm-player-card.active-pov { outline: 1.5px solid rgba(255,255,255,0.75) !important; }

        .lhm-portrait-cell {
            width: 62px !important;
            height: 62px !important;
            max-width: 62px !important;
            max-height: 62px !important;
            overflow: hidden !important;
            position: relative !important;
            background: radial-gradient(circle at 50% 60%, rgba(56, 189, 248, 0.28), #0a0f16 75%);
        }
        .lhm-player-card.right-side .lhm-portrait-cell {
            background: radial-gradient(circle at 50% 60%, rgba(255, 70, 85, 0.28), #0a0f16 75%);
        }
        .lhm-portrait-cell img {
            width: 62px !important;
            height: 62px !important;
            max-width: 62px !important;
            max-height: 62px !important;
            object-fit: cover !important;
            display: block !important;
        }

        .lhm-info-cell {
            display: flex; flex-direction: column; justify-content: space-between;
            padding: 4px 9px; min-width: 0; overflow: hidden;
        }
        .lhm-row-top, .lhm-row-bot {
            display: flex; align-items: center; justify-content: space-between; gap: 5px;
        }
        .lhm-player-card.right-side .lhm-row-top,
        .lhm-player-card.right-side .lhm-row-bot { flex-direction: row-reverse; }

        /* Thanh máu mảnh 4px cắt ngang giữa thẻ giống hệt ảnh VCT mẫu */
        .lhm-thin-hp-track {
            width: 100%; height: 4px; background: rgba(255,255,255,0.13);
            position: relative; overflow: hidden;
        }
        .lhm-thin-hp-fill { position: absolute; top: 0; bottom: 0; transition: width 0.2s ease; }
        .lhm-thin-hp-fill.blue { left: 0; background: linear-gradient(90deg, #2563eb, #00f5d4); }
        .lhm-thin-hp-fill.red  { right: 0; background: linear-gradient(270deg, #e11d48, #ff4655); }

        .lhm-gun-img {
            height: 15px !important; max-height: 15px !important; width: auto !important; max-width: 72px !important;
            object-fit: contain !important; filter: brightness(0) invert(1);
        }
        .lhm-player-card:not(.right-side) .lhm-gun-img { transform: scaleX(-1); }

        /* Khóa cứng cả ảnh trong thẻ POV dưới đáy bản đồ không bao giờ bị phình to */
        #vct-pov-card {
            width: 430px !important; max-width: 92% !important; height: 68px !important; overflow: hidden !important;
        }
        #vct-pov-card .pov-bust-wrap {
            width: 72px !important; height: 68px !important; overflow: hidden !important;
        }
        #vct-pov-card .pov-bust-wrap img {
            width: 72px !important; height: 68px !important; object-fit: cover !important;
        }
    `;
    document.head.appendChild(st);
}

function activateTrueLHMReplicaMode() {
    injectLockedLHMStyles();
    document.body.classList.add('vct-broadcast-mode', 'vct-lhm-replica');

    // Khớp lại kích thước Canvas 600x600 sắc nét vừa vặn mọi màn hình Laptop/PC
    const c1 = document.getElementById('tactical-map-canvas');
    const c2 = document.getElementById('coach-draw-canvas');
    if (c1 && c1.width !== 600) { c1.width = 600; c1.height = 600; }
    if (c2 && c2.width !== 600) { c2.width = 600; c2.height = 600; }

    // Tắt các ô vuông màu Lãnh thổ & Nón tầm nhìn đè lên bản đồ
    if (typeof TERRITORY_ENGINE !== 'undefined') TERRITORY_ENGINE.showOverlay = false;
    if (typeof showVisionCones !== 'undefined') showVisionCones = false;

    const topbar = document.querySelector('.fm-topbar');
    const oldSb = document.querySelector('.fm-scorebug');
    if (topbar && oldSb && !document.getElementById('lhm-winged-scorebug')) {
        oldSb.style.display = 'none';
        const sbWrap = document.createElement('div');
        sbWrap.id = 'lhm-winged-scorebug';
        sbWrap.style.width = '100%';
        sbWrap.innerHTML = `
            <div class="lhm-top-scorebug">
                <div class="lhm-wing left">
                    <div style="display:flex; align-items:center; gap:10px;">
                        <span id="lhm-us-badge" style="background:rgba(255,255,255,0.14); padding:2px 7px; font-weight:900; font-size:0.8rem;">GAM</span>
                        <strong id="lhm-us-name" style="font-size:1.18rem; letter-spacing:1.2px; color:#fff;">GAM ESPORTS</strong>
                    </div>
                    <strong id="lhm-us-score" style="font-size:1.85rem; color:#fff;">0</strong>
                </div>
                <div class="lhm-center-clock">
                    <strong id="lhm-clock-val" style="font-size:1.38rem; color:#fff; line-height:1;">1:40</strong>
                    <small id="lhm-round-txt" style="font-size:0.62rem; color:#94a3b8; font-weight:800; margin-top:2px;">ROUND 1 / 24</small>
                </div>
                <div class="lhm-wing right">
                    <strong id="lhm-them-score" style="font-size:1.85rem; color:#fff;">0</strong>
                    <div style="display:flex; align-items:center; gap:10px;">
                        <strong id="lhm-them-name" style="font-size:1.18rem; letter-spacing:1.2px; color:#fff;">T1</strong>
                        <span id="lhm-them-badge" style="background:rgba(255,255,255,0.14); padding:2px 7px; font-weight:900; font-size:0.8rem;">T1</span>
                    </div>
                </div>
            </div>
            <div class="lhm-players-left-notch">
                <span id="lhm-alive-us" style="color:#38bdf8; font-size:0.85rem;">5</span>
                <span>PLAYERS LEFT</span>
                <span id="lhm-alive-them" style="color:#ff4655; font-size:0.85rem;">5</span>
            </div>
        `;
        topbar.insertBefore(sbWrap, topbar.firstChild);
    }

    const leftCol = document.querySelector('.vct-side-col.col-us');
    const rightCol = document.querySelector('.vct-side-col.col-them');
    if (leftCol && !document.getElementById('lhm-sponsor-left')) {
        leftCol.insertAdjacentHTML('afterbegin', `
            <div class="lhm-sponsor-banner" id="lhm-sponsor-left">
                <small style="font-size:0.55rem; color:#64748b; letter-spacing:2px; font-weight:800;">OFFICIAL PARTNER</small>
                <strong id="lhm-sp-name-l" style="font-size:1.05rem; letter-spacing:2px; color:#e2e8f0;">RED BULL GAMING</strong>
            </div>
        `);
    }
    if (rightCol && !document.getElementById('lhm-sponsor-right')) {
        rightCol.insertAdjacentHTML('afterbegin', `
            <div class="lhm-sponsor-banner" id="lhm-sponsor-right">
                <small style="font-size:0.55rem; color:#64748b; letter-spacing:2px; font-weight:800;">VCT BROADCAST</small>
                <strong style="font-size:1.05rem; letter-spacing:2px; color:#e2e8f0;">VALORANT CHAMPIONS TOUR</strong>
            </div>
        `);
    }
}

// Dùng ảnh Cận Mặt Chính Thức (displayIcon 256x256 của Riot) thay vì ảnh toàn thân 2048px -> Gương mặt Agent to rõ đúng 100% ảnh VCT mẫu và không bao giờ phình khung!
function buildLHMCardHtml(p, isRightSide, isCurrentPov) {
    const faceUrl = getAgentIconUrl(p.agent, p.agentCode);
    const hpPct = p.alive ? Math.max(0, Math.min(100, p.hp)) : 0;
    const ultReady = p.ultPoints >= p.ultMax;

    let ultStr = '';
    if (ultReady) ultStr = '<span style="color:#fde047; font-weight:900;">★ READY</span>';
    else {
        for (let i = 0; i < p.ultMax; i++) ultStr += i < p.ultPoints ? '•' : '◦';
    }

    const wpObj = RIOT_ASSETS.weapons[p.weapon];
    const gunHtml = wpObj?.killIcon
        ? `<img src="${wpObj.killIcon}" class="lhm-gun-img" alt="${p.weapon}">`
        : `<span style="font-size:0.72rem; font-weight:800; color:#fff;">${p.weapon}</span>`;

    const cOn = (p.abilCharges?.C || 0) > 0;
    const qOn = (p.abilCharges?.Q || 0) > 0;
    const eOn = (p.abilCharges?.E || 0) > 0;
    const dot = (on) => `<span style="display:inline-block; width:5px; height:5px; border-radius:50%; background:${on ? '#e2e8f0' : 'rgba(255,255,255,0.18)'};"></span>`;

    const portraitBlock = `<div class="lhm-portrait-cell"><img src="${faceUrl}" alt="${p.agent}"></div>`;
    const infoBlock = `
        <div class="lhm-info-cell">
            <div class="lhm-row-top">
                <strong style="font-size:0.92rem; color:#fff; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:92px;">${p.ign.toUpperCase()}</strong>
                <span style="font-size:0.68rem; letter-spacing:1px; color:#94a3b8;">${ultStr}</span>
                <strong style="font-size:1.02rem; color:#fff;">${p.alive ? p.hp : 0}</strong>
            </div>
            <div class="lhm-thin-hp-track">
                <div class="lhm-thin-hp-fill ${isRightSide ? 'red' : 'blue'}" style="width:${hpPct}%;"></div>
            </div>
            <div class="lhm-row-bot">
                <div style="display:flex; align-items:center; gap:6px; ${isRightSide ? 'flex-direction:row-reverse;' : ''}">
                    ${gunHtml}
                    <span style="display:inline-flex; gap:3px;">${dot(cOn)}${dot(qOn)}${dot(eOn)}</span>
                </div>
                <span style="background:rgba(255,255,255,0.07); border:1px solid rgba(255,255,255,0.13); padding:1px 5px; font-size:0.72rem; font-weight:700; color:#cbd5e1;">
                    ${p.alive && p.armor > 0 ? `<span style="color:#7dd3fc;">🛡️${p.armor}</span> ` : ''}¤${(p.creds || 0).toLocaleString()}
                </span>
            </div>
        </div>
    `;

    return `
        <div class="lhm-player-card ${isRightSide ? 'right-side' : ''} ${!p.alive ? 'dead' : ''} ${isCurrentPov ? 'active-pov' : ''}">
            ${isRightSide ? infoBlock + portraitBlock : portraitBlock + infoBlock}
        </div>
    `;
}

// Khóa ảnh trong hàm POV dưới đáy cũng dùng ảnh Cận Mặt `getAgentIconUrl` để tránh phình 2048px
if (typeof RIOT_VISUAL_FX !== 'undefined') {
    RIOT_VISUAL_FX.bustPortraits = {};
}
loadRiotAgentPortraits = async function() {}; // Ngắt tải ảnh full-body 2048px gây vỡ khung

const _lhmFixedOrigRender = renderFM27SidePanels;
renderFM27SidePanels = function() {
    _lhmFixedOrigRender();
    const m = state?.match;
    if (!m) return;
    activateTrueLHMReplicaMode();

    const setTxt = (id, val) => { const el = document.getElementById(id); if (el) el.innerText = val; };
    setTxt('lhm-us-badge', state.myTeamTag);
    setTxt('lhm-us-name', state.myTeamName.toUpperCase());
    setTxt('lhm-us-score', m.scoreUs);
    setTxt('lhm-them-badge', m.opponent.tag);
    setTxt('lhm-them-name', m.opponent.name.toUpperCase());
    setTxt('lhm-them-score', m.scoreThem);
    setTxt('lhm-clock-val', formatTime(m.clockSec));
    setTxt('lhm-round-txt', m.spikePlanted ? '💣 SPIKE PLANTED' : `ROUND ${m.round} / 24`);
    setTxt('lhm-alive-us', m.playersState.filter(p => p.alive).length);
    setTxt('lhm-alive-them', m.oppPlayersState.filter(p => p.alive).length);

    const povP = (typeof RIOT_VISUAL_FX !== 'undefined') ? RIOT_VISUAL_FX?.povTarget?.p : null;
    const ourStack = document.getElementById('fm-our-player-cards');
    const oppStack = document.getElementById('fm-opp-player-cards');
    if (ourStack) ourStack.innerHTML = m.playersState.map(p => buildLHMCardHtml(p, false, povP === p)).join('');
    if (oppStack) oppStack.innerHTML = m.oppPlayersState.map(op => buildLHMCardHtml(op, true, povP === op)).join('');
};

const _lhmFixedOrigClock = updateScorebugClock;
updateScorebugClock = function(phaseLbl, sec, planted, bannerText, isRedBanner) {
    _lhmFixedOrigClock(phaseLbl, sec, planted, bannerText, isRedBanner);
    const m = state?.match;
    const clkEl = document.getElementById('lhm-clock-val');
    const rndEl = document.getElementById('lhm-round-txt');
    if (clkEl) { clkEl.innerText = formatTime(sec); clkEl.style.color = planted ? '#ff4655' : '#ffffff'; }
    if (rndEl && m) rndEl.innerText = planted ? '💣 SPIKE PLANTED' : `${phaseLbl} • R${m.round}/24`;
};

const _lhmFixedOrigDraw = drawPureFM27Board;
drawPureFM27Board = function(m) {
    const canvas = document.getElementById('tactical-map-canvas');
    if (!canvas || !m) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;

    const savedTagsUs = m.playersState.map(p => p.behaviorTag);
    const savedTagsOp = m.oppPlayersState.map(p => p.behaviorTag);
    m.playersState.forEach(p => { p.behaviorTag = ""; p._commTimer = 0; });
    m.oppPlayersState.forEach(p => { p.behaviorTag = ""; });

    ctx.clearRect(0, 0, W, H);
    ctx.save();
    const rad = W * 0.465;
    ctx.beginPath(); ctx.arc(W / 2, H / 2, rad, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = "#0b0f15"; ctx.fillRect(0, 0, W, H);

    _lhmFixedOrigDraw(m);
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = "rgba(226, 232, 240, 0.28)";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(W / 2, H / 2, rad, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();

    m.playersState.forEach((p, i) => { p.behaviorTag = savedTagsUs[i]; });
    m.oppPlayersState.forEach((p, i) => { p.behaviorTag = savedTagsOp[i]; });
};

setTimeout(() => {
    activateTrueLHMReplicaMode();
    if (state?.match) renderFM27SidePanels();
}, 200);
// =========================================================================
// 27. HOTFIX POV SPECTATOR CARD BOTTOM HUD (CHỐNG GÃY DÒNG KDA, CẮT SỐ MÁU & ẢNH NHỎ)
// =========================================================================
(function fixVCTPovBottomCard() {
    const st = document.createElement('style');
    st.id = 'vct-pov-hotfix-27';
    st.textContent = `
        #vct-pov-card {
            width: 485px !important;
            max-width: 96% !important;
            height: 74px !important;
            grid-template-columns: 74px minmax(0, 1fr) 108px !important;
            padding: 0 12px 0 0 !important;
            box-sizing: border-box !important;
            overflow: hidden !important;
            align-items: center !important;
        }
        #vct-pov-card .pov-bust-wrap {
            width: 74px !important;
            height: 74px !important;
            display: flex !important;
            align-items: center !important;
            justify-content: center !important;
        }
        #vct-pov-card .pov-bust-wrap img {
            width: 68px !important;
            height: 68px !important;
            object-fit: cover !important;
            object-position: center !important;
        }
        #vct-pov-card .pov-center-info {
            min-width: 0 !important;
            padding: 0 10px !important;
            gap: 5px !important;
            justify-content: center !important;
        }
        #vct-pov-card .pov-name-row {
            display: flex !important;
            align-items: center !important;
            gap: 6px !important;
            white-space: nowrap !important;
            overflow: hidden !important;
        }
        #vct-pov-card .pov-player-ign {
            font-size: 1.12rem !important;
            line-height: 1 !important;
            overflow: hidden !important;
            text-overflow: ellipsis !important;
            max-width: 128px !important;
        }
        #vct-pov-card .pov-kda-pill {
            white-space: nowrap !important;
            flex-shrink: 0 !important;
            font-size: 0.78rem !important;
            margin-left: auto !important;
            color: #cbd5e1 !important;
        }
        #vct-pov-card .pov-skills-row {
            display: flex !important;
            gap: 5px !important;
            flex-wrap: nowrap !important;
        }
        #vct-pov-card .pov-skill-cell {
            padding: 2px 5px !important;
            height: 21px !important;
            box-sizing: border-box !important;
            white-space: nowrap !important;
        }
        #vct-pov-card .pov-right-vitals {
            width: 108px !important;
            padding-left: 8px !important;
            padding-right: 2px !important;
            box-sizing: border-box !important;
            align-items: flex-end !important;
            justify-content: center !important;
            overflow: hidden !important;
        }
        #vct-pov-card .pov-hp-big {
            white-space: nowrap !important;
            align-items: baseline !important;
            gap: 5px !important;
        }
        #vct-pov-card .pov-shield-num {
            font-size: 0.88rem !important;
        }
        #vct-pov-card .pov-health-num {
            font-size: 1.72rem !important;
            line-height: 1 !important;
        }
        #vct-pov-card .pov-gun-img {
            height: 16px !important;
            max-width: 84px !important;
            margin-top: 3px !important;
        }
    `;
    document.head.appendChild(st);

    // Đảm bảo thẻ POV luôn dùng ảnh Avatar cận mặt 256x256 sắc nét thay vì ảnh toàn thân tí hon
    const _origUpdatePov = typeof updateVCTObserverPOVCard === 'function' ? updateVCTObserverPOVCard : null;
    if (_origUpdatePov) {
        updateVCTObserverPOVCard = function(m) {
            if (typeof RIOT_VISUAL_FX !== 'undefined') RIOT_VISUAL_FX.bustPortraits = {};
            _origUpdatePov(m);
        };
    }
})();
// =========================================================================
// 28. ULTIMATE VCT BROADCAST OVERHAUL — TRỌN BỘ HƯỚNG 2 & HƯỚNG 5
//     - HƯỚNG 2: 5v5 Stage Lock-in + VS Walkout Screen + Glitch Wipe Stingers (ACE/THRIFTY/FLAWLESS/CLUTCH)
//     - HƯỚNG 5: Continuous LAN Stadium Crowd Ambience & Roar + Full Riot Female Voice Announcer
// =========================================================================
(function initUltimateVCTShow28() {
    if (window.__VCT_ULTIMATE_28__) return;
    window.__VCT_ULTIMATE_28__ = true;

    const VCT = {
        soundOn: true,
        crowdBgNode: null,
        crowdBgGain: null,
        portraits: {},
        lastVoice: "",
        lastVoiceAt: 0,
        usEqVal: 0,
        themEqVal: 0,
        wasClutchUs: false,
        wasClutchThem: false,
        said30s: false,
        said10s: false,
        saidOneEnemy: false,
        hideBannerTimer: null,
        hideVsTimer: null
    };

    // 1. CSS ĐỒ HỌA TRUYỀN HÌNH VCT (SÂN KHẤU 5v5 + MÀN HÌNH VS WALKOUT + RÈM QUÉT GLITCH STINGER)
    const css = document.createElement('style');
    css.id = 'vct-ultimate-28-style';
    css.textContent = `
        /* RÈM QUÉT STINGER & BANNER DANH HIỆU (ACE / FLAWLESS / THRIFTY / CLUTCH) */
        #vct28-stinger-root {
            position: fixed; inset: 0; z-index: 9990;
            pointer-events: none; overflow: hidden;
            display: flex; align-items: center; justify-content: center;
        }
        #vct28-wipe-curtain {
            position: absolute; top: -25%; bottom: -25%;
            width: 140%; left: -165%;
            background: linear-gradient(90deg,
                transparent 0%,
                #ff4655 14%, #ffffff 16%,
                #080d14 19%, #0d1622 50%, #080d14 81%,
                #00f5d4 84%, transparent 100%);
            transform: skewX(-20deg);
            opacity: 0;
        }
        #vct28-stinger-root.run-wipe #vct28-wipe-curtain {
            animation: vctCurtainSwipe 1.18s cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        @keyframes vctCurtainSwipe {
            0%   { left: -160%; opacity: 1; }
            46%  { left: -18%;  opacity: 1; }
            100% { left: 140%;  opacity: 0; }
        }

        #vct28-ceremony-card {
            position: relative;
            width: 840px; max-width: 95vw;
            padding: 22px 32px;
            background: linear-gradient(90deg, transparent 0%, rgba(7,11,17,0.97) 14%, rgba(16,26,38,0.99) 50%, rgba(7,11,17,0.97) 86%, transparent 100%);
            border-top: 3px solid var(--vct-accent, #00f5d4);
            border-bottom: 3px solid var(--vct-accent, #00f5d4);
            text-align: center;
            opacity: 0; transform: scale(0.82);
            transition: opacity 0.16s ease, transform 0.24s cubic-bezier(0.18, 0.89, 0.32, 1.28);
            box-shadow: 0 24px 60px rgba(0,0,0,0.95);
        }
        #vct28-ceremony-card.active {
            opacity: 1; transform: scale(1);
        }
        .vct28-kicker {
            font-family: 'Barlow Condensed', 'Segoe UI', sans-serif;
            font-size: 0.96rem; font-weight: 800; letter-spacing: 6px;
            color: var(--vct-accent, #00f5d4); text-transform: uppercase;
        }
        .vct28-big-word {
            font-family: 'Barlow Condensed', 'Segoe UI', sans-serif;
            font-size: 4.6rem; font-weight: 900; letter-spacing: 8px; line-height: 0.95;
            color: #ece8e1; text-transform: uppercase; margin: 6px 0;
            text-shadow: -3px 0 rgba(255,70,85,0.9), 3px 0 rgba(0,245,212,0.9), 0 0 32px var(--vct-accent, #00f5d4);
            animation: vctGlitchAnim 0.28s steps(2, end) 3;
        }
        @keyframes vctGlitchAnim {
            0%   { transform: translate(0,0) skewX(0deg); }
            30%  { transform: translate(-4px, 1px) skewX(-5deg); }
            60%  { transform: translate(4px, -1px) skewX(4deg); }
            100% { transform: translate(0,0) skewX(0deg); }
        }
        .vct28-subline {
            font-size: 0.94rem; font-weight: 700; letter-spacing: 2.2px;
            color: #cbd5e1; text-transform: uppercase;
        }

        /* ĐẠI CẢNH KHAI CUỘC "VS WALKOUT SCREEN" TRƯỚC MAP ĐẤU */
        #vct28-vs-walkout {
            position: fixed; inset: 0; z-index: 9988;
            background: radial-gradient(circle at 50% 50%, rgba(17, 27, 40, 0.97), rgba(5, 8, 13, 0.99));
            display: none; flex-direction: column; align-items: center; justify-content: center;
            pointer-events: none;
        }
        #vct28-vs-walkout.show {
            display: flex;
            animation: vsFadeOut 3.1s ease forwards;
        }
        @keyframes vsFadeOut {
            0%   { opacity: 0; transform: scale(1.04); }
            12%  { opacity: 1; transform: scale(1); }
            82%  { opacity: 1; transform: scale(1); }
            100% { opacity: 0; transform: scale(0.98); }
        }
        .vs-teams-banner {
            display: flex; align-items: center; gap: 34px;
            font-family: 'Barlow Condensed', sans-serif;
        }
        .vs-team-block {
            padding: 16px 36px;
            font-size: 2.8rem; font-weight: 900; letter-spacing: 3px; color: #fff;
            text-transform: uppercase;
        }
        .vs-team-block.us {
            background: linear-gradient(90deg, transparent, rgba(0, 245, 212, 0.25));
            border-right: 5px solid #00f5d4;
        }
        .vs-team-block.them {
            background: linear-gradient(270deg, transparent, rgba(255, 70, 85, 0.28));
            border-left: 5px solid #ff4655;
        }
        .vs-spark-mid {
            font-size: 3.4rem; font-weight: 900; color: #e5c158;
            text-shadow: 0 0 25px rgba(229, 193, 88, 0.9);
        }

        /* SÂN KHẤU CHỌN TƯỚNG 5v5 CHUẨN IN-GAME VALORANT */
        #vct28-stage-5v5 {
            width: 100%; height: 260px;
            background:
                radial-gradient(circle at 50% 90%, rgba(255,70,85,0.22), transparent 65%),
                linear-gradient(180deg, #060a0f 0%, #101b28 75%, #182738 100%);
            border: 1px solid rgba(236,232,225,0.18);
            border-bottom: 3px solid #ff4655;
            margin: 10px 0 16px 0;
            display: grid; grid-template-columns: repeat(5, 1fr); gap: 10px;
            padding: 10px 14px 0 14px; box-sizing: border-box; overflow: hidden;
        }
        .v28-podium {
            position: relative; height: 100%; overflow: hidden;
            border-left: 1px solid rgba(255,255,255,0.07);
            border-right: 1px solid rgba(255,255,255,0.07);
            display: flex; flex-direction: column; justify-content: flex-end; align-items: center;
            cursor: pointer; transition: 0.25s;
        }
        .v28-podium.role-Duelist    { background: linear-gradient(180deg, transparent 25%, rgba(255, 70, 85, 0.28) 100%); }
        .v28-podium.role-Controller { background: linear-gradient(180deg, transparent 25%, rgba(0, 245, 212, 0.25) 100%); }
        .v28-podium.role-Initiator  { background: linear-gradient(180deg, transparent 25%, rgba(46, 213, 115, 0.25) 100%); }
        .v28-podium.role-Sentinel   { background: linear-gradient(180deg, transparent 25%, rgba(229, 193, 88, 0.25) 100%); }
        .v28-podium.picking-now     { box-shadow: inset 0 -4px 0 #00f5d4, inset 0 0 25px rgba(0,245,212,0.25); }

        .v28-podium img {
            position: absolute; top: -8px; left: 50%;
            transform: translateX(-50%) scale(1.05);
            height: 262px !important; width: auto !important; max-width: none !important;
            object-fit: contain; pointer-events: none;
            filter: drop-shadow(0 10px 20px rgba(0,0,0,0.9));
            animation: podiumHeroEnter 0.35s cubic-bezier(0.16, 1, 0.3, 1);
        }
        @keyframes podiumHeroEnter {
            from { opacity: 0; transform: translate(-36%, 22px) scale(0.94); }
            to   { opacity: 1; transform: translate(-50%, 0) scale(1.05); }
        }
        .v28-nameplate {
            position: relative; z-index: 3; width: 100%;
            background: linear-gradient(180deg, rgba(7,11,17,0.65), rgba(7,11,17,0.97));
            border-top: 1px solid rgba(255,255,255,0.22);
            padding: 6px 4px; text-align: center;
        }

        /* THANH ĐIỀU KHIỂN ĐẠO DIỄN VCT GÓC PHẢI DƯỚI MÀN HÌNH */
        #vct28-director-bar {
            position: fixed; right: 14px; bottom: 14px; z-index: 9995;
            display: flex; align-items: center; gap: 6px;
            background: rgba(8, 13, 20, 0.95);
            border: 1px solid rgba(0, 245, 212, 0.45);
            border-left: 4px solid #ff4655;
            padding: 6px 10px;
            box-shadow: 0 10px 28px rgba(0,0,0,0.85);
        }
        .v28-btn {
            background: #142030; border: 1px solid #2b425b; color: #ece8e1;
            font-family: 'Barlow Condensed', 'Segoe UI', sans-serif;
            font-size: 0.8rem; font-weight: 800; letter-spacing: 1px;
            padding: 4px 10px; cursor: pointer; text-transform: uppercase;
        }
        .v28-btn:hover { background: #ff4655; border-color: #ff4655; color: #fff; }
        .v28-btn.on { border-color: #00f5d4; color: #00f5d4; }
    `;
    document.head.appendChild(css);

    // 2. KHỞI TẠO KHUNG ĐỒ HỌA TRÊN BODY
    function ensureBroadcastDOM() {
        if (!document.getElementById('vct28-stinger-root')) {
            const root = document.createElement('div');
            root.id = 'vct28-stinger-root';
            root.innerHTML = `
                <div id="vct28-wipe-curtain"></div>
                <div id="vct28-ceremony-card">
                    <div class="vct28-kicker" id="v28-kicker">VALORANT CHAMPIONS TOUR</div>
                    <div class="vct28-big-word" id="v28-word">ACE</div>
                    <div class="vct28-subline" id="v28-sub">TEAM WIPEOUT</div>
                </div>
            `;
            document.body.appendChild(root);
        }

        if (!document.getElementById('vct28-vs-walkout')) {
            const vs = document.createElement('div');
            vs.id = 'vct28-vs-walkout';
            vs.innerHTML = `
                <div style="font-size:0.9rem; letter-spacing:6px; color:#00f5d4; font-weight:800; margin-bottom:14px;" id="v28-vs-stage">VCT 2027 LIVE BROADCAST</div>
                <div class="vs-teams-banner">
                    <div class="vs-team-block us" id="v28-vs-us">GAM ESPORTS</div>
                    <div class="vs-spark-mid">⚡ VS ⚡</div>
                    <div class="vs-team-block them" id="v28-vs-them">T1</div>
                </div>
                <div style="margin-top:18px; font-family:'Barlow Condensed',sans-serif; font-size:1.5rem; letter-spacing:5px; color:#ece8e1;" id="v28-vs-map">MAP: LOTUS</div>
            `;
            document.body.appendChild(vs);
        }

        if (!document.getElementById('vct28-director-bar')) {
            const bar = document.createElement('div');
            bar.id = 'vct28-director-bar';
            bar.innerHTML = `
                <span style="font-size:0.74rem; font-weight:900; color:#00f5d4; letter-spacing:1px;">🎥 VCT LIVE:</span>
                <button class="v28-btn on" id="v28-toggle-audio">🔊 ARENA AUDIO: BẬT</button>
                <button class="v28-btn" id="v28-demo-vs">⚡ VS INTRO</button>
                <button class="v28-btn" id="v28-demo-ace">★ ACE</button>
                <button class="v28-btn" id="v28-demo-thrifty">💸 THRIFTY</button>
                <button class="v28-btn" id="v28-demo-clutch">🔥 CLUTCH</button>
            `;
            document.body.appendChild(bar);

            document.getElementById('v28-toggle-audio').onclick = (e) => {
                VCT.soundOn = !VCT.soundOn;
                e.target.classList.toggle('on', VCT.soundOn);
                e.target.innerText = VCT.soundOn ? '🔊 ARENA AUDIO: BẬT' : '🔇 ARENA AUDIO: TẮT';
                if (!VCT.soundOn) {
                    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
                    if (VCT.crowdBgGain) VCT.crowdBgGain.gain.value = 0;
                } else {
                    startContinuousStadiumAmbience();
                }
            };
            document.getElementById('v28-demo-vs').onclick = () => showVSWalkoutScreen();
            document.getElementById('v28-demo-ace').onclick = () => {
                playStingerCeremony("VCT STADIUM HIGHLIGHT", "ACE", `${window.state?.myTeamName || 'GAM ESPORTS'} QUÉT SẠCH CẢ 5 THÀNH VIÊN ĐỐI PHƯƠNG!`, "#e5c158", true);
                announceVoice("Ace!", true);
                surgeCrowdRoar(1.0, 3.4);
            };
            document.getElementById('v28-demo-thrifty').onclick = () => {
                playStingerCeremony("ECONOMY UPSET", "THRIFTY", "CHIẾN THẮNG SÚNG ECO TRƯỚC ĐỘI HÌNH FULL BUY!", "#00f5d4", true);
                announceVoice("Thrifty!", true);
                surgeCrowdRoar(0.88, 2.6);
            };
            document.getElementById('v28-demo-clutch').onclick = () => {
                playStingerCeremony("1v3 OUTPLAY", "CLUTCH", "PHA LẬT KÈO SINH TỬ TRÊN SÂN KHẤU LAN!", "#e5c158", true);
                announceVoice("Clutch!", true);
                surgeCrowdRoar(0.95, 3.0);
            };
        }
    }

    // 3. HƯỚNG 5: HỆ THỐNG ÂM THANH KHÁN GIẢ NHÀ THI ĐẤU LAN LIÊN TỤC & GIỌNG NỮ RIOT ANNOUNCER
    function getCtx() {
        if (typeof ensureAudio === 'function') return ensureAudio();
        window.__vctAudio = window.__vctAudio || new (window.AudioContext || window.webkitAudioContext)();
        if (window.__vctAudio.state === 'suspended') window.__vctAudio.resume();
        return window.__vctAudio;
    }

    // Khởi tạo tiếng rì rầm sân vận động LAN chạy liên tục dưới nền (Continuous Arena Murmur)
    function startContinuousStadiumAmbience() {
        if (!VCT.soundOn || VCT.crowdBgNode) {
            if (VCT.crowdBgGain && VCT.soundOn) VCT.crowdBgGain.gain.value = 0.035;
            return;
        }
        try {
            const ctx = getCtx();
            if (!ctx) return;
            const dur = 4;
            const buf = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate);
            const ch = buf.getChannelData(0);
            let b0 = 0, b1 = 0, b2 = 0;
            for (let i = 0; i < ch.length; i++) {
                const w = Math.random() * 2 - 1;
                b0 = 0.997 * b0 + w * 0.099;
                b1 = 0.963 * b1 + w * 0.296;
                b2 = 0.570 * b2 + w * 1.052;
                ch[i] = (b0 + b1 + b2) * 0.12;
            }
            const src = ctx.createBufferSource();
            src.buffer = buf;
            src.loop = true;

            const lp = ctx.createBiquadFilter();
            lp.type = 'lowpass';
            lp.frequency.value = 340; // Âm rì rầm trầm ấm của khán đài nhà thi đấu kín

            const gain = ctx.createGain();
            gain.gain.value = 0.035;

            src.connect(lp); lp.connect(gain); gain.connect(ctx.destination);
            src.start();
            VCT.crowdBgNode = src;
            VCT.crowdBgGain = gain;
        } catch (e) {}
    }

    // Bùng nổ tiếng khán giả hò reo vỗ tay khi có Highlight!
    function surgeCrowdRoar(power = 0.75, dur = 2.5) {
        if (!VCT.soundOn) return;
        startContinuousStadiumAmbience();
        try {
            const ctx = getCtx();
            if (!ctx) return;
            const len = Math.floor(ctx.sampleRate * dur);
            const buf = ctx.createBuffer(1, len, ctx.sampleRate);
            const d = buf.getChannelData(0);
            let b0 = 0, b1 = 0, b2 = 0;
            for (let i = 0; i < len; i++) {
                const w = Math.random() * 2 - 1;
                b0 = 0.997 * b0 + w * 0.099;
                b1 = 0.963 * b1 + w * 0.296;
                b2 = 0.570 * b2 + w * 1.052;
                d[i] = (b0 + b1 + b2 + w * 0.18) * 0.16;
            }
            const src = ctx.createBufferSource(); src.buffer = buf;
            const bp = ctx.createBiquadFilter(); bp.type = 'bandpass';
            bp.frequency.setValueAtTime(500, ctx.currentTime);
            bp.frequency.exponentialRampToValueAtTime(980 + power * 380, ctx.currentTime + dur * 0.28);
            bp.frequency.exponentialRampToValueAtTime(420, ctx.currentTime + dur);

            const g = ctx.createGain();
            g.gain.setValueAtTime(0.001, ctx.currentTime);
            g.gain.linearRampToValueAtTime(0.14 + power * 0.20, ctx.currentTime + 0.2);
            g.gain.exponentialRampToValueAtTime(0.002, ctx.currentTime + dur);
            src.connect(bp); bp.connect(g); g.connect(ctx.destination);
            src.start();
        } catch (e) {}
    }

    function playBroadcastImpactSFX(isPositive = true) {
        if (!VCT.soundOn) return;
        try {
            const ctx = getCtx();
            if (!ctx) return;
            const now = ctx.currentTime;
            // Cú đập Sub-Bass điện ảnh VCT
            const sub = ctx.createOscillator(), sg = ctx.createGain();
            sub.type = 'sine';
            sub.frequency.setValueAtTime(130, now);
            sub.frequency.exponentialRampToValueAtTime(30, now + 0.55);
            sg.gain.setValueAtTime(0.32, now);
            sg.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
            sub.connect(sg); sg.connect(ctx.destination);
            sub.start(now); sub.stop(now + 0.6);

            // Hợp âm Synth Brass VCT
            const notes = isPositive ? [220, 277.18, 329.63, 440] : [196, 233.08, 293.66];
            notes.forEach((f, idx) => {
                const o = ctx.createOscillator(), g = ctx.createGain(), flt = ctx.createBiquadFilter();
                o.type = 'sawtooth';
                flt.type = 'lowpass';
                flt.frequency.setValueAtTime(1700, now);
                flt.frequency.exponentialRampToValueAtTime(360, now + 0.65);
                o.frequency.setValueAtTime(f, now + idx * 0.03);
                g.gain.setValueAtTime(0.045, now + idx * 0.03);
                g.gain.exponentialRampToValueAtTime(0.001, now + 0.68);
                o.connect(flt); flt.connect(g); g.connect(ctx.destination);
                o.start(now + idx * 0.03); o.stop(now + 0.7);
            });
        } catch (e) {}
    }

    function announceVoice(phrase, force = false) {
        if (!VCT.soundOn || !('speechSynthesis' in window)) return;
        const now = performance.now();
        if (!force && now - VCT.lastVoiceAt < 1300) return;
        if (phrase === VCT.lastVoice && now - VCT.lastVoiceAt < 3000) return;
        try {
            if (force) window.speechSynthesis.cancel();
            const u = new SpeechSynthesisUtterance(phrase);
            const voices = window.speechSynthesis.getVoices() || [];
            const fem = voices.find(v => /en/i.test(v.lang) && /(zira|samantha|google us english|aria|female|victoria)/i.test(v.name))
                     || voices.find(v => /en/i.test(v.lang));
            if (fem) u.voice = fem;
            u.lang = 'en-US'; u.rate = 1.05; u.pitch = 1.08; u.volume = 0.92;
            VCT.lastVoice = phrase;
            VCT.lastVoiceAt = now;
            window.speechSynthesis.speak(u);
        } catch (e) {}
    }

    // Mở khóa Audio của trình duyệt ngay ở cú click chuột đầu tiên của người chơi
    window.addEventListener('pointerdown', () => {
        if (VCT.soundOn) startContinuousStadiumAmbience();
    }, { once: true });

    // 4. HƯỚNG 2: ĐẠI CẢNH "VS WALKOUT", "STINGER CEREMONY" & "SÂN KHẤU CHỌN TƯỚNG 5v5"
    function playStingerCeremony(kicker, word, sub, col = "#00f5d4", withWipe = true) {
        ensureBroadcastDOM();
        const root = document.getElementById('vct28-stinger-root');
        const card = document.getElementById('vct28-ceremony-card');
        document.getElementById('v28-kicker').innerText = kicker;
        document.getElementById('v28-word').innerText = word;
        document.getElementById('v28-sub').innerText = sub;
        card.style.setProperty('--vct-accent', col);

        if (withWipe) {
            root.classList.remove('run-wipe');
            void root.offsetWidth;
            root.classList.add('run-wipe');
        }
        card.classList.add('active');
        playBroadcastImpactSFX(col !== "#ff4655");

        clearTimeout(VCT.hideBannerTimer);
        VCT.hideBannerTimer = setTimeout(() => card.classList.remove('active'), 2350);
    }

    function showVSWalkoutScreen() {
        ensureBroadcastDOM();
        const m = window.state?.match;
        const vs = document.getElementById('vct28-vs-walkout');
        document.getElementById('v28-vs-us').innerText = (window.state?.myTeamName || 'GAM ESPORTS').toUpperCase();
        document.getElementById('v28-vs-them').innerText = (m?.opponent?.name || 'OPPONENT').toUpperCase();
        document.getElementById('v28-vs-map').innerText = `MAP ${((m?.currentMapIdx || 0) + 1)} • ${(m?.pickedMap || 'ASCENT').toUpperCase()}`;

        vs.classList.remove('show');
        void vs.offsetWidth;
        vs.classList.add('show');
        playBroadcastImpactSFX(true);
        surgeCrowdRoar(0.9, 3.0);
        announceVoice("Match start!", true);

        clearTimeout(VCT.hideVsTimer);
        VCT.hideVsTimer = setTimeout(() => vs.classList.remove('show'), 3150);
    }

    // Tải ảnh Full Portrait 2048px cho Sân khấu Chọn Tướng 5v5
    fetch('https://valorant-api.com/v1/agents?isPlayableCharacter=true')
        .then(r => r.json())
        .then(j => {
            (j.data || []).forEach(a => {
                VCT.portraits[a.displayName.toLowerCase()] = a.fullPortrait || a.bustPortrait || a.displayIcon;
            });
            render5v5DraftStage();
        }).catch(() => {});

    function render5v5DraftStage() {
        const draftSec = document.getElementById('draft-section');
        const m = window.state?.match;
        if (!draftSec || !m || !window.state?.roster) return;

        let stage = document.getElementById('vct28-stage-5v5');
        if (!stage) {
            stage = document.createElement('div');
            stage.id = 'vct28-stage-5v5';
            const hdr = draftSec.querySelector('.section-header');
            if (hdr && hdr.nextSibling) draftSec.insertBefore(stage, hdr.nextSibling);
            else draftSec.prepend(stage);
        }

        stage.innerHTML = state.roster.map((p, idx) => {
            const agName = m.ourAgents?.[idx];
            const agObj = (typeof AGENTS_DB !== 'undefined') ? AGENTS_DB.find(x => x.name === agName) : null;
            const roleCls = agObj ? `role-${agObj.role}` : '';
            const art = agName ? (VCT.portraits[agName.toLowerCase()] || (typeof getAgentIconUrl === 'function' ? getAgentIconUrl(agName, 'JT') : '')) : '';
            return `
                <div class="v28-podium ${roleCls} ${m.draftCursor === idx ? 'picking-now' : ''}"
                     onclick="if(typeof setDraftSlot==='function') setDraftSlot(${idx});">
                    ${art ? `<img src="${art}" alt="${agName}">` : `<span style="margin:auto; font-size:0.82rem; color:#64748b; font-weight:800; letter-spacing:2px;">SELECTING...</span>`}
                    <div class="v28-nameplate">
                        <strong style="display:block; color:#fff; font-family:'Barlow Condensed',sans-serif; font-size:1.08rem; letter-spacing:1px;">${p.ign}</strong>
                        <span style="color:#00f5d4; font-size:0.74rem; font-weight:800; letter-spacing:1.5px; text-transform:uppercase;">${agName || p.role}</span>
                    </div>
                </div>
            `;
        }).join('');
    }

    // 5. BỘ GIÁM SÁT TRẬN ĐẤU TỰ ĐỘNG 100% (THEO DÕI MỌI KHOẢNH KHẮC ĐỂ NỔ ĐỒ HỌA & ÂM THANH)
    let lastRound = -1, lastPhase = "", lastPlanted = false, lastMapIdx = -1, lastDraftSnap = "";
    let lastTotalKillsUs = 0;

    setInterval(() => {
        ensureBroadcastDOM();
        if (!window.state?.match) return;
        const m = state.match;

        // A. Khi đang ở màn hình Chọn Tướng -> Cập nhật Sân khấu 5v5 & Đọc vang tên Đặc vụ vừa khóa!
        const draftSec = document.getElementById('draft-section');
        if (draftSec && draftSec.style.display !== 'none') {
            const snap = JSON.stringify(m.ourAgents) + m.draftCursor;
            if (snap !== lastDraftSnap) {
                const oldAgents = lastDraftSnap ? JSON.parse(lastDraftSnap.slice(0, -1) || '[]') : [];
                lastDraftSnap = snap;
                render5v5DraftStage();
                const newlyLocked = (m.ourAgents || []).find((a, i) => a && a !== oldAgents[i]);
                if (newlyLocked) announceVoice(newlyLocked, true);
            }
        }

        // B. Khi vừa bước vào Round 1 của Map mới -> Nổ đại cảnh VS WALKOUT INTRO!
        if (m.phase === "BUY" && m.round === 1 && (lastRound !== 1 || m.currentMapIdx !== lastMapIdx)) {
            lastRound = 1;
            lastMapIdx = m.currentMapIdx;
            showVSWalkoutScreen();
        }
        // Các cột mốc Đầu Hiệp quan trọng (Halftime Round 13 / Overtime 12-12 / Match Point)
        else if (m.phase === "BUY" && (m.round !== lastRound || lastPhase !== "BUY")) {
            lastRound = m.round;
            VCT.wasClutchUs = false; VCT.wasClutchThem = false;
            VCT.said30s = false; VCT.said10s = false; VCT.saidOneEnemy = false;

            if (m.round === 13) {
                playStingerCeremony(`FIRST HALF: ${m.scoreUs} - ${m.scoreThem}`, "HALF TIME • SWAP", "ĐỔI PHE TẤN CÔNG / PHÒNG THỦ • RESET 800 CREDS", "#e5c158", true);
                announceVoice("Switching sides!", true);
                surgeCrowdRoar(0.75, 2.5);
            } else if (m.scoreUs === 12 && m.scoreThem === 12) {
                playStingerCeremony("TIED 12 - 12", "OVERTIME", "LUẬT THẮNG CÁCH BIỆT 2 HIỆP • 5,000 CREDS", "#e5c158", true);
                announceVoice("Overtime!", true);
                surgeCrowdRoar(0.95, 2.9);
            } else if (m.scoreUs === 12 || m.scoreThem === 12) {
                const usLead = m.scoreUs > m.scoreThem;
                playStingerCeremony(`SCORE ${m.scoreUs} - ${m.scoreThem}`, "MATCH POINT", `${usLead ? state.myTeamName : m.opponent.name} CÁCH CHIẾN THẮNG 1 HIỆP!`, usLead ? "#00f5d4" : "#ff4655", true);
                announceVoice("Match point!", true);
            }
        }

        // C. Khi Hạ Rào vào hiệp (BUY -> ACTION): Lưu tổng tiền súng để tính THRIFTY
        if (m.phase === "ACTION" && lastPhase === "BUY") {
            const sumEq = (list) => (list || []).reduce((s, p) => s + ((typeof getWeaponInfo === 'function' ? getWeaponInfo(p.weapon)?.cost : 0) || 0) + (p.armor >= 50 ? 1000 : 0), 0);
            VCT.usEqVal = sumEq(m.playersState);
            VCT.themEqVal = sumEq(m.oppPlayersState);
            lastTotalKillsUs = (m.playersState || []).reduce((s, p) => s + (p.kills || 0), 0);
        }

        // D. Diễn biến trực tiếp trong Hiệp (Spike Planted, 30s, 10s, Last Player Standing, One Enemy Remaining, Roar khi ăn mạng!)
        if (m.phase === "ACTION" || m.phase === "POSTPLANT") {
            if (m.spikePlanted && !lastPlanted) {
                announceVoice("Spike planted!", true);
                surgeCrowdRoar(0.6, 1.9);
            }

            const curKillsUs = (m.playersState || []).reduce((s, p) => s + (p.kills || 0), 0);
            if (curKillsUs > lastTotalKillsUs) {
                const diff = curKillsUs - lastTotalKillsUs;
                lastTotalKillsUs = curKillsUs;
                surgeCrowdRoar(diff >= 2 ? 0.85 : 0.45, diff >= 2 ? 2.3 : 1.4);
            }

            const aUs = (m.playersState || []).filter(p => p.alive).length;
            const aTh = (m.oppPlayersState || []).filter(p => p.alive).length;

            if (aUs === 1 && aTh >= 2 && !VCT.wasClutchUs) {
                VCT.wasClutchUs = true;
                announceVoice("Last player standing!", true);
            }
            if (aTh === 1 && aUs >= 2) {
                VCT.wasClutchThem = true;
                if (!VCT.saidOneEnemy) {
                    VCT.saidOneEnemy = true;
                    announceVoice("One enemy remaining!");
                }
            }

            if (!m.spikePlanted) {
                if (m.clockSec <= 30 && m.clockSec >= 28 && !VCT.said30s) {
                    VCT.said30s = true;
                    announceVoice("Thirty seconds remaining!");
                } else if (m.clockSec <= 10 && m.clockSec >= 8 && !VCT.said10s) {
                    VCT.said10s = true;
                    announceVoice("Ten seconds left!");
                }
            }
        }

        // E. Khi Kết Thúc Hiệp (ENDROUND): Nổ Rèm Quét & Chữ Glitch ACE / CLUTCH / THRIFTY / FLAWLESS / TEAM ACE!
        if (m.phase === "ENDROUND" && lastPhase !== "ENDROUND") {
            const aUs = (m.playersState || []).filter(p => p.alive).length;
            const aTh = (m.oppPlayersState || []).filter(p => p.alive).length;
            const defused = m.defusingProgress >= 100;
            const weWon = defused ? (m.ourSide === "DEFENDER") : (aUs > aTh || (aUs === aTh && !m.spikePlanted && m.ourSide === "DEFENDER"));

            const winners = weWon ? m.playersState : m.oppPlayersState;
            const wName = weWon ? state.myTeamName : m.opponent.name;
            const survivors = winners.filter(p => p.alive).length;
            const aceHero = winners.find(p => (p._roundKills || 0) >= 5);
            const teamAce = winners.length === 5 && winners.every(p => (p._roundKills || 0) === 1);
            const eqGap = weWon ? (VCT.themEqVal - VCT.usEqVal) : (VCT.usEqVal - VCT.themEqVal);

            if (defused) announceVoice("Spike defused!", true);

            if (aceHero) {
                playStingerCeremony(`ROUND ${m.round} • ${m.scoreUs}-${m.scoreThem}`, "ACE", `${aceHero.ign} (${wName}) QUÉT SẠCH CẢ 5 MẠNG TRONG HIỆP!`, "#e5c158", true);
                setTimeout(() => announceVoice("Ace!", true), defused ? 900 : 50);
                surgeCrowdRoar(1.0, 3.5);
            } else if ((weWon ? VCT.wasClutchUs : VCT.wasClutchThem) && survivors === 1) {
                const hero = winners.find(p => p.alive) || winners[0];
                playStingerCeremony(`ROUND ${m.round} • ${m.scoreUs}-${m.scoreThem}`, "CLUTCH", `${hero.ign} CHIẾN THẮNG PHA ĐẤU TRÍ 1vX CHO ${wName}!`, "#e5c158", true);
                setTimeout(() => announceVoice("Clutch!", true), defused ? 900 : 50);
                surgeCrowdRoar(0.95, 3.0);
            } else if (eqGap >= 6500 && m.round !== 1 && m.round !== 13) {
                playStingerCeremony(`ECONOMY UPSET • ${m.scoreUs}-${m.scoreThem}`, "THRIFTY", `${wName} ĐÁNH BẠI ĐỘI HÌNH ĐẮT HƠN $${eqGap.toLocaleString()}!`, "#00f5d4", true);
                setTimeout(() => announceVoice("Thrifty!", true), defused ? 900 : 50);
                surgeCrowdRoar(0.9, 2.7);
            } else if (teamAce) {
                playStingerCeremony(`ROUND ${m.round} • ${m.scoreUs}-${m.scoreThem}`, "TEAM ACE", `CẢ 5 TUYỂN THỦ ${wName} MỖI NGƯỜI HẠ GỤC 1 MẠNG!`, "#00f5d4", true);
                announceVoice("Team Ace!", true);
                surgeCrowdRoar(0.85, 2.5);
            } else if (survivors === 5) {
                playStingerCeremony(`ROUND ${m.round} • ${m.scoreUs}-${m.scoreThem}`, "FLAWLESS", `${wName} BẢO TOÀN NGUYÊN VẸN CẢ 5 NGƯỜI!`, weWon ? "#00f5d4" : "#ff4655", true);
                setTimeout(() => announceVoice("Flawless!", true), defused ? 900 : 50);
                surgeCrowdRoar(0.82, 2.4);
            } else {
                playStingerCeremony(`ROUND ${m.round} • ${m.scoreUs}-${m.scoreThem}`, weWon ? `${state.myTeamTag} VICTORY` : `${m.opponent.tag} VICTORY`, `${wName} GIÀNH ĐIỂM HIỆP ĐẤU`, weWon ? "#00f5d4" : "#ff4655", false);
                surgeCrowdRoar(0.55, 1.8);
            }
        }

        lastPhase = m.phase;
        lastPlanted = !!m.spikePlanted;
    }, 220);

    ensureBroadcastDOM();
})();
// =========================================================================
// 29. HOTFIX KẾT NỐI BIẾN `let state` & TỰ DÒ KHUNG CHỌN ĐẶC VỤ CHO SÂN KHẤU 5v5
// =========================================================================
(function bridgeLetStateAndDraftStage() {
    // 1. Cầu nối đồng bộ `let state` sang `window.state` liên tục để mọi hiệu ứng Tự Động trong trận chạy 100%!
    setInterval(() => {
        try {
            if (typeof state !== 'undefined' && state) {
                window.state = state;
            }
        } catch (e) {}
    }, 120);

    // 2. Tải kho ảnh Nghệ thuật Toàn thân từ Riot API cho Sân khấu Chọn Tướng
    const FULL_ART = {};
    fetch('https://valorant-api.com/v1/agents?isPlayableCharacter=true')
        .then(r => r.json())
        .then(j => {
            (j.data || []).forEach(a => {
                FULL_ART[a.displayName.toLowerCase()] = a.fullPortrait || a.bustPortrait || a.displayIcon;
            });
            lastHash = ""; // Ép vẽ lại ngay khi tải xong ảnh
        }).catch(() => {});

    // 3. Tự động tìm đúng khung "BƯỚC 2: CHỌN ĐẶC VỤ" trên màn hình của bạn bằng nội dung/cấu trúc thực tế (không phụ thuộc ID!)
    function findActiveDraftContainer() {
        const byId = document.getElementById('draft-section') || document.getElementById('agent-draft-section');
        if (byId && byId.offsetParent !== null) return byId;

        // Dò trực tiếp thẻ chứa tiêu đề "BƯỚC 2: CHỌN ĐẶC VỤ" đang hiển thị trên màn hình
        const headings = document.querySelectorAll('h2, h3, .section-header');
        for (const h of headings) {
            if ((h.textContent || '').includes('CHỌN ĐẶC VỤ') && h.offsetParent !== null) {
                return h.closest('.card') || h.parentElement.parentElement || h.parentElement;
            }
        }
        return null;
    }

    function speakAgentLockIn(agentName) {
        if (!('speechSynthesis' in window)) return;
        try {
            window.speechSynthesis.cancel();
            const u = new SpeechSynthesisUtterance(agentName);
            const vs = window.speechSynthesis.getVoices() || [];
            const fem = vs.find(v => /en/i.test(v.lang) && /(zira|samantha|google us english|aria|female|victoria)/i.test(v.name))
                     || vs.find(v => /en/i.test(v.lang));
            if (fem) u.voice = fem;
            u.lang = 'en-US'; u.rate = 1.05; u.pitch = 1.08; u.volume = 0.92;
            window.speechSynthesis.speak(u);
        } catch (e) {}
    }

    let lastHash = "";
    let prevLockedAgents = [null, null, null, null, null];

    setInterval(() => {
        let curState = null;
        try { curState = (typeof state !== 'undefined') ? state : window.state; } catch (e) {}
        if (!curState || !curState.match || !curState.roster) return;

        const container = findActiveDraftContainer();
        if (!container) return;

        const m = curState.match;
        const agentsArr = m.ourAgents || m.pickedAgents || [];
        const cursor = m.draftCursor ?? 0;
        const curHash = JSON.stringify(agentsArr) + "_" + cursor + "_" + Object.keys(FULL_ART).length;
        if (curHash === lastHash && document.getElementById('vct29-real-stage')) return;
        lastHash = curHash;

        // Phát hiện đặc vụ vừa được click chọn -> Đọc vang tên Đặc vụ như Lock-in thật!
        agentsArr.forEach((ag, i) => {
            if (ag && ag !== prevLockedAgents[i]) {
                speakAgentLockIn(ag);
            }
        });
        prevLockedAgents = [...agentsArr];

        let stage = document.getElementById('vct29-real-stage');
        if (!stage) {
            stage = document.createElement('div');
            stage.id = 'vct29-real-stage';
            stage.style.cssText = `
                width: 100%; height: 255px;
                background: radial-gradient(circle at 50% 90%, rgba(255,70,85,0.24), transparent 65%),
                            linear-gradient(180deg, #060a0f 0%, #101b28 75%, #182738 100%);
                border: 1px solid rgba(236,232,225,0.2);
                border-bottom: 3px solid #ff4655;
                margin: 12px 0 16px 0;
                display: grid; grid-template-columns: repeat(5, 1fr); gap: 10px;
                padding: 10px 14px 0 14px; box-sizing: border-box; overflow: hidden;
            `;
            // Chèn ngay bên dưới hàng tiêu đề "BƯỚC 2: CHỌN ĐẶC VỤ"
            const firstRow = container.firstElementChild;
            if (firstRow && firstRow.nextSibling) {
                container.insertBefore(stage, firstRow.nextSibling);
            } else {
                container.prepend(stage);
            }
        }

        const roleBg = {
            Duelist:    "linear-gradient(180deg, transparent 25%, rgba(255, 70, 85, 0.30) 100%)",
            Controller: "linear-gradient(180deg, transparent 25%, rgba(0, 245, 212, 0.26) 100%)",
            Initiator:  "linear-gradient(180deg, transparent 25%, rgba(46, 213, 115, 0.26) 100%)",
            Sentinel:   "linear-gradient(180deg, transparent 25%, rgba(229, 193, 88, 0.26) 100%)"
        };

        stage.innerHTML = curState.roster.map((p, idx) => {
            const agName = agentsArr[idx];
            const agObj = (typeof AGENTS_DB !== 'undefined') ? AGENTS_DB.find(x => x.name === agName) : null;
            const bg = roleBg[agObj?.role || p.role] || "linear-gradient(180deg, transparent 30%, rgba(0,245,212,0.14) 100%)";
            const artUrl = agName
                ? (FULL_ART[agName.toLowerCase()] || (typeof getAgentIconUrl === 'function' ? getAgentIconUrl(agName, agObj?.code || 'JT') : ''))
                : '';
            const activeGlow = (cursor === idx) ? "box-shadow: inset 0 -4px 0 #00f5d4, inset 0 0 25px rgba(0,245,212,0.28);" : "";

            return `
                <div onclick="if(typeof setDraftSlot==='function') setDraftSlot(${idx});"
                     style="position:relative; height:100%; overflow:hidden; cursor:pointer;
                            border-left:1px solid rgba(255,255,255,0.08); border-right:1px solid rgba(255,255,255,0.08);
                            display:flex; flex-direction:column; justify-content:flex-end; align-items:center;
                            background:${bg}; ${activeGlow}">
                    ${artUrl
                        ? `<img src="${artUrl}" alt="${agName}" style="position:absolute; top:-8px; left:50%; transform:translateX(-50%); height:258px !important; width:auto !important; max-width:none !important; object-fit:contain; pointer-events:none; filter:drop-shadow(0 10px 18px rgba(0,0,0,0.9));">`
                        : `<span style="margin:auto; font-family:'Barlow Condensed',sans-serif; font-size:0.95rem; color:#7c93ab; font-weight:800; letter-spacing:2px;">CHỜ KHÓA TƯỚNG...</span>`
                    }
                    <div style="position:relative; z-index:3; width:100%; background:linear-gradient(180deg, rgba(7,11,17,0.65), rgba(7,11,17,0.97)); border-top:1px solid rgba(255,255,255,0.22); padding:6px 4px; text-align:center;">
                        <strong style="display:block; color:#fff; font-family:'Barlow Condensed',sans-serif; font-size:1.1rem; letter-spacing:1px;">${p.ign}</strong>
                        <span style="color:#00f5d4; font-size:0.75rem; font-weight:800; letter-spacing:1.5px; text-transform:uppercase;">${agName ? `${agName} • ${agObj?.role || p.role}` : p.role}</span>
                    </div>
                </div>
            `;
        }).join('');
    }, 180);
})();
// =========================================================================
// 30. UNIVERSAL MAP SUITE HARDENING (ALL MAPS GRAPH, NAVGRID, SYNC & SAFE RENDER)
//     - Chuẩn hóa tên mọi map (Sunset, Lotus, Pearl, Split, Bind, Haven, Ascent, Fracture, Breeze, Icebox...)
//     - Đảm bảo mọi map đều có graph (nodes/edges/sites/chokes) & navGrid hợp lệ
//     - Đồng bộ pickedMap <-> seriesMaps và chống đứng hình khi chuyển map
// =========================================================================
(function hardenAllMatchMaps35() {
    if (window.__VCT_ALL_MAPS_35_LOADED__) return;
    window.__VCT_ALL_MAPS_35_LOADED__ = true;

    const CANONICAL_MAPS = [
        "Ascent", "Bind", "Haven", "Split", "Lotus",
        "Pearl", "Fracture", "Sunset", "Breeze", "Icebox", "Abyss"
    ];

    function normKey(raw) {
        const s = String(raw || "").trim();
        if (!s) return "Ascent";
        const found = CANONICAL_MAPS.find(m => m.toLowerCase() === s.toLowerCase());
        if (found) return found;
        return s.charAt(0).toUpperCase() + s.slice(1);
    }

    // Graph mẫu chuẩn cho map 2 Site (A / B)
    function makeTwoSiteGraph(mapLabel, siteALabel, siteBLabel) {
        return {
            mapName: mapLabel,
            sites: {
                "Site A": "siteA",
                "Site B": "siteB"
            },
            chokes: {
                "Site A": "aMain",
                "Site B": "bMain",
                "Mid": "midCenter"
            },
            nodes: {
                atkSpawn:  { x: 0.18, y: 0.84, label: "ATK Spawn" },
                defSpawn:  { x: 0.82, y: 0.16, label: "DEF Spawn" },
                aMain:     { x: 0.24, y: 0.40, label: `${siteALabel || "A"} Main` },
                siteA:     { x: 0.36, y: 0.22, label: "Site A" },
                aLink:     { x: 0.56, y: 0.24, label: "A Link" },
                midCenter: { x: 0.48, y: 0.50, label: "Mid" },
                midEntry:  { x: 0.34, y: 0.64, label: "Mid Bottom" },
                bMain:     { x: 0.46, y: 0.80, label: `${siteBLabel || "B"} Main` },
                siteB:     { x: 0.74, y: 0.68, label: "Site B" },
                bLink:     { x: 0.72, y: 0.42, label: "B Link" }
            },
            edges: [
                ["atkSpawn", "aMain"], ["atkSpawn", "midEntry"], ["atkSpawn", "bMain"],
                ["aMain", "siteA"], ["aMain", "midCenter"],
                ["siteA", "aLink"], ["aLink", "midCenter"], ["aLink", "defSpawn"],
                ["midEntry", "midCenter"], ["midEntry", "bMain"],
                ["midCenter", "bLink"], ["bMain", "siteB"],
                ["siteB", "bLink"], ["bLink", "defSpawn"]
            ]
        };
    }

    // Graph mẫu cho map 3 Site (Haven / Lotus)
    function makeThreeSiteGraph(mapLabel) {
        return {
            mapName: mapLabel,
            sites: {
                "Site A": "siteA",
                "Site B": "siteB",
                "Site C": "siteC"
            },
            chokes: {
                "Site A": "aMain",
                "Site B": "bMain",
                "Site C": "cMain"
            },
            nodes: {
                atkSpawn: { x: 0.16, y: 0.82, label: "ATK Spawn" },
                defSpawn: { x: 0.84, y: 0.20, label: "DEF Spawn" },
                aMain:    { x: 0.22, y: 0.36, label: "A Main" },
                siteA:    { x: 0.34, y: 0.18, label: "Site A" },
                aLink:    { x: 0.52, y: 0.20, label: "A Link" },
                bMain:    { x: 0.44, y: 0.56, label: "B Main" },
                siteB:    { x: 0.54, y: 0.42, label: "Site B" },
                cMain:    { x: 0.42, y: 0.82, label: "C Main" },
                siteC:    { x: 0.76, y: 0.74, label: "Site C" },
                cLink:    { x: 0.74, y: 0.46, label: "C Link" }
            },
            edges: [
                ["atkSpawn", "aMain"], ["atkSpawn", "bMain"], ["atkSpawn", "cMain"],
                ["aMain", "siteA"], ["aMain", "bMain"],
                ["siteA", "aLink"], ["aLink", "siteB"], ["aLink", "defSpawn"],
                ["bMain", "siteB"], ["bMain", "cMain"],
                ["siteB", "cLink"], ["cMain", "siteC"],
                ["siteC", "cLink"], ["cLink", "defSpawn"]
            ]
        };
    }

    const FALLBACK_GRAPHS = {
        Sunset:   makeTwoSiteGraph("Sunset", "A", "B"),
        Ascent:   makeTwoSiteGraph("Ascent", "A", "B"),
        Bind:     makeTwoSiteGraph("Bind", "A", "B"),
        Split:    makeTwoSiteGraph("Split", "A", "B"),
        Pearl:    makeTwoSiteGraph("Pearl", "A", "B"),
        Fracture: makeTwoSiteGraph("Fracture", "A", "B"),
        Breeze:   makeTwoSiteGraph("Breeze", "A", "B"),
        Icebox:   makeTwoSiteGraph("Icebox", "A", "B"),
        Abyss:    makeTwoSiteGraph("Abyss", "A", "B"),
        Haven:    makeThreeSiteGraph("Haven"),
        Lotus:    makeThreeSiteGraph("Lotus")
    };

    function sanitizeGraph(g, canon) {
        const base = FALLBACK_GRAPHS[canon] || makeTwoSiteGraph(canon, "A", "B");
        if (!g || typeof g !== 'object') return base;

        const nodes = (g.nodes && typeof g.nodes === 'object' && Object.keys(g.nodes).length >= 4)
            ? g.nodes
            : base.nodes;

        const validKeys = new Set(Object.keys(nodes));
        let edges = Array.isArray(g.edges) ? g.edges.filter(e => Array.isArray(e) && e.length >= 2 && validKeys.has(e[0]) && validKeys.has(e[1])) : [];
        if (edges.length === 0) {
            edges = base.edges.filter(e => validKeys.has(e[0]) && validKeys.has(e[1]));
        }

        let sites = (g.sites && typeof g.sites === 'object' && Object.keys(g.sites).length > 0)
            ? g.sites
            : base.sites;

        // Đảm bảo mọi node trong sites đều tồn tại trong nodes
        const fixedSites = {};
        Object.entries(sites).forEach(([k, v]) => {
            if (validKeys.has(v)) fixedSites[k] = v;
        });
        if (Object.keys(fixedSites).length === 0) {
            Object.assign(fixedSites, base.sites);
        }

        const chokes = (g.chokes && typeof g.chokes === 'object' && Object.keys(g.chokes).length > 0)
            ? g.chokes
            : base.chokes;

        return {
            ...base,
            ...g,
            nodes,
            edges,
            sites: fixedSites,
            chokes
        };
    }

    function buildWalkableGrid(size) {
        const n = (typeof size === 'number' && size > 10) ? size : 76;
        const grid = [];
        for (let y = 0; y < n; y++) {
            const row = [];
            for (let x = 0; x < n; x++) {
                const nx = x / n;
                const ny = y / n;
                const inside = nx >= 0.12 && nx <= 0.88 && ny >= 0.12 && ny <= 0.88;
                row.push(inside);
            }
            grid.push(row);
        }
        return grid;
    }

    // Bọc getMapGraph cho mọi map
    if (typeof getMapGraph === 'function') {
        const _origGetGraph = getMapGraph;
        getMapGraph = function(mapName) {
            const canon = normKey(mapName);
            let raw = null;
            try {
                raw = _origGetGraph(canon) || _origGetGraph(String(mapName || "").toLowerCase()) || _origGetGraph(String(mapName || "").toUpperCase());
            } catch (e) {
                raw = null;
            }
            return sanitizeGraph(raw, canon);
        };
    }

    // Bọc getNavGrid cho mọi map
    if (typeof getNavGrid === 'function') {
        const _origGetGrid = getNavGrid;
        getNavGrid = function(mapName) {
            const canon = normKey(mapName);
            let grid = null;
            try {
                grid = _origGetGrid(canon) || _origGetGrid(String(mapName || "").toLowerCase()) || _origGetGrid(String(mapName || "").toUpperCase());
            } catch (e) {
                grid = null;
            }
            if (Array.isArray(grid) && grid.length > 0 && Array.isArray(grid[0])) {
                return grid;
            }
            const sz = (typeof GRID_N === 'number' && GRID_N > 0) ? GRID_N : 76;
            return buildWalkableGrid(sz);
        };
    }

    // Đồng bộ tên map hiện tại giữa pickedMap và seriesMaps
    function normalizeMatchMaps() {
        try {
            const s = (typeof state !== 'undefined' && state) ? state : window.state;
            const m = s?.match;
            if (!m) return;

            if (Array.isArray(m.seriesMaps) && m.seriesMaps.length > 0) {
                m.seriesMaps.forEach(item => {
                    if (item && item.map) item.map = normKey(item.map);
                });
                const idx = Number(m.currentMapIdx ?? 0);
                if (!m.pickedMap && m.seriesMaps[idx]?.map) {
                    m.pickedMap = normKey(m.seriesMaps[idx].map);
                }
            }
            if (m.pickedMap) {
                m.pickedMap = normKey(m.pickedMap);
            }
        } catch (e) {}
    }

    // Bọc vòng lặp mô phỏng & vẽ để chống lỗi ngầm khi đổi sang bất kỳ map nào
    if (typeof stepFM27Simulation === 'function') {
        const _origStep = stepFM27Simulation;
        stepFM27Simulation = function(m, dt) {
            normalizeMatchMaps();
            try {
                return _origStep(m, dt);
            } catch (err) {
                console.warn("Map step guard caught:", err);
            }
        };
    }

    if (typeof drawPureFM27Board === 'function') {
        const _origDraw = drawPureFM27Board;
        drawPureFM27Board = function(m) {
            normalizeMatchMaps();
            const canvas = document.getElementById('tactical-map-canvas');
            if (canvas && (!canvas.width || !canvas.height)) {
                canvas.width = 600;
                canvas.height = 600;
            }
            try {
                return _origDraw(m);
            } catch (err) {
                console.warn("Map draw guard caught:", err);
            }
        };
    }

    setInterval(normalizeMatchMaps, 250);
    normalizeMatchMaps();
})();