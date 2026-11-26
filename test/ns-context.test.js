'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { findNsForm, nsName, buildContext } = require('../src/lib/ns-context');

test('finds a multi-line ns form', () => {
  const src = `;; header (not code\n(ns app.core\n  (:require [clojure.string :as str]))\n\n(defn f [] 1)\n`;
  assert.strictEqual(
    findNsForm(src),
    '(ns app.core\n  (:require [clojure.string :as str]))'
  );
});

test('parens inside strings, comments and char literals do not break balance', () => {
  const src = '(ns app.x\n  "doc with ) paren"\n  ; comment )\n  (:import (java.util Date)))\n(def c \\()';
  assert.strictEqual(nsName(findNsForm(src)), 'app.x');
  assert.ok(findNsForm(src).endsWith('(:import (java.util Date)))'));
});

test('metadata before the name is skipped', () => {
  assert.strictEqual(nsName('(ns ^:no-doc app.meta)'), 'app.meta');
});

test('no ns form', () => {
  assert.strictEqual(findNsForm('(defn f [] 1)'), null);
  assert.strictEqual(findNsForm('(nsfoo bar)'), null);
  assert.strictEqual(findNsForm('(ns unfinished'), null);
});

test('buildContext includes path, ns and selection', () => {
  const text = buildContext({
    relPath: 'src/app/core.clj',
    text: '(ns app.core)\n(defn f [] 1)',
    selection: '(defn f [] 1)',
  });
  assert.match(text, /File: src\/app\/core\.clj/);
  assert.match(text, /Namespace: app\.core/);
  assert.match(text, /Selected code:/);
  assert.match(text, /\(require 'app\.core :reload\)/);
});
