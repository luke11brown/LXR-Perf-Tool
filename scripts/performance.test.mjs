import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const data = JSON.parse(read("../data/performance.json"));
const app = vm.createContext({
  window: { addEventListener() {}, location: { href: "https://example.org" } }, URL,
  fetch: async () => ({ ok: true, json: async () => data }),
});
vm.runInContext(read("../js/charts.js"), app);
vm.runInContext(read("../js/app.js"), app);
await app.loadPerformanceData();

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, actual + " vs " + expected);

test("Rev.04 §1.4.2 ISA lapse and §5.3 / §5.7.1 no-wind metre entries", () => {
  const rows = {
    takeoff: [[250,445,270,480,290,517], [292,522,315,564,339,607],
              [339,608,366,657,394,708], [398,716,430,774,464,836]],
    landing: [[225,575,233,583,241,591], [239,589,247,597,255,605],
              [253,603,262,612,271,621], [269,619,279,629,289,639]],
  };
  for (const [phase, table] of Object.entries(rows)) {
    table.forEach((row, i) => {
      const pa = 2000 * i;
      close(app.isaAt(pa), 15 - 4 * i);
      for (const dev of [0, 10, 20]) {
        const base = app.interpTOLD(pa, dev, data[phase + "Table"]);
        close(base.run, row[dev / 5]);
        close(base.dist, row[dev / 5 + 1]);
        close(app.paperBase(phase + "_run", pa, dev), base.run);
        close(app.paperBase(phase + "_distance", pa, dev), base.dist);
      }
    });
  }
});

test("bilinear midpoint interpolates four bounding values at constant ISA deviation", () => {
  const to = app.interpTOLD(1000, 5, data.takeoffTable);
  close(to.run, (250 + 270 + 292 + 315) / 4);
  close(to.dist, (445 + 480 + 522 + 564) / 4);
  const ldg = app.interpTOLD(5000, 15, data.landingTable);
  close(ldg.run, (262 + 271 + 279 + 289) / 4);
  close(ldg.dist, (612 + 621 + 629 + 639) / 4);
});

test("AFM worked traces, direct chart wind, known graphical vs table differences", () => {
  // Each example specifies the component entering the right panel.
  for (const [key, oat, wind, printed, model, difference] of [
    ["takeoff_run", 15, 4, 270, 267.4656, -2.5],
    ["takeoff_distance", 15, 2, 520, 514.0152, -6.0],
    ["landing_run", 25, 4, 220, 219.37536, -0.6],
    ["landing_distance", 25, 4, 545, 544.9816, 0],
  ]) {
    const dev = oat - app.isaAt(2000);
    const base = app.interpTOLD(2000, dev, key.startsWith("takeoff") ? data.takeoffTable : data.landingTable);
    const inputs = { pa: 2000, dev, component: wind, base };
    const trace = app.traceData(key, inputs, "paper");
    close(trace.result, model);
    close(trace.start * app.windCorrectionFactor(key, wind), model);
    close(app.traceData(key, { ...inputs, component: 2 * wind }, "app").result, model);
    close(Number((trace.result - printed).toFixed(1)), difference);
  }
});

test("LGKM 13 at 1019 hPa and 8°C keeps actual temperature distinct from ISA floor", () => {
  const pa = 199 + (1013.25 - 1019) * 30;
  const dev = 8 - app.isaAt(pa);
  close(pa, 26.5);
  close(dev, -6.947);
  const inputs = { pa, dev, component: -2, base: app.interpTOLD(pa, dev, data.takeoffTable) };
  const table = app.traceData("takeoff_run", inputs, "app");
  const chart = app.traceData("takeoff_run", inputs, "school");
  close(table.oat, 14.947);
  close(chart.oat, 8);
  close(table.wind, -3);
  close(chart.wind, -3);
  close(app.traceData("takeoff_run", inputs, "paper").wind, -2);
  assert.ok(chart.start < table.start);
  close(table.start, 250 + 42 * pa / 2000);
  close(table.result, table.start * 1.108);
});

