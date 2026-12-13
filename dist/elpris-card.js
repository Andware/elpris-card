/*
 * Elpris Card – Lovelace-kort til Energi Data Service (MTrab/energidataservice)
 * https://github.com/Andware/elpris-card
 * MIT License
 */
const CARD_VERSION = "1.5.1";
const HOUR_OPTIONS = [12, 24, 36];
const HOUR = 3600000;

const DEFAULTS = {
  title: "Elpris",
  hours: 24,
  price_mode: "with",      // with | without
  show_controls: true,     // knapper i kortet til afgifter og 12/24/36 t
  resolution: "quarter",   // quarter | hour
  unit: "kr",              // kr | ore
  decimals: 2,
  cheapest_hours: 3,       // 0 = slå fra
  show_average: true,
  // color_mode: "relative" | "fixed" – sættes ikke som default, så ældre
  // konfigurationer med low_threshold/high_threshold automatisk bliver "fixed"
  relative_low: 33,        // % af periodens spænd: under = grøn
  relative_high: 66,       // % af periodens spænd: fra og med = rød
  show_legend: true,
  chart_height: 170,
  show_forecast: true,     // udfyld med forecast-priser (Carnot), når de rigtige priser ikke rækker
  forecast_style: "grey",  // grey | faded
};

const num = (v) => (v === "" || v == null || isNaN(Number(v)) ? null : Number(v));

// Alle strenge fra konfigurationen skal escapes, før de indsættes i innerHTML
const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (ch) => ESC[ch]);

// Heltal inden for [min, max]; ugyldige værdier giver fallback
const int = (v, min, max, fallback) => {
  const n = num(v);
  return n == null ? fallback : Math.min(Math.max(Math.round(n), min), max);
};

