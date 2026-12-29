// "Felaktig led": the visitor marks one or more stretches of trail on the map and reports that they shouldn't be there.
// Each stretch has two handles, which can be dragged along all trails that are connected to it.
// The trail lines come from inc/trails.php and the report is saved by inc/savetrailreport.php.
// In the form the visitor can also draw where the trail should go. That is done on Esri's aerial images only, since the
// line may be used in OpenStreetMap and most other maps may not be traced for that.
var TrailReport = (function() {
	'use strict';

	var MIN_ZOOM = 12;
	var SNAP_PIXELS = 12;
	var trailStyle = {color: '#e08a00', weight: 12, opacity: 0.45};
	var pickedStyle = {color: '#e00000', weight: 8, opacity: 0.8};
	var drawnStyle = {color: '#00d0ff', weight: 5, opacity: 0.95};
	var MAX_DRAWN_POINTS = 300; // same as TR_MAX_PROPOSAL_POINTS in inc/trail-lib.php
	var state = null; // while a report is being made

	// Same as TR_REASONS and TR_ROLES in inc/trail-lib.php
	var REASONS = {property: 'Leden går över tomt eller privat mark', permission: 'Markägaren har inte gett tillstånd',
		moved: 'Leden är flyttad', closed: 'Leden är nedlagd', never: 'Det har aldrig varit en led här', other: 'Annat'};
	var ROLES = {landowner: 'Markägare eller boende', club: 'Skoterklubb eller ledansvarig', rider: 'Skoteråkare', other: 'Annan'};

	function esc(text) {
		return $('<div>').text(text == null ? '' : String(text)).html();
	}

	function errorText(jqXHR) {
		var data = jqXHR && jqXHR.responseJSON;
		return (data && data.message) ? data.message : 'Kunde inte ansluta till servern, försök igen senare.';
	}

	function formatLength(m) {
		return m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(1).replace('.', ',') + ' km';
	}

	function start() {
		if (TrailArea.isEditing()) return;
		// Another tool (print, GPX area) is using the box on the map
		if (!state && $('#shareBox').children().length) return;
		close();
		$('.content-box').hide();
		$('.info').hide();
		$('#grayout').hide();
		hidebox('#newMarkerBox');
		hidebox('#showMarkerBox');
		map.closePopup();
		state = {
			trails: L.layerGroup().addTo(map),
			picked: L.layerGroup().addTo(map),
			graph: new Graph(),
			parts: [], // the marked stretches: {route, line, handles}
			undo: [],  // the routes of the marked stretches before each change
			drag: null,
			values: {},
			proposal: null,    // [L.LatLng, ...], where the trail should go
			stopDrawing: null, // while drawing
			preview: null,     // small map in the form
			hadAreas: map.hasLayer(TrailArea.overlay),
			request: null
		};
		// The areas would catch the clicks
		if (state.hadAreas) map.removeLayer(TrailArea.overlay);
		map.on('moveend', load);
		if (window.trackPageview) trackPageview('trailreport');
		stepPick();
	}

	function close() {
		if (!state) return;
		var old = state;
		state = null;
		map.off('moveend', load);
		if (old.request) old.request.abort();
		if (old.stopDrawing) old.stopDrawing();
		if (old.preview) old.preview.remove();
		map.removeLayer(old.trails);
		map.removeLayer(old.picked);
		if (old.hadAreas) map.addLayer(TrailArea.overlay);
		$('#shareBox').empty().hide();
		$('.content-box').hide();
		$('.dynamic-text').empty();
		$('#grayout').hide();
	}

	// ---- the trails as a graph ----
	//
	// Every point of every trail is a vertex, and trails that meet share the vertex of their OSM node.
	// A place is {u, v, t}: the part t of the way from vertex u to its neighbour v.
	// A route is {start: place, verts: [vertices passed], end: place}. start.v and end.u are the first and
	// last vertex passed; with no vertices passed, both places are on the same edge.

	function Graph() {
		this.latlngs = [];
		this.edges = [];    // per vertex: {neighbour: {length, segment}}
		this.nodes = {};    // OSM node id -> vertex
		this.segments = {}; // "way/seg" -> {way, name, verts}
	}

	Graph.prototype.vertex = function(point) {
		this.latlngs.push(L.latLng(point[0], point[1]));
		this.edges.push({});
		return this.latlngs.length - 1;
	};

	// Adds a segment from inc/trails.php. Returns it, or null if it is already there.
	Graph.prototype.add = function(s) {
		var key = s.way + '/' + s.seg, last = s.line.length - 1;
		if (this.segments[key]) return null;
		var segment = this.segments[key] = {way: s.way, name: s.name, verts: []};
		for (var i = 0; i <= last; i++) {
			var node = i === 0 ? s.from : i === last ? s.to : null;
			var v = node !== null && this.nodes[node] !== undefined ? this.nodes[node] : this.vertex(s.line[i]);
			if (node !== null) this.nodes[node] = v;
			if (i > 0) {
				var u = segment.verts[i - 1];
				this.edges[u][v] = this.edges[v][u] = {length: map.distance(this.latlngs[u], this.latlngs[v]), segment: segment};
			}
			segment.verts.push(v);
		}
		return segment;
	};

	Graph.prototype.neighbours = function(v) {
		return $.map(this.edges[v], function(edge, n) { return +n; });
	};

	Graph.prototype.at = function(place) {
		var a = this.latlngs[place.u], b = this.latlngs[place.v];
		return L.latLng(a.lat + (b.lat - a.lat) * place.t, a.lng + (b.lng - a.lng) * place.t);
	};

	// The place nearest to a position, on the given segments. allowed(vertex) can leave out parts of them.
	Graph.prototype.nearest = function(latlng, segments, allowed) {
		var graph = this, zoom = map.getZoom(), p = map.project(latlng, zoom);
		var best = null, bestDistance = Infinity;
		$.each(segments, function(key, s) {
			if (s.zoom !== zoom) {
				s.zoom = zoom;
				s.pixels = $.map(s.verts, function(v) { return map.project(graph.latlngs[v], zoom); });
			}
			for (var i = 1; i < s.verts.length; i++) {
				if (allowed && !allowed(s.verts[i - 1]) && !allowed(s.verts[i])) continue;
				var a = s.pixels[i - 1], b = s.pixels[i];
				var dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy;
				var t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
				var distance = Math.pow(a.x + t * dx - p.x, 2) + Math.pow(a.y + t * dy - p.y, 2);
				if (distance < bestDistance) {
					bestDistance = distance;
					best = {u: s.verts[i - 1], v: s.verts[i], t: t};
				}
			}
		});
		return best;
	};

	// A place close to a junction or the end of a trail is moved onto it, since it's hard to hit exactly
	Graph.prototype.snap = function(place) {
		var graph = this, zoom = map.getZoom(), p = map.project(this.at(place), zoom), best = SNAP_PIXELS, result = place;
		$.each([0, 1], function(i, t) {
			var v = t ? place.v : place.u, distance = map.project(graph.latlngs[v], zoom).distanceTo(p);
			if (graph.neighbours(v).length === 2 || distance >= best) return;
			best = distance;
			result = {u: place.u, v: place.v, t: t};
		});
		return result;
	};

	Graph.prototype.length = function(u, v) {
		return this.edges[u][v].length;
	};

	function turned(place) {
		return {u: place.v, v: place.u, t: 1 - place.t};
	}

	function reversed(route) {
		return {start: turned(route.end), verts: route.verts.slice().reverse(), end: turned(route.start)};
	}

	// Same route, with ends on a vertex always written as arriving at it (t = 1) and starts as leaving it (t = 0),
	// so that join() can see that two routes meet
	function tidy(route) {
		function end(r) {
			if (!r.verts.length || r.end.t > 1e-6) return r;
			var verts = r.verts.slice(0, -1);
			return {start: r.start, verts: verts, end: {u: verts.length ? verts[verts.length - 1] : r.start.u, v: r.end.u, t: 1}};
		}
		return reversed(end(reversed(end(route))));
	}

	function sameEdge(a, b) {
		return (a.u === b.u && a.v === b.v) || (a.u === b.v && a.v === b.u);
	}

	// Distances from a route to every place that can be reached from it, for moving the route's end.
	// Every vertex on the route costs nothing, so a new end is joined to the route where it is nearest.
	Graph.prototype.reach = function(route) {
		var graph = this, cost = {}, from = {}, keep = {}, heap = [];

		function push(cost, v) {
			var i = heap.push([cost, v]) - 1;
			while (i > 0) {
				var parent = (i - 1) >> 1;
				if (heap[parent][0] <= heap[i][0]) break;
				var swap = heap[parent]; heap[parent] = heap[i]; heap[i] = swap;
				i = parent;
			}
		}
		function pop() {
			var top = heap[0], last = heap.pop();
			if (heap.length) {
				heap[0] = last;
				for (var i = 0; ;) {
					var child = 2 * i + 1;
					if (child >= heap.length) break;
					if (child + 1 < heap.length && heap[child + 1][0] < heap[child][0]) child++;
					if (heap[i][0] <= heap[child][0]) break;
					var swap = heap[child]; heap[child] = heap[i]; heap[i] = swap;
					i = child;
				}
			}
			return top;
		}
		// kept = how many of the route's vertices are passed before leaving it
		function source(v, c, kept) {
			if (cost[v] !== undefined && cost[v] <= c) return;
			cost[v] = c;
			from[v] = -1;
			keep[v] = kept;
			push(c, v);
		}

		var s = route.start, e = route.end, n = route.verts.length;
		$.each(route.verts, function(i, v) { source(v, 0, i + 1); });
		source(s.u, s.t * graph.length(s.u, s.v), 0);
		if (n) source(e.v, (1 - e.t) * graph.length(e.u, e.v), n);
		else source(s.v, (1 - s.t) * graph.length(s.u, s.v), 0);

		while (heap.length) {
			var top = pop(), v = top[1];
			if (top[0] > cost[v]) continue;
			var edges = graph.edges[v];
			for (var next in edges) {
				var c = top[0] + edges[next].length;
				if (cost[next] !== undefined && cost[next] <= c) continue;
				cost[next] = c;
				from[next] = v;
				keep[next] = keep[v];
				push(c, +next);
			}
		}
		return {route: route, cost: cost, from: from, keep: keep, size: graph.latlngs.length};
	};

	// The route with its end moved to a place
	Graph.prototype.moveEnd = function(reach, place) {
		var route = reach.route, n = route.verts.length;
		if (sameEdge(place, route.start)) {
			return {start: route.start, verts: [], end: place.u === route.start.u ? place : turned(place)};
		}
		if (n && sameEdge(place, route.end)) {
			return {start: route.start, verts: route.verts, end: place.u === route.end.u ? place : turned(place)};
		}
		// Reach the place from the end of its edge that is nearest to the route
		var length = this.length(place.u, place.v);
		var viaU = reach.cost[place.u] + place.t * length, viaV = reach.cost[place.v] + (1 - place.t) * length;
		var onRoute = reach.cost[place.u] === 0 && reach.cost[place.v] === 0;
		var useU = onRoute ? reach.keep[place.u] < reach.keep[place.v] : viaU <= viaV;
		var end = useU ? place : turned(place);
		var path = [];
		for (var v = end.u; ; v = reach.from[v]) {
			// A vertex on the route itself is among those kept
			if (reach.from[v] !== -1 || route.verts[reach.keep[v] - 1] !== v) path.unshift(v);
			if (reach.from[v] === -1) break;
		}
		return {start: this.leave(route.start, route.verts.slice(0, reach.keep[end.u]).concat(path)),
			verts: route.verts.slice(0, reach.keep[end.u]).concat(path), end: end};
	};

	// The start turned so that it points to the first vertex passed
	Graph.prototype.leave = function(start, verts) {
		return !verts.length || start.v === verts[0] ? start : turned(start);
	};

	// The stretch around a place, to the nearest junctions or the edge of the screen, so both handles can be reached
	Graph.prototype.stretch = function(place) {
		var graph = this, bounds = map.getBounds().pad(-0.12);

		// From the place towards vertex v: the vertices passed and where it ends
		function walk(place) {
			var verts = [], u = place.u, v = place.v, t = place.t;
			for (;;) {
				if (!bounds.contains(graph.latlngs[v])) {
					var step = t;
					while (step < 0.95 && bounds.contains(graph.at({u: u, v: v, t: step + 0.05}))) step += 0.05;
					return {verts: verts, end: {u: u, v: v, t: step}};
				}
				var next = $.grep(graph.neighbours(v), function(n) { return n !== u; });
				if (next.length !== 1 || v === place.u || $.inArray(v, verts) >= 0) return {verts: verts, end: {u: u, v: v, t: 1}};
				verts.push(v);
				u = v;
				v = next[0];
				t = 0;
			}
		}
		var ahead = walk(place), back = walk(turned(place));
		// All the way round a loop: only one half of it
		if (ahead.verts.length && back.verts.length && $.inArray(ahead.verts[0], back.verts) >= 0) back = {verts: [], end: turned(place)};
		if (!back.verts.length) return {start: turned(back.end), verts: ahead.verts, end: ahead.end};
		var verts = back.verts.slice().reverse().concat(ahead.verts);
		return {start: turned(back.end), verts: verts, end: ahead.end};
	};

	Graph.prototype.line = function(route) {
		var graph = this;
		return [this.at(route.start)].concat($.map(route.verts, function(v) { return graph.latlngs[v]; }), [this.at(route.end)]);
	};

	// All edges of a route as [u, v], also those that are only partly used
	function routeEdges(route) {
		var edges = [[route.start.u, route.start.v]];
		for (var i = 1; i < route.verts.length; i++) edges.push([route.verts[i - 1], route.verts[i]]);
		if (route.verts.length) edges.push([route.end.u, route.end.v]);
		return edges;
	}

	// The vertex a place is on, or null when it is between two
	function vertexAt(place) {
		return place.t < 1e-6 ? place.u : place.t > 1 - 1e-6 ? place.v : null;
	}

	function lineLength(line) {
		var length = 0;
		for (var i = 1; i < line.length; i++) length += map.distance(line[i - 1], line[i]);
		return length;
	}

	// ---- step 1: mark one or more stretches on the map ----

	function stepPick() {
		var box = $("<div class='trailareaBox'><h3>Felaktig led</h3>" +
			"<p class='trIntro'>Går en led på kartan där den inte ska gå, till exempel över en tomt, eller är den flyttad eller nedlagd? " +
			"Markera den här och berätta varför, så kontrollerar våra moderatorer den.</p><p class='trHelp'></p>" +
			"<p><b class='trLength'></b></p>" +
			"<p class='boxButtons'><input type='button' value='Avbryt' class='inputbutton trAbort'> " +
			"<input type='button' value='Ångra' class='inputbutton trUndo'> " +
			"<input type='button' value='Nästa' class='inputbutton trNext'></p></div>");
		$('.content-box').hide();
		$('#grayout').hide();
		$('.dynamic-text').empty();
		$('#shareBox').empty().append(box).show();
		box.find('.trNext').click(stepForm);
		box.find('.trUndo').click(undo);
		box.find('.trAbort').click(close);
		update();
		load();
	}

	function help(text) {
		$('#shareBox .trHelp').text(text);
	}

	function update() {
		var p = marked();
		$('#shareBox .trIntro').toggle(!p.lines.length);
		if (p.lines.length) {
			help('Dra i punkterna så att bara det som är fel är rött. Tryck på fler leder för att lägga till dem, ' +
				'eller på en röd för att ta bort den.');
		}
		$('#shareBox .trLength').text(p.lines.length ? (p.names.length ? p.names.join(', ') + ', ' : '') + formatLength(p.length) : '');
		$('#shareBox .trUndo').toggle(state.undo.length > 0);
		$('#shareBox .trNext').toggle(p.lines.length > 0).prop('disabled', p.length < 5);
	}

	function load() {
		if (!state) return;
		if (state.request) state.request.abort();
		var marking = state.parts.length > 0;
		if (map.getZoom() < MIN_ZOOM) {
			if (!marking) {
				clearTrails();
				help('Zooma in till platsen där leden är fel.');
			}
			return;
		}
		if (!marking) help('Hämtar leder...');
		var b = map.getBounds().pad(0.15);
		var current = state;
		current.request = $.getJSON('inc/trails.php', {
			bbox: [b.getSouth().toFixed(5), b.getWest().toFixed(5), b.getNorth().toFixed(5), b.getEast().toFixed(5)].join(',')
		}).done(function(data) {
			if (state !== current) return;
			// Marked stretches need their trails, so those are kept when the map moves
			if (!current.parts.length) clearTrails();
			$.each(data.segments, function(i, s) {
				var segment = current.graph.add(s);
				if (!segment) return;
				L.polyline(s.line, trailStyle).on('click', function(e) {
					L.DomEvent.stop(e);
					pick(segment, e.latlng);
				}).addTo(current.trails).bringToBack();
			});
			// The handle being dragged can now go further
			if (current.drag) current.drag.reach = null;
			if (!current.parts.length) {
				help(data.segments.length ? 'Tryck på den led som ska ändras.' : 'Här finns inga leder. Flytta kartan till leden som är fel.');
			}
		}).fail(function(jqXHR, status) {
			if (state === current && status !== 'abort' && !current.parts.length) help(errorText(jqXHR));
		});
	}

	function clearTrails() {
		state.trails.clearLayers();
		state.graph = new Graph();
		state.undo = []; // belongs to the old graph
	}

	function routes() {
		return $.map(state.parts, function(part) { return part.route; });
	}

	// Back to how it was before the latest change; with a single marked trail that unmarks it
	function undo() {
		var before = state.undo.pop();
		if (!before) return;
		$.each(state.parts.slice(), function(i, part) { removePart(part); });
		$.each(before, function(i, route) { addPart(route); });
		update();
		if (!state.parts.length) load();
	}

	function pick(segment, latlng) {
		var graph = state.graph;
		var place = graph.nearest(latlng, [segment]);
		var route = graph.stretch(place);
		state.undo.push(routes());

		// More of a stretch that is already marked: move its nearest handle here
		var marked = {};
		$.each(routeEdges(route), function(i, e) { marked[e[0] + '-' + e[1]] = marked[e[1] + '-' + e[0]] = true; });
		var same = $.grep(state.parts, function(part) {
			return $.grep(routeEdges(part.route), function(e) { return marked[e[0] + '-' + e[1]]; }).length > 0;
		})[0];
		if (same) {
			var options = $.map([same.route, reversed(same.route)], function(r) { return graph.moveEnd(graph.reach(r), place); });
			var lengths = $.map(options, function(r) { return lineLength(graph.line(r)); });
			route = tidy(options[lengths[0] >= lengths[1] ? 0 : 1]);
			removePart(same);
		} else {
			// Two stretches that meet in a junction become one
			for (var i = 0; i < state.parts.length; i++) {
				var joined = join(state.parts[i].route, route);
				if (!joined) continue;
				route = joined;
				removePart(state.parts[i]);
				i = -1;
			}
		}
		addPart(route);
		update();
	}

	function join(a, b) {
		var options = [[a, b], [a, reversed(b)], [reversed(a), b], [reversed(a), reversed(b)]];
		for (var i = 0; i < options.length; i++) {
			var x = options[i][0], y = options[i][1];
			var v = vertexAt(x.end);
			if (v === null || v !== vertexAt(y.start)) continue;
			if (x.end.v !== v || y.start.u !== v) continue;
			return {start: x.start, verts: x.verts.concat([v], y.verts), end: y.end};
		}
		return null;
	}

	function addPart(route) {
		var part = {route: route};
		part.line = L.polyline(state.graph.line(route), pickedStyle).on('click', function(e) {
			L.DomEvent.stop(e);
			state.undo.push(routes());
			removePart(part);
			update();
			if (!state.parts.length) load();
		}).addTo(state.picked);
		part.handles = [handle(part, 0), handle(part, 1)];
		state.parts.push(part);
	}

	function removePart(part) {
		state.picked.removeLayer(part.line);
		$.each(part.handles, function(i, h) { state.picked.removeLayer(h); });
		state.parts.splice($.inArray(part, state.parts), 1);
	}

	function handlePlace(part, which) {
		return state.graph.at(which ? part.route.end : part.route.start);
	}

	function handle(part, which) {
		return L.marker(handlePlace(part, which), {
			draggable: true,
			autoPan: true,
			title: which ? 'Till' : 'Från',
			zIndexOffset: 3000,
			icon: L.divIcon({className: 'trailReportHandle', iconSize: null})
		}).on('dragstart', function() {
			// The route as it was, so dragging back and forth doesn't leave detours
			state.undo.push(routes());
			state.drag = {base: which ? part.route : reversed(part.route), reach: null};
		}).on('drag', function(e) {
			var graph = state.graph, drag = state.drag;
			if (!drag) return;
			if (!drag.reach) drag.reach = graph.reach(drag.base);
			var reach = drag.reach;
			var place = graph.nearest(e.latlng || this.getLatLng(), graph.segments, function(v) { return reach.cost[v] !== undefined; });
			var route = tidy(graph.moveEnd(reach, graph.snap(place)));
			part.route = which ? route : reversed(route);
			part.line.setLatLngs(graph.line(part.route));
			update();
		}).on('dragend', function() {
			if (!state) return;
			state.drag = null;
			this.setLatLng(handlePlace(part, which));
		}).addTo(state.picked);
	}

	// Everything that is marked
	function marked() {
		var graph = state.graph, result = {lines: [], ways: [], names: [], length: 0};
		$.each(state.parts, function(i, part) {
			var r = part.route, line = graph.line(r), length = lineLength(line);
			// Both handles in the same place
			if (length < 1) return;
			result.lines.push(line);
			result.length += length;
			$.each(routeEdges(r), function(j, e) {
				var s = graph.edges[e[0]][e[1]].segment;
				// An end right on a junction doesn't use the trail beyond it
				if (r.verts.length && ((j === 0 && r.start.t > 1 - 1e-6) || (j === r.verts.length && r.end.t < 1e-6))) return;
				if ($.inArray(s.way, result.ways) < 0) result.ways.push(s.way);
				if (s.name && $.inArray(s.name, result.names) < 0) result.names.push(s.name);
			});
		});
		return result;
	}

	// ---- step 2: why, and who ----

	function choices(name, list) {
		return $.map(list, function(label, key) {
			return "<label class='feeChoice'><input type='radio' name='" + name + "' value='" + key + "'> " + esc(label) + "</label>";
		}).join('');
	}

	function stepForm() {
		var v = state.values;
		var p = marked();
		// getuser.php answers with escaped text
		if (v.email === undefined) v.email = userEmail ? decodeEntities(userEmail) : '';
		if (v.name === undefined) v.name = window.userName ? decodeEntities(window.userName) : '';
		var html = $("<form class='trailareaForm' action='#'>" +
			"<div class='header'><h2>Rapportera felaktig led</h2></div>" +
			"<p class='gray'>Markerad sträcka: " + esc(formatLength(p.length)) + "</p>" +
			"<p>Varför ska leden inte gå här?<br>" + choices('reason', REASONS) + "</p>" +
			"<p>Vem är du?<br>" + choices('role', ROLES) + "</p>" +
			"<p>Beskriv gärna mer, till exempel var leden går i verkligheten<br><textarea name='comment' rows='4' maxlength='3000'></textarea></p>" +
			"<div class='trDrawing'></div>" +
			"<p class='gray trAppTip'>Allra bäst blir det om du spelar in den nya leden med " +
			"<a href='https://play.google.com/store/apps/details?id=org.skoterleder.app&amp;hl=sv' target='_blank' rel='noopener'>Skoterleder.org-appen</a> " +
			"(Android) när du kör den, och sedan laddar upp spåret. Då blir leden riktigt kartlagd.</p>" +
			"<p>Ditt namn (frivilligt)<br><input type='text' name='name' maxlength='100' autocomplete='name'></p>" +
			"<p>E-postadress<br><input type='email' name='email' maxlength='250' autocomplete='email'><br>" +
			"<span class='gray trMailInfo'></span></p>" +
			"<p class='trailReportExtra' aria-hidden='true'><input type='text' name='website' tabindex='-1' autocomplete='off'></p>" +
			"<p class='gray'>Bara våra moderatorer ser rapporten. Lederna ritas in av frivilliga i OpenStreetMap, och en moderator " +
			"kontrollerar uppgifterna innan något ändras på kartan.</p>" +
			"<p class='alerttext trError'></p>" +
			"<p class='floatRight'><input type='button' value='Avbryt' class='inputbutton trAbort'> " +
			"<input type='button' value='Föregående' class='inputbutton trPrev'> " +
			"<input type='submit' value='Skicka' class='inputbutton trSend'></p><div class='clearboth'></div></form>");

		$.each(['comment', 'name', 'email'], function(i, key) { html.find("[name='" + key + "']").val(v[key] || ''); });
		$.each(['reason', 'role'], function(i, key) {
			if (v[key]) html.find("[name='" + key + "'][value='" + v[key] + "']").prop('checked', true);
		});
		function mailInfo() {
			var own = userEmail && $.trim(html.find("[name='email']").val()).toLowerCase() === decodeEntities(userEmail).toLowerCase();
			html.find('.trMailInfo').text(own ? 'Du får ett mejl när rapporten är hanterad.'
				: 'Du får ett mejl med en länk. Rapporten skickas in först när du har bekräftat adressen.');
		}
		html.find("[name='email']").on('input', mailInfo);
		mailInfo();

		function keep() {
			$.each(['comment', 'name', 'email'], function(i, key) { v[key] = $.trim(html.find("[name='" + key + "']").val()); });
			$.each(['reason', 'role'], function(i, key) { v[key] = html.find("[name='" + key + "']:checked").val(); });
		}

		// Button for drawing the trail, or what has been drawn
		function drawing() {
			if (state.preview) state.preview.remove();
			state.preview = null;
			var div = html.find('.trDrawing').empty();
			if (!window.esriKey) return;
			if (state.proposal) {
				div.append("<p>Ritad led: " + esc(formatLength(lineLength(state.proposal))) + "</p><div class='trDrawnMap'></div><p>" +
					"<input type='button' value='Ändra' class='inputbutton trDraw'> " +
					"<input type='button' value='Ta bort' class='inputbutton trUndraw'></p>");
			} else {
				div.append("<p>Vet du var leden ska gå i stället?<br>" +
					"<button type='button' class='trDraw trDrawButton'><svg viewBox='0 0 24 24' width='18' height='18' aria-hidden='true'>" +
					"<path fill='currentColor' d='M3 17.2V21h3.8L17.8 9.9l-3.7-3.7L3 17.2zM20.7 7a1 1 0 0 0 0-1.4l-2.3-2.3a1 1 0 0 0-1.4 0l-1.8 1.8 3.7 3.7L20.7 7z'/></svg> " +
					"Rita var leden ska gå</button> <span class='gray'>Frivilligt</span></p>");
			}
			div.find('.trDraw').click(function() { keep(); stepDraw(); });
			div.find('.trUndraw').click(function() { state.proposal = null; drawing(); });
		}
		drawing();

		$('#shareBox').empty().hide();
		$('.info').hide();
		$('.dynamic-text').empty().append(html).show();
		moveInfo();
		$('.content-box').css('height', '');
		$('#grayout').attr('close', 'content-box').show();
		$('.content-box').slideDown(300, function() {
			// The map needs its size, so it's made when the form is open
			var div = html.find('.trDrawnMap')[0];
			if (state && div && !state.preview && $.contains(document.documentElement, div)) state.preview = previewMap(div);
		});

		html.on('change', function() { html.find('.trError').text(''); });
		html.find('.trAbort').click(close);
		html.find('.trPrev').click(function() { keep(); stepPick(); });
		html.submit(function() {
			keep();
			var error = !v.reason ? 'Välj en orsak.' : !v.role ? 'Välj vem du är.'
				: v.reason === 'other' && !v.comment ? 'Beskriv vad som är fel.' : !v.email ? 'Fyll i din e-postadress.' : '';
			html.find('.trError').text(error || 'Skickar...');
			if (error) return false;
			var button = html.find('.trSend').prop('disabled', true);
			$.ajax({
				url: 'inc/savetrailreport.php',
				method: 'POST',
				dataType: 'json',
				data: {
					lines: JSON.stringify($.map(p.lines, function(line) {
						return [points(line)];
					})),
					ways: JSON.stringify(p.ways),
					proposal: state.proposal ? JSON.stringify(points(state.proposal)) : '',
					reason: v.reason,
					role: v.role,
					comment: v.comment,
					name: v.name,
					email: v.email,
					website: html.find("[name='website']").val()
				}
			}).done(function(data) {
				close();
				showAlert(data.confirm
					? 'Ett steg kvar: öppna mejlet vi skickade till ' + esc(v.email) + ' och bekräfta rapporten. Hittar du det inte, titta i skräpposten.'
					: 'Tack! Rapporten är skickad till våra moderatorer.');
			}).fail(function(jqXHR) {
				button.prop('disabled', false);
				html.find('.trError').text(errorText(jqXHR));
			});
			return false;
		});
	}

	function points(line) {
		return $.map(line, function(ll) { return [[+ll.lat.toFixed(6), +ll.lng.toFixed(6)]]; });
	}

	// ---- drawing where the trail should go, from the form ----

	function imageryLayer(options) {
		return L.tileLayer('https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?token={key}', $.extend({
			key: encodeURIComponent(window.esriKey),
			maxZoom: 19,
			maxNativeZoom: 17,
			attribution: 'Powered by <a href="https://www.esri.com/">Esri</a> | Esri, Maxar, Earthstar Geographics, and the GIS User Community'
		}, options));
	}

	// A small still map of what was drawn and the stretches that are wrong
	function previewMap(div) {
		var still = {interactive: false};
		var small = L.map(div, {zoomControl: false, dragging: false, touchZoom: false, scrollWheelZoom: false, doubleClickZoom: false,
			boxZoom: false, keyboard: false, tap: false, zoomSnap: 0.25});
		small.attributionControl.setPrefix('');
		imageryLayer().addTo(small);
		$.each(marked().lines, function(i, line) {
			L.polyline(line, $.extend({}, still, {color: pickedStyle.color, weight: 4, opacity: 0.8})).addTo(small);
		});
		var drawn = L.polyline(state.proposal, $.extend({}, still, drawnStyle, {weight: 4})).addTo(small);
		small.fitBounds(drawn.getBounds(), {paddingTopLeft: [20, 20], paddingBottomRight: [20, 38], maxZoom: 17});
		return small;
	}

	function stepDraw() {
		var line = (state.proposal || []).slice();
		var undo = []; // the line before each change
		var layers = L.layerGroup();
		var drawn = L.polyline(line, drawnStyle);
		var dots = L.layerGroup();
		var loaded = false;

		if (!map.getPane('trailDrawing')) {
			// Over all other map images, but under lines and markers
			map.createPane('trailDrawing').style.zIndex = 250;
			map.getPane('trailDrawing').style.pointerEvents = 'none';
		}
		var imagery = imageryLayer({pane: 'trailDrawing'}).on('tileload', function() {
			loaded = true;
		}).on('tileerror', function() {
			if (!loaded) box.find('.trError').text('Flygbilden kunde inte hämtas. Försök igen senare.');
		});

		var box = $("<div class='trailareaBox'><h3>Rita var leden ska gå</h3>" +
			"<p>Tryck på flygbilden längs leden, punkt för punkt. Dra i en punkt för att flytta den, eller tryck på linjen för att lägga till en. " +
			"Det röda är den felaktiga leden.</p>" +
			"<p><b class='trLength'></b></p><p class='alerttext trError'></p>" +
			"<p class='boxButtons'><input type='button' value='Avbryt' class='inputbutton trBack'> " +
			"<input type='button' value='Ångra' class='inputbutton trUndo'> " +
			"<input type='button' value='Klar' class='inputbutton trDone'></p></div>");

		function show() {
			drawn.setLatLngs(line);
			dots.clearLayers();
			$.each(line, function(i, ll) { dots.addLayer(dot(i, ll)); });
			buttons();
		}
		function buttons() {
			box.find('.trLength').text(line.length > 1 ? formatLength(lineLength(line)) : '');
			box.find('.trDone').prop('disabled', lineLength(line) < 5);
			box.find('.trUndo').prop('disabled', !undo.length);
		}
		function change(next) {
			if (next.length > MAX_DRAWN_POINTS) {
				box.find('.trError').text('Linjen har för många punkter.');
				return;
			}
			undo.push(line);
			line = next;
			show();
		}
		function dot(i, ll) {
			return L.marker(ll, {
				draggable: true,
				autoPan: true,
				zIndexOffset: 3000,
				icon: L.divIcon({className: 'trailReportHandle trailDrawingDot', iconSize: null})
			}).on('drag', function() {
				var moved = line.slice();
				moved[i] = this.getLatLng();
				drawn.setLatLngs(moved);
			}).on('dragend', function() {
				var moved = line.slice();
				moved[i] = this.getLatLng();
				change(moved);
			});
		}
		function add(e) {
			change(line.concat([e.latlng]));
		}
		// A new point in the middle of the line
		drawn.on('click', function(e) {
			L.DomEvent.stop(e);
			var best = 1, bestDistance = Infinity, p = map.latLngToLayerPoint(e.latlng);
			for (var i = 1; i < line.length; i++) {
				var d = L.LineUtil.pointToSegmentDistance(p, map.latLngToLayerPoint(line[i - 1]), map.latLngToLayerPoint(line[i]));
				if (d < bestDistance) {
					bestDistance = d;
					best = i;
				}
			}
			change(line.slice(0, best).concat([e.latlng], line.slice(best)));
		});

		// The trails around it and what was marked, now only to look at
		$.each(state.graph.segments, function(key, s) {
			layers.addLayer(L.polyline($.map(s.verts, function(v) { return state.graph.latlngs[v]; }),
				{color: trailStyle.color, weight: 3, opacity: 0.7, interactive: false}));
		});
		var wrong = L.featureGroup($.map(marked().lines, function(l) {
			return L.polyline(l, {color: pickedStyle.color, weight: 5, opacity: 0.8, interactive: false});
		}));
		layers.addLayer(imagery).addLayer(wrong).addLayer(drawn).addLayer(dots);

		map.removeLayer(state.trails);
		map.removeLayer(state.picked);
		layers.addTo(map);
		$(map.getContainer()).addClass('trailDrawing');
		var doubleClick = map.doubleClickZoom.enabled();
		map.doubleClickZoom.disable();
		map.on('click', add);
		state.stopDrawing = function() {
			map.off('click', add);
			if (doubleClick) map.doubleClickZoom.enable();
			$(map.getContainer()).removeClass('trailDrawing');
			map.removeLayer(layers);
		};
		function back() {
			state.stopDrawing();
			state.stopDrawing = null;
			state.trails.addTo(map);
			state.picked.addTo(map);
			stepForm();
		}

		$('.content-box').hide();
		$('#grayout').hide();
		$('.dynamic-text').empty();
		$('#shareBox').empty().append(box).show();
		box.find('.trDone').click(function() {
			state.proposal = line;
			back();
		});
		box.find('.trUndo').click(function() {
			line = undo.pop();
			box.find('.trError').text('');
			show();
		});
		box.find('.trBack').click(back);
		if (map.getZoom() < 14) map.fitBounds(wrong.getBounds(), {maxZoom: 16, padding: [40, 40]});
		show();
	}

	function init() {
		var Button = L.Control.extend({
			options: {position: 'topright'},
			onAdd: function() {
				var container = L.DomUtil.create('div', 'leaflet-bar');
				container.innerHTML = "<a href='#' class='trailReport text-bar-links' title='Rapportera en led som ska ändras'>Felaktig led</a>";
				return container;
			}
		});
		map.addControl(new Button());
		$(document).on('click', '.trailReport', function() {
			start();
			return false;
		});
		// A click outside the form closes it, like the other boxes; then the report is dropped too
		$('#grayout').on('click', close);
	}

	return {init: init, start: start, close: close};
})();
