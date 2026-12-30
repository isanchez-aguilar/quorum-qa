# UI detail checks

A catalogue of small visual and interaction defects that **tests, type checks and
a quick glance at a screenshot all let through**, and that a real user notices on
the first day. Each one was found by hand on a real product (a mobile app and its
web twin). The point of this file is to turn them into checks that run before a
human has to look.

Everything here is a pattern. The product's code is not here, and every example
is synthetic.

## Why these slip through

- **A token assertion is not a pixel.** A test that says "the bar uses the glass
  colour token" passes while the bar paints a ghost rectangle. Worse, it pins
  the bug: the day someone fixes it, the test fails.
- **A full-frame screenshot hides 2-pixel problems.** A reviewer, human or model,
  scans for layout and misses a 12 px band or a 2 px height change. Cropping the
  edges and zooming 2x finds them.
- **A state is only seen if it is forced.** Loading, disabled, error, empty,
  forbidden, long text and large fonts never appear in a happy-path run.
- **One theme, one device.** Defects live in the other theme, on the tablet, or
  under the gesture-navigation inset.

## How to read the catalogue

| Field | Meaning |
|---|---|
| **Symptom** | What the user sees. |
| **Cause** | The usual code reason, so a linter can look for it. |
| **Detect** | The cheapest reliable way, tiered below. |
| **Pass** | An objective criterion, so a run can fail. |

### Detection tiers (cheapest first)

| Tier | What | Cost |
|---|---|---|
| **T0 static** | AST or text rules over the diff: a risky style combination, a component used without a required prop. | free |
| **T1 probe** | Measure the running app: bounding boxes in two states, pixel rows in a screenshot, contrast maths, a network response. Deterministic, no model. | free |
| **T2 visual model** | A vision model reviews **crops** of the screenshots (bars, edges, buttons) with a checklist, both themes, phone and tablet. Its findings are verified against T1 numbers. | tokens |
| **T3 human** | Taste and brand: whether it feels right. Only after T0 to T2 are clean. | the owner's time |

A defect found at T3 that a T0 or T1 rule could have caught is a **missing
rule**: add it here.

---

## A. Layout stability

### UI-01 The loading state changes the size of the control
- **Symptom:** a primary button grows a few pixels taller when its spinner
  appears (and shrinks back), so everything below it jumps. Related: a label swap
  ("Sign in" to "Signing in...") changes a non-full-width button's width.
- **Cause:** the spinner is taller than the label's line box, inside a container
  with `minHeight` and padding but no fixed height; or the spinner is added next
  to the label instead of reserving a slot.
- **Detect:** T1: measure the control's bounding box idle, then in its busy state
  (force `loading`), compare. T0: a spinner component rendered conditionally
  inside a button with no fixed-size slot.
- **Pass:** height delta <= 0.5 px; width delta = 0 for full-width and
  fixed-width buttons; for content-width buttons, the delta is only the label's.

### UI-02 Placeholder and skeleton heights differ from the content
- **Symptom:** the page jumps when the data arrives.
- **Detect:** T1: measure the container before and after the data resolves.
- **Pass:** cumulative layout shift of the region <= 0.02 (web); no visible jump
  (mobile: delta <= 2 px).

### UI-03 Helper and error text reflows the form
- **Symptom:** a validation message appears and pushes the primary button down.
- **Detect:** T1: bounding box of the submit button with and without an error.
- **Pass:** either the line is reserved (no delta) or the shift is intended and
  reviewed.

### UI-04 A toast or snackbar covers or pushes the primary action
- **Detect:** T1/T2: force the toast; check it does not overlap the last visible
  action or the keyboard.

## B. Surfaces, colour and insets

### UI-05 Translucent background plus elevation draws a ghost shadow (Android)
- **Symptom:** a bar or card has a lighter inner rectangle with a soft edge above
  it; the shadow shows **through** the see-through fill.
- **Cause:** `backgroundColor` with alpha < 1 on an element that also has
  `elevation` or a shadow, often inherited from a navigator's default
  (for example a tab bar with `elevation: 8`).
- **Detect:** T0: translucent fill and elevation on the same element, including
  library defaults. T1: sample one pixel row across the width of the bar region.
- **Pass:** row uniform within +/-2 per channel; no alpha < 1 fill on an
  elevated surface.

### UI-06 The system-inset strip does not match the bar above it
- **Symptom:** the strip under the gesture-navigation handle is another shade
  (lighter or darker) than the bar, or is inset from the sides.
