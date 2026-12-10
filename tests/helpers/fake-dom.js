/**
 * A very small DOM for loading browser scripts in node tests (no jsdom here).
 * It is not a browser: innerHTML is kept as a string, never parsed. Use text(el) / html(el)
 * to read what a script drew, and find(el, predicate) to look through created elements.
 *
 *   const { makeElement, makeDocument, text, html, find, loadScripts } = require('./helpers/fake-dom');
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function makeElement(tag) {
  const listeners = {};
  const el = {
    tagName: String(tag || 'div').toUpperCase(),
    className: '',
    id: '',
    hidden: false,
    disabled: false,
    href: '',
    type: '',
    value: '',
    checked: false,
    children: [],
    parentNode: null,
    attributes: {},
    dataset: {},
    style: {},
    _html: '',
    _text: '',
    listeners,
    get innerHTML() { return this._html; },
    set innerHTML(v) { this._html = String(v); this._text = ''; this.children = []; },
    get textContent() { return this._text + this._html.replace(/<[^>]*>/g, '') + this.children.map((c) => c.textContent).join(''); },
    set textContent(v) { this._text = String(v); this._html = ''; this.children = []; },
    classList: {
      _el: null,
      add(c) { const l = this._el.className.split(/\s+/).filter(Boolean); if (!l.includes(c)) l.push(c); this._el.className = l.join(' '); },
      remove(c) { this._el.className = this._el.className.split(/\s+/).filter((x) => x && x !== c).join(' '); },
      contains(c) { return this._el.className.split(/\s+/).includes(c); },
      toggle(c, force) { const on = force === undefined ? !this.contains(c) : force; if (on) this.add(c); else this.remove(c); return on; }
    },
    setAttribute(name, value) { this.attributes[name] = String(value); if (name === 'class') this.className = String(value); if (name === 'id') this.id = String(value); },
    getAttribute(name) { return name in this.attributes ? this.attributes[name] : null; },
    removeAttribute(name) { delete this.attributes[name]; },
    hasAttribute(name) { return name in this.attributes; },
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    appendChild(child) { if (child.parentNode) child.parentNode.removeChild(child); child.parentNode = this; this.children.push(child); return child; },
    removeChild(child) { const i = this.children.indexOf(child); if (i !== -1) this.children.splice(i, 1); child.parentNode = null; return child; },
    insertBefore(child, ref) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      const at = this.children.indexOf(ref);
      this.children.splice(at === -1 ? this.children.length : at, 0, child);
      return child;
    },
    focus() { if (el.ownerDocument) el.ownerDocument.activeElement = el; },
    fire(type, extra) {
      const event = Object.assign({ type, target: el, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {} }, extra || {});
      (listeners[type] || []).forEach((fn) => fn.call(el, event));
      return event;
    },
    click() { if (el.disabled) return null; return el.fire('click'); },
    closest() { return null; }
  };
  el.classList._el = el;
  return el;
}

function makeDocument(selectors) {
  const listeners = {};
  const created = [];
  const sel = selectors || {};
  const doc = {
    activeElement: null,
    body: makeElement('body'),
    created,
    listeners,
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    dispatchEvent(event) { (listeners[event.type] || []).forEach((fn) => fn(event)); return true; },
    createElement(tag) { const el = makeElement(tag); el.ownerDocument = doc; created.push(el); return el; },
    getElementById(id) { return sel['#' + id] || null; },
    querySelector(s) { return sel[s] || null; },
    querySelectorAll(s) { const v = sel[s]; return Array.isArray(v) ? v : (v ? [v] : []); }
  };
  Object.values(sel).flat().forEach((el) => { if (el && typeof el === 'object') el.ownerDocument = doc; });
  doc.fireReady = () => (listeners.DOMContentLoaded || []).forEach((fn) => fn());
  return doc;
}

// All text under an element, tags removed.
function text(el) { return el ? el.textContent : ''; }

// A rough serialisation, good enough for attribute and tag assertions.
function html(el) {
  if (!el) return '';
  const attrs = Object.keys(el.attributes).map((k) => ' ' + k + '="' + el.attributes[k] + '"').join('');
  const cls = el.className && !('class' in el.attributes) ? ' class="' + el.className + '"' : '';
  const href = el.href ? ' href="' + el.href + '"' : '';
  return '<' + el.tagName.toLowerCase() + cls + href + attrs + '>' + el._text + el._html + el.children.map(html).join('') + '</' + el.tagName.toLowerCase() + '>';
}

function find(el, predicate, out) {
  const found = out || [];
  (el.children || []).forEach((c) => { if (predicate(c)) found.push(c); find(c, predicate, found); });
  return found;
}

const ROOT = path.join(__dirname, '..', '..');

// Runs browser scripts (paths relative to the repo) in one sandbox where window === the global object.
function loadScripts(files, globals) {
  const sandbox = Object.assign({ console, setTimeout, clearTimeout, Promise, Date, JSON, Math }, globals || {});
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  const context = vm.createContext(sandbox);
  files.forEach((file) => vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), context, { filename: file }));
  return sandbox;
}

// Lets queued promise callbacks run.
function flush(times) {
  let p = Promise.resolve();
  for (let i = 0; i < (times || 20); i++) p = p.then(() => new Promise((r) => setImmediate(r)));
  return p;
}

module.exports = { makeElement, makeDocument, text, html, find, loadScripts, flush };