let TZ; // sættes fra hass.config.time_zone, så tider vises i HA's tidszone
const fmtCache = {};
const dtf = (opts) => {
  const k = JSON.stringify(opts) + TZ;
  return (fmtCache[k] ||= new Intl.DateTimeFormat("da-DK", { ...opts, timeZone: TZ }));
};
const fmtTime = (t) => {
  const p = dtf({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(t);
  return `${p.find((x) => x.type === "hour").value}:${p.find((x) => x.type === "minute").value}`;
};
const hm = (t) => {
  const [h, m] = fmtTime(t).split(":").map(Number);
  return { h, m };
};
const weekday = (t) => dtf({ weekday: "short" }).format(t).replace(".", "");
const dayKey = (t) => dtf({ year: "numeric", month: "2-digit", day: "2-digit" }).format(t);
// Tid med ugedag foran, når tidspunktet ikke er i dag (36 t spænder over flere dage)
const fmtWhen = (t) => (dayKey(t) === dayKey(Date.now()) ? fmtTime(t) : `${weekday(t)} ${fmtTime(t)}`);

class ElprisCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._mode = null;
    this._hours = null;
    this._width = 0;
    this._lastKey = "";
  }

  static getConfigElement() {
    return document.createElement("elpris-card-editor");
  }

  static getStubConfig(hass) {
    const sensors = Object.keys(hass.states).filter(
      (id) => id.startsWith("sensor.") && Array.isArray(hass.states[id].attributes.raw_today)
    );
    const find = (re) => sensors.find((id) => re.test(id + " " + (hass.states[id].attributes.friendly_name || "")));
    return {
      entity_with_tax: find(/med/i) || sensors[0] || "",
      entity_without_tax: find(/uden/i) || sensors[1] || "",
      hours: 24,
      price_mode: "with",
    };
  }

  setConfig(config) {
    if (!config.entity_with_tax && !config.entity_without_tax) {
      throw new Error("Angiv mindst én entity (entity_with_tax eller entity_without_tax)");
    }
    const hours = Number(config.hours ?? DEFAULTS.hours);
    if (!HOUR_OPTIONS.includes(hours)) throw new Error(`hours skal være ${HOUR_OPTIONS.join(", ")}`);
    const merged = { ...DEFAULTS, ...config, hours };
    // Numeriske options tvinges til tal her, så rå konfigurationsværdier aldrig når HTML'en
    merged.cheapest_hours = int(merged.cheapest_hours, 0, 24, DEFAULTS.cheapest_hours);
    merged.decimals = int(merged.decimals, 0, 4, DEFAULTS.decimals);
    merged.chart_height = int(merged.chart_height, 100, 400, DEFAULTS.chart_height);
    this._config = merged;
    this._mode = this._config.price_mode;
    this._hours = hours;
    this._lastKey = "";
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    const tz = hass.config?.time_zone;
    try {
      TZ = tz ? new Intl.DateTimeFormat("da-DK", { timeZone: tz }).resolvedOptions().timeZone : undefined;
    } catch (e) {
      TZ = undefined;
    }
    const c = this._config;
    if (!c) return;
    const key = [c.entity_with_tax, c.entity_without_tax]
      .map((e) => (e && hass.states[e] ? hass.states[e].last_updated + hass.states[e].state : ""))
      .join("|");
    if (key !== this._lastKey) {
      this._lastKey = key;
      this._render();
    }
  }

  connectedCallback() {
    this._timer = setInterval(() => this._render(), 60000);
    this._ro = new ResizeObserver((entries) => {
      const w = Math.round(entries[0].contentRect.width);
      if (w && Math.abs(w - this._width) > 2) {
        this._width = w;
        this._render();
      }
    });
    this._ro.observe(this);
  }

  disconnectedCallback() {
    clearInterval(this._timer);
    this._ro?.disconnect();
  }

  getCardSize() {
    return 6;
  }

  getGridOptions() {
    return { columns: 12, rows: 6, min_columns: 6, min_rows: 5 };
  }

  // ---------- data ----------

  _activeEntity() {
    const c = this._config;
    if (this._mode === "without" && c.entity_without_tax) return c.entity_without_tax;
    if (this._mode === "with" && c.entity_with_tax) return c.entity_with_tax;
    return c.entity_with_tax || c.entity_without_tax;
  }

  _series(stateObj) {
    const a = stateObj.attributes || {};
    const raw = [...(a.raw_today || []), ...(a.tomorrow_valid === false ? [] : a.raw_tomorrow || [])];
    const seen = new Set();
    let pts = raw
      .map((r) => ({ t: new Date(r.hour).getTime(), p: Number(r.price) }))
      .filter((x) => !isNaN(x.t) && !isNaN(x.p) && !seen.has(x.t) && seen.add(x.t))
      .sort((a, b) => a.t - b.t);

    let step = HOUR;
    if (pts.length > 1) {
      const diffs = pts.slice(1).map((x, i) => x.t - pts[i].t).sort((a, b) => a - b);
      step = diffs[Math.floor(diffs.length / 2)] || HOUR;
    }

    // Forecast: kun for tidspunkter efter de sidste rigtige priser. Timepriser
    // deles op i samme opløsning som de rigtige data (fx 4 × 15 min).
    const actualEnd = pts.length ? pts[pts.length - 1].t + step : -Infinity;
    const hasForecast = Array.isArray(a.forecast) && a.forecast.length > 0;
    if (this._config.show_forecast && hasForecast) {
      const fc = a.forecast
        .map((r) => ({ t: new Date(r.hour).getTime(), p: Number(r.price) }))
        .filter((x) => !isNaN(x.t) && !isNaN(x.p))
        .sort((a, b) => a.t - b.t);
      fc.forEach((f, i) => {
        const dur = Math.min(i + 1 < fc.length ? fc[i + 1].t - f.t : HOUR, HOUR) || HOUR;
        for (let k = 0; k < dur; k += step) {
          const t = f.t + k;
          if (t >= actualEnd && !seen.has(t)) {
            seen.add(t);
            pts.push({ t, p: f.p, f: true });
          }
        }
      });
      pts.sort((a, b) => a.t - b.t);
    }

    if (this._config.resolution === "hour" && step < HOUR) {
      // Danske UTC-offsets er hele timer, så floor på UTC-time = lokal time (også ved sommertid)
      const buckets = new Map();
      for (const x of pts) {
        const k = Math.floor(x.t / HOUR) * HOUR;
        const b = buckets.get(k) || { s: 0, n: 0, f: false };
        b.s += x.p;
        b.n += 1;
        b.f = b.f || !!x.f;
        buckets.set(k, b);
      }
      pts = [...buckets.entries()].map(([t, b]) => ({ t, p: b.s / b.n, f: b.f })).sort((a, b) => a.t - b.t);
      step = HOUR;
    }
    return { pts, step, hasForecast };
  }

  _window(pts, step) {
    const now = Date.now();
    let cur = pts.findIndex((x) => x.t <= now && now < x.t + step);
    if (cur < 0) cur = pts.findIndex((x) => x.t > now);
    if (cur < 0) return { win: [], cur: -1 };
    const start = pts[cur].t;
    const end = start + this._hours * HOUR;
    const win = pts.filter((x) => x.t >= start && x.t < end);
    return { win, curPoint: pts[cur], complete: win.length && win[win.length - 1].t + step >= end };
  }

  _cheapestBlock(win, step) {
    const hrs = this._config.cheapest_hours; // allerede heltal 0–24 (setConfig)
    const n = Math.round((hrs * HOUR) / step);
    if (!n || n > win.length) return null;
    let best = null;
    let sum = 0;
    for (let i = 0; i < win.length; i++) {
      sum += win[i].p;
      if (i >= n) sum -= win[i - n].p;
      if (i >= n - 1) {
        // kræv sammenhængende intervaller (ingen huller)
        if (win[i].t - win[i - n + 1].t !== (n - 1) * step) continue;
        const avg = sum / n;
        if (!best || avg < best.avg) best = { from: win[i - n + 1].t, to: win[i].t + step, avg, i0: i - n + 1, i1: i };
      }
    }
    if (best) {
      best.fc = win.slice(best.i0, best.i1 + 1).some((x) => x.f);
      best.hours = hrs;
    }
    return best;
  }

  // ---------- formatering ----------

  _fmt(p, withUnit = true) {
    const ore = this._config.unit === "ore";
    const v = ore ? p * 100 : p;
    const d = ore ? 0 : this._config.decimals;
    const s = v.toLocaleString("da-DK", { minimumFractionDigits: d, maximumFractionDigits: d });
    return withUnit ? `${s} ${ore ? "øre" : "kr."}` : s;
  }

  _colorMode() {
    const c = this._config;
    if (c.color_mode) return c.color_mode;
    return num(c.low_threshold) != null && num(c.high_threshold) != null ? "fixed" : "relative";
  }

  // Faste grænser i kr. for den visning, der er aktiv. "Uden afgifter" falder
  // tilbage til grænserne for "med afgifter", hvis de ikke er sat.
  _thresholds() {
    const c = this._config;
    const w = this._effMode === "without";
    const lo = num(w ? c.low_threshold_without ?? c.low_threshold : c.low_threshold);
    const hi = num(w ? c.high_threshold_without ?? c.high_threshold : c.high_threshold);
    if (lo == null || hi == null) return null;
    return { lo: Math.min(lo, hi), hi: Math.max(lo, hi) };
  }

  _relative() {
    const c = this._config;
    const lo = Math.min(Math.max(num(c.relative_low) ?? 33, 0), 100);
    const hi = Math.min(Math.max(num(c.relative_high) ?? 66, lo), 100);
    return { lo: lo / 100, hi: hi / 100 };
  }

  _level(p, min, max) {
    if (this._colorMode() === "fixed") {
      const t = this._thresholds();
      if (t) return p <= t.lo ? "low" : p >= t.hi ? "high" : "mid";
    }
    const { lo, hi } = this._relative();
    const r = max > min ? (p - min) / (max - min) : 0;
    return r < lo ? "low" : r < hi ? "mid" : "high";
  }

  _legend(hasFc) {
    if (!this._config.show_legend) return "";
    const fcItem = hasFc ? `<span><i class="fc ${this._config.forecast_style === "faded" ? "faded" : "grey"}"></i>Forecast</span>` : "";
    const fixed = this._colorMode() === "fixed";
    const t = fixed && this._thresholds();
    if (fixed && !t) {
      return `<div class="legend warn">Faste grænser mangler for ${this._effMode === "without" ? "uden" : "med"} afgifter – farver relativt.</div>`;
    }
    if (t) {
      return `<div class="legend">
        <span><i class="lvl-low"></i>≤ ${this._fmt(t.lo)}</span>
        <span><i class="lvl-mid"></i>${this._fmt(t.lo)} – ${this._fmt(t.hi)}</span>
        <span><i class="lvl-high"></i>≥ ${this._fmt(t.hi)}</span>
        ${fcItem}
      </div>`;
    }
    const { lo, hi } = this._relative();
    const pct = (x) => Math.round(x * 100);
    return `<div class="legend">
      <span><i class="lvl-low"></i>&lt; ${pct(lo)} %</span>
      <span><i class="lvl-mid"></i>${pct(lo)}–${pct(hi)} %</span>
      <span><i class="lvl-high"></i>≥ ${pct(hi)} %</span>
      <span class="hint">af periodens prisspænd</span>
      ${fcItem}
    </div>`;
  }

  // ---------- render ----------

  _render() {
    if (!this._config) return;
    const c = this._config;
    const root = this.shadowRoot;

    if (!this._hass) {
      root.innerHTML = `<style>${STYLE}</style><ha-card><div class="msg">Indlæser…</div></ha-card>`;
      return;
    }

    const entityId = this._activeEntity();
    const stateObj = this._hass.states[entityId];
    const hasBoth = c.entity_with_tax && c.entity_without_tax;
    const effMode = entityId === c.entity_without_tax && entityId !== c.entity_with_tax ? "without" : "with";
    this._effMode = effMode;

    const controls = c.show_controls
      ? `<div class="controls">
          ${hasBoth ? `<div class="seg">
            <button data-mode="with" class="${effMode === "with" ? "on" : ""}">Med afgifter</button>
            <button data-mode="without" class="${effMode === "without" ? "on" : ""}">Uden</button>
          </div>` : ""}
          <div class="seg">
            ${HOUR_OPTIONS.map((h) => `<button data-hours="${h}" class="${this._hours === h ? "on" : ""}">${h} t</button>`).join("")}
          </div>
        </div>`
      : "";

    const header = `<div class="header">
        <div class="title">${esc(c.title)}<span class="sub">${effMode === "with" ? "inkl. afgifter" : "ekskl. afgifter"} · ${this._hours} timer</span></div>
        ${controls}
      </div>`;

    if (!stateObj) {
      root.innerHTML = `<style>${STYLE}</style><ha-card>${header}<div class="msg warn">Entity ikke fundet: ${esc(entityId)}</div></ha-card>`;
      this._bind();
      return;
    }

    const { pts, step, hasForecast } = this._series(stateObj);
    const { win, curPoint, complete } = this._window(pts, step);
    if (!win.length) {
      root.innerHTML = `<style>${STYLE}</style><ha-card>${header}<div class="msg warn">Ingen prisdata (raw_today/raw_tomorrow) på ${esc(entityId)}</div></ha-card>`;
      this._bind();
      return;
    }

    const prices = win.map((x) => x.p);
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    const avg = prices.reduce((a, b) => a + b, 0) / prices.length;
    const minPt = win[prices.indexOf(min)];
    const maxPt = win[prices.indexOf(max)];
    const fcPts = win.filter((x) => x.f);
    const fcFrom = fcPts.length ? fcPts[0].t : null;
    // Farveniveauer (relativ tilstand) beregnes ud fra de rigtige priser, så et højt
    // forecast ikke får alle kendte timer til at se grønne ud.
    const actual = win.filter((x) => !x.f).map((x) => x.p);
    this._lr = actual.length ? { min: Math.min(...actual), max: Math.max(...actual) } : { min, max };
    const approx = (pt) => (pt.f ? "≈ " : "");
    const curPrice = curPoint ? curPoint.p : Number(stateObj.attributes.current_price ?? stateObj.state);
    const cheap = this._cheapestBlock(win, step);

    // Mål den faktiske bredde – :host er display:block, så ResizeObserver får rigtige tal
    const width = this._width || Math.round(this.getBoundingClientRect().width) || 360;
    const chart = this._chart(win, step, min, max, avg, cheap, Math.max(width - 32, 120));

    const tomorrowKnown = stateObj.attributes.tomorrow_valid === true;
    const shownH = Math.round((win.length * step) / HOUR);
    let missing = "";
    if (fcFrom != null) {
      missing = `<div class="note">Priser fra ${fmtWhen(fcFrom)} er forecast (estimat).${tomorrowKnown ? "" : " Morgendagens priser offentliggøres normalt ca. kl. 13."}</div>`;
    } else if (!complete && tomorrowKnown) {
      const why = c.show_forecast && !hasForecast
        ? " Aktivér Carnot-forecast i integrationen for at udfylde resten."
        : "";
      missing = `<div class="note">Der findes kun priser til og med i morgen – viser ${shownH} t.${why}</div>`;
    } else if (!complete) {
      const why = !c.show_forecast
        ? ""
        : !hasForecast
          ? ` Ingen forecast på ${effMode === "without" ? "denne sensor" : "sensoren"} – aktivér Carnot-forecast i integrationen.`
          : "";
      missing = `<div class="note">Morgendagens priser er ikke offentliggjort endnu – viser ${shownH} t.${why}</div>`;
    }

    root.innerHTML = `<style>${STYLE}</style>
      <ha-card>
        ${header}
        <div class="now">
          <div class="big lvl-${this._level(curPrice, this._lr.min, this._lr.max)}">
            <span class="dot"></span>
            <span class="val">${this._fmt(curPrice, false)}</span>
            <span class="unit">${c.unit === "ore" ? "øre" : "kr."}/kWh</span>
          </div>
          <div class="stats">
            <div><span class="k">Laveste</span><span class="v">${approx(minPt)}${this._fmt(min)}</span><span class="t">${fmtWhen(minPt.t)}</span></div>
            <div><span class="k">Gns.</span><span class="v">${fcPts.length ? "≈ " : ""}${this._fmt(avg)}</span><span class="t">&nbsp;</span></div>
            <div><span class="k">Højeste</span><span class="v">${approx(maxPt)}${this._fmt(max)}</span><span class="t">${fmtWhen(maxPt.t)}</span></div>
          </div>
        </div>
        <div class="chart">${chart}<div class="tip" hidden></div></div>
        ${this._legend(fcPts.length > 0)}
        ${cheap ? `<div class="cheap"><span class="badge"></span>Billigste ${cheap.hours} t: <b>${fmtWhen(cheap.from)}–${fmtTime(cheap.to)}</b> · gns. ${cheap.fc ? "≈ " : ""}${this._fmt(cheap.avg)}${cheap.fc ? " <em>(forecast)</em>" : ""}</div>` : ""}
        ${missing}
      </ha-card>`;

    this._win = win;
    this._step = step;
    this._stats = { min: this._lr.min, max: this._lr.max, curPrice };
    this._bind();
  }

  _chart(win, step, min, max, avg, cheap, W) {
    const H = Math.min(Math.max(Number(this._config.chart_height) || 170, 100), 400);
    const padR = 6, padT = 10, padB = 22;
    // venstre margen efter længste y-label
    const { hi: hi0, ticks: tk0 } = this._axis(max, Math.min(0, min));
    const ylabLen = Math.max(...Array.from({ length: tk0 + 1 }, (_, i) =>
      this._fmt(Math.min(0, min) + ((hi0 - Math.min(0, min)) * i) / tk0, false).length));
    const padL = Math.round(ylabLen * 6.2 + 8);
    const cw = Math.max(W - padL - padR, 50);
    const ch = H - padT - padB;
    const lo = Math.min(0, min);
    const { hi, ticks } = this._axis(max, lo);
    const y = (p) => padT + ch - ((p - lo) / (hi - lo)) * ch;
    const slots = Math.round((this._hours * HOUR) / step);
    const slotW = cw / slots;
    const gap = slotW > 10 ? 2 : slotW > 6 ? 1.5 : slotW > 3 ? 0.75 : 0;
    const t0 = win[0].t;
    const now = Date.now();

    this._geom = { padL, slotW, t0, step, W };

    // viewBox + width:100% → skalerer i stedet for at blive klippet, hvis bredden ændrer sig
    let s = `<svg class="fc-${this._config.forecast_style === "faded" ? "faded" : "grey"}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">`;

    // y-gitter
    for (let i = 0; i <= ticks; i++) {
      const v = lo + ((hi - lo) * i) / ticks;
      const yy = y(v);
      s += `<line class="grid" x1="${padL}" x2="${padL + cw}" y1="${yy}" y2="${yy}"/>`;
      s += `<text class="ylab" x="${padL - 5}" y="${yy + 3.5}" text-anchor="end">${this._fmt(v, false)}</text>`;
    }

    // billigste blok
    if (cheap) {
      const x0 = padL + ((cheap.from - t0) / step) * slotW;
      const x1 = padL + ((cheap.to - t0) / step) * slotW;
      s += `<rect class="cheapzone" x="${x0}" y="${padT}" width="${x1 - x0}" height="${ch}" rx="3"/>`;
    }

    // søjler
    win.forEach((pt) => {
      const i = (pt.t - t0) / step;
      const x = padL + i * slotW + gap / 2;
      const top = y(Math.max(pt.p, lo));
      const base = y(Math.max(0, lo));
      const isNow = pt.t <= now && now < pt.t + step;
      s += `<rect data-t="${pt.t}" class="bar lvl-${this._level(pt.p, this._lr.min, this._lr.max)}${pt.f ? " fc" : ""}${isNow ? " now" : ""}" x="${x}" y="${Math.min(top, base)}" width="${Math.max(slotW - gap, 0.6)}" height="${Math.max(Math.abs(base - top), 1)}" rx="${slotW > 8 ? 2 : 0.5}"/>`;
    });

    // skillelinje + label ved start af forecast
    const firstFc = win.find((x) => x.f);
    if (firstFc) {
      const fx = padL + ((firstFc.t - t0) / step) * slotW;
      s += `<rect class="fczone" x="${fx}" y="${padT}" width="${padL + cw - fx}" height="${ch}"/>`;
      s += `<line class="fcline" x1="${fx}" x2="${fx}" y1="${padT}" y2="${padT + ch}"/>`;
      if (padL + cw - fx > 44) s += `<text class="fclab" x="${fx + 4}" y="${padT + 9}">forecast</text>`;
    }

    // gennemsnit
    if (this._config.show_average) {
      s += `<line class="avg" x1="${padL}" x2="${padL + cw}" y1="${y(avg)}" y2="${y(avg)}"/>`;
    }

    // nu-markør
    const nx = padL + ((now - t0) / step) * slotW;
    if (nx >= padL && nx <= padL + cw) {
      s += `<line class="nowline" x1="${nx}" x2="${nx}" y1="${padT - 4}" y2="${padT + ch}"/>`;
    }

    // x-akse: tætheden vælges ud fra den plads der er (min. ~28 px mellem labels)
    const hourPx = slotW * (HOUR / step);
    const every = [1, 2, 3, 4, 6, 12].find((n) => n * hourPx >= 28) || 12;
    let lastX = -Infinity;
    for (let k = 0; k <= slots; k++) {
      const t = t0 + k * step;
      const d = hm(t);
      if (d.m !== 0) continue;
      const midnight = d.h === 0;
      if (d.h % every !== 0 && !midnight) continue;
      const x = padL + k * slotW;
      if (x - lastX < 22) continue; // undgå overlap (fx dobbelt 02 ved skift til vintertid)
      lastX = x;
      // labels helt ude i kanten forankres, så de ikke ryger ud af kortet
      const anchor = x > padL + cw - 10 ? "end" : x < padL + 8 ? "start" : "middle";
      if (midnight) s += `<line class="midnight" x1="${x}" x2="${x}" y1="${padT}" y2="${padT + ch}"/>`;
      const label = midnight ? weekday(t) : String(d.h).padStart(2, "0");
      s += `<text class="xlab${midnight ? " mid" : ""}" x="${x}" y="${H - 6}" text-anchor="${anchor}">${label}</text>`;
    }

    s += `<rect class="hit" x="${padL}" y="0" width="${cw}" height="${H}"/></svg>`;
    return s;
  }

  _axis(max, lo) {
    const span = Math.max(max - lo, 0.01);
    const rough = span / 4;
    const mag = Math.pow(10, Math.floor(Math.log10(rough)));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((v) => v >= rough);
    const ticks = Math.max(1, Math.ceil(span / step - 1e-9));
    return { hi: lo + step * ticks, ticks };
  }

  _bind() {
    const root = this.shadowRoot;
    root.querySelectorAll("button[data-mode]").forEach((b) =>
      b.addEventListener("click", () => {
        this._mode = b.dataset.mode;
        this._render();
      })
    );
    root.querySelectorAll("button[data-hours]").forEach((b) =>
      b.addEventListener("click", () => {
        this._hours = Number(b.dataset.hours);
        this._render();
      })
    );

    const svg = root.querySelector(".chart svg");
    const tip = root.querySelector(".tip");
    const chart = root.querySelector(".chart");
    if (!svg || !tip || !this._geom) return;

    // Fang touch-bevægelser i grafen, så swipe-navigation (fx HACS "Swipe Navigation")
    // ikke opfatter træk hen over søjlerne som et skift af view.
    for (const type of ["touchstart", "touchmove", "touchend"]) {
      chart.addEventListener(type, (e) => e.stopPropagation(), { passive: true });
    }

    const { padL, slotW, t0, step, W } = this._geom;
    const pointAt = (clientX) => {
      const r = svg.getBoundingClientRect();
      const x = (clientX - r.left) * (W / r.width);
      const i = Math.floor((x - padL) / slotW);
      return this._win.find((p) => Math.round((p.t - t0) / step) === i) || null;
    };

    const show = (pt) => {
      if (!pt) { tip.hidden = true; return; }
      const { min, max, curPrice } = this._stats;
      const diff = pt.p - curPrice;
      const sign = diff > 0.00005 ? "+" : diff < -0.00005 ? "−" : "±";
      tip.hidden = false;
      tip.className = `tip lvl-${this._level(pt.p, min, max)}${this._sel != null ? " pinned" : ""}`;
      tip.className += pt.f ? " fc" : "";
      tip.innerHTML = `<i></i><b>${pt.f ? "≈ " : ""}${this._fmt(pt.p)}</b><span>${fmtWhen(pt.t)}–${fmtTime(pt.t + step)}${pt.f ? " · forecast" : ""}</span>
        <span class="diff">${sign}${this._fmt(Math.abs(diff))} ift. nu</span>`;
      // placér over søjlens midte (ikke under fingeren)
      const r = svg.getBoundingClientRect();
      const cx = (padL + (Math.round((pt.t - t0) / step) + 0.5) * slotW) * (r.width / W);
      const tw = tip.offsetWidth;
      tip.style.left = `${Math.min(Math.max(cx - tw / 2, 0), r.width - tw)}px`;
    };

    const markSelected = () => {
      svg.querySelectorAll(".bar.sel").forEach((b) => b.classList.remove("sel"));
      svg.classList.toggle("has-sel", this._sel != null);
      if (this._sel != null) svg.querySelector(`.bar[data-t="${this._sel}"]`)?.classList.add("sel");
    };

    const select = (pt) => {
      this._sel = pt ? pt.t : null;
      markSelected();
      show(pt);
    };

    // Genskab valgt søjle efter re-render (opdateringer hvert minut / ny hass-state)
    const selPt = this._sel != null ? this._win.find((p) => p.t === this._sel) : null;
    if (this._sel != null && !selPt) this._sel = null;
    markSelected();
    if (selPt) requestAnimationFrame(() => show(selPt));

    let dragging = false;
    let downT = null;

    svg.addEventListener("pointerdown", (ev) => {
      const pt = pointAt(ev.clientX);
      downT = pt ? pt.t : null;
      if (ev.pointerType !== "mouse") {
        // touch/pen: vælg med det samme og lad fingeren "scrubbe" hen over søjlerne
        dragging = true;
        svg.setPointerCapture?.(ev.pointerId);
        this._prevSel = this._sel;
        if (pt) select(pt);
      }
    });

    svg.addEventListener("pointermove", (ev) => {
      const pt = pointAt(ev.clientX);
      if (dragging) {
        if (pt && pt.t !== this._sel) select(pt);
      } else if (ev.pointerType === "mouse" && this._sel == null) {
        show(pt); // hover-preview når intet er fastlåst
      }
    });

    const end = (ev) => {
      const pt = pointAt(ev.clientX);
      if (ev.pointerType === "mouse") {
        // klik: lås søjlen – klik på samme søjle (eller tomt område) frigiver
        if (!pt || (pt.t === this._sel && pt.t === downT)) select(null);
        else if (pt.t === downT) select(pt);
      } else if (dragging) {
        dragging = false;
        // et kort tryk på den allerede valgte søjle frigiver den
        if (pt && pt.t === downT && pt.t === this._prevSel && this._sel === downT) select(null);
      }
      downT = null;
    };
    svg.addEventListener("pointerup", end);
    svg.addEventListener("pointercancel", () => { dragging = false; downT = null; });
    svg.addEventListener("pointerleave", (ev) => {
      if (ev.pointerType === "mouse" && this._sel == null) tip.hidden = true;
    });
  }
}

