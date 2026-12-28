# 12 Woodland Road (fictional example)

```interactive
id: woodland-12
title: 12 Woodland Road
subtitle: Truro, NS · 2 bedrooms · 1.4 acres · [listing](https://example.com/listing/12)
badge: Shortlisted
score: 87
score_label: Fit
updated: 2026-12-28
notes:
  label: Personal observations
  placeholder: Anything you notice, any time. Press Save answers to keep it.
tabs:
  - title: Overview
    facts:
      Asking price: "$249,900"
      All-in estimate: {value: "$292,400", tone: good, hint: "purchase, work and closing"}
      Trail on foot: 6 min
      Foundation: {value: Stone, tone: warn, hint: not concrete}
    bars:
      Trails: 90
      Nature: {value: 70, tone: good}
      Internet: {value: 40, tone: warn, note: fibre not confirmed}
    details:
      Why it made the list: A wooded yard, an existing **workshop** and a short walk to the trail.
      Before making an offer: |
        - Request the septic records
        - Confirm year-round road access
    fields:
      - id: vibe
        type: radio
        label: Your vibe vs the score
        options: [Much lower, Lower, Good, Higher, Much higher]
      - id: decision
        type: radio
        label: Would you like to visit?
        options: [Yes, Maybe, No]
      - id: appeal
        type: rating
        label: Personal rating
  - title: Costs
    facts:
      Renovations: "$35,000"
      Closing costs: "$7,500"
    markdown: |
      | Item | Monthly |
      |---|---:|
      | Property tax | $140 |
      | Heating (estimated) | $213 |
    fields:
      - id: ceiling
        label: Maximum offer
        type: currency
        hint: Stays private in your answers notebook.
      - id: hours
        label: Estimated DIY hours
        type: number
        min: 0
  - title: Visit
    fields:
      - id: visited
        type: date
        label: Visited on
      - id: checks
        type: checklist
        label: Checked on site
        options: [Septic, Well, Roof, Driveway, Phone signal]
      - id: garage
        type: select
        label: Garage condition
        options: [Usable, Needs work, Replace, Unknown]
      - id: revisit
        type: checkbox
        label: Worth a second visit
      - id: visitNotes
        type: text
        label: What stood out?
```

The "Personal observations" box under the tabs is always visible and is saved with your other answers, so a script
can regenerate this page without touching what you wrote.
