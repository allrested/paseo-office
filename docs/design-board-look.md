# Design: the board's look

The kanban of 0.4.0 works and does not read well. On a desktop sheet about 1,024 wide its four
columns need 1,156, so Notes is cut mid-word with nothing saying it scrolls. To do and In progress
are a heading over nothing while they are empty. A done task is a struck-through paragraph as long
as the task was, a note is twenty lines in a 280 column, the headings shout in tracked capitals,
and the bin floats beside the middle of a long card.

Direction: the Paseo app's own design guide (`docs/design.md` in the app's repository): minimal,
spacious, quiet; hierarchy by weight and colour, not size; sentence case; structural labels at
weight 500. Read as: a task board in a sheet of a developer tool, for the office's owner on a
phone and on a desktop. Energy 1, rhythm 1, motion 1: no new colour, no animation.

Nothing changes in what a board holds or what an agent sees. One branch, one pull request.

## 1. Lanes are for tasks

Notes leave the columns. A note is an announcement to read, not work that moves, and the lane it
took is the one that did not fit. The lanes are Backlog, Waiting, To do, In progress, Needs you and
Done, in that order, empty ones left out except To do and In progress, as before.

**Notes** is a section under the lanes, at every width, in the reading column (720 at most, the
width the app gives prose). A note shows who wrote it, its text cut by its text (6 lines, 400
characters) with More, and Delete as a quiet text button that asks first, as it does now.

## 2. Three widths, not two

- **Under 720: sections.** The lanes stack, each under its heading, which folds it. Done and
  Backlog start folded. This is the board as designed; the wider cases add to it.
- **From 720, when the lanes fit: lanes side by side.** They share the width equally and none is
  narrower than 224, so the three that are always or usually there fit from 720 and four from 932.
  Nothing scrolls sideways.
- **From 720, when they do not fit: the row scrolls.** Each lane is 280, and the row's edge fades
  into the sheet on the side that holds more (the trailing edge until the end is reached, the
  leading edge once it has scrolled), so a cut lane reads as "more this way" and not as a fault.

The sheet opens wide for a kanban as it does now.

## 3. A lane

- **Heading.** The lane's name in sentence case at weight 500 in the foreground colour, and its
  count beside it, muted, at the normal weight: "To do 3". No capitals, no tracking. Read out as
  "To do, 3". The same heading style replaces the lobby's other tracked-capitals headings
  ("Agent tasks" and the like), so the sheet has one kind of heading.
- **Tray.** Side by side, a lane is a tray: the `surface1` fill, corner 12, padding 8, its cards 8
  apart on `surface0` with the border. The tray is what makes a lane a lane when it is empty.
  Stacked, there is no tray: the cards sit on the sheet at its full width, as rows do.
- **Empty.** To do with nothing in it says "No to-dos waiting"; In progress says "No task is being
  worked on". Muted, one line, inside the tray or under the folded-open heading.
- **Done.** Newest first, by when it was done (the board's order where that is not known). It
  shows the 5 newest; "Show all 12" under them shows the rest, and "Show fewer" puts them back.
  Clear finished stays in its heading.
- **Needs you.** Its heading is in the warning colour: the one lane that waits for the owner.

## 4. A card

- **Text.** A task's text is cut by its text, as a result already is: 5 lines or 280 characters,
  then More, and Less to fold it. A done task shows 2 lines or 120 characters. The checkbox's
  accessible name keeps the whole text.
- **Done.** Muted, not struck through: the ticked box and the lane say it is done, and a struck
  paragraph cannot be read. On a room's list too, where done tasks sit in their own section.
- **Actions.** One row under the card's facts: Start (while held), Reply, Follow-up, Hand over,
  and Delete at the row's trailing end. The bin leaves the text's side, so the text has the card's
  whole width. Touch: every one is 44 tall and they stand 8 apart.
- **Needs you.** What the agent needs comes first under the text, in the warning colour, and the
  answer field is open under it at once, named "Answer", without a press on Reply. It does not
  take the focus.

## 5. Files

`client/kanban-model.ts` (notes are not a lane; Done's order; what fits), `client/board-kanban.tsx`,
`client/task-card.tsx`, `client/board-sheet.tsx` (a note's card), `client/board-text.ts` (the
task's cut), `client/styles.ts`, `client/lobby-board.tsx`, the three `shared/ui-words-*.ts` and
`shared/ui-patterns-*.ts`, `docs/office.md`.

## 6. Tests

The lanes without Notes and Done's order; which of the three widths a board gets, by its width and
its lanes; the empty lines; Show all; the Notes section; a card's cut text with More and Less; a
done card neither struck nor long; Delete in the action row and still asking; the answer field
open on a Needs you card. The words in the three languages.

Seen in a browser, not only mounted in jsdom: a page that mounts the real board with the app's
light and dark colours, looked at from 360 to 1,440 wide, with the keyboard alone, and with a
board that is empty, ordinary and crowded.

## Left out

- **Dragging cards.** As before: buttons work the same on every device.
- **The form over the board.** It is the lobby's, not the kanban's.
- **A lane picker on a phone** (one lane at a time behind tabs). The stack shows the whole board
  in one scroll; a picker hides lanes behind a press. To look at again if the stack proves long.
