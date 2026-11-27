(ns {{ns-root}}.core
  "Starter namespace. Replace with your own code."
  (:require [malli.core :as m]))

;; Schemas are plain data. They document the shape of the domain, validate
;; input at the system edge, and double as test data generators.

(def Donation
  [:map
   [:donor/id :int]
   ;; Cents. The cap is a domain rule, and it keeps totals inside a long.
   [:donation/amount [:int {:min 0 :max 10000000000}]]])

(def Donations [:sequential Donation])

(def Summary [:map-of :int [:int {:min 0}]])

(defn valid-donations?
  "True when input from outside the system has the expected shape."
  [donations]
  (m/validate Donations donations))

(defn summarize-donations
  "Totals donations per donor. Returns {donor-id total}."
  {:malli/schema [:=> [:cat Donations] Summary]}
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

  (valid-donations? [{:donor/id "1" :donation/amount 50}])
  ;; => false, :donor/id must be an int
  )
