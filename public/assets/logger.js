// ----------------------------------------------------------------
// logger.js — Logger service with buffered console output
// ----------------------------------------------------------------
// Singleton logger service with configurable log levels, console
// output, and session/user ID tagging. Supports warn/info/debug/error levels.
//
// Exports: loggerService, logger, loggerModule
// Imports: none
// Used by: helpers.js, unified-resource-manager.js, many services
// ----------------------------------------------------------------

var e = Object.defineProperty, t = (t, r, s) => ((t, r, s) => r in t ? e(t, r, {
    enumerable: !0,
    configurable: !0,
    writable: !0,
    value: s
}) : t[r] = s)(t, "symbol" != typeof r ? r + "" : r, s);

const loggerService = new class {
    constructor() {
        t(this, "config"), t(this, "buffer", []), t(this, "userId"), 
        t(this, "sessionId");
        this.config = {
            level: "info",
            // Console output is a development aid. Release webviews never set
            // window.__MM_DEV__ (only the vite dev server injects it), so the
            // shipped app does not pay for console formatting on the boot path.
            enableConsole: "undefined" != typeof window && window.__MM_DEV__ === !0,
            enableStructuredOutput: !0
        }, this.sessionId = this.generateSessionId();
    }
    setUserContext(e) {
        this.userId = e;
    }
    debug(e, t, r) {
        this.shouldLog("debug") && this.log("debug", e, t, r);
    }
    info(e, t, r) {
        this.shouldLog("info") && this.log("info", e, t, r);
    }
    warn(e, t, r) {
        this.shouldLog("warn") && this.log("warn", e, t, r);
    }
    error(e, t, r) {
        if (this.shouldLog("error")) {
            let s, a;
            t instanceof Error ? (s = t.stack, a = {
                name: t.name,
                message: t.message,
                stack: s
            }) : t && (a = t), this.log("error", e, a, r, s);
        }
    }
    action(e, t, r) {
        this.log("info", `User Action: ${e}`, t, r);
    }
    performance(e, t, r) {
        this.log("debug", `Performance: ${e}`, {
            value: t,
            unit: r
        }, "performance");
    }
    api(e, t, r, s, a) {
        const n = r >= 400 ? "error" : r >= 300 ? "warn" : "debug", o = `API ${e} ${t} - ${r}`;
        this.log(n, o, {
            method: e,
            url: t,
            status: r,
            duration: s,
            error: a instanceof Error ? a.message : void 0
        }, "api");
    }
    log(e, t, r, s, a) {
        if (!this.shouldLog(e)) return;
        const n = {
            timestamp: (new Date).toISOString(),
            level: e,
            message: t,
            context: s,
            userId: this.userId,
            sessionId: this.sessionId,
            data: r,
            stack: a
        };
        if (this.buffer.length >= 500) this.buffer.shift();
        this.buffer.push(n), this.config.enableConsole && this.outputToConsole(n);
    }
    shouldLog(e) {
        const t = [ "debug", "info", "warn", "error" ], r = t.indexOf(this.config.level);
        return t.indexOf(e) >= r;
    }
    outputToConsole(e) {
        const t = `${new Date(e.timestamp).toLocaleTimeString()} ${e.context ? `[${e.context}]` : ""}`, r = {
            debug: "color: #888",
            info: "color: #f90",
            warn: "color: #f70",
            error: "color: #f00; font-weight: bold"
        }, s = "debug" === e.level ? "debug" : "info" === e.level ? "info" : "warn" === e.level ? "warn" : "error";
        e.data ? console[s](`%c${t} ${e.message}`, r[e.level], e.data) : console[s](`%c${t} ${e.message}`, r[e.level]), 
        e.stack && console.error(e.stack);
    }
    flushBuffer() {
        this.buffer = [];
    }
    generateSessionId() {
        return `session_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    }
    updateConfig(e) {
        this.config = {
            ...this.config,
            ...e
        };
    }
    getConfig() {
        return {
            ...this.config
        };
    }
    reset() {
        this.buffer = [], this.sessionId = this.generateSessionId();
    }
    destroy() {
        this.buffer = [];
    }
}, logger = {
    debug: (e, t, r) => loggerService.debug(e, t, r),
    info: (e, t, r) => loggerService.info(e, t, r),
    warn: (e, t, r) => loggerService.warn(e, t, r),
    error: (e, t, r) => loggerService.error(e, t, r),
    action: (e, t, r) => loggerService.action(e, t, r),
    performance: (e, t, r) => loggerService.performance(e, t, r),
    api: (e, t, r, s, a) => loggerService.api(e, t, r, s, a),
    setUser: e => loggerService.setUserContext(e),
    config: e => loggerService.updateConfig(e)
}, loggerModule = Object.freeze(Object.defineProperty({
    __proto__: null,
    default: loggerService,
    logger: logger,
    loggerService: loggerService
}, Symbol.toStringTag, {
    value: "Module"
}));

export { loggerService, logger, loggerModule };
