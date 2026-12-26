// Elixir Full Glass Cockpit, 0001493 Ed.01 Rev.04. Geometry is measured
// in each figure's own coordinate system. Paper sizes are PDF points.
// The left panel's lines run from ISA-20 to ISA+30 (some end sooner).
const DISTANCE_CHARTS = {
  takeoff_run: {
    title: "Takeoff run", page: "5-4", size: [1384, 845], paper: [424.33, 259.05],
    oat: [39.5, 686.5, 22.5, 775.5], wind: [755.5, 1288.5, 22.5, 771.5],
    axis: [200, 500, 20, 5], guides: [250, 292, 339, 398],
    lines: [[210, 309], [244, 362], [283, 422], [331, 497]],
  },
  takeoff_distance: {
    title: "Takeoff distance · 50 ft", page: "5-5", size: [1252, 741], paper: [437.65, 258.98],
    oat: [31.5, 672.5, 17.5, 677.5], wind: [730.5, 1177.5, 16.5, 673.5],
    axis: [350, 890, 20, 5], guides: [445, 522, 608, 716],
    lines: [[372, 545, 28], [437, 641, 28], [508, 758], [596, 884, 28]],
  },
  landing_run: {
    title: "Landing run", page: "5-10", size: [953, 624], paper: [439.41, 287.75],
    oat: [20, 504.5, 11.5, 571.5], wind: [552.5, 896.5, 12.5, 574.5],
    axis: [180, 300, 10, 2], guides: [210, 230, 250, 270, 290, 310],
    lines: [[209, 249], [223, 263], [235, 280], [249, 299]],
  },
  landing_distance: {
    title: "Landing distance · 50 ft", page: "5-11", size: [953, 588], paper: [439.57, 271.45],
    oat: [18.5, 508.5, 10.5, 539.5], wind: [553.5, 896.5, 12.5, 541.5],
    axis: [500, 660, 10, 2], guides: [560, 580, 600, 620, 640, 660],
    lines: [[559, 599], [573, 613], [585, 630], [599, 649]],
  },
};

function isaAt(pa) {
  return 15 - 2 * pa / 1000;
}

function displayPressureAltitude(pa) {
  // Preserve the sign and boundary crossing even for a fractional foot.
  if (pa < 0) return Math.min(-0.1, round(pa, 1));
  if (pa > 6000) return Math.max(6000.1, round(pa, 1));
  return Math.round(pa);
}

function chartLine(key, index) {
  const [cold, hot, end = 30] = DISTANCE_CHARTS[key].lines[index];
  const table = key.startsWith("takeoff") ? TO_TABLE : LDG_TABLE;
  const row = table[ALT_GRID_TOLD[index]];
  const offset = key.endsWith("run") ? 0 : 1;
  // Preserve the more precise tabulated values wherever they exist.
  return [[-20, cold], ...TEMP_DEV_GRID.map((dev, i) => [dev, row[2 * i + offset]]), [end, hot]];
}

function paperBase(key, pa, dev) {
  if (pa < 0 || pa > 6000 || dev < -20) return null;
  // On paper the vertical trace intersects the bounding altitude lines
  // at constant OAT. In the numeric tables interpolation holds ISA deviation.
  const oat = isaAt(pa) + dev;
  const rows = ALT_GRID_TOLD.map((alt, i) => {
    const line = chartLine(key, i);
    const column = oat - isaAt(alt);
    return [alt, column >= line[0][0] && column <= line.at(-1)[0] ? interpPoints(column, line) : null];
  });
  const upper = rows.findIndex(([alt]) => alt >= pa);
  if (pa === rows[upper][0]) return rows[upper][1];
  if (rows[upper][1] === null || rows[upper - 1][1] === null) return null;
  return interpPoints(pa, rows);
}