const STYLE = `
  :host { display: block; --ep-low: var(--success-color, #43a047); --ep-mid: var(--warning-color, #f9a825); --ep-high: var(--error-color, #e53935); }
  ha-card { display: block; padding: 16px; overflow: hidden; box-sizing: border-box; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; flex-wrap: wrap; }
  .title { font-size: 1.15em; font-weight: 500; color: var(--primary-text-color); display: flex; flex-direction: column; }
  .sub { font-size: 0.75em; font-weight: 400; color: var(--secondary-text-color); margin-top: 2px; }
  .controls { display: flex; gap: 6px; flex-wrap: wrap; }
  .seg { display: inline-flex; border: 1px solid var(--divider-color, #ddd); border-radius: 8px; overflow: hidden; }
  .seg button { all: unset; cursor: pointer; padding: 4px 10px; font-size: 0.8em; color: var(--secondary-text-color); }
  .seg button + button { border-left: 1px solid var(--divider-color, #ddd); }
  .seg button.on { background: var(--primary-color); color: var(--text-primary-color, #fff); }
  .now { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; margin: 14px 0 6px; flex-wrap: wrap; }
  .big { display: flex; align-items: baseline; gap: 6px; }
  .big .dot { width: 10px; height: 10px; border-radius: 50%; align-self: center; }
  .big .val { font-size: 2.2em; font-weight: 500; line-height: 1; color: var(--primary-text-color); font-variant-numeric: tabular-nums; }
  .big .unit { color: var(--secondary-text-color); font-size: 0.9em; }
  .lvl-low .dot { background: var(--ep-low); } .lvl-mid .dot { background: var(--ep-mid); } .lvl-high .dot { background: var(--ep-high); }
  .stats { display: flex; gap: 14px; margin-left: auto; }
  .stats div { display: flex; flex-direction: column; align-items: flex-end; }
  .stats .k { font-size: 0.72em; color: var(--secondary-text-color); text-transform: uppercase; letter-spacing: .03em; }
  .stats .v { font-size: 0.95em; color: var(--primary-text-color); font-variant-numeric: tabular-nums; }
  .stats .t { font-size: 0.72em; color: var(--secondary-text-color); }
  .chart { position: relative; margin-top: 6px; padding-top: 26px; }
  svg { display: block; width: 100%; height: auto; touch-action: pan-y; overflow: visible; }
  .grid { stroke: var(--divider-color, #e0e0e0); stroke-width: 1; opacity: .6; }
  .ylab, .xlab { fill: var(--secondary-text-color); font-size: 10px; font-variant-numeric: tabular-nums; }
  .xlab.mid { font-weight: 600; fill: var(--primary-text-color); }
  .midnight { stroke: var(--divider-color, #ccc); stroke-dasharray: 2 3; }
  .bar.lvl-low { fill: var(--ep-low); } .bar.lvl-mid { fill: var(--ep-mid); } .bar.lvl-high { fill: var(--ep-high); }
  .bar { opacity: .82; transition: opacity .15s; } .bar.now { opacity: 1; stroke: var(--primary-text-color); stroke-width: 1; }
  svg.fc-grey .bar.fc { fill: var(--disabled-text-color, #9e9e9e); opacity: .45; }
  svg.fc-faded .bar.fc { opacity: .35; }
  svg.has-sel .bar.fc { opacity: .25; }
  svg.has-sel .bar.fc.sel { opacity: .8; }
  .fczone { fill: var(--secondary-text-color); opacity: .05; }
  .fcline { stroke: var(--secondary-text-color); stroke-dasharray: 3 3; opacity: .7; }
  .fclab { fill: var(--secondary-text-color); font-size: 9px; font-style: italic; }
  svg.has-sel .bar { opacity: .45; }
  svg.has-sel .bar.sel { opacity: 1; stroke: var(--primary-text-color); stroke-width: 1.5; }
  svg { cursor: pointer; -webkit-tap-highlight-color: transparent; user-select: none; }
  .avg { stroke: var(--secondary-text-color); stroke-dasharray: 4 3; stroke-width: 1; opacity: .8; }
  .nowline { stroke: var(--primary-text-color); stroke-width: 1.5; }
  .cheapzone { fill: var(--ep-low); opacity: .12; }
  .hit { fill: transparent; }
  .tip { position: absolute; top: 0; pointer-events: none; background: var(--card-background-color, #fff); border: 1px solid var(--divider-color, #ddd);
         border-radius: 6px; padding: 3px 8px; font-size: 0.78em; display: flex; gap: 8px; white-space: nowrap; box-shadow: 0 2px 6px rgba(0,0,0,.15); color: var(--primary-text-color); }
  .tip[hidden] { display: none; }
  .tip span { color: var(--secondary-text-color); }
  .tip { align-items: center; z-index: 1; }
  .tip i { width: 8px; height: 8px; border-radius: 50%; }
  .tip.lvl-low i { background: var(--ep-low); } .tip.lvl-mid i { background: var(--ep-mid); } .tip.lvl-high i { background: var(--ep-high); }
  .tip.pinned { border-color: var(--primary-color); }
  .tip .diff { font-size: .92em; }
  .cheap { margin-top: 8px; font-size: 0.85em; color: var(--secondary-text-color); line-height: 1.4; }
  .cheap .badge { display: inline-block; margin-right: 6px; vertical-align: -1px; }
  .cheap b { color: var(--primary-text-color); font-weight: 500; }
  .badge { width: 10px; height: 10px; border-radius: 2px; background: var(--ep-low); opacity: .5; }
  .legend { margin-top: 6px; display: flex; flex-wrap: wrap; gap: 4px 12px; font-size: 0.78em; color: var(--secondary-text-color); font-variant-numeric: tabular-nums; }
  .legend span { display: inline-flex; align-items: center; gap: 5px; }
  .legend i { width: 10px; height: 10px; border-radius: 2px; display: inline-block; }
  .legend i.lvl-low { background: var(--ep-low); } .legend i.lvl-mid { background: var(--ep-mid); } .legend i.lvl-high { background: var(--ep-high); }
  .legend .hint { opacity: .8; }
  .legend i.fc.grey { background: var(--disabled-text-color, #9e9e9e); opacity: .5; }
  .legend i.fc.faded { background: linear-gradient(90deg, var(--ep-low), var(--ep-mid), var(--ep-high)); opacity: .4; }
  .cheap em { font-style: italic; }
  .tip.fc { border-style: dashed; }
  .legend.warn { color: var(--warning-color, #f9a825); }
  .note { margin-top: 6px; font-size: 0.78em; color: var(--secondary-text-color); font-style: italic; }
  .msg { padding: 12px 0 4px; color: var(--secondary-text-color); }
  .msg.warn { color: var(--error-color, #e53935); }
`;

