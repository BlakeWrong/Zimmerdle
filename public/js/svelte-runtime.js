/**
 * Svelte Runtime Functions (Deminified)
 * These are the core Svelte framework functions that were originally minified
 */

// Core utility functions
function noop() {}

function run(fn) {
    return fn();
}

function blank_object() {
    return Object.create(null);
}

function run_all(fns) {
    fns.forEach(run);
}

function is_function(thing) {
    return typeof thing === 'function';
}

function safe_not_equal(a, b) {
    return a != a ? b == b : a !== b || ((a && typeof a === 'object') || typeof a === 'function');
}

let anchor_element, current_component;

function validate_store(store, name) {
    if (store != null && typeof store.subscribe !== 'function') {
        throw new Error(`'${name}' is not a store with a 'subscribe' method`);
    }
}

function subscribe(store, ...callbacks) {
    if (store == null) {
        return noop;
    }
    const unsub = store.subscribe(...callbacks);
    return unsub.unsubscribe ? () => unsub.unsubscribe() : unsub;
}

function component_subscribe(component, store, callback) {
    component.$$.on_destroy.push(subscribe(store, callback));
}

function create_slot(definition, ctx, $$scope, fn) {
    if (definition) {
        const slot_ctx = get_slot_context(definition, ctx, $$scope, fn);
        return definition[0](slot_ctx);
    }
}

function get_slot_context(definition, ctx, $$scope, fn) {
    return definition[1] && fn
        ? assign($$scope.ctx.slice(), definition[1](fn(ctx)))
        : $$scope.ctx;
}

function get_slot_changes(definition, $$scope, dirty, fn) {
    if (definition[2] && fn) {
        const lets = definition[2](fn(dirty));
        if ($$scope.dirty === undefined) {
            return lets;
        }
        if (typeof lets === 'object') {
            const merged = [];
            const len = Math.max($$scope.dirty.length, lets.length);
            for (let i = 0; i < len; i += 1) {
                merged[i] = $$scope.dirty[i] | lets[i];
            }
            return merged;
        }
        return $$scope.dirty | lets;
    }
    return $$scope.dirty;
}

function update_slot(slot, slot_definition, ctx, $$scope, dirty, get_slot_changes_fn) {
    if (dirty) {
        const slot_changes = get_slot_context(slot_definition, ctx, $$scope, get_slot_changes_fn);
        slot.p(slot_changes, dirty);
    }
}

function get_all_dirty_from_scope($$scope) {
    if ($$scope.ctx.length > 32) {
        const dirty = [];
        const length = $$scope.ctx.length / 32;
        for (let i = 0; i < length; i++) {
            dirty[i] = -1;
        }
        return dirty;
    }
    return -1;
}

// DOM manipulation functions
function append(target, node) {
    target.appendChild(node);
}

function insert(target, node, anchor) {
    target.insertBefore(node, anchor || null);
}

function detach(node) {
    node.parentNode.removeChild(node);
}

function destroy_each(iterations, detaching) {
    for (let i = 0; i < iterations.length; i += 1) {
        if (iterations[i]) iterations[i].d(detaching);
    }
}

function element(name) {
    return document.createElement(name);
}

function svg_element(name) {
    return document.createElementNS('http://www.w3.org/2000/svg', name);
}

function text(data) {
    return document.createTextNode(data);
}

function space() {
    return text(' ');
}

function empty() {
    return text('');
}

function listen(node, event, handler, options) {
    node.addEventListener(event, handler, options);
    return () => node.removeEventListener(event, handler, options);
}

function attr(node, attribute, value) {
    if (value == null) {
        node.removeAttribute(attribute);
    } else if (node.getAttribute(attribute) !== value) {
        node.setAttribute(attribute, value);
    }
}

function set_data(text, data) {
    data = '' + data;
    if (text.wholeText !== data) text.data = data;
}

function set_input_value(input, value) {
    input.value = value == null ? '' : value;
}

