/* Fictional browser-only scenarios. No customer or operational records are bundled. */
(function (root) {
    'use strict';
    const Core = root.FFMCore;
    const DAY = 86400000, MINUTE = 60000;
    const brands = ['DEMO Amber Foods', 'DEMO Cedar Oil', 'DEMO Indigo Goods', 'DEMO Silver Grain', 'DEMO Violet Home', 'DEMO Maple Drinks'];
    const vessels = ['DEMO Meridian', 'DEMO Horizon', 'DEMO Atlas', 'DEMO Voyager', 'DEMO Pioneer', 'DEMO Solstice'];
    const clone = value => JSON.parse(JSON.stringify(value));
    // Malaysia uses UTC+08:00 without daylight-saving transitions.
    const date = time => new Date(time + 8 * 3600000).toISOString().slice(0, 10);
    const stamp = (day, minutes = 480) => Date.parse(day + 'T00:00:00+08:00') + minutes * MINUTE;
    const integer = (random, low, high) => low + Math.floor(random() * (high - low + 1));
    const event = (job, stage) => job.events.find(item => item.s === stage)?.t;
    const calendar = value => value ? (typeof value === 'number' ? date(value) : value) : null;
    let sequence = 0;

    function riskRows(job, at = Date.now()) {
        if (!job.type.includes('ft')) return [];
        return ['dem', 'det'].map(kind => {
            const start = kind === 'dem' ? job.shipment?.discharge : calendar(job.portOut || event(job, 'In Transit'));
            const end = calendar(event(job, kind === 'dem' ? 'In Transit' : 'Empty Returned'));
            const deadline = job[kind] || null;
            const started = Boolean(start && start <= date(at));
            const closed = Boolean(end && end <= date(at));
            const valid = Boolean(deadline && started && (!end || end <= date(at)) && deadline >= start);
            const remaining = valid ? Core.daysBetween(deadline, end || date(at)) : null;
            const rate = job.demoRates?.[kind] ?? null;
            const days = valid ? Math.max(0, -remaining) : null;
            const cost = days === null || rate === null ? null : days * rate;
            const next = cost === null || closed ? null : Math.max(0, 1 - remaining) * rate - cost;
            return { k: kind, closed, remaining, valid, cost, next,
                tone: closed || !valid ? 'grey' : remaining <= 0 ? 'red' : remaining <= 2 ? 'amber' : 'green',
                label: closed ? 'Closed' : !started ? 'Not started' : !valid ? 'Deadline missing' : remaining < 0 ? -remaining + 'd overdue' : remaining === 0 ? 'Last free day' : remaining + 'd left' };
        });
    }

    function makeJob(index, scenario, random, deliveryChance = .76) {
        const container = index < 180, group = Math.floor(index / 10), local = index % 10;
        const arrival = Core.addDays(scenario.originDate || scenario.asOf, -(5 + group * 7));
        const discharge = Core.addDays(arrival, 1);
        const historical = index >= 36 && (container || index >= 184);
        const bayStatus = ['At Bay', 'Unloading', 'RFC at Bay'];
        let status;
        if (historical) status = container ? (random() < deliveryChance ? (random() < .72 ? 'Empty Returned' : 'Gate Out') : 'At Port') : 'Gate Out';
        else if (!container) status = index % 2 ? 'Outside Gate' : 'In Transit';
        else if (index < 20) status = ['At Port', 'In Transit', 'Outside Gate'][index < 3 ? index : integer(random, 0, 2)];
        else if (index < 22) status = index === 20 || random() < deliveryChance ? 'Gate Check-In' : 'In Transit';
        else if (index < 28 || index >= 33) status = index === 22 ? 'Yard Loaded' : index === 23 ? 'Yard RFC' : random() < .65 ? 'Yard Loaded' : 'Yard RFC';
        else status = bayStatus[index % 3];
        const id = scenario.id + '-J' + String(index + 1).padStart(4, '0');
        const job = { id, vehicle: scenario.id + (container ? '-C' : '-T') + String(index + 1).padStart(4, '0'),
            plate: 'DEMO-PLATE-' + String(index + 1).padStart(4, '0'), brand: brands[index % brands.length],
            type: container ? (index % 2 ? '40ft' : '20ft') : (index % 2 ? 'Curtain' : 'Truck'),
            po: scenario.id + '-PO-' + String(group + 1).padStart(3, '0'),
            bl: scenario.id + (container ? '-BL-' : '-DO-') + String(group + 1).padStart(3, '0'),
            agent: 'DEMO Forwarder ' + ['North', 'South', 'East', 'West'][group % 4],
            eta: arrival, pallets: integer(random, 10, 24), status, slot: 0, bay: 0,
            events: [], selected: false, plan: null, provenance: 'demo', demoIndex: index,
            demoWorkers: index % 6 === 1 ? 4 : index % 6 === 3 ? 0 : 2,
            demoNoEmpty: index % 6 === 3, tariff: 'demo-flat',
            demoRates: { dem: integer(random, 8, 20) * 10, det: integer(random, 6, 14) * 10 },
            shipment: { vessel: vessels[group % vessels.length], line: 'DEMO Ocean Service ' + (group % 3 + 1),
                supplier: 'DEMO Supplier ' + (group % 7 + 1), location: 'DEMO Distribution Centre ' + (group % 4 + 1),
                discharge, target: Core.addDays(arrival, integer(random, 3, 11)) } };
        const delivered = !['At Port', 'In Transit', 'Outside Gate'].includes(status);
        let gate, deliveredAt, unloadStart, finish, returned;
        if (historical) {
            gate = stamp(Core.addDays(discharge, integer(random, 0, 12)), 420);
            deliveredAt = stamp(Core.addDays(date(gate), integer(random, 1, 8)), 450 + local * 2);
            // Six shared bays, at most five concurrent bookings; all are within the eight-hour shift.
            unloadStart = stamp(date(deliveredAt), 480 + Math.floor(local / 5) * 180);
            finish = unloadStart + integer(random, 95, 175) * MINUTE;
            returned = Math.min(stamp(Core.addDays(date(finish), integer(random, 1, 6)), 540), scenario.at - 30 * MINUTE);
        } else {
            const lag = integer(random, 30, 90);
            const last = scenario.at - lag * MINUTE;
            const offsets = { 'At Port': 0, 'In Transit': 0, 'Outside Gate': -20, 'Gate Check-In': 0, 'Yard Loaded': 10, 'At Bay': 100, 'Unloading': 105, 'RFC at Bay': 140, 'Yard RFC': 150 };
            deliveredAt = last - offsets[status] * MINUTE;
            gate = Math.min(stamp(Core.addDays(scenario.asOf, -1), 420), deliveredAt - 90 * MINUTE);
            unloadStart = deliveredAt + 3 * 35 * MINUTE;
            finish = unloadStart + 35 * MINUTE;
        }
        const push = (s, t) => job.events.push({ s, t });
        push('At Port', stamp(arrival, 360));
        if (status !== 'At Port') { push('In Transit', gate); job.portOut = date(gate); }
        if (!['At Port', 'In Transit'].includes(status)) push('Outside Gate', deliveredAt - 20 * MINUTE);
        if (delivered) {
            push('Gate Check-In', deliveredAt);
            if (status !== 'Gate Check-In') push('Yard Loaded', deliveredAt + 10 * MINUTE);
            if (!['Gate Check-In', 'Yard Loaded'].includes(status)) {
                push('At Bay', unloadStart - 5 * MINUTE);
                if (status !== 'At Bay') {
                    push('Unloading', unloadStart);
                    if (status !== 'Unloading') {
                        if (container) push('RFC at Bay', finish);
                        if (status === 'Yard RFC') push('Yard RFC', finish + 10 * MINUTE);
                        if (['Gate Out', 'Empty Returned'].includes(status)) push('Gate Out', finish + (container ? 20 : 0) * MINUTE);
                        if (status === 'Empty Returned') push('Empty Returned', returned);
                    }
                }
            }
        }
        if (status.startsWith('Yard')) job.slot = index < 28 ? index - 21 : index - 26;
        if (bayStatus.includes(status)) job.bay = index - 27;
        job.dem = Core.addDays(discharge, integer(random, 4, 10));
        job.det = job.portOut ? Core.addDays(job.portOut, integer(random, 5, 12)) : '';
        job.woQty = job.pallets * integer(random, 20, 40);
        const complete = ['RFC at Bay', 'Yard RFC', 'Gate Out', 'Empty Returned'].includes(status);
        job.woReceived = complete ? job.woQty : status === 'Unloading' ? Math.floor(job.woQty * random()) : 0;
        job.woDamage = Math.floor(job.woReceived * (random() < .2 ? .02 : 0));
        if ((historical && delivered) || bayStatus.includes(status)) {
            const pdate = date(unloadStart);
            const t = historical ? Math.floor(local / 5) * 3 : Math.max(0, Math.min(5, Math.floor((scenario.at - stamp(pdate)) / (30 * MINUTE)) / 2));
            job.plan = { id, date: pdate, d: 0, t, h: container ? 3 : 2,
                b: historical ? local % 5 + 1 : job.bay, bay: historical ? local % 5 + 1 : job.bay,
                confirmedBy: 'DEMO Scheduler', confirmedAt: new Date(Math.min(unloadStart, scenario.at)).toISOString(),
                contractWorkers: job.demoWorkers, dailyContractHeadcount: 12, contractRate: 95, simulated: true };
        }
        if (complete && container) {
            const risks = riskRows(job, scenario.at);
            job.actualDD = { date: date(event(job, status === 'Empty Returned' ? 'Empty Returned' : 'RFC at Bay')),
                dem: risks[0].closed ? risks[0].cost : null, det: risks[1].closed ? risks[1].cost : null, combined: null,
                ref: id + '-DEMO-INVOICE', demReason: risks[0].cost > 0 ? 'Documentation delay' : '',
                detReason: risks[1].cost > 0 ? 'Late empty collection' : '', causeNotes: 'Fictional demonstration charges calculated from recorded dates and demo rates.' };
        }
        return job;
    }

    function toSource(jobs, scenario) {
        const rows = jobs.filter(job => job.type.includes('ft')).map(job => {
            const value = stage => calendar(event(job, stage));
            const delivery = value('Gate Check-In'), rfc = value('RFC at Bay'), returned = value('Empty Returned');
            const shipment = job.shipment || {};
            const demDays = Core.daysBetween(value('In Transit') || scenario.asOf, job.dem);
            const detDays = Core.daysBetween(returned || scenario.asOf, job.det);
            const delayed = Core.daysBetween(delivery || scenario.asOf, shipment.target) > 0;
            return { 'Container Number': job.vehicle, 'BL Number': job.bl,
                'Vessel Name': shipment.vessel || 'DEMO Registered Vessel', 'Shipping Line': shipment.line || 'DEMO Registered Line',
                'Delivery Status': delivery ? 'Delivered' : 'Pending', 'RFC Status': rfc ? 'Complete' : 'Pending',
                'Return Status': returned ? 'Returned' : 'Not returned', 'Arrival Date': job.eta,
                'Discharge Date': shipment.discharge || null, 'Gate Out Date': value('In Transit'),
                'Delivery Deadline': shipment.target || Core.addDays(job.eta, 7), 'Delivery Date': delivery,
                'RFC Date': rfc, 'Return Date': returned, 'DEM Deadline': job.dem || null, 'DET Deadline': job.det || null,
                'DEM Daily Rate': job.demoRates?.dem ?? null, 'DET Daily Rate': job.demoRates?.det ?? null, Currency: 'MYR',
                'Forwarding Agent': job.agent || 'DEMO Registered Agent', 'Delivery Location': shipment.location || 'DEMO Registered Location',
                Items: job.brand, Supplier: shipment.supplier || 'DEMO Registered Supplier', 'PO Number': job.po,
                'DEM To Pay Days': value('In Transit') && demDays !== null ? Math.max(0, demDays) : null,
                'DET To Pay Days': returned && detDays !== null ? Math.max(0, detDays) : null,
                'DEM Free Time': Core.daysBetween(job.dem, shipment.discharge), 'DET Free Time': Core.daysBetween(job.det, value('In Transit')),
                'Source Sheet': 'DEMO SYNTHETIC', 'Source Updated At': scenario.asOf,
                'Delay Category': delayed ? 'DEMO Documentation' : null, 'Root Cause': delayed ? 'DEMO simulated document review' : null,
                Remarks: delayed ? 'DEMO documentation review delayed the shipment.' : 'DEMO synthetic shipment.' };
        });
        return { headers: [...new Set([...Core.schema, ...rows.flatMap(row => Object.keys(row))])], rows };
    }

    function allocatePlans(jobs, replaceIds = null) {
        const movable = j => j.plan?.simulated && !j.demoTouched && (!replaceIds || replaceIds.has(j.id));
        const booked = jobs.filter(j => j.plan && !movable(j));
        for (const job of jobs.filter(movable)) {
            const original = job.plan;
            let allocation = null;
            for (let t = 0; t + original.h <= 8 && !allocation; t += .5) for (let bay = 1; bay <= 6; bay++) {
                const same = booked.filter(j => j.plan.date === original.date && j.plan.t < t + original.h && j.plan.t + j.plan.h > t);
                if (same.some(j => j.plan.b === bay)) continue;
                let valid = true;
                for (let hour = t; hour < t + original.h; hour += .5) {
                    const active = same.filter(j => j.plan.t < hour + .5 && j.plan.t + j.plan.h > hour);
                    if (active.length >= 6 || active.reduce((n,j)=>n+j.demoWorkers,job.demoWorkers)>12) valid = false;
                }
                if(valid){allocation={...original,t,b:bay,bay};break;}
            }
            job.plan = allocation;
            if(allocation)booked.push(job);
        }
    }

    function validate(scenario) {
        const source = toSource(scenario.jobs, scenario);
        const result = Core.normalize(source, Object.fromEntries(source.headers.map(key => [key, key])));
        if (result.blockers.length || result.quarantined.length) throw new Error('Synthetic scenario failed shipment validation.');
        const ids = new Set(), vehicles = new Set(), slots = new Set(), bays = new Set();
        for (const job of scenario.jobs) {
            if (ids.has(job.id) || vehicles.has(job.vehicle)) throw new Error('Duplicate synthetic identity.');
            ids.add(job.id); vehicles.add(job.vehicle);
            if (job.woDamage > job.woReceived || job.woReceived > job.woQty) throw new Error('Invalid synthetic quantities.');
            for (let i = 0; i < job.events.length; i++) {
                if (job.events[i].t > scenario.at || (i && job.events[i].t < job.events[i - 1].t)) throw new Error('Invalid synthetic event chronology.');
            }
            if (job.slot) { if (slots.has(job.slot) || job.slot < 1 || job.slot > 18) throw new Error('Synthetic yard conflict.'); slots.add(job.slot); }
            if (job.bay) { if (bays.has(job.bay) || job.bay < 1 || job.bay > (job.type === 'Curtain' ? 8 : 6)) throw new Error('Synthetic bay conflict.'); bays.add(job.bay); }
        }
        scenario.source = source;
        return scenario;
    }

    function createScenario(random = Math.random, asOf = date(Date.now()), at = Date.now()) {
        // A supplied date is anchored at the end of that day for reproducible fixture generation.
        if (date(at) !== asOf) at = stamp(asOf, 1439);
        const scenario = { id: 'DEMO-' + asOf.replaceAll('-', '') + '-' + (++sequence), originDate: asOf, asOf, at,
            res: { staff: 12, drivers: 6, forks: 6, empty: 300, storage: 500, hours: 8 }, jobs: [] };
        for (let index = 0; index < 192; index++) scenario.jobs.push(makeJob(index, scenario, random));
        allocatePlans(scenario.jobs);
        return validate(scenario);
    }

    function advanceScenario(scenario, random = Math.random, protectedIds = new Set(), at = Date.now()) {
        const next = { ...scenario, asOf: date(Math.max(scenario.at, at)), at: Math.max(scenario.at, at), jobs: scenario.jobs.map(job => clone(job)) };
        const start = integer(random, 0, Math.max(0, scenario.jobs.length - 1));
        const chance = random() < .5 ? .9 : .2;
        let changed = 0;const replacements=new Set();
        for (let offset = 0; offset < scenario.jobs.length && changed < 54; offset++) {
            const position = (start + offset) % scenario.jobs.length, old = scenario.jobs[position];
            if (!old.type.includes('ft') || old.demoIndex === undefined || old.demoTouched || old.selected || protectedIds.has(old.id)) continue;
            const replacement = makeJob(old.demoIndex, next, random, chance);
            replacement.id = old.id; replacement.vehicle = old.vehicle; replacement.bl = old.bl; replacement.po = old.po;
            next.jobs[position] = replacement;replacements.add(old.id);changed++;
        }
        allocatePlans(next.jobs,replacements);
        next.changed = changed;
        return validate(next);
    }
    const sources=new WeakMap();
    const createDemo=(random,asOf)=>{const scenario=createScenario(random,asOf);sources.set(scenario.source,scenario);return scenario.source};
    const advanceDemo=(source,random)=>{if(!source.rows.length)return {headers:[...source.headers],rows:[]};const scenario=sources.get(source);if(!scenario)throw new Error('Demo source is not associated with a synthetic scenario.');const next=advanceScenario(scenario,random);sources.set(next.source,next);return next.source};
    const api = { brands, date, stamp, createScenario, advanceScenario, createDemo, advanceDemo, toSource, validate, riskRows };
    root.FFMDemoEngine = api;
    root.FFMDemoScenario = createScenario();
    root.FFMDemo = root.FFMDemoScenario.source;
    sources.set(root.FFMDemo,root.FFMDemoScenario);
    root.FFMCreateDemo = createDemo;
    root.FFMAdvanceDemo = advanceDemo;
    if (typeof module !== 'undefined') module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