- **Detect:** T1: sample the bottom-most row at x = 0, W/2, W-1 and the bar row
  just above.
- **Pass:** all within +/-2.

### UI-07 Double safe-area: a dead band under the content
- **Symptom:** cards are hard-clipped a few dozen pixels above a bar, leaving a
  strip of page colour with no content. It is exactly the bottom inset.
- **Cause:** a screen wraps its content in a safe-area view that includes the
  bottom edge, inside a navigator whose bar already accounts for it.
- **Detect:** T0: a safe-area view with default edges inside a tab or stack that
  has its own bar. T1: scroll to the end; measure the gap between the last
  content pixel row and the bar.
- **Pass:** content scrolls under or flush to the bar (gap 0 while scrolling,
  then the intended end padding).

### UI-08 Theme parity
- **Symptom:** a screen is fine in one theme and unreadable, borderless or
  glaring in the other.
- **Detect:** T0: hard-coded colours outside the token set. T1: contrast maths
  per text/background pair in both themes. T2: screenshots of every screen in
  both themes.
- **Pass:** AA contrast for text (4.5:1 body, 3:1 large and for UI controls); no
  literal colour values; borders visible in both themes.

### UI-09 Disabled and muted states are too faint
- **Detect:** T1: contrast of the label **after** the disabled opacity is applied.
- **Pass:** disabled text >= 3:1, and still distinguishable from enabled.

## C. Touch and input

### UI-10 Touch targets
- **Detect:** T1: bounding box of every pressable, including icon buttons, chips,
  badges and the controls inside list rows.
- **Pass:** >= 44 x 44 pt (iOS) / 48 x 48 dp (Android) including padding.

### UI-11 Keyboard
- **Symptom:** the focused field or the sticky action is hidden behind the
  keyboard; the wrong keyboard type; "next" does not move to the next field.
- **Detect:** T1: focus each field with the keyboard up and check it is inside
  the visible viewport. T0: numeric fields without a numeric keyboard type.

### UI-12 Double submit
- **Symptom:** pressing Enter twice, or tapping fast, sends two requests.
- **Detect:** T1: fire the action twice within 100 ms against a slow stub and
  count requests.
- **Pass:** exactly one request; the control exposes a busy state.
- **Seen in the wild:** a creation sheet that stays open until the server
  answers had no in-flight guard; one tap on «Save» left two records and a
  balance higher by the amount twice. Unit tests of the sheet never tapped
  twice; a functional pass (create, then count what exists) found it at once.
  The guard must be a **ref**, not state: two taps inside one frame both read
  the state as «not submitting».
- **Seen again, in sheets that DID have a `saving` state:** three quick taps on
  «Register» made three cash withdrawals; three taps on «Yes, cancel» sent three
  cancel requests and the second answered «already cancelled» as an error dialog
  AFTER the first had succeeded. Fixing one sheet is not the fix: grep every
  confirm/submit handler for `if (saving) return` as its only guard, and add a
  press lock on the shared button as belt and braces (ignore a second press
  inside ~600 ms; make it zero in tests so suites stay deterministic).
- **Test:** drive it on the real build with `input tap X Y; input tap X Y; input
  tap X Y` in ONE adb call (separate calls are too slow to race), then count.

### UI-13 Accessible names and states
- **Detect:** T0: an icon-only pressable without an accessible label; a badge
  count not announced; a busy control without the busy state.

## D. Text and numbers

### UI-14 Truncation, long values, large fonts
- **Detect:** T1: render with the longest realistic name, the widest amount for
  the narrowest supported width (for example a 7-digit amount with cents on a
  360 dp phone), and font scale 1.3 and 2.0.
- **Pass:** no unintended ellipsis on a primary value; nothing overlaps; tab
  labels fit at the maximum tab count.

### UI-15 Copy consistency
- **Detect:** T0/T2: the busy label's tense and wording match the product
  glossary ("Signing in..." vs "Loading..." for the same action); no technical
  error text shown to the user.

### UI-16 Zero, empty, negative and dates
- **Detect:** T1: zero amounts, empty lists, negative values, a date at 23:30
  local time versus UTC.

## E. Responsive

### UI-17 Tablet and landscape
- **Symptom:** a sticky bar stretches the full width; a column is 1200 px wide;
  a floating action button overlaps the last row; a KPI row wraps badly.
- **Detect:** T2/T1: tablet portrait and landscape screenshots; max content
  width.

### UI-18 The last item is reachable
- **Detect:** T1: scroll to the end; the last item's bottom edge must be above
  the floating action button and sticky bars.
