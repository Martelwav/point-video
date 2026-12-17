// Module Companion pour Point Vidéo (French AV)
// Lit l'état de Point Vidéo (GET /state) et envoie les commandes HTTP (/go, /cue/3, /seek/10…).
const { InstanceBase, InstanceStatus, runEntrypoint, combineRgb } = require('@companion-module/base')

const CUE_VARS = 32
const RED = combineRgb(200, 20, 20)
const ORANGE = combineRgb(230, 130, 0)
const GREEN = combineRgb(0, 140, 60)
const BLUE = combineRgb(20, 70, 160)
const BLACK = combineRgb(0, 0, 0)
const WHITE = combineRgb(255, 255, 255)

const tc = (s) => {
	if (s == null || !isFinite(s)) return '--:--'
	s = Math.max(0, Math.floor(s))
	const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60
	return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0')
}
// Temps au dixième de seconde (réglage des points d'entrée / sortie)
const tc2 = (s) => {
	if (s == null || !isFinite(s)) return '--:--'
	s = Math.max(0, s)
	const m = Math.floor(s / 60), x = s - m * 60
	return m + ':' + x.toFixed(1).padStart(4, '0')
}
const bar = (pct, n = 10, mark = null) => {
	const f = Math.round((Math.max(0, Math.min(100, pct || 0)) / 100) * n)
	const a = Array.from({ length: n }, (_, i) => (i < f ? '█' : '░'))
	if (mark != null) a[Math.min(n - 1, Math.floor((mark / 100) * n))] = '▼'
	return a.join('')
}
const hexToRgb = (h) => {
	const m = /^#?([0-9a-f]{6})$/i.exec(h || '')
	if (!m) return null
	const v = parseInt(m[1], 16)
	return [(v >> 16) & 255, (v >> 8) & 255, v & 255]
}

class PointVideo extends InstanceBase {
	async init(config) {
		this.config = config
		this.state = {}
		this.target = 0 // repère « Aller à », en % du cue
		this.failures = 0
		this.setActionDefinitions(this.actions())
		this.setFeedbackDefinitions(this.feedbacks())
		this.setVariableDefinitions(this.variables())
		this.setPresetDefinitions(this.presets())
		this.startPolling()
	}
	async destroy() {
		clearInterval(this.timer)
	}
	async configUpdated(config) {
		this.config = config
		this.startPolling()
	}
	getConfigFields() {
		return [
			{ type: 'static-text', id: 'info', width: 12, label: 'Point Vidéo', value: 'Dans Point Vidéo : Paramètres > Télécommande > cocher « Serveur HTTP ».' },
			{ type: 'textinput', id: 'host', label: 'Adresse IP du PC Point Vidéo', width: 8, default: '127.0.0.1' },
			{ type: 'number', id: 'port', label: 'Port', width: 4, default: 7333, min: 1, max: 65535 },
			{ type: 'number', id: 'poll', label: 'Rafraîchissement (ms)', width: 4, default: 200, min: 100, max: 2000 },
		]
	}

	base() {
		return `http://${(this.config.host || '127.0.0.1').trim()}:${this.config.port || 7333}`
	}
	startPolling() {
		clearInterval(this.timer)
		this.updateStatus(InstanceStatus.Connecting)
		this.timer = setInterval(() => this.poll(), Math.max(100, Number(this.config.poll) || 200))
		this.poll()
	}
	async poll() {
		if (this.busy) return
		this.busy = true
		try {
			const r = await fetch(this.base() + '/state', { signal: AbortSignal.timeout(1500) })
			if (!r.ok) throw new Error('HTTP ' + r.status)
			const s = await r.json()
			if (s.app !== 'point-video') throw new Error('Pas Point Vidéo')
			if (this.failures || !this.ok) this.updateStatus(InstanceStatus.Ok)
			this.ok = true
			this.failures = 0
			this.apply(s)
		} catch (e) {
			if (++this.failures === 3 || (this.ok && this.failures === 1)) {
				this.ok = false
				this.updateStatus(InstanceStatus.ConnectionFailure, 'Point Vidéo injoignable (serveur HTTP activé ?)')
			}
		} finally {
			this.busy = false
		}
	}
	async send(path) {
		try {
			const r = await fetch(this.base() + path, { signal: AbortSignal.timeout(1500) })
			if (!r.ok) this.log('warn', `${path} : HTTP ${r.status}`)
		} catch (e) {
			this.log('warn', `${path} : ${e.message}`)
		}
		setTimeout(() => this.poll(), 60)
	}

