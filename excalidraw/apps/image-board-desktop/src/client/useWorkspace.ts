import { copy, getProviderLabel } from "../ui/copy";
import { withViewport } from "../../kernel/sceneCodec";
import type { SceneChange } from "../../kernel/sceneModel";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useProjectLoading, type ProjectLoad } from "./useProjectLoading";
import type {
  GenerationJob,
  StartGenerationInput,
} from "../../kernel/generation/engine";
import type { ProviderConfigSnapshot } from "../../kernel/generation/settingsStore";
import type {
  CustomProviderModel,
  ProviderId,
} from "../../kernel/generation/providerTypes";
import type { ActivityCounts, ActivitySnapshot } from "../../kernel/roomActivity";
import { SceneSync } from "./sceneSync";
import { isProjectInUse, KernelHttpClient } from "./kernelClient";
import {
  resolveHostContext,
  type ClientViewportState,
  type HostContext,
  type ImageRecord,
  type LinkedDirectorySnapshot,
  type ProjectSnapshotPayload,
  type RoomEvent,
} from "./types";

export interface OpenTab {
  roomId: string;
  closing?: boolean;
  projectId: string;
  name: string;
  projectPath?: string;
  workspacePath?: string;
  workspaceId?: string;
  workspaceName?: string;
  totals?: ActivitySnapshot;
  activity?: ActivityCounts;
}

// Use cumulative counters so a reconnect can replay the latest state without
// duplicating notifications or losing deliveries made while disconnected.
function updateActivity(tab: OpenTab, totals: ActivitySnapshot, reading: boolean): OpenTab {
  const delta = (field: "delivered" | "completed" | "failed") =>
    reading ? 0 : (tab.activity?.[field] ?? 0) + totals[field] - (tab.totals?.[field] ?? 0);
  return { ...tab, totals, activity: {
    agent: totals.agent, generating: totals.generating,
    delivered: delta("delivered"), completed: delta("completed"), failed: delta("failed"),
  }};
}

export function tabLabel(tab: OpenTab, tabs: OpenTab[]) {
  const root = (t: OpenTab) => t.workspacePath ?? t.projectPath;
  const project = (t: OpenTab) => t.workspaceName || root(t)?.split(/[\\/]/).pop();
  const matches = tabs.filter(t => t.name === tab.name && root(t) !== root(tab));
  if (!matches.length) return tab.name;
  const name = project(tab);
  const prefix = matches.some(t => project(t) === name) ? root(tab) : name;
  return prefix ? prefix + " · " + tab.name : tab.name;
}

export interface DeliveryNotice {
  id: number;
  task?: string;
  elementIds: string[];
  linkedDirectory?: string;
}

const message = (err: unknown) => err instanceof Error ? err.message : String(err);

