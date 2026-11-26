#!/usr/bin/env bb
;; Gemini CLI AfterTool hook. Reads the hook event JSON from stdin and runs
;; clj-paren-repair on the edited Clojure file, which fixes delimiters and
;; formats with cljfmt. It never blocks: a failure is logged to stderr and
;; the clj-kondo hook that runs next reports any remaining syntax error.

(require '[cheshire.core :as json]
         '[babashka.fs :as fs]
         '[babashka.process :as p])

(def clojure-exts #{"clj" "cljs" "cljc" "edn" "bb"})

(let [event (json/parse-string (slurp *in*) true)
      path  (get-in event [:tool_input :file_path])]
  (when (and path
             (fs/exists? path)
             (contains? clojure-exts (fs/extension path)))
    (if (fs/which "clj-paren-repair")
      (let [{:keys [exit err]} (p/shell {:out :string :err :string :continue true}
                                        "clj-paren-repair" path)]
        (when-not (zero? exit)
          (binding [*out* *err*]
            (println "paren-repair hook: clj-paren-repair failed on" path)
            (println err))))
      (binding [*out* *err*]
        (println "paren-repair hook: clj-paren-repair not on PATH, skipped"))))
  (System/exit 0))
