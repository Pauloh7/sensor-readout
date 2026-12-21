/**
 * Code injected into every frame before any page script runs (Playwright `addInitScript`).
 *
 * It replaces the getters and methods of a list of browser interfaces with wrappers that
 * count each access, but only when the call stack contains the URL of the script under test,
 * so the harness and the page itself are not counted. Wrappers keep the original `name`,
 * `length` and `toString()` text and, like native members, have no `prototype`.
 *
 * Kept as a plain JavaScript string, not a TypeScript function: a compiled function can carry
 * helper calls from the bundler that do not exist inside the page.
 */

/** Interfaces whose prototype members are wrapped. Absent ones are skipped. */
export const INTERFACES = [
  "Navigator", "NavigatorUAData", "Screen", "ScreenOrientation", "Document", "Element", "HTMLElement",
  "HTMLCanvasElement", "CanvasRenderingContext2D", "OffscreenCanvas", "OffscreenCanvasRenderingContext2D",
  "WebGLRenderingContext", "WebGL2RenderingContext", "BaseAudioContext", "AudioContext", "OfflineAudioContext",
  "AudioBuffer", "AnalyserNode", "OscillatorNode", "DynamicsCompressorNode", "Permissions", "PermissionStatus",
  "MediaDevices", "Plugin", "PluginArray", "MimeType", "MimeTypeArray", "Performance", "PerformanceNavigationTiming",
  "BatteryManager", "NetworkInformation", "RTCPeerConnection", "Storage", "StorageManager", "Notification",
  "FontFaceSet", "Crypto", "SubtleCrypto", "History", "HTMLIFrameElement", "HTMLMediaElement", "SpeechSynthesis",
  "Keyboard", "Bluetooth", "USB", "HID", "Serial", "XRSystem", "WakeLock", "Clipboard", "ServiceWorkerContainer",
  "Geolocation", "Date", "Intl.DateTimeFormat", "Intl.NumberFormat",
];

/** Static members (on the constructor itself) that are wrapped. */
export const STATICS: Record<string, string[]> = {
  Object: ["getOwnPropertyNames", "getOwnPropertyDescriptor", "getOwnPropertyDescriptors", "keys", "getPrototypeOf"],
  Notification: ["permission", "requestPermission"],
};

/** Methods whose argument says what was asked (value = argument index), so it is counted too. */
export const ARG_METHODS: Record<string, number> = {
  "WebGLRenderingContext.prototype.getParameter": 0, "WebGL2RenderingContext.prototype.getParameter": 0,
  "WebGLRenderingContext.prototype.getExtension": 0, "WebGL2RenderingContext.prototype.getExtension": 0,
  "HTMLCanvasElement.prototype.getContext": 0, "OffscreenCanvas.prototype.getContext": 0,
  "Permissions.prototype.query": 0, "Element.prototype.getAttribute": 0, "Element.prototype.hasAttribute": 0,
  "Object.getOwnPropertyDescriptor": 1, "HTMLMediaElement.prototype.canPlayType": 0,
  "Document.prototype.createElement": 0, "NavigatorUAData.prototype.getHighEntropyValues": 0,
  "Storage.prototype.getItem": 0,
};

/** Arguments the page receives from `probe`. */
export interface InstrumentConfig {
  /** Absolute URL of the script under test; only accesses with it in the stack are counted. */
  sensorUrl: string;
  /** Random name of the global symbol (`Symbol.for`) holding the function that returns what was counted. */
  dumpName: string;
  interfaces: string[];
  statics: Record<string, string[]>;
  argMethods: Record<string, number>;
}

