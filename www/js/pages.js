/*! Valtara PDF Tools - page & file engines (merge, split, rotate, delete, reorder, extract, insert, compress) */
(function () {
	'use strict';
	var VPT = window.VPT, U = VPT.u, h = U.h, E = VPT.engines;

	/* --------------------------------------------------- Page picker (thumbs) */
	function makePicker(cls, startAll) {
		var st = { pdf: null, n: 0, sel: {}, token: 0 };
		var input = U.input('text', '', { placeholder: 'Click pages below or type ranges, e.g. 1-3,5', 'aria-label': 'Page ranges' });
		var grid = h('div', { class: 'vpt-thumbs' });
		var info = h('span', { class: 'vpt-file__size', text: '' });
		function btn(t, fn) { return h('button', { type: 'button', class: 'vpt-btn vpt-btn--ghost vpt-btn--sm', text: t, onclick: fn }); }
		var el = h('div', { class: 'vpt-field vpt-field--wide vpt-picker' }, [
			h('div', { class: 'vpt-picker__bar' }, [input, btn('All', function () { setAll(true); }), btn('None', function () { setAll(false); }), btn('Invert', invert), info]),
			grid
		]);
		function selected() { return Object.keys(st.sel).map(Number).sort(function (a, b) { return a - b; }); }
		function paint() {
			Array.prototype.forEach.call(grid.children, function (c, i) { c.classList.toggle(cls, !!st.sel[i]); c.setAttribute('aria-pressed', st.sel[i] ? 'true' : 'false'); });
			info.textContent = selected().length + ' of ' + st.n + ' selected';
		}
		function sync() { input.value = U.fmtRanges(selected()); paint(); }
		function setAll(v) { st.sel = {}; if (v) { for (var i = 0; i < st.n; i++) { st.sel[i] = 1; } } sync(); }
		function invert() { var s = {}; for (var i = 0; i < st.n; i++) { if (!st.sel[i]) { s[i] = 1; } } st.sel = s; sync(); }
		input.addEventListener('input', function () {
			var r = U.parseRanges(input.value, st.n);
			if (input.value.trim() === '') { st.sel = {}; paint(); return; }
			if (!r.error) { st.sel = {}; r.pages.forEach(function (p) { st.sel[p] = 1; }); paint(); }
		});
		function setFile(file) {
			var tok = ++st.token;
			grid.innerHTML = ''; st.sel = {}; st.n = 0; info.textContent = 'Loading pages...';
			return U.openPdf(file).then(function (pdf) {
				if (tok !== st.token) { return; }
				st.pdf = pdf; st.n = pdf.numPages;
				var io = ('IntersectionObserver' in window) ? new IntersectionObserver(function (ents) {
					ents.forEach(function (en) { if (en.isIntersecting) { io.unobserve(en.target); draw(en.target); } });
				}, { root: grid, rootMargin: '200px' }) : null;
				function draw(node) {
					var i = +node.getAttribute('data-i'), cv = node.querySelector('canvas');
					U.renderPage(pdf, i + 1, 0.3, cv).catch(function () {});
				}
				for (var i = 0; i < st.n; i++) {
					(function (i) {
						var cv = h('canvas', { width: '110', height: '150' });
						var t = h('div', { class: 'vpt-thumb', 'data-i': i, role: 'button', tabindex: '0', 'aria-label': 'Page ' + (i + 1) }, [cv, h('span', { class: 'vpt-thumb__n', text: String(i + 1) })]);
						var toggle = function () { if (st.sel[i]) { delete st.sel[i]; } else { st.sel[i] = 1; } sync(); };
						t.addEventListener('click', toggle);
						t.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
						grid.appendChild(t);
						if (io) { io.observe(t); } else { draw(t); }
					})(i);
				}
				if (startAll) { setAll(true); } else { sync(); }
			}).catch(function (e) { info.textContent = ''; grid.appendChild(U.alert('err', e.message)); });
		}
		return { el: el, setFile: setFile, selected: selected, n: function () { return st.n; } };
	}

	function pageSel(picker) {
		var s = picker.selected();
		return s;
	}

	/* ----------------------------------------------------------------- Merge */
	E.merge = function () {
		return {
			accept: ['.pdf'], multiple: true, sortable: true, dropTitle: 'Select PDF files', button: 'Merge PDF',
			hint: 'Select two or more PDFs. Use the arrows to change the order.',
			validate: null,
			build: function () {
				return { validate: function (files) { return files.length < 2 ? 'Please add at least 2 PDF files to merge.' : ''; } };
			},
			run: function (files, o, ctx) {
				return U.need('pdflib').then(function () { return window.PDFLib.PDFDocument.create(); }).then(function (out) {
					var chain = Promise.resolve();
					files.forEach(function (f, i) {
						chain = chain.then(function () {
							return U.loadLib(f).then(function (d) { return out.copyPages(d, d.getPageIndices()); }).then(function (pgs) {
								pgs.forEach(function (p) { out.addPage(p); });
								ctx.progress((i + 1) / files.length * 0.9, 'Merged ' + (i + 1) + ' of ' + files.length);
							}).catch(function (e) { throw new Error('"' + f.name + '": ' + e.message); });
						});
					});
					return chain.then(function () { return out.save({ useObjectStreams: true }); });
				}).then(function (b) { return [{ name: 'merged.pdf', blob: U.pdfBlob(b) }]; });
			}
		};
	};

	/* ----------------------------------------------------------------- Split */
	E.split = function () {
		var mode, ranges, chunk, fRanges, fChunk;
		return {
			accept: ['.pdf'], multiple: false, dropTitle: 'Select PDF file', button: 'Split PDF',
			build: function (box) {
				mode = U.seg([['ranges', 'Custom ranges'], ['every', 'Every page'], ['chunk', 'Every N pages'], ['one', 'One file from pages']], 'ranges', upd);
				ranges = U.input('text', '1-3, 4-6', { placeholder: '1-3, 4-6, 9' });
				chunk = U.input('number', '2', { min: '1', step: '1' });
				fRanges = U.field('Ranges', ranges, 'Each comma separated group becomes its own PDF. In "One file" mode all pages go into a single PDF.', true);
				fChunk = U.field('Pages per file', chunk);
				U.append(box, [U.field('Split mode', mode, null, true), fRanges, fChunk]);
				function upd() {
					var m = mode.get();
					fRanges.classList.toggle('vpt-hide', m !== 'ranges' && m !== 'one');
					fChunk.classList.toggle('vpt-hide', m !== 'chunk');
				}
				upd();
				return {};
			},
			run: function (files, o, ctx) {
				var base = U.baseName(files[0].name);
				return U.loadLib(files[0]).then(function (src) {
					var total = src.getPageCount(), groups = [], m = mode.get();
					if (m === 'every') { for (var i = 0; i < total; i++) { groups.push([i]); } }
					else if (m === 'chunk') {
						var n = Math.max(1, parseInt(chunk.value, 10) || 1);
						for (var s = 0; s < total; s += n) { var g = []; for (var k = s; k < Math.min(total, s + n); k++) { g.push(k); } groups.push(g); }
					} else if (m === 'one') {
						var r = U.parseRanges(ranges.value, total); if (r.error) { throw new Error(r.error); } groups.push(r.pages);
					} else {
						ranges.value.split(',').map(function (x) { return x.trim(); }).filter(Boolean).forEach(function (part) {
							var r2 = U.parseRanges(part, total); if (r2.error) { throw new Error(r2.error); } groups.push(r2.pages);
						});
					}
					if (!groups.length) { throw new Error('Please enter at least one page range.'); }
					var outs = [], chain = Promise.resolve(), pad = String(groups.length).length;
					groups.forEach(function (g, gi) {
						chain = chain.then(function () {
							return window.PDFLib.PDFDocument.create().then(function (d) {
								return d.copyPages(src, g).then(function (pgs) { pgs.forEach(function (p) { d.addPage(p); }); return d.save({ useObjectStreams: true }); });
							}).then(function (b) {
								var num = String(gi + 1); while (num.length < pad) { num = '0' + num; }
								outs.push({ name: base + (groups.length === 1 ? '-split' : '-part-' + num) + '.pdf', blob: U.pdfBlob(b) });
								ctx.progress((gi + 1) / groups.length, 'Creating file ' + (gi + 1) + ' of ' + groups.length);
								return U.tick();
							});
						});
					});
					return chain.then(function () { return outs; });
				});
			}
		};
	};

	/* ---------------------------------------------------------------- Rotate */
	E.rotate = function () {
		var picker, ang;
		return {
			accept: ['.pdf'], multiple: false, dropTitle: 'Select PDF file', button: 'Rotate PDF',
			build: function (box) {
				ang = U.seg([['90', '90\u00B0 right'], ['180', '180\u00B0'], ['270', '90\u00B0 left']], '90');
				picker = makePicker('is-sel', true);
				U.append(box, [U.field('Rotation', ang, null, true), picker.el]);
				return {
					files: function (files) { picker.setFile(files[0]); },
					validate: function () { return picker.selected().length ? '' : 'Select at least one page to rotate.'; }
				};
			},
			run: function (files, o, ctx) {
				var a = parseInt(ang.get(), 10), sel = picker.selected();
				return U.loadLib(files[0]).then(function (d) {
					var pages = d.getPages();
					sel.forEach(function (i) {
						var cur = pages[i].getRotation().angle || 0;
						pages[i].setRotation(window.PDFLib.degrees((cur + a) % 360));
					});
					return d.save({ useObjectStreams: true });
				}).then(function (b) { return [{ name: U.baseName(files[0].name) + '-rotated.pdf', blob: U.pdfBlob(b) }]; });
			}
		};
	};

	/* ---------------------------------------------------------- Delete pages */
	E.delete_pages = function () {
		var picker;
		return {
			accept: ['.pdf'], multiple: false, dropTitle: 'Select PDF file', button: 'Delete selected pages',
			hint: 'Then click the pages you want to remove.',
			build: function (box) {
				picker = makePicker('is-del', false);
				box.appendChild(picker.el);
				return {
					files: function (files) { picker.setFile(files[0]); },
					validate: function () {
						var n = picker.selected().length;
						if (!n) { return 'Click the pages you want to delete.'; }
						if (n >= picker.n()) { return 'You cannot delete every page.'; }
						return '';
					}
				};
			},
			run: function (files) {
				var del = picker.selected();
				return U.loadLib(files[0]).then(function (d) {
					del.slice().reverse().forEach(function (i) { d.removePage(i); });
					return d.save({ useObjectStreams: true });
				}).then(function (b) { return [{ name: U.baseName(files[0].name) + '-edited.pdf', blob: U.pdfBlob(b) }]; });
			}
		};
	};

	/* --------------------------------------------------------------- Extract */
	E.extract = function () {
		var picker, sep;
		return {
			accept: ['.pdf'], multiple: false, dropTitle: 'Select PDF file', button: 'Extract pages',
			build: function (box) {
				picker = makePicker('is-sel', false);
				sep = U.check('Save every selected page as a separate PDF', false);
				U.append(box, [picker.el, h('div', { class: 'vpt-field vpt-field--wide' }, sep)]);
				return {
					files: function (files) { picker.setFile(files[0]); },
					validate: function () { return picker.selected().length ? '' : 'Select the pages you want to extract.'; }
				};
			},
			run: function (files, o, ctx) {
				var sel = picker.selected(), base = U.baseName(files[0].name);
				return U.loadLib(files[0]).then(function (src) {
					var groups = sep.input.checked ? sel.map(function (i) { return [i]; }) : [sel];
					var outs = [], chain = Promise.resolve();
					groups.forEach(function (g, gi) {
						chain = chain.then(function () {
							return window.PDFLib.PDFDocument.create().then(function (d) {
								return d.copyPages(src, g).then(function (pgs) { pgs.forEach(function (p) { d.addPage(p); }); return d.save({ useObjectStreams: true }); });
							}).then(function (b) {
								outs.push({ name: base + (sep.input.checked ? '-page-' + (g[0] + 1) : '-extracted') + '.pdf', blob: U.pdfBlob(b) });
								ctx.progress((gi + 1) / groups.length, 'Extracting...');
							});
						});
					});
					return chain.then(function () { return outs; });
				});
			}
		};
	};

	/* --------------------------------------------------------------- Reorder */
	E.reorder = function () {
		var order = [], grid, info, pdfRef, token = 0, canv = [];
		function render() {
			grid.innerHTML = '';
			order.forEach(function (orig, pos) {
				var t = h('div', { class: 'vpt-thumb', draggable: 'true', 'data-pos': pos }, [
					canv[orig],
					h('span', { class: 'vpt-thumb__n', text: 'Page ' + (orig + 1) + (orig !== pos ? '  \u2192 ' + (pos + 1) : '') }),
					h('div', { class: 'vpt-thumb__tools' }, [
						h('button', { type: 'button', class: 'vpt-iconbtn', 'aria-label': 'Move earlier', text: '\u25C0', disabled: pos === 0 ? true : null, onclick: function () { mv(pos, pos - 1); } }),
						h('button', { type: 'button', class: 'vpt-iconbtn', 'aria-label': 'Move later', text: '\u25B6', disabled: pos === order.length - 1 ? true : null, onclick: function () { mv(pos, pos + 1); } })
					])
				]);
				t.addEventListener('dragstart', function (e) { e.dataTransfer.setData('text/plain', String(pos)); e.dataTransfer.effectAllowed = 'move'; t.classList.add('is-drag'); });
				t.addEventListener('dragend', function () { t.classList.remove('is-drag'); });
				t.addEventListener('dragover', function (e) { e.preventDefault(); t.classList.add('is-over'); });
				t.addEventListener('dragleave', function () { t.classList.remove('is-over'); });
				t.addEventListener('drop', function (e) { e.preventDefault(); t.classList.remove('is-over'); var from = parseInt(e.dataTransfer.getData('text/plain'), 10); if (!isNaN(from)) { mv(from, pos); } });
				grid.appendChild(t);
			});
		}
		function mv(from, to) { var x = order.splice(from, 1)[0]; order.splice(to, 0, x); render(); }
		return {
			accept: ['.pdf'], multiple: false, dropTitle: 'Select PDF file', button: 'Save new order',
			hint: 'Then drag pages (or use the arrows) to reorder them.',
			build: function (box) {
				grid = h('div', { class: 'vpt-thumbs' });
				info = h('span', { class: 'vpt-file__size', text: '' });
				function b(t, fn) { return h('button', { type: 'button', class: 'vpt-btn vpt-btn--ghost vpt-btn--sm', text: t, onclick: fn }); }
				U.append(box, h('div', { class: 'vpt-field vpt-field--wide' }, [
					h('div', { class: 'vpt-picker__bar' }, [b('Reverse order', function () { order.reverse(); render(); }), b('Reset', function () { order = order.slice().sort(function (a, c) { return a - c; }); render(); }), info]),
					grid
				]));
				return {
					files: function (files) {
						var tok = ++token;
						grid.innerHTML = ''; info.textContent = 'Loading pages...'; order = []; canv = [];
						U.openPdf(files[0]).then(function (pdf) {
							if (tok !== token) { return; }
							pdfRef = pdf;
							var chain = Promise.resolve();
							for (var i = 0; i < pdf.numPages; i++) {
								(function (i) {
									order.push(i);
									var cv = h('canvas', { width: '110', height: '150' });
									canv[i] = cv;
									chain = chain.then(function () { return tok === token ? U.renderPage(pdf, i + 1, 0.3, cv) : null; }).then(function () { if (tok === token && i % 6 === 5) { render(); } });
								})(i);
							}
							render();
							info.textContent = pdf.numPages + ' pages';
							return chain.then(function () { if (tok === token) { render(); } });
						}).catch(function (e) { info.textContent = ''; grid.appendChild(U.alert('err', e.message)); });
					},
					validate: function () { return order.length ? '' : 'Pages are still loading or the file could not be read.'; }
				};
			},
			run: function (files) {
				var ord = order.slice();
				return U.loadLib(files[0]).then(function (src) {
					return window.PDFLib.PDFDocument.create().then(function (d) {
						return d.copyPages(src, ord).then(function (pgs) { pgs.forEach(function (p) { d.addPage(p); }); return d.save({ useObjectStreams: true }); });
					});
				}).then(function (b) { return [{ name: U.baseName(files[0].name) + '-reordered.pdf', blob: U.pdfBlob(b) }]; });
			}
		};
	};

	/* ---------------------------------------------------------------- Insert */
	E.insert = function () {
		var insIn, pos, summary;
		return {
			accept: ['.pdf'], multiple: false, dropTitle: 'Select the main PDF file', button: 'Insert pages',
			build: function (box) {
				insIn = h('input', { type: 'file', accept: '.pdf,.jpg,.jpeg,.png', multiple: true });
				pos = U.input('number', '0', { min: '0', step: '1' });
				summary = null;
				U.append(box, [
					U.field('PDF or images to insert', insIn, 'Choose one or more PDFs or JPG/PNG images.', true),
					U.field('Insert after page number', pos, '0 = at the very beginning. Use a large number to add at the end.')
				]);
				return { validate: function () { return insIn.files.length ? '' : 'Please choose the file(s) to insert.'; } };
			},
			run: function (files, o, ctx) {
				var ins = Array.prototype.slice.call(insIn.files);
				return U.loadLib(files[0]).then(function (main) {
					var at = U.clamp(parseInt(pos.value, 10) || 0, 0, main.getPageCount());
					var chain = Promise.resolve();
					ins.forEach(function (f, fi) {
						chain = chain.then(function () {
							var ext = U.ext(f.name);
							if (ext === '.pdf') {
								return U.loadLib(f).then(function (d) { return main.copyPages(d, d.getPageIndices()); }).then(function (pgs) { pgs.forEach(function (p) { main.insertPage(at++, p); }); });
							}
							return U.fileToImage(f).then(function (r) {
								var cv = document.createElement('canvas'); cv.width = r.img.naturalWidth; cv.height = r.img.naturalHeight;
								var cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(r.img, 0, 0);
								URL.revokeObjectURL(r.url);
								return U.toBlob(cv, 'image/jpeg', 0.92).then(function (b) { return b.arrayBuffer(); }).then(function (ab) { return main.embedJpg(ab); }).then(function (im) {
									var w = cv.width * 0.75, hh = cv.height * 0.75, pg = main.insertPage(at++, [w, hh]);
									pg.drawImage(im, { x: 0, y: 0, width: w, height: hh });
								});
							});
						}).then(function () { ctx.progress((fi + 1) / ins.length * 0.9, 'Inserted ' + (fi + 1) + ' of ' + ins.length); });
					});
					return chain.then(function () { return main.save({ useObjectStreams: true }); });
				}).then(function (b) { return [{ name: U.baseName(files[0].name) + '-inserted.pdf', blob: U.pdfBlob(b) }]; });
			}
		};
	};

	/* -------------------------------------------------------------- Compress */
	var LEVELS = {
		recommended: { s: 1.5, q: 0.65, t: 'Recommended (good quality, smaller size)' },
		reduce: { s: 1.3, q: 0.55, t: 'Strong (smaller size)' },
		small: { s: 1.1, q: 0.45, t: 'Smaller (lower quality)' },
		ultra: { s: 0.9, q: 0.3, t: 'Ultra (smallest file)' },
		optimize: { lossless: true, t: 'Lossless optimize (keeps text selectable)' }
	};
	E.compress = function (preset) {
		preset = LEVELS[preset] ? preset : 'recommended';
		var lvl, gray;
		return {
			accept: ['.pdf'], multiple: false, dropTitle: 'Select PDF file', button: preset === 'optimize' ? 'Optimize PDF' : 'Compress PDF',
			build: function (box) {
				lvl = U.select(Object.keys(LEVELS).map(function (k) { return [k, LEVELS[k].t]; }), preset);
				gray = U.check('Convert to grayscale (smaller)', preset === 'ultra');
				var note = h('div', { class: 'vpt-field--wide' });
				U.append(box, [U.field('Compression level', lvl, null, true), h('div', { class: 'vpt-field vpt-field--wide' }, gray)]);
				var upd = function () {
					var l = LEVELS[lvl.value];
					gray.classList.toggle('vpt-hide', !!l.lossless);
				};
				lvl.addEventListener('change', upd); upd();
				return {};
			},
			run: function (files, o, ctx) {
				var f = files[0], L = LEVELS[lvl.value], orig = f.size;
				var finish = function (bytes, note) {
					var blob = U.pdfBlob(bytes);
					if (blob.size >= orig) {
						return f.arrayBuffer().then(function (ab) {
							return { outputs: [{ name: U.baseName(f.name) + '-compressed.pdf', blob: U.pdfBlob(ab) }], title: 'Already well compressed', note: 'This file could not be made smaller with this level, so the original is returned. Try a stronger level.' };
						});
					}
					var pct = Math.round((1 - blob.size / orig) * 100);
					return { outputs: [{ name: U.baseName(f.name) + '-compressed.pdf', blob: blob }], title: 'Reduced by ' + pct + '%', note: U.fmtSize(orig) + ' \u2192 ' + U.fmtSize(blob.size) + (note ? '. ' + note : '') };
				};
				if (L.lossless) {
					return U.loadLib(f).then(function (d) {
						d.setTitle(''); d.setAuthor(''); d.setSubject(''); d.setKeywords([]); d.setProducer(''); d.setCreator('');
						return d.save({ useObjectStreams: true });
					}).then(function (b) { return finish(b, 'Text and vectors are unchanged.'); });
				}
				return U.openPdf(f).then(function (pdf) {
					return U.rasterPdf(pdf, { scale: L.s, quality: L.q, gray: gray.input.checked }, function (p, t) { ctx.progress(p, t); });
				}).then(function (b) { return finish(b, 'Pages are optimised as images, so text is no longer selectable.'); });
			}
		};
	};

	VPT.makePicker = makePicker;
})();
