#!/usr/bin/env bb
;; Claude Code PostToolUse hook. Reads the hook event JSON from stdin and
;; lints the edited file with clj-kondo. Errors go back to the agent through
;; exit code 2 and stderr, so it fixes them before moving on. Warnings are
;; reported but do not block.

(require '[cheshire.core :as json]
         '[babashka.fs :as fs]
         '[babashka.process :as p]
         '[clojure.string :as str])

(def lintable #{"clj" "cljs" "cljc" "edn" "bb"})

(defn edited-file [event]
  (get-in event [:tool_input :file_path]))

(defn lintable? [path]
  (and path
       (fs/exists? path)
       (contains? lintable (fs/extension path))))

(defn run-kondo [path]
  (p/shell {:out :string :err :string :continue true}
           "clj-kondo" "--lint" path "--fail-level" "error"))

(let [event (json/parse-string (slurp *in*) true)
      path  (edited-file event)]
  (cond
    (not (lintable? path))
    (System/exit 0)

    (not (fs/which "clj-kondo"))
    (do (binding [*out* *err*]
          (println "kondo-lint hook: clj-kondo not on PATH, lint skipped"))
        (System/exit 0))

    :else
    (let [{:keys [exit out err]} (run-kondo path)
          report (str/trim (str out err))]
      (if (zero? exit)
        (System/exit 0)
        (do (binding [*out* *err*]
              (println (str "clj-kondo found errors in " path ":"))
              (println report))
            (System/exit 2))))))
