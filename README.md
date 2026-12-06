# Kettle Workouts

A personal kettlebell workout app for Android. It's an installable web app: you add it to your home screen and it runs full screen like a normal app. Workouts are generated with the Claude API using your own key. Your profile, history and favorites are stored only on your phone.

## Put it on your phone

The app has to be served over HTTPS before Android will install it. GitHub Pages is free and the easiest option:

1. Create a new GitHub repository, for example `kettle-workouts`.
2. Upload everything inside the `app/` folder to the root of the repository.
3. In the repository, open **Settings › Pages**. Under Source, choose **Deploy from a branch**, pick `main` and `/ (root)`, then save.
4. After a minute the site is live at `https://<your-username>.github.io/kettle-workouts/`.
5. Open that address in Chrome on your phone. Tap **⋮ › Add to Home screen › Install**.

Netlify Drop (drag the `app` folder onto app.netlify.com/drop) works too.

## First run

1. Answer the three setup steps (bells, benchmarks, anything to avoid).
2. Open **Settings** (gear icon) and paste a Claude API key from console.anthropic.com. The default model is `claude-haiku-5-5`, which costs a fraction of a cent per generation. You can enter any model name in Settings.
3. Tap **Generate workout**.

The key is stored only on the phone and sent only to Anthropic. Data backups exported from Settings never include the key.

## How it works

- `app/js/exercises.js`: the exercise library (31 moves), plus **complexes** (2–6 moves chained into one rep, e.g. swing → clean → front rack squat → push press). The AI may only use exercises from this list, and only the ones allowed by your known moves and avoid list. Demo links open a YouTube search for the move.
- `app/js/ai.js`: builds the prompt and requires a structured (tool) response. The prompt includes your "How you train" notes, today's bells (home or gym), your last 10 days of workouts and runs, and your best carry-to-failure times. If any option fails validation, it makes one retry and sends the errors back.
- `app/js/logic.js`: validation (exercises, complexes, bells available at home or the gym, pairs, up to 20 sets, reps, rest, carries up to 5 minutes or to failure, whether EMOM work fits in a minute, duration within about 25% of the request), time estimates, summaries, carry records and weekly/monthly counts.
- `app/js/engine.js`: the workout player's state machine for regular sets, EMOM and AMRAP. It's timestamp-based, so pausing and screen hiccups don't drift the clock.
- `app/js/app.js`: the screens.
- `app/sw.js`: caches the app so a saved workout runs without signal. Generating new workouts needs a connection.

## Tests

Requires Node 22 and Playwright.

```
node --test tests/unit.test.js     # 29 logic tests
node tests/e2e.test.js             # 23 end-to-end checks in a phone-sized browser
```

The end-to-end test uses a fake Claude API and a controlled clock. It walks through setup, generating options, the preview, a full regular-sets workout with rest and pause, EMOM, AMRAP, the summary, history and favorites, reloading the page, and error handling.
