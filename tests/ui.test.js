const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { application, read, ROOT } = require('./helpers');

// Small DOM fixture for the incremental updater, not a browser/layout emulator.
class Element {
    constructor(name, attrs = {}, children = []) {
        this.nodeType = name === '#text' ? 3 : 1;
        this.nodeName = name.toUpperCase(); this.tagName = this.nodeName;
        this.attrs = { ...attrs }; this.childNodes = []; this.scrollTop = this.scrollLeft = 0;
        this.isConnected = true; this.open = false;
        this.classList = { contains: value => (this.attrs.class || '').split(' ').includes(value) };
        this.append(...children);
    }
    get id() { return this.attrs.id || ''; }
    get attributes() { return Object.entries(this.attrs).map(([name, value]) => ({ name, value })); }
    setAttribute(name, value) { this.attrs[name] = String(value); }
    getAttribute(name) { return this.attrs[name]; }
    hasAttribute(name) { return name in this.attrs; }
    removeAttribute(name) { delete this.attrs[name]; }
    append(...children) { children.forEach(child => { child.parent = this; this.childNodes.push(child); }); }
    replaceWith(child) { const index = this.parent.childNodes.indexOf(this); this.parent.childNodes[index] = child; child.parent = this.parent; this.isConnected = false; }
    remove() { this.parent.childNodes.splice(this.parent.childNodes.indexOf(this), 1); this.isConnected = false; }
    cloneNode(deep) { const node = new Element(this.nodeName, this.attrs, deep ? this.childNodes.map(child => child.cloneNode(true)) : []); node.nodeValue = this.nodeValue; return node; }
    querySelectorAll(selector) {
        const all = this.childNodes.flatMap(child => [child, ...child.querySelectorAll(selector)]);
        return selector === '*' ? all.filter(child => child.nodeType === 1) : all.filter(child => selector === '[data-ui-generated]' && child.hasAttribute('data-ui-generated'));
    }
}
const text = value => { const node = new Element('#text'); node.nodeValue = value; return node; };
function updater() {
    const fixtures = new Map(); let scrollCalls = 0;
    const context = { location: { hash: '#executive-dashboard' }, scrollX: 0, scrollY: 450,
        scrollTo() { scrollCalls++; }, setTimeout, clearTimeout,
        document: { addEventListener() {}, createElement() { const template = {}; Object.defineProperty(template, 'innerHTML', { set(value) { template.content = fixtures.get(value); } }); return template; } } };
    context.window = context; vm.createContext(context); vm.runInContext(read('assets/ui.js'), context);
    return { update: context.FFMUI.update, fixtures, scrollCalls: () => scrollCalls };
}

test('idle updates patch text and attributes while retaining existing controls and handlers', () => {
    const { update, fixtures } = updater();
    const button = new Element('button', { id: 'action', 'aria-label': 'Old label' }, [text('Old')]);
    const handler = () => {}; button.onclick = handler;
    const root = new Element('div', {}, [button]);
    fixtures.set('next', new Element('div', {}, [new Element('button', { id: 'action', 'aria-label': 'New label' }, [text('New')])]));
    update(root, 'next');
    assert.equal(root.childNodes[0], button); assert.equal(button.onclick, handler);
    assert.equal(button.childNodes[0].nodeValue, 'New'); assert.equal(button.getAttribute('aria-label'), 'New label');
});

test('idle updates preserve dirty field values, expanded disclosures, nested and window scroll positions', () => {
    const { update, fixtures, scrollCalls } = updater();
    const input = new Element('input', { value: 'Original' }); input.value = 'Unsaved entry';
    const details = new Element('details', {}, [text('Details')]); details.open = true;
    const scroller = new Element('div', {}, [input, details]); scroller.scrollTop = 80; scroller.scrollLeft = 35;
    const root = new Element('div', {}, [scroller]);
    fixtures.set('next', new Element('div', {}, [new Element('div', {}, [new Element('input', { value: 'Updated' }), new Element('details', {}, [text('Updated details')])])]));
    update(root, 'next');
    assert.equal(input.value, 'Unsaved entry'); assert.equal(details.open, true);
    assert.equal(scroller.scrollTop, 80); assert.equal(scroller.scrollLeft, 35); assert.equal(scrollCalls(), 0);
});

