/*! Valtara PDF Tools - conversion engines */
(function () {
	'use strict';
	var VPT = window.VPT, U = VPT.u, h = U.h, E = VPT.engines;

	var IMG_EXT = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp'];

	/* ---------------------------------------------------------- Images -> PDF */
	E.img_to_pdf = function (preset) {
		var acc = preset === 'jpg' ? ['.jpg', '.jpeg'] : preset === 'png' ? ['.png'] : IMG_EXT;
		var label = preset === 'jpg' ? 'JPG' : preset === 'png' ? 'PNG' : 'image';
		var size, orient, margin;
		return {
			accept: acc, multiple: true, sortable: true,
			dropTitle: 'Select ' + label + ' files', button: 'Convert to PDF',
			hint: 'or drop files here. Use the arrows to set the page order.',
			build: function (box) {
				size = U.select([['a4', 'A4'], ['letter', 'US Letter'], ['fit', 'Same as image']], 'a4');
				orient = U.select([['auto', 'Automatic'], ['portrait', 'Portrait'], ['landscape', 'Landscape']], 'auto');
				margin = U.select([['0', 'No margin'], ['18', 'Small'], ['36', 'Big']], '0');
				U.append(box, [U.field('Page size', size), U.field('Orientation', orient), U.field('Margin', margin)]);
				return {};
			},
			run: function (files, o, ctx) {
				var PL;
				return U.need('pdflib').then(function () {
					PL = window.PDFLib;
					return PL.PDFDocument.create();
				}).then(function (doc) {
					var chain = Promise.resolve();
					files.forEach(function (f, i) {
						chain = chain.then(function () {
							return U.fileToImage(f).then(function (r) {
								var img = r.img, w = img.naturalWidth, hgt = img.naturalHeight;
								var embed;
								if (U.ext(f.name) === '.png') {
									embed = f.arrayBuffer().then(function (b) { return doc.embedPng(b); });
								} else {
									var c = document.createElement('canvas');
									c.width = w; c.height = hgt;
									var cx = c.getContext('2d');
									cx.fillStyle = '#fff'; cx.fillRect(0, 0, w, hgt);
									cx.drawImage(img, 0, 0);
									embed = U.toBlob(c, 'image/jpeg', 0.92).then(function (b) { return b.arrayBuffer(); }).then(function (b) { return doc.embedJpg(b); });
								}
								return embed.then(function (pimg) {
									URL.revokeObjectURL(r.url);
									var m = parseInt(margin.value, 10), pw, ph;
									if (size.value === 'fit') { pw = w * 0.75 + 2 * m; ph = hgt * 0.75 + 2 * m; }
									else {
										pw = size.value === 'a4' ? 595.28 : 612; ph = size.value === 'a4' ? 841.89 : 792;
										var land = orient.value === 'landscape' || (orient.value === 'auto' && w > hgt);
										if (land) { var t = pw; pw = ph; ph = t; }
									}
									var page = doc.addPage([pw, ph]);
									var aw = pw - 2 * m, ah = ph - 2 * m;
									var sc = Math.min(aw / w, ah / hgt, size.value === 'fit' ? 0.75 : Infinity);
									var dw = w * sc, dh = hgt * sc;
									page.drawImage(pimg, { x: (pw - dw) / 2, y: (ph - dh) / 2, width: dw, height: dh });
									ctx.progress((i + 1) / files.length, 'Added image ' + (i + 1) + ' of ' + files.length);
								});
							});
						});
					});
					return chain.then(function () { return doc.save({ useObjectStreams: true }); });
				}).then(function (bytes) {
					return [{ name: (files.length === 1 ? U.baseName(files[0].name) : 'images') + '.pdf', blob: U.pdfBlob(bytes) }];
				});
			}
		};
	};

	/* ---------------------------------------------------------- Word -> PDF */
	var DOC_CSS = '.vptdoc{font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#111;word-wrap:break-word}.vptdoc h1{font-size:26px;margin:14px 0 8px}.vptdoc h2{font-size:21px;margin:12px 0 6px}.vptdoc h3{font-size:17px;margin:10px 0 5px}.vptdoc p{margin:0 0 9px}.vptdoc img{max-width:100%;height:auto}.vptdoc table{border-collapse:collapse;width:100%;margin:8px 0}.vptdoc td,.vptdoc th{border:1px solid #888;padding:4px 6px;vertical-align:top;font-size:13px}.vptdoc ul,.vptdoc ol{margin:0 0 9px;padding-left:26px}';

	E.word_to_pdf = function () {
		return {
			accept: ['.docx'], multiple: false, dropTitle: 'Select Word file (.docx)', button: 'Convert to PDF',
			hint: 'Supports .docx files. Old .doc files: save as .docx in Word first.',
			run: function (files, o, ctx) {
				return U.need('mammoth', 'html2canvas', 'jspdf').then(function () { return files[0].arrayBuffer(); }).then(function (buf) {
					ctx.progress(0.1, 'Reading document...');
					return window.mammoth.convertToHtml({ arrayBuffer: buf });
				}).then(function (r) {
					var node = h('div', { class: 'vptdoc', html: '<style>' + DOC_CSS + '</style>' + r.value });
					return U.elementToPdf(node, { width: 794, height: 1123, margin: 48 }, function (f, t) { ctx.progress(0.15 + f * 0.85, t); });
				}).then(function (blob) {
					return { outputs: [{ name: U.baseName(files[0].name) + '.pdf', blob: blob }], note: 'Pages are rendered as images, so text is not selectable in the PDF.' };
				});
			}
		};
	};

	/* --------------------------------------------------------- Excel -> PDF */
	E.excel_to_pdf = function () {
		var orient;
		return {
			accept: ['.xlsx', '.xls', '.csv'], multiple: false, dropTitle: 'Select Excel file', button: 'Convert to PDF',
			build: function (box) {
				orient = U.select([['landscape', 'Landscape (recommended)'], ['portrait', 'Portrait']], 'landscape');
				box.appendChild(U.field('Page orientation', orient));
				return {};
			},
			run: function (files, o, ctx) {
				return U.need('xlsx', 'html2canvas', 'jspdf').then(function () { return files[0].arrayBuffer(); }).then(function (buf) {
					ctx.progress(0.1, 'Reading spreadsheet...');
					var wb = window.XLSX.read(buf, { type: 'array' });
					var html = '';
					wb.SheetNames.forEach(function (n, i) {
						html += (i ? '<div style="height:24px"></div>' : '') + '<h2>' + n.replace(/[<>&]/g, '') + '</h2>' + window.XLSX.utils.sheet_to_html(wb.Sheets[n], { header: '', footer: '' });
					});
					var node = h('div', { class: 'vptdoc', html: '<style>' + DOC_CSS + '.vptdoc td{font-size:12px;white-space:nowrap}</style>' + html });
					var land = orient.value === 'landscape';
					return U.elementToPdf(node, { width: land ? 1123 : 794, height: land ? 794 : 1123, margin: 32 }, function (f, t) { ctx.progress(0.15 + f * 0.85, t); });
				}).then(function (blob) {
					return [{ name: U.baseName(files[0].name) + '.pdf', blob: blob }];
				});
			}
		};
	};

	/* ---------------------------------------------------------- HTML -> PDF */
	function scopeCss(css, scope) {
		var out = '';
		try {
			var sh = new CSSStyleSheet();
			sh.replaceSync(css);
			Array.prototype.forEach.call(sh.cssRules, function (r) {
				if (r.type === 1) {
					var sel = r.selectorText.split(',').map(function (s) {
						s = s.trim();
						if (/^(html|body)$/i.test(s)) { return scope; }
						return scope + ' ' + s.replace(/^(html|body)\s+/i, '');
					}).join(',');
					out += sel + '{' + r.style.cssText + '}';
				}
			});
		} catch (e) { return ''; }
		return out;
	}
	function safeHtml(src) {
		var doc = new DOMParser().parseFromString(src, 'text/html');
		doc.querySelectorAll('script,iframe,object,embed,link,meta,base,form,input,button,textarea,select').forEach(function (n) { n.remove(); });
		var css = '';
		doc.querySelectorAll('style').forEach(function (s) { css += scopeCss(s.textContent, '.vpt-htmlscope'); s.remove(); });
		doc.querySelectorAll('*').forEach(function (n) {
			Array.prototype.slice.call(n.attributes).forEach(function (a) {
				var v = (a.value || '').trim().toLowerCase();
				if (/^on/i.test(a.name) || ((a.name === 'href' || a.name === 'src' || a.name === 'xlink:href') && /^\s*(javascript|vbscript):/.test(v))) { n.removeAttribute(a.name); }
			});
		});
		return '<style>' + DOC_CSS.replace(/\.vptdoc/g, '.vpt-htmlscope') + css + '</style>' + doc.body.innerHTML;
	}
	E.html_to_pdf = function () {
		var ta, orient, fileIn;
		return {
			noDrop: true, button: 'Convert to PDF',
			build: function (box) {
				ta = h('textarea', { placeholder: '<h1>Hello</h1>\n<p>Paste your HTML here...</p>', rows: '10', spellcheck: 'false' });
				fileIn = h('input', { type: 'file', accept: '.html,.htm,text/html' });
				fileIn.addEventListener('change', function () {
					var f = fileIn.files[0];
					if (f) { f.text().then(function (t) { ta.value = t; }); }
				});
				orient = U.select([['portrait', 'Portrait'], ['landscape', 'Landscape']], 'portrait');
				U.append(box, [U.field('HTML code', ta, 'Scripts are removed for your safety. Remote images must allow cross-site loading.', true), U.field('...or upload an HTML file', fileIn), U.field('Page orientation', orient)]);
				return {
					validate: function () { return ta.value.trim() ? '' : 'Please paste some HTML or upload an HTML file.'; },
					get: function () { return { html: ta.value, land: orient.value === 'landscape' }; }
				};
			},
			run: function (files, o, ctx) {
				return U.need('html2canvas', 'jspdf').then(function () {
					var node = h('div', { class: 'vpt-htmlscope', html: safeHtml(o.html) });
					return U.elementToPdf(node, { width: o.land ? 1123 : 794, height: o.land ? 794 : 1123, margin: 40 }, function (f, t) { ctx.progress(f, t); });
				}).then(function (blob) { return [{ name: 'html-document.pdf', blob: blob }]; });
			}
		};
	};

	/* ------------------------------------------------- PDF text extraction */
	function pageLines(page) {
		return page.getTextContent().then(function (tc) {
			var items = [];
			tc.items.forEach(function (it) {
				if (typeof it.str !== 'string' || !it.str.length) { return; }
				var t = it.transform;
				items.push({ x: t[4], y: t[5], w: it.width || 0, size: Math.abs(t[3]) || Math.hypot(t[0], t[1]) || 10, s: it.str });
			});
			items.sort(function (a, b) { return b.y - a.y || a.x - b.x; });
			var lines = [];
			items.forEach(function (it) {
				var L = lines[lines.length - 1];
				if (L && Math.abs(L.y - it.y) <= Math.max(2, it.size * 0.45)) { L.items.push(it); }
				else { lines.push({ y: it.y, items: [it] }); }
			});
			lines.forEach(function (L) {
				L.items.sort(function (a, b) { return a.x - b.x; });
				L.size = Math.max.apply(null, L.items.map(function (i) { return i.size; }));
				L.x0 = L.items[0].x;
				var last = L.items[L.items.length - 1];
				L.x1 = last.x + last.w;
				var txt = '';
				L.items.forEach(function (it, i) {
					if (i) {
						var p = L.items[i - 1];
						var gap = it.x - (p.x + p.w);
						if (gap > it.size * 0.2 && !/\s$/.test(txt) && !/^\s/.test(it.s)) { txt += ' '; }
					}
					txt += it.s;
				});
				L.text = txt;
			});
			return lines;
		});
	}

	/* ---------------------------------------------------------- PDF -> Word */
	function esc(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ''); }
	E.pdf_to_word = function () {
		return {
			accept: ['.pdf'], multiple: false, dropTitle: 'Select PDF file', button: 'Convert to Word',
			hint: 'Works for PDFs that contain real text (not scanned pictures).',
			run: function (files, o, ctx) {
				var pdfDoc;
				return U.need('pdfjs', 'jszip').then(function () { return U.openPdf(files[0]); }).then(function (pdf) {
					pdfDoc = pdf;
					var paras = [], total = pdf.numPages, chain = Promise.resolve(), sizes = [], any = false;
					var pageData = [];
					for (var n = 1; n <= total; n++) {
						(function (n) {
							chain = chain.then(function () { return pdf.getPage(n); }).then(function (pg) { return pageLines(pg); }).then(function (lines) {
								pageData.push(lines);
								lines.forEach(function (l) { sizes.push(l.size); if (l.text.trim()) { any = true; } });
								ctx.progress(n / total * 0.8, 'Reading page ' + n + ' of ' + total);
								return U.tick();
							});
						})(n);
					}
					return chain.then(function () {
						if (!any) { throw new Error('No text found. This PDF looks like a scanned image, which needs OCR (not supported).'); }
						sizes.sort(function (a, b) { return a - b; });
						var median = sizes[Math.floor(sizes.length / 2)] || 11;
						var body = '';
						pageData.forEach(function (lines, pi) {
							var maxW = 0;
							lines.forEach(function (l) { maxW = Math.max(maxW, l.x1 - l.x0); });
							var cur = null, prev = null;
							var flush = function () {
								if (!cur) { return; }
								var big = cur.size > median * 1.25;
								var sz = Math.min(56, Math.round(22 * cur.size / median));
								body += '<w:p><w:r><w:rPr>' + (big ? '<w:b/>' : '') + '<w:sz w:val="' + (big ? sz : 22) + '"/></w:rPr><w:t xml:space="preserve">' + esc(cur.text) + '</w:t></w:r></w:p>';
								cur = null;
							};
							lines.forEach(function (l) {
								if (!l.text.trim()) { return; }
								var gap = prev ? prev.y - l.y : 0;
								var isNew = !cur || gap > Math.max(prev.size, l.size) * 1.7 || (prev.x1 - prev.x0) < maxW * 0.65 || Math.abs(l.size - cur.size) > 1.5;
								if (isNew) { flush(); cur = { text: l.text, size: l.size }; }
								else { cur.text += ' ' + l.text; }
								prev = l;
							});
							flush();
							if (pi < pageData.length - 1) { body += '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'; }
						});
						var zip = new window.JSZip();
						zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
						zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
						zip.file('word/document.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' + body + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>');
						return zip.generateAsync({ type: 'blob', mimeType: U.mime.docx });
					});
				}).then(function (blob) {
					return { outputs: [{ name: U.baseName(files[0].name) + '.docx', blob: blob }], note: 'Text is converted into an editable document. Complex layouts and images may differ from the original.' };
				});
			}
		};
	};

	/* --------------------------------------------------------- PDF -> Excel */
	E.pdf_to_excel = function () {
		return {
			accept: ['.pdf'], multiple: false, dropTitle: 'Select PDF file', button: 'Convert to Excel',
			hint: 'Best for PDFs with tables and real text.',
			run: function (files, o, ctx) {
				return U.need('pdfjs', 'xlsx').then(function () { return U.openPdf(files[0]); }).then(function (pdf) {
					var wb = window.XLSX.utils.book_new(), chain = Promise.resolve(), any = false;
					var total = pdf.numPages;
					for (var n = 1; n <= total; n++) {
						(function (n) {
							chain = chain.then(function () { return pdf.getPage(n); }).then(pageLines).then(function (lines) {
								var rows = [], xs = [];
								lines.forEach(function (l) {
									var cells = [];
									l.items.forEach(function (it, i) {
										var last = cells[cells.length - 1];
										if (last && it.x - last.end < it.size * 0.9) { last.s += (it.x - last.end > it.size * 0.2 ? ' ' : '') + it.s; last.end = it.x + it.w; }
										else { cells.push({ x: it.x, s: it.s, end: it.x + it.w }); xs.push(it.x); }
									});
									rows.push(cells);
								});
								xs.sort(function (a, b) { return a - b; });
								var cols = [];
								xs.forEach(function (x) { if (!cols.length || x - cols[cols.length - 1] > 14) { cols.push(x); } });
								var aoa = rows.map(function (cells) {
									var row = [];
									cells.forEach(function (c) {
										var ci = 0, best = Infinity;
										cols.forEach(function (cx, k) { var d = Math.abs(cx - c.x); if (d < best) { best = d; ci = k; } });
										while (row[ci] !== undefined) { ci++; }
										var t = c.s.trim();
										row[ci] = /^-?[\d,]+(\.\d+)?$/.test(t) && t.replace(/,/g, '').length < 15 ? Number(t.replace(/,/g, '')) : t;
									});
									for (var k = 0; k < row.length; k++) { if (row[k] === undefined) { row[k] = ''; } }
									return row;
								});
								if (aoa.length) { any = true; }
								window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.aoa_to_sheet(aoa.length ? aoa : [['']]), 'Page ' + n);
								ctx.progress(n / total, 'Reading page ' + n + ' of ' + total);
								return U.tick();
							});
						})(n);
					}
					return chain.then(function () {
						if (!any) { throw new Error('No text found. This PDF looks like a scanned image, which needs OCR (not supported).'); }
						var out = window.XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
						return [{ name: U.baseName(files[0].name) + '.xlsx', blob: new Blob([out], { type: U.mime.xlsx }) }];
					});
				});
			}
		};
	};

	/* ------------------------------------------------------- PDF -> images */
	function pixels(canvas) {
		return canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
	}
	function encodeBMP(canvas) {
		var w = canvas.width, hh = canvas.height, d = pixels(canvas).data;
		var rowSize = Math.floor((24 * w + 31) / 32) * 4, size = 54 + rowSize * hh;
		var buf = new ArrayBuffer(size), v = new DataView(buf), u8 = new Uint8Array(buf);
		v.setUint8(0, 0x42); v.setUint8(1, 0x4D); v.setUint32(2, size, true); v.setUint32(10, 54, true);
		v.setUint32(14, 40, true); v.setInt32(18, w, true); v.setInt32(22, hh, true); v.setUint16(26, 1, true); v.setUint16(28, 24, true);
		v.setUint32(34, rowSize * hh, true); v.setInt32(38, 2835, true); v.setInt32(42, 2835, true);
		for (var y = 0; y < hh; y++) {
			var o = 54 + (hh - 1 - y) * rowSize;
			for (var x = 0; x < w; x++) {
				var i = (y * w + x) * 4;
				u8[o++] = d[i + 2]; u8[o++] = d[i + 1]; u8[o++] = d[i];
			}
		}
		return new Blob([buf], { type: 'image/bmp' });
	}
	function encodeTIFF(canvas) {
		var w = canvas.width, hh = canvas.height, d = pixels(canvas).data;
		var n = 12, ifdSize = 2 + n * 12 + 4, dataStart = 8 + ifdSize;
		var bitsOff = dataStart, xOff = dataStart + 6, yOff = xOff + 8, pix = yOff + 8, bytes = w * hh * 3;
		var buf = new ArrayBuffer(pix + bytes), v = new DataView(buf), u8 = new Uint8Array(buf);
		v.setUint16(0, 0x4949, true); v.setUint16(2, 42, true); v.setUint32(4, 8, true);
		v.setUint16(8, n, true);
		var p = 10;
		function entry(tag, type, count, val) {
			v.setUint16(p, tag, true); v.setUint16(p + 2, type, true); v.setUint32(p + 4, count, true);
			if (type === 3 && count === 1) { v.setUint16(p + 8, val, true); } else { v.setUint32(p + 8, val, true); }
			p += 12;
		}
		entry(256, 4, 1, w); entry(257, 4, 1, hh); entry(258, 3, 3, bitsOff); entry(259, 3, 1, 1); entry(262, 3, 1, 2);
		entry(273, 4, 1, pix); entry(277, 3, 1, 3); entry(278, 4, 1, hh); entry(279, 4, 1, bytes);
		entry(282, 5, 1, xOff); entry(283, 5, 1, yOff); entry(296, 3, 1, 2);
		v.setUint32(p, 0, true);
		v.setUint16(bitsOff, 8, true); v.setUint16(bitsOff + 2, 8, true); v.setUint16(bitsOff + 4, 8, true);
		v.setUint32(xOff, 150, true); v.setUint32(xOff + 4, 1, true); v.setUint32(yOff, 150, true); v.setUint32(yOff + 4, 1, true);
		var o = pix;
		for (var i = 0; i < w * hh * 4; i += 4) { u8[o++] = d[i]; u8[o++] = d[i + 1]; u8[o++] = d[i + 2]; }
		return new Blob([buf], { type: 'image/tiff' });
	}
	/* GIF: fixed 216-colour palette + LZW */
	function gifIndexes(canvas) {
		var d = pixels(canvas).data, n = canvas.width * canvas.height, idx = new Uint8Array(n);
		for (var i = 0, j = 0; j < n; i += 4, j++) {
			idx[j] = Math.round(d[i] / 51) * 36 + Math.round(d[i + 1] / 51) * 6 + Math.round(d[i + 2] / 51);
		}
		return idx;
	}
	function lzw(index) {
		var minCode = 8, clear = 256, eoi = 257, next = 258, size = 9, cur = 0, shift = 0, out = [], table = {};
		function emit(c) {
			cur |= c << shift; shift += size;
			while (shift >= 8) { out.push(cur & 255); cur >>= 8; shift -= 8; }
		}
		emit(clear);
		var ib = index[0], key = ib;
		for (var i = 1; i < index.length; i++) {
			var k = index[i], ck = (key << 8) | k, code = table[ck];
			if (code === undefined) {
				emit(ib);
				if (next === 4096) { emit(clear); next = 258; size = 9; table = {}; }
				else { if (next >= (1 << size)) { size++; } table[ck] = next++; }
				ib = k; key = k;
			} else { ib = code; key = code; }
		}
		emit(ib); emit(eoi);
		if (shift > 0) { out.push(cur & 255); }
		return out;
	}
	function gifPalette() {
		var p = new Uint8Array(768);
		for (var r = 0; r < 6; r++) { for (var g = 0; g < 6; g++) { for (var b = 0; b < 6; b++) { var i = (r * 36 + g * 6 + b) * 3; p[i] = r * 51; p[i + 1] = g * 51; p[i + 2] = b * 51; } } }
		return p;
	}
	function gifBytes(frames, delayCs) {
		var w = frames[0].width, hh = frames[0].height, out = [];
		function w16(n) { out.push(n & 255, (n >> 8) & 255); }
		'GIF89a'.split('').forEach(function (c) { out.push(c.charCodeAt(0)); });
		w16(w); w16(hh); out.push(0xF7, 0, 0);
		Array.prototype.push.apply(out, gifPalette());
		if (frames.length > 1) {
			out.push(0x21, 0xFF, 11); 'NETSCAPE2.0'.split('').forEach(function (c) { out.push(c.charCodeAt(0)); }); out.push(3, 1, 0, 0, 0);
		}
		frames.forEach(function (cv) {
			out.push(0x21, 0xF9, 4, 0); w16(delayCs); out.push(0, 0);
			out.push(0x2C); w16(0); w16(0); w16(w); w16(hh); out.push(0, 8);
			var data = lzw(gifIndexes(cv));
			for (var i = 0; i < data.length; i += 255) {
				var chunk = data.slice(i, i + 255);
				out.push(chunk.length);
				for (var k = 0; k < chunk.length; k++) { out.push(chunk[k]); }
			}
			out.push(0);
		});
		out.push(0x3B);
		return new Blob([new Uint8Array(out)], { type: 'image/gif' });
	}

	E.pdf_to_img = function (preset) {
		preset = ['jpg', 'png', 'bmp', 'tiff', 'gif'].indexOf(preset) > -1 ? preset : 'jpg';
		var dpi, range, qual, mode;
		return {
			accept: ['.pdf'], multiple: false, dropTitle: 'Select PDF file', button: 'Convert to ' + preset.toUpperCase(),
			build: function (box) {
				dpi = U.select([['72', '72 DPI (small)'], ['100', '100 DPI'], ['150', '150 DPI (recommended)'], ['200', '200 DPI'], ['300', '300 DPI (print)']], '150');
				range = U.input('text', 'all', { placeholder: 'all, or 1-3,5' });
				var fs = [U.field('Image quality', dpi), U.field('Pages', range, 'Example: 1-3,5 or "all"')];
				if (preset === 'jpg') { qual = U.select([['0.95', 'High'], ['0.85', 'Medium'], ['0.65', 'Low (small files)']], '0.85'); fs.push(U.field('JPG quality', qual)); }
				if (preset === 'gif') { mode = U.select([['separate', 'Separate GIF per page'], ['animated', 'One animated GIF']], 'separate'); fs.push(U.field('GIF output', mode)); }
				U.append(box, fs);
				return {};
			},
			run: function (files, o, ctx) {
				var scale = parseInt(dpi.value, 10) / 72, outs = [], frames = [];
				return U.openPdf(files[0]).then(function (pdf) {
					var r = U.parseRanges(range.value, pdf.numPages);
					if (r.error) { throw new Error(r.error); }
					var chain = Promise.resolve(), name = U.baseName(files[0].name), pad = String(pdf.numPages).length;
					r.pages.forEach(function (idx, k) {
						chain = chain.then(function () {
							return U.renderPage(pdf, idx + 1, scale).then(function (cv) {
								var num = String(idx + 1); while (num.length < pad) { num = '0' + num; }
								var fname = name + '-page-' + num + '.' + (preset === 'tiff' ? 'tif' : preset);
								var p;
								if (preset === 'jpg') { p = U.toBlob(cv, 'image/jpeg', parseFloat(qual.value)); }
								else if (preset === 'png') { p = U.toBlob(cv, 'image/png'); }
								else if (preset === 'bmp') { p = Promise.resolve(encodeBMP(cv)); }
								else if (preset === 'tiff') { p = Promise.resolve(encodeTIFF(cv)); }
								else if (mode.value === 'animated') {
									// keep small: scale every frame to the first frame size
									if (frames.length) { var f0 = frames[0], c2 = document.createElement('canvas'); c2.width = f0.width; c2.height = f0.height; var cx = c2.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, c2.width, c2.height); var s = Math.min(c2.width / cv.width, c2.height / cv.height); cx.drawImage(cv, (c2.width - cv.width * s) / 2, (c2.height - cv.height * s) / 2, cv.width * s, cv.height * s); cv = c2; }
									frames.push(cv); p = Promise.resolve(null);
								} else { p = Promise.resolve(gifBytes([cv], 0)); }
								return p.then(function (blob) {
									if (blob) { outs.push({ name: fname, blob: blob }); }
									ctx.progress((k + 1) / r.pages.length, 'Converting page ' + (k + 1) + ' of ' + r.pages.length);
									return U.tick();
								});
							});
						});
					});
					return chain.then(function () {
						if (preset === 'gif' && mode.value === 'animated') { return [{ name: name + '.gif', blob: gifBytes(frames, 100) }]; }
						if (outs.length > 1) { return U.zip(outs).then(function (z) { return [{ name: name + '-' + preset + '-images.zip', blob: z }]; }); }
						return outs;
					});
				});
			}
		};
	};

	/* ---------------------------------------------------------- PDF -> PPT */
	E.pdf_to_ppt = function () {
		return {
			accept: ['.pdf'], multiple: false, dropTitle: 'Select PDF file', button: 'Convert to PowerPoint',
			run: function (files, o, ctx) {
				return U.need('pptx', 'pdfjs').then(function () { return U.openPdf(files[0]); }).then(function (pdf) {
					var pptx = new window.PptxGenJS(), chain = Promise.resolve(), total = pdf.numPages;
					var done = false;
					for (var n = 1; n <= total; n++) {
						(function (n) {
							chain = chain.then(function () { return pdf.getPage(n); }).then(function (pg) {
								var vp = pg.getViewport({ scale: 1 });
								if (!done) { pptx.defineLayout({ name: 'VPTPDF', width: 10, height: 10 * vp.height / vp.width }); pptx.layout = 'VPTPDF'; done = true; }
								return U.renderPage(pdf, n, 2).then(function (cv) {
									var slide = pptx.addSlide();
									slide.addImage({ data: cv.toDataURL('image/jpeg', 0.88), x: 0, y: 0, w: 10, h: 10 * vp.height / vp.width });
									cv.width = cv.height = 1;
									ctx.progress(n / total * 0.9, 'Creating slide ' + n + ' of ' + total);
									return U.tick();
								});
							});
						})(n);
					}
					return chain.then(function () { return pptx.write('blob'); });
				}).then(function (blob) {
					return { outputs: [{ name: U.baseName(files[0].name) + '.pptx', blob: blob }], note: 'Each PDF page becomes one slide (as a picture).' };
				});
			}
		};
	};
})();
