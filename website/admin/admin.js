// Admin dashboard. All data comes from admin/api.php; user text is always inserted with textContent.
'use strict';

const API = 'api.php';
const CSRF = document.body.dataset.csrf;
const FIRST_PAGE = 7;
const MORE_PAGE = 50;
const lists = [];

function el(tag, attrs, ...children) {
	const node = document.createElement(tag);
	for (const [key, value] of Object.entries(attrs || {})) {
		if (value === null || value === undefined || value === false) continue;
		if (key === 'class') node.className = value;
		else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
		else node.setAttribute(key, value);
	}
	for (const child of children.flat()) {
		if (child === null || child === undefined || child === false) continue;
		node.append(child instanceof Node ? child : document.createTextNode(String(child)));
	}
	return node;
}

async function apiGet(params) {
	const res = await fetch(API + '?' + new URLSearchParams(params), { credentials: 'same-origin' });
	const data = await res.json();
	if (data.status !== 'ok') throw new Error(data.message || 'Fel från servern');
	return data;
}

async function apiPost(params) {
	const body = new URLSearchParams({ ...params, csrf: CSRF });
	const res = await fetch(API, { method: 'POST', body, credentials: 'same-origin' });
	const data = await res.json();
	if (data.status !== 'ok') throw new Error(data.message || 'Fel från servern');
	return data;
}

function shorten(text, max) {
	text = (text || '').replace(/\s+/g, ' ').trim();
	return text.length > max ? text.slice(0, max - 1) + '…' : text;
}

function day(datetime) {
	return datetime ? String(datetime).slice(0, 16) : '';
}

function formatBytes(n) {
	n = Number(n);
	if (n > 1e9) return (n / 1e9).toFixed(1).replace('.', ',') + ' GB';
	if (n > 1e6) return Math.round(n / 1e6) + ' MB';
	return Math.round(n / 1e3) + ' kB';
}

function badge(text, kind) {
	return el('span', { class: 'badge ' + (kind || '') }, text);
}

// Where a comment belongs, from its identifier: "123" = marker, "123-track" = GPX track, otherwise an info page
function commentTarget(identifier, url) {
	const id = String(identifier || '');
	if (url && url.includes('/gpx/#!info/')) return { label: 'GPX-info: ' + id, href: '/gpx/#!info/' + encodeURIComponent(id) };
	if (/^\d+$/.test(id)) return { label: 'Markör ' + id, href: '/#!marker/' + id + '/show' };
	const track = id.match(/^(\d+)-track$/);
	if (track) return { label: 'GPX-spår ' + track[1], href: '/gpx/#!track/' + track[1] };
	return { label: 'Info: ' + id, href: '/#!info/' + encodeURIComponent(id) };
}

function actionButton(label, kind, id, op, list) {
	return el('button', {
		class: 'action',
		onclick: async (event) => {
			event.stopPropagation();
			event.target.disabled = true;
			try {
				await apiPost({ do: kind, op, id });
				refreshAll();
			} catch (err) {
				alert(err.message);
				event.target.disabled = false;
			}
		}
	}, label);
}

function statusBadges(row) {
	const out = [];
	if (Number(row.status) < 0) out.push(badge('borttagen', 'removed'));
	else if (Number(row.status) === 0) out.push(badge('ej bekräftad', 'muted'));
	if (Number(row.flag) === 1) out.push(badge('flaggad', 'flag'));
	return out;
}

// One renderer per list type: summary line, details shown when the row is opened
const renderers = {
	markers: {
		summary: (r) => [
			el('span', { class: 'id' }, '#' + r.id),
			el('strong', {}, r.title || '(utan titel)'),
			' ', ...statusBadges(r),
			el('span', { class: 'text' }, shorten(r.description, 120)),
			el('span', { class: 'meta' }, [r.name, day(r.updatetime || r.createtime), r.count + ' visningar'].filter(Boolean).join(' · '))
		],
		details: (r, list) => [
			el('p', { class: 'full' }, r.description || ''),
			el('dl', {},
				el('dt', {}, 'Namn'), el('dd', {}, r.name || ''),
				el('dt', {}, 'E-post'), el('dd', {}, r.email || ''),
				el('dt', {}, 'Skapad'), el('dd', {}, day(r.createtime)),
				el('dt', {}, 'Ändrad'), el('dd', {}, day(r.updatetime)),
				el('dt', {}, 'Kommentarer'), el('dd', {}, r.comments ?? 0),
				el('dt', {}, 'Position'), el('dd', {}, Number(r.lat).toFixed(5) + ', ' + Number(r.lng).toFixed(5))
			),
			el('div', { class: 'actions' },
				el('a', { href: '/#!marker/' + r.id + '/show', target: '_blank', rel: 'noopener' }, 'Visa på kartan'),
				Number(r.status) < 0
					? actionButton('Återställ', 'marker', r.id, 'restore', list)
					: actionButton('Ta bort markören', 'marker', r.id, 'hide', list),
				Number(r.flag) === 1 && actionButton('Ta bort flaggan', 'marker', r.id, 'unflag', list)
			)
		]
	},
	comments: {
		summary: (r) => {
			const target = commentTarget(r.identifier, r.url);
			return [
				el('span', { class: 'id' }, '#' + r.id),
				el('strong', {}, r.name || '(anonym)'),
				' ', ...statusBadges(r),
				el('span', { class: 'text' }, shorten(r.comment, 140)),
				el('span', { class: 'meta' }, [target.label, day(r.createtime)].join(' · '))
			];
		},
		details: (r, list) => {
			const target = commentTarget(r.identifier, r.url);
			return [
				el('p', { class: 'full' }, r.comment || ''),
				r.flagmessage && el('p', { class: 'flagmsg' }, 'Anledning till flaggning: ', r.flagmessage),
				el('dl', {},
					el('dt', {}, 'Namn'), el('dd', {}, r.name || ''),
					el('dt', {}, 'E-post'), el('dd', {}, r.email || ''),
					el('dt', {}, 'Skriven'), el('dd', {}, day(r.createtime)),
					el('dt', {}, 'Gäller'), el('dd', {}, r.title || target.label)
				),
				el('div', { class: 'actions' },
					el('a', { href: target.href, target: '_blank', rel: 'noopener' }, 'Visa på sajten'),
					Number(r.status) !== 1
						? actionButton('Återställ', 'comment', r.id, 'restore', list)
						: actionButton('Ta bort kommentaren', 'comment', r.id, 'hide', list),
					Number(r.flag) === 1 && actionButton('Ta bort flaggan', 'comment', r.id, 'unflag', list)
				)
			];
		}
	},
	gpx: {
		summary: (r) => [
			el('span', { class: 'id' }, '#' + r.id),
			el('strong', {}, r.trackname || '(utan namn)'),
			' ', badge({ new: 'ny', inprogress: 'pågår', done: 'klar' }[r.status] || r.status, r.status === 'new' ? 'flag' : 'muted'),
			el('span', { class: 'text' }, shorten(r.description, 120)),
			el('span', { class: 'meta' }, [r.name, day(r.created), r.points + ' punkter', (r.comments || 0) + ' kommentarer'].filter(Boolean).join(' · '))
		],
		details: (r) => [
			el('p', { class: 'full' }, r.description || ''),
			el('dl', {},
				el('dt', {}, 'Namn'), el('dd', {}, r.name || ''),
				el('dt', {}, 'E-post'), el('dd', {}, r.email || ''),
				el('dt', {}, 'Uppladdad'), el('dd', {}, day(r.created))
			),
			el('div', { class: 'actions' },
				el('a', { href: '/gpx/#!track/' + r.id, target: '_blank', rel: 'noopener' }, 'Öppna spåret'),
				el('button', {
					class: 'action danger',
					onclick: async (event) => {
						event.stopPropagation();
						const comments = Number(r.comments || 0);
						const text = `Radera GPX-spåret "${r.trackname || '#' + r.id}" för gott?\n\n` +
							`Spåret, alla punkter, nålar och ${comments} kommentarer tas bort. Det går inte att ångra.`;
						if (!confirm(text)) return;
						event.target.disabled = true;
						try {
							await apiPost({ do: 'gpx', op: 'delete', id: r.id });
							refreshAll();
						} catch (err) {
							alert(err.message);
							event.target.disabled = false;
						}
					}
				}, 'Radera spåret'))
		]
	},
	users: {
		summary: (r) => [
			el('span', { class: 'id' }, '#' + r.id),
			el('strong', {}, r.username || '(inget namn)'),
			' ', Number(r.verified) ? null : badge('ej verifierad', 'muted'),
			Number(r.status) !== 0 ? badge('spärrad', 'removed') : null,
			el('span', { class: 'text' }, r.email || ''),
			el('span', { class: 'counts' },
				el('span', { title: 'Aktiva markörer' }, r.markers + ' markörer'),
				el('span', { title: 'Synliga kommentarer' }, r.comments + ' kommentarer'),
				el('span', { title: 'GPX-spår' }, r.tracks + ' spår')),
			el('span', { class: 'meta' }, 'Registrerad ' + day(r.registered) + (r.last_login ? ' · senast inloggad ' + day(r.last_login) : ''))
		],
		details: (r) => [
			el('div', { class: 'actions' },
				Number(r.markers) > 0 && el('button', { class: 'action', onclick: () => showMarkersFor(r.email) }, 'Visa markörerna'),
				Number(r.comments) > 0 && el('button', { class: 'action', onclick: () => showCommentsFor(r.email) }, 'Visa kommentarerna'))
		]
	}
};

