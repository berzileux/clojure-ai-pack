(ns {{ns-root}}.core-test
  (:require [clojure.test :refer [deftest is testing]]
            [{{ns-root}}.core :as core]))

(deftest summarize-donations-test
  (testing "totals per donor"
    (is (= {1 75 2 10}
           (core/summarize-donations [{:donor/id 1 :donation/amount 50}
                                      {:donor/id 1 :donation/amount 25}
                                      {:donor/id 2 :donation/amount 10}]))))
  (testing "no donations gives an empty map"
    (is (= {} (core/summarize-donations [])))))
