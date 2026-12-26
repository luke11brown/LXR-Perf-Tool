import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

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
