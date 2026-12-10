const manifest = {"name":"touch-mapper"};
const API_VERSION = 2;
const internalAPIConnection = window.__DECKY_SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED_deckyLoaderAPIInit;
if (!internalAPIConnection) {
    throw new Error('[@decky/api]: Failed to connect to the loader as as the loader API was not initialized. This is likely a bug in Decky Loader.');
}
let api;
try {
    api = internalAPIConnection.connect(API_VERSION, manifest.name);
}
catch {
    api = internalAPIConnection.connect(1, manifest.name);
    console.warn(`[@decky/api] Requested API version ${API_VERSION} but the running loader only supports version 1. Some features may not work.`);
}
if (api._version != API_VERSION) {
    console.warn(`[@decky/api] Requested API version ${API_VERSION} but the running loader only supports version ${api._version}. Some features may not work.`);
}
const callable = api.callable;
const toaster = api.toaster;
const definePlugin = (fn) => {
    return (...args) => {
        return fn(...args);
    };
};

// Every RPC goes through a callable wrapper bound once, mirroring armada-control.
// `call(route, ...args)` serialises badly through the Decky loader and trips a
// Python KeyError on the backend; `callable(route)` is the safe form.
const getTouchStateCall = callable("get_touch_state");
/**
 * Replace the whole settings document. Layout edits go through here because
 * `update_touch_options` only accepts the option keys and never `layout`.
 */
const setTouchSettingsCall = callable("set_touch_settings");
/** Patch display options (enabled / opacity / scale / ...). */
const updateTouchOptionsCall = callable("update_touch_options");
/** Enter or leave the in-game drag-editing overlay. */
const setTouchEditingCall = callable("set_touch_editing");
/** Collapse or expand the on-screen touch controls. */
const setTouchControlsVisibleCall = callable("set_touch_controls_visible");
/**
 * Readiness heartbeat. The backend daemon only reports "ready" / shows the
 * overlay once it has heard from us, so this MUST be called about once a
 * second with the currently running game's appid (or null when no game runs).
 */
const touchHeartbeatCall = callable("touch_heartbeat");
/** Per-game switches: read the installed Steam games and their state. */
const getInstalledGamesCall = callable("get_installed_games");
/** Turn the touch overlay on or off for one game's appid. */
const setAppEnabledCall = callable("set_app_enabled");
const getTouchState = () => getTouchStateCall();
const setTouchSettings = (settings) => setTouchSettingsCall(settings);
const updateTouchOptions = (patch) => updateTouchOptionsCall(patch);
const setTouchEditing = (editing) => setTouchEditingCall(editing);
const setTouchControlsVisible = (visible) => setTouchControlsVisibleCall(visible);
const touchHeartbeat = (appid) => touchHeartbeatCall(appid);
/** Installed Steam games with their per-game switch state. */
const getInstalledGames = () => getInstalledGamesCall();
const setAppEnabled = (appid, enabled) => setAppEnabledCall(appid, enabled);

/**
 * Keys offered in the mapping dropdown. Values are the lowercase Linux key
 * names the backend expects after the `key:` prefix; labels are the same name
 * with the first letter capitalized.
 */
const KEY_NAMES = [
    ..."abcdefghijklmnopqrstuvwxyz".split(""),
    ..."0123456789".split(""),
    "enter",
    "space",
    "esc",
    "tab",
    "backspace",
    "up",
    "down",
    "left",
    "right",
    "shift",
    "ctrl",
    "alt",
    ...Array.from({ length: 12 }, (_, index) => `f${index + 1}`),
];
const capitalize = (value) => value.length === 0 ? value : value[0].toUpperCase() + value.slice(1);
const displayName = (output) => capitalize(output.slice(4));
const KEY_OPTIONS = KEY_NAMES.map((name) => ({
    data: name,
    label: capitalize(name),
}));
const isKeyControl = (control) => control.kind === "button" &&
    typeof control.output === "string" &&
    control.output.startsWith("key:");
const hasState = (value) => !!value &&
    typeof value === "object" &&
    "settings" in value;