// ---------- visuel editor ----------

const SCHEMA = [
  { name: "title", selector: { text: {} } },
  { name: "entity_with_tax", selector: { entity: { filter: { domain: "sensor", integration: "energidataservice" } } } },
  { name: "entity_without_tax", selector: { entity: { filter: { domain: "sensor", integration: "energidataservice" } } } },
  {
    type: "grid",
    name: "",
    schema: [
      { name: "price_mode", selector: { select: { mode: "dropdown", options: [
        { value: "with", label: "Med afgifter" }, { value: "without", label: "Uden afgifter" } ] } } },
      { name: "hours", selector: { select: { mode: "dropdown", options: [
        { value: "12", label: "12 timer" }, { value: "24", label: "24 timer" }, { value: "36", label: "36 timer" } ] } } },
      { name: "resolution", selector: { select: { mode: "dropdown", options: [
        { value: "quarter", label: "Kvarter (15 min)" }, { value: "hour", label: "Time (gennemsnit)" } ] } } },
      { name: "unit", selector: { select: { mode: "dropdown", options: [
        { value: "kr", label: "kr." }, { value: "ore", label: "øre" } ] } } },
      { name: "cheapest_hours", selector: { number: { min: 0, max: 12, step: 1, mode: "box" } } },
      { name: "decimals", selector: { number: { min: 0, max: 4, step: 1, mode: "box" } } },
      { name: "chart_height", selector: { number: { min: 100, max: 400, step: 10, mode: "box", unit_of_measurement: "px" } } },
    ],
  },
  { name: "show_controls", selector: { boolean: {} } },
  { name: "show_average", selector: { boolean: {} } },
  { name: "show_forecast", selector: { boolean: {} } },
  { name: "forecast_style", selector: { select: { mode: "dropdown", options: [
    { value: "grey", label: "Grå" }, { value: "faded", label: "Prisfarve, falmet" } ] } } },
];