renderers.tileclients = {
	summary: (r) => [
		el('strong', { class: 'ip' }, r.ip),
		el('span', { class: 'text' }, shorten(r.agent, 110)),
		el('span', { class: 'counts' }, el('span', {}, Number(r.requests).toLocaleString('sv-SE') + ' tiles'), el('span', {}, formatBytes(r.bytes)))
	],
	details: (r) => [el('p', { class: 'full' }, r.agent)]
};

const claimStatus = { 0: ['väntar på e-post', 'muted'], 1: ['e-post bekräftad', 'flag'], 2: ['godkänd', ''], 3: ['avslagen', 'removed'] };
const orgTypes = { forening: 'Förening', kommun: 'Kommun', lansstyrelse: 'Länsstyrelse', foretag: 'Företag', annan: 'Annan' };

renderers.trailclaims = {
	summary: (r) => [
		el('span', { class: 'id' }, '#' + r.id),
		el('strong', {}, r.org_name),
		' ', Number(r.expired) ? badge('länken har gått ut', 'removed') : badge(...claimStatus[r.status] || [String(r.status)]),
		el('span', { class: 'text' }, 'vill förvalta ' + r.area_name),
		el('span', { class: 'meta' }, [r.org_email, r.username, day(r.createtime)].filter(Boolean).join(' · '))
	],
	details: (r) => [
		r.message && el('p', { class: 'full' }, r.message),
		el('dl', {},
			el('dt', {}, 'Område'), el('dd', {}, el('a', { href: '/trailarea/' + encodeURIComponent(r.slug), target: '_blank', rel: 'noopener' }, r.area_name)),
			el('dt', {}, 'Organisation'), el('dd', {}, r.org_name + ' (' + (orgTypes[r.org_type] || r.org_type) + ')'),
			el('dt', {}, 'E-post'), el('dd', {}, r.org_email, Number(r.status) >= 1 && r.confirmed_at ? ' (bekräftad ' + day(r.confirmed_at) + ')' : ' (ej bekräftad)'),
			el('dt', {}, 'Webbsida'), el('dd', {}, r.website ? el('a', { href: r.website, target: '_blank', rel: 'noopener nofollow' }, r.website) : ''),
			el('dt', {}, 'Konto'), el('dd', {}, (r.username || '') + (r.user_email ? ' <' + r.user_email + '>' : '')),
			r.handled_at && el('dt', {}, 'Hanterad'),
			r.handled_at && el('dd', {}, day(r.handled_at) + (r.handled_by_name ? ' av ' + r.handled_by_name : ''))
		),
		Number(r.status) < 2 && claimActions(r)
	]
};

// Approve or reject a request, with an optional message that is mailed to the applicant
function claimActions(r) {
	const note = el('textarea', { rows: 2, placeholder: 'Meddelande till den som skickade förfrågan (frivilligt, skickas med mejlet)' });
	note.addEventListener('click', (event) => event.stopPropagation());
	const send = (op) => el('button', { class: 'action', onclick: async (event) => {
		event.stopPropagation();
		event.target.disabled = true;
		try { await apiPost({ do: 'trailclaim', op, id: r.id, message: note.value.trim() }); refreshAll(); }
		catch (err) { alert(err.message); event.target.disabled = false; }
	} }, op === 'approve' ? 'Godkänn' : 'Avslå');
	const confirmed = Number(r.status) === 1;
	return el('div', { class: 'claimActions' },
		el('p', { class: 'hint' }, confirmed
			? 'Kontrollera att e-postadressen hör till organisationen, till exempel att den står på deras webbsida. Godkänn gör kontot till förvaltare och låser området för andra. Den som skickade förfrågan får ett mejl.'
			: Number(r.expired)
				? 'Länken i mejlet har gått ut utan att adressen bekräftades. Organisationen kan skicka en ny förfrågan.'
				: 'Väntar på att organisationen klickar på länken i mejlet. Förfrågan kan godkännas först när adressen är bekräftad.'),
		note,
		el('div', { class: 'actions' }, confirmed && send('approve'), send('reject')));
}

const reportStatus = { 1: ['öppen', 'flag'], 2: ['rättad', ''], 3: ['avslagen', 'removed'] };

