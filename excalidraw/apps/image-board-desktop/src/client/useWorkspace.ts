import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  GenerationJob,
  StartGenerationInput,
} from "../../kernel/generation/engine";
import type { ProviderConfigSnapshot } from "../../kernel/generation/settingsStore";
import type {
  CustomProviderModel,
  ProviderId,
} from "../../kernel/generation/providerTypes";
import { KernelHttpClient } from "./kernelClient";
import {
  resolveHostContext,
  type ClientViewportState,
  type HostContext,
  type ImageRecord,
  type LinkedDirectorySnapshot,
  type ProjectSnapshotPayload,
  type ProjectSummary,
  type RoomEvent,
  type SceneElement,
} from "./types";

export interface OpenTab {
  projectId: string;
  name: string;
  projectPath?: string;
}

export interface DeliveryNotice {
  id: number;
  task?: string;
  elementIds: string[];
  linkedDirectory?: string;
}

export function useWorkspace() {
  const [host, setHost] = useState<HostContext | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [tabs, setTabs] = useState<OpenTab[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<ProjectSnapshotPayload | null>(null);
  const [linked, setLinked] = useState<LinkedDirectorySnapshot>({ roots: [], files: [] });
  const [providerConfig, setProviderConfig] =
    useState<ProviderConfigSnapshot | null>(null);
  const [generationJobs, setGenerationJobs] = useState<GenerationJob[]>([]);
  const [loadingProject, setLoadingProject] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [deliveryNotice, setDeliveryNotice] = useState<DeliveryNotice | null>(null);
  const [locateSignal, setLocateSignal] = useState<{
    seq: number;
    elementId?: string;
    fileId?: string;
  } | null>(null);
  const [remoteSceneVersion, setRemoteSceneVersion] = useState(0);

  const clientIdRef = useRef(
    `ui-${Math.random().toString(36).slice(2, 10)}`,
  );
  const wsRef = useRef<ReturnType<KernelHttpClient["connectRoomWs"]> | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSceneRef = useRef<{
    projectId: string;
    elements: SceneElement[];
    appState?: Record<string, unknown>;
  } | null>(null);

  const client = useMemo(
    () => (host ? new KernelHttpClient(host.kernelBaseUrl, host.token) : null),
    [host],
  );

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    setTimeout(() => {
      setNotice((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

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
    try {
      const { projects: list } = await client.listProjects();
      setProjects(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [client, host?.mode]);

  const refreshProviders = useCallback(
    async (scopedProjectId?: string) => {
      if (!client) return;
      try {
        const cfg = await client.getGenerationProviders(scopedProjectId);
        setProviderConfig(cfg);
      } catch {
        // Ignore transient provider fetch errors.
      }
    },
    [client],
  );

  const refreshGenerationJobs = useCallback(
    async (projectId: string) => {
      if (!client) return;
      try {
        const { jobs } = await client.listGenerationJobs(projectId);
        setGenerationJobs(jobs);
      } catch {
        // Ignore transient job list errors.
      }
    },
    [client],
  );

  const refreshLinked = useCallback(
    async (projectId: string) => {
      if (!client) return;
      try {
        const snap = await client.getLinkedDirectories(projectId);
        setLinked(snap);
      } catch {
        // Ignore linked fetch errors during transitions.
      }
    },
    [client],
  );

  const flushPendingSave = useCallback(async () => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const pending = pendingSceneRef.current;
    if (!pending || !client) return;
    pendingSceneRef.current = null;
    try {
      await client.updateScene(pending.projectId, {
        elements: pending.elements,
        appState: pending.appState,
        origin: clientIdRef.current,
      });
    } catch (err) {
      console.error("[v2:scene-save-failed]", err);
    }
  }, [client]);

  const activateProjectSnapshot = useCallback(
    (snap: ProjectSnapshotPayload) => {
      setSnapshot(snap);
      setActiveProjectId(snap.projectId);
      setError(null);
      setTabs((prev) => {
        if (prev.some((t) => t.projectId === snap.projectId)) return prev;
        return [
          ...prev,
          {
            projectId: snap.projectId,
            name: snap.meta.name,
            projectPath: snap.projectPath,
          },
        ];
      });
      void refreshLinked(snap.projectId);
      void refreshGenerationJobs(snap.projectId);
      void refreshProviders(snap.projectId);
    },
    [refreshGenerationJobs, refreshLinked, refreshProviders],
  );

  const openProjectPath = useCallback(
    async (projectPath: string) => {
      if (!client) return;
      await flushPendingSave();
      setLoadingProject(true);
      setError(null);
      try {
        const snap = await client.openProject(projectPath);
        activateProjectSnapshot(snap);
        void refreshProjects();
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoadingProject(false);
      }
    },
    [activateProjectSnapshot, client, flushPendingSave, refreshProjects],
  );

  const createProjectAtPath = useCallback(
    async (projectPath: string, name?: string) => {
      if (!client) return;
      await flushPendingSave();
      setLoadingProject(true);
      setError(null);
      try {
        const snap = await client.createProject(projectPath, name);
        activateProjectSnapshot(snap);
        void refreshProjects();
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoadingProject(false);
      }
    },
    [activateProjectSnapshot, client, flushPendingSave, refreshProjects],
  );

  const selectTab = useCallback(
    async (projectId: string | null) => {
      if (!client) return;
      if (projectId === activeProjectId) return;
      await flushPendingSave();
      if (!projectId) {
        setActiveProjectId(null);
        setSnapshot(null);
        setLinked({ roots: [], files: [] });
        void refreshProjects();
        return;
      }
      setLoadingProject(true);
      try {
        const snap = await client.getSnapshot(projectId);
        activateProjectSnapshot(snap);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoadingProject(false);
      }
    },
    [activateProjectSnapshot, activeProjectId, client, flushPendingSave, refreshProjects],
  );

  const closeTab = useCallback(
    async (projectId: string) => {
      if (!client) return;
      if (activeProjectId === projectId) {
        await flushPendingSave();
      }
      setTabs((prev) => prev.filter((t) => t.projectId !== projectId));
      await client.closeProject(projectId).catch(() => {});
      if (activeProjectId === projectId) {
        const remaining = tabs.filter((t) => t.projectId !== projectId);
        const next = remaining[remaining.length - 1]?.projectId ?? null;
        await selectTab(next);
      }
      void refreshProjects();
    },
    [activeProjectId, client, flushPendingSave, refreshProjects, selectTab, tabs],
  );

  // 2) Initial load on boot (Desktop loads project list; Embedded loads initialProjectId directly!)
  useEffect(() => {
    if (!host || !client) return;
    if (host.mode === "desktop") {
      void refreshProjects();
      void refreshProviders();
    } else if (host.initialProjectId) {
      setLoadingProject(true);
      void client
        .getSnapshot(host.initialProjectId)
        .then((snap) => activateProjectSnapshot(snap))
        .catch((err) => setError(err instanceof Error ? err.message : String(err)))
        .finally(() => setLoadingProject(false));
    }
  }, [activateProjectSnapshot, client, host, refreshProjects]);

  // 3) Live WebSocket room subscription for the active project
  useEffect(() => {
    wsRef.current?.close();
    wsRef.current = null;
    if (!client || !activeProjectId) return;

    const conn = client.connectRoomWs(
      activeProjectId,
      clientIdRef.current,
      (event: RoomEvent) => {
        if (event.projectId !== activeProjectId) return;
        if (event.type === "scene.updated") {
          if (event.origin === clientIdRef.current) return;
          setSnapshot((prev) =>
            prev
              ? {
                  ...prev,
                  seq: event.seq,
                  scene: {
                    ...prev.scene,
                    elements: event.elements,
                    ...(event.appState ? { appState: event.appState } : {}),
                  },
                }
              : prev,
          );
          setRemoteSceneVersion((v) => v + 1);
        } else if (event.type === "assets.updated") {
          setSnapshot((prev) =>
            prev
              ? {
                  ...prev,
                  imageRecords: { ...prev.imageRecords, ...event.imageRecords },
                }
              : prev,
          );
        } else if (event.type === "linked.updated") {
          void refreshLinked(activeProjectId);
        } else if (event.type === "delivery.notice") {
          setDeliveryNotice({
            id: Date.now(),
            task: event.task,
            elementIds: event.elementIds,
            linkedDirectory: event.linkedDirectory,
          });
          void refreshLinked(activeProjectId);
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
          setError("项目已在 CoreStudio 中关闭。");
        }
      },
    );
    wsRef.current = conn;
    return () => {
      conn.close();
      if (wsRef.current === conn) wsRef.current = null;
    };
  }, [activeProjectId, client, refreshLinked]);

  // 4) Debounced local scene edit persistence
  const scheduleSceneSave = useCallback(
    (elements: SceneElement[], appState?: Record<string, unknown>) => {
      if (!activeProjectId) return;
      pendingSceneRef.current = { projectId: activeProjectId, elements, appState };
      setSnapshot((prev) =>
        prev
          ? {
              ...prev,
              scene: {
                ...prev.scene,
                elements,
                ...(appState ? { appState: { ...prev.scene.appState, ...appState } } : {}),
              },
            }
          : prev,
      );
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        void flushPendingSave();
      }, 300);
    },
    [activeProjectId, flushPendingSave],
  );

  const reportViewport = useCallback((viewport: ClientViewportState) => {
    wsRef.current?.sendViewport(viewport);
  }, []);

  const triggerLocate = useCallback((target: { elementId?: string; fileId?: string }) => {
    setLocateSignal({ seq: Date.now(), ...target });
  }, []);

  const linkDirectory = useCallback(
    async (dirPath: string) => {
      if (!client || !activeProjectId) return;
      await client.linkDirectory(activeProjectId, dirPath);
      await refreshLinked(activeProjectId);
      showNotice("已关联目录");
    },
    [activeProjectId, client, refreshLinked, showNotice],
  );

  const unlinkDirectory = useCallback(
    async (rootId: string) => {
      if (!client || !activeProjectId) return;
      await client.unlinkDirectory(activeProjectId, rootId);
      await refreshLinked(activeProjectId);
    },
    [activeProjectId, client, refreshLinked],
  );

  const placeLinkedFile = useCallback(
    async (fileId: string) => {
      if (!client || !activeProjectId) return;
      const res = await client.placeLinkedFile(activeProjectId, fileId);
      showNotice(`已放上画布：${res.name}`);
      triggerLocate({ elementId: res.elementId });
    },
    [activeProjectId, client, showNotice, triggerLocate],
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
      showNotice(`已保存 ${provider} 配置`);
    },
    [client, showNotice],
  );

  const deleteProvider = useCallback(
    async (provider: ProviderId) => {
      if (!client) return;
      const updated = await client.deleteGenerationProvider(provider);
      setProviderConfig(updated);
      showNotice(`已清除 ${provider} 配置`);
    },
    [client, showNotice],
  );

  const startGeneration = useCallback(
    async (input: StartGenerationInput) => {
      if (!client || !activeProjectId) return;
      const { job } = await client.startGenerationJob(activeProjectId, input);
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
      prev
        ? {
            ...prev,
            imageRecords: {
              ...prev.imageRecords,
              [record.fileId]: record,
            },
          }
        : prev,
    );
  }, []);

  return {
    host,
    client,
    bootError,
    projects,
    tabs,
    activeProjectId,
    snapshot,
    linked,
    providerConfig,
    generationJobs,
    loadingProject,
    error,
    notice,
    deliveryNotice,
    locateSignal,
    remoteSceneVersion,
    dismissDeliveryNotice: () => setDeliveryNotice(null),
    clearError: () => setError(null),
    showNotice,
    upsertImageRecord,
    refreshProjects,
    refreshProviders: () => refreshProviders(activeProjectId ?? undefined),
    refreshLinked: () => (activeProjectId ? refreshLinked(activeProjectId) : Promise.resolve()),
    openProjectPath,
    createProjectAtPath,
    selectTab,
    closeTab,
    scheduleSceneSave,
    reportViewport,
    triggerLocate,
    linkDirectory,
    unlinkDirectory,
    placeLinkedFile,
    saveProvider,
    deleteProvider,
    startGeneration,
    cancelGeneration,
    retryGeneration,
  };
}
