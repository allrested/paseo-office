import { transcriptStyles } from "./transcript-styles.js";
import { hostStyles } from "./host-styles.js";
import { sessionStyles } from "./session-styles.js";
import { messengerStyles } from "./messenger-styles.js";
import { useMemo } from "react";
import { Platform, type TextStyle, type ViewStyle } from "react-native";
import { NOT_ALLOWED } from "./not-allowed.js";
import type { PluginTheme } from "@getpaseo/plugin";
import type { HostTone } from "../shared/machine-text.js";
import type { AttentionReason, DotTone } from "../shared/model.js";
import { LANE_GAP, LANE_MIN, LANE_SCROLLED } from "./kanban-model.js";

/** A log is read in a fixed-width face, as in the terminal it comes from. */
const MONOSPACE = Platform.select({ ios: "Menlo", default: "monospace" });

/** The corner of whatever does something: the same as a card's and a field's. Pills are for chips,
 * filters, tabs and badges. */
const CONTROL_RADIUS = 8;

export const SESSION_RAIL_MIN = 264;

export interface OfficeStyles {
  /** The host theme the styles come from: a `ui` card's components read colours from it. */
  theme: PluginTheme;
  host: ReturnType<typeof hostStyles>;
  sessions: ReturnType<typeof sessionStyles>;
  transcript: ReturnType<typeof transcriptStyles>;
  messenger: ReturnType<typeof messengerStyles>;
  fullscreenHeader: ViewStyle;
  headerTools: ViewStyle;
  workspaceAction: ViewStyle;
  workspaceAccent: string;
  headerBrand: ViewStyle;
  brandText: TextStyle;
  brandIcon: { color: string };
  headerModes: ViewStyle;
  headerDivider: ViewStyle;
  sidebarButton: ViewStyle;
  /** The Host button while it carries a plan's note: it gives way before its neighbours do. */
  sidebarNoteButton: ViewStyle;
  /** The note's text, on one line and cut where the button ends. */
  sidebarNoteText: TextStyle;
  sidebarButtonActive: ViewStyle;
  sidebarButtonHover: ViewStyle;
  sidebarButtonText: TextStyle;
  hidden: ViewStyle;
  sessionRailHeading: ViewStyle;
  liveLabel: ViewStyle;
  liveDot: ViewStyle;
  liveText: TextStyle;
  sessionRail: ViewStyle;
  sessionRailTitle: TextStyle;
  screen: ViewStyle;
  header: ViewStyle;
  /** Holds the floor and what lies over its corner. */
  floor: ViewStyle;
  /** The floor while the column's handle is dragged: it takes no pointer, so its frame cannot. */
  floorDragging: ViewStyle;
  /** The view switch and the panel buttons over the floor's top right corner. */
  viewCorner: ViewStyle;
  /** The same controls in the page's flow, above a view that scrolls under them. */
  viewRow: ViewStyle;
  /** The controls themselves, in either place: a row that wraps, with no rail of its own. */
  viewControls: ViewStyle;
  /** The floor and the column, side by side. */
  officeRow: ViewStyle;
  /** The column beside the floor; its width is the device's. */
  column: ViewStyle;
  /** The column collapsed to its tabs' icons. */
  columnRail: ViewStyle;
  /** The strip between the floor and the column that is dragged to change the width. */
  columnHandle: ViewStyle;
  columnHandleLit: ViewStyle;
  /** The tabs and the collapse button over a panel. */
  columnHead: ViewStyle;
  columnTabs: ViewStyle;
  /** A tab or the collapse button: a segment as wide as the controls are tall, so four fit 280 px. */
  columnTab: ViewStyle;
  /** The column's collapse button: a tab's size, an action's corners. */
  columnAction: ViewStyle;
  /** The phone bar's tabs: four equal shares, icon over name, so they fit 320 px. */
  columnBarTabs: ViewStyle;
  columnBarTab: ViewStyle;
  columnBarCaption: TextStyle;
  columnBarCaptionSelected: TextStyle;
  columnTabsScroll: ViewStyle;
  /** An open session's tab: its pill, the button to press, and the close button beside it. */
  sessionTab: ViewStyle;
  /** Reading width and spacing for a session transcript. */
  sessionList: ViewStyle;
  composerWarning: TextStyle;
  sessionTabMain: ViewStyle;
  sessionTabClose: ViewStyle;
  sessionTabCloseHidden: ViewStyle;
  columnTabsVertical: ViewStyle;
  /** The chosen tab's panel. */
  columnBody: ViewStyle;
  /** The Attention tab's list of cards. */
  columnAttention: ViewStyle;
  /** The phone's bar of the column's tabs, under the floor. */
  columnBar: ViewStyle;
  /** Over the floor above an open sheet: a press on it closes the sheet. */
  sheetScrim: ViewStyle;
  /** The phone's column: a sheet over the lower part of the floor. */
  columnSheet: ViewStyle;
  sessionSheet: ViewStyle;
  columnSheetHead: ViewStyle;
  columnSheetTitle: TextStyle;
  dialogBody: ViewStyle;
  /** The row of switches: it wraps on a phone, and every line ends on the trailing rail. */
  headerControls: ViewStyle;
  /** The switches' failures, one line each, under their row. */
  headerProblems: ViewStyle;
  /** The text settings under the switches: side by side on a wide screen, stacked on a phone. */
  headerFields: ViewStyle;
  /** One text setting: its label, the field, its hint and its failures. */
  headerField: ViewStyle;
  /** A setting with many choices: a row of its own, so its pills have the whole width to wrap in. */
  headerFieldWide: ViewStyle;
  /** A line under a field that says what it is for. */
  fieldHint: TextStyle;
  fieldWarning: TextStyle;
  control: ViewStyle;
  controlDisabled: ViewStyle;
  controlLabel: TextStyle;
  /** The switch the surface draws itself: its track on and off, and the thumb in each. */
  switchOn: ViewStyle;
  switchOff: ViewStyle;
  switchOnThumb: ViewStyle;
  switchOffThumb: ViewStyle;
  /** The view switch: a row of pills, the chosen one filled. */
  segments: ViewStyle;
  segmentsDisabled: ViewStyle;
  /** The stand-up days' pills: the segments, wrapping on a phone. */
  notesDays: ViewStyle;
  notesDaysDisabled: ViewStyle;
  segment: ViewStyle;
  /** An icon-only action: a segment's size, a button's corners. */
  toolButton: ViewStyle;
  /** The chosen pill's fill, and a fainter one under a pointer or a finger: layers, as buttonFill is. */
  segmentFill: ViewStyle;
  segmentHoverFill: ViewStyle;
  segmentText: TextStyle;
  segmentTextSelected: TextStyle;
  placeholderColor: string;
  content: ViewStyle;
  muted: TextStyle;
  banner: ViewStyle;
  /** The bar over the 3D floor while it replays the timeline. */
  replay: {
    bar: ViewStyle;
    when: ViewStyle;
    kicker: TextStyle;
    clockRow: ViewStyle;
    day: TextStyle;
    clock: TextStyle;
    seen: TextStyle;
    middle: ViewStyle;
    trackRow: ViewStyle;
    track: ViewStyle;
    rail: ViewStyle;
    fill: ViewStyle;
    edge: TextStyle;
    controls: ViewStyle;
  };
  /** Holds the banner in the column and gives it the side padding. */
  bannerSlot: ViewStyle;
  bannerText: TextStyle;
  /**
   * Holds the strip's scroller: inside the cards' rails on a wide screen, so scrolled entries
   * stop where the cards do, and to the screen edges on a phone.
   */
  stripRail: ViewStyle;
  /** The strip's scroller, as wide as its rail. */
  stripScroll: ViewStyle;
  strip: ViewStyle;
  /** The strip on a wide screen: its entries wrap onto more rows. */
  stripWrap: ViewStyle;
  /** Over the right edge of the strip on a phone while more entries are past it. */
  stripFade: ViewStyle;
  /** The fade's strips, from clear to the surface. */
  stripFadeSteps: readonly { opacity: number; style: ViewStyle }[];
  stripItem: ViewStyle;
  stripItemPressed: ViewStyle;
  /** The fill of a row or a strip entry under a finger or a pointer: a layer, as buttonFill is. */
  pressedFill: ViewStyle;
  stripBody: ViewStyle;
  stripTitle: TextStyle;
  stripReason: Record<AttentionReason, TextStyle>;
  /** The host's note in the strip, in its tone. */
  stripNote: Record<HostTone, TextStyle>;
  machineTrack: ViewStyle;
  /** The empty part of a meter: the plain button's grey, as a layer under the fill. */
  machineTrackBase: ViewStyle;
  machineFill: Record<HostTone, ViewStyle>;
  /** A figure: digits of one width, so a column of them lines up. */
  machineValue: TextStyle;
  machineRow: ViewStyle;
  machineRowHead: ViewStyle;
  machineRowTitle: TextStyle;
  janitorBody: ViewStyle;
  janitorRows: ViewStyle;
  standupTeams: ViewStyle;
  standupTeam: ViewStyle;
  standupMeta: ViewStyle;
  standupHeading: TextStyle;
  standupBlocker: TextStyle;
  standupPeople: ViewStyle;
  /** The month's notes: the rest of the card's height, scrolled on its own. */
  notesScroll: ViewStyle;
  notesMonthBar: ViewStyle;
  notesPaper: ViewStyle;
  notesDateStrip: ViewStyle;
  panelHeading: TextStyle;
  /** The Contents' links to the month's entries, as a list. */
  notesLinks: ViewStyle;
  notesLinkRow: ViewStyle;
  notesLink: TextStyle;
  reviewRow: ViewStyle;
  qaTeam: ViewStyle;
  qaGroup: ViewStyle;
  qaRow: ViewStyle;
  qaTrouble: TextStyle;
  qaLog: ViewStyle;
  qaLogBlock: ViewStyle;
  qaLogText: TextStyle;
  reviewAnswer: ViewStyle;
  card: ViewStyle;
  cardHeader: ViewStyle;
  cardTitle: TextStyle;
  cardSubtitle: TextStyle;
  /** Under a card's rows: a small text button, as far in as the rows' text. */
  cardFoot: ViewStyle;
  empty: TextStyle;
  /** The hairline above a top-level agent. A child has none, so it reads as part of its parent. */
  rowDivider: ViewStyle;
  /** Under the last child of a parent, so the block ends as far above the next hairline as a row. */
  rowGroupEnd: ViewStyle;
  row: ViewStyle;
  rowPressed: ViewStyle;
  rowChild: ViewStyle;
  rowChildPressed: ViewStyle;
  /** The dot's slot: as tall as a title line, so the dot centres on the first line of text. */
  lead: ViewStyle;
  rowBody: ViewStyle;
  rowHeading: ViewStyle;
  rowTitle: TextStyle;
  rowState: Record<DotTone, TextStyle>;
  rowMeta: TextStyle;
  rowActivity: TextStyle;
  /** A row's permission requests, on the row's text rail. */
  rowPermissions: ViewStyle;
  rowChildPermissions: ViewStyle;
  /** The List view's bar over the cards: the tabs, then the search; stacked on a phone. */
  listBar: ViewStyle;
  /** The tabs' scroller on a phone, out to the screen's edges, and the row of tabs in it. */
  listTabScroll: ViewStyle;
  listTabScrollContent: ViewStyle;
  listTabs: ViewStyle;
  listTab: ViewStyle;
  listTabCount: TextStyle;
  listSearch: TextStyle;
  /** A row's context, time and cost: beside its text on a wide screen, under it on a phone. */
  listFacts: ViewStyle;
  listFact: TextStyle;
  listContextTrack: ViewStyle;
  listContextBase: ViewStyle;
  listContextFill: Record<"low" | "mid" | "high", ViewStyle>;
  permission: ViewStyle;
  permissionTitle: TextStyle;
  permissionDetail: TextStyle;
  /** A plan's first lines under its title, where its request is listed. */
  planLines: ViewStyle;
  planLine: TextStyle;
  /** Why a command deserves a second look, in the danger colour. */
  permissionRisk: TextStyle;
  /** What "Always allow" would save. */
  permissionNote: TextStyle;
  /** What a session says of its prompt cache; in the warning colour in its last minutes. */
  cacheNote: TextStyle;
  cacheSoon: TextStyle;
  actions: ViewStyle;
  dot: Record<DotTone, ViewStyle>;
  /** Holds a button and the error under it. */
  actionButton: ViewStyle;
  button: ViewStyle;
  /** The plain button's fill: a layer of its own, so its opacity does not fade the label. */
  buttonFill: ViewStyle;
  /** The label that is not showing, at no height: it keeps the button as wide as the longer one. */
  buttonSpacer: TextStyle;
  buttonPressed: ViewStyle;
  buttonPrimary: ViewStyle;
  buttonPrimaryPressed: ViewStyle;
  buttonDisabled: ViewStyle;
  buttonPrimaryDisabled: ViewStyle;
  buttonText: TextStyle;
  buttonTextDisabled: TextStyle;
  buttonPrimaryText: TextStyle;
  actionError: TextStyle;
  sheet: ViewStyle;
  sheetStatus: ViewStyle;
  /** A row of buttons in the card and the error under it. */
  sheetActions: ViewStyle;
  sheetField: ViewStyle;
  sheetLabel: TextStyle;
  sheetText: TextStyle;
  input: TextStyle;
  /** The library's first line and its button, side by side. */
  libraryHead: ViewStyle;
  libraryHeadText: ViewStyle;
  /** A one-line field that filters a list. */
  searchInput: TextStyle;
  /** One skill: its name, what it is for, and where it is. */
  skillRow: ViewStyle;
  skillName: TextStyle;
  /** A block set apart from the list around it: the form that asks for a skill, an answer. */
  libraryPanel: ViewStyle;
  boardSection: ViewStyle;
  boardTitleRow: ViewStyle;
  /** A board's heading and its buttons: the buttons go under the heading where both do not fit. */
  boardTitleWrap: ViewStyle;
  /** The board's name and, beside it, that it is empty. */
  boardHeading: ViewStyle;
  boardTitle: TextStyle;
  /** The posts in the board sheet. */
  boardPosts: ViewStyle;
  /** One post in the sheet with its buttons. */
  boardPost: ViewStyle;
  /** The agents on a board: who sits in the room, what each is at and the steps each has left. */
  boardAgents: ViewStyle;
  /** One of them: a to-do's box around its name and its steps. */
  boardAgent: ViewStyle;
  /** The agent's name and what it is at, with a row's dot before them. A press opens the agent. */
  boardAgentHead: ViewStyle;
  boardAgentTitle: TextStyle;
  /** The steps left of its checklist, on the name's rail. */
  boardAgentSteps: ViewStyle;
  /** The lobby's board: each room's name over its agents. */
  boardTeams: ViewStyle;
  boardTeam: ViewStyle;
  /** A room's name, which opens that room's board. */
  boardTeamHead: ViewStyle;
  boardTeamName: TextStyle;
  lobbyForm: ViewStyle;
  lobbySection: ViewStyle;
  lobbyHeading: TextStyle;
  lobbyRecipient: ViewStyle;
  lobbyTask: ViewStyle;
  lobbyTaskLine: ViewStyle;
  /** A duty of the duty board's editor: a to-do's card with room for its fields. */
  dutyCard: ViewStyle;
  /** A duty's day buttons and, beside them, its time: the label and field, the error under them. */
  dutyWhen: ViewStyle;
  dutyTime: ViewStyle;
  dutyTimeInput: TextStyle;
  lobbyDelete: ViewStyle;
  lobbyDeleteText: TextStyle;
  lobbyConfirm: ViewStyle;
  /** Under a task: its result, its replies and the Reply button or field. */
  taskThread: ViewStyle;
  /** The same on a to-do's card, whose sides are padded and whose foot is not. */
  taskCardThread: ViewStyle;
  /** "Reply", "More" and "Less": small words, a control's height to press. */
  taskThreadButton: ViewStyle;
  /** The prompt helper card's heading, a touch target tall where it is touched. */
  helperHeading: ViewStyle;
  /** The Reply field and its Send button on one line. */
  taskReplyRow: ViewStyle;
  /** A card's row of buttons and its bin beside them. */
  taskActions: ViewStyle;
  /** The buttons, which wrap among themselves and leave the bin its place. */
  taskButtons: ViewStyle;
  /** A card's Delete: the bin at the far end of its row of buttons. */
  taskDelete: ViewStyle;
  /** A board as a kanban: its lanes, then its notes. */
  kanban: ViewStyle;
  /** Lanes that fit, side by side and sharing the width. */
  kanbanLanes: ViewStyle;
  /** Lanes that do not fit: the scroller's frame, which holds the fades over its edges. */
  kanbanScrollFrame: ViewStyle;
  /** The scroller; it reaches out by a focus ring, as chips do. */
  kanbanScroll: ViewStyle;
  kanbanColumns: ViewStyle;
  /** A lane side by side is a tray: what makes it a lane when it is empty. */
  kanbanLane: ViewStyle;
  /** The same tray at a fixed width while the row scrolls. */
  kanbanLaneScrolled: ViewStyle;
  /** Stacked, a lane is a section with no tray: its cards sit on the sheet as rows do. */
  kanbanSection: ViewStyle;
  /** The fade over the scroller's trailing and leading edge, and its steps for each side. */
  kanbanFadeEnd: ViewStyle;
  kanbanFadeStart: ViewStyle;
  kanbanFadeStartSteps: readonly { opacity: number; style: ViewStyle }[];
  /** A lane's heading and, on Done's, "Clear finished"; its question wraps under it. */
  kanbanHeading: ViewStyle;
  /** Narrow, a lane's heading is the button that folds it: a touch target tall. */
  kanbanFold: ViewStyle;
  /** A heading's name and its count beside it. */
  laneTitle: ViewStyle;
  /** The count, muted at the normal weight: the name is the heading, the count its detail. */
  laneCount: TextStyle;
  /** Needs you's name: the one lane that waits for the owner. */
  laneNeedsTitle: TextStyle;
  /** An empty lane's line. */
  kanbanEmpty: TextStyle;
  kanbanCards: ViewStyle;
  /** The Notes section under the lanes, in the reading column. */
  kanbanNotes: ViewStyle;
  /** A note in it: who wrote it, its text, and its buttons. */
  noteCard: ViewStyle;
  /** A note's More and, at the far end, its Delete. */
  noteActions: ViewStyle;
  noteDelete: ViewStyle;
  post: ViewStyle;
  postMeta: TextStyle;
  postText: TextStyle;
  /** A to-do: its checkbox and its words are one target, dimmed while a change is on its way. */
  todoRow: ViewStyle;
  todoRowDisabled: ViewStyle;
  /** A finished to-do's words. */
  todoTextDone: TextStyle;
  chips: ViewStyle;
  /** A row of chips that scrolls sideways: its scroller, and the row inside it. */
  chipScroll: ViewStyle;
  chipRow: ViewStyle;
  chip: ViewStyle;
  chipSelected: ViewStyle;
  chipText: TextStyle;
  chipTextSelected: TextStyle;
  /** A form's row that opens a page: what it chooses, the choice and a chevron. */
  pickerField: ViewStyle;
  pickerFieldBody: ViewStyle;
  /** The rows of a page of choices, and one of them: an agent, or nobody. */
  pickerRows: ViewStyle;
  /** A card of the office in the Office list: its icon, its name and what it says. */
  officeCardRow: ViewStyle;
  officeCardRowHover: ViewStyle;
  officeCardText: ViewStyle;
  pickerRow: ViewStyle;
  pickerRowSelected: ViewStyle;
  /** A chosen row's second line: the muted ink is under 4.5:1 on the chosen row's fill. */
  pickerDetailSelected: TextStyle;
  pickerLead: ViewStyle;
  /** The page's search field: one line, as tall as a control. */
  pickerSearch: TextStyle;
  /** The New agent form, and its list of workspaces: it scrolls inside the form past this height. */
  newAgentForm: ViewStyle;
  newAgentHeader: ViewStyle;
  newAgentFooter: ViewStyle;
  newAgentSelector: ViewStyle;
  /** An outlined button for a small act beside its subject: Rename team, a provider's Change. */
  quietButton: ViewStyle;
  newAgentWorkspaces: ViewStyle;
  /** A text setting's field, as the search field. */
  fieldInput: TextStyle;
  iconColor: string;
  scene: ViewStyle;
  sceneStatus: TextStyle;
  /** A line over a corner of the 3D office: it lies above the frame and takes no pointer. */
  sceneNote: ViewStyle;
  sceneNoteText: TextStyle;
  /** The Activity panel beside the floor: its top and its feed of cards. */
  sessionFilter: ViewStyle;
  activityTop: ViewStyle;
  activityHeading: ViewStyle;
  activityTitle: TextStyle;
  activityTabs: ViewStyle;
  activityChips: ViewStyle;
  activityChip: ViewStyle;
  activityChipText: TextStyle;
  activityCard: ViewStyle;
  activityWorking: TextStyle;
  activityCount: TextStyle;
  activityCardBody: ViewStyle;
  activityEntries: ViewStyle;
  activityCardTitle: TextStyle;
  activityLine: TextStyle;
  activityActions: ViewStyle;
  panelTop: ViewStyle;
  /** The "Live" tag: the running dot and its word. */
  panelLive: ViewStyle;
  panelLiveText: TextStyle;
  /** The kind chips and the Sessions tabs: the view switch's pills, wrapping on a narrow panel. */
  panelChips: ViewStyle;
  /** A tab's count, quieter than its label. */
  panelCount: TextStyle;
  panelFeed: ViewStyle;
  panelTime: TextStyle;
  /** An alert card's Open session, on the card's text rail. */
  /** The team chat: its list, a message's row, its avatar and bubble, and the lines in it. */
  chatList: ViewStyle;
  chatRow: ViewStyle;
  /** Yours, on the right. */
  chatRowMine: ViewStyle;
  /** The disc's colour is the sender's, from avatarOf. */
  chatAvatar: ViewStyle;
  chatAvatarText: TextStyle;
  chatBubble: ViewStyle;
  chatBubbleMine: ViewStyle;
  chatName: TextStyle;
  chatMeta: TextStyle;
  chatText: TextStyle;
  /** The message a reply answers, above the reply and above the box. */
  chatQuote: ViewStyle;
  chatSystem: TextStyle;
  /** A sticker. */
  chatChip: ViewStyle;
  /** A message's reactions, and a reaction: yours has the heavier outline. */
  chatReactions: ViewStyle;
  chatReaction: ViewStyle;
  chatReactionOn: ViewStyle;
  /** React, Reply and Recall: on a wide web screen they keep their place while hidden. */
  chatActions: ViewStyle;
  /** The typing line keeps its height while nobody types, so the list does not move. */
  chatTyping: TextStyle;
  /** The @ list under the box. */
  chatMentions: ViewStyle;
  /** The count on the header's Chat button: white on the accent, as a badge is. */
  chatBadge: ViewStyle;
  chatBadgeText: TextStyle;
}

