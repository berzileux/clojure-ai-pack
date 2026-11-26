(ns user
  "REPL helpers for humans and agents. Loaded automatically when the REPL
  starts with the :nrepl alias. Not part of the application build."
  (:require [clojure.repl :as repl]
            [malli.instrument :as mi]))

(defn exists?
  "True when a fully qualified symbol resolves to a var on the current
  classpath. Check every unfamiliar function before using it:
    (exists? 'clojure.string/blank?) => true
    (exists? 'clojure.string/empty?) => false"
  [sym]
  (try
    (when-let [ns-sym (some-> sym namespace symbol)]
      (require ns-sym))
    (boolean (resolve sym))
    (catch Exception _ false)))

(defn check-symbols
  "Returns the symbols in syms that do not resolve. An empty vector means
  every one exists."
  [syms]
  (vec (remove exists? syms)))

(defn signature
  "Arglists and docstring of a var, without printing its source."
  [sym]
  (when (exists? sym)
    (let [m (meta (resolve sym))]
      {:name sym :arglists (:arglists m) :doc (:doc m)})))

(defn instrument!
  "Enforce :malli/schema function schemas in the given namespaces. Calls
  with the wrong shape throw immediately while you work at the REPL."
  [& ns-syms]
  (apply require ns-syms)
  (mi/collect! {:ns (vec ns-syms)})
  (mi/instrument!))

(comment
  (exists? 'clojure.string/blank?)
  (check-symbols '[clojure.string/join clojure.string/joinn])
  (signature 'clojure.core/reduce-kv)
  (repl/doc reduce-kv)
  )
