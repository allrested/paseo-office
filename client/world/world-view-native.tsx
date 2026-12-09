import { useSceneBrand } from "../office-brand-context.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View } from "react-native";
import { Text } from "../text.js";
import { worldBrand, type WorldPlan } from "./adapter.js";
import { pickFrame, type HtmlFrameHandle, type ScriptFrameHandle } from "./frame-kit.js";
import { StreetEvents } from "./street-events.js";
import { useLife } from "./use-life.js";
import { tellWhereabouts } from "./whereabouts.js";
import { useStreetStart } from "./use-street-kit.js";
import { useSceneWords } from "./use-scene-words.js";
import { useWorldFeed } from "./use-world-feed.js";
import type { WorldApi } from "./world-api.js";
import { createWorldBridge, type WorldBridge } from "./world-bridge.js";
import { worldHtmlDocument } from "./world-document.js";
import { bridgePageScript } from "./world-bridge-page.js";
import { htmlTransport, scriptTransport, type WorldTransport } from "./world-transport.js";
import { WorldLoading } from "./world-loading.js";
import { messageOf } from "./world-loader.js";
import {
  useHomeDeparture,
  useStandupBell,
  useWorldScript,
  worldStartOptions,
  type WorldLatest,
} from "./world-view-shared.js";
import type { WorldViewProps } from "./world-view.js";

const noFocus = () => undefined;
/** How long the page has to say it is ready before the 3D view gives way to the 2D office. */
const READY_WITHIN_MS = 15_000;

type WorldViewNativeSceneProps = Omit<WorldViewProps, "plan"> & {
  plan: WorldPlan;
  street: { kit: string | null } | null;
};

/**
 * The office in 3D where there is no DOM to open a frame in: the kit's HtmlFrame (Paseo 0.20 and
 * later) or, in a fork build, its ScriptFrame runs the scene's script, and a bridge gives this view
 * the scene's API over messages. The surface renders it only where the kit has one of them.
 * Whether the phone can draw it is found in the page: with no WebGL2 the scene posts a problem, and the surface gives way to the 2D office.
 *
 * `focusApp` has nothing to do here: a page of a WebView does not take the app's keys. Photo mode is
 * off, since a WebView cannot keep a download.
 */
