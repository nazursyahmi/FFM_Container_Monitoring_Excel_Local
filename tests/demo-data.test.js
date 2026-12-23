const test = require('node:test');
const assert = require('node:assert/strict');
const { engine, random, read } = require('./helpers');
const c = engine(), E = c.FFMDemoEngine, Core = c.FFMCore;
const normalize = source => Core.normalize(source, Object.fromEntries(source.headers.map(k => [k, k])));

test('200 seeds at midnight, morning, afternoon and late night pass chronology, key and capacity checks', () => {
    for (let seed = 1; seed <= 200; seed++) for (const minute of [0, 480, 960, 1439]) {
        const rng = random(seed), at = E.stamp('2026-12-23', minute);
        let scenario = E.createScenario(rng, '2026-12-23', at);
        assert.equal(scenario.jobs.length, 192);
        assert.equal(scenario.source.rows.length, 180);
        assert.equal(new Set(scenario.jobs.map(j => j.id)).size, 192);
        assert.equal(new Set(scenario.source.rows.map(r => r['BL Number'] + '|' + r['Container Number'])).size, 180);
        assert.equal(normalize(scenario.source).valid.length, 180);
        for (let tick = 0; tick < 3; tick++) scenario = E.advanceScenario(scenario, rng, new Set(), at);
        assert.equal(normalize(scenario.source).quarantined.length, 0);
    }
});

test('refresh preserves identities, previous objects, protected records and bounds replacements', () => {
    const scenario = E.createScenario(random(17)), original = JSON.stringify(scenario);
    const protectedIds = new Set(scenario.jobs.slice(0, 20).map(j => j.id));
    const next = E.advanceScenario(scenario, random(18), protectedIds);
    assert.equal(JSON.stringify(scenario), original);
    assert.equal(next.changed, 54);
    assert.deepEqual(Array.from(next.jobs, j => j.id), Array.from(scenario.jobs, j => j.id));
    for (let i = 0; i < 20; i++) assert.equal(JSON.stringify(next.jobs[i]), JSON.stringify(scenario.jobs[i]));
    assert.equal(E.advanceScenario(scenario, random(19), new Set(scenario.jobs.map(j => j.id))).changed, 0);
});

test('reference-style high/low refresh changes delivery KPIs through records rather than random totals', () => {
    const scenario = E.createScenario(() => .35);
    const next = E.advanceScenario(scenario, () => .8);
    const before = Core.metrics(normalize(scenario.source).valid, scenario.asOf);
    const after = Core.metrics(normalize(next.source).valid, next.asOf);
    assert.ok(Math.abs(before.rate - after.rate) >= 10);
    assert.equal(after.rate, after.delivered / after.total * 100);
});

test('Malaysia midnight advances the assessment date without changing BL arrival cohorts', () => {
    const initial = E.createScenario(random(7), '2026-12-23', E.stamp('2026-12-23', 1439));
    const next = E.advanceScenario(initial, random(8), new Set(), E.stamp('2026-12-24', 5));
    assert.equal(next.asOf, '2026-12-24');
    for (const row of next.source.rows) {
        const before = initial.source.rows.find(r => r['Container Number'] === row['Container Number']);
        assert.equal(row['Arrival Date'], before['Arrival Date']);
        for (const key of ['Delivery Date', 'RFC Date', 'Return Date']) assert.ok(!row[key] || row[key] <= next.asOf);
    }
});