const messageOf = (error) => error instanceof Error ? error.message : String(error);
const rowStyle = {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    width: "100%",
};
const growStyle = { flex: "1 1 0", minWidth: 0 };
const deleteStyle = {
    flex: "0 0 auto",
    minWidth: "auto",
    width: "auto",
    padding: "6px 14px",
};
const hintStyle = {
    fontSize: "12px",
    opacity: 0.7,
    lineHeight: 1.4,
};
/** Quick Access menu page for the touch mapping plugin. */
const Content = () => {
    const [state, setState] = SP_REACT.useState(null);
    const [loading, setLoading] = SP_REACT.useState(true);
    const [busy, setBusy] = SP_REACT.useState(false);
    const [error, setError] = SP_REACT.useState(null);
    // Per-game switch list: loaded once on open, kept in local state so a tap
    // flips immediately instead of waiting for a full reload.
    const [games, setGames] = SP_REACT.useState([]);
    const [gamesLoading, setGamesLoading] = SP_REACT.useState(true);
    const [gamesError, setGamesError] = SP_REACT.useState(null);
    // Every mutation runs after the previous one so two quick taps can never
    // land out of order on the backend.
    const tail = SP_REACT.useRef(Promise.resolve());
    const enqueue = (task) => {
        const next = tail.current.then(task);
        tail.current = next.then(() => undefined, () => undefined);
        return next;
    };
    // Sliders fire per step; merge the steps into one patch and commit later.
    const pendingOptions = SP_REACT.useRef({});
    const debounceTimer = SP_REACT.useRef(undefined);
    const applySnapshot = (result) => {
        if (hasState(result)) {
            setState(result);
            return true;
        }
        return false;
    };
    const refresh = async () => {
        try {
            const snapshot = await getTouchState();
            if (hasState(snapshot))
                setState(snapshot);
        }
        catch (refreshError) {
            setError(messageOf(refreshError));
        }
    };
    SP_REACT.useEffect(() => {
        let cancelled = false;
        void (async () => {
            try {
                const snapshot = await getTouchState();
                if (!cancelled)
                    setState(snapshot);
            }
            catch (loadError) {
                if (!cancelled)
                    setError(messageOf(loadError));
            }
            finally {
                if (!cancelled)
                    setLoading(false);
            }
        })();
        return () => {
            cancelled = true;
            if (debounceTimer.current !== undefined) {
                window.clearTimeout(debounceTimer.current);
            }
        };
    }, []);
    // The game list can take a moment on a large library (it reads the Steam
    // manifests), so it loads on its own instead of blocking the settings view.
    SP_REACT.useEffect(() => {
        let cancelled = false;
        void (async () => {
            try {
                const installed = await getInstalledGames();
                if (!cancelled)
                    setGames(Array.isArray(installed) ? installed : []);
            }
            catch (loadError) {
                if (!cancelled)
                    setGamesError(messageOf(loadError));
            }
            finally {
                if (!cancelled)
                    setGamesLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, []);
    const toggleGame = async (game, enabled) => {
        // Flip this row right away; a failure puts it back so the switch never
        // claims a state the backend does not have.
        setGames((previous) => previous.map((item) => item.appid === game.appid ? { ...item, enabled } : item));
        setGamesError(null);
        try {
            await enqueue(() => setAppEnabled(game.appid, enabled));
        }
        catch (toggleError) {
            setGames((previous) => previous.map((item) => item.appid === game.appid ? { ...item, enabled: !enabled } : item));
            setGamesError(messageOf(toggleError));
        }
    };
    const patchLocal = (patch) => {
        setState((previous) => previous
            ? { ...previous, settings: { ...previous.settings, ...patch } }
            : previous);
    };
    const commitOptions = async (patch) => {
        setBusy(true);
        setError(null);
        try {
            const result = await enqueue(() => updateTouchOptions(patch));
            if (!applySnapshot(result))
                await refresh();
        }
        catch (commitError) {
            setError(messageOf(commitError));
            await refresh();
        }
        finally {
            setBusy(false);
        }
    };
    const commitLayout = async (layout) => {
        if (!state)
            return;
        setBusy(true);
        setError(null);
        const settings = { ...state.settings, layout };
        try {
            const result = await enqueue(() => setTouchSettings(settings));
            if (!applySnapshot(result))
                await refresh();
        }
        catch (commitError) {
            setError(messageOf(commitError));
            await refresh();
        }
        finally {
            setBusy(false);
        }
    };
    const scheduleOptions = (patch) => {
        pendingOptions.current = { ...pendingOptions.current, ...patch };
        if (debounceTimer.current !== undefined) {
            window.clearTimeout(debounceTimer.current);
        }
        debounceTimer.current = window.setTimeout(() => {
            const merged = pendingOptions.current;
            pendingOptions.current = {};
            debounceTimer.current = undefined;
            void commitOptions(merged);
        }, 250);
    };
    const changeMapping = (id, name) => {
        const layout = (state?.settings.layout ?? []).map((control) => control.id === id ? { ...control, output: `key:${name}` } : control);
        void commitLayout(layout);
    };
    const removeKey = (id) => {
        const layout = (state?.settings.layout ?? []).filter((control) => control.id !== id);
        void commitLayout(layout);
    };
    const addCounter = SP_REACT.useRef(0);
    const addKey = () => {
        if (!state)
            return;
        const layout = state.settings.layout ?? [];
        const count = layout.filter(isKeyControl).length;
        const sequence = addCounter.current++;
        const control = {
            id: `key-${Date.now().toString(36)}-${sequence}`,
            kind: "button",
            x: Math.min(0.8, 0.3 + (count % 5) * 0.08),
            y: Math.min(0.75, 0.45 + (count % 5) * 0.06),
            w: 0.12,
            h: 0.12,
            output: "key:enter",
        };
        void commitLayout([...layout, control]);
    };
    const inGame = () => {
        const appid = DFL.Router?.MainRunningApp?.appid;
        return appid !== undefined && appid !== null && appid !== "";
    };
    const toggleControlsVisible = async (visible) => {
        // Reflect the switch immediately; a failure reloads the true state below.
        setState((previous) => previous
            ? {
                ...previous,
                status: {
                    ...(previous.status ?? { state: "" }),
                    controls_visible: visible,
                },
            }
            : previous);
        setBusy(true);
        setError(null);
        try {
            await enqueue(() => setTouchControlsVisible(visible));
            await refresh();
        }
        catch (visError) {
            setError(messageOf(visError));
            await refresh();
        }
        finally {
            setBusy(false);
        }
    };
    const enterEditing = async () => {
        if (!inGame()) {
            toaster.toast({
                title: "触屏映射",
                body: "仅游戏内可用：请先进入游戏再回到本面板点“进入编辑”。",
            });
            return;
        }
        setBusy(true);
        setError(null);
        try {
            // Make sure the overlay is expanded even if the user had collapsed it.
            await setTouchControlsVisible(true);
            await setTouchEditing(true);
            DFL.Navigation.CloseSideMenus();
        }
        catch (editError) {
            setError(messageOf(editError));
        }
        finally {
            setBusy(false);
        }
    };
    if (loading) {
        return (SP_JSX.jsx(DFL.PanelSection, { title: "\u89E6\u5C4F\u6620\u5C04", children: SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.Field, { label: "\u52A0\u8F7D\u4E2D\u2026" }) }) }));
    }
    if (!state) {
        return (SP_JSX.jsxs(DFL.PanelSection, { title: "\u89E6\u5C4F\u6620\u5C04", children: [SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.Field, { label: "\u8BFB\u53D6\u5931\u8D25", description: error ?? "后端没有返回状态" }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ButtonItem, { onClick: () => {
                            setLoading(true);
                            setError(null);
                            void refresh().finally(() => setLoading(false));
                        }, children: "\u91CD\u8BD5" }) })] }));
    }
    const settings = state.settings;
    const layout = Array.isArray(settings.layout) ? settings.layout : [];
    const keys = layout.filter(isKeyControl);
    return (SP_JSX.jsxs(SP_JSX.Fragment, { children: [SP_JSX.jsxs(DFL.PanelSection, { title: "\u542F\u7528", children: [error ? (SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.Field, { label: "\u64CD\u4F5C\u5931\u8D25", description: error }) })) : null, SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ToggleField, { label: "\u542F\u7528\u89E6\u5C4F\u6620\u5C04", checked: !!settings.enabled, disabled: busy, onChange: (value) => {
                                patchLocal({ enabled: value });
                                void commitOptions({ enabled: value });
                            } }) })] }), SP_JSX.jsxs(DFL.PanelSection, { title: "\u6309\u952E", children: [keys.length === 0 ? (SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.Field, { description: "\u8FD8\u6CA1\u6709\u6309\u952E\uFF0C\u70B9\u4E0B\u65B9\u6309\u94AE\u6DFB\u52A0\u3002" }) })) : null, keys.map((control) => (SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.Field, { label: displayName(control.output), childrenLayout: "inline", childrenContainerWidth: "max", children: SP_JSX.jsxs("div", { style: rowStyle, children: [SP_JSX.jsx("div", { style: growStyle, children: SP_JSX.jsx(DFL.Dropdown, { rgOptions: KEY_OPTIONS, selectedOption: control.output.slice(4), disabled: busy, onChange: (option) => {
                                                changeMapping(control.id, String(option.data));
                                            } }) }), SP_JSX.jsx(DFL.DialogButton, { disabled: busy, style: deleteStyle, onClick: () => {
                                            removeKey(control.id);
                                        }, children: "\u5220\u9664" })] }) }) }, control.id))), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ButtonItem, { disabled: busy, onClick: addKey, children: "\u6DFB\u52A0\u6309\u952E" }) })] }), SP_JSX.jsxs(DFL.PanelSection, { title: "\u6E38\u620F\u5185\u7F16\u8F91", children: [SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ButtonItem, { disabled: busy, onClick: () => {
                                void enterEditing();
                            }, children: "\u8FDB\u5165\u7F16\u8F91\uFF08\u56DE\u5230\u6E38\u620F\u5185\u62D6\u52A8\uFF09" }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx("div", { style: hintStyle, children: "\u4EC5\u5728\u6E38\u620F\u5185\u6709\u6548\uFF1A\u8FDB\u5165\u6E38\u620F\u540E\u56DE\u5230\u672C\u9762\u677F\u70B9\u6309\u3002" }) })] }), SP_JSX.jsxs(DFL.PanelSection, { title: "\u663E\u793A", children: [SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ToggleField, { label: "\u663E\u793A\u89E6\u6478\u6309\u952E", checked: state.status?.controls_visible ?? true, disabled: busy, onChange: (value) => {
                                void toggleControlsVisible(value);
                            } }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.SliderField, { label: "\u4E0D\u900F\u660E\u5EA6", value: typeof settings.opacity === "number" ? settings.opacity : 1, min: 0, max: 1, step: 0.05, showValue: true, disabled: busy, onChange: (value) => {
                                patchLocal({ opacity: value });
                                scheduleOptions({ opacity: value });
                            } }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.SliderField, { label: "\u7F29\u653E", value: typeof settings.scale === "number" ? settings.scale : 1, min: 0.5, max: 1.5, step: 0.05, showValue: true, disabled: busy, onChange: (value) => {
                                patchLocal({ scale: value });
                                scheduleOptions({ scale: value });
                            } }) })] }), SP_JSX.jsxs(DFL.PanelSection, { title: "\u6309\u6E38\u620F\u542F\u7528", children: [SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx("div", { style: hintStyle, children: "\u5173\u6389\u67D0\u4E2A\u6E38\u620F\u540E\uFF0C\u8FDB\u5165\u8BE5\u6E38\u620F\u4E0D\u518D\u663E\u793A\u89E6\u5C4F\u6309\u952E\uFF1B\u5176\u4ED6\u6E38\u620F\u4E0D\u53D7\u5F71\u54CD\u3002" }) }), gamesError ? (SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.Field, { label: "\u6E38\u620F\u5217\u8868\u8BFB\u53D6\u5931\u8D25", description: gamesError }) })) : null, gamesLoading ? (SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.Field, { label: "\u6B63\u5728\u8BFB\u53D6\u6E38\u620F\u5217\u8868\u2026" }) })) : null, !gamesLoading && games.length === 0 && !gamesError ? (SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.Field, { description: "\u6CA1\u6709\u627E\u5230\u5DF2\u5B89\u88C5\u7684 Steam \u6E38\u620F\u3002" }) })) : null, games.map((game) => (SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ToggleField, { label: game.name, checked: game.enabled, onChange: (value) => {
                                void toggleGame(game, value);
                            } }) }, game.appid)))] })] }));
};