const kr = (name) => ({ name, selector: { number: { min: -5, max: 50, step: 0.01, mode: "box", unit_of_measurement: "kr." } } });
const pct = (name) => ({ name, selector: { number: { min: 0, max: 100, step: 1, mode: "slider", unit_of_measurement: "%" } } });

const colorSchema = (cfg, mode) => [
  {
    type: "expandable",
    name: "",
    flatten: true,
    title: "Farver (grøn / gul / rød)",
    icon: "mdi:palette",
    expanded: true,
    schema: [
      { name: "color_mode", selector: { select: { mode: "list", options: [
        { value: "relative", label: "Relativt – i forhold til periodens laveste og højeste pris" },
        { value: "fixed", label: "Faste prisgrænser – jeg bestemmer selv beløbene" } ] } } },
      ...(mode === "fixed"
        ? [
            { type: "grid", name: "", schema: [kr("low_threshold"), kr("high_threshold")] },
            ...(cfg.entity_without_tax
              ? [{ type: "grid", name: "", schema: [kr("low_threshold_without"), kr("high_threshold_without")] }]
              : []),
          ]
        : [{ type: "grid", name: "", schema: [pct("relative_low"), pct("relative_high")] }]),
      { name: "show_legend", selector: { boolean: {} } },
    ],
  },
];