- **Pass:** bottom padding >= action height + margin.

### UI-19 Small phones, notches and cutouts
- **Detect:** T1: 320-360 dp width; a display cutout; nothing under the status bar.

## F. State coverage

### UI-20 Every screen has all its states
- **States:** loading, empty, error, offline, forbidden (403).
- **Detect:** T1: force each state from a stub and screenshot it.
- **Pass:** each renders a real UI, not a blank page or a raw error.

### UI-21 Hiding in the UI is not redaction
- **Symptom:** a role is not meant to see a value (cost, margin), the control is
  hidden, but the value is still in the network response, the exported file or a
  local cache.
- **Detect:** T1: sign in as the restricted role and **grep the responses and
  exports** for the field, not just the DOM.
- **Pass:** the value is absent from the payload; the UI never fires the
  requests that would answer 403; no error toast for a card the role was never
  meant to have.

### UI-21b An optimistic permission default is a leak for data
- **Symptom:** a client assumes «allowed» while the role is still loading (so a
  button does not blink), and for one beat draws a cost, or requests an endpoint
  that exists only for people who may see costs.
- **Detect:** T1: hold the role request open (stub it pending) and screenshot /
  list the requests fired. T0: a permission helper with an «unknown → allow»
  branch that is also used for data, not just for controls.
- **Pass:** controls may be optimistic; data-gating permissions are denied until
  the role is known, and no restricted request fires while pending.

### UI-21c A permission that resolves late must not erase what it hides
- **Symptom:** a form is seeded while a field is hidden (empty); the permission
  arrives and the field appears, still empty; the next save sends «null» and
  erases the stored value the person never saw.
- **Detect:** T1: mount the form with the permission denied, flip it to granted,
  save an unrelated field, assert the payload does not carry the field (or
  carries the stored value). Also granted → denied.
- **Pass:** a hidden field is never sent; when it appears it is reseeded from
  the stored value; absent is never serialised as null.

### UI-22 Stale state after a role, permission or account change
- **Detect:** T1: change the permission, refresh, check caches, drafts and
  persisted forms do not keep the old data.

## G. Motion

### UI-23 Spinners and animation
- **Detect:** T1: reduced-motion setting honoured; a spinner that never stops
  after a failed request; an animation that restarts on every re-render.

## H. Web specifics

### UI-24 Focus, hover, zoom, autofill
- **Detect:** T1: a visible focus ring on every interactive element; 200% zoom
  without horizontal scroll; browser autofill does not recolour inputs to an
  unreadable pair; a `<button>` paints its own text colour.

## I. Platform specifics (native)

### UI-25 Back and status bar
- **Detect:** T1: the system back gesture from every screen and sheet; status bar
  style matches the theme (light icons on dark, dark on light).

### UI-26 A sheet footer is a row: wrappers collapse
- **Symptom:** the action buttons of a bottom sheet render as empty squares or a
  sliver; the sheet "works" in unit tests because nothing measures width.
- **Cause:** the footer slot is a **row** container. A feature that wraps its
  buttons in its own View with no `flex: 1` (or full width) makes that View only
  as wide as its content, so the buttons, which are `flex: 1`, collapse. It
  shipped in three sheets before anyone looked.
- **Detect:** T0: a source guard. For every sheet footer whose first child is a
  styled wrapper, the style must contain `flex: 1`, `width: "100%"` or
  `alignSelf: "stretch"`; assert the scan found more than a handful of footers
  so a regex that matches nothing cannot pass; include a fixture that fails.
  T1: open every sheet at tablet width and look at the footer.

## K. Page grid and words

UI-27, UI-28, UI-30, UI-32 and UI-33 are automated for web apps by `runtime.layout`
(see [REFERENCE.md](REFERENCE.md)).

### UI-27 A word is split across lines
- **Symptom:** a page title reads "Invent / ory", or one letter per line.
- **Cause:** the title shares a row with buttons that cannot shrink, so all the
  shrinking falls on the text. Equal-width tabs do the same to the longest label:
  each tab gets a third of the row, whatever its word needs.
- **Detect:** T1: at each width, measure every word with a text range; its boxes
  must sit on one line. Skip emails, links, codes and scripts without spaces.
- **Pass:** no word is split at any supported width. Move the actions to their own
  row, size tabs by their content, or drop decorative icons on the narrowest phone.

### UI-28 The page scrolls sideways, or text is cut without an ellipsis
- **Detect:** T1: at each width, the document is no wider than the viewport, and
  no element that hides its overflow holds wider text without an ellipsis.