test('source dates, quantities and financial values come from the same warehouse records', () => {
    const scenario = E.createScenario(random(9));
    for (const job of scenario.jobs.filter(j => j.type.includes('ft'))) {
        const row = scenario.source.rows.find(r => r['Container Number'] === job.vehicle);
        const event = s => job.events.find(e => e.s === s)?.t;
        assert.equal(row['Delivery Date'], event('Gate Check-In') ? E.date(event('Gate Check-In')) : null);
        assert.equal(row['Return Date'], event('Empty Returned') ? E.date(event('Empty Returned')) : null);
        assert.ok(job.woDamage <= job.woReceived && job.woReceived <= job.woQty);
        for (const risk of E.riskRows(job, scenario.at)) {
            if (risk.cost !== null) assert.equal(risk.cost, Math.max(0, -risk.remaining) * job.demoRates[risk.k]);
            const assessed = Core.exposure(row, risk.k.toUpperCase(), scenario.asOf, { flatTariff: true, assumeOpen: true });
            if (risk.valid) assert.equal(assessed.charge, risk.cost);
            if (job.actualDD?.[risk.k] !== null && job.actualDD?.[risk.k] !== undefined) assert.equal(job.actualDD[risk.k], risk.cost);
        }
    }
    const result = normalize(scenario.source), m = Core.metrics(result.valid, scenario.asOf);
    assert.equal(m.total, 180);
    assert.equal(m.delivered, result.valid.filter(r => r['Delivery Status'] === 'Delivered').length);
    assert.equal(m.rate, m.delivered / m.total * 100);
});

test('generated plans have compatible bays and no bay, worker or forklift oversubscription', () => {
    for (let seed = 1; seed <= 30; seed++) {
        const s = E.createScenario(random(seed));
        const dates = new Set(s.jobs.filter(j => j.plan).map(j => j.plan.date));
        for (const date of dates) for (let t = 0; t < 8; t += .5) {
            const active = s.jobs.filter(j => j.plan?.date === date && j.plan.t < t + .5 && j.plan.t + j.plan.h > t);
            assert.equal(new Set(active.map(j => j.plan.b)).size, active.length);
            assert.ok(active.length <= s.res.forks);
            assert.ok(active.reduce((n, j) => n + j.demoWorkers, 0) <= s.res.staff);
            assert.ok(active.every(j => j.plan.b >= 1 && j.plan.b <= (j.type === 'Curtain' ? 8 : 6)));
        }
    }
});

test('public CSV is fictional, correctly shaped, valid and exportable without formula evaluation', async () => {
    const source = Core.parseCSV(read('data/demo_shipments.csv'));
    assert.equal(source.rows.length, 180);
    assert.equal(normalize(source).quarantined.length, 0);
    for (const r of source.rows) for (const k of ['Container Number', 'BL Number', 'Supplier', 'Items', 'Forwarding Agent', 'Delivery Location']) assert.ok(r[k].startsWith('DEMO'), k);
    const roundtrip = Core.parseCSV(Core.toCSV(source.rows, source.headers));
    assert.equal(roundtrip.rows.length, 180);
    const workbook = c.FFMWorkbook.write(source.rows, source.headers);
    const entries = await c.FFMWorkbook.unzip(workbook);
    assert.ok(entries.has('xl/worksheets/sheet1.xml'));
    const opened = await c.FFMWorkbook.open(workbook);
    const imported = c.FFMWorkbook.readSheet(opened, 0);
    assert.equal(imported.rows.length, 180);
    assert.equal(normalize(imported).valid.length, 180);
    assert.equal(imported.rows[0]['Container Number'], source.rows[0]['Container Number']);
    assert.ok(Core.toCSV([{ value: '=1+1' }]).includes("'=1+1"));
});

test('standard compressed XLSX imports through the existing ZIP and XML reader', async () => {
    const { execFileSync } = require('node:child_process');
    const source = E.createScenario(random(99)).source;
    const raw = c.FFMWorkbook.write(source.rows, source.headers);
    const script = 'import sys,io,zipfile\na=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read()))\nout=io.BytesIO()\nwith zipfile.ZipFile(out,"w",zipfile.ZIP_DEFLATED) as b:\n for n in a.namelist(): b.writestr(n,a.read(n))\nsys.stdout.buffer.write(out.getvalue())';
    const zipped = execFileSync('python', ['-B', '-c', script], { input: Buffer.from(raw) });
    const workbook = await c.FFMWorkbook.open(zipped);
    assert.equal(normalize(c.FFMWorkbook.readSheet(workbook, 0)).valid.length, 180);
    const broken = Uint8Array.from(raw); broken[100] ^= 255;
    await assert.rejects(c.FFMWorkbook.open(broken));
});
