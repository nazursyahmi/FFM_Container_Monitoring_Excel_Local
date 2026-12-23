const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { application, read, ROOT } = require('./helpers');
const operational = () => ({ jobs: [{ id: 'REAL-TEST-1', vehicle: 'TEST-OPERATIONAL-1', brand: 'TEST USER BRAND',
    type: '40ft', bl: 'TEST-OP-BL', po: 'TEST-OP-PO', eta: '2026-12-20', pallets: 10, status: 'In Transit',
    slot: 0, bay: 0, selected: false, plan: null, events: [{ s: 'In Transit', t: Date.parse('2026-12-22T08:00:00+08:00') }] }],
    res: { staff: 12, drivers: 6, forks: 6, empty: 300, storage: 500, hours: 8 } });

test('all seven pages and six shipment tabs render from the shared scenario without non-finite indicators', () => {
    const app = application(), { context: c } = app;
    assert.equal(c.WPOS.records().length, 192);
    assert.equal(c.__test.state.rows.length, 180);
    for (const page of c.WPOS.ids) {
        app.navigate(page);
        const html = page === 'container-monitoring' ? app.node('page-content').innerHTML : app.node('wpos-view').innerHTML;
        assert.ok(html.length > 100, page);
        assert.ok(!/NaN|undefined|Infinity/.test(html), page);
    }
    app.navigate('container-monitoring');
    for (const tab of ['', 'overview', 'dem', 'agent', 'lead', 'explorer']) {
        c.WPOS.legacy(tab);
        assert.ok(app.node('page-content').innerHTML.length > 100, tab);
        assert.ok(!/NaN|undefined|Infinity/.test(app.node('page-content').innerHTML), tab);
    }
    const jobs = c.WPOS.records().filter(j => j.type.includes('ft'));
    for (const row of c.__test.state.rows) assert.ok(jobs.some(j => j.vehicle === row['Container Number'] && j.bl === row['BL Number']));
});

test('pause/resume and every interval option control the active refresh timer', async () => {
    const app = application(), { context: c } = app;
    assert.equal(c.__test.getInterval(), 1000);
    await app.node('demo-refresh-toggle').fire('click');
    assert.equal(c.__test.getPaused(), true);
    const original = JSON.stringify(c.WPOS.records());
    app.idle(); assert.equal(c.__test.refreshDemo(), false);
    assert.equal(JSON.stringify(c.WPOS.records()), original);
    await app.node('demo-refresh-toggle').fire('click');
    for (const seconds of [1, 5, 10, 30]) {
        app.node('demo-refresh-interval').value = String(seconds);
        await app.node('demo-refresh-interval').fire('change');
        assert.equal(c.__test.getInterval(), seconds * 1000);
        assert.ok(app.node('freshness').innerHTML.includes(`every ${seconds}s`));
        assert.equal([...app.intervals.values()].filter(i => i.milliseconds === seconds * 1000).length, 1);
    }
    app.idle(); assert.equal(c.__test.refreshDemo(), true);
});

test('hidden tabs, dialogs, entry fields, open details, recent interaction and planning pause refresh', async () => {
    const app = application(), t = app.context.__test;
    app.idle(); app.document.hidden = true; assert.equal(t.refreshDemo(), false); app.document.hidden = false;
    for (const id of ['import-dialog', 'settings-dialog', 'detail-dialog', 'rules-dialog', 'wpos-modal']) {
        app.node(id).open = true; assert.equal(t.refreshDemo(), false); app.node(id).open = false;
    }
    for (const tagName of ['INPUT', 'SELECT', 'TEXTAREA']) { app.document.activeElement = { tagName }; assert.equal(t.refreshDemo(), false); }
    app.idle(); app.document.detailsOpen = true; assert.equal(t.refreshDemo(), false); app.document.detailsOpen = false;
    await app.dispatch('pointerdown', {}); app.idle(); assert.equal(t.refreshDemo(), false);
    await app.dispatch('pointerup', {}); assert.equal(t.refreshDemo(), false);
    app.idle(); app.navigate('inbound-planning'); assert.equal(t.refreshDemo(), false);
    app.navigate('executive-dashboard'); app.idle(); assert.equal(t.refreshDemo(), true);
});

