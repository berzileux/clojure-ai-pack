# Design: {{feature-title}}

## Data shapes

Describe the data first. Example:

```clojure
{:donor/id      uuid?
 :donor/email   string?
 :donation/amount pos-int?}   ; cents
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
