// Small polygon editor for Leaflet (1.7 and later), used for trail areas and the GPX download area.
//
//   var editor = new L.AreaEditor(map);
//   editor.on('change', function (e) { ... e.count, e.closed, e.valid, e.selfIntersects, e.areaKm2 ... });
//   editor.draw();            // click on the map to add corners, click the first corner (or double click) to close
//   editor.edit(latlngs);     // edit an existing polygon
//   editor.undo(); editor.getLatLngs(); editor.stop();
//
// While editing: drag a corner to move it, click a corner to remove it, drag or click the light point
// in the middle of a side to add a corner there, drag the centre handle to move the whole area.
(function () {
	'use strict';

	var MAX_UNDO = 100;

	function handleIcon(cls) {
		// Size and centring come from css/skoterleder.css, so touch screens can get bigger handles
		return L.divIcon({ className: 'area-editor-handle ' + cls, iconSize: null, html: '' });
	}

	function copyLatLngs(latlngs) {
		return latlngs.map(function (ll) { return L.latLng(ll.lat, ll.lng); });
	}

	// Geodesic area in km² (same spherical formula as Leaflet.draw)
	function areaKm2(latlngs) {
		var n = latlngs.length, total = 0, rad = Math.PI / 180, R = 6378137;
		if (n < 3) return 0;
		for (var i = 0; i < n; i++) {
			var p1 = latlngs[i], p2 = latlngs[(i + 1) % n];
			total += (p2.lng - p1.lng) * rad * (2 + Math.sin(p1.lat * rad) + Math.sin(p2.lat * rad));
		}
		return Math.abs(total * R * R / 2) / 1e6;
	}

	function segmentsCross(a, b, c, d) {
		function orient(p, q, r) {
			var v = (q.lng - p.lng) * (r.lat - p.lat) - (q.lat - p.lat) * (r.lng - p.lng);
			return v > 0 ? 1 : (v < 0 ? -1 : 0);
		}
		var o1 = orient(a, b, c), o2 = orient(a, b, d), o3 = orient(c, d, a), o4 = orient(c, d, b);
		return o1 !== o2 && o3 !== o4 && o1 !== 0 && o2 !== 0 && o3 !== 0 && o4 !== 0;
	}

	// True when two sides that are not neighbours cross each other
	function selfIntersects(latlngs) {
		var n = latlngs.length;
		if (n < 4) return false;
		for (var i = 0; i < n; i++) {
			var a = latlngs[i], b = latlngs[(i + 1) % n];
			for (var j = i + 2; j < n; j++) {
				if (i === 0 && j === n - 1) continue; // first and last side share a corner
				if (segmentsCross(a, b, latlngs[j], latlngs[(j + 1) % n])) return true;
			}
		}
		return false;
	}

	L.AreaEditor = L.Evented.extend({
		options: {
			color: '#d38356',
			fillColor: '#dfd743',
			fillOpacity: 0.2,
			maxPoints: 1000
		},

		initialize: function (map, options) {
			L.setOptions(this, options);
			this._map = map;
			this._latlngs = [];
			this._undo = [];
			this._mode = null;
			this._handles = L.layerGroup();
			this._lastDragEnd = 0;
		},

		// Start drawing a new polygon from scratch
		draw: function () {
			this.stop();
			var map = this._map;
			this._mode = 'draw';
			this._latlngs = [];
			this._undo = [];
			this._line = L.polyline([], { color: this.options.color, weight: 3, interactive: false }).addTo(map);
			this._guide = L.polyline([], { color: this.options.color, weight: 2, dashArray: '4,6', interactive: false }).addTo(map);
			this._handles.addTo(map);
			this._listen(true);
			this._fire();
			return this;
		},

		// Edit an existing polygon: array of L.LatLng or [lat, lng]
		edit: function (latlngs) {
			this.stop();
			var list = (latlngs || []).map(function (ll) { return L.latLng(ll); });
			// A closed ring repeats the first corner at the end
			if (list.length > 1 && list[0].equals(list[list.length - 1])) list.pop();
			this._latlngs = list;
			this._undo = [];
			if (list.length < 3) return this.draw();
			this._startEdit();
			return this;
		},

		// Close the polygon while drawing
		finish: function () {
			if (this._mode !== 'draw' || this._latlngs.length < 3) return false;
			this._listen(false);
			this._map.removeLayer(this._line);
			this._map.removeLayer(this._guide);
			this._line = this._guide = null;
			this._startEdit();
			this.fire('drawend');
			return true;
		},

		undo: function () {
			if (!this._undo.length) return false;
			var previous = this._undo.pop();
			if (this._mode === 'edit' && previous.length < 3) {
				// Undoing back into the drawing phase
				var stack = this._undo;
				this.draw();
				this._undo = stack;
				this._latlngs = previous;
				this._redrawDraw();
				this._fire();
				return true;
			}
			this._latlngs = previous;
			if (this._mode === 'draw') this._redrawDraw();
			else this._redrawEdit();
			this._fire();
			return true;
		},

		canUndo: function () {
			return this._undo.length > 0;
		},

		getLatLngs: function () {
			return copyLatLngs(this._latlngs);
		},

		// A polygon layer that is not on the map, e.g. for toGeoJSON()
		getPolygon: function () {
			return L.polygon(this.getLatLngs());
		},

		getBounds: function () {
			return L.latLngBounds(this._latlngs);
		},

		isClosed: function () {
			return this._mode === 'edit';
		},

		isValid: function () {
			return this._mode === 'edit' && this._latlngs.length >= 3 && !selfIntersects(this._latlngs);
		},

		isActive: function () {
			return this._mode !== null;
		},

		stop: function () {
			if (this._mode === 'draw') {
				this._listen(false);
				if (this._line) this._map.removeLayer(this._line);
				if (this._guide) this._map.removeLayer(this._guide);
				this._line = this._guide = null;
			}
			this._removeEditLayers();
			this._handles.clearLayers();
			this._map.removeLayer(this._handles);
			L.DomEvent.off(document, 'keydown', this._onKey, this);
			this._mode = null;
			return this;
		},

		// ---- drawing ----

		_listen: function (on) {
			var map = this._map, method = on ? 'on' : 'off';
			map[method]('click', this._onDrawClick, this);
			map[method]('mousemove', this._onDrawMove, this);
			map[method]('dblclick', this._onDrawDblClick, this);
			if (on) L.DomEvent.on(document, 'keydown', this._onKey, this);
			if (on) {
				this._dblZoom = map.doubleClickZoom.enabled();
				map.doubleClickZoom.disable();
				L.DomUtil.addClass(map.getContainer(), 'area-editor-drawing');
			} else {
				if (this._dblZoom) map.doubleClickZoom.enable();
				L.DomUtil.removeClass(map.getContainer(), 'area-editor-drawing');
			}
		},

		_onDrawClick: function (e) {
			var list = this._latlngs, map = this._map;
			if (list.length) {
				var point = map.latLngToContainerPoint(e.latlng);
				// The two clicks of a double click land on the same spot: ignore the second
				if (point.distanceTo(map.latLngToContainerPoint(list[list.length - 1])) < 6) return;
			}
			if (list.length >= this.options.maxPoints) return;
			this._pushUndo();
			list.push(e.latlng);
			this._redrawDraw();
			this._fire();
		},

		_onDrawMove: function (e) {
			var list = this._latlngs;
			if (!list.length) return;
			var guide = [list[list.length - 1], e.latlng];
			if (list.length >= 2) guide.push(list[0]);
			this._guide.setLatLngs(guide);
		},

		_onDrawDblClick: function () {
			this.finish();
		},

		_onKey: function (e) {
			var tag = (e.target && e.target.tagName) || '';
			if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
			if (e.key === 'Backspace' || (e.key === 'z' && (e.ctrlKey || e.metaKey))) {
				if (this.undo()) L.DomEvent.preventDefault(e);
			} else if (e.key === 'Enter') {
				this.finish();
			}
		},

		_redrawDraw: function () {
			var self = this, list = this._latlngs;
			this._line.setLatLngs(list);
			this._guide.setLatLngs([]);
			this._handles.clearLayers();
			list.forEach(function (ll, i) {
				var first = i === 0;
				var marker = L.marker(ll, {
					icon: handleIcon('area-editor-vertex' + (first ? ' area-editor-first' + (list.length >= 3 ? ' area-editor-closable' : '') : '')),
					interactive: first,
					keyboard: false,
					zIndexOffset: first ? 1000 : 0
				});
				if (first) {
					marker.on('click', function (e) {
						L.DomEvent.stopPropagation(e);
						self.finish();
					});
				}
				self._handles.addLayer(marker);
			});
		},

		// ---- editing ----

		_startEdit: function () {
			this._mode = 'edit';
			this._polygon = L.polygon(this._latlngs, {
				color: this.options.color,
				fillColor: this.options.fillColor,
				fillOpacity: this.options.fillOpacity,
				weight: 3,
				interactive: false
			}).addTo(this._map);
			this._handles.addTo(this._map);
			L.DomEvent.on(document, 'keydown', this._onKey, this);
			this._redrawEdit();
			this._fire();
		},

		_removeEditLayers: function () {
			if (this._polygon) this._map.removeLayer(this._polygon);
			this._polygon = null;
		},

		_redrawEdit: function () {
			var self = this, list = this._latlngs, n = list.length;
			this._polygon.setLatLngs(list);
			this._handles.clearLayers();
			this._mids = [];

			list.forEach(function (ll, i) {
				var vertex = L.marker(ll, { icon: handleIcon('area-editor-vertex'), draggable: true, keyboard: false, zIndexOffset: 500 });
				vertex.on('dragstart', function () { self._pushUndo(); });
				vertex.on('drag', function (e) {
					list[i] = e.target.getLatLng();
					self._polygon.setLatLngs(list);
					self._moveMid((i - 1 + n) % n);
					self._moveMid(i);
				});
				vertex.on('dragend', function () { self._afterDrag(); });
				vertex.on('click', function () {
					// Click (not drag) removes the corner; a polygon needs at least three
					if (Date.now() - self._lastDragEnd < 300 || list.length <= 3) return;
					self._pushUndo();
					list.splice(i, 1);
					self._redrawEdit();
					self._fire();
				});
				self._handles.addLayer(vertex);
			});

			list.forEach(function (ll, i) {
				var mid = L.marker(self._midpoint(i), { icon: handleIcon('area-editor-mid'), draggable: true, keyboard: false });
				var inserted = false;
				mid.on('dragstart', function () {
					self._pushUndo();
					list.splice(i + 1, 0, mid.getLatLng());
					inserted = true;
				});
				mid.on('drag', function (e) {
					list[i + 1] = e.target.getLatLng();
					self._polygon.setLatLngs(list);
				});
				mid.on('dragend', function () { self._afterDrag(); });
				mid.on('click', function () {
					if (inserted || Date.now() - self._lastDragEnd < 300 || list.length >= self.options.maxPoints) return;
					self._pushUndo();
					list.splice(i + 1, 0, mid.getLatLng());
					self._redrawEdit();
					self._fire();
				});
				self._mids.push(mid);
				self._handles.addLayer(mid);
			});

			var move = L.marker(L.latLngBounds(list).getCenter(), {
				icon: handleIcon('area-editor-move'),
				draggable: true,
				keyboard: false,
				title: 'Dra för att flytta hela området',
				zIndexOffset: 1000
			});
			var start, original;
			move.on('dragstart', function () {
				self._pushUndo();
				start = move.getLatLng();
				original = copyLatLngs(list);
				// Hide the corner handles while the whole area moves
				self._handles.eachLayer(function (layer) { if (layer !== move) self._handles.removeLayer(layer); });
			});
			move.on('drag', function () {
				var now = move.getLatLng(), dLat = now.lat - start.lat, dLng = now.lng - start.lng;
				for (var k = 0; k < original.length; k++) {
					list[k] = L.latLng(original[k].lat + dLat, original[k].lng + dLng);
				}
				self._polygon.setLatLngs(list);
			});
			move.on('dragend', function () { self._afterDrag(); });
			this._handles.addLayer(move);
		},

		_midpoint: function (i) {
			var list = this._latlngs, a = list[i], b = list[(i + 1) % list.length];
			return L.latLng((a.lat + b.lat) / 2, (a.lng + b.lng) / 2);
		},

		_moveMid: function (i) {
			if (this._mids && this._mids[i]) this._mids[i].setLatLng(this._midpoint(i));
		},

		_afterDrag: function () {
			this._lastDragEnd = Date.now();
			this._redrawEdit();
			this._fire();
		},

		// ---- shared ----

		_pushUndo: function () {
			this._undo.push(copyLatLngs(this._latlngs));
			if (this._undo.length > MAX_UNDO) this._undo.shift();
		},

		_fire: function () {
			var crossing = this._mode === 'edit' && selfIntersects(this._latlngs);
			this.fire('change', {
				count: this._latlngs.length,
				closed: this._mode === 'edit',
				selfIntersects: crossing,
				valid: this._mode === 'edit' && this._latlngs.length >= 3 && !crossing,
				areaKm2: this._mode === 'edit' ? areaKm2(this._latlngs) : 0,
				canUndo: this._undo.length > 0
			});
		}
	});

	L.AreaEditor.areaKm2 = areaKm2;
	L.AreaEditor.selfIntersects = selfIntersects;
})();