test("no final result outside the available PA, temperature, wind or distance axes", () => {
  const inputs = { pa: 0, dev: 0, component: 0, base: { run: 225, dist: 575 } };
  for (const changes of [{pa: -1}, {pa: 6001}, {dev: 21}, {dev: -21}, {component: 30}, {component: -5}, {component: 14}]) {
    const trace = app.traceData("landing_distance", { ...inputs, ...changes }, "app");
    assert.ok(trace.error);
    assert.equal(trace.result, undefined);
  }
});

test("LGAL 07 at 04018G28KT and Q1022 keeps the table check when the trace runs off scale", () => {
  const air = app.performanceAtmosphere(10, 1022, 8);
  const { headwind } = app.computeWindComponentsForHeading("040", 18, 73);
  close(headwind, 15.096070223017634);
  const landing = app.distanceBasis("landing", air, headwind, app.interpTOLD(air.pa, air.dev, data.landingTable));
  assert.equal(landing.noWind, true);
  assert.equal(landing.errors.length, 0);
  assert.match(landing.reference, /0 ft reference .*No-wind reference/);
  close(landing.credit, 0);
  close(landing.inputs.base.run * app.windCorrectionFactor("landing_run", landing.credit), 225);
  close(landing.inputs.base.dist * app.windCorrectionFactor("landing_distance", landing.credit), 575);
  for (const mode of ["paper", "school", "app"]) {
    for (const [key, floor] of [["landing_run", 180], ["landing_distance", 500]]) {
      const trace = app.traceData(key, landing.inputs, mode);
      assert.equal(trace.stoppedAt, "minimum");
      assert.equal(trace.result, undefined);
      const [k, m] = trace.path.at(-1);
      close(m, floor);
      close(trace.start * app.windCorrectionFactor(key, k), floor);
      assert.ok(k < trace.wind && trace.path.every(([x, y]) => x <= k && y >= floor));
      const svg = app.chartSvg(key, trace);
      assert.doesNotMatch(svg, /NaN|undefined/);
      assert.equal(svg.match(/<circle /g).length, 2);
    }
  }
  const takeoff = app.distanceBasis("takeoff", air, headwind, app.interpTOLD(air.pa, air.dev, data.takeoffTable));
  assert.equal(takeoff.noWind, false);
  close(takeoff.credit, headwind / 2);
  assert.equal(app.traceData("takeoff_run", takeoff.inputs, "paper").stoppedAt, "minimum");
  close(app.traceData("takeoff_run", takeoff.inputs, "app").result, 200.60360161997517);
});

test("partial traces preserve upper limits, wind limits and invalid inputs without dropping tailwind", () => {
  const air = app.performanceAtmosphere(0, 1013.25, 15);
  const base = { run: 225, dist: 575 };
  const tail = app.distanceBasis("landing", air, -5, base);
  assert.ok(tail.errors.length > 0);
  assert.equal(tail.noWind, false);
  close(tail.credit, -7.5);
  const upper = app.traceData("landing_distance", tail.inputs, "app");
  assert.equal(upper.stoppedAt, "maximum");
  close(upper.path.at(-1)[1], 660);
  assert.equal(upper.result, undefined);
  const wind = app.traceData("takeoff_run", { pa: 6000, dev: 0, component: 18 }, "paper");
  assert.equal(wind.stoppedAt, "wind");
  close(wind.path.at(-1)[0], 14);
  assert.equal(wind.result, undefined);
  for (const change of [{pa: 6001}, {dev: -21}, {dev: 21}]) {
    const invalid = app.distanceBasis("landing", { ...air, ...change }, 20, base);
    assert.equal(invalid.noWind, false);
    assert.ok(invalid.errors.length);
    assert.equal(app.traceData("landing_run", invalid.inputs, "app").path, undefined);
  }
});

test("a trace ending exactly on the scale remains valid and zero wind has one point", () => {
  const inputs = { pa: 0, dev: 0, component: 10, base: {run: 180 / 0.846} };
  const edge = app.traceData("landing_run", inputs, "app");
  close(edge.result, 180);
  assert.equal(edge.error, undefined);
  const calm = app.traceData("landing_run", { ...inputs, component: 0 }, "app");
  assert.equal(calm.path.length, 1);
  close(calm.result, inputs.base.run);
});