renderers.trailreports = {
	summary: (r) => [
		el('span', { class: 'id' }, '#' + r.id),
		el('strong', {}, r.reason),
		' ', badge(...reportStatus[r.status] || [String(r.status)]),
		Number(r.status) === 1 && r.gone_at && badge('borta från kartan', ''),
		r.proposal.length > 0 && badge('ny led ritad', 'muted'),
		el('span', { class: 'text' }, shorten(r.comment, 140)),
		el('span', { class: 'meta' }, [r.kommun, r.trail_name, r.length_m + ' m', r.role, day(r.confirmed_at || r.createtime)].filter(Boolean).join(' · '))
	],
	details: (r) => [
		r.comment && el('p', { class: 'full' }, r.comment),
		reportMap(r.line, r.proposal),
		r.proposal.length > 0 && el('p', { class: 'hint' }, 'Rött: den felaktiga sträckan. Blått: var leden ska gå enligt den som rapporterade.'),
		el('dl', {},
			el('dt', {}, 'Rapporterad av'), el('dd', {}, [r.name, r.email].filter(Boolean).join(', ') || '(raderat konto)', ' (' + r.role + ')'),
			el('dt', {}, 'Leder i OSM'), el('dd', {}, r.way_ids.flatMap((id) => [
				el('a', { href: 'https://www.openstreetmap.org/way/' + id, target: '_blank', rel: 'noopener' }, String(id)), ' ',
				el('a', { href: `https://www.openstreetmap.org/edit?way=${id}#map=16/${r.lat}/${r.lng}`, target: '_blank', rel: 'noopener' }, '(redigera)'), ' '])),
			r.gone_at && el('dt', {}, 'Borta från kartan'), r.gone_at && el('dd', {}, 'sedan ' + day(r.gone_at)),
			r.handled_at && el('dt', {}, 'Hanterad'), r.handled_at && el('dd', {}, day(r.handled_at) + (r.handled_by_name ? ' av ' + r.handled_by_name : '')),
			r.note && el('dt', {}, 'Meddelande'), r.note && el('dd', {}, r.note)
		),
		el('div', { class: 'actions' }, el('button', { class: 'action', onclick: (event) => { event.stopPropagation(); openInJosm(r); } }, 'Öppna i JOSM'),
			el('button', { class: 'action', onclick: (event) => { event.stopPropagation(); downloadGpx(r); } }, 'Ladda ner GPX')),
		reportActions(r)
	]
};

// Loads the area around the reported stretches in JOSM and selects the trails, through JOSM's remote control.
// The reported stretches and the drawn trail go in layers of their own, which can't be uploaded.
async function openInJosm(r) {
	const points = r.line.flat().concat(r.proposal);
	const lats = points.map((p) => p[0]);
	const lngs = points.map((p) => p[1]);
	const params = new URLSearchParams({
		// The trails need their own layer too, or JOSM could load them into one of the others
		new_layer: 'true',
		left: (Math.min(...lngs) - 0.004).toFixed(6),
		right: (Math.max(...lngs) + 0.004).toFixed(6),
		bottom: (Math.min(...lats) - 0.002).toFixed(6),
		top: (Math.max(...lats) + 0.002).toFixed(6),
		select: r.way_ids.map((id) => 'way' + id).join(',')
	});
	const commands = ['load_and_zoom?' + params, josmLayer('Ska tas bort, rapport ' + r.id, simplified(r.line), 'Ta bort')];
	if (r.proposal.length) commands.push(josmLayer('Ritad led, rapport ' + r.id, [r.proposal], 'Ny led'));
	try {
		for (const command of commands) {
			const res = await fetch('http://127.0.0.1:8111/' + command);
			if (!res.ok) {
				alert('JOSM svarade med ett fel: ' + (await res.text()).replace(/<[^>]*>/g, ' ').trim().slice(0, 300));
				return;
			}
		}
	} catch (err) {
		alert('Fick ingen kontakt med JOSM.\n\nStarta JOSM på den här datorn och slå på fjärrstyrning (Remote Control) i inställningarna. ' +
			'Om webbläsaren frågar om sidan får ansluta till enheter eller appar på datorn, välj Tillåt.');
	}
}

// The command that adds lines as a layer. Their ends are named, so they can be seen in JOSM.
function josmLayer(name, lines, label) {
	let id = 0;
	let nodes = '';
	let ways = '';
	lines.forEach((line, n) => {
		const number = lines.length > 1 ? ' ' + (n + 1) : '';
		let refs = '';
		line.forEach((p, i) => {
			const end = i === 0 ? 'från' : i === line.length - 1 ? 'till' : '';
			nodes += `<node id="-${++id}" lat="${p[0]}" lon="${p[1]}"` + (end ? `><tag k="name" v="${label}${number}: ${end}"/></node>` : '/>');
			refs += `<nd ref="-${id}"/>`;
		});
		ways += `<way id="-${++id}">${refs}<tag k="name" v="${label}${number}"/></way>`;
	});
	return 'load_data?new_layer=true&upload_policy=never&download_policy=never&layer_name=' + encodeURIComponent(name) +
		'&data=' + encodeURIComponent('<osm version="0.6">' + nodes + ways + '</osm>');
}

// Lines with fewer points, since they are sent to JOSM in an address. Starts at about a metre from the real line.
function simplified(lines) {
	const crs = L.CRS.EPSG3857;
	for (let tolerance = 2; ; tolerance *= 2) {
		const result = lines.map((line) => L.LineUtil.simplify(line.map((p) => crs.project(L.latLng(p))), tolerance)
			.map((point) => crs.unproject(point)).map((ll) => [+ll.lat.toFixed(6), +ll.lng.toFixed(6)]));
		if (result.flat().length <= 800 || tolerance > 100) return result;
	}
}