// The app's two control sizes (packages/app/src/components/ui/control-geometry.ts).
/** The view corner's padding above and below its controls, and its border. */
const CORNER_PAD = 4;
const CORNER_BORDER = 1;
const TOUCH_CONTROL = 44;
// The List's filter pills. On a phone the four share the row's width, so a longer language's
// words (Butuh Anda, Istirahat) fit 360 px; beside the search on a desktop each keeps its own.
const LIST_TABS = {
  phone: { between: 2, gap: 4, paddingHorizontal: 4, flexGrow: 1 },
  wide: { between: 4, gap: 6, paddingHorizontal: 12, flexGrow: 0 },
} as const;
const POINTER_CONTROL = 32;
// The app's two switch sizes (SWITCH_TOUCH and SWITCH_POINTER in the same file).
const TOUCH_SWITCH = { width: 44, height: 26, thumb: 22 };
const POINTER_SWITCH = { width: 34, height: 20, thumb: 16 };
/** A list of cards sits in a centred column no wider than this (docs/design.md section 7). */
const COLUMN = 720;
/** The scene's floor where its parent gives it no height. A phone on its side leaves about 210. */
const SCENE_MIN_HEIGHT = 160;
/** Room around a focusable row inside a scroller, which would cut its focus ring off. */
const FOCUS_RING = 4;
/** How wide the fade over the strip's right edge is on a phone. */
const STRIP_FADE = 24;
/** The kanban's fade is wider: what it cuts is a whole lane of cards, not a row of chips. */
const KANBAN_FADE = 2 * STRIP_FADE;
const DOT = 8;
const HANDLE = 8;
const DOT_GAP = 12;
/** Where a row's text starts, from the row's own left edge. A child's dot sits on this rail. */
const TEXT_RAIL = DOT + DOT_GAP;