export function useWorkspace() {
  const [host, setHost] = useState<HostContext | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [projects, setProjects] = useState<import("../ui/uiTypes").RecentProjectEntry[]>([]);
  const [libraryStatus, setLibraryStatus] = useState<"loading" | "loaded" | "failed">("loading");
  const libraryRequest = useRef(0);
  const [tabs, setTabs] = useState<OpenTab[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [libraryVersion, setLibraryVersion] = useState(0);
  const [snapshot, setSnapshot] = useState<ProjectSnapshotPayload | null>(null);
  const [linkedReady, setLinkedReady] = useState(false);
  const [linked, setLinked] = useState<LinkedDirectorySnapshot>({ roots: [], files: [] });
  const [providerConfig, setProviderConfig] =
    useState<ProviderConfigSnapshot | null>(null);
  const [generationJobs, setGenerationJobs] = useState<GenerationJob[]>([]);
  const { loadingProject, projectFeedback, setPending } = useProjectLoading();
  const [navigationError, setNavigationError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string } | null>(null);
  const [deliveryNotice, setDeliveryNotice] = useState<DeliveryNotice | null>(null);
  const [locateSignal, setLocateSignal] = useState<{
    seq: number;
    revealCanvas?: boolean;
    elementId?: string;
    fileId?: string;
  } | null>(null);
  const [remoteSceneVersion, setRemoteSceneVersion] = useState(0);

  const clientIdRef = useRef(
    `ui-${Math.random().toString(36).slice(2, 10)}`,
  );
  const views = useRef(new Map<string, ClientViewportState>());
  const linking = useRef<string | null>(null);
  const linkedRequest = useRef(0);
  const linkedRevision = useRef(0);
  const boardKey = useRef<string | null>(null);
  const viewportRef = useRef<ClientViewportState | null>(null);
  const wsRef = useRef<ReturnType<KernelHttpClient["connectRoomWs"]> | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncRef = useRef<SceneSync | null>(null);
  const current = useRef<string | null>(null);
  const navigation = useRef(0);
  const discarding = useRef(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [session, setSession] = useState(0);
  const [roomClosed, setRoomClosed] = useState(false);

  const client = useMemo(
    () => (host ? new KernelHttpClient(host.kernelBaseUrl, host.token) : null),
    [host],
  );

  const activityChannel = useRef<ReturnType<KernelHttpClient["connectActivity"]> | null>(null);
  const watchTabs = host?.mode === "desktop" && tabs.length > 0;
  useEffect(() => {
    if (!client || !watchTabs) return;
    const channel = client.connectActivity(({ roomId, activity }) => {
      const active = current.current;
      setTabs(prev => {
        const tab = prev.find(item => item.roomId === roomId);
        if (!tab || (activity && tab.totals && activity.version <= tab.totals.version)) return prev;
        const next = activity ? updateActivity(tab, activity, tab.projectId === active)
          : { ...tab, activity: undefined, totals: undefined };
        return prev.map(item => item === tab ? next : item);
      });
    });
    activityChannel.current = channel;
    return () => { channel.close(); activityChannel.current = null; };
  }, [client, watchTabs]);

  useEffect(() => { activityChannel.current?.watch(tabs); }, [tabs, client]);

  const showNotice = useCallback((text: string) => setNotice({ text }), []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 3200);
    return () => clearTimeout(timer);
  }, [notice]);

  // 1) Boot host context (Electron Desktop or Embedded Agent Board)
  useEffect(() => {
    let cancelled = false;
    void resolveHostContext()
      .then((ctx) => {
        if (!cancelled) setHost(ctx);
      })
      .catch((err) => {
        if (!cancelled) {
          setBootError(err instanceof Error ? err.message : String(err));
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const refreshProjects = useCallback(async () => {
    if (!client || host?.mode !== "desktop") return;
    const request = ++libraryRequest.current;
    try {
      const { projects: list, recent } = await client.listProjects();
      if (request !== libraryRequest.current) return;
      const available = new Map(list.map(p => [p.projectPath, p]));
      const entries: import("../../kernel/types").RecentProjectEntry[] = recent ?? list.map(p => ({ ...p, lastOpenedAt: "" }));
      setProjects(entries.map(entry => {
        const match = available.get(entry.projectPath);
        const valid = !entry.workspaceId && match && (match.projectId === entry.projectId || entry.projectId === entry.projectPath);
        return { ...entry, name: valid ? match.name : entry.name,
          selectionAvailability: entry.workspaceId || valid ? "available" as const : "unavailable" as const };
      }).sort((a, b) => (Date.parse(b.lastOpenedAt) || 0) - (Date.parse(a.lastOpenedAt) || 0)));
      setLibraryStatus("loaded");
    } catch (err) {
      if (request !== libraryRequest.current) return;
      setLibraryStatus("failed");
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [client, host?.mode]);

  const refreshProviders = useCallback(
    async (scopedProjectId?: string) => {
      if (!client || host?.mode !== "desktop") return;
      try {
        const cfg = await client.getGenerationProviders(scopedProjectId);
        if (!scopedProjectId || current.current === scopedProjectId) setProviderConfig(cfg);
      } catch {
        // Ignore transient provider fetch errors.
      }
    },
    [client, host?.mode],
  );

  const refreshGenerationJobs = useCallback(
    async (projectId: string) => {
      if (!client || host?.mode !== "desktop") return;
      try {
        const { jobs } = await client.listGenerationJobs(projectId);
        if (current.current === projectId) setGenerationJobs(jobs);
      } catch {
        // Ignore transient job list errors.
      }
    },
    [client, host?.mode],
  );

  const refreshLinked = useCallback(
    async (projectId: string) => {
      if (!client) return;
      const request = ++linkedRequest.current;
      try {
        const snap = await client.getLinkedDirectories(projectId);
        if (request === linkedRequest.current && current.current === projectId) {
          setLinked(snap);
          setLinkedReady(true);
        }
      } catch {
        // Ignore linked fetch errors during transitions.
      }
    },
    [client],
  );

  const flushPendingSave = useCallback(async (retry = true) => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = null;
    const sync = syncRef.current;
    if (discarding.current) return false;
    if (!sync?.dirty) return true;
    try {
      await sync.flush();
      if (syncRef.current === sync) setSaveError(null);
      return true;
    } catch (err) {
      if (syncRef.current === sync) {
        setSaveError(message(err));
        const status = (err as { status?: number }).status;
        if (retry && !sync.conflicted && (!status || status >= 500)) {
          saveTimerRef.current = setTimeout(() => void flushPendingSave(false), 1200);
        }
      }
      return false;
    }
  }, []);

  const activateProjectSnapshot = useCallback(
    (snap: ProjectSnapshotPayload | null) => {
      setSession(v => v + 1);
      current.current = snap?.projectId ?? null;
      if (boardKey.current && viewportRef.current) views.current.set(boardKey.current, viewportRef.current);
      boardKey.current = snap?.meta.workspaceId ? snap.projectId : null;
      const view = boardKey.current && views.current.get(boardKey.current);
      if (snap && view) {
        setSnapshot({ ...snap, scene: withViewport(snap.scene, view) });
      } else setSnapshot(snap);
      setActiveProjectId(current.current);
      setNavigationError(null);
      setNotice(null);
      setError(snap?.readOnlyReason ? `只读 · ${snap.readOnlyReason}` : null);
      setSaveError(null);
      setRoomClosed(!!snap?.readOnlyReason);
      setDeliveryNotice(null);
      setLocateSignal(null);
      setLinkedReady(false);
      setLinked({ roots: [], files: [] });
      setGenerationJobs([]);
      viewportRef.current = null;
      setRemoteSceneVersion(0);
      syncRef.current = null;
      if (!snap || !client) return;
      const { projectId } = snap;
      const reload = async () => {
        const latest = await client.getSnapshot(projectId);
        if (latest.roomId !== snap.roomId) throw new Error("项目已重新打开，请重新选择项目。");
        setSnapshot(prev => prev?.projectId === projectId
          ? { ...prev, imageRecords: { ...prev.imageRecords, ...latest.imageRecords } } : prev);
        return latest;
      };
      const sync: SceneSync = new SceneSync(snap,
        change => client.updateScene(projectId, { ...change, roomId: snap.roomId, origin: clientIdRef.current }),
        reload,
        ({ scene, seq }, remote) => {
          if (syncRef.current !== sync) return;
          setSnapshot(prev => prev?.projectId === projectId ? { ...prev, scene, seq } : prev);
          if (remote) setRemoteSceneVersion(v => v + 1);
        });
      syncRef.current = sync;
      const tab = {
        projectId, roomId: snap.roomId, name: snap.meta.name,
        projectPath: snap.projectPath, workspacePath: snap.workspacePath,
        workspaceId: typeof snap.meta.workspaceId === "string" ? snap.meta.workspaceId : undefined,
        workspaceName: snap.workspaceName,
      };
      setTabs(prev => {
        const old = prev.find(t => t.projectId === projectId);
        const prior = old?.roomId === snap.roomId ? old.totals : undefined;
        const totals = prior && (!snap.activity || prior.version > snap.activity.version) ? prior : snap.activity;
        const next = totals ? updateActivity(tab, totals, true) : tab;
        return old ? prev.map(t => t === old ? next : t) : [...prev, next];
      });
      void refreshLinked(projectId);
      void refreshGenerationJobs(projectId);
      void refreshProviders(projectId);
    },
    [client, refreshGenerationJobs, refreshLinked, refreshProviders],
  );

  const navigate = useCallback(async (
    target: ProjectLoad,
    load: (attempt: string) => Promise<ProjectSnapshotPayload | null>,
  ) => {
    const ticket = ++navigation.current;
    setNavigationError(null);
    setNotice(null);
    setPending(target);
    try {
      if (!(await flushPendingSave()) || ticket !== navigation.current) return false;
      const attempt = `${clientIdRef.current}:${ticket}`;
      const snap = await load(attempt);
      // Edits can arrive while the next project is loading.
      if (ticket !== navigation.current || !(await flushPendingSave()) || ticket !== navigation.current) {
        if (snap) await client?.closeProject(snap.projectId, clientIdRef.current, snap.roomId, attempt);
        return false;
      }
      activateProjectSnapshot(snap);
      void refreshProjects();
      return true;
    } catch (err) {
      if (ticket === navigation.current) {
        if (isProjectInUse(err)) showNotice(err.message);
        else setNavigationError(message(err));
      }
      return false;
    } finally {
      if (ticket === navigation.current) setPending(null);
    }
  }, [activateProjectSnapshot, client, flushPendingSave, refreshProjects, setPending, showNotice]);

  const openProjectPath = useCallback(async (projectPath: string, source: "open" | "recent" | "sidebar" = "open") => {
    if (!client) return;
    const workspaceId = source === "recent" ? projects.find(p => p.projectPath === projectPath)?.workspaceId : undefined;
    await navigate(source === "open" ? { source } : { source, path: projectPath },
      attempt => workspaceId
        ? client.workspace<ProjectSnapshotPayload>({ action: "resume", workspaceId, attempt })
        : client.openProject(projectPath, attempt));
  }, [client, navigate, projects]);

  const createProjectAtPath = useCallback(async (projectPath: string, name?: string) => {
    if (client) return navigate({ source: "create" }, attempt => client.workspace<ProjectSnapshotPayload>({ action: "create", attempt, path: projectPath, name }));
  }, [client, navigate]);

  const selectTab = async (projectId: string | null) => {
    if (!client) return false;
    if (projectId === current.current && !roomClosed) {
      ++navigation.current;
      setPending(null);
      return true;
    }
    if (!projectId) return navigate({ source: "home" }, async () => null);
    const path = tabs.find(t => t.projectId === projectId)?.projectPath;
    return navigate(path ? { source: "sidebar", path } : { source: "open" },
      attempt => path ? client.openProject(path, attempt) : client.getSnapshot(projectId));
  };

  const discardAndLeave = async (reload: boolean) => {
    const sync = syncRef.current;
    if (!client || !snapshot || !sync?.dirty || discarding.current || host?.mode !== "desktop") return;
    const { projectId, roomId, projectPath } = snapshot;
    discarding.current = true;
    ++navigation.current;
    setPending(null);
    setRoomClosed(true);
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    try {
      const result = await client.closeProject(projectId, clientIdRef.current, roomId, undefined, reload).catch(err => {
        if (err.status !== 404) throw err;
        return { closed: true };
      });
      if (syncRef.current !== sync) return;
      if (!result.closed && reload) throw new Error("请先关闭其他窗口或等待生成完成，再重载项目。");
      activateProjectSnapshot(null);
      setTabs(prev => prev.filter(t => t.roomId !== roomId));
    } catch (err) {
      if (syncRef.current === sync) {
        setRoomClosed(roomClosed);
        setSaveError(message(err));
      }
      return;
    } finally {
      discarding.current = false;
    }
    if (reload && projectPath) await openProjectPath(projectPath);
    else void refreshProjects();
  };

  const closeTab = async (projectId: string, beforeRelease?: (tab: OpenTab) => Promise<void>) => {
    if (!client) return;
    const tab = tabs.find(t => t.projectId === projectId);
    if (!tab || tab.closing) return;
    const remaining = tabs.filter(t => t.projectId !== projectId && !t.closing);
    if (current.current === projectId &&
        !(await selectTab(remaining[remaining.length - 1]?.projectId ?? null))) return;
    const markClosing = (closing: boolean) =>
      setTabs(prev => prev.map(t => t.roomId === tab.roomId ? { ...t, closing } : t));
    if (beforeRelease) {
      markClosing(true);
      // The next view is already active. The outgoing room is still readable
      // until closeProject, so a final preview can use the saved scene.
      await beforeRelease(tab).catch(() => {});
      if (current.current === projectId) {
        markClosing(false);
        return;
      }
    }
    try {
      await client.closeProject(projectId, clientIdRef.current, tab.roomId);
    } catch (err) {
      if ((err as { status?: number }).status !== 404) {
        markClosing(false);
        setError(message(err));
        return;
      }
    }
    setTabs(prev => prev.filter(t => t.roomId !== tab.roomId));
    void refreshProjects();
  };

  // 2) Initial load on boot (Desktop loads project list; Embedded loads initialProjectId directly!)
  useEffect(() => {
    if (!host || !client) return;
    if (host.mode === "desktop") {
      void refreshProjects();
      void refreshProviders();
    } else if (host.initialProjectId) {
      setPending({ source: "open" });
      void client
        .getSnapshot(host.initialProjectId)
        .then((snap) => activateProjectSnapshot(snap))
        .catch((err) => setError(err instanceof Error ? err.message : String(err)))
        .finally(() => setPending(null));
    }
  }, [activateProjectSnapshot, client, host, refreshProjects, setPending]);

  // Restore only after an explicit update. A user's own navigation takes precedence.
  useEffect(() => {
    const resume = host?.updateSession;
    if (!client || !resume || navigation.current) return;
    const entries = [...resume.tabs].sort((a,b) =>
      Number(a.path === resume.active) - Number(b.path === resume.active));
    void (async () => {
      let failed = false;
      for (const entry of entries) {
        const expected = navigation.current + 1;
        const opened = await navigate({ source: "sidebar", path: entry.path }, async attempt => {
          const snap = await client.openProject(entry.path, attempt);
          if (entry.view) views.current.set(snap.projectId, entry.view);
          return snap;
        });
        if (navigation.current !== expected) return;
        if (!opened) failed = true;
      }
      if (!resume.active && entries.length) await navigate({ source: "home" }, async () => null);
      if (failed) setNavigationError("部分项目未能恢复，请从项目首页重新打开。");
    })();
  }, [host, client, navigate]);

  // 3) Live WebSocket room subscription for the active project
  useEffect(() => {
    wsRef.current?.close();
    wsRef.current = null;
    if (!client || !activeProjectId) return;

    const sync = syncRef.current;
    if (!sync) return;
    let connected = false;
    const conn = client.connectRoomWs(
      activeProjectId,
      clientIdRef.current,
      (event: RoomEvent) => {
        if (event.projectId !== activeProjectId || syncRef.current !== sync) return;
        const enabled = event.type === "agent.access" ? event.enabled : event.type === "room.ready" ? event.agentEnabled : undefined;
        if (enabled !== undefined) {
          setSnapshot(prev => prev?.projectId === event.projectId && prev.meta.agentAccess?.enabled !== enabled
            ? { ...prev, meta: { ...prev.meta, agentAccess: { enabled } } } : prev);
        }
        if (event.type === "room.ready") {
          if (event.roomId !== snapshot?.roomId) {
            setRoomClosed(true);
            setError("项目已重新打开，请重新选择项目。");
            conn.close();
            return;
          }
          if (connected || event.seq !== sync.seq || event.assetCount !== Object.keys(snapshot?.imageRecords ?? {}).length) {
            void sync.refresh().then(() => flushPendingSave()).catch(err => setError(message(err)));
            void refreshLinked(activeProjectId);
            void refreshGenerationJobs(activeProjectId);
          }
          connected = true;
        } else if (event.type === "scene.updated") {
          void sync.receivePatch(event.seq, event.patch, event.origin === clientIdRef.current)
            .catch(err => setError(message(err)));
        } else if (event.type === "assets.updated") {
          setSnapshot((prev) =>
            prev
              ? {
                  ...prev,
                  imageRecords: { ...prev.imageRecords, ...event.imageRecords },
                }
              : prev,
          );
        } else if (event.type === "library.updated") {
          setLibraryVersion(version => version + 1);
        } else if (event.type === "linked.updated") {
          if (linking.current === activeProjectId) linkedRevision.current++;
          else void refreshLinked(activeProjectId);
        } else if (event.type === "delivery.notice") {
          setDeliveryNotice({
            id: Date.now(),
            task: event.task,
            elementIds: event.elementIds,
            linkedDirectory: event.linkedDirectory,
          });
        } else if (event.type === "viewport.locate") {
          setLocateSignal({
            seq: Date.now(),
            elementId: event.elementId,
            fileId: event.fileId,
          });
        } else if (event.type === "generation.updated") {
          const incoming = event.job as unknown as GenerationJob;
          setGenerationJobs((prev) => {
            const idx = prev.findIndex((j) => j.jobId === incoming.jobId);
            if (idx >= 0) {
              const next = [...prev];
              next[idx] = incoming;
              return next;
            }
            return [incoming, ...prev].slice(0, 30);
          });
          if (incoming.status === "done" || incoming.status === "error") {
            void refreshProviders(activeProjectId);
          }
        } else if (event.type === "room.closed") {
          setRoomClosed(true);
          setError("项目已在 CoreStudio 中关闭，请重新打开。");
        }
      },
    );
    wsRef.current = conn;
    if (viewportRef.current) conn.sendViewport(viewportRef.current);
    return () => {
      conn.close();
      if (wsRef.current === conn) wsRef.current = null;
    };
  }, [activeProjectId, client, session, refreshLinked, refreshGenerationJobs, refreshProviders, flushPendingSave]);

  const scheduleSceneSave = useCallback(
    (change: SceneChange) => {
      if (!activeProjectId || current.current !== activeProjectId || roomClosed || discarding.current) return;
      syncRef.current?.apply(change);
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => void flushPendingSave(), 300);
    },
    [activeProjectId, roomClosed, flushPendingSave],
  );

  const reportViewport = useCallback((viewport: ClientViewportState) => {
    viewportRef.current = viewport;
    wsRef.current?.sendViewport(viewport);
  }, []);

  const triggerLocate = useCallback((target: { elementId?: string; fileId?: string }) => {
    setLocateSignal({ seq: Date.now(), ...target, revealCanvas: true });
  }, []);

  const linkDirectories = useCallback(async (paths: string[]) => {
    if (!client || !activeProjectId || current.current !== activeProjectId) return [];
    if (linking.current) throw new Error("正在关联文件夹，请稍后再试。");
    linking.current = activeProjectId;
    const initialRevision = linkedRevision.current;
    const ids = new Set<string>();
    let added = 0;
    const failed: string[] = [];
    try {
      // Each request updates the same directory manifest and local grants.
      for (const path of new Set(paths)) {
        if (current.current !== activeProjectId) return [];
        try {
          const result = await client.linkDirectory(activeProjectId, path);
          ids.add(result.root.id);
          if (result.added) added++;
        } catch (error) {
          failed.push(message(error));
        }
      }
      if (current.current !== activeProjectId) return [];
      // Coalesce our own batch, but replay notifications arriving during the final scan.
      if (ids.size || initialRevision !== linkedRevision.current) {
        let revision: number;
        do {
          revision = linkedRevision.current;
          await refreshLinked(activeProjectId);
          if (current.current !== activeProjectId) return [];
        } while (revision !== linkedRevision.current);
      }
      if (!ids.size) throw new Error(failed[0] ?? "请拖入文件夹。");
      const summary = added ? (added === 1 ? "已关联文件夹" : `已关联 ${added} 个文件夹`) : "文件夹已关联";
      showNotice(failed.length ? `${summary}，${failed.length} 个未能关联` : summary);
      return [...ids];
    } finally {
      linking.current = null;
    }
  }, [activeProjectId, client, refreshLinked, showNotice]);

  const unlinkDirectory = useCallback(
    async (rootId: string) => {
      if (!client || !activeProjectId) return;
      await client.unlinkDirectory(activeProjectId, rootId);
      await refreshLinked(activeProjectId);
    },
    [activeProjectId, client, refreshLinked],
  );

  const saveProvider = useCallback(
    async (
      provider: ProviderId,
      input: {
        apiKey?: string;
        displayName?: string;
        baseUrl?: string;
        model?: string;
        customModels?: CustomProviderModel[];
        setAsDefault?: boolean;
      },
    ) => {
      if (!client) return;
      const updated = await client.saveGenerationProvider(provider, input);
      setProviderConfig(updated);
      const service = updated.providers.find(p => p.provider === provider);
      if (service) showNotice(copy.applicationSettings.savedProvider(getProviderLabel(service)));
    },
    [client, showNotice],
  );

  const deleteProvider = useCallback(
    async (provider: ProviderId) => {
      if (!client) return;
      const updated = await client.deleteGenerationProvider(provider);
      setProviderConfig(updated);
      showNotice(copy.applicationSettings.cleared);
    },
    [client, showNotice],
  );

  const startGeneration = useCallback(
    async (input: StartGenerationInput) => {
      if (!client || !activeProjectId) return;
      const { job } = await client.startGenerationJob(activeProjectId, input);
      if (current.current !== activeProjectId) return;
      setGenerationJobs((prev) => [
        job,
        ...prev.filter((j) => j.jobId !== job.jobId),
      ]);
      triggerLocate({ elementId: job.placeholderElementId });
    },
    [activeProjectId, client, triggerLocate],
  );

  const cancelGeneration = useCallback(
    async (jobId: string) => {
      if (!client || !activeProjectId) return;
      await client.cancelGenerationJob(activeProjectId, jobId);
    },
    [activeProjectId, client],
  );

  const retryGeneration = useCallback(
    async (jobId: string) => {
      if (!client || !activeProjectId) return;
      const { job } = await client.retryGenerationJob(activeProjectId, jobId);
      if (current.current !== activeProjectId) return;
      setGenerationJobs((prev) => [
        job,
        ...prev.filter((j) => j.jobId !== job.jobId),
      ]);
      triggerLocate({ elementId: job.placeholderElementId });
    },
    [activeProjectId, client, triggerLocate],
  );

  const upsertImageRecord = useCallback((record: ImageRecord) => {
    setSnapshot((prev) =>
      prev && prev.projectId === activeProjectId && !prev.imageRecords[record.fileId]
        ? {
            ...prev,
            imageRecords: {
              ...prev.imageRecords,
              [record.fileId]: record,
            },
          }
        : prev,
    );
  }, [activeProjectId]);

  return {
    host,
    client,
    bootError,
    projects,
    libraryStatus,
    linkedReady,
    tabs,
    activeProjectId,
    snapshot,
    linked,
    providerConfig,
    generationJobs,
    loadingProject,
    projectFeedback,
    error: error ?? navigationError,
    saveError,
    roomClosed,
    session,
    onRestoreFailure: useCallback(() => {
      setRoomClosed(true);
      setError("只读 · 部分画布元素无法完整载入，已暂停编辑并保留原件。");
    }, []),
    discardAndLeave,
    tabViewport: (id: string) => (id === current.current ? viewportRef.current : null) ?? views.current.get(id),
    getLocalScene: () => syncRef.current?.scene,
    hasPendingSave: useCallback(() => !!syncRef.current?.dirty, []),
    flushPendingSave,
    conflicted: !!syncRef.current?.conflicted,
    resolveConflict: (keepLocal: boolean) => {
      syncRef.current?.resolve(keepLocal);
      void flushPendingSave();
    },
    notice: notice?.text ?? null,
    libraryVersion,
    deliveryNotice,
    locateSignal,
    remoteSceneVersion,
    dismissDeliveryNotice: () => setDeliveryNotice(null),
    clearError: () => { setError(null); setNavigationError(null); },
    showNotice,
    upsertImageRecord,
    refreshProjects,
    refreshProviders: () => refreshProviders(activeProjectId ?? undefined),
    refreshLinked: useCallback(() => activeProjectId ? refreshLinked(activeProjectId) : Promise.resolve(), [activeProjectId, refreshLinked]),
    renameTab: (id: string, name: string) => {
      setTabs(prev => prev.map(tab => tab.projectId === id ? { ...tab, name } : tab));
      setSnapshot(prev => prev?.projectId === id ? { ...prev, meta: { ...prev.meta, name } } : prev);
    },
    openWorkspace: (body: Record<string, unknown>) => client
      ? navigate({ source: "open" }, attempt => client.workspace<ProjectSnapshotPayload>({ ...body, attempt }))
      : Promise.resolve(false),
    openProjectPath,
    createProjectAtPath,
    selectTab,
    closeTab,
    scheduleSceneSave,
    reportViewport,
    triggerLocate,
    linkDirectories,
    unlinkDirectory,
    saveProvider,
    deleteProvider,
    startGeneration,
    cancelGeneration,
    retryGeneration,
  };
}