// The reported stretches, with waypoints at their ends, and the drawn trail as tracks
function downloadGpx(r) {
	const lines = r.line.map((line, i) => ['Ta bort' + (r.line.length > 1 ? ' ' + (i + 1) : ''), line]);
	const waypoint = (p, name) => `<wpt lat="${p[0]}" lon="${p[1]}"><name>${name}</name></wpt>\n`;
	const track = ([name, line]) => `<trk><name>${name}</name><trkseg>` + line.map((p) => `<trkpt lat="${p[0]}" lon="${p[1]}"/>`).join('') + '</trkseg></trk>\n';
	const gpx = '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="skoterleder.org" xmlns="http://www.topografix.com/GPX/1/1">\n' +
		lines.map(([name, line]) => waypoint(line[0], name + ': från') + waypoint(line[line.length - 1], name + ': till')).join('') +
		lines.concat(r.proposal.length ? [['Ny led', r.proposal]] : []).map(track).join('') + '</gpx>\n';
	const url = URL.createObjectURL(new Blob([gpx], { type: 'application/gpx+xml' }));
	el('a', { href: url, download: `led-rapport-${r.id}.gpx` }).click();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// The reported stretch on a small map, and where the trail should go if that was drawn
function reportMap(line, proposal) {
	const div = el('div', { class: 'reportmap' });
	// The size is known only when the row is in the page
	requestAnimationFrame(() => {
		if (!div.isConnected) return;
		const map = L.map(div, { scrollWheelZoom: false });
		L.tileLayer('https://tiles.skoterleder.org/tiles/{z}/{x}/{y}.png', { maxZoom: 16, maxNativeZoom: 14, attribution: '© OpenStreetMap, Skoterleder.org' }).addTo(map);
		const bounds = L.polyline(line, { color: '#e00000', weight: 6, opacity: 0.8 }).addTo(map).getBounds();
		if (proposal.length) bounds.extend(L.polyline(proposal, { color: '#0090c0', weight: 5 }).addTo(map).getBounds());
		map.fitBounds(bounds, { padding: [30, 30], maxZoom: 15 });
	});
	return div;
}

function reportActions(r) {
	const open = Number(r.status) === 1;
	const note = el('textarea', { rows: 2, placeholder: 'Meddelande till den som rapporterade (frivilligt, skickas med mejlet)' });
	const send = (op, label) => el('button', { class: 'action', onclick: async (event) => {
		event.stopPropagation();
		event.target.disabled = true;
		try { await apiPost({ do: 'trailreport', op, id: r.id, message: note.value.trim() }); refreshAll(); }
		catch (err) { alert(err.message); event.target.disabled = false; }
	} }, label);
	if (!open) return el('div', { class: 'actions' }, send('reopen', 'Öppna igen'));
	return el('div', { class: 'claimActions' },
		el('p', { class: 'hint' }, 'Kontrollera uppgifterna och rätta leden i OpenStreetMap först. Den som rapporterade får ett mejl när du väljer Rättad eller Avslå.'),
		note,
		el('div', { class: 'actions' }, send('fixed', 'Rättad'), send('rejected', 'Avslå')));
}

const feeTypes = { unknown: 'Vet ej', none: 'Ingen ledavgift', voluntary: 'Frivillig', required: 'Obligatorisk' };
const historyActions = { create: 'skapade', edit: 'ändrade', restore: 'återställde', verify: 'verifierade', unverify: 'tog bort verifieringen',
	hide: 'dolde', unhide: 'visade igen', lock: 'låste', unlock: 'låste upp', manager: 'ändrade förvaltare' };

renderers.trailhistory = {
	summary: (r) => [
		el('strong', {}, r.area_name),
		' ',
		Number(r.fee_changed) ? badge('ledavgift ändrad', Number(r.verified) ? '' : 'flag') : null,
		Number(r.links_changed) ? badge('länkar ändrade', Number(r.verified) ? '' : 'flag') : null,
		el('span', { class: 'text' }, [(r.username || 'okänd') + ' ' + (historyActions[r.action] || r.action) + ' (version ' + r.version + ')',
			r.comment ? '"' + shorten(r.comment, 80) + '"' : ''].filter(Boolean).join(': ')),
		el('span', { class: 'meta' }, day(r.createtime))
	],
	details: (r) => [
		Number(r.fee_changed) && el('dl', {},
			el('dt', {}, 'Ledavgift före'), el('dd', {}, [feeTypes[r.prev_fee_type], r.prev_trail_fee].filter(Boolean).join(': ') || '–'),
			el('dt', {}, 'Ledavgift nu'), el('dd', {}, [feeTypes[r.fee_type], r.trail_fee].filter(Boolean).join(': ') || '–'),
			(r.membership || r.prev_membership) && el('dt', {}, 'Medlemskap före'), (r.membership || r.prev_membership) && el('dd', {}, r.prev_membership || '–'),
			(r.membership || r.prev_membership) && el('dt', {}, 'Medlemskap nu'), (r.membership || r.prev_membership) && el('dd', {}, r.membership || '–')),
		Number(r.links_changed) && el('dl', {},
			el('dt', {}, 'Länkar'), el('dd', {}, [r.link1, r.link2, r.link3].filter(Boolean).join(' · ') || '–')),
		el('div', { class: 'actions' },
			el('a', { href: '/trailarea/' + encodeURIComponent(r.slug), target: '_blank', rel: 'noopener' }, 'Öppna sidan och historiken'))
	]
};

renderers.trailareas = {
	summary: (r) => [
		el('span', { class: 'id' }, '#' + r.id),
		el('strong', {}, r.name),
		' ',
		Number(r.status) !== 1 ? badge('dold', 'removed') : null,
		r.type && r.type !== 'trail' ? badge(r.type === 'freeride' ? 'friåkning' : r.type, 'muted') : null,
		Number(r.verified) ? badge('verifierad: ' + (r.org_name || ''), '') : null,
		Number(r.locked) ? badge('låst', 'flag') : null,
		Number(r.open_claims) > 0 ? badge(r.open_claims + ' förfrågan', 'flag') : null,
		el('span', { class: 'text' }, shorten(r.description, 120)),
		el('span', { class: 'meta' }, ['version ' + r.version, r.km ? r.km + ' km' : '',
			'ändrad ' + day(r.updated || r.createtime) + (r.updated_by_name ? ' av ' + r.updated_by_name : '')].filter(Boolean).join(' · '))
	],
	details: (r) => {
		const input = el('input', { type: 'text', placeholder: 'Användarnamn eller e-post' });
		return [
			el('dl', {},
				el('dt', {}, 'Skapad'), el('dd', {}, day(r.createtime) + (r.created_by_name ? ' av ' + r.created_by_name : '')),
				el('dt', {}, 'Organisation'), el('dd', {}, r.org_name ? r.org_name + ' (' + (orgTypes[r.org_type] || r.org_type || '') + ') ' + (r.org_email || '') : '–'),
				el('dt', {}, 'Förvaltare'), el('dd', {}, r.managers.length ? r.managers.map((m) => el('span', { class: 'manager' },
					(m.username || m.email || ('#' + m.user_id)) + ' ',
					el('button', { class: 'link', onclick: async (event) => {
						event.stopPropagation();
						try { await apiPost({ do: 'trailmanager', op: 'remove', id: r.id, user_id: m.user_id }); refreshAll(); }
						catch (err) { alert(err.message); }
					} }, 'ta bort'))) : 'inga')
			),
			el('div', { class: 'actions' },
				input,
				el('button', { class: 'action', onclick: async (event) => {
					event.stopPropagation();
					try { await apiPost({ do: 'trailmanager', op: 'add', id: r.id, user: input.value.trim() }); refreshAll(); }
					catch (err) { alert(err.message); }
				} }, 'Lägg till förvaltare')),
			el('div', { class: 'actions' },
				el('a', { href: '/trailarea/' + encodeURIComponent(r.slug), target: '_blank', rel: 'noopener' }, 'Öppna sidan'),
				Number(r.locked) ? actionButton('Lås upp', 'trailarea', r.id, 'unlock') : actionButton('Lås', 'trailarea', r.id, 'lock'),
				Number(r.verified) && actionButton('Ta bort verifieringen', 'trailarea', r.id, 'unverify'),
				Number(r.status) !== 1 ? actionButton('Visa igen', 'trailarea', r.id, 'unhide') : actionButton('Dölj området', 'trailarea', r.id, 'hide'))
		];
	}
};

// Jump to the marker or comment list, searching for one account's e-mail
function showListFor(sectionId, email) {
	const list = lists.find((l) => l.root.closest('section').id === sectionId && !l.fixed);
	list.search.value = email;
	list.q = email;
	list.load();
	document.getElementById(sectionId).scrollIntoView();
}
const showMarkersFor = (email) => showListFor('markorer', email);
const showCommentsFor = (email) => showListFor('kommentarer', email);

class List {
	constructor(root) {
		this.root = root;
		this.kind = root.dataset.do;
		this.filter = root.dataset.filter || '';
		this.fixed = root.dataset.fixed === '1';
		this.shared = root.dataset.shared === '1'; // search and filter come from the section's own bar
		this.cat = root.dataset.cat || '';
		this.q = '';
		this.sort = '';
		this.rows = [];
		this.total = 0;
		this.build();
	}

	build() {
		const head = el('div', { class: 'listhead' }, el('h3', {}, this.root.dataset.title));
		this.count = el('span', { class: 'count' });
		head.append(this.count);
		this.root.append(head);

		if (!this.fixed && !this.shared) {
			const bar = el('div', { class: 'filters' });
			this.search = el('input', { type: 'search', placeholder: 'Sök… (flera alternativ med |, id-nummer för en markör)' });
			let timer;
			this.search.addEventListener('input', () => {
				clearTimeout(timer);
				timer = setTimeout(() => { this.q = this.search.value.trim(); this.load(); }, 300);
			});
			bar.append(this.search);

			if (this.root.dataset.filters) {
				for (const pair of this.root.dataset.filters.split(',')) {
					const [value, label] = pair.split(':');
					const button = el('button', {
						class: value === this.filter ? 'active' : '',
						onclick: () => {
							bar.querySelectorAll('button[data-filter]').forEach((b) => b.classList.remove('active'));
							button.classList.add('active');
							this.filter = value;
							this.load();
						},
						'data-filter': value
					}, label);
					bar.append(button);
				}
			}
			if (this.root.dataset.sorts) {
				const select = el('select', { title: 'Sortering' });
				for (const pair of this.root.dataset.sorts.split(',')) {
					const [value, label] = pair.split(':');
					select.append(el('option', { value }, 'Sortera: ' + label));
				}
				this.sort = select.value;
				select.addEventListener('change', () => { this.sort = select.value; this.load(); });
				bar.append(select);
			}
			if (this.root.dataset.presets) {
				bar.append(el('button', {
					class: 'preset',
					title: this.root.dataset.presets.split('|').join(', '),
					onclick: () => {
						this.search.value = this.root.dataset.presets;
						this.q = this.search.value;
						this.load();
					}
				}, 'Möjligen privat (hem, bor …)'));
			}
			this.root.append(bar);
		}

		this.body = el('ul', { class: 'rows' });
		this.more = el('div', { class: 'more' });
		this.root.append(this.body, this.more);
	}

	params(offset, limit) {
		return { do: this.kind, cat: this.cat, filter: this.filter, sort: this.sort, q: this.q, offset, limit };
	}

	async load() {
		const token = (this.token = {});
		try {
			const data = await apiGet(this.params(0, Math.max(FIRST_PAGE, this.keep || 0)));
			if (token !== this.token) return;
			this.keep = 0;
			this.rows = data.rows;
			this.total = data.total;
			if (data.summary) this.root.dispatchEvent(new CustomEvent('summary', { detail: data.summary }));
			this.render();
		} catch (err) {
			this.body.replaceChildren(el('li', { class: 'error' }, err.message));
		}
	}

	async loadMore(limit) {
		const data = await apiGet(this.params(this.rows.length, limit));
		this.rows = this.rows.concat(data.rows);
		this.total = data.total;
		this.render();
	}

	render() {
		const renderer = renderers[this.kind];
		this.count.textContent = this.total ? `visar ${this.rows.length} av ${this.total}` : '';
		this.body.replaceChildren(...this.rows.map((row) => {
			const li = el('li', { class: renderer.details ? 'row openable' : 'row' }, el('div', { class: 'summary' }, renderer.summary(row)));
			if (renderer.details) {
				li.addEventListener('click', (event) => {
					if (event.target.closest('a, button, .details')) return;
					const open = li.querySelector('.details');
					if (open) open.remove();
					else li.append(el('div', { class: 'details' }, renderer.details(row, this)));
				});
			}
			return li;
		}));
		if (!this.rows.length) this.body.append(el('li', { class: 'empty' }, 'Inget att visa.'));

		this.more.replaceChildren();
		const left = this.total - this.rows.length;
		if (left > 0) {
			this.more.append(el('button', { onclick: () => this.loadMore(MORE_PAGE) }, `Visa ${Math.min(MORE_PAGE, left)} till`));
			if (left > MORE_PAGE) {
				this.more.append(el('button', { onclick: () => this.loadMore(left) }, `Visa alla (${this.total})`));
			}
		}
		if (this.rows.length > FIRST_PAGE) {
			this.more.append(el('button', { class: 'link', onclick: () => { this.rows = this.rows.slice(0, FIRST_PAGE); this.render(); } }, 'Visa färre'));
		}
	}
}

// Scrolls to a part of the page, after pressing one of its buttons if given
function jumpTo(target, button) {
	if (button) document.querySelector(button).click();
	document.querySelector(target).scrollIntoView({ block: 'start' });
}

// Shows a section's list with the given filter and an empty search, so it matches the number in the overview
function jumpToList(section, filter) {
	const root = document.querySelector(section);
	const input = root.querySelector('input[type=search]');
	input.value = '';
	for (const list of lists) if (root.contains(list.root)) list.q = '';
	jumpTo(section, `${section} button[data-filter="${filter}"]`);
}

async function loadOverview() {
	const data = await apiGet({ do: 'overview' });
	const c = data.counts;
	const tiles = [
		['Aktiva just nu', c.activeNow, () => jumpTo('#besokare', '#locdays [data-days="1"]')],
		['Besökare idag', c.visitorsToday, () => jumpTo('#besok', '#visitperiod [data-period=day]')],
		['Sidvisningar idag', c.viewsToday, () => jumpTo('.toplist[data-kind=pages]', '.toplist[data-kind=pages] [data-days="1"]')],
		['Besökare 30 dagar', c.visitors30, () => jumpTo('#besok', '#visitperiod [data-period=day]')],
		['Aktiva markörer', c.markers, () => jumpToList('#markorer', 'active')],
		['Nya markörer 7 dagar', c.markersNew, () => jumpToList('#markorer', 'new')],
		['Nya kommentarer 7 dagar', c.commentsNew, () => jumpToList('#kommentarer', 'new')],
		['Nya konton 7 dagar', c.usersNew, () => jumpToList('#konton', 'new')],
		['Inloggade i appen 30 dagar', c.appUsers, () => jumpToList('#konton', 'app')],
		['Flaggade markörer', c.markersFlagged, () => jumpTo('#hantera [data-do=markers]'), true],
		['Flaggade kommentarer', c.commentsFlagged, () => jumpTo('#hantera [data-do=comments]'), true],
		['GPX att granska', c.gpxNew, () => jumpTo('#hantera [data-do=gpx]'), true],
		['Fel leder att granska', c.trailReports, () => jumpTo('#hantera [data-do=trailreports]'), true]
	];
	document.getElementById('kpis').replaceChildren(...tiles.map(([label, value, open, todo]) =>
		el('button', { class: 'tile' + (todo && value > 0 ? ' alert' : ''), onclick: open }, el('div', { class: 'value' }, value === null ? '–' : value.toLocaleString('sv-SE')), el('div', { class: 'label' }, label))));

}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const number = (n) => Number(n).toLocaleString('sv-SE');
const percent = (n, of) => (of ? Math.round((100 * n) / of) : 0) + ' %';
const PERIOD_TITLES = { day: 'Besökare per dag, 30 dagar', week: 'Besökare per vecka, 26 veckor', month: 'Besökare per månad, 24 månader' };

async function loadVisits(period) {
	document.getElementById('visittitle').textContent = PERIOD_TITLES[period];
	const bars = document.getElementById('visitbars');
	const table = document.getElementById('visittable');
	let data;
	try {
		data = await apiGet({ do: 'visits', period });
	} catch (err) {
		bars.replaceChildren(el('p', { class: 'error' }, err.message));
		table.replaceChildren();
		return;
	}
	const rows = data.rows.map((r) => {
		const row = { period: r.period };
		for (const key of ['visitors', 'views', 'mobile', 'android', 'ios', 'other']) row[key] = Number(r[key]);
		return row;
	});
	const short = (p) => period === 'day' ? Number(p.slice(8)) + '/' + Number(p.slice(5, 7)) : period === 'week' ? p.slice(5) : MONTHS[Number(p.slice(5)) - 1];
	if (rows.length) barChart(bars, rows, short);
	else bars.replaceChildren(el('p', { class: 'empty' }, 'Inga besök räknade än.'));

	table.replaceChildren(
		el('tr', {}, el('th', { colspan: 5 }), el('th', { colspan: 2, class: 'group' }, 'Av mobilerna')),
		el('tr', {}, [period === 'day' ? 'Dag' : 'Period', 'Besökare', 'Visningar', 'Dator', 'Mobil', 'iPhone', 'Android'].map((h) => el('th', {}, h))),
		...rows.slice().reverse().slice(0, 7).map((r) => {
			// Visits from before the type of phone was stored have no such share
			const phones = r.android + r.ios + r.other;
			const share = (n) => phones ? percent(n, phones) : '–';
			return el('tr', {}, [period === 'day' ? short(r.period) : r.period, number(r.visitors), number(r.views),
				percent(r.visitors - r.mobile, r.visitors), percent(r.mobile, r.visitors), share(r.ios), share(r.android)].map((v) => el('td', {}, v)));
		}));
	showDevices(data.devices);
}

// Last 30 days: computer or mobile as shares of all visitors, then iPhone and Android as shares of the mobiles
function showDevices(d) {
	const box = document.getElementById('devices');
	const group = (title, items) => {
		const sum = items.reduce((a, [, n]) => a + n, 0);
		return [el('h4', {}, title), ...(sum ? items.map(([label, n]) =>
			el('div', { class: 'hbar' }, el('span', {}, label),
				el('div', {}, el('div', { class: 'fill', style: `width:${(100 * n) / sum}%` })),
				el('span', { class: 'meta' }, el('strong', {}, percent(n, sum)), ' ' + number(n))))
			: [el('p', { class: 'empty' }, 'Inget räknat än.')])];
	};
	const mobile = Number(d.mobile), other = Number(d.other);
	const phones = [['iPhone/iPad', Number(d.ios)], ['Android', Number(d.android)]];
	if (other) phones.push(['Annan mobil', other]);
	box.replaceChildren(
		el('div', {}, group('Alla besökare', [['Dator', Number(d.visitors) - mobile], ['Mobil', mobile]])),
		el('div', {}, group('Av mobilerna', phones),
			d.since && el('p', { class: 'meta' }, 'iPhone och Android räknas sedan ' + d.since + '.')));
}

// Checked for contrast between neighbours with colour-blind vision
const LAYER_COLORS = { tiles: '#2a78d6', overlay: '#eb6834', info: '#1baf7a', topo: '#4a3aa7' };
const EXTRA_COLORS = ['#c0392b', '#16a2b8', '#7f8c8d'];
const SVG_NS = 'http://www.w3.org/2000/svg';

function svg(tag, attrs, ...children) {
	const node = document.createElementNS(SVG_NS, tag);
	for (const [key, value] of Object.entries(attrs || {})) node.setAttribute(key, value);
	for (const child of children) node.append(child instanceof Node ? child : document.createTextNode(String(child)));
	return node;
}

// Draws a chart in real pixels for the container's width, and again when the width changes, so text is never stretched
const chartDraw = new WeakMap();
const chartResize = new ResizeObserver((entries) => {
	for (const { target } of entries) {
		const chart = chartDraw.get(target);
		if (chart && Math.round(target.clientWidth) !== chart.width) renderChart(target);
	}
});
function renderChart(container) {
	const chart = chartDraw.get(container);
	chart.width = Math.round(container.clientWidth);
	if (chart.width > 0) chart.draw(chart.width);
}
function setChart(container, draw) {
	chartDraw.set(container, { draw, width: 0 });
	renderChart(container);
	chartResize.observe(container);
}

// Round axis values (1, 2 or 5 times a power of ten), about four steps
function axisSteps(max) {
	const raw = Math.max(1, max) / 4;
	const power = 10 ** Math.floor(Math.log10(raw));
	const step = Math.max(1, [1, 2, 5, 10].map((f) => f * power).find((s) => s >= raw));
	const values = [];
	for (let v = 0; v < max + step; v += step) values.push(v);
	return values;
}

// The frame both charts share: y axis, x labels that fit, and a tooltip that follows the mouse or finger.
// labels: [[index, text]], x: index -> pixel, tip: index -> content. Returns the svg and the y scale.
function chartFrame(container, { width, max, count, area, labels, tip }) {
	const H = 220, B = 24, T = 10;
	const steps = axisSteps(max);
	const top = steps[steps.length - 1];
	const L = 12 + 7 * number(top).length;
	const { x, indexAt } = area(L, width - 8);
	const y = (v) => T + (H - T - B) * (1 - v / top);
	const chart = svg('svg', { viewBox: `0 0 ${width} ${H}`, width, height: H, class: 'chartsvg' });
	for (const v of steps) {
		chart.append(svg('line', { x1: L, x2: width, y1: y(v), y2: y(v), class: v ? 'grid' : 'base' }),
			svg('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end' }, number(v)));
	}
	// Leave out labels evenly when they don't fit
	const longest = Math.max(1, ...labels.map(([, text]) => String(text).length));
	const gap = labels.length > 1 ? Math.abs(x(labels[1][0]) - x(labels[0][0])) : width;
	const every = Math.max(1, Math.ceil((longest * 6.5 + 10) / gap));
	labels.forEach(([i, text], n) => {
		// Counted from the end, so the latest period always has a label
		if ((labels.length - 1 - n) % every) return;
		const half = longest * 3.3;
		chart.append(svg('text', { x: Math.min(width - half, Math.max(L + half - 6, x(i))), y: H - 6, 'text-anchor': 'middle' }, text));
	});

	const marker = svg('line', { y1: T, y2: H - B, class: 'cursor', visibility: 'hidden' });
	chart.append(marker);
	const tooltip = el('div', { class: 'charttip', hidden: 'hidden' });
	const show = (event) => {
		const i = Math.min(count - 1, Math.max(0, indexAt(event.clientX - chart.getBoundingClientRect().left)));
		marker.setAttribute('x1', x(i));
		marker.setAttribute('x2', x(i));
		marker.setAttribute('visibility', 'visible');
		tooltip.replaceChildren(...tip(i));
		tooltip.hidden = false;
		tooltip.style.left = Math.min(width - tooltip.offsetWidth, Math.max(0, x(i) + (x(i) > width / 2 ? -tooltip.offsetWidth - 10 : 10))) + 'px';
	};
	const hide = () => { tooltip.hidden = true; marker.setAttribute('visibility', 'hidden'); };
	chart.addEventListener('pointermove', show);
	chart.addEventListener('pointerdown', show);
	chart.addEventListener('pointerleave', (event) => { if (event.pointerType === 'mouse') hide(); });
	// After a tap the tooltip stays until something else is tapped
	chart.addEventListener('pointercancel', hide);
	document.addEventListener('pointerdown', (event) => { if (!chart.contains(event.target)) hide(); });
	return { chart, marker, tooltip, x, y };
}

