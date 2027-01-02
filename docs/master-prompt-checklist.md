# Comeboard master prompt: what was done

2 January 2027. Built and tested on a local copy. The live site has not changed.

Done = built now. Already right = checked and kept. Your call = needs a decision. Not checked = nobody has proved it yet.

| Section | Result |
| --- | --- |
| 01 Brand and safety | **Already right.** Logo, colours, fonts and Ozibaba match the brand book. The live ComeboardQA account and its league were not touched. |
| 02 Saving predictions | **Done.** The false "Saved" was fixed in an earlier publish. Now each match says what is saved, what is not, and until when. Retry, Restore, Remove, two open tabs, lost internet and a closed tab are all covered. |
| 03 Right task first | **Done.** Home names the match that is left and its own deadline. Finish now goes straight to it. "5 of 5 saved" shows on Home and in the league. |
| 04 Times and invites | **Done.** "Join by" with the time zone, first kick-off under it, "Join league", "Sign up to join", "Preview league". Codes work in small letters and with spaces. Full and closed invites say why. |
| 05 Making a league | **Done.** New order, full list of picked matches, a check before creating, no double leagues, predictions first afterwards. One-on-one was already off. **Your call:** a three-player minimum. |
| 06 Login and privacy | **Done.** Rules shown before typing, errors stay on the form, recovery code can be saved as a file, privacy page updated. **Your call:** who can share a private league's result. |
| 07 Scoring | **Already right.** 5, 3, 1, 0, and 10 off at most. All nine examples pass. **Done:** the reason behind every point, and why one person is above another in a tie. |
| 08 National League | **Already right:** best 3 of 4, and the stronger weekend stays when two are equal. **Done:** "Your season" shows which weekend is left out and why, the next deadline, shorter tables on phones, clearer profile words. **Your call:** trophies and late corrections. |
| 09 Home page | **Done.** Two short guides, a new order, "No code? Find a league" on phones. |
| 10 Screens and speed | **Done.** 11 screen sizes, large text, keyboard. Nothing spills over and nothing typed in is hidden. **Not checked:** real phones, VoiceOver and TalkBack, the live site's speed. |
| 11 Testing | **Done** on a local copy, with the limits listed below. |

## Evidence

- `npm test`: 97 passed, 0 failed. 7 of them are new. There is no separate build, type check or lint in this project.
- Case A (two of five saved, then one changed) and Case B (all five saved, then one changed): 22 browser checks at phone size and 22 at computer size, all passed.
- Joining, signing up, logging in and creating a league: 8 browser checks passed at 360 by 640. That includes a league that fills up during sign-up and a double tap on Create.
- Screen sizes: 320x640, 360x640, 375x667, 390x844, 412x915, 430x932, 768x1024, 1024x768, 1440x900, 844x390 and 667x375, plus 360x740 and 390x844 with text at 150%.
- Speed on a slowed-down local copy, before and after: front page 2.6 s and 2.7 s, invite 2.4 s and 2.5 s, league 2.4 s and 2.5 s. Nothing jumps while loading (0.002 or less, and the limit is 0.10). The National League number went from 2.4 s to about 4 s because the tool now times a bigger block of text. The files arrive at the same time in both.

## Limits

- Everything ran on a local copy with made-up results. That is not proof from a live league.
- Real phones, screen readers, a real WhatsApp return and real emails were not tested.
- The analytics script is not in our code. It looks like a switch in Cloudflare, which was not checked.

## Decisions

1. Late corrections and trophies. A trophy is given within minutes of the last match. If the result is corrected later, the table changes but the trophy does not. Recommended: wait two hours before giving it.
2. First predictions are still accepted in the last 30 minutes, though the site says to save before then. Recommended: keep it, it is kinder to late players.
3. Any player can share a private league's result, and the link cannot be taken back. Recommended: only the creator can share it, and can switch it off.
4. Two people can play a league, but a trophy needs three. Recommended: keep that, and call leagues of two "practice".
5. Cloudflare's analytics. Recommended: leave it off. The site already counts visits.

Files changed: `public/app.js`, `public/style.css`, `public/words.js`, `public/index.html`, `public/privacy.html`, `public/sw.js`, `src/app.js`, `src/national.js`, `test/app.test.js`, `test/scoring-cases.json`.