test('idle updates retain Plotly instances instead of removing their generated DOM', () => {
    const { update, fixtures } = updater();
    const chart = new Element('div', { id: 'chart-1', class: 'js-plotly-plot' }, [new Element('svg')]);
    const root = new Element('div', {}, [chart]);
    fixtures.set('next', new Element('div', {}, [new Element('div', { id: 'chart-1', class: 'chart' })]));
    update(root, 'next'); assert.equal(root.childNodes[0], chart); assert.equal(chart.childNodes[0].tagName, 'SVG');
});

test('idle updates handle removed, appended and changed node types', () => {
    const { update, fixtures } = updater(); const root = new Element('div', {}, [new Element('p'), new Element('span')]);
    fixtures.set('next', new Element('div', {}, [new Element('section')])); update(root, 'next');
    assert.equal(root.childNodes.length, 1); assert.equal(root.childNodes[0].tagName, 'SECTION');
    fixtures.set('more', new Element('div', {}, [new Element('section'), new Element('button')])); update(root, 'more');
    assert.equal(root.childNodes.length, 2); assert.equal(root.childNodes[1].tagName, 'BUTTON');
});

test('presentation helpers load across all routes without changing records or operational storage', () => {
    const app = application(); app.run(read('assets/ui.js'));
    const original = JSON.stringify(app.context.WPOS.records()), writes = app.writes.length;
    for (const page of app.context.WPOS.ids) { app.navigate(page); assert.equal(app.node(page === 'container-monitoring' ? 'page-content' : 'wpos-view').dataset.uiPage, page); }
    assert.equal(JSON.stringify(app.context.WPOS.records()), original); assert.equal(app.writes.length, writes);
});

test('automatic demo refresh invokes incremental rendering and clears its refresh flag', () => {
    const app = application(); app.run(read('assets/ui.js'));
    app.run('window.uiUpdates=0;const savedUIUpdate=FFMUI.update;FFMUI.update=(...args)=>{window.uiUpdates++;return savedUIUpdate(...args)}');
    app.navigate('executive-dashboard'); app.idle(); assert.equal(app.context.__test.refreshDemo(), true);
    assert.ok(app.context.uiUpdates > 0); assert.equal(app.context.FFMUI.refreshing, false);
    app.navigate('container-monitoring'); app.idle(); const before = app.context.uiUpdates;
    assert.equal(app.context.__test.refreshDemo(), true); assert.ok(app.context.uiUpdates > before);
});

test('desktop demo-control disclosure permits refresh while expanded content still protects interaction', () => {
    const app = application(); app.run(read('assets/ui.js'));
    app.document.querySelectorAll = selector => selector === 'details[open]' ? [{ classList: { contains: name => name === 'ui-demo-options' } }] : [];
    app.idle(); assert.equal(app.context.__test.refreshDemo(), true);
    assert.match(app.node('freshness').innerHTML, /Last demo update/);
    app.document.querySelectorAll = selector => selector === 'details[open]' ? [{ classList: { contains: () => false } }] : [];
    app.idle(); assert.equal(app.context.__test.refreshDemo(), false);
});

test('all static script and stylesheet references resolve locally for GitHub Pages', () => {
    const html = read('index.html');
    for (const match of html.matchAll(/(?:src|href)="(assets\/[^"?]+)(?:\?[^\"]*)?"/g)) assert.ok(fs.existsSync(path.join(ROOT, match[1])), match[1]);
    assert.match(html, /data-bs-theme="light"/); assert.match(html, /assets\/ui\.js/); assert.match(html, /assets\/ui\.css/);
    assert.doesNotMatch(html, /id="page-content" aria-live/);
});

test('chosen design-system foreground/background pairs meet 4.5:1 text contrast', () => {
    const luminance = hex => hex.match(/[0-9a-f]{2}/gi).map(value => parseInt(value, 16) / 255).map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4).reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0);
    for (const [foreground, background] of [['182435', 'ffffff'], ['536276', 'ffffff'], ['b42336', 'ffffff'], ['147747', 'ffffff'], ['925400', 'ffffff'], ['a11c2e', 'fce8eb'], ['754300', 'fff0cc'], ['12663d', 'e6f4ec']]) {
        const a = luminance(foreground), b = luminance(background);
        assert.ok((Math.max(a, b) + .05) / (Math.min(a, b) + .05) >= 4.5, foreground + '/' + background);
    }
});