const LABELS = {
  title: "Titel",
  entity_with_tax: "Entity med afgifter",
  entity_without_tax: "Entity uden afgifter",
  price_mode: "Standardvisning",
  hours: "Periode",
  resolution: "Opløsning",
  unit: "Enhed",
  cheapest_hours: "Fremhæv billigste N timer (0 = fra)",
  decimals: "Decimaler (kr.)",
  color_mode: "Farvemetode",
  low_threshold: "Grøn til og med (med afgifter)",
  high_threshold: "Rød fra og med (med afgifter)",
  low_threshold_without: "Grøn til og med (uden afgifter)",
  high_threshold_without: "Rød fra og med (uden afgifter)",
  relative_low: "Grøn under",
  relative_high: "Rød fra og med",
  show_legend: "Vis farveforklaring",
  chart_height: "Grafhøjde",
  show_forecast: "Vis forecast-priser, når de rigtige ikke rækker",
  forecast_style: "Forecast-stil",
  show_controls: "Vis knapper i kortet",
  show_average: "Vis gennemsnitslinje",
};

const HELPERS = {
  low_threshold: "Priser på eller under beløbet bliver grønne",
  high_threshold: "Priser på eller over beløbet bliver røde – alt imellem er gult",
  low_threshold_without: "Tom = brug grænserne for med afgifter",
  relative_low: "Procent af spændet mellem periodens laveste og højeste pris",
  show_forecast: "Kræver Carnot-forecast i Energi Data Service-integrationen",
};