function traceData(key, inputs, mode) {
  const paper = mode !== "app";
  const { pa, dev, component, base } = inputs;
  const chart = DISTANCE_CHARTS[key];
  const [min, max] = chart.axis;
  const wind = mode === "paper" ? component : accountableWindComponent(component);
  const knots = Math.abs(wind);
  const curve = WIND_FACTORS[key][wind < 0 ? "tail" : "head"];
  const oat = isaAt(pa) + (paper ? dev : Math.max(0, dev));
  const start = paper ? paperBase(key, pa, dev) : base[key.endsWith("run") ? "run" : "dist"];
  if (pa < 0 || pa > 6000) {
    return { error: `PA ${displayPressureAltitude(pa)} ft is ${pa < 0 ? "below 0 ft" : "above 6,000 ft"}. Check elevation and QNH. The AFM has no distance data at this altitude.` };
  }
  if (dev < -20 || (!paper && dev > 20)) {
    return { error: "Temperature outside the app range of ISA −20°C to ISA +20°C." };
  }
  if (start === null) return { error: "OAT outside the printed altitude lines." };
  if (start < min || start > max) {
    return { error: `${chart.title} starts outside the ${min}–${max} m scale.` };
  }

  // Follow only the part of the polyline inside both printed axes. A
  // crossing is a drawing endpoint, never a corrected distance.
  const limit = mode === "paper" ? curve.at(-1)[0]
    : Math.min(curve.at(-1)[0], wind < 0 ? WIND_FACTOR_LIMIT_TAIL : WIND_FACTOR_LIMIT_HEAD);
  const end = Math.min(knots, limit);
  const path = [[0, start]];
  const trace = { start, wind, oat, path };
  for (const [k] of curve.slice(1)) {
    if (end === 0) break;
    const step = Math.min(end, k);
    const distance = start * interpPoints(step, curve);
    if (distance < min || distance > max) {
      const edge = distance < min ? min : max;
      const [previousK, previousM] = path.at(-1);
      const crossing = lerp(edge, previousM, distance, previousK, step);
      if (crossing > previousK) path.push([crossing, edge]);
      return { ...trace, stoppedAt: distance < min ? "minimum" : "maximum",
        error: `${chart.title} reaches the ${edge} m chart ${distance < min ? "minimum" : "maximum"} at ≈${crossing.toFixed(1)} kt ${wind < 0 ? "tailwind" : "headwind"}.` };
    }
    path.push([step, distance]);
    if (step === end) break;
  }
  if (knots > limit) {
    return { ...trace, stoppedAt: "wind", error: `${chart.title} wind correction ends at ${limit} kt ${wind < 0 ? "tailwind" : "headwind"}.` };
  }
  return { ...trace, result: path.at(-1)[1] };
}

