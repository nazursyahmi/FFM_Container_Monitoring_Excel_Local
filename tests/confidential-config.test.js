const test = require('node:test');
const assert = require('node:assert/strict');
const { application, read } = require('./helpers');
const plain = value => JSON.parse(JSON.stringify(value));
const record = () => ({ id:'TEST-CONFIG', vehicle:'TEST-CONFIG-VEHICLE', brand:'DEMO Cedar Oil', type:'20ft',
    provenance:'manual', tariff:'demo-harbor', combinedDeadline:'2026-12-17', dem:'2026-12-10', det:'2026-12-17',
    portOut:'2026-12-15', eta:'2026-12-15', pallets:20, status:'In Transit', slot:0, bay:0, selected:false, plan:null,
    events:[{s:'In Transit',t:Date.parse('2026-12-15T08:00:00+08:00')}] });
const stored = job => ({jobs:[job],res:{staff:12,drivers:6,forks:6,empty:300,storage:500,hours:8}});

test('all 19 fictional brand labels are unique and generated brands retain consistent staffing profiles', () => {
    const app=application(), brands=Array.from(app.run('brands'));
    assert.equal(brands.length,19); assert.equal(new Set(brands).size,19);
    assert.ok(brands.every(name=>name.startsWith('DEMO ')));
    const generated=Array.from(app.context.FFMDemoEngine.brands);
    app.context.WPOS.setDemo(false);
    generated.forEach((brand,index)=>{
        assert.ok(brands.includes(brand));
        assert.equal(app.run(`staff(${JSON.stringify({brand,type:'40ft',pallets:20})})`),index===1?4:index===3?0:2);
    });
    assert.equal(app.run(`empty(${JSON.stringify({brand:'DEMO Quartz Bulk',type:'40ft',pallets:20})})`),0);
    assert.equal(app.run('priorityBrands()[0]'),'DEMO Cedar Oil');
});

test('all three synthetic carrier profiles have named demo labels and increasing tier schedules', () => {
    const app=application(); assert.deepEqual(Array.from(app.run('Object.keys(riskTariffs)')),['demo-harbor','demo-meadow','demo-summit']);
    assert.ok(Array.from(app.run('Object.values(tariffLabels)')).every(label=>label.startsWith('DEMO ')));
    assert.equal(app.run(`Object.values(riskTariffs).every(profile=>Object.values(profile).every(tiers=>
        tiers.at(-1)[0]===Infinity && tiers.every(([end,a,b],i)=>a>0&&b>=a&&(!i||(end>tiers[i-1][0]&&a>=tiers[i-1][1]&&b>=tiers[i-1][2])))))`),true);
});

test('synthetic tier charges retain cumulative calculation across boundaries and container sizes', () => {
    const app=application();
    for(const [profile,kind,size,days,expected] of [
        ['demo-harbor','combined','20ft',6,450],['demo-harbor','combined','40ft',6,790],
        ['demo-meadow','dem','20ft',11,630],['demo-meadow','det','20ft',10,510],
        ['demo-summit','det','20ft',12,800],['demo-harbor','combined','20ft',0,0]
    ]) assert.equal(app.run(`riskCost(riskTariffs[${JSON.stringify(profile)}][${JSON.stringify(kind)}],${JSON.stringify(size)},${days})`),expected);
    assert.equal(app.run("riskCost(undefined,'20ft',5)"),null);
});

test('combined, separate and detention-only modes retain deadline, closure and missing-rate handling', () => {
    const app=application(); app.context.WPOS.setDemo(false);
    const risk=job=>plain(app.run(`riskRows(${JSON.stringify(job)},Date.parse('2026-12-23T16:00:00+08:00'))`));
    let rows=risk(record()); assert.equal(rows.length,1); assert.equal(rows[0].k,'combined'); assert.equal(rows[0].cost,450); assert.equal(rows[0].next,95);
    rows=risk({...record(),tariff:'demo-meadow'});
    assert.equal(rows.find(row=>row.k==='dem').cost,180); assert.equal(rows.find(row=>row.k==='dem').next,null);
    assert.equal(rows.find(row=>row.k==='det').cost,210);
    rows=risk({...record(),tariff:'demo-summit'}); assert.equal(rows.find(row=>row.k==='dem').cost,null); assert.equal(rows.find(row=>row.k==='det').cost,250);
    const returned={...record(),events:[...record().events,{s:'Empty Returned',t:Date.parse('2026-12-21T08:00:00+08:00')}],status:'Empty Returned'};
    rows=risk(returned); assert.equal(rows[0].cost,260); assert.equal(rows[0].next,null); assert.equal(rows[0].closed,true);
});

test('all seven pages and financial setup use the same fictional operational configuration', () => {
    const app=application(stored(record()));app.context.WPOS.setDemo(false);
    for(const page of app.context.WPOS.ids){
        app.navigate(page);
        const html=app.node(page==='container-monitoring'?'page-content':'wpos-view').innerHTML;
        assert.ok(html.length>100,page);assert.ok(!/NaN|undefined|Infinity/.test(html),page);
    }
    app.run("riskEdit('TEST-CONFIG')");
    const html=app.node('wpos-modal').innerHTML;
    for(const name of ['DEMO Harbor Logistics','DEMO Meadow Freight','DEMO Summit Carriers'])assert.ok(html.includes(name));
    assert.ok(html.includes('not actual contracts or verified industry benchmarks'));
});

test('existing custom operational labels and records are retained rather than silently remapped', () => {
    const job={...record(),brand:'USER CUSTOM LABEL',tariff:'user-custom-profile'};
    const app=application(stored(job));app.context.WPOS.setDemo(false);
    assert.equal(app.context.WPOS.records()[0].brand,job.brand);assert.equal(app.context.WPOS.records()[0].tariff,job.tariff);
    const rows=plain(app.run(`riskRows(${JSON.stringify(job)})`));assert.ok(rows.every(row=>row.cost===null));
    app.context.WPOS.setDemo(true);app.context.WPOS.setDemo(false);
    assert.equal(app.context.WPOS.records()[0].id,job.id);assert.equal(app.context.WPOS.records()[0].brand,job.brand);
});

test('shared UI and documentation identify invented rates and unverified operational assumptions', () => {
    const html=read('index.html'); assert.match(html,/class="muted configuration-notice" role="note"/);
    assert.match(html,/Bundled brands, carriers and rates are fictional/);
    assert.match(html,/unverified demonstration assumptions/);
    assert.match(read('assets/dashboard.js'),/Synthetic DEM \/ DET rate setup/);
    assert.match(read('tests/README.md'),/No automatic migration of existing operational brand or tariff identifiers/);
});
