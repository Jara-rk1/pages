/**
 * Top 5 Draft: the canvas art only (no rules, no DOM). Edge contour arcs from the top and bottom edges in the pack's
 * key colour, stepping outward on the beat, under film grain. Everything with text lives in the DOM layer (game.js).
 *
 * The field is the comp's field() (records/2026-12-08-wrapped-comps/comps.html): colour by distance from an edge
 * source through the pack's ramp, banded alpha. Geometry and colour are cached per pack; a frame only recomputes the
 * band alpha (one cos per cell) on a 100 x 190 grid, drawn up to 400 x 760 through a 3 px blur. Between packs the field dips to dark and back
 * (view.fade), so the key change never cuts.
 *
 * PALETTE: [PLACEHOLDER: 2026 Wrapped study values until the December issue is designed (plan D9)]; the newsletter is
 * not KPMG branded, so brand_validator flags these hexes and that is expected.
 */
(function () {
    'use strict';

    var W = 400, H = 760, GW = 100, GH = 190, SC = 4;
    var GROUND = [28, 28, 28];
    var KEYS = {
        lilac: { key: '#968EF1', ramp: ['#2B234B', '#5138C7', '#6A82DF', '#6BA584', '#568320', '#6F9B41', '#BDEFE8', '#E3C976'], range: [0.1, 0.8] },
        coral: { key: '#EB7D81', ramp: ['#4F262A', '#A03936', '#B76038', '#849B3D', '#3AD457', '#2EAF9B', '#4891EE', '#A9FFFA'], range: [0.05, 0.33] },
        lime: { key: '#C9F56C', ramp: ['#2C4423', '#4E792A', '#856A3D', '#C34D5F', '#A85597', '#7E69F0', '#A1BCF8', '#B5E4FB'], range: [0.6, 1] }
    };
    var ARC = { top: 170, bottom: 80, period: 40, sx: 2.2 };

    function hex(h) { return [1, 3, 5].map(function (i) { return parseInt(h.slice(i, i + 2), 16); }); }
    function clamp(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }
    function smooth(a, b, x) { var t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); }
    function rampColor(stops, t) {
        var p = clamp(t) * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(p)), f = p - i, a = stops[i], b = stops[i + 1];
        return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
    }

    var grid = null, gridKey = null, off = null, offCtx = null, img = null;

    // per cell: distance r from the nearer-banded source, its reach R, and the ramp colour for that distance
    function buildGrid(keyName) {
        var k = KEYS[keyName], stops = k.ramp.map(hex), lo = k.range[0], hi = k.range[1], n = GW * GH;
        var g = { r: new Float32Array(n), R: new Float32Array(n), base: new Float32Array(n), col: new Uint8ClampedArray(n * 3) };
        for (var j = 0; j < GH; j++) for (var i = 0; i < GW; i++) {
            var x = (i + 0.5) * SC, y = (j + 0.5) * SC, o = j * GW + i;
            var rt = Math.hypot((x - 200) / ARC.sx, y + 40), Rt = ARC.top + 40;
            var rb = Math.hypot((x - 200) / ARC.sx, y - (H + 40)), Rb = ARC.bottom + 40;
            var useTop = (1 - rt / Rt) >= (1 - rb / Rb);
            var r = useTop ? rt : rb, R = useTop ? Rt : Rb, base = clamp(1 - r / R);
            g.r[o] = r; g.R[o] = R; g.base[o] = base;
            var c = rampColor(stops, lo + (hi - lo) * base);
            g.col[o * 3] = c[0]; g.col[o * 3 + 1] = c[1]; g.col[o * 3 + 2] = c[2];
        }
        return g;
    }

    function ensure(keyName) {
        if (!off) {
            off = document.createElement('canvas'); off.width = GW; off.height = GH;
            offCtx = off.getContext('2d'); img = offCtx.createImageData(GW, GH);
        }
        if (gridKey !== keyName) { grid = buildGrid(keyName); gridKey = keyName; }
    }

    // view: {key, beatN, beatFrac, rm, now, fade (0-1)}
    function drawField(ctx, v) {
        ensure(v.key);
        var g = grid, d = img.data, n = GW * GH, P = ARC.period;
        var e = 1 - Math.pow(1 - Math.min(1, v.beatFrac * 4), 3);           // the step lands in the first quarter beat
        var shift = v.rm ? 0 : (v.beatN + e) * P * 0.5;                    // full: bands step outward half a band per beat
        var bright = (v.rm ? 0.8 + 0.2 * (1 - e) : 1) * (v.fade == null ? 1 : v.fade);   // reduce: bands hold, brightness steps on the beat
        for (var o = 0; o < n; o++) {
            var base = g.base[o], q = o * 4;
            if (base <= 0) { d[q] = GROUND[0]; d[q + 1] = GROUND[1]; d[q + 2] = GROUND[2]; d[q + 3] = 255; continue; }
            var m = 0.5 + 0.5 * Math.cos(2 * Math.PI * (g.r[o] - shift) / P);
            var a = smooth(0, 0.22, base) * (0.45 + 0.55 * m) * bright, c = o * 3;
            d[q] = GROUND[0] + (g.col[c] - GROUND[0]) * a;
            d[q + 1] = GROUND[1] + (g.col[c + 1] - GROUND[1]) * a;
            d[q + 2] = GROUND[2] + (g.col[c + 2] - GROUND[2]) * a;
            d[q + 3] = 255;
        }
        offCtx.putImageData(img, 0, 0);
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        if ('filter' in ctx) ctx.filter = 'blur(3px)';
        ctx.drawImage(off, -8, -8, W + 16, H + 16);                          // overdraw so the blur has no dark rim
        ctx.restore();
    }

    // film grain: three frames, cycled at 12 fps (held on one frame in reduce), overlay blend
    var grain = null;
    function makeGrain() {
        grain = [];
        for (var f = 0; f < 3; f++) {
            var c = document.createElement('canvas'); c.width = 200; c.height = 350;
            var x = c.getContext('2d'), im = x.createImageData(200, 350), dd = im.data;
            for (var o = 0; o < dd.length; o += 4) { var val = 128 + (Math.random() - 0.5) * 120; dd[o] = dd[o + 1] = dd[o + 2] = val; dd[o + 3] = 255; }
            x.putImageData(im, 0, 0);
            grain.push(c);
        }
    }
    function drawGrain(ctx, v) {
        if (!grain) makeGrain();
        var f = v.rm ? 0 : Math.floor(v.now / (1000 / 12)) % grain.length;
        ctx.save();
        ctx.globalCompositeOperation = 'overlay'; ctx.globalAlpha = 0.22; ctx.imageSmoothingEnabled = false;
        ctx.drawImage(grain[f], 0, 0, W, H);
        ctx.restore();
    }

    function draw(ctx, v) {
        ctx.fillStyle = '#1C1C1C'; ctx.fillRect(0, 0, W, H);
        drawField(ctx, v);
        drawGrain(ctx, v);
    }

    window.Top5Art = { draw: draw, KEYS: KEYS, W: W, H: H };
})();
