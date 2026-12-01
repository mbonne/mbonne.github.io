// Renders status.json into <div class="vs" data-src="..." data-home="oceania"></div>.
// data-home (optional) pins a region: banner, sort order and rows answer "does this affect me?" first.
// Issues first (outage > degraded > unknown > elsewhere), then everything else A-Z.
// All feed text is inserted with textContent: vendor feeds are untrusted input.
(() => {
	const RANK = { outage: 0, degraded: 1, unknown: 2, elsewhere: 3, operational: 4 };
	const LABEL = { outage: 'Outage', degraded: 'Degraded', unknown: 'No data', operational: 'Operational', elsewhere: 'Degraded elsewhere' };
	const STALE_MS = 15 * 60 * 1000;
	// Tile map: rough geographic layout on a 4x2 grid (col, row). Not to scale, on purpose.
	const REGIONS = [
		{ id: 'north-america', name: 'North America', col: 1, row: 1 },
		{ id: 'europe', name: 'Europe', col: 2, row: 1 },
		{ id: 'asia', name: 'Asia', col: 3, row: 1, span: 2 },
		{ id: 'latin-america', name: 'Latin America', col: 1, row: 2 },
		{ id: 'africa', name: 'Africa', col: 2, row: 2 },
		{ id: 'middle-east', name: 'Middle East', col: 3, row: 2 },
		{ id: 'oceania', name: 'Oceania', col: 4, row: 2 },
	];
	const regionName = (id) => REGIONS.find((r) => r.id === id)?.name ?? id;
	const worse = (a, b) => ((RANK[a] ?? 2) <= (RANK[b] ?? 2) ? a : b);

	// Regions where a geo vendor reports real (coloured) problems.
	const problemRegions = (v) => Object.entries(v.regions ?? {}).filter(([, r]) => r.status !== 'operational').map(([id]) => id);

	// Status as seen from the home region. A geo vendor whose trouble is only in other
	// regions becomes "elsewhere". A non-operational geo vendor with no regional problems
	// (a product incident, e.g. Workers) is global and counts everywhere.
	function effective(v, home) {
		if (!home || !v.geo || v.status === 'operational') return v.status;
		const regional = problemRegions(v);
		if (!regional.length) return v.status;
		const here = v.regions[home];
		return here && here.status !== 'operational' ? here.status : 'elsewhere';
	}

	// Worst status per region across geo vendors; re-routes never colour a tile.
	function regionStatus(vendors) {
		const out = Object.fromEntries(REGIONS.map((r) => [r.id, 'operational']));
		for (const v of vendors.filter((v) => v.geo)) for (const [id, r] of Object.entries(v.regions ?? {})) if (id in out) out[id] = worse(out[id], r.status);
		return out;
	}

	const sortVendors = (vendors, home) =>
		[...vendors].sort((a, b) => (RANK[effective(a, home)] ?? 2) - (RANK[effective(b, home)] ?? 2) || a.name.localeCompare(b.name));

	const ago = (iso, now = Date.now()) => {
		const s = Math.max(0, Math.round((now - new Date(iso)) / 1000));
		if (s < 60) return 'just now';
		if (s < 3600) return `${Math.round(s / 60)} min ago`;
		if (s < 48 * 3600) return `${Math.round(s / 3600)} h ago`;
		return `${Math.round(s / 86400)} d ago`;
	};

	// Node test hook: no DOM, expose the pure parts and stop.
	if (typeof document === 'undefined') {
		globalThis.vendorStatusModel = { effective, regionStatus, sortVendors, problemRegions, ago };
		return;
	}

	const el = (tag, cls, text) => {
		const e = document.createElement(tag);
		if (cls) e.className = cls;
		if (text != null) e.textContent = text;
		return e;
	};

	// One open incident: title, state/components/time line, latest update, link to the vendor's page.
	function incident(i) {
		const box = el('div', 'vs-inc');
		box.append(el('p', 'vs-inc-title', i.title));
		const bits = [i.state, i.components?.join(', '), i.updated && `updated ${ago(i.updated)}`].filter(Boolean);
		if (bits.length) box.append(el('p', 'vs-inc-meta', bits.join(' \u00b7 ')));
		if (i.update) box.append(el('p', 'vs-inc-text', i.update));
		if (/^https?:\/\//i.test(i.link ?? '')) {
			const a = el('a', 'vs-inc-link', 'Full incident details');
			a.href = i.link;
			a.rel = 'noopener';
			a.target = '_blank';
			box.append(a);
		}
		return box;
	}

	// "4 of 13 sites degraded (SYD, MEL)" / "OK, 4 of 13 sites re-routed" / "OK".
	function regionText(r) {
		if (!r) return 'OK';
		const sites = r.sites?.length ? ` (${r.sites.join(', ')}${r.affected > r.sites.length ? ', ...' : ''})` : '';
		if (r.status !== 'operational') return `${r.affected} of ${r.total} sites ${LABEL[r.status]?.toLowerCase() ?? r.status}${sites}`;
		return r.rerouted ? `OK, ${r.rerouted} of ${r.total} sites re-routed` : 'OK';
	}

	function banner(vendors, home) {
		const issues = vendors.filter((v) => v.status !== 'operational');
		const local = home ? vendors.filter((v) => !['operational', 'elsewhere'].includes(effective(v, home))) : issues;
		const worst = local.reduce((w, v) => worse(w, effective(v, home)), issues.length ? 'elsewhere' : 'operational');
		const b = el('div', `vs-banner vs-${worst}`);
		const n = (k) => `${k} service${k === 1 ? '' : 's'}`;
		const text = home
			? `${regionName(home)}: ${local.length ? `${n(local.length)} with issues` : 'all operational'} \u00b7 Worldwide: ${issues.length} of ${vendors.length}`
			: issues.length
				? `${issues.length} of ${vendors.length} services reporting issues`
				: 'All services operational';
		b.append(el('span', 'vs-dot'), el('strong', null, text));
		return b;
	}

	// Tile map plus a detail panel for the selected region (home by default).
	function regionMap(vendors, home, state) {
		const geo = vendors.filter((v) => v.geo);
		if (!geo.length) return [];
		const status = regionStatus(vendors);
		const wrap = el('section', 'vs-map');
		wrap.setAttribute('aria-label', 'Status by region');
		const grid = el('div', 'vs-tiles');
		const detail = el('div', 'vs-region-detail');
		detail.setAttribute('aria-live', 'polite');

		const show = (id) => {
			state.selected = id;
			for (const t of grid.children) t.setAttribute('aria-pressed', String(t.dataset.region === id));
			const rows = geo.map((v) => {
				const p = el('p', `vs-region-line vs-${v.regions?.[id]?.status ?? 'operational'}`);
				p.append(el('span', 'vs-dot'), el('strong', null, `${v.name}: `), document.createTextNode(regionText(v.regions?.[id])));
				return p;
			});
			detail.replaceChildren(el('p', 'vs-region-title', regionName(id)), ...rows);
		};

		for (const r of REGIONS) {
			const t = el('button', `vs-tile vs-${status[r.id]}${r.id === home ? ' vs-home' : ''}`);
			t.type = 'button';
			t.dataset.region = r.id;
			t.style.gridColumn = `${r.col} / span ${r.span ?? 1}`;
			t.style.gridRow = String(r.row);
			const issues = geo.filter((v) => v.regions?.[r.id]?.status && v.regions[r.id].status !== 'operational').length;
			t.append(el('span', 'vs-dot'));
			if (r.id === home) t.append(el('span', 'vs-tile-home', 'Home'));
			t.append(el('span', 'vs-tile-name', r.name), el('span', 'vs-tile-state', issues ? `${issues} issue${issues === 1 ? '' : 's'}` : 'OK'));
			t.addEventListener('click', () => show(r.id));
			grid.append(t);
		}

		const global = vendors.filter((v) => !v.geo);
		const glob = el('p', 'vs-global');
		glob.append(el('span', 'vs-global-label', 'Global (no location data): '));
		global.forEach((v, i) => {
			const s = el('span', `vs-global-item vs-${v.status}`);
			s.append(el('span', 'vs-dot'), document.createTextNode(v.name));
			glob.append(s);
			if (i < global.length - 1) glob.append(document.createTextNode(' '));
		});

		wrap.append(grid, detail, glob);
		show(state.selected ?? home ?? REGIONS[0].id);
		return [wrap];
	}

	function row(v, home) {
		const eff = effective(v, home);
		const li = el('li', `vs-row vs-${eff}`);
		const link = /^https?:\/\//i.test(v.url ?? ''); // only http(s) links; no url = plain text
		const name = el(link ? 'a' : 'span', 'vs-name', v.name);
		if (link) {
			name.href = v.url;
			name.rel = 'noopener';
			name.target = '_blank';
		}
		const label = eff === 'elsewhere' ? LABEL.elsewhere : (v.label ?? LABEL[v.status] ?? v.status);
		li.append(el('span', 'vs-dot'), name, el('span', 'vs-state', label));
		if (v.status === 'operational') return li;

		const regional = problemRegions(v);
		if (home && v.geo && regional.length) {
			li.append(el('p', 'vs-desc vs-here', `${regionName(home)}: ${regionText(v.regions[home])}`));
			const away = regional.filter((id) => id !== home).map(regionName);
			if (away.length) li.append(el('p', 'vs-desc', `Elsewhere: ${away.join(', ')}`));
		}
		if (v.incidents?.length) li.append(...v.incidents.map(incident));
		else if (!regional.length) li.append(el('p', 'vs-desc', v.description));
		return li;
	}

	function render(root, data, state) {
		const home = root.dataset.home || null;
		const vendors = sortVendors(data.vendors, home);
		const list = el('ul', 'vs-list');
		list.append(...vendors.map((v) => row(v, home)));
		const meta = el('p', 'vs-meta', `Checked ${ago(data.checked)} \u00b7 refreshes every minute`);
		if (Date.now() - new Date(data.checked) > STALE_MS) meta.prepend(el('span', 'vs-stale', 'Data may be stale. '));
		root.replaceChildren(banner(vendors, home), ...regionMap(vendors, home, state), list, meta);
		root.setAttribute('aria-busy', 'false');
	}

	async function load(root, state) {
		try {
			const res = await fetch(root.dataset.src, { cache: 'no-cache' });
			if (!res.ok) throw new Error(res.status);
			render(root, await res.json(), state);
		} catch {
			const b = el('div', 'vs-banner vs-unknown');
			b.append(el('span', 'vs-dot'), el('strong', null, 'Status data unavailable. Try again shortly.'));
			root.replaceChildren(b);
		}
	}

	for (const root of document.querySelectorAll('.vs[data-src]')) {
		const state = {}; // keeps the selected region across the 60 s refresh
		load(root, state);
		setInterval(() => load(root, state), 60_000);
	}
})();
