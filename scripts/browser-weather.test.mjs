import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { stationIdsFromRunways } from "./update-weather.mjs";

const app = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
const now = "2026-07-01T00:15:00Z";
const metar = "METAR LGKV 302350Z 07003KT 9999 BKN070 08/04 Q1018";

function client(fetch) {
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return Date.parse(now); }
  }
  const scope = {
    window: { addEventListener() {}, location: { hostname: "localhost" } },
    Date: Clock, URLSearchParams, AbortController, fetch, setTimeout, clearTimeout,
  };
  vm.runInNewContext(app, scope);
  return scope;
}

test("METAR across the month boundary retains local conditions and report time", () => {
  const wx = client().readReport("metar", "LGKV", metar, "Snapshot", now);
  assert.equal(wx.observedAt.toISOString(), "2026-06-30T23:50:00.000Z");
  assert.equal(wx.qnh, 1018);
  assert.equal(wx.windDir, "070");
  assert.equal(wx.oat, 8);
});

test("stale, wrong-station, future, invalid and month-old observations are rejected", () => {
  const { readReport } = client();
  for (const token of ["302200Z", "010030Z", "310010Z", "312560Z"]) {
    assert.throws(() => readReport("metar", "LGKV", metar.replace("302350Z", token)));
  }
  assert.throws(() => readReport("metar", "LGKM", metar));
  assert.throws(() => readReport("metar", "LGKV", metar.replace("302350Z", "010010Z"), "Snapshot", "2026-06-01T00:12:00Z"));
});

test("TAF keeps multiline groups, rejects cancelled or expired forecasts", () => {
  const { readReport } = client();
  const taf = "TAF LGKV 302300Z 0100/0124 07012KT 9999 FEW012\nTEMPO 0102/0105 3000 RA";
  assert.equal(readReport("taf", "LGKV", taf).groups.length, 2);
  assert.throws(() => readReport("taf", "LGKV", taf.replace("0100/0124", "3018/3024")));
  assert.throws(() => readReport("taf", "LGKV", taf + " CNL"));
  assert.throws(() => readReport("metar", "LGKV", taf));
});

test("stale snapshot falls through to the newest valid direct response", async () => {
  const snapshot = { stations: { LGKV: { metar: { raw: metar.replace("302350", "301000"), fetchedAt: now } } } };
  const direct = [{ rawOb: metar.replace("LGKV", "LGKM") }, { rawOb: metar }, { rawOb: metar.replace("302350", "302330") }];
  const wx = client(async url => ({ ok: true, json: async () => url.includes("aviationweather.gov") ? direct : snapshot }));
  const report = await wx.requestWeather("metar", "LGKV");
  assert.equal(report.raw, metar);
  assert.equal(report.source, "AviationWeather");
});

test("one METAR fetch fills the selected phase for both local and shared stations", async () => {
  for (const arrival of [false, true]) {
    const wx = client();
    const fields = {};
    const status = { textContent: "", append(value) { this.textContent += value.textContent ?? value; } };
    const button = { id: arrival ? "fetchArrivalMetarBtn" : "fetchMetarBtn" };
    const paste = {};
    const panel = { querySelectorAll: () => [button], querySelector: () => paste };
    wx.document = {
      addEventListener() {},
      createElement: tag => { assert.equal(tag, "span"); return {}; },
      getElementById: id => fields[id] = { setCustomValidity() {} },
    };
    wx.window.setInterval = () => {};
    wx.weatherControls = target => ({
      arrival: target === "arrival", station: "LGKV", airport: arrival ? "LGKV" : "LGKM",
      panel: (target === "arrival") === arrival ? panel : { querySelectorAll: () => [], querySelector: () => ({}) },
      metar: status,
    });
    wx.calculateAll = () => {};
    let raw = metar.replace("07003KT", "07003G15KT");
    wx.requestWeather = async () => wx.readReport("metar", "LGKV", raw, "Snapshot", now);
    wx.initializeWeatherButtons();
    await button.onclick();
    const values = () => Object.fromEntries(Object.entries(fields).map(([id, el]) => [id, el.value]));
    const expected = arrival ? { arrQnh: 1018, arrOat: 8, arrWindDir: "070", arrWindSpd: 3 }
      : { qnh: 1018, oat: 8, windDir: "070", windSpd: 3 };
    assert.deepEqual(values(), expected);
    assert.match(status.textContent, /METAR LGKV/);
    assert.match(status.textContent, /Filled/);
    raw = "LGKV 302350Z 9999 M01/M08 Q1020 TEMPO 15012KT";
    await button.onclick();
    assert.match(status.textContent, /Incomplete/);
    assert.deepEqual(values(), expected);

    raw = "LGKV 302350Z 00000KT CAVOK 00/M01 Q1013";
    await button.onclick();
    assert.deepEqual(values(), arrival
      ? { arrQnh: 1013, arrOat: 0, arrWindDir: "000", arrWindSpd: 0 }
      : { qnh: 1013, oat: 0, windDir: "000", windSpd: 0 });
  }
});

test("browser station selection matches the weather updater for each JSON runway", () => {
  const wx = client();
  const runways = JSON.parse(readFileSync(new URL("../data/runways.json", import.meta.url)));
  for (const runway of [...runways, { id: "TEST_06", metarStation: " abcd " }]) {
    assert.equal(wx.getMetarStationFromRunway(runway), stationIdsFromRunways([runway])[0], runway.id);
  }
});

test("a shared weather station still runs METAR and TAF minima checks, with attribution", () => {
  const wx = client();
  const elements = {};
  wx.document = {
    querySelector: () => null,
    getElementById: id => elements[id] ??= {
      textContent: "",
      set innerHTML(html) { this.textContent = html.replace(/<[^>]*>/g, ""); },
    },
  };
  wx.minima = JSON.parse(readFileSync(new URL("../data/weather-minima.json", import.meta.url)));
  vm.runInContext("WEATHER_MINIMA = minima", wx);
  const observation = { ...wx.readReport("metar", "LGKV", metar), airport: "LGKM" };
  const forecast = { ...wx.readReport("taf", "LGKV", "TAF LGKV 302300Z 0100/0124 07003KT 9999 FEW020 TEMPO 0102/0105 2000 BKN005"), airport: "LGKM" };
  for (const phase of ["departure", "arrival"]) {
    const check = wx.assessWeatherMinima({ phase, metar: observation, windSpd: 3, crosswind: 2 });
    assert.ok(check.assessed && check.ok);
    assert.match(check.text, /Based on LGKV weather\. Verify conditions at LGKM\./);
    assert.match(check.text, /XWC/);
    const taf = wx.assessTafAdvisory({ phase, taf: forecast, runwayHeading: 137 });
    assert.ok(taf.assessed && !taf.ok);
    assert.match(taf.text, /Based on LGKV weather.*CHECK/);
    assert.match(taf.text, /TEMPO/);
  }
  const stale = { ...observation, observedAt: new Date(0) };
  assert.equal(wx.assessWeatherMinima({ phase: "departure", metar: stale }).assessed, false);
});
