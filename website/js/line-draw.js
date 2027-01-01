// Draw a line on the map point by point, with undo. Used for measuring (js/measure.js) and for drawing where a
// trail should go (js/trail-report.js).
//
//   var draw = new LineDraw(map, {line: [L.LatLng, ...], style: {...}, max: 300, onChange: fn, onMax: fn});
//   draw.getLatLngs(); draw.canUndo(); draw.undo(); draw.stop();
//
// Click on the map to add a point, drag a point to move it, and click on the line to add a point there.
// onChange is called after every change, and while a point is dragged, with the line as it looks right then.

function LineDraw(map, options) {
	var self = this;
	var line = (options.line || []).slice();
	var undo = []; // the line before each change
	var drawn = L.polyline(line, options.style);
	var dots = L.layerGroup();
	var layers = L.layerGroup([drawn, dots]).addTo(map);
	var doubleClick = map.doubleClickZoom.enabled();

	function changed(current) {
		if (options.onChange) options.onChange(current);
	}

	function show() {
		drawn.setLatLngs(line);
		dots.clearLayers();
		line.forEach(function(ll, i) { dots.addLayer(dot(i, ll)); });
		changed(line);
	}

	function change(next) {
		if (options.max && next.length > options.max) {
			if (options.onMax) options.onMax();
			return;
		}
		undo.push(line);
		line = next;
		show();
	}

	function dot(i, ll) {
		function moved(marker) {
			var next = line.slice();
			next[i] = marker.getLatLng();
			return next;
		}
		return L.marker(ll, {
			draggable: true,
			autoPan: true,
			zIndexOffset: 3000,
			// Size and look come from css/skoterleder.css, so touch screens get bigger handles
			icon: L.divIcon({className: 'trailReportHandle trailDrawingDot', iconSize: null})
		}).on('drag', function() {
			var next = moved(this);
			drawn.setLatLngs(next);
			changed(next);
		}).on('dragend', function() {
			change(moved(this));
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

	self.getLatLngs = function() { return line; };
	self.canUndo = function() { return undo.length > 0; };
	self.undo = function() {
		if (!undo.length) return;
		line = undo.pop();
		show();
	};
	self.stop = function() {
		map.off('click', add);
		if (doubleClick) map.doubleClickZoom.enable();
		map.removeLayer(layers);
	};

	map.doubleClickZoom.disable();
	map.on('click', add);
	show();
}

LineDraw.lineLength = function(line) {
	var length = 0;
	for (var i = 1; i < line.length; i++) length += L.CRS.Earth.distance(L.latLng(line[i - 1]), L.latLng(line[i]));
	return length;
};

LineDraw.formatLength = function(m) {
	return m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(1).replace('.', ',') + ' km';
};