const HEARTBEAT_INTERVAL_MS = 1000;
function currentAppId() {
    // `appid` is typed as string but Steam may hand back a number or nothing at
    // all, hence the loose cast + explicit empty checks.
    const appid = DFL.Router.MainRunningApp
        ?.appid;
    return appid === undefined || appid === null || appid === ""
        ? null
        : String(appid);
}
var index = definePlugin(() => {
    let stopped = false;
    let inFlight = false;
    let timer;
    const tick = async () => {
        if (stopped || inFlight)
            return;
        inFlight = true;
        try {
            await touchHeartbeat(currentAppId());
        }
        catch (error) {
            console.warn("[touch-mapper] heartbeat failed", error);
        }
        finally {
            inFlight = false;
        }
    };
    void tick();
    timer = window.setInterval(() => {
        void tick();
    }, HEARTBEAT_INTERVAL_MS);
    return {
        name: "触屏映射",
        content: SP_JSX.jsx(Content, {}),
        icon: (SP_JSX.jsxs("svg", { xmlns: "http://www.w3.org/2000/svg", width: "24", height: "24", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round", children: [SP_JSX.jsx("rect", { x: "5", y: "2", width: "14", height: "20", rx: "2" }), SP_JSX.jsx("path", { d: "M9 9h6" }), SP_JSX.jsx("path", { d: "M9 13h6" }), SP_JSX.jsx("path", { d: "M9 17h3" })] })),
        alwaysRender: true,
        onDismount() {
            stopped = true;
            if (timer !== undefined)
                window.clearInterval(timer);
            void touchHeartbeat(null).catch(() => { });
        },
    };
});

export { index as default };
//# sourceMappingURL=index.js.map