### UI-29 The side margin is spelled per screen
- **Symptom:** moving between tabs, the title jumps a few pixels; a header does
  not line up with the list below it.
- **Cause:** each screen writes its own padding (12, 14, 16, 18, 20).
- **Detect:** T0: one token for the page margin and a source guard that fails on a
  number in the horizontal padding of a header, list or page container. T1:
  compare the left edge of the header and the content on every screen.

### UI-30 A block sits a few pixels off its column
- **Symptom:** one card starts 4 px to the right of its siblings.
- **Detect:** T1: in a vertical stack, most children share a left edge; flag a
  child 1.5-8 px away. A larger offset is a deliberate indent; equal margins mean
  a centred block.

### UI-31 A bare icon hangs off the margin
- **Symptom:** the back arrow looks indented although its box is on the margin,
  because the touch target pads the glyph.
- **Detect:** T2: crop the header's left edge and compare the visible glyph, not
  the box, with the title below.
- **Pass:** a negative margin equal to the icon's inner padding.

### UI-32 A heading loses a word
- **Symptom:** "Point of sale" reads "Point of" on a small phone.
- **Cause:** a one-line title that ends in an ellipsis, is clamped, or asks the
  system to shrink the text until it fits. Shrinking has a floor and may round
  badly; past it the last word disappears, sometimes with no ellipsis.
- **Detect:** T1: at each width, no heading is wider or taller than its box.
  T0 in native apps: list one-line headings that shrink to fit beside buttons.
  T2: look at the drawn title (V-14).
- **Pass:** the title keeps its own width and its neighbours wrap or drop their
  text. Fix it in the shared button, not in each screen: the same button had
  crushed the titles of several.

### UI-33 The header leaves the list no room
- **Symptom:** on a small phone the screen is all title, filters and totals. The
  list below is a sliver or is not there, and scrolling does nothing. On a common
  phone the same screen shows one row.
- **Cause:** everything above the list is fixed and each release adds a row. The
  list gets the leftover height, which reaches zero.
- **Detect:** T1: at the narrowest and shortest supported size, a list whose
  content overflows is at least 96 px tall, or the page itself scrolls. T0 in
  native apps: list the screens whose list has siblings above it instead of a list
  header. T2: at the smallest size, at least one row is visible or reachable.
- **Pass:** the title and the search stay; filters, totals and actions scroll with
  the list. An open filter panel scrolls too.

### UI-34 The text of a card hugs one edge
- **Symptom:** a one-line card has its text at the top and an empty band below.
- **Cause:** a minimum height for touch on a flex row that may wrap. Once wrapping
  is allowed, `align-items` centres within the line, and the line sits at the top
  of the box.
- **Detect:** T0: rows with `flex-wrap: wrap` and a minimum height but no
  `align-content`. T2: at common widths, the space above and below the text of a
  one-line card is the same.

### UI-35 Short filters take a full row each
- **Symptom:** three or four toggles with two-word labels stack as full-width bars
  and push the content one screen down.
- **Cause:** they are direct children of a column, which stretches them.
- **Detect:** T2: a stack of three or more bars whose labels fill less than half of
  their width.
- **Pass:** toggles of one group share rows that wrap, with a full-size touch target.

### UI-36 A fixed set is cut by a sideways scroll
- **Symptom:** a month calendar shows Sunday to Thursday. The other two days exist,
  one swipe away, and nothing says so.
- **Cause:** a horizontal scroll added to keep touch targets wide on the narrowest
  phone. Its content measures wider than planned, so it scrolls on every phone.
- **Detect:** T1: list the sideways scrollers at each width; one that holds a week, a
  set of steps or a total must fit. T2: count the days that can be seen.
- **Pass:** a set people read as a whole fits the screen at every size. Sideways
  scroll is for open-ended rows, with the next item visibly cut.

### UI-37 A calendar row holds six days
- **Symptom:** the first of the month sits under the wrong weekday, and each row
  drifts one more day. Everything looks aligned, so only the dates are wrong.
- **Cause:** seven cells of `100/7%` in a wrapping row add up to a hair over 100%
  after rounding, and the last cell wraps. It depends on the screen width.
- **Detect:** T0: any wrapping row whose cells are a rounded share (14.28%, 33.33%).
  T1: at each width, the cells of a week share one top edge and there are seven.
- **Pass:** one row element per week with equal flexible cells, or a real grid.

### UI-38 A label over a photo has a see-through ground
- **Symptom:** a badge on a product picture reads well on one photo and vanishes
  on the next, often only in the dark theme.
