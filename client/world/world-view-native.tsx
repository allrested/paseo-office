import { useSceneBrand } from "../office-brand-context.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View } from "react-native";
import { Text } from "../text.js";
import { worldBrand, type WorldPlan } from "./adapter.js";
import { kitScriptFrame, type ScriptFrameHandle } from "./script-frame-kit.js";
import { StreetEvents } from "./street-events.js";
import { useLife } from "./use-life.js";
import { tellWhereabouts } from "./whereabouts.js";
import { useStreetStart } from "./use-street-kit.js";
import { useSceneWords } from "./use-scene-words.js";
import { useWorldFeed } from "./use-world-feed.js";
import type { WorldApi } from "./world-api.js";
import { createWorldBridge, type WorldBridge } from "./world-bridge.js";
import { bridgePageScript } from "./world-bridge-page.js";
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

type WorldViewNativeSceneProps = Omit<WorldViewProps, "plan"> & {
  plan: WorldPlan;
  street: { kit: string | null } | null;
};

/**
 * The office in 3D where there is no DOM to open a frame in: a ScriptFrame of the kit runs the
 * scene's script, and a bridge gives this view the scene's API over messages. The surface renders
 * it only where the kit has ScriptFrame. Whether the phone can draw it is found in the page: with no
 * WebGL2 the scene posts a problem, and the surface gives way to the 2D office.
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
  const Frame = kitScriptFrame();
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

  const script = useWorldScript(Frame !== null, onProblem);
  const page = useMemo(() => (script === null ? null : bridgePageScript(script)), [script]);
  const frame = useRef<ScriptFrameHandle | null>(null);
  const bridge = useRef<WorldBridge | null>(null);
  const [api, setApi] = useState<WorldApi | null>(null);

  // The frame is mounted when this runs, so its handle is there. Its posts wait for the page, in
  // order: start goes first, then whatever the feed sends once `api` is set.
  useEffect(() => {
    const handle = frame.current;
    if (!brand || words.status !== "ready" || page === null || handle === null) return undefined;
    const made = createWorldBridge((text) => handle.post(text), onPhotoReady);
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
      latest.current.onProblem(messageOf(error));
      return undefined;
    }
    setApi(made.api);
    return () => {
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

  const onMessage = useCallback((text: string) => bridge.current?.receive(text), []);
  const onError = useCallback((message: string) => latest.current.onProblem(message), []);

  const note = feedNote ?? words.note;
  return (
    <View style={styles.scene}>
      {Frame !== null && page !== null && words.status === "ready" ? (
        <Frame
          key={words.language}
          ref={frame}
          script={page}
          title="Office in 3D"
          onMessage={onMessage}
          onError={onError}
        />
      ) : null}
      {api && street ? <StreetEvents api={api} /> : null}
      {api === null ? <Text style={styles.sceneStatus}>Loading the 3D view...</Text> : null}
      {api !== null && note !== null ? (
        <View style={styles.sceneNote}>
          <Text style={styles.sceneNoteText}>{note}</Text>
        </View>
      ) : null}
    </View>
  );
}

/**
 * The office in 3D on the phone's script frame, on the host's plan. A changed plan unmounts the
 * `ScriptFrame` and mounts a new one: the scene's page starts once.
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
