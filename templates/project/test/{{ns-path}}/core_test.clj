(ns {{ns-root}}.core-test
  (:require [clojure.test :refer [deftest is testing use-fixtures]]
            [clojure.test.check.clojure-test :refer [defspec]]
            [clojure.test.check.properties :as prop]
            [malli.generator :as mg]
            [malli.instrument :as mi]
            [{{ns-root}}.core :as core]))

;; Every test runs with function schemas enforced, so a function that
;; returns the wrong shape fails here even if no assertion checks it.
(defn- with-instrumentation [f]
  (mi/collect! {:ns ['{{ns-root}}.core]})
  (mi/instrument!)
  (try (f) (finally (mi/unstrument!))))

(use-fixtures :once with-instrumentation)

;; Example tests: known inputs and outputs.

(deftest summarize-donations-test
  (testing "totals per donor"
    (is (= {1 75 2 10}
           (core/summarize-donations [{:donor/id 1 :donation/amount 50}
                                      {:donor/id 1 :donation/amount 25}
                                      {:donor/id 2 :donation/amount 10}]))))
  (testing "no donations gives an empty map"
    (is (= {} (core/summarize-donations [])))))

(deftest valid-donations-test
  (is (core/valid-donations? [{:donor/id 1 :donation/amount 5}]))
  (is (not (core/valid-donations? [{:donor/id "1" :donation/amount 5}])))
  (is (not (core/valid-donations? [{:donor/id 1 :donation/amount -5}])))
  (testing "amounts above the cap are rejected at the edge"
    (is (not (core/valid-donations? [{:donor/id 1 :donation/amount 10000000001}])))))

;; Property tests: inputs are generated from the schema, so edge cases
;; (empty lists, repeated donors, zero amounts) are covered automatically.

(defspec totals-preserve-the-grand-total 200
  (prop/for-all [donations (mg/generator core/Donations)]
                (= (reduce + 0 (map :donation/amount donations))
                   (reduce + 0 (vals (core/summarize-donations donations))))))

(defspec one-entry-per-donor 200
  (prop/for-all [donations (mg/generator core/Donations)]
                (= (set (map :donor/id donations))
                   (set (keys (core/summarize-donations donations))))))
