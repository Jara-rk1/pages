/**
 * Top 5 Draft: the round model (pure: no DOM, no canvas, no Math.random).
 * Spec: internal/newsletter/plans/2026-12-08-top-5-draft.md section 3.
 *
 * Three packs (the issues, the games, the events). Each deals PACK_N cards of the newsletter's 2026, one at a time.
 * Five rows are the player's 2026 timeline, January at the top. Place a card in any empty row and its real month
 * flips over: if it sits in order with the rows already right (same month counts as in order) it locks in for
 * POINTS; if not, that row is burned. Burned rows never constrain. Or pass the card (or let its beats run out).
 *
 * State (plain, JSON-safe):
 *   {seed, rng, phase ('rip'|'card'|'gap'|'reveal'|'done'), t (seconds in phase), wait (gap length), pack (0-2),
 *    idx (card index in the pack), score, ended,
 *    packs[3]: {cards[{name, when, label}], rows[5] (card index or -1), right[5] (bool), passed, points}}
 *
 * step(s, dt) -> events [{type: 'deal'|'beat'|'expire'|'reveal'|'rip'|'end', ...}]
 * place(s, row) -> {ok: true, row, right} | {ok: false, reason}
 * pass(s) -> {ok}
 * oracle() -> {maxScore}: PACKS x ROWS x POINTS, exact (hindsight places five in order every pack; nothing scores more).
 */