test("taxiway positions reflect both runway directions and the landing threshold", async () => {
  const runways = JSON.parse(read("../data/runways.json"));
  app.fetch = async () => ({ ok: true, json: async () => runways });
  await app.loadRunwayPresets();
  const points = (id, offset = 0) => {
    const runway = runways.find(item => item.id === id);
    return Array.from(app.runwayTaxiways(runway, runway.tora, offset, true), p => [p.name, p.distance]);
  };
  assert.deepEqual(points("LGKM_13"), [["C", 430], ["B", 845]]);
  assert.deepEqual(points("LGKM_31"), [["B", 485], ["C", 900]]);
  assert.deepEqual(points("LGTS_16"), [["A2", 445], ["A5", 1738]]);
  assert.deepEqual(points("LGTS_34"), [["A5", 686], ["A2", 1979]]);
  assert.deepEqual(points("LGKM_13", 500), [["B", 345]]);
  assert.deepEqual(points("LGKV_05"), []);
});

test("the graphic keeps the full runway and shows a wet shortfall independently", () => {
  const diagram = app.runwayDiagram(null, {
    arrival: true, length: 850, start: 0, threshold: 0, roll: 215, distance: 560,
    rows: [["Dry", 560, 800], ["Wet", 560, 920]],
  }, 800, 850);
  assert.match(diagram, /850 m/);
  assert.match(diagram, /AFM 50 ft · Dry &amp; wet/);
  assert.doesNotMatch(diagram, /distance-row|>AFM LD</);
  assert.match(diagram, /var\(--dry\).*aria-current="true"><span>Dry/);
  assert.match(diagram, /var\(--wet\).*<span>Wet/);
  assert.match(diagram, /class="current">\+50 m/);
  assert.match(diagram, /over">−70 m/);
  assert.match(diagram, /920 m<\/b> ×/);
  assert.doesNotMatch(diagram, /NaN|undefined/);
  assert.equal(diagram.match(/class="pin factored/g).length, 2);
  assert.match(diagram, /class="pin roll"[^>]+215 m/);
  assert.match(diagram, /class="pin primary"[^>]+560 m/);
  assert.equal(diagram.match(/class="pin primary"/g).length, 1);
});

test("wet landing keeps the shared LD and uses the wet check from the displaced threshold", () => {
  const diagram = app.runwayDiagram(null, {
    arrival: true, length: 1000, start: 150, threshold: 150, roll: 215, distance: 560,
    rows: [["Dry", 560, 800], ["Wet", 560, 920]],
  }, 920, 850);
  assert.match(diagram, /Displaced threshold · 150 m/);
  assert.match(diagram, /class="pin primary" style="left:66\.35/);
  assert.match(diagram, /pin factored active-limit" style="left:100%/);
  assert.match(diagram, /aria-current="true"><span>Wet/);
  assert.match(diagram, /class="current over">−70 m/);
  assert.match(diagram, /data-ratio="100" data-afm-ratio="65\.88/);
});

test("different landing surface factors retain both distances with the selected LD on the runway", () => {
  const diagram = app.runwayDiagram(null, {
    arrival: true, length: 1500, start: 0, threshold: 0, roll: 360, distance: 710,
    rows: [["Dry", 620, 620 / 0.7], ["Wet", 710, 710 * 1.15 / 0.7]],
  }, 710 * 1.15 / 0.7, 1500);
  assert.match(diagram, /AFM 50 ft · Wet/);
  assert.match(diagram, /class="pin primary"[^>]+710 m/);
  assert.match(diagram, />AFM LD<.*620 m.*710 m/);
  assert.match(diagram, /class="current">\+333 m/);
});

test("OM-C C-5 standard takeoff places 1.25 × TODR on TORR at the intersection start", () => {
  const { checks, rows } = app.takeoffRequirements(200, 400, 800, 800, 800);
  assert.deepEqual(Array.from(checks[0]), ["TORA", 800, 500]);
  assert.equal(checks.length, 1);
  assert.deepEqual(Array.from(rows[0]), ["TORR", 200, 500]);
  assert.deepEqual(Array.from(rows[1]), ["TODR", 400, null]);
  const diagram = app.runwayDiagram(null, {
    length: 1000, start: 200, threshold: 0, roll: 200, distance: 400, rows,
  }, 500, 800);
  assert.match(diagram, /class="used" style="left:20%;width:40%"/);
  assert.match(diagram, /class="pin roll" style="left:40%"/);
  assert.match(diagram, /class="pin primary" style="left:60%"/);
  assert.match(diagram, /class="pin factored active-limit" style="left:70%/);
  assert.match(diagram, /data-ratio="62.5" data-afm-ratio="50"/);
});

test("OM-C C-5 uses the AFM 50 ft distance for every stopway and clearway check", () => {
  for (const roll of [200, 320]) {
    // AFM TODR 400 m. ASDA 500 m would pass a check based on roll alone.
    const { checks, rows } = app.takeoffRequirements(roll, 400, 500, 600, 500);
    assert.equal(checks.length, 3);
    assert.deepEqual(Array.from(checks, check => check[0]), ["TORA", "TODA", "ASDA"]);
    [400, 460, 520].forEach((expected, i) => {
      close(checks[i][2], expected);
      close(rows[i][2], expected);
    });
    assert.deepEqual(Array.from(checks, ([, limit, req]) => limit >= req), [true, true, false]);
    const stopway = app.takeoffRequirements(roll, 400, 390, 390, 520);
    assert.deepEqual(Array.from(stopway.checks, ([, limit, req]) => limit >= req), [false, false, true]);
  }
});

test("LGKM 13 at QNH 1022 retains negative PA and uses a separate sea-level reference", () => {
  const air = app.performanceAtmosphere(199, 1022, 10);
  close(air.actualPa, -63.5);
  close(air.actualDev, -5.127);
  close(air.pa, 0);
  close(air.dev, -5);
  for (const phase of ["takeoff", "landing"]) {
    const base = app.interpTOLD(air.pa, air.dev, data[phase + "Table"]);
    const inputs = { ...air, component: -3, base };
    for (const metric of ["run", "distance"]) {
      const key = phase + "_" + metric;
      const table = app.traceData(key, inputs, "app");
      close(table.oat, 15);
      close(table.wind, -4.5);
      close(table.start, data[phase + "Table"][0][metric === "run" ? 0 : 1]);
      for (const mode of ["paper", "school"]) {
        const trace = app.traceData(key, inputs, mode);
        close(trace.oat, 10);
        close(trace.wind, mode === "paper" ? -3 : -4.5);
        close(trace.start, app.paperBase(key, 0, -5));
        assert.ok(Number.isFinite(trace.result));
      }
    }
  }
});

test("0 ft reference keeps OAT fixed on warm days and respects temperature bounds", () => {
  const air = app.performanceAtmosphere(10, 1022, 20);
  close(air.actualPa, -252.5);
  close(air.dev, 5);
  const base = app.interpTOLD(air.pa, air.dev, data.takeoffTable);
  close(base.run, 260);
  close(base.dist, 462.5);
  close(app.interpRoc(air.pa, air.dev), 1015);
  const hot = app.performanceAtmosphere(10, 1022, 35.1);
  assert.match(app.traceData("takeoff_run", { ...hot, component: 0, base }, "app").error, /Temperature/);
});

test("published PA bounds remain inclusive and upper limits cannot become references", () => {
  for (const elevation of [0, 2000, 6000, 6001]) {
    const air = app.performanceAtmosphere(elevation, 1013.25, 15);
    close(air.actualPa, elevation);
    close(air.pa, elevation);
    close(air.actualDev, air.dev);
    const base = app.interpTOLD(air.pa, air.dev, data.takeoffTable);
    for (const mode of ["app", "school", "paper"]) {
      const trace = app.traceData("takeoff_run", { ...air, component: 0, base }, mode);
      if (elevation > 6000) assert.match(trace.error, /6001 ft is above 6,000 ft/);
      else assert.ok(Number.isFinite(trace.result));
    }
  }
});