- **Cause:** the badge uses a tint token with alpha < 1. The token passed its
  contrast check against the card, and here the photo is what lies behind it.
- **Detect:** T0: a translucent fill under text positioned over an image. T1:
  composite the fill over pure white and pure black, in both themes, and measure
  the text against both results.
- **Pass:** 4.5:1 over both extremes, or an opaque ground.

### UI-39 "Today" is the device's day
- **Symptom:** near midnight, or on a device set to another time zone, a
  calendar marks the wrong day and a list opens on the wrong date.
- **Cause:** the screen formats the device clock while the rest of the product
  uses the account's zone, which often arrives after the first paint.
- **Detect:** T0: a local-date helper called in a screen of a product that stores
  a zone. T1: fix the clock at an instant that is a different day in each zone;
  render with the zone known, and with the zone arriving late.
- **Pass:** the marked day is the account's. A late zone moves an untouched
  calendar and never one the person has already moved.

---

## J. Verification gaps (not visual, found the same week)

These are process holes: the check that would have caught a real problem did not
exist. Each should become a gate.

### V-01 The shipped artifact points at the right environment
- **Gap:** a build embedded the development API address because a bundler cache
  inlined environment variables from an earlier build.
- **Check:** T1: after building, **grep the artifact** for the expected URLs and
  fail if the other environment's URL is present. Build with the cache reset.

### V-02 Every PR branch compiles on its own
- **Gap:** a PR was missing a file in a shared package because the staging
  command listed only some directories; stacked PRs hid it because the shared
  file existed in the branch below.
- **Check:** T1: in a fresh worktree of the PR head (not the working checkout),
  install and type-check. T0: warn when changed files import a path that is
  modified but unstaged.

### V-03 The deployed database matches the migration journal
- **Gap:** a development database was missing four migrations and the first
  money flow answered 500.
- **Check:** T1: at deploy, compare applied migrations to the journal and fail on
  drift.

### V-04 Tests that pin the defect
- **Gap:** an assertion `bar.background === glassToken` existed, so the visual
  bug was protected by a test.
- **Check:** when a visual bug is fixed, search the tests for assertions of the
  old value and list them in the review. Prefer a probe (UI-05) to a token
  assertion.

### V-05 Review on the real thing, with real data
- **Gap:** screens approved from component tests and generated mocks.
- **Check:** T2: a device or emulator with seed data, native density, both
  themes, phone and tablet, the edges cropped at 2x.

### V-07 Mirrored files and script guards when CI is off
- **Gap:** an agent file was edited and its mirror for another tool was not; a
  script guard (which CI would have run) failed only at the local gate, after a
  PR had already merged.
- **Check:** T0/T1: run the repository's script guards on every PR locally when
  hosted CI is unavailable, and make the mirror a generated file or a test.

### V-08 Tests written blind
- **Gap:** a model that could not run commands added tests for its own change:
  14 mobile tests and 10 type errors failed on first run (wrong copy, a mock
  factory referencing an out-of-scope import, a fixture missing a required
  field, an assertion on text the component does not render).
- **Check:** never accept «tests added» from a run that could not execute them;
  run the touched suites and the type check, and budget a fix pass. Failures of
  this kind are the tests, not the feature: read each before changing code.

### V-09 Green is not reviewed
- **Gap:** about 8,000 web tests and 2,800 mobile tests were green when an
  independent model of another family read the UI diff and found six real
  defects (an unknown-role window, a late permission erasing a value, a draft
  keeping a figure, a stale export choice, a retry carrying revoked data, an
  undo after revocation). No test modelled those transitions.
- **Check:** for a permission change, ask the reviewer for TRANSITIONS
  (unknown→known, denied→granted, granted→revoked) and for what persists
  (drafts, caches, in-flight confirmations), not just for the steady state.

### V-10 A functional pass after the visual one
- **Gap:** screens approved from screenshots and component tests; the first
  real create-then-count on a device found a double creation.
- **Check:** for each money or record flow, drive it on the real build with
  seed data and **count the result** (records, balances), not just look at it:
  create once and expect one; pay once and expect one payment; receive stock
  and expect the cost and margin to move; open the shared link and expect a
  page. Clean the test records afterwards.

### V-11 A client newer than the API it talks to
- **Gap:** a permission shipped client and API together, but the dev API had not
  been redeployed. The newer client read the capability list from the old API,
  found the new capability missing, and hid cost-gated screens from the OWNER.
  Nothing failed; the cards were just absent, which looks like "no data".
