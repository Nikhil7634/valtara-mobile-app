/*! Valtara PDF Tools - online PDF viewer engine */
(function () {
	'use strict';
	var VPT = window.VPT, U = VPT.u, h = U.h;

	VPT.engines.view = function () {
		var pdf, scale = 1, rot = 0, pagesEl, pageInput, totalEl, zoomEl, sizes = [], io, file, current = 1, token = 0;

		function btn(t, label, fn) { return h('button', { type: 'button', class: 'vpt-btn vpt-btn--ghost vpt-btn--sm', 'aria-label': label, title: label, text: t, onclick: fn }); }

		function build() {
			pagesEl.innerHTML = '';
			if (io) { io.disconnect(); }
			var tok = ++token;
			io = new IntersectionObserver(function (ents) {
				ents.forEach(function (en) { if (en.isIntersecting) { draw(en.target); } });
			}, { root: pagesEl, rootMargin: '400px 0px' });
			sizes.forEach(function (sz, i) {
				var cv = h('canvas', { 'data-i': i, 'aria-label': 'Page ' + (i + 1) });
				var w = Math.round((rot % 180 ? sz.h : sz.w) * scale), hh = Math.round((rot % 180 ? sz.w : sz.h) * scale);
				cv.style.width = w + 'px'; cv.style.height = hh + 'px'; cv.width = 10; cv.height = 10;
				pagesEl.appendChild(cv); io.observe(cv);
			});
			zoomEl.textContent = Math.round(scale * 100) + '%';
			function draw(cv) {
				if (cv.__done === scale + '|' + rot || tok !== token) { return; }
				cv.__done = scale + '|' + rot;
				var i = +cv.getAttribute('data-i'), dpr = Math.min(2, window.devicePixelRatio || 1);
				pdf.getPage(i + 1).then(function (pg) {
					var vp = pg.getViewport({ scale: scale * dpr, rotation: rot });
					cv.width = Math.ceil(vp.width); cv.height = Math.ceil(vp.height);
					return pg.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
				}).catch(function () {});
			}
		}
		function fit() {
			var avail = Math.max(240, pagesEl.clientWidth - 36), w = sizes[0] ? (rot % 180 ? sizes[0].h : sizes[0].w) : 600;
			scale = U.clamp(avail / w, 0.3, 3);
		}
		function go(n) {
			n = U.clamp(n, 1, sizes.length); current = n; pageInput.value = n;
			var cv = pagesEl.children[n - 1];
			if (cv) { pagesEl.scrollTo({ top: cv.offsetTop - pagesEl.offsetTop - 8, behavior: 'smooth' }); }
		}
		function zoom(f) { scale = U.clamp(scale * f, 0.3, 4); build(); }

		return {
			accept: ['.pdf'], multiple: false, dropTitle: 'Select PDF to view', button: 'Open',
			build: function (box, tool) {
				tool.runBtn.classList.add('vpt-hide');
				pageInput = U.input('number', '1', { min: '1', 'aria-label': 'Page number' });
				totalEl = h('span', { text: '/ 1' });
				zoomEl = h('span', { text: '100%', style: 'min-width:48px;text-align:center;font-weight:600' });
				pagesEl = h('div', { class: 'vpt-vpages' });
				pageInput.addEventListener('change', function () { go(parseInt(pageInput.value, 10) || 1); });
				var bar = h('div', { class: 'vpt-vbar' }, [
					btn('\u25C0', 'Previous page', function () { go(current - 1); }), pageInput, totalEl, btn('\u25B6', 'Next page', function () { go(current + 1); }),
					btn('\u2212', 'Zoom out', function () { zoom(0.8); }), zoomEl, btn('+', 'Zoom in', function () { zoom(1.25); }),
					btn('Fit width', 'Fit to width', function () { fit(); build(); }),
					btn('Rotate', 'Rotate view', function () { rot = (rot + 90) % 360; fit(); build(); }),
					btn('Download', 'Download PDF', function () { if (file) { U.download(file, file.name); } }),
					btn('Print', 'Print', function () {
						if (!file) { return; }
						var url = URL.createObjectURL(file), fr = h('iframe', { src: url, style: 'position:fixed;width:0;height:0;border:0' });
						fr.onload = function () { try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch (e) { window.open(url, '_blank'); } };
						document.body.appendChild(fr); setTimeout(function () { fr.remove(); URL.revokeObjectURL(url); }, 120000);
					}),
					btn('Full screen', 'Full screen', function () { var el = pagesEl.parentNode; if (document.fullscreenElement) { document.exitFullscreen(); } else if (el.requestFullscreen) { el.requestFullscreen(); } })
				]);
				pagesEl.addEventListener('scroll', function () {
					var top = pagesEl.scrollTop + pagesEl.clientHeight / 3, best = 1;
					for (var i = 0; i < pagesEl.children.length; i++) { if (pagesEl.children[i].offsetTop - pagesEl.offsetTop <= top) { best = i + 1; } else { break; } }
					if (best !== current) { current = best; pageInput.value = best; }
				});
				box.appendChild(h('div', { class: 'vpt-viewer vpt-field--wide', style: 'grid-column:1/-1' }, [bar, pagesEl]));
				return {
					files: function (files) {
						file = files[0]; pagesEl.innerHTML = ''; sizes = [];
						U.openPdf(file).then(function (doc) {
							pdf = doc; totalEl.textContent = '/ ' + doc.numPages; pageInput.max = doc.numPages;
							var ps = []; for (var i = 1; i <= doc.numPages; i++) { ps.push(doc.getPage(i).then(function (p) { var v = p.getViewport({ scale: 1 }); return { w: v.width, h: v.height }; })); }
							return Promise.all(ps);
						}).then(function (s) { sizes = s; fit(); build(); }).catch(function (e) { pagesEl.appendChild(U.alert('err', e.message)); });
					}
				};
			},
			run: function () { return []; }
		};
	};
})();
