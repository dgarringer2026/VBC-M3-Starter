# Module 3 Playbook Submission — Service Request Portal

**Name:** Dan Garringer
**Live URL:** https://ephemeral-otter-f9a9e1.netlify.app
**Repo:** https://github.com/dgarringer2026/VBC-M3-Starter

## What I built

*3–5 plain-English sentences about what you built and who it's for. No jargon — write it the way you'd explain it to a coworker who doesn't code.*

I built the behind-the-scenes part of Morrowlane's Service Request Portal, a single web page where our Workplace Coordinators log client requests from Minneapolis, Chicago, Denver, and Austin. A coordinator fills in who's asking, where, what's wrong, and how urgent it is, and the request shows up at the top of a shared table that everyone sees. Each request's status can be moved from New to In Progress to Complete right in the table, and three counters at the top show how many requests are open, how many open ones are urgent, and how many were finished this month. The whole list can be downloaded as a spreadsheet file with one click. The app checks every submission before saving it and tells the coordinator in plain English what to fix, and requests are now kept safely online so they're still there after a refresh or a new release.

## Debug Log

*Document the bug you hit when your deployed site stopped behaving like your laptop. Fill in all five fields below. Keep it factual — what you saw, what you asked, what turned out to be true.*

**Symptom:** On my laptop, submitting the form saved the request and it appeared at the top of the table. On the live Netlify site, the table, the three tiles, and the Export CSV link all worked, but submitting a new request failed with the message "Could not save the request. Please try again." and nothing was added to the table.

**What I asked Claude:**

