/*! AutoCAD (DXF) version converter */
(function () {
	'use strict';
	var VPT = window.VPT, U = VPT.u, h = U.h, E = VPT.engines;

	/* ===================================================== AutoCAD DXF converter */
	var VERSIONS = { AC1006: 'R10', AC1009: 'R11 / R12', AC1012: 'R13', AC1014: 'R14', AC1015: 'AutoCAD 2000', AC1018: 'AutoCAD 2004', AC1021: 'AutoCAD 2007', AC1024: 'AutoCAD 2010', AC1027: 'AutoCAD 2013', AC1032: 'AutoCAD 2018 / newer' };
	var TARGETS = [['AC1027', 'AutoCAD 2013 - 2017'], ['AC1024', 'AutoCAD 2010 - 2012'], ['AC1021', 'AutoCAD 2007 - 2009'], ['AC1018', 'AutoCAD 2004 - 2006'], ['AC1015', 'AutoCAD 2000 - 2002']];
	var NEWER = { HELIX: 1021, MLEADER: 1021, MULTILEADER: 1021, LIGHT: 1021, SUN: 1021, ARC_DIMENSION: 1021, SURFACE: 1021, EXTRUDEDSURFACE: 1021, LOFTEDSURFACE: 1021, REVOLVEDSURFACE: 1021, SWEPTSURFACE: 1021, PLANESURFACE: 1021, NURBSSURFACE: 1021, DGNUNDERLAY: 1021, DWFUNDERLAY: 1021, MESH: 1024, PDFUNDERLAY: 1024, POINTCLOUD: 1024 };
	function vnum(c) { return parseInt(String(c).slice(2), 10); }

	function convertDxf(text, target, report) {
		var lines = text.split(/\r\n|\n|\r/), out = [], tn = vnum(target), section = '', skipping = false, lastVar = '';
		var removed = {};
		var esc = tn < 1021;
		for (var i = 0; i + 1 < lines.length; i += 2) {
			var code = lines[i].trim(), val = lines[i + 1];
			if (code === '0') {
				var t = val.trim();
				skipping = false;
				if (t === 'SECTION') { section = (lines[i + 3] || '').trim(); }
				else if (t === 'ENDSEC') { section = ''; }
				else if ((section === 'ENTITIES' || section === 'BLOCKS') && NEWER[t] && tn < NEWER[t]) { skipping = true; removed[t] = (removed[t] || 0) + 1; continue; }
			}
			if (skipping) { continue; }
			if (code === '9') { lastVar = val.trim(); }
			else if (section === 'HEADER' && lastVar === '$ACADVER' && code === '1') { val = target; lastVar = ''; }
			else if (section === 'HEADER' && lastVar === '$DWGCODEPAGE' && code === '3' && esc) { val = 'ANSI_1252'; lastVar = ''; }
			if (esc && /[^\x00-\x7F]/.test(val)) { val = val.replace(/[^\x00-\x7F]/g, function (c) { return '\\U+' + ('0000' + c.charCodeAt(0).toString(16).toUpperCase()).slice(-4); }); }
			out.push(lines[i], val);
		}
		report.removed = removed;
		return out.join('\r\n') + '\r\n';
	}

		var SHORT = { AC1027: '2013', AC1024: '2010', AC1021: '2007', AC1018: '2004', AC1015: '2000' };
	var UNITS = { 1: 'Inch', 2: 'Feet', 4: 'mm', 5: 'cm', 6: 'Metre' };
	var MAX = 60 * 1024 * 1024;
	function name(c) { return VERSIONS[c] || c; }

	function analyze(text) {
		var L = text.split(/\r\n|\n|\r/), r = { count: 0, types: {}, layers: {}, shapes: [], units: '' }, sec = '', v = '', e = null, poly = null;
		function flush() {
			if (!e || r.shapes.length > 20000) { e = null; return; }
			var g = e.g, n = r.shapes.length;
			if (e.t === 'LINE') { r.shapes.push({ p: [[+g[10], +g[20]], [+g[11], +g[21]]] }); }
			else if (e.t === 'CIRCLE' || e.t === 'ARC') { r.shapes.push({ c: [+g[10], +g[20], +g[40]], a: e.t === 'ARC' ? [+g[50], +g[51]] : [0, 360] }); }
			else if (e.t === 'LWPOLYLINE') { if (e.p.length && (+g[70] & 1)) { e.p.push(e.p[0]); } r.shapes.push({ p: e.p }); }
			else if (e.t === 'POLYLINE') { poly = { p: [] }; r.shapes.push(poly); }
			else if (e.t === 'VERTEX' && poly) { poly.p.push([+g[10], +g[20]]); }
			if (r.shapes.length > n) { r.shapes[n].l = g[8] || '0'; }
			e = null;
		}
		for (var i = 0; i + 1 < L.length; i += 2) {
			var c = L[i].trim(), x = L[i + 1].trim();
			if (c === '0') {
				flush();
				if (x === 'SECTION') { sec = (L[i + 3] || '').trim(); }
				else if (x === 'ENDSEC') { sec = ''; }
				else if (sec === 'ENTITIES') {
					if (x !== 'VERTEX' && x !== 'SEQEND') { r.count++; r.types[x] = (r.types[x] || 0) + 1; }
					e = { t: x, g: {}, p: [] };
				}
			} else if (c === '9') { v = x; }
			else if (sec === 'HEADER' && v === '$INSUNITS' && c === '70') { r.units = UNITS[x] || ''; }
			else if (e) {
				if (c === '8' && e.t !== 'VERTEX' && e.t !== 'SEQEND') { r.layers[x] = (r.layers[x] || 0) + 1; }
				e.g[c] = x;
				if (e.t === 'LWPOLYLINE' && c === '20') { e.p.push([+e.g[10], +x]); }
			}
		}
		flush();
		return r;
	}

	function read(file) {
		if (file.size > MAX) { return Promise.resolve({ err: 'File is larger than 60 MB.' }); }
		return file.arrayBuffer().then(function (ab) {
			var head = new TextDecoder('windows-1252').decode(ab.slice(0, 400000));
			if (/^AC10\d\d/.test(head)) { return { dwg: head.slice(0, 6) }; }
			if (head.indexOf('AutoCAD Binary DXF') === 0) { return { err: 'Binary DXF. Save it as ASCII DXF and add it again.' }; }
			var m = /\$ACADVER\s+1\s+(AC\d{4})/.exec(head);
			if (!m) { return { err: 'Drawing version not found. This is not a readable ASCII DXF.' }; }
			var text = new TextDecoder(vnum(m[1]) < 1021 ? 'windows-1252' : 'utf-8').decode(ab), r = analyze(text);
			r.ver = m[1]; r.text = text;
			return r;
		}).catch(function () { return { err: 'Could not read this file.' }; });
	}

	function draw(cv, d) {
		var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, v = d.view, W = cv.width, H = cv.height, g = cv.getContext('2d');
		function box(x, y) { if (isFinite(x) && isFinite(y)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } }
		d.shapes.forEach(function (s) { if (s.p) { s.p.forEach(function (p) { box(p[0], p[1]); }); } else { box(s.c[0] - s.c[2], s.c[1] - s.c[2]); box(s.c[0] + s.c[2], s.c[1] + s.c[2]); } });
		g.setTransform(1, 0, 0, 1, 0, 0);
		g.fillStyle = d.light ? '#ffffff' : '#0f2447'; g.fillRect(0, 0, W, H);
		if (x0 === Infinity) { g.fillStyle = '#7f95bd'; g.font = '28px sans-serif'; g.textAlign = 'center'; g.fillText('No preview for this drawing', W / 2, H / 2); return; }
		var k = Math.min((W - 40) / (x1 - x0 || 1), (H - 40) / (y1 - y0 || 1)) * v.z;
		function X(x) { return W / 2 + v.x + (x - (x0 + x1) / 2) * k; }
		function Y(y) { return H / 2 + v.y - (y - (y0 + y1) / 2) * k; }
		g.strokeStyle = d.light ? '#101828' : '#e6f0ff'; g.lineWidth = 1.5;
		d.shapes.forEach(function (s) {
			if (d.hidden[s.l]) { return; }
			g.beginPath();
			if (s.p) { s.p.forEach(function (p, i) { g[i ? 'lineTo' : 'moveTo'](X(p[0]), Y(p[1])); }); }
			else { g.arc(X(s.c[0]), Y(s.c[1]), s.c[2] * k, -s.a[0] * Math.PI / 180, -s.a[1] * Math.PI / 180, true); }
			g.stroke();
		});
	}

	/* Remove model entities that sit on switched-off layers. Block definitions are left untouched. */
	function dropLayers(text, hidden) {
		var L = text.split(/\r\n|\n|\r/), out = [], rec = [], sec = '', parent = false;
		function end() {
			if (!rec.length) { return; }
			var type = rec[1].trim(), layer = null, drop = false;
			for (var j = 2; j + 1 < rec.length; j += 2) { if (rec[j].trim() === '8') { layer = rec[j + 1].trim(); break; } }
			if (type === 'SECTION') { sec = (rec[3] || '').trim(); }
			else if (type === 'ENDSEC') { sec = ''; }
			else if (sec === 'ENTITIES') {
				if (type === 'VERTEX' || type === 'ATTRIB' || type === 'SEQEND') { drop = parent; }
				else { drop = !!(layer !== null && hidden[layer]); parent = drop; }
			}
			if (!drop) { for (var n = 0; n < rec.length; n++) { out.push(rec[n]); } }
			rec = [];
		}
		for (var i = 0; i + 1 < L.length; i += 2) {
			if (L[i].trim() === '0') { end(); }
			rec.push(L[i], L[i + 1]);
		}
		end();
		return out.join('\r\n') + '\r\n';
	}

	function button(text, onclick) { return h('button', { type: 'button', class: 'cad-btn', text: text, onclick: onclick }); }

	function viewer(d, file) {
		d.view = d.view || { z: 1, x: 0, y: 0 };
		var cv = h('canvas', { width: 900, height: 540, role: 'img', 'aria-label': 'Drawing preview' }), last = null;
		var wrap = h('div', { class: 'cad-view' });
		function paint() { cv.style.touchAction = d.view.z > 1 ? 'none' : 'pan-y'; draw(cv, d); }
		function zoom(f) { var z = Math.max(0.5, Math.min(40, d.view.z * f)), r = z / d.view.z; d.view = { z: z, x: d.view.x * r, y: d.view.y * r }; paint(); }
		cv.addEventListener('pointerdown', function (e) { last = e; cv.setPointerCapture(e.pointerId); });
		cv.addEventListener('pointerup', function () { last = null; });
		cv.addEventListener('pointercancel', function () { last = null; });
		cv.addEventListener('pointermove', function (e) {
			if (!last) { return; }
			var k = cv.width / cv.clientWidth;
			d.view.x += (e.clientX - last.clientX) * k; d.view.y += (e.clientY - last.clientY) * k; last = e; paint();
		});
		cv.addEventListener('wheel', function (e) { if (e.ctrlKey) { e.preventDefault(); zoom(e.deltaY < 0 ? 1.2 : 0.83); } }, { passive: false });
		U.append(wrap, [
			h('div', { class: 'cad-bar' }, [
				button('Zoom in', function () { zoom(1.4); }),
				button('Zoom out', function () { zoom(0.7); }),
				button('Fit', function () { d.view = { z: 1, x: 0, y: 0 }; paint(); }),
				button('Light / dark', function () { d.light = !d.light; paint(); }),
				button('Full screen', function () { if (document.fullscreenElement) { document.exitFullscreen(); } else if (wrap.requestFullscreen) { wrap.requestFullscreen(); } }),
				button('Save PNG', function () { cv.toBlob(function (b) { U.download(b, U.baseName(file.name) + '.png'); }); })
			]),
			cv,
			h('small', { text: 'Drag to move. Preview shows lines, polylines, arcs and circles only.' })
		]);
		paint();
		return { el: wrap, paint: paint };
	}

	function panel(title, kids) { var el = h('details', { class: 'cad-panel' }, [h('summary', { text: title }), h('div', { class: 'cad-list' }, kids)]); el.open = true; return el; }

	function report(d, file) {
		function rows(o) { return Object.keys(o).map(function (k) { return '  ' + k + ': ' + o[k]; }).join('\n'); }
		var text = ['Drawing report: ' + file.name, 'Version: ' + name(d.ver), 'Units: ' + (d.units || 'Not set'), 'Objects: ' + d.count, '', 'Object types', rows(d.types), '', 'Layers', rows(d.layers)].join('\n');
		U.download(new Blob([text], { type: 'text/plain' }), U.baseName(file.name) + '-report.txt');
	}

	E.cad_convert = function () {
		var cache = new Map(), files = [], target = '', active = 0, root, format = 'dxf', tool = null, api;

		function lost(d) {
			return Object.keys(d.types).filter(function (t) { return NEWER[t] && vnum(target) < NEWER[t]; }).map(function (t) { return t + ' \u00D7' + d.types[t]; });
		}
		function stat(label, value) { return h('div', { class: 'cad-stat' }, [h('b', { text: String(value) }), h('span', { text: label })]); }

		function render() {
			root.innerHTML = '';
			if (tool && tool.runBtn) { tool.runBtn.style.display = format === 'dwg' ? 'none' : ''; }
			var data = files.map(function (f) { return cache.get(f); });
			if (data.some(function (d) { return !d; })) { root.appendChild(U.alert('info', 'Reading your drawing...')); return; }
			var top = Math.max.apply(null, data.map(function (d) { return d.ver || d.dwg ? vnum(d.ver || d.dwg) : 0; }));
			var options = TARGETS.filter(function (t) { return vnum(t[0]) < top; });
			if (!options.some(function (t) { return t[0] === target; })) { target = options.length ? options[0][0] : ''; }
			if (options.length) {
				var set = h('fieldset', { class: 'cad-targets' }, [h('legend', { text: 'Save as version' })]);
				options.forEach(function (t) {
					var inp = h('input', { type: 'radio', name: 'cad-target', value: t[0] });
					inp.checked = t[0] === target;
					inp.addEventListener('change', function () { target = t[0]; render(); var on = root.querySelector('input:checked'); if (on) { on.focus(); } });
					U.append(set, h('label', { class: 'cad-target' }, [inp, h('b', { text: SHORT[t[0]] }), h('span', { text: t[1] })]));
				});
				root.appendChild(set);
			}
			active = Math.min(active, files.length - 1);
			var tabs = h('div', { class: 'cad-tabs' });
			if (files.length > 1) {
				files.forEach(function (f, i) { tabs.appendChild(h('button', { type: 'button', class: 'cad-tab' + (i === active ? ' is-on' : ''), 'aria-pressed': String(i === active), text: f.name, onclick: function () { active = i; render(); } })); });
				root.appendChild(tabs);
			}
			var d = data[active];
			if (!d) { return; }
			if (d.err) { root.appendChild(U.alert('err', d.err)); return; }
			if (d.dwg) {
				var low = target && vnum(target) < vnum(d.dwg);
				U.append(root, [
					h('div', { class: 'cad-stats' }, [stat('Format', 'DWG'), stat('Current version', name(d.dwg)), stat('File size', U.fmtSize(files[active].size)), stat('Convert to', low ? SHORT[target] : 'Not needed')]),
					U.alert('warn', 'DWG files are not converted on this page. Your browser can read the version, but cannot write DWG. Use the free ODA File Converter on a computer:'),
					low ? h('ol', { class: 'cad-steps' }, ['Install and open ODA File Converter.', 'Put your DWG in a folder and pick it as the input folder.', 'Pick a different output folder.', 'Set the output version to ' + SHORT[target] + ' DWG.', 'Click Start, then open the new file and run AUDIT.'].map(function (t) { return h('li', { text: t }); }))
						: U.alert('info', 'This DWG is already at the oldest version listed here.')
				]);
				return;
			}
			d.hidden = d.hidden || {};
			var view = viewer(d, files[active]);
			var layers = Object.keys(d.layers).map(function (l) {
				var c = U.check(l + ' (' + d.layers[l] + ')', !d.hidden[l]);
				c.input.addEventListener('change', function () { if (c.input.checked) { delete d.hidden[l]; } else { d.hidden[l] = true; } view.paint(); });
				return c;
			});
			var gone = target && vnum(target) < vnum(d.ver) ? lost(d) : [];
			var msg = !target || vnum(target) >= vnum(d.ver) ? U.alert('info', 'Already at this version or older, so this file will be skipped.')
				: gone.length ? U.alert('warn', 'These objects will be removed: ' + gone.join(', '))
				: U.alert('info', 'No known newer-only objects found in this drawing.');
			U.append(root, [
				view.el,
				h('div', { class: 'cad-stats' }, [stat('Current version', name(d.ver)), stat('Objects', d.count), stat('Layers', Object.keys(d.layers).length), stat('Units', d.units || 'Not set')]),
				msg,
				panel('Layers: untick to leave out of the converted file', layers),
				panel('Object details', Object.keys(d.types).map(function (t) { return h('span', { text: t + ': ' + d.types[t] }); })),
				button('Download drawing report', function () { report(d, files[active]); })
			]);
		}

		var FORMATS = {
			dxf: ['DXF file', 'Convert here in your browser', 'Drop your DXF drawings here', 'ASCII DXF, up to 60 MB each. Files stay on your device.'],
			dwg: ['DWG file', 'Check version and get steps', 'Drop your DWG drawing here', 'Shows the DWG version and how to convert it. No conversion on this page.']
		};
		function start(t, drop, input) {
			tool = t;
			var group = h('fieldset', { class: 'cad-formats' }, [h('legend', { text: 'Which file do you have?' })]);
			function apply() {
				api.accept = ['.' + format]; input.accept = '.' + format;
				drop.querySelector('.vpt-drop__title').textContent = FORMATS[format][2];
				drop.querySelector('.vpt-drop__hint').textContent = FORMATS[format][3];
				drop.setAttribute('aria-label', FORMATS[format][2]);
			}
			Object.keys(FORMATS).forEach(function (key) {
				var inp = h('input', { type: 'radio', name: 'cad-format', value: key });
				inp.checked = key === format;
				inp.addEventListener('change', function () { format = key; apply(); });
				U.append(group, h('label', { class: 'cad-target cad-format' }, [inp, h('b', { text: FORMATS[key][0] }), h('span', { text: FORMATS[key][1] })]));
			});
			t.root.insertBefore(group, drop);
			apply();
		}

		return (api = {
			start: start,
			accept: ['.dxf'], multiple: true, dropTitle: 'Drop your DXF drawings here', button: 'Convert drawings',
			hint: 'ASCII DXF, up to 60 MB each. Files stay on your device.',
			build: function (box) {
				root = h('div', { class: 'cad' });
				U.append(box, [root]);
				return {
					files: function (list) {
						files = list.slice(); render();
						files.forEach(function (f) { if (!cache.has(f)) { read(f).then(function (d) { cache.set(f, d); render(); }); } });
					},
					validate: function () {
						if (files.some(function (f) { return !cache.get(f); })) { return 'Still reading your files. Try again in a moment.'; }
						if (!files.some(function (f) { var d = cache.get(f); return d.ver && target && vnum(d.ver) > vnum(target); })) { return 'No DXF file here needs converting.'; }
						return '';
					}
				};
			},
			run: function (list, o, ctx) {
				var outs = [], notes = [], skipped = 0, chain = Promise.resolve();
				list.forEach(function (f, i) {
					chain = chain.then(function () {
						var d = cache.get(f);
						ctx.progress(i / list.length, 'Converting ' + f.name);
						return U.tick().then(function () {
							if (!d.ver || vnum(d.ver) <= vnum(target)) { skipped++; return; }
							var off = Object.keys(d.hidden || {}), src = off.length ? dropLayers(d.text, d.hidden) : d.text;
							if (off.length) { notes.push(f.name + ': layers left out: ' + off.join(', ')); }
							var rep = {}, res = convertDxf(src, target, rep), gone = Object.keys(rep.removed);
							if (gone.length) { notes.push(f.name + ': removed ' + gone.map(function (n) { return n + ' \u00D7' + rep.removed[n]; }).join(', ')); }
							outs.push({ name: U.baseName(f.name) + '-v' + SHORT[target] + '.dxf', blob: new Blob([res], { type: 'application/dxf' }) });
						});
					});
				});
				return chain.then(function () {
					var note = outs.length + ' file(s) saved as ' + name(target) + '.' + (skipped ? ' ' + skipped + ' skipped.' : '') + (notes.length ? ' ' + notes.join('; ') + '.' : '') + ' Open in your CAD software and run AUDIT to check.';
					return { outputs: outs, note: note };
				});
			}
		});
	};
})();