/** What a control gets only where it is touched. */
function whenTouched(touch: boolean, style: ViewStyle): ViewStyle {
  return touch ? style : {};
}

/**
 * Surface styles from the host theme, on the app's scales (docs/design.md): spacing 2, 4, 8, 12,
 * 16, 24; text 14 and 12; weight 500 only where text names a group or a control. `touchScreen` is
 * the device's fact (office-surface.tsx hasTouchScreen); this file asks no platform anything.
 */
export function useOfficeStyles(
  theme: PluginTheme,
  compact: boolean,
  touchScreen: boolean,
): OfficeStyles {
  return useMemo((): OfficeStyles => {
    const { colors } = theme;
    const pad = compact ? 12 : 16;
    // The app's sizing gate (control-sizing.ts resolveControlSizing): touch-sized in the compact
    // layout or on a touch screen, so a tablet with the sidebar docked keeps 44 px controls.
    const touch = compact || touchScreen;
    const controlHeight = touch ? TOUCH_CONTROL : POINTER_CONTROL;
    const listTabs = compact ? LIST_TABS.phone : LIST_TABS.wide;
    const base: TextStyle = { fontSize: 14, lineHeight: 20 };
    const small: TextStyle = { fontSize: 12, lineHeight: 16 };
    // The prompt is content text, not chrome: the app's content sizes (docs/design.md section 3).
    // 16 px is also the size below which a phone browser zooms the page when a field takes focus.
    const prompt = touch ? { fontSize: 16, lineHeight: 22 } : { fontSize: 15, lineHeight: 21 };
    // On a phone the column is the screen. On a wide one the header, the banner and the list
    // share it, so they keep one pair of rails.
    const column: ViewStyle = { width: "100%", maxWidth: COLUMN + pad * 2, alignSelf: "center" };
    const dot = (backgroundColor: string): ViewStyle => ({
      width: DOT,
      height: DOT,
      borderRadius: DOT / 2,
      backgroundColor,
    });
    const state = (color: string): TextStyle => ({ ...small, flexShrink: 0, color });
    // The app's secondary button is surface3, which PluginTheme lacks, and the border colour is
    // 1.07 to 1.16:1 against a dark card. A fifth of the muted grey is the light theme's
    // surface3 again (1.28:1) and 1.35 to 1.61:1 in the dark ones. It fills the plain button, and
    // a row or a strip entry under a finger or a pointer, as a layer of its own, so its opacity
    // does not fade what is drawn on it.
    const fill: ViewStyle = {
      position: "absolute",
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      backgroundColor: colors.foregroundMuted,
      opacity: 0.2,
    };
    // The plain button is filled by buttonFill, a layer inside it; the accent button fills itself.
    const button: ViewStyle = {
      minHeight: controlHeight,
      paddingHorizontal: touch ? 24 : 16,
      borderRadius: CONTROL_RADIUS,
      alignItems: "center",
      justifyContent: "center",
      overflow: "hidden",
    };
    const buttonPrimary: ViewStyle = { ...button, backgroundColor: colors.accent };
    // Said by surface and ink, not by going faint: half opacity put the words under 3:1.
    const buttonDisabled: ViewStyle = {
      ...button,
      // The border takes a pixel from each side, so the button keeps its width.
      paddingHorizontal: (touch ? 24 : 16) - 1,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface2,
      ...NOT_ALLOWED,
    };
    const buttonLabel: TextStyle = { ...base, fontWeight: "500" };
    const chip: ViewStyle = {
      minHeight: controlHeight,
      // A long agent title ends in an ellipsis instead of filling the row.
      maxWidth: 240,
      paddingHorizontal: 16,
      borderRadius: 9999,
      borderWidth: 1,
      borderColor: colors.border,
      justifyContent: "center",
    };
    const row: ViewStyle = {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: DOT_GAP,
      minHeight: TOUCH_CONTROL,
      paddingVertical: 12,
      paddingHorizontal: pad,
    };
    // A child sits closer to its parent than two top-level agents sit to each other.
    const rowChild: ViewStyle = { ...row, paddingVertical: 8, paddingLeft: pad + TEXT_RAIL };
    const control: ViewStyle = {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      minHeight: controlHeight,
    };
    const segments: ViewStyle = { flexDirection: "row", alignItems: "center", gap: 4 };
    const switchSize = touch ? TOUCH_SWITCH : POINTER_SWITCH;
    // The thumb sits inside the track, at the end the track's alignItems names.
    const track: ViewStyle = {
      width: switchSize.width,
      height: switchSize.height,
      borderRadius: switchSize.height / 2,
      padding: (switchSize.height - switchSize.thumb) / 2,
      justifyContent: "center",
    };
    const thumb: ViewStyle = {
      width: switchSize.thumb,
      height: switchSize.thumb,
      borderRadius: switchSize.thumb / 2,
    };
    const stripItem: ViewStyle = {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 8,
      minHeight: TOUCH_CONTROL,
      maxWidth: 260,
      paddingVertical: 8,
      paddingHorizontal: 12,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface1,
      // Clips the pressed fill to the rounded corners.
      overflow: "hidden",
    };
    // The outline is there on every row, clear until the row is chosen, so choosing moves nothing.
    const pickerRow: ViewStyle = {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: DOT_GAP,
      minHeight: TOUCH_CONTROL,
      paddingVertical: 12,
      paddingHorizontal: 12,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: "transparent",
      // Clips the pressed fill to the rounded corners.
      overflow: "hidden",
    };
    // A lane side by side: the tray its cards sit in.
    const lane: ViewStyle = {
      backgroundColor: colors.surface1,
      borderRadius: 12,
      padding: 8,
      gap: 8,
    };
    // A to-do of one line is a touch target tall; the box sits on its first line.
    const todoRow: ViewStyle = {
      flexDirection: "row",
      alignItems: "flex-start",
      flex: 1,
      minWidth: 0,
      gap: 10,
      minHeight: TOUCH_CONTROL,
      paddingVertical: 12,
    };
    const lineInput: TextStyle = {
      ...prompt,
      minHeight: controlHeight,
      paddingVertical: 8,
      paddingHorizontal: 16,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface1,
      color: colors.foreground,
    };
    const chatRow: ViewStyle = { flexDirection: "row", gap: 8, alignItems: "flex-start" };
    const chatBubble: ViewStyle = {
      flexShrink: 1,
      maxWidth: "80%",
      paddingVertical: 8,
      paddingHorizontal: 12,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface1,
      gap: 4,
    };
    // Clips the hover fill to the pill.
    const chatReaction: ViewStyle = {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      minHeight: 28,
      paddingHorizontal: 8,
      borderRadius: 9999,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: "hidden",
    };
    const chatActions: ViewStyle = { flexDirection: "row", gap: 8 };
    const headerTools: ViewStyle = { flexDirection: "row", alignItems: "center", gap: 8 };
    const sidebarButton: ViewStyle = {
      ...headerTools,
      minHeight: controlHeight,
      paddingHorizontal: 10,
      borderRadius: 8,
      borderColor: colors.border,
      borderWidth: 1,
    };
    const columnSheet: ViewStyle = {
      position: "absolute",
      left: 0,
      right: 0,
      bottom: 0,
      height: "75%",
      zIndex: 3,
      borderTopLeftRadius: 12,
      borderTopRightRadius: 12,
      borderTopWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface0,
      overflow: "hidden",
    };
    return {
      theme,
      fullscreenHeader: {
        ...headerTools,
        justifyContent: "space-between",
        minHeight: 52,
        paddingVertical: 6,
        paddingHorizontal: 16,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
        backgroundColor: colors.surface0,
      },
      headerTools,
      workspaceAction: { ...sidebarButton, borderColor: "transparent" },
      workspaceAccent: colors.accent,
      headerBrand: { ...headerTools, marginRight: 8 },
      brandText: {
        maxWidth: compact ? 100 : 240,
        flexShrink: 1,
        color: colors.foreground,
        fontSize: 16,
        fontWeight: "700",
      },
      brandIcon: { color: colors.statusWarning },
      headerModes: {
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 10,
        padding: 2,
        backgroundColor: colors.surface1,
      },
      headerDivider: { marginHorizontal: 2, height: 20, width: 1, backgroundColor: colors.border },
      sidebarButton,
      sidebarButtonActive: { ...sidebarButton, backgroundColor: colors.surface2 },
      sidebarButtonHover: {
        ...sidebarButton,
        backgroundColor: colors.surface2,
        borderColor: colors.foregroundMuted,
      },
      sidebarButtonText: { color: colors.foreground, fontSize: 12, fontWeight: "600" },
      // A provider is named as its owner named it, at any length: the note shrinks to the room
      // the toolbar has and never grows past this, so the other buttons keep their place.
      sidebarNoteButton: { ...sidebarButton, flexShrink: 1, minWidth: 0, maxWidth: 320 },
      sidebarNoteText: { flexShrink: 1 },
      hidden: { display: "none" },
      sessionRail: {
        flex: 1,
        borderRightWidth: 1,
        borderRightColor: colors.border,
        backgroundColor: colors.surface0,
      },
      sessionRailHeading: {
        ...headerTools,
        justifyContent: "space-between",
        paddingHorizontal: 14,
        paddingTop: 14,
        paddingBottom: 6,
      },
      sessionRailTitle: { color: colors.foreground, fontSize: 16, fontWeight: "700" },
      liveLabel: { ...headerTools, gap: 5 },
      liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.statusSuccess },
      liveText: { ...small, color: colors.foregroundMuted },
      screen: { flex: 1, backgroundColor: colors.surface0 },
      // No side padding here: the strip scrolls to the screen edge, and each row pads itself.
      header: { paddingTop: 8, gap: 8 },
      floor: { flex: 1 },
      floorDragging: { flex: 1, pointerEvents: "none" },
      // Top right: the scene's camera bar is at the bottom centre and its note under this corner.
      viewCorner: {
        position: "absolute",
        top: pad,
        right: pad,
        zIndex: 1,
        alignItems: "flex-end",
        gap: 4,
        maxWidth: 360,
        // A floor is busy under it, so the controls carry a ground, as the scene's note does.
        paddingVertical: CORNER_PAD,
        paddingHorizontal: 10,
        borderRadius: 8,
        borderWidth: CORNER_BORDER,
        borderColor: colors.border,
        backgroundColor: colors.surface1,
      },
      viewRow: { ...column, alignItems: "flex-end", gap: 4, paddingHorizontal: pad, paddingTop: 8 },
      viewControls: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "flex-end",
        flexWrap: "wrap",
        columnGap: 16,
        rowGap: 4,
      },
      officeRow: { flex: 1, flexDirection: "row" },
      column: {
        borderLeftWidth: 1,
        borderLeftColor: colors.border,
        backgroundColor: colors.surface0,
      },
      columnRail: {
        borderLeftWidth: 1,
        borderLeftColor: colors.border,
        backgroundColor: colors.surface0,
        paddingVertical: 8,
        paddingHorizontal: 4,
        alignItems: "center",
        gap: 8,
      },
      // Nothing is drawn at rest; the strip fills while it is dragged. It overlaps the column's
      // edge, so the drag starts anywhere on it. No col-resize cursor: ViewStyle's cursor takes
      // only "auto" and "pointer".
      columnHandle: { width: HANDLE, marginRight: -HANDLE, zIndex: 1 },
      columnHandleLit: {
        width: HANDLE,
        marginRight: -HANDLE,
        zIndex: 1,
        backgroundColor: colors.border,
      },
      columnHead: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 8,
        paddingHorizontal: 8,
        paddingVertical: 8,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
      },
      columnTabs: { ...segments, flexShrink: 1, flexWrap: "wrap" },
      columnTab: {
        flexDirection: "row",
        gap: 4,
        minHeight: controlHeight,
        minWidth: controlHeight,
        paddingHorizontal: 12,
        borderRadius: 9999,
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
      },
      columnAction: {
        flexDirection: "row",
        gap: 4,
        minHeight: controlHeight,
        minWidth: controlHeight,
        paddingHorizontal: 12,
        borderRadius: CONTROL_RADIUS,
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
      },
      columnBarTabs: { flex: 1, flexDirection: "row", gap: 4, paddingHorizontal: 4 },
      columnBarTab: {
        flex: 1,
        minWidth: 0,
        minHeight: controlHeight,
        paddingHorizontal: 2,
        paddingVertical: 4,
        borderRadius: 9999,
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
      },
      columnBarCaption: {
        maxWidth: "100%",
        fontSize: 12,
        lineHeight: 16,
        color: colors.foregroundMuted,
      },
      columnBarCaptionSelected: {
        maxWidth: "100%",
        fontSize: 12,
        lineHeight: 16,
        fontWeight: "600",
        color: colors.foreground,
      },
      columnTabsVertical: { alignItems: "center", gap: 4 },
      columnTabsScroll: { flexShrink: 1 },
      sessionList: {
        width: "100%",
        maxWidth: 880,
        alignSelf: "center",
        paddingHorizontal: pad,
        paddingVertical: 16,
        gap: 12,
      },
      composerWarning: { ...small, color: colors.statusWarning },
      sessionTab: {
        minHeight: controlHeight,
        flexDirection: "row",
        alignItems: "center",
        borderRadius: 9999,
        overflow: "hidden",
      },
      sessionTabMain: {
        minHeight: controlHeight,
        maxWidth: 160,
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingLeft: 12,
        flexShrink: 1,
      },
      sessionTabClose: {
        minHeight: controlHeight,
        minWidth: 28,
        alignItems: "center",
        justifyContent: "center",
        paddingRight: 8,
      },
      sessionTabCloseHidden: {
        minHeight: controlHeight,
        minWidth: 28,
        alignItems: "center",
        justifyContent: "center",
        paddingRight: 8,
        opacity: 0,
      },
      columnBody: { flex: 1 },
      columnAttention: { paddingVertical: 8 },
      columnBar: {
        flexDirection: "row",
        justifyContent: "space-around",
        alignItems: "center",
        paddingVertical: 4,
        borderTopWidth: 1,
        borderTopColor: colors.border,
        backgroundColor: colors.surface0,
      },
      sheetScrim: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 2 },
      dialogBody: { padding: compact ? 16 : 22, gap: 16 },
      // The floor's top quarter stays in view over the sheet, so the office is still there.
      columnSheet,
      sessionSheet: { ...columnSheet, height: "92%" },
      columnSheetHead: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingLeft: pad,
        paddingRight: 4,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
      },
      columnSheetTitle: { ...base, color: colors.foreground, fontWeight: "500" },
      // Each control is as tall as a touch target, so the row gap only keeps two targets apart.
      headerControls: {
        ...column,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "flex-end",
        flexWrap: "wrap",
        columnGap: 16,
        rowGap: 4,
        paddingHorizontal: pad,
      },
      headerProblems: { ...column, paddingHorizontal: pad, gap: 4 },
      // Two fields of 240 and the gap fit beside each other in the column, not on a phone.
      headerFields: {
        ...column,
        flexDirection: "row",
        flexWrap: "wrap",
        columnGap: 16,
        rowGap: 14,
      },
      headerField: { flexGrow: 1, flexBasis: 240, gap: 4 },
      headerFieldWide: { flexBasis: "100%", gap: 4 },
      fieldHint: { ...small, color: colors.foregroundMuted },
      fieldWarning: { ...small, color: colors.statusWarning },
      control,
      controlDisabled: { ...control, opacity: 0.5 },
      controlLabel: { ...base, color: colors.foregroundMuted },
      // An off track in the border colour disappears on a dark surface0, so off is the muted grey:
      // the surface0 thumb then stands 3:1 or more off it in every built-in theme. The thumb on
      // the accent is the accent's own ink, as in the app's switch: 3.1:1 or more in every
      // built-in theme, where surface0 falls to 3.0:1 in the dark one.
      switchOn: { ...track, alignItems: "flex-end", backgroundColor: colors.accent },
      switchOff: {
        ...track,
        alignItems: "flex-start",
        backgroundColor: colors.foregroundMuted,
      },
      switchOnThumb: { ...thumb, backgroundColor: colors.accentForeground },
      switchOffThumb: { ...thumb, backgroundColor: colors.surface0 },
      segments,
      segmentsDisabled: { ...segments, opacity: 0.5 },
      notesDays: { ...segments, flexWrap: "wrap" },
      notesDaysDisabled: { ...segments, flexWrap: "wrap", opacity: 0.5 },
      // As tall as the row's other controls and at least a touch target wide.
      segment: {
        minHeight: controlHeight,
        minWidth: TOUCH_CONTROL,
        paddingHorizontal: 12,
        borderRadius: 9999,
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
      },
      toolButton: {
        minHeight: controlHeight,
        minWidth: TOUCH_CONTROL,
        paddingHorizontal: 12,
        borderRadius: CONTROL_RADIUS,
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
      },
      // The app's chosen segment is surface3, which PluginTheme lacks: the plain button's grey.
      segmentFill: fill,
      segmentHoverFill: { ...fill, opacity: 0.1 },
      segmentText: { ...base, color: colors.foregroundMuted },
      segmentTextSelected: { ...base, color: colors.foreground },
      placeholderColor: colors.foregroundMuted,
      content: { ...column, paddingHorizontal: pad, paddingTop: pad, paddingBottom: 24, gap: 12 },
      muted: { ...base, color: colors.foregroundMuted },
      // A failure above a list that still shows: the app's bordered banner with the sentence in
      // the danger colour (docs/design.md section 11).
      bannerSlot: { ...column, paddingHorizontal: pad, paddingTop: 8 },
      banner: {
        padding: 12,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: colors.border,
        gap: 8,
      },
      bannerText: { ...base, color: colors.statusDanger },
      replay: {
        bar: {
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 16,
          paddingHorizontal: pad,
          paddingVertical: 10,
          borderBottomWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.surface1,
        },
        when: { gap: 2, minWidth: 180 },
        kicker: { ...small, color: colors.accent, fontWeight: "600" },
        clockRow: { flexDirection: "row", alignItems: "baseline", gap: 8 },
        day: { ...base, color: colors.foregroundMuted },
        // Tabular figures: the seconds change four times a second and must not shift the row.
        clock: {
          fontSize: 26,
          lineHeight: 32,
          fontWeight: "700",
          color: colors.foreground,
          fontVariant: ["tabular-nums"],
        },
        seen: { ...small, color: colors.foregroundMuted },
        middle: { flex: 1, minWidth: 260, gap: 8 },
        trackRow: { flexDirection: "row", alignItems: "center", gap: 8 },
        // A touch target's height around a thin rail.
        track: { flex: 1, height: 24, justifyContent: "center" },
        rail: { height: 6, borderRadius: 3, backgroundColor: colors.border, overflow: "hidden" },
        fill: { height: 6, backgroundColor: colors.accent },
        edge: { ...small, color: colors.foregroundMuted, fontVariant: ["tabular-nums"] },
        controls: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
      },
      // On a wide screen the rail gives the scroller the ring's room at each side, so the first
      // and the last entry keep their focus rings and still rest on the cards' rails.
      stripRail: compact ? column : { ...column, paddingHorizontal: pad - FOCUS_RING },
      stripScroll: { width: "100%" },
      // The padding leaves room for an entry's focus ring inside the scroll view. On a phone the
      // side padding puts the entries at rest on the cards' rails.
      strip: {
        gap: 8,
        paddingVertical: FOCUS_RING,
        paddingHorizontal: compact ? pad : FOCUS_RING,
      },
      stripWrap: {
        flexDirection: "row",
        flexWrap: "wrap",
        gap: 8,
        paddingVertical: FOCUS_RING,
        paddingHorizontal: FOCUS_RING,
      },
      stripFade: {
        position: "absolute",
        top: 0,
        right: 0,
        bottom: 0,
        width: STRIP_FADE,
        flexDirection: "row",
        pointerEvents: "none",
      },
      stripFadeSteps: [0.25, 0.5, 0.75, 1].map((opacity) => ({
        opacity,
        style: { flex: 1, backgroundColor: colors.surface0, opacity },
      })),
      stripItem,
      // A pressed row or entry keeps its own box: the fill is the pressedFill layer inside it.
      stripItemPressed: stripItem,
      pressedFill: fill,
      stripBody: { flexShrink: 1 },
      stripTitle: { ...base, color: colors.foreground },
      stripReason: {
        permission: { ...small, color: colors.statusWarning },
        error: { ...small, color: colors.statusDanger },
      },
      stripNote: {
        muted: { ...small, color: colors.foregroundMuted },
        warning: { ...small, color: colors.statusWarning },
        danger: { ...small, color: colors.statusDanger },
      },
      machineTrack: { height: 4, borderRadius: 2, overflow: "hidden" },
      machineTrackBase: fill,
      // As on the Resources screen: grey while all is well, so a colour means something.
      machineFill: {
        muted: { height: 4, backgroundColor: colors.foregroundMuted },
        warning: { height: 4, backgroundColor: colors.statusWarning },
        danger: { height: 4, backgroundColor: colors.statusDanger },
      },
      machineValue: {
        ...base,
        flexShrink: 0,
        color: colors.foreground,
        fontVariant: ["tabular-nums"],
      },
      machineRow: { gap: 8 },
      machineRowHead: { flexDirection: "row", alignItems: "baseline", gap: 12 },
      machineRowTitle: { ...base, flex: 1, minWidth: 0, color: colors.foreground },
      janitorBody: { gap: 4 },
      // Wider than a row's own gap, so its buttons stay with it.
      janitorRows: { gap: 20 },
      standupTeams: { gap: 16 },
      standupTeam: { gap: 6 },
      standupMeta: {
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        columnGap: 16,
        rowGap: 6,
      },
      standupHeading: { ...base, color: colors.foreground, fontWeight: "500" },
      standupBlocker: { ...base, color: colors.statusWarning },
      standupPeople: { gap: 6 },
      notesMonthBar: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
      },
      panelHeading: { ...base, color: colors.foreground, fontWeight: "700", fontSize: 19 },
      notesDateStrip: { alignItems: "center", gap: 6, paddingVertical: 4, paddingHorizontal: 2 },
      notesPaper: {
        padding: touch ? 12 : 20,
        backgroundColor: colors.surface1,
        borderColor: colors.border,
        borderWidth: 1,
        borderRadius: 12,
        gap: 8,
      },
      notesScroll: { flex: 1, minHeight: 0 },
      notesLinks: { paddingBottom: 8 },
      notesLinkRow: { alignSelf: "flex-start", paddingVertical: touch ? 8 : 2 },
      // PluginTheme has no link colour: the text's own, underlined.
      notesLink: { ...base, color: colors.foreground, textDecorationLine: "underline" },
      reviewRow: { gap: 8 },
      qaTeam: { gap: 12 },
      qaGroup: { gap: 10 },
      qaRow: { gap: 4 },
      qaTrouble: { ...small, color: colors.statusWarning },
      qaLog: { gap: 4 },
      qaLogBlock: {
        padding: 8,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface1,
      },
      qaLogText: { fontFamily: MONOSPACE, fontSize: 12, lineHeight: 18, color: colors.foreground },
      reviewAnswer: { gap: 4 },
      card: {
        backgroundColor: colors.surface1,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: colors.border,
        overflow: "hidden",
      },
      cardHeader: { paddingVertical: 12, paddingHorizontal: pad, gap: 2 },
      cardTitle: { ...base, color: colors.foreground, fontWeight: "500" },
      cardSubtitle: { ...small, color: colors.foregroundMuted },
      cardFoot: {
        borderTopWidth: 1,
        borderTopColor: colors.border,
        paddingHorizontal: pad - 4,
        paddingVertical: 4,
      },
      empty: { ...base, color: colors.foregroundMuted, paddingHorizontal: pad, paddingBottom: 12 },
      rowDivider: { borderTopWidth: 1, borderTopColor: colors.border },
      // A child row has 8 px under it and a top-level row 12.
      rowGroupEnd: { paddingBottom: 4 },
      row,
      rowPressed: row,
      rowChild,
      rowChildPressed: rowChild,
      lead: { height: 20, justifyContent: "center" },
      rowBody: { flex: 1, minWidth: 0, gap: 2 },
      rowHeading: { flexDirection: "row", alignItems: "center", gap: 8 },
      // Fills the line, so the state label sits on the row's trailing rail.
      rowTitle: { ...base, flex: 1, color: colors.foreground },
      rowState: {
        running: state(colors.foregroundMuted),
        idle: state(colors.foregroundMuted),
        starting: state(colors.foregroundMuted),
        warning: state(colors.statusWarning),
        danger: state(colors.statusDanger),
      },
      rowMeta: { ...small, color: colors.foregroundMuted },
      rowActivity: { ...small, color: colors.foreground },
      rowPermissions: {
        paddingLeft: pad + TEXT_RAIL,
        paddingRight: pad,
        paddingBottom: 12,
        gap: 12,
      },
      rowChildPermissions: {
        paddingLeft: pad + TEXT_RAIL * 2,
        paddingRight: pad,
        paddingBottom: 8,
        gap: 12,
      },
      listBar: compact
        ? { gap: 8 }
        : { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 12 },
      listTabScroll: { marginHorizontal: -pad },
      // On a phone the filters fill the strip, so the last one is not past its edge; a strip too
      // narrow for them (large text, long counts) still scrolls sideways.
      listTabScrollContent: { flexGrow: 1 },
      listTabs: {
        flexDirection: "row",
        alignItems: "center",
        gap: listTabs.between,
        paddingHorizontal: compact ? pad : 0,
        flexGrow: listTabs.flexGrow,
      },
      // A view switch's pill with its count beside the label; the fill is the segment's.
      listTab: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: listTabs.gap,
        minHeight: controlHeight,
        minWidth: TOUCH_CONTROL,
        paddingHorizontal: listTabs.paddingHorizontal,
        borderRadius: 9999,
        overflow: "hidden",
        flexGrow: listTabs.flexGrow,
      },
      listTabCount: { ...base, color: colors.foregroundMuted, fontVariant: ["tabular-nums"] },
      listSearch: compact ? lineInput : { ...lineInput, flexGrow: 1, flexBasis: 200 },
      // As tall as the title's line, so the figures sit on it.
      listFacts: {
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        minHeight: 20,
        flexShrink: 0,
      },
      listFact: { ...small, color: colors.foregroundMuted, fontVariant: ["tabular-nums"] },
      listContextTrack: { width: 40, height: 4, borderRadius: 2, overflow: "hidden" },
      listContextBase: fill,
      // As the host card's meters: grey while there is room, so a colour means something.
      listContextFill: {
        low: { height: 4, backgroundColor: colors.foregroundMuted },
        mid: { height: 4, backgroundColor: colors.statusWarning },
        high: { height: 4, backgroundColor: colors.statusDanger },
      },
      permission: { gap: 8 },
      // What the agent asks for is the thing to read before answering, so it is not in the
      // warning colour: the row's dot and its state word already carry that.
      permissionTitle: { ...base, color: colors.foreground },
      // The command or the file under the title: read before answering, so not the muted grey.
      permissionDetail: { ...small, color: colors.foreground, marginTop: -4 },
      // As the detail: read before answering, and tucked under the title as it is.
      planLines: { gap: 2, marginTop: -4 },
      planLine: { ...small, color: colors.foreground },
      permissionRisk: { ...small, color: colors.statusDanger },
      permissionNote: { ...small, color: colors.foregroundMuted },
      cacheNote: { ...small, color: colors.foregroundMuted },
      cacheSoon: { ...small, color: colors.statusWarning },
      actions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
      dot: {
        // Not the accent: on the default dark theme that is 2.8:1 against a card, dimmer than idle.
        running: dot(colors.statusSuccess),
        idle: dot(colors.foregroundMuted),
        // A ring, so starting differs from idle by shape as well as by its label.
        starting: {
          width: DOT,
          height: DOT,
          borderRadius: DOT / 2,
          borderWidth: 1.5,
          borderColor: colors.foregroundMuted,
        },
        warning: dot(colors.statusWarning),
        danger: dot(colors.statusDanger),
      },
      // Shrinks with its row, so a long error wraps instead of widening the screen.
      actionButton: { flexShrink: 1, maxWidth: "100%", gap: 4 },
      button,
      buttonFill: fill,
      buttonSpacer: { ...buttonLabel, height: 0, opacity: 0 },
      buttonPressed: { ...button, opacity: 0.85 },
      buttonPrimary,
      buttonPrimaryPressed: { ...buttonPrimary, opacity: 0.85 },
      buttonDisabled,
      buttonPrimaryDisabled: buttonDisabled,
      buttonTextDisabled: { ...buttonLabel, color: colors.foregroundMuted },
      buttonText: { ...buttonLabel, color: colors.foreground },
      buttonPrimaryText: { ...buttonLabel, color: colors.accentForeground },
      // No margin of its own: under a button the wrapper's gap places it, under a row of buttons
      // the block's gap does.
      actionError: { ...small, color: colors.statusDanger },
      sheet: { gap: 16 },
      sheetStatus: { gap: 4 },
      sheetActions: { gap: 8 },
      sheetField: { gap: 8 },
      sheetLabel: { ...base, color: colors.foregroundMuted, fontWeight: "500" },
      sheetText: { ...base, color: colors.foreground },
      // The app's form field (hosts/add-host/internal/add-host-modal.tsx) with its paddings and
      // hairline, three lines tall. The fill is surface1, not that field's surface2: the muted
      // placeholder is 4.39:1 on surface2 in the light theme and 4.63:1 on surface1.
      input: {
        ...prompt,
        minHeight: prompt.lineHeight * 3 + 26,
        paddingVertical: 12,
        paddingHorizontal: 16,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface1,
        color: colors.foreground,
        textAlignVertical: "top",
      },
      libraryHead: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
      libraryHeadText: { flex: 1, minWidth: 0, gap: 4 },
      searchInput: {
        ...prompt,
        minHeight: controlHeight,
        paddingVertical: 8,
        paddingHorizontal: 12,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface1,
        color: colors.foreground,
      },
      skillRow: {
        gap: 4,
        paddingVertical: 10,
        paddingHorizontal: 12,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface1,
      },
      skillName: { ...base, color: colors.foreground, fontWeight: "600" },
      libraryPanel: {
        gap: 12,
        padding: 12,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface1,
      },
      boardSection: {
        borderTopWidth: 1,
        borderTopColor: colors.border,
        paddingVertical: 12,
        paddingHorizontal: pad,
        gap: 8,
      },
      boardTitleRow: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
      },
      boardTitleWrap: {
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        columnGap: 12,
        rowGap: 8,
      },
      boardHeading: { flexDirection: "row", alignItems: "baseline", gap: 8, flexShrink: 1 },
      boardTitle: { ...small, color: colors.foregroundMuted, fontWeight: "500" },
      // A post and its buttons are one block: closer to each other than to the next post.
      boardPosts: { gap: 16 },
      boardPost: { gap: 8 },
      boardAgents: { gap: 6 },
      boardAgent: {
        borderRadius: 10,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface1,
        overflow: "hidden",
      },
      boardAgentHead: {
        flexDirection: "row",
        alignItems: "flex-start",
        gap: DOT_GAP,
        minHeight: TOUCH_CONTROL,
        paddingVertical: 12,
        paddingHorizontal: 12,
      },
      // The name of the steps under it, and what a press opens.
      boardAgentTitle: { ...base, color: colors.foreground, fontWeight: "500" },
      // Pulled up into the name's own padding, so the steps read as its lines, not as a second block.
      boardAgentSteps: {
        marginTop: -8,
        paddingLeft: 12 + TEXT_RAIL,
        paddingRight: 12,
        paddingBottom: 12,
        gap: 2,
      },
      boardTeams: { gap: 12 },
      boardTeam: { gap: 4 },
      boardTeamHead: {
        flexDirection: "row",
        alignItems: "center",
        alignSelf: "flex-start",
        maxWidth: "100%",
        minHeight: controlHeight,
        borderRadius: 6,
        paddingHorizontal: 5,
        gap: 4,
        overflow: "hidden",
      },
      boardTeamName: { ...base, flexShrink: 1, color: colors.foreground, fontWeight: "500" },
      lobbyForm: {
        padding: 12,
        gap: 6,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface1,
      },
      lobbyRecipient: {
        flexDirection: "row",
        alignItems: "center",
        alignSelf: "flex-start",
        maxWidth: "100%",
        minHeight: controlHeight,
        borderRadius: 6,
        paddingHorizontal: 5,
        gap: 8,
        overflow: "hidden",
      },
      lobbySection: { gap: 6 },
      // A section's name, as the app's structural labels are: sentence case at weight 500.
      lobbyHeading: { ...base, color: colors.foreground, fontWeight: "500" },
      // A card on the sheet's own surface: in a lane's tray it stands out from the tray, and
      // stacked it sits on the sheet as a row does, its border what groups it.
      lobbyTask: {
        borderRadius: 8,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface0,
        paddingHorizontal: 12,
      },
      lobbyTaskLine: { flexDirection: "row", alignItems: "center", gap: 8 },
      dutyCard: {
        borderRadius: 10,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface1,
        padding: 12,
        gap: 8,
      },
      dutyWhen: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
      dutyTime: { gap: 4 },
      dutyTimeInput: { ...lineInput, width: 88, paddingHorizontal: 12 },
      lobbyDelete: {
        minWidth: controlHeight,
        minHeight: controlHeight,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: 6,
        paddingHorizontal: 4,
      },
      lobbyDeleteText: { ...small, fontWeight: "500", color: colors.foregroundMuted },
      lobbyConfirm: { borderTopWidth: 1, borderColor: colors.border, paddingVertical: 10, gap: 8 },
      taskThread: { gap: 4 },
      taskCardThread: { gap: 4, paddingBottom: 8 },
      taskThreadButton: {
        minHeight: controlHeight,
        ...whenTouched(touch, { minWidth: TOUCH_CONTROL, alignItems: "center" }),
        alignSelf: "flex-start",
        justifyContent: "center",
        borderRadius: 6,
        paddingHorizontal: 4,
      },
      helperHeading: whenTouched(touch, { minHeight: TOUCH_CONTROL, justifyContent: "center" }),
      taskReplyRow: { flexDirection: "row", alignItems: "center", gap: 8 },
      taskActions: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
      taskButtons: {
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        flexGrow: 1,
        flexShrink: 1,
        minWidth: 0,
        gap: 8,
      },
      taskDelete: {
        minWidth: controlHeight,
        minHeight: controlHeight,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: 8,
      },
      kanban: { gap: 24 },
      kanbanLanes: { flexDirection: "row", alignItems: "flex-start", gap: LANE_GAP },
      kanbanScrollFrame: { position: "relative" },
      kanbanScroll: { marginHorizontal: -FOCUS_RING },
      kanbanColumns: {
        flexDirection: "row",
        alignItems: "flex-start",
        gap: LANE_GAP,
        padding: FOCUS_RING,
      },
      // Lanes share the width equally, none narrower than the 224 the layout counted on.
      kanbanLane: { ...lane, flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: LANE_MIN },
      kanbanLaneScrolled: { ...lane, width: LANE_SCROLLED },
      kanbanSection: { gap: 8 },
      kanbanFadeEnd: {
        position: "absolute",
        top: 0,
        right: -FOCUS_RING,
        bottom: 0,
        width: KANBAN_FADE,
        flexDirection: "row",
        pointerEvents: "none",
      },
      kanbanFadeStart: {
        position: "absolute",
        top: 0,
        left: -FOCUS_RING,
        bottom: 0,
        width: KANBAN_FADE,
        flexDirection: "row",
        pointerEvents: "none",
      },
      kanbanFadeStartSteps: [1, 0.75, 0.5, 0.25].map((opacity) => ({
        opacity,
        style: { flex: 1, backgroundColor: colors.surface0, opacity },
      })),
      // The line is centred too: a wrapping row packs its line at the top, so a heading without
      // Clear finished beside it would sit higher than Done's.
      kanbanHeading: {
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        alignContent: "center",
        justifyContent: "space-between",
        gap: 8,
        minHeight: controlHeight,
      },
      kanbanFold: {
        flexDirection: "row",
        alignItems: "center",
        flexGrow: 1,
        gap: 8,
        minHeight: TOUCH_CONTROL,
        borderRadius: 8,
      },
      laneTitle: { flexDirection: "row", alignItems: "baseline", gap: 8, flexShrink: 1 },
      laneCount: { ...base, color: colors.foregroundMuted },
      laneNeedsTitle: { ...base, color: colors.statusWarning, fontWeight: "500" },
      kanbanEmpty: { ...base, color: colors.foregroundMuted, paddingHorizontal: 4 },
      kanbanCards: { gap: 8 },
      kanbanNotes: { width: "100%", maxWidth: COLUMN, gap: 8 },
      noteCard: {
        borderRadius: 8,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface0,
        paddingTop: 12,
        paddingHorizontal: 12,
        gap: 4,
      },
      noteActions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
      noteDelete: {
        minHeight: controlHeight,
        justifyContent: "center",
        borderRadius: 8,
        paddingHorizontal: 4,
        marginLeft: "auto",
      },
      post: { gap: 4, paddingVertical: 4 },
      postMeta: { ...small, color: colors.foregroundMuted },
      postText: { ...base, color: colors.foreground },
      todoRow,
      todoRowDisabled: { ...todoRow, opacity: 0.5 },
      // Muted, not struck: the ticked box and the lane say it is done, and struck words are hard
      // to read.
      todoTextDone: { ...base, color: colors.foregroundMuted },
      chips: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
      // The padding leaves room for a chip's focus ring inside the scroller, and the scroller
      // reaches out by as much, so the chips at rest still stand on the sheet's rails.
      chipScroll: { marginHorizontal: -FOCUS_RING },
      chipRow: { flexDirection: "row", alignItems: "center", gap: 8, padding: FOCUS_RING },
      chip,
      // The chosen chip differs by more than tone: its outline is twice as heavy. The padding
      // gives the extra pixel back, so choosing a chip moves nothing.
      chipSelected: {
        ...chip,
        paddingHorizontal: 15,
        borderWidth: 2,
        backgroundColor: colors.surface2,
        borderColor: colors.foregroundMuted,
      },
      chipText: { ...base, color: colors.foregroundMuted },
      chipTextSelected: { ...base, color: colors.foreground },
      pickerField: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        minHeight: TOUCH_CONTROL,
        paddingVertical: 8,
        paddingHorizontal: 16,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface1,
        overflow: "hidden",
      },
      pickerFieldBody: { flex: 1, minWidth: 0 },
      pickerRows: { gap: 4 },
      officeCardRow: { ...pickerRow, alignItems: "center", gap: 12 },
      officeCardRowHover: {
        ...pickerRow,
        alignItems: "center",
        gap: 12,
        backgroundColor: colors.surface1,
        borderColor: colors.border,
      },
      officeCardText: { flex: 1, minWidth: 0, gap: 2 },
      pickerRow,
      // The chosen row differs by more than tone, as the chosen chip does: it has an outline.
      pickerRowSelected: {
        ...pickerRow,
        backgroundColor: colors.surface2,
        borderColor: colors.foregroundMuted,
      },
      pickerDetailSelected: { ...small, color: colors.foreground },
      // As wide as the dot even without one, so "Nobody" starts on the agents' rail.
      pickerLead: { width: DOT, height: 20, justifyContent: "center" },
      pickerSearch: lineInput,
      newAgentHeader: {
        paddingHorizontal: pad,
        paddingVertical: 8,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
      },
      newAgentFooter: {
        paddingHorizontal: pad,
        paddingVertical: 10,
        gap: 6,
        backgroundColor: colors.surface0,
        borderTopWidth: 1,
        borderTopColor: colors.border,
      },
      newAgentSelector: {
        minHeight: 40,
        ...whenTouched(touch, { minHeight: TOUCH_CONTROL }),
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingHorizontal: 12,
        gap: 6,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 8,
        backgroundColor: colors.surface1,
      },
      quietButton: {
        alignSelf: "flex-start",
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        minHeight: controlHeight,
        paddingHorizontal: 16,
        borderRadius: CONTROL_RADIUS,
        borderWidth: 1,
        borderColor: colors.border,
      },
      newAgentForm: { padding: pad, gap: 16 },
      newAgentWorkspaces: { maxHeight: 160 },
      fieldInput: lineInput,
      iconColor: colors.foregroundMuted,
      scene: { flex: 1, minHeight: SCENE_MIN_HEIGHT },
      sceneStatus: { ...column, ...base, color: colors.foregroundMuted, padding: pad },
      // Top left, under the view corner's row of controls: a phone's corner takes most of the
      // top, and a wide floor can be 320 px, too narrow for the two side by side. The scene's
      // camera bar is at the bottom centre. The corner's unsaved-view line, when shown, is not
      // counted.
      sceneNote: {
        position: "absolute",
        left: pad,
        top: pad + controlHeight + 2 * (CORNER_PAD + CORNER_BORDER) + 8,
        maxWidth: 360,
        zIndex: 1,
        paddingVertical: 6,
        paddingHorizontal: 10,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface1,
        pointerEvents: "none",
      },
      sceneNoteText: { ...small, color: colors.foregroundMuted },
      host: hostStyles(colors, compact, touch),
      sessions: sessionStyles(colors, touch),
      transcript: transcriptStyles(colors, touch),
      messenger: messengerStyles(theme, compact, touch),
      sessionFilter: { flexGrow: 1, paddingHorizontal: 4 },
      activityTop: { paddingHorizontal: pad, paddingTop: pad, paddingBottom: 12, gap: 10 },
      activityHeading: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
      },
      activityTitle: { fontSize: 19, lineHeight: 25, fontWeight: "600", color: colors.foreground },
      activityTabs: {
        ...segments,
        padding: 3,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface1,
      },
      activityChips: { flexDirection: "row", flexWrap: "wrap", gap: 5 },
      activityChip: {
        minHeight: touch ? TOUCH_CONTROL : 26,
        paddingHorizontal: 8,
        borderWidth: 1,
        borderColor: colors.border,
      },
      activityChipText: { ...small },
      activityCard: {
        marginHorizontal: pad,
        marginBottom: 8,
        borderWidth: 1,
        borderRadius: 10,
        borderColor: colors.border,
        backgroundColor: colors.surface1,
        overflow: "hidden",
      },
      activityWorking: { ...small, color: colors.statusSuccess, fontWeight: "600" },
      activityCount: { ...small, color: colors.statusWarning, fontWeight: "700" },
      activityCardBody: { padding: 12 },
      activityEntries: { gap: 5 },
      activityCardTitle: { ...base, flex: 1, fontWeight: "600", color: colors.foreground },
      activityLine: { ...base, lineHeight: 20, color: colors.foreground },
      activityActions: { paddingHorizontal: 12, paddingBottom: 12, alignItems: "flex-start" },
      panelTop: { paddingHorizontal: pad, paddingTop: pad, paddingBottom: 8, gap: 8 },
      panelLive: { flexDirection: "row", alignItems: "center", gap: 8 },
      panelLiveText: { ...small, color: colors.foregroundMuted },
      panelChips: { ...segments, flexWrap: "wrap" },
      panelCount: { color: colors.foregroundMuted },
      panelFeed: { paddingBottom: 24 },
      panelTime: { ...small, flexShrink: 0, color: colors.foregroundMuted },
      chatList: { paddingHorizontal: pad, paddingVertical: 14, gap: 12 },
      chatRow,
      chatRowMine: { ...chatRow, justifyContent: "flex-end" },
      chatAvatar: {
        width: 32,
        height: 32,
        borderRadius: 16,
        alignItems: "center",
        justifyContent: "center",
      },
      // The disc is a shirt's shade, 4.5:1 or better against white.
      chatAvatarText: { ...small, fontWeight: "500", color: "#FFFFFF" },
      chatBubble,
      chatBubbleMine: { ...chatBubble, backgroundColor: colors.surface2 },
      chatName: { ...small, fontWeight: "500", color: colors.foreground },
      chatMeta: { ...small, color: colors.foregroundMuted },
      chatText: { ...base, color: colors.foreground },
      chatQuote: {
        flexShrink: 1,
        borderLeftWidth: 2,
        borderLeftColor: colors.border,
        paddingLeft: 8,
      },
      chatSystem: {
        ...small,
        textAlign: "center",
        color: colors.foregroundMuted,
        paddingVertical: 4,
      },
      chatChip: {
        alignSelf: "flex-start",
        justifyContent: "center",
        minHeight: 28,
        paddingHorizontal: 12,
        borderRadius: 9999,
        borderWidth: 1,
        borderColor: colors.border,
        overflow: "hidden",
      },
      chatReactions: { flexDirection: "row", flexWrap: "wrap", gap: 4 },
      chatReaction,
      // The segment's chosen fill is a layer of its own, which a style cannot add: the outline.
      chatReactionOn: { ...chatReaction, borderColor: colors.foreground },
      chatActions,
      chatTyping: {
        ...small,
        minHeight: small.lineHeight,
        color: colors.foregroundMuted,
        paddingHorizontal: pad,
      },
      chatMentions: {
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 8,
        backgroundColor: colors.surface1,
        maxHeight: 224,
      },
      chatBadge: {
        position: "absolute",
        top: -4,
        right: -4,
        minWidth: 18,
        height: 18,
        borderRadius: 9,
        paddingHorizontal: 4,
        backgroundColor: colors.accent,
      },
      chatBadgeText: {
        fontSize: 12,
        lineHeight: 18,
        fontWeight: "500",
        textAlign: "center",
        color: colors.accentForeground,
      },
    };
  }, [theme, compact, touchScreen]);
}