test('automatic refresh preserves searches, rules, manually changed demo records and selected planning jobs', () => {
    const app = application(), { context: c } = app;
    c.__test.state.focusBL = 'SEARCH-RETAINED'; c.__test.state.rules.DEM.freeDays = 7;
    const job = c.WPOS.records().find(j => j.status === 'In Transit');
    app.run(`change('${job.id}','Outside Gate')`);
    const saved = JSON.stringify(c.WPOS.records().find(j => j.id === job.id));
    assert.equal(c.WPOS.records().find(j => j.id === job.id).demoTouched, true);
    app.idle(); assert.equal(c.__test.refreshDemo(), true);
    assert.equal(JSON.stringify(c.WPOS.records().find(j => j.id === job.id)), saved);
    assert.equal(c.__test.state.focusBL, 'SEARCH-RETAINED'); assert.equal(c.__test.state.rules.DEM.freeDays, 7);
    app.run(`toggleInboundSelection('${job.id}',true)`); app.idle(); assert.equal(c.__test.refreshDemo(), false);
});

test('demo regeneration and editing do not write or change operational storage', () => {
    const stored = operational(), app = application(stored), { context: c } = app;
    const before = app.storage.get('wposProposalV1');
    app.run('setDailyResource("staff",20)');
    c.__test.randomizeDemo(); app.idle(); c.__test.refreshDemo();
    assert.equal(app.storage.get('wposProposalV1'), before); assert.equal(app.writes.length, 0);
    c.WPOS.setDemo(false); assert.equal(c.WPOS.records().length, 1);
    assert.equal(JSON.stringify(c.WPOS.records()[0]), JSON.stringify(stored.jobs[0]));
    c.WPOS.setDemo(true); assert.equal(c.WPOS.records().length, 192);
});

test('recognizable legacy seeds are isolated without deleting the original stored records', () => {
    const stored = operational(); stored.jobs.push({ ...stored.jobs[0], id: 'D1001', vehicle: 'DEMO1001' });
    const app = application(stored), before = app.storage.get('wposProposalV1');
    app.context.WPOS.setDemo(false);
    assert.equal(app.context.WPOS.records().length, 1);
    assert.equal(app.storage.get('wposProposalV1'), before);
    app.run('save()');
    assert.equal(JSON.parse(app.storage.get('wposProposalV1')).legacyDemoArchive.length, 1);
});

test('operational updates from another tab are retained while viewing the demo', () => {
    const app = application(operational()), before = JSON.stringify(app.context.WPOS.records());
    const incoming = operational(); incoming.jobs[0].status = 'Outside Gate';
    app.fireWindow('storage', { key: 'wposProposalV1', newValue: JSON.stringify(incoming) });
    assert.equal(JSON.stringify(app.context.WPOS.records()), before);
    app.context.WPOS.setDemo(false);
    assert.equal(app.context.WPOS.records()[0].status, 'Outside Gate');
});

test('operational movements persist; demo generation and switching retain them and imported source rows', () => {
    const app = application(operational()), { context: c } = app;
    const source = c.FFMCore.parseCSV('Container Number,BL Number,Delivery Status,Arrival Date\nTEST-IMPORT,TEST-BL,Pending,2026-12-20');
    const result = c.FFMCore.normalize(source, Object.fromEntries(source.headers.map(k => [k, k])));
    app.node('import-dialog').open = true;
    c.__test.activate(source, result, false, 'test.csv'); app.node('import-dialog').open = false;
    assert.equal(c.WPOS.isDemo(), false);
    app.run('change("REAL-TEST-1","Outside Gate")');
    assert.equal(JSON.parse(app.storage.get('wposProposalV1')).jobs[0].status, 'Outside Gate');
    c.__test.randomizeDemo(); c.WPOS.setDemo(false);
    assert.equal(c.WPOS.records()[0].status, 'Outside Gate');
    assert.equal(c.__test.state.source.rows[0]['Container Number'], 'TEST-IMPORT');
    app.idle(); assert.equal(c.__test.refreshDemo(), false);
});

