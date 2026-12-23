/* Presentation helpers only. Business rules and record values stay in dashboard.js. */
(function () {
    'use strict';
    const tableState = new Map();
    let nextId = 0;

    // Patch existing nodes during idle updates. Keep chart instances, focus and scroll.
    function reconcile(parent, incoming) {
        const old = [...parent.childNodes], next = [...incoming.childNodes];
        next.forEach((fresh, index) => {
            const current = old[index];
            if (!current) { parent.append(fresh.cloneNode(true)); return; }
            if (current.nodeType !== fresh.nodeType || current.nodeName !== fresh.nodeName) {
                current.replaceWith(fresh.cloneNode(true)); return;
            }
            if (current.nodeType === 3) {
                if (current.nodeValue !== fresh.nodeValue) current.nodeValue = fresh.nodeValue;
                return;
            }
            if (current.nodeType !== 1) return;
            if (current.classList.contains('js-plotly-plot') && current.id === fresh.id) return;
            // UI additions are regenerated after patching; preserve native disclosure state.
            const open = current.tagName === 'DETAILS' && current.open;
            for (const attr of [...current.attributes]) {
                if (!fresh.hasAttribute(attr.name) && !['open', 'data-ui-key'].includes(attr.name)) current.removeAttribute(attr.name);
            }
            for (const attr of [...fresh.attributes]) {
                if (current.getAttribute(attr.name) !== attr.value) current.setAttribute(attr.name, attr.value);
            }
            if (open) current.open = true;
            reconcile(current, fresh);
        });
        old.slice(next.length).forEach(node => node.remove());
    }
    function update(root, html) {
        if (!root?.childNodes) { root.innerHTML = html; return; }
        const scroll = [...root.querySelectorAll('*')].filter(el => el.scrollTop || el.scrollLeft)
            .map(el => [el, el.scrollTop, el.scrollLeft]);
        const x = window.scrollX, y = window.scrollY;
        const anchor = y > 0 ? [...root.querySelectorAll('[id],h2,h3')].find(el => {
            const box = el.getBoundingClientRect?.(); return box && box.height > 0 && box.top >= 0 && box.top < window.innerHeight;
        }) : null;
        const anchorTop = anchor?.getBoundingClientRect().top;
        const template = document.createElement('template'); template.innerHTML = html;
        root.querySelectorAll('[data-ui-generated]').forEach(el => el.remove());
        reconcile(root, template.content);
        scroll.forEach(([el, top, left]) => { if (el.isConnected) { el.scrollTop = top; el.scrollLeft = left; } });
        if (window.scrollX !== x || window.scrollY !== y) window.scrollTo(x, y);
        // Run after the caller restores table tools, before the next paint.
        if (anchor) window.requestAnimationFrame(() => {
            if (!anchor.isConnected || window.scrollY !== y) return;
            const delta = anchor.getBoundingClientRect().top - anchorTop;
            if (Math.abs(delta) > 1) window.scrollTo(x, y + delta);
        });
    }
    function labels(root) {
        root.querySelectorAll('label').forEach(label => {
            let control = label.querySelector('input,select,textarea');
            if (!control && label.nextElementSibling?.matches('input,select,textarea')) control = label.nextElementSibling;
            if (!control) return;
            if (!control.id) control.id = 'ui-field-' + ++nextId;
            label.htmlFor = control.id;
            if (control.required && !label.querySelector('.ui-required')) {
                const star = document.createElement('span'); star.className = 'ui-required'; star.textContent = ' *'; star.setAttribute('aria-hidden', 'true'); label.append(star);
            }
        });
        root.querySelectorAll('input:not([type=hidden]),select,textarea').forEach(control => {
            if (!control.labels?.length && !control.hasAttribute('aria-label')) {
                const heading = control.closest('section')?.querySelector('h2,h3')?.textContent || 'Records';
                control.setAttribute('aria-label', control.placeholder || control.name || heading + ' option');
            }
        });
        root.querySelectorAll('input[type=checkbox]').forEach(control => {
            const row = control.closest('tr');
            if (row && !control.labels?.length) control.setAttribute('aria-label', 'Select ' + (row.cells[1]?.textContent || 'delivery').trim());
        });
        root.querySelectorAll('.slot[onclick]').forEach(slot => {
            slot.setAttribute('role', 'button'); slot.tabIndex = 0;
            slot.setAttribute('aria-label', 'View journey: ' + slot.textContent.trim());
            slot.onkeydown = event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); slot.click(); } };
        });
        const dialogs = [...root.querySelectorAll('dialog')];
        if (root.matches?.('dialog')) dialogs.push(root);
        dialogs.forEach(dialog => {
            const heading = dialog.querySelector('h2,h3');
            if (heading) { if (!heading.id) heading.id = 'ui-dialog-' + ++nextId; dialog.setAttribute('aria-labelledby', heading.id); }
        });
    }
    function searchableTables(root) {
        const page = root.dataset.uiPage;
        if (!['data-entry', 'system-settings', 'live-operations'].includes(page)) return;
        root.querySelectorAll('.wpos table, table').forEach((table, index) => {
            if (!table.tBodies[0] || table.tBodies[0].rows.length < 10 || table.dataset.uiTable) return;
            table.dataset.uiTable = 'true';
            const key = page + ':' + (window.WPOS?.isDemo() ? 'demo' : 'operational') + ':' + index, model = tableState.get(key) || { query: '', page: 1, filter: '' };
            tableState.set(key, model);
            const bar = document.createElement('div'); bar.className = 'ui-table-tools'; bar.dataset.uiGenerated = '';
            const input = document.createElement('input'); input.type = 'search'; input.placeholder = 'Search these records';
            input.setAttribute('aria-label', 'Search ' + (table.closest('section')?.querySelector('h2')?.textContent || 'records'));
            input.value = model.query;
            const count = document.createElement('span'); count.className = 'ui-result-count';
            const prev = document.createElement('button'), next = document.createElement('button');
            prev.textContent = 'Previous'; next.textContent = 'Next'; prev.type = next.type = 'button';
            const rows = [...table.tBodies[0].rows];
            const headers = [...table.tHead.rows[0].cells].map(cell => cell.textContent.trim());
            const filterIndex = headers.findIndex(name => name === 'Status' || name === 'Tariff');
            let filter;
            if (filterIndex >= 0) {
                filter = document.createElement('select'); filter.setAttribute('aria-label', 'Filter by ' + headers[filterIndex]);
                const values = [...new Set(rows.map(row => row.cells[filterIndex].textContent.trim()))].sort();
                const all = document.createElement('option'); all.value = ''; all.textContent = 'All ' + headers[filterIndex].toLowerCase() + ' values'; filter.append(all);
                values.forEach(value => { const option = document.createElement('option'); option.value = value; option.textContent = value; filter.append(option); });
                filter.value = values.includes(model.filter) ? model.filter : ''; model.filter = filter.value;
                filter.onchange = () => { model.filter = filter.value; model.page = 1; apply(); };
            }
            function apply() {
                const matches = rows.filter(row => row.textContent.toLowerCase().includes(model.query.toLowerCase()) &&
                    (!model.filter || row.cells[filterIndex].textContent.trim() === model.filter));
                const pages = Math.max(1, Math.ceil(matches.length / 25)); model.page = Math.min(model.page, pages);
                const shown = new Set(matches.slice((model.page - 1) * 25, model.page * 25));
                rows.forEach(row => row.hidden = !shown.has(row));
                count.textContent = matches.length ? matches.length + (matches.length === 1 ? ' record' : ' records') + ' · Page ' + model.page + ' of ' + pages : 'No matching records';
                prev.disabled = model.page <= 1; next.disabled = model.page >= pages;
            }
            input.addEventListener('input', () => { model.query = input.value; model.page = 1; apply(); });
            prev.onclick = () => { model.page--; apply(); }; next.onclick = () => { model.page++; apply(); };
            bar.append(input); if (filter) bar.append(filter); bar.append(count, prev, next); table.closest('.scroll')?.before(bar); apply();
        });
    }
    function enhance(root = document.getElementById('page-content'), pageName) {
        if (!root?.querySelectorAll) return;
        const page = pageName || window.location.hash.slice(1);
        root.dataset.uiPage = page;
        if (page === 'inbound-planning') {
            const workforce = root.querySelector('.ip-workspace-top > .ip-top-workforce');
            const split = root.querySelector('.ip-split');
            if (workforce && split) split.after(workforce);
        }
        labels(root); searchableTables(root);
        root.querySelectorAll('table').forEach(table => {
            [...(table.tHead?.rows[0]?.cells || [])].forEach((cell, column) => {
                cell.scope = 'col';
                if (/^(DEM|DET|Combined|Received|Workers|Total|Count|Days|Unloading|Turnaround|Actual D&D|On-time return)|cost|quantity|rate|duration/i.test(cell.textContent.trim())) {
                    cell.classList.add('ui-numeric');
                    [...table.tBodies].forEach(body => [...body.rows].forEach(row => row.cells[column]?.classList.add('ui-numeric')));
                }
            });
        });
        root.querySelectorAll('button[onclick*="resetWarehouseDemo"]').forEach(button => button.classList.add('ui-danger'));
        root.querySelectorAll('.ex-trend-scroll svg').forEach(svg => {
            const title = svg.closest('article')?.querySelector('h3')?.textContent || 'Performance';
            svg.setAttribute('aria-label', title + '. Recorded values only; missing values are not estimated.');
        });
    }
    let noticeTimer;
    function notify(message) {
        const dialog = document.querySelector('dialog[open]');
        if (dialog) {
            let notice = dialog.querySelector('.ui-validation');
            if (!notice) { notice = document.createElement('p'); notice.className = 'ui-help ui-validation'; notice.setAttribute('role', 'alert'); dialog.prepend(notice); }
            notice.textContent = message; notice.tabIndex = -1; notice.focus();
        } else {
            const toast = document.getElementById('toast');
            if (!toast) return window.alert(message);
            toast.textContent = message; toast.hidden = false;
            clearTimeout(noticeTimer); noticeTimer = setTimeout(() => toast.hidden = true, 8000);
        }
    }
    function confirmAction(title, description, accept) {
        const dialog = document.createElement('dialog'); dialog.className = 'dialog ui-confirm';
        const heading = document.createElement('h2'); heading.id = 'ui-confirm-title'; heading.textContent = title;
        dialog.setAttribute('aria-labelledby', heading.id);
        const text = document.createElement('p'); text.textContent = description;
        const controls = document.createElement('div'); controls.className = 'toolbar';
        const cancel = document.createElement('button'), confirm = document.createElement('button');
        cancel.textContent = 'Cancel'; confirm.textContent = 'Confirm movement'; confirm.className = 'btn btn-primary';
        const previous = document.activeElement;
        cancel.onclick = () => dialog.close(); confirm.onclick = () => { dialog.close(); accept(); };
        dialog.addEventListener('close', () => { dialog.remove(); if (previous?.isConnected) previous.focus(); });
        controls.append(cancel, confirm); dialog.append(heading, text, controls); document.body.append(dialog); dialog.showModal(); cancel.focus();
    }
    function bookingDetails(id) {
        const job = window.WPOS.records().find(record => record.id === id); if (!job) return;
        const dialog = document.createElement('dialog'); dialog.className = 'dialog ui-confirm';
        const title = document.createElement('h2'); title.id = 'ui-booking-title'; title.textContent = 'Unloading booking details';
        dialog.setAttribute('aria-labelledby', title.id);
        const description = document.createElement('p');
        description.textContent = job.vehicle + ' / ' + job.brand + ' / Current stage: ' + job.status;
        const context = document.createElement('p');
        context.textContent = job.plan ? 'Confirmed booking: ' + window.planText(job.plan) : 'Proposed allocation only. Review the schedule before releasing work orders.';
        const close = document.createElement('button'); close.textContent = 'Close details';
        const previous = document.activeElement; close.onclick = () => dialog.close();
        dialog.addEventListener('close', () => { dialog.remove(); if (previous?.isConnected) previous.focus(); });
        dialog.append(title, description, context, close); document.body.append(dialog); dialog.showModal(); close.focus();
    }
    function importMapping(root, required) {
        const grid = root.querySelector('.mapping-grid'); if (!grid) return;
        const optional = [...grid.children].filter(field => !required.includes(field.querySelector('[data-map]')?.dataset.map));
        if (!optional.length) return;
        const details = document.createElement('details'); details.className = 'ui-disclosure';
        const summary = document.createElement('summary'); summary.textContent = 'Optional fields (' + optional.length + '): review dates and other shipment details';
        const body = document.createElement('div'); body.className = 'mapping-grid'; body.style.padding = '12px';
        optional.forEach(field => body.append(field)); details.append(summary, body); grid.after(details);
    }
    function responsiveDemoControls() {
        const controls = document.querySelector('[aria-label="Demo refresh controls"]'); if (!controls) return;
        const details = document.createElement('details'); details.className = 'ui-demo-options';
        const summary = document.createElement('summary'); summary.textContent = 'Demo refresh settings';
        controls.before(details); details.append(summary, controls);
        const media = window.matchMedia('(max-width:700px)');
        const sync = () => details.open = !media.matches;
        media.addEventListener('change', sync); sync();
    }
    document.addEventListener('DOMContentLoaded', () => {
        responsiveDemoControls();
        labels(document);
        const modal = document.getElementById('wpos-modal');
        if (modal && window.MutationObserver) new MutationObserver(() => labels(modal)).observe(modal, { childList: true, subtree: true });
        enhance();
    });
    document.addEventListener('invalid', event => {
        const control = event.target;
        control.setAttribute('aria-invalid', 'true');
        const form = control.closest('form'); if (!form) return;
        let help = form.querySelector('.ui-validation');
        if (!help) { help = document.createElement('p'); help.className = 'ui-help ui-validation'; help.setAttribute('role', 'alert'); form.prepend(help); }
        help.textContent = 'Check the highlighted fields. ' + (control.labels?.[0]?.textContent || control.name || 'Field') + ': ' + control.validationMessage;
    }, true);
    document.addEventListener('input', event => event.target.removeAttribute?.('aria-invalid'));
    window.FFMUI = { update, enhance, notify, confirmAction, bookingDetails, importMapping, refreshing: false };
})();
