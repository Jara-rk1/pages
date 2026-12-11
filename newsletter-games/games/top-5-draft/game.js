/**
 * Top 5 Draft
 * KPMG Newsletter Minigame, "2026 Wrapped" (December 2026 issue, edition slot 2027-01).
 *
 * Rip three packs of the newsletter's 2026 (the issues, the games, the events). Each card is a moment from the year:
 * put it on your five-row timeline, January at the top, and its month flips over. In order locks it in; out of order
 * burns the row. Or pass it before the beat runs out, not knowing what is left in the pack.
 *
 * This file is the glue only: engine setup, input, the DOM layer over the canvas (HUD, card, pack, rows, recap),
 * GSAP timelines, the COPY block, reduced motion, page-local overrides and test hooks. Rules live in model.js (pure),
 * the canvas art in art.js. Plan: internal/newsletter/plans/2026-12-08-top-5-draft.md.
 */
(function () {
    'use strict';

    var GAME_ID = 'top-5-draft';
    var W = 400, H = 760;

    var NS = window.Top5Draft = window.Top5Draft || {};   // model.js attaches .MODEL first
    var MODEL = NS.MODEL;
    var T = MODEL.TUNING;
    var MAX = MODEL.oracle().maxScore;

    /* ============================================================
       COPY. Archivo subset: printable ASCII plus U+00D7 and U+2019. No names, no trademarks, no em or en dashes.
       ============================================================ */
    var COPY = {
        hud: { pack: 'Pack {p} of 3', of: 'of 3,000' },
        pack: { eyebrow: 'Pack {p} of 3', cards: '{n} moments from 2026' },
        card: { tag: '{i}/{n}', right: 'IN ORDER +200', wrong: 'OUT OF ORDER' },
        rows: { any: 'Any month', upto: 'Up to {m}', from: '{m} or later', only: '{m} only', between: '{a} to {b}', empty: 'Left empty' },
        hint: {
            play: 'Tap the row where it fits. <b>{n} left</b>',
            tight: '<b>{n} left, {m} rows free.</b> Place them all.',
            right: 'In order. <b>+200</b>',
            wrong: 'Out of order. Row {r} is burned.',
            pass: 'Passed.',
            late: 'Too slow. Passed.'
        },
        reveal: { eyebrow: '{title}: done', big: '{n} of 5 in order', body: 'Points this pack.', last: 'Points this pack. That was the last one.' },
        say: { card: 'Card {i} of {n}: {name}. {ask}', right: '{m}. In order, row {r}, plus 200.', wrong: '{m}. Out of order, row {r} burned.' },
        recap: { eyebrow: 'Your 2026, wrapped', of: 'of 3,000. {n} of 15 in order.' },
        // lowest first, set from the model's bots (random median 1,600, perfect memory 2,800); tuned in play-test
        ranks: [
            { min: 0, title: 'Shuffle Mode', line: 'The year played on shuffle. It happens.' },
            { min: 1600, title: 'Deep Cuts', line: 'Some of it stuck. Some of it is still a blur.' },
            { min: 2200, title: 'On Repeat', line: 'You were there for most of it, and it shows.' },
            { min: 2600, title: 'Top Charts', line: 'Sharp memory. The newsletter team is impressed.' },
            { min: 2800, title: 'Fully Wrapped', line: 'Near perfect. You actually read the newsletter.' }
        ],
        instructions: {
            title: '2026 Wrapped: Top 5 Draft',
            objective: "Rip three packs of the newsletter's 2026: the issues, the games and the events. Put each moment on your timeline, January at the top.",
            controls: [
                'Tap a row to place the card and its month flips over. In order locks it in; out of order burns the row.',
                'Not sure? Swipe up, tap PASS or let the beat run out. Keys: 1 to 5 place, Space passes.'
            ],
            tip: 'Leave room: you never know what is left in the pack. Five in order is a perfect pack.'
        }
    };
    var COUNTDOWN_STEPS = ['3', '2', '1', 'GO!'];
    var PAUSED_LABEL = 'PAUSED';

    function fmt(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
    function fill(str, o) { return str.replace(/\{(\w+)\}/g, function (_, k) { return o[k] != null ? o[k] : ''; }); }

    // every string the page can show, for the glyph gate (G15)
    function displayStrings() {
        var out = [];
        (function walk(v) { if (typeof v === 'string') out.push(v.replace(/<\/?b>/g, '')); else if (v && typeof v === 'object') Object.keys(v).forEach(function (k) { walk(v[k]); }); })(COPY);
        MODEL.POOLS.forEach(function (pool) { pool.forEach(function (c) { out.push(c[0]); }); });
        MODEL.PACKS.forEach(function (p) { out.push(p.title, p.ask); });
        Object.keys(MODEL.MONTHS).forEach(function (k) { out.push(MODEL.MONTHS[k], MODEL.MONTHS[k].toUpperCase(), '× ' + MODEL.MONTHS[k].toUpperCase()); });
        out.push('0123456789,%#/?+', 'PASS', '2026', PAUSED_LABEL, 'Press Esc to resume');
        return out.concat(COUNTDOWN_STEPS);
    }

    // motion (emil-design-eng): strong ease-out for anything arriving or answering a tap, ease-in-out for moves across
    // the screen, nothing over 450 ms on a repeated action. GSAP built-ins nearest cubic-bezier(0.23,1,0.32,1) and
    // (0.77,0,0.175,1): CustomEase is not vendored.
    var OUT = 'power4.out', IO = 'power3.inOut';

    var gsap = window.gsap;
    if (gsap) gsap.registerPlugin(window.SplitText);

    /* ============================================================
       STATE
       ============================================================ */
    var round = null, nextSeed = null, live = false, finished = false, skipTap = false;
    var last = { phase: null, pack: -1, idx: -1 }, filing = -1, hover = -1, hoverPass = false, expired = false, revealOut = false;
    var beatPos = 0, shown = { v: 0 }, fade = { v: 1 }, packN = { v: 0 }, resultHint = '', wasPaused = false;
    var rm = GameEngine.prefersReducedMotion();
    var rmQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    if (rmQuery) {
        var onRM = function (e) { rm = !!e.matches; };
        if (rmQuery.addEventListener) rmQuery.addEventListener('change', onRM);
        else if (rmQuery.addListener) rmQuery.addListener(onRM);     // Safari < 14
    }
    function sfx(fn) { if (window.PPAudio && window.PPAudio[fn]) { try { window.PPAudio[fn](); } catch (_) { } } }

    /* ============================================================
       DOM LAYER
       ============================================================ */
    function $(id) { return document.getElementById(id); }
    var layer, el = {}, rowEls = [], pipEls = [], stackEls = [];
    var Z = 2;      // deck-of-cards lib/card.js stacks each card z = depth / 4 px up and left; tailored to 2 px so the pile clears the HUD

    function buildLayer() {
        layer = $('t5');
        ['pk', 'ch', 'score', 'sub', 'plus', 'stack', 'card', 'flip', 'tag', 'tag2', 'nm', 'nm2', 'mo', 'ask', 'vd', 'pack', 'pfront', 'ptear',
            'kpe', 'kpb', 'kpt', 'panel', 'pe', 'pb', 'pn', 'pt', 'pips', 'hint', 'pass', 'rows', 'say']
            .forEach(function (k) { el[k] = $('t5-' + k); });
        el.stack.innerHTML = '';
        stackEls = [];
        for (var j = 0; j < T.PACK_N; j++) { var b = document.createElement('i'); b.style.zIndex = T.PACK_N - j; el.stack.appendChild(b); stackEls.push(b); }   // j = 0 is the top of the pile
        el.rows.innerHTML = '';
        rowEls = [];
        for (var r = 0; r < T.ROWS; r++) {
            var row = document.createElement('div');
            row.className = 'row';
            row.innerHTML = '<span class="rk">' + (r + 1) + '</span><span class="in"><span class="nm"></span><span class="mo"></span></span>';
            row._k = ''; row._in = row.children[1]; el.rows.appendChild(row); rowEls.push(row);
        }
        el.pips.innerHTML = '';
        pipEls = [];
        for (var i = 0; i < T.PACK_N; i++) { var p = document.createElement('i'); p.innerHTML = '<b></b>'; el.pips.appendChild(p); pipEls.push(p); }
        if (window.ResizeObserver) new ResizeObserver(syncLayer).observe(GameEngine.canvas);
        window.addEventListener('resize', syncLayer);
        syncLayer();
    }

    function syncLayer() {
        var c = GameEngine.canvas;
        if (!c || !layer || !c.clientWidth) return;
        layer.style.left = c.offsetLeft + 'px';
        layer.style.top = c.offsetTop + 'px';
        layer.style.transform = 'scale(' + (c.clientWidth / W) + ')';
    }

    function setText(node, v) { if (node._v !== v) { node._v = v; node.textContent = v; } }
    function setHTML(node, v) { if (node._v !== v) { node._v = v; node.innerHTML = v; } }
    function setCls(node, c) { if (node._c !== c) { node._c = c; node.className = c; } }
    function setKey(name) { var c = 'k-' + name; if (layer._key !== c) { layer.classList.remove('k-lilac', 'k-coral', 'k-lime'); layer.classList.add(c); layer._key = c; } }
    function say(t) { el.say.textContent = t; }

    function windowText(w) {
        var L = MODEL.MONTHS;
        if (w.lo === null && w.hi === null) return COPY.rows.any;
        if (w.lo === null) return fill(COPY.rows.upto, { m: L[w.hi] });
        if (w.hi === null) return fill(COPY.rows.from, { m: L[w.lo] });
        if (w.lo === w.hi) return fill(COPY.rows.only, { m: L[w.lo] });
        return fill(COPY.rows.between, { a: L[w.lo], b: L[w.hi] });
    }

    function setRow(row, cls, nm, mo) {
        var k = cls + '|' + nm + '|' + mo;
        if (row._k === k) return;
        row._k = k;
        row.className = 'row ' + cls;
        row._in.children[0].textContent = nm;
        row._in.children[1].textContent = mo;
    }

    function renderRows() {
        var s = round, pk = s.packs[s.pack], st = MODEL.rowStates(s), playing = s.phase === 'card';
        for (var r = 0; r < T.ROWS; r++) {
            var ci = pk.rows[r];
            if (ci >= 0 && r !== filing) {
                var c = pk.cards[ci];
                setRow(rowEls[r], pk.right[r] ? 'right' : 'burned', c.name, (pk.right[r] ? '' : '× ') + c.label);
            } else if (ci >= 0) {
                setRow(rowEls[r], 'empty', '', '');                                  // the card is still on its way
            } else {
                var hot = playing && (r === hover);
                setRow(rowEls[r], (playing ? 'open' : 'empty') + (hot ? ' hot' : ''), s.phase === 'reveal' ? COPY.rows.empty : windowText(st[r]), '');
            }
        }
    }

    function renderFrame() {
        var s = round, p = MODEL.PACKS[s.pack], pk = s.packs[s.pack];
        setKey(p.key);
        var paused = !!GameEngine.state.paused;
        layer.classList.toggle('paused', paused);
        if (layer._rm !== rm) { layer._rm = rm; layer.classList.toggle('rm', rm); }
        if (paused !== wasPaused) { wasPaused = paused; gsap.globalTimeline[paused ? 'pause' : 'resume'](); }
        setText(el.pk, fill(COPY.hud.pack, { p: s.pack + 1 }));
        setText(el.ch, p.title);
        setText(el.score, fmt(shown.v));
        setText(el.sub, COPY.hud.of);
        renderRows();
        var playing = s.phase === 'card', beats = T.BEATS[s.pack];
        var left = playing ? 1 - Math.floor(s.t / MODEL.beatS(s)) / beats : 0;
        for (var i = 0; i < pipEls.length; i++) {
            var cls = i >= pk.cards.length ? 'hidden' : (i < s.idx ? 'done' : '');
            if (pipEls[i]._c !== cls) { pipEls[i]._c = cls; pipEls[i].className = cls; pipEls[i].style.display = cls === 'hidden' ? 'none' : ''; }
            var sx = (i === s.idx && playing) ? left.toFixed(3) : '0';
            if (pipEls[i]._x !== sx) { pipEls[i]._x = sx; pipEls[i].firstChild.style.transform = 'scaleX(' + sx + ')'; }
        }
        setCls(el.pass, 'abs pass' + (playing ? '' : ' off') + (playing && hoverPass ? ' hot' : '') + (el.pass._press ? ' press' : ''));
        var hint = '';
        if (playing) {
            var n = MODEL.cardsLeft(s), m = MODEL.emptyRows(s).length;
            hint = n <= m ? fill(COPY.hint.tight, { n: n, m: m }) : fill(COPY.hint.play, { n: n });
        } else if (s.phase === 'gap') hint = resultHint;
        setHTML(el.hint, hint && '<span>' + hint + '</span>');      // one flex item, so the space before <b> survives
    }

    /* ---------- timelines (full and reduce: nothing travels in reduce, fades stay) ---------- */
    function keyHex() { return Top5Art.KEYS[MODEL.PACKS[round.pack].key].key; }

    function bumpScore(to) {
        gsap.to(shown, { v: to, duration: 0.4, ease: OUT });
        gsap.fromTo(el.plus, { autoAlpha: 1, y: 0 }, { autoAlpha: 0, y: rm ? 0 : -14, duration: 0.7, ease: 'power2.out' });
    }

    // pile spot of back j (deck-of-cards: x = y = -z), and the face swap that makes the card a new one, flat and unflipped
    function pileXY(j) { return -Z * (j + 1); }
    function unflip() { el.card.classList.add('snap'); el.flip.classList.remove('is-flipped'); void el.flip.offsetWidth; el.card.classList.remove('snap'); }   // no turn, no fade: the new card's month never shows

    function startRip() {
        var s = round, p = MODEL.PACKS[s.pack], n = s.packs[s.pack].cards.length;
        setText(el.kpe, fill(COPY.pack.eyebrow, { p: s.pack + 1 })); setText(el.kpb, p.title);
        setText(el.kpt, fill(COPY.pack.cards, { n: n }));
        gsap.killTweensOf([el.pack, el.pfront, el.ptear, el.card, el.panel, rowEls, stackEls]);
        gsap.set([el.card, el.panel], { autoAlpha: 0 });
        gsap.set(el.pack, { clearProps: 'transform' });
        gsap.set(el.pfront, { autoAlpha: 1, clipPath: 'inset(0px 0px 216px 0%)' });
        gsap.set(el.ptear, { autoAlpha: 1, x: 0, rotation: 0, clipPath: 'inset(0px 100% 216px 0px)' });
        stackEls.forEach(function (b, j) { gsap.set(b, { x: pileXY(j), y: pileXY(j), autoAlpha: 0 }); });
        revealOut = false; resultHint = '';
        if (fade.v < 1) gsap.to(fade, { v: 1, duration: 0.5, ease: 'power2.out' });
        gsap.fromTo(rowEls, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.3, stagger: 0.04, ease: 'power1.out' });
        var tl = gsap.timeline(), pile = stackEls.slice(0, n);
        if (rm) {
            tl.fromTo(el.pack, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.25 })
                .to([el.pfront, el.ptear], { autoAlpha: 0, duration: 0.2 }, 0.5)
                .to(pile, { autoAlpha: 1, duration: 0.25 }, 0.8)
                .to(el.pack, { autoAlpha: 0, duration: 0.25 }, T.RIP_S - 0.4);
            return;
        }
        tl.fromTo(el.pack, { autoAlpha: 0, y: 40, scale: 0.94 }, { autoAlpha: 1, y: 0, scale: 1, duration: 0.4, ease: OUT });
        // CardpackSim setupPackTearing, driven by the clock instead of a finger. handleDragMove: the front is clipped from
        // the left, the tear-off shows only what has torn and moves with the drag; tailored: the drag runs to the original's
        // tearThreshold (100 px, half this pack) in 280 ms
        var tear = { p: 0 }, w = 200;
        tl.to(tear, { p: 50, duration: 0.28, ease: 'power1.inOut', onUpdate: function () {
            el.pfront.style.clipPath = 'inset(0px 0px 216px ' + tear.p + '%)';
            el.ptear.style.clipPath = 'inset(0px ' + (100 - tear.p) + '% 216px 0px)';
            gsap.set(el.ptear, { x: tear.p / 100 * w });
        } }, 0.42)
        // handleDragEnd, a successful tear: the tear-off flies away (translateX(1.5 x width) rotate(25deg), 0.3 s ease-out)
        // and the front's clip closes (0.2 s ease-out); tailored: the rest of the strip tears with it, so all of it flies
            .to(el.ptear, { x: 1.5 * w, rotation: 25, duration: 0.3, ease: 'power2.out' }, 0.7)
            .to(el.ptear, { clipPath: 'inset(0px 0% 216px 0px)', duration: 0.2, ease: 'power2.out' }, 0.7)
            .to(el.pfront, { clipPath: 'inset(0px 0px 216px 100%)', duration: 0.2, ease: 'power2.out' }, 0.7);
        // deck-of-cards intro.js: card i animates from y -250 to its pile spot, 1000 ms, delay 500 + i x 10 ms, cubicInOut
        // (lib/ease.js; GSAP power2.inOut is the same curve), opacity on the raw progress, bottom card first. Tailored: up
        // out of the open pack instead of down from above, 500 ms, 30 ms apart
        for (var j = n - 1; j >= 0; j--) {
            var at = 0.78 + (n - 1 - j) * 0.03;
            tl.fromTo(stackEls[j], { y: 60 }, { y: pileXY(j), duration: 0.5, ease: 'power2.inOut' }, at)
                .to(stackEls[j], { autoAlpha: 1, duration: 0.5, ease: 'none' }, at);
        }
        // the pack drops behind the hint, PASS and rows as the pile clears its torn top
        tl.to(el.pack, { y: 330, duration: 0.55, ease: 'power2.in' }, 0.95)
            .set(el.pack, { autoAlpha: 0 });
    }

    function showDeal() {
        var s = round, c = MODEL.current(s), pk = s.packs[s.pack], i = s.idx;
        if (!c) return;
        var tag = fill(COPY.card.tag, { i: i + 1, n: pk.cards.length });
        setText(el.tag, tag); setText(el.tag2, tag); setText(el.nm, c.name); setText(el.nm2, c.name);
        setText(el.ask, MODEL.PACKS[s.pack].ask); setText(el.mo, c.label.toUpperCase());
        gsap.killTweensOf([el.card, el.vd]);
        gsap.set(el.vd, { autoAlpha: 0 });
        unflip();
        el.card.classList.remove('wrong');
        gsap.set(stackEls[i], { autoAlpha: 0 });                // the top of the pile becomes this card
        if (rm) gsap.fromTo(el.card, { autoAlpha: 0, x: 0, y: 0, scale: 1, rotation: 0 }, { autoAlpha: 1, duration: 0.2, ease: 'power1.out' });
        // deck-of-cards poker.js: card.animateTo({ delay: i x 250, duration: 250, x, y, rot: 0 }) on the default cubicInOut,
        // zIndex up on start. Tailored: one card at a time, from the top of the pile to the front of it
        else gsap.fromTo(el.card, { autoAlpha: 1, x: pileXY(i), y: pileXY(i), scale: 1, rotation: 0 }, { x: 0, y: 0, duration: 0.25, ease: 'power2.inOut' });
        beatPos = Math.ceil(beatPos);       // the deal lands on a downbeat
        say(fill(COPY.say.card, { i: i + 1, n: pk.cards.length, name: c.name, ask: MODEL.PACKS[s.pack].ask }));
    }

    // the card flips to its month (3dtransforms card-flip: toggle .is-flipped), the verdict lands, then it files into its row
    function fileCard(r, right) {
        var s = round, row = rowEls[r], dy = (428 + r * 56 + 28) - (80 + 134);
        filing = r;
        el.vd.className = 'vd ' + (right ? 'right' : 'wrong');
        setText(el.vd, right ? COPY.card.right : COPY.card.wrong);
        resultHint = '';
        var c = s.packs[s.pack].cards[s.packs[s.pack].rows[r]];
        say(fill(right ? COPY.say.right : COPY.say.wrong, { m: c.label, r: r + 1 }));
        gsap.killTweensOf([el.card, el.vd]);
        el.flip.classList.add('is-flipped');
        var tl = gsap.timeline();
        tl.fromTo(el.vd, { autoAlpha: 0, scale: rm ? 1 : 0.9 }, { autoAlpha: 1, scale: 1, duration: 0.2, ease: OUT }, 0.25);
        var verdict = right ? COPY.hint.right : fill(COPY.hint.wrong, { r: r + 1 });
        tl.call(function () { resultHint = verdict; }, null, 0.25);                         // not before the month shows
        if (right) tl.call(function () { bumpScore(round.score); }, null, 0.28);
        else tl.call(function () { el.card.classList.add('wrong'); }, null, 0.25);
        if (!rm) {
            if (right) tl.to(el.card, { scale: 1.03, duration: 0.1, ease: 'power2.out' }, 0.28).to(el.card, { scale: 1, duration: 0.22, ease: OUT }, 0.38);
            else tl.to(el.card, { keyframes: { x: [0, -7, 7, -5, 5, 0] }, duration: 0.32, ease: 'none' }, 0.28);
        }
        tl.to(el.card, rm ? { autoAlpha: 0, duration: 0.2 } : { y: dy, scale: 0.3, autoAlpha: 0, duration: 0.3, ease: IO }, 0.68)
            .call(function () {
                filing = -1;
                renderRows();
                gsap.fromTo(row._in, { autoAlpha: 0, y: rm ? 0 : -8 }, { autoAlpha: 1, y: 0, duration: 0.24, ease: OUT });
                if (right) gsap.fromTo(row, { backgroundColor: keyHex() + '40' }, { backgroundColor: 'rgba(28,28,28,0)', duration: 0.6, ease: 'power1.out', clearProps: 'backgroundColor' });
            }, null, 0.9);
    }

    function passAnim(late) {
        resultHint = late ? COPY.hint.late : COPY.hint.pass;
        gsap.killTweensOf(el.card);
        if (rm) gsap.to(el.card, { autoAlpha: 0, duration: 0.18 });
        else if (late) gsap.to(el.card, { autoAlpha: 0, scale: 0.96, duration: 0.25, ease: 'power2.out' });
        else gsap.to(el.card, { y: -70, rotation: -3, autoAlpha: 0, duration: 0.22, ease: OUT });            // flicked away
    }

    function startReveal() {
        var s = round, pk = s.packs[s.pack], p = MODEL.PACKS[s.pack], lastPack = s.pack === MODEL.PACKS.length - 1;
        setText(el.pe, fill(COPY.reveal.eyebrow, { title: p.title })); setText(el.pb, fill(COPY.reveal.big, { n: MODEL.rightCount(pk) }));
        setText(el.pt, lastPack ? COPY.reveal.last : COPY.reveal.body); setText(el.pn, '0');
        gsap.killTweensOf([el.panel, packN]);
        gsap.to(stackEls, { autoAlpha: 0, duration: 0.25, ease: 'power1.out' });       // cards the pack never dealt
        gsap.fromTo(el.panel, { autoAlpha: 0, y: rm ? 0 : 16 }, { autoAlpha: 1, y: 0, duration: 0.36, ease: OUT, delay: 0.1 });
        packN.v = 0;
        gsap.to(packN, { v: pk.points, duration: 0.7, delay: 0.3, ease: OUT, onUpdate: function () { setText(el.pn, fmt(packN.v)); } });
    }

    // the last moments of a pack's reveal, on the model clock: panel and rows out, the field dips before the key changes
    function endReveal() {
        revealOut = true;
        gsap.to(el.panel, { autoAlpha: 0, duration: 0.25, ease: 'power1.out' });
        if (round.pack < MODEL.PACKS.length - 1) {
            gsap.to(rowEls, { autoAlpha: 0, duration: 0.2, stagger: 0.03, ease: 'power1.out' });
            gsap.to(fade, { v: 0, duration: 0.35, ease: 'power2.in' });
        }
    }

    // the one place phase changes turn into effects, for input and the clock alike
    function sync() {
        var s = round;
        if (last.phase === 'card' && (s.phase !== 'card' || s.idx !== last.idx || s.pack !== last.pack)) {
            var pk = s.packs[last.pack], r = pk.rows.indexOf(last.idx);
            if (r >= 0) fileCard(r, pk.right[r]); else passAnim(expired);
        }
        expired = false;
        if (s.phase !== last.phase || s.pack !== last.pack || s.idx !== last.idx) {
            if (s.phase === 'rip') startRip();
            else if (s.phase === 'card') showDeal();
            else if (s.phase === 'reveal' && last.phase !== 'reveal') startReveal();
            else if (s.phase === 'done') finish();
        }
        last = { phase: s.phase, pack: s.pack, idx: s.idx };
        GameEngine.state.score = s.score;
    }

    function newRound() {
        var seed = nextSeed != null ? nextSeed : (Math.random() * 4294967296) >>> 0;
        nextSeed = null;
        round = MODEL.createRound(seed);
        live = false; finished = false; skipTap = false; filing = -1; hover = -1; hoverPass = false; expired = false; revealOut = false;
        beatPos = 0; shown.v = 0; fade.v = 1; resultHint = '';
        last = { phase: null, pack: -1, idx: -1 };
        GameEngine.state.score = 0;
        rm = GameEngine.prefersReducedMotion();
        if (layer) {
            layer.classList.remove('on');
            gsap.killTweensOf([el.card, el.pack, el.pfront, el.ptear, el.panel, el.plus, shown, fade, packN, rowEls, stackEls]);
            gsap.set([el.card, el.pack, el.panel, el.plus].concat(stackEls), { autoAlpha: 0, clearProps: 'transform' });
            gsap.set(rowEls, { autoAlpha: 1 });
        }
    }

    /* ============================================================
       INPUT: tap a row or PASS, swipe up passes; keys 1-5 place, Space or Up passes. Hover and press are feedback only.
       ============================================================ */
    var ROWS_Y = 428, ROW_H = 56, PASS = { x0: 290, x1: 392, y0: 372, y1: 420 };
    function canInput() { return live && !finished && round && !round.ended && !GameEngine.state.paused && !GameEngine.state.gameOver; }
    function hitRow(x, y) { if (x < 16 || x > W - 16 || y < ROWS_Y) return -1; var r = Math.floor((y - ROWS_Y) / ROW_H); return r < T.ROWS ? r : -1; }
    function hitPass(x, y) { return x >= PASS.x0 && x <= PASS.x1 && y >= PASS.y0 && y <= PASS.y1; }

    function act(fn) { if (!canInput()) return false; var ok = fn(); if (ok) sync(); return ok; }
    function doPlace(r) {
        return act(function () {
            var res = MODEL.place(round, r);
            if (!res.ok && res.reason === 'filled' && round.phase === 'card') {
                if (rm) gsap.fromTo(rowEls[r], { autoAlpha: 0.4 }, { autoAlpha: 1, duration: 0.3 });     // taken: a blink, no travel
                else gsap.fromTo(rowEls[r], { x: 0 }, { keyframes: { x: [0, -5, 5, -3, 0] }, duration: 0.25, ease: 'none', clearProps: 'x' });
            }
            return res.ok;
        });
    }
    function doPass() { return act(function () { return MODEL.pass(round).ok; }); }

    function onTap(x, y) {
        if (skipTap) { skipTap = false; return; }    // the engine's synthetic centre tap after Space/Enter
        if (!round || round.phase !== 'card') return;
        if (hitPass(x, y)) { doPass(); return; }
        var r = hitRow(x, y);
        if (r >= 0) doPlace(r);
    }
    function onKey(key) {
        if (key === ' ' || key === 'Enter') { skipTap = true; if (key === ' ' && round && round.phase === 'card') doPass(); return; }
        if (key === 'ArrowUp') { if (round && round.phase === 'card') doPass(); return; }
        var n = parseInt(key, 10);
        if (n >= 1 && n <= 5 && round && round.phase === 'card') doPlace(n - 1);
    }
    function logical(e) {
        var rc = GameEngine.canvas.getBoundingClientRect();
        return { x: (e.clientX - rc.left) * W / rc.width, y: (e.clientY - rc.top) * H / rc.height };
    }
    function press(node) {
        if (node === el.pass) { el.pass._press = true; setTimeout(function () { el.pass._press = false; }, 140); return; }
        node.classList.add('press'); setTimeout(function () { node.classList.remove('press'); }, 160);
    }
    function setupInput() {
        GameEngine.setupInput({
            onTap: onTap, onKey: onKey,
            onSwipeUp: function () { if (round && round.phase === 'card') doPass(); }
        });
        var cv = GameEngine.canvas;
        if (cv._t5) return;
        cv._t5 = true;
        cv.addEventListener('pointerdown', function (e) {
            if (!canInput() || round.phase !== 'card') return;
            var p = logical(e), r = hitRow(p.x, p.y);
            if (hitPass(p.x, p.y)) press(el.pass); else if (r >= 0 && round.packs[round.pack].rows[r] < 0) press(rowEls[r]);
        });
        cv.addEventListener('pointermove', function (e) {
            if (e.pointerType !== 'mouse') return;
            var p = logical(e); hover = hitRow(p.x, p.y); hoverPass = hitPass(p.x, p.y);
            cv.style.cursor = canInput() && round.phase === 'card' && (hoverPass || (hover >= 0 && round.packs[round.pack].rows[hover] < 0)) ? 'pointer' : '';
        });
        cv.addEventListener('pointerleave', function () { hover = -1; hoverPass = false; cv.style.cursor = ''; });
    }
    function unlockOnce() {
        if (window.PPAudio) window.PPAudio.unlock();
        document.removeEventListener('pointerdown', unlockOnce, true);
        document.removeEventListener('keydown', unlockOnce, true);
    }
    document.addEventListener('pointerdown', unlockOnce, true);
    document.addEventListener('keydown', unlockOnce, true);

    /* ============================================================
       LOOP
       ============================================================ */
    function finish() {
        if (finished) return;
        finished = true; live = false;
        GameEngine.state.score = round.score;
        sfx('whistle');
        GameEngine.endGame();
    }

    function onUpdate(dt) {
        skipTap = false;
        if (!round) return;
        beatPos += dt / (round.phase === 'card' ? MODEL.beatS(round) : 0.6);
        if (live && !round.ended) {
            var evs = MODEL.step(round, dt);
            for (var i = 0; i < evs.length; i++) {
                if (evs[i].type === 'beat') sfx('tick');
                if (evs[i].type === 'expire') expired = true;
            }
            if (evs.length) sync();
            if (round.phase === 'reveal' && !revealOut && round.t >= T.REVEAL_S - 0.4) endReveal();
        }
        GameEngine.state.score = round.score;
    }

    function view() {
        var n = Math.floor(beatPos);
        return { key: round ? MODEL.PACKS[round.pack].key : 'lilac', beatN: n, beatFrac: beatPos - n, rm: rm, now: performance.now(), fade: fade.v };
    }
    function onDraw(ctx) {
        if (!round) return;
        Top5Art.draw(ctx, view());
        if (layer) renderFrame();
    }

    /* ---- page-local overrides: this page only, the engine file is untouched ---- */
    // ponytail: the HUD lives in the DOM layer, so the engine's canvas HUD is switched off on this page; an engine theme hook is the ceiling
    GameEngine.renderHUD = function () { };

    var DISPLAY_FONT = '"Archivo", "Arial Black", Arial, sans-serif';
    // ponytail: countdown restyled by replacing the method on this page's engine object (Gate Change pattern); an engine theme hook is the ceiling
    GameEngine.renderCountdown = function (count, callback) {
        var ctx = this.ctx, canvas = this.canvas, w = this._logicalWidth, h = this._logicalHeight;
        var steps = COUNTDOWN_STEPS, stepIndex = 0, stepMs = this.COUNTDOWN_STEP_MS, stepStart = 0, handedOver = false;
        function done() { if (handedOver) return; handedOver = true; callback(); }
        if (!ctx) { done(); return; }
        if (round) Top5Art.draw(ctx, view());
        var snap = null;
        try { snap = ctx.getImageData(0, 0, canvas.width, canvas.height); } catch (_) { }
        function tick(now) {
            if (handedOver) return;
            if (!stepStart) stepStart = now;
            var progress = Math.min((now - stepStart) / stepMs, 1);
            var alpha = Math.min(progress * 4, 1) * (progress < 0.75 ? 1 : (1 - progress) / 0.25);
            var k = 1 - Math.pow(1 - Math.min(progress * 2.5, 1), 4);                   // ease-out, settles in the first 40%
            if (snap) ctx.putImageData(snap, 0, 0);
            ctx.save();
            ctx.globalAlpha = 0.55; ctx.fillStyle = '#1C1C1C'; ctx.fillRect(0, 0, w, h);
            ctx.globalAlpha = Math.max(0, alpha);
            ctx.translate(w / 2, h / 2 + (rm ? 0 : 18 * (1 - k)));
            if (!rm) ctx.scale(0.92 + 0.08 * k, 0.92 + 0.08 * k);
            ctx.font = '900 112px ' + DISPLAY_FONT;
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillStyle = '#968EF1'; ctx.fillText(steps[stepIndex], 0, 0);
            ctx.restore();
            if (progress >= 1) { stepIndex++; stepStart = 0; }
            if (stepIndex >= steps.length) { done(); return; }
            requestAnimationFrame(tick);
        }
        requestAnimationFrame(tick);
    };

    // ponytail: pause overlay restyled the same way (the DOM layer hides itself while paused); an engine theme hook is the ceiling
    GameEngine.renderPauseOverlay = function () {
        var ctx = this.ctx;
        if (!ctx) return;
        var w = this._logicalWidth, h = this._logicalHeight;
        ctx.save();
        ctx.globalAlpha = 0.8; ctx.fillStyle = '#1C1C1C'; ctx.fillRect(0, 0, w, h);
        ctx.globalAlpha = 1; ctx.fillStyle = '#FFFFFF'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = '900 36px ' + DISPLAY_FONT; ctx.fillText(PAUSED_LABEL, w / 2, h / 2 - 30);
        ctx.fillStyle = '#B3B3B3'; ctx.font = '450 14px ' + DISPLAY_FONT;
        ctx.fillText('Press Esc to resume', w / 2, h / 2 + 20);
        ctx.restore();
    };

    // ponytail: the recap replaces the engine card's title and score, keeping its best, attempts and buttons; an engine results hook is the ceiling
    var engineGameOver = GameEngine.renderGameOver;
    GameEngine.renderGameOver = function (data) {
        engineGameOver.call(this, data);
        var ov = this._overlayEl;
        if (!ov || !ov.firstChild || !round) return;
        if (layer) layer.classList.remove('on');
        var kids = Array.prototype.slice.call(ov.children);
        gsap.killTweensOf(kids);
        gsap.set(kids, { clearProps: 'opacity,transform' });
        for (var k = 0; k < 3 && ov.firstChild; k++) ov.removeChild(ov.firstChild);    // title, SCORE label, engine count-up
        ov.insertBefore(buildRecap(data.score || 0), ov.firstChild);
    };

    function buildRecap(score) {
        var s = round, R = COPY.recap, band = COPY.ranks[0], right = 0;
        COPY.ranks.forEach(function (b) { if (score >= b.min) band = b; });
        s.packs.forEach(function (pk) { right += MODEL.rightCount(pk); });
        var box = document.createElement('div'); box.className = 't5-recap';
        function line(cls, text) { var d = document.createElement('div'); d.className = cls; d.textContent = text; box.appendChild(d); return d; }
        var eb = line('eyebrow', R.eyebrow), hero = line('hero', '0'), of = line('of', fill(R.of, { n: right }));
        var rank = line('rank', band.title), bl = line('line', band.line);
        var packs = document.createElement('div'); packs.className = 'packs';
        s.packs.forEach(function (pk, i) {
            var p = MODEL.PACKS[i], d = document.createElement('div'); d.className = 'pk k-' + p.key;
            var h = document.createElement('div'); h.className = 'h';
            h.innerHTML = '<span></span><span></span>'; h.children[0].textContent = p.title; h.children[1].textContent = fmt(pk.points);
            var ol = document.createElement('ol');
            pk.rows.forEach(function (ci, r) {
                var li = document.createElement('li'); li.innerHTML = '<span class="m"></span><span class="n"></span>';
                if (ci >= 0) {
                    li.children[0].textContent = (pk.right[r] ? '' : '× ') + pk.cards[ci].label;
                    li.children[1].textContent = pk.cards[ci].name;
                    if (!pk.right[r]) li.className = 'no';
                } else { li.className = 'empty'; li.children[1].textContent = COPY.rows.empty; }
                ol.appendChild(li);
            });
            d.appendChild(h); d.appendChild(ol); packs.appendChild(d);
        });
        box.appendChild(packs);

        // the payoff, seen once per attempt: the total counts up, the rank lands as it settles, then the year in packs
        var counter = { v: 0 }, y = rm ? 0 : 14;
        gsap.to(counter, { v: score, duration: 1.4, delay: 0.3, ease: OUT, onUpdate: function () { hero.textContent = fmt(counter.v); } });
        gsap.from([eb, hero, of], { autoAlpha: 0, y: y, duration: 0.45, ease: OUT, stagger: 0.06, delay: 0.05 });
        var chars = [rank];
        if (window.SplitText && !rm) { try { chars = window.SplitText.create(rank, { type: 'words,chars' }).chars; } catch (_) { } }
        gsap.from(chars, { autoAlpha: 0, y: rm ? 0 : 18, duration: 0.4, ease: OUT, stagger: 0.025, delay: 1.2 });
        gsap.from(bl, { autoAlpha: 0, y: y, duration: 0.4, ease: OUT, delay: 1.45 });
        var blocks = Array.prototype.slice.call(packs.children);
        gsap.from(blocks, { autoAlpha: 0, y: rm ? 0 : 20, duration: 0.5, ease: OUT, stagger: 0.1, delay: 1.6 });
        blocks.forEach(function (b, i) {
            gsap.from(b.querySelectorAll('li'), { autoAlpha: 0, x: rm ? 0 : -8, duration: 0.3, ease: OUT, stagger: 0.04, delay: 1.75 + i * 0.1 });
        });
        return box;
    }

    /* ============================================================
       INIT
       ============================================================ */
    function init() {
        if (document.fonts && document.fonts.load) ['900 16px Archivo', '450 14px Archivo'].forEach(function (f) { document.fonts.load(f).catch(function () { }); });
        GameEngine.initCanvas('game-container', { width: W, height: H, maxWidth: 640 });
        buildLayer();
        GameEngine.startGame(GAME_ID, {
            instructions: COPY.instructions,
            onUpdate: onUpdate,
            onDraw: onDraw,
            onGameOver: function () { live = false; },
            onReset: function () { live = false; finished = true; },
            onInit: function () { newRound(); setupInput(); },
            onCountdownComplete: function () { live = true; syncLayer(); layer.classList.add('on'); sync(); }
        });
    }

    // test hooks for the bots and gates (live model state; actions go through the same gate as input)
    NS.state = function () { return round; };
    NS.place = doPlace;
    NS.pass = doPass;
    NS.tap = onTap;
    NS.seed = function (n) { nextSeed = n >>> 0; if (round && !live && !finished) newRound(); };
    NS.COPY = COPY;
    NS.displayStrings = displayStrings;
    NS.view = function () { return { live: live, rm: rm, phase: round && round.phase }; };
    NS.slots = function () {
        var rows = [];
        for (var r = 0; r < T.ROWS; r++) rows.push({ x: 16, y: ROWS_Y + r * ROW_H, w: W - 32, h: ROW_H });
        return { rows: rows, pass: PASS };
    };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
