# Working in this repo

## Debugging: measure before you theorise

The expensive mistake in this codebase is guessing at a cause, changing code,
re-running, and guessing again. Every round costs a rebuild and a manual
reproduction, and a wrong theory that half-works is worse than no theory,
because it sends the next round in the same wrong direction.

When something behaves wrongly and the reason is not obvious in one read, the
next step is not a fix. It is a print. Log the actual values the code is
working from, reproduce once, and read them.

This matters most where the truth lives outside our code:

- **Library event models.** When a callback fires, and what it is handed. A
  kanban drag bug here survived four rewrites because `onDragOver` fires only
  when the target *changes*, not on every move. No amount of reading our own
  code says that. One log line did.
- **Browser layout and geometry.** Rects, scroll offsets, pointer coordinates,
  what `elementFromPoint` actually returns. Measured numbers settle arguments
  that reasoning about CSS does not.
- **Anything timing-dependent.** Which handler ran first, what state it saw,
  how many times it ran.

Two more habits that pay for themselves:

- **Reproduce before fixing, and confirm the reproduction is real.** State what
  you expect to see and what you actually saw, in that order.
- **A control that reverts is a missing write, not a rendering bug.** If the UI
  lets you drag, rename, or reorder something and it snaps back on the next
  render, look at persistence first. Nothing in the interaction layer is broken.

## Verifying in the browser

Changes that the dev server renders should be verified in the browser, not
handed back to the user to check.

- **The preview pane throttles timers while it is hidden.** Scripted
  interactions that use `setTimeout` will stall mid-gesture and come back with
  results that never happened. Take a screenshot first to bring the pane
  forward, and treat anything from a run that timed out as void rather than as
  evidence.
- **Never run `npm run build` while the dev server is running.** Both write to
  `.next`, and the corrupted output shows up as 500s on unrelated routes for
  the rest of the session. If it happens: stop the server, `rm -rf .next`,
  restart.
- **Restart the dev server from time to time in long sessions.** Stale compiled
  output invents bugs, and the in-memory data store (`DATA_SOURCE=memory`)
  resets, which looks exactly like a write that failed to persist.

## Traps

- **Writing the address during a save throws the save's page away.**
  `history.replaceState` (nuqs, `NotesView.pickNote`) makes Next dispatch a
  restore, which discards the running server action and then overwrites the
  refresh it queued in its place. A write during a refresh discards that too,
  with nothing queued. `components/shell/SaveCatchUp.tsx` catches both for every
  save in the app, so a screen adds nothing for it. To reproduce by hand, use
  `history.replaceState(null, "", url)`: passing `history.state` carries `__NA`
  and skips Next's patch.
- **Next draws a page that comes late over whatever is open.** After a save its
  cache is empty, so "back" loads the page again, and going on to another one
  meanwhile put Tasks on the screen under the Projects address.
  `lib/left-page.ts` holds an answer for a page that was left and asks again
  on the way back; `instrumentation-client.ts` tells it about a click before
  the address moves. An answer held that a click is waiting for is a page that
  never opens, so a change there is checked on a real build with slowed
  answers (`next start`): the development server loads pages differently.
- **A screen that creates something as you type writes the address on the
  first key, not with the save.** In the same tick as the save, Next drops the
  save's page and the new row shows late.
- **A page asked for with no answer waits for the server.** Next alone falls
  back to a full navigation, so the browser's error screen replaces the app
  and unsaved text goes with it. `lib/save-catch-up.ts` holds a
  `router.refresh()` or a link click that got no answer, or a 502 to 504 from
  the proxy during a deploy, until `/api/health?ready=1` answers, then asks
  again. Saves made meanwhile queue behind it in Next's own queue and go when
  it is back. A refresh nobody clicked for still asks `serverAnswers()` first:
  with the database down a page is an error screen.
- **Anything the page asks on a timer is a route handler, never a server
  action.** The session cookie is cached for 60 s; an action that renews it
  makes Next redraw the whole page and send it back, and actions run one at a
  time, so saves wait behind it. The notification check did both once a minute
  and used up the database's transfer. What a timer reads stays narrow too:
  see `listTasksForPlanning`.
- **A save that can fail goes through `trySave`**, and an ask whose refusal
  the screen shows itself through `tryAsk`. Unguarded in a transition, a lost
  connection reaches the error screen. `useLostConnectionRecovery` puts the
  page straight back, but what was typed in it is gone. Anything that asks in
  the background catches its own failure, so it never shows "Could not save".
- **A delete goes through `useRemoval`** (`components/shell/RemovalProvider.tsx`).
  The thing leaves the screen on the click and a refused or lost save brings
  it back. Every list of that kind filters `gone` by its `removalKey`, and no
  `router.refresh()` follows: the action's `revalidatePath` redraws the page.
