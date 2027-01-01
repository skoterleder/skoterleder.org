// Measure on the map: the ruler button and "Mät på kartan" in the menu. The line is drawn with js/line-draw.js.
var Measure = (function() {
	var draw = null, box = null;

	function start() {
		if (draw) return;
		// Another tool (print, GPX area, trail area, report) is using the box on the map
		if (TrailArea.isEditing() || $('#shareBox').children().length) return;
		hideContentBox();
		hidebox('#newMarkerBox');
		hidebox('#showMarkerBox');
		map.closePopup();

		// One row: the length and two buttons
		box = $("<div class='measureBox'><span class='measureLength'></span>" +
			"<input type='button' value='Ångra' class='inputbutton measureUndo'>" +
			"<input type='button' value='Stäng' class='inputbutton measureClose'></div>");
		$('#shareBox').empty().append(box).show();
		$(map.getContainer()).addClass('measuring');
		$('.measureControl').addClass('active');

		draw = new LineDraw(map, {
			style: {color: '#1d4f7c', weight: 4, opacity: 0.9, className: 'measureLine'},
			onChange: update
		});
		update([]);
		box.find('.measureUndo').click(function() { draw.undo(); });
		box.find('.measureClose').click(stop);
		$(document).on('keydown.measure', function(e) {
			if (e.key === 'Escape') stop();
		});
		if (window.trackPageview) trackPageview('measure');
	}

	function update(line) {
		box.find('.measureLength').toggleClass('measureHint', line.length < 2)
			.text(line.length < 2 ? 'Tryck på kartan för att mäta' : LineDraw.formatLength(LineDraw.lineLength(line)));
		box.find('.measureUndo').prop('disabled', !draw || !draw.canUndo());
	}

	// Also called by the other tools when they start, since they use the same box and the clicks on the map
	function stop() {
		if (!draw) return;
		draw.stop();
		draw = null;
		box = null;
		$('#shareBox').empty().hide();
		$(map.getContainer()).removeClass('measuring');
		$('.measureControl').removeClass('active');
		$(document).off('keydown.measure');
	}

	function init() {
		var Button = L.Control.extend({
			options: {position: 'bottomright'},
			onAdd: function() {
				var container = L.DomUtil.create('div', 'leaflet-bar measureControl');
				container.innerHTML = '<a href="#" title="Mät avstånd" aria-label="Mät avstånd">' + svgIcon('ruler') + '</a>';
				L.DomEvent.disableClickPropagation(container);
				return container;
			}
		});
		map.addControl(new Button());
		$('.measureControl a').click(function() {
			if (draw) stop(); else start();
			return false;
		});
	}

	return {init: init, start: start, stop: stop};
})();