function chartSvg(key, trace) {
  const chart = DISTANCE_CHARTS[key];
  const [width, height] = chart.size;
  const [min, max, major, minor] = chart.axis;
  const [left, end, top, bottom] = chart.oat;
  const [zero, right, high, low] = chart.wind;
  const x = t => lerp(t, -20, 50, left, end);
  const w = k => lerp(k, 0, 14, zero, right);
  const y = m => lerp(m, min, max, low, high);
  const tempY = m => lerp(m, min, max, bottom, top);
  const font = width / 77;
  const ink = "#263747";
  const red = "#c01731";
  const clip = "wind-" + key;
  const tags = [`<svg viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg" role="img" preserveAspectRatio="none"
    aria-label="${chart.title} · AFM ${chart.page}" font-family="Arial,sans-serif" font-size="${font}" fill="${ink}">
    <defs><clipPath id="${clip}"><rect x="${zero}" y="${high}" width="${right-zero}" height="${low-high}"/></clipPath></defs>`];
  function line(points, color = ink, thickness = 1, dashed = false) {
    const dash = dashed ? `stroke-dasharray="${font * 0.53} ${font * 0.32}"` : "";
    tags.push(`<polyline points="${points.map(pair => pair.join(",")).join(" ")}" stroke="${color}" stroke-width="${thickness}" ${dash} fill="none"/>`);
  }
  function text(a, b, label, angle = 0, anchor = "middle") {
    tags.push(`<text text-anchor="${anchor}" transform="translate(${a} ${b}) rotate(${angle})">${label}</text>`);
  }
  function grid(a, b, accent) {
    line([a, b], accent ? "#bec7cd" : "#e1e6e9", accent ? 1 : 0.75);
  }
  for (let t = -20; t <= 50; t++) {
    grid([x(t), top], [x(t), bottom], t % 5 === 0);
    if (t % 5 === 0) text(x(t), bottom + font * 1.35, t);
  }
  for (let k = 0; k <= 14; k += key === "landing_distance" ? 0.25 : 0.5) {
    grid([w(k), high], [w(k), low], k % 2 === 0);
    if (k % 2 === 0) text(w(k), low + font * 1.35, k);
  }
  for (let m = min; m <= max; m += minor) {
    const bold = (m - min) % major === 0;
    grid([left, tempY(m)], [end, tempY(m)], bold);
    grid([zero, y(m)], [right, y(m)], bold);
    if (bold) text(right + font * 0.55, y(m) + font * 0.32, m, 0, "start");
  }
  text(x(15), bottom + font * 2.85, "OAT (°C)");
  text(w(7), low + font * 2.85, "WIND (kt)");
  text(width - font * 0.5, (high + low) / 2, key.endsWith("run") ? "RUN (m)" : "DISTANCE (m)", -90);
  const isaLine = [];
  ALT_GRID_TOLD.forEach((alt, i) => {
    const isa = isaAt(alt);
    const points = chartLine(key, i).map(([dev, m]) => [x(isa + dev), tempY(m)]);
    line(points, ink, font * 0.14);
    isaLine.push(points[1]);
    const [[a, b], [c, d]] = points.slice(2);
    text((a + c) / 2, (b + d) / 2 - font * 0.7, alt ? alt + " ft" : "Sea level", Math.atan2(d-b,c-a)*180/Math.PI);
  });
  line(isaLine, ink, font * 0.14);
  text(isaLine[2][0] + font, isaLine[2][1] + font * 1.35, "ISA", 69);
  tags.push(`<g clip-path="url(#${clip})">`);
  for (const side of ["head", "tail"]) {
    for (const anchor of chart.guides) {
      line(WIND_FACTORS[key][side].map(([k, f]) => [w(k), y(anchor*f)]), "#63707b", font * 0.12, side === "tail");
    }
  }
  tags.push("</g>");
  if (trace.path) {
    const entry = [x(trace.oat), tempY(trace.start)];
    const via = trace.path.map(([k, m]) => [w(k), y(m)]);
    const exit = via.at(-1);
    const points = [[entry[0], bottom], entry, ...via];
    const dots = [entry, via[0]];
    if (trace.error) {
      // A cross marks a partial trace. No result line to the metre axis.
      const [a, b] = exit;
      const r = font * 0.35;
      line([[a-r, b-r], [a+r, b+r]], red, font * 0.2);
      line([[a-r, b+r], [a+r, b-r]], red, font * 0.2);
    } else {
      points.push([right, exit[1]]);
      line([[exit[0], low], exit], red, font * 0.16, true);
      dots.push(exit, [right, exit[1]]);
    }
    line(points, red, font * 0.19, true);
    for (const [a, b] of dots) {
      tags.push(`<circle cx="${a}" cy="${b}" r="${font * 0.25}" fill="${red}"/>`);
    }
  }
  return tags.join("") + "</svg>";
}

