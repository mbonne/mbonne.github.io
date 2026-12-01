// Renders status.json into <div class="vs" data-src="..."></div>.
// Issues first (outage > degraded > unknown), then everything else A-Z.
// All feed text is inserted with textContent: vendor feeds are untrusted input.
(() => {
	const RANK = { outage: 0, degraded: 1, unknown: 2, operational: 3 };
	const LABEL = { outage: 'Outage', degraded: 'Degraded', unknown: 'No data', operational: 'Operational' };
	const STALE_MS = 15 * 60 * 1000;

	const el = (tag, cls, text) => {
		const e = document.createElement(tag);
		if (cls) e.className = cls;
		if (text != null) e.textContent = text;
		return e;
	};

	const ago = (iso) => {
		const s = Math.max(0, Math.round((Date.now() - new Date(iso)) / 1000));
		if (s < 60) return 'just now';
		if (s < 3600) return `${Math.round(s / 60)} min ago`;
		return `${Math.round(s / 3600)} h ago`;
	};

	const sortVendors = (vendors) =>
		[...vendors].sort((a, b) => (RANK[a.status] ?? 2) - (RANK[b.status] ?? 2) || a.name.localeCompare(b.name));

	// One open incident: title, state/components/time line, latest update, link to the vendor's page.
	function incident(i) {
		const box = el('div', 'vs-inc');
		box.append(el('p', 'vs-inc-title', i.title));
		const bits = [i.state, i.components?.join(', '), i.updated && `updated ${ago(i.updated)}`].filter(Boolean);
		if (bits.length) box.append(el('p', 'vs-inc-meta', bits.join(' · ')));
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

	function render(root, data) {
		const vendors = sortVendors(data.vendors);
		const issues = vendors.filter((v) => v.status !== 'operational');
		const worst = issues[0]?.status ?? 'operational';
		const stale = Date.now() - new Date(data.checked) > STALE_MS;

		const banner = el('div', `vs-banner vs-${worst}`);
		banner.append(
			el('span', 'vs-dot'),
			el('strong', null, issues.length ? `${issues.length} of ${vendors.length} services reporting issues` : 'All services operational'),
		);

		const list = el('ul', 'vs-list');
		for (const v of vendors) {
			const li = el('li', `vs-row vs-${v.status}`);
			const link = /^https?:\/\//i.test(v.url ?? ''); // only http(s) links; no url = plain text
			const name = el(link ? 'a' : 'span', 'vs-name', v.name);
			if (link) {
				name.href = v.url;
				name.rel = 'noopener';
				name.target = '_blank';
			}
			li.append(el('span', 'vs-dot'), name, el('span', 'vs-state', v.label ?? LABEL[v.status] ?? v.status));
			if (v.status !== 'operational') {
				if (v.incidents?.length) li.append(...v.incidents.map(incident));
				else li.append(el('p', 'vs-desc', v.description));
			}
			list.append(li);
		}

		const meta = el('p', 'vs-meta', `Checked ${ago(data.checked)} · refreshes every minute`);
		if (stale) meta.prepend(el('span', 'vs-stale', 'Data may be stale. '));
		root.replaceChildren(banner, list, meta);
		root.setAttribute('aria-busy', 'false');
	}

	async function load(root) {
		try {
			const res = await fetch(root.dataset.src, { cache: 'no-cache' });
			if (!res.ok) throw new Error(res.status);
			render(root, await res.json());
		} catch {
			const banner = el('div', 'vs-banner vs-unknown');
			banner.append(el('span', 'vs-dot'), el('strong', null, 'Status data unavailable. Try again shortly.'));
			root.replaceChildren(banner);
		}
	}

	for (const root of document.querySelectorAll('.vs[data-src]')) {
		load(root);
		setInterval(() => load(root), 60_000);
	}
})();
