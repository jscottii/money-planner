# Money Planner

A household tax and cash-flow planner for 2027. It compares work setups (both on W-2, one out of work, 1099 plus W-2), estimates federal, California, payroll and self-employment taxes month by month, sizes quarterly estimated payments, and explains backdoor Roth, solo 401(k), S-corp, LLC, trusts, HSA and giving strategies against your own numbers.

Static site: plain HTML and JavaScript, hosted on GitHub Pages. Optional Supabase backend for sign-in and syncing one plan across a household.

## Tabs

Plan (2027 by month), Compare (scenarios), Future (giving room, retirement, college, home), Look back (accounts, past statements and pay slips, paycheck check, spending breakdown, habits, budgets), Import (pay slips and statements for the plan), Guide (strategies and editable tax figures), Settings.

## What runs where

- **Tax math, scenarios, CSV import:** in the browser.
- **Pay slips and PDF statements:** read in the browser for free (pdf.js for PDFs, Tesseract OCR for photos). Optional: your own Anthropic API key in Settings for layouts the free reader misses. The key is stored only in that browser.
- **Saving:** Supabase when configured and signed in (shared with everyone in the household); otherwise the browser's local storage. Settings has backup download and restore.

## Supabase

This copy uses the WFD Meals Supabase project, with every planner table prefixed `mp_` so nothing collides. Guest (anonymous) sign-ins are kept out of the planner tables.

## Set up Supabase from scratch (once)

1. Create a project at supabase.com (free tier is fine).
2. SQL Editor > New query > paste `supabase/schema.sql` > Run.
3. Authentication > URL Configuration: set Site URL to the GitHub Pages address (for example `https://jscottii.github.io/money-planner/`) and add it to Redirect URLs.
4. Project Settings > API: copy the Project URL and the anon public key into `js/config.js`.

The anon key is meant to be public. Row-level security in the schema limits every table to members of the household.

## Add your spouse

Settings > Household > Invite by email. When they create an account with that email, they join your household and see the same plan.

## Deploy

Push to GitHub, then Settings > Pages > Deploy from branch > `main` / root.

When you push changes, bump `version` in `js/config.js` (patch number for small tweaks).

## Tests

```
node --test tests/engine.test.js tests/readers.test.js tests/history.test.js
```

## Tax figures

Federal: 2027 IRS inflation adjustments. California: 2026 rate schedule until FTB publishes 2027. All figures live at the top of `js/engine.js`. Results are planning estimates, not tax advice.