function set_style(node, key, value, important) {
    if (value === null) {
        node.style.removeProperty(key);
    } else {
        node.style.setProperty(key, value, important ? 'important' : '');
    }
}

function toggle_class(element, name, toggle) {
    element.classList[toggle ? 'add' : 'remove'](name);
}

// Component lifecycle functions
function set_current_component(component) {
    current_component = component;
}

function get_current_component() {
    if (!current_component) {
        throw new Error('Function called outside component initialization');
    }
    return current_component;
}

function onMount(fn) {
    get_current_component().$$.on_mount.push(fn);
}

function createEventDispatcher() {
    const component = get_current_component();
    return (type, detail) => {
        const callbacks = component.$$.callbacks[type];
        if (callbacks) {
            const event = custom_event(type, detail);
            callbacks.slice().forEach((callback) => {
                callback.call(component, event);
            });
        }
    };
}

function custom_event(type, detail, bubbles = false) {
    const e = document.createEvent('CustomEvent');
    e.initCustomEvent(type, bubbles, false, detail);
    return e;
}

// Component update scheduling
const dirty_components = [];
const binding_callbacks = [];
const render_callbacks = [];
const flush_callbacks = [];
const resolved_promise = Promise.resolve();
let update_scheduled = false;

function schedule_update() {
    if (!update_scheduled) {
        update_scheduled = true;
        resolved_promise.then(flush);
    }
}

function add_render_callback(fn) {
    render_callbacks.push(fn);
}

function add_flush_callback(fn) {
    flush_callbacks.push(fn);
}

// The seen_callbacks set is used to avoid infinite recursion
const seen_callbacks = new Set();
let flushidx = 0;

function flush() {
    const saved_component = current_component;
    do {
        // First, call any functions waiting to update state
        while (flushidx < dirty_components.length) {
            const component = dirty_components[flushidx];
            flushidx++;
            set_current_component(component);
            update_component(component.$$);
        }
        set_current_component(null);
        dirty_components.length = 0;
        flushidx = 0;

        // Call binding callbacks
        while (binding_callbacks.length) binding_callbacks.pop()();

        // Call render callbacks
        for (let i = 0; i < render_callbacks.length; i += 1) {
            const callback = render_callbacks[i];
            if (!seen_callbacks.has(callback)) {
                seen_callbacks.add(callback);
                callback();
            }
        }
        render_callbacks.length = 0;
    } while (dirty_components.length);

    while (flush_callbacks.length) {
        flush_callbacks.pop()();
    }
    update_scheduled = false;
    seen_callbacks.clear();
    set_current_component(saved_component);
}

function update_component($$) {
    if ($$.fragment !== null) {
        $$.update();
        run_all($$.before_update);
        const dirty = $$.dirty;
        $$.dirty = [-1];
        $$.fragment && $$.fragment.p($$.ctx, dirty);
        $$.after_update.forEach(add_render_callback);
    }
}

// Store management
function writable(value, start = noop) {
    let stop;
    const subscribers = new Set();

    function set(new_value) {
        if (safe_not_equal(value, new_value)) {
            value = new_value;
            if (stop) {
                const run_queue = !subscriber_queue.length;
                for (const subscriber of subscribers) {
                    subscriber[1]();
                    subscriber_queue.push(subscriber, value);
                }
                if (run_queue) {
                    for (let i = 0; i < subscriber_queue.length; i += 2) {
                        subscriber_queue[i][0](subscriber_queue[i + 1]);
                    }
                    subscriber_queue.length = 0;
                }
            }
        }
    }

    function update(fn) {
        set(fn(value));
    }

    function subscribe(run, invalidate = noop) {
        const subscriber = [run, invalidate];
        subscribers.add(subscriber);
        if (subscribers.size === 1) {
            stop = start(set) || noop;
        }
        run(value);

        return () => {
            subscribers.delete(subscriber);
            if (subscribers.size === 0) {
                stop();
                stop = null;
            }
        };
    }

    return { set, update, subscribe };
}

const subscriber_queue = [];

// Utility functions for object manipulation
function assign(tar, src) {
    for (const k in src) tar[k] = src[k];
    return tar;
}