class ElprisCardEditor extends HTMLElement {
  setConfig(config) {
    this._config = { ...config };
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    this._render();
  }

  _render() {
    if (!this._config || !this._hass) return;
    if (!this._form) {
      this._form = document.createElement("ha-form");
      this._form.computeLabel = (s) => LABELS[s.name] ?? s.name;
      this._form.computeHelper = (s) => HELPERS[s.name];
      this._form.addEventListener("value-changed", (ev) => {
        const v = { ...ev.detail.value };
        if (v.hours != null) v.hours = Number(v.hours);
        for (const k of ["low_threshold", "high_threshold", "low_threshold_without", "high_threshold_without"])
          if (v[k] === "" || v[k] == null) delete v[k];
        this._config = v;
        this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: v }, bubbles: true, composed: true }));
      });
      this.appendChild(this._form);
    }
    this._form.hass = this._hass;
    const mode = this._config.color_mode ||
      (num(this._config.low_threshold) != null && num(this._config.high_threshold) != null ? "fixed" : "relative");
    this._form.schema = [...SCHEMA, ...colorSchema(this._config, mode)];
    this._form.data = { ...DEFAULTS, ...this._config, color_mode: mode, hours: String(this._config.hours ?? DEFAULTS.hours) };
  }
}

customElements.define("elpris-card", ElprisCard);
customElements.define("elpris-card-editor", ElprisCardEditor);

window.customCards = window.customCards || [];
window.customCards.push({
  type: "elpris-card",
  name: "Elpris Card",
  description: "Elpriser fra Energi Data Service – med/uden afgifter, 12, 24 eller 36 timer.",
  preview: true,
  documentationURL: "https://github.com/Andware/elpris-card",
});

console.info(`%c ELPRIS-CARD %c v${CARD_VERSION} `, "color:#fff;background:#43a047;font-weight:700", "color:#43a047");
