// Top 5 Draft model tests: node --test internal/newsletter/games/tests/top_5_draft_model.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const M = require('../games/top-5-draft/model.js');
const T = M.TUNING;

const toCard = s => { while (s.phase !== 'card') M.step(s, 0.05); return M.current(s); };

test('same seed gives the same deal and the same bot round', () => {
    assert.deepStrictEqual(M.createRound(7), M.createRound(7));
    assert.strictEqual(JSON.stringify(M.simulate(7, 'memory1')), JSON.stringify(M.simulate(7, 'memory1')));
    assert.notDeepStrictEqual(M.createRound(7).packs[0].cards, M.createRound(8).packs[0].cards);
});

test('every deal: PACK_N distinct cards from the pool, each with its month and label', () => {
    for (let seed = 1; seed <= 300; seed++) {
        M.createRound(seed).packs.forEach((pk, p) => {
            assert.strictEqual(pk.cards.length, Math.min(T.PACK_N, M.POOLS[p].length));
            assert.strictEqual(new Set(pk.cards.map(c => c.name)).size, pk.cards.length);
            pk.cards.forEach(c => {
                const src = M.POOLS[p].find(x => x[0] === c.name);
                assert.ok(src, c.name);
                assert.strictEqual(c.when, src[1]);
                assert.strictEqual(c.label, M.MONTHS[src[1]]);
            });
        });
    }
});

test('pools: names unique per pack, every month labelled, at least five cards, no em or en dashes', () => {
    M.POOLS.forEach(pool => {
        assert.strictEqual(new Set(pool.map(c => c[0])).size, pool.length);
        assert.ok(pool.length >= T.ROWS);
        pool.forEach(c => { assert.ok(M.MONTHS[c[1]], c[0]); assert.ok(!/[\u2013\u2014]/.test(c[0]), c[0]); });
    });
    M.PACKS.forEach(p => assert.ok(!/[\u2013\u2014]/.test(p.title + p.ask)));
});

test('placing: in order locks for POINTS, out of order burns the row, burned rows never constrain, same month is in order', () => {
    // a hand-made pack so every case is exact
    const s = M.createRound(1);
    s.packs[0].cards = [5, 9, 3, 9, 7, 1, 12, 9].map(w => ({ name: 'm' + w, when: w, label: M.MONTHS[w] }));
    toCard(s);
    let r = M.place(s, 2);                                    // May in row 3: nothing to compare with
    assert.deepStrictEqual(r, { ok: true, row: 2, right: true });
    assert.strictEqual(s.score, T.POINTS);
    toCard(s);
    assert.deepStrictEqual(M.rowStates(s)[0], { lo: null, hi: 5 });
    assert.deepStrictEqual(M.rowStates(s)[4], { lo: 5, hi: null });
    r = M.place(s, 0);                                        // Sep above May: out of order, row 1 burned
    assert.strictEqual(r.right, false);
    assert.strictEqual(s.score, T.POINTS);
    toCard(s);
    assert.deepStrictEqual(M.rowStates(s)[1], { lo: null, hi: 5 }, 'the burned row 1 does not bound row 2');
    assert.strictEqual(M.place(s, 1).right, true);            // Mar-Apr in row 2
    toCard(s);
    assert.strictEqual(M.place(s, 4).right, true);            // Sep in row 5
    toCard(s);
    assert.deepStrictEqual(M.rowStates(s)[3], { lo: 5, hi: 9 });
    assert.strictEqual(M.place(s, 3).right, true);            // Jul in row 4: fills the last row
    assert.strictEqual(M.place(s, 0).ok, false, 'no action outside the card phase');
    while (s.phase !== 'reveal') M.step(s, 0.05);
    assert.strictEqual(s.packs[0].points, 4 * T.POINTS);
    assert.strictEqual(M.rightCount(s.packs[0]), 4);
    assert.ok(M.fits({ lo: 9, hi: 9 }, 9), 'same month either side is in order');
});

test('a filled row stays locked; a row out of range is refused', () => {
    const s = M.createRound(11);
    toCard(s);
    assert.ok(M.place(s, 2).ok);
    toCard(s);
    assert.deepStrictEqual(M.place(s, 2), { ok: false, reason: 'filled' });
    assert.deepStrictEqual(M.place(s, 5), { ok: false, reason: 'row' });
    assert.strictEqual(s.phase, 'card');
});

test('max_score: hindsight scores exactly 3000 on seeds 1-1000; random play never exceeds it; init_db.py agrees', () => {
    const max = M.oracle().maxScore;
    assert.strictEqual(max, 3000);
    for (let seed = 1; seed <= 1000; seed++) assert.strictEqual(M.simulate(seed, 'hindsight').score, max, 'seed ' + seed);
    for (let seed = 1; seed <= 10000; seed++) {
        const s = M.simulate(seed, 'random');
        assert.ok(s.score <= max && s.score >= 0 && s.score % T.POINTS === 0);
        s.packs.forEach(pk => assert.strictEqual(pk.points, M.rightCount(pk) * T.POINTS));
    }
    const src = fs.readFileSync(path.join(__dirname, '..', 'init_db.py'), 'utf8');
    const m = src.match(/"top-5-draft", "2026 Wrapped: Top 5 Draft",[\s\S]*?\n\s*(\d+), 19,/);
    assert.ok(m, 'top-5-draft seed row');
    assert.strictEqual(Number(m[1]), max);
});

test('a card left on the beat passes itself; a pack ends when the rows are full or the cards run out', () => {
    const s = M.createRound(3);
    toCard(s);
    const evs = [];
    for (let i = 0; i < 400 && s.idx === 0; i++) evs.push(...M.step(s, 0.05));
    assert.ok(evs.some(e => e.type === 'expire'));
    assert.ok(evs.filter(e => e.type === 'beat').length >= T.BEATS[0] - 1);
    assert.strictEqual(s.packs[0].passed, 1);
    for (let seed = 1; seed <= 50; seed++) {
        const g = M.simulate(seed, 'memory2');
        g.packs.forEach(pk => {
            const placed = pk.rows.filter(r => r >= 0).length;
            assert.ok(placed === T.ROWS || placed + pk.passed === pk.cards.length);
        });
        assert.ok(g.ended && g.phase === 'done');
    }
});

test('balance: better memory scores more at the median; perfect memory is not automatic', () => {
    const med = a => a.slice().sort((x, y) => x - y)[a.length >> 1];
    const runs = {};
    ['memory0', 'memory1', 'memory2', 'memory4', 'random'].forEach(b => {
        runs[b] = [];
        for (let seed = 1; seed <= 1000; seed++) runs[b].push(M.simulate(seed, b).score);
    });
    const line = Object.keys(runs).map(b => `${b} ${(med(runs[b]) / 30).toFixed(0)}%`).join(', ');
    console.log(`balance (median % of 3000): ${line}; memory0 perfect ${runs.memory0.filter(x => x === 3000).length / 10}%`);
    assert.ok(med(runs.memory0) >= med(runs.memory1) && med(runs.memory1) >= med(runs.memory2) && med(runs.memory2) > med(runs.random));
    assert.ok(runs.memory0.filter(x => x === 3000).length < 1000, 'slot planning still matters with perfect memory');
});