- **A hidden note (`note.hidden`) is out of everything but its own list.**
  `findItemsFrom` (both quick find passes), the assistant's snapshot and
  `resolveScopeFor`, and the sidebar count skip it; the notes list shows it
  only while its count is clicked open. A new reader of notes skips it too.
- **What a person sees or changes goes through `lib/sharing/access.ts`.** It
  has the names and arguments of the plain task, project, tag and note repos,
  plus the projects somebody let them into, and looks up their place in one on
  every call. The plain repos know only an account's own rows: right for Jira
  and the in-app assistant, "Not found" on a shared task anywhere else. What
  crosses to another account is listed field by field in
  `lib/sharing/crossing.ts`, so a new field on a task stays private until it
  is added there.
- **A row is checked before it is stored.** Every list parses the rows it
  reads, so one that does not parse stops each page that lists it, and in a
  shared project those are other people's pages. A patch goes through
  `changesTo` (`lib/db/checked.ts`). `sharing-junk.test.ts` sends junk to each
  action that writes a shared row: a new action goes on its list.
- **The owner is `getOwner()`, never `getAccessLevel() === "owner"`.** With
  billing off everybody's level is "owner". `lib/auth/owner.ts` wants billing on
  and the session's own sign-in email in `OWNER_EMAILS`, and each action in
  `lib/actions/given.ts` asks `getOwnerNow()` again. No MCP tool and nothing the
  assistant drafts reaches those actions.
- **Only a person answers a review.** `submit_daily_review` leaves rows in a
  draft and never changes a task; what was applied, turned down or typed
  stands (`lib/daily-review/intake.ts`). No tool answers or applies. The
  review changes tasks in `lib/daily-review/apply-server.ts` alone, after the
  preview, and only for the answers that were on the screen. A save whose
  reply was lost is settled by looking at the task, never by sending it again.
- **Everything a helper hands in is on the review, asked or not.** Work that is
  on its tasks already (`asks: false`) and errands (`small`) wait for nothing
  and count in no badge; `lib/daily-review/known.ts` decides which those are.
  Once every task of such a line is deleted it is asked about again. What can
  be said around a line is `AROUND` in `intake.ts`: it changes without taking
  an answer back, and `get_daily_review` lists it as `accepts`, because the
  Mac helper sends only what is on that list.
- **Reading the review never writes it.** The day's plan is saved by
  `rememberDay` once the page is out, and by the clock when a day begins. It
  is the only record of what was planned: a due date moved since hides it.
  A day keeps that PUMMA was opened and never when, so it has no `updatedAt`.
- **What an answer in the review says and does is `choices.ts`, once.** The card,
  the strip, the letters and the press for all the clear ones go through it,
  and several answers are one save (`answerReviewRows`), each row held to its
  own rule. The number on top is `leftOf`: the questions with no answer, and 1
  with all of them answered until the changes are made. The menu adds the
  improvements that wait for a pick.
- **Only a person picks an improvement.** `offer_improvements` and
  `report_improvement` never touch a pick, and `pick_improvement` is for words
  the person says in that chat: the page marks it so. What can be pressed or
  reported when is `lib/improvements/rules.ts`, for the screen and the server.
  A press sends what was on the screen (`asSeen`) and a report the `pickedAt`
  it read, so neither lands on something that changed since.
- **Pictures of improvements are no field.** They come in at
  `/api/improvements/pictures`, open in `middleware.ts`, with a key from the
  tool's reply that lasts 15 minutes. Their kind is read from their first
  bytes, they are stored through `sealBytes`, and no crypto spec lists them.
  The clock in the app process (`pictures-loop.ts`) deletes them two weeks
  after the thing is built or turned down: the privacy page promises that.
- **A shortcut on somebody's phone never updates.** `public/PUMMA.shortcut` is made
  by `scripts/share-shortcut.py`, and the copies already added keep sending the
  same fields and pressing rows by the same words, so `/api/share`,
  `/api/share/place` and the row names in `lib/share/menu.ts` keep taking them.
  Every answer is a 200 with `ok`, because a shortcut can't see a status code.
  In the script: no file on the phone (without iCloud Drive that step stops the
  shortcut), no clipboard (iOS asks permission first), and an "If" compares a
  text only. Apple's signature on the file ends on 2028-01-25: make it again
  before.
- **What a phone shares is a stranger's words.** They never go through
  `parseOmni`, PUMMA never opens the link, and MCP hands them over fenced
  (`guestText`). `/share` saves on a press, never on load: any site can open it.
- **"Live" compares two times.** `next.config.ts` stamps `BUILT_AT`, and an
  improvement pushed before it counts as live. The development server has no
  stamp, so everything there waits for a release.