- **Check:** deploy the API before (or with) any client that gates on a new
  capability; when a gated card is missing in a test environment, look at the
  capability list the server actually sends before suspecting the UI. Consider
  treating "capability absent from an older server" as the role default.

### V-06 Headless agent runs
- **Gap:** a coding CLI run in the background hung waiting on standard input; a
  run reported success while it had edited nothing.
- **Check:** pass `/dev/null` as stdin; after every delegated run, verify with
  `git status` and the diff, not with the run's own summary.

### V-12 One phone size stands for all phones
- **Gap:** every screenshot used one comfortable width, so titles that broke at
  360 and 320 px passed every review.
- **Check:** T1: sweep the most used sizes by published share, plus the narrowest
  one supported. Repeat the list yearly; it changes.

### V-13 A check that cannot fail
- **Gap:** a sweep over every page was green because its selector matched nothing.
- **Check:** T0: each probe has a fixture with the defect, which it must report,
  and a healthy twin, which it must not. Fail when a sweep measured no elements.

### V-14 The accessibility tree is not what was drawn
- **Gap:** a sweep of a native app read titles from the accessibility tree and
  passed one that was missing its last word: the tree keeps the full string.
- **Check:** T1: use the tree for boxes, never as proof that text is visible.
  T2: crop every title at the narrowest widths and read the pixels.

### V-15 A screen measured nothing
- **Gap:** one screen of a sweep reported 0 texts because it had not loaded, in a
  list where every other line looked the same.
- **Check:** T0: fail, or report "not measured", for each screen below a minimum
  number of elements. A total over all screens hides it.

### V-16 A layout fix was closed on unit tests
- **Gap:** removing a wrapper from a calendar kept every test and the snapshot
  green, while on a phone it moved the dates to other weekdays.
- **Check:** T1: a layout fix is done when the screen is rendered again at the size
  that failed and at a common one. Component tests have no layout engine.

### V-17 The tail of a log was read as the result
- **Gap:** a visual suite was reported as passed from its last lines, while 20 of
  its tests had failed further up. The command was piped, so its exit code was
  the pipe's.
- **Check:** T0: report the runner's own exit code and its passed and failed
  counts. A filtered or piped command without them is "not verified".

### V-18 Baselines left stale by a partial run
- **Gap:** a layout change refreshed the images of the screens it was about. Five
  screens that share the same part kept old images, and failed in the next,
  unrelated change.
- **Check:** T0: from the changed file, list every visual spec that renders it,
  directly or through a shared part, and run those. Name the ones not run.

### V-19 A cold first visit looks like a flaky test
- **Gap:** a browser test failed once per fresh server and passed on retry: the
  first visit compiled the page and outlived the assertion's timeout.
- **Check:** T1: rerun the test alone on a fresh server before calling it flaky.
  When only the first visit fails, warm that route in the setup; do not add
  retries or a longer timeout, which would also hide a real slowdown.

### V-20 Help text describes last month's product
- **Gap:** guides kept saying that a function was missing from one platform after
  it had shipped there, and tests pinned those very sentences.
- **Check:** T0: when a change adds a function, search the help text and its tests
  for sentences that deny it ("only on", "does not", "use the web").

---

## Proposed check pack: `ui-detail`

Run with the redesign mode's visual review:

```
quorum review --mode redesign --images shots/ --pack ui-detail
```

1. **Probes first (T1, free).** Pixel-row uniformity on bars and edges (UI-05,
   UI-06), bounding-box delta between two states of the same control (UI-01,
   UI-03), touch-target sizes (UI-10), contrast pairs in both themes (UI-08,
   UI-09), payload grep for a restricted field (UI-21), artifact grep (V-01).
2. **Crops, not frames (T2).** The model receives zoomed crops of the top 10 %,
   the bottom 20 %, every button and every bar, with the checklist above, in both
   themes and on a tablet. Its findings must quote a probe number or be marked
   unverified.
3. **Verify.** A finding without a measurable pass/fail is an OPTIONAL
   suggestion at most.
4. **Rule mining.** A defect found by a human at T3 becomes a new UI-nn entry.

## Using it as an agent

For a repository without Quorum, the same catalogue works as a QA agent or skill:
input is a list of screens and a running app (emulator or browser); the agent
runs the probes it can, captures both themes and the tablet, crops the edges,
and reports BLOCKER / IMPORTANT / OPTIONAL with the screenshot crop and the
measured number as evidence. It never edits code.