function showTraceViewer(inputs) {
  const dialog = document.getElementById("traceViewer");
  const sheets = document.getElementById("traceSheets");
  const mode = document.getElementById("traceMode");
  const zoom = document.getElementById("traceZoom");
  const phase = inputs.arrival ? "landing" : "takeoff";
  function refresh() {
    const full = mode.value === "paper";
    const wind = full ? inputs.component : accountableWindComponent(inputs.component);
    const basis = full ? "Full component" : "OM-C component";
    const windText = Math.abs(wind).toFixed(1) + " kt " + (wind < 0 ? "tailwind" : "headwind");
    const altitude = inputs.actualPa < 0
      ? `${displayPressureAltitude(inputs.actualPa)} ft PA · 0 ft reference only` : `${displayPressureAltitude(inputs.pa)} ft PA`;
    const label = `${escHtml(inputs.label)} · ${altitude} · OAT ${round(isaAt(inputs.pa) + inputs.dev, 1)}°C · ${basis} ${windText}`;
    const note = full ? "AFM paper trace. Full wind component, before OM-C factors."
      : mode.value === "school" ? "Actual OAT. Before OM-C runway factors."
      : inputs.dev < 0 ? "Below ISA. App trace starts at ISA, with no cold credit." : "Before OM-C runway factors.";
    sheets.innerHTML = ["run", "distance"].map(metric => {
      const key = phase + "_" + metric;
      const chart = DISTANCE_CHARTS[key];
      const trace = traceData(key, inputs, mode.value);
      const result = trace.error ? trace.error + (trace.stoppedAt ? " × Partial trace · No chart reading." : " Verify with the AFM.")
        : `Start at ${round(trace.oat, 1)}°C → ${trace.start.toFixed(1)} m no wind → ${Math.abs(trace.wind).toFixed(1)} kt → ≈ ${trace.result.toFixed(1)} m`;
      const example = key === "takeoff_distance" ? "AFM 5-5 example at 2,000 ft, 15°C, 2 kt headwind: 520 m printed vs ≈514 m digitised. Verify independently." : "";
      return `<section class="trace-sheet" style="--width:${chart.paper[0]}pt;--height:${chart.paper[1]}pt">
        <h3>${chart.title} · AFM ${chart.page}</h3><p>${label}</p>
        <p><strong>${result}</strong></p>
        <div class="trace-scroll">${chartSvg(key, trace)}</div>
        <p>Solid headwind · Dashed tailwind · ${note} ${inputs.noWind ? "Runway check uses the no-wind table." : ""} ${inputs.vrb ? "VRB assumed full tailwind." : ""}</p>
        ${example ? `<p class="trace-example">${example}</p>` : ""}
      </section>`;
    }).join("");
  }
  mode.value = "paper";
  mode.onchange = refresh;
  sheets.classList.remove("zoomed");
  zoom.setAttribute("aria-pressed", "false");
  zoom.textContent = "Zoom";
  zoom.onclick = () => {
    const large = sheets.classList.toggle("zoomed");
    zoom.setAttribute("aria-pressed", String(large));
    zoom.textContent = large ? "Fit" : "Zoom";
  };
  document.getElementById("traceClose").onclick = () => dialog.close();
  document.getElementById("tracePrint").onclick = () => {
    const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Elixir · ${phase} traces</title>
      <style>
        @page { size:A4 portrait; margin:9mm; }
        body { margin:0; color:#162534; font:9pt Arial,sans-serif; }
        h3,p { margin:2pt 0; } strong { color:#a11f36; }
        section { break-inside:avoid; margin:0 auto 6mm; width:175mm; }
        svg { width:var(--width); height:var(--height); display:block; margin:1mm auto; }
        footer { text-align:center; font-size:8pt; }
        footer svg { width:50mm; height:2mm; }
        button { padding:12px; margin:10px; }
        @media print { button { display:none; } }
      </style>
      <button onclick="window.print()">Print / Save PDF · A4 at 100%</button>
      ${sheets.innerHTML}
      <footer>Elixir 630 kg · Hard, level runway · Ed.01 Rev.04 · Approximate redraw, verify against AFM<svg viewBox="0 0 50 2"><path stroke="black" stroke-width=".25" d="M0 1H50M0 0v2M50 0v2"/></svg>50 mm print check</footer></html>`;
    if (!writeReportWindow(window.open("", "_blank"), html)) openReportBlobFallback(html);
  };
  refresh();
  dialog.showModal();
  dialog.scrollTop = 0;
}
