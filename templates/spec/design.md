# Design: {{feature-title}}

## Data shapes

Describe the data first, as Malli schemas. They become the validation at the edge and the generators for property tests. Example:

```clojure
(def Donation
  [:map
   [:donor/id :uuid]
   [:donor/email :string]
   [:donation/amount [:int {:min 1}]]])   ; cents
```

## Functions

| Namespace / function | Pure? | Input | Output |
|---|---|---|---|
| `app.feature/parse` | yes | raw string | seq of maps |
| `app.feature/save!` | no (db) | db, maps | count saved |

## Side effects and boundaries

Where IO happens, and where input is validated.

## Risks

What could go wrong, and how it is detected.