	apply(s) {
		this.state = s
		const p = s.program, nx = s.next, sel = s.selected
		const v = {
			program_num: p ? String(p.num) : '',
			program_name: p ? p.name : '',
			program_state: p ? (p.state === 'playing' ? 'Lecture' : p.state === 'paused' ? 'Pause' : 'Fin') : 'Noir',
			elapsed: p ? tc(p.time) : '--:--',
			remaining: p && p.remaining != null ? '-' + tc(p.remaining) : p && p.loop ? '∞' : '--:--',
			duration: p && p.duration ? tc(p.duration) : '--:--',
			progress: p ? String(Math.round(p.progress || 0)) : '0',
			progress_bar: bar(p ? p.progress : 0),
			next_num: nx ? String(nx.num) : '',
			next_name: nx ? nx.name : '',
			selected_num: sel ? String(sel.num) : '',
			selected_name: sel ? sel.name : '',
			volume: String(Math.round(s.volume ?? 0)),
			live: s.live ? 'LIVE' : 'EDIT',
			show: s.show || '',
			mute: s.mute ? 'MUET' : '',
			volume_txt: s.mute ? 'MUET' : String(Math.round(s.volume ?? 0)) + ' %',
			sel_vol: sel && sel.vol != null ? String(sel.vol) : '',
			sel_in: sel && sel.duration ? tc2(sel.in || 0) : '--:--',
			sel_out: sel && sel.duration ? tc2(sel.out || sel.duration) : '--:--',
			sel_duration: sel && sel.duration ? tc(sel.duration) : '--:--',
			pv_time: sel && sel.pv != null ? tc2(sel.pv) : '--:--',
			blackfade: s.blackFade != null ? String(s.blackFade).replace('.', ',') + ' s' : '',
		}
		// Le repère « Aller à » suit la lecture tant qu'on ne tourne pas la molette (5 s sans toucher = il revient sur la lecture)
		const key = p ? p.num + '|' + p.name : ''
		if (key !== this.targetKey || Date.now() - (this.targetTouched || 0) > 5000) { this.targetTouched = 0; this.target = p ? p.progress || 0 : 0 }
		this.targetKey = key
		Object.assign(v, this.targetVars())
		for (let i = 0; i < CUE_VARS; i++) {
			const c = (s.cues || [])[i]
			v[`cue_${i + 1}_name`] = c ? c.name : ''
			v[`cue_${i + 1}_num`] = c ? String(c.num) : ''
		}
		this.setVariableValues(v)
		this.checkFeedbacks()
	}
	targetVars() {
		const p = this.state.program
		return {
			target_pct: String(Math.round(this.target)),
			target_time: p && p.duration ? tc((this.target / 100) * p.duration) : Math.round(this.target) + ' %',
			target_bar: bar(p ? p.progress : 0, 10, this.target),
		}
	}
	// Les commandes /cue/N et /select/N comptent les cues jouables dans l'ordre de la liste (1 = premier)
	cueAt(n) {
		return (this.state.cues || [])[(Number(n) | 0) - 1]
	}