(function (root) {
    'use strict';

    var TUNING = Object.freeze({
        PACK_N: 8,
        ROWS: 5,
        BEATS: Object.freeze([8, 7, 6]),        // per card, per pack
        BPM: Object.freeze([100, 110, 120]),
        RIP_S: 1.6,                             // pack opening
        LAND_S: 1.0,                            // after a place: the month flips, the card files into its row
        GAP_S: 0.45,                            // after a pass
        REVEAL_S: 2.6,                          // pack end: the pack score
        POINTS: 200                             // per row in order
    });
    var T = TUNING;

    // one key colour per pack (art.js); names by theme or event type only, never a person, client or brand
    var PACKS = Object.freeze([
        { id: 'issues', title: 'The issues', key: 'lilac', ask: 'When did it land?' },
        { id: 'games', title: 'The games', key: 'coral', ask: 'When did you play it?' },
        { id: 'events', title: 'The events', key: 'lime', ask: 'When was it?' }
    ]);

    var MONTHS = { 1: 'Jan-Feb', 3: 'Mar-Apr', 4: 'Apr', 5: 'May', 6: 'Jun', 7: 'Jul', 8: 'Aug', 9: 'Sep', 10: 'Oct', 11: 'Nov', 12: 'Dec' };

    // records/2026-12-08-wrapped-issues/cards.md (timeline cut 2026-12-09): [name, month]. Issues and events by the
    // issue that ran them (Jan-Feb and Mar-Apr were one issue each), games by their month on the hub (init_db.py).
    // Anything that ran in more than one issue is out: it has no one right month.
    var POOLS = Object.freeze([
        [
            ['The Summer of Sport Edition', 1], ['The Easter Edition', 3], ["The Mother's Day Edition", 5],
            ['The After Hours Edition', 6], ['The Gossip Mag Issue', 7], ['The Movie Edition', 8],
            ['The Spring into Play Edition', 9], ['The Spooktober Issue', 10], ['The Travel Edition', 11],
            ['The colour quiz', 7], ['Candy Corner', 7], ['Horror-scopes', 10]
        ],
        [
            ['Consultant Rush', 4], ['Audit Ascent', 5], ['Penalty Pressure', 6], ['Deal Spell', 7],
            ['FLASH! Red Carpet Rush', 8], ['MULTIPLEX', 9], ["Field Goal at the 'G", 10], ['Ghosts on Mute', 11],
            ['Gate Change', 12]
        ],
        [
            ['The office reopening', 1], ['The grad welcome drinks', 1], ['The bake sale', 3], ['The AI hackathon', 3],
            ['Kitchen volunteering day', 3], ['The step challenge', 9], ['Padel night', 10], ['Cupcake decorating', 11],
            ['The book swap', 11]
        ]
    ]);

    /* ---------- seeded RNG (mulberry32, state in s.rng so the round stays JSON-safe) ---------- */
    function rand(s) {
        s.rng = (s.rng + 0x6D2B79F5) >>> 0;
        var t = s.rng;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }

    function dealPack(s, p) {
        var pool = POOLS[p], order = pool.map(function (_, i) { return i; });
        for (var i = order.length - 1; i > 0; i--) { var j = Math.floor(rand(s) * (i + 1)), x = order[i]; order[i] = order[j]; order[j] = x; }
        var cards = order.slice(0, Math.min(T.PACK_N, pool.length)).map(function (k) {
            return { name: pool[k][0], when: pool[k][1], label: MONTHS[pool[k][1]] };
        });
        return { cards: cards, rows: [-1, -1, -1, -1, -1], right: [false, false, false, false, false], passed: 0, points: 0 };
    }

    function createRound(seed) {
        var s = { seed: seed >>> 0, rng: seed >>> 0, phase: 'rip', t: 0, wait: 0, pack: 0, idx: 0, score: 0, ended: false, packs: [] };
        for (var p = 0; p < PACKS.length; p++) s.packs.push(dealPack(s, p));
        return s;
    }

    /* ---------- rows ---------- */
    // the window an empty row leaves between the nearest right rows above and below: {lo, hi} months, null = open
    function windowOf(pk, r) {
        var lo = null, hi = null;
        for (var a = r - 1; a >= 0 && lo === null; a--) if (pk.rows[a] >= 0 && pk.right[a]) lo = pk.cards[pk.rows[a]].when;
        for (var b = r + 1; b < T.ROWS && hi === null; b++) if (pk.rows[b] >= 0 && pk.right[b]) hi = pk.cards[pk.rows[b]].when;
        return { lo: lo, hi: hi };
    }
    function fits(w, when) { return (w.lo === null || w.lo <= when) && (w.hi === null || when <= w.hi); }

    // per row: {ci, right} when filled, else {lo, hi} (the window, as month numbers or null)
    function rowStates(s) {
        var pk = s.packs[s.pack], out = [];
        for (var r = 0; r < T.ROWS; r++) out.push(pk.rows[r] >= 0 ? { ci: pk.rows[r], right: pk.right[r] } : windowOf(pk, r));
        return out;
    }
    function emptyRows(s) { var pk = s.packs[s.pack], o = []; for (var r = 0; r < T.ROWS; r++) if (pk.rows[r] < 0) o.push(r); return o; }
    function current(s) { return s.phase === 'card' ? s.packs[s.pack].cards[s.idx] : null; }
    function cardsLeft(s) { return s.packs[s.pack].cards.length - s.idx; }   // including the one on show
    function beatS(s) { return 60 / T.BPM[s.pack]; }
    function cardS(s) { return T.BEATS[s.pack] * beatS(s); }
    function rightCount(pk) { return pk.right.filter(Boolean).length; }
    function packOver(s) { var pk = s.packs[s.pack]; return s.idx >= pk.cards.length || pk.rows.every(function (r) { return r >= 0; }); }

    /* ---------- actions ---------- */
    function resolveCard(s, wait) { s.idx++; s.phase = 'gap'; s.t = 0; s.wait = wait; }

    function place(s, row) {
        if (s.phase !== 'card' || s.ended) return { ok: false, reason: 'phase' };
        var pk = s.packs[s.pack];
        if (!(row >= 0 && row < T.ROWS)) return { ok: false, reason: 'row' };
        if (pk.rows[row] >= 0) return { ok: false, reason: 'filled' };
        var right = fits(windowOf(pk, row), pk.cards[s.idx].when);
        pk.rows[row] = s.idx; pk.right[row] = right;
        if (right) { pk.points += T.POINTS; s.score += T.POINTS; }
        resolveCard(s, T.LAND_S);
        return { ok: true, row: row, right: right };
    }

    function pass(s) {
        if (s.phase !== 'card' || s.ended) return { ok: false };
        s.packs[s.pack].passed++;
        resolveCard(s, T.GAP_S);
        return { ok: true };
    }

    function step(s, dt) {
        var ev = [];
        if (s.ended) return ev;
        var before = s.t;
        s.t += dt;
        if (s.phase === 'rip' && s.t >= T.RIP_S) { s.phase = 'card'; s.t = 0; ev.push({ type: 'deal', pack: s.pack, idx: s.idx }); }
        else if (s.phase === 'gap' && s.t >= s.wait) {
            s.t = 0;
            if (packOver(s)) { s.phase = 'reveal'; ev.push({ type: 'reveal', pack: s.pack }); }
            else { s.phase = 'card'; ev.push({ type: 'deal', pack: s.pack, idx: s.idx }); }
        } else if (s.phase === 'card') {
            var bs = beatS(s);
            if (Math.floor(s.t / bs) > Math.floor(before / bs)) ev.push({ type: 'beat', n: Math.floor(s.t / bs) });
            if (s.t >= cardS(s)) { var idx = s.idx; pass(s); ev.push({ type: 'expire', pack: s.pack, idx: idx }); }
        } else if (s.phase === 'reveal' && s.t >= T.REVEAL_S) {
            if (s.pack + 1 < PACKS.length) { s.pack++; s.idx = 0; s.phase = 'rip'; s.t = 0; ev.push({ type: 'rip', pack: s.pack }); }
            else { s.phase = 'done'; s.ended = true; ev.push({ type: 'end' }); }
        }
        return ev;
    }

    function oracle() { return { maxScore: PACKS.length * T.ROWS * T.POINTS }; }

    /* ---------- bots (tests and balance) ---------- */
    // each bot returns a row to place in, or -1 to pass
    function ideal(when) { return Math.round((when - 1) / 11 * (T.ROWS - 1)); }   // where a month sits on an even timeline
    var BOTS = {
        // knows the whole deal: the first five cards, sorted by month, one per row (always in order)
        hindsight: function (s) {
            var pk = s.packs[s.pack];
            if (!pk._plan) {
                var ord = pk.cards.slice(0, T.ROWS).map(function (c, i) { return i; })
                    .sort(function (a, b) { return pk.cards[a].when - pk.cards[b].when || a - b; });
                pk._plan = {}; ord.forEach(function (ci, r) { pk._plan[ci] = r; });
            }
            return pk._plan.hasOwnProperty(s.idx) ? pk._plan[s.idx] : -1;
        },
        // anything goes (bound checks)
        random: function (s) { var o = emptyRows(s); if (!o.length || rand(s.bot) < 0.25) return -1; return o[Math.floor(rand(s.bot) * o.length)]; }
    };
    // remembers each month to within +-noise: aims at the month's place on an even timeline, inside the window it
    // believes in; passes a card that fits nowhere it can see while spare cards remain
    function memoryBot(noise) {
        return function (s) {
            var c = current(s), pk = s.packs[s.pack];
            var m = Math.max(1, Math.min(12, c.when + Math.round((rand(s.bot) * 2 - 1) * noise)));
            var o = emptyRows(s), inside = o.filter(function (r) { return fits(windowOf(pk, r), m); });
            var pool = inside.length ? inside : (cardsLeft(s) <= o.length ? o : []);
            if (!pool.length) return -1;
            var t = ideal(m);
            return pool.reduce(function (a, r) { return Math.abs(r - t) < Math.abs(a - t) ? r : a; }, pool[0]);
        };
    }
    [0, 1, 2, 4].forEach(function (n) { BOTS['memory' + n] = memoryBot(n); });

    function simulate(seed, botName) {
        var s = createRound(seed), bot = BOTS[botName];
        s.bot = { rng: (seed * 2654435761) >>> 0 };
        var guard = 0;
        while (!s.ended && guard++ < 100000) {
            if (s.phase === 'card') { var r = bot(s); if (r >= 0 && place(s, r).ok) continue; pass(s); continue; }
            step(s, 0.1);
        }
        s.packs.forEach(function (pk) { delete pk._plan; });
        delete s.bot;
        return s;
    }

    var MODEL = {
        TUNING: TUNING, PACKS: PACKS, POOLS: POOLS, MONTHS: MONTHS,
        createRound: createRound, step: step, place: place, pass: pass,
        rowStates: rowStates, windowOf: windowOf, fits: fits, emptyRows: emptyRows, current: current, cardsLeft: cardsLeft,
        beatS: beatS, cardS: cardS, rightCount: rightCount, oracle: oracle, BOTS: BOTS, simulate: simulate
    };

    if (typeof module !== 'undefined' && module.exports) module.exports = MODEL;
    else { root.Top5Draft = root.Top5Draft || {}; root.Top5Draft.MODEL = MODEL; }
})(typeof window !== 'undefined' ? window : this);