// Visitors per period
function barChart(container, rows, labelOf) {
	setChart(container, (width) => {
		let slot;
		const { chart, marker, tooltip, x, y } = chartFrame(container, {
			width, max: Math.max(1, ...rows.map((r) => r.visitors)), count: rows.length,
			area: (from, to) => {
				slot = (to - from) / rows.length;
				return { x: (i) => from + slot * (i + 0.5), indexAt: (px) => Math.floor((px - from) / slot) };
			},
			labels: rows.map((r, i) => [i, labelOf(r.period)]),
			tip: (i) => [el('strong', {}, rows[i].period), el('div', {}, number(rows[i].visitors) + ' besökare'), el('div', {}, number(rows[i].views) + ' sidvisningar')]
		});
		const w = Math.min(36, Math.max(2, slot - 2));
		rows.forEach((r, i) => {
			const h = y(0) - y(r.visitors);
			const c = Math.min(4, w / 2, h);
			chart.insertBefore(svg('path', { class: 'bar', d: `M${x(i) - w / 2} ${y(0)}v${-(h - c)}q0 ${-c} ${c} ${-c}h${w - 2 * c}q${c} 0 ${c} ${c}v${h - c}z` }), marker);
		});
		container.replaceChildren(chart, tooltip);
	});
}

// Line chart, one line per layer. rows: [{t, layer, requests}], times: the full list of x values in order
function lineChart(container, rows, times, isLabel, labelOf) {
	const layers = [...new Set(rows.map((r) => r.layer))].sort((a, b) => (a in LAYER_COLORS ? 0 : 1) - (b in LAYER_COLORS ? 0 : 1) || a.localeCompare(b));
	if (!rows.length) {
		setChart(container, () => container.replaceChildren(el('p', { class: 'empty' }, 'Ingen data än.')));
		return;
	}
	const index = Object.fromEntries(times.map((t, i) => [t, i]));
	const series = Object.fromEntries(layers.map((l) => [l, new Array(times.length).fill(0)]));
	for (const r of rows) if (r.t in index) series[r.layer][index[r.t]] = Number(r.requests);
	const extra = layers.filter((l) => !(l in LAYER_COLORS));
	const color = (layer) => LAYER_COLORS[layer] || EXTRA_COLORS[extra.indexOf(layer) % EXTRA_COLORS.length];
	const key = (layer, value) => el('span', {}, el('i', { style: 'background:' + color(layer) }), layer + ' ', el('strong', {}, number(value)));

	setChart(container, (width) => {
		const { chart, marker, tooltip, x, y } = chartFrame(container, {
			width, max: Math.max(1, ...layers.flatMap((l) => series[l])), count: times.length,
			area: (from, to) => {
				const slot = (to - from) / Math.max(1, times.length - 1);
				return { x: (i) => from + slot * i, indexAt: (px) => Math.round((px - from) / slot) };
			},
			labels: times.map((t, i) => [i, t]).filter(([, t]) => isLabel(t)).map(([i, t]) => [i, labelOf(t)]),
			tip: (i) => [el('strong', {}, times[i]), ...layers.map((l) => el('div', {}, key(l, series[l][i])))]
		});
		for (const layer of layers) {
			const points = series[layer].map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
			chart.insertBefore(svg('polyline', { points, stroke: color(layer) }), marker);
		}
		container.replaceChildren(chart, tooltip,
			el('div', { class: 'legend' }, layers.map((l) => key(l, series[l].reduce((a, b) => a + b, 0)))));
	});
}