	actions() {
		const simple = (name, path) => ({ name, options: [], callback: () => this.send(path) })
		const num = (id, label, def = 1) => ({ type: 'number', id, label, default: def, min: -100000, max: 100000, step: 0.01 })
		const mode = { type: 'dropdown', id: 'mode', label: 'Mode', default: 'toggle', choices: [{ id: 'toggle', label: 'Basculer' }, { id: 'on', label: 'Activer' }, { id: 'off', label: 'Désactiver' }] }
		return {
			go: simple('GO (lancer le cue sélectionné)', '/go'),
			pause: simple('Pause / reprise', '/pause'),
			stop: simple('Noir (tout arrêter)', '/stop'),
			cut: simple('Coupe (sans fondu)', '/cut'),
			next: simple('Cue suivant (sélection)', '/next'),
			prev: simple('Cue précédent (sélection)', '/prev'),
			cue: { name: 'Lancer le cue N', options: [num('n', 'Position du cue dans la liste (1 = premier)')], callback: (a) => this.send('/cue/' + a.options.n) },
			select: { name: 'Sélectionner le cue N', options: [num('n', 'Position du cue dans la liste (1 = premier)')], callback: (a) => this.send('/select/' + a.options.n) },
			seek_rel: { name: 'Avancer / reculer dans le cue (s)', options: [num('s', 'Secondes (négatif = reculer)', 2)], callback: (a) => this.send('/seek/' + a.options.s) },
			seek_pct: { name: 'Aller à un endroit du cue (%)', options: [num('p', 'Position en %', 50)], callback: (a) => this.send('/seek/pct/' + a.options.p) },
			target_adjust: {
				name: 'Repère « Aller à » : déplacer (%)',
				options: [num('d', 'Pas en % (négatif = vers le début)', 2)],
				callback: (a) => {
					this.targetTouched = Date.now()
					this.target = Math.max(0, Math.min(100, this.target + Number(a.options.d || 0)))
					this.setVariableValues(this.targetVars())
					this.checkFeedbacks('progress_graphic')
				},
			},
			target_go: {
				name: 'Repère « Aller à » : y aller', options: [],
				callback: () => { this.targetTouched = 0; this.send('/seek/pct/' + Math.round(this.target * 10) / 10) },
			},
			target_follow: {
				name: 'Repère « Aller à » : se placer sur la position actuelle',
				options: [],
				callback: () => {
					this.targetTouched = 0
					this.target = (this.state.program && this.state.program.progress) || 0
					this.setVariableValues(this.targetVars())
				},
			},
			volume_set: { name: 'Volume master (%)', options: [num('v', 'Volume %', 100)], callback: (a) => this.send('/volume/' + Math.max(0, Math.min(100, a.options.v))) },
			volume_adjust: {
				name: 'Volume master : monter / baisser',
				options: [num('d', 'Pas en % (négatif = baisser)', 2)],
				callback: (a) => {
					const v = Math.max(0, Math.min(100, Math.round((this.state.volume ?? 100) + Number(a.options.d || 0))))
					this.state.volume = v
					this.setVariableValues({ volume: String(v) })
					this.send('/volume/' + v)
				},
			},
			mute: { name: 'Muet master (couper / rétablir le son)', options: [mode], callback: (a) => this.send('/mute/' + a.options.mode) },
			pv_seek: {
				name: 'Timeline du cue sélectionné : avancer / reculer (s)',
				options: [num('s', 'Secondes (négatif = reculer, 0,04 = une image)', 0.5)],
				callback: (a) => this.send('/pvseek/' + a.options.s),
			},
			pv_seek_pct: { name: 'Timeline du cue sélectionné : aller à (%)', options: [num('p', 'Position en %', 0)], callback: (a) => this.send('/pvseek/pct/' + a.options.p) },
			pv_start: simple('Timeline du cue sélectionné : aller au début réglé', '/pvstart'),
			pv_end: simple('Timeline du cue sélectionné : aller à la fin réglée', '/pvend'),
			set_in: simple('Début ici (point d\'entrée du cue sélectionné)', '/in'),
			set_out: simple('Fin ici (point de sortie du cue sélectionné)', '/out'),
			clear_inout: simple('Effacer début et fin du cue sélectionné', '/inout/clear'),
			cuevol_set: { name: 'Volume du cue sélectionné (%)', options: [num('v', 'Volume % (0 à 200)', 100)], callback: (a) => this.send('/cuevol/' + Math.max(0, Math.min(200, a.options.v))) },
			cuevol_adjust: {
				name: 'Volume du cue sélectionné : monter / baisser',
				options: [num('d', 'Pas en % (négatif = baisser)', 2)],
				callback: (a) => {
					const sel = this.state.selected
					if (!sel || sel.vol == null) return
					const v = Math.max(0, Math.min(200, Math.round(sel.vol + Number(a.options.d || 0))))
					sel.vol = v
					this.setVariableValues({ sel_vol: String(v) })
					this.send('/cuevol/' + v)
				},
			},
			blackfade_adjust: {
				name: 'Durée du fondu au noir : allonger / raccourcir',
				options: [num('d', 'Pas en secondes (négatif = raccourcir)', 0.1)],
				callback: (a) => {
					const v = Math.max(0, Math.min(30, Math.round(((this.state.blackFade ?? 1) + Number(a.options.d || 0)) * 10) / 10))
					this.state.blackFade = v
					this.setVariableValues({ blackfade: String(v).replace('.', ',') + ' s' })
					this.send('/blackfade/' + v)
				},
			},
			section_next: simple('Partie suivante de la liste (sélection)', '/section/next'),
			section_prev: simple('Partie précédente de la liste (sélection)', '/section/prev'),
			live: { name: 'Mode live (verrou)', options: [mode], callback: (a) => this.send('/live/' + a.options.mode) },
			test: { name: 'Mire', options: [mode], callback: (a) => this.send('/test/' + a.options.mode) },
			bg: { name: 'Fond', options: [mode], callback: (a) => this.send('/bg/' + a.options.mode) },
		}
	}

