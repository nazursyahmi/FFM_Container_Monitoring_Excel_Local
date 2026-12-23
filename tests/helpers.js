const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { inflateRawSync } = require('node:zlib');
const ROOT = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
function random(seed) { return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }; }
function engine() {
    // Node 20 lacks browser DOMParser and raw-deflate streams. These test-only
    // adapters use Python's real XML parser and Node's real ZIP decompressor.
    class XMLNode {
        constructor(value) { Object.assign(this, value); this.children = (value.children || []).map(n => new XMLNode(n)); }
        get textContent() { return this.text || ''; }
        getAttribute(name) { return this.attrs?.[name] ?? null; }
        getAttributeNS(ns, name) { return this.getAttribute('{' + ns + '}' + name); }
        getElementsByTagNameNS(ns, name) { return this.children.flatMap(n => [(name === '*' || n.tag.split('}').at(-1) === name) ? n : null, ...n.getElementsByTagNameNS(ns, name)]).filter(Boolean); }
        getElementsByTagName(name) { return this.getElementsByTagNameNS('*', name); }
    }
    class DOMParser {
        parseFromString(text) {
            const script = 'import sys,json,xml.etree.ElementTree as E\ndef convert(e): return {"tag":e.tag,"attrs":e.attrib,"text":"".join(e.itertext()),"children":[convert(c) for c in e]}\ntry: print(json.dumps(convert(E.fromstring(sys.stdin.read()))))\nexcept E.ParseError: print(json.dumps({"tag":"parsererror"}))';
            const parsed = JSON.parse(execFileSync('python', ['-B', '-c', script], { input: text, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }));
            return new XMLNode({ children: [parsed] });
        }
    }
    class RawDecompressionStream {
        constructor(format) {
            if (format !== 'deflate-raw') throw new Error('Unsupported test compression');
            const chunks = [];
            return new TransformStream({ transform(chunk) { chunks.push(chunk); }, flush(controller) { controller.enqueue(inflateRawSync(Buffer.concat(chunks))); } });
        }
    }
    const context = { TextEncoder, TextDecoder, Blob, DOMParser, DecompressionStream: RawDecompressionStream };
    vm.createContext(context);
    for (const file of ['dashboard-core.js', 'workbook.js', 'demo-data.js']) vm.runInContext(read('assets/' + file), context);
    return context;
}
function application(stored = null) {
    let clock = Date.parse('2026-12-23T16:00:00+08:00');
    class Clock extends Date { constructor(...args) { super(...(args.length ? args : [clock])); } static now() { return clock; } }
    const nodes = new Map(), handlers = {}, events = {}, intervals = new Map(), alerts = [], writes = [];
    const storage = new Map(stored ? [['wposProposalV1', JSON.stringify(stored)]] : []);
    let serial = 0;
    function node(id) {
        if (!nodes.has(id)) nodes.set(id, {
            id, innerHTML: '', textContent: '', hidden: false, value: '', dataset: {}, tagName: 'DIV', style: {},
            isConnected: true, listeners: {}, attributes: {}, selectedOptions: [], files: [],
            classList: { toggle() {}, remove() {}, add() {}, contains() { return false; } },
            addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
            async fire(type, event = {}) { for (const fn of this.listeners[type] || []) await fn({ target: this, ...event }); },
            setAttribute(k, v) { this.attributes[k] = String(v); }, getAttribute(k) { return this.attributes[k]; },
            querySelectorAll() { return []; }, querySelector(selector) { return selector === '.eyebrow' ? node('eyebrow') : null; },
            replaceChildren(content) { this.innerHTML = content?.html || ''; }, replaceWith() {}, remove() {}, append() {},
            focus() {}, contains() { return false; }, showModal() { this.open = true; }, close() { this.open = false; },
            click() {}, reportValidity() { return true; },
        });
        return nodes.get(id);
    }
    const document = {
        hidden: false, activeElement: { tagName: 'BODY' }, body: node('body'),
        getElementById: node,
        addEventListener(type, fn) { (handlers[type] ||= []).push(fn); },
        querySelector(selector) {
            if (selector === '.topbar') return null; // Decorative animation is outside these DOM-free checks.
            if (selector === 'dialog[open]') return [...nodes.values()].find(n => n.open) || null;
            return selector === '.page-heading' || selector === '.filter-panel' ? node(selector) : null;
        },
        querySelectorAll(selector) { return selector === 'details[open]' && document.detailsOpen ? [{}] : []; },
        createElement(tag) {
            if (tag === 'template') {
                const template = { content: { html: '', querySelector() { return null; } } };
                Object.defineProperty(template, 'innerHTML', { set(value) { template.content.html = value; } });
                return template;
            }
            return node('created-' + ++serial);
        },
    };
    const context = {
        document, Date: Clock, console, Intl, TextEncoder, TextDecoder, Blob, DecompressionStream,
        FormData: class extends Map { constructor(form) { super(Object.entries(form.data || {})); } },
        location: { hash: '' }, URL: { createObjectURL() { return 'blob:demo-test'; }, revokeObjectURL() {} },
        localStorage: { getItem: key => storage.get(key) || null, setItem(key, value) { storage.set(key, value); writes.push(key); } },
        alert: message => alerts.push(message), confirm: () => true, prompt: () => 'Test Operator',
        setTimeout, clearTimeout,
        setInterval(fn, milliseconds) { const id = ++serial; intervals.set(id, { fn, milliseconds }); return id; },
        clearInterval(id) { intervals.delete(id); }, requestAnimationFrame(fn) { fn(clock); }, scrollTo() {},
        addEventListener(type, fn) { (events[type] ||= []).push(fn); },
        matchMedia() { return { matches: false, addEventListener() {} }; },
        Plotly: { purge() {}, Plots: { resize() {} }, newPlot(target, traces) { target.data = traces; return Promise.resolve(); }, react(target, traces) { target.data = traces; return Promise.resolve(); } },
    };
    context.window = context;
    node('busy').hidden = true;
    vm.createContext(context);
    for (const file of ['dashboard-core.js', 'workbook.js', 'demo-data.js', 'motion.js']) vm.runInContext(read('assets/' + file), context);
    const source = read('assets/dashboard.js').replace('    initialize();', `
        window.__test={state,activate,refreshDemo,randomizeDemo,readFile,exportTable,monitoring,overview,referenceAnalytics,demDet,explorer,
          getImport:()=>importSource,getInterval:()=>demoInterval,getPaused:()=>demoPaused};
        initialize();`);
    vm.runInContext(source, context);
    return { context, node, document, storage, writes, alerts, intervals,
        run: code => vm.runInContext(code, context),
        idle() { clock += 5000; document.activeElement = { tagName: 'BODY' }; },
        advance(ms) { clock += ms; },
        async dispatch(type, target) { for (const fn of handlers[type] || []) await fn({ target }); },
        fireWindow(type,event) { for(const fn of events[type]||[])fn(event); },
        navigate(page) { context.location.hash = '#' + page; for (const fn of events.hashchange || []) fn(); },
    };
}
module.exports = { read, random, engine, application, ROOT };