function exclude_internal_props(props) {
    const result = {};
    for (const k in props) if (k[0] !== '$') result[k] = props[k];
    return result;
}

// Component initialization
function init(component, options, instance, create_fragment, not_equal, props, append_styles, dirty = [-1]) {
    const parent_component = current_component;
    set_current_component(component);

    const $$ = component.$$ = {
        fragment: null,
        ctx: null,
        props,
        update: noop,
        not_equal,
        bound: blank_object(),
        on_mount: [],
        on_destroy: [],
        on_disconnect: [],
        before_update: [],
        after_update: [],
        context: new Map(options.context || (parent_component ? parent_component.$$.context : [])),
        callbacks: blank_object(),
        dirty,
        skip_bound: false,
        root: options.target || parent_component.$$.root
    };

    append_styles && append_styles($$.root);

    let ready = false;

    $$.ctx = instance
        ? instance(component, options.props || {}, (i, ret, ...rest) => {
            const value = rest.length ? rest[0] : ret;
            if ($$.ctx && not_equal($$.ctx[i], $$.ctx[i] = value)) {
                if (!$$.skip_bound && $$.bound[i]) $$.bound[i](value);
                if (ready) make_dirty(component, i);
            }
            return ret;
        })
        : [];

    $$.update();
    ready = true;
    run_all($$.before_update);

    $$.fragment = create_fragment ? create_fragment($$.ctx) : false;

    if (options.target) {
        if (options.hydrate) {
            const nodes = Array.from(options.target.childNodes);
            $$.fragment && $$.fragment.l(nodes);
            nodes.forEach(detach);
        } else {
            $$.fragment && $$.fragment.c();
        }

        if (options.intro) transition_in(component.$$.fragment);
        mount_component(component, options.target, options.anchor, options.customElement);
        flush();
    }

    set_current_component(parent_component);
}

function make_dirty(component, i) {
    if (component.$$.dirty[0] === -1) {
        dirty_components.push(component);
        schedule_update();
        component.$$.dirty.fill(0);
    }
    component.$$.dirty[(i / 31) | 0] |= (1 << (i % 31));
}

function mount_component(component, target, anchor, customElement) {
    const { fragment, on_mount, on_destroy, after_update } = component.$$;
    fragment && fragment.m(target, anchor);

    if (!customElement) {
        // onMount happens after the initial afterUpdate
        add_render_callback(() => {
            const new_on_destroy = on_mount.map(run).filter(is_function);
            if (on_destroy) {
                on_destroy.push(...new_on_destroy);
            } else {
                run_all(new_on_destroy);
            }
            component.$$.on_mount = [];
        });
    }

    after_update.forEach(add_render_callback);
}

function destroy_component(component, detaching) {
    const $$ = component.$$;
    if ($$.fragment !== null) {
        run_all($$.on_destroy);
        $$.fragment && $$.fragment.d(detaching);
        $$.on_destroy = $$.fragment = null;
        $$.ctx = [];
    }
}

// Transition functions (simplified)
function transition_in(block, local) {
    if (block && block.i) {
        block.i(local);
    }
}

function transition_out(block, local, detach, callback) {
    if (block && block.o) {
        block.o(local);
        if (detach && callback) {
            callback();
        }
    } else if (callback) {
        callback();
    }
}

// Export the deminified functions
export {
    noop,
    run,
    blank_object,
    run_all,
    is_function,
    safe_not_equal,
    subscribe,
    component_subscribe,
    append,
    insert,
    detach,
    destroy_each,
    element,
    svg_element,
    text,
    space,
    empty,
    listen,
    attr,
    set_data,
    set_input_value,
    set_style,
    toggle_class,
    set_current_component,
    get_current_component,
    onMount,
    createEventDispatcher,
    custom_event,
    schedule_update,
    add_render_callback,
    flush,
    writable,
    assign,
    exclude_internal_props,
    init,
    make_dirty,
    mount_component,
    destroy_component,
    transition_in,
    transition_out
};