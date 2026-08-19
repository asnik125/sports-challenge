# Sports Challenge — Tournament Scoring Rules v0.7.0

## Approved rules

1. A correct pick earns **1 point**.
2. A wrong pick earns **0 points**.
3. A missed pick earns **0 points**.
4. Registration never closes. A player may join at any time and immediately submit picks for games that have not started.
5. Any completed/scorable game without a submitted pick is shown as **Missed**, regardless of why it was missed (late registration, forgotten week, vacation, etc.).
6. **Points = Correct Picks** and Points are the primary standings score.
7. **Accuracy = Correct Picks / Picks Made × 100**. Missed games are not counted as wrong picks for Accuracy.
8. **Participation = Picks Made / Games Played × 100**.
9. Standings tie-break order is **Points → Picks Made → Accuracy**.
10. Tied games are not scorable and are excluded from Points, Accuracy, Participation and Missed calculations.

## UI

Before Login/Register, show only a short description of the game.
After authentication, **Rules** is a permanent top-navigation destination containing the full gameplay and scoring explanation. Standings displays Points, Correct, Wrong, Missed, Picks Made, Accuracy and Participation and links back to Rules for explanation.

## Player-facing Rules UX
- Rules are a permanent authenticated navigation destination (`/rules`).
- A newly created player profile starts with `rulesShown: false` and is routed to Rules on the first authenticated visit.
- Opening Rules automatically records `rulesShown: true`; acknowledgement is deliberately non-blocking.
- Subsequent logins route to Picks.
- Existing pre-feature profiles without the field are treated as already onboarded and are not unexpectedly redirected.
