/*! Valtara PDF Tools - security & stamping engines (protect, unlock, sign, watermark, page numbers, header/footer) */
(function () {
	'use strict';
	var VPT = window.VPT, U = VPT.u, h = U.h, E = VPT.engines;

	/** Render any text (any language) to a PNG. Returns {bytes, w, h} in PDF points. */
	function textImage(text, size, color, bold, family) {
		var S = 3, px = Math.max(8, size);
		var c = document.createElement('canvas'), x = c.getContext('2d');
		var font = (bold ? '700 ' : '400 ') + px * S + 'px ' + (family || 'Arial, "Noto Sans Devanagari", sans-serif');
		x.font = font;
		var w = Math.ceil(x.measureText(text).width) + 8 * S, hh = Math.ceil(px * 1.4 * S);
		c.width = w; c.height = hh;
		x = c.getContext('2d');
		x.font = font; x.fillStyle = color || '#000'; x.textBaseline = 'middle';
		x.fillText(text, 4 * S, hh / 2);
		return U.toBlob(c, 'image/png').then(function (b) { return b.arrayBuffer(); }).then(function (ab) { return { bytes: ab, w: w / S, h: hh / S }; });
	}

	function drawRotatedCentered(page, kind, obj, cx, cy, w, hh, angleDeg, opts) {
		var PL = window.PDFLib, t = angleDeg * Math.PI / 180, cos = Math.cos(t), sin = Math.sin(t);
		var ox = w / 2, oy = kind === 'text' ? opts.size * 0.3 : hh / 2;
		var x = cx - (ox * cos - oy * sin), y = cy - (ox * sin + oy * cos);
		if (kind === 'text') {
			page.drawText(obj.text, { x: x, y: y, size: opts.size, font: obj.font, color: PL.rgb(opts.rgb[0], opts.rgb[1], opts.rgb[2]), opacity: opts.opacity, rotate: PL.degrees(angleDeg) });
		} else {
			page.drawImage(obj, { x: x, y: y, width: w, height: hh, opacity: opts.opacity, rotate: PL.degrees(angleDeg) });
		}
	}

	/* ---------------------------------------------------------- Add password */
	E.protect = function () {
		var cur, pw, pw2, owner, aPrint, aCopy, aMod, qual;
		return {
			accept: ['.pdf'], multiple: false, dropTitle: 'Select PDF file', button: 'Protect PDF',
			build: function (box) {
				pw = U.input('password', '', { autocomplete: 'new-password' });
				pw2 = U.input('password', '', { autocomplete: 'new-password' });
				owner = U.input('password', '', { autocomplete: 'new-password' });
				cur = U.input('password', '', { autocomplete: 'off' });
				aPrint = U.check('Allow printing', true); aCopy = U.check('Allow copying text', false); aMod = U.check('Allow editing', false);
				qual = U.select([['2', 'High quality (recommended)'], ['1.5', 'Standard (smaller file)'], ['3', 'Very high (large file)']], '2');
				U.append(box, [
					U.field('Password to open the PDF', pw), U.field('Repeat password', pw2),
					U.field('Owner password (optional)', owner, 'Controls permissions. Leave empty to generate one.'),
					U.field('Current password (only if the PDF already has one)', cur),
					U.field('Output quality', qual),
					h('div', { class: 'vpt-field' }, [h('span', { class: 'vpt-lab', text: 'Permissions' }), aPrint, aCopy, aMod])
				]);
				return {
					validate: function () {
						if (pw.value.length < 1) { return 'Please enter a password.'; }
						if (pw.value !== pw2.value) { return 'The two passwords do not match.'; }
						return '';
					}
				};
			},
			run: function (files, o, ctx) {
				var perms = [];
				if (aPrint.input.checked) { perms.push('print'); }
				if (aCopy.input.checked) { perms.push('copy'); }
				if (aMod.input.checked) { perms.push('modify', 'annot-forms'); }
				var ownerPw = owner.value || (pw.value + Math.random().toString(36).slice(2, 10));
				return U.need('pdfjs', 'jspdf').then(function () { return U.openPdf(files[0], cur.value); }).then(function (pdf) {
					var JsPDF = window.jspdf.jsPDF, doc = null, total = pdf.numPages, chain = Promise.resolve();
					for (var n = 1; n <= total; n++) {
						(function (n) {
							chain = chain.then(function () { return pdf.getPage(n); }).then(function (pg) {
								var vp = pg.getViewport({ scale: 1 }), w = vp.width, hh = vp.height, ori = w > hh ? 'l' : 'p';
								return U.renderPage(pdf, n, parseFloat(qual.value)).then(function (cv) {
									if (!doc) { doc = new JsPDF({ unit: 'pt', format: [w, hh], orientation: ori, compress: true, encryption: { userPassword: pw.value, ownerPassword: ownerPw, userPermissions: perms } }); }
									else { doc.addPage([w, hh], ori); }
									doc.addImage(cv.toDataURL('image/jpeg', 0.88), 'JPEG', 0, 0, w, hh, undefined, 'FAST');
									cv.width = cv.height = 1;
									ctx.progress(n / total, 'Encrypting page ' + n + ' of ' + total);
									return U.tick();
								});
							});
						})(n);
					}
					return chain.then(function () { return doc.output('blob'); });
				}).then(function (blob) {
					return { outputs: [{ name: U.baseName(files[0].name) + '-protected.pdf', blob: blob }], note: 'Your PDF now needs the password to open. Pages are stored as images, so text is not selectable.' };
				});
			}
		};
	};

	/* ------------------------------------------------------- Remove password */
	E.unprotect = function () {
		var pw;
		return {
			accept: ['.pdf'], multiple: false, dropTitle: 'Select protected PDF', button: 'Unlock PDF',
			hint: 'Only unlock files you own or have permission to open.',
			build: function (box) {
				pw = U.input('password', '', { autocomplete: 'off' });
				box.appendChild(U.field('Password (leave empty if the PDF only has restrictions)', pw, null, true));
				return {};
			},
			run: function (files, o, ctx) {
				return U.openPdf(files[0], pw.value).then(function (pdf) {
					return U.rasterPdf(pdf, { scale: 2, quality: 0.9 }, function (p, t) { ctx.progress(p, t); });
				}).then(function (bytes) {
					return { outputs: [{ name: U.baseName(files[0].name) + '-unlocked.pdf', blob: U.pdfBlob(bytes) }], note: 'The new PDF has no password or restrictions. Pages are stored as images.' };
				});
			}
		};
	};

	/* ------------------------------------------------------------------ Sign */
	E.sign = function () {
		var pdfDoc = null, pageNo, scope, sizeR, stage, stageCv, sigEl = null, sig = null, tabs = {}, active = 'draw';
		var pad, padCtx, typeIn, fontSel, colorIn, upIn, err;
		function cropCanvas(cv) {
			var x = cv.getContext('2d'), d = x.getImageData(0, 0, cv.width, cv.height).data, minX = cv.width, minY = cv.height, maxX = 0, maxY = 0, any = false;
			for (var y = 0; y < cv.height; y++) { for (var xx = 0; xx < cv.width; xx++) { if (d[(y * cv.width + xx) * 4 + 3] > 10) { any = true; if (xx < minX) { minX = xx; } if (xx > maxX) { maxX = xx; } if (y < minY) { minY = y; } if (y > maxY) { maxY = y; } } } }
			if (!any) { return null; }
			var out = document.createElement('canvas'); out.width = maxX - minX + 1; out.height = maxY - minY + 1;
			out.getContext('2d').drawImage(cv, minX, minY, out.width, out.height, 0, 0, out.width, out.height);
			return out;
		}
		function makeSig() {
			err.innerHTML = '';
			var p;
			if (active === 'draw') { var c = cropCanvas(pad); p = Promise.resolve(c); }
			else if (active === 'type') {
				if (!typeIn.value.trim()) { p = Promise.resolve(null); }
				else {
					var c2 = document.createElement('canvas'), px = 120; c2.width = 1400; c2.height = 240;
					var x = c2.getContext('2d'); x.font = '400 ' + px + 'px ' + fontSel.value; x.fillStyle = colorIn.value; x.textBaseline = 'middle'; x.fillText(typeIn.value, 20, 120);
					p = Promise.resolve(cropCanvas(c2));
				}
			} else if (upIn.files[0]) {
				p = U.fileToImage(upIn.files[0]).then(function (r) { var c3 = document.createElement('canvas'); c3.width = r.img.naturalWidth; c3.height = r.img.naturalHeight; c3.getContext('2d').drawImage(r.img, 0, 0); URL.revokeObjectURL(r.url); return c3; });
			} else { p = Promise.resolve(null); }
			p.then(function (cv) {
				if (!cv) { err.appendChild(U.alert('warn', 'Please create your signature first (draw, type or upload).')); return; }
				var max = 700, sc = Math.min(1, max / cv.width), o = document.createElement('canvas'); o.width = Math.round(cv.width * sc); o.height = Math.round(cv.height * sc);
				o.getContext('2d').drawImage(cv, 0, 0, o.width, o.height);
				sig = { url: o.toDataURL('image/png'), ratio: o.height / o.width };
				if (sigEl) { sigEl.remove(); }
				sigEl = h('img', { class: 'vpt-sigimg', src: sig.url, alt: 'Signature', draggable: 'false' });
				stage.appendChild(sigEl);
				applySize(); sigEl.style.left = (stageCv.clientWidth * 0.55) + 'px'; sigEl.style.top = (stageCv.clientHeight * 0.8) + 'px';
				clampSig();
				var dx = 0, dy = 0;
				sigEl.addEventListener('pointerdown', function (e) { e.preventDefault(); sigEl.setPointerCapture(e.pointerId); dx = e.clientX - sigEl.offsetLeft; dy = e.clientY - sigEl.offsetTop; sigEl.onpointermove = function (ev) { sigEl.style.left = (ev.clientX - dx) + 'px'; sigEl.style.top = (ev.clientY - dy) + 'px'; clampSig(); }; });
				sigEl.addEventListener('pointerup', function () { sigEl.onpointermove = null; });
			});
		}
		function applySize() { if (!sigEl) { return; } sigEl.style.width = (stageCv.clientWidth * sizeR.value / 100) + 'px'; sigEl.style.height = 'auto'; }
		function clampSig() { if (!sigEl) { return; } var mx = stageCv.clientWidth - sigEl.offsetWidth, my = stageCv.clientHeight - sigEl.offsetHeight; sigEl.style.left = U.clamp(sigEl.offsetLeft, 0, Math.max(0, mx)) + 'px'; sigEl.style.top = U.clamp(sigEl.offsetTop, 0, Math.max(0, my)) + 'px'; }
		function renderPreview() {
			if (!pdfDoc) { return; }
			var n = U.clamp(parseInt(pageNo.value, 10) || 1, 1, pdfDoc.numPages);
			U.renderPage(pdfDoc, n, 1.3, stageCv).then(function () { applySize(); clampSig(); });
		}
		function setTab(name) {
			active = name;
			Object.keys(tabs).forEach(function (k) { tabs[k].btn.setAttribute('aria-selected', k === name ? 'true' : 'false'); tabs[k].pane.classList.toggle('vpt-hide', k !== name); });
		}
		return {
			accept: ['.pdf'], multiple: false, dropTitle: 'Select PDF to sign', button: 'Sign PDF',
			build: function (box) {
				pad = h('canvas', { class: 'vpt-sigpad', width: '1040', height: '360', 'aria-label': 'Draw your signature here' });
				padCtx = pad.getContext('2d'); padCtx.lineWidth = 7; padCtx.lineCap = 'round'; padCtx.lineJoin = 'round'; padCtx.strokeStyle = '#111';
				var drawing = false, lx = 0, ly = 0;
				function pos(e) { var r = pad.getBoundingClientRect(); return [(e.clientX - r.left) * pad.width / r.width, (e.clientY - r.top) * pad.height / r.height]; }
				pad.addEventListener('pointerdown', function (e) { drawing = true; pad.setPointerCapture(e.pointerId); var p = pos(e); lx = p[0]; ly = p[1]; padCtx.beginPath(); padCtx.arc(lx, ly, 3.5, 0, 6.3); padCtx.fillStyle = '#111'; padCtx.fill(); });
				pad.addEventListener('pointermove', function (e) { if (!drawing) { return; } var p = pos(e); padCtx.beginPath(); padCtx.moveTo(lx, ly); padCtx.lineTo(p[0], p[1]); padCtx.stroke(); lx = p[0]; ly = p[1]; });
				['pointerup', 'pointercancel'].forEach(function (ev) { pad.addEventListener(ev, function () { drawing = false; }); });
				typeIn = U.input('text', '', { placeholder: 'Type your name' });
				fontSel = U.select([['"Brush Script MT","Segoe Script","Lucida Handwriting",cursive', 'Script'], ['"Snell Roundhand","Apple Chancery","Comic Sans MS",cursive', 'Elegant'], ['Georgia,serif', 'Classic serif']], '');
				colorIn = U.input('color', '#111111');
				upIn = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp' });
				var clear = h('button', { type: 'button', class: 'vpt-btn vpt-btn--ghost vpt-btn--sm', text: 'Clear', onclick: function () { padCtx.clearRect(0, 0, pad.width, pad.height); } });
				tabs.draw = { pane: h('div', null, [pad, h('div', { style: 'margin-top:8px' }, clear)]) };
				tabs.type = { pane: h('div', { class: 'vpt-work', style: 'gap:10px' }, [U.field('Your name', typeIn), U.field('Style', fontSel), U.field('Colour', colorIn)]) };
				tabs.up = { pane: h('div', null, [U.field('Signature image (PNG with transparent background works best)', upIn)]) };
				var tabBar = h('div', { class: 'vpt-tabs', role: 'tablist' });
				[['draw', 'Draw'], ['type', 'Type'], ['up', 'Upload']].forEach(function (t) {
					var b = h('button', { type: 'button', class: 'vpt-tab', role: 'tab', text: t[1], onclick: function () { setTab(t[0]); } });
					tabs[t[0]].btn = b; tabBar.appendChild(b);
				});
				err = h('div');
				var make = h('button', { type: 'button', class: 'vpt-btn vpt-btn--dark vpt-btn--sm', text: 'Place signature on page', onclick: makeSig });
				pageNo = U.input('number', '1', { min: '1', step: '1' });
				pageNo.addEventListener('change', renderPreview);
				scope = U.select([['this', 'Only the page shown'], ['all', 'All pages'], ['last', 'Last page only']], 'this');
				sizeR = U.input('range', '25', { min: '8', max: '70' });
				sizeR.addEventListener('input', function () { applySize(); clampSig(); });
				stageCv = h('canvas');
				stage = h('div', { class: 'vpt-stage' }, stageCv);
				var left = h('div', { class: 'vpt-work', style: 'gap:12px;align-content:start' }, [tabBar, tabs.draw.pane, tabs.type.pane, tabs.up.pane, make, err, U.field('Preview page', pageNo), U.field('Apply to', scope), U.field('Signature size', sizeR)]);
				U.append(box, h('div', { class: 'vpt-field--wide' }, h('div', { class: 'vpt-signwrap' }, [left, h('div', { class: 'vpt-stagebox' }, [stage, h('p', { class: 'vpt-file__size', text: 'Drag the signature to the right place.' })])])));
				setTab('draw');
				return {
					files: function (files) {
						pdfDoc = null;
						U.openPdf(files[0]).then(function (pdf) { pdfDoc = pdf; pageNo.max = pdf.numPages; renderPreview(); }).catch(function (e) { err.innerHTML = ''; err.appendChild(U.alert('err', e.message)); });
					},
					validate: function () { return sigEl ? '' : 'Click "Place signature on page" first, then drag it to the right spot.'; }
				};
			},
			run: function (files, o, ctx) {
				var n = U.clamp(parseInt(pageNo.value, 10) || 1, 1, pdfDoc.numPages);
				var fx = sigEl.offsetLeft / stageCv.clientWidth, fy = sigEl.offsetTop / stageCv.clientHeight, fw = sigEl.offsetWidth / stageCv.clientWidth;
				return U.loadLib(files[0]).then(function (d) {
					return d.embedPng(U.dataUrlToBytes(sig.url)).then(function (img) {
						var pages = d.getPages(), idx = scope.value === 'all' ? pages.map(function (_, i) { return i; }) : scope.value === 'last' ? [pages.length - 1] : [n - 1];
						idx.forEach(function (i) {
							var sz = pages[i].getSize(), w = sz.width * fw, hh = w * sig.ratio;
							pages[i].drawImage(img, { x: sz.width * fx, y: sz.height - sz.height * fy - hh, width: w, height: hh });
						});
						return d.save({ useObjectStreams: true });
					});
				}).then(function (b) { return [{ name: U.baseName(files[0].name) + '-signed.pdf', blob: U.pdfBlob(b) }]; });
			}
		};
	};

	/* ------------------------------------------------------------ Watermark */
	E.watermark_add = function () {
		var type, text, size, color, opacity, angle, layout, range, imgIn, fText, fImg, fSize, fColor;
		return {
			accept: ['.pdf'], multiple: false, dropTitle: 'Select PDF file', button: 'Add watermark',
			build: function (box) {
				type = U.seg([['text', 'Text'], ['image', 'Image']], 'text', upd);
				text = U.input('text', 'CONFIDENTIAL');
				size = U.input('number', '64', { min: '8', max: '300' });
				color = U.input('color', '#e11d21');
				opacity = U.input('range', '30', { min: '5', max: '100' });
				angle = U.input('number', '45', { min: '-180', max: '180' });
				layout = U.select([['center', 'Single, centered'], ['tile', 'Repeated (tiled)']], 'center');
				range = U.input('text', 'all', { placeholder: 'all, or 1-3,5' });
				imgIn = h('input', { type: 'file', accept: 'image/png,image/jpeg' });
				fText = U.field('Watermark text', text, 'Any language works (Hindi, Arabic, ...).'); fImg = U.field('Watermark image', imgIn);
				fSize = U.field('Size', size); fColor = U.field('Colour', color);
				U.append(box, [U.field('Type', type, null, true), fText, fImg, fSize, fColor, U.field('Opacity (%)', opacity), U.field('Rotation (degrees)', angle), U.field('Layout', layout), U.field('Pages', range)]);
				function upd() { var t = type.get() === 'text'; fText.classList.toggle('vpt-hide', !t); fSize.classList.toggle('vpt-hide', !t); fColor.classList.toggle('vpt-hide', !t); fImg.classList.toggle('vpt-hide', t); }
				upd();
				return { validate: function () { if (type.get() === 'text' && !text.value.trim()) { return 'Enter the watermark text.'; } if (type.get() === 'image' && !imgIn.files[0]) { return 'Choose a watermark image.'; } return ''; } };
			},
			run: function (files, o, ctx) {
				var PL, doc, obj, kind, w, hh, op = parseInt(opacity.value, 10) / 100, ang = parseFloat(angle.value) || 0, sz = parseFloat(size.value) || 60, rgb = U.hexToRgb(color.value);
				return U.loadLib(files[0]).then(function (d) {
					doc = d; PL = window.PDFLib;
					var r = U.parseRanges(range.value, d.getPageCount()); if (r.error) { throw new Error(r.error); }
					var prep;
					if (type.get() === 'text') {
						if (U.isLatin(text.value)) {
							prep = d.embedFont(PL.StandardFonts.HelveticaBold).then(function (f) { kind = 'text'; obj = { text: text.value, font: f }; w = f.widthOfTextAtSize(text.value, sz); hh = sz; });
						} else {
							prep = textImage(text.value, sz, color.value, true).then(function (ti) { return d.embedPng(ti.bytes).then(function (im) { kind = 'image'; obj = im; w = ti.w; hh = ti.h; }); });
						}
					} else {
						var f = imgIn.files[0];
						prep = f.arrayBuffer().then(function (ab) { return /png$/i.test(f.type) ? d.embedPng(ab) : d.embedJpg(ab); }).then(function (im) { kind = 'image'; obj = im; var sc = Math.min(1, 320 / im.width); w = im.width * sc; hh = im.height * sc; });
					}
					return prep.then(function () {
						var pages = d.getPages();
						r.pages.forEach(function (i) {
							var pg = pages[i], s = pg.getSize(), opts = { size: sz, rgb: rgb, opacity: op };
							if (layout.value === 'center') { drawRotatedCentered(pg, kind, obj, s.width / 2, s.height / 2, w, hh, ang, opts); }
							else {
								var gx = w * 1.5, gy = Math.max(hh * 3.5, 120);
								for (var y = gy / 2; y < s.height + gy; y += gy) { for (var x = gx / 2 - ((Math.round(y / gy) % 2) ? gx / 2 : 0); x < s.width + gx; x += gx) { drawRotatedCentered(pg, kind, obj, x, y, w, hh, ang, opts); } }
							}
						});
						return d.save({ useObjectStreams: true });
					});
				}).then(function (b) { return [{ name: U.baseName(files[0].name) + '-watermarked.pdf', blob: U.pdfBlob(b) }]; });
			}
		};
	};

	/* Remove watermark ----------------------------------------------------- */
	function bytesToStr(u8) { var s = '', i = 0; for (; i < u8.length; i += 8192) { s += String.fromCharCode.apply(null, u8.subarray(i, i + 8192)); } return s; }
	function strToBytes(s) { var a = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) { a[i] = s.charCodeAt(i) & 255; } return a; }
	function pageStreamText(PL, page) {
		var c = page.node.Contents(), parts = [];
		function one(st) { return st instanceof PL.PDFRawStream ? PL.decodePDFRawStream(st).decode() : (st.getUnencodedContents ? st.getUnencodedContents() : st.getContents()); }
		if (!c) { return ''; }
		if (c instanceof PL.PDFArray) { for (var i = 0; i < c.size(); i++) { var st = c.lookup(i); if (st) { parts.push(bytesToStr(one(st))); } } }
		else { parts.push(bytesToStr(one(c))); }
		return parts.join('\n');
	}
	function blockText(block) {
		var t = '', m, re = /\(((?:\\.|[^\\()])*)\)/g;
		while ((m = re.exec(block))) { t += m[1].replace(/\\([nrtbf()\\])/g, function (_, c) { return ({ n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' })[c] || c; }).replace(/\\(\d{1,3})/g, function (_, o) { return String.fromCharCode(parseInt(o, 8)); }); }
		var hx = /<([0-9A-Fa-f\s]{2,})>/g;
		while ((m = hx.exec(block))) { var hexs = m[1].replace(/\s+/g, ''); for (var i = 0; i + 1 < hexs.length; i += 2) { var code = parseInt(hexs.substr(i, 2), 16); if (code) { t += String.fromCharCode(code); } } }
		return t.toLowerCase();
	}
	function removeText(content, needle) {
		needle = needle.toLowerCase(); var removed = 0;
		var out = content.replace(/\bBT\b[\s\S]*?\bET\b/g, function (b) { if (blockText(b).indexOf(needle) > -1) { removed++; return ''; } return b; });
		return { text: out, count: removed };
	}
	function removeTransparent(PL, page, content) {
		var res = page.node.Resources() || page.node.getInheritableAttribute(PL.PDFName.of('Resources'));
		if (!res) { return { text: content, count: 0 }; }
		var gs = res.lookup(PL.PDFName.of('ExtGState'));
		if (!gs || !gs.entries) { return { text: content, count: 0 }; }
		var names = [];
		gs.entries().forEach(function (en) {
			var d = gs.context.lookup(en[1]);
			if (!d || !d.lookup) { return; }
			var ca = d.lookup(PL.PDFName.of('ca')), CA = d.lookup(PL.PDFName.of('CA'));
			var v = ca && ca.asNumber ? ca.asNumber() : (CA && CA.asNumber ? CA.asNumber() : 1);
			if (v < 0.95) { names.push(en[0].decodeText()); }
		});
		if (!names.length) { return { text: content, count: 0 }; }
		var re = /(^|[\s\]>)])(q|Q)(?=[\s]|$)/g, m, stack = [], cuts = [];
		var hit = function (s) { return names.some(function (n) { return s.indexOf('/' + n + ' gs') > -1; }) && /\b(Do|Tj|TJ)\b/.test(s); };
		while ((m = re.exec(content))) {
			var p = m.index + m[1].length;
			if (m[2] === 'q') { stack.push({ s: p, child: false }); }
			else {
				var top = stack.pop(); if (!top) { continue; }
				var seg = content.slice(top.s, p + 1), isHit = hit(seg);
				if (isHit && !top.child) { cuts.push([top.s, p + 1]); }
				if ((isHit || top.child) && stack.length) { stack[stack.length - 1].child = true; }
			}
		}
		cuts.sort(function (a, b) { return b[0] - a[0]; });
		cuts.forEach(function (c) { content = content.slice(0, c[0]) + content.slice(c[1]); });
		return { text: content, count: cuts.length };
	}
	E.watermark_remove = function () {
		var needle, annot, trans, cover, cx, cy, cw, ch, fCustom;
		return {
			accept: ['.pdf'], multiple: false, dropTitle: 'Select PDF file', button: 'Remove watermark',
			hint: 'Works best on text watermarks and watermark annotations.',
			build: function (box) {
				needle = U.input('text', '', { placeholder: 'e.g. CONFIDENTIAL' });
				annot = U.check('Remove watermark / stamp annotations', true);
				trans = U.check('Remove semi-transparent overlays (many image / text watermarks)', true);
				cover = U.select([['none', 'Do not cover anything'], ['top', 'Cover top strip (header)'], ['bottom', 'Cover bottom strip (footer)'], ['center', 'Cover centre band'], ['custom', 'Custom area']], 'none');
				cx = U.input('number', '10', { min: '0', max: '100' }); cy = U.input('number', '40', { min: '0', max: '100' }); cw = U.input('number', '80', { min: '1', max: '100' }); ch = U.input('number', '20', { min: '1', max: '100' });
				fCustom = h('div', { class: 'vpt-opts vpt-field--wide', style: 'padding:12px' }, [U.field('Left %', cx), U.field('Top %', cy), U.field('Width %', cw), U.field('Height %', ch)]);
				U.append(box, [U.field('Text of the watermark to remove (optional)', needle, 'Matches text written in the PDF page content.', true), h('div', { class: 'vpt-field vpt-field--wide' }, [annot, trans]), U.field('Cover an area with white', cover, null, true), fCustom]);
				var upd = function () { fCustom.classList.toggle('vpt-hide', cover.value !== 'custom'); }; cover.addEventListener('change', upd); upd();
				return {};
			},
			run: function (files, o, ctx) {
				var PL, total = { text: 0, annot: 0, trans: 0 };
				return U.loadLib(files[0]).then(function (d) {
					PL = window.PDFLib;
					var pages = d.getPages(), ctxp = d.context;
					pages.forEach(function (pg, i) {
						try {
							if (annot.input.checked) {
								var an = pg.node.Annots();
								if (an) { for (var k = an.size() - 1; k >= 0; k--) { var a = an.lookup(k); var st = a && a.lookup ? a.lookup(PL.PDFName.of('Subtype')) : null; if (st && /^\/(Watermark|Stamp)$/.test(String(st))) { an.remove(k); total.annot++; } } }
							}
							var content = null;
							if (needle.value.trim() || trans.input.checked) {
								content = pageStreamText(PL, pg);
								if (needle.value.trim()) { var r = removeText(content, needle.value.trim()); content = r.text; total.text += r.count; }
								if (trans.input.checked) { var r2 = removeTransparent(PL, pg, content); content = r2.text; total.trans += r2.count; }
								pg.node.set(PL.PDFName.of('Contents'), ctxp.register(ctxp.flateStream(strToBytes(content))));
							}
						} catch (e) { console.warn('Page ' + (i + 1) + ': ' + e.message); }
						var s = pg.getSize(), box = null;
						if (cover.value === 'top') { box = [0, s.height * 0.92, s.width, s.height * 0.08]; }
						else if (cover.value === 'bottom') { box = [0, 0, s.width, s.height * 0.08]; }
						else if (cover.value === 'center') { box = [0, s.height * 0.4, s.width, s.height * 0.2]; }
						else if (cover.value === 'custom') { var X = +cx.value / 100, Y = +cy.value / 100, W = +cw.value / 100, H = +ch.value / 100; box = [s.width * X, s.height * (1 - Y - H), s.width * W, s.height * H]; }
						if (box) { pg.drawRectangle({ x: box[0], y: box[1], width: box[2], height: box[3], color: PL.rgb(1, 1, 1) }); }
						ctx.progress((i + 1) / pages.length, 'Cleaning page ' + (i + 1) + ' of ' + pages.length);
					});
					return d.save({ useObjectStreams: true });
				}).then(function (b) {
					var n = total.text + total.annot + total.trans;
					return { outputs: [{ name: U.baseName(files[0].name) + '-clean.pdf', blob: U.pdfBlob(b) }], title: n || cover.value !== 'none' ? 'Watermark removal finished' : 'No watermark found', note: n ? 'Removed: ' + total.text + ' text item(s), ' + total.annot + ' annotation(s), ' + total.trans + ' overlay(s).' : 'Nothing matched automatically. Try the cover-area option or a different text.' };
				});
			}
		};
	};

	/* ---------------------------------------------------------- Page numbers */
	E.page_numbers = function () {
		var posSel, fmt, start, size, color, margin, skip, range;
		return {
			accept: ['.pdf'], multiple: false, dropTitle: 'Select PDF file', button: 'Add page numbers',
			build: function (box) {
				posSel = U.select([['bc', 'Bottom centre'], ['br', 'Bottom right'], ['bl', 'Bottom left'], ['tc', 'Top centre'], ['tr', 'Top right'], ['tl', 'Top left']], 'bc');
				fmt = U.select([['{n}', '1, 2, 3'], ['Page {n}', 'Page 1'], ['Page {n} of {total}', 'Page 1 of 10'], ['{n} / {total}', '1 / 10'], ['- {n} -', '- 1 -']], '{n}');
				start = U.input('number', '1', { min: '0', step: '1' }); size = U.input('number', '12', { min: '6', max: '40' });
				color = U.input('color', '#000000'); margin = U.input('number', '28', { min: '0', max: '200' });
				skip = U.check('Do not number the first page', false); range = U.input('text', 'all', { placeholder: 'all, or 2-10' });
				U.append(box, [U.field('Position', posSel), U.field('Format', fmt), U.field('First number', start), U.field('Font size', size), U.field('Colour', color), U.field('Margin (pt)', margin), U.field('Pages', range), h('div', { class: 'vpt-field' }, skip)]);
				return {};
			},
			run: function (files) {
				return U.loadLib(files[0]).then(function (d) {
					var PL = window.PDFLib, total = d.getPageCount(), r = U.parseRanges(range.value, total); if (r.error) { throw new Error(r.error); }
					return d.embedFont(PL.StandardFonts.Helvetica).then(function (font) {
						var sz = parseFloat(size.value) || 12, m = parseFloat(margin.value) || 28, rgb = U.hexToRgb(color.value), st = parseInt(start.value, 10) || 1;
						var pages = d.getPages();
						r.pages.forEach(function (i, k) {
							if (skip.input.checked && i === 0) { return; }
							var num = st + (skip.input.checked ? Math.max(0, i - 1) : i);
							var txt = fmt.value.replace('{n}', num).replace('{total}', total + st - 1);
							var s = pages[i].getSize(), tw = font.widthOfTextAtSize(txt, sz), p = posSel.value, x, y;
							x = p[1] === 'l' ? m : p[1] === 'r' ? s.width - m - tw : (s.width - tw) / 2;
							y = p[0] === 'b' ? m : s.height - m - sz * 0.75;
							pages[i].drawText(txt, { x: x, y: y, size: sz, font: font, color: PL.rgb(rgb[0], rgb[1], rgb[2]) });
						});
						return d.save({ useObjectStreams: true });
					});
				}).then(function (b) { return [{ name: U.baseName(files[0].name) + '-numbered.pdf', blob: U.pdfBlob(b) }]; });
			}
		};
	};

	/* --------------------------------------------------------- Header/footer */
	E.header_footer = function () {
		var f = {}, size, color, margin, skip, range;
		return {
			accept: ['.pdf'], multiple: false, dropTitle: 'Select PDF file', button: 'Add header & footer',
			build: function (box) {
				['hl', 'hc', 'hr', 'fl', 'fc', 'fr'].forEach(function (k) { f[k] = U.input('text', ''); });
				f.fc.value = 'Page {page} of {pages}';
				size = U.input('number', '11', { min: '6', max: '40' }); color = U.input('color', '#444444'); margin = U.input('number', '26', { min: '0', max: '200' });
				skip = U.check('Skip first page', false); range = U.input('text', 'all', { placeholder: 'all, or 2-10' });
				U.append(box, [
					U.field('Header - left', f.hl), U.field('Header - centre', f.hc), U.field('Header - right', f.hr),
					U.field('Footer - left', f.fl), U.field('Footer - centre', f.fc), U.field('Footer - right', f.fr),
					U.field('Font size', size), U.field('Colour', color), U.field('Margin (pt)', margin), U.field('Pages', range, 'Use {page}, {pages} and {date} in any box.'), h('div', { class: 'vpt-field' }, skip)
				]);
				return { validate: function () { return Object.keys(f).some(function (k) { return f[k].value.trim(); }) ? '' : 'Type some text for the header or footer.'; } };
			},
			run: function (files) {
				var PL, d, font, sz = parseFloat(size.value) || 11, m = parseFloat(margin.value) || 26, rgb = U.hexToRgb(color.value);
				var date = new Date().toLocaleDateString();
				return U.loadLib(files[0]).then(function (doc) {
					d = doc; PL = window.PDFLib;
					return d.embedFont(PL.StandardFonts.Helvetica);
				}).then(function (fnt) {
					font = fnt;
					var total = d.getPageCount(), r = U.parseRanges(range.value, total); if (r.error) { throw new Error(r.error); }
					var pages = d.getPages(), chain = Promise.resolve(), cache = {};
					r.pages.forEach(function (i) {
						if (skip.input.checked && i === 0) { return; }
						Object.keys(f).forEach(function (k) {
							var raw = f[k].value; if (!raw.trim()) { return; }
							var txt = raw.replace(/\{page\}/g, i + 1).replace(/\{pages\}/g, total).replace(/\{date\}/g, date);
							chain = chain.then(function () {
								var s = pages[i].getSize(), top = k.charAt(0) === 'h', al = k.charAt(1), w, y, x;
								if (U.isLatin(txt)) {
									w = font.widthOfTextAtSize(txt, sz);
									x = al === 'l' ? m : al === 'r' ? s.width - m - w : (s.width - w) / 2;
									y = top ? s.height - m - sz * 0.75 : m;
									pages[i].drawText(txt, { x: x, y: y, size: sz, font: font, color: PL.rgb(rgb[0], rgb[1], rgb[2]) });
									return null;
								}
								var key = txt;
								var p = cache[key] ? Promise.resolve(cache[key]) : textImage(txt, sz, color.value, false).then(function (ti) { return d.embedPng(ti.bytes).then(function (im) { return (cache[key] = { im: im, w: ti.w, h: ti.h }); }); });
								return p.then(function (c) {
									x = al === 'l' ? m : al === 'r' ? s.width - m - c.w : (s.width - c.w) / 2;
									y = top ? s.height - m - c.h * 0.8 : m - c.h * 0.2;
									pages[i].drawImage(c.im, { x: x, y: y, width: c.w, height: c.h });
								});
							});
						});
					});
					return chain.then(function () { return d.save({ useObjectStreams: true }); });
				}).then(function (b) { return [{ name: U.baseName(files[0].name) + '-header-footer.pdf', blob: U.pdfBlob(b) }]; });
			}
		};
	};
})();