function pad(n) { return String(n).padStart(2, '0'); }

async function loadTiles() {
	let data;
	try {
		data = await apiGet({ do: 'tiles' });
	} catch (err) {
		document.getElementById('tileerror').replaceChildren(el('p', { class: 'hint' }, err.message));
		return;
	}
	const k = data.kpi;
	const day = Number(k.day) || 0;
	document.getElementById('tilekpis').replaceChildren(...[
		['Tiles senaste timmen', Number(k.lastHour).toLocaleString('sv-SE')],
		['Tiles idag', Number(k.today).toLocaleString('sv-SE')],
		['Tiles senaste dygnet', day.toLocaleString('sv-SE')],
		['Data senaste dygnet', formatBytes(k.bytes)],
		['Från webbläsarens cache (304)', day ? Math.round((100 * k.cached) / day) + ' %' : '–'],
		['Saknade tiles (blank)', day ? Math.round((100 * k.blank) / day) + ' %' : '–'],
		['Olika IP idag', Number(k.clientsToday).toLocaleString('sv-SE')]
	].map(([label, value]) => el('div', { class: 'tile' }, el('div', { class: 'value' }, value), el('div', { class: 'label' }, label))));

	// Every hour of the last 7 days, and every minute of the last 3 hours, so gaps show as zero
	// The server's Swedish local time, so the axis matches the stored times whatever the browser's time zone
	const [Y, M, D, h, m] = data.now.split(/[- :]/).map(Number);
	const now = new Date(Y, M - 1, D, h, m);
	const hours = [];
	for (let i = 7 * 24 - 1; i >= 0; i--) {
		const d = new Date(now.getTime() - i * 3600e3);
		hours.push(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:00`);
	}
	lineChart(document.getElementById('tilehour'), data.perHour, hours, (t) => t.endsWith(' 00:00'),
		(t) => ['sön', 'mån', 'tis', 'ons', 'tor', 'fre', 'lör'][new Date(t.slice(0, 10)).getDay()] + ' ' + t.slice(8, 10));

	const minutes = [];
	for (let i = 180; i >= 0; i--) {
		const d = new Date(now.getTime() - i * 60e3);
		minutes.push(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`);
	}
	lineChart(document.getElementById('tileminute'), data.perMinute, minutes, (t) => /:[03]0$/.test(t), (t) => t.slice(11));

	const zmax = Math.max(1, ...data.zoom.map((z) => Number(z.requests)));
	document.getElementById('tilezoom').replaceChildren(...data.zoom.map((z) =>
		el('div', { class: 'hbar' }, el('span', {}, 'z' + z.zoom),
			el('div', {}, el('div', { class: 'fill', style: `width:${(100 * z.requests) / zmax}%` })),
			el('span', { class: 'meta' }, Number(z.requests).toLocaleString('sv-SE')))));

	document.getElementById('tileupdated').textContent = k.updated
		? `Loggen summeras var 10:e minut, senast ${String(k.updated).slice(0, 16)}. De senaste minuterna syns efter nästa körning.`
		: '';
}

