/* Dashboard Builder 8.0 – single-page app (hash routing)
 *
 * Screens:  #/            dashboard canvas (builder)
 *           #/chart/<n>   chart settings of panel n
 *           #/data/<n>    data source of panel n
 *           #/theme       theme
 *           #/preview     view the saved dashboard
 *           #/auto        Auto Visualize (AI dashboard generator)
 * Server:   api/<action>  (lib/api.php)
 *
 * @author Diginix Technologies www.diginixtech.com
 * @copyright (C) 2016-2026 Dashboardbuilder.net
 * @version 8.0
 */
(() => {
	'use strict';

	const BASE = window.DB80_BASE || './';

	/* chart scripts resize their plots on window resize; skip plots that are no longer on the page */
	if (window.DashboardBuilder && DashboardBuilder.relayout && !DashboardBuilder.__db80) {
		const relayout0 = DashboardBuilder.relayout;
		DashboardBuilder.relayout = function (gd, ...rest) {
			const el = typeof gd === 'string' ? document.getElementById(gd) : gd;
			if (!el || !el._fullLayout) return Promise.resolve(el);
			return relayout0.call(this, gd, ...rest);
		};
		DashboardBuilder.__db80 = true;
	}
	const ICONS = window.DB80_ICONS || {};

	// ------------------------------------------------------------ helpers
	const $ = (s, el = document) => el.querySelector(s);
	const $$ = (s, el = document) => [...el.querySelectorAll(s)];
	const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
	const store = {
		get: (k) => { try { return localStorage.getItem('db80-' + k); } catch (e) { return null; } },
		set: (k, v) => { try { localStorage.setItem('db80-' + k, v); } catch (e) {} },
	};
	const S = {
		boot: null, T: {}, csrf: '', state: {}, canvas: null, sel: 0, colSize: 0,
		route: '', routeParam: null, filterOpen: false, edition: '', busy: 0,
	};
	const h = (html) => { const t = document.createElement('template'); t.innerHTML = String(html).trim(); return t.content.firstElementChild; };
	const debounce = (fn, ms) => { let tm; return (...a) => { clearTimeout(tm); tm = setTimeout(() => fn(...a), ms); }; };
	const strip = (s) => String(s ?? '').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim();

	/* language strings (7.x language files + 8.0 additions). Some 7.x strings contain HTML. */
	const t = (k, fb) => (S.T && S.T[k] != null ? S.T[k] : (fb != null ? fb : k));
	const tx = (k, fb) => esc(strip(t(k, fb)));
	const tc = (k, fb) => strip(t(k, fb)).replace(/:\s*$/, '');

	const ic = (n, cls = '') => {
		const p = ICONS[n] || ICONS.help_center || '';
		return `<svg class="i ${cls}" viewBox="0 -960 960 960" aria-hidden="true"><path d="${p}"/></svg>`;
	};
	const fa = (cls, style = '') => `<i class="${cls}" aria-hidden="true"${style ? ` style="${style}"` : ''}></i>`;

	// ---------------------------------------------------------------- API
	async function api(action, { method = 'GET', body, query, retry = true } = {}) {
		let url = BASE + 'api/' + action;
		if (query) {
			const qs = new URLSearchParams();
			Object.entries(query).forEach(([k, v]) => { if (v !== undefined && v !== null) qs.append(k, v); });
			url += '?' + qs.toString();
		}
		const opts = { method, credentials: 'same-origin', headers: { 'X-CSRF-Token': S.csrf, Accept: 'application/json' } };
		if (body !== undefined) {
			opts.method = 'POST';
			opts.body = body instanceof FormData ? body : toForm(body);
		}
		let res;
		try {
			res = await fetch(url, opts);
		} catch (e) {
			throw new Error(t('NOTCONNECTED', 'Network error'));
		}
		let data = null;
		const text = await res.text();
		try { data = JSON.parse(text); } catch (e) {
			const m = text.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
			throw new Error(m.slice(0, 300) || ('HTTP ' + res.status));
		}
		if (data && data.csrf && data.csrfToken && retry) {
			S.csrf = data.csrfToken;
			return api(action, { method, body, query, retry: false });
		}
		if (res.status === 401 && data && data.login) {
			/* cloud edition: members sign in on the cloud site */
			if (data.redirect) { location.href = data.redirect; throw Object.assign(new Error(data.error || 'Login'), { silent: true }); }
			if (data.blocked) S.loginNote = data.error;
			showLogin();
			throw Object.assign(new Error(data.error || 'Login'), { silent: true });
		}
		if (!res.ok && data && data.ok === false && !data.noFile) {
			throw Object.assign(new Error(data.error || ('HTTP ' + res.status)), { data });
		}
		return data;
	}

	/* {a:1, b:[1,2], c:{0:[..]}} -> FormData with PHP style names */
	function toForm(obj) {
		const fd = new FormData();
		const add = (key, v) => {
			if (v === undefined || v === null) return;
			if (Array.isArray(v)) { v.forEach((x) => add(key + '[]', x)); return; }
			if (typeof v === 'object' && !(v instanceof Blob)) { Object.entries(v).forEach(([k, x]) => add(key + '[' + k + ']', x)); return; }
			if (typeof v === 'boolean') v = v ? 'true' : 'false';
			fd.append(key, v);
		};
		Object.entries(obj || {}).forEach(([k, v]) => add(k, v));
		return fd;
	}

	// ----------------------------------------------------------------- UI
	function toast(msg, type = 'ok') {
		let host = $('.x-toasts');
		if (!host) { host = h('<div class="x-toasts" role="status" aria-live="polite"></div>'); document.body.append(host); }
		const el = h(`<div class="x-toast ${type}">${ic(type === 'ok' ? 'check_circle' : 'error')}<span>${esc(msg)}</span></div>`);
		host.append(el);
		setTimeout(() => { el.style.transition = 'opacity .3s'; el.style.opacity = '0'; setTimeout(() => el.remove(), 320); }, type === 'ok' ? 2600 : 5200);
	}

	function errToast(e) {
		if (e && e.silent) return;
		toast((e && e.message) || String(e), 'bad');
	}

	function busy(on, label) {
		let el = $('#x-busy');
		if (on) {
			S.busy++;
			if (!el) {
				el = h(`<div id="x-busy" class="x-modal-wrap" style="background:rgba(11,28,48,.18);backdrop-filter:none;z-index:1250"><div class="x-card" style="padding:16px 20px;display:flex;gap:12px;align-items:center"><div class="x-spinner sm"></div><span class="x-busy-text"></span></div></div>`);
				document.body.append(el);
			}
			$('.x-busy-text', el).textContent = label || '…';
		} else {
			S.busy = Math.max(0, S.busy - 1);
			if (!S.busy && el) el.remove();
		}
	}

	function setBtnBusy(btn, on) {
		if (!btn) return;
		if (on) {
			btn.dataset.html = btn.innerHTML;
			btn.disabled = true;
			btn.innerHTML = '<span class="x-spinner sm"></span>' + btn.innerHTML;
		} else if (btn.dataset.html != null) {
			btn.disabled = false;
			btn.innerHTML = btn.dataset.html;
			delete btn.dataset.html;
		}
	}

	/* modal({title, icon, body, foot, size, onClose, closeable}) */
	function modal(o) {
		const wrap = h(`<div class="x-modal-wrap" role="dialog" aria-modal="true"><div class="x-modal ${o.size || ''}">
			<div class="x-modal-head"><h2>${o.icon ? `<span class="x-modal-icon">${o.icon}</span>` : ''}<span>${o.title || ''}</span></h2>
			${o.closeable === false ? '' : `<button type="button" class="x-btn x-btn-ghost x-icon-only x-close" aria-label="${tx('CLOSE')}">${ic('close')}</button>`}</div>
			<div class="x-modal-body"></div>${o.foot !== false ? '<div class="x-modal-foot"></div>' : ''}</div></div>`);
		const body = $('.x-modal-body', wrap);
		if (typeof o.body === 'string') body.innerHTML = o.body; else if (o.body) body.append(o.body);
		const foot = $('.x-modal-foot', wrap);
		if (foot) { if (typeof o.foot === 'string') foot.innerHTML = o.foot; else if (o.foot) foot.append(o.foot); }
		let closed = false;
		const close = (v) => {
			if (closed) return;
			closed = true;
			wrap.remove();
			document.removeEventListener('keydown', onKey);
			if (!$('.x-modal-wrap:not(#x-busy)')) document.body.classList.remove('x-lock');
			o.onClose && o.onClose(v);
		};
		const onKey = (e) => { if (e.key === 'Escape' && o.closeable !== false && wrap === $$('.x-modal-wrap:not(#x-busy)').pop()) close(); };
		document.addEventListener('keydown', onKey);
		wrap.addEventListener('mousedown', (e) => { if (e.target === wrap && o.closeable !== false && o.backdrop !== false) close(); });
		$$('.x-close, [data-close]', wrap).forEach((b) => b.addEventListener('click', () => close()));
		document.body.append(wrap);
		document.body.classList.add('x-lock');
		const f = $('[autofocus]', wrap) || $('input:not([type=hidden]):not([readonly]), select, textarea', body);
		if (f) setTimeout(() => f.focus(), 30);
		return { el: wrap, body, foot, close };
	}

	function confirmBox(text, { title, ok, danger, icon } = {}) {
		return new Promise((resolve) => {
			const m = modal({
				size: 'sm', title: title || tx('EDIT'), icon: icon || ic(danger ? 'warning' : 'help'),
				body: `<p style="margin:0;color:var(--muted)">${text}</p>`,
				foot: `<button class="x-btn" data-close>${tx('CONFIRM_NO')}</button><button class="x-btn ${danger ? 'x-btn-danger' : 'x-btn-primary'}" data-ok>${ok || tx('CONFIRM_YES')}</button>`,
				onClose: (v) => resolve(v === true),
			});
			$('[data-ok]', m.el).addEventListener('click', () => m.close(true));
			$('[data-ok]', m.el).focus();
		});
	}

	function alertBox(html, { title, icon, type = 'danger', onClose } = {}) {
		const m = modal({
			size: 'sm', title: title || 'Dashboard Builder', icon: icon || ic(type === 'danger' ? 'error' : 'info'),
			body: `<div class="x-alert x-alert-${type}">${html}</div>`,
			foot: `<button class="x-btn x-btn-primary" data-close>${tx('OK')}</button>`,
			onClose,
		});
		return m;
	}

	/* dropdown menu; items: {label, icon, onClick, disabled, danger, sep, static, html, check, href, end} */
	let openMenu = null;
	function menu(anchor, items, { align = 'start', width } = {}) {
		closeMenu();
		const el = h('<div class="x-menu" role="menu"></div>');
		if (width) el.style.minWidth = width + 'px';
		items.filter(Boolean).forEach((it) => {
			if (it.sep) { el.append(h('<div class="x-menu-sep"></div>')); return; }
			if (it.title) { el.append(h(`<div class="x-menu-label x-label">${it.title}</div>`)); return; }
			if (it.node) { el.append(it.node); return; }
			const tag = it.href ? 'a' : 'button';
			const b = h(`<${tag} class="x-menu-item${it.disabled ? ' is-disabled' : ''}${it.danger ? ' danger' : ''}${it.static ? ' static' : ''}${it.blink ? ' blink' : ''}${it.check != null ? ' check' + (it.check ? ' on' : '') : ''}" role="menuitem"${it.href ? ` href="${esc(it.href)}" target="_blank" rel="noopener"` : ' type="button"'}>${it.icon || ''}<span class="x-grow">${it.html || esc(it.label)}</span>${it.end ? `<span class="x-menu-end">${it.end}</span>` : ''}</${tag}>`);
			if (it.onClick) b.addEventListener('click', (e) => { if (!it.keepOpen) closeMenu(); it.onClick(e); });
			else if (it.href) b.addEventListener('click', () => closeMenu());
			el.append(b);
		});
		document.body.append(el);
		const r = anchor.getBoundingClientRect();
		const rtl = document.documentElement.dir === 'rtl';
		let left = (align === 'end') !== rtl ? r.right - el.offsetWidth : r.left;
		left = Math.max(8, Math.min(left, window.innerWidth - el.offsetWidth - 8));
		let top = r.bottom + 6;
		if (top + el.offsetHeight > window.innerHeight - 8) top = Math.max(8, r.top - el.offsetHeight - 6);
		el.style.left = left + 'px';
		el.style.top = top + 'px';
		anchor.setAttribute('aria-expanded', 'true');
		openMenu = { el, anchor };
		setTimeout(() => document.addEventListener('mousedown', menuOutside), 0);
		return el;
	}
	function menuOutside(e) { if (openMenu && !openMenu.el.contains(e.target) && !openMenu.anchor.contains(e.target)) closeMenu(); }
	function closeMenu() {
		if (!openMenu) return;
		openMenu.anchor.setAttribute('aria-expanded', 'false');
		openMenu.el.remove();
		openMenu = null;
		document.removeEventListener('mousedown', menuOutside);
	}
	document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
	window.addEventListener('resize', () => closeMenu());

	function copyText(text) {
		const done = () => toast(tc('COPY') + ' ✓');
		if (navigator.clipboard && window.isSecureContext) {
			navigator.clipboard.writeText(text).then(done, () => fallback());
		} else fallback();
		function fallback() {
			const ta = h('<textarea style="position:fixed;opacity:0"></textarea>');
			ta.value = text;
			document.body.append(ta);
			ta.select();
			try { document.execCommand('copy'); done(); } catch (e) {}
			ta.remove();
		}
	}

	/* run the scripts inside a chart snippet (7.x charts are HTML + <script>) */
	function runHtml(el, html) {
		if (window.jQuery) { window.jQuery(el).html(html); return; }
		el.innerHTML = html;
		$$('script', el).forEach((old) => { const s = document.createElement('script'); s.text = old.textContent; old.replaceWith(s); });
	}

	function globalEval(code) {
		if (!code || !String(code).trim()) return;
		try {
			if (window.jQuery) window.jQuery.globalEval(code); else (0, eval)(code);
		} catch (e) { console.warn('[Dashboard Builder] script', e); }
	}

	const fmtDate = (ts) => { try { return new Date(ts * 1000).toLocaleString(); } catch (e) { return ''; } };
	const initials = (n) => (n || '?').split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

	// =============================================================== boot
	const LANGS = [
		['ar-sa', 'عربي'], ['zh-cn', '中文'], ['de-de', 'Deutsch'], ['en-us', 'English'], ['es-es', 'Español'],
		['fr-fr', 'Français'], ['it-it', 'Italiano'], ['ja-ja', '日本語'], ['pt-br', 'Português'], ['ru-ru', 'Русский'],
	];

	const isDark = () => document.documentElement.dataset.theme === 'dark';
	function applyTheme(mode) {
		if (mode === 'dark') document.documentElement.dataset.theme = 'dark';
		else delete document.documentElement.dataset.theme;
	}
	function toggleTheme() {
		const next = isDark() ? 'light' : 'dark';
		store.set('theme', next);
		applyTheme(next);
		paintShell();
	}

	async function boot() {
		let d;
		try {
			d = await api('boot');
		} catch (e) {
			$('#app').innerHTML = `<div class="view-message"><div class="x-alert x-alert-danger">${esc(e.message)}</div></div>`;
			return;
		}
		S.boot = d;
		S.T = d.text || {};
		S.csrf = d.csrf;
		S.state = d.state || {};
		S.edition = d.license ? d.license.edition : '';
		document.documentElement.lang = (d.language || 'en').slice(0, 2);
		document.documentElement.dir = d.dir || 'ltr';
		if (window.moment && S.T.MONTHS) {
			try {
				moment.locale('en', {
					months: S.T.MONTHS.split('_'), monthsShort: S.T.MONTHSSHORT.split('_'), monthsParseExact: true,
					weekdays: S.T.WEEKDAYS.split('_'), weekdaysShort: S.T.WEEKDAYSSHORT.split('_'), weekdaysMin: S.T.WEEKDAYSMIN.split('_'), weekdaysParseExact: true,
				});
			} catch (e) {}
		}
		if (!d.license.valid) {
			$('#app').innerHTML = `<div class="view-message"><div class="x-alert x-alert-danger">${ic('error')}<div><strong>Error! Invalid Product Key</strong></div></div></div>`;
			return;
		}
		if (d.takeatour) { showTour(true); return; }
		if (!d.loggedIn) { showLogin(); return; }
		mountShell();
		if (d.user && d.user.mustChange) setTimeout(showChangePass, 200);   // EN-02: a temporary password must be replaced first
		route();
		if (d.promo) setTimeout(() => showPromo(d.promo), 600);
	}

	// ============================================================== login
	function showLogin() {
		closeMenu();
		$$('.x-modal-wrap, .x-sheet').forEach((m) => m.remove());
		document.body.classList.remove('x-lock');
		S.canvas = null;
		const first = S.boot && S.boot.firstRun;
		const app = $('#app');
		app.innerHTML = `<div class="x-auth">
			<div class="x-auth-art">
				<div style="display:flex;align-items:center;gap:10px"><img src="${BASE}assets/img/dashboardbuilder_logo_white.png" alt="" style="height:80px;border-radius:8px;padding:3px"></div>
				<div><h2>${esc(t('ART_TITLE'))}</h2><p>${esc(t('ART_TEXT'))}</p></div>
				<div class="x-auth-chart" aria-hidden="true">${[38, 62, 48, 80, 55, 92, 70, 100, 84].map((v) => `<span style="height:${v}%"></span>`).join('')}</div>
			</div>
			<div class="x-auth-form">
				<form class="x-auth-card" autocomplete="off" novalidate>
					<img src="${BASE}assets/img/dashboardbuilder_logo.png" alt="Dashboard Builder" style="height:80px;">
					<div><h1>${tx('LOGIN')}</h1><p class="x-muted" style="margin:4px 0 0">${first ? esc(t('FIRST_RUN')) : esc(t('SIGN_IN_TEXT'))}</p></div>
					<div class="x-login-msg"></div>
					<div class="x-field"><label for="lg-user">${tx('USER')}</label>
						<input class="x-input" id="lg-user" name="username" autocomplete="username" ${first ? 'value="admin" readonly' : ''} required></div>
					<div class="x-field"><label for="lg-pass">${tx('PASSWORD')}</label>
						<div class="x-input-group"><input class="x-input" type="password" id="lg-pass" name="mypassword" autocomplete="${first ? 'new-password' : 'current-password'}" required>
						<button type="button" class="x-btn x-btn-ghost x-btn-sm x-icon-only x-input-btn" data-eye="lg-pass" aria-label="Show password">${ic('visibility')}</button></div></div>
					${first ? `<div class="x-field"><label for="lg-confirm">${tx('CONFIRMPASSWORD')}</label><input class="x-input" type="password" id="lg-confirm" name="confirmpassword" autocomplete="new-password" required></div>` : ''}
					${first ? '' : `<label class="x-check"><input type="checkbox" name="remember" value="yes" checked> ${tx('REMEMBER')}</label>`}
					<button class="x-btn x-btn-primary x-btn-lg x-btn-block" type="submit">${ic('login')}${tx('LOGIN')}</button>
					${(!first && S.boot && S.boot.canForgot) ? `<button type="button" class="x-btn x-btn-ghost x-btn-sm x-btn-block" data-forgot>${esc(tx('USR_FORGOT', 'Forgot password?'))}</button>` : ''}
					<div class="x-row x-between" style="font-size:12px">
						<span class="x-muted">Dashboard Builder ${esc(S.boot ? S.boot.version : '')}</span>
						<button type="button" class="x-btn x-btn-ghost x-btn-xs" data-lang>${ic('language', 'i-xs')}${esc((LANGS.find((l) => l[0] === (S.boot && S.boot.language)) || LANGS[3])[1])}</button>
					</div>
				</form>
			</div></div>`;
		bindEyes(app);
		const form = $('form', app);
		$('[data-lang]', app).addEventListener('click', (e) => languageMenu(e.currentTarget));
		const fg = $('[data-forgot]', app);
		if (fg) fg.addEventListener('click', showForgot);
		const rt = new URLSearchParams(location.search).get('reset');
		if (rt && !first) setTimeout(() => showResetLink(rt), 150);
		if (S.loginNote) { const note = S.loginNote; S.loginNote = ''; $('.x-login-msg', form).innerHTML = `<div class="x-alert x-alert-danger">${ic('error')}<div>${esc(note)}</div></div>`; }
		form.addEventListener('submit', async (e) => {
			e.preventDefault();
			const msg = $('.x-login-msg', form);
			msg.innerHTML = '';
			if (first && form.mypassword.value !== form.confirmpassword.value) {
				msg.innerHTML = `<div class="x-alert x-alert-danger">${ic('error')}${tx('PASSWORDMISMATCH')}</div>`;
				return;
			}
			const btn = $('button[type=submit]', form);
			setBtnBusy(btn, true);
			try {
				const r = await api('login', { body: new FormData(form) });
				if (r && r.ok) {
					S.boot = null;
					location.hash = '#/';
					boot();
					return;
				}
				msg.innerHTML = `<div class="x-alert x-alert-danger">${ic('error')}${esc(r.error || t('INVALIDPASSWORD'))}</div>`;
			} catch (err) {
				msg.innerHTML = `<div class="x-alert x-alert-danger">${ic('error')}${esc(err.message)}</div>`;
			}
			setBtnBusy(btn, false);
		});
		setTimeout(() => (first ? $('#lg-pass') : $('#lg-user')).focus(), 50);
	}

	function bindEyes(root) {
		$$('[data-eye]', root).forEach((b) => b.addEventListener('click', () => {
			const inp = $('#' + b.dataset.eye);
			inp.type = inp.type === 'password' ? 'text' : 'password';
			b.innerHTML = ic(inp.type === 'password' ? 'visibility' : 'visibility_off');
		}));
	}

	// ============================================================== shell
	function mountShell() {
		const u = S.boot.user || {};
		$('#app').innerHTML = `<div class="x-app${isViewer() ? ' x-viewer' : ''}">
			<header class="x-header">
				<div class="x-topbar">
					<a class="x-brand" href="#/" title="Dashboard Builder"><img src="${BASE}assets/img/logo_small.png" alt=""><span class="x-brand-name">Dashboard Builder</span></a>
					<div class="x-crumbs" id="x-crumbs"></div>
					<nav class="x-menubar" aria-label="Menu">
						<button class="x-btn x-btn-ghost" data-menu="file" aria-haspopup="true" aria-expanded="false">${tx('FILE')}</button>
						<button class="x-btn x-btn-ghost" data-menu="edit" aria-haspopup="true" aria-expanded="false">${tx('EDIT')}</button>
						<button class="x-btn x-btn-ghost" data-menu="publish" aria-haspopup="true" aria-expanded="false">${tx('PUBLISH')}</button>
						<button class="x-btn x-btn-ghost" data-menu="window" aria-haspopup="true" aria-expanded="false">${tx('WINDOW')}</button>
					</nav>
					<div class="x-top-actions">
						<button class="x-btn x-ask-top" data-act="ask" title="${tx('ASK_AI', 'Ask AI')}">${ic('ask_sparkle')}<span class="x-tool-label">${tx('ASK_AI', 'Ask AI')}</span></button>
						<button class="x-btn x-btn-ghost x-view-top" data-act="view" title="${tx('VIEW')}">${ic('visibility')}<span class="x-tool-label">${tx('VIEW')}</span></button>
						<button class="x-btn x-btn-ghost x-icon-only" data-act="theme-mode" title="Light / Dark"></button>
						<button class="x-btn x-btn-ghost x-icon-only ${S.boot.license.expired ? 'x-notify' : ''}" data-menu="help" aria-haspopup="true" aria-expanded="false" title="${tx('SUPPORT')}">${ic('help')}</button>
						<button class="x-avatar" data-menu="user" aria-haspopup="true" aria-expanded="false" title="${esc(u.name)}">${esc(initials(u.name))}</button>
					</div>
				</div>
				<div class="x-subbar">
					<nav class="x-tabs" id="x-tabs" aria-label="Screens"></nav>
					<div class="x-status" id="x-status"></div>
				</div>
			</header>
			<div class="x-body"><aside class="x-aside" id="x-aside"></aside><main class="x-main" id="x-main"></main></div>
		</div>`;
		$$('[data-menu]').forEach((b) => b.addEventListener('click', () => {
			if (openMenu && openMenu.anchor === b) { closeMenu(); return; }
			openMainMenu(b.dataset.menu, b);
		}));
		$('[data-act="ask"]').addEventListener('click', () => { if (S.route !== '/') { S.askOpen = true; try { localStorage.setItem('db_ask_open', '1'); } catch (e) {} go('/'); } else toggleAsk(); });   // 8.4: Ask AI lives in the top bar
		$('[data-act="view"]').addEventListener('click', () => go('/preview'));
		$('[data-act="theme-mode"]').addEventListener('click', toggleTheme);
		paintShell();
	}

	/* show / hide the left panel (remembered in this browser) */
	function toggleAside() {
		store.set('aside', store.get('aside') === 'off' ? 'on' : 'off');
		paintShell();
		onWinResize();
		setTimeout(onWinResize, 400);   // charts re-fit once the panel has finished sliding
	}

	function paintShell() {
		const tm = $('[data-act="theme-mode"]');
		if (tm) tm.innerHTML = ic(isDark() ? 'light_mode' : 'dark_mode');
		const off = store.get('aside') === 'off';
		const app = $('.x-app');
		if (app) app.classList.toggle('aside-off', off);
		paintAsideToggle();
		paintCrumbs();
	}

	/* the show / hide button sits in the left panel, after the "Dashboard" heading;
	   hidden = the panel shrinks to its item icons */
	function paintAsideToggle() {
		const off = store.get('aside') === 'off';
		$$('[data-act="aside"]').forEach((at) => {
			at.innerHTML = `${ic(off ? 'menu' : 'close', 'i-sm')}<span class="x-aside-menu-l">${off ? tx('MENU', 'Menu') : tx('CLOSE', 'Close')}</span>`;
			const lbl = strip(off ? t('SHOW_PANEL', 'Show Panel') : t('HIDE_PANEL', 'Hide Panel'));
			at.title = lbl;
			at.setAttribute('aria-label', lbl);
			at.setAttribute('aria-expanded', String(!off));
		});
	}

	function paintCrumbs() {
		const el = $('#x-crumbs');
		if (!el) return;
		const st = S.state || {};
		const u = (S.boot && S.boot.user) || {};
		el.innerHTML = `<span class="sep">/</span><span class="file" title="${esc(st.file || '')}">${esc(st.file || strip(t('UNTITLE')))}</span>
			${st.shared ? `<span title="${tx('SHARE')}" style="color:var(--subtle);display:inline-flex">${ic('group', 'i-sm')}</span>` : ''}
			${st.page ? `<span class="sep page">/</span><span class="x-badge brand page">${tx('PAGE')} ${st.page}</span>` : ''}
			<span class="user">/ ${esc(u.name || '')}</span>`;
	}

	function setState(st) {
		if (st) S.state = st;
		paintCrumbs();
		paintAside();
	}

	function paintTabs() {
		const el = $('#x-tabs');
		if (!el) return;
		const sel = S.sel || 0;
		const panel = S.canvas && S.canvas.panels ? S.canvas.panels[sel] : null;
		const ready = panelReady(panel);
		const tabs = [
			['/', 'dashboard', tx('DASHBOARD')],
			['/chart/' + sel, 'insert_chart', tx('CHART_SETTINGS'), !ready],
			['/data/' + sel, 'database', tc('DATA_SOURCE_SETTING')],
		];
		const cur = S.route === '/' ? '/' : (S.route === 'chart' ? '/chart/' + S.routeParam : S.route === 'data' ? '/data/' + S.routeParam : '/' + S.route);
		el.innerHTML = tabs.map(([path, icon, label, dis]) => {
			const active = cur === path || (S.route === 'chart' && path.startsWith('/chart/')) || (S.route === 'data' && path.startsWith('/data/'));
			return `<a class="x-tab${active ? ' active' : ''}${dis && !active ? ' is-disabled' : ''}" href="#${path}">${ic(icon, 'i-sm')}${label}</a>`;
		}).join('');
	}

	function paintStatus(html) {
		const el = $('#x-status');
		if (el) el.innerHTML = html || '';
	}

	function panelReady(p) {
		if (!p) return false;
		return !!(p.status && (p.status.connected || ['excel', 'pdf', 'cloud', 'json'].includes(p.status.kind)));
	}


	// ============================================== free edition and support messages (8.3)
	function promoSeen(kind) { api('promo_seen', { body: { kind } }).catch(() => {}); }

	/* "Start with $119": the lowest on-premises price from dashboardbuilder.net (nothing is shown if it cannot be read) */
	async function promoPricing(box) {
		try {
			const r = await api('pricing');
			const list = ((r.pricing || {}).onprem || []).map((e) => e.usd).filter((n) => n > 0);
			if (!list.length) return;
			const price = '$' + String(Math.min(...list));
			box.innerHTML = `<div style="margin-top:10px;font-size:15px"><b>${esc(strip(t('FREE_START_WITH', 'Start with {p}')).replace('{p}', price))}</b></div>`;
		} catch (e) {}
	}

	/* kind: d5, d10, d14, x10 (support ends in 10 days), xp (free support ended) */
	function showPromo(p) {
		const lic = S.boot.license;
		const kind = typeof p === 'string' ? p : p.kind;
		if (!kind || $('.x-modal-wrap')) return;
		const date = (typeof p === 'object' && p.expiry) || lic.expiry;
		const left = (typeof p === 'object' && p.left) || 0;
		const T = {
			d5: ['FREE_D5_TITLE', 'Getting the most from Dashboard Builder', 'FREE_D5_TEXT', 'You have been using the free edition for a few days. The paid editions add premium data sources and charts, more users, updates and priority support.'],
			d10: ['FREE_D10_TITLE', 'Need more than the free edition?', 'FREE_D10_TEXT', 'A paid license gives you premium data sources and charts, priority support and charts without the Dashboard Builder logo. We email you the license key and the commercial file.'],
			d14: ['FREE_D14_TITLE', 'Ready to upgrade?', 'FREE_D14_TEXT', 'You have used Dashboard Builder for two weeks. If it works for you, a paid license unlocks premium sources and charts, priority support and logo-free charts. The free edition keeps working either way.'],
			x10: ['FREE_X10_TITLE', 'Support ends soon', 'FREE_X10_TEXT', 'Your support period ends in {d} days ({date}). Renew to keep priority support and updates.'],
			xp: ['FREE_XP_TITLE', 'Free support has ended', 'FREE_XP_TEXT', 'Your free priority support ended on {date}. Dashboard Builder keeps working, free forever. A paid license adds priority support, updates, premium sources and charts, and logo-free charts.'],
		}[kind];
		if (!T) return;
		const text = strip(t(T[2], T[3])).replace('{d}', String(left)).replace('{date}', date);
		const free = lic.edition === 'FREE';
		const m = modal({
			size: 'sm', title: tx(T[0], T[1]), icon: ic(kind === 'x10' || kind === 'xp' ? 'event' : 'workspace_premium'),
			body: `<p style="margin:0;color:var(--muted)">${esc(text)}</p><div data-price></div>`,
			foot: `<button class="x-btn" data-close>${tx('CLOSE')}</button><a class="x-btn x-btn-primary" href="${esc(lic.upgrade)}" target="_blank" rel="noopener">${free ? tx('FREE_SEE_PRICING', 'See pricing') : tx('FREE_RENEW', 'Renew license')}</a>`,
		});
		if (free) promoPricing($('[data-price]', m.el));
		if (p && typeof p === 'object') promoSeen(kind);
	}

	// ------------------------------------------------------------- menus
	function openMainMenu(which, anchor) {
		const st = S.state || {};
		const lic = S.boot.license;
		const p = S.canvas && S.canvas.panels ? S.canvas.panels[S.sel] : null;
		const inPage = !!st.page;
		if (which === 'file') {
			if (isViewer()) {   // EN-02: open and print only
				menu(anchor, [
					{ label: strip(t('OPEN')), icon: ic('folder_open'), onClick: fileOpen },
					{ label: strip(t('PRINT')), icon: ic('print'), onClick: () => go('/preview') },
				]);
				return;
			}
			menu(anchor, [
				{ label: strip(t('NEW')), icon: ic('note_add'), onClick: fileNew },
				{ label: strip(t('TPL_TOOL')), icon: ic('dashboard'), onClick: () => go('/templates') },   // 8.4 MK-09
				{ label: strip(t('OPEN')), icon: ic('folder_open'), onClick: fileOpen },
				{ label: strip(t('SAVE')), icon: ic('save'), onClick: fileSave },
				{ label: strip(t('SAVEAS')), icon: ic('save_as'), onClick: () => fileSaveAs() },
				{ sep: true },
				{ label: strip(t('CLEAR_DATA')), icon: ic('backspace'), onClick: fileClearData },
				{ sep: true },
				{ label: strip(t('PRINT')), icon: ic('print'), onClick: () => go('/preview') },
			]);
		} else if (which === 'edit') {
			menu(anchor, [
				{ label: strip(t('PANEL')), icon: ic('add_chart'), onClick: addPanel },
				{ label: strip(t('ADDDATA')), icon: ic('database'), onClick: () => go('/data/' + (S.sel || 0)) },
				{ label: strip(t('DP_TOOL')), icon: ic('table_chart'), onClick: () => showProfile() },   // 8.4 DP-01
				{ label: strip(t('CHART_SETTINGS')), icon: ic('insert_chart'), disabled: !panelReady(p), onClick: () => go('/chart/' + (S.sel || 0)) },
				{ label: strip(t('THEME')), icon: ic('palette'), onClick: () => go('/theme') },
				{ sep: true },
				{ label: strip(t('FILTERLABEL')), icon: ic('filter_alt'), check: !!S.filterOpen, onClick: toggleFilter },
				{ label: strip(t('AI02_SHORT', 'Insights')), icon: ic('lightbulb'), check: window.DBInsights ? window.DBInsights.isOpen() : !!S.insightsOpen, onClick: toggleInsights },
				{ label: strip(t('SCN_MENU')), icon: ic('tune'), check: !(S.canvas && S.canvas.scenario && S.canvas.scenario.enabled === false), onClick: toggleWhatif },
				{ label: strip(t('ADD_PAGE')), icon: ic('add_box'), disabled: inPage, onClick: addPage },
			]);
		} else if (which === 'publish') {
			/* 8.4 sprint 5: the cloud edition publishes by Share, HTML code and PowerPoint only (no take-away PHP, WordPress, Laravel, Joomla, Docker) */
			const onPrem = !S.boot.cloud;
			menu(anchor, [
				{ label: strip(t('SHARE')), icon: ic('share'), onClick: showShare },
				...(onPrem ? [{ label: strip(t('GENERATE')), icon: fa('fa-brands fa-php', 'width:18px;text-align:center;color:#777bb3'), onClick: () => showCode('php') }] : []),
				{ label: strip(t('HTML')), icon: fa('fa-brands fa-html5', 'width:18px;text-align:center;color:#fc6c05'), onClick: () => showCode('html') },
				{ label: strip(t('PPT_MENU', 'PowerPoint')), icon: fa('fa-solid fa-file-powerpoint', 'width:18px;text-align:center;color:#d24726'), onClick: pptExport },   // 8.4 sprint 5 / IN-03
				...(onPrem ? [
					{ label: strip(t('WPPLUGIN')), icon: fa('fa-brands fa-wordpress', 'width:18px;text-align:center;color:#207196'), onClick: () => showPackage('wp') },
					{ label: strip(t('LARAVEL')), icon: fa('fa-brands fa-laravel', 'width:18px;text-align:center;color:#EB4E43'), onClick: () => showPackage('laravel') },
					{ label: strip(t('JOOMLA')), icon: fa('fa-brands fa-joomla', 'width:18px;text-align:center;color:#f44336'), onClick: () => showPackage('joomla') },
					...(S.boot.docker ? [{ label: strip(t('DOCKER', 'Docker')), icon: fa('fa-brands fa-docker', 'width:18px;text-align:center;color:#2496ed'), onClick: () => showPackage('docker') }] : []),   // 8.4 IN-08: Enterprise, on-premises, admin
				] : []),
			]);
		} else if (which === 'window') {
			const items = [
				{ label: strip(t('VIEW')), icon: ic('visibility'), onClick: () => go('/preview') },
				{ sep: true },
				{ label: strip(t('MAIN')), icon: ic('home'), check: !inPage, onClick: () => openPage(0) },
			];
			for (let i = 1; i <= (st.pages || 0); i++) {
				const del = h(`<span class="x-mini" role="button" title="${tx('DELETE')}" style="display:inline-grid;place-items:center;width:22px;height:22px;border-radius:6px;color:var(--danger)">${ic('cancel', 'i-sm')}</span>`);
				items.push({
					label: strip(t('PAGE')) + ' ' + i, icon: ic('description'), check: st.page === i,
					onClick: (e) => { if (e.target.closest('.x-mini')) deletePage(i); else openPage(i); },
					end: del.outerHTML,
				});
			}
			menu(anchor, items);
		} else if (which === 'help') {
			const langSel = h(`<div style="padding:6px 10px 8px"><label class="x-label" style="display:block;margin-bottom:6px">${ic('language', 'i-xs')} ${tx('SELECT_LANGUAGE')}</label>
				<select class="x-select x-input-sm">${LANGS.map(([c, n]) => `<option value="${c}"${c === S.boot.language ? ' selected' : ''}>${n}</option>`).join('')}</select></div>`);
			$('select', langSel).addEventListener('change', (e) => setLanguage(e.target.value));
			menu(anchor, [
				{ node: langSel },
				{ sep: true },
				{ label: strip(t('DOCUMENTAION')), icon: ic('menu_book'), href: 'https://dashboardbuilder.net/documentation' },
				{ label: strip(t('VIDEO_TUTORIAL')), icon: ic('smart_display'), onClick: () => showVideo('guaFfl2sR-M') },
				{ label: strip(t('TAKE_A_TOUR')), icon: ic('explore'), onClick: () => showTour(false) },
				{ label: strip(t('SUPPORT')), icon: ic('support_agent'), href: 'https://dashboardbuilder.net/support' },
				{ sep: true },
				{ label: strip(t('VALID_TILL')) + ': ' + lic.expiry, icon: ic('event'), static: true },
				{ label: strip(t('VERSION')) + ': ' + S.boot.version, icon: ic('info'), static: true },
				{ label: strip(t('LICENSE')) + ': ' + lic.edition, icon: ic('verified'), static: true },
				{ label: strip(t('UPGRADE_LICENSE')), icon: ic('workspace_premium'), ...((S.boot.cloud || lic.edition !== 'FREE') ? { href: lic.upgrade } : { onClick: () => showPromo(lic.expired ? 'xp' : 'd10') }), blink: lic.expired },
			], { align: 'end', width: 250 });
		} else if (which === 'user') {
			const u = S.boot.user;
			menu(anchor, [
				{ html: `<div style="display:flex;flex-direction:column"><b>${esc(u.name)}</b><span class="x-muted" style="font-size:11px">${u.admin ? 'Administrator' : u.role === 'viewer' ? 'Viewer' : (S.boot.cloud ? 'Member #' : 'User #') + esc(u.id)}</span></div>`, static: true, icon: `<span class="x-avatar" style="width:28px;height:28px;font-size:11px">${esc(initials(u.name))}</span>` },
				{ sep: true },
				...(S.boot.cloud ? [] : [   // cloud: users and passwords are managed on the cloud site
					...(S.boot.canAddUser ? [{ label: tx('USR_USERS', 'Users'), icon: ic('person'), onClick: showUsers }] : []),
					{ label: strip(t('CHANGEPASS')), icon: ic('key'), onClick: showChangePass },
					...(isViewer() ? [] : [{ label: strip(t('SETTINGS')), icon: ic('settings'), disabled: !S.boot.canSettings, onClick: showSettings }]),
					{ sep: true },
				]),
				S.boot.cloud   // cloud: no Logout, members go back to the cloud control panel
					? { label: strip(t('BACK_TO_CPANEL', 'Back to Control Panel')), icon: ic('arrow_back'), onClick: () => { location.href = S.boot.cloud.panel; } }
					: { label: strip(t('LOGOUT')), icon: ic('logout'), danger: true, onClick: logout },
			], { align: 'end', width: 230 });
		}
	}

	function languageMenu(anchor) {
		menu(anchor, LANGS.map(([c, n]) => ({ label: n, check: S.boot && c === S.boot.language, onClick: () => setLanguage(c) })), { align: 'end' });
	}

	async function setLanguage(code) {
		try {
			await api('language', { body: { language: code } });
			location.reload();
		} catch (e) { errToast(e); }
	}

	async function logout() {
		const cloud = S.boot && S.boot.cloud;
		let r = null;
		try { r = await api('logout', { body: {} }); } catch (e) {}
		if (cloud) { location.href = (r && r.redirect) || cloud.logout; return; }
		S.boot = null;
		S.canvas = null;
		location.hash = '#/';
		boot();
	}

	function resetView() {
		if (S.route === '/') loadCanvas(true);
		else if (S.route === 'chart') openChart(S.routeParam);
		else if (S.route === 'data') openData(S.routeParam);
		else route();
	}

	// ============================================================== router
	const go = (path) => {
		if (location.hash !== '#' + path) location.hash = path;
		else route();
	};

	let leaveGuard = null;     // returns true when the current screen may be left
	let lastHash = location.hash || '#/';
	async function route() {
		if (!S.boot || !S.boot.loggedIn) return;
		const hash = (location.hash.slice(1) || '/').split('?')[0];
		const parts = hash.split('/').filter(Boolean);
		const name = parts[0] || '';
		const main = $('#x-main');
		if (!main) { mountShell(); return route(); }
		if (isViewer() && name !== 'preview') { location.hash = '#/preview'; return; }   // EN-02: a viewer only opens and filters
		closeMenu();
		/* the preview / auto visualize sheets float above the current screen */
		if (name === 'preview' || name === 'auto' || name === 'templates') {
			if (!S.sheetFrom) S.sheetFrom = (lastHash && !/^#\/(preview|auto|templates)/.test(lastHash)) ? lastHash : '#/';
			lastHash = location.hash;
			$$('.x-sheet').forEach((s) => s.remove());
			if (!main.children.length) { S.route = '/'; showAside(true); paintTabs(); openCanvas(); }
			if (name === 'preview') openPreview(); else if (name === 'templates') openTemplates(); else openAuto();
			return;
		}
		if ($('.x-sheet') && S.sheetFrom && (location.hash || '#/') === S.sheetFrom && main.children.length && !S.sheetReload) {
			$$('.x-sheet').forEach((s) => s.remove());
			document.body.classList.remove('x-lock');
			S.sheetFrom = null;
			lastHash = location.hash || '#/';
			return;
		}
		$$('.x-sheet').forEach((s) => s.remove());
		S.sheetFrom = null;
		S.sheetReload = false;
		if (leaveGuard && (location.hash || '#/') !== lastHash) {
			const ok = await leaveGuard();
			if (!ok) { history.replaceState(null, '', lastHash || '#/'); return; }
		}
		leaveGuard = null;
		lastHash = location.hash || '#/';
		main.innerHTML = '';
		document.body.classList.remove('x-lock');
		if (name === 'chart') {
			S.route = 'chart'; S.routeParam = parseInt(parts[1] || '0', 10) || 0; S.sel = S.routeParam;
			showAside(false); paintTabs(); openChart(S.routeParam);
		} else if (name === 'data') {
			S.route = 'data'; S.routeParam = parseInt(parts[1] || '0', 10) || 0; S.sel = S.routeParam;
			showAside(false); paintTabs(); openData(S.routeParam);
		} else if (name === 'theme') {
			S.route = 'theme'; showAside(false); paintTabs(); openTheme();
		} else {
			S.route = '/'; S.routeParam = null; showAside(true); paintTabs(); openCanvas();
		}
	}

	/* close a sheet (preview, auto visualize); reload=true refreshes the screen below */
	function closeSheet(reload) {
		const back = S.sheetFrom || '#/';
		if (reload) S.sheetReload = true;
		if ((location.hash || '#/') === back) { $$('.x-sheet').forEach((s) => s.remove()); S.sheetFrom = null; if (reload) route(); return; }
		location.hash = back;
	}
	window.addEventListener('hashchange', route);


	function showAside(on) {
		const a = $('#x-aside');
		if (!a) return;
		a.classList.toggle('x-hidden', !on);
		const at = $('[data-act="aside"]');
		if (at) at.hidden = !on;
		if (on) paintAside();
	}

	// ============================================================= canvas
	const GAP = 10;                  // space between panels (px)
	const MIN_H = 120;

	const TYPE_ICON = {
		area: 'area_chart', bar: 'bar_chart', line: 'show_chart', histogram: 'equalizer', stack: 'stacked_bar_chart',
		pie: 'pie_chart', donut: 'donut_large', bubble: 'bubble_chart', sunburst: 'data_usage', kpichart: 'trending_up',
		charttable: 'table_chart', gauge: 'speed', map: 'public', heatmap: 'grid_on', scatter3d: 'view_in_ar', sankey: 'alt_route',
		number: 'pin', numberchart: 'pin', box: 'candlestick_chart',
	};
	const typeIcon = (type) => TYPE_ICON[type] || 'insert_chart';

	function panelTitle(p) {
		const raw = strip(p.title || '');
		return raw && raw !== ' ' ? raw : (p.type ? p.defaultTitle : '');
	}

	function openCanvas() {
		const main = $('#x-main');
		main.innerHTML = `
			<div class="x-toolbar" role="toolbar">
				<button class="x-tool" data-t="new" title="${tx('OPEN_NEW_DASHBOARD')}">${ic('note_add')}<span class="x-tool-label opt">${tx('NEW')}</span></button>
				<button class="x-tool" data-t="open" title="${tx('FILE_OPEN')}">${ic('folder_open')}<span class="x-tool-label opt">${tx('OPEN')}</span></button>
				<button class="x-tool" data-t="save" title="${tx('SAVE_CHANGES')}">${ic('save')}<span class="x-tool-label opt">${tx('SAVE')}</span></button>
				<span class="x-sep"></span>
				<button class="x-tool brand" data-t="add" title="${tx('ADD_PANEL')}">${ic('add_chart')}<span class="x-tool-label">${tx('ADD_PANEL')}</span></button>
				<button class="x-tool" data-t="data" title="${tx('ADDDATA')}">${ic('database')}<span class="x-tool-label">${tx('ADDDATA')}</span></button>
				<button class="x-tool" data-t="chart" title="${tx('CHART_SETTINGS')}">${ic('insert_chart')}<span class="x-tool-label">${tx('CHART_SETTINGS')}</span></button>
				<button class="x-tool" data-t="theme" title="${tx('THEME')}">${ic('palette')}<span class="x-tool-label">${tx('THEME')}</span></button>
				<button class="x-tool" data-t="templates" title="${tx('TPL_GALLERY')}">${ic('dashboard')}<span class="x-tool-label">${tx('TPL_TOOL')}</span></button>
				<button class="x-tool" data-t="filter" title="${tx('FILTERLABEL')}">${ic('filter_alt')}<span class="x-tool-label">${tx('FILTERLABEL')}</span>${ic('toggle_off', 'x-filter-toggle')}</button>
				<button class="x-tool" data-t="insights" title="${tx('AI02_TITLE', 'Key Insights')}">${ic('lightbulb')}<span class="x-tool-label">${tx('AI02_SHORT', 'Insights')}</span></button>
				<span class="x-sep"></span>
				<button class="x-tool" data-t="reset" title="${tx('RESET')}">${ic('restart_alt')}<span class="x-tool-label">${tx('RESET')}</span></button>
				<button class="x-tool" data-t="share" title="${tx('SHARE')}">${ic('share')}<span class="x-tool-label opt">${tx('SHARE')}</span></button>
				<span class="x-grow"></span>
				<button class="x-btn x-btn-success x-btn-sm" data-t="sample">${ic('dataset', 'i-sm')}${tx('SAMPLE_DATA')}</button>
			</div>
			<div class="x-ruler" aria-hidden="true">${Array.from({ length: 12 }, (_, i) => `<span>col-${i + 1}</span>`).join('')}</div>
			<div class="x-workspace">
				<div class="x-filterbar x-hidden" id="showhide-filterid"></div>
				<div id="details" class="x-canvas"><div class="x-empty" style="padding-top:120px"><div class="x-spinner"></div></div></div>
			</div>`;
		const actions = {
			new: fileNew, open: fileOpen, save: fileSave, add: addPanel,
			data: () => go('/data/' + (S.sel || 0)), chart: () => go('/chart/' + (S.sel || 0)), theme: () => go('/theme'),
			filter: toggleFilter, insights: toggleInsights, reset: () => resetView(), share: showShare,
			sample: loadSample, templates: () => go('/templates'),
		};
		$$('[data-t]', main).forEach((b) => b.addEventListener('click', () => actions[b.dataset.t] && actions[b.dataset.t]()));
		paintAsk();
		loadCanvas(false);
	}

	async function loadCanvas(force, keepXf) {
		const details = $('#details');
		if (!details) return;
		if (force) details.innerHTML = '<div class="x-empty" style="padding-top:120px"><div class="x-spinner"></div></div>';
		try {
			const d = await api('canvas', keepXf ? { query: { keepxf: 1 } } : undefined);
			S.canvas = d;
			S.xf = d.xfilters || [];   // 8.3 AN-04
			window.DB_DD = {}; // 8.3 DN-01: the server renders every chart at its top level on a canvas load, so forget old drill state
			setState(d.state);
			if (S.sel >= d.panels.length) S.sel = 0;
			S.filterOpen = d.filter.state === 'show';
			S.askAll = !!d.filter.smartquery_all;
			S.filterAll = !!d.filter.filter_all;   // 8.4: whole-dashboard filter (follow-up to AN-04)
			S.insightsOpen = d.filter.insights === 'show';   // 8.4 (BUG-03)
			if (d.filter.ask_model) S.askModel = d.filter.ask_model;
			if (d.filter.ask_mode) S.askMode = d.filter.ask_mode;
			if (d.filter.ask_tables !== undefined) { S.askTables = d.filter.ask_tables ? d.filter.ask_tables.split('|') : []; S.askTablesSet = true; }   // the dashboard keeps the ticked tables: a new or another dashboard starts with its own
			else if (!S.askMode) S.askMode = d.panels.some((p) => p.type) ? 'query' : 'chart';   // a blank dashboard starts with Create a Chart
			if (S.askOpen) { paintAsk(); askTablesRefresh(); }   // a new or another dashboard: the table icon follows its database at once
			renderCanvas();
			applyInsightsState();   // 8.4 (BUG-03)
			paintXfBar();
			scnGhost();
		} catch (e) {
			if (!e.silent) details.innerHTML = `<div class="x-empty">${ic('error')}<div>${esc(e.message)}</div><button class="x-btn x-btn-sm" onclick="location.reload()">${tx('RESET')}</button></div>`;
		}
	}

	function canvasColSize() {
		const c = $('#details');
		return c ? c.clientWidth / 12 : 80;
	}

	/* a blank chart (no data yet) takes a percentage of the screen height left below its top edge (no fixed px), so it scales with the screen */
	const BLANK_FILL = 0.9;
	function blankMaxHeight(top) {
		const c = $('#details');
		const y = c ? c.getBoundingClientRect().top : 0;
		return Math.max(MIN_H, Math.floor((window.innerHeight - y - top) * BLANK_FILL)); // never below the normal minimum panel height, so a tiny value is never stored
	}

	function panelRect(p, cs) {
		return {
			left: Math.round(p.left * cs + GAP / 2),
			top: Math.round(p.top),
			width: Math.max(40, Math.round(p.width * cs - GAP)),
			height: Math.max(MIN_H, Math.round(p.height)),
		};
	}

	/* columns run right-to-left in Arabic, like the ruler */
	function place(el, r) {
		const rtl = document.documentElement.dir === 'rtl';
		Object.assign(el.style, { left: rtl ? 'auto' : r.left + 'px', right: rtl ? r.left + 'px' : 'auto', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
	}

	function renderCanvas() {
		const d = S.canvas;
		const details = $('#details');
		if (!d || !details) return;
		// theme of the dashboard (7.x col.php: body colour, panel colour)
		details.classList.toggle('has-theme', !!d.theme.body);
		details.style.setProperty('--canvas-bg', d.theme.body || 'transparent');
		details.style.setProperty('--paper', d.theme.bg || '#ffffff');
		details.innerHTML = '';
		const cs = S.colSize = canvasColSize();
		let bottom = 0;
		d.panels.forEach((p) => {
			if (p.empty) p.height = Math.min(p.height, blankMaxHeight(p.top)); // blank chart: fit the visible screen
			const el = buildPanel(p);
			const r = panelRect(p, cs);
			place(el, r);
			details.append(el);
			bottom = Math.max(bottom, r.top + r.height);
		});
		canvasBottom = bottom;
		details.style.height = Math.max(bottom + 60, window.innerHeight - 240) + 'px';
		/* the chart scripts write into the filter bar (#filteridshow ...), so it is built first */
		renderFilterBar();
		// charts (7.x engine output)
		d.panels.forEach((p) => {
			if (p.empty || p.failed) return;
			const body = $(`.x-panel[data-i="${p.i}"] .result`, details);
			if (!body) return;
			try { runHtml(body, p.html); } catch (e) { console.warn(e); }
		});
		relayoutAll();
		runFilterScripts();
		positionInsightsPanel();
		selectPanel(S.sel, true);
		paintAside();
	}

	// 8.4 sprint 4 / AI-02: the Key Insights panel is part of the shared, once-per-page block
	// inc/dashboard_dist.php emits (see that file - #inc_modal/#db-insights-panel/DBInsights/DB85 all live
	// there, outside the builder's own markup, because it's the only lib file an export bundles). On this
	// page it's emitted into a persistent #engine container that sits outside #details entirely (a sibling of
	// #app, never touched by renderCanvas's innerHTML wipe above) - so every render, this reparents it into
	// #details as a full-width (12-col) block below the lowest panel, and keeps #details tall enough to show
	// it whether it's collapsed (closed) or expanded with bullets. insightsPanelEl is cached because once
	// reparented, the next details.innerHTML='' wipe would otherwise delete it for good (getElementById can't
	// find it again - it would no longer be attached anywhere reachable from a fresh query).
	let insightsPanelEl = null;
	let canvasBottom = 0;
	// Measures the real rendered bottom of everything already in #details, rather than trusting
	// canvasBottom (the sum of each panel's own pre-layout rect, panelRect()/r.top+r.height) - a panel can
	// render taller than its own declared box (an injected per-chart filter/range-slider widget, a legend,
	// a breadcrumb bar) with overflow:visible, in which case canvasBottom undershoots and this panel ends up
	// placed too high, overlapping - and, being on top with a full-width absolutely-positioned box, blocking
	// clicks/drags on whatever it covers (this is what made a chart's own date/number filter sliders
	// undraggable in testing: the insights panel was sitting over them, not a bug in the sliders themselves).
	// Walking every descendant's own getBoundingClientRect() catches that overflow; canvasBottom is kept only
	// as a floor for an edge case (nothing else in #details yet).
	function measuredCanvasBottom(details) {
		const was = insightsPanelEl ? insightsPanelEl.style.display : '';
		if (insightsPanelEl) insightsPanelEl.style.display = 'none';
		const dTop = details.getBoundingClientRect().top;
		let bottom = canvasBottom;
		details.querySelectorAll('*').forEach((el) => {
			const r = el.getBoundingClientRect();
			if (!r.width && !r.height) return;
			bottom = Math.max(bottom, r.bottom - dTop);
		});
		if (insightsPanelEl) insightsPanelEl.style.display = was;
		return bottom;
	}
	function positionInsightsPanel() {
		const details = $('#details');
		if (!details) return;
		if (!insightsPanelEl) insightsPanelEl = document.getElementById('db-insights-panel');
		if (!insightsPanelEl) return;   // dashboard_dist.php's shared block hasn't run yet; a later render picks it up
		if (insightsPanelEl.parentElement !== details) details.appendChild(insightsPanelEl);
		const top = measuredCanvasBottom(details) + 24;
		Object.assign(insightsPanelEl.style, { position: 'absolute', left: '0', top: top + 'px', width: '100%' });
		const closed = insightsPanelEl.classList.contains('db-ins-hidden');
		const extra = closed ? 56 : Math.max(insightsPanelEl.offsetHeight || 0, 90);
		details.style.height = Math.max(parseFloat(details.style.height) || 0, top + extra + 40) + 'px';
	}
	window.addEventListener('db-insights-resized', positionInsightsPanel);

	function buildPanel(p) {
		const st = p.status || {};
		let statusBtn;
		if (st.kind === 'excel') statusBtn = `<button class="x-panel-btn file" data-a="data" title="${esc(st.name || tc('CHANGEDATA'))}">${ic('table_view')}</button>`;
		else if (st.kind === 'pdf') statusBtn = `<button class="x-panel-btn pdf" data-a="data" title="${esc(st.name || tc('CHANGEDATA'))}">${ic('picture_as_pdf')}</button>`;
		else if (st.kind === 'cloud') statusBtn = `<button class="x-panel-btn file" data-a="data" title="${tx('GOOGLE_SHEET_FILE')}">${ic('cloud_download')}<i class="x-st ok"></i></button>`;
		else if (st.kind === 'json') statusBtn = `<button class="x-panel-btn file" data-a="data" title="${tx('JSON')}">${ic('data_object')}<i class="x-st ok"></i></button>`;
		else statusBtn = `<button class="x-panel-btn" data-a="data" title="${st.connected ? tx('CHANGEDATA') : tx('ADDDATA')}">${ic('database')}<i class="x-st ${st.connected ? 'ok' : 'bad'}"></i></button>`;

		const title = panelTitle(p);
		const el = h(`<div class="x-panel" data-i="${p.i}" tabindex="0" aria-label="${esc(title || (strip(t('PANEL')) + ' ' + (p.i + 1)))}">
			<div class="x-panel-head" title="${tx('DBL_CLICK_CHARTSETTINGS')}">
				<span class="x-panel-no">${p.i + 1}</span>
				<span class="x-panel-title">${esc(title)}</span>
				${statusBtn}
				<button class="x-panel-btn" data-a="menu" aria-haspopup="true" aria-expanded="false" title="${tx('MENU')}">${ic('more_vert')}</button>
			</div>
			<div class="x-panel-body"><div class="card-body result bgcolor" id="bgcolorid${p.i}"></div></div>
			<div class="x-resize" title="${tx('SIZE')}"></div>
		</div>`);
		const body = $('.x-panel-body', el);
		const result = $('.result', el);
		if (p.chartBg) result.style.background = p.chartBg;
		if (p.numberBg) { el.style.setProperty('--paper', p.numberBg); result.style.background = p.numberBg; result.style.color = p.numberFont || ''; }
		if (p.status && p.status.error) {
			body.append(h(`<div class="x-panel-error"><div class="x-alert x-alert-danger">${ic('error')}<div><strong>${tx('NOTCONNECTED')}</strong><div style="margin-top:4px">${esc(p.status.error)}</div><div style="margin-top:6px">${tx('MOREDETAILS')} <a href="https://dashboardbuilder.net/documentation" target="_blank" rel="noopener">${tx('USERGUIDE')}</a></div></div></div></div>`));
		} else if (p.failed) {
			const box = h('<div class="x-panel-error"></div>');
			runHtml(box, p.html);
			body.append(box);
		} else if (p.empty) {
			const ready = panelReady(p);
			const empty = h(`<div class="x-panel-empty">
				<div class="x-empty-art"><span style="height:45%"></span><span style="height:80%"></span><span style="height:60%"></span><span style="height:95%"></span></div>
				<b>${ready ? tx('CHART_SETTINGS') : tx('ADDDATA')}</b>
				<small>${ready ? tx('SELECT_X_Y') : tx('HOW_CONNECT_YOUR_DATA')}</small>
				<button class="x-btn x-btn-sm" type="button">${ic(ready ? 'insert_chart' : 'database', 'i-sm')}${ready ? tx('CHART_SETTINGS') : tx('ADDDATA')}</button>
				${(p.i === 0 && S.canvas && S.canvas.panels.length === 1 && !ready) ? `<button class="x-btn x-btn-sm x-btn-primary" type="button" data-tpl>${ic('dashboard', 'i-sm')}${tx('TPL_TOOL')}</button>` : ''}
			</div>`);
			empty.addEventListener('click', () => go(ready ? '/chart/' + p.i : '/data/' + p.i));
			const tb = $('[data-tpl]', empty);
			if (tb) tb.addEventListener('click', (e) => { e.stopPropagation(); go('/templates'); });   // 8.4 MK-09: a blank dashboard offers the template gallery
			body.append(empty);
		}
		const head = $('.x-panel-head', el);
		head.addEventListener('dblclick', (e) => { if (!e.target.closest('button')) go(panelReady(p) ? '/chart/' + p.i : '/data/' + p.i); });
		el.addEventListener('mousedown', () => selectPanel(p.i));
		el.addEventListener('focus', () => selectPanel(p.i));
		el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target === el) go(panelReady(p) ? '/chart/' + p.i : '/data/' + p.i); });
		$('[data-a="data"]', el).addEventListener('click', (e) => { e.stopPropagation(); go('/data/' + p.i); });
		$('[data-a="menu"]', el).addEventListener('click', (e) => {
			e.stopPropagation();
			const b = e.currentTarget;
			if (openMenu && openMenu.anchor === b) { closeMenu(); return; }
			menu(b, [
				{ label: strip(t('CHART_SETTINGS')), icon: ic('settings'), disabled: !panelReady(p), onClick: () => go('/chart/' + p.i) },
				{ label: strip(t('ADDDATA')), icon: ic('database'), onClick: () => go('/data/' + p.i) },
				{ label: strip(t('DUPLICATE')), icon: ic('content_copy'), onClick: () => copyPanel(p.i) },
				{ sep: true },
				{ label: strip(t('DELETE')), icon: ic('delete'), danger: true, disabled: p.i === 0, onClick: () => deletePanel(p.i) },
			], { align: 'end' });
		});
		bindDrag(el, head, p);
		bindResize(el, $('.x-resize', el), p);
		return el;
	}

	function relayoutPanel(i) {
		const el = $(`.x-panel[data-i="${i}"]`);
		const gd = document.getElementById('col' + i);
		if (!el || !gd || !window.DashboardBuilder) return;
		const body = $('.x-panel-body', el);
		if (!gd.classList.contains('js-plotly-plot') && !gd._fullLayout) return;
		try {
			const ddBar = $('.x-dd-bar', body); // 8.3 DN-01: breadcrumb bar takes room from the chart
			DashboardBuilder.relayout('col' + i, { width: Math.max(60, body.clientWidth - 12), height: Math.max(60, body.clientHeight - (ddBar ? ddBar.offsetHeight : 0) - 10) });
		} catch (e) {}
	}

	function relayoutAll() {
		if (!S.canvas) return;
		S.canvas.panels.forEach((p) => relayoutPanel(p.i));
	}

	const onWinResize = debounce(() => {
		if (S.route !== '/' || !S.canvas || !$('#details .x-panel')) return;
		const cs = S.colSize = canvasColSize();
		S.canvas.panels.forEach((p) => {
			const el = $(`.x-panel[data-i="${p.i}"]`);
			if (!el) return;
			const r = panelRect(p, cs);
			place(el, r);
		});
		relayoutAll();
	}, 120);
	window.addEventListener('resize', onWinResize);

	function selectPanel(i, quiet) {
		if (!S.canvas) return;
		S.sel = i;
		$$('#details .x-panel').forEach((el) => el.classList.toggle('active', +el.dataset.i === i));
		const p = S.canvas.panels[i];
		const el = $(`.x-panel[data-i="${i}"]`);
		if (p && el) {
			paintStatus(`<span><b>${tx('PANEL')}</b> ${i + 1}</span><span><b>${tx('SIZE')}</b> ${Math.round(el.offsetWidth)}, ${Math.round(el.offsetHeight)}</span><span><b>${tx('POSITION')}</b> ${Math.round(el.offsetLeft)}, ${Math.round(el.offsetTop)}</span><span><b>col</b> ${p.left + 1}–${Math.min(12, p.left + p.width)}</span>`);
		}
		const ready = panelReady(p);
		const tb = $('.x-toolbar [data-t="chart"]');
		if (tb) tb.classList.toggle('is-disabled', !ready);
		if (!quiet) paintTabs();
		else paintTabs();
		$$('#x-aside [data-panel]').forEach((n) => n.classList.toggle('active', +n.dataset.panel === i));
	}

	// ------------------------------------------------------- drag & resize
	function bindDrag(el, handle, p) {
		handle.addEventListener('pointerdown', (e) => {
			if (e.button !== 0 || e.target.closest('button')) return;
			e.preventDefault();
			selectPanel(p.i);
			const start = { x: e.clientX, y: e.clientY, l: el.offsetLeft, t: el.offsetTop };
			const cs = S.colSize;
			const ghost = h('<div class="x-snap"></div>');
			el.parentNode.append(ghost);
			el.classList.add('dragging');
			handle.setPointerCapture(e.pointerId);
			let col = p.left;
			let top = p.top;
			const move = (ev) => {
				let nl = start.l + (ev.clientX - start.x);
				let nt = Math.max(0, start.t + (ev.clientY - start.y));
				el.style.left = nl + 'px';
				el.style.right = 'auto';
				el.style.top = nt + 'px';
				const rtl = document.documentElement.dir === 'rtl';
				col = Math.round((rtl ? el.parentNode.clientWidth - nl - el.offsetWidth - GAP / 2 : nl - GAP / 2) / cs);
				col = Math.max(0, Math.min(11, col));
				top = Math.round(nt);
				const r = panelRect({ left: col, top, width: p.width, height: p.height }, cs);
				place(ghost, r);
				paintStatus(`<span><b>${tx('PANEL')}</b> ${p.i + 1}</span><span><b>${tx('POSITION')}</b> ${Math.round(nl)}, ${top}</span><span><b>col</b> ${col + 1}</span>`);
			};
			const up = () => {
				handle.removeEventListener('pointermove', move);
				handle.removeEventListener('pointerup', up);
				handle.removeEventListener('pointercancel', up);
				ghost.remove();
				el.classList.remove('dragging');
				const changed = col !== p.left || top !== p.top;
				p.left = col;
				p.top = top;
				const r = panelRect(p, S.colSize);
				place(el, r);
				growCanvas();
				selectPanel(p.i);
				if (changed) saveLayout();
			};
			handle.addEventListener('pointermove', move);
			handle.addEventListener('pointerup', up);
			handle.addEventListener('pointercancel', up);
		});
	}

	function bindResize(el, grip, p) {
		grip.addEventListener('pointerdown', (e) => {
			if (e.button !== 0) return;
			e.preventDefault();
			e.stopPropagation();
			selectPanel(p.i);
			const start = { x: e.clientX, y: e.clientY, w: el.offsetWidth, h: el.offsetHeight };
			const cs = S.colSize;
			el.classList.add('resizing');
			grip.setPointerCapture(e.pointerId);
			let width = p.width;
			let height = p.height;
			const move = (ev) => {
				const nw = Math.max(cs * 0.6, start.w + (ev.clientX - start.x) * (document.documentElement.dir === 'rtl' ? -1 : 1));
				const nh = Math.max(MIN_H, start.h + (ev.clientY - start.y));
				el.style.width = nw + 'px';
				el.style.height = nh + 'px';
				/* 7.x adjustwidth(): the width snaps to whole columns */
				width = Math.max(1, Math.min(12, Math.ceil((nw + GAP) / cs - 0.15)));
				height = Math.round(nh);
				paintStatus(`<span><b>${tx('PANEL')}</b> ${p.i + 1}</span><span><b>${tx('SIZE')}</b> ${Math.round(nw)}, ${height}</span><span><b>col</b> ${width}</span>`);
			};
			const up = () => {
				grip.removeEventListener('pointermove', move);
				grip.removeEventListener('pointerup', up);
				grip.removeEventListener('pointercancel', up);
				el.classList.remove('resizing');
				const changed = width !== p.width || height !== p.height;
				p.width = width;
				p.height = height;
				const r = panelRect(p, S.colSize);
				el.style.width = r.width + 'px';
				el.style.height = r.height + 'px';
				relayoutPanel(p.i);
				growCanvas();
				selectPanel(p.i);
				if (changed) saveLayout();
			};
			grip.addEventListener('pointermove', move);
			grip.addEventListener('pointerup', up);
			grip.addEventListener('pointercancel', up);
		});
	}

	function growCanvas() {
		const details = $('#details');
		if (!details || !S.canvas) return;
		let bottom = 0;
		$$('.x-panel', details).forEach((el) => { bottom = Math.max(bottom, el.offsetTop + el.offsetHeight); });
		details.style.height = Math.max(bottom + 60, window.innerHeight - 240) + 'px';
	}

	/* 7.x col.php: left[], top[], height[], width[] (+ showhidefilter) */
	const saveLayout = debounce(async () => {
		if (!S.canvas) return;
		const ps = S.canvas.panels;
		try {
			await api('layout_save', { body: {
				left: ps.map((p) => p.left), top: ps.map((p) => p.top), height: ps.map((p) => p.height), width: ps.map((p) => p.width),
				showhidefilter: S.filterOpen ? 'show' : 'hide',
				smartquery_all: S.askAll ? 'true' : 'false',
				ask_model: askModel(), ask_mode: S.askMode || 'chart', ask_tables: (S.askTables || []).join('|'),
			} });
		} catch (e) { errToast(e); }
	}, 250);

	// ------------------------------------------------------ panel actions
	async function addPanel() {
		if (S.route !== '/') { go('/'); setTimeout(addPanel, 600); return; }
		if (!S.canvas) return;
		const ps = S.canvas.panels;
		let bottom = 0;
		ps.forEach((p) => { bottom = Math.max(bottom, p.top + p.height); });
		const p = {
			i: ps.length, title: '', defaultTitle: '', type: '', source: '', status: { kind: 'db-off', connected: false, error: '' },
			left: 0, top: ps.length ? Math.round(bottom + GAP) : 0, width: 4, height: 450, html: '', empty: true, failed: false,
		};
		p.height = blankMaxHeight(p.top);
		/* 8.4 sprint 5: the new panel takes the data connection of the first panel, so it opens in Chart Settings, not in Add Data */
		if (p.i > 0) {
			try { const r = await api('panel_add', { body: { i: p.i } }); if (r && r.status) p.status = r.status; } catch (e) { /* keeps the Add Data state */ }
		}
		ps.push(p);
		const el = buildPanel(p);
		const r = panelRect(p, S.colSize || canvasColSize());
		place(el, r);
		$('#details').append(el);
		growCanvas();
		selectPanel(p.i);
		paintAside();
		el.scrollIntoView({ behavior: 'smooth', block: 'center' });
		saveLayout();
	}

	async function deletePanel(i) {
		const p = S.canvas && S.canvas.panels[i];
		if (!p || i === 0) return;
		const ok = await confirmBox(`${tx('DELETE')} <b>${esc(panelTitle(p) || (strip(t('PANEL')) + ' ' + (i + 1)))}</b>?`, { title: tx('DELETE'), danger: true, ok: tx('DELETE'), icon: ic('delete') });
		if (!ok) return;
		try {
			await api('panel_delete', { body: { col: i } });
			if (S.sel === i) S.sel = Math.max(0, i - 1);
			loadCanvas(true);
		} catch (e) { errToast(e); }
	}

	async function copyPanel(i) {
		try {
			busy(true, tc('DUPLICATE'));
			await api('panel_copy', { body: { col: i } });
			S.sel = S.canvas.panels.length;
			await loadCanvas(true);
			const el = $(`.x-panel[data-i="${S.sel}"]`);
			if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
		} catch (e) { errToast(e); } finally { busy(false); }
	}

	// --------------------------------------------------------------- filter
	function toggleFilter() {
		if (S.route !== '/') { go('/'); return; }
		S.filterOpen = !S.filterOpen;
		paintFilterToggle();
		saveLayout();
	}

	// 8.4 sprint 4 / AI-02: the Insights button just toggles the panel inc/dashboard_dist.php already emits
	// (see that file for why the panel itself isn't built here, and positionInsightsPanel() above for how it
	// ends up placed inside #details) - window.DBInsights is defined there too, so this is a thin wrapper that
	// also keeps the toolbar button's own on/off icon in sync and re-measures the panel's height when it
	// opens/closes (its content, and therefore its height, changes when it's opened).
	function toggleInsights() {
		if (S.route !== '/') { go('/'); return; }
		if (window.DBInsights) { window.DBInsights.toggle(); S.insightsOpen = window.DBInsights.isOpen(); } else { S.insightsOpen = !S.insightsOpen; }
		paintInsightsToggle();
		positionInsightsPanel();
		api('layout_save', { body: { insights: S.insightsOpen ? 'show' : 'hide' } }).catch(errToast);   // 8.4 (BUG-03): kept with the dashboard
	}

	/* 8.4 (BUG-03): a canvas load starts the Insights engine closed; open it again when the dashboard was saved with it on */
	function applyInsightsState() {
		if (!S.insightsOpen || !window.DBInsights || window.DBInsights.isOpen()) { paintInsightsToggle(); return; }
		window.DBInsights.toggle(true);
		paintInsightsToggle();
		positionInsightsPanel();
	}

	function paintInsightsToggle() {
		const tgl = $('.x-toolbar [data-t="insights"]');
		if (!tgl) return;
		const openNow = window.DBInsights ? window.DBInsights.isOpen() : !!S.insightsOpen;
		tgl.classList.toggle('active', openNow);
	}

	/* what-if analysis on / off for this dashboard (Edit menu); off also clears the sliders and the exports leave it out */
	async function toggleWhatif() {
		if (S.route !== '/') { go('/'); return; }
		const on = !(S.canvas && S.canvas.scenario && S.canvas.scenario.enabled === false);
		try {
			await api('layout_save', { body: { whatif: on ? 'off' : 'on' } });
			if (on) await api('scenario', { body: { mode: 'reset' } });
			await loadCanvas(false, true);
		} catch (e) { errToast(e); }
	}

	function paintFilterToggle() {
		const bar = $('#showhide-filterid');
		const tgl = $('.x-toolbar [data-t="filter"]');
		if (tgl) {
			tgl.classList.toggle('active', !!S.filterOpen);
			const ti = $('.x-filter-toggle', tgl);
			if (ti) ti.outerHTML = ic(S.filterOpen ? 'toggle_on' : 'toggle_off', 'x-filter-toggle');
		}
		if (bar) bar.classList.toggle('x-hidden', !S.filterOpen);
	}

	// ------------------------------------------------- cross-filter and slicers (8.3, AN-04)
	/* A click on a bar / slice / point (Chart Settings > On click > Filter other charts) or a slicer panel sets a filter on a column.
	   The server keeps the filters for the session and applies them to every chart that has the column; the canvas is then drawn again. */
	S.xf = [];
	function xfText(v) { return Array.isArray(v) ? v.join(', ') : String(v); }
	function paintXfBar() { /* the filter bar dropdowns are the only filter UI; a click on a chart value toggles silently */ }
	async function xfSend(body) {
		try {
			const r = await api('crossfilter', { body });
			S.xf = r.filters || [];
			paintXfBar();
			await loadCanvas(false, true);
		} catch (e) { errToast(e); }
	}
	window.db_xfilter = (col, value, src) => xfSend({ mode: 'toggle', col, value, src: src == null ? -1 : src });          // a click on a value
	window.db_xfset = (col, values) => xfSend({ mode: 'set', col, values: JSON.stringify(values || []) });

	// ------------------------------------------------- Ask AI panel (8.3, AI-01)
	/* One panel on the right for Smart Query questions and (next step) chart building. Conversation is kept for
	   the open session only (S.askMsgs). Models: Vizora (built in, no key) plus the provider set in Settings. */
	S.askOpen = (() => { try { return localStorage.getItem('db_ask_open') === '1'; } catch (e) { return false; } })();
	S.askMsgs = S.askMsgs || [];

	function askModels() {
		const ai = (S.boot && S.boot.ai) || {};
		const names = { chatgpt: 'OpenAI', gemini: 'Gemini', deepseek: 'DeepSeek', openrouter: 'OpenRouter' };
		const list = [{ id: 'vizora', label: 'Vizora' }];
		if (ai.enable && ai.provider) list.push({ id: ai.provider, label: names[ai.provider] || ai.provider });
		return list;   // real models only; "Add model" is added to the drop-down in paintAsk()
	}

	function askModel() {
		const list = askModels();
		if (S.askModel && list.some((m) => m.id === S.askModel)) return S.askModel;
		return 'vizora';   // Vizora until the user picks another model; the choice is kept with the dashboard
	}

	function toggleAsk() {
		if (S.route !== '/') { go('/'); return; }
		S.askOpen = !S.askOpen;
		try { localStorage.setItem('db_ask_open', S.askOpen ? '1' : '0'); } catch (e) {}
		paintAsk();
		setTimeout(() => window.dispatchEvent(new Event('resize')), 60);   // charts re-fit the narrower canvas
		setTimeout(() => window.dispatchEvent(new Event('resize')), 380);   // and again when the slide has finished
	}

	function paintAsk() {
		const main = $('#x-main');
		if (!main) return;
		const tgl = $('.x-ask-top');
		if (tgl) {
			tgl.classList.toggle('active', !!S.askOpen);
		}
		main.classList.toggle('ask-open', !!S.askOpen);
		let el = $('.x-ask', main);
		if (!S.askOpen) {
			if (el) { el.classList.remove('x-ask-in'); clearTimeout(el._rm); el._rm = setTimeout(() => el.remove(), 340); }   // slides out, then goes
			return;
		}
		const tb = $('.x-toolbar', main);
		if (tb) main.style.setProperty('--tb-h', tb.offsetHeight + 'px');
		if (!el) {
			el = h(`<aside class="x-ask" aria-label="${tx('ASK_AI', 'Ask AI')}">
				<div class="x-ask-head">
					<button class="x-btn x-btn-ghost x-btn-sm x-ask-mode" type="button" data-ask="mode" title="${tx('ASK_AI', 'Ask AI')}"></button>
					<button class="x-btn x-btn-ghost x-btn-sm x-ask-tables" type="button" data-ask="tables" hidden title="${tx('ASK_AI_TABLES', 'Tables')}" aria-label="${tx('ASK_AI_TABLES', 'Tables')}">${ic('table_chart', 'i-sm')}</button>
					<select class="x-input x-ask-model" aria-label="${tx('ASK_AI_MODEL', 'Model')}"></select>
					<button class="x-btn x-btn-ghost x-btn-sm x-icon-only" type="button" data-ask="close" title="${tx('CLOSE')}">${ic('close', 'i-sm')}</button>
				</div>
				<label class="x-ask-all"><input type="checkbox" data-ask="all"> <span>${tx('ASK_AI_ALL', 'Apply to the whole dashboard')}</span></label>
				<div class="x-ask-msgs" aria-live="polite"></div>
				<form class="x-ask-form" autocomplete="off">
					<button class="x-btn x-btn-ghost x-btn-sm x-icon-only" type="button" data-ask="plus" title="${tx('ASK_AI_ADD', 'Add data')}">${ic('add', 'i-sm')}</button>
					<input class="x-input" name="q" type="text" maxlength="500" placeholder="" aria-label="${tx('ASK_AI', 'Ask AI')}">
					<button class="x-btn x-btn-primary x-btn-sm x-icon-only" type="submit" title="${tx('ASK_AI_SEND', 'Send')}">${ic('send', 'i-sm')}</button>
				</form>
			</aside>`);
			main.append(el);
			requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('x-ask-in')));   // slides in
			$('[data-ask="close"]', el).addEventListener('click', toggleAsk);
			$('[data-ask="tables"]', el).addEventListener('click', askTablesOpen);
			askTablesRefresh();
			$('.x-ask-msgs', el).addEventListener('change', (e) => {
				const cb = e.target.closest('input[data-tb]');
				if (!cb) return;
				const set = new Set(S.askTables || []);
				if (cb.checked) set.add(cb.dataset.tb); else set.delete(cb.dataset.tb);
				S.askTables = Array.from(set);
				saveLayout();
				paintAskMsgs();   // every checklist in the conversation shows the same ticks
			});
			$('.x-ask-msgs', el).addEventListener('click', (e) => {
				const ap = e.target.closest('[data-apply]');
				if (ap) {
					const msg = S.askMsgs[+ap.dataset.apply];
					if (!S.askTables || !S.askTables.length) { toast(strip(t('ASK_AI_TABLES_NONE', 'Tick at least one table.'))); return; }
					saveLayout();
					if (msg && msg.pick && msg.pick.q) askSend(msg.pick.q, { ok: true });
					else { S.askApplyOnce = true; S.askMsgs = S.askMsgs.filter((m) => !m.tblBtn); S.askMsgs.push({ r: 'a', t: strip(t('ASK_AI_TABLES_SET', 'Using: {t}')).replace('{t}', S.askTables.join(', ')) }); paintAskMsgs(); }   // Apply closes the list the icon opened
					return;
				}
				const b = e.target.closest('.x-ask-chip');
				if (!b) return;
				if (b.dataset.q) { askSend(b.dataset.q); return; }
				const msg = S.askMsgs[+b.dataset.m];
				const c = msg && msg.chips && msg.chips[+b.dataset.c];
				if (!c) return;
				if (c.action === 'upload') { askUpload(); return; }
				if (c.action === 'db') { go('/data/' + (S.sel || 0)); return; }
				if (c.action === 'upgrade') { window.open(S.boot.license.upgrade, '_blank', 'noopener'); return; }
				if (c.switch) { S.askMode = 'chart'; paintAskMode(); saveLayout(); }   // the request was meant for Create a Chart
				askSend(c.q, { keep: !!c.keep, table: c.table || '', ok: !!c.ok });
			});
			$('[data-ask="all"]', el).addEventListener('change', (e) => { S.askAll = e.target.checked; saveLayout(); });
			$('[data-ask="mode"]', el).addEventListener('click', (e) => {
				const setMode = (m) => () => { S.askMode = m; paintAskMode(); paintAskMsgs(); saveLayout(); };
				menu(e.currentTarget, [
					{ label: strip(t('ASK_AI_MODE_CHART', 'Create a Chart')), icon: ic('bar_chart'), check: S.askMode !== 'query', onClick: setMode('chart') },
					{ label: strip(t('ASK_AI_MODE_QUERY', 'Smart Query')), icon: ic('ask_sparkle'), check: S.askMode === 'query', onClick: setMode('query') },
				]);
			});
			$('[data-ask="plus"]', el).addEventListener('click', (e) => {
				const go2 = () => go('/data/' + (S.sel || 0));   // the data source panel we already have
				menu(e.currentTarget, [
					{ label: strip(t('ASK_AI_UPLOAD', 'Upload an Excel or PDF file')), icon: ic('upload_file'), onClick: askUpload },
					{ label: strip(t('ASK_AI_DB', 'Connect a database')), icon: ic('database'), onClick: go2 },
				]);
			});
			$('.x-ask-model', el).addEventListener('change', (e) => {
				if (e.target.value === '__add') {   // "Add model": the Settings window, where the AI provider and key are set
					e.target.value = askModel();
					showSettings();
					return;
				}
				S.askModel = e.target.value;
				saveLayout();
			});
			$('.x-ask-form', el).addEventListener('submit', (e) => {
				e.preventDefault();
				const inp = e.currentTarget.q;
				const q = inp.value;
				inp.value = '';
				askSend(q);
			});
		}
		clearTimeout(el._rm);
		el.classList.add('x-ask-in');
		const allBox = $('[data-ask="all"]', el);
		if (allBox) allBox.checked = !!S.askAll;
		const sel = $('.x-ask-model', el);
		sel.innerHTML = askModels().map((m) => `<option value="${esc(m.id)}">${esc(m.label)}</option>`).join('')
			+ `<option value="__add">+ ${tx('ASK_AI_ADD_MODEL', 'Add model')}</option>`;
		sel.value = askModel();
		paintAskMode();
		paintAskMsgs();
	}

	/* the button left of the input says which mode is on: Create (a chart) or Query (Smart Query) */
	function paintAskMode() {
		const el = $('.x-ask');
		if (!el) return;
		const q = S.askMode === 'query';
		$('[data-ask="mode"]', el).innerHTML = `${ic(q ? 'ask_sparkle' : 'bar_chart', 'i-sm')}<span>${q ? tx('ASK_AI_BTN_QUERY', 'Query') : tx('ASK_AI_BTN_CHART', 'Create')}</span>${ic('expand_more', 'i-sm')}`;
		const tb0 = $('[data-ask="tables"]', el); if (tb0) tb0.hidden = q || !(S.askTableList || []).length;
		$('.x-ask-form input[name="q"]', el).placeholder = strip(t(q ? 'ASK_AI_PH_QUERY' : 'ASK_AI_PH_CHART', q ? 'Ask a question about your data' : 'Describe the chart you want'));
	}

	async function askExamples(mode) {
		S.askEx = S.askEx || {};
		const key = mode + ':' + (S.state.file || '') + ':' + (S.canvas ? S.canvas.panels.length : 0);
		if (S.askEx.key === key && S.askEx[mode]) return S.askEx[mode];
		if (S.askEx.key !== key) S.askEx = { key };
		try { S.askEx[mode] = ((await api('ask_suggest', { body: { sel: S.sel || 0, mode } })).suggestions || []).slice(0, 5); } catch (e) { S.askEx[mode] = []; }
		return S.askEx[mode];
	}

	function paintAskMsgs() {
		const box = $('.x-ask .x-ask-msgs');
		if (!box) return;
		if (!S.askMsgs.length) {
			const q = S.askMode === 'query';
			const mode = q ? 'query' : 'chart';
			box.innerHTML = `<div class="x-ask-empty">${ic(q ? 'ask_sparkle' : 'bar_chart')}<p>${q ? tx('ASK_AI_HELLO_QUERY', 'Ask a question about the data in your charts, for example the top 5 customers.') : tx('ASK_AI_HELLO_CHART', 'Describe the chart you want, for example a pie chart of Region by Sales.')}</p></div><div class="x-ask-ex"></div>`;
			askExamples(mode).then((ex) => {
				const t0 = $('.x-ask .x-ask-ex');
				if (!t0 || S.askMsgs.length || S.askMode !== (q ? 'query' : 'chart') || !ex.length) return;
				t0.innerHTML = `<p class="x-ask-try">${tx('ASK_AI_TRY', 'Try one of these:')}</p><div class="x-ask-chips">${ex.map((x) => `<button type="button" class="x-ask-chip" data-q="${esc(x)}">${esc(x)}</button>`).join('')}</div>`;
			});
			return;
		}
		box.innerHTML = S.askMsgs.map((m) => m.r === 'u'
			? `<div class="x-ask-msg me">${esc(m.t)}</div>`
			: `<div class="x-ask-msg ai">${m.busy ? `<span class="x-ask-work">${esc(m.t)}<i></i><i></i><i></i></span>` : esc(m.t)}${m.pick ? `<div class="x-ask-tbl">${m.pick.tables.map((n) => `<label><input type="checkbox" data-tb="${esc(n)}"${(S.askTables || []).indexOf(n) >= 0 ? ' checked' : ''}> <span>${esc(n)}</span></label>`).join('')}<i class="x-ask-tbl-br"></i><button type="button" class="x-btn x-btn-primary x-btn-sm" data-apply="${S.askMsgs.indexOf(m)}">${tx('ASK_AI_APPLY', 'Apply')}</button></div>` : ''}${(m.chips || []).length ? `<div class="x-ask-chips">${m.chips.map((c, k) => `<button type="button" class="x-ask-chip" data-m="${S.askMsgs.indexOf(m)}" data-c="${k}">${esc(c.label)}</button>`).join('')}</div>` : ''}</div>`).join('');
		box.scrollTop = box.scrollHeight;
	}

	/* the Tables checklist: only for a database (never for an Excel, CSV or PDF file) */
	async function askTablesRefresh() {
		try {
			const r = await api('ask_tables', { body: { sel: S.sel || 0 } });
			S.askTableList = (r.tables || []);
			const known = new Set(S.askTableList);
			if (S.askTablesSet || (r.active || []).length) {
				if (!S.askTablesSet) { S.askTables = r.active || []; S.askTablesSet = true; }
				S.askTables = (S.askTables || []).filter((n) => known.has(n));
			}
			const b = $('.x-ask [data-ask="tables"]');
			if (b) b.hidden = S.askTableList.length < 1 || S.askMode === 'query';
		} catch (e) { S.askTableList = []; }
		return S.askTableList || [];
	}

	async function askTablesOpen() {
		const open = S.askMsgs.findIndex((m) => m.tblBtn);
		if (open >= 0) { S.askMsgs.splice(open, 1); paintAskMsgs(); return; }   // the icon again hides the list
		const list = await askTablesRefresh();
		if (!list.length) return;
		S.askMsgs.push({ r: 'a', tblBtn: true, t: strip(t('ASK_AI_PICKTABLE_MULTI', 'Tick the tables to use, then press Apply. You can change this at any time.')), pick: { tables: list, q: '' } });
		paintAskMsgs();
	}

	function askErrText(res) {
		if (res.code === 'no_smartquery') return strip(t('ASK_AI_NONE', 'No chart on this dashboard has Smart Query turned on. Turn it on in Chart Settings, then ask again.'));
		if (res.code === 'no_ai') return strip(t('ASK_AI_NOAI', 'No AI model is set up yet. Use Add model to add your key.'));
		if (res.code === 'timeout') return strip(t('ASK_AI_TIMEOUT', 'The AI model did not answer in time. Please try again.')) + (res.message ? ' (' + res.message + ')' : '');
		if (res.code === 'ai_error' && res.message) return strip(t('ASK_AI_ERROR', 'The AI model returned an error:')) + ' ' + res.message;
		return strip(t('ASK_AI_FAIL', 'That did not work. Check your AI settings and try again.'));
	}

	async function askChips(m) {
		try {
			const sg = await api('ask_suggest', { body: { sel: S.sel || 0, mode: S.askMode || 'chart' } });
			m.chips = (sg.suggestions || []).map((x) => ({ label: x, q: x }));
		} catch (e) { /* no suggestions: the message alone is enough */ }
	}

	/* the file browser straight away (Excel, CSV or PDF, 1 MB like the Auto Visualize upload), then the file is connected to the selected panel */
	function askUpload() {
		const inp = document.createElement('input');
		inp.type = 'file';
		inp.accept = '.csv,.xlsx,.pdf';
		inp.addEventListener('change', async () => {
			const f = inp.files && inp.files[0];
			if (!f) return;
			const say = (txt) => { S.askMsgs.push({ r: 'a', t: txt }); paintAskMsgs(); };
			if (!/\.(csv|xlsx|pdf)$/i.test(f.name)) { say(strip(t('ASK_AI_BADEXT', 'Invalid file extension. Please upload CSV, XLSX, or PDF.'))); return; }
			if (f.size > 1024 * 1024) { say(strip(t('ASK_AI_BIG', 'File size exceeds the 1 MB limit. Please upload a smaller file.'))); return; }
			const fd = new FormData();
			fd.append('col', S.sel || 0);
			fd.append('source', 'upload');
			fd.append('rdbms', '');
			fd.append('selectedfile', '');
			fd.append('fileToUpload', f);
			const m = { r: 'a', t: strip(t('ASK_AI_UPLOADING', 'Uploading the file')), busy: true };
			S.askMsgs.push(m);
			paintAskMsgs();
			try {
				const r = await api('ds_save', { body: fd });
				m.busy = false;
				if (r.connected) {
					m.t = strip(r.message || '');
					S.askEx = null; S.askLast = null;
					await loadCanvas(true);
					toast(strip(r.message || ''));
				} else m.t = (strip(r.message || '') + (r.error ? ' ' + r.error : '')).trim() || askErrText({ code: 'error' });
			} catch (e) {
				m.busy = false;
				m.t = askErrText({ code: 'error' });
			}
			paintAskMsgs();
		});
		inp.click();
	}

	async function askSend(q, opt) {
		q = (q || '').trim();
		if (!q) return;
		opt = opt || {};
		S.askMsgs.push({ r: 'u', t: q });
		const m = { r: 'a', t: strip(t('ASK_AI_WORKING', 'Working')), busy: true };
		S.askMsgs.push(m);
		paintAskMsgs();
		const slow = setTimeout(() => { if (m.busy) { m.t = strip(t('ASK_AI_STILL', 'Still working, this can take a moment')); paintAskMsgs(); } }, 8000);
		const model = askModel();
		try {
			// one request decides: a chart to build or change, or a question about the data
			let tabs = opt.table ? [opt.table] : [];
			if (!tabs.length && (S.askMode || 'chart') !== 'query') {
				await askTablesRefresh();   // a file (or no database): nothing to tick, the old behaviour
				if ((S.askTableList || []).length && (S.askTables || []).length) tabs = S.askTables.slice();
			}
			let r;
			const okFlag = (opt.ok || S.askApplyOnce) ? '1' : '';   // tables just chosen with the icon and Apply: the next dashboard prompt uses them without asking again
			S.askApplyOnce = false;
			if (tabs.length > 1) {
				// a dashboard is built from all ticked tables in one request; charts are built one table at a time (a table with no number column is skipped)
				let n = 0, last = null, stop = null, fail = null, done = null;
				const skipped = [];
				for (let ti = 0; ti < tabs.length; ti++) {
					m.t = strip(t('ASK_AI_WORKING', 'Working')) + ' ' + tabs[ti];
					paintAskMsgs();
					const ri = await api('ask_chart', { body: { q, model, mode: 'chart', sel: S.sel || 0, last: '', keep: '1', table: tabs[ti], tables_all: ti === 0 ? tabs.join('|') : '', tables_ok: okFlag } });
					if (ri.ok && ri.intent === 'dashboard') { done = ri; break; }
					if (!ri.ok) {
						if (ri.code === 'no_number' || ri.code === 'no_chart') { skipped.push(tabs[ti]); fail = ri; continue; }
						stop = ri; break;
					}
					n++; last = ri;
				}
				if (done) r = done;
				else if (stop) r = stop;
				else if (n > 0) r = Object.assign({}, last, { multi: n, skipped });
				else r = fail || { ok: false, code: 'no_chart', suggestions: [] };
			} else {
				r = await api('ask_chart', { body: { q, model, mode: S.askMode || 'chart', sel: S.sel || 0, last: S.askLast == null ? '' : S.askLast, keep: opt.keep ? '1' : '', table: opt.table || tabs[0] || '', tables_ok: okFlag } });
			}
			if (!r.ok) {
				if (r.code === 'no_data') {
					m.t = strip(t('ASK_AI_NODATA', 'Connect a database or upload a file first, then ask for a chart.'));
					m.chips = [{ label: strip(t('ASK_AI_UPLOAD', 'Upload an Excel or PDF file')), action: 'upload' }, { label: strip(t('ASK_AI_DB', 'Connect a database')), action: 'db' }];
				} else if (r.code === 'table_ready') {
					m.t = strip(t('ASK_AI_TABLEREADY', 'Using the table {t}. What would you like to create?')).replace('{t}', r.table || '');
					m.chips = (r.suggestions || []).map((x) => ({ label: x, q: x }));
				} else if (r.code === 'pick_table') {
					m.t = strip(t('ASK_AI_PICKTABLE_MULTI', 'Tick the tables to use, then press Apply. You can change this at any time.'));
					m.pick = { tables: r.tables || [], q };
					S.askTableList = r.tables || [];
					const bt = $('.x-ask [data-ask="tables"]'); if (bt) bt.hidden = false;
				} else if (r.code === 'wrong_mode') {
					m.t = strip(t('ASK_AI_WRONGMODE', 'Smart Query only filters the data on your dashboard. To build charts, switch to Create a Chart.'));
					m.chips = [{ label: strip(t('ASK_AI_SWITCH', 'Switch to Create a Chart and run this')), q, switch: true }];
				} else if (r.code === 'dash_confirm') {
					m.t = strip(t('ASK_AI_DASH_CONFIRM', 'This dashboard already has charts. Do you want to clear it and create a new dashboard? Click the prompt below to continue.'));
					m.chips = (r.suggestions || []).map((x) => ({ label: x, q: x, ok: true }));
				} else if (r.code === 'no_chart' || r.code === 'dash_soon' || r.code === 'no_number') {
					m.t = strip(r.code === 'no_number' ? t('ASK_AI_NONUM', 'I could not find a number column to chart. Try one of these:') : r.code === 'dash_soon' ? t('ASK_AI_DASH_SOON', 'Building a whole dashboard from one prompt is coming soon. For now, ask for one chart at a time, for example:') : t('ASK_AI_NOCHART', 'I could not turn that into a chart. Try one of these:'));
					m.chips = (r.suggestions || []).map((x) => ({ label: x, q: x }));
				} else if (r.code === 'paid_type') {
					m.t = strip(t('ASK_AI_PAID', '{type} charts are a paid feature. Please upgrade to create them.')).replace('{type}', r.type || '');
					m.chips = [{ label: strip(t('FREE_SEE_PRICING', 'See pricing')), action: 'upgrade' }].concat((r.suggestions || []).map((x) => ({ label: x, q: x })));
				} else m.t = askErrText(r);
			} else if (r.intent === 'dashboard') {
				S.sel = r.col;
				S.askLast = null;
				await loadCanvas(true);
				m.t = strip(t('ASK_AI_DASH_DONE', 'Dashboard created: {k} KPIs and {c} charts.')).replace('{k}', r.kpis).replace('{c}', r.charts);
				if (r.multi > 1) m.t = strip(t('ASK_AI_TABLES_DONE', 'Dashboard created from {n} tables.')).replace('{n}', r.multi);
				else if (r.capped) m.t += ' ' + strip(t('ASK_AI_DASH_CAP', 'To fit everything on the dashboard I created {n} items (12 is the maximum).')).replace('{n}', r.capped);
				if (r.auto) m.t = strip(t('ASK_AI_DASH_AUTO', "We couldn't match your description to specific columns or chart types, so we generated an auto-dashboard instead.")) + ' ' + m.t;
				if (r.locked && r.locked.length) m.t += ' ' + strip(t('ASK_AI_PAID_DASH', 'Not added (paid feature): {type}. Please upgrade to include them.')).replace('{type}', r.locked.join(', '));
				const el0 = document.querySelector('.x-panel[data-i="' + r.col + '"]');
				if (el0) el0.scrollIntoView({ behavior: 'smooth', block: 'start' });
			} else if (r.intent === 'chart') {
				S.sel = r.col;
				S.askLast = r.col;
				await loadCanvas(true);
				const el = document.querySelector('.x-panel[data-i="' + r.col + '"]');
				if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
				m.t = strip(t(r.mode === 'modify' ? 'ASK_AI_CHART_UPD' : 'ASK_AI_CHART_DONE', r.mode === 'modify' ? 'Updated the chart:' : 'Added a chart:')) + ' ' + (r.summary ? r.summary + ' (' + r.type + ')' : r.type);
				if (r.multi > 1) m.t = strip(t('ASK_AI_TABLES_CHARTS', 'Added {n} charts, one for each ticked table.')).replace('{n}', r.multi);
				if (r.mode === 'modify') m.chips = [{ label: strip(t('ASK_AI_KEEP', 'Keep both charts')), q, keep: true }];
			} else {
				let res = await smartQuery(r.phrase || q, 'vizora');   // every model works the same way: the model only turns the question into a clear request, Vizora applies it
				if (!res.ok && res.code === 'vz_none' && r.phrase && r.phrase !== q) res = await smartQuery(q, 'vizora');   // the model's wording did not match: try the question as typed
				if (res.ok && res.message) {
					const ml = (askModels().find((x) => x.id === model) || {}).label || 'Vizora';
					m.t = (model === 'vizora' ? strip(t('ASK_AI_VZ_DONE', 'Vizora applied:')) : strip(t('ASK_AI_MODEL_DONE', '{m} applied:')).replace('{m}', ml)) + ' ' + res.message + '. ' + strip(t('ASK_AI_RESET', 'Use the refresh button in the filter bar to go back.'));
				}
				else if (res.code === 'vz_none') {
					m.t = strip(t('ASK_AI_VZ_NONE', 'I could not match that to your data. Try one of these:'));
					await askChips(m);
				} else if (res.ok) m.t = strip(t('ASK_AI_DONE', 'Done. The dashboard now shows the result. Use the refresh button in the filter bar to go back.'));
				else m.t = askErrText(res);
			}
			if (r && r.ok && r.skipped && r.skipped.length) m.t += ' ' + strip(t('ASK_AI_TABLES_SKIP', 'Skipped (no number column): {t}.')).replace('{t}', r.skipped.join(', '));
		} catch (e) {
			m.t = askErrText({ code: 'error' });
		}
		clearTimeout(slow);
		m.busy = false;
		paintAskMsgs();
	}

	/* 7.x col.php filter bar: date / number / list filters + Smart Query */
	/* 8.4: "Apply Globally" for the normal filter bar (follow-up to AN-04). Styled and behaves like the toolbar's own
	   Filter button (.x-tool, toggle_on/toggle_off, .active = var(--surface-2) bg): a pill with a label and a toggle
	   icon only — no separate funnel icon on this one, the filter bar already has its own just to the left. */
	function filterAllBox() {
		return `<button type="button" class="x-tool x-filter-all${S.filterAll ? ' active' : ''}" data-filter="all" title="${tx('FILTER_ALL', 'Apply Globally')}"><span class="x-tool-label">${tx('FILTER_ALL', 'Apply Globally')}</span>${ic(S.filterAll ? 'toggle_on' : 'toggle_off', 'x-filter-toggle')}</button>`;
	}
	async function filterAllSend(on) {
		try {
			await api('layout_save', { body: { filter_all: on ? 'true' : 'false' } });
			S.filterAll = on;
			await loadCanvas(true);
		} catch (e) { errToast(e); }
	}

	function renderFilterBar() {
		const bar = $('#showhide-filterid');
		const d = S.canvas;
		paintFilterToggle();
		paintInsightsToggle();   // the DBInsights engine (inc/dashboard_dist.php) re-inits fresh, closed, on every canvas reload
		if (!bar || !d) return;
		const spans = '<span id="defaultfilterid" class="x-filter-spans"><span id="datefilteridshow"></span><span id="numberfilteridshow"></span><span id="filteridshow"></span></span>';
		if (!d.filter.found) {
			bar.innerHTML = `${ic('filter_alt_off', 'x-filter-ico')}${filterAllBox()}<span>${tx('NO_FILTER')} <a href="https://dashboardbuilder.net/apply-filter-to-a-chart" target="_blank" rel="noopener">${tx('HOWTO_APPLY_FILTER')}</a></span><span hidden>${spans}</span>`;
			$('[data-filter="all"]', bar).addEventListener('click', () => filterAllSend(!S.filterAll));
			paintScenario(bar);
			return;
		}
		bar.innerHTML = `${ic('filter_alt', 'x-filter-ico')}
			${filterAllBox()}
			${spans}
			<button class="x-btn x-btn-ghost x-btn-sm x-icon-only" type="button" data-refresh title="${tx('RESET')}">${ic('refresh', 'i-sm')}</button>`;
		$('[data-refresh]', bar).addEventListener('click', () => loadCanvas(true));
		$('[data-filter="all"]', bar).addEventListener('click', () => filterAllSend(!S.filterAll));
		paintScenario(bar);
	}

	// ------------------------------------------------- what-if scenario sliders (8.3, PL-01)
	/* One slider per measure used by the charts (-50% to +100%). The server scales that measure in every chart that uses it
	   (nothing is saved; a normal reload starts again). The section folds up and down inside the filter bar. */
	S.scnOpen = false;
	// 8.4: the what-if box can be dragged by its pill; the place is kept in the browser (localStorage db_scn_pos, shared with the preview and exports); double-click puts it back. Same code as db_scn_drag_js() in inc/dashboard_dist.php
	window.dbScnDrag = window.dbScnDrag || function (box, head) {
		if (!box || !head || box.getAttribute('data-drag')) { return; }
		box.setAttribute('data-drag', '1');
		var K = 'db_scn_pos', sx = 0, sy = 0, ox = 0, oy = 0, moved = false, down = false;
		function place(x, y) {
			var w = box.offsetWidth || 200, h = box.offsetHeight || 36, vw = window.innerWidth, vh = window.innerHeight;
			x = Math.max(4, Math.min(vw - w - 4, x)); y = Math.max(4, Math.min(vh - h - 4, y));
			box.style.left = x + 'px'; box.style.top = y + 'px'; box.style.bottom = 'auto'; box.style.right = 'auto';
			box.classList.toggle('scn-down', y < vh / 2); box.classList.toggle('scn-right', x + 310 > vw);
		}
		function load() { var p = null; try { p = JSON.parse(localStorage.getItem(K) || 'null'); } catch (e) {} if (p && isFinite(p.x) && isFinite(p.y)) { place(p.x, p.y); } }
		function onR() { if (!document.documentElement.contains(box)) { window.removeEventListener('resize', onR); return; } load(); }
		head.style.touchAction = 'none';
		head.addEventListener('pointerdown', function (e) {
			if (e.button !== 0) { return; }
			var r = box.getBoundingClientRect(); sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top; moved = false; down = true;
			try { head.setPointerCapture(e.pointerId); } catch (x) {}
		});
		head.addEventListener('pointermove', function (e) {
			if (!down) { return; }
			var dx = e.clientX - sx, dy = e.clientY - sy;
			if (!moved && Math.abs(dx) + Math.abs(dy) < 5) { return; }
			moved = true; box.classList.add('scn-drag'); place(ox + dx, oy + dy);
		});
		function up() {
			if (!down) { return; }
			down = false; box.classList.remove('scn-drag');
			if (moved) { var r = box.getBoundingClientRect(); try { localStorage.setItem(K, JSON.stringify({ x: Math.round(r.left), y: Math.round(r.top) })); } catch (e) {} }
		}
		head.addEventListener('pointerup', up); head.addEventListener('pointercancel', up);
		box.addEventListener('click', function (e) { if (moved && head.contains(e.target)) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);   // the click that ends a drag does not open or close the box
		head.addEventListener('dblclick', function () { try { localStorage.removeItem(K); } catch (e) {} box.style.left = box.style.top = box.style.bottom = box.style.right = ''; box.classList.remove('scn-down', 'scn-right'); });
		window.addEventListener('resize', onR);
		load();
	};
	function paintScenario(bar) {
		const host = (bar && bar.parentNode) || bar;   // floats at the bottom-left of the page, so it does not live inside the (possibly hidden) filter bar
		$$('.x-scn', host).forEach((o) => o.remove());
		const sc = S.canvas && S.canvas.scenario;
		if (!sc || !sc.measures || !sc.measures.length || sc.enabled === false) return;
		const vals = sc.values || {};
		const act = Object.keys(vals).filter((k) => +vals[k] !== 0).length;
		const wrap = document.createElement('div');
		wrap.className = 'x-scn' + (S.scnOpen ? ' open' : '');
		wrap.innerHTML = `<button type="button" class="x-scn-head" aria-expanded="${S.scnOpen ? 'true' : 'false'}">${ic('tune', 'i-sm')}<b>${esc(t('SCN_TITLE', 'What-if scenario'))}</b>${act ? `<span class="x-scn-badge">${act}</span>` : ''}<span class="x-grow"></span>${ic(S.scnOpen ? 'expand_less' : 'expand_more', 'i-sm')}</button>
			<div class="x-scn-body"><div class="x-scn-inner">${sc.measures.map((m, i) => {
				const v = +vals[m] || 0;
				return `<label class="x-scn-row"><span class="x-scn-name" title="${esc(m)}">${esc(m)}</span><input type="range" min="-50" max="100" step="1" value="${v}" data-scn="${i}"><output>${v > 0 ? '+' : ''}${v}%</output></label>`;
			}).join('')}<button type="button" class="x-btn x-btn-ghost x-btn-sm" data-scn-reset>${ic('restart_alt', 'i-sm')}${esc(t('SCN_RESET', 'Reset scenario'))}</button></div></div>`;
		host.appendChild(wrap);
		$('.x-scn-head', wrap).addEventListener('click', () => { S.scnOpen = !S.scnOpen; wrap.classList.toggle('open', S.scnOpen); const h = $('.x-scn-head', wrap); h.setAttribute('aria-expanded', S.scnOpen ? 'true' : 'false'); $$('svg', h).pop().outerHTML = ic(S.scnOpen ? 'expand_less' : 'expand_more', 'i-sm'); });
		window.dbScnDrag(wrap, $('.x-scn-head', wrap));
		let timer = 0;
		$$('input[data-scn]', wrap).forEach((r) => {
			const out = r.nextElementSibling;
			r.addEventListener('input', () => { const v = +r.value; out.textContent = (v > 0 ? '+' : '') + v + '%'; });
			r.addEventListener('change', () => {
				clearTimeout(timer);
				timer = setTimeout(() => scnSend({ mode: 'set', col: sc.measures[+r.dataset.scn], pct: r.value }), 150);
			});
		});
		$('[data-scn-reset]', wrap).addEventListener('click', () => scnSend({ mode: 'reset' }));
	}
	/* the real values of a changed measure, drawn as a dotted grey line behind the scenario (bar / line / area charts) */
	function scnGhost(tries) {
		const base = S.canvas && S.canvas.scnbase;
		if (!base || !window.DashboardBuilder) return;
		const cols = Object.keys(base);
		if (!cols.length) return;
		let pending = false;
		cols.forEach((c) => {
			const gd = document.getElementById('col' + c);
			if (!gd) return;
			if (!gd.data) { pending = true; return; }
			if (gd.dataset.scnGhost === '1') return;
			const add = [];
			Object.keys(base[c]).forEach((si) => {
				const tr = gd.data[+si], b = base[c][si];
				if (!tr || !b || !b.v || !b.v.length) return;
				const line = { dash: 'dot', width: 2, color: '#94a3b8' };
				const marker = { size: 5, color: '#94a3b8' };
				add.push(b.ax === 'y'
					? { type: 'scatter', mode: 'lines+markers', x: tr.x, y: b.v, name: t('SCN_ACTUAL', 'Actual'), line, marker, showlegend: !add.length }
					: { type: 'scatter', mode: 'lines+markers', x: b.v, y: tr.y, name: t('SCN_ACTUAL', 'Actual'), line, marker, showlegend: !add.length });
			});
			if (add.length) { gd.dataset.scnGhost = '1'; try { DashboardBuilder.addTraces(gd, add); } catch (e) { console.warn(e); } }
		});
		if (pending && (tries || 0) < 6) setTimeout(() => scnGhost((tries || 0) + 1), 500);
	}
	async function scnSend(body) {
		try { await api('scenario', { body }); await loadCanvas(false, true); } catch (e) { errToast(e); }
	}

	/* 7.x filter widgets (generated by the chart engine) */
	function runFilterScripts() {
		const d = S.canvas;
		if (!d || !d.filter.found) return;
		globalEval(d.scripts.NF0);
		globalEval(d.scripts.NF);
		if (window.jQuery && jQuery.fn.selectpicker) { try { jQuery('#filteridshow .selectpicker').selectpicker(); } catch (e) {} }
		if (window.DateRangePicker && $('#datetimerange-input1')) {
			try { paintDateRange(d.daterange || {}); } catch (e) { console.warn(e); }
		}
	}

	/* 8.4 AN-09: the date picker of the filter bar sets a range (and a Day / Week / Month / Quarter / Year grouping) for every chart with a date axis.
	   The server keeps it for the session and applies it to the rows and to the date grouping; the canvas is then drawn again. */
	S.dr = { range: '', group: '' };
	const DR_GROUPS = [['', 'DR_AUTO'], ['DAY', 'DR_DAY'], ['WEEK', 'DR_WEEK'], ['MON', 'DR_MONTH'], ['QTR', 'DR_QUARTER'], ['YEAR', 'DR_YEAR']];
	async function drSend(range, group) {
		try {
			const r = await api('daterange', { body: { range: range || '', group: group || '' } });
			S.dr = { range: (r.daterange && r.daterange.range) || '', group: (r.daterange && r.daterange.group) || '' };
			await loadCanvas(false, true);
		} catch (e) { errToast(e); }
	}
	function paintDateRange(cur) {
		S.dr = { range: cur.range || '', group: cur.group || '' };
		const inp = $('#datetimerange-input1');
		const fmt = (m) => m.format('YYYY-MM-DD');
		const m0 = moment().startOf('day'), m1 = moment().endOf('day');
		const opts = {
			timePicker: false, alwaysShowCalendars: true,
			ranges: {
				[strip(t('DR_ALLTIME'))]: [moment('1900-01-01'), moment().add(50, 'years')],
				[strip(t('TODAY'))]: [m0.clone(), m1.clone()],
				[strip(t('YESTERDAY'))]: [moment().subtract(1, 'days').startOf('day'), moment().subtract(1, 'days').endOf('day')],
				[strip(t('LAST7DAYS'))]: [moment().subtract(6, 'days').startOf('day'), m1.clone()],
				[strip(t('DR_LAST30'))]: [moment().subtract(29, 'days').startOf('day'), m1.clone()],
				[strip(t('THISMONTH'))]: [moment().startOf('month'), moment().endOf('month')],
				[strip(t('DR_THISQTR'))]: [moment().startOf('quarter'), moment().endOf('quarter')],
				[strip(t('DR_THISYEAR'))]: [moment().startOf('year'), moment().endOf('year')],
				[strip(t('DR_LASTYEAR'))]: [moment().subtract(1, 'years').startOf('year'), moment().subtract(1, 'years').endOf('year')],
			},
			locale: { direction: document.documentElement.dir, format: 'YYYY-MM-DD', applyLabel: strip(t('APPLY')), cancelLabel: strip(t('CANCEL')), customRangeLabel: strip(t('CUSTOMRANGE')) },
		};
		const mm = /^(\d{4}-\d{2}-\d{2})?_(\d{4}-\d{2}-\d{2})?$/.exec(S.dr.range);
		if (mm && mm[1] && mm[2]) { opts.startDate = moment(mm[1]); opts.endDate = moment(mm[2]); }
		new DateRangePicker('datetimerange-input1', opts, function (start, end) {
			const all = start.year() < 1950;
			drSend(all ? '' : fmt(start) + '_' + fmt(end), S.dr.group);
		});
		inp.placeholder = strip(t('DR_ALLTIME'));
		if (!(mm && mm[1] && mm[2])) inp.value = '';
		if ($('#dr-group')) return;
		const sel = document.createElement('select');
		sel.id = 'dr-group';
		sel.className = 'x-select x-input-sm';
		sel.title = strip(t('DR_BY'));
		sel.style.cssText = 'margin-inline-start:6px;width:auto';
		sel.innerHTML = DR_GROUPS.map(([v, k]) => `<option value="${v}"${S.dr.group === v ? ' selected' : ''}>${v ? esc(strip(t('DR_BY'))) + ': ' : ''}${esc(strip(t(k)))}</option>`).join('');
		sel.addEventListener('change', () => drSend(S.dr.range, sel.value));
		inp.insertAdjacentElement('afterend', sel);
	}

	/* 7.x col.php: Smart Query answers come from the published dashboard.
	   8.3: returns { ok, code, message } and leaves the canvas alone until there is a real answer */
	async function smartQuery(q, model) {
		if (!q.trim()) return { ok: false, code: 'empty' };
		const ctl = new AbortController();
		const timer = setTimeout(() => ctl.abort(), 75000);
		let note = '';
		try {
			const fd = new FormData();
			fd.append('smart-query', q);
			fd.append('sq-filename', S.state.file || '');
			if (model === 'vizora') fd.append('sq-model', 'vizora');
			if (S.state.page) fd.append('page', S.state.page);
			const r = await fetch(BASE + 'dashboard?fragment=1', { method: 'POST', body: fd, credentials: 'same-origin', headers: { 'X-Requested-With': 'XMLHttpRequest' }, signal: ctl.signal });
			if ((r.headers.get('Content-Type') || '').includes('application/json')) {
				const j = await r.json();
				return { ok: false, code: j.code || 'error', message: j.message || '' };
			}
			const html = await r.text();
			const head = html.slice(0, 3000);
			if (/xdebug-error|<b>Fatal error<\/b>|Fatal error:/i.test(head)) {
				const tmp = document.createElement('div');
				tmp.innerHTML = head;
				return { ok: false, code: /Maximum execution time/i.test(head) ? 'timeout' : 'error', message: (tmp.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 200) };
			}
			if (/alert-danger/.test(head) && !/x-panel|id="col/.test(html)) {   // a provider error shown by the engine
				const tmp = document.createElement('div');
				tmp.innerHTML = head;
				return { ok: false, code: 'ai_error', message: (tmp.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 300) };
			}
			if (model === 'vizora') {
				if (r.headers.get('X-Vizora-Match') !== '1') return { ok: false, code: 'vz_none' };
				note = decodeURIComponent(r.headers.get('X-Vizora-Note') || '');
			}
			const details = $('#details');
			details.style.height = '';
			details.classList.add('x-canvas-view');
			runHtml(details, html);
			return { ok: true, message: note };
		} catch (e) {
			return { ok: false, code: e.name === 'AbortError' ? 'timeout' : 'error', message: e.message || '' };
		} finally { clearTimeout(timer); }
	}

	// ---------------------------------------------------------------- pages
	async function openPage(n) {
		if (S.route !== '/') location.hash = '#/';
		try {
			const r = await api('page', { body: n ? { do: 'open', page: n } : { do: 'main' } });
			setState(r.state);
			S.sel = 0;
			if (S.route === '/') loadCanvas(true);
		} catch (e) { errToast(e); }
	}

	async function addPage() {
		if (S.state.page) return;
		try {
			const r = await api('page', { body: { do: 'add' } });
			setState(r.state);
			S.sel = 0;
			toast(strip(t('PAGE')) + ' ' + r.state.page);
			if (S.route === '/') loadCanvas(true); else go('/');
		} catch (e) { errToast(e); }
	}

	async function deletePage(n) {
		const ok = await confirmBox(esc(strip(t('PAGE_DEL_CONFIRM'))) + ' #' + n, { title: tx('DELETE'), danger: true, ok: tx('DELETE'), icon: ic('delete') });
		if (!ok) return;
		try {
			const r = await api('page', { body: { do: 'delete', page: n } });
			setState(r.state);
			S.sel = 0;
			if (S.route === '/') loadCanvas(true);
		} catch (e) { errToast(e); }
	}

	/* drill-through pages and Smart Query open inside the canvas; "back" returns here */
	function backToCanvas() {
		const details = $('#details');
		if (details) details.classList.remove('x-canvas-view');
		if (S.route === '/') loadCanvas(true); else go('/');
	}

	// ---------------------------------------------------------------- aside
	function paintAside() {
		const a = $('#x-aside');
		if (!a || a.classList.contains('x-hidden')) return;
		const st = S.state || {};
		const ps = (S.canvas && S.canvas.panels) || [];
		let pages = `<div class="x-nav-item x-nav-main${!st.page ? ' active' : ''}" data-page="0" role="button" tabindex="0" title="${tx('MAIN')}">${ic('dashboard', 'i-sm')}<span class="x-nav-text">${tx('MAIN')}</span></div>`;
		for (let i = 1; i <= (st.pages || 0); i++) {
			pages += `<div class="x-nav-item${st.page === i ? ' active' : ''}" data-page="${i}" role="button" tabindex="0" title="${tx('PAGE')} ${i}">${ic('description', 'i-sm')}<span class="x-nav-text">${tx('PAGE')} ${i}</span>
				<span class="x-nav-act"><button class="x-mini" data-delpage="${i}" title="${tx('DELETE')}">${ic('close', 'i-xs')}</button></span></div>`;
		}
		const layers = ps.map((p) => {
			const ttl = panelTitle(p) || (strip(t('PANEL')) + ' ' + (p.i + 1));
			const ok = panelReady(p);
			return `<div class="x-nav-item${p.i === S.sel ? ' active' : ''}" data-panel="${p.i}" role="button" tabindex="0" title="${esc(ttl)}">
				${ic(p.type ? typeIcon(p.type) : 'crop_square', 'i-sm')}<span class="x-nav-text">${esc(ttl)}</span>
				<span class="x-dot ${ok ? 'ok' : (p.status && p.status.error ? 'bad' : '')}" title="${ok ? tx('CONNECTED') : tx('ADDDATA')}"></span></div>`;
		}).join('');
		a.innerHTML = `
			<button type="button" class="x-nav-item x-aside-menu active" data-act="aside" aria-controls="x-aside"></button>
			<div class="x-aside-sec">
				<button type="button" class="x-nav-item x-aside-dt" data-opn title="${tx('ADD_PAGE')}" ${st.page ? 'disabled' : ''}>${ic('alt_route', 'i-sm')}</button>
				<div class="x-aside-title"><span class="x-label">${tx('DRILLTHROUGH')}</span>
					<button class="x-btn x-btn-ghost x-btn-xs x-icon-only" data-addpage title="${tx('ADD_PAGE')}" ${st.page ? 'disabled' : ''}>${ic('add', 'i-sm')}</button></div>
				${pages}
			</div>
			<div class="x-aside-sec">
				<div class="x-aside-title"><span class="x-label">${tx('DASHBOARD')} · ${ps.length}</span>
					<button class="x-btn x-btn-ghost x-btn-xs x-icon-only" data-addpanel title="${tx('ADD_PANEL')}">${ic('add', 'i-sm')}</button></div>
				${layers || `<div class="x-help" style="padding:4px 8px">${tx('HOW_CONNECT_YOUR_DATA')}</div>`}
			</div>
			<div class="x-aside-foot">
				<a class="x-nav-item" href="https://dashboardbuilder.net/documentation" target="_blank" rel="noopener" title="${tx('DOCUMENTAION')}">${ic('menu_book', 'i-sm')}<span class="x-nav-text">${tx('DOCUMENTAION')}</span></a>
				<button class="x-nav-item" data-tour title="${tx('TAKE_A_TOUR')}">${ic('explore', 'i-sm')}<span class="x-nav-text">${tx('TAKE_A_TOUR')}</span></button>
			</div>`;
		$$('[data-page]', a).forEach((n) => {
			const open = (e) => { if (e.target.closest('[data-delpage], [data-act="aside"]')) return; openPage(+n.dataset.page); };
			n.addEventListener('click', open);
			n.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(e); });
		});
		$$('[data-delpage]', a).forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); deletePage(+b.dataset.delpage); }));
		$$('[data-panel]', a).forEach((n) => {
			const i = +n.dataset.panel;
			n.addEventListener('click', () => {
				selectPanel(i);
				const el = $(`.x-panel[data-i="${i}"]`);
				if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
			});
			n.addEventListener('dblclick', () => { const p = S.canvas.panels[i]; go(panelReady(p) ? '/chart/' + i : '/data/' + i); });
			n.addEventListener('keydown', (e) => { if (e.key === 'Enter') n.click(); });
		});
		const ap = $('[data-addpage]', a); if (ap) ap.addEventListener('click', addPage);
		$('[data-addpanel]', a).addEventListener('click', addPanel);
		$('[data-tour]', a).addEventListener('click', () => showTour(false));
		$('[data-act="aside"]', a).addEventListener('click', (e) => { e.stopPropagation(); toggleAside(); });
		$('[data-opn]', a).addEventListener('click', addPage);   // collapsed rail: the drill-through icon adds a drill-through page
		paintAsideToggle();
	}

	// 8.3 DN-02: breadcrumb bar ------------------------------------------------
	function ddPaintBar(col) {
		const state = window.DB_DD && window.DB_DD[col];
		const panel = document.querySelector(`.x-panel[data-i="${col}"]`);
		if (!panel) return;
		const body = panel.querySelector('.x-panel-body');
		if (!body) return;
		let bar = body.querySelector('.x-dd-bar');
		if (!state || !state.crumbs || !state.crumbs.length) {
			if (bar) { bar.remove(); setTimeout(() => relayoutPanel(col), 60); }
			return;
		}
		if (!bar) {
			bar = document.createElement('div');
			bar.className = 'x-dd-bar';
			body.insertBefore(bar, body.firstChild);
		}
		const crumbs = state.crumbs;
		const sep = `<span class="x-dd-sep">${ic('chevron_right', 'i-xs')}</span>`;
		const all = `<button class="x-dd-crumb x-dd-home" data-ddi="-1">${tx('ALL', 'All')}</button>`;
		const middle = crumbs.map((c, i) => `<button class="x-dd-crumb" data-ddi="${i}">${esc(c.value)}</button>`).join(sep);
		bar.innerHTML = `
			<div class="x-dd-crumbs">${all}${sep}${middle}</div>
			<div class="x-dd-actions">
				<button class="x-btn x-btn-ghost x-btn-xs x-dd-up" data-col="${col}" title="${tx('DRILL_UP', 'Up')}">${ic('arrow_upward', 'i-xs')}<span>${tx('DRILL_UP', 'Up')}</span></button>
				<button class="x-btn x-btn-ghost x-btn-xs x-dd-reset" data-col="${col}" title="${tx('RESET', 'Reset')}">${ic('restart_alt', 'i-xs')}<span>${tx('RESET', 'Reset')}</span></button>
			</div>`;
		setTimeout(() => relayoutPanel(col), 60); // 8.3 DN-01: fit the chart to the space left under the bar
		bar.querySelectorAll('.x-dd-crumb').forEach((btn) => {
			btn.addEventListener('click', () => {
				const idx = +btn.dataset.ddi; // -1 = all, 0..n-1 = crumb index
				const st = window.DB_DD[col];
				if (!st) return;
				if (idx === -1) {
					// reset to base
					st.crumbs = [];
					st.level = st.base;
					ddResetServer(col);
				} else {
					// drill back to crumb idx (keep 0..idx, level = crumb[idx+1] or next of crumb[idx])
					const DD_NEXT = { YEAR: 'QTR', QTR: 'MON', MON: 'DAY' };
					st.crumbs = st.crumbs.slice(0, idx + 1);
					st.level = DD_NEXT[st.crumbs[idx].level] || 'DAY';
					if (typeof db_panel_drilldown === 'function') db_panel_drilldown(col, st);
					ddPaintBar(col);
				}
			});
		});
		const upBtn = bar.querySelector('.x-dd-up');
		if (upBtn) upBtn.addEventListener('click', () => {
			const st = window.DB_DD[col];
			if (!st || !st.crumbs.length) return;
			const DD_NEXT = { YEAR: 'QTR', QTR: 'MON', MON: 'DAY' };
			const popped = st.crumbs.pop();
			st.level = popped.level; // go back to that level
			if (!st.crumbs.length) {
				// back to base — server reset then re-render at base
				ddResetServer(col);
			} else {
				if (typeof db_panel_drilldown === 'function') db_panel_drilldown(col, st);
				ddPaintBar(col);
			}
		});
		const resetBtn = bar.querySelector('.x-dd-reset');
		if (resetBtn) resetBtn.addEventListener('click', () => ddResetServer(col));
	}

	async function ddResetServer(col) {
		const st = window.DB_DD && window.DB_DD[col];
		if (st) { st.crumbs = []; st.level = st.base; }
		try {
			const r = await api('drilldown', { body: { col: col, reset: '1' } });
			// re-render panel at base level
			if (typeof db_panel_drilldown === 'function') {
				db_panel_drilldown(col, window.DB_DD[col]);
			}
		} catch (err) { errToast(err); }
		ddPaintBar(col);
	}

	// listen for drill events from dashboard_dist.php click handler
	document.addEventListener('db:drilldown', (e) => {
		const col = e.detail && e.detail.col;
		if (col === undefined || col === null) return;
		ddPaintBar(col);
	});
	document.addEventListener('db:drilldown:done', (e) => {
		const col = e.detail && e.detail.col;
		if (col === undefined || col === null) return;
		ddPaintBar(col);
	});

	// ============================================================== files
	/* a sortable list of stored dashboards (7.x showfiles.php) */
	function fileTable(files, { onPick, onOpen, current }) {
		const wrap = h(`<div class="x-table-wrap" style="max-height:46vh"><table class="x-table x-files">
			<thead><tr><th style="width:36px"></th><th data-k="name" role="button">${tx('FILE_NAME')}</th><th data-k="bytes" role="button" style="width:110px">${tx('SIZE')}</th><th data-k="time" role="button" style="width:190px">${tx('DATE', 'Date')}</th></tr></thead>
			<tbody></tbody></table></div>`);
		const tbody = $('tbody', wrap);
		let sortKey = 'name';
		let dir = 1;
		const paint = () => {
			const rows = files.slice().sort((a, b) => {
				const x = a[sortKey], y = b[sortKey];
				return (typeof x === 'number' ? x - y : String(x).localeCompare(String(y))) * dir;
			});
			if (!rows.length) {
				tbody.innerHTML = `<tr><td colspan="4"><div class="x-empty" style="padding:28px">${ic('folder_off')}<div>${tx('SELECT_FILE')}</div></div></td></tr>`;
				return;
			}
			tbody.innerHTML = rows.map((f) => {
				const icon = f.ext === 'link' ? ic('link') : ic('dashboard');
				const name = f.ext === 'link'
					? `<a href="${esc(f.link)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">${esc(f.name)}</a>${f.by ? ` <span class="x-muted" style="font-size:11px">· ${esc(f.by)}</span>` : ''}`
					: esc(f.name);
				return `<tr data-v="${esc(f.value)}" data-n="${esc(f.name)}" data-e="${esc(f.ext)}" tabindex="0" class="${current && f.name === current && f.ext !== 'link' ? 'cur' : ''}">
					<td style="color:var(--primary-2)">${icon}</td><td><b>${name}</b></td><td class="x-mono" style="font-size:12px">${esc(f.size)}</td><td class="x-muted" style="font-size:12px">${esc(fmtDate(f.time))}</td></tr>`;
			}).join('');
			$$('tr[data-v]', tbody).forEach((tr) => {
				const pick = () => { $$('tr', tbody).forEach((r) => r.classList.remove('active')); tr.classList.add('active'); onPick && onPick(tr.dataset); };
				tr.addEventListener('click', pick);
				tr.addEventListener('dblclick', () => { pick(); onOpen && onOpen(tr.dataset); });
				tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') { pick(); onOpen && onOpen(tr.dataset); } });
			});
		};
		$$('th[data-k]', wrap).forEach((th) => th.addEventListener('click', () => {
			const k = th.dataset.k;
			dir = sortKey === k ? -dir : 1;
			sortKey = k;
			$$('th[data-k]', wrap).forEach((x) => x.removeAttribute('aria-sort'));
			th.setAttribute('aria-sort', dir > 0 ? 'ascending' : 'descending');
			paint();
		}));
		paint();
		return wrap;
	}

	/* after the working dashboard changed (new / open / sample) */
	function afterFileChange(st) {
		setState(st);
		if (isViewer()) { $$('.x-sheet').forEach((s) => s.remove()); openPreview(); return; }   // EN-02: a viewer stays on the read-only view
		S.sel = 0;
		S.askMsgs = [];   // a different dashboard: the Ask AI conversation starts again
		S.askLast = null;
		S.askModel = null; S.askMode = null; S.askEx = null;   // the new dashboard brings its own Ask AI choices
		if (S.askOpen && typeof paintAskMsgs === 'function') paintAskMsgs();
		if (S.route === '/') loadCanvas(true); else go('/');
		[400, 1300].forEach((ms) => setTimeout(() => window.dispatchEvent(new Event('resize')), ms));   // the charts re-fit once the dialog has closed (a first KPI could keep a narrow, shifted plot)
	}

	async function fileNew() {
		const ok = await confirmBox(esc(strip(t('SURE_NEW_DASHBOARD'))), { title: tx('OPEN_NEW_DASHBOARD'), icon: ic('note_add'), ok: tx('CONFIRM_YES') });
		if (!ok) return;
		try {
			const r = await api('file_new', { body: {} });
			afterFileChange(r.state);
		} catch (e) { errToast(e); }
	}

	async function fileClearData() {
		const ok = await confirmBox(esc(tx('CLEAR_DATA')) + '?', { title: tx('CLEAR_DATA'), danger: true, ok: tx('CLEAR_DATA'), icon: ic('backspace') });
		if (!ok) return;
		try {
			const r = await api('file_clear', { body: {} });
			afterFileChange(r.state);
		} catch (e) { errToast(e); }
	}

	async function fileOpen() {
		let d;
		try { busy(true, tc('OPEN')); d = await api('files', { query: { type: 'open' } }); } catch (e) { errToast(e); return; } finally { busy(false); }
		let picked = null;
		const body = h(`<div class="x-col" style="gap:12px">
			<div class="x-row" style="gap:8px"><span class="x-label">${tx('FILE_NAME')}:</span><b class="x-picked" style="color:var(--primary)">—</b></div>
			<div class="x-search">${ic('search', 'i-sm')}<input class="x-input x-input-sm" type="search" placeholder="${tx('SEARCH', 'Search')}" aria-label="${tx('SEARCH', 'Search')}"></div>
		</div>`);
		let table;
		const doOpen = async () => {
			if (!picked) { $('.x-picked', body).innerHTML = `<span style="color:var(--danger)">${tx('SELECT_FILE')}</span>`; return; }
			const btn = $('[data-ok]', m.el);
			setBtnBusy(btn, true);
			try {
				const r = await api('file_open', { body: { file: picked.v } });
				if (r.redirect) { m.close(); window.open(r.redirect, '_blank', 'noopener'); return; }
				m.close();
				afterFileChange(r.state);
				toast(strip(t('OPEN')) + ': ' + picked.n);
			} catch (e) { errToast(e); setBtnBusy(btn, false); }
		};
		const mkTable = (list) => fileTable(list, {
			current: d.current,
			onPick: (row) => { picked = row; $('.x-picked', body).textContent = row.n; },
			onOpen: (row) => { picked = row; doOpen(); },
		});
		table = mkTable(d.files);
		body.append(table);
		$('input[type=search]', body).addEventListener('input', (e) => {
			const q = e.target.value.trim().toLowerCase();
			const nt = mkTable(d.files.filter((f) => !q || f.name.toLowerCase().includes(q)));
			table.replaceWith(nt);
			table = nt;
		});
		const m = modal({
			title: tx('FILE_OPEN'), icon: ic('folder_open'), size: 'lg', body,
			foot: `<button class="x-btn" data-close>${tx('CANCEL')}</button><button class="x-btn x-btn-primary" data-ok>${ic('folder_open', 'i-sm')}${tx('OPEN')}</button>`,
		});
		$('[data-ok]', m.el).addEventListener('click', doOpen);
	}

	async function fileSave() {
		try {
			busy(true, tc('SAVE'));
			const r = await api('file_save', { body: {} });
			busy(false);
			if (r.needName) { fileSaveAs(); return; }
			setState(r.state);
			toast(strip(t('SAVE')) + ': ' + (r.state.file || ''));
		} catch (e) { busy(false); errToast(e); }
	}

	async function fileSaveAs() {
		let d;
		try { busy(true, tc('SAVEAS')); d = await api('files', { query: { type: 'save' } }); } catch (e) { errToast(e); return; } finally { busy(false); }
		const body = h(`<form class="x-col" style="gap:12px" autocomplete="off" novalidate>
			<div class="x-field"><label for="sv-name">${tx('FILE_NAME')}</label>
				<input class="x-input" id="sv-name" name="filename" placeholder="Dashboard Name" maxlength="120" value="${esc(S.state.file || '')}" required autofocus>
				<div class="x-err" hidden>${tx('ENTER_FILE_NAME')}</div></div>
		</form>`);
		const inp = $('#sv-name', body);
		body.append(fileTable(d.files, {
			current: d.current,
			onPick: (row) => { inp.value = row.n; },
			onOpen: (row) => { inp.value = row.n; doSave(); },
		}));
		const doSave = async () => {
			const name = inp.value.trim();
			const err = $('.x-err', body);
			if (!name) { err.hidden = false; inp.focus(); return; }
			err.hidden = true;
			const btn = $('[data-ok]', m.el);
			setBtnBusy(btn, true);
			try {
				const r = await api('file_saveas', { body: { filename: name } });
				m.close();
				setState(r.state);
				toast(strip(t('SAVE')) + ': ' + r.state.file);
			} catch (e) { errToast(e); setBtnBusy(btn, false); }
		};
		body.addEventListener('submit', (e) => { e.preventDefault(); doSave(); });
		const m = modal({
			title: tx('FILE') + ' ' + tx('SAVE'), icon: ic('save_as'), size: 'lg', body,
			foot: `<button class="x-btn" data-close>${tx('CANCEL')}</button><button class="x-btn x-btn-primary" data-ok>${ic('save', 'i-sm')}${tx('SAVE')}</button>`,
		});
		$('[data-ok]', m.el).addEventListener('click', doSave);
		setTimeout(() => { inp.focus(); inp.select(); }, 40);
	}

	async function loadSample() {
		try {
			busy(true, tc('SAMPLE_DATA'));
			const r = await api('sample_load', { body: {} });
			afterFileChange(r.state);
		} catch (e) { errToast(e); } finally { busy(false); }
	}


	// ============================================================ shared source step (8.4): Connect your data and Profile data
	const SRC_EXT = ['csv', 'xlsx', 'xls', 'pdf'];
	const srcExtOf = (n) => String(n || '').split('.').pop().toLowerCase();
	const srcIcon = (n) => ic(srcExtOf(n) === 'pdf' ? 'picture_as_pdf' : 'table_chart', 'i-sm');
	/* the step bar at the top of both dialogs: 1 Source, 2 ... */
	function srcSteps(cur, labels) {
		return `<ol class="x-src-steps" aria-label="${esc(strip(t('TPL_STEPS', 'Steps')))}">${labels.map((l, i) => `<li class="${i + 1 === cur ? 'on' : (i + 1 < cur ? 'done' : '')}"${i + 1 === cur ? ' aria-current="step"' : ''}><b>${i + 1}</b><span>${esc(l)}</span></li>`).join('')}</ol>`;
	}
	/* st: { mode:'file'|'db', files:[{file,ext}], up:File|null, sel:'', tables:null|[...], tname:'', chosen:[], note:'', connect:false }
	   The same drag and drop area, file list and table chips for both dialogs. onMode() / onConnect() let the caller react. */
	function srcPick(host, st, cb) {
		cb = cb || {};
		const S = (k, fb) => esc(strip(t(k, fb)));
		const files = (st.files || []).filter((f) => SRC_EXT.includes(f.ext));
		const picked = st.up ? st.up.name : st.sel;
		host.innerHTML = `<div class="x-src-seg" role="group" aria-label="${S('TPL_STEP_FILE')}">
				<button type="button" data-m="file" aria-pressed="${st.mode === 'file'}" class="${st.mode === 'file' ? 'on' : ''}">${ic('upload_file', 'i-sm')}${S('TPL_SRC_FILE')}</button>
				<button type="button" data-m="db" aria-pressed="${st.mode === 'db'}" class="${st.mode === 'db' ? 'on' : ''}">${ic('database', 'i-sm')}${S('TPL_SRC_DB')}</button></div>
			${st.mode === 'file' ? `<label class="x-src-drop" tabindex="0">${ic('upload_file')}<b>${S('CHOOSE_FILES')}</b><span>${S('DRAG_DROP')}</span><small>${S('SRC_FORMATS', 'CSV, Excel or PDF')}</small><input type="file" accept=".csv,.xlsx,.xls,.pdf" data-up></label>
				${picked ? `<div class="x-src-picked">${srcIcon(picked)}<span>${esc(picked)}</span><button type="button" class="x-btn x-btn-ghost x-icon-only x-btn-sm" data-clear aria-label="${S('SRC_CLEAR', 'Clear')}">${ic('close', 'i-sm')}</button></div>` : ''}
				${files.length ? `<div class="x-src-list-head"><span>${S('TPL_YOUR_FILES')}</span><input type="search" class="x-input x-input-sm" data-q placeholder="${S('SRC_SEARCH', 'Search files')}" aria-label="${S('SRC_SEARCH', 'Search files')}"></div>
				<div class="x-src-list" role="listbox">${files.map((f) => `<button type="button" role="option" class="x-src-file${!st.up && st.sel === f.file ? ' on' : ''}" data-f="${esc(f.file)}" aria-selected="${!st.up && st.sel === f.file}">${srcIcon(f.file)}<span>${esc(f.file)}</span><em>${esc(f.ext)}</em></button>`).join('')}</div>` : ''}`
			: `<p class="x-src-note">${esc(st.note || strip(t('TPL_DB_USING')))}</p>
				${st.connect ? `<button class="x-btn x-btn-primary" type="button" data-conn>${ic('database', 'i-sm')}${S('TPL_DB_CONNECT')}</button>` : ''}
				${st.tables ? `<div class="x-src-list-head"><span>${S('TPL_DB_TABLES')}${st.tname ? ' · ' + esc(st.tname) : ''}</span><button type="button" class="x-btn x-btn-ghost x-btn-sm" data-all>${S('SRC_SELECT_ALL', 'Select all')}</button></div>
				<div class="x-src-tables">${st.tables.map((n) => `<label class="x-src-table"><input type="checkbox" value="${esc(n)}"${st.chosen.includes(n) ? ' checked' : ''}><span>${esc(n)}</span></label>`).join('')}</div>` : ''}`}`;
		$$('[data-m]', host).forEach((b) => b.addEventListener('click', () => { if (st.mode === b.dataset.m) return; st.mode = b.dataset.m; st.tables = null; st.chosen = []; st.note = ''; st.connect = false; srcPick(host, st, cb); cb.onMode && cb.onMode(); }));
		const up = $('[data-up]', host), drop = $('.x-src-drop', host);
		const take = (f) => { if (!f) return; if (!SRC_EXT.includes(srcExtOf(f.name))) { errToast(new Error(strip(t('INVALID_FILE', 'Invalid file')))); return; } st.up = f; st.sel = ''; srcPick(host, st, cb); };
		if (up) up.addEventListener('change', () => take(up.files[0]));
		if (drop) {
			['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
			['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
			drop.addEventListener('drop', (e) => take(e.dataTransfer && e.dataTransfer.files[0]));
			drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); up.click(); } });
		}
		const clr = $('[data-clear]', host); if (clr) clr.addEventListener('click', () => { st.up = null; st.sel = ''; srcPick(host, st, cb); });
		$$('.x-src-file', host).forEach((b) => b.addEventListener('click', () => { st.sel = b.dataset.f; st.up = null; srcPick(host, st, cb); }));
		const q = $('[data-q]', host); if (q) q.addEventListener('input', () => { const v = q.value.toLowerCase(); $$('.x-src-file', host).forEach((b) => { b.hidden = !!v && !b.dataset.f.toLowerCase().includes(v); }); });
		$$('.x-src-table input', host).forEach((c) => c.addEventListener('change', () => { st.chosen = $$('.x-src-table input:checked', host).map((x) => x.value); }));
		const all = $('[data-all]', host); if (all) all.addEventListener('click', () => { const on = st.chosen.length < st.tables.length; st.chosen = on ? st.tables.slice() : []; $$('.x-src-table input', host).forEach((c) => { c.checked = on; }); });
		const cn = $('[data-conn]', host); if (cn) cn.addEventListener('click', (e) => cb.onConnect && cb.onConnect(e));
	}

	// ============================================================ data profile (8.4 DP-01)
	/* Edit > Profile data: what a file or a database table holds, column by column */
	async function showProfile() {
		let files = [];
		try { files = (await api('ds_files')).files; } catch (e) { errToast(e); return; }
		const body = h('<div class="x-src-body"></div>');
		const m = modal({ title: strip(t('DP_TOOL')), icon: ic('table_chart'), size: 'lg', body, foot: '' });
		const foot = m.foot;
		const S = (k) => strip(t(k));
		const st = { mode: 'file', files, up: null, sel: '', tables: null, tname: '', chosen: [], note: '', connect: false };
		const steps = (n) => srcSteps(n, [S('SRC_STEP_SOURCE'), S('DP_RUN')]);
		const pick = () => {
			body.innerHTML = `${steps(1)}<p class="x-src-intro">${esc(S('DP_INTRO'))}</p><div data-host></div>`;
			srcPick($('[data-host]', body), st);
			foot.innerHTML = `<button class="x-btn" data-close>${tx('CLOSE')}</button><button class="x-btn x-btn-primary" data-go>${ic('table_chart', 'i-sm')}${esc(S('DP_RUN'))}</button>`;
			$('[data-close]', foot).addEventListener('click', () => m.close());
			$('[data-go]', foot).addEventListener('click', async (e) => {
				if (st.mode === 'file' && !st.sel && !st.up) { errToast(new Error(S('TPL_NO_FILE'))); return; }
				if (st.mode === 'db' && st.tables && !st.chosen.length) { errToast(new Error(S('TPL_DB_PICK'))); return; }
				const fd = new FormData(); fd.append('mode', st.mode);
				if (st.mode === 'db') { fd.append('dp_tables', '1'); if (st.chosen.length) fd.append('tables', JSON.stringify(st.chosen)); }
				else if (st.up) fd.append('fileToUpload', st.up); else fd.append('selectedfile', st.sel);
				setBtnBusy(e.currentTarget, true);
				try {
					const r = await api('data_profile', { body: fd });
					if (st.mode === 'db' && r.connected === false) { st.note = S('TPL_DB_NONE'); pick(); return; }
					if (st.mode === 'db' && r.tables) { st.tables = r.tables; st.tname = r.name || ''; pick(); return; }
					show(r);
				} catch (err) { setBtnBusy(e.currentTarget, false); errToast(err); }
			});
		};
		const fmt = (v) => (typeof v === 'number' ? v.toLocaleString(undefined, { maximumFractionDigits: 4 }) : esc(v));
		const kind = { date: S('TPL_K_DATE'), number: S('TPL_K_NUMBER'), string: S('TPL_K_TEXT') };
		const kindIc = { date: ic('event', 'i-sm'), number: '#', string: 'Aa' };
		const flagTx = { empty: 'DP_F_EMPTY', constant: 'DP_F_CONST', unique: 'DP_F_UNIQUE', highmissing: 'DP_F_HIGH', mixed: 'DP_F_MIXED' };
		const colRow = (c, p) => {
			const pct = p.profiled ? Math.round((c.missing / p.profiled) * 1000) / 10 : 0;
			let det = '';
			if (c.type === 'number' && c.min !== undefined) det = `<span><i>${esc(S('DP_MIN'))}</i> ${fmt(c.min)}</span><span><i>${esc(S('DP_MAX'))}</i> ${fmt(c.max)}</span><span><i>${esc(S('AVERAGE'))}</i> ${fmt(c.avg)}</span><span><i>${esc(S('DP_MEDIAN'))}</i> ${fmt(c.median)}</span>`;
			else if (c.type === 'date' && c.min !== undefined) det = `<span>${esc(c.min)} → ${esc(c.max)}</span>`;
			else if (c.top) det = c.top.map((x) => `<span>${esc(x[0].length > 22 ? x[0].slice(0, 22) + '…' : x[0])} <i>${x[1]}</i></span>`).join('');
			const fl = (c.flags || []).map((f) => `<em class="x-prof-flag${f === 'highmissing' || f === 'empty' || f === 'mixed' ? ' warn' : ''}">${esc(S(flagTx[f]))}</em>`).join('');
			return `<div class="x-prof-row"><div class="x-prof-name"><span class="x-prof-type" title="${esc(kind[c.type] || c.type)}">${kindIc[c.type] || 'Aa'}</span><b>${esc(c.name)}</b>${fl}</div>
				<div class="x-prof-miss" title="${esc(S('DP_MISSING'))}: ${c.missing} (${pct}%)"><div><i style="width:${Math.min(100, pct)}%" class="${pct >= 30 ? 'warn' : ''}"></i></div><small>${pct}%</small></div>
				<div class="x-prof-dist" title="${esc(S('DP_DISTINCT'))}">${c.distinct.toLocaleString()}<small>${esc(S('DP_DISTINCT'))}</small></div>
				<div class="x-prof-det">${det}</div></div>`;
		};
		const card = (label, val, warn) => `<div class="x-prof-card${warn ? ' warn' : ''}"><small>${esc(label)}</small><b>${val}</b></div>`;
		const mini = (p) => `<div class="x-prof-scroll"><table class="x-table"><thead><tr>${p.names.map((n) => `<th>${esc(n)}</th>`).join('')}</tr></thead><tbody>${p.sample.map((row) => `<tr>${row.map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
		const show = (r) => {
			body.innerHTML = steps(2) + r.profiles.map((p) => `<section class="x-prof"><h3>${esc(r.name)}${p.table ? ` <span>· ${esc(p.table)}</span>` : ''}</h3>
				<div class="x-prof-cards">${card(S('DP_ROWS'), fmt(p.rows))}${card(S('DP_COLUMNS'), p.columns)}${card(S('DP_COMPLETE'), p.complete + '%', p.complete < 90)}${card(S('DP_DUPS'), fmt(p.duplicates), p.duplicates > 0)}</div>
				${p.sampled ? `<p class="x-src-note">${esc(S('DP_SAMPLED').replace('{n}', p.profiled.toLocaleString()).replace('{m}', p.rows.toLocaleString()))}</p>` : ''}
				<div class="x-prof-cols">${p.cols.map((c) => colRow(c, p)).join('')}</div>
				${p.duplicates && p.dupExample.length ? `<h4>${esc(S('DP_DUP_EX'))}</h4><div class="x-prof-scroll"><table class="x-table"><tbody>${p.dupExample.map((row) => `<tr>${row.map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : ''}
				<h4>${esc(S('DP_SAMPLE'))}</h4>${mini(p)}</section>`).join('');
			foot.innerHTML = `<button class="x-btn" data-back>${tx('TPL_BACK')}</button><button class="x-btn x-btn-primary" data-close>${tx('CLOSE')}</button>`;
			$('[data-back]', foot).addEventListener('click', () => pick());
			$('[data-close]', foot).addEventListener('click', () => m.close());
		};
		pick();
	}

	// ============================================================ templates (8.4 MK-09)
	/* a small drawing of one panel (KPI tile, line, area, bars or donut) from the template's own sample numbers */
	function tplMini(p) {
		const v = p.v.map(Number), n = v.length, c = p.c || '#5046b8';
		const mx = Math.max(...v, 1), mn = Math.min(...v, 0);
		const W = 100, H = 60;
		const y = (x) => H - 6 - ((x - mn) / ((mx - mn) || 1)) * (H - 14);
		let g = '';
		if (p.t === 'kpichart') {
			const pts = v.map((x, i) => (n > 1 ? (i / (n - 1)) * W : 0) + ',' + (H - 4 - ((x - mn) / ((mx - mn) || 1)) * 16)).join(' ');
			const kv = p.f === 'COUNT' ? n : (p.f === 'AVG' ? v.reduce((a, b) => a + b, 0) / n : p.f === 'MAX' ? mx : p.f === 'MIN' ? Math.min(...v) : v.reduce((a, b) => a + b, 0));
			return `<div class="x-tpl-kpi"><small>${esc(p.title)}</small><b>${esc(p.pre)}${esc(kv.toLocaleString(undefined, { maximumFractionDigits: 1, notation: kv >= 100000 ? 'compact' : 'standard' }))}${esc(p.suf)}</b><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="${c}" stroke-width="2" vector-effect="non-scaling-stroke"/></svg></div>`;
		}
		if (p.t === 'donut') {
			const tot = v.reduce((a, b) => a + b, 0) || 1, cols = ['#5046b8', '#1d9e75', '#378add', '#d4537e', '#e0a030', '#7f77dd'];
			let a0 = -Math.PI / 2;
			v.forEach((x, i) => {
				const a1 = a0 + (x / tot) * Math.PI * 2, big = a1 - a0 > Math.PI ? 1 : 0;
				const pt = (a, r) => (50 + r * Math.cos(a)).toFixed(2) + ',' + (30 + r * Math.sin(a)).toFixed(2);
				g += `<path d="M${pt(a0, 26)} A26 26 0 ${big} 1 ${pt(a1, 26)} L${pt(a1, 15)} A15 15 0 ${big} 0 ${pt(a0, 15)}Z" fill="${cols[i % cols.length]}"/>`;
				a0 = a1;
			});
		} else if (p.t === 'stack' && p.ex && p.ex.series) {
			const S = p.ex.series, K = (p.l || []).length || 1, bw = (W - 8) / K, cols = ['#5046b8', '#7f77dd', '#1d9e75', '#378add', '#e0a030'];
			const tots = (p.l || []).map((_, k) => S.reduce((a, s2) => a + Number(s2[1][k] || 0), 0)), top = Math.max(...tots, 1);
			(p.l || []).forEach((_, k) => { let yb = H - 4; S.forEach((s2, si) => { const h2 = (Number(s2[1][k] || 0) / top) * (H - 12); yb -= h2; g += `<rect x="${4 + k * bw + bw * .15}" y="${yb}" width="${bw * .7}" height="${Math.max(.5, h2)}" fill="${cols[si % cols.length]}"/>`; }); });
		} else if (p.t === 'box') {
			const grp = {}; (p.l || []).forEach((k, i) => { (grp[k] = grp[k] || []).push(Number(v[i])); });
			const ks = Object.keys(grp), all = v, hi = Math.max(...all, 1), K = ks.length || 1, bw = (W - 8) / K;
			const q = (a, f) => { const i = (a.length - 1) * f, lo = Math.floor(i); return a[lo] + (a[Math.min(lo + 1, a.length - 1)] - a[lo]) * (i - lo); };
			const yy = (x) => H - 5 - (x / hi) * (H - 12);
			ks.forEach((k, i) => { const a = grp[k].sort((x1, x2) => x1 - x2), cx = 4 + i * bw + bw / 2, w2 = bw * .55;
				g += `<line x1="${cx}" x2="${cx}" y1="${yy(a[a.length - 1])}" y2="${yy(a[0])}" stroke="${c}" stroke-width="1" vector-effect="non-scaling-stroke"/><rect x="${cx - w2 / 2}" y="${yy(q(a, .75))}" width="${w2}" height="${Math.max(1.5, yy(q(a, .25)) - yy(q(a, .75)))}" fill="${c}" opacity=".45" stroke="${c}" vector-effect="non-scaling-stroke"/><line x1="${cx - w2 / 2}" x2="${cx + w2 / 2}" y1="${yy(q(a, .5))}" y2="${yy(q(a, .5))}" stroke="${c}" stroke-width="2" vector-effect="non-scaling-stroke"/>`; });
		} else if (p.t === 'pareto') {
			const bw = (W - 8) / n, tot = v.reduce((a, b) => a + b, 0) || 1; let cum = 0; const pts = [];
			v.forEach((x, i) => { const bh = Math.max(2, (x / mx) * (H - 14)); g += `<rect x="${4 + i * bw + bw * .15}" y="${H - 4 - bh}" width="${bw * .7}" height="${bh}" rx="1" fill="${c}"/>`; cum += x; pts.push((4 + i * bw + bw / 2) + ',' + (H - 4 - (cum / tot) * (H - 12))); });
			g += `<polyline points="${pts.join(' ')}" fill="none" stroke="#d4537e" stroke-width="1.6" vector-effect="non-scaling-stroke"/>`;
		} else if (p.t === 'histogram') {
			const bins = (p.ex && p.ex.bins) || 6, lo = Math.min(...v), hi2 = Math.max(...v), st = ((hi2 - lo) || 1) / bins, cnt = new Array(bins).fill(0);
			v.forEach((x) => { cnt[Math.min(bins - 1, Math.floor((x - lo) / st))]++; });
			const cm = Math.max(...cnt, 1), bw = (W - 8) / bins;
			cnt.forEach((k, i) => { const bh = Math.max(1, (k / cm) * (H - 10)); g += `<rect x="${4 + i * bw + 1}" y="${H - 4 - bh}" width="${bw - 2}" height="${bh}" fill="${c}"/>`; });
		} else if (p.t === 'bubble' && p.ex && p.ex.xs) {
			const xs = p.ex.xs.map(Number), sz = p.ex.sz.map(Number), xm = Math.max(...xs, 1), sm = Math.max(...sz, 1), cols = ['#5046b8', '#1d9e75', '#378add', '#d4537e', '#e0a030'];
			xs.forEach((x, i) => { g += `<circle cx="${8 + (x / xm) * (W - 22)}" cy="${y(v[i])}" r="${3 + Math.sqrt(sz[i] / sm) * 8}" fill="${cols[i % cols.length]}" opacity=".6"/>`; });
		} else if (p.t === 'heatmap' && p.ex && p.ex.l2) {
			const xs = [...new Set(p.l)], ys = [...new Set(p.ex.l2)], cw = (W - 8) / xs.length, rh = (H - 8) / ys.length, lo = Math.min(...v), hi3 = Math.max(...v);
			v.forEach((x, i) => { const t2 = (x - lo) / ((hi3 - lo) || 1); g += `<rect x="${4 + xs.indexOf(p.l[i]) * cw + .8}" y="${4 + ys.indexOf(p.ex.l2[i]) * rh + .8}" width="${cw - 1.6}" height="${rh - 1.6}" rx="1.5" fill="${c}" opacity="${(.15 + t2 * .85).toFixed(2)}"/>`; });
		} else if (p.t === 'charttable' && p.ex && p.ex.cols) {
			const C = p.ex.cols, rows = (C[0][1] || []).length, cw = (W - 8) / C.length, rh = (H - 8) / (rows + 1);
			g += `<rect x="4" y="4" width="${W - 8}" height="${rh}" fill="${c}" opacity=".85"/>`;
			for (let r = 0; r < rows; r++) { if (r % 2) g += `<rect x="4" y="${4 + (r + 1) * rh}" width="${W - 8}" height="${rh}" fill="${c}" opacity=".08"/>`; C.forEach((col, k) => { g += `<rect x="${4 + k * cw + 2}" y="${4 + (r + 1) * rh + rh * .3}" width="${cw * (k ? .5 : .75)}" height="${rh * .35}" rx=".8" fill="#888" opacity=".45"/>`; }); }
		} else if (p.t === 'bar') {
			const bw = (W - 8) / n;
			v.forEach((x, i) => {
				if (p.o === 'h') { const rh = (H - 8) / n; g += `<rect x="4" y="${4 + i * rh + 1.5}" width="${Math.max(2, (x / mx) * (W - 10))}" height="${Math.max(2, rh - 3)}" rx="1.5" fill="${c}"/>`; }
				else { const bh = Math.max(2, (x / mx) * (H - 10)); g += `<rect x="${4 + i * bw + bw * .15}" y="${H - 4 - bh}" width="${bw * .7}" height="${bh}" rx="1.5" fill="${c}"/>`; }
			});
		} else {
			const pts = v.map((x, i) => ((n > 1 ? (i / (n - 1)) * (W - 8) : 0) + 4) + ',' + y(x));
			if (p.t === 'area') g += `<polygon points="4,${H - 4} ${pts.join(' ')} ${W - 4},${H - 4}" fill="${c}" opacity=".22"/>`;
			g += `<polyline points="${pts.join(' ')}" fill="none" stroke="${c}" stroke-width="2" vector-effect="non-scaling-stroke"/>`;
		}
		return `<div class="x-tpl-chart"><small>${esc(p.title)}</small><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${g}</svg></div>`;
	}

	/* the whole dashboard as boxes placed on the 12 column grid (heights scaled down) */
	function tplLayout(t, scale, wide) {
		const bottom = Math.max(...t.panels.map((p) => p.top + p.h));
		if (wide) return `<div class="x-tpl-canvas x-tpl-wide">${t.panels.map((p) =>
			`<div class="x-tpl-box" style="left:${(p.col / 12) * 100}%;width:${(p.w / 12) * 100}%;top:${(p.top / bottom) * 100}%;height:${(p.h / bottom) * 100}%"><div>${tplMini(p)}</div></div>`).join('')}</div>`;
		return `<div class="x-tpl-canvas" style="height:${Math.round(bottom * scale)}px">${t.panels.map((p) =>
			`<div class="x-tpl-box" style="left:${(p.col / 12) * 100}%;width:${(p.w / 12) * 100}%;top:${Math.round(p.top * scale)}px;height:${Math.round(p.h * scale)}px"><div>${tplMini(p)}</div></div>`).join('')}</div>`;
	}


	/* 8.4 MK-09 "Connect your data": a file or the database of the dashboard, then match the template's fields to its columns; the server builds the charts with the Ask AI readers */
	async function tplConnect(tp, hasWork, opts) {
		opts = opts || {};
		let files = [];
		try { files = (await api('ds_files')).files; } catch (e) { errToast(e); return; }
		const body = h('<div class="x-src-body"></div>');
		const m = modal({ title: esc(tp.name) + ' · ' + tx('TPL_CONNECT'), icon: ic('dashboard'), size: 'lg', body, foot: '' });
		const foot = m.foot;
		let prep = null, mode = 'file', chosen = [];
		const form = (extra) => {
			const fd = new FormData(); fd.append('id', tp.id); fd.append('mode', mode);
			if (mode === 'db') { fd.append('dp_tables', '1'); if (chosen.length) fd.append('tables', JSON.stringify(chosen)); }   // always ask for the tables, even when a panel already has a query
			else if (prep && prep.up) fd.append('fileToUpload', prep.up); else if (prep) fd.append('selectedfile', prep.sel);
			Object.keys(extra || {}).forEach((k) => fd.append(k, extra[k]));
			return fd;
		};
		const st = { mode, files, up: null, sel: '', tables: null, tname: '', chosen: [], note: '', connect: false };
		const stepsBar = (n) => srcSteps(n, [strip(t('SRC_STEP_SOURCE')), strip(t('TPL_STEP_MAP'))]);
		const step1 = (note) => {
			st.mode = mode; st.up = prep && prep.up ? prep.up : null; st.sel = prep && prep.sel ? prep.sel : st.sel; st.chosen = chosen;
			if (prep && prep.tables) { st.tables = prep.tables; st.tname = prep.name || ''; }
			if (note) { st.note = note; st.connect = true; }
			body.innerHTML = `${stepsBar(1)}<p class="x-src-intro">${tx('TPL_STEP_FILE')}. ${tx('SRC_INTRO')}</p><div data-host></div>`;
			srcPick($('[data-host]', body), st, {
				onMode: () => { mode = st.mode; prep = null; chosen = []; },
				onConnect: async (e) => {   // no database yet: the template is placed on the canvas and the data source screen of its first chart opens
					if (hasWork && !(await confirmBox(esc(strip(t('TPL_REPLACE'))), { title: tx('TPL_CONNECT'), icon: ic('dashboard'), ok: tx('CONFIRM_YES') }))) return;
					setBtnBusy(e.currentTarget, true);
					try { const r = await api('template_load', { body: { id: tp.id } }); m.close(); afterFileChange(r.state); closeSheet(false); location.hash = '#/data/0'; toast(strip(t('TPL_DB_THEN'))); } catch (err) { setBtnBusy(e.currentTarget, false); errToast(err); }
				},
			});
			foot.innerHTML = `<button class="x-btn" data-close>${tx('CANCEL')}</button><button class="x-btn x-btn-primary" data-next>${tx('TPL_NEXT')}</button>`;
			$('[data-close]', foot).addEventListener('click', () => m.close());
			$('[data-next]', foot).addEventListener('click', async (e) => {
				mode = st.mode;
				if (mode === 'file') {
					if (!st.sel && !st.up) { errToast(new Error(strip(t('TPL_NO_FILE', 'Choose a file first.')))); return; }
					prep = { up: st.up || null, sel: st.sel };
				} else if (st.tables) { chosen = st.chosen.slice(); if (!chosen.length) { errToast(new Error(strip(t('TPL_DB_PICK')))); return; } }
				setBtnBusy(e.currentTarget, true);
				try {
					const r = await api('template_prepare', { body: form() });
					if (mode === 'db' && r.connected === false) { prep = null; step1(strip(t('TPL_DB_NONE'))); return; }
					if (mode === 'db' && r.tables) { prep = { tables: r.tables, name: r.name }; setBtnBusy(e.currentTarget, false); step1(); return; }
					prep = Object.assign(prep || {}, r); step2();
				} catch (err) { setBtnBusy(e.currentTarget, false); errToast(err); }
			});
		};
		const step2 = () => {
			const kindName = { date: strip(t('TPL_K_DATE', 'date')), number: strip(t('TPL_K_NUMBER', 'number')), text: strip(t('TPL_K_TEXT', 'text')) };
			const typeKind = { date: 'date', number: 'number', string: 'text' };
			body.innerHTML = `${stepsBar(2)}<p class="x-src-intro"><b>${esc(prep.file)}</b> · ${tx('TPL_MAP_HELP')}</p>
				<div class="x-tpl-map">${prep.fields.map((f) => `<label class="x-tpl-maprow"><span><b>${esc(f.label)}</b><small>${esc(kindName[f.kind])}</small></span>
					<select class="x-select" data-k="${f.key}"><option value="">${esc(strip(t('TPL_NOT_MAPPED')))}</option>${prep.cols.filter((c) => typeKind[c.type] === f.kind && !c.blank && !(f.kind === 'number' && (c.id || c.year) && f.guess !== c.name)).map((c) => `<option value="${esc(c.name)}"${f.guess === c.name ? ' selected' : ''}>${c.table ? esc(c.table) + ' · ' : ''}${esc(c.col)}${c.sample ? ' (' + esc(c.sample) + ')' : ''}</option>`).join('')}</select></label>`).join('')}</div>
				<p class="x-src-note" data-count></p>`;
			foot.innerHTML = `<button class="x-btn" data-back>${tx('TPL_BACK')}</button><button class="x-btn x-btn-primary" data-go>${tx('TPL_CREATE')}</button>`;
			const refresh = () => {
				const map = {};
				$$('select[data-k]', body).forEach((sl) => { if (sl.value) map[sl.dataset.k] = sl.value; });
				const miss = prep.fields.length - Object.keys(map).length;
				$('[data-count]', body).textContent = strip(t('TPL_MAPPED_N')).replace('{n}', Object.keys(map).length).replace('{m}', prep.fields.length) + (miss ? '. ' + strip(t('TPL_FILL_N')).replace('{n}', miss) : '');
				return map;
			};
			$$('select[data-k]', body).forEach((sl) => sl.addEventListener('change', refresh));
			refresh();
			$('[data-back]', foot).addEventListener('click', () => step1());
			$('[data-go]', foot).addEventListener('click', async (e) => {
				const map = refresh();
				if (hasWork && !opts.auto && !(await confirmBox(esc(strip(t('TPL_REPLACE'))), { title: tx('TPL_CONNECT'), icon: ic('dashboard'), ok: tx('CONFIRM_YES') }))) return;
				setBtnBusy(e.currentTarget, true);
				try {
					const r = await api('template_connect', { body: form({ map: JSON.stringify(map) }) });
					m.close();
					afterFileChange(r.state);
					closeSheet(false);
					toast(strip(t('TPL_CREATED')).replace('{n}', r.charts) + (r.filled ? ' ' + strip(t('TPL_FILLED')).replace('{n}', r.filled) : '') + (r.skipped ? ' ' + strip(t('TPL_SKIPPED')).replace('{n}', r.skipped) : ''));
				} catch (err) { setBtnBusy(e.currentTarget, false); errToast(err); }
			});
		};
		if (opts.auto) {   // a source was just connected on a template dashboard: go straight on (tables, then the field matching)
			mode = opts.mode; body.innerHTML = '<div class="x-empty" style="padding:50px 0"><div class="x-spinner"></div></div>';
			try {
				if (mode === 'file') prep = { up: null, sel: opts.file };
				const r = await api('template_prepare', { body: form() });
				if (mode === 'db' && r.tables) { prep = { tables: r.tables, name: r.name }; step1(); return; }
				prep = Object.assign(prep || {}, r); step2();
			} catch (e) { errToast(e); step1(); }
		} else step1();
	}

	/* a source was connected on the data source screen: when a template is waiting for data, its Connect your data steps open */
	async function tplAfterConnect(mode, file) {
		try {
			const r = await api('templates');
			if (!r.pending) return;
			const tp = r.templates.find((x) => x.id === r.pending && !x.locked);
			if (tp) await tplConnect(tp, true, { auto: true, mode, file });
		} catch (e) { /* the connection itself worked; the steps are optional */ }
	}

	async function openTemplates() {
		const sheet = h(`<div class="x-sheet" role="dialog" aria-modal="true" aria-label="${tx('TPL_GALLERY')}">
			<div class="x-sheet-head">
				<h2>${ic('dashboard')}<span data-a="title">${tx('TPL_GALLERY')}</span></h2>
				<div class="x-row" style="gap:6px"><button class="x-btn x-btn-sm" data-a="close">${ic('close', 'i-sm')}${tx('CLOSE')}</button></div>
			</div>
			<div class="x-tpl-body"><div class="x-empty" style="padding-top:80px"><div class="x-spinner"></div></div></div>
		</div>`);
		const body = $('.x-tpl-body', sheet);
		$('[data-a="close"]', sheet).addEventListener('click', () => closeSheet(false));
		sheet.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(false); });
		document.body.append(sheet);
		document.body.classList.add('x-lock');
		let list = [];
		try { list = (await api('templates')).templates; } catch (e) { errToast(e); closeSheet(false); return; }
		const shown = list.filter((t) => !t.locked);   // the free edition sees only the templates made from free chart types
		const gallery = () => {
			$('[data-a="title"]', sheet).textContent = strip(t('TPL_GALLERY'));
			body.innerHTML = '';
			body.append(h(`<div class="x-tpl-wrap"><p class="x-muted" style="margin:0 0 16px">${tx('TPL_NOTE')}</p>
				<div class="x-tpl-grid">${shown.map((t) => `<button type="button" class="x-tpl-card" data-id="${t.id}"><div class="x-tpl-thumb">${tplLayout(t, .16)}</div><b>${esc(t.name)}</b><small>${esc(t.desc)}</small></button>`).join('')}</div>
				${shown.length < list.length ? `<p class="x-muted" style="margin:16px 0 0;font-size:12px">${tx('TPL_FREE_NOTE')}</p>` : ''}</div>`));
			$$('.x-tpl-card', body).forEach((b) => b.addEventListener('click', () => detail(shown.find((t) => t.id === b.dataset.id))));
		};
		const detail = (tp) => {
			$('[data-a="title"]', sheet).textContent = tp.name;
			body.innerHTML = '';
			const view = h(`<div class="x-tpl-wrap">
				<div class="x-row" style="gap:10px;margin-bottom:14px;flex-wrap:wrap">
					<button type="button" class="x-btn x-btn-ghost x-btn-sm" data-a="back">${ic('arrow_back', 'i-sm')}${tx('TPL_GALLERY')}</button>
					<span class="x-badge warn">${tx('TPL_SAMPLE')}</span>
					<span class="x-muted" style="font-size:13px">${esc(tp.desc)}</span>
					<span class="x-grow"></span>
					<button type="button" class="x-btn" data-a="connect">${tx('TPL_CONNECT')}</button>
					<button type="button" class="x-btn x-btn-primary" data-a="use">${tx('TPL_USE')}</button>
				</div>
				<div class="x-tpl-full">${tplLayout(tp, .5, true)}</div></div>`);
			body.append(view);
			$('[data-a="back"]', view).addEventListener('click', gallery);
			$('[data-a="connect"]', view).addEventListener('click', () => tplConnect(tp, S.canvas && S.canvas.panels && S.canvas.panels.some((p) => p.type)));
			$('[data-a="use"]', view).addEventListener('click', async (e) => {
				const hasWork = S.canvas && S.canvas.panels && S.canvas.panels.some((p) => p.type);
				if (hasWork && !(await confirmBox(esc(strip(t('TPL_REPLACE'))), { title: tx('TPL_GALLERY'), icon: ic('dashboard'), ok: tx('CONFIRM_YES') }))) return;
				const btn = e.currentTarget;
				setBtnBusy(btn, true);
				try {
					const r = await api('template_load', { body: { id: tp.id } });
					afterFileChange(r.state);
					closeSheet(false);
				} catch (err) { setBtnBusy(btn, false); errToast(err); }
			});
		};
		gallery();
	}

	/* 7.x: "Please save the dashboard first" */
	function noFileBox(title) {
		alertBox(tx('NO_FILE_NAME'), { title: title || tx('FILE_SHARE'), icon: ic('save') });
	}

	// ============================================================ publish
	async function showShare() {
		let d;
		try { busy(true, tc('SHARE')); d = await api('share'); } catch (e) { errToast(e); return; } finally { busy(false); }
		if (d.noFile) { noFileBox(tx('FILE_SHARE')); return; }
		const sel = new Set((d.selected || []).map(String));
		const body = h(`<div class="x-col" style="gap:16px">
			<div class="x-field"><label>${tx('COPYLINK')}</label>
				<div class="x-input-group"><input class="x-input x-mono" readonly value="${esc(d.link)}" aria-label="Link" style="font-size:12px">
				<button type="button" class="x-btn x-btn-soft x-btn-sm x-input-btn" data-copy>${ic('link', 'i-sm')}${tx('COPYLINK')}</button></div></div>
			<div class="x-field"><label>${tx('SHARE')}</label>
				<div class="x-seg" role="radiogroup">
					<label><input type="radio" name="linkoption" value="globe" ${d.option !== 'restricted' ? 'checked' : ''}><span>${ic('public', 'i-sm')}${tx('PUBLICLINK')}</span></label>
					<label><input type="radio" name="linkoption" value="restricted" ${d.option === 'restricted' ? 'checked' : ''}><span>${ic('lock', 'i-sm')}${tx('RESTRICTED')}</span></label>
				</div></div>
			<div class="x-field"><label class="x-check"><input type="checkbox" name="askai" ${d.askai ? 'checked' : ''}> <span>${ic('auto_awesome', 'i-sm')} ${tx('SHARE_ASK_AI', 'Allow Ask AI on this link')}</span></label></div>
			<div class="x-field x-users" ${d.option === 'restricted' ? '' : 'hidden'}><label>${tx('ADDPEOPLE')}</label>
				<div class="x-multi">${(d.users || []).map((u) => `<label class="x-chip${sel.has(String(u.userid)) ? ' on' : ''}"><input type="checkbox" value="${esc(u.userid)}" ${sel.has(String(u.userid)) ? 'checked' : ''}>${ic('person', 'i-xs')}${esc(u.username)}</label>`).join('') || `<span class="x-muted">—</span>`}</div></div>
		</div>`);
		$('[data-copy]', body).addEventListener('click', () => copyText(d.link));
		$$('input[name=linkoption]', body).forEach((r) => r.addEventListener('change', () => { $('.x-users', body).hidden = r.value !== 'restricted' || !r.checked; }));
		$$('.x-chip input', body).forEach((c) => c.addEventListener('change', () => c.parentNode.classList.toggle('on', c.checked)));
		const m = modal({
			title: tx('FILE_SHARE'), icon: ic('share'), body,
			foot: `<button class="x-btn" data-close>${tx('CLOSE')}</button><button class="x-btn x-btn-primary" data-ok>${ic('share', 'i-sm')}${tx('SHARE')}</button>`,
		});
		$('[data-ok]', m.el).addEventListener('click', async (e) => {
			const btn = e.currentTarget;
			setBtnBusy(btn, true);
			try {
				const opt = $('input[name=linkoption]:checked', body).value;
				const users = $$('.x-chip input:checked', body).map((c) => c.value);
				const r = await api('share_save', { body: { linkoption: opt, listuser: users, askai: $('input[name=askai]', body).checked ? 'true' : 'false' } });
				m.close();
				setState(r.state);
				toast(strip(t('SHARE')) + ' ✓');
			} catch (err) { errToast(err); setBtnBusy(btn, false); }
		});
	}

	async function showCode(kind) {
		let d;
		try { busy(true, kind === 'html' ? tc('HTML') : tc('GENERATE')); d = await api('code', { query: { kind } }); } catch (e) { errToast(e); return; } finally { busy(false); }
		if (d.noFile) { noFileBox(kind === 'html' ? tx('HTML') : tx('GENERATE')); return; }
		const body = h(`<div><textarea class="x-code" dir="ltr" spellcheck="false" readonly aria-label="Code" rows="${kind === 'html' ? 12 : 20}"></textarea></div>`);
		$('textarea', body).value = d.code;
		const m = modal({
			title: kind === 'html' ? tx('HTML') : tx('GENERATE'),
			icon: kind === 'html' ? fa('fa-brands fa-html5', 'color:#fc6c05') : fa('fa-brands fa-php', 'color:#777bb3'),
			size: 'xl', body,
			foot: `<button class="x-btn" data-close>${tx('CANCEL')}</button>${kind === 'html' ? '' : `<button class="x-btn" data-zip>${ic('download', 'i-sm')}${tx('DOWNLOAD')} ZIP</button>`}<button class="x-btn x-btn-primary" data-ok>${ic('content_copy', 'i-sm')}${tx('COPY')}</button>`,
		});
		$('[data-ok]', m.el).addEventListener('click', () => copyText(d.code));
		const zb = $('[data-zip]', m.el);   // 8.3: the code plus the inc folder it needs, as a zip
		if (zb) zb.addEventListener('click', async () => {
			let z;
			try { busy(true, tc('GENERATE')); z = await api('package', { body: { kind: 'php' } }); } catch (e) { errToast(e); return; } finally { busy(false); }
			if (!z.ok) { errToast(new Error(z.error || 'Could not create the zip')); return; }
			const a = document.createElement('a'); a.href = z.download; a.download = z.zip; document.body.appendChild(a); a.click(); a.remove();
		});
	}

	async function showPackage(kind) {
		const names = { wp: ['WPPLUGIN', 'fa-brands fa-wordpress', '#207196'], laravel: ['LARAVEL', 'fa-brands fa-laravel', '#EB4E43'], joomla: ['JOOMLA', 'fa-brands fa-joomla', '#f44336'], docker: ['DOCKER', 'fa-brands fa-docker', '#2496ed'] };
		const [key, icon, color] = names[kind];
		let d;
		try { busy(true, tc(key)); d = await api('package', { body: { kind } }); } catch (e) { errToast(e); return; } finally { busy(false); }
		if (d.noFile) { noFileBox(tx(key)); return; }
		const body = h(`<div class="x-col" style="gap:16px">
			${d.error ? `<div class="x-alert x-alert-danger">${ic('error')}<div>${d.error}</div></div>` : ''}
			${d.ok ? `<a class="x-btn x-btn-primary x-btn-lg" style="align-self:flex-start" href="${esc(d.download)}" download>${ic('download')}${esc(strip(d.label))}</a>` : ''}
			<div class="x-help-steps">${d.help || ''}</div>
		</div>`);
		$$('code[data-copy]', body).forEach((c) => c.addEventListener('click', () => copyText(c.textContent)));
		modal({
			title: esc(strip(d.title || t(key))), icon: fa(icon, `color:${color}`), size: 'lg', body,
			foot: `<button class="x-btn" data-close>${tx('CLOSE')}</button>`,
		});
	}

	// ============================================================ account
	function showAddUser() {
		const body = h(`<form class="x-col" style="gap:14px" autocomplete="off" novalidate>
			<div class="x-msg"></div>
			<div class="x-field"><label for="au-user">${tx('USER')}</label><input class="x-input" id="au-user" name="username" autocomplete="off" required autofocus></div>
			<div class="x-field"><label for="au-pass">${tx('PASSWORD')}</label>
				<div class="x-input-group"><input class="x-input" type="password" id="au-pass" name="mypassword" autocomplete="new-password" required>
				<button type="button" class="x-btn x-btn-ghost x-btn-sm x-icon-only x-input-btn" data-eye="au-pass" aria-label="Show password">${ic('visibility')}</button></div></div>
			<div class="x-field"><label for="au-confirm">${tx('CONFIRMPASSWORD')}</label><input class="x-input" type="password" id="au-confirm" name="confirmpassword" autocomplete="new-password" required></div>
			<button type="submit" hidden></button>
		</form>`);
		bindEyes(body);
		const msg = $('.x-msg', body);
		const say = (html, ok) => { msg.innerHTML = `<div class="x-alert ${ok ? 'x-alert-success' : 'x-alert-danger'}">${ic(ok ? 'check_circle' : 'error')}<div>${html}</div></div>`; };
		const submit = async () => {
			if (!body.username.value.trim()) { say(tx('INVALIDPASSWORD')); return; }
			if (!body.mypassword.value) { say(tx('INVALIDPASSWORD')); return; }
			if (body.mypassword.value !== body.confirmpassword.value) { say(tx('PASSWORDMISMATCH')); return; }
			const btn = $('[data-ok]', m.el);
			setBtnBusy(btn, true);
			try {
				const r = await api('adduser', { body: new FormData(body) });
				if (r.ok) { say(esc(strip(r.message || t('USERADDED'))), true); body.reset(); S.boot.canAddUser = true; }
				else say(esc(strip(r.error)));
			} catch (e) { say(esc(e.message)); }
			setBtnBusy(btn, false);
		};
		body.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
		const m = modal({
			title: tx('ADDUSER'), icon: ic('person_add'), size: 'sm', body,
			foot: `<button class="x-btn" data-close>${tx('CLOSE')}</button><button class="x-btn x-btn-primary" data-ok>${ic('person_add', 'i-sm')}${tx('ADDUSER')}</button>`,
		});
		$('[data-ok]', m.el).addEventListener('click', submit);
	}

	/* 7.x changepass.php: after the change the user signs in again */
	function showChangePass() {
		const u = S.boot.user || {};
		const forced = !!u.mustChange;   // EN-02: a temporary password; the dialog cannot be skipped
		const body = h(`<form class="x-col" style="gap:14px" autocomplete="off" novalidate>
			<div class="x-msg">${forced ? `<div class="x-alert x-alert-warning">${ic('key')}<div>${esc(tx('USR_MUST_TEXT', 'You are using a temporary password. Choose a new password to continue.'))}</div></div>` : ''}</div>
			<div class="x-field"><label for="cp-user">${tx('USER')}</label><input class="x-input" id="cp-user" name="username" value="${esc(u.name)}" readonly></div>
			<div class="x-field"><label for="cp-cur">${tx('CURRENTPASS')}</label>
				<div class="x-input-group"><input class="x-input" type="password" id="cp-cur" name="mypassword" autocomplete="current-password" required autofocus>
				<button type="button" class="x-btn x-btn-ghost x-btn-sm x-icon-only x-input-btn" data-eye="cp-cur" aria-label="Show password">${ic('visibility')}</button></div></div>
			<div class="x-field"><label for="cp-new">${tx('NEWPASS')}</label>
				<div class="x-input-group"><input class="x-input" type="password" id="cp-new" name="newpassword" autocomplete="new-password" required>
				<button type="button" class="x-btn x-btn-ghost x-btn-sm x-icon-only x-input-btn" data-eye="cp-new" aria-label="Show password">${ic('visibility')}</button></div></div>
			<button type="submit" hidden></button>
		</form>`);
		bindEyes(body);
		const msg = $('.x-msg', body);
		let done = false;
		const submit = async () => {
			if (done) { m.close(); logout(); return; }
			if (!body.mypassword.value || !body.newpassword.value) { msg.innerHTML = `<div class="x-alert x-alert-danger">${ic('error')}<div>${tx('INVALIDPASSWORD')}</div></div>`; return; }
			const btn = $('[data-ok]', m.el);
			setBtnBusy(btn, true);
			try {
				const r = await api('changepass', { body: new FormData(body) });
				setBtnBusy(btn, false);
				if (r.ok) {
					done = true;
					msg.innerHTML = `<div class="x-alert x-alert-success">${ic('check_circle')}<div>${esc(strip(r.message))}</div></div>`;
					$$('.x-field', body).forEach((f) => { f.hidden = true; });
					btn.innerHTML = ic('logout', 'i-sm') + tx('CLOSE');
					const cb = $('[data-close]', m.el); if (cb) cb.hidden = true;
					return;
				}
				msg.innerHTML = `<div class="x-alert x-alert-danger">${ic('error')}<div>${esc(strip(r.error))}</div></div>`;
			} catch (e) { setBtnBusy(btn, false); msg.innerHTML = `<div class="x-alert x-alert-danger">${ic('error')}<div>${esc(e.message)}</div></div>`; }
		};
		body.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
		const m = modal({
			title: tx('CHANGEPASS'), icon: ic('key'), size: 'sm', body,
			foot: `${forced ? '' : `<button class="x-btn" data-close>${tx('CANCEL')}</button>`}<button class="x-btn x-btn-primary" data-ok>${ic('key', 'i-sm')}${tx('CHANGEPASS')}</button>`,
			onClose: () => { if (done || forced) logout(); },
		});
		$('[data-ok]', m.el).addEventListener('click', submit);
	}

	/* 7.x settings.php: AI integration (+ SMTP placeholder) */
	async function showSettings() {
		let d;
		try { busy(true, tc('SETTINGS')); d = await api('settings'); } catch (e) { errToast(e); return; } finally { busy(false); }
		const isAdm = !!(S.boot.user && S.boot.user.admin);   // SMTP is admin-only; AI settings are per user (8.3)
		/* 8.4 sprint 4 / AI-12: Vizora has no icon file (it is built in, not an external provider), so it gets an
		   empty img value and the radio markup below falls back to a plain icon glyph for that one entry. */
		const prov = [['chatgpt', 'openai-icon.png', 'CHATGPT'], ['gemini', 'google-gemini-icon.png', 'GEMINI'], ['deepseek', 'deepseek-icon.png', 'DEEPSEEK'], ['openrouter', 'openrouter-icon.png', 'OPENROUTER'], ['vizora', '', 'VIZORA']];
		/* 8.4: a few popular OpenRouter models (free ones first). Free names change often, so the model id box below stays editable. */
		const ORM = ['openrouter/free', 'nvidia/nemotron-3-ultra-550b-a55b:free', 'google/gemma-4-31b-it:free', 'nvidia/nemotron-3.5-lightning:free', 'openai/gpt-4o-mini', 'deepseek/deepseek-chat'];
		const orCur = d.model || 'openrouter/free';
		const body = h(`<form class="x-settings" autocomplete="off" novalidate>
			<nav class="x-settings-nav" role="tablist">
				<button type="button" class="x-nav-item active" data-pane="ai" role="tab">${ic('auto_awesome', 'i-sm')}<span class="x-nav-text">${tx('AIINTEGRATION')}</span></button>
				${isAdm ? `<button type="button" class="x-nav-item" data-pane="smtp" role="tab">${ic('mail', 'i-sm')}<span class="x-nav-text">${tx('SMTP')}</span></button>` : ''}
			</nav>
			<div class="x-settings-pane" data-pane="ai">
				<div class="x-row x-between"><h3 class="x-h3">${tx('AIINTEGRATION')}</h3>
					<label class="x-switch"><input type="checkbox" id="st-enable" ${d.enable ? 'checked' : ''}><span class="x-track"></span><span class="x-sr">${tx('AIINTEGRATION')}</span></label></div>
				<div class="x-col x-ai-input" style="gap:14px" ${d.enable ? '' : 'hidden'}>
					<div class="x-seg x-seg-lg" role="radiogroup">${prov.map(([v, img, k]) => `<label><input type="radio" name="ai-options" value="${v}" ${d.options === v ? 'checked' : ''}><span>${img ? `<img src="${BASE}assets/img/${img}" alt="" width="18" height="18" style="object-fit:contain">` : ic('auto_awesome', 'i-sm')}${tx(k)}</span></label>`).join('')}</div>
					<p class="x-help x-ai-help" style="margin:0">${t('CHATGPT_DESC')}</p>
					<p class="x-help" id="st-vz-help" style="margin:0" hidden>${tx('VIZORA_DESC', 'Vizora is built into Dashboard Builder: no API key and no external request, the report below is generated from your own data.')}</p>
					<div class="x-field" id="st-or" hidden><label for="st-model-pick">${tx('OPENROUTER_MODEL')}</label>
						<select class="x-input" id="st-model-pick">${ORM.map((m) => `<option value="${esc(m)}">${esc(m)}</option>`).join('')}<option value="">${tx('OPENROUTER_OTHER')}</option></select>
						<input class="x-input x-mono" type="text" id="st-model" name="ai-model" maxlength="120" spellcheck="false" autocomplete="off" placeholder="openrouter/free" style="margin-top:6px" value="${esc(orCur)}" ${ORM.includes(orCur) ? 'hidden' : ''}>
						<p class="x-help" style="margin:4px 0 0">${tx('OPENROUTER_HELP')}</p></div>
					<div class="x-field" id="st-keyfield"><label for="st-key">${tx('API_KEY')}</label>
						<div class="x-input-group"><input class="x-input x-mono" type="password" id="st-key" name="ai-key" placeholder="sk-***" autocomplete="off">
						<button type="button" class="x-btn x-btn-ghost x-btn-sm x-icon-only x-input-btn" data-eye="st-key" aria-label="Show key">${ic('visibility')}</button></div></div>
					<div class="x-row x-between" style="padding-top:6px;border-top:1px solid var(--border)"><span style="font-weight:600">${tx('CACHE')}</span>
						<label class="x-switch"><input type="checkbox" name="ai-cache" ${d.cache ? 'checked' : ''}><span class="x-track"></span><span class="x-sr">${tx('CACHE')}</span></label></div>
					<div style="padding-top:10px;border-top:1px solid var(--border)">
						<label class="x-check"><input type="checkbox" name="ai-consent" ${d.consent ? 'checked' : ''}> ${tx('AI_DATA_CONSENT', 'I agree that my data may be used to improve AI features')}</label></div>
				</div>
			</div>
			<div class="x-settings-pane" data-pane="smtp" hidden>
				<h3 class="x-h3">${tx('SMTP')}</h3>
				<div class="x-smtp-host"></div>
			</div>
		</form>`);
		if (isAdm) { let smtpLoaded = false; $$('.x-nav-item', body).forEach((b) => b.addEventListener('click', () => { if (b.dataset.pane === 'smtp' && !smtpLoaded) { smtpLoaded = true; smtpPane($('.x-smtp-host', body)); } })); }
		$('#st-key', body).value = d.key || '';
		bindEyes(body);
		/* "Learn more" opens the guide for the selected provider (the text itself comes from CHATGPT_DESC) */
		const AI_DOCS = { chatgpt: 'chatgpt-dashboard', gemini: 'gemini-dashboard', deepseek: 'deepseek-dashboard', openrouter: 'https://openrouter.ai/settings/keys' };
		const setAiDoc = () => {
			const v = ($('[name="ai-options"]:checked', body) || {}).value;
			$$('.x-ai-help a', body).forEach((a) => {
				const dd = AI_DOCS[v] || AI_DOCS.chatgpt;
				a.href = /^https:/.test(dd) ? dd : 'https://dashboardbuilder.net/' + dd;
				a.target = '_blank';
				a.rel = 'noopener';
			});
		};
		setAiDoc();
		/* 8.4: the model box is only for OpenRouter; the drop-down fills it, typing selects "other" unless it matches */
		const orBox = $('#st-or', body), orIn = $('#st-model', body), orPick = $('#st-model-pick', body);
		const keyField = $('#st-keyfield', body), vzHelp = $('#st-vz-help', body), aiHelp = $('.x-ai-help', body);
		const syncOr = () => {
			const v = ($('[name="ai-options"]:checked', body) || {}).value;
			orBox.hidden = v !== 'openrouter';
			$('#st-key', body).placeholder = v === 'openrouter' ? 'sk-or-***' : 'sk-***';
			/* 8.4 sprint 4 / AI-12: Vizora needs no key and has no "Learn more" doc page - hide both for it */
			keyField.hidden = v === 'vizora';
			vzHelp.hidden = v !== 'vizora';
			aiHelp.hidden = v === 'vizora';
		};
		/* the drop-down holds the popular models; the Model ID box shows only for "Other" */
		const pickFromInput = () => { orPick.value = ORM.includes(orIn.value.trim()) ? orIn.value.trim() : ''; orIn.hidden = !!orPick.value; };
		orPick.addEventListener('change', () => { if (orPick.value) { orIn.value = orPick.value; orIn.hidden = true; } else { orIn.hidden = false; orIn.focus(); } });
		pickFromInput();
		$$('[name="ai-options"]', body).forEach((r) => r.addEventListener('change', () => { setAiDoc(); syncOr(); }));
		syncOr();
		$('#st-enable', body).addEventListener('change', (e) => { $('.x-ai-input', body).hidden = !e.target.checked; });
		$$('.x-settings-nav [data-pane]', body).forEach((b) => b.addEventListener('click', () => {
			$$('.x-settings-nav [data-pane]', body).forEach((x) => x.classList.toggle('active', x === b));
			$$('.x-settings-pane', body).forEach((p) => { p.hidden = p.dataset.pane !== b.dataset.pane; });
		}));
		const m = modal({
			title: tx('SETTINGS'), icon: ic('settings'), size: 'lg', body,
			foot: `<button class="x-btn" data-close>${tx('CANCEL')}</button><button class="x-btn x-btn-primary" data-ok>${ic('save', 'i-sm')}${tx('SAVE_CHANGES')}</button>`,
		});
		$('[data-ok]', m.el).addEventListener('click', async (e) => {
			const btn = e.currentTarget;
			const fd = new FormData(body);
			fd.set('ai-enable', $('#st-enable', body).checked ? 'true' : 'false');
			if (!$('[name="ai-cache"]', body).checked) fd.delete('ai-cache');
			setBtnBusy(btn, true);
			try {
				await api('settings_save', { body: fd });
				S.boot.ai = Object.assign(S.boot.ai || {}, { enable: $('#st-enable', body).checked, provider: ($('[name="ai-options"]:checked', body) || {}).value || '' });
				S.askModel = S.boot.ai.enable && S.boot.ai.provider ? S.boot.ai.provider : null;   // 8.3: the model that was just added is selected
				if (S.canvas) saveLayout();
				if (S.askOpen) paintAsk();
				m.close();
				toast(strip(t('SAVE_CHANGES')) + ' ✓');
			} catch (err) { errToast(err); setBtnBusy(btn, false); }
		});
	}

	function showVideo(id) {
		modal({
			title: tx('VIDEO_TUTORIAL'), icon: ic('smart_display'), size: 'xl', foot: false,
			body: `<div style="position:relative;padding-top:56.25%;border-radius:10px;overflow:hidden;background:#000">
				<iframe src="https://www.youtube.com/embed/${encodeURIComponent(id)}" title="${tx('VIDEO_TUTORIAL')}" style="position:absolute;inset:0;width:100%;height:100%;border:0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe></div>`,
		});
	}

	// =============================================================== tour
	/* 7.x takeatour.php: language + 15 steps. The 8.0 screens are drawn as small sketches. */
	const TOUR = [
		['CONNECT_YOUR_DATA', 'HOW_CONNECT_YOUR_DATA', 'canvas', 'data'],
		['DATABASE_SETTINGS', 'CHOOSE_DATABASE', 'ds', 'rdbms'],
		['DATABASE_SETTINGS', 'ENTER_DBSERVER', 'ds', 'host'],
		['DATABASE_SETTINGS', 'ENTER_DBUSER', 'ds', 'user'],
		['DATABASE_SETTINGS', 'ENTER_DBPASSWORD', 'ds', 'password'],
		['DATABASE_SETTINGS', 'ENTER_DBNAME', 'ds', 'dbname'],
		['DATABASE_SETTINGS', 'CLICK_CONNECT_BUTTON', 'ds', 'connect'],
		['CHART_SETTINGS', 'CLICK_FOR_CHART_SETTINGS', 'chart', 'chart'],
		['CHART_SETTINGS', 'CLICK_TABLE', 'studio', 'table'],
		['CHART_SETTINGS', 'ENTER_YOUR_QUERY', 'studio', 'sql'],
		['CHART_SETTINGS', 'HIT_RUN_QUERY', 'studio', 'run'],
		['CHART_SETTINGS', 'SELECT_X_Y', 'studio', 'xy'],
		['CHART_SETTINGS', 'SELECT_CHART_TYPE', 'studio', 'type'],
		['CHART_SETTINGS', 'CLICK_SAVE_CHANGES', 'studio', 'save'],
	];

	/* 8.2 tour: real screenshots of the app (assets/tour/tour-<screen>.webp, 21:10).
	   Spots are [left, top, width, height] in % of the picture, measured on the live app
	   when the pictures were taken; the view zooms in on the spot of each step. */
	const TOUR_SPOTS = {
		canvas: { data: [27.05, 58.13, 6.48, 4.4] },
		chart: { chart: [42.23, 11.72, 6.57, 3.73] },
		ds: { rdbms: [1.19, 19.53, 16.91, 13.32], host: [73.22, 22.82, 15.9, 7.92], user: [73.22, 32.19, 24.58, 7.92], password: [73.22, 41.29, 24.58, 8.18], dbname: [73.22, 50.66, 24.58, 7.65], connect: [91.64, 66.49, 6.22, 3.96] },
		studio: { table: [82.45, 40.13, 15.78, 3.18], sql: [21.34, 14.44, 59.41, 12.32], run: [21.78, 28.21, 6.0, 3.05], xy: [1.89, 28.21, 18.31, 7.95], type: [1.89, 21.46, 18.31, 5.56], save: [91.54, 95.63, 7.26, 3.18] }
	};
	const tourImg = (kind) => BASE + 'assets/tour/tour-' + kind + '.webp?v=841218';

	function tourShot(stage, kind, hl, alt) {
		const r = (TOUR_SPOTS[kind] || {})[hl] || [0, 0, 100, 100];
		let box = $('.x-tour-shot', stage);
		if (!box || box.dataset.kind !== kind) {
			stage.innerHTML = `<div class="x-tour-shot" data-kind="${kind}"><div class="x-tour-shot-in">
				<img src="${tourImg(kind)}" alt="" draggable="false"><span class="x-tour-spot"></span></div></div>`;
			box = $('.x-tour-shot', stage);
		}
		$('img', box).alt = alt;
		const z = Math.max(1, Math.min(1.7, 70 / r[2], 70 / r[3]));          // zoom, the spot always fits
		const clamp = (v) => Math.min(0, Math.max(100 - 100 * z, v));
		const tx = clamp(50 - (r[0] + r[2] / 2) * z);
		const ty = clamp(50 - (r[1] + r[3] / 2) * z);
		const inner = $('.x-tour-shot-in', box);
		const spot = $('.x-tour-spot', box);
		requestAnimationFrame(() => {
			inner.style.transform = `translate(${tx}%, ${ty}%) scale(${z})`;
			Object.assign(spot.style, { left: r[0] + '%', top: r[1] + '%', width: r[2] + '%', height: r[3] + '%' });
		});
	}

	function showTour(atBoot) {
		let step = 0;                                 // 0 = language
		['canvas', 'ds', 'chart', 'studio'].forEach((k) => { const im = new Image(); im.src = tourImg(k); });
		const lang = (S.boot && S.boot.language) || 'en-us';
		const finish = async (languagechange, newLang) => {
			try { await api('tour', { body: { languagechange: languagechange ? 'yes' : 'no', take_tour_language: newLang || '' } }); } catch (e) {}
			if (languagechange) { location.reload(); return; }
			if (S.boot) S.boot.takeatour = false;
			if (atBoot) boot();
		};
		const body = h('<div class="x-col" style="gap:14px"></div>');
		const paint = () => {
			if (step === 0) {
				body.innerHTML = `<div class="x-tour-stage" style="display:grid;place-items:center;text-align:center;min-height:260px">
					<div class="x-col" style="gap:14px;align-items:center">
						<span class="x-modal-icon" style="width:52px;height:52px">${ic('language')}</span>
						<h3 class="x-h3" style="margin:0">${tx('SELECT_LANGUAGE')}</h3>
						<select class="x-select" style="min-width:220px" aria-label="${tx('SELECT_LANGUAGE')}">${LANGS.map(([c, n]) => `<option value="${c}"${c === lang ? ' selected' : ''}>${n}</option>`).join('')}</select>
					</div></div>`;
				$('select', body).addEventListener('change', (e) => finish(true, e.target.value));
			} else {
				const [group, text, kind, hl] = TOUR[step - 1];
				if (!$('.x-tour-head', body)) {
					body.innerHTML = `<div class="x-row x-between x-tour-head"><span class="x-badge brand"></span><b style="font-size:13px;text-transform:uppercase;letter-spacing:.04em;color:var(--muted)"></b></div>
						<div class="x-tour-stage x-tour-stage-shot"></div>
						<div class="x-tour-tip"></div>
						<div class="x-steps" aria-hidden="true"></div>`;
				}
				$('.x-tour-head .x-badge', body).innerHTML = `${tx('STEP')} ${step} ${tx('OF')} ${TOUR.length}`;
				$('.x-tour-head b', body).innerHTML = tx(group);
				tourShot($('.x-tour-stage', body), kind, hl, strip(t(text)));
				$('.x-tour-tip', body).innerHTML = `${ic('lightbulb', 'i-sm')} ${esc(strip(t(text)))}`;
				$('.x-steps', body).innerHTML = TOUR.map((_, i) => `<i class="${i < step ? 'on' : ''}"></i>`).join('');
			}
			$('[data-prev]', m.el).hidden = step === 0;
			$('[data-skip]', m.el).hidden = step === 0;
			$('[data-next]', m.el).innerHTML = step === TOUR.length ? tx('CLOSE') : tx('NEXT') + ic(document.documentElement.dir === 'rtl' ? 'arrow_back' : 'arrow_forward', 'i-sm');
		};
		const m = modal({
			title: esc(strip(t('TAKE_A_TOUR')).toUpperCase()), icon: ic('explore'), size: 'lg', body, backdrop: false,
			foot: `<div class="x-foot-start"><button class="x-btn x-btn-ghost" data-skip>${tx('SKIP')}</button></div>
				<button class="x-btn" data-prev>${tx('PREVIOUS')}</button><button class="x-btn x-btn-primary" data-next></button>`,
			onClose: () => finish(false),
		});
		$('[data-prev]', m.el).addEventListener('click', () => { step = Math.max(0, step - 1); paint(); });
		$('[data-next]', m.el).addEventListener('click', () => { if (step === TOUR.length) { m.close(); return; } step++; paint(); });
		$('[data-skip]', m.el).addEventListener('click', () => m.close());
		paint();
	}

	// ============================================================ preview
	/* 7.x preview(): the saved dashboard with Print / Export Image / Close */
	function openPreview() {
		if (!S.state.file && isViewer()) { fileOpen(); return; }
		if (!S.state.file) {
			alertBox(tx('NO_FILE_NAME'), { title: tx('PREVIEW'), icon: ic('visibility'), onClose: () => { if (location.hash.startsWith('#/preview')) closeSheet(false); } });
			return;
		}
		const sheet = h(`<div class="x-sheet" role="dialog" aria-modal="true" aria-label="${tx('PREVIEW')}">
			<div class="x-sheet-head">
				<h2>${ic('visibility')}${tx('PREVIEW')} <span class="x-muted" style="font-weight:400">· ${esc(S.state.file)}${S.state.page ? ' / ' + tx('PAGE') + ' ' + S.state.page : ''}</span></h2>
				<div class="x-row" style="gap:6px">
					<button class="x-btn x-btn-ghost x-btn-sm" data-a="print">${ic('print', 'i-sm')}<span class="x-tool-label">${tx('PRINT')}</span></button>
					<button class="x-btn x-btn-ghost x-btn-sm" data-a="image">${ic('image', 'i-sm')}<span class="x-tool-label">${tx('EXPORT_IMAGE')}</span></button>
					<button class="x-btn x-btn-ghost x-btn-sm" data-a="ppt" title="${tx('PPT_MENU', 'PowerPoint')}">${fa('fa-solid fa-file-powerpoint', 'color:#d24726')}<span class="x-tool-label">${tx('PPT_MENU', 'PowerPoint')}</span></button>
					<button class="x-btn x-btn-ghost x-btn-sm" data-a="copylink" title="${tx('COPYLINK')}">${ic('link', 'i-sm')}<span class="x-tool-label">${tx('COPYLINK')}</span></button>
					<a class="x-btn x-btn-ghost x-btn-sm" data-a="tab" target="_blank" rel="noopener" title="${tx('VIEW')}">${ic('open_in_new', 'i-sm')}</a>
					<button class="x-btn x-btn-sm" data-a="close">${ic('close', 'i-sm')}${tx('CLOSE')}</button>
				</div>
			</div>
			<iframe title="${tx('PREVIEW')}"></iframe>
		</div>`);
		const src = BASE + 'dashboard?embed=1&t=' + Date.now();
		$('iframe', sheet).src = src;
		const win = () => $('iframe', sheet).contentWindow;
		/* 8.4: the preview window keeps the what-if scenario, click filters and date range in its own address (?scn[Revenue]=-20 ...);
		   "open in new tab" and "Copy link" carry that part, so the same scenario opens elsewhere */
		const viewState = () => {
			const out = new URLSearchParams();
			try { new URLSearchParams(win().location.search).forEach((v, k) => { if (/^(scn|xf|xfsrc)\[/.test(k) || k === 'dr' || k === 'dg') out.append(k, v); }); } catch (e) { /* not loaded yet */ }
			return out;
		};
		const withState = (link) => { const u = new URL(link, location.href); viewState().forEach((v, k) => u.searchParams.append(k, v)); return u.toString(); };
		const tab = $('[data-a="tab"]', sheet);
		tab.href = BASE + 'dashboard';
		const syncTab = () => { tab.href = withState(BASE + 'dashboard'); };
		tab.addEventListener('mousedown', syncTab); tab.addEventListener('focus', syncTab); tab.addEventListener('click', syncTab);
		$('[data-a="copylink"]', sheet).addEventListener('click', async () => {
			let d;
			try { d = await api('share'); } catch (e) { errToast(e); return; }
			if (d.noFile) { noFileBox(tx('FILE_SHARE')); return; }
			copyText(withState(d.link));
		});
		$('[data-a="print"]', sheet).addEventListener('click', () => { try { win().DBView.print(); } catch (e) { errToast(e); } });
		$('[data-a="image"]', sheet).addEventListener('click', () => { try { win().DBView.image(); } catch (e) { errToast(e); } });
		$('[data-a="ppt"]', sheet).addEventListener('click', () => { try { win().DBView.ppt(); } catch (e) { errToast(e); } });   // 8.4 sprint 5 / IN-03
		$('[data-a="close"]', sheet).addEventListener('click', () => closeSheet(false));
		sheet.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(false); });
		document.body.append(sheet);
		document.body.classList.add('x-lock');
		$('[data-a="close"]', sheet).focus();
	}

	// ====================================================== PowerPoint (8.4 sprint 5 / IN-03)
	/* Publish > PowerPoint: the dashboard as it is on the canvas (unsaved changes included), made in the browser by assets/js/db-pptx.js.
	   Charts whose Analyze Data is off get a Vizora report from api/ppt_vizora. */
	let pptBusy = false;
	async function pptExport() {
		if (pptBusy) return;
		if (S.route !== '/') { go('/'); setTimeout(pptExport, 900); return; }
		pptBusy = true;
		toast(strip(t('PPT_WORKING', 'Creating the PowerPoint file...')));
		try {
			if (!window.DBPpt) {
				await new Promise((ok, fail) => {
					const s = document.createElement('script');
					s.src = BASE + 'assets/js/db-pptx.js?v=' + Date.now().toString(36).slice(0, 5);
					s.onload = ok; s.onerror = () => fail(new Error('db-pptx.js'));
					document.head.append(s);
				});
			}
			const lang = String((S.boot && S.boot.lang) || document.documentElement.lang || 'en').split('-')[0];
			await window.DBPpt.export({
				base: BASE, mode: 'builder', title: (S.state && S.state.file) || strip(t('UNTITLE')), lang, rtl: document.documentElement.dir === 'rtl',
				labels: {
					empty: strip(t('PPT_EMPTY', 'There are no charts to export.')), kpis: strip(t('PPT_KPIS', 'Key figures')), chart: strip(t('PPT_CHART', 'Chart')),
					dates: strip(t('PPT_DATES', 'Dates')), analyze: strip(t('VIEW_DATA', 'Analyze Data')), insights: strip(t('AI02_TITLE', 'Key Insights')), scenario: strip(t('SCN_TITLE', 'What-if scenario')),
				},
				vizora: async (charts) => { const r = await api('ppt_vizora', { body: { charts: JSON.stringify(charts) } }); return (r && r.reports) || []; },
			});
		} catch (e) {
			errToast(new Error(strip(t('PPT_FAIL', 'The PowerPoint file could not be created.')) + (e && e.message ? ' ' + e.message : '')));
		} finally {
			pptBusy = false;
		}
	}

	// ====================================================== auto visualize
	/* 7.x importmodal.php: AI dashboard generator with Close / Import */
	function openAuto() {
		const sheet = h(`<div class="x-sheet" role="dialog" aria-modal="true" aria-label="${tx('AUTO_VISUALIZE')}">
			<div class="x-sheet-head">
				<h2><span style="color:#7c3aed;display:inline-flex">${ic('auto_awesome')}</span>${tx('AUTO_VISUALIZE')}</h2>
				<div class="x-row" style="gap:6px">
					<button class="x-btn x-btn-sm" data-a="close">${tx('CLOSE')}</button>
					<button class="x-btn x-btn-primary x-btn-sm" data-a="import">${ic('download', 'i-sm')}${tx('IMPORT')}</button>
				</div>
			</div>
			<iframe title="${tx('AUTO_VISUALIZE')}"></iframe>
		</div>`);
		$('iframe', sheet).src = BASE + 'app/ai.html';
		$('[data-a="close"]', sheet).addEventListener('click', () => closeSheet(true));
		$('[data-a="import"]', sheet).addEventListener('click', (e) => {
			const btn = e.currentTarget;
			const w = $('iframe', sheet).contentWindow;
			if (!w || typeof w.persistDashboardCache !== 'function') { closeSheet(true); return; }
			setBtnBusy(btn, true);
			let finished = false;
			const done = (saved) => {
				if (finished) return; finished = true;
				if (saved === false) { setBtnBusy(btn, false); errToast(new Error(strip(t('IMPORT')) + ': the dashboard could not be saved.')); return; }
				S.sel = 0; closeSheet(true);
			};
			try { w.persistDashboardCache(done); } catch (err) { setBtnBusy(btn, false); errToast(err); return; }
			setTimeout(() => { if (!finished) setBtnBusy(btn, false); }, 20000);
		});
		document.body.append(sheet);
		document.body.classList.add('x-lock');
	}

	// ========================================================= data source
	/* 7.x dbsetting.php: connectors, connection form, file upload / pick, URL */
	const portOf = (id) => { const c = CONNECTORS.find((x) => x[0] === id); return (c && c[8]) || ''; };
	const drvOf = (id) => { const c = CONNECTORS.find((x) => x[0] === id); return (c && c[7]) || id; };
	const CONNECTORS = [
		// id, kind, label key, logo, premium (locked in FREE / KickStarter), needs
		['mysql', 'db', 'MYSQL', 'logo_mysql.png', false],
		['pgsql', 'db', 'POSTGRES', 'logo_postgresql.png', true],
		['sqlite', 'file', 'SQLITE', 'logo_sqlite.png', false],
		['upload', 'file', 'UPLOAD_FILE', 'logo_fileupload.png', false, 'UPLOAD_CSV'],
		['sqlsrv', 'db', 'SQLSERVER', 'logo_sqlserver.png', false],
		['oci', 'db', 'ORACLE', 'logo_oracle.png', true, null, 'oci'],
		['excel', 'file', 'EXCEL', 'logo_excel.png', false, 'UPLOAD_EXCEL'],
		['google', 'url', 'GOOGLE_SHEET_FILE', 'logo_googlesheets.png', true],
		['json', 'url', 'JSON', 'logo_json.png', true],
		['dblib', 'db', 'SYBASE', 'logo_sybase.png', true],
		['cubrid', 'db', 'CUBRID', 'logo_cubrid.png', true],
		['odbc', 'db', 'ODBC', 'logo_odbc.png', true, null, 'odbc'],
		// 8.4 IN-04. Variants: their own card and logo, the driver (8th) and the usual port (9th) of the engine behind them
		['mariadb', 'db', 'IN04_MARIADB', 'logo_mariadb.png', false, null, null, 'mysql', '3306'],
		['azuresql', 'db', 'IN04_AZURE', 'logo_azuresql.png', false, null, null, 'sqlsrv', '1433'],
		['redshift', 'db', 'IN04_REDSHIFT', 'logo_redshift.png', true, null, null, 'pgsql', '5439'],
		['cockroach', 'db', 'IN04_COCKROACH', 'logo_cockroachdb.png', true, null, null, 'pgsql', '26257'],
		['timescale', 'db', 'IN04_TIMESCALE', 'logo_timescaledb.png', true, null, null, 'pgsql', '5432'],
		['supabase', 'db', 'IN04_SUPABASE', 'logo_supabase.png', true, null, null, 'pgsql', '5432'],
		['snowflake', 'db', 'IN04_SNOWFLAKE', 'logo_snowflake.png', true, null, 'curl'],
		['bigquery', 'db', 'IN04_BIGQUERY', 'logo_bigquery.png', true, null, 'curl'],
		['ibm', 'db', 'IN04_DB2', 'logo_db2.png', true, null, 'ibm'],
		['clickhouse', 'db', 'IN04_CLICKHOUSE', 'logo_clickhouse.png', true, null, 'curl', null, '8123'],
		['firebird', 'db', 'IN04_FIREBIRD', 'logo_firebird.png', true, null, 'firebird'],
	];

	async function openData(col) {
		const main = $('#x-main');
		main.innerHTML = `<div class="x-page"><div class="x-empty" style="padding-top:120px"><div class="x-spinner"></div></div></div>`;
		paintStatus(`<span><b>${tx('PANEL')}</b> ${col + 1}</span>`);
		let d;
		try {
			d = await api('ds', { query: { col } });
		} catch (e) {
			if (!e.silent) main.innerHTML = `<div class="x-page"><div class="x-alert x-alert-danger">${ic('error')}<div>${esc(e.message)}</div></div></div>`;
			return;
		}
		if (S.route !== 'data' || S.routeParam !== col) return;
		const boot = S.boot;
		const f = d.form;
		/* connector shown first: the one in use */
		let current = d.selected === 'csv' ? 'upload' : (d.flavor && drvOf(d.flavor) === d.selected && d.flavor !== d.selected ? d.flavor : d.selected);
		main.innerHTML = `<div class="x-page">
			<div class="x-page-head">
				<div><h1>${tc('DATA_SOURCE_SETTING')}</h1><p>${tx('PANEL')} ${col + 1}${strip(d.title) ? ' · ' + esc(strip(d.title)) : ''} — ${tx('HOW_CONNECT_YOUR_DATA')}</p></div>
				<div class="x-row" style="gap:8px">
					<a class="x-btn x-btn-ghost x-btn-sm" href="https://dashboardbuilder.net/documentation" target="_blank" rel="noopener">${ic('menu_book', 'i-sm')}${tx('USERGUIDE')}</a>
					<button class="x-btn x-btn-sm" data-a="cancel">${ic('close', 'i-sm')}${tx('CANCEL')}</button>
				</div>
			</div>
			<div class="x-ds no-form">
				<div class="x-col" style="gap:14px;min-width:0">
					<div class="x-search">${ic('search', 'i-sm')}<input class="x-input" type="search" placeholder="${tx('SEARCH')}" aria-label="${tx('SEARCH')}"></div>
					<div class="x-connectors" role="list"></div>
				</div>
				<div class="x-ds-form" hidden></div>
			</div>
		</div>`;
		$('[data-a="cancel"]', main).addEventListener('click', () => go('/'));
		const grid = $('.x-connectors', main);
		const formHost = $('.x-ds-form', main);
		const layout = $('.x-ds', main);

		/* 8.4: the cards are in alphabetical order of the name shown (in the language of the user) */
		CONNECTORS.slice().sort((a, b) => strip(t(a[2])).localeCompare(strip(t(b[2])), undefined, { sensitivity: 'base' })).forEach(([id, kind, key, logo, premium, descKey, needs]) => {
			const locked = premium && d.limited;
			const unavailable = needs && !boot[needs];
			const label = strip(t(key));
			const desc = descKey ? strip(t(descKey)) : strip(t('CONNECTTO')) + ' ' + label + (id === 'mysql' ? ' ' + strip(t('DATABASE')) : '');
			const inUse = current === id;
			const card = h(`<button type="button" class="x-connector${locked || unavailable ? ' is-locked' : ''}${inUse ? ' active' : ''}" role="listitem" data-id="${id}" ${locked || unavailable ? 'aria-disabled="true"' : ''}>
				${locked ? `<span class="x-crown" title="${tx('UPGRADE_LICENSE')}">${DIAMOND}</span>` : ''}
				<div class="x-connector-top"><span class="x-connector-logo"><img src="${BASE}assets/img/${logo}" alt=""></span>
					<div style="min-width:0"><h4>${esc(label)}</h4><p title="${esc(desc)}">${esc(desc)}</p></div></div>
				<div class="x-connector-foot"><span>${kind === 'db' ? 'DATABASE' : kind === 'file' ? 'FILE' : 'URL'}</span>
					${inUse ? `<span class="x-badge ${d.connected ? 'ok' : 'bad'}">${d.connected ? tx('CONNECTED') : tx('NOTCONNECTED')}</span>` : ic(document.documentElement.dir === 'rtl' ? 'chevron_left' : 'chevron_right', 'x-connector-arrow i-sm')}</div>
			</button>`);
			if (locked) card.title = strip(t('UPGRADE_LICENSE'));
			else if (unavailable) card.title = strip(t('IN04_DRIVER'));
			card.addEventListener('click', () => {
				if (locked) { toast(strip(t('UPGRADE_LICENSE')), 'bad'); return; }
				if (unavailable) return;
				pick(id);
			});
			grid.append(card);
		});

		$('input[type=search]', main).addEventListener('input', (e) => {
			const q = e.target.value.trim().toLowerCase();
			$$('.x-connector', grid).forEach((c) => { c.hidden = q && !c.textContent.toLowerCase().includes(q); });
		});

		function pick(id) {
			current = id;
			$$('.x-connector', grid).forEach((c) => c.classList.toggle('active', c.dataset.id === id));
			layout.classList.remove('no-form');
			formHost.hidden = false;
			const conn = CONNECTORS.find((c) => c[0] === id);
			renderForm(conn);
			if (window.innerWidth < 1100) formHost.scrollIntoView({ behavior: 'smooth', block: 'start' });
		}

		function renderForm([id, kind, key, logo]) {
			const sameKind = (id === 'upload' || id === 'excel') ? d.selected === 'csv' : (d.selected === drvOf(id) && (current === id));
			const title = kind === 'file' && id !== 'sqlite' ? strip(t('SELECT_XLS_CSV')) : strip(t(key)) + ' ' + strip(t('AUTHENTICATION'));
			const card = h(`<form class="x-card" autocomplete="off" novalidate>
				<div class="x-card-head"><span class="x-connector-logo" style="width:32px;height:32px"><img src="${BASE}assets/img/${logo}" alt="" style="max-width:24px;max-height:22px"></span><h3>${esc(title)}</h3>
					<button type="button" class="x-btn x-btn-ghost x-btn-xs x-icon-only" data-a="back" style="margin-inline-start:auto" title="${tx('CANCEL')}">${ic('close', 'i-sm')}</button></div>
				<div class="x-card-body x-col" style="gap:14px">
					<div class="db-message"></div>
				</div>
				<div class="x-card-foot x-row" style="justify-content:flex-end;gap:8px;padding:12px 14px;border-top:1px solid var(--border)">
					<button type="button" class="x-btn" data-a="cancel2">${tx('CANCEL')}</button>
					<button type="submit" class="x-btn x-btn-primary" data-a="connect">${ic('power', 'i-sm')}${tx('CONNECT')}</button>
				</div>
			</form>`);
			const body = $('.x-card-body', card);
			if (kind === 'db') {
				const odbc = id === 'odbc';
				const wh = id === 'snowflake', bq = id === 'bigquery', web = wh || bq;   // 8.4 IN-04: Snowflake and BigQuery are reached over the web
				const hostLbl = wh ? tx('IN04_ACCOUNT') : bq ? tx('IN04_PROJECT') : tx('HOST');
				const userLbl = wh ? tx('IN04_WAREHOUSE') : tx('USER');
				const passLbl = wh ? tx('IN04_TOKEN') : bq ? tx('IN04_KEY') : tx('PASSWORD');
				const dbLbl = odbc ? tx('DS_NAME') : bq ? tx('IN04_DATASET') : tx('DB_NAME');
				body.insertAdjacentHTML('beforeend', `
					${odbc ? '' : `<div class="x-row" style="gap:10px;align-items:flex-start">
						<div class="x-field" style="flex:2"><label for="ds-host">${hostLbl}</label><input class="x-input" id="ds-host" name="host" placeholder="${hostLbl}" value="${esc(sameKind ? f.host : '')}" ${bq ? '' : 'required'}></div>
						${web ? '' : `<div class="x-field" style="flex:1"><label for="ds-port">${tx('PORT')}</label><input class="x-input" id="ds-port" name="port" placeholder="${tx('PORT')}" value="${esc(sameKind ? f.port : (portOf(id) || ''))}" inputmode="numeric"></div>`}</div>`}
					${drvOf(id) === 'pgsql' || id === 'ibm' || wh ? `<div class="x-field"><label for="ds-schema">${tx('SCHEMA')}</label><input class="x-input" id="ds-schema" name="schema" placeholder="${tx('SCHEMA')}" value="${esc(sameKind ? f.schema : '')}"></div>` : ''}
					${bq ? `<div class="x-field"><label for="ds-schema">${tx('IN04_LOCATION')}</label><input class="x-input" id="ds-schema" name="schema" placeholder="US, EU ..." value="${esc(sameKind ? f.schema : '')}"></div>` : `<div class="x-field"><label for="ds-user">${userLbl}</label><input class="x-input" id="ds-user" name="user" placeholder="${userLbl}" value="${esc(sameKind ? f.user : '')}" autocomplete="off" ${odbc ? '' : 'required'}></div>`}
					<div class="x-field"><label for="ds-pass">${passLbl}</label>
						<div class="x-input-group"><input class="x-input" type="password" id="ds-pass" name="password" placeholder="${passLbl}" autocomplete="new-password">
						<button type="button" class="x-btn x-btn-ghost x-btn-sm x-icon-only x-input-btn" data-eye="ds-pass" aria-label="Show password">${ic('visibility')}</button></div></div>
					<div class="x-field"><label for="ds-dbname">${dbLbl}</label><input class="x-input" id="ds-dbname" name="dbname" placeholder="${tx('TYPE_YOUR_DATABASE_NAME')}" value="${esc(sameKind ? f.dbname : '')}" required></div>
					${web ? '' : `<label class="x-check"><input type="checkbox" name="ssl" ${sameKind && f.ssl ? 'checked' : ''}> ${tx('SSL_ENABLED')}</label>`}`);
				$('#ds-pass', body).value = sameKind ? f.password : '';
				bindEyes(body);
			} else if (kind === 'file') {
				const sqlite = id === 'sqlite';
				const exts = sqlite ? ['db', 'sqlite'] : ['csv', 'xlsx', 'xls', 'pdf'];
				const accept = sqlite ? '.db,.sqlite' : '.csv,.xlsx,.xls,.pdf'; // PDF tables are read by editor_pdf_rows() on the server
				body.insertAdjacentHTML('beforeend', `
					<label class="x-drop">${ic('upload_file')}<span><b>${tx('CHOOSE_FILES')}</b></span><span>${tx('DRAG_DROP')}</span>
						<span class="x-mono" style="font-size:11px">${accept.replace(/\./g, '').toUpperCase().replace(/,/g, ' · ')}</span>
						<span class="x-drop-file">${esc(sameKind ? f.file : '')}</span>
						<input type="file" name="fileToUpload" accept="${accept}"></label>
					<input type="hidden" name="selectedfile" value="">
					<div class="x-label" style="margin-top:4px">${tx('FILE_NAME')}</div>
					<div class="x-ds-files"></div>`);
				const files = d.files.filter((x) => exts.includes(x.ext));
				const list = $('.x-ds-files', body);
				const fileIcon = (ext) => ({ pdf: 'picture_as_pdf', csv: 'csv', db: 'database', sqlite: 'database' }[ext] || 'table_view');
				list.innerHTML = files.length ? `<div class="x-table-wrap" style="max-height:260px"><table class="x-table x-files"><tbody>${files.map((x) => `
					<tr data-file="${esc(x.file)}" tabindex="0" class="${sameKind && f.file === x.file ? 'active' : ''}"><td style="width:28px;color:var(--primary-2)">${ic(fileIcon(x.ext), 'i-sm')}</td><td><b>${esc(x.file)}</b></td><td class="x-mono" style="font-size:11px;white-space:nowrap">${esc(x.size)}</td><td class="x-muted" style="font-size:11px;white-space:nowrap">${esc(fmtDate(x.time))}</td></tr>`).join('')}</tbody></table></div>`
					: `<div class="x-help">—</div>`;
				const shown = $('.x-drop-file', body);
				const input = $('input[type=file]', body);
				const drop = $('.x-drop', body);
				$$('tr[data-file]', list).forEach((tr) => {
					const sel = () => {
						$$('tr', list).forEach((r) => r.classList.remove('active'));
						tr.classList.add('active');
						card.selectedfile.value = tr.dataset.file;
						input.value = '';
						shown.textContent = tr.dataset.file;
					};
					tr.addEventListener('click', sel);
					tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') sel(); });
				});
				const checkFile = () => {
					const msg = $('.db-message', body);
					msg.innerHTML = '';
					const file = input.files[0];
					if (!file) return;
					const ok = new RegExp('\\.(' + accept.replace(/\./g, '').split(',').join('|') + ')$', 'i').test(file.name);
					if (!ok) {
						input.value = '';
						msg.innerHTML = `<div class="x-alert x-alert-danger">${ic('error')}<div><strong>${tx('INVALID_FILE')}</strong><div>${tx('MOREDETAILS')} <a href="https://dashboardbuilder.net/documentation" target="_blank" rel="noopener">${tx('USERGUIDE')}</a></div></div></div>`;
						shown.textContent = '';
						return;
					}
					card.selectedfile.value = '';
					$$('tr', list).forEach((r) => r.classList.remove('active'));
					shown.textContent = file.name;
				};
				input.addEventListener('change', checkFile);
				['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, () => drop.classList.add('over')));
				['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, () => drop.classList.remove('over')));
			} else {
				body.insertAdjacentHTML('beforeend', `
					<div class="x-field"><label for="ds-url">${id === 'json' ? tx('JSON') : tx('GOOGLE_SHEET_FILE')} URL</label>
						<input class="x-input x-mono" type="url" id="ds-url" name="url" placeholder="${tx('VALID_URL')}" pattern="https?://.*" value="${esc(sameKind ? f.url : '')}" required style="font-size:12px"></div>
					<input type="hidden" name="urltype" value="${id === 'json' ? 'json' : 'google'}">`);
			}
			$('[data-a="back"]', card).addEventListener('click', closeForm);
			$('[data-a="cancel2"]', card).addEventListener('click', () => go('/'));
			card.addEventListener('submit', (e) => { e.preventDefault(); connect(card, id, kind); });
			formHost.innerHTML = '';
			formHost.append(card);
			const first = $('input:not([type=hidden]):not([type=file]):not([type=checkbox])', card);
			if (first) setTimeout(() => first.focus(), 30);
		}

		function closeForm() {
			formHost.hidden = true;
			formHost.innerHTML = '';
			layout.classList.add('no-form');
			$$('.x-connector', grid).forEach((c) => c.classList.toggle('active', false));
		}

		async function connect(form, id, kind) {
			const msg = $('.db-message', form);
			msg.innerHTML = '';
			/* required fields (7.x browser validation) */
			const bad = $$('input[required]', form).find((i) => !i.value.trim() || (i.type === 'url' && !/^https?:\/\//i.test(i.value.trim())));
			if (bad) {
				bad.focus();
				const lbl = bad.type === 'url' ? t('VALID_URL') : (bad.name === 'dbname' ? t('TYPE_YOUR_DATABASE_NAME') : strip(t(bad.name === 'host' ? 'HOST' : bad.name === 'user' ? 'USER' : 'DB_NAME')));
				msg.innerHTML = `<div class="x-alert x-alert-danger">${ic('error')}<div>${esc(strip(lbl))}</div></div>`;
				return;
			}
			if (kind === 'file' && !form.selectedfile.value && !(form.fileToUpload.files && form.fileToUpload.files[0])) {
				msg.innerHTML = `<div class="x-alert x-alert-danger">${ic('error')}<div>${tx('SELECT_FILE')}</div></div>`;
				return;
			}
			const fd = new FormData(form);
			fd.append('col', col);
			if (kind === 'db') { fd.append('source', 'ADatabase'); fd.append('rdbms', drvOf(id)); fd.append('flavor', id); }
			else if (kind === 'file') { fd.append('source', id === 'sqlite' ? 'ADatabase' : 'upload'); fd.append('rdbms', id === 'sqlite' ? 'sqlite' : ''); }
			else { fd.append('source', 'url'); fd.append('rdbms', ''); }
			if (!fd.get('fileToUpload') || !fd.get('fileToUpload').name) fd.delete('fileToUpload');
			const btn = $('[data-a="connect"]', form);
			setBtnBusy(btn, true);
			try {
				const r = await api('ds_save', { body: fd });
				setBtnBusy(btn, false);
				if (r.connected) {
					toast(strip(r.message)); // same toast as "Save changes"; no extra OK step
					go('/');
					if (kind === 'db' || (kind === 'file' && id === 'sqlite')) tplAfterConnect('db', '');
					else if (kind === 'file') tplAfterConnect('file', (fd.get('selectedfile') || (fd.get('fileToUpload') && fd.get('fileToUpload').name) || '').toString().split(/[\\/]/).pop());
					return;
				} else {
					msg.innerHTML = `<div class="x-alert x-alert-danger">${ic('error')}<div><strong>${esc(strip(r.message))}</strong>
						${r.error ? `<div style="margin-top:4px;word-break:break-word">${esc(r.error)}</div>` : ''}
						<div style="margin-top:4px">${tx('MOREDETAILS')} <a href="https://dashboardbuilder.net/documentation" target="_blank" rel="noopener">${tx('USERGUIDE')}</a></div></div></div>`;
				}
				msg.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
			} catch (e) {
				setBtnBusy(btn, false);
				msg.innerHTML = `<div class="x-alert x-alert-danger">${ic('error')}<div>${esc(e.message)}</div></div>`;
			}
		}

		if (current) pick(current);
	}

	// ======================================================= chart studio
	/* 7.x layoutsetting.php (Chart settings): traces, data analysis, style,
	   drill-through, properties, SQL tabs, tables, pivot, preview, save / clear */
	const CHART_TYPES = [
		['area', 'area_chart', 'Area'], ['bar', 'bar_chart', 'Bar'], ['line', 'show_chart', 'Line'],
		['histogram', 'equalizer', 'Histogram'], ['stack', 'stacked_bar_chart', 'Stack'], ['pie', 'pie_chart', 'Pie'],
		['donut', 'donut_large', 'Donut'], ['bubble', 'bubble_chart', 'Bubble'], ['sunburst', 'data_usage', 'Sunburst'],
		['kpichart', 'trending_up', 'KPI Chart'], ['charttable', 'table_chart', 'Table'], ['gauge', 'speed', 'Gauge'],
		['map', 'public', 'Map'], ['heatmap', 'grid_on', 'Heatmap'], ['scatter3d', 'view_in_ar', '3D Chart'], ['sankey', 'alt_route', 'Sankey'],
		['box', 'candlestick_chart', 'Box Plot'], ['pareto', 'analytics', 'Pareto'],   // 8.4: bars high to low plus the cumulative % line
	];
	const FREE_TYPES = ['area', 'bar', 'line', 'kpichart'];   // 8.4: Bar, Line, Area and KPI are free; the other types show a gold diamond over a greyscale icon
	/* 8.4 (FE-05): the gold diamond that marks what the free edition does not include (chart types, database connectors) */
	const DIAMOND = `<svg class="x-diamond" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12l4 6-10 12L2 9z" fill="#f5b82e" stroke="#b7791f" stroke-width="1.2" stroke-linejoin="round"/><path d="M2 9h20M9 3l-2 6 5 12M15 3l2 6-5 12" fill="none" stroke="#fff3c4" stroke-width="1" stroke-linejoin="round"/></svg>`;
	const TRACE_TYPES = ['area', 'bar', 'line', 'histogram', 'stack'];
	const NO_ADD_TRACE = ['numberchart', 'number', 'map', 'sunburst', 'gauge', 'charttable', 'donut', 'pie', 'kpichart', 'heatmap'];
	const REFRESH_TYPES = ['line', 'bar', 'area', 'stack', 'histogram', 'pie', 'donut', 'gauge', 'kpichart', 'bubble'];
	const STREAM_TYPES = ['line', 'bar', 'area', 'stack', 'histogram'];
	const NUM_MODELS = [['SUM', 'SUM'], ['AVG', 'AVG'], ['COUNT', 'COUNT'], ['MAX', 'MAX'], ['MIN', 'MIN'], ['VAR', 'VAR'], ['STD', 'STDEV']];
	const DATE_MODELS = [['YEAR', 'YEAR'], ['QTR', 'QUARTER'], ['MON', 'MONTH'], ['WEEK', 'WEEK'], ['DAY', 'DAY']];   // 8.4: Week and Day added
	const MAPS = [['world', 'World'], ['usa', 'USA'], ['africa', 'Africa'], ['asia', 'Asia'], ['europe', 'Europe'], ['north america', 'North America'], ['south america', 'South America']];
	const UNICODE = [
		36, 163, 165, 8364, 8377, 9888, 10004, 10060, 128308, 128994, 128993, 128276, 11088, 128077, 128078, 128200, 128201, 128202,
		128295, 128736, 128187, 128221, 128100, 128101, 128337, 9993, 128197, 10145, 11014, 11015, 128679, 128640, 128161, 128214, 128681, 9989,
		9940, 9889, 128172, 128246, 127760, 128206, 128712, 128275, 128190, 128193, 128467, 128421, 128188,
		128176, 128178, 128184, 128181, 128182, 128183, 127942, 127775, 128269, 128274,
		128272, 128204, 128205, 128218, 128225, 128226, 128227, 128229, 128230, 128173,

		// Finance
		8360, 8358, 8361, 8369, 8721,

		// Analytics
		8593, 8595, 8599, 8600, 9678, 9650, 9660,

		// Business
		9823, 9817, 9742, 9635, 9670, 9734,

		// Operations
		9881, 9878, 9992, 9744, 9636, 9638, 9986,

		// Security
		9745, 10003, 10006, 8857, 9746, 10010
	];

	const colOf = (v) => { const m = /\{col\}([^{]*)\{\/col\}/i.exec(String(v || '')); return m ? m[1] : ''; };
	const typeLabel = (ty) => (ty === 'box' ? strip(t('BOX_PLOT', 'Box Plot')) : (CHART_TYPES.find((c) => c[0] === ty) || [ty, '', ty === 'number' || ty === 'numberchart' ? 'Number' : ty])[2]);

	/* 7.x colorshade() */
	function colorshade(col, amt) {
		let c = String(col || '#ffffff').replace('#', '');
		const num = parseInt(c, 16) || 0;
		const cl = (v) => Math.max(0, Math.min(255, v));
		const r = cl((num >> 16) + amt), g = cl(((num >> 8) & 0xff) + amt), b = cl((num & 0xff) + amt);
		return '#' + ((r << 16) | (g << 8) | b).toString(16).padStart(6, '0');
	}

	let E = null;      // state of the open chart settings screen

	async function openChart(col) {
		const main = $('#x-main');
		main.innerHTML = `<div class="x-page"><div class="x-empty" style="padding-top:120px"><div class="x-spinner"></div></div></div>`;
		paintStatus(`<span><b>${tx('PANEL')}</b> ${col + 1}</span>`);
		let d;
		try {
			d = await api('editor', { query: { col } });
		} catch (e) {
			if (!e.silent) main.innerHTML = `<div class="x-page"><div class="x-alert x-alert-danger">${ic('error')}<div>${esc(e.message)}</div></div></div>`;
			return;
		}
		if (S.route !== 'chart' || S.routeParam !== col) return;
		const v = d.values;
		const isDb = d.source === 'ADatabase';
		const nTr = Math.max(1, v.xaxis.filter((x, i) => i === 0 || x).length);
		const traces = [];
		for (let i = 0; i < nTr; i++) {
			traces.push({
				type: v.type[i] || (i === 0 ? 'area' : 'area'),
				X: v.xaxis[i] || '', Y: v.yaxis[i] || '', size: v.size[i] || '', text: v.text[i] || '',
				maptype: v.maptype[i] || 'world', tracename: v.tracename[i] || '', yntitle: v.yntitle[i] || '',
				xmodel: v.xmodel[i] || '', xsort: v.xsort[i] || '', ymodel: v.ymodel[i] || '', ysort: v.ysort[i] || '',
				...fcParse(v.forecast[i]), color: v.color[i] || '#ffffff', open: i === 0, pane: 'data',
			});
		}
		E = {
			col, d, isDb, traces,
			queries: v.sql.length ? v.sql.slice() : [''],
			tab: 1,
			result: isDb ? { cols: [], rows: [], types: [], tab: 0 } : (d.result || { cols: [], rows: [], types: [] }),
			options: isDb ? [] : (d.options || []),
			ran: false,
			p: {
				title: v.title, name: v.name, xaxistitle: v.xaxistitle, yaxistitle: v.yaxistitle,
				height: v.height || '0', width: v.width || '0', legposition: v.legposition,
				smartquery: v.smartquery === 'true' ? 'true' : 'false', filter: v.filter === 'true' ? 'true' : 'false',
				csvdata: v.csvdata === 'true' ? 'true' : 'false', dropdown: v.dropdown === 'true' ? 'true' : 'false',
				datalabel: v.datalabel === 'true' ? 'true' : 'false', showgrid: v.showgrid === 'false' ? 'false' : 'true',
				showline: v.showline === 'false' ? 'false' : 'true', orientation: v.orientation === 'h' ? 'h' : 'v',
				side: v.side === 'right' ? 'right' : 'left', plot: v.plot === 'static' ? 'static' : 'dynamic',
				refresh: v.refresh || '0', streaming: v.streaming === 'y' ? 'y' : 'n',
				chart_font_color: v.chart_font_color || '', chart_bg_color: v.chart_bg_color || '', border_color: v.border_color || '',
				borderwidth: v.borderwidth || '0', tablefontsize: v.tablefontsize || '9',
				total_show: v.total_show === 'true' ? 'true' : 'false', total_width: v.total_width || '1',
				kpichartformula: v.kpichartformula || 'SUM', kpichartpar: v.kpichartpar || '100', sparkline: v.sparkline === 'on',
				indicator: v.indicator === 'on', percentage: v.percentage === 'on', prefix: v.prefix || '', suffix: v.suffix || '',
				sumfield: v.sumfield.slice(), tablefield: v.tablefield.slice(),
				drill_enable: v.drillthrough_enable === 'on' || v.drillthrough_enable === 'filter',
				heatagg: ['avg', 'count'].includes(v.heatagg) ? v.heatagg : 'sum',
				boxpoints: ['all', 'none'].includes(v.boxpoints) ? v.boxpoints : 'outliers', boxmean: v.boxmean === 'true' ? 'true' : 'false',
				drillthrough: v.drillthrough || '', drillthrough_comprision: v.drillthrough_comprision || '==', drillthrough_page: v.drillthrough_page || '1',
				clickaction: ['drilldown', 'filter'].includes(v.clickaction) ? v.clickaction : 'drillthrough',
			},
			dirty: false,
			open: { drill: false, props: false, result: false },
			table: '',
		};
		if (!d.inPage && !E.p.drillthrough) E.p.drillthrough = 'x';
		leaveGuard = async () => !E || !E.dirty || confirmBox(tx('LEAVE_UNSAVED', 'You have unsaved changes. Leave this screen?'), { title: tx('CHART_SETTINGS'), icon: ic('warning'), danger: true, ok: tx('CONFIRM_YES') });
		renderStudio();
		if (isDb) {
			if (strip(E.queries[0]).trim()) runQuery(1, true);
			else if (!E.traces[0].X && d.tables && d.tables.length) selectTable(d.tables[0]);
			else updateChart();
		} else {
			fillDefaults();
			renderTraces();
			renderSide();
			renderResult();
			updateChart();
		}
	}

	function dirty() { if (E) E.dirty = true; }

	/* the option list of a column select (X, Y, size, text) */
	function fieldOptions(saved) {
		const out = [];
		if (saved) out.push({ value: saved, label: E.isDb ? saved.slice(0, 5) + ' ' + colOf(saved) : colOf(saved) });
		E.options.forEach((o) => { if (o.value !== saved) out.push(o); });
		return out;
	}

	/* 7.x: a select shows its first option when nothing was saved */
	function fillDefaults() {
		if (!E.options.length) return;
		const first = E.options[0].value;
		E.traces.forEach((tr) => { ['X', 'Y', 'size', 'text'].forEach((k) => { if (!tr[k]) tr[k] = first; }); });
	}

	/* column type from the result grid: number / date / string, or '' when the column is not in it.
	   7.x looked at the first row only; here all shown rows count, so dates such as
	   "2026-01-01 00:00:00" and numbers with empty cells are recognised. */
	function isType(name) {
		const cols = E.result.cols || [];
		const i = cols.indexOf(name);
		if (i < 0) return '';
		const vals = (E.result.rows || []).map((r) => r[i]).filter((v) => v !== null && v !== undefined && String(v).trim() !== '');
		if (!vals.length) return (E.result.types || [])[i] || 'string';
		if (vals.every((v) => /^-?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(String(v).trim()))) return 'number';
		const isDate = (v) => {
			const t = String(v).trim();
			if (!/\d/.test(t) || /^\d+$/.test(t)) return false;
			if (!/^(\d{4}[-/.]\d{1,2}([-/.]\d{1,2})?|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|[A-Za-z]{3,9}[ -]\d{1,2},? \d{4}|\d{1,2}[ -][A-Za-z]{3,9}[ -]\d{2,4}|[A-Za-z]{3}-\d{2,4})/.test(t)) return false;
			return !isNaN(Date.parse(t.replace(' ', 'T'))) || !isNaN(Date.parse(t));
		};
		if (vals.every(isDate)) return 'date';
		return 'string';
	}

	// ------------------------------------------------------------- layout
	function renderStudio() {
		const d = E.d;
		const main = $('#x-main');
		main.innerHTML = `
			<div class="x-studio-head">
				<span class="x-modal-icon">${ic('insert_chart')}</span>
				<div style="min-width:0"><h1>${tx('CHART_SETTINGS')} <span class="x-badge">${tx('PANEL')} ${E.col + 1}</span><button type="button" class="x-badge x-hbtn" data-sec="drill" aria-pressed="false" hidden>${ic('alt_route', 'i-xs')}${tx('DRILL', 'Drill')}</button><button type="button" class="x-badge x-hbtn" data-sec="budget" aria-pressed="false" hidden>${ic('speed', 'i-xs')}${tx('PL_BUDGET', 'Budget')}</button></h1>
					<p>${E.isDb ? `${ic('database', 'i-xs')} ${esc((d.rdbms || '').toUpperCase())}` : `${ic('table_view', 'i-xs')} ${esc(d.file || '')}`}${d.error ? ` · <span style="color:var(--danger)">${esc(d.error)}</span>` : ''}</p></div>
			</div>
			<div class="x-studio${E.isDb ? '' : ' no-right'}">
				<div class="x-studio-col" id="st-left">
					<div id="st-traces" class="x-col" style="gap:10px"></div>
					<div id="st-drill" hidden></div>
					<div id="st-props"></div>
				</div>
				<div class="x-studio-col" id="st-center">
					${E.isDb ? `<div class="x-sql" id="st-sql"></div>` : ''}
					<div class="x-card x-preview-card">
						<div class="x-card-head"><h3>${ic('monitoring', 'i-sm')} ${tx('PREVIEW')}</h3>
							<span class="x-muted x-mono st-type-name" style="font-size:11px;margin-inline-start:auto"></span></div>
						<div class="x-preview-stage" id="layoutsettingchart">
							<!-- charts with Filter on write their filter widgets into this bar (as on the dashboard); hidden here -->
							<span id="defaultfilterid" hidden><span id="datefilteridshow"></span><span id="numberfilteridshow"></span><span id="filteridshow"></span></span>
							<div id="chartupdate"></div>
							<div class="x-preview-empty" id="st-empty">${ic('insert_chart')}<b>${tx('SELECT_X_Y')}</b><span>${E.isDb ? tx('ENTER_YOUR_QUERY') : ''}</span></div></div>
					</div>
					<div class="x-card" id="st-result"></div>
				</div>
				${E.isDb ? `<div class="x-studio-col" id="st-right"></div>` : ''}
			</div>
			<div class="x-studio-foot">
				<span class="x-muted" style="font-size:12px" id="st-dirty"></span>
				<span class="x-grow"></span>
				<button class="x-btn" data-a="cancel">${tx('CANCEL')}</button>
				<button class="x-btn x-btn-success" data-a="clear">${ic('backspace', 'i-sm')}${tx('CLEAR_DATA')}</button>
				<button class="x-btn x-btn-primary" data-a="save">${ic('save', 'i-sm')}${tx('SAVE_CHANGES')}</button>
			</div>`;
		$('[data-a="cancel"]', main).addEventListener('click', () => { E.dirty = false; go('/'); });
		$$('.x-hbtn', main).forEach((b) => b.addEventListener('click', () => {
			const k = b.dataset.sec;
			plShowInit();
			if (k === 'budget') { plToggle(); return; }   // on / off
			E.show.drill = !E.show.drill;   // show / hide
			if (E.show.drill) E.open.drill = true;
			renderSide();
			paintHeadBtns();
		}));
		$('[data-a="clear"]', main).addEventListener('click', clearChart);
		$('[data-a="save"]', main).addEventListener('click', saveChart);
		main.addEventListener('input', () => { dirty(); paintDirty(); });
		main.addEventListener('change', () => { dirty(); paintDirty(); });
		renderTraces();
		renderSide();
		if (E.isDb) { renderSql(); renderRight(); }
		renderResult();
	}

	function paintDirty() {
		const el = $('#st-dirty');
		if (el) el.innerHTML = E.dirty ? `${ic('edit', 'i-xs')} ${tx('UNSAVED', 'Unsaved changes')}` : '';
	}

	// ------------------------------------------------------------- traces
	function selectHtml(name, opts, value, attrs = '') {
		return `<select class="x-select x-input-sm" data-f="${name}" ${attrs}>${opts.map((o) => `<option value="${esc(o.value)}"${o.value === value ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`;
	}

	function renderTraces() {
		plSync();   // 8.4 PL-02: a chart type without budget support drops the budget trace before the cards are drawn
		const host = $('#st-traces');
		if (!host) return;
		const t0 = E.traces[0].type;
		const lim = E.d.limited;
		host.innerHTML = '';
		E.traces.forEach((tr, i) => {
			const card = h(`<section class="x-card x-trace${tr.open ? '' : ' is-closed'}" data-tr="${i}">
				<div class="x-trace-head" role="button" tabindex="0" aria-expanded="${tr.open}">
					<span class="x-trace-no">${i + 1}</span>
					<span class="x-trace-name">${tr.budget === '1' && i > 0 ? tx('PL_BUDGET', 'Budget') : tx('TRACE') + ' ' + (i + 1)}</span>
					<span class="x-trace-sub">${esc(typeLabel(i === 0 ? t0 : tr.type))}${tr.X ? ' · ' + esc(colOf(tr.X)) : ''}</span>
					${i === 0 ? `<button class="x-btn x-btn-ghost x-btn-xs x-icon-only" data-a="add" title="${tx('ADD_TRACE')}" ${NO_ADD_TRACE.includes(t0) || E.traces.length >= 20 ? 'hidden' : ''}>${ic('add', 'i-sm')}</button>`
					: `<button class="x-btn x-btn-ghost x-btn-xs x-icon-only" data-a="remove" title="${tx('REMOVE_TRACE')}">${ic('remove', 'i-sm')}</button>`}
					${ic('expand_more', 'x-chev i-sm')}
				</div>
				<div class="x-trace-body">
					<div class="x-subtabs" role="tablist"><button type="button" data-pane="data" class="${tr.pane === 'data' ? 'active' : ''}">${tx('DATA', 'Data')}</button><button type="button" data-pane="style" class="${tr.pane === 'style' ? 'active' : ''}">${tx('STYLE')}</button></div>
					<div class="x-col st-pane-data" style="gap:10px" ${tr.pane === 'data' ? '' : 'hidden'}></div>
					<div class="x-col st-pane-style" style="gap:10px" ${tr.pane === 'style' ? '' : 'hidden'}></div>
				</div>
			</section>`);
			const head = $('.x-trace-head', card);
			const toggle = (e) => { if (e.target.closest('button')) return; tr.open = !tr.open; card.classList.toggle('is-closed', !tr.open); head.setAttribute('aria-expanded', tr.open); };
			head.addEventListener('click', toggle);
			head.addEventListener('keydown', (e) => { if (e.key === 'Enter') toggle(e); });
			const add = $('[data-a="add"]', card); if (add) add.addEventListener('click', addTrace);
			const rm = $('[data-a="remove"]', card); if (rm) rm.addEventListener('click', () => removeTrace(i));
			$$('.x-subtabs button', card).forEach((b) => b.addEventListener('click', () => {
				tr.pane = b.dataset.pane;
				$$('.x-subtabs button', card).forEach((x) => x.classList.toggle('active', x === b));
				$('.st-pane-data', card).hidden = tr.pane !== 'data';
				$('.st-pane-style', card).hidden = tr.pane !== 'style';
			}));
			buildTraceData($('.st-pane-data', card), tr, i, t0, lim);
			buildTraceStyle($('.st-pane-style', card), tr, i, t0);
			host.append(card);
		});
		const nm = $('.st-type-name');
		if (nm) nm.textContent = typeLabel(t0);
		if (plOk() && plMode() === 'T') host.append(plTargetCard(E.traces.length + 1));
		paintHeadBtns();
	}

	function field(label, html, cls = '') {
		return `<div class="x-field x-field-inline ${cls}"><label>${label}</label><div class="x-grow">${html}</div></div>`;
	}

	/* 8.4 PL-02 (13 Dec): the Budget card of a budget column - Budget from, column, Good when, line or bars, legend; the rest follows trace 1 */
	function buildBudgetData(el, tr, t0) {
		const kpi = t0 === 'kpichart';
		const seg = (!kpi && t0 !== 'stack') ? field(tx('CHART_TYPE', 'Chart type'), `<select class="x-select x-input-sm" data-b="type">${[['line', typeLabel('line')], ['bar', typeLabel('bar')]].map(([v, l]) => `<option value="${v}"${tr.type === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`) : '';
		el.innerHTML = `${plFields(kpi)}
			${seg}
			${field(tx('LEGEND'), `<input class="x-input x-input-sm" data-b="tracename" value="${esc(tr.tracename)}">`)}
			${plHint()}
			<div class="x-help" style="font-size:12px">${esc(strip(t('PL_TRACE_HINT', 'Grouped and filtered like trace 1.')))}</div>`;
		plBind(el);
		$$('[data-b]', el).forEach((inp) => inp.addEventListener(inp.tagName === 'SELECT' ? 'change' : 'input', () => {
			const k = inp.dataset.b;
			tr[k] = inp.value;
			dirty(); paintDirty();
			updateChartSoon();
		}));
	}

	function buildTraceData(el, tr, i, t0, lim) {
		const first = i === 0;
		if (!first && tr.budget === '1') { buildBudgetData(el, tr, t0); return; }
		/* labels and visibility - 7.x mySelection() */
		let xl = 'X', yl = 'Y', sizeL = strip(t('SIZE')), textL = strip(t('TEXT'));
		let showX = true, showY = true, showSize = false, showText = false, showMap = false, showType = true, showYn = !first, showLegend = true, showAnalytic = true;
		if (t0 === 'bubble') { showSize = true; showText = true; if (!first) { showType = false; showYn = false; } }
		if (t0 === 'sankey') { showSize = true; sizeL = strip(t('VALUE')); showText = true; if (!first) { showType = false; showYn = false; } }
		if (t0 === 'map') {
			showText = first; xl = strip(t('LOC')); yl = first ? strip(t('VALUE')) : 'Z'; showMap = true;
			if (!first) { showType = false; showYn = false; }
		}
		if (t0 === 'scatter3d') { showSize = true; sizeL = 'Z'; if (!first) showType = false; }
		if (t0 === 'heatmap' && !E.isDb) { textL = strip(t('VALUE', 'Value')); showText = first; showAnalytic = false; }   // heatmap from a file: X across, Y down, Value per square
		if (t0 === 'box') { xl = 'X'; yl = strip(t('VALUE', 'Value')); showAnalytic = false; if (!first) showType = false; }   // box plot: Y = values, X = categories
		if (t0 === 'sunburst') { showSize = true; sizeL = strip(t('LABEL')); if (first) { xl = 'Ids'; yl = 'Parent'; } }
		if (first) {
			if (t0 === 'numberchart' || t0 === 'number') { xl = 'Num'; showY = false; }
			if (t0 === 'gauge') { xl = strip(t('VALUE')); yl = strip(t('MAX')); }
			if (t0 === 'pie' || t0 === 'donut') { xl = strip(t('VALUE')); yl = strip(t('TEXT')); }
			if (t0 === 'charttable') { showX = false; showY = false; showLegend = false; showAnalytic = false; }
			if (t0 === 'kpichart') { xl = 'Y'; showY = false; }
		}
		const types = first ? CHART_TYPES : CHART_TYPES.filter((c) => TRACE_TYPES.includes(c[0]));
		const cur = tr.type === 'number' ? 'numberchart' : tr.type;
		el.innerHTML = `
			${showType ? `<div class="x-type-current" role="button" tabindex="0" aria-expanded="false" data-a="types">
				<span class="x-modal-icon">${ic(typeIcon(cur === 'numberchart' ? 'number' : cur))}</span><div><div class="x-label">${tx('CHART_TYPE', 'Chart type')}</div><b>${esc(typeLabel(cur))}</b></div>${ic('expand_more', 'x-chev i-sm')}</div>
				<div class="x-types" hidden>${types.map(([ty, icon, label]) => {
					const locked = lim && !FREE_TYPES.includes(ty);
					const lbl = ty === 'box' ? typeLabel(ty) : label;
					return `<button type="button" class="x-type${ty === cur ? ' active' : ''}${locked ? ' is-locked' : ''}" data-type="${ty}" title="${esc(lbl)}${locked ? ' · ' + tx('UPGRADE_LICENSE') : ''}" ${locked ? 'aria-disabled="true"' : ''}>${locked ? DIAMOND : ''}${ic(icon)}<span>${esc(lbl)}</span></button>`;
				}).join('')}</div>` : ''}
			${first && t0 === 'kpichart' ? `<label class="x-row x-between"><span>${tx('SPARKLINE')}</span><span class="x-switch"><input type="checkbox" data-p="sparkline" ${E.p.sparkline ? 'checked' : ''}><span class="x-track"></span></span></label>` : ''}
			${showX ? field(esc(xl), selectHtml('X', fieldOptions(tr.X), tr.X)) : ''}
			${showY ? field(esc(yl), selectHtml('Y', fieldOptions(tr.Y), tr.Y)) : ''}
			${first && t0 === 'kpichart' ? kpiHtml() : ''}
			${showSize ? field(esc(sizeL), selectHtml('size', fieldOptions(tr.size), tr.size)) : ''}
			${showText ? field(esc(textL), selectHtml('text', fieldOptions(tr.text), tr.text)) : ''}
			${first && t0 === 'heatmap' && !E.isDb ? field(tx('COMBINE', 'Combine'), `<select class="x-select x-input-sm" data-p="heatagg">${[['sum', tx('SUM', 'Sum')], ['avg', tx('AVERAGE', 'Average')], ['count', tx('COUNT', 'Count')]].map(([v2, l]) => `<option value="${v2}"${E.p.heatagg === v2 ? ' selected' : ''}>${l}</option>`).join('')}</select>`) : ''}
			${showMap ? field(tx('MAP'), `<select class="x-select x-input-sm" data-f="maptype">${MAPS.map(([v2, l]) => `<option value="${v2}"${tr.maptype === v2 ? ' selected' : ''}>${l}</option>`).join('')}</select>`) : ''}
			${showLegend ? field(tx('LEGEND'), `<input class="x-input x-input-sm" data-f="tracename" value="${esc(tr.tracename)}">`) : ''}
			${first && t0 === 'charttable' ? tableFieldsHtml() : ''}
			${showYn ? field(`Y${i + 1}-${tx('TITLE')}`, `<input class="x-input x-input-sm" data-f="yntitle" value="${esc(tr.yntitle)}">`) : ''}
			${showAnalytic ? analyticsHtml(tr) : ''}`;

		/* chart type */
		const cb = $('[data-a="types"]', el);
		if (cb) {
			const grid = $('.x-types', el);
			const tg = () => { grid.hidden = !grid.hidden; cb.setAttribute('aria-expanded', !grid.hidden); };
			cb.addEventListener('click', tg);
			cb.addEventListener('keydown', (e) => { if (e.key === 'Enter') tg(); });
			$$('.x-type', grid).forEach((b) => b.addEventListener('click', () => {
				if (b.classList.contains('is-locked')) { toast(strip(t('UPGRADE_LICENSE')), 'bad'); return; }
				chartChange(b.dataset.type, i);
			}));
		}
		/* column selects + inputs */
		$$('[data-f]', el).forEach((inp) => {
			const f = inp.dataset.f;
			const ev = inp.tagName === 'SELECT' ? 'change' : 'input';
			inp.addEventListener(ev, () => {
				tr[f] = inp.value;
				if (f === 'X' && i === 0 && E.traces[0].type === 'kpichart') tr.Y = tr.X;
				if (f === 'X' || f === 'Y') { paintAnalytics(el, tr); const sub = $(`.x-trace[data-tr="${i}"] .x-trace-sub`); if (sub) sub.textContent = typeLabel(i === 0 ? E.traces[0].type : tr.type) + (tr.X ? ' · ' + colOf(tr.X) : ''); }
				updateChartSoon();
			});
		});
		bindKpi(el);
		bindTableFields(el);
		bindAnalytics(el, tr);
	}

	function kpiHtml() {
		const p = E.p;
		return `<div class="x-col" style="gap:8px">
			${field('&#x2211;(Y)', `<select class="x-select x-input-sm" data-p="kpichartformula">${['SUM', 'AVG', 'COUNT', 'MAX', 'MIN', 'VAR', 'STD'].map((f) => `<option${p.kpichartformula === f ? ' selected' : ''}>${f}</option>`).join('')}</select>`)}
			<div class="x-card" style="padding:10px;display:flex;flex-direction:column;gap:8px;box-shadow:none">
				<label class="x-row x-between"><span>${tx('INDICATOR')}</span><span class="x-switch"><input type="checkbox" data-p="indicator" ${p.indicator ? 'checked' : ''}><span class="x-track"></span></span></label>
				<div class="x-row st-target" style="gap:8px" ${p.indicator ? '' : 'hidden'}>
					<label class="x-label" style="min-width:56px">${tx('TARGET')}</label>
					<input class="x-input x-input-sm" type="number" data-p="kpichartpar" value="${esc(p.kpichartpar)}" style="width:90px">
					<label class="x-row" style="gap:6px;cursor:pointer"><span>%</span><span class="x-switch"><input type="checkbox" data-p="percentage" ${p.percentage ? 'checked' : ''}><span class="x-track"></span></span></label>
				</div>
			</div>
			${field(tx('PREFIX'), unicodeField('prefix', p.prefix))}
			${field(tx('SUFFIX'), unicodeField('suffix', p.suffix))}
		</div>`;
	}

	/* text box with an emoji menu (used for KPI prefix and suffix) */
	function unicodeField(key, value) {
		return `<div style="position:relative"><input class="x-input x-input-sm" data-p="${key}" value="${esc(value)}" style="padding-inline-end:34px">
			<button type="button" class="x-btn x-btn-ghost x-btn-xs x-icon-only" data-a="unicode" title="Insert Unicode" style="position:absolute;inset-inline-end:2px;top:50%;transform:translateY(-50%)">&#128512;</button>
			<div class="x-unicode" hidden>${UNICODE.map((c) => `<button type="button" data-code="${c}">&#${c};</button>`).join('')}</div></div>`;
	}

	function bindKpi(el) {
		$$('[data-p]', el).forEach((inp) => {
			const k = inp.dataset.p;
			const ev = inp.type === 'checkbox' || inp.tagName === 'SELECT' ? 'change' : 'input';
			inp.addEventListener(ev, () => {
				E.p[k] = inp.type === 'checkbox' ? inp.checked : inp.value;
				if (k === 'indicator') { const tg = $('.st-target', el); if (tg) tg.hidden = !inp.checked; }
				updateChartSoon();
			});
		});
		/* prefix and suffix each have their own emoji menu; each one writes into its own input */
		$$('[data-a="unicode"]', el).forEach((ub) => {
			const wrap = ub.parentElement;
			const menuEl = $('.x-unicode', wrap);
			const inp = $('[data-p]', wrap);
			ub.addEventListener('click', (e) => { e.stopPropagation(); menuEl.hidden = !menuEl.hidden; });
			$$('button[data-code]', menuEl).forEach((b) => b.addEventListener('click', () => {
				inp.value += '&#' + b.dataset.code + ';';
				E.p[inp.dataset.p] = inp.value;
				menuEl.hidden = true;
				dirty();
				updateChart();
			}));
			document.addEventListener('mousedown', (e) => { if (!menuEl.hidden && !e.target.closest('.x-unicode') && e.target !== ub) menuEl.hidden = true; });
		});
	}

	function tableFieldsHtml() {
		const cols = E.result.cols && E.result.cols.length ? E.result.cols : null;
		const chips = (key) => {
			const list = cols || E.p[key];
			return `<div class="x-multi" data-multi="${key}">${list.map((c) => `<label class="x-chip${E.p[key].includes(c) ? ' on' : ''}"><input type="checkbox" value="${esc(c)}" ${E.p[key].includes(c) ? 'checked' : ''} hidden>${esc(c)}</label>`).join('') || '<span class="x-muted" style="font-size:11px">—</span>'}</div>`;
		};
		return `<div class="x-col" style="gap:6px"><span class="x-label">${tx('EMPTYROW')}</span>${chips('tablefield')}
			<span class="x-label">&Sigma; ${tx('TOTAL')}</span>${chips('sumfield')}</div>`;
	}

	function bindTableFields(el) {
		$$('[data-multi]', el).forEach((box) => {
			const key = box.dataset.multi;
			$$('input', box).forEach((c) => c.addEventListener('change', () => {
				c.parentNode.classList.toggle('on', c.checked);
				const all = $$('input', box);
				E.p[key] = all.filter((x) => x.checked).map((x) => x.value);
				paintTotals();
				updateChartSoon();
			}));
		});
	}

	/* Data analysis (7.x engine rules, inc/dashboard_dist.php):
	   - Summarise Y (SUM, AVG ...) + Group X  -> one value per X group
	   - Summarise Y without a group on X      -> one grand total
	   - Group X: each value, or by Year / Quarter / Month for dates
	   - Sort: one axis per trace (number or date values)
	   "GRP" = group by each value as it is (the engine groups by the raw X value). */
	const GROUP_EACH = ['GRP', 'Each value'];
	/* 8.4 AN-13: the forecast is saved as "6" or "6:W" (periods : unit) */
	/* built when the panel opens: the language texts (S.T) are not loaded yet when this file starts */
	const fcUnits = () => [['', strip(t('FC_AUTO', 'Auto'))], ['D', strip(t('FC_DAYS', 'Days'))], ['W', strip(t('FC_WEEKS', 'Weeks'))], ['M', strip(t('FC_MONTHS', 'Months'))], ['Q', strip(t('FC_QUARTERS', 'Quarters'))], ['Y', strip(t('FC_YEARS', 'Years'))]];
	/* the Data analysis texts come from the language files (SUM, AVG ... stay as they are) */
	function anLocalize() {
		GROUP_EACH[1] = strip(t('AN_EACH', 'Each value'));
		[['YEAR', 'DR_YEAR', 'Year'], ['QTR', 'DR_QUARTER', 'Quarter'], ['MON', 'DR_MONTH', 'Month'], ['WEEK', 'DR_WEEK', 'Week'], ['DAY', 'DR_DAY', 'Day']].forEach(([c, k, fb]) => { const m = DATE_MODELS.find((x) => x[0] === c); if (m) m[1] = strip(t(k, fb)).toUpperCase(); });
	}
	const anFmt = (k, fb, o) => strip(t(k, fb)).replace(/\{(\w)\}/g, (a, n) => (o[n] != null ? o[n] : a));
	const fcValue = (tr) => ((tr.forecast && tr.forecast !== '0' && tr.fcunit) ? tr.forecast + ':' + tr.fcunit : (tr.forecast || '0')) + ((tr.fcmodel === 'S' && tr.forecast && tr.forecast !== '0') ? ';F=S' : '') + (tr.anmethod ? ';A=' + tr.anmethod + (tr.ansens || '2') : '') + ((tr.fcexplain === '1' && tr.forecast && tr.forecast !== '0') ? ';E=1' : '')
		+ (tr.budget === '1' ? ';B=1' : '') + ((tr.pltarget !== undefined && tr.pltarget !== '' && isFinite(tr.pltarget)) ? ';T=' + Number(tr.pltarget) : '') + (tr.plgood === 'L' && (tr.pltarget !== '' && tr.pltarget !== undefined || (E && E.traces.some((x) => x.budget === '1'))) ? ';G=L' : '') + plColorsValue(tr);
	/* the saved value "6:W;A=Z2;E=1" holds the forecast periods, the unit, the anomaly rule (8.4 AN-13 / AN-15) and,
	   last, whether the plain-language explanation also shows as an on-chart annotation (8.4 sprint 4 / AI-09) */
	function fcParse(raw) {
		const m = /^(\d*)(?::([DWMQY]))?(?:;F=(S))?(?:;A=([ZI])([123]))?(?:;E=(1))?(?:;B=(1))?(?:;T=(-?[\d.]+(?:[eE][-+]?\d+)?))?(?:;G=(L))?(?:;K=([0-9a-fA-F]{6})\.([0-9a-fA-F]{6}))?$/.exec(String(raw || '0'));
		if (!m) return { forecast: String(parseInt(raw, 10) || 0), fcunit: '', fcmodel: '', anmethod: '', ansens: '2', fcexplain: '', budget: '', pltarget: '', plgood: '', plhi: '', pllo: '' };
		return { forecast: m[1] || '0', fcunit: m[2] || '', fcmodel: m[3] || '', anmethod: m[4] || '', ansens: m[5] || '2', fcexplain: m[6] || '', budget: m[7] || '', pltarget: m[8] || '', plgood: m[9] || '', plhi: m[10] ? '#' + m[10].toLowerCase() : '', pllo: m[11] ? '#' + m[11].toLowerCase() : '' };
	}
	const AN_TYPES = ['bar', 'line', 'area'];
	/* 8.4 sprint 5 / PL-02 budget vs actual: trace 1 is the actual; the budget is a column (kept as an extra trace marked budget, grouped
	   like trace 1) or a fixed target. Saved on the forecast value: ";B=1" on the budget trace, ";T=5000" and ";G=L" on trace 1. */
	const PL_TYPES = ['bar', 'line', 'area', 'stack', 'kpichart'];
	/* 8.4 sprint 5: better / worse colours of the budget (default green / red), saved on trace 1 as ";K=16a34a.dc2626" */
	const PL_HI = '#16a34a', PL_LO = '#dc2626';
	function plColorsValue(tr) {
		if (!E || tr !== E.traces[0] || !plMode()) return '';
		const hi = (tr.plhi || PL_HI).toLowerCase(), lo = (tr.pllo || PL_LO).toLowerCase();
		return (hi === PL_HI && lo === PL_LO) ? '' : ';K=' + hi.slice(1) + '.' + lo.slice(1);
	}
	function plColorRows() {
		const t0 = E.traces[0];
		const row = (label, key, val) => field(esc(strip(label)), `<div class="x-row" style="gap:6px"><input type="color" class="x-color" data-plc="${key}" value="${esc(val)}"><span class="x-mono x-muted" style="font-size:11px">${esc(val)}</span></div>`);
		return row(t('PL_COLOR_GOOD', 'Better than budget'), 'plhi', t0.plhi || PL_HI) + row(t('PL_COLOR_BAD', 'Worse than budget'), 'pllo', t0.pllo || PL_LO);
	}
	function plColorBind(el) {
		$$('[data-plc]', el).forEach((inp) => inp.addEventListener('input', () => {
			E.traces[0][inp.dataset.plc] = inp.value;
			const lab = inp.nextElementSibling; if (lab) lab.textContent = inp.value;
			dirty(); paintDirty();
			updateChartSoon();
		}));
	}
	const plTrace = () => E.traces.find((x, k) => k > 0 && x.budget === '1');
	/* which column of trace 1 holds the numbers: Y normally, X on a horizontal bar chart (the engine swaps X and Y only for horizontal line / area) */
	function plMeasureAxis(t0) {
		if (t0.type === 'kpichart') return 'X';
		const ty = isType(colOf(t0.Y)), tX = isType(colOf(t0.X));
		if (ty === 'number') return 'Y';
		if (tX === 'number') return 'X';
		return (E.p.orientation === 'h' && (t0.type === 'bar' || t0.type === 'stack')) ? 'X' : 'Y';
	}
	function plBudgetVal(bt) {
		const t0 = E.traces[0];
		if (bt.bval) return bt.bval;
		if (t0.type === 'kpichart') return bt.X;
		const lc = colOf(plMeasureAxis(t0) === 'X' ? t0.Y : t0.X);
		return colOf(bt.Y) !== lc ? bt.Y : bt.X;
	}
	function plMode() {
		const t0 = E.traces[0];
		if (plTrace()) return 'c:' + colOf(plBudgetVal(plTrace()));
		return (t0.pltarget !== '' && t0.pltarget !== undefined) || t0.plfixed ? 'T' : '';
	}
	function plCols() {
		const t0 = E.traces[0];
		const skip = [colOf(t0.X), colOf(t0.Y)].filter(Boolean);
		const seen = {};
		return E.options.filter((o) => { const c = colOf(o.value); if (!c || seen[c] || skip.includes(c)) return false; seen[c] = 1; const ty = isType(c); return ty === 'number' || ty === ''; });
	}
	/* 8.4 sprint 5 UI (13 Dec): the Budget button in the header turns the budget on and off (light blue = on); everything else is in ONE
	   Budget card under the traces: Budget from (Column / Fixed target), the column or the target value, Good when, then Chart type and
	   Legend for a column. A fixed target has no trace of its own (saved as ";T=" on trace 1), so its card is drawn by renderTraces.
	   The Drill button only shows / hides the Drill box (light blue = open); the box's own "On click" is its off switch. */
	const plOk = () => { const t0 = E.traces[0]; return PL_TYPES.includes(t0.type) && !(t0.type === 'kpichart' && ['VAR', 'STD'].includes(E.p.kpichartformula)); };
	function plFields(kpi) {
		const t0 = E.traces[0];
		const mode = plMode();
		const fixed = mode === 'T';
		const opt = (v, l, on) => `<option value="${esc(v)}"${on ? ' selected' : ''}>${esc(l)}</option>`;
		const from = kpi ? '' : field(esc(strip(t('PL_FROM', 'Budget from'))), `<select class="x-select x-input-sm" data-pl="from">${opt('C', strip(t('PL_COL_OPT', 'Column')), !fixed)}${opt('T', strip(t('PL_TARGET', 'Fixed target')), fixed)}</select>`);
		let second;
		if (fixed) {
			second = field(esc(strip(t('PL_TARGET_VALUE', 'Target value'))), `<input class="x-input x-input-sm" type="number" step="any" data-pl="pltarget" value="${esc(t0.pltarget || '')}">`);
		} else {
			const cur = mode.slice(2);
			const cols = plCols();
			if (cur && !cols.find((o) => colOf(o.value) === cur)) cols.unshift({ value: cur, label: cur });
			second = field(esc(strip(t('PL_COLUMN', 'Budget column'))), `<select class="x-select x-input-sm" data-pl="col">${cols.map((o) => opt(colOf(o.value) || o.value, o.label || colOf(o.value), (colOf(o.value) || o.value) === cur)).join('')}</select>`);
		}
		const good = field(esc(strip(t('PL_GOOD', 'Good when'))), `<select class="x-select x-input-sm" data-pl="plgood">${opt('', strip(t('PL_ABOVE', 'At or above budget')), t0.plgood !== 'L')}${opt('L', strip(t('PL_BELOW', 'At or below budget')), t0.plgood === 'L')}</select>`);
		return from + second + good;
	}
	const plHint = () => `<div class="x-help" style="font-size:12px">${esc(strip(t('PL_HINT', 'Green: on or better than budget. Red: worse. Hover a point for the variance.')))}</div>`;
	function plBind(el) {
		$$('[data-pl]', el).forEach((inp) => inp.addEventListener(inp.tagName === 'SELECT' ? 'change' : 'input', () => {
			const k = inp.dataset.pl;
			if (k === 'from') { if (inp.value === 'T') plSet('T'); else { const c = plCols()[0]; plSet(c ? 'c:' + colOf(c.value) : 'T'); } return; }
			if (k === 'col') { plSet('c:' + inp.value); return; }
			E.traces[0][k] = inp.value;
			dirty(); paintDirty();
			updateChartSoon();
		}));
	}
	/* header button: on = the first number column not used by trace 1 (or a fixed target when there is none); off = budget removed */
	function plToggle() {
		if (plMode()) { plSet(''); return; }
		const c = plCols()[0];
		if (c) plSet('c:' + colOf(c.value));
		else if (E.traces[0].type !== 'kpichart') plSet('T');
	}
	/* the card for a fixed target (no trace behind it) */
	function plTargetCard(no) {
		if (E.plOpen === undefined) E.plOpen = true;
		const card = h(`<section class="x-card x-trace${E.plOpen ? '' : ' is-closed'}" data-tr="pl">
			<div class="x-trace-head" role="button" tabindex="0" aria-expanded="${E.plOpen}">
				<span class="x-trace-no">${no}</span>
				<span class="x-trace-name">${tx('PL_BUDGET', 'Budget')}</span>
				<span class="x-trace-sub">${esc(strip(t('PL_TARGET', 'Fixed target')))}</span>
				<button class="x-btn x-btn-ghost x-btn-xs x-icon-only" data-a="remove" title="${tx('REMOVE_TRACE')}">${ic('remove', 'i-sm')}</button>
				${ic('expand_more', 'x-chev i-sm')}
			</div>
			<div class="x-trace-body">
				<div class="x-subtabs" role="tablist"><button type="button" data-pane="data" class="${E.plPane !== 'style' ? 'active' : ''}">${tx('DATA', 'Data')}</button><button type="button" data-pane="style" class="${E.plPane === 'style' ? 'active' : ''}">${tx('STYLE')}</button></div>
				<div class="x-col st-pane-data" style="gap:10px" ${E.plPane === 'style' ? 'hidden' : ''}>${plFields(false)}${plHint()}</div>
				<div class="x-col st-pane-style" style="gap:10px" ${E.plPane === 'style' ? '' : 'hidden'}>${plColorRows()}</div>
			</div>
		</section>`);
		$$('.x-subtabs button', card).forEach((b) => b.addEventListener('click', () => {
			E.plPane = b.dataset.pane;
			$$('.x-subtabs button', card).forEach((x) => x.classList.toggle('active', x === b));
			$('.st-pane-data', card).hidden = E.plPane === 'style';
			$('.st-pane-style', card).hidden = E.plPane !== 'style';
		}));
		plColorBind(card);
		const head = $('.x-trace-head', card);
		const toggle = (e) => { if (e.target.closest('button')) return; E.plOpen = !E.plOpen; card.classList.toggle('is-closed', !E.plOpen); head.setAttribute('aria-expanded', E.plOpen); };
		head.addEventListener('click', toggle);
		head.addEventListener('keydown', (e) => { if (e.key === 'Enter') toggle(e); });
		$('[data-a="remove"]', card).addEventListener('click', () => plSet(''));
		plBind(card);
		return card;
	}
	function plShowInit() {
		if (E.show) return;
		const p = E.p;
		/* the Drill box opens by itself when a click on the chart really does something: filter, drill-down, or an enabled drill-through */
		const dc = drillClick();
		const ca = dc.cur;
		E.show = { drill: dc.choices.length > 0 && (ca === 'filter' || ca === 'drilldown' || (ca === 'drillthrough' && !!p.drill_enable)) };
		if (E.show.drill) E.open.drill = true;
	}
	function paintHeadBtns() {
		if (!E || !E.traces.length) return;
		plShowInit();
		const st = { budget: [plOk(), plOk() && plMode() !== ''], drill: [drillClick().choices.length > 0, E.show.drill] };
		Object.keys(st).forEach((k) => {
			const b = $(`.x-hbtn[data-sec="${k}"]`);
			const [can, on0] = st[k];
			const on = can && on0;
			if (b) { b.hidden = !can; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); }
		});
		const box = $('#st-drill');
		if (box) box.hidden = !(st.drill[0] && st.drill[1]);
	}
	function plSet(v) {
		const t0 = E.traces[0];
		const old = plTrace();
		t0.plfixed = v === 'T';
		if (v !== 'T') t0.pltarget = '';
		if (!v.startsWith('c:')) {
			if (old) E.traces.splice(E.traces.indexOf(old), 1);
			if (!v) t0.plgood = '';
		} else {
			const name = v.slice(2);
			const o = E.options.find((x) => colOf(x.value) === name);
			const ref = plMeasureAxis(t0) === 'X' ? t0.X : t0.Y;
			const val = o ? o.value : String(ref).replace(/\{col\}[^{]*\{\/col\}/i, '{col}' + name + '{/col}');
			const bt = old || { type: 'line', X: '', Y: '', size: '', text: '', maptype: 'world', tracename: '', yntitle: '', xmodel: '', xsort: '', ymodel: '', ysort: '', forecast: '0', fcunit: '', fcmodel: '', fcexplain: '', anmethod: '', ansens: '2', budget: '1', pltarget: '', plgood: '', color: '#6b7280', open: false, pane: 'data' };
			const oldName = old ? colOf(plBudgetVal(old)) : '';
			bt.bval = val;
			if (!old || !old.tracename || old.tracename === oldName) bt.tracename = name;
			if (!old) { bt.open = true; E.traces.push(bt); }
		}
		plSync();
		dirty(); paintDirty();
		renderTraces();
		updateChart();
	}
	/* the budget trace follows trace 1: same X, grouping and sort, never a forecast; a stack chart gets a budget line (a bar would stack) */
	function plSync() {
		if (!E || !E.traces.length) return;
		const t0 = E.traces[0];
		const bt = plTrace();
		if (!PL_TYPES.includes(t0.type) || (t0.type === 'kpichart' && ['VAR', 'STD'].includes(E.p.kpichartformula))) {
			if (bt) E.traces.splice(E.traces.indexOf(bt), 1);
			t0.pltarget = ''; t0.plgood = ''; t0.plfixed = false;
			return;
		}
		if (!bt) return;
		E.traces.forEach((x, k) => { if (k > 0 && x !== bt) x.budget = ''; });
		t0.pltarget = '';
		const bval = plBudgetVal(bt);
		bt.bval = bval;
		let swap = false;
		if (t0.type === 'kpichart') { bt.type = 'kpichart'; bt.X = bval; bt.Y = bval; }
		else {
			if (!TRACE_TYPES.includes(bt.type) || bt.type === 'histogram' || bt.type === 'stack' || bt.type === 'area' || (t0.type === 'stack' && bt.type === 'bar')) bt.type = 'line';
			if (plMeasureAxis(t0) === 'Y') { bt.X = t0.X; bt.Y = bval; }
			else if (bt.type === 'bar') { bt.X = bval; bt.Y = t0.Y; }   // horizontal bars: numbers on X
			else { bt.X = t0.Y; bt.Y = bval; swap = true; }   // a horizontal budget line: the engine swaps X and Y back
		}
		const pair = { xmodel: 'ymodel', ymodel: 'xmodel', xsort: 'ysort', ysort: 'xsort' };
		['xmodel', 'xsort', 'ymodel', 'ysort'].forEach((k) => { bt[k] = t0[swap ? pair[k] : k]; });
		bt.forecast = '0'; bt.fcunit = ''; bt.fcmodel = ''; bt.fcexplain = ''; bt.anmethod = ''; bt.pltarget = ''; bt.plgood = '';
	}
	function analyticsHtml(tr) {
		const open = tr.xmodel || tr.xsort || tr.ymodel || tr.ysort || (tr.forecast && tr.forecast !== '0') || tr.anmethod ;
		const anFree = S.edition === 'FREE';
		const anOff = anFree || !AN_TYPES.includes(tr.type);
		const fcgid = 'fce' + Math.random().toString(36).slice(2, 8);
		const fcExplainOff = !tr.forecast || tr.forecast === '0';
		return `<details class="x-collapse-d x-an" ${open ? 'open' : ''}>
			<summary class="x-label" style="cursor:pointer;padding:6px 0">${ic('analytics', 'i-xs')} ${tx('DATA_ANALYSIS')}</summary>
			<div class="x-col" style="gap:8px;padding-top:6px">
				<div class="x-an-row"><span class="x-axis-tag">Y</span><div class="x-an-f"><label>${tx('AN_SUMMARISE', 'Summarise')}</label><select class="x-select x-input-sm" data-an="ymodel"></select></div><div class="x-an-f"><label>${tx('AN_SORT', 'Sort')}</label><select class="x-select x-input-sm" data-an="ysort"></select></div></div>
				<div class="x-an-row"><span class="x-axis-tag">X</span><div class="x-an-f"><label>${tx('DR_BY', 'Group by')}</label><select class="x-select x-input-sm" data-an="xmodel"></select></div><div class="x-an-f"><label>${tx('AN_SORT', 'Sort')}</label><select class="x-select x-input-sm" data-an="xsort"></select></div></div>
				<div class="x-an-hint x-help"></div>
				<div class="x-field x-field-inline"><label>${tx('FORECAST')}</label><input class="x-input x-input-sm" type="number" min="0" max="24" data-an="forecast" value="${esc(tr.forecast || '0')}" style="width:80px"><select class="x-select x-input-sm" data-an="fcunit" style="width:100px;margin-inline-start:6px" title="${tx('FORECAST')}">${fcUnits().map(([v, l]) => `<option value="${v}"${(tr.fcunit || '') === v ? ' selected' : ''}>${l}</option>`).join('')}</select><select class="x-select x-input-sm" data-an="fcmodel" style="width:140px;margin-inline-start:6px" title="${esc(strip(t('FC_MODEL', 'Forecast model')))}"><option value="">${esc(strip(t('FC_LINE', 'Straight line')))}</option><option value="S"${tr.fcmodel === 'S' ? ' selected' : ''}>${esc(strip(t('FC_SEASON', 'Trend + season')))}</option></select></div>
				<div class="x-field x-field-inline x-field-inline-lg"><label>${tx('AI09_FC_EXPLAIN', 'Explain in plain text')}</label><div class="x-seg" role="radiogroup">${[['1', tx('YES')], ['', tx('NO')]].map(([v, l]) => `<label><input type="radio" name="${fcgid}" data-an="fcexplain" value="${v}" ${(tr.fcexplain || '') === v ? 'checked' : ''}${fcExplainOff ? ' disabled' : ''}><span>${l}</span></label>`).join('')}</div></div>
				<div class="x-field x-field-inline" title="${anFree ? esc(strip(t('UPGRADE_LICENSE'))) : ''}"><label>${anFree ? DIAMOND + ' ' : ''}${esc(strip(t('AN_ANOMALY', 'Anomalies')))}</label><select class="x-select x-input-sm" data-an="anmethod" style="width:120px"${anOff ? ' disabled' : ''}><option value="">${esc(strip(t('AN_OFF', 'Off')))}</option><option value="Z"${tr.anmethod === 'Z' ? ' selected' : ''}>${esc(strip(t('AN_Z', 'Z-score')))}</option><option value="I"${tr.anmethod === 'I' ? ' selected' : ''}>${esc(strip(t('AN_IQR', 'IQR rule')))}</option></select><select class="x-select x-input-sm" data-an="ansens" style="width:100px;margin-inline-start:6px"${anOff || !tr.anmethod ? ' disabled' : ''} title="${esc(strip(t('AN_SENS', 'Sensitivity')))}"><option value="1"${tr.ansens === '1' ? ' selected' : ''}>${esc(strip(t('AN_LOW', 'Low')))}</option><option value="2"${(tr.ansens || '2') === '2' ? ' selected' : ''}>${esc(strip(t('AN_NORMAL', 'Normal')))}</option><option value="3"${tr.ansens === '3' ? ' selected' : ''}>${esc(strip(t('AN_HIGH', 'High')))}</option></select></div>
			</div></details>`;
	}

	function anOptions(ax, ty, cur) {
		/* what the 7.x engine can do with this column type */
		let list;
		if (ax === 'y') list = ty === 'number' || ty === '' ? NUM_MODELS : (ty === 'date' ? [GROUP_EACH].concat(DATE_MODELS) : [GROUP_EACH]);
		else list = ty === 'date' ? [GROUP_EACH].concat(DATE_MODELS) : (ty === 'number' ? [GROUP_EACH].concat(NUM_MODELS) : [GROUP_EACH]);
		if (cur && !list.find((m) => m[0] === cur)) list = list.concat([[cur, cur === 'GRP' ? GROUP_EACH[1] : cur]]);   // keep a saved value we cannot check
		return list;
	}

	function paintAnalytics(el, tr) {
		const nameX = colOf(tr.X), nameY = colOf(tr.Y);
		const tX = isType(nameX), tY = isType(nameY);
		const m = (ax) => $(`[data-an="${ax}"]`, el);
		if (!m('xmodel')) return;
		anLocalize();
		const NONE = `<option value="">${tx('XF_NONE', 'None')}</option>`;
		const yList = anOptions('y', tY, tr.ymodel);
		m('ymodel').innerHTML = NONE + yList.map(([v, l]) => `<option value="${v}"${tr.ymodel === v ? ' selected' : ''} title="${l}(${esc(nameY)})">${l}</option>`).join('');
		const xList = anOptions('x', tX, tr.xmodel);
		m('xmodel').innerHTML = NONE + xList.map(([v, l]) => `<option value="${v}"${tr.xmodel === v ? ' selected' : ''}>${l}</option>`).join('');
		const sortOpts = (cur, ty) => `${NONE}<option value="ASC"${cur === 'ASC' ? ' selected' : ''}>${ty === 'date' ? tx('AN_OLDEST', 'Oldest first') : tx('AN_LOWHIGH', 'Low → High')}</option><option value="DSC"${cur === 'DSC' ? ' selected' : ''}>${ty === 'date' ? tx('AN_NEWEST', 'Newest first') : tx('AN_HIGHLOW', 'High → Low')}</option>`;
		m('ysort').innerHTML = sortOpts(tr.ysort, tY);
		m('xsort').innerHTML = sortOpts(tr.xsort, tX);
		/* the engine only sorts number or date values */
		m('xsort').disabled = tX === 'string' && !tr.xsort && !tr.xmodel;
		m('ysort').disabled = tY === 'string' && !tr.ysort;
		const fc = $('[data-an="forecast"]', el);
		if (fc) fc.disabled = tX !== 'date' && !(tr.forecast && tr.forecast !== '0');
		const asEl = $('[data-an="ansens"]', el);
		if (asEl && S.edition !== 'FREE' && AN_TYPES.includes(tr.type)) asEl.disabled = !tr.anmethod;
		const fu = $('[data-an="fcunit"]', el);
		if (fu) fu.disabled = !tr.forecast || tr.forecast === '0';
		const fm = $('[data-an="fcmodel"]', el);
		if (fm) fm.disabled = !tr.forecast || tr.forecast === '0';
		const fes = $$('[data-an="fcexplain"]', el);
		if (fes.length) {
			const feOff = !tr.forecast || tr.forecast === '0';
			fes.forEach((r) => { r.disabled = feOff; if (feOff) r.checked = r.value === ''; });
			if (feOff && tr.fcexplain) tr.fcexplain = '';
		}
		/* plain-language summary of what the chart will show */
		const NUMS = NUM_MODELS.map((x) => x[0]);
		const lab = (v) => (NUM_MODELS.concat(DATE_MODELS, [GROUP_EACH]).find((x) => x[0] === v) || [v, v])[1];
		let hint = '';
		const bY = `<b>${esc(nameY)}</b>`, bX = `<b>${esc(nameX)}</b>`;
		if (NUMS.includes(tr.ymodel) && tr.xmodel) hint = tr.xmodel === 'GRP' ? anFmt('AN_H_EACH', '{m} of {y} for each {x}', { m: lab(tr.ymodel), y: bY, x: bX }) : anFmt('AN_H_EACHG', '{m} of {y} for each {g} of {x}', { m: lab(tr.ymodel), y: bY, g: lab(tr.xmodel).toLowerCase(), x: bX });
		else if (NUMS.includes(tr.ymodel)) hint = anFmt('AN_H_TOTAL', 'One total: {m} of {y} (choose a Group by to get one bar per {x})', { m: lab(tr.ymodel), y: bY, x: esc(nameX) });
		else if (NUMS.includes(tr.xmodel) && tr.ymodel) hint = anFmt('AN_H_XY', '{m} of {x} for each {y}', { m: lab(tr.xmodel), x: bX, y: bY });
		else if (tr.xmodel && !tr.ymodel) hint = anFmt('AN_H_CHOOSE', 'Choose how to summarise {y} (e.g. SUM) to group by {x}', { y: bY, x: esc(nameX) });
		/* 8.4 sprint 4 / AI-09: one more plain-language line when a forecast is on. The real trend/season/band
		   numbers are only known once the chart renders server-side, so this just names the method; the computed
		   explanation itself always rides along on the forecast line's hover tooltip, and - when "Explain in plain
		   text" above is on - also shows on the chart as a highlighted annotation (both added in inc/dashboard_dist*.php). */
		if (tr.forecast && tr.forecast !== '0') {
			const fcSentence = tr.fcmodel === 'S'
				? tx('AI09_FC_SEASON_HINT', 'A trend + season forecast with a confidence band will be added.')
				: tx('AI09_FC_LINE_HINT', 'A straight-line forecast based on the historical trend will be added.');
			hint = hint ? hint + ' ' + fcSentence : fcSentence;
		}
		const h = $('.x-an-hint', el);
		if (h) { h.innerHTML = hint; h.hidden = !hint; }
	}

	function bindAnalytics(el, tr) {
		if (!$('[data-an]', el)) return;
		paintAnalytics(el, tr);
		const NUMS = NUM_MODELS.map((x) => x[0]);
		$$('[data-an]', el).forEach((inp) => inp.addEventListener(inp.tagName === 'SELECT' ? 'change' : 'input', () => {
			const k = inp.dataset.an;
			if (k === 'plsrc') { plSet(inp.value); return; }
			tr[k] = inp.type === 'checkbox' ? (inp.checked ? '1' : '') : inp.value;
			if (k === 'pltarget' || k === 'plgood') { dirty(); paintDirty(); updateChartSoon(); return; }
			if ((k === 'xsort' || k === 'ysort') && inp.value) {
				const other = k === 'xsort' ? 'ysort' : 'xsort';
				tr[other] = '';
			}
			/* summarising Y normally means one value per X: group X by each value unless a grouping is set */
			if (k === 'ymodel' && NUMS.includes(inp.value) && !tr.xmodel) tr.xmodel = 'GRP';
			if (k === 'ymodel' && !inp.value && tr.xmodel === 'GRP') tr.xmodel = '';
			/* the engine sums X when X is summarised and Y is not grouped */
			if (k === 'xmodel' && NUMS.includes(inp.value) && !tr.ymodel) tr.ymodel = 'GRP';
			if (k === 'xmodel' && tr.xmodel === 'GRP' && tr.forecast && tr.forecast !== '0') tr.forecast = '0';
			paintAnalytics(el, tr);
			if (k === 'xmodel' && tr === E.traces[0]) renderSide(); // Drill-down is only offered for a date grouping
			const fc = $('[data-an="forecast"]', el);
			if (fc && fc.value !== String(tr.forecast || '0')) fc.value = tr.forecast || '0';
			updateChartSoon();
		}));
	}

	function buildTraceStyle(el, tr, i, t0) {
		const p = E.p;
		const colorVal = (() => {
			const c = tr.color || '#ffffff';
			if (c.trim().startsWith('[')) { try { return JSON.parse(c)[0] || '#ffffff'; } catch (e) { return '#ffffff'; } }
			return /^#[0-9a-f]{6}$/i.test(c) ? c : '#ffffff';
		})();
		const colorRow = (label, key, val) => field(label, `<div class="x-row" style="gap:6px"><input type="color" class="x-color" data-s="${key}" value="${esc(/^#[0-9a-f]{6}$/i.test(val) ? val : '#ffffff')}"><span class="x-mono x-muted" style="font-size:11px">${esc(val || 'auto')}</span></div>`);
		let html = colorRow(tx('COLOR'), 'color', colorVal);
		if (i === 0) {
			html += colorRow(tx('FONT'), 'chart_font_color', p.chart_font_color);
			html += colorRow(tx('BACKGROUND'), 'chart_bg_color', p.chart_bg_color);
			html += colorRow(tx('BORDERCOLOR'), 'border_color', p.border_color);
			html += rangeRow(tx('BORDERWIDTH'), 'borderwidth', 0, 20, 1, p.borderwidth, 'px');
			if (t0 === 'charttable' || t0 === 'kpichart') {
				html += rangeRow(tx('FONT'), 'tablefontsize', 9, 40, 3, p.tablefontsize, 'px');
				html += `<div class="st-totals" ${(p.sumfield.length || p.tablefield.length) ? '' : 'hidden'}>${field(tx('TOTAL'), `<div class="x-row" style="gap:8px">${segHtml('total_show', [['true', tx('SHOW')], ['false', tx('HIDE')]], p.total_show)}
					<input class="x-input x-input-sm" type="number" min="1" data-s="total_width" value="${esc(p.total_width)}" style="width:64px"></div>`)}</div>`;
			}
		}
		if (i > 0 && tr.budget === '1') html += plColorRows();   // 8.4 sprint 5
		el.innerHTML = html;
		plColorBind(el);
		$$('[data-s]', el).forEach((inp) => inp.addEventListener('input', () => {
			const k = inp.dataset.s;
			if (k === 'color') tr.color = inp.value; else E.p[k] = inp.value;
			const lab = inp.nextElementSibling;
			if (inp.type === 'color' && lab) lab.textContent = inp.value;
			if (inp.type === 'range') showSlider(inp);
			if (inp.type === 'range' && inp.dataset.s !== 'tablefontsize' && inp.dataset.s !== 'borderwidth') return;
			updateChartSoon();
		}));
		bindSegs(el, () => updateChartSoon());
	}

	function rangeRow(label, key, min, max, step, val, unit, attr = 'data-s') {
		const v = val === '' || val == null ? String(min) : String(val);
		return field(label, `<div class="x-row" style="gap:8px"><input type="range" class="x-range" ${attr}="${key}" min="${min}" max="${max}" step="${step}" value="${esc(v)}" data-unit="${unit}" style="flex:1">
			<output class="x-mono" style="font-size:11px;min-width:56px;text-align:end">${sliderText(v, unit, key)}</output></div>`);
	}
	function sliderText(v, unit, key) {
		if (key === 'refresh') return +v === 0 ? '<span class="x-muted">disable</span>' : esc(v) + ' sec';
		return +v === 0 ? '<span class="x-muted">auto</span>' : esc(v) + unit;
	}
	function showSlider(inp) {
		const out = inp.parentNode.querySelector('output');
		if (out) out.innerHTML = sliderText(inp.value, inp.dataset.unit || 'px', inp.dataset.s || inp.dataset.pp);
	}

	function segHtml(name, opts, val) {
		const id = 'sg' + Math.random().toString(36).slice(2, 8);
		return `<div class="x-seg" role="radiogroup" data-seg="${name}">${opts.map(([v2, l]) => `<label><input type="radio" name="${id}" value="${v2}" ${String(val) === v2 ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>`;
	}
	function bindSegs(el, cb) {
		$$('[data-seg]', el).forEach((sg) => $$('input', sg).forEach((r) => r.addEventListener('change', () => { E.p[sg.dataset.seg] = r.value; cb(sg.dataset.seg, r.value); })));
	}

	function paintTotals() {
		const tt = $('.st-totals');
		if (tt) tt.hidden = !(E.p.sumfield.length || E.p.tablefield.length);
	}

	function addTrace() {
		if (E.traces.length >= 20) return;
		const t0 = E.traces[0];
		const k = E.traces.length;
		const scheme = E.d.colorScheme || [];
		let color = '#ffffff';
		const c0 = String(t0.color || '#ffffff');
		if (c0 !== '#ffffff' && c0 !== '') {
			if (scheme[k] !== undefined) color = scheme[k];
			else color = colorshade(c0.startsWith('[') ? (JSON.parse(c0)[0] || '#ffffff') : c0, (k + 1) * 30);
		}
		E.traces.forEach((tr) => { tr.open = false; });
		E.traces.push({
			type: t0.type === 'box' ? 'box' : 'area', X: t0.X, Y: t0.Y, size: t0.size, text: t0.text, maptype: 'world', tracename: '', yntitle: '',
			xmodel: '', xsort: '', ymodel: '', ysort: '', forecast: '0', fcunit: '', fcmodel: '', fcexplain: '', anmethod: '', ansens: '2', budget: '', pltarget: '', plgood: '', color, open: true, pane: 'data',
		});
		dirty(); paintDirty();
		renderTraces();
		updateChart();
	}

	function removeTrace(i) {
		if (i === 0) return;
		E.traces.splice(i, 1);
		dirty(); paintDirty();
		renderTraces();
		updateChart();
	}

	/* 7.x chart_change(): type of a trace (+ colour scheme and drill-through options) */
	function chartChange(type, c) {
		const scheme = E.d.colorScheme || [];
		if (c === 0 && scheme.length) {
			E.traces[0].color = (type === 'pie' || type === 'donut') ? JSON.stringify(scheme) : scheme[0];
		}
		E.traces[c].type = type;
		if (c === 0 && type === 'heatmap' && !E.isDb && !(E.traces[0].text && isType(colOf(E.traces[0].text)) === 'number')) {
			const num = E.options.find((o) => isType(colOf(o.value)) === 'number');   // heatmap: the first number column as Value
			if (num) E.traces[0].text = num.value;
		}
		if (c === 0) E.traces.forEach((tr, k) => { if (k > 0 && (type === 'box' || tr.type === 'box')) tr.type = type === 'box' ? 'box' : (TRACE_TYPES.includes(type) ? type : 'area'); });   // a box plot is all boxes
		if (c === 0 && type !== 'pie' && type !== 'donut') {   // leaving pie/donut: its colour list becomes one colour
			const c0 = String(E.traces[0].color || '');
			if (c0.startsWith('[')) { try { E.traces[0].color = JSON.parse(c0)[0] || '#ffffff'; } catch (e) { E.traces[0].color = '#ffffff'; } }
		}
		if (c === 0) {
			if (!E.d.inPage && E.d.hasPages) {
				const opts = drillFromOptions(type).map((o) => o[0]);
				if (!opts.includes(E.p.drillthrough)) E.p.drillthrough = opts[0];
			}
			if (NO_ADD_TRACE.includes(type)) E.traces.forEach((tr) => { tr.open = false; });
			E.traces[0].open = true;
		}
		dirty(); paintDirty();
		renderTraces();
		renderSide();
		updateChart();
	}

	// ----------------------------------------------- drill-through + properties
	function drillFromOptions(type) {
		if (type === 'pie' || type === 'donut' || type === 'map') return [['x', strip(t('VALUE'))], ['y', strip(t('TEXT'))]];
		if (type === 'bubble') return [['x', 'X'], ['y', 'Y'], ['size', strip(t('SIZE'))], ['text', strip(t('TEXT'))]];
		return [['x', 'X'], ['y', 'Y']];
	}

	function collapsible(id, title, icon, body, key) {
		return `<section class="x-card x-collapse${E.open[key] ? '' : ' is-closed'}" id="${id}" data-key="${key}">
			<div class="x-card-head" role="button" tabindex="0"><h3>${ic(icon, 'i-sm')} ${title}</h3>${ic('expand_more', 'x-chev i-sm')}</div>
			<div class="x-card-body x-col" style="gap:10px">${body}</div></section>`;
	}
	function bindCollapse(root) {
		$$('.x-collapse > .x-card-head', root).forEach((hd) => {
			const sec = hd.parentNode;
			const tg = () => { sec.classList.toggle('is-closed'); E.open[sec.dataset.key] = !sec.classList.contains('is-closed'); };
			hd.addEventListener('click', tg);
			hd.addEventListener('keydown', (e) => { if (e.key === 'Enter') tg(); });
		});
	}

	/* what a click on a bar can do: Drill-through needs a drill-through page, Drill-down needs a date grouping (YEAR / QTR / MON) on the X axis.
	   Drill-through is the default when both exist, otherwise the one that exists. */
	function drillClick() {
		const choices = [];
		if (E.d.inPage || E.d.hasPages) choices.push('drillthrough');
		if (['YEAR', 'QTR', 'MON'].includes(E.traces[0].xmodel)) choices.push('drilldown');   // WEEK and DAY are the lowest levels
		/* 8.3 AN-04: a click on a bar / slice / point filters the other charts (category X axis only; a date axis drills down) */
		if (['bar', 'line', 'area', 'pie', 'donut', 'stack'].includes(E.traces[0].type) && !['YEAR', 'QTR', 'MON', 'DAY', 'WEEK'].includes(E.traces[0].xmodel)) {
			if (!choices.length) choices.push('none');
			choices.push('filter');
		}
		return { choices, cur: choices.includes(E.p.clickaction) ? E.p.clickaction : (choices[0] || 'drillthrough') };
	}

	function renderSide() {
		const d = E.d;
		const p = E.p;
		const t0 = E.traces[0].type;
		/* drill-through / drill-down box. Drill-through needs a drill-through page (or a page of the dashboard), Drill-down needs a date
		   grouping (YEAR / QTR / MON) on the X axis. With neither, the whole box is hidden. */
		const dh = $('#st-drill');
		if (dh) {
			const hasPg = !!(d.inPage || d.hasPages);
			const dc = drillClick();
			const isDrilldown = dc.cur !== 'drillthrough';
			let drillOptsHtml = '';
			if (hasPg) {
				let fromSel;
				if (d.inPage) {
					const cols = E.result.cols && E.result.cols.length ? E.result.cols : [];
					if (!p.drillthrough && cols[0]) p.drillthrough = cols[0];
					const list = cols.length ? cols : [p.drillthrough];
					fromSel = `<select class="x-select x-input-sm" data-pp="drillthrough">${list.map((c) => `<option value="${esc(c)}"${c === p.drillthrough ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select>`;
				} else {
					fromSel = `<select class="x-select x-input-sm" data-pp="drillthrough">${drillFromOptions(t0).map(([v2, l]) => `<option value="${v2}"${v2 === p.drillthrough ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
				}
				const cmp = [['==', 'EQUALTO'], ['>', 'GREATERTHAN'], ['<', 'LESSTHAN'], ['!=', 'NOTEQUALTO'], ['!>', 'NOTGREATERTHAN'], ['!<', 'NOTLESSTHAN'], ['>=', 'GREATERTHANOREQUALTO'], ['<=', 'LESSTHANOREQUALTO']];
				const pages = [];
				for (let n = 1; n <= (d.pages || 0); n++) pages.push(n);
				drillOptsHtml = `<div class="st-drillthrough-opts"${isDrilldown ? ' hidden' : ''}>
					<label class="x-row x-between"><span>${tx('ENABLE')}</span><span class="x-switch"><input type="checkbox" data-pp="drill_enable" ${p.drill_enable ? 'checked' : ''}><span class="x-track"></span></span></label>
					${field(tx('DRILLTHROUGH_FROM'), fromSel)}
					${d.inPage ? field(tx('DRILLTHROUGH_WHEN'), `<select class="x-select x-input-sm" data-pp="drillthrough_comprision">${cmp.map(([v2, k]) => `<option value="${esc(v2)}"${p.drillthrough_comprision === v2 ? ' selected' : ''}>${tx(k)}</option>`).join('')}</select>`)
					: field(tx('PAGE'), `<select class="x-select x-input-sm" data-pp="drillthrough_page">${pages.map((n) => `<option value="${n}"${String(p.drillthrough_page) === String(n) ? ' selected' : ''}>${tx('PAGE')} ${n}</option>`).join('')}</select>`)}
					</div>`;
			}
			/* "On click" lists only what is available (no "None"): drill-through by default when it is there, else drill-down */
			const clickLabel = { drillthrough: tx('DRILLTHROUGH', 'Drill-through'), drilldown: tx('DRILLDOWN', 'Drill-down'), filter: tx('XF_ON_CLICK', 'Filter other charts'), none: tx('XF_NONE', 'None') };
			const clickSel = dc.choices.length
				? field(tx('ON_CLICK', 'On click'), `<select class="x-select x-input-sm" data-pp="clickaction">${dc.choices.map((v2) => `<option value="${v2}"${v2 === dc.cur ? ' selected' : ''}>${clickLabel[v2]}</option>`).join('')}</select>`)
				: '';
			if (!dc.choices.length) {
				dh.innerHTML = '';
			} else {
				dh.innerHTML = collapsible('st-drill-sec', tx('DRILL', 'Drill'), 'alt_route', `
					${clickSel}
					${drillOptsHtml}`, 'drill');
				bindCollapse(dh);
				$$('[data-pp]', dh).forEach((inp) => inp.addEventListener('change', () => {
					p[inp.dataset.pp] = inp.type === 'checkbox' ? inp.checked : inp.value;
					if (inp.dataset.pp === 'clickaction') {
						const opts = $('.st-drillthrough-opts', dh);
						if (opts) opts.hidden = inp.value !== 'drillthrough';
					}
				}));
			}
		}
		paintHeadBtns();
		/* properties */
		const ph = $('#st-props');
		if (!ph) return;
		const refreshOk = d.refreshAllowed && REFRESH_TYPES.includes(t0);
		const yesNo = [['true', tx('YES')], ['false', tx('NO')]];
		const showHide = [['true', tx('SHOW')], ['false', tx('HIDE')]];
		ph.innerHTML = collapsible('st-props-sec', tx('PROPERTIES'), 'tune', `
			${field(tx('CAPTION'), `<input class="x-input x-input-sm" data-pp="title" value="${esc(p.title)}" placeholder="${tx('CHART')} ${tx('TITLE')}">`)}
			${field(tx('NAME'), `<input class="x-input x-input-sm" data-pp="name" value="${esc(p.name)}" placeholder="Pie1">`)}
			${field(tx('TITLE') + ' X', `<input class="x-input x-input-sm" data-pp="xaxistitle" data-live="1" value="${esc(p.xaxistitle)}" placeholder="Sales">`)}
			${field(tx('TITLE') + ' Y', `<input class="x-input x-input-sm" data-pp="yaxistitle" data-live="1" value="${esc(p.yaxistitle)}" placeholder="Products">`)}
			${rangeRow(tx('HEIGHT'), 'height', 0, 700, 50, p.height, 'px', 'data-pp')}
			${rangeRow(tx('WIDTH'), 'width', 0, 700, 50, p.width, 'px', 'data-pp')}
			${field(tx('LEGEND'), `<select class="x-select x-input-sm" data-pp="legposition" data-live="1">${[['bottomcenter', 'BOTTOM_CENTER'], ['bottomleft', 'BOTTOM_LEFT'], ['topcenter', 'TOP_CENTER'], ['topleft', 'TOP_LEFT'], ['', 'RIGHT']].map(([v2, k]) => `<option value="${v2}"${p.legposition === v2 ? ' selected' : ''}>${tx(k)}</option>`).join('')}</select>`)}
			${field(tx('SMARTQUERY'), segHtml('smartquery', yesNo, p.smartquery))}
			${field(tx('FILTERLABEL'), segHtml('filter', showHide, p.filter))}
			${field(tx('VIEW_DATA'), segHtml('csvdata', showHide, p.csvdata))}
			${field(tx('DROPDOWN'), segHtml('dropdown', showHide, p.dropdown))}
			${field(tx('DATALABEL'), segHtml('datalabel', showHide, p.datalabel))}
			${field(tx('GRID'), segHtml('showgrid', showHide, p.showgrid))}
			${field(tx('BORDER'), segHtml('showline', showHide, p.showline))}
			${field(tx('LAYOUT'), segHtml('orientation', [['h', tx('HORIZ')], ['v', tx('VERT')]], p.orientation))}
			${t0 === 'box' ? field(tx('BOX_POINTS', 'Points'), segHtml('boxpoints', [['outliers', tx('OUTLIERS', 'Outliers')], ['all', tx('ALL_POINTS', 'All')], ['none', tx('NO_POINTS', 'None')]], p.boxpoints)) + field(tx('BOX_MEAN', 'Mean'), segHtml('boxmean', showHide, p.boxmean)) : ''}
			${field(tx('SIDE'), segHtml('side', [['left', tx('LEFT')], ['right', tx('RIGHT')]], p.side))}
			${field(tx('PLOT'), segHtml('plot', [['dynamic', tx('DYNAMIC')], ['static', tx('STATIC')]], p.plot))}
			<div class="st-refresh" ${refreshOk ? '' : 'hidden'}>${rangeRow(tx('REFRESH'), 'refresh', 0, 60, 1, p.refresh, ' sec', 'data-pp')}</div>
			<div class="st-stream" ${refreshOk && +p.refresh > 0 && STREAM_TYPES.includes(t0) ? '' : 'hidden'}>${field(tx('STREAMING'), segHtml('streaming', [['y', tx('YES')], ['n', tx('NO')]], p.streaming))}</div>`, 'props');
		bindCollapse(ph);
		$$('[data-pp]', ph).forEach((inp) => inp.addEventListener(inp.tagName === 'SELECT' ? 'change' : 'input', () => {
			const k = inp.dataset.pp;
			p[k] = inp.value;
			if (inp.type === 'range') {
				const out = inp.parentNode.querySelector('output');
				if (out) out.innerHTML = sliderText(inp.value, inp.dataset.unit, k);
				if (k === 'refresh') { const sv = $('.st-stream', ph); if (sv) sv.hidden = !(+inp.value > 0 && STREAM_TYPES.includes(E.traces[0].type)); }
				return;
			}
			if (inp.dataset.live && (k === 'xaxistitle' || k === 'yaxistitle')) return;   // applied on change
			if (inp.dataset.live) chartProperties();
		}));
		$$('[data-pp="xaxistitle"], [data-pp="yaxistitle"]', ph).forEach((inp) => inp.addEventListener('change', chartProperties));
		bindSegs(ph, (k) => {
			if (['dropdown', 'showgrid', 'showline'].includes(k)) chartProperties();
			else if (k !== 'streaming') updateChartSoon();
		});
	}

	// ------------------------------------------------------------ SQL editor
	function renderSql() {
		const box = $('#st-sql');
		if (!box) return;
		const n = E.queries.length;
		box.innerHTML = `<div class="x-sql-tabs" role="tablist">
				${E.queries.map((q, i) => `<button type="button" class="x-sql-tab${E.tab === i + 1 ? ' active' : ''}" data-tab="${i + 1}" role="tab">${ic('code', 'i-xs')}SQL ${i + 1}${i > 0 && i === n - 1 ? `<span class="x-x" data-rm title="${tx('REMOVE_SQL')}">${ic('close', 'i-xs')}</span>` : ''}</button>`).join('')}
				${n < 10 ? `<button type="button" class="x-btn x-btn-ghost x-btn-xs x-icon-only" data-a="addsql" title="${tx('ADD_SQL')}">${ic('add', 'i-sm')}</button>` : ''}
				<span class="x-grow"></span>
				${E.d.qb ? `<button type="button" class="x-btn x-btn-soft x-btn-xs" data-a="qb">${ic('bolt', 'i-xs')}${tx('LAUNCHQB')}</button>` : ''}
			</div>
			<textarea spellcheck="false" dir="ltr" aria-label="SQL" placeholder="SELECT …"></textarea>
			<div class="x-sql-foot">
				<button type="button" class="x-btn x-btn-primary x-btn-sm" data-a="run">${ic('play_arrow', 'i-sm')}${tx('RUN_QUERY')}</button>
				<span class="x-sql-msg" id="st-sql-msg"></span>
				<span class="x-grow"></span>
				<span class="x-kbd" title="Ctrl + Enter">Ctrl ↵</span>
			</div>`;
		const ta = $('textarea', box);
		ta.value = E.queries[E.tab - 1] || '';
		ta.addEventListener('input', () => { E.queries[E.tab - 1] = ta.value; });
		ta.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); runQuery(E.tab); } });
		$$('.x-sql-tab', box).forEach((b) => b.addEventListener('click', (e) => {
			if (e.target.closest('[data-rm]')) {
				E.queries.pop();
				E.tab = 1;
				renderSql();
				return;
			}
			E.tab = +b.dataset.tab;
			renderSql();
		}));
		const add = $('[data-a="addsql"]', box);
		if (add) add.addEventListener('click', () => { if (E.queries.length >= 10) return; E.queries.push(''); E.tab = E.queries.length; renderSql(); $('#st-sql textarea').focus(); });
		$('[data-a="run"]', box).addEventListener('click', () => runQuery(E.tab));
		const qb = $('[data-a="qb"]', box);
		if (qb) qb.addEventListener('click', openQB);
		paintSqlMsg();
	}

	function paintSqlMsg(html, cls) {
		const el = $('#st-sql-msg');
		if (!el) return;
		el.className = 'x-sql-msg' + (cls ? ' ' + cls : '');
		if (html != null) { el.innerHTML = html; return; }
		el.innerHTML = E.result.tab ? `${ic('check_circle', 'i-xs')} SQL ${E.result.tab} · ${(E.result.rows || []).length} ${tx('ROW')}` : '';
		if (E.result.tab) el.classList.add('ok');
	}

	async function runQuery(tab, initial) {
		E.tab = tab;
		if (!initial) renderSql();
		else { const ta = $('#st-sql textarea'); if (ta) ta.value = E.queries[0]; }
		paintSqlMsg('<span class="x-spinner sm"></span>');
		try {
			const r = await api('editor_query', { body: { col: E.col, tabs: tab, query: E.queries } });
			E.queries = r.queries && r.queries.length ? r.queries : E.queries;
			const ta = $('#st-sql textarea');
			if (ta && ta.value !== E.queries[E.tab - 1]) ta.value = E.queries[E.tab - 1] || '';
			if (r.error) {
				paintSqlMsg(`${ic('error', 'i-xs')} ${esc(r.error)}`, 'bad');
				E.result = { cols: [], rows: [], types: [], tab: 0 };
				E.options = [];
			} else {
				E.result = { cols: r.cols, rows: r.rows, types: r.types, tab, sql: r.optionSql };
				E.options = r.cols.map((c) => ({ label: c, value: `SQL${tab}:{col}${c}{/col}{data}${r.optionSql}{/data}` }));
				E.ran = true;
				paintSqlMsg();
				if (!initial) { E.open.result = true; dirty(); paintDirty(); }
			}
			if (E.d.inPage && !E.p.drillthrough && E.result.cols[0]) E.p.drillthrough = E.result.cols[0];
			fillDefaults();
			renderTraces();
			renderSide();
			renderResult();
			renderRightFields();
			updateChart();
		} catch (e) {
			paintSqlMsg(`${ic('error', 'i-xs')} ${esc(e.message)}`, 'bad');
		}
	}

	/* 7.x tableSelection() */
	function selectTable(name) {
		E.table = name;
		const rd = E.d.rdbms;
		let q;
		if (rd === 'sqlsrv' || rd === 'odbc') q = 'SELECT TOP 10 * FROM  [' + name + ']';
		else if (rd === 'pgsql') q = 'SELECT * FROM  ' + name + ' LIMIT 10';
		else q = 'SELECT * FROM  `' + name + '` LIMIT 10';
		E.queries[E.tab - 1] = q;
		$$('#st-right .x-table-item').forEach((b) => b.classList.toggle('active', b.dataset.t === name));
		runQuery(E.tab);
	}

	// ----------------------------------------------------- tables & pivot
	function renderRight() {
		const r = $('#st-right');
		if (!r) return;
		const tables = E.d.tables || [];
		r.innerHTML = `<section class="x-card">
			<div class="x-subtabs" style="margin:10px" role="tablist">
				<button type="button" class="active" data-rp="tables">${tx('TABLE_FROM')}</button>
				${E.d.qb ? `<button type="button" data-rp="fields">${tx('FIELDS')}</button>` : ''}
			</div>
			<div data-rpane="tables" style="padding:0 10px 10px">
				<div class="x-search" style="margin-bottom:8px">${ic('search', 'i-sm')}<input class="x-input x-input-sm" type="search" placeholder="${tx('SEARCH')}" aria-label="${tx('SEARCH')}"></div>
				<div class="x-tables">${tables.map((tb) => `<button type="button" class="x-table-item${tb === E.table ? ' active' : ''}" data-t="${esc(tb)}">${ic('table', 'i-sm')}<span style="overflow:hidden;text-overflow:ellipsis">${esc(tb)}</span></button>`).join('') || `<div class="x-help">${E.d.error ? esc(E.d.error) : '—'}</div>`}</div>
			</div>
			<div data-rpane="fields" hidden style="padding:0 12px 12px" id="st-fields"></div>
		</section>`;
		$$('[data-rp]', r).forEach((b) => b.addEventListener('click', () => {
			$$('[data-rp]', r).forEach((x) => x.classList.toggle('active', x === b));
			$$('[data-rpane]', r).forEach((p) => { p.hidden = p.dataset.rpane !== b.dataset.rp; });
		}));
		$$('.x-table-item', r).forEach((b) => b.addEventListener('click', () => selectTable(b.dataset.t)));
		$('input[type=search]', r).addEventListener('input', (e) => {
			const q = e.target.value.trim().toLowerCase();
			$$('.x-table-item', r).forEach((b) => { b.hidden = q && !b.dataset.t.toLowerCase().includes(q); });
		});
		renderRightFields();
	}

	/* 7.x pivot: Row / Column / Value / Compute / Limits -> SQL 1 */
	function renderRightFields() {
		const f = $('#st-fields');
		if (!f) return;
		const sql = (E.queries[(E.result.tab || 1) - 1] || '');
		const m = /FROM `([^`]+)`/i.exec(sql);
		const table = m ? m[1].replace(/['",;()]/g, ' ') : (sql ? strip(t('CLICKTABLE')) : '');
		const cols = E.result.cols || [];
		const sel = (id) => `<select class="x-select x-input-sm" id="pv-${id}">${cols.map((c) => `<option>${esc(c)}</option>`).join('')}</select>`;
		f.innerHTML = `<div class="x-row" style="gap:6px;padding:4px 0 8px;border-bottom:1px solid var(--border)">${ic('table', 'i-sm')}<b class="x-mono" style="font-size:12px">${esc(table)}</b></div>
			<div class="x-col" style="gap:8px;padding-top:10px">
				<div class="x-field"><label>${tx('ROW')}</label>${sel('row')}</div>
				<div class="x-field"><label>${tx('COLUMN')}</label>${sel('column')}</div>
				<div class="x-field"><label>${tx('VALUE')}</label>${sel('value')}</div>
				<div class="x-field"><label>${tx('COMPUTE')}</label><select class="x-select x-input-sm" id="pv-compute">${['SUM', 'AVG', 'COUNT', 'MAX', 'MIN'].map((c) => `<option>${c}</option>`).join('')}</select></div>
				<div class="x-field"><label>${tx('LIMITS')}</label><input class="x-input x-input-sm" id="pv-limits" type="number" min="0" placeholder="default"></div>
				<div id="pivot-message"></div>
				<button type="button" class="x-btn x-btn-success x-btn-sm" data-a="pivot">${tx('APPLY')}</button>
			</div>`;
		$('[data-a="pivot"]', f).addEventListener('click', async (e) => {
			const btn = e.currentTarget;
			const msg = $('#pivot-message', f);
			msg.innerHTML = '';
			setBtnBusy(btn, true);
			try {
				const r = await api('pivot', { body: {
					col: E.col, table: m ? table : '', row: $('#pv-row', f).value, column: $('#pv-column', f).value,
					value: $('#pv-value', f).value, compute: $('#pv-compute', f).value, limits: $('#pv-limits', f).value,
				} });
				setBtnBusy(btn, false);
				if (!r.ok) { msg.innerHTML = `<div class="x-alert x-alert-danger" style="font-size:12px">${esc(strip(r.error))}</div>`; return; }
				E.queries[0] = r.sql;
				runQuery(1);
			} catch (err) { setBtnBusy(btn, false); msg.innerHTML = `<div class="x-alert x-alert-danger" style="font-size:12px">${esc(err.message)}</div>`; }
		});
	}

	// ----------------------------------------------------------- result
	function renderResult() {
		const box = $('#st-result');
		if (!box) return;
		const r = E.result;
		const has = r.cols && r.cols.length;
		box.className = 'x-card x-collapse' + (E.open.result ? '' : ' is-closed');
		box.dataset.key = 'result';
		box.innerHTML = `<div class="x-card-head" role="button" tabindex="0"><h3>${ic('table_view', 'i-sm')} ${tx('SHOWING_SQL_RESULT')}${E.isDb && r.tab ? ' ' + r.tab : ''}</h3>
			<span class="x-badge" style="margin-inline-start:8px">${has ? (r.rows || []).length : 0}</span>${ic('expand_more', 'x-chev i-sm')}</div>
			<div class="x-card-body" style="padding:0">${has ? `<div class="x-table-wrap" style="max-height:360px;border:0;border-radius:0"><table class="x-table x-result" id="tabledata"><thead><tr>${r.cols.map((c, i) => `<th title="${esc(r.types[i] || '')}">${esc(c)}<span class="x-type-tag">${(r.types[i] || 'string').slice(0, 3)}</span></th>`).join('')}</tr></thead>
				<tbody>${(r.rows || []).map((row) => `<tr>${row.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
				: `<div class="x-help" style="padding:14px">${E.isDb ? tx('ENTER_YOUR_QUERY') : '—'}</div>`}</div>`;
		const hd = $('.x-card-head', box);
		const tg = () => { box.classList.toggle('is-closed'); E.open.result = !box.classList.contains('is-closed'); };
		hd.addEventListener('click', tg);
		hd.addEventListener('keydown', (e) => { if (e.key === 'Enter') tg(); });
	}

	// ------------------------------------------------------------ preview
	function typeValues() {
		const t0 = E.traces[0].type;
		return E.traces.map((tr, i) => {
			let ty = (t0 === 'scatter3d' || t0 === 'sunburst') ? t0 : tr.type;
			if (i === 0 && ty === 'numberchart') ty = 'number';
			return ty;
		});
	}
	const colorOut = (c) => (c === '#ffffff' ? '' : c);

	/* 7.x updateChart(): renders the chart from the current settings (chartupdate.php) */
	let chartReq = 0;
	async function updateChart() {
		if (!E) return;
		const t0 = E.traces[0].type;
		const p = E.p;
		const stage = $('#chartupdate');
		const empty = $('#st-empty');
		if (!stage) return;
		if (!(E.traces[0].X || t0 === 'charttable')) { stage.innerHTML = ''; if (empty) empty.hidden = false; return; }
		plSync();
		const body = {
			col: E.col,
			type: typeValues(),
			xvalues: E.traces.map((tr) => tr.X), yvalues: E.traces.map((tr) => (t0 === 'kpichart' ? tr.X : tr.Y)),   // a KPI has one field (a template leaves its sample Y behind)
			xmodel: E.traces.map((tr) => tr.xmodel), xsort: E.traces.map((tr) => tr.xsort),
			ymodel: E.traces.map((tr) => tr.ymodel), ysort: E.traces.map((tr) => tr.ysort),
			forecastvalue: E.traces.map(fcValue),
			sizevalues: E.traces.map((tr) => tr.size), textvalues: E.traces.map((tr) => tr.text),
			tracenamevalues: E.traces.map((tr) => tr.tracename), yntitlevalues: E.traces.map((tr) => tr.yntitle),
			colorvalues: E.traces.map((tr) => colorOut(tr.color)),
			font_color: p.chart_font_color, bg_color: p.chart_bg_color, border_color: p.border_color, borderwidth: p.borderwidth,
			orientation: p.orientation, filter: p.filter, csvdata: p.csvdata, dropdown: p.dropdown, side: p.side, plot: p.plot,
			boxpoints: p.boxpoints, boxmean: p.boxmean, heatagg: p.heatagg,
			legposition: p.legposition, xaxistitle: p.xaxistitle, yaxistitle: p.yaxistitle,
			datalabel: p.datalabel === 'true' ? 'true' : 'false', showgrid: p.showgrid === 'true' ? 'true' : 'false', showline: p.showline === 'true' ? 'true' : 'false',
			tablefontsize: p.tablefontsize, sumfield: p.sumfield, tablefield: p.tablefield,
			total_show: p.total_show === 'true' ? 'true' : 'false', total_width: p.total_width,
		};
		if (t0 === 'map') body.maptype = E.traces.map((tr) => tr.maptype);
		/* table / heatmap read the query that was run last (7.x sends it as "sql", quotes as ^) */
		if (E.isDb) {
			const q = E.queries[(E.result.tab || E.tab || 1) - 1] || E.queries[0] || '';
			body.sql = E.result.sql || String(q).replace(/'/g, '^');
		}
		if (t0 === 'kpichart') Object.assign(body, {
			kpichartformula: p.kpichartformula, kpichartpar: p.kpichartpar, prefix: p.prefix, suffix: p.suffix,
			sparkline: p.sparkline ? 'on' : '', indicator: p.indicator ? 'on' : 'off', percentage: p.percentage ? 'on' : '',
		});
		const req = ++chartReq;
		$('#layoutsettingchart').classList.add('is-loading');
		try {
			const r = await api('preview', { body });
			if (req !== chartReq || !$('#chartupdate')) return;
			if (empty) empty.hidden = !!(r.html && r.html.trim());
			runHtml(stage, r.html || '');
			const kpiBg = (t0 === 'numberchart' || t0 === 'number') && colorOut(E.traces[0].color);
			$('#layoutsettingchart').style.background = kpiBg || '';
			$('#layoutsettingchart').style.color = kpiBg ? '#fff' : '';
			fitPreview();
		} catch (e) {
			if (req === chartReq) { stage.innerHTML = `<div class="x-alert x-alert-danger">${ic('error')}<div>${esc(e.message)}</div></div>`; if (empty) empty.hidden = true; }
		} finally {
			if (req === chartReq && $('#layoutsettingchart')) $('#layoutsettingchart').classList.remove('is-loading');
		}
	}
	const updateChartSoon = debounce(updateChart, 350);

	function fitPreview() {
		const gd = document.getElementById('collayoutsettings');
		const stage = $('#layoutsettingchart');
		if (!gd || !stage || !window.DashboardBuilder || !gd._fullLayout) return;
		try { DashboardBuilder.relayout('collayoutsettings', { width: Math.max(200, stage.clientWidth - 28) }); } catch (e) {}
	}
	window.addEventListener('resize', debounce(() => { if (S.route === 'chart') fitPreview(); }, 150));

	/* 7.x chartProperties(): axis titles, legend, grid, border, dropdown without a reload */
	function chartProperties() {
		const gd = document.getElementById('collayoutsettings');
		if (!gd || !window.DashboardBuilder) return;
		const p = E.p;
		let xl = '', yl = '';
		if (p.legposition === 'topleft') { xl = '0.0'; yl = '1.2'; }
		else if (p.legposition === 'topcenter') { xl = '0.4'; yl = '1.2'; }
		else if (p.legposition === 'bottomcenter') { xl = '0.4'; yl = '0.-2'; }
		let updatemenus = null;
		let update = { visible: true };
		if (p.dropdown === 'true') {
			const names = E.traces.map((tr, i) => { if (!tr.tracename) tr.tracename = 'Trace ' + (i + 1); return tr.tracename; });
			const buttons = names.map((n, i) => { const vs = new Array(names.length).fill(false); vs[i] = [true]; return { method: 'restyle', args: ['visible', vs], label: n }; });
			updatemenus = [{ y: 1.2, x: 0.1, yanchor: 'right', buttons }];
			const vs = new Array(names.length).fill(false); vs[0] = [true];
			update = { visible: vs };
			$$('[data-f="tracename"]').forEach((inp, i) => { if (!inp.value && names[i]) inp.value = names[i]; });
		}
		const layout = {
			updatemenus, legend: { x: xl, y: yl },
			xaxis: { title: p.xaxistitle || 'X-axis', showticklabels: true, showgrid: p.showgrid === 'true', showline: p.showline === 'true' },
			yaxis: { title: p.yaxistitle || 'Y-axis', showticklabels: true, showgrid: p.showgrid === 'true', showline: p.showline === 'true' },
		};
		try { DashboardBuilder.update(gd, update, layout); } catch (e) { console.warn(e); }
	}

	// ------------------------------------------------------- query builder
	function openQB() {
		const m = modal({
			title: tx('LAUNCHQB'), icon: ic('bolt'), size: 'xl', foot: false,
			body: `<iframe src="${BASE}app/qb?col=${E.col}" title="${tx('LAUNCHQB')}" style="width:100%;height:calc(100vh - 170px);min-height:420px;border:0;border-radius:8px;background:var(--surface)"></iframe>`,
		});
		E.qbModal = m;
	}

	/* called by the designer (lib/qb.php): 7.x puts the SQL into SQL 1 */
	function qbInsert(sql) {
		if (!E) return;
		E.queries[0] = String(sql || '').trim();
		E.tab = 1;
		dirty(); paintDirty();
		renderSql();
		if (E.qbModal) { E.qbModal.close(); E.qbModal = null; }
	}

	// ------------------------------------------------------- save / clear
	function saveBody() {
		plSync();
		const p = E.p;
		const d = E.d;
		const t0 = E.traces[0].type;
		const body = {
			col: E.col,
			X: E.traces.map((tr) => tr.X), Y: E.traces.map((tr) => (t0 === 'kpichart' ? tr.X : tr.Y)), type: E.traces.map((tr) => tr.type),
			query: E.queries,
			size: E.traces.map((tr) => tr.size), text: E.traces.map((tr) => tr.text), maptype: E.traces.map((tr) => tr.maptype || 'world'),
			tracename: E.traces.map((tr) => tr.tracename), yntitle: E.traces.map((tr) => tr.yntitle),
			color: E.traces.map((tr) => tr.color || '#ffffff'),
			chart_font_color: [p.chart_font_color], chart_bg_color: [p.chart_bg_color], chart_border_color: p.border_color,
			borderwidth: p.borderwidth, forecast: E.traces.map(fcValue),
			title: p.title, name: p.name, csvdata: p.csvdata, xaxistitle: p.xaxistitle, yaxistitle: p.yaxistitle,
			height: p.height, tablefontsize: p.tablefontsize, total_width: p.total_width, total_show: p.total_show,
			width: p.width, datalabel: p.datalabel, showgrid: p.showgrid, showline: p.showline, orientation: p.orientation,
			filter: p.filter, smartquery: p.smartquery, dropdown: p.dropdown, side: p.side, plot: p.plot, legposition: p.legposition,
			refresh: p.refresh, streaming: p.streaming, boxpoints: p.boxpoints, boxmean: p.boxmean, heatagg: p.heatagg,
			xanalytics: {}, yanalytics: {},
		};
		E.traces.forEach((tr, i) => {
			const xa = [tr.xmodel, tr.xsort].filter(Boolean);
			const ya = [tr.ymodel, tr.ysort].filter(Boolean);
			if (xa.length) body.xanalytics[i] = xa;
			if (ya.length) body.yanalytics[i] = ya;
		});
		if (t0 === 'charttable') { body.sumfield = p.sumfield; body.tablefield = p.tablefield; }
		if (t0 === 'kpichart') {
			Object.assign(body, { kpichartformula: p.kpichartformula, kpichartpar: p.kpichartpar, prefix: p.prefix, suffix: p.suffix, percentage: p.percentage ? 'on' : '', sparkline: p.sparkline ? 'on' : '' });
			if (p.indicator) body.indicator = 'on';
		}
		// 8.3 DN-01: Drill-down is only kept for a date grouping of the X axis; always sent so it can be switched off
		{ const cc = drillClick().cur; body.clickaction = cc === 'none' ? '' : cc; }
		if (d.inPage || d.hasPages) {
			body.drillthrough = p.drillthrough;
			body.drillthrough_enable = p.drill_enable ? 'on' : '';
			if (d.inPage) body.drillthrough_comprision = p.drillthrough_comprision;
			else body.drillthrough_page = p.drillthrough_page;
		}
		return body;
	}

	async function saveChart(e) {
		const btn = e.currentTarget;
		setBtnBusy(btn, true);
		try {
			await api('editor_save', { body: saveBody() });
			E.dirty = false;
			toast(strip(t('SAVE_CHANGES')) + ' ✓');
			go('/');
		} catch (err) { errToast(err); setBtnBusy(btn, false); }
	}

	async function clearChart() {
		const ok = await confirmBox(tx('CLEAR_DATA') + '?', { title: tx('CLEAR_DATA'), danger: true, ok: tx('CLEAR_DATA'), icon: ic('backspace') });
		if (!ok) return;
		try {
			await api('editor_clear', { body: { col: E.col } });
			E.dirty = false;
			openChart(E.col);
		} catch (err) { errToast(err); }
	}

	/* 8.4 DN-03: a per-column request counter so a slow/late drilldown response can never overwrite a newer one.
	   Repro that this fixes: click a bar -> its fetch is still in flight -> click again (or via the breadcrumb)
	   before the first one returns -> the first (now stale) response used to land last and silently undo the second
	   click, making the chart look like it "didn't drill down" even though the newer request had already succeeded. */
	window.DB_DD_SEQ = window.DB_DD_SEQ || {};

	// 8.3 DN-01: drill-down panel swap — called by click handler in dashboard_dist.php
	async function db_panel_drilldown(col, state, noRollback) {
		const panel = document.querySelector(`.x-panel[data-i="${col}"]`);
		if (!panel) return;
		const body = panel.querySelector('.result');
		if (!body) return;
		const mySeq = (window.DB_DD_SEQ[col] = (window.DB_DD_SEQ[col] || 0) + 1);
		body.classList.add('x-dd-loading');
		try {
			const r = await api('drilldown', {
				body: {
					col: col,
					level: state.level,
					crumbs: JSON.stringify(state.crumbs)
				}
			});
			if (window.DB_DD_SEQ[col] !== mySeq) return;   // a newer drilldown call has since superseded this one — drop it
			if (r && r.html) {
				runHtml(body, r.html);
				document.dispatchEvent(new CustomEvent('db:drilldown:done', {
					detail: { col: col, level: state.level, crumbs: state.crumbs.slice() }
				}));
			}
		} catch (err) {
			if (window.DB_DD_SEQ[col] !== mySeq) return;   // stale error from a call that's no longer the latest
			errToast(err);
			/* a level that cannot be drawn must not leave a blank chart behind: step back to the last level that worked */
			if (!noRollback && state && state.crumbs && state.crumbs.length) {
				const popped = state.crumbs.pop();
				state.level = popped.level;
				if (state.crumbs.length) { await db_panel_drilldown(col, state, true); ddPaintBar(col); }
				else await ddResetServer(col);
			}
		} finally {
			if (window.DB_DD_SEQ[col] === mySeq) body.classList.remove('x-dd-loading');
		}
	}
	// expose globally so dashboard_dist.php inline click handler can call it
	window.db_panel_drilldown = db_panel_drilldown;

	// ============================================================== theme
	/* 7.x theme.php: active theme (7 chart colours, font, background) + gallery */
	const THEME_SAMPLE = {
		x: ['10/18/2014', '11/7/2011', '10/31/2016', '4/10/2010'],
		y1: ['437.20', '154.06', '159.28', '205.70'], y2: ['263.33', '90.93', '255.28', '117.11'],
		pv: ['1517', '3018', '3322', '8446'], pl: ['North Africa', 'Middle East', 'Europe', 'Asia'],
	};
	const isWhite = (c) => !c || /^#?f{6}$/i.test(String(c));

	function miniPlots(prefix, colors, bg) {
		if (!window.DashboardBuilder) return;
		const c = colors && colors.length && !isWhite(colors[0]) ? colors : null;
		const paper = bg && !isWhite(bg) ? bg : '#ffffff';
		const base = { margin: { l: 0, r: 0, b: 4, t: 4, pad: 0 }, showlegend: false, hovermode: false, paper_bgcolor: paper, plot_bgcolor: paper,
			xaxis: { showticklabels: false, showgrid: false, showline: false, zeroline: false }, yaxis: { showticklabels: false, showgrid: false, showline: false, zeroline: false } };
		const size = (el) => ({ width: Math.max(60, el.clientWidth - 4), height: Math.max(50, el.clientHeight - 4) });
		const draw = (id, data, extra = {}) => {
			const el = document.getElementById(id);
			if (!el) return;
			try { DashboardBuilder.newPlot(id, data, Object.assign({}, base, size(el), extra), { staticPlot: true, displayModeBar: false }); } catch (e) {}
		};
		/* Plotly rejects keys set to undefined: only add colours when the theme has them */
		const tr = (y, i, type) => {
			const o = { x: THEME_SAMPLE.x, y, type, line: { shape: 'spline' } };
			if (type === 'scatter') o.fill = 'tozeroy';
			if (c) { o.line.color = c[i]; o.marker = { color: c[i] }; }
			return o;
		};
		const pie = { type: 'pie', textinfo: 'none', values: THEME_SAMPLE.pv, labels: THEME_SAMPLE.pl, hole: 0 };
		if (c) pie.marker = { colors: c.slice(0, 4) };
		draw(prefix + '-pie', [pie]);
		draw(prefix + '-area', [tr(THEME_SAMPLE.y1, 0, 'scatter'), tr(THEME_SAMPLE.y2, 1, 'scatter')]);
		draw(prefix + '-bar', [tr(THEME_SAMPLE.y1, 0, 'bar'), tr(THEME_SAMPLE.y2, 1, 'bar')]);
	}

	function miniHtml(prefix, name, colors, font, bg, active) {
		const paper = bg && !isWhite(bg) ? bg : '#ffffff';
		const body = isWhite(paper) ? paper : colorshade(paper, -10);
		const head = isWhite(paper) ? colorshade('#ffffff', -10) : colorshade(paper, -12);
		/* Number: box has the chart background (same as the other mini charts), text uses the first chart colour */
		const numText = colors && colors.length && !isWhite(colors[0]) ? colors[0] : (isWhite(font) ? '#000' : font);
		return `<div class="x-theme-card-head" style="background:${esc(head)};color:${esc(isWhite(font) ? '#0b1c30' : font)}"><span>${esc(name)}${active ? ` <span style="font-weight:400;opacity:.7">(${esc(strip(t('THEME_ACTIVE', 'Active')))})</span>` : ''}</span>
				<span class="x-theme-swatches">${(colors || []).slice(0, 7).map((c) => `<i style="background:${esc(c)}"></i>`).join('')}</span></div>
			<div class="x-theme-mini" style="background:${esc(body)}">
				<div class="x-mini-number" style="background:${esc(paper)};color:${esc(numText)}">${esc(strip(t('THEME_NUMBER', 'Number')))}</div>
				<div style="background:${esc(paper)}" id="${prefix}-pie"></div>
				<div style="background:${esc(paper)}" id="${prefix}-area"></div>
				<div style="background:${esc(paper)}" id="${prefix}-bar"></div>
			</div>`;
	}

	async function openTheme() {
		const main = $('#x-main');
		main.innerHTML = `<div class="x-page"><div class="x-empty" style="padding-top:120px"><div class="x-spinner"></div></div></div>`;
		paintStatus(`<span><b>${tx('THEME')}</b></span>`);
		let d;
		try { d = await api('theme'); } catch (e) {
			if (!e.silent) main.innerHTML = `<div class="x-page"><div class="x-alert x-alert-danger">${ic('error')}<div>${esc(e.message)}</div></div></div>`;
			return;
		}
		if (S.route !== 'theme') return;
		const cur = d.current;
		const T = {
			theme: cur.theme || '',
			colors: Array.from({ length: 7 }, (_, i) => (cur.colors && cur.colors[i]) || '#ffffff'),
			font: cur.font || '#ffffff',
			bg: cur.bg || '#ffffff',
			name: cur.theme ? cur.theme : 'Default',
			dirty: false,
		};
		main.innerHTML = `<div class="x-page">
			<div class="x-page-head"><div><h1>${tx('THEME')}</h1><p>${tx('CHART')} · ${tx('FONT')} · ${tx('BACKGROUND')}</p></div>
				<div class="x-row" style="gap:8px"><button class="x-btn" data-a="cancel">${tx('CANCEL')}</button><button class="x-btn x-btn-primary" data-a="apply">${ic('check', 'i-sm')}${tx('APPLY')}</button></div></div>
			<div class="x-theme-top">
				<div class="x-theme-card x-theme-active" id="th-active"></div>
				<div class="x-card"><div class="x-card-head"><h3>${ic('palette', 'i-sm')} ${tx('THEME')}</h3></div>
					<div class="x-card-body x-col" style="gap:14px">
						<div class="x-field"><label>${tx('CHART')}</label><div class="x-row x-wrap" style="gap:6px" id="th-colors"></div></div>
						<div class="x-field x-field-inline"><label for="th-font">${tx('FONT')}</label><div class="x-row" style="gap:8px"><input type="color" class="x-color" id="th-font"><span class="x-mono x-muted" style="font-size:11px" id="th-font-v"></span></div></div>
						<div class="x-field x-field-inline"><label for="th-bg">${tx('BACKGROUND')}</label><div class="x-row" style="gap:8px"><input type="color" class="x-color" id="th-bg"><span class="x-mono x-muted" style="font-size:11px" id="th-bg-v"></span></div></div>
					</div></div>
			</div>
			<div class="x-row x-between" style="margin-top:6px"><h2 style="margin:0;font-size:16px;font-weight:600">${tx('THEME')}</h2><span class="x-muted" style="font-size:12px">${d.themes.length + 1}</span></div>
			<div class="x-theme-grid" id="th-grid"></div>
		</div>`;
		const paintActive = () => {
			$('#th-active').innerHTML = miniHtml('th-act', T.name, T.colors, T.font, T.bg, true);
			$('#th-colors').innerHTML = T.colors.map((c, i) => `<input type="color" class="x-color" data-ci="${i}" value="${esc(c)}" title="${i + 1}">`).join('');
			$('#th-font').value = T.font; $('#th-font-v').textContent = T.font;
			$('#th-bg').value = T.bg; $('#th-bg-v').textContent = T.bg;
			$$('#th-colors [data-ci]').forEach((inp) => inp.addEventListener('input', () => {
				T.colors[+inp.dataset.ci] = inp.value;
				T.theme = 'Custom'; T.name = 'Custom'; T.dirty = true;
				repaintActive();
			}));
			requestAnimationFrame(() => miniPlots('th-act', T.colors, T.bg));
		};
		const repaintActive = debounce(() => {
			const box = $('#th-active');
			if (!box) return;
			box.innerHTML = miniHtml('th-act', T.name, T.colors, T.font, T.bg, true);
			miniPlots('th-act', T.colors, T.bg);
		}, 60);
		$('#th-font').addEventListener('input', (e) => { T.font = e.target.value; $('#th-font-v').textContent = T.font; T.theme = 'Custom'; T.name = 'Custom'; T.dirty = true; repaintActive(); });
		$('#th-bg').addEventListener('input', (e) => { T.bg = e.target.value; $('#th-bg-v').textContent = T.bg; T.theme = 'Custom'; T.name = 'Custom'; T.dirty = true; repaintActive(); });

		const gallery = [{ name: 'default', label: 'Default', fontColor: '#ffffff', backgroundColor: '#ffffff', chartColors: [] }]
			.concat(d.themes.map((x) => ({ name: x.name, label: x.name.charAt(0).toUpperCase() + x.name.slice(1), fontColor: x.fontColor, backgroundColor: x.backgroundColor, chartColors: x.chartColors || [] })));
		const grid = $('#th-grid');
		gallery.forEach((g, gi) => {
			const card = h(`<button type="button" class="x-theme-card${(g.name === 'default' ? !T.theme : g.name === T.theme) ? ' active' : ''}" data-theme="${esc(g.name)}">${miniHtml('th-g' + gi, g.label, g.chartColors, g.fontColor, g.backgroundColor, false)}</button>`);
			card.addEventListener('click', () => {
				$$('.x-theme-card', grid).forEach((c) => c.classList.toggle('active', c === card));
				if (g.name === 'default') {
					T.theme = ''; T.name = 'default';
					T.colors = Array(7).fill('#ffffff'); T.font = '#ffffff'; T.bg = '#ffffff';
				} else {
					T.theme = g.name; T.name = g.name;
					T.colors = Array.from({ length: 7 }, (_, i) => g.chartColors[i] || '#ffffff');
					T.font = g.fontColor; T.bg = g.backgroundColor;
				}
				T.dirty = true;
				paintActive();
			});
			grid.append(card);
		});
		paintActive();
		requestAnimationFrame(() => gallery.forEach((g, gi) => miniPlots('th-g' + gi, g.chartColors, g.backgroundColor)));

		$('[data-a="cancel"]', main).addEventListener('click', () => go('/'));
		$('[data-a="apply"]', main).addEventListener('click', async (e) => {
			const btn = e.currentTarget;
			setBtnBusy(btn, true);
			try {
				await api('theme_save', { body: { theme: T.theme, org_chart_color: T.colors, chart_color: T.colors, font_color: T.font, bg_color: T.bg } });
				T.dirty = false;
				toast(strip(t('THEME')) + ' ✓');
				go('/');
			} catch (err) { errToast(err); setBtnBusy(btn, false); }
		});
		leaveGuard = async () => !T.dirty || confirmBox(tx('LEAVE_UNSAVED', 'You have unsaved changes. Leave this screen?'), { title: tx('THEME'), icon: ic('warning'), danger: true, ok: tx('CONFIRM_YES') });
	}	// ============================================================ 8.4 EN-02: users, roles, SMTP, password reset
	/* on-premises only. Admin: the Users screen and the SMTP tab. Viewer: opens and filters only. */
	const isViewer = () => !!(S.boot && S.boot.user && S.boot.user.role === 'viewer');
	const ROLES = [['editor', 'USR_ROLE_EDITOR', 'Editor', 'USR_ROLE_EDITOR_D', 'Builds, saves and shares their own dashboards'], ['viewer', 'USR_ROLE_VIEWER', 'Viewer', 'USR_ROLE_VIEWER_D', 'Opens and filters dashboards only']];
	const roleName = (r) => r === 'admin' ? tx('USR_ROLE_ADMIN', 'Administrator') : r === 'viewer' ? tx('USR_ROLE_VIEWER', 'Viewer') : tx('USR_ROLE_EDITOR', 'Editor');
	const uAlert = (host, html, ok) => { host.innerHTML = html ? `<div class="x-alert ${ok ? 'x-alert-success' : 'x-alert-danger'}">${ic(ok ? 'check_circle' : 'error')}<div>${html}</div></div>` : ''; };

	/* shows a temporary password once, with a copy button */
	function showTemp(name, temp, mailed) {
		const body = h(`<div class="x-col" style="gap:12px">
			<p style="margin:0;color:var(--muted)">${esc(tx('USR_TEMP_NOTE', 'Share it with the person. They must choose a new password when they sign in.'))}</p>
			<div class="x-field"><label>${tx('USER')}</label><input class="x-input" value="${esc(name)}" readonly></div>
			<div class="x-field"><label>${tx('USR_TEMP', 'Temporary password')}</label>
				<div class="x-input-group"><input class="x-input x-mono" value="${esc(temp)}" readonly>
				<button type="button" class="x-btn x-btn-ghost x-btn-sm x-input-btn" data-copy>${ic('content_copy', 'i-sm')}</button></div></div>
			${mailed ? `<div class="x-alert x-alert-success">${ic('check_circle')}<div>${esc(tx('USR_MAILED', 'The password was also sent by e-mail.'))}</div></div>` : ''}
		</div>`);
		$('[data-copy]', body).addEventListener('click', () => { try { navigator.clipboard.writeText(temp); toast(tx('COPIED', 'Copied')); } catch (e) { /* select by hand */ } });
		modal({ title: tx('USR_TEMP', 'Temporary password'), icon: ic('key'), size: 'sm', body, foot: `<button class="x-btn x-btn-primary" data-close>${tx('CLOSE')}</button>` });
	}

	/* add / edit one user; done() refreshes the list */
	function userForm(u, d, done) {
		const isNew = !u;
		u = u || { id: '', username: '', email: '', role: 'editor', status: 'active' };
		const isAdm = u.role === 'admin';
		const body = h(`<form class="x-col" style="gap:14px" autocomplete="off" novalidate>
			<div class="x-msg"></div>
			<div class="x-field"><label for="uf-user">${tx('USER')}</label><input class="x-input" id="uf-user" name="username" value="${esc(u.username)}" autocomplete="off" ${isAdm ? 'readonly' : ''} maxlength="50" required></div>
			<div class="x-field"><label for="uf-mail">${esc(tx('USR_EMAIL', 'E-mail (optional)'))}</label><input class="x-input" type="email" id="uf-mail" name="email" value="${esc(u.email)}" autocomplete="off"></div>
			${isAdm ? '' : `<div class="x-field"><label for="uf-role">${esc(tx('USR_ROLE', 'Role'))}</label>
				<select class="x-select" id="uf-role" name="role">${ROLES.map(([v, k, f]) => `<option value="${v}" ${u.role === v ? 'selected' : ''}>${esc(tx(k, f))}</option>`).join('')}</select>
				<p class="x-help" id="uf-roled" style="margin:4px 0 0"></p></div>`}
			<div class="x-field"><label for="uf-pass">${esc(isNew ? tx('PASSWORD') : tx('USR_PASS_NEW', 'New password'))}</label>
				<div class="x-input-group"><input class="x-input" type="password" id="uf-pass" name="mypassword" autocomplete="new-password" placeholder="${esc(isNew ? tx('USR_PASS_HINT', 'Leave empty to create a temporary password') : '')}">
				<button type="button" class="x-btn x-btn-ghost x-btn-sm x-icon-only x-input-btn" data-eye="uf-pass" aria-label="Show password">${ic('visibility')}</button></div>
				${isNew ? '' : `<p class="x-help" style="margin:4px 0 0">${esc(tx('USR_PASS_EDIT_HINT', 'Leave empty to keep the password. A new one must be changed at the next sign-in.'))}</p>`}</div>
			${isAdm ? '' : `<div class="x-row x-between" style="padding-top:8px;border-top:1px solid var(--border)"><span><b>${esc(tx('USR_BLOCKED', 'Blocked'))}</b><br><span class="x-help">${esc(tx('USR_BLOCK_NOTE', 'A blocked person is signed out on the next action and cannot sign in.'))}</span></span>
				<label class="x-switch"><input type="checkbox" name="blocked" ${u.status === 'blocked' ? 'checked' : ''}><span class="x-track"></span><span class="x-sr">${esc(tx('USR_BLOCKED', 'Blocked'))}</span></label></div>`}
			<button type="submit" hidden></button>
		</form>`);
		bindEyes(body);
		const msg = $('.x-msg', body);
		const roleHint = () => { const sel = $('#uf-role', body); if (!sel) return; const r = ROLES.find((x) => x[0] === sel.value); $('#uf-roled', body).textContent = r ? tx(r[3], r[4]) : ''; };
		if ($('#uf-role', body)) { $('#uf-role', body).addEventListener('change', roleHint); roleHint(); }
		const submit = async () => {
			if (!body.username.value.trim()) { uAlert(msg, esc(tx('USR_NAME_REQUIRED', 'Enter a user name.'))); return; }
			const fd = new FormData();
			fd.append('id', u.id);
			fd.append('username', body.username.value.trim());
			fd.append('email', body.email.value.trim());
			fd.append('role', body.role ? body.role.value : u.role);
			fd.append('status', body.blocked && body.blocked.checked ? 'blocked' : 'active');
			fd.append('mypassword', body.mypassword.value);
			const btn = $('[data-ok]', m.el);
			setBtnBusy(btn, true);
			try {
				const r = await api('user_save', { body: fd });
				m.close();
				done();
				if (r.temp) showTemp(body.username.value.trim(), r.temp, false);
				else toast(strip(r.message || t('USERADDED')));
			} catch (e) { uAlert(msg, esc(strip(e.message))); setBtnBusy(btn, false); }
		};
		body.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
		const m = modal({
			title: isNew ? tx('ADDUSER') : tx('USR_EDIT', 'Edit user'), icon: ic(isNew ? 'person_add' : 'person'), size: 'sm', body,
			foot: `<button class="x-btn" data-close>${tx('CANCEL')}</button><button class="x-btn x-btn-primary" data-ok>${ic('save', 'i-sm')}${tx('SAVE')}</button>`,
		});
		$('[data-ok]', m.el).addEventListener('click', submit);
		setTimeout(() => (isNew ? body.username : body.email).focus(), 60);
	}

	/* the Users screen (administrator) */
	async function showUsers() {
		let d;
		try { d = await api('users_list'); } catch (e) { errToast(e); return; }
		const body = h('<div class="x-col" style="gap:12px"><div class="x-msg"></div><div class="x-usr-list"></div></div>');
		const paint = () => {
			const list = $('.x-usr-list', body);
			const left = d.limit ? Math.max(0, d.limit - d.users.length) : -1;
			list.innerHTML = `<div class="x-table-wrap"><table class="x-table x-usr"><thead><tr>
				<th>${tx('USER')}</th><th>${esc(tx('USR_EMAIL_SHORT', 'E-mail'))}</th><th>${esc(tx('USR_ROLE', 'Role'))}</th><th>${esc(tx('USR_STATUS', 'Status'))}</th><th></th></tr></thead><tbody>
				${d.users.map((u) => `<tr data-id="${esc(u.id)}">
					<td><b>${esc(u.username)}</b>${u.id === d.me ? ` <span class="x-muted">(${esc(tx('USR_YOU', 'you'))})</span>` : ''}</td>
					<td class="x-muted">${u.email ? esc(u.email) : '—'}</td>
					<td><span class="x-badge ${u.role === 'admin' ? 'brand' : ''}">${esc(roleName(u.role))}</span></td>
					<td>${u.status === 'blocked' ? `<span class="x-badge bad">${esc(tx('USR_BLOCKED', 'Blocked'))}</span>` : `<span class="x-badge ok">${esc(tx('USR_ACTIVE', 'Active'))}</span>`}${u.must ? ` <span class="x-badge warn" title="${esc(tx('USR_MUST', 'Must choose a new password'))}">${ic('key', 'i-xs')}</span>` : ''}</td>
					<td style="text-align:end;white-space:nowrap">
						<button class="x-btn x-btn-ghost x-btn-sm x-icon-only" data-a="edit" title="${tx('EDIT')}">${ic('edit', 'i-sm')}</button>
						${u.id === d.me ? '' : `<button class="x-btn x-btn-ghost x-btn-sm x-icon-only" data-a="reset" title="${esc(tx('USR_RESET', 'Reset password'))}">${ic('key', 'i-sm')}</button>
						<button class="x-btn x-btn-ghost x-btn-sm x-icon-only" data-a="del" title="${tx('DELETE')}" style="color:var(--danger)">${ic('delete', 'i-sm')}</button>`}
					</td></tr>`).join('')}</tbody></table></div>
				<p class="x-help" style="margin:8px 0 0">${d.limit ? esc(tx('USR_LIMIT', '{n} of {max} users').replace('{n}', d.users.length).replace('{max}', d.limit)) : esc(tx('USR_COUNT', '{n} users').replace('{n}', d.users.length))}</p>`;
			$$('tr[data-id]', list).forEach((row) => {
				const u = d.users.find((x) => x.id === row.dataset.id);
				$('[data-a="edit"]', row).addEventListener('click', () => userForm(u, d, reload));
				const rs = $('[data-a="reset"]', row);
				if (rs) rs.addEventListener('click', () => resetUser(u));
				const dl = $('[data-a="del"]', row);
				if (dl) dl.addEventListener('click', async () => {
					const ok = await confirmBox(esc(tx('USR_DELETE_Q', 'Remove {n}? Their dashboards and data stay on the server.').replace('{n}', u.username)), { title: tx('DELETE'), icon: ic('delete'), danger: true, ok: tx('DELETE') });
					if (!ok) return;
					try { await api('user_delete', { body: { id: u.id } }); reload(); } catch (e) { errToast(e); }
				});
			});
			const add = $('[data-add]', m.el);
			if (add) add.disabled = left === 0;
		};
		const reload = async () => { try { d = await api('users_list'); paint(); } catch (e) { errToast(e); } };
		const resetUser = async (u) => {
			const canMail = !!(u.email && d.smtp);
			const ok = await confirmBox(esc(tx('USR_RESET_Q', 'Create a new temporary password for {n}?').replace('{n}', u.username)) + (canMail ? '' : ''), { title: tx('USR_RESET', 'Reset password'), icon: ic('key'), ok: tx('USR_RESET', 'Reset password') });
			if (!ok) return;
			try {
				const r = await api('user_reset', { body: { id: u.id, email: canMail ? '1' : '0' } });
				reload();
				showTemp(u.username, r.temp, r.mailed);
			} catch (e) { errToast(e); }
		};
		const m = modal({
			title: tx('USR_USERS', 'Users'), icon: ic('person'), size: 'lg', body,
			foot: `<button class="x-btn" data-close>${tx('CLOSE')}</button><button class="x-btn x-btn-primary" data-add>${ic('person_add', 'i-sm')}${tx('ADDUSER')}</button>`,
		});
		$('[data-add]', m.el).addEventListener('click', () => userForm(null, d, reload));
		paint();
	}

	/* the SMTP tab of Settings (administrator): the values live in config.php, the password is never sent back */
	async function smtpPane(pane) {
		let d;
		try { d = await api('smtp_get'); } catch (e) { pane.innerHTML = `<div class="x-alert x-alert-danger">${ic('error')}<div>${esc(e.message)}</div></div>`; return; }
		pane.innerHTML = `<p class="x-help" style="margin:0 0 12px">${esc(tx('SMTP_HELP', 'Used to send password reset e-mails. Saved in config.php, never in a data file.'))}</p>
			<div class="x-msg"></div>
			<div class="x-col" style="gap:12px">
				<div class="x-row" style="gap:10px"><div class="x-field" style="flex:1"><label for="sm-host">${tx('HOST')}</label><input class="x-input" id="sm-host" value="${esc(d.host)}" placeholder="smtp.example.com" autocomplete="off"></div>
					<div class="x-field" style="width:110px"><label for="sm-port">${esc(tx('SMTP_PORT', 'Port'))}</label><input class="x-input" id="sm-port" type="number" min="1" max="65535" value="${esc(d.port)}"></div></div>
				<div class="x-field"><label for="sm-sec">${esc(tx('SMTP_SECURITY', 'Security'))}</label>
					<select class="x-select" id="sm-sec"><option value="tls">STARTTLS (587)</option><option value="ssl">SSL/TLS (465)</option><option value="none">${esc(tx('SMTP_NONE', 'None'))}</option></select></div>
				<div class="x-row" style="gap:10px"><div class="x-field" style="flex:1"><label for="sm-user">${tx('USER')}</label><input class="x-input" id="sm-user" value="${esc(d.user)}" autocomplete="off"></div>
					<div class="x-field" style="flex:1"><label for="sm-pass">${tx('PASSWORD')}</label><div class="x-input-group"><input class="x-input" type="password" id="sm-pass" autocomplete="new-password" placeholder="${d.passSet ? '••••••••' : ''}">
					<button type="button" class="x-btn x-btn-ghost x-btn-sm x-icon-only x-input-btn" data-eye="sm-pass" aria-label="Show password">${ic('visibility')}</button></div></div></div>
				<div class="x-row" style="gap:10px"><div class="x-field" style="flex:1"><label for="sm-from">${esc(tx('SMTP_FROM', 'From address'))}</label><input class="x-input" id="sm-from" type="email" value="${esc(d.from)}" autocomplete="off"></div>
					<div class="x-field" style="flex:1"><label for="sm-name">${esc(tx('SMTP_FROMNAME', 'From name'))}</label><input class="x-input" id="sm-name" value="${esc(d.name)}" autocomplete="off"></div></div>
				<div class="x-row" style="gap:8px;padding-top:10px;border-top:1px solid var(--border)">
					<button type="button" class="x-btn x-btn-primary" data-sm="save">${ic('save', 'i-sm')}${tx('SAVE')}</button>
					<input class="x-input" id="sm-to" type="email" style="flex:1" placeholder="${esc(tx('SMTP_TEST_TO', 'Send a test e-mail to...'))}" autocomplete="off">
					<button type="button" class="x-btn" data-sm="test">${ic('mail', 'i-sm')}${esc(tx('SMTP_TEST', 'Send test'))}</button></div>
			</div>`;
		bindEyes(pane);
		$('#sm-sec', pane).value = d.secure;
		const msg = $('.x-msg', pane);
		const val = (id) => $('#' + id, pane).value;
		$('#sm-sec', pane).addEventListener('change', (e) => { const p = $('#sm-port', pane); if (['587', '465', '25'].includes(p.value)) p.value = e.target.value === 'ssl' ? '465' : e.target.value === 'tls' ? '587' : '25'; });
		$('[data-sm="save"]', pane).addEventListener('click', async (ev) => {
			const btn = ev.currentTarget;
			setBtnBusy(btn, true);
			try {
				const r = await api('smtp_save', { body: { host: val('sm-host').trim(), port: val('sm-port'), secure: val('sm-sec'), user: val('sm-user').trim(), pass: val('sm-pass'), from: val('sm-from').trim(), name: val('sm-name').trim() } });
				$('#sm-pass', pane).value = '';
				S.boot.canForgot = !!r.ready;
				uAlert(msg, esc(tx('SMTP_SAVED', 'SMTP settings saved to config.php.')), true);
			} catch (e) {
				uAlert(msg, esc(strip(e.message)) + (e.data && e.data.snippet ? `<pre class="x-mono" style="white-space:pre-wrap;margin:8px 0 0;font-size:11px;user-select:all">${esc(e.data.snippet)}</pre>` : ''));
			}
			setBtnBusy(btn, false);
		});
		$('[data-sm="test"]', pane).addEventListener('click', async (ev) => {
			const btn = ev.currentTarget;
			setBtnBusy(btn, true);
			try { await api('smtp_test', { body: { to: val('sm-to').trim() } }); uAlert(msg, esc(tx('SMTP_TEST_OK', 'Test e-mail sent.')), true); } catch (e) { uAlert(msg, esc(strip(e.message))); }
			setBtnBusy(btn, false);
		});
	}

	/* sign-in page: "Forgot password?" asks for the user name or e-mail; ?reset=TOKEN opens the new password dialog */
	function showForgot() {
		const body = h(`<form class="x-col" style="gap:14px" autocomplete="off" novalidate><div class="x-msg"></div>
			<p style="margin:0;color:var(--muted)">${esc(tx('USR_FORGOT_TEXT', 'Enter your user name or e-mail address. If the account has an e-mail address, we send a reset link.'))}</p>
			<div class="x-field"><label for="fg-user">${tx('USER')} / ${esc(tx('USR_EMAIL_SHORT', 'E-mail'))}</label><input class="x-input" id="fg-user" name="username" autocomplete="off"></div><button type="submit" hidden></button></form>`);
		const msg = $('.x-msg', body);
		const submit = async () => {
			const btn = $('[data-ok]', m.el);
			setBtnBusy(btn, true);
			try { const r = await api('forgot', { body: new FormData(body) }); uAlert(msg, esc(strip(r.message)), true); } catch (e) { uAlert(msg, esc(strip(e.message))); }
			setBtnBusy(btn, false);
		};
		body.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
		const m = modal({ title: tx('USR_FORGOT', 'Forgot password?'), icon: ic('key'), size: 'sm', body,
			foot: `<button class="x-btn" data-close>${tx('CANCEL')}</button><button class="x-btn x-btn-primary" data-ok>${ic('mail', 'i-sm')}${esc(tx('USR_SEND_LINK', 'Send reset link'))}</button>` });
		$('[data-ok]', m.el).addEventListener('click', submit);
		setTimeout(() => body.username.focus(), 60);
	}

	function showResetLink(token) {
		const body = h(`<form class="x-col" style="gap:14px" autocomplete="off" novalidate><div class="x-msg"></div>
			<div class="x-field"><label for="rp-new">${tx('NEWPASS')}</label><div class="x-input-group"><input class="x-input" type="password" id="rp-new" name="newpassword" autocomplete="new-password">
				<button type="button" class="x-btn x-btn-ghost x-btn-sm x-icon-only x-input-btn" data-eye="rp-new" aria-label="Show password">${ic('visibility')}</button></div></div>
			<div class="x-field"><label for="rp-cf">${tx('CONFIRMPASSWORD')}</label><input class="x-input" type="password" id="rp-cf" name="confirm" autocomplete="new-password"></div><button type="submit" hidden></button></form>`);
		bindEyes(body);
		const msg = $('.x-msg', body);
		let done = false;
		const submit = async () => {
			if (done) { m.close(); return; }
			if (body.newpassword.value !== body.confirm.value) { uAlert(msg, tx('PASSWORDMISMATCH')); return; }
			const btn = $('[data-ok]', m.el);
			setBtnBusy(btn, true);
			try {
				const r = await api('reset_password', { body: { token, newpassword: body.newpassword.value } });
				done = true;
				uAlert(msg, esc(strip(r.message)), true);
				$$('.x-field', body).forEach((f) => { f.hidden = true; });
				btn.innerHTML = tx('CLOSE');
			} catch (e) { uAlert(msg, esc(strip(e.message))); }
			setBtnBusy(btn, false);
		};
		body.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
		const m = modal({ title: tx('USR_RESET', 'Reset password'), icon: ic('key'), size: 'sm', body,
			foot: `<button class="x-btn" data-close>${tx('CANCEL')}</button><button class="x-btn x-btn-primary" data-ok>${ic('key', 'i-sm')}${tx('SAVE')}</button>`,
			onClose: () => { history.replaceState(null, '', location.pathname + location.hash); } });
		$('[data-ok]', m.el).addEventListener('click', submit);
	}


	// ============================================================== start
	/* used by pages loaded inside the app (published view, query designer) */
	window.DB80 = {
		backToCanvas,
		qbInsert,
		reloadCanvas: () => loadCanvas(true),
	};

	boot();
})();