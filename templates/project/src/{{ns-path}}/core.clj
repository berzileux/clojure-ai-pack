(ns {{ns-root}}.core
  "Starter namespace. Replace with your own code.")

(defn summarize-donations
  "Totals donations per donor. Takes a sequence of maps with
  :donor/id and :donation/amount; returns {donor-id total}."
  [donations]
  (->> donations
       (group-by :donor/id)
       (reduce-kv (fn [acc id ds]
                    (assoc acc id (reduce + (map :donation/amount ds))))
                  {})))

(comment
  ;; Rich comment block: evaluate these forms in the REPL.
  (summarize-donations [{:donor/id 1 :donation/amount 50}
                        {:donor/id 1 :donation/amount 25}
                        {:donor/id 2 :donation/amount 10}])
  ;; => {1 75, 2 10}
  )