// Shared search and filter bar for the three comment lists
(function () {
	const bar = document.getElementById('commentbar');
	const commentLists = () => lists.filter((l) => l.shared);
	const input = bar.querySelector('input');
	let timer;
	input.addEventListener('input', () => {
		clearTimeout(timer);
		timer = setTimeout(() => commentLists().forEach((l) => { l.q = input.value.trim(); l.load(); }), 300);
	});
	bar.addEventListener('click', (event) => {
		const button = event.target.closest('button');
		if (!button) return;
		bar.querySelectorAll('button').forEach((b) => b.classList.remove('active'));
		button.classList.add('active');
		commentLists().forEach((l) => { l.filter = button.dataset.filter; l.load(); });
	});
})();

// Top lists with their own period: today, 7 days, 30 days. Shows 10 rows, then all.
const TOP_FIRST = 10;
class TopList {
	constructor(root) {
		this.root = root;
		this.kind = root.dataset.kind;
		this.days = 7;
		this.open = false;
		this.periods = el('div', { class: 'filters small' }, [[1, 'Idag'], [7, '7 dagar'], [30, '30 dagar']].map(([days, label]) =>
			el('button', { class: days === this.days ? 'active' : '', 'data-days': days, onclick: (event) => {
				this.periods.querySelectorAll('button').forEach((b) => b.classList.remove('active'));
				event.target.classList.add('active');
				this.days = days;
				this.load();
			} }, label)));
		this.list = el('ol');
		this.more = el('div', { class: 'more' });
		root.append(el('h3', {}, root.dataset.title), this.periods, this.list, this.more);
		this.load();
	}