	feedbacks() {
		const cueOpt = { type: 'number', id: 'n', label: 'Position du cue dans la liste (1 = premier)', default: 1, min: 0, max: 100000 }
		return {
			program_playing: {
				type: 'boolean', name: 'Un cue est à l\'antenne (lecture)', defaultStyle: { bgcolor: RED, color: WHITE }, options: [],
				callback: () => !!this.state.program && this.state.program.state === 'playing',
			},
			program_paused: {
				type: 'boolean', name: 'Cue à l\'antenne en pause', defaultStyle: { bgcolor: ORANGE, color: BLACK }, options: [],
				callback: () => !!this.state.program && this.state.program.state === 'paused',
			},
			ending: {
				type: 'boolean', name: 'Fin du cue proche', defaultStyle: { bgcolor: ORANGE, color: BLACK },
				options: [{ type: 'number', id: 's', label: 'Secondes restantes', default: 10, min: 1, max: 600 }],
				callback: (f) => { const p = this.state.program; return !!p && p.state === 'playing' && p.remaining != null && p.remaining <= f.options.s },
			},
			cue_playing: {
				type: 'boolean', name: 'Cue N à l\'antenne', defaultStyle: { bgcolor: RED, color: WHITE }, options: [cueOpt],
				callback: (f) => { const c = this.cueAt(f.options.n); return !!c && c.playing },
			},
			cue_next: {
				type: 'boolean', name: 'Cue N prêt (prochain GO)', defaultStyle: { bgcolor: GREEN, color: WHITE }, options: [cueOpt],
				callback: (f) => { const c = this.cueAt(f.options.n); return !!c && !!this.state.next && String(this.state.next.num) === String(c.num) },
			},
			cue_color: {
				type: 'advanced', name: 'Couleur du cue N (celle de Point Vidéo)', options: [cueOpt],
				callback: (f) => { const c = this.cueAt(f.options.n); const rgb = c && hexToRgb(c.color); return rgb ? { bgcolor: combineRgb(...rgb.map((x) => Math.round(x * 0.55))) } : {} },
			},
			mute_on: { type: 'boolean', name: 'Master muet', defaultStyle: { bgcolor: RED, color: WHITE }, options: [], callback: () => !!this.state.mute },
			timeline_graphic: {
				type: 'advanced', name: 'Timeline du cue sélectionné : début (vert), fin (rouge), position (blanc)', options: [],
				callback: (f) => this.drawTimeline(f),
			},
			live_on: { type: 'boolean', name: 'Mode live actif', defaultStyle: { bgcolor: RED, color: WHITE }, options: [], callback: () => !!this.state.live },
			test_on: { type: 'boolean', name: 'Mire affichée', defaultStyle: { bgcolor: BLUE, color: WHITE }, options: [], callback: () => !!this.state.test },
			bg_on: { type: 'boolean', name: 'Fond affiché', defaultStyle: { bgcolor: BLUE, color: WHITE }, options: [], callback: () => !!this.state.bg },
			progress_graphic: {
				type: 'advanced', name: 'Barre de progression du cue (dessinée en bas du bouton)',
				options: [
					{ type: 'checkbox', id: 'target', label: 'Afficher le repère « Aller à »', default: false },
					{ type: 'number', id: 'warn', label: 'Orange sous (s restantes)', default: 10, min: 0, max: 600 },
				],
				callback: (f) => this.drawBar(f),
			},
		}
	}
	// Barre dessinée en pixels : progression, rouge/orange selon le temps restant, repère blanc pour « Aller à »
	drawBar(f) {
		const W = (f.image && f.image.width) || 72, H = (f.image && f.image.height) || 72
		const h = Math.max(6, Math.round(H * 0.12)), w = W
		const buf = Buffer.alloc(w * h * 4)
		const p = this.state.program
		const pct = p ? Math.max(0, Math.min(100, p.progress || 0)) : 0
		const warn = p && p.remaining != null && p.remaining <= f.options.warn
		const fill = p ? (warn ? [230, 130, 0] : p.state === 'paused' ? [200, 160, 0] : [220, 30, 30]) : [60, 60, 60]
		const fx = Math.round((pct / 100) * w)
		const tx = f.options.target ? Math.min(w - 1, Math.round((this.target / 100) * (w - 1))) : -10
		for (let y = 0; y < h; y++) {
			for (let x = 0; x < w; x++) {
				const i = (y * w + x) * 4
				let c = x < fx ? fill : [45, 45, 45]
				if (Math.abs(x - tx) <= 1) c = [255, 255, 255]
				buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2]; buf[i + 3] = 255
			}
		}
		return { imageBuffer: buf, imageBufferEncoding: { pixelFormat: 'RGBA' }, imageBufferPosition: { x: 0, y: H - h, width: w, height: h } }
	}

	// Timeline du cue sélectionné : zone jouée entre début et fin, position de l'aperçu en blanc
	drawTimeline(f) {
		const W = (f.image && f.image.width) || 72, H = (f.image && f.image.height) || 72
		const h = Math.max(6, Math.round(H * 0.12)), w = W
		const buf = Buffer.alloc(w * h * 4)
		const sel = this.state.selected
		const d = sel && sel.duration > 0 ? sel.duration : 0
		const X = (t) => Math.max(0, Math.min(w - 1, Math.round((t / d) * (w - 1))))
		const xi = d ? X(sel.in || 0) : -10, xo = d ? X(sel.out || d) : -10, xp = d && sel.pv != null ? X(sel.pv) : -10
		for (let y = 0; y < h; y++) {
			for (let x = 0; x < w; x++) {
				const i = (y * w + x) * 4
				let c = !d ? [45, 45, 45] : x >= xi && x <= xo ? [70, 90, 120] : [35, 35, 35]
				if (d && Math.abs(x - xi) <= 0) c = [40, 200, 90]
				if (d && Math.abs(x - xo) <= 0) c = [230, 50, 50]
				if (Math.abs(x - xp) <= 1) c = [255, 255, 255]
				buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2]; buf[i + 3] = 255
			}
		}
		return { imageBuffer: buf, imageBufferEncoding: { pixelFormat: 'RGBA' }, imageBufferPosition: { x: 0, y: H - h, width: w, height: h } }
	}

	variables() {
		const v = [
			['program_num', 'Cue à l\'antenne : numéro'], ['program_name', 'Cue à l\'antenne : nom'], ['program_state', 'Cue à l\'antenne : état'],
			['elapsed', 'Temps écoulé'], ['remaining', 'Temps restant'], ['duration', 'Durée du cue'], ['progress', 'Progression (%)'],
			['progress_bar', 'Barre de progression (texte)'], ['next_num', 'Cue suivant : numéro'], ['next_name', 'Cue suivant : nom'],
			['selected_num', 'Cue sélectionné : numéro'], ['selected_name', 'Cue sélectionné : nom'], ['volume', 'Volume master (%)'],
			['live', 'Mode (LIVE / EDIT)'], ['show', 'Show ouvert'], ['target_pct', 'Repère « Aller à » (%)'],
			['target_time', 'Repère « Aller à » (temps)'], ['target_bar', 'Barre avec repère « Aller à » (texte)'],
			['mute', 'Master muet (MUET ou vide)'], ['volume_txt', 'Volume master ou MUET'], ['sel_vol', 'Cue sélectionné : volume (%)'],
			['sel_in', 'Cue sélectionné : début'], ['sel_out', 'Cue sélectionné : fin'], ['sel_duration', 'Cue sélectionné : durée du fichier'],
			['pv_time', 'Cue sélectionné : position dans la timeline'], ['blackfade', 'Durée du fondu au noir'],
		].map(([variableId, name]) => ({ variableId, name }))
		for (let i = 1; i <= CUE_VARS; i++) {
			v.push({ variableId: `cue_${i}_name`, name: `Cue en position ${i} : nom` })
			v.push({ variableId: `cue_${i}_num`, name: `Cue en position ${i} : numéro` })
		}
		return v
	}

	presets() {
		const L = this.label
		const V = (n) => `$(${L}:${n})`
		const act = (actionId, options = {}) => ({ actionId, options })
		const btn = (category, name, text, down, feedbacks = [], extra = {}) => ({
			type: 'button', category, name,
			style: { text, size: extra.size || 'auto', color: WHITE, bgcolor: extra.bg ?? BLACK },
			options: extra.rotary ? { rotaryActions: true } : undefined,
			feedbacks,
			steps: [{ down, up: [], ...(extra.rotary || {}) }],
		})
		const pr = {}
		// Transport
		pr.go = btn('Transport', 'GO', `GO\n${V('next_name')}`, [act('go')], [{ feedbackId: 'program_playing', options: {}, style: { bgcolor: GREEN } }], { bg: combineRgb(0, 90, 40), size: '14' })
		pr.pause = btn('Transport', 'Pause', 'PAUSE', [act('pause')], [{ feedbackId: 'program_paused', options: {}, style: { bgcolor: ORANGE, color: BLACK } }])
		pr.stop = btn('Transport', 'Noir', 'NOIR', [act('stop')], [], { bg: combineRgb(40, 40, 40) })
		pr.cut = btn('Transport', 'Coupe', 'COUPE', [act('cut')])
		pr.prev = btn('Transport', 'Cue précédent', '◀ CUE', [act('prev')])
		pr.next = btn('Transport', 'Cue suivant', 'CUE ▶', [act('next')])
		pr.live = btn('Transport', 'Mode live', V('live'), [act('live', { mode: 'toggle' })], [{ feedbackId: 'live_on', options: {}, style: { bgcolor: RED } }])
		pr.test = btn('Transport', 'Mire', 'MIRE', [act('test', { mode: 'toggle' })], [{ feedbackId: 'test_on', options: {}, style: { bgcolor: BLUE } }])
		pr.bg = btn('Transport', 'Fond', 'FOND', [act('bg', { mode: 'toggle' })], [{ feedbackId: 'bg_on', options: {}, style: { bgcolor: BLUE } }])
		// Infos
		pr.onair = btn('Infos', 'À l\'antenne + temps restant', `${V('program_name')}\n${V('remaining')}`, [act('pause')], [
			{ feedbackId: 'program_playing', options: {}, style: { bgcolor: RED } },
			{ feedbackId: 'ending', options: { s: 10 }, style: { bgcolor: ORANGE, color: BLACK } },
			{ feedbackId: 'progress_graphic', options: { target: false, warn: 10 } },
		], { size: '14' })
		pr.remaining = btn('Infos', 'Temps restant (gros)', V('remaining'), [], [
			{ feedbackId: 'ending', options: { s: 10 }, style: { bgcolor: ORANGE, color: BLACK } },
			{ feedbackId: 'progress_graphic', options: { target: false, warn: 10 } },
		], { size: '24' })
		pr.nextinfo = btn('Infos', 'Cue suivant', `Suivant\n${V('next_name')}`, [act('go')], [], { size: '14' })
		// Cues par position dans la liste
		for (let i = 1; i <= CUE_VARS; i++) {
			pr['cue' + i] = {
				type: 'button', category: 'Cues', name: `Cue en position ${i}`,
				style: { text: `${V(`cue_${i}_num`)}\n${V(`cue_${i}_name`)}`, size: '14', color: WHITE, bgcolor: combineRgb(30, 30, 30) },
				feedbacks: [], steps: [{ down: [], up: [] }],
			}
		}
		for (let i = 1; i <= CUE_VARS; i++) {
			pr['cue' + i].steps[0].down = [act('cue', { n: i })]
			pr['cue' + i].feedbacks = [
				{ feedbackId: 'cue_color', options: { n: i } },
				{ feedbackId: 'cue_next', options: { n: i }, style: { bgcolor: GREEN } },
				{ feedbackId: 'cue_playing', options: { n: i }, style: { bgcolor: RED } },
			]
			pr['cue' + i].style.text = `${V(`cue_${i}_num`)}\n${V(`cue_${i}_name`)}`
		}
		// N4 Pro : molettes de la barre tactile (rotaryActions)
		const K = 'N4 Pro / molettes'
		pr.knob_cues = btn(K, 'Molette : choisir le cue (appui = GO)', `▶ ${V('next_name')}`, [act('go')], [
			{ feedbackId: 'program_playing', options: {}, style: { bgcolor: combineRgb(90, 0, 0) } },
		], { size: '14', rotary: { rotate_left: [act('prev')], rotate_right: [act('next')] } })
		pr.knob_scrub = btn(K, 'Molette : défiler ±2 s (appui = pause)', `${V('remaining')}\n${V('program_name')}`, [act('pause')], [
			{ feedbackId: 'ending', options: { s: 10 }, style: { bgcolor: combineRgb(120, 60, 0) } },
			{ feedbackId: 'progress_graphic', options: { target: false, warn: 10 } },
		], { size: '14', rotary: { rotate_left: [act('seek_rel', { s: -2 })], rotate_right: [act('seek_rel', { s: 2 })] } })
		pr.knob_target = btn(K, 'Molette : choisir un endroit (appui = y aller)', `Aller à\n${V('target_time')}`, [act('target_go')], [
			{ feedbackId: 'progress_graphic', options: { target: true, warn: 0 } },
		], { size: '14', rotary: { rotate_left: [act('target_adjust', { d: -2 })], rotate_right: [act('target_adjust', { d: 2 })] } })
		pr.knob_volume = btn(K, 'Molette : volume master (appui = muet)', `Volume\n${V('volume_txt')}`, [act('mute', { mode: 'toggle' })], [
			{ feedbackId: 'mute_on', options: {}, style: { bgcolor: RED } },
		], { size: '14', rotary: { rotate_left: [act('volume_adjust', { d: -2 })], rotate_right: [act('volume_adjust', { d: 2 })] } })
		pr.knob_volume100 = btn(K, 'Molette : volume master (appui = 100 %)', `Volume\n${V('volume')} %`, [act('volume_set', { v: 100 })], [], {
			size: '14', rotary: { rotate_left: [act('volume_adjust', { d: -2 })], rotate_right: [act('volume_adjust', { d: 2 })] },
		})
		pr.knob_in = btn(K, 'Molette : timeline du cue ±0,5 s (appui = Début ici)', `${V('selected_name')}\n${V('pv_time')}\nDébut ${V('sel_in')}`, [act('set_in')], [
			{ feedbackId: 'timeline_graphic', options: {} },
		], { size: '7', rotary: { rotate_left: [act('pv_seek', { s: -0.5 })], rotate_right: [act('pv_seek', { s: 0.5 })] } })
		pr.knob_out = btn(K, 'Molette : timeline du cue ±1 image (appui = Fin ici)', `${V('selected_name')}\n${V('pv_time')}\nFin ${V('sel_out')}`, [act('set_out')], [
			{ feedbackId: 'timeline_graphic', options: {} },
		], { size: '7', rotary: { rotate_left: [act('pv_seek', { s: -0.04 })], rotate_right: [act('pv_seek', { s: 0.04 })] } })
		pr.knob_jog = btn(K, 'Molette : lecture image par image ±0,04 s (appui = pause)', `${V('elapsed')}\n${V('program_name')}`, [act('pause')], [
			{ feedbackId: 'program_paused', options: {}, style: { bgcolor: combineRgb(120, 90, 0) } },
			{ feedbackId: 'progress_graphic', options: { target: false, warn: 10 } },
		], { size: '14', rotary: { rotate_left: [act('seek_rel', { s: -0.04 })], rotate_right: [act('seek_rel', { s: 0.04 })] } })
		pr.knob_sections = btn(K, 'Molette : partie suivante / précédente (appui = GO)', `Partie\n▶ ${V('next_name')}`, [act('go')], [], {
			size: '14', rotary: { rotate_left: [act('section_prev')], rotate_right: [act('section_next')] },
		})
		pr.knob_cuevol = btn(K, 'Molette : volume du cue sélectionné (appui = 100 %)', `Vol. cue\n${V('sel_vol')} %`, [act('cuevol_set', { v: 100 })], [], {
			size: '14', rotary: { rotate_left: [act('cuevol_adjust', { d: -2 })], rotate_right: [act('cuevol_adjust', { d: 2 })] },
		})
		pr.knob_blackfade = btn(K, 'Molette : durée du fondu au noir (appui = Noir)', `Fondu noir\n${V('blackfade')}`, [act('stop')], [], {
			size: '14', rotary: { rotate_left: [act('blackfade_adjust', { d: -0.1 })], rotate_right: [act('blackfade_adjust', { d: 0.1 })] },
		})
		// Réglage des points d'entrée / sortie (touches)
		const E = 'Entrée / sortie du cue'
		pr.set_in = btn(E, 'Début ici', `DÉBUT ICI\n${V('sel_in')}`, [act('set_in')], [], { size: '14', bg: combineRgb(0, 80, 40) })
		pr.set_out = btn(E, 'Fin ici', `FIN ICI\n${V('sel_out')}`, [act('set_out')], [], { size: '14', bg: combineRgb(110, 20, 20) })
		pr.clear_io = btn(E, 'Effacer début et fin', 'EFFACER\nDÉBUT/FIN', [act('clear_inout')], [], { size: '14' })
		pr.pv_start = btn(E, 'Aller au début réglé', '|◀ DÉBUT', [act('pv_start')], [{ feedbackId: 'timeline_graphic', options: {} }], { size: '14' })
		pr.pv_end = btn(E, 'Aller à la fin réglée', 'FIN ▶|', [act('pv_end')], [{ feedbackId: 'timeline_graphic', options: {} }], { size: '14' })
		pr.mute = btn('Transport', 'Muet master', 'MUET', [act('mute', { mode: 'toggle' })], [{ feedbackId: 'mute_on', options: {}, style: { bgcolor: RED } }])
		pr.knob_scrub10 = btn(K, 'Molette : défiler ±10 s (appui = pause)', `${V('elapsed')}\n${V('remaining')}`, [act('pause')], [
			{ feedbackId: 'progress_graphic', options: { target: false, warn: 10 } },
		], { size: '14', rotary: { rotate_left: [act('seek_rel', { s: -10 })], rotate_right: [act('seek_rel', { s: 10 })] } })
		for (const k of Object.keys(pr)) if (pr[k].options === undefined) delete pr[k].options
		return pr
	}
}

runEntrypoint(PointVideo, [])
