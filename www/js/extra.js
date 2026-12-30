/*! Valtara PDF Tools - extra engines: Background Eraser */
(function () {
	'use strict';
	var VPT = window.VPT, U = VPT.u, h = U.h, E = VPT.engines;

	/* ====================================================== Background eraser */
	function boxBlur(a, w, hh, r) {
		var t = new Float32Array(a.length), out = new Uint8ClampedArray(a.length), x, y, i, sum, k, n = 2 * r + 1;
		for (y = 0; y < hh; y++) {
			sum = 0; for (k = -r; k <= r; k++) { sum += a[y * w + Math.min(w - 1, Math.max(0, k))]; }
			for (x = 0; x < w; x++) { t[y * w + x] = sum / n; sum += a[y * w + Math.min(w - 1, x + r + 1)] - a[y * w + Math.max(0, x - r)]; }
		}
		for (x = 0; x < w; x++) {
			sum = 0; for (k = -r; k <= r; k++) { sum += t[Math.min(hh - 1, Math.max(0, k)) * w + x]; }
			for (y = 0; y < hh; y++) { out[y * w + x] = sum / n; sum += t[Math.min(hh - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x]; }
		}
		return out;
	}

	E.bg_remove = function () {
		var MAXD = 2400;
		var cur, ctx, orig, hist = [], key = [255, 255, 255], mode = 'erase', picking = false;
		var brush, tol, soft, contig, fmt, bgSel, bgColor, trim, stage, ring, msg, swatch, ready = false;

		function push() {
			hist.push(ctx.getImageData(0, 0, cur.width, cur.height));
			if (hist.length > 6) { hist.shift(); }
		}
		function sampleCorners() {
			var w = cur.width, hh = cur.height, pts = [[0, 0], [w - 6, 0], [0, hh - 6], [w - 6, hh - 6]], rs = [], gs = [], bs = [];
			pts.forEach(function (p) {
				var d = ctx.getImageData(Math.max(0, p[0]), Math.max(0, p[1]), Math.min(6, w), Math.min(6, hh)).data, r = 0, g = 0, b = 0, n = d.length / 4;
				for (var i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
				rs.push(r / n); gs.push(g / n); bs.push(b / n);
			});
			function med(a) { a.sort(function (x, y) { return x - y; }); return Math.round((a[1] + a[2]) / 2); }
			return [med(rs), med(gs), med(bs)];
		}
		function setKey(k) { key = k; swatch.style.background = 'rgb(' + k.join(',') + ')'; }

		function autoRemove() {
			if (!ready) { return; }
			push();
			var w = cur.width, hh = cur.height, n = w * hh, id = ctx.getImageData(0, 0, w, hh), d = id.data;
			var t = (parseInt(tol.value, 10) / 100) * 255 * 1.35, t2 = t * t, mask = new Uint8Array(n), i;
			function match(p) { var o = p * 4; if (d[o + 3] < 8) { return true; } var a = d[o] - key[0], b = d[o + 1] - key[1], c = d[o + 2] - key[2]; return a * a + b * b + c * c <= t2; }
			if (contig.input.checked) {
				var stack = new Int32Array(n), sp = 0;
				function seed(p) { if (!mask[p] && match(p)) { mask[p] = 1; stack[sp++] = p; } }
				for (i = 0; i < w; i++) { seed(i); seed((hh - 1) * w + i); }
				for (i = 0; i < hh; i++) { seed(i * w); seed(i * w + w - 1); }
				while (sp) {
					var p = stack[--sp], x = p % w;
					if (x > 0) { seed(p - 1); } if (x < w - 1) { seed(p + 1); } if (p >= w) { seed(p - w); } if (p < n - w) { seed(p + w); }
				}
			} else { for (i = 0; i < n; i++) { if (match(i)) { mask[i] = 1; } } }
			var alpha = new Uint8ClampedArray(n);
			for (i = 0; i < n; i++) { alpha[i] = mask[i] ? 0 : 255; }
			var r = parseInt(soft.value, 10);
			if (r > 0) { alpha = boxBlur(alpha, w, hh, r); }
			for (i = 0; i < n; i++) { if (alpha[i] < d[i * 4 + 3]) { d[i * 4 + 3] = alpha[i]; } }
			ctx.putImageData(id, 0, 0);
			msg.textContent = 'Background removed. Use the brush to fix small details, or Undo.';
		}

		function ai() {
			if (!ready) { return; }
			msg.textContent = 'Loading the AI model (first time only, about 40 MB)...';
			var go;
			try { go = import('https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.5.5/+esm'); } catch (e) { go = Promise.reject(e); }
			go.then(function (m) {
				var fn = m.removeBackground || (m.default && m.default.removeBackground) || m.default;
				return U.toBlob(cur, 'image/png').then(function (b) {
					return fn(b, { output: { format: 'image/png' }, progress: function (k, c, tt) { if (tt) { msg.textContent = 'AI is working... ' + Math.round(c / tt * 100) + '%'; } } });
				});
			}).then(function (blob) { return U.fileToImage(blob); }).then(function (r) {
				push(); ctx.clearRect(0, 0, cur.width, cur.height); ctx.drawImage(r.img, 0, 0, cur.width, cur.height); URL.revokeObjectURL(r.url);
				msg.textContent = 'Done! Fine-tune with the brush if needed.';
			}).catch(function (e) {
				console.warn(e);
				msg.textContent = 'The AI model could not be loaded (no internet or blocked). Use "Auto remove colour" instead, it works offline.';
			});
		}

		function rad() { var r = cur.getBoundingClientRect(); return (parseInt(brush.value, 10) / 2) * (cur.width / Math.max(1, r.width)); }
		function dab(x, y) {
			var R = rad();
			ctx.save();
			ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2);
			if (mode === 'erase') { ctx.globalCompositeOperation = 'destination-out'; ctx.fill(); }
			else { ctx.clip(); ctx.clearRect(x - R - 1, y - R - 1, 2 * R + 2, 2 * R + 2); ctx.drawImage(orig, 0, 0); }
			ctx.restore();
		}
		function pos(e) { var r = cur.getBoundingClientRect(); return [(e.clientX - r.left) * cur.width / r.width, (e.clientY - r.top) * cur.height / r.height]; }
		function showRing(e) {
			var r = cur.getBoundingClientRect(), s = stage.getBoundingClientRect(), size = parseInt(brush.value, 10);
			ring.style.display = e.pointerType === 'touch' && !drawing ? 'none' : 'block';
			ring.style.width = ring.style.height = size + 'px';
			ring.style.left = (e.clientX - s.left) + 'px'; ring.style.top = (e.clientY - s.top) + 'px';
		}
		var drawing = false, lx = 0, ly = 0;

		function setMode(m) {
			mode = m; picking = false;
			['erase', 'restore'].forEach(function (k) { btns[k].classList.toggle('vpt-btn--dark', k === m); btns[k].classList.toggle('vpt-btn--ghost', k !== m); });
			cur.style.cursor = 'crosshair';
		}
		var btns = {};
		function btn(label, fn, key) {
			var b = h('button', { type: 'button', class: 'vpt-btn vpt-btn--ghost vpt-btn--sm', text: label, onclick: fn });
			if (key) { btns[key] = b; }
			return b;
		}

		function loadImage(file) {
			ready = false; msg.textContent = 'Loading image...';
			return U.fileToImage(file).then(function (r) {
				var w = r.img.naturalWidth, hh = r.img.naturalHeight, sc = Math.min(1, MAXD / Math.max(w, hh));
				cur.width = Math.round(w * sc); cur.height = Math.round(hh * sc);
				ctx.clearRect(0, 0, cur.width, cur.height); ctx.drawImage(r.img, 0, 0, cur.width, cur.height);
				orig.width = cur.width; orig.height = cur.height; orig.getContext('2d').drawImage(cur, 0, 0);
				URL.revokeObjectURL(r.url);
				hist = []; ready = true; setKey(sampleCorners());
				msg.textContent = 'Tip: press "Auto remove colour" for plain backgrounds, or "Smart remove (AI)" for photos.';
			}).catch(function (e) { msg.textContent = e.message; });
		}

		return {
			accept: ['.jpg', '.jpeg', '.png', '.webp'], multiple: false, dropTitle: 'Select an image', button: 'Download image',
			hint: 'JPG, PNG or WEBP. Your photo stays on your device.',
			build: function (box) {
				cur = h('canvas', { width: '10', height: '10', 'aria-label': 'Image editor' }); ctx = cur.getContext('2d', { willReadFrequently: true });
				orig = document.createElement('canvas');
				ring = h('div', { class: 'vpt-eraser__ring' });
				stage = h('div', { class: 'vpt-eraser__stage' }, [cur, ring]);
				msg = h('p', { class: 'vpt-hint', 'aria-live': 'polite', text: '' });
				swatch = h('span', { style: 'display:inline-block;width:26px;height:26px;border-radius:7px;border:1px solid #98a2b3;vertical-align:middle;background:#fff', title: 'Background colour to remove' });
				brush = U.input('range', '40', { min: '8', max: '160' });
				tol = U.input('range', '30', { min: '2', max: '90' });
				soft = U.input('range', '1', { min: '0', max: '6' });
				contig = U.check('Only remove background connected to the edges', true);
				fmt = U.select([['png', 'PNG (transparent)'], ['webp', 'WEBP (transparent, small)'], ['jpg', 'JPG (needs a background)']], 'png');
				bgSel = U.select([['transparent', 'Transparent'], ['white', 'White'], ['color', 'Custom colour']], 'transparent');
				bgColor = U.input('color', '#ffffff');
				trim = U.check('Trim empty transparent edges', false);

				var bar1 = h('div', { class: 'vpt-eraser__bar' }, [
					btn('Auto remove colour', autoRemove), btn('Smart remove (AI)', ai),
					btn('Pick colour', function () { picking = true; cur.style.cursor = 'copy'; msg.textContent = 'Tap the background colour you want to remove.'; }), swatch
				]);
				var bar2 = h('div', { class: 'vpt-eraser__bar' }, [
					btn('Erase brush', function () { setMode('erase'); }, 'erase'), btn('Restore brush', function () { setMode('restore'); }, 'restore'),
					btn('Undo', function () { var s = hist.pop(); if (s) { ctx.putImageData(s, 0, 0); } }),
					btn('Reset', function () { ctx.clearRect(0, 0, cur.width, cur.height); ctx.drawImage(orig, 0, 0); hist = []; })
				]);
				U.append(box, h('div', { class: 'vpt-eraser' }, [
					bar1, bar2, stage, msg,
					h('div', { class: 'vpt-opts', style: 'padding:14px' }, [
						U.field('Brush size', brush), U.field('Colour tolerance', tol, 'Higher removes more similar colours.'), U.field('Edge softness', soft),
						h('div', { class: 'vpt-field vpt-field--wide' }, contig),
						U.field('Download format', fmt), U.field('Background', bgSel), U.field('Colour', bgColor), h('div', { class: 'vpt-field' }, trim)
					])
				]));
				setMode('erase');

				cur.addEventListener('pointerdown', function (e) {
					if (!ready) { return; }
					e.preventDefault();
					var p = pos(e);
					if (picking) {
						var px = ctx.getImageData(Math.floor(p[0]), Math.floor(p[1]), 1, 1).data;
						setKey([px[0], px[1], px[2]]); picking = false; cur.style.cursor = 'crosshair';
						msg.textContent = 'Colour selected. Now press "Auto remove colour".'; return;
					}
					push(); drawing = true; cur.setPointerCapture(e.pointerId); lx = p[0]; ly = p[1]; dab(lx, ly); showRing(e);
				});
				cur.addEventListener('pointermove', function (e) {
					showRing(e);
					if (!drawing) { return; }
					var p = pos(e), dx = p[0] - lx, dy = p[1] - ly, dist = Math.sqrt(dx * dx + dy * dy), step = Math.max(1, rad() / 3), n = Math.ceil(dist / step);
					for (var i = 1; i <= n; i++) { dab(lx + dx * i / n, ly + dy * i / n); }
					lx = p[0]; ly = p[1];
				});
				['pointerup', 'pointercancel'].forEach(function (ev) { cur.addEventListener(ev, function () { drawing = false; ring.style.display = 'none'; }); });
				cur.addEventListener('pointerleave', function () { if (!drawing) { ring.style.display = 'none'; } });

				return {
					files: function (files) { loadImage(files[0]); },
					validate: function () { return ready ? '' : 'Please wait until the image has loaded.'; }
				};
			},
			run: function (files) {
				var w = cur.width, hh = cur.height, src = cur, ox = 0, oy = 0;
				if (trim.input.checked) {
					var d = ctx.getImageData(0, 0, w, hh).data, x0 = w, y0 = hh, x1 = 0, y1 = 0, x, y;
					for (y = 0; y < hh; y++) { for (x = 0; x < w; x++) { if (d[(y * w + x) * 4 + 3] > 8) { if (x < x0) { x0 = x; } if (x > x1) { x1 = x; } if (y < y0) { y0 = y; } if (y > y1) { y1 = y; } } } }
					if (x1 >= x0 && y1 >= y0) { ox = x0; oy = y0; w = x1 - x0 + 1; hh = y1 - y0 + 1; }
				}
				var out = document.createElement('canvas'); out.width = w; out.height = hh;
				var o = out.getContext('2d'), f = fmt.value, bg = bgSel.value;
				if (f === 'jpg' && bg === 'transparent') { bg = 'white'; }
				if (bg !== 'transparent') { o.fillStyle = bg === 'white' ? '#fff' : bgColor.value; o.fillRect(0, 0, w, hh); }
				o.drawImage(src, ox, oy, w, hh, 0, 0, w, hh);
				var mime = f === 'jpg' ? 'image/jpeg' : f === 'webp' ? 'image/webp' : 'image/png';
				return U.toBlob(out, mime, 0.95).then(function (b) {
					return { outputs: [{ name: U.baseName(files[0].name) + '-no-background.' + (f === 'jpg' ? 'jpg' : f), blob: b }], title: 'Your image is ready!', note: w + ' \u00D7 ' + hh + ' px' };
				});
			}
		};
	};

})();
