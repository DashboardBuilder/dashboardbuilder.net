/**
 * Dashboard Builder 8.4 - sprint 5 / IN-03: PowerPoint export
 *
 * Builds a .pptx in the browser (PptxGenJS, loaded from assets/js/pptxgen.bundle.js only when needed) from the
 * dashboard on the page: the builder canvas or the preview / share page (lib/view.php).
 *   - title slide (dashboard name, date, what-if scenario and date range in use)
 *   - KPI slide(s): every KPI card, as images, 4 per row
 *   - one slide per chart, in dashboard order: the chart as a sharp image + its Analyze Data report beside it
 *     (the saved report when Analyze Data is on, else a Vizora report made on the server from the chart's data);
 *     the full report always goes in the speaker notes as well
 *   - Key Insights slide, when the dashboard shows Key Insights
 * Colours follow the dashboard theme (page background, chart card background, the first chart colour as accent).
 * Right-to-left (Arabic) decks mirror the layout.
 *
 * window.DBPpt.export({ base, mode: 'builder'|'view', title, lang, rtl, labels: {...}, vizora: async (charts) => reports[] })
 */
(function () {
	'use strict';
	if (window.DBPpt) { return; }

	var W = 13.333, H = 7.5;   // 16:9 (LAYOUT_WIDE), inches

	function loadLib(base) {
		if (window.PptxGenJS) { return Promise.resolve(); }
		return new Promise(function (ok, fail) {
			var s = document.createElement('script');
			s.src = base + 'assets/js/pptxgen.bundle.js?v=3.12.0';
			s.onload = function () { ok(); };
			s.onerror = function () { fail(new Error('pptxgen')); };
			document.head.appendChild(s);
		});
	}

	/* "rgb(1, 2, 3)" / "#abc" / "#aabbcc" -> "AABBCC"; transparent or unknown -> null */
	function hex(c) {
		c = String(c || '').trim();
		var m = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s\/]+([\d.]+))?\s*\)$/i.exec(c);
		if (m) {
			if (m[4] !== undefined && parseFloat(m[4]) < 0.05) { return null; }
			return [m[1], m[2], m[3]].map(function (n) { return ('0' + (+n).toString(16)).slice(-2); }).join('').toUpperCase();
		}
		m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c);
		if (m) { var h = m[1]; if (h.length === 3) { h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2]; } return h.toUpperCase(); }
		return null;
	}
	function lum(h) {
		if (!h) { return 1; }
		var r = parseInt(h.substr(0, 2), 16) / 255, g = parseInt(h.substr(2, 2), 16) / 255, b = parseInt(h.substr(4, 2), 16) / 255;
		return 0.2126 * r + 0.7152 * g + 0.0722 * b;
	}
	function firstBg(el) {   // the first non-transparent background going up from el
		for (var e = el; e && e.nodeType === 1; e = e.parentElement) {
			var c = hex(getComputedStyle(e).backgroundColor);
			if (c) { return c; }
		}
		return 'FFFFFF';
	}

	/* the Analyze Data HTML (h3 headings, ul/li, p) -> blocks [{h: 'Observations'}, {li: '...'}, {p: '...'}] */
	function blocks(html) {
		var out = [];
		if (!html) { return out; }
		var doc = new DOMParser().parseFromString('<div>' + html + '</div>', 'text/html');
		var walk = function (node) {
			Array.prototype.forEach.call(node.children, function (e) {
				var tag = e.tagName.toLowerCase(), t = (e.textContent || '').replace(/\s+/g, ' ').trim();
				if (/^h[1-6]$/.test(tag)) { if (t) { out.push({ h: t }); } }
				else if (tag === 'li') { if (t) { out.push({ li: t }); } }
				else if (tag === 'ul' || tag === 'ol' || tag === 'div' || tag === 'section') { walk(e); }
				else if (t) { out.push({ p: t }); }
			});
		};
		walk(doc.body.firstElementChild);
		if (!out.length) {
			var t = (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
			if (t) { out.push({ p: t }); }
		}
		return out;
	}
	function blocksText(b) {
		return b.map(function (x) { return x.h ? '\n' + x.h.toUpperCase() : (x.li ? '- ' + x.li : x.p); }).join('\n').trim();
	}

	/* the charts of the page, in reading order */
	function collect(mode, rtl) {
		var items = [];
		var cells = mode === 'builder'
			? Array.prototype.slice.call(document.querySelectorAll('#details .x-panel'))
			: Array.prototype.slice.call(document.querySelectorAll('#npl-query-data .view-cell'));
		cells.forEach(function (cell) {
			var gd = cell.querySelector('.js-plotly-plot');
			var table = gd ? null : cell.querySelector('table');
			if ((!gd || !gd.data || !gd._fullLayout) && !table) { return; }
			var r = cell.getBoundingClientRect();
			var colM = gd && /^col(\d+)$/.exec(gd.id || '');
			var col = colM ? colM[1] : (cell.getAttribute('data-i') || '');
			var tEl = cell.querySelector(mode === 'builder' ? '.x-panel-title' : '.view-card-title');
			var meta = (window.dbPptMeta || {})[col] || {};
			var title = (tEl && tEl.textContent.trim()) || (gd && gd.layout && gd.layout.title && (gd.layout.title.text || gd.layout.title)) || '';
			var body = cell.querySelector('.card-body') || cell;
			var gr = gd ? gd.getBoundingClientRect() : (table ? table.getBoundingClientRect() : r);
			items.push({ gd: gd, table: table, col: col, meta: meta, title: String(title || ''), top: Math.round(r.top / 20), left: r.left, box: { x: r.left, y: r.top, w: r.width, h: r.height }, gbox: { x: gr.left, y: gr.top, w: gr.width, h: gr.height },
				kpi: meta.type === 'kpichart', card: firstBg(body), titleColor: tEl ? hex(getComputedStyle(tEl).color) : null });
		});
		items.sort(function (a, b) { return a.top - b.top || (rtl ? b.left - a.left : a.left - b.left); });
		return items;
	}

	/* the numbers a Vizora report is made from: trace 1 of the chart as drawn now (filters, drill-down and what-if included) */
	function chartData(it) {
		var t = it.gd && it.gd.data && it.gd.data[0];
		if (!t || it.kpi) { return null; }
		var hz = t.orientation === 'h';
		var lab = hz ? t.y : t.x, val = hz ? t.x : t.y;
		if (t.type === 'pie') { lab = t.labels; val = t.values; }
		if (t.type === 'heatmap' && t.z && t.x) {   // a heatmap: the total of each column
			lab = t.x; val = t.x.map(function (_, ci) { return t.z.reduce(function (n, row) { var v = +(row && row[ci]); return n + (isFinite(v) ? v : 0); }, 0); });
		}
		if (!lab || !val || !lab.length) { return null; }
		var x = [], y = [];
		for (var i = 0; i < Math.min(lab.length, 500); i++) { x.push(String(lab[i])); y.push(val[i] == null ? '' : String(val[i])); }
		return { x: x, y: y, xn: String(it.meta.xn || 'X'), yn: String(it.meta.yn || 'Y') };
	}

	/* the chart drawn again at the size of its box on the slide (100 px per inch, 2x for sharpness), so it fills the box */
	function image(gd, wIn, hIn) {
		var w = Math.max(300, Math.round(wIn * 100)), h = Math.max(200, Math.round(hIn * 100));
		var P = (window.DashboardBuilder && window.DashboardBuilder.toImage) ? window.DashboardBuilder : window.Plotly;
		return P.toImage(gd, { format: 'png', width: w, height: h, scale: 2 }).then(function (u) { return { data: u, w: w, h: h }; });
	}
	/* fit an image of w x h px into a box, centred */
	function fit(w, h, bx, by, bw, bh) {
		var r = Math.min(bw / w, bh / h);
		var iw = w * r, ih = h * r;
		return { x: bx + (bw - iw) / 2, y: by + (bh - ih) / 2, w: iw, h: ih };
	}

	/* the Analyze Data blocks as text runs that fit a box: shrink from 12pt to 8pt, then cut with an ellipsis (the notes keep it all) */
	function textRuns(b, boxW, boxH, accent, ink, rtl) {
		var size = 12, runs, cut = false;
		var measure = function (list, sz) {
			var perLine = Math.max(10, Math.floor((boxW * 72) / (sz * 0.47)));
			var lines = 0;
			list.forEach(function (x) { var t = x.h || x.li || x.p; lines += Math.ceil((t.length + (x.li ? 2 : 0)) / perLine) + (x.h ? 0.4 : 0.15); });
			return lines * sz * 1.2 / 72;
		};
		while (size > 8 && measure(b, size) > boxH) { size -= 0.5; }
		var list = b;
		if (measure(b, size) > boxH) {   // still too long at 8pt: keep what fits
			cut = true;
			list = [];
			for (var i = 0; i < b.length; i++) { list.push(b[i]); if (measure(list, size) > boxH * 0.95) { list.pop(); break; } }
		}
		runs = [];
		list.forEach(function (x, i) {
			var last = i === list.length - 1;
			if (x.h) { runs.push({ text: x.h, options: { bold: true, color: accent, fontSize: size + 1, breakLine: true, paraSpaceBefore: i ? 6 : 0, rtlMode: rtl, align: rtl ? 'right' : 'left' } }); }
			else if (x.li) { runs.push({ text: x.li, options: { bullet: rtl ? { rtl: true } : true, color: ink, fontSize: size, breakLine: !last, rtlMode: rtl, align: rtl ? 'right' : 'left' } }); }
			else { runs.push({ text: x.p, options: { color: ink, fontSize: size, breakLine: !last, rtlMode: rtl, align: rtl ? 'right' : 'left' } }); }
		});
		if (cut) { runs.push({ text: '…', options: { color: ink, fontSize: size, rtlMode: rtl } }); }
		runs.cut = cut;
		return runs;
	}

	/* what the dashboard is showing: moved what-if sliders and the date range */
	function context(L) {
		var out = [], sc = [], seen = {};
		Array.prototype.forEach.call(document.querySelectorAll('#db-scn input[type=range], .x-scn input[type=range]'), function (inp) {
			var v = +inp.value;
			if (!v) { return; }
			var row = inp.closest('[class]');
			var name = ((row ? row.innerText : '') || '').split('\n').map(function (x) { return x.trim(); }).filter(Boolean)[0] || '';
			if (seen[name]) { return; }
			seen[name] = 1;
			sc.push(name + ' ' + (v > 0 ? '+' : '') + v + '%');
		});
		if (sc.length) { out.push((L.scenario || 'What-if scenario') + ': ' + sc.join(', ')); }
		var dr = new URLSearchParams(location.search).get('dr');
		var di = document.getElementById('datetimerange-input1');
		var dv = (di && di.value) || (dr ? dr.replace('_', ' - ') : '');
		if (dv) { out.push((L.dates || 'Dates') + ': ' + dv); }
		return out;
	}

	/* PptxGenJS 3.12 packages a few parts that PowerPoint (not LibreOffice) reports as "unreadable content" (PptxGenJS issue #1449):
	   Content_Types overrides for slide masters that do not exist (one per slide), unused file-type registrations, a notes master
	   whose placeholders and theme link PowerPoint rejects, and empty charts / embeddings folders. The deck is cleaned here before
	   it is saved. Speaker notes go with the notes master; a report too long for its slide gets a slide of its own instead. */
	async function cleanPackage(pptx) {
		var zip = await window.JSZip.loadAsync(await pptx.write({ outputType: 'arraybuffer' }));
		Object.keys(zip.files).forEach(function (f) { if (/^ppt\/(notesMasters|notesSlides|charts|embeddings)(\/|$)/.test(f)) { zip.remove(f); } });
		var has = function (p) { return !!zip.files[p] && !zip.files[p].dir; };
		var used = { xml: 1, rels: 1 };
		Object.keys(zip.files).forEach(function (f) { var m = /\.([a-z0-9]+)$/i.exec(f); if (m && !zip.files[f].dir) { used[m[1].toLowerCase()] = 1; } });
		var edit = async function (path, fn) { var f = zip.file(path); if (f) { zip.file(path, fn(await f.async('string'))); } };
		await edit('[Content_Types].xml', function (x) {
			return x.replace(/<Override\s+PartName="\/([^"]+)"[^>]*\/>/g, function (m, p) { return has(p) ? m : ''; })
				.replace(/<Default\s+Extension="([^"]+)"[^>]*\/>/g, function (m, e) { return used[e.toLowerCase()] ? m : ''; });
		});
		await edit('ppt/presentation.xml', function (x) { return x.replace(/<p:notesMasterIdLst>[\s\S]*?<\/p:notesMasterIdLst>/, ''); });
		var dropRel = function (type) { return function (x) { return x.replace(new RegExp('<Relationship\\b[^>]*Type="[^"]*/' + type + '"[^>]*/>', 'g'), ''); }; };
		await edit('ppt/_rels/presentation.xml.rels', dropRel('notesMaster'));
		var rels = Object.keys(zip.files).filter(function (f) { return /^ppt\/slides\/_rels\/slide\d+\.xml\.rels$/.test(f); });
		for (var i = 0; i < rels.length; i++) { await edit(rels[i], dropRel('notesSlide')); }
		await edit('docProps/app.xml', function (x) { return x.replace(/<Notes>\d+<\/Notes>/, '<Notes>0</Notes>'); });
		return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', compression: 'DEFLATE' });
	}

	function safeName(s) {
		return (String(s || 'dashboard').replace(/[^\w\- ]+/g, '').trim() || 'dashboard').slice(0, 80);
	}

	async function exportDeck(o) {
		var rtl = !!o.rtl, L = o.labels || {};
		await loadLib(o.base);
		var items = collect(o.mode, rtl);
		if (!items.length) { throw new Error(L.empty || 'No charts'); }

		/* theme */
		var pageBg = o.mode === 'builder' ? firstBg(document.querySelector('#details') || document.body) : firstBg(document.querySelector('.view-canvas') || document.body);
		var cardBg = items[0].card || 'FFFFFF';
		var ink = lum(cardBg) > 0.5 ? '1F2937' : 'F3F4F6';
		var inkSoft = lum(cardBg) > 0.5 ? '6B7280' : 'C7CCD4';
		var pageInk = lum(pageBg) > 0.5 ? '111827' : 'F9FAFB';
		var accent = null;
		items.some(function (it) {
			var t = it.gd && it.gd.data && it.gd.data[0];
			var c = t && ((t.marker && typeof t.marker.color === 'string' && t.marker.color) || (t.line && t.line.color));
			accent = hex(c);
			return !!accent;
		});
		if (!accent) { accent = hex(getComputedStyle(document.documentElement).getPropertyValue('--primary')) || '3525CD'; }

		/* Analyze Data: the saved report when it is switched on, else Vizora from the chart data */
		var reports = items.map(function (it) { return (it.meta.csv === 'true' && it.meta.llm) ? it.meta.llm : ''; });
		var ask = [], askIdx = [];
		items.forEach(function (it, i) { if (!reports[i] && !it.kpi) { var d = chartData(it); if (d) { ask.push(d); askIdx.push(i); } } });
		if (ask.length && o.vizora) {
			try {
				var got = await o.vizora(ask);
				(got || []).forEach(function (r, k) { if (r) { reports[askIdx[k]] = r; } });
			} catch (e) { /* the deck is still made, without those reports */ }
		}

		var pptx = new window.PptxGenJS();
		pptx.layout = 'LAYOUT_WIDE';
		if (rtl) { pptx.rtlMode = true; }
		pptx.title = o.title || 'Dashboard';
		pptx.company = 'Dashboard Builder';
		var font = rtl ? 'Arial' : 'Calibri';
		var al = rtl ? 'right' : 'left';

		/* the slide background is a full-size rectangle: PptxGenJS 3.12 writes slide.background as <p:bgPr> without the
		   <a:effectLst/> that PowerPoint requires, and PowerPoint then reports "unreadable content" and offers a repair */
		var paintBg = function (sl) { sl.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: W, h: H, fill: { color: pageBg }, line: { color: pageBg, width: 0 } }); };

		/* 1) title slide */
		var s = pptx.addSlide();
		paintBg(s);
		s.addShape(pptx.ShapeType.rect, { x: rtl ? W - 0.35 : 0, y: 0, w: 0.35, h: H, fill: { color: accent }, line: { color: accent } });
		s.addText(o.title || 'Dashboard', { x: 0.9, y: 2.3, w: W - 1.8, h: 1.3, fontFace: font, fontSize: 40, bold: true, color: pageInk, align: al, rtlMode: rtl, fit: 'shrink' });
		var day; try { day = new Date().toLocaleDateString(o.lang || undefined, { year: 'numeric', month: 'long', day: 'numeric' }); } catch (e) { day = new Date().toDateString(); }
		var sub = [day];
		(o.context || context(L)).forEach(function (c) { sub.push(c); });
		s.addText(sub.join('\n'), { x: 0.9, y: 3.7, w: W - 1.8, h: 1.6, fontFace: font, fontSize: 16, color: lum(pageBg) > 0.5 ? '4B5563' : 'D1D5DB', align: al, valign: 'top', rtlMode: rtl });

		/* 2) the whole dashboard on one slide: every card where it sits on the page, each chart as drawn now */
		var all = items.filter(function (it) { return it.box && it.box.w > 0 && it.box.h > 0; });
		var insEl = document.getElementById('db-insights-panel');
		var insBox = (insEl && insEl.offsetParent !== null) ? insEl.getBoundingClientRect() : null;
		if (all.length) {
			var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
			var grow = function (b) { minX = Math.min(minX, b.x); minY = Math.min(minY, b.y); maxX = Math.max(maxX, b.x + b.w); maxY = Math.max(maxY, b.y + b.h); };
			all.forEach(function (it) { grow(it.box); });
			if (insBox && insBox.width > 0) { grow({ x: insBox.left, y: insBox.top, w: insBox.width, h: insBox.height }); }
			var m = 0.25, k = Math.min((W - 2 * m) / (maxX - minX), (H - 2 * m) / (maxY - minY));   // inches per pixel
			var ox = m + ((W - 2 * m) - (maxX - minX) * k) / 2, oy = m + ((H - 2 * m) - (maxY - minY) * k) / 2;
			var px = function (x) { return ox + (x - minX) * k; }, py = function (y) { return oy + (y - minY) * k; };
			var os = pptx.addSlide();
			paintBg(os);
			for (var a = 0; a < all.length; a++) {
				var c0 = all[a];
				os.addShape(pptx.ShapeType.roundRect, { x: px(c0.box.x), y: py(c0.box.y), w: c0.box.w * k, h: c0.box.h * k, fill: { color: c0.card || cardBg }, line: { color: c0.card || cardBg }, rectRadius: 0.04 });
				if (c0.title) {
					os.addText(c0.title, { x: px(c0.box.x) + 0.05, y: py(c0.box.y) + 0.02, w: Math.max(0.3, c0.box.w * k - 0.1), h: 0.25, fontFace: font, fontSize: Math.max(6, Math.min(10, 120 * k)), bold: true, color: c0.titleColor || inkSoft, align: al, rtlMode: rtl, fit: 'shrink' });
				}
				if (c0.gd && c0.gbox.w > 0) {
					var fl = c0.gd._fullLayout || {};
					var gw = Math.round(fl.width || c0.gbox.w), gh = Math.round(fl.height || c0.gbox.h);
					var P = (window.DashboardBuilder && window.DashboardBuilder.toImage) ? window.DashboardBuilder : window.Plotly;
					var od = await P.toImage(c0.gd, { format: 'png', width: gw, height: gh, scale: 2 });
					var top0 = Math.max(py(c0.gbox.y), py(c0.box.y) + (c0.title ? 0.25 : 0));
					var ofit = fit(gw, gh, px(c0.gbox.x), top0, c0.gbox.w * k, Math.max(0.2, py(c0.box.y) + c0.box.h * k - top0 - 0.03));
					os.addImage({ data: od, x: ofit.x, y: ofit.y, w: ofit.w, h: ofit.h });
				}
			}
			if (insBox && insBox.width > 0) {
				var insTxt = Array.prototype.slice.call(insEl.querySelectorAll('.db-ins-item')).map(function (e) { return (e.textContent || '').replace(/\s+/g, ' ').trim(); }).filter(Boolean);
				os.addShape(pptx.ShapeType.roundRect, { x: px(insBox.left), y: py(insBox.top), w: insBox.width * k, h: insBox.height * k, fill: { color: hex(getComputedStyle(insEl).backgroundColor) || cardBg }, line: { color: 'D1D5DB', width: 0.5 }, rectRadius: 0.04 });
				os.addText([{ text: L.insights || 'Key Insights', options: { bold: true, breakLine: true } }].concat(insTxt.slice(0, 6).map(function (t, i, arr) { return { text: t, options: { bullet: { indent: 10 }, breakLine: i < arr.length - 1 } }; })),
					{ x: px(insBox.left) + 0.08, y: py(insBox.top) + 0.04, w: insBox.width * k - 0.16, h: insBox.height * k - 0.08, fontFace: font, fontSize: 8, color: ink, valign: 'top', align: al, rtlMode: rtl, fit: 'shrink' });
			}
		}

		/* 3) KPI cards, 4 per row, 2 rows per slide */
		var kpis = items.filter(function (it) { return it.kpi && it.gd; });
		for (var k = 0; k < kpis.length; k += 8) {
			var ks = pptx.addSlide();
			paintBg(ks);
			ks.addText(L.kpis || 'Key figures', { x: 0.5, y: 0.3, w: W - 1, h: 0.6, fontFace: font, fontSize: 24, bold: true, color: pageInk, align: al, rtlMode: rtl });
			var group = kpis.slice(k, k + 8);
			var cw = (W - 1 - 3 * 0.25) / 4, ch = (H - 1.4 - 0.3) / 2;
			for (var j = 0; j < group.length; j++) {
				var row = Math.floor(j / 4), cpos = j % 4;
				var cx = rtl ? W - 0.5 - (cpos + 1) * cw - cpos * 0.25 : 0.5 + cpos * (cw + 0.25), cy = 1.2 + row * (ch + 0.3);
				ks.addShape(pptx.ShapeType.roundRect, { x: cx, y: cy, w: cw, h: ch, fill: { color: group[j].card || cardBg }, line: { color: group[j].card || cardBg }, rectRadius: 0.08 });
				var im = await image(group[j].gd, cw - 0.2, ch - 0.2);
				var f = fit(im.w, im.h, cx + 0.1, cy + 0.1, cw - 0.2, ch - 0.2);
				ks.addImage({ data: im.data, x: f.x, y: f.y, w: f.w, h: f.h });
			}
		}

		/* 4) one slide per chart */
		var charts = items.filter(function (it) { return !it.kpi; });
		for (var c = 0; c < charts.length; c++) {
			var it = charts[c];
			var i0 = items.indexOf(it);
			var b = blocks(reports[i0]);
			var cs = pptx.addSlide();
			paintBg(cs);
			cs.addText(it.title || ((L.chart || 'Chart') + ' ' + (c + 1)), { x: 0.5, y: 0.3, w: W - 1, h: 0.6, fontFace: font, fontSize: 24, bold: true, color: pageInk, align: al, rtlMode: rtl, fit: 'shrink' });
			var hasText = b.length > 0;
			var chars = b.reduce(function (n, x) { return n + (x.h || x.li || x.p).length; }, 0);
			var imgW = hasText ? (chars > 1100 ? 6.9 : 8.1) : W - 1, panelX = 0.5, imgX = rtl ? (hasText ? W - 0.5 - imgW : 0.5) : 0.5;
			cs.addShape(pptx.ShapeType.roundRect, { x: imgX, y: 1.1, w: imgW, h: H - 1.6, fill: { color: it.card || cardBg }, line: { color: it.card || cardBg }, rectRadius: 0.08 });
			if (it.gd) {
				var ci = await image(it.gd, imgW - 0.3, H - 1.9);
				var cf = fit(ci.w, ci.h, imgX + 0.15, 1.25, imgW - 0.3, H - 1.9);
				cs.addImage({ data: ci.data, x: cf.x, y: cf.y, w: cf.w, h: cf.h });
			} else if (it.table) {   // an HTML table chart: its first rows as a real PowerPoint table
				var rows = [];
				Array.prototype.slice.call(it.table.rows, 0, 16).forEach(function (tr, ri) {
					rows.push(Array.prototype.slice.call(tr.cells, 0, 8).map(function (td) { return { text: (td.textContent || '').trim(), options: { bold: ri === 0, fontSize: 10, color: ink } }; }));
				});
				if (rows.length) { cs.addTable(rows, { x: imgX + 0.15, y: 1.25, w: imgW - 0.3, fontFace: font, border: { type: 'solid', pt: 0.5, color: 'D1D5DB' }, autoPage: false }); }
			}
			if (hasText) {
				var ph = H - 1.6, pw = W - 1 - imgW - 0.25;
				if (!rtl) { panelX = 0.5 + imgW + 0.25; }
				cs.addShape(pptx.ShapeType.roundRect, { x: panelX, y: 1.1, w: pw, h: ph, fill: { color: it.card || cardBg }, line: { color: accent, width: 1 }, rectRadius: 0.08 });
				cs.addText(L.analyze || 'Analyze Data', { x: panelX + 0.2, y: 1.2, w: pw - 0.4, h: 0.45, fontFace: font, fontSize: 14, bold: true, color: accent, align: al, rtlMode: rtl });
				var tr0 = textRuns(b, pw - 0.4, ph - 0.75, accent, ink, rtl);
				cs.addText(tr0, { x: panelX + 0.2, y: 1.7, w: pw - 0.4, h: ph - 0.75, fontFace: font, valign: 'top', align: al, rtlMode: rtl, paraSpaceAfter: 2 });
				if (tr0.cut) {   // the report did not fit beside the chart: the whole report on the next slide
					var xs = pptx.addSlide();
					paintBg(xs);
					xs.addText((it.title ? it.title + ' - ' : '') + (L.analyze || 'Analyze Data'), { x: 0.5, y: 0.3, w: W - 1, h: 0.6, fontFace: font, fontSize: 24, bold: true, color: pageInk, align: al, rtlMode: rtl, fit: 'shrink' });
					xs.addShape(pptx.ShapeType.roundRect, { x: 0.5, y: 1.1, w: W - 1, h: H - 1.6, fill: { color: it.card || cardBg }, line: { color: accent, width: 1 }, rectRadius: 0.08 });
					xs.addText(textRuns(b, W - 1.4, H - 1.9, accent, ink, rtl), { x: 0.7, y: 1.25, w: W - 1.4, h: H - 1.9, fontFace: font, valign: 'top', align: al, rtlMode: rtl, paraSpaceAfter: 2 });
				}
			}
		}

		/* 5) Key Insights */
		var ins = Array.prototype.slice.call(document.querySelectorAll('#db-insights-panel .db-ins-item')).map(function (e) { return (e.textContent || '').replace(/\s+/g, ' ').trim(); }).filter(Boolean);
		var insPanel = document.getElementById('db-insights-panel');
		if (ins.length && insPanel && insPanel.offsetParent !== null) {
			var is = pptx.addSlide();
			paintBg(is);
			is.addShape(pptx.ShapeType.rect, { x: rtl ? W - 0.35 : 0, y: 0, w: 0.35, h: H, fill: { color: accent }, line: { color: accent } });
			is.addText(L.insights || 'Key Insights', { x: 0.9, y: 0.4, w: W - 1.8, h: 0.7, fontFace: font, fontSize: 28, bold: true, color: pageInk, align: al, rtlMode: rtl });
			is.addText(ins.slice(0, 12).map(function (t, i, a) { return { text: t, options: { bullet: rtl ? { rtl: true } : true, breakLine: i < a.length - 1, rtlMode: rtl } }; }),
				{ x: 0.9, y: 1.3, w: W - 1.8, h: H - 1.9, fontFace: font, fontSize: 18, color: pageInk, valign: 'top', align: al, paraSpaceAfter: 8, fit: 'shrink' });
		}

		var blob = await cleanPackage(pptx);
		var fname = safeName(o.title) + '.pptx';
		if (typeof window.DBPptTestSink === 'function') { await window.DBPptTestSink(blob, fname); }
		else {
			var a = document.createElement('a');
			a.href = URL.createObjectURL(blob);
			a.download = fname;
			document.body.appendChild(a);
			a.click();
			setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
		}
		return { slides: pptx.slides ? pptx.slides.length : 0 };
	}

	window.DBPpt = { export: exportDeck, _collect: collect, _blocks: blocks };
})();
