# Live retest of 2 January 2027: what was done

Built and tested on a local copy with made-up players and a clock that can be moved. The live site has not changed.

| Point | Result |
| --- | --- |
| 1. Saved status | **Done.** The line at the top, the match, the Save bar, the warning before leaving and the scores kept on the phone all count from one list. |
| 2. Next deadline | **Done.** Home, the league card and the league page say "Next pick locks", with the match and its kick-off. It moves on at each lock. |
| 3. National League | **Done.** The rule was already "your first saved score enters you". Now the page and the button say so. |
| 4. Wording | **Done.** The private result rule is shown when making, joining and sharing. "Only the picture" shares without the link. Recovery code is easier to find. Trophies say "3 people who predict". |
| 5. Accessibility | **Done where it can be checked here.** Each step number is given to screen readers once; the "1 1" came from how the tool lists one item. With the keyboard open, the teams, deadline and Save stay in view. |
| 6. Proof | **Done.** The nine scoring cases, equal weekends, corrections, ties, trophies, privacy and the exported pictures. |

## Not proved

- VoiceOver, TalkBack, a real iPhone or Android phone, and a real WhatsApp invite. Screen sizes and the keyboard were imitated.
- The live site, signed in.

## For the owner to decide

- The five decisions in `master-prompt-checklist.md` are still open. Nothing was built for them.
- Opening Share on an ended league makes its result link, even if it is never sent. Nobody has the link until a player sends it. This goes with decision 3.
- Cloudflare's analytics script is not in our code. It was not in the live front page when it was fetched on 2 January, though the audit saw it blocked. Only the owner can check the switch in Cloudflare. This is decision 5.