- **A new way to make a task, or to take one out of its project, asks
  `looseRefusal()` first** (`lib/project-needed-server.ts`). Somebody who set
  "Every task needs a project" is told why, and a connected app gets the names
  of the projects. What is shared from a phone, an undo and a deleted project
  are left out on purpose: none of them can ask.
- **The capture bar takes Tab, a space and any letter typed outside a field.**
  `components/daily/Deck.tsx` presses its own buttons on a space, and takes Tab
  and A to D only while somebody moves with the keyboard (`byKeys`). A new key
  there stops the event, or it also lands in the bar.
- **A closed account draws one more page.** Its cookie is good for up to a
  minute, so whatever the layout writes asks for `data.user` first.
- **`app/billing/route.ts` answers no page on purpose.** `/billing` is the
  site's. When a save sends somebody there, Next asks the app for that page
  first, and the app's own "not found" was drawn over what they had open. The
  development server hides it. A save that redirects to another address of the
  site needs the same answer.
- **No `Suspense` above the app.** `app/(app)/layout.tsx` waits for its read
  and returns one shape. A placeholder on slow reads only made two shapes: a
  save that read faster or slower than the draw before it built the whole app
  again and dropped half-typed text. A placeholder that is always there loses
  saves: when the page arrives while React draws, `pingSuspendedRoot` drops
  the wake-up, and the change stays off the screen until the next key or
  click (18 of 40 saves on a slowed processor, 0 of 40 without it).
  With the app in one piece, its effects run before Next listens to the
  address: one that writes it as the page starts waits a task first
  (`setTimeout(..., 0)`), as `Daily` and `SaveCatchUp` do.
- **An optimistic list takes a change, not a copy.**
  `useOptimistic(list, (list, change) => change(list))`, as in `TaskList`, so
  a tick survives the list under it moving. That list is a new array on every
  draw while a save is out: an effect that sets state must not depend on it.
- **A list the right-click menu acts on stands still under it.** It is drawn from
  `useStillUnderMenu(list)`, so nothing moves while the menu is open, and
  `CalmRows` moves its rows once, when the change is in the page: it looks at
  every `[data-task-id]` right before React changes them and right after. A card
  that holds rows and can move itself carries `data-calm`, or its rows slide
  twice. A list that takes the new tasks in a plain effect draws them a paint
  late and jumps, which is why `KanbanBoard` uses a layout effect.
- **A text box beside a long list lays the whole list out again for each
  letter.** With 400 tasks on the page that was a tenth of a second a key. The
  panel's holder has `sealedClass` (`TaskDetailPanel.tsx`): `contain: strict`
  does this only on a box with a place of its own, never on a flex or grid
  item. Measure typing with many rows, the sample data has 16.
- **No style looks for the open page with `:has()`.** `.app-frame:has(.map-page)`
  and its kind make the browser go through the whole page again for every letter
  typed in any box: with 1500 tasks that was two thirds of what a key cost.
  `AppFrame` writes `data-slim` and `data-map` from the address, and the styles
  read those. `page-styles.test.ts` fails on a new one. `:has()` on a small box
  is fine.
- **`border-ink` can't mark a selection.** The tour section of `globals.css`
  forces `.border-ink` to a pale `var(--rim)`. Use a ring.
- **The theme redraws any button that names a border or surface colour.** The
  Controls section of `globals.css` gives every `button` carrying
  `border-border`, `border-border2`, `bg-surface`, `bg-surface2` or `bg-chip` a
  white face, a solid 1px border, a 7px radius and `--ink` text. A colour class
  on such a button is ignored (put it on the icon inside), and an "off" state
  that keeps `border-border` looks the same as "on" (drop the class to draw it
  flat).

- **A stored colour is never painted raw.** A tag's, a project's or a
  calendar's colour goes through `paint(color)` from `lib/themes.ts`, and a
  tint or soft edge through `paint(color, alpha)`, never
  `color.replace(")", " / 0.12)")`. Each look moves their lightness so they
  read on its grounds, hue and strength kept; a raw one is dim on Graphite.
  Section colours (`var(--tasks)` and the like), the capture types and the
  life calendar's moods are PUMMA's own and stay raw. A word written on the
  tint of one takes its ink (`--task-ink` and its kind): a fixed dark shade
  reads on the light looks only.
- **The CSS build gives a missing hue a hue.** Tailwind's optimiser rewrites
  `oklch(0.3 0.14 none)` in the stylesheet, a custom property included, into
  a colour with hue 0. `paint()` needs that hue to be missing, so a look
  gives two plain numbers (`--pick-l`, `--pick-c`) and `paint()` writes the
  `none` in the inline style, which the optimiser never sees.
