/*! Valtara PDF Tools - tool framework (UI shell, helpers, library loader).
 *  Every tool engine registers itself with VPT.engines[key] = function (preset) { return definition; }
 */
(function () {
	'use strict';
	var CFG = window.VPT_CFG || {};
	var LIBS = CFG.libs || {};
	var VPT = (window.VPT = window.VPT || {});
	VPT.engines = {};
	var U = (VPT.u = {});
	var uid = 0;

	/* ------------------------------------------------------------------ DOM */
	U.h = function (tag, attrs, kids) {
		var e = document.createElement(tag);
		if (attrs) {
			Object.keys(attrs).forEach(function (k) {
				var v = attrs[k];
				if (v === null || v === undefined || v === false) { return; }
				if (k === 'class') { e.className = v; }
				else if (k === 'text') { e.textContent = v; }
				else if (k === 'html') { e.innerHTML = v; }
				else if (k === 'style') { e.style.cssText = v; }
				else if (k.slice(0, 2) === 'on') { e.addEventListener(k.slice(2), v); }
				else { e.setAttribute(k, v === true ? '' : v); }
			});
		}
		U.append(e, kids);
		return e;
	};
	U.append = function (parent, kids) {
		if (kids === undefined || kids === null || kids === false) { return parent; }
		if (!Array.isArray(kids)) { kids = [kids]; }
		kids.forEach(function (k) {
			if (Array.isArray(k)) { U.append(parent, k); }
			else if (k === null || k === undefined || k === false) { return; }
			else if (typeof k === 'string' || typeof k === 'number') { parent.appendChild(document.createTextNode(String(k))); }
			else { parent.appendChild(k); }
		});
		return parent;
	};
	var h = U.h;

	/* Option controls */
	U.field = function (label, control, hint, wide) {
		var lab;
		var tag = control.tagName;
		if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') {
			control.id = control.id || 'vptf' + (++uid);
			lab = h('label', { for: control.id, text: label });
		} else {
			lab = h('span', { class: 'vpt-lab', text: label });
		}
		return h('div', { class: 'vpt-field' + (wide ? ' vpt-field--wide' : '') }, [lab, control, hint ? h('small', { text: hint }) : null]);
	};
	U.input = function (type, value, attrs) {
		var a = attrs || {};
		a.type = type;
		var i = h('input', a);
		if (value !== undefined && value !== null) { i.value = value; }
		return i;
	};
	U.select = function (options, value) {
		var s = h('select');
		options.forEach(function (o) {
			var opt = h('option', { value: o[0], text: o[1] });
			if (String(o[0]) === String(value)) { opt.selected = true; }
			s.appendChild(opt);
		});
		return s;
	};
	U.seg = function (options, value, onchange) {
		var name = 'vptseg' + (++uid);
		var wrap = h('div', { class: 'vpt-seg', role: 'radiogroup' });
		options.forEach(function (o) {
			var inp = h('input', { type: 'radio', name: name, value: o[0] });
			if (String(o[0]) === String(value)) { inp.checked = true; }
			inp.addEventListener('change', function () { if (onchange) { onchange(wrap.get()); } });
			wrap.appendChild(h('label', null, [inp, h('span', { text: o[1] })]));
		});
		wrap.get = function () {
			var c = wrap.querySelector('input:checked');
			return c ? c.value : '';
		};
		return wrap;
	};
	U.check = function (label, checked) {
		var inp = h('input', { type: 'checkbox' });
		inp.checked = !!checked;
		var el = h('label', { class: 'vpt-check' }, [inp, h('span', { text: label })]);
		el.input = inp;
		return el;
	};
	U.alert = function (type, text) {
		return h('div', { class: 'vpt-alert vpt-alert--' + type, role: type === 'err' ? 'alert' : 'status', text: text });
	};

	/* ---------------------------------------------------------------- Values */
	U.fmtSize = function (b) {
		if (b < 1024) { return b + ' B'; }
		if (b < 1048576) { return (b / 1024).toFixed(1) + ' KB'; }
		return (b / 1048576).toFixed(2) + ' MB';
	};
	U.baseName = function (n) { return (n || 'file').replace(/\.[^.]+$/, ''); };
	U.ext = function (n) { var m = /\.[^.]+$/.exec(n || ''); return m ? m[0].toLowerCase() : ''; };
	U.sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
	U.tick = function () { return new Promise(function (r) { setTimeout(r, 0); }); };
	U.clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };

	/** "1-3,5,8-" -> sorted unique 0-based indexes. Returns {pages, error}. */
	U.parseRanges = function (str, total) {
		str = (str || '').trim().toLowerCase();
		if (!str || str === 'all') { var all = []; for (var a = 0; a < total; a++) { all.push(a); } return { pages: all }; }
		var set = {};
		var parts = str.split(/[,;\s]+/).filter(Boolean);
		for (var i = 0; i < parts.length; i++) {
			var m = /^(\d*)\s*(?:-|to)\s*(\d*)$/.exec(parts[i]);
			var s, e;
			if (m && (m[1] || m[2])) { s = m[1] ? parseInt(m[1], 10) : 1; e = m[2] ? parseInt(m[2], 10) : total; }
			else if (/^\d+$/.test(parts[i])) { s = e = parseInt(parts[i], 10); }
			else { return { pages: [], error: 'Invalid page range "' + parts[i] + '". Use a format like 1-3,5,8-10.' }; }
			if (s > e) { var t = s; s = e; e = t; }
			if (s < 1 || e > total) { return { pages: [], error: 'Page range "' + parts[i] + '" is outside this document (1-' + total + ').' }; }
			for (var p = s; p <= e; p++) { set[p - 1] = 1; }
		}
		return { pages: Object.keys(set).map(Number).sort(function (x, y) { return x - y; }) };
	};
	U.fmtRanges = function (arr) {
		if (!arr.length) { return ''; }
		var out = [], s = arr[0], p = arr[0];
		for (var i = 1; i <= arr.length; i++) {
			if (arr[i] === p + 1) { p = arr[i]; continue; }
			out.push(s === p ? String(s + 1) : (s + 1) + '-' + (p + 1));
			s = p = arr[i];
		}
		return out.join(',');
	};
	U.hexToRgb = function (hex) {
		var m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
		return m ? [parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255] : [0, 0, 0];
	};
	U.isLatin = function (s) { return /^[\u0020-\u007E\u00A0-\u00FF]*$/.test(s); };
	U.readFile = function (file) { return file.arrayBuffer(); };
	U.fileToImage = function (file) {
		return new Promise(function (res, rej) {
			var url = URL.createObjectURL(file);
			var img = new Image();
			img.onload = function () { res({ img: img, url: url }); };
			img.onerror = function () { URL.revokeObjectURL(url); rej(new Error('Could not read the image "' + file.name + '".')); };
			img.src = url;
		});
	};
	U.toBlob = function (canvas, type, q) {
		return new Promise(function (res, rej) {
			canvas.toBlob(function (b) { b ? res(b) : rej(new Error('Could not create the image.')); }, type, q);
		});
	};
	U.dataUrlToBytes = function (url) {
		var b = atob(url.split(',')[1]);
		var a = new Uint8Array(b.length);
		for (var i = 0; i < b.length; i++) { a[i] = b.charCodeAt(i); }
		return a;
	};
	U.download = function (blob, name) {
		var url = URL.createObjectURL(blob);
		var a = h('a', { href: url, download: name, style: 'display:none' });
		document.body.appendChild(a);
		a.click();
		setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 4000);
	};
	U.mime = { pdf: 'application/pdf', zip: 'application/zip', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' };
	U.pdfBlob = function (bytes) { return new Blob([bytes], { type: 'application/pdf' }); };

	/* ----------------------------------------------------------- Libraries */
	var GLOBALS = { pdflib: 'PDFLib', pdfjs: 'pdfjsLib', jspdf: 'jspdf', html2canvas: 'html2canvas', mammoth: 'mammoth', xlsx: 'XLSX', jszip: 'JSZip', pptx: 'PptxGenJS' };
	var loading = {};
	U.script = function (src) {
		if (!src) { return Promise.reject(new Error('A required library is not configured.')); }
		if (loading[src]) { return loading[src]; }
		loading[src] = new Promise(function (res, rej) {
			var s = document.createElement('script');
			s.src = src;
			s.async = true;
			s.onload = res;
			s.onerror = function () {
				delete loading[src];
				rej(new Error('Could not load a required library (' + src.split('/').pop() + '). Please check your internet connection and try again.'));
			};
			document.head.appendChild(s);
		});
		return loading[src];
	};
	/** U.need('pdflib','pdfjs') -> Promise */
	U.need = function () {
		var names = Array.prototype.slice.call(arguments);
		return Promise.all(names.map(function (n) {
			if (window[GLOBALS[n]]) { return null; }
			return U.script(LIBS[n]);
		})).then(function () {
			if (window.pdfjsLib && !window.pdfjsLib.__vptWorker) {
				window.pdfjsLib.GlobalWorkerOptions.workerSrc = LIBS.pdfjs_worker;
				window.pdfjsLib.__vptWorker = true;
			}
		});
	};

	/* ---------------------------------------------------------- PDF helpers */
	U.pdfErr = function (e) {
		if (e && e.name === 'PasswordException') {
			var err = new Error(e.code === 2 ? 'The password is incorrect.' : 'This PDF is password protected. Use the Unlock PDF tool first, or enter the password.');
			err.needsPassword = true;
			return err;
		}
		if (e && e.name === 'InvalidPDFException') { return new Error('This file is not a valid PDF or it is damaged.'); }
		if (e && /encrypt/i.test(e.message || '')) { return new Error('This PDF is password protected. Use the Unlock PDF tool first.'); }
		return e instanceof Error ? e : new Error(String(e));
	};
	/** pdf.js document from a File */
	U.openPdf = function (file, password) {
		return U.need('pdfjs').then(function () { return file.arrayBuffer(); }).then(function (buf) {
			return window.pdfjsLib.getDocument({ data: new Uint8Array(buf), password: password || undefined }).promise;
		}).catch(function (e) { throw U.pdfErr(e); });
	};
	/** pdf-lib document from a File */
	U.loadLib = function (file, opts) {
		return U.need('pdflib').then(function () { return file.arrayBuffer(); }).then(function (buf) {
			return window.PDFLib.PDFDocument.load(buf, opts || {});
		}).catch(function (e) { throw U.pdfErr(e); });
	};
	U.renderPage = function (pdf, n, scale, canvas) {
		return pdf.getPage(n).then(function (page) {
			var base = page.getViewport({ scale: 1 });
			var maxPx = 16000000; // keep within mobile canvas limits
			var s = scale;
			if (base.width * base.height * s * s > maxPx) { s = Math.sqrt(maxPx / (base.width * base.height)); }
			var vp = page.getViewport({ scale: s });
			canvas = canvas || document.createElement('canvas');
			canvas.width = Math.ceil(vp.width);
			canvas.height = Math.ceil(vp.height);
			var ctx = canvas.getContext('2d');
			ctx.fillStyle = '#fff';
			ctx.fillRect(0, 0, canvas.width, canvas.height);
			return page.render({ canvasContext: ctx, viewport: vp }).promise.then(function () {
				page.cleanup();
				return canvas;
			});
		});
	};
	/** Zip an array of {name, blob} */
	U.zip = function (outs) {
		return U.need('jszip').then(function () {
			var z = new window.JSZip();
			outs.forEach(function (o) { z.file(o.name, o.blob); });
			return z.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
		});
	};
	/** Rebuild a PDF from rasterised pages (used for compress / unlock). */
	U.rasterPdf = function (pdf, o, progress) {
		o = o || {};
		var pages = o.pages || Array.apply(null, { length: pdf.numPages }).map(function (_, i) { return i; });
		return U.need('pdflib').then(function () {
			return window.PDFLib.PDFDocument.create();
		}).then(function (out) {
			var chain = Promise.resolve();
			pages.forEach(function (idx, k) {
				chain = chain.then(function () {
					return pdf.getPage(idx + 1).then(function (page) {
						var base = page.getViewport({ scale: 1 });
						return U.renderPage(pdf, idx + 1, o.scale || 1.5).then(function (canvas) {
							if (o.gray) {
								var ctx = canvas.getContext('2d');
								var d = ctx.getImageData(0, 0, canvas.width, canvas.height);
								for (var i = 0; i < d.data.length; i += 4) {
									var g = (d.data[i] * 0.299 + d.data[i + 1] * 0.587 + d.data[i + 2] * 0.114) | 0;
									d.data[i] = d.data[i + 1] = d.data[i + 2] = g;
								}
								ctx.putImageData(d, 0, 0);
							}
							return U.toBlob(canvas, 'image/jpeg', o.quality || 0.7).then(function (b) { return b.arrayBuffer(); }).then(function (ab) {
								return out.embedJpg(ab);
							}).then(function (img) {
								var pg = out.addPage([base.width, base.height]);
								pg.drawImage(img, { x: 0, y: 0, width: base.width, height: base.height });
								canvas.width = canvas.height = 1;
								if (progress) { progress((k + 1) / pages.length, 'Processing page ' + (k + 1) + ' of ' + pages.length); }
								return U.tick();
							});
						});
					});
				});
			});
			return chain.then(function () { return out.save({ useObjectStreams: true }); });
		});
	};

	/* ------------------------------------------------------- HTML -> PDF util */
	/** Render an element into a multi-page PDF using html2canvas + jsPDF. */
	U.elementToPdf = function (node, o, progress) {
		o = o || {};
		var pw = o.width || 794, ph = o.height || 1123, m = o.margin === undefined ? 40 : o.margin;
		return U.need('html2canvas', 'jspdf').then(function () {
			var host = h('div', { style: 'position:fixed;left:-20000px;top:0;width:' + pw + 'px;background:#fff;z-index:-1' });
			var content = h('div', { style: 'width:' + (pw - 2 * m) + 'px;background:#fff' });
			content.appendChild(node);
			host.appendChild(content);
			document.body.appendChild(host);
			var imgs = Array.prototype.slice.call(content.querySelectorAll('img'));
			var wait = Promise.all(imgs.map(function (im) {
				return im.complete ? null : new Promise(function (r) { im.onload = im.onerror = r; });
			}));
			return wait.then(function () { return U.sleep(60); }).then(function () {
				var usable = ph - 2 * m;
				var total = Math.max(1, Math.ceil(content.offsetHeight / usable));
				var JsPDF = window.jspdf.jsPDF;
				var landscape = pw > ph;
				var doc = new JsPDF({ unit: 'pt', format: 'a4', orientation: landscape ? 'landscape' : 'portrait', compress: true });
				var W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
				var chain = Promise.resolve();
				for (var i = 0; i < total; i++) {
					(function (i) {
						chain = chain.then(function () {
							var page = h('div', { style: 'position:absolute;left:0;top:0;width:' + pw + 'px;height:' + ph + 'px;background:#fff;overflow:hidden' });
							var view = h('div', { style: 'position:absolute;left:' + m + 'px;top:' + m + 'px;width:' + (pw - 2 * m) + 'px;height:' + usable + 'px;overflow:hidden' });
							var inner = content.cloneNode(true);
							inner.style.cssText += ';position:absolute;left:0;top:' + (-i * usable) + 'px';
							view.appendChild(inner);
							page.appendChild(view);
							var pageHost = h('div', { style: 'position:fixed;left:-20000px;top:0;width:' + pw + 'px;height:' + ph + 'px;z-index:-1' }, page);
							document.body.appendChild(pageHost);
							return window.html2canvas(page, { scale: o.scale || 1.6, backgroundColor: '#fff', useCORS: true, logging: false, width: pw, height: ph }).then(function (canvas) {
								pageHost.remove();
								if (i > 0) { doc.addPage('a4', landscape ? 'landscape' : 'portrait'); }
								doc.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, W, H, undefined, 'FAST');
								canvas.width = canvas.height = 1;
								if (progress) { progress((i + 1) / total, 'Creating page ' + (i + 1) + ' of ' + total); }
								return U.tick();
							});
						});
					})(i);
				}
				return chain.then(function () { host.remove(); return doc.output('blob'); });
			}).catch(function (e) { host.remove(); throw e; });
		});
	};

	/* ============================================================== Tool shell */
	function Tool(root) {
		var self = this;
		this.root = root;
		this.key = root.getAttribute('data-engine');
		this.preset = root.getAttribute('data-preset') || '';
		this.title = root.getAttribute('data-title') || '';
		var factory = VPT.engines[this.key];
		if (!factory) {
			root.innerHTML = '';
			root.appendChild(U.alert('err', 'This tool engine ("' + this.key + '") is not available.'));
			return;
		}
		this.def = factory(this.preset, this) || {};
		this.files = [];
		this.api = null;
		this.busy = false;
		this.button = root.getAttribute('data-button') || this.def.button || 'Start';
		this.reset();
		this.self = self;
	}

	Tool.prototype.reset = function () {
		var self = this;
		this.files = [];
		this.api = null;
		this.work = null;
		this.msgBox = null;
		this.busy = false;
		this.root.innerHTML = '';
		if (this.def.noDrop) {
			this.api = null;
			this.showWork();
			return;
		}
		var def = this.def;
		var input = h('input', { type: 'file', accept: (def.accept || []).join(','), multiple: def.multiple ? true : null, tabindex: '-1', 'aria-hidden': 'true' });
		var drop = h('div', { class: 'vpt-drop', role: 'button', tabindex: '0', 'aria-label': def.dropTitle || 'Select files' }, [
			h('div', { class: 'vpt-drop__icon', html: '<svg viewBox="0 0 24 24" width="38" height="38" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M7 18a5 5 0 01-.5-9.9A6 6 0 0118 9a4.5 4.5 0 01-.5 9H7z"/><path d="M12 17v-6M9.5 13.5L12 11l2.5 2.5"/></svg>' }),
			h('p', { class: 'vpt-drop__title', text: def.dropTitle || 'Select files' }),
			h('span', { class: 'vpt-btn', text: def.multiple ? 'Choose files' : 'Choose file' }),
			h('p', { class: 'vpt-drop__hint', text: (def.hint || 'or drag and drop here') }),
			input
		]);
		drop.addEventListener('click', function (e) { if (e.target !== input) { input.click(); } });
		drop.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
		['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('is-over'); }); });
		['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('is-over'); }); });
		drop.addEventListener('drop', function (e) { if (e.dataTransfer && e.dataTransfer.files) { self.addFiles(e.dataTransfer.files); } });
		input.addEventListener('change', function () { self.addFiles(input.files); input.value = ''; });
		this.root.appendChild(drop);
		this.dropEl = drop;
		if (def.start) { def.start(this, drop, input); }
	};

	Tool.prototype.accepts = function (file) {
		var acc = this.def.accept || [];
		if (!acc.length) { return true; }
		var ext = U.ext(file.name);
		return acc.some(function (a) { return a.charAt(0) === '.' ? a === ext : (file.type || '').indexOf(a.replace('*', '')) === 0; });
	};

	Tool.prototype.addFiles = function (list) {
		var self = this;
		var arr = Array.prototype.slice.call(list || []);
		var good = arr.filter(function (f) { return self.accepts(f); });
		var bad = arr.length - good.length;
		if (!good.length) {
			this.flash('err', 'Unsupported file. Please choose: ' + (this.def.accept || []).join(', '));
			return;
		}
		if (this.def.multiple) { this.files = this.files.concat(good); }
		else { this.files = [good[0]]; }
		var firstTime = !this.work;
		if (firstTime) { this.showWork(); }
		this.renderFiles();
		if (this.api && this.api.files) { this.api.files(this.files, this); }
		if (bad) { this.flash('warn', bad + ' file(s) skipped because the type is not supported.'); }
		if (this.def.maxFiles && this.files.length > this.def.maxFiles) { this.files.length = this.def.maxFiles; this.renderFiles(); }
	};

	Tool.prototype.flash = function (type, text) {
		var box = this.msgBox;
		if (!box) {
			box = h('div', { class: 'vpt-msg' });
			this.root.insertBefore(box, this.root.firstChild);
			this.msgBox = box;
		}
		box.innerHTML = '';
		box.appendChild(U.alert(type, text));
		if (type !== 'err') { var b = box; setTimeout(function () { if (b.parentNode && b === this_box()) { b.innerHTML = ''; } }, 6000); }
		var self = this;
		function this_box() { return self.msgBox; }
	};

	Tool.prototype.clearFlash = function () { if (this.msgBox) { this.msgBox.innerHTML = ''; } };

	Tool.prototype.showWork = function () {
		var self = this, def = this.def;
		this.root.innerHTML = '';
		this.msgBox = null;
		var work = h('div', { class: 'vpt-work' });
		this.work = work;
		this.listEl = h('div', { class: 'vpt-files' });
		this.optsEl = h('div', { class: 'vpt-opts' });
		this.progEl = h('div', { class: 'vpt-progress vpt-hide', 'aria-live': 'polite' }, [
			h('div', { class: 'vpt-progress__track' }, h('div', { class: 'vpt-progress__bar' })),
			h('div', { class: 'vpt-progress__txt', text: '' })
		]);
		this.runBtn = h('button', { type: 'button', class: 'vpt-btn vpt-btn--lg', text: this.button, onclick: function () { self.run(); } });
		this.cancelBtn = h('button', { type: 'button', class: 'vpt-btn vpt-btn--ghost', text: def.noDrop ? 'Clear' : 'Start over', onclick: function () { self.reset(); } });
		this.actionsEl = h('div', { class: 'vpt-actions' }, [this.runBtn, this.cancelBtn]);

		if (!def.noDrop) {
			work.appendChild(this.listEl);
			if (def.multiple) {
				var more = h('input', { type: 'file', accept: (def.accept || []).join(','), multiple: true, class: 'vpt-hide' });
				more.addEventListener('change', function () { self.addFiles(more.files); more.value = ''; });
				this.addBtn = h('button', { type: 'button', class: 'vpt-btn vpt-btn--ghost vpt-btn--sm vpt-addmore', text: '+ Add more files', onclick: function () { more.click(); } });
				work.appendChild(h('div', null, [this.addBtn, more]));
			}
		}
		work.appendChild(this.optsEl);
		work.appendChild(this.progEl);
		work.appendChild(this.actionsEl);
		this.root.appendChild(work);
		if (def.build) { this.api = def.build(this.optsEl, this) || {}; }
		else { this.api = {}; }
		if (def.noDrop && this.api && this.api.ready) { this.api.ready(); }
	};

	Tool.prototype.renderFiles = function () {
		var self = this, list = this.listEl, def = this.def;
		if (!list) { return; }
		list.innerHTML = '';
		this.files.forEach(function (f, i) {
			var ext = (U.ext(f.name) || '').replace('.', '').toUpperCase() || 'FILE';
			var act = h('div', { class: 'vpt-file__act' });
			if (def.sortable && self.files.length > 1) {
				act.appendChild(h('button', { type: 'button', class: 'vpt-iconbtn', 'aria-label': 'Move up', text: '\u2191', disabled: i === 0 ? true : null, onclick: function () { self.move(i, -1); } }));
				act.appendChild(h('button', { type: 'button', class: 'vpt-iconbtn', 'aria-label': 'Move down', text: '\u2193', disabled: i === self.files.length - 1 ? true : null, onclick: function () { self.move(i, 1); } }));
			}
			act.appendChild(h('button', { type: 'button', class: 'vpt-iconbtn', 'aria-label': 'Remove file', text: '\u2715', onclick: function () { self.removeFile(i); } }));
			list.appendChild(h('div', { class: 'vpt-file' }, [
				h('span', { class: 'vpt-ico', style: '--s:38px;--c:var(--cat);--bg:#f2f4f7;font-size:10px;font-weight:800', text: ext.slice(0, 4) }),
				h('span', { class: 'vpt-file__name', text: f.name, title: f.name }),
				h('span', { class: 'vpt-file__size', text: U.fmtSize(f.size) }),
				act
			]));
		});
	};

	Tool.prototype.move = function (i, d) {
		var j = i + d;
		if (j < 0 || j >= this.files.length) { return; }
		var t = this.files[i]; this.files[i] = this.files[j]; this.files[j] = t;
		this.renderFiles();
		if (this.api && this.api.files) { this.api.files(this.files, this); }
	};

	Tool.prototype.removeFile = function (i) {
		this.files.splice(i, 1);
		if (!this.files.length) { this.reset(); return; }
		this.renderFiles();
		if (this.api && this.api.files) { this.api.files(this.files, this); }
	};

	Tool.prototype.progress = function (frac, text) {
		this.progEl.classList.remove('vpt-hide');
		this.progEl.querySelector('.vpt-progress__bar').style.width = Math.round(U.clamp(frac, 0, 1) * 100) + '%';
		this.progEl.querySelector('.vpt-progress__txt').textContent = text || '';
	};

	Tool.prototype.run = function () {
		var self = this, def = this.def;
		if (this.busy) { return; }
		this.clearFlash();
		if (!def.noDrop && !this.files.length) { this.flash('err', 'Please choose a file first.'); return; }
		var opts;
		try {
			if (this.api && this.api.validate) {
				var err = this.api.validate(this.files);
				if (err) { this.flash('err', err); return; }
			}
			opts = this.api && this.api.get ? this.api.get() : {};
		} catch (e) { this.flash('err', e.message); return; }

		this.busy = true;
		this.runBtn.disabled = true;
		this.runBtn.textContent = 'Processing...';
		this.progress(0.02, 'Starting...');
		var ctx = { progress: function (f, t) { self.progress(f, t); }, tool: this };
		Promise.resolve().then(function () { return def.run(self.files, opts, ctx); }).then(function (res) {
			var outs = Array.isArray(res) ? res : (res && res.outputs) || [];
			if (!outs.length) { throw new Error('Nothing was produced. Please check your settings.'); }
			self.showResult(outs, res && res.note, res && res.title);
		}).catch(function (e) {
			console.error(e);
			self.flash('err', (e && e.message) ? e.message : 'Something went wrong while processing the file.');
			self.busy = false;
			self.runBtn.disabled = false;
			self.runBtn.textContent = self.button;
			self.progEl.classList.add('vpt-hide');
			if (self.msgBox) { self.msgBox.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
		});
	};

	Tool.prototype.showResult = function (outs, note, title) {
		var self = this;
		this.busy = false;
		var wrap = h('div', { class: 'vpt-result' });
		wrap.appendChild(h('div', { class: 'vpt-result__ok', html: '<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>' }));
		wrap.appendChild(h('h3', { text: title || 'Your file is ready!' }));
		if (note) { wrap.appendChild(h('p', { text: note })); }
		var list = h('div', { class: 'vpt-outs' });
		outs.forEach(function (o) {
			var row = h('div', { class: 'vpt-out' }, [
				h('span', { class: 'vpt-out__name', text: o.name, title: o.name }),
				h('span', { class: 'vpt-out__size', text: U.fmtSize(o.blob.size) })
			]);
			if (/\.pdf$/i.test(o.name)) {
				row.appendChild(h('button', { type: 'button', class: 'vpt-btn vpt-btn--ghost vpt-btn--sm', text: 'Preview', onclick: function () { window.open(URL.createObjectURL(o.blob), '_blank'); } }));
			}
			row.appendChild(h('button', { type: 'button', class: 'vpt-btn vpt-btn--sm', style: 'background:var(--cat)', text: 'Download', onclick: function () { U.download(o.blob, o.name); } }));
			list.appendChild(row);
		});
		wrap.appendChild(list);
		var actions = h('div', { class: 'vpt-actions' });
		if (outs.length > 1) {
			var zb = h('button', { type: 'button', class: 'vpt-btn', text: 'Download all (ZIP)' });
			zb.addEventListener('click', function () {
				zb.disabled = true; zb.textContent = 'Creating ZIP...';
				U.zip(outs).then(function (b) { U.download(b, U.baseName(outs[0].name) + '-files.zip'); }).catch(function (e) { self.flash('err', e.message); }).then(function () { zb.disabled = false; zb.textContent = 'Download all (ZIP)'; });
			});
			actions.appendChild(zb);
		} else {
			actions.appendChild(h('button', { type: 'button', class: 'vpt-btn', text: 'Download', onclick: function () { U.download(outs[0].blob, outs[0].name); } }));
		}
		actions.appendChild(h('button', { type: 'button', class: 'vpt-btn vpt-btn--ghost', text: 'Process another file', onclick: function () { self.reset(); } }));
		wrap.appendChild(actions);
		this.root.innerHTML = '';
		this.msgBox = null;
		this.work = null;
		this.root.appendChild(wrap);
		this.root.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
	};

	VPT.Tool = Tool;
	VPT.start = function () {
		var root = document.querySelector('.vpt-tool');
		if (root) { VPT.tool = new Tool(root); }
	};
	document.addEventListener('DOMContentLoaded', VPT.start);
})();