> On the deployed Netlify site (https://ephemeral-otter-f9a9e1.netlify.app), submitting a new request fails, but GET /api/requests, /api/summary and /api/export all work. Find out why the POST fails in production. Check whether it's trying to write to a local file (Netlify's filesystem is read-only at runtime) and whether the POST route is actually deployed as a Netlify Function. Fix it so new requests are saved to Netlify Blobs, and have the GET, summary and export endpoints read from the same store (seed it with the existing 22 requests). Make sure the form shows the server's error message if a save fails. Test with netlify dev, then commit and push so Netlify redeploys.

**Root cause:** The app saved new requests by writing them into a file inside the project folder. That works on my laptop, but on Netlify the code runs in a locked, read-only copy of the project that gets thrown away and recreated, so there's nowhere permanent to write. Netlify's function log showed the exact error: `EROFS: read-only file system, open '/var/task/data/requests.csv'`. The POST route *was* deployed and running as a Netlify Function; it just crashed the moment it tried to save. Reading worked because reading the starter file is allowed, which is why everything except submitting looked fine.

**Fix:** I had Claude move storage to Netlify Blobs, an online storage service that belongs to the site and survives every redeploy. Each request is saved as its own record, new ids are claimed in a way that two people submitting at the same moment can't overwrite each other, and the store is filled with the original 22 requests the first time it's empty. The table, tiles, export, and status dropdown all read from that same store. I also had the form show the server's actual error message instead of a generic "Could not reach the server". Claude tested it locally with `netlify dev` (including five submissions at the same moment), then committed and pushed so Netlify redeployed.

**Verification:** After the new deploy went live, I submitted real requests on the live site and refreshed the page. They were still there (ids 23, 24, and 25), at the top of the table, and the Open requests and Urgent open tiles went up by one each time. The CSV export included the new rows. Netlify's logs showed no server errors after the deploy.

## Test pass results

*Run all five checks against your live site and record what happened. "Result" is pass or fail plus what you actually saw. "Fix made" is what you changed, or "None needed."*

| # | Check | What I did | Result | Fix made |
|---|---|---|---|---|
| 1 | Valid entry | Submitted real requests on the live site (e.g. Dan Garringer, Minneapolis, "2nd Move in Checklist", Urgent), then refreshed. | **Pass.** Saved as ids 23–25 with status New, shown at the top of the table, still there after refresh; Open and Urgent open tiles each went up by one per request. | Storage moved from a local file to Netlify Blobs (see Debug Log); before that fix, every save failed. |
| 2 | Empty form | Sent the blank form (all four fields empty), and again with only spaces in the name and description. | **Pass.** Both rejected with "Requester name is required." (400); nothing saved. | None needed. |
| 3 | Duplicate-ish | Submitted "TEST Duplicate / Austin / TEST - Lobby light out on floor 2 / Low", then the same thing as "  test duplicate " with different capitalisation and a trailing space. | **Fail (by design gap).** Both saved as separate requests (ids 26 and 27, since deleted). Extra spaces were trimmed, but there's no duplicate detection. | None made; listed under Known limitations. |
| 4 | Absurd values | Tried a 501-character description, location "Paris", lowercase "austin", priority "Critical", priority sent as the number 5, and a 2,000-character requester name. | **Mostly pass.** All rejected with field-specific messages (e.g. "Description must be 500 characters or fewer (it's 501)."), **except** the 2,000-character name, which saved (id 28, since deleted) because names have no length limit. | None made yet; listed under Known limitations. |
| 5 | Hand-checked tile math | Counted the live requests by hand: statuses not Complete, open ones that are Urgent, and Complete ones in the newest request's month (Nov 2026). Compared with the tiles. Repeated after deleting the test rows from checks 3 and 4. | **Pass.** With 28 requests: 15 open / 5 urgent open / 0 completed this month. After removing the 3 test rows (25 requests): 12 / 5 / 0. Both times the tiles matched my count exactly. (With only the 22 starter requests it was 9 / 2 / 5, matching the README.) | None needed. |

## Known limitations

*Be honest. List 3–5 things your app can't do or doesn't protect against, one bullet each — the things you'd want a real user to know before trusting it.*

- **No login or audit trail.** Anyone with the link can submit requests or change any request's status, and the app doesn't record who changed what or when.
- **No duplicate protection.** Submitting the same request twice creates two separate entries (test 3).
- **No length limit on the requester name.** A 2,000-character name was accepted (test 4); a long name with no spaces would stretch the table off the screen.
- **Requests can't be edited or deleted in the app.** Fixing a typo (like a misspelled name) means deleting the record in Netlify's Blobs dashboard and resubmitting.
- **"Completed this month" follows the newest request's month, not today's.** As soon as the first request of a new month comes in, the tile resets to 0 even though plenty was completed the month before. Also, test or preview versions of the site share the same live data.

## Assessment

*Around 250 words, first person. Where did AI move fast for you? Describe one genuine almost-right moment — something that looked correct and wasn't — and how you caught it. What would you prompt differently next time?*

> **DRAFT — written by Claude from what happened in this session. Revise it in your own words before submitting.**

AI moved fastest on the parts that were clearly spelled out. Because the README described every endpoint's exact URL and data shape, Claude built the read side, the form saving, validation, status updates, and the CSV export in a handful of short conversations. The front end lit up without me touching it. It also checked its own work against the data, recounting the tile numbers by hand instead of trusting the code.

My genuine almost-right moment came right after the first deploy. Claude tested the live site and every check passed: the table loaded, the tiles were right, the export downloaded, and bad submissions were rejected with the correct messages. It looked finished. But none of those checks actually saved anything. The first time I submitted a real request myself, it failed. Netlify's logs showed the app was trying to write to a file on a read-only server. Everything that only *read* data worked, so the bug was invisible until someone did the one thing the app exists for. I caught it by using the site the way a coordinator would instead of trusting the green checkmarks.

Next time, I'd be more precise from the first prompt. My very first request named an endpoint and a data file from a different project (`/api/entries` and `entries.csv`), and Claude had to point out that this app uses `/api/requests`. I'd also tell Claude up front to include a real save-and-refresh on the live site in any deployment check, and to state which storage the deployed version uses. That would have surfaced the read-only problem before I found it by accident.