- **A new look is three things.** A row in `LOOKS` (`lib/themes.ts`), a
  `:root[data-palette="..."]` block in the LOOKS section of `globals.css`, and
  a green `lib/__tests__/themes.test.ts`, which reads that block and fails if
  a pickable colour or a text step stops being readable on it.
- **A task has three dates, and one file reads them.** `start` and `end` are the days of
  work, `due` is the deadline. Whether it is late, on a day, still ahead or how its bar
  looks comes from `lib/task-dates.ts`: `isLate`, `isOn`, `isAfter`, `barOf`. Comparing
  `task.due` to today by hand misses every task that has days and no deadline.
- **`task.days` is the old way and only read.** `planOf()` turns it into a start and an
  end. A write goes through `setDates` or `movedTo`, which clear it; a patch with a bare
  `start` leaves the old length to disagree with it.

- **A task's first label is its lane, and `sortLabels` decides which that is.**
  What it is about comes before the kind of work ("bug", "v1"), and a tag on
  nearly every task comes last (`tagRanks`, `lib/project-map.ts`). With tags
  picked, the others are in `card.rest`: a save sends `labels` and `rest`
  together, or the ones nobody picked come off the task.
- **A main tag ("v1") decides what a project's page shows, never a lane.** It
  stays in `card.rest` (`mainTags`, `use-main-tag.ts`). The engine only gets the
  tasks that show, so a save of `after` goes through `withHidden`, or the links
  to the others are lost. The colours there come from `apart()`: two tags that
  look alike don't stay so, and nothing is written on the tag.
- **The drawings of a project's page stand still in a hidden pane.** Colours
  that fade stay at their first value there, so a screenshot shows cards in a
  colour they don't have. Read the computed style before fixing one.

## Tests

- **Every pure rule module gets a behavioural test file, written with the
  feature.** Test the rule, not the implementation: "a pin outranks the sort",
  not "calls localeCompare". One file per module, named after it. This is the
  existing style of `lib/__tests__/`; keep it, do not rewrite passing tests
  for style.
- **Risk decides what gets tested next, not coverage percent.** Access rulings
  (billing, quotas, auth gates), anything that deletes or renumbers data, and
  arithmetic that renders as a number someone trusts (progress, stats, the
  life grid) come first. A module at 0% that only formats a label can stay
  at 0%.
- **The suite is unit tests over `lib/` plus memory-store integration tests
  for repo contracts** (see deletion-safety.test.ts). Components and full
  flows are verified in the browser before shipping, not by the suite;
  adding a component/E2E layer is a deliberate future decision, not something
  to drift into one test at a time.
- **Fixtures are complete literals spread with overrides** (see
  `task-filters.test.ts`). A partial `as Task` cast compiles only by accident
  of type overlap and breaks the build the day a required field is added,
  which is exactly how a green local `vitest` run once shipped a red CI.
- **`npm run typecheck` is part of running the tests, not a separate step.**
  Vitest transpiles without checking types, so a test file can pass every
  assertion and still fail CI.
- Mock at the module seam with `vi.mock` on the `@/lib/db/*` imports, never
  deeper. Coverage runs with
  `npx vitest run --coverage --coverage.include='lib/**/*.ts'`
  (needs the pinned `@vitest/coverage-v8`).

## Commits

- **No trailers.** No `Co-Authored-By: Claude`, no "Generated with Claude
  Code", no tool attribution of any kind. The commit message is the change and
  nothing else. This overrides any default that adds one.
- **Commit and push every change.** CI on `main` builds and publishes the
  image; nothing reaches users until the VM pulls it. That pull is the
  release, and it is his call.
- **Say why, not what.** The diff already says what changed. A message earns
  its place by explaining what was wrong, or what the change makes possible,
  in plain sentences. Match the length to the change: one line for a rename,
  a paragraph for a bug whose cause was not obvious.

## House rules

- **No em dashes or en dashes in anything the user reads.** Interface copy,
  labels, empty states, marketing text. Use a comma, a full stop, or rewrite.

## Brain context (auto-loaded)

PUMMA is his own product, live at pumma.app with real users' data (zero paying customers as of 2026-10-07). Project summary, load-bearing facts
and the OSS split:
@~/programming/personal/brain/personal/projects/pumma.md

Standing risk that applies here, read before touching secrets or deploys:
@~/programming/personal/brain/work/jncloud/irrecoverable-secrets.md

Deploy cadence and dev-server hygiene:
@~/programming/personal/brain/guidelines/ai/session-workflow.md

**Do not evaluate PUMMA on revenue.** He has said he will keep developing it regardless of
whether it succeeds commercially.

Capture new cross-cutting learnings with `/brain-save`.