export const INSTRUMENT_SOURCE = String.raw`(function (cfg) {
  "use strict";
  var RApply = Reflect.apply, ownKeys = Reflect.ownKeys, getDesc = Object.getOwnPropertyDescriptor;
  var defProp = Object.defineProperty, ErrorCtor = Error, strIncludes = String.prototype.includes;
  var origToString = Function.prototype.toString, WM = WeakMap, wmGet = WM.prototype.get, wmSet = WM.prototype.set;
  var jsonStringify = JSON.stringify, jsonParse = JSON.parse, JSONObj = JSON;
  var native = new WM();
  var log = Object.create(null);
  var catalog = [];
  var busy = false;
  var isArray = Array.isArray, arraySlice = Array.prototype.slice, arrayJoin = Array.prototype.join;
  var argMethods = Object.create(null);
  for (var am in cfg.argMethods) argMethods[am] = cfg.argMethods[am];

  function fromSensor() {
    var prep = ErrorCtor.prepareStackTrace, limit = ErrorCtor.stackTraceLimit;
    ErrorCtor.prepareStackTrace = undefined;
    ErrorCtor.stackTraceLimit = 40;
    var stack = new ErrorCtor().stack;
    ErrorCtor.stackTraceLimit = limit;
    ErrorCtor.prepareStackTrace = prep;
    return typeof stack === "string" && RApply(strIncludes, stack, [cfg.sensorUrl]);
  }

  function argKey(a) {
    var t = typeof a;
    if (t === "string" || t === "number" || t === "boolean") return String(a);
    if (isArray(a)) return RApply(arrayJoin, RApply(arraySlice, a, [0, 20]), [","]);
    if (a && t === "object") {
      var d = getDesc(a, "name");
      if (d && typeof d.value === "string") return "name=" + d.value;
    }
    return null;
  }

  function record(key, kind, args) {
    if (busy) return;
    busy = true;
    try {
      if (!fromSensor()) return;
      var e = log[key];
      if (!e) { e = { kind: kind, count: 0 }; log[key] = e; }
      e.count++;
      if (args && key in argMethods) {
        var k = argKey(args[argMethods[key]]);
        if (k !== null) {
          if (!e.args) e.args = Object.create(null);
          e.args[k] = (e.args[k] || 0) + 1;
        }
      }
    } catch (err) {
      /* never let counting change what the script sees */
    } finally {
      busy = false;
    }
  }

  function look(fn, orig, name) {
    RApply(wmSet, native, [fn, orig]);
    defProp(fn, "name", { value: name, configurable: true });
    defProp(fn, "length", { value: orig.length, configurable: true });
  }

  function wrap(obj, prop, label) {
    if (typeof prop !== "string" || prop === "constructor") return;
    var d;
    try { d = getDesc(obj, prop); } catch (err) { return; }
    if (!d || !d.configurable) return;
    var key = label + "." + prop;
    if (d.get) {
      var g = d.get;
      var ng = ({ get() { record(key, "get"); return RApply(g, this, []); } }).get;
      look(ng, g, g.name);
      defProp(obj, prop, { get: ng, set: d.set, enumerable: d.enumerable, configurable: true });
      catalog.push([key, "get"]);
    } else if (typeof d.value === "function" && !("prototype" in d.value && /^[A-Z]/.test(prop))) {
      var f = d.value;
      var nf = ({ m() { record(key, "call", arguments); return RApply(f, this, arguments); } }).m;
      look(nf, f, f.name);
      defProp(obj, prop, { value: nf, writable: d.writable, enumerable: d.enumerable, configurable: true });
      catalog.push([key, "call"]);
    }
  }

  function resolve(path) {
    var parts = path.split("."), o = self;
    for (var j = 0; j < parts.length && o; j++) o = o[parts[j]];
    return o;
  }

  for (var a = 0; a < cfg.interfaces.length; a++) {
    var name = cfg.interfaces[a], C = resolve(name);
    if (!C || !C.prototype) continue;
    var keys = ownKeys(C.prototype);
    for (var b = 0; b < keys.length; b++) wrap(C.prototype, keys[b], name + ".prototype");
  }
  for (var s in cfg.statics) {
    var S = resolve(s);
    if (!S) continue;
    for (var c = 0; c < cfg.statics[s].length; c++) wrap(S, cfg.statics[s][c], s);
  }
  var wkeys = ownKeys(self);
  for (var w = 0; w < wkeys.length; w++) {
    var wd = getDesc(self, wkeys[w]);
    if (wd && wd.get && wd.configurable) wrap(self, wkeys[w], "window");
  }

  var ts = ({ toString() {
    record("Function.prototype.toString", "call");
    var o = typeof this === "function" ? RApply(wmGet, native, [this]) : undefined;
    return RApply(origToString, o || this, []);
  } }).toString;
  look(ts, origToString, "toString");
  defProp(Function.prototype, "toString", { value: ts, writable: true, enumerable: false, configurable: true });
  catalog.push(["Function.prototype.toString", "call"]);

  defProp(self, Symbol.for(cfg.dumpName), {
    value: function () { return RApply(jsonParse, JSONObj, [RApply(jsonStringify, JSONObj, [{ apis: log, catalog: catalog }])]); },
    enumerable: false, configurable: true,
  });
})`;