	async load() {
		try {
			const data = await apiGet({ do: 'top', kind: this.kind, days: this.days });
			this.rows = data.rows;
		} catch (err) {
			this.list.replaceChildren(el('li', { class: 'empty' }, err.message));
			this.more.replaceChildren();
			return;
		}
		this.render();
	}

	render() {
		const sum = this.rows.reduce((a, r) => a + Number(r.n), 0) || 1;
		const shown = this.open ? this.rows : this.rows.slice(0, TOP_FIRST);
		this.list.replaceChildren(...shown.map((r) => {
			const label = this.kind === 'markers'
				? el('a', { href: '/#!marker/' + r.id + '/show', target: '_blank', rel: 'noopener' }, r.name)
				: r.name;
			const share = this.kind === 'sources' ? ' (' + Math.round((100 * r.n) / sum) + ' %)' : '';
			return el('li', {}, label, el('span', { class: 'meta' }, ' ' + Number(r.n).toLocaleString('sv-SE') + share));
		}));
		if (!this.rows.length) {
			this.list.append(el('li', { class: 'empty' }, this.kind === 'markers'
				? 'Inga markörvisningar räknade för perioden. Visningar per markör räknas från 19 december 2026.'
				: 'Inget räknat för perioden.'));
		}
		this.more.replaceChildren();
		if (this.rows.length > TOP_FIRST) {
			this.more.append(el('button', { class: 'link', onclick: () => { this.open = !this.open; this.render(); } },
				this.open ? 'Visa färre' : `Visa alla (${this.rows.length})`));
		}
	}
}
document.querySelectorAll('.toplist').forEach((root) => new TopList(root));

let locMap, locLayer;
async function loadLocations(days) {
	if (!locMap) {
		locMap = L.map('locmap').setView([64.5, 17], 5);
		L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
			maxZoom: 18,
			attribution: '© <a href="https://openstreetmap.org">OpenStreetMap</a> bidragsgivare'
		}).addTo(locMap);
		locLayer = L.layerGroup().addTo(locMap);
	}
	const data = await apiGet({ do: 'locations', days });
	locLayer.clearLayers();
	const max = Math.max(1, ...data.cells.map((c) => Number(c.visitors)));
	for (const cell of data.cells) {
		const n = Number(cell.visitors);
		L.circleMarker([cell.lat, cell.lng], {
			radius: 4 + 16 * Math.sqrt(n / max),
			color: '#b4441c',
			weight: 1,
			fillOpacity: 0.45
		}).bindTooltip(n + ' besökare').addTo(locLayer);
	}
}

function refreshAll() {
	loadOverview().catch((err) => console.error(err));
	loadTiles();
	for (const list of lists) {
		list.keep = list.rows.length;
		list.load();
	}
}

document.querySelectorAll('.list').forEach((root) => {
	const list = new List(root);
	lists.push(list);
	list.load();
});
loadOverview().catch((err) => {
	document.getElementById('kpis').replaceChildren(el('p', { class: 'error' }, err.message));
});

document.getElementById('locdays').addEventListener('click', (event) => {
	const button = event.target.closest('button');
	if (!button) return;
	event.currentTarget.querySelectorAll('button').forEach((b) => b.classList.remove('active'));
	button.classList.add('active');
	loadLocations(button.dataset.days);
});
loadLocations(7);

document.querySelector('.list[data-do=users]').addEventListener('summary', (event) => {
	const s = event.detail;
	const n = (v) => Number(v || 0).toLocaleString('sv-SE');
	document.getElementById('usersummary').textContent =
		`${n(s.total)} konton, varav ${n(s.verified)} verifierade och ${n(s.withContent)} med markörer, kommentarer eller spår. ` +
		`${n(s.neverBack)} har aldrig loggat in. ${n(s.last30)} registrerade senaste 30 dagarna.`;
});

document.getElementById('visitperiod').addEventListener('click', (event) => {
	const button = event.target.closest('button');
	if (!button) return;
	event.currentTarget.querySelectorAll('button').forEach((b) => b.classList.remove('active'));
	button.classList.add('active');
	loadVisits(button.dataset.period);
});
loadVisits('day');
loadTiles();