function WorldViewNativeScene({
  model,
  theme,
  styles,
  plan,
  scene,
  night,
  street,
  focusRoomId,
  focusRequest,
  selectedAgentId,
  onSelectAgent,
  onSelectBoard,
  machine,
  onOpenMachine,
  onOpenResources,
  onOpenAgentWorkspace,
  onOpenLibrary,
  onOpenNotes,
  onPhotoReady,
  meeting,
  weather,
  incidents,
  warned,
  onOpenIncidents,
  onOpenDuties,
  onDutyActed,
  onProblem,
  sound,
}: WorldViewNativeSceneProps) {
  const picked = useMemo(pickFrame, []);
  const onBell = useStandupBell();
  const onWentHome = useHomeDeparture();
  // With the 3D view closed nobody is anywhere the scene could say.
  useEffect(() => () => tellWhereabouts({}), []);
  const { life, say: onLife, tell: onTenure } = useLife();
  const words = useSceneWords();
  const brand = useSceneBrand();
  const latest = useRef<WorldLatest>({
    model,
    theme,
    focusRoomId,
    selectedAgentId,
    onSelectAgent,
    onSelectBoard,
    onOpenMachine,
    onOpenResources,
    onOpenAgentWorkspace,
    onOpenLibrary,
    onOpenNotes,
    onOpenIncidents,
    onOpenDuties,
    onDutyActed,
    onBell,
    onLife,
    onWentHome,
    onTenure,
    scene,
    night,
    street,
    onSound: sound.set,
    onProblem,
  });
  useEffect(() => {
    latest.current = {
      model,
      theme,
      focusRoomId,
      selectedAgentId,
      onSelectAgent,
      onSelectBoard,
      onOpenMachine,
      onOpenResources,
      onOpenAgentWorkspace,
      onOpenLibrary,
      onOpenNotes,
      onOpenIncidents,
      onOpenDuties,
      onDutyActed,
      onBell,
      onLife,
      onWentHome,
      onTenure,
      scene,
      night,
      street,
      onSound: sound.set,
      onProblem,
    };
  });

  const script = useWorldScript(picked !== null, onProblem);
  const page = useMemo(() => (script === null ? null : bridgePageScript(script)), [script]);
  // HtmlFrame takes a document, with the page's script inline; its size is far under what a
  // WebView takes as `source.html`.
  const html = useMemo(() => (page === null ? null : worldHtmlDocument(page)), [page]);
  const htmlFrame = useRef<HtmlFrameHandle | null>(null);
  const scriptFrame = useRef<ScriptFrameHandle | null>(null);
  const bridge = useRef<WorldBridge | null>(null);
  const [api, setApi] = useState<WorldApi | null>(null);
  const [pageReady, setPageReady] = useState(false);
  const readyRef = useRef(false);

  // The frame is mounted when this runs, so its handle is there. The bridge holds its posts until
  // the page says it is ready, in order: start goes first, then whatever the feed sends once `api`
  // is set.
  useEffect(() => {
    const transport = transportOf(htmlFrame.current, scriptFrame.current);
    if (!brand || words.status !== "ready" || page === null || transport === null) return undefined;
    readyRef.current = false;
    const lateTimer = setTimeout(
      () => latest.current.onProblem("The 3D view did not start in time."),
      READY_WITHIN_MS,
    );
    const made = createWorldBridge(
      (message) => transport.post(message),
      onPhotoReady,
      () => {
        clearTimeout(lateTimer);
        readyRef.current = true;
        setPageReady(true);
      },
    );
    decode.current = transport.decode;
    bridge.current = made;
    try {
      made.api.start(
        worldStartOptions(latest, {
          focus: noFocus,
          brand: worldBrand(brand),
          photo: false,
          language: words.language,
          words: words.words,
          plan,
        }),
      );
    } catch (error) {
      clearTimeout(lateTimer);
      latest.current.onProblem(messageOf(error));
      return undefined;
    }
    setApi(made.api);
    return () => {
      clearTimeout(lateTimer);
      readyRef.current = false;
      setPageReady(false);
      made.api.stop();
      bridge.current = null;
      setApi(null);
    };
  }, [page, plan, brand, words.status, words.language, words.words, onPhotoReady]);

  const { note: feedNote } = useWorldFeed(api, {
    model,
    theme,
    focusRoomId,
    focusRequest,
    selectedAgentId,
    life,
    machine,
    meeting,
    weather,
    incidents,
    streetNote: street?.kit === null,
    night,
    sound: sound.on,
    plan,
    warned,
  });

  const decode = useRef<WorldTransport["decode"]>(() => undefined);
  const onMessage = useCallback((raw: unknown) => bridge.current?.receive(decode.current(raw)), []);
  const lateScriptErrors = useRef(0);
  const onError = useCallback(
    // ScriptFrame says what failed in text; HtmlFrame in an event. HtmlFrame's bootstrap reports
    // any uncaught error or rejected promise of the page as "script": once the scene is up one
    // such is not worth the whole floor, so it is logged, once, and the floor stays.
    (error: string | { type?: string; message: string }) => {
      if (typeof error === "string") return latest.current.onProblem(error);
      if (error.type === "script" && readyRef.current) {
        if (lateScriptErrors.current++ === 0) console.warn("Office 3D page:", error.message);
        return undefined;
      }
      return latest.current.onProblem(error.message);
    },
    [],
  );

  const note = feedNote ?? words.note;
  return (
    <View style={styles.scene}>
      {picked?.kind === "html" && html !== null && words.status === "ready" ? (
        <picked.Frame
          key={words.language}
          ref={htmlFrame}
          html={html}
          fill
          onMessage={onMessage}
          onError={onError}
        />
      ) : null}
      {picked?.kind === "script" && page !== null && words.status === "ready" ? (
        <picked.Frame
          key={words.language}
          ref={scriptFrame}
          script={page}
          title="Office in 3D"
          onMessage={onMessage}
          onError={onError}
        />
      ) : null}
      {api && street ? <StreetEvents api={api} /> : null}
      {api === null || !pageReady ? (
        <Text style={styles.sceneStatus}>Loading the 3D view...</Text>
      ) : null}
      {api !== null && note !== null ? (
        <View style={styles.sceneNote}>
          <Text style={styles.sceneNoteText}>{note}</Text>
        </View>
      ) : null}
    </View>
  );
}

/** The bridge's way across whichever frame is mounted, or null when none is. */
function transportOf(
  html: HtmlFrameHandle | null,
  script: ScriptFrameHandle | null,
): WorldTransport | null {
  if (html !== null) return htmlTransport(html);
  return script === null ? null : scriptTransport(script);
}

/**
 * The office in 3D on the phone's frame, on the host's plan. A changed plan unmounts the frame and
 * mounts a new one: the scene's page starts once.
 */
export function WorldViewNative({ plan, streetOn = false, scene, ...rest }: WorldViewProps) {
  const { street, loading } = useStreetStart(scene ? scene === "city" : streetOn);
  if (loading || plan === null) return <WorldLoading styles={rest.styles} />;
  return (
    <WorldViewNativeScene
      key={plan + (scene ?? String(street !== null))}
      scene={scene}
      street={street}
      plan={plan}
      {...rest}
    />
  );
}