test('operational receiving, scheduling, work-order release, cancellation and movements retain guards', () => {
    const app = application(operational()), { context: c } = app;
    c.WPOS.setDemo(false); app.navigate('inbound-planning');
    app.run('toggleInboundSelection("REAL-TEST-1",true);setInboundBay("REAL-TEST-1",6);schedule()');
    assert.ok(app.run('plan.length') > 0);
    app.run('confirmPlan()');
    const job = c.WPOS.records()[0]; assert.ok(job.plan); assert.equal(job.plan.confirmedBy, 'Test Operator');
    app.run('cancelWO("REAL-TEST-1")'); assert.equal(job.plan, undefined);
    app.run('change("REAL-TEST-1","Outside Gate");change("REAL-TEST-1","Gate Check-In");change("REAL-TEST-1","Yard Loaded");change("REAL-TEST-1","At Bay");change("REAL-TEST-1","Unloading");change("REAL-TEST-1","RFC at Bay");change("REAL-TEST-1","Gate Out");change("REAL-TEST-1","Empty Returned")');
    assert.equal(job.status, 'Empty Returned'); assert.equal(app.alerts.length, 0);
});

test('CSV import reading and matching-record exports remain available', async () => {
    const app = application(), csv = read('data/demo_shipments.csv');
    const bytes = new TextEncoder().encode(csv);
    await app.context.__test.readFile({ name: 'synthetic.csv', size: bytes.length, arrayBuffer: async () => bytes.buffer });
    assert.equal(app.context.__test.getImport().rows.length, 180);
    app.navigate('container-monitoring'); app.context.WPOS.legacy('explorer');
    const cache = app.context.__test.state.tableCache['explorer-register']; assert.equal(cache.rows.length, 180);
    await app.context.__test.exportTable('explorer-register', 'csv');
    await app.context.__test.exportTable('explorer-register', 'xlsx');
});

test('manual registration, receiving validation and actual charge entry retain their operational behaviour', () => {
    const app = application(), { context: c } = app;
    c.WPOS.setDemo(false); app.navigate('data-entry'); app.run('register()');
    app.node('reg').data = { brand: 'TEST USER BRAND', type: '40ft', vehicle: 'TEST-REGISTERED', plate: 'TEST-PLATE',
        po: 'TEST-PO', bl: 'TEST-BL', eta: '2026-12-23', det: '2027-01-02', pallets: '12' };
    app.node('reg').onsubmit({ target: app.node('reg'), preventDefault() {} });
    const job = c.WPOS.records()[0]; assert.equal(job.status, 'At Port'); assert.equal(job.provenance, 'manual');
    app.node('wo-form').elements = { qty: { value: '100' }, received: { value: '90' }, damage: { value: '2' }, reason: { value: 'TEST damage reason' } };
    app.run(`woUpdate('${job.id}')`);
    assert.equal(job.woReceived, 90); assert.equal(job.woDamage, 2);
    app.node('wo-form').elements.received.value = '110'; app.run(`woUpdate('${job.id}')`);
    assert.equal(job.woReceived, 90); assert.ok(app.alerts.at(-1).includes('Received cannot exceed'));
    app.node('dd-form').data = { id: job.id, dem: '100', det: '80', combined: '', date: '2026-12-23', ref: 'TEST-INVOICE', demReason: 'Documentation delay', detReason: 'Late empty collection' };
    app.run('ddSave()'); assert.equal(job.actualDD.dem, 100); assert.equal(job.actualDD.det, 80);
    app.node('dd-form').data.combined = '200'; app.run('ddSave()');
    assert.equal(job.actualDD.combined, null); assert.ok(app.alerts.at(-1).includes('combined or separate'));
    c.__test.randomizeDemo(); c.WPOS.setDemo(false);
    assert.equal(c.WPOS.records()[0].actualDD.dem, 100);
    assert.equal(JSON.parse(app.storage.get('wposProposalV1')).jobs[0].woReceived, 90);
});

test('static entrypoint retains seven routes and uses existing local scripts and styles', () => {
    const html = read('index.html');
    for (const match of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
        const ref = match[1]; if (ref.startsWith('#')) continue;
        assert.ok(!/^(?:https?:)?\/\//.test(ref)); assert.ok(fs.existsSync(path.join(ROOT, ref.split('?')[0])), ref);
    }
    for (const seconds of [1, 5, 10, 30]) assert.ok(html.includes(`value="${seconds}"`));
    assert.equal(application().context.WPOS.ids.length, 7);
});
