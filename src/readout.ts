/** Shapes shared by the dynamic probe, the static scan and the diff. */

/** How a browser API was touched. */
export type AccessKind = "get" | "call";

/** One browser API the script touched, e.g. `Navigator.prototype.webdriver`. */
export interface ApiAccess {
  /** `get` for a property read, `call` for a method call. */
  kind: AccessKind;
  /** Times it was touched by the script under test. */
  count: number;
  /** First argument of the call, counted, for methods where it says what was asked (e.g. a WebGL parameter). */
  args?: Record<string, number>;
}

/** What one run of one script produced. */
export interface Readout {
  /** `dynamic` (executed in a browser) or `static` (read from the source). */
  method: "dynamic" | "static";
  /** SHA-256 of the script source, so two readouts can be tied to the exact bytes. */
  sha256: string;
  /** Size of the script in bytes. */
  bytes: number;
  /** Browser that ran it, for dynamic readouts. */
  browser?: string;
  /** ISO time of the run. */
  createdAt: string;
  /** Key = `Interface.prototype.member` or `window.member`. */
  apis: Record<string, ApiAccess>;
  /** Value returned by the `--call` expression, when one was given (dynamic only). */
  result?: unknown;
  /** Errors thrown in the page while the script ran (dynamic only). */
  pageErrors?: string[];
}
