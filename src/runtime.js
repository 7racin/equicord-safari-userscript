// SPDX-License-Identifier: GPL-3.0-or-later

(function installEquicordSafariLoader() {
    "use strict";

    var channel = "equicord-safari-" + Math.random().toString(36).slice(2);
    var activeRequests = new Map();
    var markerId = "equicord-safari-nonce-loader";

    function log() {
        console.log.apply(console, ["[Equicord Safari]"].concat([].slice.call(arguments)));
    }

    function getGMRequest() {
        if (typeof GM_xmlhttpRequest === "function") return GM_xmlhttpRequest;
        if (typeof GM !== "undefined" && typeof GM.xmlHttpRequest === "function") {
            return GM.xmlHttpRequest.bind(GM);
        }
        return null;
    }

    function postToPage(message) {
        window.postMessage({
            channel: channel,
            source: "equicord-safari-content",
            message: message
        }, "*");
    }

    function responsePayload(response) {
        response = response || {};
        return {
            readyState: response.readyState || 4,
            response: response.response,
            responseText: response.responseText,
            responseHeaders: response.responseHeaders || "",
            status: response.status || 0,
            statusText: response.statusText || "",
            finalUrl: response.finalUrl || ""
        };
    }

    function installRequestBridge() {
        var request = getGMRequest();
        if (!request) throw new Error("Userscripts did not provide GM_xmlhttpRequest");

        window.addEventListener("message", function (event) {
            var envelope = event.data;
            if (!envelope || envelope.channel !== channel ||
                envelope.source !== "equicord-safari-page") return;

            var message = envelope.message || {};
            if (message.type === "storage-set") {
                try { window.localStorage.setItem(message.key, message.value); } catch (_) {}
                return;
            }
            if (message.type === "storage-remove") {
                try { window.localStorage.removeItem(message.key); } catch (_) {}
                return;
            }
            if (message.type === "storage-clear") {
                try { window.localStorage.clear(); } catch (_) {}
                return;
            }
            if (message.type === "abort") {
                var handle = activeRequests.get(message.id);
                if (handle && typeof handle.abort === "function") handle.abort();
                activeRequests.delete(message.id);
                return;
            }
            if (message.type !== "request") return;

            var details = message.details || {};
            var requestDetails = {
                method: details.method || "GET",
                url: details.url,
                headers: details.headers || {},
                data: details.data,
                timeout: details.timeout || 0,
                responseType: details.responseType || "text",
                anonymous: !!details.anonymous
            };

            function relay(type, response, complete) {
                if (complete) activeRequests.delete(message.id);
                postToPage({ type: type, id: message.id, payload: responsePayload(response) });
            }

            ["load", "error", "timeout", "abort"].forEach(function (type) {
                requestDetails["on" + type] = function (response) {
                    relay(type, response, true);
                };
            });

            if (details.onreadystatechange) {
                requestDetails.onreadystatechange = function (response) {
                    relay("readystatechange", response, false);
                };
            }
            if (details.onprogress) {
                requestDetails.onprogress = function (response) {
                    relay("progress", response, false);
                };
            }

            try {
                activeRequests.set(message.id, request(requestDetails));
            } catch (error) {
                activeRequests.delete(message.id);
                postToPage({ type: "error", id: message.id, payload: { error: String(error) } });
            }
        });
    }

    function pagePrelude(storageSnapshot) {
        return "(" + (function (bridgeChannel, storageSeed) {
            "use strict";

            var storageData = storageSeed || {};
            var storageShim = {
                get length() { return Object.keys(storageData).length; },
                key: function (index) { return Object.keys(storageData)[index] || null; },
                getItem: function (key) {
                    return Object.prototype.hasOwnProperty.call(storageData, key)
                        ? storageData[key]
                        : null;
                },
                setItem: function (key, value) {
                    storageData[String(key)] = String(value);
                    send({ type: "storage-set", key: String(key), value: String(value) });
                },
                removeItem: function (key) {
                    delete storageData[String(key)];
                    send({ type: "storage-remove", key: String(key) });
                },
                clear: function () {
                    storageData = {};
                    send({ type: "storage-clear" });
                }
            };

            globalThis.__equicordSafariStorage = storageShim;

            var callbacks = new Map();
            var sequence = 0;

            function send(message) {
                window.postMessage({
                    channel: bridgeChannel,
                    source: "equicord-safari-page",
                    message: message
                }, "*");
            }

            function callCallback(details, name, payload) {
                if (details && typeof details[name] === "function") {
                    try {
                        details[name](payload);
                    } catch (error) {
                        console.error("[Equicord Safari] GM callback failed", error);
                    }
                }
            }

            window.addEventListener("message", function (event) {
                var envelope = event.data;
                if (!envelope || envelope.channel !== bridgeChannel ||
                    envelope.source !== "equicord-safari-content") return;

                var message = envelope.message || {};
                var details = callbacks.get(message.id);
                if (!details) return;

                var callbackName = {
                    load: "onload",
                    error: "onerror",
                    timeout: "ontimeout",
                    abort: "onabort",
                    readystatechange: "onreadystatechange",
                    progress: "onprogress"
                }[message.type];

                if (callbackName) callCallback(details, callbackName, message.payload || {});
                if (["load", "error", "timeout", "abort"].includes(message.type)) {
                    callbacks.delete(message.id);
                }
            });

            globalThis.GM_xmlhttpRequest = function GM_xmlhttpRequest(details) {
                var id = bridgeChannel + "-" + (++sequence);
                callbacks.set(id, details || {});
                send({
                    type: "request",
                    id: id,
                    details: {
                        method: details && details.method,
                        url: details && details.url,
                        headers: details && details.headers,
                        data: details && details.data,
                        timeout: details && details.timeout,
                        responseType: details && details.responseType,
                        anonymous: details && details.anonymous,
                        onreadystatechange: !!(details && details.onreadystatechange),
                        onprogress: !!(details && details.onprogress)
                    }
                });
                return { abort: function () { send({ type: "abort", id: id }); } };
            };
        }).toString() + ")(" + JSON.stringify(channel) + "," +
            JSON.stringify(storageSnapshot || {}) + ");\n";
    }

    function safariRuntimeFix() {
        var state = window.__equicordSafariRuntime ||
            (window.__equicordSafariRuntime = {});
        if (state.started) return;
        state.started = true;

        function attachStyleRoot() {
            var api = window.Vencord;
            if (!api) return false;

            var styles = api.Api && api.Api.Styles;
            var root = styles && styles.vencordRootNode;
            if (root && !root.isConnected && document.documentElement) {
                document.documentElement.appendChild(root);
                state.styleRootRecovered = true;
                console.info("[Equicord Safari] Style root attached");
            }
            return !!(root && root.isConnected);
        }

        function isRootSettingsBuilder(value) {
            try {
                return !!value && typeof value === "object" &&
                    value.key === "$Root" &&
                    typeof value.buildLayout === "function";
            } catch (_) {
                return false;
            }
        }

        function patchRootSettingsBuilder(root) {
            var api = window.Vencord;
            var settingsPlugin = api && api.Plugins &&
                api.Plugins.plugins && api.Plugins.plugins.Settings;
            if (!root || !settingsPlugin ||
                typeof settingsPlugin.buildLayout !== "function") return false;
            if (root.__equicordSafariOriginalBuildLayout) return true;

            var originalBuildLayout = root.buildLayout;
            Object.defineProperty(root, "__equicordSafariOriginalBuildLayout", {
                value: originalBuildLayout,
                configurable: true
            });
            root.buildLayout = function () {
                var args = arguments;
                var proxy = Object.create(root);
                Object.defineProperty(proxy, "buildLayout", {
                    value: function () {
                        return originalBuildLayout.apply(root, args);
                    },
                    configurable: true
                });
                return settingsPlugin.buildLayout(proxy);
            };
            state.settingsBuilderPatched = true;
            console.info("[Equicord Safari] Settings layout attached");
            return true;
        }

        function recoverWebpack() {
            var api = window.Vencord;
            if (!api || !api.Webpack) return false;
            if (api.Webpack.wreq) return true;

            var chunks = window.webpackChunkdiscord_app;
            if (!chunks || typeof chunks.push !== "function") return false;

            var wreq = chunks.push([[
                Symbol("equicord-safari-" + Date.now())
            ], {}, function (require) { return require; }]);
            if (typeof wreq !== "function" || !wreq.m) return false;

            var factories = wreq.m;
            var publicPath = wreq.p;
            try {
                delete wreq.m;
                wreq.m = factories;
                wreq.p = publicPath;
            } catch (error) {
                console.warn("[Equicord Safari] Webpack proxy recovery failed", error);
            }

            if (!api.Webpack.wreq && typeof api.Webpack._initWebpack === "function") {
                api.Webpack._initWebpack(wreq);
            }
            state.webpackRecovered = !!api.Webpack.wreq;
            return state.webpackRecovered;
        }

        function attachSettings() {
            var api = window.Vencord;
            if (!recoverWebpack() || !api || !api.Webpack) return false;

            if (typeof api.Webpack.waitFor === "function" && !state.settingsWaitAdded) {
                state.settingsWaitAdded = true;
                api.Webpack.waitFor(isRootSettingsBuilder, patchRootSettingsBuilder);
            }

            if (!state.settingsBuilderPatched && typeof api.Webpack.find === "function") {
                var root = api.Webpack.find(isRootSettingsBuilder, { isIndirect: true });
                if (root) patchRootSettingsBuilder(root);
            }

            var instances = api.WebpackPatcher && api.WebpackPatcher.allWebpackInstances;
            return state.settingsBuilderPatched ||
                (state.settingsWaitAdded && instances && instances.size > 0);
        }

        var attempts = 0;
        var timer = setInterval(function () {
            attempts += 1;
            var settingsAttached = attachSettings();
            var stylesAttached = attachStyleRoot();
            if ((settingsAttached && stylesAttached) || attempts >= 1200) {
                clearInterval(timer);
            }
        }, 250);
        attachStyleRoot();
        attachSettings();
    }

    function getPageSource() {
        return String(embeddedEquicordSource)
            .replace(/^[^{]*\{\s*/, "")
            .replace(/\}\s*$/, "") +
            "\n;(" + safariRuntimeFix.toString() + ")();\n";
    }

    function waitForNonce(timeoutMs) {
        return new Promise(function (resolve) {
            var finished = false;
            var intervalId;
            var timeoutId;
            var observer;

            function finish(nonce) {
                if (finished) return;
                finished = true;
                clearInterval(intervalId);
                clearTimeout(timeoutId);
                if (observer) observer.disconnect();
                resolve(nonce || null);
            }

            function check() {
                var nonce = [].slice.call(document.scripts)
                    .map(function (script) { return script.nonce; })
                    .find(Boolean);
                if (nonce) finish(nonce);
            }

            if (document.documentElement && typeof MutationObserver === "function") {
                observer = new MutationObserver(check);
                observer.observe(document.documentElement, {
                    childList: true,
                    subtree: true,
                    attributes: true,
                    attributeFilter: ["nonce"]
                });
            }

            intervalId = setInterval(check, 10);
            timeoutId = setTimeout(function () { finish(null); }, timeoutMs);
            check();
        });
    }

    function readStorageSnapshot() {
        var snapshot = {};
        try {
            for (var index = 0; index < window.localStorage.length; index++) {
                var key = window.localStorage.key(index);
                if (key !== null) snapshot[key] = window.localStorage.getItem(key);
            }
        } catch (_) {}
        return snapshot;
    }

    function inject(nonce) {
        var source = getPageSource();
        if (source.length < 1_000_000 || !source.includes("Vencord")) {
            throw new Error("Embedded Equicord source is incomplete");
        }

        var script = document.createElement("script");
        script.id = markerId;
        script.nonce = nonce;
        script.setAttribute("nonce", nonce);
        script.textContent = pagePrelude(readStorageSnapshot()) + source;
        (document.head || document.documentElement).appendChild(script);
        script.remove();
        log("Equicord injected", { bytes: source.length });
    }

    function run() {
        if (!document.documentElement || document.getElementById(markerId)) return;

        var marker = document.createElement("meta");
        marker.id = markerId;
        document.documentElement.appendChild(marker);

        installRequestBridge();
        waitForNonce(15_000).then(function (nonce) {
            if (!nonce) throw new Error("Discord CSP nonce was not found");
            inject(nonce);
        }).catch(function (error) {
            console.error("[Equicord Safari]", error);
        });
    }

    if (document.documentElement) run();
    else document.addEventListener("readystatechange", run, { once: true });
})();
